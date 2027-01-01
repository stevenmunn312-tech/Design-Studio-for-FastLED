"""Compiling, uploading and talking to a board: sketch workspaces, size and
overflow reports, the compile-only capacity check, serial ports and the serial
monitor, and the compile, upload and show-upload endpoints.
"""
from __future__ import annotations

import collections
import contextlib
import json
import os
import platform
import re
import shutil
import subprocess
import sys
import tempfile
import threading
import time
import uuid
from collections.abc import Callable, Iterable
from pathlib import Path

from fastapi import APIRouter, Body, File, Form, Request, UploadFile
from fastapi.responses import FileResponse, JSONResponse, StreamingResponse
from fastapi.routing import APIRoute

import streaming
import tool_versions
import toolchain
import wireless_update
from subprocess_flags import NO_CONSOLE_WINDOW

router = APIRouter()

# ── Compile / upload / serial helpers ─────────────────────────────────────────
# These must match the receiver the player sketch carries — see
# `src/codegen/playerSketchGenerator.ts` (`PROV_CHUNK`, and the `BAUD` command
# it answers). The device is generated and flashed by the same release as this
# file, so they move together, but a mismatch stalls a transfer rather than
# failing it loudly.
CHUNK = 4096            # serial transfer block size — must match PROV_CHUNK
PROVISION_BAUD = 921600  # negotiated after the handshake; falls back to 115200


# One reused directory per sketch name, so arduino-cli can find its own build
# cache again. It keys that cache on a hash of the *sketch path*
# (`~/.cache/arduino/sketches/<hash>` — `%LOCALAPPDATA%\arduino\sketches` on
# Windows), so the old `tempfile.mkdtemp()` per build meant every compile was a
# cache miss: the whole of FastLED rebuilt every time, and the result left
# behind. Measured on this machine before the change, that cache held 215
# directories and 16 GB, none of it ever reused.
#
# Only the compiled core survived across builds, in a separate path-independent
# cache — which is why arduino-cli was still faster than a cold fbuild but never
# got faster on a second run of the same design.
_SKETCH_DIR_ROOT = toolchain._BUILD_DIR / "sketches"

# A shared directory needs a guard: a capacity check and an upload can run at
# once, and two builds writing different sketches into one folder would flash a
# binary built from the other one's source. Held for the whole compile, keyed by
# sketch name.
_sketch_dir_locks: dict[str, threading.Lock] = {}
_sketch_dir_locks_guard = threading.Lock()


def _sketch_dir_lock(name: str) -> threading.Lock:
    with _sketch_dir_locks_guard:
        return _sketch_dir_locks.setdefault(name, threading.Lock())


def _files_kw(files: dict[str, str]) -> dict:
    """The `files=` argument for a build call, only when there are any: a
    single-file sketch takes the call it always took."""
    return {"files": files} if files else {}


def _dir_takes_wireless_updates(sketch_dir: Path) -> bool:
    return any(toolchain._takes_wireless_updates(path.read_text(encoding="utf-8"))
               for path in sketch_dir.glob("*.ino"))


# The SD player's sketch workspace, shared by its upload and its capacity check.
PLAYER_SKETCH = "player"


@contextlib.contextmanager
def _sketch_workspace(name: str, ino: str, files: dict[str, str] | None = None):
    """Yield the <name>/<name>.ino directory to compile `ino` from (arduino-cli
    needs the folder name to match the sketch). `files` are the sibling files
    the sketch includes — a show's one header per pattern — written beside it.

    Normally that is the reused per-name directory, whose stable path is what
    lets arduino-cli hit its build cache. The sketch is written only if it
    differs, so a re-upload of an unchanged design doesn't invalidate the cached
    sketch object either.

    When another build already holds the directory, this falls back to a private
    temp directory and removes it afterwards — the pre-cache behaviour. Losing
    the cache costs a slow build; sharing the directory would cost a wrong one,
    and a second build waiting for the first would take just as long as the cold
    build it was trying to avoid."""
    if "#include <Audio.h>" in ino:
        # Arduino CLI 1.5.1 can reuse the sketch object after --library selects
        # a different Audio.h, linking old method signatures against the new
        # library. Tie source identity to the pinned API without discarding
        # the expensive library cache on every build.
        ino = f"// FLS-PLAYER-AUDIO: {toolchain._PLAYER_AUDIO_VERSION}\n{ino}"
    if toolchain._IRREMOTE_INCLUDE in ino:
        # Same reason: a pin bump must change the sketch bytes arduino-cli
        # hashes, or it will link an IR sketch against the previous release.
        ino = f"// FLS-IRREMOTE: {toolchain._IRREMOTE_VERSION}\n{ino}"
    if toolchain._VL53L0X_INCLUDE in ino:
        # Same reason: a pin bump must change the sketch bytes arduino-cli hashes.
        ino = f"// FLS-VL53L0X: {toolchain._VL53L0X_VERSION}\n{ino}"
    if toolchain._VL53L1X_INCLUDE in ino:
        ino = f"// FLS-VL53L1X: {toolchain._VL53L1X_VERSION}\n{ino}"
    if toolchain._VL53L4CD_INCLUDE in ino:
        ino = f"// FLS-VL53L4CD: {toolchain._VL53L4CD_VERSION}\n{ino}"
    if toolchain._BLUETOOTH_A2DP_INCLUDE in ino:
        # Same reason: a pin bump must change the sketch bytes arduino-cli hashes.
        ino = (f"// FLS-BLUETOOTH-AUDIO: {toolchain._BLUETOOTH_A2DP_VERSION} "
               f"{toolchain._BLUETOOTH_AUDIO_TOOLS_VERSION}\n{ino}")
    lock = _sketch_dir_lock(name)
    if lock.acquire(blocking=False):
        try:
            sketch_dir = _SKETCH_DIR_ROOT / name
            sketch_dir.mkdir(parents=True, exist_ok=True)
            toolchain._write_if_changed(sketch_dir / f"{name}.ino", ino)
            toolchain._write_sketch_files(sketch_dir, files or {})
            if toolchain._LVGL_INCLUDE_MARKER in ino:
                toolchain._write_if_changed(sketch_dir / "lv_conf.h", toolchain._lv_conf_for_sketch(ino))
            yield sketch_dir
        finally:
            lock.release()
        return
    work = Path(tempfile.mkdtemp(prefix="fls_"))
    try:
        sketch_dir = work / name
        sketch_dir.mkdir()
        toolchain._write_if_changed(sketch_dir / f"{name}.ino", ino)
        toolchain._write_sketch_files(sketch_dir, files or {})
        if toolchain._LVGL_INCLUDE_MARKER in ino:
            toolchain._write_if_changed(sketch_dir / "lv_conf.h", toolchain._lv_conf_for_sketch(ino))
        yield sketch_dir
    finally:
        shutil.rmtree(work, ignore_errors=True)


# arduino-cli prints these at the end of a successful compile. The percentages
# are measured against the board's real limits (for ESP32 that's the app
# *partition*, not the whole chip), so parsing them is authoritative.
_FLASH_RE = re.compile(r"Sketch uses (\d+) bytes \((\d+)%\) of program storage", re.I)
_RAM_RE = re.compile(r"Global variables use (\d+) bytes \((\d+)%\) of dynamic memory", re.I)

# Substrings the linker/toolchain emit when the binary is too big to fit. These
# vary by core (AVR: "region `text' overflowed"; ESP32: "will not fit in
# region"; etc.), so match loosely — the compile has already failed regardless.
_OVERFLOW_MARKERS = (
    "overflowed by", "will not fit in region", "section exceeds",
    "does not fit in region", "sketch too big", "flash overflow",
    "not enough room", "exceeds the maximum",
)

# Warn (but still upload) once usage crosses this — little headroom left.
_SIZE_WARN_PCT = 90


def _size_report(lines):
    """Pull flash/RAM usage percentages out of a compile phase's output.
    Returns {"flash": pct|None, "ram": pct|None} (percentages, ints)."""
    text = "".join(lines)
    flash = _FLASH_RE.search(text)
    ram = _RAM_RE.search(text)
    return {
        "flash": int(flash.group(2)) if flash else None,
        "ram": int(ram.group(2)) if ram else None,
    }


def _looks_like_overflow(lines):
    text = "".join(lines).lower()
    return any(marker in text for marker in _OVERFLOW_MARKERS)


def _overflow_region_kind(region: str) -> str | None:
    """Map common linker region names to the resource the user can change."""
    name = region.lower().lstrip(".")
    if any(marker in name for marker in ("text", "irom", "flash", "rodata")):
        return "flash"
    if any(marker in name for marker in ("dram", "iram", "bss", "data", "noinit")):
        return "ram"
    return None


def _overflow_details(lines) -> list[tuple[str, int, str | None]]:
    """Return each linker region's largest reported overflow."""
    largest_by_region: dict[str, int] = {}
    for region, amount in _LD_OVERFLOW_RE.findall("".join(lines)):
        byte_count = int(amount.replace(",", ""))
        largest_by_region[region] = max(byte_count, largest_by_region.get(region, 0))
    return [
        (region, amount, _overflow_region_kind(region))
        for region, amount in largest_by_region.items()
    ]


def _overflow_message(fqbn: str, lines, measured: dict[str, int] | None = None) -> str:
    """Explain an overflow using region-specific facts and useful remedies."""
    details = _overflow_details(lines)
    kinds = {kind for _, _, kind in details if kind is not None}
    body: list[str] = [f"\n=== ✗ Too big for {fqbn} ===\n"]

    if details:
        for region, amount, kind in details:
            label = f"{kind.upper()} " if kind else ""
            body.append(f"  {label}region `{region}` overflowed by {amount:,} bytes.\n")
    elif measured:
        readings = ", ".join(f"{kind} {percent}%" for kind, percent in measured.items())
        body.append(f"  The build linked, but it does not fit: {readings}.\n")
        kinds.update(measured)
    else:
        body.append("  This design is larger than a linker memory region can hold.\n")

    if "ram" in kinds:
        body.extend((
            "  To reduce RAM, use fewer or smaller screens and displays, or move\n",
            "  LED buffers to PSRAM on a PSRAM-equipped board.\n",
            "  Flash partition schemes do not increase RAM.\n",
        ))
    if "flash" in kinds:
        body.extend((
            "  To reduce flash, try fewer patterns in the collection, a smaller\n",
            "  matrix, or fewer heavy nodes (Image / audio / field) — or choose a\n",
            "  board or ESP32 partition scheme with more flash.\n",
        ))
    if not kinds:
        body.extend((
            "  See the linker output, reduce the resources stored in that region, or\n",
            "  choose a board with more of that memory.\n",
        ))
    body.append("  [size-error] won't fit on this board\n")
    return "".join(body)


# Successful builds retained for upload-only retries. Every fresh compile
# invalidates its workspace entry before touching shared build artifacts.
_compiled_uploads: dict[str, tuple] = {}


def _wait_for_build_lock(label, target: tuple[str, str] | None = None):
    """Take the helper's build lock, narrating any wait. Returns the token, or
    None after `_FBUILD_LOCK_TIMEOUT_S`, having said why nothing was built.

    `target` is the (sketch folder, board) a streamed build is about to
    compile. Behind a holder whose browser has gone, it has that holder's
    arduino-cli compile stopped (`toolchain._stop_abandoned_compile`) unless
    both are for the same target. Otherwise (the same target, a flash, or an
    fbuild build) the holder is waited for: that time does not count towards
    the limit, the wait says what it is for and allows
    `_ABANDONED_BUILD_WAIT_S`. A capacity check stops nothing and keeps the
    short limit: the frontend retries it.

    One build at a time, whichever engine runs it. fbuild's project scaffold is
    one shared directory; arduino-cli's core cache and library folder are shared
    by every sketch, and two compiles overlapping in them have produced
    `ld: file truncated`. An upload and a capacity check are the usual pair.

    The wait is taken in slices instead of one blocking `acquire`, and narrated.
    The UI derives its status from this stream, so a build queued behind
    another one used to produce no output at all for up to the timeout: the
    Upload button sat on "Starting…" for three minutes with nothing to
    distinguish queued from compiling from wedged.

    Cancel reaches a queued build too: the wait stops as soon as this run is
    cancelled (`_cancel_active_build` wakes the lock), says so, and returns
    None; `_lock_refusal` then reports a cancel rather than a busy refusal."""
    lock = toolchain._fbuild_build_lock
    run = getattr(toolchain._build_context, "run", None)

    def cancelled() -> bool:
        return bool(run is not None and run.cancelled) or toolchain._build_was_abandoned()

    def holder_abandoned() -> bool:
        return not (run is not None and run.background) and lock.holder_was_abandoned()

    # Waits behind a wanted build and behind an abandoned one are clocked apart.
    waited = 0.0
    finishing = 0.0
    token = lock.acquire(0, toolchain._FBUILD_LOCK_STALE_S, should_stop=cancelled)
    if token is None and not cancelled():
        explained = ""
        earlier = ("\n  [waiting] an earlier build, started by a page that has since closed or "
                   "reloaded, is still ")
        notes = {
            "stopped": (earlier + "compiling.\n"
                        "  Stopping it so yours can start, and clearing what it had half written "
                        "from the build cache.\n"),
            "same": (earlier + "running.\n"
                     "  It is compiling the same sketch folder for the same board, so it is left "
                     "to finish: yours reuses what it builds.\n"),
            "running": (earlier + "running.\n"
                        "  It is left to finish, because it is at a step that is not safe to stop "
                        "part-way.\n"
                        "  Yours starts as soon as it is done.\n"),
        }
        state = ""
        if not holder_abandoned():
            yield ("\n  [waiting] another build is running — "
                   "queued behind it, nothing is wrong\n")
        while token is None and not cancelled():
            orphan = holder_abandoned()
            if orphan:
                state = ("running" if target is None
                         else toolchain._stop_abandoned_compile(target))
                if state != explained:
                    explained = state
                    yield notes[state]
            spent = finishing if orphan else waited
            limit = toolchain._ABANDONED_BUILD_WAIT_S if orphan else toolchain._FBUILD_LOCK_TIMEOUT_S
            if spent >= limit:
                break
            step = min(toolchain._FBUILD_LOCK_POLL_S, limit - spent)
            token = lock.acquire(step, toolchain._FBUILD_LOCK_STALE_S, should_stop=cancelled)
            spent += step
            if orphan:
                finishing = spent
            else:
                waited = spent
            if token is None and spent < limit and not cancelled():
                doing = "stopping" if state == "stopped" else "still finishing"
                yield (f"  [waiting] the earlier build is {doing} ({int(spent)}s)…\n" if orphan
                       else f"  [waiting] still queued ({int(spent)}s of {int(limit)}s)…\n")
    if token is None and cancelled():
        yield "\n*** CANCELLED *** Stopped at your request, while queued. Nothing was built.\n"
    elif token is None:
        yield (
            f"\n=== ✗ {label}: another build is still running (waited "
            f"{int(waited + finishing) if finishing else toolchain._FBUILD_LOCK_TIMEOUT_S}s) ===\n"
            "  Builds run one at a time because they share the build caches.\n"
            "  Nothing was compiled or sent to the board — your sketch is fine.\n"
            "  Wait for the other build to finish and try again, or cancel it.\n"
            "  A build whose page was closed or reloaded may still be running.\n"
        )
    return token


