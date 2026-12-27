"""A serial port held by a streaming response is closed as soon as the browser
goes away. Needs a real server: `TestClient` never disconnects mid-response.
Runs uvicorn on an ephemeral port (never 8008) with a fake serial module."""
import contextlib
import gc
import socket
import threading
import time

import httpx
import pytest
import uvicorn

import app as app_module
import firmware
import radio
import toolchain

# A passing release ends the wait at once; the margin is for a slow runner.
_RELEASE_S = 10


class _QuietPort:
    opened: list["_QuietPort"] = []

    def __init__(self, *args, **kwargs):
        self.port = None
        self.closed = False

    def open(self):
        _QuietPort.opened.append(self)

    in_waiting = 0

    @property
    def is_open(self):
        return not self.closed

    def read(self, _n=1):
        time.sleep(0.05)
        return b""

    def readline(self):
        time.sleep(0.05)
        return b""

    def reset_input_buffer(self):
        pass

    def write(self, _data):
        pass

    def flush(self):
        pass

    def close(self):
        self.closed = True


@pytest.fixture
def server(monkeypatch):
    import serial

    _QuietPort.opened = []
    monkeypatch.setattr(serial, "Serial", _QuietPort)
    probe = socket.socket()
    probe.bind(("127.0.0.1", 0))
    port = probe.getsockname()[1]
    probe.close()
    helper = uvicorn.Server(uvicorn.Config(
        app_module.app, host="127.0.0.1", port=port, log_level="error", lifespan="off"))
    thread = threading.Thread(target=helper.run, daemon=True)
    thread.start()
    deadline = time.monotonic() + _RELEASE_S
    while not helper.started:
        assert thread.is_alive() and time.monotonic() < deadline, "helper did not start"
        time.sleep(0.02)
    # The collector closing an abandoned generator must not pass for a release.
    gc.disable()
    try:
        yield f"http://127.0.0.1:{port}"
    finally:
        gc.enable()
        for name in list(firmware._monitors):
            firmware._release_monitor(name)
        helper.should_exit = True
        helper.force_exit = True
        thread.join(5)


def _closes_soon(port) -> bool:
    deadline = time.monotonic() + _RELEASE_S
    while not port.closed and time.monotonic() < deadline:
        time.sleep(0.02)
    return port.closed


@contextlib.contextmanager
def _reading(request, until: str):
    """An open streaming response, read up to `until`; leaving disconnects."""
    with request as response:
        seen = ""
        # Held until the block ends: dropping a half-read iterator disconnects.
        chunks = response.iter_text()
        for chunk in chunks:
            seen += chunk
            if until in seen:
                break
        yield response
        chunks.close()


def _monitor(base: str, port: str):
    return httpx.stream("GET", f"{base}/api/serial/monitor", params={"port": port}, timeout=30)


def test_serial_monitor_closes_the_port_when_the_browser_disconnects(server):
    with _reading(_monitor(server, "COMFAKE"), "connected to"):
        held = _QuietPort.opened[-1]
        time.sleep(0.2)
        assert not held.closed
    assert _closes_soon(held), "port still held after the client went away"
    assert "COMFAKE" not in firmware._monitors


def test_a_second_monitor_leaves_the_first_reclaimable(server):
    with _reading(_monitor(server, "COMA"), "connected to"):
        first = _QuietPort.opened[-1]
        with _reading(_monitor(server, "COMB"), "connected to"):
            second = _QuietPort.opened[-1]
            assert firmware._release_monitor("COMA") is True
            assert first.closed and not second.closed
        assert _closes_soon(second)


def test_upload_show_closes_the_port_when_the_browser_leaves_mid_transfer(server, monkeypatch):
    def built(*args, **kwargs):
        yield "built\n"
        return 0, "deploy"

    monkeypatch.setattr(toolchain, "_active_engine", lambda: "fbuild")
    monkeypatch.setattr(firmware, "_compile_upload_fbuild", built)
    request = httpx.stream(
        "POST", f"{server}/api/upload-show", data={"meta": '{"port": "COMFAKE"}', "player": "ino"},
        files=[("files", ("song.mp3", b"x" * 16))], timeout=30)
    with _reading(request, "waiting for the board"):
        held = _QuietPort.opened[-1]
        assert not held.closed
    assert _closes_soon(held), "transfer port still held after the client went away"
    # The flash count drops just after the port closes, on the server's thread.
    deadline = time.monotonic() + _RELEASE_S
    while firmware._flash_in_progress() and time.monotonic() < deadline:
        time.sleep(0.02)
    assert not firmware._flash_in_progress()


class _Station:
    """An endless station, as `radio._open` returns one."""

    headers = {"content-type": "audio/mpeg"}
    closed = False

    def read(self, size):
        time.sleep(0.05)
        return b"x" * size

    def close(self):
        self.closed = True

    def __enter__(self):
        return self

    def __exit__(self, *_exc):
        self.close()


def test_radio_relay_drops_the_station_when_the_browser_disconnects(server, monkeypatch):
    station = _Station()
    monkeypatch.setattr(radio, "station_url_problem", lambda url: None)
    monkeypatch.setattr(radio, "_open", lambda url: station)
    request = httpx.stream(
        "GET", f"{server}/api/radio/stream", params={"url": "http://station/live"}, timeout=30)
    with _reading(request, "xxxx"):
        assert not station.closed
    assert _closes_soon(station), "station connection still open after the client went away"
