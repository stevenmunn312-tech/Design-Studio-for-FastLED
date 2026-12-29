from __future__ import annotations

import io
import json
import os
import socket
import sys
from pathlib import Path
from types import SimpleNamespace

import pytest


ROOT = Path(__file__).resolve().parents[2]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from desktop import launcher  # noqa: E402


def test_configure_environment_keeps_mutable_state_outside_bundle(monkeypatch, tmp_path):
    bundle = tmp_path / "installed"
    tools = bundle / "tools"
    tools.mkdir(parents=True)
    fbuild = tools / ("fbuild.exe" if os.name == "nt" else "fbuild")
    fbuild.write_bytes(b"tool")
    data = tmp_path / "user-data"

    monkeypatch.setattr(launcher, "install_dir", lambda: bundle)
    for key in ("FLS_DATA_DIR", "FLS_PATTERNS_DIR", "FLS_PROJECTS_DIR", "FBUILD_BIN"):
        monkeypatch.delenv(key, raising=False)
    old_path = os.environ.get("PATH", "")

    assert launcher.configure_environment(data) == data.resolve()
    assert os.environ["FLS_DATA_DIR"] == str(data.resolve())
    # Projects and patterns stay in Documents: the launcher leaves them to storage.
    assert "FLS_PATTERNS_DIR" not in os.environ
    assert "FLS_PROJECTS_DIR" not in os.environ
    assert os.environ["FBUILD_BIN"] == str(fbuild)
    assert os.environ["PATH"].split(os.pathsep, 1) == [str(tools), old_path]


def test_app_version_reads_package_metadata():
    import json

    expected = json.loads((ROOT / "package.json").read_text(encoding="utf-8"))["version"]
    assert launcher.app_version() == expected


ORIGIN = "http://localhost:8008/"


def test_is_app_url_matches_scheme_host_and_port():
    assert launcher.is_app_url("http://localhost:8008/projects?id=1", ORIGIN)
    assert not launcher.is_app_url("http://localhost:8009/", ORIGIN)
    assert not launcher.is_app_url("https://localhost:8008/", ORIGIN)
    assert not launcher.is_app_url("http://127.0.0.1:8008/", ORIGIN)


def test_external_links_open_in_the_browser_but_app_and_blank_popups_stay():
    assert launcher.opens_in_browser("https://github.com/owner/repo/issues/new", ORIGIN)
    assert launcher.opens_in_browser("http://localhost:3000/", ORIGIN)
    # The community share flow opens an empty named window, then posts a form into it.
    assert not launcher.opens_in_browser("about:blank", ORIGIN)
    assert not launcher.opens_in_browser("", ORIGIN)
    assert not launcher.opens_in_browser("data:text/html,hi", ORIGIN)
    assert not launcher.opens_in_browser("http://localhost:8008/help", ORIGIN)


def test_macos_app_mode_needs_a_frozen_launcher_inside_an_app_bundle(monkeypatch):
    inside = "/Applications/Design Studio for FastLED.app/Contents/MacOS/Design Studio for FastLED"
    assert launcher.is_macos_app("darwin", inside) is False  # not frozen
    monkeypatch.setattr(launcher.sys, "frozen", True, raising=False)
    assert launcher.is_macos_app("darwin", inside) is True
    assert launcher.is_macos_app("darwin", "/opt/studio/Design Studio for FastLED") is False
    assert launcher.is_macos_app("linux", inside) is False


def test_applescript_string_escapes_quotes_and_backslashes():
    assert launcher.applescript_string('port "8008" in C:\\x') == '"port \\"8008\\" in C:\\\\x"'


def test_native_window_is_windows_only():
    assert launcher.native_window_available("darwin") is False
    assert launcher.native_window_available("linux") is False


def test_focus_endpoint_raises_the_native_window_when_one_exists():
    from fastapi import FastAPI
    from fastapi.testclient import TestClient

    # A fresh app: create_app() also mounts the built frontend (dist/), which
    # the backend CI job never builds, onto the helper app every test shares.
    app = FastAPI()
    launcher.add_desktop_routes(app)
    client = TestClient(app)
    raised: list[bool] = []

    assert client.post("/api/desktop/focus").json() == {"ok": True, "focused": False, "opening": False}

    app.state.desktop_focus = lambda: raised.append(True)
    assert client.post("/api/desktop/focus").json() == {"ok": True, "focused": True}
    assert raised == [True]
    assert client.get("/api/desktop/status").json()["desktop"] is True


