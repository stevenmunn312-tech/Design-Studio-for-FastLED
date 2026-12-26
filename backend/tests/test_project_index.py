"""Project saves and listings cost the file they touch, not the whole folder.

An autosave used to parse every project file three times, and a listing
parsed, hashed and re-encoded every one. The in-memory index re-reads only a
file that changed, and the listing sends unchanged bytes as they are, while
the save guards (newer format, stale clock, base) still see every change made
outside the helper.
"""
import json
from pathlib import Path

import storage


def project(pid: str, updated_at: int, count: int = 3, name: str | None = None) -> dict:
    return {"id": pid, "name": name or pid, "updatedAt": updated_at,
            "workspace": {"nodes": [{"id": f"n{i}"} for i in range(count)], "edges": [], "trusted": True}}


def _listing() -> dict:
    response = storage.list_projects()
    assert response.media_type == "application/json"
    return json.loads(response.body)


def _record_reads(monkeypatch) -> list[Path]:
    reads: list[Path] = []
    real_bytes, real_text = Path.read_bytes, Path.read_text

    def read_bytes(self):
        reads.append(self)
        return real_bytes(self)

    def read_text(self, *args, **kwargs):
        reads.append(self)
        return real_text(self, *args, **kwargs)

    monkeypatch.setattr(Path, "read_bytes", read_bytes)
    monkeypatch.setattr(Path, "read_text", read_text)
    return reads


def test_an_autosave_reads_only_its_own_project_file(tmp_path, monkeypatch):
    folder = tmp_path / "Projects"
    monkeypatch.setattr(storage, "_PROJECTS_DIR", folder)
    for index in range(5):
        assert storage.save_project(project(f"other-{index}", 100, count=50))["ok"]
    assert storage.save_project(project("mine", 100))["ok"]
    _listing()  # the index has seen every file

    reads = _record_reads(monkeypatch)
    assert storage.save_project({**project("mine", 200), "baseUpdatedAt": 100})["ok"]

    project_files_read = {path.name for path in reads if path.parent == folder}
    assert project_files_read == {"mine.fastled-project.json"}


def test_a_second_listing_parses_no_unchanged_project(tmp_path, monkeypatch):
    monkeypatch.setattr(storage, "_PROJECTS_DIR", tmp_path / "Projects")
    for index in range(3):
        assert storage.save_project(project(f"p-{index}", 100 + index))["ok"]
    first = _listing()

    parsed: list[str] = []
    real_loads = json.loads

    def recording_loads(text, *args, **kwargs):
        if isinstance(text, (bytes, bytearray)):
            text = text.decode("utf-8")
        parsed.append(text)
        return real_loads(text, *args, **kwargs)

    monkeypatch.setattr(storage.json, "loads", recording_loads)
    second = storage.list_projects()
    monkeypatch.setattr(storage.json, "loads", real_loads)

    assert not [text for text in parsed if '"workspace"' in text]
    assert json.loads(second.body) == first
    assert [p["id"] for p in first["projects"]] == ["p-2", "p-1", "p-0"]


def test_a_listing_sends_each_saved_body_unchanged(tmp_path, monkeypatch):
    monkeypatch.setattr(storage, "_PROJECTS_DIR", tmp_path / "Projects")
    saved = project("rig", 100, count=10)
    assert storage.save_project(dict(saved))["ok"]
    listing = _listing()
    assert listing["ok"] is True
    assert listing["dir"] == str(tmp_path / "Projects")
    assert listing["projects"] == [saved]


def test_a_file_changed_outside_the_helper_still_guards_the_next_save(tmp_path, monkeypatch):
    # The index must not answer from a stale entry: the copy on disk is newer
    # than the save, which must not replace it.
    folder = tmp_path / "Projects"
    monkeypatch.setattr(storage, "_PROJECTS_DIR", folder)
    assert storage.save_project(project("rig", 100, count=23))["ok"]
    _listing()
    path = next(folder.glob("*.json"))
    path.write_text(json.dumps(project("rig", 500, count=30)), encoding="utf-8")

    result = storage.save_project({**project("rig", 300, count=0), "baseUpdatedAt": 100})
    assert result == {"ok": True, "file": path.name}
    assert len(json.loads(path.read_text(encoding="utf-8"))["workspace"]["nodes"]) == 30
    assert storage.save_project({**project("rig", 600, count=1), "baseUpdatedAt": 400}) == {
        "ok": False, "conflict": True, "file": path.name,
    }


