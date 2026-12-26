"""Native macOS checks: the project dialogs and the removable-drive filter.

Skipped everywhere except a Mac with a desktop session and `FLS_MAC_GUI=1`
set, which is what the manual `macOS Helper Check` workflow provides. The
dialog tests drive the real `osascript` dialogs through the helper's routes,
pressing keys with System Events, and save a screenshot of each dialog to
`FLS_MAC_SCREENSHOTS` (default `artifacts/macos-helper`). The drive tests ask
the real `diskutil` about a disk image and the boot volume; a card reader
cannot be attached to a runner, so that case stays with a person's Mac.
"""
from __future__ import annotations

import json
import os
import platform
import plistlib
import subprocess
import threading
import time
from pathlib import Path

import pytest

import sd_card
import storage

pytestmark = pytest.mark.skipif(
    platform.system() != "Darwin" or os.environ.get("FLS_MAC_GUI") != "1",
    reason="needs a macOS desktop session (FLS_MAC_GUI=1)",
)

SHOTS = Path(os.environ.get("FLS_MAC_SCREENSHOTS", "artifacts/macos-helper"))


def _osascript_running() -> bool:
    return subprocess.run(["pgrep", "-x", "osascript"], capture_output=True).returncode == 0


def _wait_for_dialog(name: str, timeout: float = 20.0) -> None:
    deadline = time.monotonic() + timeout
    while not _osascript_running():
        assert time.monotonic() < deadline, "the dialog process never started"
        time.sleep(0.2)
    # The first panel of a session took longer than 2.5 s to draw on a runner,
    # and the keys went to Finder. Wait for the panel itself.
    while not _dialog_window_open():
        assert time.monotonic() < deadline, "the dialog never drew its window"
        time.sleep(0.5)
    SHOTS.mkdir(parents=True, exist_ok=True)
    # Which app had the keyboard when the panel opened, for the record: the
    # helper's script asks with `activate`, and macOS may not grant it.
    (SHOTS / f"{name}-frontmost.txt").write_text(_system_events(
        "return name of first process whose frontmost is true"), encoding="utf-8")
    # Keys go to the frontmost app, so the test puts the panel there itself.
    _system_events('set frontmost of process "osascript" to true')
    time.sleep(1)
    subprocess.run(["screencapture", "-x", str(SHOTS / f"{name}.png")], check=False)


def _system_events(*lines: str) -> str:
    command = ["/usr/bin/osascript"]
    for line in ('tell application "System Events"', *lines, "end tell"):
        command += ["-e", line]
    result = subprocess.run(command, capture_output=True, text=True, timeout=30)
    return result.stdout.strip() if result.returncode == 0 else f"error: {result.stderr.strip()}"


def _dialog_window_open() -> bool:
    return _system_events('return (count of windows of process "osascript") > 0') == "true"


def _keys(*lines: str) -> None:
    script = ['tell application "System Events"', *lines, "end tell"]
    command = ["/usr/bin/osascript"]
    for line in script:
        command += ["-e", line]
    result = subprocess.run(command, capture_output=True, text=True, timeout=30)
    assert result.returncode == 0, f"System Events could not press keys: {result.stderr.strip()}"


def _in_background(call):
    box: dict = {}

    def run():
        try:
            box["response"] = call()
        except BaseException as error:  # surfaced by the caller
            box["error"] = error

    thread = threading.Thread(target=run, daemon=True)
    thread.start()
    return thread, box


def _finish(thread: threading.Thread, box: dict, timeout: float = 30.0):
    thread.join(timeout)
    if thread.is_alive():
        subprocess.run(["pkill", "-x", "osascript"], check=False)
        thread.join(10)
        pytest.fail("the dialog did not close")
    if "error" in box:
        raise box["error"]
    return box["response"]


def _project(name: str = "Mac Check") -> dict:
    now = int(time.time() * 1000)
    return {"id": "mac-check", "name": name, "createdAt": now, "updatedAt": now,
            "workspace": {"nodes": [], "edges": []}}