def test_raising_the_window_pins_it_only_on_the_windows_own_thread(monkeypatch):
    # Set from a request's thread, TopMost froze the app for good when it was
    # opened a second time while starting.
    log = []

    class Form:
        invoking = False

        def Invoke(self, action):
            self.invoking = True
            action()
            self.invoking = False

        def __setattr__(self, name, value):
            if name == "TopMost":
                log.append((value, self.invoking))
            object.__setattr__(self, name, value)

    class Window:
        native = Form()

        def restore(self):
            log.append("restore")

        def show(self):
            log.append("show")

        def __setattr__(self, name, value):
            raise AssertionError(f"{name} set outside the window's thread")

    monkeypatch.setitem(sys.modules, "System", SimpleNamespace(Action=lambda action: action))
    launcher._raise_window(Window())
    assert log == ["restore", "show", (True, True), (False, True)]


def test_the_page_is_checked_on_every_load_and_hashed_assets_are_not(tmp_path):
    from fastapi import FastAPI
    from fastapi.testclient import TestClient

    # 2026-12-08: after each desktop rebuild the first launch ran the previous
    # build. The page has to be asked for again, so an update is never hidden
    # behind a copy the window kept.
    (tmp_path / "index.html").write_text("<!doctype html>", encoding="utf-8")
    (tmp_path / "sw.js").write_text("", encoding="utf-8")
    (tmp_path / "assets").mkdir()
    (tmp_path / "assets" / "index-abc123.js").write_text("", encoding="utf-8")
    app = FastAPI()
    app.mount("/", launcher.desktop_static_files(tmp_path), name="desktop-static")
    client = TestClient(app)

    assert client.get("/").headers["cache-control"] == "no-cache"
    assert client.get("/index.html").headers["cache-control"] == "no-cache"
    assert client.get("/sw.js").headers["cache-control"] == "no-cache"
    assert "cache-control" not in client.get("/assets/index-abc123.js").headers


@pytest.mark.skipif(sys.platform != "win32", reason="pywebview's WebView2 host is Windows-only")
def test_pinned_pywebview_still_has_the_handlers_the_launcher_replaces():
    edgechromium = pytest.importorskip("webview.platforms.edgechromium")

    for name in ("on_new_window_request", "on_navigation_start", "on_webview_ready"):
        assert callable(getattr(edgechromium.EdgeChrome, name)), name


@pytest.mark.skipif(sys.platform != "win32", reason="pywebview's WebView2 host is Windows-only")
def test_page_fullscreen_takes_the_whole_window_and_restores_maximized(monkeypatch):
    edgechromium = pytest.importorskip("webview.platforms.edgechromium")
    winforms = pytest.importorskip("webview.platforms.winforms")
    # The launcher drives pywebview's own window toggle.
    assert callable(winforms.BrowserView.BrowserForm.toggle_fullscreen)
    for name in ("on_new_window_request", "on_navigation_start", "on_webview_ready"):
        monkeypatch.setattr(edgechromium.EdgeChrome, name, getattr(edgechromium.EdgeChrome, name))
    monkeypatch.setattr(edgechromium.EdgeChrome, "on_fullscreen_element_changed", None, raising=False)
    launcher._install_webview_overrides("http://localhost:8008")

    class Form:
        is_fullscreen = False
        old_state = None
        WindowState = "Maximized"

        def toggle_fullscreen(self):
            if not self.is_fullscreen:
                self.old_state = self.WindowState
            self.WindowState = "Normal"
            self.is_fullscreen = not self.is_fullscreen

    class Core:
        ContainsFullScreenElement = True

    host = type("Host", (), {"form": Form()})()
    changed = edgechromium.EdgeChrome.on_fullscreen_element_changed

    changed(host, Core(), None)
    assert host.form.is_fullscreen
    changed(host, Core(), None)  # a repeated event must not toggle back
    assert host.form.is_fullscreen

    Core.ContainsFullScreenElement = False
    changed(host, Core(), None)
    assert not host.form.is_fullscreen
    assert host.form.WindowState == "Maximized"


