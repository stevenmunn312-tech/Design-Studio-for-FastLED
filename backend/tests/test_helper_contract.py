"""The browser-helper contract, from the helper's side.

Every upload test in the browser mocks `backendClient`, and every helper test
here asserts on a phrase or two, so nothing proved that what the helper really
sends is what the browser reads. This test drives the real FastAPI app, its
compile/upload generators and `_run_phase` included, with stub build tools
(real processes: `helper_contract_tool.py` plays arduino-cli and fbuild), and
compares each response with a fixture under
`src/state/upload/__tests__/fixtures/helper-contract/`.

`helperContract.test.ts` feeds the same fixtures through the browser's own
parsing (`backendClient`, `parseStatus`, the upload store) and asserts the
state a person would see. A change on either side fails one of the two:

- the helper's wording or JSON changed: this test fails. Refresh the fixtures
  with `FLS_REFRESH_HELPER_CONTRACT=1` and run the browser test, which then
  says whether the browser still reads the new output correctly;
- the browser's parsing changed: the browser test fails against the fixtures.

Volatile parts are normalised before the comparison (`_normalise`): the
`$ command` line, durations, the temporary folder and the export id.
"""
from __future__ import annotations

import contextlib
import io
import json
import os
import re
import subprocess
import sys
import time
from collections.abc import Callable, Iterator
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

import pytest

import firmware
import sd_card
import streaming
import tool_versions
import toolchain

FIXTURES = (Path(__file__).resolve().parents[2]
            / "src" / "state" / "upload" / "__tests__" / "fixtures" / "helper-contract")
TOOL_SCRIPT = Path(__file__).resolve().parent / "helper_contract_tool.py"
REFRESH = os.environ.get("FLS_REFRESH_HELPER_CONTRACT") == "1"

ARDUINO_CLI = "stub-arduino-cli"
FBUILD = "stub-fbuild"
STUB_TOOLS = {ARDUINO_CLI, FBUILD}
GB = 1024 ** 3

ESP32S3 = "esp32:esp32:esp32s3"
UNO = "arduino:avr:uno"
PORT = "COM7"
SKETCH = "#include <FastLED.h>\nvoid setup() {}\nvoid loop() {}\n"
PLAYER = "// show player\nvoid setup() {}\nvoid loop() {}\n"
SHOW_FILES = [("/music/Song.mp3", b"x" * 64), ("/shows/Song.show", b"y" * 16)]
# The export id is random; any 32 hex digits read the same to the browser.
FIXED_EXPORT_ID = "0123456789abcdef0123456789abcdef"
HEX_IMAGE = ":100000000C9434000C943E000C943E000C943E0082\n:00000001FF\n"

# ── What the stub tools print ────────────────────────────────────────────────

ARDUINO_VERSION = {"when": ["version"], "out": "arduino-cli  Version: 1.3.1 Commit: 08ff7e2b Date: 2025-08-21T15:29:44Z\n"}
FBUILD_VERSION = {"when": ["--version"], "out": "fbuild 2.5.56\n"}

FBUILD_BUILD_OK = {"when": ["build"], "out": (
    "Building environment for esp32s3\n"
    "Compiling src/main.cpp\n"
    "Linking firmware.elf\n"
    "Flash: 297.10KB / 3.00MB (9.4%)\n"
    "RAM:   21.40KB / 320.00KB (6.7%)\n"
    "build succeeded in 41.2s\n"
)}
FBUILD_BUILD_ERROR = {"when": ["build"], "rc": 1, "out": (
    "Compiling src/main.cpp\n"
    "src/main.cpp:3:1: error: expected ';' before '}' token\n"
    "build failed\n"
)}
FBUILD_BUILD_DOWNLOAD_BROKE = {"when": ["build"], "rc": 1, "out": (
    "Downloading toolchain-xtensa-esp-elf for esp32s3\n"
    "build error: package error: error decoding response body\n"
)}
# Prints nothing and waits: Cancel stops it, and the log stays deterministic.
FBUILD_BUILD_HANGS = {"when": ["build"], "sleep": 60}
FBUILD_DEPLOY_OK = {"when": ["deploy"], "out": (
    "esptool v5.1.0\n"
    "Connected to ESP32-S3 on COM7:\n"
    "Chip type:          ESP32-S3 (QFN56) (revision v0.2)\n"
    "Stub flasher running.\n"
    "Writing at 0x00010000 [                              ]   0.0% 0/162017 bytes...\r"
    "Writing at 0x00038000 [===============>              ]  50.2% 81408/162017 bytes...\r"
    "Writing at 0x00059a00 [==============================] 100.0% 162017/162017 bytes...\n"
    "Wrote 304240 bytes (162017 compressed) at 0x00010000 in 3.9 seconds (624.1 kbit/s).\n"
    "Hash of data verified.\n"
    "\n"
    "Hard resetting via RTS pin...\n"
)}
FBUILD_DEPLOY_NO_BOARD = {"when": ["deploy"], "rc": 2, "out": (
    "esptool v5.1.0\n"
    "Serial port COM7:\n"
    "Connecting......................................\n"
    "A fatal error occurred: Failed to connect to ESP32-S3: No serial data received.\n"
)}

