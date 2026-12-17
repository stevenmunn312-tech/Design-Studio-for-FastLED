"""Build a portable, self-contained Design Studio for FastLED desktop bundle."""
from __future__ import annotations

import argparse
import importlib.metadata
import json
import os
import platform
import plistlib
import re
import shutil
import subprocess
import sys
import tempfile
import time
import urllib.request
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
BUILD_ROOT = ROOT / ".desktop-build"
RELEASE_ROOT = ROOT / "release" / "desktop"
APP_NAME = "Design Studio for FastLED"
# The macOS app's identity. Signing, notarization and the user's privacy
# grants are tied to it, so it does not change once a signed build ships.
MACOS_BUNDLE_ID = "io.github.stevenmunn312-tech.DesignStudioForFastLED"
# Set by the packaging workflow from the repository's signing secrets; unset,
# the macOS bundle is signed ad hoc (docs/release/macos-signing.md).
MACOS_SIGN_IDENTITY_ENV = "FLS_MACOS_SIGN_IDENTITY"
MACOS_NOTARY_ENV = {
    "--key": "FLS_MACOS_NOTARY_KEY",
    "--key-id": "FLS_MACOS_NOTARY_KEY_ID",
    "--issuer": "FLS_MACOS_NOTARY_ISSUER",
}


def run(args: list[str], *, cwd: Path = ROOT) -> None:
    print("+", subprocess.list2cmdline(args))
    subprocess.run(args, cwd=cwd, check=True)


def require_executable(name: str) -> str:
    """Return an executable path that subprocess can launch on every host OS."""
    executable = shutil.which(name)
    if not executable:
        raise SystemExit(f"{name} is missing from PATH")
    return executable


def runtime_packages() -> dict[str, tuple[str, str]]:
    """The distributions the frozen bundle ships: name -> (license, source)."""
    packages = {
        "fastapi": ("MIT", "https://github.com/fastapi/fastapi"),
        "uvicorn": ("BSD-3-Clause", "https://github.com/encode/uvicorn"),
        "python-multipart": ("Apache-2.0", "https://github.com/Kludex/python-multipart"),
        "pyserial": ("BSD-3-Clause", "https://github.com/pyserial/pyserial"),
        "fbuild": ("AGPL-3.0-only", "https://github.com/FastLED/fbuild"),
        "esptool": ("GPL-2.0-or-later", "https://github.com/espressif/esptool"),
        "pyinstaller": ("GPL-2.0-or-later with bootloader exception", "https://pyinstaller.org"),
    }
    if os.name == "nt":
        packages.update({
            "pywebview": ("BSD-3-Clause", "https://github.com/r0x0r/pywebview"),
            "pythonnet": ("MIT", "https://github.com/pythonnet/pythonnet"),
            "clr_loader": ("MIT", "https://github.com/pythonnet/clr-loader"),
            "bottle": ("MIT", "https://github.com/bottlepy/bottle"),
            "proxy_tools": ("MIT", "https://github.com/jtushman/proxy_tools"),
        })
    return packages


def require_packager() -> None:
    """Stop before the minutes-long freeze when this Python cannot package.

    PyInstaller freezes whichever interpreter runs this script, so a `python`
    from another toolchain on PATH would otherwise fail at the license step.
    """
    missing = []
    for package in runtime_packages():
        try:
            importlib.metadata.distribution(package)
        except importlib.metadata.PackageNotFoundError:
            missing.append(package)
    if missing:
        raise SystemExit(
            f"{sys.executable} is missing packaging dependencies: {', '.join(missing)}. "
            "Use the environment that has them, or run: "
            "python -m pip install -r backend/requirements-packaging.txt -c backend/constraints.txt"
        )


def executable_name(name: str) -> str:
    return f"{name}.exe" if os.name == "nt" else name


def pyinstaller_base() -> list[str]:
    return [sys.executable, "-m", "PyInstaller", "--noconfirm", "--clean", "--log-level", "WARN"]


def build_frontend(skip: bool) -> None:
    if not skip:
        # CreateProcess does not apply PATHEXT when given a bare command, so
        # resolve npm to npm.cmd explicitly on Windows before launching it.
        run([require_executable("npm"), "run", "build"])
    if not (ROOT / "dist" / "index.html").is_file():
        raise SystemExit("dist/index.html is missing; run npm run build first")


ASSETS = ROOT / "desktop" / "assets"


MACOS_ENTITLEMENTS = ASSETS / "entitlements.plist"


