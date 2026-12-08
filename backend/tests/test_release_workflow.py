"""The tag-triggered release: the gate in scripts/release/release_gate.py and
the shape of .github/workflows/release.yml and its call into
desktop-packages.yml (docs/release/versioning-and-releases.md#release-workflow)."""

from __future__ import annotations

import hashlib
import importlib.util
import re
import sys
from pathlib import Path
from typing import Any

import pytest
import yaml

ROOT = Path(__file__).resolve().parents[2]
WORKFLOWS = ROOT / ".github" / "workflows"
_SPEC = importlib.util.spec_from_file_location("release_gate", ROOT / "scripts" / "release" / "release_gate.py")
assert _SPEC and _SPEC.loader
gate = importlib.util.module_from_spec(_SPEC)
sys.modules["release_gate"] = gate
_SPEC.loader.exec_module(gate)

SHA = "a" * 40
OTHER_SHA = "b" * 40
STORE_VARS = {name: "set" for name in gate.MSIX_VARIABLES}


def run(status: str = "completed", conclusion: str | None = "success", *, event: str = "push",
        sha: str = SHA, created: str = "2026-12-08T10:00:00Z", run_id: int = 1) -> dict[str, Any]:
    return {
        "id": run_id, "head_sha": sha, "event": event, "status": status,
        "conclusion": conclusion, "created_at": created,
        "html_url": f"https://github.com/o/r/actions/runs/{run_id}",
    }


class FakeGitHub:
    def __init__(self, *, tags=None, version="1.2.0", compare="ahead", runs=None, releases=None):
        self.tags = {"v1.2.0": SHA} if tags is None else tags
        self.version = version
        self.compare = compare
        # A list of run lists, one per poll; the last repeats.
        self.runs = [[run()]] if runs is None else runs
        self.releases = releases or []
        self.polls = 0

    def resolve_tag(self, tag):
        return self.tags.get(tag)

    def package_version(self, sha):
        return self.version

    def compare_status(self, sha, branch):
        assert branch == "main"
        return self.compare

    def ci_runs(self, sha):
        index = min(self.polls, len(self.runs) - 1)
        self.polls += 1
        return self.runs[index]

    def releases_for_tag(self, tag):
        return self.releases


class FakeClock:
    def __init__(self):
        self.now = 0.0

    def __call__(self):
        return self.now

    def sleep(self, seconds):
        self.now += seconds


def gate_run(client, *, tag="v1.2.0", mode="draft-release", variables=None, **kwargs):
    clock = FakeClock()
    return gate.run_gate(
        client, tag=tag, mode=mode, variables=STORE_VARS if variables is None else variables,
        sleep=clock.sleep, clock=clock, log=lambda _message: None, **kwargs,
    )


def failed(result) -> list[str]:
    return [check.name for check in result.checks if check.blocking and not check.ok]


# ---------------------------------------------------------------- pure rules


@pytest.mark.parametrize("tag, version", [
    ("v1.2.0", "1.2.0"), ("v10.0.31", "10.0.31"),
    ("1.2.0", None), ("v1.2", None), ("v1.2.0-rc.1", None), ("v1.2.0.0", None), ("release-1", None),
])
def test_tag_version_accepts_only_vxyz(tag, version):
    assert gate.tag_version(tag) == version


def test_ci_verdict_ignores_pull_request_runs_and_other_commits():
    runs = [run(event="pull_request"), run(sha=OTHER_SHA)]
    assert gate.ci_verdict(runs, SHA).state == "none"


def test_ci_verdict_newest_run_decides():
    older_pass = run(created="2026-12-08T10:00:00Z", run_id=1)
    newer_fail = run(conclusion="failure", created="2026-12-08T11:00:00Z", run_id=2)
    verdict = gate.ci_verdict([older_pass, newer_fail], SHA)
    assert verdict.state == "refuse"
    assert verdict.run_url.endswith("/2")

    rerun_pass = run(event="workflow_dispatch", created="2026-12-08T12:00:00Z", run_id=3)
    assert gate.ci_verdict([older_pass, newer_fail, rerun_pass], SHA).state == "pass"


