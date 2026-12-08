#!/usr/bin/env python3
"""The checks behind .github/workflows/release.yml.

A version tag is released only when:

- it is `vX.Y.Z` and `package.json` at the tagged commit says `X.Y.Z`;
- the tagged commit is on `main`;
- the CI workflow (`ci.yml`) ran on that exact commit, from a push or a run by
  hand, and its newest run there concluded success (the gate waits while it is
  still running);
- no GitHub release, draft or published, exists for the tag yet; and
- the Microsoft Store identity variables are set, so the MSIX is Store-ready.

Subcommands:

- `gate` runs those checks through the GitHub API and writes the commit,
  version and CI run to `$GITHUB_OUTPUT`;
- `checksums` hashes every package the packaging jobs produced into one
  `SHA256SUMS.txt`, after checking each against the hash its build job wrote;
- `draft-prep` re-checks the tag and the releases just before the draft is
  made, verifies the downloaded assets against `SHA256SUMS.txt` and writes the
  draft's notes.

Standard library only: it runs on a bare runner's `python3`. Nothing here
creates, edits or deletes a release or a tag; the workflow's last step makes
the draft with `gh release create --draft --verify-tag`.
See docs/release/versioning-and-releases.md#release-workflow.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Callable, Protocol

TAG_PATTERN = re.compile(r"^v(\d+\.\d+\.\d+)$")
RELEASE_BRANCH = "main"
CI_WORKFLOW = "ci.yml"
# A pull_request run tests GitHub's merge of the branch into its base, not the
# head commit it reports, so only these events prove the commit itself.
CI_EVENTS = frozenset({"push", "workflow_dispatch"})
MODES = ("gate-only", "build", "draft-release")
MSIX_VARIABLES = ("MSIX_IDENTITY_NAME", "MSIX_PUBLISHER", "MSIX_PUBLISHER_DISPLAY_NAME")
PACKAGE_PREFIX = "DesignStudioForFastLED-"
# What desktop-packages.yml makes with package_scope "all"
# (desktop/build.py names them).
PACKAGE_SUFFIXES = (
    "linux-x86_64.tar.gz",
    "macos-arm64.zip",
    "macos-x86_64.zip",
    "windows-x86_64.msix",
    "windows-x86_64.zip",
)
STORE_SUFFIX = ".msix"
CHECKSUMS_NAME = "SHA256SUMS.txt"


# ---------------------------------------------------------------- pure rules


def tag_version(tag: str) -> str | None:
    """`v1.2.3` -> `1.2.3`; anything else (pre-release, no `v`) -> None."""
    match = TAG_PATTERN.match(tag)
    return match.group(1) if match else None


def expected_packages(version: str) -> list[str]:
    return [f"{PACKAGE_PREFIX}{version}-{suffix}" for suffix in PACKAGE_SUFFIXES]


@dataclass(frozen=True)
class CiVerdict:
    state: str  # 'pass' | 'wait' | 'none' | 'refuse'
    detail: str
    run_url: str = ""


def ci_verdict(runs: list[dict[str, Any]], sha: str) -> CiVerdict:
    """Judge the CI runs on one commit. The newest qualifying run decides, so a
    later failure is not hidden by an earlier success, and re-running CI by
    hand after a flaky failure clears it."""
    relevant = [
        run for run in runs
        if run.get("head_sha") == sha and run.get("event") in CI_EVENTS
    ]
    if not relevant:
        return CiVerdict("none", f"no {CI_WORKFLOW} run from a push or by hand on {sha}")
    newest = max(relevant, key=lambda run: (run.get("created_at") or "", run.get("id") or 0))
    url = str(newest.get("html_url") or "")
    status = newest.get("status")
    conclusion = newest.get("conclusion")
    if status != "completed":
        return CiVerdict("wait", f"{CI_WORKFLOW} run is {status}", url)
    if conclusion == "success":
        return CiVerdict("pass", f"{CI_WORKFLOW} concluded success", url)
    return CiVerdict("refuse", f"newest {CI_WORKFLOW} run concluded {conclusion}", url)


def compare_on_branch(status: str | None) -> bool:
    """GitHub's compare of `<sha>...<branch>`: `ahead` or `identical` means the
    branch contains the commit."""
    return status in ("ahead", "identical")


def sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for block in iter(lambda: handle.read(1 << 20), b""):
            digest.update(block)
    return digest.hexdigest()


def parse_sums(text: str) -> dict[str, str]:
    """`<hex>  <name>` lines (sha256sum's format) -> {name: hex}."""
    sums: dict[str, str] = {}
    for line in text.splitlines():
        line = line.strip()
        if not line:
            continue
        digest, _, name = line.partition("  ")
        name = name.lstrip("*")
        if not re.fullmatch(r"[0-9a-f]{64}", digest) or not name:
            raise ValueError(f"not a checksum line: {line!r}")
        sums[name] = digest
    return sums


def build_checksums(dist: Path, version: str) -> str:
    """One `SHA256SUMS.txt` for every package in `dist`. Each package must be
    one desktop-packages.yml was expected to make, and must match the `.sha256`
    file its build job wrote beside it before the upload."""
    packages = sorted(
        path for path in dist.glob(f"{PACKAGE_PREFIX}*")
        if path.is_file() and not path.name.endswith(".sha256")
    )
    names = [path.name for path in packages]
    expected = expected_packages(version)
    missing = [name for name in expected if name not in names]
    unexpected = [name for name in names if name not in expected]
    if missing or unexpected:
        raise ValueError(f"packages differ from the expected set: missing {missing}, unexpected {unexpected}")
    lines = []
    for path in packages:
        digest = sha256_file(path)
        sidecar = path.with_name(path.name + ".sha256")
        if not sidecar.is_file():
            raise ValueError(f"{path.name} has no .sha256 file from its build job")
        recorded = parse_sums(sidecar.read_text(encoding="utf-8")).get(path.name)
        if recorded != digest:
            raise ValueError(f"{path.name} hashes to {digest}, but its build job recorded {recorded}")
        lines.append(f"{digest}  {path.name}\n")
    return "".join(lines)


def verify_assets(dist: Path, sums_text: str) -> list[Path]:
    """The release assets: every package named in the checksums file except the
    Store MSIX, each present in `dist` and matching its recorded hash."""
    sums = parse_sums(sums_text)
    assets = []
    for name, digest in sorted(sums.items()):
        if name.endswith(STORE_SUFFIX):
            continue
        path = dist / name
        if not path.is_file():
            raise ValueError(f"{name} is in {CHECKSUMS_NAME} but was not downloaded")
        actual = sha256_file(path)
        if actual != digest:
            raise ValueError(f"{name} hashes to {actual}, but {CHECKSUMS_NAME} records {digest}")
        assets.append(path)
    if not assets:
        raise ValueError(f"{CHECKSUMS_NAME} names no release assets")
    return assets


def release_notes(*, tag: str, version: str, sha: str, sums_text: str, ci_run_url: str, run_url: str) -> str:
    sums = parse_sums(sums_text)
    store = [(name, digest) for name, digest in sorted(sums.items()) if name.endswith(STORE_SUFFIX)]
    lines = [
        f"<!-- Draft made by the Release workflow. Replace this line with the {version} release notes",
        "     (see CHANGELOG.md), keep the integrity record below, then publish by hand. -->",
        "",
        "## Integrity record",
        "",
        f"- Tag `{tag}` at commit `{sha}`, on `{RELEASE_BRANCH}`.",
        f"- CI passed on that commit: {ci_run_url or 'see the Release run'}",
        f"- Packages built by: {run_url}",
        f"- SHA-256 of every package is in `{CHECKSUMS_NAME}`. Check a download with",
        f"  `sha256sum --check --ignore-missing {CHECKSUMS_NAME}`.",
    ]
    for name, digest in store:
        lines.append(
            f"- Microsoft Store upload (not attached; the Store signs its own copy): `{name}`, SHA-256 `{digest}`."
        )
    return "\n".join(lines) + "\n"


# ---------------------------------------------------------------- GitHub API


class GitHubLike(Protocol):
    def resolve_tag(self, tag: str) -> str | None: ...
    def package_version(self, sha: str) -> str | None: ...
    def compare_status(self, sha: str, branch: str) -> str | None: ...
    def ci_runs(self, sha: str) -> list[dict[str, Any]]: ...
    def releases_for_tag(self, tag: str) -> list[dict[str, Any]]: ...


class GitHub:
    """The few read-only calls the gate needs, with the job's GITHUB_TOKEN."""

    def __init__(self, token: str, repo: str, api_url: str = "https://api.github.com") -> None:
        self.token = token
        self.repo = repo
        self.api_url = api_url.rstrip("/")

    def _get(self, path: str, *, accept: str = "application/vnd.github+json", raw: bool = False) -> Any:
        url = f"{self.api_url}/repos/{self.repo}/{path}"
        request = urllib.request.Request(url, headers={
            "Accept": accept,
            "Authorization": f"Bearer {self.token}",
            "User-Agent": "release-gate",
            "X-GitHub-Api-Version": "2022-11-28",
        })
        for attempt in range(4):
            try:
                with urllib.request.urlopen(request, timeout=30) as response:
                    body = response.read().decode("utf-8")
                return body if raw else json.loads(body)
            except urllib.error.HTTPError as error:
                if error.code == 404:
                    return None
                if error.code < 500 or attempt == 3:
                    raise
            except urllib.error.URLError:
                if attempt == 3:
                    raise
            time.sleep(5 * (attempt + 1))
        return None

    def resolve_tag(self, tag: str) -> str | None:
        ref = self._get(f"git/ref/tags/{urllib.parse.quote(tag)}")
        if not ref:
            return None
        obj = ref["object"]
        for _ in range(5):  # an annotated tag points at a tag object
            if obj["type"] == "commit":
                return obj["sha"]
            if obj["type"] != "tag":
                return None
            obj = self._get(f"git/tags/{obj['sha']}")["object"]
        return None

    def package_version(self, sha: str) -> str | None:
        text = self._get(f"contents/package.json?ref={sha}", accept="application/vnd.github.raw+json", raw=True)
        return json.loads(text).get("version") if text else None

    def compare_status(self, sha: str, branch: str) -> str | None:
        data = self._get(f"compare/{sha}...{urllib.parse.quote(branch)}?per_page=1")
        return data.get("status") if data else None

    def ci_runs(self, sha: str) -> list[dict[str, Any]]:
        data = self._get(f"actions/workflows/{CI_WORKFLOW}/runs?head_sha={sha}&per_page=100")
        return list(data.get("workflow_runs", [])) if data else []

    def releases_for_tag(self, tag: str) -> list[dict[str, Any]]:
        """Every release, draft or published, for the tag. Drafts are listed
        only to a token that can push, so the gate's read-only check sees
        published ones and draft-prep's sees drafts too."""
        found = []
        published = self._get(f"releases/tags/{urllib.parse.quote(tag)}")
        if published:
            found.append(published)
        for page in range(1, 11):
            batch = self._get(f"releases?per_page=100&page={page}") or []
            found.extend(item for item in batch if item.get("tag_name") == tag)
            if len(batch) < 100:
                break
        unique = {item.get("id"): item for item in found}
        return list(unique.values())


# ---------------------------------------------------------------- the gate


@dataclass
class Check:
    name: str
    ok: bool
    detail: str
    blocking: bool = True


@dataclass
class GateResult:
    tag: str
    mode: str
    sha: str = ""
    version: str = ""
    ci_run_url: str = ""
    checks: list[Check] = field(default_factory=list)

    @property
    def ok(self) -> bool:
        return all(check.ok for check in self.checks if check.blocking)

    def summary(self) -> str:
        verdict = "passed" if self.ok else "REFUSED"
        lines = [
            f"### Release gate {verdict}: `{self.tag}` ({self.mode})",
            "",
            "| Check | Result | Detail |",
            "| --- | --- | --- |",
        ]
        for check in self.checks:
            mark = "pass" if check.ok else ("FAIL" if check.blocking else "warning")
            detail = check.detail.replace("|", "\\|")
            lines.append(f"| {check.name} | {mark} | {detail} |")
        return "\n".join(lines) + "\n"


def run_gate(
    client: GitHubLike,
    *,
    tag: str,
    mode: str,
    variables: dict[str, str],
    wait_minutes: float = 75,
    no_run_minutes: float = 5,
    poll_seconds: float = 30,
    sleep: Callable[[float], None] = time.sleep,
    clock: Callable[[], float] = time.monotonic,
    log: Callable[[str], None] = print,
) -> GateResult:
    result = GateResult(tag=tag, mode=mode)
    releasing = mode == "draft-release"

    version = tag_version(tag)
    result.checks.append(Check("Tag format", version is not None,
                               f"`{tag}` is vX.Y.Z" if version else f"`{tag}` is not vX.Y.Z"))
    if mode not in MODES:
        result.checks.append(Check("Mode", False, f"unknown mode `{mode}`"))
    sha = client.resolve_tag(tag)
    result.checks.append(Check("Tag exists", sha is not None,
                               f"points at `{sha}`" if sha else "no such tag on GitHub"))
    if sha is None or version is None:
        return result
    result.sha = sha
    result.version = version

    package_version = client.package_version(sha)
    result.checks.append(Check(
        "package.json version", package_version == version,
        f"`{package_version}` matches the tag" if package_version == version
        else f"package.json at the tag says `{package_version}`, the tag says `{version}`",
    ))

    status = client.compare_status(sha, RELEASE_BRANCH)
    result.checks.append(Check(
        f"On {RELEASE_BRANCH}", compare_on_branch(status),
        f"{RELEASE_BRANCH} contains the commit" if compare_on_branch(status)
        else f"the commit is not on {RELEASE_BRANCH} (compare: {status})",
    ))

    releases = client.releases_for_tag(tag)
    if releases:
        kinds = ", ".join("draft" if item.get("draft") else "published" for item in releases)
        detail = f"a release already exists for the tag ({kinds}); this workflow never touches one"
    else:
        detail = "none yet"
    result.checks.append(Check("No release yet", not releases, detail, blocking=releasing))

    missing = [name for name in MSIX_VARIABLES if not variables.get(name)]
    result.checks.append(Check(
        "Store identity variables", not missing,
        "set" if not missing else f"unset: {', '.join(missing)}; the MSIX would carry test values the Store rejects",
        blocking=releasing,
    ))

    # Waiting for CI is only worth it when nothing else has refused already.
    waiting = result.ok
    start = clock()
    while True:
        verdict = ci_verdict(client.ci_runs(sha), sha)
        elapsed = clock() - start
        if verdict.state in ("pass", "refuse"):
            break
        if not waiting:
            break
        if verdict.state == "none" and elapsed >= no_run_minutes * 60:
            break
        if verdict.state == "wait" and elapsed >= wait_minutes * 60:
            verdict = CiVerdict("refuse", f"timed out after {wait_minutes:g} min: {verdict.detail}", verdict.run_url)
            break
        log(f"Waiting for CI on {sha}: {verdict.detail}")
        sleep(poll_seconds)
    detail = verdict.detail
    if verdict.run_url:
        detail += f" ({verdict.run_url})"
    if verdict.state == "none":
        detail += (f"; {CI_WORKFLOW} skips docs-only commits and runs only on a push's newest commit:"
                   f" start it with `gh workflow run {CI_WORKFLOW} --ref {tag}`, then re-run this workflow")
    result.checks.append(Check("CI passed on this commit", verdict.state == "pass", detail))
    result.ci_run_url = verdict.run_url
    return result


def draft_prep(client: GitHubLike, *, tag: str, sha: str) -> list[str]:
    """Refusals found just before the draft is made, after the long build."""
    problems = []
    now = client.resolve_tag(tag)
    if now != sha:
        problems.append(f"{tag} now points at {now}, not {sha}, which was gated and built")
    releases = client.releases_for_tag(tag)
    if releases:
        problems.append(f"a release for {tag} appeared during the build; it is left alone")
    return problems


# ---------------------------------------------------------------- CLI


def _write_output(values: dict[str, str]) -> None:
    path = os.environ.get("GITHUB_OUTPUT")
    if not path:
        return
    with open(path, "a", encoding="utf-8") as handle:
        for key, value in values.items():
            handle.write(f"{key}={value}\n")


def _write_summary(text: str) -> None:
    path = os.environ.get("GITHUB_STEP_SUMMARY")
    if path:
        with open(path, "a", encoding="utf-8") as handle:
            handle.write(text + "\n")


def _client() -> GitHub:
    token = os.environ.get("GITHUB_TOKEN") or os.environ.get("GH_TOKEN")
    repo = os.environ.get("GITHUB_REPOSITORY")
    if not token or not repo:
        raise SystemExit("GITHUB_TOKEN and GITHUB_REPOSITORY must be set")
    return GitHub(token, repo, os.environ.get("GITHUB_API_URL", "https://api.github.com"))


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    sub = parser.add_subparsers(dest="command", required=True)

    gate = sub.add_parser("gate")
    gate.add_argument("--tag", required=True)
    gate.add_argument("--mode", required=True, choices=MODES)
    gate.add_argument("--wait-minutes", type=float, default=75)
    gate.add_argument("--no-run-minutes", type=float, default=5)
    gate.add_argument("--poll-seconds", type=float, default=30)

    sums = sub.add_parser("checksums")
    sums.add_argument("--dist", type=Path, required=True)
    sums.add_argument("--version", required=True)
    sums.add_argument("--out", type=Path, required=True)

    prep = sub.add_parser("draft-prep")
    prep.add_argument("--tag", required=True)
    prep.add_argument("--sha", required=True)
    prep.add_argument("--version", required=True)
    prep.add_argument("--dist", type=Path, required=True)
    prep.add_argument("--sums", type=Path, required=True)
    prep.add_argument("--ci-run-url", default="")
    prep.add_argument("--assets-out", type=Path, required=True)
    prep.add_argument("--notes-out", type=Path, required=True)

    args = parser.parse_args(argv)

    if args.command == "gate":
        variables = {name: os.environ.get(name, "") for name in MSIX_VARIABLES}
        result = run_gate(
            _client(), tag=args.tag, mode=args.mode, variables=variables,
            wait_minutes=args.wait_minutes, no_run_minutes=args.no_run_minutes,
            poll_seconds=args.poll_seconds,
        )
        summary = result.summary()
        print(summary)
        _write_summary(summary)
        _write_output({
            "tag": result.tag, "mode": result.mode, "sha": result.sha,
            "version": result.version, "ci_run_url": result.ci_run_url,
        })
        return 0 if result.ok else 1

    if args.command == "checksums":
        try:
            text = build_checksums(args.dist, args.version)
        except ValueError as error:
            print(f"Refused: {error}", file=sys.stderr)
            return 1
        args.out.write_text(text, encoding="utf-8", newline="\n")
        print(text)
        _write_summary(f"### {CHECKSUMS_NAME}\n\n```\n{text}```\n")
        return 0

    if args.command == "draft-prep":
        problems = draft_prep(_client(), tag=args.tag, sha=args.sha)
        sums_text = args.sums.read_text(encoding="utf-8")
        try:
            assets = verify_assets(args.dist, sums_text)
        except ValueError as error:
            problems.append(str(error))
            assets = []
        if problems:
            for problem in problems:
                print(f"Refused: {problem}", file=sys.stderr)
            return 1
        args.assets_out.write_text("".join(f"{path}\n" for path in assets), encoding="utf-8", newline="\n")
        server = os.environ.get("GITHUB_SERVER_URL", "https://github.com")
        run_url = f"{server}/{os.environ.get('GITHUB_REPOSITORY', '')}/actions/runs/{os.environ.get('GITHUB_RUN_ID', '')}"
        args.notes_out.write_text(release_notes(
            tag=args.tag, version=args.version, sha=args.sha, sums_text=sums_text,
            ci_run_url=args.ci_run_url, run_url=run_url,
        ), encoding="utf-8", newline="\n")
        return 0

    return 2


if __name__ == "__main__":
    sys.exit(main())