def test_configure_environment_honours_the_data_dir_override(monkeypatch, tmp_path):
    override = tmp_path / "isolated"
    monkeypatch.setattr(launcher, "install_dir", lambda: tmp_path / "installed")
    monkeypatch.setenv("FLS_DATA_DIR", str(override))

    assert launcher.configure_environment() == override.resolve()


def test_only_web_links_are_handed_to_the_browser(monkeypatch):
    opened = []
    monkeypatch.setattr(launcher.webbrowser, "open", opened.append)
    for uri in ["https://github.com/owner/repo", "http://example.com/", "mailto:someone@example.com",
                "file:///C:/Windows/System32/calc.exe", "ms-settings:privacy", "javascript:alert(1)",
                "search-ms:query=x", "C:/Windows/System32/calc.exe"]:
        launcher.hand_to_browser(uri)
    assert opened == ["https://github.com/owner/repo", "http://example.com/", "mailto:someone@example.com"]


def test_builds_go_to_a_short_root_unless_the_data_root_was_chosen(monkeypatch, tmp_path):
    # A Store install's data root is ~130 characters before the username;
    # builds nest ~127 deeper, past Windows' 260-character limit when long
    # paths are off. The default data root sends builds to a short folder.
    import user_data

    short = tmp_path / "short"
    monkeypatch.setattr(launcher, "install_dir", lambda: tmp_path / "installed")
    monkeypatch.setattr(user_data, "default_data_dir", lambda system=None: tmp_path / "data")
    monkeypatch.setattr(user_data, "default_build_dir", lambda system=None: short)
    for key in ("FLS_DATA_DIR", "FLS_BUILD_DIR"):
        monkeypatch.delenv(key, raising=False)

    launcher.configure_environment()
    assert os.environ["FLS_BUILD_DIR"] == str(short)

    # An explicit data root (an isolated run) keeps its builds with it.
    monkeypatch.delenv("FLS_BUILD_DIR")
    monkeypatch.delenv("FLS_DATA_DIR")
    launcher.configure_environment(tmp_path / "isolated")
    assert "FLS_BUILD_DIR" not in os.environ


# ── Chromium app window (macOS, Linux) ────────────────────────────────────────

def test_find_chromium_prefers_an_installed_mac_browser(tmp_path):
    edge = tmp_path / "Applications" / "Microsoft Edge.app" / "Contents" / "MacOS" / "Microsoft Edge"
    edge.parent.mkdir(parents=True)
    edge.write_bytes(b"")

    # /Applications is searched first, and a Mac that has a browser there
    # (a CI runner has Chrome) rightly gets that one.
    installed = [path for path in _system_mac_browsers() if Path(path).is_file()]
    assert launcher.find_chromium("darwin", home=tmp_path) == (installed[0] if installed else str(edge))
    assert launcher.find_chromium("darwin", home=tmp_path / "nobody") in (None, *_system_mac_browsers())
    assert launcher.find_chromium("win32") is None


def _system_mac_browsers() -> list[str]:
    return [f"/Applications/{name}.app/Contents/MacOS/{name}" for name in launcher.MACOS_CHROMIUM_APPS]


def test_find_chromium_skips_snap_browsers_on_linux(tmp_path):
    # Ubuntu's chromium-browser is a script that starts the snap, which cannot
    # keep a profile in the hidden data root.
    wrapper = tmp_path / "chromium-browser"
    wrapper.write_text("#!/bin/sh\nexec /snap/bin/chromium \"$@\"\n", encoding="utf-8")
    brave = tmp_path / "brave-browser"
    brave.write_bytes(b"\x7fELF")
    installed = {"chromium-browser": str(wrapper), "brave-browser": str(brave)}

    assert launcher.is_snap_browser(str(wrapper))
    assert not launcher.is_snap_browser(str(brave))
    assert launcher.find_chromium("linux", which=installed.get) == str(brave)
    assert launcher.find_chromium("linux", which={"chromium-browser": str(wrapper)}.get) is None


def test_chromium_command_opens_an_app_window_on_its_own_profile(tmp_path):
    profile = tmp_path / "Chromium"
    mac = launcher.chromium_command("/x/chrome", ORIGIN, profile, "darwin")
    linux = launcher.chromium_command("/x/chrome", ORIGIN, profile, "linux")

    assert mac[:3] == ["/x/chrome", f"--app={ORIGIN}", f"--user-data-dir={profile}"]
    assert not any(arg.startswith("--class=") for arg in mac)
    assert f"--class={launcher.LINUX_APP_ID}" in linux


