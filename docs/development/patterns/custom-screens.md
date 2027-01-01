# Custom screens

Screen designs mounted on a colour panel: the widget runtime, LVGL generation
and its assets, themes, templates, and the panel Enabled signal. Design
context: [displays](../../design/displays.md) and
[touch controls](../../design/touch-controls.md) (wire-first controls,
template wiring, on-glass labels, the live touch screen).

Record new patterns for this area here, not in `CLAUDE.md`.

## Runtime and generation

- **Ports and runtime store.** Widget ports are `widget:<id>:<role>`, parsed by
  `parseDisplayWidgetPortId`. `displayRuntimeStore.ts` holds touch ownership,
  role values, dirty state and diagnostics per display/widget id.
  Frame-frequency writes mutate it without React `set()`; only diagnostics bump
  `diagnosticsVersion`. `takeDirtyDisplayWidgets` is the renderer handoff;
  `displayRevisions`/`displayRevision` is the monotonic paint counter any
  number of renderers can poll. `DisplayRuntimeWidgets` is the one live widget
  renderer, shared by `DisplayRunSurface` (the floating overlay) and the
  mounted-panel thumbnail (`TransportDisplayNodeBody`), so one consumer cannot
  clear another's update. The designer draws the static document only. The
  mounted document's upstream closure runs at preview cadence; sampled controls
  are memoised once before feedback is published, which preserves a quick tap
  and releases to Set.
- **Source-bound readings.** A widget reads from a cable or from the one source
  wired into its panel, decided by its `source` property.
  `displaySourceFields.ts` derives the catalogue (the player's from
  `SONG_INFO_PORTS`). A bound widget mints no port (`displayWidgetIsBound`).
  `syncDisplayNodesInContent` projects `widgetSources` onto the panel node,
  one direction only, rewritten on every edit, because evaluation and all three
  generators work from the node. Four readers use `source`:
  `displayDocumentPorts`, that projection, `graphEvaluator`, and the generators.
- Which fields a build can answer is a generator fact. Each owns a table beside
  its routing walk (`normalSketchSourceExpressions`,
  `PLAYER_SOURCE_EXPRESSIONS`, `SHOW_SOURCE_EXPRESSIONS`) because validation
  and the asset hook resolve bindings through that walk; a table in the emitter
  alone made both report every bound field unanswerable. The source table
  order is power monitor, LED status, clock, then the template table. An RTC
  Display wire that yields no clock table replaces it. A normal sketch answers
  the clock through `_rtcClockText`/`_rtcDateText`, shared with the fixed Clock
  layout.
- A bound pattern **name** is the one reading that costs flash. It turns on the
  name table and cursor as a Pattern Browser does
  (`DISPLAY_NAME_SOURCE_FIELDS`/`DISPLAY_SELECTION_SOURCE_FIELDS`,
  `patternNameStringCpp`). A wired Colour Swatch packs its colour at the
  binding and refuses palette or image sources. A Pattern Browser is always
  bound (`SOURCE_ONLY_FIELDS` fixes it to `selection`; normalisation drops any
  stored `source`).
- An unanswerable binding is a **warning** (`unresolvedBindingIssue`); the
  widget draws its own text. This is weaker than refusing a cable because a
  binding is usually a template default. Templates bind through
  `TEMPLATE_WIDGET_SOURCES`, keyed by label, so portrait and landscape twins
  cannot differ in sockets. `normalizeDisplaySource` validates against every
  field any source offers, so moving a design keeps its binding.
  `displayTemplatesForSource` orders the shelf: a template is mapped when every
  field it binds is published; it promotes, never filters.
