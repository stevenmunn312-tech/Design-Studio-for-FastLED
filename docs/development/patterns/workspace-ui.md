# Workspace UI

The workspace tabs and First project guide, and layout traps jsdom cannot catch,
each held by a test that reads the stylesheet.

## Node reference assets

- Generate one node's help illustrations with
  `npm run gen:node-cards -- --only PatternMaster`; it preserves unrelated assets and
  the gallery index. A card title too long for its header steps down from 14px to as
  little as 11px before it is cut (`TITLE_SIZES`). The generator uses the shared
  exposable-input helpers, so hidden action sockets stay hidden unless connected in an
  example.
- The card generator draws the node as `StudioNode.tsx` does. Header badges, preview
  notes, node widths, the hardware-widget type list and the inline-editor property
  filter live in `src/components/Canvas/studioNodeChrome.ts`, shared by the live node
  and the generator: change them there only. The generator's layout numbers (row
  heights, badge metrics, socket positions) were measured from the live DOM at zoom 1;
  re-measure after a `StudioNode.module.css` change.
- Bespoke node bodies (music library, transition picker, pattern collection, audio
  source picker, ...) draw on the card as a dashed placeholder of the body's measured
  default height (`EMBEDDED_UI` in the generator). A new body component needs an entry
  there.
- Part thumbnails travel inside the card as data URIs, since an `<img src="card.svg">`
  never fetches external resources. `scripts/run-ts.mjs` loads
  `.webp`/`.png`/`.jpg`/`.svg` imports as data URLs for that reason.
- Every node's help page is hand-written in
  `src/components/HelpModal/reference/<category>.ts` (overview, optional set-up steps,
  per-port copy, Try it live example). There is no generic fallback, so a new node
  fails `NodeReferenceCoverage.test.ts` until it has an entry; see
  [node reference layout](../../design/node-reference-layout.md). Property copy comes
  from `propertyDescription`. Property groups must retain ungrouped settings such as
  Volume.
- Generated help SVGs have stable URLs. Keep their service-worker cache network-first
  with an offline fallback so updated illustrations reach installed clients.

## Workspaces and guides