def test_a_browser_that_exits_at_once_is_not_an_app_window():
    stays = [sys.executable, "-c", "import time; time.sleep(30)"]
    process = launcher.start_chromium(stays, startup_seconds=0.5)
    try:
        assert process is not None and process.poll() is None
    finally:
        launcher._stop_process(process)

    assert launcher.start_chromium([sys.executable, "-c", "pass"], startup_seconds=10) is None
    assert launcher.start_chromium([str(Path("no-such-browser").resolve())]) is None


def test_a_window_closed_during_startup_stops_the_studio_instead_of_falling_back():
    # With no other browser on the profile, a clean exit is the user closing the window.
    closed = launcher.start_chromium([sys.executable, "-c", "pass"], startup_seconds=10, profile_free=True)
    assert closed is not None and closed.poll() == 0

    failed = [sys.executable, "-c", "raise SystemExit(1)"]
    assert launcher.start_chromium(failed, startup_seconds=10, profile_free=True) is None


def test_a_chromium_profile_is_in_use_only_while_its_lock_owner_runs(tmp_path):
    def lock(owner):
        def readlink(path):
            assert path == tmp_path / "SingletonLock"
            if owner is None:
                raise FileNotFoundError(path)
            return owner
        return readlink

    def in_use(owner, alive=(4321,)):
        return launcher.chromium_profile_in_use(tmp_path, readlink=lock(owner), running=lambda pid: pid in alive)

    assert not in_use(None)
    assert in_use("my-host-4321")
    assert not in_use("my-host-4321", alive=())  # left behind by a killed browser
    assert in_use("unreadable")


def test_the_studio_runs_until_the_app_window_browser_exits():
    from fastapi import FastAPI

    app = FastAPI()
    launcher.add_desktop_routes(app)
    seen = []
    process = launcher._spawn([sys.executable, "-c", "import time; time.sleep(0.5)"])

    class Watched:
        def wait(self):
            seen.append(app.state.desktop_focus is not None)
            return process.wait()

        poll = process.poll

    launcher.run_chromium_window(app, Watched(), ["unused"], macos_app=False)
    assert seen == [True]  # a second launch can reopen the window while it runs
    assert app.state.desktop_focus is None
    assert process.poll() is not None


# ── Linux desktop entry ───────────────────────────────────────────────────────

def test_desktop_entry_exec_quotes_the_path():
    assert launcher.desktop_entry_exec("/opt/Design Studio for FastLED/Design Studio for FastLED") == (
        '"/opt/Design Studio for FastLED/Design Studio for FastLED"'
    )
    assert launcher.desktop_entry_exec('/a/$b/"c"/100%') == '"/a/\\\\$b/\\\\"c\\\\"/100%%"'


def test_linux_desktop_entry_is_written_once_and_follows_the_bundle(tmp_path):
    applications = tmp_path / "share" / "applications"
    icon = Path("/opt/studio/_internal/web/icon-512.png")

    entry = launcher.install_linux_desktop_entry(Path("/opt/studio/Studio"), icon, applications)
    assert entry == applications / "design-studio-for-fastled.desktop"
    text = entry.read_text(encoding="utf-8")
    assert f'Exec="{Path("/opt/studio/Studio")}"'.replace("\\", "\\\\\\\\") in text
    assert f"Icon={icon}" in text
    assert "Terminal=false" in text
    # The app window's class, so the desktop gives it this entry's icon.
    assert f"StartupWMClass={launcher.LINUX_APP_ID}" in text

    written = entry.stat().st_mtime_ns
    assert launcher.install_linux_desktop_entry(Path("/opt/studio/Studio"), icon, applications) == entry
    assert entry.stat().st_mtime_ns == written

    launcher.install_linux_desktop_entry(Path("/home/me/moved/Studio"), icon, applications)
    assert "moved" in entry.read_text(encoding="utf-8")


