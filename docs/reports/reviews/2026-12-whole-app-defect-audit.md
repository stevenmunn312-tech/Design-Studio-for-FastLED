# Whole-app defect audit, December 2026

Audit commit: `4f50184cc`. Run on 2026-12-29. Design: [audit design](../../superpowers/specs/2026-12-29-whole-app-defect-audit-design.md). Run plan: [audit run plan](../../superpowers/plans/2026-12-29-whole-app-defect-audit.md).

This report lists defects a user could hit. It carries no style, structure, test-coverage or performance remarks, and it fixes nothing: every finding is open until someone triages it. Line numbers are those of the audit commit.

## Summary

| Severity | Confirmed | Plausible | Total |
|---|---|---|---|
| Critical | 2 | 0 | 2 |
| High | 22 | 2 | 24 |
| Medium | 77 | 0 | 77 |
| Low | 50 | 4 | 54 |
| **All** | **151** | **6** | **157** |

6 security findings held back under SECURITY.md.

- **Confirmed** means a unit test written by an independent verifier fails at the audit commit because of the defect. Each test is given with its finding.
- **Plausible** means the code does what the finding says, no refutation was found, and the user-visible effect needs a board, a compile or a real browser to show.

### What recurs

Three themes account for most of the High findings:

- **Second board treated as the first.** Several paths read the first Board's profile, pin, flash size, serial route or cached sketch when another board is active.
- **Show and player sketches missing what the normal sketch emits.** Parallel and resistive panels, seeded control values, switched parts such as relays, and sequence step values are handled by the normal generator and dropped by the show or player generator.
- **Deploy gates out of step with code generation.** Some graphs pass every gate and then fail to compile; some supported boards are refused.

## Method

1. **Find.** 39 read-only reviewers. 29 each read one area of the code whole (1,220 files, 345,808 lines, every in-scope file assigned to exactly one reviewer). 10 each followed one rule across areas: preview and firmware parity (two reviewers), user text into C++, trust, save and load, root graph and multi-board, validation against code generation, sinks and pruning, clocks and playback, the build and upload path. They raised 176 claims.
2. **Disprove.** 22 fresh verifiers, who were given each claim without the reviewer's reasoning and told to assume it wrong. They rejected 2, marked 2 plausible, and wrote a failing test for the other 172. All 172 tests were run again afterwards and all failed by assertion.
3. **Merge and read.** 11 duplicates were folded. The session lead read the cited code for every Critical and High finding and for an evenly spaced sample of 20 Medium and Low findings: 53 in all, 47 of them in this report. The cited code matched the claim in every case. Four were moved from confirmed to plausible because the test proves the code path and not the effect on hardware or in a browser, and two had their severity lowered. Findings the lead read carry a "Lead read" line.

### Covered

`src/` application code and its CSS, the Python helper in `backend/`, `desktop/`, `scripts/release/`, the launchers, the hosted-deploy files and the 55 bundled pattern graphs.

### Not covered

- Tests, dev-only tooling (`scripts/compile-fixtures`, `scripts/assets`, `scripts/bench`, `scripts/blender`, `scripts/docs`, `src/dev`, `src/test-utils`) and generated files.
- Part and board data files as data. Whether a library part's pinout matches its vendor is a separate source-check.
- Anything that needs hardware, a firmware compile or a real browser. No sketch was compiled and no board was flashed; compile failures are argued from the generated C++.

### Limits

- The 110 Medium and Low findings outside the sample were checked by one verifier each and not by the lead.
- A failing test shows that the code behaves as the test says. Whether the expected value in the test is the right behaviour was judged by the verifier, and by the lead only for the 53 read.
- Reviewers reported the files they read, and their transcripts show every in-scope file was opened or dumped. That shows the content reached a reviewer, not that every line was weighed.
- Zero findings in an area means none were found, not that none exist.

## Findings

### Critical (2)

| Id | Verdict | Location | Finding |
|---|---|---|---|
| [S23-01](#s23-01) | confirmed | `pwmLoadPlan.ts:124` | Plain PWM strip sizing recommends a fuse rated above the recommended wire's ampacity |
| [S10-01](#s10-01) | confirmed | `SdVideoNodeBody.tsx:50` | SD Video copies share one stored clip, so Remove or Replace on one destroys the other's video |

### High (24)

| Id | Verdict | Location | Finding |
|---|---|---|---|
| [S26-01](#s26-01) | confirmed | `firmware.py:595` | fbuild images between 100% and 101% of flash or RAM pass the capacity gate and are flashed |
| [S18-04](#s18-04) | confirmed | `customDisplayControlGraph.ts:115` | Custom screen controls in player and show sketches are never seeded from the property they drive |
| [S18-03](#s18-03) | confirmed | `customDisplayShowCpp.ts:47` | Custom screen on a parallel touch panel in a player or show sketch calls undefined _resPoint |
| [S18-01](#s18-01) | confirmed | `standaloneDisplayCpp.ts:80` | Fixed layouts on a parallel TFT are emitted as SPI in the SD player, show and standalone sketches |
| [S18-02](#s18-02) | confirmed | `standaloneDisplayCpp.ts:91` | Show and standalone sketches read a bare resistive sheet as an XPT2046 on invented pins |
| [S19-02](#s19-02) | confirmed | `entryReset.ts:89` | A Sequencer (CrossfadeCycle) inside a Restart-entry collected pattern emits a memset of a const pointer array and the sketch does not compile |
| [S16-02](#s16-02) | confirmed | `playerSketchGenerator.ts:1098` | Performance player without controls lets show brightness events override the Board brightness limit |
| [S16-01](#s16-01) | confirmed | `showGenerator.ts:1744` | Slideshow with one pattern per switched set and a wired Transition emits an undeclared transitionMs |
| [S03-01](#s03-01) | confirmed | `wireRouting.ts:444` | Wiring sheet draws a positioned LED string's data wire onto its GND pad and leaves DIN unconnected |
| [R06-01](#r06-01) | confirmed | `DataLanesSection.tsx:46` | Data lanes picker chooses pins from Board 1's profile and the whole root graph for an LED output on another board |
| [S06-05](#s06-05) | confirmed | `MatrixOutputSetupWizard.tsx:384` | Setup wizard flashes the wiring test despite graph errors that disable it on the Upload tab |
| [S22-01](#s22-01) | confirmed | `codegen.ts:366` | Invert with nothing on Frame previews black but the sketch lights every LED full white |
| [S20-04](#s20-04) | confirmed | `codegen.ts:287` | DFPlayer Play property is ignored by firmware |
| [R03-01](#r03-01) | confirmed | `formulaLang.ts:260` | A formula calling a FastLED shim with the wrong number of arguments passes validation and previews, then fails to compile |
| [R02-01](#r02-01) | confirmed | `evaluate.ts:1241` | Sequence step Speed, Energy and Brightness values change the preview but never reach the slideshow or SD player firmware |
| [S10-02](#s10-02) | confirmed | `codeSandbox.worker.ts:598` | Code node preview keeps global arrays sized for the old canvas after a resize |
| [S09-01](#s09-01) | confirmed | `graphConnections.ts:58` | Wiring a shared frame into an LED output on a second board silently overwrites its data pin with the first board's pin |
| [S14-01](#s14-01) | confirmed | `musicLibraryPersistence.ts:196` | Reopening a project can load another project's generated show for the same song (always possible with the bundled demo track) |
| [S06-01](#s06-01) | confirmed | `uploadStore.ts:1012` | Re-upload last firmware flashes another board's sketch in a multi-board project |
| [R10-01](#r10-01) | confirmed | `uploadStore.ts:1032` | Uploading a second board builds it with the first board's flash size and serial route |
| [R08-01](#r08-01) | confirmed | `displayGeneratorValidation.ts:96` | Show and player builds silently omit relay, buzzer, switch, driver, fan, DFPlayer, DMX fixture and Frame Stream nodes, and the deploy gate passes them |
| [S25-02](#s25-02) | confirmed | `partValidation.ts:1195` | Bluetooth Music Player passes the classic-ESP32 gate on Nano ESP32, LOLIN S2 Mini and LOLIN C3 Mini, so the build fails |
| [S26-03](#s26-03) | plausible | `streaming.py:160` | Starting a live stream pulses DTR/RTS and resets the board, leaving a native-USB ESP32-S3 in download mode |
| [S19-01](#s19-01) | plausible | `audioEngineCpp.ts:621` | PCM1802 line-in on ESP32-S3 captures 24-bit I2S data as 32-bit words, so levels and spectrum are garbage |

### Medium (77)

| Id | Verdict | Location | Finding |
|---|---|---|---|
| [R10-02](#r10-02) | confirmed | `firmware.py:1104` | An fbuild upload that succeeds after a port-busy retry is shown as failed |
| [S26-02](#s26-02) | confirmed | `firmware.py:2045` | Rechecking an unchanged over-capacity design on fbuild reports 'Compile failed' with no sizes instead of 'too large' |
| [R10-04](#r10-04) | confirmed | `toolchain.py:2882` | Cancel during a board support install or update is ignored and the install carries on |
| [S26-05](#s26-05) | confirmed | `launcher.py:620` | Closing the desktop window during a build asks twice, and answering No the second time leaves the app running with no window |
| [S28-01](#s28-01) | confirmed | `beatPhase.ts:49` | Beat Phase stays locked to a too-long beat interval for good, so Phase and Bar saw over only a fraction of their range |
| [S24-01](#s24-01) | confirmed | `boardLinks.ts:142` | Touch screen widget values sent over a board link are never held, so a restarted sender snaps the other board back to the widget's start value |
| [S24-02](#s24-02) | confirmed | `buildExports.ts:341` | The connection schedule and its CSV give a Joystick (and most other powered parts) no supply wire, only signals and ground |
| [S24-03](#s24-03) | confirmed | `controllerSettings.ts:131` | The power cap voltage ignores a 5 V Stereo VU Meter beside a 12 V LED output, so the cap is written at 12 V instead of the lowest LED rail |
| [S23-02](#s23-02) | confirmed | `batteryPlan.ts:213` | Battery runtime multiplies all rails' current by the first output's voltage |
| [S18-05](#s18-05) | confirmed | `customDisplayControlGraph.ts:141` | An unplaced wire-first control blocks player and show builds |
| [S18-06](#s18-06) | confirmed | `customDisplayLvglCpp.ts:526` | Slider or Dial with no Starts at and a minimum above 0 reports 0 on the board |
| [S18-07](#s18-07) | confirmed | `customDisplayLvglCpp.ts:1276` | Step Control whose maximum is off the step grid disagrees with the preview and shows a stale number |
| [R03-03](#r03-03) | confirmed | `displayTextCpp.ts:191` | Degree signs and other non-ASCII text from Text Value or Format Number show as '?' on a custom screen, while the preview shows them |
| [R08-02](#r08-02) | confirmed | `emitOrder.ts:188` | In a sketch with no LED output, parked unconnected nodes are compiled into loop(), so an unused half-written Code node breaks the build |
| [S16-03](#s16-03) | confirmed | `performanceGenerator.ts:717` | A track that ends in silence ramps the LEDs back up over the closing fade-to-black |
| [S17-01](#s17-01) | confirmed | `networkCpp.ts:330` | Static IP with an empty DNS field sets DNS 0.0.0.0 instead of using the gateway |
| [R09-01](#r09-01) | confirmed | `playerSketchGenerator.ts:2675` | Music Player firmware replays the previous song's transition after a track change |
| [R02-02](#r02-02) | confirmed | `playerSketchGenerator.ts:3160` | Music Player SD sketch bursts Player Particles on the decoder beat and ignores a wired Beat input |
| [S16-04](#s16-04) | confirmed | `showGenerator.ts:1983` | Slideshow frame nodes after the engine ignore Master Speed in firmware |
| [S19-03](#s19-03) | confirmed | `streamReceiverGenerator.ts:144` | Live Stream to a HUB75 panel applies the Board brightness twice |
| [S03-02](#s03-02) | confirmed | `signalPrintPages.ts:51` | Printed signal pages cut off the lower Button rows on builds with more than four LED outputs |
| [S02-05](#s02-05) | confirmed | `DdpInputBody.tsx:35` | DMX and DDP listeners stop when the node body unmounts, so live input dies outside the Graph view |
| [R06-02](#r06-02) | confirmed | `HardwarePartBody.tsx:206` | Converter source voltage field is hidden on a board that does not hold the battery pack or PD trigger |
| [S02-04](#s02-04) | confirmed | `HardwarePartBody.tsx:278` | Button bank name field strips spaces on every keystroke and cannot be cleared |
| [R09-02](#r09-02) | confirmed | `PerformanceGeneratorBody.tsx:161` | Performance Generator time and cursors freeze after seeking backward while playing |
| [S02-06](#s02-06) | confirmed | `WebRemoteBody.tsx:229` | Escape in a Web Remote text field commits the edit instead of abandoning it |
| [S01-04](#s01-04) | confirmed | `CanvasContextMenu.tsx:317` | Creating a Pattern Collection by dragging a pattern onto empty canvas wires a dead noodle instead of adding the pattern |
| [S01-03](#s01-03) | confirmed | `ShowLaneEditor.tsx:482` | Arrow-key nudge in the show lane editor does nothing with the default Beat snap |
| [S01-02](#s01-02) | confirmed | `StudioNode.tsx:443` | Ticking 'set default' on one LED output can save another LED output's settings |
| [S01-01](#s01-01) | confirmed | `StudioNode.tsx:854` | Typing a decimal into an expression-capable field drops the point, so 0.5 becomes 5 |
| [S05-03](#s05-03) | confirmed | `DisplayEditor.tsx:670` | Clicking a placed widget without moving it adds an undo step and erases Redo |
| [S05-04](#s05-04) | confirmed | `DisplayEditor.tsx:794` | Deleting a widget in a design shared by two panels removes the second panel's wires without the wired-widget confirmation |
| [S05-05](#s05-05) | confirmed | `displayRunPreview.ts:51` | Preview of a Step Control or slider rounds values to the step's decimals and sends a value the board never sends |
| [S08-04](#s08-04) | confirmed | `FirstProjectGuide.tsx:121` | First project guide counts blockers with one-board validators on a multi-board project |
| [R06-03](#r06-03) | confirmed | `GraphHealthDrawer.tsx:395` | I2C address repair refuses because a device on another board uses the offered address |
| [S04-02](#s04-02) | confirmed | `BoardPinPicker.tsx:136` | Choosing 'Controller pin' on a full board silently assigns GPIO 0 |
| [S04-01](#s04-01) | confirmed | `HardwarePane.tsx:933` | Stereo VU rails of unequal length are drawn wrongly on the bench, with dark or misplaced LEDs |
| [R05-01](#r05-01) | confirmed | `MenuBar.tsx:302` | Copy Share Link during PANIC puts PANIC's zeros (brightness 0, pinned values 0/false) into the shared project |
| [S08-02](#s08-02) | confirmed | `PerformanceDeckMidiBridge.tsx:13` | MIDI bindings stay dead after closing the Control Deck while it is listening |
| [S05-01](#s05-01) | confirmed | `LEDPreview.tsx:634` | Preview stops working around a standalone Stereo VU: the render loop never starts, or the LED canvas stays blank after switching back to a matrix |
| [R09-03](#r09-03) | confirmed | `LEDPreview.tsx:740` | Master Speed at 0 does not freeze the preview; simulations keep advancing |
| [S05-02](#s05-02) | confirmed | `recordCapture.ts:184` | GIF/WebM export with a pattern group open ignores Board brightness and the group's live audio binding |
| [S08-01](#s08-01) | confirmed | `Sidebar.tsx:906` | Quick recipe run inside a pattern group adds a second LED output and breaks the recipe wiring |
| [S06-03](#s06-03) | confirmed | `BoardPopup.tsx:286` | Port dropdown cannot select the only detected port when the board has none selected |
| [S06-02](#s06-02) | confirmed | `MatrixOutputDeployPopup.tsx:652` | SD show upload builds the player without PSRAM on boards whose PSRAM comes from the board profile |
| [R02-04](#r02-04) | confirmed | `codegen.ts:1001` | Color Trails border injection on a one-row or one-column output shows only about half the palette on the board |
| [R02-03](#r02-03) | confirmed | `evaluate.ts:1251` | Spectrum Visualizer and Waveform smoothing and peak timing follow the Master Speed or motion clock in preview but real time on the board |
| [R01-03](#r01-03) | confirmed | `codegen.ts:511` | Radial Gradient Field overflows 16-bit int on AVR for strings of 183 LEDs or more and renders a wrong field |
| [S22-03](#s22-03) | confirmed | `evaluate.ts:504` | Keypad Digit previews as 1 before any key is pressed, while the board reads 0 |
| [R01-01](#r01-01) | confirmed | `codegen.ts:174` | Gauge ring/arc and String Particles ring track draw different pixels on the board than the ring LED output samples, leaving ring LEDs dark that the preview lights |
| [R01-02](#r01-02) | confirmed | `evaluate.ts:221` | Preview clips the corners of a rotated Shape rectangle that the board draws in full |
| [R02-05](#r02-05) | confirmed | `evaluate.ts:1241` | Palette values set in the sequence editor have no effect in preview or firmware |
| [S20-05](#s20-05) | confirmed | `evaluate.ts:1653` | Music Player Volume property has no effect in preview or firmware |
| [S22-02](#s22-02) | confirmed | `evaluate.ts:235` | Tempo Clock driven by a steady Sync (or Tap) pulse stops pulsing Beat and never pulses Bar |
| [S21-02](#s21-02) | confirmed | `evaluate.ts:573` | A changing wired Count restarts the Flow Field, Starfield and Boids preview, while the board carries on |
| [S15-02](#s15-02) | confirmed | `debugSessionStore.ts:18` | Retargeting a Debug node keeps the previous part's readings and run, giving verdicts about a part never measured |
| [S15-01](#s15-01) | confirmed | `ledOutput.ts:63` | LED Debug test reuses old colour answers after the Color Order repair and offers to revert the correct order |
| [S09-05](#s09-05) | confirmed | `displayNodeSync.ts:155` | Loading a project whose touch panel uses a part this version does not have deletes the wires from its fixed-layout Touch controls |
| [S12-01](#s12-01) | confirmed | `designControlBundle.ts:132` | A second screen's transport or level control with the same role does nothing, and its Touch output is hidden so it cannot be wired |
| [S12-03](#s12-03) | confirmed | `displayEditor.ts:139` | Rotating a screen design moves a Container's children by a different amount from the Container, pushing them out of it |
| [S12-02](#s12-02) | confirmed | `templateControlPlan.ts:283` | Connect template controls draws two wires into one input when a design has two controls with the same role |
| [S12-04](#s12-04) | confirmed | `transportDisplay.ts:1208` | The Clock layout shows the time as "12:..." on 128-pixel-wide panels and "12:" on 80-wide ones |
| [R03-02](#r03-02) | confirmed | `sdVideo.ts:53` | Two SD Video clips whose names reduce to the same card path overwrite each other on the SD card |
| [S09-02](#s09-02) | confirmed | `graphConnections.ts:238` | A Button Bank on a second board gets its new button pin from the primary board's pin list |
| [S09-03](#s09-03) | confirmed | `graphStore.ts:662` | A property edited during PANIC is written live, then overwritten by Restore, when the hardware is in the root graph and a pattern group is open |
| [S09-04](#s09-04) | confirmed | `graphStore.ts:2028` | Disconnect All or re-routing a panel's Display wire leaves the Touch node with the wrong outputs |
| [S11-02](#s11-02) | confirmed | `patternRating.ts:873` | Library patterns with nested groups are rated and estimated with the nested content missing |
| [S11-04](#s11-04) | confirmed | `patternSequence.ts:184` | Dragging a sequence step silently discards its transition, speed, brightness, energy and palette |
| [S11-03](#s11-03) | confirmed | `patternSequence.ts:185` | Editing a sequence turns the loop-back transition into step 1 into a hard cut |
| [S13-02](#s13-02) | confirmed | `ddpStore.ts:107` | Deleting one of two DDP or DMX input nodes shuts the shared preview listener, leaving the remaining node dead |
| [S13-01](#s13-01) | confirmed | `touchButton.ts:94` | Bare touch electrode on a classic ESP32 never follows downward drift, so it can latch as touched |
| [R05-02](#r05-02) | confirmed | `projectStore.ts:1151` | Opening a project file that already sits in the Projects folder, but is not yet in the browser list, is refused as a save conflict and later duplicated |
| [S10-03](#s10-03) | confirmed | `uiStore.ts:752` | Switching to Hardware from Graph Health leaves the display editor open and hides the parts shelf |
| [S06-04](#s06-04) | confirmed | `uploadStore.ts:939` | Serial monitor keeps reading the old port after the port or board changes, shown under the new port's name |
| [S25-01](#s25-01) | confirmed | `validateGraph.ts:293` | HUB75 and Line In deploy gates block supported ESP32, S2 and S3 boards whose FQBN is not on an exact-string list |
| [R07-02](#r07-02) | confirmed | `validateGraph.ts:1061` | An audio Source switch the board cannot run blocks Upload, but Checks has no card for it |
| [R07-01](#r07-01) | confirmed | `validateGraph.ts:1295` | Checks reports a blocking 'LED output is missing' error for valid graphs whose only output is a Frame Stream or a Power Switch RGB strip |

### Low (54)

| Id | Verdict | Location | Finding |
|---|---|---|---|
| [S26-06](#s26-06) | confirmed | `firmware.py:981` | A failed library download on fbuild is reported as 'The sketch didn't compile' |
| [S26-07](#s26-07) | confirmed | `firmware.py:2087` | Capacity check says 'Compile failed' when fbuild could not install the board's tools and never compiled the sketch |
| [R06-05](#r06-05) | confirmed | `App.tsx:149` | Switching the board tab stops the microphone preview when that board has no mic support |
| [S27-02](#s27-02) | confirmed | `Kick Drum Wavefield.json:258` | Kick Drum Wavefield: drum hit strength never changes the splash size because every mapped impulse (1.4 to 4.2) is clamped to 1 |
| [S27-01](#s27-01) | confirmed | `Spectral Field Vortex.json:233` | Spectral Field Vortex: the second warp noise field is frozen because its speed -0.45 is clamped to 0 |
| [S27-03](#s27-03) | confirmed | `Ultraviolet Kaleido Pulse.json:342` | Ultraviolet Kaleido Pulse ships Beat Kaleidoscope speed 1.4 on a 0-1 slider, so the control cannot show or restore the shipped value |
| [S28-02](#s28-02) | confirmed | `audioEngine.ts:172` | Microphone analysis times worklet hops by when they are handled, so queued hops get about 1 ms each and barely move the levels |
| [S18-08](#s18-08) | confirmed | `customDisplayLvglCpp.ts:596` | Empty Text widget with a caption shows LVGL's default word 'Text' on the board |
| [S18-09](#s18-09) | confirmed | `customDisplayLvglCpp.ts:651` | Toggle with an empty Off label never shows its On label |
| [S17-02](#s17-02) | confirmed | `temperatureSensorCpp.ts:50` | DS18B20 data line held low reads as a connected probe at 0 C |
| [S19-04](#s19-04) | confirmed | `internetRadioCpp.ts:313` | Removing a phone-added radio station ahead of the playing one makes the board start a different station after reboot |
| [R01-05](#r01-05) | confirmed | `scalarControlCpp.ts:81` | Math multiply or add of two typed (unwired) whole numbers overflows int16 on AVR firmware |
| [R03-04](#r03-04) | confirmed | `showGenerator.ts:503` | In slideshow and collection-player sketches, user text starting with buf_ or field_ is renamed inside its string literal |
| [S03-04](#s03-04) | confirmed | `BuildDiagramWorkspace.tsx:799` | Focus selected centres the view away from the selected part |
| [S03-03](#s03-03) | confirmed | `signalPrintPages.ts:71` | Printed signal pages slice control modules in half across two pages |
| [S02-10](#s02-10) | confirmed | `HardwareInputBody.tsx:57` | Preview button, keypad and touch-pad controls ignore the keyboard |
| [S02-08](#s02-08) | confirmed | `ImageNodeBody.tsx:192` | Still WebP images are rejected in browsers without ImageDecoder |
| [S02-07](#s02-07) | confirmed | `RadioStationsBody.tsx:64` | Pressing Enter to add a radio station to a full list silently discards it and clears the fields |
| [S01-09](#s01-09) | confirmed | `GroupControls.tsx:33` | Ctrl+G does not group while Caps Lock is on |
| [S01-08](#s01-08) | confirmed | `SegmentNetworkEditor.tsx:107` | A slightly jittery click in the segment network editor moves the node instead of connecting it |
| [S01-05](#s01-05) | confirmed | `ShowLaneEditor.tsx:433` | After dragging a section, transition length or ramp handle, the next click on an event marker is ignored |
| [S01-06](#s01-06) | confirmed | `ShowLaneEditor.tsx:482` | Arrow keys in the show lane editor also move the node behind the dialog |
| [S05-06](#s05-06) | confirmed | `DisplayEditor.tsx:980` | Inspector 'Starts at' shows 0 while the control actually starts at its Minimum |
| [S05-08](#s05-08) | confirmed | `DisplayEditor.tsx:1460` | A half-typed out-of-range bound is committed to the next widget clicked |
| [S05-07](#s05-07) | confirmed | `DisplayEditor.tsx:1619` | Screen Name field keeps the undone name after Undo, and blurring it re-applies the rename |
| [S04-05](#s04-05) | confirmed | `HardwareLedSpill.tsx:63` | Bench LED spill halo ignores the Board master brightness |
| [S04-04](#s04-04) | confirmed | `hardwarePartActions.ts:513` | Right-click Remove on a board's built-in display does nothing |
| [S07-02](#s07-02) | confirmed | `HelpModal.tsx:815` | Hardware help states the preview receives Art-Net only, which is wrong for sACN and for DMX512 mode |
| [S07-01](#s07-01) | confirmed | `hardware.ts:135` | DMX Transceiver help says the preview listens for Art-Net in DMX512 mode, but no listener is ever opened |
| [S07-04](#s07-04) | confirmed | `input.ts:512` | Temperature Probe example turns cool water teal then violet although the help says it stays ocean-blue |
| [S08-06](#s08-06) | confirmed | `WorkspaceTabs.tsx:66` | Workspace tab flash never clears if the active tab changes within 1.8 seconds |
| [S08-07](#s08-07) | confirmed | `PatternCollectionPicker.tsx:424` | Pattern collection picker moves focus from the search box to the close button |
| [S05-09](#s05-09) | confirmed | `RecordPopup.tsx:212` | GIF exported at 30 fps plays about 11 percent fast (15 fps plays slow) |
| [R06-04](#r06-04) | confirmed | `BoardPinoutPopup.tsx:45` | Pinout button does nothing for a custom board that is not the primary board |
| [S06-07](#s06-07) | confirmed | `CodeViewPopup.tsx:69` | View Code's Download button exports the .ino while Export is blocked by graph errors |
| [S06-06](#s06-06) | confirmed | `MatrixOutputDeployPopup.tsx:1255` | Setup wizard and View Code can start an upload while a capacity check is running |
| [R02-06](#r02-06) | confirmed | `codegen.ts:107` | Push transition leaves a black column or row on the board where the preview shows a pixel |
| [S20-07](#s20-07) | confirmed | `codegen.ts:210` | Dolly transition shows incoming frame's centre pixel at T=0 in firmware |
| [R01-04](#r01-04) | confirmed | `evaluate.ts:249` | TempoClock preview never takes a tapped tempo when Tap and Sync rise in the same frame, while the board does |
| [S15-05](#s15-05) | confirmed | `controls.ts:272` | Debug says a potentiometer or sensor on an external ADC channel has no pin assigned |
| [S12-06](#s12-06) | confirmed | `touchCalibrationStore.ts:128` | Closing the touch calibration wizard during its upload still opens the serial port afterwards and leaves it held |
| [S12-05](#s12-05) | confirmed | `transportDisplay.ts:727` | Fixed Transport button labels are cut to two letters on 128-wide panels and one letter on 80-wide ones |
| [S09-07](#s09-07) | confirmed | `graphGroups.ts:265` | Pasting a Pattern Collection that gets new group ids loses its per-pattern section tags, weights, energy and entry settings |
| [S09-06](#s09-06) | confirmed | `graphStore.ts:1742` | Removing a board leaves dead key and MIDI bindings for its deck pins, so the key cannot be bound again |
| [S14-03](#s14-03) | confirmed | `outputRouting.ts:152` | Wiring and wire-time messages call an LED String, Ring or Corkscrew output "LED Matrix" |
| [S13-03](#s13-03) | confirmed | `webRemotePage.ts:206` | Web Remote page stops updating a slider after it is touched without changing value |
| [R05-03](#r05-03) | confirmed | `musicStore.ts:376` | A Music Library track saved as 'audio not available' on another browser stays failed back on the machine that has the audio and analysis |
| [S14-02](#s14-02) | confirmed | `performanceDeck.ts:388` | Control Deck accepts key bindings such as Shift+? that can never fire |
| [S06-08](#s06-08) | confirmed | `capacityStore.ts:167` | Capacity reading stays 'waiting until you trust this project' after trust is given or another project is opened |
| [S26-08](#s26-08) | confirmed | `start.sh:72` | A first launch without python3-venv leaves a broken venv that start.sh never repairs, so uploading stays disabled |
| [S26-04](#s26-04) | plausible | `firmware.py:1896` | Set RTC resets the board as it opens the port, so the time command is sent into a rebooting board and fails |
| [S02-09](#s02-09) | plausible | `MusicLibraryNodeBody.tsx:86` | Music Library will not re-add a song picked again with Browse after it was removed |
| [S01-07](#s01-07) | plausible | `StudioNode.tsx:985` | Custom Size popup is confined to the node instead of covering the screen |
| [S08-05](#s08-05) | plausible | `tokens.css:847` | Reduced motion turns infinite animations into 1 ms flicker |

## Detail

### S23-01

**Plain PWM strip sizing recommends a fuse rated above the recommended wire's ampacity**

- Severity: critical
- Verdict: confirmed
- Location: `src/build/power/pwmLoadPlan.ts:124-128`

**Trigger.** A Power Switch or PWM Driver strip 'pwm-strip-24v-rgbw-5050-60' (19.2 W/m, 24 V) set to 16 m; or the 12 V RGBW 5050 strip (19.2 W/m) set to 15 m.

**Expected.** The fuse protects the recommended feed wire: the wire's ampacity is at least the fuse rating, so for a 20 A fuse the wire is heavier than 18 AWG, and for a 40 A fuse heavier than 12 AWG.

**Actual.** 24 V case: draw 12.8 A, the sentence says a 20 A fuse with AWG 18 wire (table ampacity 14 A). 12 V case: draw 24 A, a 40 A fuse with AWG 12 wire (30 A).

**Why.** fuseMa is standardFuseRatingFor(drawMa), the next standard rating at or above draw/0.75. recommendConductor is given designCurrentMa: drawMa, so the wire is sized only for the load and its 5 % drop. electricalPlan.ts sizes LED injection and trunk conductors for the fuse rating, so this path alone lets a fault current between the wire ampacity and the fuse rating flow indefinitely. The maxRunM check on these strips is only a warning, so nothing blocks the configuration.

**Verifier.** pwmLoadPlan.ts:124-128 picks the fuse with standardFuseRatingFor(drawMa) but sizes the wire to drawMa, not to the fuse, so the sentence recommends a 20 A fuse on AWG 18 (14 A) and a 40 A fuse on AWG 12 (30 A). electricalRules.ts:179-184 states the wire must carry the fuse rating. Both strips are downloadable library parts and lengths up to 50 m are allowed (pwmLedLoad.ts:33).

**Lead read:** holds. pwmLoadPlan.ts:124-128 sizes the wire to drawMa while electricalRules.ts:179-184 says the conductor must carry the fuse rating; batteryPlan.ts:181-183 does it correctly.

<details><summary>Failing test</summary>

~~~~tsx
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { pwmStripLoad } from '../../../src/state/peripherals/pwmLedLoad'
import { pwmLoadSizing } from '../../../src/build/power/pwmLoadPlan'
import { WIRE_RULES } from '../../../src/build/power/electricalRules'
import { registerParts, resetRegisteredPartsForTests } from '../../../src/build/parts/partCatalogue'
import { PART_MANIFEST_VERSION } from '../../../src/build/parts/manifest/vocabulary'
import library24 from '../../../src/build/parts/library/pwm-strip-24v-rgbw-5050-60.json'
import library12 from '../../../src/build/parts/library/pwm-strip-12v-rgbw-5050-60.json'

// The downloadable library strips: their real electrical blocks in a minimal manifest.
const manifest = (partId: string, overlay: { pwmLedLoad: unknown }) => ({
  manifestVersion: PART_MANIFEST_VERSION, revision: 1, partId, label: partId, partTypes: ['PowerSwitchOutput'],
  categories: [], verification: 'reviewed', sources: [{ facts: ['dimensionsMm'], ref: 'https://example.test/datasheet' }],
  dimensionsMm: { width: 100, height: 10 }, supplyRail: 'none', pwmLedLoad: overlay.pwmLedLoad,
})

describe('S23-01: plain PWM strip fuse against its feed wire', () => {
  beforeAll(() => {
    const results = registerParts([
      manifest('pwm-strip-24v-rgbw-5050-60', library24),
      manifest('pwm-strip-12v-rgbw-5050-60', library12),
    ], 'downloaded')
    expect(results.map((r) => r.status)).toEqual(['added', 'added'])
  })
  afterAll(() => resetRegisteredPartsForTests())

  it.each([
    ['pwm-strip-24v-rgbw-5050-60', 16],
    ['pwm-strip-12v-rgbw-5050-60', 15],
  ])('%s at %i m: the wire carries the fuse rating', (partId, lengthM) => {
    const load = pwmStripLoad({ partId, lengthM })!
    expect(load).not.toBeNull()
    const sentence = pwmLoadSizing('X', [load])
    const fuseA = Number(/a (\d+(?:\.\d+)?) A fuse/.exec(sentence)![1])
    const awg = Number(/AWG (\d+) wire/.exec(sentence)![1])
    const ampacityA = WIRE_RULES.find((rule) => rule.awg === awg)!.continuousAmpacityMa / 1000
    expect(ampacityA, sentence).toBeGreaterThanOrEqual(fuseA)
  })
})
~~~~

</details>

### S10-01

**SD Video copies share one stored clip, so Remove or Replace on one destroys the other's video**

- Severity: critical
- Verdict: confirmed
- Location: `src/components/Canvas/bodies/SdVideoNodeBody.tsx:50-66`
- Also reported as: S02-02, S02-03

**Trigger.** Import a video into an SD Video node, duplicate or copy-paste the node, then press Remove (or import a different file) on the copy. A second route on a single node: press Remove, then undo.

**Expected.** Each node keeps its own video. Removing or replacing on the copy leaves the original intact, and undoing a Remove brings the video back.

**Actual.** Duplicate and paste copy the `clip` property verbatim, including its id. Remove calls deleteSdVideo(clip.id), which deletes the bytes the original still references. Replace saves new bytes under the same id, while the original keeps its old width, height, fps and frame count. After Remove then undo, the property returns but its bytes are gone.

**Why.** Line 50 reuses the existing id (`clip?.id ?? crypto.randomUUID()`) and line 65 deletes by that id without checking other references. graphStore's duplicate and paste paths use duplicateNodeDocument, which handles only display documents and never rewrites clip ids. The file is outside the assigned list, but the stored data is owned by the assigned sdVideoStore.ts.

**Verifier.** duplicateNode copies the clip record with its id (displayNodeSync.ts:349), and remove() calls deleteSdVideo(clip.id) with no check for other users of that id (SdVideoNodeBody.tsx:65). The test shows Remove on a duplicate deleting the original's bytes; the same unconditional delete means undo restores a record with no bytes.

**Lead read:** holds. SdVideoNodeBody.tsx:50 reuses clip.id and :65 deletes by id with no reference check.

<details><summary>Failing test</summary>

~~~~tsx
// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import SdVideoNodeBody from '../../../src/components/Canvas/bodies/SdVideoNodeBody'
import { useGraphStore } from '../../../src/state/graphStore'

const stored = new Map<string, Uint8Array>()
vi.mock('../../../src/state/sdVideoStore', () => ({
  getSdVideoBytes: (id: string) => stored.get(id) ?? null,
  loadSdVideo: async (id: string) => stored.get(id) ?? null,
  onSdVideoChange: () => () => {},
  saveSdVideo: async (id: string, bytes: Uint8Array) => { stored.set(id, bytes) },
  deleteSdVideo: async (id: string) => { stored.delete(id) },
}))

describe('duplicated SD Video node', () => {
  afterEach(cleanup)

  it('Remove on the copy leaves the original its clip bytes', () => {
    stored.set('clip-a', new Uint8Array([1]))
    useGraphStore.setState({ nodes: [{
      id: 'v', type: 'studioNode', position: { x: 0, y: 0 },
      data: { nodeType: 'SDVideo', label: 'SD Video', category: 'input', inputs: [], outputs: [], properties: {
        clip: { id: 'clip-a', name: 'a.mp4', w: 4, h: 4, fps: 30, frames: 1 },
      } },
    }] as never, edges: [], activeGraphId: 'root' } as never)
    useGraphStore.getState().duplicateNode('v')
    const copy = useGraphStore.getState().nodes.find((n) => n.id !== 'v')!
    render(<SdVideoNodeBody nodeId={copy.id} />)
    fireEvent.click(screen.getByRole('button', { name: 'Remove the clip' }))
    const original = useGraphStore.getState().nodes.find((n) => n.id === 'v')!.data.properties.clip as { id: string }
    expect(stored.has(original.id)).toBe(true)
  })
})
~~~~

</details>

### S26-01

**fbuild images between 100% and 101% of flash or RAM pass the capacity gate and are flashed**

- Severity: high
- Verdict: confirmed
- Location: `backend/firmware.py:595-598`

**Trigger.** fbuild engine, a board where fbuild links oversize images (for example Arduino Uno), and a sketch for which fbuild prints 'Flash: 31.66KB / 31.50KB (100.5%)' or a RAM figure such as 100.6%. Press Upload.

**Expected.** Anything over 100% is refused as too big, as _over_capacity intends.

**Actual.** int(float('100.5')) gives 100, and _over_capacity only refuses values greater than 100. The build is reported successful with a 'little headroom' warning and the oversize image is deployed.

**Why.** _fbuild_size_report truncates the printed percentage to an integer. _over_capacity (line 748) tests report[kind] > 100. The code's own docstring says fbuild exits 0 for oversize AVR images, so this gate is the only check. The cached-size path (line 711, round()) lets 100.0 to 100.5 through in the same way.

**Verifier.** firmware.py:598 truncates with int(float()), so 100.5% becomes 100 and _over_capacity (firmware.py:730-741) refuses only values over 100. The test shows the image reported as 100% and `fbuild deploy` launched; no later gate catches it. The window is narrow (under 1% over capacity).

**Lead read:** holds. firmware.py:596-597 truncates the percentage with int(float()). Window is under 1% over capacity.

<details><summary>Failing test</summary>

~~~~python
import sys
from pathlib import Path

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parents[3] / "backend"))

import firmware  # noqa: E402
import toolchain  # noqa: E402


def _stub_fbuild(monkeypatch):
    monkeypatch.setattr(toolchain, "_FBUILD_BIN", "fbuild")
    monkeypatch.setattr(toolchain, "_ARDUINO_CLI", None)
    monkeypatch.setattr(toolchain, "_active_engine", lambda: "fbuild")
    monkeypatch.setattr(toolchain, "_build_space_shortfall", lambda: None)
    monkeypatch.setattr(toolchain, "_write_fbuild_main", lambda *a, **k: None)
    monkeypatch.setattr(toolchain, "_stop_fbuild_daemon", lambda: None)

    def project():
        yield from ()

    monkeypatch.setattr(toolchain, "_ensure_fbuild_project", project)


def test_image_over_100_percent_is_not_flashed(monkeypatch):
    _stub_fbuild(monkeypatch)
    launched = []

    def run_phase(label, args, sink=None, cwd=None, tool_env=None):
        launched.append(args[1])
        line = "Flash: 31.66KB / 31.50KB (100.5%)\n"
        if sink is not None:
            sink.append(line)
        yield line
        return 0

    monkeypatch.setattr(toolchain, "_run_phase", run_phase)
    lines, (rc, phase) = firmware._drain_compile(firmware._compile_upload_fbuild(
        "Sketch", "void setup(){}", "arduino:avr:uno", "COM9"))
    assert "deploy" not in launched, "".join(lines)
    assert rc != 0
~~~~

</details>

### S18-04

**Custom screen controls in player and show sketches are never seeded from the property they drive**

- Severity: high
- Verdict: confirmed
- Location: `src/codegen/displays/customDisplayControlGraph.ts:115-119`

**Trigger.** In a player or show project, wire a touch Slider to the LED output's Brightness (wire-first, so the widget has no Starts at), then upload.

**Expected.** The control starts at the property's value, as the preview does (connectTouchControl) and the normal sketch does through initialValues (nodes/output/codegen.ts:596-616).

**Actual.** The template emit has no initialValues. The widget's floatValue is 0, so brightness is 0 and the LEDs stay dark until the slider is touched. Toggles likewise start off and can switch their property off.

**Why.** initialValues is assigned only in nodes/output/codegen.ts; neither this plan nor templateControlRouting sets it. adoptedControlProperties gives the widget no initial property. templateControlRouting drives the output's brightness from the widget value through scalarOutputs.

**Verifier.** initialValues is built only in nodes/output/codegen.ts:596-616; customDisplayControlGraph.ts:115-119 builds the template emit without it, and templateControlRouting adds none. customDisplayLvglCpp.ts:526-531 then emits no floatValue for a wire-first Slider with no Starts at, so the show publishes 0 brightness while the normal sketch for the same wiring seeds it.

**Lead read:** holds. customDisplayControlGraph.ts:115-119 builds the emit with no initialValues.

<details><summary>Failing test</summary>

~~~~tsx
import { describe, expect, it } from 'vitest'
import type { StudioEdge, StudioNode } from '../../../src/state/graphStore'
import { NODE_LIBRARY, libraryDefaults } from '../../../src/state/nodeLibrary'
import { createDisplayDocument, placeDisplayWidget } from '../../../src/state/displays/displayEditor'
import { generateShowSketch } from '../../../src/codegen/showGenerator'
import { touchControlPlan, touchControlWidget } from '../../../src/state/player/wireFirstControls'
import { generateCpp } from '../../../src/codegen/cppGenerator'

function node(id: string, nodeType: string, properties: Record<string, unknown> = {}): StudioNode {
  const definition = NODE_LIBRARY.find((entry) => entry.type === nodeType)!
  return { id, type: 'studioNode', position: { x: 0, y: 0 }, data: {
    label: nodeType, nodeType, category: definition?.category ?? 'output',
    properties: { ...libraryDefaults(nodeType), ...properties },
    inputs: definition?.inputs ?? [], outputs: definition?.outputs ?? [],
  } } as StudioNode
}
const edge = (source: string, sourceHandle: string, target: string, targetHandle: string): StudioEdge =>
  ({ id: `${source}-${sourceHandle}-${target}-${targetHandle}`, source, sourceHandle, target, targetHandle }) as StudioEdge

const root = [node('collection', 'PatternCollection', { patternIds: ['pattern'] }), node('show', 'PatternSlideshow'),
  node('out', 'MatrixOutput', { width: 8, height: 8, dataPin: 27 })]
const routing = [edge('collection', 'patternset', 'show', 'patternset'), edge('show', 'frame', 'out', 'frame')]
const groups = { pattern: { nodes: [node('fill', 'SolidColor'), node('end', 'GroupOutput')], edges: [edge('fill', 'frame', 'end', 'frame')] } }
const glass = [node('tft', 'TransportDisplay', {
  partId: 'st7789v-xpt2046-touch-240x320', tftRotation: '0', tftLayout: 'Custom design', displayId: 'screen',
}), node('tft-touch', 'TouchInput', { panelId: 'tft' })]

describe('S18-04', () => {
  it('a wire-first brightness slider starts at the property in a show sketch', () => {
    const out = root[2].data.properties as Record<string, unknown>
    const plan = touchControlPlan('MatrixOutput', 'brightness', out)
    if (!plan.ok) throw new Error(plan.refusal.message)
    let doc = createDisplayDocument('screen', 240, 320)
    doc = { ...doc, widgets: [touchControlWidget('slider', plan.spec)] }
    doc = placeDisplayWidget(doc, 'slider')
    const wire = edge('tft-touch', 'widget:slider:out', 'out', 'brightness')
    const documents = { screen: doc }
    const normal = generateCpp([node('fill', 'SolidColor'), root[2], ...glass],
      [edge('fill', 'frame', 'out', 'frame'), wire], {}, { displayDocuments: documents } as never)
    expect(normal).toMatch(/_cd_screen\[0\]\.floatValue = /)
    const show = generateShowSketch([...root, ...glass], [...routing, wire], groups, { displayDocuments: documents })
    expect(show).toContain('n_tft_touch_widget_slider_out')
    expect(show).toMatch(/_cd_screen\[0\]\.floatValue = /)
  })
})
~~~~

</details>

### S18-03

**Custom screen on a parallel touch panel in a player or show sketch calls undefined _resPoint**

- Severity: high
- Verdict: confirmed
- Location: `src/codegen/displays/customDisplayShowCpp.ts:47-47`

**Trigger.** An SD player or show build with a screen design mounted on an XC4630 (parallel, resistive touch) panel.

**Expected.** RESISTIVE_TOUCH_CPP_HELPERS is emitted after TFT_TOUCH_CPP_HELPERS whenever a design panel has panel.resistive.

**Actual.** Only TFT_TOUCH_CPP_HELPERS is pushed. The LVGL input callback calls _resPoint, which is never declared, and the sketch fails to compile.

**Why.** customDisplayPanelFromProps sets resistive for parallel panels (customDisplayPanelCpp.ts:135-141) and the indev code emits _resPoint( (line 309). The player generator appends the resistive helpers only for fixed-layout touch emits (playerSketchGenerator.ts:1595), and showGenerator never names them. Only cppGenerator.ts:1378-1380 also checks custom panels.

**Verifier.** customDisplayShowCpp.ts:47 pushes only TFT_TOUCH_CPP_HELPERS, and the player adds RESISTIVE_TOUCH_CPP_HELPERS only for fixed-layout touch emits (playerSketchGenerator.ts:1595), which exclude designed panels (playerDisplays.ts:465). The generated player sketch for a designed XC4630 calls _resPoint with no definition; the normal generator covers this case (cppGenerator.ts:1378-1380).

**Lead read:** holds. customDisplayShowCpp.ts:47 pushes only TFT_TOUCH_CPP_HELPERS; RESISTIVE_TOUCH_CPP_HELPERS is added only at cppGenerator.ts:1380 and playerSketchGenerator.ts:1595.

<details><summary>Failing test</summary>

~~~~tsx
import { describe, expect, it } from 'vitest'
import type { StudioEdge, StudioNode } from '../../../src/state/graphStore'
import { NODE_LIBRARY, libraryDefaults } from '../../../src/state/nodeLibrary'
import { createDisplayDocument, addDisplayWidget } from '../../../src/state/displays/displayEditor'
import { buildShowPlayer } from '../../../src/utils/showUpload'

function node(id: string, nodeType: string, properties: Record<string, unknown> = {}): StudioNode {
  const definition = NODE_LIBRARY.find((entry) => entry.type === nodeType)!
  return { id, type: 'studioNode', position: { x: 0, y: 0 }, data: {
    label: nodeType, nodeType, category: definition?.category ?? 'output',
    properties: { ...libraryDefaults(nodeType), ...properties },
    inputs: definition?.inputs ?? [], outputs: definition?.outputs ?? [],
  } } as StudioNode
}
const edge = (source: string, sourceHandle: string, target: string, targetHandle: string): StudioEdge =>
  ({ id: `${source}-${sourceHandle}-${target}-${targetHandle}`, source, sourceHandle, target, targetHandle }) as StudioEdge

const PINS = {
  partId: 'ili9341-xc4630-parallel-touch-320x240', tftRotation: '0', csPin: 2, dcPin: 4, d0Pin: 5, d1Pin: 6, resetPin: 7, wrPin: 8, rdPin: 9,
  d2Pin: 14, d3Pin: 15, d4Pin: 21, d5Pin: 38, d6Pin: 39, d7Pin: 40,
}
const sdNodes = [
  node('board', 'Board', { profileId: 'generic-esp32-s3-n16r8-44pin-dual-usbc' }),
  node('out', 'MatrixOutput', { form: 'strip', ledCount: 32, dataPin: 1 }),
  node('sd', 'SDCard', { sdCsPin: 10, sdMosiPin: 11, sdSckPin: 12, sdMisoPin: 13 }),
  node('amp', 'Amplifier', { i2sDout: 16, i2sBclk: 17, i2sLrc: 18 }),
  node('audio', 'Audio', { sourceId: 'kind:decoder' }),
  node('collection', 'PatternCollection', { patternIds: [] }),
  node('player', 'PatternMaster'),
]
const sdEdges = [
  edge('audio', 'audio', 'player', 'audio'), edge('collection', 'patternset', 'player', 'patternset'),
  edge('player', 'frame', 'out', 'frame'),
]

describe('S18-03', () => {
  it('a designed parallel touch panel in a player sketch defines _resPoint', () => {
    const doc = addDisplayWidget(createDisplayDocument('screen', 320, 240), 'Button')
    const portrait = addDisplayWidget(createDisplayDocument('screen', 240, 320), 'Button')
    let sketch = ''
    let failure: unknown
    for (const document of [portrait, doc]) {
      try {
        sketch = buildShowPlayer([...sdNodes,
          node('panel', 'TransportDisplay', { ...PINS, tftLayout: 'Custom design', displayId: 'screen' }),
          node('panel-touch', 'TouchInput', { panelId: 'panel' })],
          sdEdges, {}, { displayDocuments: { screen: document } } as never)
        break
      } catch (error) { failure = error }
    }
    if (!sketch) throw failure
    expect(sketch).toMatch(/_resPoint\(\d/)
    expect(sketch).toContain('_resPoint(uint8_t xp')
  })
})
~~~~

</details>

### S18-01

**Fixed layouts on a parallel TFT are emitted as SPI in the SD player, show and standalone sketches**

- Severity: high
- Verdict: confirmed
- Location: `src/codegen/displays/standaloneDisplayCpp.ts:80-90`

**Trigger.** A TransportDisplay with the XC4630 8-bit parallel panel showing a fixed layout, built as an SD player sketch, a show sketch, a wiring test or a stream receiver.

**Expected.** The TftDisplayEmit carries parallel: { dataPins, wrPin, rdPin }, as the normal sketch does (nodes/output/codegen.ts:816-824), so the panel is driven on its 8-bit bus.

**Actual.** No parallel field is set. The panel is initialised and drawn over SPI on the sckPin/mosiPin defaults (18/23), so it stays blank and unclaimed pins are driven.

**Why.** PlayerTransportDisplay has no parallel field (playerDisplays.ts:508-519 builds it without data, WR or RD pins). The three template emit maps therefore cannot pass it: standaloneDisplayCpp.ts:80-90, showGenerator.ts:1008 onward, playerSketchGenerator.ts:1513 onward. tftDisplayCpp treats a missing parallel as SPI. No validation refuses a parallel panel in these builds.

**Verifier.** The TftDisplayEmit objects in standaloneDisplayCpp.ts:80-90, showGenerator.ts:1008-1050 and playerSketchGenerator.ts:1513-1550 never set parallel, unlike nodes/output/codegen.ts:816-824. The wiring, receiver and player sketches call _tftBegin with SCK 18 and MOSI 23 and no data pin array; the show path was confirmed by reading only, and no validation refuses a parallel panel there.

**Lead read:** holds. standaloneDisplayCpp.ts:80-90 sets no parallel field.

<details><summary>Failing test</summary>

~~~~tsx
import { describe, expect, it } from 'vitest'
import type { StudioEdge, StudioNode } from '../../../src/state/graphStore'
import { NODE_LIBRARY, libraryDefaults } from '../../../src/state/nodeLibrary'
import { generateWiringDiagnosticSketch } from '../../../src/codegen/sketches/wiringDiagnosticGenerator'
import { generateStreamReceiverSketch } from '../../../src/codegen/sketches/streamReceiverGenerator'
import { buildShowPlayer } from '../../../src/utils/showUpload'

function node(id: string, nodeType: string, properties: Record<string, unknown> = {}): StudioNode {
  const definition = NODE_LIBRARY.find((entry) => entry.type === nodeType)!
  return { id, type: 'studioNode', position: { x: 0, y: 0 }, data: {
    label: nodeType, nodeType, category: definition?.category ?? 'output',
    properties: { ...libraryDefaults(nodeType), ...properties },
    inputs: definition?.inputs ?? [], outputs: definition?.outputs ?? [],
  } } as StudioNode
}
const edge = (source: string, sourceHandle: string, target: string, targetHandle: string): StudioEdge =>
  ({ id: `${source}-${sourceHandle}-${target}-${targetHandle}`, source, sourceHandle, target, targetHandle }) as StudioEdge

const PINS = {
  partId: 'ili9341-xc4630-parallel-touch-320x240', tftRotation: '0', csPin: 2, dcPin: 4, d0Pin: 5, d1Pin: 6, resetPin: 7, wrPin: 8, rdPin: 9,
  d2Pin: 14, d3Pin: 15, d4Pin: 21, d5Pin: 38, d6Pin: 39, d7Pin: 40,
}
const sdNodes = [
  node('board', 'Board', { profileId: 'generic-esp32-s3-n16r8-44pin-dual-usbc' }),
  node('out', 'MatrixOutput', { form: 'strip', ledCount: 32, dataPin: 1 }),
  node('sd', 'SDCard', { sdCsPin: 10, sdMosiPin: 11, sdSckPin: 12, sdMisoPin: 13 }),
  node('amp', 'Amplifier', { i2sDout: 16, i2sBclk: 17, i2sLrc: 18 }),
  node('audio', 'Audio', { sourceId: 'kind:decoder' }),
  node('collection', 'PatternCollection', { patternIds: [] }),
  node('player', 'PatternMaster'),
]
const sdEdges = [
  edge('audio', 'audio', 'player', 'audio'), edge('collection', 'patternset', 'player', 'patternset'),
  edge('player', 'frame', 'out', 'frame'),
]

function sketches() {
  const panel = node('panel', 'TransportDisplay', { ...PINS, tftLayout: 'Diagnostics' })
  const nodes = [node('board', 'Board', { profileId: 'generic-esp32-s3-n16r8-44pin-dual-usbc' }),
    node('out', 'MatrixOutput', { form: 'strip', ledCount: 32, dataPin: 1 }), panel]
  return {
    wiring: generateWiringDiagnosticSketch(nodes)!,
    receiver: generateStreamReceiverSketch(nodes)!,
    player: buildShowPlayer([...sdNodes, panel], sdEdges, {}, {} as never),
  }
}

describe('S18-01', () => {
  const all = sketches()
  it.each(['wiring', 'receiver', 'player'] as const)('%s drives the parallel panel on its 8-bit bus', (name) => {
    const begin = all[name].split('\n').filter((l) => /^\s+_tftBegin\(/.test(l))
    expect(begin.length).toBeGreaterThan(0)
    expect(begin.join('\n')).toContain('_tftData_panel')
  })
})
~~~~

</details>

### S18-02

**Show and standalone sketches read a bare resistive sheet as an XPT2046 on invented pins**

- Severity: high
- Verdict: confirmed
- Location: `src/codegen/displays/standaloneDisplayCpp.ts:91-96`

**Trigger.** A parallel resistive panel (XC4630) with a fixed Diagnostics layout in a wiring-test or stream-receiver sketch, or with touch in a show sketch (Diagnostics or a Touch node whose controls the show uses).

**Expected.** The TftTouchEmit carries resistive: display.resistive and RESISTIVE_TOUCH_CPP_HELPERS is emitted, as the player and normal generators do.

**Actual.** resistive is dropped, so the sketch sets up and polls an XPT2046 on default touch pins, which on a parallel shield are panel lines. Touch reads nothing and pins the graph never claimed are driven.

**Why.** playerDisplaysFromGraph sets resistive for parallel panels (playerDisplays.ts:536-545), but the standalone map and showGenerator.ts:1052-1062 omit it, and neither appends the resistive helpers. playerSketchGenerator.ts:807-811 documents this exact failure and fixes it only for the player.

**Verifier.** standaloneDisplayCpp.ts:91-96 and showGenerator.ts:1052-1062 build TftTouchEmit without display.resistive, which playerDisplays.ts:536-545 does supply and playerSketchGenerator.ts:811 forwards. The wiring and receiver sketches for an XC4630 call _xptPoint with pin numbers and no _resPoint; the show path was confirmed by reading.

**Lead read:** holds. standaloneDisplayCpp.ts:91-96 drops resistive.

<details><summary>Failing test</summary>

~~~~tsx
import { describe, expect, it } from 'vitest'
import type { StudioNode } from '../../../src/state/graphStore'
import { NODE_LIBRARY, libraryDefaults } from '../../../src/state/nodeLibrary'
import { generateWiringDiagnosticSketch } from '../../../src/codegen/sketches/wiringDiagnosticGenerator'
import { generateStreamReceiverSketch } from '../../../src/codegen/sketches/streamReceiverGenerator'

function node(id: string, nodeType: string, properties: Record<string, unknown> = {}): StudioNode {
  const definition = NODE_LIBRARY.find((entry) => entry.type === nodeType)!
  return { id, type: 'studioNode', position: { x: 0, y: 0 }, data: {
    label: nodeType, nodeType, category: definition?.category ?? 'output',
    properties: { ...libraryDefaults(nodeType), ...properties },
    inputs: definition?.inputs ?? [], outputs: definition?.outputs ?? [],
  } } as StudioNode
}

const PINS = {
  partId: 'ili9341-xc4630-parallel-touch-320x240', tftRotation: '0', csPin: 2, dcPin: 4, d0Pin: 5, d1Pin: 6, resetPin: 7, wrPin: 8, rdPin: 9,
  d2Pin: 14, d3Pin: 15, d4Pin: 21, d5Pin: 38, d6Pin: 39, d7Pin: 40,
}

describe('S18-02', () => {
  const nodes = [node('board', 'Board', { profileId: 'generic-esp32-s3-n16r8-44pin-dual-usbc' }),
    node('out', 'MatrixOutput', { form: 'strip', ledCount: 32, dataPin: 1 }),
    node('panel', 'TransportDisplay', { ...PINS, tftLayout: 'Diagnostics' })]
  it.each([['wiring', generateWiringDiagnosticSketch], ['receiver', generateStreamReceiverSketch]] as const)(
    '%s reads the bare sheet, not an XPT2046', (_, generate) => {
      const sketch = generate(nodes)!
      expect(sketch).not.toMatch(/_xptPoint\(\s*\d/)
      expect(sketch).toMatch(/_resPoint\(\d/)
    })
})
~~~~

</details>

### S19-02

**A Sequencer (CrossfadeCycle) inside a Restart-entry collected pattern emits a memset of a const pointer array and the sketch does not compile**

- Severity: high
- Verdict: confirmed
- Location: `src/codegen/player/entryReset.ts:89-119`

**Trigger.** A pattern group whose Group Output frame comes from a Sequencer (CrossfadeCycle) node with two or more frame inputs (for example two Solid Color nodes), placed in a Pattern Collection played by a Pattern Slideshow with the default Restart entry; export or upload.

**Expected.** The sketch compiles. The table of buffer pointers is constant and needs no reset.

**Actual.** applyEntryReset inserts `if (entry) ::memset(_seq_<id>, 0, sizeof(_seq_<id>));` after `static CRGB* const _seq_<id>[] = { ... };`. That fails with invalid conversion from 'CRGB* const*' to 'void*'.

**Why.** src/nodes/show/codegen.ts:371 declares the array as `static CRGB* const`, a form that src/codegen/__tests__/cppGenerator.test.ts:1673 also asserts. The exclusion at entryReset.ts:114 only rejects const when it directly follows `static`, so `CRGB* const` passes. The declarator is flagged as an array and resetLine emits memset on it. An array of const pointers cannot convert to void*, and the ESP32 core's cpp_flags carry no -fpermissive; were it accepted, it would null the buffer pointers.

**Verifier.** src/nodes/show/codegen.ts:371 emits `static CRGB* const _seq_<id>[]`, which the lookahead in src/codegen/player/entryReset.ts (only excludes a `const` directly after `static`) treats as mutable, so buildPatternRenderers (showGenerator.ts, applyEntryReset call near :744) inserts a memset of it. The array decays to CRGB* const*, which does not convert to void*, so the sketch cannot compile (C++ rule; no compile run here). The entry-reset sweep test uses one node under test, so it never gives the Sequencer two inputs.

**Lead read:** holds. entryReset.ts:114 excludes const only directly after static; show/codegen.ts:371 declares static CRGB* const. Compile failure follows from the C++ conversion rule; no compile was run.

<details><summary>Failing test</summary>

~~~~tsx
import { describe, expect, it } from 'vitest'
import { buildPatternRenderers } from '../../../src/codegen/showGenerator'
import { NODE_LIBRARY, libraryDefaults } from '../../../src/state/nodeLibrary'
import type { StudioEdge, StudioNode } from '../../../src/state/graphStore'
import type { GroupRegistry } from '../../../src/state/graphEvaluator'

function node(id: string, nodeType: string, props: Record<string, unknown> = {}): StudioNode {
  const def = NODE_LIBRARY.find((entry) => entry.type === nodeType)
  return { id, type: 'studioNode', position: { x: 0, y: 0 }, data: {
    label: nodeType, nodeType, category: def?.category ?? 'pattern',
    properties: { ...libraryDefaults(nodeType), ...props },
    inputs: def?.inputs ?? [], outputs: def?.outputs ?? [] } } as unknown as StudioNode
}
const edge = (id: string, s: string, sh: string, t: string, th: string) =>
  ({ id, source: s, target: t, sourceHandle: sh, targetHandle: th }) as unknown as StudioEdge

describe('S19-02 Sequencer inside a Restart pattern', () => {
  it('does not memset the const table of buffer pointers', () => {
    const go = node('go', 'GroupOutput')
    go.data.inputs = [{ id: 'frame', label: 'Frame', dataType: 'frame' }] as never
    const groups = { g: {
      nodes: [node('a', 'SolidColor', { r: 255 }), node('b', 'SolidColor', { g: 255 }), node('s', 'CrossfadeCycle'), go],
      edges: [edge('e1', 'a', 'frame', 's', 'p0'), edge('e2', 'b', 'frame', 's', 'p1'), edge('e3', 's', 'frame', 'go', 'frame')],
    } } as unknown as GroupRegistry
    const fn = buildPatternRenderers(['g'], groups, [], false, false, ['restart']).functions[0]
    expect(fn).toContain('static CRGB* const _seq_')
    expect(fn).not.toMatch(/memset\(\w*_seq_/)
  })
})
~~~~

</details>

### S16-02

**Performance player without controls lets show brightness events override the Board brightness limit**

- Severity: high
- Verdict: confirmed
- Location: `src/codegen/playerSketchGenerator.ts:1098-1108`

**Trigger.** Set the Board brightness below 255 (for example 50) and upload a Performance Generator show on a build with no Player Controls, touch or song-info sources.

**Expected.** Show brightness events scale beneath the Board brightness, as the generator's own comment at lines 960-961 states and as the controls path does at line 1259.

**Actual.** SET_BRIGHTNESS events and their ramps call FastLED.setBrightness (or dma_display->setBrightness8) with the raw 0-255 show value, so the LEDs run up to 255 and ignore the Board setting.

**Why.** hasControls (line 814) is false for this build, so brightnessNow and brightnessCase take the raw branch. That branch writes the event value straight into the global brightness that setup had set to the Board value. Generated shows use high values, including 255 ramps on buildups and a boundary ramp at the start of every track. The strip is therefore far brighter and draws far more current than configured, and only an enabled power limiter would still restrain it. The HUB75 unit test expects the raw call, but it does not exercise a Board brightness limit.

**Verifier.** Without controls, brightnessNow and brightnessCase write the raw 0-255 show value to setBrightness (src/codegen/playerSketchGenerator.ts:1098-1108), with and without ramps. Only applyPlayerBrightness, emitted when controls exist, multiplies by ledBrightness (line 1259), although lines 960-961 call the Board brightness the hard ceiling. No later pass rescales it.

**Lead read:** holds. playerSketchGenerator.ts:1098-1102 writes the raw show value to setBrightness when there are no controls; only applyPlayerBrightness (:1257-1260) scales by the Board brightness.

<details><summary>Failing test</summary>

~~~~tsx
import { describe, expect, it } from 'vitest'
import { generatePlayerSketch } from '../../../src/codegen/playerSketchGenerator'

describe('S16-02', () => {
  const renderers = { buffers: [], helpers: [], functions: ['void render_p0(uint32_t ms) { (void)ms; }'], count: 1, params: [] }
  it.each([false, true])('keeps show brightness under the Board limit without controls (ramps %s)', (ramps) => {
    const cpp = generatePlayerSketch({ ledBrightness: 50 }, renderers, { ramps })
    expect(cpp).toContain('CMD_SET_BRIGHTNESS')
    expect(cpp).toContain('FastLED.setBrightness(50)')
    const raw = cpp.split('\n').filter((l) => /setBrightness\(\(uint8_t\)(ev\.params\[0\]|to|b|rampBrightness\.to)\)/.test(l))
    expect(raw).toEqual([])
  })
})
~~~~

</details>

### S16-01

**Slideshow with one pattern per switched set and a wired Transition emits an undeclared transitionMs**

- Severity: high
- Verdict: confirmed
- Location: `src/codegen/showGenerator.ts:1744-1750`

**Trigger.** A Pattern Slideshow fed by a Pattern Set Switch (Select wired) with exactly one pattern in collection A and one in collection B, and a number wired into the slideshow's Transition input.

**Expected.** The generated sketch declares transitionMs and compiles, fading over the wired time when the switch changes sets.

**Actual.** The transition code uses transitionMs, but no declaration is emitted, so the sketch fails to compile.

**Why.** With two one-pattern sets, rotates is true and advances is false (line 1227), so holdTiming is false (line 1267). transitions is still true because it depends on rotates and the wired Transition (lines 1251-1253). Line 1639 sets transDur to 'transitionMs' whenever Transition is wired, and line 1939 prints it into the progress calculation. The only declaration of transitionMs is at line 1749, inside the holdTiming block.

**Verifier.** With one pattern per set, advances and holdTiming are false (src/codegen/showGenerator.ts:1227, 1267) while transitions stays true. A wired Transition makes transDur the name 'transitionMs' (line 1639), but its only declaration sits under 'if (holdTiming && ...)' (lines 1744-1750). The deploy gate returns no errors for this graph, and the sketch uses an undeclared identifier.

**Lead read:** holds. showGenerator.ts:1639 names transitionMs whenever Transition is wired; its only declaration is inside the holdTiming branch at :1744-1750.

<details><summary>Failing test</summary>

~~~~tsx
import { describe, expect, it } from 'vitest'
import { NODE_LIBRARY, libraryDefaults } from '../../../src/state/nodeLibrary'
import type { StudioNode, StudioEdge } from '../../../src/state/graphStore'
import { generateShowSketch } from '../../../src/codegen/showGenerator'
import { singleButtonRow, FIRST_BUTTON_HANDLE } from '../../../src/state/player/buttonBank'
import type { GroupRegistry } from '../../../src/state/graphEvaluator'
const node = (id: string, type: string, properties: Record<string, unknown> = {}): StudioNode => {
  const d = NODE_LIBRARY.find((e) => e.type === type)
  return { id, type: 'studioNode', position: { x: 0, y: 0 }, data: {
    label: d?.label ?? type, nodeType: type, category: d?.category ?? 'graph',
    properties: { ...libraryDefaults(type), ...properties }, inputs: d?.inputs ?? [], outputs: d?.outputs ?? [],
  } } as StudioNode
}
const edge = (source: string, sourceHandle: string, target: string, targetHandle: string): StudioEdge =>
  ({ id: `${source}-${sourceHandle}-${target}-${targetHandle}`, source, sourceHandle, target, targetHandle }) as StudioEdge
const solid = (r: number) => ({
  nodes: [node('fill', 'SolidColor', { r, g: 0, b: 0 }), node('end', 'GroupOutput')],
  edges: [edge('fill', 'frame', 'end', 'frame')],
})

describe('S16-01', () => {
  it('declares transitionMs when it uses it', () => {
    const groups = { a: solid(10), b: solid(20) } as unknown as GroupRegistry
    const nodes = [
      node('board', 'Board', { profileId: 'espressif-esp32-s3-devkitc-1' }),
      node('ca', 'PatternCollection', { patternIds: ['a'] }), node('cb', 'PatternCollection', { patternIds: ['b'] }),
      node('sets', 'PatternSetSwitch'), node('show', 'PatternSlideshow'),
      node('out', 'MatrixOutput', { width: 4, height: 4, dataPin: 5 }),
      node('button', 'ButtonBank', { buttons: singleButtonRow(6) }), node('toggle', 'Trigger', { triggerOp: 'toggle' }),
      node('dur', 'PotInput', { pin: 4 }),
    ]
    const edges = [
      edge('ca', 'patternset', 'sets', 'a'), edge('cb', 'patternset', 'sets', 'b'),
      edge('sets', 'patternset', 'show', 'patternset'), edge('show', 'frame', 'out', 'frame'),
      edge('button', FIRST_BUTTON_HANDLE, 'toggle', 'trigger'), edge('toggle', 'out', 'sets', 'select'),
      edge('dur', 'value', 'show', 'transitionSec'),
    ]
    const cpp = generateShowSketch(nodes, edges, groups)
    expect(cpp).toContain('float p = transitionMs > 0')
    expect(cpp).toMatch(/uint32_t transitionMs\b/)
  })
})
~~~~

</details>

### S03-01

**Wiring sheet draws a positioned LED string's data wire onto its GND pad and leaves DIN unconnected**

- Severity: high
- Verdict: confirmed
- Location: `src/components/BuildDiagram/wireRouting.ts:444-449`

**Trigger.** One LED output with form = strip and stripLayout = positions (the default catenary preset is enough), chipset WS2812B, data pin set. Open the Build Diagram, All or Data section.

**Expected.** The data wire and 330 ohm resistor end on the card's DIN pad.

**Actual.** The wire and resistor end at layout.y + 34, which is the card's LED GND pad. The DIN pad at layout.y + 66 has no wire. With a data extender the wire ends at y + 155, inside the fixture card, instead of at the TX board at about y + 233.

**Why.** outputDataTerminalY picks the short-card offsets from facts.form === 'strip' alone. OutputGraphic picks them from outputIsSingleRow, which is false when facts.positions is an array (physicalDiagramLayout.ts 1277-1278). So the card is drawn full size with dataOffset 66 and groundOffset 34 (PeripheralGraphics.tsx 446-447). The router and resistor still use 34.

**Verifier.** outputDataTerminalY picks the offset from facts.form === 'strip' alone (wireRouting.ts:444-449), but the card uses outputIsSingleRow, which is false for a positioned string (physicalDiagramLayout.ts:1277-1279), so DIN is at +66 and GND at +34 (PeripheralGraphics.tsx:453-455). The rendered led-data wire ends at y=126, the GND pad, while DIN is at y=158. The wiring sheet therefore instructs a wrong connection.

**Lead read:** holds. wireRouting.ts:449 keys on form === strip alone; physicalDiagramLayout.ts:1277-1279 says a positioned string is not a single-row card.

<details><summary>Failing test</summary>

~~~~tsx
// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { render } from '@testing-library/react'
import BuildDiagramWorkspace from '../../../src/components/BuildDiagram/BuildDiagramWorkspace'
import { useGraphStore } from '../../../src/state/graphStore'
import { useUiStore } from '../../../src/state/uiStore'
import { useUploadStore } from '../../../src/state/upload/uploadStore'

const node = (id: string, nodeType: string, category: string, properties: Record<string, unknown>) => ({
  id, type: 'studioNode', position: { x: 0, y: 0 },
  data: { label: nodeType, nodeType, category, properties, inputs: [], outputs: [] },
})

describe('S03-01 positioned string data wire', () => {
  it('ends on the DIN pad, not the GND pad', () => {
    useGraphStore.setState({
      nodes: [
        node('board-root', 'Board', 'output', { profileId: 'espressif-esp32-s3-devkitc-1' }),
        node('out', 'MatrixOutput', 'output', { form: 'strip', stripLayout: 'positions', ledCount: 50, width: 50, height: 1, chipset: 'WS2812B', dataPin: 14 }),
      ] as never[],
      edges: [], buildProfile: undefined, graphData: {},
      graphs: { root: { id: 'root', name: 'Main' } }, activeGraphId: 'root',
    })
    useUiStore.setState({ workspaceMode: 'build' })
    useUploadStore.setState({ selectedFqbn: 'esp32:esp32:esp32s3', selectedPort: 'COM7' })

    const view = render(<BuildDiagramWorkspace />)
    const root = view.container.querySelector('[data-build-export-root="current-view"]') as HTMLElement
    const d = root.querySelector('[data-wire$="-led-data"]')!.getAttribute('d')!
    const endY = Number(/^M[-\d.]+ ([-\d.]+)H[-\d.]+$/.exec(d)![1])
    const din = Number(root.querySelector('[data-terminal$="-din"] circle')!.getAttribute('cy'))
    expect(endY).toBe(din)
  })
})
~~~~

</details>

### R06-01

**Data lanes picker chooses pins from Board 1's profile and the whole root graph for an LED output on another board**

- Severity: high
- Verdict: confirmed
- Location: `src/components/Canvas/bodies/DataLanesSection.tsx:46-47`
- Also reported as: S02-01

**Trigger.** Two boards with different profiles (Board 1 ESP32 DevKit, Board 2 ESP32-S3). Select Board 2 on the Hardware tab, select its LED output and choose 2 or more data lanes.

**Expected.** Lane pins come from Board 2's profile and are checked for collisions only against Board 2's partition, as the split-across-pins Graph Health repair does.

**Actual.** selectedPhysicalBoardProfile(rootGraphNodes) returns the first (primary) Board's profile, combined with Board 2's active FQBN. Every board's parts count as occupying pins. The stored lanePins can be unusable or unsafe on Board 2, or the picker reports no free pin although Board 2 has pins free.

**Why.** The handler passes the unpartitioned root graph into splitAcrossPinsForGraph and into the profile lookup. splitAcrossPinsForGraph hands both to assignPartPins, which allocates from that profile and treats all passed nodes' pins as claimed. Pins are per physical board, and the documented rule is that repairs allocate and check collisions within the owning partition. The result is written straight to the output's properties.

**Verifier.** DataLanesSection.tsx:46-47 passes every root node and the first Board's profile (selectedBoardResolution takes the first Board, boardProfiles.ts:5662) to splitAcrossPinsForGraph, and HardwarePartBody.tsx:375 shows it for an output on any board. The test stores different lane pins from those the output's own partition and profile give, both for DevKit then S3 and for S3 then Teensy 4.0.

**Lead read:** holds. DataLanesSection.tsx:46-47 passes all root nodes and selectedPhysicalBoardProfile(nodes), not the output's own board partition.

<details><summary>Failing test</summary>

~~~~tsx
// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import DataLanesSection from '../../../src/components/Canvas/bodies/DataLanesSection'
import { useGraphStore } from '../../../src/state/graphStore'
import { useUploadStore } from '../../../src/state/upload/uploadStore'
import { boardPartition } from '../../../src/build/boardPartition'
import { boardProfileById } from '../../../src/build/boards/boardProfiles'
import { splitAcrossPinsForGraph } from '../../../src/build/pins/splitAcrossPins'

const node = (id: string, nodeType: string, properties: Record<string, unknown>) => ({
  id, type: 'studioNode', position: { x: 0, y: 0 },
  data: { label: id, nodeType, category: 'output', properties, inputs: [], outputs: [] },
})

describe('data lanes on a second board', () => {
  afterEach(cleanup)

  for (const [first, second] of [
    ['esp32-devkit-v1-30pin-esp32d', 'espressif-esp32-s3-devkitc-1'],
    ['espressif-esp32-s3-devkitc-1', 'teensy-4-0'],
  ]) {
    it(`picks ${second} pins for an output on the second board (first: ${first})`, () => {
      const out = { boardId: 'board-2', width: 16, height: 16, chipset: 'WS2812B', pin: 4 }
      useGraphStore.setState({
        nodes: [
          node('board-root', 'Board', { profileId: first }),
          node('board-2', 'Board', { profileId: second }),
          node('out', 'MatrixOutput', out),
        ] as never, edges: [], graphData: {},
        graphs: { root: { id: 'root', name: 'Main', nodeCount: 0 } }, activeGraphId: 'root',
      } as never)
      const profile = boardProfileById(second)!
      const fqbn = profile.compatibleFqbns[0]
      useUploadStore.setState({ selectedFqbn: fqbn })

      const all = useGraphStore.getState().nodes
      const partition = boardPartition(all, [], 'board-2')
      const expected = splitAcrossPinsForGraph(profile, fqbn, partition.nodes, 'out', { lanes: 2 })
      expect(expected.ok).toBe(true)

      render(<DataLanesSection nodeId="out" nodeLabel="out" properties={out} />)
      fireEvent.change(screen.getByRole('combobox', { name: 'out data lanes' }), { target: { value: '2' } })
      const stored = useGraphStore.getState().nodes.find((n) => n.id === 'out')!.data.properties.lanePins
      expect(stored).toEqual(expected.ok ? expected.lanePins : null)
    })
  }
})
~~~~

</details>

### S06-05

**Setup wizard flashes the wiring test despite graph errors that disable it on the Upload tab**

- Severity: high (reported as medium)
- Verdict: confirmed
- Location: `src/components/Upload/MatrixOutputSetupWizard.tsx:384-402`

**Trigger.** A graph with a deploy blocker such as a pin conflict on the LED data pin, with a board and port ready. Open Setup, go to step 4 and press 'Flash wiring test' (or 'Flash HUB75 topology').

**Expected.** The button is disabled by the same deploy blockers as the Upload tab's Flash Wiring Test.

**Actual.** The button is enabled and the sketch is built and flashed with the conflicting pins.

**Why.** MatrixOutputDeployPopup.tsx lines 1147 and 1165 disable these flashes when blockingErrors is non-empty. The wizard only checks uploadReady, busy and layout or topology errors, and never calls findDeployBlockingErrors. runUpload itself applies no graph gate.

**Verifier.** MatrixOutputSetupWizard.tsx:386 and 396 gate on readiness, busy and layout or topology errors only, while the Upload tab also gates on blockingErrors (MatrixOutputDeployPopup.tsx:1147 and 1165). With an LED data pin and a touch button both on GPIO 5, the wizard button is enabled and calls runUpload. Severity raised because a wrong deploy gate is high on the audit scale.

**Lead read:** holds. MatrixOutputSetupWizard.tsx:386 and :396 do not consult deploy blockers.

<details><summary>Failing test</summary>

~~~~tsx
// @vitest-environment jsdom
import { it, expect, vi } from 'vitest'
import { fireEvent, render } from '@testing-library/react'
import MatrixOutputSetupWizard from '../../../src/components/Upload/MatrixOutputSetupWizard'
import { useGraphStore } from '../../../src/state/graphStore'
import { useUploadStore } from '../../../src/state/upload/uploadStore'
import { findDeployBlockingErrors } from '../../../src/utils/validateGraph'

const node = (id: string, nodeType: string, category: string, properties: Record<string, unknown>) => ({
  id, type: 'studioNode', position: { x: 0, y: 0 },
  data: { label: nodeType, nodeType, category, properties, inputs: [], outputs: [] },
})

it('disables the wizard wiring test on a pin conflict', () => {
  const nodes = [
    node('matrix', 'MatrixOutput', 'output', { width: 16, height: 16, chipset: 'WS2812B', colorOrder: 'GRB', dataPin: 5 }),
    node('button', 'TouchButtonInput', 'input', { pin: 5 }),
  ]
  useGraphStore.setState({ nodes: nodes as never[], edges: [], graphData: {}, activeGraphId: 'root' })
  const errors = findDeployBlockingErrors(nodes as never[], [], 'esp32:esp32:esp32s3')
  expect(errors.join('\n')).toMatch(/5/)
  const runUpload = vi.fn()
  useUploadStore.setState({
    helper: { ok: true, engine: 'fbuild', fbuild: true, arduinoCli: false }, installedCores: [],
    selectedFqbn: 'esp32:esp32:esp32s3', selectedPort: 'COM7', portsScanned: true,
    ports: [{ address: 'COM7', label: 'USB', protocol: 'serial', boards: [] }],
    busy: false, setupWizardOpen: true, refreshPorts: vi.fn(), closeSetupWizard: vi.fn(), runUpload,
  })
  const view = render(<MatrixOutputSetupWizard />)
  fireEvent.click(view.getByRole('button', { name: 'Step 4: Upload' }))
  const flash = view.getByRole('button', { name: /Flash wiring test/ }) as HTMLButtonElement
  fireEvent.click(flash)
  expect({ disabled: flash.disabled, flashed: runUpload.mock.calls.length }, errors.join('\n')).toEqual({ disabled: true, flashed: 0 })
})
~~~~

</details>

### S22-01

**Invert with nothing on Frame previews black but the sketch lights every LED full white**

- Severity: high
- Verdict: confirmed
- Location: `src/nodes/composite/codegen.ts:366-369`

**Trigger.** Add an Invert node, leave its Frame input unwired, wire its output to the LED output, then preview and generate or upload the sketch.

**Expected.** Preview and firmware show the same picture for an unwired input, which is black in the preview.

**Actual.** The preview returns a blank frame (src/nodes/composite/evaluate.ts lines 534-537). The sketch fills the buffer with CRGB::Black and then inverts it, so every LED is 255,255,255.

**Why.** The preview's Invert returns blankFrame when it has no source. The emitter always writes seedFrom('frame') followed by the invert loop. seedFrom (src/codegen/cppGenerator.ts around line 1029) emits fill_solid with Black when the port is unwired, and the loop then turns that black into white. No validation blocks an unwired Invert, so the board draws full white while the app shows nothing.

**Verifier.** seedFrom emits fill_solid(..., CRGB::Black) for an unwired port (src/codegen/cppGenerator.ts:1029-1032) and Invert then applies 255 minus each channel (src/nodes/composite/codegen.ts:366-369). The preview returns a blank frame (src/nodes/composite/evaluate.ts:534-537), so the board is full white where the preview is black.

**Lead read:** holds. composite/codegen.ts:366-369 inverts a black-seeded buffer; composite/evaluate.ts:534-537 returns a blank frame.

<details><summary>Failing test</summary>

~~~~tsx
import { describe, expect, it } from 'vitest'
import { generateCpp } from '../../../src/codegen/cppGenerator'
import { evaluateGraph } from '../../../src/state/graphEvaluator'
import { NODE_LIBRARY, libraryDefaults } from '../../../src/state/nodeLibrary'
import type { StudioNode, StudioEdge } from '../../../src/state/graphStore'

function node(id: string, nodeType: string, properties: Record<string, unknown> = {}): StudioNode {
  const d = NODE_LIBRARY.find((e) => e.type === nodeType)!
  return { id, type: 'studioNode', position: { x: 0, y: 0 }, data: { label: d.label, nodeType, category: d.category,
    properties: { ...libraryDefaults(nodeType), ...properties }, inputs: d.inputs, outputs: d.outputs } } as StudioNode
}
const edge = (s: string, sh: string, t: string, th: string): StudioEdge =>
  ({ id: `${s}-${sh}-${t}-${th}`, source: s, sourceHandle: sh, target: t, targetHandle: th })

describe('S22-01 unwired Invert', () => {
  it('sketch matches the black preview', () => {
    const nodes = [node('i', 'Invert'), node('o', 'MatrixOutput')]
    const edges = [edge('i', 'frame', 'o', 'frame')]
    const frame = evaluateGraph(nodes, edges, 0)!
    expect(JSON.stringify(frame)).not.toContain('255')
    const sketch = generateCpp(nodes, edges)
    const line = sketch.split('\n').find((l) => l.includes('255-'))
    expect(Boolean(line && line.includes('CRGB::Black'))).toBe(false)
  })
})
~~~~

</details>

### S20-04

**DFPlayer Play property is ignored by firmware**

- Severity: high
- Verdict: confirmed
- Location: `src/nodes/output/codegen.ts:287-287`

**Trigger.** Add a DFPlayer node, switch its Play property on, leave the Play input unwired, and upload.

**Expected.** Firmware requests playback, as the preview does.

**Actual.** The preview shows playing (evaluate.ts line 649 falls back to props.play === true), but boolExpr returns the literal 'false' for an unwired port, so the sketch sets _dfWantPlay to false and never plays.

**Why.** definitions.ts declares propertyInputs play: 'play' with a default property of false, so the property is a user setting. boolExpr in cppGenerator.ts reads only the wire. The track and volume inputs on the same node do honour their properties through f(), so only Play is lost.

**Verifier.** The codegen uses boolExpr(node.id, 'play') with no property fallback (src/nodes/output/codegen.ts:287), so play: true and play: false generate identical sketches and the play path is folded away. The preview does fall back to props.play (src/nodes/output/evaluate.ts, DFPlayerOutput). Wiring a source to Play is a workaround.

**Lead read:** holds. output/codegen.ts:287 uses boolExpr with no property fallback; output/evaluate.ts:649 falls back to props.play.

<details><summary>Failing test</summary>

~~~~tsx
import { describe, expect, it } from 'vitest'
import { generateCpp } from '../../../src/codegen/cppGenerator'
import { NODE_LIBRARY, libraryDefaults } from '../../../src/state/nodeLibrary'
import type { StudioNode, StudioEdge } from '../../../src/state/graphStore'

function node(id: string, nodeType: string, properties: Record<string, unknown> = {}): StudioNode {
  const d = NODE_LIBRARY.find((e) => e.type === nodeType)!
  return { id, type: 'studioNode', position: { x: 0, y: 0 }, data: { label: d.label, nodeType, category: d.category,
    properties: { ...libraryDefaults(nodeType), ...properties }, inputs: d.inputs, outputs: d.outputs } } as StudioNode
}
const edge = (s: string, sh: string, t: string, th: string): StudioEdge =>
  ({ id: `${s}-${sh}-${t}-${th}`, source: s, sourceHandle: sh, target: t, targetHandle: th })

describe('S20-04 DFPlayer Play property', () => {
  it('requests playback when the switch is on', () => {
    const sketch = (play: boolean) => generateCpp(
      [node('d', 'DFPlayerOutput', { play }), node('s', 'SolidColor'), node('o', 'MatrixOutput')],
      [edge('s', 'frame', 'o', 'frame')])
    expect(sketch(true)).toContain('_dfSerial_d')
    expect(sketch(true) === sketch(false)).toBe(false)
  })
})
~~~~

</details>

### R03-01

**A formula calling a FastLED shim with the wrong number of arguments passes validation and previews, then fails to compile**

- Severity: high
- Verdict: confirmed
- Location: `src/nodes/shared/formulaLang.ts:260-262`
- Also reported as: S20-02

**Trigger.** Formula Pattern wired to the LED output with formula `scale8(x*255)/255` or `sin8(x*255, t)/255`. The same applies to Field Formula and Expression, and to `beatsin8()/255`.

**Expected.** The parser rejects a wrong argument count, as it does for Math functions, so the editor and validation report the formula as invalid.

**Actual.** The formula is accepted and printed as `_fscale8(x)` (one argument to a two-parameter function), `_fsin8(x, t)`, or `_fbeatsin8(t)` with no bpm. The C++ build fails while validation and Graph Health show no error.

**Why.** parsePrimary checks minArgs/maxArgs only for MATH_FUNCTIONS; the shim branch returns the call node with whatever args were parsed. isNodeFormulaValid, isFieldFormulaValid and isScalarFormulaValid use that parser, so findFormulaErrors passes. The JS shims ignore extra arguments and take missing ones as undefined, so the preview does not throw. cppNode then prints every argument into the fixed-signature helpers in CPP_SHIM_HELPERS (fastledShims.ts).

**Verifier.** The parser returns shim calls before any argument-count check, which only Math functions get (src/nodes/shared/formulaLang.ts:260-268), so all three formulas validate. The generated sketch contains _fscale8 with one argument, _fbeatsin8(t) with no bpm and _fsin8(x, t), none of which match the helper signatures in src/nodes/shared/fastledShims.ts:144-152.

**Lead read:** holds. formulaLang.ts:260-263 returns a shim call before any argument-count check.

<details><summary>Failing test</summary>

~~~~tsx
import { describe, expect, it } from 'vitest'
import { isNodeFormulaValid, isFieldFormulaValid, isScalarFormulaValid } from '../../../src/nodes/shared/formulaLang'

describe('R03-01 FastLED shim arity', () => {
  it('rejects wrong argument counts', () => {
    expect([isNodeFormulaValid('scale8(x*255)/255'), isNodeFormulaValid('sin8(x*255, t)/255'), isNodeFormulaValid('beatsin8()/255')]).toEqual([false, false, false])
    expect(isFieldFormulaValid('scale8(1)')).toBe(false)
    expect(isScalarFormulaValid('scale8(1)')).toBe(false)
  })
})
~~~~

</details>

### R02-01

**Sequence step Speed, Energy and Brightness values change the preview but never reach the slideshow or SD player firmware**

- Severity: high
- Verdict: confirmed
- Location: `src/nodes/show/evaluate.ts:1241-1255`

**Trigger.** Pattern Collection with a pattern whose Group has a GroupInput with role 'speed' (or 'reactivity') wired to an animation input. Feed it to a Pattern Slideshow or Music Player with order 'Sequence'. In Edit sequence, set the Speed lane to 2.0 on step 2, then export the sketch.

**Expected.** The board runs step 2 with the same role values as the preview, or the editor does not offer values that the firmware cannot play.

**Actual.** The preview passes step.speed, step.energyValue, step.brightness and step.params to the pattern as group inputs. The compiled step table holds only pattern index, hold, transition style, transition time, band and section, so the board runs the pattern on its default values.

**Why.** SequenceBody opens the lane editor with SET_SPEED, SET_BRIGHTNESS and SET_ENERGY lanes (showLanes.ts laneCommands), and showToSequence stores them on the steps. evalPatternShow copies them into st.roles, which renderCollectedPattern passes as group inputs. sequenceTableCpp (codegen/player/patternSequenceCpp.ts lines 23-37) emits no value arrays, and showGenerator.ts line 1217 builds the renderers with an empty roleParams list. No file under src/codegen reads step.speed, step.energyValue, step.brightness or step.params.

**Verifier.** The preview feeds step speed, energy, brightness and params to the pattern as group inputs (src/nodes/show/evaluate.ts:1243-1254, :1318). sequenceTableCpp emits only index, hold, transition, time, band and section (src/codegen/player/patternSequenceCpp.ts), and the slideshow renderers get no role parameters (src/codegen/showGenerator.ts:1217). The sketch is identical with and without a step Speed.

**Lead read:** holds. show/evaluate.ts:1251-1254 feeds step speed, energy, brightness and params to the pattern; patternSequenceCpp.ts emits none of them.

<details><summary>Failing test</summary>

~~~~tsx
import { afterEach, describe, expect, it } from 'vitest'
import { generateShowSketch } from '../../../src/codegen/showGenerator'
import { evaluateGraphFull, resetEvaluatorState, type GroupRegistry } from '../../../src/state/graphEvaluator'
import { NODE_LIBRARY, libraryDefaults } from '../../../src/state/nodeLibrary'

function node(id: string, type: string, properties: Record<string, unknown> = {}, extra: Record<string, unknown> = {}) {
  const d = NODE_LIBRARY.find((e) => e.type === type) ?? { category: 'graph', inputs: [], outputs: [] }
  return { id, type: 'studioNode', position: { x: 0, y: 0 }, data: { label: type, nodeType: type, category: d.category,
    properties: { ...(NODE_LIBRARY.some((e) => e.type === type) ? libraryDefaults(type) : {}), ...properties }, inputs: d.inputs, outputs: d.outputs, ...extra } } as never
}
const edge = (s: string, sh: string, t: string, th: string) => ({ id: `${s}-${t}-${th}`, source: s, sourceHandle: sh, target: t, targetHandle: th }) as never
// A pattern whose red channel is the 'speed' role.
const pattern = {
  nodes: [
    node('gi', 'GroupInput', { paramId: 'speed', role: 'speed' }, { outputs: [{ id: 'out', label: 'Speed', dataType: 'float' }] }),
    node('sc', 'SolidColor', { r: 10, g: 0, b: 0 }), node('m', 'Math', { op: 'multiply', b: 100 }), node('go', 'GroupOutput'),
  ],
  edges: [edge('gi', 'out', 'm', 'a'), edge('m', 'result', 'sc', 'r'), edge('sc', 'frame', 'go', 'frame')],
}
const groups = { g0: pattern, g1: pattern } as unknown as GroupRegistry
const graph = (speed?: number) => ({
  nodes: [
    node('pc', 'PatternCollection', { patternIds: ['g0', 'g1'] }),
    node('pm', 'PatternSlideshow', { order: 'Sequence', sequence: [
      { patternId: 'g0', hold: 8, transition: 'crossfade', transitionSec: 0, ...(speed === undefined ? {} : { speed }) },
    ] }),
    node('out', 'MatrixOutput', { width: 8, height: 8, dataPin: 5 }),
  ],
  edges: [edge('pc', 'patternset', 'pm', 'patternset'), edge('pm', 'frame', 'out', 'frame')],
})

afterEach(() => resetEvaluatorState())

describe('R02-01 sequence step values', () => {
  it('reach the slideshow firmware as they reach the preview', () => {
    const frame = (speed?: number) => {
      resetEvaluatorState()
      const g = graph(speed)
      return evaluateGraphFull(g.nodes, g.edges, 60, 8, 8, groups, true, true, '', null, 60).frame![0][0]
    }
    // Precondition: the value changes the preview.
    expect(frame(2)).not.toEqual(frame())
    const a = graph(), b = graph(2)
    expect(generateShowSketch(b.nodes, b.edges, groups)).not.toBe(generateShowSketch(a.nodes, a.edges, groups))
  })
})
~~~~

</details>

### S10-02

**Code node preview keeps global arrays sized for the old canvas after a resize**

- Severity: high
- Verdict: confirmed
- Location: `src/state/codeSandbox.worker.ts:598-618`

**Trigger.** Code node with Global `CRGB buf[NUM_LEDS];` and Loop `for (int i = 0; i < NUM_LEDS; i++) { buf[i] = CRGB(255,0,0); leds[i] = buf[i]; }` previewed at 16x16, then the LED output is resized to 32x32.

**Expected.** The Global section is re-run with the new NUM_LEDS, so the preview fills all 1024 LEDs as the generated sketch does.

**Actual.** leds[] is resized but the code is not recompiled, because the cache key holds only the source text. `buf` stays at 256 entries, so the preview lights only the first 256 LEDs while the firmware lights all of them.

**Why.** Line 598 reallocates leds when N changes, but line 609 recompiles only when compiledKey differs from cacheKey, and codeSandboxRuntime.ts line 1136 builds cacheKey from globalCode and code without W or H. The worker instance is kept across a size change. The Global section, which declares arrays from NUM_LEDS, therefore runs only once. This is not in the documented list of divergences.

**Verifier.** src/state/codeSandbox.worker.ts:602-611 resizes leds[] but recompiles only when cacheKey changes, and src/state/codeSandboxRuntime.ts:1136 builds that key from the source text alone. The resize branch at codeSandboxRuntime.ts:1126-1131 does not respawn the worker. The test lights 256 of 1024 LEDs after a 16x16 to 32x32 resize.

**Lead read:** holds. codeSandbox.worker.ts:608 recompiles only when the source-text key changes, after leds[] was resized.

<details><summary>Failing test</summary>

~~~~tsx
// @vitest-environment jsdom
import { describe, it, expect } from 'vitest'
import { handleRunRequest } from '../../../src/state/codeSandbox.worker'
import { transpileSections } from '../../../src/state/codeSandboxRuntime'

const globalCode = 'CRGB buf[NUM_LEDS];'
const code = 'for (int i = 0; i < NUM_LEDS; i++) { buf[i] = CRGB(255,0,0); leds[i] = buf[i]; }'

function run(W: number, H: number) {
  const { globalBody, body } = transpileSections(globalCode, code)
  // Same cache key the runtime builds: source text only.
  return handleRunRequest({ id: 1, cacheKey: globalCode + ' ' + code, globalBody, body, t: 0, W, H, a: 0, b: 0, inputs: ['a', 'b'] })
}
const lit = (p: Uint8ClampedArray) => { let n = 0; for (let i = 0; i < p.length; i += 3) if (p[i] === 255) n++; return n }

describe('S10-02', () => {
  it('fills the whole canvas after a resize', () => {
    const small = run(16, 16)
    expect(small.error).toBeNull()
    expect(lit(small.pixels)).toBe(256)
    const big = run(32, 32)
    expect({ error: big.error, lit: lit(big.pixels) }).toEqual({ error: null, lit: 1024 })
  })
})
~~~~

</details>

### S09-01

**Wiring a shared frame into an LED output on a second board silently overwrites its data pin with the first board's pin**

- Severity: high
- Verdict: confirmed
- Location: `src/state/graphConnections.ts:58-73`

**Trigger.** Two boards. Board 1 has LED output A on data pin 16. Board 2 has LED output B on data pin 5, the pin it is physically wired to. Wire one pattern's frame into A, then into B.

**Expected.** B keeps pin 5. Two controllers cannot share one GPIO line, so there is nothing to mirror.

**Actual.** B's dataPin is changed to 16 with no message, so Board 2's sketch drives the wrong pin (possibly one that board does not expose).

**Why.** completeConnection calls withAdoptedMirrorPin for every frame wire. The sibling search takes any other MatrixOutput fed by the same source and port, and never compares boardId. Design nodes are not board-anchored, so one pattern can legitimately feed outputs on two boards. The sibling's dataPin is then copied onto the target.

**Verifier.** withAdoptedMirrorPin (src/state/graphConnections.ts:58-73) picks any sibling MatrixOutput on the same frame with no board filter. Signal nodes are shared between boards, so wiring one pattern into both outputs is normal; the test shows board 2's pin changing from 5 to 16 with no message. Mirroring is resolved per board partition, so it can never apply across boards.

**Lead read:** holds. graphConnections.ts:59-66 picks any sibling LED output on the same feed with no board filter.

<details><summary>Failing test</summary>

~~~~tsx
import { describe, it, expect } from 'vitest'
import { useGraphStore, ROOT_GRAPH_ID, rootGraphNodes, type StudioNode } from '../../../src/state/graphStore'
import { NODE_LIBRARY } from '../../../src/state/nodeLibrary'

const node = (id: string, nodeType: string, props: Record<string, unknown> = {}) => {
  const def = NODE_LIBRARY.find((n) => n.type === nodeType)
  return {
    id, type: 'studioNode', position: { x: 0, y: 0 },
    data: { label: nodeType, nodeType, category: def?.category ?? 'pattern', properties: props, inputs: def?.inputs ?? [], outputs: def?.outputs ?? [] },
  } as unknown as StudioNode
}

describe('S09-01', () => {
  it('keeps the second board output on its own data pin', () => {
    useGraphStore.setState({
      nodes: [
        node('board-root', 'Board', { profileId: 'esp32-generic-devkit-38pin' }),
        node('board-2', 'Board', { profileId: 'esp32-generic-devkit-38pin' }),
        node('color', 'SolidColor'),
        node('a', 'MatrixOutput', { dataPin: 16 }),
        node('b', 'MatrixOutput', { dataPin: 5, boardId: 'board-2' }),
      ],
      edges: [], activeGraphId: ROOT_GRAPH_ID, graphData: {},
      graphs: { [ROOT_GRAPH_ID]: { id: ROOT_GRAPH_ID, name: 'Main' } },
    })
    const connect = (target: string) => useGraphStore.getState().onConnect({ source: 'color', sourceHandle: 'frame', target, targetHandle: 'frame' })
    connect('a')
    connect('b')
    const b = rootGraphNodes(useGraphStore.getState()).find((n) => n.id === 'b')!
    expect(useGraphStore.getState().edges).toHaveLength(2)
    expect(b.data.properties.dataPin).toBe(5)
  })
})
~~~~

</details>

### S14-01

**Reopening a project can load another project's generated show for the same song (always possible with the bundled demo track)**

- Severity: high
- Verdict: confirmed
- Location: `src/state/player/musicLibraryPersistence.ts:196-251`

**Trigger.** Project A: a Performance Generator with its own Pattern Collection and the bundled demo track, analysed and left unedited; let autosave run twice. Create or open project B, a separate show project with a different collection and the demo track, and let it analyse and autosave. Switch back to A.

**Expected.** A's Music Library shows the show generated from A's collection, palettes and Performance Generator options.

**Actual.** A receives B's show, including B's patternSet of pattern group ids and B's palettes and events. Groups that A does not have render black, and an upload packages B's show.

**Why.** The IndexedDB analysis record holds {analysis, show} keyed only by the entry id, and the demo entry id is the constant demo:&lt;file> in every project (duplicated projects also share ids for all songs). Once A's record is confirmed, captureMusicLibrary saves A with analysis and show set to null (lines 86-87). B's keepAnalysis overwrites the same key with B's show. On reopening A, withStoredAnalyses fills `show: entry.show ?? record.show` (line 250) from B's record. Nothing regenerates it when A's Performance Generator body mounts fresh, because its regenerate effect skips the initial mount, and showFreshnessIssues ignores unlocked shows.

**Verifier.** Stored analysis and show are keyed by entry id alone (src/state/player/musicLibraryPersistence.ts:196-251), and the demo track has the same id in every project (:24), so project B overwrites the record that project A's save relies on. The test restores A and gets B's patternSet. The Performance Generator's regenerate effect skips the initial mount, so it does not reliably repair this.

**Lead read:** holds. musicLibraryPersistence.ts:24 gives the demo track one entry id in every project and the stored show is keyed by entry id.

<details><summary>Failing test</summary>

~~~~tsx
import 'fake-indexeddb/auto'
import { describe, expect, it } from 'vitest'
import {
  DEMO_MUSIC_ENTRY_ID, captureMusicLibrary, registerMusicLibraryPersistence, restoreMusicLibrary,
  settleAnalysisWrites, waitForMusicLibraryRestore, type PersistedMusicEntry,
} from '../../../src/state/player/musicLibraryPersistence'

let live: PersistedMusicEntry[] = []
registerMusicLibraryPersistence(() => live, (entries) => { live = entries })

const demo = (project: string): PersistedMusicEntry => ({
  id: DEMO_MUSIC_ENTRY_ID, name: 'Ethereal Pulse.mp3', type: 'audio/mpeg', size: 1, lastModified: 0,
  analysis: { marker: project } as never, show: { patternSet: [`group-${project}`] } as never,
  status: 'done', edited: false,
})

async function autosaveTwice(): Promise<PersistedMusicEntry[]> {
  captureMusicLibrary()
  await settleAnalysisWrites()
  return captureMusicLibrary()
}

describe('S14-01 two projects holding the demo track', () => {
  it('reopening project A gives back A show', async () => {
    live = [demo('A')]
    const savedA = await autosaveTwice()
    expect(savedA[0].show).toBeNull()
    live = [demo('B')]
    await autosaveTwice()
    restoreMusicLibrary(savedA)
    await waitForMusicLibraryRestore()
    expect((live[0].show as unknown as { patternSet: string[] }).patternSet).toEqual(['group-A'])
  })
})
~~~~

</details>

### S06-01

**Re-upload last firmware flashes another board's sketch in a multi-board project**

- Severity: high
- Verdict: confirmed
- Location: `src/state/upload/uploadStore.ts:1012-1018`

**Trigger.** Project with two Boards. Upload Board 1, switch the active board to Board 2 (own FQBN and port), press 'Re-upload last firmware' (enabled).

**Expected.** The button re-sends Board 2's own last sketch, or is disabled because Board 2 has never been uploaded.

**Actual.** Board 1's cached sketch and fqbnOpt are built for Board 2's FQBN and flashed to Board 2's port. recordFlashedLink then records Board 1's link fingerprint against Board 2.

**Why.** lastSketchByProject is keyed by project id only. runLastUpload (lines 1071-1075) reads that one entry and calls runUpload, which takes the active board's selectedFqbn and selectedPort. hasLastSketch in MatrixOutputDeployPopup.tsx line 138 is also per project, so the button stays enabled on Board 2. Board 1's pin assignments then drive Board 2's wiring. debugRunStore.restoreProject goes through the same path.

**Verifier.** lastSketchByProject is keyed by project only (uploadStore.ts:1012-1018), and runLastUpload (lines 1071-1076) sends that cache through runUpload with the now-active board's FQBN and port. The button is enabled by project alone, so board 1's sketch is flashed to board 2.

**Lead read:** holds. uploadStore.ts:1012-1016 caches the last sketch by project only; runLastUpload (:1071-1075) sends it to whichever board is active.

<details><summary>Failing test</summary>

~~~~tsx
// @vitest-environment jsdom
import { it, expect, vi } from 'vitest'

const uploadSketch = vi.fn(async (..._args: unknown[]) => { (_args[3] as (c: string) => void)('Upload complete\n') })
vi.mock('../../../src/utils/backendClient', async (original) => ({
  ...(await original<typeof import('../../../src/utils/backendClient')>()),
  uploadSketch: (...args: unknown[]) => uploadSketch(...args),
  detectChip: vi.fn(async () => null),
}))
import { useUploadStore } from '../../../src/state/upload/uploadStore'
import { useProjectStore } from '../../../src/state/projectStore'
import { useGraphStore } from '../../../src/state/graphStore'
import { useUiStore } from '../../../src/state/uiStore'

const board = (id: string) => ({
  id, type: 'studioNode', position: { x: 0, y: 0 },
  data: { label: 'Board', nodeType: 'Board', category: 'output', properties: {}, inputs: [], outputs: [] },
})

it('does not re-upload board 1 firmware to board 2', async () => {
  useProjectStore.getState().createProject('Main', { nodes: [board('b1'), board('b2')] as never[], edges: [] })
  useGraphStore.setState({ nodes: [board('b1'), board('b2')] as never[], edges: [], graphData: {}, activeGraphId: 'root' })
  useUiStore.setState({ activeBoardId: 'b1' })
  useUploadStore.setState({
    helper: { ok: true, engine: 'fbuild', fbuild: true, arduinoCli: false },
    selectedFqbn: 'esp32:esp32:esp32s3', selectedPort: 'COM3', busy: false,
  })
  await useUploadStore.getState().runUpload('// board one sketch')
  expect(uploadSketch).toHaveBeenCalledTimes(1)
  useUiStore.setState({ activeBoardId: 'b2' })
  useUploadStore.setState({ selectedFqbn: 'esp32:esp32:esp32', selectedPort: 'COM9' })
  await useUploadStore.getState().runLastUpload()
  const sent = uploadSketch.mock.calls.slice(1).map((c) => [c[0], c[1], c[2]])
  expect(sent).toEqual([])
})
~~~~

</details>

### R10-01

**Uploading a second board builds it with the first board's flash size and serial route**

- Severity: high
- Verdict: confirmed
- Location: `src/state/upload/uploadStore.ts:1032-1039`

**Trigger.** Two Board nodes. Board 1 is an ESP32-S3 profile with memory.flashMb 16 (an N16R8 devkit) or serialRoute 'native'. Board 2 is an ESP32-S3 with 8 MB flash, or on a UART bridge with serialRoute 'uart'. Make Board 2 active on the Upload tab and press Upload, Upload show, Export Binary or Export PlatformIO.

**Expected.** flashMb and usbCdcOnBoot come from the active board's partition, as CapacityWatcher and the Upload tab do.

**Actual.** Both come from rootGraphNodes, so the first Board node wins. Board 2 is built for Board 1's flash size and USB CDC setting, while selectedFqbn and selectedPort are Board 2's.

**Why.** selectedBoardResolution and controllerSettings both take the first node of type Board in the array given. runUpload passes the whole root graph, as do runShowUpload (1146), exportPlatformio (1278) and exportBinary (1316). CapacityWatcher passes useBoardPartition(activeBoardId), so the capacity check measures a different build from the one flashed. docs/development/patterns/hardware-and-build-diagram.md says anything per board must never read the root nodes. A 16 MB partition table on an 8 MB part does not boot, and a wrong CDC flag leaves Serial silent.

**Verifier.** runUpload (uploadStore.ts:1032-1039), runShowUpload (1146-1151), exportPlatformio (1278-1285) and exportBinary (1316-1321) read flash size and serial route from rootGraphNodes, so the first Board node wins. CapacityWatcher.tsx:80 and 89 use the active board's partition. An active DevKitC-1 on UART was sent flashMb 16 and native USB CDC from board 1.

**Lead read:** holds. uploadStore.ts:1032-1036 reads flash size and serial route from all root nodes, not the active board's partition.

<details><summary>Failing test</summary>

~~~~tsx
// @vitest-environment jsdom
import { it, expect, vi } from 'vitest'

const uploadSketch = vi.fn(async (..._args: unknown[]) => { (_args[3] as (c: string) => void)('Upload complete\n') })
vi.mock('../../../src/utils/backendClient', async (original) => ({
  ...(await original<typeof import('../../../src/utils/backendClient')>()),
  uploadSketch: (...args: unknown[]) => uploadSketch(...args),
  detectChip: vi.fn(async () => null),
}))
import { useUploadStore } from '../../../src/state/upload/uploadStore'
import { useGraphStore } from '../../../src/state/graphStore'
import { useUiStore } from '../../../src/state/uiStore'
import { selectedBoardFlashMb, BOARD_PROFILES } from '../../../src/build/boards/boardProfiles'

const board = (id: string, properties: Record<string, unknown>) => ({
  id, type: 'studioNode', position: { x: 0, y: 0 },
  data: { label: 'Board', nodeType: 'Board', category: 'output', properties, inputs: [], outputs: [] },
})

it('builds the active second board with its own flash size and serial route', async () => {
  const small = BOARD_PROFILES.find((p) => p.id === 'espressif-esp32-s3-devkitc-1')!
  expect(small).toBeTruthy()
  const second = board('b2', { profileId: small.id, serialRoute: 'uart' })
  useGraphStore.setState({
    nodes: [board('b1', { profileId: 'generic-esp32-s3-n16r8-44pin-dual-usbc', serialRoute: 'native' }), second] as never[],
    edges: [], graphData: {}, activeGraphId: 'root',
  })
  expect(selectedBoardFlashMb([second] as never[])).toBeUndefined()
  useUiStore.setState({ activeBoardId: 'b2' })
  useUploadStore.setState({
    helper: { ok: true, engine: 'fbuild', fbuild: true, arduinoCli: false },
    selectedFqbn: 'esp32:esp32:esp32s3', selectedPort: 'COM9', busy: false,
  })
  await useUploadStore.getState().runUpload('// board two')
  expect(uploadSketch).toHaveBeenCalledTimes(1)
  const call = uploadSketch.mock.calls[0]
  expect({ flashMb: call[5], usbCdcOnBoot: call[6] }).toEqual({ flashMb: undefined, usbCdcOnBoot: false })
})
~~~~

</details>

### R08-01

**Show and player builds silently omit relay, buzzer, switch, driver, fan, DFPlayer, DMX fixture and Frame Stream nodes, and the deploy gate passes them**

- Severity: high
- Verdict: confirmed
- Location: `src/utils/displayGeneratorValidation.ts:96-135`

**Trigger.** Root graph: Pattern Collection -> Pattern Slideshow -> LED output, plus Button Input -> Relay Module in1 (or a Music Player with SD card and amplifier, with any of Buzzer, Power Switch, PWM Driver, Darlington Driver, Cooling Fan, DFPlayer, DMX Fixture or Frame Stream wired). Press Upload.

**Expected.** The build either drives the part or the deploy gate refuses with a message naming it, as it does for unsupported LED output wires, displays and Master Speed.

**Actual.** resolveBuildMode picks 'show' or 'player'. No deploy rule mentions these sink types, and neither showGenerator.ts nor playerSketchGenerator.ts emits anything for them, so the upload succeeds with no pinMode or write for the part. The preview still shows the relay or buzzer responding; on the board it never does and the pin floats.

**Why.** These nodes are terminals in TERMINAL_NODE_TYPES and HOT_NODE_TYPES, so generateCpp and the preview keep them. The show and player templates do not walk the root graph: showControlRouting and playerControlGraph only take the engine and LED outputs (plus displays and VU meters) as destinations. findOutputRuntimeIssues, the gate for what a template drops, checks only Master Speed, MatrixOutput runtime ports and control-routing errors. A search of the validators found no other build-mode check covering these node types.

**Verifier.** A slideshow graph resolves to the 'show' build (src/state/upload/buildMode.ts:281-365). The deploy gate (src/utils/validateGraph.ts:1051-1101) returns no error for a button-wired relay, and generateShowSketch emits no pinMode or digitalWrite for its pin, while a normal sketch does. The test covers the relay in a show build; for the other listed sinks and the player build I only found no reference to them in the show and player generators.

**Lead read:** holds for the tested case (button-wired relay in a show build): neither showGenerator.ts nor playerSketchGenerator.ts mentions relay or buzzer parts. The other listed sinks and the player build rest on reading, not a test.

<details><summary>Failing test</summary>

~~~~tsx
import { describe, expect, it } from 'vitest'
import { generateCpp } from '../../../src/codegen/cppGenerator'
import { generateShowSketch } from '../../../src/codegen/showGenerator'
import { findDeployBlockingErrors } from '../../../src/utils/validateGraph'
import { resolveBuildMode } from '../../../src/state/upload/buildMode'
import { NODE_LIBRARY, libraryDefaults } from '../../../src/state/nodeLibrary'
import { FIRST_BUTTON_HANDLE, singleButtonRow } from '../../../src/state/player/buttonBank'

function node(id: string, nodeType: string, properties: Record<string, unknown> = {}) {
  const def = NODE_LIBRARY.find((d) => d.type === nodeType) ?? { label: nodeType, category: 'output', inputs: [], outputs: [] }
  return { id, type: 'studioNode', position: { x: 0, y: 0 }, data: {
    label: def.label, nodeType, category: def.category,
    properties: { ...libraryDefaults(nodeType), ...properties }, inputs: def.inputs, outputs: def.outputs,
  } } as any
}
const edge = (s: string, sh: string, t: string, th: string) =>
  ({ id: `${s}-${sh}-${t}-${th}`, source: s, sourceHandle: sh, target: t, targetHandle: th }) as any

const DRIVES = /pinMode\(\s*13\b|digitalWrite\(\s*13\b/

describe('R08-01 show build drops a wired relay', () => {
  it('either drives the relay or refuses to upload', () => {
    const groups = { g0: { nodes: [node('sc', 'SolidColor'), node('go', 'GroupOutput')], edges: [edge('sc', 'frame', 'go', 'frame')] } } as any
    const button = node('btn', 'ButtonBank', { buttons: singleButtonRow(4) })
    const relay = node('relay', 'RelayOutput', { in1Pin: 13 })
    const nodes = [
      node('board', 'Board', { profileId: 'espressif-esp32-s3-devkitc-1' }),
      node('pc', 'PatternCollection', { patternIds: ['g0'] }),
      node('pm', 'PatternSlideshow'),
      node('out', 'MatrixOutput', { width: 8, height: 8, dataPin: 5 }),
      button, relay,
    ]
    const edges = [
      edge('pc', 'patternset', 'pm', 'patternset'),
      edge('pm', 'frame', 'out', 'frame'),
      edge('btn', FIRST_BUTTON_HANDLE, 'relay', relay.data.inputs[0].id),
    ]
    // Control: the same button and relay in a normal sketch are driven.
    expect(generateCpp([button, relay], [edges[2]])).toMatch(DRIVES)
    expect(resolveBuildMode(nodes, edges).mode).toBe('show')
    const errors = findDeployBlockingErrors(nodes, edges, 'esp32:esp32:esp32s3', undefined, groups)
    const sketch = generateShowSketch(nodes, edges, groups)
    const drives = DRIVES.test(sketch)
    const refuses = errors.some((e) => /relay/i.test(e))
    expect({ errors, handled: drives || refuses }).toEqual({ errors: [], handled: true })
  })
})
~~~~

</details>

### S25-02

**Bluetooth Music Player passes the classic-ESP32 gate on Nano ESP32, LOLIN S2 Mini and LOLIN C3 Mini, so the build fails**

- Severity: high
- Verdict: confirmed
- Location: `src/utils/partValidation.ts:1195-1204`

**Trigger.** Set a Music Player's Music Source to Bluetooth, fit an I2S amplifier, and choose Arduino Nano ESP32, LOLIN S2 Mini or LOLIN C3 Mini.

**Expected.** The deploy error 'Bluetooth music needs a classic ESP32', since none of these S3, S2 and C3 boards has Bluetooth Classic.

**Actual.** No error. The player sketch that includes BluetoothA2DPSink is sent to compile for a chip without Bluetooth Classic and fails.

**Why.** The gate relies on isClassicEsp32Fqbn (state/audio/audioOutput.ts:19-22), which treats any esp32:esp32: id as classic unless it contains esp32s3, s2, c3, c6 or h2. The ids nano_nora, lolin_s2_mini and lolin_c3_mini (and the upload list's lolin_s3) contain none of those substrings. All three named ids are compatibleFqbns of shipped board profiles in build/boards/boardProfiles.ts. The same function's doc comment says only the classic ESP32 qualifies.

**Verifier.** bluetoothPlayerValidationIssues relies on isClassicEsp32Fqbn (src/utils/partValidation.ts:1195), which accepts any esp32:esp32: id not containing the literal chip string esp32s3, esp32s2, esp32c3 and so on (src/state/audio/audioOutput.ts:19-22). nano_nora, lolin_s2_mini and lolin_c3_mini are selectable boards (src/state/upload/uploadStore.ts:121-141) and pass as classic ESP32, although none has Bluetooth Classic.

**Lead read:** holds. audioOutput.ts:19-22 treats any esp32:esp32 id without a literal chip string as classic, so nano_nora, lolin_s2_mini and lolin_c3_mini pass.

<details><summary>Failing test</summary>

~~~~tsx
import { describe, expect, it } from 'vitest'
import { findBluetoothPlayerErrors } from '../../../src/utils/validateGraph'

const node = (id: string, nodeType: string, properties: Record<string, unknown> = {}) =>
  ({ id, type: 'studioNode', position: { x: 0, y: 0 }, data: { label: nodeType, nodeType, category: 'x', properties, inputs: [], outputs: [] } }) as any
const nodes = [
  node('pm', 'PatternMaster', { musicSource: 'Bluetooth' }),
  node('amp', 'Amplifier', { partId: 'max98357a-i2s-amp' }),
  node('out', 'MatrixOutput', { width: 8, height: 8, dataPin: 5 }),
]
const edges = [{ id: 'e', source: 'pm', sourceHandle: 'frame', target: 'out', targetHandle: 'frame' }] as any

describe('S25-02 Bluetooth needs a classic ESP32', () => {
  it.each(['esp32:esp32:nano_nora', 'esp32:esp32:lolin_s2_mini', 'esp32:esp32:lolin_c3_mini'])('refuses %s', (fqbn) => {
    expect(findBluetoothPlayerErrors(nodes, edges, 'esp32:esp32:esp32s3').join()).toMatch(/classic ESP32/)
    expect(findBluetoothPlayerErrors(nodes, edges, fqbn).join()).toMatch(/classic ESP32/)
  })
})
~~~~

</details>

### S26-03

**Starting a live stream pulses DTR/RTS and resets the board, leaving a native-USB ESP32-S3 in download mode**

- Severity: high
- Verdict: plausible
- Location: `backend/streaming.py:160-164`
- Also reported as: R10-05

**Trigger.** Flash the Adalight receiver to an ESP32-S3 over its native USB-Serial/JTAG port (CDC on boot), then start live streaming on that port under Windows.

**Expected.** The port opens with DTR and RTS clear, the running receiver is not reset, and frames appear on the LEDs.

**Actual.** serial.Serial(port, baud, ...) opens at once with both lines asserted and only then clears them. The pulse resets the board, and on native USB it enters ROM download mode, so every streamed frame is discarded while the helper reports the stream as running.

**Why.** firmware.serial_monitor (lines 1807-1826) and _serial_send configure dtr/rts on an unopened port because clearing them after opening is too late, and record this exact download-mode failure on an S3. stream_start still uses the open-then-clear order, despite its comment saying it avoids pulsing the reset lines. On a classic ESP32 with an auto-reset bridge the same order also reboots the board.

**Verifier.** streaming.py:160-164 calls serial.Serial(port, ...), which opens at once with DTR/RTS asserted, and clears them only afterwards; the test records (True, True). The repo itself records that this pattern put an ESP32-S3 native USB board into download mode (firmware.py:1804-1816, 1248-1252). The S3 stream passes in beta-support-matrix.md do not name the USB socket, so they do not refute the native-USB case; the hardware effect was not reproduced here.

**Lead read:** code order holds (streaming.py:160-164 opens, then clears DTR/RTS). The reset and download-mode effect needs a board, so plausible, not confirmed.

<details><summary>Failing test</summary>

~~~~python
import sys
from pathlib import Path

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parents[3] / "backend"))

import serial  # noqa: E402
import streaming  # noqa: E402


class FakeSerial:
    instances = []

    def __init__(self, port=None, baud=None, timeout=0, write_timeout=None):
        self.port, self.baudrate = port, baud
        self.timeout, self.write_timeout = timeout, write_timeout
        self.dtr = self.rts = True
        self.at_open = None
        self.is_open = False
        type(self).instances.append(self)
        if port is not None:
            self.open()

    def open(self):
        self.is_open = True
        self.at_open = (self.dtr, self.rts)

    def close(self):
        self.is_open = False


def test_stream_start_opens_with_dtr_and_rts_clear(monkeypatch):
    FakeSerial.instances = []
    monkeypatch.setattr(serial, "Serial", FakeSerial)
    monkeypatch.setattr(streaming, "_stream_serial", None)
    monkeypatch.setattr(streaming, "_stream_port", None)
    monkeypatch.setattr(streaming, "_stream_baud", 0)
    monkeypatch.setattr(streaming, "_ensure_stream_reaper_locked", lambda: None)
    streaming.stream_start({"port": "COM7", "baud": 115200})
    assert FakeSerial.instances[0].at_open == (False, False)
~~~~

</details>

### S19-01

**PCM1802 line-in on ESP32-S3 captures 24-bit I2S data as 32-bit words, so levels and spectrum are garbage**

- Severity: high
- Verdict: plausible
- Location: `src/codegen/audio/audioEngineCpp.ts:621-683`

**Trigger.** Board ESP32-S3 (core 3 / IDF 5), LineInput (PCM1802) feeding the audio nodes, any audio-reactive pattern to the LED output; upload the sketch.

**Expected.** Each int32_t read holds one channel's sample, so _raw[i*2] is left, _raw[i*2+1] is right, and >> 16 gives the top 16 bits.

**Actual.** The adapter configures I2S_DATA_BIT_WIDTH_24BIT. IDF 5 delivers 24-bit data as 3 bytes per sample (6 bytes per stereo frame), but the code reads it as int32_t pairs and computes frames = bytes / 8. Words straddle samples and channels, so the audio values are noise-like.

**Why.** Line 621 selects a 24-bit data width for the std-mode RX channel. The read at lines 669-701 treats the returned bytes as 32-bit left/right words. The linked IDF 5.5 driver (i2s_get_buf_size in libesp_driver_i2s.a) computes bytes per frame as ((data_bit_width+7)/8) * active slots, which is 6 here, not 8. The IDF header i2s_std.h also requires an MCLK multiple divisible by 3 (for example 384) with 24-bit data, while line 628 sets 256.

**Verifier.** src/codegen/audio/audioEngineCpp.ts:621 configures I2S_DATA_BIT_WIDTH_24BIT, while the read at :674-681 treats the buffer as int32_t pairs with frames = bytes / 8. Disassembling i2s_get_buf_size in the installed esp32s3 core 3.3.12 libesp_driver_i2s.a shows (data_bit_width + 7) >> 3 = 3 bytes per sample, so words straddle samples and channels. The existing test (cppGenerator.test.ts:4450) pins the >> 16 reads but not the width, and no guard or later step repacks the data. The test encodes the disassembled library rule; the audible result was not run on hardware.

**Lead read:** the 24-bit width (audioEngineCpp.ts:621) and the 8-bytes-per-frame read (:677) are as stated. That IDF 5 packs 24-bit samples in 3 bytes rests on the verifier's reading of the installed driver library, not on a run, so plausible.

<details><summary>Failing test</summary>

~~~~tsx
import { describe, expect, it } from 'vitest'
import { generateCpp } from '../../../src/codegen/cppGenerator'
import type { StudioEdge, StudioNode } from '../../../src/state/graphStore'

const node = (id: string, nodeType: string, category: string, properties: Record<string, unknown> = {}) =>
  ({ id, type: 'studioNode', position: { x: 0, y: 0 },
    data: { label: nodeType, nodeType, category, properties, inputs: [], outputs: [] } }) as unknown as StudioNode
const edge = (id: string, source: string, target: string, sourceHandle: string, targetHandle: string) =>
  ({ id, source, target, sourceHandle, targetHandle }) as unknown as StudioEdge

describe('S19-01 PCM1802 DMA sample width on ESP32-S3', () => {
  it('reads elements the same size as the samples IDF 5 writes', () => {
    const cpp = generateCpp([
      node('board', 'Board', 'hardware', { profileId: 'espressif-esp32-s3-devkitc-1' }),
      node('li', 'LineInput', 'hardware', { i2sMclk: 15, i2sBclk: 16, i2sLrclk: 17, i2sDout: 18, channel: 'Both', gain: 1 }),
      node('audio', 'Audio', 'input', { sourceId: 'li' }),
      node('fft', 'FFTAnalyzer', 'audio'),
      node('bp', 'BassPulse', 'pattern'),
      node('out', 'MatrixOutput', 'output', { width: 8, height: 8, chipset: 'WS2812B', colorOrder: 'GRB', dataPin: 5 }),
    ], [
      edge('e0', 'audio', 'fft', 'audio', 'audio'),
      edge('e1', 'fft', 'bp', 'bass', 'bass'),
      edge('e2', 'bp', 'out', 'frame', 'frame'),
    ])
    const adapter = cpp.slice(cpp.indexOf('class StudioPcm1802Input'))
    const width = Number(adapter.match(/I2S_DATA_BIT_WIDTH_(\d+)BIT/)![1])
    const element = Number(adapter.match(/int(\d+)_t _raw\[/)![1]) / 8
    // esp32s3 libesp_driver_i2s.a (core 3.3.12) i2s_get_buf_size: (data_bit_width + 7) >> 3 bytes per sample.
    const dmaBytesPerSample = (width + 7) >> 3
    expect(adapter).toContain('_raw[i * 2 + 1] >> 16')
    expect(dmaBytesPerSample).toBe(element)
  })
})
~~~~

</details>

### R10-02

**An fbuild upload that succeeds after a port-busy retry is shown as failed**

- Severity: medium
- Verdict: confirmed
- Location: `backend/firmware.py:1104-1123`

**Trigger.** fbuild engine, ESP32 board. The port is briefly held on the first deploy (output contains 'Access is denied' or 'port is busy'); the second attempt succeeds. The same applies to the player flash in a show upload.

**Expected.** Status Done, flashed link and stream-receiver records updated.

**Actual.** The failed attempt's '[&lt;label> · upload exit code: 1 · ...]' line stays in the log. parseStatus matches 'exit code: [1-9]' before it looks for success, so the run settles on an error although 'Upload complete.' was printed.

**Why.** The retry loop calls toolchain._run_phase directly, and _run_phase always yields the exit-code line for a non-cancelled run (toolchain.py 2690). uploadStore.ts line 338 treats any non-zero exit code anywhere in the log as failure, and settledStatus returns that error before testing the success regex. The success-only steps (node labels, recordFlashedLink, stream receiver record) are then skipped and the console reports a failure.

**Verifier.** The retry loop at firmware.py:1104-1123 lets each failed attempt's exit line from _run_phase (toolchain.py, '[label exit code: N') stay in the stream. parseStatus matches 'exit code: [1-9]' (uploadStore.ts:341) before looking for success, so settledStatus returns error and the flashed-link and receiver records are skipped.

<details><summary>Failing test</summary>

~~~~tsx
import { settledStatus, UPLOAD_SUCCESS } from '../../../src/state/upload/uploadStore'

test('an upload that succeeds after a port-busy retry settles as done', () => {
  const log = [
    '\n=== Sketch · upload ===\n$ fbuild deploy -e esp32_s3 -p COM5 --skip-build --no-timestamp\n',
    "Could not open COM5: PermissionError(13, 'Access is denied.')\n",
    '[Sketch · upload exit code: 1 · 2s]\n',
    '  [retry] COM5 looked busy (still releasing from a previous flash?) — retrying in 2s…\n',
    '\n=== Sketch · upload ===\n$ fbuild deploy -e esp32_s3 -p COM5 --skip-build --no-timestamp\n',
    '[Sketch · upload exit code: 0 · 9s]\n',
    '  [time] total 1m 04s\n',
    '\nUpload complete.\n',
  ].join('')
  expect(settledStatus(log, UPLOAD_SUCCESS).phase).toBe('done')
})
~~~~

</details>

### S26-02

**Rechecking an unchanged over-capacity design on fbuild reports 'Compile failed' with no sizes instead of 'too large'**

- Severity: medium
- Verdict: confirmed
- Location: `backend/firmware.py:2045-2054`

**Trigger.** fbuild engine, a design that links but exceeds the board (the Uno case). Run the capacity check once, then run it again without changing the sketch, so fbuild relinks nothing and prints no 'Flash:'/'RAM:' line.

**Expected.** The second check says 'Design is too large for this board' with the same percentages as the first.

**Actual.** overflow is false, flash and ram are null, and error is 'Compile failed — see helper log'.

**Why.** _compile_upload_fbuild reads the size cache itself, finds the image over capacity and returns -1 before collect runs, so `cached` stays empty. compile_check applies the cache only when rc == 0, and there is no linker overflow text to estimate from. The message _overflow_message emits for a measured overflow ('it does not fit:' and 'won't fit on this board') matches none of _OVERFLOW_MARKERS, so _looks_like_overflow is false too.

**Verifier.** On an unchanged rebuild the cached sizes trip _over_capacity and _compile_upload_fbuild returns at firmware.py:1039-1045 before collect() fills `cached`. compile_check (firmware.py:2033-2057) then has no sizes and no linker text, the log's 'does not fit' wording matches no _OVERFLOW_MARKERS entry, and it answers 'Compile failed'.

<details><summary>Failing test</summary>

~~~~python
import json
import sys
from pathlib import Path

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parents[3] / "backend"))

import firmware  # noqa: E402
import toolchain  # noqa: E402


def _stub_fbuild(monkeypatch):
    monkeypatch.setattr(toolchain, "_FBUILD_BIN", "fbuild")
    monkeypatch.setattr(toolchain, "_ARDUINO_CLI", None)
    monkeypatch.setattr(toolchain, "_active_engine", lambda: "fbuild")
    monkeypatch.setattr(toolchain, "_build_space_shortfall", lambda: None)
    monkeypatch.setattr(toolchain, "_write_fbuild_main", lambda *a, **k: None)
    monkeypatch.setattr(toolchain, "_stop_fbuild_daemon", lambda: None)

    def project():
        yield from ()

    monkeypatch.setattr(toolchain, "_ensure_fbuild_project", project)


def test_recheck_of_over_capacity_design_still_says_too_large(monkeypatch, tmp_path):
    _stub_fbuild(monkeypatch)
    fqbn = "arduino:avr:uno"
    monkeypatch.setattr(toolchain, "_FBUILD_PROJECT_DIR", tmp_path)
    env = toolchain._fbuild_env_for_fqbn(fqbn, None, False)
    cache = tmp_path / ".fbuild" / "build" / env / "release"
    cache.mkdir(parents=True)
    (cache / firmware._FBUILD_SIZE_CACHE).write_text(json.dumps({"size_info": {
        "total_flash": 43663, "max_flash": 32256, "total_ram": 900, "max_ram": 2048}}))

    def run_phase(label, args, sink=None, cwd=None, tool_env=None):
        line = "build succeeded in 0.4s\n"
        sink.append(line)
        yield line
        return 0

    monkeypatch.setattr(toolchain, "_run_phase", run_phase)
    response = firmware.compile_check({"ino": "void setup(){}", "fqbn": fqbn})
    data = json.loads(response.body)
    assert (data["overflow"], data["error"], data["flash"] is not None) == (
        True, "Design is too large for this board", True), data
~~~~

</details>

### R10-04

**Cancel during a board support install or update is ignored and the install carries on**

- Severity: medium
- Verdict: confirmed
- Location: `backend/toolchain.py:2882-2891`

**Trigger.** arduino-cli engine. Press 'Install board support', then press Cancel while the 'register board URL' or 'update index' phase is running. In core_upgrade, press Cancel during any phase when more phases follow (for example 'Update all').

**Expected.** Cancel stops the whole install or update.

**Actual.** Only the current phase is killed. The following phases run: the core is installed or the remaining cores are upgraded, and a successful install ends as '&lt;core> installed'.

**Why.** Neither stream() is wrapped in _with_build_run, so each _run_phase call gets its own cancel token. core_install overwrites rc from 'update index' with the install's rc without testing for _BUILD_CANCELLED. core_upgrade also records a cancelled upgrade as a failed core and moves on to the next one (lines 2980-2998). The browser shows Cancelling while the multi-hundred-megabyte download proceeds.

**Verifier.** core_install and core_upgrade's stream() are not one build run, so each _run_phase gets its own cancel flag, and the register-URL and update-index results are ignored (toolchain.py:2882-2891). The test cancels during update-index and `core install` still launches; the deploy popup offers Cancel while busy (MatrixOutputDeployPopup.tsx:989-998).

<details><summary>Failing test</summary>

~~~~python
import asyncio
import io
import sys
from pathlib import Path

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parents[3] / "backend"))

import toolchain  # noqa: E402


def test_cancel_during_update_index_stops_the_install(monkeypatch):
    launched = []

    class Proc:
        returncode = 0

        def __init__(self, args, **_kwargs):
            launched.append(" ".join(args))
            self.stdout = io.BytesIO()
            if "update-index" in args:
                assert toolchain._cancel_active_build() is True
                self.returncode = -9

        def poll(self):
            return self.returncode

        def wait(self, timeout=None):
            return self.returncode

    def library():
        yield from ()
        return 0

    monkeypatch.setattr(toolchain.subprocess, "Popen", Proc)
    monkeypatch.setattr(toolchain, "_iter_stream_lines", lambda _s: iter(()))
    monkeypatch.setattr(toolchain, "_kill_tool", lambda *a: None)
    monkeypatch.setattr(toolchain, "_ARDUINO_CLI", "arduino-cli")
    monkeypatch.setattr(toolchain, "_ARDUINO_BASE", ["arduino-cli"])
    monkeypatch.setattr(toolchain, "_core_install_space_shortfall", lambda _c: None)
    monkeypatch.setattr(toolchain, "_ensure_arduino_fastled_lib", library)

    response = toolchain.core_install({"core": "esp32:esp32"})

    async def drain():
        return [chunk async for chunk in response.body_iterator]

    log = "".join(asyncio.run(drain()))
    assert not [c for c in launched if "core install" in c], log
~~~~

</details>

### S26-05

**Closing the desktop window during a build asks twice, and answering No the second time leaves the app running with no window**

- Severity: medium
- Verdict: confirmed
- Location: `desktop/launcher.py:620-622`
- Also reported as: R10-03

**Trigger.** Windows desktop app: start a build or upload, click the window's close button, answer Yes to 'Close anyway?', then answer No when the question appears again.

**Expected.** One question. Yes closes the app; No keeps a visible window.

**Actual.** After Yes, SaveBeforeClose hides the window and later calls window.destroy(). That re-raises FormClosing, so _allow_close asks again while the build is still running. No cancels the close and the window stays hidden, with the helper still running.

**Why.** The closing handler is `_allow_close(...) and saving.allow_close()`, and _allow_close is evaluated first on every close, including the programmatic one from SaveBeforeClose.finish. pywebview 6.2.1's winforms destroy_window calls Form.Close(), and on_closing calls closing.set() and honours a False result by cancelling. finish() has already hidden the window and does not show it again.

**Verifier.** SaveBeforeClose.finish hides the window and calls destroy() (launcher.py:398-409), which is Form.Close and raises FormClosing again (webview winforms.py on_closing), so the lambda at launcher.py:621-622 asks a second time while the run is still active; No leaves the window hidden. Relaunching the app would show it again through desktop_focus (launcher.py:614), which is only an unobvious workaround.

<details><summary>Failing test</summary>

~~~~python
import sys
from pathlib import Path

sys.dont_write_bytecode = True
ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "backend"))

from desktop import launcher  # noqa: E402


class Window:
    def __init__(self):
        self.handler = None
        self.hidden = False
        self.closed = False

    def hide(self):
        self.hidden = True

    def evaluate_js(self, _script):
        return True

    def destroy(self):
        if self.handler():
            self.closed = True


def test_closing_during_a_build_asks_once_and_closes():
    window = Window()
    saving = launcher.SaveBeforeClose(window, interval=0)
    saving._started = True
    answers = [True, False]
    asked = []

    def ask():
        asked.append(True)
        return answers[len(asked) - 1]

    window.handler = lambda: launcher._allow_close(lambda: True, ask) and saving.allow_close()
    assert window.handler() is False
    saving.finish()
    assert (len(asked), window.closed, window.hidden and not window.closed) == (1, True, False)
~~~~

</details>

### S28-01

**Beat Phase stays locked to a too-long beat interval for good, so Phase and Bar saw over only a fraction of their range**

- Severity: medium
- Verdict: confirmed
- Location: `src/audio/beatPhase.ts:49-52`

**Trigger.** Beat Phase with a wired Beat (Beat Detect or a button). The first two beats arrive 2.0 s apart (a sparse intro or a pause; anything from about 1 s to 3 s), then beats arrive steadily every 0.5 s (120 BPM).

**Expected.** The measured interval adapts to the steady 0.5 s beat, and Phase runs from 0 to 1 between beats.

**Actual.** The interval is set to 2.0 s by the first pair. Every later gap of 0.5 s is below interval * 0.5 and is discarded (gap = -1), while lastBeat still moves to each beat, so no later gap can ever qualify. Phase climbs only to 0.25 and snaps to 0, and Bar is wrong in the same way, until the node is reset or beats pause for at least 1 s.

**Why.** On the second beat, gap = 2.0 lies inside 60/300 to 60/20 s, so interval = 2.0. On each following beat line 49 turns any gap under half the interval into -1, so line 50 rejects it. Line 54 then sets lastBeat = now, so the rejected beats never add up to a longer gap. The documented intent is that a single flam or stray offbeat leaves the tempo alone, not that a steady faster beat is ignored for good. The firmware twin (beatPhaseLines in src/nodes/audio/codegen.ts) has the same rule, so the board locks up too.

**Verifier.** Once interval is 2.0 s, every 0.5 s gap is below interval * 0.5 and becomes -1, while lastBeat still advances (src/audio/beatPhase.ts:49-56), so the interval can never recover while the beats continue. The documented intent of `shortest` covers a flam or stray beat, not a permanent lock. The firmware twin has the same rule (src/nodes/audio/codegen.ts, beatPhaseLines).

<details><summary>Failing test</summary>

~~~~tsx
import { describe, expect, it } from 'vitest'
import { beatPhaseStep, type BeatPhaseState } from '../../../src/audio/beatPhase'

describe('S28-01 Beat Phase after a long first gap', () => {
  it('adapts to a steady 120 BPM and sweeps the whole beat', () => {
    let state: BeatPhaseState | undefined
    const beats = new Set([0, 200])
    for (let k = 250; k <= 3000; k += 50) beats.add(k)
    let maxLate = 0
    for (let tick = 0; tick <= 3000; tick++) {
      state = beatPhaseStep(state, tick / 100, 120, beats.has(tick))
      if (tick > 2500) maxLate = Math.max(maxLate, state.phase)
    }
    expect(state!.interval).toBeCloseTo(0.5, 1)
    expect(maxLate).toBeGreaterThan(0.9)
  })
})
~~~~

</details>

### S24-01

**Touch screen widget values sent over a board link are never held, so a restarted sender snaps the other board back to the widget's start value**

- Severity: medium
- Verdict: confirmed
- Location: `src/build/boardLinks.ts:142-142`

**Trigger.** Two boards. A Touch Screen on board 1 has a Slider (or Toggle) widget whose output is wired to a node on board 2, for example a Brightness input. Move the slider away from its start value, then reset or reflash board 1 while board 2 stays powered.

**Expected.** The frame entry carries hold: true. Board 2 keeps the value it has until the restarted sender moves the widget, as the BoardLinkFrameEntry.hold comment states for 'a screen widget'.

**Actual.** No Touch widget slot ever gets hold. Board 2 immediately takes board 1's start value.

**Why.** boardLinkSlotHolds returns `parseDisplayWidgetPortId(handle) !== null && !isMomentaryBoolSource(source, handle, [])` for a TouchInput. isMomentaryBoolSource, for any TouchInput widget handle, returns `!nodes.some(...)`, which is always true for the empty array passed here, whatever the widget type or data type. The hold expression is therefore always false. boardPartition.ts line 525 then omits hold, and heldStores in espNowLinkCpp.ts never holds the value.

**Verifier.** boardLinks.ts:142 asks isMomentaryBoolSource(source, handle, []), and with an empty node list the TouchInput branch at boardLinks.ts:325-330 returns true for every widget, so no Touch slot can be held. boardPartition.ts:525 then omits hold, and espNowLinkCpp.ts:704 stores only held entries, contrary to the 'a screen widget' contract on BoardLinkFrameEntry.hold. The existing tests pin only the encoder and Web Remote cases; the test fails on both the predicate and the frame table.

<details><summary>Failing test</summary>

~~~~tsx
import { describe, expect, it } from 'vitest'
import type { StudioEdge, StudioNode } from '../../../src/state/graphStore'
import { boardLinkSchema } from '../../../src/build/boardPartition'
import { boardLinkSlotHolds } from '../../../src/build/boardLinks'

const node = (id: string, nodeType: string, properties: Record<string, unknown> = {}, outputs: unknown[] = []) => ({
  id, type: 'studioNode', position: { x: 0, y: 0 },
  data: { label: nodeType, nodeType, category: 'input', properties, inputs: [], outputs },
}) as unknown as StudioNode

describe('S24-01: a touch slider sent over a board link', () => {
  const touch = node('touch', 'TouchInput', { boardId: 'board-2' }, [{ id: 'widget:w1:out', dataType: 'float' }])

  it('is a hand-set value, so it is held', () => {
    expect(boardLinkSlotHolds(touch, 'widget:w1:out')).toBe(true)
  })

  it('carries hold in the sender frame table', () => {
    const nodes = [node('board-root', 'Board'), node('board-2', 'Board'), node('player', 'PatternMaster'),
      node('leds', 'MatrixOutput'), touch]
    const edges = [
      { id: 'a', source: 'player', sourceHandle: 'frame', target: 'leds', targetHandle: 'frame' },
      { id: 'b', source: 'touch', sourceHandle: 'widget:w1:out', target: 'player', targetHandle: 'volume' },
    ] as StudioEdge[]
    const schema = boardLinkSchema(nodes, edges)
    expect(schema.slots.map((slot) => slot.sourceNodeId)).toEqual(['touch'])
    const table = Object.values(schema.slots[0].link!.frames).flat()
    expect(table[0]).toMatchObject({ kind: 'float', hold: true })
  })
})
~~~~

</details>

### S24-02

**The connection schedule and its CSV give a Joystick (and most other powered parts) no supply wire, only signals and ground**

- Severity: medium
- Verdict: confirmed
- Location: `src/build/buildExports.ts:341-389`

**Trigger.** Add a Joystick to the Build Diagram on any board (same for an I2C OLED, a relay module or a generic sensor), then read the Connection schedule print sheet or export the connections CSV.

**Expected.** A power row from the controller rail to the part's supply pad, as the diagram draws it. The hardware pattern doc says that for a Potentiometer and a Joystick's axes 'the connection table's power row follows the same fact' (facts.supplyVoltage).

**Actual.** The Joystick's rows are the VRX, VRY and SW signals plus 'Common ground reference'. There is no 3V3 or 5V row.

**Why.** buildConnectionRows adds a power row only for the kinds pot-input, mic-input, rtc-input, amplifier, line-input and sd-card (lamps are handled separately). joystick-input matches no branch, although hardwareManifest computes its supplyVoltage with potSupplyVolts and physicalDiagramLayout.peripheralPowerNet draws a supply wire for it. A user wiring from the printed schedule leaves the part unpowered.

**Verifier.** buildExports.ts:341-389 adds power rows only for pot, mic, RTC, amplifier, line input and SD card, plus lamps, so a JoystickInput gets GPIO4/5/6 and GND rows with no 3V3 row. Its manifest item carries supplyVoltage (hardwareManifest.ts:2009) and the hardware pattern doc says the connection table's power row follows that fact for a Joystick's axes. These rows feed both the print sheet and the CSV (BuildDiagramWorkspace.tsx:476).

<details><summary>Failing test</summary>

~~~~tsx
import { describe, expect, it } from 'vitest'
import type { StudioNode } from '../../../src/state/graphStore'
import { boardProfileById } from '../../../src/build/boards/boardProfiles'
import { buildConnectionRows } from '../../../src/build/buildExports'
import { ensureBuildProfile } from '../../../src/build/buildProfile'
import { buildHardwareManifest } from '../../../src/build/hardwareManifest'
import { calculateElectricalPlan } from '../../../src/build/power/electricalPlan'

const node = (id: string, nodeType: string, properties: Record<string, unknown> = {}) => ({
  id, type: 'studioNode', position: { x: 0, y: 0 },
  data: { label: nodeType, nodeType, category: 'input', properties, inputs: [], outputs: [] },
}) as unknown as StudioNode

describe('S24-02: connection schedule for a joystick', () => {
  it('has a supply row beside the signals and ground', () => {
    const board = boardProfileById('espressif-esp32-s3-devkitc-1')
    const manifest = buildHardwareManifest([node('joy', 'JoystickInput', { xPin: 4, yPin: 5, swPin: 6 })], [], 'esp32:esp32:esp32s3')
    const item = manifest.primaryItems.find((entry) => entry.kind === 'joystick-input')!
    expect(item.facts.supplyVoltage).toBe(3.3)
    const plan = calculateElectricalPlan(manifest, ensureBuildProfile({ version: 1 }), board)
    const rows = buildConnectionRows(manifest.primaryItems, plan, board).filter((row) => row.to === item.title)
    expect(rows.map((row) => row.toTerminal)).toContain('GND')
    expect(rows.map((row) => row.fromTerminal)).toContain('3V3')
  })
})
~~~~

</details>

### S24-03

**The power cap voltage ignores a 5 V Stereo VU Meter beside a 12 V LED output, so the cap is written at 12 V instead of the lowest LED rail**

- Severity: medium (reported as low)
- Verdict: confirmed
- Location: `src/build/controllerSettings.ts:131-140`

**Trigger.** Board with Power limit on and a hand-set milliamps value, one 12 V LED output (for example a WS2815 strip) and a Stereo VU Meter (5 V WS2812B).

**Expected.** controller volts is 5, the lowest LED rail ('Mixed voltages take the lowest'), as it is when the second 5 V load is a second LED output.

**Actual.** volts is 12. The sketch emits FastLED.setMaxPowerInVoltsAndMilliamps(12, mA), a wattage budget 2.4 times the 5 V figure, and the limiter covers the VU rails with it.

**Why.** outputVolts filters only MatrixOutput nodes. ledLoads in build/power/powerCap.ts counts a StereoVuMeter as a 5 V LED load, and cppGenerator applies the single global limiter to the matrix and both VU rails together. The rule the comment states, dim earliest to protect the supply, is therefore not applied when the only 5 V load is the VU meter.

**Verifier.** controllerSettings.ts:131-140 takes the minimum voltage over MatrixOutput nodes only, while ledLoads (powerCap.ts:42-45) counts a Stereo VU Meter as a 5 V load under the same cap. With a WS2815 output the sketch emits setMaxPowerInVoltsAndMilliamps(12, 4000), 2.4 times the lowest-rail budget. Raised from low because the error is in the unsafe power direction, though it needs mixed rails and a hand-set cap.

<details><summary>Failing test</summary>

~~~~tsx
import { describe, expect, it } from 'vitest'
import type { StudioNode } from '../../../src/state/graphStore'
import { controllerSettings } from '../../../src/build/controllerSettings'
import { ledLoads } from '../../../src/build/power/powerCap'
import { powerLimitSetupCpp } from '../../../src/codegen/output/powerLimitCpp'

const node = (id: string, nodeType: string, properties: Record<string, unknown> = {}) => ({
  id, type: 'studioNode', position: { x: 0, y: 0 },
  data: { label: nodeType, nodeType, category: 'output', properties, inputs: [], outputs: [] },
}) as unknown as StudioNode

describe('S24-03: cap voltage with a 5 V VU meter beside a 12 V output', () => {
  it('uses the lowest LED rail', () => {
    const nodes = [
      node('board', 'Board', { powerLimit: true, milliamps: 4000 }),
      node('out', 'MatrixOutput', { form: 'strip', ledCount: 60, chipset: 'WS2815', dataPin: 14 }),
      node('vu', 'StereoVuMeter', {}),
    ]
    expect(ledLoads(nodes).map((load) => load.volts).sort((a, b) => a - b)).toEqual([5, 12])
    const settings = controllerSettings(nodes)
    expect(powerLimitSetupCpp(nodes, settings.volts, settings.milliamps).join('\n'))
      .toContain('setMaxPowerInVoltsAndMilliamps(5, 4000)')
  })
})
~~~~

</details>

### S23-02

**Battery runtime multiplies all rails' current by the first output's voltage**

- Severity: medium
- Verdict: confirmed
- Location: `src/build/power/batteryPlan.ts:213-220`

**Trigger.** A battery pack with LED rail converters and two LED outputs at different voltages, the 5 V output first in the graph (for example 5 V drawing 1 A and 12 V drawing 10 A at full white).

**Expected.** Output watts are the sum of each output's current times its own voltage (125 W in the example), and the runtime and the under-2-hour warning follow from that.

**Actual.** totals.designCurrentMa (11 A, summed across rails) is multiplied by totals.nominalVoltage, which is the first output's 5 V, giving 55 W. The stated 'at most about X h' is about 2.3 times too long and the battery-discharge-rate warning can be missed; limitedRuntimeHours has the same error.

**Why.** electricalPlan.ts sets totals.nominalVoltage to outputPlans[0].nominalVoltage and totals.designCurrentMa to the plain sum of every output's current. The same file notes that 5 V and 12 V zones are not the same watt per amp and sums wattage per zone for supplies, but batteryPlan does not. Mixed rails on one battery are a supported plan, since railConverterFor picks a converter per output voltage.

**Verifier.** electricalPlan.ts:1223-1224 sums current across rails but takes nominalVoltage from the first output, and batteryPlan.ts:213-218 multiplies the two, so swapping the output order changes runtime from 2.65 h to 1.11 h and can drop the under-2-hour warning. A clean mixed-rail battery plan needs a downloaded 12 V rail converter, since bundled converters make only 5 V; with bundled parts the 12 V output is blocked (electricalPlan.ts:1101-1108) but the wrong runtime is still computed.

<details><summary>Failing test</summary>

~~~~tsx
import { afterEach, describe, expect, it } from 'vitest'
import type { StudioNode } from '../../../src/state/graphStore'
import { boardProfileById } from '../../../src/build/boards/boardProfiles'
import { ensureBuildProfile } from '../../../src/build/buildProfile'
import { buildHardwareManifest } from '../../../src/build/hardwareManifest'
import { calculateElectricalPlan } from '../../../src/build/power/electricalPlan'
import { PART_CATALOGUE, registerParts, resetRegisteredPartsForTests } from '../../../src/build/parts/partCatalogue'
import type { PartManifest } from '../../../src/build/parts/manifest/partManifest'

const node = (id: string, nodeType: string, properties: Record<string, unknown> = {}) => ({
  id, type: 'studioNode', position: { x: 0, y: 0 },
  data: { label: id, nodeType, category: 'input', properties, inputs: [], outputs: [] },
}) as unknown as StudioNode

const TWELVE = 'test-24-to-12-converter'
function twelveVolt(): PartManifest {
  const source = JSON.parse(JSON.stringify(PART_CATALOGUE['mean-well-sd-100b-5'])) as PartManifest
  const copy = { ...source.copy }
  delete copy.optionLabel
  delete copy.optionOrder
  return {
    ...source, copy, partId: TWELVE, label: 'Test 24 V to 12 V converter', manifestVersion: 2, revision: 1,
    categories: [], verification: 'reviewed', sources: [{ facts: ['dimensionsMm'], ref: 'https://example.test/datasheet' }],
    powerConverter: { ...source.powerConverter!, outputSetV: 12 },
  }
}

afterEach(() => resetRegisteredPartsForTests())

describe('S23-02: battery runtime with 5 V and 12 V outputs', () => {
  it('sums each output at its own voltage', () => {
    registerParts([twelveVolt()], 'downloaded')
    const five = node('five', 'MatrixOutput', { form: 'matrix', width: 8, height: 8, chipset: 'WS2812B', dataPin: 14 })
    const twelve = node('twelve', 'MatrixOutput', { form: 'strip', ledCount: 600, chipset: 'WS2815', dataPin: 15 })
    const run = (outputs: StudioNode[]) => {
      const manifest = buildHardwareManifest([
        node('pack', 'BatteryPack', { partId: 'samsung-inr18650-35e', series: 7, parallel: 4 }),
        node('buck5', 'PowerConverter', { partId: 'mean-well-sd-100b-5', sourceVoltage: 24 }),
        node('buck12', 'PowerConverter', { partId: TWELVE, sourceVoltage: 24 }),
        ...outputs,
      ], [], 'esp32:esp32:esp32s3')
      return calculateElectricalPlan(manifest, ensureBuildProfile({ version: 1 }), boardProfileById('espressif-esp32-s3-devkitc-1'))
    }
    const a = run([five, twelve])
    const b = run([twelve, five])
    expect(a.battery!.runtimeHours).toBeCloseTo(b.battery!.runtimeHours!, 2)
  })
})
~~~~

</details>

### S18-05

**An unplaced wire-first control blocks player and show builds**

- Severity: medium
- Verdict: confirmed
- Location: `src/codegen/displays/customDisplayControlGraph.ts:141-142`

**Trigger.** Wire a Touch node to a property without placing the new control on the screen (the default wire-first gesture), in a project that builds as a player or show sketch.

**Expected.** The unplaced control is skipped, as in the normal sketch (nodes/output/codegen.ts:639 `if (expr === null) continue`).

**Actual.** Export fails with '&lt;panel>.&lt;label>: this widget has no firmware output.'

**Why.** ports comes from all document.widgets, including unplaced ones. customDisplayLvglOutputExpression searches only placedWidgets and returns null for them. The plan turns that null into a hard error that the generator throws.

**Verifier.** emittedWidgets returns only placed widgets (customDisplayLvglCpp.ts:1721-1723), so an unplaced widget's output expression is null. customDisplayControlGraph.ts:133-142 walks every document widget port and pushes 'this widget has no firmware output', which makes customDisplayShowCpp throw; the normal generator just skips it (nodes/output/codegen.ts:639).

<details><summary>Failing test</summary>

~~~~tsx
import { describe, expect, it } from 'vitest'
import type { StudioEdge, StudioNode } from '../../../src/state/graphStore'
import { NODE_LIBRARY, libraryDefaults } from '../../../src/state/nodeLibrary'
import { createDisplayDocument, addDisplayWidget } from '../../../src/state/displays/displayEditor'
import { generateShowSketch } from '../../../src/codegen/showGenerator'
import { touchControlPlan, touchControlWidget } from '../../../src/state/player/wireFirstControls'

function node(id: string, nodeType: string, properties: Record<string, unknown> = {}): StudioNode {
  const definition = NODE_LIBRARY.find((entry) => entry.type === nodeType)!
  return { id, type: 'studioNode', position: { x: 0, y: 0 }, data: {
    label: nodeType, nodeType, category: definition?.category ?? 'output',
    properties: { ...libraryDefaults(nodeType), ...properties },
    inputs: definition?.inputs ?? [], outputs: definition?.outputs ?? [],
  } } as StudioNode
}
const edge = (source: string, sourceHandle: string, target: string, targetHandle: string): StudioEdge =>
  ({ id: `${source}-${sourceHandle}-${target}-${targetHandle}`, source, sourceHandle, target, targetHandle }) as StudioEdge

const root = [node('collection', 'PatternCollection', { patternIds: ['pattern'] }), node('show', 'PatternSlideshow'),
  node('out', 'MatrixOutput', { width: 8, height: 8, dataPin: 27 })]
const routing = [edge('collection', 'patternset', 'show', 'patternset'), edge('show', 'frame', 'out', 'frame')]
const groups = { pattern: { nodes: [node('fill', 'SolidColor'), node('end', 'GroupOutput')], edges: [edge('fill', 'frame', 'end', 'frame')] } }
const glass = [node('tft', 'TransportDisplay', {
  partId: 'st7789v-xpt2046-touch-240x320', tftRotation: '0', tftLayout: 'Custom design', displayId: 'screen',
}), node('tft-touch', 'TouchInput', { panelId: 'tft' })]

describe('S18-05', () => {
  it('an unplaced wire-first control does not block a show build', () => {
    const plan = touchControlPlan('MatrixOutput', 'brightness', root[2].data.properties as Record<string, unknown>)
    if (!plan.ok) throw new Error(plan.refusal.message)
    let doc = addDisplayWidget(createDisplayDocument('screen', 240, 320), 'Text')
    doc = { ...doc, widgets: [...doc.widgets, touchControlWidget('slider', plan.spec)] }
    expect(() => generateShowSketch([...root, ...glass],
      [...routing, edge('tft-touch', 'widget:slider:out', 'out', 'brightness')], groups,
      { displayDocuments: { screen: doc } })).not.toThrow()
  })
})
~~~~

</details>

### S18-06

**Slider or Dial with no Starts at and a minimum above 0 reports 0 on the board**

- Severity: medium
- Verdict: confirmed
- Location: `src/codegen/displays/customDisplayLvglCpp.ts:526-532`

**Trigger.** A custom screen Slider or Dial with Minimum 10, Maximum 100, no Starts at and nothing feeding it, its output wired into the graph. Nobody touches it.

**Expected.** It reads its minimum, as displayControlStartValue and the preview give.

**Actual.** No floatValue is emitted, so the zero-initialised runtime publishes 0, outside the control's range. With a negative maximum it likewise reports 0.

**Why.** seeded is undefined unless initialValues or a numeric initial property exists. The runtime array is declared `= {}`, and _cdFloatOutput returns floatValue unchanged.

**Verifier.** customDisplayLvglCpp.ts:526-532 seeds floatValue only from initialValues or a numeric Starts at, so min 10 with no Starts at leaves the zeroed runtime value 0, which _cdFloatOutput publishes. The preview rests at the minimum (nodes/input/evaluate.ts:277, displayRegistry.ts:1264-1270); the existing test that pins no seed only covers a slider whose minimum is 0.

<details><summary>Failing test</summary>

~~~~tsx
import { describe, expect, it } from 'vitest'
import { createDisplayDocument, addDisplayWidget } from '../../../src/state/displays/displayEditor'
import type { DisplayDocument, DisplayWidgetType } from '../../../src/state/displays/displayDocument'
import { customDisplayLvglSetupCpp } from '../../../src/codegen/displays/customDisplayLvglCpp'
import { displayControlStartValue } from '../../../src/state/displays/displayRegistry'

function widgetDoc(type: DisplayWidgetType, properties: Record<string, unknown>): DisplayDocument {
  const doc = addDisplayWidget(createDisplayDocument('screen', 240, 320), type)
  return { ...doc, widgets: doc.widgets.map((w) => ({ ...w, properties: { ...w.properties, ...properties } as never })) }
}

describe('S18-06', () => {
  it.each(['Slider', 'Dial'] as const)('%s with no Starts at rests at its minimum', (type) => {
    const doc = widgetDoc(type, { min: 10, max: 100, step: 1 })
    expect(doc.widgets[0].properties.initial).toBeUndefined()
    expect(displayControlStartValue(doc.widgets[0])).toBe(10)
    const setup = customDisplayLvglSetupCpp({ id: 'screen', document: doc, bindings: {} }).join('\n')
    expect(setup).toContain('.minimum = 10')
    expect(setup).toMatch(/\.floatValue = 10/)
  })
})
~~~~

</details>

### S18-07

**Step Control whose maximum is off the step grid disagrees with the preview and shows a stale number**

- Severity: medium
- Verdict: confirmed
- Location: `src/codegen/displays/customDisplayLvglCpp.ts:1276-1287`

**Trigger.** Step Control with min 0, max 10, step 3. Press plus from 9.

**Expected.** As the preview (snapDisplayControlValue clamps first, then snaps): the value stays 9 and the label shows 9.

**Actual.** The firmware computes 12, clamps to 10 and publishes 10. lround(10/3) is 3, the same position as 9, so the function returns early and the label still shows 9.

**Why.** The firmware snaps first and clamps second, the reverse of the preview. The redraw check compares rounded step positions, so two different values share one position.

**Verifier.** _cdSetStep (customDisplayLvglCpp.ts:1276-1287) snaps before clamping, so 12 on 0..10 step 3 gives floatValue 10, and position lround(10/3)=3 equals that of 9, leaving the label at 9. The preview clamps first then snaps (displayRunPreview.ts:51-57) and gives 9; the test runs the emitted function body transliterated to JavaScript.

<details><summary>Failing test</summary>

~~~~tsx
import { describe, expect, it } from 'vitest'
import { createDisplayDocument, addDisplayWidget } from '../../../src/state/displays/displayEditor'
import type { DisplayDocument, DisplayWidgetType } from '../../../src/state/displays/displayDocument'
import { CUSTOM_DISPLAY_LVGL_HELPERS } from '../../../src/codegen/displays/customDisplayLvglCpp'
import { snapDisplayControlValue } from '../../../src/components/DisplayEditor/displayRunPreview'

function widgetDoc(type: DisplayWidgetType, properties: Record<string, unknown>): DisplayDocument {
  const doc = addDisplayWidget(createDisplayDocument('screen', 240, 320), type)
  return { ...doc, widgets: doc.widgets.map((w) => ({ ...w, properties: { ...w.properties, ...properties } as never })) }
}

function firmwareStep() {
  const src = CUSTOM_DISPLAY_LVGL_HELPERS
  const from = src.indexOf('static bool _cdSetStep(')
  const open = src.indexOf('{', from)
  const body = src.slice(open + 1, src.indexOf('\n}', open))
    .replace(/\(int32_t\)|\(int\)|\(double\)/g, '')
    .replace(/\b(float|int32_t) (\w+) =/g, 'let $2 =')
    .replace(/(\d)f\b/g, '$1')
    .replace(/snprintf\(runtime\.text[^;]*;/, 'runtime.text = runtime.floatValue.toFixed(runtime.decimals);')
    .replace(/lv_label_set_text\([^;]*;/, 'runtime.label = runtime.text;')
  return new Function('runtime', 'value',
    'const isfinite=Number.isFinite, roundf=Math.round, lroundf=Math.round, constrain=(v,a,b)=>Math.min(b,Math.max(a,v));' + body,
  ) as (runtime: Record<string, number | string>, value: number) => boolean
}

describe('S18-07', () => {
  it('plus from 9 on 0..10 step 3 publishes what the preview shows', () => {
    const doc = widgetDoc('Step Control', { min: 0, max: 10, step: 3 })
    const step = firmwareStep()
    const runtime: Record<string, number | string> = { minimum: 0, maximum: 10, step: 3, decimals: 0, floatValue: 0, lastInteger: -999, text: '', label: '' }
    step(runtime, 9)
    expect(runtime.label).toBe('9')
    step(runtime, 9 + 3)
    expect(snapDisplayControlValue(doc.widgets[0], 9 + 3)).toBe(9)
    expect(runtime.floatValue).toBe(9)
  })
})
~~~~

</details>

### R03-03

**Degree signs and other non-ASCII text from Text Value or Format Number show as '?' on a custom screen, while the preview shows them**

- Severity: medium
- Verdict: confirmed
- Location: `src/codegen/displays/displayTextCpp.ts:191-202`

**Trigger.** A Format Number node with suffix `°C` (or a Text Value `21°C`) wired into a text widget on a custom (LVGL) screen.

**Expected.** The panel shows `23°C`, as the editor preview does; the LVGL font includes the degree sign and the bullet.

**Actual.** The sketch bakes the prefix, suffix or text through the ASCII-only cppStringLiteral of displayText.ts, so the panel shows `23?C`.

**Why.** textValueCpp and formatNumberCpp use the fixed-layout literal, which replaces every code point above 0x7E with `?`, whatever display the string ends on. The preview evaluator keeps the characters (displayString only folds control characters). DisplayWidgetPreview draws a bound reading unchanged ('A reading reaches the glass as it is'). Authored widget text on the same screen goes through cppPanelStringLiteral and keeps the degree sign, so the two paths disagree.

**Verifier.** The control-graph emitters formatNumberCpp and textValueCpp use the ASCII-only cppStringLiteral (displayTextCpp.ts:191-202, called from scalarControlCpp.ts:193-194), so a '°C' suffix is baked as '?C' before it reaches the LVGL widget. The custom screen's own literals use cppPanelStringLiteral, which keeps the degree sign (state/displays/displayText.ts:430), and the preview keeps it.

<details><summary>Failing test</summary>

~~~~tsx
import { describe, expect, it } from 'vitest'
import type { StudioEdge, StudioNode } from '../../../src/state/graphStore'
import { NODE_LIBRARY, libraryDefaults } from '../../../src/state/nodeLibrary'
import { createDisplayDocument, addDisplayWidget } from '../../../src/state/displays/displayEditor'
import { generateCpp } from '../../../src/codegen/cppGenerator'

function node(id: string, nodeType: string, properties: Record<string, unknown> = {}): StudioNode {
  const definition = NODE_LIBRARY.find((entry) => entry.type === nodeType)!
  return { id, type: 'studioNode', position: { x: 0, y: 0 }, data: {
    label: nodeType, nodeType, category: definition?.category ?? 'output',
    properties: { ...libraryDefaults(nodeType), ...properties },
    inputs: definition?.inputs ?? [], outputs: definition?.outputs ?? [],
  } } as StudioNode
}
const edge = (source: string, sourceHandle: string, target: string, targetHandle: string): StudioEdge =>
  ({ id: `${source}-${sourceHandle}-${target}-${targetHandle}`, source, sourceHandle, target, targetHandle }) as StudioEdge

describe('R03-03', () => {
  it('a wired Format Number degree suffix reaches the custom screen', () => {
    const doc = addDisplayWidget(createDisplayDocument('screen', 240, 320), 'Text')
    const sketch = generateCpp([
      node('fill', 'SolidColor'), node('out', 'MatrixOutput', { width: 8, height: 8, dataPin: 27 }),
      node('format', 'FormatNumber', { suffix: '\u00b0C' }),
      node('tft', 'TransportDisplay', { partId: 'st7789v-xpt2046-touch-240x320', tftRotation: '0', tftLayout: 'Custom design', displayId: 'screen' }),
    ], [edge('fill', 'frame', 'out', 'frame'), edge('format', 'text', 'tft', 'widget:text:value')],
      {}, { displayDocuments: { screen: doc } } as never)
    const call = sketch.split('\n').find((l) => /^\s+_dsFormatNumber\(n_format/.test(l))
    expect(call).toBeDefined()
    expect(call).not.toContain('?C')
    expect(call).toContain('\\302\\260C')
  })
})
~~~~

</details>

### R08-02

**In a sketch with no LED output, parked unconnected nodes are compiled into loop(), so an unused half-written Code node breaks the build**

- Severity: medium
- Verdict: confirmed
- Location: `src/codegen/emitOrder.ts:188-189`

**Trigger.** Board + Plasma -> Frame Stream (or a panel-only or Power Switch RGB build), no LED output node, plus one unconnected Code node on the canvas whose body has a C++ syntax error (or any unconnected pattern node). Upload.

**Expected.** Only what feeds a terminal (stream, display, strip, link-out) is emitted, as in a graph with an LED output; a parked node cannot affect the firmware.

**Actual.** reachableFromOutputs returns every node when there is no MatrixOutput, so the parked node gets its buffer and render code in loop(). The unused Code node's error fails the compile, and an unused pattern runs every frame.

**Why.** generateCpp calls reachableFromOutputs(nodes, edges) with the MatrixOutput sink, and the early return at line 189 skips the walk from Board and terminal roots. The comment there assumes validation reports a graph with no output, but stream, display, strip and link-send graphs are now buildable (buildMode capabilities). finishCpp cannot remove the parked node's statements because they sit directly in loop().

**Verifier.** reachableFromOutputs returns every node when no MatrixOutput exists (src/codegen/emitOrder.ts:189), and generateCpp builds its live set from it (src/codegen/cppGenerator.ts:439). A stream-only build passes the deploy gate, yet the unwired Code node's body and buffer are emitted. The comment at emitOrder.ts:183-186 assumes no output means validation reports it, which is false for stream, display and analog builds (utils/validateGraph.ts:2428-2433).

**Lead read (sample):** holds. emitOrder.ts:189 returns every node when there is no LED output; the comment above it assumes validation refuses that build.

<details><summary>Failing test</summary>

~~~~tsx
import { describe, expect, it } from 'vitest'
import { NODE_LIBRARY, libraryDefaults } from '../../../src/state/nodeLibrary'
import type { StudioNode, StudioEdge } from '../../../src/state/graphStore'
import { generateCpp } from '../../../src/codegen/cppGenerator'
import { findDeployBlockingErrors } from '../../../src/utils/validateGraph'
const node = (id: string, type: string, properties: Record<string, unknown> = {}): StudioNode => {
  const d = NODE_LIBRARY.find((e) => e.type === type)
  return { id, type: 'studioNode', position: { x: 0, y: 0 }, data: {
    label: d?.label ?? type, nodeType: type, category: d?.category ?? 'graph',
    properties: { ...libraryDefaults(type), ...properties }, inputs: d?.inputs ?? [], outputs: d?.outputs ?? [],
  } } as StudioNode
}
const edge = (source: string, sourceHandle: string, target: string, targetHandle: string): StudioEdge =>
  ({ id: `${source}-${sourceHandle}-${target}-${targetHandle}`, source, sourceHandle, target, targetHandle }) as StudioEdge

describe('R08-02', () => {
  it('leaves a parked Code node out of a stream-only sketch', () => {
    const nodes = [node('p', 'Plasma'), node('s', 'StreamOutput'), node('parked', 'Code', { code: 'THIS IS NOT CPP(' })]
    const edges = [edge('p', 'frame', 's', 'frame')]
    expect(findDeployBlockingErrors(nodes, edges, 'esp32:esp32:esp32s3')).toEqual([])
    const cpp = generateCpp(nodes, edges)
    expect(cpp).not.toContain('THIS IS NOT CPP(')
  })
})
~~~~

</details>

### S16-03

**A track that ends in silence ramps the LEDs back up over the closing fade-to-black**

- Severity: medium
- Verdict: confirmed
- Location: `src/codegen/performanceGenerator.ts:717-723`

**Trigger.** Generate a performance show for a song that ends with at least 350 ms of near-silence, which is common for recorded tracks that fade out.

**Expected.** The show ends in darkness: the closing 5 s boundary fade reaches black and stays there.

**Actual.** A SET_BRIGHTNESS event at the last energy sample, about 100 ms before the end, ramps back to the section brightness (or 200), so the LEDs come back on at the very end of the track.

**Why.** detectSilences closes a trailing quiet run at the last energy point, so gap.end is the end of the track rather than a place where sound returns. The loop still pushes a restore event there. applyShowBoundaryFades then adds the fade to 0 at durationMs minus 5000, but the restore event has a later time and so replaces that ramp. The comment at lines 725-726 says the boundary envelope is authoritative, which it is not in this case.

**Verifier.** detectSilences ends a trailing silence at the last energy sample (src/codegen/performanceGenerator.ts:361-366), and lines 717-723 then push a ramp back to section brightness there. That event lands inside the closing fade and overrides it; the sampled brightness at the end of a 20 s track is 52 instead of 0.

<details><summary>Failing test</summary>

~~~~tsx
import { describe, expect, it } from 'vitest'
import { generateShow } from '../../../src/codegen/performanceGenerator'
import { showStateAt } from '../../../src/state/player/showPreview'
import type { SongAnalysis } from '../../../src/types/showFile'

describe('S16-03', () => {
  it('stays dark at the end of a track that ends in silence', () => {
    // 20 s track, energy every 100 ms, the last 2 s near silent.
    const energy = Array.from({ length: 200 }, (_, i) => {
      const v = i < 180 ? 0.6 : 0.01
      return { t: i * 100, bass: v, mids: v, treble: v, overall: v }
    })
    const analysis: SongAnalysis = {
      title: 'Fade', durationMs: 20000,
      beats: { timestamps: [], bpm: 120, confidence: 0.9 },
      energy,
      sections: [{ startMs: 0, endMs: 20000, type: 'verse', energy: 0.5 }],
      mood: { energy: 0.5, valence: 0.5, key: 'C major' },
      spectrum: { rateHz: 50, data: '' },
      channelLevels: [], channelCount: 1,
    }
    const show = generateShow(analysis)
    expect([19000, 19900, 20000].map((t) => showStateAt(show, t).brightness)).toEqual([0, 0, 0])
  })
})
~~~~

</details>

### S17-01

**Static IP with an empty DNS field sets DNS 0.0.0.0 instead of using the gateway**

- Severity: medium
- Verdict: confirmed
- Location: `src/codegen/peripherals/networkCpp.ts:330-336`

**Trigger.** On the Board, turn off 'Get an address from the router (DHCP)', fill in static IP, gateway and subnet, and leave DNS empty as the UI invites. Upload a graph that reaches something by host name, such as a Clock on NTP with 'pool.ntp.org' or an MQTT broker given by name.

**Expected.** The sketch uses the gateway as the name server. The property description says 'leave empty to use the gateway' and the input placeholder is 'the gateway'.

**Actual.** staticConfig.dns is ipAddressExpr(parseIpv4('')), which is IPAddress(0, 0, 0, 0). That value goes into WiFi.config and ETH.config, so the board has no name server and host name lookups fail: NTP never syncs and a named broker never connects.

**Why.** ipAddressExpr replaces a null address with 0.0.0.0, and nothing substitutes the gateway for an empty staticDns. The same object feeds the Wi-Fi bootstrap (line 265 and the UNO R4 variant at 263) and ETH.config in ethernetCpp.ts line 147. Validation treats an empty DNS as acceptable, so no warning appears. The ESP32 core copies the zero address into the interface DNS setting and adds no gateway fallback.

**Verifier.** networkCpp.ts:335 turns an empty DNS into IPAddress(0,0,0,0), which reaches WiFi.config and ETH.config unchanged, while propertyDescriptions.ts:1493 and BoardNetworkSettings.tsx:21 promise the gateway. The installed ESP32 core 3.3.12 (NetworkInterface.cpp:394, :530) and ESP8266 3.1.2 (ESP8266WiFiSTA.cpp:321) substitute no gateway, so no name server is configured. boardNetwork.test.ts:111 pins the 0.0.0.0 output and will need updating, but it contradicts the UI contract.

<details><summary>Failing test</summary>

~~~~tsx
import { describe, expect, it } from 'vitest'
import { networkSketchCpp } from '../../../src/codegen/peripherals/networkCpp'
import { propertyDescription } from '../../../src/state/propertyDescriptions'
import { NODE_LIBRARY, libraryDefaults } from '../../../src/state/nodeLibrary'
import type { StudioNode } from '../../../src/state/graphStore'

function node(id: string, nodeType: string, properties: Record<string, unknown> = {}): StudioNode {
  const definition = NODE_LIBRARY.find((entry) => entry.type === nodeType)
  return {
    id,
    type: 'studioNode',
    position: { x: 0, y: 0 },
    data: {
      label: definition?.label ?? nodeType, nodeType, category: definition?.category ?? 'input',
      properties: { ...libraryDefaults(nodeType), ...properties },
      inputs: definition?.inputs ?? [], outputs: definition?.outputs ?? [],
    },
  } as StudioNode
}

describe('S17-01 static IP with empty DNS', () => {
  it('uses the gateway as the name server, as the field promises', () => {
    expect(propertyDescription('Board', 'staticDns')).toContain('leave empty to use the gateway')
    const nodes = [
      node('board-root', 'Board', {
        profileId: 'esp32-generic-devkit-38pin', useDhcp: false, staticIp: '10.0.0.40',
        staticGateway: '10.0.0.1', staticSubnet: '255.255.255.0', staticDns: '',
      }),
      node('rtc', 'RTCInput', { timeSource: 'NTP' }),
    ]
    expect(networkSketchCpp(nodes).bootstrap).toContain(
      'WiFi.config(IPAddress(10, 0, 0, 40), IPAddress(10, 0, 0, 1), IPAddress(255, 255, 255, 0), IPAddress(10, 0, 0, 1));')
  })
})
~~~~

</details>

### R09-01

**Music Player firmware replays the previous song's transition after a track change**

- Severity: medium
- Verdict: confirmed
- Location: `src/codegen/playerSketchGenerator.ts:2675-2679`

**Trigger.** Music Player with a pattern collection, built as the generic SD player (no show files); Bluetooth and radio position rewinds reach the same draw code. A pattern change happens about 8 s into a song, the user presses Next, and the next song's first pattern hold is longer than 8 s.

**Expected.** A new track starts with no transition in progress: the current pattern runs until the next change, as the preview does when the position goes backward.

**Actual.** transDurMs is cleared in startPlayback only when not genericPlayer, and the rewind block (lines 3210-3217) does not clear it either. When posMs climbs back to the old transStart, the LEDs jump back to the previous pattern and cross-fade to the current one again.

**Why.** The draw code at lines 1697 and 1716 computes tp = (posMs - transStart) / transDurMs whenever transDurMs > 0. posMs is uint32, so while posMs is below the old transStart the difference wraps and tp is at least 1, which hides the stale state. Once posMs reaches transStart again, tp restarts at 0 and the generic branch renders prevPatternId against patternId. transDurMs is only written by a new change or by the sequence cut, so nothing removes the stale window unless a new change happens first.

**Verifier.** startPlayback clears transDurMs only for non-generic players (src/codegen/playerSketchGenerator.ts:2675-2678) and the rewind block (lines 3211-3217) does not clear it. The generic composite runs whenever tp &lt; 1 (line 1719), so it replays once posMs climbs back to the old transStart, unless a newer pattern change has replaced it. The preview instead goes to 'hold' on a backward seek (src/nodes/show/evaluate.ts:1199-1201). The test checks the emitted text; the replay itself follows from the unsigned arithmetic and was not run on a board.

<details><summary>Failing test</summary>

~~~~tsx
import { describe, expect, it } from 'vitest'
import { generatePlayerSketch } from '../../../src/codegen/playerSketchGenerator'

describe('R09-01', () => {
  it('drops a transition in progress or finished when the track changes', () => {
    const renderers = { buffers: [], helpers: [], functions: ['void render_p0(uint32_t ms) { (void)ms; }', 'void render_p1(uint32_t ms) { (void)ms; }'], count: 2, params: [] }
    const cpp = generatePlayerSketch({}, renderers, { genericPlayer: true })
    // The composite still runs off transStart/transDurMs.
    expect(cpp).toContain('float tp = transDurMs > 0.0f ? (float)(posMs - transStart) / transDurMs : 1.0f;')
    const start = cpp.slice(cpp.indexOf('bool startPlayback() {'))
    const startBody = start.slice(0, start.indexOf('\n}\n'))
    const rewind = cpp.slice(cpp.indexOf('if (posMs < previousPosMs) {'))
    const rewindBody = rewind.slice(0, rewind.indexOf('previousPosMs = posMs;'))
    expect(rewindBody.length).toBeGreaterThan(0)
    expect(startBody + rewindBody).toMatch(/transDurMs = 0(\.0f)?;/)
  })
})
~~~~

</details>

### R02-02

**Music Player SD sketch bursts Player Particles on the decoder beat and ignores a wired Beat input**

- Severity: medium
- Verdict: confirmed
- Location: `src/codegen/playerSketchGenerator.ts:3160-3182`

**Trigger.** Audio (decoder) into Music Player, a Button Input wired to the Music Player's Beat input, an enabled Player Particles into Particle FX, a Pattern Collection, SD player export. Occurs with Beat Transitions on or off.

**Expected.** Bursts fire on the wired Beat, as the preview does and as the slideshow sketch does (beatExpr = controls.timingInputs.beat ?? '_audioBeat').

**Actual.** The emitted gate is always `if (_audioBeat ...)`, so the button never bursts on the board and the decoder's own beats do.

**Why.** PatternMaster's preview takes beat = input(id,'beat', audio.beat) and fires particles on its edge (nodes/show/evaluate.ts lines 1582 and 1224). The player particle block names _audioBeat directly and never reads graphRouting.timingInputs.beat. playerControlGraph.ts line 113 also only routes the beat port when beatTransitions is true, so with it off the wire is silently dropped with no error.

**Verifier.** The generic player's burst gate is hard-coded to _audioBeat (src/codegen/playerSketchGenerator.ts:3168), while the pattern-change gate at line 3205 uses the wired timingInputs.beat. The preview feeds the wired Beat to both (src/nodes/show/evaluate.ts:1582), and the Music Player help says a Beat wire takes priority. A build through buildShowPlayer with a button on Beat still emits 'if (_audioBeat)'.

<details><summary>Failing test</summary>

~~~~tsx
import { describe, expect, it } from 'vitest'
import { NODE_LIBRARY, libraryDefaults } from '../../../src/state/nodeLibrary'
import type { StudioNode, StudioEdge } from '../../../src/state/graphStore'
import { buildShowPlayer } from '../../../src/utils/showUpload'
import { selectedGenerator } from '../../../src/utils/validateGraph'
import { intervalControlFixture } from '../../../src/test-utils/intervalControlFixture'
import { singleButtonRow, FIRST_BUTTON_HANDLE } from '../../../src/state/player/buttonBank'
const node = (id: string, type: string, properties: Record<string, unknown> = {}): StudioNode => {
  const d = NODE_LIBRARY.find((e) => e.type === type)
  return { id, type: 'studioNode', position: { x: 0, y: 0 }, data: {
    label: d?.label ?? type, nodeType: type, category: d?.category ?? 'graph',
    properties: { ...libraryDefaults(type), ...properties }, inputs: d?.inputs ?? [], outputs: d?.outputs ?? [],
  } } as StudioNode
}
const edge = (source: string, sourceHandle: string, target: string, targetHandle: string): StudioEdge =>
  ({ id: `${source}-${sourceHandle}-${target}-${targetHandle}`, source, sourceHandle, target, targetHandle }) as StudioEdge

describe('R02-02', () => {
  it('bursts Player Particles on the wired Beat in the SD player', () => {
    const f = intervalControlFixture('player')
    f.nodes.push(
      node('collection', 'PatternCollection', { patternIds: ['pattern'] }),
      node('beatbtn', 'ButtonBank', { buttons: singleButtonRow(7, { id: 'beat1' }) }),
      node('fx', 'PlayerParticles', { enabled: true }),
    )
    const handle = FIRST_BUTTON_HANDLE.replace(singleButtonRow(0)[0].id, 'beat1')
    f.edges.push(
      edge('collection', 'patternset', 'player', 'patternset'),
      edge('beatbtn', handle, 'player', 'beat'),
      edge('fx', 'particleFx', 'player', 'particleFx'),
    )
    expect(selectedGenerator(f.nodes, f.edges)).toBe('player')
    const cpp = buildShowPlayer(f.nodes, f.edges, f.groups, { patternSet: ['pattern'], bakedAudio: false, genericPlayer: true, preferredTrack: '' })
    const lines = cpp.split('\n')
    const at = lines.findIndex((l) => l.includes('bool burstDue = false;'))
    expect(at).toBeGreaterThan(0)
    expect(lines[at + 1]).not.toContain('_audioBeat')
  })
})
~~~~

</details>

### S16-04

**Slideshow frame nodes after the engine ignore Master Speed in firmware**

- Severity: medium
- Verdict: confirmed
- Location: `src/codegen/showGenerator.ts:1983-1983`

**Trigger.** A Pattern Slideshow with Master Speed set away from 1 (or driven by a control), followed by a time-animated node in its post-chain, such as an animated generator blended over the show frame.

**Expected.** The post-chain animates on the Master Speed clock, as the preview does and as the collected patterns do in the sketch.

**Actual.** postFrame is called with millis(), so post-chain animation runs at normal speed while the preview and the slideshow patterns run at the scaled speed.

**Why.** The generator selects animNow for pattern rendering when Master Speed is present (line 1821). The post-chain call is built separately and hard-codes 'millis()' as its time argument. The preview scales the evaluator's single clock, which covers every node after the engine as well. The two therefore drift apart at any speed other than 1.

**Verifier.** The slideshow passes animNow to renderPattern (src/codegen/showGenerator.ts:1821-1824) but millis() to postFrame (line 1983), and the post-chain's clock comes from that argument. The preview scales its single evaluator clock (src/components/Preview/LEDPreview.tsx:838-839), and the help says a Pattern Slideshow honours Master Speed. The deploy gate returns no errors for the graph.

**Lead read (sample):** holds. showGenerator.ts:1983 passes millis() to the post chain.

<details><summary>Failing test</summary>

~~~~tsx
import { describe, expect, it } from 'vitest'
import { NODE_LIBRARY, libraryDefaults } from '../../../src/state/nodeLibrary'
import type { StudioNode, StudioEdge } from '../../../src/state/graphStore'
import { generateShowSketch } from '../../../src/codegen/showGenerator'
import type { GroupRegistry } from '../../../src/state/graphEvaluator'
const node = (id: string, type: string, properties: Record<string, unknown> = {}): StudioNode => {
  const d = NODE_LIBRARY.find((e) => e.type === type)
  return { id, type: 'studioNode', position: { x: 0, y: 0 }, data: {
    label: d?.label ?? type, nodeType: type, category: d?.category ?? 'graph',
    properties: { ...libraryDefaults(type), ...properties }, inputs: d?.inputs ?? [], outputs: d?.outputs ?? [],
  } } as StudioNode
}
const edge = (source: string, sourceHandle: string, target: string, targetHandle: string): StudioEdge =>
  ({ id: `${source}-${sourceHandle}-${target}-${targetHandle}`, source, sourceHandle, target, targetHandle }) as StudioEdge
const solid = (r: number) => ({
  nodes: [node('fill', 'SolidColor', { r, g: 0, b: 0 }), node('end', 'GroupOutput')],
  edges: [edge('fill', 'frame', 'end', 'frame')],
})

describe('S16-04', () => {
  it('runs the post-chain on the Master Speed clock', () => {
    const groups = { a: solid(10), b: solid(20) } as unknown as GroupRegistry
    const nodes = [
      node('pc', 'PatternCollection', { patternIds: ['a', 'b'] }), node('show', 'PatternSlideshow'),
      node('plasma', 'Plasma'), node('blend', 'Blend'), node('speed', 'MasterSpeed', { speed: 0.5 }),
      node('out', 'MatrixOutput', { width: 8, height: 8, dataPin: 5 }),
    ]
    const edges = [
      edge('pc', 'patternset', 'show', 'patternset'), edge('show', 'frame', 'blend', 'a'),
      edge('plasma', 'frame', 'blend', 'b'), edge('blend', 'frame', 'out', 'frame'),
    ]
    const cpp = generateShowSketch(nodes, edges, groups)
    expect(cpp).toContain('renderPattern(cur, animNow)')
    const call = cpp.split('\n').find((l) => /^\s+postFrame\(/.test(l))
    expect(call).toContain('postFrame(animNow')
  })
})
~~~~

</details>

### S19-03

**Live Stream to a HUB75 panel applies the Board brightness twice**

- Severity: medium
- Verdict: confirmed
- Location: `src/codegen/sketches/streamReceiverGenerator.ts:144-150`

**Trigger.** LED output set to HUB75, Board brightness below 255 (default 200; clearly visible at 64), flash the live-stream receiver and start Live Stream.

**Expected.** The receiver shows streamed bytes at neutral brightness, as the addressable branch does with brightness 255, because the browser already scales the frame by the Board brightness.

**Actual.** The HUB75 branch calls hub75SetupCpp with the Board brightness, which emits dma_display->setBrightness8(&lt;board brightness>). Already-dimmed pixels are dimmed again (64 becomes about 25 percent of 25 percent).

**Why.** LEDPreview.tsx applies applyMasterBrightness(frame, controller.brightness) before publishStreamFrame. streamReceiverGenerator.ts:99 builds hub75Hw from ledPropsWithController, which copies the Board brightness into the props. Line 144 emits it through hub75Cpp.ts:188, while only the non-HUB75 branch overrides it with 255, despite the comment at lines 145-149 saying the receiver must stay neutral.

**Verifier.** The preview applies the Board brightness to the streamed frame for every chipset (LEDPreview.tsx:846 and :878), but src/codegen/sketches/streamReceiverGenerator.ts:144 calls hub75SetupCpp with the Board brightness, emitting setBrightness8 (hub75Cpp.ts, in hub75SetupCpp). The addressable branch at :150 deliberately uses 255 for exactly this reason. No existing test pins the HUB75 behaviour.

<details><summary>Failing test</summary>

~~~~tsx
import { describe, expect, it } from 'vitest'
import { generateStreamReceiverSketch } from '../../../src/codegen/sketches/streamReceiverGenerator'
import type { StudioNode } from '../../../src/state/graphStore'

const node = (id: string, nodeType: string, category: string, properties: Record<string, unknown>) =>
  ({ id, type: 'studioNode', position: { x: 0, y: 0 },
    data: { label: nodeType, nodeType, category, properties, inputs: [], outputs: [] } }) as unknown as StudioNode

describe('S19-03 HUB75 live stream brightness', () => {
  it('keeps the receiver neutral, since streamed bytes are already dimmed', () => {
    const sketch = generateStreamReceiverSketch([
      node('board', 'Board', 'hardware', { profileId: 'espressif-esp32-s3-devkitc-1', brightness: 64 }),
      node('out', 'MatrixOutput', 'output', { form: 'hub75', chipset: 'HUB75', width: 64, height: 32 }),
    ])!
    expect(sketch).toContain('dma_display->setBrightness8(')
    expect(sketch).toContain('dma_display->setBrightness8(255);')
  })
})
~~~~

</details>

### S03-02

**Printed signal pages cut off the lower Button rows on builds with more than four LED outputs**

- Severity: medium
- Verdict: confirmed
- Location: `src/components/BuildDiagram/signalPrintPages.ts:51-52`

**Trigger.** Five or more LED outputs (or one output split into that many lanes) plus a Button node with many rows, for example 8, each with its own GPIO, so the split rows form extra peripheral rows below the output column. Print the build.

**Expected.** The page crops cover the whole signal sheet, including every Button row, the common-net callout and the legend.

**Actual.** The page crops end at the height of the unsplit sheet, so the lower switch pictures, their wires and the callout or legend placed below them are clipped from the printout.

**Why.** PhysicalAssemblyDiagram splits a multi-row Button into one peripheral per row before it computes its height and layout. BuildPrintSheets passes the unsplit items to signalPrintPages, which calls physicalAssemblyDiagramHeight and itemLayouts on them. When there is more than one page each page passes crop = page.crop, and the clipPath removes everything below the unsplit height. The workspace already sizes from split items (BuildDiagramWorkspace.tsx 617), the print path does not.

**Verifier.** signalPrintPages measures height and layouts from the unsplit items (signalPrintPages.ts:51-52), while the printed diagram draws splitButtonRows items (PhysicalAssemblyDiagram.tsx:149, 244) and clips to the crop. With five 16x16 matrix outputs and an 8-row Button the last page ends at 1379 of a 1881-unit sheet. The defect needs a cut to exist: with five short strips there is one uncropped page and nothing is lost.

<details><summary>Failing test</summary>

~~~~tsx
import { describe, expect, it } from 'vitest'
import { boardProfileById } from '../../../src/build/boards/boardProfiles'
import { ensureBuildProfile } from '../../../src/build/buildProfile'
import { buildHardwareManifest } from '../../../src/build/hardwareManifest'
import { calculateElectricalPlan } from '../../../src/build/power/electricalPlan'
import type { StudioNode } from '../../../src/state/graphStore'
import { physicalAssemblyDiagramHeight } from '../../../src/components/BuildDiagram/physicalDiagramLayout'
import { signalPrintPages } from '../../../src/components/BuildDiagram/signalPrintPages'
import { splitButtonRows } from '../../../src/components/BuildDiagram/buttonRows'
import { singleButtonRow } from '../../../src/state/player/buttonBank'

const WIRING = { levelShifter: true, powerDistribution: false }
const PINS = [1, 2, 4, 5, 6]
const node = (id: string, nodeType: string, category: string, properties: Record<string, unknown>) => ({
  id, type: 'studioNode', position: { x: 0, y: 0 },
  data: { label: nodeType, nodeType, category, properties, inputs: [], outputs: [] },
}) as unknown as StudioNode

describe('S03-02 printed signal pages cover the split sheet', () => {
  it('last page reaches the bottom of the drawn sheet', () => {
    const rows = [7, 8, 9, 10, 11, 12, 13, 14].map((pin, i) => ({ ...singleButtonRow(pin)[0], id: `b${i}`, label: `Button ${i + 1}` }))
    const nodes = [
      ...PINS.map((pin, i) => node(`out-${i}`, 'MatrixOutput', 'output', { form: 'matrix', width: 16, height: 16, chipset: 'WS2812B', dataPin: pin })),
      node('btn', 'ButtonBank', 'input', { buttons: rows }),
    ]
    const board = boardProfileById('espressif-esp32-s3-devkitc-1')!
    const manifest = buildHardwareManifest(nodes, [], 'esp32:esp32:esp32s3')
    const plan = calculateElectricalPlan(manifest, ensureBuildProfile({ version: 1, controllerPower: { preferredPath: 'usb' }, outputs: {} }), board)
    const items = manifest.primaryItems
    const drawn = splitButtonRows(items, []).items
    expect(drawn.filter((item) => item.kind === 'button-input').length).toBe(8)
    const pages = signalPrintPages(board, items, plan, WIRING)
    const last = pages[pages.length - 1].crop
    const sheet = physicalAssemblyDiagramHeight(drawn, plan, WIRING)
    expect(pages.length).toBeGreaterThan(1)
    expect(last.y + last.height).toBeCloseTo(sheet)
  })
})
~~~~

</details>

### S02-05

**DMX and DDP listeners stop when the node body unmounts, so live input dies outside the Graph view**

- Severity: medium
- Verdict: confirmed
- Location: `src/components/Canvas/bodies/DdpInputBody.tsx:35-41`

**Trigger.** Wire DDP Input (or a network DMX Input, DmxInputBody.tsx lines 43-50) to the output with a sender running, switch to the Hardware or Upload tab and open the LED preview. A second case: two DDP Input nodes, then delete one.

**Expected.** The preview keeps following the incoming stream while the node is in the project.

**Actual.** The body's cleanup calls stop(), so polling and the helper listener end. The preview shows black or stale data until the node body mounts again, and with two DDP nodes the survivor stays dead after the other is deleted.

**Why.** App.tsx renders HardwarePane instead of NodeGraphCanvas on those tabs, which unmounts every node body, while LEDPreview stays available. The listener is one shared store whose only configure caller is this body effect. DdpInput is not in SINGLETON_NODE_TYPES, and the surviving node's effect dependencies do not change on deletion, so it never reconfigures.

**Verifier.** DdpInputBody.tsx:38-40 (and DmxInputBody.tsx) stops the single shared listener on unmount; the body lives only in the Graph canvas, which App.tsx:940-952 replaces with HardwarePane on the Hardware and Upload tabs while LEDPreview stays mounted, and nothing else reconfigures it. DdpInput is not a singleton, so unmounting one of two also stops the survivor's feed, which the test shows.

<details><summary>Failing test</summary>

~~~~tsx
// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render } from '@testing-library/react'
import DdpInputBody from '../../../src/components/Canvas/bodies/DdpInputBody'
import { useGraphStore } from '../../../src/state/graphStore'
import { useDdpStore } from '../../../src/state/peripherals/ddpStore'

const ddp = (id: string) => ({
  id, type: 'studioNode', position: { x: 0, y: 0 },
  data: { label: id, nodeType: 'DdpInput', category: 'input', properties: {}, inputs: [], outputs: [] },
})

describe('DDP listener lifetime', () => {
  afterEach(cleanup)

  it('keeps listening when one of two DDP Input bodies unmounts (node deleted)', () => {
    let listening = false
    useDdpStore.setState({
      configure: vi.fn(async () => { listening = true }),
      stop: vi.fn(async () => { listening = false }),
    })
    useGraphStore.setState({ nodes: [ddp('a'), ddp('b')] as never, edges: [], trusted: true, activeGraphId: 'root' } as never)
    const view = render(<><DdpInputBody key="a" nodeId="a" /><DdpInputBody key="b" nodeId="b" /></>)
    expect(listening).toBe(true)
    useGraphStore.setState({ nodes: [ddp('b')] as never })
    view.rerender(<><DdpInputBody key="b" nodeId="b" /></>)
    expect(listening).toBe(true)
  })
})
~~~~

</details>

### R06-02

**Converter source voltage field is hidden on a board that does not hold the battery pack or PD trigger**

- Severity: medium
- Verdict: confirmed
- Location: `src/components/Canvas/bodies/HardwarePartBody.tsx:206-211`

**Trigger.** Put a Battery Pack (one per project) on Board 1. Add a second board, add a Power Converter to Board 2 and open its inspector.

**Expected.** Board 2 has no battery, so its converter's Source voltage field stays editable, matching the Board 2 manifest, which treats the source as typed.

**Actual.** converterSourceFor reads the whole root graph, so the inspector says the source is the battery pack and removes the sourceVoltage field. Board 2's plan still calculates from the converter's typed or default sourceVoltage, which the user cannot see or change.

**Why.** buildHardwareManifest calls converterSourceFor on the nodes of one board partition. BatteryPack and PdTrigger are partitioned by boardId like other parts and are not borrowed across boards as supplies are. The inspector uses rootGraphNodes, so the two disagree. Converter input current and source checks for Board 2 can then rest on a wrong voltage.

**Verifier.** HardwarePartBody.tsx:208 calls converterSourceFor on the whole root graph and line 563 then drops sourceVoltage, while the manifest is built from the board partition (BuildDiagramWorkspace.tsx:251-256, hardwareManifest.ts:1218). BatteryPack is a singleton (hardwarePartCatalog.ts:184), so Board 2 plans from the typed 24 V while its field is hidden.

**Lead read (sample):** holds. HardwarePartBody.tsx:208 reads the whole root graph.

<details><summary>Failing test</summary>

~~~~tsx
// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import HardwarePartBody from '../../../src/components/Canvas/bodies/HardwarePartBody'
import { useGraphStore } from '../../../src/state/graphStore'
import { boardPartition } from '../../../src/build/boardPartition'
import { buildHardwareManifest } from '../../../src/build/hardwareManifest'

const node = (id: string, nodeType: string, properties: Record<string, unknown> = {}) => ({
  id, type: 'studioNode', position: { x: 0, y: 0 },
  data: { label: id, nodeType, category: 'output', properties, inputs: [], outputs: [] },
})

describe('converter on a board without the battery pack', () => {
  afterEach(cleanup)

  it('keeps the Source V field, since that board plans from the typed value', () => {
    const nodes = [
      node('board-root', 'Board'), node('board-2', 'Board'), node('bat', 'BatteryPack'),
      node('conv', 'PowerConverter', { boardId: 'board-2', sourceVoltage: 24 }),
    ]
    useGraphStore.setState({
      nodes: nodes as never, edges: [], graphData: {},
      graphs: { root: { id: 'root', name: 'Main', nodeCount: 0 } }, activeGraphId: 'root',
    } as never)
    const partition = boardPartition(nodes as never, [], 'board-2')
    const item = buildHardwareManifest(partition.nodes, partition.edges).primaryItems.find((i) => i.id === 'conv')
      ?? JSON.stringify(buildHardwareManifest(partition.nodes, partition.edges))
    expect(JSON.stringify(item)).toContain('24 V DC source')

    render(<HardwarePartBody nodeId="conv" nodeType="PowerConverter" />)
    expect(screen.queryByText('Source V')).not.toBeNull()
  })
})
~~~~

</details>

### S02-04

**Button bank name field strips spaces on every keystroke and cannot be cleared**

- Severity: medium
- Verdict: confirmed
- Location: `src/components/Canvas/bodies/HardwarePartBody.tsx:278-280`

**Trigger.** Open a Button's settings and type a two-word name such as 'Next show' into a row's name field, or select all and delete before retyping.

**Expected.** The typed text, including the space, is kept while editing.

**Actual.** The trailing space vanishes as soon as it is typed, giving 'Nextshow'. Deleting the whole name snaps it back to 'Button N'.

**Why.** The input is controlled by entry.label from normalizeButtonBankEntries(props.buttons). Each change writes the raw value, and the next render normalizes it with .trim() and '\|\| Button N' (state/player/buttonBank.ts line 55). The space is therefore removed before the next character arrives.

**Verifier.** HardwarePartBody.tsx:573 renders the name field from normalizeButtonBankEntries, which trims the stored label and replaces an empty one with 'Button N' (buttonBank.ts:55), while line 599 stores each keystroke. Typing 'Next show' gives 'Nextshow', and an emptied field snaps back to 'Button 1'.

<details><summary>Failing test</summary>

~~~~tsx
// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, fireEvent, render } from '@testing-library/react'
import HardwarePartBody from '../../../src/components/Canvas/bodies/HardwarePartBody'
import { useGraphStore } from '../../../src/state/graphStore'

function setBank() {
  useGraphStore.setState({
    nodes: [{
      id: 'bank', type: 'studioNode', position: { x: 0, y: 0 },
      data: {
        label: 'Buttons', nodeType: 'ButtonBank', category: 'input',
        properties: { buttons: [{ id: 'button-1', label: 'Next', pin: 4, pullup: true }] }, inputs: [], outputs: [],
      },
    }] as never, edges: [], graphData: {},
    graphs: { root: { id: 'root', name: 'Main', nodeCount: 0 } }, activeGraphId: 'root',
  } as never)
}
const field = (c: HTMLElement) => c.querySelector('input[aria-label$=" name"]') as HTMLInputElement

describe('button name field', () => {
  afterEach(cleanup)

  it('keeps a space typed between two words', () => {
    setBank()
    const { container } = render(<HardwarePartBody nodeId="bank" nodeType="ButtonBank" />)
    for (const ch of ' show') fireEvent.change(field(container), { target: { value: field(container).value + ch } })
    expect(field(container).value).toBe('Next show')
  })

  it('can be emptied before retyping', () => {
    setBank()
    const { container } = render(<HardwarePartBody nodeId="bank" nodeType="ButtonBank" />)
    fireEvent.change(field(container), { target: { value: '' } })
    expect(field(container).value).toBe('')
  })
})
~~~~

</details>

### R09-02

**Performance Generator time and cursors freeze after seeking backward while playing**

- Severity: medium
- Verdict: confirmed
- Location: `src/components/Canvas/bodies/PerformanceGeneratorBody.tsx:161-167`

**Trigger.** Play a baked show to 2:00, then drag the progress bar back to 0:10 while it is still playing, or press Previous to restart the song.

**Expected.** The time readout, progress bar, timeline cursor and status readouts keep following the audio from the new position.

**Actual.** They stay at the seek target until the audio passes the old position (here about two minutes), while the audio and LEDs play on. A second Previous press then sees posMs &lt;= 3000 and jumps to the previous song instead of restarting.

**Why.** lastStateUpdate is local to the playback effect and only moves when ms - lastStateUpdate > 120. seek() (lines 260-265) sets audio.currentTime and posMs but does not reset lastStateUpdate, and the effect's dependencies do not restart it on a seek. After a backward seek the difference is negative, so setPosMs is not called again until playback passes the previous value. step() at line 271 onward reads the stale posMs.

**Verifier.** PerformanceGeneratorBody.tsx:162-167 updates posMs only when ms - lastStateUpdate > 120, and seek() (line 260) neither resets that closure value nor restarts the effect. After seeking from 120 s to 10 s and advancing the audio to 20 s, the transport position stays at 10000.

<details><summary>Failing test</summary>

~~~~tsx
// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, render, screen } from '@testing-library/react'
import PerformanceGeneratorBody from '../../../src/components/Canvas/bodies/PerformanceGeneratorBody'
import { useMusicStore, type MusicEntry } from '../../../src/state/player/musicStore'
import { waitForMusicLibraryRestore } from '../../../src/state/player/musicLibraryPersistence'
import { useShowPlayback } from '../../../src/state/player/showPlayback'
import { usePlayerTransport } from '../../../src/state/player/playerTransport'
import { useGraphStore } from '../../../src/state/graphStore'
import type { ShowFile } from '../../../src/types/showFile'

vi.mock('../../../src/state/player/showEntryPolicies', () => ({ showEntryPolicies: vi.fn(() => ['resume']) }))

const show: ShowFile = {
  version: 1, songTitle: 'Song', durationMs: 240000, bpm: 120,
  events: [{ t: 0, cmd: 'SET_PATTERN', params: { name: 'SolidColor' } }],
}
const entry: MusicEntry = {
  id: 't', file: new File([new Uint8Array([0])], 'song.mp3', { type: 'audio/mpeg' }),
  analysis: null, show, status: 'done',
}

describe('seek backward while playing', () => {
  let frames: FrameRequestCallback[] = []
  beforeEach(async () => {
    Object.assign(URL, { createObjectURL: () => 'blob:song', revokeObjectURL: () => undefined })
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => { frames.push(cb); return frames.length })
    vi.stubGlobal('cancelAnimationFrame', () => undefined)
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined)
    vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => undefined)
    useGraphStore.getState().loadGraph([], [])
    await waitForMusicLibraryRestore()
    useMusicStore.setState({ entries: [entry] })
  })
  afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks() })

  const frame = () => act(() => { const run = frames; frames = []; run.forEach((cb) => cb(0)) })

  it('keeps following the audio from the new position', async () => {
    const { container } = render(<PerformanceGeneratorBody nodeId="perf" />)
    await screen.findByRole('button', { name: /song\.mp3/ })
    const audio = container.querySelector('audio')!
    let now = 0
    Object.defineProperty(audio, 'currentTime', { configurable: true, get: () => now, set: (v: number) => { now = v } })
    await act(async () => { usePlayerTransport.getState().transport!.toggle() })
    now = 120; frame()
    expect(usePlayerTransport.getState().posMs).toBe(120000)
    act(() => { usePlayerTransport.getState().transport!.seek(10000) })
    now = 20; frame(); frame()
    expect(useShowPlayback.getState().posMs).toBe(20000)
    expect(usePlayerTransport.getState().posMs).toBe(20000)
  })
})
~~~~

</details>

### S02-06

**Escape in a Web Remote text field commits the edit instead of abandoning it**

- Severity: medium
- Verdict: confirmed
- Location: `src/components/Canvas/bodies/WebRemoteBody.tsx:229-232`

**Trigger.** Click a Web Remote control's name, button text, options or range field, type a change, press Escape.

**Expected.** The draft is discarded and the stored value is unchanged.

**Actual.** The typed draft is saved to the control.

**Why.** The Escape branch calls setDraft(value) and then blur() in the same handler. blur() fires onBlur synchronously, before React re-renders, so the onBlur closure still sees the typed draft, finds draft !== value and commits it.

**Verifier.** In WebRemoteBody.tsx:232 the Escape branch calls setDraft(value) and then blur() in the same handler. The onBlur at line 229 runs synchronously with the closure's old draft, so it commits the typed text. The test stores 'typed' where 'old' was expected.

<details><summary>Failing test</summary>

~~~~tsx
// @vitest-environment jsdom
import { render, fireEvent } from '@testing-library/react'
import WebRemoteBody from '../../../src/components/Canvas/bodies/WebRemoteBody'
import { useGraphStore } from '../../../src/state/graphStore'
import { libraryDefaults, NODE_LIBRARY } from '../../../src/state/nodeLibrary'

vi.mock('@xyflow/react', async (orig) => ({
  ...(await orig<typeof import('@xyflow/react')>()),
  useUpdateNodeInternals: () => vi.fn(),
  Handle: () => <span />,
}))

test('Escape in a Web Remote draft field abandons the edit', () => {
  const def = NODE_LIBRARY.find((n) => n.type === 'WebRemoteInput')!
  const controls = [{ id: 'c1', type: 'Button', label: 'Go', properties: { text: 'old' } }]
  useGraphStore.setState({ nodes: [{ id: 'w', type: 'studioNode', position: { x: 0, y: 0 }, data: { label: def.label, nodeType: def.type, category: def.category, properties: { ...libraryDefaults('WebRemoteInput'), controls }, inputs: def.inputs, outputs: def.outputs } }] as never, edges: [] })
  const view = render(<WebRemoteBody nodeId="w" />)
  const edit = view.queryAllByRole('button').find((b) => /edit/i.test(b.textContent + (b.getAttribute('aria-label') ?? '')))!
  fireEvent.click(edit)
  const field = view.getByLabelText('Go button text') as HTMLInputElement
  field.focus()
  fireEvent.change(field, { target: { value: 'typed' } })
  fireEvent.keyDown(field, { key: 'Escape' })
  const stored = (useGraphStore.getState().nodes[0].data.properties.controls as typeof controls)[0]
  expect(stored.properties.text).toBe('old')
})
~~~~

</details>

### S01-04

**Creating a Pattern Collection by dragging a pattern onto empty canvas wires a dead noodle instead of adding the pattern**

- Severity: medium
- Verdict: confirmed
- Location: `src/components/Canvas/CanvasContextMenu.tsx:317-325`

**Trigger.** Drag a Group node's frame output to empty canvas and pick Pattern Collection in the picker.

**Expected.** The pattern is absorbed into the new collection, as when the noodle is dropped on an existing collection. A non-Group source is refused with 'Group your pattern first'.

**Actual.** A noodle is wired into the collection's pattern input. patternIds stays empty, so the collection holds no pattern, and non-Group sources are accepted too.

**Why.** The absorb rule lives only in NodeGraphCanvas.handleConnect (lines 676-692). The picker calls the store's onConnect directly, and completeConnection just adds an edge. PatternCollection's input is a frame port, so the picker offers it for a Group's output.

**Verifier.** placeNode in CanvasContextMenu.tsx:317-325 calls the store's onConnect, which only runs completeConnection (graphStore.ts:1116). The absorb-or-refuse rule for PatternCollection lives only in NodeGraphCanvas.tsx:681-692 (handleConnect), which this path bypasses. The test leaves patternIds empty.

<details><summary>Failing test</summary>

~~~~tsx
// @vitest-environment jsdom
import { render, fireEvent } from '@testing-library/react'
import CanvasContextMenu from '../../../src/components/Canvas/CanvasContextMenu'
import { useGraphStore } from '../../../src/state/graphStore'

test('dragging a Group frame output onto empty canvas and picking Pattern Collection absorbs the pattern', () => {
  useGraphStore.setState({
    nodes: [{ id: 'g1', type: 'studioNode', position: { x: 0, y: 0 }, data: { label: 'My pattern', nodeType: 'Group', category: 'composite', properties: { groupId: 'graph-1' }, inputs: [], outputs: [{ id: 'frame', label: 'Frame', dataType: 'frame' }] } }] as never,
    edges: [],
  })
  const view = render(<CanvasContextMenu x={0} y={0} flowPosition={{ x: 0, y: 0 }} connectFrom={{ nodeId: 'g1', handleId: 'frame', dataType: 'frame' }} onClose={() => {}} />)
  fireEvent.change(view.container.querySelector('input') ?? document.querySelector('input')!, { target: { value: 'Pattern Collection' } })
  const item = Array.from(document.querySelectorAll('button')).find((b) => b.textContent?.includes('Pattern Collection'))!
  expect(item).toBeTruthy()
  fireEvent.click(item)
  const collection = useGraphStore.getState().nodes.find((n) => n.data.nodeType === 'PatternCollection')!
  expect(collection).toBeTruthy()
  expect(collection.data.properties.patternIds).toEqual(['graph-1'])
})
~~~~

</details>

### S01-03

**Arrow-key nudge in the show lane editor does nothing with the default Beat snap**

- Severity: medium
- Verdict: confirmed
- Location: `src/components/Canvas/ShowLaneEditor.tsx:482-491`

**Trigger.** Open the lane editor on a song with beats (Snap defaults to Beat), select an event that sits on a beat and press Right arrow or Shift+Right arrow.

**Expected.** The event moves 10 ms (100 ms with Shift), as the shortcut list says.

**Actual.** The event stays where it is. An event between beats jumps to the nearest beat instead, possibly against the arrow direction.

**Why.** snap starts as modes[0], which is 'beat' when beats exist. The handler nudges by 10 or 100 ms and then passes the result through snapFor. snapTime returns the nearest beat, which is the beat the event just left. The existing test only covers Snap set to none.

**Verifier.** ShowLaneEditor.tsx:486-489 nudges by 10 or 100 ms and then re-snaps with snapFor, so under the default Beat snap an on-beat event returns to its beat. This contradicts the listed shortcut 'Nudge 10 ms (Shift: 100 ms)' at line 1100. The existing test only covers nudging with snap set to none, which is the workaround.

<details><summary>Failing test</summary>

~~~~tsx
// @vitest-environment jsdom
import { render, fireEvent } from '@testing-library/react'
import type { ShowFile } from '../../../src/types/showFile'
import ShowLaneEditor from '../../../src/components/Canvas/ShowLaneEditor'

const show: ShowFile = {
  version: 2, songTitle: 'Lane', durationMs: 10000, bpm: 120, patternSet: ['a'], params: [],
  events: [
    { t: 0, cmd: 'SET_PATTERN', params: { index: 0, name: 'Pulse' } },
    { t: 1000, cmd: 'SET_BRIGHTNESS', params: { value: 180, rampMs: 1000 } },
    { t: 4000, cmd: 'SET_BRIGHTNESS', params: { value: 90 } },
  ],
}
function editor(onCommit: (file: ShowFile) => void) {
  return <ShowLaneEditor show={show} title="Show" sections={[]} beats={[0, 500, 1000, 1500, 2000]} energy={[]} locks={[]} onClose={() => {}} onCommit={onCommit} />
}

test('ArrowRight nudges an on-beat event by 10 ms with the default snap', () => {
  localStorage.clear()
  const onCommit = vi.fn()
  const view = render(editor(onCommit))
  expect((view.getByLabelText('Snap') as HTMLSelectElement).value).toBe('beat')
  fireEvent.click(view.getByRole('button', { name: 'Brightness at 1000 ms' }))
  fireEvent.keyDown(view.getByRole('dialog'), { key: 'ArrowRight' })
  const file = onCommit.mock.calls.at(-1)?.[0] as ShowFile
  expect(file.events.find((e) => e.cmd === 'SET_BRIGHTNESS')?.t).toBe(1010)
})
~~~~

</details>

### S01-02

**Ticking 'set default' on one LED output can save another LED output's settings**

- Severity: medium
- Verdict: confirmed
- Location: `src/components/Canvas/StudioNode.tsx:443-446`

**Trigger.** Place two LED outputs A then B with different data pins or chipsets. With no saved default, tick 'set default' on A.

**Expected.** The saved default holds A's settings.

**Actual.** B's checkbox also turns on, B's effect runs setDefault with B's properties, and the saved default holds B's settings. New LED outputs start with B's wiring.

**Why.** isCustomDefault (lines 1452-1454) is per node type, not per node. After A's onChange saves A, every MatrixOutput node sees isCustomDefault true. Each node's effect then calls setDefault with its own rawProps, and the later one wins. MatrixOutput is not a singleton type.

**Verifier.** isCustomDefault is per node type, so every LED output's effect at StudioNode.tsx:443-446 calls setDefault with its own properties once one box is ticked, and the last effect wins. MatrixOutput is not a singleton (graphNodeHelpers.ts:40). The test saves B's dataPin 18 after ticking A.

**Lead read (sample):** holds. StudioNode.tsx:443-446 runs for every node of the type once the per-type flag is set.

<details><summary>Failing test</summary>

~~~~tsx
// @vitest-environment jsdom
import { render, fireEvent, act } from '@testing-library/react'
import type { Node, NodeProps } from '@xyflow/react'
import StudioNode from '../../../src/components/Canvas/StudioNode'
import { useGraphStore, type StudioNodeData } from '../../../src/state/graphStore'
import { libraryDefaults, NODE_LIBRARY } from '../../../src/state/nodeLibrary'
import { useNodeDefaults } from '../../../src/state/nodeDefaults'

vi.mock('@xyflow/react', async (orig) => ({
  ...(await orig<typeof import('@xyflow/react')>()),
  useUpdateNodeInternals: () => vi.fn(),
  Handle: () => <span />,
}))

function Live({ id }: { id: string }) {
  const node = useGraphStore((s) => s.nodes.find((n) => n.id === id))!
  const props = { id, data: node.data, selected: false } as unknown as NodeProps<Node<StudioNodeData>>
  return <StudioNode {...props} />
}

test('set default on the first LED output saves the first output settings', async () => {
  localStorage.clear()
  const def = NODE_LIBRARY.find((n) => n.type === 'MatrixOutput')!
  const node = (id: string, dataPin: number) => ({ id, type: 'studioNode', position: { x: 0, y: 0 }, data: { label: def.label, nodeType: def.type, category: def.category, properties: { ...libraryDefaults('MatrixOutput'), dataPin }, inputs: def.inputs, outputs: def.outputs } })
  useGraphStore.setState({ nodes: [node('a', 5), node('b', 18)] as never, edges: [] })
  const view = render(<><div data-testid="a"><Live id="a" /></div><div data-testid="b"><Live id="b" /></div></>)
  const box = view.getByTestId('a').querySelector('input[aria-label^="Use these settings as the default"]') as HTMLInputElement
  await act(async () => { fireEvent.click(box) })
  expect(useNodeDefaults.getState().overrides.MatrixOutput.dataPin).toBe(5)
})
~~~~

</details>

### S01-01

**Typing a decimal into an expression-capable field drops the point, so 0.5 becomes 5**

- Severity: medium
- Verdict: confirmed
- Location: `src/components/Canvas/StudioNode.tsx:854-869`

**Trigger.** On a Math node, select the whole value of property a and type the characters 0 . 5 one at a time (same for Clamp, MapRange, Random min/max).

**Expected.** The field shows 0.5 and the property is 0.5.

**Actual.** The field shows 5 and the property is the number 5. Typing 1.5 gives 15.

**Why.** onChange converts any text that Number() accepts into a number at once. The text '0.' gives 0, so 0 is stored. The controlled input re-renders String(0), which is '0', and the point disappears. The next character makes '05', stored as 5.

**Verifier.** StudioNode.tsx:864-867 converts every keystroke that parses as a number, so '0.' is stored as 0, the controlled value at line 862 redraws as '0', and the next '5' gives 5. No draft state holds the partial text. Pasting the value or typing '.5' works around it.

<details><summary>Failing test</summary>

~~~~tsx
// @vitest-environment jsdom
import { render, fireEvent } from '@testing-library/react'
import type { Node, NodeProps } from '@xyflow/react'
import StudioNode from '../../../src/components/Canvas/StudioNode'
import { useGraphStore, type StudioNodeData } from '../../../src/state/graphStore'
import { libraryDefaults, NODE_LIBRARY } from '../../../src/state/nodeLibrary'

vi.mock('@xyflow/react', async (orig) => ({
  ...(await orig<typeof import('@xyflow/react')>()),
  useUpdateNodeInternals: () => vi.fn(),
  Handle: () => <span />,
}))

function Live() {
  const node = useGraphStore((s) => s.nodes[0])
  const props = { id: node.id, data: node.data, selected: false } as unknown as NodeProps<Node<StudioNodeData>>
  return <StudioNode {...props} />
}

test('typing 0.5 into Math a stores 0.5', () => {
  const def = NODE_LIBRARY.find((n) => n.type === 'Math')!
  useGraphStore.setState({ nodes: [{ id: 'm', type: 'studioNode', position: { x: 0, y: 0 }, data: { label: def.label, nodeType: 'Math', category: def.category, properties: { ...libraryDefaults('Math'), a: 3 }, inputs: def.inputs, outputs: def.outputs } }] as never, edges: [] })
  const view = render(<Live />)
  const field = () => view.getByLabelText('a value or expression') as HTMLInputElement
  fireEvent.change(field(), { target: { value: '0' } })
  fireEvent.change(field(), { target: { value: `${field().value}.` } })
  fireEvent.change(field(), { target: { value: `${field().value}5` } })
  expect(useGraphStore.getState().nodes[0].data.properties.a).toBe(0.5)
})
~~~~

</details>

### S05-03

**Clicking a placed widget without moving it adds an undo step and erases Redo**

- Severity: medium
- Verdict: confirmed
- Location: `src/components/DisplayEditor/DisplayEditor.tsx:670-689`

**Trigger.** Make an edit in the display editor, press Ctrl+Z, then click any placed widget without dragging it.

**Expected.** Selecting a widget leaves the history unchanged, so Redo still works.

**Actual.** A history snapshot is pushed and the redo stack is cleared; the next Undo appears to do nothing.

**Why.** endGesture passes the move's widget id to adoptDisplayWidgets, which always returns a new `{ ...document, widgets }` object for a non-empty id list. The `next !== persisted` guard at line 683 is therefore true even with no change. setDisplayDocument builds new displayDocuments, the temporal equality check compares references, and zundo records the step and drops futureStates.

**Verifier.** endGesture (DisplayEditor.tsx:679-688) always passes the draft through adoptDisplayWidgets, which returns a new object for any non-empty id list (displayEditor.ts:756), so the `next !== persisted` guard never stops a motionless click. setDisplayDocument then stores a fresh normalized document and zundo records it; the test shows past going 1 to 2 and future 1 to 0.

<details><summary>Failing test</summary>

~~~~tsx
// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render } from '@testing-library/react'
import DisplayEditor from '../../../src/components/DisplayEditor/DisplayEditor'
import { createDisplayDocument } from '../../../src/state/displays/displayEditor'
import { useGraphStore } from '../../../src/state/graphStore'
import { useUiStore } from '../../../src/state/uiStore'

const flush = () => act(() => { vi.advanceTimersByTime(1000) })

describe('S05-03', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    HTMLElement.prototype.setPointerCapture = () => {}
    useGraphStore.getState().loadGraph([], [])
    useGraphStore.getState().setDisplayDocument(createDisplayDocument('panel', 320, 240))
    useUiStore.setState({ workspaceMode: 'graph', designWorkspaceView: { kind: 'display', displayId: 'panel' } })
  })
  afterEach(() => { cleanup(); vi.useRealTimers() })

  it('a click that moves nothing keeps Redo', () => {
    const view = render(<DisplayEditor />)
    flush()
    useGraphStore.temporal.getState().clear()
    fireEvent.click(view.getByRole('button', { name: 'Add Button widget' }))
    flush()
    fireEvent.click(view.getByRole('button', { name: 'Add Text widget' }))
    flush()
    act(() => { useGraphStore.temporal.getState().undo() })
    flush()
    const before = useGraphStore.temporal.getState()
    const past = before.pastStates.length
    expect(before.futureStates.length).toBe(1)

    const widget = view.getByRole('button', { name: /Button, Button\. Position/ })
    fireEvent.pointerDown(widget, { button: 0, pointerId: 1, clientX: 10, clientY: 10 })
    fireEvent.pointerUp(widget, { button: 0, pointerId: 1, clientX: 10, clientY: 10 })
    flush()

    const after = useGraphStore.temporal.getState()
    expect({ past: after.pastStates.length, future: after.futureStates.length }).toEqual({ past, future: 1 })
  })
})
~~~~

</details>

### S05-04

**Deleting a widget in a design shared by two panels removes the second panel's wires without the wired-widget confirmation**

- Severity: medium
- Verdict: confirmed
- Location: `src/components/DisplayEditor/DisplayEditor.tsx:794-826`

**Trigger.** Two Transport Display nodes name the same displayId. A reading widget's input is wired only on the second one (the second in node order). Delete that widget in the editor.

**Expected.** The 'Delete wired widget?' confirmation appears whenever any panel's wire would be removed.

**Actual.** The widget is deleted with no prompt and the second panel's wire is pruned.

**Why.** The wired check uses `find` and inspects only the first TransportDisplay with that displayId and its Touch Input. setDisplayDocument then syncs display ports for every panel naming the document and prunes edges on removed ports. Sharing a document between panels is supported.

**Verifier.** removeSelection looks for wires only on the first TransportDisplay naming the design and on its Touch node (DisplayEditor.tsx:794-814, `.find`), while sharing a design between panels is supported (adoptScreenDesign, graphStore.ts). With the wire only on the second panel the test sees no confirmation, and the widget is removed. Undo can restore it, so medium.

<details><summary>Failing test</summary>

~~~~tsx
// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render } from '@testing-library/react'
import DisplayEditor from '../../../src/components/DisplayEditor/DisplayEditor'
import { createDisplayDocument } from '../../../src/state/displays/displayEditor'
import { useGraphStore, type StudioNode } from '../../../src/state/graphStore'
import { useUiStore } from '../../../src/state/uiStore'

afterEach(cleanup)

const panel = (id: string) => ({
  id, type: 'studioNode', position: { x: 0, y: 0 },
  data: {
    label: id, nodeType: 'TransportDisplay', category: 'output',
    properties: { tftLayout: 'Custom design', displayId: 'panel' }, inputs: [], outputs: [],
  },
}) as unknown as StudioNode

describe('S05-04', () => {
  it('asks before pruning a wire into the second panel showing the design', async () => {
    useGraphStore.getState().loadGraph([], [])
    useGraphStore.getState().setDisplayDocument(createDisplayDocument('panel', 320, 240))
    useGraphStore.setState({ nodes: [panel('one'), panel('two')] })
    const confirm = vi.fn().mockResolvedValue(false)
    useUiStore.setState({
      requestConfirm: confirm,
      workspaceMode: 'graph',
      designWorkspaceView: { kind: 'display', displayId: 'panel' },
    })
    const view = render(<DisplayEditor />)
    fireEvent.click(view.getByRole('button', { name: 'Add Numeric Readout widget' }))
    act(() => {
      useGraphStore.setState({
        edges: [{ id: 'wired', source: 'src', sourceHandle: 'out', target: 'two', targetHandle: 'widget:numeric-readout:value' }],
      })
    })
    expect(useGraphStore.getState().displayDocuments.panel.widgets[0].id).toBe('numeric-readout')
    expect(useGraphStore.getState().edges).toHaveLength(1)

    await act(async () => { fireEvent.click(view.getByRole('button', { name: 'Delete widget' })) })

    expect(confirm).toHaveBeenCalledTimes(1)
    expect(useGraphStore.getState().edges).toHaveLength(1)
  })
})
~~~~

</details>

### S05-05

**Preview of a Step Control or slider rounds values to the step's decimals and sends a value the board never sends**

- Severity: medium
- Verdict: confirmed
- Location: `src/components/DisplayEditor/displayRunPreview.ts:51-57`

**Trigger.** Step Control with Minimum 0.5, Maximum 10.5, Step 1: press + from the start value.

**Expected.** The preview outputs 1.5 then 2.5, as the firmware's min plus step arithmetic does.

**Actual.** The preview outputs 2 and then further rounded values.

**Why.** snapDisplayControlValue takes its precision only from `step` and applies toFixed to `min + n*step`. With step 1, 1.5 rounds to 2. The LVGL emitter's _cdSetStep and slider handlers compute the value from min and step with no such rounding, so the two differ.

**Verifier.** snapDisplayControlValue rounds to the step's decimal places only, ignoring the minimum's (displayRunPreview.ts:51-57). The firmware's _cdSetStep keeps min + n*step unrounded (customDisplayLvglCpp.ts:1276-1279). With min 0.5 and step 1, two presses of + give 2 then 4 in preview against 1.5 then 2.5 on the board; it needs a minimum finer than the step, so medium.

**Lead read (sample):** holds. displayRunPreview.ts:55-56 rounds to the step's decimals only.

<details><summary>Failing test</summary>

~~~~tsx
import { describe, expect, it } from 'vitest'
import { stepDisplayControlValue } from '../../../src/components/DisplayEditor/displayRunPreview'
import { displayControlStartValue } from '../../../src/state/displays/displayRegistry'
import type { DisplayWidget } from '../../../src/state/displays/displayDocument'

// _cdSetStep: minimum + roundf((value - minimum) / step) * step, clamped; no decimal rounding.
const firmware = (value: number, min: number, max: number, step: number) =>
  Math.min(max, Math.max(min, min + Math.round((value - min) / step) * step))

describe('S05-05', () => {
  it('+ on a 0.5-offset Step Control sends what the board sends', () => {
    const widget = { id: 's', type: 'Step Control', label: 'S', properties: { min: 0.5, max: 10.5, step: 1 } } as DisplayWidget
    const start = displayControlStartValue(widget)!
    const first = stepDisplayControlValue(widget, start, 1)
    const second = stepDisplayControlValue(widget, first, 1)
    const boardFirst = firmware(start + 1, 0.5, 10.5, 1)
    expect([first, second]).toEqual([boardFirst, firmware(boardFirst + 1, 0.5, 10.5, 1)])
  })
})
~~~~

</details>

### S08-04

**First project guide counts blockers with one-board validators on a multi-board project**

- Severity: medium
- Verdict: confirmed
- Location: `src/components/FirstProject/FirstProjectGuide.tsx:121-126`

**Trigger.** Project with two boards, each with its own LED output, that is valid per board, for example both outputs on the same data GPIO number.

**Expected.** The guide agrees with Checks and the deploy gate, which validate each board separately, and moves past the fix-checks step.

**Actual.** The guide runs buildGraphDiagnostics and findDeployBlockingErrors over the whole root graph, so it can report blockers that Checks does not show and stays on that step.

**Why.** GraphHealthDrawer switches to buildBoardDiagnostics for multi-board graphs, and multiBoardValidation.ts documents that the one-board validators know nothing about boards. The guide never partitions by board, so resources on different boards are judged as sharing one controller.

**Verifier.** FirstProjectGuide.tsx:121-126 runs buildGraphDiagnostics and findDeployBlockingErrors over the whole root graph, while GraphHealthDrawer.tsx:161-169 validates board by board (utils/multiBoardValidation.ts). In the test, buildBoardDiagnostics reports no errors for two boards sharing data pin 5, yet the guide says one thing blocks upload.

<details><summary>Failing test</summary>

~~~~tsx
// @vitest-environment jsdom
import { act, render } from '@testing-library/react'
import FirstProjectGuide from '../../../src/components/FirstProject/FirstProjectGuide'
import { useFirstProjectGuide } from '../../../src/state/firstProjectGuideStore'
import { ROOT_GRAPH_ID, rootGraphEdges, rootGraphNodes, useGraphStore, type StudioNode } from '../../../src/state/graphStore'
import { useUiStore } from '../../../src/state/uiStore'
import { useUploadStore } from '../../../src/state/upload/uploadStore'
import { NODE_LIBRARY, libraryDefaults } from '../../../src/state/nodeLibrary'
import { buildBoardDiagnostics, boardFqbnTargets } from '../../../src/utils/multiBoardValidation'

function node(id: string, nodeType: string, properties: Record<string, unknown> = {}): StudioNode {
  const d = NODE_LIBRARY.find((e) => e.type === nodeType)
  return { id, type: 'studioNode', position: { x: 0, y: 0 }, data: {
    label: d?.label ?? nodeType, nodeType, category: d?.category ?? 'output',
    properties: { ...libraryDefaults(nodeType), ...properties }, inputs: d?.inputs ?? [], outputs: d?.outputs ?? [],
  } } as StudioNode
}
const edge = (id: string, source: string, target: string) => ({ id, source, sourceHandle: 'frame', target, targetHandle: 'frame' })

it('counts no blockers when every board is valid by itself', () => {
  localStorage.clear()
  useUiStore.setState({ workspaceMode: 'graph', activeBoardId: 'board-root' })
  useUploadStore.setState({ selectedFqbn: 'esp32:esp32:esp32', helper: null, ports: [], portsScanned: true, selectedPort: '', status: { phase: 'idle', message: '' } })
  useGraphStore.getState().loadGraph([
    node('board-root', 'Board', { profileId: 'esp32-devkit-v1-30pin-esp32d' }),
    node('board-2', 'Board', { profileId: 'esp32-devkit-v1-30pin-esp32d' }),
    node('fire', 'Fire'), node('fire2', 'Fire'),
    node('out', 'MatrixOutput', { dataPin: 5 }), node('out2', 'MatrixOutput', { dataPin: 5, boardId: 'board-2' }),
  ], [edge('e1', 'fire', 'out'), edge('e2', 'fire2', 'out2')] as never, { activeGraphId: ROOT_GRAPH_ID, graphs: { [ROOT_GRAPH_ID]: { id: ROOT_GRAPH_ID, name: 'Main' } } })
  const s = useGraphStore.getState()
  const nodes = rootGraphNodes(s)
  const perBoard = buildBoardDiagnostics(nodes, rootGraphEdges(s), {
    targets: boardFqbnTargets(nodes, undefined, 'board-root', 'esp32:esp32:esp32'), defaultFqbn: 'esp32:esp32:esp32', target: 'matrix', capabilityNodes: nodes,
  }).filter((i) => i.severity === 'error')
  expect(perBoard.map((i) => i.title)).toEqual([])
  useFirstProjectGuide.setState({ visible: true, listOpen: false, skipped: ['look'], baseline: null, uploaded: false, offered: true })
  const { container } = render(<FirstProjectGuide />)
  const strip = container.querySelector('[aria-label="First project guide"]')!
  act(() => {})
  expect(strip.textContent).not.toMatch(/blocks? upload/)
})
~~~~

</details>

### R06-03

**I2C address repair refuses because a device on another board uses the offered address**

- Severity: medium
- Verdict: confirmed
- Location: `src/components/GraphHealth/GraphHealthDrawer.tsx:395-396`

**Trigger.** Two boards of the same profile. Board 1 has two I2C OLEDs both at 0x3C; Board 2 has an OLED at 0x3D on the same default SDA/SCL numbers. Click 'Use 0x3D' on Board 1's card.

**Expected.** The repair sets 0x3D, since Board 1's I2C bus has nothing at that address.

**Actual.** i2cStrapAddressAvailable is run over the root graph, finds Board 2's 0x3D device with matching GPIO numbers, and reports 'That address is no longer free'. The card stays and the button never works.

**Why.** The card is produced from a per-board partition, where freeStrapAddress sees only that board's devices. The re-check matches devices only by SDA and SCL numbers, so on the root graph it merges the physically separate buses of different boards.

**Verifier.** GraphHealthDrawer.tsx:395-396 runs i2cStrapAddressAvailable over rootGraphNodes, although the card's address came from freeStrapAddress on one board's partition (validateGraph.ts:1497). i2cBusAddresses (boardPinValidation.ts) matches on GPIO numbers only, so Board 2's device blocks the repair with 'That address is no longer free'. The user can still set the address by hand.

<details><summary>Failing test</summary>

~~~~tsx
// @vitest-environment jsdom
import { fireEvent, render, within } from '@testing-library/react'
import GraphHealthDrawer from '../../../src/components/GraphHealth/GraphHealthDrawer'
import { ROOT_GRAPH_ID, useGraphStore, type StudioNode } from '../../../src/state/graphStore'
import { useUiStore } from '../../../src/state/uiStore'
import { useUploadStore } from '../../../src/state/upload/uploadStore'
import { NODE_LIBRARY, libraryDefaults } from '../../../src/state/nodeLibrary'

function node(id: string, nodeType: string, properties: Record<string, unknown> = {}): StudioNode {
  const d = NODE_LIBRARY.find((e) => e.type === nodeType)
  return { id, type: 'studioNode', position: { x: 0, y: 0 }, data: {
    label: d?.label ?? nodeType, nodeType, category: d?.category ?? 'input',
    properties: { ...libraryDefaults(nodeType), ...properties }, inputs: d?.inputs ?? [], outputs: d?.outputs ?? [],
  } } as StudioNode
}
const sensor = (id: string, i2cAddress: string, extra = {}) => node(id, 'EnvironmentInput', {
  partId: 'adafruit-bme280-environment-sensor', i2cAddress, sdaPin: 21, sclPin: 22, ...extra,
})
const board = (id: string) => node(id, 'Board', { profileId: 'esp32-devkit-v1-30pin-esp32d' })

it('moves Board 1 to an address only Board 2 uses', () => {
  useUploadStore.setState({ selectedFqbn: 'esp32:esp32:esp32' })
  useUiStore.setState({ graphHealthOpen: true, workspaceMode: 'graph', activeBoardId: 'board-root', designWorkspaceView: { kind: 'graph' } })
  useGraphStore.getState().loadGraph([
    board('board-root'), board('board-2'),
    sensor('env-a', '0x77'), sensor('env-b', '0x77'), sensor('env-c', '0x76', { boardId: 'board-2' }),
  ], [], { activeGraphId: ROOT_GRAPH_ID, graphs: { [ROOT_GRAPH_ID]: { id: ROOT_GRAPH_ID, name: 'Main' } } })
  render(<GraphHealthDrawer />)
  const card = document.querySelector('button') && [...document.querySelectorAll('article')].find((a) => /Use 0x76/.test(a.textContent ?? '')) as HTMLElement
  fireEvent.click(within(card).getByRole('button', { name: 'Use 0x76' }))
  const b = useGraphStore.getState().nodes.find((e) => e.id === 'env-b')
  console.log(useUiStore.getState().statusText)
  expect(b?.data.properties.i2cAddress).toBe('0x76')
})
~~~~

</details>

### S04-02

**Choosing 'Controller pin' on a full board silently assigns GPIO 0**

- Severity: medium
- Verdict: confirmed
- Location: `src/components/Hardware/BoardPinPicker.tsx:136-161`

**Trigger.** A part has a line on a GPIO expander or external ADC, every suitable controller pin is already taken, and the user picks 'Controller pin' for that line.

**Expected.** The option is disabled or the change is refused with a reason, as the keypad wiring picker does when there are not enough free pins.

**Actual.** The line is set to GPIO 0 with no message. On ESP32 this is a boot strapping pin, and the pin may be one the allocator would never pick.

**Why.** toBoard calls assignPartPins for one pin of the required capability. When the board is full the result is not ok. The code then calls props.onChange with 0 as the fallback instead of leaving the value unchanged or reporting the failure. The option that triggers this is never disabled.

**Verifier.** toBoard() at BoardPinPicker.tsx:141-144 calls onChange(0) when assignPartPins finds no free pin, and the 'Controller pin' option (line 161) is disabled only for ADC-pair lines, so nothing upstream guards it. The test fills every safe pin on an ESP32 38-pin DevKit and sees onChange(0). One correction to the report: the GPIO picker that then appears can show a pin note or an 'Also assigned to' warning, but the boot-strap pin has already been stored without refusal.

**Lead read (sample):** holds. BoardPinPicker.tsx:144 stores 0 when no pin is free.

<details><summary>Failing test</summary>

~~~~tsx
// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import BoardPinPicker from '../../../src/components/Hardware/BoardPinPicker'
import { ROOT_GRAPH_ID, useGraphStore, type StudioNode } from '../../../src/state/graphStore'
import { libraryDefaults, NODE_LIBRARY } from '../../../src/state/nodeLibrary'
import { useUploadStore } from '../../../src/state/upload/uploadStore'
import { registerParts } from '../../../src/build/parts/partCatalogue'
import { PART_MANIFEST_VERSION } from '../../../src/build/parts/manifest/vocabulary'
import { boardProfileById } from '../../../src/build/boards/boardProfiles'

function node(id: string, nodeType: string, properties: Record<string, unknown> = {}): StudioNode {
  const definition = NODE_LIBRARY.find((entry) => entry.type === nodeType)!
  return {
    id, type: 'studioNode', position: { x: 0, y: 0 },
    data: {
      label: definition.label, nodeType, category: definition.category,
      properties: { ...libraryDefaults(nodeType), ...properties },
      inputs: definition.inputs, outputs: definition.outputs,
    },
  } as StudioNode
}

describe('S04-02', () => {
  it('does not put a line on GPIO 0 when the board is full', () => {
    registerParts([{
      manifestVersion: PART_MANIFEST_VERSION, revision: 1, partId: 'test-pcf', label: 'Test PCF board',
      partTypes: ['GpioExpander'], categories: [], verification: 'reviewed',
      sources: [{ facts: ['dimensionsMm'], ref: 'https://example.test/datasheet' }],
      dimensionsMm: { width: 25, height: 30 }, pinLabelsLeftToRight: ['VCC', 'GND', 'SCL', 'SDA'], supplyRail: 'v3v3',
      gpioExpander: { device: 'PCF8574', i2cAddresses: [0x20], defaultI2cAddress: 0x20 },
    } as never], 'downloaded')
    const profile = boardProfileById('esp32-generic-devkit-38pin')!
    const fill = profile.pinSafety!.safeGeneralPurpose!.map((pin, i) => node(`t${i}`, 'TouchButtonInput', { pin }))
    const touch = node('touch', 'TouchButtonInput', { pin: { part: 'gpx', pin: 3 } })
    useGraphStore.setState({
      nodes: [node('board', 'Board', { profileId: profile.id }), node('gpx', 'GpioExpander', { partId: 'test-pcf' }), touch, ...fill],
      edges: [], activeGraphId: ROOT_GRAPH_ID,
    })
    useUploadStore.setState({ selectedFqbn: 'esp32:esp32:esp32' })
    const onChange = vi.fn()
    render(
      <BoardPinPicker nodeId="touch" nodeType="TouchButtonInput" propertyKey="pin"
        properties={touch.data.properties as Record<string, unknown>} value={0} ariaLabel="SIG" onChange={onChange} />,
    )
    fireEvent.change(screen.getByRole('combobox', { name: 'SIG wired to' }), { target: { value: '' } })
    expect(onChange).not.toHaveBeenCalledWith(0)
  })
})
~~~~

</details>

### S04-01

**Stereo VU rails of unequal length are drawn wrongly on the bench, with dark or misplaced LEDs**

- Severity: medium
- Verdict: confirmed
- Location: `src/components/Hardware/HardwarePane.tsx:933-984`

**Trigger.** Add a stereo VU pair and give the two rails different LED counts, for example left 10 and right 30. For the second failure, use counts long enough that the bench draws the longer rail broken, with the shorter rail's DIN at the Bottom.

**Expected.** The shorter rail is drawn short inside the pair's box, as the comment at useBenchParts.ts line 243 states, and every one of its LEDs previews in its correct place.

**Actual.** The shorter rail is stretched to the full box height, so its emitters are oversized and its length looks equal to the longer one. When the run is broken, the shorter rail uses the longer rail's cell positions, so with DIN Bottom the wire index goes negative and its lower LEDs stay dark.

**Why.** useBenchParts.ts lines 242-269 sizes the footprint and the broken run from max(left, right). HardwarePane passes each side its own count but the shared run computed for that maximum, and sets only a width, never a per-side height. HardwarePane.module.css makes .vuRail top:0 and bottom:0 and its svg height:100%. HardwareVuRailPreview.tsx lines 36-64 takes rows and span from run when present, with viewBox height span and preserveAspectRatio none, and computes wireIndex as count - position - 1 for DIN Bottom.

**Verifier.** HardwarePane.tsx:933-984 gives both rails the same full-height box (HardwarePane.module.css:253-290) with no per-rail height, so a shorter unbroken rail is stretched, and it passes the pair's single brokenRuns entry, built from the longer count (useBenchParts.ts:245-259), to both rails. HardwareVuRailPreview then computes count - position - 1 for positions beyond its own count, which goes negative with DIN Bottom. Both tests fail: 11 dark drawn LEDs on a 40-LED rail beside a 200-LED one, and a 4-LED rail drawn at twice the pitch of an 8-LED one.

<details><summary>Failing test</summary>

~~~~tsx
// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import HardwarePane from '../../../src/components/Hardware/HardwarePane'
import { HARDWARE_SHELF_HOST_ID } from '../../../src/components/Hardware/HardwarePartsShelf'
import { ROOT_GRAPH_ID, useGraphStore } from '../../../src/state/graphStore'
import { usePreviewStore } from '../../../src/state/previewStore'
import { useUiStore } from '../../../src/state/uiStore'
import { useUploadStore } from '../../../src/state/upload/uploadStore'
import { NODE_LIBRARY } from '../../../src/state/nodeLibrary'
import { DEFAULT_BOARD_PROFILE_ID, ROOT_BOARD_NODE_ID } from '../../../src/build/hardware'

function node(type: string, id: string, properties: Record<string, unknown> = {}) {
  const definition = NODE_LIBRARY.find((entry) => entry.type === type)!
  return {
    id, type: 'studioNode', position: { x: 0, y: 0 }, hidden: type === 'Board',
    data: {
      label: definition.label, nodeType: definition.type, category: definition.category,
      properties, inputs: definition.inputs, outputs: definition.outputs,
    },
  }
}

function setup(nodes: unknown[], fqbn: string) {
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })
  useGraphStore.setState({
    nodes: nodes as never, edges: [], activeGraphId: ROOT_GRAPH_ID,
    graphs: { [ROOT_GRAPH_ID]: { id: ROOT_GRAPH_ID, name: 'Main' } }, graphData: {},
  })
  useUploadStore.setState({ selectedFqbn: fqbn })
  useUiStore.setState({
    hardwarePaneTab: 'hardware', viewCenter: { x: 0, y: 0 }, sidebarOpen: false, previewPanelOpen: false,
    hardwareInspectorNodeId: null, controllerHintDismissed: false, activeBoardId: ROOT_BOARD_NODE_ID,
  })
  return render(<><div id={HARDWARE_SHELF_HOST_ID} /><HardwarePane /></>)
}

function rails(leftLedCount: number, rightLedCount: number) {
  const { container } = setup([
    node('Board', ROOT_BOARD_NODE_ID, { profileId: DEFAULT_BOARD_PROFILE_ID }),
    node('StereoVuMeter', 'vu', { leftLedCount, rightLedCount, leftDataPin: 4, rightDataPin: 5, leftDirection: 'Bottom' }),
  ], 'esp32:esp32:esp32s3')
  const pair = container.querySelector('[aria-label="Stereo VU Meter paired LED strings"]')!
  return [...pair.children] as HTMLElement[]
}

describe('S04-01', () => {
  it('lights every drawn LED of a shorter rail that is fed a full-scale signal', () => {
    const pixels = Array.from({ length: 40 }, () => ({ r: 255, g: 255, b: 255 }))
    usePreviewStore.getState().setOutputs(new Map([['vu', { vu: { left: pixels, right: [] } }]]), 255)
    const [left] = rails(40, 200)
    const fills = [...left.querySelectorAll('svg > g')].map((g) => g.getAttribute('fill'))
    expect(fills.length).toBeGreaterThan(0)
    expect(fills.filter((fill) => fill === 'rgb(0 0 0)')).toHaveLength(0)
  })

  it('draws the shorter rail shorter, at the same LED pitch as the longer one', () => {
    const pitch = rails(4, 8).map((wrap) => {
      const svg = wrap.querySelector('svg') as SVGSVGElement
      const span = Number(svg.getAttribute('viewBox')!.split(' ')[3])
      // Fraction of the pair's box this rail is given; 1 (full height) when nothing limits it.
      const own = [wrap, svg as unknown as HTMLElement].map((el) => el.style.height).find((h) => h.endsWith('%'))
      return (own ? parseFloat(own) / 100 : 1) / span
    })
    expect(pitch[0]).toBeCloseTo(pitch[1], 6)
  })
})
~~~~

</details>

### R05-01

**Copy Share Link during PANIC puts PANIC's zeros (brightness 0, pinned values 0/false) into the shared project**

- Severity: medium
- Verdict: confirmed
- Location: `src/components/MenuBar/MenuBar.tsx:302-308`

**Trigger.** Set the Board brightness to 200 and pin a property in the Control Deck. Press PANIC (F8). Without pressing Restore, choose Copy Share Link and open the link.

**Expected.** The link carries the values PANIC is holding for Restore, as autosave, project files and Community Share do (captureWorkspace and withPanicRestored).

**Actual.** The link carries the blacked-out graph. The recipient's project has Board brightness 0 and zeroed pins, with no PANIC state and no Restore, so the output stays dark.

**Why.** handleCopyShareLink reads nodes and graphData straight from useGraphStore.getState() and passes them to buildShareUrl. blackedOut() in graphStore.ts has written zeros into those node properties and keeps the real values only in panicRestoreValues. buildShareUrl only strips runtime fields, so nothing puts the values back. The neighbouring handleCommunityShare uses captureWorkspace, which does.

**Verifier.** MenuBar.tsx handleCopyShareLink (about line 302) reads nodes and graphData straight from useGraphStore without withPanicRestored or captureWorkspace, which handleCommunityShare does use. The test decodes the copied link and finds Board brightness 0 instead of 200. The menu item is not disabled during PANIC.

<details><summary>Failing test</summary>

~~~~tsx
// @vitest-environment jsdom
import { fireEvent, render, waitFor } from '@testing-library/react'
import MenuBar from '../../../src/components/MenuBar/MenuBar'
import { useGraphStore } from '../../../src/state/graphStore'
import { readSharedWorkspace } from '../../../src/utils/shareGraph'

it('copies the values PANIC holds, not its zeros', async () => {
  const writeText = vi.fn<(t: string) => Promise<void>>().mockResolvedValue()
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
  useGraphStore.getState().loadGraph([{ id: 'board-root', type: 'studioNode', position: { x: 0, y: 0 },
    data: { label: 'Board', nodeType: 'Board', category: 'output', properties: { brightness: 200 }, inputs: [], outputs: [] } }] as never, [])
  useGraphStore.getState().panic()
  expect(useGraphStore.getState().panicActive).toBe(true)
  const { getByRole } = render(<MenuBar />)
  fireEvent.click(getByRole('button', { name: 'File menu' }))
  fireEvent.click(getByRole('menuitem', { name: 'Copy Graph Link' }))
  await waitFor(() => expect(writeText).toHaveBeenCalled())
  window.location.hash = new URL(writeText.mock.calls[0][0]).hash
  const read = readSharedWorkspace() as unknown as { workspace?: { nodes: Array<{ id: string; data: { properties: Record<string, unknown> } }> } }
  const nodes = (read.workspace ?? (read as never as { nodes: never[] })).nodes as Array<{ id: string; data: { properties: Record<string, unknown> } }>
  expect(nodes.find((n) => n.id === 'board-root')?.data.properties.brightness).toBe(200)
})
~~~~

</details>

### S08-02

**MIDI bindings stay dead after closing the Control Deck while it is listening**

- Severity: medium
- Verdict: confirmed
- Location: `src/components/PerformanceDeck/PerformanceDeckMidiBridge.tsx:13-17`

**Trigger.** Open the Control Deck, press Learn MIDI (pin, morph or Panic), then close the deck with the x button, F8 or Escape before sending any MIDI.

**Expected.** Closing the deck cancels learn mode and existing bindings, including a panic footswitch, keep working.

**Actual.** midiLearnTarget stays set, so the bridge drops every MIDI event. The only capture subscriber was unmounted with the deck. On reopening, the next message is consumed as the pending binding.

**Why.** The bridge returns early while midiLearnTarget is non-null. setDeckOpen and toggleDeck in performanceDeckSessionStore.ts only change deckOpen and never cancel the learn target. The capture effect lives in PerformanceDeck.tsx, which is not mounted while the deck is closed.

**Verifier.** PerformanceDeckMidiBridge.tsx:16 drops every event while midiLearnTarget is set, and only the deck's own effect (PerformanceDeck.tsx:57-74) consumes and clears it. Neither setDeckOpen (performanceDeckSessionStore.ts:51) nor the App.tsx:724 Escape path cancels learn, despite the comment there. The test's control press works before Learn and fails after the deck is closed.

<details><summary>Failing test</summary>

~~~~tsx
// @vitest-environment jsdom
import { act, fireEvent, render } from '@testing-library/react'
import PerformanceDeck from '../../../src/components/PerformanceDeck/PerformanceDeck'
import PerformanceDeckMidiBridge from '../../../src/components/PerformanceDeck/PerformanceDeckMidiBridge'
import { MidiEngine } from '../../../src/midi/midiEngine'
import { useGraphStore } from '../../../src/state/graphStore'
import { usePerformanceDeckSession } from '../../../src/state/player/performanceDeckSessionStore'

function Host() {
  const open = usePerformanceDeckSession((s) => s.deckOpen)
  return <>{open && <PerformanceDeck />}<PerformanceDeckMidiBridge /></>
}

it('a bound panic control works after the deck is closed mid-learn', () => {
  useGraphStore.getState().loadGraph([], [])
  useGraphStore.getState().addMidiBinding({ target: { kind: 'action', action: { type: 'panic' } }, message: 'note', channel: 0, number: 40 })
  usePerformanceDeckSession.setState({ deckOpen: true, midiLearnTarget: null })
  const view = render(<Host />)
  // Control: the binding works before any learn is armed.
  act(() => { MidiEngine.instance.handleMessage(new Uint8Array([0x90, 40, 127])) })
  expect(useGraphStore.getState().panicActive).toBe(true)
  act(() => { useGraphStore.getState().restorePanic() })
  fireEvent.click(view.getByRole('button', { name: 'Learn MIDI for Panic' }))
  fireEvent.click(view.getByRole('button', { name: 'Close Control Deck' }))
  act(() => { MidiEngine.instance.handleMessage(new Uint8Array([0x90, 40, 127])) })
  expect(useGraphStore.getState().panicActive).toBe(true)
})
~~~~

</details>

### S05-01

**Preview stops working around a standalone Stereo VU: the render loop never starts, or the LED canvas stays blank after switching back to a matrix**

- Severity: medium (reported as high)
- Verdict: confirmed
- Location: `src/components/Preview/LEDPreview.tsx:634-1127`

**Trigger.** A: the preview mounts on a project with a Stereo VU Meter, empty targetOutputId and no matrix/HUB75 output. B: start on a matrix project, delete the LED output so only the standalone VU remains, then add an LED Matrix again.

**Expected.** The evaluation loop runs whether or not the main canvas is shown, and draws to whichever canvas is currently mounted.

**Actual.** A: the effect returns at `if (!canvas) return`, so no rAF loop starts; VU rails and node previews never update, and adding a matrix does not restart it. B: the loop keeps drawing to the detached canvas and the new canvas stays blank until reload.

**Why.** `standaloneVu` removes the canvas element (line 1606, `{!standaloneVu && ...}`). The only effect that creates the renderer and starts the loop depends on `[shapeCanvas, canvas2d]`, neither of which changes when `standaloneVu` flips. It captures `canvas` once at line 635. The `key` on the canvas covers only shape and 2D fallback.

**Verifier.** The render-loop effect captures canvasRef.current once and depends only on [shapeCanvas, canvas2d] (LEDPreview.tsx:634-636, 1127), while the main canvas is unmounted for a standalone VU (LEDPreview.tsx:1606); the test shows the re-added canvas is never drawn. Trigger A is narrower than claimed: a normal boot mounts the preview before the project loads (App.tsx init), so the loop starts and is then left drawing to a detached canvas, which is case B. Medium because it needs a matrix-less Stereo VU project and a reload recovers.

<details><summary>Failing test</summary>

~~~~tsx
// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, render } from '@testing-library/react'
import LEDPreview from '../../../src/components/Preview/LEDPreview'
import { useGraphStore, type StudioNode } from '../../../src/state/graphStore'
import { NODE_LIBRARY, libraryDefaults } from '../../../src/state/nodeLibrary'

const drawn = new Map<HTMLCanvasElement, number>()
const fakeContext = (hit: () => void) => {
  const gradient = { addColorStop: () => {} }
  const store: Record<string | symbol, unknown> = {}
  return new Proxy(store, {
    get: (t, key) => key in t ? t[key] : (..._args: unknown[]) => {
      if (key === 'fillRect' || key === 'drawImage' || key === 'fill' || key === 'putImageData') hit()
      if (key === 'createImageData' || key === 'getImageData') return { data: new Uint8ClampedArray(4) }
      return gradient
    },
    set: (t, key, value) => { t[key] = value; return true },
  })
}

let queue: FrameRequestCallback[] = []
let now = 1000
const frames = (n: number) => act(() => {
  for (let i = 0; i < n; i++) {
    now += 17
    const run = queue; queue = []
    for (const cb of run) cb(now)
  }
})

const node = (id: string, nodeType: string, properties: Record<string, unknown> = {}) => {
  const def = NODE_LIBRARY.find((n) => n.type === nodeType)!
  return {
    id, type: 'studioNode', position: { x: 0, y: 0 },
    data: { label: nodeType, nodeType, category: def.category, properties: { ...libraryDefaults(nodeType), ...properties }, inputs: def.inputs, outputs: def.outputs },
  } as unknown as StudioNode
}

afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks() })

describe('S05-01', () => {
  it('draws to the canvas that is mounted after matrix -> standalone VU -> matrix', () => {
    vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })
    vi.stubGlobal('requestIdleCallback', (cb: () => void) => { cb(); return 1 })
    vi.stubGlobal('cancelIdleCallback', () => {})
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => { queue.push(cb); return queue.length })
    vi.stubGlobal('cancelAnimationFrame', () => {})
    vi.spyOn(performance, 'now').mockImplementation(() => now)
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement, kind: string) {
      if (kind !== '2d') return null
      return fakeContext(() => drawn.set(this, (drawn.get(this) ?? 0) + 1)) as never
    } as never)

    const matrix = node('out', 'MatrixOutput', { width: 8, height: 8 })
    const vu = node('vu', 'StereoVuMeter', { targetOutputId: '' })
    act(() => { useGraphStore.getState().loadGraph([matrix, vu], []) })
    const view = render(<LEDPreview />)
    const main = () => view.container.querySelector('[class*="canvasStack"] canvas') as HTMLCanvasElement | null
    frames(10)
    const first = main()!
    expect(drawn.get(first) ?? 0).toBeGreaterThan(0)

    act(() => { useGraphStore.setState({ nodes: [vu] }) })
    frames(5)
    expect(main()).toBeNull()

    act(() => { useGraphStore.setState({ nodes: [matrix, vu] }) })
    frames(20)
    const second = main()!
    expect(second).not.toBe(first)
    expect(drawn.get(second) ?? 0).toBeGreaterThan(0)
  })
})
~~~~

</details>

### R09-03

**Master Speed at 0 does not freeze the preview; simulations keep advancing**

- Severity: medium
- Verdict: confirmed
- Location: `src/components/Preview/LEDPreview.tsx:740-839`

**Trigger.** A graph with a stateful animation (for example Fire) and Master Speed set to 0 (or near 0), with the preview running and frame intervals that vary, as they normally do.

**Expected.** The evaluator clock stands still, as in firmware where the scaled accumulator adds nothing at speed 0.

**Actual.** The preview tick jitters forward and backward by the difference between consecutive frame gaps, so stateful simulations keep creeping and integrated phases are reseeded on every backward step.

**Why.** tick is computed from startTime at line 740 before the origin shift at line 839, and that shift uses the current pass's gap, so it takes effect on the next pass. At speed 0 the change between ticks is (gap_next - gap_now) / STEP, not zero; gaps come from performance.now() inside the frame callback and vary by milliseconds. passFrames (src/nodes/shared/passClock.ts line 43) counts only the forward jitter, so it accumulates, and speedPhase (src/nodes/shared/speedClock.ts) treats each backward step as a clock wrap and sets phase = t * rate.

**Verifier.** tick is computed before the origin is shifted by the current frame's gap (LEDPreview.tsx:740 and 824-825), so at speed 0 it moves by the difference between consecutive gaps instead of standing still; the test sums about 11 ticks of forward movement over 27 uneven frames. Nodes that integrate only positive dt, such as Ripple (nodes/simulations/evaluate.ts:668-669), therefore creep. The report's Fire example is weaker evidence than the clock jitter itself, which is what the test measures.

<details><summary>Failing test</summary>

~~~~tsx
// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, render } from '@testing-library/react'

const ticks: number[] = []
vi.mock('../../../src/components/Preview/previewEvaluation', async (importActual) => {
  const actual = await importActual<typeof import('../../../src/components/Preview/previewEvaluation')>()
  return {
    ...actual,
    evaluatePreviewPasses: (...args: Parameters<typeof actual.evaluatePreviewPasses>) => {
      ticks.push(args[0].tick)
      return actual.evaluatePreviewPasses(...args)
    },
  }
})

import LEDPreview from '../../../src/components/Preview/LEDPreview'
import { useGraphStore, type StudioNode } from '../../../src/state/graphStore'
import { NODE_LIBRARY, libraryDefaults } from '../../../src/state/nodeLibrary'

let queue: FrameRequestCallback[] = []
let now = 1000

const node = (id: string, nodeType: string, properties: Record<string, unknown> = {}) => {
  const def = NODE_LIBRARY.find((n) => n.type === nodeType)!
  return {
    id, type: 'studioNode', position: { x: 0, y: 0 },
    data: { label: nodeType, nodeType, category: def.category, properties: { ...libraryDefaults(nodeType), ...properties }, inputs: def.inputs, outputs: def.outputs },
  } as unknown as StudioNode
}

afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks() })

describe('R09-03', () => {
  it('Master Speed 0 freezes the evaluator clock across uneven frame gaps', () => {
    vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })
    vi.stubGlobal('requestIdleCallback', (cb: () => void) => { cb(); return 1 })
    vi.stubGlobal('cancelIdleCallback', () => {})
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => { queue.push(cb); return queue.length })
    vi.stubGlobal('cancelAnimationFrame', () => {})
    vi.spyOn(performance, 'now').mockImplementation(() => now)
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)

    act(() => {
      useGraphStore.getState().loadGraph([
        node('solid', 'SolidColor'),
        node('speed', 'MasterSpeed', { speed: 0 }),
        node('out', 'MatrixOutput', { width: 8, height: 8 }),
      ], [{ id: 'e', source: 'solid', sourceHandle: 'frame', target: 'out', targetHandle: 'frame' }])
    })
    render(<LEDPreview />)
    act(() => {
      const gaps = [16, 22, 17, 30, 20, 26]
      for (let i = 0; i < 30; i++) {
        now += gaps[i % gaps.length]
        const run = queue; queue = []
        for (const cb of run) cb(now)
      }
    })
    expect(ticks.length).toBeGreaterThan(10)
    const settled = ticks.slice(3)
    const forward = settled.reduce((sum, t, i) => sum + (i ? Math.max(0, t - settled[i - 1]) : 0), 0)
    expect(forward).toBeCloseTo(0, 6)
  })
})
~~~~

</details>

### S05-02

**GIF/WebM export with a pattern group open ignores Board brightness and the group's live audio binding**

- Severity: medium
- Verdict: confirmed
- Location: `src/components/Preview/recordCapture.ts:184-245`

**Trigger.** Board brightness 64. Open a saved pattern group on the canvas (preferably one with an audio input), press Record and export a GIF.

**Expected.** The clip matches the preview, which takes brightness from the root graph and passes openGroupInputsFor(...) to the open group.

**Actual.** The clip is at full brightness, and the group's audio inputs are unbound, so the pattern does not react to audio.

**Why.** RecordPopup passes the active graph's nodes (RecordPopup.tsx line 140). captureSequence calls `controllerSettings(nodes)` on them, and with no route it skips scaling altogether (`routed && route ? ... : routed`). The live loop uses `controllerSettings(rootGraphNodes(state))`, applies it to the group's terminal frame (LEDPreview.tsx lines 752-765 and 846) and passes groupInputs. captureSequence passes no groupInputs to evaluateGraphFull.

**Verifier.** RecordPopup hands captureSequence the active graph's nodes (useGraphStore.getState().nodes), and captureSequence reads brightness from them (recordCapture.ts, controllerSettings(nodes)) rather than the root graph, unlike LEDPreview.tsx:750-765; the test exports 255 where the root Board says 64. The unbound group audio inputs were confirmed by reading only: captureSequence's evaluateGraphFull call passes no groupInputs.

<details><summary>Failing test</summary>

~~~~tsx
// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'

const exported: Uint8ClampedArray[] = []
vi.mock('../../../src/components/Preview/recordRenderer', () => ({
  createRecordRenderer: () => ({ render: (bytes: Uint8ClampedArray) => { exported.push(bytes); return bytes }, dispose: () => {} }),
}))
vi.mock('../../../src/utils/gifWorkerClient', () => ({
  encodeGifInWorker: async (o: { frameAt: (i: number) => unknown }) => { o.frameAt(0); return null },
}))

import RecordPopup from '../../../src/components/Preview/RecordPopup'
import { useGraphStore, type StudioNode } from '../../../src/state/graphStore'
import { ROOT_GRAPH_ID } from '../../../src/state/graphStoreTypes'
import { controllerSettings } from '../../../src/build/controllerSettings'
import { NODE_LIBRARY, libraryDefaults } from '../../../src/state/nodeLibrary'

const node = (id: string, nodeType: string, properties: Record<string, unknown> = {}) => {
  const def = NODE_LIBRARY.find((n) => n.type === nodeType)
  return {
    id, type: 'studioNode', position: { x: 0, y: 0 },
    data: { label: nodeType, nodeType, category: def?.category ?? 'hardware', properties: { ...(def ? libraryDefaults(nodeType) : {}), ...properties }, inputs: def?.inputs ?? [], outputs: def?.outputs ?? [] },
  } as unknown as StudioNode
}

afterEach(cleanup)

describe('S05-02', () => {
  it('GIF export with a group open keeps the root Board brightness', async () => {
    const root = [node('board', 'Board', { brightness: 64 }), node('out', 'MatrixOutput', { width: 8, height: 8 })]
    useGraphStore.setState({
      activeGraphId: 'g',
      graphData: { [ROOT_GRAPH_ID]: { nodes: root, edges: [] } },
      nodes: [node('solid', 'SolidColor', { r: 255, g: 255, b: 255 }), node('gout', 'GroupOutput')],
      edges: [{ id: 'e', source: 'solid', sourceHandle: 'frame', target: 'gout', targetHandle: 'frame' }],
      trusted: true,
    })
    expect(controllerSettings(root).brightness).toBe(64)
    render(<RecordPopup onClose={() => {}} />)
    fireEvent.click(screen.getByRole('checkbox', { name: /Warm up/ }))
    fireEvent.click(screen.getByRole('checkbox', { name: /Seamless loop/ }))
    fireEvent.click(screen.getByRole('button', { name: /^(Export|Record|Save|Download)/ }))
    await waitFor(() => expect(exported.length).toBe(1), { timeout: 10_000 })
    expect(exported[0][0]).toBe(64)
  })
})
~~~~

</details>

### S08-01

**Quick recipe run inside a pattern group adds a second LED output and breaks the recipe wiring**

- Severity: medium
- Verdict: confirmed
- Location: `src/components/Sidebar/Sidebar.tsx:906-931`

**Trigger.** Project that already has an LED output. Open a pattern group on the Graph tab, then use Sidebar > Quick recipes > Live spectrum (or any recipe with MatrixOutput or MicInput).

**Expected.** The project's existing LED output and microphone on the root graph are reused, and no new hardware is added.

**Actual.** A second LED output is added to the root bench. A microphone singleton can be refused while its never-created id is still used as the Audio source. The wire into the LED output crosses graphs, yet the status reports the recipe as added.

**Why.** handleRecipeDrop takes `existing` from useGraphStore.getState().nodes, which is the open group, so firstByType never sees root hardware. graphStore.addNode routes hardware node types to the root graph, so the new output lands beside the existing one. CLAUDE.md requires hardware-wide reads to use the root graph.

**Verifier.** Sidebar.tsx:907-910 builds firstByType from the active graph only, so inside a group the root LED output and Audio are not seen, and addNode (graphStore.ts:1231-1247) routes hardware to the root. The test ends with two root MatrixOutputs, a group Audio whose sourceId names a MicInput that was refused, and a Trails-to-output edge stored in the group though the output is on the root.

<details><summary>Failing test</summary>

~~~~tsx
// @vitest-environment jsdom
import { fireEvent, render } from '@testing-library/react'
import Sidebar from '../../../src/components/Sidebar/Sidebar'
import { rootGraphNodes, useGraphStore } from '../../../src/state/graphStore'
import { useUiStore } from '../../../src/state/uiStore'
import { useAudioStore } from '../../../src/state/audio/audioStore'

const n = (id: string, nodeType: string, properties = {}) => ({ id, type: 'studioNode', position: { x: 0, y: 0 },
  data: { label: nodeType, nodeType, category: 'output', properties, inputs: [], outputs: [] } })

it('a recipe inside a group reuses the project LED output', () => {
  useAudioStore.setState({ startAudio: vi.fn(async () => {}) })
  useUiStore.setState({ viewCenter: { x: 0, y: 0 }, testSignal: false })
  useGraphStore.setState({
    nodes: [], edges: [], activeGraphId: 'g1',
    graphs: { root: { id: 'root', name: 'Main' }, g1: { id: 'g1', name: 'P' } },
    graphData: { root: { nodes: [n('mic', 'MicInput'), n('audio', 'Audio', { sourceId: 'mic' }), n('out', 'MatrixOutput')] as never, edges: [] } },
  })
  const { getByRole, getByText } = render(<Sidebar />)
  if (getByRole('button', { name: /Quick recipes/i }).getAttribute('aria-expanded') !== 'true') fireEvent.click(getByRole('button', { name: /Quick recipes/i }))
  fireEvent.click(getByText('Live spectrum'))
  const s = useGraphStore.getState()
  const root = rootGraphNodes(s)
  console.log('root', root.map((x) => x.data.nodeType), 'group', s.nodes.map((x) => [x.data.nodeType, x.data.properties.sourceId]), s.edges.map((e) => [e.source, e.target]))
  expect(root.filter((x) => x.data.nodeType === 'MatrixOutput')).toHaveLength(1)
})
~~~~

</details>

### S06-03

**Port dropdown cannot select the only detected port when the board has none selected**

- Severity: medium
- Verdict: confirmed
- Location: `src/components/Upload/BoardPopup.tsx:286-298`

**Trigger.** Two-board project with one USB cable: Board 1 has uploaded on COM3. Switch to Board 2 (no saved port), plug Board 2 in so it enumerates as COM3, and open Board & Port.

**Expected.** COM3 can be chosen for Board 2.

**Actual.** selectedPort is '' but the select displays COM3, because no option matches the value. Picking the displayed entry fires no change event, so Upload stays disabled with no port.

**Why.** applyPortScan (uploadStore.ts lines 745-751) deliberately leaves selectedPort empty when every port belongs to another board. The select has no placeholder option for an empty or unlisted value, so React shows the first port as selected. With only one port there is nothing else to switch to. MatrixOutputSetupWizard.tsx lines 217-224 has the same fault.

**Verifier.** BoardPopup.tsx:286-298 has no option for the empty value once ports is non-empty, so the select shows the first port while selectedPort is ''. uploadStore.ts:745-751 leaves it '' when the only port is one another board last used, and picking the shown entry fires no change. MatrixOutputSetupWizard.tsx:217-224 is built the same way.

**Lead read (sample):** holds. BoardPopup.tsx:292-297 has no option for the empty value once a port exists.

<details><summary>Failing test</summary>

~~~~tsx
// @vitest-environment jsdom
import { it, expect, vi } from 'vitest'
import { render } from '@testing-library/react'
import BoardPopup from '../../../src/components/Upload/BoardPopup'
import { useGraphStore } from '../../../src/state/graphStore'
import { useUploadStore } from '../../../src/state/upload/uploadStore'

it('does not display a port as chosen while none is selected', () => {
  useGraphStore.setState({ nodes: [], edges: [], activeGraphId: 'root' })
  useUploadStore.setState({
    helper: { ok: true, engine: 'arduino-cli', fbuild: true, arduinoCli: true },
    installedCores: ['esp32:esp32'], customBoards: [], selectedFqbn: 'esp32:esp32:esp32s3',
    selectedPort: '', portsScanned: true,
    ports: [{ address: 'COM3', label: 'COM3', protocol: 'serial', boards: [] }],
    busy: false, availableUpdates: [], updatesPopupOpen: false, refreshPorts: vi.fn(), closeBoardPopup: vi.fn(),
  })
  const view = render(<BoardPopup />)
  const select = view.container.ownerDocument.querySelector('select') as HTMLSelectElement
  expect(select.value).toBe(useUploadStore.getState().selectedPort)
})
~~~~

</details>

### S06-02

**SD show upload builds the player without PSRAM on boards whose PSRAM comes from the board profile**

- Severity: medium
- Verdict: confirmed
- Location: `src/components/Upload/MatrixOutputDeployPopup.tsx:652-652`

**Trigger.** Choose the LOLIN S3 or Arduino Nano ESP32 profile (psramMode 'opi', FQBN has no PSRAM menu), leave Use PSRAM on, build a Music Player or Performance Generator graph and press Upload.

**Expected.** The flashed player uses PSRAM, as the capacity check and View Code sketch do (they pass psramSupported).

**Actual.** psramAllowed is !!psramOptions, which is false for these boards, so playerSketchGenerator sets usePsram false and keeps the buffers in internal RAM. The flashed binary differs from the measured one and can fail to link although the meter said it fits.

**Why.** psramSupported (line 166) is !!psramOptions \|\| !!physicalProfile?.psramMode, and lines 197 and 202 and CapacityWatcher line 87 all use it. Only the show payload uses !!psramOptions. playerSketchGenerator.ts line 886 requires opts.psramAllowed === true.

**Verifier.** MatrixOutputDeployPopup.tsx:652 passes psramAllowed: !!psramOptions, while lines 166 and 197 and CapacityWatcher use psramSupported, and playerSketchGenerator.ts:886 then drops PSRAM. It reproduces with the Arduino Nano ESP32 profile. The LOLIN S3 half of the trigger does not hold: that profile builds as esp32:esp32:esp32s3, which has a PSRAM menu.

<details><summary>Failing test</summary>

~~~~tsx
// @vitest-environment jsdom
import { it, expect, vi } from 'vitest'
import { fireEvent, render, waitFor } from '@testing-library/react'
import MatrixOutputDeployPopup from '../../../src/components/Upload/MatrixOutputDeployPopup'
import { useGraphStore } from '../../../src/state/graphStore'
import { useUploadStore } from '../../../src/state/upload/uploadStore'
import * as showUpload from '../../../src/utils/showUpload'
import { controllerSettings } from '../../../src/build/controllerSettings'

vi.mock('../../../src/utils/showUpload', async (original) => ({
  ...(await original<typeof import('../../../src/utils/showUpload')>()),
  readySongCount: vi.fn(() => 1),
  musicPlayerUsesDemoTrack: vi.fn(() => false),
  showPackagingIssues: vi.fn(() => []),
  buildShowPayload: vi.fn(() => null),
}))
vi.mock('../../../src/utils/validateGraph', async (original) => ({
  ...(await original<typeof import('../../../src/utils/validateGraph')>()),
  findDeployBlockingErrors: vi.fn(() => []),
  findFirmwareRamBudgetIssue: vi.fn(() => null),
}))

const node = (id: string, nodeType: string, category: string, properties: Record<string, unknown>) => ({
  id, type: 'studioNode', position: { x: 0, y: 0 },
  data: { label: nodeType, nodeType, category, properties, inputs: [], outputs: [] },
})

it('builds the Nano ESP32 show player with PSRAM allowed', async () => {
  const nodes = [
    node('board', 'Board', 'output', { profileId: 'arduino-nano-esp32' }),
    node('matrix', 'MatrixOutput', 'output', { width: 16, height: 16, chipset: 'WS2812B', colorOrder: 'GRB', dataPin: 5 }),
    node('performance', 'PerformanceGenerator', 'show', {}),
    node('sd', 'SDCard', 'show', {}),
  ]
  useGraphStore.setState({
    nodes: nodes as never[],
    edges: [{ id: 'e', source: 'performance', sourceHandle: 'frame', target: 'matrix', targetHandle: 'frame' }] as never[],
    graphData: {}, graphs: { root: { id: 'root', name: 'Main' } }, activeGraphId: 'root', displayDocuments: {}, trusted: true,
  })
  expect(controllerSettings(nodes as never[]).usePsram).toBe(true)
  useUploadStore.setState({
    helper: { ok: true, engine: 'fbuild', fbuild: true, arduinoCli: false }, installedCores: [],
    selectedFqbn: 'esp32:esp32:nano_nora', selectedPort: 'COM4', portsScanned: true,
    ports: [{ address: 'COM4', label: 'COM4', protocol: 'serial', boards: [] }],
    busy: false, codeViewOpen: false, deployPopupOpen: true, refreshPorts: vi.fn(), runShowUpload: vi.fn(),
  })
  const view = render(<MatrixOutputDeployPopup />)
  const button = view.getByRole('button', { name: /Upload show/ }) as HTMLButtonElement
  await waitFor(() => expect(button.disabled, button.title).toBe(false))
  fireEvent.click(button)
  await waitFor(() => expect(showUpload.buildShowPayload).toHaveBeenCalled())
  expect(vi.mocked(showUpload.buildShowPayload).mock.calls[0][4]).toMatchObject({ psramAllowed: true })
})
~~~~

</details>

### R02-04

**Color Trails border injection on a one-row or one-column output shows only about half the palette on the board**

- Severity: medium
- Verdict: confirmed
- Location: `src/nodes/audioReactive/codegen.ts:1001-1007`

**Trigger.** LED output set to LED string (HEIGHT = 1, for example 60 LEDs), Color Trails with Injection Mode 'Rainbow Border' and the rainbow palette. A one-column canvas behaves the same.

**Expected.** The palette spreads once over the visited perimeter pixels, as in the preview, which divides by perimeter.length (equal to the width on a strip).

**Actual.** The firmware divides by max(1, 2*WIDTH+2*HEIGHT-4) = 2*WIDTH-2 but visits only WIDTH points, so the strip covers only the first half of the hue range.

**Why.** The preview builds the perimeter list with H>1 and W>1 guards and uses its length as count (evaluate.ts lines 1124-1132). The emitted loops have the same guards, but _ctPn uses the two-dimensional formula. For HEIGHT = 1 the formula gives 118 for 60 points, so _ctPi/_ctPn stops near 0.5.

**Verifier.** The sketch for a 60x1 canvas emits a divisor of 2*WIDTH+2*HEIGHT-4 = 118 (src/nodes/audioReactive/codegen.ts:1002), but only 60 pixels are visited. The preview divides by perimeter.length = 60 (src/nodes/audioReactive/evaluate.ts:1130-1131). No guard or later step corrects this.

<details><summary>Failing test</summary>

~~~~tsx
import { describe, expect, it } from 'vitest'
import { generateCpp } from '../../../src/codegen/cppGenerator'
import { NODE_LIBRARY, libraryDefaults } from '../../../src/state/nodeLibrary'
import type { StudioNode, StudioEdge } from '../../../src/state/graphStore'

function node(id: string, nodeType: string, properties: Record<string, unknown> = {}): StudioNode {
  const d = NODE_LIBRARY.find((e) => e.type === nodeType)!
  return { id, type: 'studioNode', position: { x: 0, y: 0 }, data: { label: d.label, nodeType, category: d.category,
    properties: { ...libraryDefaults(nodeType), ...properties }, inputs: d.inputs, outputs: d.outputs } } as StudioNode
}
const edge = (s: string, sh: string, t: string, th: string): StudioEdge =>
  ({ id: `${s}-${sh}-${t}-${th}`, source: s, sourceHandle: sh, target: t, targetHandle: th })

describe('R02-04 Color Trails border on a one-row output', () => {
  it('firmware divides the hue by the number of visited pixels, as the preview does', () => {
    const code = generateCpp(
      [node('c', 'ColorTrails', { injectionMode: 'Rainbow Border' }), node('o', 'MatrixOutput', { form: 'strip', ledCount: 60 })],
      [edge('c', 'frame', 'o', 'frame')])
    const W = Number(/#define WIDTH\s+(\d+)/.exec(code)![1])
    const H = Number(/#define HEIGHT\s+(\d+)/.exec(code)![1])
    expect([W, H]).toEqual([60, 1])
    const expr = /_ctPn=(?:fl::)?max\(1,([^)]*)\);/.exec(code)![1]
    const divisor = Math.max(1, Function('WIDTH', 'HEIGHT', `return ${expr}`)(W, H) as number)
    expect(divisor).toBe(W)
  })
})
~~~~

</details>

### R02-03

**Spectrum Visualizer and Waveform smoothing and peak timing follow the Master Speed or motion clock in preview but real time on the board**

- Severity: medium
- Verdict: confirmed
- Location: `src/nodes/audioReactive/evaluate.ts:1251-1262`
- Also reported as: S21-03

**Trigger.** Audio into Spectrum Visualizer (style Bars) into the LED output, plus a Master Speed node at 0 (or 0.25). The same applies to Waveform, and to either node inside a Music Player collection pattern, where the motion clock runs at 0.4x to 1.25x.

**Expected.** Bar smoothing, peak hold, peak fall and waterfall scroll use wall-clock time in both, as other smoothers do (the documented contract, and Three Band in this same evaluator uses elapsedT).

**Actual.** The preview passes the scaled clock t. At Master Speed 0, dt is 0 and retain = smoothing^0 = 1, so the bars freeze. At 0.25 the hold and fall are four times slower. The firmware times them with millis() and keeps reacting at normal speed.

**Why.** SpectrumVisualizer passes t to evalSpectrumVisualizer, which computes dt = t - state.lastT (line 250), retain = pow(smoothing, dt*60) and holdUntil = t + peakHold. Waveform does the same through drawWaveform (line 1284, state/evaluator/waveform.ts lines 79-83). The emitters use _svNow = millis() and _wvNow = millis() (nodes/audioReactive/codegen.ts lines 158 and 210).

**Verifier.** The non-Three-Band arm passes t to evalSpectrumVisualizer (src/nodes/audioReactive/evaluate.ts:1251-1262, dt at line 250), while the Three Band arm above it uses elapsedT and the sketch uses millis() (codegen.ts:158, and codegen.ts:210 for Waveform). Waveform's evaluator passes the same t to drawWaveform, whose dt comes from it (state/evaluator/waveform.ts). The test shows bars frozen with t held and elapsedT advancing; the Waveform half was traced, not run.

<details><summary>Failing test</summary>

~~~~tsx
import { describe, expect, it } from 'vitest'
import { AUDIO_REACTIVE_EVALUATORS } from '../../../src/nodes/audioReactive/evaluate'
import { useUiStore } from '../../../src/state/uiStore'

describe('R02-03 visualizer smoothing runs on wall clock time', () => {
  it('keeps easing bars while Master Speed holds t at 0', () => {
    useUiStore.setState({ testSignal: false })
    const key = `viz-${Math.random()}`
    const fn = AUDIO_REACTIVE_EVALUATORS.SpectrumVisualizer!
    const run = (level: number, elapsedT: number) => {
      const audio = { active: true, spectrum: Array(32).fill(level), bass: level, mids: level, treble: level }
      const ctx = {
        input: () => audio, num: (_i: string, _p: string, props: Record<string, unknown>, k: string, d: number) => Number(props[k] ?? d),
        pal: () => 'citrus', t: 0, elapsedT, W: 8, H: 8, stateKey: () => key,
      }
      const out = fn(ctx as never, 'v', { style: 'Bars', smoothing: 0.5 }, undefined as never, undefined as never) as { frame: { r: number; g: number; b: number }[][] }
      return out.frame.flat().filter((p) => p.r + p.g + p.b > 0).length
    }
    run(0, 0)
    let lit = 0
    for (let i = 1; i <= 30; i++) lit = run(1, i / 60)
    expect(lit).toBeGreaterThan(32)
  })
})
~~~~

</details>

### R01-03

**Radial Gradient Field overflows 16-bit int on AVR for strings of 183 LEDs or more and renders a wrong field**

- Severity: medium
- Verdict: confirmed
- Location: `src/nodes/field/codegen.ts:511-511`

**Trigger.** Arduino Mega (AVR) board, LED String output of 200 LEDs, Gradient Field gradientType 'radial' into Field to Frame into the LED output.

**Expected.** Span 0.5*hypot(199,0)=99.5, a gradient from the centre to both ends, as in the preview (gradientRadialSpan).

**Actual.** (WIDTH-1)*(WIDTH-1) is int arithmetic: 39601 wraps to -25935, sqrtf gives NaN, fmaxf returns 1e-6, so nearly every LED saturates at the end of the ramp. At 300 LEDs the product wraps to 23865 and the span is about 77 instead of 149.5.

**Why.** WIDTH is emitted as a plain integer #define and AVR int is 16 bits. The (float) cast is applied after the integer multiply and add. The preview uses Math.hypot in doubles.

**Verifier.** WIDTH is a plain int literal #define (src/codegen/cppGenerator.ts:1262) and the cast to float wraps the sum only after the int multiplication (src/nodes/field/codegen.ts:511). With AVR's 16-bit int, 199*199 overflows. Confirmed by emulating int16 arithmetic on the emitted line, not by an AVR compile.

<details><summary>Failing test</summary>

~~~~tsx
import { describe, expect, it } from 'vitest'
import { generateCpp } from '../../../src/codegen/cppGenerator'
import { NODE_LIBRARY, libraryDefaults } from '../../../src/state/nodeLibrary'
import type { StudioNode, StudioEdge } from '../../../src/state/graphStore'

function node(id: string, nodeType: string, properties: Record<string, unknown> = {}): StudioNode {
  const d = NODE_LIBRARY.find((e) => e.type === nodeType)!
  return { id, type: 'studioNode', position: { x: 0, y: 0 }, data: { label: d.label, nodeType, category: d.category,
    properties: { ...libraryDefaults(nodeType), ...properties }, inputs: d.inputs, outputs: d.outputs } } as StudioNode
}
const edge = (s: string, sh: string, t: string, th: string): StudioEdge =>
  ({ id: `${s}-${sh}-${t}-${th}`, source: s, sourceHandle: sh, target: t, targetHandle: th })

describe('R01-03 radial Gradient Field on AVR 16-bit int', () => {
  it('computes a span of 99.5 for a 200 LED string', () => {
    const code = generateCpp(
      [node('g', 'GradientField', { gradientType: 'radial' }), node('f', 'FieldToFrame'), node('o', 'MatrixOutput', { form: 'strip', ledCount: 200 })],
      [edge('g', 'field', 'f', 'field'), edge('f', 'frame', 'o', 'frame')])
    expect(code).toMatch(/#define WIDTH\s+200\b/)
    const line = code.split('\n').find((l) => l.includes('float _gsp='))!
    expect(line).toContain('sqrtf((float)((WIDTH-1)*(WIDTH-1)+(HEIGHT-1)*(HEIGHT-1)))')
    const int16 = (v: number) => (v << 16) >> 16
    const sum = int16(int16(199 * 199) + int16(0 * 0))
    const span = Math.max(1e-6, 0.5 * Math.sqrt(sum) || 0)
    expect(span).toBeCloseTo(99.5, 1)
  })
})
~~~~

</details>

### S22-03

**Keypad Digit previews as 1 before any key is pressed, while the board reads 0**

- Severity: medium
- Verdict: confirmed
- Location: `src/nodes/input/evaluate.ts:504-507`

**Trigger.** Add a Keypad (default 4x4 part), wire its Digit output to anything (for example Compare with a 0.5 threshold, or a number readout) and run the preview without pressing a key.

**Expected.** Digit is 0 until a number key is pressed, matching the sketch's _kpDigit, which starts at 0.0f.

**Actual.** Digit is 1 from the first preview frame, because the last-key value defaults to index 0, and key 0 is the '1' key.

**Why.** last is read as state.pot.get(keypadLastKey(id)) ?? 0, so an untouched keypad looks as if key index 0 had been pressed. keypadDigit(partId, 0) returns 1 for that key, and it is stored in keypadDigitState. The firmware (src/codegen/peripherals/keypadCpp.ts) only updates _kpDigit while a key is actually down, so it holds 0. A graph that selects by Digit behaves differently in the preview and on the board until the first number press.

**Verifier.** The preview's last-key value defaults to 0 (src/nodes/input/evaluate.ts:504), and keypadDigit of key 0 is 1, so Digit reads 1 before any press. The emitted sketch initialises _kpDigit to 0.0f.

<details><summary>Failing test</summary>

~~~~tsx
import { describe, expect, it } from 'vitest'
import { generateCpp } from '../../../src/codegen/cppGenerator'
import { NODE_LIBRARY, libraryDefaults } from '../../../src/state/nodeLibrary'
import type { StudioNode, StudioEdge } from '../../../src/state/graphStore'
import { useHardwareInputStore } from '../../../src/state/peripherals/hardwareInputStore'
import { INPUT_EVALUATORS } from '../../../src/nodes/input/evaluate'

function node(id: string, nodeType: string, properties: Record<string, unknown> = {}): StudioNode {
  const d = NODE_LIBRARY.find((e) => e.type === nodeType)!
  return { id, type: 'studioNode', position: { x: 0, y: 0 }, data: { label: d.label, nodeType, category: d.category,
    properties: { ...libraryDefaults(nodeType), ...properties }, inputs: d.inputs, outputs: d.outputs } } as StudioNode
}
const edge = (s: string, sh: string, t: string, th: string): StudioEdge =>
  ({ id: `${s}-${sh}-${t}-${th}`, source: s, sourceHandle: sh, target: t, targetHandle: th })

describe('S22-03 Keypad Digit before any key', () => {
  it('reads 0 like the sketch', () => {
    useHardwareInputStore.setState({ button: new Map(), pot: new Map() } as never)
    const nodes = [node('k', 'KeypadInput'), node('o', 'MatrixOutput')]
    const out = INPUT_EVALUATORS.KeypadInput!({ stateKey: (i: string) => `s22-${i}` } as never, 'k', nodes[0].data.properties, nodes[0], 'KeypadInput') as { digit: number }
    const sketch = generateCpp([...nodes, node('g', 'Gauge')], [edge('g', 'frame', 'o', 'frame'), edge('k', 'digit', 'g', 'value')])
    const decl = sketch.split('\n').find((l) => l.includes('_kpDigit') && l.includes('static'))
    expect(decl).toContain('0.0f')
    expect(out.digit).toBe(0)
  })
})
~~~~

</details>

### R01-01

**Gauge ring/arc and String Particles ring track draw different pixels on the board than the ring LED output samples, leaving ring LEDs dark that the preview lights**

- Severity: medium (reported as high)
- Verdict: confirmed
- Location: `src/nodes/shapes/codegen.ts:174-174`

**Trigger.** LED output form 'ring' with 24 LEDs (8x8 canvas); Gauge gaugeStyle 'ring', ringLeds 24, value 1 wired to it. Same with String Particles track 'ring', ringLeds 24 (src/nodes/simulations/codegen.ts line 675).

**Expected.** The track position k is the same canvas pixel the ring output samples for LED k (preview trackIndices uses ringSampleMap: LED 12 is pixel x=4,y=7), so all 24 LEDs light at value 1.

**Actual.** The sketch recomputes the track in float. At theta=pi, sinf(3.14159274f) is -8.7e-8, so 3.5+3.5*sin rounds to 3.4999998 and floorf(x+0.5f) gives x=3. The ring output's baked table still reads x=4 for LED 12, which is never drawn, so it stays dark. LED 6 (theta=pi/2) has the matching half-pixel disagreement in y.

**Why.** ringSampleMap (state/output/ledOutputForm.ts) computes in double with Math.round, and the LED output bakes that table (ringMapFor in codegen/output/shapeMapCpp.ts). Gauge and String Particles instead emit a runtime float version with floorf(v+0.5f). On even canvas diameters every axis point is an exact .5 tie, where float and double fall on opposite sides. The preview uses the double map for both drawing and sampling, so it shows a full ring.

**Verifier.** Emulating the emitted 32-bit float expression (src/nodes/shapes/codegen.ts:174) gives pixel 59 for LED 12, while ringSampleMap, which the ring output samples (state/output/outputRouting.ts:94), gives 60. So one LED that the preview lights stays dark. The String Particles ring uses the same expression (src/nodes/simulations/codegen.ts:675); the float result assumes standard IEEE single precision.

<details><summary>Failing test</summary>

~~~~tsx
import { describe, expect, it } from 'vitest'
import { generateCpp } from '../../../src/codegen/cppGenerator'
import { NODE_LIBRARY, libraryDefaults } from '../../../src/state/nodeLibrary'
import type { StudioNode, StudioEdge } from '../../../src/state/graphStore'
import { ringSampleMap } from '../../../src/state/output/ledOutputForm'

function node(id: string, nodeType: string, properties: Record<string, unknown> = {}): StudioNode {
  const d = NODE_LIBRARY.find((e) => e.type === nodeType)!
  return { id, type: 'studioNode', position: { x: 0, y: 0 }, data: { label: d.label, nodeType, category: d.category,
    properties: { ...libraryDefaults(nodeType), ...properties }, inputs: d.inputs, outputs: d.outputs } } as StudioNode
}
const edge = (s: string, sh: string, t: string, th: string): StudioEdge =>
  ({ id: `${s}-${sh}-${t}-${th}`, source: s, sourceHandle: sh, target: t, targetHandle: th })

describe('R01-01 Gauge ring track vs ring output samples', () => {
  it('draws the pixel the ring LED samples', () => {
    const code = generateCpp(
      [node('g', 'Gauge', { gaugeStyle: 'ring', ringLeds: 24, value: 1 }), node('o', 'MatrixOutput', { form: 'ring', ledCount: 24 })],
      [edge('g', 'frame', 'o', 'frame')])
    const W = Number(/#define WIDTH\s+(\d+)/.exec(code)![1])
    const H = Number(/#define HEIGHT\s+(\d+)/.exec(code)![1])
    expect([W, H]).toEqual([8, 8])
    expect(code).toContain('int _x=constrain((int)floorf(_cx+_rad*sinf(_th)+0.5f),0,WIDTH-1)')
    const f = Math.fround
    const cx = f((W - 1) / 2), cy = f((H - 1) / 2), rad = Math.min(cx, cy), turn = f(6.2831853)
    const board = Array.from({ length: 24 }, (_, k) => {
      const th = f(f(k * turn) / 24)
      const x = Math.min(W - 1, Math.max(0, Math.floor(f(f(cx + f(rad * f(Math.sin(th)))) + 0.5))))
      const y = Math.min(H - 1, Math.max(0, Math.floor(f(f(cy - f(rad * f(Math.cos(th)))) + 0.5))))
      return y * W + x
    })
    expect(board).toEqual(ringSampleMap(24, 0, 'cw', W, H))
  })
})
~~~~

</details>

### R01-02

**Preview clips the corners of a rotated Shape rectangle that the board draws in full**

- Severity: medium
- Verdict: confirmed
- Location: `src/nodes/shapes/evaluate.ts:221-223`

**Trigger.** 32x32 matrix, Shape shape 'rect', rotation 45, default size 6 with scaleWithMatrix (effective 12), aspect 1, thickness 1.5, centred.

**Expected.** A full diamond reaching about 17 px from the centre, touching the matrix edges, as the sketch draws by scanning every pixel.

**Actual.** The preview only scans a box of max(ax,ay)+thickness/2+1 = 13.75 px either side, so the four tips are cut off flat (columns and rows 0, 1 and 31 stay empty).

**Why.** evalShape bounds its loop by the unrotated half-extents, but a rotated rectangle reaches up to sqrt(ax^2+ay^2). The firmware emitter (shapes/codegen.ts emitShapePass) loops over all of WIDTH x HEIGHT with the same SDF. The function shapeExtents in the same file already computes the rotated extent but it is not used for this bound.

**Verifier.** The preview scans only max(ax,ay)+thickness/2+1 around the centre (src/nodes/shapes/evaluate.ts:221-223), which ignores rotation, so pixel (1,16) inside the rotated rectangle stays black. The sketch loops over every pixel (src/nodes/shapes/codegen.ts, Shape emitter).

<details><summary>Failing test</summary>

~~~~tsx
import { describe, expect, it } from 'vitest'
import { evaluateGraph } from '../../../src/state/graphEvaluator'
import { NODE_LIBRARY, libraryDefaults } from '../../../src/state/nodeLibrary'
import type { StudioNode, StudioEdge } from '../../../src/state/graphStore'

function node(id: string, nodeType: string, properties: Record<string, unknown> = {}): StudioNode {
  const d = NODE_LIBRARY.find((e) => e.type === nodeType)!
  return { id, type: 'studioNode', position: { x: 0, y: 0 }, data: { label: d.label, nodeType, category: d.category,
    properties: { ...libraryDefaults(nodeType), ...properties }, inputs: d.inputs, outputs: d.outputs } } as StudioNode
}
const edge = (s: string, sh: string, t: string, th: string): StudioEdge =>
  ({ id: `${s}-${sh}-${t}-${th}`, source: s, sourceHandle: sh, target: t, targetHandle: th })

describe('R01-02 rotated rect is not clipped', () => {
  it('lights the diamond tip at (0,16)', () => {
    const nodes = [node('s', 'Shape', { shape: 'rect', rotation: 45 }), node('o', 'MatrixOutput', { width: 32, height: 32 })]
    const frame = evaluateGraph(nodes, [edge('s', 'frame', 'o', 'frame')], 0, 32, 32)!
    const p = frame[16][1]
    expect(p.r + p.g + p.b).toBeGreaterThan(0)
  })
})
~~~~

</details>

### R02-05

**Palette values set in the sequence editor have no effect in preview or firmware**

- Severity: medium
- Verdict: confirmed
- Location: `src/nodes/show/evaluate.ts:1241-1255`

**Trigger.** Pattern Slideshow or Music Player with order 'Sequence' and a collection pattern with a GroupInput role 'palette'. In Edit sequence, add a palette marker to the Palette lane on step 2 and play.

**Expected.** Step 2 renders with the chosen palette, or the lane is not offered for a sequence.

**Actual.** The value is saved as step.palette and nothing reads it. The pattern keeps its default palette in the preview and on the board.

**Why.** laneCommands('sequence') includes SET_PALETTE, showToSequence writes step.palette and asPatternSteps keeps it. evalPatternShow takes only speed, reactivity, brightness and params from the step. sequenceTableCpp has no palette column either.

**Verifier.** The sequence editor offers the SET_PALETTE lane (src/state/player/showLanes.ts:225) and saves step.palette (src/state/patterns/patternSequence.ts:82). The evaluator's take() calls cover only speed, reactivity, brightness and params (src/nodes/show/evaluate.ts:1251-1254), and the step table carries no palette.

<details><summary>Failing test</summary>

~~~~tsx
import { afterEach, describe, expect, it } from 'vitest'
import { evaluateGraphFull, resetEvaluatorState, type GroupRegistry } from '../../../src/state/graphEvaluator'
import { NODE_LIBRARY, libraryDefaults } from '../../../src/state/nodeLibrary'
import { laneCommands } from '../../../src/state/player/showLanes'
import { showToSequence, sequenceToShow } from '../../../src/state/patterns/patternSequence'

function node(id: string, type: string, properties: Record<string, unknown> = {}, extra: Record<string, unknown> = {}) {
  const d = NODE_LIBRARY.find((e) => e.type === type) ?? { category: 'graph', inputs: [], outputs: [] }
  return { id, type: 'studioNode', position: { x: 0, y: 0 }, data: { label: type, nodeType: type, category: d.category,
    properties: { ...(NODE_LIBRARY.some((e) => e.type === type) ? libraryDefaults(type) : {}), ...properties }, inputs: d.inputs, outputs: d.outputs, ...extra } } as never
}
const edge = (s: string, sh: string, t: string, th: string) => ({ id: `${s}-${t}-${th}`, source: s, sourceHandle: sh, target: t, targetHandle: th }) as never
const pattern = {
  nodes: [
    node('gi', 'GroupInput', { paramId: 'palette', role: 'palette' }, { outputs: [{ id: 'out', label: 'Palette', dataType: 'palette' }] }),
    node('n', 'Noise'), node('go', 'GroupOutput'),
  ],
  edges: [edge('gi', 'out', 'n', 'paletteIn'), edge('n', 'frame', 'go', 'frame')],
}
const groups = { g0: pattern } as unknown as GroupRegistry

afterEach(() => resetEvaluatorState())

describe('R02-05 sequence palette', () => {
  it('changes what the step draws', () => {
    // The sequence editor offers the lane and saves the value on the step.
    expect(laneCommands('sequence')).toContain('SET_PALETTE')
    const base = { patternId: 'g0', hold: 8, transition: 'crossfade', transitionSec: 0 }
    const show = sequenceToShow([{ ...base, index: 0, palette: 'lava' }], 500, false)
    expect(showToSequence(show, [base], 500, false)[0].palette).toBe('lava')

    const frame = (palette?: string) => {
      resetEvaluatorState()
      const nodes = [
        node('pc', 'PatternCollection', { patternIds: ['g0'] }),
        node('pm', 'PatternSlideshow', { order: 'Sequence', sequence: [{ ...base, ...(palette ? { palette } : {}) }] }),
        node('out', 'MatrixOutput', { width: 8, height: 8 }),
      ]
      const edges = [edge('pc', 'patternset', 'pm', 'patternset'), edge('pm', 'frame', 'out', 'frame')]
      return evaluateGraphFull(nodes, edges, 60, 8, 8, groups, true, true, '', null, 60).frame
    }
    expect(frame('lava')).not.toEqual(frame('ocean'))
  })
})
~~~~

</details>

### S20-05

**Music Player Volume property has no effect in preview or firmware**

- Severity: medium
- Verdict: confirmed
- Location: `src/nodes/show/evaluate.ts:1653-1656`

**Trigger.** Set the Music Player node's Volume property to 0.2 with the Volume input unwired.

**Expected.** Playback and the uploaded player start at volume 0.2.

**Actual.** The preview only reads the property when the port is wired, so applyPlayerTransportControls uses 'controls.volume ?? 1' (line 146). Firmware codegen passes volumeExpr null when unwired (src/nodes/show/codegen.ts line 346) and the player sketch declares float playerVolume = 1.0f.

**Why.** The node declares propertyInputs volume: 'volume' with default 1, so it offers an editable volume. Both evaluator paths gate the read on a wire. No use of the property was found in playerConfigFromGraph. The user's setting is silently ignored and playback is at full software volume.

**Verifier.** The preview takes the Volume property only when the port is wired (src/nodes/show/evaluate.ts:1656-1658), so the runtime falls back to 1 (:146). The player sketch is identical at volume 0.2 and 1: it starts at PLAYER_MAX_VOLUME from the amplifier stage, or playerVolume = 1.0f (src/codegen/playerSketchGenerator.ts:1241), despite the help text at src/state/propertyDescriptions.ts:123.

<details><summary>Failing test</summary>

~~~~tsx
import { describe, expect, it } from 'vitest'
import { generatePlayerSketch, playerConfigFromGraph } from '../../../src/codegen/playerSketchGenerator'
import { evaluateGraphFull } from '../../../src/state/graphEvaluator'
import { usePlayerTransport } from '../../../src/state/player/playerTransport'
import { NODE_LIBRARY, libraryDefaults } from '../../../src/state/nodeLibrary'

function node(id: string, type: string, properties: Record<string, unknown> = {}) {
  const d = NODE_LIBRARY.find((e) => e.type === type)!
  return { id, type: 'studioNode', position: { x: 0, y: 0 }, data: { label: type, nodeType: type, category: d.category,
    properties: { ...libraryDefaults(type), ...properties }, inputs: d.inputs, outputs: d.outputs } } as never
}
const edge = (s: string, sh: string, t: string, th: string) => ({ id: `${s}-${t}-${th}`, source: s, sourceHandle: sh, target: t, targetHandle: th }) as never
const nodes = [node('pm', 'PatternMaster', { volume: 0.2 }), node('out', 'MatrixOutput', { width: 8, height: 8 })]
const edges = [edge('pm', 'frame', 'out', 'frame')]

describe('S20-05 Music Player Volume property', () => {
  it('sets the preview player level', () => {
    const sent: number[] = []
    const original = usePlayerTransport.getState().dispatchControls
    usePlayerTransport.setState({ dispatchControls: (c: { volume?: number }) => { if (c.volume != null) sent.push(c.volume) } } as never)
    const { outputs } = evaluateGraphFull([...nodes, node('si', 'SongInfo')], [...edges, edge('pm', 'display', 'si', 'display')], 60, 8, 8, {}, true, true, '', null, 60)
    usePlayerTransport.setState({ dispatchControls: original })
    console.log(outputs.get('si'), sent)
    expect(outputs.get('si')?.volume).toBeCloseTo(0.2)
  })
  it('sets the uploaded player level', () => {
    const renderers = { buffers: [], helpers: [], functions: ['void render_p0(uint32_t ms) { (void)ms; }'], count: 1, params: [] }
    const at = (volume: number) => generatePlayerSketch(
      playerConfigFromGraph([node('pm', 'PatternMaster', { volume }), nodes[1]], edges, undefined, 'pm'), renderers, { genericPlayer: true })
    expect(at(0.2)).not.toBe(at(1))
  })
})
~~~~

</details>

### S22-02

**Tempo Clock driven by a steady Sync (or Tap) pulse stops pulsing Beat and never pulses Bar**

- Severity: medium
- Verdict: confirmed
- Location: `src/nodes/signal/evaluate.ts:235-281`

**Trigger.** Wire an Interval node (0.5 s) into Tempo Clock's Sync with default properties (120 BPM, 4 beats per bar), and use the Beat or Bar output. Beat Detect's Beat on a steady song behaves similarly.

**Expected.** Locked to the incoming beat, the clock pulses Beat on each beat and Bar on every fourth, as its help text describes.

**Actual.** Each sync pulse resets resetOffset and bankedBeats, so the count is 0 on that frame and stays below 1 until the next pulse resets it again. Beat fires only when timing jitter delays a pulse, and Bar never fires.

**Why.** registerPulse sets resetOffset = t and bankedBeats = 0 before elapsedBeats is computed. beat needs beatCount > lastBeatCount, so it needs a whole beat period to pass after the latest pulse. With pulses arriving at the tempo itself, the next pulse lands as that period ends and resets the count first, and the sync frame emits no beat of its own. The count never reaches beatsPerBar. The firmware clockCpp (src/codegen/signalControlCpp.ts, _clkOrigin_ = _now on a pulse, _clkBeatCount_ > _clkLastBeat_) has the same rule, so the board does the same.

**Verifier.** registerPulse resets resetOffset and bankedBeats on every sync edge (src/nodes/signal/evaluate.ts:245-247), so a steady 0.5 s pulse gave 20 pulses, 0 beats and 0 bars. The sketch resets its origin the same way (src/codegen/signalControlCpp.ts:287), so the board shares the fault; the help text says Sync locks the clock to an incoming beat.

**Lead read (sample):** holds. registerPulse zeroes resetOffset and bankedBeats on every pulse and lastBeatCount is not reset, so a steady pulse never raises the beat count (signal/evaluate.ts:245-247, :273-277).

<details><summary>Failing test</summary>

~~~~tsx
import { describe, expect, it } from 'vitest'
import { evaluateGraphFull, resetEvaluatorState } from '../../../src/state/graphEvaluator'
import { NODE_LIBRARY, libraryDefaults } from '../../../src/state/nodeLibrary'

function node(id: string, type: string, properties: Record<string, unknown> = {}) {
  const d = NODE_LIBRARY.find((e) => e.type === type)!
  return { id, type: 'studioNode', position: { x: 0, y: 0 }, data: { label: type, nodeType: type, category: d.category,
    properties: { ...libraryDefaults(type), ...properties }, inputs: d.inputs, outputs: d.outputs } } as never
}

describe('S22-02 Tempo Clock locked to a steady Sync pulse', () => {
  it('pulses Beat every beat and Bar every fourth', () => {
    resetEvaluatorState()
    const nodes = [node('iv', 'Interval', { interval: 0.5 }), node('tc', 'TempoClock')]
    const out = (NODE_LIBRARY.find((e) => e.type === 'Interval')!.outputs as { id: string }[])[0].id
    const edges = [{ id: 'e', source: 'iv', sourceHandle: out, target: 'tc', targetHandle: 'sync' }] as never
    let pulses = 0, beats = 0, bars = 0, last = false
    for (let i = 0; i <= 600; i++) {
      const { outputs } = evaluateGraphFull(nodes, edges, i, 8, 8, {}, true, true, '', null, i)
      const pulse = Boolean(outputs.get('iv')?.[out])
      if (pulse && !last) pulses++
      last = pulse
      if (outputs.get('tc')?.beat) beats++
      if (outputs.get('tc')?.bar) bars++
    }
    console.log({ pulses, beats, bars })
    expect(pulses).toBeGreaterThanOrEqual(18)
    expect(beats).toBeGreaterThanOrEqual(pulses - 2)
    expect(bars).toBeGreaterThanOrEqual(3)
  })
})
~~~~

</details>

### S21-02

**A changing wired Count restarts the Flow Field, Starfield and Boids preview, while the board carries on**

- Severity: medium
- Verdict: confirmed
- Location: `src/nodes/simulations/evaluate.ts:573-580`

**Trigger.** Wire a slow LFO through Map Range (for example 20 to 80) into the Count input of Flow Field, Starfield or Boids, and watch the preview.

**Expected.** As in the sketch, the existing particles, stars or boids and the flow trail persist, and only the number of active entries changes.

**Actual.** Each time the integer count changes, the preview reseeds and re-creates the whole population (lines 573-580 for Flow Field, which also zeroes its trail; lines 823-828 for Starfield; lines 876-886 for Boids). With a moving signal the preview keeps jumping and Flow Field trails never build up.

**Why.** The preview keys its state on the array length equalling the current count. The sketch allocates the pool at the maximum once, behind a one-shot init flag, and only loops to _count (src/nodes/simulations/codegen.ts:534-541, 733-738, 762-771), so nothing is reset on the board. All three nodes expose Count as an input port, so this is a supported graph.

**Verifier.** The preview rebuilds the state, including a zeroed trail, whenever the integer count differs (src/nodes/simulations/evaluate.ts:573-580; Starfield and Boids test length the same way). The firmware sizes the pool at the maximum for a wired count and only moves _count (src/nodes/simulations/codegen.ts, poolCpp at :70-77 and FlowField at about :534-540). Changing 40 to 41 dropped summed frame brightness from 293180 to 113466; only Flow Field was executed.

<details><summary>Failing test</summary>

~~~~tsx
import { describe, expect, it } from 'vitest'
import { evaluateGraphFull, resetEvaluatorState } from '../../../src/state/graphEvaluator'
import { NODE_LIBRARY, libraryDefaults } from '../../../src/state/nodeLibrary'

function node(id: string, type: string, properties: Record<string, unknown> = {}) {
  const d = NODE_LIBRARY.find((e) => e.type === type)!
  return { id, type: 'studioNode', position: { x: 0, y: 0 }, data: { label: type, nodeType: type, category: d.category,
    properties: { ...libraryDefaults(type), ...properties }, inputs: d.inputs, outputs: d.outputs } } as never
}
const edge = (s: string, sh: string, t: string, th: string) => ({ id: `${s}-${t}-${th}`, source: s, sourceHandle: sh, target: t, targetHandle: th }) as never
const lit = (f: { r: number; g: number; b: number }[][]) => f.flat().reduce((s, p) => s + p.r + p.g + p.b, 0)

describe('S21-02 wired Count changing by one', () => {
  it('keeps the Flow Field trail, as the sketch does', () => {
    resetEvaluatorState()
    const edges = [edge('m', 'result', 'ff', 'count')]
    const run = (tick: number, count: number) => evaluateGraphFull(
      [node('m', 'Math', { op: 'add', a: count, b: 0 }), node('ff', 'FlowField', { trail: 0.95, seed: 7 })],
      edges, tick, 32, 32, {}, true, true, '', null, tick)
    let before = 0
    for (let tick = 0; tick < 120; tick++) before = lit(run(tick, 40).outputs.get('ff')!.frame as never)
    const after = lit(run(120, 41).outputs.get('ff')!.frame as never)
    console.log({ before, after })
    expect(after).toBeGreaterThan(before / 2)
  })
})
~~~~

</details>

### S15-02

**Retargeting a Debug node keeps the previous part's readings and run, giving verdicts about a part never measured**

- Severity: medium
- Verdict: confirmed
- Location: `src/state/debug/debugSessionStore.ts:18-27`

**Trigger.** Wire a PIR Motion Sensor to a Debug node, type 0 for 'Module supply' (and tick isolation steps). Then wire a Relay's debug socket into the same node, or use 'Debug this part' on another bench-only part with that unwired Debug node selected.

**Expected.** The new part starts with no readings, ticks or probe result.

**Actual.** The relay immediately shows 'The module has no power' (and wire, rest or moves answers with matching ids), the isolation boxes stay ticked by index, and a finished probe run of the old part is read by the new part's probe.

**Why.** Readings, ticks and runs are keyed only by the Debug node id. Profiles share step ids such as 'vcc', 'rest', 'moves' and 'clicks'. Nothing calls clear or dismiss when the target changes (the only clear is the manual button), and debugPartOnCanvas explicitly reuses a selected unwired Debug node for a different part.

**Verifier.** Readings and ticks are keyed only by Debug node id (src/state/debug/debugSessionStore.ts:18-27), and nothing clears them on retarget: debugPartOnCanvas reuses an unwired selected node and only rewrites targetPartId (src/components/Hardware/hardwarePartActions.ts:591-650). The test shows the Relay judged 'The module has no power' from the PIR's reading. The run is also filtered by debugNodeId only (DebugNodeBody.tsx:44).

<details><summary>Failing test</summary>

~~~~tsx
// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { render } from '@testing-library/react'
import DebugNodeBody from '../../../src/components/Canvas/bodies/DebugNodeBody'
import { useGraphStore, type StudioNode } from '../../../src/state/graphStore'
import { useDebugSessionStore } from '../../../src/state/debug/debugSessionStore'
import { NODE_LIBRARY, libraryDefaults } from '../../../src/state/nodeLibrary'

function node(id: string, nodeType: string, properties: Record<string, unknown> = {}): StudioNode {
  const def = NODE_LIBRARY.find((entry) => entry.type === nodeType)
  return {
    id, type: 'studioNode', position: { x: 0, y: 0 },
    data: {
      label: def?.label ?? nodeType, nodeType, category: def?.category ?? 'input',
      properties: { ...libraryDefaults(nodeType), ...properties },
      inputs: def?.inputs ?? [], outputs: def?.outputs ?? [],
    },
  } as unknown as StudioNode
}

describe('S15-02 retargeting a Debug node', () => {
  it('does not judge the new part by the old part reading', () => {
    useGraphStore.getState().loadGraph([], [])
    const nodes = [node('pir', 'MotionInput'), node('relay', 'RelayOutput'), node('d', 'Debug', { targetPartId: 'pir' })]
    useGraphStore.setState({ nodes, edges: [] })
    useDebugSessionStore.getState().setReading('d', 'vcc', 0)
    const view = render(<DebugNodeBody nodeId="d" />)
    expect(view.queryByText(/The module has no power/)).not.toBeNull()
    useGraphStore.getState().updateNodeProperty('d', 'targetPartId', 'relay')
    view.rerender(<DebugNodeBody nodeId="d" />)
    view.unmount()
    const after = render(<DebugNodeBody nodeId="d" />)
    expect(after.container.textContent).toContain('Relay')
    expect(after.queryByText(/The module has no power/)).toBeNull()
  })
})
~~~~

</details>

### S15-01

**LED Debug test reuses old colour answers after the Color Order repair and offers to revert the correct order**

- Severity: medium
- Verdict: confirmed
- Location: `src/state/debug/profiles/ledOutput.ts:63-75`

**Trigger.** LED output set to Color Order GRB on a strip that is really RGB. Debug node, Run diagnostic, answer red = Green and green = Red, then click 'Set Color Order to RGB'. The run section stays open; pressing Close and running the diagnostic again also keeps the answers.

**Expected.** After the repair the old observations are discarded, or still judged against the order the running sketch was built with, so RGB is not reported as wrong.

**Actual.** The card immediately becomes a fault: 'The strip's colour order is GRB, not RGB', with a button that sets the order back to GRB.

**Why.** ledFindings reads the configured order from the live property (ctx.props.colorOrder) but the answers were observed under the sketch built with the previous order. With configured RGB and the old answers red=G, green=R, actualColorOrder returns GRB. The answers live in useDebugSessionStore and neither the repair nor debugRunStore.start clears the probe-* keys, so a fresh run shows the wrong verdict before the user answers anything.

**Verifier.** ledFindings judges stored probe-red/probe-green answers against the current colorOrder (src/state/debug/profiles/ledOutput.ts:63-75), and the repair only updates properties without clearing answers or the run (DebugNodeBody.tsx repair). The test clicks 'Set Color Order to RGB' and the card immediately offers 'Set Color Order to GRB'.

<details><summary>Failing test</summary>

~~~~tsx
// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { fireEvent, render } from '@testing-library/react'
import DebugNodeBody from '../../../src/components/Canvas/bodies/DebugNodeBody'
import { useGraphStore, type StudioNode } from '../../../src/state/graphStore'
import { useDebugRunStore } from '../../../src/state/debug/debugRunStore'
import { LED_PROBE_KIND } from '../../../src/codegen/sketches/debug/ledProbeKind'
import { NODE_LIBRARY, libraryDefaults } from '../../../src/state/nodeLibrary'

function node(id: string, nodeType: string, properties: Record<string, unknown> = {}): StudioNode {
  const def = NODE_LIBRARY.find((entry) => entry.type === nodeType)
  return {
    id, type: 'studioNode', position: { x: 0, y: 0 },
    data: {
      label: def?.label ?? nodeType, nodeType, category: def?.category ?? 'input',
      properties: { ...libraryDefaults(nodeType), ...properties },
      inputs: def?.inputs ?? [], outputs: def?.outputs ?? [],
    },
  } as unknown as StudioNode
}

describe('S15-01 colour answers after the Color Order repair', () => {
  it('does not offer to revert the repaired order', () => {
    useGraphStore.getState().loadGraph([], [])
    useGraphStore.setState({ nodes: [node('out', 'MatrixOutput', { colorOrder: 'GRB' }), node('d', 'Debug', { targetPartId: 'out' })], edges: [] })
    useDebugRunStore.setState({ run: { debugNodeId: 'd', probeKind: LED_PROBE_KIND, phase: 'running', fields: { step: 'red' }, lines: 1, error: null } })
    const view = render(<DebugNodeBody nodeId="d" />)
    const answer = (group: RegExp, label: string) => {
      const box = view.getByRole('group', { name: group })
      fireEvent.click([...box.querySelectorAll('button')].find((b) => b.textContent === label)!)
    }
    answer(/solid red/, 'Green')
    answer(/solid green/, 'Red')
    fireEvent.click(view.getByRole('button', { name: 'Set Color Order to RGB' }))
    expect((useGraphStore.getState().nodes.find((n) => n.id === 'out')!.data.properties as { colorOrder: string }).colorOrder).toBe('RGB')
    expect(view.queryByRole('button', { name: 'Set Color Order to GRB' })).toBeNull()
  })
})
~~~~

</details>

### S09-05

**Loading a project whose touch panel uses a part this version does not have deletes the wires from its fixed-layout Touch controls**

- Severity: medium
- Verdict: confirmed
- Location: `src/state/displayNodeSync.ts:155-177`

**Trigger.** Open a v1 project saved by a newer version (or with an unavailable part) whose TransportDisplay partId is unknown here, on a fixed layout, with Touch outputs such as playPause wired to a player.

**Expected.** A held node is kept exactly as saved: ports and wires survive load, save and reload (build/parts/partResolution.ts).

**Actual.** The Touch node is rebuilt with no control outputs and its wires are filtered out on load; the next autosave persists the loss.

**Why.** displayHasTouch returns false for an unknown part id, and tftControllerForProps returns null, so fixedControlPorts stays empty. The edge filter at lines 224-232 then drops every edge whose sourceHandle is not among the ports. loadGraph runs this sync on every load, and there is no keepsSavedPorts equivalent here.

**Verifier.** src/state/displayNodeSync.ts:155-156 adds no fixed control outputs when displayHasTouch is false, which it is for an unknown partId, and the edge filter at displayNodeSync.ts:232-240 then drops the Touch wires. loadGraph runs this sync, against the held-node contract in build/parts/partResolution.ts:20. A control case with a known part keeps the wire.

<details><summary>Failing test</summary>

~~~~tsx
import { describe, it, expect } from 'vitest'
import { useGraphStore, ROOT_GRAPH_ID, type StudioNode, type StudioEdge } from '../../../src/state/graphStore'

const node = (id: string, nodeType: string, properties: Record<string, unknown> = {}) => ({
  id, type: 'studioNode', position: { x: 0, y: 0 },
  data: { label: nodeType, nodeType, category: 'hardware', properties, inputs: [], outputs: [] },
}) as unknown as StudioNode
const edge = (id: string, source: string, sourceHandle: string, target: string, targetHandle: string) =>
  ({ id, source, sourceHandle, target, targetHandle }) as unknown as StudioEdge

function load(partId: string) {
  useGraphStore.getState().loadGraph(
    [
      node('player', 'PatternMaster'),
      node('panel', 'TransportDisplay', { partId, tftLayout: 'Auto' }),
      node('touch', 'TouchInput', { panelId: 'panel' }),
    ],
    [
      edge('show', 'player', 'display', 'panel', 'display'),
      edge('press', 'touch', 'playPause', 'player', 'playPause'),
    ],
    { graphData: {}, graphs: { [ROOT_GRAPH_ID]: { id: ROOT_GRAPH_ID, name: 'Main' } }, activeGraphId: ROOT_GRAPH_ID, trusted: true },
  )
  return useGraphStore.getState().edges.map((e) => e.id).sort()
}

describe('S09-05', () => {
  it('control: a known touch panel keeps the playPause wire', () => {
    expect(load('st7789v-xpt2046-touch-240x320')).toContain('press')
  })
  it('a panel with an unavailable part keeps the Touch wire on load', () => {
    expect(load('not-a-real-part')).toContain('press')
  })
})
~~~~

</details>

### S12-01

**A second screen's transport or level control with the same role does nothing, and its Touch output is hidden so it cannot be wired**

- Severity: medium
- Verdict: confirmed
- Location: `src/state/displays/designControlBundle.ts:132-137`

**Trigger.** A panel design with a template screen (for example Minimal Transport) on a Music Player panel. Duplicate that screen, or place a second transport template on another screen. Wire Touch Controls to the player, switch to screen 2 and press Next, Previous or Play.

**Expected.** The Next, Previous or Play button on the screen being shown commands the player, as the same button on screen 1 does. Failing that, the app says it is not carried and lets the user wire it.

**Actual.** Only the first widget per field across every screen goes on the Controls bundle. The later screen's buttons publish nothing, on the preview and on the board. No warning appears, and their output ports are hidden on the Touch node.

**Why.** designControlBundle passes every placed widget of every screen to designBundleControls, which skips any field already claimed. duplicateDisplayScreen copies widget properties, including controlRole, so the copies carry the same role. displayDocumentTouchOutputPorts marks every role-stamped output carriedByControls, without regard to whether it was claimed. StudioNode.tsx line 1288 hides carriedByControls ports that are not already wired, so the unclaimed control cannot be connected by hand.

**Verifier.** designControlBundle.ts:135-137 keeps only the first widget per field across all placed widgets, and duplicateDisplayScreen (displayEditor.ts:1033-1045) copies controlRole, so screen 2's Previous, Play and Next are dropped. displayRegistry.ts:1171-1180 still marks them carriedByControls and StudioNode.tsx:1288 hides those ports unless already wired. The one-per-field comment (designControlBundle.ts:132-134) explains a shared press-state key but does not cover telling the user or leaving the ports wirable.

<details><summary>Failing test</summary>

~~~~tsx
import { describe, expect, it } from 'vitest'
import { createDisplayDocument, duplicateDisplayScreen } from '../../../src/state/displays/displayEditor'
import { applyDisplayTemplate } from '../../../src/state/displays/displayTemplates'
import { designControlBundle } from '../../../src/state/displays/designControlBundle'
import { displayDocumentTouchOutputPorts } from '../../../src/state/displays/displayRegistry'
import type { StudioNode } from '../../../src/state/graphStore'

const panel = { id: 'tft', position: { x: 0, y: 0 }, data: { nodeType: 'TransportDisplay', properties: {} } } as unknown as StudioNode

describe('S12-01', () => {
  it('every control hidden as carried by Controls is actually on the bundle', () => {
    const one = applyDisplayTemplate(createDisplayDocument('screen', 240, 320), 'now-playing')
    const two = duplicateDisplayScreen(one, 'main').document
    const next = two.widgets.filter((w) => w.properties?.controlRole === 'transportNext')
    expect(next).toHaveLength(2)
    const hidden = displayDocumentTouchOutputPorts(two).filter((p) => p.carriedByControls && p.controlRole).map((p) => p.id)
    const bundled = designControlBundle(panel, two, [panel], []).map((c) => c.portId)
    expect(hidden.filter((id) => !bundled.includes(id))).toEqual([])
  })
})
~~~~

</details>

### S12-03

**Rotating a screen design moves a Container's children by a different amount from the Container, pushing them out of it**

- Severity: medium
- Verdict: confirmed
- Location: `src/state/displays/displayEditor.ts:139-178`

**Trigger.** A 320x240 design with a Container at x40 y40 160x160 holding a Text at x48 y160 96x32. Switch the view to portrait (240x320).

**Expected.** The child keeps its place inside the Container, as it does when the Container is dragged or edited.

**Actual.** Each widget's centre is scaled on its own while its size is kept. The Container lands near y80 (inner bottom about 239) and the Text near y216 to y224, so it extends to about y248 or beyond and is cut off by its Container.

**Why.** resizedScreenWidgets treats containers and children as unrelated boxes: centre times scaleY, with width and height unchanged. A child's offset from the container's centre is therefore stretched by the scale while the container does not grow. Unlike translateDisplayWidgets and updateDisplayWidgets, resizeDisplayDocument never calls carryContainerChildren. Both the editor's orientation buttons and panel rotation through displayDocumentsForMountedPanel use this path.

**Verifier.** resizedScreenWidgets (displayEditor.ts:159-178) scales each widget's centre on its own and keeps its size, with no use of parentId or carryContainerChildren. The test's child ends at y=248 while the Container's inner bottom is 239, although it started inside. The comment at displayEditor.ts:104-117 documents keeping size, not pushing children out of their Container; the only mitigation is the 'cut off by its container' layout issue.

**Lead read (sample):** holds. displayEditor.ts:159-178 scales each widget's centre independently with no parent handling.

<details><summary>Failing test</summary>

~~~~tsx
import { describe, expect, it } from 'vitest'
import {
  adoptDisplayWidgets, createDisplayDocument, displayContainerInnerBounds, resizeDisplayDocument,
} from '../../../src/state/displays/displayEditor'
import { displayWidgetParent, type DisplayDocument, type DisplayWidget, type PlacedDisplayWidget } from '../../../src/state/displays/displayDocument'

describe('S12-03', () => {
  it('keeps a Container child inside its Container across a rotation', () => {
    const base = createDisplayDocument('screen', 320, 240)
    const withWidgets: DisplayDocument = { ...base, widgets: [
      { id: 'box', type: 'Container', label: 'Box', bounds: { x: 40, y: 40, width: 160, height: 160 }, properties: {} },
      { id: 'text', type: 'Text', label: 'Words', bounds: { x: 48, y: 160, width: 96, height: 32 }, properties: {} },
    ] as DisplayWidget[] }
    const before = adoptDisplayWidgets(withWidgets, ['text'])
    const inside = (doc: DisplayDocument) => {
      const child = doc.widgets.find((w) => w.id === 'text') as PlacedDisplayWidget
      const parent = displayWidgetParent(doc, child)
      expect(parent?.id).toBe('box')
      const inner = displayContainerInnerBounds(parent!, doc.theme)
      return { childBottom: child.bounds.y + child.bounds.height, innerBottom: inner.y + inner.height }
    }
    const was = inside(before)
    expect(was.childBottom).toBeLessThanOrEqual(was.innerBottom)
    const now = inside(resizeDisplayDocument(before, { width: 240, height: 320 }, '0'))
    expect(now.childBottom).toBeLessThanOrEqual(now.innerBottom)
  })
})
~~~~

</details>

### S12-02

**Connect template controls draws two wires into one input when a design has two controls with the same role**

- Severity: medium
- Verdict: confirmed
- Location: `src/state/displays/templateControlPlan.ts:283-307`

**Trigger.** A Music Player already has a Player Controls node wired into its Controls input (so no single Controls wire can be used). Its panel design has two Next buttons, for example after duplicating a template screen. Press Connect template controls.

**Expected.** At most one wire lands on the player's next input, and the second button is listed as unrouted.

**Actual.** Both buttons are planned onto the same port and connectTemplateControls appends both edges, leaving one input with two incoming wires. Evaluation can follow only one of them, so the other button is dead. The result also reports both as connected.

**Why.** The occupied check searches only the existing edges array, never the wires already pushed in this loop. The second widget with the same role therefore finds the port free and is pushed too. When plan.controlsWire is absent, connectTemplateControls (graphStore.ts) connects every planned wire with no dedupe. The inverted outputBlackout role does the same through two Not nodes into one enabled input.

**Verifier.** templateControlPlan.ts:287 checks occupancy only against existing edges, never against wires already planned, so two same-role controls both target player.previous, playPause and next. connectTemplateControls (graphStore.ts:3354-3393) appends an edge for every planned wire and counts each as connected. It needs the per-cable path, which an already-wired Controls input triggers (templateControlPlan.ts:311-316).

<details><summary>Failing test</summary>

~~~~tsx
import { describe, expect, it } from 'vitest'
import { createDisplayDocument, duplicateDisplayScreen } from '../../../src/state/displays/displayEditor'
import { applyDisplayTemplate } from '../../../src/state/displays/displayTemplates'
import { templateControlPlan } from '../../../src/state/displays/templateControlPlan'
import { NODE_LIBRARY, libraryDefaults } from '../../../src/state/nodeLibrary'
import type { StudioEdge, StudioNode } from '../../../src/state/graphStore'

function node(id: string, nodeType: string, properties: Record<string, unknown> = {}): StudioNode {
  const def = NODE_LIBRARY.find((e) => e.type === nodeType)
  return { id, type: 'studioNode', position: { x: 0, y: 0 }, data: { label: nodeType, nodeType, category: def?.category ?? 'output',
    properties: { ...libraryDefaults(nodeType), ...properties }, inputs: def?.inputs ?? [], outputs: def?.outputs ?? [] } } as StudioNode
}
const edge = (source: string, sourceHandle: string, target: string, targetHandle: string) =>
  ({ id: `${source}-${sourceHandle}-${target}-${targetHandle}`, source, sourceHandle, target, targetHandle }) as StudioEdge

describe('S12-02', () => {
  it('plans at most one wire into each input', () => {
    const one = applyDisplayTemplate(createDisplayDocument('screen', 240, 320), 'now-playing')
    const two = duplicateDisplayScreen(one, 'main').document
    const panel = node('tft', 'TransportDisplay', { displayId: 'screen' })
    const nodes = [panel, node('player', 'PatternMaster'), node('touch', 'TouchInput', { panelId: 'tft' }), node('pc', 'PlayerControls')]
    const plan = templateControlPlan(panel, two, nodes, [edge('player', 'display', 'tft', 'display'), edge('pc', 'controls', 'player', 'controls')])
    expect(plan.wires.length).toBeGreaterThan(0)
    const targets = plan.wires.map((w) => `${w.targetId}.${w.targetPort}`)
    expect(targets).toEqual([...new Set(targets)])
  })
})
~~~~

</details>

### S12-04

**The Clock layout shows the time as "12:..." on 128-pixel-wide panels and "12:" on 80-wide ones**

- Severity: medium
- Verdict: confirmed
- Location: `src/state/displays/transportDisplay.ts:1208-1229`

**Trigger.** Wire a Clock node to an ST7735 128x128 or 128x160 (portrait) panel using the fixed Clock layout.

**Expected.** The full time HH:MM:SS and the date YYYY-MM-DD are readable, or the layout is refused as not fitting.

**Actual.** The time field is 112 px wide at scale 3 while HH:MM:SS needs 141 px, so it is cut to "12:...". The date needs 118 px at scale 2 and becomes "2026-1...". On the 80x160 panel the time is "12:".

**Why.** transportClockGeometry uses the 240-panel scales (numeralScale 3, bodyScale 2) at every size, with no small-glass composition. tftTextCapacity(112, 3) is 6, so fitTftText replaces the tail of the 8-character time with dots. transportLayoutFits only checks that the boxes are on the glass, so validation accepts the panel. The firmware's clockLoop uses the same geometry and truncates the same way.

**Verifier.** transportClockGeometry (transportDisplay.ts:1208-1229) keeps scale 3 time and scale 2 date on small glass, giving '12:...' and '2026-1...' at 128 wide and '12:' at 80 wide. smallAndRoundPanels.test.ts:101-104 only pins that the boxes fit, not that the text does, and the fit error's own fix text (busValidation.ts) suggests wiring a Clock to a small panel. The firmware uses the same geometry (tftDisplayCpp.ts:1386).

<details><summary>Failing test</summary>

~~~~tsx
import { describe, expect, it } from 'vitest'
import { transportClockGeometry, transportLayoutFits } from '../../../src/state/displays/transportDisplay'
import { fitTftText } from '../../../src/state/displays/tftSurface'

describe('S12-04', () => {
  for (const [w, h] of [[128, 160], [128, 128], [80, 160]]) {
    it(`Clock on ${w}x${h} is refused or shows the whole time and date`, () => {
      const g = transportClockGeometry(w, h)
      const shown = [fitTftText('12:34:56', g.time.w, g.time.scale), fitTftText('2026-12-29', g.date.w, g.date.scale)]
      if (transportLayoutFits('Clock', w, h)) expect(shown).toEqual(['12:34:56', '2026-12-29'])
    })
  }
})
~~~~

</details>

### R03-02

**Two SD Video clips whose names reduce to the same card path overwrite each other on the SD card**

- Severity: medium
- Verdict: confirmed
- Location: `src/state/evaluator/sdVideo.ts:53-59`
- Also reported as: S15-03

**Trigger.** Two SD Video nodes with different clips imported from files such as `my clip.gif` and `my_clip.mp4`, or two files with non-Latin names (both become `clip`), or two long names sharing the first 32 characters. Use Write to card on each node.

**Expected.** Each clip gets its own card file, or validation reports the clash.

**Actual.** Both nodes resolve to the same `/video/<name>.sdv`. The second write replaces the first, so one node plays the other's clip, or stays black when width, height or frame count differ. The preview shows both clips correctly.

**Why.** sdvPath derives the card path from the file name alone and replaces every run of other characters with `_`, falls back to `clip`, and cuts at 32. SdVideoNodeBody writes to sdvPath(clip.name), and the emitter opens the same string (src/nodes/shapes/codegen.ts line 109). The helper compares /video files by content and replaces a different one. validateGraph only checks that a clip is present.

**Verifier.** sdvPath derives the card file from the clip's file name alone (src/state/evaluator/sdVideo.ts:53-59), so different names collapse to one path. findSdVideoErrors (src/utils/validateGraph.ts:569-628) has no clash check, and SdVideoNodeBody.tsx:83 writes to that path, where the helper only skips identical content.

<details><summary>Failing test</summary>

~~~~tsx
import { describe, expect, it } from 'vitest'
import { sdvPath } from '../../../src/state/evaluator/sdVideo'

describe('R03-02 different clips need different card files', () => {
  it('gives differently named files different paths', () => {
    expect(sdvPath('my clip.gif')).not.toBe(sdvPath('my_clip.mp4'))
    expect(sdvPath('花火.gif')).not.toBe(sdvPath('雪.gif'))
  })
})
~~~~

</details>

### S09-02

**A Button Bank on a second board gets its new button pin from the primary board's pin list**

- Severity: medium
- Verdict: confirmed
- Location: `src/state/graphConnections.ts:238-246`

**Trigger.** Primary board is an ESP32 devkit, Board 2 is a different board (for example an Arduino Uno or a XIAO) holding a Button Bank. Drag the bank's trailing add socket onto an input to create a button.

**Expected.** The pin is chosen from Board 2's safe pins, avoiding only pins used on Board 2, as the hardware pane does through boardPartitionOf.

**Actual.** The pin comes from the first Board's profile and the upload store's FQBN, counting pins used on every board. It can be a pin Board 2 does not have or must not use, and assignedBoard records the primary's profile.

**Why.** materializeButtonBankConnection passes the whole root node list to selectedPhysicalBoardProfile, which takes the first node of type Board. assignPartPins draws candidates from that profile. The bank's boardId is never consulted.

**Verifier.** materializeButtonBankConnection (src/state/graphConnections.ts:238-246) uses the whole root graph, the first Board's profile and the upload store FQBN. In the test a bank on an Uno second board gets GPIO13, which is not in that board's safe pool, with assignedBoard naming the primary devkit.

<details><summary>Failing test</summary>

~~~~tsx
import { describe, it, expect } from 'vitest'
import { useGraphStore, ROOT_GRAPH_ID, rootGraphNodes, type StudioNode } from '../../../src/state/graphStore'
import { NODE_LIBRARY } from '../../../src/state/nodeLibrary'
import { boardProfileById } from '../../../src/build/boards/boardProfiles'
import { useUploadStore } from '../../../src/state/./upload/uploadStore'
import { BUTTON_BANK_ADD_HANDLE } from '../../../src/state/player/buttonBank'

const node = (id: string, nodeType: string, props: Record<string, unknown> = {}) => {
  const def = NODE_LIBRARY.find((n) => n.type === nodeType)
  return {
    id, type: 'studioNode', position: { x: 0, y: 0 },
    data: { label: nodeType, nodeType, category: def?.category ?? 'pattern', properties: props, inputs: def?.inputs ?? [], outputs: def?.outputs ?? [] },
  } as unknown as StudioNode
}

describe('S09-02', () => {
  it('allocates the new button pin from the bank own board', () => {
    const second = 'arduino-uno-r3-dip'
    useUploadStore.setState({ selectedFqbn: 'esp32:esp32:esp32' })
    useGraphStore.setState({
      nodes: [
        node('board-root', 'Board', { profileId: 'esp32-generic-devkit-38pin' }),
        node('board-2', 'Board', { profileId: second }),
        node('bank', 'ButtonBank', { boardId: 'board-2', buttons: [] }),
        node('controls', 'PlayerControls'),
      ],
      edges: [], activeGraphId: ROOT_GRAPH_ID, graphData: {},
      graphs: { [ROOT_GRAPH_ID]: { id: ROOT_GRAPH_ID, name: 'Main' } },
    })
    useGraphStore.getState().onConnect({ source: 'bank', sourceHandle: BUTTON_BANK_ADD_HANDLE, target: 'controls', targetHandle: 'playPause' })
    const bank = rootGraphNodes(useGraphStore.getState()).find((n) => n.id === 'bank')!
    const [button] = bank.data.properties.buttons as Array<{ pin: number; assignedBoard?: string }>
    const pool = boardProfileById(second)!.pinSafety!.safeGeneralPurpose
    expect(button.assignedBoard).toBe(second)
    expect(pool).toContain(button.pin)
  })
})
~~~~

</details>

### S09-03

**A property edited during PANIC is written live, then overwritten by Restore, when the hardware is in the root graph and a pattern group is open**

- Severity: medium
- Verdict: confirmed
- Location: `src/state/graphStore.ts:662-676`

**Trigger.** Open a pattern group (or press PANIC at the root and then open one). Press PANIC in the Control Deck. Change the Board's brightness from its hardware-view controls to 100. Press Restore.

**Expected.** The Board stays dark during PANIC, and Restore applies the newly chosen brightness.

**Actual.** The brightness is written to the Board at once, lifting the blackout, and Restore puts the pre-PANIC value back over the new one.

**Why.** blackedOut files held root-graph values under graphId 'root'. editPropertiesUnderPanic's isHeld compares entry.graphId with s.activeGraphId, which is the group's id. heldKeys is therefore empty and the edit goes to editNodePropertyAndSyncVu, which writes the root node. The Board body's brightness control is not disabled during PANIC.

**Verifier.** blackedOut files a root Board under ROOT_GRAPH_ID while a group is open (src/state/graphStore.ts:622), but editPropertiesUnderPanic matches held entries only on s.activeGraphId (graphStore.ts:663-665). The edit is written live during PANIC (200 instead of 0) and Restore puts 90 back over it.

<details><summary>Failing test</summary>

~~~~tsx
import { describe, it, expect } from 'vitest'
import { useGraphStore, ROOT_GRAPH_ID, rootGraphNodes, type StudioNode } from '../../../src/state/graphStore'

const node = (id: string, nodeType: string, properties: Record<string, unknown> = {}) => ({
  id, type: 'studioNode', position: { x: 0, y: 0 },
  data: { label: nodeType, nodeType, category: 'pattern', properties, inputs: [], outputs: [] },
}) as unknown as StudioNode

describe('S09-03', () => {
  it('holds a Board brightness edit under PANIC while a group is open', () => {
    const store = () => useGraphStore.getState()
    store().loadGraph([node('board-root', 'Board', { brightness: 90 }), node('g', 'Group', { groupId: 'group-1' })], [], {
      graphData: { 'group-1': { nodes: [node('fire', 'SolidColor')], edges: [] } },
      graphs: { [ROOT_GRAPH_ID]: { id: ROOT_GRAPH_ID, name: 'Main' }, 'group-1': { id: 'group-1', name: 'Fire' } },
      activeGraphId: ROOT_GRAPH_ID, trusted: true,
    })
    const brightness = () => rootGraphNodes(store()).find((n) => n.id === 'board-root')!.data.properties.brightness
    store().enterGraph('group-1')
    store().panic()
    expect(brightness()).toBe(0)
    store().updateNodeProperty('board-root', 'brightness', 200)
    const during = brightness()
    store().restorePanic()
    expect({ during, after: brightness() }).toEqual({ during: 0, after: 200 })
  })
})
~~~~

</details>

### S09-04

**Disconnect All or re-routing a panel's Display wire leaves the Touch node with the wrong outputs**

- Severity: medium
- Verdict: confirmed
- Location: `src/state/graphStore.ts:2028-2031`

**Trigger.** A touch panel on a fixed layout is fed by a show source and its Touch playPause output is wired back. Right-click the source and choose Disconnect All. Or drag the Display wire's target end onto a second touch panel (reconnectNoodle, lines 1215-1229).

**Expected.** As with deleting the wire, Touch outputs are re-derived: a Waiting panel publishes no controls and a newly fed panel gains them.

**Actual.** The old panel's Touch keeps its fixed control sockets and wires, which vanish later on a panel edit or reload. After a re-route the new panel's Touch has no control sockets to wire.

**Why.** Fixed-layout Touch outputs depend on the panel's display edge. onEdgesChange, removeEdge and deletedFromCanvas call withDisplaysResynced when such a wire goes. disconnectNode and reconnectNoodle only return new edges, and nothing else resyncs.

**Verifier.** disconnectNode (src/state/graphStore.ts:2028-2031) and reconnectNoodle (graphStore.ts:1215-1229) change the Display wire without withDisplaysResynced, unlike removeEdge and completeConnection, and nothing outside the store repairs it. Both tests fail: the old Touch keeps playPause and the newly fed one gets no control sockets.

<details><summary>Failing test</summary>

~~~~tsx
import { describe, it, expect, beforeEach } from 'vitest'
import { useGraphStore, ROOT_GRAPH_ID, type StudioNode, type StudioEdge } from '../../../src/state/graphStore'

const PART = 'st7789v-xpt2046-touch-240x320'
const node = (id: string, nodeType: string, properties: Record<string, unknown> = {}) => ({
  id, type: 'studioNode', position: { x: 0, y: 0 },
  data: { label: nodeType, nodeType, category: 'hardware', properties, inputs: [], outputs: [] },
}) as unknown as StudioNode
const edge = (id: string, source: string, sourceHandle: string, target: string, targetHandle: string) =>
  ({ id, source, sourceHandle, target, targetHandle }) as unknown as StudioEdge
const store = () => useGraphStore.getState()
const ports = (id: string) => (store().nodes.find((n) => n.id === id)!.data.outputs as Array<{ id: string }>).map((p) => p.id)

describe('S09-04', () => {
  beforeEach(() => {
    store().loadGraph(
      [
        node('player', 'PatternMaster'),
        node('panel', 'TransportDisplay', { partId: PART, tftLayout: 'Auto' }),
        node('touch', 'TouchInput', { panelId: 'panel' }),
        node('panel2', 'TransportDisplay', { partId: PART, tftLayout: 'Auto' }),
        node('touch2', 'TouchInput', { panelId: 'panel2' }),
      ],
      [edge('show', 'player', 'display', 'panel', 'display'), edge('press', 'touch', 'playPause', 'player', 'playPause')],
      { graphData: {}, graphs: { [ROOT_GRAPH_ID]: { id: ROOT_GRAPH_ID, name: 'Main' } }, activeGraphId: ROOT_GRAPH_ID, trusted: true },
    )
    expect(ports('touch')).toContain('playPause')
    expect(ports('touch2')).not.toContain('playPause')
  })
  it('Disconnect All on the source re-derives the Touch outputs', () => {
    store().disconnectNode('player')
    expect(ports('touch')).not.toContain('playPause')
  })
  it('re-routing the Display wire moves the controls to the new panel', () => {
    const show = store().edges.find((e) => e.id === 'show')!
    store().reconnectNoodle(show, { source: 'player', sourceHandle: 'display', target: 'panel2', targetHandle: 'display' })
    expect(ports('touch2')).toContain('playPause')
    expect(ports('touch')).not.toContain('playPause')
  })
})
~~~~

</details>

### S11-02

**Library patterns with nested groups are rated and estimated with the nested content missing**

- Severity: medium
- Verdict: confirmed
- Location: `src/state/patterns/patternRating.ts:873-873`

**Trigger.** Save to library a group that contains another group, open a new project (the library is shared between projects), then open Pattern Insights and scan.

**Expected.** The pattern renders and is scored with the nested groups stored in its own saved.groups, as it does after being dropped on the canvas.

**Actual.** The registry is only the open project's groups plus the pattern's top subgraph. saved.groups is never merged, so the inner Group node resolves to nothing. The pattern is scored on blank or partial frames, and its RAM and flash estimates leave out the nested content.

**Why.** SavedPattern.groups carries nested subgraphs, and withRegisteredGroups installs them only when a pattern is placed or collected. currentRatingContext returns just getGroupRegistry(). ratePattern, patternFlashEstimate and patternRamEstimate never read saved.groups. The rating cache key likewise records the nested group as null.

**Verifier.** patternRating.ts:873 builds the registry from the open project's groups plus the top subgraph only, and the popup passes getGroupRegistry() (patternRatingContext.ts:16-17) without withRegisteredGroups or saved.groups. The test renders black with an empty registry, while its control with saved.groups supplied renders lit. patternFlash.ts:53 likewise never merges saved.groups. Dropping the pattern into the project is a workaround.

<details><summary>Failing test</summary>

~~~~tsx
// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { captureWindows } from '../../../src/state/patterns/patternRating'
import type { SavedPattern } from '../../../src/state/patterns/patternLibrary'

const frame = { id: 'frame', label: 'Frame', dataType: 'frame' }
const node = (id: string, nodeType: string, properties: Record<string, unknown> = {}, inputs: unknown[] = [], outputs: unknown[] = []) =>
  ({ id, type: 'studioNode', position: { x: 0, y: 0 }, data: { label: nodeType, nodeType, category: 'pattern', properties, inputs, outputs } }) as never
const edge = (id: string, source: string, target: string) =>
  ({ id, source, target, sourceHandle: 'frame', targetHandle: 'frame' }) as never

describe('S11-02', () => {
  it('renders a library pattern using the nested groups it carries', async () => {
    const saved: SavedPattern = {
      id: 'nested', name: 'nested', createdAt: 0, inputs: [], outputs: [frame] as never,
      subgraph: {
        nodes: [node('g', 'Group', { groupId: 'inner' }, [], [frame]), node('out', 'GroupOutput', {}, [frame])],
        edges: [edge('e1', 'g', 'out')],
      },
      groups: {
        inner: {
          nodes: [node('s', 'SolidColor', { r: 200, g: 40, b: 90 }, [], [frame]), node('o', 'GroupOutput', {}, [frame])],
          edges: [edge('e2', 's', 'o')],
        },
      },
    }
    // A project that does not own the nested group: the registry is empty.
    const windows = await captureWindows(saved, 8, 8, {}, true, 'pulse', 1)
    const lit = windows.flat().some((f) => f.some((row) => row.some((p) => p.r || p.g || p.b)))
    // Control: the same render lights up once the carried groups are in the registry.
    const control = await captureWindows(saved, 8, 8, saved.groups!, true, 'pulse', 1)
    expect(control.flat().some((f) => f.some((row) => row.some((p) => p.r || p.g || p.b)))).toBe(true)
    expect(lit).toBe(true)
  })
})
~~~~

</details>

### S11-04

**Dragging a sequence step silently discards its transition, speed, brightness, energy and palette**

- Severity: medium
- Verdict: confirmed
- Location: `src/state/patterns/patternSequence.ts:184-184`

**Trigger.** In Edit sequence, with a step 2 that has a crossfade and a brightness value, drag step 2's pattern clip sideways (or edit its At time) to change how long step 1 holds.

**Expected.** Step 2 moves and keeps its transition and values.

**Actual.** Only the SET_PATTERN event moves. The TRANSITION and value events stay at the old time, showToSequence reads only events at exactly the new start, and the saved step 2 has transitionSec 0 and no speed, brightness, energy or palette.

**Why.** The clip's pointer handler calls dragEvents with only the clip's own event index, and moveEvents shifts only those indices. The At (s) field likewise changes only the selected event. showToSequence filters on event.t === start, so every event left behind is dropped from the stored sequence without any message.

**Verifier.** ShowLaneEditor.tsx dragEvents moves only the selected indices through moveEvents (showLanes.ts), and showToSequence reads transition and values only at the new SET_PATTERN time (patternSequence.ts:184-189). The test shows step 2 saved with transitionSec 0 and no speed, brightness, energy or palette. Editor Undo restores them, which is the workaround.

<details><summary>Failing test</summary>

~~~~tsx
import { describe, expect, it } from 'vitest'
import { sequenceToShow, showToSequence, type PatternStep } from '../../../src/state/patterns/patternSequence'
import { moveEvents } from '../../../src/state/player/showLanes'

describe('S11-04', () => {
  it('dragging the step 2 pattern clip keeps its transition and values', () => {
    const steps: PatternStep[] = [
      { index: 0, hold: 4, transition: 'crossfade', transitionSec: 1 },
      { index: 1, hold: 4, transition: 'wipe', transitionSec: 1, speed: 2, brightness: 0.5, energyValue: 0.7, palette: 'Lava' },
    ]
    const show = sequenceToShow(steps, 500, false)
    const clip = show.events.findIndex((e) => e.cmd === 'SET_PATTERN' && e.t === 4000)
    // Exactly what ShowLaneEditor.dragEvents does for an unselected clip.
    const events = moveEvents(show.events, [clip], 500, (t) => t, show.durationMs)
    const back = showToSequence({ ...show, events }, steps, 500, false)
    expect(back[0].hold).toBe(4.5)
    expect(back[1]).toMatchObject({ transitionSec: 1, speed: 2, brightness: 0.5, energyValue: 0.7, palette: 'Lava' })
  })
})
~~~~

</details>

### S11-03

**Editing a sequence turns the loop-back transition into step 1 into a hard cut**

- Severity: medium
- Verdict: confirmed
- Location: `src/state/patterns/patternSequence.ts:185-210`

**Trigger.** Set a Pattern Slideshow to Sequence order, press Add step twice (each step has a 1 s crossfade), open Edit sequence and make any edit, for example add a brightness point.

**Expected.** Step 1 keeps its 1 s transition, which plays every time the sequence wraps from the last step to the first.

**Actual.** Step 1 is saved with transitionSec 0, so preview and firmware hard-cut on every wrap. The lane editor offers no way to set it back.

**Why.** sequenceToShow emits no TRANSITION event for order 0, and showToSequence forces transition to undefined for order 0. It therefore writes transitionSec 0 instead of keeping the previous value. Both advanceSequence in the preview and the firmware table seqTransMs[0] use step 1's transition when the sequence wraps.

**Verifier.** sequenceToShow emits no TRANSITION for step 0 (patternSequence.ts:127) and showToSequence then stores transitionSec 0 for it (lines 185 and 208). Step 0's transition is used on wrap by both the preview (nodes/show/evaluate.ts:1272) and firmware (seqTransMs[seqStep], showGenerator.ts:1883), so every wrap becomes a hard cut after any edit. No documented contract or existing test makes this intended.

<details><summary>Failing test</summary>

~~~~tsx
import { describe, expect, it } from 'vitest'
import { sequenceToShow, showToSequence, type PatternStep } from '../../../src/state/patterns/patternSequence'

describe('S11-03', () => {
  it('keeps step 1 transition (played on every wrap) through a lane-editor round trip', () => {
    const steps: PatternStep[] = [
      { index: 0, hold: 4, transition: 'crossfade', transitionSec: 1 },
      { index: 1, hold: 4, transition: 'crossfade', transitionSec: 1 },
    ]
    const back = showToSequence(sequenceToShow(steps, 500, false), steps, 500, false)
    expect(back[0].transitionSec).toBe(1)
  })
})
~~~~

</details>

### S13-02

**Deleting one of two DDP or DMX input nodes shuts the shared preview listener, leaving the remaining node dead**

- Severity: medium
- Verdict: confirmed
- Location: `src/state/peripherals/ddpStore.ts:107-111`

**Trigger.** In a trusted workspace add two DDP Input nodes (or two Art-Net DMX / Art-Net nodes on the same universe and port), then delete one of them.

**Expected.** The remaining node keeps receiving in the preview.

**Actual.** The deleted node's body cleanup calls stop(), which clears polling and stops the helper listener unconditionally. The surviving body's effect dependencies have not changed, so it never calls configure() again and the node shows not listening, with no frames, until its port, size or trust changes or the page reloads.

**Why.** DdpInputBody and DmxInputBody each call configure on mount and stop on cleanup against one singleton store. The store keeps no count of users, so any one unmount tears the listener down for all. dmxStore.stop (dmxStore.ts lines 155-163) has the same shape. The ddpStore header says a second DDP node shares the same frame, so two nodes are an intended setup, and the documented DMX singleton limit covers only differing universes.

**Verifier.** DdpInputBody's effect cleanup calls stop() (DdpInputBody.tsx:42-44), and ddpStore.ts:107-111 clears the shared poll timer and stops the helper listener with no reference count; the surviving body's dependencies do not change, so it never reconfigures. DdpInput is not in SINGLETON_NODE_TYPES (graphNodeHelpers.ts:40), so two can be added. The Art-Net half of the claim is largely unreachable because DMXInput is a singleton, so only the DDP case stands as written.

<details><summary>Failing test</summary>

~~~~tsx
// @vitest-environment jsdom
import { render, act } from '@testing-library/react'
import { vi } from 'vitest'

const calls = vi.hoisted(() => ({ start: 0, stop: 0, frame: 0 }))
vi.mock('../../../src/utils/backendClient', async (original) => ({
  ...(await original<Record<string, unknown>>()),
  startDdpListener: async () => { calls.start++; return { ok: true } },
  stopDdpListener: async () => { calls.stop++; return { ok: true } },
  getDdpFrame: async () => { calls.frame++; return { listening: true, live: true, packetRate: 30, pixels: '' } },
}))

import DdpInputBody from '../../../src/components/Canvas/bodies/DdpInputBody'
import { useDdpStore } from '../../../src/state/peripherals/ddpStore'
import { canAddNodeType, useGraphStore } from '../../../src/state/graphStore'

const node = (id: string) => ({ id, type: 'studio', position: { x: 0, y: 0 }, data: { nodeType: 'DdpInput', label: 'DDP', properties: { udpPort: 4048 } } })
const settle = (ms: number) => act(async () => { await new Promise((r) => setTimeout(r, ms)) })

test('deleting one of two DDP Input nodes leaves the other receiving', async () => {
  expect(canAddNodeType([node('a')] as never, 'DdpInput')).toBe(true)
  useGraphStore.setState({ nodes: [node('a'), node('b')] as never, trusted: true })
  const Both = ({ two }: { two: boolean }) => (<><DdpInputBody key="a" nodeId="a" />{two && <DdpInputBody key="b" nodeId="b" />}</>)
  const view = render(<Both two />)
  await settle(200)
  expect(useDdpStore.getState().listening).toBe(true)

  act(() => { useGraphStore.setState({ nodes: [node('a')] as never }) })
  view.rerender(<Both two={false} />)
  await settle(100)
  const polls = calls.frame
  await settle(300)

  expect({ listening: useDdpStore.getState().listening, stillPolling: calls.frame > polls })
    .toEqual({ listening: true, stillPolling: true })
  view.unmount()
})
~~~~

</details>

### S13-01

**Bare touch electrode on a classic ESP32 never follows downward drift, so it can latch as touched**

- Severity: medium
- Verdict: confirmed
- Location: `src/state/peripherals/touchButton.ts:94-94`

**Trigger.** Classic ESP32 board, Touch Button node using the bundled copper foil pad (thresholdPercent 20), upload. The untouched touchRead value is about 70 and slowly falls with temperature or humidity.

**Expected.** As the function comment says, the resting level follows slow drift while the pad is untouched and within half the threshold.

**Actual.** The baseline never moves downward. The integer step (raw - base) / 16 is 0 whenever the difference is under 16, and the follow gate only allows differences under step/2 (7 for base 70 at 20%). Drift accumulates until it passes the threshold, and Touched then stays true until reset.

**Why.** On the classic ESP32 move = base - raw, step = base*20/100 = 14, and the baseline is updated only when move &lt; 7. Every downward difference that reaches that line is 0..6, and C++ integer division by BASELINE_FOLLOW (16) truncates it to zero. The int32 baseline keeps no fractional remainder, so no number of passes moves it. Once move exceeds 14 the pad reads touched, and the gate blocks any further follow.

**Verifier.** At touchButton.ts:94 the follow gate allows only a move under step/2 (7 for a resting level of 70 at the foil pad's 20%), while the integer step (raw - base) / 16 is zero until the difference reaches 16, so the baseline never follows downward drift and touched latches at 55. This contradicts the function comment's drift contract; it holds for any classic ESP32 resting level up to about 160 at 20%, and a larger level (1000) follows correctly. The existing nativeTouch.test.ts checks only the emitted text, not this behaviour.

<details><summary>Failing test</summary>

~~~~tsx
import { nativeTouchCpp } from '../../../src/state/peripherals/touchButton'

// Run the emitted classic-ESP32 loop lines with C integer division.
function sketch() {
  const lines = nativeTouchCpp('t', 4, 20, 'touched').loop
  const js = lines.join('\n')
    .replace(/\(int32_t\)/g, '')
    .replace(/\b(int32_t|bool) /g, 'let ')
    .replace('(_tchBase_t * 20) / 100', 'Math.trunc((_tchBase_t * 20) / 100)')
    .replace('_tchStep_t / 2', 'Math.trunc(_tchStep_t / 2)')
    .replace('(_tchRaw_t - _tchBase_t) / 16', 'Math.trunc((_tchRaw_t - _tchBase_t) / 16)')
  expect(js.match(/Math\.trunc/g)).toHaveLength(3)
  return new Function('start', `
    let _tchBase_t = start, raw = start
    const touchRead = () => raw
    const DS_TOUCH_MOVE = (rest, r) => rest - r
    return (value) => { raw = value; ${js}; return { touched, base: _tchBase_t } }
  `) as (start: number) => (value: number) => { touched: boolean; base: number }
}

function drift(start: number, end: number) {
  const pass = sketch()(start)
  let last = { touched: false, base: start }
  for (let raw = start; raw >= end; raw--) for (let i = 0; i < 1000; i++) last = pass(raw)
  return last
}

test('control: a large resting level does follow slow drift', () => {
  expect(drift(1000, 700).touched).toBe(false)
})

test('a resting level of 70 follows slow downward drift and does not latch as touched', () => {
  expect(drift(70, 55)).toEqual({ touched: false, base: expect.any(Number) })
})
~~~~

</details>

### R05-02

**Opening a project file that already sits in the Projects folder, but is not yet in the browser list, is refused as a save conflict and later duplicated**

- Severity: medium
- Verdict: confirmed
- Location: `src/state/projectStore.ts:1151-1154`

**Trigger.** With the app and helper running, copy a friend's .fastled-project.json (an id this browser has never held) into Documents/Design Studio for FastLED/Projects. Use File > Open Project File and pick it (the helper dialog opens in that folder). Then edit and reload.

**Expected.** The file opens and later saves write to it.

**Actual.** An error says 'Not saved: &lt;name> on disk is newer than the save this tab started from'. Every later autosave is refused too, and after a reload the edits appear as a second project '&lt;name> (browser copy)' beside the unchanged original.

**Why.** addOpenedProject passes an unknown id to upsertProject, which queues a save with no diskBase and no sent version, so baseUpdatedAt is undefined. The helper finds the same id already in the folder, not newer than the save, and with no numeric base returns conflict (backend/storage.py:1226). onConflict adds the id to forkedOnDisk, so saveBase keeps returning undefined for it. On the next load editedFromStaleBase is true and a copy is made.

**Verifier.** addOpenedProject (src/state/projectStore.ts:1151-1154) upserts an unknown file with no diskBase, so saveBase sends no base, and backend/storage.py:1226-1227 refuses any baseless save over an existing file of that id. The folder is re-read only at startup and when the Projects popup opens, so the file can be unlisted. editedFromStaleBase (projectStore.ts:253-256) then yields the browser copy on reload.

<details><summary>Failing test</summary>

~~~~tsx
// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest'

describe('R05-02', () => {
  it('a project opened from a file in the Projects folder can be saved back', async () => {
    vi.stubEnv('VITEST', '')
    vi.resetModules()
    const T = 1_700_000_000_000
    const file = { id: 'proj-friend', name: 'Friend', createdAt: T, updatedAt: T, workspace: { nodes: [], edges: [] } }
    // The helper's save rule (backend/storage.py save_project): the file exists.
    let diskUpdatedAt = T
    const replies: Array<{ base: unknown; ok: boolean; conflict?: boolean }> = []
    vi.stubGlobal('fetch', vi.fn(async (url: unknown, init?: RequestInit) => {
      const json = (body: unknown) => new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json' } })
      if (init?.method === 'POST' && String(url).endsWith('/api/projects')) {
        const body = JSON.parse(String(init.body))
        const base = body.baseUpdatedAt
        const conflict = !(diskUpdatedAt > body.updatedAt) && (typeof base !== 'number' || diskUpdatedAt > base)
        if (!conflict) diskUpdatedAt = body.updatedAt
        replies.push({ base, ok: !conflict, conflict })
        return json({ ok: !conflict, conflict })
      }
      return json({ ok: true, token: 't', projects: [], unreadable: [] })
    }))
    const { useProjectStore } = await import('../../../src/state/projectStore')
    const { parseProjectFile } = await import('../../../src/utils/projectFileIO')
    const { project } = parseProjectFile(JSON.stringify(file), 'Friend')
    useProjectStore.getState().addOpenedProject(project)
    await vi.waitFor(() => expect(replies.length).toBeGreaterThan(0))
    expect(replies[0]).toMatchObject({ ok: true })
  })
})
~~~~

</details>

### S10-03

**Switching to Hardware from Graph Health leaves the display editor open and hides the parts shelf**

- Severity: medium
- Verdict: confirmed
- Location: `src/state/uiStore.ts:752-755`

**Trigger.** Open a custom screen in the display editor, open the Graph Health drawer, then click a part chip (or an action that opens the hardware shelf or board menu).

**Expected.** The app leaves the display editor, as setWorkspaceMode does, and shows Hardware with its parts shelf and the preview controls.

**Actual.** setHardwarePaneTab, openHardwareShelf (line 675) and openHardwareBoardMenu (line 681) change the workspace but keep designWorkspaceView as 'display'. The Hardware pane shows, but the sidebar with the parts shelf, the preview panel and its show handle are all hidden.

**Why.** These three actions do not spread leavingDisplayEditor. App.tsx derives workspaceSidebarVisible = !displayEditorOpen and previewShown = previewPanelOpen && !displayEditorOpen from the view alone, while the pane choice checks workspaceMode first. GraphHealthDrawer is rendered in every mode except build and stage, and its showPart calls setHardwarePaneTab('hardware'). workspace-ui.md states every way of leaving the editor must dismiss it.

**Verifier.** setHardwarePaneTab, openHardwareShelf and openHardwareBoardMenu (src/state/uiStore.ts:752-755, 675-685) change the workspace without leavingDisplayEditor. App.tsx:171-177 then hides the sidebar and preview while the display view is set, and the Graph Health drawer (App.tsx:1000) is available in the editor to trigger this. A workspace tab click recovers.

**Lead read (sample):** holds. uiStore.ts:675-685 and :752-755 switch workspace without leaving the display editor view.

<details><summary>Failing test</summary>

~~~~tsx
// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from 'vitest'
import { useUiStore } from '../../../src/state/uiStore'

describe('S10-03', () => {
  beforeEach(() => useUiStore.getState().openDisplayWorkspace('screen'))
  const view = () => [useUiStore.getState().workspaceMode, useUiStore.getState().designWorkspaceView.kind]
  it('setHardwarePaneTab leaves the display editor', () => {
    useUiStore.getState().setHardwarePaneTab('hardware')
    expect(view()).toEqual(['hardware', 'graph'])
  })
  it('openHardwareShelf leaves the display editor', () => {
    useUiStore.getState().openHardwareShelf('Amplifier')
    expect(view()).toEqual(['hardware', 'graph'])
  })
  it('openHardwareBoardMenu leaves the display editor', () => {
    useUiStore.getState().openHardwareBoardMenu()
    expect(view()).toEqual(['hardware', 'graph'])
  })
})
~~~~

</details>

### S06-04

**Serial monitor keeps reading the old port after the port or board changes, shown under the new port's name**

- Severity: medium
- Verdict: confirmed
- Location: `src/state/upload/uploadStore.ts:939-944`

**Trigger.** Connect the serial monitor on COM5, then pick COM7 in the port dropdown (or switch to another Board whose port is COM7) without disconnecting.

**Expected.** The monitor disconnects or reconnects to COM7.

**Actual.** The connection stays on COM5 while the Serial toolbar reads 'COM7 ... Monitoring' and the telemetry card says 'Listening on COM7'. The log and telemetry are board A's, presented as board B's.

**Why.** startSerial reads selectedPort once when the connection opens (lines 973 and 984). Neither setSelectedPort nor syncSelectionToActiveBoard (lines 933-938) stops or restarts it, and no other subscriber does. OutputConsole line 201 and DeviceTelemetryCard line 112 label the stream with the current selectedPort.

**Verifier.** setSelectedPort (uploadStore.ts:939-944) and syncSelectionToActiveBoard change the port without calling stopSerial, and no component effect does so on a port change. monitorSerial stays on the port captured at startSerial (line 983). Disconnect and reconnect is the workaround.

<details><summary>Failing test</summary>

~~~~tsx
// @vitest-environment jsdom
import { it, expect, vi } from 'vitest'

const signals: { port: string; signal: AbortSignal }[] = []
vi.mock('../../../src/utils/backendClient', async (original) => ({
  ...(await original<typeof import('../../../src/utils/backendClient')>()),
  monitorSerial: vi.fn((port: string, _baud: number, _chunk: unknown, signal: AbortSignal) => {
    signals.push({ port, signal })
    return new Promise<void>((resolve) => signal.addEventListener('abort', () => resolve()))
  }),
}))
import { useUploadStore } from '../../../src/state/upload/uploadStore'

it('stops or moves the serial monitor when the port changes', () => {
  useUploadStore.setState({ selectedPort: 'COM5', busy: false, serialConnected: false })
  void useUploadStore.getState().startSerial()
  expect(signals.map((s) => s.port)).toEqual(['COM5'])
  useUploadStore.getState().setSelectedPort('COM7')
  expect(signals[0].signal.aborted).toBe(true)
})
~~~~

</details>

### S25-01

**HUB75 and Line In deploy gates block supported ESP32, S2 and S3 boards whose FQBN is not on an exact-string list**

- Severity: medium (reported as high)
- Verdict: confirmed
- Location: `src/utils/validateGraph.ts:293-302`

**Trigger.** Select a board profile with a named FQBN: Arduino Nano ESP32 (esp32:esp32:nano_nora), Adafruit Feather ESP32-S3, LOLIN S2 Mini or Feather ESP32 V2, and use a HUB75 LED output; or choose an S3 board such as Nano ESP32 or Feather ESP32-S3 with a Line In part.

**Expected.** No board error for HUB75 on classic ESP32, S2 and S3 boards, or for Line In on S3 boards.

**Actual.** Upload is blocked and Graph Health shows a board error saying the board is not supported or that an ESP32-S3 is required, although the selected board is one.

**Why.** HUB75_SUPPORTED_FQBNS holds only four generic FQBNs, and the gates at lines 929-933 and 1942-1955 reject every other string. The Line In gates at lines 901 and 1904 use startsWith('esp32:esp32:esp32s3'), which fails for nano_nora and adafruit_feather_esp32s3. Both board profiles and the upload board list offer these FQBNs. targetFamilyFromFqbn in build/buildProfile.ts already maps them to the correct family, and the code comment states that classic, S2 and S3 are supported (the Line In generator in codegen/audio/audioEngineCpp.ts:997 and 1120 repeats the prefix test).

**Verifier.** HUB75 support is an exact-string set of five FQBNs (src/utils/validateGraph.ts:302, used at 931 and 1942), and Line In requires the prefix esp32:esp32:esp32s3 (validateGraph.ts:901). Selectable S3, S2 and classic boards such as nano_nora, adafruit_feather_esp32s3, lolin_s2_mini and adafruit_feather_esp32_v2 (src/state/upload/uploadStore.ts:121-140) are refused with a message naming the chip they already have.

**Lead read:** the Line In half holds (validateGraph.ts:901 requires the literal prefix esp32:esp32:esp32s3, so a named S3 board is refused with a message asking for an S3). The HUB75 half (exact list at :302) may be a deliberate support list; check against beta-support-matrix.md before fixing. Lowered to medium: choosing the generic board profile is a workaround.

<details><summary>Failing test</summary>

~~~~tsx
import { describe, expect, it } from 'vitest'
import { findBoardCompatibilityErrors } from '../../../src/utils/validateGraph'
import { libraryDefaults } from '../../../src/state/nodeLibrary'

const node = (id: string, nodeType: string, properties: Record<string, unknown> = {}) =>
  ({ id, type: 'studioNode', position: { x: 0, y: 0 }, data: { label: nodeType, nodeType, category: 'x', properties: { ...libraryDefaults(nodeType), ...properties }, inputs: [], outputs: [] } }) as any

const hub75 = [node('out', 'MatrixOutput', { form: 'hub75', width: 64, height: 64 })]

describe('S25-01 chip gates accept named boards of a supported chip', () => {
  it.each(['esp32:esp32:nano_nora', 'esp32:esp32:adafruit_feather_esp32s3', 'esp32:esp32:lolin_s2_mini', 'esp32:esp32:adafruit_feather_esp32_v2'])('HUB75 on %s', (fqbn) => {
    expect(findBoardCompatibilityErrors(hub75, 'esp32:esp32:esp32c3').join()).toMatch(/HUB75 output requires/)
    expect(findBoardCompatibilityErrors(hub75, fqbn).join()).not.toMatch(/HUB75 output requires/)
  })
  it.each(['esp32:esp32:nano_nora', 'esp32:esp32:adafruit_feather_esp32s3'])('Line In on %s', (fqbn) => {
    expect(findBoardCompatibilityErrors([node('li', 'LineInput')], fqbn).join()).not.toMatch(/ESP32-S3 board/)
  })
})
~~~~

</details>

### R07-02

**An audio Source switch the board cannot run blocks Upload, but Checks has no card for it**

- Severity: medium
- Verdict: confirmed
- Location: `src/utils/validateGraph.ts:1061-1061`

**Trigger.** Board ESP32-C3. Put a Microphone part and a Line In part on the bench, add an Audio node, wire a Button into its Source input, and feed an otherwise valid graph to an LED output. The same happens on an ESP32-S3 with three sources (microphone, line input and a Music Player decoder).

**Expected.** Checks shows a red card with the I2S port message, as for every other deploy gate error.

**Actual.** Upload is held by the deploy gate and points the user to Checks, but Checks shows no error for it. The sentence appears only in the Audio node's body and, where the Upload tab lists blockers, there.

**Why.** findDeployBlockingErrors spreads findAudioSourceSwitchIssues(...).errors at line 1061. audioSwitchProblems returns severity 'error' when the source count exceeds the chip's I2S port count. buildGraphDiagnostics (from line 1267) never calls findAudioSourceSwitchIssues or audioSwitchProblems; a search of src/utils finds only the definition, the deploy gate and validateGraph's warnings.

**Verifier.** The I2S port error reaches the deploy gate (src/utils/validateGraph.ts:1061), and validateGraph takes only the switch warnings (line 2491); buildGraphDiagnostics never calls findAudioSourceSwitchIssues. In the S3 three-source test the gate blocks while Checks has no error cards at all. On the report's C3 variant a separate Line In board card also appears, but none mentions the I2S port; the Audio node body shows the sentence.

<details><summary>Failing test</summary>

~~~~tsx
import { describe, expect, it } from 'vitest'
import { buildGraphDiagnostics, findDeployBlockingErrors } from '../../../src/utils/validateGraph'
import { NODE_LIBRARY, libraryDefaults } from '../../../src/state/nodeLibrary'
import { FIRST_BUTTON_HANDLE, singleButtonRow } from '../../../src/state/player/buttonBank'

function node(id: string, nodeType: string, properties: Record<string, unknown> = {}) {
  const def = NODE_LIBRARY.find((d) => d.type === nodeType) ?? { label: nodeType, category: 'output', inputs: [], outputs: [] }
  return { id, type: 'studioNode', position: { x: 0, y: 0 }, data: {
    label: def.label, nodeType, category: def.category,
    properties: { ...libraryDefaults(nodeType), ...properties }, inputs: def.inputs, outputs: def.outputs,
  } } as any
}
const edge = (s: string, sh: string, t: string, th: string) =>
  ({ id: `${s}-${sh}-${t}-${th}`, source: s, sourceHandle: sh, target: t, targetHandle: th }) as any

describe('R07-02 audio switch gate error has a Checks card', () => {
  it('shows the I2S port error as an error diagnostic', () => {
    const button = node('btn', 'ButtonBank', { buttons: singleButtonRow(3) })
    const nodes = [
      node('board', 'Board', { profileId: 'espressif-esp32-s3-devkitc-1' }),
      node('mic', 'MicInput'), node('li', 'LineInput', { i2sMclk: 4, i2sBclk: 5, i2sLrclk: 6, i2sDout: 7 }), node('audio', 'Audio'), button,
      node('pm', 'PatternMaster'), node('sd', 'SDCard'), node('amp', 'Amplifier', { i2sBclk: 15, i2sLrc: 16, i2sDout: 17 }),
      node('out', 'MatrixOutput', { width: 8, height: 8, dataPin: 2 }),
    ]
    const edges = [
      edge('btn', FIRST_BUTTON_HANDLE, 'audio', 'select'),
      edge('pm', 'frame', 'out', 'frame'),
    ]
    const gate = findDeployBlockingErrors(nodes, edges, 'esp32:esp32:esp32s3').filter((m) => m.includes('has 2 I2S ports'))
    expect(gate).toHaveLength(1)
    const cards = buildGraphDiagnostics(nodes, edges, { selectedFqbn: 'esp32:esp32:esp32s3' })
    console.log(cards.filter((c) => c.severity === 'error').map((c) => `${c.title} | ${c.message}`))
    expect(cards.some((c) => c.severity === 'error' && `${c.title} ${c.message}`.includes('has 2 I2S ports'))).toBe(true)
  })
})
~~~~

</details>

### R07-01

**Checks reports a blocking 'LED output is missing' error for valid graphs whose only output is a Frame Stream or a Power Switch RGB strip**

- Severity: medium
- Verdict: confirmed
- Location: `src/utils/validateGraph.ts:1295-1326`

**Trigger.** Single board, no LED output. Either wire a pattern's Frame into a Frame Stream node, or set a Power Switch to an RGB strip part and wire a Button or colour into its On, Color or Brightness input. Then open Checks or the Upload tab.

**Expected.** No missing-output error. resolveBuildMode marks these graphs buildable (streamOutput or analogOutput) and validateGraph accepts them.

**Actual.** Checks shows a red 'LED output is missing' error that says it blocks upload and suggests adding an LED output. The Upload tab's Graph readiness row also counts it as a thing to fix, although the deploy gate does not block the graph.

**Why.** buildGraphDiagnostics computes hasStandaloneOutput from standaloneVuOutput and standaloneDisplayOutput only (lines 1296-1297). validateGraph at lines 2428-2432 also counts analogOutput and streamOutput. With no MatrixOutput, !terminal && !hasStandaloneOutput is true, so the error card at lines 1319-1326 is pushed. MatrixOutputDeployPopup.tsx (around line 543) derives its Graph row error count from these diagnostics.

**Verifier.** buildGraphDiagnostics counts only the standalone VU and display capabilities as an output (src/utils/validateGraph.ts, hasStandaloneOutput, just above the missing-terminal card near line 1315), while validateGraph also accepts analogOutput and streamOutput (lines 2428-2433). A stream-only graph gets the red missing-MatrixOutput card although the deploy gate returns no errors. The test runs the Frame Stream case; the RGB strip case goes through the same condition.

<details><summary>Failing test</summary>

~~~~tsx
import { describe, expect, it } from 'vitest'
import { buildGraphDiagnostics, validateGraph, findDeployBlockingErrors } from '../../../src/utils/validateGraph'
import { NODE_LIBRARY, libraryDefaults } from '../../../src/state/nodeLibrary'

function node(id: string, nodeType: string, properties: Record<string, unknown> = {}) {
  const def = NODE_LIBRARY.find((d) => d.type === nodeType)!
  return { id, type: 'studioNode', position: { x: 0, y: 0 }, data: {
    label: def.label, nodeType, category: def.category,
    properties: { ...libraryDefaults(nodeType), ...properties }, inputs: def.inputs, outputs: def.outputs,
  } } as any
}
const edge = (s: string, sh: string, t: string, th: string) =>
  ({ id: `${s}-${sh}-${t}-${th}`, source: s, sourceHandle: sh, target: t, targetHandle: th }) as any

describe('R07-01 stream-only graph has no missing-output card', () => {
  it('agrees with validateGraph', () => {
    const nodes = [node('board', 'Board', { profileId: 'espressif-esp32-s3-devkitc-1' }), node('solid', 'SolidColor'), node('stream', 'StreamOutput')]
    const edges = [edge('solid', 'frame', 'stream', 'frame')]
    expect(validateGraph(nodes, edges, 'esp32:esp32:esp32s3').errors).not.toContain('LED output is missing')
    console.log(findDeployBlockingErrors(nodes, edges, 'esp32:esp32:esp32s3'))
    const ids = buildGraphDiagnostics(nodes, edges, { selectedFqbn: 'esp32:esp32:esp32s3' }).filter((c) => c.severity === 'error').map((c) => c.id)
    expect(ids).not.toContain('missing-MatrixOutput')
  })
})
~~~~

</details>

### S26-06

**A failed library download on fbuild is reported as 'The sketch didn't compile'**

- Severity: low
- Verdict: confirmed
- Location: `backend/firmware.py:981-998`

**Trigger.** fbuild engine, offline or with a dropped connection, first build of a sketch that needs ESP32-audioI2S, LVGL, IRremote, ZeroI2S or a VL53 library (for example a Custom Display design).

**Expected.** Phase 'download': a download did not finish and the sketch was never compiled, as the arduino-cli path and the HUB75 branch report.

**Actual.** The vendoring result is ignored, the build runs without the library, fails on the missing header, and ends with 'BUILD FAILED ... The sketch didn't compile'. The capacity meter says 'Compile failed'.

**Why.** Only the HUB75 branch checks the return code of its _ensure_fbuild_* call and returns 'download'. The other calls discard it and fall through to _fbuild_build. _upload_result_lines then picks the 'compile' message, which sends the user to look for a fault in the design.

**Verifier.** firmware.py:981-998 ignores the vendoring result for every library except HUB75, so the build runs without the library and returns phase 'compile', and the closing line says the sketch didn't compile. The status bar can still say 'Download failed' when the urlopen error text matches DOWNLOAD_FAILURE (uploadStore.ts:274), but the log's closing line and the capacity check stay wrong.

<details><summary>Failing test</summary>

~~~~python
import sys
from pathlib import Path

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parents[3] / "backend"))

import firmware  # noqa: E402
import toolchain  # noqa: E402


def _stub_fbuild(monkeypatch):
    monkeypatch.setattr(toolchain, "_FBUILD_BIN", "fbuild")
    monkeypatch.setattr(toolchain, "_ARDUINO_CLI", None)
    monkeypatch.setattr(toolchain, "_active_engine", lambda: "fbuild")
    monkeypatch.setattr(toolchain, "_build_space_shortfall", lambda: None)
    monkeypatch.setattr(toolchain, "_write_fbuild_main", lambda *a, **k: None)
    monkeypatch.setattr(toolchain, "_stop_fbuild_daemon", lambda: None)

    def project():
        yield from ()

    monkeypatch.setattr(toolchain, "_ensure_fbuild_project", project)


def test_failed_library_download_is_reported_as_download(monkeypatch):
    _stub_fbuild(monkeypatch)

    def fetch(label, *a, **k):
        yield f"[error] could not download {label}: offline\n"
        return 1

    monkeypatch.setattr(toolchain, "_fetch_pinned_library", fetch)
    monkeypatch.setattr(toolchain, "_fbuild_lvgl_lib_ready", False)
    monkeypatch.setattr(toolchain, "_lvgl_checkout_matches_pin", lambda _p: False)
    monkeypatch.setattr(toolchain, "_FBUILD_LVGL_LIB_DIR", Path(__file__).parent / "S26-06-no-such-lib" / "lvgl")
    monkeypatch.setattr(Path, "mkdir", lambda *a, **k: None)

    def run_phase(label, args, sink=None, cwd=None, tool_env=None):
        line = "main.ino:1:10: fatal error: lvgl.h: No such file or directory\n"
        sink.append(line)
        yield line
        return 1

    monkeypatch.setattr(toolchain, "_run_phase", run_phase)
    lines, (rc, phase) = firmware._drain_compile(firmware._compile_upload_fbuild(
        "Sketch", "#include <lvgl.h>\n", "esp32:esp32:esp32s3", ""))
    assert phase == "download", "".join(lines) + "".join(firmware._upload_result_lines(rc, phase, "COM1"))
~~~~

</details>

### S26-07

**Capacity check says 'Compile failed' when fbuild could not install the board's tools and never compiled the sketch**

- Severity: low
- Verdict: confirmed
- Location: `backend/firmware.py:2087-2092`

**Trigger.** fbuild engine, a board whose toolchain fbuild cannot install (the documented Pico, Teensy or STM32 package error with Windows long paths off). Run the capacity check.

**Expected.** A not-measured message saying the build engine could not set up the board.

**Actual.** The JSON error is 'Compile failed — see helper log', although the log says the sketch was never compiled.

**Why.** _compile_upload_fbuild returns phase 'engine' for a package failure (line 1023). compile_check maps only 'busy', 'space' and 'download' to their own messages, so 'engine' falls to the default compile-failure text. The upload path handles 'engine' separately (line 1162).

**Verifier.** _compile_upload_fbuild returns phase 'engine' for a package failure (firmware.py:1017-1023), but compile_check's error chain (firmware.py:2081-2092) has no 'engine' branch and falls through to 'Compile failed'. OutputConsole.tsx:43 shows that error text to the user.

<details><summary>Failing test</summary>

~~~~python
import json
import sys
from pathlib import Path

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parents[3] / "backend"))

import firmware  # noqa: E402
import toolchain  # noqa: E402


def _stub_fbuild(monkeypatch):
    monkeypatch.setattr(toolchain, "_FBUILD_BIN", "fbuild")
    monkeypatch.setattr(toolchain, "_ARDUINO_CLI", None)
    monkeypatch.setattr(toolchain, "_active_engine", lambda: "fbuild")
    monkeypatch.setattr(toolchain, "_build_space_shortfall", lambda: None)
    monkeypatch.setattr(toolchain, "_write_fbuild_main", lambda *a, **k: None)
    monkeypatch.setattr(toolchain, "_stop_fbuild_daemon", lambda: None)

    def project():
        yield from ()

    monkeypatch.setattr(toolchain, "_ensure_fbuild_project", project)


def test_package_failure_is_not_called_a_compile_failure(monkeypatch):
    _stub_fbuild(monkeypatch)

    def run_phase(label, args, sink=None, cwd=None, tool_env=None):
        line = "build error: package error: could not install toolchain\n"
        sink.append(line)
        yield line
        return 1

    monkeypatch.setattr(toolchain, "_run_phase", run_phase)
    data = json.loads(firmware.compile_check(
        {"ino": "void setup(){}", "fqbn": "arduino:avr:uno"}).body)
    assert not data["error"].startswith("Compile failed"), data
~~~~

</details>

### R06-05

**Switching the board tab stops the microphone preview when that board has no mic support**

- Severity: low
- Verdict: confirmed
- Location: `src/App.tsx:149-166`

**Trigger.** Board 1 is an ESP32-S3 with a microphone on the bench and the mic preview running. Board 2 is an Arduino Uno. Select Board 2 in the Hardware board strip.

**Expected.** The preview keeps listening: the graph, its microphone and the board carrying it are unchanged.

**Actual.** audioInputSupported is judged on the active board's profile while the microphone node is taken from the root graph, so it turns false and the effect calls stopAudio. The toolbar, which judges support on the primary board, stays enabled but shows Mic Off.

**Why.** Viewing another board is a UI selection only, yet it controls capture for a microphone that belongs elsewhere. MenuBar.tsx line 196 uses the primary board for the same support question, so the two areas disagree. The user can restart the mic by hand.

**Verifier.** App.tsx:146-166 takes the microphone node from rootGraphNodes but judges support on the active board's partition, and the effect at App.tsx:595-603 then calls stopAudio. MenuBar.tsx:192-193 judges support from the root Board instead, so no toolbar guard or documented contract explains it. Switching back restarts capture.

<details><summary>Failing test</summary>

~~~~tsx
// @vitest-environment jsdom
import { act, render } from '@testing-library/react'
import App from '../../../src/App'
import { useGraphStore } from '../../../src/state/graphStore'
import { useUiStore } from '../../../src/state/uiStore'
import { useAudioStore } from '../../../src/state/audio/audioStore'
import { useProjectStore } from '../../../src/state/projectStore'

const blank = vi.hoisted(() => () => ({ default: () => null }))
vi.mock('../../../src/components/MenuBar/MenuBar', blank)
vi.mock('../../../src/components/Sidebar/Sidebar', blank)
vi.mock('../../../src/components/Canvas/NodeGraphCanvas', blank)
vi.mock('../../../src/components/Preview/LEDPreview', blank)
vi.mock('../../../src/components/StatusBar/StatusBar', blank)
vi.mock('../../../src/components/TrustBanner/TrustBanner', blank)
vi.mock('../../../src/components/GraphHealth/GraphHealthDrawer', blank)
vi.mock('../../../src/components/PerformanceDeck/PerformanceDeckMidiBridge', blank)
vi.mock('../../../src/components/Layout/WorkspaceTabs', blank)
vi.mock('../../../src/components/DisplayEditor/LiveTouchScreen', blank)
vi.mock('../../../src/components/FirstProject/FirstProjectGuide', blank)
vi.mock('../../../src/components/Layout/PanelResizeHandle', () => ({ PanelResizeHandle: () => null }))

const n = (id: string, nodeType: string, properties = {}) => ({ id, type: 'studioNode', position: { x: 0, y: 0 },
  data: { label: nodeType, nodeType, category: 'output', properties, inputs: [], outputs: [] } })

it('switching the board tab keeps the microphone preview running', async () => {
  localStorage.clear()
  const startAudio = vi.fn(async () => {})
  const stopAudio = vi.fn()
  useAudioStore.setState({ startAudio, stopAudio })
  useProjectStore.setState({ projects: [], currentProjectId: '', recentProjectIds: [] })
  useUiStore.setState({ lastStartChoice: 'blank', templatesOpen: false, activeBoardId: 'board-root' })
  render(<App />)
  await act(async () => { await new Promise((r) => setTimeout(r, 50)) })
  await act(async () => {
    useGraphStore.setState({ activeGraphId: 'root', graphData: {}, edges: [], nodes: [
      n('board-root', 'Board', { profileId: 'espressif-esp32-s3-devkitc-1' }),
      n('board-2', 'Board', { profileId: 'arduino-uno-r3' }),
      n('mic', 'MicInput'),
    ] as never })
  })
  expect(startAudio).toHaveBeenCalled()
  stopAudio.mockClear()
  await act(async () => { useUiStore.getState().setActiveBoardId('board-2') })
  expect(stopAudio).not.toHaveBeenCalled()
})
~~~~

</details>

### S27-02

**Kick Drum Wavefield: drum hit strength never changes the splash size because every mapped impulse (1.4 to 4.2) is clamped to 1**

- Severity: low
- Verdict: confirmed
- Location: `src/assets/bundled-patterns/Kick Drum Wavefield.json:258-259`

**Trigger.** Load the bundled pattern 'Kick Drum Wavefield' and play drum hits of different strengths. Math max(kick, snare) goes to MapRange imp (in 0-1, out 1.4-4.2), which is wired to WaveSim.impulse (saved value 2 at line 311).

**Expected.** A harder hit injects a stronger ripple than a soft one, which is what the hit -> imp -> wave.impulse chain is wired to do.

**Actual.** Every hit injects impulse 1 in preview and firmware; the imp node and its wire have no effect.

**Why.** WaveSim clamps impulse to 0.1-1 in the evaluator (src/nodes/field/evaluate.ts:742) and in the sketch (src/nodes/field/codegen.ts:277), and the property range is also 0.1-1. MapRange maps any non-negative hit to at least 1.4, so the clamped value is always 1. The clamp was added by commit 9cd3c764b and this graph's output range was not converted.

**Verifier.** The preview clamps impulse with Math.max(0.1, Math.min(1, ...)) (src/nodes/field/evaluate.ts:743) and firmware emits the same clamp (src/nodes/field/codegen.ts:276). The shipped imp MapRange outputs 1.4 to 4.2, so every hit becomes 1. The test shows identical frames for hits 0.3 and 1.0, while a control wiring the hit straight to impulse shows that different impulses do change the frame.

**Lead read (sample):** holds. field/evaluate.ts:742 clamps impulse to 1; the bundled graph feeds it 1.4 to 4.2.

<details><summary>Failing test</summary>

~~~~tsx
import { evaluateGraph } from '../../../src/state/graphEvaluator'
import { BUNDLED_PATTERNS } from '../../../src/state/patterns/bundledPatterns'

// The shipped hit -> imp (MapRange) -> wave.impulse chain, driven by a hit of a given strength.
function splash(strength: number, direct = false): number[] {
  const sub = BUNDLED_PATTERNS.find((p) => p.name === 'Kick Drum Wavefield')!.subgraph
  const node = (id: string) => sub.nodes.find((n) => n.id === id)!
  const hit = { id: 'hit', type: 'studioNode', position: { x: 0, y: 0 },
    data: { label: 'Math', nodeType: 'Math', category: 'math', properties: { mathOp: 'max', a: strength, b: 0 }, inputs: [], outputs: [] } }
  const wave = { ...node('wave'), id: `wave-${strength}-${direct}` }
  const edges = [
    { id: 'a', source: 'hit', sourceHandle: 'result', target: 'imp', targetHandle: 'value' },
    { id: 'b', source: direct ? 'hit' : 'imp', sourceHandle: 'result', target: wave.id, targetHandle: 'impulse' },
    { id: 'c', source: wave.id, sourceHandle: 'field', target: 'f2f', targetHandle: 'field' },
    { id: 'd', source: 'f2f', sourceHandle: 'frame', target: 'out', targetHandle: 'frame' },
  ]
  const out = { id: 'out', type: 'studioNode', position: { x: 0, y: 0 },
    data: { label: 'Out', nodeType: 'MatrixOutput', category: 'output', properties: {}, inputs: [], outputs: [] } }
  const frame = evaluateGraph([hit, node('imp'), wave, node('f2f'), out] as never, edges as never, 0, 16, 16)!
  return frame.flat().map((c) => c.r + c.g + c.b)
}

it('control: WaveSim shows a different impulse as a different splash', () => {
  expect(splash(1, true)).not.toEqual(splash(0.3, true))
})

it('a harder drum hit makes a different splash than a soft one', () => {
  const soft = splash(0.3)
  expect(soft.some((v) => v > 0)).toBe(true)
  expect(splash(1)).not.toEqual(soft)
})
~~~~

</details>

### S27-01

**Spectral Field Vortex: the second warp noise field is frozen because its speed -0.45 is clamped to 0**

- Severity: low
- Verdict: confirmed
- Location: `src/assets/bundled-patterns/Spectral Field Vortex.json:233-233`

**Trigger.** Load the bundled pattern 'Spectral Field Vortex' and run it in the preview or on a board. Node noise-y is a FieldNoise with speed -0.45, no noiseType (so fbm) and nothing wired to speed; it feeds warp.dy.

**Expected.** noise-y drifts at its saved rate, as noise-x does with speed 0.6, so both displacement axes of the warp move.

**Actual.** The rate is 0 in preview and firmware, so noise-y never changes and the vertical displacement field is static.

**Why.** FieldNoise speed is a 0-1 slider (PROPERTY_META_OVERRIDES.FieldNoise, speed: N01). The evaluator passes it through denormRate (src/nodes/field/evaluate.ts:654), which applies clamp01, so -0.45 becomes 0; rateCpp (src/nodes/shared/speedRange.ts) folds a negative literal to 0.0 for the sketch. evalFbmField animates only through speedPhase(key, t, speed), which stays constant at rate 0.

**Verifier.** The preview passes the speed through denormRate, which clamps to 0..1 (src/nodes/field/evaluate.ts:654, src/nodes/shared/speedRange.ts denormRate), and rateCpp emits 0.0 for a negative literal in firmware. The loaded bundled noise-y gives the same field at tick 0 and tick 600, while noise-x changes. The FieldNoise speed slider is 0..1, so -0.45 cannot be a meaningful setting.

<details><summary>Failing test</summary>

~~~~tsx
import { evaluateGraph } from '../../../src/state/graphEvaluator'
import { BUNDLED_PATTERNS } from '../../../src/state/patterns/bundledPatterns'

function field(id: string, tick: number): number[] {
  const sub = BUNDLED_PATTERNS.find((p) => p.name === 'Spectral Field Vortex')!.subgraph
  const noise = { ...sub.nodes.find((n) => n.id === id)!, id: `${id}-probe` }
  const node = (nid: string, nodeType: string, properties = {}) => ({ id: nid, type: 'studioNode', position: { x: 0, y: 0 },
    data: { label: nid, nodeType, category: 'x', properties, inputs: [], outputs: [] } })
  const edges = [
    { id: 'a', source: noise.id, sourceHandle: 'field', target: 'f2f', targetHandle: 'field' },
    { id: 'b', source: 'f2f', sourceHandle: 'frame', target: 'out', targetHandle: 'frame' },
  ]
  const frame = evaluateGraph([noise, node('f2f', 'FieldToFrame', { palette: 'volcano' }), node('out', 'MatrixOutput')] as never,
    edges as never, tick, 16, 16)!
  return frame.flat().map((c) => c.r * 65536 + c.g * 256 + c.b)
}

it('noise-x drifts (control)', () => {
  const a = field('noise-x', 0)
  expect(field('noise-x', 600)).not.toEqual(a)
})

it('noise-y drifts too', () => {
  const a = field('noise-y', 0)
  expect(field('noise-y', 600)).not.toEqual(a)
})
~~~~

</details>

### S27-03

**Ultraviolet Kaleido Pulse ships Beat Kaleidoscope speed 1.4 on a 0-1 slider, so the control cannot show or restore the shipped value**

- Severity: low
- Verdict: confirmed
- Location: `src/assets/bundled-patterns/Ultraviolet Kaleido Pulse.json:342-342`

**Trigger.** Add the bundled pattern 'Ultraviolet Kaleido Pulse', open its group and look at or adjust the Beat Kaleidoscope Speed slider.

**Expected.** The saved speed lies inside the slider's 0-1 range, so the control shows it and can return to it after an edit.

**Actual.** The stored value 1.4 (internal rate 2.8) is beyond the slider maximum of 1. The thumb sits at the end, and after any slider edit the highest reachable value is 1 (rate 2), so the shipped motion cannot be restored from the control.

**Why.** PROPERTY_META_OVERRIDES.BeatKaleidoscope declares speed as N01 (src/state/propertyMetaTables.ts:828-829). Neither the evaluator nor the emitter clamps it (audioSpeedRate only doubles), so the graph runs at a rate no user can set on this node. Commit 825d5beba raised the saved value from 0.5 to 1.4.

**Verifier.** BeatKaleidoscope.speed uses the 0..1 slider (src/state/propertyMetaTables.ts:828-829), the shipped value is 1.4, and audioSpeedRate does not clamp (src/nodes/audioReactive/audioSpeed.ts), so it runs at rate 2.8, above the slider's top of 2. One correction to the report: the numeric readout does show 1.4 (src/components/Canvas/StudioNode.tsx SliderProperty, renderValue). The thumb is pegged, and after an edit neither dragging nor typed entry (src/components/EditableRange/EditableRange.tsx commit/validRangeValue) can restore 1.4, short of undo or re-adding the pattern.

<details><summary>Failing test</summary>

~~~~tsx
import { BUNDLED_PATTERNS } from '../../../src/state/patterns/bundledPatterns'
import { propertyMeta } from '../../../src/state/nodeLibrary'

it('the shipped Beat Kaleidoscope speed lies on its slider', () => {
  const sub = BUNDLED_PATTERNS.find((p) => p.name === 'Ultraviolet Kaleido Pulse')!.subgraph
  const bk = sub.nodes.find((n) => n.data.nodeType === 'BeatKaleidoscope')!
  const meta = propertyMeta('BeatKaleidoscope', 'speed')
  if (meta?.control !== 'slider') throw new Error('not a slider')
  expect(Number(bk.data.properties.speed)).toBeGreaterThanOrEqual(meta.min)
  expect(Number(bk.data.properties.speed)).toBeLessThanOrEqual(meta.max)
})
~~~~

</details>

### S28-02

**Microphone analysis times worklet hops by when they are handled, so queued hops get about 1 ms each and barely move the levels**

- Severity: low
- Verdict: confirmed
- Location: `src/audio/audioEngine.ts:172-176`

**Trigger.** Microphone preview while the main thread is busy for several hop periods (for example 40 ms frames from a heavy graph or UI work), so three or four worklet messages are handled back to back.

**Expected.** Each 512-sample hop is analysed with its own audio-clock time (about 11.6 ms apart), as DecoderAudioEngine does with the timeMs that openHopTap passes, and as the device does.

**Actual.** The callback drops timeMs and passes performance.now(). The first hop of a burst gets the whole stall as dt, and the rest are clamped to 0.001 s. The newest hops then have about 2% weight in the band and equalizer smoothers and almost none in Vibe, so published bass, mids, treble, spectrum and Vibe reflect the stale first hop of each burst.

**Why.** openHopTap supplies each hop's end time on the wall clock through HopClock (hopTap.ts line 60). The mic callback takes only the planar argument and stamps performance.now() at handling time. FastLedAudioAnalyzer.process derives dtSec from consecutive nowMs values with a 0.001 s floor, and every time-based smoother uses that dtSec. The decoder path passes timeMs, so the two live paths disagree on the same audio.

**Verifier.** The mic hop callback takes only `planar` and passes performance.now() (src/audio/audioEngine.ts:172-175), dropping the hop time that hopTap.ts supplies and decoderAudioEngine.ts:188-193 uses. FastLedAudioAnalyzer.process derives dt from that stamp with a 0.001 s floor (src/audio/fastledReactive.ts:648). Queued hops are therefore timed about 0.1 ms apart instead of 11.6 ms, and no later step repairs it.

<details><summary>Failing test</summary>

~~~~tsx
import { describe, expect, it, vi } from 'vitest'

let onHop: (planar: Float32Array, timeMs: number) => void = () => {}
vi.mock('../../../src/audio/hopTap', () => ({
  openHopTap: async (_ctx: unknown, cb: typeof onHop) => {
    onHop = cb
    return { input: {}, close() {} }
  },
}))

import { AudioEngine } from '../../../src/audio/audioEngine'

describe('S28-02 mic hop timing', () => {
  it('analyses queued hops at their own hop times', async () => {
    const engine = new AudioEngine() as any
    const seen: number[] = []
    engine.ctx = { sampleRate: 44100 }
    engine.micSource = { connect() {} }
    engine.analyzer = {
      process: (_s: unknown, _r: number, now: number) => {
        seen.push(now)
        return { beat: false, beatConfidence: 0 }
      },
    }
    await engine.attachHopTap(engine.lifecycleVersion)
    // Four hops queued during a 46 ms stall, handled back to back in one task.
    let wall = 1046.4
    vi.spyOn(performance, 'now').mockImplementation(() => (wall += 0.1))
    for (let i = 1; i <= 4; i++) onHop(new Float32Array(1536), 1000 + i * 11.61)
    const gaps = seen.slice(1).map((t, i) => t - seen[i])
    for (const gap of gaps) expect(gap).toBeCloseTo(11.61, 1)
  })
})
~~~~

</details>

### S18-08

**Empty Text widget with a caption shows LVGL's default word 'Text' on the board**

- Severity: low
- Verdict: confirmed
- Location: `src/codegen/displays/customDisplayLvglCpp.ts:596-598`

**Trigger.** A custom screen Text widget with Show label on, the fallback text left empty (the default) and nothing wired, or a wired string that is still empty.

**Expected.** The body is blank, as in the preview.

**Actual.** The label shows 'Text', LVGL's default label content.

**Why.** fallbackText is '' because the label is drawn as a caption. _cdSetText compares it with the zeroed runtime.text, finds them equal and never calls lv_label_set_text on the freshly created label.

**Verifier.** With showLabel on and empty text the fallback is '' (displayRegistry.ts:1304-1308), and the only write is _cdSetText(rt, "") (customDisplayLvglCpp.ts:598). _cdSetText (line 1177) returns early because the zeroed buffer already equals "", so the new lv_label keeps LVGL's default content; that default being 'Text' is LVGL library behaviour, not checked on a board.

<details><summary>Failing test</summary>

~~~~tsx
import { describe, expect, it } from 'vitest'
import { createDisplayDocument, addDisplayWidget } from '../../../src/state/displays/displayEditor'
import type { DisplayDocument, DisplayWidgetType } from '../../../src/state/displays/displayDocument'
import { customDisplayLvglSetupCpp, CUSTOM_DISPLAY_LVGL_HELPERS } from '../../../src/codegen/displays/customDisplayLvglCpp'

function widgetDoc(type: DisplayWidgetType, properties: Record<string, unknown>): DisplayDocument {
  const doc = addDisplayWidget(createDisplayDocument('screen', 240, 320), type)
  return { ...doc, widgets: doc.widgets.map((w) => ({ ...w, properties: { ...w.properties, ...properties } as never })) }
}

describe('S18-08', () => {
  it('a captioned Text widget with empty text does not keep LVGL default content', () => {
    const doc = widgetDoc('Text', { showLabel: true, text: '' })
    const setup = customDisplayLvglSetupCpp({ id: 'screen', document: doc, bindings: {} }).join('\n')
    expect(setup).toContain('_cd_screen[0].object = lv_label_create')
    expect(setup).toContain('_cdSetText(_cd_screen[0], "");')
    expect(CUSTOM_DISPLAY_LVGL_HELPERS).toContain('if (strncmp(runtime.text, value, CD_TEXT_BYTES) == 0) return false;')
    expect(setup).toMatch(/lv_label_set_text(_static)?\(_cd_screen\[0\]\.object, ""\)/)
  })
})
~~~~

</details>

### S18-09

**Toggle with an empty Off label never shows its On label**

- Severity: low
- Verdict: confirmed
- Location: `src/codegen/displays/customDisplayLvglCpp.ts:651-659`

**Trigger.** A custom screen Toggle with offLabel cleared to '' and onLabel 'ON', then switched on.

**Expected.** 'ON' appears while the toggle is on, as in DisplayWidgetPreview.

**Actual.** No label object is created, so the toggle never shows any text on the board.

**Why.** controlContentsLines is given labels.off and creates a label only if it is non-empty. The on/off text setup is gated on that label existing.

**Verifier.** controlContentsLines creates a label only when the passed label is non-empty (customDisplayLvglCpp.ts:1119), and a Toggle passes labels.off (line 652). With offLabel '' no label exists, the _cdToggleLabel setup is skipped (line 653) and the On word is never emitted, while DisplayWidgetPreview shows labels.on when active.

**Lead read (sample):** holds. customDisplayLvglCpp.ts:651-653 creates the label from labels.off only.

<details><summary>Failing test</summary>

~~~~tsx
import { describe, expect, it } from 'vitest'
import { createDisplayDocument, addDisplayWidget } from '../../../src/state/displays/displayEditor'
import type { DisplayDocument, DisplayWidgetType } from '../../../src/state/displays/displayDocument'
import { customDisplayLvglSetupCpp } from '../../../src/codegen/displays/customDisplayLvglCpp'

function widgetDoc(type: DisplayWidgetType, properties: Record<string, unknown>): DisplayDocument {
  const doc = addDisplayWidget(createDisplayDocument('screen', 240, 320), type)
  return { ...doc, widgets: doc.widgets.map((w) => ({ ...w, properties: { ...w.properties, ...properties } as never })) }
}

describe('S18-09', () => {
  it('a Toggle with an empty Off label can still show its On label', () => {
    const doc = widgetDoc('Toggle', { offLabel: '', onLabel: 'ON' })
    const setup = customDisplayLvglSetupCpp({ id: 'screen', document: doc, bindings: {} }).join('\n')
    expect(setup).toContain('"ON"')
    expect(setup).toContain('_cdToggleLabel(_cd_screen[0]);')
  })
})
~~~~

</details>

### S17-02

**DS18B20 data line held low reads as a connected probe at 0 C**

- Severity: low
- Verdict: confirmed
- Location: `src/codegen/peripherals/temperatureSensorCpp.ts:50-58`

**Trigger.** The DS18B20 data wire is shorted to ground (pinched cable, or DQ wired to GND) on a graph that uses Temperature Sensor's temperature and connected outputs.

**Expected.** connected is false, because no probe answered.

**Actual.** connected is true and temperature is 0.0 C. A graph that reacts to cold, or that uses connected as a fail-safe, treats the fault as a real reading.

**Why.** _ds18Reset reports presence whenever the pin reads LOW, which a shorted line always does. All nine scratchpad bytes then read 0x00, and the CRC-8 of eight zero bytes is 0, which equals d[8]. Only the all-0xFF case is rejected, so the all-zero frame passes.

**Verifier.** With the line stuck low, _ds18Reset reports presence (temperatureSensorCpp.ts:18), all nine bytes read 0, and the CRC of zeros equals d[8], so only the all-ones case is rejected at temperatureSensorCpp.ts:56. The loop then sets connected true with 0 C, and nothing later repairs it. The test runs the emitted helpers rewritten to JavaScript, with a passing released-line control.

<details><summary>Failing test</summary>

~~~~tsx
import { describe, expect, it } from 'vitest'
import { TEMPERATURE_SENSOR_HELPER_CPP } from '../../../src/codegen/peripherals/temperatureSensorCpp'

// Runs the emitted 1-Wire helpers by rewriting their C++ syntax to JavaScript
// (no compile), with the data pin's level supplied by the test.
function load(level: () => number) {
  const js = TEMPERATURE_SENSOR_HELPER_CPP.join('\n')
    .replace(/\/\/.*$/gm, '')
    .replace(/static (?:bool|void|uint8_t) (\w+)\(([^)]*)\)/g, (_m, name: string, args: string) =>
      `function ${name}(${args.split(',').map((a) => a.trim().split(/\s+/).pop()!.replace('&', '')).join(', ')})`)
    .replace(/uint8_t d\[9\];/, 'let d = new Array(9);')
    .replace(/\((?:float|int16_t|uint16_t|uint8_t)\)/g, '')
    .replace(/\b(?:uint8_t|bool) (?=\w+ =)/g, 'let ')
    .replace(/(\d+\.\d+)f\b/g, '$1')
    // `in` is reserved in JavaScript.
    .replace(/\bin\b(?= =|;|\)| >>=)/g, 'byteIn')
    // celsius is a C++ reference: write it to a box.
    .replace(/celsius = /, 'celsius.value = ')
  return new Function('digitalRead', `
    const LOW = 0, OUTPUT = 1, INPUT = 0;
    const pinMode = () => {}, digitalWrite = () => {}, delayMicroseconds = () => {};
    const noInterrupts = () => {}, interrupts = () => {};
    ${js}
    return { _ds18Start, _ds18Read };
  `)(level) as {
    _ds18Start: (pin: number) => boolean
    _ds18Read: (pin: number, out: { value: number }) => boolean
  }
}

describe('S17-02 DS18B20 data line held low', () => {
  it('control: a released line with no probe is not connected', () => {
    const bus = load(() => 1)
    expect(bus._ds18Start(4)).toBe(false)
    expect(bus._ds18Read(4, { value: 0 })).toBe(false)
  })

  it('a line shorted to ground is not reported as a good reading', () => {
    const bus = load(() => 0)
    const out = { value: -999 }
    expect(bus._ds18Read(4, out)).toBe(false)
  })
})
~~~~

</details>

### S19-04

**Removing a phone-added radio station ahead of the playing one makes the board start a different station after reboot**

- Severity: low
- Verdict: confirmed
- Location: `src/codegen/player/internetRadioCpp.ts:313-313`

**Trigger.** Internet Radio with the station page enabled: add stations A, B and C from the phone, play B, remove A, then power-cycle the board.

**Expected.** The board resumes on B, the station that was playing.

**Actual.** radioIndex is decremented but the NVS key `last` keeps B's old index, which now names C (or is out of range if B was last, which falls back to the first station).

**Why.** _radioHandleRemove moves the list down and does radioIndex-- without calling _radioRemember. _radioRemember is only called when a station transitions into playing (line 674), and removing an earlier entry does not reconnect. At boot lines 477-480 restore radioIndex from the stale stored index.

**Verifier.** In src/codegen/player/internetRadioCpp.ts:313 the remove handler decrements radioIndex without writing NVS, and _radioRemember is called only on the CONNECTING to PLAYING transition (:674), so `last` keeps the old index while the station plays on. Boot restore (radioSetup) then picks that index, which names the next station or falls back to the first. A later reconnect or station change would repair it, so it needs a power cycle before either.

<details><summary>Failing test</summary>

~~~~tsx
import { describe, expect, it } from 'vitest'
import { internetRadioFirmware } from '../../../src/codegen/player/internetRadioCpp'

// Runs the emitted remove handler (transliterated to JS), then the emitted boot
// restore rule, over an NVS model.
function body(cpp: string, signature: string): string {
  const start = cpp.indexOf(signature)
  if (start < 0) throw new Error(`missing ${signature}`)
  let depth = 0
  for (let i = cpp.indexOf('{', start); i < cpp.length; i++) {
    if (cpp[i] === '{') depth++
    else if (cpp[i] === '}' && --depth === 0) return cpp.slice(cpp.indexOf('{', start) + 1, i)
  }
  throw new Error('unclosed')
}

describe('S19-04 removing an earlier phone station', () => {
  it('still resumes on the playing station after a reboot', () => {
    const fw = internetRadioFirmware({
      stations: [], card: false, songInfo: false, transport: false,
      page: { port: 80, mdnsName: null, hostName: 'board', wired: false, accessCode: 'pw' },
    })
    const cpp = Object.values(fw).join('\n')
    expect(cpp).toContain('if (_radioSavedIndex >= 0 && _radioSavedIndex < _radioCount) radioIndex')
    const js = body(cpp, 'static void _radioHandleRemove()')
      .replace(/\(uint16_t\)|\(int\)/g, '')
      .replace(/free\(\(void \*\)[^;]*;/g, '')
      .replace(/\b(int|bool|uint16_t) (\w+)/g, 'let $2')
      .replace(/_radioServer\.send\([^;]*\);/g, '')
      .replace(/audio\.stopSong\(\);/g, '')
    const remember = body(cpp, 'static void _radioRemember()')
    expect(remember).toContain('prefs.putUShort("last", radioIndex)')

    // Phone stations A, B, C; B has played, so NVS "last" = 1.
    const run = new Function(`
      const nvs = { last: 1 }
      let _radioList = ['A','B','C'].map((name) => ({ name, origin: 2 }))
      let _radioCount = 3, radioIndex = 1, _radioSavedIndex = 1, _radioState = 3
      const RADIO_FROM_PHONE = 2, RADIO_IDLE = 0
      const _radioFromPage = () => true, _radioCodeOk = () => true, _radioIndexArg = () => 0
      const _radioSavePhone = () => {}, radioSelect = () => {}
      const _radioRemember = () => { nvs.last = radioIndex; _radioSavedIndex = radioIndex }
      const prefs = { putUShort: (_k, v) => { nvs.last = v }, begin: () => true, end: () => {} }
      ;(() => { ${js} })()
      return { resumed: _radioList[nvs.last < _radioCount ? nvs.last : 0].name, playing: _radioList[radioIndex].name }
    `)() as { resumed: string; playing: string }
    expect(run.playing).toBe('B')
    expect(run.resumed).toBe('B')
  })
})
~~~~

</details>

### R01-05

**Math multiply or add of two typed (unwired) whole numbers overflows int16 on AVR firmware**

- Severity: low
- Verdict: confirmed
- Location: `src/codegen/scalarControlCpp.ts:81-81`

**Trigger.** AVR board, Math node mathOp 'multiply' with no wires, a=300, b=300, output wired onward (for example into a Format Number or Compare).

**Expected.** 90000, as the preview shows.

**Actual.** The sketch emits (300) * (300) with int literals, which is computed in 16-bit int on AVR and yields 24464.

**Why.** floatExpr in codegen/cppGenerator.ts returns String(value) for an unwired field, so whole numbers become int literals. The multiply, add and subtract cases do no float cast, unlike divide, min and max. The float result is assigned only after the integer operation.

**Verifier.** Unwired Math inputs are emitted as bare integer literals (src/codegen/cppGenerator.ts:630-631) and multiply and add join them without a cast (src/codegen/scalarControlCpp.ts:80-88), giving 'float n_m_result = (300) * (300);'. On AVR that is 16-bit int arithmetic before the float conversion. I found no range clamp on Math a or b.

<details><summary>Failing test</summary>

~~~~tsx
import { describe, expect, it } from 'vitest'
import { NODE_LIBRARY, libraryDefaults } from '../../../src/state/nodeLibrary'
import type { StudioNode, StudioEdge } from '../../../src/state/graphStore'
import { generateCpp } from '../../../src/codegen/cppGenerator'
const node = (id: string, type: string, properties: Record<string, unknown> = {}): StudioNode => {
  const d = NODE_LIBRARY.find((e) => e.type === type)
  return { id, type: 'studioNode', position: { x: 0, y: 0 }, data: {
    label: d?.label ?? type, nodeType: type, category: d?.category ?? 'graph',
    properties: { ...libraryDefaults(type), ...properties }, inputs: d?.inputs ?? [], outputs: d?.outputs ?? [],
  } } as StudioNode
}
const edge = (source: string, sourceHandle: string, target: string, targetHandle: string): StudioEdge =>
  ({ id: `${source}-${sourceHandle}-${target}-${targetHandle}`, source, sourceHandle, target, targetHandle }) as StudioEdge

describe('R01-05', () => {
  it.each([['multiply', 300, 300], ['add', 30000, 30000]] as const)('does not do typed %s in 16-bit int on AVR', (mathOp, a, b) => {
    const nodes = [
      node('board', 'Board', { profileId: 'arduino-uno-r3' }),
      node('m', 'Math', { mathOp, a, b }), node('fmt', 'FormatNumber'), node('t', 'Text'),
      node('out', 'MatrixOutput', { width: 8, height: 8, dataPin: 6 }),
    ]
    const edges = [edge('m', 'result', 'fmt', 'value'), edge('fmt', 'text', 't', 'text'), edge('t', 'frame', 'out', 'frame')]
    const cpp = generateCpp(nodes, edges)
    const line = cpp.split('\n').find((l) => l.includes('n_m_result ='))!
    expect(line).toBeDefined()
    // Two bare int literals are evaluated in int, which is 16 bits on AVR.
    expect(line).not.toMatch(/\(\d+\) [*+] \(\d+\)/)
  })
})
~~~~

</details>

### R03-04

**In slideshow and collection-player sketches, user text starting with buf_ or field_ is renamed inside its string literal**

- Severity: low
- Verdict: confirmed
- Location: `src/codegen/showGenerator.ts:503-517`

**Trigger.** A collected pattern holding a Text Value `field_day` (or `buf_1`) wired into a Text node, played by a Pattern Slideshow or a Music Player collection.

**Expected.** The LEDs draw `field_day`, as the preview and the normal sketch do.

**Actual.** The show sketch declares the string as "p0_field_day" and draws that.

**Why.** buildPattern prefixes per-pattern symbols by running a regex for `buf_*`, `field_*`, `_fb_*` and `_bits_*` over every whole loop line, without masking string literals or comments. textValueCpp emits the user's text as a literal inside the loop body, so line 595 passes it through pfx. An unmatched name falls to the `${naming.prefix}_${...}` branch.

**Verifier.** The pfx rewrite in buildPattern replaces every buf_ or field_ token across whole source lines, string literals included (src/codegen/showGenerator.ts:503-517). A Text Value 'field_day' or 'buf_1' is emitted as "p0_field_day" or "p0_buf_1", so the LEDs draw the wrong text. No guard or later step restores it.

<details><summary>Failing test</summary>

~~~~tsx
import { describe, expect, it } from 'vitest'
import { NODE_LIBRARY, libraryDefaults } from '../../../src/state/nodeLibrary'
import type { StudioNode, StudioEdge } from '../../../src/state/graphStore'
import { buildPatternRenderers } from '../../../src/codegen/showGenerator'
import type { GroupRegistry } from '../../../src/state/graphEvaluator'
const node = (id: string, type: string, properties: Record<string, unknown> = {}): StudioNode => {
  const d = NODE_LIBRARY.find((e) => e.type === type)
  return { id, type: 'studioNode', position: { x: 0, y: 0 }, data: {
    label: d?.label ?? type, nodeType: type, category: d?.category ?? 'graph',
    properties: { ...libraryDefaults(type), ...properties }, inputs: d?.inputs ?? [], outputs: d?.outputs ?? [],
  } } as StudioNode
}
const edge = (source: string, sourceHandle: string, target: string, targetHandle: string): StudioEdge =>
  ({ id: `${source}-${sourceHandle}-${target}-${targetHandle}`, source, sourceHandle, target, targetHandle }) as StudioEdge

describe('R03-04', () => {
  it.each(['field_day', 'buf_1'])('leaves the user text %s alone in a collected pattern', (text) => {
    const group = {
      nodes: [node('v', 'TextValue', { text }), node('text', 'Text'), node('output', 'GroupOutput')],
      edges: [edge('v', 'text', 'text', 'text'), edge('text', 'frame', 'output', 'frame')],
    }
    const r = buildPatternRenderers(['a'], { a: group } as unknown as GroupRegistry)
    const code = [...r.helpers, ...r.functions].join('\n')
    expect(code).toContain(`"${text}"`)
  })
})
~~~~

</details>

### S03-04

**Focus selected centres the view away from the selected part**

- Severity: low
- Verdict: confirmed
- Location: `src/components/BuildDiagram/BuildDiagramWorkspace.tsx:799-813`

**Trigger.** Open a build with an LED output, select the LED output, zoom in to about 2x, press Focus selected.

**Expected.** The view centres on the selected part's card on the sheet.

**Actual.** The view centres on a point computed from a list layout that the sheet does not use (x about controller + 164, width 320, stacked from y = 72). An LED output card really sits at x = 820, so it can stay partly or fully off screen. Peripherals, which start at y >= 500, are missed in the same way.

**Why.** focusSelected looks the item up in allDeviceLayouts (lines 601-615). That array is built from primaryItems order and pin counts, not from itemLayouts, which is what PhysicalAssemblyDiagram draws. The focus rectangle therefore has the wrong x and y for every item.

**Verifier.** focusSelected takes its rectangle from allDeviceLayouts, a stacked list with x = controller + 164, width 320 and y from 72 (BuildDiagramWorkspace.tsx:601-614, 799-813), while the sheet draws output cards at x = 820 (physicalDiagramLayout.ts:1697). No later step corrects the pan. In a 900x700 viewport at 2.11x the selected card's centre lands at screen x 1393, off screen; Fit and drag are the workarounds.

<details><summary>Failing test</summary>

~~~~tsx
// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render } from '@testing-library/react'
import BuildDiagramWorkspace from '../../../src/components/BuildDiagram/BuildDiagramWorkspace'
import { useGraphStore } from '../../../src/state/graphStore'
import { useUiStore } from '../../../src/state/uiStore'
import { useUploadStore } from '../../../src/state/upload/uploadStore'

const node = (id: string, nodeType: string, category: string, properties: Record<string, unknown>) => ({
  id, type: 'studioNode', position: { x: 0, y: 0 },
  data: { label: nodeType, nodeType, category, properties, inputs: [], outputs: [] },
})

describe('S03-04 Focus selected', () => {
  afterEach(() => vi.restoreAllMocks())

  it('brings the selected LED output card into the viewport at 2x', () => {
    const VW = 900
    const VH = 700
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(VW)
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(VH)
    useGraphStore.setState({
      nodes: [
        node('board-root', 'Board', 'output', { profileId: 'espressif-esp32-s3-devkitc-1' }),
        node('out', 'MatrixOutput', 'output', { width: 16, height: 16, chipset: 'WS2812B', dataPin: 14 }),
      ] as never[],
      edges: [], buildProfile: undefined, graphData: {},
      graphs: { root: { id: 'root', name: 'Main' } }, activeGraphId: 'root',
    })
    useUiStore.setState({ workspaceMode: 'build' })
    useUploadStore.setState({ selectedFqbn: 'esp32:esp32:esp32s3', selectedPort: 'COM7' })

    const view = render(<BuildDiagramWorkspace />)
    const root = view.container.querySelector('[data-build-export-root="current-view"]') as HTMLElement
    fireEvent.click(root.querySelector('[data-output-card="output:out"]')!.closest('[role="button"]')!)
    const zoomIn = view.getByRole('button', { name: 'Zoom in' })
    for (let i = 0; i < 20 && Number(/scale\(([\d.]+)\)/.exec(root.style.transform)![1]) < 2; i++) fireEvent.click(zoomIn)
    fireEvent.click(view.getByRole('button', { name: /Focus selected/ }))

    const [, panX, panY, zoom] = /translate\((-?[\d.]+)px, (-?[\d.]+)px\) scale\(([\d.]+)\)/.exec(root.style.transform)!.map(Number)
    const svg = root.querySelector('svg')!
    const frameX = Number(svg.getAttribute('viewBox')!.split(' ')[0])
    const card = root.querySelector('[data-output-card="output:out"] rect')!
    const cx = (Number(card.getAttribute('x')) - frameX + Number(card.getAttribute('width')) / 2) * zoom + panX
    const cy = (Number(card.getAttribute('y')) + Number(card.getAttribute('height')) / 2) * zoom + panY
    expect(cx).toBeGreaterThanOrEqual(0)
    expect(cx).toBeLessThanOrEqual(VW)
    expect(cy).toBeGreaterThanOrEqual(0)
    expect(cy).toBeLessThanOrEqual(VH)
  })
})
~~~~

</details>

### S03-03

**Printed signal pages slice control modules in half across two pages**

- Severity: low
- Verdict: confirmed
- Location: `src/components/BuildDiagram/signalPrintPages.ts:71-86`

**Trigger.** Five or more LED outputs plus enough peripherals (for example several sensors and an encoder) that a peripheral row spans the height just above the fifth output card. Print the build.

**Expected.** A cut falls between parts, so no module picture is divided between pages.

**Actual.** The cut is chosen only against shifter chips and output cards, so it can pass through a peripheral module, putting its body on one page and its pads and wire ends on the next.

**Why.** The obstacles list contains only shifter chips and matrix-output layouts. Peripheral layouts from itemLayouts start at y >= 500 in the middle columns and extend down past the output cut positions. free(y) never tests them, so target = outputs[4].y - 28 is accepted even when it lies inside a module.

**Verifier.** The cut obstacles are only shifter chips and output cards (signalPrintPages.ts:71-86), so peripheral layouts are never consulted. With five matrix outputs and nine peripherals the cut at y=1012 passes through PIR, encoder and pot pictures spanning y 930-1089. The existing signalPrintPages test checks only cards and chips, and no documented contract permits splitting a module.

<details><summary>Failing test</summary>

~~~~tsx
import { describe, expect, it } from 'vitest'
import { boardProfileById } from '../../../src/build/boards/boardProfiles'
import { ensureBuildProfile } from '../../../src/build/buildProfile'
import { buildHardwareManifest } from '../../../src/build/hardwareManifest'
import { calculateElectricalPlan } from '../../../src/build/power/electricalPlan'
import type { StudioNode } from '../../../src/state/graphStore'
import { NODE_LIBRARY } from '../../../src/state/nodeLibrary'
import { itemLayouts, PERIPHERAL_RENDER_H } from '../../../src/components/BuildDiagram/physicalDiagramLayout'
import { signalPrintPages } from '../../../src/components/BuildDiagram/signalPrintPages'

const node = (id: string, nodeType: string, properties: Record<string, unknown>) => {
  const def = NODE_LIBRARY.find((entry) => entry.type === nodeType)!
  return {
    id, type: 'studioNode', position: { x: 0, y: 0 },
    data: { label: def.label, nodeType, category: def.category, properties: { ...def.defaultProperties, ...properties }, inputs: [], outputs: [] },
  } as unknown as StudioNode
}

describe('S03-03 printed signal pages keep module pictures whole', () => {
  it('no cut runs through a module picture (five matrix outputs, nine peripherals)', () => {
    const kinds: Array<[string, Record<string, unknown>]> = [
      ['MotionInput', { pin: 10 }], ['EncoderInput', { pinA: 11, pinB: 12, pinSw: 13 }], ['PotInput', { pin: 14 }],
    ]
    const nodes = [
      ...[1, 2, 4, 5, 6].map((pin, i) => node(`out-${i}`, 'MatrixOutput', { form: 'matrix', width: 16, height: 16, chipset: 'WS2812B', dataPin: pin })),
      ...Array.from({ length: 9 }, (_, i) => node(`p-${i}`, kinds[i % 3][0], kinds[i % 3][1])),
    ]
    const board = boardProfileById('espressif-esp32-s3-devkitc-1')!
    const manifest = buildHardwareManifest(nodes, [], 'esp32:esp32:esp32s3')
    const plan = calculateElectricalPlan(manifest, ensureBuildProfile({ version: 1, controllerPower: { preferredPath: 'usb' }, outputs: {} }), board)
    const pages = signalPrintPages(board, manifest.primaryItems, plan, { levelShifter: true, powerDistribution: false })
    const modules = itemLayouts(manifest.primaryItems).filter((l) => l.item.kind !== 'matrix-output')
    const hits = pages.slice(1).flatMap((page) => modules
      .filter((l) => page.crop.y > l.y && page.crop.y < l.y + PERIPHERAL_RENDER_H)
      .map((l) => ({ cut: page.crop.y, item: l.item.title, top: l.y })))
    expect(hits).toEqual([])
  })
})
~~~~

</details>

### S02-10

**Preview button, keypad and touch-pad controls ignore the keyboard**

- Severity: low
- Verdict: confirmed
- Location: `src/components/Canvas/bodies/HardwareInputBody.tsx:57-68`

**Trigger.** Tab to a hardware input node's press button (or a keypad key at lines 251-268, or a touch pad at lines 286-307) and press Space or Enter.

**Expected.** The focused button presses the input, as ButtonBank buttons do.

**Actual.** Nothing happens; the input never reads pressed.

**Why.** These buttons attach only pointer handlers. Keyboard activation of a button raises click, not pointer events, and no click or key handler exists.

**Verifier.** PressInputWidget (HardwareInputBody.tsx:57-67) has only pointer handlers, and the keypad (lines 251-268) and touch pad (286-307) buttons are the same, so Space or Enter on the focused button never writes the input store. No caller adds a keyboard path.

<details><summary>Failing test</summary>

~~~~tsx
// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import HardwareInputBody from '../../../src/components/Canvas/bodies/HardwareInputBody'
import { useHardwareInputStore } from '../../../src/state/peripherals/hardwareInputStore'

describe('press button keyboard', () => {
  afterEach(cleanup)

  it.each([' ', 'Enter'])('presses while %j is held', (key) => {
    render(<HardwareInputBody nodeId="b" nodeType="TouchButtonInput" />)
    const button = screen.getByRole('button', { name: 'touch' })
    button.focus()
    fireEvent.keyDown(button, { key })
    expect(useHardwareInputStore.getState().button.get('b')).toBe(true)
  })
})
~~~~

</details>

### S02-08

**Still WebP images are rejected in browsers without ImageDecoder**

- Severity: low
- Verdict: confirmed
- Location: `src/components/Canvas/bodies/ImageNodeBody.tsx:192-197`

**Trigger.** In a browser without the ImageDecoder API (for example Safari), drop an ordinary single-frame .webp onto an Image node.

**Expected.** It loads as a still image, as the code comment states for single-frame files.

**Actual.** An error says APNG/WebP animation decoding is not supported and nothing loads.

**Why.** isAnimatableFormat is true for every WebP, so handleFile calls decodeAnimatedFile first. That throws when globalThis.ImageDecoder is missing (lines 109-111), and the exception skips the still-image path.

**Verifier.** ImageNodeBody.tsx:634-635 (handleFile) sends every WebP to decodeAnimatedFile, which throws when ImageDecoder is missing before any frame count is known, so the still-image fallback is never reached. The test shows a single-frame WebP refused with the animation error.

<details><summary>Failing test</summary>

~~~~tsx
// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, waitFor } from '@testing-library/react'
import ImageNodeBody from '../../../src/components/Canvas/bodies/ImageNodeBody'
import { useGraphStore } from '../../../src/state/graphStore'
import { useUiStore } from '../../../src/state/uiStore'

describe('still WebP without ImageDecoder', () => {
  afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks() })

  it('loads as a still image', async () => {
    vi.stubGlobal('ImageDecoder', undefined)
    vi.stubGlobal('Image', class {
      width = 1; height = 1; onload: null | (() => void) = null; onerror = null
      set src(_v: string) { queueMicrotask(() => this.onload?.()) }
    })
    Object.assign(URL, { createObjectURL: () => 'blob:x', revokeObjectURL: () => undefined })
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      drawImage: () => {}, clearRect: () => {},
      getImageData: () => ({ data: new Uint8ClampedArray([1, 2, 3, 255]) }),
    } as never)
    useGraphStore.setState({ nodes: [{
      id: 'i', type: 'studioNode', position: { x: 0, y: 0 },
      data: { label: 'Image', nodeType: 'Image', category: 'input', properties: {}, inputs: [], outputs: [] },
    }] as never, edges: [], activeGraphId: 'root' } as never)
    useUiStore.setState({ statusText: 'Ready', statusLevel: 'idle' })

    const { container } = render(<ImageNodeBody nodeId="i" />)
    // A minimal single-frame (no VP8X/ANIM chunk) WebP header.
    const bytes = new TextEncoder().encode('RIFF\u0010\u0000\u0000\u0000WEBPVP8 ')
    const file = new File([bytes], 'still.webp', { type: 'image/webp' })
    Object.defineProperty(file, 'arrayBuffer', { value: async () => bytes.buffer })
    fireEvent.change(container.querySelector('input[type="file"]')!, { target: { files: [file] } })
    await waitFor(() => expect(
      useUiStore.getState().statusLevel !== 'idle' || useGraphStore.getState().nodes[0].data.properties.image,
    ).toBeTruthy())
    expect(useUiStore.getState().statusText).toBe('Ready')
    expect(useGraphStore.getState().nodes[0].data.properties.image).toBeTruthy()
  })
})
~~~~

</details>

### S02-07

**Pressing Enter to add a radio station to a full list silently discards it and clears the fields**

- Severity: low
- Verdict: confirmed
- Location: `src/components/Canvas/bodies/RadioStationsBody.tsx:64-73`

**Trigger.** With the station list at its maximum, type a name and a new stream URL and press Enter.

**Expected.** The station is refused with a message and the typed text stays, matching the disabled + button.

**Actual.** The station is not added, no message appears, and both fields are emptied.

**Why.** Only the + button checks full; the Enter handler calls addTyped directly. addTyped saves through normalizeRadioStations, which breaks at RADIO_STATIONS_MAX and drops the appended entry, then clears name and url.

**Verifier.** addTyped (RadioStationsBody.tsx:64-73) never checks `full`, which only disables the + button; save() runs normalizeRadioStations, which drops the 51st entry (radioStations.ts:96), and both fields are then cleared. The test shows Enter emptying the URL with no message.

<details><summary>Failing test</summary>

~~~~tsx
// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import RadioStationsBody from '../../../src/components/Canvas/bodies/RadioStationsBody'
import { useGraphStore } from '../../../src/state/graphStore'
import { RADIO_STATIONS_MAX } from '../../../src/state/player/radioStations'

describe('Enter on a full station list', () => {
  afterEach(cleanup)

  it('keeps the typed text', () => {
    const stations = Array.from({ length: RADIO_STATIONS_MAX }, (_, i) => ({ name: `S${i}`, url: `http://s${i}.example/a` }))
    useGraphStore.setState({ nodes: [{
      id: 'r', type: 'studioNode', position: { x: 0, y: 0 },
      data: { label: 'Radio', nodeType: 'MusicPlayer', category: 'output', properties: { stations }, inputs: [], outputs: [] },
    }] as never, edges: [], activeGraphId: 'root' } as never)
    render(<RadioStationsBody nodeId="r" />)
    const name = screen.getByLabelText('New station name') as HTMLInputElement
    const url = screen.getByLabelText('New station stream URL') as HTMLInputElement
    fireEvent.change(name, { target: { value: 'Mine' } })
    fireEvent.change(url, { target: { value: 'http://new.example/stream' } })
    fireEvent.keyDown(url, { key: 'Enter' })
    expect(url.value).toBe('http://new.example/stream')
    expect(name.value).toBe('Mine')
  })
})
~~~~

</details>

### S01-09

**Ctrl+G does not group while Caps Lock is on**

- Severity: low
- Verdict: confirmed
- Location: `src/components/Canvas/GroupControls.tsx:33-33`

**Trigger.** Turn Caps Lock on, select nodes and press Ctrl+G.

**Expected.** The Create Group dialog opens.

**Actual.** Nothing opens, and the key is not prevented, so the browser's find-again action can take it.

**Why.** With Caps Lock on, KeyboardEvent.key is 'G'. The handler compares e.key !== 'g' without lower-casing, unlike the Ctrl+K handler and the App shortcuts.

**Verifier.** GroupControls.tsx:33 compares e.key !== 'g' case-sensitively, and with Caps Lock on the key is 'G'. No other Ctrl+G handler exists in src. The test shows the event is not prevented and no dialog opens.

<details><summary>Failing test</summary>

~~~~tsx
// @vitest-environment jsdom
import { render, fireEvent } from '@testing-library/react'
import GroupControls from '../../../src/components/Canvas/GroupControls'
import { useGraphStore } from '../../../src/state/graphStore'
import { useUiStore } from '../../../src/state/uiStore'

test('Ctrl+G with Caps Lock on (key "G") opens the Create Group dialog', () => {
  useUiStore.setState({ workspaceMode: 'graph' })
  useGraphStore.setState({ nodes: [{ id: 'a', type: 'studioNode', position: { x: 0, y: 0 }, selected: true, data: { label: 'Solid', nodeType: 'SolidColor', category: 'color', properties: {}, inputs: [], outputs: [] } }] as never, edges: [] })
  render(<GroupControls />)
  const notCancelled = fireEvent.keyDown(window, { key: 'G', ctrlKey: true, modifierCapsLock: true })
  expect(notCancelled).toBe(false)
  expect(document.querySelector('[role="dialog"]')).not.toBeNull()
})
~~~~

</details>

### S01-08

**A slightly jittery click in the segment network editor moves the node instead of connecting it**

- Severity: low
- Verdict: confirmed
- Location: `src/components/Canvas/SegmentNetworkEditor.tsx:107-114`

**Trigger.** Arm one network node, then click a second node while the mouse moves 1 px between press and release.

**Expected.** The two nodes are connected.

**Actual.** No edge is made. The second node jumps to the pointer position and the first node stays armed.

**Why.** onNodePointerMove sets drag.moved = true on any pointermove, with no distance threshold. onNodePointerUp then returns early for a moved drag, so the click branch that calls connect never runs.

**Verifier.** SegmentNetworkEditor.tsx:112 sets drag.moved on any pointermove with no dead zone, so line 119 skips the connect. The test with a 1 px move leaves the edge count at 0. Clicking again without jitter works around it.

**Lead read (sample):** holds. SegmentNetworkEditor.tsx:112 has no dead zone.

<details><summary>Failing test</summary>

~~~~tsx
// @vitest-environment jsdom
import { render, fireEvent } from '@testing-library/react'
import SegmentNetworkEditor from '../../../src/components/Canvas/SegmentNetworkEditor'

test('a click with 1px jitter still connects the armed node', () => {
  const props = { title: 'Segments', properties: {}, onClose: () => {}, onCommit: () => {} } as never
  render(<SegmentNetworkEditor {...(props as object as React.ComponentProps<typeof SegmentNetworkEditor>)} />)
  const svg = document.querySelector('svg[aria-label="Network canvas"]')!
  const [, , w, h] = svg.getAttribute('viewBox')!.split(' ').map(Number)
  svg.getBoundingClientRect = () => ({ left: 0, top: 0, width: w, height: h, right: w, bottom: h, x: 0, y: 0, toJSON() {} }) as DOMRect
  const edges = () => Number(svg.getAttribute('data-edge-count'))
  // start from an empty canvas so the two nodes are known to be unjoined
  while (Number(svg.getAttribute('data-node-count')) > 0) {
    const c = document.querySelector('circle[data-node="0"]')!
    fireEvent.pointerDown(c); fireEvent.pointerUp(c)
    fireEvent.keyDown(document.querySelector('[role="dialog"]')!, { key: 'Delete' })
  }
  fireEvent.pointerDown(svg, { clientX: 50, clientY: 50 })
  fireEvent.pointerDown(svg, { clientX: 150, clientY: 50 })
  const node = (i: number) => document.querySelector(`circle[data-node="${i}"]`)!
  fireEvent.pointerDown(node(0), { clientX: 50, clientY: 50 }); fireEvent.pointerUp(node(0), { clientX: 50, clientY: 50 })
  expect(edges()).toBe(0)
  fireEvent.pointerDown(node(1), { clientX: 150, clientY: 50 })
  fireEvent.pointerMove(node(1), { clientX: 151, clientY: 50 })
  fireEvent.pointerUp(node(1), { clientX: 151, clientY: 50 })
  expect(edges()).toBe(1)
})
~~~~

</details>

### S01-05

**After dragging a section, transition length or ramp handle, the next click on an event marker is ignored**

- Severity: low
- Verdict: confirmed
- Location: `src/components/Canvas/ShowLaneEditor.tsx:433-434`

**Trigger.** In the lane editor, drag a ramp-end diamond (or a transition length or a section), then click an event marker.

**Expected.** The clicked event is selected.

**Actual.** Nothing happens on the first click. A second click selects it.

**Why.** beginDrag sets dragged.current = true after every completed drag. Only toggleSelect (lines 495-498) clears it. The ramp, transition and section handles never call toggleSelect, so the flag survives and swallows the next real click.

**Verifier.** beginDrag sets dragged.current = true for every completed drag (ShowLaneEditor.tsx:433), but only toggleSelect (lines 494-497) clears it. The ramp, transition and section handles never call toggleSelect, so the next marker click is swallowed.

<details><summary>Failing test</summary>

~~~~tsx
// @vitest-environment jsdom
import { render, fireEvent } from '@testing-library/react'
import ShowLaneEditor from '../../../src/components/Canvas/ShowLaneEditor'
import type { ShowFile } from '../../../src/types/showFile'

const show: ShowFile = {
  version: 2, songTitle: 'Lane', durationMs: 10000, bpm: 120, patternSet: ['a'], params: [],
  events: [
    { t: 0, cmd: 'SET_PATTERN', params: { index: 0, name: 'Pulse' } },
    { t: 1000, cmd: 'SET_BRIGHTNESS', params: { value: 180, rampMs: 1000 } },
    { t: 4000, cmd: 'SET_BRIGHTNESS', params: { value: 90 } },
  ],
}
function editor(onCommit: (file: ShowFile) => void) {
  return <ShowLaneEditor show={show} title="Show" sections={[]} beats={[0, 500, 1000, 1500, 2000]} energy={[]} locks={[]} onClose={() => {}} onCommit={onCommit} />
}

test('the first click on a marker after dragging a ramp handle selects it', () => {
  localStorage.clear()
  const view = render(editor(() => {}))
  const handle = view.getByRole('button', { name: /Ramp ends at/ })
  fireEvent.pointerDown(handle, { clientX: 100, clientY: 10 })
  fireEvent(window, new MouseEvent('pointermove', { clientX: 160, clientY: 10 }))
  fireEvent(window, new MouseEvent('pointerup', { clientX: 160, clientY: 10 }))
  const marker = view.getByRole('button', { name: 'Brightness at 4000 ms' })
  fireEvent.click(marker)
  expect(view.getByRole('button', { name: 'Brightness at 4000 ms' }).getAttribute('aria-pressed')).toBe('true')
})
~~~~

</details>

### S01-06

**Arrow keys in the show lane editor also move the node behind the dialog**

- Severity: low
- Verdict: confirmed
- Location: `src/components/Canvas/ShowLaneEditor.tsx:482-492`

**Trigger.** Click 'Edit lanes' on a Performance Generator (which selects the node), select an event in the dialog, press an arrow key, then close the dialog.

**Expected.** Only the show events change. The canvas behind the modal stays unchanged.

**Actual.** The selected node on the canvas has also moved 5 px per key press (20 px with Shift).

**Why.** The dialog is a portal, so React bubbles its keydown through the component tree to the React Flow node wrapper. That wrapper moves selected nodes on arrow keys and skips only inputs. The handler calls preventDefault but never stopPropagation. NodeGraphCanvas guards portal mouse events with fromNodePortal but has no equivalent for keys.

**Verifier.** The editor is portaled (ShowLaneEditor.tsx:696) from inside the node body, so its keydown bubbles through the React tree to React Flow's node wrapper. onKeyDown at lines 482-492 calls preventDefault but not stopPropagation, and React Flow only ignores inputs and .nokey targets. The test with a real ReactFlow moves the selected node 5 px.

<details><summary>Failing test</summary>

~~~~tsx
// @vitest-environment jsdom
import { useState } from 'react'
import { render, fireEvent, act } from '@testing-library/react'
import { ReactFlow, applyNodeChanges, type Node, type NodeChange } from '@xyflow/react'
import ShowLaneEditor from '../../../src/components/Canvas/ShowLaneEditor'
import type { ShowFile } from '../../../src/types/showFile'

const show: ShowFile = {
  version: 2, songTitle: 'Lane', durationMs: 10000, bpm: 120, patternSet: ['a'], params: [],
  events: [
    { t: 0, cmd: 'SET_PATTERN', params: { index: 0, name: 'Pulse' } },
    { t: 1000, cmd: 'SET_BRIGHTNESS', params: { value: 180, rampMs: 1000 } },
    { t: 4000, cmd: 'SET_BRIGHTNESS', params: { value: 90 } },
  ],
}
function editor(onCommit: (file: ShowFile) => void) {
  return <ShowLaneEditor show={show} title="Show" sections={[]} beats={[0, 500, 1000, 1500, 2000]} energy={[]} locks={[]} onClose={() => {}} onCommit={onCommit} />
}

globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as never
globalThis.DOMMatrixReadOnly ??= class { m22 = 1 } as never

// The editor is rendered from inside a node, as PerformanceGeneratorBody does.
const nodeTypes = { gen: () => <div>{editor(() => {})}</div> }

let latest: Node[] = []
function Canvas() {
  const [nodes, setNodes] = useState<Node[]>([{ id: 'n', type: 'gen', position: { x: 0, y: 0 }, data: {}, selected: true, width: 200, height: 100 }])
  latest = nodes
  return <div style={{ width: 800, height: 600 }}><ReactFlow nodes={nodes} edges={[]} nodeTypes={nodeTypes} onNodesChange={(c: NodeChange[]) => setNodes((n) => applyNodeChanges(c, n))} /></div>
}

test('arrow keys in the lane editor leave the node behind the dialog where it is', async () => {
  localStorage.clear()
  const view = render(<Canvas />)
  await act(async () => {})
  fireEvent.click(view.getByRole('button', { name: 'Brightness at 4000 ms' }))
  await act(async () => { fireEvent.keyDown(view.getByRole('dialog'), { key: 'ArrowRight' }) })
  expect(latest[0].position).toEqual({ x: 0, y: 0 })
})
~~~~

</details>

### S05-06

**Inspector 'Starts at' shows 0 while the control actually starts at its Minimum**

- Severity: low
- Verdict: confirmed
- Location: `src/components/DisplayEditor/DisplayEditor.tsx:980-990`

**Trigger.** Place a new Slider (no `initial` property), set Minimum 50 and Maximum 100, and read Starts at.

**Expected.** Starts at shows 50, the value the control rests at on preview and device.

**Actual.** It shows the value clamped from 0 rather than the fallback the runtime uses, which disagrees with displayControlStartValue (min) when the range includes 0 but Minimum is below 0 (e.g. Minimum -50 shows 0, control starts at -50).

**Why.** The inspector computes the unset value as min(max, max(min, 0)). displayControlStartValue falls back to `min` when `initial` is absent. For any range with a negative Minimum the two differ: the field says 0 and the control starts at the Minimum.

**Verifier.** An unset number property is shown as 0 clamped to the registry range (DisplayEditor.tsx:983-984), and Starts at has range -1000000..1000000, so it always reads 0. The runtime rests the control at its minimum when `initial` is unset (displayRegistry.ts:1264-1270); the test shows '0' where the control starts at 50.

<details><summary>Failing test</summary>

~~~~tsx
// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, fireEvent, render } from '@testing-library/react'
import DisplayEditor from '../../../src/components/DisplayEditor/DisplayEditor'
import { createDisplayDocument } from '../../../src/state/displays/displayEditor'
import { displayControlStartValue } from '../../../src/state/displays/displayRegistry'
import { useGraphStore } from '../../../src/state/graphStore'
import { useUiStore } from '../../../src/state/uiStore'

afterEach(cleanup)

describe('S05-06', () => {
  it('Starts at shows where the control actually starts', () => {
    useGraphStore.getState().loadGraph([], [])
    useGraphStore.getState().setDisplayDocument(createDisplayDocument('panel', 320, 240))
    useUiStore.setState({ workspaceMode: 'graph', designWorkspaceView: { kind: 'display', displayId: 'panel' } })
    const view = render(<DisplayEditor />)
    fireEvent.click(view.getByRole('button', { name: 'Add Slider widget' }))
    const type = (label: string, value: string) => {
      const field = view.getByRole('spinbutton', { name: label })
      fireEvent.change(field, { target: { value } })
      fireEvent.blur(field)
    }
    type('Maximum', '100')
    type('Minimum', '50')
    const slider = useGraphStore.getState().displayDocuments.panel.widgets[0]
    expect(slider.properties).toMatchObject({ min: 50, max: 100 })
    expect(displayControlStartValue(slider)).toBe(50)
    expect((view.getByRole('spinbutton', { name: 'Starts at' }) as HTMLInputElement).value).toBe('50')
  })
})
~~~~

</details>

### S05-08

**A half-typed out-of-range bound is committed to the next widget clicked**

- Severity: low
- Verdict: confirmed
- Location: `src/components/DisplayEditor/DisplayEditor.tsx:1460-1471`

**Trigger.** Select widget 1, type 500 into X without pressing Enter (out of range, so held as a draft), then click widget 2 on the canvas.

**Expected.** The draft applies to widget 1 or is discarded.

**Actual.** Widget 2 is moved to its maximum X.

**Why.** The bounds ClampedNumberInput fields are keyed by property name only, so the same instance survives a selection change. Widget pointerdown updates the selection before the field blurs. The blur then commits the retained draft through the latest onCommit, which targets widget 2.

**Verifier.** The bounds inputs are keyed by field name only (DisplayEditor.tsx:1461-1462), so ClampedNumberInput's held draft survives a selection change made on pointerdown, and its blur (ClampedNumberInput.tsx commit) calls the newly selected widget's onCommit. The test moves the second widget from x 48 to 272. The test reproduces the browser order (pointerdown, then focus change) in jsdom.

<details><summary>Failing test</summary>

~~~~tsx
// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { act, cleanup, fireEvent, render } from '@testing-library/react'
import DisplayEditor from '../../../src/components/DisplayEditor/DisplayEditor'
import { createDisplayDocument } from '../../../src/state/displays/displayEditor'
import { useGraphStore } from '../../../src/state/graphStore'
import { useUiStore } from '../../../src/state/uiStore'

afterEach(cleanup)

const xOf = (id: string) => useGraphStore.getState().displayDocuments.panel.widgets.find((w) => w.id === id)!.bounds!.x

describe('S05-08', () => {
  it('a half-typed X does not move the next widget clicked', () => {
    HTMLElement.prototype.setPointerCapture = () => {}
    useGraphStore.getState().loadGraph([], [])
    useGraphStore.getState().setDisplayDocument(createDisplayDocument('panel', 320, 240))
    useUiStore.setState({ workspaceMode: 'graph', designWorkspaceView: { kind: 'display', displayId: 'panel' } })
    const view = render(<DisplayEditor />)
    fireEvent.click(view.getByRole('button', { name: 'Add Button widget' }))
    fireEvent.click(view.getByRole('button', { name: 'Add Text widget' }))
    fireEvent.click(view.getByRole('button', { name: /Button, Button\. Position/ }))
    const field = view.getByRole('spinbutton', { name: 'x' }) as HTMLInputElement
    act(() => { field.focus() })
    for (const value of ['5', '50', '500']) fireEvent.change(field, { target: { value } })
    const textX = xOf('text')

    const text = view.getByRole('button', { name: /Text, Text\. Position/ })
    fireEvent.pointerDown(text, { button: 0, pointerId: 1, clientX: 0, clientY: 0 })
    act(() => { text.focus() })
    fireEvent.pointerUp(text, { button: 0, pointerId: 1, clientX: 0, clientY: 0 })

    expect(xOf('text')).toBe(textX)
  })
})
~~~~

</details>

### S05-07

**Screen Name field keeps the undone name after Undo, and blurring it re-applies the rename**

- Severity: low
- Verdict: confirmed
- Location: `src/components/DisplayEditor/DisplayEditor.tsx:1619-1628`

**Trigger.** Rename screen A to B and blur, press Ctrl+Z, then click into the Name field and out again.

**Expected.** The field shows A after Undo, and focusing then blurring changes nothing.

**Actual.** The field still shows B while the tab shows A; blurring renames the screen to B again.

**Why.** The input is uncontrolled, with `defaultValue={currentScreen.name}` and `key={currentScreenId}`. Undo changes the name but not the id, so the DOM value is not refreshed. onBlur then writes that stale value.

**Verifier.** The Name input is uncontrolled, keyed only by screen id with defaultValue (DisplayEditor.tsx:1619-1627), so Undo does not refresh its text. Its blur renames from the stale text; the test reads 'Renamed' in the field and in the store after Undo followed by focus and blur.

<details><summary>Failing test</summary>

~~~~tsx
// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render } from '@testing-library/react'
import DisplayEditor from '../../../src/components/DisplayEditor/DisplayEditor'
import { createDisplayDocument } from '../../../src/state/displays/displayEditor'
import { displayScreens } from '../../../src/state/displays/displayDocument'
import { useGraphStore } from '../../../src/state/graphStore'
import { useUiStore } from '../../../src/state/uiStore'

const flush = () => act(() => { vi.advanceTimersByTime(1000) })
const storedName = () => displayScreens(useGraphStore.getState().displayDocuments.panel)[0].name

describe('S05-07', () => {
  beforeEach(() => { vi.useFakeTimers() })
  afterEach(() => { cleanup(); vi.useRealTimers() })

  it('Name follows Undo and a blur changes nothing', () => {
    useGraphStore.getState().loadGraph([], [])
    useGraphStore.getState().setDisplayDocument(createDisplayDocument('panel', 320, 240))
    useUiStore.setState({ workspaceMode: 'graph', designWorkspaceView: { kind: 'display', displayId: 'panel' } })
    const view = render(<DisplayEditor />)
    flush()
    useGraphStore.temporal.getState().clear()
    const original = storedName()
    const field = () => view.getByLabelText('Name') as HTMLInputElement
    fireEvent.change(field(), { target: { value: 'Renamed' } })
    fireEvent.blur(field())
    flush()
    act(() => { useGraphStore.temporal.getState().undo() })
    flush()
    expect(storedName()).toBe(original)

    const shown = field().value
    fireEvent.focus(field())
    fireEvent.blur(field())
    expect({ shown, stored: storedName() }).toEqual({ shown: original, stored: original })
  })
})
~~~~

</details>

### S04-05

**Bench LED spill halo ignores the Board master brightness**

- Severity: low
- Verdict: confirmed
- Location: `src/components/Hardware/HardwareLedSpill.tsx:63-101`

**Trigger.** Set the Board brightness low or to 0 while a pattern previews on the Hardware bench.

**Expected.** The spill halo dims with the LEDs, since preview frames are raw and brightness is applied at paint time.

**Actual.** The emitters dim or go dark but the surrounding halo keeps the full-brightness colours.

**Why.** previewStore.ts lines 10-18 states that stored frames are raw and each painter applies brightness. HardwareLedPreview.tsx lines 270-274 and HardwareVuRailPreview.tsx line 47 apply state.brightness. HardwareLedSpill converts frame values with ledDisplayValue directly and never reads brightness.

**Verifier.** HardwareLedSpill.tsx:64-92 paints the pool colour from the raw frame and never reads usePreviewStore's brightness, while HardwareLedPreview.tsx:267-274 applies it at paint time to the same frame. The test with brightness 0 and a white frame gets rgb(255 255 255).

<details><summary>Failing test</summary>

~~~~tsx
// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { render } from '@testing-library/react'
import HardwareLedSpill from '../../../src/components/Hardware/HardwareLedSpill'
import { usePreviewStore } from '../../../src/state/previewStore'

describe('S04-05', () => {
  it('goes dark with Board brightness 0', () => {
    const frame = [[{ r: 255, g: 255, b: 255 }]]
    usePreviewStore.getState().setOutputs(new Map([['led', { frame }]]), 0)
    expect(usePreviewStore.getState().brightness).toBe(0)
    const { container } = render(
      <HardwareLedSpill nodeId="led" gradientId="g" sampleCols={1} sampleRows={1} insetX={0} insetY={0} />,
    )
    expect(container.querySelector('circle')!.getAttribute('color')).toBe('rgb(0 0 0)')
  })
})
~~~~

</details>

### S04-04

**Right-click Remove on a board's built-in display does nothing**

- Severity: low
- Verdict: confirmed
- Location: `src/components/Hardware/hardwarePartActions.ts:513-533`

**Trigger.** Select a board with an integrated screen (such as a CYD), right-click the screen on the bench and click Remove.

**Expected.** Remove is not offered for a built-in panel, or the user is told why it cannot be removed.

**Actual.** The menu offers Remove, clicking it does nothing, the menu stays open and no message appears.

**Why.** HardwarePane.tsx lines 875-878 opens the item menu from the screen rectangle, and lines 1288-1294 call removeHardwareItem. The integrated panel is an on-board part, so useBenchParts.ts lines 214-222 keeps it out of the fixture parts, and it is neither an input part nor an LED output. removeHardwareItem reaches its `if (!output) return` and exits silently.

**Verifier.** The built-in glass opens the item menu (HardwarePane.tsx:875-878), which always renders Remove (1288-1294), but a board panel is excluded from fixtureParts (useBenchParts.ts:204-220) and is neither an input nor an output, so removeHardwareItem returns at hardwarePartActions.ts:528 before setItemMenu(null). The test on a CYD profile clicks Remove: the node stays and the menu stays open.

<details><summary>Failing test</summary>

~~~~tsx
// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import HardwarePane from '../../../src/components/Hardware/HardwarePane'
import { HARDWARE_SHELF_HOST_ID } from '../../../src/components/Hardware/HardwarePartsShelf'
import { ROOT_GRAPH_ID, useGraphStore } from '../../../src/state/graphStore'
import { useUiStore } from '../../../src/state/uiStore'
import { useUploadStore } from '../../../src/state/upload/uploadStore'
import { NODE_LIBRARY } from '../../../src/state/nodeLibrary'
import { DEFAULT_BOARD_PROFILE_ID, ROOT_BOARD_NODE_ID } from '../../../src/build/hardware'

function node(type: string, id: string, properties: Record<string, unknown> = {}) {
  const definition = NODE_LIBRARY.find((entry) => entry.type === type)!
  return {
    id, type: 'studioNode', position: { x: 0, y: 0 }, hidden: type === 'Board',
    data: {
      label: definition.label, nodeType: definition.type, category: definition.category,
      properties, inputs: definition.inputs, outputs: definition.outputs,
    },
  }
}

function setup(nodes: unknown[], fqbn: string) {
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })
  useGraphStore.setState({
    nodes: nodes as never, edges: [], activeGraphId: ROOT_GRAPH_ID,
    graphs: { [ROOT_GRAPH_ID]: { id: ROOT_GRAPH_ID, name: 'Main' } }, graphData: {},
  })
  useUploadStore.setState({ selectedFqbn: fqbn })
  useUiStore.setState({
    hardwarePaneTab: 'hardware', viewCenter: { x: 0, y: 0 }, sidebarOpen: false, previewPanelOpen: false,
    hardwareInspectorNodeId: null, controllerHintDismissed: false, activeBoardId: ROOT_BOARD_NODE_ID,
  })
  return render(<><div id={HARDWARE_SHELF_HOST_ID} /><HardwarePane /></>)
}

describe('S04-04', () => {
  it('does not offer a Remove that silently does nothing on a built-in display', () => {
    const profileId = 'esp32-2432s028r'
    setup([
      node('Board', ROOT_BOARD_NODE_ID, { profileId }),
      node('TransportDisplay', 'panel', { partId: 'ili9341-xpt2046-240x320-touch', integratedBoardProfileId: profileId }),
    ], 'esp32:esp32:esp32')
    fireEvent.contextMenu(screen.getAllByRole('button', { name: /built-in display: configure/ })[0])
    expect(screen.getByRole('button', { name: 'Configure wiring' })).toBeTruthy()
    const remove = screen.queryByRole('button', { name: 'Remove' })
    if (!remove) return
    useUiStore.setState({ setStatus: vi.fn() })
    fireEvent.click(remove)
    const removed = !useGraphStore.getState().nodes.some((entry) => entry.id === 'panel')
    const menuClosed = screen.queryByRole('button', { name: 'Configure wiring' }) === null
    expect(removed || menuClosed).toBe(true)
  })
})
~~~~

</details>

### S07-02

**Hardware help states the preview receives Art-Net only, which is wrong for sACN and for DMX512 mode**

- Severity: low
- Verdict: confirmed
- Location: `src/components/HelpModal/HelpModal.tsx:815-815`

**Trigger.** Open Help, Hardware tab, DMX / Art-Net section, then set a DMX / Art-Net node to sACN or to DMX512.

**Expected.** The text says the preview receives Art-Net or sACN according to the node's mode, and nothing in DMX512 mode.

**Actual.** It says 'Preview receives Art-Net only, in both modes' and that a DMX512 node shows Art-Net data if a source is sending. In sACN mode the preview does receive sACN, and in DMX512 mode it opens no listener.

**Why.** DmxInputBody passes protocol 'sACN' to configure, and the helper joins the sACN multicast group (backend/streaming.py lines 440-443). _parse_dmx_packet parses E1.31 packets (backend/streaming.py lines 349-372). For DMX512 the protocol is null and the effect returns without opening a socket. A user with an sACN source is told the preview cannot show it, and a user with a DMX512 node is told to use Art-Net, which does nothing.

**Verifier.** HelpModal.tsx:815 says the preview receives Art-Net only in both modes, but DmxInputBody.tsx:42-49 starts the listener with the node's protocol (sACN included) and returns early for DMX512, where dmxNetworkProtocol is null (dmxTransceiver.ts:93-96). The DMX512 half overlaps S07-01, but this is a separate help text with its own sACN error.

<details><summary>Failing test</summary>

~~~~tsx
// @vitest-environment jsdom
import { render } from '@testing-library/react'
import HelpModal from '../../../src/components/HelpModal/HelpModal'
import { useUiStore } from '../../../src/state/uiStore'
import { dmxNetworkProtocol } from '../../../src/state/peripherals/dmxTransceiver'
import { fireEvent } from '@testing-library/react'

it('the hardware help states what the preview really receives', () => {
  expect(dmxNetworkProtocol({ inputMode: 'sACN' })).toBe('sACN')
  expect(dmxNetworkProtocol({ inputMode: 'DMX512' })).toBeNull()
  useUiStore.setState({ helpOpen: true })
  const view = render(<HelpModal />)
  fireEvent.click(view.getByRole('tab', { name: 'Upload & Export' }))
  expect(view.baseElement.textContent).toContain('DMX / Art-Net hardware setup')
  expect(view.baseElement.textContent).not.toContain('Preview receives Art-Net only, in both modes')
})
~~~~

</details>

### S07-01

**DMX Transceiver help says the preview listens for Art-Net in DMX512 mode, but no listener is ever opened**

- Severity: low (reported as medium)
- Verdict: confirmed
- Location: `src/components/HelpModal/reference/hardware.ts:135-148`

**Trigger.** Help, DMX Transceiver, Try it live (DMXInput inputMode 'DMX512', universe 1), then send Art-Net universe 1 from a PC app as the preview text instructs. No other DMX / Art-Net node in Art-Net or sACN mode is in the graph.

**Expected.** Either the preview follows the Art-Net data (channel 5 dims the fire), or the help says the preview cannot receive in DMX512 mode.

**Actual.** The listener is never started, channel 5 stays 0 and the output stays dark whatever is sent. The outcome text and the preview text both say the node listens for Art-Net.

**Why.** dmxNetworkProtocol returns null for DMX512 (src/state/peripherals/dmxTransceiver.ts lines 93-95). DmxInputBody's effect returns early when protocol is null and never calls configure (src/components/Canvas/bodies/DmxInputBody.tsx lines 43-50). DmxInputBody is the only caller of the DMX store's configure, which is the only path to startArtnetListener. The evaluator only reads the store snapshot, so it stays blank.

**Verifier.** HelpModal/reference/hardware.ts:135-148 says the preview listens for Art-Net in DMX512 mode and tells the user to send universe 1 to try it. DmxInputBody.tsx:43 returns before configure when the protocol is null, and that is the only call site of the DMX listener. Severity lowered: it is wrong help text, and switching the node to Art-Net works around it.

<details><summary>Failing test</summary>

~~~~tsx
// @vitest-environment jsdom
import { render } from '@testing-library/react'
import DmxInputBody from '../../../src/components/Canvas/bodies/DmxInputBody'
import { useGraphStore } from '../../../src/state/graphStore'
import { useDmxStore } from '../../../src/state/peripherals/dmxStore'
import { liveExampleForNode } from '../../../src/components/HelpModal/liveExamples'
import { NODE_LIBRARY } from '../../../src/state/nodeLibrary'

it('the DMX Transceiver help matches what the DMX512 preview does', () => {
  const configure = vi.fn(async () => {})
  useDmxStore.setState({ configure })
  useGraphStore.setState({ trusted: true, activeGraphId: 'root', nodes: [{ id: 'd', type: 'studioNode', position: { x: 0, y: 0 },
    data: { label: 'DMX', nodeType: 'DMXInput', category: 'input', properties: { inputMode: 'DMX512', universe: 1 }, inputs: [], outputs: [] } }] as never })
  render(<DmxInputBody nodeId="d" />)
  expect(configure).not.toHaveBeenCalled() // no listener is ever opened in DMX512 mode
  const example = liveExampleForNode(NODE_LIBRARY.find((n) => n.type === 'DmxTransceiver')!)
  expect(example.previewDescription).not.toMatch(/preview listens for Art-Net/i)
})
~~~~

</details>

### S07-04

**Temperature Probe example turns cool water teal then violet although the help says it stays ocean-blue**

- Severity: low
- Verdict: confirmed
- Location: `src/components/HelpModal/reference/input.ts:512-518`

**Trigger.** Help, Temperature Probe, Try it live. At the default preview reading of 22 °C, then drag the probe's temperature slider down to about 8 °C.

**Expected.** Below 24 °C the hue shift is 0 and the Pacifica ocean palette stays blue, as the explanation says ('cool water stays ocean-blue').

**Actual.** Map Range is not clamped, so 22 °C gives a shift of -40.5° (blue drifts to teal) and 8 °C gives -324° (equivalent to +36°, blue turns violet). Around 10 °C the shift is -283° (+77°), purple.

**Why.** MapRange defaults to clampOutput false (src/nodes/math/definitions.ts line 72) and the example does not set it. With inMin 24, inMax 32, outMin 0 and outMax 162, every reading below 24 extrapolates at 20.25° per degree. temperaturePreviewDefault is 22 °C, and HueShift adds the negative value to each pixel's hue. The firmware uses the same mapping, so a cold tank also shows warning-like colours.

**Verifier.** HelpModal/reference/input.ts:512-517 wires an unclamped Map Range (clampOutput defaults to false, nodes/math/definitions.ts:72) into Hue Shift, so 22 C gives a negative shift that HueShift wraps (nodes/composite/evaluate.ts:463-483). The test shows the frame mean moving from blue [87,189,238] to teal-green [87,238,162] at the default reading, against the help's 'calm blue waves'.

**Lead read (sample):** accepted on the verifier's test; help example wiring not re-traced by me beyond the cited lines.

<details><summary>Failing test</summary>

~~~~tsx
import { evaluateGraph } from '../../../src/state/graphEvaluator'
import { NODE_LIBRARY, libraryDefaults } from '../../../src/state/nodeLibrary'
import { liveExampleForNode } from '../../../src/components/HelpModal/liveExamples'

it('the Temperature Probe example keeps 22 C water un-shifted', () => {
  const example = liveExampleForNode(NODE_LIBRARY.find((n) => n.type === 'TemperatureInput')!)
  const nodes = example.nodes.map((n) => {
    const d = NODE_LIBRARY.find((e) => e.type === n.type)!
    return { id: n.key, type: 'studioNode', position: { x: 0, y: 0 }, data: { label: d.label, nodeType: n.type, category: d.category,
      properties: { ...libraryDefaults(n.type), ...n.properties }, inputs: d.inputs, outputs: d.outputs } }
  }) as never[]
  const edges = example.edges.map((e, i) => ({ id: `e${i}`, ...e })) as never[]
  const unshifted = (edges as Array<{ targetHandle: string }>).filter((e) => e.targetHandle !== 'hueShift') as never[]
  const mean = (f: any) => { const px = f.flat(); return ['r', 'g', 'b'].map((k) => Math.round(px.reduce((s: number, p: any) => s + p[k], 0) / px.length)) }
  const shown = evaluateGraph(nodes, edges, 100, 16, 16) as any
  const cool = evaluateGraph(nodes, unshifted, 100, 16, 16) as any
  console.log('shown', mean(shown), 'unshifted', mean(cool))
  expect(mean(shown)).toEqual(mean(cool))
})
~~~~

</details>

### S08-06

**Workspace tab flash never clears if the active tab changes within 1.8 seconds**

- Severity: low
- Verdict: confirmed
- Location: `src/components/Layout/WorkspaceTabs.tsx:66-75`

**Trigger.** Add a part on Hardware so another tab flashes, then switch workspace tabs within 1.8 seconds.

**Expected.** The flash and its screen-reader 'updated' text end after 1.8 seconds.

**Actual.** The flash set is never cleared. The tab keeps the flash class and 'updated' text, stays permanently highlighted under reduced motion, and does not replay the animation on the next change.

**Why.** The effect depends on signals and active, so changing active runs the cleanup that cancels the timeout. The new run finds no changed tabs and returns early without resetting flash or starting a new timer.

**Verifier.** WorkspaceTabs.tsx:66-74 depends on [signals, active]; a tab change runs the cleanup that clears the 1.8 s timer, and the rerun returns early because no counts changed. Nothing else clears the flash set, so the tabs keep the class and 'updated' text until another part or node count change.

<details><summary>Failing test</summary>

~~~~tsx
// @vitest-environment jsdom
import { act, render } from '@testing-library/react'
import WorkspaceTabs from '../../../src/components/Layout/WorkspaceTabs'
import { useGraphStore } from '../../../src/state/graphStore'
import { useUiStore } from '../../../src/state/uiStore'

it('ends the flash after 1.8 s even if the tab changes first', () => {
  vi.useFakeTimers()
  useUiStore.setState({ workspaceMode: 'hardware' })
  useGraphStore.setState({ nodes: [], edges: [], graphData: {}, activeGraphId: 'root' })
  const { container } = render(<WorkspaceTabs />)
  act(() => {
    useGraphStore.setState({ nodes: [{ id: 'm', type: 'studioNode', position: { x: 0, y: 0 },
      data: { label: 'Mic', nodeType: 'MicInput', category: 'input', properties: {}, inputs: [], outputs: [] } }] as never })
  })
  expect(container.textContent).toContain('updated')
  act(() => { vi.advanceTimersByTime(500) })
  act(() => { useUiStore.setState({ workspaceMode: 'upload' }) })
  act(() => { vi.advanceTimersByTime(10_000) })
  expect(container.textContent).not.toContain('updated')
  vi.useRealTimers()
})
~~~~

</details>

### S08-07

**Pattern collection picker moves focus from the search box to the close button**

- Severity: low
- Verdict: confirmed
- Location: `src/components/PatternCollection/PatternCollectionPicker.tsx:424-432`

**Trigger.** Open Add patterns to collection and start typing.

**Expected.** The search field, which declares autoFocus, holds focus.

**Actual.** useModalFocus focuses the first focusable element, the header close button, just after mount. Typed text goes nowhere, and Space or Enter closes the dialog.

**Why.** The picker calls useModalFocus(close) without an initialFocus option. The close button precedes the search input in document order, so the delayed focus call overrides autoFocus. A hook for choosing initial focus exists and is not used here.

**Verifier.** useModalFocus focuses the first focusable element on a zero-delay timer (hooks/useModalFocus.ts) unless initialFocus is given, which runs after React's autoFocus on the search input (PatternCollectionPicker.tsx:450). The test finds focus on the header close button.

**Lead read (sample):** holds. The search input has autoFocus (PatternCollectionPicker.tsx:431) and the dialog passes no initialFocus.

<details><summary>Failing test</summary>

~~~~tsx
// @vitest-environment jsdom
import { act, render } from '@testing-library/react'
import PatternCollectionPicker from '../../../src/components/PatternCollection/PatternCollectionPicker'

it('keeps focus in the search box after opening', async () => {
  vi.useFakeTimers()
  const props = { nodeId: 'x', selectedIds: [], selected: [], onClose: () => {}, onAdd: () => {}, onApply: () => {}, onConfirm: () => {} }
  const { getByLabelText } = render(<PatternCollectionPicker {...(props as any)} />)
  act(() => { vi.advanceTimersByTime(20) })
  expect(document.activeElement).toBe(getByLabelText('Search patterns'))
  vi.useRealTimers()
})
~~~~

</details>

### S05-09

**GIF exported at 30 fps plays about 11 percent fast (15 fps plays slow)**

- Severity: low
- Verdict: confirmed
- Location: `src/components/Preview/RecordPopup.tsx:212-212`

**Trigger.** Export a 6 s GIF at the default 30 fps.

**Expected.** The clip lasts 6 s, or the dialog states the real timing.

**Actual.** Every frame gets a 3 cs delay, so 180 frames last 5.4 s; at 15 fps (7 cs) the clip runs about 5 percent long. The dialog mentions rounding only for fps above 50, which is not offered.

**Why.** `delayCs: Math.round(100 / fps)` is applied uniformly to all frames. GIF delays are whole centiseconds, and the error is not spread across frames. FPS_CHOICES includes 15 and 30.

**Verifier.** RecordPopup.tsx:212 passes delayCs = Math.round(100 / fps), and the encoder writes that same whole value on every frame (gifEncoder.ts:169). At the default 30 fps a 6 s export is 180 frames of 3 cs, 5.4 s; at 15 fps, 7 cs makes it run about 5 percent long.

<details><summary>Failing test</summary>

~~~~tsx
// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'

const calls: { delayCs: number; frameCount: number }[] = []
vi.mock('../../../src/components/Preview/recordRenderer', () => ({
  createRecordRenderer: () => ({ render: (bytes: Uint8ClampedArray) => bytes, dispose: () => {} }),
}))
vi.mock('../../../src/components/Preview/recordCapture', async (importActual) => ({
  ...(await importActual<typeof import('../../../src/components/Preview/recordCapture')>()),
  captureSequence: async (o: { fps: number; durationSec: number }) =>
    Array.from({ length: Math.round(o.fps * o.durationSec) }, () => new Uint8ClampedArray(3)),
}))
vi.mock('../../../src/utils/gifWorkerClient', () => ({
  encodeGifInWorker: async (o: { delayCs: number; frameCount: number }) => { calls.push(o); return null },
}))

import RecordPopup from '../../../src/components/Preview/RecordPopup'
import { GifEncoder } from '../../../src/utils/gifEncoder'

afterEach(cleanup)

describe('S05-09', () => {
  it('a default 6 s 30 fps GIF lasts 6 s', async () => {
    render(<RecordPopup onClose={() => {}} />)
    fireEvent.click(screen.getByRole('button', { name: /^(Export|Record|Save|Download)/ }))
    await waitFor(() => expect(calls.length).toBe(1))
    const { delayCs, frameCount } = calls[0]
    expect(frameCount).toBe(180)
    expect(typeof GifEncoder).toBe('function')
    expect((Math.max(2, Math.round(delayCs)) * frameCount) / 100).toBeCloseTo(6, 1)
  })
})
~~~~

</details>

### R06-04

**Pinout button does nothing for a custom board that is not the primary board**

- Severity: low
- Verdict: confirmed
- Location: `src/components/Upload/BoardPinoutPopup.tsx:45-50`

**Trigger.** Add a second board, set it to a custom board, then click 'View board pinout' in that board's settings.

**Expected.** The pinout of Board 2's custom board opens.

**Actual.** The popup resolves only the primary board's profile. The id 'custom:...' does not match it and is not in the stock catalogue, so the popup returns null and nothing appears.

**Why.** BoardNodeBody calls openPinout with the profile id of its own board. BoardPinoutPopup looks up custom profiles solely through selectedPhysicalBoardProfile(rootGraphNodes), which is the first Board node.

**Verifier.** BoardPinoutPopup.tsx:45 resolves the custom board only from rootGraphNodes, so only the first Board node is seen, and line 50 falls back to the stock catalogue, which has no custom: id. BoardNodeBody.tsx:185 passes the clicked board's own profile id, so a second board's custom pinout renders nothing. No guard or later step repairs it.

<details><summary>Failing test</summary>

~~~~tsx
// @vitest-environment jsdom
import { it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import BoardPinoutPopup from '../../../src/components/Upload/BoardPinoutPopup'
import { useGraphStore } from '../../../src/state/graphStore'
import { useUploadStore } from '../../../src/state/upload/uploadStore'
import { resolveBoardSelection } from '../../../src/build/boards/boardProfiles'
import { CUSTOM_BOARD_PROFILE_ID } from '../../../src/build/boards/customBoard'

const customBoard = {
  version: 1, id: 'board-a', name: 'Bench board', referenceProfileId: 'esp32-generic-devkit-38pin',
  controllerPower: 'usb', defaultI2c: { mode: 'inherit' },
  leftPins: [{ id: 's1', role: 'supply', voltage: 3.3, direction: 'output' }, { id: 's2', role: 'gpio', gpio: 16, enabled: true },
    { id: 's3', role: 'gpio', gpio: 17, enabled: true }, { id: 's4', role: 'ground' }],
  rightPins: [{ id: 's5', role: 'supply', voltage: 5, direction: 'input' }, { id: 's6', role: 'gpio', gpio: 4, enabled: true }, { id: 's7', role: 'ground' }],
}
const node = (id: string, properties: Record<string, unknown>) => ({
  id, type: 'studioNode', position: { x: 0, y: 0 },
  data: { label: 'Board', nodeType: 'Board', category: 'output', properties, inputs: [], outputs: [] },
})

it('shows the pinout of a second board that is a custom board', () => {
  const second = { profileId: CUSTOM_BOARD_PROFILE_ID, customBoard }
  const profile = resolveBoardSelection(second).profile!
  expect(profile).toBeTruthy()
  useGraphStore.setState({
    nodes: [node('b1', { profileId: 'generic-esp32-s3-n16r8-44pin-dual-usbc' }), node('b2', second)] as never[],
    edges: [], graphData: {}, activeGraphId: 'root',
  })
  useUploadStore.setState({ pinoutProfileId: profile.id })
  render(<BoardPinoutPopup />)
  expect(screen.queryByRole('dialog')).not.toBeNull()
})
~~~~

</details>

### S06-07

**View Code's Download button exports the .ino while Export is blocked by graph errors**

- Severity: low
- Verdict: confirmed
- Location: `src/components/Upload/CodeViewPopup.tsx:69-71`

**Trigger.** A graph with an LED output and a deploy blocker such as a pin conflict. Export .ino is disabled; open View Code and press Download.

**Expected.** The export is refused, as the deploy blocker list covers build, flash and export.

**Actual.** The .ino for the blocked design is downloaded.

**Why.** Export .ino is disabled when blockingErrors is non-empty (MatrixOutputDeployPopup.tsx line 1078). View Code is disabled only for missing output or display-image problems (line 1117), and its Download calls exportIno(code) with only a !code check.

**Verifier.** CodeViewPopup.tsx:67 disables Download only when there is no code, while Export .ino is disabled on blockingErrors (MatrixOutputDeployPopup.tsx:1078) and View Code is not (line 1117). The validation pattern says the deploy blocker list stops export. With a real pin conflict, Download stays enabled.

<details><summary>Failing test</summary>

~~~~tsx
// @vitest-environment jsdom
import { it, expect, vi } from 'vitest'
import { render, waitFor } from '@testing-library/react'
import MatrixOutputDeployPopup from '../../../src/components/Upload/MatrixOutputDeployPopup'
import { useGraphStore } from '../../../src/state/graphStore'
import { useUploadStore } from '../../../src/state/upload/uploadStore'

const node = (id: string, nodeType: string, category: string, properties: Record<string, unknown>) => ({
  id, type: 'studioNode', position: { x: 0, y: 0 },
  data: { label: nodeType, nodeType, category, properties, inputs: [], outputs: [] },
})

it('does not offer Download in the code view while export is blocked', async () => {
  useGraphStore.setState({
    nodes: [
      node('solid', 'SolidColor', 'pattern', {}),
      node('matrix', 'MatrixOutput', 'output', { width: 16, height: 16, chipset: 'WS2812B', colorOrder: 'GRB', dataPin: 5 }),
      node('button', 'TouchButtonInput', 'input', { pin: 5 }),
    ] as never[],
    edges: [{ id: 'e', source: 'solid', sourceHandle: 'frame', target: 'matrix', targetHandle: 'frame' }] as never[],
    graphData: {}, graphs: { root: { id: 'root', name: 'Main' } }, activeGraphId: 'root', displayDocuments: {}, trusted: true,
  })
  useUploadStore.setState({
    helper: null, installedCores: [], selectedFqbn: 'esp32:esp32:esp32s3', selectedPort: '', ports: [], portsScanned: true,
    busy: false, codeViewOpen: true, deployPopupOpen: true, refreshPorts: vi.fn(), exportIno: vi.fn(),
  })
  const view = render(<MatrixOutputDeployPopup />)
  const exportButton = view.getByRole('button', { name: /Export \.ino/ }) as HTMLButtonElement
  expect(exportButton.disabled).toBe(true)
  await waitFor(() => expect(view.getByRole('dialog', { name: 'Generated code' }).textContent).toMatch(/lines/), { timeout: 10000 })
  const download = view.getByRole('button', { name: 'Download' }) as HTMLButtonElement
  expect(download.disabled, exportButton.title).toBe(true)
})
~~~~

</details>

### S06-06

**Setup wizard and View Code can start an upload while a capacity check is running**

- Severity: low
- Verdict: confirmed
- Location: `src/components/Upload/MatrixOutputDeployPopup.tsx:1255-1255`

**Trigger.** Press Check capacity, then while it runs open View Code and press Upload, or open Setup and press Flash wiring test.

**Expected.** Anything that flashes the board waits for the capacity check or its Cancel (flashLocked, lines 333-335).

**Actual.** Both buttons are enabled and start a run, which queues behind the check for minutes with the app busy.

**Why.** CodeViewPopup's uploadDisabled is !canBuild \|\| !uploadReady \|\| busy and omits checkingCapacity. MatrixOutputSetupWizard.tsx lines 386 and 396 also check only busy. runUpload does not consult the capacity store.

**Verifier.** The code view's uploadDisabled (MatrixOutputDeployPopup.tsx:1255) and the wizard's flash button (MatrixOutputSetupWizard.tsx:386) check busy but not the capacity check, against the flashLocked rule at MatrixOutputDeployPopup.tsx:333-335. runUpload (uploadStore.ts:994-998) has no capacity guard either. The minutes-long queueing on the helper was not executed.

<details><summary>Failing test</summary>

~~~~tsx
// @vitest-environment jsdom
import { it, expect, vi, afterEach } from 'vitest'
import { cleanup, fireEvent, render, waitFor } from '@testing-library/react'
import MatrixOutputDeployPopup from '../../../src/components/Upload/MatrixOutputDeployPopup'
import MatrixOutputSetupWizard from '../../../src/components/Upload/MatrixOutputSetupWizard'
import { useGraphStore } from '../../../src/state/graphStore'
import { useUploadStore } from '../../../src/state/upload/uploadStore'
import { useCapacityStore } from '../../../src/state/upload/capacityStore'

const node = (id: string, nodeType: string, category: string, properties: Record<string, unknown>) => ({
  id, type: 'studioNode', position: { x: 0, y: 0 },
  data: { label: nodeType, nodeType, category, properties, inputs: [], outputs: [] },
})

function setup() {
  useGraphStore.setState({
    nodes: [
      node('solid', 'SolidColor', 'pattern', {}),
      node('matrix', 'MatrixOutput', 'output', { width: 16, height: 16, chipset: 'WS2812B', colorOrder: 'GRB', dataPin: 5 }),
    ] as never[],
    edges: [{ id: 'e', source: 'solid', sourceHandle: 'frame', target: 'matrix', targetHandle: 'frame' }] as never[],
    graphData: {}, graphs: { root: { id: 'root', name: 'Main' } }, activeGraphId: 'root', displayDocuments: {}, trusted: true,
  })
  useUploadStore.setState({
    helper: { ok: true, engine: 'fbuild', fbuild: true, arduinoCli: false }, installedCores: [],
    selectedFqbn: 'esp32:esp32:esp32s3', selectedPort: 'COM7', portsScanned: true,
    ports: [{ address: 'COM7', label: 'USB', protocol: 'serial', boards: [] }],
    busy: false, codeViewOpen: true, deployPopupOpen: true, setupWizardOpen: true, refreshPorts: vi.fn(), runUpload: vi.fn(),
  })
  useCapacityStore.setState({ status: 'checking', checkStartedAt: Date.now() })
}
afterEach(cleanup)

it('locks the code view Upload button during a capacity check', async () => {
  setup()
  const view = render(<MatrixOutputDeployPopup />)
  expect((view.getByRole('button', { name: /Flash Blink/ }) as HTMLButtonElement).disabled).toBe(true)
  const dialog = view.getByRole('dialog', { name: 'Generated code' })
  await waitFor(() => expect(dialog.textContent).toMatch(/lines/), { timeout: 10000 })
  const upload = Array.from(dialog.querySelectorAll('button')).find((b) => b.textContent === '↑ Upload') as HTMLButtonElement
  expect(upload.disabled).toBe(true)
})

it('locks the setup wizard wiring test during a capacity check', () => {
  setup()
  const view = render(<MatrixOutputSetupWizard />)
  fireEvent.click(view.getByRole('button', { name: 'Step 4: Upload' }))
  expect((view.getByRole('button', { name: /Flash wiring test/ }) as HTMLButtonElement).disabled).toBe(true)
})
~~~~

</details>

### R02-06

**Push transition leaves a black column or row on the board where the preview shows a pixel**

- Severity: low
- Verdict: confirmed
- Location: `src/nodes/show/codegen.ts:107-121`
- Also reported as: S20-06

**Trigger.** Transition node, type Push, direction right, T left at 0.5, on a canvas of odd width (for example 15 wide or a 61-LED string). Up and down behave the same with odd height.

**Expected.** Every pixel comes from A or B, as in the preview.

**Actual.** At the seam pixel (x = 7 for width 15) the firmware writes black, while the preview shows B[0].

**Why.** At x = 7 and tt = 0.5, bx = x - 7.5 = -0.5. JavaScript Math.round gives -0, which is in bounds, so evalPush (nodes/show/evaluate.ts lines 284-302) takes B. C roundf gives -1, and ax = roundf(14.5) = 15 is out of range, so the cleared black pixel stays. The show and player helper has the same expression (codegen/helpers/transitionHelperCpp.ts case 5), and zoom was already aligned with floorf(v+0.5) while push was not.

**Verifier.** The preview uses Math.round (src/nodes/show/evaluate.ts:284-297) while the firmware uses roundf (src/nodes/show/codegen.ts:110-113), which differ on negative halves. At 15 wide or high with T 0.5, the whole seam column or row is black on the board in all four directions.

**Lead read (sample):** holds. Math.round (show/evaluate.ts:289) and roundf (show/codegen.ts:110-113) differ on negative halves.

<details><summary>Failing test</summary>

~~~~tsx
import { describe, expect, it } from 'vitest'
import { generateCpp } from '../../../src/codegen/cppGenerator'
import { compositeTransition } from '../../../src/nodes/show/evaluate'
import { libraryDefaults, NODE_LIBRARY } from '../../../src/state/nodeLibrary'

function node(id: string, nodeType: string, properties: Record<string, unknown> = {}) {
  const d = NODE_LIBRARY.find((e) => e.type === nodeType)!
  return { id, type: 'studioNode', position: { x: 0, y: 0 }, data: { label: d.label, nodeType, category: d.category,
    properties: { ...libraryDefaults(nodeType), ...properties }, inputs: d.inputs, outputs: d.outputs } } as never
}
const edge = (s: string, sh: string, t: string, th: string) => ({ id: `${s}-${th}`, source: s, sourceHandle: sh, target: t, targetHandle: th }) as never
// C's roundf sends halves away from zero.
const roundf = (v: number) => Math.sign(v) * Math.floor(Math.abs(v) + 0.5)

describe.each(['right', 'left', 'up', 'down'])('R02-06 push %s at an odd size', (direction) => {
  it('takes every pixel from the same source in preview and firmware', () => {
    const cpp = generateCpp([
      node('a', 'SolidColor'), node('b', 'SolidColor'), node('tr', 'Transition', { transitionType: 'push', direction, t: 0.5 }),
      node('out', 'MatrixOutput', { width: 15, height: 15 }),
    ], [edge('a', 'frame', 'tr', 'a'), edge('b', 'frame', 'tr', 'b'), edge('tr', 'frame', 'out', 'frame')])
    const line = cpp.split('\n').find((l) => l.includes('int _ax='))!
    // Run the emitted remap with C rounding.
    const body = line.trim().replace(/\bint /g, 'let ').replace(/\(let\)/g, '').replace(/\(int\)/g, '').replace(/(\d)f\b/g, '$1')
    const remap = new Function('_x', '_y', '_tt', 'WIDTH', 'HEIGHT', 'roundf', `${body} return [_ax,_ay,_bx,_by]`)
    const W = 15, H = 15
    const a = Array.from({ length: H }, () => Array.from({ length: W }, () => ({ r: 1, g: 0, b: 0 })))
    const b = Array.from({ length: H }, () => Array.from({ length: W }, () => ({ r: 0, g: 1, b: 0 })))
    const preview = compositeTransition('push', a, b, 0.5, W, H, { dir: direction })
    const inside = (x: number, y: number) => x >= 0 && x < W && y >= 0 && y < H
    const differences: string[] = []
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const [ax, ay, bx, by] = remap(x, y, 0.5, W, H, roundf)
      const board = inside(bx, by) ? 'B' : inside(ax, ay) ? 'A' : 'black'
      const p = preview[y][x]
      const shown = p.g ? 'B' : p.r ? 'A' : 'black'
      if (board !== shown) differences.push(`(${x},${y}) preview ${shown} board ${board}`)
    }
    expect(differences).toEqual([])
  })
})
~~~~

</details>

### S20-07

**Dolly transition shows incoming frame's centre pixel at T=0 in firmware**

- Severity: low
- Verdict: confirmed
- Location: `src/nodes/show/codegen.ts:210-223`

**Trigger.** Transition of type dolly on an odd by odd matrix such as 15x15 with T = 0.

**Expected.** The frame is exactly A, as in the preview.

**Actual.** The firmware arm has no t &lt;= 0 guard. At the centre pixel the offsets are zero, so the hugely scaled B coordinate is still in bounds and B's centre pixel is blended in, while evalDolly returns A for tt &lt;= 0.

**Why.** With T=0 the scale for B is clamped to 1e-4, making the zoom factor 1e4. Any non-zero offset goes out of bounds but the exact centre does not. The preview has an explicit early return, so the two differ at a resting transition.

**Verifier.** evalDolly returns A when tt &lt;= 0 (src/nodes/show/evaluate.ts, inside evalDolly from line 475), but the emitted arm (src/nodes/show/codegen.ts:210-223) has no such guard. On an odd by odd matrix the centre offset is zero, so the B coordinate stays in bounds despite zb=10000 and B is drawn there at about 45% shade. The test runs the emitted arithmetic by hand, not a compiled sketch.

<details><summary>Failing test</summary>

~~~~tsx
import { describe, expect, it } from 'vitest'
import { generateCpp } from '../../../src/codegen/cppGenerator'
import { compositeTransition } from '../../../src/nodes/show/evaluate'
import { libraryDefaults, NODE_LIBRARY } from '../../../src/state/nodeLibrary'

function node(id: string, nodeType: string, properties: Record<string, unknown> = {}) {
  const d = NODE_LIBRARY.find((e) => e.type === nodeType)!
  return { id, type: 'studioNode', position: { x: 0, y: 0 }, data: { label: d.label, nodeType, category: d.category,
    properties: { ...libraryDefaults(nodeType), ...properties }, inputs: d.inputs, outputs: d.outputs } } as never
}
const edge = (s: string, sh: string, t: string, th: string) => ({ id: `${s}-${th}`, source: s, sourceHandle: sh, target: t, targetHandle: th }) as never

describe('S20-07 dolly at T=0', () => {
  it('shows A at the centre of an odd matrix, as the preview does', () => {
    const W = 15, H = 15
    const solid = (r: number, g: number) => Array.from({ length: H }, () => Array.from({ length: W }, () => ({ r, g, b: 0 })))
    expect(compositeTransition('dolly', solid(255, 0), solid(0, 255), 0, W, H)[7][7]).toEqual({ r: 255, g: 0, b: 0 })

    const cpp = generateCpp([
      node('a', 'SolidColor'), node('b', 'SolidColor'), node('tr', 'Transition', { transitionType: 'dolly', t: 0 }),
      node('out', 'MatrixOutput', { width: W, height: H }),
    ], [edge('a', 'frame', 'tr', 'a'), edge('b', 'frame', 'tr', 'b'), edge('tr', 'frame', 'out', 'frame')])
    const arm = cpp.slice(cpp.indexOf('float _cv=_tt*_tt') - 200, cpp.indexOf('_sampleShaded(', cpp.indexOf('float _cv=_tt*_tt')) + 600)
    console.log(arm)
    const guarded = /_tt\s*<=?\s*0/.test(arm)
    // The emitted arithmetic at the centre pixel.
    const tt = 0, cv = Math.max(1e-4, tt * tt), zb = 1 / cv
    const fbx = (7 + 0.5 - W * 0.5) * zb + W * 0.5 - 0.5
    const fby = (7 + 0.5 - H * 0.5) * zb + H * 0.5 - 0.5
    const samplesB = fbx >= -0.5 && fbx < W - 0.5 && fby >= -0.5 && fby < H - 0.5
    expect(samplesB && !guarded).toBe(false)
  })
})
~~~~

</details>

### R01-04

**TempoClock preview never takes a tapped tempo when Tap and Sync rise in the same frame, while the board does**

- Severity: low
- Verdict: confirmed
- Location: `src/nodes/signal/evaluate.ts:249-250`

**Trigger.** One Button (or one bool source) wired to both Tap and Sync of a TempoClock, pressed twice 0.5 s apart.

**Expected.** Tapped tempo 120 BPM in both preview and firmware.

**Actual.** The preview calls registerPulse twice in one frame; the second call sees a zero interval, falls in the out-of-range branch and sets tappedBpm to null, so the preview stays on the BPM property. The sketch ORs both edges into one pulse and switches to 120 BPM.

**Why.** registerPulse stores lastPulseT=t, so a second call at the same t measures interval 0. signalControlCpp.ts clockCpp builds a single _pulseNow from (tap edge) \|\| (sync edge). The two sides therefore diverge whenever both edges coincide.

**Verifier.** The preview calls registerPulse once per input (src/nodes/signal/evaluate.ts:249-250); the second call in a frame sees a zero interval and nulls tappedBpm (:241). The sketch ORs both edges into one pulse (src/codegen/signalControlCpp.ts:282). With pulses 1 s apart the preview reads 120 instead of 60.

**Lead read (sample):** holds. signal/evaluate.ts:249-250 calls registerPulse twice in one frame; the second sees interval 0 and nulls tappedBpm at :242.

<details><summary>Failing test</summary>

~~~~tsx
import { describe, expect, it } from 'vitest'
import { evaluateGraphFull, resetEvaluatorState } from '../../../src/state/graphEvaluator'
import { generateCpp } from '../../../src/codegen/cppGenerator'
import { NODE_LIBRARY, libraryDefaults } from '../../../src/state/nodeLibrary'

function node(id: string, type: string, properties: Record<string, unknown> = {}) {
  const d = NODE_LIBRARY.find((e) => e.type === type)!
  return { id, type: 'studioNode', position: { x: 0, y: 0 }, data: { label: type, nodeType: type, category: d.category,
    properties: { ...libraryDefaults(type), ...properties }, inputs: d.inputs, outputs: d.outputs } } as never
}
const edge = (s: string, sh: string, t: string, th: string) => ({ id: `${s}-${t}-${th}`, source: s, sourceHandle: sh, target: t, targetHandle: th }) as never

describe('R01-04 one source on Tap and Sync', () => {
  it('takes the tapped tempo, as the sketch ORs the two edges', () => {
    resetEvaluatorState()
    const edges = [edge('c', 'result', 'tc', 'tap'), edge('c', 'result', 'tc', 'sync')]
    let bpm = 0
    for (let tick = 0; tick <= 90; tick++) {
      const down = (tick >= 10 && tick < 15) || (tick >= 70 && tick < 75)   // 1 s apart: 60 BPM
      const nodes = [node('c', 'Compare', { a: down ? 1 : 0, b: 0.5 }), node('tc', 'TempoClock', { bpm: 120 })]
      bpm = Number(evaluateGraphFull(nodes, edges, tick, 8, 8, {}, true, true, '', null, tick).outputs.get('tc')?.bpm)
    }
    expect(bpm).toBeCloseTo(60, 0)
  })
})
~~~~

</details>

### S15-05

**Debug says a potentiometer or sensor on an external ADC channel has no pin assigned**

- Severity: low
- Verdict: confirmed
- Location: `src/state/debug/profiles/controls.ts:272-275`

**Trigger.** A Potentiometer (or analog sensor or joystick) whose pin is a channel on an ADC expander, e.g. pin = {part: adcNodeId, pin: 0}; open Debug this part.

**Expected.** The Debug node names the ADC channel, or says the diagnostic cannot test a part behind an external ADC.

**Actual.** Run diagnostic is disabled with 'This part has no pin assigned to test.', and the isolation and meter text tell the user to use 'its signal pin'.

**Why.** analogProbe does Number(ctx.props[pinKey]), which is NaN for a part-pin reference, so sketch returns null. debugRunBlocker maps any null sketch to the no-pin message. pinLabel likewise falls back to 'its signal pin' for the reference, although the part is assigned to a channel.

**Verifier.** analogProbe.sketch does Number(props.pin), which is NaN for an ADC channel reference {part,pin}, and returns null (src/state/debug/profiles/controls.ts, analogProbe), so debugRunBlocker reports 'This part has no pin assigned to test.' (debugRunStore.ts). PotInput pins on an external ADC are a supported assignment (src/state/peripherals/adcExpander.ts ADC_CONSUMERS).

<details><summary>Failing test</summary>

~~~~tsx
import { describe, expect, it } from 'vitest'
import { useGraphStore, type StudioNode } from '../../../src/state/graphStore'
import { NODE_LIBRARY, libraryDefaults } from '../../../src/state/nodeLibrary'
import { debugRunBlocker } from '../../../src/state/debug/debugRunStore'

function node(id: string, nodeType: string, properties: Record<string, unknown> = {}): StudioNode {
  const def = NODE_LIBRARY.find((entry) => entry.type === nodeType)
  return {
    id, type: 'studioNode', position: { x: 0, y: 0 },
    data: {
      label: def?.label ?? nodeType, nodeType, category: def?.category ?? 'input',
      properties: { ...libraryDefaults(nodeType), ...properties },
      inputs: def?.inputs ?? [], outputs: def?.outputs ?? [],
    },
  } as unknown as StudioNode
}

describe('S15-05 potentiometer on an external ADC', () => {
  it('is not reported as having no pin', () => {
    useGraphStore.getState().loadGraph([], [])
    useGraphStore.setState({
      trusted: true,
      nodes: [node('adc1', 'AdcExpander'), node('pot', 'PotInput', { pin: { part: 'adc1', pin: 0 } }), node('d', 'Debug', { targetPartId: 'pot' })],
      edges: [],
    })
    expect(debugRunBlocker('d')).not.toBe('This part has no pin assigned to test.')
  })
})
~~~~

</details>

### S12-06

**Closing the touch calibration wizard during its upload still opens the serial port afterwards and leaves it held**

- Severity: low
- Verdict: confirmed
- Location: `src/state/displays/touchCalibrationStore.ts:128-144`

**Trigger.** Open Calibrate touch, press Upload calibration sketch, then close the dialog (X, Cancel or Escape) while it still says Uploading, and let the upload finish.

**Expected.** A closed wizard does not open a serial connection, or releases it, as the cancel action's own contract says.

**Actual.** After the upload resolves, prepare calls startSerial although the session is null. The port stays connected with no wizard to release it, until something else stops it.

**Why.** cancel only calls stopSerial when session.sketchUploaded is true, which is still false during the upload. prepare does not re-read the session after awaiting runUpload. The following set() calls are guarded against a null session, but the startSerial call above them is not.

**Verifier.** cancel (touchCalibrationStore.ts:193-196) stops serial only when sketchUploaded, which is still false during the upload, and prepare (lines 127-144) calls startSerial after runUpload resolves without rechecking the session. The dialog's close controls are not disabled while preparing (TouchCalibrationBody.tsx:49). The impact is small because the next runUpload stops serial itself (uploadStore.ts:1020), but the port stays held until then or a manual disconnect.

<details><summary>Failing test</summary>

~~~~tsx
import { describe, expect, it, vi } from 'vitest'
import { useTouchCalibrationStore } from '../../../src/state/displays/touchCalibrationStore'
import { useGraphStore } from '../../../src/state/graphStore'
import { useUploadStore } from '../../../src/state/upload/uploadStore'
import { NODE_LIBRARY, libraryDefaults } from '../../../src/state/nodeLibrary'
import type { StudioNode } from '../../../src/state/graphStore'

function node(id: string, nodeType: string, properties: Record<string, unknown> = {}): StudioNode {
  const def = NODE_LIBRARY.find((e) => e.type === nodeType)
  return { id, type: 'studioNode', position: { x: 0, y: 0 }, data: { label: nodeType, nodeType, category: def?.category ?? 'output',
    properties: { ...libraryDefaults(nodeType), ...properties }, inputs: def?.inputs ?? [], outputs: def?.outputs ?? [] } } as StudioNode
}

describe('S12-06', () => {
  it('does not open serial after the wizard was closed mid-upload', async () => {
    useGraphStore.setState({ nodes: [
      node('tft', 'TransportDisplay', { partId: 'st7789v-xpt2046-touch-240x320' }),
      node('touch', 'TouchInput', { panelId: 'tft' }),
    ], edges: [] })
    let finish: (ok: boolean) => void = () => {}
    const runUpload = vi.fn(() => new Promise<boolean>((resolve) => { finish = resolve }))
    const startSerial = vi.fn(async () => {})
    useUploadStore.setState({ runUpload, startSerial })
    useTouchCalibrationStore.getState().start('touch')
    const pending = useTouchCalibrationStore.getState().prepare()
    expect(runUpload).toHaveBeenCalled()
    useTouchCalibrationStore.getState().cancel()
    finish(true)
    await pending
    expect(useTouchCalibrationStore.getState().session).toBeNull()
    expect(startSerial).not.toHaveBeenCalled()
  })
})
~~~~

</details>

### S12-05

**Fixed Transport button labels are cut to two letters on 128-wide panels and one letter on 80-wide ones**

- Severity: low
- Verdict: confirmed
- Location: `src/state/displays/transportDisplay.ts:727-748`

**Trigger.** A Music Player wired to a 128x160 or 128x128 colour panel with the Fixed Transport layout.

**Expected.** The three transport buttons carry readable labels, or the layout is refused for that glass.

**Actual.** Each button is about 33 px wide with a 29 px label field at scale 2, which holds two characters, so the labels are cut to their first two letters. On 80-wide glass only one letter shows.

**Why.** fixedTransportGeometry divides width minus margins and gaps by three and keeps bodyScale 2 at every size. tftTextCapacity(29, 2) is 2, and fitTftText slices without dots at that capacity. transportLayoutFits passes because every box has positive width and stays on the glass, so nothing warns.

**Verifier.** fixedTransportGeometry (transportDisplay.ts:725-748) uses the 240-pixel metrics on any rectangular glass, so the labels show PR/PL/NE at 128 wide and P/P/N at 80 wide. transportLayoutFits (lines 1286-1302) checks only that boxes are on the glass, so validation (busValidation.ts:560) does not refuse the layout.

<details><summary>Failing test</summary>

~~~~tsx
import { describe, expect, it } from 'vitest'
import { fixedTransportGeometry, transportLayoutFits } from '../../../src/state/displays/transportDisplay'
import { fitTftText } from '../../../src/state/displays/tftSurface'

describe('S12-05', () => {
  for (const [w, h] of [[128, 160], [128, 128], [80, 160]]) {
    it(`Fixed Transport on ${w}x${h} is refused or shows whole button labels`, () => {
      const g = fixedTransportGeometry(w, h)
      const shown = [['PREV', g.previous], ['PLAY', g.playPause], ['NEXT', g.next]] as const
      const cut = shown.map(([text, b]) => fitTftText(text, b.label.w, b.label.scale))
      if (transportLayoutFits('Fixed Transport', w, h)) expect(cut).toEqual(['PREV', 'PLAY', 'NEXT'])
    })
  }
})
~~~~

</details>

### S09-07

**Pasting a Pattern Collection that gets new group ids loses its per-pattern section tags, weights, energy and entry settings**

- Severity: low
- Verdict: confirmed
- Location: `src/state/graphGroups.ts:265-289`

**Trigger.** Copy a Pattern Collection with section tags or weights. Load another project that already uses those group ids with different content (for example a Save As copy where one of those patterns was edited), then paste.

**Expected.** The pasted collection keeps each pattern's tags, weights and profiles under the new ids.

**Actual.** patternIds point at the renamed groups while patternSections, patternWeights, patternEnergy and patternEntry remain keyed by the old ids, so the settings are ignored.

**Why.** installCarriedGroups renames colliding ids through uniqueGroupId and applies remapGroupRefs to the pasted nodes. remapGroupRefs rewrites only groupId and patternIds. The other four maps are keyed by group id.

**Verifier.** installCarriedGroups (src/state/graphGroups.ts:325-349) remaps through remapGroupRefs (graphGroups.ts:265-289), which rewrites only groupId and patternIds. Pasting through the store into a project that uses group-1 for other work leaves patternSections and the other per-pattern maps keyed by group-1 while patternIds names group-1-1.

<details><summary>Failing test</summary>

~~~~tsx
import { describe, it, expect } from 'vitest'
import { useGraphStore, ROOT_GRAPH_ID, type StudioNode } from '../../../src/state/graphStore'

const node = (id: string, nodeType: string, properties: Record<string, unknown> = {}) => ({
  id, type: 'studioNode', position: { x: 0, y: 0 },
  data: { label: nodeType, nodeType, category: 'pattern', properties, inputs: [], outputs: [] },
}) as unknown as StudioNode
const meta = (name: string) => ({ [ROOT_GRAPH_ID]: { id: ROOT_GRAPH_ID, name: 'Main' }, 'group-1': { id: 'group-1', name } })

describe('S09-07', () => {
  it('pasted collection keeps per-pattern settings under the new group id', () => {
    const store = () => useGraphStore.getState()
    store().loadGraph([node('c', 'PatternCollection', {
      patternIds: ['group-1'], patternSections: { 'group-1': ['chorus'] }, patternWeights: { 'group-1': 3 },
      patternEnergy: { 'group-1': ['high'] }, patternEntry: { 'group-1': 'resume' },
    })], [], {
      graphData: { 'group-1': { nodes: [node('fire', 'SolidColor')], edges: [] } },
      graphs: meta('Fire'), activeGraphId: ROOT_GRAPH_ID, trusted: true,
    })
    store().copyNode('c')
    store().loadGraph([node('g', 'Group', { groupId: 'group-1' })], [], {
      graphData: { 'group-1': { nodes: [node('own', 'Noise')], edges: [] } },
      graphs: meta('Mine'), activeGraphId: ROOT_GRAPH_ID, trusted: true,
    })
    store().pasteNode({ x: 0, y: 0 })
    const pasted = store().nodes.find((n) => n.data.nodeType === 'PatternCollection')!.data.properties as Record<string, Record<string, unknown>> & { patternIds: string[] }
    const [id] = pasted.patternIds
    expect(id).not.toBe('group-1')
    expect(Object.keys(pasted.patternSections)).toEqual([id])
    expect(Object.keys(pasted.patternWeights)).toEqual([id])
    expect(Object.keys(pasted.patternEnergy)).toEqual([id])
    expect(Object.keys(pasted.patternEntry)).toEqual([id])
  })
})
~~~~

</details>

### S09-06

**Removing a board leaves dead key and MIDI bindings for its deck pins, so the key cannot be bound again**

- Severity: low
- Verdict: confirmed
- Location: `src/state/graphStore.ts:1742-1749`

**Trigger.** Add Board 2 with an LED output, pin that output's brightness to the Control Deck, bind a key to nudge the pin, then remove Board 2.

**Expected.** Bindings for removed pins are dropped, as removeNodeCompletely does with withoutDeadBindings.

**Actual.** The pins go but the bindings stay and are saved. Nothing lists them, the key is refused as already bound, and a stale MIDI binding on the same control is matched ahead of a new one for another target.

**Why.** removeBoard uses the performanceDeck returned by removeNodeAndEdges, which filters only pins. It never calls withoutDeadBindings. normalizeDeckConfig does not prune bindings on load either.

**Verifier.** removeBoard (src/state/graphStore.ts around 1742-1749) uses removeNodeAndEdges, which filters only deck pins (graphNodeHelpers.ts:146-149), and never calls withoutDeadBindings. The key binding for a removed pin survives, and PerformanceDeck.tsx:88 then refuses that key as already bound.

<details><summary>Failing test</summary>

~~~~tsx
import { describe, it, expect } from 'vitest'
import { useGraphStore, ROOT_GRAPH_ID, type StudioNode } from '../../../src/state/graphStore'

const node = (id: string, nodeType: string, properties: Record<string, unknown> = {}) => ({
  id, type: 'studioNode', position: { x: 0, y: 0 },
  data: { label: nodeType, nodeType, category: 'hardware', properties, inputs: [], outputs: [] },
}) as unknown as StudioNode

describe('S09-06', () => {
  it('drops bindings for pins removed with a board', () => {
    const store = () => useGraphStore.getState()
    store().loadGraph([node('board-root', 'Board'), node('board-2', 'Board'), node('b', 'MatrixOutput', { boardId: 'board-2', brightness: 100 })], [], {
      graphData: {}, graphs: { [ROOT_GRAPH_ID]: { id: ROOT_GRAPH_ID, name: 'Main' } }, activeGraphId: ROOT_GRAPH_ID, trusted: true,
    })
    store().pinProperty('b', 'brightness')
    const pinId = store().performanceDeck.pins[0].id
    store().addKeyBinding({ combo: 'F7', action: { type: 'pinNudge', pinId, direction: 1 } as never })
    store().addMidiBinding({ message: 'cc', channel: 0, number: 1, target: { kind: 'pin', pinId } })
    store().removeBoard('board-2')
    expect(store().performanceDeck.pins).toHaveLength(0)
    expect(store().performanceDeck.keyBindings).toHaveLength(0)
    expect(store().performanceDeck.midiBindings).toHaveLength(0)
  })
})
~~~~

</details>

### S14-03

**Wiring and wire-time messages call an LED String, Ring or Corkscrew output "LED Matrix"**

- Severity: low
- Verdict: confirmed
- Location: `src/state/output/outputRouting.ts:152-152`

**Trigger.** Add two LED outputs, set both to form LED String with 60 and 30 LEDs, feed both from one frame on the same data pin, and read the parallel-wiring warning.

**Expected.** The message names each output by its form, for example LED String (60 LEDs).

**Actual.** It reads "LED Matrix (30 LEDs) and LED Matrix (60 LEDs) are wired in parallel ...".

**Why.** route.label is String(node.data.label ?? LED_OUTPUT_FORM_LABELS[form]), and data.label is always the library default 'LED Matrix' (the node definition's label, re-applied on load), so the form fallback is never reached. findMirroredOutputMismatches (utils/boardPinValidation.ts line 187) and the wire-time report (utils/wireTime.ts line 138) print route.label. The player-shows pattern document states titles must be resolved through nodeDisplayLabel for exactly this reason.

**Verifier.** outputRoutes prefers data.label over the form label (src/state/output/outputRouting.ts:152), and a canvas-added output keeps 'LED Matrix' when its form is changed to strip, while the node title follows the form via nodeDisplayLabel (src/state/nodeLibrary.ts:1012,1151-1155). The warning then calls LED Strings 'LED Matrix'.

<details><summary>Failing test</summary>

~~~~tsx
import { describe, expect, it } from 'vitest'
import type { StudioEdge, StudioNode } from '../../../src/state/graphStore'
import { NODE_LIBRARY, libraryDefaults } from '../../../src/state/nodeLibrary'
import { findMirroredOutputMismatches } from '../../../src/utils/boardPinValidation'

function node(id: string, nodeType: string, properties: Record<string, unknown> = {}): StudioNode {
  const def = NODE_LIBRARY.find((entry) => entry.type === nodeType)
  return {
    id, type: 'studioNode', position: { x: 0, y: 0 },
    data: {
      label: def?.label ?? nodeType, nodeType, category: def?.category ?? 'input',
      properties: { ...libraryDefaults(nodeType), ...properties },
      inputs: def?.inputs ?? [], outputs: def?.outputs ?? [],
    },
  } as unknown as StudioNode
}
const wire = (source: string, target: string) =>
  ({ id: `${source}-${target}`, source, sourceHandle: 'frame', target, targetHandle: 'frame' }) as StudioEdge

describe('S14-03 parallel-wiring warning', () => {
  it('names LED Strings by their form', () => {
    const nodes = [
      node('s', 'SolidColor'),
      node('a', 'MatrixOutput', { form: 'strip', ledCount: 60, dataPin: 5 }),
      node('b', 'MatrixOutput', { form: 'strip', ledCount: 30, dataPin: 5 }),
    ]
    const messages = findMirroredOutputMismatches(nodes, [wire('s', 'a'), wire('s', 'b')])
    expect(messages).toHaveLength(1)
    expect(messages[0]).not.toContain('LED Matrix')
  })
})
~~~~

</details>

### S13-03

**Web Remote page stops updating a slider after it is touched without changing value**

- Severity: low
- Verdict: confirmed
- Location: `src/state/peripherals/webRemotePage.ts:206-208`

**Trigger.** On the phone page (board or preview), press a Slider or Colour Picker thumb and release without moving it, or start a page scroll on it so the pointer is cancelled. Then change that control from a second phone.

**Expected.** The first phone catches up on its next poll.

**Actual.** The control stays frozen at its old value on the first phone while the status reads live, until the user later changes that slider.

**Why.** pointerdown sets busy[i] = 1, and apply() skips show() for any busy control. The only place busy[i] is cleared for a range input is its change event, which browsers do not fire when the value is unchanged. There is no pointerup, pointercancel or lostpointercapture handler for range inputs, unlike the press button.

**Verifier.** webRemotePage.ts:206 sets busy[i] on pointerdown and only the change handler (line 208) deletes it; there is no pointerup, pointercancel or blur release for range inputs, and apply() skips busy controls. A press with no value change, or a cancelled pointer, therefore freezes that slider or colour picker on this page until the user later changes it, while the status still reads live.

<details><summary>Failing test</summary>

~~~~tsx
import { JSDOM } from 'jsdom'
import { normalizeWebRemoteControls } from '../../../src/state/peripherals/webRemote'
import { webRemotePageHtml } from '../../../src/state/peripherals/webRemotePage'

const tick = () => new Promise((r) => setTimeout(r, 20))

async function run(release: 'pointerup' | 'pointercancel') {
  const controls = normalizeWebRemoteControls([{ id: 's', type: 'Slider', label: 'S', properties: { min: 0, max: 100, step: 1 } }])
  let state = [10]
  const dom = new JSDOM(webRemotePageHtml('R', controls), {
    url: 'http://board.local/', runScripts: 'dangerously',
    beforeParse(w) {
      (w as unknown as { fetch: unknown }).fetch = async () => ({ ok: true, json: async () => state })
    },
  })
  const w = dom.window
  await tick()
  const input = w.document.querySelector('input')!
  expect(input.value).toBe('10')
  input.dispatchEvent(new w.Event('pointerdown', { bubbles: true }))
  input.dispatchEvent(new w.Event(release, { bubbles: true }))
  state = [80]
  w.document.dispatchEvent(new w.Event('visibilitychange')) // triggers a poll
  await tick()
  const value = input.value
  w.close()
  return value
}

test('a slider pressed and released without moving keeps following the board', async () => {
  expect(await run('pointerup')).toBe('80')
})

test('a cancelled press (page scroll) keeps following the board', async () => {
  expect(await run('pointercancel')).toBe('80')
})
~~~~

</details>

### R05-03

**A Music Library track saved as 'audio not available' on another browser stays failed back on the machine that has the audio and analysis**

- Severity: low
- Verdict: confirmed
- Location: `src/state/player/musicStore.ts:376-380`

**Trigger.** In browser A add and analyse a track, so the save leaves the analysis in IndexedDB. Open the same Projects-folder project in browser B (or the desktop app), which has no audio, and make any edit so it saves. Return to A and reload.

**Expected.** A has the audio blob and the stored analysis, so the track loads as analysed.

**Actual.** The track shows status error with 'The audio file is not available in this browser', although the blob is present. The stored analysis is not rehydrated, and Retry re-analyses and regenerates the show.

**Why.** In B the missing blob turns the entry into status 'error', and persistedEntries writes that status (with analysis null) into the shared project. In A, analysedElsewhere only rehydrates entries whose status is 'done' (musicLibraryPersistence.ts:229-231), so the analysis stays null. The restore then finds the blob but keeps the saved status because of `entry.status === 'error' ? 'error' : ...`.

**Verifier.** Hydration runs only for status 'done' (src/state/player/musicLibraryPersistence.ts analysedElsewhere), and the restore keeps a saved 'error' even when the blob is present (src/state/player/musicStore.ts:376-380); hasCurrentAudio(null,null) is true, so it is not reset to pending. The test restores such an entry where audio and analysis both exist and it stays 'error'.

<details><summary>Failing test</summary>

~~~~tsx
import 'fake-indexeddb/auto'
import { describe, expect, it } from 'vitest'
import { useMusicStore } from '../../../src/state/player/musicStore'
import {
  captureMusicLibrary, restoreMusicLibrary, saveMusicFile, settleAnalysisWrites, waitForMusicLibraryRestore,
} from '../../../src/state/player/musicLibraryPersistence'

describe('R05-03 an entry saved as unavailable by another browser', () => {
  it('loads as analysed where the audio and analysis exist', async () => {
    const file = new File(['x'], 'song.mp3', { type: 'audio/mpeg' })
    await saveMusicFile('t1', file)
    const analysis = { channelLevels: [], spectrum: { data: '' } } as never
    useMusicStore.setState({ entries: [{ id: 't1', file, analysis, show: { events: [] } as never, status: 'done' }] })
    captureMusicLibrary()
    await settleAnalysisWrites()
    expect(captureMusicLibrary()[0].analysis).toBeNull()
    // What browser B saves: no audio there, so error, and it never had the analysis.
    restoreMusicLibrary([{
      id: 't1', name: 'song.mp3', type: 'audio/mpeg', size: 1, lastModified: 0, analysis: null, show: null,
      status: 'error', error: 'The audio file is not available in this browser. Add the track again to restore playback and export.',
    }])
    await waitForMusicLibraryRestore()
    const entry = useMusicStore.getState().entries[0]
    expect(entry.status).toBe('done')
    expect(entry.analysis).not.toBeNull()
  })
})
~~~~

</details>

### S14-02

**Control Deck accepts key bindings such as Shift+? that can never fire**

- Severity: low
- Verdict: confirmed
- Location: `src/state/player/performanceDeck.ts:388-404`

**Trigger.** In the Control Deck, start a key binding for Panic and press ? (Shift+/ on a US keyboard), or Shift+F1, Shift+F8 or Shift+F10.

**Expected.** The combination is refused as already bound, because the app's own shortcut takes it.

**Actual.** The deck reports Bound "Shift+?". Pressing it opens Help (or toggles the deck or stage mode) and Panic never fires.

**Why.** serializeKeyCombo adds Shift whenever shiftKey is set, so typing ? produces Shift+?, while RESERVED_COMBOS lists only the bare ?, F1, F8, F10 and Escape. App.tsx's keydown handler matches e.key === '?' / F1 / F8 / F10 regardless of modifiers and returns before looking up user bindings. The capture code in PerformanceDeck.tsx only refuses combos found in RESERVED_COMBOS or already bound.

**Verifier.** RESERVED_COMBOS lists only unshifted '?', F1, F8 and F10 (src/state/player/performanceDeck.ts:388-404), while src/App.tsx:752-769 handles those keys whatever Shift is doing and returns before user bindings are looked up. So Shift+? and the shifted F keys are accepted and never fire.

**Lead read (sample):** holds. RESERVED_COMBOS (performanceDeck.ts:388-404) lists only the unshifted keys.

<details><summary>Failing test</summary>

~~~~tsx
import { describe, expect, it } from 'vitest'
import { RESERVED_COMBOS, serializeKeyCombo } from '../../../src/state/player/performanceDeck'

// App.tsx takes '?', F1, F8 and F10 whatever Shift is doing, before user bindings.
describe('S14-02 shifted app shortcuts', () => {
  it.each(['?', 'F1', 'F8', 'F10'])('refuses Shift+%s', (key) => {
    const combo = serializeKeyCombo({ key, shiftKey: true, ctrlKey: false, metaKey: false, altKey: false })
    expect(RESERVED_COMBOS.has(combo)).toBe(true)
  })
})
~~~~

</details>

### S06-08

**Capacity reading stays 'waiting until you trust this project' after trust is given or another project is opened**

- Severity: low
- Verdict: confirmed
- Location: `src/state/upload/capacityStore.ts:167-169`

**Trigger.** Open an untrusted project that has a Formula or Code node and nothing buildable (no LED output or other sink), then trust it, or switch to a trusted empty project on the same board.

**Expected.** The capacity status becomes 'nothing-to-measure'.

**Actual.** It stays 'awaiting-trust', and the readiness Capacity reading keeps saying it is waiting for trust.

**Why.** With generate null the target key holds only preparing, preparationError and blockedByGraph, not awaitingTrust. Both targets therefore have the same key and toolchainReady, so setTarget returns early at line 206 without recomputing status.

**Verifier.** targetKey (capacityStore.ts:167-169) omits awaitingTrust, so with generate null the trusted target has the same key and setTarget returns early at line 206. CapacityWatcher does publish the changed flag, and with no custom displays nothing else in the key changes, so the status stays awaiting-trust.

<details><summary>Failing test</summary>

~~~~tsx
import { it, expect, vi } from 'vitest'

vi.mock('../../../src/utils/backendClient', () => ({ compileCheck: vi.fn(), cancelCompileCheck: vi.fn() }))
import { useCapacityStore } from '../../../src/state/upload/capacityStore'

it('leaves awaiting-trust once trust is given with nothing to build', () => {
  const base = { generate: null, inputKey: '', fqbn: 'esp32:esp32:esp32', toolchainReady: true, subject: 'sketch', preparing: false, preparationError: '', blockedByGraph: false } as const
  useCapacityStore.getState().setTarget({ ...base, awaitingTrust: true })
  expect(useCapacityStore.getState().status).toBe('awaiting-trust')
  useCapacityStore.getState().setTarget({ ...base, awaitingTrust: false })
  expect(useCapacityStore.getState().status).toBe('nothing-to-measure')
})
~~~~

</details>

### S26-08

**A first launch without python3-venv leaves a broken venv that start.sh never repairs, so uploading stays disabled**

- Severity: low
- Verdict: confirmed
- Location: `start.sh:72-92`

**Trigger.** Ubuntu or Debian without the python3-venv package: run ./start.sh (venv creation fails at ensurepip), install python3-venv, then run ./start.sh again.

**Expected.** The second run recreates the environment and installs the helper dependencies.

**Actual.** backend/.venv/bin/python already exists, so creation is skipped. .venv/bin/pip is missing, 'Helper install failed' is printed on every run, and the venv is still put first on PATH, so the helper is spawned from an interpreter without uvicorn.

**Why.** A failed `python3 -m venv` leaves bin/python behind without pip. The script's only test for a usable venv is `[ ! -x "$VENV/bin/python" ]` at line 72, and it neither removes the failed directory nor checks for pip. Lines 88-91 then fail and prepend the broken venv to PATH.

**Verifier.** start.sh:64-90 skips creation whenever .venv/bin/python is executable and never checks for pip, so a venv left by a failed ensurepip fails the install on every run and is still put first on PATH. The test runs start.sh against that state with stub tools and gets 'bin/pip: No such file or directory'; that Debian leaves bin/python behind is known venv behaviour, not reproduced here. Deleting backend/.venv works around it.

<details><summary>Failing test</summary>

~~~~python
import shutil
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
WORK = Path(__file__).resolve().parent / "S26-08-work"
BASH = r"C:\Espressif\tools\git\usr\bin\bash.exe"


def _script(path, body):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text("#!/usr/bin/env bash\n" + body + "\n", newline="\n")
    path.chmod(0o755)


def test_second_run_repairs_a_venv_left_without_pip():
    shutil.rmtree(WORK, ignore_errors=True)
    shutil.copy(ROOT / "start.sh", (WORK.mkdir(), WORK / "start.sh")[1])
    (WORK / "node_modules").mkdir()
    (WORK / "node_modules" / ".fls-installed-lock").write_text("x")
    (WORK / "package-lock.json").write_text("x")
    (WORK / "dist").mkdir()
    (WORK / "dist" / "index.html").write_text("x")
    (WORK / "backend").mkdir()
    (WORK / "backend" / "requirements.txt").write_text("uvicorn\n")
    (WORK / "backend" / "constraints.txt").write_text("\n")
    _script(WORK / "backend" / ".venv" / "bin" / "python", "exit 1")
    stubs = WORK / "stubs"
    _script(stubs / "node", '[ "$1" = -p ] && echo "24 0"; exit 0')
    _script(stubs / "npm", "exit 0")
    _script(stubs / "git", "exit 1")
    _script(stubs / "python3",
            'for d; do :; done\nmkdir -p "$d/bin"\n'
            'printf "#!/usr/bin/env bash\\nexit 0\\n" > "$d/bin/pip"\nchmod +x "$d/bin/pip"')
    run = subprocess.run(
        [BASH, "-c", 'export PATH="$PWD/stubs:/usr/bin:$PATH"; /usr/bin/bash ./start.sh'],
        cwd=WORK, capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=60)
    assert "Helper install failed" not in run.stdout, run.stdout + run.stderr
~~~~

</details>

### S26-04

**Set RTC resets the board as it opens the port, so the time command is sent into a rebooting board and fails**

- Severity: low (reported as medium)
- Verdict: plausible
- Location: `backend/firmware.py:1896-1898`

**Trigger.** An ESP32 board already running a Studio sketch with a DS3231, on Windows (auto-reset bridge or native USB-Serial/JTAG). Press the RTC set button.

**Expected.** The running sketch receives FLS_RTC_SET and answers FLS_RTC_OK.

**Actual.** serial.Serial(port, 115200, ...) opens with DTR and RTS asserted, and clearing DTR then RTS pulses reset. The command goes out 0.25 s later while the board boots (or sits in download mode on native USB), and the request returns 504 'upload the current sketch first'.

**Why.** This is the open-then-clear order that serial_monitor and _serial_send were changed to avoid, for the reason recorded in their comments. The only settle time is the 0.25 s sleep, and the command is written once and never retried. The user is then told to upload a sketch that is already on the board.

**Verifier.** firmware.py:1896-1898 opens the port with DTR/RTS asserted and clears them afterwards, unlike serial_monitor (firmware.py:1804-1824) and _serial_send, and the test records (True, True) at open. The reset is only supported for native USB, by the repo's own observation in those comments: beta-support-matrix.md:46 and :991 record /api/rtc/set working on a classic ESP32 DevKit with a UART bridge, so the bridge half of the claim is not borne out.

**Lead read (sample):** code order holds (firmware.py:1896-1898). The verifier itself found beta-support-matrix.md records RTC set working on a UART-bridge ESP32, so only the native-USB case stands, and that needs a board. Plausible, low.

<details><summary>Failing test</summary>

~~~~python
import sys
from pathlib import Path

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parents[3] / "backend"))

import firmware  # noqa: E402
import serial  # noqa: E402


class FakeSerial:
    instances = []

    def __init__(self, port=None, baud=None, timeout=0, write_timeout=None):
        self.port, self.baudrate = port, baud
        self.timeout, self.write_timeout = timeout, write_timeout
        self.dtr = self.rts = True
        self.at_open = None
        self.is_open = False
        type(self).instances.append(self)
        if port is not None:
            self.open()

    def open(self):
        self.is_open = True
        self.at_open = (self.dtr, self.rts)

    def reset_input_buffer(self):
        pass

    def write(self, data):
        pass

    def flush(self):
        pass

    def readline(self):
        return b"FLS_RTC_OK\n"

    def close(self):
        self.is_open = False


def test_rtc_set_opens_with_dtr_and_rts_clear(monkeypatch):
    FakeSerial.instances = []
    monkeypatch.setattr(serial, "Serial", FakeSerial)
    monkeypatch.setattr(firmware.time, "sleep", lambda _s: None)
    firmware.set_rtc_time({"port": "COM7", "dateTime": "2026-12-29 10:00:00"})
    assert FakeSerial.instances[0].at_open == (False, False)
~~~~

</details>

### S02-09

**Music Library will not re-add a song picked again with Browse after it was removed**

- Severity: low
- Verdict: plausible
- Location: `src/components/Canvas/bodies/MusicLibraryNodeBody.tsx:86-86`

**Trigger.** Add a song with the file dialog, remove it or clear the library, then choose the same file again in the dialog.

**Expected.** The song is added again.

**Actual.** Nothing happens, because no change event fires.

**Why.** The file input's value is never reset after handleFiles. Selecting the same file leaves the input value unchanged, so the browser does not dispatch change.

**Verifier.** The file input's onChange in MusicLibraryNodeBody.tsx:86 calls handleFiles and never clears event.target.value, unlike the SD Video and radio playlist inputs, and nothing remounts the input after a remove. The test models the browser rule that change fires only when the selection differs, so a real browser was not driven.

**Lead read (sample):** MusicLibraryNodeBody.tsx:86 never clears the input value, as stated. The test models the browser's change-event rule and did not drive a browser, so plausible.

<details><summary>Failing test</summary>

~~~~tsx
// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render } from '@testing-library/react'
import MusicLibraryNodeBody from '../../../src/components/Canvas/bodies/MusicLibraryNodeBody'
import { useMusicStore } from '../../../src/state/player/musicStore'

describe('choosing the same song twice', () => {
  afterEach(cleanup)

  it('adds it again (a file input only fires change when its selection changes)', () => {
    const addFiles = vi.fn()
    useMusicStore.setState({ entries: [], addFiles } as never)
    const { container } = render(<MusicLibraryNodeBody />)
    const input = container.querySelector('input[type="file"]') as HTMLInputElement
    const file = new File(['x'], 'a.mp3', { type: 'audio/mpeg' })

    // Browser model: change fires only if the pick differs from what the input
    // still holds; assigning value = '' empties it.
    let held = ''
    Object.defineProperty(input, 'value', { configurable: true, get: () => held, set: (v: string) => { held = v } })
    const pick = () => {
      if (held === 'C:\\fakepath\\a.mp3') return
      held = 'C:\\fakepath\\a.mp3'
      fireEvent.change(input, { target: { files: [file] } })
    }
    pick()
    pick()
    expect(addFiles).toHaveBeenCalledTimes(2)
  })
})
~~~~

</details>

### S01-07

**Custom Size popup is confined to the node instead of covering the screen**

- Severity: low
- Verdict: plausible
- Location: `src/components/Canvas/StudioNode.tsx:985-992`

**Trigger.** On an LED output, pick 'Custom...' from the matrix size list while the canvas is zoomed out, then click empty canvas outside the node.

**Expected.** A screen-wide modal at normal size that dims the app and closes on an outside click.

**Actual.** The dimmed backdrop covers only the node, the popup scales with canvas zoom, and a click outside the node does not close it.

**Why.** MatrixSizePopup is rendered inside the node without a portal. Its .overlay uses position: fixed, but React Flow positions each node with a CSS transform, which makes the node the containing block for fixed children. SegmentNetworkEditor avoids this with createPortal.

**Verifier.** MatrixSizePopup is rendered inline in the node's property row (StudioNode.tsx:985-992) with no portal, and its overlay is position: fixed (MatrixSizePopup.module.css:1-9). React Flow's node wrapper and viewport are CSS-transformed, so they become its containing block, and an outside click never reaches the overlay's onMouseDown; useModalFocus adds no outside-click close. jsdom has no layout, so this was not executed and needs a real browser.

### S08-05

**Reduced motion turns infinite animations into 1 ms flicker**

- Severity: low (reported as medium)
- Verdict: plausible
- Location: `src/themes/tokens.css:847-851`

**Trigger.** Turn on the app's reduced motion setting, or turn UI effects off (both set data-reduced-motion on the root), then press any Learn MIDI button in the Control Deck, or view the first-launch showcase play button without the OS reduced-motion preference.

**Expected.** Animations stop or settle on a static state.

**Actual.** Infinite animations keep repeating with a 1 ms period, so each frame samples a random phase. The Listening button's opacity (PerformanceDeck.module.css line 191) and the showcase play button's glow (beckon) flicker rapidly.

**Why.** The global rule shortens animation-duration to 1ms but leaves animation-iteration-count at infinite. Some components such as GlowEdge and HardwareLink add their own data-reduced-motion overrides, but .knobLearnActive and .play have none for this attribute. This produces flashing for users who asked for less motion.

**Verifier.** themes/tokens.css:847-851 sets animation-duration to 1ms without limiting iteration-count, and neither PerformanceDeck.module.css (.knobLearnActive, infinite pulse) nor FirstLaunchShowcase.module.css (beckon, OS media query only) has a data-reduced-motion override, unlike GlowEdge, StudioNode, HardwareLink and LEDPreview. App.tsx:229 sets the attribute on the root, so the trace holds. The visible flicker needs a real browser and was not executed.

## Areas with no findings

- Shipped content: bundled patterns, second half

Every other area has at least one finding above.

## Rejected

Recorded so a later audit does not raise them again.

- **S04-03: Button shelf card stays enabled on a full board and adds a button with pin -1** Adding a Button with no free pin is a documented contract: the comment on firstButtonBankRow (src/state/player/buttonBank.ts:71-77) says that with no pin free the row has none (-1) and reads unpressed until one is chosen, and hardwarePartActions.ts:147-152 handles that case on purpose. docs/architecture/hardware-model.md (Buttons and encoders) says a -1 row is never pressed in firmware and Graph Health reports it (boardPinValidation.ts:200-201, controlInputCpp.ts:110). One cosmetic leftover is real and could be filed on its own: HardwarePane.tsx:272-275 includes -1 in the pin list, so the bench caption reads 'GPIO -1'.
- **S15-04: A NaN or infinite palette position with a custom palette throws and stops the live preview** The described trigger cannot reach samplePalette with a non-finite number: COLOR_EVALUATORS is wrapped in finiteWireEvaluators (src/nodes/color/evaluate.ts:287, src/nodes/shared/finiteCpp.ts:85-93), so Palette Sampler T reads 0. The end-to-end test tmp/audit/tests/S15-04.test.ts passes, although samplePalette itself would throw on NaN when called directly. The other drawing tables are wrapped too, audio speed is clamped to 0 (src/nodes/audioReactive/audioSpeed.ts), and Custom Formula catches per pixel.
