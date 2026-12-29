"""The collector can close an abandoned build's generator on any thread, at any
allocation, and that cleanup takes the build-list lock. A thread that already
holds the lock must not wait on itself."""
import gc
import threading

import pytest

import firmware
import toolchain


def _abandon_a_running_build() -> None:
    """A build suspended mid-stream that only the collector can free."""
    @toolchain._with_build_run
    def build():
        yield "working\n"

    stream = build()
    next(stream)
    cycle: list = [stream]
    cycle.append(cycle)


def _finishes(work) -> bool:
    done = threading.Event()

    def run() -> None:
        work()
        done.set()

    threading.Thread(target=run, daemon=True).start()
    return done.wait(5)


def test_collecting_an_abandoned_build_under_the_build_list_lock_does_not_deadlock():
    gc.collect()
    before = len(toolchain._active_builds)
    _abandon_a_running_build()
    assert len(toolchain._active_builds) == before + 1

    def collect_while_locked() -> None:
        with toolchain._active_build_lock:
            gc.collect()

    assert _finishes(collect_while_locked), "the thread holding the lock waited on itself"
    assert len(toolchain._active_builds) == before



@pytest.mark.parametrize("lock", [
    toolchain._active_build_lock, firmware._flash_lock,
    firmware._monitor_lock, firmware._active_exports_lock,
], ids=["builds", "flash", "monitors", "exports"])
def test_a_lock_that_stream_cleanup_takes_can_be_taken_again_by_its_holder(lock):
    def take_twice() -> None:
        with lock:
            taken = lock.acquire(timeout=1)
            assert taken
            lock.release()

    assert _finishes(take_twice)
