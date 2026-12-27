"""Internet radio for the studio's preview: a relay, and the stream's titles.

A Music Player whose Music Source is Internet Radio plays its stations in the
preview through this relay. The browser can play most stations directly, but
the preview analyses what it plays (levels, beats, spectrum) through Web
Audio, which reads only audio its server shares across origins, and most
station servers do not. Relayed through the helper, every station plays and
drives the analysis.

The relay also asks the station for its ICY metadata, strips it out of the
audio, and keeps the last `StreamTitle` it saw, so the preview can show what
is on air as the board does.

A station URL is held to the same rules as one typed into the studio
(`radioStationUrlProblem` in src/state/player/radioStations.ts) before
anything is fetched. See docs/design/internet-radio.md.
"""
from __future__ import annotations

import http.client
import ipaddress
import re
import socket
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from http.client import BadStatusLine, HTTPException, HTTPResponse

from fastapi import APIRouter
from fastapi.responses import JSONResponse, StreamingResponse

router = APIRouter()

_URL_MAX = 255
# Printable ASCII without the characters a URL never holds raw; the same set
# the studio and the firmware allow.
_URL_CHARS = re.compile(r"^[A-Za-z0-9\-._~:/?\[\]@!$&'()*+,;=%]+$")
_CONNECT_TIMEOUT_S = 8
_CHUNK = 4096
_PLAYLIST_BYTES = 64 * 1024
_TITLES_MAX = 64
_USER_AGENT = "DesignStudioForFastLED/1.0 (radio preview)"

_titles: dict[str, tuple[str, float]] = {}
_titles_lock = threading.Lock()


def station_url_problem(url: str) -> str | None:
    """Why this stream URL cannot be played, or None when it can."""
    text = url.strip()
    if not text:
        return "The stream URL is empty."
    if len(text) > _URL_MAX:
        return f"The stream URL is longer than {_URL_MAX} characters."
    if not re.match(r"(?i)^https?://", text):
        return "The stream URL must start with http:// or https://."
    if not _URL_CHARS.fullmatch(text):
        return "The stream URL holds a space or a character a stream address cannot use."
    parsed = urllib.parse.urlsplit(text)
    if not parsed.hostname:
        return "The stream URL has no host name."
    if parsed.netloc.startswith("["):
        return "The board cannot reach an IPv6 address; use the station's host name."
    if parsed.username or parsed.password:
        return "The stream URL may not carry a user name or password."
    if "#" in text:
        return "The stream URL may not carry a # fragment."
    return None


def _resolve(host: str) -> list[str]:
    return [info[4][0] for info in socket.getaddrinfo(host, None, type=socket.SOCK_STREAM)]


def station_host_addresses(url: str) -> tuple[list[str], str | None]:
    """The addresses the relay may connect to for this URL's host, or why none.

    A station on the home network is ordinary (a local Icecast), so private
    addresses pass. This computer itself and link-local addresses do not: a
    station list comes with a shared project, and the helper answers its own
    loopback requests without the origin check a browser's would get.

    The relay connects to exactly these addresses. Resolving the name a
    second time to connect would let a host answer with a public address
    for this check and with 127.0.0.1 for the connection (DNS rebinding).
    """
    host = urllib.parse.urlsplit(url).hostname or ""
    try:
        addresses = _resolve(host)
    except OSError:
        return [], "The station's host name was not found."
    if not addresses:
        return [], "The station's host name was not found."
    for text in addresses:
        address = ipaddress.ip_address(text.split("%")[0])
        if (address.is_loopback or address.is_link_local or address.is_unspecified
                or address.is_multicast or address.is_reserved):
            return [], "The stream URL points at this computer or a local-only address."
    return list(dict.fromkeys(addresses)), None


def station_host_problem(url: str) -> str | None:
    """Why the relay will not connect to this URL's host, or None."""
    return station_host_addresses(url)[1]