def macos_signing_identity(env: dict[str, str] | None = None) -> str | None:
    """The Developer ID identity to sign with, or None for an ad hoc signature."""
    env = os.environ if env is None else env
    return env.get(MACOS_SIGN_IDENTITY_ENV, "").strip() or None


def macos_notary_args(env: dict[str, str] | None = None) -> list[str] | None:
    """notarytool's App Store Connect key arguments, or None when no key is
    configured. A partial set, or a key without a signing identity, stops the
    build: Apple notarizes only a Developer ID signature."""
    env = os.environ if env is None else env
    values = {flag: env.get(name, "").strip() for flag, name in MACOS_NOTARY_ENV.items()}
    if not any(values.values()):
        return None
    missing = [MACOS_NOTARY_ENV[flag] for flag, value in values.items() if not value]
    if missing:
        raise SystemExit(f"Notarization is half configured; unset: {', '.join(missing)}")
    if macos_signing_identity(env) is None:
        raise SystemExit(f"Notarization needs a signing identity; unset: {MACOS_SIGN_IDENTITY_ENV}")
    return [part for flag, value in values.items() for part in (flag, value)]


def pyinstaller_signing_args(identity: str | None, target: str = sys.platform) -> list[str]:
    """Have PyInstaller sign every binary it collects with the Developer ID.

    It signs each library with the hardened runtime as it goes, which for the
    one-file esptool is the only chance: its libraries are packed inside the
    executable and unpacked at run time, where library validation wants the
    launcher's team on each of them.
    """
    if target != "darwin" or identity is None:
        return []
    return ["--codesign-identity", identity, "--osx-entitlements-file", str(MACOS_ENTITLEMENTS)]


def codesign_command(path: Path, identity: str | None) -> list[str]:
    """Sign one executable or the bundle: ad hoc, or with the Developer ID,
    the hardened runtime and a secure timestamp, which notarization requires."""
    if identity is None:
        return ["codesign", "--force", "--sign", "-", str(path)]
    return [
        "codesign", "--force", "--sign", identity, "--options", "runtime", "--timestamp",
        "--entitlements", str(MACOS_ENTITLEMENTS), str(path),
    ]


def launcher_platform_args(target: str = sys.platform) -> list[str]:
    """Windows gets a console-less launcher (the Studio opens in its own
    WebView2 window) carrying the app icon, which the window reuses, and a
    manifest declaring per-monitor DPI awareness. macOS gets an ``.app``
    bundle, which ``--windowed`` makes. Linux has no console subsystem to
    drop; its launcher adds itself to the application menu when it runs."""
    if target == "win32":
        return [
            "--windowed",
            "--icon", str(ASSETS / "app.ico"),
            "--manifest", str(ASSETS / "launcher.manifest"),
        ]
    if target == "darwin":
        return [
            "--windowed",
            "--icon", str(ASSETS / "app.icns"),
            "--osx-bundle-identifier", MACOS_BUNDLE_ID,
        ]
    return ["--console"]


def executable_dir(app: Path) -> Path:
    """Where the launcher executable sits; the helper finds ``tools/`` beside it."""
    return app / "Contents" / "MacOS" if app.suffix == ".app" else app


def notices_dir(app: Path) -> Path:
    """Where the license notices and README go. A macOS bundle keeps
    everything that is not code in Contents/Resources, or signing rejects it."""
    return app / "Contents" / "Resources" if app.suffix == ".app" else app


def build_launcher() -> Path:
    app_dir = RELEASE_ROOT / APP_NAME
    run([
        *pyinstaller_base(),
        "--onedir",
        *launcher_platform_args(),
        *pyinstaller_signing_args(macos_signing_identity()),
        "--name", APP_NAME,
        "--distpath", str(RELEASE_ROOT),
        "--workpath", str(BUILD_ROOT / "launcher-work"),
        "--specpath", str(BUILD_ROOT / "spec"),
        "--paths", str(ROOT / "backend"),
        "--add-data", f"{ROOT / 'dist'}{os.pathsep}web",
        "--add-data", f"{ROOT / 'package.json'}{os.pathsep}.",
        "--hidden-import", "app",
        "--collect-all", "uvicorn",
        "--collect-all", "multipart",
        "--exclude-module", "pytest",
        "--exclude-module", "httpx",
        str(ROOT / "desktop" / "launcher.py"),
    ])
    if sys.platform == "darwin":
        # PyInstaller leaves the folder it assembled the .app from beside it.
        if app_dir.is_dir():
            shutil.rmtree(app_dir)
        return RELEASE_ROOT / f"{APP_NAME}.app"
    return app_dir


