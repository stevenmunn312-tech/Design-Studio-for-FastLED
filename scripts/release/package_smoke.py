"""Smoke-test one packaged desktop app the way a new user meets it.

Run by .github/workflows/package-smoke.yml on a fresh GitHub runner, once per
package. It follows docs/release/clean-machine-smoke-test.md: first launch,
first project, first build with nothing cached, save, second launch, recovery
after the app is killed, a build with no network, and close. The app's own
window is driven through its DevTools port, so the clicks are a user's.

It cannot cover a real board, a microphone, or what SmartScreen and Gatekeeper
say; a person still tests those.

It changes machine settings (PATH, firewall, long paths, installed browser), so
it refuses to run anywhere but a GitHub runner.
"""
from __future__ import annotations

import argparse
import json
import os
import re
import shutil
import subprocess
import sys
import tarfile
import time
import traceback
import urllib.request
import zipfile
from pathlib import Path

import psutil
from playwright.sync_api import Page, sync_playwright

APP_NAME = "Design Studio for FastLED"
APP_URL = "http://localhost:8008"
DEBUG_PORT = 9333
FIRST_BUILD_MINUTES = 45
BUILD_MINUTES = 20
BUILD_TOOLS = re.compile(r"^(fbuild|fbuild-daemon|esptool|arduino-cli)(\.exe)?$", re.IGNORECASE)
DEV_TOOLS = ("git", "uv", "node", "python", "python3", "gh")
# In /usr/bin on a runner, beside what every distribution ships.
HIDDEN_ON_LINUX = ("git", "gh", "node", "python")
# What a new Windows account has; everything else on a runner is a developer tool.
WINDOWS_PATH = ";".join([
    r"C:\Windows\system32", r"C:\Windows", r"C:\Windows\System32\Wbem",
    r"C:\Windows\System32\WindowsPowerShell\v1.0", r"C:\Windows\System32\OpenSSH",
])
WINDOWS_ENV = {
    "ALLUSERSPROFILE", "APPDATA", "COMMONPROGRAMFILES", "COMMONPROGRAMFILES(X86)", "COMMONPROGRAMW6432",
    "COMPUTERNAME", "COMSPEC", "HOMEDRIVE", "HOMEPATH", "LOCALAPPDATA", "NUMBER_OF_PROCESSORS", "OS",
    "PATHEXT", "PROCESSOR_ARCHITECTURE", "PROGRAMDATA", "PROGRAMFILES", "PROGRAMFILES(X86)", "PROGRAMW6432",
    "PUBLIC", "SYSTEMDRIVE", "SYSTEMROOT", "TEMP", "TMP", "USERDOMAIN", "USERNAME", "USERPROFILE", "WINDIR",
}
DEAD_PROXY = {name: "http://127.0.0.1:9" for name in
              ("HTTP_PROXY", "HTTPS_PROXY", "ALL_PROXY", "http_proxy", "https_proxy", "all_proxy")}

local_opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))


class SmokeFailure(Exception):
    """A step did not do what the smoke test asks."""


def check(ok: object, message: str) -> None:
    if not ok:
        raise SmokeFailure(message)


def wait_for(what: str, seconds: float, probe, interval: float = 0.25):
    deadline = time.monotonic() + seconds
    while time.monotonic() < deadline:
        value = probe()
        if value:
            return value
        time.sleep(interval)
    raise SmokeFailure(f"{what} did not happen within {seconds:.0f} s")


def call(path: str, *, post: bool = False, timeout: float = 20) -> dict | None:
    request = urllib.request.Request(APP_URL + path, data=b"" if post else None, method="POST" if post else "GET")
    try:
        with local_opener.open(request, timeout=timeout) as response:
            return json.loads(response.read().decode("utf-8"))
    except (OSError, ValueError):
        return None


def powershell(script: str) -> str:
    done = subprocess.run(
        ["powershell.exe", "-NoProfile", "-NonInteractive", "-Command", f"$ErrorActionPreference='Stop'; {script}"],
        capture_output=True, text=True, check=False)
    check(done.returncode == 0, f"PowerShell failed: {script}\n{done.stdout}{done.stderr}")
    return done.stdout.strip()