def _lock_refusal() -> tuple[int, str]:
    """The (rc, phase) for a build that never got the build lock: cancelled
    while queued, or `busy` after the wait timed out."""
    if toolchain._build_was_cancelled() or toolchain._build_was_abandoned():
        return toolchain._BUILD_CANCELLED, "compile"
    return -1, "busy"


def _take_held_build_token() -> int | None:
    """The build lock token this run took before its compile generator began
    (`_compile_upload_in_workspace`), now owned by the caller, or None."""
    run = getattr(toolchain._build_context, "run", None)
    if run is None:
        return None
    token, run.held_build_token = run.held_build_token, None
    return token


def _arduino_compile(label, sketch_dir, fqbn, output_dir=None):
    """The arduino-cli compile step of `_compile_upload`: stage the libraries
    the sketch includes, compile, and report its size. Returns (exit code,
    phase): "download" when a library the sketch needs could not be installed,
    so the sketch was never compiled, else "compile". Runs under the build
    lock, which `_compile_upload` holds around it."""
    compile_lines = []
    rc = yield from toolchain._ensure_arduino_fastled_lib()
    if rc != 0:
        return rc, "download"
    uses_lvgl = any(
        toolchain._LVGL_INCLUDE_MARKER in path.read_text(encoding="utf-8")
        for path in sketch_dir.glob("*.ino")
    )
    if uses_lvgl:
        rc = yield from toolchain._ensure_arduino_lvgl_lib()
        if rc != 0:
            return rc, "download"
    compile_args = toolchain._ARDUINO_BASE + ["compile", "-v", "--fqbn", fqbn]
    uses_ir = any(toolchain._IRREMOTE_INCLUDE in path.read_text(encoding="utf-8") for path in sketch_dir.glob("*.ino"))
    if uses_ir:
        rc = yield from toolchain._ensure_arduino_irremote_lib()
        if rc != 0:
            return rc, "download"
    uses_hub75 = any(toolchain._HUB75_INCLUDE in path.read_text(encoding="utf-8") for path in sketch_dir.glob("*.ino"))
    if uses_hub75:
        rc = yield from toolchain._ensure_arduino_hub75_lib()
        if rc != 0:
            return rc, "download"
    uses_zero_i2s = any(toolchain._ZERO_I2S_INCLUDE in path.read_text(encoding="utf-8") for path in sketch_dir.glob("*.ino"))
    if uses_zero_i2s:
        rc = yield from toolchain._ensure_arduino_zero_i2s_lib()
        if rc != 0:
            return rc, "download"
    uses_vl53l0x = any(toolchain._VL53L0X_INCLUDE in path.read_text(encoding="utf-8") for path in sketch_dir.glob("*.ino"))
    if uses_vl53l0x:
        rc = yield from toolchain._ensure_arduino_vl53l0x_lib()
        if rc != 0:
            return rc, "download"
    uses_vl53l1x = any(toolchain._VL53L1X_INCLUDE in path.read_text(encoding="utf-8") for path in sketch_dir.glob("*.ino"))
    if uses_vl53l1x:
        rc = yield from toolchain._ensure_arduino_vl53l1x_lib()
        if rc != 0:
            return rc, "download"
    uses_vl53l4cd = any(toolchain._VL53L4CD_INCLUDE in path.read_text(encoding="utf-8") for path in sketch_dir.glob("*.ino"))
    if uses_vl53l4cd:
        rc = yield from toolchain._ensure_arduino_vl53l4cd_lib()
        if rc != 0:
            return rc, "download"
    uses_bluetooth = any(toolchain._BLUETOOTH_A2DP_INCLUDE in path.read_text(encoding="utf-8") for path in sketch_dir.glob("*.ino"))
    if uses_bluetooth:
        rc = yield from toolchain._ensure_arduino_bluetooth_libs()
        if rc != 0:
            return rc, "download"
        compile_args += [
            "--library", str(toolchain._ARDUINO_A2DP_LIB_DIR),
            "--library", str(toolchain._ARDUINO_AUDIO_TOOLS_LIB_DIR),
        ]
    uses_audio = any("#include <Audio.h>" in path.read_text(encoding="utf-8") for path in sketch_dir.glob("*.ino"))
    if uses_audio:
        rc = yield from toolchain._ensure_arduino_audio_lib()
        if rc != 0:
            return rc, "download"
        compile_args += ["--library", str(toolchain._ARDUINO_AUDIO_LIB_DIR)]
    # The FastLED flags must reach the library's own translation units, where
    # no sketch define does. Each extra_flags property is set once, so the
    # LVGL define rides in the same value.
    extra_flags = toolchain._FASTLED_BUILD_FLAGS
    if uses_lvgl:
        # The sketch directory is already on Arduino's include path. This flag
        # makes every separately compiled LVGL translation unit include the
        # generated header instead of falling back to LVGL's broad defaults.
        # LVGL itself is C while the generated sketch is C++, so both compiler
        # recipes need the define; setting only cpp.extra_flags configures the
        # caller but leaves the runtime compiled with its default catalogue.
        extra_flags = f"{extra_flags} -DLV_CONF_INCLUDE_SIMPLE"
    if uses_hub75:
        # Installed without Adafruit GFX, so the library must not include it.
        extra_flags = f"{extra_flags} {toolchain._HUB75_BUILD_FLAG}"
    compile_args += [
        "--build-property", f"compiler.c.extra_flags={extra_flags}",
        "--build-property", f"compiler.cpp.extra_flags={extra_flags}",
    ]
    if output_dir is not None:
        # arduino-cli keeps its artifacts in a cache directory it names itself;
        # this copies them somewhere the caller can read. Only the firmware
        # export asks for it, so an ordinary upload's build is unchanged.
        compile_args += ["--output-dir", str(output_dir)]
    compile_args.append(str(sketch_dir))
    with toolchain._marked_compile(sketch_dir, fqbn):
        rc = yield from toolchain._run_phase(
            f"{label} · compile", compile_args,
            sink=compile_lines,
        )
    if rc != 0:
        # A capacity overflow is the interesting failure — say so plainly so the
        # UI can show "won't fit" instead of a wall of linker errors.
        if _looks_like_overflow(compile_lines):
            yield _overflow_message(fqbn, compile_lines)
        return rc, "compile"

    report = _size_report(compile_lines)
    if report["flash"] is not None:
        ram = f" · ram {report['ram']}%" if report["ram"] is not None else ""
        yield f"  [size] flash {report['flash']}%{ram}\n"
        tight = [
            f"{kind} {report[kind]}%"
            for kind in ("flash", "ram")
            if report[kind] is not None and report[kind] >= _SIZE_WARN_PCT
        ]
        if tight:
            yield f"  [size-warning] little headroom left ({', '.join(tight)})\n"
    return 0, "compile"


def _send_wireless(label: str, network: dict, fqbn: str, image: Path | None):
    """The upload step over the network: send `image` to the board in
    `network` (`wireless_update.target_from`). Same (rc, phase) contract as
    the compile functions. A failure's own sentence is the closing line, so
    "wireless" tells the callers to add none."""
    if toolchain._build_was_abandoned():
        return toolchain._BUILD_CANCELLED, "wireless"
    try:
        if image is None or not image.is_file():
            raise wireless_update.WirelessError("The build left no program image to send.")
        sent = yield from wireless_update.send(
            label, network["host"], network["password"], fqbn.split(":")[0], image, toolchain._build_was_cancelled)
    except wireless_update.WirelessError as exc:
        yield f"\n*** WIRELESS UPLOAD FAILED *** {exc}\n"
        return -1, "wireless"
    return 0 if sent else toolchain._BUILD_CANCELLED, "wireless"


@toolchain._reports_total_time
def _compile_upload(
    label, sketch_dir, fqbn, port, output_dir=None, usb_cdc=False, flash_mb=None,
    reuse_compiled: bool = False, network: dict | None = None,
):
    """Compile, then (if a port is given) upload a sketch. Returns
    (exit code, phase) where phase is the step the run ended in, so callers
    can tailor the failure message: "compile" or "upload", or, when the sketch
    was never compiled, "busy", "space" (not enough disk) or "download" (a
    library or tool download did not finish). A compile failure never touched
    the board; only an upload failure warrants download-mode advice.

    Compiling is also the size gate: arduino-cli refuses to link a binary that
    overflows flash/RAM, so an over-capacity design fails here and never reaches
    the upload step. We translate that (otherwise cryptic) failure into a clear
    message, and on success surface the headroom / warn when it's tight.

    `network` sends the program in `output_dir` over the network in place of
    using `port`."""
    if not toolchain._ARDUINO_CLI:
        return (yield from toolchain._missing_engine(
            label, "arduino-cli",
            "Point the helper at a binary or install one from Board & Port, "
            "or switch the engine to fbuild.",
        ))
    fqbn = toolchain._arduino_fqbn(fqbn, flash_mb, usb_cdc, _dir_takes_wireless_updates(sketch_dir))
    toolchain._sync_serial_library_source(sketch_dir, fqbn)
    build_key = str(sketch_dir.resolve())
    build_identity = (fqbn, tuple(
        (path.name, path.read_text(encoding="utf-8"))
        for path in sorted([*sketch_dir.glob("*.ino"), *sketch_dir.glob("*.h")])
    ))
    if reuse_compiled:
        if _compiled_uploads.get(build_key) != build_identity:
            yield "[error] Compiled firmware is no longer available. Close mapping and start again.\n"
            return -1, "upload"
        yield "  Reusing compiled firmware — skipping compilation.\n"
    else:
        _compiled_uploads.pop(build_key, None)
        token = _take_held_build_token()
        if token is None:
            token = yield from _wait_for_build_lock(label, (str(sketch_dir), fqbn))
            if token is None:
                return _lock_refusal()
        try:
            rc, stopped_at = yield from _arduino_compile(label, sketch_dir, fqbn, output_dir)
        finally:
            toolchain._fbuild_build_lock.release(token)
        if rc != 0:
            return rc, stopped_at

        _compiled_uploads[build_key] = build_identity
        yield "  [compiled] firmware ready for upload\n"

    if network:
        return (yield from _send_wireless(label, network, fqbn, next(Path(output_dir).glob("*.ino.bin"), None)))
    if not port:
        yield "  (no port selected — compiled only)\n"
        return 0, "compile"
    with _flashing():   # keeps `board list` off the port — see serial_ports()
        rc = yield from toolchain._run_phase(f"{label} · upload", toolchain._ARDUINO_BASE + ["upload", "-v", "-p", port, "--fqbn", fqbn, str(sketch_dir)])
    return rc, "upload"


@toolchain._with_build_run
def _compile_upload_in_workspace(
    label: str, workspace: str, ino: str, fqbn: str, port: str,
    files: dict[str, str] | None = None, **options,
):
    """`_compile_upload` from the reused `<workspace>` sketch directory, with
    the locks taken in the order that keeps its build cache warm: the build
    lock first, then the directory.

    The other order made every overlapping build cold. A capacity check that
    arrived while an upload compiled found the directory taken, fell back to a
    private temp directory, and only then queued for the build lock, so after
    waiting out the upload it rebuilt all of FastLED from nothing. Queued for
    the build lock first, it claims the directory once the upload's compile is
    done. Two builds still never share a directory: `_sketch_workspace` falls
    back to a temp directory if the directory is still held, which now happens
    only while the previous build flashes the board.

    The token taken here passes to `_compile_upload` on the run
    (`_take_held_build_token`), which releases it after compiling as before,
    so a check can compile while the board flashes. `options` are
    `_compile_upload`'s keyword arguments. Same (rc, phase) contract."""
    token = None
    if toolchain._ARDUINO_CLI and not options.get("reuse_compiled"):
        # The folder and board `_compile_upload` will build, as it names them.
        target = (str(_SKETCH_DIR_ROOT / workspace), toolchain._arduino_fqbn(
            fqbn, options.get("flash_mb"), options.get("usb_cdc", False), toolchain._takes_wireless_updates(ino)))
        token = yield from _wait_for_build_lock(label, target)
        if token is None:
            return _lock_refusal()
    run = toolchain._build_context.run
    run.held_build_token = token
    try:
        with _sketch_workspace(workspace, ino, **_files_kw(files or {})) as sketch_dir:
            if options.get("network"):
                with tempfile.TemporaryDirectory(prefix="fls-wireless-") as built:
                    return (yield from _compile_upload(
                        label, sketch_dir, fqbn, port, output_dir=Path(built), **options))
            return (yield from _compile_upload(label, sketch_dir, fqbn, port, **options))
    finally:
        run.held_build_token = None
        if token is not None:
            # Token-checked: a no-op once `_compile_upload` has released it.
            toolchain._fbuild_build_lock.release(token)


# fbuild prints its size report as e.g. "Flash: 4.45KB / 31.50KB (14.1%)" and
# "RAM:   367 bytes / 2.00KB (17.9%)" — same idea as arduino-cli's report, a
# different line shape.
_FBUILD_FLASH_RE = re.compile(r"Flash:\s*[\d.]+\s*\w*\s*/\s*[\d.]+\s*\w*\s*\((\d+(?:\.\d+)?)%\)", re.I)
_FBUILD_RAM_RE = re.compile(r"RAM:\s*[\d.]+\s*\w*\s*/\s*[\d.]+\s*\w*\s*\((\d+(?:\.\d+)?)%\)", re.I)


def _whole_percent(percent: float, used: int = 0, limit: int = 0, under: Callable[[float], int] = round) -> int:
    """A capacity percentage as a whole number that `_over_capacity` can trust.

    Anything over the limit reads at least 101: truncating or rounding 100.5 to
    100 let an oversize image be flashed. fbuild prints one decimal, so a few
    bytes over can read "100.0%"; the two sizes settle that case."""
    if percent > 100 or used > limit > 0:
        return max(101, under(percent))
    return under(percent)


def _fbuild_size_report(lines):
    text = "".join(lines)
    measured = _fbuild_size_bytes_report(lines)
    flash = _FBUILD_FLASH_RE.search(text)
    ram = _FBUILD_RAM_RE.search(text)
    # An over-100% figure is reported, not discarded. fbuild's ESP32 RAM line
    # used to include sections that are not the board's usable internal SRAM
    # ("RAM: 1.28MB / 320.00KB (409.2%)" from a build that fitted), and this
    # returned None rather than mislead. That upstream bug is fixed (2.5.17,
    # verified on 2.5.21), and the guard turned out to hide the opposite and
    # worse case: on AVR, fbuild reports "build succeeded" for an image at
    # 135.4% of flash and 2059.8% of RAM, and discarding the RAM figure took
    # away the loudest evidence that the firmware cannot run. `_over_capacity`
    # below is what acts on it.

    def figure(match, kind: str) -> int | None:
        if not match:
            return None
        sizes = measured[kind] or {}
        return _whole_percent(float(match.group(1)), sizes.get("usedBytes", 0), sizes.get("limitBytes", 0), int)

    return {"flash": figure(flash, "flash"), "ram": figure(ram, "ram")}


