"""A killed arduino-cli compile leaves nothing half written behind: the marker,
the sweep and every path that kills. Fake compiler, temporary cache folders and
mtimes set by hand; no real tool runs."""
import json
import os
import subprocess
import sys
import threading
import time
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

import app as helper_app
import compile_marker
import firmware
import toolchain

_HOUR = 3600


def _drain(generator):
    lines = []
    while True:
        try:
            lines.append(next(generator))
        except StopIteration as result:
            return "".join(lines), result.value


@pytest.fixture
def cache() -> Path:
    return toolchain._arduino_cache_roots()[0][0]


def _markers() -> list[Path]:
    return sorted(toolchain._COMPILE_MARKER_DIR.glob("*.json"))


def _file(path: Path, age: float = 0.0, text: str = "object") -> Path:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text)
    if age:
        then = time.time() - age
        os.utime(path, (then, then))
    return path


def _killed_compile(cache: Path, sketch_dir: Path) -> None:
    """A marker as a killed compile leaves it: written, then unlocked."""
    marker = compile_marker.arm(toolchain._COMPILE_MARKER_DIR, [cache], sketch_dir)
    assert marker is not None
    marker.release()


def _build_folder(cache: Path, sketch_dir: Path) -> Path:
    return cache / "sketches" / compile_marker.build_folder_name(sketch_dir)


def _half_written(cache: Path, sketch_dir: Path) -> list[Path]:
    """What a compile of `sketch_dir` had written when it was killed."""
    folder = _build_folder(cache, sketch_dir)
    return [_file(folder / "libraries" / "half.o"), _file(cache / "cores" / "esp32_x" / "core.a")]


# ── the sweep ────────────────────────────────────────────────────────────────

def test_the_sweep_takes_only_what_the_compile_wrote(tmp_path, cache):
    sketch = tmp_path / "sketches" / "sketch"
    folder = _build_folder(cache, sketch)
    old = [_file(folder / "sketch" / "old.o", age=_HOUR),
           _file(cache / "cores" / "k" / "old.a", age=_HOUR)]
    options = _file(folder / "build.options.json", text='{"fqbn": "a:b:c"}')
    outside = [
        _file(cache / "sketches" / ("0" * 32) / "other.o"),  # someone else's build
        _file(cache / "inventory.yaml"),
        _file(tmp_path / "elsewhere" / "new.o"),
        _file(sketch / "sketch.ino"),
    ]
    _killed_compile(cache, sketch)
    new = _half_written(cache, sketch)

    assert compile_marker.sweep(toolchain._COMPILE_MARKER_DIR) == (2, 0)

    assert not any(path.exists() for path in new)
    assert all(path.exists() for path in [*old, *outside, options])
    assert _markers() == []


@pytest.mark.parametrize("options", ["", '{"fqbn": "a:b', None])
def test_a_build_folder_with_no_readable_options_goes_whole(tmp_path, cache, options):
    folder = _build_folder(cache, tmp_path)
    # Older objects, perhaps for another board: nothing would say which.
    old = _file(folder / "core" / "old.o", age=_HOUR)
    _killed_compile(cache, tmp_path)
    if options is not None:
        _file(folder / "build.options.json", text=options)

    compile_marker.sweep(toolchain._COMPILE_MARKER_DIR)

    assert not old.exists()


def test_an_unexpected_build_folder_name_is_still_swept(tmp_path, cache):
    other = cache / "sketches" / ("A" * 32)
    _file(other / "build.options.json", age=_HOUR, text="{}")
    old = _file(other / "old.o", age=_HOUR)
    untouched = _file(cache / "sketches" / ("B" * 32) / "old.o", age=_HOUR)
    _killed_compile(cache, tmp_path)
    new = _file(other / "half.o")

    compile_marker.sweep(toolchain._COMPILE_MARKER_DIR)

    assert not new.exists()
    assert old.exists() and untouched.exists()