def executable_of(process: psutil.Process) -> str:
    try:
        # A child of this script that has ended keeps its entry until waited for.
        return "" if process.status() == psutil.STATUS_ZOMBIE else process.exe() or ""
    except (psutil.Error, OSError):
        return ""


# ── One package per platform ─────────────────────────────────────────────────

class Package:
    """How to unpack, start and close the app on one platform."""

    def __init__(self, package: Path, work: Path) -> None:
        self.package = package
        self.work = work
        self.root = work / "app"  # everything the package installed
        self.offline = False

    def prepare(self) -> str:
        raise NotImplementedError

    def start(self) -> None:
        raise NotImplementedError

    def start_again(self) -> None:
        """What a user's second double-click does while the app runs."""
        self.start()

    def close(self, page: Page) -> None:
        # Quitting the app window's browser is how a user stops the Studio.
        page.context.browser.new_browser_cdp_session().send("Browser.close")

    def go_offline(self) -> str:
        self.offline = True
        return "network cut by pointing the app and its build tools at a dead proxy"

    def launchers(self) -> list[psutil.Process]:
        """The app's own processes, not the browser or the build tools."""
        found = []
        for process in psutil.process_iter():
            path = executable_of(process)
            if Path(path).stem == APP_NAME and Path(path).is_relative_to(self.root):
                found.append(process)
        return found

    def leftovers(self) -> list[str]:
        left = []
        for process in psutil.process_iter():
            path = executable_of(process)
            if path and (BUILD_TOOLS.match(Path(path).name) or Path(path).is_relative_to(self.root)):
                left.append(f"{Path(path).name} ({process.pid})")
        return left


class WindowsPackage(Package):
    def prepare(self) -> str:
        import winreg

        # The Windows default. A machine with it on hides every long-path fault.
        with winreg.CreateKey(winreg.HKEY_LOCAL_MACHINE, r"SYSTEM\CurrentControlSet\Control\FileSystem") as key:
            winreg.SetValueEx(key, "LongPathsEnabled", 0, winreg.REG_DWORD, 0)
        policy = r"SOFTWARE\Policies\Microsoft\Edge\WebView2\AdditionalBrowserArguments"
        with winreg.CreateKey(winreg.HKEY_LOCAL_MACHINE, policy) as key:
            winreg.SetValueEx(key, f"{APP_NAME}.exe", 0, winreg.REG_SZ,
                              f"--remote-debugging-port={DEBUG_PORT} --remote-allow-origins=*")
        return self.install()

    def install(self) -> str:
        with zipfile.ZipFile(self.package) as archive:
            archive.extractall(self.root)
        # Explorer marks every file of a downloaded ZIP as from the internet;
        # .NET once refused to load a marked file.
        marked = 0
        for file in self.root.rglob("*"):
            if file.is_file():
                Path(f"{file}:Zone.Identifier").write_text("[ZoneTransfer]\nZoneId=3\n", encoding="ascii")
                marked += 1
        return f"{marked} files unpacked and marked as downloaded; long paths off"

    def executable(self) -> Path:
        return next(self.root.rglob(f"{APP_NAME}.exe"))

    def start(self) -> None:
        env = {name: value for name, value in os.environ.items() if name.upper() in WINDOWS_ENV}
        subprocess.Popen([str(self.executable())], env={**env, "PATH": WINDOWS_PATH}, cwd=Path.home())

    def close(self, page: Page) -> None:
        # Without /F taskkill asks the window to close, as its X does.
        for process in self.launchers():
            subprocess.run(["taskkill", "/PID", str(process.pid)], capture_output=True, check=False)

    def go_offline(self) -> str:
        self.offline = True
        home = Path.home()
        roots = [self.root, home / ".fbuild", home / ".design-studio-for-fastled",
                 Path(os.environ["LOCALAPPDATA"]) / APP_NAME]
        programs = sorted({str(exe) for root in roots if root.is_dir() for exe in root.rglob("*.exe")})
        probe = self.work / "curl-probe.exe"
        shutil.copy2(r"C:\Windows\System32\curl.exe", probe)
        listing = self.work / "programs.txt"
        listing.write_text("\n".join([*programs, str(probe)]), encoding="utf-8")
        powershell("Set-NetFirewallProfile -All -Enabled True -DefaultOutboundAction Allow; "
                   f"Get-Content -Encoding UTF8 '{listing}' | ForEach-Object {{ New-NetFirewallRule "
                   "-DisplayName 'package smoke offline' -Direction Outbound -Action Block -Program $_ | Out-Null }")
        reached = subprocess.run([str(probe), "-sS", "-m", "10", "https://github.com", "-o", "NUL"],
                                 capture_output=True, check=False).returncode == 0
        check(not reached, "the firewall rules do not block a program, so an offline build would prove nothing")
        return f"Windows Firewall blocks the app and {len(programs)} tools; a probe program was blocked too"


