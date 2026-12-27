"""A build or flash whose browser goes away runs out what has started, starts
nothing more, and releases the lock and counters without waiting for the garbage
collector. Real uvicorn on an ephemeral port, fake compiler and uploader."""
import queue
import threading
import time

import httpx
import pytest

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
        self.done = threading.Event()
        self.stdout = self

    def read(self, _size):
        if self.done.wait(0.05):
            return b""
        return b"working\n"

    def wait(self, timeout=None):
        self.returncode = 1 if self.stopped else 0
        return self.returncode

    def poll(self):
        return self.returncode

    def stop(self):
        self.stopped = True
        self.done.set()


@pytest.fixture
def tools(monkeypatch, tmp_path):
    started: queue.Queue[_Tool] = queue.Queue()
    made: list[_Tool] = []

    def popen(args, **_kwargs):
        tool = _Tool(args)
        made.append(tool)
        started.put(tool)
        return tool

    monkeypatch.setattr(toolchain.subprocess, "Popen", popen)
    monkeypatch.setattr(toolchain, "_stop_build_process", lambda proc: proc.stop())
    monkeypatch.setattr(toolchain, "_active_engine", lambda: "arduino-cli")
    monkeypatch.setattr(toolchain, "_engine_for_board", lambda *_args: "arduino-cli")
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


def _upload(base: str):
    return httpx.stream(
        "POST", f"{base}/api/upload",
        json={"ino": "void setup() {}", "fqbn": "arduino:avr:uno", "port": "COMFAKE"}, timeout=30)


def _lock_is_free() -> bool:
    token = toolchain._fbuild_build_lock.acquire(0, 3600)
    toolchain._fbuild_build_lock.release(token)
    return token is not None


def _everything_released() -> bool:
    return (_until(lambda: not toolchain._active_builds) and _lock_is_free()
            and not firmware._flash_in_progress()
            and not firmware._sketch_dir_lock(toolchain.SKETCH).locked())


def test_leaving_during_the_compile_lets_it_finish_and_never_flashes(server, tools):
    started, made = tools
    with _reading(_upload(server), "working"):
        compiler = started.get(timeout=_WAIT_S)
    time.sleep(0.3)
    assert not compiler.stopped, "a killed compile can corrupt the build cache"
    compiler.done.set()

    assert _everything_released()
    assert [tool.args[1] for tool in made] == ["compile"]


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
