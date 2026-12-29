"""Live output from the studio: Adalight frames streamed over serial, and the
Art-Net/DMX listener behind the preview's DMX input.
"""
from __future__ import annotations

import asyncio
import base64
import socket
import threading
import time

from fastapi import APIRouter, Body, Request
from fastapi.responses import JSONResponse

router = APIRouter()

# ── Live streaming (Adalight) ─────────────────────────────────────────────────
# A lightweight alternative to a compile+flash cycle: once the tiny generic
# Adalight receiver sketch (src/codegen/sketches/streamReceiverGenerator.ts) is flashed
# once, the already-computed live-preview frames can be pushed straight to the
# board over the same serial port at interactive rates. Unlike every other
# serial use in this file, the port has to stay open *across* many small
# per-frame requests (reopening it every frame would blow the frame budget),
# so it's held in module state between /api/stream/start and /api/stream/stop
# rather than scoped to one request's generator lifetime.
_stream_lock = threading.Lock()
_stream_serial = None
_stream_port: str | None = None
_stream_baud: int = 0

# A session ends when its tab stops sending. Closing or reloading the tab
# sends no stop, and the port then stayed held: every upload, monitor and RTC
# set on it answered "in use by a live stream" with no stream to stop, and no
# other program could open it. The tab now sends a stop beacon on `pagehide`,
# so this timeout catches only a crashed tab or browser. The browser sends at
# 30 fps, or an empty keepalive frame every 5 s while it has nothing to send,
# and a Chrome tab hidden for over five minutes may drop to one timer a minute:
# the timeout outlasts that minute, so a hidden tab keeps its stream.
_STREAM_IDLE_TIMEOUT_S = 90.0
# How often the watchdog thread looks, so an abandoned port is freed for other
# programs too, not only when a helper route next asks about it.
_STREAM_REAPER_INTERVAL_S = 5.0
_stream_last_activity: float = 0.0
_stream_reaper: threading.Thread | None = None


def _stream_idle_locked(now: float) -> bool:
    return _stream_serial is not None and now - _stream_last_activity >= _STREAM_IDLE_TIMEOUT_S


def _reap_idle_stream(now: float | None = None) -> bool:
    """Close the session when no frame has arrived for the idle timeout.

    Returns True when it closed one. The close runs outside the lock, as
    `_stream_fail` does, so a port wedged in a write cannot hold the lock.
    """
    global _stream_serial, _stream_port, _stream_baud
    now = time.monotonic() if now is None else now
    with _stream_lock:
        if not _stream_idle_locked(now):
            return False
        ser = _stream_serial
        _stream_serial = None
        _stream_port = None
        _stream_baud = 0
    try:
        ser.close()
    except Exception:
        pass
    return True


def _stream_reaper_loop() -> None:
    global _stream_reaper
    while True:
        time.sleep(_STREAM_REAPER_INTERVAL_S)
        _reap_idle_stream()
        with _stream_lock:
            if _stream_reaper is not threading.current_thread():
                return  # superseded
            if _stream_serial is None:
                # Cleared under the lock that `stream_start` checks it under,
                # so a session opened from here on starts a new watchdog.
                _stream_reaper = None
                return


def _ensure_stream_reaper_locked() -> None:
    global _stream_reaper
    if _stream_reaper is not None and _stream_reaper.is_alive():
        return
    _stream_reaper = threading.Thread(target=_stream_reaper_loop, daemon=True, name="stream-idle-reaper")
    _stream_reaper.start()


def _stream_active() -> bool:
    """A session is open and still being fed. An idle one is closed here, so
    the routes that refuse a streaming port never refuse for an abandoned one."""
    _reap_idle_stream()
    return _stream_serial is not None


def _int_field(payload: dict, key: str, default: int) -> int:
    """An integer body field, `default` when absent or empty.

    Raises ValueError for anything `int()` cannot read, so the route answers
    400 with the field's name instead of a 500 from the bare conversion.
    """
    value = payload.get(key)
    if value is None or value == "":
        return default
    if isinstance(value, bool):
        raise ValueError(f"{key} must be an integer")
    try:
        return int(value)
    except (TypeError, ValueError) as exc:
        raise ValueError(f"{key} must be an integer") from exc


