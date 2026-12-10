from __future__ import annotations

import sys
from pathlib import Path

import pytest


ROOT = Path(__file__).resolve().parents[2]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from desktop import build  # noqa: E402


def test_require_executable_returns_resolved_launcher(monkeypatch):
    monkeypatch.setattr(build.shutil, "which", lambda name: rf"C:\Tools\{name}.cmd")

    assert build.require_executable("npm") == r"C:\Tools\npm.cmd"


def test_require_executable_reports_missing_command(monkeypatch):
    monkeypatch.setattr(build.shutil, "which", lambda _name: None)

    with pytest.raises(SystemExit, match="npm is missing from PATH"):
        build.require_executable("npm")


def test_require_packager_names_every_missing_package_before_freezing(monkeypatch):
    def distribution(name: str):
        if name in ("pywebview", "bottle"):
            raise build.importlib.metadata.PackageNotFoundError(name)
        return object()

    monkeypatch.setattr(build.os, "name", "nt")
    monkeypatch.setattr(build.importlib.metadata, "distribution", distribution)

    with pytest.raises(SystemExit, match="missing packaging dependencies: pywebview, bottle"):
        build.require_packager()


def test_require_packager_passes_when_every_package_is_installed(monkeypatch):
    monkeypatch.setattr(build.importlib.metadata, "distribution", lambda _name: object())

    build.require_packager()


def test_build_frontend_uses_resolved_npm_command(monkeypatch, tmp_path):
    commands: list[list[str]] = []
    (tmp_path / "dist").mkdir()
    (tmp_path / "dist" / "index.html").write_text("ok", encoding="utf-8")
    monkeypatch.setattr(build, "ROOT", tmp_path)
    monkeypatch.setattr(build, "require_executable", lambda name: rf"C:\Tools\{name}.cmd")
    monkeypatch.setattr(build, "run", lambda args: commands.append(args))

    build.build_frontend(skip=False)

    assert commands == [[r"C:\Tools\npm.cmd", "run", "build"]]


def test_windows_launcher_is_built_without_a_console_and_with_the_icon():
    # The OS is passed in, not patched onto os.name: on Linux a patched
    # os.name makes pathlib build WindowsPath objects and pytest itself dies.
    args = build.launcher_platform_args("win32")
    assert args[0] == "--windowed"
    assert Path(args[args.index("--icon") + 1]).is_file()

    # The Windows App Certification Kit warns unless the executable declares
    # per-monitor DPI awareness in its manifest.
    import xml.etree.ElementTree as ET
    manifest = ET.parse(args[args.index("--manifest") + 1]).getroot()
    awareness = [e.text for e in manifest.iter() if e.tag.endswith("}dpiAwareness")]
    assert awareness and awareness[0].startswith("PerMonitorV2")

    assert build.launcher_platform_args("linux") == ["--console"]


def test_macos_launcher_is_an_app_bundle_with_its_icon_and_identity():
    args = build.launcher_platform_args("darwin")
    assert args[0] == "--windowed"
    icon = Path(args[args.index("--icon") + 1])
    assert icon.suffix == ".icns"
    assert icon.read_bytes()[:4] == b"icns"
    assert args[args.index("--osx-bundle-identifier") + 1] == build.MACOS_BUNDLE_ID


def test_macos_bundle_keeps_tools_beside_the_executable_and_notices_in_resources():
    app = Path("release") / f"{build.APP_NAME}.app"
    # The helper looks for tools/ beside sys.executable.
    assert build.executable_dir(app) == app / "Contents" / "MacOS"
    assert build.notices_dir(app) == app / "Contents" / "Resources"
    folder = Path("release") / build.APP_NAME
    assert build.executable_dir(folder) == folder
    assert build.notices_dir(folder) == folder


def test_macos_info_plist_carries_the_release_version_and_keeps_pyinstallers_keys():
    info = build.macos_info_plist(
        {"CFBundleIdentifier": build.MACOS_BUNDLE_ID, "CFBundleShortVersionString": "0.0.0"}, "1.2.3-beta.1",
    )
    assert info["CFBundleIdentifier"] == build.MACOS_BUNDLE_ID
    assert info["CFBundleShortVersionString"] == "1.2.3"
    assert info["CFBundleVersion"] == "1.2.3"
    assert info["CFBundleDisplayName"] == build.APP_NAME


def test_msix_version_has_four_parts_and_a_zero_store_revision():
    assert build.msix_version("0.7.0") == "0.7.0.0"
    assert build.msix_version("1.2.3-beta.1") == "1.2.3.0"
    with pytest.raises(SystemExit):
        build.msix_version("1.2")