@pytest.mark.parametrize("conclusion", ["failure", "cancelled", "timed_out", "skipped", None])
def test_ci_verdict_refuses_anything_but_success(conclusion):
    assert gate.ci_verdict([run(conclusion=conclusion)], SHA).state == "refuse"


def test_ci_verdict_waits_for_a_running_ci():
    assert gate.ci_verdict([run(status="in_progress", conclusion=None)], SHA).state == "wait"


@pytest.mark.parametrize("status, on_main", [
    ("ahead", True), ("identical", True), ("behind", False), ("diverged", False), (None, False),
])
def test_compare_status_means_on_main(status, on_main):
    assert gate.compare_on_branch(status) is on_main


# ---------------------------------------------------------------- the gate


def test_gate_passes_a_green_tag_on_main():
    result = gate_run(FakeGitHub())
    assert result.ok, result.summary()
    assert (result.sha, result.version) == (SHA, "1.2.0")
    assert result.ci_run_url.endswith("/1")


def test_gate_refuses_the_v1_1_0_case_a_failed_ci():
    result = gate_run(FakeGitHub(runs=[[run(conclusion="failure")]]))
    assert failed(result) == ["CI passed on this commit"]


def test_gate_refuses_a_tag_off_main():
    result = gate_run(FakeGitHub(compare="diverged"))
    assert failed(result) == ["On main"]


def test_gate_refuses_a_version_that_disagrees_with_package_json():
    result = gate_run(FakeGitHub(version="1.1.0"))
    assert failed(result) == ["package.json version"]


def test_gate_refuses_a_missing_or_malformed_tag():
    assert failed(gate_run(FakeGitHub(tags={}))) == ["Tag exists"]
    assert "Tag format" in failed(gate_run(FakeGitHub(tags={"v1.2": SHA}), tag="v1.2"))


def test_an_existing_release_blocks_only_a_real_release():
    existing = [{"id": 7, "draft": True, "tag_name": "v1.2.0"}]
    assert failed(gate_run(FakeGitHub(releases=existing))) == ["No release yet"]
    dry = gate_run(FakeGitHub(releases=existing), mode="build")
    assert dry.ok
    assert any(check.name == "No release yet" and not check.ok for check in dry.checks)


def test_unset_store_variables_block_only_a_real_release():
    assert failed(gate_run(FakeGitHub(), variables={})) == ["Store identity variables"]
    assert gate_run(FakeGitHub(), mode="gate-only", variables={}).ok


def test_gate_waits_for_ci_that_is_still_running():
    client = FakeGitHub(runs=[[], [run(status="queued", conclusion=None)],
                              [run(status="in_progress", conclusion=None)], [run()]])
    result = gate_run(client)
    assert result.ok
    assert client.polls == 4


def test_gate_gives_up_when_no_ci_run_appears():
    client = FakeGitHub(runs=[[]])
    result = gate_run(client, no_run_minutes=5, poll_seconds=30)
    assert failed(result) == ["CI passed on this commit"]
    detail = next(check.detail for check in result.checks if check.name == "CI passed on this commit")
    assert "gh workflow run ci.yml --ref v1.2.0" in detail
    assert client.polls == 11  # 0 s to 300 s in 30 s steps


def test_gate_times_out_on_ci_that_never_finishes():
    client = FakeGitHub(runs=[[run(status="in_progress", conclusion=None)]])
    result = gate_run(client, wait_minutes=10, poll_seconds=60)
    assert failed(result) == ["CI passed on this commit"]


def test_gate_does_not_wait_for_ci_once_another_check_refused():
    client = FakeGitHub(compare="behind", runs=[[run(status="in_progress", conclusion=None)]])
    result = gate_run(client)
    assert set(failed(result)) == {"On main", "CI passed on this commit"}
    assert client.polls == 1


