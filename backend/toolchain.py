"""Build engines: finding arduino-cli and fbuild, preparing fbuild's project
and vendored libraries, and running a build tool as a cancellable phase.

Also owns the engine choice (`/api/engine`) and arduino-cli setup endpoints
(locate, install, cores).
"""
from __future__ import annotations

import atexit
import codecs
import contextlib
import functools
import hashlib
import io
import json
import os
import platform
import re
import shutil
import signal
import stat
import subprocess
import sys
import sysconfig
import tarfile
import threading
import time
import urllib.request
import zipfile
from collections.abc import Callable
from pathlib import Path

from fastapi import APIRouter, Body
from fastapi.responses import JSONResponse, StreamingResponse

import compile_marker
from subprocess_flags import NO_CONSOLE_WINDOW, new_process_group

router = APIRouter()

# ── arduino-cli resolution ────────────────────────────────────────────────────
# Resolve the CLI (saved path > env override > PATH > the IDE's bundled binary >
# our own installed copy) and its config file, so it sees the ESP32 core + FastLED
# library. The resolved path is persisted so a user-located/installed CLI sticks
# across restarts.
_DEFAULT_FQBN = "esp32:esp32:esp32s3"
_ARDUINO_CFG = Path(os.environ.get("LOCALAPPDATA", "")) / "Arduino15" / "arduino-cli.yaml"
SKETCH = "fastled_pattern"

_HELPER_DIR = Path(__file__).parent
# A frozen desktop bundle is normally installed in a read-only/application
# directory, so all mutable helper state can be redirected to a per-user data
# root. Source checkouts keep the helper's machine state beside it when the env
# var is absent.
_DATA_DIR = Path(os.environ.get("FLS_DATA_DIR") or _HELPER_DIR)
# Build trees (the fbuild project, vendored libraries, sketch workspaces) nest
# deep enough that a long data root crosses Windows' 260-character path limit.
# The desktop launcher points this at a short folder (user_data.py
# `default_build_dir`); otherwise builds stay in the data root.
_BUILD_DIR = Path(os.environ.get("FLS_BUILD_DIR") or _DATA_DIR)
_CONFIG_PATH = _DATA_DIR / ".helper-config.json"
_BIN_DIR = _DATA_DIR / "bin"  # where a self-installed arduino-cli lands
_COMPILE_MARKER_DIR = _DATA_DIR / ".interrupted-compiles"  # see compile_marker.py

# Board-manager URLs for the third-party cores we can install, so `core install`
# works against a fresh CLI that has never seen them.
_CORE_URLS = {
    "esp32:esp32": "https://raw.githubusercontent.com/espressif/arduino-esp32/gh-pages/package_esp32_index.json",
    "rp2040:rp2040": "https://github.com/earlephilhower/arduino-pico/releases/download/global/package_rp2040_index.json",
    "teensy:avr": "https://www.pjrc.com/teensy/package_teensy_index.json",
    "esp8266:esp8266": "https://arduino.esp8266.com/stable/package_esp8266com_index.json",
    "adafruit:samd": "https://adafruit.github.io/arduino-board-index/package_adafruit_index.json",
    "adafruit:nrf52": "https://adafruit.github.io/arduino-board-index/package_adafruit_index.json",
    "STMicroelectronics:stm32": "https://github.com/stm32duino/BoardManagerFiles/raw/main/package_stmicroelectronics_index.json",
    "Seeeduino:nrf52": "https://files.seeedstudio.com/arduino/package_seeeduino_boards_index.json",
    "SparkFun:avr": "https://raw.githubusercontent.com/sparkfun/Arduino_Boards/main/IDE_Board_Manager/package_sparkfun_index.json",
}

# Cores whose boards compile against another core's sources: SparkFun's AVR
# boards set `build.core=arduino:arduino`. Arduino CLI does not install it.
_CORE_NEEDS = {"SparkFun:avr": "arduino:avr"}


# Cores the helper installs at one release rather than the index's latest, so
# Arduino CLI and fbuild (`_FBUILD_ESP32_PLATFORM`) build the same core and a
# new major release (arduino-esp32 4.0) cannot arrive unannounced. Install,
# the update check and upgrade all treat the pin as the latest version.
_PINNED_CORES = {"esp32:esp32": "3.3.12"}


def _core_spec(core: str) -> str:
    """`core` as `core install` should name it: pinned cores carry their release."""
    return f"{core}@{_PINNED_CORES[core]}" if core in _PINNED_CORES else core


def _core_version_fields(entry: dict) -> tuple[str, str, str]:
    """Return (id, installed, latest) from one `core list --format json` entry.
    Handles both the older (`ID`/`Installed`/`Latest`) and current
    (`id`/`installed_version`/`latest_version`) arduino-cli JSON key casing."""
    cid = entry.get("id") or entry.get("ID") or ""
    installed = entry.get("installed_version") or entry.get("Installed") or ""
    latest = _PINNED_CORES.get(cid) or entry.get("latest_version") or entry.get("Latest") or ""
    return cid, installed, latest


def _version_key(version: str) -> tuple[int, ...]:
    return tuple(int(part) for part in re.findall(r"\d+", version))


def _is_outdated(installed: str, latest: str) -> bool:
    """True when `installed` is older than `latest`. A core the Arduino IDE
    moved past the pin is newer, not outdated: offering the pin as an update
    would downgrade the user's own install."""
    return bool(installed and latest) and _version_key(installed) < _version_key(latest)


def _load_config() -> dict:
    try:
        return json.loads(_CONFIG_PATH.read_text())
    except Exception:
        return {}


def _save_config(cfg: dict) -> None:
    try:
        _CONFIG_PATH.parent.mkdir(parents=True, exist_ok=True)
        _CONFIG_PATH.write_text(json.dumps(cfg, indent=2))
    except Exception:
        pass


def _find_arduino_cli() -> str | None:
    saved = _load_config().get("arduinoCli")
    if saved and Path(saved).exists():
        return saved
    env = os.environ.get("ARDUINO_CLI")
    if env and Path(env).exists():
        return env
    onpath = shutil.which("arduino-cli")
    if onpath:
        return onpath
    bundled = (
        Path(os.environ.get("PROGRAMFILES", r"C:\Program Files"))
        / "Arduino IDE" / "resources" / "app" / "lib" / "backend" / "resources" / "arduino-cli.exe"
    )
    if bundled.exists():
        return str(bundled)
    local = _BIN_DIR / ("arduino-cli.exe" if os.name == "nt" else "arduino-cli")
    return str(local) if local.exists() else None


# Mutable module state: locating/installing the CLI at runtime updates these.
_ARDUINO_CLI: str | None = None
_ARDUINO_BASE: list[str] = []


def _refresh_cli() -> None:
    """Recompute the resolved CLI path + base args (run at import and after the
    CLI is located or installed)."""
    global _ARDUINO_CLI, _ARDUINO_BASE
    _ARDUINO_CLI = _find_arduino_cli()
    # Pass the IDE's config explicitly (when present) so we use the same core/lib install.
    _ARDUINO_BASE = (
        [_ARDUINO_CLI] + (["--config-file", str(_ARDUINO_CFG)] if _ARDUINO_CFG.exists() else [])
        if _ARDUINO_CLI
        else []
    )


_refresh_cli()

# The app's own Arduino sketchbook. Libraries the arduino-cli engine installs
# (the pinned FastLED, LVGL, IRremote, ...) go here, not into the Arduino IDE's
# sketchbook, so the IDE's own sketches keep the library versions the user
# chose. Cores still come from the IDE's shared data folder above: they are
# gigabytes, safe to share, and a pinned core is never downgraded. arduino-cli
# reads ARDUINO_DIRECTORIES_USER over its config file; a value the user set
# themselves is left alone. Decided 2026-12-08 (review item L8).
_ARDUINO_SKETCHBOOK = _BUILD_DIR / ".arduino-sketchbook"
os.environ.setdefault("ARDUINO_DIRECTORIES_USER", str(_ARDUINO_SKETCHBOOK))


# ── fbuild resolution ─────────────────────────────────────────────────────────
# fbuild (https://github.com/FastLED/fbuild, `pip install fbuild`) is FastLED's
# own PlatformIO-compatible build tool. It removes most of arduino-cli's
# lifecycle management (per-board core install, FastLED lib install) — a board
# just needs one `[env:X]` section in `platformio.ini` and fbuild downloads its
# own toolchain/framework on first use. It is the default engine whenever it is
# installed (see `_active_engine`); arduino-cli stays available as an explicit
# choice and is the fallback when fbuild is missing.
_FBUILD_BIN: str | None = None
_ESPTOOL_BIN: str | None = None


def _find_fbuild() -> str | None:
    saved = _load_config().get("fbuild")
    if saved and Path(saved).exists():
        return saved
    env = os.environ.get("FBUILD_BIN")
    if env and Path(env).exists():
        return env
    # The fbuild installed with this helper's Python is the pinned one. One on
    # PATH can be any version (another Python's, an older install), and the
    # workarounds here are written against the pin.
    return _find_interpreter_tool("fbuild") or shutil.which("fbuild")


def _refresh_fbuild() -> None:
    global _FBUILD_BIN, _ESPTOOL_BIN
    _FBUILD_BIN = _find_fbuild()
    _ESPTOOL_BIN = _find_interpreter_esptool()


def _find_interpreter_esptool() -> str | None:
    """Resolve the esptool installed with this helper's Python runtime.

    fbuild 2.5.21 still spawns ``esptool`` by bare name. It forwards the
    requesting client's PATH to its long-lived daemon (FastLED/fbuild#1234),
    so putting this exact directory first binds that spawn to the esptool from
    our pinned requirements instead of whichever unrelated copy happens to be
    on the machine-wide PATH. Frozen desktop builds carry the executable in
    their sibling ``tools`` directory rather than a Python scripts directory.

    A frozen Windows build hands fbuild a copy outside the install folder (see
    `_stage_outside_install`).
    """
    found = _find_interpreter_tool("esptool")
    if found and getattr(sys, "frozen", False) and os.name == "nt":
        return _stage_outside_install(Path(found))
    return found


def _stage_outside_install(tool: Path) -> str:
    """Copy a bundled tool into the build root and return the copy's path.

    Started from the packaged (MSIX) app, fbuild 2.5.55's daemon is refused
    ("Access is denied") when it launches the esptool in the app's `tools`
    folder, so every ESP32 build stopped at `elf2image`. The same file runs
    from the user's profile, and from the install folder whenever fbuild is
    not started by the app (2026-11-26, docs/release/clean-machine-smoke-test.md#long-paths-off).

    The copy is refreshed when its size or modification time differs from the
    bundled tool, so an app update replaces it. On any failure the bundled
    path is returned, which is what every build used before.
    """
    target = _BUILD_DIR / "tools" / tool.name
    try:
        source = tool.stat()
        try:
            copy = target.stat()
            current = copy.st_size == source.st_size and int(copy.st_mtime) == int(source.st_mtime)
        except OSError:
            current = False
        if not current:
            target.parent.mkdir(parents=True, exist_ok=True)
            partial = target.with_name(target.name + ".partial")
            shutil.copy2(tool, partial)
            os.replace(partial, target)
        return str(target)
    except OSError:
        return str(tool)


def _find_interpreter_tool(name: str) -> str | None:
    """A console script installed with this helper's Python runtime, or the
    copy a frozen desktop build carries in its sibling ``tools`` directory."""
    executable = f"{name}.exe" if os.name == "nt" else name
    candidates = []
    if getattr(sys, "frozen", False):
        candidates.append(Path(sys.executable).resolve().parent / "tools" / executable)
    try:
        scripts = sysconfig.get_path("scripts")
    except (AttributeError, KeyError, TypeError):
        scripts = None
    if scripts:
        candidates.append(Path(scripts) / executable)
    # A venv on POSIX and some Windows Python layouts put console scripts
    # directly beside the interpreter.
    candidates.append(Path(sys.executable).resolve().parent / executable)
    for candidate in candidates:
        if candidate.is_file():
            return str(candidate)
    return None


_refresh_fbuild()


def _active_engine() -> str:
    """Which build engine to use. A saved `engine` preference wins if that
    engine is actually available; otherwise prefer fbuild. arduino-cli is the
    automatic fallback when fbuild is not installed, and the answer when
    neither is, so the UI can offer to set arduino-cli up."""
    saved = _load_config().get("engine")
    if saved == "fbuild" and _FBUILD_BIN:
        return "fbuild"
    if saved == "arduino-cli" and _ARDUINO_CLI:
        return "arduino-cli"
    return "fbuild" if _FBUILD_BIN else "arduino-cli"


def _engine_for_board(fqbn: str, ino: str = "") -> str:
    """The engine that builds `ino` for this board: `_active_engine`,
    unless that is fbuild and fbuild cannot build it.

    The app offers boards the fbuild scaffold does not declare (`_PIO_BOARDS`).
    With fbuild the default engine they would all stop on "no fbuild board
    mapping", so they build with arduino-cli where it is installed. The
    Bluetooth Music Player is the one sketch fbuild cannot build on any board:
    its libraries are vendored for arduino-cli only."""
    return "arduino-cli" if _engine_switch_note(fqbn, ino) else _active_engine()


def _engine_switch_note(fqbn: str, ino: str = "") -> str:
    """The log line for a build `_engine_for_board` moves from fbuild to
    arduino-cli, or "" when it moves nothing. One place decides both, so the
    log never names a reason the choice did not use."""
    if _active_engine() != "fbuild" or not _ARDUINO_CLI:
        return ""
    if _BLUETOOTH_A2DP_INCLUDE in ino:
        return "  [engine] the Bluetooth Music Player builds with arduino-cli only: building with arduino-cli.\n"
    if ":".join(fqbn.split(":")[:3]) not in _PIO_BOARDS:
        return f"  [engine] fbuild has no environment for {fqbn}: building with arduino-cli.\n"
    return ""


# ── fbuild project scaffold ───────────────────────────────────────────────────
# fbuild runs a persistent background daemon bound to whichever project
# directory first started it, so (unlike arduino-cli) each compile can't use a
# fresh temp directory — everything shares this one stable project. Only
# `src/main.ino` is rewritten per request; the `[env:*]` sections (one per
# `BOARDS` entry, plus PSRAM variants) are static.
_FBUILD_PROJECT_DIR = _BUILD_DIR / ".fbuild-project"
_FBUILD_SRC_DIR = _FBUILD_PROJECT_DIR / "src"
_FBUILD_INI_PATH = _FBUILD_PROJECT_DIR / "platformio.ini"
_FBUILD_LIB_DIR = _FBUILD_PROJECT_DIR / "lib" / "FastLED"
# Both engines build against this exact FastLED release. Codegen, the preview's
# integer ports and the driver tables are read from it, so neither engine may
# float to the registry's latest or to `main`.
_FASTLED_VERSION = "3.10.10"
# Compiler flags every build passes to the sketch and FastLED's own translation
# units. FastLED enables FL_DBG whenever RELEASE is
# undefined, so without this its audio detectors print debug lines to serial
# between the sketch's own output.
_FASTLED_BUILD_FLAGS = "-DFASTLED_DISABLE_DBG=1"
# The music-sync Player sketch (playerSketchGenerator.ts) additionally needs
# ESP32-audioI2S. Vendored the same way as FastLED, but lazily — only the
# Player build path needs it, so it's not fetched for every ordinary compile.
_FBUILD_AUDIO_LIB_DIR = _FBUILD_PROJECT_DIR / "lib" / "ESP32-audioI2S"
# Arduino uses its own immutable cache, so fbuild's optional-library staging
# cannot hide Audio.h underneath an Arduino compile. Never replace user libs.
_ARDUINO_AUDIO_LIB_DIR = _BUILD_DIR / ".arduino-libraries" / "ESP32-audioI2S"
_PLAYER_AUDIO_VERSION = "3.0.12"
_arduino_audio_lock = threading.Lock()
# A Music Player whose source is Bluetooth is an A2DP speaker instead
# (bluetoothSinkCpp.ts). ESP32-A2DP receives the phone's stream and writes it
# through arduino-audio-tools' I2S output, the only output it has on IDF 5.
# Both pinned for the same reason as ESP32-audioI2S, and fetched only when a
# sketch includes the sink. Arduino CLI only: fbuild compiles every directory
# under its project lib/, so a cached copy would reach every other board.
_BLUETOOTH_A2DP_INCLUDE = '#include "BluetoothA2DPSink.h"'
_BLUETOOTH_A2DP_VERSION = "v1.8.9"
_BLUETOOTH_AUDIO_TOOLS_VERSION = "v1.2.6"
_ARDUINO_A2DP_LIB_DIR = _BUILD_DIR / ".arduino-libraries" / "ESP32-A2DP"
_ARDUINO_AUDIO_TOOLS_LIB_DIR = _BUILD_DIR / ".arduino-libraries" / "arduino-audio-tools"
_arduino_bluetooth_lock = threading.Lock()
# HUB75 scan-panel output (docs/design/hub75-output.md) — FastLED
# has no native HUB75 driver, so a HUB75 MatrixOutput route needs this DMA
# library instead. Vendored the same lazy way as ESP32-audioI2S above.
_FBUILD_HUB75_LIB_DIR = _FBUILD_PROJECT_DIR / "lib" / "ESP32-HUB75-MatrixPanel-DMA"
_HUB75_VERSION = "3.0.14"
_HUB75_HEADER = "ESP32-HUB75-MatrixPanel-I2S-DMA.h"
_HUB75_INCLUDE = f"#include <{_HUB75_HEADER}>"
# The name Arduino's Library Manager lists the same library under.
_HUB75_ARDUINO_NAME = "ESP32 HUB75 LED MATRIX PANEL DMA Display"
# The library's own switch for building without Adafruit GFX, which no
# generated sketch calls. fbuild sets it for every ESP32 environment.
_HUB75_BUILD_FLAG = "-DNO_GFX=1"
# SAMD51 INMP441 capture uses Adafruit's receive-capable ZeroI2S driver and
# its ZeroDMA dependency. Both are fetched only when a generated sketch names
# ZeroI2S, just like the other optional hardware libraries below.
_ZERO_I2S_INCLUDE = "#include <Adafruit_ZeroI2S.h>"
_ZERO_I2S_VERSION = "1.2.4"
_ZERO_DMA_VERSION = "1.1.4"
# The Arduino Library Manager names of the pair, for arduino-cli.
_ZERO_I2S_LIBRARIES = (
    ("Adafruit Zero I2S Library", _ZERO_I2S_VERSION),
    ("Adafruit Zero DMA Library", _ZERO_DMA_VERSION),
)
_FBUILD_ZERO_I2S_LIB_DIR = _FBUILD_PROJECT_DIR / "lib" / "Adafruit_ZeroI2S"
_FBUILD_ZERO_DMA_LIB_DIR = _FBUILD_PROJECT_DIR / "lib" / "Adafruit_ZeroDMA"
_FBUILD_LVGL_LIB_DIR = _FBUILD_PROJECT_DIR / "lib" / "lvgl"
# IR receive (D-05a). Pinned, and fetched only when a sketch includes it, so a
# graph with no receiver does not compile or link the decoder.
_FBUILD_IRREMOTE_LIB_DIR = _FBUILD_PROJECT_DIR / "lib" / "IRremote"
_IRREMOTE_VERSION = "4.7.1"
_IRREMOTE_INCLUDE = "#include <IRremote.hpp>"
# Pololu VL53L0X driver for the laser distance sensor. Its start-up and calibration
# sequence is the library's, so the exact release the codegen was written against is pinned.
_FBUILD_VL53L0X_LIB_DIR = _FBUILD_PROJECT_DIR / "lib" / "VL53L0X"
_VL53L0X_VERSION = "1.3.1"
_VL53L0X_INCLUDE = "#include <VL53L0X.h>"
# Pololu VL53L1X driver, pinned for the same reason as the VL53L0X.
_FBUILD_VL53L1X_LIB_DIR = _FBUILD_PROJECT_DIR / "lib" / "VL53L1X"
_VL53L1X_VERSION = "1.3.1"
_VL53L1X_INCLUDE = "#include <VL53L1X.h>"
# Pololu VL53L4CD driver, pinned for the same reason. Its sources are under src/.
_FBUILD_VL53L4CD_LIB_DIR = _FBUILD_PROJECT_DIR / "lib" / "VL53L4CD"
_VL53L4CD_VERSION = "1.0.0"
_VL53L4CD_INCLUDE = "#include <VL53L4CD.h>"
_FBUILD_LV_CONF_PATH = _FBUILD_LVGL_LIB_DIR.parent / "lv_conf.h"