# ── Compile-only capacity check ───────────────────────────────────────────────
# The live controller-capacity meter (frontend) wants the real used/limit byte
# counts, not just the percentage `_size_report`/`_fbuild_size_report` return —
# those two stay untouched (existing tests pin their exact shape) and these
# byte-level counterparts are used only by `/api/compile-check` below.

# Same sentence as `_FLASH_RE`/`_RAM_RE` above, widened to also capture the
# trailing "Maximum is N bytes" clause arduino-cli prints on the same line.
_FLASH_BYTES_RE = re.compile(
    r"Sketch uses (\d+) bytes \((\d+)%\) of program storage[^.]*\.\s*Maximum is (\d+) bytes", re.I
)
_RAM_BYTES_RE = re.compile(
    r"Global variables use (\d+) bytes \((\d+)%\) of dynamic memory[^.]*\.\s*Maximum is (\d+) bytes", re.I
)
# ESP8266 core 3.x uses its own segmented size report instead of Arduino's
# standard two sentences. Keep the two totals the capacity UI can compare;
# IRAM is reported separately by that core and is not general dynamic RAM.
_ESP8266_FLASH_BYTES_RE = re.compile(
    r"Code in flash[^\r\n]*used (\d+) / (\d+) bytes \((\d+)%\)", re.I
)
_ESP8266_RAM_BYTES_RE = re.compile(
    r"Variables and constants in RAM[^\r\n]*used (\d+) / (\d+) bytes \((\d+)%\)", re.I
)


def _size_bytes_report(lines):
    """arduino-cli counterpart to `_fbuild_size_bytes_report` — returns
    {"flash": {"usedBytes", "limitBytes", "percent"} | None, "ram": ... | None}."""
    text = "".join(lines)
    result: dict = {"flash": None, "ram": None}
    fm = _FLASH_BYTES_RE.search(text)
    if not fm:
        fm = _ESP8266_FLASH_BYTES_RE.search(text)
    if fm:
        if fm.re is _FLASH_BYTES_RE:
            result["flash"] = {"usedBytes": int(fm.group(1)), "percent": int(fm.group(2)), "limitBytes": int(fm.group(3))}
        else:
            result["flash"] = {"usedBytes": int(fm.group(1)), "limitBytes": int(fm.group(2)), "percent": int(fm.group(3))}
    rm = _RAM_BYTES_RE.search(text)
    if not rm:
        rm = _ESP8266_RAM_BYTES_RE.search(text)
    if rm:
        if rm.re is _RAM_BYTES_RE:
            result["ram"] = {"usedBytes": int(rm.group(1)), "percent": int(rm.group(2)), "limitBytes": int(rm.group(3))}
        else:
            result["ram"] = {"usedBytes": int(rm.group(1)), "limitBytes": int(rm.group(2)), "percent": int(rm.group(3))}
    return result


# fbuild prints e.g. "Flash: 4.45KB / 31.50KB (14.1%)" — used/total share one
# line per metric, but the unit (bytes/KB/MB) can differ between the two sides.
_FBUILD_BYTES_RE = re.compile(
    r"(Flash|RAM):\s*([\d.]+)\s*(\w*)\s*/\s*([\d.]+)\s*(\w*)\s*\((\d+(?:\.\d+)?)%\)", re.I
)
_SIZE_UNIT_MULT = {"": 1, "B": 1, "BYTES": 1, "KB": 1024, "MB": 1024 * 1024}


def _size_unit_to_bytes(value: float, unit: str) -> int:
    return round(value * _SIZE_UNIT_MULT.get(unit.strip().upper(), 1))


def _fbuild_size_bytes_report(lines):
    """Byte-level counterpart to `_fbuild_size_report` — returns
    {"flash": {"usedBytes", "limitBytes", "percent"} | None, "ram": ... | None}.
    Reports an over-100% figure rather than dropping it, for the reason given in
    `_fbuild_size_report`."""
    text = "".join(lines)
    result: dict = {"flash": None, "ram": None}
    for m in _FBUILD_BYTES_RE.finditer(text):
        kind = m.group(1).lower()
        used = _size_unit_to_bytes(float(m.group(2)), m.group(3))
        limit = _size_unit_to_bytes(float(m.group(4)), m.group(5))
        result[kind] = {
            "usedBytes": used,
            "limitBytes": limit,
            "percent": _whole_percent(float(m.group(6)), used, limit),
        }
    return result


_FBUILD_SIZE_CACHE = ".firmware_size_cache.json"


# `Artifact: <folder>\firmware.elf (5.46MB)`, printed by every good fbuild
# build, a rebuild that changes nothing included.
_FBUILD_ARTIFACT_RE = re.compile(r"^Artifact: (.+)[\\/]firmware\.\w+ \(", re.M)
_fbuild_output_dirs: dict[str, Path] = {}


def _note_fbuild_output_dir(env: str, lines: list[str]) -> None:
    """Remember where the build in `lines` put its files."""
    found = _FBUILD_ARTIFACT_RE.search("\n".join(lines))
    if found:
        _fbuild_output_dirs[env] = Path(found.group(1))


def _fbuild_output_dir(env: str) -> Path:
    """The folder holding `env`'s last build. With Windows long paths off (the
    default) fbuild builds a project whose path is 64 characters or longer in
    `C:\\fbuild-cache`, and an older image may still sit under the project."""
    return _fbuild_output_dirs.get(env) or toolchain._FBUILD_PROJECT_DIR / ".fbuild" / "build" / env / "release"


def _fbuild_cached_sizes(fqbn: str, flash_mb, usb_cdc: bool, ino: str = "") -> dict:
    """The sizes fbuild persisted for this env's last successful link.

    fbuild writes `.firmware_size_cache.json` beside the image it measured
    (`size_info` with `total_flash`/`max_flash` and `total_ram`/`max_ram`,
    keyed to the .elf's stamp) and prints no "Flash:"/"RAM:" line when a
    rebuild changes nothing. Read only after a successful build, so the
    numbers describe the image that is there. Same shape as
    `_fbuild_size_bytes_report`; `None` entries when there is no cache.
    """
    empty: dict = {"flash": None, "ram": None}
    env = toolchain._wireless_env(toolchain._fbuild_env_for_fqbn(fqbn, flash_mb, usb_cdc), ino)
    if not env:
        return empty
    cache = _fbuild_output_dir(env) / _FBUILD_SIZE_CACHE
    try:
        info = json.loads(cache.read_text(encoding="utf-8")).get("size_info") or {}
    except (OSError, ValueError, AttributeError):
        return empty
    if not isinstance(info, dict):
        return empty

    def entry(used_key: str, limit_key: str):
        used, limit = info.get(used_key), info.get(limit_key)
        if isinstance(used, bool) or isinstance(limit, bool):
            return None
        if not isinstance(used, int) or not isinstance(limit, int) or limit <= 0 or used < 0:
            return None
        return {"usedBytes": used, "limitBytes": limit, "percent": _whole_percent(used * 100 / limit, used, limit)}

    return {"flash": entry("total_flash", "max_flash"), "ram": entry("total_ram", "max_ram")}


# A genuine flash/RAM overflow is usually a *hard linker failure* — ld refuses
# to produce an .elf at all, so fbuild never reaches the step that prints its
# own "Flash:"/"RAM:" summary. There's still real data in that failure,
# though: ld reports exactly how many bytes a region overflowed by, and
# fbuild always prints the board's memory budget up front (win or lose), so
# the two together are enough to compute a genuine over-100% percentage
# instead of a bare "won't fit".
_LD_OVERFLOW_RE = re.compile(
    r"region\s+[`']?([\w.-]+)[`']?\s+overflowed by\s+([\d,]+)\s+bytes",
    re.I,
)
_FBUILD_MEMORY_RE = re.compile(r"Memory:\s*([\d.]+)\s*(\w+)\s*Flash,\s*([\d.]+)\s*(\w+)\s*RAM", re.I)


def _over_capacity(report) -> list[str]:
    """Which of flash/RAM a *successful* fbuild build reported over 100%.

    A build tool refusing to link an image that cannot fit is the size gate the
    whole upload path leans on -- arduino-cli enforces it, and `_compile_upload`
    says so. fbuild does not: on an Arduino Uno (31.50KB flash, 2.00KB RAM) it
    reports

        Flash: 42.64KB / 31.50KB (135.4%)
        RAM:   41.20KB / 2.00KB (2059.8%)
        build succeeded in 1.2s

    and emits a .hex, exit code 0. Nothing downstream would have caught that:
    the linker printed no overflow marker for `_looks_like_overflow` to find,
    and the percentages were the only evidence there was. So a successful build
    that measures over 100% is treated as the overflow it is."""
    return [
        kind for kind in ("flash", "ram")
        if report.get(kind) is not None and report[kind] > 100
    ]


def _fbuild_overflow_estimate(lines):
    """Derive {"flash": {...} | None, "ram": {...} | None} from a hard linker
    overflow — same shape as `_fbuild_size_bytes_report`/`_fbuild_cached_size`
    so callers can treat all three interchangeably. `None` for a side that
    wasn't mentioned (or whose region name doesn't look flash/RAM-shaped)."""
    text = "".join(lines)
    mem = _FBUILD_MEMORY_RE.search(text)
    if not mem:
        return {"flash": None, "ram": None}
    flash_max = _size_unit_to_bytes(float(mem.group(1)), mem.group(2))
    ram_max = _size_unit_to_bytes(float(mem.group(3)), mem.group(4))

    result: dict = {"flash": None, "ram": None}
    for region, amount in _LD_OVERFLOW_RE.findall(text):
        is_ram = "ram" in region.lower()
        limit = ram_max if is_ram else flash_max
        if limit <= 0:
            continue
        used = limit + int(amount)
        metric = {"usedBytes": used, "limitBytes": limit, "percent": _whole_percent(used * 100 / limit, used, limit)}
        key = "ram" if is_ram else "flash"
        # ld sometimes repeats the same region's error more than once — keep
        # the largest reported overflow for that region. Compared on the raw
        # byte count, not the rounded percent, since two overflows can easily
        # round to the same percentage on a large region.
        if result[key] is None or metric["usedBytes"] > result[key]["usedBytes"]:
            result[key] = metric
    return result


def _drain_compile(gen):
    """Run a `_compile_upload`/`_compile_upload_fbuild` generator to completion,
    collecting its yielded log lines and returning `(lines, (rc, phase))` — used
    by the compile-only capacity check, which wants one final JSON result
    instead of a streamed log."""
    lines = []
    try:
        while True:
            lines.append(next(gen))
    except StopIteration as stop:
        return lines, stop.value


# fbuild compiles through a background daemon it starts itself. When the daemon
# does not come up, fbuild says so in these words and attempts no compile.
_FBUILD_DAEMON_DOWN = "daemon did not become healthy"
_FBUILD_DAEMON_RETRY_WAIT_S = 15.0

# fbuild failing to install a board's toolchain or core, in its own words. The
# sketch was never compiled, so the result must not say it "didn't compile".
# Seen on 2.5.55 with Windows long paths off: the Pico, Teensy and STM32 cores
# stop here (FastLED/fbuild#2187).
_FBUILD_PACKAGE_ERROR = "build error: package error:"

# A package download that broke off part-way, in fbuild's words. On 2.5.56 the
# per-chip ESP32 toolchain slice is fetched in one read with no retry of its
# own (`chip_slice.rs`), so a dropped connection ends the build with reqwest's
# bare "error decoding response body". The next attempt downloads it again.
# Seen on four of four first ESP32 downloads on one PC, 2026-11-26 to 11-28.
_FBUILD_DOWNLOAD_BROKE = (
    "error decoding response body",
    "failed to read response body",
    "body read stalled",
    "ended early: got",
)
_FBUILD_DOWNLOAD_RETRY_WAIT_S = 5.0
# Two more tries after the first: every first ESP32 download seen so far
# needed exactly one, so a single retry leaves no margin on a slow link.
_FBUILD_DOWNLOAD_RETRIES = 2


def _fbuild_package_failure(lines) -> bool:
    return any(_FBUILD_PACKAGE_ERROR in line for line in lines)


def _fbuild_download_broke(lines) -> bool:
    return any(
        _FBUILD_PACKAGE_ERROR in line and any(sign in line for sign in _FBUILD_DOWNLOAD_BROKE)
        for line in lines
    )


def _fbuild_attempt(phase_label, args, sink, **phase_kwargs):
    """One fbuild build or deploy, its failing exit line held back and returned.

    The upload UI reads any nonzero exit marker as the final result, so only
    the attempt that ends the run may show one.
    """
    phase = toolchain._run_phase(
        phase_label, args, sink=sink, cwd=toolchain._FBUILD_PROJECT_DIR, **phase_kwargs)
    held = []
    try:
        while True:
            line = next(phase)
            if line.startswith(f"[{phase_label} exit code:") and not line.startswith(f"[{phase_label} exit code: 0 "):
                held.append(line)
            else:
                yield line
    except StopIteration as stop:
        return stop.value, held


def _refused_as_abandoned() -> bool:
    """A phase that answered cancelled because the browser had gone, not because
    of Cancel: it was refused before fbuild started, so there is no work for a
    daemon stop to end."""
    return toolchain._build_was_abandoned() and not toolchain._build_was_cancelled()


def _fbuild_build(label, env, sink):
    """Run `fbuild build`, again if fbuild's daemon did not start or a package
    download broke off.

    Seen on 2.5.51: a daemon that had just exited left its compiler cache
    marked as in use, and the next build's daemon refused to start for some
    minutes; it gets one retry. On 2.5.56 a first ESP32 download often breaks
    off part-way (see `_FBUILD_DOWNLOAD_BROKE`); it gets
    `_FBUILD_DOWNLOAD_RETRIES`. Nothing was wrong with the sketch either way,
    so a retry after a pause is worth more than a failed build, and a daemon
    that stays down gets a plain line in place of fbuild's diagnostics alone.

    `sink` ends up holding only the last attempt, the one whose result counts:
    an earlier attempt's broken download must not decide the message for a
    retry that failed on the sketch itself.
    """
    phase_label = f"{label} · compile"
    args = [toolchain._FBUILD_BIN, "build", "-e", env, "-v", "--no-timestamp"]
    daemon_retried = False
    download_retries = 0
    while True:
        start = len(sink)
        rc, held = yield from _fbuild_attempt(phase_label, args, sink)
        attempt = sink[start:]
        daemon_down = rc != 0 and any(_FBUILD_DAEMON_DOWN in line for line in attempt)
        download_broke = rc != 0 and not daemon_down and _fbuild_download_broke(attempt)
        retry_daemon = daemon_down and not daemon_retried
        retry_download = download_broke and download_retries < _FBUILD_DOWNLOAD_RETRIES
        if (not (retry_daemon or retry_download) or toolchain._build_was_cancelled()
                or toolchain._build_was_abandoned()):
            break
        if retry_daemon:
            daemon_retried = True
            yield "\n  [engine] fbuild's background service did not start. Trying once more…\n"
            time.sleep(_FBUILD_DAEMON_RETRY_WAIT_S)
        else:
            download_retries += 1
            yield "\n  [engine] A download for this board's tools broke off part-way. Trying again…\n"
            time.sleep(_FBUILD_DOWNLOAD_RETRY_WAIT_S)
    del sink[:start]
    yield from held
    if daemon_down and daemon_retried and not toolchain._build_was_cancelled():
        yield (
            "  [engine-gap] fbuild's background service is not starting, so nothing was compiled. "
            "This is not a fault in your design. Try again in a minute, or switch the build engine "
            "to arduino-cli in Board & Port.\n"
        )
    return rc


