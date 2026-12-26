"""Native project dialogs: owned on Windows, AppleScript on macOS, bounded
in time, and one at a time so a dialog lost behind the browser cannot wedge
every later Open or Save As."""
import json
import subprocess
import threading
from types import SimpleNamespace

import storage


def _project() -> dict:
    return {"id": "p-1", "name": "Rig", "updatedAt": 100, "workspace": {"nodes": [], "edges": []}}


def test_windows_open_dialog_is_owned_and_topmost(tmp_path, monkeypatch):
    # The Save dialog had an owner form; the Open dialog did not, and could
    # open behind the browser with the request waiting on it unseen.
    captured = {}

    def fake_run(command, **kwargs):
        captured["command"] = command
        captured["kwargs"] = kwargs
        return SimpleNamespace(stdout=str(tmp_path / "Rig.fastled-project.json"), returncode=0)

    monkeypatch.setattr(storage.subprocess, "run", fake_run)
    chosen = storage._show_windows_open_dialog(tmp_path)

    script = captured["command"][-1]
    assert "OpenFileDialog" in script
    assert "$owner.TopMost = $true" in script
    assert "$dialog.ShowDialog($owner)" in script
    assert "$owner.Dispose()" in script
    assert captured["kwargs"]["timeout"] == storage._DIALOG_TIMEOUT_S
    assert chosen == str(tmp_path / "Rig.fastled-project.json")


def test_an_unanswered_dialog_times_out_as_cancelled_without_a_second_dialog(monkeypatch):
    monkeypatch.setattr(storage.platform, "system", lambda: "Windows")

    def never_answered(command, **kwargs):
        raise subprocess.TimeoutExpired(command, kwargs.get("timeout"))

    monkeypatch.setattr(storage.subprocess, "run", never_answered)
    tk_opened = []
    monkeypatch.setattr(storage, "_show_tk_open_dialog", lambda *a: tk_opened.append(a) or "x")
    monkeypatch.setattr(storage, "_show_tk_save_dialog", lambda *a: tk_opened.append(a) or "x")

    assert storage._show_project_open_dialog() is None
    assert storage._show_project_save_dialog("Rig.fastled-project.json") is None
    assert tk_opened == []


def test_macos_dialogs_use_applescript_never_tk(tmp_path, monkeypatch):
    # FastAPI runs these routes on a worker thread; Tk on macOS must own the
    # main thread, so a Tk dialog there aborts the helper.
    monkeypatch.setattr(storage.platform, "system", lambda: "Darwin")
    commands = []

    def fake_run(command, **kwargs):
        commands.append(command)
        return SimpleNamespace(stdout="/Users/me/Projects/Rig.fastled-project.json\n", returncode=0)

    monkeypatch.setattr(storage.subprocess, "run", fake_run)
    monkeypatch.setattr(storage, "_show_tk_open_dialog", lambda *a: (_ for _ in ()).throw(AssertionError("Tk")))
    monkeypatch.setattr(storage, "_show_tk_save_dialog", lambda *a: (_ for _ in ()).throw(AssertionError("Tk")))

    opened = storage._show_project_open_dialog()
    saved = storage._show_project_save_dialog('Odd "name".fastled-project.json')

    assert str(opened).endswith("Rig.fastled-project.json")
    assert saved is not None
    open_command, save_command = commands
    assert open_command[0] == "/usr/bin/osascript"
    assert "choose file with prompt" in " ".join(open_command)
    assert "choose file name" in " ".join(save_command)
    # Names travel as arguments, never inside the script text.
    assert save_command[-1] == 'Odd "name".fastled-project.json'
    assert save_command[-2] == str(storage._projects_dir())
    assert all('Odd "name"' not in part for part in save_command[:-1])


def test_a_cancelled_macos_dialog_reads_as_cancelled(monkeypatch):
    monkeypatch.setattr(storage.platform, "system", lambda: "Darwin")
    monkeypatch.setattr(storage.subprocess, "run",
                        lambda command, **kwargs: SimpleNamespace(stdout="", stderr="User canceled. (-128)", returncode=1))
    assert storage.open_project_dialog() == {"ok": False, "canceled": True}


def test_a_second_dialog_request_is_refused_while_one_is_open(tmp_path, monkeypatch):
    opened = threading.Event()
    answer = threading.Event()

    def held_dialog():
        opened.set()
        answer.wait(5)
        return None

    monkeypatch.setattr(storage, "_show_project_open_dialog", held_dialog)
    monkeypatch.setattr(storage, "_show_project_save_dialog", lambda initial_file: tmp_path / "Rig.fastled-project.json")
    first = []
    worker = threading.Thread(target=lambda: first.append(storage.open_project_dialog()))
    worker.start()
    try:
        assert opened.wait(5)
        busy_open = storage.open_project_dialog()
        busy_save = storage.save_project_dialog(_project())
        assert busy_open.status_code == 409
        assert busy_save.status_code == 409
        assert not (tmp_path / "Rig.fastled-project.json").exists()
    finally:
        answer.set()
        worker.join(5)
    assert first == [{"ok": False, "canceled": True}]
    # Once the first is answered, the next request opens normally.
    assert storage.save_project_dialog(_project())["ok"] is True


def test_save_as_never_replaces_a_project_the_dialog_did_not_ask_about(tmp_path, monkeypatch):
    # The macOS panel returns the name as typed, without the suffix, so its
    # own overwrite question was about a file that does not exist.
    monkeypatch.setattr(storage, "_PROJECTS_DIR", tmp_path)
    taken = tmp_path / "Rig 2.fastled-project.json"
    taken.write_text(json.dumps({**_project(), "id": "other"}), encoding="utf-8")
    before = taken.read_bytes()
    monkeypatch.setattr(storage, "_show_project_save_dialog", lambda initial_file: tmp_path / "Rig 2")

    saved = storage.save_project_dialog(_project())
    assert taken.read_bytes() == before
    assert saved["path"] == str(tmp_path / "Rig 2 2.fastled-project.json")
    assert saved["project"]["name"] == "Rig 2 2"

    # The name with its suffix is the one the dialog did ask about.
    monkeypatch.setattr(storage, "_show_project_save_dialog", lambda initial_file: taken)
    assert storage.save_project_dialog(_project())["path"] == str(taken)
    assert json.loads(taken.read_text(encoding="utf-8"))["id"] == "p-1"
