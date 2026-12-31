"""Send a compiled program to a board over the network.

The board's half is `src/codegen/peripherals/wirelessUpdateCpp.ts`: a web server
on its own port that answers a Digest login and takes the program as one
multipart file. This computer opens the connection, so Windows Firewall has
nothing to ask, and the password is never sent. See
`docs/design/wireless-updates.md`.

The program itself crosses the network unencrypted and holds the Wi-Fi
password, so it goes only to an address on a local network.
"""
import hashlib
import http.client
import ipaddress
import re
import secrets
import socket
import time
from pathlib import Path
from typing import Callable, Generator

PORT = 8032
PATH = "/fls-update"
_USER = "studio"
_CHUNK = 4096
_CONNECT_TIMEOUT_S = 8
# Longer than the board needs to erase and write a block, or to check the MD5.
_REPLY_TIMEOUT_S = 40
# A restart, a Wi-Fi join and the first pass of `loop()`.
_RETURN_TIMEOUT_S = 45


class WirelessError(Exception):
    """A sentence for the user saying why the program was not sent or installed."""


def target_from(value) -> dict | None:
    """The `network` field of an upload request, checked; None when absent."""
    if value is None:
        return None
    if not isinstance(value, dict):
        raise ValueError("network must be an object")
    host, password = value.get("host"), value.get("password")
    if not isinstance(host, str) or not re.fullmatch(r"[A-Za-z0-9.-]{1,253}", host):
        raise ValueError("network.host must be an IP address or a host name")
    if not isinstance(password, str) or not 1 <= len(password) <= 64:
        raise ValueError("network.password is missing")
    return {"host": host, "password": password}


def _on_local_network(address: str) -> bool:
    ip = ipaddress.ip_address(address)
    # `is_private` also covers ranges no board has, such as documentation ones.
    return ip.is_private and not (ip.is_unspecified or ip.is_multicast or ip.is_reserved)


def resolve(host: str) -> str:
    """The board's IPv4 address. A `.local` name some networks do not carry is
    tried again as the plain name, which most routers know from DHCP."""
    names = [host, host[:-6]] if host.lower().endswith(".local") else [host]
    for name in names:
        try:
            found = socket.getaddrinfo(name, PORT, socket.AF_INET, socket.SOCK_STREAM)
        except (OSError, UnicodeError):
            continue
        for entry in found:
            address = entry[4][0]
            if _on_local_network(address):
                return address
            raise WirelessError(f"{host} is at {address}, which is not on your local network. "
                                "Programs hold your Wi-Fi password, so they are only sent to a local address.")
    raise WirelessError(f"No device on your network answers to {host}. Check that the board is powered and on "
                        "the same network, or type its IP address in the board's Network settings.")


def _md5(text: str) -> str:
    return hashlib.md5(text.encode("utf-8"), usedforsecurity=False).hexdigest()


def authorization(challenge: str, method: str, uri: str, password: str, count: int = 1) -> str:
    """The `Authorization` header answering a Digest `WWW-Authenticate`."""
    fields = dict(re.findall(r'(\w+)="([^"]*)"', challenge))
    if not challenge.startswith("Digest ") or not fields.get("nonce") or "realm" not in fields:
        raise WirelessError("The device at that address does not ask for a login the way a board running "
                            "your sketch does, so nothing was sent.")
    nc, cnonce = f"{count:08x}", secrets.token_hex(8)
    signed = _md5(f"{_USER}:{fields['realm']}:{password}")
    response = _md5(f"{signed}:{fields['nonce']}:{nc}:{cnonce}:auth:{_md5(f'{method}:{uri}')}")
    # `uri` before anything quoted that could hold its name: the board reads the first.
    return (f'Digest username="{_USER}", realm="{fields["realm"]}", nonce="{fields["nonce"]}", uri="{uri}", '
            f'qop=auth, nc={nc}, cnonce="{cnonce}", response="{response}", opaque="{fields.get("opaque", "")}"')


def _get(address: str, headers: dict[str, str], timeout: float = _CONNECT_TIMEOUT_S):
    """(status, challenge, body) of one GET on the update page."""
    connection = http.client.HTTPConnection(address, PORT, timeout=timeout)
    try:
        connection.request("GET", PATH, headers={**headers, "Connection": "close"})
        reply = connection.getresponse()
        return reply.status, reply.getheader("WWW-Authenticate", ""), reply.read(512).decode("utf-8", "replace")
    finally:
        connection.close()


