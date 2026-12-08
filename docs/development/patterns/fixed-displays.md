# Fixed displays

Registering a display, the display envelope and who owns a panel, baked pattern
pictures, the colour TFT driver and its transports, and the golden tests that
freeze fixed layouts. Design context: [displays](../../design/displays.md).

Record new patterns for this area here, not in `CLAUDE.md`.

## Registering a display

A new auxiliary display touches more registries than a normal node, and missing
one fails quietly. Register it in each:

- `hardware.ts` (both ownership sets)
- `partOptions.ts` (the exact module)
- `nodeLibrary.ts` `GPIO_PIN_PROPERTIES`
- `busTopology.ts` `BUS_ASSIGNMENTS`
- `hardwareManifest.ts` `collectPinUses`
- `pinRetarget.ts` `PART_PIN_PLANS` (missing it keeps the old board's pins and
  never enters `claimed`, so other parts are handed its pins)
- `hardwarePartCatalog.ts` `FIXTURE_PARTS`
- `playerDisplays.ts` (`playerDisplaysFromGraph`'s per-type branch, for both
  template sketches)

`src/state/__tests__/hardwareRegistries.test.ts` holds these in step. Everything
else is derived: the Build Diagram part list, `TERMINAL_NODE_TYPES` and
`HOT_NODE_TYPES` (one rule: inputs and no outputs, or an output-category node
with inputs, so a display is a codegen and evaluation terminal at once). Derive
rather than add a row; each of those was forgotten once.

