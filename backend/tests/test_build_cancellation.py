"""Cancellation belongs to one upload, including across streaming worker hops."""
import signal
import time
import types
from concurrent.futures import ThreadPoolExecutor

import pytest

import firmware
import toolchain


def drain(generator):
    lines = []
    while True:
        try:
            lines.append(next(generator))
        except StopIteration as result:
            return "".join(lines), result.value


@pytest.fixture
def processes(monkeypatch):
    created = []

    class Process:
        def __init__(self, args, **kwargs):
            self.args = args
            self.stdout = self
            self.returncode = None
            self.stopped = False
            created.append(self)

        def poll(self):
            return self.returncode

        def wait(self):
            # Some tools can exit successfully while cancellation is in flight.
            self.returncode = 0
            return 0

    def stop(proc):
        proc.stopped = True
        proc.returncode = 0

    monkeypatch.setattr(toolchain.subprocess, "Popen", Process)
    monkeypatch.setattr(toolchain, "_stop_build_process", stop)
    monkeypatch.setattr(toolchain, "_iter_stream_lines", lambda stream: iter(["compiler alive\n"]))
    yield created
    assert toolchain._active_builds == []


def start(generator):
    while next(generator) != "compiler alive\n":
        pass


def test_a_capacity_check_queues_behind_an_upload_and_does_not_own_its_cancel(tmp_path, processes, monkeypatch):
    # Two arduino-cli compiles share the core cache and the library folder, and
    # overlapping ones have produced `ld: file truncated`: the check waits.
    monkeypatch.setattr(toolchain, "_FBUILD_LOCK_POLL_S", 0.01)
    upload_dir = tmp_path / "upload"
    check_dir = tmp_path / "check"
    for directory in (upload_dir, check_dir):
        directory.mkdir()
        (directory / "sketch.ino").write_text("void setup() {}")
    upload = firmware._compile_upload("Upload", upload_dir, "arduino:avr:uno", "COM7")
    check = firmware._compile_upload("Capacity check", check_dir, "arduino:avr:uno", "")
    try:
        start(upload)
        assert "[waiting]" in toolchain._background_build(lambda: next(check))()
        assert len(processes) == 1  # the check started no compiler beside the upload's
        assert toolchain._cancel_active_build() is True
        assert processes[0].stopped is True
        # Resume on another worker, as Starlette does for streamed responses.
        with ThreadPoolExecutor(max_workers=1) as worker:
            upload_log, upload_result = worker.submit(drain, upload).result()
            check_log, check_result = worker.submit(drain, check).result()
        assert upload_result == (toolchain._BUILD_CANCELLED, "compile")
        assert "CANCELLED" in upload_log
        assert check_result == (0, "compile")
        assert "CANCELLED" not in check_log
        assert processes[1].stopped is False
        assert len(processes) == 2  # neither run starts an upload process
    finally:
        upload.close()
        check.close()


def test_cancel_between_compile_and_upload_never_starts_flash(tmp_path, processes):
    (tmp_path / "sketch.ino").write_text("void setup() {}")
    upload = firmware._compile_upload("Upload", tmp_path, "arduino:avr:uno", "COM7")
    try:
        for line in upload:
            if "[compiled]" in line:
                break
        assert toolchain._cancel_active_build() is True
        log, (rc, phase) = drain(upload)
        assert rc == toolchain._BUILD_CANCELLED
        assert phase == "upload"
        assert "CANCELLED" in log
        assert len(processes) == 1
        assert "Upload complete" not in "".join(firmware._upload_result_lines(rc, phase, "COM7"))
    finally:
        upload.close()


def test_capacity_check_alone_cannot_be_cancelled(processes):
    check = toolchain._run_phase("Capacity check", ["compiler"])
    try:
        toolchain._background_build(lambda: start(check))()
        assert toolchain._cancel_active_build() is False
        assert drain(check)[1] == 0
        assert not processes[0].stopped
    finally:
        check.close()


