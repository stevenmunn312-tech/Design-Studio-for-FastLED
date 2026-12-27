"""Copying a show onto an SD card in a reader attached to this computer."""
from __future__ import annotations

import json
import os
import platform
import plistlib
import shutil
import subprocess
from pathlib import Path

from fastapi import APIRouter, File, Form, UploadFile
from fastapi.responses import JSONResponse, StreamingResponse

from subprocess_flags import NO_CONSOLE_WINDOW

router = APIRouter()

# ── SD card in a reader ───────────────────────────────────────────────────────
# Serial is the universal path, but it is slow: a 7 MB song is minutes even at
# 921600. When the user has a card reader, writing the files straight to the
# mounted volume is seconds — so the studio offers it as a checkbox and drives
# it through these two endpoints.
#
# Only removable volumes are ever listed or written to. That is the whole guard
# here: the browser names a destination directory, and without the restriction
# this endpoint would be a "write anywhere on the host" primitive.

_SD_SUBDIRS = ("music", "shows", "video")
_DISKUTIL = "/usr/sbin/diskutil"
_DISKUTIL_TIMEOUT_S = 10


def _mac_volume_is_removable(path: str) -> bool:
    """True only when `diskutil` names this mount removable, physical media.

    A card in a built-in or USB reader and a USB stick report
    `RemovableMedia` (older macOS: `Removable`). An external SSD is ejectable
    but fixed media, a disk image is virtual, and a network share has no
    disk, so diskutil fails for it. Anything unclear is left out.
    """
    try:
        proc = subprocess.run(
            [_DISKUTIL, "info", "-plist", path],
            capture_output=True,
            timeout=_DISKUTIL_TIMEOUT_S,
            check=False,
            creationflags=NO_CONSOLE_WINDOW,
        )
        if proc.returncode != 0:
            return False
        info = plistlib.loads(proc.stdout)
    except Exception:
        return False
    if not isinstance(info, dict):
        return False
    if info.get("BusProtocol") == "Disk Image" or info.get("VirtualOrPhysical") == "Virtual":
        return False
    return info.get("RemovableMedia") is True or info.get("Removable") is True


def _listdir(path: str) -> list[str]:
    """The folder's entries, or none: another user's /media folder is not
    readable, and it must not hide this user's card."""
    try:
        return sorted(os.listdir(path))
    except OSError:
        return []


def _removable_drives() -> list[dict]:
    """Mounted removable volumes, as {path, label, freeBytes, totalBytes}.

    Deliberately conservative: a volume this cannot positively identify as
    removable is left out. Missing a card reader is an inconvenience the user
    can work around with the serial path; offering the system disk as a
    destination is not.
    """
    out: list[dict] = []

    def _entry(path: str, label: str) -> dict | None:
        try:
            usage = shutil.disk_usage(path)
        except OSError:
            return None  # a reader with no card in it
        return {"path": path, "label": label, "freeBytes": usage.free, "totalBytes": usage.total}

    if platform.system() == "Windows":
        import ctypes

        DRIVE_REMOVABLE = 2
        kernel32 = ctypes.windll.kernel32
        mask = kernel32.GetLogicalDrives()
        for i in range(26):
            if not mask & (1 << i):
                continue
            root = f"{chr(ord('A') + i)}:{os.sep}"
            if kernel32.GetDriveTypeW(ctypes.c_wchar_p(root)) != DRIVE_REMOVABLE:
                continue
            name = ctypes.create_unicode_buffer(261)
            try:
                kernel32.GetVolumeInformationW(
                    ctypes.c_wchar_p(root), name, 261, None, None, None, None, 0
                )
            except OSError:
                pass
            entry = _entry(root, name.value or "Removable disk")
            if entry:
                out.append(entry)
        return out

    if platform.system() == "Darwin":
        # /Volumes holds every mount: external SSDs, backup disks, disk
        # images and network shares as well as cards. Only a volume diskutil
        # reports as removable media is offered, as Windows offers only
        # DRIVE_REMOVABLE.
        boot = os.path.realpath("/")
        for name in sorted(os.listdir("/Volumes")) if os.path.isdir("/Volumes") else []:
            path = os.path.join("/Volumes", name)
            if not os.path.ismount(path) or os.path.realpath(path) == boot:
                continue
            if not _mac_volume_is_removable(path):
                continue
            entry = _entry(path, name)
            if entry:
                out.append(entry)
        return out

    # Linux: the desktop automounters put user-visible media under these two.
    # A card mounted by hand elsewhere is not discoverable this way, which is
    # the conservative half of the trade above.
    for base in ("/media", "/run/media"):
        roots = [os.path.join(base, d) for d in _listdir(base)]
        # /media/<user>/<label> on most distros, /media/<label> on some.
        for root in roots:
            candidates = (
                [os.path.join(root, d) for d in _listdir(root)]
                if os.path.isdir(root) and not os.path.ismount(root)
                else [root]
            )
            for path in candidates:
                if not os.path.ismount(path):
                    continue
                entry = _entry(path, os.path.basename(path))
                if entry:
                    out.append(entry)
    return out


