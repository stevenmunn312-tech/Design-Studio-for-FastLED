"""A build or flash whose browser goes away runs out what has started, starts
nothing more, and releases the lock and counters without waiting for the garbage
collector. Real uvicorn on an ephemeral port, fake compiler and uploader,
each engine in turn."""
import queue
import threading
import time

import httpx
import pytest

import compile_marker
import firmware
import toolchain
from test_serial_release import _QuietPort, _reading, server  # noqa: F401 (fixture)

_WAIT_S = 10


class _Tool:
    """A compiler or uploader that prints until the test lets it finish."""

    def __init__(self, args):
        self.args = list(args)
        self.pid = 0
        self.returncode = None
        self.stopped = False
        self.output = b"working\n"
        self.exit_code = 0
        self.done = threading.Event()
        self.stdout = self

    def read(self, _size):
        if self.done.wait(0.05):
            return b""
        return self.output

    def wait(self, timeout=None):
        self.returncode = 1 if self.stopped else self.exit_code
        return self.returncode

    def poll(self):
        return self.returncode

    def stop(self):
        self.stopped = True
        self.done.set()


# What each engine's compiler is told to do, in the second argument.
_COMPILE_VERB = {"arduino-cli": "compile", "fbuild": "build"}


@pytest.fixture(params=["arduino-cli", "fbuild"])
def engine(request) -> str:
    return request.param


@pytest.fixture
def daemon_stops() -> list[bool]:
    return []


@pytest.fixture
def tools(monkeypatch, tmp_path, engine, daemon_stops):
    started: queue.Queue[_Tool] = queue.Queue()
    made: list[_Tool] = []

    def popen(args, **_kwargs):
        tool = _Tool(args)
        made.append(tool)
        started.put(tool)
        return tool

    monkeypatch.setattr(toolchain.subprocess, "Popen", popen)
    monkeypatch.setattr(toolchain, "_stop_build_process", lambda proc: proc.stop())
    monkeypatch.setattr(toolchain, "_active_engine", lambda: engine)
    monkeypatch.setattr(toolchain, "_engine_for_board", lambda *_args: engine)
    monkeypatch.setattr(toolchain, "_FBUILD_BIN", "fbuild")
    monkeypatch.setattr(toolchain, "_ensure_fbuild_project", lambda: iter(()))
    monkeypatch.setattr(toolchain, "_write_fbuild_main", lambda *_args: None)
    monkeypatch.setattr(toolchain, "_fbuild_env_for_fqbn", lambda *_args: "arduino_avr_uno")
    monkeypatch.setattr(toolchain, "_build_space_shortfall", lambda: None)
    monkeypatch.setattr(toolchain, "_stop_fbuild_daemon", lambda: daemon_stops.append(True))
    monkeypatch.setattr(firmware, "_fbuild_cached_sizes", lambda *_args: {"flash": None, "ram": None})
    monkeypatch.setattr(toolchain, "_ARDUINO_BASE", ["arduino-cli"])
    monkeypatch.setattr(toolchain, "_FBUILD_LOCK_POLL_S", 0.1)
    monkeypatch.setattr(firmware, "_SKETCH_DIR_ROOT", tmp_path / "sketches")
    try:
        yield started, made
    finally:
        for tool in made:
            tool.done.set()
        _until(lambda: not toolchain._active_builds)


def _until(condition) -> bool:
    deadline = time.monotonic() + _WAIT_S
    while not condition() and time.monotonic() < deadline:
        time.sleep(0.02)
    return condition()


def _let_the_compile_pass(started) -> None:
    """Finish the first tool, the compiler, as soon as it starts."""
    threading.Thread(target=lambda: started.get(timeout=_WAIT_S).done.set(), daemon=True).start()


def _upload(base: str, fqbn: str = "arduino:avr:uno"):
    return httpx.stream(
        "POST", f"{base}/api/upload",
        json={"ino": "void setup() {}", "fqbn": fqbn, "port": "COMFAKE"}, timeout=30)


