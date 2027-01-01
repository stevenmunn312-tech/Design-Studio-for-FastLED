"""Uploads over the network: the two-slot flash layouts, and the sender against
a stand-in for the board's update server."""
import hashlib
import re
import socket
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import pytest

import firmware
import toolchain
import wireless_update

PASSWORD = "a-long-test-password"
WIRELESS_INO = "#define FLS_WIRELESS_UPDATE_PORT 8032\nvoid setup(){}\nvoid loop(){}\n"



def _md5(text):
    return hashlib.md5(text.encode()).hexdigest()


class Board:
    """The board's half of the protocol, as wirelessUpdateCpp.ts writes it."""

    def __init__(self, chip="esp32", space=1_966_080, reset=False, reply=(200, "ok"), hang_up_after=None):
        board = self
        self.received = None
        self.posts = 0

        class Handler(BaseHTTPRequestHandler):
            protocol_version = "HTTP/1.1"

            def log_message(self, *_args):
                pass

            def answer(self, status, body, headers=()):
                self.send_response(status)
                for name, value in headers:
                    self.send_header(name, value)
                self.send_header("Content-Length", str(len(body)))
                self.send_header("Connection", "close")
                self.end_headers()
                self.wfile.write(body.encode())
                self.close_connection = True

            def allowed(self):
                given = self.headers.get("Authorization", "")
                field = dict(re.findall(r'(\w+)="?([^",]*)"?', given))
                if field.get("uri") != self.path or field.get("nonce") != "n0nce":
                    return False
                signed = _md5(f"studio:FastLED Design Studio:{PASSWORD}")
                return field["response"] == _md5(":".join((
                    signed, "n0nce", field["nc"], field["cnonce"], "auth", _md5(f"{self.command}:{self.path}"))))

            def do_GET(self):
                if not self.allowed():
                    self.answer(401, "", [(
                        "WWW-Authenticate",
                        'Digest realm="FastLED Design Studio", qop="auth", nonce="n0nce", opaque="0paque"')])
                    return
                self.answer(200, f"fls-update {chip} space={space}{' reset' if reset else ''}")

            def do_POST(self):
                board.posts += 1
                if not self.allowed():
                    self.close_connection = True
                    return
                length = int(self.headers["Content-Length"])
                if hang_up_after is not None:
                    self.rfile.read(hang_up_after)
                    self.connection.shutdown(socket.SHUT_RDWR)
                    self.close_connection = True
                    return
                body = self.rfile.read(length)
                boundary = self.headers["Content-Type"].split("boundary=")[1].encode()
                program = body.split(b"\r\n\r\n", 1)[1].rsplit(b"\r\n--" + boundary, 1)[0]
                size, digest = re.search(r"size=(\d+)&md5=([0-9a-f]{32})$", self.path).groups()
                assert int(size) == len(program) and digest == hashlib.md5(program).hexdigest()
                board.received = program
                self.answer(*reply)

        self.server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        self.port = self.server.server_address[1]
        threading.Thread(target=self.server.serve_forever, daemon=True).start()

    def close(self):
        self.server.shutdown()
        self.server.server_close()


@pytest.fixture
def board(monkeypatch):
    boards = []

    def start(**kwargs):
        made = Board(**kwargs)
        boards.append(made)
        monkeypatch.setattr(wireless_update, "PORT", made.port)
        return made

    monkeypatch.setattr(wireless_update.time, "sleep", lambda _s: None)
    yield start
    for made in boards:
        made.close()


@pytest.fixture
def image(tmp_path):
    path = tmp_path / "firmware.bin"
    path.write_bytes(bytes(range(256)) * 200)
    return path


def _send(image, password=PASSWORD, cancelled=lambda: False):
    lines, result = firmware._drain_compile(
        wireless_update.send("Sketch", "127.0.0.1", password, "esp32", image, cancelled))
    return "".join(lines), result


def test_sends_the_program_whole_and_reports_progress(board, image):
    fake = board()
    log, sent = _send(image)
    assert sent is True
    assert fake.received == image.read_bytes()
    assert "=== Sketch · upload ===" in log
    assert "(100 %)" in log
    assert "listening for the next update" in log
    assert PASSWORD not in log


