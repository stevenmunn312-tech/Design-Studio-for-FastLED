# Touch controls, direct inputs and LED output status

How a control on a screen, a physical part or a template reaches the property
or action it changes, and how a panel reports an LED output. Parts, content
sources and firmware are in [displays](displays.md). Contributor rules are in
[custom screens](../development/patterns/custom-screens.md).

Status: implemented and compiled. The feature is experimental until its bench
evidence lands (see [bench backlog](../plans/bench-backlog.md#controls-displays-and-boards)).

## Model

The graph shows which control changes which value. Every interactive widget
makes a named, typed output on the panel's paired **Touch Screen** node
(`TouchInput`). Wire it straight to the property or action it controls. Text,
pictures and readouts produce no output.

```text
Juggle: Frame ----------------------> LED String: Frame
Touch: Speed -----------------------> Juggle: Speed
Touch: Brightness ------------------> LED String: Brightness
LED String: Display ----------------> TFT Display: Display
Physical Button: Pressed -----------> TFT Display: Enabled
```

The button enables the panel while held. A Toggle widget, or a button through
Trigger in Toggle mode, gives persistent on/off.

Rules to keep:

- The panel owns its design and physical config. The Touch node owns the
  interaction outputs and names its panel. No document node, no mount wire.
- Widget names are labels, not identities. Renaming or rearranging keeps wires.
  Removing a wired widget names the connections it removes and is undoable.
- A compact Touch node shows connected outputs and a way to reveal the rest.
  Collapsing never changes connections.
- A property has one value source. A second wire is refused with a reason
  (`completeConnection`); combine with an explicit mix, select or logic node.
  One source may feed several destinations.
- Port colour comes from the data type, before and after connection.
  Dragging marks compatible, blocked and adapter-needed targets with labels as
  well as colour. Same-type range mismatches hint Map Range.
- Playback and show actions belong to the player or generator; fixture
  brightness and blackout belong to the LED output. Show-wide brightness, if
  offered, is labelled **Show brightness** and composes once with fixture
  brightness.
- Only runtime-controllable fields get sockets. Pin assignments, hardware
  models, memory allocation and other rebuild-only settings are excluded, and
  an unsupported target is explained rather than shown as an inert socket.
- A disabled panel is dark, reads no touch and rests its outputs. A panel whose
  own Touch node is the sole origin of its Enabled signal cannot be turned back
  on from the glass. `findPanelEnableRecoveryIssues` warns (not errors). It is
  never auto-repaired, because waking on the next press or forcing a toggle
  momentary would change what Enabled means on that panel.
- Preview and firmware behave the same. Hardware stays root-owned.

## Property inputs

**Expose input** (context menu, a visible **Expose input...** affordance, or
dropping a wire on the row) draws a socket for a property. Nothing is declared
until the evaluator and every generator read the property through that port.

- The registry is `src/state/propertyInputs.ts`; the declaration, exposure and
  three-part read rules are in
  [graph and nodes](../development/patterns/graph-and-nodes.md#property-inputs).
  An edge always overrides the visible list; a wired socket cannot be hidden.
- A wired row shows its source and offers trace and disconnect. Disconnecting
  restores the saved manual value. Read order is wire, then field, then literal
  in preview, normal sketch and show controller (`ledOutputManualRuntime`).
- Main data ports (`frame`, `display`, `audio`, `field`, `patternset`) are
  always visible. Optional tuning properties and actions start hidden.
  `runtimeControlScope.test.ts` holds this over the catalogue.
- Integer inputs are bounded then rounded once at the consumer, in preview and
  firmware alike.
- Live versus bake-time: `src/state/player/runtimeControlScope.ts` lists live
  fields (Music Player and Slideshow `autoChange`/`minTime`/`maxTime`/`transitionSec`/
  `beatTransitions`/`energyPacing`/`dwellsAndBursts`; Music Player `volume`; Slideshow
  `audioReactive`; Player Particles fields; LED output `enabled`/`outputBrightness`;
  every display's `enabled`, and a segment module's `showColon`). Authoring knobs
  baked at Generate stay off it, so a socket never works in preview and
  compiles to a frozen value. Group instances' published ports stay visible.
  Inner sliders are live only while the group is evaluated as a subgraph.
- A switch that changes the picture or the show while it runs is wireable (Flip X,
  Wrap, Filled, Glow, a zone's Enabled). `wiredSwitches.test.ts` proves each one in
  preview and in the sketch. Setup and debug switches (Serpentine, Dither, Pull-up,
  Serial Debug) are not: there is nothing for a wire to change once the board runs.
- Not exposed: selection and text fields. Each needs a code change per node.

### Actions

| Action | Kind | Behaviour |
| --- | --- | --- |
| `ledToggle` | momentary bool | Edge on press; debounced in `transportBridge.ts`; toggles the per-output blackout latch |
| `brightnessUp` / `Down` | momentary bool | Edge; fixed step; held repeats |
| `playPause`, `next`, `previous` | momentary bool | Edge; debounced |
| `volume` | continuous float | Level 0-1 |
| `volumeUp` / `Down` | momentary bool | Edge with repeat |
| `patternSelect` | continuous float | Encoder detents |
| `patternPrevious` / `Next` | momentary bool | One step per press; a transition, or a cut mid-transition |
| `masterSpeed` | continuous float | Level 0-1, accumulated |

Edge detection is shared between the evaluator's `PlayerControls` and the
firmware's `CtlEdge`/`CtlDetent`. Debounce and repeat live in
`transportBridge.ts`. One `pressed` output reaching the same action both
directly and through an upstream Player Controls is a deploy-blocking error;
two separate buttons on one action are valid.

### Execution paths

| Destination | Normal | Show | SD player |
| --- | :---: | :---: | :---: |
| LED output `enabled`/`brightness` | yes | yes | no (transport owns it) |
| LED output actions | yes | yes | no (use Player Controls) |
| LED output `controls` bundle | yes | yes | yes |
| Display `enabled` | yes | yes | yes |
| Juggle `speed`/`count`/`palette` | yes | yes | yes |
| Player transport actions | n/a | n/a | yes |
| Slideshow actions | n/a | yes | n/a |
| Slideshow `interval` | yes | yes | n/a |
| Master Speed | yes | yes | no |

The SD player refuses direct LED-output field and action wires by name and
points at Player Controls. Show builds accept only controls that target the
slideshow's rendered LED outputs.

## Player Controls

Player Controls (code id `ControlMap`) is the semantic boundary between
physical inputs and playback: buttons, pots, encoders and touch widgets wire
into named functions and one `Controls` bundle goes on to the destination. It is
optional: it adds conversion, a compact bundle, chaining (`controlsIn`),
debounce/repeat settings, volume steps and multi-destination wiring. Direct
named action inputs exist on Music Player, Performance Generator, Pattern
Slideshow and LED output. Music Player has a direct continuous `volume`.
Transport commands and LED toggle are rising-edge events; absolute volume and
brightness are normalised levels; up/down inputs make deltas. Do not mix an
absolute input and up/down inputs for one setting in a chain: the absolute
source keeps reasserting its position (validation warns). Pattern selection
through the same bundle is in
[pattern shows](pattern-shows.md#the-player-owns-the-selection-not-the-panel).

- `playerControlAssignments.ts` owns the catalogue. Each function names the
  `PlayerControlDestination` kinds that act on it. Play / Pause, Previous, Next
  and Volume show by default; others appear through **Expose input**.
- `controlChainSinks` (`playerDisplays.ts`) finds what a chain reaches. Graph
  Health warns on a wired row no reached destination can act on, and on a
  button wired to a continuous row or a knob wired to a press.
- Fixed music touch wires named Touch outputs straight to action inputs or
  sends the Controls bundle through Player Controls. A screen design does not
  acquire the fixed transport actions; those outputs rest.
- A design fills the Controls bundle from widgets a template gave a job
  (`controlRole`) via `designControlBundle.ts`, read by the evaluator, all
  three generators and validation. Previous/Next map to track steps (or
  pattern steps for a slideshow); Play/Pause and Blackout are actions; Volume
  and Brightness are levels. A Button presses on its rising edge. A Toggle
  presses on a finger's gesture count (`touchCount` in preview, `taps` in
  LVGL), never on its value, because Set feedback moves the value and would
  echo as a press. A widget with its own wired output leaves the bundle.
- A `level` control reports nothing until a finger has moved it (gated on
  `touchCount > 0` / `taps`), so inserting a template never blacks out LEDs or
  mutes the player on wiring.

## Template auto-wiring

`templateControlPlan` (`state/displays/templateControlPlan.ts`) decides;
`connectTemplateControls(panelId)` (`graphStore.ts`) applies. Distinct from
`codegen/displays/templateControlRouting.ts`, which resolves a sketch's
existing controls.

- Roles (`TEMPLATE_CONTROL_ROLES`) are stamped when a template is placed and
  survive renames. A role is coarser than a port (`transportNext` is one gesture).
- The destination is the node wired into the panel's Display input and nothing
  else. No guessing from labels, proximity or a sole LED output. An unwired
  panel is left alone with a reason.
- When the destination's Controls input is free, the plan returns one
  `controlsWire`. Otherwise it draws a cable per control. Blackout uses a
  visible, deletable `Not` (control true means dark, `enabled` true means
  lit). Play/Pause needs no adapter because toggle taps are counted.
- Idempotent by declining an occupied input (including its own earlier wire)
  and a control that already drives something. It never retargets or
  overwrites; re-pointing a panel leaves old wires alone. Everything lands in
  one undo.
- Newly wiring a panel's Display input draws only the single Controls wire
  automatically (a load or undo never re-adds a removed one). Role-carried
  ports are hidden unless wired (`carriedByControls`). Unconnected template
  controls are reported once per panel with a **Connect template controls**
  repair or the plan's refusal reason.
- Read-only layouts and panels without a design have no widgets with roles, so
  nothing is wired.

## Wire-first controls

A control is created by wiring it. Dropping a wire from the Touch node's
trailing **Add control** socket onto a property row mints the widget, fully
specified, and the edge in one undo step.

- The destination property knows type, range, step, label and default.
  `touchControlPlan` (`wireFirstControls.ts`) derives: `float` with a slider
  meta gives Slider, `bool` gives Toggle, an action gives Button, a colour input
  gives Colour Picker (starting at the existing colour). A colour port counts
  when one `#rrggbb` property or three numeric channels back it. Refusals:
  `not-a-property-input`, `unsupported-type`, `disabled`, `already-driven`.
- The socket's `dataType` is `newcontrol`, which `portsCompatible` matches to
  nothing. `connectionTargetHint` and `onConnectEnd` branch on that handle and
  run `touchControlPlan`; otherwise valid drops read as type mismatches.
  `connectWireFirstControl` picks the host (Touch node or Web Remote).
- The widget has no `bounds`. It appears in the designer's **Connected** group
  (widgets with no bounds, derived, no second registry). Clicking places it at
  `firstAvailableBounds` through `placeTouchControlIn`. Deleting a placed wired
  control returns it to the group; deleting the group entry is the real
  removal and asks first. Cut stays destructive.
- Holding Ctrl/Cmd on the drop also places it, only when
  `visibleLiveTouchScreen` shows that same panel. The row hint offers the
  shortcut only where the gate would grant it
  (`ConnectionDragHint.canPlaceOnVisibleScreen`).
- Range adoption (`adoptedControlRange`) runs at connect and at placement,
  gated by `displayControlIsUnconfigured`. A deliberately coarse range is
  never silently reverted; use the **Match target range** repair.
- `bounds` is optional on `DisplayWidget`; `DISPLAY_DOCUMENT_SCHEMA_VERSION`
  stays 1 because bumping would drop every saved design. Every walk over
  `document.widgets` means ports (all) or pixels (`placedWidgets` only).
  `overPlacedWidgets` narrows `displayEditor.ts` once. Index pairings
  (`resizeDisplayDocument`, `firstAvailableBounds`, the baked-asset
  `widgetIndex` in `customDisplayResources.ts` vs `customDisplayLvglCpp.ts`)
  must count the placed list or fail silently.
  `unplacedWidgets.test.ts` holds this.
- Only seven widget types are controls (an `out` role): Button, Toggle,
  Slider, Dial, Choice Strip, Step Control, Colour Picker
  (`displayWidgetIsControl`). Rules like "no connection means not available"
  apply only to them. Bound readouts mint no port.
- **Inert state.** `displayControlInertReason` returns `unplaced`,
  `unconnected`, `target-disabled` or `null`. The wire (`GlowEdge`) and the
  widget share it. Widgets show a fade plus a neutral dashed outline (dimming,
  not a status hue, so colour-blind users and type colours are unaffected).
  Graph Health warns on a placed widget nothing drives (repair
  `place-touch-control`) and a connected widget nothing draws. It does not
  warn on `target-disabled`. Nothing is auto-deleted.
- One control per property: a second wire is refused with a reason because
  there is no honest precedence between two writers.
- Rejected: auto-place on connect (it stacks widgets on a design in progress);
  choosing the target in the inspector (a control can target any property on
  any node, which a wire expresses better; readouts bind by field because they
  have one source); one Touch port per binding (it rewrites what a Touch port
  id means).

## Live touch screen

**Run** is an overlay, not a designer mode. `openLiveTouchScreen(displayId)`
(`uiStore.ts`) returns to the Graph workspace and floats `LiveTouchScreen`
(`src/components/DisplayEditor/`), a draggable window at true pixel size, with
**Edit design**. `DisplayRunSurface.tsx` is the live renderer;
`DisplayRuntimeWidgets` is the one widget renderer shared with the panel
thumbnail. The designer is one mode.

- `liveTouchScreenDisplayId` survives tab switches. "Open" and "on screen" are
  different; every consumer asks `visibleLiveTouchScreen(state)` (display id
  set, `workspaceMode === 'graph'`, graph view). The overlay guard and the
  Escape handler both read it. Asking "open" made Escape on the Hardware tab
  close an invisible overlay.
- The title bar is a grip and a close button; the dialog's accessible name is
  `"<panel> touch screen"`. Drag clamps at all four edges. Position is not
  persisted. The overlay exercises the browser model; it sends nothing to
  hardware.
- A touch-driven property row stays editable (`disabled = wired &&
  !drivenByTouchWidget` in `StudioNode.tsx`). A value typed there goes through
  `writeControlDriverValue`: for an untouched control it is only where the
  control rests (no touch counted, so a level stays uncommanded); once a finger
  has set the control, the row moves it as a finger would. Connecting seeds the
  widget from the property's current value.
- Touch values outlive the designer. Runtime reconciliation hangs off the
  `displayDocuments` registry identity (`useGraphStore.subscribe`), so widget
  ids reused after a delete never inherit the old reading. Undo/redo and load
  replace the registry without `setDisplayDocument`; the subscription covers
  them.

## On-glass widget labels

**Show Label** is a checkbox on every widget. A widget's label is drawn once:
off, it is the widget's own content; on, it moves out to a caption and the body
falls back to nothing (`displayWidgetShowsLabel`,
`displayWidgetOnScreenCaption`, `displayWidgetBodyFallback`). No per-type
table may decide where a label goes.

- Off by default (missing means off). The caption sits inside the authored
  box, so default-on would re-lay out every saved design and show "Slider" on a
  new widget.
- The caption's strip comes out of the widget's box.
  `displayWidgetCaptionLayout(widget, fontSize, height)` resolves caption font
  size, row height, gap and offset in pixels. The DOM preview and the LVGL
  emitter use the same numbers. Anything meaning "the widget's own size" reads
  `displayWidgetContentBounds` (emitter pos/size, baked icon height).
- The caption pins its own, smaller font size (`customDisplayFontSizes`).
- A box too short for both drops the caption in both renderers and
  `displayLayoutIssues` says so.
- Preview trap: the wrapper is a grid with `place-self: center` on the body.
  A flex `1 1 auto` stretched slider tracks.
- The shrunken touch target is deliberately not reported: the emitter has never
  called `lv_obj_set_ext_click_area`. Restore it in the emitter first.
- Compiled on a classic ESP32 (7 October 2026,
  [record](../reports/compile/displays.md#captions-and-starts-at-7-october-2026)).

## LED output status

Every LED output form has a `display` output carrying a `LedOutputStatus`
(`ledOutputRuntime.ts`): `name` (the output's own label via
`nodeDisplayLabel`, never `node.data.label`, since nothing persists a node
label and a blend means no single pattern name), form label, LED count
(`outputLedTotal`) and the **effective** `enabled`/`brightness` from
`composeLedOutputRuntime`. A screen showing a knob position while blackout
holds the fixture dark would mislead.

- Renderings: **LED Status** layout on colour panels and OLED (one geometry
  function per class; `ledStatusFixtureText`/`ledStatusLevelText` shared).
  Segment modules show `renderSegmentLevel`, whole percent of effective output
  0-100 (blackout reads 0). Panels with room draw BLACKOUT beside the level
  the fixture would return to. Custom widgets bind through `LED_OUTPUT_FIELDS`
  (`normalSketchSourceExpressions` in firmware).
- A show latches status with the pixels. A player reports the driven output's
  wired Enabled and Brightness, or its manual settings, and does not fold in
  master brightness. An undriven output
  stays unresolved (warning). Omitting the status provider keeps that warning
  so nothing paints an empty LED Status.
- Terminal registries derive from "inputs, and no outputs or the output
  category". That keeps the fixture and its upstream graph from being pruned
  when the Display socket exists. `Display` is a real port so the panel sorts
  after the output.
- `ledOutputStatusDisplay.test.ts` covers wired and unwired, two fixtures,
  every form and brace balance.

## Evaluation order

`src/state/player/controlPhases.ts` states seven phases once. The **input**
half (sample touch, snapshot controls, sample IR) must close before anything
acts on it, so every binding, including feedback across two screens, reads one
snapshot. The **output** half (resolve, apply, publish, refresh) may run more
than once per pass (the SD player repaints on its track-advance exit).
`controlPhaseOrder.test.ts` asserts it over all three generators' output with a
negative control.

- Prior-sample boundary: touch sampling reads the panel's Enabled latch, which
  the apply phase writes later, so on the one frame Enabled changes they see
  the previous value. This avoids evaluating one expression at three sites.
- `cppGenerator.ts` drops only edges whose `targetHandle` parses as
  `widget:<id>:<role>` from the topological sort, never `display` or
  `enabled` (`emittedDeclarationOrder.test.ts`). Other cycles stay errors.
- A held control keeps the finger's value against a second control writing the
  same `set`, and hands over on the next sample after release
  (`synchronizedUpdateLines`).

## Reference workflows

1. **Live graph (normal sketch):** the diagram above. Juggle starts with Speed
   hidden. The slider adopts its range on first connection or offers **Match
   target range**. Disconnecting restores Juggle's saved value.
   `directControlWorkflow.test.ts`.
2. **Collection slideshow:** Slideshow Frame to two fixtures; a pot on one
   fixture's Brightness; a button to Slideshow **Next Pattern**; an encoder to
   **Pattern Select**; Slideshow Display to an OLED Pattern Browser (it reports
   the cursor, it does not own it). Master Speed takes bounded scalar sources;
   interval is live; order, transition style and seed are bake-time.
   `directControlDimmingWorkflow.test.ts`.
3. **SD music player:** touch Volume to Music Player `volume` directly;
   Play/Pause through a Trigger (Changed); fixture brightness only through
   Player Controls to Music Player Controls. A dialled-down LED output is
   refused by name.
4. **Template auto-wiring:** as above. For LED Status on an LED output panel:
   Brightness direct and Lights through `Not` to Enabled.

`templateControlPlan.test.ts` and `connectTemplateControls.test.ts` cover the
last. Compile evidence:
[display compile checks](../reports/compile/displays.md#step-10-representative-sketches-15-september-2026)
and [control graph compile checks](../reports/compile/patterns-and-shows.md#control-graph-compile-checks).
These are software checks, not hardware evidence.

## Open work

- Hardware evidence for direct controls and captions is tracked only in the
  [bench backlog](../plans/bench-backlog.md#controls-displays-and-boards).
- Selection and text property inputs; boolean pulse inputs (as momentary
  actions).
- Restore `lv_obj_set_ext_click_area` in the emitter before reporting
  shrunken touch targets.
