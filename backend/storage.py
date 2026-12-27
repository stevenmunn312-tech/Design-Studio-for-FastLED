"""The user's saved work on disk: the pattern library ("My Patterns") and
project files, with the native open/save dialogs and folder reveal.
"""
from __future__ import annotations

import contextlib
import hashlib
import json
import os
import platform
import re
import shutil
import subprocess
import tempfile
import threading
import time
import uuid
from collections.abc import Hashable
from dataclasses import dataclass, replace
from pathlib import Path

from fastapi import APIRouter, Body
from fastapi.responses import JSONResponse, Response

from subprocess_flags import NO_CONSOLE_WINDOW
from user_data import default_content_dir, default_data_dir

router = APIRouter()

# Saved projects and patterns are the user's own work, so every mode keeps them
# in Documents (see user_data.py), never inside a checkout or an installed
# bundle. FLS_CONTENT_DIR moves the whole folder; FLS_PATTERNS_DIR and
# FLS_PROJECTS_DIR move one part of it.
_CONTENT_OVERRIDES = ("FLS_CONTENT_DIR", "FLS_PATTERNS_DIR", "FLS_PROJECTS_DIR")
_CONTENT_DIR = Path(os.environ.get("FLS_CONTENT_DIR") or default_content_dir())

# Saved node-graph patterns ("My Patterns") live as one JSON file each in this
# folder, so users can share a pattern by simply sending the file. The browser
# can't write arbitrary folders, so it round-trips through the
# /api/patterns endpoints below. Override the location with FLS_PATTERNS_DIR.
_PATTERNS_DIR = Path(os.environ.get("FLS_PATTERNS_DIR") or (_CONTENT_DIR / "My Patterns"))
_PROJECT_FILE_SUFFIX = ".fastled-project.json"
_PROJECTS_DIR = Path(os.environ.get("FLS_PROJECTS_DIR") or (_CONTENT_DIR / "Projects"))
# Source checkouts kept "My Patterns" at the repository root until the library
# moved to the per-user data folder; startup moves those files across once.
_LEGACY_PATTERNS_DIR = Path(__file__).parent.parent / "My Patterns"
# Until 2026-11 the content folder was the per-user app-data folder; startup
# moves Projects and My Patterns from there into Documents. An overridden
# location is someone's deliberate choice (or an isolated test run), so it is
# never filled from the real app-data folder.
def _legacy_content_dir(environ=os.environ) -> Path | None:
    return None if any(environ.get(name) for name in _CONTENT_OVERRIDES) else default_data_dir()


_LEGACY_CONTENT_DIR = _legacy_content_dir()
# Which project files this helper wrote, by project id and the hash of the
# bytes it wrote. Kept beside the helper's own data, never in the Projects
# folder, so a file copied into that folder cannot bring its own entry.
_PROJECT_LEDGER = Path(os.environ.get("FLS_DATA_DIR") or Path(__file__).parent) / ".projects-written-here.json"
_project_file_lock = threading.RLock()
# Pattern saves write the new file before removing a stale copy under an
# older name. Two overlapping saves of one pattern would each delete the
# other's file; the lock serialises save, list and delete the way
# `_project_file_lock` does for projects.
_pattern_file_lock = threading.RLock()
_TIMESTAMP_FIELDS = ("updatedAt", "createdAt")


def _write_json_atomically(path: Path, payload: dict) -> None:
    """Write JSON so the last complete file survives a crash mid-write.

    A unique non-JSON temp file beside the target is invisible to the
    listings, then replaces the target in one rename. The temp file is
    flushed and fsynced first: a rename is durable on its own, but without
    the fsync a power cut can leave the renamed file empty or truncated.
    """
    temporary_path: Path | None = None
    try:
        with tempfile.NamedTemporaryFile(mode="w", encoding="utf-8", dir=path.parent,
                                         suffix=".tmp", delete=False) as temporary:
            temporary_path = Path(temporary.name)
            temporary.write(json.dumps(payload, indent=2))
            temporary.flush()
            os.fsync(temporary.fileno())
        temporary_path.replace(path)
    finally:
        if temporary_path is not None:
            temporary_path.unlink(missing_ok=True)


def _timestamp(value) -> float:
    """A sortable number for a saved file's `updatedAt`/`createdAt`.

    Hand-edited or older files can carry `null` or a string there; treating
    those as 0 keeps the listing sortable instead of raising a TypeError that
    turns the whole picker into "helper offline".
    """
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return 0
    if value != value:  # NaN compares unequal to itself
        return 0
    return value


def _timestamp_error(payload: dict) -> str | None:
    """Why a save's timestamps are unusable, or None when they are numbers.

    `null`/absent is tolerated (it reads as 0), but a string or object would
    defeat the stale-save guard and the listing sort, so it is refused.
    """
    for field in _TIMESTAMP_FIELDS:
        value = payload.get(field)
        if value is None:
            continue
        if isinstance(value, bool) or not isinstance(value, (int, float)) or value != value:
            return f"{field} must be a number"
    return None


# ── Saved patterns ("My Patterns") ────────────────────────────────────────────
# Each pattern is one JSON file (the SavedPattern the frontend store uses). The
# pattern's `id` is the stable identity; the filename is derived from its name
# purely so the folder is human-readable and shareable.
import re as _re  # local alias — only the patterns endpoints need it


# Windows treats these as devices even with an extension (`CON.json` will not
# create a file). The stem is what the check looks at, before `.json` or
# `.fastled-project.json` is appended.
_WINDOWS_DEVICE_NAMES = _re.compile(r"^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])$", _re.IGNORECASE)


def _sanitize_filename(name: str) -> str:
    """A safe, human-readable basename for a pattern file. Strips path
    separators and characters illegal on Windows, collapses whitespace, and
    trims length — never returns something that could escape the folder."""
    # Linux and macOS limit a file name to 255 bytes, not characters. This
    # leaves room for the extension and a suffix.
    cleaned = _re.sub(r'[<>:"/\\|?*\x00-\x1f]', "", name or "").strip().rstrip(". ")
    cleaned = _re.sub(r"\s+", " ", cleaned)
    cleaned = cleaned[:80].encode("utf-8", "ignore")[:200].decode("utf-8", "ignore") or "pattern"
    stem, dot, rest = cleaned.partition(".")
    if _WINDOWS_DEVICE_NAMES.fullmatch(stem):
        stem = f"{stem}_"
        cleaned = f"{stem}.{rest}" if dot else stem
    return cleaned


