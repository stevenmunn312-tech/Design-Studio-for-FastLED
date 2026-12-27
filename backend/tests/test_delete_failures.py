"""Deleting a saved project or pattern reports failure while its file is still
there, and keeps what it knows about that file."""
import json
from pathlib import Path

import storage


def _project(pid="p1"):
    return {"id": pid, "name": "Rig", "createdAt": 1, "updatedAt": 1000,
            "workspace": {"nodes": [], "edges": [], "trusted": True}}


def _lock(monkeypatch, method: str, file_name: str):
    """What a sync client or antivirus holding the file does to `method`."""
    real = getattr(Path, method)

    def locked(self, *args, **kwargs):
        if self.name == file_name:
            raise PermissionError(32, "file in use")
        return real(self, *args, **kwargs)

    monkeypatch.setattr(Path, method, locked)


def _restart():
    """What a restarted helper has lost: everything it kept in memory."""
    storage._project_index.clear()


def test_locked_project_file_fails_the_delete_and_stays_trusted(client, monkeypatch):
    assert client.post("/api/projects", json=_project()).json()["ok"]
    _lock(monkeypatch, "unlink", "Rig.fastled-project.json")

    reply = client.delete("/api/projects/p1")

    assert reply.status_code == 500
    assert reply.json()["ok"] is False
    assert "in use" in reply.json()["error"]
    listed = client.get("/api/projects").json()["projects"]
    assert [p["id"] for p in listed] == ["p1"]
    assert listed[0]["workspace"]["trusted"] is True
    assert "p1" in json.loads(storage._PROJECT_LEDGER.read_text(encoding="utf-8"))


def test_hand_made_project_copy_that_cannot_be_set_aside_fails_the_delete(client, monkeypatch):
    assert client.post("/api/projects", json=_project()).json()["ok"]
    copy = storage._PROJECTS_DIR / "backup.fastled-project.json"
    copy.write_text(json.dumps(_project()), encoding="utf-8")
    _lock(monkeypatch, "rename", copy.name)

    reply = client.delete("/api/projects/p1").json()

    assert reply["ok"] is False and copy.name in reply["error"]
    assert copy.exists()


def test_project_locked_against_reading_fails_the_delete(client, monkeypatch):
    assert client.post("/api/projects", json=_project()).json()["ok"]
    client.get("/api/projects")
    path = storage._PROJECTS_DIR / "Rig.fastled-project.json"
    path.write_text(json.dumps({**_project(), "updatedAt": 2000}), encoding="utf-8")
    _lock(monkeypatch, "read_bytes", path.name)
    _lock(monkeypatch, "unlink", path.name)
    _lock(monkeypatch, "rename", path.name)

    assert client.delete("/api/projects/p1").json()["ok"] is False


def test_locked_pattern_file_fails_the_delete(client, monkeypatch):
    assert client.post("/api/patterns", json={"id": "a", "name": "A", "subgraph": {}}).json()["ok"]
    _lock(monkeypatch, "unlink", "A.json")

    reply = client.delete("/api/patterns/a")

    assert reply.status_code == 500
    assert reply.json()["ok"] is False and "A.json" in reply.json()["error"]
    assert [p["id"] for p in client.get("/api/patterns").json()["patterns"]] == ["a"]


def test_pattern_locked_against_reading_fails_the_delete(client, monkeypatch):
    assert client.post("/api/patterns", json={"id": "a", "name": "A", "subgraph": {}}).json()["ok"]
    client.get("/api/patterns")
    _lock(monkeypatch, "read_text", "A.json")

    assert client.delete("/api/patterns/a").json()["ok"] is False


def _hand_placed_pattern(pid="a"):
    storage._PATTERNS_DIR.mkdir(parents=True, exist_ok=True)
    path = storage._PATTERNS_DIR / "Placed.json"
    path.write_text(json.dumps({"id": pid, "name": "Placed", "subgraph": {}}), encoding="utf-8")
    return path


def test_pattern_locked_before_it_was_ever_listed_fails_the_delete(client, monkeypatch):
    path = _hand_placed_pattern()
    _lock(monkeypatch, "read_text", path.name)

    reply = client.delete("/api/patterns/a")

    assert reply.status_code == 500
    assert reply.json()["ok"] is False and path.name in reply.json()["error"]
    assert path.exists()


def test_pattern_locked_after_its_save_but_never_listed_fails_the_delete(client, monkeypatch):
    assert client.post("/api/patterns", json={"id": "a", "name": "A", "subgraph": {}}).json()["ok"]
    _lock(monkeypatch, "read_text", "A.json")

    assert client.delete("/api/patterns/a").json()["ok"] is False


