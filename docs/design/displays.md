# Displays: parts, content sources and firmware

A physical display is a segment, OLED or TFT peripheral. A custom screen is a
design drawn on a colour panel, not another device and not another node. Touch
controls, direct property inputs and LED-output status are in
[touch controls](touch-controls.md). Recorded hardware support is in the
[support matrix](../release/beta-support-matrix.md); compiling does not
establish physical support. Contracts for contributors are in
[fixed displays](../development/patterns/fixed-displays.md) and
[custom screens](../development/patterns/custom-screens.md). User-facing
behaviour is in the [display reference](../reference/displays.md).

## A display is a part first

A display follows the two-view model in
[hardware nodes](../architecture/hardware-model.md). The workbench owns the
part, its exact module, pins and wiring. The graph owns what flows in and, for
touch, what flows out.

- Displays are root-graph nodes. Read them through `rootGraphNodes` /
  `rootGraphEdges`; write them to the root even while a group is open.
- Displays cannot join a group or a reusable pattern. `isHardwareNodeType`
  (`src/build/hardware.ts`) already means "root only"; displays join it.
- Evaluator and normal generator derive terminals from input-bearing
  output-category nodes and ordinary sinks. An interactive panel therefore
  stays in the root set although it publishes Controls.

## Content: the wire chooses

A small display has one content input, `Display`, and no layout property. The
`DisplaySignal` union in `src/state/displays/displaySignal.ts` is the contract.
Its `kind` is the layout. Each arm reuses the type that already owns the
subject (`SongInfo`, `PatternSelectValue`, the RTC preview); the envelope is a
routing view, not a second definition.