def test_capacity_cancel_stops_only_the_check(tmp_path, processes):
    upload = toolchain._run_phase("Upload", ["compiler"])
    check = toolchain._run_phase("Capacity check", ["compiler"])
    try:
        start(upload)
        toolchain._background_build(lambda: start(check))()
        assert toolchain._cancel_active_build(background=True) is True
        assert processes[1].stopped is True
        assert processes[0].stopped is False
        assert drain(check)[1] == toolchain._BUILD_CANCELLED
        assert drain(upload)[1] == 0
        assert toolchain._cancel_active_build(background=True) is False
    finally:
        upload.close()
        check.close()


def test_closing_abandoned_stream_stops_process_and_unregisters_run(processes):
    build = toolchain._run_phase("Upload", ["compiler"])
    start(build)
    build.close()
    assert processes[0].stopped
    assert toolchain._cancel_active_build() is False


def test_cancel_during_process_creation_stops_new_process(monkeypatch, processes):
    create = toolchain.subprocess.Popen

    def create_and_cancel(*args, **kwargs):
        proc = create(*args, **kwargs)
        assert toolchain._cancel_active_build() is True
        return proc

    monkeypatch.setattr(toolchain.subprocess, "Popen", create_and_cancel)
    log, rc = drain(toolchain._run_phase("Upload", ["compiler"]))
    assert rc == toolchain._BUILD_CANCELLED
    assert "CANCELLED" in log
    assert processes[0].stopped


def test_cancel_after_phase_header_does_not_spawn_process(processes):
    build = toolchain._run_phase("Upload", ["compiler"])
    try:
        assert "=== Upload ===" in next(build)
        assert toolchain._cancel_active_build() is True
        log, rc = drain(build)
        assert rc == toolchain._BUILD_CANCELLED
        assert "CANCELLED" in log
        assert processes == []
    finally:
        build.close()


def test_cancel_stops_a_build_still_queued_for_the_lock(tmp_path, processes, monkeypatch):
    # Cancel used to be recorded and then ignored until the queue wait ended:
    # the upload sat queued for the full timeout and then said "busy".
    monkeypatch.setattr(toolchain, "_FBUILD_LOCK_POLL_S", 0.05)
    monkeypatch.setattr(toolchain, "_FBUILD_LOCK_TIMEOUT_S", 2)
    (tmp_path / "sketch.ino").write_text("void setup() {}")
    held = toolchain._fbuild_build_lock.acquire(0, 60)  # another build compiling
    upload = firmware._compile_upload("Upload", tmp_path, "arduino:avr:uno", "COM7")
    try:
        assert "[waiting]" in next(upload)
        started = time.monotonic()
        assert toolchain._cancel_active_build() is True
        log, (rc, phase) = drain(upload)
        assert time.monotonic() - started < 1.0
        assert rc == toolchain._BUILD_CANCELLED
        assert phase != "busy"
        assert "*** CANCELLED ***" in log
        assert "still running" not in log
        assert processes == []
        assert "DID NOT RUN" not in "".join(firmware._upload_result_lines(rc, phase, "COM7"))
    finally:
        upload.close()
        toolchain._fbuild_build_lock.release(held)


def test_cancel_wakes_a_queued_build_without_waiting_for_its_next_poll(tmp_path, processes, monkeypatch):
    monkeypatch.setattr(toolchain, "_FBUILD_LOCK_POLL_S", 5)
    monkeypatch.setattr(toolchain, "_FBUILD_LOCK_TIMEOUT_S", 30)
    (tmp_path / "sketch.ino").write_text("void setup() {}")
    held = toolchain._fbuild_build_lock.acquire(0, 60)
    upload = firmware._compile_upload("Upload", tmp_path, "arduino:avr:uno", "COM7")
    try:
        assert "[waiting]" in next(upload)
        with ThreadPoolExecutor(max_workers=1) as worker:
            result = worker.submit(drain, upload)
            time.sleep(0.2)  # the worker is blocked inside the lock's wait
            started = time.monotonic()
            assert toolchain._cancel_active_build() is True
            log, (rc, _phase) = result.result(timeout=5)
        assert time.monotonic() - started < 0.8
        assert rc == toolchain._BUILD_CANCELLED
        assert "*** CANCELLED ***" in log
    finally:
        upload.close()
        toolchain._fbuild_build_lock.release(held)