# The custom Display emitter targets this API exactly. Do not float to a branch:
# LVGL minor releases can change both the public API and the configuration
# surface, and a cached checkout must not make two identical sketches compile
# against different runtimes.
_LVGL_VERSION = "9.5.0"
_LVGL_INCLUDE_MARKER = "#include <lvgl.h>"

# One deliberately small configuration shared by both build engines. LVGL's
# defaults enable almost its entire widget catalogue; Studio emits only the
# eight widgets below. Font switches are specialized per sketch from the
# FLS-LVGL-FONTS marker, so a 14 px screen does not pull every authored size
# into flash. Keeping the header here lets the
# helper write it beside either a reusable Arduino sketch or the fbuild-local
# LVGL checkout without depending on a source-tree data file in desktop builds.
_LV_CONF_TEXT = """\
#ifndef LV_CONF_H
#define LV_CONF_H

#define LV_COLOR_DEPTH 16
#define LV_USE_STDLIB_MALLOC LV_STDLIB_BUILTIN
#define LV_MEM_SIZE (64 * 1024U)
#define LV_MEM_POOL_EXPAND_SIZE 0
/* ESP32: lv_init() takes the pool from internal heap, not a static array.
 * Classic ESP32 caps all static data at about 122 KiB, and a 64 KiB array
 * there left an SD player with a custom screen unable to link. The pool stays
 * in internal RAM, so free heap after lv_init() is unchanged. Generated
 * sketches read FLS_LVGL_POOL_FROM_HEAP and check for a free block first. */
#if defined(ESP32)
#define FLS_LVGL_POOL_FROM_HEAP 1
#define LV_MEM_POOL_INCLUDE <esp_heap_caps.h>
#define LV_MEM_POOL_ALLOC(size) heap_caps_malloc((size), MALLOC_CAP_INTERNAL | MALLOC_CAP_8BIT)
/* A full pool or a failed check halts the board; say why on the serial
 * console instead of stopping without a word. */
#define LV_ASSERT_HANDLER_INCLUDE <esp_rom_sys.h>
#define LV_ASSERT_HANDLER { esp_rom_printf("Custom screen: LVGL stopped: its %u-byte pool is full or a check failed.\\n", (unsigned)LV_MEM_SIZE); for (;;) {} }
#endif
#define LV_USE_OS LV_OS_NONE
#define LV_USE_LOG 0
#define LV_USE_ASSERT_NULL 1
#define LV_USE_ASSERT_MALLOC 1
#define LV_USE_FLOAT 0
#define LV_USE_MATRIX 0

#define LV_FONT_MONTSERRAT_8 0
#define LV_FONT_MONTSERRAT_10 0
#define LV_FONT_MONTSERRAT_12 0
#define LV_FONT_MONTSERRAT_14 1
#define LV_FONT_MONTSERRAT_16 0
#define LV_FONT_MONTSERRAT_18 0
#define LV_FONT_MONTSERRAT_20 0
#define LV_FONT_MONTSERRAT_22 0
#define LV_FONT_MONTSERRAT_24 0
#define LV_FONT_MONTSERRAT_26 0
#define LV_FONT_MONTSERRAT_28 0
#define LV_FONT_MONTSERRAT_30 0
#define LV_FONT_MONTSERRAT_32 0
#define LV_FONT_MONTSERRAT_34 0
#define LV_FONT_MONTSERRAT_36 0
#define LV_FONT_MONTSERRAT_38 0
#define LV_FONT_MONTSERRAT_40 0
#define LV_FONT_MONTSERRAT_42 0
#define LV_FONT_MONTSERRAT_44 0
#define LV_FONT_MONTSERRAT_46 0
#define LV_FONT_MONTSERRAT_48 0
#define LV_FONT_DEFAULT &lv_font_montserrat_14

#define LV_USE_ANIMIMG 0
#define LV_USE_ARC 1
#define LV_USE_ARCLABEL 0
#define LV_USE_BAR 1
#define LV_USE_BUTTON 1
#define LV_USE_BUTTONMATRIX 0
#define LV_USE_CALENDAR 0
#define LV_USE_CANVAS 0
#define LV_USE_CHART 0
#define LV_USE_CHECKBOX 0
#define LV_USE_DROPDOWN 0
#define LV_USE_IMAGE 1
#define LV_USE_IMAGEBUTTON 0
#define LV_USE_KEYBOARD 0
#define LV_USE_LABEL 1
#define LV_USE_LED 1
#define LV_USE_LINE 0
#define LV_USE_LIST 0
#define LV_USE_LOTTIE 0
#define LV_USE_MENU 0
#define LV_USE_MSGBOX 0
#define LV_USE_ROLLER 0
#define LV_USE_SCALE 0
#define LV_USE_SLIDER 1
#define LV_USE_SPAN 0
#define LV_USE_SPINBOX 0
#define LV_USE_SPINNER 0
#define LV_USE_SWITCH 1
#define LV_USE_TABLE 0
#define LV_USE_TABVIEW 0
#define LV_USE_TEXTAREA 0
#define LV_USE_TILEVIEW 0
#define LV_USE_WIN 0

#define LV_USE_THEME_DEFAULT 0
#define LV_USE_THEME_SIMPLE 0
#define LV_USE_THEME_MONO 0
#define LV_USE_FLEX 0
#define LV_USE_GRID 0
#define LV_USE_OBSERVER 0
#define LV_BUILD_EXAMPLES 0
#define LV_BUILD_DEMOS 0

#endif
"""

_LVGL_FONT_SIZES = tuple(range(8, 50, 2))
_LVGL_FONT_MARKER_RE = re.compile(r"^// FLS-LVGL-FONTS:([0-9,]+)$", re.MULTILINE)
# Widgets a screen design uses beyond the always-on set, named by the
# generated `// FLS-LVGL-WIDGETS:` marker. Each name switches on the LVGL
# modules it needs, so a design without a text field or a chart compiles
# none of them. Unknown names are ignored.
_LVGL_WIDGET_MODULES: dict[str, tuple[str, ...]] = {
    "keyboard": ("KEYBOARD", "BUTTONMATRIX", "TEXTAREA"),
    "chart": ("CHART",),
}
_LVGL_WIDGET_MARKER_RE = re.compile(r"^// FLS-LVGL-WIDGETS:([a-z,]+)$", re.MULTILINE)


def _lv_conf_for_sketch(ino: str) -> str:
    """Enable only the pinned LVGL bitmap fonts named by generated source."""
    requested = {
        int(size)
        for marker in _LVGL_FONT_MARKER_RE.findall(ino)
        for size in marker.split(",")
        if size.isdigit() and int(size) in _LVGL_FONT_SIZES
    }
    if not requested:
        requested = {14}
    config = _LV_CONF_TEXT
    for size in _LVGL_FONT_SIZES:
        config = config.replace(
            f"#define LV_FONT_MONTSERRAT_{size} {1 if size == 14 else 0}",
            f"#define LV_FONT_MONTSERRAT_{size} {1 if size in requested else 0}",
        )
    config = config.replace(
        "#define LV_FONT_DEFAULT &lv_font_montserrat_14",
        f"#define LV_FONT_DEFAULT &lv_font_montserrat_{min(requested)}",
    )
    modules = {
        module
        for marker in _LVGL_WIDGET_MARKER_RE.findall(ino)
        for name in marker.split(",")
        for module in _LVGL_WIDGET_MODULES.get(name, ())
    }
    for module in sorted(modules):
        config = config.replace(f"#define LV_USE_{module} 0", f"#define LV_USE_{module} 1")
    return config


def _remove_build_cache_tree(path: Path) -> None:
    """Remove an exact vendored cache directory, including read-only git packs."""
    def make_writable_and_retry(func, name, _error):
        os.chmod(name, stat.S_IWRITE)
        func(name)

    shutil.rmtree(path, onerror=make_writable_and_retry)


# arduino-cli FQBN -> PlatformIO platform/board, mirroring `BOARDS` in
# `src/state/upload/uploadStore.ts`. `psram_memory_type` maps this repo's PSRAM option
# id (`opi`/`qspi`, from `PsramOption.id`) to the PlatformIO board_build/upload
# overrides a real PSRAM module needs. The stock `board` ids below (e.g.
# `esp32-s3-devkitc-1`) are themselves the *no-PSRAM* variant's manifest — its
# `board_upload.flash_size`/`board_build.partitions` default to that module's
# 8MB/no-PSRAM layout, so `board_build.arduino.memory_type` alone (the
# previous, hardware-tested-false approach) silently kept building against an
# 8MB, no-PSRAM profile even once "opi" was selected. `flash_size`/`partitions`
# here override those to match the flash size the PSRAM option's label
# actually implies (see `PsramOption.label` in `uploadStore.ts`, e.g. "OPI
# (R8 modules, e.g. N16R8)" -> 16MB flash). Hardware-tested (2026-07-15) on a
# real ESP32-S3 N16R8 module against fbuild/PlatformIO's espressif32 platform:
# this flash_size/partitions fix is confirmed correct (the board now reports
# ESP.getFlashChipSize() == 16MB instead of silently building against 8MB).
#
# Flash and PSRAM bus modes are independent. The N16R8 bench module needs DIO
# flash plus octal PSRAM, which Arduino-ESP32 names `dio_opi`. The earlier
# `qio_opi` profile forced both the bootloader and app image headers to QIO. A
# real full upload then reset-looped before the second-stage bootloader could
# start (`TG0WDT_SYS_RST`/`RTCWDT_RTC_RST`, `mode:QIO`, `ets_loader.c 78`) on
# both the UART bridge and native USB paths (2026-08-24).
#
# Before QIO was forced, the image header stayed DIO but the SDK libraries were
# still selected from `qio_opi`; that inconsistent pairing booted but reported
# "wrong PSRAM line mode" and `psramFound()` false. `dio_opi` makes all three
# facts agree: DIO boot image, DIO-flash SDK libraries, and OPI PSRAM libraries.
# An upload writes bootloader.bin too, so the mode must be correct here rather
# than relying on whatever bootloader happened to be on the board already.
#
# The module facts that note asked for, read off the die with
# `esptool --chip esp32s3 flash_id` (2026-08-21):
#
#     Features:  Wi-Fi, BT 5 (LE), Dual Core + LP Core, 240MHz,
#                Embedded PSRAM 8MB (AP_3v3)
#     Detected flash size:          16MB
#     Flash type set in eFuse:      quad (4 data lines)
#     Chip: ESP32-S3 (QFN56) rev v0.2, 40MHz crystal, USB-Serial/JTAG
#
# So the PSRAM is real and octal and the flash is 16MB. The eFuse's `quad`
# report describes the flash bus width/capability; it did not prove that this
# board boots in QIO mode. The UART boot trace above is the authority for the
# actual image mode this physical board accepts.
#
# Note also what these numbers say about the *non*-PSRAM env below: it carries
# no `flash_size` override, so it builds against the stock board id's 8MB
# manifest on a chip with 16MB. That is the same silent mismatch the paragraph
# above describes fixing for the PSRAM options, still present for the default
# one — and it means the capacity meter measures against half this board's real
# ceiling. Fixing it properly means taking the size from the selected physical
# board profile (which names the exact module) rather than from the generic
# FQBN, since an N8 module must not be told it has 16MB.
#
# A bare `platform = espressif32` makes fbuild fetch pioarduino's moving
# `stable` release, so two machines built different cores: 3.3.9 on one fetched
# in June, 3.3.12 on a fresh CI runner (2026-10-27), with different image sizes
# and different image sizes. fbuild takes a release zip URL instead (registry
# pins like espressif32@6.5.0 fall back to `stable`). 55.03.312-1 is Arduino
# core 3.3.12 on ESP-IDF 5.5.5, the release `_PINNED_CORES` gives Arduino CLI;
# the -1 respin only patches pioarduino's verbose-compile script.
_FBUILD_ESP32_PLATFORM = (
    "https://github.com/pioarduino/platform-espressif32/releases/download/55.03.312-1/platform-espressif32.zip"
)