def test_a_wrong_password_sends_nothing(board, image):
    fake = board()
    with pytest.raises(wireless_update.WirelessError, match="does not accept this update password"):
        _send(image, password="not-the-password")
    assert fake.posts == 0


def test_a_program_larger_than_the_free_slot_is_not_sent(board, image):
    fake = board(space=1000)
    with pytest.raises(wireless_update.WirelessError, match="has room for"):
        _send(image)
    assert fake.posts == 0


def test_another_kind_of_chip_is_sent_nothing(board, image):
    fake = board(chip="esp8266")
    with pytest.raises(wireless_update.WirelessError, match="is an ESP8266 and this sketch is built for an ESP32"):
        _send(image)
    assert fake.posts == 0


def test_a_board_that_cannot_restart_itself_is_told_apart(board, image):
    fake = board(reset=True)
    with pytest.raises(wireless_update.WirelessError, match="Press its RST button once"):
        _send(image)
    assert fake.posts == 0


def test_the_boards_own_error_is_shown(board, image):
    board(reply=(500, "MD5 Check Failed"))
    with pytest.raises(wireless_update.WirelessError, match="MD5 Check Failed"):
        _send(image)


def test_a_dropped_connection_says_the_old_program_stays(board, tmp_path):
    big = tmp_path / "big.bin"
    big.write_bytes(b"x" * 3_000_000)
    board(hang_up_after=1000, space=4_000_000)
    with pytest.raises(wireless_update.WirelessError, match="was not installed"):
        _send(big)


def test_cancel_stops_part_way(board, image):
    fake = board()
    calls = []
    log, sent = _send(image, cancelled=lambda: len(calls) > 3 or calls.append(1))
    assert sent is False
    assert "*** CANCELLED ***" in log
    assert fake.received is None


def test_nothing_listening_says_to_upload_over_usb_first(monkeypatch, image):
    with socket.socket() as free:
        free.bind(("127.0.0.1", 0))
        monkeypatch.setattr(wireless_update, "PORT", free.getsockname()[1])
    with pytest.raises(wireless_update.WirelessError, match="over USB once"):
        _send(image)


def _lookup(answers, asked):
    def getaddrinfo(name, *_args):
        asked.append(name)
        if name not in answers:
            raise socket.gaierror("no such name")
        return [(socket.AF_INET, socket.SOCK_STREAM, 0, "", (answers[name], 0))]
    return getaddrinfo


def test_a_local_name_falls_back_to_the_routers(monkeypatch):
    asked = []
    monkeypatch.setattr(socket, "getaddrinfo", _lookup({"lamp": "192.168.1.9"}, asked))
    assert wireless_update.resolve("lamp.local") == "192.168.1.9"
    assert asked == ["lamp.local", "lamp"]


@pytest.mark.parametrize("address", ["8.8.8.8", "0.0.0.0", "224.0.0.251"])
def test_a_program_never_leaves_the_local_network(monkeypatch, address):
    monkeypatch.setattr(socket, "getaddrinfo", _lookup({"lamp": address}, []))
    with pytest.raises(wireless_update.WirelessError, match="not on your local network"):
        wireless_update.resolve("lamp")


def test_an_unknown_name_suggests_the_ip_address(monkeypatch):
    monkeypatch.setattr(socket, "getaddrinfo", _lookup({}, []))
    with pytest.raises(wireless_update.WirelessError, match="type its IP address"):
        wireless_update.resolve("lamp.local")


@pytest.mark.parametrize("network", [
    "lamp", {"host": "lamp"}, {"host": "a b", "password": "x"}, {"host": "lamp/x", "password": "x"},
    {"host": "lamp\r\nX: y", "password": "x"}, {"host": "lamp", "password": ""}, {"host": 5, "password": "x"},
])
def test_a_malformed_target_is_refused(network):
    with pytest.raises(ValueError):
        wireless_update.target_from(network)