@router.post("/api/stream/start")
def stream_start(payload: dict = Body(...)):
    """Open (or reuse) a serial port for a live-streaming session.

    Body: {"port": "COM5", "baud": 115200}.
    """
    global _stream_serial, _stream_port, _stream_baud, _stream_last_activity
    port = (payload.get("port") or "").strip()
    try:
        baud = _int_field(payload, "baud", 115200)
    except ValueError as exc:
        return JSONResponse({"ok": False, "error": str(exc)}, status_code=400)
    if not port:
        return JSONResponse({"ok": False, "error": "a serial port is required"}, status_code=400)
    try:
        import serial
    except ImportError:
        return JSONResponse({"ok": False, "error": "pyserial is not installed"}, status_code=500)
    with _stream_lock:
        if _stream_serial is not None:
            # Reuse a live session on the same port (reopening can pulse the
            # reset lines). A stale one, left by a closed or reloaded tab or
            # with its handle already closed, is reopened instead.
            live = (not _stream_idle_locked(time.monotonic())
                    and getattr(_stream_serial, "is_open", True))
            if _stream_port == port and _stream_baud == baud and live:
                _stream_last_activity = time.monotonic()
                return {"ok": True}
            try:
                _stream_serial.close()
            except Exception:
                pass
            _stream_serial = None
        try:
            # write_timeout bounds how long a write can block: without it pyserial
            # defaults to an indefinite blocking write, and if the receiver ever
            # falls behind (e.g. mid `FastLED.show()` with interrupts disabled)
            # long enough to back up the OS/driver output buffer, a write would
            # hang forever — see stream_frame's off-thread dispatch for why that
            # matters beyond just this one request.
            #
            # DTR and RTS are cleared before the open, not after: Windows
            # asserts both on an immediate open, and that pulse reboots an
            # auto-reset board, or leaves a native-USB ESP32 waiting in download
            # mode with every frame discarded (see firmware.serial_monitor).
            ser = serial.Serial()
            ser.port = port
            ser.baudrate = baud
            ser.timeout = 0
            ser.write_timeout = 1.0
            ser.dtr = False
            ser.rts = False
            ser.open()
        except Exception as e:
            return JSONResponse({"ok": False, "error": str(e)}, status_code=400)
        _stream_serial = ser
        _stream_port = port
        _stream_baud = baud
        _stream_last_activity = time.monotonic()
        _ensure_stream_reaper_locked()
    return {"ok": True}


# A hard backstop above pyserial's own `write_timeout` (1.0s, set in
# stream_start). In practice a stalled receiver has been observed to make
# Serial.write() block far past that configured timeout on Windows — a known
# limitation of pyserial's overlapped-I/O write path with some USB-serial
# drivers, which don't reliably signal the timeout back through
# GetOverlappedResult when the device stops draining its input buffer. When
# that happens, `write_timeout` alone leaves the write hung forever, which
# used to wedge _stream_lock permanently (every later frame/stop/start request
# would then also block acquiring it) with no error ever surfacing — the
# stream just silently froze. This timeout is enforced independently at the
# asyncio layer, and closing the port's handle from here is what actually
# unblocks (or invalidates) the wedged write in its worker thread, since nothing
# else can interrupt a stuck blocking syscall in Python.
_STREAM_WRITE_TIMEOUT_S = 2.0


def _stream_write_sync(ser, body: bytes) -> None:
    """Blocking write on an already-open port object — runs in a worker
    thread. Takes `ser` directly (rather than reading the module global)
    so it never needs to hold `_stream_lock` for the write itself — only a
    quick snapshot/clear of the shared reference needs the lock, so one
    wedged write can't block every other stream request behind it."""
    ser.write(body)


async def _stream_fail(ser, error: str, status: int) -> JSONResponse:
    """A write failed or timed out — force the port closed and clear the
    session so the frontend's next frame/start sees a clean failure instead
    of silently going nowhere. Closing here (not from the possibly still-
    blocked write thread) is what lets an orphaned wedged write eventually
    unblock, since `Serial.close()` cancels a pending Windows overlapped I/O."""
    global _stream_serial
    with _stream_lock:
        if _stream_serial is ser:
            _stream_serial = None
    try:
        ser.close()
    except Exception:
        pass
    return JSONResponse({"ok": False, "error": error}, status_code=status)