_PIO_BOARDS: dict[str, dict] = {
    "esp32:esp32:esp32s3": {
        "platform": "espressif32", "board": "esp32-s3-devkitc-1",
        # Two sockets: a UART bridge and the chip's own USB-Serial/JTAG. Which
        # one `Serial` reaches is a build-time decision, so both envs exist and
        # the caller says which cable is in. See `_usb_cdc_from`.
        "usb_cdc": True,
        # The stock `esp32-s3-devkitc-1` id is the N8 manifest — 8MB, no PSRAM.
        # N16 modules are common (the bench's own is an N16R8, confirmed by
        # esptool: 16MB flash, 8MB octal PSRAM), and with no variant here they
        # built and measured against 8MB. `huge_app.csv` keeps the same ~3MB app
        # slot; what changes is that the other 8MB stops being invisible.
        "flash_variants": {
            16: {
                "flash_size": "16MB", "partitions": "huge_app.csv",
                "arduino_options": {
                    "FlashSize": "16M", "PartitionScheme": "app3M_fat9M_16MB",
                },
            },
        },
        "psram_memory_type": {
            # Hardware trace (2026-08-24): QIO reset-loops in the ROM loader;
            # DIO is the flash mode, independently of the octal PSRAM bus.
            "opi":  {"memory_type": "dio_opi",  "flash_size": "16MB", "partitions": "default_16MB.csv",
                     "flash_mode": "dio", "f_flash": "80000000L",
                     "arduino_options": {
                         "FlashSize": "16M", "PartitionScheme": "app3M_fat9M_16MB",
                     }},
            "qspi": {"memory_type": "qio_qspi", "flash_size": "8MB",  "partitions": "default_8MB.csv",
                     "flash_mode": "qio", "f_flash": "80000000L",
                     "arduino_options": {
                         "FlashSize": "8M", "PartitionScheme": "default_8MB",
                     }},
        },
    },
    "esp32:esp32:esp32": {
        "platform": "espressif32", "board": "esp32dev",
        "psram_memory_type": {
            "qspi": {"memory_type": "qio_qspi", "flash_size": "4MB", "partitions": "default.csv"},
        },
    },
    # 30-pin DOIT DevKit v1 (ESP32-WROOM-32D, silk "ESP-32D"). Same classic
    # ESP32 silicon as `esp32dev` above, but PlatformIO ships a dedicated board
    # definition for it, so use that rather than aliasing to the generic one.
    # No PSRAM: WROOM-32D modules carry none. The Arduino core's own entry has no
    # partition menu, so arduino-cli refused every build for it; the generic
    # classic ESP32 is the same module and has one.
    "esp32:esp32:esp32doit-devkit-v1": {
        "platform": "espressif32", "board": "esp32doit-devkit-v1", "arduino_board": "esp32:esp32:esp32",
    },
    # Wireless-Tag WT32-ETH01: classic ESP32 with a LAN8720A on its EMAC.
    # The core's board definition and PlatformIO's both carry the 4 MB flash.
    "esp32:esp32:wt32-eth01": {"platform": "espressif32", "board": "wt32-eth01"},
    "arduino:avr:uno": {"platform": "atmelavr", "board": "uno"},
    "arduino:avr:nano": {"platform": "atmelavr", "board": "nanoatmega328new"},
    "arduino:avr:leonardo": {"platform": "atmelavr", "board": "leonardo"},
    "arduino:avr:mega": {"platform": "atmelavr", "board": "megaatmega2560"},
    # Arduino calls the board `nona4809` in its FQBN; PlatformIO/fbuild calls
    # the same Nano Every target `nano_every`.
    "arduino:megaavr:nona4809": {"platform": "atmelmegaavr", "board": "nano_every"},
    "esp32:esp32:esp32s2": {"usb_cdc": True, "platform": "espressif32", "board": "esp32-s2-saola-1"},
    "esp32:esp32:esp32c3": {"usb_cdc": True, "platform": "espressif32", "board": "esp32-c3-devkitm-1"},
    "esp32:esp32:esp32c6": {"platform": "espressif32", "board": "esp32-c6-devkitc-1"},
    # Arduino Nano ESP32. Its core numbers pins D0-D13 and A0-A7 by default;
    # every generated sketch uses GPIO numbers, so select the core's GPIO
    # numbering (and its PlatformIO equivalent). Its partition menu has no
    # huge_app, so keep the board's own 16MB table.
    "esp32:esp32:nano_nora": {
        "platform": "espressif32", "board": "arduino_nano_esp32", "flash_size": "16MB",
        "build_flags": ["-DBOARD_USES_HW_GPIO_NUMBERS"],
        "arduino_options": {"PinNumbers": "byGPIONumber", "PartitionScheme": "default"},
    },
    "esp32:esp32:esp32h2": {"platform": "espressif32", "board": "esp32-h2-devkitm-1"},
    "esp8266:esp8266:nodemcuv2": {"platform": "espressif8266", "board": "nodemcuv2"},
    "esp8266:esp8266:d1_mini": {"platform": "espressif8266", "board": "d1_mini"},
    "teensy:avr:teensy41": {"platform": "teensy", "board": "teensy41"},
    "teensy:avr:teensy40": {"platform": "teensy", "board": "teensy40"},
    "teensy:avr:teensyMM": {"platform": "teensy", "board": "teensymm"},
    "teensy:avr:teensy36": {"platform": "teensy", "board": "teensy36"},
    "teensy:avr:teensy35": {"platform": "teensy", "board": "teensy35"},
    "teensy:avr:teensy31": {"platform": "teensy", "board": "teensy31"},
    "teensy:avr:teensy30": {"platform": "teensy", "board": "teensy30"},
    "teensy:avr:teensyLC": {"platform": "teensy", "board": "teensyLC"},
    # fbuild's `pico` board is the Mbed core; `rpipico` is the Earle Philhower
    # core this FQBN names (runbook, "Code-freeze run on fbuild 2.5.52").
    "rp2040:rp2040:rpipico": {"platform": "raspberrypi", "board": "rpipico"},
    "rp2040:rp2040:rpipico2": {"platform": "raspberrypi", "board": "rpipico2"},
    "rp2040:rp2040:adafruit_kb2040": {"platform": "raspberrypi", "board": "adafruit_kb2040"},
    "arduino:samd:nano_33_iot": {"platform": "atmelsam", "board": "nano_33_iot"},
    # Confirmed against fbuild's board-support reference for a bare SAMD21
    # Arduino Zero, but not yet build-tested here — see the "(experimental)"
    # note on this board in `src/state/upload/uploadStore.ts`.
    "arduino:samd:arduino_zero_native": {"platform": "atmelsam", "board": "zeroUSB"},
    "adafruit:samd:adafruit_feather_m0": {"platform": "atmelsam", "board": "adafruit_feather_m0"},
    "adafruit:samd:adafruit_feather_m0_express": {"platform": "atmelsam", "board": "adafruit_feather_m0_express"},
    "adafruit:samd:adafruit_qtpy_m0": {"platform": "atmelsam", "board": "adafruit_qtpy_m0"},
    "adafruit:samd:adafruit_feather_m4": {"platform": "atmelsam", "board": "adafruit_feather_m4"},
    "adafruit:samd:adafruit_grandcentral_m4": {"platform": "atmelsam", "board": "adafruit_grandcentral_m4"},
    "adafruit:samd:adafruit_matrixportal_m4": {"platform": "atmelsam", "board": "adafruit_matrixportal_m4"},
    # STM32duino names no board by these ids: arduino-cli picks a series board
    # (GenF1, GenF4, Nucleo_144) and the chip by its `pnum` menu value.
    # `_arduino_fqbn` swaps them in; the app and fbuild keep the short ids.
    "STMicroelectronics:stm32:bluepill_f103c8": {
        "platform": "ststm32", "board": "bluepill_f103c8",
        "arduino_board": "STMicroelectronics:stm32:GenF1", "arduino_options": {"pnum": "BLUEPILL_F103C8"},
    },
    "STMicroelectronics:stm32:blackpill_f411ce": {
        "platform": "ststm32", "board": "blackpill_f411ce",
        "arduino_board": "STMicroelectronics:stm32:GenF4", "arduino_options": {"pnum": "BLACKPILL_F411CE"},
    },
    "STMicroelectronics:stm32:nucleo_f429zi": {
        "platform": "ststm32", "board": "nucleo_f429zi",
        "arduino_board": "STMicroelectronics:stm32:Nucleo_144", "arduino_options": {"pnum": "NUCLEO_F429ZI"},
    },
    "STMicroelectronics:stm32:nucleo_f439zi": {
        "platform": "ststm32", "board": "nucleo_f439zi",
        "arduino_board": "STMicroelectronics:stm32:Nucleo_144", "arduino_options": {"pnum": "NUCLEO_F439ZI"},
    },
    "arduino:renesas_uno:unor4wifi": {"platform": "renesas-ra", "board": "uno_r4_wifi"},
    # Offered boards mapped on 2026-11-12, each to the board id fbuild ships a
    # manifest for. The manifest carries the flash size and USB mode, so none
    # needs a variant here. The UNO R4 Minima stays on arduino-cli: a FastLED
    # sketch still compiles the core's WiFiS3 on 2.5.61 (runbook §18).
    "esp32:esp32:XIAO_ESP32C3": {"platform": "espressif32", "board": "seeed_xiao_esp32c3"},
    "esp32:esp32:XIAO_ESP32C6": {"platform": "espressif32", "board": "seeed_xiao_esp32c6", "arduino_ota_scheme": "default"},
    # The Arduino core gives these two boards no "Huge APP" partition menu entry.
    "esp32:esp32:adafruit_feather_esp32_v2": {
        "platform": "espressif32", "board": "adafruit_feather_esp32_v2", "arduino_huge_app": False,
        "flash_size": "8MB",
    },
    "esp32:esp32:adafruit_feather_esp32s2": {"platform": "espressif32", "board": "adafruit_feather_esp32s2"},
    "esp32:esp32:adafruit_feather_esp32s3": {"platform": "espressif32", "board": "adafruit_feather_esp32s3"},
    "esp32:esp32:adafruit_qtpy_esp32s2": {"platform": "espressif32", "board": "adafruit_qtpy_esp32s2"},
    "esp32:esp32:lolin_c3_mini": {"platform": "espressif32", "board": "lolin_c3_mini", "arduino_ota_scheme": "default"},
    "esp32:esp32:lolin_s2_mini": {"platform": "espressif32", "board": "lolin_s2_mini", "arduino_ota_scheme": "default"},
    "esp32:esp32:lolin_s3": {"platform": "espressif32", "board": "lolin_s3", "arduino_huge_app": False, "flash_size": "16MB"},
    "esp8266:esp8266:d1": {"platform": "espressif8266", "board": "d1"},
    "esp8266:esp8266:huzzah": {"platform": "espressif8266", "board": "huzzah"},
    "rp2040:rp2040:rpipico2w": {"platform": "raspberrypi", "board": "rpipico2w"},
    "arduino:avr:micro": {"platform": "atmelavr", "board": "micro"},
    "adafruit:nrf52:pca10056": {"platform": "nordicnrf52", "board": "nrf52840_dk"},
    "adafruit:nrf52:feather52840": {"platform": "nordicnrf52", "board": "adafruit_feather_nrf52840"},
    # Built on fbuild since 2.5.52 (fbuild#2014).
    "rp2040:rp2040:rpipicow": {"platform": "raspberrypi", "board": "rpipicow"},
    # Built on fbuild since 2.5.58, which links Seeed's core with its own
    # heap wraps (fbuild#2425).
    "Seeeduino:nrf52:xiaonRF52840": {"platform": "nordicnrf52", "board": "xiaoble_adafruit"},
    # SparkFun's core lists the 3.3 V, 8 MHz CPU first, and arduino-cli takes
    # the first menu value when none is given: the 5 V board would be built
    # for half its clock, breaking LED timing and the USB serial.
    "SparkFun:avr:promicro": {
        "platform": "atmelavr", "board": "sparkfun_promicro16",
        "arduino_options": {"cpu": "16MHzatmega32U4"},
    },
}

# arduino-cli's FQBN "menu option" suffix (e.g. `PSRAM=opi`) -> our PSRAM id.
_FQBN_PSRAM_VALUES = {"opi": "opi", "enabled": "qspi"}

# ── Wireless updates ──────────────────────────────────────────────────────────
# A sketch that takes new programs over the network needs a flash layout with
# two program slots. The sketch says so itself, with the port it listens on
# (`WIRELESS_UPDATE_MARKER`, src/codegen/peripherals/wirelessUpdateCpp.ts), so a
# capacity check, an upload and an export all pick the same layout.
_WIRELESS_MARKER = "#define FLS_WIRELESS_UPDATE_PORT "

# The two-slot table for each flash size; a 4 MB module, or one whose size
# nobody recorded, gets the first. An ESP8266 needs none: its core puts the new
# program in whatever flash is free.
_OTA_PARTITIONS = {"4MB": "min_spiffs.csv", "8MB": "default_8MB.csv", "16MB": "default_16MB.csv"}


def _takes_wireless_updates(ino: str) -> bool:
    return _WIRELESS_MARKER in ino


def _wireless_env(env: str | None, ino: str) -> str | None:
    """The fbuild env for this sketch: the board's own, or its two-slot twin."""
    return f"{env}_ota" if env and env.startswith("esp32_") and _takes_wireless_updates(ino) else env


_fbuild_project_ready = False

# fbuild's project scaffold is a single shared directory (see above) — only one
# `main.ino` at a time, so two overlapping builds (e.g. a real Upload racing
# the live capacity meter's compile-only check, or two rapid-fire capacity
# checks while a user is still editing) can interleave a write with a build
# and corrupt each other's output. Observed in practice as a compile that
# reports success but produces no parseable size line, or an unrelated build
# failure that a caller could easily misread as a real capacity overflow.
# Every `_compile_upload_fbuild` run holds this for its whole duration so
# fbuild compiles are always serialized project-wide.
class _FbuildBuildLock:
    """Serialises fbuild runs project-wide, and survives an abandoned holder.

    Not a bare `threading.Lock`, because the holder is a **generator**:
    `_compile_upload_fbuild` acquires on entry and releases in a `finally`, and
    a generator's `finally` only runs on exhaustion, close, or garbage
    collection. A client that stops consuming an upload stream leaves that
    generator suspended at a `yield` *still holding the lock*, with no
    subprocess running and nothing to release it — every later build then waits
    the full timeout and fails, with the helper otherwise perfectly healthy.
    Observed on 2026-08-16 during classic-ESP32 bring-up.

    Reclaim depends on the holder being gone, never on silence alone:

    * **The holder is its build run.** `acquire` records the `_BuildRun` of
      the build taking the lock. While that run is executing (inside a
      `next()`: a compiler running, a library downloading, even a compiler
      that prints nothing for ten minutes) it is alive and is never stolen
      from. Only a run left suspended at a `yield`, with nobody pulling its
      stream, for `_FBUILD_LOCK_STALE_S`, or a run that has already finished,
      counts as abandoned. Reclaiming marks that run cancelled and stops its
      process, so the old holder can never resume into the new one's build.
      Taking the lock from a live build because it went quiet put two builds
      in one project directory, the corruption this lock exists to prevent.
    * **Progress stamping** (`touch()`) remains for a holder with no run (a
      script or test acquiring directly), which falls back to silence.

    `_FBUILD_LOCK_STALE_S` is deliberately longer than the wait timeout, so
    the first waiter that runs out of patience never reclaims.

    Release is token-checked. When a stale lock is reclaimed the original
    holder may still be collected later and call `release()`; without the token
    that stale call would free the *new* holder's lock and reintroduce exactly
    the concurrent-scaffold corruption this exists to prevent.
    """

    def __init__(self):
        self._cond = threading.Condition()
        self._held_by = None
        self._holder: _BuildRun | None = None
        self._progress_at = 0.0
        self._next_token = 1

    def _grant(self, holder):
        token = self._next_token
        self._next_token += 1
        self._held_by = token
        self._holder = holder
        self._progress_at = time.monotonic()
        return token

    def _holder_abandoned(self, stale_after) -> bool:
        holder = self._holder
        now = time.monotonic()
        if holder is None:
            return now - self._progress_at >= stale_after
        if holder.finished:
            return True
        if holder.executing:
            return False
        return now - max(holder.suspended_at, self._progress_at) >= stale_after

    def acquire(self, timeout, stale_after, should_stop=None):
        """Token on success, None if the wait timed out or `should_stop()`
        turned true (a cancelled build stops queueing). Never blocks forever."""
        deadline = time.monotonic() + timeout
        holder = getattr(_build_context, "run", None)
        abandoned = None
        with self._cond:
            while True:
                if should_stop is not None and should_stop():
                    return None
                if self._held_by is None:
                    token = self._grant(holder)
                    break
                if self._holder_abandoned(stale_after):
                    abandoned = self._holder
                    token = self._grant(holder)
                    break
                remaining = deadline - time.monotonic()
                if remaining <= 0:
                    return None
                self._cond.wait(min(remaining, 1.0))
        if abandoned is not None:
            _stop_abandoned_run(abandoned)
        return token

    def holds(self, token) -> bool:
        with self._cond:
            return token is not None and self._held_by == token

    def holder_was_abandoned(self) -> bool:
        """True while the holder is a build whose browser has gone, being run
        to its end (`firmware._BuildStreamingResponse`)."""
        with self._cond:
            holder = self._holder
            return holder is not None and not holder.finished and holder.abandoned

    def abandoned_holder(self) -> _BuildRun | None:
        """The holder, when `holder_was_abandoned`."""
        with self._cond:
            return self._holder if self.holder_was_abandoned() else None

    def wake(self):
        """Let waiters re-check `should_stop` now; Cancel calls this."""
        with self._cond:
            self._cond.notify_all()

    def release(self, token):
        with self._cond:
            if self._held_by != token:
                return  # stale holder, already reclaimed — must not free the new one
            self._held_by = None
            self._holder = None
            self._cond.notify_all()

    def touch(self):
        """Stamp progress. A no-op when unheld: an arduino-cli upload runs
        `_run_phase` after its compile has released the lock."""
        with self._cond:
            if self._held_by is not None:
                self._progress_at = time.monotonic()

    def seconds_since_progress(self):
        with self._cond:
            return None if self._held_by is None else time.monotonic() - self._progress_at


_fbuild_build_lock = _FbuildBuildLock()

# A build can legitimately run long (a cold toolchain/library clone), but if
# one is ever genuinely wedged (a hung subprocess, an interrupted git clone
# leaving a stale lock file, ...), every later build/upload/capacity-check
# request would otherwise queue on `_fbuild_build_lock` forever with zero
# output — the UI just shows "Starting…" indefinitely with no error and no
# way to tell a slow build from a stuck one. Bound the wait instead so a
# stuck build fails fast and visibly rather than silently wedging everything
# that comes after it.
_FBUILD_LOCK_TIMEOUT_S = 180

# How long a holder must sit suspended, its stream unread, before a waiter may
# take the lock from it. A holder that is executing is never taken from, however
# quiet. Deliberately longer than the wait above, so the first request to time
# out never steals: only a build abandoned for twice that long is reclaimed.
_FBUILD_LOCK_STALE_S = _FBUILD_LOCK_TIMEOUT_S * 2

# How long a streamed build waits, on top of the above, for a holder whose
# browser has gone and that it does not stop (`_stop_abandoned_compile`).
# Nobody can cancel that build, so giving up after three minutes only fails the
# build the user does want. A cold ESP32 compile has taken over 16 minutes;
# past this it is taken as wedged.
_ABANDONED_BUILD_WAIT_S = 30 * 60

# How long each slice of the wait is. The wait is taken in slices rather than
# one blocking call so a queued build can say it is queued — see the acquire
# loop in `_compile_upload_fbuild`.
_FBUILD_LOCK_POLL_S = 5


def _env_id(
    base_fqbn: str, psram_id: str | None = None, flash_mb: int | None = None,
    usb_cdc: bool = False,
) -> str:
    slug = re.sub(r"[^A-Za-z0-9_]", "_", base_fqbn)
    if psram_id:
        # A PSRAM option already pins its own flash size (see psram_memory_type),
        # so those two never combine.
        slug = f"{slug}_{psram_id}"
    elif flash_mb:
        slug = f"{slug}_f{flash_mb}"
    # CDC is orthogonal to both — it is about which socket the cable is in, not
    # what the module contains — so it composes with whatever is above.
    return f"{slug}_cdc" if usb_cdc else slug


def _parse_fqbn(fqbn: str) -> tuple[str, str | None]:
    """`"esp32:esp32:esp32s3:PSRAM=opi"` -> `("esp32:esp32:esp32s3", "opi")`."""
    parts = fqbn.split(":")
    base = ":".join(parts[:3])
    options = dict(option.split("=", 1) for option in parts[3].split(",") if "=" in option) if len(parts) > 3 else {}
    psram_id = _FQBN_PSRAM_VALUES.get(options.get("PSRAM"))
    return base, psram_id


def _flash_mb_from(payload: dict) -> int | None:
    """The module's real flash size, as the frontend read it off the selected
    board profile. Absent or unusable means "use the board id's own manifest",
    which is what every board with no recorded module size keeps doing."""
    try:
        value = int(payload.get("flashMb") or 0)
    except (TypeError, ValueError):
        return None
    return value if value > 0 else None


def _usb_cdc_from(payload: dict) -> bool:
    """Whether the sketch's `Serial` should be the native USB port.

    A fact about the user's cable, not a preference: an ESP32-S3 exposes both a
    UART bridge and a native USB-Serial/JTAG socket, and `Serial` reaches
    exactly one of them. Guess wrong and the serial monitor is blank, the RTC
    handshake times out, the SD show's file transfer never starts and live
    streaming drops every frame — all silently, because nothing is broken, the
    two ends are just talking past each other.
    """
    return payload.get("usbCdcOnBoot") is True