def test_finds_a_boards_number_by_its_name(client, monkeypatch):
    monkeypatch.setattr(socket, "getaddrinfo", _lookup({"lamp.local": "192.168.1.9"}, []))
    find = lambda host: client.get("/api/board/address", params={"host": host})
    assert find("lamp.local").json() == {"ok": True, "address": "192.168.1.9"}
    missing = find("other.local").json()
    assert missing["ok"] is False and "answers to other.local" in missing["error"]
    for bad in ["", "lamp", "example.com", "a b.local", "x/y.local"]:
        assert find(bad).status_code == 400, bad


# ── The endpoints ─────────────────────────────────────────────────────────────

TARGET = {"host": "192.168.1.9", "password": PASSWORD}


@pytest.fixture
def engine(monkeypatch, tmp_path):
    """Pretend builds: `use("fbuild" | "arduino-cli")` returns what was sent."""
    sent = []

    def use(name):
        monkeypatch.setattr(toolchain, "_FBUILD_BIN", "/fake/fbuild")
        monkeypatch.setattr(toolchain, "_ARDUINO_CLI", "/fake/arduino-cli")
        monkeypatch.setattr(toolchain, "_active_engine", lambda: name)
        monkeypatch.setattr(toolchain, "_engine_for_board", lambda fqbn, ino="": name)
        return sent

    def send(label, host, password, core, image, _cancelled):
        assert core == "esp32"
        sent.append((label, host, password, image.read_bytes()))
        yield "sent\n"
        return True

    monkeypatch.setattr(wireless_update, "send", send)
    monkeypatch.setattr(firmware, "_fbuild_output_dirs", {})
    monkeypatch.setattr(toolchain, "_FBUILD_PROJECT_DIR", tmp_path / "project")
    monkeypatch.setattr(toolchain, "_build_space_shortfall", lambda: None)
    monkeypatch.setattr(toolchain, "_ensure_fbuild_project", lambda: iter(()))
    monkeypatch.setattr(toolchain, "_write_fbuild_main", lambda ino, files=None: None)
    monkeypatch.setattr(firmware, "_SKETCH_DIR_ROOT", tmp_path / "sketches")

    def fbuild(_label, env, _sink):
        release = tmp_path / "project" / ".fbuild" / "build" / env / "release"
        release.mkdir(parents=True, exist_ok=True)
        (release / "firmware.bin").write_bytes(env.encode())
        yield ""
        return 0

    def arduino(_label, _sketch_dir, fqbn, output_dir=None):
        (output_dir / "studio.ino.bin").write_bytes(fqbn.encode())
        yield ""
        return 0, "compile"

    monkeypatch.setattr(firmware, "_fbuild_build", fbuild)
    monkeypatch.setattr(firmware, "_arduino_compile", arduino)
    return use


@pytest.mark.parametrize("name, built", [
    ("fbuild", b"esp32_esp32_esp32_ota"),
    ("arduino-cli", b"esp32:esp32:esp32:PartitionScheme=min_spiffs"),
])
def test_an_upload_sends_the_two_slot_build(client, engine, name, built):
    sent = engine(name)
    reply = client.post("/api/upload", json={"ino": WIRELESS_INO, "fqbn": "esp32:esp32:esp32", "network": TARGET})
    assert "Upload complete." in reply.text
    assert sent == [("Sketch", TARGET["host"], PASSWORD, built)]


@pytest.mark.parametrize("name", ["fbuild", "arduino-cli"])
def test_a_player_with_no_files_goes_over_the_network(client, engine, name):
    sent = engine(name)
    reply = client.post("/api/upload-show", data={
        "meta": '{"fqbn": "esp32:esp32:esp32", "paths": [], "network": {"host": "192.168.1.9", "password": "%s"}}'
                % PASSWORD,
        "player": WIRELESS_INO,
    })
    assert "All done" in reply.text
    assert [entry[0] for entry in sent] == ["Player"]


def test_card_files_are_refused_over_the_network(client, engine):
    engine("fbuild")
    reply = client.post(
        "/api/upload-show",
        data={"meta": '{"fqbn": "esp32:esp32:esp32", "paths": ["/a.mp3"], '
                      '"network": {"host": "192.168.1.9", "password": "x"}}', "player": WIRELESS_INO},
        files=[("files", ("a.mp3", b"x"))])
    assert reply.status_code == 400
    assert "USB" in reply.json()["error"]