ARDUINO_COMPILE_OK = {"when": ["compile"], "out": (
    "Compiling sketch...\n"
    "Sketch uses 3712 bytes (11%) of program storage space. Maximum is 32256 bytes.\n"
    "Global variables use 104 bytes (5%) of dynamic memory, leaving 1944 bytes for local variables. "
    "Maximum is 2048 bytes.\n"
)}
ARDUINO_COMPILE_EXPORT = {**ARDUINO_COMPILE_OK, "artifact": {"name": "fastled_pattern.ino.hex", "text": HEX_IMAGE}}
ARDUINO_COMPILE_ERROR = {"when": ["compile"], "rc": 1, "out": (
    "Compiling sketch...\n"
    "fastled_pattern.ino:3:1: error: expected ';' before '}' token\n"
    "exit status 1\n"
    "\n"
    "Compilation error: exit status 1\n"
)}
ARDUINO_COMPILE_OVERFLOW = {"when": ["compile"], "rc": 1, "out": (
    "Compiling sketch...\n"
    "Sketch uses 34560 bytes (107%) of program storage space. Maximum is 32256 bytes.\n"
    "Global variables use 1210 bytes (59%) of dynamic memory, leaving 838 bytes for local variables. "
    "Maximum is 2048 bytes.\n"
    "Sketch too big; see https://support.arduino.cc/hc/en-us/articles/360013825179 for tips on reducing it.\n"
    "text section exceeds available space in board\n"
    "\n"
    "Compilation error: text section exceeds available space in board\n"
)}
ARDUINO_UPLOAD_OK = {"when": ["upload"], "out": (
    "avrdude: AVR device initialized and ready to accept instructions\n"
    "avrdude: writing flash (3712 bytes):\n"
    "Writing | ################################################## | 100% 0.62s\n"
    "avrdude: 3712 bytes of flash written\n"
    "avrdude done.  Thank you.\n"
)}
# Go's resolver error, which arduino-cli passes on when it cannot reach its
# download server.
ARDUINO_LIB_INSTALL_OFFLINE = {"when": ["lib", "install"], "rc": 1, "out": (
    "Downloading FastLED@3.10.10...\n"
    "Error installing FastLED: Get \"https://downloads.arduino.cc/libraries/github.com/FastLED/FastLED-3.10.10.zip\": "
    "dial tcp: lookup downloads.arduino.cc: no such host\n"
)}
ARDUINO_CORE_LIST = {"when": ["core", "list"], "out": json.dumps({"platforms": [
    {"id": "arduino:avr", "installed_version": "1.8.6", "latest_version": "1.8.6", "name": "Arduino AVR Boards"},
    {"id": "esp32:esp32", "installed_version": "3.3.0", "latest_version": "3.3.13", "name": "esp32"},
    {"id": "rp2040:rp2040", "installed_version": "4.4.0", "latest_version": "4.5.0", "name": "Raspberry Pi RP2040 Boards"},
]}) + "\n"}
ARDUINO_UPDATE_INDEX = {"when": ["core", "update-index"], "out": "Downloading index: package_index.tar.bz2 downloaded\n"}
ARDUINO_ADD_URL = {"when": ["config", "add"], "out": ""}
ARDUINO_CORE_INSTALL_OK = {"when": ["core", "install"], "out": (
    "Downloading packages...\n"
    "esp32:xtensa-esp-elf-gcc@esp-14.2.0_20251107 downloaded\n"
    "esp32:esp32@3.3.12 downloaded\n"
    "Installing platform esp32:esp32@3.3.12...\n"
    "Configuring platform....\n"
    "Platform esp32:esp32@3.3.12 installed\n"
)}
ARDUINO_CORE_INSTALL_OFFLINE = {"when": ["core", "install"], "rc": 1, "out": (
    "Downloading packages...\n"
    "Error during install: Get \"https://github.com/stm32duino/BoardManagerFiles/raw/main/STM32/packages.tar.bz2\": "
    "dial tcp: lookup github.com: no such host\n"
)}
ARDUINO_CORE_UPGRADE_OK = {"when": ["core", "upgrade"], "out": (
    "Downloading packages...\n"
    "rp2040:rp2040@4.5.0 downloaded\n"
    "Upgrading platform rp2040:rp2040@4.4.0 with rp2040:rp2040@4.5.0...\n"
    "Platform rp2040:rp2040@4.5.0 installed\n"
)}
ARDUINO_CORE_UPGRADE_OFFLINE = {"when": ["core", "upgrade"], "rc": 1, "out": (
    "Downloading packages...\n"
    "Error during upgrade: Get \"https://github.com/earlephilhower/arduino-pico/releases/download/4.5.0/rp2040-4.5.0.zip\": "
    "dial tcp: lookup github.com: no such host\n"
)}
ARDUINO_LIB_INSTALL_OK = {"when": ["lib", "install"], "out": (
    "Downloading FastLED@3.10.10...\n"
    "FastLED@3.10.10 downloaded\n"
    "Installing FastLED@3.10.10...\n"
    "Installed FastLED@3.10.10\n"
)}


