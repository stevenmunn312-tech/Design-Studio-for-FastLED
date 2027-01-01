"""The simulated phones of the Web Remote load measurement (scripts/bench/web-remote-load.py)."""

import http.client
import importlib.util
import re
import socket
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from types import ModuleType

import pytest

ROOT = Path(__file__).resolve().parents[2]


def load_script() -> ModuleType:
    spec = importlib.util.spec_from_file_location("web_remote_load", ROOT / "scripts" / "bench" / "web-remote-load.py")
    assert spec and spec.loader
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


load = load_script()


class Board(BaseHTTPRequestHandler):
    asked: list[str] = []
    broken = False

    def do_GET(self) -> None:
        Board.asked.append(self.path)
        body = b"<!doctype html>" if self.path == "/" else b'{"r":"0","c":[],"l":[1]}'
        self.send_response(500 if Board.broken and len(Board.asked) > 1 else 200)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, format: str, *args: object) -> None:
        pass


@pytest.fixture
def board():
    Board.asked, Board.broken = [], False
    server = ThreadingHTTPServer(("127.0.0.1", 0), Board)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    yield f"127.0.0.1:{server.server_address[1]}"
    server.shutdown()
    server.server_close()


def test_waits_as_the_page_does() -> None:
    assert [load.next_wait(kind, 0) for kind in ("spectrum", "live", "idle")] == [100, 250, 1000]
    assert load.next_wait("live", 400) == 1200
    assert load.next_wait("spectrum", 20) == 100


def test_keeps_the_waits_the_page_script_has() -> None:
    script = (ROOT / "src" / "state" / "peripherals" / "phonePage" / "phonePageLiveScript.ts").read_text(encoding="utf-8")
    waits = {name: int(value) for name, value in re.findall(r"const (\w*POLL_MS) = (\d+)", script)}
    assert load.WAIT_MS == {"spectrum": waits["SPECTRUM_POLL_MS"], "live": waits["LIVE_POLL_MS"], "idle": waits["POLL_MS"]}


@pytest.mark.parametrize("part", ["head", "body"])
def test_gives_up_on_the_whole_request_as_the_page_does(part: str, monkeypatch: pytest.MonkeyPatch) -> None:
    """A board that keeps trickling bytes never trips a timeout on any one read."""
    monkeypatch.setattr(load, "TIMEOUT_S", 0.5)
    stop = threading.Event()
    with socket.create_server(("127.0.0.1", 0)) as server:
        def trickle() -> None:
            client, _ = server.accept()
            with client:
                client.recv(1024)
                client.sendall(b"HTTP/1.1 200 OK\r\n" + (b"Content-Length: 50\r\n\r\n" if part == "body" else b"X-Slow: "))
                for _ in range(50):
                    if stop.wait(0.1):
                        return
                    try:
                        client.sendall(b"x")
                    except OSError:
                        return

        thread = threading.Thread(target=trickle, daemon=True)
        thread.start()
        started = time.monotonic()
        with pytest.raises((OSError, http.client.HTTPException)):
            load.fetch(f"127.0.0.1:{server.getsockname()[1]}", "/s")
        assert time.monotonic() - started < 1.5
        stop.set()
        thread.join()


def test_a_late_byte_gives_a_silent_board_no_more_time(monkeypatch: pytest.MonkeyPatch) -> None:
    """The time left is for the whole request: a read that starts late gets only the rest of it."""
    monkeypatch.setattr(load, "TIMEOUT_S", 1.0)
    done = threading.Event()
    with socket.create_server(("127.0.0.1", 0)) as server:
        def late() -> None:
            client, _ = server.accept()
            with client:
                client.recv(1024)
                done.wait(0.8)
                client.sendall(b"H")
                done.wait(10)

        thread = threading.Thread(target=late, daemon=True)
        thread.start()
        started = time.monotonic()
        with pytest.raises(TimeoutError):
            load.fetch(f"127.0.0.1:{server.getsockname()[1]}", "/s")
        assert 0.9 < time.monotonic() - started < 1.4
        done.set()
        thread.join()


def test_sums_up_reply_times() -> None:
    assert load.summary([float(ms) for ms in range(1, 21)]) == "median 10 ms, 95th percentile 19 ms, maximum 20 ms"
    assert load.summary([7.0]) == "median 7 ms, 95th percentile 7 ms, maximum 7 ms"
    assert load.summary([]) == "none answered"


def test_polls_and_loads_the_page(board: str, capsys: pytest.CaptureFixture[str]) -> None:
    assert load.main(["--host", f"http://{board}/", "--phones", "2", "--load-page", "--seconds", "0.6"]) == 0
    assert Board.asked.count("/") == 2
    assert Board.asked.count("/s") >= 4 and set(Board.asked) == {"/", "/s"}
    out = capsys.readouterr().out
    assert re.search(r"polls: \d+ answered, 0 failed", out)
    assert re.search(r"page loads: 2 answered, 0 failed", out)


def test_asks_for_the_spectrum_and_counts_failures(board: str, capsys: pytest.CaptureFixture[str]) -> None:
    Board.broken = True
    assert load.main(["--host", board, "--phones", "1", "--spectrum", "--seconds", "0.3"]) == 0
    assert "/s?f=1" in Board.asked
    assert re.search(r"polls: 0 answered, [1-9]\d* failed", capsys.readouterr().out)


def test_sends_nothing_with_no_phone(board: str, capsys: pytest.CaptureFixture[str]) -> None:
    assert load.main(["--host", board, "--phones", "0", "--seconds", "0.2"]) == 0
    # The one request that finds the board.
    assert Board.asked == ["/s"]
    assert "polls: 0 answered, 0 failed" in capsys.readouterr().out


def test_says_when_the_host_does_not_answer(capsys: pytest.CaptureFixture[str]) -> None:
    with socket.socket() as unused:
        unused.bind(("127.0.0.1", 0))
        port = unused.getsockname()[1]
    assert load.main(["--host", f"127.0.0.1:{port}", "--phones", "1", "--seconds", "5"]) == 1
    captured = capsys.readouterr()
    assert captured.out == ""
    assert captured.err.startswith(f"No answer from 127.0.0.1:{port}: ")
    assert "Traceback" not in captured.err


def test_prints_what_it_has_on_ctrl_c(board: str, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]) -> None:
    def interrupted(seconds: float, stop: threading.Event) -> None:
        stop.wait(0.3)
        raise KeyboardInterrupt

    monkeypatch.setattr(load, "wait_out", interrupted)
    assert load.main(["--host", board, "--phones", "1", "--seconds", "60"]) == 130
    assert re.search(r"polls: [1-9]\d* answered", capsys.readouterr().out)


def test_ends_quietly_on_ctrl_c_before_it_has_found_the_board(monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]) -> None:
    def interrupted(host: str, path: str) -> float:
        raise KeyboardInterrupt

    monkeypatch.setattr(load, "fetch", interrupted)
    assert load.main(["--host", "192.0.2.1", "--phones", "1"]) == 130
    captured = capsys.readouterr()
    assert (captured.out, captured.err) == ("", "")


def test_prints_what_it_has_on_ctrl_c_while_it_waits_for_the_last_replies(
        board: str, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]) -> None:
    def interrupted(thread: threading.Thread, timeout: float | None = None) -> None:
        raise KeyboardInterrupt

    monkeypatch.setattr(load.threading.Thread, "join", interrupted)
    assert load.main(["--host", board, "--phones", "2", "--seconds", "0.3"]) == 130
    assert re.search(r"polls: [1-9]\d* answered", capsys.readouterr().out)