@router.post("/api/stream/frame")
async def stream_frame(request: Request):
    """Write one pre-framed Adalight packet straight to the open stream port.

    The body is already the exact bytes to send (header + checksum + RGB data,
    built client-side by `src/utils/adalight.ts`) — this endpoint is deliberately
    just a thin pipe so per-frame overhead stays minimal.

    The write itself runs via `asyncio.to_thread` rather than inline: this
    process runs a single asyncio event loop, and `Serial.write()` can block
    for up to the port's `write_timeout` if the receiver falls behind. An
    inline blocking write would freeze every other request the helper is
    serving, not just this one — previously this could wedge live streaming
    silently (the frontend's fetch just never resolves) once enough backlog
    built up. `asyncio.wait_for` adds a second, independent bound on top of
    pyserial's own `write_timeout` — see `_STREAM_WRITE_TIMEOUT_S`.
    """
    global _stream_last_activity
    body = await request.body()
    with _stream_lock:
        ser = _stream_serial
        if ser is not None:
            _stream_last_activity = time.monotonic()
    if ser is None:
        return JSONResponse({"ok": False, "error": "stream not started"}, status_code=409)
    if not body:
        # A keepalive: the tab is still there but has no frame it may send
        # (the matrix no longer matches the flashed receiver).
        return {"ok": True}
    try:
        await asyncio.wait_for(asyncio.to_thread(_stream_write_sync, ser, body), timeout=_STREAM_WRITE_TIMEOUT_S)
    except asyncio.TimeoutError:
        return await _stream_fail(ser, "write timed out — the port may be wedged; stream stopped", 500)
    except Exception as e:
        return await _stream_fail(ser, str(e), 500)
    return {"ok": True}


@router.post("/api/stream/stop")
def stream_stop():
    global _stream_serial, _stream_port, _stream_baud
    with _stream_lock:
        if _stream_serial is not None:
            try:
                _stream_serial.close()
            except Exception:
                pass
        _stream_serial = None
        _stream_port = None
        _stream_baud = 0
    return {"ok": True}


@router.get("/api/stream/status")
def stream_status():
    return {"ok": True, "streaming": _stream_active(), "port": _stream_port, "baud": _stream_baud}


# ── Art-Net / DMX preview helper ─────────────────────────────────────────────
# The browser preview can't bind UDP sockets directly, so the local helper keeps
# one listener alive across requests and exposes cached universe snapshots over
# HTTP.
_ARTNET_LIVE_TTL_S = 2.0
_artnet_lock = threading.Lock()
_artnet_socket: socket.socket | None = None
_artnet_thread: threading.Thread | None = None
_artnet_stop_event: threading.Event | None = None
_artnet_port: int = 6454
_artnet_multicast_group: str | None = None
_artnet_error: str | None = None
_artnet_snapshots: dict[int, dict] = {}
# The listener hears the whole network, and a universe number is two bytes
# anyone can send. Without a limit, one sender walking the numbers holds a
# 512-byte table for each of them.
_ARTNET_MAX_UNIVERSES = 64


def _artnet_blank_channels() -> list[int]:
    return [0] * 512


def _artnet_last_packet_ms(snapshot: dict | None) -> int | None:
    if not snapshot or snapshot.get("last_packet_at") is None:
        return None
    return int(float(snapshot["last_packet_at"]) * 1000)


def _artnet_is_live(snapshot: dict | None, now: float | None = None) -> bool:
    if not snapshot or snapshot.get("last_packet_at") is None:
        return False
    now = time.time() if now is None else now
    return now - float(snapshot["last_packet_at"]) <= _ARTNET_LIVE_TTL_S


def _artnet_listening_locked() -> bool:
    return _artnet_socket is not None and _artnet_thread is not None and _artnet_thread.is_alive()


def _artnet_stop_listener(clear_error: bool = False) -> None:
    global _artnet_socket, _artnet_thread, _artnet_stop_event, _artnet_port, _artnet_snapshots, _artnet_error
    with _artnet_lock:
        sock = _artnet_socket
        thread = _artnet_thread
        stop_event = _artnet_stop_event
        _artnet_socket = None
        _artnet_thread = None
        _artnet_stop_event = None
        _artnet_snapshots = {}
        if clear_error:
            _artnet_error = None
    if stop_event is not None:
        stop_event.set()
    if sock is not None:
        try:
            sock.close()
        except Exception:
            pass
    if thread is not None and thread.is_alive():
        thread.join(timeout=1.0)


