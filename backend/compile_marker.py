"""Interrupted-compile markers, so an arduino-cli compile can be killed safely.

A killed compile can leave a truncated object that is newer than its source. A
later build then takes it as up to date and fails on `ld: file truncated`. So a
marker is written before each compile and removed when the compiler exits on its
own. One that is still there means the compiler was killed (or this helper
died), and `sweep` deletes what that compile wrote: every file in its build
folder and in the core cache modified since it started. Losing a complete object
only costs a recompile.

A running compile holds an OS lock on its marker, which the system releases if
the process dies, and `sweep` does nothing while any marker is locked.

Sketch sources are not touched: they live in the helper's `sketches/` folder,
and arduino-cli builds into its own cache.
"""
from __future__ import annotations

import hashlib
import json
import os
import platform
import stat
import tempfile
import threading
import time
import uuid
from pathlib import Path
from typing import BinaryIO

# A file this much older than the compile still counts as written by it.
_CLOCK_MARGIN_S = 2.0
_OPTIONS_FILE = "build.options.json"
# The locked byte sits far past the content: Windows locks are mandatory, and a
# lock on the content would stop the marker being read.
_LOCK_OFFSET = 1 << 30
_REPARSE_POINT = getattr(stat, "FILE_ATTRIBUTE_REPARSE_POINT", 0x400)

# Arming and sweeping never interleave within this helper.
_guard = threading.RLock()


def cache_roots(configured: str | None = None) -> list[Path]:
    """Every folder arduino-cli may be keeping its build cache in: the
    configured one (`ARDUINO_BUILD_CACHE_PATH`, or `build_cache.path` as
    `config dump` reports it), the current default (`<user cache>/arduino`) and
    the one before arduino-cli 1.0 (`<temp>/arduino`). Sweeping a folder that
    does not exist does nothing, so naming too many is harmless."""
    system = platform.system()
    if system == "Windows":
        user_cache = Path(os.environ.get("LOCALAPPDATA") or (Path.home() / "AppData" / "Local"))
    elif system == "Darwin":
        user_cache = Path.home() / "Library" / "Caches"
    else:
        user_cache = Path(os.environ.get("XDG_CACHE_HOME") or (Path.home() / ".cache"))
    roots = [Path(value).absolute()
             for value in (os.environ.get("ARDUINO_BUILD_CACHE_PATH"), configured) if value]
    roots += [user_cache / "arduino", Path(tempfile.gettempdir()) / "arduino"]
    return list(dict.fromkeys(roots))


def build_folder_name(sketch_dir: Path) -> str:
    """The folder under `<cache>/sketches` arduino-cli builds `sketch_dir` in:
    the upper-case MD5 of the sketch folder's absolute path."""
    return hashlib.md5(os.path.abspath(sketch_dir).encode("utf-8")).hexdigest().upper()