def test_appx_manifest_is_valid_xml_naming_files_that_exist():
    import xml.etree.ElementTree as ET

    text = build.render_appx_manifest("Vendor.App", 'CN=A & B, O="Q"', "A & B", "0.7.0")
    ns = {
        "m": "http://schemas.microsoft.com/appx/manifest/foundation/windows10",
        "uap": "http://schemas.microsoft.com/appx/manifest/uap/windows10",
    }
    root = ET.fromstring(text)
    identity = root.find("m:Identity", ns)
    assert identity.get("Name") == "Vendor.App"
    assert identity.get("Publisher") == 'CN=A & B, O="Q"'
    assert identity.get("Version") == "0.7.0.0"
    assert root.find("m:Properties/m:PublisherDisplayName", ns).text == "A & B"

    app = root.find("m:Applications/m:Application", ns)
    assert app.get("Executable") == f"{build.APP_NAME}.exe"
    visuals = app.find("uap:VisualElements", ns)
    logos = [root.find("m:Properties/m:Logo", ns).text, visuals.get("Square150x150Logo"),
             visuals.get("Square44x44Logo"), visuals.find("uap:DefaultTile", ns).get("Wide310x150Logo")]
    for logo in logos:
        assert (build.ASSETS / "msix" / Path(logo.replace("\\", "/")).name).is_file(), logo


GOOD_STATUS = {"ok": True, "desktop": True, "version": "0.7.0"}
GOOD_HEADERS = {"Cross-Origin-Opener-Policy": "same-origin", "Cross-Origin-Embedder-Policy": "credentialless"}
PAGE = "<title>Design Studio for FastLED</title>"


def test_smoke_passes_whichever_engine_the_host_prefers():
    for engine in ("fbuild", "arduino-cli"):
        health = {"fbuild": True, "fbuildVersion": "fbuild 2.5.51", "engine": engine}
        assert build.smoke_failures(GOOD_STATUS, PAGE, GOOD_HEADERS, health, "0.7.0") == []


def test_smoke_names_each_failed_check():
    failures = build.smoke_failures(
        {**GOOD_STATUS, "version": "0.6.0"}, PAGE, {}, {"fbuild": False}, "0.7.0",
    )

    assert failures == [
        "version 0.7.0 (got '0.6.0')",
        "Cross-Origin-Opener-Policy: same-origin",
        "Cross-Origin-Embedder-Policy: credentialless",
        "bundled fbuild found",
    ]


def test_windows_launcher_config_lets_net_load_a_downloaded_copy(tmp_path):
    # A ZIP downloaded from the internet marks every extracted file, and .NET
    # Framework then refuses pythonnet's Python.Runtime.dll: the window fell back
    # to the browser on a clean account (2026-11-22).
    import xml.etree.ElementTree as ET

    config = build.write_launcher_config(tmp_path)
    assert config.name == f"{build.executable_name(build.APP_NAME)}.config"
    assert config.parent == tmp_path
    switch = ET.parse(config).getroot().find("runtime/loadFromRemoteSources")
    assert switch is not None and switch.get("enabled") == "true"


def test_bundled_packages_follow_requirements_but_not_extras_or_build_tools(monkeypatch):
    class Dist:
        def __init__(self, name, requires=()):
            self.metadata = {"Name": name}
            self.requires = list(requires)

    installed = {
        "fastapi": Dist("fastapi", ["starlette>=0.40", 'email-validator; extra == "all"']),
        "starlette": Dist("starlette", ["anyio>=3", 'pywin32; sys_platform == "nonexistent"']),
        "anyio": Dist("anyio", ["idna"]),
        "idna": Dist("idna"),
        "pyinstaller": Dist("pyinstaller", ["altgraph"]),
        "altgraph": Dist("altgraph"),
    }

    def distribution(name):
        if name not in installed:
            raise build.importlib.metadata.PackageNotFoundError(name)
        return installed[name]

    monkeypatch.setattr(build, "runtime_packages", lambda: {"fastapi": ("MIT", ""), "pyinstaller": ("GPL", "")})
    monkeypatch.setattr(build.importlib.metadata, "distribution", distribution)

    assert build.bundled_python_packages() == ["anyio", "fastapi", "idna", "pyinstaller", "starlette"]


SIGNING_ENV = {
    "FLS_MACOS_SIGN_IDENTITY": "ABCDEF0123",
    "FLS_MACOS_NOTARY_KEY": "/tmp/key.p8",
    "FLS_MACOS_NOTARY_KEY_ID": "KEYID",
    "FLS_MACOS_NOTARY_ISSUER": "issuer-uuid",
}