def build_esptool() -> Path:
    tool_dist = BUILD_ROOT / "tool-dist"
    run([
        *pyinstaller_base(),
        "--onefile",
        "--console",
        *pyinstaller_signing_args(macos_signing_identity()),
        "--name", "esptool",
        "--distpath", str(tool_dist),
        "--workpath", str(BUILD_ROOT / "esptool-work"),
        "--specpath", str(BUILD_ROOT / "spec"),
        "--collect-all", "esptool",
        str(ROOT / "desktop" / "esptool_entry.py"),
    ])
    return tool_dist / executable_name("esptool")


def locate_fbuild_tool(name: str) -> Path:
    """The fbuild binary installed beside the packaging interpreter, else one on PATH.

    The interpreter's own copy is the pinned release its package metadata
    describes. PATH can hold another Python's older fbuild, which was once
    bundled in place of the pin.
    """
    candidate = Path(sys.executable).parent / executable_name(name)
    if candidate.is_file():
        return candidate
    found = shutil.which(executable_name(name)) or shutil.which(name)
    if not found:
        raise SystemExit(f"{name} is missing; install backend/requirements.txt before packaging")
    return Path(found).resolve()


def install_bundle_files(app_dir: Path, esptool: Path) -> None:
    tools = executable_dir(app_dir) / "tools"
    tools.mkdir(parents=True, exist_ok=True)
    for name in ("fbuild", "fbuild-daemon"):
        source = locate_fbuild_tool(name)
        shutil.copy2(source, tools / executable_name(name))
    shutil.copy2(esptool, tools / executable_name("esptool"))
    notices = notices_dir(app_dir)
    for name in ("LICENSE", "THIRD_PARTY_NOTICES.md"):
        shutil.copy2(ROOT / name, notices / name)
    shutil.copy2(ROOT / "desktop" / "bundle-readme.txt", notices / "README.txt")
    install_dependency_notices(notices)
    if os.name == "nt":
        write_launcher_config(app_dir)


# Windows marks every file extracted from a downloaded ZIP as coming from the
# internet, and .NET Framework then refuses to load those assemblies: pythonnet
# failed on Python.Runtime.dll, so the window fell back to the browser on every
# downloaded copy (clean-machine smoke test, 2026-11-22). `loadFromRemoteSources`
# is Microsoft's documented switch for a host that trusts its own folder. It
# changes nothing on disk, and a Store install, which carries no mark, ignores it.
LAUNCHER_CONFIG = """<?xml version="1.0" encoding="utf-8"?>
<configuration>
  <runtime>
    <loadFromRemoteSources enabled="true"/>
  </runtime>
</configuration>
"""


def write_launcher_config(app_dir: Path) -> Path:
    """The .NET application config beside the Windows launcher."""
    config = executable_dir(app_dir) / f"{executable_name(APP_NAME)}.config"
    config.write_text(LAUNCHER_CONFIG, encoding="utf-8")
    return config


def release_version(version: str) -> str:
    """package.json's version without any pre-release suffix: the x.y.z form
    macOS (CFBundleShortVersionString) and MSIX accept."""
    core = version.split("-", 1)[0]
    parts = core.split(".")
    if len(parts) != 3 or not all(part.isdigit() for part in parts):
        raise SystemExit(f"Cannot turn version {version!r} into an x.y.z version")
    return core


def macos_info_plist(info: dict, version: str) -> dict:
    """PyInstaller's Info.plist with the Studio's version and Finder details."""
    return {
        **info,
        "CFBundleDisplayName": APP_NAME,
        "CFBundleShortVersionString": release_version(version),
        "CFBundleVersion": release_version(version),
        "LSApplicationCategoryType": "public.app-category.developer-tools",
    }


def finish_macos_app(app: Path) -> None:
    """Complete the Info.plist and seal the bundle again.

    PyInstaller signs the .app before the tools, notices and plist changes go
    in, which breaks its seal; macOS reports a broken bundle as "damaged".
    The signature is ad hoc unless a Developer ID identity is configured.
    The bundle is signed without --deep, so the libraries keep the signatures
    PyInstaller gave them.
    """
    identity = macos_signing_identity()
    version = json.loads((ROOT / "package.json").read_text(encoding="utf-8"))["version"]
    plist = app / "Contents" / "Info.plist"
    with plist.open("rb") as handle:
        info = plistlib.load(handle)
    with plist.open("wb") as handle:
        plistlib.dump(macos_info_plist(info, version), handle)
    tools = executable_dir(app) / "tools"
    for tool in sorted(tools.iterdir()):
        run(codesign_command(tool, identity))
    run(codesign_command(app, identity))
    run(["codesign", "--verify", "--deep", "--strict", "--verbose=2", str(app)])
    if identity is None:
        print("macOS bundle signed ad hoc: no Developer ID identity is configured")