def test_output_goes_to_the_log_only_when_nobody_would_see_it(monkeypatch):
    class Stream:
        def __init__(self, tty):
            self._tty = tty

        def isatty(self):
            return self._tty

    monkeypatch.setattr(launcher.sys, "stdout", Stream(True))
    assert launcher.logs_to_file(headless=False, macos_app=True) is (os.name != "nt")
    assert launcher.logs_to_file(headless=True, macos_app=True) is False
    assert launcher.logs_to_file(headless=False, macos_app=False) is False

    monkeypatch.setattr(launcher.sys, "stdout", Stream(False))  # started from the desktop
    assert launcher.logs_to_file(headless=False, macos_app=False) is (os.name != "nt")
    assert launcher.logs_to_file(headless=True, macos_app=False) is False

    monkeypatch.setattr(launcher.sys, "stdout", None)  # the windowed Windows build
    assert launcher.logs_to_file(headless=False, macos_app=False) is True


def test_a_listening_port_is_not_available_and_a_closed_one_is():
    import socket

    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as listener:
        if os.name != "nt":
            # As uvicorn's listener; its connections inherit the option.
            listener.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        listener.bind((launcher.HOST, 0))
        listener.listen(1)
        port = listener.getsockname()[1]
        assert launcher._port_available(port) is False
        # A finished connection lingers on the port after the listener closes;
        # Linux and macOS then refuse a plain bind for about a minute.
        with socket.create_connection((launcher.HOST, port)) as client:
            served, _ = listener.accept()
            served.close()
            client.recv(1)
    assert launcher._port_available(port) is True


def test_a_new_launch_keeps_the_last_runs_log(monkeypatch, tmp_path):
    # Smoke test 2026-11-28: a first build failed, the tester relaunched, and
    # the rewritten desktop.log no longer held anything from the failed run.
    log = tmp_path / "desktop.log"
    log.write_text("first run\n", encoding="utf-8")
    monkeypatch.setattr(sys, "stdout", sys.stdout)
    monkeypatch.setattr(sys, "stderr", sys.stderr)
    launcher._log_to_file(log)
    stream = sys.stdout
    print("second run")
    stream.close()
    assert (tmp_path / "desktop.previous.log").read_text(encoding="utf-8") == "first run\n"
    assert log.read_text(encoding="utf-8") == "second run\n"


def test_an_empty_log_does_not_replace_the_previous_one(monkeypatch, tmp_path):
    (tmp_path / "desktop.previous.log").write_text("the failed run\n", encoding="utf-8")
    log = tmp_path / "desktop.log"
    log.write_text("", encoding="utf-8")
    monkeypatch.setattr(sys, "stdout", sys.stdout)
    monkeypatch.setattr(sys, "stderr", sys.stderr)
    launcher._log_to_file(log)
    sys.stdout.close()
    assert (tmp_path / "desktop.previous.log").read_text(encoding="utf-8") == "the failed run\n"


def test_a_log_that_cannot_be_moved_is_added_to_not_erased(monkeypatch, tmp_path):
    log = tmp_path / "desktop.log"
    log.write_text("the failed run\n", encoding="utf-8")

    def locked(self, target):
        raise PermissionError("held open")

    monkeypatch.setattr(type(log), "replace", locked)
    monkeypatch.setattr(sys, "stdout", sys.stdout)
    monkeypatch.setattr(sys, "stderr", sys.stderr)
    launcher._log_to_file(log)
    print("next run")
    sys.stdout.close()
    assert log.read_text(encoding="utf-8") == "the failed run\nnext run\n"


def test_a_second_launch_of_another_version_is_refused_not_focused(monkeypatch):
    errors: list[str] = []
    focused: list[int] = []
    monkeypatch.setattr(launcher, "_running_desktop_version", lambda port: "9.9.9")
    monkeypatch.setattr(launcher, "app_version", lambda: "1.1.0")
    monkeypatch.setattr(launcher, "_report_error", errors.append)
    monkeypatch.setattr(launcher, "_focus_running_window", lambda port: focused.append(port) or True)

    assert launcher.main() == 2
    assert focused == []
    assert "9.9.9 is already running" in errors[0] and "1.1.0" in errors[0]