def test_the_sweep_follows_no_link_out(tmp_path, cache):
    outside = _file(tmp_path / "precious" / "keep.o")
    folder = _build_folder(cache, tmp_path)
    _file(folder / "build.options.json", text="{}")
    _killed_compile(cache, tmp_path)
    link = folder / "link"
    if sys.platform == "win32":
        import _winapi

        _winapi.CreateJunction(str(outside.parent), str(link))
    else:
        link.symlink_to(outside.parent, target_is_directory=True)

    compile_marker.sweep(toolchain._COMPILE_MARKER_DIR)

    assert outside.exists()


def test_a_file_that_will_not_go_keeps_the_marker_until_it_does(tmp_path, cache, monkeypatch):
    _killed_compile(cache, tmp_path)
    stuck, other = _half_written(cache, tmp_path)
    _file(_build_folder(cache, tmp_path) / "build.options.json", text="{}")
    unlink = os.unlink

    def locked(path, *args, **kwargs):
        if Path(path) == stuck:
            raise PermissionError("in use")
        unlink(path, *args, **kwargs)

    monkeypatch.setattr(compile_marker.os, "unlink", locked)
    assert compile_marker.sweep(toolchain._COMPILE_MARKER_DIR) == (1, 1)
    assert stuck.exists() and not other.exists() and len(_markers()) == 1
    # A later build's complete files are newer than the marker too: only what
    # was stuck is tried again.
    later = _file(cache / "cores" / "esp32_x" / "later.a")
    assert compile_marker.sweep(toolchain._COMPILE_MARKER_DIR) == (0, 1)

    monkeypatch.setattr(compile_marker.os, "unlink", unlink)
    assert compile_marker.sweep(toolchain._COMPILE_MARKER_DIR) == (1, 0)
    assert not stuck.exists() and later.exists() and _markers() == []


def test_a_stuck_file_rewritten_since_is_left_alone(tmp_path, cache, monkeypatch):
    _killed_compile(cache, tmp_path)
    stuck = _half_written(cache, tmp_path)[0]
    unlink = os.unlink

    def locked(path, *args, **kwargs):
        if Path(path) == stuck:
            raise PermissionError("in use")
        unlink(path, *args, **kwargs)

    monkeypatch.setattr(compile_marker.os, "unlink", locked)
    compile_marker.sweep(toolchain._COMPILE_MARKER_DIR)
    monkeypatch.setattr(compile_marker.os, "unlink", unlink)
    newer = stuck.stat().st_mtime + 60
    os.utime(stuck, (newer, newer))

    compile_marker.sweep(toolchain._COMPILE_MARKER_DIR)

    assert stuck.exists() and _markers() == []


def test_nothing_is_swept_while_a_compile_runs(tmp_path, cache):
    _killed_compile(cache, tmp_path)
    running = compile_marker.arm(toolchain._COMPILE_MARKER_DIR, [cache], tmp_path / "other")
    new = _half_written(cache, tmp_path)

    assert compile_marker.sweep(toolchain._COMPILE_MARKER_DIR)[0] == 0
    assert all(path.exists() for path in new)

    running.discard()
    compile_marker.sweep(toolchain._COMPILE_MARKER_DIR)
    assert not any(path.exists() for path in new)


def test_a_helper_that_dies_leaves_a_marker_the_next_one_can_sweep(tmp_path, cache):
    code = ("import sys, pathlib, compile_marker, os\n"
            "m, c, s = map(pathlib.Path, sys.argv[1:])\n"
            "compile_marker.arm(m, [c], s)\n"
            "os._exit(0)\n")
    subprocess.run(
        [sys.executable, "-c", code, str(toolchain._COMPILE_MARKER_DIR), str(cache), str(tmp_path)],
        check=True, cwd=Path(compile_marker.__file__).parent)
    new = _half_written(cache, tmp_path)

    compile_marker.sweep(toolchain._COMPILE_MARKER_DIR)

    assert not any(path.exists() for path in new)


def test_the_helper_sweeps_when_it_starts(tmp_path, cache, monkeypatch):
    monkeypatch.setattr(helper_app.storage, "migrate_legacy_content", lambda: None)
    _killed_compile(cache, tmp_path)
    new = _half_written(cache, tmp_path)

    with TestClient(helper_app.app):
        assert not any(path.exists() for path in new)