_SACN_ACN_ID = b"ASC-E1.17\x00\x00\x00"
_SACN_MULTICAST_PREFIX = "239.255."


def sacn_multicast_group(universe: int) -> str:
    """E1.31 multicast group for a universe: 239.255.<hi>.<lo>."""
    u = max(1, min(63999, int(universe)))
    return f"{_SACN_MULTICAST_PREFIX}{(u >> 8) & 0xFF}.{u & 0xFF}"


def _parse_dmx_packet(packet: bytes) -> tuple[int, bytes] | None:
    """(universe, channel bytes) from one Art-Net ArtDmx or sACN (E1.31) data
    packet, whichever this is; None for anything else. The listener accepts
    both on whatever port it is bound to, so a node's protocol choice only
    decides the default port and the multicast join."""
    if len(packet) >= 18 and packet.startswith(b"Art-Net\x00"):
        opcode = packet[8] | (packet[9] << 8)
        if opcode != 0x5000:
            return None
        universe = packet[14] | (packet[15] << 8)
        count = min(((packet[16] << 8) | packet[17]), 512)
        if len(packet) < 18 + count:
            return None
        return universe, packet[18:18 + count]
    if len(packet) >= 126 and packet[4:16] == _SACN_ACN_ID:
        root_vector = int.from_bytes(packet[18:22], "big")
        framing_vector = int.from_bytes(packet[40:44], "big")
        if root_vector != 0x00000004 or framing_vector != 0x00000002:
            return None
        universe = (packet[113] << 8) | packet[114]
        # The DMP property count includes the start code at offset 125.
        count = min(((packet[123] << 8) | packet[124]) - 1, 512)
        if count < 0 or packet[125] != 0 or len(packet) < 126 + count:
            return None
        return universe, packet[126:126 + count]
    return None


# The largest UDP packet. Windows raises on one bigger than the buffer, which
# would end the listener.
_MAX_DATAGRAM = 65535


def _artnet_listener_loop(sock: socket.socket, stop_event: threading.Event) -> None:
    global _artnet_socket, _artnet_thread, _artnet_stop_event, _artnet_error
    try:
        while not stop_event.is_set():
            try:
                packet, _addr = sock.recvfrom(_MAX_DATAGRAM)
            except socket.timeout:
                continue
            except OSError:
                if stop_event.is_set():
                    break
                raise
            parsed = _parse_dmx_packet(packet)
            if parsed is None:
                continue
            universe, payload = parsed
            channels = _artnet_blank_channels()
            channels[:len(payload)] = payload
            now = time.time()
            with _artnet_lock:
                previous = _artnet_snapshots.get(universe)
                if previous is None and len(_artnet_snapshots) >= _ARTNET_MAX_UNIVERSES:
                    quietest = min(_artnet_snapshots, key=lambda key: _artnet_snapshots[key]["last_packet_at"])
                    del _artnet_snapshots[quietest]
                prev_at = float(previous["last_packet_at"]) if previous and previous.get("last_packet_at") is not None else None
                packet_rate = (1.0 / max(0.001, now - prev_at)) if prev_at is not None else 0.0
                _artnet_snapshots[universe] = {
                    "channels": channels,
                    "last_packet_at": now,
                    "packet_rate": packet_rate,
                    "valid": True,
                }
                _artnet_error = None
    except Exception as exc:
        with _artnet_lock:
            _artnet_error = str(exc)
    finally:
        with _artnet_lock:
            if _artnet_socket is sock:
                _artnet_socket = None
            if _artnet_stop_event is stop_event:
                _artnet_stop_event = None
            _artnet_thread = None
        try:
            sock.close()
        except Exception:
            pass