- **Geometry and Enabled** belong to the owning panel.
  `mountedDisplays.ts` answers the mounted size; Enabled is one signal (see
  [displays](../../design/displays.md#panel-ownership)).
- **Optional `bounds`.** A wire-first control exists before it is placed, so
  `DisplayWidget.bounds` is optional (not a `placed` flag, so each call site
  gets a compile error). Walks mean **ports** (all widgets) or **pixels**
  (`placedWidgets`/`isPlacedWidget`/`PlacedDisplayWidget`). `displayEditor.ts`
  narrows once (`overPlacedWidgets`); `displayRegistry.ts` must not narrow.
  Three by-index pairings need both sides to count the placed list:
  `resizeDisplayDocument` vs `canonicalDisplayTemplateBounds`,
  `firstAvailableBounds`, and `customDisplayResources.ts` `widgetIndex` vs
  `customDisplayLvglCpp.ts` (a mismatch draws one widget's icon on another with
  no error). Malformed bounds normalise to unplaced.
  `DISPLAY_DOCUMENT_SCHEMA_VERSION` stays 1.
- **Wire-first helpers.** One derivation, `touchControlPlan`, reads
  `controllableInputsFor` (property and action inputs). `adoptedControlProperties`
  is the one answer to what a control takes from its target, shared by
  `specFor`, `withAdoptedDisplayControl` and `placeTouchControlIn`.
  `writeTouchControlValue` turns a colour into a picker hue.
  `displayControlEdges` is the one panel->Touch->edge walk, and Web
  Remote->edge for a page (shared with `displayWidgetTargetRangeRepair`); a widget whose `out` drives two edges is
  dropped rather than captioned arbitrarily, so ask `displayControlWires`, not
  it, whether a control is wired. A build seeds each wired control from the
  property of its first wire, in edge order, that holds a value
  (`displayControlInitialValues`), and the preview rests it there too: the
  Touch evaluator reads the same helper, takes its rest from
  `displayControlRestValue` and publishes it for the renderers
  (`publishDisplayControlRest`). A touch or a Set value still wins, held to the
  range and step as the board holds it (`displayControlHeldValue`).
  `connectTouchControl` publishes the same rest, not a touch, and the designer
  canvas draws it; so does a value typed in the driven property row while the
  control is untouched (`writeControlDriverValue`). A Set that is not finite is
  held as the board holds it, and a flag on a numeric control's Set is 0 or 1
  (`displayControlSetState`).
  `controlDestination` reads titles
  through `nodeDisplayLabel`, never `node.data.label`. The shared drop path,
  `connectWireFirstControl`, serves Touch and Web Remote, and
  `isControlDriverPort`/`writeControlDriverValue` keep rows remote for either.
  See [touch controls](../../design/touch-controls.md#wire-first-controls).
- **Assets cross an async boundary.** `customDisplayResources.ts` derives and
  validates the id/size/tint variants; `bakeCustomDisplayAssets.ts` is the only
  browser SVG-to-pixel step; `customDisplayAssetsCpp.ts` accepts only finished
  A8/RGB565/RGB565A8 bytes. Never fetch, decode or scale in a generator. Equal
  variants share one indexed table; ids, labels and paths never become C++
  identifiers. The `// FLS-LVGL-FONTS:` marker is an allow-listed contract:
  `backend/toolchain.py` specialises `lv_conf.h` so only the Montserrat sizes in
  `customDisplayFontSizes` compile. Keep marker, emitter and helper tests in
  step.
- **Generation.** `customDisplayMountPlan` is the one walk for RAM, assets,
  validation, template planning and the normal generator. Sanitise widget port
  ids through `safeId` before forming C++ symbols. Sample touch before graph
  evaluation, publish bindings after LED output, emit `lv_init` once before any
  LVGL setup. One panel uses the design id for symbols; a shared design uses
  `displayRuntimeId` per glass with the image table under the document id,
  emitted once. Price the buffer from the panel; do not also charge a custom
  panel the fixed-layout caches. `resolveBuildMode` scopes asset preparation to
  the selected engine. Keep forward-declaration, include and symbol guards and
  trust-aware async baking.
- **Opaque backgrounds.** The generated `lv_conf.h` sets `LV_USE_THEME_DEFAULT
  0` (no LVGL theme in flash), but LVGL's class default `bg_opa` is
  transparent. In `customDisplayLvglCpp.ts` every `lv_obj_set_style_bg_color`
  must be paired with `lv_obj_set_style_bg_opa(..., LV_OPA_COVER, ...)` on the
  same object/part, or a dark design reads as an inverted panel.
  State-qualified selectors are exempt (LVGL cascades).
  `customDisplayLvglBackgrounds.test.ts` checks the emitted sketches in
  `artifacts/display-compile/`.
- **No full-size layers.** With the theme off, a bar or slider fill squarer
  than its track makes LVGL 9 clip it through an ARGB8888 layer the size of the
  whole fill (37 KB for a 288 x 32 slider). With `LV_OS_NONE` a layer buffer
  that cannot be allocated is retried for ever, so a fragmented 64 KB pool
  froze the board silently. Fills carry the track's radius on
  `LV_PART_INDICATOR`; `customDisplayLvglBarFill.test.ts` holds every emitted
  bar to it. Anything else that makes a layer (opa_layered, transforms, blend
  modes, drop shadows, `clip_corner` on a large parent) needs the same memory
  check.
- **No bitwise-or of part and state.** LVGL 9.5 deprecates `LV_PART_x |
  LV_STATE_y`. The emitter writes one `_cdSel(part, state)` helper that widens
  each operand first (casting the result does not help). fbuild surfaced 66
  warnings per sketch that Arduino CLI (`-w`) hid; the same test file asserts
  no bare `LV_PART_* | LV_STATE_*` reaches a sketch.
- **Panel enable recovery.** A panel whose Enabled is driven only by its own
  Touch node cannot be turned back on. `findPanelEnableRecoveryIssues` warns;
  see [touch controls](../../design/touch-controls.md#model).
- **Numeric controls are asked about, never listed.**
  `displayWidgetIsRangedControl` (Slider, Dial, Step Control: authored Minimum,
  Maximum, Step; adopts a wired range; can be a `level` on the Controls wire)
  and `displayWidgetIsNumericControl` (those plus Choice Strip, whose range is
  its option indices). `displayControlRange`, `displayControlStartValue` and
  `displayChoiceOptions` are the one reading for preview, run surface, Touch
  evaluator and emitter. Emit a range from `displayControlRange`, never the raw
  Minimum and Maximum: it holds an inverted maximum at the minimum, and
  reversed `constrain` bounds are undefined in the sketch. A log-scale Slider/Dial (`displayWidgetHasScale`; log
  only for a minimum above zero) keeps its place 0-1 in the LVGL runtime
  (`_rsLogPosition`, `_rsLogValue`). Choice Strip and Step Control are an
  `lv_obj` container of `lv_button`s and labels laid out in pixels
  (`displayStepKeyWidth`); the container takes no callback, and
  `_cdSetChoice`/`_cdSetStep` find labels by child index, so child order is a
  contract. They need no extra `LV_USE_*`.
- **A Colour Picker's state is a hue; its port is a colour.** All runtimes
  hold whole-degree hue. Colour is derived at the ports (`displayControlOutput`,
  `_cdHueColor`); a colour on Set becomes a hue where it enters
  (`displayControlSetState`, `_cdColorHue`), which keeps
  `resolvedDisplayControlValue`'s same-type rule and avoids per-frame redraws.
  Use the six-sector HSV in `displayHueColor`, never FastLED `CHSV` (it
  brightens yellow). The strip is six two-stop `LV_GRAD_DIR_HOR` segments then
  the marker; `_cdSetHue` takes the marker as child 6. `_cdHueColor` is the one
  LVGL helper naming `CRGB`, so it is in `CUSTOM_DISPLAY_LVGL_HUE_COLOR_CPP`,
  emitted only when called (`withoutUnusedFastLed` keys on emitted text). A
  colour output is a `CRGB` sample resting at `CRGB::Black`. The Arc Gauge is
  the Dial's non-clickable `lv_arc` with `kind` 0 (`_cdSetInteger` detects it
  by `lv_obj_check_type`); its reading is child 0 (`_cdSetChildText`); the
  emitter pads it by border plus `DISPLAY_GAUGE_PAD_PX`
  (`displayGaugeGeometry`). Dial and Arc Gauge share one ring: `arcLines` in the
  emitter, `ArcRing` in the preview. State the arc's width and colours, because
  LVGL's own theme is compiled out and an unstyled `lv_arc` has width 0.
- **Screens are a list; a widget names its own.** `screens` is never empty
  (`displayScreens`; a pre-screens document reads as one `main`). Normalise
  writes `screenId` on placed widgets and strips it from unplaced ones. Read it
  only through `displayWidgetScreenId`; walk pixels per screen with
  `screenWidgets`. Geometric rules (free rectangle, overlap, touch separation,
  container membership, template recognition) apply within one screen;
  `displayWidgetParent` refuses a container on another screen. Flash walks
  count every placed widget. The first screen keeps `_cdScreen_<id>`; later
  ones are `_cdScreen_<id>_<n>`; all exist before any widget so Go to screen can
  name a later one. `_cdGoTo` is emitted only when `customDisplayNeedsNavigation`
  (an `LV_EVENT_CLICKED` callback per button, target as user data;
  `displayWidgetGoTo`). The **Screen** input (`DISPLAY_SCREEN_INPUT_ID`, only
  with two or more screens) is edge-triggered on the index (`displayScreenAt`,
  `_cdScreenLast_<id>`) and always applies on the first pass.
  `activeScreens` in `displayRuntimeStore` holds the live screen.
- **A Text Entry's output is confirmed text.** The `lv_textarea` holds what is
  typed; the runtime's `text` takes it on the keyboard's `LV_EVENT_READY`
  (or the field's READY on Enter). CANCEL restores from `text`. The finger owns
  the field while the keyboard is open, so Set never overwrites typing. One
  keyboard per panel (`_cdKeyboard_<id>`), created before any field and
  re-parented to the tapped field's screen. Text outputs are `const char *`
  samples resting at `""`. `// FLS-LVGL-WIDGETS:keyboard`
  (`_LVGL_WIDGET_MODULES` in `backend/toolchain.py`) switches modules on; keep
  the marker, the map and `test_scaffold_writes.py` in step.
- **A Chart reads by the clock; a Spectrum reads the sketch's spectrum.** A
  Chart samples every `displayChartIntervalMs` (first reading at once), not on
  change (`sampleDisplayChart`, `history` in the store; `_cdChartSample`). A
  non-number is a gap (`LV_CHART_POINT_NONE`). A Spectrum's `audio` input has no
  firmware wire: the normal generator binds `_audioSpectrum` when
  `hasExplicitAudioInput(panel, port)` says so; templates refuse it by name.
  `displaySpectrumHeights` is the bin fold. Both keep their last-sample time in
  `lastColor` (UINT32_MAX before the first); helpers emit only where called;
  `// FLS-LVGL-WIDGETS:chart` enables `LV_USE_CHART`.
- **Size limits are the panel's and only warn.** `displayDensityLimits(partId)`
  turns the catalogued glass and touch surface into pixel limits;
  `displayLayoutIssues` adds `reach`, `legibility` and panel-scaled separation.
  They never constrain bounds; the registry's 48 px touch minimum is the hard
  floor, so `reach` fires only on glass denser than every catalogued touch
  panel (a test holds that). Text sizes come from `displayWidgetTextSizes`, the
  list the font marker compiles.
- **List order is paint order and LVGL tree order.** `document.widgets` draws
  later over earlier everywhere, and each Container is followed at once by its
  children (`orderDisplayWidgetTree`, applied by normalise and every
  parent-changing edit). A widget between a container and its child would draw
  over the child in LVGL and under it in the DOM. `.widget.selected` is
  deliberately not raised.
- **A child's parent is checked where it is read** (`displayWidgetParent`: a
  placed non-Container in a placed Container). Bounds stay in screen pixels; the
  emitter subtracts `displayContainerInnerBounds`; the preview clips with
  `displayWidgetClipStyle`. Containers carry children in
  `translateDisplayWidgets`/`updateDisplayWidget(s)`. Membership settles only at
  commit (`adoptDisplayWidgets`), never mid-drag.
- **Only controls are clickable.** The emitter removes `LV_OBJ_FLAG_CLICKABLE`
  from every kind 0 object; the Run surface gives non-interactive widgets
  `pointer-events: none`. `displayLayoutIssues` reports overlap only between two
  touch targets.
- **A Marquee is a label moved, not scrolled.** LVGL's circular scroll moves
  only text wider than its label, so the Marquee is a non-scrollable `lv_obj`
  (`clip_corner`, `border_post`) with the label as child 0, and `_cdSetMarquee`
  runs an `lv_anim` on x from content width to minus its width in milliseconds
  it computes (`lv_anim_speed` caps a loop at 10 s). New text resumes at the
  old x, or from the right when too short; the first text starts at 0.
  `MarqueeText` mirrors the three cases from `displayMarqueeSpeed`. A scrolling
  Text copies `LV_LABEL_DEF_SCROLL_SPEED` (40 px/s, one loop held 0.3 to 10 s).
- **LVGL pool.** `_LV_CONF_TEXT` (`backend/toolchain.py`) has ESP32 take the
  64 KiB pool from internal heap in `lv_init()` and defines
  `FLS_LVGL_POOL_FROM_HEAP`. A static pool filled over half of classic ESP32's
  ~122 KiB static segment and an SD player with a custom screen could not link.
  Sketches start LVGL only through `customDisplayLvglInitCpp`, which checks for
  a free block (a null pool faults inside LVGL's allocator) and reports through
  `esp_rom_printf`, not `Serial` (about 10 KB of UART driver). Keep the marker,
  the `MALLOC_CAP_INTERNAL` placement and `CUSTOM_DISPLAY_LVGL_HEAP_BYTES` in
  step; `customDisplayRam.test.ts` reads all three.
- **Text is where the editor draws it.** The editor uses `--font-panel`, LVGL's
  Montserrat Medium (ASCII subset). Text, Numeric Readout and Timecode lay out
  through `displayLabelLayout` (`displayTextExtent.ts`):
  `DISPLAY_WIDGET_TEXT_INSET_PX` inside the border, lines wrapped, at most
  `maxLines`, the last ending in dots, the block centred vertically. LVGL has
  no vertical alignment, so the emitter sets top/bottom padding from that
  layout; a wrapping Text with wired words recomputes them in `_cdFitText`
  (`CUSTOM_DISPLAY_LVGL_TEXT_FIT_CPP`, only where such a Text is wired) with the
  same integer arithmetic. A reading is centred across unless it states an
  alignment. A Status Indicator is a box holding a 9 px dot and its label 6 px
  apart, centred by `_cdSetStatus`. Widget text, captions, Status and Toggle
  labels draw at the widget's text size on both sides.
- Theme state styles are one shared `lv_style_t` per design and state
  (`_cdStyle_<id>_{frame,default,inactive,pressed,checked,disabled}`), declared
  only when used and attached with `lv_obj_add_style`; a widget's own local
  properties override them.
- One 64 KiB LVGL pool serves every design a sketch mounts.
  `customDisplayLvglPool.ts` estimates its use from the emitted setup code, and
  the editor and Graph Health warn at 85%. Its per-object constants are
  estimates awaiting a bench `lv_mem_monitor()` calibration. A full pool halts
  an ESP32 with a serial line from `LV_ASSERT_HANDLER` (`_LV_CONF_TEXT`).
- The panel font is printable ASCII plus ° and •. Authored text passes through
  `displayPanelText` (preview) and `cppPanelStringLiteral` (firmware), which
  spell common characters with ones the font has; anything still missing is a
  validation warning naming it.
- Font sizes are even from 8 to 48, and the preview snaps them the way the
  firmware does (`displayTheme.ts`).
- A design holds at most 64 widgets. `displayWidgetRoom` gates add, duplicate,
  paste, templates and wire-first controls; a paste is all or nothing.
- A disabled panel's flush returns at once after `lv_display_flush_ready`, so
  it sends nothing over SPI; enabling it redraws the active screen.

## Web Remote phone pages

Design context: [networking](../../design/networking.md#web-remote).

- **Ownership and projection.** A document with `surface: 'phone'` is named by a
  main-graph Web Remote's `displayId`, never by a panel (`takesDesign`,
  `namedDesign`), and it owns that remote's controls. A widget's id is its
  control's id, so ports stay `remote:<id>` and wires hold.
  `syncDisplayNodesInContent` projects every control, placed or not, in widget
  list order, onto the node's `controls` and outputs, one direction only; the
  evaluator, validation and firmware keep reading the node. A control edit goes
  to the document and projects in the same `set` (`editWebRemoteIn`). A write to
  `controls` alone is lost at the next projection, so a start read off a wire
  goes through `withRemoteStartsInDocuments`. A remote without a page is
  returned untouched.
- **Live items** (`phoneLive.ts`). A widget that shows a value gives the node an
  input `widget:<id>:value`. One that reads a source field (`properties.source`)
  has none and shares the remote's one `display` input, which exists only while
  some widget reads a source. The sync projects the inputs, `phoneLive` and
  `widgetSources`, and drops a wire only when its input goes or changes type. A
  Text or Marquee is a live item only while wired or bound, so `phoneLive`
  depends on the wires: a store action that adds, moves or removes edges
  returns through `withRewiredDisplays`, and one that lands a wire asks
  `pageWireRefusal` first. The limits are held at edits and wires, never at
  load, so a file past them opens whole and still takes edits that add no live
  item.
- **Live values are a second phase** (`evaluator/phoneLive.ts`). The remote's own
  evaluator samples controls only; `evaluateGraphFull` reads the live inputs after
  every node, and `orderingEdges` drops the wires into them, so a control may feed
  a reading on its own page. Read `phoneLive` through `heldPhoneLive`, which bounds
  a damaged list and keeps each item's index. A reading crosses to the phone as
  `encodePhoneLiveValue` makes it, and `phoneLiveVectors.ts` is the one table the
  preview, page script and firmware are held to. The preview's last values live in
  `webRemoteRuntime.ts` and go with the node, its item list or the project. In a
  normal sketch the remote's emitter pushes to `phoneLivePublication`, never to
  its own loop lines, which run before the graph. What it stores and what
  `webRemoteFirmware` sends must come from the same readings (`fed`).
  A show or SD player resolves them in `templateControlRouting` (`phoneLive`),
  after every other wire, and gives `fed` to the control graph through
  `requireRemote`. The remote's firmware is therefore made when that graph is
  emitted, never while it is resolved. A bound item there reads only what is
  wired into the remote's Display input; a panel without a wire still falls back
  to the show or player itself. A Display wire from a show, player or LED output
  the sketch does not run answers nothing, on a page or a panel: `sourceFor`
  compares it with the template's `engineId`. `phoneLive.ownFields` are the fields read from
  that show or player: they join the sets that decide which name table, cursor
  and song code is emitted, and a reading from another board must not. The store
  goes after the LED output, on every path of `loop()` that serves the page.
  `webRemoteLiveTemplates.test.ts` holds each build to this.
- **Sound shown on a page or a screen counts as used.** `graphConsumesAudio`
  walks back from `phoneLiveRemotes` and from the wires into placed widgets of
  mounted designs (`mountedCustomDisplays`) as well as the LED outputs, which is
  what lets the preview start the computer's microphone. A design set aside, a
  panel whose Enabled property is off (and not wired) and a widget not on the
  screen keep their wires but count for nothing. Reached through a control
  output, a Web Remote passes the walk on to nothing and a Touch node only to
  its panel's Enabled and that widget's Set wire, never to what is only shown.
  A recording asks `ledsConsumeAudio`, the LEDs' use only.
- **Undo.** A page's wires are graph history, unlike a Touch node's: a designer
  undo returns only those of the controls and live items it brings back, and
  either kind of step leaves out a wire that would pass the live item limit
  (`syncDisplayProjection`), and says so when it is taken (`wiresLeftOut`). A graph step keeps the page it recorded across a
  visit to a designer or group. When the visit changed the page, its layout and
  edits stay and the step only adds or removes controls (`rebasedDocuments`,
  `carryPhoneControls`).
- **Page designs stay in the main graph.** `createGroup` leaves a designed
  remote behind as it leaves hardware, and `splitGroupSelection` reports it.
  Anything putting nodes into a group or a shared pattern (paste, pattern
  drop and collections, library save, share, export, import) runs them through
  `withoutPhoneDesigns`, so the remote keeps its controls and serves its list.
  A new route into a group must do the same.
  A sketch asks `phonePageDesigns` for a design by the remote's node id, so a
  grouped or inlined remote that still names one serves its list page.
- **The designer draws both surfaces.** `DisplayEditor` reads `isPhone` off the
  document and the page's owner from `phoneRemoteFor`. Without a mounted panel
  the density limits, round glass and Enabled are already empty;
  templates, orientation, Try it live, Grid and the LVGL pool warning are
  hidden by `isPhone`. Reads lists the fields of the source wired into the
  remote, or of every source while none is, since the Display input is only
  there once a widget reads one. `displayLayoutIssues` drops the panel limits, round glass
  and glyph check itself for `surface: 'phone'` and keeps the touch rules. Every
  add asks `addRefusal` in the editor, which for a page is
  `phoneEditRefusal`; a refused phone edit is also shown above the workbench.
  A change of Reads that takes a wire with its input does not ask, since Undo
  restores it: `commitReads` says so there and in the announcement, for pages and panels.
  A paste onto or from a page moves the copied group as one piece
  (`pasteDisplayWidgets`, `fromPhone`), and drops a control's `source` and every
  `controlRole` going onto a page and a Toggle's `initial` going onto a panel.
  `phoneWidgetGroup` groups the palette.
  `DisplayWidgetPreview`'s `phone` flag draws in `--font-phone` with no
  `displayPanelText`. A page's label is stored trimmed, so its field keeps the
  typed text until it is left.
- **A full page has no Add control socket.** At 64 widgets the node drops it,
  and the canvas node and its spoken output count drop it too
  (`webRemoteSocketPorts` in `webRemoteRows.ts`, given `webRemotePage`).
- **Rows fold by one rule.** `drawnWebRemoteRows` decides for the controls and
  the live inputs, in the body, the canvas node and its spoken port counts: past
  8 controls only wired rows are drawn.
- **New widgets start named and phone sized.** `addDisplayWidget` and
  `placeDisplayWidget` take size, Show Label and page margin from
  `phoneWidgets.ts`; nothing already placed is changed.
- **The served page is a second renderer** (`src/state/peripherals/phonePage/`),
  HTML from the same geometry helpers as `DisplayWidgetPreview`: a change to how
  a widget draws there needs its twin in `phoneWidgetHtml.ts`. Each builder
  names the `PhonePagePart`s it used and the page carries style and script for
  those only. `phonePageScript.ts` heads with its rules for sending, late
  replies, hiding and reloading; a new control type must go through its `send`
  and mark `busy` while held.
- **The page draws a live item with no reading, and the script fills it in**
  (`phonePageLiveScript.ts`). What the HTML first says is what no reading shows,
  so the words come from the shared formatters. `PhonePageDesign.live` must be
  the node's own `heldPhoneLive` list: `data-l` is an index into it, the answers
  use the same order, and `data-u` puts the whole list into the page's revision.
  Every row of `phoneLiveVectors.ts` runs through the real script. `paint`
  touches the page only for a changed reading on the open screen, and the answer
  to a change must not put off a Spectrum's next poll.
  Every live box is `.rd`, which binds its grid row and contains its paint: an
  automatic row takes the height an SVG's `viewBox` asks for, and JSDOM has no
  layout to show it.
- **Phone preview is one dialog** (`PhonePreview.tsx`), opened from the node and
  the designer, for the designed page and the list page. `usePhonePage` makes the
  page and the list of controls its numbers stand for from one design, so the
  two cannot disagree. `PhoneFrame` is keyed by the page's revision: a changed
  page is a new frame with a new window, because replacing `srcdoc` alone keeps
  the window, and `event.source` could not tell the old page's messages from the
  new one's. A designed page is answered with `phoneState`, the list page with
  its `c` alone. The designer measures `pageBytes` from the stored design 300 ms
  after the last edit, never from a drag; the limits are `WEB_REMOTE_PAGE_LIMIT`.
- **Page art is SVG text** (`src/utils/phonePageArt.ts`), kept by asset id once
  it loads, so an edit to a page is ready at once. Trust is asked before the kept
  files. `usePhonePageArt` is not `ready` both while loading and after a failure;
  only `issues` tells them apart, and `art` then holds what did load.

## Assets and themes

- **The asset registry is imported, not hand-declared.**
  `scripts/assets/import-display-assets.py` is the only thing that sees the
  design pack's working-folder paths. It reads the pack manifests, refuses a
  path that escapes the pack or names a missing file, derives glyph dimensions
  from the SVG viewBox, and copies only vector masters and theme JSON (never
  PNGs) under `public/display-assets/`, generating
  `src/build/generated/displayAssetCatalogueData.ts`.
  `src/state/displays/displayAssets.ts` wraps it with the runtime contract.
- `normalizeDisplayAssetId` is the one place an untrusted asset id may be kept;
  widget properties and the theme background both use it, so foreign paths and
  retired ids are dropped at import. A widget naming a missing asset reports the
  id. Flash is priced from the baked requests by `customDisplayAssetByteLength`
  (A8 1, RGB565 2, RGB565A8 3 bytes per pixel). The pack is excluded from the
  PWA precache and runtime-cached.
- Button and Toggle draw from the registry through a `presentation` property
  (`text` | `icon` | `text+icon`). `controlIcon` resolves art only when it is not
  `text`, and falls back to the label when `assetId` is empty or retired, so an
  icon-only control never draws nothing.
- **Themes are applied, not referenced.** `applyDisplayThemePreset`
  (`displayThemePresets.ts`) copies concrete colours into the document's
  `DisplayTheme`, so a workspace stays readable pack-uninstalled. It keeps the
  document's `font`/`fontSize`. `displayThemeFromPackTokens` derives `inactive`
  and `disabled` once by blending `textMuted` toward `surface`
  (`mixDisplayColors`).
- **A muted state is set back by text colour and `opacity` alone**, never also
  by washing the surface (double fade crushed contrast).
  `resolveDisplayThemeTokens` shares `MUTED_SURFACE_WASH = 0.14` between
  `inactive` and `disabled`; `disabled` once used 0.72 and gave 1.14-1.39
  contrast in every launch theme.

## Templates

- **Control wiring** is a plan-then-apply pair (see
  [touch controls](../../design/touch-controls.md#template-auto-wiring)).
  Tests: `templateControlPlan.test.ts`, `connectTemplateControls.test.ts`.
  `ROLE_TARGETS` maps role x source kind to a target port plus optional adapter.
  A role is read back with `widgetControlRole`; labels are used only at
  placement (`applyDisplayTemplate`). `connectTemplateControls` exposes target
  sockets through `exposableInputsFor`/`normalizeExposedInputs`, offsets each
  `Not` adapter so two stay clickable, and folds everything into one undo.
  `displayDocumentTouchOutputPorts` marks `carriedByControls` only on the one
  widget per role the bundle takes (placed, and a type that can do the job); a
  second one keeps a visible port. An input takes one planned wire.
  `inertControlIssues` treats role-stamped controls as live once Touch's
  `controls` output is wired, and otherwise reports them once per panel
  (`template-controls-waiting-<panelId>`). A placed Button whose
  `displayWidgetGoTo` names a screen is live without a wire
  (`displayControlWiresInertReason`).
- **Widget wires never order the sketch.** Every widget output is declared in
  `customDisplaySamples`, ahead of the whole evaluation, a set-aside design's
  resting values included, and widget inputs publish after it. `orderingEdges`
  drops both, so a panel can show an output's status and set what feeds that
  output. Declaring a widget output anywhere else brings back use before
  declaration (`emittedDeclarationOrder.test.ts`).
- **A starter's screen is a document, not a template.** The Touch Screen Control
  design and the two Web Remote pages are built in `src/state/patterns/starterScreens.ts` and handed to
  `loadGraph` as `displayDocuments`; ports are minted before its wires.
- **Level gate.** The Touch node's bundle loop (`src/nodes/input/evaluate.ts`)
  gates a `level` field on `runtime.readDisplayWidget(...)?.touchCount > 0`;
  firmware gates `hasBrightness`/`hasVolume` on the widget's LVGL `taps`
  (`_cdEvent` bumps it for a slider or dial as well as a Toggle, never for a Set
  write). A Slider/Dial's **Starts at** (`initial`, via
  `displayControlStartValue`) is where preview, renderer and LVGL emitter rest it.
- **Composition choice** is made in one place:
  `templateComposition(template, width, height, round)` in
  `displayTemplates.ts`, called by both `applyDisplayTemplate` and
  `canonicalDisplayTemplateBounds`. A square panel falls back to
  `portraitWidgets` (authored 240 wide), not `widgets` (landscape is 320 and
  clamping slides widgets onto neighbours). Only seven of ten templates whose
  portrait layout overruns 240 rows declare `squareWidgets`;
  `displayTemplateGolden.test.ts` asserts that correspondence.
- `templateComposition` may return `undefined` (no layout for this glass).
  Then `applyDisplayTemplate` places nothing and
  `displayTemplatesForSource(kind, glass)` does not offer it. Never clamp a
  composition onto glass it was not authored for. Optional compositions:
  - `smallWidgets`: a side under 200 px (`isSmallTemplateGlass`), authored in a
    128 px square (`TEMPLATE_SMALL_BOX`) and centred by whole grid lines.
    Readings only; a template that is all controls declares none.
  - `narrowWidgets`: a side under 128 px (80x160 ST7735), authored in an 80 px
    square (`TEMPLATE_NARROW_BOX`); each reading needs 32 rows.
  - `roundWidgets`: authored for the circle inscribed in 240 px; every box
    corner is at least `ROUND_GLASS_EDGE` inside it, rows centred, and a widget
    with no row may be left out (LED Performance has no heading).
  All use only widgets of the full template, in its order, so label-keyed
  bindings hold. `canonicalDisplayTemplateBounds` recognises a centred
  composition wherever the glass put it and returns nothing when the widget
  counts differ (bounds pair by position). The round fact is the panel part's:
  pass `geometry.controller.round` to `resizeDisplayDocument` and
  `applyDisplayTemplate`. `smallAndRoundTemplates.test.ts` measures every small
  and narrow reading at its widest (widest digits, clock at HH:MM:SS) in the
  pinned Montserrat against its box less the border.
- **Bezel warning.** `displayLayoutIssues` takes the round fact as a fourth
  argument and adds `bezel` for a hand-placed widget whose content leaves the
  inscribed circle (`roundGlassShows`). It measures against the glass edge, not
  `ROUND_GLASS_EDGE` (a template authoring margin, not an author limit). Fill
  corners are not warned; meaning is judged:
  - Text, Numeric Readout, Timecode: their lines via `displayLabelLayout` with
    advance widths from `montserratMetrics.ts`, at the widest reading (widest
    digits; Numeric Readout at 0, min and max; Timecode M:SS or H:MM:SS). Text
    with graph words (`displayLiveTextWidgets`) is judged by its box.
  - Dial and Arc Gauge: their ring (`displayGaugeGeometry`; the Dial's shorter
    side).
  - A caption: its own line. Anything else: its box with rounded corners.
  - Containers are skipped; a full-glass Image/Icon is a backdrop.
  A widget that draws something other than its box needs its own arm. Graph
  Health raises it once per round panel (`roundGlassValidationIssues`, id
  `<panel>-round-glass`, with `screenDesignId`). `montserratMetrics.ts` is
  generated by `scripts/displays/generate-montserrat-metrics.py`, which refuses
  another LVGL version; regenerate when `_LVGL_VERSION` moves.
  `roundGlassWidgets.test.ts` and `smallAndRoundTemplates.test.ts` hold it;
  `gen:display-sheets` draws `templates-240x240-round.png` and the small sheets.