def test_draft_prep_refuses_a_moved_tag_or_a_new_release():
    assert gate.draft_prep(FakeGitHub(), tag="v1.2.0", sha=SHA) == []
    assert gate.draft_prep(FakeGitHub(tags={"v1.2.0": OTHER_SHA}), tag="v1.2.0", sha=SHA)
    assert gate.draft_prep(FakeGitHub(releases=[{"id": 1}]), tag="v1.2.0", sha=SHA)


# ---------------------------------------------------------------- checksums


def write_packages(dist: Path, version: str = "1.2.0", *, sidecars: bool = True) -> dict[str, str]:
    dist.mkdir(parents=True, exist_ok=True)
    hashes = {}
    for name in gate.expected_packages(version):
        data = f"package {name}".encode()
        (dist / name).write_bytes(data)
        digest = hashlib.sha256(data).hexdigest()
        hashes[name] = digest
        if sidecars:
            (dist / f"{name}.sha256").write_text(f"{digest}  {name}\n", encoding="utf-8")
    return hashes


def test_checksums_cover_every_package_including_the_store_msix(tmp_path):
    hashes = write_packages(tmp_path)
    text = gate.build_checksums(tmp_path, "1.2.0")
    assert gate.parse_sums(text) == hashes
    assert "DesignStudioForFastLED-1.2.0-windows-x86_64.msix" in text
    assert text.endswith("\n") and ".sha256" not in text


def test_checksums_refuse_a_missing_package(tmp_path):
    write_packages(tmp_path)
    (tmp_path / "DesignStudioForFastLED-1.2.0-macos-arm64.zip").unlink()
    with pytest.raises(ValueError, match="missing"):
        gate.build_checksums(tmp_path, "1.2.0")


def test_checksums_refuse_a_package_of_another_version(tmp_path):
    write_packages(tmp_path, "1.1.0")
    with pytest.raises(ValueError, match="unexpected"):
        gate.build_checksums(tmp_path, "1.2.0")


def test_checksums_refuse_a_package_changed_after_its_build_job(tmp_path):
    write_packages(tmp_path)
    (tmp_path / "DesignStudioForFastLED-1.2.0-linux-x86_64.tar.gz").write_bytes(b"tampered")
    with pytest.raises(ValueError, match="build job recorded"):
        gate.build_checksums(tmp_path, "1.2.0")


def test_release_assets_leave_out_the_msix_and_must_match(tmp_path):
    write_packages(tmp_path)
    text = gate.build_checksums(tmp_path, "1.2.0")
    (tmp_path / "DesignStudioForFastLED-1.2.0-windows-x86_64.msix").unlink()  # not downloaded for the draft
    assets = [path.name for path in gate.verify_assets(tmp_path, text)]
    assert assets == sorted(name for name in gate.expected_packages("1.2.0") if not name.endswith(".msix"))
    assert len(assets) == 4

    (tmp_path / assets[0]).write_bytes(b"swapped")
    with pytest.raises(ValueError, match="records"):
        gate.verify_assets(tmp_path, text)


def test_release_notes_record_the_store_msix_hash(tmp_path):
    hashes = write_packages(tmp_path)
    text = gate.build_checksums(tmp_path, "1.2.0")
    notes = gate.release_notes(tag="v1.2.0", version="1.2.0", sha=SHA, sums_text=text,
                               ci_run_url="https://ci", run_url="https://run")
    msix = "DesignStudioForFastLED-1.2.0-windows-x86_64.msix"
    assert f"`{msix}`, SHA-256 `{hashes[msix]}`" in notes
    assert SHA in notes and "https://ci" in notes


# ---------------------------------------------------------------- workflows


def load(name: str) -> dict[str, Any]:
    return yaml.safe_load((WORKFLOWS / name).read_text(encoding="utf-8"))


def triggers(workflow: dict[str, Any]) -> dict[str, Any]:
    return workflow.get("on", workflow.get(True))  # YAML 1.1 reads a bare `on` as true


def uses_lines(name: str) -> list[str]:
    return [line.strip() for line in (WORKFLOWS / name).read_text(encoding="utf-8").splitlines()
            if re.match(r"\s*(-\s+)?uses:", line)]