def _arduino_fqbn(
    fqbn: str, flash_mb: int | None = None, usb_cdc: bool = False, wireless: bool = False,
) -> str:
    """Resolve the physical ESP32 module into Arduino menu options.

    The selected Board node supplies facts a generic FQBN cannot express: flash
    size, PSRAM package, and which USB socket ``Serial`` uses. fbuild resolves
    those through a generated environment; arduino-cli needs the equivalent
    ``FlashSize``, ``PartitionScheme`` and ``CDCOnBoot`` menu values appended to
    the FQBN. Only combinations declared in ``_PIO_BOARDS`` are applied, so an
    unknown module is never guessed to have more flash than its board manifest.

    A board whose arduino-cli id differs from the app's (``arduino_board``)
    is renamed here, with the menu values that select it (``arduino_options``),
    such as the ``pnum`` STM32duino needs to know the chip.

    ``wireless`` asks for two program slots (`_takes_wireless_updates`). Every
    scheme a board or module names for itself already has two.
    """
    base, psram_id = _parse_fqbn(fqbn)
    meta = _PIO_BOARDS.get(base)
    if meta is None:
        return fqbn

    parts = fqbn.split(":", 3)
    options = parts[3].split(",") if len(parts) == 4 and parts[3] else []

    # A sketch without wireless updates is flashed over USB alone. Match fbuild's
    # huge_app.csv default so audio-heavy ESP32 sketches are not constrained by
    # Arduino's 1.31 MB dual-OTA slot. A physical flash/PSRAM variant below may
    # replace this with the board core's size-specific menu choice.
    resolved: dict[str, str] = dict(meta.get("arduino_options", {}))
    psram_meta = meta.get("psram_memory_type", {}).get(psram_id)
    if psram_meta:
        resolved.update(psram_meta.get("arduino_options", {}))
    elif flash_mb and flash_mb in meta.get("flash_variants", {}):
        resolved.update(
            meta["flash_variants"][flash_mb].get("arduino_options", {}))
    if (meta.get("platform") == "espressif32" and "PartitionScheme" not in resolved
            and meta.get("arduino_huge_app", True)):
        resolved["PartitionScheme"] = meta.get("arduino_ota_scheme", "min_spiffs") if wireless else "huge_app"
    if usb_cdc and meta.get("usb_cdc"):
        resolved["CDCOnBoot"] = "cdc"

    option_indexes = {
        option.partition("=")[0]: index for index, option in enumerate(options)
    }
    for key, value in resolved.items():
        encoded = f"{key}={value}"
        if key in option_indexes:
            options[option_indexes[key]] = encoded
        else:
            option_indexes[key] = len(options)
            options.append(encoded)
    base = meta.get("arduino_board", base)
    return f"{base}:{','.join(options)}" if options else base


def _fbuild_env_for_fqbn(
    fqbn: str, flash_mb: int | None = None, usb_cdc: bool = False,
) -> str | None:
    """The env to build, given the FQBN and — when the caller knows it — how much
    flash the physical module actually has.

    `flash_mb` comes from the board profile the user picked, not from the FQBN:
    `esp32:esp32:esp32s3` is generic, and the stock PlatformIO board id behind it
    is the *N8* manifest. On a 16MB module that silently builds and measures
    against half the real flash, which is what the capacity meter then reports.
    Only sizes the board declares a variant for are honoured — an N8 part must
    never be told it has 16MB.
    """
    base, psram_id = _parse_fqbn(fqbn)
    meta = _PIO_BOARDS.get(base)
    if meta is None:
        return None
    if psram_id and psram_id not in meta.get("psram_memory_type", {}):
        psram_id = None  # unsupported/unknown option — build without it rather than fail
    # Only offered where the board actually has a native USB socket to choose.
    usb_cdc = usb_cdc and bool(meta.get("usb_cdc"))
    if psram_id:
        return _env_id(base, psram_id, None, usb_cdc)
    if flash_mb and flash_mb in meta.get("flash_variants", {}):
        return _env_id(base, None, flash_mb, usb_cdc)
    return _env_id(base, None, None, usb_cdc)


def _write_if_changed(path: Path, text: str) -> bool:
    """Write `text` to `path` only when it differs from what is already there.
    True if the file was actually written.

    Every build tool downstream of the fbuild project scaffold decides what to
    recompile from mtimes, so rewriting a file with the bytes it already has
    costs a rebuild and buys nothing. Two writers here used to do exactly that
    on every run — the sketch (`_write_fbuild_main`) and the vendored FastLED
    patches (removed with FastLED 3.10.9) — which is why a re-upload of an
    unchanged design still recompiled its largest translation unit, relinked,
    and rebuilt whichever FastLED objects include a patched header.

    Reading the file back to compare is far cheaper than the compile a
    needless touch triggers; an unreadable or missing file just falls through
    to the write.

    Line endings are normalised to LF and written as LF. Text from a
    multipart form arrives with CRLF (the browser converts every line break
    in a FormData string), and Windows text mode then turned each one into
    CR CR LF. GCC counts that lone CR as a line, so its diagnostics named the
    wrong line, and arduino-cli, which reads the missing header's name from
    the quoted source line, kept resolving SPI.h while WiFi.h stayed missing
    (observed on the Music Player flash, 2026-10-30)."""
    text = text.replace("\r\n", "\n")
    try:
        if path.read_text(encoding="utf-8") == text:
            return False
    except (OSError, UnicodeDecodeError):
        pass
    path.write_text(text, encoding="utf-8", newline="\n")
    return True


def _write_fbuild_ini() -> None:
    lines: list[str] = []
    for base_fqbn, meta in _PIO_BOARDS.items():
        # arduino-cli/Arduino IDE always define CORE_DEBUG_LEVEL (from the "Core
        # Debug Level" board menu); PlatformIO/fbuild's espressif32 platform
        # doesn't, so anything referencing it (e.g. ESP32-audioI2S's Audio.h)
        # fails to compile without this — a known PlatformIO+esp32 gotcha, not
        # specific to this project.
        #
        # ESP32-HUB75-MatrixPanel-DMA (vendored lazily by _ensure_fbuild_hub75_lib)
        # depends on Adafruit_GFX by default, which we don't vendor — confirmed by
        # a real build failure ("Adafruit_GFX.h: No such file or directory") once
        # a HUB75 sketch actually reached this compile step. -DNO_GFX=1 (the
        # library's own documented build flag, doc/BuildOptions.md) drops that
        # dependency entirely: MatrixPanel_I2S_DMA stops inheriting from
        # Adafruit_GFX, but every method our codegen calls — begin(),
        # setBrightness8(), clearScreen(), drawPixelRGB888() — is declared
        # unconditionally in the header, not part of the GFX API, so nothing we
        # emit needs Adafruit_GFX. Set unconditionally rather than only for HUB75
        # builds (this static ini is written once for every env, not per
        # request) — the macro is inert for every sketch that doesn't include the
        # HUB75 header.
        base_flags = [*meta.get("build_flags", []), _FASTLED_BUILD_FLAGS]
        if meta["platform"] == "espressif32":
            base_flags.extend(("-DCORE_DEBUG_LEVEL=0", "-DNO_GFX=1"))
        # The stock dual-OTA `default.csv` partition table caps each app slot at
        # 0x140000 (1,310,720 bytes) on a typical 4MB-flash ESP32 module. The
        # music-sync Player sketch (ESP32-audioI2S's codec support pushes it well
        # past 1.7MB) doesn't fit, and esptool writes the oversized image anyway —
        # the failure only shows up as a bootloader "Image length ... doesn't fit
        # in partition length 1310720" boot loop, with no build-time error. A
        # sketch without wireless updates needs one slot, so trade the second OTA
        # slot and some of the unused SPIFFS region for one ~3MB app partition
        # (`huge_app.csv`, the same table Arduino IDE's "Huge APP" option uses)
        # instead. PSRAM variants below already set their own larger table.
        is_esp32 = meta["platform"] == "espressif32"

        # Every env below is written twice on a board with a native USB socket:
        # once as-is, once with `Serial` routed to it. See `_usb_cdc_from` for
        # why that has to be chosen rather than defaulted — it depends on which
        # of the board's two sockets the cable is in, and both wrong answers
        # fail silently. Emitting the pair here keeps CDC orthogonal to the PSRAM
        # and flash variants rather than multiplying them out by hand.
        cdc_choices = (False, True) if meta.get("usb_cdc") else (False,)

        def env_block(psram_id, flash_mb, partitions, flash_size=None, extra_flags=(), extra_lines=()):
            block = []
            ota_table = _OTA_PARTITIONS[flash_size or meta.get("flash_size", "4MB")]
            for cdc in cdc_choices:
                flags = [*base_flags, *extra_flags,
                         *(["-DARDUINO_USB_CDC_ON_BOOT=1"] if cdc else [])]
                for wireless in (False, True) if is_esp32 else (False,):
                    block += [
                        f"[env:{_env_id(base_fqbn, psram_id, flash_mb, cdc)}{'_ota' if wireless else ''}]",
                        f"platform = {_FBUILD_ESP32_PLATFORM if is_esp32 else meta['platform']}",
                        f"board = {meta['board']}",
                        "framework = arduino",
                        *([f"build_flags = {' '.join(flags)}"] if flags else []),
                        *extra_lines,
                        *([f"board_build.partitions = {ota_table if wireless else partitions}"] if is_esp32 else []),
                        "",
                    ]
            return block

        lines += env_block(
            None, None, "huge_app.csv",
        )
        # One env per flash size the board is actually sold in, so a bigger
        # module is measured and partitioned against its own flash rather than
        # the stock board id's. Declared per board (see `flash_variants`) rather
        # than assumed for every size: the manifest has to match the part.
        for flash_mb, flash_meta in meta.get("flash_variants", {}).items():
            lines += env_block(None, flash_mb, flash_meta["partitions"], flash_meta["flash_size"], extra_lines=[
                f"board_upload.flash_size = {flash_meta['flash_size']}",
            ])
        for psram_id, psram_meta in meta.get("psram_memory_type", {}).items():
            lines += env_block(psram_id, None, psram_meta["partitions"], psram_meta["flash_size"],
                               extra_flags=["-DBOARD_HAS_PSRAM"], extra_lines=[
                # Use the common PlatformIO/fbuild override, not the older
                # Arduino-nested spelling. PlatformIO accepts both, but fbuild
                # 2.5.18 strips `board_build.arduino.memory_type` to the
                # unrecognised key `arduino.memory_type` and silently falls
                # back to `<flash_mode>_qspi`. On an N16R8 that selected
                # dio_qspi despite this profile saying dio_opi, producing the
                # runtime "quad_psram: wrong PSRAM line mode" failure.
                f"board_build.memory_type = {psram_meta['memory_type']}",
                f"board_upload.flash_size = {psram_meta['flash_size']}",
                # State the flash mode the memory_type already implies, so the
                # app image header agrees with the bootloader on the part. See
                # the note above _PIO_BOARDS: a QIO image against a DIO
                # bootloader boot-loops, and a DIO image against a QIO one boots
                # but reports psramFound() false — the same disagreement from
                # either side. Only on the PSRAM variants: the plain env is for
                # an unknown module whose stock default is DIO, and forcing QIO
                # there would inflict that mismatch on an N8.
                *([f"board_build.flash_mode = {psram_meta['flash_mode']}",
                   f"board_build.f_flash = {psram_meta['f_flash']}"]
                  if psram_meta.get("flash_mode") else []),
            ])
    _FBUILD_INI_PATH.write_text("\n".join(lines), encoding="utf-8")


def _fastled_checkout_matches_pin(path: Path) -> bool:
    """True only for a complete checkout of the pinned FastLED release.

    The `fl/stl/stdint.h` sentinel catches a cancelled checkout that left the
    manifests behind with most sources staged as deleted."""
    try:
        versions = {
            line.partition("=")[2].strip()
            for line in (path / "library.properties").read_text(encoding="utf-8").splitlines()
            if line.startswith("version=")
        }
    except (OSError, UnicodeDecodeError):
        return False
    return (
        (path / "src" / "FastLED.h").is_file()
        and (path / "src" / "fl" / "stl" / "stdint.h").is_file()
        and versions == {_FASTLED_VERSION}
    )


def _github_tag_archive(repo_url: str, tag: str) -> str:
    """The ZIP GitHub serves for one tag of a repository."""
    base = repo_url.removesuffix(".git").rstrip("/")
    return f"{base}/archive/refs/tags/{tag}.zip"


# The SHA-256 of every vendored tag archive, checked after the download and
# before anything is extracted, so a tag that was moved or an archive altered in
# transit is refused rather than compiled into firmware. A pin bump changes the
# URL, so a stale digest cannot pass for the new tag; record the new digest with
# the bump (a test requires one per entry). An entry of None would install
# unchecked and log the digest it got (`[unverified]`), the value to record.
_PINNED_ARCHIVE_SHA256: dict[str, str | None] = {
    _github_tag_archive("https://github.com/FastLED/FastLED", _FASTLED_VERSION): "223d908da3863c75ff2a23c9c3ee0b9a1eaa98f151f6d1e2a47d2f04e352a617",
    _github_tag_archive("https://github.com/schreibfaul1/ESP32-audioI2S", _PLAYER_AUDIO_VERSION): "6c516a41a8b9b49a539db7456970718fc05ebe5d1fb5aaef0032fd0c13f8dbc2",
    _github_tag_archive("https://github.com/pschatzmann/ESP32-A2DP", _BLUETOOTH_A2DP_VERSION): "6b6932f8ba8dbbb2b53adfd35c83a68fffcde826683c26b226987a7318286d61",
    _github_tag_archive("https://github.com/pschatzmann/arduino-audio-tools", _BLUETOOTH_AUDIO_TOOLS_VERSION): "c072943b178f285f4e7871fd01c62fbdd72ad09ab856e9aa92e35997f223cf03",
    _github_tag_archive("https://github.com/mrcodetastic/ESP32-HUB75-MatrixPanel-DMA", _HUB75_VERSION): "caa4a7809e73484538763e587b578fbab217d0a34d33877143930f8b2277d48c",
    _github_tag_archive("https://github.com/adafruit/Adafruit_ZeroI2S", _ZERO_I2S_VERSION): "0cd8eea6b29c075d56ecde2edc6cc677d7c23908014b72d751c8fa8f353b715b",
    _github_tag_archive("https://github.com/adafruit/Adafruit_ZeroDMA", _ZERO_DMA_VERSION): "f3e9636c98bce4976b04c52e5a29ac28e2d281c19b9afa7506aa93118fb37905",
    _github_tag_archive("https://github.com/lvgl/lvgl", f"v{_LVGL_VERSION}"): "ed25a729864e6be6904cb2e5e0c8566366f4798b694c676b62e10f9b54865697",
    _github_tag_archive("https://github.com/Arduino-IRremote/Arduino-IRremote", f"v{_IRREMOTE_VERSION}"): "d2f682a1c47b338a1af355bf41691e3ec21fc8764180b2b5dde080018964e4c9",
    _github_tag_archive("https://github.com/pololu/vl53l0x-arduino", _VL53L0X_VERSION): "80bc44c9c9273276187e7ac4de1b980edfa238236f994c4c028b00395fc6afe8",
    _github_tag_archive("https://github.com/pololu/vl53l1x-arduino", _VL53L1X_VERSION): "cb2603703f432afbde9f403e8d3effc87b5d8e1653b3bc88d9a2c244354aee1e",
    _github_tag_archive("https://github.com/pololu/vl53l4cd-arduino", _VL53L4CD_VERSION): "d327ce79c370c6110c66c54f50e941ef4037e9c876c97b643ce4e9a0930b51bf",
}


def _archive_digest_problem(label: str, tag: str, url: str, digest: str) -> str | None:
    """The log line for a downloaded archive's SHA-256: an `[error]` when it
    contradicts the pin, an `[unverified]` note when there is no pin, None
    when it matches."""
    expected = _PINNED_ARCHIVE_SHA256.get(url)
    if expected is None:
        return (f"  [unverified] {label} {tag} has no pinned SHA-256 to check against; "
                f"this download's is {digest}\n")
    if expected.lower() == digest:
        return None
    return (f"[error] {label} {tag} does not match its pinned SHA-256 (expected {expected}, "
            f"got {digest}), so nothing was installed. Try again; if it happens again, the "
            "archive on GitHub has changed and the pin needs checking.\n")


def _fetch_pinned_library(label, repo_url, tag, library_dir, keep=None):
    """Download one pinned tag of a GitHub library into `library_dir`.

    The archive GitHub serves for a tag holds the files a shallow clone of that
    tag checks out, so this needs no git: a clean Windows account has none, and
    the first build there failed on `git clone` before it began (the
    clean-machine smoke test, 2026-11-22). `keep` names the one directory to
    extract beside the root files, for a library whose other trees pass
    Windows' path limit. The archive is extracted beside the target and moved
    into place only once complete, so a cancelled or failed download never
    leaves a half library for the pin check to judge. Yields progress lines and
    returns 0, 1 for a failure, or `_BUILD_CANCELLED`.
    """
    if _build_was_abandoned():
        return _BUILD_CANCELLED  # a queued build should not wait for this
    url = _github_tag_archive(repo_url, tag)
    yield f"\n=== vendor {label} {tag} ===\n$ download {url}\n"
    started = time.monotonic()
    library_dir.parent.mkdir(parents=True, exist_ok=True)
    staging = library_dir.with_name(f"{library_dir.name}.download")
    if staging.exists():
        _remove_build_cache_tree(staging)
    keep_prefix = f"{keep.strip('/')}/" if keep else None
    try:
        with io.BytesIO() as archive:
            digest = hashlib.sha256()
            with urllib.request.urlopen(url, timeout=60) as response:
                total = int(response.headers.get("Content-Length") or 0)
                received = 0
                reported = -1
                while True:
                    if _build_was_cancelled():
                        yield "\n*** CANCELLED *** Stopped at your request.\n"
                        return _BUILD_CANCELLED
                    chunk = response.read(256 * 1024)
                    if not chunk:
                        break
                    # A download prints only every 5 MB; stamp the build lock
                    # per chunk so a slow link never reads as an idle holder.
                    _fbuild_build_lock.touch()
                    archive.write(chunk)
                    digest.update(chunk)
                    received += len(chunk)
                    megabytes = received // (1024 * 1024)
                    if megabytes != reported and megabytes % 5 == 0:
                        reported = megabytes
                        size = f" of {total // (1024 * 1024)} MB" if total else " MB"
                        yield f"  {megabytes}{size}\n"
            problem = _archive_digest_problem(label, tag, url, digest.hexdigest())
            if problem is not None:
                yield problem
                if problem.startswith("[error]"):
                    return 1
            archive.seek(0)
            root = staging.resolve()
            with zipfile.ZipFile(archive) as bundle:
                for entry in bundle.infolist():
                    # Every entry sits under one `<repo>-<tag>/` folder.
                    relative = entry.filename.split("/", 1)[1] if "/" in entry.filename else ""
                    if not relative:
                        continue
                    if keep_prefix and not (
                        relative.startswith(keep_prefix)
                        or ("/" not in relative and not entry.is_dir())
                    ):
                        continue
                    target = (staging / relative).resolve()
                    if not target.is_relative_to(root):
                        raise ValueError(f"unsafe path in the archive: {entry.filename}")
                    if entry.is_dir():
                        target.mkdir(parents=True, exist_ok=True)
                        continue
                    target.parent.mkdir(parents=True, exist_ok=True)
                    with bundle.open(entry) as source, target.open("wb") as destination:
                        shutil.copyfileobj(source, destination)
    except Exception as error:  # noqa: BLE001 — any failure is reported, never raised mid-stream
        if staging.exists():
            _remove_build_cache_tree(staging)
        yield f"[error] could not download {label} {tag}: {error}\n"
        return 1
    if library_dir.exists():
        _remove_build_cache_tree(library_dir)
    staging.rename(library_dir)
    yield f"[{label} {tag} · {time.monotonic() - started:.0f}s]\n"
    return 0