@router.get("/api/removable-drives")
def removable_drives():
    """Mounted removable volumes the studio may write an SD card layout to."""
    try:
        return {"ok": True, "drives": _removable_drives()}
    except Exception as e:  # a platform quirk must not break the upload tab
        return {"ok": False, "error": str(e), "drives": []}


_COMPARE_CHUNK_BYTES = 1024 * 1024


def _already_on_card(dest: Path, data: bytes) -> bool:
    """Whether the card already holds this file.

    A song is judged by size alone: it is megabytes and the point of the card
    path is speed. Everything else is compared by content. A show is
    fixed-size records and an `.sdv` video's size follows only from its width,
    height and frame count, so a changed one often keeps its size. The card
    file is read in chunks and the first difference ends it.
    """
    if not dest.exists() or dest.stat().st_size != len(data):
        return False
    if dest.parent.name.lower() == "music":
        return True
    view = memoryview(data)
    offset = 0
    with open(dest, "rb") as card_file:
        while chunk := card_file.read(_COMPARE_CHUNK_BYTES):
            if view[offset:offset + len(chunk)] != chunk:
                return False
            offset += len(chunk)
    return offset == len(data)


def _sd_destination(drive: str, path: str) -> Path:
    """Resolve one SD path ("/music/song.mp3") under `drive`, or raise.

    The subdirectory is checked against a fixed list and the filename is
    reduced to its basename, so nothing the browser sends can climb out of the
    chosen volume.
    """
    parts = [seg for seg in path.replace("\\", "/").split("/") if seg not in ("", ".", "..")]
    if len(parts) != 2 or parts[0].lower() not in _SD_SUBDIRS:
        raise ValueError(f"refusing to write {path!r} — expected /music/…, /shows/… or /video/…")
    root = Path(drive).resolve()
    dest = (root / parts[0].lower() / os.path.basename(parts[1])).resolve()
    if root not in dest.parents:
        raise ValueError(f"refusing to write outside {drive}")
    return dest


@router.post("/api/sd-copy")
async def sd_copy(
    meta: str = Form(...),
    files: list[UploadFile] = File(default=[]),
):
    """Write the songs and shows straight onto a card in a reader.

    `meta` is JSON {"drive", "paths": [...]} where `paths[i]` is the SD
    destination for `files[i]`. A file already on the card is skipped (see
    `_already_on_card`) — that is what makes "the music is already on the card,
    just update the shows" the fast common case rather than a re-copy of every
    song.

    Streams progress as text, like the upload endpoints.
    """
    try:
        info = json.loads(meta)
        if not isinstance(info, dict):
            raise ValueError("expected a JSON object")
    except ValueError as exc:
        return JSONResponse({"ok": False, "error": f"meta is not valid JSON: {exc}"}, status_code=400)
    drive = (info.get("drive") or "").strip()
    paths = info.get("paths") or []

    allowed = {d["path"] for d in _removable_drives()}
    if drive not in allowed:
        # Either the card was pulled between listing and writing, or something
        # named a volume that was never offered. Both are refusals, not writes.
        return JSONResponse(
            {"ok": False, "error": f"{drive or '(none)'} is not a mounted removable drive"},
            status_code=400,
        )

    payloads = []
    for i, uf in enumerate(files):
        payloads.append((paths[i] if i < len(paths) else f"/{uf.filename}", await uf.read()))

    def stream():
        yield f"=== Writing to {drive} ({len(payloads)} file(s)) ===\n"
        written = skipped = 0
        try:
            for sd_path, data in payloads:
                dest = _sd_destination(drive, sd_path)
                if _already_on_card(dest, data):
                    yield f"  = {sd_path} (already on the card)\n"
                    skipped += 1
                    continue
                dest.parent.mkdir(parents=True, exist_ok=True)
                # Write beside the target and rename, so a card pulled mid-write
                # leaves the previous file intact instead of a truncated one the
                # player would try to open.
                tmp = dest.with_suffix(dest.suffix + ".part")
                with open(tmp, "wb") as f:
                    f.write(data)
                    f.flush()
                    os.fsync(f.fileno())
                os.replace(tmp, dest)
                yield f"  -> {sd_path} ({len(data)} bytes)\n"
                written += 1
            yield f"\nCard written — {written} file(s) copied, {skipped} already present.\n"
        except Exception as e:
            yield f"\n[error] {e}\n"

    return StreamingResponse(stream(), media_type="text/plain")