def _lock(handle: BinaryIO) -> bool:
    try:
        if os.name == "nt":
            import msvcrt

            handle.seek(_LOCK_OFFSET)
            msvcrt.locking(handle.fileno(), msvcrt.LK_NBLCK, 1)
        else:
            import fcntl

            fcntl.flock(handle.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
    except OSError:
        return False
    return True


def _close(handle: BinaryIO) -> None:
    try:
        if os.name == "nt":
            import msvcrt

            handle.seek(_LOCK_OFFSET)
            msvcrt.locking(handle.fileno(), msvcrt.LK_UNLCK, 1)
    except OSError:
        pass  # never locked; closing releases it either way
    finally:
        handle.close()


def _write(handle: BinaryIO, record: dict) -> None:
    handle.seek(0)
    handle.truncate()
    handle.write(json.dumps(record).encode("utf-8"))
    handle.flush()
    os.fsync(handle.fileno())


class CompileMarker:
    """The marker of one running compile, locked until `release`."""

    def __init__(self, path: Path, handle: BinaryIO):
        self.path = path
        # Set by whoever kills the compiler; a killed compile keeps its marker.
        self.killed = False
        self._handle: BinaryIO | None = handle

    def release(self) -> None:
        """Unlock, leaving the marker for `sweep`."""
        with _guard:
            if self._handle is not None:
                _close(self._handle)
                self._handle = None

    def discard(self) -> None:
        """The compiler exited by itself: nothing needs sweeping."""
        with _guard:
            self.release()
            try:
                self.path.unlink(missing_ok=True)
            except OSError:
                pass  # swept later, which only costs a recompile


def arm(marker_dir: Path, roots: list[Path], sketch_dir: Path) -> CompileMarker | None:
    """Write and lock the marker for a compile of `sketch_dir` about to start,
    or None when it cannot be written (the compile then must not be stopped
    for anyone's convenience)."""
    record = {
        "started": time.time(),
        "roots": [str(root) for root in roots],
        "buildFolder": build_folder_name(sketch_dir),
    }
    path = marker_dir / f"{uuid.uuid4().hex}.json"
    with _guard:
        handle = None
        try:
            marker_dir.mkdir(parents=True, exist_ok=True)
            handle = open(path, "x+b")  # noqa: SIM115 — held for the whole compile
            if _lock(handle):
                _write(handle, record)
                return CompileMarker(path, handle)
        except OSError:
            pass
        if handle is not None:
            _close(handle)
            path.unlink(missing_ok=True)
    return None


def _is_link(info: os.stat_result) -> bool:
    """A symlink, or on Windows a junction or other reparse point."""
    return stat.S_ISLNK(info.st_mode) or bool(getattr(info, "st_file_attributes", 0) & _REPARSE_POINT)


def _real_directory(path: Path) -> bool:
    try:
        info = os.lstat(path)
    except OSError:
        return False
    return stat.S_ISDIR(info.st_mode) and not _is_link(info)


class _Sweep:
    def __init__(self) -> None:
        self.removed = 0
        self.stuck: list[list] = []  # [path, mtime_ns] of files that would not go
        self.unread = False  # a folder could not be listed

    def delete(self, path: str, mtime_ns: int) -> None:
        try:
            os.unlink(path)
            self.removed += 1
        except FileNotFoundError:
            pass
        except OSError:
            self.stuck.append([path, mtime_ns])

    def folder(self, folder: str, cutoff: float, keep: str | None = None) -> None:
        """Delete the regular files under `folder` modified at or after
        `cutoff`. Links are neither followed nor removed."""
        try:
            entries = list(os.scandir(folder))
        except FileNotFoundError:
            return
        except OSError:
            self.unread = True
            return
        for entry in entries:
            try:
                info = entry.stat(follow_symlinks=False)
            except FileNotFoundError:
                continue
            except OSError:
                self.unread = True
                continue
            if _is_link(info):
                continue
            if stat.S_ISDIR(info.st_mode):
                self.folder(entry.path, cutoff, keep)
            elif stat.S_ISREG(info.st_mode) and info.st_mtime >= cutoff and entry.path != keep:
                self.delete(entry.path, info.st_mtime_ns)


def _options_readable(path: Path) -> bool:
    try:
        return isinstance(json.loads(path.read_text(encoding="utf-8")), dict)
    except (OSError, ValueError):
        return False


def _sweep_build_folder(sweep: _Sweep, folder: Path, cutoff: float, ours: bool) -> None:
    """arduino-cli wipes a build folder whose `build.options.json` names other
    options before it writes its own, so a readable one describes every object
    left and is kept: without it, a build for another board would reuse them.
    With no readable one, nothing says what the objects were built for, so the
    whole folder goes."""
    options = folder / _OPTIONS_FILE
    readable = _options_readable(options)
    before = sweep.removed + len(sweep.stuck)
    sweep.folder(str(folder), cutoff, keep=str(options) if readable else None)
    touched = sweep.removed + len(sweep.stuck) != before
    if not readable and (ours or touched):
        sweep.folder(str(folder), float("-inf"))


def _sweep_record(record: dict) -> _Sweep:
    cutoff = float(record["started"]) - _CLOCK_MARGIN_S
    roots = [Path(root) for root in record["roots"]]
    name = str(record["buildFolder"])
    if len(name) != 32 or not all(char in "0123456789ABCDEF" for char in name):
        raise ValueError("not a build folder name")
    sweep = _Sweep()
    ours = [root / "sketches" / name for root in roots if _real_directory(root / "sketches" / name)]
    folders = ours
    if not folders:
        # Not where expected (killed before arduino-cli made it, or a version
        # that names it differently): every build folder is looked at.
        for root in roots:
            try:
                folders += [child for child in (root / "sketches").iterdir() if _real_directory(child)]
            except FileNotFoundError:
                continue
            except OSError:
                sweep.unread = True
    for folder in folders:
        _sweep_build_folder(sweep, folder, cutoff, ours=folder.name == name)
    # A cache folder someone has linked to another drive is still the one the
    # compiler wrote in; only links found inside it are left alone.
    for root in roots:
        sweep.folder(str(root / "cores"), cutoff)
    return sweep


def _retry_stuck(pending: list) -> _Sweep:
    """Try again at the files a sweep could not delete. One rewritten since is a
    later compile's complete file, so it is left alone."""
    sweep = _Sweep()
    for path, mtime_ns in pending:
        try:
            info = os.lstat(path)
        except FileNotFoundError:
            continue
        except OSError:
            sweep.stuck.append([path, mtime_ns])
            continue
        if stat.S_ISREG(info.st_mode) and not _is_link(info) and info.st_mtime_ns == mtime_ns:
            sweep.delete(path, mtime_ns)
    return sweep


def sweep(marker_dir: Path) -> tuple[int, int]:
    """Clear up after every interrupted compile. Returns (files removed, markers
    kept for another try). Does nothing while any compile is running: its files
    are newer than an older marker too."""
    with _guard:
        held: list[tuple[Path, BinaryIO]] = []
        removed = kept = 0
        try:
            try:
                paths = sorted(marker_dir.glob("*.json"))
            except OSError:
                return 0, 0
            for path in paths:
                try:
                    handle = open(path, "r+b")  # noqa: SIM115 — closed below
                except OSError:
                    continue
                if not _lock(handle):
                    handle.close()
                    return 0, len(paths)
                held.append((path, handle))
            for path, handle in list(held):
                record: dict = {}
                try:
                    handle.seek(0)
                    record = json.loads(handle.read().decode("utf-8"))
                    pending = record.get("pending")
                    result = _retry_stuck(pending) if pending is not None else _sweep_record(record)
                except (ValueError, TypeError, KeyError, AttributeError):
                    result = _Sweep()  # cut off while being written: nothing had started
                except OSError:
                    kept += 1
                    continue
                removed += result.removed
                if result.stuck or result.unread:
                    kept += 1
                    if not result.unread:
                        try:
                            _write(handle, {**record, "pending": result.stuck})
                        except OSError:
                            pass
                    continue
                held.remove((path, handle))
                _close(handle)
                try:
                    path.unlink(missing_ok=True)
                except OSError:
                    kept += 1
        finally:
            for _path, handle in held:
                _close(handle)
        return removed, kept