@pytest.mark.parametrize("name", ["release.yml", "desktop-packages.yml"])
def test_every_action_is_pinned_to_a_commit(name):
    for line in uses_lines(name):
        target = line.split("uses:", 1)[1].strip()
        if target.startswith("./"):
            continue
        assert re.fullmatch(r"[\w.-]+/[\w.-]+@[0-9a-f]{40} # v\d+", target), line


def test_release_runs_on_version_tags_and_by_hand_only():
    on = triggers(load("release.yml"))
    assert set(on) == {"push", "workflow_dispatch"}
    assert on["push"] == {"tags": ["v[0-9]+.[0-9]+.[0-9]+"]}
    mode = on["workflow_dispatch"]["inputs"]["mode"]
    assert mode["default"] == "gate-only"
    assert mode["options"] == list(gate.MODES)


def test_release_permissions_are_minimal():
    workflow = load("release.yml")
    assert workflow["permissions"] == {}
    jobs = workflow["jobs"]
    writers = {name for name, job in jobs.items() if "write" in (job.get("permissions") or {}).get("contents", "")}
    assert writers == {"draft-release"}
    assert jobs["draft-release"]["permissions"] == {"contents": "write"}
    assert jobs["gate"]["permissions"] == {"contents": "read", "actions": "read"}
    # The called workflow can only narrow what its caller job grants.
    called = load("desktop-packages.yml")["permissions"]
    assert jobs["packages"]["permissions"] == called


def test_release_builds_the_gated_commit_through_desktop_packages():
    jobs = load("release.yml")["jobs"]
    packages = jobs["packages"]
    assert packages["uses"] == "./.github/workflows/desktop-packages.yml"
    assert packages["needs"] == "gate"
    assert packages["with"] == {"package_scope": "all", "ref": "${{ needs.gate.outputs.sha }}"}
    assert "gate" in jobs["checksums"]["needs"] and "packages" in jobs["checksums"]["needs"]
    assert "checksums" in jobs["draft-release"]["needs"]
    assert jobs["draft-release"]["if"] == "${{ needs.gate.outputs.mode == 'draft-release' }}"


def test_release_only_drafts_and_never_touches_tags():
    text = (WORKFLOWS / "release.yml").read_text(encoding="utf-8")
    runs = "\n".join(step.get("run", "") for job in load("release.yml")["jobs"].values()
                     for step in job.get("steps", []))
    assert "gh release create" in runs and "--draft" in runs and "--verify-tag" in runs
    for forbidden in ("git tag", "git push", "gh release edit", "gh release delete", "gh release upload",
                      "--draft=false", "gh api"):
        assert forbidden not in runs, forbidden
    # Untrusted values reach scripts through env, never pasted into run.
    assert "${{" not in runs, "expression interpolated into a run script"
    assert "persist-credentials: false" in text


def test_desktop_packages_can_be_called_without_changing_its_manual_run():
    workflow = load("desktop-packages.yml")
    on = triggers(workflow)
    assert set(on) == {"workflow_dispatch", "workflow_call"}
    manual = on["workflow_dispatch"]["inputs"]["package_scope"]
    assert manual["default"] == "windows-only"
    assert manual["options"] == ["all", "windows-only", "macos-arm64-only", "macos-intel-only", "macos-only", "linux-only"]
    called = on["workflow_call"]["inputs"]
    assert called["package_scope"]["type"] == "string" and called["package_scope"]["default"] == "all"
    assert called["ref"]["type"] == "string" and called["ref"]["default"] == ""
    checkout = workflow["jobs"]["package"]["steps"][0]
    assert checkout["uses"].startswith("actions/checkout@")
    assert checkout["with"] == {"ref": "${{ inputs.ref }}"}
    # The artifacts the release jobs download by name.
    text = (WORKFLOWS / "desktop-packages.yml").read_text(encoding="utf-8")
    assert "name: design-studio-for-fastled-${{ matrix.target }}" in text
    assert "name: msix-store-upload-${{ matrix.target }}" in text
