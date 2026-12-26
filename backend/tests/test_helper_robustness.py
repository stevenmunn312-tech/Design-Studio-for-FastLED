"""Failures of the user's computer that must not take the helper down with them:
a proxy, a non-English code page, a locked file, a cable pulled mid-transfer."""
from __future__ import annotations

import json
import os
import socket
import subprocess
import sys
import threading
import time
from pathlib import Path

import pytest

import desktop.launcher as launcher
import firmware
import radio
import sd_card
import storage
import toolchain


def _serve(replies: list[bytes]) -> int:
    """A one-thread TCP server on this computer giving each caller the next reply."""
    server = socket.socket()
    server.bind(("127.0.0.1", 0))
    server.listen()

    def run():
        with server:
            for reply in replies:
                connection, _address = server.accept()
                with connection:
                    connection.recv(4096)
                    connection.sendall(reply)

    threading.Thread(target=run, daemon=True).start()
    return server.getsockname()[1]


def _http(body: bytes) -> bytes:
    return b"HTTP/1.1 200 OK\r\nContent-Length: %d\r\nConnection: close\r\n\r\n%s" % (len(body), body)


# ── desktop launcher ──────────────────────────────────────────────────────────

def test_the_launcher_never_uses_the_system_proxy_for_its_own_studio():
    # The proxy is read when the opener is made, so this needs a new process.
    port = _serve([_http(b'{"desktop": true, "version": "9"}'), _http(b"ok")])
    script = ("import desktop.launcher as l, sys\n"
              "port = int(sys.argv[1])\n"
              "print(l._running_desktop_version(port), l._wait_until_ready(port, timeout=5))\n")
    env = {**os.environ, "HTTP_PROXY": "http://127.0.0.1:9", "http_proxy": "http://127.0.0.1:9", "NO_PROXY": "", "no_proxy": ""}
    result = subprocess.run([sys.executable, "-c", script, str(port)], capture_output=True, text=True,
                            env=env, timeout=30, cwd=Path(launcher.__file__).resolve().parents[1])
    assert result.stdout.split() == ["9", "True"], result.stderr


def test_another_program_on_the_port_is_not_a_studio():
    port = _serve([b"SSH-2.0-Other\r\n\r\n", b"SSH-2.0-Other\r\n\r\n"])
    assert launcher._running_desktop_version(port) is None
    assert launcher._focus_running_window(port) is False


# ── dialogs and tools in any language ─────────────────────────────────────────

@pytest.mark.skipif(os.name != "nt", reason="needs Windows PowerShell")
@pytest.mark.parametrize("name", ["Lumière é", "灯光 秀"])
def test_a_windows_dialog_path_keeps_its_letters(name):
    script = storage._WINDOWS_DIALOG_SETUP + "[Console]::Out.Write($env:FLS_DIALOG_FILE_NAME)"
    env = {key: value for key, value in os.environ.items() if key != "PYTHONUTF8"}
    chosen = storage._run_dialog_process(
        ["powershell", "-NoProfile", "-STA", "-Command", script], {**env, "FLS_DIALOG_FILE_NAME": name})
    assert chosen == name


@pytest.mark.parametrize("user", ["Ángel", "José", "ユーザー"])
def test_arduino_folders_keep_the_letters_of_the_user_name(tmp_path, monkeypatch, user):
    folder = f"C:/Users/{user}/Arduino"
    stub = tmp_path / "stub.py"
    stub.write_text("import sys, json\nsys.stdout.buffer.write(json.dumps("
                    f"{{'config': {{'directories': {{'user': {folder!r}}}}}}}, ensure_ascii=False).encode('utf-8'))\n",
                    encoding="utf-8")
    monkeypatch.setattr(toolchain, "_ARDUINO_BASE", [sys.executable, str(stub)])
    assert toolchain._arduino_directory("user") == Path(folder)


def test_an_arduino_command_that_prints_nothing_is_no_answer(tmp_path, monkeypatch):
    stub = tmp_path / "stub.py"
    stub.write_text("", encoding="utf-8")
    monkeypatch.setattr(toolchain, "_ARDUINO_BASE", [sys.executable, str(stub)])
    assert toolchain._arduino_directory("user") is None


# ── content folders ───────────────────────────────────────────────────────────

def test_one_locked_legacy_file_does_not_stop_the_helper(tmp_path, monkeypatch):
    legacy, target = tmp_path / "old", tmp_path / "new"
    legacy.mkdir()
    for name in ("a", "locked", "z"):
        (legacy / f"{name}.json").write_text("{}", encoding="utf-8")
    monkeypatch.setattr(storage, "_LEGACY_PATTERNS_DIR", legacy)
    monkeypatch.setattr(storage, "_PATTERNS_DIR", target)
    real = storage.shutil.move

    def move(src, dest):
        if Path(src).stem == "locked":
            raise PermissionError(13, "in use")
        return real(src, dest)

    monkeypatch.setattr(storage.shutil, "move", move)
    assert storage.migrate_legacy_content() == 2
    assert sorted(path.name for path in target.iterdir()) == ["a.json", "z.json"]

    monkeypatch.setattr(storage.shutil, "move", real)
    assert storage.migrate_legacy_content() == 1
    assert not legacy.exists()


def test_a_pattern_holding_infinity_leaves_the_others_listed(client, tmp_path, monkeypatch):
    monkeypatch.setattr(storage, "_PATTERNS_DIR", tmp_path)
    (tmp_path / "good.json").write_text('{"id": "g", "name": "Good"}', encoding="utf-8")
    (tmp_path / "bad.json").write_text('{"id": "b", "name": "Bad", "x": Infinity}', encoding="utf-8")
    listing = client.get("/api/patterns").json()
    assert [pattern["id"] for pattern in listing["patterns"]] == ["g"]
    assert listing["unreadable"] == [{"file": "bad.json", "id": "b"}]