- The board selector strip (`src/components/Hardware/BoardSelector.tsx`, a `tablist`
  named "Boards") appears at the top of the Hardware pane, above the Build Diagram's
  wiring header and in the Upload tab's deploy controls whenever the project has two or
  more Board nodes. It sets session-only `activeBoardId` in `uiStore`, which resets to
  the primary board on project load. Reuse it rather than drawing a second picker, and
  keep it in flow (the Hardware pane insets it like the stage) so the bench shrinks
  beneath it. See [hardware and Build Diagram](hardware-and-build-diagram.md#several-boards).
- The four workspaces are `WorkspaceMode` in `uiStore.ts`
  (`'hardware' | 'build' | 'graph' | 'upload'`), selected by
  `src/components/Layout/WorkspaceTabs.tsx`. Landing rule, `hardwarePaneTab` alias, tab
  announcements and sidebar hosts: [workspace layout](../../design/workspace-layout.md).
  Traps:
  - `useChangedElsewhere` has one change signal per tab. A new tab announcing its own
    changes adds a count to `changedTabs`, never a `setFlash('graph')`; the active tab
    is always filtered out.
  - The deploy controls portal into `UPLOAD_CONTROLS_HOST_ID`; the popup's two overlay
    dialogs stay outside its `controls` column, because the sidebar's
    `will-change: transform` would confine a fixed-position dialog to the sidebar width.
  - The display editor is a sub-view of Graph (`designWorkspaceView.kind === 'display'`).
    Every `uiStore` action that changes the workspace (tabs, Build Diagram, Hardware
    shelf and board menu, reveal in graph) must
    dismiss it through `leavingDisplayEditor`. History follows the editor while it is
    open (`enterDisplayHistoryScope`), so a missed dismissal makes Ctrl+Z hit the
    document's empty stack instead of the graph's.
  - Run lives outside the editor (`openLiveTouchScreen`, `LiveTouchScreen`,
    `DisplayRunSurface`). Ask `visibleLiveTouchScreen(state)`, not "is it open", in the
    overlay's render guard and `App.tsx`'s Escape handler. Touch values persist across
    Run and Edit, so `resetDisplayRuntime` has no production caller and
    `retainDisplayWidgets` reconciles from one `useGraphStore.subscribe`. Contract:
    [touch controls](../../design/touch-controls.md#live-touch-screen).
  - `.graphPane` (`src/App.tsx`) is a plain block container, not flex, so a full-canvas
    root declaring only `flex: 1` sizes to its content. Every root (`NodeGraphCanvas`
    `.canvas`, `HardwarePane` `.hardwarePane`, `DisplayEditor` `.editor`,
    `BuildDiagramWorkspace` `.workspace`) must also set `height: 100%`; jsdom has no
    layout (a 900px window measured a 5245px Build Diagram grid).
    `src/components/Layout/__tests__/workspaceHostFill.test.ts` asserts the four roots and
    the block-host premise; relax it if `.graphPane` becomes flex.
- The optional **First project** guide (`src/components/FirstProject/FirstProjectGuide.tsx`)
  reads every step off the project in `src/utils/firstProjectSteps.ts` rather than
  ticking steps itself, so work done with it closed still counts, and each step's button
  opens the tool that already does that job. `firstProjectGuideStore.ts` remembers only
  what the project cannot say: skips, visibility, the `appearanceFingerprint` baseline
  (settings and wires, never positions; reset by `startFlow`'s `noteFreshStart`) and
  whether a project upload finished (`uploadStore.statusIsProject` is false for a
  `cache: false` instrument flash, which must not count). The guide is a bottom strip
  between the two floating side panels (`--guide-left`/`--guide-right`); its measured
  `stripHeight` becomes the graph canvas's bottom inset for fit frame, minimap and zoom
  controls, and lifts the Hardware bench's hint, wiring-diagram link and zoom controls
  (`guideLift` in `HardwarePane.tsx`); a new control at the foot of a workspace needs the
  same lift. Its blocker count is what Checks counts (`buildGraphDiagnostics` errors, then
  the deploy gate), as the Upload tab's Graph row does: the gate alone leaves out an LED
  output with nothing wired to it, and the guide then sent that project to Check capacity.
  While anything blocks, the step's button opens Checks (`open-checks`), not Upload. **All steps** opens the full list above it. With no saved project and no
  prior start choice, `App.tsx` opens the Start Gallery automatically. The guide opens
  unasked once only: the first time the recommended starter is loaded from the Start
  Gallery (`offerOnce`). Showing or closing it sets the persisted `offered`, so it never
  opens by itself again.

## View menu, experimental chips and Help

- The View housing is Deck | Stage, both toggles; the full editing workspace is what you
  have when neither is pressed. Enter Stage through `enterStagePresentation` and leave
  (second click, Esc, F10 or the preview's exit) through `exitStagePresentation`, so
  browser fullscreen unwinds too. The Control Deck is a panel over either state. The
  View menu lists the four workspace tabs as radio items and calls the `build` panel
  layout Balanced.
- The Checks drawer opens once on each arrival at Upload with blockers, including its
  initial mount after Build Diagram. A session-only auto-open must not overwrite the
  saved collapsed preference.
- Node context menus open Help at the node's reference selection. Check coverage through
  `NODE_LIBRARY`, not an eager import of `NODE_REFERENCE` (reference content belongs to
  the lazy Help chunk). Clear the previous reference search and expand the selected
  category so a remembered filter cannot send the shortcut to another article.
- Theme and preview style are radio lists in the View menu (`role="menuitemradio"`,
  `THEMES`, `PREVIEW_STYLE_OPTIONS`, `setTheme`/`setPreviewStyle`); the toolbar's style
  button still cycles. Delete `uiStore` actions with no caller rather than keeping them,
  and their tests with them.
- A View menu setting that is on or off is a `menuitemcheckbox` drawn by `checkMark`
  (`MenuBar.tsx`): a name that does not change ("Reduced motion", "UI effects"), a tick
  when on and the same width of nothing when off. `○` belongs to the radio lists' choices
  not taken; a checkbox item never shows it, and never spells its state in its name.
- What the app calls experimental lives in `src/utils/experimentalFeatures.ts`
  (`isExperimentalPropertyOption` for select options, `EXPERIMENTAL_LABEL` for chips),
  read from the matrix's "Experimental until validated" list, not decided per surface.
  Help derives its validated-hardware paragraph from the matrix itself
  (`src/utils/supportMatrix.ts`, a `?raw` chunk fetched when Help opens), so a new
  support row needs no copy change.
- A select whose stored values are codes (wallpaper groups' p4m, p6m) gives its
  `PropertyControl` a `labels` map. **A select stores an id and shows a name:** property
  rows and Help draw each option through `selectOptionLabel` (`nodeLibrary.ts`): a
  bundled node's variant select reuses its `BUNDLED_TITLES` header less any shared
  "Name · " prefix, and ids that are not words (`hsvShort`, `splitComplementary`,
  `bytes`) take a label from `SELECT_OPTION_LABELS`. The stored value never changes, so a
  label can be reworded freely. A slider whose range depends on another property of the
  node is narrowed by `propertyMetaFor`, as `propertyOptions` narrows a select (HSV -> RGB's
  Hue runs to 255 on the 0-255 wheel). A time of day is the `time` control, an
  `<input type="time">` over "HH:MM" or "HH:MM:SS" text.

## Layout and input traps

- **Graph shortcuts act only on a canvas the person can see.** The App keydown handler and
  `GroupControls`' Ctrl+G return while `hasOpenEscapeLayer()` (any popup, menu or dialog from
  `useEscapeLayer`) is true, Ctrl+S excepted, and Ctrl+A/C/D/V/G need `workspaceMode === 'graph'`.
- **One user action is one undo step.** The 400 ms history debounce folds only sets with the same
  `historyBurstKey` (the same nodes' content changed and nothing else), plus every set made in one
  synchronous run; an edit to another node, a wire, a deck or screen change starts a new step. Undo
  covers the Performance Deck, so a deleted node's pins come back with it.
- A node's property rows are declared, not improvised, in `nodeLibrary.ts`:
  `PROPERTY_LABELS` names every camelCase key the swept categories draw,
  `PROPERTY_GROUPS` folds every node that draws more than six rows at its defaults, and
  `NODE_WIDTH_OVERRIDES` (`studioNodeChrome.ts`) widens the few nodes whose labels cannot
  be shortened to the 84 px a 240 px node leaves beside a control. Labels are stored
  lower case and drawn sentence case by `.propKey::first-letter`
  (`StudioNode.module.css`), so the text, and every accessible name and test that reads
  it, is unchanged; the card generator capitalises its copy to match. `propertyLayout.test.ts`
  holds all three. Groups start collapsed, so a node's master controls (the player's
  volume, the LED output's enable switch) lead in a group of their own. A row the node's
  current mode does not use is hidden by `editableProperties`, not shown disabled; a row
  whose input socket is exposed or wired stays, disabled, so the wire keeps its handle. A
  test reading a grouped node's rows opens its groups first (`openAllGroups` in
  `StudioNode.test.tsx`); group state persists per node type in `localStorage`.
- **A store selector returns something stored or a primitive, never a value it builds.**
  `?? {}`, `.filter()`, `.map()` or `new Set()` make a new snapshot on every read, and
  React logs "The result of getSnapshot should be cached" and renders again. Read a
  node's properties through `useNodeProperties(nodeId, 'active' | 'root')`
  (`graphStore.ts`), which shares one frozen empty object; join a derived list to a
  string (as `Sidebar` and `PatternCollectionPicker` do) or select with `useShallow`.
- Entering a group runs `runTidy({ scope: 'all' })` from an effect in
  `NodeGraphCanvas.tsx` keyed on `activeGraphId`, never from the store (`tidyGraph.ts`
  imports the store). The effect remembers the last graph it tidied, so a re-render in
  the same group does not re-tidy; the root graph is left alone. A reading
  that comes back to a Web Remote from something it drives does not place nodes
  (`layoutEdges`), or the remote lands right of what it controls. Tidy fits the view when
  its glide ends, superseding `enterGraph`'s fit, and is a history entry, so Undo restores
  the seed layout.
- The main LED Output pane draws a ring, corkscrew or positioned string where its LEDs
  are. `shapeLayoutFor` (`src/components/Hardware/ledPreviewGeometry.ts`) gives the
  emitters in cells of one LED pitch from the same angle rules the node preview, hardware
  bay and sketch maps use; the pane sizes its canvas by that box, and `renderShapeFrame`
  (`frameCanvas.ts`) draws the matrix renderer's emitters at those points. Shapes use
  Canvas 2D, not the WebGL shader: the `<canvas>` is keyed on whether a shape is active,
  because an element that has handed out one context kind cannot hand out the other. The
  W x H readout, streaming and recording stay on the physical one-row frame. The pane is
  the one visible per-frame canvas; node and bay previews stay SVG for the leak reason
  `HardwareLedPreview` explains.
- **The first-launch showcase sits over the real workspace; it does not fake one.**
  `FirstLaunchShowcase` (`src/components/Showcase/`) mounts from `uiStore.showcaseOpen`,
  which `App` opens for a first visit (no project, no start choice) and **File > Watch the
  Intro** reopens. Its opener is a bundled pattern evaluated on its own; its show is the
  Music Player starter loaded by `openShowcaseShow` (`startFlow.ts`), running underneath.
  The showcase draws the preview's own frames from `terminalFrameTap` with the preview's
  `WebGLLEDRenderer`. Traps:
  - the preview evaluates at full rate and owns the music player only while its panel is
    open and unfrozen, so the show switches to Graph with the preview open (on Hardware it
    stayed black);
  - the starter takes its pins from the board that was open, so they are assigned again
    after the board is set (`retargetHardwarePins`);
  - the starter lays itself out under the showcase before its matrix and board change, so
    `settleShowcaseProject` tidies on the way in;
  - the black cover (`App.module.css` `.showcaseCover`) is drawn outside the dialogs'
    shared `Suspense` boundary, which shows nothing while any dialog is loading;
  - z-index is 130: above popups (120), below prompts (140), so a save prompt raised while
    the show starts is not buried.
- **LED values and screen colours are two scales; know which a frame holds.** An LED is
  linear (value 110 of 255 is 43% of full light); a screen is not (pixel 110 is about
  16%). A frame out of an LED output holds LED values (after the output's Gamma), and
  anything that draws one maps each channel through `ledDisplayValue`
  (`src/state/output/ledDisplay.ts`) at draw time and never changes the frame: both
  preview renderers, `HardwareLedPreview` with `ledValues`, the VU rail, the bench spill,
  recordings and share captures. A pattern's own frame holds screen colours and is drawn
  as is (`NodePreview` passes `ledValues` false). The two meet at Gamma 2.2, the default
  for a new output (`LED_OUTPUT_GAMMA_DEFAULT`): the curves cancel, which is why the
  renderers' shader and sprite constants were left alone. Master brightness scales light,
  so a screen-colour thumbnail dims by `scale ** (1 / LED_DISPLAY_GAMMA)` to keep step
  with the output beside it.
- **Height-limited layouts.** The Output matrix heading hangs above its frame on a
  negative `top` inside a clipping `.canvasWrap`, so every `padding-top` the wrap declares
  (bare rule plus media-query copies) must be `>=` every `canvasFrameHeader` offset.
  `src/components/Preview/__tests__/matrixHeadingRoom.test.ts` asserts it from the CSS
  text. `StatusBar.module.css`: the message and its chip rail must give the message room
  and let the chips shrink (`.statusbar` stays `display: flex`, `.leftRail` is
  `flex: 0 0 auto` capped by `max-width: %`, `.right` takes `min-width: 0` plus
  `overflow-x: auto`); a proportional shrink cut "Ready" to "R..." at 125% zoom.
  `src/components/StatusBar/__tests__/statusMessagePriority.test.ts` asserts the three
  rules from the stylesheet text.
- **A box whose child is transform-scaled to the box's declared size cannot carry a
  layout-affecting border** under the app-wide `box-sizing: border-box`
  (`src/themes/tokens.css`): the border shrinks the content box while the child keeps
  scaling to the outer size, so `overflow: hidden` clips it.
  `TransportDisplayNodeBody.module.css`'s `.customPreview` opts out with
  `box-sizing: content-box`. Prefer `box-shadow` (no layout space) over a real border on
  such a box.
- **A controlled `<input type="number">` that clamps on every `onChange` cannot accept a
  typed value whose leading digit falls below the minimum** (typing toward 3000 with a
  minimum of 100 is rewritten to 100). `src/components/Canvas/ClampedNumberInput.tsx` holds
  the partial text locally, live-commits only keystrokes already in range, and clamps once
  on blur. Escape abandons the edit and also blurs, so an `abandoning` ref skips that
  blur's commit. Enter only blurs; a `sent` ref skips the blur commit when the settled
  value is what keystrokes already sent, so one edit is one `onCommit` (a show lane's undo
  stack gets one snapshot per edit). A `step` snaps to the nearest step from `min` before
  clamping, and a keystroke whose settled value differs from the typed text is held in the
  field, so a universe or port field never holds 1.5 even transiently.
  `BoardNodeBody.tsx`'s power-cap fields and every number field of the custom screen
  editor use it. Use it for any new numeric field with a non-zero minimum. A field whose
  range depends on another field takes that range from a pure helper
  (`DisplayEditor/inspectorRanges.ts`: a widget's Minimum never above its Maximum, a typed
  position never pushes the widget off the screen).
- **Every value slider is `src/components/EditableRange/EditableRange.tsx`**, not a raw
  `type="range"`: node property rows, Board brightness and overclock, audio gain and gate,
  Web Remote faders, Control Deck knobs and master brightness, show-event parameters, the
  preview volume, the record popup. Double-click (or Enter on the focused slider) turns it
  into a text field; Enter commits, Escape abandons (with `preventDefault`, so the layer
  around it stays open), leaving the field commits a valid value. A value is valid only
  inside `[min, max]` and on the step, so typing cannot set what dragging could not.
  `scale="log"` makes the input its travel (`RANGE_TRAVEL_STEPS` positions, the value as
  `aria-valuetext`); an arrow key that would not reach the next step moves one step anyway
  (`logTravelValue`), or the keyboard could never leave the bottom of three decades
  ([log sliders](graph-and-nodes.md#timing-and-rates)). Transport scrubbers stay raw
  ranges. With no `renderValue`/`wrapClassName` it renders the bare input, so a grid row
  that counts its children keeps its columns.
- **Keyboard.** Tab walks a node's property controls plus one stop for its ports (the first
  port handle has `tabIndex={0}`, the rest `-1`). From a focused port the arrow keys step
  through its ports (Home/End to the ends) and stop there, so React Flow does not nudge the
  node; Enter or Space starts or finishes a connection. Control Deck pin buttons stay out
  of the Tab order. Focus never falls to the page body on the canvas
  (`Canvas/canvasFocus.ts`): a node added from search takes focus, Escape leaves it on the
  node React Flow blurs, a deletion moves it to the graph editor. React Flow strips the
  focus outline from nodes and edges; `NodeGraphCanvas.module.css` restores it. See the
  [accessibility smoke test](../../release/accessibility-smoke-test.md).
- An overlay dialog uses `useModalFocus` (focus in, Tab trapped, Escape, focus restored); a
  dialog that starts on a field adds `useModalInitialFocus`, and one that starts on a
  particular control passes `initialFocus` (Help's current tab, the Start gallery's
  recommended starter). Only an anchored popover that leaves the page usable may skip it. A
  host that outlives its dialogs (`AppDialogHost`) calls the same `trapTabKey`; no dialog
  writes its own Tab trap.
- **A dialog a node body portals out still bubbles to the node in React.** Click,
  double-click and right-click in a lane editor or remote editor reach React Flow's node
  handlers through the component tree, though the dialog is not inside the node on
  screen. `NodeGraphCanvas` ignores node events whose target is outside the node's DOM
  (`fromNodePortal`); keep that guard on any new node mouse handler.
- **Both canvas context menus are one `ContextMenuShell`** (`Canvas/ContextMenuShell.tsx`):
  it clamps the menu into the window (`clampMenuPosition`), focuses its first item, walks
  items with the arrow keys, Home and End, closes on an outside press and (through
  `useEscapeLayer`) on Escape, and hands focus back to its opener after paint unless an
  action focused something else (`restoreFocusSoon`). Shift+F10 or the Menu key opens the
  node menu on a focused node and the canvas menu on the graph (`isContextMenuKey`, in
  `NodeGraphCanvas`'s capture key handler). Right-clicking one node of a multi-selection
  copies, duplicates and deletes the selection (`copySelection`, `duplicateSelection`,
  `deleteSelection`), as the keyboard does. The node search ranks label, then type and
  category, then description (`Canvas/nodeSearch.ts`); Enter adds the first match.
- **React Flow redraws a wrapper whenever its object changes.** The canvas's decorated
  nodes and edges go through `createStableMapper` (`Canvas/stableItems.ts`), which returns
  last time's object while the source object and decoration are unchanged, so one node's
  edit redraws one wrapper. Values every node derives from the same root graph (the
  matrix size) are cached on the graph's identity, not computed per node per update.
- **Each node draws inside its own `ErrorBoundary`** (`StudioNode`'s default export): a
  malformed node shows its own notice, and a change to its data retries. Node bodies still
  guard the shapes they read (`Array.isArray` on a list property).
- **A gesture that follows the pointer on `window` ends on `pointerup` or
  `pointercancel`, and the component removes its listeners on unmount.** A cancelled drag
  puts its preview back (`ShowLaneEditor`'s `trackPointer`).
- Inline property rows (`.propRow` in `StudioNode.module.css`) are a
  `minmax(0, 1fr) 112px 16px` grid: label, one shared control column, and a pin slot
  reserved whether or not the row has a pin. A control fills the column (`width: 100%`);
  checkboxes and colour swatches sit at its start. The property socket handle is absolutely
  positioned and takes no cell. A new row control follows the same rule, and
  `scripts/assets/node-cards.ts` draws the same three columns (`PROP_CONTROL_W`,
  `PROP_PIN_W`, `PROP_COL_GAP`). `src/components/Canvas/__tests__/propertyRowGrid.test.ts`
  asserts the grid from the stylesheet.
- **Read only tokens that exist.** A `var(--name)` with no fallback for an undeclared
  property invalidates the whole declaration: a background goes transparent and a
  `color-mix` built on it vanishes. Surfaces are `--bg-primary`, `--bg-panel`,
  `--bg-node`; status colours are `--success`, `--warning`, `--error` (not
  `--bg-secondary`, `--bg-app`, `--bg-input`, `--border-subtle`, `--text-muted` or
  `--accent-success`). `src/themes/__tests__/definedTokens.test.ts` fails on any name read
  without a fallback that nothing declares.
- A `<button>` does not inherit `color`, so `currentColor` inside one is the browser's
  button text colour. Set `color: inherit` on a button that fills itself with its lane or
  node colour.
- **A custom property written often goes on the element that reads it, never a workspace
  root.** Custom properties inherit, so one set on the graph canvas wrapper restyles every
  node under it on each change (the pointer glow's `--field-x`/`--field-y` cost 45 fps and
  250 ms frames panning the Music Player starter). They are set on `.cursorWake` and the
  focus badge's dot; a property nothing reads is not written.
- **The viewport is a compositor layer only while it moves.** `holdViewportLayer`
  (`NodeGraphCanvas.tsx`) sets `will-change: transform` on `.react-flow__viewport` from
  `onMoveStart` to `onMoveEnd`. Without it each wheel step rasters every node again at the
  new scale; left on, the graph blurs when zoomed in and an idle canvas keeps a needless
  layer.
- **Measure layout where the browser has already done it.** A `getBoundingClientRect`
  inside a paint or pointer handler forces layout mid-frame. `PreviewSpectrum` reads its
  canvas size in its `ResizeObserver` callback and reuses it.
- **A node thumbnail of more than 256 LEDs is one picture, not one element per LED.**
  `HardwareLedPreview` draws a small grid as an SVG group per LED; a 64 x 64 output was
  8192 rects restyled eight times a second (17 fps). Above `RASTER_CELLS` a plain grid is
  drawn one pixel per LED into a canvas that is never in the page (`ledPreviewRaster.ts`)
  and shown as an SVG `<image>` behind a mask of LED shapes. Shaped outputs and broken runs
  place each LED themselves and stay groups.
- **A live value shown in a property row is a scalar.** `StudioNode` skips every array when
  gathering a node's live upstream values: serialising a field (one number per LED, new
  every frame) cost 8 ms a publish per wired node at 64 x 64.
- **Find a frame-rate problem with `scripts/perf/profile.mjs`, not by eye**
  ([performance profile](../testing/performance-profile.md); the profiler itself drops
  frames, and a fresh browser profile compiles shaders on first use).
- **Scrollable lists inside nodes need `nowheel` and a max-height.** React Flow turns the
  wheel into canvas zoom, so an overflowing list either zooms the canvas or, uncapped,
  grows the node taller than the canvas. Give the list `nowheel`, `overflow-y: auto` and a
  `max-height` (`PaletteBankBody.tsx`).
- **A workspace that owns its sidebar panel insets its own canvas.** The shared sidebar is
  a floating dock (`.sidebarDock` in `App.module.css`, absolutely positioned over
  `.mainRegion`), so a workspace portalling its panel into the sidebar host
  (`HardwarePane`, `BuildDiagramWorkspace`, the Upload deploy controls) sits under it unless
  it steps aside by `sidebarOpen ? sidebarWidth : 0` from `useUiStore` (`HardwarePane`'s
  `leftInset`, `BuildDiagramWorkspace`'s `marginLeft`). Read the host with
  `document.getElementById` in a `useLayoutEffect`, keep an inline fallback for when there
  is none, and apply the inset only while docked, or the fallback column doubles it. The
  host id lives in its own tiny module (`hardwareShelfHost.ts`, `uploadControlsHost.ts`,
  `buildDiagramShelfHost.ts`) because `App.tsx` renders the host but loads the workspace
  lazily.
- **One editor per fact; every other surface is a read-only link to it.** The Board node
  (its menu on the Hardware bench) is the only place a board is chosen: `App.tsx` mirrors
  that node's profile into `uploadStore.selectedFqbn` and snaps any other FQBN choice back.
  The Board & Port popup and the LED-output setup wizard show the board and offer "Change
  board in Hardware" (`openHardwareBoardMenu`). An LED output's count, form, chipset and
  colour order are edited on its node only: the wizard's Geometry and LEDs steps and the
  Hardware wiring inspector print them and offer "Edit on the Graph" (`focusNode` +
  `revealGraphNodes`), while the inspector keeps pins and data lanes. Size is spelled once,
  by `outputSizeLabel` ("60 LEDs" for a chain, "16 x 16" for a grid), in the status bar,
  preview header and wizard; the status bar reads the active board's partition, not the
  first output in the root array.
- **Where a start choice lands.** A starter or help example calls `showGraphWithPreview` and
  `revealGraphNodes` (`finishStartFlow`): Graph, preview open even if closed. Only Blank
  Canvas lands on Hardware (`landOnStartingWorkspace`). A start choice made while a blank,
  default-named project is open (first visit, or File > New Project) takes that project over
  (`reusableBlankProject`) instead of opening a second.
- **One Escape closes one layer.** Every popup, menu and dialog that closes on Escape
  registers with `useEscapeLayer(onEscape, open)` (`src/hooks/useEscapeLayer.ts`), which
  gives the keystroke to the most recently opened layer and stops it there. Separate
  listeners on one target run in the order added, so the lowest layer always answered first
  (Escape on Help also closed the Build Diagram through `App.tsx`'s window handler; a dialog
  opened from a Hardware menu also closed the menu; popups yielding while `appDialog` was set
  saw it already cleared). Pass `open` for a component that stays mounted while closed, or it
  swallows every Escape while invisible. An element that answers Escape itself (`MenuBar`,
  `ClampedNumberInput`) calls `preventDefault`, and then both the stack and `App.tsx` leave
  the event alone. `PropertyInputMenu` (capture phase) and the Performance deck's key
  learning are deliberate exceptions that take the keystroke first.

## Visual system

- Colour comes from `src/themes/tokens.css` only. Module CSS carries no hex and no
  `rgb()`/`rgba()`/`hsl()` literal (stylelint `color-no-hex` and `function-disallowed-list`,
  via `npm run lint:styles` and CI). A translucent colour is
  `color-mix(in srgb, <token> N%, transparent)`; shadows and scrims mix the keyword `black`. A fixed illustrative colour that is not
  a theme token goes in the `--paint-<hex>` palette there; chrome states use `--accent-ui`
  and `--accent-ui-text`, never a category accent.
- The brand palette is the seven `--brand-*` tokens: white-LED colour temperatures from
  candle (1900K) to sky (12000K), the same in every theme. The logo is a 4x4 LED grid
  sweeping them corner to corner; `scripts/assets/make-brand-icons.py` draws
  `public/icon.svg` and the PWA icons from those tokens, then `make-desktop-icons.py`
  renders the launcher and MSIX logos from `icon-512.png`. Never hand-edit the icons. The
  default `--accent-ui` is Soft white (Light darkens it to `#a35200`); the Preview's glows
  pair Soft white with Sky, and its spectrum sweeps candle to sky through `kelvinColour` in
  `src/themes/brandPalette.ts`, the canvas copy of the tokens that `brandPalette.test.ts`
  keeps equal.
- A studio theme is an `AppTheme` id in `THEMES`, a `THEME_LABEL` in the View menu and a
  `[data-theme="id"]` block in `tokens.css`. A dark theme sets only surfaces, text, the
  `--accent-ui` pair and rules; a light theme must also remap the dark `--paint-*` surfaces,
  as `light` does. Chrome tints are `color-mix(in srgb, var(--accent-ui) N%, transparent)`,
  never a literal accent `rgba`. Keep `--text-secondary` at 4.5:1 or better on
  `--bg-node-hover`.
- An accent that must stand out from its own tint mixes toward `--accent-lift`, never the
  keyword `white`: it is white on dark themes and `--text-primary` under Light, where a
  whitened accent vanishes. Pale status text in a fixed paint (`--paint-ffcc66` amber,
  `--paint-ffb3b3` red) needs a Light remap to `--warning`/`--error`, and a dark panel paint
  one to `--surface-recessed`. A contrast sweep under Light on 2026-12-10 found the Start
  Gallery cards, Upload's amber notes and the DMX, RTC and FFT node bodies unreadable.
- A light theme also darkens the `--accent-*` set and steps its greys canvas, panel, node
  from darkest to white. Its paint remap flattens anything drawn in fixed paints, so a
  surface that must keep the default palette carries `data-surface="dark"` (`tokens.css`
  re-declares the default colour tokens there). LED surfaces (the preview's matrix and audio
  tools, Stage, a node's LED strip) and the Build Diagram pane (a fixed-scheme paper sheet)
  carry it. A new LED or fixed-paint surface needs it, or it turns grey on grey under Light.
- A CSS Modules `composes:` base must not set anything a composer overrides, `z-index` above
  all: the composed class ties on specificity and its file can load later, so the base value
  wins (`sharedOverlay` once held the save prompt, 140, under the Start Gallery, 120). Each
  overlay sets its own `z-index`.
- Category hues live in `CATEGORIES` (`src/state/nodeLibrary.ts`) and the matching
  `--accent-<category>` tokens; change both together.
- Spacing is `--space-0` (4 px) to `--space-5`; stylelint rejects literal px on `padding`,
  `gap` and `margin`. Radii are `--radius-control` (3 px), `--radius-card` (6 px) and
  `--radius-dialog` (10 px); `50%` is for dots.
- Type floors at `--fs-label` (11 px); `--fs-ui` (13 px) is the menu and button size.
  `--font-code` is for values, pins and code; `--font-display` for the wordmark and
  workspace tabs only.
- Glow (`box-shadow: 0 0 ...`) and infinite keyframes belong to things that emit light or
  report liveness: LED preview, wire packets, ambilight, the record and live dots. Hover
  changes border or text colour, never position.
- Wire motion has a budget (`GlowEdge.tsx`): one packet a wire past 24 wires; past 60, no
  packets and still dashes. Any moving element repaints the whole wire layer each frame,
  so do not add an always-on animation to a wire without the same budget. A filter never
  goes on a wire's group either, only opacity: the group holds the marching dash.
- Overlays compose `sharedOverlay`, `sharedSurface` and `sharedClose` from
  `src/components/AppDialog/AppDialogHost.module.css`; a popup supplies content only.
- Icons are the 16 px stroke set in `src/components/icons/Icon.tsx`. No emoji in UI code.
  Typographic marks (radio ticks, chevrons, star ratings) may stay as text.
- Ports speak one vocabulary, `src/components/icons/portSymbols.ts`: a shape per data type
  (frame square, field diamond, float circle, bool small square, audio hexagon, palette
  striped pill, colour dot) as an SVG path and as the CSS that cuts a handle to it.
  `portHandleStyle` draws the socket, `PortIcon` the sidebar and help glyph, `GlowEdge`
  fills the wire's terminal with the same path. Sockets are matte; the wire's packets carry
  the light.
- The empty canvas is a ghost patch: a 40% Juggle -> LED Output pair that is the "Start with
  Juggle" button, one line of copy, and text links for the other starts. No card, no hero
  copy.
- **Starter shows.** A show starter or live example sets `showPatterns`, and
  `seedCollection` in `startFlow.ts` fills its Pattern Collection with
  `starterShowPatterns()` so the output is lit on open (Pattern Master runs on the wall clock
  until a track plays). The Music Player starter sets `playerPatterns` instead and opens
  with every bundled audio-reactive pattern (`starterPlayerPatterns()`) in library order,
  wired to every transition, Beat Detect and Player Particles with the author's pacing; the
  user trims it for a smaller board. Elsewhere the starter show is the head
  (`STARTER_SHOW_SIZE`) of the checked-in Exceptional list in `bundledExceptionalAudio.ts`,
  less patterns tagged for a string alone. Studio Scores are per machine and not shipped, so
  that list is generated (`npm run gen:exceptional-audio`) and committed; regenerate it when
  bundled audio patterns or their tags change. Each pattern is judged on the displays its
  Best displayed on tags name (16x16 matrix, 60-LED string, 60-LED ring; untagged means
  matrix) with seeded randomness, so a rerun on unchanged patterns writes the same file. A
  starter with a Music Library also sets `demoTrack`: `scanDemoTrack` fetches the bundled
  track and hands it to `addFiles`, the drop zone's own path. It is skipped for an untrusted
  workspace and dropped if the project or start choice changed while it loaded.

## Store reads and keyboard reach

- **Name the upload-store fields a component reads.** `useUploadStore()` with no
  selector re-renders on every change to the store, and a build appends to `log`
  hundreds of times. `useUploadFields('busy', 'selectedPort', …)`
  (`src/state/upload/useUploadFields.ts`) returns just those fields through
  `useShallow`. Seven components read the whole store until 2026-12-10.
- **A click-to-browse drop zone spreads `dropZoneButtonProps`**
  (`Canvas/bodies/dropZoneKeys.ts`) beside its own `onClick`: it takes focus,
  announces as a button, and Enter or Space clicks it. A `div` with only
  `onClick` cannot be reached from the keyboard.
- **An icon-only button carries `aria-label` as well as `title`.** `×`, `✕` and
  `↻` are read out as symbols, or not at all, when the title is the only name.
- **Removing something that took the person work asks first** through
  `requestConfirm` with `tone: 'danger'`: the Music Library's Clear (every
  song's analysis) and a custom board (three hand-typed fields). One song, or
  the console log, goes on a click.