def test_a_sketch_that_takes_no_updates_is_refused(client, engine):
    sent = engine("fbuild")
    reply = client.post("/api/upload", json={"ino": "void setup(){}", "fqbn": "esp32:esp32:esp32", "network": TARGET})
    assert reply.status_code == 400
    assert not sent


def test_the_image_is_read_where_fbuild_put_it(client, engine, monkeypatch, tmp_path):
    # Long paths off: fbuild builds in C:\fbuild-cache, and the project
    # folder still holds an older image.
    sent = engine("fbuild")
    old_build = firmware._fbuild_build

    def redirected(label, env, sink):
        rc = yield from old_build(label, env, sink)
        folder = tmp_path / "short" / env / "release"
        folder.mkdir(parents=True)
        (folder / "firmware.bin").write_bytes(b"today's program")
        sink.extend([f"Artifact: {folder / 'firmware.elf'} (5.46MB)", f"Artifact: {folder / 'firmware.bin'} (309.11KB)"])
        return rc

    monkeypatch.setattr(firmware, "_fbuild_build", redirected)
    client.post("/api/upload", json={"ino": WIRELESS_INO, "fqbn": "esp32:esp32:esp32", "network": TARGET})
    assert sent[0][3] == b"today's program"
    assert (firmware._fbuild_output_dir("esp32_esp32_esp32_ota") / "firmware.bin").read_bytes() == sent[0][3]


def test_a_failed_send_ends_on_its_own_sentence(client, engine, monkeypatch):
    engine("fbuild")

    def refuse(*_args):
        raise wireless_update.WirelessError("No device answers.")
        yield

    monkeypatch.setattr(wireless_update, "send", refuse)
    reply = client.post("/api/upload", json={"ino": WIRELESS_INO, "fqbn": "esp32:esp32:esp32", "network": TARGET})
    assert "*** WIRELESS UPLOAD FAILED *** No device answers." in reply.text
    assert "BOOT" not in reply.text


# ── The flash layouts ─────────────────────────────────────────────────────────

@pytest.mark.parametrize("fqbn, flash_mb, scheme", [
    ("esp32:esp32:esp32", None, "min_spiffs"),
    ("esp32:esp32:esp32s3", 16, "app3M_fat9M_16MB"),
    ("esp32:esp32:esp32s3:PSRAM=opi", None, "app3M_fat9M_16MB"),
    ("esp32:esp32:esp32s3:PSRAM=enabled", None, "default_8MB"),
    ("esp32:esp32:XIAO_ESP32C6", None, "default"),
    ("esp32:esp32:nano_nora", None, "default"),
])
def test_arduino_cli_gets_a_layout_with_two_slots(fqbn, flash_mb, scheme):
    assert f"PartitionScheme={scheme}" in toolchain._arduino_fqbn(fqbn, flash_mb, False, True)


def test_a_board_without_the_menu_keeps_its_own_layout():
    fqbn = "esp32:esp32:adafruit_feather_esp32_v2"
    assert toolchain._arduino_fqbn(fqbn, None, False, True) == fqbn
    assert toolchain._arduino_fqbn("esp8266:esp8266:d1_mini", None, False, True) == "esp8266:esp8266:d1_mini"


def _envs(monkeypatch, tmp_path):
    monkeypatch.setattr(toolchain, "_FBUILD_INI_PATH", tmp_path / "platformio.ini")
    toolchain._write_fbuild_ini()
    blocks = (tmp_path / "platformio.ini").read_text(encoding="utf-8").split("[env:")[1:]
    return {name: dict(line.split(" = ", 1) for line in body.splitlines() if " = " in line)
            for name, body in (block.split("]", 1) for block in blocks)}