def test_open_dialog_returns_the_chosen_file_and_refuses_a_second(client):
    projects = storage._projects_dir()
    target = projects / f"Chosen{storage._PROJECT_FILE_SUFFIX}"
    target.write_text(json.dumps(_project("Chosen")), encoding="utf-8")
    headers = {"Origin": "http://localhost:8008"}

    thread, box = _in_background(lambda: client.post("/api/projects/dialog/open", headers=headers))
    try:
        _wait_for_dialog("open-dialog")
        second = client.post("/api/projects/dialog/open", headers=headers)
        assert second.status_code == 409 and second.json()["busy"] is True
        # Go to the file by its full path, then open it.
        _keys('keystroke "g" using {command down, shift down}', "delay 1.5",
              f'keystroke "{target}"', "delay 1", "key code 36", "delay 1.5", "key code 36")
    finally:
        response = _finish(thread, box)
    body = response.json()
    assert body["ok"] is True, body
    assert body["name"] == target.name
    assert json.loads(body["text"])["name"] == "Chosen"


def test_save_dialog_writes_where_it_was_told(client):
    thread, box = _in_background(lambda: client.post(
        "/api/projects/dialog/save", json=_project(), headers={"Origin": "http://localhost:8008"}))
    try:
        _wait_for_dialog("save-dialog")
        _keys("key code 36")  # Save with the offered name and folder
    finally:
        response = _finish(thread, box)
    body = response.json()
    assert body["ok"] is True, body
    saved = storage._projects_dir() / f"Mac Check{storage._PROJECT_FILE_SUFFIX}"
    assert saved.exists()


def test_a_name_typed_without_its_suffix_never_replaces_another_project(client):
    # The panel returns the name as typed, so it never asks about the project
    # file that the suffix would lead to.
    taken = storage._projects_dir() / f"Rig 2{storage._PROJECT_FILE_SUFFIX}"
    taken.write_text(json.dumps({**_project("Rig 2"), "id": "other"}), encoding="utf-8")
    before = taken.read_bytes()
    thread, box = _in_background(lambda: client.post(
        "/api/projects/dialog/save", json=_project(), headers={"Origin": "http://localhost:8008"}))
    try:
        _wait_for_dialog("save-without-suffix-dialog")
        _keys('keystroke "a" using {command down}', "delay 0.5", 'keystroke "Rig 2"',
              "delay 0.5", "key code 36")
    finally:
        response = _finish(thread, box)
    body = response.json()
    assert body["ok"] is True, body
    assert taken.read_bytes() == before
    assert Path(body["path"]).name == f"Rig 2 2{storage._PROJECT_FILE_SUFFIX}"


def test_escape_cancels_the_dialog(client):
    thread, box = _in_background(lambda: client.post(
        "/api/projects/dialog/open", headers={"Origin": "http://localhost:8008"}))
    try:
        _wait_for_dialog("cancel-dialog")
        _keys("key code 53")
    finally:
        response = _finish(thread, box)
    assert response.json() == {"ok": False, "canceled": True}
    assert not _osascript_running()


def test_an_unanswered_dialog_is_closed(client, monkeypatch):
    monkeypatch.setattr(storage, "_DIALOG_TIMEOUT_S", 4)
    started = time.monotonic()
    response = client.post("/api/projects/dialog/open", headers={"Origin": "http://localhost:8008"})
    assert response.json() == {"ok": False, "canceled": True}
    assert time.monotonic() - started < 15
    time.sleep(0.5)
    assert not _osascript_running()


def _diskutil(path: str) -> dict:
    out = subprocess.run(["/usr/sbin/diskutil", "info", "-plist", path], capture_output=True, check=True)
    return plistlib.loads(out.stdout)


def test_diskutil_names_the_keys_the_filter_reads():
    info = _diskutil("/")
    assert "RemovableMedia" in info or "Removable" in info, sorted(info)
    assert sd_card._mac_volume_is_removable("/") is False


def test_a_disk_image_is_not_offered_as_a_card(tmp_path):
    image = tmp_path / "card.dmg"
    subprocess.run(["hdiutil", "create", "-size", "8m", "-fs", "MS-DOS", "-volname", "FAKECARD",
                    str(image)], check=True, capture_output=True)
    attach = subprocess.run(["hdiutil", "attach", "-plist", "-nobrowse", str(image)],
                            check=True, capture_output=True)
    entities = plistlib.loads(attach.stdout)["system-entities"]
    mount = next(e["mount-point"] for e in entities if e.get("mount-point"))
    try:
        info = _diskutil(mount)
        assert info.get("BusProtocol") == "Disk Image" or info.get("VirtualOrPhysical") == "Virtual", info
        assert sd_card._mac_volume_is_removable(mount) is False
        assert all(drive["path"] != mount for drive in sd_card._removable_drives())
    finally:
        subprocess.run(["hdiutil", "detach", mount, "-force"], check=False, capture_output=True)
