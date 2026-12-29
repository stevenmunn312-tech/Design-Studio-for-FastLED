# Desktop Distribution

Design Studio for FastLED can be shipped as a portable desktop bundle that requires no
separate Node.js or Python installation. The package deliberately keeps the
tested web UI: one native launcher contains the Python runtime and upload
helper and serves the production Vite assets on localhost. On Windows it shows
them in a native window drawn by the system WebView2 runtime; on macOS and
Linux it shows them in an app window of an installed Chromium browser, and
opens the default browser where there is none (see
[macOS and Linux window](#macos-and-linux-window)). The macOS package is an
application bundle, `Design Studio for FastLED.app`.

## Why this shape

- It reuses the existing FastAPI upload, serial-streaming, and SD-provisioning
  code rather than maintaining a second Electron/Tauri backend.
- It avoids bundling a second browser engine. Windows draws the window with
  the Edge WebView2 runtime that is part of the operating system, which is the
  same Chromium engine the browser policy already covers. macOS and Linux
  borrow a Chromium browser the user already has, because their system web
  views (WKWebView, WebKitGTK) lack Web MIDI and the File System Access
  pickers.
- PyInstaller's one-folder mode is inspectable and easier to diagnose than a
  one-file executable. It also keeps the native `fbuild`, `fbuild-daemon`, and
  frozen `esptool` tools beside the launcher.
- The source launchers remain the developer path and are unchanged.

PyInstaller builds are host-specific, so Windows, macOS, and Linux packages
must each be built on their target operating system. Linux builds should use
the oldest distribution/glibc version included in the intended support range.

## Build

Use a clean Python 3.11 virtual environment on the target operating system:

```bash
python -m venv .venv-package
# Activate .venv-package (Scripts\\activate on Windows; source bin/activate on macOS/Linux)
python -m pip install -r backend/requirements-packaging.txt -c backend/constraints.txt
npm ci
npm run package:desktop
```

The command:

1. creates the production/PWA frontend build;
2. freezes the launcher and upload helper in PyInstaller one-folder mode;
3. freezes a standalone `esptool` and copies the native fbuild CLI/daemon;
4. includes the project and runtime dependency notices;
5. on macOS, completes the bundle's `Info.plist`, signs the bundle again and
   verifies its seal (see [macOS app](#macos-app));
6. starts the frozen launcher with an isolated temporary data directory and
   checks the desktop-status endpoint plus rendered app shell, and on macOS
   also launches the app with its window; and
7. writes a platform archive under `release/desktop/`: a zip on Windows and
   macOS (made with `ditto` on macOS), a `.tar.gz` on Linux.

Useful development flags are `--skip-frontend`, `--skip-smoke`, and
`--no-archive`, passed after `npm run package:desktop --`.

## Windows window

`desktop/launcher.py` builds a console-less (`--windowed`) launcher on Windows.
It starts the helper on a background thread, waits for it to answer, and opens
a pywebview window on the WebView2 runtime. Closing the window stops the
helper. Behaviour that differs from the pywebview defaults, all set in the
launcher:

- **Profile:** a persistent WebView2 profile under `<data root>\WebView2`
  keeps localStorage and granted microphone/MIDI permissions between launches.
  It is separate from any browser profile, so browser-held localStorage does
  not carry over; projects and patterns on disk do.
- **Links and popups:** external links and `window.open` targets go to the
  default browser. Blank and same-origin popups stay in WebView2, because the
  community share flow opens an empty named window and later posts a form
  into it. The main window never navigates away from the app.
- **Downloads** are allowed (firmware and file exports) and ask where to save.
- **Browser behaviour kept:** text selection, Ctrl+wheel/pinch zoom, native
  drag, and the default context menu.
- **Fullscreen:** WebView2 only fills its own control when the page requests
  fullscreen, so the launcher follows `ContainsFullScreenElementChanged` and
  takes the whole window borderless over the screen, then restores it
  (maximized if it was) when the page leaves fullscreen or Esc is pressed.
- **Second launch** asks the running instance to raise its window
  (`POST /api/desktop/focus`) instead of opening a browser tab.
- **No console:** output goes to `<data root>\desktop.log`; the previous run's
  log is kept as `desktop.previous.log`. Every helper
  subprocess passes `NO_CONSOLE_WINDOW` from `backend/subprocess_flags.py`;
  without it each arduino-cli, fbuild, esptool or PowerShell call would open a
  console window. Add the flag to any new spawn site.
- **Downloaded copies:** Windows marks every file extracted from a downloaded
  ZIP, and .NET Framework refuses to load marked assemblies, so pythonnet
  could not start and the window fell back to the browser. The packager writes
  `Design Studio for FastLED.exe.config` with `loadFromRemoteSources` beside
  the launcher, Microsoft's switch for a host that trusts its own folder.
- **Missing WebView2:** pywebview would fall back to the retired MSHTML
  engine, so the launcher checks the renderer and instead opens the default
  browser, showing a message box whose OK button stops the helper.
- `FLS_DESKTOP_DEBUG=1` enables DevTools. Setting
  `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=9222` exposes
  the page to a CDP client for automated checks.

The pywebview overrides replace three of its WebView2 event handlers, so
`backend/constraints.txt` pins pywebview exactly; re-check them on every
upgrade (`backend/tests/test_desktop_launcher.py` asserts they still exist).

## macOS and Linux window

On macOS and Linux the launcher looks for Google Chrome, Microsoft Edge,
Brave or Chromium (`find_chromium` in `desktop/launcher.py`: the application
folders on macOS, `PATH` on Linux) and starts it with `--app=<url>`, which
gives a window with no tabs or address bar. Nothing is bundled.

- **Profile:** `--user-data-dir=<data root>/Chromium` keeps localStorage and
  granted microphone/MIDI permissions between launches, apart from the user's
  browsing. It also makes that browser process the Studio's alone, so the
  launcher waits on it: when it exits, the helper stops.
- **Linux:** closing the window ends the browser, so it stops the Studio.
  `--class=design-studio-for-fastled` names the window, and the launcher
  writes `~/.local/share/applications/design-studio-for-fastled.desktop`
  (under `$XDG_DATA_HOME` when set) on each start of a frozen bundle, pointing
  at wherever the folder now is. The entry gives the application-menu item and
  the window its icon (the bundled `web/icon-512.png`). Nothing removes it
  when the folder is deleted.
- **macOS:** a Mac browser keeps running after its last window closes, so
  closing the window leaves the Studio running. A hidden Tk root answers the
  Dock: clicking the app opens the window again, and Cmd+Q in the window or
  quitting the app stops the Studio. The window belongs to the browser, so the
  Dock shows it under the browser's icon, beside the app's own.
- **Second launch** asks the running instance to open the window
  (`POST /api/desktop/focus`). The launcher cannot tell whether one is already
  open, so this, like a Dock click, can open a second Studio window.
- **Links** to other sites open in a browser window on the Studio's profile,
  which is not signed in to the user's accounts.
- **Snap browsers** are skipped: a snap cannot write a profile inside the
  hidden data root. Ubuntu's `chromium-browser` is a script that starts the
  snap, and is skipped too.
- **A browser that exits within three seconds** with an error failed, and the
  launcher falls back. A clean exit depends on the profile's `SingletonLock`,
  read before the browser starts. With a copy left running on the profile the
  browser handed the window to it, and the launcher cannot see that copy exit,
  so it falls back. With none, the user closed the window (on macOS, quit the
  browser), and the Studio stops.
- **Fallback:** with no usable Chromium browser the Studio opens in the
  default browser. From a terminal the launcher prints the address and stops
  on Ctrl+C. With no terminal (the macOS app, or Linux started from the
  desktop) it shows a small Tk window: on macOS closing it only hides it and
  **Quit** stops the helper; on Linux closing it stops the helper. Output then
  goes to `desktop.log` in the data root, and a startup error such as port
  8008 in use shows as an alert.

## macOS app

PyInstaller's `--windowed` mode builds `Design Studio for FastLED.app`. The
launcher and its Python runtime sit in `Contents/MacOS` and
`Contents/Frameworks`, the web build in `Contents/Resources`, and the fbuild
and esptool tools in `Contents/MacOS/tools`, beside the executable where the
helper looks for them. The licenses, notices and README go in
`Contents/Resources`, because a bundle may keep only code in
`Contents/MacOS`. The bundle identifier is
`io.github.stevenmunn312-tech.DesignStudioForFastLED`; signing,
notarization and the user's privacy grants attach to it, so it stays fixed
once a signed build ships. The icon is `desktop/assets/app.icns`, which
`scripts/assets/make-brand-icons.py` draws on Apple's 1024 grid with the
artwork in the central 824 square.

A Finder-launched app has no terminal, so the app needs a window of its own;
[macOS and Linux window](#macos-and-linux-window) describes it. Tk comes from
the bundled Python. macOS does not start a second copy of an open app.

PyInstaller signs the bundle before the tools, notices and `Info.plist`
changes go in, which breaks its seal, and macOS reports an app with a broken
seal as damaged. The packager therefore signs each tool and the bundle again
and runs `codesign --verify --deep --strict`. With the signing secrets set it
signs with a Developer ID and the hardened runtime, has Apple notarize the
bundle and staples the ticket; without them the signature is ad hoc. See
[macOS signing and notarization](macos-signing.md).

The headless smoke test never builds the window, so a second run starts the
app as Finder would, without `FLS_NO_BROWSER`, and fails if the app quits
after its server answers.

## Runtime layout

The application directory is read-only in normal use. Writable files go to two
per-user roots (`backend/user_data.py`):

| Platform | Content root (Projects, My Patterns) | Data root (everything rebuildable) |
| --- | --- | --- |
| Windows | `Documents\\Design Studio for FastLED` | `%LOCALAPPDATA%\\Design Studio for FastLED` |
| macOS | `~/Documents/Design Studio for FastLED` | `~/Library/Application Support/Design Studio for FastLED` |
| Linux | `~/Documents/Design Studio for FastLED` | `$XDG_DATA_HOME/design-studio-for-fastled` or `~/.local/share/design-studio-for-fastled` |

The data root holds helper configuration, downloaded Arduino CLI binaries,
the WebView2 (Windows) or Chromium (macOS, Linux) profile and `desktop.log`.
Build trees (the fbuild project with
its vendored libraries, the Arduino library cache and sketch workspaces) go
to a build root: on Windows `%USERPROFILE%\.design-studio-for-fastled`,
elsewhere the data root (`FLS_BUILD_DIR` overrides it, and an explicit
`FLS_DATA_DIR` keeps them in the data root). A Store install redirects the
data root into `AppData\Local\Packages\<package>\LocalCache\Local`, about
130 characters before the username, and the build trees nest about 127 more,
past Windows' 260-character limit on a PC with long paths off (the default).
The profile folder is not redirected, so uninstalling leaves the build root
behind; everything in it is rebuildable. On Windows the helper also copies the
bundled `esptool.exe` into `<build root>\tools` at start-up and gives fbuild
that copy: started from the packaged app, fbuild cannot launch it from the
install folder ([long paths off](clean-machine-smoke-test.md#long-paths-off)).
fbuild's own package cache stays in `%USERPROFILE%\.fbuild`, or with long
paths off in a short folder such as `C:\fbuild-cache`. Projects and patterns are kept apart in Documents because they
are the person's own work: an MSIX (Store) install redirects AppData into the
package and deletes it on uninstall, and Documents is where people look.
Windows resolves Documents through the shell, so a redirected (OneDrive)
Documents folder is followed.

Projects and patterns saved before 2026-11 sit in the data root. Helper startup
moves them into the content root file by file (copy, then remove the original),
gives a different file already holding a name a suffixed name instead of
overwriting it, and removes each old folder once empty. Setting
`FLS_CONTENT_DIR`, `FLS_PROJECTS_DIR` or `FLS_PATTERNS_DIR` moves content
elsewhere and turns this migration off. `FLS_DATA_DIR` moves only the data
root, so an isolated run (the packaging smoke test) sets both it and
`FLS_CONTENT_DIR`.

The launcher binds only to `127.0.0.1`. Port 8008 remains the application/API
contract; a second launch reopens an existing desktop instance, while an
unrelated process on that port produces an actionable startup error.

## Validation status

Automated packaging and launch smoke is not a support promise. It does not
cover signing, a clean end-user account, default-browser behavior, physical
serial ports or hardware upload; the
[clean-machine smoke test](clean-machine-smoke-test.md) does.

| Target | Evidence |
| --- | --- |
| Windows x86-64 | Packaged and launch-smoked on CI runners and locally. Passed the clean-machine smoke test on fresh standard accounts, including long paths off (see its results). |
| Linux x86-64 | Packaged on CI. A bundle built and launched under WSL2 (Ubuntu 22.04, WSLg on X11, Chrome 158, 2026-11-24): Chrome app window of class `design-studio-for-fastled`, desktop entry written, second launch, close, quick relaunch, no-browser fallback window and port-in-use alert all worked. Unverified: a real Linux desktop (the entry's menu item and icon), Wayland, other browsers and distributions. |
| macOS ARM64 and Intel | Packaged on CI. On both, `codesign --verify --deep --strict` passes on the re-signed bundle, the headless smoke passes and the app keeps running with its window. Nobody has opened a downloaded bundle on a real Mac: Gatekeeper's handling of the ad hoc signature and the window's look are unchecked. |
| Offline PWA | Relaunched from a clean Chromium profile with the network off (2026-11-14): the service worker served the shell, fonts loaded and a starter opened with a running preview. Help and the runtime-cached images were not opened. |

Every CI archive has a SHA-256 file and a GitHub provenance attestation.
macOS bundles carry the pinned wheel's own `fbuild` and `fbuild-daemon`.

A launcher fault the Linux run found, now fixed: the port check bound without
`SO_REUSEADDR`, so a quick relaunch reported port 8008 in use. Keep it in mind
for any new port probe.

## Signing and publishing

The portable archives are unsigned. Before a platform's archive is described
as supported it still needs:

- Authenticode signing for the Windows launcher and bundled executables;
- macOS signing with a Developer ID, hardened runtime, and notarization. The
  build does this once the secrets in
  [macOS signing and notarization](macos-signing.md) are set; the bundle is
  signed ad hoc until then (Apple Developer Program membership was decided
  2026-11-22; enrolment deferred 2026-12-10 for its cost, planned for early
  February 2027);
- checksums for every archive and an artifact provenance record (the workflow
  writes both);
- a clean-machine launch/upload smoke per published platform; and
- publication through the normal tagged-release process.

Do not describe an unsigned or unvalidated platform package as supported in the
beta support matrix.

The Windows bundle can also be packed as an MSIX for the Microsoft Store, which
signs it; see [Microsoft Store](microsoft-store.md).

## GitHub package workflow

`.github/workflows/desktop-packages.yml` runs the host-specific packager on
Windows, Linux, macOS Apple Silicon, and macOS Intel. It records a SHA-256 file
beside each archive and retains the outputs as Actions artifacts. Started by
hand it makes no GitHub release: the packages are run artifacts only. It has no
tag trigger of its own; for a pushed version tag the
[release workflow](versioning-and-releases.md#release-workflow) calls it
(`workflow_call`, with the gated commit as `ref`) on all four platforms, after
checking CI, and drafts the release from its packages (decided 2026-12-08,
replacing local release builds). The Windows job also packs the
[Microsoft Store](microsoft-store.md) MSIX into its own artifact.

The launch smoke checks that the bundled fbuild is found. fbuild is also the
helper's default engine, but the smoke does not check the reported engine,
because a saved preference can change it. A failed smoke lists each check that
did not pass.

Each package job attests its archives with
`actions/attest-build-provenance`: GitHub signs which workflow run, commit and
runner produced each file. Check one with
`gh attestation verify <file> --repo <owner>/<repo>`.

The macOS jobs print each bundled tool's architecture and version and bundle the
pinned wheel's own `fbuild` and `fbuild-daemon`. If a later pin's tools stop
running on a Mac runner, that step or the launch smoke fails.

## UI test and macOS app test

`npm run test:e2e` runs the Playwright test in `e2e/` against the packaged app
in `release/desktop/`, so build it first with `npm run package:desktop`. The
test starts the launcher headless on port 8008 (the built page always calls
the helper there) with a fresh data folder, and refuses to run while another
Studio holds that port. It walks one first run: the welcome dialog, the Fire
starter lighting the LED preview, the Upload tab reaching the helper, and no
console errors. Screenshots land in `artifacts/e2e/`. Install the browser once
with `npx playwright install chromium`.

`.github/workflows/macos-app-test.yml` runs that on an Apple silicon runner:
it builds the app, runs the UI test, then opens the app as Finder would,
photographs the desktop with `screencapture`, checks that the window came from
the Chromium route, and checks that the Studio stops when that browser quits.
The screenshots and `desktop.log` are the run's
`macos-app-test-screenshots` artifact. It starts by hand only. It does not click the Dock icon or close the window, so those still
need a person at a Mac.