class WindowsStorePackage(WindowsPackage):
    """The Store MSIX, registered from its layout and started as Start does."""

    app_id = ""

    def install(self) -> str:
        import winreg

        makeappx = max(Path(r"C:\Program Files (x86)\Windows Kits\10\bin").glob("10.*/x64/makeappx.exe"))
        subprocess.run([str(makeappx), "unpack", "/p", str(self.package), "/d", str(self.root)],
                       check=True, stdout=subprocess.DEVNULL)
        with winreg.CreateKey(winreg.HKEY_LOCAL_MACHINE,
                              r"SOFTWARE\Microsoft\Windows\CurrentVersion\AppModelUnlock") as key:
            winreg.SetValueEx(key, "AllowDevelopmentWithoutDevLicense", 0, winreg.REG_DWORD, 1)
        # An app started from Start takes its environment from the registry.
        with winreg.CreateKey(winreg.HKEY_LOCAL_MACHINE,
                              r"SYSTEM\CurrentControlSet\Control\Session Manager\Environment") as key:
            winreg.SetValueEx(key, "Path", 0, winreg.REG_EXPAND_SZ, WINDOWS_PATH)
        with winreg.CreateKey(winreg.HKEY_CURRENT_USER, "Environment") as key:
            winreg.SetValueEx(key, "Path", 0, winreg.REG_EXPAND_SZ, "")
        manifest = self.root / "AppxManifest.xml"
        name = re.search(r'<Identity\s+Name="([^"]+)"', manifest.read_text(encoding="utf-8")).group(1)
        powershell(f"Add-AppxPackage -Register '{manifest}'")
        self.app_id = powershell(f"(Get-AppxPackage '{name}').PackageFamilyName") + "!DesignStudio"
        subprocess.run(["taskkill", "/F", "/IM", "explorer.exe"], capture_output=True, check=False)
        subprocess.Popen(["explorer.exe"], env={**os.environ, "PATH": WINDOWS_PATH})
        time.sleep(5)
        return f"registered {self.app_id}; long paths off"

    def start(self) -> None:
        subprocess.run(["explorer.exe", rf"shell:AppsFolder\{self.app_id}"], check=False)


class LinuxPackage(Package):
    def prepare(self) -> str:
        with tarfile.open(self.package) as archive:
            archive.extractall(self.root, filter="tar")
        # The app looks for Chrome on PATH; this one also opens the DevTools port.
        self.bin = self.work / "bin"
        self.bin.mkdir()
        chrome = self.bin / "google-chrome"
        # Its log shows what Chrome was already running at each start.
        chrome.write_text(
            f'#!/bin/sh\n{{ echo "$(date +%T.%N) $$ $*"; ps -eo pid,ppid,stat,etimes,args | grep "[c]hrome" | cut -c1-200; }} '
            f'>> {self.work}/desktop-chrome.log\n'
            f'exec /usr/bin/google-chrome --remote-debugging-port={DEBUG_PORT} "$@" 2>> {self.work}/desktop-chrome.log\n')
        chrome.chmod(0o755)
        hidden = [tool for tool in HIDDEN_ON_LINUX if os.path.lexists(f"/usr/bin/{tool}")]
        for tool in hidden:
            subprocess.run(["sudo", "mv", f"/usr/bin/{tool}", f"/usr/bin/{tool}.hidden"], check=True)
        return f"unpacked; hid {', '.join(hidden)}"

    def executable(self) -> Path:
        return next(path for path in self.root.rglob(APP_NAME) if path.is_file())

    def start(self) -> None:
        env = {name: os.environ[name] for name in ("HOME", "USER", "LANG", "DISPLAY", "XAUTHORITY") if name in os.environ}
        env["PATH"] = f"{self.bin}:/usr/bin:/bin"
        subprocess.Popen([str(self.executable())], env={**env, **(DEAD_PROXY if self.offline else {})},
                         cwd=Path.home(), stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                         start_new_session=True)