def notary_status(output: str) -> tuple[str, str]:
    """(status, submission id) from `notarytool submit --output-format json`."""
    try:
        result = json.loads(output)
    except ValueError:
        return "", ""
    if not isinstance(result, dict):
        return "", ""
    return str(result.get("status") or ""), str(result.get("id") or "")


def notarize_macos_app(app: Path, notary_args: list[str]) -> None:
    """Have Apple notarize the signed bundle, then staple the ticket to it.

    Runs after the smoke tests, so the seal is checked again first. The upload
    is a throwaway ZIP: the ticket is stapled to the .app, and the archive
    people download is made from the stapled bundle afterwards.
    """
    run(["codesign", "--verify", "--deep", "--strict", "--verbose=2", str(app)])
    upload = BUILD_ROOT / "notarize-upload.zip"
    upload.unlink(missing_ok=True)
    run(["ditto", "-c", "-k", "--sequesterRsrc", "--keepParent", str(app), str(upload)])
    print("+ xcrun notarytool submit", upload.name)
    submitted = subprocess.run(
        ["xcrun", "notarytool", "submit", str(upload), *notary_args,
         "--wait", "--timeout", "45m", "--output-format", "json"],
        cwd=ROOT, capture_output=True, text=True, check=False,
    )
    upload.unlink(missing_ok=True)
    status, submission = notary_status(submitted.stdout)
    if submission:
        # Apple's per-file findings; an accepted submission can carry warnings.
        subprocess.run(["xcrun", "notarytool", "log", submission, *notary_args], cwd=ROOT, check=False)
    if submitted.returncode != 0 or status != "Accepted":
        raise SystemExit(
            f"Notarization was not accepted (status {status or 'unknown'}):\n"
            f"{submitted.stdout}\n{submitted.stderr}"
        )
    run(["xcrun", "stapler", "staple", str(app)])
    run(["xcrun", "stapler", "validate", str(app)])
    # Gatekeeper's own verdict; it reads "source=Notarized Developer ID".
    run(["spctl", "--assess", "--type", "execute", "-vvv", str(app)])


# Build tools: what they put in the bundle is covered by their own entry, and
# what they depend on is not shipped.
BUILD_ONLY_PACKAGES = frozenset({"pyinstaller"})


def _canonical(name: str) -> str:
    return re.sub(r"[-_.]+", "-", name).lower()


def bundled_python_packages() -> list[str]:
    """Every distribution the bundle ships: the direct runtime packages plus
    everything they require on this platform, found from the installed
    metadata rather than listed by hand, so a new transitive dependency gets
    its notice without anyone remembering to add it."""
    from packaging.requirements import Requirement

    found: dict[str, str] = {}
    queue = list(runtime_packages())
    while queue:
        name = queue.pop()
        key = _canonical(name)
        if key in found:
            continue
        try:
            dist = importlib.metadata.distribution(name)
        except importlib.metadata.PackageNotFoundError:
            continue  # an optional requirement this environment does not have
        found[key] = dist.metadata["Name"] or name
        if key in BUILD_ONLY_PACKAGES:
            continue
        for line in dist.requires or ():
            requirement = Requirement(line)
            if requirement.marker is None or requirement.marker.evaluate({"extra": ""}):
                queue.append(requirement.name)
    return sorted(found.values(), key=str.lower)


def declared_license(dist: importlib.metadata.Distribution) -> str:
    """The license a distribution declares in its metadata."""
    meta = dist.metadata
    expression = meta.get("License-Expression")
    if expression:
        return expression
    classifiers = [value.split(" :: ")[-1] for value in meta.get_all("Classifier") or ()
                   if value.startswith("License ::")]
    if classifiers:
        return ", ".join(classifiers)
    text = (meta.get("License") or "").strip()
    return text if text and "\n" not in text and len(text) < 80 else "see license file"