def _patterns_dir() -> Path:
    _PATTERNS_DIR.mkdir(parents=True, exist_ok=True)
    return _PATTERNS_DIR


def _merge_legacy_folder(legacy: Path, target: Path) -> int:
    """Move every JSON file from `legacy` into `target`, then remove `legacy`
    once it is empty. Each file is copied before its original is removed, so a
    failure part-way leaves every file in one place or the other. A name
    already taken by a different file gets a suffix, so nothing is overwritten.
    A file that will not move (locked, say) is left for the next start. Returns
    the files moved."""
    if not legacy.is_dir() or (target.exists() and legacy.resolve() == target.resolve()):
        return 0
    target.mkdir(parents=True, exist_ok=True)
    moved = 0
    for src in sorted(legacy.glob("*.json")):
        dest = target / src.name
        try:
            if dest.exists():
                if dest.read_bytes() == src.read_bytes():
                    src.unlink()
                    continue
                dest = target / _suffixed_name(src.name, uuid.uuid4().hex[:8])
            shutil.move(str(src), str(dest))
        except OSError as error:
            print(f"[content] {src} could not be moved to {target}: {error}")
            continue
        moved += 1
    with contextlib.suppress(OSError):
        legacy.rmdir()
    return moved


def _suffixed_name(name: str, suffix: str) -> str:
    """`Ember.json` -> `Ember-<suffix>.json`, keeping a project's double extension."""
    for extension in (_PROJECT_FILE_SUFFIX, ".json"):
        if name.lower().endswith(extension.lower()):
            return f"{name[:-len(extension)]}-{suffix}{name[-len(extension):]}"
    return f"{name}-{suffix}"


def migrate_legacy_content() -> int:
    """Startup: bring patterns and projects from their older locations. A folder
    that cannot be reached is tried again next start; the helper runs anyway."""
    folders = [(_LEGACY_PATTERNS_DIR, _PATTERNS_DIR)]
    if _LEGACY_CONTENT_DIR is not None:
        folders += [(_LEGACY_CONTENT_DIR / "My Patterns", _PATTERNS_DIR),
                    (_LEGACY_CONTENT_DIR / "Projects", _PROJECTS_DIR)]
    moved = 0
    for legacy, target in folders:
        try:
            moved += _merge_legacy_folder(legacy, target)
        except OSError as error:
            print(f"[content] {legacy} could not be moved to {target}: {error}")
    return moved


def _projects_dir() -> Path:
    _PROJECTS_DIR.mkdir(parents=True, exist_ok=True)
    return _PROJECTS_DIR


def _format_version(data) -> int:
    """A save's format version (src/state/saveFormat.ts). A file written
    before versions existed reads as 1."""
    version = data.get("formatVersion") if isinstance(data, dict) else None
    if isinstance(version, bool) or not isinstance(version, int):
        return 1
    return version


def _newer_file_for_id(files, file_id: str, incoming: dict) -> Path | None:
    """The file holding `file_id` when a newer app wrote it in a later format
    than `incoming`. An older app must not overwrite it: it loaded the file
    without the parts it does not know, so its save would drop them."""
    for f in files:
        try:
            existing = json.loads(f.read_text(encoding="utf-8"))
        except Exception:
            continue
        if (isinstance(existing, dict) and existing.get("id") == file_id
                and _format_version(existing) > _format_version(incoming)):
            return f
    return None