_arduino_fastled_lib_ready = False


def _ensure_arduino_fastled_lib():
    """Install the pinned FastLED into the CLI's sketchbook unless it is already there."""
    global _arduino_fastled_lib_ready
    if _arduino_fastled_lib_ready:
        return 0
    libraries = _arduino_user_libraries_dir()
    if libraries is not None and _fastled_checkout_matches_pin(libraries / "FastLED"):
        _arduino_fastled_lib_ready = True
        return 0
    rc = yield from _run_phase(
        f"install FastLED {_FASTLED_VERSION}",
        _ARDUINO_BASE + ["lib", "install", f"FastLED@{_FASTLED_VERSION}"],
    )
    if rc == _BUILD_CANCELLED:
        return rc
    if rc != 0:
        yield (
            f"[error] failed to install FastLED {_FASTLED_VERSION}. Check the network connection or run "
            f"'arduino-cli lib install FastLED@{_FASTLED_VERSION}' and try again.\n"
        )
        return rc
    _arduino_fastled_lib_ready = True
    return 0


# A first fbuild build downloads a compiler and a board package: about 5 GB on
# disk for an ESP32. With less free it fails part way, in whichever tool ran
# out, with a message that does not say why. Later builds need room for their
# output only.
_FIRST_BUILD_FREE_BYTES = 5 * 1024 ** 3
_LATER_BUILD_FREE_BYTES = 1 * 1024 ** 3


def _fbuild_cache_dir() -> Path:
    """Where fbuild keeps its downloaded toolchains."""
    return Path(os.environ.get("FBUILD_CACHE_DIR") or (Path.home() / ".fbuild"))


def _free_bytes(path: Path) -> int | None:
    """Free space on the drive holding `path` (or its nearest existing parent)."""
    for candidate in (path, *path.parents):
        if candidate.exists():
            try:
                return shutil.disk_usage(candidate).free
            except OSError:
                return None
    return None


def _build_space_shortfall() -> str | None:
    """Why there is not enough free disk space to build now, or None."""
    cache = _fbuild_cache_dir()
    first = not (cache.is_dir() and any(cache.iterdir()))
    needed = _FIRST_BUILD_FREE_BYTES if first else _LATER_BUILD_FREE_BYTES
    for path in dict.fromkeys((cache, _BUILD_DIR)):
        free = _free_bytes(path)
        if free is not None and free < needed:
            gb = 1024 ** 3
            what = ("The first build downloads the compiler and board tools and needs"
                    if first else "A build needs")
            return (f"[disk-space] Only {free / gb:.1f} GB is free on the drive holding {path}. "
                    f"{what} about {needed / gb:.0f} GB. Free some space and build again.\n")
    return None


# Free space a core install wants: its archives plus what they unpack to, with
# margin; arduino-cli keeps the archives after it unpacks them. Archive sizes
# are the board indexes' own and unpacked sizes were measured on a Windows
# install (2026-12-11):
#   esp32:esp32 3.3.12        2.0 GB archives, 6.3 GB unpacked
#   STMicroelectronics:stm32  0.4 GB archives, 2.7 GB unpacked
#   rp2040:rp2040             0.5 GB archives, 1.5 GB unpacked
#   adafruit samd + nrf52     0.6 GB archives, 1.0 GB unpacked
# The rest come to under 1 GB together and take the default (arduino:avr
# downloads 64 MB).
_CORE_INSTALL_FREE_BYTES = {
    "esp32:esp32": 9 * 1024 ** 3,
    "STMicroelectronics:stm32": 4 * 1024 ** 3,
    "rp2040:rp2040": 3 * 1024 ** 3,
    "arduino:avr": 1 * 1024 ** 3,
}
_CORE_INSTALL_DEFAULT_FREE_BYTES = 2 * 1024 ** 3


def _core_install_space_shortfall(core: str) -> str | None:
    """Why there is not enough free disk space to install `core`, or None.

    arduino-cli downloads a core's archives into its data folder and unpacks
    them beside them, so both must fit on that one drive."""
    data = _arduino_directory("data") or _ARDUINO_CFG.parent
    needed = _CORE_INSTALL_FREE_BYTES.get(core, _CORE_INSTALL_DEFAULT_FREE_BYTES)
    free = _free_bytes(data)
    if free is None or free >= needed:
        return None
    gb = 1024 ** 3
    return (f"[disk-space] Only {free / gb:.1f} GB is free on the drive holding {data}. "
            f"Installing {core} downloads its compiler and board tools and needs about "
            f"{needed / gb:.0f} GB. Free some space and install again.\n")


def _ensure_fbuild_project():
    """Idempotent scaffold, run before the first fbuild compile. A generator so
    the one-time FastLED vendor-clone streams into the caller's log.

    FastLED is vendored into `lib/FastLED` (PlatformIO's local-lib
    auto-discovery) rather than declared via `lib_deps` — as of fbuild 2.4.0,
    registry `lib_deps` resolution isn't implemented yet (`fbuild sync` marks
    it `unresolved` and the build fails with `FastLED.h: No such file or
    directory`); a vendored local lib sidesteps that entirely."""
    global _fbuild_project_ready
    if _fbuild_project_ready:
        return
    _FBUILD_SRC_DIR.mkdir(parents=True, exist_ok=True)
    _write_fbuild_ini()
    if not _fastled_checkout_matches_pin(_FBUILD_LIB_DIR):
        yield f"\n=== vendoring FastLED {_FASTLED_VERSION} (first run, or after a pin change) ===\n"
        _FBUILD_LIB_DIR.parent.mkdir(parents=True, exist_ok=True)
        # A cancelled/failed checkout can leave library.json behind while most
        # source files are staged as deleted. Treat that as a corrupt build
        # cache and replace this exact vendored directory.
        if _FBUILD_LIB_DIR.exists():
            _remove_build_cache_tree(_FBUILD_LIB_DIR)
        rc = yield from _fetch_pinned_library(
            "FastLED", "https://github.com/FastLED/FastLED", _FASTLED_VERSION, _FBUILD_LIB_DIR)
        if rc == _BUILD_CANCELLED:
            return rc
        if rc != 0 or not _fastled_checkout_matches_pin(_FBUILD_LIB_DIR):
            yield f"[error] failed to vendor FastLED {_FASTLED_VERSION}. Check the network connection and try again.\n"
            # Not ready: the next build tries the clone again, instead of every
            # build failing on FastLED.h until the helper restarts.
            return rc or 1
    _fbuild_project_ready = True


_fbuild_audio_lib_ready = False


def _clone_player_audio_lib(library_dir):
    library_dir.parent.mkdir(parents=True, exist_ok=True)
    if library_dir.exists():
        _remove_build_cache_tree(library_dir)
    return (yield from _fetch_pinned_library(
        "ESP32-audioI2S", "https://github.com/schreibfaul1/ESP32-audioI2S", _PLAYER_AUDIO_VERSION, library_dir))


def _ensure_arduino_audio_lib():
    """Use the same pinned player API even when the user's Arduino lib is old."""
    with _arduino_audio_lock:
        marker = _ARDUINO_AUDIO_LIB_DIR / ".fls-version"
        header = _ARDUINO_AUDIO_LIB_DIR / "src" / "Audio.h"
        if header.is_file() and marker.is_file() and marker.read_text(encoding="utf-8") == _PLAYER_AUDIO_VERSION:
            return 0
        yield f"\n=== vendoring ESP32-audioI2S {_PLAYER_AUDIO_VERSION} for Arduino (first Player build only) ===\n"
        rc = yield from _clone_player_audio_lib(_ARDUINO_AUDIO_LIB_DIR)
        if rc == _BUILD_CANCELLED:
            return rc
        if rc != 0 or not header.is_file():
            yield "[error] failed to prepare the pinned Arduino player audio library\n"
            return rc or -1
        marker.write_text(_PLAYER_AUDIO_VERSION, encoding="utf-8")
        return 0


def _clone_pinned_library(label, url, tag, library_dir, sparse_dir=None):
    """Fetch one pinned tag into `library_dir`, replacing any older copy.

    `sparse_dir` keeps only that directory (plus the root files Arduino reads,
    such as library.properties). arduino-audio-tools carries hundreds of
    examples whose paths pass Windows' 260-character limit, and the library
    itself is all under src/.
    """
    return (yield from _fetch_pinned_library(label, url, tag, library_dir, keep=sparse_dir))


def _ensure_arduino_bluetooth_libs():
    """Vendor the pinned ESP32-A2DP and arduino-audio-tools for a Bluetooth player build."""
    pins = (
        ("ESP32-A2DP", "https://github.com/pschatzmann/ESP32-A2DP.git", _BLUETOOTH_A2DP_VERSION,
         _ARDUINO_A2DP_LIB_DIR, None, "src/BluetoothA2DPSink.h"),
        ("arduino-audio-tools", "https://github.com/pschatzmann/arduino-audio-tools.git", _BLUETOOTH_AUDIO_TOOLS_VERSION,
         _ARDUINO_AUDIO_TOOLS_LIB_DIR, "src", "src/AudioTools.h"),
    )
    with _arduino_bluetooth_lock:
        for label, url, tag, library_dir, sparse_dir, header in pins:
            marker = library_dir / ".fls-version"
            if (library_dir / header).is_file() and marker.is_file() and marker.read_text(encoding="utf-8") == tag:
                continue
            yield f"\n=== vendoring {label} {tag} for Arduino (first Bluetooth player build only) ===\n"
            rc = yield from _clone_pinned_library(label, url, tag, library_dir, sparse_dir)
            if rc == _BUILD_CANCELLED:
                return rc
            if rc != 0 or not (library_dir / header).is_file():
                yield f"[error] failed to prepare the pinned {label} {tag} for the Bluetooth player\n"
                return rc or -1
            marker.write_text(tag, encoding="utf-8")
        return 0


def _vendored_library_matches_pin(path: Path, header: str, version: str, unmarked: str | None = None) -> bool:
    """True only for a vendored copy of exactly `version`, so moving a pin replaces it.

    `.fls-version` records the tag a copy was fetched at. A copy vendored before
    that marker is judged by its own `library.properties`, or by `unmarked` for
    a library whose release states the wrong version there.
    """
    if not (path / header).is_file():
        return False
    try:
        marker = path / ".fls-version"
        if marker.is_file():
            return marker.read_text(encoding="utf-8").strip() == version
        if unmarked is not None:
            return unmarked == version
        versions = {
            line.partition("=")[2].strip()
            for line in (path / "library.properties").read_text(encoding="utf-8").splitlines()
            if line.startswith("version=")
        }
    except (OSError, UnicodeDecodeError):
        return False
    return versions == {version}


def _ensure_fbuild_audio_lib():
    """Vendor ESP32-audioI2S (schreibfaul1/ESP32-audioI2S), same rationale as
    `_ensure_fbuild_project`'s FastLED vendoring — fbuild 2.4.0's `lib_deps`
    registry resolution doesn't work. Only the Player sketch (`#include
    <Audio.h>`) needs this, so it's fetched lazily on first Player build rather
    than unconditionally for every compile."""
    global _fbuild_audio_lib_ready
    if _fbuild_audio_lib_ready:
        return
    # Named for the header the sketch includes, which is also what tells a
    # `-nopsram` fork checkout apart from this one: that fork ships only
    # Audio_nopsram.h, so a stale one misses here and is replaced below.
    # Its 3.0.12 release calls itself 2.0.0 in library.properties. Every copy
    # without a marker was fetched at 3.0.12, the only upstream pin before it.
    if _vendored_library_matches_pin(
            _FBUILD_AUDIO_LIB_DIR, "src/Audio.h", _PLAYER_AUDIO_VERSION, unmarked="3.0.12"):
        _fbuild_audio_lib_ready = True
        return
    yield "\n=== vendoring ESP32-audioI2S (first run only) ===\n"
    # Replaces a `-nopsram` fork checkout if one is cached. That fork is built
    # for a classic ESP32 with no PSRAM; this player targets an ESP32-S3 with
    # it, which is what upstream v3 wants.
    #
    # Pinned to 3.0.12, NOT the default branch: the library is rewritten often
    # enough that tracking its head carries no stability guarantee.
    rc = yield from _clone_player_audio_lib(_FBUILD_AUDIO_LIB_DIR)
    if rc == _BUILD_CANCELLED:
        return rc
    if rc != 0:
        yield "[error] failed to vendor ESP32-audioI2S. Check the network connection and try again.\n"
    else:
        (_FBUILD_AUDIO_LIB_DIR / ".fls-version").write_text(_PLAYER_AUDIO_VERSION, encoding="utf-8")
    _fbuild_audio_lib_ready = rc == 0
    return rc


_fbuild_hub75_lib_ready = False


def _ensure_fbuild_hub75_lib():
    """Vendor ESP32-HUB75-MatrixPanel-DMA (mrcodetastic/ESP32-HUB75-MatrixPanel-DMA)
    on first HUB75 firmware build — same rationale as `_ensure_fbuild_audio_lib`:
    fbuild 2.4.0's `lib_deps` registry resolution
    doesn't work, so a vendored local lib is the only path that compiles."""
    global _fbuild_hub75_lib_ready
    if _fbuild_hub75_lib_ready:
        return
    if _vendored_library_matches_pin(_FBUILD_HUB75_LIB_DIR, f"src/{_HUB75_HEADER}", _HUB75_VERSION):
        _fbuild_hub75_lib_ready = True
        return
    yield "\n=== vendoring ESP32-HUB75-MatrixPanel-DMA (first HUB75 build only) ===\n"
    _FBUILD_HUB75_LIB_DIR.parent.mkdir(parents=True, exist_ok=True)
    # Pinned to 3.0.14 (the newest non-prerelease tag as of 2026-08-08), not the
    # default branch — same "known-good tag, not a tracked branch" rule as the
    # other vendored libs above; re-pin deliberately (bump the tag here) rather
    # than floating.
    rc = yield from _fetch_pinned_library(
        "ESP32-HUB75-MatrixPanel-DMA", "https://github.com/mrcodetastic/ESP32-HUB75-MatrixPanel-DMA.git", _HUB75_VERSION, _FBUILD_HUB75_LIB_DIR)
    if rc == _BUILD_CANCELLED:
        return rc
    if rc != 0:
        yield "[error] failed to vendor ESP32-HUB75-MatrixPanel-DMA. Check the network connection and try again.\n"
    _fbuild_hub75_lib_ready = rc == 0
    return rc


_fbuild_zero_i2s_lib_ready = False


def _ensure_fbuild_zero_i2s_lib():
    """Vendor the pinned SAMD51 I2S receive library and DMA dependency."""
    global _fbuild_zero_i2s_lib_ready
    if _fbuild_zero_i2s_lib_ready:
        return
    libraries = [
        library for library in (
            ("Adafruit ZeroI2S", _ZERO_I2S_VERSION, "https://github.com/adafruit/Adafruit_ZeroI2S.git",
             _FBUILD_ZERO_I2S_LIB_DIR, "Adafruit_ZeroI2S.h"),
            ("Adafruit ZeroDMA", _ZERO_DMA_VERSION, "https://github.com/adafruit/Adafruit_ZeroDMA.git",
             _FBUILD_ZERO_DMA_LIB_DIR, "Adafruit_ZeroDMA.h"),
        ) if not _vendored_library_matches_pin(library[3], library[4], library[1])
    ]
    if not libraries:
        _fbuild_zero_i2s_lib_ready = True
        return
    yield "\n=== vendoring Adafruit ZeroI2S + ZeroDMA (first SAMD51 mic build only) ===\n"
    _FBUILD_ZERO_I2S_LIB_DIR.parent.mkdir(parents=True, exist_ok=True)
    for label, tag, url, path, _header in libraries:
        if path.exists():
            _remove_build_cache_tree(path)
        rc = yield from _fetch_pinned_library(
            label, url, tag, path)
        if rc == _BUILD_CANCELLED:
            return rc
        if rc != 0:
            yield f"[error] failed to vendor {label}. Check the network connection and try again.\n"
            return rc
    _fbuild_zero_i2s_lib_ready = True


def _ensure_arduino_zero_i2s_lib():
    """Ask arduino-cli for the same Adafruit ZeroI2S and ZeroDMA releases fbuild vendors."""
    for name, version in _ZERO_I2S_LIBRARIES:
        rc = yield from _run_phase(
            f"install {name} {version}",
            _ARDUINO_BASE + ["lib", "install", f"{name}@{version}", "--no-deps"],
        )
        if rc == _BUILD_CANCELLED:
            return rc
        if rc != 0:
            yield (
                f"[error] failed to install {name} {version}. Check the network connection or run "
                f"'arduino-cli lib install \"{name}@{version}\"' and try again.\n"
            )
            return rc
    return 0


_fbuild_lvgl_lib_ready = False


def _lvgl_checkout_matches_pin(path: Path) -> bool:
    """True only for a complete checkout of the exact supported LVGL release."""
    properties = path / "library.properties"
    public_header = path / "lvgl.h"
    try:
        versions = {
            line.partition("=")[2].strip()
            for line in properties.read_text(encoding="utf-8").splitlines()
            if line.startswith("version=")
        }
    except (OSError, UnicodeDecodeError):
        return False
    return public_header.is_file() and versions == {_LVGL_VERSION}


def _ensure_fbuild_lvgl_lib(ino: str = ""):
    """Vendor the pinned LVGL runtime and its deterministic configuration."""
    global _fbuild_lvgl_lib_ready
    if _fbuild_lvgl_lib_ready and _lvgl_checkout_matches_pin(_FBUILD_LVGL_LIB_DIR):
        _write_if_changed(_FBUILD_LV_CONF_PATH, _lv_conf_for_sketch(ino))
        return
    if _lvgl_checkout_matches_pin(_FBUILD_LVGL_LIB_DIR):
        _write_if_changed(_FBUILD_LV_CONF_PATH, _lv_conf_for_sketch(ino))
        _fbuild_lvgl_lib_ready = True
        return
    yield f"\n=== vendoring LVGL {_LVGL_VERSION} (first custom-display build only) ===\n"
    _FBUILD_LVGL_LIB_DIR.parent.mkdir(parents=True, exist_ok=True)
    if _FBUILD_LVGL_LIB_DIR.exists():
        _remove_build_cache_tree(_FBUILD_LVGL_LIB_DIR)
    rc = yield from _fetch_pinned_library(
        "LVGL", "https://github.com/lvgl/lvgl.git", f"v{_LVGL_VERSION}", _FBUILD_LVGL_LIB_DIR)
    if rc == _BUILD_CANCELLED:
        return rc
    if rc != 0:
        yield "[error] failed to vendor pinned LVGL. Check the network connection and try again.\n"
        return rc
    if not _lvgl_checkout_matches_pin(_FBUILD_LVGL_LIB_DIR):
        yield (
            f"[error] the downloaded LVGL checkout is not the required {_LVGL_VERSION} release or is incomplete. "
            "Remove the cached lvgl directory and try again.\n"
        )
        return 1
    _write_if_changed(_FBUILD_LV_CONF_PATH, _lv_conf_for_sketch(ino))
    _fbuild_lvgl_lib_ready = True