def _copy_license_files(dist: importlib.metadata.Distribution, prefix: str, notice_dir: Path) -> None:
    for item in dist.files or ():
        lower = item.name.lower()
        if not any(token in lower for token in ("license", "copying", "notice", "authors")):
            continue
        source = Path(dist.locate_file(item))
        if source.is_file():
            destination = notice_dir / f"{prefix}-{item.name}"
            if not destination.exists():
                shutil.copy2(source, destination)


def python_runtime_license() -> Path | None:
    """The interpreter's own LICENSE file, which PyInstaller bundles the runtime of."""
    base = Path(sys.base_prefix)
    version = f"python{sys.version_info.major}.{sys.version_info.minor}"
    for candidate in (base / "LICENSE.txt", base / "lib" / version / "LICENSE.txt",
                      base / "Resources" / "LICENSE.txt"):
        if candidate.is_file():
            return candidate
    return None


def web_bundle_packages() -> list[Path]:
    """The npm packages the production web bundle is built from (type-only
    `@types/*` packages excluded: nothing of them reaches the bundle)."""
    listing = subprocess.run(
        [require_executable("npm"), "ls", "--omit=dev", "--all", "--parseable"],
        cwd=ROOT, capture_output=True, text=True, check=False,
    ).stdout.splitlines()[1:]
    folders = {Path(line.strip()) for line in listing if line.strip()}
    # The service worker is generated at build time by a dev dependency
    # (vite-plugin-pwa through workbox-build), but it carries Workbox runtime
    # modules into dist/; each marks itself `workbox:<module>:<version>`.
    for script in (ROOT / "dist").glob("workbox-*.js"):
        for module in set(re.findall(r"workbox:([a-z-]+):", script.read_text(encoding="utf-8", errors="replace"))):
            folders.add(ROOT / "node_modules" / f"workbox-{module}")
    return sorted((folder for folder in folders
                   if (folder / "package.json").is_file() and "@types" not in folder.parts),
                  key=lambda folder: folder.as_posix().lower())


def install_web_notices(notice_dir: Path, manifest: list[str]) -> None:
    web_dir = notice_dir / "web"
    web_dir.mkdir(exist_ok=True)
    manifest.extend(["", "Web application (built from these npm packages):"])
    seen: set[str] = set()
    for folder in web_bundle_packages():
        package = json.loads((folder / "package.json").read_text(encoding="utf-8"))
        ident = f"{package.get('name')}@{package.get('version')}"
        if ident in seen:
            continue
        seen.add(ident)
        manifest.append(f"{ident} — {package.get('license', 'see license file')}")
        for item in folder.iterdir():
            if item.is_file() and re.match(r"(licen[cs]e|copying|notice)", item.name, re.IGNORECASE):
                safe = ident.replace("/", "__").replace("@", "_", 1) if ident.startswith("@") else ident
                shutil.copy2(item, web_dir / f"{safe}-{item.name}")


def install_dependency_notices(app_dir: Path) -> None:
    """Copy the license files of everything the bundle ships: the Python
    runtime, every Python distribution in the frozen programs, and every npm
    package the web application is built from."""
    notice_dir = app_dir / "third-party-licenses"
    notice_dir.mkdir(parents=True, exist_ok=True)
    manifest = ["Runtime dependency licenses", "===========================", ""]
    runtime_license = python_runtime_license()
    manifest.append(f"Python {platform.python_version()} — PSF-2.0 — https://www.python.org")
    if runtime_license is not None:
        shutil.copy2(runtime_license, notice_dir / "python-LICENSE.txt")
    known = {_canonical(name): value for name, value in runtime_packages().items()}
    for package in bundled_python_packages():
        dist = importlib.metadata.distribution(package)
        license_name, source_url = known.get(_canonical(package), (declared_license(dist), ""))
        if not source_url:
            urls = dist.metadata.get_all("Project-URL") or ()
            source_url = dist.metadata.get("Home-page") or (urls[0].split(", ", 1)[-1] if urls else "")
        manifest.append(f"{package} {dist.version} — {license_name}" + (f" — {source_url}" if source_url else ""))
        _copy_license_files(dist, _canonical(package), notice_dir)
    install_web_notices(notice_dir, manifest)
    # fbuild (relicensed AGPL-3.0-only on 2026-08-18) ships no license file in
    # its wheel, so the text from its pinned tag is kept in the repository.
    shutil.copy2(ROOT / "desktop" / "assets" / "licenses" / "fbuild-LICENSE.txt", notice_dir / "fbuild-LICENSE.txt")
    copyleft = {name: importlib.metadata.version(name) for name in ("fbuild", "esptool")}
    manifest.extend([
        "",
        "fbuild (AGPL-3.0-only) and esptool (GPL-2.0-or-later) are bundled unmodified",
        "as separate programs. Their complete source for the exact versions here:",
        f"  fbuild {copyleft['fbuild']}: https://github.com/FastLED/fbuild/tree/v{copyleft['fbuild']}",
        f"  esptool {copyleft['esptool']}: https://github.com/espressif/esptool/tree/v{copyleft['esptool']}",
        "The pyserial BSD notice is recorded in the repository's THIRD_PARTY_NOTICES.md.",
    ])
    if os.name == "nt":
        manifest.extend([
            "proxy_tools ships no license file; it declares MIT in its package metadata.",
            "pywebview bundles Microsoft's WebView2 SDK assemblies",
            "(Microsoft.Web.WebView2.Core.dll, Microsoft.Web.WebView2.WinForms.dll and",
            "WebView2Loader.dll), redistributable under the WebView2 SDK license:",
            "https://www.nuget.org/packages/Microsoft.Web.WebView2/ . The WebView2",
            "Runtime itself is part of Windows and is not bundled.",
        ])
    (notice_dir / "README.txt").write_text("\n".join(manifest) + "\n", encoding="utf-8")


