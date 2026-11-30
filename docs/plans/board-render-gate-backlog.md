# Board render gate backlog (handoff)

Status: done 2026-11-30 · Written 2026-11-30

**Outcome.** All ten boards are rebuilt, measured and off the `UNMEASURED`
list, and both process gaps are closed. What a later reader should know:

- **nRF52840 DK.** Nordic publishes no dimensioned drawing, so the outline
  (63.5 x 132 mm), the place of the shield headers along the board and the
  mounting holes are measured on Nordic's pinout diagram against its own
  header pitch. The header pattern itself is the Arduino Uno Rev3 grid. The
  authored profile still says 63.5 x 101.6 mm; correct it when a published
  figure turns up.
- **CYD.** P3, CN1 and the microSD slot moved to the left edge and P1 was
  added, placed from a photograph of the back of the board. Its USB socket is
  still drawn centred and its buttons are not where the real board has them.
- **Nucleo-144.** Positions come from the printed dimensions of UM1974
  Figure 6 and the Arduino Uno V3 pattern; the manual is in the F429ZI
  board's `References`.
- **Pro Micro.** A board with no 3.3 V pad names no `v3v3` power anchor.
- **Generators.** `board_family_generator_v2.py` refuses a config that draws
  rails or holes with no `rail_source`. Every v2 build script now names one,
  checked against its source, except the Arduino Due: its rails are still the
  centred placeholder, it has no profile or render in the app, and it stays
  refused until it is rebuilt on the Mega's geometry.
- **Scripts ahead of their renders.** That check found wrong numbers, now
  corrected in the scripts but not yet re-rendered: the four Picos (rows
  18.24 mm, published 17.78), the Teensy 3.2, 4.0, 4.1 and LC (15.02 mm,
  published 15.24), the Feather M0, M4 and nRF52840 (20.26 to 20.40 mm,
  published 20.32) and the Leonardo, whose headers and holes were the centred
  placeholder and now follow the Uno drawing. Regenerating any of them moves
  its pads, so re-measure its `controllerGeometry.ts` entry in the same change.
- **Importer.** `import-board-assets.py` runs `measure-board-holes.py` itself.

The rest of this document is the brief as it was written.

The board render gates (`src/build/boards/__tests__/boardRenderGates.test.ts`,
commit `e33d5c395`) list ten boards that still fail, each with a reason. This
document is everything needed to clear them. **Done means each board's line
is deleted from `UNMEASURED` and the gate test, `tsc -b` and lint pass.** A
list entry that is no longer needed fails the test, so delete the line in the
same change that fixes the board.

Read first: the Build Diagram section of
[hardware and Build Diagram patterns](../development/patterns/hardware-and-build-diagram.md)
(the gates), and these rules, all of which apply to every board below:

- **No vendor CAD.** Model only from published dimensions, dimension drawings,
  pinout diagrams and product photographs. Never place parts from Eagle/KiCad
  board files or PCB layout prints (a layout print's *printed numbers* are fine;
  its drawing is not). Cite every source in the board's `Sources.md`.
- **Holes are real holes.** Every header pin and mounting hole shows the
  background through it. Both generators (`Tools/board_family_generator.py`,
  `Tools/board_family_generator_v2.py`) drill on save; do not add painted discs.
- **The authored profile is the truth.** `src/build/boards/boardProfiles.ts`
  pin maps were written from the makers' documents. When the render disagrees,
  fix the render, not the profile.
- **Shared checkout.** Other sessions edit the same files. Stage only your own
  hunks, check `git diff --cached --stat` before committing, and re-read the
  generators before editing them.

## The pipeline for one board

All Blender work lives in `C:\Users\User\Desktop\Blender Assets`.

1. Edit `Boards/<id>/build_<id>.py` (labels, `left_y`/`right_y` or
   `left_points`/`right_points`, `mounting_holes`) and, when the generator draws
   something wrong for that mode, its branch in the v1 or v2 generator.
2. Update `Boards/<id>/board.json` to match: `rails.<side>.labelsTopToBottom`,
   `gpioMap`, and `measuredPixelGeometry` / `camera` if the frame moves. The
   generator does **not** write `board.json`, and the labels gate reads it.
3. Generate: `cd "Boards/<id>"; blender -b --factory-startup --python build_<id>.py`
   (it prints `BOARD_RESULT` with every pad centre projected through the camera).
4. Light: `blender -b --factory-startup --python Scripts/normalize_hardware_lighting.py -- --apply-one Boards <id>`
5. Finals: `cd Scripts/board_rebuild; blender -b --factory-startup --python run_batch.py -- --stage finals --set all --force --only <ids>`
6. QA: `python -I qa_finals.py --only <ids>`; then `python -I promote.py --only <ids>`.
7. Import from the repo: `python scripts/assets/import-board-assets.py "<Blender Assets>/Boards" "<Blender Assets>/Parts"`.
   It re-encodes every board whose PNG changed, including other sessions'
   boards: restore any file that is not yours (`git checkout -- <path>`).