# ── The helper, with stub tools ──────────────────────────────────────────────

@dataclass
class Stub:
    tmp: Path
    script: Path
    monkeypatch: pytest.MonkeyPatch
    config: dict[str, Any] = field(default_factory=dict)

    def tools(self, arduino: list[dict] | None = None, fbuild: list[dict] | None = None) -> None:
        """What each stub tool does for this case; both always answer `version`."""
        self.script.write_text(json.dumps({
            ARDUINO_CLI: [*(arduino or []), ARDUINO_VERSION],
            FBUILD: [*(fbuild or []), FBUILD_VERSION],
        }), encoding="utf-8")

    def engine(self, engine: str) -> None:
        self.config["engine"] = engine


@pytest.fixture
def stub(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> Iterator[Stub]:
    script = tmp_path / "stub-tools.json"
    helper = Stub(tmp_path, script, monkeypatch)
    helper.tools()
    real_popen = subprocess.Popen

    class StubToolPopen(real_popen):  # type: ignore[valid-type, misc]
        """Launches of a stub tool run `helper_contract_tool.py`; anything
        else (taskkill, tool_versions' own `run`) starts as it would."""

        def __init__(self, args: Any, *rest: Any, **kwargs: Any) -> None:
            if isinstance(args, (list, tuple)) and args and args[0] in STUB_TOOLS:
                args = [sys.executable, str(TOOL_SCRIPT), str(script), *(str(arg) for arg in args)]
            super().__init__(args, *rest, **kwargs)

    monkeypatch.setattr(subprocess, "Popen", StubToolPopen)
    monkeypatch.setattr(toolchain, "_load_config", lambda: dict(helper.config))
    monkeypatch.setattr(toolchain, "_save_config", lambda cfg: None)
    monkeypatch.setattr(toolchain, "_ARDUINO_CLI", ARDUINO_CLI)
    monkeypatch.setattr(toolchain, "_ARDUINO_BASE", [ARDUINO_CLI])
    monkeypatch.setattr(toolchain, "_FBUILD_BIN", FBUILD)
    monkeypatch.setattr(toolchain, "_ESPTOOL_BIN", "esptool")
    # fbuild runs in its project folder; nothing is scaffolded, vendored or
    # stopped for real.
    project = tmp_path / "fbuild-project"
    project.mkdir()
    monkeypatch.setattr(toolchain, "_FBUILD_PROJECT_DIR", project)
    monkeypatch.setattr(toolchain, "_ensure_fbuild_project", lambda: iter(()))
    monkeypatch.setattr(toolchain, "_write_fbuild_main", lambda ino, files=None: None)
    monkeypatch.setattr(toolchain, "_stop_fbuild_daemon", lambda: None)
    # The free-space check is real; the drive it reads is not.
    monkeypatch.setattr(toolchain, "_fbuild_cache_dir", lambda: tmp_path / "fbuild-cache")
    monkeypatch.setattr(toolchain, "_free_bytes", lambda path: 50 * GB)
    # A queued build gives up after one second, in two half-second slices.
    monkeypatch.setattr(toolchain, "_FBUILD_LOCK_TIMEOUT_S", 1)
    monkeypatch.setattr(toolchain, "_FBUILD_LOCK_POLL_S", 0.5)
    monkeypatch.setattr(firmware, "_FBUILD_DOWNLOAD_RETRY_WAIT_S", 0)
    monkeypatch.setattr(firmware, "_FBUILD_DAEMON_RETRY_WAIT_S", 0)
    monkeypatch.setattr(firmware, "_SKETCH_DIR_ROOT", tmp_path / "sketches")
    monkeypatch.setattr(firmware, "_EXPORT_DIR", tmp_path / "exports")
    monkeypatch.setattr(firmware, "_compiled_uploads", {})
    tool_versions.invalidate()
    yield helper
    tool_versions.invalidate()


@contextlib.contextmanager
def another_build_running() -> Iterator[None]:
    """Hold the build lock as a build of another request would."""
    token = toolchain._fbuild_build_lock.acquire(0, toolchain._FBUILD_LOCK_STALE_S)
    assert token is not None
    try:
        yield
    finally:
        toolchain._fbuild_build_lock.release(token)


class PlayerSerial:
    """The player sketch's end of the SD transfer protocol (`_serial_send`)."""

    def __init__(self) -> None:
        self.port: str | None = None
        self.baudrate = 115200
        self.timeout = 0
        self.dtr = True
        self.rts = True
        self._replies: list[bytes] = [b"READY\n"]
        self._expecting = 0

    def open(self) -> None:
        pass

    def readline(self) -> bytes:
        return self._replies.pop(0) if self._replies else b""

    def reset_input_buffer(self) -> None:
        self._replies.clear()

    def flush(self) -> None:
        pass

    def close(self) -> None:
        pass

    def write(self, data: bytes) -> None:
        if self._expecting:
            self._expecting -= len(data)
            self._replies.append(b"A\n")
            if self._expecting <= 0:
                self._expecting = 0
                self._replies.append(b"DONE\n")
            return
        command = data.decode().strip()
        if command == "PING":
            self._replies.append(b"READY\n")
        elif command.startswith("BAUD "):
            self._replies.append(b"OK\n")
        elif command.startswith("PUT "):
            self._expecting = int(command.rsplit(" ", 1)[1])
            self._replies.append(b"OK\n")
        elif command == "END":
            self._replies.append(b"BYE\n")


class MonitoredBoard:
    """A board the serial monitor reads: a boot banner and one telemetry line,
    then an upload reclaims the port as `_release_monitor` does for a flash."""

    def __init__(self) -> None:
        self.port: str | None = None
        self.baudrate = 0
        self.timeout = 0.0
        self.dtr = True
        self.rts = True
        self.is_open = False
        self._chunks = [
            b"ESP-ROM:esp32s3-20210327\nentry 0x403c98d0\n",
            b"FLS_STAT uptime=2 heap=201344 minheap=198112 fps=60.0 loopmax=4.1\n",
        ]

    def open(self) -> None:
        # The monitor clears DTR and RTS before opening, so the board is not reset.
        assert self.dtr is False and self.rts is False
        self.is_open = True

    @property
    def in_waiting(self) -> int:
        return len(self._chunks[0]) if self._chunks else 0

    def read(self, size: int) -> bytes:
        if self._chunks:
            return self._chunks.pop(0)
        assert self.port is not None
        firmware._release_monitor(self.port)
        return b""

    def close(self) -> None:
        self.is_open = False


# ── Normalising what varies between runs ─────────────────────────────────────

def _normalise_text(text: str, tmp: Path) -> str:
    for root in sorted({str(tmp), str(tmp.resolve()), tmp.as_posix(), tmp.resolve().as_posix()}, key=len, reverse=True):
        text = text.replace(root, "<tmp>")
    text = re.sub(r"<tmp>[^\s'\"]*", lambda match: match.group(0).replace("\\", "/"), text)
    text = re.sub(r"^\$ .*$", "$ <command>", text, flags=re.M)
    text = re.sub(r"(exit code: -?\d+ · )[^\]\n]+\]", r"\g<1>1.0s]", text)
    text = re.sub(r"\[time\] total [^\n]+", "[time] total 1.0s", text)
    return re.sub(r"\[binary\] id=[0-9a-f]{32}", f"[binary] id={FIXED_EXPORT_ID}", text)


def _normalise(value: Any, tmp: Path) -> Any:
    if isinstance(value, str):
        return _normalise_text(value, tmp)
    if isinstance(value, dict):
        return {key: _normalise(item, tmp) for key, item in value.items()}
    if isinstance(value, list):
        return [_normalise(item, tmp) for item in value]
    return value


# ── Requests ─────────────────────────────────────────────────────────────────

def _stream(response: Any) -> str:
    """A streamed log: the browser reads it only from a 2xx text answer."""
    assert response.status_code == 200, response.text
    assert response.headers["content-type"].startswith("text/plain")
    return response.text


def _json(response: Any) -> dict:
    return {"status": response.status_code, "body": response.json()}


def _upload(client: Any, fqbn: str = ESP32S3) -> Any:
    return client.post("/api/upload", json={"ino": SKETCH, "fqbn": fqbn, "port": PORT})


def _compile_check(client: Any, fqbn: str = ESP32S3) -> Any:
    return client.post("/api/compile-check", json={"ino": SKETCH, "fqbn": fqbn})


def _upload_show(client: Any, files: list[tuple[str, bytes]]) -> Any:
    return client.post(
        "/api/upload-show",
        data={"meta": json.dumps({"fqbn": ESP32S3, "port": PORT, "paths": [path for path, _ in files]}),
              "player": PLAYER},
        files=[("files", (path.rsplit("/", 1)[1], io.BytesIO(data), "application/octet-stream"))
               for path, data in files],
    )


def _sd_copy(client: Any, drive: Path, files: list[tuple[str, bytes]]) -> Any:
    return client.post(
        "/api/sd-copy",
        data={"meta": json.dumps({"drive": str(drive), "paths": [path for path, _ in files]})},
        files=[("files", (path.rsplit("/", 1)[1], io.BytesIO(data), "application/octet-stream"))
               for path, data in files],
    )


# ── Cases: each names the fixtures it produces, in order ─────────────────────

Producer = Callable[[Stub, Any], list[Any]]
CASES: dict[tuple[str, ...], Producer] = {}


def case(*names: str) -> Callable[[Producer], Producer]:
    def register(producer: Producer) -> Producer:
        CASES[names] = producer
        return producer
    return register


@case("upload-fbuild-success.txt")
def _upload_fbuild_success(stub: Stub, client: Any) -> list[Any]:
    stub.tools(fbuild=[FBUILD_BUILD_OK, FBUILD_DEPLOY_OK])
    return [_stream(_upload(client))]


@case("upload-fbuild-compile-error.txt")
def _upload_fbuild_compile_error(stub: Stub, client: Any) -> list[Any]:
    stub.tools(fbuild=[FBUILD_BUILD_ERROR])
    return [_stream(_upload(client))]


@case("upload-fbuild-flash-error.txt")
def _upload_fbuild_flash_error(stub: Stub, client: Any) -> list[Any]:
    stub.tools(fbuild=[FBUILD_BUILD_OK, FBUILD_DEPLOY_NO_BOARD])
    return [_stream(_upload(client))]


@case("upload-fbuild-download-broke.txt")
def _upload_fbuild_download_broke(stub: Stub, client: Any) -> list[Any]:
    stub.tools(fbuild=[FBUILD_BUILD_DOWNLOAD_BROKE])
    return [_stream(_upload(client))]


@case("upload-fbuild-disk-space.txt")
def _upload_fbuild_disk_space(stub: Stub, client: Any) -> list[Any]:
    stub.tools(fbuild=[FBUILD_BUILD_OK, FBUILD_DEPLOY_OK])
    stub.monkeypatch.setattr(toolchain, "_free_bytes", lambda path: int(1.2 * GB))
    return [_stream(_upload(client))]


@case("upload-fbuild-lock-busy.txt")
def _upload_fbuild_lock_busy(stub: Stub, client: Any) -> list[Any]:
    stub.tools(fbuild=[FBUILD_BUILD_OK, FBUILD_DEPLOY_OK])
    with another_build_running():
        return [_stream(_upload(client))]


@case("upload-fbuild-cancelled.txt", "build-cancel.json")
def _upload_fbuild_cancelled(stub: Stub, client: Any) -> list[Any]:
    stub.tools(fbuild=[FBUILD_BUILD_HANGS])

    def cancel_once_the_tool_runs() -> Any:
        deadline = time.monotonic() + 60
        while time.monotonic() < deadline:
            with toolchain._active_build_lock:
                running = any(run.proc is not None and not run.background for run in toolchain._active_builds)
            if running:
                return client.post("/api/build/cancel")
            time.sleep(0.02)
        raise AssertionError("the stub build tool never started")

    with ThreadPoolExecutor(max_workers=1) as pool:
        cancel = pool.submit(cancel_once_the_tool_runs)
        log = _stream(_upload(client))
        return [log, _json(cancel.result(timeout=60))]


@case("upload-arduino-success.txt")
def _upload_arduino_success(stub: Stub, client: Any) -> list[Any]:
    stub.engine("arduino-cli")
    stub.tools(arduino=[ARDUINO_COMPILE_OK, ARDUINO_UPLOAD_OK])
    return [_stream(_upload(client, UNO))]


@case("upload-arduino-overflow.txt")
def _upload_arduino_overflow(stub: Stub, client: Any) -> list[Any]:
    stub.engine("arduino-cli")
    stub.tools(arduino=[ARDUINO_COMPILE_OVERFLOW, ARDUINO_UPLOAD_OK])
    return [_stream(_upload(client, UNO))]


@case("upload-arduino-library-download-failed.txt")
def _upload_arduino_library_download_failed(stub: Stub, client: Any) -> list[Any]:
    stub.engine("arduino-cli")
    stub.tools(arduino=[ARDUINO_LIB_INSTALL_OFFLINE, ARDUINO_COMPILE_OK, ARDUINO_UPLOAD_OK])
    stub.monkeypatch.setattr(toolchain, "_arduino_fastled_lib_ready", False)
    stub.monkeypatch.setattr(toolchain, "_arduino_user_libraries_dir", lambda: None)
    return [_stream(_upload(client, UNO))]


@case("upload-refused-port-in-use.json")
def _upload_refused_port_in_use(stub: Stub, client: Any) -> list[Any]:
    stub.monkeypatch.setattr(streaming, "_stream_active", lambda: True)
    stub.monkeypatch.setattr(streaming, "_stream_port", PORT)
    return [_json(_upload(client))]


@case("compile-check-fits.json")
def _compile_check_fits(stub: Stub, client: Any) -> list[Any]:
    stub.tools(fbuild=[FBUILD_BUILD_OK])
    return [_json(_compile_check(client))]


@case("compile-check-compile-error.json")
def _compile_check_compile_error(stub: Stub, client: Any) -> list[Any]:
    stub.tools(fbuild=[FBUILD_BUILD_ERROR])
    return [_json(_compile_check(client))]


@case("compile-check-overflow.json")
def _compile_check_overflow(stub: Stub, client: Any) -> list[Any]:
    stub.engine("arduino-cli")
    stub.tools(arduino=[ARDUINO_COMPILE_OVERFLOW])
    return [_json(_compile_check(client, UNO))]


@case("compile-check-busy.json")
def _compile_check_busy(stub: Stub, client: Any) -> list[Any]:
    stub.tools(fbuild=[FBUILD_BUILD_OK])
    with another_build_running():
        return [_json(_compile_check(client))]


@case("compile-binary-success.txt")
def _compile_binary_success(stub: Stub, client: Any) -> list[Any]:
    stub.engine("arduino-cli")
    stub.tools(arduino=[ARDUINO_COMPILE_EXPORT])
    log = _stream(client.post("/api/compile-binary", json={"ino": SKETCH, "fqbn": UNO, "name": "Contract Rig"}))
    # The id the marker names serves the image it built.
    found = re.search(r"\[binary\] id=([0-9a-f]{32}) name=(\S+) bytes=(\d+)", log)
    assert found is not None, log
    image = client.get(f"/api/compile-binary/{found.group(1)}")
    assert image.status_code == 200
    assert image.content == HEX_IMAGE.encode() and int(found.group(3)) == len(image.content)
    return [log]


@case("compile-binary-compile-error.txt")
def _compile_binary_compile_error(stub: Stub, client: Any) -> list[Any]:
    stub.engine("arduino-cli")
    stub.tools(arduino=[ARDUINO_COMPILE_ERROR])
    return [_stream(client.post("/api/compile-binary", json={"ino": SKETCH, "fqbn": UNO, "name": "Contract Rig"}))]


@case("upload-show-success.txt")
def _upload_show_success(stub: Stub, client: Any) -> list[Any]:
    import serial

    stub.tools(fbuild=[FBUILD_BUILD_OK, FBUILD_DEPLOY_OK])
    stub.monkeypatch.setattr(serial, "Serial", lambda *args, **kwargs: PlayerSerial())
    # The transfer waits for the board to reboot; the stub board is ready.
    stub.monkeypatch.setattr(toolchain.time, "sleep", lambda _seconds: None)
    return [_stream(_upload_show(client, SHOW_FILES))]


@case("upload-show-flash-only.txt")
def _upload_show_flash_only(stub: Stub, client: Any) -> list[Any]:
    stub.tools(fbuild=[FBUILD_BUILD_OK, FBUILD_DEPLOY_OK])
    return [_stream(_upload_show(client, []))]


@case("upload-show-player-build-failed.txt")
def _upload_show_player_build_failed(stub: Stub, client: Any) -> list[Any]:
    stub.tools(fbuild=[FBUILD_BUILD_ERROR])
    return [_stream(_upload_show(client, SHOW_FILES))]


@case("sd-copy-success.txt")
def _sd_copy_success(stub: Stub, client: Any) -> list[Any]:
    card = stub.tmp / "card"
    card.mkdir()
    stub.monkeypatch.setattr(sd_card, "_removable_drives", lambda: [{"path": str(card)}])
    return [_stream(_sd_copy(client, card, SHOW_FILES))]


@case("sd-copy-refused-path.txt")
def _sd_copy_refused_path(stub: Stub, client: Any) -> list[Any]:
    card = stub.tmp / "card"
    card.mkdir()
    stub.monkeypatch.setattr(sd_card, "_removable_drives", lambda: [{"path": str(card)}])
    return [_stream(_sd_copy(client, card, [("/firmware/x.bin", b"z" * 8)]))]


@case("health.json")
def _health(stub: Stub, client: Any) -> list[Any]:
    return [_json(client.get("/api/health"))]


@case("system-info.json")
def _system_info(stub: Stub, client: Any) -> list[Any]:
    answer = _json(client.get("/api/system-info"))
    # The host's own name and build: their type is the contract, not the text.
    assert isinstance(answer["body"]["os"], str) and answer["body"]["os"]
    assert isinstance(answer["body"]["osVersion"], str)
    answer["body"].update(os="Windows 11 Home", osVersion="10.0.26100")
    return [answer]


@case("cores.json")
def _cores(stub: Stub, client: Any) -> list[Any]:
    stub.tools(arduino=[ARDUINO_CORE_LIST])
    return [_json(client.get("/api/cores"))]


@case("core-updates.json")
def _core_updates(stub: Stub, client: Any) -> list[Any]:
    stub.tools(arduino=[ARDUINO_CORE_LIST, ARDUINO_UPDATE_INDEX])
    return [_json(client.post("/api/core/updates", json={"urls": []}))]


def _core_install(client: Any, core: str) -> Any:
    return client.post("/api/core/install", json={"core": core})


def _core_upgrade(client: Any) -> Any:
    return client.post("/api/core/upgrade", json={"cores": [], "urls": []})


@case("core-install-success.txt")
def _core_install_success(stub: Stub, client: Any) -> list[Any]:
    # A first install also fetches the pinned FastLED.
    stub.tools(arduino=[ARDUINO_ADD_URL, ARDUINO_UPDATE_INDEX, ARDUINO_CORE_INSTALL_OK, ARDUINO_LIB_INSTALL_OK])
    stub.monkeypatch.setattr(toolchain, "_arduino_fastled_lib_ready", False)
    stub.monkeypatch.setattr(toolchain, "_arduino_user_libraries_dir", lambda: None)
    return [_stream(_core_install(client, "esp32:esp32"))]


@case("core-install-failed.txt")
def _core_install_failed(stub: Stub, client: Any) -> list[Any]:
    stub.tools(arduino=[ARDUINO_ADD_URL, ARDUINO_UPDATE_INDEX, ARDUINO_CORE_INSTALL_OFFLINE])
    return [_stream(_core_install(client, "STMicroelectronics:stm32"))]


@case("core-install-disk-space.txt")
def _core_install_disk_space(stub: Stub, client: Any) -> list[Any]:
    stub.tools(arduino=[ARDUINO_ADD_URL, ARDUINO_UPDATE_INDEX, ARDUINO_CORE_INSTALL_OK])
    stub.monkeypatch.setattr(toolchain, "_ARDUINO_CFG", stub.tmp / "arduino" / "arduino-cli.yaml")
    stub.monkeypatch.setattr(toolchain, "_free_bytes", lambda path: int(1.2 * GB))
    return [_stream(_core_install(client, "esp32:esp32"))]


@case("core-upgrade-success.txt")
def _core_upgrade_success(stub: Stub, client: Any) -> list[Any]:
    # esp32 goes to its pin (3.3.12, below the index's 3.3.13); rp2040 to its latest.
    stub.tools(arduino=[ARDUINO_UPDATE_INDEX, ARDUINO_CORE_LIST, ARDUINO_CORE_INSTALL_OK, ARDUINO_CORE_UPGRADE_OK])
    return [_stream(_core_upgrade(client))]


@case("core-upgrade-failed.txt")
def _core_upgrade_failed(stub: Stub, client: Any) -> list[Any]:
    stub.tools(arduino=[ARDUINO_UPDATE_INDEX, ARDUINO_CORE_LIST, ARDUINO_CORE_INSTALL_OK, ARDUINO_CORE_UPGRADE_OFFLINE])
    return [_stream(_core_upgrade(client))]


@case("serial-monitor.txt")
def _serial_monitor(stub: Stub, client: Any) -> list[Any]:
    import serial

    stub.monkeypatch.setattr(serial, "Serial", MonitoredBoard)
    return [_stream(client.get("/api/serial/monitor", params={"port": PORT, "baud": 115200}))]


@case("serial-monitor-refused-port-in-use.json")
def _serial_monitor_refused_port_in_use(stub: Stub, client: Any) -> list[Any]:
    stub.monkeypatch.setattr(streaming, "_stream_active", lambda: True)
    stub.monkeypatch.setattr(streaming, "_stream_port", PORT)
    return [_json(client.get("/api/serial/monitor", params={"port": PORT, "baud": 115200}))]


@case("serial-chip-no-answer.json")
def _serial_chip_no_answer(stub: Stub, client: Any) -> list[Any]:
    # No esptool: the probe answers without opening the port.
    stub.monkeypatch.setattr(toolchain, "_ESPTOOL_BIN", None)
    return [_json(client.get("/api/serial/chip", params={"port": PORT}))]


# ── The comparison ───────────────────────────────────────────────────────────

@pytest.mark.parametrize("names", sorted(CASES), ids=lambda names: names[0].rsplit(".", 1)[0])
def test_the_helper_answers_as_the_fixtures_record(names: tuple[str, ...], stub: Stub, client: Any) -> None:
    produced = CASES[names](stub, client)
    assert len(produced) == len(names)
    for name, content in zip(names, produced):
        actual = _normalise(content, stub.tmp)
        path = FIXTURES / name
        if REFRESH:
            path.parent.mkdir(parents=True, exist_ok=True)
            text = actual if isinstance(actual, str) else json.dumps(actual, indent=2, ensure_ascii=False) + "\n"
            path.write_text(text, encoding="utf-8", newline="\n")
            continue
        assert path.exists(), f"{name} is missing: run this test with FLS_REFRESH_HELPER_CONTRACT=1"
        # `read_text` folds CRLF, in case a checkout converted the file.
        expected = path.read_text(encoding="utf-8")
        if name.endswith(".json"):
            assert actual == json.loads(expected), (
                f"{name}: the helper's answer changed. If that is intended, refresh the fixtures with "
                "FLS_REFRESH_HELPER_CONTRACT=1 and run helperContract.test.ts.")
        else:
            assert actual == expected, (
                f"{name}: the helper's stream changed. If that is intended, refresh the fixtures with "
                "FLS_REFRESH_HELPER_CONTRACT=1 and run helperContract.test.ts.")


def test_every_fixture_comes_from_a_case() -> None:
    """A fixture no case produces would be checked by the browser alone."""
    if REFRESH or not FIXTURES.is_dir():
        pytest.skip("fixtures are being written")
    produced = {name for names in CASES for name in names}
    assert {path.name for path in FIXTURES.iterdir() if path.is_file()} == produced