class MacPackage(Package):
    def prepare(self) -> str:
        subprocess.run(["ditto", "-x", "-k", str(self.package), str(self.root)], check=True)
        self.app = next(self.root.rglob(f"{APP_NAME}.app"))
        real = Path("/Applications/Google Chrome.app")
        moved = Path("/Applications/Google Chrome Installed.app")
        real.rename(moved)
        wrapper = real / "Contents" / "MacOS" / "Google Chrome"
        wrapper.parent.mkdir(parents=True)
        wrapper.write_text(f'#!/bin/sh\nexec "{moved}/Contents/MacOS/Google Chrome" '
                           f'--remote-debugging-port={DEBUG_PORT} "$@"\n')
        wrapper.chmod(0o755)
        subprocess.run(["codesign", "--verify", "--deep", "--strict", str(self.app)], check=True)
        verdict = subprocess.run(["spctl", "--assess", "--type", "execute", "-v", str(self.app)],
                                 capture_output=True, text=True, check=False)
        return f"seal intact; Gatekeeper says: {(verdict.stderr or verdict.stdout).strip().splitlines()[0].split(': ')[-1]}"

    def start(self) -> None:
        # `open` starts it as Finder does. With
        # no developer directory, macOS's git and python3 stubs do not run.
        env = {"DEVELOPER_DIR": "/nonexistent", **(DEAD_PROXY if self.offline else {})}
        command = ["open", str(self.app)]
        for name, value in env.items():
            command += ["--env", f"{name}={value}"]
        # `open` hands its own environment on, so it gets Finder's.
        finder = {name: os.environ[name] for name in ("HOME", "USER", "LOGNAME", "TMPDIR") if name in os.environ}
        subprocess.run(command, check=True, env={**finder, "PATH": "/usr/bin:/bin:/usr/sbin:/sbin"})


PACKAGES = {
    "windows-zip": WindowsPackage, "windows-store": WindowsStorePackage,
    "macos-arm64": MacPackage, "macos-x86_64": MacPackage, "linux": LinuxPackage,
}


# ── The steps ────────────────────────────────────────────────────────────────