def test_a_locked_file_does_not_fail_the_delete_of_a_pattern_that_was_removed(client, monkeypatch):
    path = _hand_placed_pattern("other")
    assert client.post("/api/patterns", json={"id": "a", "name": "A", "subgraph": {}}).json()["ok"]
    _lock(monkeypatch, "read_text", path.name)

    assert client.delete("/api/patterns/a").json() == {"ok": True}
    assert not (storage._PATTERNS_DIR / "A.json").exists()


def test_deleting_an_id_with_no_file_succeeds_when_every_file_reads(client):
    _hand_placed_pattern("other")

    assert client.delete("/api/patterns/nobody").json() == {"ok": True}


def _hand_placed_project(pid="p1", name="Placed"):
    storage._PROJECTS_DIR.mkdir(parents=True, exist_ok=True)
    path = storage._PROJECTS_DIR / f"{name}.fastled-project.json"
    path.write_text(json.dumps({**_project(pid), "name": name}), encoding="utf-8")
    return path


def test_project_locked_before_it_was_ever_listed_fails_the_delete(client, monkeypatch):
    storage._PROJECT_LEDGER.write_text("{}", encoding="utf-8")
    path = _hand_placed_project()
    _lock(monkeypatch, "read_bytes", path.name)

    reply = client.delete("/api/projects/p1")

    assert reply.status_code == 500
    assert reply.json()["ok"] is False and path.name in reply.json()["error"]
    assert path.exists()


def test_a_locked_file_does_not_fail_the_delete_of_a_project_that_was_removed(client, monkeypatch):
    path = _hand_placed_project("other")
    assert client.post("/api/projects", json=_project()).json()["ok"]
    storage._project_index.pop(path, None)
    _lock(monkeypatch, "read_bytes", path.name)

    assert client.delete("/api/projects/p1").json() == {"ok": True}
    assert not (storage._PROJECTS_DIR / "Rig.fastled-project.json").exists()


def test_a_locked_project_known_to_be_another_does_not_fail_a_delete(client, monkeypatch):
    path = _hand_placed_project("other")
    client.get("/api/projects")
    _lock(monkeypatch, "read_bytes", path.name)

    assert client.delete("/api/projects/nobody").json() == {"ok": True}


def test_a_locked_file_read_before_a_restart_does_not_fail_an_absent_pattern(client, monkeypatch):
    path = _hand_placed_pattern("other")
    client.get("/api/patterns")
    _restart()
    _lock(monkeypatch, "read_text", path.name)
    _lock(monkeypatch, "unlink", path.name)

    assert client.delete("/api/patterns/nobody").json() == {"ok": True}
    assert path.exists()


def test_a_pattern_locked_after_a_restart_still_fails_its_own_delete(client, monkeypatch):
    path = _hand_placed_pattern("a")
    client.get("/api/patterns")
    _restart()
    path.write_text(json.dumps({"id": "a", "name": "Newer", "subgraph": {}}), encoding="utf-8")
    real = Path.read_text

    def locked(self, *args, **kwargs):
        if self.name == path.name:
            raise PermissionError(32, "file in use")
        return real(self, *args, **kwargs)

    monkeypatch.setattr(Path, "read_text", locked)

    assert client.delete("/api/patterns/a").json()["ok"] is False


def test_a_locked_pattern_changed_since_it_was_read_may_be_the_one_asked_for(client, monkeypatch):
    path = _hand_placed_pattern("other")
    client.get("/api/patterns")
    path.write_text(json.dumps({"id": "nobody", "name": "Synced over", "subgraph": {}}), encoding="utf-8")
    _lock(monkeypatch, "read_text", path.name)

    assert client.delete("/api/patterns/nobody").json()["ok"] is False


def test_a_locked_file_read_before_a_restart_does_not_fail_an_absent_project(client, monkeypatch):
    path = _hand_placed_project("other")
    client.get("/api/projects")
    _restart()
    _lock(monkeypatch, "read_bytes", path.name)

    assert client.delete("/api/projects/nobody").json() == {"ok": True}
    assert path.exists()


def test_a_project_locked_after_a_restart_still_fails_its_own_delete(client, monkeypatch):
    assert client.post("/api/projects", json=_project()).json()["ok"]
    _restart()
    _lock(monkeypatch, "read_bytes", "Rig.fastled-project.json")

    reply = client.delete("/api/projects/p1").json()

    assert reply["ok"] is False and "Rig.fastled-project.json" in reply["error"]
    assert (storage._PROJECTS_DIR / "Rig.fastled-project.json").exists()