| Source | Kind | Panel shows |
| --- | --- | --- |
| Clock (`RTCInput`) | `clock` | clock |
| Music Player (`PatternMaster`) or Performance Generator | `player` | transport: track, position, state, volume |
| Pattern Slideshow | `slideshow` | pattern selection |
| LED output | `ledOutput` | LED status (see [touch controls](touch-controls.md#led-output-status)) |
| Power Monitor | `powerMonitor` | volts, amps, watts |
| nothing | | "Waiting for a signal" |

- Music Player and Performance Generator share `player` because both hold a
  file off the card and build the SD player sketch. `DISPLAY_SOURCE_NODE_TYPES`
  holds the mapping. See
  [collection-driven performance](pattern-shows.md#the-generator-is-a-player).
- A Music Player screen shows transport only. Pattern selection is the
  Slideshow's screen. Both together is a custom screen.
- An unwired panel says "Waiting for a signal" so a blank OLED is never
  ambiguous. A segment module shows dashes. `enabled = false` still means unlit.
- Generator support: normal sketch `clock`, `ledOutput`, `powerMonitor`; SD
  player `player`, `powerMonitor`; show `slideshow`, `powerMonitor`. An
  unsupported kind is a warning from `findDisplayGeneratorIssues` naming the
  panel, source and generator; the panel still draws its waiting screen.
- A panel can also carry a screen design (`displayId`). That is a property of
  the panel, not a second content socket. The Display wire feeds the design's
  bound widgets.
- `tftLayout` chooses only among the connected source's treatments
  (`transportLayoutForKind`).
- Per-field song wires, a `Status` layout and `segmentMode` were removed.
  Song Info (`SONG_INFO_PORTS`, `src/state/player/songInfo.ts`) unpacks a
  player envelope for custom designs.

### Power Monitor readings

- TM1637: fixed hundredths of an amp across four digits (`00:34` = 0.34 A,
  `-1:92` = -1.92 A). The colon stays lit for valid data. Range -9.99 to
  99.99 A; outside it or invalid shows four dashes with the colon off.
- MAX7219: amps left, watts right, each with a decimal point, precision reduced
  to fit.
- OLED and fixed TFT: three labelled rows in V, A, W order, two decimals.
- Segment readings use a 500 ms exponential average and change at most twice a
  second. Each display owns its filter. Sensor outputs and overcurrent checks
  stay immediate.

### Boot and fault overlay (OLED, segment)

An OLED paints a lifecycle card before its source takes over: title, project
name, six checkpoints (`DISPLAY`, `MEMORY`, `FASTLED`, `HARDWARE`, `SERVICES`,
`CONTENT`) with a shared 500 ms hold, then `READY 6/6`. Boot is not a
`DisplaySignal` kind. Faults replace the card while the condition holds and
clear when it recovers. Only state the device can observe qualifies. The SD
player names `NO SD CARD` and `NO PLAYABLE TRACK` at `FAULT 5/6 MEDIA`; a
segment display shows `E001` and `E002`. Validation findings are never baked
in. The setup paint is emitted only when Enabled is the literal `true`.

### Layout is a function of the glass

Layout geometry (`waitingGeometry`, `clockGeometry`, `nowPlayingGeometry`,
`showStatusGeometry`, `browserGeometry`) takes the panel size. The preview
draws from it and the generator emits its numbers.

- Row pitch tightens, never stretches (`infoRowPitch`).
- A row that does not fit returns `null` and is left out of both sides.
- An `OledPanel` carries its own `w`, `h`, `pages`; the shared buffer is sized
  to a ceiling; multiplex and COM-pin commands come from the height.
- Layouts do not expand to fill taller glass.

## Display and widget model (custom screens)

### Which panels get a design

Segment and OLED modules use predetermined layouts. TFT panels use a fixed
layout or a custom design. Touch actions need a touch-capable module.

### Panel ownership

`TransportDisplay` (label **TFT Display**) owns the module, pins, rotation,
calibration, Enabled and the screen drawn on it, named by `displayId` in
`graphStore.displayDocuments`. Widget inputs stay on the panel; widget outputs
leave through the paired Touch node. There is no document node, no
`customDisplay` input and no mount edge.

- **Custom design** in Layout mints the document sized to the glass.
  Having a design and showing it are separate. A fixed layout sets the design
  aside with ports and wires intact. Everything that means showing asks
  `shownDesignId` (`transportDisplay.ts`). A set-aside design's control wires
  read at rest.
- Duplicating a panel mints a fresh `displayId`. A second panel of the same
  rotated size can show a design (**Screen design**) or take **Own copy**.
  Each panel keeps its own touch, Enabled latch and values. Image bytes are
  emitted once under the document id. LVGL symbols use the document id for one
  panel and `displayRuntimeId` per panel when shared.
- A document exists only while a panel names it. Deleting the last panel that
  names it deletes it.
- `customDisplayMountPlan` (`mountedDisplays.ts`) lists the panels showing a
  design. RAM pricing, asset baking, validation and all three generators read it.
- A design's size must equal the panel's rotated size; validation checks it for
  every generator. The editor's Portrait/Landscape control rotates every panel
  showing the design and resizes the document in one undoable action. There is
  no scaling between glass sizes.
- **Enabled** means the same in all generators: dark, no touch read, widget
  outputs at `false`/`0`. The panel is still built and initialised. One latch
  per panel (`_tftOn_<id>`, `_cdPanelOn_<id>`) is written where its expression
  is evaluable; touch sampling and snapshots see the previous pass on the one
  frame it changes. A constant folds into the initialiser.
- Panel changes touch the registries listed in
  [fixed displays](../development/patterns/fixed-displays.md#registering-a-display).
  A screen design is not a hardware part and joins none of them.

### Port identity

Widget port ids derive from the widget's stable id and a registry role
(`widget:<id>:value`, `:out`, `:set`), never from label or position. Renaming
or reordering never breaks a cable. Changing a widget to an incompatible port
shape is create-new/delete-old. Removing a wired widget asks first and removes
its edges atomically.

### Palette

Launch widgets: Text, Numeric Readout, Timecode, Progress, Value Meter,
Status Indicator, Colour Swatch, Pattern Browser (always bound to the panel
source), Image/Icon, Button, Toggle, Slider, Dial, Choice Strip, Step Control,
Colour Picker, Arc Gauge, Marquee, Container, Chart, Spectrum, Text Entry.
Port types are in the [display reference](../reference/displays.md#widget-ports).

- Button, transport and image buttons are one widget with text, icon or both.
- Templates (Clock, Now Playing, Minimal Transport, Pattern Deck, Show Status,
  LED Performance, Audio Reactor, Diagnostics, DMX Monitor, Power Monitor) are
  ordinary widgets. Inserting one mints the same typed ports. No private
  runtime.
- Choice Strip, Step Control, Colour Picker, Arc Gauge and Marquee use no extra
  `LV_USE_*`. LVGL 9 has no colour wheel, so the picker is a hue strip.
- Controls reserve a graph-authoritative `set` input beside their touch `out`.
  With `set` wired the finger owns the value while pressed and the graph wins
  on release. Unwired, the widget owns its state.
- Button reads `true` while pressed; Toggle holds a boolean. Sinks detect the
  rising edge themselves.
- Stacking is list order. Only controls take touch, so overlap matters only
  between two controls. A Container is one level of grouping with no layout
  engine. Port notches are an editor-only aid.
- XY Pad, Launch Pad, freeform drawing and TFT video were dropped (2026-10-21).

### The document

```ts
interface DisplayDocument {
  schemaVersion: 1
  displayId: string
  designSize: { width: number; height: number }
  gridSize: number
  theme: DisplayTheme
  widgets: DisplayWidget[]   // plus screens, see custom-screens.md
}
```

`designSize` only detects that the module changed; the hardware node is the
authority. The document stores no cables, live values, selection or pins.
`displayDocuments` is optional on a workspace. A widget is declarative data:
nothing in it is evaluated or becomes a C++ identifier. Imported documents pass
a normalising validator (counts, bounds, label length, per-type property
whitelist); unknown types and keys are dropped.

### Assets

Documents store validated asset ids, never paths. The registry resolves id to
kind, size, tintability, source and flash cost. The code generator bakes only
the sizes, colours and states a document uses. Template previews are design
references only. External source-art folders are build-time inputs; saved
workspaces and generated C++ never depend on them.

All three build consumers prepare assets through `useCustomDisplayAssets`
before generating. Only root-display documents are baked; fetching waits for
workspace trust. Bakes are shared per immutable document, edits invalidate
generated code at once, and late completions cannot replace newer data.
Failures name the display and block the build. A capacity check never measures
a placeholder. `generateCpp`, `generateShowSketch` and the SD builder receive
finished bytes keyed by node id. SD upload re-checks the document and trust
snapshot after any confirmation dialog.

## Signals

- **`string`** is a real port type. It connects to `string` only. `float` and
  `bool` interconvert; a string does not, so formatting is a node
  (`FormatNumber`, `FormatDateTime`, `TextValue`). Strings are bounded UTF-8 in
  fixed buffers; `src/state/displays/displayText.ts` owns the byte budget,
  truncation and fallback glyph for both evaluator and generator. The glyph set
  derives from `src/nodes/shared/font.ts`.
- **Transport** is split: `PlayerControls` sends commands through the
  `playercontrols` bundle; the Music Player reports. Song fields are blank in
  the browser because a filename is not an ID3 frame. On the device,
  `audio_id3data` fills them and `songReset()` clears them at each track open.
  A touch panel uses the same two ends; there is no second player
  implementation. Runtime volume belongs to `Amplifier`.
- **Master controls.** LED-output Enabled, Brightness and a Controls bundle combine
  (blackout ANDed, level multiplied; an unwired port is identity). Rule and code:
  [player, shows and controls](../development/patterns/player-shows-and-controls.md#controls-and-led-output-runtime).
- **Master Speed** is one node. Time accumulates (`dt * speed`), never multiplies, so a
  speed change never makes animations jump; both sides read the previous frame's speed.
  Firmware keeps `_tAnimMs` as `uint32_t` scaled ms plus a float remainder (a
  float-seconds accumulator stalls after about three days). The Music Player refuses it
  (track position is its clock); the slideshow scales only pattern time
  ([pattern shows](pattern-shows.md#pattern-slideshow)).

## Runtime ordering

Every frame: sample touch, evaluate the control graph, publish display inputs, flush
changed widgets and pixels. The fixed order, stated once in
`src/state/player/controlPhases.ts`, makes a bidirectional device deterministic
([touch controls](touch-controls.md#evaluation-order)).

- A cable from a display output back to its own input is a cycle. It is
  rejected, or needs a visible `Delay` (one tick). The one implicit exception
  is a synchronised control's `out -> graph -> set` loop.
- Display work is scheduled apart from LED animation. Updates go out when a
  value changes or a bounded refresh interval expires; a disabled display
  costs about nothing. Acceptance: no regression to wall-clock LED timing.

## Generators

- Normal sketches evaluate general expressions. Show and SD-player templates
  share a bounded scalar IR in `src/codegen/controlGraph.ts` (GPIO sampling,
  typed sources, dependency order, cycle/type/id checks, 256-node limit).
  `scalarControlCpp.ts` supplies Math, Clamp, MapRange, Sin, Cos, Compare,
  Trigger, StepValue, Interval, Wave, TextValue and FormatNumber to the IR and
  normal sketches; `signalTimeCpp.ts` supplies Time's two outputs.
- Time and Wave use the slideshow's animation clock (with Master Speed's previous-pass
  update). SD-player root controls use elapsed time; collected patterns keep track
  position. Clock, Envelope, Noise LFO and Schedule Trigger keep wall-clock milliseconds
  and are not scaled by Master Speed. Computed presses bypass contact debounce.
- A wired Clock of any source is a control source and a Clock layout. An NTP clock brings
  the sketch's network bootstrap (`networkCpp.ts`). DS3231 starts `Wire` from the module's
  pins, then the board profile; a panel that already starts I2C wins. Smooth, Random, DMX
  Channel, arbitrary scripts and palette/image colours remain outside template scope and
  fail by name.
- Nested groups are expanded by `expandGroups` for normal firmware and template routing
  alike. It rejects recursive or missing definitions, ambiguous ids and hardware inside
  groups, bounds nesting and node count, and drops unwired inputs so property fallbacks
  apply ([rules](../development/patterns/graph-and-nodes.md#groups)).
- `playerDisplays.ts` resolves fixed envelopes. `templateControlRouting.ts`
  follows Player Controls chains. Player builds route to Music Player; show
  builds route to the slideshow and its rendered LED outputs. The SD player
  refuses direct LED-output control wires.
- Custom show displays use `customDisplayControlGraph.ts`. Each enabled panel
  is made LVGL's default before its objects exist. Touch input runs in LVGL
  event mode: the controller calls `lv_indev_read` for every enabled custom
  panel before snapshotting widget outputs. Set bindings never become producer
  dependencies, so feedback such as Slider Out -> Math -> Slider Set keeps the
  sampled intent. After LED output the controller applies set values with
  finger-ownership rules, then runs LVGL's timer handler. A disabled screen
  contributes false/zero and does no touch or LVGL work.
- Player bundles apply to the player's one transport before audio servicing
  and LED rendering. Custom widgets and fixed displays publish after LED
  output, including on the EOF branch. Serial file transfers bypass display
  work.
- `resolveBuildMode` is the one source of build mode, selected engine, display
  sources and output capabilities for upload, validation, capacity and assets.
  An SD card alone does not select the player; a disconnected engine never
  selects a template.
- Wiring Test and Stream Receiver have their own diagnostic displays and do not
  run the custom UI.

## One surface, two transports (OLED)

An SH1106 and an SSD1306 draw the same picture; only the byte transport
differs (7-pin SPI SH1106, 4-pin I2C SSD1306 or SH1106). `oledSurface.ts`
separates:

- **Controller** (silicon) carries the column offset. An SH1106 has 132 RAM
  columns behind 128, so its window starts two columns in.
- **Transport** (module). `OLED_TRANSPORT_PINS` lists each header's pins;
  `oledTransportFor` derives it from the catalogue interface. One node carries
  both headers; `isPropertyEnabled` and `collectPinUses` use only the chosen
  one.
- One `OledPanel`, one command sequence, one dirty-region flush; only
  `_oledCommand` and `_oledPage` branch on transport. A 4-pin panel has no
  reset or chip select; its address (0x3C or 0x3D) is a property.
- **One `Wire`.** Every generator emits a single `Wire.begin`. A build whose I2C
  parts name different SDA/SCL pins is a validation error, and a board change
  moves an I2C display to the board's own bus.

## The same split in colour (TFT)

`tftSurface.ts` is the RGB565 twin.

- Descriptors state native-portrait size; rotation is a node property.
  `tftWindowOrigin` derives the RAM offset per rotation (an ST7789 240x240 has
  240x320 of RAM; a backwards-scanning rotation addresses 80 rows in). A table
  would get the next module wrong.
- `tftChipFor` matches the longest controller name first (`ST7789V`
  starts with `ST7789`).
- Layout geometry is a function of the mounted size, not constants.
- **No framebuffer** (115 KB at 240x240). The browser keeps a real dirty
  rectangle; the firmware caches each field's last text or integer. The two
  deliberately differ; do not unify them.
- The background paints once at setup. Each field erases its own cell. Pacing is
  wall-clock, never frame count.
- Hardware SPI with `beginTransaction`/`endTransaction` around every burst,
  because the 2.4-inch module shares its bus with touch and SD.
  `TFT_DISPLAY_CPP_INCLUDES` states the `#include`.

### The LED picture

Now Playing and Show Status picture the LEDs live. The engine's `display`
envelope carries `picture`, the composed pre-dimming frame; the device streams
its own `leds` canvas. Nothing is baked.

- Fixed 96-pixel square (`TRANSPORT_PICTURE_W/H`). `transportPictureBox`
  places the canvas: whole pixels per LED when one fits, centred; a strip
  (beyond 4:1) fills the inside as bands. Panel pixel (px, py) shows LED
  (px*width/w, py*height/h) by integer division, truncated to RGB565.
  `drawTransportPicture` (preview) and `_tftPicture` (device) are that one
  rule; the device receives the box's numbers at generation.
- `_tftPicture` builds one row at a time in a 192-byte buffer and sends it via
  `_tftWriteBytes`. About 18 KB, roughly 4 ms at 40 MHz, redrawn at most every
  `TRANSPORT_PICTURE_INTERVAL_MS` (100 ms). Cost on a shared SPI bus is the
  open risk (HW-11 shared-bus run).
- Show Status draws no empty frame without a picture. Now Playing draws its
  empty frame where no player is computed. There is no `image` input; the
  picture is the LED canvas, not a routed image.

## Bus rules

`findPinConflicts` (`validateGraph.ts`) must understand what a pin is:

- I2C clients may share SDA/SCL (compatible voltage, distinct addresses).
- SPI clients may share SCK/MOSI/MISO with unique chip selects and guarded
  transactions.
- Reset, data/command, backlight, interrupt and touch chip-select are
  exclusive unless a driver contract says otherwise.
- Two devices on different SPI hosts sharing a pin number conflict, so track
  the bus instance.
- Messages name both parts, the pin and what to change.
- `findPinConflicts` (deploy) and `buildGraphDiagnostics` (Graph Health) both
  call one shared bus-aware helper.
- TFT plus SD on one SPI host is a first-class test case.

## Selected drivers

| Family | Implementation |
| --- | --- |
| TM1637 / MAX7219 | Inline segment drivers |
| SSD1306 / SH1106 | Inline OLED driver, both transports |
| ST7789 / ST7789V | Inline SPI TFT renderer; custom screens use the LVGL panel adapter |
| ILI9341 | Inline SPI or 8-bit parallel renderer and LVGL adapter; native 240x320 |
| XPT2046 | Shared `tftTouchCpp.ts` sampling and LVGL indev wrapper |
| Custom UI | LVGL 9.5.0, pinned by the helper; selected font sizes |

The DFRobot DFR0665 shares SCK, MOSI and MISO between its ILI9341 and XPT2046
(touch at 2 MHz). The XC4630 uses the parallel driver and a bare resistive
sampler. Both stay experimental until benched. Establish an integrated board's
exact controller before adding a profile. Generated firmware never follows a
floating library branch. Toolchain record:
[display compile checks](../reports/compile/displays.md).

## Evidence gates

Measured on the CYD (classic ESP32, no PSRAM) with budgets set 2026-09-22; see
the [bench](../development/testing/display-budget-bench.md). Open: the
shared-bus run (TFT, SD and touch on one bus with audio) needs another rig.
A device family that fails a gate does not ship, however well it compiles.

Capacity estimation (`validateGraph.ts`) counts OLED buffers and fixed TFT field
caches. A custom screen adds a 20-row RGB565 buffer at the mounted width, a
32-byte panel allowance and one static cache per widget (one slot for an empty
document; 64 when no document is available). The pinned LVGL config reserves one
shared 64 KiB internal heap per sketch, taken in `lv_init()` on ESP32
(`LV_MEM_POOL_ALLOC`), checked for a free block first, counted once regardless
of screen count. Fonts and baked images stay in PROGMEM and are measured by the
compile-capacity check. The estimate does not prove runtime headroom.

## Deferred and dropped

- **Deferred:** large RGB/HDMI panels (a different runtime class). Tracked in
  [post-v1](../plans/post-v1.md).
- **Dropped:** e-paper (seconds-long refresh, own drawing path); SquareLine
  import/export (tracks a third-party format); arbitrary LVGL properties,
  callbacks and embedded code (they bypass validation before C++ interpolation;
  the Code node serves raw-code users); character LCDs (a third text backend
  the OLED already covers).
- A Spectrum in a show or SD-player build is refused by name (no live audio).