def test_macos_bundle_is_signed_ad_hoc_without_an_identity():
    app = Path("release") / f"{build.APP_NAME}.app"
    assert build.macos_signing_identity({}) is None
    assert build.macos_signing_identity({"FLS_MACOS_SIGN_IDENTITY": "  "}) is None
    assert build.codesign_command(app, None) == ["codesign", "--force", "--sign", "-", str(app)]
    assert build.pyinstaller_signing_args(None, "darwin") == []
    assert build.macos_notary_args({}) is None


def test_developer_id_signature_has_what_notarization_requires():
    import plistlib

    identity = build.macos_signing_identity(SIGNING_ENV)
    command = build.codesign_command(Path("tool"), identity)
    assert command[command.index("--sign") + 1] == "ABCDEF0123"
    # Apple refuses to notarize code without the hardened runtime and a
    # secure timestamp.
    assert command[command.index("--options") + 1] == "runtime"
    assert "--timestamp" in command
    assert "--deep" not in command
    entitlements = Path(command[command.index("--entitlements") + 1])
    with entitlements.open("rb") as handle:
        keys = plistlib.load(handle)
    # Library validation stays on: every bundled library carries our team.
    assert "com.apple.security.cs.disable-library-validation" not in keys
    assert all(value is True for value in keys.values())


def test_pyinstaller_signs_its_own_binaries_only_on_macos():
    args = build.pyinstaller_signing_args("ABCDEF0123", "darwin")
    assert args[args.index("--codesign-identity") + 1] == "ABCDEF0123"
    assert Path(args[args.index("--osx-entitlements-file") + 1]) == build.MACOS_ENTITLEMENTS
    assert build.pyinstaller_signing_args("ABCDEF0123", "linux") == []
    assert build.pyinstaller_signing_args("ABCDEF0123", "win32") == []


def test_notary_arguments_need_the_whole_key_and_an_identity():
    assert build.macos_notary_args(SIGNING_ENV) == [
        "--key", "/tmp/key.p8", "--key-id", "KEYID", "--issuer", "issuer-uuid",
    ]
    partial = {name: value for name, value in SIGNING_ENV.items() if name != "FLS_MACOS_NOTARY_ISSUER"}
    with pytest.raises(SystemExit, match="half configured; unset: FLS_MACOS_NOTARY_ISSUER"):
        build.macos_notary_args(partial)
    unsigned = {name: value for name, value in SIGNING_ENV.items() if name != "FLS_MACOS_SIGN_IDENTITY"}
    with pytest.raises(SystemExit, match="needs a signing identity"):
        build.macos_notary_args(unsigned)


def test_notary_status_reads_apples_answer_and_survives_anything_else():
    assert build.notary_status('{"id": "abc-123", "status": "Accepted", "message": "ok"}') == ("Accepted", "abc-123")
    assert build.notary_status('{"id": "abc-123", "status": "Invalid"}') == ("Invalid", "abc-123")
    assert build.notary_status("Error: HTTP status code: 401") == ("", "")
    assert build.notary_status("[]") == ("", "")


def test_notarization_staples_only_an_accepted_bundle(monkeypatch, tmp_path):
    commands: list[list[str]] = []
    answer = {"stdout": '{"id": "abc-123", "status": "Invalid"}', "returncode": 0}

    def fake_subprocess_run(args, **_kwargs):
        commands.append(list(args))
        return build.subprocess.CompletedProcess(args, answer["returncode"], answer["stdout"], "")

    monkeypatch.setattr(build, "BUILD_ROOT", tmp_path)
    monkeypatch.setattr(build, "run", lambda args, **_kwargs: commands.append(list(args)))
    monkeypatch.setattr(build.subprocess, "run", fake_subprocess_run)
    app = tmp_path / f"{build.APP_NAME}.app"
    notary_args = build.macos_notary_args(SIGNING_ENV)

    with pytest.raises(SystemExit, match="status Invalid"):
        build.notarize_macos_app(app, notary_args)
    assert ["xcrun", "notarytool", "log", "abc-123", *notary_args] in commands
    assert not any(command[:2] == ["xcrun", "stapler"] for command in commands)

    commands.clear()
    answer["stdout"] = '{"id": "abc-123", "status": "Accepted"}'
    build.notarize_macos_app(app, notary_args)
    tools = [command[:3] for command in commands]
    # Seal checked, uploaded, stapled, then put to Gatekeeper, in that order.
    assert tools.index(["codesign", "--verify", "--deep"]) < tools.index(["xcrun", "notarytool", "submit"])
    assert tools.index(["xcrun", "notarytool", "submit"]) < tools.index(["xcrun", "stapler", "staple"])
    assert tools.index(["xcrun", "stapler", "staple"]) < tools.index(["spctl", "--assess", "--type"])