class Smoke:
    def __init__(self, package: Package, version: str, report: Path, playwright) -> None:
        self.package = package
        self.version = version
        self.report = report
        self.playwright = playwright
        self.page: Page | None = None
        self.rows: list[tuple[str, str, float, str]] = []

    def step(self, name: str, action) -> bool:
        started = time.monotonic()
        try:
            note, result = action() or "", "Pass"
        except Exception as exc:  # recorded, so one fault does not hide the rest
            traceback.print_exc()
            note, result = str(exc), "**Fail**"
        seconds = time.monotonic() - started
        self.rows.append((name, result, seconds, note))
        print(f"[{result}] {name} ({seconds:.0f} s) {note}", flush=True)
        self.shoot(name)
        return result == "Pass"

    def shoot(self, name: str) -> None:
        stem = f"{len(self.rows):02d}-{re.sub(r'[^a-z0-9]+', '-', name.lower())}"
        try:
            if self.page and not self.page.is_closed():
                self.page.screenshot(path=self.report / f"{stem}.png", timeout=10_000)
        except Exception as exc:
            print(f"no page picture: {exc}")
        try:
            import mss
            with mss.mss() as screen:
                screen.shot(output=str(self.report / f"{stem}-desktop.png"))
        except Exception as exc:
            print(f"no desktop picture: {exc}")

    def launch(self) -> float:
        """Start the app and attach to its window; the seconds it took."""
        started = time.monotonic()
        self.package.start()
        status = wait_for("The app's local server", 60, lambda: call("/api/desktop/status", timeout=2))
        check(status.get("version") == self.version, f"the app says it is version {status.get('version')}")
        self.launch_attach("The app window")
        return time.monotonic() - started

    def launch_attach(self, what: str) -> None:
        def attach() -> Page | None:
            try:
                browser = self.playwright.chromium.connect_over_cdp(f"http://127.0.0.1:{DEBUG_PORT}", timeout=5000)
            except Exception:
                return None
            pages = [page for context in browser.contexts for page in context.pages if page.url.startswith(APP_URL)]
            return pages[0] if pages else None

        self.page = wait_for(what, 60, attach, 0.5)
        self.page.get_by_role("tab", name="Graph", exact=True).wait_for(state="attached", timeout=60_000)

    def first_launch(self) -> str:
        seconds = self.launch()
        # Only the app's own window is given the DevTools port on Windows. The
        # other platforms' fallback could be the same browser, so ask the app.
        if sys.platform != "win32":
            wait_for("The app saying it has a window of its own", 20,
                     lambda: (call("/api/desktop/focus", post=True) or {}).get("focused"))
        tools = self.dev_tools_seen()
        check(not tools, f"the app can see developer tools: {', '.join(tools)}")
        health = call("/api/health", timeout=60) or {}
        check(health.get("fbuild") and health.get("engine") == "fbuild", f"bundled fbuild is not in use: {health}")
        check(not health.get("arduinoCli"), "arduino-cli was found, so this is not a clean machine")
        check(seconds < 60, f"the window took {seconds:.0f} s")
        return f"own window in {seconds:.0f} s; no git, uv, Python or Node.js visible; {health['fbuildVersion']}"

    def dev_tools_seen(self) -> list[str]:
        """Developer tools the running app finds on the PATH it was given."""
        path = next((process.environ().get("PATH") or process.environ().get("Path")
                     for process in self.package.launchers()), None)
        check(path, "could not read the running app's PATH")
        print(f"app PATH: {path}")
        # Linux distributions ship Python 3; macOS ships stubs for both, which
        # its missing developer directory stops.
        expected = {"linux": {"python3"}, "darwin": {"git", "python3"}}.get(sys.platform, set())
        return [tool for tool in DEV_TOOLS if tool not in expected and shutil.which(tool, path=path)]

    def first_project(self) -> str:
        page = self.page
        page.get_by_role("button", name="Skip to the studio").click(timeout=30_000)
        page.get_by_role("button", name="Start with Juggle").first.click(timeout=30_000)
        self.speed().wait_for(timeout=30_000)
        canvas = page.locator("canvas[class*=canvasStandard]").first
        frames = set()
        for _ in range(5):
            frames.add(canvas.screenshot())
            page.wait_for_timeout(400)
        check(len(frames) >= 3, "the LED preview does not move")
        return "Juggle opened and its preview moves"

    def speed(self):
        return self.page.locator(".react-flow__node").filter(has_text="Juggle").get_by_label("speed value").first

    def build(self, minutes: int) -> str:
        """Upload tab > Check capacity: the whole build, with no board to flash."""
        page = self.page
        page.get_by_role("tab", name="Upload", exact=True).click()
        button = page.get_by_role("button", name=re.compile("^(Check capacity|Recheck)$"))
        started = time.monotonic()
        with page.expect_response(lambda r: r.url.endswith("/api/compile-check"), timeout=minutes * 60_000) as answer:
            button.click(timeout=60_000)
        result = answer.value.json()
        (self.report / f"build-{len(self.rows) + 1:02d}.json").write_text(json.dumps(result, indent=2), encoding="utf-8")
        check(result.get("ok"), f"the build failed: {json.dumps(result)[-1500:]}")
        page.get_by_role("button", name="Recheck", exact=True).wait_for(timeout=30_000)
        page.get_by_role("tab", name="Graph", exact=True).click()
        return f"built for {result.get('target')} in {(time.monotonic() - started) / 60:.1f} min"

    def first_build(self) -> str:
        try:
            return "nothing cached; " + self.build(FIRST_BUILD_MINUTES)
        except SmokeFailure as exc:
            first = str(exc)
        note = self.build(FIRST_BUILD_MINUTES)
        return f"first press failed, second press carried on and {note}. First failure: {first[-400:]}"

    def saved_project(self) -> dict:
        listing = call("/api/projects") or {}
        folder = Path(listing.get("dir", ""))
        check(folder.parts[-3:] == ("Documents", APP_NAME, "Projects"), f"projects are saved in {folder}")
        file = folder / "Juggle.fastled-project.json"
        check(file.is_file(), f"{file} does not exist")
        return json.loads(file.read_text(encoding="utf-8"))

    def saved_speed(self) -> float | None:
        for node in self.saved_project()["workspace"]["nodes"]:
            speed = node.get("data", {}).get("properties", {}).get("speed")
            if speed is not None:
                return speed
        return None

    def set_speed(self, value: str) -> None:
        self.speed().fill(value)

    def save(self) -> str:
        self.set_speed("0.7")
        self.page.keyboard.press("Control+s" if sys.platform != "darwin" else "Meta+s")
        wait_for("The saved file taking the new speed", 15, lambda: self.saved_speed() == 0.7)
        return "Documents holds the project, with the change"

    def second_launch(self) -> str:
        before = {process.pid for process in self.package.launchers()}
        check(len(before) >= 1, "the app is not running")
        browsers = self.browser_tabs_open()
        self.package.start_again()
        time.sleep(5)
        wait_for("The second copy stepping aside", 30, lambda: {p.pid for p in self.package.launchers()} == before)
        opened = self.browser_tabs_open() - browsers
        check(not opened, f"the second launch opened a web browser as well: {', '.join(sorted(opened))}")
        started = time.monotonic()
        answer = call("/api/desktop/focus", post=True)
        check(answer and answer.get("focused"), f"the running window did not come forward (answer: {answer})")
        return f"the first window stays the only one and comes forward in {time.monotonic() - started:.1f} s"

    def browser_tabs_open(self) -> set[str]:
        """Web browsers running on Windows, where the app's own window is not one."""
        if sys.platform != "win32":
            return set()
        names = {"msedge.exe", "chrome.exe", "firefox.exe", "iexplore.exe"}
        # Firefox's scheduled update check runs without a window.
        return {f"{' '.join(process.info['cmdline'] or [process.info['name']])[:300]} ({process.pid})"
                for process in psutil.process_iter(["name", "cmdline"])
                if (process.info["name"] or "").lower() in names
                and "--backgroundtask" not in (process.info["cmdline"] or [])}

    def reopen(self) -> str:
        seconds = self.launch()
        self.speed().wait_for(timeout=30_000)
        value = self.speed().input_value()
        check(value == "0.7", f"the project reopened with speed {value}, not 0.7")
        return f"the last project opens again, in {seconds:.0f} s"

    def recovery(self) -> str:
        self.set_speed("0.9")
        # Autosave writes ten seconds after the last edit (AUTOSAVE_INTERVAL).
        self.page.wait_for_timeout(15_000)
        doomed = [child for app in self.package.launchers() for child in [app, *app.children(recursive=True)]]
        doomed += self.app_windows()
        for process in doomed:
            try:
                process.kill()
            except psutil.NoSuchProcess:
                pass
        psutil.wait_procs(doomed, timeout=20)
        self.launch()
        self.speed().wait_for(timeout=30_000)
        value = self.speed().input_value()
        check(value == "0.9", f"the project reopened with speed {value}, not 0.9")
        # The close comes next. A Chromium window closed within three seconds of
        # opening (CHROMIUM_STARTUP_SECONDS) counts as one that failed to open.
        time.sleep(5)
        return "killed 15 s after an edit; the project reopened with it"

    def app_windows(self) -> list[psutil.Process]:
        """The browser drawing the app's window on macOS and Linux: it has the
        app's own profile, and can outlive a killed app."""
        found = []
        for process in psutil.process_iter():
            try:
                if any(APP_NAME.lower() in part.lower().replace("-", " ") for part in process.cmdline()
                       if part.startswith("--user-data-dir=")):
                    found.append(process)
            except (psutil.Error, OSError):
                pass
        return found

    def close(self) -> str:
        self.package.close(self.page)
        wait_for("The app closing", 60, lambda: not self.package.launchers())
        self.page = None
        # fbuild's daemon ends itself about 30 seconds after its last work.
        wait_for(f"Build tools ending (left: {self.package.leftovers()})", 60, lambda: not self.package.leftovers())
        return "nothing left running"

    def offline(self) -> str:
        how = self.package.go_offline()
        self.launch()
        self.speed().wait_for(timeout=30_000)
        self.set_speed("0.3")
        return f"{self.build(BUILD_MINUTES)}; {how}"

    def impatient_launch(self) -> str:
        """Open the app again while it is still opening: at once, and as soon as it answers."""
        rounds = 8
        for number in range(1, rounds + 1):
            browsers = self.browser_tabs_open()
            self.package.start()
            if number % 2:
                wait_for("The app's local server", 60, lambda: call("/api/desktop/status", timeout=2), 0.05)
            self.package.start_again()
            self.launch_attach(f"round {number}: the window")
            time.sleep(5)
            check(call("/api/desktop/status", timeout=20), f"round {number}: the app stopped answering")
            wait_for(f"Round {number}: one copy running", 45, lambda: len(self.package.launchers()) == 1)
            opened = self.browser_tabs_open() - browsers
            check(not opened, f"round {number}: a web browser opened as well: {', '.join(sorted(opened))}")
            self.close()
        return f"opened twice in a row {rounds} times; one working window each time"

    def run(self) -> bool:
        if (self.step("Unpack", self.package.prepare) and self.step("First launch", self.first_launch)
                and self.step("First project", self.first_project)):
            self.step("First build", self.first_build)
            self.step("Save", self.save)
            self.step("Second launch", self.second_launch)
            if self.step("Close", self.close):
                self.step("Reopen", self.reopen)
                self.step("Recovery", self.recovery)
                self.step("Close after recovery", self.close)
                self.step("Opened twice at once", self.impatient_launch)
                self.step("Offline build", self.offline)
                self.step("Close after offline build", self.close)
        return all(result == "Pass" for _, result, _, _ in self.rows)

    def write(self, title: str) -> None:
        lines = [f"### {title}", "", "| Step | Result | Time | Notes |", "| --- | --- | --- | --- |"]
        for name, result, seconds, note in self.rows:
            tidy = re.sub(r"\s+", " ", note).replace("|", "\\|")
            lines.append(f"| {name} | {result} | {seconds:.0f} s | {tidy} |")
        text = "\n".join(lines) + "\n"
        (self.report / "summary.md").write_text(text, encoding="utf-8")
        if summary := os.environ.get("GITHUB_STEP_SUMMARY"):
            with open(summary, "a", encoding="utf-8") as handle:
                handle.write(text)