def test_a_newer_format_written_outside_the_helper_is_still_seen(tmp_path, monkeypatch):
    folder = tmp_path / "Projects"
    monkeypatch.setattr(storage, "_PROJECTS_DIR", folder)
    assert storage.save_project(project("rig", 100))["ok"]
    path = next(folder.glob("*.json"))
    path.write_text(json.dumps({**project("rig", 100), "formatVersion": 9}), encoding="utf-8")

    result = storage.save_project({**project("rig", 200), "baseUpdatedAt": 100})
    assert result == {"ok": False, "newerFormat": True, "file": path.name}


def test_a_file_python_reads_but_a_browser_cannot_is_left_out(tmp_path, monkeypatch):
    # Python's json reads NaN; JSON.parse does not, and one such file used to
    # make the whole listing fail.
    folder = tmp_path / "Projects"
    monkeypatch.setattr(storage, "_PROJECTS_DIR", folder)
    assert storage.save_project(project("good", 100))["ok"]
    (folder / "odd.fastled-project.json").write_text(
        '{"id": "odd", "name": "odd", "updatedAt": NaN, "workspace": {"nodes": [], "edges": []}}',
        encoding="utf-8")

    assert [p["id"] for p in _listing()["projects"]] == ["good"]


def test_a_deleted_file_leaves_the_index(tmp_path, monkeypatch):
    monkeypatch.setattr(storage, "_PROJECTS_DIR", tmp_path / "Projects")
    assert storage.save_project(project("rig", 100))["ok"]
    _listing()
    storage.delete_project("rig")
    assert _listing()["projects"] == []
    assert not [path for path in storage._project_index if path.parent == tmp_path / "Projects"]


def test_a_file_that_cannot_be_read_is_named_not_reported_as_absent(tmp_path, monkeypatch):
    folder = tmp_path / "Projects"
    monkeypatch.setattr(storage, "_PROJECTS_DIR", folder)
    assert storage.save_project(project("good", 100))["ok"]
    assert storage.save_project(project("locked", 100))["ok"]
    (folder / "damaged.json").write_text('{"id": "damaged", "na', encoding="utf-8")
    (folder / "settings.json").write_text('{"theme": "dark"}', encoding="utf-8")
    _listing()

    real = Path.read_bytes

    def read_bytes(self):
        if self.name.startswith("locked"):
            raise PermissionError(13, "in use")
        return real(self)

    monkeypatch.setattr(Path, "read_bytes", read_bytes)
    listing = _listing()
    assert [entry["id"] for entry in listing["projects"]] == ["good"]
    # The locked file was read before, so its id is known; JSON that is no
    # project says nothing about one.
    assert listing["unreadable"] == [
        {"file": "damaged.json"},
        {"file": "locked.fastled-project.json", "id": "locked"},
    ]


def test_a_folder_that_cannot_be_listed_is_an_error_not_an_empty_library(tmp_path, monkeypatch):
    monkeypatch.setattr(storage, "_PROJECTS_DIR", tmp_path / "Projects")
    monkeypatch.setattr(storage, "_PATTERNS_DIR", tmp_path / "Patterns")

    def away(_path):
        raise PermissionError(13, "network path is away")

    monkeypatch.setattr(storage.os, "listdir", away)
    for response in (storage.list_projects(), storage.list_patterns()):
        assert response.status_code == 503
        assert json.loads(response.body)["ok"] is False


def test_an_unreadable_pattern_file_is_named(tmp_path, monkeypatch):
    monkeypatch.setattr(storage, "_PATTERNS_DIR", tmp_path / "Patterns")
    (tmp_path / "Patterns").mkdir()
    (tmp_path / "Patterns" / "broken.json").write_text("{", encoding="utf-8")
    listing = storage.list_patterns()
    assert listing["patterns"] == []
    assert listing["unreadable"] == [{"file": "broken.json"}]
