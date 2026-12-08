# Microsoft Store

The Windows desktop bundle ships to the Microsoft Store as an MSIX package of
the PyInstaller bundle described in [desktop distribution](desktop-distribution.md).
The Store signs every package it accepts, so a Store build needs no code-signing
certificate of our own. The portable ZIP on GitHub stays unsigned.

## What makes the bundle Store-ready

- **Native window, no console.** The launcher is windowed and shows the Studio
  in WebView2; helper subprocesses pass `NO_CONSOLE_WINDOW`.
- **User work outside the package.** MSIX redirects AppData writes into the
  package's own folder, which uninstall deletes. (A folder that already exists
  in the real AppData, such as one left by the portable build, is written in
  place instead and survives.) Projects and My Patterns live in
  `Documents\Design Studio for FastLED`, so neither case can lose them; only
  rebuildable data (toolchains, caches, the WebView2 profile, `desktop.log`)
  is in AppData. Build trees go to `%USERPROFILE%\.design-studio-for-fastled`
  instead, because the redirected AppData path leaves them past Windows'
  260-character limit ([runtime layout](desktop-distribution.md#runtime-layout));
  an uninstall leaves that cache behind. A packaged app still reads the real AppData, so the
  first-start migration finds content the portable build left there.
- **No self-update.** Store apps update only through new Store submissions.
- **Manifest:** `desktop/assets/AppxManifest.xml`. A full-trust desktop app
  (`runFullTrust`) with the `microphone` device capability. Minimum Windows is
  10 1809 (17763), the oldest release WebView2 supports.
- **Per-monitor DPI awareness.** `desktop/assets/launcher.manifest` is
  embedded in the launcher and declares `PerMonitorV2`, so the window stays
  sharp at any display scale and when moved between monitors. Without it the
  kit warns: pywebview sets DPI awareness at runtime through ctypes, which
  the kit cannot see.
- **Logos:** `desktop/assets/msix/`, rendered from `public/icon-512.png` by
  `scripts/assets/make-desktop-icons.py` (which also writes the launcher's
  `app.ico`). Re-run it when the icon changes and commit the output. Besides
  the files the manifest names, it writes the scale and `targetsize` copies
  (light and dark unplated) that Start, the taskbar and search ask for.
  `desktop/build.py` indexes them into one `resources.pri` with `makepri`;
  without that index, which 1.0.4 lacked, Windows sees only the 44 px logo and
  Start draws it shrunk on a dark plate.

## Build

On Windows with the Windows SDK installed (it provides `makeappx.exe`), in the
packaging environment from [desktop distribution](desktop-distribution.md#build):

```bash
npm run package:desktop -- --msix --msix-identity-name <Package/Identity/Name> --msix-publisher "<Package/Identity/Publisher>" --msix-publisher-display-name "<Publisher display name>"
```

The **Desktop Packages** workflow (`.github/workflows/desktop-packages.yml`)
does this on its Windows runner and uploads the package as the
`msix-store-upload-windows-x86_64` artifact, kept 30 days, separate from the
archives. Set the repository variables `MSIX_IDENTITY_NAME`, `MSIX_PUBLISHER` and
`MSIX_PUBLISHER_DISPLAY_NAME` to the Partner Center values to make it
Store-ready; they are public (the Store shows them), so variables, not secrets.

Partner Center lists the three identity values under the reserved app's
**Product identity** page. Without them the build uses local test values,
which install locally but are rejected by a Store upload. The package is
written to `release/desktop/DesignStudioForFastLED-<version>-windows-x86_64.msix`
and its unpacked layout to `.desktop-build/msix-layout/`. The version is
`package.json`'s `x.y.z` plus `.0`, because the Store reserves the fourth part.
Each submission needs a higher version than the last.

## Test locally

The `.msix` is unsigned, so Windows will not install it directly. With Developer
Mode on, register the layout folder instead; it runs packaged, with the same
identity, AppData redirection and capabilities:

```powershell
Add-AppxPackage -Register .desktop-build\msix-layout\AppxManifest.xml
```

Start it from the Start menu, then remove it with
`Get-AppxPackage *DesignStudioForFastLED* | Remove-AppxPackage`. Removing the
package deletes its redirected AppData, which is the reason projects live in
Documents; check that they survive.

A packaged launch does not inherit the shell's environment, so a test on a
machine already running a helper on 8008 stops with the port-in-use message.
To test beside one, run a `.cmd` inside the package that sets
`FLS_DESKTOP_PORT`, `FLS_CONTENT_DIR` (so startup does not move real
projects) and `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS` (to block the page's
calls to 8008), then starts the executable:
`Invoke-CommandInDesktopPackage -PackageFamilyName <family> -AppId DesignStudio -Command cmd.exe -Args '/c "<launch.cmd>"' -PreventBreakaway`.

Before each submission, run the Windows App Certification Kit on the `.msix`.
It needs an elevated prompt (Run as administrator), started in the repository
root with only the package to test in `release\desktop`:

```powershell
& "C:\Program Files (x86)\Windows Kits\10\App Certification Kit\appcert.exe" test -appxpackagepath (Resolve-Path release\desktop\*.msix).Path -reportoutputpath "$PWD\artifacts\wack-report.xml"
```

The run takes several minutes and ends with a pass or fail line; the XML
report lists each test. Delete an old report first, because the kit will not
overwrite one.

Expect an overall **PASS** with 23 tests passed and one optional test failed.
The kit does not count optional tests towards the overall result. The failure
is **Blocked executables**, which flags every binary that can start a process or contains a string
such as `cmd`, `reg` or `powershell`, and starting compilers, `esptool` and
`fbuild` is what the helper does. Many hits are only text matches (`BASH` in
`unicodedata.pyd`, for example). The `runFullTrust` justification below
covers it. Every other test should pass; investigate any that does not.

## Submit

Submit only the package built from the release tag, once every release step
before the tag is done. The Store wants each submission's version higher than
the last, so an interim package forces a version bump to replace it.

1. Register a Partner Center developer account (free for individuals; needs
   identity verification) and reserve the name **Design Studio for FastLED**.
2. Download the `msix-store-upload-windows-x86_64` artifact from the
   [release workflow](versioning-and-releases.md#release-workflow) run for
   the tag. Check its SHA-256 against the `.msix` line of that run's
   `SHA256SUMS.txt` (also on the draft release); that line records which
   package the Store got. Run WACK on it.
3. Create a submission and upload the `.msix`.
4. **Restricted capability:** explain `runFullTrust`. Suggested text: "Design
   Studio is a desktop development tool. It runs a local helper that compiles
   firmware with the Arduino toolchain, flashes microcontrollers over USB
   serial ports, and opens native file dialogs, which needs a full-trust
   desktop process."
5. **Listing:** the copy is in [Store listing](store-listing.md):
   description, at least one screenshot (1366x768 or larger),
   category Developer tools, the age-rating questionnaire, a privacy policy
   URL and a support contact. The privacy policy is
   [`PRIVACY.md`](../../PRIVACY.md); give its GitHub URL,
   `https://github.com/stevenmunn312-tech/Design-Studio-for-FastLED/blob/main/PRIVACY.md`,
   and keep it in step with what the app stores and sends. Say in the description that the app downloads
   compilers and board support packages (Arduino CLI, ESP32 and RP2040 cores,
   FastLED) on first use, and that it needs a USB connection to a
   microcontroller board to upload.
6. **Pricing:** free. The AnimARTrix module is licensed non-commercially
   (see `THIRD_PARTY_NOTICES.md`).

Certification usually takes a few days. Updates are new submissions with a
higher version. The Store has 1.1.0, certified on 2026-12-05.

If **Submit for certification** stays disabled while every section shows
Updated or Complete, try another browser. For 1.1.0 Chrome kept it disabled,
its validation never leaving "Running", and Edge submitted at once.