def _file_hash(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


# ── Project file index ───────────────────────────────────────────────────────
# Every autosave used to parse every project file three times (newer-format
# check, stale/base guard, stale-copy removal) and every listing parsed and
# hashed each file and then re-encoded all of them, so one save cost the whole
# folder. The index keeps, per file, the few fields those checks read. An entry
# is reused while the file's size, mtime and inode are unchanged (saves), or
# while its bytes hash the same (listings, which read the bytes anyway), so a
# save parses only the file it writes and stats the rest. The files on disk are
# unchanged; the index lives only in memory. Use it under `_project_file_lock`.
@dataclass(frozen=True)
class _ProjectHeader:
    stat_key: tuple[int, int, int]
    digest: str
    project_id: object
    updated_at: object
    format_version: int
    is_object: bool
    listable: bool
    # No NaN or Infinity: the bytes are valid JSON and can go into a listing
    # as they are. Python reads those words; a browser's JSON.parse does not.
    plain_json: bool
    sort_key: float


_project_index: dict[Path, _ProjectHeader] = {}


def _stat_key(path: Path) -> tuple[int, int, int]:
    info = path.stat()
    return (info.st_mtime_ns, info.st_size, info.st_ino)


def _parse_project_bytes(raw: bytes) -> tuple[object, bool]:
    """(parsed value or None when unreadable, whether it was plain JSON)."""
    nonstandard: list[str] = []

    def constant(name: str) -> float:
        nonstandard.append(name)
        return float(name)

    try:
        return json.loads(raw.decode("utf-8"), parse_constant=constant), not nonstandard
    except (UnicodeDecodeError, ValueError, RecursionError):
        return None, False


def _is_listable_project(data: object) -> bool:
    if not isinstance(data, dict):
        return False
    workspace = data.get("workspace")
    # The id keys the trust ledger, so it must be hashable (not a list).
    return bool(data.get("id") and isinstance(data.get("id"), Hashable) and data.get("name")
                and isinstance(workspace, dict) and isinstance(workspace.get("nodes"), list)
                and isinstance(workspace.get("edges"), list))


def _header_from_bytes(raw: bytes, stat_key: tuple[int, int, int], digest: str | None = None) -> _ProjectHeader:
    data, plain_json = _parse_project_bytes(raw)
    is_object = isinstance(data, dict)
    return _ProjectHeader(
        stat_key=stat_key,
        digest=digest or hashlib.sha256(raw).hexdigest(),
        project_id=data.get("id") if is_object else None,
        updated_at=data.get("updatedAt") if is_object else None,
        format_version=_format_version(data),
        is_object=is_object,
        listable=_is_listable_project(data),
        plain_json=plain_json,
        sort_key=_project_sort_key(data) if is_object else 0,
    )


def _project_header(path: Path) -> _ProjectHeader | None:
    """The index entry for one project file, read only when it changed."""
    try:
        key = _stat_key(path)
    except OSError:
        _project_index.pop(path, None)
        return None
    cached = _project_index.get(path)
    if cached is not None and cached.stat_key == key:
        return cached
    try:
        raw = path.read_bytes()
    except OSError:
        return None
    header = _header_from_bytes(raw, key)
    _project_index[path] = header
    return header


def _project_headers() -> list[tuple[Path, _ProjectHeader]]:
    """Every project file with its index entry, in filename order."""
    files = _iter_project_files()
    present = set(files)
    for gone in [path for path in _project_index if path not in present]:
        del _project_index[gone]
    out = []
    for path in files:
        header = _project_header(path)
        if header is not None:
            out.append((path, header))
    return out


def _projects_written_here() -> dict:
    """Project id to the hash of the file this helper last wrote for it.

    A project's `trusted` flag says its Formula and Code nodes may run, and
    the studio believes it for work made on this machine. A file that arrived
    some other way (copied in, synced, unzipped) must not be believed, so
    `list_projects` honours the flag only for files recorded here. The first
    run has no record: the files already in the folder are taken as this
    machine's, as they were before the record existed.
    """
    try:
        ledger = json.loads(_PROJECT_LEDGER.read_text(encoding="utf-8"))
        if isinstance(ledger, dict):
            return ledger
    except FileNotFoundError:
        pass
    except Exception:
        return {}
    ledger = {}
    for _path, header in _project_headers():
        if isinstance(header.project_id, str):
            ledger[header.project_id] = header.digest
    _save_projects_written_here(ledger)
    return ledger


def _save_projects_written_here(ledger: dict) -> None:
    try:
        _PROJECT_LEDGER.parent.mkdir(parents=True, exist_ok=True)
        _write_json_atomically(_PROJECT_LEDGER, ledger)
    except Exception:
        # Unwritable: the files it would have named open untrusted instead.
        pass


def _record_project_written(project_id: str, path: Path | None) -> None:
    """Note the file just written for `project_id`, or forget a deleted one."""
    ledger = _projects_written_here()
    if path is None:
        if ledger.pop(project_id, None) is None:
            return
    else:
        header = _project_header(path)
        ledger[project_id] = header.digest if header is not None else _file_hash(path)
    _save_projects_written_here(ledger)


def _iter_pattern_files():
    try:
        return sorted(_patterns_dir().glob("*.json"))
    except Exception:
        return []


def _iter_project_files():
    try:
        return _json_files(_projects_dir())
    except OSError:
        return []


def _json_files(folder: Path) -> list[Path]:
    """The folder's JSON files. Raises OSError when it cannot be listed, which
    `Path.glob` hides: a folder that is away must not read as an empty one."""
    return sorted(folder / name for name in os.listdir(folder) if name.endswith(".json"))


def _unreadable_entry(path: Path, file_id: object) -> dict:
    """One file a listing could not read, with its id when that is known. The
    browser keeps its copy of these instead of taking them as deleted."""
    return {"file": path.name, **({"id": file_id} if isinstance(file_id, str) and file_id else {})}


def _folder_unreadable(error: OSError) -> JSONResponse:
    return JSONResponse({"ok": False, "error": str(error)}, status_code=503)


def _is_kept_file(path: Path, keep: Path | None) -> bool:
    """Whether `path` is the file just written. After a rename that changes
    only the letter case, a disk that ignores case may still list the file
    under its old name; deleting that name would delete the new save."""
    if keep is None:
        return False
    if path == keep:
        return True
    try:
        return path.name.lower() == keep.name.lower() and os.path.samefile(path, keep)
    except OSError:
        return False


# The id each pattern and project file held when a save or listing last read it,
# kept across restarts: it says whose a file is when a lock later stops it being
# read.
_files_seen_lock = threading.Lock()


def _files_seen_path() -> Path:
    return _PROJECT_LEDGER.with_name(".files-seen.json")


def _files_seen() -> dict:
    try:
        seen = json.loads(_files_seen_path().read_text(encoding="utf-8"))
    except Exception:
        return {}
    return seen if isinstance(seen, dict) else {}


def _remember_files(folder: Path, found: dict[Path, object]) -> None:
    """Note whose each file in `found` is, and forget `folder`'s files that are
    gone."""
    with _files_seen_lock:
        seen = _files_seen()
        updated = {key: entry for key, entry in seen.items()
                   if Path(key).parent != folder or os.path.exists(key)}
        for path, file_id in found.items():
            try:
                info = path.stat()
            except OSError:
                continue
            updated[str(path)] = [file_id, info.st_mtime_ns, info.st_size]
        if updated == seen:
            return
        try:
            _files_seen_path().parent.mkdir(parents=True, exist_ok=True)
            _write_json_atomically(_files_seen_path(), updated)
        except Exception:
            # Unwritable: a locked file then counts as never read.
            pass


def _locked_file_is(path: Path, wanted_id: str) -> bool | None:
    """Whether a file that cannot be read is `wanted_id`'s, going by the last
    read of it. None when that cannot be told: never read, or another's and
    changed since."""
    try:
        file_id, mtime_ns, size = _files_seen()[str(path)]
        if file_id == wanted_id:
            return True
        info = path.stat()
    except (KeyError, TypeError, ValueError, OSError):
        return None
    return False if (info.st_mtime_ns, info.st_size) == (mtime_ns, size) else None


def _remove_files_for_id(pattern_id: str, keep: Path | None = None) -> list[Path]:
    """Delete any existing file(s) holding this pattern id, so a save that
    renames (and thus changes the derived filename) doesn't leave a stale copy.
    Returns the files that could not be removed. When none of this pattern's
    was removed, a locked file of unknown owner counts too: it may be this one."""
    failed: list[Path] = []
    unidentified: list[Path] = []
    removed = False
    for f in _iter_pattern_files():
        if _is_kept_file(f, keep):
            continue
        try:
            owner = json.loads(f.read_text(encoding="utf-8")).get("id")
        except FileNotFoundError:
            continue
        except OSError:
            if not f.is_dir():
                mine = _locked_file_is(f, pattern_id)
                if mine:
                    failed.append(f)
                elif mine is None:
                    unidentified.append(f)
            continue
        except Exception:
            continue
        if owner != pattern_id:
            continue
        try:
            f.unlink(missing_ok=True)
            removed = True
        except OSError:
            failed.append(f)
    return failed if failed or removed else unidentified


def _delete_failed(files: list[Path]) -> JSONResponse:
    names = ", ".join(f"“{f.name}”" for f in files)
    return JSONResponse(
        {"ok": False,
         "error": f"{names} could not be deleted: the file is in use or protected. "
                  "Close whatever is using it, then try again."},
        status_code=500,
    )


def _project_file_named_by_helper(path: Path, project_id: str) -> bool:
    """Whether the file has the name a save gives it: its project's own name,
    with the id added when that name was taken (`_unique_project_path`)."""
    try:
        name = json.loads(path.read_bytes()).get("name")
    except Exception:
        return False
    base = _sanitize_filename(str(name or ""))
    return path.name.lower() in {f"{base}{_PROJECT_FILE_SUFFIX}".lower(),
                                 f"{base}-{project_id}{_PROJECT_FILE_SUFFIX}".lower()}


def _remove_renamed_project_file(project_id: str, keep: Path) -> None:
    """Delete the file the project had before the save that wrote `keep`.

    Only that one: the bytes this helper last wrote, under the name it gave
    them. Any other file of the same project is a copy someone made by hand,
    such as a backup, and stays. The listing shows the newest of them."""
    last_written = _projects_written_here().get(project_id)
    for f, header in _project_headers():
        if (header.project_id != project_id or _is_kept_file(f, keep) or header.digest != last_written
                or not _project_file_named_by_helper(f, project_id)):
            continue
        try:
            f.unlink(missing_ok=True)
        except OSError:
            continue
        _project_index.pop(f, None)


def _remove_project_files_for_id(project_id: str) -> list[Path]:
    """Take a deleted project out of the folder. A copy made by hand is set
    aside as `.bak` rather than deleted: listed, it would bring the project
    back, and this helper did not name it. Returns the files of this project
    that are still there. When none of this project's was removed, a locked
    file of unknown owner counts too: it may be this one."""
    failed: list[Path] = []
    unidentified: list[Path] = []
    removed = False
    for f in _iter_project_files():
        # A file locked against reading keeps the entry from before the lock.
        header = _project_header(f) or _project_index.get(f)
        if header is None:
            if f.is_file():
                mine = _locked_file_is(f, project_id)
                if mine:
                    failed.append(f)
                elif mine is None:
                    unidentified.append(f)
            continue
        if header.project_id != project_id:
            continue
        try:
            if _project_file_named_by_helper(f, project_id):
                f.unlink(missing_ok=True)
            else:
                backup = f.with_name(f"{f.name}.bak")
                number = 2
                while backup.exists():
                    backup = f.with_name(f"{f.name}.{number}.bak")
                    number += 1
                f.rename(backup)
        except OSError:
            failed.append(f)
            continue
        removed = True
        _project_index.pop(f, None)
    return failed if failed or removed else unidentified


def _unique_path(base: str, pattern_id: str) -> Path:
    """`<base>.json`, disambiguated only when a *different* pattern already owns
    that filename (rare — two patterns sharing a name)."""
    d = _patterns_dir()
    candidate = d / f"{base}.json"
    if candidate.exists():
        try:
            if json.loads(candidate.read_text(encoding="utf-8")).get("id") != pattern_id:
                candidate = d / f"{base}-{pattern_id}.json"
        except Exception:
            candidate = d / f"{base}-{pattern_id}.json"
    return candidate


def _unique_project_path(base: str, project_id: str) -> Path:
    d = _projects_dir()
    candidate = d / f"{base}{_PROJECT_FILE_SUFFIX}"
    if candidate.exists():
        header = _project_header(candidate)
        if header is None or header.project_id != project_id:
            candidate = d / f"{base}-{project_id}{_PROJECT_FILE_SUFFIX}"
    return candidate


def _project_name_from_filename(name: str) -> str:
    base = re.sub(r"\.fastled-project\.json$", "", name, flags=re.I)
    base = re.sub(r"\.json$", "", base, flags=re.I)
    return base.strip() or "Untitled Project"


def _ensure_project_file_path(path: Path) -> Path:
    text = str(path)
    if text.lower().endswith(_PROJECT_FILE_SUFFIX.lower()):
        return path
    if text.lower().endswith(".json"):
        text = text[:-5]
    return Path(f"{text}{_PROJECT_FILE_SUFFIX}")


def _path_to_save_as(chosen: Path, project_id: str) -> Path:
    """The file Save As writes for the path a dialog returned.

    The dialog asks before replacing the file it returned. Once the suffix is
    added that can be a different file, one nobody agreed to replace: another
    project there is left alone and the next free name is used.
    """
    path = _ensure_project_file_path(chosen)
    if path == chosen:
        return path
    base = path.name[:-len(_PROJECT_FILE_SUFFIX)]
    number = 2
    while path.exists() and not _holds_project(path, project_id):
        path = path.with_name(f"{base} {number}{_PROJECT_FILE_SUFFIX}")
        number += 1
    return path


def _holds_project(path: Path, project_id: str) -> bool:
    try:
        data, _plain = _parse_project_bytes(path.read_bytes())
    except OSError:
        return False
    return isinstance(data, dict) and data.get("id") == project_id


# A dialog nobody answers (left open, or lost behind other windows) is closed
# after this long and reads as cancelled, so it cannot hold the one-dialog
# guard below for the rest of the session.
_DIALOG_TIMEOUT_S = 600
# One native dialog at a time. A second request while one is open answers 409
# at once instead of queueing behind it (the browser then offers its own file
# picker), so a dialog stuck behind the browser cannot wedge every later one.
_dialog_guard = threading.Lock()

# Give a Windows dialog a real topmost owner. Without one, Windows can place
# this helper-process dialog behind the browser/desktop shell; the API request
# then waits while the menu action appears to do nothing.
_WINDOWS_DIALOG_OWNER = (
    "$owner = New-Object System.Windows.Forms.Form; "
    "$owner.TopMost = $true; "
    "$owner.ShowInTaskbar = $false; "
    "$owner.FormBorderStyle = [System.Windows.Forms.FormBorderStyle]::None; "
    "$owner.Width = 1; $owner.Height = 1; "
    "$owner.StartPosition = [System.Windows.Forms.FormStartPosition]::CenterScreen; "
)
# The path is read back as UTF-8. PowerShell otherwise prints it in the console's
# old code page, which loses accented and non-Latin letters.
_WINDOWS_DIALOG_SETUP = (
    "[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false; "
    "Add-Type -AssemblyName System.Windows.Forms; "
    + _WINDOWS_DIALOG_OWNER
)
_WINDOWS_DIALOG_SHOW = (
    "$owner.Show(); $owner.Activate(); "
    "try { if ($dialog.ShowDialog($owner) -eq [System.Windows.Forms.DialogResult]::OK) { [Console]::Out.Write($dialog.FileName) } } "
    "finally { $owner.Close(); $owner.Dispose() }"
)


def _run_dialog_process(command: list[str], env: dict[str, str] | None = None) -> str | None:
    """The path a dialog subprocess printed, or None when cancelled, failed
    or left unanswered past `_DIALOG_TIMEOUT_S` (the child is killed)."""
    try:
        res = subprocess.run(
            command,
            capture_output=True,
            encoding="utf-8",
            errors="replace",
            env=env,
            check=False,
            timeout=_DIALOG_TIMEOUT_S,
            creationflags=NO_CONSOLE_WINDOW,
        )
    except subprocess.TimeoutExpired:
        return None
    if getattr(res, "returncode", 0) not in (0, None):
        return None
    return (res.stdout or "").strip() or None


def _show_windows_save_dialog(initial_dir: Path, initial_file: str) -> str | None:
    env = {
        **os.environ,
        "FLS_DIALOG_INITIAL_DIR": str(initial_dir),
        "FLS_DIALOG_FILE_NAME": initial_file,
    }
    script = (
        _WINDOWS_DIALOG_SETUP
        + "$dialog = New-Object System.Windows.Forms.SaveFileDialog; "
        "$dialog.InitialDirectory = $env:FLS_DIALOG_INITIAL_DIR; "
        "$dialog.FileName = $env:FLS_DIALOG_FILE_NAME; "
        "$dialog.Filter = 'Design Studio for FastLED Project (*.fastled-project.json)|*.fastled-project.json|All Files (*.*)|*.*'; "
        "$dialog.AddExtension = $true; "
        "$dialog.DefaultExt = 'fastled-project.json'; "
        + _WINDOWS_DIALOG_SHOW
    )
    return _run_dialog_process(["powershell", "-NoProfile", "-STA", "-Command", script], env)


def _show_windows_open_dialog(initial_dir: Path) -> str | None:
    env = {
        **os.environ,
        "FLS_DIALOG_INITIAL_DIR": str(initial_dir),
    }
    script = (
        _WINDOWS_DIALOG_SETUP
        + "$dialog = New-Object System.Windows.Forms.OpenFileDialog; "
        "$dialog.InitialDirectory = $env:FLS_DIALOG_INITIAL_DIR; "
        "$dialog.Filter = 'Design Studio for FastLED Project (*.json)|*.json|All Files (*.*)|*.*'; "
        "$dialog.Multiselect = $false; "
        + _WINDOWS_DIALOG_SHOW
    )
    return _run_dialog_process(["powershell", "-NoProfile", "-STA", "-Command", script], env)


# macOS: Tk must run on the process's main thread there, and FastAPI runs a
# sync route on a worker thread, so a Tk dialog would abort the helper. The
# dialogs come from AppleScript in a child process instead. Paths and names
# travel as `argv`, never spliced into the script. `activate` brings the
# dialog in front of the browser; `choose file` needs no Automation consent.
_MAC_OPEN_SCRIPT = (
    "on run argv",
    "try",
    "activate",
    "end try",
    'set chosen to choose file with prompt "Open Project" default location (POSIX file (item 1 of argv))',
    "return POSIX path of chosen",
    "end run",
)
_MAC_SAVE_SCRIPT = (
    "on run argv",
    "try",
    "activate",
    "end try",
    'set chosen to choose file name with prompt "Save Project" default name (item 2 of argv)'
    " default location (POSIX file (item 1 of argv))",
    "return POSIX path of chosen",
    "end run",
)


def _osascript_command(lines: tuple[str, ...], *args: str) -> list[str]:
    command = ["/usr/bin/osascript"]
    for line in lines:
        command += ["-e", line]
    return command + list(args)


def _show_mac_open_dialog(initial_dir: Path) -> str | None:
    # Cancel exits 1 ("User canceled", -128), which reads as None.
    return _run_dialog_process(_osascript_command(_MAC_OPEN_SCRIPT, str(initial_dir)))


def _show_mac_save_dialog(initial_dir: Path, initial_file: str) -> str | None:
    return _run_dialog_process(_osascript_command(_MAC_SAVE_SCRIPT, str(initial_dir), initial_file))


def _show_tk_save_dialog(initial_dir: Path, initial_file: str) -> str | None:
    import tkinter as tk
    from tkinter import filedialog

    root = tk.Tk()
    root.withdraw()
    root.attributes("-topmost", True)
    root.update()
    try:
        path = filedialog.asksaveasfilename(
            parent=root,
            title="Save Project",
            initialdir=str(initial_dir),
            initialfile=initial_file,
            defaultextension=".fastled-project.json",
            filetypes=[
                ("Design Studio for FastLED Project", "*.fastled-project.json"),
                ("All Files", "*.*"),
            ],
        )
        return path or None
    finally:
        root.destroy()


def _show_tk_open_dialog(initial_dir: Path) -> str | None:
    import tkinter as tk
    from tkinter import filedialog

    root = tk.Tk()
    root.withdraw()
    root.attributes("-topmost", True)
    root.update()
    try:
        path = filedialog.askopenfilename(
            parent=root,
            title="Open Project",
            initialdir=str(initial_dir),
            filetypes=[
                ("Design Studio for FastLED Project", "*.json"),
                ("JSON", "*.json"),
                ("All Files", "*.*"),
            ],
        )
        return path or None
    finally:
        root.destroy()


def _show_project_save_dialog(initial_file: str) -> Path | None:
    initial_dir = _projects_dir()
    system = platform.system()
    try:
        if system == "Windows":
            chosen = _show_windows_save_dialog(initial_dir, initial_file)
        elif system == "Darwin":
            chosen = _show_mac_save_dialog(initial_dir, initial_file)
        else:
            chosen = _show_tk_save_dialog(initial_dir, initial_file)
    except Exception:
        if system == "Darwin":
            return None  # never Tk off the main thread on macOS
        try:
            chosen = _show_tk_save_dialog(initial_dir, initial_file)
        except Exception:
            return None
    return Path(chosen) if chosen else None


def _show_project_open_dialog() -> Path | None:
    initial_dir = _projects_dir()
    system = platform.system()
    try:
        if system == "Windows":
            chosen = _show_windows_open_dialog(initial_dir)
        elif system == "Darwin":
            chosen = _show_mac_open_dialog(initial_dir)
        else:
            chosen = _show_tk_open_dialog(initial_dir)
    except Exception:
        if system == "Darwin":
            return None
        try:
            chosen = _show_tk_open_dialog(initial_dir)
        except Exception:
            return None
    return Path(chosen) if chosen else None


def _dialog_busy() -> JSONResponse:
    return JSONResponse(
        {"ok": False, "busy": True,
         "error": "A file dialog is already open. It may be behind the browser window."},
        status_code=409,
    )


@router.get("/api/patterns")
def list_patterns():
    """Every saved pattern on disk, newest first. `[]` when the folder is empty."""
    with _pattern_file_lock:
        try:
            files = _json_files(_patterns_dir())
        except OSError as error:
            return _folder_unreadable(error)
        out = []
        unreadable = []
        read: dict[Path, object] = {}
        for f in files:
            try:
                data = json.loads(f.read_text(encoding="utf-8"))
            except OSError:
                unreadable.append(_unreadable_entry(f, None))
                continue
            except Exception:
                # Skip an unreadable/hand-broken file rather than 500, but say so.
                read[f] = None
                unreadable.append(_unreadable_entry(f, None))
                continue
            read[f] = data.get("id") if isinstance(data, dict) else None
            if isinstance(data, dict) and data.get("id") and data.get("name"):
                try:
                    json.dumps(data, allow_nan=False)
                except ValueError:
                    # NaN or Infinity would fail the whole reply, not this file.
                    unreadable.append(_unreadable_entry(f, data.get("id")))
                    continue
                out.append(data)
        _remember_files(_patterns_dir(), read)
        out.sort(key=lambda p: _timestamp(p.get("createdAt")), reverse=True)
        return {"ok": True, "dir": str(_PATTERNS_DIR), "patterns": out, "unreadable": unreadable}


@router.post("/api/patterns")
def save_pattern(pattern: dict = Body(...)):
    """Write one pattern to its own file. Overwrites any existing file with the
    same `id` (so renames don't orphan the old file)."""
    pid = str(pattern.get("id") or "").strip()
    name = str(pattern.get("name") or "").strip()
    if not pid or not name or "subgraph" not in pattern:
        return JSONResponse({"ok": False, "error": "pattern needs id, name and subgraph"}, status_code=400)
    timestamp_error = _timestamp_error(pattern)
    if timestamp_error:
        return JSONResponse({"ok": False, "error": timestamp_error}, status_code=400)
    with _pattern_file_lock:
        newer = _newer_file_for_id(_iter_pattern_files(), pid, pattern)
        if newer:
            return {"ok": False, "newerFormat": True, "file": newer.name}
        path = _unique_path(_sanitize_filename(name), pid)
        # Defence in depth: never write outside the patterns folder.
        if _patterns_dir().resolve() not in path.resolve().parents:
            return JSONResponse({"ok": False, "error": "invalid pattern name"}, status_code=400)
        try:
            # Write first, then drop any stale copy under an older filename, so a
            # failed write never leaves the pattern with no file at all.
            _write_json_atomically(path, pattern)
            _remember_files(path.parent, {path: pid})
            _remove_files_for_id(pid, keep=path)
        except Exception as e:
            return JSONResponse({"ok": False, "error": str(e)}, status_code=500)
        return {"ok": True, "file": path.name}


@router.delete("/api/patterns/{pattern_id}")
def delete_pattern(pattern_id: str):
    """Delete the file(s) holding this pattern id."""
    with _pattern_file_lock:
        try:
            _json_files(_patterns_dir())
        except OSError as error:
            return _folder_unreadable(error)
        failed = _remove_files_for_id(pattern_id)
    return _delete_failed(failed) if failed else {"ok": True}


def _focus_windows_explorer(folder_name: str) -> bool:
    """Bring an already-open Explorer window for `folder_name` to the front.

    `os.startfile` reuses an existing Explorer window for the folder rather
    than opening a new one, and Windows' focus-stealing prevention then leaves
    that window sitting behind whatever app currently has focus (the browser).
    A single trick rarely beats that heuristic reliably across Windows
    versions, so this stacks three, checking `SetForegroundWindow`'s return
    value (0 = still blocked) before escalating:
      1. `AttachThreadInput` to the foreground thread + zero the
         foreground-lock timeout for the duration of the call.
      2. Minimize-then-restore — restoring from the taskbar is specifically
         exempt from the lock, so this forces the exemption path.
      3. Synthesize an Alt keypress first — a real input event on our thread
         resets the "last input" state the lock heuristic checks.
    Best-effort throughout: returns False (never raises) if the window can't
    be found, or all three still fail to focus it."""
    import ctypes
    from ctypes import wintypes

    user32 = ctypes.windll.user32
    kernel32 = ctypes.windll.kernel32

    # Explicit signatures — without these, ctypes defaults return types to
    # `c_int` (32-bit), silently truncating HWNDs on 64-bit Windows and making
    # every call below a no-op with no exception to show for it.
    user32.GetForegroundWindow.restype = wintypes.HWND
    user32.GetWindowThreadProcessId.argtypes = [wintypes.HWND, ctypes.POINTER(wintypes.DWORD)]
    user32.GetWindowThreadProcessId.restype = wintypes.DWORD
    user32.SetForegroundWindow.argtypes = [wintypes.HWND]
    user32.SetForegroundWindow.restype = wintypes.BOOL
    user32.ShowWindow.argtypes = [wintypes.HWND, ctypes.c_int]
    user32.BringWindowToTop.argtypes = [wintypes.HWND]
    user32.AttachThreadInput.argtypes = [wintypes.DWORD, wintypes.DWORD, wintypes.BOOL]
    kernel32.GetCurrentThreadId.restype = wintypes.DWORD

    found: list[int] = []
    seen_titles: list[str] = []  # every Explorer window seen, for diagnostics if nothing matches

    # Substring, case-insensitive: with Explorer's "show full path in title
    # bar" option on, the title is the whole path (e.g. `...\My Patterns`),
    # not the bare folder name — an exact match would silently find nothing,
    # every time, on any machine with that option set.
    needle = folder_name.lower()

    @ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HWND, wintypes.LPARAM)
    def _enum(hwnd, _lparam):
        if not user32.IsWindowVisible(hwnd):
            return True
        length = user32.GetWindowTextLengthW(hwnd)
        title = ctypes.create_unicode_buffer(length + 1)
        user32.GetWindowTextW(hwnd, title, length + 1)
        cls = ctypes.create_unicode_buffer(256)
        user32.GetClassNameW(hwnd, cls, 256)
        if cls.value in ("CabinetWClass", "ExploreWClass"):
            seen_titles.append(title.value)
            if needle in title.value.lower():
                found.append(hwnd)
        return True

    user32.EnumWindows(_enum, 0)
    if not found:
        print(f"[reveal] no Explorer window title matched {needle!r}; open Explorer windows: {seen_titles}")
        return False
    hwnd = found[-1]

    SPI_GETFOREGROUNDLOCKTIMEOUT = 0x2000
    SPI_SETFOREGROUNDLOCKTIMEOUT = 0x2001
    SPIF_SENDCHANGE = 0x2
    VK_MENU = 0x12
    KEYEVENTF_KEYUP = 0x2

    old_timeout = wintypes.DWORD(0)
    user32.SystemParametersInfoW(SPI_GETFOREGROUNDLOCKTIMEOUT, 0, ctypes.byref(old_timeout), 0)
    user32.SystemParametersInfoW(SPI_SETFOREGROUNDLOCKTIMEOUT, 0, 0, SPIF_SENDCHANGE)

    fg_hwnd = user32.GetForegroundWindow()
    cur_thread = kernel32.GetCurrentThreadId()
    fg_thread = user32.GetWindowThreadProcessId(fg_hwnd, None) if fg_hwnd else 0
    attached = bool(fg_thread and fg_thread != cur_thread and user32.AttachThreadInput(cur_thread, fg_thread, True))
    try:
        user32.ShowWindow(hwnd, 9)  # SW_RESTORE — un-minimize if needed
        ok = bool(user32.SetForegroundWindow(hwnd))

        if not ok:  # try #2: minimize-then-restore's exemption from the lock
            user32.ShowWindow(hwnd, 6)  # SW_MINIMIZE
            user32.ShowWindow(hwnd, 9)  # SW_RESTORE
            ok = bool(user32.SetForegroundWindow(hwnd))

        if not ok:  # try #3: a synthesized Alt keypress resets the input lock
            user32.keybd_event(VK_MENU, 0, 0, 0)
            ok = bool(user32.SetForegroundWindow(hwnd))
            user32.keybd_event(VK_MENU, 0, KEYEVENTF_KEYUP, 0)

        user32.BringWindowToTop(hwnd)
    finally:
        if attached:
            user32.AttachThreadInput(cur_thread, fg_thread, False)
        user32.SystemParametersInfoW(SPI_SETFOREGROUNDLOCKTIMEOUT, 0, old_timeout, SPIF_SENDCHANGE)
    return ok