def _engine_switch_lines(fqbn, ino=""):
    """The line saying a build left fbuild for arduino-cli, when one did. An
    empty string is never yielded: a zero-length chunk can end the stream."""
    note = toolchain._engine_switch_note(fqbn, ino)
    if note:
        yield note


@toolchain._reports_total_time
def _compile_upload_fbuild(
    label, ino, fqbn, port, flash_mb=None, usb_cdc=False, reuse_compiled: bool = False,
    files: dict[str, str] | None = None,
    collect: Callable[[str], Iterable[str]] | None = None,
    network: dict | None = None,
):
    """fbuild-engine counterpart to `_compile_upload` — same (rc, phase)
    contract, so callers don't need to know which engine ran.

    Holds `_fbuild_build_lock` for the whole run: fbuild's project scaffold is
    one shared directory (see above), so a second build starting before this
    one finishes would overwrite `main.ino` and interleave `fbuild build`
    output — serializing here is what makes that impossible rather than just
    unlikely. The acquire is timeout-bounded (see `_FBUILD_LOCK_TIMEOUT_S`)
    so a genuinely wedged build fails fast and visibly instead of silently
    starving every later build/upload/capacity-check request forever.

    `collect(env)` runs after a good compile with the lock still held, and its
    lines join the log: the build folder is shared, so artifacts read after
    this returns may be a queued build's.

    `network` sends the program over the network in place of `port`."""
    # Before the lock: a build that cannot run should not make the next one
    # queue behind it.
    if not toolchain._FBUILD_BIN:
        return (yield from toolchain._missing_engine(
            label, "fbuild",
            "Install it with `pip install fbuild`, or switch the engine to arduino-cli.",
        ))
    # fbuild compiles every cached directory under lib/, so the Bluetooth
    # libraries are vendored for arduino-cli alone (toolchain.py). With
    # arduino-cli installed, `_engine_for_board` never sends one here.
    if toolchain._BLUETOOTH_A2DP_INCLUDE in ino:
        yield (f"\n=== ✗ {label}: the Bluetooth Music Player builds with arduino-cli only, "
               "and arduino-cli is not installed. Set it up from Board & Port. ===\n")
        return -1, "compile"
    # No arduino-cli compile is for this target, so an abandoned one is stopped.
    token = yield from _wait_for_build_lock(label, ("fbuild", fqbn))
    if token is None:
        return _lock_refusal()
    # True while fbuild's daemon may still be working for this run: a cancel or
    # a dropped stream kills only the `fbuild` client, and the long-lived
    # daemon is not its child. Measured 2026-11-20: 32 compilers still running
    # five seconds after Cancel, about 25 s more work, with the lock free.
    daemon_job = False
    try:
        env = toolchain._wireless_env(toolchain._fbuild_env_for_fqbn(fqbn, flash_mb, usb_cdc), ino)
        if env is None:
            yield f"\n=== ✗ {label}: no fbuild board mapping for {fqbn} ===\n"
            return -1, "compile"
        build_key = "fbuild"
        build_identity = (ino, tuple(sorted((files or {}).items())), fqbn, flash_mb, usb_cdc, env)
        if reuse_compiled:
            if _compiled_uploads.get(build_key) != build_identity:
                yield "[error] Compiled firmware is no longer available. Close mapping and start again.\n"
                return -1, "upload"
            yield "  Reusing compiled firmware — skipping compilation.\n"
        else:
            _compiled_uploads.pop(build_key, None)
            shortfall = toolchain._build_space_shortfall()
            if shortfall:
                yield shortfall
                yield f"\n=== ✗ {label}: not enough disk space ===\n"
                return -1, "space"
            vendoring = [toolchain._ensure_fbuild_project()]
            if "#include <Audio.h>" in ino:
                vendoring.append(toolchain._ensure_fbuild_audio_lib())
            if toolchain._HUB75_INCLUDE in ino:
                vendoring.append(toolchain._ensure_fbuild_hub75_lib())
            if toolchain._ZERO_I2S_INCLUDE in ino:
                vendoring.append(toolchain._ensure_fbuild_zero_i2s_lib())
            if toolchain._LVGL_INCLUDE_MARKER in ino:
                vendoring.append(toolchain._ensure_fbuild_lvgl_lib(ino))
            if toolchain._IRREMOTE_INCLUDE in ino:
                vendoring.append(toolchain._ensure_fbuild_irremote_lib())
            if toolchain._VL53L0X_INCLUDE in ino:
                vendoring.append(toolchain._ensure_fbuild_vl53l0x_lib())
            if toolchain._VL53L1X_INCLUDE in ino:
                vendoring.append(toolchain._ensure_fbuild_vl53l1x_lib())
            if toolchain._VL53L4CD_INCLUDE in ino:
                vendoring.append(toolchain._ensure_fbuild_vl53l4cd_lib())
            # A library that did not arrive means the sketch is never compiled:
            # building without it would fail on its header and blame the design.
            for library in vendoring:
                rc = yield from library
                if rc:
                    return rc, "compile" if rc == toolchain._BUILD_CANCELLED else "download"
            compile_lines = []
            if files:
                toolchain._write_fbuild_main(ino, files)
            else:
                toolchain._write_fbuild_main(ino)
            daemon_job = True
            rc = yield from _fbuild_build(label, env, compile_lines)
            daemon_job = rc == toolchain._BUILD_CANCELLED and not _refused_as_abandoned()
            if daemon_job:
                yield "  Stopping fbuild's background service, so nothing keeps compiling.\n"
            if rc != 0:
                if rc != toolchain._BUILD_CANCELLED and _fbuild_download_broke(compile_lines):
                    yield (
                        "  [engine-gap] A download for this board's tools kept breaking off, so your "
                        "sketch was never compiled. This is not a fault in your design. Check the "
                        "internet connection and press Upload again; what finished downloading is kept.\n"
                    )
                    return rc, "download"
                if rc != toolchain._BUILD_CANCELLED and _fbuild_package_failure(compile_lines):
                    yield (
                        "  [engine-gap] fbuild could not install the tools for this board, so your "
                        "sketch was never compiled. This is not a fault in your design. Switch the "
                        "build engine to arduino-cli in Board & Port and build again.\n"
                    )
                    return rc, "engine"
                if _looks_like_overflow(compile_lines):
                    yield _overflow_message(fqbn, compile_lines)
                return rc, "compile"

            _note_fbuild_output_dir(env, compile_lines)
            report = _fbuild_size_report(compile_lines)
            printed = _fbuild_size_bytes_report(compile_lines)
            if printed["flash"] is None and printed["ram"] is None:
                # A rebuild that changes nothing prints no size line, and a
                # new fbuild may word it differently. The size fbuild saved
                # beside the image still feeds the capacity gate below.
                printed = _fbuild_cached_sizes(fqbn, flash_mb, usb_cdc, ino)
                report = {
                    kind: printed[kind]["percent"] if printed[kind] else None
                    for kind in ("flash", "ram")
                }
            over = _over_capacity(report)
            if over:
                if not _fbuild_size_bytes_report(compile_lines)[over[0]]:
                    # Sizes read from the cache: say them in fbuild's form, so
                    # the capacity check reads them from the log like a relink.
                    for kind, name in (("flash", "Flash"), ("ram", "RAM")):
                        size = printed[kind]
                        if size:
                            used, limit = size["usedBytes"], size["limitBytes"]
                            yield f"  {name}: {used} bytes / {limit} bytes ({used * 100 / limit:.1f}%)\n"
                yield _overflow_message(
                    fqbn,
                    compile_lines,
                    {kind: report[kind] for kind in over},
                )
                return -1, "compile"
            if report["flash"] is not None:
                ram = f" · ram {report['ram']}%" if report["ram"] is not None else ""
                yield f"  [size] flash {report['flash']}%{ram}\n"
                tight = [
                    f"{kind} {report[kind]}%"
                    for kind in ("flash", "ram")
                    if report[kind] is not None and report[kind] >= _SIZE_WARN_PCT
                ]
                if tight:
                    yield f"  [size-warning] little headroom left ({', '.join(tight)})\n"
            else:
                # fbuild links images that do not fit (`_over_capacity`), so a
                # build with no size has not been through the capacity gate.
                yield "  [size-unknown] fbuild reported no size this helper can read; the image was not checked against the board's capacity\n"

            _compiled_uploads[build_key] = build_identity
            yield "  [compiled] firmware ready for upload\n"

        if collect is not None:
            yield from collect(env)

        build_dir = _fbuild_output_dir(env)
        if network:
            return (yield from _send_wireless(label, network, fqbn, build_dir / "firmware.bin"))
        if not port:
            yield "  (no port selected — compiled only)\n"
            return 0, "compile"
        deploy_args = [
            toolchain._FBUILD_BIN, "deploy", "-e", env, "-p", port,
            "--skip-build", "--no-timestamp",
        ]
        deploy_env = None
        if env.startswith("esp32_"):
            # fbuild's bare-name esptool lookup is bound to the executable
            # installed with this helper's interpreter, first on PATH.
            # fbuild#1234 carries the requesting PATH through to the daemon that
            # performs the spawn. The 2026-09-02 experiment also forced 115200
            # baud; decided 2026-11-20 to use fbuild's faster per-board default,
            # about 21 s quicker per ESP32 flash (fbuild-workarounds.md).
            if not toolchain._ESPTOOL_BIN:
                yield (
                    "  [engine-gap] The pinned esptool executable is missing, so the "
                    "fbuild ESP32 deploy cannot run. Switch to the "
                    "arduino-cli engine and try again.\n"
                )
                return -1, "upload"
            deploy_env = {
                **toolchain._TOOLCHAIN_ENV,
                "PATH": str(Path(toolchain._ESPTOOL_BIN).parent)
                + os.pathsep
                + toolchain._TOOLCHAIN_ENV.get("PATH", ""),
            }
            yield f"  [deploy] esptool {toolchain._ESPTOOL_BIN}\n"
            rc = yield from _select_first_slot(label, build_dir, port)
            if rc != 0:
                return rc, "upload"
        # esptool (spawned fresh by each `deploy`) intermittently loses the race
        # against Windows fully releasing the port after a *previous* flash's
        # hard reset (or another brief holder, e.g. the frontend's live serial
        # monitor tearing down) — "Could not open COM5 ... PermissionError(13,
        # 'Access is denied.')". It isn't a real hardware problem and clears up
        # on its own within a couple seconds, so retry a couple times before
        # surfacing it as a failure.
        upload_lines = []
        for attempt in range(3):
            upload_lines = []
            daemon_job = True
            with _flashing():   # keeps `board list` off the port — see serial_ports()
                rc, held = yield from _fbuild_attempt(
                    f"{label} · upload", deploy_args, upload_lines, tool_env=deploy_env)
            daemon_job = rc == toolchain._BUILD_CANCELLED and not _refused_as_abandoned()
            if daemon_job:
                yield "  Stopping fbuild's background service, so nothing keeps flashing.\n"
                break
            if rc == 0 or toolchain._build_was_abandoned():
                break
            port_busy = any("access is denied" in line.lower() or "port is busy" in line.lower() for line in upload_lines)
            if not port_busy or attempt == 2:
                break
            yield f"  [retry] {port} looked busy (still releasing from a previous flash?) — retrying in 2s…\n"
            time.sleep(2.0)
        yield from held
        # fbuild's own deployer doesn't cover every platform it can compile for
        # yet (e.g. Espressif8266, as of 2.5.4) — arduino-cli's mature per-board
        # upload tooling still handles those, so point at the working fallback
        # instead of leaving a bare "deployer ... not yet implemented" error.
        if rc != 0 and any("not yet implemented" in line.lower() for line in upload_lines):
            yield "  [engine-gap] fbuild can't flash this board yet. Switch to the arduino-cli engine and try again.\n"
        return rc, "upload"
    finally:
        # Before the release: the next build must not rewrite main.ino under
        # a daemon still building the old one. Not once the lock was reclaimed
        # from this run, though: the daemon is then the new holder's.
        if daemon_job and toolchain._fbuild_build_lock.holds(token):
            toolchain._stop_fbuild_daemon()
        toolchain._fbuild_build_lock.release(token)


def _upload_result_lines(rc, phase, port):
    """Shared status messaging after a compile/upload run, whichever engine ran it."""
    if rc == 0 and port:
        yield "\nUpload complete.\n"
    elif phase == "busy":
        # Never blame the sketch here: nothing was compiled. Saying "the sketch
        # didn't compile" sends the user to inspect a graph that is fine.
        yield ("\n*** DID NOT RUN *** Another build was already using the build "
               "directory. Nothing was compiled or sent to the board.\n")
    elif rc == toolchain._BUILD_CANCELLED:
        pass  # already said so, in _run_phase, before the exit code
    elif rc != 0 and phase == "space":
        # Refused before anything ran: the design is not at fault.
        yield (f"\n*** BUILD FAILED (exit code {rc}) *** There is not enough free disk space "
               "for the build tools, so the sketch was not compiled and nothing was sent to "
               "the board. Free some space and try again — see the note above.\n")
    elif rc != 0 and phase == "download":
        # A library or tool download did not finish: the sketch was never
        # compiled, so nothing here points at the design.
        yield (f"\n*** BUILD FAILED (exit code {rc}) *** A download the build needs did not "
               "finish, so the sketch was not compiled and nothing was sent to the board. "
               "Check the internet connection and try again — see the note above.\n")
    elif rc != 0 and phase == "engine":
        # The build engine stopped before the sketch: do not send the user to
        # look for an error in a design that was never compiled.
        yield (f"\n*** BUILD FAILED (exit code {rc}) *** The build engine could not set up "
               "this board, so the sketch was not compiled and nothing was sent to the "
               "board — see the note above.\n")
    elif rc != 0 and phase == "wireless":
        pass  # `_send_wireless` said why
    elif rc != 0 and phase == "compile":
        yield (f"\n*** BUILD FAILED (exit code {rc}) *** The sketch didn't compile, so "
               "nothing was sent to the board — see the errors above.\n")
    elif rc != 0:
        yield (f"\n*** UPLOAD FAILED (exit code {rc}) *** The sketch compiled, but flashing "
               "failed. If it couldn't connect, put the board in download mode "
               "(hold BOOT, tap RST) and retry.\n")


# `_serial_send`'s result when Cancel stopped it: it has already said so, and
# the transfer did not fail.
_TRANSFER_CANCELLED = "cancelled"


class _TransferCancelled(Exception):
    """Raised inside `_serial_send` when Cancel cut a serial read short."""