def check_tool(tool: Path, version_args: tuple[str, ...] = ("--version",)) -> None:
    result = subprocess.run([str(tool), *version_args], capture_output=True, text=True, timeout=20)
    if result.returncode != 0:
        raise SystemExit(f"Bundled tool failed: {tool}\n{result.stdout}\n{result.stderr}")


def smoke_failures(status: dict, page: str, headers: dict, health: dict, expected_version: str) -> list[str]:
    """What the running frozen launcher gets wrong; empty when it is ready.

    The bundled fbuild must be found. Which engine the helper then prefers is
    not checked: it picks arduino-cli whenever the host has one installed, so
    that says something about the packaging machine, not the bundle.
    """
    header = {name.lower(): value for name, value in headers.items()}
    checks = {
        "desktop status endpoint": status.get("desktop") is True,
        f"version {expected_version} (got {status.get('version')!r})": status.get("version") == expected_version,
        "app shell page": "Design Studio for FastLED" in page,
        "Cross-Origin-Opener-Policy: same-origin": header.get("cross-origin-opener-policy") == "same-origin",
        "Cross-Origin-Embedder-Policy: credentialless": header.get("cross-origin-embedder-policy") == "credentialless",
        "bundled fbuild found": health.get("fbuild") is True and bool(health.get("fbuildVersion")),
    }
    return [name for name, ok in checks.items() if not ok]


def smoke_env(port: int, data_dir: str, *, headless: bool) -> dict[str, str]:
    env = {
        **os.environ,
        "FLS_DESKTOP_PORT": str(port),
        "FLS_DATA_DIR": data_dir,
        # Isolate projects and patterns too, or startup would move the
        # packager's own files into Documents.
        "FLS_CONTENT_DIR": str(Path(data_dir) / "content"),
    }
    if headless:
        env["FLS_NO_BROWSER"] = "1"
    else:
        env.pop("FLS_NO_BROWSER", None)
    return env


def _stop(process: subprocess.Popen) -> None:
    process.terminate()
    try:
        process.wait(timeout=10)
    except subprocess.TimeoutExpired:
        process.kill()


def smoke_test_macos_window(app: Path) -> None:
    """Launch the macOS app the way Finder does and check it stays up.

    The headless smoke never builds the app's window, so a missing Tk would
    only show on a user's Mac. This run opens the Studio (an app window where
    the Mac has a Chromium browser, else the default browser and the control
    window), and fails if the app quits once its server is answering.
    """
    launcher = executable_dir(app) / APP_NAME
    port = 18081
    # The app window is the Mac's own Chromium browser, which outlives the
    # stopped launcher and can still be writing its profile into data_dir.
    with tempfile.TemporaryDirectory(prefix="fls-desktop-window-", ignore_cleanup_errors=True) as data_dir:
        process = subprocess.Popen([str(launcher)], env=smoke_env(port, data_dir, headless=False))
        log = Path(data_dir) / "desktop.log"
        try:
            deadline = time.monotonic() + 30
            while not _answers(port):
                if process.poll() is not None or time.monotonic() > deadline:
                    break
                time.sleep(0.2)
            else:
                time.sleep(5)  # the window is built after the server answers
                if process.poll() is None:
                    return
            output = log.read_text(encoding="utf-8", errors="replace") if log.is_file() else "(no desktop.log)"
            raise SystemExit(f"The macOS app did not keep running with its window:\n{output}")
        finally:
            _stop(process)


