# Custom screens

Screen designs mounted on a colour panel: the widget runtime, LVGL generation
and its assets, themes, templates and how their controls are wired, and the
panel Enabled signal.

Moved out of the always-loaded `CLAUDE.md` so a session reads it only when
working in this area; record new patterns for this area here, not there. History
of the entries before the move: `git log -p -- CLAUDE.md`.

## Runtime and generation

- **Custom document runtime:** widget ports derive from stable widget id plus
  role (`widget:<id>:<role>`), parsed through `parseDisplayWidgetPortId`; labels
  and positions never identify wires. `displayRuntimeStore.ts` stores touch
  ownership, role values, dirty state and diagnostics by display/widget id.
  Frame-frequency writes mutate that store without React `set()`; only
  diagnostics bump `diagnosticsVersion`. `takeDirtyDisplayWidgets` is the
  renderer handoff, and `displayRevisions`/`displayRevision` is the monotonic
  per-display paint counter any number of renderers can poll —
  `DisplayRuntimeWidgets` is that one live widget renderer, shared by
  `DisplayRunSurface` (the floating live-touch overlay opened from Graph, not a
  mode inside the designer — see below) and the mounted-panel thumbnail
  (`TransportDisplayNodeBody`), so one consumer cannot clear another's update.
  The designer itself is one mode with no Run view of its own; it draws the
  static document only. The mounted document's upstream closure runs at preview
  cadence, and sampled controls are memoized once before feedback is published,
  which is what preserves a quick tap and releases cleanly to Set. A widget
  takes its reading either from a cable or from the one source wired into its
  panel, decided by its own `source` property: `state/displays/displaySourceFields.ts`
  derives the field catalogue from the lists the fixed layouts already read (the
  player's from `SONG_INFO_PORTS`), a bound widget mints **no input port**
  (`displayWidgetIsBound`), and `syncDisplayNodesInContent` projects
  `widgetSources` onto the panel node because evaluation and all three
  generators work from the node and a bound widget has no port to carry the fact
  — one direction only, rewritten on every edit. Which fields a build can answer
  is a fact about the *generator*, so each table lives beside its routing walk
  (`PLAYER_SOURCE_EXPRESSIONS`, `SHOW_SOURCE_EXPRESSIONS`) rather than in its
  emitter: validation and the asset-bake hook resolve bindings through that same
  walk, and a table held by the generator alone had both reporting every bound
  field as unanswerable. A normal sketch answers for the clock through the same
  `_rtcClockText`/`_rtcDateText` helpers the fixed Clock layout uses, so a bound
  time widget and a Clock screen beside it cannot format the hour two ways.
  Show and player sketches use those helpers when the panel's Display wire is
  a Clock of any source; an NTP clock brings the network with it. The
  source table is the power monitor, then LED status, then the
  clock, then the template table. An RTC Display wire that produces no clock
  table replaces that table, so the widgets do not fall through to the song or
  slideshow fields. A
  bound pattern *name* is the one reading that costs flash and turns the name
  table and cursor on exactly as a Pattern Browser does
  (`DISPLAY_NAME_SOURCE_FIELDS`/`DISPLAY_SELECTION_SOURCE_FIELDS`,
  `patternNameStringCpp`). A wired Colour Swatch packs its colour at the
  binding and refuses a palette or image source. A Pattern Browser is always
  bound: no node publishes a selection on a wire, so `displayWidgetBoundField`
  fixes it to the `selection` field (`SOURCE_ONLY_FIELDS`), normalization drops
  any stored `source`, and the inspector offers no "wire from the graph"
  choice. Firmware answers that field with the running pattern's name, the
  same expression as `patternName`; its thumbnail stays with the asset-baking
  slice. An unanswerable binding is a **warning** and the
  widget draws its own text — deliberately weaker than the refusal a *cable*
  into the same field earns, because a binding is usually a template's default;
  templates bind through `TEMPLATE_WIDGET_SOURCES`, keyed by label so a portrait
  composition cannot bind a field its landscape twin leaves on a wire.
  `normalizeDisplaySource` validates against every field any source offers
  rather than the wired one, so moving a design between panels keeps the binding
  it was drawn with. `displayTemplatesForSource` also *orders the template
  shelf* from those same bindings — a template is mapped to a source when every
  field it binds is one that source publishes — so adding a binding re-files its
  template and no per-template list of source kinds can drift; it promotes
  rather than filters, the stance pattern author tags take, so the templates
  that bind nothing stay reachable on any panel. Current portrait/landscape
  compositions are defined in `displayTemplates.ts`. A widget's on-glass label
  is drawn exactly once, never as both its own content and a caption:
  `displayWidgetShowsLabel`/`displayWidgetOnScreenCaption`/`displayWidgetBodyFallback`
  (`displayRegistry.ts`) are the two halves of that rule, gated on an opt-in
  `showLabel` property that defaults to off so every saved design and shipped
  template renders exactly as it was drawn. Off, the widget draws its own
  content as before; on, the label moves out to a caption and the body falls
  back to nothing, so a wired Text reads as the value it's being told rather
  than repeating its own name while it waits. The caption comes *out of* the
  widget's own authored box rather than floating over it — a name painted across
  a slider's track is unreadable, and the box is the only space the author gave
  it — so both renderers must agree on the exact strip:
  `displayWidgetCaptionLayout` resolves it once in pixels, the DOM preview lays
  the caption out in those same pixels instead of ems, and
  `customDisplayLvglCpp.ts`'s emitter offsets the LVGL object by the same
  amount. Everything that means "how big is the widget itself" — the emitted
  object's pos/size, a baked icon's height in `customDisplayResources.ts` —
  reads `displayWidgetContentBounds` rather than the authored bounds, or the
  caption's space is charged to nobody. The caption pins a font size of its own,
  smaller than the widget's (`customDisplayFontSizes`), so a screen of nothing
  but captioned sliders doesn't paint text in a face nothing enabled. A box too
  short to hold both drops the caption in either renderer, and
  `displayLayoutIssues` reports it — deliberately not also reporting the
  shrunken touch target underneath, since the emitter has never called
  `lv_obj_set_ext_click_area` at all, so the DOM preview's grown hit region is
  already fiction on device; restore the target in the emitter before reporting
  its loss. See [on-glass widget labels](../../design/on-glass-widget-labels.md).
  Physical geometry and Enabled belong to the owning TransportDisplay, and both
  are resolved in one place: `src/state/displays/mountedDisplays.ts` answers how large a
  mounted design is (the panel's rotated size), used by the editor's orientation
  control, deploy validation for every generator, and the template plan. Enabled
  is one runtime signal with one meaning in all three generators — dark, no
  touch read, widget outputs at rest — carried by a per-panel latch
  (`_tftOn_<id>`, `_cdPanelOn_<id>`) written where its expression is evaluable
  and read by the touch sampling and output snapshots that run before that
  point, so those see the previous pass's value on the single frame it changes;
  a constant folds into the latch's initialiser. A disabled panel is still
  built, so it can be turned back on, and a wire feeding Enabled is accepted
  everywhere rather than refused by the templates. A widget's `bounds` is
  optional (`src/state/displays/displayDocument.ts`), so a wire-first control can exist —
  with a port and a real edge — before it is dragged onto a screen; this is
  deliberately not a `placed` flag, because optional bounds turn "ports or
  pixels?" into a compile error at each call site instead of a runtime guard to
  remember. Every walk over `document.widgets` means one of two things: **ports**
  — all widgets, since a connected one still has a port and an edge — or **pixels**
  — `placedWidgets(document)`/`isPlacedWidget`/`PlacedDisplayWidget`, placed
  only, since nothing else draws, costs flash, or takes touch.
  `displayEditor.ts` narrows once at its boundary (`overPlacedWidgets`) rather
  than guarding internally; `displayRegistry.ts` must not narrow at all, since
  it mints the port every widget has regardless of placement. Three sites pair a
  widget to something else *by index*, where a `?.` guard compiles cleanly and
  is silently wrong unless both sides count the placed list:
  `resizeDisplayDocument`'s pairing against `canonicalDisplayTemplateBounds`,
  `firstAvailableBounds`'s collision test, and — worst, because it crosses
  modules — `customDisplayResources.ts` registering a baked asset under a
  `widgetIndex` that `customDisplayLvglCpp.ts` looks up by its own emit index;
  disagreeing here draws one widget's icon on another with no build error.
  Malformed bounds normalize to unplaced rather than dropping the widget, and
  `DISPLAY_DOCUMENT_SCHEMA_VERSION` stays unbumped since
  `normalizeDisplayDocument` would otherwise drop every saved screen design for
  no format change. See
  [wire-first touch controls](../../design/wire-first-touch-controls.md). Creating
  a control by dropping a wire (rather than placing a widget first) goes through
  one derivation, `src/state/player/wireFirstControls.ts`'s
  `touchControlPlan(nodeType, portId, properties, driven)`: it reads
  `controllableInputsFor` — covering property *and* action inputs — and returns a
  spec (Slider/Toggle/momentary Button/Colour Picker, ranged via
  `propertyMeta`) or a refusal (`not-a-property-input`, `unsupported-type`,
  `disabled`, `already-driven`). A colour port with no single property behind
  it is controllable through its channel triple (`ExposableInput.channels`,
  derived by `colorChannels` in `propertyInputs.ts` from `r/g/b`, `rA…`, `rB…`
  being numbers in `defaultProperties`); its red channel answers
  `isPropertyEnabled` for all three. `adoptedControlProperties` is the one
  answer to what a control takes from its target — a ranged control's
  label/min/max/step, a picker's starting hue, saturation and brightness
  (`displayPickerSeed`) — shared by `specFor`, `withAdoptedDisplayControl` in
  `graphStore.ts` and `placeTouchControlIn`, so the three moments cannot
  disagree. `writeTouchControlValue` turns a colour (a `#rrggbb` row or a
  channel swatch) into the picker's hue, so the inspector stays a remote for a
  picker as it is for a slider. `connectTouchControl` mints the widget and its edge in one
  `set`, so one undo removes both; a Ctrl/Cmd-held drop also *places* it, doubly
  gated — the modifier is consent at the moment of the gesture, and
  `visibleLiveTouchScreen` must name that same panel, so "which screen?" is
  answered by what is on screen rather than guessed and the resulting layout is
  in front of the author beside an Edit design button. It places through
  `placeTouchControlIn` like every other placement (adoption is a no-op there,
  since a wire-first control is born carrying the property's range), and
  `ConnectionDragHint.canPlaceOnVisibleScreen`, resolved once at drag start, is
  what lets the row hint offer the shortcut only where the gate would grant it.
  The Touch node's trailing `add-control` output socket carries a `dataType`
  (`'newcontrol'`) that `portsCompatible` deliberately matches against nothing,
  so the ordinary connect path can never use it — which means
  `connectionTargetHint` (`StudioNode.tsx`) and `onConnectEnd`
  (`NodeGraphCanvas`) must branch on that handle and run `touchControlPlan`
  instead of comparing port types, or a valid drag onto any property row reads
  as blocked ("newcontrol cannot connect to float"). The same socket id and type
  also end a Web Remote, so both drop paths call `connectWireFirstControl`
  (`graphStore.ts`), which picks the host by node type: a Touch node mints a
  widget through `connectTouchControl`, a Web Remote a phone control through
  `connectWebRemoteControl`, both from one `touchControlPlan`. A row driven by
  either host stays a remote for it through `isControlDriverPort` and
  `writeControlDriverValue` (`wireFirstControls.ts`), never a host-specific
  port check. A control minted this way
  still has no `bounds`, so the designer's **Connected group** is exactly
  `document.widgets` with no bounds — a derived view, not a second registry,
  since placing one out of the group is the only thing that removes it from that
  filter. `placeDisplayWidget` (`displayEditor.ts`) deliberately reuses
  `firstAvailableBounds`, the same rectangle the palette's own entries land in,
  so a widget added from the palette and one placed out of the group land by one
  rule (the palette is click-to-add, and inventing a drag for this group alone
  was rejected); `unplaceDisplayWidgets` removes the `bounds` field by
  rebuilding the widget rather than setting it `undefined`, because
  `'bounds' in widget` is what a normalize pass and a JSON round trip both test.
  Deleting a placed, wired control from the canvas unplaces it back into the
  Connected group rather than destroying it — only deleting the group entry is
  the real removal, and that still confirms; Cut stays destructive because it
  puts a copy on the clipboard. Whether a widget's wire still exists is read
  from the live store at the moment of the decision, not from the render's
  snapshot, because that answer decides whether the widget is destroyed or just
  unplaced. `displayControlEdges` in `wireFirstControls.ts` is the one
  panel→Touch→edge walk behind the group's "what does this drive" captions,
  shared with `displayWidgetTargetRangeRepair` so the two cannot disagree about
  which wire a widget is on; a widget whose `out` port drives two edges is
  dropped from the map rather than picking one, since there is no single answer
  to caption. `controlDestination`/`controlDestinationLabel` read the
  destination node's title through `nodeDisplayLabel`, never `node.data.label` —
  nothing persists a node label, so the range repair was naming an LED String
  "LED Matrix" on every reload before this was fixed; this is now the third
  reader of that rule, alongside the two status-title readers noted in
  [controls and LED output runtime](player-shows-and-controls.md#controls-and-led-output-runtime).
- Custom-display firmware assets cross an asynchronous boundary before code
  generation: `customDisplayResources.ts` derives and validates the exact
  id/size/tint variants a document uses, `bakeCustomDisplayAssets.ts` is the
  only browser SVG-to-pixel step, and `customDisplayAssetsCpp.ts` accepts only
  finished A8/RGB565/RGB565A8 bytes. Do not fetch, decode or scale inside a
  generator. Equal variants share one indexed table, while authored ids, labels
  and paths never become C++ identifiers. The `// FLS-LVGL-FONTS:` marker is an
  allow-listed build-helper contract: `backend/toolchain.py` specializes `lv_conf.h`
  so only the nearest pinned Montserrat sizes selected by
  `customDisplayFontSizes` compile into flash; keep the marker, emitter and
  helper tests in step.
- **Custom-screen generation:** a `TransportDisplay` panel owns the screen it
  shows (named by its `displayId` property) and its widget port identity.
  There is no separate document node. Two panels of the same size may name
  one design. A document exists only while a panel names it.
  `customDisplayMountPlan` in `mountedDisplays.ts` is the list of panels
  showing a design — the fields that reported a shared or unmounted design
  went with the states they reported — and is the one walk read by the RAM
  estimate, asset baking, deploy validation, the template planner and the
  normal generator, so they cannot disagree about which screens a build
  contains. Sanitize widget source port ids (`widget:id:role`) through
  `safeId` before forming C++ symbols. Sample touch/output values before graph
  evaluation, publish widget bindings after LED output, and emit `lv_init` once
  before any LVGL setup. While one panel shows a design, the LVGL screen and
  widget symbols use that design's id. When a second panel shows it, each
  glass uses its panel id as the instance stem (`displayRuntimeId`) and the
  image table stays under the document id, emitted once. Duplicating a panel
  mints a fresh `displayId` and a fresh symbol set. Rotation and the
  module are the panel's, so price the buffer from the panel, and do not also
  charge a custom panel the fixed-layout field caches it never emits. Geometry,
  Enabled, live readback and the shared build-mode resolver are all settled (see
  the mounted-geometry/latch rules above; `resolveBuildMode` is the one source
  of build mode, selected engine, reached output and fixed-template display
  sources, and the selected engine id scopes asset preparation so a disconnected
  first engine cannot leak into another valid path). Keep existing
  forward-declaration/include/symbol guards and trust-aware asynchronous asset
  baking. The generated `lv_conf.h` sets `LV_USE_THEME_DEFAULT 0` to keep LVGL's
  theme styles out of flash, but the theme is also what normally makes an
  object's background opaque — LVGL's own class default for `bg_opa` is
  transparent — so in `customDisplayLvglCpp.ts` every
  `lv_obj_set_style_bg_color` must be paired with
  `lv_obj_set_style_bg_opa(..., LV_OPA_COVER, ...)` on the same object/part, or
  the colour paints at zero alpha and the panel's white background shows
  through; on a dark screen design that reads as an inverted panel (white behind
  near-white text, only widget borders visible) rather than a styling fault,
  since the fixed OLED/TFT layouts beside it never touch LVGL and render
  correctly. State-qualified selectors are exempt: LVGL cascades, so an opacity
  set on a part's base selector already covers that part in every state, and
  restating it only spends flash.
  `src/codegen/__tests__/customDisplayLvglBackgrounds.test.ts` holds the pairing
  over the *emitted* sketches in `artifacts/display-compile/`, not the emitter's
  source, so any path that paints a `bg_color` without going through
  `styleLines` is still caught. LVGL 9.5 deprecates the bitwise-or between
  `lv_part_t` and `lv_state_t` (their union is the `lv_style_selector_t` a
  selector actually is), so the emitter never writes `LV_PART_x | LV_STATE_y`
  directly — it emits a single `_cdSel(part, state)` helper that widens each
  operand before oring them; casting the combined result,
  `(lv_style_selector_t)(A | B)`, does not fix it, since the deprecated
  enum-to-enum op already happened inside the parentheses. This hid for a full
  compile matrix because fbuild surfaced the resulting warnings (66 per
  custom-screen sketch) while Arduino CLI compiles that path with `-w` and
  reported none — the same test file also asserts no bare
  `LV_PART_* | LV_STATE_*` reaches an emitted sketch, so it can't regress
  silently on whichever engine happens to run.
- A `TransportDisplay` panel whose Enabled input is driven by nothing but its
  own paired `TouchInput` node has no way back on — off means dark, no touch
  read, outputs at rest, so the very control that switched it off can never
  switch it back on except by a board reset — and
  `findPanelEnableRecoveryIssues` in `validateGraph.ts` reports this as a Graph
  Health **warning**, not an error, because the graph builds and does exactly
  what it says. The rule traces the full upstream closure of Enabled and warns
  only when the panel's own Touch node is its *sole* origin — a node with
  nothing feeding it — so any amount of latching or logic in between is seen
  through, but a graph that also mixes in a second, independent source is
  deliberately not flagged, since a warning that fires on a correct graph
  teaches people to stop reading the drawer. Not auto-repaired: waking the panel
  on the next press, or turning the toggle momentary, would each make Enabled
  mean something different on this panel than on every other one.
- **Numeric controls are asked about, never listed.** `displayRegistry.ts`
  answers two questions a site used to answer with `'Slider' || 'Dial'`:
  `displayWidgetIsRangedControl` (Slider, Dial, Step Control — Minimum,
  Maximum and Step are authored, so the control adopts a wired property's
  range, is offered a range repair and can be a `level` on the Controls wire)
  and `displayWidgetIsNumericControl` (those plus Choice Strip, whose range is
  its option indices). `displayControlRange`, `displayControlStartValue` and
  `displayChoiceOptions` are the one reading of range, start and options for
  the preview, run surface, Touch evaluator and emitter. A Slider or Dial
  (`displayWidgetHasScale`) also has a Scale: `displayControlRange().scale`
  is log only for a log Scale over a minimum above zero, and a log one keeps
  its place 0–1 in the LVGL runtime (minimum 0, maximum 1, step 0), seeded
  and set through `_rsLogPosition` and reported through `_rsLogValue`; see
  [graph and nodes](graph-and-nodes.md). Choice Strip and Step
  Control are an `lv_obj` container of `lv_button`s and labels, laid out in
  pixels by the emitter from the same helpers (`displayStepKeyWidth`); the
  container takes no callback, each key reports to the widget's runtime, and
  `_cdSetChoice`/`_cdSetStep` find the option or value label by child index,
  so the child order is a contract. They need no extra `LV_USE_*` in the
  helper's `lv_conf.h`, which leaves button matrix, spinbox and roller off.
- **A Colour Picker's state is a hue, its port a colour.** The touch store,
  run surface, preview and LVGL runtime all hold the hue in whole degrees, a
  number like every other control's state; the colour is derived only at the
  ports, by `displayControlOutput` (Touch evaluator) and `_cdHueColor`
  (firmware), and a colour on Set becomes a hue where it enters —
  `displayControlSetState` when the panel evaluator publishes it, `_cdColorHue`
  on the glass. Converting at publish keeps `resolvedDisplayControlValue`'s
  same-type rule working and keeps a rebuilt colour object from redrawing every
  frame. Every renderer uses the six-sector HSV in `displayHueColor`, never
  FastLED's `CHSV`: its rainbow conversion brightens yellow, so the output
  would not be the colour drawn under the finger. The strip is six two-stop
  `LV_GRAD_DIR_HOR` segments then the marker, and `_cdSetHue` finds the marker
  as child 6, so that order is a contract. `_cdHueColor` is the one LVGL helper
  that names `CRGB`, so it lives in `CUSTOM_DISPLAY_LVGL_HUE_COLOR_CPP`, emitted
  only when emitted display code calls `_cdHueColor(`: in the shared helpers it would keep
  FastLED in a screen-only sketch (`withoutUnusedFastLed` keys on emitted text).
  A colour Output is a `CRGB` sample in every generator and rests at
  `CRGB::Black` on a dark panel. The Arc Gauge is the Dial's `lv_arc`, not
  clickable, with `kind` 0; `_cdSetInteger` tells an arc by
  `lv_obj_check_type(..., &lv_arc_class)` rather than by kind, and its reading
  is the arc's child 0 (`_cdSetChildText`). LVGL insets an arc by its padding
  alone, so the emitter pads it by border plus `DISPLAY_GAUGE_PAD_PX`, the
  inset `displayGaugeGeometry` gives the preview.
- **A design's screens are a list; a widget names its own.** `screens` is
  never empty (`displayScreens`; a document saved before screens reads as one
  `main`), and normalize writes `screenId` on every placed widget and strips it
  from an unplaced one, so reordering screens never moves a widget. Read a
  widget's screen only through `displayWidgetScreenId`, which falls back to the
  first screen, and walk pixels per screen with `screenWidgets`: every
  geometric rule (free-rectangle search, overlap, touch separation, container
  membership, the template recognised on rotation) applies within one screen,
  and `displayWidgetParent` refuses a container on another screen. The flash
  walks (assets, fonts, RAM) still count every placed widget, since every
  screen is built. The first screen keeps the LVGL object name a one-screen
  design always had (`_cdScreen_<id>`), later ones are `_cdScreen_<id>_<n>`,
  and all are created before any widget so a Go to screen button can name one
  drawn later. Navigation costs nothing unless used: `_cdGoTo` is emitted only
  when `customDisplayNeedsNavigation`, attached per button as an
  `LV_EVENT_CLICKED` callback with the target screen as user data (no runtime
  field), and `displayWidgetGoTo` is the one reading of where a button goes.
  The panel's **Screen** input is a document-derived port
  (`DISPLAY_SCREEN_INPUT_ID`, offered only with two or more screens), so the
  template router resolves it beside the library walk; it is edge-triggered on
  the selected index (`displayScreenAt` in the preview, `_cdScreenLast_<id>` on
  the device) so a steady input never fights a button, and the first pass
  always applies. The live screen per glass is `activeScreens` in
  `displayRuntimeStore`; `DisplayRuntimeWidgets` draws only that screen.
- **A Text Entry's output is confirmed text.** The `lv_textarea` holds what is
  being typed; the runtime's `text` takes it only on the keyboard's
  `LV_EVENT_READY` (or the one-line field's own READY on Enter), and CANCEL
  puts the field back from `text`, so `_cdTextOutput` never carries half a word
  and the preview's Run field commits on Enter the same way. The finger owns
  the field while the keyboard is open, so a Set never overwrites typing. One
  keyboard per panel (`_cdKeyboard_<id>`), created before any field because
  each field names it as its callback's user data, and re-parented to the
  tapped field's screen so it never shows over another screen. The field's
  runtime is its LVGL user data. Text outputs are `const char *` samples of
  that bounded buffer in all three generators, resting at `""`. The keyboard
  modules are switched on per sketch by `// FLS-LVGL-WIDGETS:keyboard`
  (`_LVGL_WIDGET_MODULES` in `backend/toolchain.py`), the widget twin of the
  font marker; keep the marker, the map and `test_scaffold_writes.py` in step.
- **A Chart reads by the clock; a Spectrum reads the sketch's spectrum.** A
  Chart samples whatever its value role holds every `displayChartIntervalMs`
  (first reading at once), not on change, in the panel evaluator
  (`sampleDisplayChart` keeps the window in the runtime store's `history`) and
  in `_cdChartSample`; a non-number is a gap (`LV_CHART_POINT_NONE`), never 0.
  A Spectrum's input is the `audio` data type, which no wire carries in
  firmware: the normal generator binds it to `_audioSpectrum` when
  `hasExplicitAudioInput(panel, port)` says live audio feeds that port, and the
  templates refuse it by name. `displaySpectrumHeights` is the integer bin fold
  `_cdSpectrumSample` runs. Neither widget has a colour to cache, so both keep
  their last-sample time in the runtime's `lastColor` (UINT32_MAX before the
  first); the two helpers are emitted only where a sample call is, and
  `// FLS-LVGL-WIDGETS:chart` switches on `LV_USE_CHART`.
- **Size limits are the panel's, and only warn.** `displayDensityLimits(partId)`
  turns the catalogued glass (the render's measured screen rectangle at its own
  px/mm, else the diagonal in the part's label) and touch surface (XPT2046,
  bare resistive, capacitive) into pixel limits; `displayLayoutIssues` takes
  them as an optional argument and adds `reach` and `legibility` issues and a
  panel-scaled separation. They never constrain bounds: the registry's 48 px
  touch minimum stays the hard floor, so `reach` fires only on glass denser
  than every catalogued touch panel today, which a test holds. Text sizes come
  from `displayWidgetTextSizes`, the same list the font marker compiles, so a
  size the check passes is one the build has a face for.
- **List order is paint order and LVGL tree order.** `document.widgets` draws
  later over earlier in every renderer, and each Container is followed at once
  by its children (`orderDisplayWidgetTree`, applied by normalize and by every
  edit that can change a parent). That is what lets the emitter create objects
  in list order, with a child created in its container's object, and lets the
  flat DOM preview stack siblings without a z-index: a widget listed between a
  container and its child would draw over that child in LVGL and under it in
  the DOM. `.widget.selected` is deliberately not raised for the same reason.
- **A child's parent is checked where it is read.** `parentId` is honoured
  only through `displayWidgetParent`: a placed non-Container widget in a placed
  Container. Bounds stay in screen pixels, so geometry readers ignore
  containers; the emitter subtracts `displayContainerInnerBounds` (inside the
  border, below any caption, which is where LVGL measures a child from with no
  padding) and the preview clips with `displayWidgetClipStyle`. Containers
  carry their children in `translateDisplayWidgets` and
  `updateDisplayWidget(s)` unless the child was moved itself; membership is
  settled only at commit, by `adoptDisplayWidgets`, never mid-drag.
- **Only controls are clickable.** The emitter removes `LV_OBJ_FLAG_CLICKABLE`
  from every kind 0 object and the Run surface gives non-interactive widgets
  `pointer-events: none`, so anything drawn over a control lets the press
  through. `displayLayoutIssues` therefore reports overlap only between two
  touch targets; reinstating a general overlap rule would contradict both.
- **A Marquee is a label moved, not a label scrolled.** LVGL's
  `LV_LABEL_LONG_MODE_SCROLL_CIRCULAR` moves only text wider than its label,
  so the Marquee is an `lv_obj` container (not scrollable, `clip_corner`,
  `border_post` so the border paints over the text) with the label as child 0,
  and `_cdSetMarquee` runs an `lv_anim` on its x from the content width to
  minus its own width, in milliseconds it works out itself:
  `lv_anim_speed` caps a loop at 10 s. New text resumes at the x the old had
  reached, or from the right when too short to be there; the first text starts
  at x 0. `MarqueeText` in the preview mirrors all three cases from
  `displayMarqueeSpeed`, and its tests pin them. A scrolling Text's preview
  copies LVGL 9.5's own `LV_LABEL_DEF_SCROLL_SPEED`: 40 px/s, one loop held
  between 0.3 and 10 s.
- **LVGL pool:** the helper's `lv_conf.h` (`_LV_CONF_TEXT` in
  `backend/toolchain.py`) has ESP32 take LVGL's 64 KiB pool from internal heap
  in `lv_init()` and defines `FLS_LVGL_POOL_FROM_HEAP`. A static pool filled
  more than half of classic ESP32's ~122 KiB static segment, and an SD player
  with a custom screen could not link. Generated sketches start LVGL only
  through `customDisplayLvglInitCpp`, which checks for a free block under that
  marker, because a null pool faults inside LVGL's allocator. It reports through
  `esp_rom_printf`, not `Serial`, which would link ~10 KB of UART driver into
  sketches with no other serial use. Keep the marker,
  the `MALLOC_CAP_INTERNAL` placement (the RAM estimate prices the pool as
  internal) and `CUSTOM_DISPLAY_LVGL_HEAP_BYTES` in step; the contract tests in
  `customDisplayRam.test.ts` read all three.
- **Text on the glass is where the editor draws it.** The editor draws every
  widget in `--font-panel`, LVGL's own Montserrat Medium (ASCII subset of the
  file LVGL generates its built-in fonts from), so a line measures the same in
  both. A Text, Numeric Readout or Timecode is laid out by one function,
  `displayLabelLayout` (`displayTextExtent.ts`): `DISPLAY_WIDGET_TEXT_INSET_PX`
  inside the border on each side, its lines wrapped in what is left, at most
  `maxLines` of them, the last ending in dots (`LV_LABEL_LONG_MODE_DOTS`), and
  that block centred top to bottom. LVGL has no vertical alignment for a
  label, so the emitter sets its top and bottom padding from that layout; a
  wrapping Text whose words come from the graph recomputes them on each change
  in `_cdFitText` (`CUSTOM_DISPLAY_LVGL_TEXT_FIT_CPP`, emitted only where such a
  Text is wired), with the same integer arithmetic. A reading is centred
  across unless it states an alignment; the editor's `.text` and `.numeric`
  are full width so Left, Center and Right place a short line as the panel
  does. A Status Indicator is a box holding a 9-pixel dot and its on or off
  label, 6 pixels apart and centred together by `_cdSetStatus`, both checked
  into the theme's active state while on. A widget's own text, captions,
  Status labels and Toggle labels draw at the widget's text size on both
  sides.

## Assets and themes

- The asset registry an Image/Icon widget (and a themed background) validates
  against is imported, not hand-declared, the same boundary-script pattern as
  physical-part visuals but for the design pack instead of Blender assets:
  `scripts/assets/import-display-assets.py` is the only thing that ever sees the pack's
  own working-folder paths. It reads the pack's manifests
  (`Custom UI Kit/asset-manifest.json`, `player-controls-reference.json`, and
  the pack root's `manifest.json` for the themed player-control sets), refuses a
  manifest path that escapes the pack root or names a missing file, derives each
  glyph's dimensions from its SVG viewBox rather than a restated number, and
  copies only vector masters and theme JSON — never the pack's PNG rasters,
  which are regenerable and would commit sizes/tints a screen may never bake —
  under `public/display-assets/`, emitting a generated
  `src/build/generated/displayAssetCatalogueData.ts` that
  `src/state/displays/displayAssets.ts` wraps with the runtime contract (id, category,
  slot kinds, dimensions, tintability, format, site-relative `file`, display
  classes). `normalizeDisplayAssetId` is the one place an untrusted document's
  asset id may be kept: widget property normalization and the theme background
  both resolve through it, so a foreign path, a retired id, or a non-string is
  dropped at the import boundary rather than persisted as a dangling reference,
  and a widget naming a missing asset reports which id is missing instead of
  drawing a blank square. `displayAssetFlashCost` prices a bake by the size a
  widget actually draws at, not the asset's native size — an 8-bit alpha mask
  for a tintable glyph, RGB565 for a background, zero for anything never baked
  (theme tokens, template previews) — mirroring how pattern thumbnails price
  themselves elsewhere. Like node cards and board
  renders, the pack is excluded from the PWA precache and runtime-cached on
  first use. Button and Toggle are not Image/Icon but still draw from this
  registry, gated by a `presentation` property (`text` | `icon` | `text+icon`)
  rather than a dedicated widget type: `DisplayWidgetPreview.tsx`'s
  `controlIcon` resolves art only when `presentation` isn't `text`, and falls
  back to the label whenever the resolved `assetId` is empty or names a retired
  asset: an icon-only control drawing nothing would be indistinguishable from a
  broken one, so it keeps its text instead.
- A theme preset (`src/state/displays/displayThemePresets.ts`) is applied, not
  referenced: `applyDisplayThemePreset` copies the pack theme's concrete colours
  into the document's own `DisplayTheme` at pick time rather than storing a live
  pointer to the pack, the same reasoning that keeps an asset *id* in a document
  and resolves its file through the registry — so a workspace stays readable
  pack-uninstalled and a retired pack theme can't leave a saved document
  unrenderable. It deliberately keeps the document's own `font`/`fontSize`
  across the swap, since those are a screen's legibility choice, not the theme's
  identity. The pack expresses `inactive`/`disabled` as opacities, not colours
  the studio's five-state model needs; `displayThemeFromPackTokens` derives both
  once by blending `textMuted` toward `surface` through `mixDisplayColors` (the
  same blend `displayTheme.ts` resolution and the LVGL emitter already use), not
  restated as literals per theme.
- A muted widget state (`inactive`/`disabled`) is set back by its text colour
  and its `opacity` alone — both the DOM preview and the LVGL emitter apply
  `opacity` — never by additionally washing the state's surface toward its own
  text colour, which double-applies the fade and can crush contrast to
  near-nothing. `resolveDisplayThemeTokens` in `displayTheme.ts` shares one
  `MUTED_SURFACE_WASH = 0.14` constant between the `inactive` and `disabled`
  surface blends for this reason; `disabled` previously used 0.72 on its own and
  produced 1.14-1.39 text/surface contrast in every launch theme.

## Templates

- **Wiring a template's controls to the graph is a plan-then-apply pair**
  (`state/displays/templateControlPlan.ts` decides what should be wired; the similarly
  named `codegen/displays/templateControlRouting.ts` is unrelated — it resolves the
  controls a template *sketch* already has), split so the plan stays pure and
  testable apart from its side effects. `src/state/displays/templateControlPlan.ts`'s
  `templateControlPlan(panel, document, nodes, edges)` decides, for one panel's
  screen design, which widgets carrying a stamped `controlRole`
  (`TEMPLATE_CONTROL_ROLES`, written by `applyDisplayTemplate` at placement time
  and read back by `widgetControlRole` — keyed by label only at that one
  placement moment, never again, so renaming "Next" to "Skip" cannot un-wire it)
  have exactly one unambiguous destination; it returns `{ wires, unrouted }`,
  and every refusal carries a human reason rather than silently doing nothing.
  The destination comes only from the edge wired into the panel's own Display
  input (resolved to a `DisplaySignalKind` through `DISPLAY_SOURCE_NODE_TYPES`)
  — never from canvas proximity — so an unwired panel is left alone with a
  reason instead of a guess. `ROLE_TARGETS` maps each role x source kind to a
  target port plus an optional `adapter`: `outputBlackout` needs `invert`,
  because a Blackout toggle is true-means-dark and an LED output's `enabled` is
  true-means-lit, and the fix is a placed `Not` node the user can see, select
  and delete — never a silent flip inside the wire. `transportVolume` lands on
  `PatternMaster`'s own continuous `volume` property input, so a single absolute
  volume slider needs no Player Controls — the bundle is still the route for chained
  physical controls and volume-step buttons. Where the source has a free
  Controls input (Music Player, Pattern Slideshow, an LED output) the plan
  returns `controlsWire` and the applier draws that one Touch Controls wire
  instead of per-control cables, since `designControlBundle.ts` already carries
  every role-stamped control on it; the cables (and Blackout's `Not`) are the
  fallback when Controls is taken. A Toggle needs no adapter: every
  press-reading input counts a screen Toggle's taps via `toggleWidgetSource`
  rather than edge-detecting its value, because a template binds Play's Set to
  `playing` and reading the value echoed every transport change back as a press
  (in-app Play started the track and the panel paused it). The plan is
  idempotent by declining any destination port that already has something wired
  to it, including its own wire from a prior run, and by checking the control's
  own source output too — so re-pointing a panel from a player to a slideshow
  leaves the old wires untouched rather than retargeting or doubling them.
  `connectTemplateControls(panelId)` in `graphStore.ts` is the apply half: it
  draws the edges, exposes each target's property-input socket through
  `exposableInputsFor`/`normalizeExposedInputs` (an action/property input is a
  field until something is wired to it), places the `Not` adapter beside the
  panel — offset per adapter so two on one screen stay separately clickable,
  never stacked on the origin — and folds the whole thing into one undo step.
  `src/state/displays/__tests__/templateControlPlan.test.ts` covers the plan;
  `src/state/displays/__tests__/connectTemplateControls.test.ts` covers the store
  action's side effects (sockets drawn, single undo, idempotent rerun, a manual
  rewire respected). A template should just work, so three things follow from
  the one Controls wire. A `useGraphStore.subscribe` in `graphStore.ts` runs the
  plan again whenever a panel's Display input is *newly* wired (edge id new,
  both endpoints already on the canvas, so a load or undo never re-adds a
  Controls wire someone removed) and draws only the single Controls wire
  uninvited — the cable fallback stays behind Graph Health's button.
  `displayDocumentTouchOutputPorts` marks a role-stamped control's port
  `carriedByControls`, and `StudioNode` hides such a port unless something is
  wired to it, so a template's Play/Next/Volume do not appear as outputs to
  connect one by one. And `inertControlIssues` treats those controls as live
  once the Touch node's `controls` output is wired; while it is not, they are
  reported once per panel (`template-controls-waiting-<panelId>`) with a
  `connect-template-controls` repair, or with the plan's own refusal reason when
  there is nothing to connect to. See
  [direct controls and LED output status](../../design/direct-controls-and-output-status.md#8-auto-wire-templates-and-fixed-layouts),
  which records why Blackout and Play/Pause arrive through visible adapter nodes
  rather than direct edges. A `level` control in the bundle (Volume, Brightness)
  reports nothing until a finger has actually moved its widget:
  the Touch node's bundle loop (`src/nodes/input/evaluate.ts`) gates a level field on
  `runtime.readDisplayWidget(designId, control.widgetId)?.touchCount > 0`, not
  just presence in the document, because inserting a template (LED Performance's
  Brightness, Now Playing's Volume) used to publish the slider's resting
  position immediately — blacking out the LEDs or muting the player the instant
  the screen was wired, before anyone had touched anything. Firmware holds the
  same line: `designControlBundleEmit` gates `hasBrightness`/`hasVolume` on the
  widget's LVGL `taps` count (which `_cdEvent` now bumps for a slider or dial as
  well as a Toggle, and never for a Set write), and a Slider/Dial's **Starts
  at** (`initial`, resolved once by `displayControlStartValue` in
  `displayRegistry.ts`) is where the preview rests it, the renderer draws it and
  the LVGL emitter seeds it.
- A display template's composition choice (which widget set a size resolves to)
  is decided in exactly one place,
  `templateComposition(template, width, height)` in `displayTemplates.ts`,
  called by both `applyDisplayTemplate` (placing it) and
  `canonicalDisplayTemplateBounds` (sizing it) — the two disagreeing would mean
  a screen reflowing into a layout it can never be placed in. `DisplayTemplate`
  carries an optional `squareWidgets`; a square panel falls back to
  `portraitWidgets`, not `widgets`, because portrait is already authored 240
  wide (nothing to clamp horizontally), while landscape is 320 wide and clamping
  it slides every right-hand widget onto its neighbour. Only seven of ten
  templates whose portrait layout overruns 240 rows declare `squareWidgets`; the
  other three deliberately don't, and `displayTemplateGolden.test.ts` asserts
  that correspondence so the absence stays a decision.
- `templateComposition` takes the glass's `round` fact as its fourth argument
  and may return `undefined`: this template has no layout for this glass.
  `applyDisplayTemplate` then places nothing and
  `displayTemplatesForSource(kind, glass)` does not offer it, so never clamp a
  composition onto a glass it was not authored for. Three optional
  compositions cover the other kinds of glass:
  - `smallWidgets`, for a glass with a side under 200 pixels
    (`isSmallTemplateGlass`). Authored inside a 128-pixel square
    (`TEMPLATE_SMALL_BOX`) and centred by a whole number of grid lines, so one
    composition serves 128x160 at every rotation and 128x128. Readings only:
    three touch targets are wider than the glass. A template that is all
    controls declares none.
  - `narrowWidgets`, for a glass with a side under 128 pixels, such as the
    0.96-inch 80x160 ST7735. Authored inside an 80-pixel square
    (`TEMPLATE_NARROW_BOX`) and centred the same way. A reading needs 32 rows,
    so each holds the two or three readings that say most.
  `smallAndRoundTemplates.test.ts` measures every small and narrow reading at
  its widest (each digit the font's widest, a clock at HH:MM:SS) in the
  pinned Montserrat against its box less the border, so a reading that would
  wrap out of sight fails there.
  - `roundWidgets`, for a round glass. Authored for the circle inscribed in a
    240-pixel square; every corner of every box is at least `ROUND_GLASS_EDGE`
    inside it, so a row is only as wide as the circle is at its height, and
    every row is centred. It may leave out a widget the circle has no row for
    (LED Performance has no heading).
  Both use only widgets of the full template, in its order, so the label-keyed
  bindings hold. `canonicalDisplayTemplateBounds` recognises a centred
  composition wherever its glass put it, and returns nothing when the target
  composition has a different widget count: the bounds pair by position, so
  that screen takes the ordinary resize. The round fact is the panel part's,
  not the drawing's: pass `geometry.controller.round` to
  `resizeDisplayDocument` and `applyDisplayTemplate`.
  `displayLayoutIssues` takes the same fact as its fourth argument and adds a
  `bezel` warning for a hand-placed widget whose content leaves the inscribed
  circle (`roundGlassShows`). It measures against the glass edge itself, not
  `ROUND_GLASS_EDGE` inside it: that margin is how the templates are authored,
  not a limit on the author. Every widget fills its box, so a fill corner cut
  by the glass is not warned; what carries meaning is judged:
  - Text, Numeric Readout and Timecode by their lines of text, placed by
    `displayLabelLayout` with Montserrat's advance widths from
    `montserratMetrics.ts`, LVGL's break characters and the widget's
    alignment: the same layout the emitter pads the label to. A reading is its widest: each digit the face's widest, a
    Numeric Readout at 0, min and max, a Timecode as M:SS or H:MM:SS. A Text
    whose words come from the graph (bound, or its input wired:
    `displayLiveTextWidgets`) is judged by its box.
  - A Dial and an Arc Gauge by their ring (`displayGaugeGeometry` for the
    gauge, the shorter side for the Dial).
  - A caption by its own line.
  - Anything else by its box with the theme's rounded corners.
  - A Container is skipped, and an Image/Icon covering the whole glass is a
    backdrop.
  A new widget that draws something other than its box needs its own arm
  there. Graph Health raises the same finding once per round panel showing
  the design (`roundGlassValidationIssues` in `validateGraph.ts`, id
  `<panel>-round-glass`), naming the widgets and carrying `screenDesignId`.
  `montserratMetrics.ts` is generated from the pinned LVGL's font sources by
  `scripts/displays/generate-montserrat-metrics.py`, which refuses a library
  of another version; regenerate it when `_LVGL_VERSION` moves.
  `roundGlassWidgets.test.ts` holds it.
  `smallAndRoundTemplates.test.ts` holds all of it, and
  `npm run gen:display-sheets` draws `templates-240x240-round.png` and the
  three small sheets.