def _hello(address: str, password: str, core: str) -> tuple[str, int, bool]:
    """Log in without sending anything: (challenge, free bytes, needs a reset).
    `core` is the chip the program was built for, "esp32" or "esp8266"."""
    try:
        status, challenge, _body = _get(address, {})
    except (OSError, http.client.HTTPException) as exc:
        raise WirelessError(
            f"The board at {address} is not listening for updates. The sketch on it must have been uploaded over "
            "USB once with Wireless updates on, and it must be running.") from exc
    if status != 401:
        raise WirelessError(f"The device at {address} is not a board running your sketch, so nothing was sent.")
    try:
        status, _challenge, body = _get(address, {"Authorization": authorization(challenge, "GET", PATH, password)})
    except (OSError, http.client.HTTPException) as exc:
        raise WirelessError(f"The board at {address} stopped answering. Nothing was sent.") from exc
    if status == 401:
        raise WirelessError("The board does not accept this update password. It keeps the one it was last uploaded "
                            "with: put that one back in the board's Network settings, or upload over USB.")
    space = re.match(r"fls-update (esp32|esp8266) space=(\d+)( reset)?$", body.strip())
    if status != 200 or not space:
        raise WirelessError(f"The device at {address} is not a board running your sketch, so nothing was sent.")
    if space.group(1) != core:
        # An ESP8266 installs an ESP32's program without noticing, and then
        # needs USB. Between ESP32s the board itself refuses the wrong chip's.
        raise WirelessError(f"The board at {address} is an {space.group(1).upper()} and this sketch is built for an "
                            f"{core.upper()}. Nothing was sent. Check the address in the board's Network settings.")
    return challenge, int(space.group(2)), bool(space.group(3))


def send(
    label: str, host: str, password: str, core: str, image: Path, cancelled: Callable[[], bool],
) -> Generator[str, None, bool]:
    """Send `image`, yielding log lines. True once the board has it, False when
    `cancelled()` stopped it. Raises `WirelessError` for everything else."""
    program = image.read_bytes()
    started = time.monotonic()
    yield f"\n=== {label} · upload ===\n  Looking for the board at {host}…\n"
    address = resolve(host)
    challenge, space, needs_reset = _hello(address, password, core)
    if needs_reset:
        raise WirelessError("The board was flashed over USB and has not been reset since, so it cannot restart "
                            "itself. Press its RST button once, then upload again.")
    if len(program) > space:
        raise WirelessError(f"The program is {len(program) // 1024} KB and the board has room for "
                            f"{space // 1024} KB beside the one it is running. Nothing was sent.")
    yield f"  Sending {len(program) // 1024} KB to {address}. The LEDs stay dark until it is done.\n"

    uri = f"{PATH}?size={len(program)}&md5={hashlib.md5(program, usedforsecurity=False).hexdigest()}"
    boundary = f"fls{secrets.token_hex(16)}"
    head = (f'--{boundary}\r\nContent-Disposition: form-data; name="program"; filename="program.bin"\r\n'
            "Content-Type: application/octet-stream\r\n\r\n").encode("ascii")
    tail = f"\r\n--{boundary}--\r\n".encode("ascii")
    connection = http.client.HTTPConnection(address, PORT, timeout=_CONNECT_TIMEOUT_S)
    try:
        connection.putrequest("POST", uri)
        connection.putheader("Authorization", authorization(challenge, "POST", uri, password, 2))
        connection.putheader("Content-Type", f"multipart/form-data; boundary={boundary}")
        connection.putheader("Content-Length", str(len(head) + len(program) + len(tail)))
        connection.putheader("Connection", "close")
        connection.endheaders()
        connection.sock.settimeout(_REPLY_TIMEOUT_S)
        connection.send(head)
        shown = -1
        for at in range(0, len(program), _CHUNK):
            if cancelled():
                yield "\n*** CANCELLED *** Stopped at your request. The board restarts into its old program.\n"
                return False
            connection.send(program[at:at + _CHUNK])
            percent = min(at + _CHUNK, len(program)) * 100 // len(program)
            if percent // 5 != shown // 5:
                shown = percent
                yield f"  Sent {min(at + _CHUNK, len(program)) // 1024} KB ({percent} %)\n"
        connection.send(tail)
        reply = connection.getresponse()
        status, body = reply.status, reply.read(512).decode("utf-8", "replace").strip()
    except (OSError, http.client.HTTPException) as exc:
        raise WirelessError("The connection to the board broke off, so the new program was not installed. The board "
                            "restarts into its old one. Move it closer to the router, or upload over USB.") from exc
    finally:
        connection.close()
    if status != 200 or body != "ok":
        raise WirelessError(f"The board could not install the program ({body or status}). "
                            "It restarts into its old one.")
    yield "  The board has the whole program and is restarting.\n"
    yield from _wait_for_return(address, cancelled)
    yield f"[{label} · upload exit code: 0 · {time.monotonic() - started:.0f}s]\n"
    return True


def _wait_for_return(address: str, cancelled: Callable[[], bool]) -> Generator[str, None, None]:
    """Say whether the new program came back on the network. The upload stands
    either way: the board checked the program before it restarted."""
    time.sleep(2)
    until = time.monotonic() + _RETURN_TIMEOUT_S
    while time.monotonic() < until and not cancelled():
        try:
            if _get(address, {}, timeout=2)[0] == 401:
                yield "  The new program is running and listening for the next update.\n"
                return
        except (OSError, http.client.HTTPException):
            time.sleep(1)
    yield ("  [warning] The board has not come back on the network yet. If its LEDs are running it may have a new "
           "address; if not, upload over USB.\n")