def _lock_is_free() -> bool:
    token = toolchain._fbuild_build_lock.acquire(0, 3600)
    toolchain._fbuild_build_lock.release(token)
    return token is not None


def _everything_released() -> bool:
    return (_until(lambda: not toolchain._active_builds) and _lock_is_free()
            and not firmware._flash_in_progress()
            and not firmware._sketch_dir_lock(toolchain.SKETCH).locked())


def test_leaving_during_the_compile_lets_it_finish_and_never_flashes(
        server, tools, engine, daemon_stops):
    started, made = tools
    with _reading(_upload(server), "working"):
        compiler = started.get(timeout=_WAIT_S)
    time.sleep(0.3)
    assert not compiler.stopped, "a killed compile can corrupt the build cache"
    compiler.done.set()

    assert _everything_released()
    assert [tool.args[1] for tool in made] == [_COMPILE_VERB[engine]]
    assert daemon_stops == [], "nothing was running for a daemon stop to end"


def test_leaving_during_the_flash_lets_the_write_finish(server, tools):
    started, made = tools
    _let_the_compile_pass(started)
    with _reading(_upload(server), "Sketch · upload"):
        assert _until(lambda: len(made) == 2)
        uploader = made[1]
    time.sleep(0.3)
    assert not uploader.stopped, "an interrupted write leaves the board with a broken app"
    assert firmware._flash_in_progress()
    uploader.done.set()

    assert _everything_released()
    assert uploader.returncode == 0


def test_leaving_while_queued_gives_up_the_place_in_the_queue(server, tools):
    _started, made = tools
    held = toolchain._fbuild_build_lock.acquire(0, 3600)  # another build compiling
    try:
        with _reading(_upload(server), "[waiting]"):
            pass
        assert _until(lambda: not toolchain._active_builds), "still queued for nobody"
        assert made == []
    finally:
        toolchain._fbuild_build_lock.release(held)


def test_leaving_during_the_player_flash_does_not_start_the_card_transfer(server, tools):
    started, made = tools
    request = httpx.stream(
        "POST", f"{server}/api/upload-show", data={"meta": '{"port": "COMFAKE"}', "player": "ino"},
        files=[("files", ("song.mp3", b"x" * 16))], timeout=30)
    _let_the_compile_pass(started)
    with _reading(request, "Player · upload"):
        assert _until(lambda: len(made) == 2)
        uploader = made[1]
    time.sleep(0.3)
    assert not uploader.stopped
    uploader.done.set()

    assert _until(lambda: not toolchain._active_builds)
    assert _lock_is_free() and not firmware._flash_in_progress()
    assert _QuietPort.opened == []


def test_a_build_queued_behind_an_abandoned_one_says_so_and_outlasts_the_busy_limit(
        server, tools, engine, monkeypatch):
    monkeypatch.setattr(toolchain, "_FBUILD_LOCK_TIMEOUT_S", 0.3)
    started, made = tools
    with _reading(_upload(server), "working"):
        compiler = started.get(timeout=_WAIT_S)
    time.sleep(0.3)

    with _reading(_upload(server), "since closed or reloaded"):
        time.sleep(1.0)  # well past the limit for a wanted build
        assert len(made) == 1, "started beside the compile it was waiting for"
        compiler.done.set()
        assert _until(lambda: len(made) == 2), "gave up instead of waiting"
        assert made[1].args[1] == _COMPILE_VERB[engine]
        assert not compiler.stopped


def _held_by_an_abandoned_build() -> int:
    gone = threading.Event()
    gone.set()
    run = toolchain._BuildRun()
    run.abandoned_event = gone
    run.executing = True
    toolchain._build_context.run = run
    try:
        return toolchain._fbuild_build_lock.acquire(0, 3600)
    finally:
        toolchain._build_context.run = None