def test_the_cache_folders_include_the_configured_one_and_both_defaults(tmp_path, monkeypatch):
    monkeypatch.setattr(compile_marker.platform, "system", lambda: "Windows")
    monkeypatch.setenv("LOCALAPPDATA", str(tmp_path / "local"))
    monkeypatch.setenv("ARDUINO_BUILD_CACHE_PATH", str(tmp_path / "env"))

    roots = compile_marker.cache_roots(str(tmp_path / "configured"))

    assert roots[:3] == [tmp_path / "env", tmp_path / "configured", tmp_path / "local" / "arduino"]
    assert roots[3].name == "arduino"


def test_the_build_folder_is_named_as_arduino_cli_names_it():
    # A real `sketches/<name>` folder and the `sketchLocation` in its options.
    assert compile_marker.build_folder_name(Path("/fls/sketch")) == __import__("hashlib").md5(
        os.path.abspath("/fls/sketch").encode()).hexdigest().upper()


# ── the compile and every way of killing it ──────────────────────────────────

class _Compiler:
    """Writes into the fake cache, then exits with `exit_code` once let go."""

    def __init__(self, args, cache: Path):
        self.args = args
        self.pid = 0
        self.returncode = None
        self.stopped = False
        self.exit_code = 0
        self.wrote = _half_written(cache, Path(args[-1]))
        _file(_build_folder(cache, Path(args[-1])) / "build.options.json", text="{}")
        self.stdout = self
        self.done = threading.Event()
        self.reads = 0

    def read(self, _size):
        self.reads += 1
        if self.reads == 1:
            return b"compiler alive\n"
        self.done.wait(10)
        return b""

    def poll(self):
        return self.returncode

    def wait(self, timeout=None):
        self.returncode = self.exit_code
        return self.returncode

    def stop(self):
        self.stopped = True
        self.done.set()


@pytest.fixture
def compilers(monkeypatch, cache):
    made: list[_Compiler] = []

    def popen(args, **_kwargs):
        made.append(_Compiler(args, cache))
        return made[-1]

    monkeypatch.setattr(toolchain.subprocess, "Popen", popen)
    monkeypatch.setattr(toolchain, "_stop_build_process", lambda proc: proc.stop())
    monkeypatch.setattr(toolchain, "_ARDUINO_CLI", "arduino-cli")
    monkeypatch.setattr(toolchain, "_ARDUINO_BASE", ["arduino-cli"])
    monkeypatch.setattr(toolchain, "_ensure_arduino_fastled_lib", _nothing_to_install)
    yield made
    assert toolchain._active_builds == []


def _nothing_to_install():
    yield from ()
    return 0


def _compiling(tmp_path):
    """A compile started and suspended with the compiler running."""
    sketch = tmp_path / "sketch"
    sketch.mkdir(exist_ok=True)
    (sketch / "sketch.ino").write_text("void setup() {}")
    build = firmware._compile_upload("Upload", sketch, "arduino:avr:uno", "")
    while next(build) != "compiler alive\n":
        pass
    return build


@pytest.mark.parametrize("exit_code", [0, 1])
def test_a_compile_that_ends_by_itself_leaves_no_marker(tmp_path, compilers, exit_code):
    build = _compiling(tmp_path)
    assert len(_markers()) == 1
    compilers[0].exit_code = exit_code
    compilers[0].done.set()

    _log, (rc, _phase) = _drain(build)

    assert rc == exit_code
    assert _markers() == []
    assert all(path.exists() for path in compilers[0].wrote)


def test_cancel_sweeps_what_the_compile_wrote(tmp_path, compilers):
    build = _compiling(tmp_path)

    assert toolchain._cancel_active_build() is True
    _log, (rc, _phase) = _drain(build)

    assert rc == toolchain._BUILD_CANCELLED
    assert not any(path.exists() for path in compilers[0].wrote)
    assert _markers() == []


def test_a_closed_stream_sweeps_what_the_compile_wrote(tmp_path, compilers):
    build = _compiling(tmp_path)

    build.close()

    assert compilers[0].stopped
    assert not any(path.exists() for path in compilers[0].wrote)