def test_every_esp32_environment_has_a_two_slot_twin(monkeypatch, tmp_path):
    envs = _envs(monkeypatch, tmp_path)
    plain = [name for name in envs if name.startswith("esp32_") and not name.endswith("_ota")]
    assert len(plain) > 20
    for name in plain:
        twin = dict(envs[f"{name}_ota"])
        table = twin.pop("board_build.partitions")
        assert table in {"min_spiffs.csv", "default_8MB.csv", "default_16MB.csv"}
        own = dict(envs[name])
        own.pop("board_build.partitions")
        assert twin == own
    assert not [name for name in envs if name.endswith("_ota") and not name.startswith("esp32_")]


def test_the_table_matches_the_flash_the_module_has(monkeypatch, tmp_path):
    envs = _envs(monkeypatch, tmp_path)
    table = {name: env.get("board_build.partitions") for name, env in envs.items()}
    assert table["esp32_esp32_esp32_ota"] == "min_spiffs.csv"
    assert table["esp32_esp32_esp32_qspi_ota"] == "min_spiffs.csv"
    assert table["esp32_esp32_esp32s3_f16_ota"] == "default_16MB.csv"
    assert table["esp32_esp32_esp32s3_qspi_cdc_ota"] == "default_8MB.csv"
    assert table["esp32_esp32_adafruit_feather_esp32_v2_ota"] == "default_8MB.csv"
    assert table["esp32_esp32_lolin_s3_ota"] == "default_16MB.csv"


def test_only_an_esp32_sketch_that_asks_gets_the_twin():
    assert toolchain._wireless_env("esp32_esp32_esp32", WIRELESS_INO) == "esp32_esp32_esp32_ota"
    assert toolchain._wireless_env("esp32_esp32_esp32", "void setup(){}") == "esp32_esp32_esp32"
    assert toolchain._wireless_env("esp8266_esp8266_d1_mini", WIRELESS_INO) == "esp8266_esp8266_d1_mini"
    assert toolchain._wireless_env(None, WIRELESS_INO) is None


# ── USB after a wireless update ───────────────────────────────────────────────

def _entry(kind, subtype, offset):
    return b"\xaa\x50" + bytes((kind, subtype)) + offset.to_bytes(4, "little") + bytes(24)


def _parts(tmp_path, *entries):
    (tmp_path / "partitions.bin").write_bytes(b"".join(entries) + b"\xff" * 64)
    (tmp_path / "boot_app0.bin").write_bytes(b"slot")
    return tmp_path


def _select(monkeypatch, build_dir, outcomes=((0, ""),)):
    ran, results = [], list(outcomes)

    def attempt(_label, args, sink):
        ran.append(args[1:])
        rc, line = results.pop(0)
        sink.append(line)
        yield line
        return rc, []

    monkeypatch.setattr(firmware, "_fbuild_attempt", attempt)
    _lines, rc = firmware._drain_compile(firmware._select_first_slot("Sketch", build_dir, "COM5"))
    return ran, rc


def test_a_usb_flash_starts_the_slot_it_writes(monkeypatch, tmp_path):
    build = _parts(tmp_path, _entry(1, 0, 0xE000), _entry(0, 0x10, 0x10000), _entry(0, 0x11, 0x1F0000))
    ran, rc = _select(monkeypatch, build)
    assert rc == 0
    assert ran == [["--port", "COM5", "write-flash", "0xe000", str(build / "boot_app0.bin")]]


def test_a_layout_with_one_slot_needs_no_choice(monkeypatch, tmp_path):
    build = _parts(tmp_path, _entry(1, 0, 0xE000), _entry(0, 0x10, 0x10000))
    assert _select(monkeypatch, build, ()) == ([], 0)


def test_a_port_the_fbuild_daemon_holds_is_freed_once(monkeypatch, tmp_path):
    build = _parts(tmp_path, _entry(1, 0, 0xE000), _entry(0, 0x10, 0x10000), _entry(0, 0x11, 0x1F0000))
    stopped = []
    monkeypatch.setattr(toolchain, "_stop_fbuild_daemon", lambda: stopped.append(1))
    ran, rc = _select(monkeypatch, build, ((1, "Access is denied."), (0, "")))
    assert (len(ran), rc, stopped) == (2, 0, [1])