@router.post("/api/patterns/reveal")
def reveal_patterns_folder():
    """Open the "My Patterns" folder in the OS file manager, focused."""
    path = _patterns_dir()
    try:
        system = platform.system()
        if system == "Windows":
            os.startfile(str(path))  # noqa: S606 — local-only helper, fixed folder
            # The window may take a beat to appear (new) or update (reused).
            for _ in range(20):
                try:
                    if _focus_windows_explorer(path.name):
                        break
                except Exception:
                    pass
                time.sleep(0.1)
        elif system == "Darwin":
            subprocess.run(["open", str(path)], check=True)
        else:
            subprocess.run(["xdg-open", str(path)], check=True)
    except Exception as e:
        return JSONResponse({"ok": False, "error": str(e)}, status_code=500)
    return {"ok": True}


@router.get("/api/projects")
def list_projects():
    """Every saved project on disk, newest first.

    Each file's bytes go into the reply as they are, so an unchanged project
    is read and hashed but never parsed or re-encoded. Only a file this helper
    did not write is parsed, to clear its `trusted` flag. A file holding NaN
    or Infinity is left out: the browser could not read the whole listing.

    A file left out because it could not be read (locked, damaged, NaN) is
    named in `unreadable`, and a folder that cannot be listed answers 503:
    the browser drops its copy of a project it believes was deleted. A JSON
    object with no id is no project and is passed over.
    """
    with _project_file_lock:
        written_here = _projects_written_here()
        try:
            files = _json_files(_projects_dir())
        except OSError as error:
            return _folder_unreadable(error)
        present = set(files)
        for gone in [path for path in _project_index if path not in present]:
            del _project_index[gone]
        unreadable: list[dict] = []
        entries: list[tuple[Path, _ProjectHeader, bytes]] = []
        read: dict[Path, object] = {}
        for f in files:
            header = _project_index.get(f)
            known_id = header.project_id if header is not None else None
            try:
                key = _stat_key(f)
                raw = f.read_bytes()
            except OSError:
                unreadable.append(_unreadable_entry(f, known_id))
                continue
            digest = hashlib.sha256(raw).hexdigest()
            if header is None or header.digest != digest:
                header = _header_from_bytes(raw, key, digest)
            elif header.stat_key != key:
                header = replace(header, stat_key=key)
            _project_index[f] = header
            read[f] = header.project_id
            if header.listable and header.plain_json:
                entries.append((f, header, raw))
            elif not header.is_object:
                unreadable.append(_unreadable_entry(f, known_id))
            elif header.project_id:
                unreadable.append(_unreadable_entry(f, header.project_id))
        _remember_files(_projects_dir(), read)
        entries.sort(key=lambda entry: entry[1].sort_key, reverse=True)
        parts: list[bytes] = []
        for f, header, raw in entries:
            # A file this helper did not write cannot vouch for itself.
            if written_here.get(header.project_id) == header.digest:
                parts.append(raw)
                continue
            data = json.loads(raw.decode("utf-8"))
            data["workspace"]["trusted"] = False
            try:
                parts.append(json.dumps(data, allow_nan=False).encode("utf-8"))
            except ValueError:
                # A number too large for a float reads as Infinity.
                unreadable.append(_unreadable_entry(f, header.project_id))
        body = b"".join([
            b'{"ok":true,"dir":', json.dumps(str(_PROJECTS_DIR)).encode("utf-8"),
            b',"unreadable":', json.dumps(unreadable).encode("utf-8"),
            b',"projects":[', b",".join(parts), b"]}",
        ])
        return Response(content=body, media_type="application/json")


