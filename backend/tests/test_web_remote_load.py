"""The simulated phones of the Web Remote load measurement (scripts/bench/web-remote-load.py)."""

import importlib.util
import re
import socket
import threading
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
