# Clean-machine smoke test

A release candidate's desktop package, run the way a new user meets it: a
Windows account (or Mac, or Linux machine) that has never had Design Studio, a
developer toolchain, or this repository on it. It is the HW-17 evidence for
launch and install, helper discovery, permissions, offline use and recovery
([desktop distribution](desktop-distribution.md#signing-and-publishing)).

The packaging workflow's own launch smoke runs on CI runners and does not
replace it: a developer machine or runner has git, uv and Python on PATH, and
the first run on a clean account showed the helper had quietly relied on two of
them. To approximate a clean machine locally, run the helper with `PATH` cut to
`C:\Windows\System32` and fresh `FLS_DATA_DIR` and `FLS_CONTENT_DIR` folders.

Record each run in [Results](#results) with the package's run number and commit.
Never call a build ready unless it passed under the conditions below, and name
every condition a run did not cover.

## On GitHub

**Actions > Package Smoke Test** (`.github/workflows/package-smoke.yml`) runs
most of this on fresh runners: the Windows ZIP, the Store package, both Macs and
Linux. Give it the number of the Release or Desktop Packages run that built the
packages, within the 7 days that run keeps them; **run it on Desktop Packages
before tagging**, so a fault it finds does not need the tag moved. It checks each
file's SHA-256, then drives the app's own window
(`scripts/release/package_smoke.py`) through first launch, Juggle, the first build
with nothing cached, save, second launch, close, reopen, recovery, opening the app
twice at once and an offline build.
Long paths are off, developer tools are hidden from the app, and the Store package
starts from the Start menu's app list. Each job uploads pictures and a summary.

It does not cover these, so a person still does:

- a real board: the port list, the driver, flashing and the LEDs;
- the microphone;
- SmartScreen's and Gatekeeper's messages;
- a standard Windows account, Windows 11 itself (the runners are Windows Server,
  signed in as an administrator), and an install from the Store.

## Windows

About an hour, most of it the first build's toolchain download.

### Before you start (in your own account)

1. Download the `design-studio-for-fastled-windows-x86_64` artifact from the
   **Desktop Packages** run for the candidate commit. Artifacts need a GitHub
   sign-in, so do this in your own account.
2. Copy the ZIP to `C:\Users\Public\Downloads`, where the test account can
   read it.
3. Turn Windows long-path support **off** (the Windows default) in an
   administrator PowerShell, and set it back to `1` afterwards if you need it
   for other work:

   ```powershell
   Set-ItemProperty HKLM:\SYSTEM\CurrentControlSet\Control\FileSystem LongPathsEnabled 0
   ```

   This setting is machine-wide (HKLM), so a PC that has it on hides every
   long-path failure from every account. Until 2026-11-23 all passing runs here
   had it on. See [Long paths off](#long-paths-off).
4. For the Store package, register its layout in the test account
   (`Add-AppxPackage -Register <layout>\AppxManifest.xml`, normal PowerShell)
   and start the app from the Start menu. Only an app started that way runs the
   build engine the way a user's does. The unpacked layout for each release goes
   in `C:\Users\Public\Downloads\fls-v<version>-msix-layout` with a steps file.
5. Have one supported hardware row ready
   ([support matrix](beta-support-matrix.md#supported-end-to-end-combo)), for
   example an ESP32-S3 with WS2812B LEDs on its own power supply, and a
   data-capable USB cable.

### Create the test account

1. Settings > Accounts > Other users > **Add account**.
2. Choose **I don't have this person's sign-in information**, then **Add a
   user without a Microsoft account**.
3. Name it (for example `fls-test`) and give it a password. Leave it a
   **standard** account: a new user usually is one, and the app must not need
   elevation.
4. Sign in as the test account and let Windows finish setting it up.

### Run it

Note the time and outcome of each step.

1. **Unpack.** Copy the ZIP to the test account's Downloads, then **Extract All**.
2. **First launch.** Run `Design Studio for FastLED.exe`. The archive is
   unsigned, so expect SmartScreen: **More info > Run anyway**. Record the
   publisher it named.
   - Pass: a Design Studio window opens (not a browser tab, no console window)
     within about 30 seconds.
   - If WebView2 is missing, the app opens the browser instead. That is the
     designed fallback; record it.
3. **First project.** The Start Gallery opens. Choose **Juggle**. The LED
   preview animates.
4. **Microphone permission.** Pick **Audio Spectrum**. Allow the microphone and
   check the levels move when you speak. Then reopen Juggle.
5. **Board and port.** Plug the board in. On the **Upload** tab the port appears
   within a few seconds. If not, record the board and its USB chip; a CP210x or
   CH340 driver is the user's step, not the app's.
6. **First upload.** Choose the board's exact profile on the Hardware tab, then
   **Upload**. The first build downloads the compiler, board core and libraries
   (ESP32 can take 15 minutes or more).
   - Pass: progress is shown throughout, the upload completes, and the LEDs run
     Juggle.
   - Record the total time and any confusing message.
   - A first download can fail part-way. If it does, record the message and
     whether pressing **Upload** again carries on.
7. **Save.** Ctrl+S. Check `Documents\Design Studio for FastLED\Projects` holds
   the project file.
8. **Second launch.** Run the .exe again: the existing window comes to the front
   instead of a second copy opening.
9. **Recovery.** Change Juggle's speed, wait 15 seconds (autosave writes ten
   seconds after the last edit), then end the app from
   Task Manager. Launch it again: the project reopens with the change, or
   File > **Recover Snapshot…** offers it.
10. **Offline.** Turn off the network, launch, change the speed and **Upload**.
    - Pass: it builds and uploads from the cached toolchain.
11. **Close.** Close the window. No Design Studio, arduino-cli, fbuild or
    esptool process is left running.

### Collect and clean up

1. Copy `%LOCALAPPDATA%\Design Studio for FastLED\desktop.log` to
   `C:\Users\Public\Downloads`. The log is rewritten at each launch, so copy it
   after the first attempt if you want that attempt's errors.
2. Sign back in to your own account and send the notes and the log.
3. Remove the test account (Settings > Accounts > Other users > **Remove**, then
   **Delete account and data**). This deletes its toolchain copy and test
   project and touches nothing in your own account.

## macOS and Linux

The same steps apply, with these differences:

- **macOS:** create the user in System Settings > Users & Groups. The app is
  `Design Studio for FastLED.app` inside the ZIP. A
  [signed and notarized](macos-signing.md) build should open with one
  "downloaded from the internet" prompt and nothing else; an ad hoc build is
  blocked by Gatekeeper. Either way, record the exact message and what it took
  to open it (Privacy & Security > **Open Anyway**). Run once on Apple
  Silicon and once on Intel.
- **Linux:** a fresh user (`sudo adduser fls-test`). Serial access needs the
  user in the `dialout` group (`uucp` on Arch); record whether the app explained
  that when the port was missing.
- Data root and log location differ per platform; see
  [runtime layout](desktop-distribution.md#runtime-layout).

## Long paths off

On a default Windows PC (`LongPathsEnabled = 0`) a path over 260 characters
fails. Two rules came out of the 1.0.0 to 1.0.4 blocker and still apply:

- **Test with long paths off, on a new standard account, with the real Store
  package started from Start, through first build and upload.** A passing run
  with long paths on proves nothing about this.
- **The packaged app runs a copy of `esptool.exe` from the build root.** Started
  from the packaged app, fbuild could not launch `esptool.exe` from the install
  folder ("Access is denied", os error 5), though the same file ran from a
  shell. The cause is probably a job-object refusal, not proven. The frozen
  Windows helper copies it to `<build root>\tools` at start-up and hands that
  path to fbuild (`_stage_outside_install` in `backend/toolchain.py`). Any new
  bundled tool that fbuild spawns needs the same treatment.

What the fixes were, for a future engine move:

- Build trees live in `%USERPROFILE%\.design-studio-for-fastled`, not the
  Store's redirected AppData (`FLS_BUILD_DIR`), which shortens the app's own
  paths. fbuild's package cache is the part that fails.
- fbuild 2.5.52 refused the ESP32 toolchain and framework in its short-path
  fallback: it rejects any extracted path of 248 or more characters, and no
  `FBUILD_CACHE_DIR` can help because the longest paths below the cache root are
  already 245 to 290. FastLED/fbuild#2175 (in 2.5.55) installs the ESP32 packages
  under short hashed folders. FastLED/fbuild#2188 (in 2.5.56)
  does the same for RP2040, Teensy and STM32. The app has no engine fallback for
  this. `fbuild --fix-win` needs an administrator and is not offered.
- arduino-cli, chosen by hand on 2026-11-23, installed and compiled the ESP32
  core with long paths off.

On 2026-11-28, on 2.5.56 with long paths off and an empty package cache, a
FastLED pattern sketch built from a shell for every family the app offers:
STM32, RP2040, Teensy 4.1, AVR, megaAVR, SAMD21, SAMD51, UNO R4 WiFi, nRF52840
DK, ESP8266, classic ESP32 and ESP32-S3. On 2.5.55 the ESP32, S2, C3, C6, H2,
ESP8266, Uno, Nano Every, Feather M0, nRF52840 DK and UNO R4 WiFi built; the
Pico W, Teensy 4.1 and Black Pill F411 failed at package install. Only the
ESP32-S3 has built and uploaded from a packaged app.

## Results

| Date | Platform | Package (run, commit) | Tester | Result | Notes |
| --- | --- | --- | --- | --- | --- |
| 2026-11-22 | Windows 11, standard account | 44913821613, `a4b9cbfc` | Steve | **Fail** at step 6 | The helper cloned FastLED with `git` and fbuild installed its own esptool with `uv`; a clean account has neither. Fixed: pinned libraries download as GitHub tag archives, and `FBUILD_ESPTOOL_PATH` points fbuild at the bundled esptool. |
| 2026-11-22 | Windows 11, fresh standard account | 44966086525, `deb9fd65` | Steve | **Fail** at step 2 | Upload, save, recovery, offline upload and exit passed; SmartScreen named the publisher "Unknown". The app opened in the browser, not its window: Windows marks files extracted from a downloaded ZIP, and .NET Framework refused the marked `Python.Runtime.dll`. Fixed with a `loadFromRemoteSources` launcher config. |
| 2026-11-22 | Windows 11, same account | 44968147471, `35d4d8af` | Steve | **Pass** | Rerun of the steps the browser fallback affected. Together with the previous run, every step passed on this package's code. |
| 2026-11-22 | Windows 11, Steve's account, Store MSIX layout of `v1.0.0` | 45019039682, `d9cd827e` | Claude | **Pass** (launch, build, upload) | WebView2 window opened; an ESP32-S3 sketch built and flashed to COM3 through the package's own fbuild and esptool. Long paths were on and the app was not started from Start, so it missed both failures found the next day. |
| 2026-11-23 | Windows 11, new standard account `storetest-longname`, long paths off, Store 1.0.1 layout | 1.0.1 package | Steve | **Fail** at the first build | fbuild 2.5.52 refused the ESP32 toolchain and framework (see [Long paths off](#long-paths-off)). arduino-cli, chosen by hand, built and uploaded. |
| 2026-11-26 | `storetest-longname`, long paths off, Store-identity layout from Start | local build of `main` `8df5772c` | Steve | **Pass** (build, upload) | fbuild 2.5.55, default engine; esptool run from the account's build folder. Not a first download and not a never-used account. |
| 2026-11-28 | New standard account, long paths off, never ran fbuild, Store MSIX from the tag, started from Start | 46099584414, `v1.0.3` | Steve | **Pass** (all steps) | fbuild 2.5.56, ESP32-S3: the first package download failed, and pressing Upload again downloaded, built and uploaded. No log kept. Not covered: an install from the Store itself (hand registration needs Developer Mode), a PC without Node.js and the GitHub CLI on its PATH, other boards. |
| 2026-11-28 | New standard account, long paths off, same conditions | 46112683994, `v1.0.4` | Steve | **Pass** (first launch, first upload) | The one change in 1.0.4, the retry of a broken download: the packages downloaded and Juggle uploaded with one press of Upload. |
| 2026-12-01 | New standard account, long paths off, MSIX registered from `fls-v1.0.5-msix-layout` | 46437344032, `v1.0.5` | Steve | **Pass** (first upload, library download, search) | Juggle uploaded to the ESP32-S3; the HUB75 64 × 32 P4 panel downloaded from the online parts library; a part search found its part. |
| 2026-12-01 | New standard account, long paths off, rebuilt MSIX from the moved tag | 46461951889, `v1.0.5` at `da96529a7` | Steve | **Pass** (wrong-board stop, first upload) | With no board chosen and an ESP32-S3 plugged in, Upload stopped and named the wrong board; after choosing the ESP32-S3 the upload succeeded. |
| 2026-12-27 | GitHub runners: Windows ZIP, Store package, both Macs, Linux | 52041517971, `v1.2.0` at `7925564f4` (superseded) | Package Smoke Test | **Fail** on Windows and Linux | Opening the app a second time while it started froze both Windows packages in some runs. Later builds of `main` showed two copies running on Linux. Builds also stopped behind a proxy with no localhost exception. All fixed, and the tag moved before anything was published. |
| 2026-12-27 | GitHub runners: Windows ZIP, Store package, both Macs, Linux | 52055321550, `v1.2.0` at `cdf1b9102` | Package Smoke Test ([ZIP](https://github.com/stevenmunn312-tech/Design-Studio-for-FastLED/actions/runs/52056235664), [Store](https://github.com/stevenmunn312-tech/Design-Studio-for-FastLED/actions/runs/52056238925), [Apple silicon](https://github.com/stevenmunn312-tech/Design-Studio-for-FastLED/actions/runs/52056245295), [Intel](https://github.com/stevenmunn312-tech/Design-Studio-for-FastLED/actions/runs/52056397784), [Linux](https://github.com/stevenmunn312-tech/Design-Studio-for-FastLED/actions/runs/52056906878)) | **Pass** (all 13 steps on each) | Linux needed a rerun: the test allowed fbuild's daemon exactly the 30 seconds it takes to end. No real board, microphone or standard account. |
| 2026-12-27 | Windows 11, short board test in a new standard account, long paths off, MSIX registered from `fls-v1.2.0-cdf1b9102-msix-layout` | 52055321550, `v1.2.0` at `cdf1b9102` | Steve | **Pass** | First upload of Juggle to an ESP32-S3 with its LEDs, and the microphone in Audio Spectrum. |
| 2027-01-02 | GitHub runners: Windows ZIP, Store package, both Macs, Linux | 53163990484, `main` at `261e85ee1` (1.3.0, before the tag) | Package Smoke Test ([run](https://github.com/stevenmunn312-tech/Design-Studio-for-FastLED/actions/runs/53165684740)) | **Pass** on all five | GitHub had no Apple silicon runner free at first, so that leg was started again. No real board, microphone or standard account. |
| 2027-01-02 | GitHub runners: Windows ZIP, Store package, both Macs, Linux | 53185284658, `v1.3.0` at `261e85ee1` | Package Smoke Test ([run](https://github.com/stevenmunn312-tech/Design-Studio-for-FastLED/actions/runs/53187128595)) | **Pass** on all five | The draft release's own packages. No real board, microphone or standard account. |
| 2027-01-02 | Windows 11, short board test in a new standard account, long paths off, MSIX registered from `fls-v1.3.0-msix-layout` | 53185284658, `v1.3.0` at `261e85ee1` | Steve | **Pass** | First upload of Juggle to an ESP32-S3 with its LEDs, and the microphone in Audio Spectrum. |
