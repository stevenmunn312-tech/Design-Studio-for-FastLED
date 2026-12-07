"""`/api/health` names the engine versions without starting both engines on
every poll: answers are cached per executable until the file changes."""
import os
from types import SimpleNamespace

import pytest

import tool_versions


@pytest.fixture
def runs(monkeypatch):
    tool_versions.invalidate()
    calls: list[list[str]] = []

    def fake_run(command, **kwargs):
        calls.append(command)
        return SimpleNamespace(stdout=f"version {len(calls)}\n", returncode=0)

    monkeypatch.setattr(tool_versions.subprocess, "run", fake_run)
    yield calls
    tool_versions.invalidate()


def test_repeated_polls_start_the_program_once(tmp_path, runs):
    cli = tmp_path / "arduino-cli.exe"
    cli.write_bytes(b"v1")
    for _ in range(5):
        assert tool_versions.tool_version(str(cli), ["version"]) == "version 1"
    assert runs == [[str(cli), "version"]]


def test_a_replaced_program_is_asked_again(tmp_path, runs):
    # An install or upgrade rewrites the executable.
    cli = tmp_path / "fbuild.exe"
    cli.write_bytes(b"old")
    assert tool_versions.tool_version(str(cli), ["--version"]) == "version 1"
    cli.write_bytes(b"newer build")
    stat = cli.stat()
    os.utime(cli, ns=(stat.st_atime_ns, stat.st_mtime_ns + 1_000_000_000))
    assert tool_versions.tool_version(str(cli), ["--version"]) == "version 2"


def test_invalidate_and_the_ttl_both_refresh(tmp_path, runs, monkeypatch):
    cli = tmp_path / "arduino-cli.exe"
    cli.write_bytes(b"v1")
    tool_versions.tool_version(str(cli), ["version"])
    tool_versions.invalidate()
    assert tool_versions.tool_version(str(cli), ["version"]) == "version 2"
    later = tool_versions.time.monotonic() + tool_versions._TTL_S + 1
    monkeypatch.setattr(tool_versions.time, "monotonic", lambda: later)
    assert tool_versions.tool_version(str(cli), ["version"]) == "version 3"


def test_a_failed_ask_is_retried_sooner(tmp_path, monkeypatch):
    tool_versions.invalidate()
    cli = tmp_path / "fbuild.exe"
    cli.write_bytes(b"v1")
    answers = iter([SimpleNamespace(stdout=""), SimpleNamespace(stdout="fbuild 2.5.21")])
    monkeypatch.setattr(tool_versions.subprocess, "run", lambda command, **kwargs: next(answers))
    assert tool_versions.tool_version(str(cli), ["--version"]) is None
    later = tool_versions.time.monotonic() + tool_versions._FAILED_TTL_S + 1
    monkeypatch.setattr(tool_versions.time, "monotonic", lambda: later)
    assert tool_versions.tool_version(str(cli), ["--version"]) == "fbuild 2.5.21"
    tool_versions.invalidate()


def test_no_executable_starts_nothing(runs):
    assert tool_versions.tool_version(None, ["version"]) is None
    assert runs == []


def test_health_polls_start_each_engine_once(tmp_path, runs, monkeypatch, client):
    import toolchain

    cli = tmp_path / "arduino-cli.exe"
    fb = tmp_path / "fbuild.exe"
    cli.write_bytes(b"cli")
    fb.write_bytes(b"fb")
    monkeypatch.setattr(toolchain, "_ARDUINO_CLI", str(cli))
    monkeypatch.setattr(toolchain, "_FBUILD_BIN", str(fb))
    for _ in range(3):
        body = client.get("/api/health", headers={"Host": "localhost:8008"}).json()
        assert body["ok"] is True and body["version"] and body["fbuildVersion"]
    assert sorted(command[0] for command in runs) == sorted([str(cli), str(fb)])