def _pinned_request(url: str) -> urllib.request.Request:
    """A request whose connection goes only to the addresses just checked."""
    addresses, problem = station_host_addresses(url)
    if problem:
        raise urllib.error.URLError(problem)
    request = urllib.request.Request(url, headers={"Icy-MetaData": "1", "User-Agent": _USER_AGENT})
    request.pinned_addresses = (urllib.parse.urlsplit(url).hostname or "", addresses)  # type: ignore[attr-defined]
    return request


def _connect_pinned(addresses: list[str], port: int, timeout, source_address) -> socket.socket:
    """`socket.create_connection` over checked addresses, in resolver order."""
    error: OSError | None = None
    for address in addresses:
        try:
            return socket.create_connection((address, port), timeout, source_address)
        except OSError as exc:
            error = exc
    raise error or OSError("The station's host name was not found.")


class _StationResponse(HTTPResponse):
    """An HTTP response that may open `ICY 200 OK`, as SHOUTcast 1 does."""

    def _read_status(self):
        if not self.fp.peek(4).startswith(b"ICY "):
            return super()._read_status()
        line = self.fp.readline(1024).decode("iso-8859-1").strip()
        match = re.match(r"ICY (\d{3})(?: (.*))?$", line)
        if match is None:
            raise BadStatusLine(line)
        return "HTTP/1.0", int(match.group(1)), match.group(2) or ""


def _pinned_connection_class(base: type[http.client.HTTPConnection], req: urllib.request.Request):
    """`base` connecting to the request's checked addresses for its own host.

    TLS still verifies the certificate and sends SNI for the host name, since
    `HTTPSConnection` wraps the socket with `server_hostname=self.host`. A
    request sent through a proxy names the proxy as its host and is left to
    connect normally: the proxy does its own resolving.
    """
    pinned_host, addresses = getattr(req, "pinned_addresses", ("", []))

    class Pinned(base):  # type: ignore[valid-type, misc]
        response_class = _StationResponse

        def __init__(self, host, *args, **kwargs):
            super().__init__(host, *args, **kwargs)
            if addresses and self.host.lower() == pinned_host.lower():
                self._create_connection = (
                    lambda address, timeout=None, source_address=None:
                    _connect_pinned(addresses, address[1], timeout, source_address))

    return Pinned


class _PinnedOpen:
    """Wraps whichever connection class the standard handler opens with, so
    its own TLS context and arguments pass through unchanged."""

    def do_open(self, http_class, req, **http_conn_args):
        return super().do_open(_pinned_connection_class(http_class, req), req, **http_conn_args)  # type: ignore[misc]


class _PinnedHTTPHandler(_PinnedOpen, urllib.request.HTTPHandler):
    pass


class _PinnedHTTPSHandler(_PinnedOpen, urllib.request.HTTPSHandler):
    pass


class _CheckedRedirects(urllib.request.HTTPRedirectHandler):
    """A redirect is held to the rules its first URL passed, and connects to
    the addresses checked for it."""

    def redirect_request(self, req, fp, code, msg, headers, newurl):
        problem = station_url_problem(newurl)
        if problem:
            raise urllib.error.URLError(problem)
        addresses, problem = station_host_addresses(newurl)
        if problem:
            raise urllib.error.URLError(problem)
        new = super().redirect_request(req, fp, code, msg, headers, newurl)
        if new is not None:
            new.pinned_addresses = (urllib.parse.urlsplit(newurl).hostname or "", addresses)
        return new


_opener = urllib.request.build_opener(_CheckedRedirects, _PinnedHTTPHandler, _PinnedHTTPSHandler)


def _open(url: str) -> HTTPResponse:
    try:
        request = _pinned_request(url)
    except urllib.error.URLError as error:
        raise OSError(str(error.reason)) from error
    return _opener.open(request, timeout=_CONNECT_TIMEOUT_S)  # noqa: S310 - scheme checked above


def _is_playlist(url: str, content_type: str) -> bool:
    kind = content_type.lower()
    path = urllib.parse.urlsplit(url).path.lower()
    return ("mpegurl" in kind or "scpls" in kind or "x-pls" in kind
            or path.endswith((".m3u", ".m3u8", ".pls")))