@router.post("/api/artnet/start")
def artnet_start(payload: dict = Body(...)):
    global _artnet_socket, _artnet_thread, _artnet_stop_event, _artnet_port, _artnet_multicast_group, _artnet_error
    try:
        port = _int_field(payload, "port", 6454)
        universe = _int_field(payload, "universe", 0)
    except ValueError as exc:
        return JSONResponse({"ok": False, "error": str(exc)}, status_code=400)
    if port < 1 or port > 65535:
        return JSONResponse({"ok": False, "error": "UDP port must be between 1 and 65535"}, status_code=400)
    # sACN senders usually multicast to the universe's group; joining it is
    # what makes those packets arrive. Unicast and Art-Net need no join.
    protocol = str(payload.get("protocol") or "Art-Net")
    multicast_group = sacn_multicast_group(universe) if protocol == "sACN" else None
    with _artnet_lock:
        if _artnet_listening_locked() and _artnet_port == port and _artnet_multicast_group == multicast_group:
            return {"ok": True}
    _artnet_stop_listener(clear_error=True)
    try:
        sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        sock.bind(("0.0.0.0", port))
        sock.settimeout(0.25)
        if multicast_group is not None:
            membership = socket.inet_aton(multicast_group) + socket.inet_aton("0.0.0.0")
            sock.setsockopt(socket.IPPROTO_IP, socket.IP_ADD_MEMBERSHIP, membership)
    except Exception as exc:
        try:
            sock.close()
        except Exception:
            pass
        return JSONResponse({"ok": False, "error": str(exc)}, status_code=400)
    stop_event = threading.Event()
    thread = threading.Thread(target=_artnet_listener_loop, args=(sock, stop_event), daemon=True, name="artnet-listener")
    with _artnet_lock:
        _artnet_socket = sock
        _artnet_thread = thread
        _artnet_stop_event = stop_event
        _artnet_port = port
        _artnet_multicast_group = multicast_group
        _artnet_error = None
    thread.start()
    return {"ok": True}


@router.post("/api/artnet/stop")
def artnet_stop():
    _artnet_stop_listener(clear_error=True)
    return {"ok": True}


@router.get("/api/artnet/status")
def artnet_status(universe: int = 0):
    with _artnet_lock:
        snapshot = _artnet_snapshots.get(universe)
        listening = _artnet_listening_locked()
        port = _artnet_port
        error = _artnet_error
    return {
        "ok": True,
        "listening": listening,
        "port": port,
        "live": _artnet_is_live(snapshot),
        "packetRate": float(snapshot.get("packet_rate") or 0.0) if snapshot else 0.0,
        "lastPacketAt": _artnet_last_packet_ms(snapshot),
        "error": error,
    }


@router.get("/api/artnet/snapshot")
def artnet_snapshot(universe: int = 0):
    with _artnet_lock:
        snapshot = _artnet_snapshots.get(universe)
    return {
        "ok": True,
        "universe": universe,
        "valid": bool(snapshot and snapshot.get("valid")),
        "live": _artnet_is_live(snapshot),
        "packetRate": float(snapshot.get("packet_rate") or 0.0) if snapshot else 0.0,
        "lastPacketAt": _artnet_last_packet_ms(snapshot),
        "channels": list(snapshot["channels"]) if snapshot else _artnet_blank_channels(),
    }


# ── DDP preview helper ────────────────────────────────────────────────────────
# A second UDP listener, for pixels rather than channels: DDP (Distributed
# Display Protocol, port 4048) carries RGB bytes at a byte offset, so one
# frame may arrive as several packets. The latest bytes are kept as one
# buffer the browser polls for the DDP Input node's frame.

_DDP_LIVE_TTL_S = 2.0
_DDP_MAX_BYTES = 16384 * 3
_ddp_lock = threading.Lock()
_ddp_socket: socket.socket | None = None
_ddp_thread: threading.Thread | None = None
_ddp_stop_event: threading.Event | None = None
_ddp_port: int = 4048
_ddp_error: str | None = None
_ddp_pixels = bytearray(_DDP_MAX_BYTES)
_ddp_last_packet_at: float | None = None
_ddp_packet_rate: float = 0.0


def _parse_ddp_packet(packet: bytes) -> tuple[int, bytes] | None:
    """(byte offset, pixel bytes) from one DDP data packet, or None. The
    10-byte header is flags, sequence, data type, destination id, a 32-bit
    offset and a 16-bit length; a timecode flag adds four bytes before data."""
    if len(packet) < 10 or (packet[0] & 0xC0) != 0x40:
        return None
    header = 14 if packet[0] & 0x10 else 10
    offset = int.from_bytes(packet[4:8], "big")
    length = int.from_bytes(packet[8:10], "big")
    if len(packet) < header + length:
        return None
    return offset, packet[header:header + length]


