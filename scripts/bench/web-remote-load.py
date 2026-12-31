"""Poll a board's Web Remote as phones with its page open do, to measure the cost.

Each phone asks for the readings, waits as the page's script does (the longer of
its table's wait and three reply times) and asks again. The board's frame rate
and longest pause come from the sketch's own telemetry (turn it on in the
Board's settings and read the serial port); this reports the replies. It only
reads: nothing on the board is changed.

    python scripts/bench/web-remote-load.py --host 192.168.1.50 --phones 1 --seconds 20
    python scripts/bench/web-remote-load.py --host shelf.local --phones 2 --spectrum --load-page --seconds 20

--phones 0 sends nothing after the first request, for the figure with no phone.
--load-page has each phone load the whole page once before it polls.
"""
import argparse
import http.client
import socket
import statistics
import sys
import threading
import time
from dataclasses import dataclass, field

# The page's own waits (phonePageLiveScript.ts) and its reply timeout.
WAIT_MS = {"spectrum": 100, "live": 250, "idle": 1000}
TIMEOUT_S = 5.0


def next_wait(kind: str, last_reply_ms: float) -> float:
    """The page's wait after a reply, in ms: never less than three reply times."""
    return max(WAIT_MS[kind], 3 * last_reply_ms)


@dataclass
class Results:
    replies: list[float] = field(default_factory=list)
    failed: int = 0


def cut(sock: socket.socket) -> None:
    """End a connection from another thread, which wakes a read waiting on it."""
    try:
        sock.shutdown(socket.SHUT_RDWR)
    except OSError:
        pass


def fetch(host: str, path: str) -> float:
    """One GET, read to its end. Returns the time it took in ms.

    The page gives up on a request after its timeout however the bytes arrive; a
    socket timeout alone would start again with each of them.
    """
    started = time.monotonic()
    connection = http.client.HTTPConnection(host, timeout=TIMEOUT_S)
    limit = None
    try:
        connection.connect()
        limit = threading.Timer(max(0.0, TIMEOUT_S - (time.monotonic() - started)), cut, [connection.sock])
        limit.daemon = True
        limit.start()
        connection.request("GET", path)
        response = connection.getresponse()
        response.read()
        # A cut reply of no stated length reads as a whole one.
        if time.monotonic() - started >= TIMEOUT_S:
            raise TimeoutError("timed out")
        if response.status != 200:
            raise http.client.HTTPException(f"HTTP {response.status}")
    finally:
        if limit is not None:
            limit.cancel()
        connection.close()
    return (time.monotonic() - started) * 1000


def timed(host: str, path: str, results: Results) -> float | None:
    try:
        took = fetch(host, path)
    except (OSError, http.client.HTTPException):
        results.failed += 1
        return None
    results.replies.append(took)
    return took


def phone(host: str, spectrum: bool, stop: threading.Event, polls: Results, pages: Results | None) -> None:
    if pages is not None:
        timed(host, "/", pages)
    path, kind = ("/s?f=1", "spectrum") if spectrum else ("/s", "live")
    while not stop.is_set():
        took = timed(host, path, polls)
        # After a failure the page tries again at its slowest pace.
        wait = WAIT_MS["idle"] if took is None else next_wait(kind, took)
        stop.wait(wait / 1000)


def summary(replies: list[float]) -> str:
    if not replies:
        return "none answered"
    ordered = sorted(replies)
    # Nearest rank: the smallest reply time that 95 in 100 did not exceed.
    high = ordered[(95 * len(ordered) + 99) // 100 - 1]
    return (f"median {statistics.median_low(ordered):.0f} ms, "
            f"95th percentile {high:.0f} ms, maximum {ordered[-1]:.0f} ms")


def report(args: argparse.Namespace, seconds: float, polls: Results, pages: Results | None) -> None:
    print(f"{args.phones} phone(s), {'with' if args.spectrum else 'no'} Spectrum, {seconds:.0f} s")
    print(f"polls: {len(polls.replies)} answered, {polls.failed} failed; {summary(polls.replies)}")
    if pages is not None:
        print(f"page loads: {len(pages.replies)} answered, {pages.failed} failed; {summary(pages.replies)}")


def wait_out(seconds: float, stop: threading.Event) -> None:
    # In short sleeps, which Ctrl-C can break into on Windows.
    end = time.monotonic() + seconds
    while not stop.is_set() and (left := end - time.monotonic()) > 0:
        time.sleep(min(left, 0.1))


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--host", required=True, help="the board's address, with :port if it is not 80")
    parser.add_argument("--phones", type=int, choices=(0, 1, 2), required=True)
    parser.add_argument("--spectrum", action="store_true", help="poll as a page showing a Spectrum does")
    parser.add_argument("--load-page", action="store_true", help="load the whole page too")
    parser.add_argument("--seconds", type=float, default=20.0)
    args = parser.parse_args(argv)
    host = args.host.removeprefix("http://").rstrip("/")

    try:
        fetch(host, "/s")
    except (OSError, ValueError, http.client.HTTPException) as error:
        print(f"No answer from {host}: {error}", file=sys.stderr)
        return 1
    except KeyboardInterrupt:
        return 130

    polls = Results()
    pages = Results() if args.load_page else None
    stop = threading.Event()
    threads = [threading.Thread(target=phone, args=(host, args.spectrum, stop, polls, pages), daemon=True)
               for _ in range(args.phones)]
    started = time.monotonic()
    interrupted = False
    try:
        for thread in threads:
            thread.start()
        # A page load with no phone polling is one visitor who only loads it.
        if pages is not None and not threads:
            timed(host, "/", pages)
        wait_out(args.seconds, stop)
    except KeyboardInterrupt:
        interrupted = True
    seconds = time.monotonic() - started
    stop.set()
    if not interrupted:
        # A request on its way is let finish, within its own timeout; another
        # Ctrl-C ends the wait for it.
        try:
            for thread in threads:
                thread.join(TIMEOUT_S + 1)
        except KeyboardInterrupt:
            interrupted = True
    report(args, seconds, polls, pages)
    return 130 if interrupted else 0


if __name__ == "__main__":
    sys.exit(main())