def test_a_check_queued_behind_an_upload_compiles_in_the_warm_sketch_folder(tmp_path, processes, monkeypatch):
    # arduino-cli keys its build cache on the sketch folder. The check used to
    # claim a folder before queueing: finding the upload's taken, it fell back
    # to a temp folder and, once the upload finished, rebuilt everything cold.
    monkeypatch.setattr(toolchain, "_FBUILD_LOCK_POLL_S", 0.01)
    monkeypatch.setattr(firmware, "_SKETCH_DIR_ROOT", tmp_path)
    upload = firmware._compile_upload_in_workspace(
        "Upload", "sketch", "void setup() {}\n", "arduino:avr:uno", "COM7")
    check = firmware._compile_upload_in_workspace(
        "Capacity check", "sketch", "void loop() {}\n", "arduino:avr:uno", "")
    try:
        start(upload)
        assert "[waiting]" in toolchain._background_build(lambda: next(check))()
        assert drain(upload)[1] == (0, "upload")
        _log, result = toolchain._background_build(lambda: drain(check))()
        assert result == (0, "compile")
        warm = str(tmp_path / "sketch")
        # Upload compile, upload flash, then the check's compile: one folder.
        assert [process.args[-1] for process in processes] == [warm, warm, warm]
        assert (tmp_path / "sketch" / "sketch.ino").read_text(encoding="utf-8") == "void loop() {}\n"
    finally:
        upload.close()
        check.close()


def test_two_builds_still_never_share_one_sketch_folder(tmp_path, processes, monkeypatch):
    # While the first build flashes it no longer holds the build lock but still
    # needs its folder: the second build gets a private one.
    monkeypatch.setattr(firmware, "_SKETCH_DIR_ROOT", tmp_path)
    upload = firmware._compile_upload_in_workspace(
        "Upload", "sketch", "void setup() {}\n", "arduino:avr:uno", "COM7")
    check = firmware._compile_upload_in_workspace(
        "Capacity check", "sketch", "void loop() {}\n", "arduino:avr:uno", "")
    try:
        for line in upload:
            if "· upload ===" in line:
                break  # compiled, lock released, now flashing from the folder
        _log, result = toolchain._background_build(lambda: drain(check))()
        assert result == (0, "compile")
        assert processes[-1].args[-1] != str(tmp_path / "sketch")
        assert (tmp_path / "sketch" / "sketch.ino").read_text(encoding="utf-8") == "void setup() {}\n"
        drain(upload)
    finally:
        upload.close()
        check.close()


def test_posix_cancel_signals_the_whole_process_group(monkeypatch):
    # Terminating the front-end alone left its compilers running.
    sent = []
    monkeypatch.setattr(toolchain, "sys", types.SimpleNamespace(platform="linux"))
    monkeypatch.setattr(toolchain.os, "killpg", lambda pid, sig: sent.append((pid, sig)), raising=False)

    class Proc:
        pid = 4321
        terminated = False

        def terminate(self):
            self.terminated = True

    proc = Proc()
    toolchain._stop_build_process(proc)
    assert sent == [(4321, signal.SIGTERM)]
    assert proc.terminated is False


def test_build_tools_start_as_their_own_process_group(monkeypatch, processes):
    monkeypatch.setattr(toolchain, "new_process_group", lambda: {"start_new_session": True})
    seen = []
    create = toolchain.subprocess.Popen

    def spy(*args, **kwargs):
        seen.append(kwargs)
        return create(*args, **kwargs)

    monkeypatch.setattr(toolchain.subprocess, "Popen", spy)
    assert drain(toolchain._run_phase("Upload", ["compiler"]))[1] == 0
    assert seen[0].get("start_new_session") is True