_TRANSFER_CANCELLED_LINE = ("\n*** CANCELLED *** Stopped at your request. The player is flashed; "
                            "upload again to finish writing the card.\n")


def _interrupt_serial(ser) -> None:
    """Unblock a read or write in progress on `ser` from another thread, so a
    cancelled transfer stops now instead of at its 20-second ack timeout."""
    for name in ("cancel_read", "cancel_write"):
        method = getattr(ser, name, None)
        if method is not None:
            try:
                method()
            except Exception:  # noqa: BLE001 — the cancelled flag still stops the loop
                pass


@toolchain._with_build_run
def _serial_send(port, payloads):
    """Host side of the file-transfer protocol: PING -> READY, then PUT each file
    in CHUNK blocks with a per-block ack. Yields progress lines; returns True on
    ok, False on failure, or `_TRANSFER_CANCELLED`. The device end is the player
    sketch (it carries the receiver itself); the standalone provisioner speaks
    the same protocol.

    A build run of its own, so the upload's Cancel (`/api/build/cancel`)
    reaches a transfer that can hold the port for minutes after the player
    build's run has ended. Cancel interrupts a blocked read (`on_cancel`) and
    every loop checks the flag; the player drops a cut-off block after its
    own 3 s block timeout."""
    run = toolchain._build_context.run

    def cancelled() -> bool:
        return run.cancelled

    try:
        import serial  # pyserial — lazy so the module still loads without it
    except ImportError:
        yield "[error] pyserial not installed — pip install -r backend/requirements.txt\n"
        return False

    yield f"\n=== Transfer to SD ({len(payloads)} file(s)) ===\n"
    time.sleep(2.0)  # let the board reboot into the freshly-flashed player
    if cancelled():
        yield _TRANSFER_CANCELLED_LINE
        return _TRANSFER_CANCELLED

    ser = None
    for _ in range(5):
        if cancelled():
            yield _TRANSFER_CANCELLED_LINE
            return _TRANSFER_CANCELLED
        candidate = None
        try:
            # A block ack (below) can take much longer than typical serial I/O:
            # the first SD write to a fresh file on a large, freshly-formatted
            # card has to walk the FAT for a free cluster, which can take many
            # seconds even though the write itself succeeds. A short timeout
            # here reads as a lost ack and aborts the whole transfer.
            #
            # Configure DTR/RTS before opening. On Windows, Serial(port, ...)
            # opens immediately with both control lines asserted; on an
            # ESP32-S3 native USB-Serial/JTAG port that pulse sends the freshly
            # flashed board back into ROM download mode. Clearing the lines
            # afterward is too late — the transfer then sees only "ESP-ROM"
            # and the player never receives PING. This mirrors serial_monitor.
            candidate = serial.Serial()
            candidate.port = port
            candidate.baudrate = 115200
            candidate.timeout = 20
            candidate.dtr = False
            candidate.rts = False
            candidate.open()
            ser = candidate
            break
        except Exception as e:
            if candidate is not None:
                try:
                    candidate.close()
                except Exception:
                    pass
            yield f"  opening {port}… ({e})\n"
            time.sleep(1.0)
    if ser is None:
        yield f"[error] could not open {port}\n"
        return False

    def line():
        text = ser.readline().decode(errors="replace").strip()
        if cancelled():
            # Cancel interrupted this read, or arrived while it waited: what it
            # returned is not the board's answer.
            raise _TransferCancelled
        return text

    run.on_cancel = lambda: _interrupt_serial(ser)
    try:
        if cancelled():
            raise _TransferCancelled
        # Read the boot greeting before anything resets the input buffer.
        #
        # A board that cannot mount the card prints "ERR sd-mount-failed" and
        # halts, never answering a PING again. The retry loop below clears the
        # buffer before each attempt, which used to discard that line, so a card
        # that simply had no power produced ~165s of silence and a guess
        # ("did not report READY (SD mounted?)") when the board had already
        # said precisely what was wrong. Observed 2026-08-16.
        #
        # The player also greets with whatever it is doing ("Playing: …"), which
        # is not READY — the PING loop below is what establishes contact.
        ser.timeout = 3
        greeting = line()
        ser.timeout = 20
        if greeting:
            yield f"  board says: {greeting}\n"
        if greeting.startswith("ERR sd-mount"):
            yield ("[error] the board could not mount the SD card — it is halted.\n"
                   "  Check the card is inserted and formatted FAT32, that the reader has\n"
                   "  power, and that its CS pin matches the SD Card node.\n")
            return False

        ready = greeting == "READY"
        last = greeting
        attempt = 0
        while not ready and attempt < 8:
            attempt += 1
            ser.reset_input_buffer()
            ser.write(b"PING\n")
            ser.flush()
            reply = line()
            if reply == "READY":
                ready = True
                break
            if reply:
                last = reply
                yield f"  board says: {reply}\n"
            else:
                # Say something every attempt. Silence here is indistinguishable
                # from a hang, and this loop can run for well over two minutes.
                yield f"  waiting for the board ({attempt}/8)…\n"
            time.sleep(0.5)
        if not ready:
            detail = f" — last reply: {last}" if last else " — it sent nothing at all"
            yield (f"[error] the board never reported READY{detail}\n"
                   "  If it sent nothing, check power and that the player flashed.\n")
            return False

        # Raise the link now that the board has proven it is alive. A song is
        # megabytes: at 115200 that is ~11 minutes, which makes the feature
        # unusable. The handshake stays at 115200 so first contact can never be
        # what fails, and the new rate is verified with a PING before any file
        # is sent — a bridge that cannot hold it falls back rather than
        # corrupting a transfer.
        ser.write(f"BAUD {PROVISION_BAUD}\n".encode())
        ser.flush()
        if line() == "OK":
            time.sleep(0.15)  # device flushes its "OK" and switches
            ser.baudrate = PROVISION_BAUD
            fast = False
            for _ in range(5):
                ser.reset_input_buffer()
                ser.write(b"PING\n")
                ser.flush()
                if line() == "READY":
                    fast = True
                    break
                time.sleep(0.2)
            if fast:
                yield f"  link raised to {PROVISION_BAUD} baud\n"
            else:
                ser.baudrate = 115200
                ser.reset_input_buffer()
                yield "  [warn] board did not answer at the higher rate — continuing at 115200\n"
        else:
            yield "  [warn] board kept the link at 115200 (older sketch?)\n"

        for path, data in payloads:
            yield f"  -> {path} ({len(data)} bytes)\n"
            ser.reset_input_buffer()
            ser.write(f"PUT {path} {len(data)}\n".encode())
            ser.flush()
            if line() != "OK":
                yield f"[error] device refused {path}\n"
                return False
            sent = 0
            # Report roughly every 5%. A multi-megabyte song is minutes of
            # transfer, and a log that says nothing at all for that long is
            # indistinguishable from a hang — which is exactly how a genuine
            # stall was misread during bring-up.
            step = max(len(data) // 20, CHUNK)
            next_report = step
            started = time.monotonic()
            while sent < len(data):
                block = data[sent:sent + CHUNK]
                ser.write(block)
                ser.flush()
                ack = line()
                if ack != "A":
                    # The player says why when it can ("ERR write-failed n/m"):
                    # a full or failing card, not a lost serial line.
                    reason = ack if ack.startswith("ERR") else "lost ack"
                    yield f"[error] {reason} for {path} at byte {sent}\n"
                    return False
                sent += len(block)
                if sent >= next_report and sent < len(data):
                    elapsed = time.monotonic() - started
                    rate = sent / elapsed / 1024 if elapsed > 0 else 0
                    eta = (len(data) - sent) / (sent / elapsed) if sent and elapsed > 0 else 0
                    yield f"     {sent * 100 // len(data)}%  {rate:.0f} KB/s  ~{eta:.0f}s left\n"
                    next_report = sent + step
            done = line()
            if done != "DONE":
                detail = f": {done}" if done.startswith("ERR") else ""
                yield f"[error] {path} was not confirmed{detail}\n"
                return False
        ser.write(b"END\n")
        ser.flush()
        line()
        yield "  SD transfer complete.\n"
        return True
    except _TransferCancelled:
        yield _TRANSFER_CANCELLED_LINE
        return _TRANSFER_CANCELLED
    except Exception as error:
        # An interrupted write can surface as a serial error; after a cancel
        # that is the cancel, not a fault.
        if cancelled():
            yield _TRANSFER_CANCELLED_LINE
            return _TRANSFER_CANCELLED
        yield f"[error] the serial link broke: {error}\n"
        return False
    finally:
        run.on_cancel = None
        ser.close()


_WINDOWS_EDITION_LABELS = {
    "Core": "Home",
    "CoreN": "Home N",
    "CoreSingleLanguage": "Home Single Language",
    "Professional": "Pro",
    "ProfessionalN": "Pro N",
    "Enterprise": "Enterprise",
    "EnterpriseN": "Enterprise N",
    "Education": "Education",
    "EducationN": "Education N",
}


def _system_info() -> dict:
    """Exact host OS name/build for the hardware validation report's Host OS
    field — no browser API can expose this (User-Agent Client Hints only give
    a coded Windows release marker, never the real build number)."""
    system = platform.system()
    if system == "Windows":
        try:
            build = sys.getwindowsversion().build  # type: ignore[attr-defined]
            release = "11" if build >= 22000 else "10"
            version_label = f"10.0.{build}"
        except Exception:
            build = None
            release = platform.release()
            version_label = platform.version()
        try:
            edition = _WINDOWS_EDITION_LABELS.get(platform.win32_edition())  # type: ignore[attr-defined]
        except Exception:
            edition = None
        os_label = f"Windows {release}" + (f" {edition}" if edition else "")
    elif system == "Darwin":
        mac_release, _, _ = platform.mac_ver()
        os_label = f"macOS {mac_release}" if mac_release else "macOS"
        version_label = mac_release or platform.release()
    elif system == "Linux":
        try:
            info = platform.freedesktop_os_release()  # type: ignore[attr-defined]
            os_label = info.get("PRETTY_NAME") or f"Linux {platform.release()}"
        except Exception:
            os_label = f"Linux {platform.release()}"
        version_label = platform.release()
    else:
        os_label = system or "Unknown"
        version_label = platform.release()
    return {
        "ok": True,
        "os": os_label,
        "osVersion": version_label,
    }


# ── Endpoints ─────────────────────────────────────────────────────────────────
@router.get("/api/system-info")
def system_info():
    return _system_info()


@router.get("/api/health")
def health():
    """Liveness + which build engine is active + arduino-cli availability (so
    the UI can show status). `arduinoCli`/`version` are kept as-is even when
    fbuild is the active engine, since older frontend builds only read those."""
    # Cached per executable (`tool_versions`): every open tab polls this.
    version = tool_versions.tool_version(toolchain._ARDUINO_CLI, ["version"])
    fbuild_version = tool_versions.tool_version(toolchain._FBUILD_BIN, ["--version"])
    return {
        "ok": True,
        "arduinoCli": bool(toolchain._ARDUINO_CLI),
        "version": version,
        "engine": toolchain._active_engine(),
        "fbuild": bool(toolchain._FBUILD_BIN),
        "fbuildVersion": fbuild_version,
    }


_CHIP_PROBE_TIMEOUT_S = 12
_CHIP_LINE = re.compile(r"Detecting chip type\.\.\.\s*(ESP[\w-]+)|Chip type:\s*(ESP[\w-]+)", re.IGNORECASE)


def _parse_esp_chip(output: str) -> str | None:
    """The chip family esptool named ("ESP32-S3"), or None when it named none."""
    match = _CHIP_LINE.search(output or "")
    if not match:
        return None
    # "ESP32-D0WD-V3" and "ESP8266EX" are packages of the ESP32 and ESP8266.
    name = (match.group(1) or match.group(2)).upper()
    # C61 goes ahead of C6, which its name starts with.
    for family in ("ESP32-S2", "ESP32-S3", "ESP32-C2", "ESP32-C3", "ESP32-C5", "ESP32-C61", "ESP32-C6", "ESP32-H2", "ESP32-P4"):
        if name.startswith(family):
            return family
    if name.startswith("ESP8266"):
        return "ESP8266"
    return "ESP32" if name.startswith("ESP32") else None


@router.get("/api/serial/chip")
def serial_chip(port: str):
    """Which Espressif chip answers on `port`, asked of its ROM bootloader.

    An upload built for another chip only fails at the flash, after the whole
    build, and on a first run after the wrong chip's tools have downloaded.
    This asks first. It never blocks an upload by itself: `chip` is null
    whenever the board does not answer (no auto-reset circuit, a busy port,
    not an Espressif board), and the caller then carries on as before.

    `--no-stub` keeps a board that was put in download mode by hand in that
    mode for the flash that follows; a board with an auto-reset circuit is
    reset back into its sketch.
    """
    port = (port or "").strip()
    if not port or not toolchain._ESPTOOL_BIN:
        return {"ok": True, "chip": None}
    if _flash_in_progress() or (streaming._stream_active() and streaming._stream_port == port):
        return {"ok": True, "chip": None}
    _release_monitor(port)
    try:
        with _flashing():   # keeps `board list` off the port — see serial_ports()
            proc = subprocess.run(
                [toolchain._ESPTOOL_BIN, "--port", port, "--connect-attempts", "2", "--no-stub", "chip-id"],
                capture_output=True, text=True, timeout=_CHIP_PROBE_TIMEOUT_S,
                creationflags=NO_CONSOLE_WINDOW,
            )
    except (OSError, subprocess.SubprocessError):
        return {"ok": True, "chip": None}
    return {"ok": True, "chip": _parse_esp_chip(proc.stdout)}


@router.get("/api/serial/ports")
def serial_ports(quick: bool = False):
    """List serial ports for the upload dropdown.

    `quick` skips the arduino-cli half: presence only, from the OS, with no
    port opened. The Upload tab polls with it so an unplugged board stops
    reading as connected, without `board list` reaching into a port the serial
    monitor holds every few seconds.

    Merges two sources so nothing is missed:
      1. `arduino-cli board list` — richer (includes matching board names/FQBNs).
      2. pyserial's OS-level enumeration — catches generic USB-serial adapters
         (CH340/CH343/CP210x/FTDI) that arduino-cli's discovery often does NOT
         report, which is why a CH343 (e.g. COM4) can show up in Device Manager
         yet be absent from the dropdown.
    Keyed by a normalised address so the same port from both sources is merged.
    """
    by_addr: dict[str, dict] = {}

    def norm(addr):
        return (addr or "").strip().upper()

    # 1) arduino-cli detected ports (board/FQBN matches when recognised)
    #
    # Skipped while a flash is running: `board list` *opens* every serial port
    # to identify what is on it, holding each for several seconds. If that
    # lands while esptool is trying to connect, the flash dies with a bare
    # "Access is denied" that looks like a stuck monitor, a wedged driver, or a
    # dead board — none of which it is. Cost hours on 2026-08-16. pyserial's
    # enumeration below needs no open and still lists the port, so the dropdown
    # keeps working during an upload; only the board-name enrichment pauses.
    if not quick and toolchain._ARDUINO_CLI and not _flash_in_progress():
        try:
            data = toolchain.arduino_cli_json(["board", "list"], timeout=30)
            # arduino-cli 1.x: {"detected_ports": [{"port": {...}, "matching_boards": [...]}]}
            raw = data.get("detected_ports", data) if isinstance(data, dict) else data
            for entry in raw or []:
                port = entry.get("port", entry) if isinstance(entry, dict) else {}
                if port.get("protocol") and port.get("protocol") != "serial":
                    continue  # skip network ports
                addr = port.get("address")
                if not addr:
                    continue
                boards = entry.get("matching_boards") or [] if isinstance(entry, dict) else []
                by_addr[norm(addr)] = {
                    "address": addr,
                    "label": port.get("label") or addr,
                    "protocol": port.get("protocol", "serial"),
                    "boards": [{"name": b.get("name"), "fqbn": b.get("fqbn")} for b in boards],
                    "vid": None,
                    "pid": None,
                    "serialNumber": None,
                    "manufacturer": None,
                    "product": None,
                    "interface": None,
                    "location": None,
                    "hwid": None,
                }
        except Exception:
            pass  # fall through to pyserial below

    # 2) pyserial OS-level ports (the catch-all)
    try:
        from serial.tools import list_ports
        for p in list_ports.comports():
            key = norm(p.device)
            if not key:
                continue
            desc = (p.description or "").strip()
            label = f"{p.device} ({desc})" if desc and desc.lower() != "n/a" else p.device
            if key in by_addr:
                # Enrich a bare arduino-cli entry with the OS description.
                if by_addr[key]["label"] in (p.device, None) and desc:
                    by_addr[key]["label"] = label
                by_addr[key].update({
                    "vid": getattr(p, "vid", None),
                    "pid": getattr(p, "pid", None),
                    "serialNumber": getattr(p, "serial_number", None),
                    "manufacturer": getattr(p, "manufacturer", None),
                    "product": getattr(p, "product", None),
                    "interface": getattr(p, "interface", None),
                    "location": getattr(p, "location", None),
                    "hwid": getattr(p, "hwid", None),
                })
            else:
                by_addr[key] = {
                    "address": p.device,
                    "label": label,
                    "protocol": "serial",
                    "boards": [],
                    "vid": getattr(p, "vid", None),
                    "pid": getattr(p, "pid", None),
                    "serialNumber": getattr(p, "serial_number", None),
                    "manufacturer": getattr(p, "manufacturer", None),
                    "product": getattr(p, "product", None),
                    "interface": getattr(p, "interface", None),
                    "location": getattr(p, "location", None),
                    "hwid": getattr(p, "hwid", None),
                }
    except Exception:
        pass

    return {"ok": True, "ports": sorted(by_addr.values(), key=lambda x: x["address"])}


# The open serial monitor handles by port, so a flash can reclaim one.
#
# The monitor's response closes its port when the client goes away
# (`_PortStreamingResponse`), but an upload that follows the browser's abort
# must not race that. Tracking the handles here makes reclaiming explicit.
_monitor_lock = threading.RLock()  # re-entrant: see toolchain._active_build_lock
_monitors: dict = {}


class _PortStreamingResponse(StreamingResponse):
    """A stream whose generator holds a serial port, with an explicit release.

    On a client disconnect Starlette cancels the response but never closes a
    sync generator, so its `finally` (and the port) waited for garbage
    collection. `on_close` runs as soon as the response ends, however it ends.
    Cancellation waits for the running `next()` to return, so the generator is
    never executing at that point.
    """

    def __init__(self, content, on_close, **kwargs):
        super().__init__(content, **kwargs)
        self._on_close = on_close

    async def __call__(self, scope, receive, send):
        try:
            await super().__call__(scope, receive, send)
        finally:
            self._on_close()


class _BuildStreamingResponse(_PortStreamingResponse):
    """A build or flash stream that is run to its end when the browser leaves.

    Left suspended, its generator kept the build lock, the sketch folder and the
    flash count until garbage collection or the stale-build reclaim, with the
    tool stalled on an unread pipe. The rest of the stream is read on a thread
    instead, marked abandoned (`toolchain._build_was_abandoned`): what is
    running finishes, nothing new starts, and every `finally` then runs. While
    `holds_port()` is true the stream is closed at once, as an SD card transfer
    has no reason to outlive its browser.
    """

    def __init__(self, lines, holds_port: Callable[[], bool] = lambda: False, **kwargs):
        self._lines = lines
        self._holds_port = holds_port
        self._abandoned = threading.Event()
        self._marked_lines = self._marked()
        super().__init__(self._marked_lines, self._finish, **kwargs)

    def _marked(self):
        try:
            while True:
                # Per `next()`: each may run on a different worker thread.
                previous = getattr(toolchain._build_context, "abandoned", None)
                toolchain._build_context.abandoned = self._abandoned
                try:
                    line = next(self._lines)
                except StopIteration:
                    return
                finally:
                    toolchain._build_context.abandoned = previous
                yield line
        finally:
            self._lines.close()

    def _finish(self):
        if self._marked_lines.gi_frame is None:
            return  # ran to its end
        self._abandoned.set()
        if self._holds_port():
            self._marked_lines.close()
            return
        threading.Thread(
            target=collections.deque, args=(self._marked_lines, 0), daemon=True).start()


# Number of flashes in flight. `board list` opens every serial port to probe
# it, so it must not run while esptool is trying to connect — see serial_ports().
# A counter rather than a flag: the show pipeline flashes three times in one
# request, and nested/overlapping phases must not clear it early.
_flash_lock = threading.RLock()  # re-entrant: see toolchain._active_build_lock
_flash_count = 0


def _flash_in_progress() -> bool:
    with _flash_lock:
        return _flash_count > 0


@contextlib.contextmanager
def _flashing():
    """Mark a flash as running for the duration of the block."""
    global _flash_count
    with _flash_lock:
        _flash_count += 1
    try:
        yield
    finally:
        with _flash_lock:
            _flash_count -= 1


def _release_monitor(port: str) -> bool:
    """Close the serial monitor if it holds `port`. True if one was closed."""
    with _monitor_lock:
        ser = _monitors.pop(port, None)
        if ser is None:
            return False
        try:
            ser.close()
        except Exception:
            pass
        return True


@router.get("/api/serial/monitor")
def serial_monitor(port: str, baud: int = 115200):
    """Stream text received from a board until the browser disconnects.

    The endpoint owns the port only for the lifetime of this response.  That
    keeps serial monitoring opt-in and lets an upload reclaim the same port as
    soon as the frontend aborts the stream.
    """
    if not port:
        return JSONResponse({"ok": False, "error": "a serial port is required"}, status_code=400)
    if baud < 300 or baud > 4_000_000:
        return JSONResponse({"ok": False, "error": "unsupported baud rate"}, status_code=400)
    if streaming._stream_active() and streaming._stream_port == port:
        return JSONResponse({"ok": False, "error": "port is in use by a live stream — stop it first"}, status_code=409)

    held: dict = {"ser": None}

    def release():
        ser = held["ser"]
        if ser is None:
            return
        with _monitor_lock:
            if _monitors.get(port) is ser:
                del _monitors[port]
        try:
            ser.close()
        except Exception:
            pass

    def stream():
        try:
            import serial
        except ImportError:
            yield b"[error] pyserial is not installed\n"
            return

        ser = None
        try:
            # Configure the control lines *before* opening, not after.
            #
            # `serial.Serial(port, ...)` opens immediately, and Windows asserts
            # DTR and RTS on open — so clearing them on the next line is already
            # too late: the pulse has happened. On an ESP32 those lines drive the
            # auto-reset circuit (EN and GPIO0), and on a native USB-Serial/JTAG
            # part the ROM reads that same combination as "enter download mode".
            # Observed on an ESP32-S3: attaching the monitor reset the board into
            # `boot:0x0 (DOWNLOAD(USB/UART0))`, waiting for a download that was
            # never coming, with the freshly flashed sketch never running.
            #
            # Building the port unopened lets pyserial apply the state we want as
            # part of the open itself.
            ser = serial.Serial()
            ser.port = port
            ser.baudrate = baud
            ser.timeout = 0.2
            ser.dtr = False
            ser.rts = False
            ser.open()
            held["ser"] = ser
            with _monitor_lock:
                _monitors[port] = ser
            yield f"[serial] connected to {port} at {baud} baud\n".encode()
            while True:
                data = ser.read(ser.in_waiting or 1)
                # Yield even with nothing to send. A disconnect can only take
                # effect between two `next()` calls, so yielding solely when
                # data arrives means a *quiet* board has no cancellation point:
                # the client aborts, this loop keeps reading, and the port
                # stays open. The next upload then fails with "Access is
                # denied" — which is what a freshly flashed, silent provisioner
                # produced on 2026-08-16. The empty chunk costs nothing on the
                # wire and lets the response release the port after at most one
                # read timeout.
                # A closed handle means a flash reclaimed the port (see
                # _release_monitor); end the stream instead of erroring.
                if not ser.is_open:
                    yield b"\n[serial] port released for upload\n"
                    return
                yield data if data else b""
        except GeneratorExit:
            return
        except Exception as e:
            # Real pyserial raises from `read` the moment another thread's
            # `_release_monitor` closes the handle (PortNotOpenError, or a
            # Windows ClearCommError failure), so the `is_open` check above
            # never sees the release; a closed port here is that deliberate
            # reclaim, not a fault to report.
            if ser is not None and not ser.is_open:
                yield b"\n[serial] port released for upload\n"
                return
            yield f"[error] {e}\n".encode(errors="replace")
        finally:
            release()

    return _PortStreamingResponse(stream(), release, media_type="text/plain; charset=utf-8")


@router.get("/api/board/address")
def find_board_address(host: str = ""):
    """The number behind a board's `.local` name, for a phone that cannot look it up."""
    if not re.fullmatch(r"[a-z0-9-]{1,63}\.local", host):
        return JSONResponse({"ok": False, "error": "host must be a board's .local name"}, status_code=400)
    try:
        return {"ok": True, "address": wireless_update.resolve(host)}
    except wireless_update.WirelessError:
        return {"ok": False, "error": f"No board on this network answers to {host}. Check that the board is "
                                      "powered, and that this computer is on the same network."}


@router.post("/api/rtc/set")
def set_rtc_time(payload: dict = Body(...)):
    """Set a DS3231 through a Studio-generated sketch already on the board.

    This is deliberately a narrow protocol rather than an arbitrary serial
    write endpoint: the browser may send one validated local civil timestamp,
    and firmware must explicitly acknowledge that it wrote the RTC.
    """
    import datetime as _datetime
    import re as _re

    port = str(payload.get("port") or "").strip()
    value = str(payload.get("dateTime") or "").strip()
    match = _re.fullmatch(r"(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2}):(\d{2})", value)
    if not port:
        return JSONResponse({"ok": False, "error": "a serial port is required"}, status_code=400)
    if not match:
        return JSONResponse({"ok": False, "error": "dateTime must use YYYY-MM-DD HH:MM:SS"}, status_code=400)
    try:
        _datetime.datetime(*map(int, match.groups()))
    except ValueError:
        return JSONResponse({"ok": False, "error": "dateTime is not a real calendar time"}, status_code=400)
    if _flash_in_progress():
        return JSONResponse({"ok": False, "error": "an upload is using the serial port"}, status_code=409)
    if streaming._stream_active() and streaming._stream_port == port:
        return JSONResponse({"ok": False, "error": "port is in use by a live stream — stop it first"}, status_code=409)

    _release_monitor(port)
    try:
        import serial
        # DTR/RTS set before opening, for the reason given in `serial_monitor`:
        # a reset here would send the command into a rebooting board.
        ser = serial.Serial()
        ser.port = port
        ser.baudrate = 115200
        ser.timeout = 3
        ser.write_timeout = 3
        ser.dtr = False
        ser.rts = False
        ser.open()
        try:
            # Give USB CDC/bridge boards a moment after opening, then discard
            # boot chatter before issuing the one explicit command.
            time.sleep(0.25)
            if hasattr(ser, "reset_input_buffer"):
                ser.reset_input_buffer()
            ser.write(f"FLS_RTC_SET {value}\n".encode("ascii"))
            ser.flush()
            deadline = time.monotonic() + 3.0
            serial_message = ""
            while time.monotonic() < deadline:
                reply = ser.readline().decode(errors="replace").strip()
                if reply.startswith("RTC clock set "):
                    serial_message = reply
                if reply == "FLS_RTC_OK":
                    return {"ok": True, "dateTime": value, "serialMessage": serial_message or "RTC clock set successfully"}
                if reply == "FLS_RTC_ERROR":
                    return JSONResponse({
                        "ok": False,
                        "error": "the board could not write the DS3231",
                        "serialMessage": serial_message or "RTC clock set failed",
                    }, status_code=502)
            return JSONResponse({"ok": False, "error": "the board did not acknowledge the RTC command; upload the current sketch first"}, status_code=504)
        finally:
            ser.close()
    except Exception as exc:
        return JSONResponse({"ok": False, "error": str(exc)}, status_code=503)


def _network_target(payload: dict, ino: str) -> dict | None:
    """The board to send `ino` to over the network, or None for a USB upload.
    Raises ValueError for a target that cannot be used."""
    network = wireless_update.target_from(payload.get("network"))
    if network and not toolchain._takes_wireless_updates(ino):
        # Sent anyway, it would be the last program that board could take.
        raise ValueError("this sketch does not take wireless updates, so the board could not be updated "
                         "over the network again: use its USB port")
    return network


@router.post("/api/upload")
def upload(payload: dict = Body(...)):
    """Compile a raw `.ino` and upload it to the board, streaming logs as text.

    Body: {"ino": "<sketch source>", "fqbn": "esp32:esp32:esp32s3", "port": "COM5"}.
    Compiles first; uploads only if that succeeds and a port was given.
    "network": {"host", "password"} in place of the port sends the program over
    the network to a board that takes wireless updates.
    """
    engine = toolchain._active_engine()
    if engine == "fbuild" and not toolchain._FBUILD_BIN:
        return JSONResponse({"ok": False, "error": "fbuild not found"}, status_code=400)
    if engine == "arduino-cli" and not toolchain._ARDUINO_CLI:
        return JSONResponse({"ok": False, "error": "arduino-cli not found"}, status_code=400)
    ino = payload.get("ino") or ""
    fqbn = (payload.get("fqbn") or toolchain._DEFAULT_FQBN).strip()
    engine = toolchain._engine_for_board(fqbn, ino)
    port = (payload.get("port") or "").strip()
    try:
        files = toolchain._sketch_files_from(payload.get("files"))
        network = _network_target(payload, ino)
    except ValueError as exc:
        return JSONResponse({"ok": False, "error": str(exc)}, status_code=400)
    if network:
        port = ""
    if port and streaming._stream_active() and streaming._stream_port == port:
        return JSONResponse({"ok": False, "error": "port is in use by a live stream — stop it first"}, status_code=409)
    # A serial monitor on the same port blocks esptool with a bare
    # PermissionError. The frontend aborts it before every upload, but that
    # abort alone does not guarantee release — Starlette only notices a dropped
    # client when a body write fails, and a quiet board never triggers one — so
    # reclaim the handle explicitly instead of racing disconnect detection.
    if port:
        _release_monitor(port)

    flash_mb = toolchain._flash_mb_from(payload)
    usb_cdc = toolchain._usb_cdc_from(payload)
    retry_options = {"reuse_compiled": True} if payload.get("reuseCompiled") is True else {}
    if network:
        retry_options = {"network": network}

    if engine == "fbuild":
        def stream():
            rc, phase = yield from _compile_upload_fbuild(
                "Sketch", ino, fqbn, port, flash_mb, usb_cdc, **_files_kw(files), **retry_options)
            yield from _upload_result_lines(rc, phase, port or network)
        return _BuildStreamingResponse(stream(), media_type="text/plain")

    def stream():
        yield from _engine_switch_lines(fqbn, ino)
        rc, phase = yield from _compile_upload_in_workspace(
            "Sketch", toolchain.SKETCH, ino, fqbn, port, files, usb_cdc=usb_cdc,
            flash_mb=flash_mb, **retry_options)
        yield from _upload_result_lines(rc, phase, port or network)

    return _BuildStreamingResponse(stream(), media_type="text/plain")


@router.post("/api/build/cancel")
def cancel_build():
    """Stop the build in progress, if there is one.

    Idempotent and safe to call when nothing is running — the UI offers it
    whenever an upload is busy, and a build that finished a moment earlier is
    not an error worth reporting."""
    return JSONResponse({"ok": True, "cancelled": toolchain._cancel_active_build()})


@router.post("/api/compile-check/cancel")
def cancel_compile_check():
    """Stop the capacity check in progress, if there is one. The check's
    request then answers with `cancelled`; an upload is never touched."""
    return JSONResponse({"ok": True, "cancelled": toolchain._cancel_active_build(background=True)})


@router.post("/api/compile-check")
@toolchain._background_build
def compile_check(payload: dict = Body(...)):
    """Compile-only capacity check for the live controller-capacity meter: runs
    the same compile a real Upload would (no port, so nothing is flashed) and
    returns one JSON result with the toolchain's real flash/RAM size report,
    instead of a streamed log.

    Body: {"ino": "<sketch source>", "fqbn": "esp32:esp32:esp32s3[:PSRAM=opi]"}.
    """
    engine = toolchain._active_engine()
    if engine == "fbuild" and not toolchain._FBUILD_BIN:
        return JSONResponse({"ok": False, "error": "fbuild not found"}, status_code=400)
    if engine == "arduino-cli" and not toolchain._ARDUINO_CLI:
        return JSONResponse({"ok": False, "error": "arduino-cli not found"}, status_code=400)

    ino = (payload.get("ino") or "").strip()
    fqbn = (payload.get("fqbn") or toolchain._DEFAULT_FQBN).strip()
    engine = toolchain._engine_for_board(fqbn, ino)
    if not ino:
        return JSONResponse({"ok": False, "error": "no sketch to compile"}, status_code=400)
    # The SD player is flashed from its own workspace (see `_build_flash`).
    # Measuring it there too is what lets the upload that follows reuse this
    # build: arduino-cli keys its cache on the sketch folder's path.
    workspace = PLAYER_SKETCH if payload.get("sketch") == PLAYER_SKETCH else toolchain.SKETCH
    try:
        files = toolchain._sketch_files_from(payload.get("files"))
    except ValueError as exc:
        return JSONResponse({"ok": False, "error": str(exc)}, status_code=400)

    if engine == "fbuild":
        flash_mb = toolchain._flash_mb_from(payload)
        usb_cdc = toolchain._usb_cdc_from(payload)
        # The size cache sits in the shared build folder, so it is read while
        # this build still holds the lock.
        cached: dict = {}

        def read_size_cache(_env: str) -> tuple[()]:
            cached.update(_fbuild_cached_sizes(fqbn, flash_mb, usb_cdc, ino))
            return ()

        lines, (rc, phase) = _drain_compile(
            _compile_upload_fbuild("Capacity check", ino, fqbn, "", flash_mb, usb_cdc, **_files_kw(files),
                                   collect=read_size_cache))
        sizes = _fbuild_size_bytes_report(lines)
        # A no-op incremental build (nothing changed since the last compile)
        # skips fbuild's own "Flash:"/"RAM:" line entirely — fall back to its
        # persisted size-cache file rather than reporting an empty result for
        # a build that actually succeeded.
        if rc == 0 and sizes.get("flash") is None and sizes.get("ram") is None:
            sizes = cached or sizes
        # A genuine overflow is usually a hard linker failure with no size
        # summary at all (see `_fbuild_overflow_estimate`) — derive the actual
        # over-100% percentage from the linker's own error instead of leaving
        # the frontend with nothing but "won't fit".
        if rc != 0 and sizes.get("flash") is None and sizes.get("ram") is None:
            estimate = _fbuild_overflow_estimate(lines)
            if estimate.get("flash") or estimate.get("ram"):
                sizes = estimate
    else:
        flash_mb = toolchain._flash_mb_from(payload)
        usb_cdc = toolchain._usb_cdc_from(payload)
        lines, (rc, phase) = _drain_compile(_compile_upload_in_workspace(
            "Capacity check", workspace, ino, fqbn, "", files, usb_cdc=usb_cdc,
            flash_mb=flash_mb))
        sizes = _size_bytes_report(lines)

    ok = rc == 0
    # Nothing was compiled: the request waited out `_FBUILD_LOCK_TIMEOUT_S`
    # behind another build (commonly the user's own Upload) and gave up. The
    # upload path already refuses to blame the sketch for this — the meter used
    # to, reporting "Compile failed — see helper log" for a design that had not
    # been built at all, next to an Upload that then succeeded. It is a
    # not-measured state, so the frontend retries rather than showing a verdict.
    busy = not ok and phase == "busy"
    cancelled = rc == toolchain._BUILD_CANCELLED
    # Either kind of evidence: the linker refusing to produce an image, or a
    # build that succeeded while measuring over its own board limits (see
    # `_over_capacity`) -- the second prints no linker marker at all.
    measured_over = any(
        (sizes.get(kind) or {}).get("percent", 0) > 100 for kind in ("flash", "ram")
    )
    overflow = not ok and not busy and not cancelled and (_looks_like_overflow(lines) or measured_over)
    if ok:
        error = None
    elif cancelled:
        error = "Capacity check cancelled"
    elif busy:
        error = "Another build is running — not measured"
    elif overflow:
        error = "Design is too large for this board"
    elif phase == "space":
        error = "Not enough disk space — not measured"
    elif phase == "download":
        error = "A download failed — not measured"
    elif phase == "engine":
        error = "The build engine could not set up this board — not measured"
    else:
        error = "Compile failed — see helper log"
    return JSONResponse({
        "ok": ok,
        "overflow": overflow,
        "busy": busy,
        "cancelled": cancelled,
        "engine": engine,
        "target": fqbn,
        "flash": sizes.get("flash"),
        "ram": sizes.get("ram"),
        "error": error,
        # Tail of the log only on failure, so the frontend can surface *why*
        # without the endpoint always shipping the full compile transcript.
        "log": None if ok else "".join(lines)[-4000:],
    })


# -- Firmware image export ----------------------------------------------------
# Exporting a compiled image is two requests, not one. The POST streams the
# compile exactly as an upload does, because a build is minutes long and a
# silent wait reads as a hang; it ends in a marker line naming what it built.
# The browser then GETs that artifact by id. Returning the bytes from the same
# request would mean either holding the stream back until the end (the silent
# wait again) or base64 inside the log, split across chunk boundaries.
_EXPORT_DIR = toolchain._DATA_DIR / "exports"
# Read by the frontend to turn a finished stream into a download. Named in
# src/utils/logView.ts's ALWAYS_KEEP so the condensed console still shows it.
_EXPORT_MARKER = "[binary]"
# A firmware image is a megabyte or two and regenerable; keep the last few so a
# second export can't be served the first one's file, and no more.
_EXPORT_KEEP = 3

# What is worth handing someone, most useful first. An ESP32 `.merged.bin`
# flashes at offset 0 with nothing else needed, which is why it wins over the
# application image beside it: that one wants 0x10000 plus a bootloader and
# partition table already on the board. `firmware.bin` is fbuild's name for the
# application image (an ESP32 one is merged first, `_fbuild_esp32_export`, so
# it never reaches this list alone); the bare `*.bin`/`*.hex` entries are the last resort for a
# toolchain that names its output something else entirely.
_EXPORT_PREFERENCE = (
    "*.merged.bin",
    "*.ino.bin",
    "firmware.bin",
    "*.ino.hex",
    "firmware.hex",
    "*.ino.uf2",
    "firmware.uf2",
    "*.bin",
    "*.hex",
)


# Export directories whose build is still running. A second export's prune
# must never remove one of these: a long compile's mtime can age past newer,
# already-finished exports while it is still writing its image.
_active_exports: set[Path] = set()
_active_exports_lock = threading.RLock()  # re-entrant: see toolchain._active_build_lock


def _prune_exports(keep=_EXPORT_KEEP):
    """Drop all but the newest `keep` finished exports; in-progress ones stay."""
    with _active_exports_lock:
        active = set(_active_exports)
    try:
        kept = sorted(
            (path for path in _EXPORT_DIR.iterdir() if path.is_dir() and path not in active),
            key=lambda path: path.stat().st_mtime,
            reverse=True,
        )
    except OSError:
        return
    for stale in kept[keep:]:
        shutil.rmtree(stale, ignore_errors=True)


def _export_artifact(build_dir: Path, fqbn: str = "") -> Path | None:
    """The one file worth exporting out of a finished build's artifacts."""
    # A Pico is flashed by dropping a `.uf2` on its BOOTSEL drive, which
    # ignores the `.bin` built beside it.
    uf2_first = ("*.ino.uf2", "firmware.uf2", "*.uf2") if fqbn.startswith("rp2040:") else ()
    for pattern in uf2_first + _EXPORT_PREFERENCE:
        matches = sorted(build_dir.glob(pattern))
        if matches:
            return matches[0]
    return None


# fbuild leaves an ESP32 build's parts side by side (`bootloader.bin`,
# `partitions.bin`, `boot_app0.bin`, and the application as `firmware.bin`) and
# merges nothing, where arduino-cli's ESP32 core writes `.merged.bin`. Handed
# out alone, `firmware.bin` flashed at 0x0 overwrites the bootloader and the
# board never boots. The helper merges the parts itself, the way esptool's
# merge_bin does (each at its offset, gaps 0xFF), so both engines export one
# image that flashes at 0x0.
#
# The bootloader's offset is fixed per chip, and its image header names the chip
# (`chip_id`, bytes 12-13). Only chips whose offset is known are merged; any
# other keeps the application image, named with the offset it needs.
_ESP_IMAGE_MAGIC = 0xE9
_ESP32_BOOTLOADER_OFFSET_BY_CHIP_ID: dict[int, int] = {
    0: 0x1000,   # ESP32
    2: 0x1000,   # ESP32-S2
    5: 0x0,      # ESP32-C3
    9: 0x0,      # ESP32-S3
    12: 0x0,     # ESP32-C2
    13: 0x0,     # ESP32-C6
    16: 0x0,     # ESP32-H2
}
# Arduino-ESP32's partition table offset (CONFIG_PARTITION_TABLE_OFFSET), which
# every fbuild ESP32 environment uses.
_ESP32_PARTITION_TABLE_OFFSET = 0x8000
_ESP32_PARTITION_MAGIC = b"\xaa\x50"
_ESP32_PARTITION_ENTRY = 32
_ESP32_DEFAULT_APP_OFFSET = 0x10000


def _esp32_bootloader_offset(bootloader: bytes) -> int | None:
    """Where this bootloader image flashes, from the chip its header names."""
    if len(bootloader) < 16 or bootloader[0] != _ESP_IMAGE_MAGIC:
        return None
    chip_id = int.from_bytes(bootloader[12:14], "little")
    return _ESP32_BOOTLOADER_OFFSET_BY_CHIP_ID.get(chip_id)


def _esp32_partition_offsets(table: bytes) -> tuple[int | None, int | None]:
    """(otadata offset, offset of the application the bootloader starts) from
    a binary partition table: `ota_0` when the table has OTA slots, else the
    factory partition."""
    otadata = factory = ota_0 = None
    for start in range(0, len(table) - _ESP32_PARTITION_ENTRY + 1, _ESP32_PARTITION_ENTRY):
        entry = table[start:start + _ESP32_PARTITION_ENTRY]
        if entry[:2] != _ESP32_PARTITION_MAGIC:
            break  # 0xEBEB is the table's MD5 entry, 0xFFFF its end
        kind, subtype = entry[2], entry[3]
        offset = int.from_bytes(entry[4:8], "little")
        if kind == 1 and subtype == 0x00:
            otadata = offset
        elif kind == 0 and subtype == 0x00:
            factory = offset
        elif kind == 0 and subtype == 0x10:
            ota_0 = offset
    if ota_0 is not None and (otadata is not None or factory is None):
        return otadata, ota_0
    return otadata, factory


def _select_first_slot(label: str, build_dir: Path, port: str):
    """Make the board start the slot a USB flash writes, when its layout has
    two. Returns the exit code.

    A wireless update leaves the board starting its second slot, and records
    that in `otadata`. fbuild 2.5.61 writes the program to the first slot and
    leaves `otadata` alone, so the board would go on running the old program
    after a good flash. arduino-cli writes `boot_app0.bin` there itself."""
    try:
        table = (build_dir / "partitions.bin").read_bytes()
    except OSError:
        return 0
    otadata, _first = _esp32_partition_offsets(table)
    boot_app0 = build_dir / "boot_app0.bin"
    if otadata is None or not _has_second_slot(table) or not boot_app0.is_file():
        return 0
    args = [toolchain._ESPTOOL_BIN, "--port", port, "write-flash", hex(otadata), str(boot_app0)]
    for attempt in range(2):
        lines: list[str] = []
        with _flashing():
            rc, held = yield from _fbuild_attempt(f"{label} · select program slot", args, lines)
        busy = any("access is denied" in line.lower() or "port is busy" in line.lower() for line in lines)
        if rc == 0 or not busy or attempt:
            break
        # fbuild's idle daemon can keep the port of its last flash open.
        toolchain._stop_fbuild_daemon()
    yield from held
    return rc


def _has_second_slot(table: bytes) -> bool:
    return any(table[start:start + 4] == _ESP32_PARTITION_MAGIC + b"\x00\x11"
               for start in range(0, len(table), _ESP32_PARTITION_ENTRY))


def _merge_flash_image(parts: list[tuple[int, bytes]]) -> bytes:
    """One image to flash at 0x0: each part at its offset, gaps 0xFF (erased
    flash), as `esptool merge_bin` writes it. Overlapping parts raise."""
    image = bytearray()
    for offset, data in sorted(parts, key=lambda part: part[0]):
        if offset < len(image):
            raise ValueError(f"flash image parts overlap at 0x{offset:x}")
        image.extend(b"\xff" * (offset - len(image)))
        image.extend(data)
    return bytes(image)


def _fbuild_esp32_export(build_dir: Path, out_dir: Path) -> tuple[Path, str] | None:
    """Write the file to export for an fbuild ESP32 build into `out_dir`:
    the merged image when every part is there and understood, otherwise the
    application image named for its offset. Returns (path, log line), or None
    when the build left no application image."""
    app_path = build_dir / "firmware.bin"
    if not app_path.is_file():
        return None
    app = app_path.read_bytes()
    app_offset = None
    try:
        bootloader = (build_dir / "bootloader.bin").read_bytes()
        table = (build_dir / "partitions.bin").read_bytes()
    except OSError:
        bootloader = table = None
    if bootloader is not None and table is not None:
        boot_offset = _esp32_bootloader_offset(bootloader)
        otadata, app_offset = _esp32_partition_offsets(table)
        if boot_offset is not None and app_offset is not None:
            parts = [(boot_offset, bootloader), (_ESP32_PARTITION_TABLE_OFFSET, table), (app_offset, app)]
            boot_app0 = build_dir / "boot_app0.bin"
            if otadata is not None and boot_app0.is_file():
                parts.append((otadata, boot_app0.read_bytes()))
            try:
                merged = _merge_flash_image(parts)
            except ValueError:
                merged = None
            if merged is not None:
                target = out_dir / "firmware.merged.bin"
                target.write_bytes(merged)
                return target, ("  Merged the bootloader, partition table and application into "
                                "one image: flash it at 0x0.\n")
    offset = app_offset if app_offset is not None else _ESP32_DEFAULT_APP_OFFSET
    target = out_dir / f"firmware.app-0x{offset:x}.bin"
    shutil.copy2(app_path, target)
    return target, (f"  This is the application image only: flash it at 0x{offset:x}, over a "
                    "bootloader and partition table already on the board.\n")


def _collect_fbuild_export(env: str, fqbn: str, out_dir: Path):
    """Put the image to export from fbuild's output folder for `env` into
    `out_dir`, yielding any log line. fbuild builds in place, so the artifacts
    are fetched rather than directed there. Runs under the build lock."""
    built = _fbuild_output_dir(env)
    if not built.is_dir():
        return
    if env.startswith("esp32_"):
        exported = _fbuild_esp32_export(built, out_dir)
        if exported is not None:
            yield exported[1]
            return
    artifact = _export_artifact(built, fqbn)
    if artifact is not None:
        shutil.copy2(artifact, out_dir / artifact.name)


def _export_name(payload: dict, artifact: Path) -> str:
    """`<project><the artifact's own suffixes>`, with the project name reduced to
    something a filesystem and a Content-Disposition header both accept."""
    raw = str(payload.get("name") or toolchain.SKETCH).strip()
    safe = re.sub(r"[^A-Za-z0-9._-]+", "-", raw).strip("-._") or toolchain.SKETCH
    # `.ino.merged.bin` carries which image this is, and that matters when
    # flashing; `.ino` on its own does not.
    suffix = "".join(artifact.suffixes).replace(".ino", "") or artifact.suffix
    return f"{safe}{suffix}"


@router.post("/api/compile-binary")
def compile_binary(payload: dict = Body(...)):
    """Compile a sketch and keep the firmware image for download.

    Body: {"ino": ..., "fqbn": ..., "flashMb": ..., "usbCdcOnBoot": ..., "name": ...}.
    Streams the compile log as text/plain, ending in either
    `[binary] id=<id> name=<file> bytes=<n>` or `[binary] failed`. Nothing is
    sent to the board: this is the same compile an upload runs, with no port.
    """
    engine = toolchain._active_engine()
    if engine == "fbuild" and not toolchain._FBUILD_BIN:
        return JSONResponse({"ok": False, "error": "fbuild not found"}, status_code=400)
    if engine == "arduino-cli" and not toolchain._ARDUINO_CLI:
        return JSONResponse({"ok": False, "error": "arduino-cli not found"}, status_code=400)

    ino = (payload.get("ino") or "").strip()
    fqbn = (payload.get("fqbn") or toolchain._DEFAULT_FQBN).strip()
    engine = toolchain._engine_for_board(fqbn, ino)
    if not ino:
        return JSONResponse({"ok": False, "error": "no sketch to compile"}, status_code=400)
    # The SD player is flashed from its own workspace (see `_build_flash`).
    # Measuring it there too is what lets the upload that follows reuse this
    # build: arduino-cli keys its cache on the sketch folder's path.
    workspace = PLAYER_SKETCH if payload.get("sketch") == PLAYER_SKETCH else toolchain.SKETCH
    try:
        files = toolchain._sketch_files_from(payload.get("files"))
    except ValueError as exc:
        return JSONResponse({"ok": False, "error": str(exc)}, status_code=400)
    flash_mb = toolchain._flash_mb_from(payload)
    usb_cdc = toolchain._usb_cdc_from(payload)

    def stream():
        _EXPORT_DIR.mkdir(parents=True, exist_ok=True)
        out_dir = _EXPORT_DIR / uuid.uuid4().hex
        out_dir.mkdir()
        # Register this build before pruning, so a concurrent export's prune
        # (and this one's) leaves every directory still being written to.
        with _active_exports_lock:
            _active_exports.add(out_dir)
        _prune_exports(_EXPORT_KEEP - 1)
        try:
            if engine == "fbuild":
                rc, _phase = yield from _compile_upload_fbuild(
                    "Export binary", ino, fqbn, "", flash_mb, usb_cdc, **_files_kw(files),
                    collect=lambda env: _collect_fbuild_export(env, fqbn, out_dir))
                built = out_dir
            else:
                yield from _engine_switch_lines(fqbn, ino)
                rc, _phase = yield from _compile_upload_in_workspace(
                    "Export binary", workspace, ino, fqbn, "", files, output_dir=out_dir,
                    usb_cdc=usb_cdc, flash_mb=flash_mb)
                built = out_dir
            if rc != 0:
                yield f"\n{_EXPORT_MARKER} failed\n"
                return
            artifact = _export_artifact(built, fqbn) if built and built.is_dir() else None
            if artifact is None:
                yield ("\n  The compile succeeded but produced no firmware image "
                       "this helper recognises.\n")
                yield f"{_EXPORT_MARKER} failed\n"
                return
            if artifact.parent != out_dir:
                artifact = Path(shutil.copy2(artifact, out_dir / artifact.name))
            # arduino-cli's --output-dir copies everything it built, and the
            # .elf/.map beside a 4MB image are 80MB nobody asked for. Only
            # `out_dir` is ever swept: on the fbuild path `built` is the
            # engine's own build directory, whose contents it still needs.
            for spare in out_dir.iterdir():
                if spare != artifact and spare.is_file():
                    spare.unlink(missing_ok=True)
            name = _export_name(payload, artifact)
            size = artifact.stat().st_size
            yield f"\n  Built {name} ({size // 1024} KB).\n"
            yield f"{_EXPORT_MARKER} id={out_dir.name} name={name} bytes={size}\n"
        except Exception as exc:  # the stream is the only channel back
            yield f"\n*** export failed: {exc} ***\n"
            yield f"{_EXPORT_MARKER} failed\n"
        finally:
            with _active_exports_lock:
                _active_exports.discard(out_dir)

    return _BuildStreamingResponse(stream(), media_type="text/plain")


@router.get("/api/compile-binary/{artifact_id}")
def compile_binary_download(artifact_id: str):
    """Serve an image `/api/compile-binary` just built, by its id."""
    # The id is ours, and a request naming anything else is not asking for an
    # artifact — resolve it as a plain directory name rather than a path.
    if not re.fullmatch(r"[0-9a-f]{32}", artifact_id or ""):
        return JSONResponse({"ok": False, "error": "unknown artifact"}, status_code=404)
    out_dir = _EXPORT_DIR / artifact_id
    artifact = _export_artifact(out_dir) if out_dir.is_dir() else None
    if artifact is None:
        return JSONResponse({"ok": False, "error": "unknown artifact"}, status_code=404)
    return FileResponse(
        artifact, media_type="application/octet-stream", filename=artifact.name)


# The largest sketch source the show upload accepts in a form field. Starlette
# stops a field at 1 MiB, which a player with many patterns passes.
_MAX_SKETCH_FIELD_BYTES = 16 * 1024 * 1024


class _SketchFormRoute(APIRoute):
    """Parses the multipart body with room for a large sketch field. Starlette
    keeps the parsed form, so FastAPI's own `request.form()` reads this one."""

    def get_route_handler(self):
        handler = super().get_route_handler()

        async def handle(request: Request):
            await request.form(max_part_size=_MAX_SKETCH_FIELD_BYTES)
            return await handler(request)

        return handle


async def upload_show(
    meta: str = Form(...),
    player: str = Form(...),
    files: list[UploadFile] = File(default=[]),
    provisioner: str = Form(default=""),
):
    """Music-sync upload: compile + flash the player, then stream the songs and
    shows onto the SD card through it. Streams logs as text.

    `meta` is JSON {"fqbn", "port", "paths": [...], "flashMb",
    "usbCdcOnBoot"} where `paths[i]` is the SD destination for `files[i]`
    (e.g. "/music/song.mp3", "/shows/song.show") and the optional hardware
    fields carry the same Board-node target facts as an ordinary upload.
    "network" replaces "port" as it does there, for a player with no files.

    The player carries the file-receive protocol itself, so this is one build
    and one flash. It used to be three: a pre-flight compile, a whole separate
    provisioner sketch flashed purely to write the card, then the player over
    the top. `provisioner` is accepted and ignored so an older frontend keeps
    working; nothing is flashed from it.
    """
    engine = toolchain._active_engine()
    if engine == "fbuild" and not toolchain._FBUILD_BIN:
        return JSONResponse({"ok": False, "error": "fbuild not found"}, status_code=400)
    if engine == "arduino-cli" and not toolchain._ARDUINO_CLI:
        return JSONResponse({"ok": False, "error": "arduino-cli not found"}, status_code=400)
    try:
        info = json.loads(meta)
        if not isinstance(info, dict):
            raise ValueError("expected a JSON object")
    except ValueError as exc:
        return JSONResponse({"ok": False, "error": f"meta is not valid JSON: {exc}"}, status_code=400)
    fqbn = (info.get("fqbn") or toolchain._DEFAULT_FQBN).strip()
    engine = toolchain._engine_for_board(fqbn, player)
    port = (info.get("port") or "").strip()
    try:
        network = _network_target(info, player)
        if network and files:
            raise ValueError("the SD card's files are written over USB: choose the board's USB port")
    except ValueError as exc:
        return JSONResponse({"ok": False, "error": str(exc)}, status_code=400)
    if network:
        port = ""
    flash_mb = toolchain._flash_mb_from(info)
    usb_cdc = toolchain._usb_cdc_from(info)
    if port and streaming._stream_active() and streaming._stream_port == port:
        return JSONResponse({"ok": False, "error": "port is in use by a live stream — stop it first"}, status_code=409)
    # A serial monitor on the same port blocks esptool with a bare
    # PermissionError. The frontend aborts it before every upload, but that
    # abort alone does not guarantee release — Starlette only notices a dropped
    # client when a body write fails, and a quiet board never triggers one — so
    # reclaim the handle explicitly instead of racing disconnect detection.
    if port:
        _release_monitor(port)
    paths = info.get("paths") or []
    # Read every upload into memory now (sync generator can't await later).
    payloads = []
    for i, uf in enumerate(files):
        data = await uf.read()
        payloads.append((paths[i] if i < len(paths) else f"/{uf.filename}", data))

    def _build_flash(label, ino, target_port=None):
        """Compile+flash one sketch through the active engine. `target_port` of
        "" compiles without flashing.

        The player gets its own sketch workspace (named from the label), so its
        build cache and an ordinary sketch's never displace each other — they
        are different programs that happen to be built by the same helper."""
        use_port = port if target_port is None else target_port
        over_network = {"network": network} if network else {}
        if engine == "fbuild":
            return (yield from _compile_upload_fbuild(
                label, ino, fqbn, use_port, flash_mb, usb_cdc, **over_network))
        yield from _engine_switch_lines(fqbn, ino)
        workspace = PLAYER_SKETCH if label == "Player" else label.split()[0].lower()
        return (yield from _compile_upload_in_workspace(
            label, workspace, ino, fqbn, use_port, usb_cdc=usb_cdc,
            flash_mb=flash_mb, **over_network))

    transferring = {"port_held": False}

    def stream():
        if not port and not network:
            yield "[error] a serial port is required to write the SD card\n"
            return
        # Flash the player first, then push the files through it.
        #
        # The player is by far the likeliest build to fail — every collected
        # pattern contributes static render buffers, and a classic ESP32
        # runs out of DRAM well before it runs out of flash. Building it
        # first means a design that could never fit costs one compile to
        # discover, with the board and the card both untouched. The old
        # order learned the same thing only after flashing a provisioner
        # over the user's firmware and pushing a multi-megabyte song across
        # the wire: twelve minutes to find out (observed 2026-08-16).
        #
        # It also means a failed transfer is now cheap to retry — the board
        # is already running the receiver, so nothing needs rebuilding.
        rc, phase = yield from _build_flash("Player", player)
        if rc == toolchain._BUILD_CANCELLED or phase == "busy" or (rc != 0 and phase == "wireless"):
            # Cancel and a wireless failure already said so; busy compiled nothing.
            yield from _upload_result_lines(rc, phase, port)
            return
        if rc != 0:
            # A design too big for the board gets its own explanation from the
            # compile (`_overflow_message`). Any other failure is not about size,
            # so advising fewer patterns would send the user to cut a design
            # that fits.
            yield (f"\n*** Player build failed (exit {rc}) — nothing was flashed "
                   "and the card was not touched. See the errors above. ***\n"
                   if phase in ("compile", "engine", "space", "download") else
                   f"\n*** Player flash failed (exit {rc}) — if it couldn't connect, put "
                   "the board in download mode (hold BOOT, tap RST) and retry ***\n")
            return
        if not payloads:
            # The card-reader path already wrote the files; this call is
            # only here to flash the player.
            yield "\nAll done — the player is flashed.\n"
            return
        if toolchain._build_was_abandoned():
            return  # nobody left to send the card to
        # The transfer owns the port for minutes on a full song, so keep
        # `board list` off it for the whole time — not just during esptool.
        transferring["port_held"] = True
        with _flashing():
            ok = yield from _serial_send(port, payloads)
        transferring["port_held"] = False
        if ok == _TRANSFER_CANCELLED:
            return  # said so already; the transfer did not fail
        if not ok:
            yield ("\n*** SD transfer failed — the player is flashed, so retrying "
                   "sends the files again without another build ***\n")
            return
        yield "\nAll done — songs/shows are on the card and the player is flashed.\n"

    return _BuildStreamingResponse(
        stream(), holds_port=lambda: transferring["port_held"], media_type="text/plain")


router.add_api_route(
    "/api/upload-show", upload_show, methods=["POST"], route_class_override=_SketchFormRoute)