def _project_sort_key(project: dict) -> float:
    """`updatedAt`, falling back to `createdAt` when it is absent or null."""
    updated = project.get("updatedAt")
    return _timestamp(updated if updated is not None else project.get("createdAt"))


@router.post("/api/projects")
def save_project(project: dict = Body(...)):
    """Write one project to its own file. Overwrites by stable id."""
    pid = str(project.get("id") or "").strip()
    name = str(project.get("name") or "").strip()
    workspace = project.get("workspace")
    if (not pid or not name or not isinstance(workspace, dict)
            or not isinstance(workspace.get("nodes"), list) or not isinstance(workspace.get("edges"), list)):
        return JSONResponse({"ok": False, "error": "project needs id, name and workspace"}, status_code=400)
    timestamp_error = _timestamp_error(project)
    if timestamp_error:
        return JSONResponse({"ok": False, "error": timestamp_error}, status_code=400)
    # The disk version the sender's copy was edited from (the browser's
    # `diskBase`). Bookkeeping for this check only, never written to the file.
    base = project.pop("baseUpdatedAt", None)
    with _project_file_lock:
        # The index re-reads only files that changed since it last saw them,
        # so these checks parse no other project's body (see `_project_index`).
        headers = _project_headers()
        incoming_version = _format_version(project)
        for existing_path, existing in headers:
            # An older app loaded the file without the parts it does not know,
            # so its save would drop them.
            if (existing.is_object and existing.project_id == pid
                    and existing.format_version > incoming_version):
                return {"ok": False, "newerFormat": True, "file": existing_path.name}
        # Autosave, explicit Save and pagehide can arrive out of order. Never
        # let an older snapshot replace the newer workspace already on disk.
        # Both sides go through `_timestamp` so a hand-edited file with a
        # null or string `updatedAt` compares as 0 instead of raising a
        # TypeError that used to be swallowed and let the older save through.
        for existing_path, existing in headers:
            if existing.project_id != pid:
                continue
            if _timestamp(existing.updated_at) > _timestamp(project.get("updatedAt")):
                return {"ok": True, "file": existing_path.name}
            # Newer by its clock, but edited from an older save than the
            # file now holds: another tab saved since, or the sender's copy
            # fell behind while the helper was away. Writing it would
            # throw that save away, so refuse and let the browser keep both.
            # A save naming no base is refused too: its copy never came
            # from this file, so its clock proves nothing. That was the
            # 2026-10-30 Music Player 3 loss, a browser copy too old to
            # carry a base, stamped newer by an automatic edit.
            if not isinstance(base, (int, float)) or _timestamp(existing.updated_at) > base:
                return {"ok": False, "conflict": True, "file": existing_path.name}
        path = _unique_project_path(_sanitize_filename(name), pid)
        if _projects_dir().resolve() not in path.resolve().parents:
            return JSONResponse({"ok": False, "error": "invalid project name"}, status_code=400)
        try:
            _write_json_atomically(path, project)
            _remove_renamed_project_file(pid, keep=path)
            _record_project_written(pid, path)
            _remember_files(path.parent, {path: pid})
        except Exception as e:
            return JSONResponse({"ok": False, "error": str(e)}, status_code=500)
        return {"ok": True, "file": path.name}