def _ddp_listener_loop(sock: socket.socket, stop_event: threading.Event) -> None:
    global _ddp_socket, _ddp_thread, _ddp_stop_event, _ddp_error, _ddp_last_packet_at, _ddp_packet_rate
    try:
        while not stop_event.is_set():
            try:
                packet, _addr = sock.recvfrom(_MAX_DATAGRAM)
            except socket.timeout:
                continue
            except OSError:
                if stop_event.is_set():
                    break
                raise
            parsed = _parse_ddp_packet(packet)
            if parsed is None:
                continue
            offset, data = parsed
            if offset >= _DDP_MAX_BYTES:
                continue
            data = data[:_DDP_MAX_BYTES - offset]
            now = time.time()
            with _ddp_lock:
                _ddp_pixels[offset:offset + len(data)] = data
                if _ddp_last_packet_at is not None:
                    _ddp_packet_rate = 1.0 / max(0.001, now - _ddp_last_packet_at)
                _ddp_last_packet_at = now
                _ddp_error = None
    except Exception as exc:
        with _ddp_lock:
            _ddp_error = str(exc)
    finally:
        with _ddp_lock:
            if _ddp_socket is sock:
                _ddp_socket = None
            if _ddp_stop_event is stop_event:
                _ddp_stop_event = None
            _ddp_thread = None
        try:
            sock.close()
        except Exception:
            pass


def _ddp_stop_listener() -> None:
    global _ddp_socket, _ddp_thread, _ddp_stop_event, _ddp_last_packet_at, _ddp_packet_rate, _ddp_error
    with _ddp_lock:
        sock = _ddp_socket
        thread = _ddp_thread
        stop_event = _ddp_stop_event
        _ddp_socket = None
        _ddp_thread = None
        _ddp_stop_event = None
        _ddp_last_packet_at = None
        _ddp_packet_rate = 0.0
        _ddp_error = None
        _ddp_pixels[:] = bytes(_DDP_MAX_BYTES)
    if stop_event is not None:
        stop_event.set()
    if sock is not None:
        try:
            sock.close()
        except Exception:
            pass
    if thread is not None and thread.is_alive():
        thread.join(timeout=1.0)


@router.post("/api/ddp/start")
def ddp_start(payload: dict = Body(...)):
    global _ddp_socket, _ddp_thread, _ddp_stop_event, _ddp_port, _ddp_error
    try:
        port = _int_field(payload, "port", 4048)
    except ValueError as exc:
        return JSONResponse({"ok": False, "error": str(exc)}, status_code=400)
    if port < 1 or port > 65535:
        return JSONResponse({"ok": False, "error": "UDP port must be between 1 and 65535"}, status_code=400)
    with _ddp_lock:
        if _ddp_socket is not None and _ddp_thread is not None and _ddp_thread.is_alive() and _ddp_port == port:
            return {"ok": True}
    _ddp_stop_listener()
    try:
        sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        sock.bind(("0.0.0.0", port))
        sock.settimeout(0.25)
    except Exception as exc:
        try:
            sock.close()
        except Exception:
            pass
        return JSONResponse({"ok": False, "error": str(exc)}, status_code=400)
    stop_event = threading.Event()
    thread = threading.Thread(target=_ddp_listener_loop, args=(sock, stop_event), daemon=True, name="ddp-listener")
    with _ddp_lock:
        _ddp_socket = sock
        _ddp_thread = thread
        _ddp_stop_event = stop_event
        _ddp_port = port
        _ddp_error = None
    thread.start()
    return {"ok": True}


@router.post("/api/ddp/stop")
def ddp_stop():
    _ddp_stop_listener()
    return {"ok": True}


@router.get("/api/ddp/frame")
def ddp_frame(pixels: int = 256):
    """The latest DDP bytes for the first `pixels` pixels, base64."""
    count = max(1, min(_DDP_MAX_BYTES // 3, int(pixels)))
    with _ddp_lock:
        listening = _ddp_socket is not None and _ddp_thread is not None and _ddp_thread.is_alive()
        last = _ddp_last_packet_at
        live = last is not None and time.time() - last <= _DDP_LIVE_TTL_S
        data = bytes(_ddp_pixels[:count * 3])
        rate = _ddp_packet_rate
        error = _ddp_error
        port = _ddp_port
    return {
        "ok": True,
        "listening": listening,
        "port": port,
        "live": live,
        "valid": last is not None,
        "packetRate": float(rate) if live else 0.0,
        "error": error,
        "pixels": base64.b64encode(data).decode("ascii"),
    }
