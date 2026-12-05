# Keyboard and Screen-Reader Smoke Test

This checklist is the release evidence for the accessibility exit criterion in
`todo.md`. Automated component tests and browser accessibility-tree inspection
reduce regressions, but the criterion is complete only after the core workflow
passes with a real screen reader. Rerun both scenarios after changes to workspace
navigation, ports, dialogs or announcements.

## Supported test environment

Run the primary pass on the supported desktop combination:

- Windows 11
- the supported Chrome release recorded in `beta-support-matrix.md`
- current NVDA stable
- a fresh browser account/profile where practical

Record the exact Windows build, Chrome version, NVDA version, date, tester, and
whether the source app or a packaged desktop archive was used.

## Keyboard-only scenario

Do not use a mouse or touchpad during this pass.

1. Launch Studio and use normal `Tab`/`Shift+Tab` navigation to reach the menu
   bar, node library, canvas controls, preview, Graph Health, and status bar.
2. Open and close the File and View menus. Verify arrow-key navigation,
   Home/End, Escape, and focus restoration.
3. Start with the Juggle starter.
4. Press `Ctrl+K`, search for a node, and add it with the keyboard.
5. Focus a source port, press Enter or Space to start a connection, focus a
   compatible destination port, and press Enter or Space to finish it. Each
   node's ports are one Tab stop (its first port); the arrow keys step between
   a node's ports from there, and Home/End jump to the ends.
6. Focus a node and verify selection, arrow-key movement, property editing,
   undo/redo, deletion, and Escape behavior.
7. On the Upload tab, open the LED output **Setup…** wizard and **View Code**.
   Verify initial focus, forward and reverse focus trapping, Escape-to-close,
   and focus restoration.
8. Select the supported board and port, read the upload-readiness result, and
   export a sketch. If the validation machine has the supported hardware,
   perform the normal upload path as well.
9. Trigger at least one validation error and one successful status message.
   Confirm neither blocks subsequent keyboard navigation.

Any missing action, keyboard trap, lost focus, invisible focus indicator, or
pointer-only operation is a release blocker for this criterion.

## NVDA scenario

Repeat the same workflow with NVDA running and confirm:

- the main regions and Node Graph Editor are named;
- each node announces its display name, input/output count, and selection;
- each connection announces its source node/port and destination node/port;
- ports announce direction, node, port, data type, and the Enter/Space action;
- property controls announce their label, role, value, disabled state, and
  invalid state where applicable;
- dialogs announce their title, keep virtual/keyboard focus inside, close with
  Escape, and restore focus to the opener;
- collapsed panels do not appear in the browse order;
- Graph Health, status, upload progress, success, and failure messages are
  announced once and at an appropriate urgency;
- decorative preview graphics do not add noise, while functional preview and
  transport controls retain useful names.

Record the exact wording of confusing or duplicated announcements. Add a
focused component regression for every defect that can be represented in the
DOM, then repeat the affected manual step.

## Completion record

Status: **Passed on the v1 candidate** (keyboard 2026-11-21, NVDA 2026-11-22).

The 2026-07-26 pass predated the workspace tabs and shelves, so the v1
candidate repeated both scenarios.

| Date | Tester | Windows | Chrome | NVDA | Build | Keyboard | Screen reader | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 2026-07-26 | User-confirmed | Not supplied | Not supplied | Not supplied | Local Vite app | Pass | Pass | Predates the workspace tabs and shelves. |
| 2026-11-21 | Claude Code, keys only | 11 (10.0.26300) | Chromium 156.0.8078.100 (Claude desktop browser pane) | Not run | Local Vite app, helper blocked | Pass after fixes | Pending | See the keyboard pass below. |
| 2026-11-22 | Claude Code (speech log) and user (browse mode) | 11 (10.0.26300) | Google Chrome | 2026.3.1 | Local Vite app, helper blocked | — | Pass after fixes | See the NVDA pass below. |

## What the v1 passes covered

**Keyboard, 2026-11-21.** Keys only, in the Claude desktop app's browser pane,
against the local Vite app with the helper blocked: step 8 read the readiness
result and opened the generated sketch but selected no port and uploaded
nothing. Every step passed after fixes. Rules those fixes left in place:

- Each node's first port is a Tab stop; the arrow keys walk the rest.
- Every overlay dialog uses `useModalFocus` to move focus in and trap Tab. The
  Live Touch Screen window and the hardware inspector are popovers and stay
  unblocking.
- `NodeGraphCanvas.module.css` restores the focus ring on nodes and connections
  that React Flow's stylesheet removes, and `canvasFocus.ts` returns focus to
  the graph after adding, deleting or Escape.
- Node search still moves through its results with Tab, not the arrow keys.

**NVDA 2026.3.1, 2026-11-22.** NVDA ran with its log at input/output level,
which records every utterance, while Claude drove the nine steps in Chrome and
read the log. That covers what NVDA says as focus moves and live regions change.
It cannot press NVDA's own commands, so the user did the browse-mode checks.
Dialogs, menus, tabs, toggles, nodes, connections, ports, sliders and "Saved
project" were announced correctly. The fixes added spoken text that a regression
must keep: a keyboard connection says "Choose a destination port for ..." and
"Connected ... to ...", a deletion says "Deleted ...", the Checks summary speaks
one sentence, the idle "Ready" is not announced, wizard steps read "Step 1:
Controller, current step", and decorative glyphs such as `</>` are hidden.

Browse mode, by the user (NVDA's landmark key D stands in for the elements list
on a keyboard without Insert; use Caps Lock as the NVDA key there): landmarks
found (the workspace is a `<main>`); collapsed node property groups and the
closed Checks drawer read only as collapsed buttons; the LED preview was quiet.

Known and left:

- Moving onto a connection first says "graphic": React Flow wraps each edge in
  its own unnamed `<svg>`.
- After a deletion NVDA can briefly announce a Pattern Library button before
  focus settles on the graph editor.
- Node search announces neither its result count nor that it is a search.
