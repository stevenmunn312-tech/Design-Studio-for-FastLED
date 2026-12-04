# Fixed displays

Registering a display, the display envelope and who owns a panel, baked pattern
pictures, the colour TFT driver and its transports, and the golden tests that
freeze fixed layouts.

Moved out of the always-loaded `CLAUDE.md` so a session reads it only when
working in this area; record new patterns for this area here, not there. History
of the entries before the move: `git log -p -- CLAUDE.md`.

## Registering a display

- **Displays: registration points.** A new auxiliary display touches more
  registries than a normal node, and missing one fails quietly. Hand-written, so
  register it in each: `hardware.ts` (both ownership sets), `partOptions.ts`
  (the exact module), `nodeLibrary.ts` `GPIO_PIN_PROPERTIES`, `busTopology.ts`
  `BUS_ASSIGNMENTS`, `hardwareManifest.ts` `collectPinUses`, `pinRetarget.ts`
  `PART_PIN_PLANS`, `hardwarePartCatalog.ts` `FIXTURE_PARTS`, `playerDisplays.ts`
  (`playerDisplaysFromGraph`'s per-type branch, for both template sketches — the
  SD player and the show controller). Missing `PART_PIN_PLANS` costs twice: the
  part keeps the pins of the board being left, and it never enters `claimed`, so
  parts that do retarget are handed its pins on top of it.
  `src/state/__tests__/hardwareRegistries.test.ts` holds these in step so an
  omission fails there rather than on a bench. Everything else is derived and
  needs no row — the Build Diagram's part list and render table,
  `cppGenerator.ts` `TERMINAL_NODE_TYPES`, and `graphEvaluator.ts`
  `HOT_NODE_TYPES`, the last two from one rule (inputs and no outputs, or an
  output-category node with inputs) so a display becomes a codegen *and* an
  evaluation terminal at once. Prefer deriving a registry over adding a row to it; each of those was
  forgotten at least once first. Controller quirks (an SH1106's column offset, a
  module's digit count) belong on a controller descriptor, and layout geometry,
  glyph tables and pad positions come from the shared modules and the part
  catalogue rather than being restated. A bus role cannot always be read from
  the property name — the same pin is exclusive on one controller and a shared
  bus line on another — so `collectPinUses` attaches the resolved `bus` to the
  pin use and `findPinCollisions` prefers it. One node can also cover two *transports*:
  the OLED Display's SH1106 now spans both — 7-pin SPI (`sh1106-oled-128x64`)
  and 4-pin I²C (`sh1106-oled-128x64-i2c`, same SH1106G silicon and 2-column RAM
  offset, different bus) — and its SSD1306 is 4-pin I²C too, so the node carries
  both headers and every registry above asks `oledTransportForProps` which one
  is real — reserving the SPI set for a two-wire module holds five pins nothing
  drives and denies them to the next part. Transport is derived from the
  catalogue entry's declared interface (`oledTransportFor`), never listed a
  second time — adding the SH1106 I²C variant needed only a new
  `PART_OPTIONS`/catalogue entry, no registry code changes, which is the
  derive-don't-list design paying off even when the same controller spans both
  transports. Generated firmware starts exactly one `Wire`, so a build whose I²C
  parts name different SDA/SCL pins is refused in validation and a board change
  puts an I²C display on the board's own I²C bus rather than on free GPIO. A
  generated sketch's `#include <Wire.h>` follows the driver, not the transport:
  `infoDisplayCpp.ts`'s `OledPanel` carries both transports and branches on
  `p.transport` at runtime, so its Wire calls compile even in an SPI-only build,
  and `cppGenerator.ts`'s `needsWireHeader` / `playerSketchGenerator.ts`'s
  `i2cIncludeCpp` gate the include on any `InfoDisplay` being present rather
  than on an I²C part existing — `needsWire` still separately gates
  `Wire.begin`, since a build with no I²C device has no pins to start a bus
  with. `src/codegen/__tests__/emittedIncludes.test.ts` derives this rule rather
  than listing headers. See
  [auxiliary displays](../../design/auxiliary-displays.md). Three generators pick a
  graph by `sdShowConnected` (`src/utils/showUpload.ts`) tested before
  `isPatternShow`, and all three draw displays: `cppGenerator.ts` (normal
  sketch) emits one from the node walk, while `playerSketchGenerator.ts` (SD
  player) and `showGenerator.ts` (pattern show) are fixed templates that resolve
  a display's ports through the one walk in `playerDisplays.ts`. What separates
  the two templates is only the expression table they hand it — the player
  answers for the track it is holding, the show has no music at all and passes
  `SHOW_DISPLAY_EXPRESSIONS`, which is empty on purpose so every song wire is
  reported unresolved rather than filled with a plausible zero. What the show
  does know it supplies without a wire: `showPatternIndex` and `PATTERN_COUNT`
  feed a Show Status panel, and its rotation goes through `_selSetActive` on the
  one `_sel_show` cursor so a Pattern Browser and the pixels cannot disagree.
  That cursor is emitted for every *consumer* — a Pattern Browser, a Show Status
  panel — and for anything that *commands* it, which is why
  `showSelectionCpp` lives in the generator rather than in the display half: a
  headless three-button build has no display half and still needs one.
  `showControlTargets` names the Pattern Slideshow itself as a control
  destination beside the LED outputs it renders (the first latches blackout and
  dimming, the second takes pattern intent), the loop applies that bundle
  through `_selUpdate` before rendering, and the renderer reads `cur` back out
  of the cursor — confirming has to change the pixels, not only what a panel
  says. Confirm-on-any-non-zero-step mirrors the evaluator's slideshow rule
  rather than restating it. Fixed touch routing and generator limits are defined
  in [auxiliary displays](../../design/auxiliary-displays.md); `selectedGenerator`
  in `validateGraph.ts` has to name the generator a graph would *actually* build
  with — a Show Engine writing to a card builds the player sketch, and the same
  graph without a card builds an ordinary one. `infoDisplayCpp.ts`'s
  `infoDisplayLoopCpp` and its sibling helpers are shared by the first two, so a
  new `InfoDisplay` layout that emits calls (as Pattern Browser does for
  `_selUpdate`/`_oledThumb`/`THUMB_*`) needs its supporting definitions emitted
  by both — teaching only one produced a sketch calling functions that did not
  exist. Those calls are themselves stem-composed (`THUMB_COUNT_<stem>`,
  `_sel_<stem>`, `_thumbByte_<stem>`, `PATTERN_NAME_COUNT_<stem>`,
  `_patName_<stem>_read`), with the emitting and the referencing code deriving
  the stem independently, so TypeScript can't see the two disagree;
  `src/codegen/__tests__/emittedSymbols.test.ts` guards this the same
  derive-don't-list way, asserting that any such symbol the emitted sketch
  mentions, it also declares.

## Content, ownership and pattern pictures

- Power Monitor segment fields preserve the sensor's signed reading; a negative
  current is valid data, including a small zero offset. The TM1637 module has
  only a centre colon, so use fixed hundredths of amps across all four digits:
  `00:34` means 0.34 A; `-1:92` means -1.92 A. Keep the colon lit for valid data
  regardless of the clock's Show Colon setting, with no per-digit decimal points
  or trailing A. Its range is -9.99 through 99.99 A. MAX7219 fields retain
  adaptive precision and per-digit decimal points. Dashes mean non-finite data
  or overflow, rather than any reading below zero.
  Segment power readings use a 500 ms exponential smoothing time constant and
  publish at most every 500 ms. Filtering belongs to each display, uses unscaled
  elapsed time, and resets when disabled, disconnected or given invalid data;
  scalar sensor outputs and overcurrent checks remain immediate. Keep the
  preview filter and `SegPowerSmoothing` member method in parity, including
  unsigned firmware timer rollover.
  Write the TM1637's four fixed digits directly after the range check. Newer
  GCC versions can warn that dynamic-width `snprintf` of a `long` may truncate
  even when the preceding conditional bounds its value; native parity tests
  treat those warnings as errors on CI.

- **Display content and ownership:** SegmentDisplay/InfoDisplay take one
  source-driven `display` envelope. Two node types publish the `player` kind —
  Music Player and Performance Generator — because both hold a file off the card
  and both build `playerSketchGenerator.ts`, so a panel says the same things
  about either; `DISPLAY_SOURCE_NODE_TYPES` is the one place that mapping lives
  and `buildMode.ts`'s `templateDisplaySourceIds` is simply the selected engine
  rather than a list of which engines have a Display output. A performance build
  pushes its show file's `patternId` through `_selSetActive` each pass, since
  the generic player's rotation — the only other writer of `_sel_player` — is
  compiled out there and the cursor would otherwise name pattern 1 for the whole
  song. See
  [collection-driven performance](../../design/collection-driven-performance.md#the-generator-as-a-player).
  TransportDisplay takes only `display`/`enabled` inputs, owns all physical
  pins/rotation, and has **no outputs** — the panel/document split is gone:
  there is no `Display` node, no `customDisplay` input, and no mount edge. A
  panel's own screen design lives on the panel itself, named by its `displayId`
  property. Two panels may name one design. A document exists only while a
  panel names it, so a design left on no panel is not stored. Touch leaves through the separate
  `TouchInput` node (one `controls` output, an internal `panelId` link naming
  the glass it reads), created and deleted together with its panel. Music Player
  reports one envelope; Song Info unpacks its fields. Normal firmware supports
  fixed Clock (including TFT); player/show templates honor their own source
  kinds. `ledOutput` is accepted before the kind list and before `sourceIds`
  when `ledStatusFor` returns a reading for that output. The provider is what
  makes the reading real: adding the kind with no expressions must not paint
  an empty LED Status, and a caller that omits the provider keeps the
  unresolved warning. `clock` is accepted on the same terms when `clockFor`
  returns the dateTime symbol for the RTC on the Display edge. That symbol
  belongs to the clock, not the panel. Omitting `clockFor` keeps the
  unresolved warning. A designed panel still skips the fixed Clock layout, and
  a clock wire on it is still probed so an unresolved clock is reported. See [simple displays](../../design/simple-displays.md) and
  [large displays/control routing](../../design/large-displays-and-control-routing.md).
- Pattern thumbnails are baked in the browser at export, never rendered
  on-device: `src/state/patterns/patternThumbnail.ts` owns what a thumbnail *is* (32x32 =
  exactly four OLED pages, page-major bit-0-at-top matching `OledSurface`, Rec.
  709 luminance, ordered 4x4 Bayer dither, and the
  `MAX_THUMBNAILS`/`thumbnailBudgetIssue` flash budget), and
  `src/utils/bakePatternThumbnails.ts` owns rendering a pattern group through
  `evaluateGraph` at the fixed `THUMBNAIL_TICK_SEC` and 2x supersample to get
  it. The firmware only blits finished bytes, so there is deliberately no second
  dithering implementation to keep in parity — the inverse of the usual
  shared-pure-helper rule, and worth stating so one doesn't get "helpfully"
  added in C++. Ordered rather than error-diffused dither is what makes a bake
  reproducible. Trust is threaded through the bake same as evaluation elsewhere:
  `evaluateGraph` defaults to trusted, and a bake evaluates whatever a collected
  pattern contains. `src/codegen/displays/patternThumbnailCpp.ts` emits the PROGMEM table
  once per collection, not per sketch, with an identifier-stemmed name
  (`THUMB_COUNT_<stem>` etc.) — two Pattern Browsers can be showing different
  collections, and one shared table would quietly make the second browser draw
  the first one's pictures. Pattern *names* are a second table on that same stem
  (`patternNameTableCpp`, `PATTERN_NAME_COUNT_<stem>`/`_patName_<stem>_read`),
  fed by `src/utils/patternNames.ts` rather than by the bake, because a name
  evaluates nothing: it needs no trust decision and no flash budget, so a
  TFT-only Show Status that pictures nothing still names what it plays and an
  over-budget collection keeps its names. Do not fold them back into one table.
  The per-graph bake stays out of the generators themselves for the same reason:
  they are text emitters with no way to know whether the workspace is trusted,
  so `src/utils/browserThumbnails.ts` finds every Pattern Browser — every
  `InfoDisplay` whose `display` wire comes from a pattern-rotating source, not a
  property — bakes its collection, and hands the finished bytes in through
  `opts.thumbnails`. A *normal* sketch can never contain one, because a browser
  is the Slideshow's screen and a Slideshow builds the show controller, so
  `generateCpp` emits neither table nor cursor and takes no `thumbnails` option
  at all. Both upload callers do this bake — `MatrixOutputDeployPopup.tsx` and
  `CapacityWatcher.tsx` — each threading `useGraphStore.getState().trusted`;
  `CapacityWatcher` needs it too because thumbnails are flash and that component
  is what measures flash. The firmware's "NO PATTERNS" message is gated on the
  pattern *name* count (`PATTERN_NAME_COUNT_<stem>`), not the thumbnail count,
  so it is said only by a browser wired to nothing or to an empty collection,
  which is what it means; a collection over its flash budget (or one nobody
  trusted) still has its names in flash and lists them, drawing the shared
  `_oledThumbMissing` empty frame in place of a picture rather than reporting no
  patterns at all. `browserThumbnailIssues` in `browserThumbnails.ts` still
  flags the over-budget/untrusted case before upload so the missing pictures are
  explained rather than silent: it derives that case from the wired pattern *count*,
  not from running the bake (which cannot run ahead of a trust decision and can
  only skip), so `validateGraph.ts`'s `findDisplayGeneratorIssues` can name the
  browser and the byte cost without evaluating anything. For live preview, the
  `InfoDisplay` evaluator resolves the selection out of its `display` envelope,
  bakes only the highlighted group through the same fixed tick/converter, and
  caches it against the group node/edge identities plus trust; evaluator reset
  clears that cache so offline renders start cold. `InfoDisplayNodeBody` only
  paints the evaluated page-major `OledSurface` at the panel's true aspect
  ratio; it does not rebake or reinterpret the layout in React.

## Colour TFT

- Colour TFT (ST7789/ST7789V) support exists as pure modules mirroring the OLED
  family — `src/state/displays/tftSurface.ts` (surface primitives),
  `src/state/displays/transportDisplay.ts` (Waiting/Clock/Now Playing/Fixed
  Transport/Show Status layouts), `src/codegen/displays/tftDisplayCpp.ts` (driver) — and
  `TransportDisplay` is wired end to end: its preview in `src/nodes/output/evaluate.ts`,
  its firmware in both sketch generators, resolved player displays, controller
  lookup, and RAM validation. Now Playing and Show Status picture the LEDs
  live rather than baked artwork: the engine's `display` arm carries
  `picture`, its composed frame before dimming, and the device streams its own
  `leds` canvas, which holds the same thing (see
  [auxiliary displays](../../design/auxiliary-displays.md#the-picture-is-the-leds-streamed-live)).
  `transportPictureBox` is the one placement, handed to the device as numbers,
  and `drawTransportPicture`/`_tftPicture` the one nearest-LED rule, so the
  preview and the glass cannot place or scale it differently. `_tftPicture`
  and its line buffer are emitted only for a panel with a
  `picture`, and the picture is paced by its own timestamp
  (`TRANSPORT_PICTURE_INTERVAL_MS`), not by the fixed fields' dirty cache.
  Show Status without a picture is the text layout, not Now Playing's empty
  frame. A browsed pattern is named, never pictured. It publishes a
  `playercontrols` bundle for XPT2046 touch; terminal discovery therefore
  derives from input-bearing output-category nodes as well as ordinary
  output-less sinks, so an interactive display remains hot and remains a codegen
  root. `src/state/displays/transportTouch.ts` owns calibration, rotation and hit
  regions; player firmware samples the separately routable touch header through
  `src/codegen/displays/tftTouchCpp.ts`. The browser node body writes mounted pixel
  coordinates to the transient `transportDisplayTouchStore`, and the evaluator
  applies those same hit regions so pointer preview and firmware do not invent
  separate controls. Fixed Transport exposes finger-sized Previous, Play/Pause
  and Next buttons plus Volume; Now Playing exposes play/pause and volume. Show
  Status is read-only (`transportTouchRegions` returns `[]` for it, as for
  `Waiting`) — it shrank to what a Slideshow actually carries (pattern
  name/index/count and a live picture), and the LED toggle/brightness it used
  to draw had no Slideshow source, so that control moved to `TouchInput`, whose
  `controls` output can wire an LED output's Controls input directly. Validate
  the resolved layout and its actual destination: the fixed-control check names
  the touch actions the layout resolves to and where the chain actually ends,
  rather than the Show Status blackout it no longer draws. A panel with a
  mounted screen design has no fixed layout to sample, so it is judged
  separately from the fixed-layout branches below. Its widgets publish from the
  document on their own Touch ports, and the template-stamped ones
  (`controlRole`) also fill the Touch node's Controls bundle through
  `src/state/displays/designControlBundle.ts`, the one mapping the evaluator, all three
  generators and validation read. A Toggle presses on a finger's gesture count,
  never its value, because Set feedback moves the value too; see
  [large displays](../../design/large-displays-and-control-routing.md).
  `tftControllerFor` must match the longest controller name first (`ST7789V`
  starts with `ST7789`). Descriptors state native-portrait geometry only;
  rotation is a node property, and `tftWindowOrigin` derives each rotation's RAM
  offset. Which silicon drives a panel and how large the glass itself is are two
  different facts: `tftControllerForProps` in `nodeLibrary.ts` resolves the base
  descriptor by controller name, then overrides its width/height from the part
  catalogue's own `resolutionPx`, normalized to native portrait, whenever that disagrees with the chip-name
  default, rather than baking one panel size per chip and forcing every module
  on that chip to share it — the same relationship the OLED's `columnOffset`
  expresses for narrower glass windowed into wider RAM (e.g. a 240x240 module
  built on ST7789V silicon that otherwise defaults to a 240x320 touch panel's
  dimensions). Module pad geometry in `MODULE_PAD_GEOMETRY`
  (`physicalDiagramLayout.ts`) must be re-measured against the part's actual
  render whenever a catalogue asset is re-imported with a different pinout — a
  stale pad table silently mislabels wires on the Build Diagram even after the
  catalogue and firmware sides are fixed. `displayPartCoverage.test.ts` derives
  its cases from `catalogueDisplays()` rather than a part-id list, so a display
  imported later fails until it has geometry, a part-menu entry (or a named
  `CATALOGUE_ONLY` exemption for a module without a driver) and
  pads found by its own silkscreen. A catalogue part id names the *module
  design*, not what arrived in the post: `st7789v-xpt2046-touch-240x320` is both
  the CYD's integrated panel, which has a working digitiser, and a standalone
  AliExpress module sold as touch that came with no digitiser fitted at all. So
  `displayHasTouch` answers for the catalogued design and cannot be read as a
  claim about a particular unit — a build for a module like that emits touch
  code its hardware will never answer, which looks identical to a calibration
  fault. A panel's controller and its transport are independent axes: the
  DFRobot SPI breakout and the Duinotech XC4630 parallel shield are both ILI9341
  silicon — `tftControllerFor` resolves either to the one `ILI9341` descriptor
  in `tftSurface.ts` — but share no wiring. `tftTransportFor` derives the bus
  from the catalogue's declared `interface` string rather than a part-id list,
  so a re-import needs no code change; it searches for the word "parallel"
  instead of matching `oledTransportFor`'s leading token, because "8-bit
  parallel" leads with the bus width and a leading-token match would aim
  four-wire SPI writes at eight data lines, and anything else defaults to SPI as
  the safer wrong answer. The ILI9341 descriptor is the first that doesn't share
  the ST7789 shape: `colorOrder: 'BGR'`, `mirroredColumns: true` and
  `invert: false` prevent swapped colours, mirrored text and inversion.
  MADCTL is `48/28/88/E8` at `0/90/180/270`, matching the
  [Adafruit driver](https://github.com/adafruit/Adafruit_ILI9341/blob/master/Adafruit_ILI9341.cpp).
  These are driver references, not bench evidence. Both ILI9341 modules are
  offered and covered by fixtures. The XC4630's touch panel has no controller and reads four of the
  panel's own LCD lines as electrodes, and `tftTouchCpp.ts`'s `_resPoint` does
  that read without a second pin claim (see the parallel-transport bullet
  below). **A panel's touch is resolved per generator, and every generator that
  can draw a parallel panel has to resolve it as a sheet.**
  `tftTouchServiceCpp`/`tftTouchSetupCpp` have always branched on
  `TftTouchEmit.resistive`, so the trap is upstream of them, in the walk that
  populates it: `cppGenerator.ts` did and `playerDisplays.ts` did not, so an
  SD-player build with an XC4630 compiled an XPT2046 on `touchCsPin` and friends
  — properties a bare sheet has no reason to carry, so they fell back to the
  library defaults 15/2/18/23/19, which on a parallel shield are the panel's own
  register-select and data lines, an I2S word clock and (on an S3) USB D-. It
  read nothing, drove pins the graph never claimed, and no pin check could see
  it, because those pins are invented at emit time rather than declared. Both
  walks now derive the electrodes from
  `tftTransportForProps(props) === 'parallel'` and `PARALLEL_TOUCH_ELECTRODES`,
  and `RESISTIVE_TOUCH_CPP_HELPERS` is appended after `TFT_TOUCH_CPP_HELPERS`
  (never instead of it — `_resPoint` calls `_touchMap`, which lives in that
  block). `resistiveTouch.test.ts` runs one parallel-panel graph through both
  generators and derives the expected pins from the electrode map, so teaching
  only one fails there. Which pad a signal lands on is derived twice over, never
  listed: the positional fallback order is chosen by the catalogued interface's
  transport (an I2C OLED read the SPI order and drew SDA on the CS pad), and a
  line printed with another name resolves through `PART_PIN_PROPERTY_ALIASES` —
  Adafruit's breakout prints CLK/DATA on the two lines it answers I2C on. The
  panel has no device-side framebuffer (240x320 is 153 KB): browser dirty
  rectangles and firmware field caches deliberately differ. The background
  paints once at setup. This driver needs `#include <SPI.h>` in normal sketches;
  the player already has one for SD.
- The colour TFT driver's two transports (SPI and 8-bit parallel) sit behind one
  bus abstraction in `tftDisplayCpp.ts`: `_tftTxnBegin`, `_tftTxnEnd`,
  `_tftWrite8` and `_tftWriteBytes` are the only
  functions permitted to name `SPI.*`. Every writer above them — `_tftCommand`,
  `_tftCommandData`, and the pixel writers `_tftRun`, `_tftCell` and
  `_tftPicture`, which open with `_tftPixelsBegin` and close with
  `_tftPixelsEnd` — reduces to the same
  open/command-byte-DC-low/data-bytes-DC-high/close shape and calls through
  those primitives; a writer that names SPI directly still compiles and still works
  on every SPI panel, failing only (and silently) on a parallel one.
  `src/codegen/__tests__/tftBusTransport.test.ts` derives this rule from the
  emitted C++ text — it attributes each line to its enclosing function and flags
  any `SPI.transfer`/`writeBytes`/`beginTransaction`/`endTransaction` outside the four
  primitives — rather than hand-listing writers, plus an inverse check that the
  command writers call `_tftWrite8` and the pixel writers `_tftWriteBytes`, so
  the rule can't pass by matching nothing.
- **Pixels go out in blocks.** A pixel writer stages up to `TFT_BLOCK_BYTES`
  on the stack and sends them with one `_tftWriteBytes`, which is
  `SPI.writeBytes` on the ESP cores (`spiWriteBytesCpp`); a byte per
  `SPI.transfer` left a 40 MHz bus idle between bytes. Text goes through
  `_tftCell`: one window over the whole field and every pixel sent once, ink or
  background, where it used to send one fill per lit pixel. The LVGL flush in
  `customDisplayPanelCpp.ts` reorders its band to high byte first in place and
  sends it as one block; it emits only its own panel's transport arm, as the
  fixed driver's helper profile does. `tftBulkWriteNative.test.ts` runs both
  drivers on the host against an emulated controller, on SPI and parallel,
  and compares the frame with the preview.
  `_tftBegin` picks the transport from a `dataPins` argument (`nullptr` default,
  so every existing SPI emitter is unchanged); a parallel panel also skips
  `SPI.begin`, which would otherwise claim an SCK/MOSI it never uses. Hardware
  facts encoded there rather than re-derivable from the datasheet: WR pulses low
  then high because the controller latches on the rising edge; RD must be driven
  high and left there, since floating/low lets the controller drive the data
  lines back and every write collides with its own output — this presents as a
  dead panel, not a bus fault; data lines idle low and WR idles high so the
  first strobe is a real edge.
- **Never erase and then draw.** A fixed layout repaints a field when its text
  changes and every field on the 2 s full repaint, changed or not. Filling the
  field and then drawing the text left it blank between the two writes, and
  the panel's own scan showed that blank as flicker (Steve saw it on the CYD,
  2026-12-05). So `_tftField` and `_tftName` paint their cell in one pass, and
  a background under something else is filled around it, never under it:
  `_tftFillAround` paints a button's face around its label and a picture
  frame's ground around the picture. A new repaint must write each pixel
  only in its final colour. `tftBulkWriteNative.test.ts` repaints unchanged
  fields and a button on the emulated controller and fails on any write that
  changes a pixel. `_tftCell` touches nothing outside its field, so a glyph
  taller or wider than its field is clipped; `drawTftField` and
  `drawTftNameField` clip the same way, and the golden digests show no
  catalogued layout relies on text spilling out.
- A parallel colour panel's own module declares its wiring, and a bare resistive
  touch sheet on it borrows four of those same lines rather than claiming a
  second set. Only Y+ (csPin) and X- (dcPin) are ever `analogRead`, so only
  those two require `analogInput` (`PARALLEL_TOUCH_ANALOG_PIN_KEYS`); X+ and Y-
  are driven outputs. Requiring all four was unsatisfiable on a classic ESP32,
  whose only output-capable ADC1 pins are 32 and 33. `TFT_TRANSPORT_PINS.parallel` (`tftSurface.ts`) is the thirteen
  lines a parallel shield actually has — csPin, dcPin, resetPin, wrPin, rdPin,
  d0Pin..d7Pin, no clock, no MISO, no touch header — mirroring
  `OLED_TRANSPORT_PINS`; `dcPin` carries what the shield silkscreens LCD_RS
  (register select and data/command are the same signal), so
  `PART_PIN_PROPERTY_ALIASES` in `partCatalogue.ts` resolves it to that label
  rather than adding a second property, and gained matching entries for
  LCD_CS/LCD_RST/wrPin/rdPin/d0Pin..d7Pin.
  `transportDisplayPinKeysForProps`/`tftTransportForProps` in `nodeLibrary.ts`
  branch on the module's declared interface to answer which pins a given panel
  actually shows, and the `isPropertyEnabled` gate for `TransportDisplay` is now
  derived from that same map (`TFT_PIN_PROPERTIES`) rather than the hand-listed
  SPI/touch groups it used to read — the old list let the new parallel keys fall
  past the gate and show as editable on every SPI panel, caught by
  `displayNodeRegistration.test.ts`, which asserts a module's editable pins
  equal the pins it claims. `PARALLEL_TOUCH_ELECTRODES` (xp=d0Pin, ym=d1Pin,
  yp=csPin, xm=dcPin) is how the bare sheet reads without a second pin claim:
  Touch declares no pins of its own here, exactly as it already doesn't for an
  XPT2046 whose lines live on the panel, so `findPinCollisions` needs no
  teaching. `gpioRequirementForProperty` asks those four for `analogInput` only
  when the panel's transport is parallel (csPin/dcPin stay `digitalOutput` on
  SPI) — the binding half of a pair, since every analog-capable pin on these
  parts is also an output — and asking for it is what keeps touch off ADC2
  without a new rule: `assignPartPins` already orders pins carrying an
  applicable caveat last, and the ESP32-S3's ADC2 caveat is exactly that
  `analogRead` may fail while Wi-Fi is active. `TransportDisplay.dcPin`'s
  default moved from 16 to 9 for this reason (16 is ADC2); `InfoDisplay.dcPin`
  stays 16, since it has no parallel transport to conflict with. The read
  itself, `tftTouchCpp.ts`'s `_resPoint`/`_resRelease`, has one load-bearing
  rule: all four pins are LCD lines the frame drives as outputs the rest of the
  time, so every exit — including the early return below the pressure threshold
  (`TOUCH_Z_MIN`) — must call `_resRelease` before returning, or the next panel
  write goes out on a pin still configured as an input and, because this panel
  keeps no framebuffer, the corrupted write stays on the glass until that field
  happens to change on its own; `resistiveTouch.test.ts` derives the check by
  splitting the emitted function on every `return` rather than counting known
  branches. `_touchMap`, extracted from `_xptPoint`, is the one place raw counts
  become rotated screen pixels, shared by both readers so the reversed-axis/span
  handling can't drift between a digitiser chip and a bare sheet. The XC4630
  is in the part menu and the generators emit this read for it — see the
  XC4630/`CATALOGUE_ONLY` note above.

## Touch node outputs

A Touch node's fixed-layout outputs (Previous, Play / Pause, Next, Volume) are
derived from its panel's layout and the wire into the panel's Display input,
by `syncDisplayNodesInContent`. Validation, the board link and the generators
read them off the node, so every write that changes either input re-derives
them in the same store write (`withDisplaysResynced`): a panel property edit,
a wire connected to or removed from a panel's Display input, and
`selectBoardProfile`. Missing one left a Fixed Transport panel reported as
publishing no control.

## Shared SPI touch

`xptTouchPinsForProps` resolves every generator's digitiser wiring, including
the calibration sketch. A module with no separate touch clock pad
([DFR0665](https://wiki.dfrobot.com/dfr0665/))
uses the panel's SCK/MOSI/MISO properties and hides separate touch bus fields.
An ST7789V header can use separate pins, as the CYD does, or share SCK and MOSI.
Partial sharing of those outputs is refused by display validation.

Shared touch uses a 2 MHz hardware transaction. Calling `pinMode` on ESP32
SPI outputs detaches the host, so only the chip select and IRQ are configured
by touch setup. Separate touch remains software SPI. An absent IRQ is never
passed to `pinMode`.

`spiBusCpp.ts` starts the default host for fixed/LVGL panels, touch, SD,
SD Video and single-host Ethernet. ESP32 `SPI.begin` ignores later pin changes;
when a reader follows a write-only panel, the helper restarts the host once
to add MISO, preserving SCK/MOSI. Later panels never remove MISO. Calls belong
outside transactions. The player emits the helper after `ShowEvent`: Arduino
inserts prototypes above the first function body, and a helper above that
struct makes `applyEvent` fail to compile. Native execution tests check both initialization orders
and touch transaction boundaries; physical coexistence still needs a bench run.

## On the Hardware bench

- A display's live output is drawn over its part render by
  `src/components/Hardware/BenchDisplayScreen.tsx`. Where the output lands is
  imported, not typed: `display.screensPx` in each part.json holds the active
  area (one rectangle) or the digit-package windows (one per package) in render
  pixels, written by `Blender Assets/Scripts/measure_display_screens.py`. That
  script projects a named mesh through the part's fixed orthographic render
  camera. The TFT models carry an "active display" mesh. The OLED models carry
  only glass, so the datasheet active area is placed in it. A new display needs
  a rule there, a re-run, and `import-part-assets.py --only`.
  `benchScreenGeometry.test.ts` fails for any catalogued display with no screens
  unless it is named in `SCREEN_NOT_IN_RENDER` (the XC4630 is rendered from its
  component side).
- The picture faces the way the real panel would with the module header-down,
  so a mounting rotation shows on the bench. An OLED reads upright at `0`.
  This is bench-verified on the 1.3-inch SH1106 and assumed for the other OLED
  modules. A TFT rotation is how far the panel
  is turned clockwise to read upright, because the MADCTL table matches
  TFT_eSPI's `setRotation`. On a fixed render the picture therefore turns the
  other way (`tftScreenTurn`). A landscape-rendered TFT (the DFRobot ILI9341)
  is assumed upright at `90`, which no bench run has yet confirmed against 270.
- Segment digits are drawn from `segmentBytes`, the bytes the firmware writes,
  so the bench cannot light a segment the module would not. On the colon form,
  digit 1's high bit is the colon and there are no points.
- A panel soldered to its controller (the CYD's, marked by
  `INTEGRATED_BOARD_PROFILE_KEY`) is drawn on the board's own glass. The board
  importer carries that package's `display.screensPx` onto the board render as
  `render.screensPx`, scaled with it. `useBenchParts` then returns the panel in
  `boardPanels` rather than `fixtureParts`, so no second module is pictured,
  and the board's glass is the panel's click target. A panel whose board render
  has no screens stays a module.
- No live `<canvas>` on the bench: panels rasterise on one off-DOM canvas into
  an SVG `<image>`. Rasterising happens only when the pixels change, at most
  every 100 ms. A mounted screen design draws through the shared
  `DisplayDesignSurface` inside a `foreignObject`. See
  `HardwareLedPreview` for why a visible canvas is avoided.

## Layout invariants and golden tests

- **One font, no Font property.** Every fixed layout, OLED and colour TFT,
  draws in `DISPLAY_FONT` (`src/state/displays/displayFont.ts`, 5x8 with lower
  case), and both drivers emit their glyph table from it through
  `displayFontTableCpp`. A fixed layout is measured against its font, so a
  second font means measuring every layout again: a panel that wants a choice
  mounts a screen design. The numbers that follow from it: an OLED row is 6
  pixels a character, so 128 pixels hold 20, and a fixed string longer than
  that is cut on the glass (`INFO_BOOT_TITLE` and `DISPLAY_WAITING_HINT` are
  the short forms for that reason). On a TFT `bodyScale` and `headingScale`
  are both 2: at 1 the type is 8 pixels tall and at 3 a title is cut to 12
  characters, so a heading is told apart by colour and position.
  `numeralScale` 3 is only for a short reading of known length. Fixed words
  stay in capitals; text from a source keeps its case, and
  `displayGlyphFoldCpp` is what stops the firmware folding it. The font may be
  at most eight rows tall, a byte a column.
- A fixed display layout is frozen with golden-vector tests the same way the VU
  meter's cross-language twin is (see
  [audio levels](player-shows-and-controls.md#audio-levels)), extended from one
  renderer to the whole catalogue: `src/state/displays/__tests__/displaySurfaceCases.ts`
  enumerates every catalogued panel geometry x fixed layout x reading —
  including the at-rest reading a disabled panel draws — as one list derived
  from the controller/rotation tables rather than hand-listed, so a new module
  joins the sweep on its own. One exception: monochrome glass smaller than
  its controller (the 128x32 SSD1306) comes from the part, not the
  controller, so it is listed in `OLED_MODULE_GLASS`. Add a row there for a
  new size. A new layout fails to compile until every
  reading is supplied. Two consumers read that one list rather than each
  declaring its own: `displaySurfaceGolden.test.ts` records a digest per case
  (size, distinct-colour count, ink coverage, and a hash) instead of a bare
  hash, because a layout that stops drawing and one that shifted a pixel both
  fail a hash check identically, and only the coverage number tells them apart;
  `npm run gen:display-sheets` (`scripts/assets/display-sheets.ts`)
  rasterises the same cases into a PNG contact sheet per geometry at the panel's
  true pixel size, labelled in the panel's own bitmap font, written to the
  gitignored `artifacts/` tree, because a committed picture is a second
  authority a hash mismatch can't argue with. `displayThemeGolden.test.ts`
  applies the same discipline to themes: it freezes every launch theme across
  every widget state as resolved *tokens* rather than a rendered widget, since
  the DOM preview and the LVGL emitter both read exactly those token numbers,
  and records the text/surface contrast per state alongside the values so a
  state that's technically distinct but illegible still fails.
- Two display-generator invariants keep a panel from reporting something its
  data doesn't support. `showStatusStateText` (`src/state/displays/transportDisplay.ts`)
  takes the pattern count and returns empty rather than PLAYING when the
  count is zero — mirroring `showStatusOrdinalText`'s
  existing refusal to show "1/0" for an empty collection — and
  `tftDisplayCpp.ts`'s `showStatusLoop` emits the identical
  `count <= 0 ? "" : ...` guard into firmware so the preview and the generated
  sketch cannot disagree. Separately, `transportWaitingGeometry`'s waiting
  message is the one fixed-text field allowed to pick its own type scale
  (`waitingMessageScale`, floored at `bodyScale`): a name field cannot be sized
  for a stranger's title, so it scrolls instead (see "Names longer than their
  row"), but WAITING's string is fixed and known ahead of time, so sizing it to
  fit is correct where sizing an artist name to fit would hide real overflow.

## Layouts and small glass

The colour layouts in `src/state/displays/transportDisplay.ts` were composed
for 240-pixel panels. A panel may now be smaller (an ST7735 is 128x160), so a
layout is not assumed to fit: `transportLayoutFits(layout, width, height)`
walks the layout's geometry and `tftLayoutFitValidationIssues` in
`validateGraph.ts` refuses one whose boxes leave the glass. A new layout
needs its geometry function in `LAYOUT_GEOMETRY` there, or it is never
checked. To make a layout work on small glass, give its geometry function a
composition for that size; the check then passes with no other change. Now
Playing and Show Status have one, built from `SMALL_METRICS` when either side
of the glass is under 200 pixels. The 240-pixel compositions are golden: a
small-glass change must not move a box on a 240-pixel panel. The firmware
draws from the same geometry, so a composition needs no firmware change, but
the picture's line buffer is sized for the full 96-pixel square and a picture
must not be made wider than that.

## Round glass

A round panel is a part whose `tftPanel` block says `round: true` (a square
glass only; format 2). The frame memory is still a square and the firmware
addresses all of it; the fact changes only where a layout puts things.

- Every geometry function in `transportDisplay.ts` takes `round` as its third
  argument and hands over to a round composition. Pass it wherever a width
  and height go: `surface.round` in a draw function, `display.controller.round`
  in `tftDisplayCpp.ts`, `controller.round` in a check. A call that drops it
  lays the panel out as a square, and its first and last rows are behind the
  bezel.
- A round composition is the square one's blocks, in the same order at the
  same type sizes, stacked as one block about the centre. A row is built with
  `roundField`, which centres it and makes it as wide as the circle is at its
  height (`roundSpan`, less `ROUND_EDGE` each side). A row with several parts
  (Now Playing's transport row) is laid out inside its own `roundSpan`.
- Where a layout has one wide row, place that first and stack from it: Now
  Playing puts its transport row as low as the circle is still wide enough,
  then the rows above it, then the picture in what is left.
- `transportLayoutFits(layout, w, h, round)` also requires every corner of
  every box to be inside the circle, and `smallAndRoundPanels.test.ts` holds
  each layout to that. The square compositions must not move: the same test
  compares them with and without the argument, and the golden vectors gained
  a `240x240-round` set beside the unchanged `240x240` one.
- `npm run gen:display-sheets` paints over what the bezel covers on a round
  sheet, so the sheet shows what is seen.
- `transportTouchRegions` reads `controller.round` and places each touch
  region on the control the round composition draws, so a round panel with a
  touch layer is pressed where it is drawn. A custom screen has round
  templates and a `bezel` warning for a hand-placed widget, in the editor and
  in Graph Health ([custom screens](custom-screens.md)).

## Names longer than their row

A track, artist, pattern or fixture name on a colour panel is drawn by
`drawTftNameField` (`tftSurface.ts`) in the preview and `_tftName`
(`tftDisplayCpp.ts`) on the device. A name that fits is an ordinary field. One
that does not travels through its row: it rests at its start for
`TFT_SCROLL_HOLD_STEPS`, moves one character every `TFT_SCROLL_STEP_MS`, and
comes round again after `TFT_SCROLL_GAP` blanks. `tftScrollOffset` and
`tftScrollWindow` are the rule; the driver emits the same three numbers and
repeats the arithmetic, so change both together.

- It moves whole characters, not pixels. There is no framebuffer to clip half
  a glyph against, and a row redrawn on character boundaries is the same cell
  erased and repainted that every field already is.
- A name restarts from its beginning when it changes. The device keeps that
  time per name slot (`scrollMs`); the preview keeps a `TransportNameClock`
  per panel and hands the ages in as `nameAges`. With no ages (a thumbnail, a
  golden vector) a name shows its start and stands still.
- Name slots are the lowest cache slots of each layout, because the scroll
  state is an array indexed by slot (`*_NAME_SLOTS`). A new name field takes
  the next low slot and raises that layout's count.
- `scrollSlots` in the helper profile is zero for a sketch with no name to
  scroll, and then none of it is emitted. LED Status's name is known when the
  sketch is generated, so it brings scrolling only when it is too long.
- Every other field (times, counts, state words) still cuts with "..." through
  `_tftField`; none of them can outgrow its row in practice. The OLED layouts
  are unchanged and still cut.