def _answers(port: int) -> bool:
    try:
        with urllib.request.urlopen(f"http://localhost:{port}/api/desktop/status", timeout=0.5) as response:
            return json.loads(response.read().decode("utf-8")).get("desktop") is True
    except (OSError, ValueError):
        return False


def smoke_test(app_dir: Path) -> None:
    launcher = executable_dir(app_dir) / executable_name(APP_NAME)
    tools = executable_dir(app_dir) / "tools"
    expected_version = json.loads((ROOT / "package.json").read_text(encoding="utf-8"))["version"]
    check_tool(tools / executable_name("fbuild"))
    check_tool(tools / executable_name("esptool"), ("version",))

    port = 18080
    with tempfile.TemporaryDirectory(prefix="fls-desktop-smoke-") as data_dir:
        process = subprocess.Popen(
            [str(launcher)], cwd=app_dir, env=smoke_env(port, data_dir, headless=True),
            stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True,
        )
        try:
            deadline = time.monotonic() + 30
            failures = ["never answered"]
            while time.monotonic() < deadline:
                if process.poll() is not None:
                    output = process.stdout.read() if process.stdout else ""
                    raise SystemExit(f"Packaged launcher exited during smoke test:\n{output}")
                try:
                    with urllib.request.urlopen(
                        f"http://localhost:{port}/api/desktop/status", timeout=0.5,
                    ) as response:
                        status = json.loads(response.read().decode("utf-8"))
                    with urllib.request.urlopen(f"http://localhost:{port}/", timeout=0.5) as response:
                        page = response.read().decode("utf-8")
                        headers = dict(response.headers)
                    with urllib.request.urlopen(f"http://localhost:{port}/api/health", timeout=0.5) as response:
                        health = json.loads(response.read().decode("utf-8"))
                except (OSError, ValueError) as exc:
                    failures = [f"not answering yet: {exc}"]
                else:
                    failures = smoke_failures(status, page, headers, health, expected_version)
                    if not failures:
                        return
                time.sleep(0.2)
            raise SystemExit(
                "Packaged launcher did not pass its smoke checks within 30 seconds:\n- "
                + "\n- ".join(failures)
            )
        finally:
            _stop(process)


def msix_version(version: str) -> str:
    """package.json's x.y.z as the four-part version MSIX requires; the Store
    reserves the fourth part, so it stays 0."""
    return release_version(version) + ".0"


def render_appx_manifest(identity_name: str, publisher: str, publisher_display_name: str, version: str) -> str:
    from xml.sax.saxutils import escape

    template = (ASSETS / "AppxManifest.xml").read_text(encoding="utf-8")
    return template.format(
        identity_name=escape(identity_name),
        publisher=escape(publisher, {'"': "&quot;"}),
        publisher_display_name=escape(publisher_display_name),
        version=msix_version(version),
    )


def locate_sdk_tool(name: str) -> Path:
    found = shutil.which(name)
    if found:
        return Path(found)
    kits = Path(os.environ.get("ProgramFiles(x86)", r"C:\Program Files (x86)")) / "Windows Kits" / "10" / "bin"
    candidates = sorted(kits.glob(f"10.*/x64/{name}"), key=lambda p: [int(n) for n in p.parent.parent.name.split(".")])
    if not candidates:
        raise SystemExit(f"{name} is missing; install the Windows 10/11 SDK")
    return candidates[-1]


def index_msix_resources(layout: Path) -> None:
    """Write layout/resources.pri, the index of the logos' scale and
    targetsize copies. Without it Windows sees only the file names the
    manifest gives, and Start draws a shrunken logo on a dark plate.

    Only the logos and the manifest are indexed, not the whole bundle.
    """
    pri_root = BUILD_ROOT / "msix-pri"
    if pri_root.exists():
        shutil.rmtree(pri_root)
    shutil.copytree(layout / "Assets", pri_root / "Assets")
    shutil.copy2(layout / "AppxManifest.xml", pri_root / "AppxManifest.xml")
    config = BUILD_ROOT / "priconfig.xml"
    makepri = str(locate_sdk_tool("makepri.exe"))
    run([makepri, "createconfig", "/cf", str(config), "/dq", "en-US", "/o"])
    # The default config splits scales into resource-pack .pri files, which
    # only a bundle carries; one .msix needs every candidate in one index.
    text = config.read_text(encoding="utf-8")
    config.write_text(re.sub(r"\s*<packaging>.*?</packaging>", "", text, flags=re.DOTALL), encoding="utf-8")
    run([makepri, "new", "/pr", str(pri_root), "/cf", str(config),
         "/mn", str(pri_root / "AppxManifest.xml"), "/of", str(layout / "resources.pri"), "/o"])


