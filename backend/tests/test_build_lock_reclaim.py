"""The build lock is reclaimed only from a holder that is gone.

Reclaiming on silence alone took the lock from builds that were alive but
quiet (a long link, a library download that prints every 5 MB), put a second
build into the same caches, and left the first one running.
"""
import io
import threading
import time
import zipfile

import toolchain


def test_a_silent_holder_that_is_still_working_is_never_reclaimed():
    lock = toolchain._FbuildBuildLock()
    working = threading.Event()
    finish = threading.Event()

    @toolchain._with_build_run
    def holder():
        token = lock.acquire(0, 60)
        yield "holding\n"
        working.set()
        finish.wait(5)  # a compiler that prints nothing for a while
        lock.release(token)
        yield "done\n"

    build = holder()
    next(build)
    worker = threading.Thread(target=lambda: list(build))
    worker.start()
    try:
        assert working.wait(2)
        time.sleep(0.15)  # longer than the stale threshold below
        assert lock.acquire(0.3, 0.1) is None
    finally:
        finish.set()
        worker.join(5)
    token = lock.acquire(0, 60)
    assert token is not None
    lock.release(token)


def test_a_holder_abandoned_at_a_yield_is_reclaimed_and_stopped(monkeypatch):
    stopped = []
    monkeypatch.setattr(toolchain, "_stop_build_process", stopped.append)
    lock = toolchain._FbuildBuildLock()

    class Proc:
        def poll(self):
            return None  # still running, its output unread

    proc = Proc()

    @toolchain._with_build_run
    def holder():
        lock.acquire(0, 60)
        toolchain._build_context.run.proc = proc
        yield "holding\n"
        yield "resumed\n"

    build = holder()
    try:
        next(build)  # nobody pulls it again
        run = toolchain._active_builds[-1]
        time.sleep(0.15)
        token = lock.acquire(1, 0.1)
        assert token is not None
        # The old holder can never resume into the new holder's build.
        assert run.cancelled is True
        assert stopped == [proc]
        lock.release(token)
    finally:
        build.close()


def test_a_holder_with_no_build_run_still_falls_back_to_silence():
    # A script or test that takes the lock directly has no run to inspect.
    lock = toolchain._FbuildBuildLock()
    assert lock.acquire(1, 60) is not None
    time.sleep(0.12)
    assert lock.acquire(1, 0.1) is not None


def _archive_bytes():
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w") as bundle:
        bundle.writestr("Lib-1.0.0/library.properties", "version=1.0.0\n")
        # Incompressible, so the archive spans several 256 KB reads.
        bundle.writestr("Lib-1.0.0/src/blob.bin", bytes(range(256)) * 4096, compress_type=zipfile.ZIP_STORED)
    return buffer.getvalue()


class _Response(io.BytesIO):
    headers = {}

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        return False


def test_a_library_download_keeps_the_build_lock_fresh(tmp_path, monkeypatch):
    touches = []
    monkeypatch.setattr(toolchain._fbuild_build_lock, "touch", lambda: touches.append(1))
    monkeypatch.setattr(toolchain.urllib.request, "urlopen", lambda url, timeout=None: _Response(_archive_bytes()))

    generator = toolchain._fetch_pinned_library("Lib", "https://github.com/o/Lib", "1.0.0", tmp_path / "Lib")
    try:
        while True:
            next(generator)
    except StopIteration as stop:
        assert stop.value == 0
    assert len(touches) >= 4