def test_a_second_launch_of_the_same_version_focuses_the_first(monkeypatch):
    focused: list[int] = []
    monkeypatch.setattr(launcher, "_running_desktop_version", lambda port: "1.1.0")
    monkeypatch.setattr(launcher, "app_version", lambda: "1.1.0")
    monkeypatch.setattr(launcher, "_focus_running_window", lambda port: focused.append(port) or True)
    monkeypatch.delenv("FLS_NO_BROWSER", raising=False)
    monkeypatch.delenv("FLS_DESKTOP_PORT", raising=False)

    assert launcher.main() == 0
    assert focused == [launcher.DEFAULT_PORT]


class _Answers:
    """Stands in for the running Studio's replies to the focus request."""

    def __init__(self, *answers: dict) -> None:
        self.answers = list(answers)

    def open(self, _request, timeout):
        answer = self.answers.pop(0) if len(self.answers) > 1 else self.answers[0]
        return io.BytesIO(json.dumps(answer).encode())


def test_a_second_launch_waits_for_a_window_still_opening(monkeypatch):
    monkeypatch.setattr(launcher.time, "sleep", lambda _seconds: None)
    opening = {"focused": False, "opening": True}
    monkeypatch.setattr(launcher, "_local_opener", _Answers(opening, opening, {"focused": True}))
    assert launcher._focus_running_window(1) is True

    # A Studio that runs in the browser has no window to wait for.
    monkeypatch.setattr(launcher, "_local_opener", _Answers({"focused": False, "opening": False}))
    assert launcher._focus_running_window(1) is False

    monkeypatch.setattr(launcher, "_local_opener", _Answers(opening))
    assert launcher._focus_running_window(1, wait_seconds=0) is False


def _second_copy(monkeypatch, versions):
    """main() as a second copy would run it; returns what it did."""
    did: list[str] = []
    monkeypatch.setattr(launcher.time, "sleep", lambda _seconds: None)
    monkeypatch.setattr(launcher, "_running_desktop_version", lambda port: versions.pop(0))
    monkeypatch.setattr(launcher, "app_version", lambda: "1.2.0")
    monkeypatch.setattr(launcher, "_report_error", lambda text: did.append(f"error: {text}"))
    monkeypatch.setattr(launcher, "_focus_running_window", lambda port: did.append("focus") or True)
    monkeypatch.delenv("FLS_NO_BROWSER", raising=False)
    monkeypatch.delenv("FLS_DESKTOP_PORT", raising=False)
    return did


def test_a_second_copy_waits_for_a_first_that_holds_the_port_but_does_not_answer_yet(monkeypatch):
    did = _second_copy(monkeypatch, [None, None, "1.2.0"])
    monkeypatch.setattr(launcher, "_port_available", lambda port: False)
    assert launcher.main() == 0
    assert did == ["focus"]


def test_the_copy_that_loses_the_port_hands_over_instead_of_opening_a_window(monkeypatch, tmp_path):
    did = _second_copy(monkeypatch, [None, "1.2.0"])
    monkeypatch.setattr(launcher, "_port_available", lambda port: True)
    monkeypatch.setattr(launcher, "configure_environment", lambda: tmp_path)
    monkeypatch.setattr(launcher, "logs_to_file", lambda **_kwargs: False)
    monkeypatch.setattr(launcher, "find_chromium", lambda: None)
    monkeypatch.setattr(launcher, "native_window_available", lambda: True)
    monkeypatch.setattr(launcher, "create_app", lambda: SimpleNamespace(state=SimpleNamespace()))
    monkeypatch.setattr(launcher, "run_native_window", lambda *_args: did.append("window"))
    monkeypatch.setattr(launcher, "_claim_port", lambda port: None)
    monkeypatch.setattr(launcher, "_start_server", lambda *_args: did.append("server"))
    assert launcher.main() == 0
    assert did == ["focus"]


def _free_port() -> int:
    with socket.socket() as probe:
        probe.bind((launcher.HOST, 0))
        return probe.getsockname()[1]


def test_only_one_copy_can_claim_the_port():
    port = _free_port()
    sock = launcher._claim_port(port)
    assert sock is not None
    assert launcher._claim_port(port) is None
    sock.close()


def test_the_server_answers_on_the_claimed_port_and_frees_it():
    pytest.importorskip("uvicorn")  # not among the backend CI job's packages
    from fastapi import FastAPI

    app = FastAPI()
    launcher.add_desktop_routes(app)
    port = _free_port()
    sock = launcher._claim_port(port)
    server, thread = launcher._start_server(app, port, sock)
    try:
        assert launcher._starting_desktop_version(port) == launcher.app_version()
    finally:
        launcher._stop_server(server, thread)
    # The port is free again for the next launch.
    again = launcher._claim_port(port)
    assert again is not None
    again.close()


