"""Cached `--version` answers for the build engines.

`/api/health` is polled by every open tab and named the arduino-cli and fbuild
versions by starting both programs on each call: two process launches per
poll, each up to seconds on a cold Windows machine with a virus scanner. A
version changes only when the program does, so the answer is kept per
executable and re-asked when its path, size or modification time changes (a
locate, install or upgrade rewrites or replaces it), after `_TTL_S` as a
backstop, or when `invalidate()` is called. A failed ask is retried sooner.
"""
from __future__ import annotations

import os
import subprocess
import threading
import time
from collections.abc import Sequence

from subprocess_flags import NO_CONSOLE_WINDOW

_TTL_S = 15 * 60
_FAILED_TTL_S = 30
_TIMEOUT_S = 15

_lock = threading.Lock()
# (executable, args) -> (identity of the file, when asked, answer)
_cache: dict[tuple[str, tuple[str, ...]], tuple[tuple[int, int] | None, float, str | None]] = {}


def _identity(executable: str) -> tuple[int, int] | None:
    try:
        info = os.stat(executable)
    except OSError:
        return None  # a bare name on PATH: the TTL alone refreshes it
    return (info.st_mtime_ns, info.st_size)


def _ask(executable: str, args: Sequence[str]) -> str | None:
    try:
        proc = subprocess.run([executable, *args], capture_output=True, text=True,
                              timeout=_TIMEOUT_S, creationflags=NO_CONSOLE_WINDOW)
    except Exception:
        return None
    return (proc.stdout or "").strip() or None


def tool_version(executable: str | None, args: Sequence[str]) -> str | None:
    """What `executable *args` printed, from the cache when the file is unchanged."""
    if not executable:
        return None
    key = (executable, tuple(args))
    identity = _identity(executable)
    now = time.monotonic()
    # Held across the ask, so overlapping health polls start one process
    # between them rather than one each.
    with _lock:
        cached = _cache.get(key)
        if cached is not None:
            cached_identity, asked_at, answer = cached
            ttl = _TTL_S if answer is not None else _FAILED_TTL_S
            if cached_identity == identity and now - asked_at < ttl:
                return answer
        answer = _ask(executable, args)
        _cache[key] = (identity, time.monotonic(), answer)
        return answer


def invalidate() -> None:
    """Forget every cached answer (after a toolchain install or upgrade)."""
    with _lock:
        _cache.clear()