_fbuild_irremote_lib_ready = False


def _irremote_checkout_matches_pin(path: Path) -> bool:
    """True only for a complete checkout of the pinned Arduino-IRremote release."""
    properties = path / "library.properties"
    header = path / "src" / "IRremote.hpp"
    try:
        versions = {
            line.partition("=")[2].strip()
            for line in properties.read_text(encoding="utf-8").splitlines()
            if line.startswith("version=")
        }
    except (OSError, UnicodeDecodeError):
        return False
    return header.is_file() and versions == {_IRREMOTE_VERSION}


def _ensure_fbuild_irremote_lib():
    """Vendor the pinned Arduino-IRremote release the first time a sketch includes it.

    A checkout of a different version is discarded. The pin is what the
    generated decoder macros were written against, so a cached newer tag is
    not a compatible substitute.
    """
    global _fbuild_irremote_lib_ready
    if _fbuild_irremote_lib_ready and _irremote_checkout_matches_pin(_FBUILD_IRREMOTE_LIB_DIR):
        return
    if _irremote_checkout_matches_pin(_FBUILD_IRREMOTE_LIB_DIR):
        _fbuild_irremote_lib_ready = True
        return
    yield f"\n=== vendoring Arduino-IRremote {_IRREMOTE_VERSION} (first IR build only) ===\n"
    _FBUILD_IRREMOTE_LIB_DIR.parent.mkdir(parents=True, exist_ok=True)
    if _FBUILD_IRREMOTE_LIB_DIR.exists():
        _remove_build_cache_tree(_FBUILD_IRREMOTE_LIB_DIR)
    rc = yield from _fetch_pinned_library(
        "Arduino-IRremote", "https://github.com/Arduino-IRremote/Arduino-IRremote.git", f"v{_IRREMOTE_VERSION}", _FBUILD_IRREMOTE_LIB_DIR)
    if rc == _BUILD_CANCELLED:
        return rc
    if rc != 0 or not _irremote_checkout_matches_pin(_FBUILD_IRREMOTE_LIB_DIR):
        yield (
            f"[error] failed to vendor Arduino-IRremote {_IRREMOTE_VERSION}. "
            f"IR sketches need that exact release: arduino-cli lib install IRremote@{_IRREMOTE_VERSION}\n"
        )
        return rc or 1
    _fbuild_irremote_lib_ready = True


def _arduino_user_libraries_dir() -> Path | None:
    """The CLI's configured sketchbook `libraries/`, read without starting library management."""
    user_dir = _arduino_directory("user")
    return user_dir / "libraries" if user_dir else None


def arduino_cli_json(args: list[str], timeout: float, env: dict[str, str] | None = None):
    """What an arduino-cli command printed as JSON, or None when it printed
    nothing. The CLI writes UTF-8, whatever this computer's own code page is.
    Raises OSError, SubprocessError or ValueError."""
    proc = subprocess.run(
        _ARDUINO_BASE + args + ["--format", "json"],
        capture_output=True, encoding="utf-8", errors="replace", timeout=timeout, env=env,
        creationflags=NO_CONSOLE_WINDOW,
    )
    text = (proc.stdout or "").strip()
    return json.loads(text) if text else None


def _arduino_directory(key: str) -> Path | None:
    """One of the CLI's configured directories (`user`, `data`), or None."""
    try:
        payload = arduino_cli_json(["config", "dump"], timeout=10)
        if not isinstance(payload, dict):
            return None
        config = payload.get("config", payload)
        if not isinstance(config, dict):
            return None
        directories = config.get("directories")
        if not isinstance(directories, dict):
            return None
        value = directories.get(key)
        if not isinstance(value, str) or not value.strip():
            return None
        return Path(value)
    except (OSError, subprocess.SubprocessError, ValueError):
        # Unavailable config must not prevent the normal install/repair path.
        return None


def _arduino_irremote_matches_pin() -> bool:
    libraries = _arduino_user_libraries_dir()
    return libraries is not None and _irremote_checkout_matches_pin(libraries / "IRremote")


def _arduino_hub75_matches_pin() -> bool:
    """True when the sketchbook holds the pinned HUB75 DMA release, under whatever folder name."""
    libraries = _arduino_user_libraries_dir()
    if libraries is None:
        return False
    try:
        headers = list(libraries.glob(f"*/src/{_HUB75_HEADER}"))
    except OSError:
        return False
    for header in headers:
        try:
            versions = {
                line.partition("=")[2].strip()
                for line in (header.parent.parent / "library.properties").read_text(encoding="utf-8").splitlines()
                if line.startswith("version=")
            }
        except (OSError, UnicodeDecodeError):
            continue
        if versions == {_HUB75_VERSION}:
            return True
    return False


def _ensure_arduino_hub75_lib():
    """Install the pinned HUB75 DMA release the first time an Arduino CLI sketch includes it."""
    if _arduino_hub75_matches_pin():
        return 0
    rc = yield from _run_phase(
        f"install ESP32-HUB75-MatrixPanel-DMA {_HUB75_VERSION}",
        _ARDUINO_BASE + ["lib", "install", f"{_HUB75_ARDUINO_NAME}@{_HUB75_VERSION}", "--no-deps"],
    )
    if rc == _BUILD_CANCELLED:
        return rc
    if rc != 0:
        yield (
            f"[error] failed to install ESP32-HUB75-MatrixPanel-DMA {_HUB75_VERSION}. Check the network connection or run "
            f"'arduino-cli lib install \"{_HUB75_ARDUINO_NAME}@{_HUB75_VERSION}\" --no-deps' and try again.\n"
        )
        return rc
    return 0


def _ensure_arduino_irremote_lib():
    """Install the pinned release only when its configured checkout is missing."""
    if _arduino_irremote_matches_pin():
        return 0
    rc = yield from _run_phase(
        f"install Arduino-IRremote {_IRREMOTE_VERSION}",
        _ARDUINO_BASE + ["lib", "install", f"IRremote@{_IRREMOTE_VERSION}", "--no-deps"],
    )
    if rc == _BUILD_CANCELLED:
        return rc
    if rc != 0:
        yield (
            f"[error] failed to install Arduino-IRremote {_IRREMOTE_VERSION}. Check the network connection or run "
            f"'arduino-cli lib install IRremote@{_IRREMOTE_VERSION}' and try again.\n"
        )
        return rc
    return 0


def _vl53l0x_checkout_matches_pin(path: Path) -> bool:
    """True only for a complete checkout of the pinned Pololu VL53L0X release."""
    try:
        versions = {
            line.partition("=")[2].strip()
            for line in (path / "library.properties").read_text(encoding="utf-8").splitlines()
            if line.startswith("version=")
        }
    except (OSError, UnicodeDecodeError):
        return False
    return (path / "VL53L0X.h").is_file() and versions == {_VL53L0X_VERSION}


def _ensure_fbuild_vl53l0x_lib():
    """Vendor the pinned Pololu VL53L0X release the first time a sketch includes it."""
    if _vl53l0x_checkout_matches_pin(_FBUILD_VL53L0X_LIB_DIR):
        return
    yield f"\n=== vendoring Pololu VL53L0X {_VL53L0X_VERSION} (first laser-distance build only) ===\n"
    _FBUILD_VL53L0X_LIB_DIR.parent.mkdir(parents=True, exist_ok=True)
    if _FBUILD_VL53L0X_LIB_DIR.exists():
        _remove_build_cache_tree(_FBUILD_VL53L0X_LIB_DIR)
    rc = yield from _fetch_pinned_library(
        "Pololu VL53L0X", "https://github.com/pololu/vl53l0x-arduino.git", _VL53L0X_VERSION, _FBUILD_VL53L0X_LIB_DIR)
    if rc == _BUILD_CANCELLED:
        return rc
    if rc != 0 or not _vl53l0x_checkout_matches_pin(_FBUILD_VL53L0X_LIB_DIR):
        yield (
            f"[error] failed to vendor Pololu VL53L0X {_VL53L0X_VERSION}. "
            "Laser-distance sketches need that exact release.\n"
        )
        return rc or 1


def _ensure_arduino_vl53l0x_lib():
    """Ask arduino-cli for the same Pololu VL53L0X release fbuild vendors."""
    rc = yield from _run_phase(
        f"install Pololu VL53L0X {_VL53L0X_VERSION}",
        _ARDUINO_BASE + ["lib", "install", f"VL53L0X@{_VL53L0X_VERSION}", "--no-deps"],
    )
    if rc == _BUILD_CANCELLED:
        return rc
    if rc != 0:
        yield (
            f"[error] failed to install Pololu VL53L0X {_VL53L0X_VERSION}. Check the network connection or run "
            f"'arduino-cli lib install VL53L0X@{_VL53L0X_VERSION}' and try again.\n"
        )
        return rc
    return 0


def _vl53l1x_checkout_matches_pin(path: Path) -> bool:
    """True only for a complete checkout of the pinned Pololu VL53L1X release."""
    try:
        versions = {
            line.partition("=")[2].strip()
            for line in (path / "library.properties").read_text(encoding="utf-8").splitlines()
            if line.startswith("version=")
        }
    except (OSError, UnicodeDecodeError):
        return False
    return (path / "VL53L1X.h").is_file() and versions == {_VL53L1X_VERSION}


def _ensure_fbuild_vl53l1x_lib():
    """Vendor the pinned Pololu VL53L1X release the first time a sketch includes it."""
    if _vl53l1x_checkout_matches_pin(_FBUILD_VL53L1X_LIB_DIR):
        return
    yield f"\n=== vendoring Pololu VL53L1X {_VL53L1X_VERSION} (first VL53L1X build only) ===\n"
    _FBUILD_VL53L1X_LIB_DIR.parent.mkdir(parents=True, exist_ok=True)
    if _FBUILD_VL53L1X_LIB_DIR.exists():
        _remove_build_cache_tree(_FBUILD_VL53L1X_LIB_DIR)
    rc = yield from _fetch_pinned_library(
        "Pololu VL53L1X", "https://github.com/pololu/vl53l1x-arduino.git", _VL53L1X_VERSION, _FBUILD_VL53L1X_LIB_DIR)
    if rc == _BUILD_CANCELLED:
        return rc
    if rc != 0 or not _vl53l1x_checkout_matches_pin(_FBUILD_VL53L1X_LIB_DIR):
        yield (
            f"[error] failed to vendor Pololu VL53L1X {_VL53L1X_VERSION}. "
            "VL53L1X sketches need that exact release.\n"
        )
        return rc or 1


def _ensure_arduino_vl53l1x_lib():
    """Ask arduino-cli for the same Pololu VL53L1X release fbuild vendors."""
    rc = yield from _run_phase(
        f"install Pololu VL53L1X {_VL53L1X_VERSION}",
        _ARDUINO_BASE + ["lib", "install", f"VL53L1X@{_VL53L1X_VERSION}", "--no-deps"],
    )
    if rc == _BUILD_CANCELLED:
        return rc
    if rc != 0:
        yield (
            f"[error] failed to install Pololu VL53L1X {_VL53L1X_VERSION}. Check the network connection or run "
            f"'arduino-cli lib install VL53L1X@{_VL53L1X_VERSION}' and try again.\n"
        )
        return rc
    return 0


def _vl53l4cd_checkout_matches_pin(path: Path) -> bool:
    """True only for a complete checkout of the pinned Pololu VL53L4CD release."""
    try:
        versions = {
            line.partition("=")[2].strip()
            for line in (path / "library.properties").read_text(encoding="utf-8").splitlines()
            if line.startswith("version=")
        }
    except (OSError, UnicodeDecodeError):
        return False
    return (path / "src" / "VL53L4CD.h").is_file() and versions == {_VL53L4CD_VERSION}


def _ensure_fbuild_vl53l4cd_lib():
    """Vendor the pinned Pololu VL53L4CD release the first time a sketch includes it."""
    if _vl53l4cd_checkout_matches_pin(_FBUILD_VL53L4CD_LIB_DIR):
        return
    yield f"\n=== vendoring Pololu VL53L4CD {_VL53L4CD_VERSION} (first VL53L4CD build only) ===\n"
    _FBUILD_VL53L4CD_LIB_DIR.parent.mkdir(parents=True, exist_ok=True)
    if _FBUILD_VL53L4CD_LIB_DIR.exists():
        _remove_build_cache_tree(_FBUILD_VL53L4CD_LIB_DIR)
    rc = yield from _fetch_pinned_library(
        "Pololu VL53L4CD", "https://github.com/pololu/vl53l4cd-arduino.git", _VL53L4CD_VERSION, _FBUILD_VL53L4CD_LIB_DIR)
    if rc == _BUILD_CANCELLED:
        return rc
    if rc != 0 or not _vl53l4cd_checkout_matches_pin(_FBUILD_VL53L4CD_LIB_DIR):
        yield (
            f"[error] failed to vendor Pololu VL53L4CD {_VL53L4CD_VERSION}. "
            "VL53L4CD sketches need that exact release.\n"
        )
        return rc or 1


def _ensure_arduino_vl53l4cd_lib():
    """Ask arduino-cli for the same Pololu VL53L4CD release fbuild vendors."""
    rc = yield from _run_phase(
        f"install Pololu VL53L4CD {_VL53L4CD_VERSION}",
        _ARDUINO_BASE + ["lib", "install", f"VL53L4CD@{_VL53L4CD_VERSION}", "--no-deps"],
    )
    if rc == _BUILD_CANCELLED:
        return rc
    if rc != 0:
        yield (
            f"[error] failed to install Pololu VL53L4CD {_VL53L4CD_VERSION}. Check the network connection or run "
            f"'arduino-cli lib install VL53L4CD@{_VL53L4CD_VERSION}' and try again.\n"
        )
        return rc
    return 0


_arduino_lvgl_lib_ready = False


def _ensure_arduino_lvgl_lib():
    """Ask arduino-cli for the same exact LVGL release used by fbuild."""
    global _arduino_lvgl_lib_ready
    if _arduino_lvgl_lib_ready:
        return 0
    rc = yield from _run_phase(
        f"install LVGL {_LVGL_VERSION}",
        _ARDUINO_BASE + ["lib", "install", f"lvgl@{_LVGL_VERSION}", "--no-deps"],
    )
    if rc == _BUILD_CANCELLED:
        return rc
    if rc != 0:
        yield (
            f"[error] failed to install LVGL {_LVGL_VERSION}. Check the network connection or run "
            f"'arduino-cli lib install lvgl@{_LVGL_VERSION}' and try again.\n"
        )
        return rc
    _arduino_lvgl_lib_ready = True
    return 0


# A header the frontend sends beside the sketch (a show's one file per pattern):
# one plain path segment, so nothing it names can leave the sketch folder.
_SKETCH_FILE_NAME = re.compile(r"^[A-Za-z0-9_][A-Za-z0-9_-]*\.h$")
# Which sibling files the last build wrote into a sketch folder, so the next
# one can remove the ones it no longer sends without touching anything else
# there (lv_conf.h, the .ino, a user's stray file).
_SKETCH_FILES_MANIFEST = ".fls-files"


def _sketch_files_from(raw) -> dict[str, str]:
    """Validate the request's sibling files. Raises ValueError on a name that is
    not a plain header name or content that is not text."""
    if raw is None:
        return {}
    if not isinstance(raw, dict):
        raise ValueError("files must be an object of name to text")
    files: dict[str, str] = {}
    for name, text in raw.items():
        if not isinstance(name, str) or not _SKETCH_FILE_NAME.match(name):
            raise ValueError(f"not a sketch file name: {name!r}")
        if not isinstance(text, str):
            raise ValueError(f"file {name} is not text")
        files[name] = text
    return files


def _write_sketch_files(folder: Path, files: dict[str, str]) -> None:
    """Write the sibling files into `folder`, removing the ones a previous build
    wrote there that this one does not send. Each goes through
    `_write_if_changed`, for the same mtime reason as the sketch itself."""
    manifest = folder / _SKETCH_FILES_MANIFEST
    previous = manifest.read_text(encoding="utf-8").split() if manifest.exists() else []
    for stale in previous:
        if stale not in files and _SKETCH_FILE_NAME.match(stale):
            (folder / stale).unlink(missing_ok=True)
    for name, text in files.items():
        _write_if_changed(folder / name, text)
    names = "".join(f"{name}\n" for name in sorted(files))
    if names:
        _write_if_changed(manifest, names)
    elif manifest.exists():
        manifest.unlink()


# Cores whose `Serial` is defined in a library rather than in the core: the
# Adafruit nRF52 core and Seeed's fork of it keep it in Adafruit TinyUSB.
# Arduino CLI links a library only when a sketch file includes it, and FastLED
# reaches `Serial` from every sketch, so one that never includes the library
# stops at `undefined reference to 'Serial'`. fbuild links it unasked.
_SERIAL_LIBRARY_CORES = ("adafruit:nrf52:", "Seeeduino:nrf52:")
_SERIAL_LIBRARY_SOURCE = "fls_core_serial.cpp"
_SERIAL_LIBRARY_TEXT = (
    "// Written by the Design Studio helper for Arduino CLI. This core defines\n"
    "// `Serial` in its TinyUSB library, which is linked only when a sketch file\n"
    "// includes it.\n"
    "#ifdef USE_TINYUSB\n"
    "#include <Adafruit_TinyUSB.h>\n"
    "#endif\n"
)


def _sync_serial_library_source(folder: Path, fqbn: str) -> None:
    """Keep the file that links a core's `Serial` library beside the sketch on
    the cores that need it, and remove it on every other: a sketch folder is
    reused when the board changes, and no other core has the header."""
    source = folder / _SERIAL_LIBRARY_SOURCE
    if fqbn.startswith(_SERIAL_LIBRARY_CORES):
        _write_if_changed(source, _SERIAL_LIBRARY_TEXT)
    else:
        source.unlink(missing_ok=True)