def test_a_rename_that_changes_only_letter_case_keeps_the_save(tmp_path, monkeypatch):
    # macOS and Windows disks ignore case, so both names can be one file.
    monkeypatch.setattr(storage, "_PROJECTS_DIR", tmp_path / "Projects")
    monkeypatch.setattr(storage, "_PATTERNS_DIR", tmp_path / "Patterns")
    for at, name in ((1, "rig"), (2, "Rig")):
        assert storage.save_project({"id": "p", "name": name, "createdAt": 1, "updatedAt": at, "baseUpdatedAt": at - 1,
                                     "workspace": {"nodes": [], "edges": []}})["ok"]
        assert storage.save_pattern({"id": "q", "name": name, "createdAt": at,
                                     "subgraph": {"nodes": [], "edges": []}})["ok"]
    for folder in ("Projects", "Patterns"):
        files = list((tmp_path / folder).glob("*.json"))
        assert [json.loads(path.read_text(encoding="utf-8"))["name"] for path in files] == ["Rig"]


def test_a_long_name_fits_the_byte_limit_of_every_disk():
    for name in ("灯" * 200, "🎄" * 200):
        cleaned = storage._sanitize_filename(name)
        assert cleaned and set(cleaned) == {name[0]}
        assert len(f"{cleaned} 10{storage._PROJECT_FILE_SUFFIX}".encode()) <= 255


# ── SD card, serial, radio, export ────────────────────────────────────────────

def test_an_unreadable_media_folder_does_not_hide_the_card(tmp_path, monkeypatch):
    assert sd_card._listdir(str(tmp_path / "missing")) == []


def test_an_edited_show_of_the_same_size_is_copied(client, tmp_path, monkeypatch):
    monkeypatch.setattr(sd_card, "_removable_drives", lambda: [{"path": str(tmp_path)}])

    def post(data: bytes):
        return client.post("/api/sd-copy",
                           data={"meta": json.dumps({"drive": str(tmp_path), "paths": ["/shows/a.show"]})},
                           files=[("files", ("a.show", data, "application/octet-stream"))]).text

    post(b"old!")
    assert "1 file(s) copied" in post(b"new!")
    assert (tmp_path / "shows" / "a.show").read_bytes() == b"new!"
    assert "1 already present" in post(b"new!")


def test_a_cable_pulled_mid_transfer_ends_with_an_error_line(monkeypatch):
    serial = pytest.importorskip("serial")

    class Unplugged:
        def __init__(self, *args, **kwargs):
            pass

        def __getattr__(self, _name):
            def call(*args, **kwargs):
                raise serial.SerialException("device disconnected")
            return call

        def close(self):
            pass

    monkeypatch.setattr(serial, "Serial", Unplugged)
    monkeypatch.setattr(time, "sleep", lambda _s: None)
    lines = []
    transfer = firmware._serial_send("COM7", [("/shows/a.show", b"x")])
    while True:
        try:
            lines.append(next(transfer))
        except StopIteration as stop:
            assert stop.value is False
            break
    assert any(line.startswith("[error]") for line in lines)


def test_a_station_that_answers_icy_plays(client, monkeypatch):
    port = _serve([b"ICY 200 OK\r\nContent-Type: audio/mpeg\r\n\r\nMUSIC", b"NONSENSE\r\n\r\n"])
    monkeypatch.setattr(radio, "station_host_addresses", lambda _url: (["127.0.0.1"], None))
    url = f"http://station.example.com:{port}/live"
    response = client.get("/api/radio/stream", params={"url": url})
    assert (response.status_code, response.content) == (200, b"MUSIC")
    assert client.get("/api/radio/stream", params={"url": url}).status_code == 502


@pytest.mark.parametrize(("names", "expected"), [
    (("sketch.ino.bin", "sketch.ino.uf2"), "sketch.ino.uf2"),
    (("firmware.bin", "firmware.uf2"), "firmware.uf2"),
])
def test_a_pico_export_is_the_uf2(tmp_path, names, expected):
    for name in names:
        (tmp_path / name).write_bytes(b"\0")
    assert firmware._export_artifact(tmp_path, "rp2040:rp2040:rpipico").name == expected
    assert firmware._export_artifact(tmp_path, "esp32:esp32:esp32").name == names[0]


def test_a_failed_hub75_download_is_tried_again(tmp_path, monkeypatch):
    results = iter([1, 0])

    def fetch(*_args):
        yield "fetching\n"
        return next(results)

    monkeypatch.setattr(toolchain, "_fbuild_hub75_lib_ready", False)
    monkeypatch.setattr(toolchain, "_FBUILD_HUB75_LIB_DIR", tmp_path / "lib" / "hub75")
    monkeypatch.setattr(toolchain, "_fetch_pinned_library", fetch)
    assert "[error]" in "".join(toolchain._ensure_fbuild_hub75_lib())
    assert "fetching" in "".join(toolchain._ensure_fbuild_hub75_lib())
    assert list(toolchain._ensure_fbuild_hub75_lib()) == []


def test_an_oversized_packet_does_not_end_a_listener():
    import streaming

    class Socket:
        """Windows raises on a datagram bigger than the buffer given."""

        def __init__(self):
            self.sizes = []

        def recvfrom(self, size):
            self.sizes.append(size)
            stop.set()
            if size < 65507:
                raise OSError(10040, "message too long")
            return b"\0" * 9000, ("127.0.0.1", 1)

        def close(self):
            pass

    for loop in (streaming._artnet_listener_loop, streaming._ddp_listener_loop):
        stop = threading.Event()
        fake = Socket()
        loop(fake, stop)
        assert fake.sizes == [65535]