def build_msix(app_dir: Path, args: argparse.Namespace) -> Path:
    """Lay the bundle out as an MSIX package and pack it (unsigned).

    The Store signs packages it accepts; a local install registers the layout
    folder instead (see docs/release/microsoft-store.md).
    """
    version = json.loads((ROOT / "package.json").read_text(encoding="utf-8"))["version"]
    layout = BUILD_ROOT / "msix-layout"
    if layout.exists():
        shutil.rmtree(layout)
    shutil.copytree(app_dir, layout)
    shutil.copytree(ASSETS / "msix", layout / "Assets")
    (layout / "AppxManifest.xml").write_text(
        render_appx_manifest(args.msix_identity_name, args.msix_publisher, args.msix_publisher_display_name, version),
        encoding="utf-8",
    )
    index_msix_resources(layout)
    package = RELEASE_ROOT / f"DesignStudioForFastLED-{version}-windows-x86_64.msix"
    run([str(locate_sdk_tool("makeappx.exe")), "pack", "/o", "/d", str(layout), "/p", str(package)])
    print(f"Created {package}")
    return package


def archive_bundle(app_dir: Path) -> Path:
    version = json.loads((ROOT / "package.json").read_text(encoding="utf-8"))["version"]
    system = {"Windows": "windows", "Darwin": "macos", "Linux": "linux"}.get(platform.system(), platform.system().lower())
    arch = platform.machine().lower().replace("amd64", "x86_64")
    base = RELEASE_ROOT / f"DesignStudioForFastLED-{version}-{system}-{arch}"
    if app_dir.suffix == ".app":
        # ditto keeps the bundle's symlinks and signature, which Python's
        # zip and tar writers do not all preserve; it is how Apple zips apps.
        archive = base.with_name(base.name + ".zip")
        archive.unlink(missing_ok=True)
        run(["ditto", "-c", "-k", "--sequesterRsrc", "--keepParent", str(app_dir), str(archive)])
        print(f"Created {archive}")
        return archive
    fmt = "zip" if os.name == "nt" else "gztar"
    archive = Path(shutil.make_archive(str(base), fmt, root_dir=RELEASE_ROOT, base_dir=app_dir.name))
    print(f"Created {archive}")
    return archive


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--skip-frontend", action="store_true", help="reuse the existing dist/ build")
    parser.add_argument("--skip-smoke", action="store_true", help="do not launch-test the frozen bundle")
    parser.add_argument("--no-archive", action="store_true", help="leave the bundle as a folder only")
    msix = parser.add_argument_group("MSIX (Windows only)")
    msix.add_argument("--msix", action="store_true", help="also pack the bundle as an MSIX package")
    msix.add_argument("--msix-identity-name", default="DesignStudioForFastLED.Local",
                      help="Package/Identity/Name from Partner Center")
    msix.add_argument("--msix-publisher", default="CN=Design Studio for FastLED Local Build",
                      help="Package/Identity/Publisher from Partner Center (CN=...)")
    msix.add_argument("--msix-publisher-display-name", default="Design Studio for FastLED",
                      help="Package/Properties/PublisherDisplayName from Partner Center")
    args = parser.parse_args()
    if args.msix and os.name != "nt":
        raise SystemExit("--msix packages the Windows bundle; run it on Windows")

    require_packager()
    build_frontend(args.skip_frontend)
    RELEASE_ROOT.mkdir(parents=True, exist_ok=True)
    BUILD_ROOT.mkdir(parents=True, exist_ok=True)
    app_dir = build_launcher()
    esptool = build_esptool()
    install_bundle_files(app_dir, esptool)
    if app_dir.suffix == ".app":
        finish_macos_app(app_dir)
    if not args.skip_smoke:
        smoke_test(app_dir)
        if app_dir.suffix == ".app":
            smoke_test_macos_window(app_dir)
    if app_dir.suffix == ".app":
        notary_args = macos_notary_args()
        if notary_args is not None:
            notarize_macos_app(app_dir, notary_args)
    if not args.no_archive:
        archive_bundle(app_dir)
    if args.msix:
        build_msix(app_dir, args)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