def _write_fbuild_main(ino: str, files: dict[str, str] | None = None) -> None:
    # fbuild <= 2.5.15 preprocessed `.ino` into `main.ino.cpp`, auto-inserting
    # function prototypes *before* any user #includes — that broke FastLED-typed
    # helpers such as `CRGB kelvinToRGB(...)` because `CRGB` was still unknown at
    # that point. We worked around it by writing a plain `.cpp` to sidestep
    # Arduino sketch preprocessing entirely. fbuild 2.5.16 fixed the root cause
    # (FastLED/fbuild#1275: sketch #includes are now hoisted into the prelude
    # ahead of the generated prototypes), so plain `.ino` generation is restored
    # here — requirements.txt/constraints.txt pin fbuild>=2.5.16.
    #
    # Written only when the sketch actually differs (see `_write_if_changed`):
    # this is the project's largest translation unit, and touching it for an
    # identical re-upload cost a full recompile and relink of a firmware image
    # that was already sitting there.
    _write_if_changed(_FBUILD_SRC_DIR / "main.ino", ino)
    _write_sketch_files(_FBUILD_SRC_DIR, files or {})
    old_cpp = _FBUILD_SRC_DIR / "main.cpp"
    if old_cpp.exists():
        old_cpp.unlink()

# Force UTF-8 across the ESP32 toolchain — its bundled Python (esptool, ...)
# prints build output through the locale codec (cp1252 on Windows) and dies with
# UnicodeEncodeError on the first non-cp1252 character.
_TOOLCHAIN_ENV = {**os.environ, "PYTHONUTF8": "1", "PYTHONIOENCODING": "utf-8"}

# fbuild otherwise provisions its own esptool for every ESP32 build, from a
# source archive it installs with `uv`, which a clean machine does not have:
# the first build on a fresh Windows account failed there (clean-machine smoke
# test, 2026-11-22). `FBUILD_ESPTOOL_PATH` is fbuild's documented override and
# the one variable its daemon keeps through its environment reset; it names the
# pinned esptool this helper already uploads with. A value the user set wins.
if _ESPTOOL_BIN and not os.environ.get("FBUILD_ESPTOOL_PATH", "").strip():
    _TOOLCHAIN_ENV["FBUILD_ESPTOOL_PATH"] = _ESPTOOL_BIN


# fbuild and its daemon talk over localhost. With a proxy in the environment and
# no exception for localhost, fbuild sent those calls to the proxy and every
# build stopped on "daemon did not become healthy". Only the tools get this: in
# this process it would make urllib ignore the system's own proxy settings.
def _with_localhost_exception(value: str) -> str:
    names = [name.strip() for name in value.split(",") if name.strip()]
    if "*" in names:
        return value
    return ",".join([*names, *(name for name in ("localhost", "127.0.0.1", "::1") if name not in names)])


_NO_PROXY = _with_localhost_exception(os.environ.get("no_proxy") or os.environ.get("NO_PROXY") or "")
_TOOLCHAIN_ENV.update(NO_PROXY=_NO_PROXY, no_proxy=_NO_PROXY)


# The build currently running, so a user who picked the wrong board can stop it
# instead of waiting out a compile they no longer want.
#
# Cancelling has to happen *here*, not by dropping the HTTP stream: the build
# runs inside a generator that holds `_fbuild_build_lock`, and abandoning it
# client-side leaves that lock held by a suspended generator with no subprocess
# to blame — the exact abandoned-holder case the lock's stale-reclaim exists to
# survive, which would then stall every later build for `_FBUILD_LOCK_STALE_S`.
# Killing the process makes `_run_phase` return normally, so the generator
# unwinds through its own `finally`: lock released, stashed libraries restored.
# Re-entrant: the collector can close an abandoned build's generator on a
# thread that already holds this lock, and that cleanup takes it again. Code
# that reads `_active_builds` under it reads a copy, as the same cleanup
# removes an entry.
_active_build_lock = threading.RLock()
_BUILD_CANCELLED = -130
_build_context = threading.local()
_active_builds: list[_BuildRun] = []


class _BuildRun:
    def __init__(self, background=False):
        self.background = background
        self.cancelled = False
        self.proc = None
        # When the run began: `_reports_total_time` clocks from here, so a wait
        # for the build lock taken before the compile generator counts.
        self.started_at = time.monotonic()
        # True while the run's generator is executing inside a `next()`, and
        # when it last went back to its consumer. `_FbuildBuildLock` reads
        # these to tell a live holder from an abandoned one.
        self.executing = False
        self.suspended_at = self.started_at
        self.finished = False
        # Called by Cancel for work that is not a subprocess (an SD transfer
        # blocked reading the serial port), so it stops now, not at a timeout.
        self.on_cancel: Callable[[], None] | None = None
        # A build lock token taken before the compile generator ran, handed
        # over to it (`firmware._compile_upload_in_workspace`).
        self.held_build_token: int | None = None
        # Set once the browser reading this run's stream has gone. The run is
        # created inside the stream's first `next()`, so the event is in reach.
        self.abandoned_event: threading.Event | None = getattr(_build_context, "abandoned", None)
        # While an arduino-cli compile runs (`_marked_compile`): its marker,
        # and, when it can be stopped safely, the (sketch folder, board) it is
        # building.
        self.marker: compile_marker.CompileMarker | None = None
        self.compile_target: tuple[str, str] | None = None

    @property
    def abandoned(self) -> bool:
        return self.abandoned_event is not None and self.abandoned_event.is_set()


def _build_was_cancelled() -> bool:
    run = getattr(_build_context, "run", None)
    return bool(run and run.cancelled)


def _build_was_abandoned() -> bool:
    """True once the browser that asked for this stream has gone
    (`firmware._BuildStreamingResponse`). A tool already running is left to
    finish, because an interrupted flash leaves a broken app. Nothing further
    is started or waited for. The one exception is an arduino-cli compile that
    a build for something else is queued behind (`_stop_abandoned_compile`)."""
    abandoned = getattr(_build_context, "abandoned", None)
    return abandoned is not None and abandoned.is_set()


def _background_build(function):
    """Capacity checks share the engines but never own the upload's Cancel
    button; they have their own (`_cancel_active_build(background=True)`)."""
    @functools.wraps(function)
    def wrapped(*args, **kwargs):
        previous = getattr(_build_context, "background", False)
        _build_context.background = True
        try:
            return function(*args, **kwargs)
        finally:
            _build_context.background = previous
    return wrapped


def _stop_build_process(proc) -> None:
    """Stop a build tool and everything it started. On Windows `taskkill /T`
    takes the tree; elsewhere `_run_phase` starts each tool as the leader of
    its own process group (`new_process_group`), so the group is signalled,
    compilers included. Terminating the parent alone left them running."""
    if sys.platform == "win32":
        subprocess.run(["taskkill", "/T", "/F", "/PID", str(proc.pid)],
                       capture_output=True, check=False, creationflags=NO_CONSOLE_WINDOW)
        return
    try:
        os.killpg(proc.pid, signal.SIGTERM)
    except (OSError, AttributeError):
        # Already gone, or not a group leader (a process started elsewhere).
        proc.terminate()


def _kill_tool(proc, marker: compile_marker.CompileMarker | None) -> None:
    """`_stop_build_process`, noting that a marked compile did not end by
    itself, so what it wrote gets swept."""
    if marker is not None:
        marker.killed = True
    _stop_build_process(proc)


def _arduino_cache_roots() -> tuple[list[Path], bool]:
    """Where an arduino-cli compile may write (`compile_marker.cache_roots`),
    and whether the CLI said which folder it is configured to use."""
    configured, known = None, False
    try:
        payload = arduino_cli_json(["config", "dump"], timeout=10)
        if isinstance(payload, dict):
            config = payload.get("config", payload)
            if isinstance(config, dict):
                known = True
                cache = config.get("build_cache")
                if isinstance(cache, dict) and isinstance(cache.get("path"), str):
                    configured = cache["path"].strip() or None
    except (OSError, subprocess.SubprocessError, ValueError):
        pass  # the default folders are still swept
    return compile_marker.cache_roots(configured), known


def sweep_interrupted_compiles() -> tuple[int, int]:
    """Delete what killed compiles left half written. Never raises for a file
    that will not go; its marker stays for the next try."""
    return compile_marker.sweep(_COMPILE_MARKER_DIR)


@contextlib.contextmanager
def _marked_compile(sketch_dir: Path, fqbn: str):
    """Around one arduino-cli compile: sweep after earlier interrupted ones,
    keep a marker while this one runs, and sweep again if it was killed. The
    caller holds the build lock throughout."""
    run: _BuildRun = _build_context.run
    sweep_interrupted_compiles()
    roots, known = _arduino_cache_roots()
    marker = compile_marker.arm(_COMPILE_MARKER_DIR, roots, sketch_dir)
    with _active_build_lock:
        run.marker = marker
        # Not offered for stopping unless the sweep can reach what it writes.
        run.compile_target = (str(sketch_dir), fqbn) if marker and known else None
    try:
        yield
    finally:
        with _active_build_lock:
            run.marker = run.compile_target = None
        if marker is not None:
            if marker.killed:
                marker.release()
                sweep_interrupted_compiles()
            else:
                marker.discard()


def _stop_abandoned_compile(target: tuple[str, str]) -> str:
    """For a build queued behind one whose browser has gone. Stops that build's
    compile, unless it is for the same sketch folder and board as `target`,
    when finishing it is the quickest way there. Returns "stopped", "same", or
    "running" for anything else it may be doing (a flash above all), which is
    never stopped."""
    run = _fbuild_build_lock.abandoned_holder()
    if run is None:
        return "running"
    with _active_build_lock:
        building = run.compile_target
        if building is None:
            return "running"
        if run.cancelled:
            return "stopped"
        if building == target:
            return "same"
        run.cancelled = True
        proc, marker = run.proc, run.marker
    try:
        if proc is not None and proc.poll() is None:
            _kill_tool(proc, marker)
    except Exception:  # noqa: BLE001 — the flag is set; it stops at its next check
        pass
    return "stopped"


def _stop_abandoned_run(run: _BuildRun) -> None:
    """A reclaimed lock's old holder: cancel it, so it stops at its next
    check instead of resuming into the new holder's build, and stop its
    process if it left one running."""
    with _active_build_lock:
        run.cancelled = True
        proc, marker = run.proc, run.marker
    try:
        if proc is not None and proc.poll() is None:
            _kill_tool(proc, marker)
            if marker is not None:
                # This run may never resume, so free its marker for the new
                # holder to sweep, once the compiler has really gone.
                proc.wait(timeout=10)
                marker.release()
    except Exception:  # noqa: BLE001 — best effort; the lock is already reclaimed
        pass


def _stop_active_build_processes() -> None:
    """At helper exit, stop every build tool still running. A tool in its own
    process group no longer hears the terminal's Ctrl-C, and an orphaned
    compile would overlap the next helper's build in the shared caches.

    A compile killed here is swept at once if it dies in time; its marker
    makes the next start do it otherwise."""
    with _active_build_lock:
        running = [(run.proc, run.marker) for run in list(_active_builds) if run.proc is not None]
    stopped: list[compile_marker.CompileMarker] = []
    for proc, marker in running:
        try:
            if proc.poll() is None:
                _kill_tool(proc, marker)
                if marker is not None:
                    proc.wait(timeout=10)
                    marker.release()
                    stopped.append(marker)
        except Exception:  # noqa: BLE001 — exiting; nothing to report to
            pass
    if stopped:
        try:
            sweep_interrupted_compiles()
        except Exception:  # noqa: BLE001 — the next start sweeps
            pass


atexit.register(_stop_active_build_processes)


def user_run_active() -> bool:
    """True while a compile, upload or card transfer the user started is still
    running. The desktop window asks before closing over one."""
    with _active_build_lock:
        return any(not run.background and not run.finished and not run.cancelled
                   for run in list(_active_builds))


_FBUILD_DAEMON_PID = re.compile(r"PID:\s*(\d+)")


def _stop_fbuild_daemon() -> None:
    """Stop fbuild's daemon and everything it is running. Cancel kills only the
    `fbuild` client; the daemon outlives it and keeps compiling (or flashing)
    for the cancelled build. On Windows its whole process tree goes, compilers
    included, because a daemon stopped alone leaves its compilers running.
    The next build starts a fresh daemon. Best effort: never raises."""
    if not _FBUILD_BIN:
        return
    try:
        status = subprocess.run(
            [_FBUILD_BIN, "daemon", "status"], capture_output=True, text=True, timeout=15,
            env=_TOOLCHAIN_ENV, cwd=_FBUILD_PROJECT_DIR, creationflags=NO_CONSOLE_WINDOW,
        )
        found = _FBUILD_DAEMON_PID.search(status.stdout + status.stderr)
        if sys.platform == "win32" and found:
            subprocess.run(["taskkill", "/T", "/F", "/PID", found.group(1)],
                           capture_output=True, check=False, timeout=15, creationflags=NO_CONSOLE_WINDOW)
        else:
            subprocess.run([_FBUILD_BIN, "daemon", "stop"], capture_output=True, timeout=30,
                           env=_TOOLCHAIN_ENV, cwd=_FBUILD_PROJECT_DIR, creationflags=NO_CONSOLE_WINDOW)
    except (OSError, subprocess.SubprocessError):
        pass


def _cancel_active_build(background: bool = False) -> bool:
    """Stop the running build. True if there was one to stop.

    `background` picks which kind: the upload's Cancel stops a foreground
    build and never a capacity check running beside it, and the check's own
    Cancel stops only the check.

    The whole tree, not just the front-end: fbuild delegates the compile to a
    long-lived `fbuild-daemon` child, so terminating the parent alone leaves the
    work running and the log silent.
    """
    with _active_build_lock:
        run = next((run for run in reversed(list(_active_builds))
                    if run.background == background and not run.cancelled), None)
        if run is None:
            return False
        run.cancelled = True
        proc, marker = run.proc, run.marker
        on_cancel = run.on_cancel
    # A build queued for the lock stops waiting now, not at its next poll.
    _fbuild_build_lock.wake()
    if on_cancel is not None:
        try:
            on_cancel()
        except Exception:  # noqa: BLE001 — the flag is set; the run stops at its next check
            pass
    try:
        if proc is not None and proc.poll() is None:
            _kill_tool(proc, marker)
    except Exception:
        return False
    return True


def _iter_stream_lines(stream):
    """Yield a subprocess's output as lines, treating a bare CR as a break.

    Build tools draw progress in place, with a carriage return and no newline:
    esptool's `Writing at 0x0001a000... (42 %)`, git clone's `Receiving
    objects:  61%`. Iterating the pipe by newline holds every one of those in
    the buffer until the tool finally emits one — so a flash sat at "Starting…"
    or one stale percentage and then jumped to 100% in a single burst at the
    end, and a clone said nothing at all for its whole duration.

    Read in chunks off the raw pipe rather than through a text wrapper, so a
    chunk surfaces as soon as the OS has it instead of when a line completes.
    """
    decoder = codecs.getincrementaldecoder("utf-8")(errors="replace")
    pending = ""
    while True:
        chunk = stream.read(4096)
        if not chunk:
            break
        pending += decoder.decode(chunk)
        while True:
            cr, lf = pending.find("\r"), pending.find("\n")
            if cr < 0 and lf < 0:
                break
            index = min(position for position in (cr, lf) if position >= 0)
            segment = pending[:index]
            broke_on_return = pending[index] == "\r"
            # CRLF is one break, not two.
            width = 2 if broke_on_return and pending[index + 1:index + 2] == "\n" else 1
            pending = pending[index + width:]
            # A bare CR with nothing before it is a tool repositioning the
            # cursor, not a blank line worth logging. A real newline is.
            if segment or not broke_on_return:
                yield segment + "\n"
    pending += decoder.decode(b"", final=True)
    if pending:
        yield pending + "\n"


def _format_duration(seconds: float) -> str:
    """Elapsed wall-clock the way a person would say it: `8.4s`, `1m 04s`,
    `1h 02m 03s`. Sub-minute keeps a decimal (the difference between a 2s and a
    9s flash is worth seeing); above that the seconds are padded, so successive
    runs line up against each other in the log."""
    if seconds < 60:
        return f"{seconds:.1f}s"
    minutes, secs = divmod(int(round(seconds)), 60)
    if minutes < 60:
        return f"{minutes}m {secs:02d}s"
    hours, minutes = divmod(minutes, 60)
    return f"{hours}h {minutes:02d}m {secs:02d}s"


def _with_build_run(function):
    """Keep one cancellation token across phases and streaming worker changes."""
    @functools.wraps(function)
    def wrapped(*args, **kwargs):
        if getattr(_build_context, "run", None) is not None:
            return (yield from function(*args, **kwargs))
        run = _BuildRun(getattr(_build_context, "background", False))
        generator = function(*args, **kwargs)
        with _active_build_lock:
            _active_builds.append(run)
        try:
            while True:
                previous = getattr(_build_context, "run", None)
                _build_context.run = run
                run.executing = True
                try:
                    line = next(generator)
                except StopIteration as result:
                    return result.value
                finally:
                    run.suspended_at = time.monotonic()
                    run.executing = False
                    _build_context.run = previous
                yield line
        finally:
            previous = getattr(_build_context, "run", None)
            _build_context.run = run
            run.executing = True
            try:
                generator.close()
            finally:
                run.executing = False
                run.finished = True
                _build_context.run = previous
                with _active_build_lock:
                    _active_builds.remove(run)
    return wrapped


def _reports_total_time(compile_upload):
    """Wrap a compile/upload generator so every run ends with one
    `[time] total ...` line, whichever engine ran it.

    Both engines already time their own phases in `_run_phase`, but the number
    people ask for is the whole thing, and neither tool prints it. Wrapping
    here rather than emitting at each `return` is what keeps the two paths from
    drifting: the fbuild path alone has seven exits (lock timeout, no board
    mapping, overflow, compile failure, compile-only, deploy, engine gap), and
    any one left un-instrumented would be a run that silently reported no time.

    The clock starts before the fbuild build lock is acquired, so a build that
    spent two minutes queued behind another says so -- that wait is part of
    what the user sat through. `busy` is the one phase with nothing to report:
    it never compiled or flashed anything, and a duration printed beside
    "DID NOT RUN" would read as a build that took that long."""
    @functools.wraps(compile_upload)
    @_with_build_run
    def timed(*args, **kwargs):
        # The run's own start: a caller that queued for the lock before this
        # generator began (`firmware._compile_upload_in_workspace`) shares it.
        started = _build_context.run.started_at
        rc, phase = yield from compile_upload(*args, **kwargs)
        if _build_was_cancelled():
            rc = _BUILD_CANCELLED
        if phase != "busy":
            yield f"  [time] total {_format_duration(time.monotonic() - started)}\n"
        return rc, phase
    return timed