def keep_logs(report: Path) -> None:
    home = Path.home()
    folders = [home / "Downloads" / "package-smoke", home / "Library" / "Application Support" / APP_NAME, home / ".local/share/design-studio-for-fastled"]
    if local := os.environ.get("LOCALAPPDATA"):
        folders += [Path(local) / APP_NAME, *Path(local).glob(f"Packages/*/LocalCache/Local/{APP_NAME}")]
    for number, folder in enumerate(folders):
        for log in folder.glob("desktop*.log"):
            shutil.copy2(log, report / f"{number}-{log.name}")


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("kind", choices=PACKAGES)
    parser.add_argument("package", type=Path)
    parser.add_argument("--report", type=Path, required=True)
    args = parser.parse_args()
    if os.environ.get("GITHUB_ACTIONS") != "true":
        raise SystemExit("This changes machine settings; it runs only on a GitHub runner.")
    version = re.search(r"-(\d+\.\d+\.\d+)-", args.package.name).group(1)
    report = args.report.resolve()
    report.mkdir(parents=True, exist_ok=True)
    work = Path.home() / "Downloads" / "package-smoke"
    work.mkdir(parents=True)
    with sync_playwright() as playwright:
        smoke = Smoke(PACKAGES[args.kind](args.package.resolve(), work), version, report, playwright)
        try:
            passed = smoke.run()
        finally:
            smoke.write(f"{args.package.name} ({args.kind})")
            keep_logs(report)
            if sys.platform == "linux":  # the checkout's own clean-up needs it
                for tool in HIDDEN_ON_LINUX:
                    if os.path.lexists(f"/usr/bin/{tool}.hidden"):
                        subprocess.run(["sudo", "mv", f"/usr/bin/{tool}.hidden", f"/usr/bin/{tool}"], check=False)
    return 0 if passed else 1


if __name__ == "__main__":
    raise SystemExit(main())