@pytest.mark.parametrize("background", [False, True])
def test_the_wait_behind_an_abandoned_build_is_still_bounded(monkeypatch, background):
    monkeypatch.setattr(toolchain, "_FBUILD_LOCK_POLL_S", 0.05)
    # A capacity check keeps the short limit; a streamed build gets the long one.
    monkeypatch.setattr(toolchain, "_FBUILD_LOCK_TIMEOUT_S", 0.2 if background else 60)
    monkeypatch.setattr(toolchain, "_ABANDONED_BUILD_WAIT_S", 60 if background else 0.2)
    held = _held_by_an_abandoned_build()

    def wait():
        return (yield from firmware._wait_for_build_lock("Sketch"))

    def drain():
        return firmware._drain_compile(toolchain._with_build_run(wait)())

    try:
        started = time.monotonic()
        lines, token = (toolchain._background_build(drain) if background else drain)()
        assert time.monotonic() - started < 10
    finally:
        toolchain._fbuild_build_lock.release(held)

    assert token is None
    assert "another build is still running" in "".join(lines)


def test_an_abandoned_build_starts_no_library_download(monkeypatch, tmp_path):
    fetched: list[str] = []
    monkeypatch.setattr(toolchain.urllib.request, "urlopen", lambda url, **_kwargs: fetched.append(url))
    gone = threading.Event()
    gone.set()
    monkeypatch.setattr(toolchain._build_context, "abandoned", gone, raising=False)

    lines, rc = firmware._drain_compile(toolchain._fetch_pinned_library(
        "Lib", "https://github.com/owner/lib", "v1", tmp_path / "lib"))

    assert (lines, rc, fetched) == ([], toolchain._BUILD_CANCELLED, [])


@pytest.mark.parametrize("engine", ["fbuild"])
def test_leaving_during_a_broken_download_does_not_wait_to_try_again(
        server, tools, engine, monkeypatch):
    monkeypatch.setattr(firmware, "_FBUILD_DOWNLOAD_RETRY_WAIT_S", _WAIT_S * 3)
    started, made = tools
    with _reading(_upload(server), "working"):
        compiler = started.get(timeout=_WAIT_S)
    time.sleep(0.3)
    compiler.exit_code = 1
    compiler.output = b"build error: package error: error decoding response body\n"
    time.sleep(0.2)  # let it print that before it exits
    compiler.done.set()

    assert _everything_released()
    assert len(made) == 1


def test_a_build_for_another_board_stops_the_abandoned_compile(server, tools, engine):
    started, made = tools
    with _reading(_upload(server), "working"):
        compiler = started.get(timeout=_WAIT_S)
    time.sleep(0.3)
    cache = toolchain._arduino_cache_roots()[0][0]
    folder = cache / "sketches" / compile_marker.build_folder_name(
        firmware._SKETCH_DIR_ROOT / toolchain.SKETCH)
    folder.mkdir(parents=True)
    (folder / "build.options.json").write_text("{}")
    (folder / "half.o").write_text("cut off")

    # An fbuild compile has no known safe way to be stopped, so it is waited for.
    said = "Stopping it" if engine == "arduino-cli" else "since closed or reloaded"
    with _reading(_upload(server, "arduino:avr:mega"), said):
        if engine == "arduino-cli":
            assert _until(lambda: len(made) == 2), "the queued build never started"
            assert compiler.stopped
            assert not (folder / "half.o").exists()
        else:
            time.sleep(0.5)
            assert len(made) == 1 and not compiler.stopped


def test_a_build_queued_behind_an_abandoned_flash_never_stops_it(server, tools):
    started, made = tools
    _let_the_compile_pass(started)
    with _reading(_upload(server), "compiled"):
        assert _until(lambda: len(made) == 2)
    flasher = made[1]
    time.sleep(0.3)

    said = "Sketch · compile" if made[0].args[1] == "compile" else "not safe to stop"
    with _reading(_upload(server, "arduino:avr:mega"), said):
        time.sleep(0.5)
        assert not flasher.stopped
