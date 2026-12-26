# Todo

Active steps only. 1.1.0 is released on GitHub, the website and the Microsoft
Store (2026-12-05). Every code finding of the two 2026-12-05 app review passes
is done and recorded in the [changelog](CHANGELOG.md) and Git history; what is
left of them needs a real machine or a later dependency release. The
[2026-12-26 bug hunt](#bug-hunt-2026-12-26) is open code work. Tick each when
its outcome is recorded where it belongs, and empty this file when they are
done.

- **Bench and community testing** is in the
  [bench backlog](docs/plans/bench-backlog.md).
- **Deferred and follow-on work**, including macOS and Linux signing, is in the
  [post-v1 list](docs/plans/post-v1.md).
- **Completed release work** is recorded in the
  [changelog](CHANGELOG.md), the
  [support matrix](docs/release/beta-support-matrix.md), the
  [smoke tests](docs/release/clean-machine-smoke-test.md) and Git history.

## 1.2.0 release

Prepared 2026-12-17 (version, changelog, README, notices, support matrix).
**1.2.0 ships with signed and notarized macOS packages and waits for them**
([macOS signing](docs/release/macos-signing.md)). The steps left follow the
[release checklist](docs/release/versioning-and-releases.md#release-checklist).

- [ ] Apple Developer Program enrolment approved (paid 2026-12-17), secrets
  added, and a macOS-only Desktop Packages run signed, notarized and checked;
  then `MACOS_SIGNING_REQUIRED=true`.
- [ ] Changelog date set to the tag date.
- [ ] CI green on the commit to tag.
- [ ] Annotated tag `v1.2.0` on that commit, pushed on its own; the release
  workflow gates it and drafts the GitHub release. It has never run past its
  gate.
- [ ] Clean-machine smoke test on the draft's packages.
- [ ] Release notes in the draft, keeping its integrity record; publish.
- [ ] Store MSIX from the same run, checked against `SHA256SUMS.txt`, submitted
  from Edge.
- [ ] Record the release in the versioning doc's table and point the website
  at it.

## Open from the 2026-12-05 app review

- [ ] **F10 · macOS helper on a person's Mac.** The code is done and
  `macOS Helper Check` passed on macos-15 (2026-12-09). Still to see on a real
  desktop: a real card reader, and whether the Open/Save panel takes the
  keyboard by itself (on the runner Finder stayed frontmost, so the test
  brings the panel forward).
- [ ] **G, H and I bench checks.** In the
  [bench checklist](docs/plans/bench-checklist-2026-12-review.md), ordered by
  rig. The W5500 and STM32/SAMD51 checks moved to the bench backlog.
- [ ] **Drop the `workbox-build` glob override** in `package.json` once
  workbox-build takes glob 15 or later itself (it clears the dev-only glob and
  minimatch advisories under `vite-plugin-pwa`).

## Bug hunt 2026-12-26

Four parallel hunts over the code at `9b165e008`: node evaluation and preview,
firmware and hardware, UI and project state, and the helper and desktop app.
**R** means the wrong result was reproduced offline with the app's own code;
**T** means it was traced through the code only. Nothing was checked in a real
browser, a real firmware compile or on a board, so confirm the trigger before
fixing. Line numbers are from that commit. The reproductions are in the
gitignored `tmp/bughunt-1` to `tmp/bughunt-4`. B1 to B6, the ones that lost work,
are fixed and in the [changelog](CHANGELOG.md).

### High: the app or helper fails

- [ ] **B7 · The desktop app does not start behind a proxy with no localhost
  exception (R with `HTTP_PROXY`, simulated for Windows proxy settings).** The
  launcher's three loopback calls (`desktop/launcher.py:185, 198, 226`) go through
  the proxy and time out after 30 s. *Fix:* one module-level opener with
  `ProxyHandler({})` for all three, and catch `http.client.HTTPException`, which a
  non-HTTP service on 8008 raises. *Test:* `HTTP_PROXY` set; a garbage reply.
- [ ] **B8 · Windows Open and Save dialogs corrupt accented and non-Latin paths
  (R).** PowerShell prints the path in the OEM code page and
  `_run_dialog_process` (`backend/storage.py:482`) decodes it as ANSI: Open
  answers 500 and Save writes a wrongly named file. *Fix:* set
  `[Console]::OutputEncoding` to UTF-8 in both scripts and decode as UTF-8.
  *Test:* print an accented and a CJK path with `PYTHONUTF8` unset.
- [ ] **B9 · arduino-cli builds fail for some non-ASCII Windows user names (R with
  a stub tool).** `_arduino_directory` (`backend/toolchain.py:1747`) reads UTF-8
  JSON as ANSI: "Ángel" raises an uncaught `TypeError`, "José" yields a wrong
  path. *Fix:* one JSON-tool runner with `encoding="utf-8", errors="replace"` for
  this and the calls at `toolchain.py:2647, 2738` and `firmware.py:1510`; treat
  empty output as unavailable. *Test:* the stub with both names.
- [ ] **B10 · One locked legacy file stops the helper starting (R).**
  `migrate_legacy_content` (`backend/storage.py:184`) runs unguarded in the app's
  startup. *Fix:* catch `OSError` per file, log it, start anyway and retry next
  launch. *Test:* one file refuses to move; the rest move and the app starts.
- [ ] **B11 · Upload crashes for a 1.8" ST7735 on the Diagnostics layout (R).**
  `findDeployBlockingErrors` (`src/utils/validateGraph.ts:954`) recurses whenever
  there is an unresolved-part error, but layout-fit and HT16K33 address errors
  remove no node, so it never ends. *Fix:* recurse only when `withoutUnresolved`
  held a node; otherwise report the errors and carry on. *Test:* that panel, and
  an HT16K33 with a bad address.

### High: firmware that does not build or does not match the wiring

- [ ] **B12 · SPI colour TFTs on non-ESP boards are wired to pins the sketch never
  uses (R).** `assignPartPins` picks SCK and MOSI from the general pool (Mega 2
  and 3), while `_spiBusBegin` (`src/codegen/helpers/spiBusCpp.ts:42`) calls plain
  `SPI.begin()` on the core's own pins (Mega 52 and 51). No rule reports it; 31
  boards are affected. *Fix:* record each board's hardware SPI pair as
  `boardI2cDefaults.ts` does for I2C, place there, and block any other pair on
  fixed-SPI boards. Check the ESP8266's allowed pairs too. *Test:* every bundled
  non-ESP board gets its hardware pair or is blocked.
- [ ] **B13 · Moved I2C pins are ignored on non-ESP boards (R).** The gate passes
  a moved SDA/SCL pair (`src/utils/boardPinValidation.ts:384`), but the sketch
  emits `Wire.begin()` on the board's fixed bus. The INMP441's I2S pins have the
  same gap on Teensy 3.x and STM32. *Fix:* where `boardTakesWirePins` is false,
  block an on-board pair that is not the default and offer to restore it; apply
  the rule to fixed I2S pins. *Test:* moved blocks, default passes, every board.
- [ ] **B14 · A feedback loop between signal nodes generates code that does not
  compile (R).** The canvas allows the loop and the preview runs it, but
  `topoSort` (`src/codegen/cppGenerator.ts:222`) emits a variable before its
  declaration, with no diagnostic. DFPlayer `playing` or fan `rpm` driving its own
  part is a natural way to reach it. *Fix:* a shared cycle finder over the
  generator's edges (custom-screen widget edges stay exempt), reported as a
  blocking error that names the nodes; or emit back edges as last frame's value.
  *Test:* two Math nodes wired in a ring.
- [ ] **B15 · Flow Field, String Particles, Game of Life and Fractal Field do not
  compile on AVR boards (R with avr-g++).** avr-libc has no `exp2f` or `log2f`
  (`src/nodes/shared/trailFadeCpp.ts:23`, `src/nodes/field/codegen.ts:346, 370`).
  *Fix:* emit `powf(2.0f, x)` and `logf(x) * 1.442695f`. *Test:* no AVR sketch
  contains either name.
- [ ] **B16 · Power Monitor readings on a display do not compile on SAMD boards
  (T).** `dtostrf` is used without its header
  (`src/codegen/displays/infoDisplayCpp.ts:652`, `tftDisplayCpp.ts:1554`).
  *Fix:* include `<avr/dtostrf.h>` on SAMD when it is used, or share one small
  float formatter. *Test:* the include on a SAMD board.

### Medium: editing and projects

- [ ] **B17 · Opening another project while Save As is waiting mixes the two
  (T).** `handleSaveAs` (`src/components/MenuBar/MenuBar.tsx:570`) makes the copy
  current and adopts its board link whatever the canvas now shows, so autosave
  then writes the other project's graph into the copy. *Fix:* if the current
  project changed while the dialog was open, add the copy without making it
  current or adopting the link. *Test:* switch project before the dialog resolves.
- [ ] **B18 · Undoing Ungroup or a collection removal leaves a group that cannot
  be opened (R).** The history slice omits `graphs`
  (`src/state/graphStore.ts:2559`), and the damage survives a reload. *Fix:* add
  `graphs` to the slice and rebuild missing entries on load. *Test:* ungroup,
  undo, enter.
- [ ] **B19 · Pasting a Group, Pattern Collection or designed display into another
  project gives an empty node (R for Group, T for the rest).** The clipboard holds
  only nodes and edges (`src/state/graphStore.ts:1175`). *Fix:* carry the
  reachable graphs and display documents, give them new ids on paste and include
  them in the trust check. *Test:* copy, load another project, paste.
- [ ] **B20 · A copied display cannot get a screen design, and a copied Touch node
  still points at the original panel (R).** `duplicateNodeDocument`
  (`src/state/displayNodeSync.ts:329`) sets `displayId` with no document behind
  it, and nothing remaps `panelId`. *Fix:* set `displayId` only when a document
  was cloned; remap `panelId` through the old-to-new id map. *Test:* both.
- [ ] **B21 · Number fields that act on each keystroke damage data (R).** Typing 18
  over 19 in the custom board editor commits "1" first and erases the pin rows
  (`src/components/Hardware/CustomBoardEditor.tsx:270`); typing 55 in a show
  event's time locks the section at 5 s
  (`src/components/Canvas/ShowLaneEditor.tsx:1033`). *Fix:* a commit on blur or
  Enter option in `ClampedNumberInput`, used in both. *Test:* both fields.
- [ ] **B22 · Custom Palette swatches are rebuilt on every change (R).** The key
  includes the colour (`src/components/Canvas/bodies/PaletteEditorBody.tsx:238`),
  so the input is replaced mid-edit and a stop dragged past its neighbour stops
  moving. *Fix:* stable stop keys, and follow the dragged stop by identity.
  *Test:* the same input survives a change; a drag crosses a neighbour.
- [ ] **B23 · Ctrl+Shift+Z never redoes, and Caps Lock disables the Ctrl shortcuts
  (R).** `src/App.tsx:775` compares `e.key` with lower-case letters. *Fix:* use
  `e.key.toLowerCase()` once at the top. *Test:* both cases.

### Medium: upload, SD card and helper

- [ ] **B24 · The card-reader copy keeps an old show of the same size (R).** Show
  records are fixed-size and `backend/sd_card.py:211` compares only the size.
  *Fix:* compare content for `/shows/*`. *Test:* same size, different bytes.
- [ ] **B25 · Songs with non-Latin titles of equal length overwrite each other
  (R).** `safeTitle` (`src/utils/showUpload.ts:106`) turns each letter into `_`.
  *Fix:* allocate unique names once per payload, ignoring case, and use that list
  for tracks and files. *Test:* "Привет" with "Москва", "Song!" with "Song?".
- [ ] **B26 · Cancel does nothing during "Checking the player fits" (R).**
  `runShowUpload` passes no signal to `compileCheck`
  (`src/state/upload/uploadStore.ts:1169`) and then asks for the card anyway.
  *Fix:* pass `run.signal`, cancel the check from `cancelUpload`, and stop before
  the card prompt. *Test:* cancel mid-check.
- [ ] **B27 · A failed HUB75 library download blocks HUB75 builds until restart
  (R).** `_fbuild_hub75_lib_ready` is set whatever the result
  (`backend/toolchain.py:1597`). *Fix:* set it only when `rc == 0`, and return a
  "download" failure instead of compiling on. *Test:* fail, then succeed.
- [ ] **B28 · Debug, IR learn and touch calibration can claim an upload that never
  ran (R for Debug, T for the others).** With no build engine ready `runUpload`
  returns early, and callers check only for "error" or "cancelled"
  (`src/state/debug/debugRunStore.ts:107`, `irLearnStore.ts:85`,
  `touchCalibrationStore.ts:128`, which also misses "cancelled"). *Fix:*
  `runUpload` returns whether it flashed and all three require it. *Test:* helper
  not ready.
- [ ] **B29 · Radio stations that answer `ICY 200 OK` fail in the preview (R).**
  `backend/radio.py:267, 287` does not catch `BadStatusLine`. *Fix:* accept the
  ICY status line in the pinned connection, and answer 502 for other
  `HTTPException`s. *Test:* a local ICY server.
- [ ] **B30 · Unplugging during a serial SD transfer breaks the log stream (R at
  the helper).** `_serial_send` re-raises (`backend/firmware.py:1341`), so the
  retry advice never appears. *Fix:* yield an `[error]` line and return False.
  *Test:* a fake port that raises.
- [ ] **B31 · Export firmware gives Pico users a `.bin`, not the `.uf2` (R for the
  choice).** `_EXPORT_PREFERENCE` (`backend/firmware.py:1981`) ranks `.ino.bin`
  first. *Fix:* prefer UF2 for `rp2040:` boards and update
  [build helper](docs/development/patterns/build-helper.md). *Test:* both files
  present, Pico board.

### Medium: boards and parts

- [ ] **B32 · Analog parts cannot be added on 18 bundled boards (R).** Uno, Nano,
  Mega, Pico, Teensy 4, ESP8266 and others refuse a Potentiometer, LDR or
  joystick because the safe-pin pool holds no analog pin
  (`src/build/parts/partPinAssignment.ts:120`). *Fix:* add analog candidates to
  the board profiles and use them for `analogInput`, with the I2C pair last.
  *Test:* every board with an exposed analog pin places a Potentiometer.
- [ ] **B33 · A dimmed Power Switch lands on a pin without PWM (R for the pin).**
  Uno and Nano get pin 2, where `analogWrite` only switches on or off
  (`src/components/Hardware/hardwarePartCatalog.ts:310`). *Fix:* add a PWM
  capability to the pin tables, request it for dimmable channels, and report a
  dimmed channel elsewhere. *Test:* Uno gets 3, 5, 6, 9, 10 or 11.
- [ ] **B34 · I2C OLEDs are blocked on the Nano Every's own default pins (R).**
  `src/build/hardwareManifest.ts:525` uses `push`, not `pushI2c`, and misses the
  board-default exemption. *Fix:* use `pushI2c`. *Test:* every I2C part passes on
  every board's default pair.

### Medium: preview and patterns

- [ ] **B35 · Recordings and share clips of Code patterns come out frozen (R).**
  `captureSequence` (`src/components/Preview/recordCapture.ts`) does not wait for
  the Code worker. Pattern Browser and baked thumbnails evaluate once and come
  out blank (T). *Fix:* await `settleCodeSandboxes` after each evaluation and
  dispose the workers at the end; do not cache a thumbnail before the first
  frame. *Test:* captured frames differ.
- [ ] **B36 · Latches, counters and simulations reset after 30 s hidden or paused
  (R for Step Value).** The first pass back prunes state before it can be marked
  as used (`src/state/evaluator/memory.ts:288`). *Fix:* after a long gap, move
  every last-used stamp forward by the gap before pruning. *Test:* state survives
  a 60 s gap; a deleted node's state is still reclaimed.
- [ ] **B37 · Tempo Clock fires a burst of beats when BPM moves (R in the preview,
  T in firmware).** Total beats are elapsed time times the current BPM
  (`src/nodes/signal/evaluate.ts:257`, `src/codegen/signalControlCpp.ts:279`), so
  120 to 130 after ten minutes gave 104 beats. *Fix:* on a tempo change, bank the
  beats and restart the origin, on both sides. *Test:* a late tempo change in the
  parity test.
- [ ] **B38 · Gamma goes black after a dimmed or fading show (R for Pattern
  Slideshow, T for Music Player).** It indexes a 256-entry table with a fraction
  (`src/nodes/composite/evaluate.ts:529`). Preview only. *Fix:* round and clamp
  the index. *Test:* a fading show through Gamma stays finite.
- [ ] **B39 · Three hardware timers follow Master Speed (R for the first two, T for
  the meter).** LED output buttons do nothing at speed 0
  (`src/nodes/output/evaluate.ts:677`), and RTC Manual time
  (`src/nodes/input/evaluate.ts:598`) and Stereo VU ballistics
  (`src/nodes/output/evaluate.ts:158`) scale with it. The board uses `millis()`.
  *Fix:* use `elapsedT`, as
  [graph and nodes](docs/development/patterns/graph-and-nodes.md) requires.
  *Test:* each at speed 0 and 4.
- [ ] **B40 · CRGB variables in the Code preview draw black or change the wrong LED
  (R).** `c += CRGB(...)` gives black, and `CRGB c = leds[0]` is a reference, so
  dimming `c` dims the LED (`src/state/codeSandboxRuntime.ts:661, 685`). *Fix:*
  copy on declare and assign unless `CRGB&`; route operators through helpers or
  report them as unsupported. *Test:* `codeTranspile.test.ts`.
- [ ] **B41 · `int` variables keep fractions in the Code preview (R).**
  `int x = 7/2;` gives 3.5, so the usual row and column maths is wrong
  (`src/state/codeSandboxRuntime.ts:661`). *Fix:* truncate `int`, `long` and
  `int32_t` with `|0` and `uint32_t` with `>>>0`, and update the
  [Code node](docs/design/code-node.md) integer notes. *Test:* `i / WIDTH`.
- [ ] **B42 · Exporting a string over 64 LEDs records only the first 64 (R).**
  `src/components/Preview/RecordPopup.tsx:64` clamps the grid; the live preview
  already fixed this in `previewGrid.ts`. *Fix:* use `previewGridDimensions` and
  check the size limits for wide clips. *Test:* a 144-LED string.

### Low

- [ ] **B43 · Changing playback speed makes Image animations and SD Video jump (R
  for SD Video, T for Image and firmware).** Elapsed time is multiplied by the
  current rate (`src/nodes/shapes/evaluate.ts:559, 895`,
  `src/state/evaluator/sdVideo.ts:102`, `src/nodes/shapes/codegen.ts:118, 797`).
  *Fix:* accumulate playback time on both sides. *Test:* a late rate change.
- [ ] **B44 · Polar Gradient jumps when Radial Mix moves (R in the preview, T in
  firmware).** Accumulated turns are multiplied by the mix
  (`src/nodes/shared/integerPatterns.ts:1009, 1069`). *Fix:* integrate
  `spin*(1-mix)` and `scroll*mix` as phases on both sides. *Test:* a small mix
  change after an hour.
- [ ] **B45 · Interval fires a burst of catch-up pulses after a gap (R in the
  preview, T in firmware).** `src/nodes/signal/evaluate.ts:287`,
  `src/codegen/intervalCpp.ts:9`. *Fix:* when more than one interval behind, move
  to the latest due time and pulse once. Do it with B36, whose reset hides longer
  bursts. *Test:* a 26 s gap gives one pulse.
- [ ] **B46 · Common maths functions are missing from the Code preview (R).** `sq`,
  `expf`, `atan2f`, `hypotf`, `fmaxf`, `fminf`, `truncf` and `acosf` report "is
  not defined"; `roundf(-2.5)` and `CRGB(10.7f, ...)` round differently from C.
  *Fix:* complete `SHIM_NAMES`. *Test:* a table of names and values.
- [ ] **B47 · Spectra Mosaic has no lower clamp (R in the preview, T in
  firmware).** A negative band gives a negative channel, and the sketch converts
  a negative float to `uint8_t` (`src/nodes/audioReactive/evaluate.ts:715`,
  `codegen.ts:629`). *Fix:* clamp to 0 on both sides. *Test:* Bass at -5.
- [ ] **B48 · Control Deck controls still act during PANIC (R for Recall and
  Update, T for the rest).** Recall relights the LEDs and Update stores zeros.
  *Fix:* guard the store actions and disable the buttons. *Test:* each action
  during panic.
- [ ] **B49 · The Delete key does not do what Help says (R in the store).** Help
  and Delete Selected leave the physical part on the bench; the key removes it
  and leaves dead Control Deck pins (`src/state/graphStore.ts:872`). A test
  expects the key to remove a display, so **decide which behaviour is right
  first**. *Fix:* send the key through `deleteSelection`, or correct Help; clean
  up deck pins either way. *Test:* key and menu agree.
- [ ] **B50 · A share link pasted into an open app tab does nothing (T).** The hash
  is read only at startup. *Fix:* a `hashchange` listener running the same import
  and trust flow. *Test:* dispatch `hashchange`.
- [ ] **B51 · Ctrl+K opens the node picker over an open dialog (T).**
  `src/components/Canvas/NodeGraphCanvas.tsx:1002`. *Fix:* return early when
  `hasOpenEscapeLayer()`. *Test:* Ctrl+K with a dialog open.
- [ ] **B52 · One oversized UDP packet stops the Art-Net, sACN or DDP preview on
  Windows (R).** `backend/streaming.py:381, 547` read into small buffers and the
  error ends the thread. *Fix:* a 65535-byte buffer. *Test:* an oversized packet,
  then a valid one.
- [ ] **B53 · One pattern file holding Infinity or NaN fails the whole pattern list
  (R).** `list_patterns` (`backend/storage.py:678`). *Fix:* skip entries that fail
  `json.dumps(allow_nan=False)`, as `list_projects` does. *Test:* one good file,
  one bad.
- [ ] **B54 · The automatic LED data pin can take the board's I2C or SPI pin (R).**
  An OLED is then refused on four boards and an SD card on six
  (`src/build/pins/ledPinAssignment.ts:23`). *Fix:* try pins outside the default
  buses first. *Test:* strip, then OLED, on every board with a free alternative.
- [ ] **B55 · DFPlayer commands can stall for days after 49.7 days of uptime (T).**
  An absolute `millis()` deadline does not survive the wrap
  (`src/codegen/peripherals/dfPlayerCpp.ts:73`). *Fix:* store the last send time
  and compare by subtraction. *Test:* the emitted comparison.
- [ ] **B56 · The electrical plan leaves a few LEDs out of its feeds at some counts
  (R).** 333 WS2812B give feeds for 332, and 10,000 give 9,960
  (`src/build/power/electricalPlan.ts:308, 377`). The supply margin still held.
  *Fix:* derive the feed count from the rounded LED capacity per feed. *Test:*
  feed totals equal the LED count over a range.

### To confirm before scheduling

Leads traced in code with no proof that a person can reach them.

- [ ] **Open project saved elsewhere:** the Projects window takes a newer disk
  version of the open project into the list while the canvas keeps the old graph
  (`refreshFromDisk` in `src/state/projectStore.ts`), so the next save may
  overwrite the newer one.
- [ ] **Code node start-up:** the 100 ms timeout includes worker start-up
  (`src/state/codeSandboxRuntime.ts:1001`), so a slow computer may never draw.
- [ ] **macOS rename by letter case:** `_remove_project_files_for_id`
  (`backend/storage.py:405`) compares paths by case, so renaming "rig" to "Rig"
  may delete the file just written. Check this one first: it would lose work.
- [ ] **Linux drive list:** another user's unreadable `/media` folder may fail the
  whole list (`backend/sd_card.py`).
- [ ] **Long names on Linux and macOS:** `_sanitize_filename` limits characters, not
  bytes, so a long CJK or emoji name may never save.
- [ ] **Vendored libraries:** the HUB75, audio and ZeroI2S checks test only that
  files exist, so a later version pin may keep the old copy.
- [ ] **ESP32-S3 with an SD card and an ST7789:** automatic placement can put them
  on two SPI buses, which the upload gate then blocks.