- Controller quirks (an SH1106 column offset, a module's digit count) live on
  a controller descriptor. Layout geometry, glyph tables and pad positions come
  from shared modules and the catalogue.
- A bus role cannot always be read from a property name. `collectPinUses`
  attaches the resolved `bus` and `findPinCollisions` prefers it.
- **One node, two OLED transports.** The SH1106 is 7-pin SPI
  (`sh1106-oled-128x64`) or 4-pin I2C (`sh1106-oled-128x64-i2c`); the SSD1306
  is I2C. Every registry asks `oledTransportForProps`; reserving the SPI set
  for a two-wire module holds five pins nothing drives. Transport derives from
  the catalogue interface (`oledTransportFor`). A new variant needs only a
  `PART_OPTIONS`/catalogue entry.
- One `Wire` per sketch: differing SDA/SCL pins are a validation error; a board
  change puts an I2C display on the board's bus.
- `#include <Wire.h>` follows the driver, not the transport. `OledPanel`
  carries both transports and branches on `p.transport`, so
  `cppGenerator.ts` `needsWireHeader` and `playerSketchGenerator.ts`
  `i2cIncludeCpp` gate the include on any `InfoDisplay`; `needsWire` gates only
  `Wire.begin`. `emittedIncludes.test.ts` derives the rule.
- **Three generators, one walk.** Graph choice goes by `sdShowConnected`
  (`src/utils/showUpload.ts`) tested before `isPatternShow`.
  `selectedGenerator` (`validateGraph.ts`) must name the generator a graph
  would actually build with (a Show Engine writing to a card builds the player
  sketch). `cppGenerator.ts` emits displays from the node walk; the SD player
  and show are fixed templates that resolve ports through `playerDisplays.ts`.
  They differ only in the expression table: the show has no music, so
  `SHOW_DISPLAY_EXPRESSIONS` is empty on purpose and song wires are reported
  unresolved rather than filled with a plausible zero. The show supplies
  `showPatternIndex` and `PATTERN_COUNT` to Show Status and rotates through
  `_selSetActive` on the one `_sel_show` cursor.
- The cursor is emitted for every consumer (Pattern Browser, Show Status) and
  for anything that commands it, so `showSelectionCpp` lives in the generator;
  a headless three-button build needs one. `showControlTargets` names the
  slideshow as a control destination beside its LED outputs; the loop applies
  the bundle through `_selUpdate` and the renderer reads `cur` back, so
  confirming changes the pixels. Confirm-on-any-non-zero-step mirrors the
  evaluator.
- `infoDisplayLoopCpp` and its helpers are shared by the player and show. A new
  `InfoDisplay` layout that emits calls (as Pattern Browser does for
  `_selUpdate`/`_oledThumb`/`THUMB_*`) needs its supporting definitions emitted
  by both. Symbols are stem-composed (`THUMB_COUNT_<stem>`, `_sel_<stem>`,
  `_thumbByte_<stem>`, `PATTERN_NAME_COUNT_<stem>`, `_patName_<stem>_read`),
  derived independently by emitter and referrer; `emittedSymbols.test.ts`
  asserts every mentioned symbol is declared.

## Content, ownership and pattern pictures

- Power Monitor segment fields keep the sensor's signed reading (a small
  negative offset is valid). TM1637 format and ranges are in
  [displays](../../design/displays.md#power-monitor-readings). Dashes mean
  non-finite or overflow, not "below zero". Filtering belongs to each display,
  uses unscaled elapsed time, and resets when disabled, disconnected or given
  invalid data. Keep the preview filter and `SegPowerSmoothing` in parity,
  including unsigned timer rollover. Write the TM1637's four digits directly
  after the range check; newer GCC warns on dynamic-width `snprintf` of a
  `long` and native parity tests treat warnings as errors.
- **Envelope and ownership.** SegmentDisplay/InfoDisplay take one `display`
  envelope. `DISPLAY_SOURCE_NODE_TYPES` is the one place the `player` mapping
  lives; `buildMode.ts` `templateDisplaySourceIds` is simply the selected
  engine. A performance build pushes its show file's `patternId` through
  `_selSetActive` each pass, since the generic player rotation (the only other
  writer of `_sel_player`) is compiled out there.
- `TransportDisplay` takes only `display`/`enabled` inputs, owns pins and
  rotation, and has no outputs. Its design is named by `displayId`; two panels
  may name one; a document exists only while a panel names it. Touch leaves
  through `TouchInput` (one `controls` output, an internal `panelId` link),
  created and deleted with its panel.
- `ledOutput` is accepted before the kind list and `sourceIds` when
  `ledStatusFor` returns a reading; `clock` likewise when `clockFor` returns the
  dateTime symbol for the Display edge's RTC. Omitting a provider keeps the
  unresolved warning. A designed panel skips the fixed Clock layout, but a clock
  wire on it is still probed so an unresolved clock is reported.
- **Pattern thumbnails are baked in the browser at export, never on-device.**
  `src/state/patterns/patternThumbnail.ts` defines a thumbnail (32x32 = four
  OLED pages, page-major bit-0-at-top matching `OledSurface`, Rec. 709
  luminance, ordered 4x4 Bayer dither, `MAX_THUMBNAILS`/`thumbnailBudgetIssue`).
  `src/utils/bakePatternThumbnails.ts` renders through `evaluateGraph` at
  `THUMBNAIL_TICK_SEC` with 2x supersample. The firmware only blits bytes, so
  there is deliberately no second dither to keep in parity. Ordered dither
  keeps bakes reproducible. Trust is threaded through the bake.
- `patternThumbnailCpp.ts` emits the PROGMEM table once per collection with a
  stemmed name, so two browsers on different collections never share a table.
  Pattern **names** are a second table on the same stem (`patternNameTableCpp`),
  fed by `src/utils/patternNames.ts`: a name needs no bake, trust or flash
  budget, so an over-budget collection keeps its names and a TFT-only Show
  Status names what it plays. Do not merge the tables.
- Generators are text emitters and cannot know workspace trust.
  `src/utils/browserThumbnails.ts` finds every Pattern Browser (an `InfoDisplay`
  whose `display` wire comes from a pattern-rotating source), bakes its
  collection and passes bytes through `opts.thumbnails`. A normal sketch never
  contains one. Both upload callers (`MatrixOutputDeployPopup.tsx`,
  `CapacityWatcher.tsx`) bake with `useGraphStore.getState().trusted`.
- "NO PATTERNS" is gated on the name count, not the thumbnail count. An
  over-budget or untrusted collection lists names and draws `_oledThumbMissing`.
  `browserThumbnailIssues` flags that case before upload from the wired
  pattern count, without running the bake.
- Live preview: the `InfoDisplay` evaluator bakes only the highlighted group
  through the same tick/converter, caches it against group node/edge identities
  plus trust, and clears the cache on evaluator reset. `InfoDisplayNodeBody`
  only paints the evaluated `OledSurface` at true aspect.

## Colour TFT

- Pure modules mirror the OLED family: `tftSurface.ts` (primitives),
  `transportDisplay.ts` (Waiting, Clock, Now Playing, Fixed Transport, Show
  Status), `tftDisplayCpp.ts` (driver). `TransportDisplay` preview lives in
  `src/nodes/output/evaluate.ts`.
- Picture rules: [displays](../../design/displays.md#the-led-picture).
  `_tftPicture` and its line buffer emit only for a panel with a `picture`,
  paced by its own timestamp. A browsed pattern is named, never pictured.
- Touch: an interactive display publishes a `playercontrols` bundle for XPT2046.
  Terminal discovery therefore derives from input-bearing output-category
  nodes. `transportTouch.ts` owns calibration, rotation and hit regions;
  firmware samples through `tftTouchCpp.ts`; the browser writes mounted pixel
  coordinates to the transient `transportDisplayTouchStore` and the evaluator
  applies the same regions. Fixed Transport exposes Previous, Play/Pause, Next
  and Volume; Now Playing exposes play/pause and volume. Show Status and
  Waiting are read-only (`transportTouchRegions` returns `[]`). A panel with a
  design is judged separately; its widgets publish on their own Touch ports and
  role-stamped ones fill the Controls bundle (`designControlBundle.ts`).
- Fixed-control validation names the touch actions the resolved layout has and
  where the chain ends.
- **Silicon versus glass.** `tftControllerForProps` (`nodeLibrary.ts`) resolves
  the descriptor by controller name, then overrides width/height from the
  catalogue's `resolutionPx` (native portrait) when they differ, as the OLED's
  `columnOffset` does for narrower glass.
- `MODULE_PAD_GEOMETRY` (`physicalDiagramLayout.ts`) must be re-measured when a
  re-import changes a pinout; a stale pad table mislabels Build Diagram wires.
  `displayPartCoverage.test.ts` derives cases from `catalogueDisplays()`; a new
  display fails until it has geometry, a part-menu entry (or a named
  `CATALOGUE_ONLY` exemption) and pads found from its silkscreen.
- A catalogue part id names the module design, not the unit that arrived.
  `st7789v-xpt2046-touch-240x320` is the CYD's working digitiser and also a
  standalone module sold as touch with none fitted. `displayHasTouch` is a claim
  about the design; a missing digitiser looks like a calibration fault.
- Controller and transport are independent: the DFRobot SPI breakout and the
  Duinotech XC4630 parallel shield are both ILI9341. `tftTransportFor` derives
  the bus from the catalogue `interface` by searching for "parallel" (an
  "8-bit parallel" leading token must not be read as a bus width); anything
  else defaults to SPI. The ILI9341 descriptor has `colorOrder: 'BGR'`,
  `mirroredColumns: true`, `invert: false`; MADCTL `48/28/88/E8` at
  `0/90/180/270` (Adafruit driver reference, not bench evidence).
- **Parallel touch is resolved per generator, and every generator that can
  draw a parallel panel resolves it as a sheet.** `tftTouchServiceCpp` and
  `tftTouchSetupCpp` branch on `TftTouchEmit.resistive`; the trap is in the walk
  that fills it. `playerDisplays.ts` once did not, and an SD-player XC4630
  compiled an XPT2046 on invented library-default pins (15/2/18/23/19), which
  on the shield are LCD and I2S lines and USB D-. No pin check could see it.
  Both walks derive electrodes from `tftTransportForProps(props) === 'parallel'`
  and `PARALLEL_TOUCH_ELECTRODES`; `RESISTIVE_TOUCH_CPP_HELPERS` is appended
  after `TFT_TOUCH_CPP_HELPERS` (`_resPoint` calls `_touchMap`).
  `resistiveTouch.test.ts` runs one graph through both generators.
- Pad order is derived: positional fallback follows the catalogue transport,
  and printed names resolve through `PART_PIN_PROPERTY_ALIASES`.
- No device framebuffer (240x320 is 153 KB); background paints once; the SPI
  build needs `#include <SPI.h>` in normal sketches.
- **Bus abstraction.** `_tftTxnBegin`, `_tftTxnEnd`, `_tftWrite8` and
  `_tftWriteBytes` are the only functions allowed to name `SPI.*`. Every writer
  (`_tftCommand`, `_tftCommandData`, pixel writers `_tftRun`, `_tftCell`,
  `_tftPicture` via `_tftPixelsBegin/End`) calls through them; a writer naming
  SPI works on SPI and silently fails on parallel. `tftBusTransport.test.ts`
  derives this from emitted C++ per enclosing function, with an inverse check.
- **Pixels go out in blocks.** Pixel writers stage up to `TFT_BLOCK_BYTES` and
  send one `_tftWriteBytes` (`SPI.writeBytes` on ESP; `spiWriteBytesCpp`). Text
  goes through `_tftCell`: one window, every pixel sent once. The LVGL flush in
  `customDisplayPanelCpp.ts` reorders its band high byte first and sends one
  block, emitting only its panel's transport arm. `tftBulkWriteNative.test.ts`
  runs both drivers on the host against an emulated controller, SPI and
  parallel, and compares with the preview.
- `_tftBegin` takes `dataPins` (`nullptr` = SPI); a parallel panel skips
  `SPI.begin`. Parallel facts: WR pulses low then high (latch on rising edge);
  RD must be driven high and left (floating or low lets the controller drive
  the data lines and every write collides; this looks like a dead panel); data
  idles low and WR idles high so the first strobe is a real edge.
- **Never erase and then draw.** The 2 s full repaint once erased every field
  before drawing, which flickered on the CYD (2026-12-05). `_tftField` and
  `_tftName` paint their cell in one pass; backgrounds under other content use
  `_tftFillAround` (a button face around its label, a picture frame's ground
  around the picture). A repaint writes each pixel only in its final colour.
  `tftBulkWriteNative.test.ts` fails on any write that changes a pixel on an
  unchanged repaint. `_tftCell` clips glyphs larger than the field; the preview
  clips the same way.
- **Parallel panel wiring.** A bare resistive sheet borrows four of the panel's
  lines. Only Y+ (`csPin`) and X- (`dcPin`) are `analogRead`, so only those two
  require `analogInput` (`PARALLEL_TOUCH_ANALOG_PIN_KEYS`); requiring all four
  is unsatisfiable on a classic ESP32. `TFT_TRANSPORT_PINS.parallel` is the
  thirteen lines (csPin, dcPin, resetPin, wrPin, rdPin, d0Pin..d7Pin; no clock,
  MISO or touch header). `dcPin` carries the shield's LCD_RS silkscreen via
  `PART_PIN_PROPERTY_ALIASES`. The `isPropertyEnabled` gate for
  `TransportDisplay` derives from `TFT_PIN_PROPERTIES`
  (`displayNodeRegistration.test.ts`). `PARALLEL_TOUCH_ELECTRODES` (xp=d0Pin,
  ym=d1Pin, yp=csPin, xm=dcPin) means Touch declares no pins of its own.
  `gpioRequirementForProperty` asks for `analogInput` only on parallel panels;
  that keeps touch off ADC2 through `assignPartPins`' caveat ordering.
  `TransportDisplay.dcPin` default is 9 (16 is ADC2); `InfoDisplay.dcPin` stays
  16.
- `_resPoint`/`_resRelease` rule: all four pins are LCD outputs the rest of the
  time, so every exit, including the early return below `TOUCH_Z_MIN`, calls
  `_resRelease` or the next panel write corrupts the glass until that field
  changes. `resistiveTouch.test.ts` splits the emitted function on every
  `return`. `_touchMap` is the one place raw counts become rotated pixels for
  both readers.

## Touch node outputs

A Touch node's fixed-layout outputs (Previous, Play / Pause, Next, Volume)
derive from the panel layout and the wire into its Display input, by
`syncDisplayNodesInContent`. Validation, the board link and generators read
them off the node, so every write that changes either input re-derives them in
the same store write (`withDisplaysResynced`): a panel property edit, a wire
added to or removed from Display, and `selectBoardProfile`. Missing one left a
Fixed Transport panel reported as publishing no control.

## Shared SPI touch

`xptTouchPinsForProps` resolves every generator's digitiser wiring, including
the calibration sketch. A module with no separate touch clock pad
([DFR0665](https://wiki.dfrobot.com/dfr0665/)) uses the panel's SCK/MOSI/MISO
properties and hides separate touch bus fields. An ST7789V header can use
separate pins (the CYD) or share SCK and MOSI; partial sharing is refused.

- Shared touch uses a 2 MHz hardware transaction. `pinMode` on ESP32 SPI
  outputs detaches the host, so touch setup configures only chip select and
  IRQ. Separate touch stays software SPI. An absent IRQ is never given to
  `pinMode`.
- With no IRQ pin, `_xptPoint` reads Z1/Z2 pressure before and after the
  position and reports no press below `XPT_Z_MIN` (400, overridable). Each axis
  is the median of three readings after one discarded. The IRQ path reads no
  pressure.
- Touch calibration fits the corner readings to the centres of the
  `TOUCH_CALIBRATION_TARGET_PX` (28 px) targets, maps them back to the native
  glass for the mount rotation, and extends each axis to the edge pixels.
- `spiBusCpp.ts` starts the default host for fixed/LVGL panels, touch, SD, SD
  Video and single-host Ethernet. ESP32 `SPI.begin` ignores later pin changes,
  so when a reader follows a write-only panel the helper restarts the host once
  to add MISO, keeping SCK/MOSI; later panels never remove MISO. Calls belong
  outside transactions. The player emits the helper after `ShowEvent` (Arduino
  inserts prototypes above the first function body). Native tests cover both
  initialisation orders; physical coexistence needs a bench run.

## On the Hardware bench

- `BenchDisplayScreen.tsx` draws a display's live output over its part render.
  The landing area is imported: `display.screensPx` in each `part.json` (one
  rectangle, or one window per digit package) is written by
  `measure_display_screens.py` in the Blender assets. A new display needs a
  rule there, a re-run and `import-part-assets.py --only`.
  `benchScreenGeometry.test.ts` fails for any display with no screens unless
  named in `SCREEN_NOT_IN_RENDER` (the XC4630 is rendered component-side).
- The picture faces as the real panel would with the header down. An OLED reads
  upright at `0` (bench-verified on the 1.3-inch SH1106, assumed elsewhere). A
  TFT rotation is how far the panel turns clockwise to read upright (MADCTL
  matches TFT_eSPI `setRotation`), so a fixed render turns the picture the
  other way (`tftScreenTurn`). A landscape-rendered TFT (DFRobot ILI9341) is
  assumed upright at `90`, unconfirmed against 270.
- Segment digits draw from `segmentBytes`, the bytes the firmware writes. On
  the colon form digit 1's high bit is the colon.
- A panel soldered to its controller (`INTEGRATED_BOARD_PROFILE_KEY`, the CYD)
  is drawn on the board's glass. The importer carries `display.screensPx` to
  `render.screensPx`; `useBenchParts` returns it in `boardPanels`, not
  `fixtureParts`.
- No live `<canvas>` on the bench: panels rasterise on one off-DOM canvas into an
  SVG `<image>`, only when pixels change and at most every 100 ms. A mounted
  design draws through `DisplayDesignSurface` in a `foreignObject`. See
  `HardwareLedPreview`.

## Layout invariants and golden tests

- **One font, no Font property.** Fixed layouts draw in `DISPLAY_FONT`
  (`displayFont.ts`, 5x8 with lower case); both drivers emit the glyph table
  through `displayFontTableCpp`. A panel wanting a choice mounts a design. An
  OLED row is 6 px a character (20 per 128 px), so long fixed strings are cut
  (`INFO_BOOT_TITLE`, `DISPLAY_WAITING_HINT` are short forms). On a TFT
  `bodyScale` and `headingScale` are 2; `numeralScale` 3 is for short readings
  of known length. Fixed words stay in capitals; source text keeps its case
  (`displayGlyphFoldCpp`). The font is at most eight rows, a byte a column.
- **Golden vectors.** `displaySurfaceCases.ts` enumerates every catalogued
  panel geometry x fixed layout x reading (including the at-rest reading),
  derived from controller/rotation tables. Monochrome glass smaller than its
  controller (the 128x32 SSD1306) is listed in `OLED_MODULE_GLASS`. A new
  layout fails to compile until every reading is supplied.
  `displaySurfaceGolden.test.ts` records a digest per case (size, distinct
  colours, ink coverage, hash), because a layout that stopped drawing and one
  that shifted a pixel fail a bare hash identically.
  `npm run gen:display-sheets` writes contact sheets to gitignored
  `artifacts/` (a committed picture would be a second authority).
  `displayThemeGolden.test.ts` freezes every launch theme across widget states
  as resolved tokens, with text/surface contrast.
  Vector freeze pattern: see [audio levels](player-shows-and-controls.md#audio-levels).
- `showStatusStateText` returns empty rather than PLAYING for a zero pattern
  count (like `showStatusOrdinalText` refusing "1/0"), and `showStatusLoop`
  emits the same `count <= 0 ? "" : ...` guard. `transportWaitingGeometry`'s
  message is the one fixed-text field that picks its own scale
  (`waitingMessageScale`, floored at `bodyScale`); names scroll instead.

## Layouts and small glass

Colour layouts were composed for 240-pixel panels. `transportLayoutFits(layout,
width, height)` walks the geometry, and `tftLayoutFitValidationIssues`
(`validateGraph.ts`) refuses one whose boxes leave the glass. A new layout needs
its geometry function in `LAYOUT_GEOMETRY` there or it is never checked. For
small glass give the geometry a composition for that size (Now Playing and Show
Status use `SMALL_METRICS` when a side is under 200 px). The 240 compositions
are golden: a small-glass change must not move a 240 box. The picture's line
buffer is sized for the 96-pixel square; do not widen it.

## Round glass

A round panel's `tftPanel` block says `round: true` (square glass only). Frame
memory is still square; the fact changes only layout.

- Every geometry function in `transportDisplay.ts` takes `round` as its third
  argument. Pass it wherever width and height go (`surface.round`,
  `display.controller.round` in `tftDisplayCpp.ts`, `controller.round` in
  checks). A call that drops it lays out a square behind the bezel.
- A round composition is the square one's blocks, same order and sizes, stacked
  about the centre. Rows use `roundField` (centred, as wide as the circle at
  that height, `roundSpan` less `ROUND_EDGE`). Multi-part rows lay out inside
  their own `roundSpan`. Place a layout's one wide row first and stack from it.
- `transportLayoutFits(layout, w, h, round)` requires every box corner inside
  the circle; `smallAndRoundPanels.test.ts` holds it and compares square
  compositions with and without the argument. Golden vectors have a
  `240x240-round` set.
- `gen:display-sheets` paints over the bezel area. `transportTouchRegions`
  reads `controller.round`. Custom screens have round templates and a `bezel`
  warning ([custom screens](custom-screens.md)).

## Names longer than their row

A name on a colour panel is drawn by `drawTftNameField` (preview) and
`_tftName` (device). One that fits is an ordinary field. A longer one rests at
its start for `TFT_SCROLL_HOLD_STEPS`, moves one character every
`TFT_SCROLL_STEP_MS`, and wraps after `TFT_SCROLL_GAP` blanks.
`tftScrollOffset` and `tftScrollWindow` are the rule; the driver repeats the
arithmetic, so change both together.

- Whole characters, not pixels (no framebuffer to clip against).
- A name restarts when it changes: the device keeps `scrollMs` per slot; the
  preview keeps a `TransportNameClock` per panel and passes `nameAges`. With no
  ages (thumbnail, golden vector) a name stands at its start.
- Name slots are the lowest cache slots of each layout (`*_NAME_SLOTS`). A new
  name field takes the next low slot and raises the count.
- `scrollSlots` in the helper profile is zero when no name can scroll, and then
  none is emitted. LED Status's name brings scrolling only when too long.
- Other fields cut with "..." through `_tftField`. OLED layouts still cut.