def test_the_exit_hook_sweeps_what_it_killed(tmp_path, compilers):
    build = _compiling(tmp_path)
    try:
        toolchain._stop_active_build_processes()

        assert compilers[0].stopped
        assert not any(path.exists() for path in compilers[0].wrote)
    finally:
        build.close()


def test_a_reclaimed_build_frees_its_marker_for_the_next(tmp_path, compilers):
    build = _compiling(tmp_path)
    try:
        toolchain._stop_abandoned_run(toolchain._active_builds[0])

        toolchain.sweep_interrupted_compiles()
        assert not any(path.exists() for path in compilers[0].wrote)
    finally:
        build.close()


def test_the_next_build_sweeps_before_it_compiles(tmp_path, cache, compilers):
    earlier = tmp_path / "earlier"
    _killed_compile(cache, earlier)
    left = _file(_build_folder(cache, earlier) / "half.o")
    _file(_build_folder(cache, earlier) / "build.options.json", text="{}")

    build = _compiling(tmp_path)
    try:
        assert not left.exists()
    finally:
        compilers[0].done.set()
        _drain(build)


# ── stopping an abandoned build ──────────────────────────────────────────────

def _abandoned_holder(compile_target):
    gone = threading.Event()
    gone.set()
    run = toolchain._BuildRun()
    run.abandoned_event = gone
    run.executing = True
    run.compile_target = compile_target
    run.proc = _Running()
    toolchain._build_context.run = run
    try:
        return run, toolchain._fbuild_build_lock.acquire(0, _HOUR)
    finally:
        toolchain._build_context.run = None


class _Running:
    stopped = False

    def poll(self):
        return None

    def stop(self):
        self.stopped = True


@pytest.mark.parametrize("compile_target, background, stopped", [
    (("sketch", "a:b:c"), False, True),
    (("sketch", "x:y:z"), False, False),   # same folder and board: finish it
    (("sketch", "a:b:c"), True, False),    # a capacity check stops nothing
    (None, False, False),                  # a flash, a download, or fbuild
])
def test_which_abandoned_builds_a_queued_one_stops(monkeypatch, compile_target, background, stopped):
    monkeypatch.setattr(toolchain, "_stop_build_process", lambda proc: proc.stop())
    monkeypatch.setattr(toolchain, "_FBUILD_LOCK_POLL_S", 0.02)
    monkeypatch.setattr(toolchain, "_FBUILD_LOCK_TIMEOUT_S", 0.1)
    monkeypatch.setattr(toolchain, "_ABANDONED_BUILD_WAIT_S", 0.1)
    run, held = _abandoned_holder(compile_target)

    def wait():
        return (yield from firmware._wait_for_build_lock("Sketch", ("sketch", "x:y:z")))

    def drain():
        return _drain(toolchain._with_build_run(wait)())

    try:
        log, _token = (toolchain._background_build(drain) if background else drain)()
    finally:
        toolchain._fbuild_build_lock.release(held)

    assert run.proc.stopped is stopped
    assert run.cancelled is stopped
    assert ("Stopping it" in log) is stopped


def test_an_unknown_cache_folder_is_never_stopped_for_another_build(tmp_path, compilers, monkeypatch, cache):
    monkeypatch.setattr(toolchain, "_arduino_cache_roots", lambda: ([cache], False))
    build = _compiling(tmp_path)
    try:
        assert toolchain._active_builds[0].compile_target is None
    finally:
        compilers[0].done.set()
        _drain(build)


@pytest.mark.parametrize("payload, configured, known", [
    ({"config": {"build_cache": {"path": "configured"}}}, "configured", True),
    ({"config": {}}, None, True),
    (None, None, False),
])
def test_the_configured_cache_folder_comes_from_config_dump(monkeypatch, payload, configured, known):
    monkeypatch.undo()  # the real `_arduino_cache_roots`, not conftest's
    monkeypatch.delenv("ARDUINO_BUILD_CACHE_PATH", raising=False)
    monkeypatch.setattr(toolchain, "arduino_cli_json", lambda *_args, **_kwargs: payload)

    roots, answered = toolchain._arduino_cache_roots()

    assert answered is known
    assert (Path("configured").absolute() in roots) is (configured is not None)