def playlist_stream_url(text: str) -> str | None:
    """The first stream a .m3u or .pls playlist names, or None."""
    for raw in text.splitlines():
        line = raw.strip()
        if line.lower().startswith("file") and "=" in line:
            line = line.split("=", 1)[1].strip()
        if re.match(r"(?i)^https?://", line) and station_url_problem(line) is None:
            return line
    return None


def stream_title(metadata: bytes) -> str | None:
    """`StreamTitle` from one ICY metadata block, or None when it has none."""
    text = metadata.rstrip(b"\0").decode("utf-8", errors="replace")
    match = re.search(r"StreamTitle='(.*?)';", text, re.S)
    if not match:
        return None
    return re.sub(r"[\x00-\x1f\x7f]+", " ", match.group(1)).strip()[:160]


def _remember_title(url: str, title: str) -> None:
    with _titles_lock:
        _titles[url] = (title, time.time())
        if len(_titles) > _TITLES_MAX:
            oldest = min(_titles, key=lambda key: _titles[key][1])
            del _titles[oldest]


def _read_exact(response: HTTPResponse, size: int) -> bytes:
    data = b""
    while len(data) < size:
        chunk = response.read(size - len(data))
        if not chunk:
            break
        data += chunk
    return data


def relay_audio(response: HTTPResponse, url: str):
    """The station's audio with its ICY metadata blocks taken out."""
    try:
        metaint = int(response.headers.get("icy-metaint") or 0)
    except ValueError:
        metaint = 0
    remaining = metaint
    try:
        with response:
            while True:
                chunk = response.read(min(remaining, _CHUNK) if metaint else _CHUNK)
                if not chunk:
                    return
                yield chunk
                if not metaint:
                    continue
                remaining -= len(chunk)
                if remaining > 0:
                    continue
                length = response.read(1)
                if not length:
                    return
                if length[0]:
                    title = stream_title(_read_exact(response, length[0] * 16))
                    if title is not None:
                        _remember_title(url, title)
                remaining = metaint
    except (OSError, ValueError, HTTPException):
        return


class _RelayResponse(StreamingResponse):
    """A relay that drops its station as soon as the response ends. On a client
    disconnect Starlette cancels the response but never closes a sync
    generator, so the station stayed connected until garbage collection."""

    def __init__(self, station: HTTPResponse, url: str, **kwargs):
        self._station = station
        self._relay = relay_audio(station, url)
        super().__init__(self._relay, **kwargs)

    async def __call__(self, scope, receive, send):
        try:
            await super().__call__(scope, receive, send)
        finally:
            # Cancellation waits for the running `next()`, so the generator
            # is never executing here.
            self._relay.close()
            self._station.close()


@router.get("/api/radio/stream")
def radio_stream(url: str = ""):
    """Relay one station's audio to the preview, following a playlist once."""
    problem = station_url_problem(url)
    if problem:
        return JSONResponse({"ok": False, "error": problem}, status_code=400)
    try:
        response = _open(url)
        content_type = response.headers.get("content-type", "")
        if _is_playlist(url, content_type):
            with response:
                inner = playlist_stream_url(response.read(_PLAYLIST_BYTES).decode("utf-8", errors="replace"))
            if inner is None:
                return JSONResponse({"ok": False, "error": "The playlist names no stream."}, status_code=502)
            response = _open(inner)
            content_type = response.headers.get("content-type", "")
    except (OSError, ValueError, HTTPException) as error:
        return JSONResponse({"ok": False, "error": f"The station did not answer: {error}"}, status_code=502)
    media_type = content_type.split(";")[0].strip() or "audio/mpeg"
    if not media_type.startswith(("audio/", "application/ogg")):
        response.close()
        return JSONResponse({"ok": False, "error": f"The station sent {media_type}, not audio."}, status_code=502)
    return _RelayResponse(
        response,
        url,
        media_type=media_type,
        headers={"Cache-Control": "no-store"},
    )


@router.get("/api/radio/now")
def radio_now(url: str = ""):
    """What the station last said is on air, while the preview plays it."""
    with _titles_lock:
        entry = _titles.get(url.strip())
    return {"ok": True, "title": entry[0] if entry else ""}