8. `python scripts/assets/measure-board-holes.py` (records the shipped holes).
9. Add the board's entry to `src/components/BuildDiagram/controllerGeometry.ts`
   from the `BOARD_RESULT` pad centres, or measure the shipped render's holes
   (`tmp/measure_rails.py` and `tmp/emit_entries.py` from the 2026-11-30
   session do this for two-rail boards: rails split by x, sorted top to bottom,
   scale from the 2.54 mm pitch; check whether the profile numbers a rail from
   the top or from the USB end).
10. Delete the board's `UNMEASURED` line and run
    `npx vitest run src/build/boards src/components/BuildDiagram`, `npx tsc -b`,
    `npm run -s lint`.

## The ten boards

### Remodel: render rails do not match the real pinout

For each, compare the render's `board.json` labels with the authored profile
(the 2026-11-30 check found 18-50% agreement), then rebuild the rails from the
published pinout, the way the Mega 2560 and Feather ESP32-S3 were rebuilt
(`Boards/arduino-mega-2560-rev3/build_arduino_mega_2560_rev3.py` is the model).

| Board | Profile id | Source to use | Notes |
| --- | --- | --- | --- |
| STM32 Blue Pill | `stm32-blue-pill-f103c8` | STM32duino / community pinout diagrams; 2 x 20 at 15.24 mm | Rails look swapped and reversed against the profile. |
| WeAct Black Pill F411 | `weact-black-pill-f411ce` | WeAct's published pinout (GitHub README image) | Profile starts VBAT, PC13, PC14 down one side. |
| Arduino Micro | `arduino-micro` | Arduino A000053 datasheet pinout and dimensions | 17 + 17. |
| SparkFun Pro Micro 5V | `sparkfun-pro-micro-5v` | SparkFun hookup guide pinout | 12 + 12. Has no 3V3 pad: the gate's rail stub needs a `powerAnchors.v3v3` pin labelled `3V3`, so either teach `controllerGeometry` a 5 V-only board (and its test) or keep it listed with that reason. |
| Teensy 3.6 | `teensy-3-6` | PJRC's Teensy 3.6 pinout card and dimensions | Render draws 22 of the 24 left-rail pads. |

### New entry shape needed

The `ControllerRenderSpec` supports left/right rails or free `anchorPoints`
with `side: 'left' | 'right'`. These boards need either `anchorPoints` placed
by hand from their renders, or a small extension (e.g. a `'top'` side) with
its own tests.

| Board | Profile id | What is different |
| --- | --- | --- |
| Adafruit Grand Central M4 | `adafruit-grand-central-m4` | Mega-shaped, with a 2x18 end header as `top-*` anchors. The Mega's entry already handles a top header: copy its approach. |
| STM32 Nucleo-F429ZI / F439ZI | `stm32-nucleo-f429zi`, `stm32-nucleo-f439zi` | 100 pins on CN7-CN10 Zio connectors (anchors `cn7-*` ... `cn10-*`), not two rails. ST's UM1974 user manual has the connector drawings. |
| ESP32-2432S028R (CYD) | `esp32-2432s028r` | 12 pins on JST connectors CN1, P1, P3. A fitted connector is not a hole: add its anchors to `NOT_A_HOLE` with the reason. |

### Render missing a pad

| Board | Profile id | Notes |
| --- | --- | --- |
| Nordic nRF52840 DK | `nordic-nrf52840-dk` | The source render omits P0.27 entirely, so the I2C default's SCL has no pad (also recorded in `boardI2cDefaults.test.ts`). Remodel the Arduino-shaped headers from Nordic's DK hardware user guide, add P0.27, then measure. |

## Two gaps in the process (not boards)

- **Placeholder rails.** The Uno, Zero, R4 and Mega models once drew headers
  centred on the board with symmetric guessed holes, labelled "verified
  mechanics". Make the generators refuse rail positions that are not marked as
  sourced (e.g. require a `sources` note in the config, or fail on the old
  centred defaults), so a new board cannot ship a guess silently.
- **Hole data after import.** `measure-board-holes.py` is a separate step after
  `import-board-assets.py`; the hash test catches a forgotten run, but calling
  it from the importer (only for the webps it rewrote) would remove the step.
  The importer is shared with other sessions' work, so change it carefully.

## Already fixed (for context)

Mega 2560, Feather ESP32-S3, NeoPixel Stick and Jewel, QuinLED Dig-Uno and
Dig-Quad, Feather M0/M4/nRF52840, Arduino Zero, Uno R3 DIP/SMD, Uno R4
WiFi/Minima, the four Picos, XIAO nRF52840 and QT Py M0: all measured, all
holes real, labels matching.