def _missing_engine(label, engine, hint):
    """Refuse a build whose engine binary is not installed.

    Every HTTP entry point checks this and answers 400, but the two compile
    generators are also called directly — `scripts/compile-fixtures/compile-display-smoke.py`
    runs the display fixture matrix through them — and neither checked. fbuild
    was the worse of the two: `_FBUILD_BIN` is None, so building its argument
    list raised `TypeError: sequence item 0: expected str instance, NoneType
    found` from inside `_run_phase`, a stack trace where a sentence belongs.
    arduino-cli degraded to `_ARDUINO_BASE == []` and reported "failed to
    launch compile", naming the subcommand as though it were the program.

    Yields the same `=== ✗ label: … ===` shape as the other refusals in this
    module and returns the (rc, phase) pair callers expect, so nothing reached
    the board and the caller can say so.
    """
    yield f"\n=== ✗ {label}: {engine} was not found ===\n"
    yield f"  {hint}\n"
    yield "  Nothing was compiled or sent to the board.\n"
    return -1, "compile"


@_with_build_run
def _run_phase(label, args, sink=None, cwd=None, tool_env=None):
    """Run one build-tool phase (arduino-cli or fbuild), yielding its output
    lines; returns the exit code. If `sink` (a list) is given, each output line
    is also appended to it so the caller can inspect the phase output (e.g. to
    parse the flash/RAM size report)."""
    run = _build_context.run
    if run.cancelled or _build_was_abandoned():
        yield "\n*** CANCELLED *** Stopped at your request.\n"
        return _BUILD_CANCELLED
    # A None here means an engine binary went unresolved upstream. Report it as
    # a launch failure rather than raising out of the generator mid-stream: the
    # caller is streaming this to a log or the Output console, and a TypeError
    # there loses both the run and the reason for it.
    if not args or args[0] is None:
        yield f"[error] {label}: no build tool to run — the engine binary was not found\n"
        return -1
    yield f"\n=== {label} ===\n$ {' '.join(str(arg) for arg in args)}\n"
    if run.cancelled or _build_was_abandoned():
        yield "\n*** CANCELLED *** Stopped at your request.\n"
        return _BUILD_CANCELLED
    started = time.monotonic()
    try:
        proc = subprocess.Popen(
            args, stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
            bufsize=0,
            env=tool_env if tool_env is not None else _TOOLCHAIN_ENV,
            cwd=cwd,
            creationflags=NO_CONSOLE_WINDOW,
            **new_process_group(),
        )
    except Exception as e:
        yield f"[error] failed to launch {args[0]}: {e}\n"
        return -1
    with _active_build_lock:
        run.proc = proc
        cancelled, marker = run.cancelled, run.marker
    if cancelled:
        _kill_tool(proc, marker)
    try:
        for line in _iter_stream_lines(proc.stdout):
            if sink is not None:
                sink.append(line)
            # Evidence that this build is alive. Only a running holder reaches here,
            # so a generator abandoned mid-stream stops stamping and eventually
            # becomes reclaimable — see `_FbuildBuildLock`. A no-op for the
            # arduino-cli path, which shares this helper but holds no lock.
            _fbuild_build_lock.touch()
            yield line
        proc.wait()
    finally:
        with _active_build_lock:
            run.proc = None
        if proc.poll() is None:
            _kill_tool(proc, marker)
            proc.wait()
    elapsed = time.monotonic() - started
    if run.cancelled:
        # Said before the exit code, and in a form `parseStatus` checks first:
        # a killed process exits non-zero, and reporting that as a build failure
        # would send the user looking for a fault in a graph they simply changed
        # their mind about.
        yield "\n*** CANCELLED *** Stopped at your request.\n"
        return _BUILD_CANCELLED
    yield f"[{label} exit code: {proc.returncode} · {_format_duration(elapsed)}]\n"
    return proc.returncode


@router.get("/api/engine")
def get_engine():
    return {"ok": True, "engine": _active_engine(), "fbuild": bool(_FBUILD_BIN), "arduinoCli": bool(_ARDUINO_CLI)}


@router.post("/api/engine")
def set_engine(payload: dict = Body(...)):
    """Persist a build-engine preference. Body: {"engine": "fbuild" | "arduino-cli"}."""
    engine = (payload.get("engine") or "").strip()
    if engine not in ("fbuild", "arduino-cli"):
        return JSONResponse({"ok": False, "error": "engine must be 'fbuild' or 'arduino-cli'"}, status_code=400)
    cfg = _load_config()
    cfg["engine"] = engine
    _save_config(cfg)
    return {"ok": True, "engine": _active_engine()}


# ── arduino-cli management ────────────────────────────────────────────────────
# The only basenames `/api/arduino-cli/locate` will run.
_ARDUINO_CLI_NAMES = {"arduino-cli", "arduino-cli.exe"}


@router.post("/api/arduino-cli/locate")
def locate_cli(payload: dict = Body(...)):
    """Point the helper at a user-supplied arduino-cli binary and persist it.

    Body: {"path": "C:/tools/arduino-cli.exe"}. Validated by running `version`.
    Only a file actually named `arduino-cli` (or `arduino-cli.exe`) is run:
    the helper trusts every localhost origin, so this must never become a
    way to execute an arbitrary program with a `version` argument.
    """
    path = (payload.get("path") or "").strip().strip('"')
    if not path or not Path(path).is_file():
        return JSONResponse({"ok": False, "error": "no file at that path"}, status_code=400)
    if Path(path).name.lower() not in _ARDUINO_CLI_NAMES:
        return JSONResponse(
            {"ok": False, "error": "expected an arduino-cli or arduino-cli.exe binary"},
            status_code=400,
        )
    try:
        proc = subprocess.run([path, "version"], capture_output=True, text=True, timeout=20, creationflags=NO_CONSOLE_WINDOW)
        if proc.returncode != 0:
            raise RuntimeError(proc.stderr.strip() or "non-zero exit")
    except Exception as e:
        return JSONResponse({"ok": False, "error": f"not a working arduino-cli: {e}"}, status_code=400)
    cfg = _load_config()
    cfg["arduinoCli"] = path
    _save_config(cfg)
    _refresh_cli()
    return {"ok": True, "version": (proc.stdout or "").strip()}


# The arduino-cli release the Install button fetches, and the SHA-256 of each
# archive from that release's own checksum file
# (https://downloads.arduino.cc/arduino-cli/<version>-checksums.txt). The
# download is run as a program, so it is checked against these before it is
# unpacked. Moving to a newer release means changing both together.
_ARDUINO_CLI_VERSION = "1.5.1"
_ARDUINO_CLI_SHA256 = {
    "Windows_64bit.zip": "fabe42e0eb04d00e776a66178299ff95a46c623dbc260f997e58fd514853dd40",
    "Linux_64bit.tar.gz": "28a8e119c498a25607821c36cb2dc49e8463941b261a0d99091baa7bc692dd2b",
    "Linux_ARM64.tar.gz": "1e69e077479f300614d4551334e0a33f08ee40b04315d83b8e7e0e94f0d0ee62",
    "macOS_64bit.tar.gz": "c982e940027996bea9901050e95fae99c59c1dcfee54beedecaf28141e7bf2e7",
    "macOS_ARM64.tar.gz": "cb952e8c1621c95ef5f1d17831c945e3d0ec5973f89c557a7ec8feb9c4f7d4c9",
}


def _cli_asset() -> tuple[str, str, str] | None:
    """(asset-name, archive-ext, binary-name) for this OS/arch, or None."""
    sys_, mach = platform.system(), platform.machine().lower()
    if sys_ == "Windows":
        return ("Windows_64bit", "zip", "arduino-cli.exe")
    if sys_ == "Linux":
        arch = "ARM64" if mach in ("aarch64", "arm64") else "64bit"
        return (f"Linux_{arch}", "tar.gz", "arduino-cli")
    if sys_ == "Darwin":
        arch = "ARM64" if mach in ("aarch64", "arm64") else "64bit"
        return (f"macOS_{arch}", "tar.gz", "arduino-cli")
    return None


@router.post("/api/arduino-cli/install")
def install_cli():
    """Download the official arduino-cli binary into backend/bin and use it.
    Streams progress as text."""
    asset = _cli_asset()

    def stream():
        if not asset:
            yield f"[error] no arduino-cli build for {platform.system()}/{platform.machine()}\n"
            return
        name, ext, binary = asset
        url = f"https://downloads.arduino.cc/arduino-cli/arduino-cli_{_ARDUINO_CLI_VERSION}_{name}.{ext}"
        yield f"Downloading {url}\n"
        try:
            with urllib.request.urlopen(url, timeout=60) as resp:
                total = int(resp.headers.get("Content-Length") or 0)
                buf = io.BytesIO()
                read = 0
                last = -1
                while True:
                    chunk = resp.read(64 * 1024)
                    if not chunk:
                        break
                    buf.write(chunk)
                    read += len(chunk)
                    if total:
                        pct = read * 100 // total
                        if pct != last and pct % 10 == 0:
                            last = pct
                            yield f"  …{pct}%\n"
                buf.seek(0)
        except Exception as e:
            yield f"[error] download failed: {e}\n"
            return
        if hashlib.sha256(buf.getvalue()).hexdigest() != _ARDUINO_CLI_SHA256.get(f"{name}.{ext}"):
            yield "[error] the download does not match the published arduino-cli release; nothing was installed\n"
            return

        yield "Extracting…\n"
        try:
            _BIN_DIR.mkdir(parents=True, exist_ok=True)
            dest = _BIN_DIR / binary
            if ext == "zip":
                with zipfile.ZipFile(buf) as zf:
                    member = next(m for m in zf.namelist() if m.endswith(binary))
                    dest.write_bytes(zf.read(member))
            else:
                with tarfile.open(fileobj=buf, mode="r:gz") as tf:
                    member = next(m for m in tf.getmembers() if m.name.endswith(binary))
                    src = tf.extractfile(member)
                    dest.write_bytes(src.read() if src else b"")
            if os.name != "nt":
                dest.chmod(0o755)
        except Exception as e:
            yield f"[error] extract failed: {e}\n"
            return

        cfg = _load_config()
        cfg["arduinoCli"] = str(dest)
        _save_config(cfg)
        _refresh_cli()
        # Initialise a config so cores/libs can be installed afterwards.
        try:
            subprocess.run(_ARDUINO_BASE + ["config", "init"], capture_output=True, text=True, timeout=30, creationflags=NO_CONSOLE_WINDOW)
        except Exception:
            pass
        yield f"arduino-cli installed at {dest}\n"

    return StreamingResponse(stream(), media_type="text/plain")


@router.get("/api/cores")
def cores():
    """List installed board cores (so the board manager can show status)."""
    if not _ARDUINO_CLI:
        return {"ok": False, "cores": []}
    try:
        data = arduino_cli_json(["core", "list"], timeout=30)
    except Exception as e:
        return {"ok": False, "error": str(e), "cores": []}
    # arduino-cli 1.x: {"platforms": [{"id": ...}]}; older: a bare list.
    items = data.get("platforms", data) if isinstance(data, dict) else data
    ids = [p.get("id") for p in (items or []) if isinstance(p, dict) and p.get("id")]
    return {"ok": True, "cores": ids}


@router.post("/api/core/install")
def core_install(payload: dict = Body(...)):
    """Install a board core (and the FastLED lib), streaming progress as text.

    Body: {"core": "esp32:esp32", "url": "..."}. For third-party cores the
    matching board-manager URL is registered first — either the built-in
    `_CORE_URLS` mapping, or an explicit `url` (a user-added custom board).
    """
    if not _ARDUINO_CLI:
        return JSONResponse({"ok": False, "error": "arduino-cli not found"}, status_code=400)
    core = (payload.get("core") or "").strip()
    if not core:
        return JSONResponse({"ok": False, "error": "no core given"}, status_code=400)
    url = (payload.get("url") or "").strip() or _CORE_URLS.get(core)

    # One run for all the phases, so Cancel stops the install and not one step.
    @_with_build_run
    def stream():
        shortfall = _core_install_space_shortfall(core)
        if shortfall:
            yield shortfall
            yield f"\n*** {core} not installed: not enough disk space ***\n"
            return
        if url:
            rc = yield from _run_phase(
                "register board URL",
                _ARDUINO_BASE + ["config", "add", "board_manager.additional_urls", url],
            )
            if rc == _BUILD_CANCELLED:
                return
        rc = yield from _run_phase("update index", _ARDUINO_BASE + ["core", "update-index"])
        if rc == _BUILD_CANCELLED:
            return
        for wanted in filter(None, (_CORE_NEEDS.get(core), core)):
            rc = yield from _run_phase(f"install {wanted}", _ARDUINO_BASE + ["core", "install", _core_spec(wanted)])
            if rc != 0:
                break
        if rc == _BUILD_CANCELLED:
            return
        # The `***` lines are what the browser reads to report a failed run.
        if rc != 0:
            yield f"\n*** core install failed (exit {rc}) ***\n"
            return
        library_rc = yield from _ensure_arduino_fastled_lib()
        if library_rc == _BUILD_CANCELLED:
            return
        if library_rc:
            yield f"\n*** FastLED library install failed (exit {library_rc}) ***\n"
        else:
            yield f"\n{core} ready.\n"

    return StreamingResponse(stream(), media_type="text/plain")


@router.post("/api/core/updates")
def core_updates(payload: dict = Body(default={})):
    """Check installed board cores for available updates.

    Body: {"urls": ["..."]} — optional extra board-manager URLs (e.g. custom
    boards added via the UI) to register before refreshing the index, so a
    freshly-added board's updates are visible even after a config reset.
    Returns {"ok": true, "updates": [{"core", "installed", "latest"}]}.
    """
    if not _ARDUINO_CLI:
        return JSONResponse({"ok": False, "error": "arduino-cli not found", "updates": []}, status_code=400)
    urls = [u.strip() for u in (payload.get("urls") or []) if isinstance(u, str) and u.strip()]
    for url in urls:
        try:
            subprocess.run(
                _ARDUINO_BASE + ["config", "add", "board_manager.additional_urls", url],
                capture_output=True, text=True, timeout=15, env=_TOOLCHAIN_ENV,
                creationflags=NO_CONSOLE_WINDOW,
            )
        except Exception:
            pass
    try:
        subprocess.run(
            _ARDUINO_BASE + ["core", "update-index"],
            capture_output=True, text=True, timeout=60, env=_TOOLCHAIN_ENV,
            creationflags=NO_CONSOLE_WINDOW,
        )
    except Exception:
        pass
    try:
        cores = _installed_cores()
    except Exception as e:
        return JSONResponse({"ok": False, "error": str(e), "updates": []}, status_code=500)
    updates = [{"core": cid, "installed": installed, "latest": latest}
               for cid, installed, latest in cores if _is_outdated(installed, latest)]
    return {"ok": True, "updates": updates}


def _installed_cores() -> list[tuple[str, str, str]]:
    """(id, installed, latest) for every installed core; a pinned core's latest is its pin."""
    data = arduino_cli_json(["core", "list"], timeout=30, env=_TOOLCHAIN_ENV)
    items = data.get("platforms", data) if isinstance(data, dict) else data
    return [fields for fields in (_core_version_fields(entry) for entry in items or [] if isinstance(entry, dict))
            if fields[0]]


@router.post("/api/core/upgrade")
def core_upgrade(payload: dict = Body(default={})):
    """Upgrade installed board cores to their latest version, streaming progress.

    Body: {"cores": ["esp32:esp32", ...], "urls": [...]}. `cores` empty/omitted
    upgrades every outdated core. `urls` are registered first, same as
    /api/core/updates. A pinned core (`_PINNED_CORES`) is installed at its pin
    instead, which `core upgrade` would move past.
    """
    if not _ARDUINO_CLI:
        return JSONResponse({"ok": False, "error": "arduino-cli not found"}, status_code=400)
    cores = [c.strip() for c in (payload.get("cores") or []) if isinstance(c, str) and c.strip()]
    urls = [u.strip() for u in (payload.get("urls") or []) if isinstance(u, str) and u.strip()]

    @_with_build_run  # one Cancel stops every remaining phase
    def stream():
        for url in urls:
            rc = yield from _run_phase(
                "register board URL",
                _ARDUINO_BASE + ["config", "add", "board_manager.additional_urls", url],
            )
            if rc == _BUILD_CANCELLED:
                return
        # One broken board URL fails the whole index update while the other
        # indexes refresh, so the upgrades still run; the run is not a success.
        index_rc = yield from _run_phase("update index", _ARDUINO_BASE + ["core", "update-index"])
        if index_rc == _BUILD_CANCELLED:
            return
        # A new name, not a rebinding of `cores`: assigning to the enclosing
        # function's variable inside the generator makes it local to the
        # generator, and the read above it raises UnboundLocalError.
        installed = {cid: (version, latest) for cid, version, latest in _installed_cores()}
        selected = cores or [cid for cid, (version, latest) in installed.items() if _is_outdated(version, latest)]
        failed: list[str] = []
        for core in selected:
            version, latest = installed.get(core, ("", ""))
            if core in _PINNED_CORES and version and not _is_outdated(version, latest):
                yield f"  {core} {version} is already at or past the tested {latest}; left as it is.\n"
                continue
            shortfall = _core_install_space_shortfall(core)
            if shortfall:
                yield shortfall
                yield f"\n*** {core} not updated: not enough disk space ***\n"
                return
            if core in _PINNED_CORES:
                rc = yield from _run_phase(f"install {_core_spec(core)}", _ARDUINO_BASE + ["core", "install", _core_spec(core)])
            else:
                rc = yield from _run_phase(f"upgrade {core}", _ARDUINO_BASE + ["core", "upgrade", core])
            if rc == _BUILD_CANCELLED:
                return
            # One core failing leaves the others worth trying; the marker is
            # what the browser reads to report the run as failed.
            if rc != 0:
                failed.append(core)
                yield f"\n*** {core} not updated (exit {rc}) ***\n"
        if index_rc != 0:
            failed.append("the board index")
            yield f"\n*** index not updated (exit {index_rc}) ***\n"
        if failed:
            yield f"\nUpdate failed for {', '.join(failed)}; see the errors above.\n"
        else:
            yield "\nUpdate complete.\n"

    return StreamingResponse(stream(), media_type="text/plain")