def test_the_helper_tells_the_page_it_serves_to_call_its_own_origin():
    from fastapi import FastAPI
    from fastapi.testclient import TestClient

    app = FastAPI()
    launcher.add_desktop_routes(app)
    response = TestClient(app).get("/helper-origin.js")

    assert response.status_code == 200
    assert response.headers["content-type"].startswith("text/javascript")
    assert response.headers["cache-control"] == "no-store"
    assert response.text.strip() == "window.__FLS_HELPER_ORIGIN__ = location.origin;"


class _ClosingWindow:
    """A window whose page reports its saves finished after `polls` checks."""

    def __init__(self, polls: int | None, fail: bool = False) -> None:
        self.polls = polls
        self.fail = fail
        self.calls: list[str] = []

    def hide(self) -> None:
        self.calls.append("hide")

    def evaluate_js(self, script: str):
        if self.fail:
            raise RuntimeError("no page")
        self.calls.append(script)
        if script != launcher.SAVES_FINISHED_JS:
            return None
        if self.polls is None:
            return False
        self.polls -= 1
        return self.polls <= 0

    def destroy(self) -> None:
        self.calls.append("destroy")


def test_a_close_waits_for_the_page_to_finish_saving():
    window = _ClosingWindow(polls=3)
    saving = launcher.SaveBeforeClose(window, interval=0)
    saving._started = True  # run the wait here, not on its thread
    assert saving.allow_close() is False
    saving.finish()
    assert window.calls[:2] == ["hide", launcher.FINISH_SAVING_JS]
    assert window.calls.count(launcher.SAVES_FINISHED_JS) == 3
    assert window.calls[-1] == "destroy"
    assert saving.allow_close() is True


def test_a_page_that_never_finishes_or_cannot_answer_still_closes():
    stuck = _ClosingWindow(polls=None)
    saving = launcher.SaveBeforeClose(stuck, wait_seconds=0.05, interval=0.01)
    saving.finish()
    assert stuck.calls[-1] == "destroy" and saving.allow_close() is True

    broken = _ClosingWindow(polls=1, fail=True)
    saving = launcher.SaveBeforeClose(broken)
    saving.finish()
    assert broken.calls == ["hide", "destroy"] and saving.allow_close() is True


def test_the_page_defines_what_the_close_calls():
    page = (ROOT / "src" / "App.tsx").read_text(encoding="utf-8")
    assert "__flsFinishSaving = () =>" in page and "__flsFinishSaving" in launcher.FINISH_SAVING_JS
    assert "__flsSavesFinished = true" in page and "__flsSavesFinished" in launcher.SAVES_FINISHED_JS


def test_closing_mid_run_asks_and_an_idle_close_does_not():
    asked: list[bool] = []

    def ask(answer):
        def asking():
            asked.append(True)
            return answer
        return asking

    assert launcher._allow_close(lambda: False, ask(False)) is True
    assert asked == []
    assert launcher._allow_close(lambda: True, ask(False)) is False
    assert launcher._allow_close(lambda: True, ask(True)) is True
    assert asked == [True, True]


def test_a_close_confirmed_mid_run_is_not_asked_about_again():
    asked: list[bool] = []

    def confirm() -> bool:
        asked.append(True)
        return len(asked) == 1

    window = _ClosingWindow(polls=1)
    saving = launcher.SaveBeforeClose(window, interval=0)
    window.destroy = lambda: window.calls.append(f"closed {saving.allow_close(confirm)}")
    saving.finish = lambda: None  # the saves are run by hand below
    assert saving.allow_close(confirm) is False  # Yes: the saves start
    launcher.SaveBeforeClose.finish(saving)  # destroy() raises the close again
    assert window.calls[-1] == "closed True"
    assert asked == [True]


def test_a_close_refused_mid_run_keeps_the_window_and_asks_next_time():
    window = _ClosingWindow(polls=1)
    saving = launcher.SaveBeforeClose(window, interval=0)
    assert saving.allow_close(lambda: False) is False
    assert saving.allow_close(lambda: False) is False
    assert window.calls == []
