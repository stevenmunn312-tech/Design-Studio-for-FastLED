# Workspace layout: four tabs, one sidebar, one viewport contract

Four full-canvas workspaces selected by a tab strip: **Hardware, Graph, Upload, Build
Diagram**. Behaviour traps and tests are in
[workspace UI patterns](../development/patterns/workspace-ui.md).

## Why tabs, not a split

The graph and the bench used to share the canvas behind a draggable divider that users
kept adjusting: a divider that is never right starves both panes. The bench is
consulted, not watched, so it does not earn permanent space. The one pane that does is
the **LED preview**, which is present in all four workspaces.

The hardware-to-node connection is carried by links, not adjacency: **Show in graph**
on a part's menu navigates, node bodies show live panel previews, and bench pin
numbers are node properties rendered. Live graph search for a hardware-owned module
(such as "button") answers with a pointer to the parts shelf instead of finding nothing.

**No split-view option.** Two layouts is two to design, test and support, and the
split would stay the worse one while collecting just enough users to be unremovable.
Stage, performance and the Display editor each override the workspace. The Display
editor is a mode of Graph, not a fifth tab: it replaces the graph in place and hides
the sidebar and preview docks on purpose, as a full-width editing surface.

## The tabs

| Tab | Content |
| --- | --- |
| Hardware | The bench: parts, board, wiring |
| Graph | The node canvas (and the Display editor, in place) |
| Upload | Compile, capacity and flashing |
| Build Diagram | The assembly drawing, the output of the other three, consulted at the bench |

The order is the order the work is done in. `WorkspaceMode` in `uiStore.ts` is
`'hardware' | 'graph' | 'upload' | 'build'`.

- **Landing.** A project with anything in it lands on **Graph**; a blank one lands on
  **Hardware**, since choosing a board is the only work a blank project offers.
  `landOnStartingWorkspace` (`src/utils/startFlow.ts`) owns the rule and is called at
  boot, File > New Project and Start with a blank canvas. Emptiness is counted
  without the Board node every root graph carries. A blank landing opens the parts shelf
  with every category collapsed, frames the controller alone, and rings the controller
  to say where to click until the first part is added.
- **`hardwarePaneTab` is a persisted alias**, not dead state. `setWorkspaceMode` writes
  it for Hardware and Upload; `setHardwarePaneTab` writes `workspaceMode` back, so
  callers that navigate by pane tab (menu bar, readiness, setup wizard) still work.
  `HardwarePane` reads it to choose its half.
- **The status bar stays beneath all four**, so graph health, pin state, module count,
  board and port are visible whichever tab is showing.
- **A tab announces when something you did elsewhere changed it**, never when its own
  content changes (that would flash constantly). `useChangedElsewhere` keeps one
  change signal per tab: the active graph's node count flashes Graph; the root graph's
  part count (Board excluded) flashes Hardware, Build Diagram and Upload. A new tab
  adds a count to `changedTabs`; the active tab is always filtered out.
- Both full-canvas workspaces draw the same ambient field from one palette in
  `src/themes/tokens.css`. The graph keeps its interactive layers (cursor wake, focus
  veil, live-signal overrides); the bench is not running, so it does not.

## One sidebar that follows the workspace

The left panel is one dock holding the palette the current tab works from:

| Workspace | Sidebar |
|---|---|
| Hardware | The searchable, sectioned **parts shelf** (module renders and descriptions from the catalogue). Graph search results for hardware-owned modules open it, expand the owning section and focus the part. |
| Graph | The node library |
| Upload | The **deploy controls** (`UPLOAD_CONTROLS_HOST_ID`); the console keeps the rest of the pane |
| Build Diagram | The information panel: power summary, fix-before-building list, selected item, readiness, connections, parts, calculated requirements, exports |

`App.tsx` renders an empty host element for each portaled palette and names the panel
after its content ("parts shelf", "node library", "upload tools"). Build Diagram
portals into `BUILD_DIAGRAM_SHELF_HOST_ID` (`buildDiagramShelfHost.ts`) and falls back
to an inline column only when no host exists (a test mounting it alone). All four share
one width, resize grip and show/hide handle. The sidebar floats over the main region, so
each workspace insets its canvas by the open sidebar's width. The persisted
panel-layout record is `-v2`: a `-v1` record meant "closed" because Build Diagram had no
sidebar, never because the user chose it. The two overlay dialogs of the deploy
controls (code view, hardware validation) stay outside the portaled column: the sidebar
sets `will-change: transform`, which makes it the containing block for `position:
fixed` and would confine a full-screen dialog to the sidebar width.

Build Diagram is a canvas like the other three (it no longer replaces the whole
workspace row), so the preview dock and transport stay available beside it, and the
workspace tabs are the one navigation model (no "Back to Graph" button). Upload has no
information shelf: its sidebar already holds its controls and nobody asked for more.

## Desktop viewport contract

Design Studio is desktop-first.

| | Viewport |
|---|---|
| Target | 1440 x 900 or larger |
| Supported minimum | 1280 x 720 |
| Below the minimum | Best effort; collapsing panels or Stage View may be needed |

Narrow or short viewports degrade in this order, never leaving a control unreachable:

1. The top bar keeps button labels intact and scrolls horizontally inside the nav rail.
   Undo, Redo and Tidy are glyph buttons and the live tools have short labels (Focus,
   Deck, Stage) with full names in tooltips, so the rail fits unscrolled at the target.
   When it scrolls, the edge with buttons beyond it fades and the wheel scrolls it
   sideways (its scrollbar is hidden).
2. File and View menus cap their height to the viewport and scroll internally.
3. The status bar keeps the live message first; the hardware/info chips move to a
   horizontally scrollable rail.
4. Sidebar, Inspector and Preview stay vertically scrollable within their own panels.
5. The node library and preview panel collapse independently; **Stage View** is the
   preview-first fallback.

At 1280 x 720 these stay reachable without browser zoom: File, Start, Live Focus,
Control Deck, Stage View, preview-style and Mic controls; the main LED preview with its
transport; node bodies and inspector/upload controls through panel scrolling; dialog
actions through dialog-body scrolling and focus trapping; status messages and the
board/port/chip/size chips.

Held by `MenuBar.module.css` (nav rail scroll, capped menus), `StatusBar.module.css`
(scrolling chip rail, live message priority) and `App.tsx`/`App.module.css` (hidden
panels inert, interiors scroll, Stage View hands the preview the viewport). A UI change
that violates a rule updates the layout code and this contract together.

## Open

- A tab-level "landing traced" behaviour (selecting a node highlights its part and the
  trace survives a tab switch) is not built. Show in graph is the one direction that
  exists.
- A library entry for hardware-owned node types that says "added from Hardware" and
  opens Add Hardware instead of dropping a node: the search pointer exists, the entry
  itself does not.