@router.post("/api/projects/dialog/open")
def open_project_dialog():
    """Open a native OS file dialog and return the chosen project's raw JSON."""
    if not _dialog_guard.acquire(blocking=False):
        return _dialog_busy()
    try:
        path = _show_project_open_dialog()
    finally:
        _dialog_guard.release()
    if not path:
        return {"ok": False, "canceled": True}
    try:
        text = path.read_text(encoding="utf-8")
    except Exception as e:
        return JSONResponse({"ok": False, "error": str(e)}, status_code=500)
    return {"ok": True, "canceled": False, "text": text, "name": path.name}


@router.post("/api/projects/dialog/save")
def save_project_dialog(project: dict = Body(...)):
    """Open a native OS save dialog, write the chosen project file, and return the saved payload."""
    pid = str(project.get("id") or "").strip()
    name = str(project.get("name") or "").strip()
    workspace = project.get("workspace")
    if (not pid or not name or not isinstance(workspace, dict)
            or not isinstance(workspace.get("nodes"), list) or not isinstance(workspace.get("edges"), list)):
        return JSONResponse({"ok": False, "error": "project needs id, name and workspace"}, status_code=400)
    timestamp_error = _timestamp_error(project)
    if timestamp_error:
        return JSONResponse({"ok": False, "error": timestamp_error}, status_code=400)

    initial_file = f"{_sanitize_filename(name)}{_PROJECT_FILE_SUFFIX}"
    if not _dialog_guard.acquire(blocking=False):
        return _dialog_busy()
    try:
        path = _show_project_save_dialog(initial_file)
    finally:
        _dialog_guard.release()
    if not path:
        return {"ok": False, "canceled": True}
    path = _path_to_save_as(path, pid)

    saved_project = {
        **project,
        "name": _project_name_from_filename(path.name),
    }
    try:
        _write_json_atomically(path, saved_project)
        if path.parent.resolve() == _projects_dir().resolve():
            with _project_file_lock:
                _record_project_written(pid, path)
                _remember_files(_projects_dir(), {path: pid})
    except Exception as e:
        return JSONResponse({"ok": False, "error": str(e)}, status_code=500)
    return {"ok": True, "canceled": False, "project": saved_project, "path": str(path)}


@router.delete("/api/projects/{project_id}")
def delete_project(project_id: str):
    """Delete the file(s) holding this project id."""
    with _project_file_lock:
        try:
            _json_files(_projects_dir())
        except OSError as error:
            return _folder_unreadable(error)
        failed = _remove_project_files_for_id(project_id)
        if failed:
            # The ledger entry stays with the file, so it stays trusted.
            return _delete_failed(failed)
        _record_project_written(project_id, None)
    return {"ok": True}
