# Web Remote Phone Page Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let a Web Remote serve a phone page drawn in the existing screen designer, with placed controls, themes, several screens and live items fed from the graph.

**Architecture:** A phone design is a `DisplayDocument` marked `surface: 'phone'`, named by the remote's `displayId`. The document owns the controls, and `controls` (later also `phoneLive`) is projected onto the node, so the evaluator, preview worker, validation and firmware keep reading the node. `webRemotePageHtml` gains an optional design argument, and Phone preview and PROGMEM use the same bytes.

**Tech Stack:** TypeScript (strict, ESM), React, Zustand, React Flow, Vitest with JSDOM, generated Arduino C++ (`WebServer` / `ESP8266WebServer`).

**Spec:** `docs/superpowers/specs/2026-12-31-web-remote-phone-page-design.md`. Read it with this plan.

## Global Constraints

- A remote without a design and without a Dial serves the same page, byte for byte.
- At most 32 controls, 16 live items, one Spectrum, 8 designs, 64 widgets. Labels 40 characters, authored text 120 characters, live text 63 bytes.
- Phone canvas 360 × 640, 8 px grid, height at most 1024, guide at 568 px. Touch minimum 48 px, separation 8 px.
- Page limit 64 KB (65536 bytes) on ESP32 and 32 KB (32768 bytes) on ESP8266, images included.
- `DISPLAY_DOCUMENT_SCHEMA_VERSION` stays 1.
- Control ports stay `remote:<id>`. Live inputs are `widget:<id>:value`.
- Authored text reaches HTML only through `escapeHtml`, and C++ only through `cppStringLiteral` or `cppComment`. Live text is set with `textContent`. The page script is static.
- Preview and firmware ship together. Emit only what a design uses.
- Popups and dialogs close through `useEscapeLayer`. User copy says **LED output**, never `MatrixOutput`.
- Run only touched tests: `npx vitest run <file>` or `npx vitest related <files> --run`. Run `npx tsc -b` when types change. CI runs the full suite.
- Compile one sketch at a time, never the full matrix.
- Stage files by path. Other sessions share this checkout. End commits with `Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>`.

## Review Focus

1. **A page left open while the board gets a new sketch.** Control numbers may have moved. The page must reload, not drive the wrong control. (Task 9)
2. **A phone that locks or loses its connection with a finger on a Button.** The press ends and no stale drag value is sent afterwards. (Task 9)
3. **Undo straight after dropping a wire on a designed remote.** One undo removes the control, its widget and its wire together, and redo restores all three. (Task 5)
4. **An imported design whose ids collide once made port-safe** (`Slider 1` and `slider1`). Both survive with distinct ids, and the first keeps its wire. (Task 4)
5. **Live text with quotes, `</script>`, line breaks or emoji at the 63-byte edge.** It shows as text, the JSON stays valid and no character is cut in half. (Tasks 16 and 17)

## File Map

New files:

| File | Responsibility |
|---|---|
| `src/state/peripherals/webRemoteDialJs.ts` | Dial ring geometry and its script, shared by the list and designed page |
| `src/state/peripherals/webRemoteRows.ts` | Which rows the node draws, their groups, and how many are folded |
| `src/state/displays/phoneWidgets.ts` | Phone-only widget normalisation; imports no document module |
| `src/state/displays/phoneDocument.ts` | Canvas constants, creation, control edits, height, limits |
| `src/state/peripherals/phonePage/{phonePageHtml,phoneWidgetHtml,phonePageStyle,phonePageScript}.ts` | The designed page |
| `src/utils/phonePageArt.ts` | Fetches the pack SVGs a design uses |
| `src/components/Canvas/bodies/PhonePreview.tsx` | Phone preview dialog, moved out of `WebRemoteBody.tsx` |
| `src/components/DisplayEditor/PhoneCanvasControls.tsx` | Longer page, guide and meters |
| `src/state/displays/phoneLive.ts` | Live items: list, inputs, limits, value encoding |
| `src/state/evaluator/phoneLive.ts` | Second evaluation phase |
| `src/state/peripherals/webRemoteRam.ts` | RAM bytes a remote costs |
| `scripts/compile-fixtures/web-remote.ts` | Compile fixtures for every stage |
| `scripts/bench/web-remote-load.py` | Simulated phones for the stage 3 measurement |

Main existing files: `webRemote.ts`, `webRemotePage.ts`, `webRemoteCpp.ts`, `WebRemoteBody.tsx`, `StudioNode.tsx`, `graphStore.ts`, `displayNodeSync.ts`, `mountedDisplays.ts`, `displayDocument.ts`, `DisplayEditor.tsx`, `graphEvaluator.ts`, `emitOrder.ts`, `cppGenerator.ts`, `controlGraph.ts`, `templateControlRouting.ts`.

---

# Stage 1: Dial, 32 controls and the folding node

### Task 1: Pin today's output, then add Dial and 32 controls

**Files:**
- Create: `src/codegen/peripherals/__tests__/webRemoteUnchanged.test.ts`
- Modify: `src/state/peripherals/webRemote.ts`
- Test: `src/state/peripherals/__tests__/webRemote.test.ts`

**Interfaces:**
- Produces: `WEB_REMOTE_CONTROL_TYPES` containing `'Dial'` after `'Slider'`; `MAX_WEB_REMOTE_CONTROLS = 32`; exported `safeControlId(value: unknown): string` and `cleanWebRemoteLabel(value: unknown, fallback: string): string` (today's private `cleanLabel`).

- [ ] **Step 1: Record today's bytes before any edit.** One test, `serves the same page and sketch as version 1.2`. Build three remotes: no controls, one of each of the seven current types, and sixteen Sliders with one on a log scale. For each, take the SHA-256 of `webRemotePageHtml('Shelf "lights"', controls)` and of `JSON.stringify(webRemoteFirmware('r', { title, controls }, 'x'))`, asserted with `toMatchInlineSnapshot()`.
- [ ] **Step 2: Run it on the untouched source** so Vitest writes the six hashes: `npx vitest run src/codegen/peripherals/__tests__/webRemoteUnchanged.test.ts -u`. Expected: PASS, six hashes in the file. Never use `-u` on this file again.
- [ ] **Step 3: Write the failing model tests**

```ts
it('takes a Dial as a ranged control with the Slider\'s log scale', () => {
  const [dial] = normalizeWebRemoteControls([{ id: 'd', type: 'Dial', label: 'D',
    properties: { min: 1, max: 100, step: 1, initial: 10, scale: 'log', bogus: 1 } }])
  expect(webRemoteControlKind('Dial')).toBe('range')
  expect(webRemoteControlDataType('Dial')).toBe('float')
  expect(dial.properties).toEqual({ min: 1, max: 100, step: 1, initial: 10, scale: 'log' })
  expect(webRemoteStateRange(dial)).toEqual({ min: 1, max: 100, step: 1, scale: 'log' })
  expect(nextWebRemoteControlId([], 'Dial')).toBe('dial')
})
it('holds 32 controls and offers Add control until then', () => {
  const list = Array.from({ length: 40 }, () => ({ type: 'Slider' }))
  expect(normalizeWebRemoteControls(list)).toHaveLength(32)
  expect(webRemoteOutputs(list.slice(0, 31)).at(-1)?.id).toBe(TOUCH_CONTROL_ADD_HANDLE)
  expect(webRemoteOutputs(list).some((port) => port.id === TOUCH_CONTROL_ADD_HANDLE)).toBe(false)
})
```

- [ ] **Step 4: Run** `npx vitest run src/state/peripherals/__tests__/webRemote.test.ts`. Expected: both new tests FAIL.
- [ ] **Step 5: Add `Dial`** to the type list, `KIND` (`'range'`), `KEPT_PROPERTIES` (as Slider) and `ID_STEM` (`'dial'`). Raise the limit, export the two helpers, and correct the comments that say sixteen.
- [ ] **Step 6: Run** both test files and `npx tsc -b`. Expected: PASS, with the six hashes unchanged.
- [ ] **Step 7: Commit** `feat(web-remote): allow Dials and up to 32 controls`

### Task 2: The Dial on the list page

**Files:**
- Create: `src/state/peripherals/webRemoteDialJs.ts`
- Modify: `src/state/peripherals/webRemotePage.ts`
- Test: `src/state/peripherals/__tests__/webRemoteDial.test.ts`

**Interfaces:**
- Consumes: Task 1.
- Produces: `webRemoteDialSvg(position: number): string` (270° track and value arc, `position` 0 to 1); `WEB_REMOTE_DIAL_STYLE: string`; `WEB_REMOTE_DIAL_JS: string` defining page functions `dpos(c,x)`, `dval(c,p)`, `ddraw(c,x)` and `dial(c,i,el)`. They expect `q`, `show`, `slide`, `send` and `busy` in scope. The linear forms are in this string; log uses `lp` and `lv` from `RANGE_SCALE_LOG_JS`.

- [ ] **Step 1: Write the failing tests,** using the JSDOM harness of `a remote slider pressed without moving` and capturing `/set` bodies.

```ts
it.each([
  { min: 0, max: 100, step: 1, scale: 'linear', start: 20, dy: -30 },
  { min: 0, max: 1, step: 0.01, scale: 'linear', start: 0.5, dy: 24 },
  { min: 1, max: 1000, step: 1, scale: 'log', start: 10, dy: -40 },
  { min: 0, max: 100, step: 5, scale: 'linear', start: 90, dy: -500 },
])('a drag lands where the touch screen Dial does: $min-$max $scale $dy', async (row) => {
  expect(await dragDialOnPage(row)).toBeCloseTo(dialValueFromDrag(dialWidget(row), row.start, row.dy), 6)
})
it('is a slider to a screen reader and moves one step per arrow key', async () => {
  const ring = await dialOnPage({ min: 0, max: 10, step: 1, start: 4 })
  expect(ring.getAttribute('role')).toBe('slider')
  expect(ring.getAttribute('aria-valuemin')).toBe('0')
  expect(ring.getAttribute('aria-valuemax')).toBe('10')
  await press(ring, 'ArrowUp');   expect(ring.getAttribute('aria-valuenow')).toBe('5')
  await press(ring, 'ArrowLeft'); expect(ring.getAttribute('aria-valuenow')).toBe('4')
  await press(ring, 'End');       expect(ring.getAttribute('aria-valuenow')).toBe('10')
})
it('adds no Dial code to a page without one', () => {
  expect(webRemotePageHtml('T', sliders)).not.toContain('function dial(')
})
```

- [ ] **Step 2: Run** `npx vitest run src/state/peripherals/__tests__/webRemoteDial.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** In `controlHtml`'s `range` case add `data-ui="dial"`: an ordinary `.c` row, `<output>` in the middle of the ring, `role="slider"`, `tabindex="0"`, `touch-action:none`. Use pointer capture and a travel of 120 px. Append the Dial style and script only when a control is a Dial.
- [ ] **Step 4: Run** this file, `webRemoteUnchanged.test.ts` and `src/state/displays/__tests__/logScaleControls.test.ts`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(web-remote): draw a Dial on the phone page`

### Task 3: The folding node, and stage 1 release work

**Files:**
- Create: `src/state/peripherals/webRemoteRows.ts`, `scripts/compile-fixtures/web-remote.ts`
- Modify: `src/state/uiStore.ts`, `src/components/Canvas/bodies/WebRemoteBody.tsx`, `src/components/Canvas/StudioNode.tsx` (outputs memo near 1330), `src/components/Canvas/NodeGraphCanvas.tsx` (near 1345), `HelpModal/reference/input.ts`, `README.md`, `CHANGELOG.md`, `docs/design/networking.md`, `docs/release/beta-support-matrix.md`
- Test: `src/state/peripherals/__tests__/webRemoteRows.test.ts`, `src/components/Canvas/bodies/__tests__/WebRemoteBody.test.tsx`

**Interfaces:**
- Produces: `WEB_REMOTE_FOLD_ABOVE = 8`; `drawnWebRemoteRows<T extends { id: string }>(rows: readonly T[], wired: ReadonlySet<string>, controlCount: number, showAll: boolean): { drawn: T[]; folded: number }`, where `id` is a port id; `uiStore.webRemoteShownUnwired: Record<string, true>` with `setWebRemoteUnwiredShown(nodeId: string, shown: boolean)`, not persisted.

- [ ] **Step 1: Write the failing tests**

```ts
it('folds only a remote with more than 8 controls, and never a wired row', () => {
  const rows = Array.from({ length: 9 }, (_, i) => ({ id: `remote:s${i}` }))
  expect(drawnWebRemoteRows(rows.slice(0, 8), new Set(), 8, false)).toEqual({ drawn: rows.slice(0, 8), folded: 0 })
  expect(drawnWebRemoteRows(rows, new Set(['remote:s4']), 9, false)).toEqual({ drawn: [rows[4]], folded: 8 })
  expect(drawnWebRemoteRows(rows, new Set(['remote:s4']), 9, true).drawn).toEqual(rows)
})
```

  In the body test, `shows wired rows and folds the rest behind Show 8 unwired`: nine Sliders with one wired give one control handle plus Add control and a button named `Show 8 unwired` with `aria-expanded="false"`. Clicking it draws nine and names it `Hide unwired`. A second test, `offers a Dial in the Add menu and draws it as a slider`.
- [ ] **Step 2: Run** both files. Expected: FAIL.
- [ ] **Step 3: Implement.** The body, `StudioNode` and `NodeGraphCanvas` all filter through `drawnWebRemoteRows`. Add the drawn rows to the body's `portKey` so React Flow remeasures handles. Edit mode shows all rows.
- [ ] **Step 4: Run** `npx vitest related src/state/peripherals/webRemoteRows.ts src/state/uiStore.ts src/components/Canvas/bodies/WebRemoteBody.tsx --run` and `npx tsc -b`. Expected: PASS.
- [ ] **Step 5: Browser check.** Build a remote with 20 controls, five wired. Fold and unfold it, reload, and check that wires still meet their sockets. Check a Dial in Phone preview at 360 × 640 by drag and arrow keys.
- [ ] **Step 6: Compile** fixture `list-32` (32 controls, three Dials) for one ESP32 and one ESP8266, in the Terminal panel: `npm run gen:compile-fixtures -- web-remote`. Register the family in `families.ts` like its neighbours. Expected: both compile.
- [ ] **Step 7: Docs.** Update the control list and counts. The release note says an older app drops Dials with their wires, and controls past 16.
- [ ] **Step 8: Commit** `feat(web-remote): fold unwired controls on a long remote`. **Stage 1 can ship here.**

---

# Stage 2: The designed page

### Task 4: Phone documents

**Files:**
- Create: `src/state/displays/phoneWidgets.ts`, `src/state/displays/phoneDocument.ts`
- Modify: `src/state/displays/displayDocument.ts` (`DisplayDocument`, `normalizeDisplayDocument`)
- Test: `src/state/displays/__tests__/phoneDocument.test.ts`

**Interfaces:**
- Consumes: `safeControlId`, `cleanWebRemoteLabel`, `MAX_WEB_REMOTE_CONTROLS`, `normalizeWebRemoteControls`.
- Produces:

```ts
// displayDocument.ts
interface DisplayDocument { surface?: 'phone' }   // added field; absent = panel
// phoneWidgets.ts: ids, labels, text, a Toggle's `initial`, and 32 controls
normalizePhoneWidgets(raw: readonly unknown[], normalized: DisplayWidget[]): DisplayWidget[]
// phoneDocument.ts
const PHONE_CANVAS = { width: 360, height: 640, maxHeight: 1024, grid: 8, foldGuide: 568 } as const
isPhoneDocument(document: DisplayDocument | null | undefined): boolean
createPhoneDocument(displayId: string, controls: readonly WebRemoteControl[]): DisplayDocument
phoneDocumentControls(document: DisplayDocument): WebRemoteControl[]      // widget list order, placed or not
appendPhoneControl(document: DisplayDocument, type: WebRemoteControlType, label?: string,
  properties?: Record<string, DisplayWidgetProperty>): { document: DisplayDocument; added: WebRemoteControl | null }
patchPhoneControl(document: DisplayDocument, controlId: string,
  patch: { label?: string; properties?: Record<string, DisplayWidgetProperty> }): DisplayDocument
resizePhoneDocument(document: DisplayDocument, height: number): DisplayDocument  // 8 px steps, never above a placed widget's end
```

- [ ] **Step 1: Write the failing tests**

```ts
it('creates an unplaced widget per control and projects the same controls back', () => {
  const controls = normalizeWebRemoteControls([
    { id: 'level', type: 'Slider', label: 'Level', properties: { min: 0, max: 5, step: 1, initial: 3 } },
    { id: 'on', type: 'Toggle', label: 'On', properties: { initial: true } },
    { id: 'spin', type: 'Dial', label: 'Spin' }])
  const document = normalizeDisplayDocument(createPhoneDocument('r1', controls))!
  expect(document).toMatchObject({ surface: 'phone', gridSize: 8, designSize: { width: 360, height: 640 } })
  expect(document.widgets.every((widget) => widget.bounds === undefined)).toBe(true)
  expect(phoneDocumentControls(document)).toEqual(controls)
})
it('leaves a panel document exactly as it was', () => {
  expect(normalizeDisplayDocument(panelDocument)).not.toHaveProperty('surface')
  expect(DISPLAY_DOCUMENT_SCHEMA_VERSION).toBe(1)
})
it('keeps both controls when port-safe ids collide, and the first keeps its id', () => {
  const ids = phoneDocumentControls(normalizeDisplayDocument(phoneWith(['slider1', 'Slider 1']))!).map((c) => c.id)
  expect(ids).toEqual(['slider1', 'slider1-2'])
})
it('holds 32 controls, 40-character labels, 120-character text and 1024 px', () => {
  const big = normalizeDisplayDocument(phoneWithSliders(40, 'x'.repeat(90)))!
  expect(phoneDocumentControls(big)).toHaveLength(32)
  expect(phoneDocumentControls(big)[0].label).toHaveLength(40)
  expect(resizePhoneDocument(big, 5000).designSize.height).toBe(1024)
})
```

- [ ] **Step 2: Run** `npx vitest run src/state/displays/__tests__/phoneDocument.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** A renamed Container's children follow the new id. The normaliser accepts only `surface === 'phone'` and drops any other value.
- [ ] **Step 4: Run** `npx vitest related src/state/displays/displayDocument.ts --run` and `npx tsc -b`. Expected: PASS with golden vectors unchanged.
- [ ] **Step 5: Commit** `feat(web-remote): add phone surface documents`

### Task 5: The document owns the controls

**Files:**
- Modify: `src/state/displays/mountedDisplays.ts`, `src/state/displayNodeSync.ts`, `src/state/graphStore.ts` (create near 855, duplicate near 1886, `editWebRemoteIn` 3580 to 3700), `src/state/graphStoreTypes.ts`, `src/state/graphConnections.ts:97`, `src/state/graphNodeHelpers.ts:128`
- Test: `src/state/__tests__/webRemoteDesign.test.ts`

**Interfaces:**
- Consumes: Task 4.
- Produces: `ownsDesign(node: StudioNode, document: DisplayDocument): boolean` (panel with panel design, Web Remote with phone design); `phoneRemoteFor(documentId: string, nodes: readonly StudioNode[]): StudioNode | null`; store actions `createPhoneDesign(nodeId: string): void` and `removePhoneDesign(nodeId: string): void`. `panelsNamingDocument` and every function the spec lists also match `WebRemoteInput`. `hasDerivedDisplayPorts('WebRemoteInput')` is true.

- [ ] **Step 1: Write the failing tests.** Use a root graph with a remote (Slider `level` wired to an LED output's brightness, Toggle `on`).

```ts
it('designs a page in one undo step and keeps every wire', () => {
  createPhoneDesign('r'); expect(remote().displayId).toBe('r'); expect(wires()).toEqual(before)
  undo(); expect(documents()).toEqual({}); expect(remote().displayId).toBeUndefined()
})
it('projects designer edits onto the node and drops a removed control\'s wire', () => {
  setDisplayDocument(patchPhoneControl(doc(), 'level', { label: 'Glow' }))
  expect(controls()[0].label).toBe('Glow'); expect(wires()).toEqual(before)
  setDisplayDocument(removeDisplayWidget(doc(), 'level')); expect(wires()).toEqual([])
})
it('sends node edits to the document first', () => {
  updateWebRemoteControl('r', 'level', { properties: { max: 5 } })
  expect(doc().widgets.find((w) => w.id === 'level')?.properties.max).toBe(5)
  expect(controls()).toEqual(phoneDocumentControls(doc()))
})
it('undoes a dropped wire, its control and its widget together', () => {
  connectWebRemoteControl('r', 'out', 'gamma'); expect(controls()).toHaveLength(3)
  undo(); expect([controls().length, doc().widgets.length, wires().length]).toEqual([2, 2, 1])
  redo(); expect([controls().length, doc().widgets.length, wires().length]).toEqual([3, 3, 2])
})
it('keeps a wired start through the next projection, on connect and on load', () => {
  connectToggleTo('lit'); setDisplayDocument(doc())
  expect(control('on').properties.initial).toBe(true)
  expect(reload(saveWithoutStarts()).control('on').properties.initial).toBe(true)
})
it('saves, loads, duplicates, deletes and removes a design', () => {
  expect(reload(save()).documents()).toEqual(documents())      // orphan pruning keeps it
  duplicateNode('r'); expect(Object.keys(documents())).toHaveLength(2); expect(copy().displayId).not.toBe('r')
  removeNode(copy().id); expect(Object.keys(documents())).toEqual(['r'])
  removePhoneDesign('r'); expect(controls()).toHaveLength(2); expect(wires()).toEqual(before)
})
```

  Also `keeps wires when a screen holding wired controls is removed` (they behave as `removeDisplayScreen` does on a panel), and `never offers a phone design to a panel or the reverse`: `adoptScreenDesign` returns unchanged state, and a loaded remote naming a panel design loses `displayId` but keeps its controls.
- [ ] **Step 2: Run** `npx vitest run src/state/__tests__/webRemoteDesign.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
  - `syncDisplayNodesInContent` gains a `WebRemoteInput` branch only when its document exists. It writes `controls` and `outputs`. Without a document the node is returned as it is.
  - `editWebRemoteIn` edits the document when there is one, then syncs in the same `set`.
  - `withRemoteControlStart` and `withWiredWebRemoteStarts` stay pure over nodes. Their callers write changed starts back with one helper, `withRemoteStartsInDocuments(nodes: readonly StudioNode[], documents: DisplayDocumentRegistry): DisplayDocumentRegistry`, before projecting. `boardPartition.ts:577` does not call it.
  - `createPhoneDesign` does nothing outside the root graph, on a remote with a design, or at 8 designs. In the last case it reports the limit as panel creation does.
- [ ] **Step 4: Run** `npx vitest related src/state/displayNodeSync.ts src/state/displays/mountedDisplays.ts src/state/graphConnections.ts --run` and `npx tsc -b`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(web-remote): let a page design own the controls`

### Task 6: Groups, paste on the canvas and shared patterns

**Files:**
- Modify: `src/state/graphStore.ts` (`createGroup` 2087, paste 1393), `src/state/library/shareableContent.ts`, `src/state/rootGraphScope.ts:107`
- Test: `src/state/__tests__/webRemoteDesignScope.test.ts`

**Interfaces:**
- Consumes: Task 5.
- Produces: `withoutPhoneDesign(node: StudioNode): StudioNode` in `displayNodeSync.ts`. It removes `displayId`, `phoneLive` and `widgetSources` and restores the library inputs.

- [ ] **Step 1: Write the failing tests**
  - `leaves a designed remote in the main graph when its selection is grouped`: the remote stays in the root, its wire enters the new Group, and the document remains.
  - `still groups a remote with no design`.
  - `pastes a designed remote into a group with its controls and no design`: `controls` equal, `displayId` undefined, document count unchanged.
  - `copies a designed remote in the main graph with its own design`.
  - `shares a pattern without displayId or live inputs`: the shared node has neither, and its `controls` are equal.
- [ ] **Step 2: Run** the file. Expected: FAIL.
- [ ] **Step 3: Implement.** In `createGroup`, delete a designed remote from `idSet` in the same loop as hardware parts.
- [ ] **Step 4: Run** the file and `npx vitest related src/state/library/shareableContent.ts src/state/rootGraphScope.ts --run`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(web-remote): keep page designs in the main graph`

### Task 7: The designer's phone canvas

**Files:**
- Create: `src/components/DisplayEditor/PhoneCanvasControls.tsx` and its `.module.css`
- Modify: `src/components/DisplayEditor/DisplayEditor.tsx`, `DisplayWidgetPreview.tsx`, `src/state/player/wireFirstControls.ts` (394, 439), `src/state/displays/displayControlRangeRepair.ts`, `src/state/displays/displayEditor.ts` (`displayLayoutIssues`), `src/state/displays/displayThemePresets.ts:84`
- Test: `src/components/DisplayEditor/__tests__/DisplayEditorPhone.test.tsx`

**Interfaces:**
- Consumes: `phoneRemoteFor`, `isPhoneDocument`, `PHONE_CANVAS`, `resizePhoneDocument`.
- Produces: `phoneWidgetGroup(type: DisplayWidgetType): 'Controls' | 'Live items' | 'Layout'` in `phoneDocument.ts` (Text and Marquee are Layout); `PhoneCanvasControls({ document, pageBytes, onHeight }: { document: DisplayDocument; pageBytes: number | null; onHeight: (height: number) => void })`; `phoneBackgroundAssetId(themeId: string): string | null`, the pack's portrait background.

- [ ] **Step 1: Write the failing tests**
  - `opens a phone design with no panel mounted`: canvas 360 × 640, heading is the remote's label.
  - `groups the palette and offers no live items yet`: groups `Controls` (8) and `Layout` (Container, Image/Icon, Text, Marquee). No `Live items` group.
  - `hides what belongs to a panel`: no orientation, templates, Try it live, touch calibration, Enabled or round-glass text.
  - `offers unplaced controls in Connected and places one in the open screen`.
  - `sends a wired control back to Connected when it is deleted from the page`, and removes an unwired one, as on a touch screen.
  - `raises the page for every screen with Longer page, up to 1024`.
  - `draws the 568 px guide and the controls meter`: a 32-control design reads `32 / 32`, and adding one announces the limit and changes nothing.
  - `keeps the touch rules`: a 40 px high Button and two Buttons 4 px apart each give an issue; density and glyph checks give none for `Žluťoučký`.
  - `applies a theme preset with the pack's portrait background`.
- [ ] **Step 2: Run** the file. Expected: FAIL.
- [ ] **Step 3: Implement.** Resolve the document's owner once, near `sourceKind` (270), and derive `isPhone` from the document. `displayControlEdges`, `displayControlWires` and `displayWidgetTargetRangeRepair` look only for a Touch node's `widget:<id>:out` wires, so they must also read a remote's `remote:<id>` wires. Use a system font stack instead of Montserrat, `text-overflow: ellipsis`, and no `displayPanelText` filter on a phone surface. The background covers the canvas and the theme colour fills around it.
- [ ] **Step 4: Run** all of `src/components/DisplayEditor/__tests__` and `npx vitest related src/state/displays/displayEditor.ts --run`. Expected: PASS; panel tests unchanged.
- [ ] **Step 5: Commit** `feat(designer): draw phone pages`

### Task 8: Paste between a touch screen and a phone page

**Files:**
- Modify: `src/state/displays/displayEditor.ts` (`pasteDisplayWidgets` 510), `src/state/displays/phoneDocument.ts`, `src/components/DisplayEditor/DisplayEditor.tsx`
- Test: `src/state/displays/__tests__/phonePaste.test.ts`

**Interfaces:**
- Produces: `phoneEditRefusal(document: DisplayDocument, adding: readonly Pick<DisplayWidget, 'type' | 'properties'>[], wiredHandles: ReadonlySet<string>): string | null`. Every widget add and paste calls it. `null` means allowed.

- [ ] **Step 1: Write the failing tests**
  - `pastes a panel's Slider and Container into a phone page`: new ids, child still in the copied container, bounds inside 360 × 640, no edges added.
  - `pastes phone widgets into a small panel inside its glass`.
  - `refuses the whole paste past 32 controls`: 30 present plus 3 leaves the document as the same object, and the message contains `32 controls`.
  - `refuses live widgets until they are offered`: a Chart, or a Text bound to a source, is refused by its widget name.
- [ ] **Step 2: Run** the file. Expected: FAIL.
- [ ] **Step 3: Implement.** Shrink a widget wider than the canvas to fit; otherwise use `constrainDisplayWidgetBounds`. Announce the refusal through the designer's existing announcement.
- [ ] **Step 4: Run** the file and `displayEditor.test.ts`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(designer): paste between touch screens and phone pages`

### Task 9: The designed page

**Files:**
- Create: `src/state/peripherals/phonePage/phonePageHtml.ts`, `phoneWidgetHtml.ts`, `phonePageStyle.ts`, `phonePageScript.ts`
- Modify: `src/state/peripherals/webRemotePage.ts`
- Test: `src/state/peripherals/__tests__/phonePage.test.ts`, `src/state/peripherals/__tests__/phonePageScript.test.ts`

**Interfaces:**
- Consumes: Tasks 2 and 4.
- Produces:

```ts
type PhonePageArt = Readonly<Record<string, string>>              // asset id -> SVG text
interface PhonePageDesign { document: DisplayDocument; art: PhonePageArt }
webRemotePageHtml(title: unknown, controls: readonly WebRemoteControl[], design?: PhonePageDesign): string
webRemotePageRevision(html: string): string                       // 8 hex digits of the page without its own revision
interface PhoneState { r: string; c: (number | string)[] }        // the /s and /set reply of a designed page
```

  Preview messages keep `{ fls: 'wr' }`, with `v` holding a `PhoneState`. `data-i` is the control's index in `controls`, placed or not.

- [ ] **Step 1: Write the failing page tests**
  - `is the list page without a design` (equal to the two-argument call).
  - `places every placed widget at its bounds and leaves unplaced ones out`, reading `left/top/width/height` for one of each control and layout type.
  - `uses native controls`: Slider is `input[type=range]`, Text Entry a form with `enterkeyhint="send"`, Button and Toggle `button`, Dial `role=slider`.
  - `escapes every authored string`: `</script><b>"'&` in the title, label, text, options, on/off words, placeholder and screen name leaves no `<b>` and exactly one `</script>`.
  - `embeds each image once and isolates it`: two widgets sharing an icon give one `data:image/svg+xml` occurrence, and no pack SVG is inlined as markup.
  - `tints an icon through a mask` and `ends long text in dots`.
  - `draws captions and text where the designer does`: boxes equal `displayWidgetCaptionLayout` and `displayWidgetTextTokens`.
- [ ] **Step 2: Write the failing script tests** in JSDOM with fake timers and a fake `fetch`

```ts
it.each([[360, 640, 1], [320, 568, 320 / 360], [412, 760, 412 / 360], [900, 1400, 1.5], [740, 340, 1]])(
  'fits %i x %i at %f', (w, h, scale) => expect(pageScale(open(design, w, h))).toBeCloseTo(scale, 4))
it('goes to another screen on this phone only, and still sends the press', async () => {
  await tap('next'); expect(visibleScreen()).toBe('second'); expect(sent()).toEqual(['i=0&v=1', 'i=0&v=0'])
})
it('keeps one drag update in flight, skips to the newest and always sends the last', async () => {
  holdReplies(); drag([10, 20, 30]); expect(sent()).toEqual(['i=1&v=10'])
  await reply(); expect(sent().at(-1)).toBe('i=1&v=30')
})
it('never drops or reorders presses and releases', async () => {
  holdReplies(); tapTwice(); await replyAll(); expect(values()).toEqual([1, 0, 1, 0])
})
it('releases a held Button when the phone locks, and sends no old drag after it', async () => {
  hold('go'); drag([40]); hidePage(); await replyAll()
  expect(values('go').at(-1)).toBe(0); const n = sent().length; showPage(); await settle()
  expect(sent()).toHaveLength(n)
})
it('reloads when the board serves another page', async () => { await poll({ r: 'ffffffff', c: [] }); expect(reloads()).toBe(1) })
it('shows the offline strip only while the board does not answer', async () => {
  expect(strip().hidden).toBe(true); await failPoll(); expect(strip().hidden).toBe(false); await okPoll(); expect(strip().hidden).toBe(true)
})
```

- [ ] **Step 3: Run** both files. Expected: FAIL.
- [ ] **Step 4: Implement.** Scale `= min(1.5, innerWidth / 360)`, and at most 1 when the viewport is wider than high. Apply it with a CSS transform inside a wrapper of the scaled height, centred, scrolling vertically, with `env(safe-area-inset-*)` padding. Declare each image once as a CSS custom property holding a data URI, used by `background-image` or `mask-image`. All sends go through one ordered queue: numbers for the same control replace each other while waiting, and press events never do. Polls wait `max(1000, 3 * lastReplyMs)` and never overlap. A held Button still repeats every 400 ms, behind the queue.
- [ ] **Step 5: Run** both files, `webRemoteUnchanged.test.ts` and `npx tsc -b`. Expected: PASS.
- [ ] **Step 6: Commit** `feat(web-remote): generate a designed phone page`

### Task 10: Page art

**Files:**
- Create: `src/utils/phonePageArt.ts`
- Modify: `src/hooks/useCustomDisplayAssets.ts`
- Test: `src/utils/__tests__/phonePageArt.test.ts`

**Interfaces:**
- Produces: `phonePageAssetIds(document: DisplayDocument): string[]` (background and placed images and icons, unique, in first-use order); `loadPhonePageArt(document: DisplayDocument, fetchText?: (url: string) => Promise<string>): Promise<{ art: PhonePageArt; issues: string[] }>`; `usePhonePageArt(document: DisplayDocument | undefined, enabled: boolean): { art: PhonePageArt; ready: boolean; issues: string[] }`; `useCustomDisplayAssets(...)` also returns `phoneArt: Record<string, PhonePageArt>`, keyed by design id.

- [ ] **Step 1: Write the failing tests**
  - `lists each asset once and skips unplaced widgets`.
  - `fetches only catalogue files`: an id missing from `displayAsset` is an issue and is never requested.
  - `reports a failed fetch by asset name and does not keep it`: a second call fetches again.
  - `waits for trust`: an untrusted project requests nothing and reports the existing trust sentence.
- [ ] **Step 2: Run** the file. Expected: FAIL.
- [ ] **Step 3: Implement.** Share one WeakMap cache per document between Phone preview and builds. Minify by removing XML comments and whitespace between tags only.
- [ ] **Step 4: Run** the file and `npx vitest related src/hooks/useCustomDisplayAssets.ts --run`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(web-remote): load page artwork from the display pack`

### Task 11: The node and Phone preview

**Files:**
- Create: `src/components/Canvas/bodies/PhonePreview.tsx`
- Modify: `src/components/Canvas/bodies/WebRemoteBody.tsx`, `src/state/peripherals/webRemoteRows.ts`, `src/components/DisplayEditor/DisplayEditor.tsx`
- Test: `WebRemoteBody.test.tsx`, `src/components/Canvas/bodies/__tests__/PhonePreview.test.tsx`

**Interfaces:**
- Consumes: Tasks 5, 9 and 10; `openDisplayWorkspace(displayId)`.
- Produces: `PhonePreview({ nodeId, onClose }: { nodeId: string; onClose: () => void })`, which reads the node and design itself; `phoneState(nodeId: string, controls: readonly WebRemoteControl[], revision: string): PhoneState` in `webRemoteRuntime.ts`; `webRemoteControlGroups(controls: readonly WebRemoteControl[], document: DisplayDocument | undefined): { name: string | null; controls: WebRemoteControl[] }[]`, in screen order with `Not placed` last.

- [ ] **Step 1: Write the failing tests**
  - `offers Design page on a remote in the main graph and not inside a group`.
  - `shows Edit page, Phone preview and Edit once designed, with controls grouped by screen`.
  - `asks before removing the page design` and closes on Escape through `useEscapeLayer`. Cancelling changes nothing. Confirming brings the list page back.
  - `opens the same preview from the designer, which also shows the page size`: the designer's **Phone preview** button opens `PhonePreview`, and `PhoneCanvasControls` gets `pageBytes` from the generated page.
  - `shows the page the board serves`: the iframe `srcdoc` equals `webRemotePageHtml(title, controls, { document, art })`, and `sandbox` stays `allow-scripts`.
  - `answers the frame in the board's shape`: `op: 'get'` gives `v` equal to `phoneState(...)`. The list page still gets an array.
- [ ] **Step 2: Run** both files. Expected: FAIL.
- [ ] **Step 3: Implement.** Preview sizes: 320 × 568, 360 × 640, 412 × 760 and a turned phone.
- [ ] **Step 4: Run** both files and `npx tsc -b`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(web-remote): design and preview the page from the node`

### Task 12: Firmware, validation and RAM

**Files:**
- Create: `src/state/peripherals/webRemoteRam.ts`
- Modify: `src/codegen/peripherals/webRemoteCpp.ts`, `src/codegen/emitContext.ts`, `src/nodes/input/codegen.ts:72`, `src/codegen/controlGraph.ts:72,129`, `src/codegen/displays/templateControlRouting.ts`, `showControlRouting.ts`, `playerControlGraph.ts`, `showGenerator.ts`, `playerSketchGenerator.ts`, `src/utils/showUpload.ts`, `CapacityWatcher.tsx`, `MatrixOutputDeployPopup.tsx`, `src/utils/partValidation.ts:246`, `src/utils/validateGraph.ts`, `src/utils/firmwareRamEstimate.ts`
- Test: `webRemoteCpp.test.ts`, `src/utils/__tests__/webRemoteDesignValidation.test.ts`

**Interfaces:**
- Consumes: Tasks 9 and 10.
- Produces: `webRemoteFirmware(id, properties, hostname, options?: { design?: PhonePageDesign })`; `webRemoteControlEmission(id, properties, nodes, options?)`; `createControlGraph` gains a last parameter `phoneDesign?: (displayId: string) => PhonePageDesign | undefined`; generator options gain `phonePageArt?: Record<string, PhonePageArt>`; `webRemotePageLimit(fqbn: string): number` (65536 for `esp32:`, 32768 for `esp8266:`, `Infinity` for a board that cannot serve); `webRemoteRamBytes(properties: Record<string, unknown>): number`.

- [ ] **Step 1: Write the failing tests**
  - `embeds the exact designed page`: PROGMEM text equals `webRemotePageHtml(title, controls, design)`, in a normal sketch, a slideshow and an SD player.
  - `replies with the page revision and controls`: `/s` and `/set` bodies parse to `{ r, c }`, checked with the existing native harness where the file has one, else by emitted text.
  - `keeps the array reply for a list page` (Task 1 hashes).
  - `refuses a page over 32 KB on ESP8266 and allows it on ESP32`: the message names both sizes in KB.
  - `warns about wired but unplaced, placed but unused, and nothing placed`: three warnings; a Button with a Go to screen gives none.
  - `counts a remote in the RAM estimate`: 32 Sliders are 128 bytes and each Text Entry adds 64.
- [ ] **Step 2: Run** both files. Expected: FAIL.
- [ ] **Step 3: Implement.** A designed page is sent with `Cache-Control: no-store`, or a cached copy would reload for ever on a revision mismatch. Validation measures `new TextEncoder().encode(html).length` with loaded art. While art is missing the asset hook already blocks the build, so the size check waits.
- [ ] **Step 4: Run** `npx vitest related src/codegen/peripherals/webRemoteCpp.ts src/utils/partValidation.ts src/utils/firmwareRamEstimate.ts --run` and `npx tsc -b`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(web-remote): serve the designed page from the board`

### Task 13: Stage 2 proof and docs

**Files:**
- Modify: `scripts/compile-fixtures/web-remote.ts`, `HelpModal/reference/input.ts`, `CHANGELOG.md`, `docs/design/networking.md`, `docs/development/patterns/custom-screens.md`, `docs/release/beta-support-matrix.md`

- [ ] **Step 1: Browser check.** Design a two-screen page with a theme background, a tinted icon, a Container and all eight controls. Check it at 320 × 568, 360 × 640, 412 × 760 and 740 × 340 by screenshot: no clipped control, vertical scroll works, no console errors. Compare each widget with the designer canvas.
- [ ] **Step 2: Save, reload and undo** the design in the running app. Expected: wires and layout unchanged.
- [ ] **Step 3: Compile** `designed-normal`, `designed-show` and `designed-player` for ESP32, and `designed-normal` for ESP8266. Take the other ESP8266 sketch types only where the app builds them for that board. Expected: all compile.
- [ ] **Step 4: Docs.** Explain ownership and projection once, in `custom-screens.md`. The release note says an older app drops the design and keeps the first 16 controls.
- [ ] **Step 5: Commit** `docs: cover designed Web Remote pages`. **Stage 2 can ship here.**

---

# Stage 3: Live items in normal sketches

### Task 14: Live items, their inputs and their limits

**Files:**
- Create: `src/state/displays/phoneLive.ts`
- Modify: `src/state/displayNodeSync.ts`, `src/state/graphNodeHelpers.ts`, `src/state/graphConnections.ts`, `src/state/graphStore.ts` (`connectRoot`, `unwiresPanel`), `src/state/displays/phoneDocument.ts`, `src/state/displays/mountedDisplays.ts` (`documentDisplaySourceKind`, `documentDisplaySourceLabel`), `DisplayEditor.tsx`, `PhoneCanvasControls.tsx`, `WebRemoteBody.tsx`
- Test: `src/state/displays/__tests__/phoneLive.test.ts`, `src/state/__tests__/webRemoteDesign.test.ts`

**Interfaces:**
- Consumes: `displayWidgetSources`, `displayWidgetIsBound`, `displayWidgetIsControl`, `phoneEditRefusal`.
- Produces:

```ts
const PHONE_LIVE_LIMITS = { items: 16, spectrums: 1, textBytes: 63 } as const
interface PhoneLiveItem { widgetId: string; type: DisplayWidgetType; dataType: DisplayWidgetPortDataType; field: string | null; bars?: number }
phoneLiveItems(document: DisplayDocument, wiredHandles: ReadonlySet<string>): PhoneLiveItem[]  // widget list order
phoneLiveInputs(document: DisplayDocument): NodePort[]   // Display first when any widget is bound, then unbound live widgets
phoneWireRefusal(document: DisplayDocument, targetHandle: string, wiredHandles: ReadonlySet<string>): string | null
```

  `syncDisplayNodesInContent` also writes `inputs`, `properties.phoneLive: PhoneLiveItem[]` and `properties.widgetSources` on a designed remote.

- [ ] **Step 1: Write the failing tests**

```ts
it('counts readings always, and Text or Marquee only while fed', () => {
  const doc = phoneWithWidgets(['Numeric Readout', 'Text', 'Marquee', 'Image/Icon', 'Container', 'Slider'])
  expect(types(phoneLiveItems(doc, new Set()))).toEqual(['Numeric Readout'])
  expect(types(phoneLiveItems(doc, new Set([port('Text')])))).toEqual(['Numeric Readout', 'Text'])
})
it('gives an input to each unbound live widget and Display only for a bound one', () => {
  expect(phoneLiveInputs(unbound).map((p) => p.id)).toEqual(['widget:temp:value'])
  expect(phoneLiveInputs(oneBound).map((p) => p.id)).toEqual(['display', 'widget:temp:value'])
  expect(phoneLiveInputs(twoScreensWithSlider).some((p) => p.id === 'screen' || p.id.endsWith(':set'))).toBe(false)
})
it('refuses the 17th item and a second Spectrum, by wire and by edit', () => {
  expect(phoneWireRefusal(sixteenAndText, port('Text'), new Set())).toContain('16 live items')
  expect(phoneEditRefusal(sixteen, [gauge], new Set())).toContain('16 live items')
  expect(phoneEditRefusal(oneSpectrum, [spectrum], new Set())).toContain('one Spectrum')
})
```

  In the store test, `keeps live wires through save and load` (the library rebuild in `normalizeLoadedGraph` must not drop them), `drops a live wire when its widget is bound or removed`, `says how many live wires go when the design is removed`, and `never drops a live wire on duplicate or undo`.
- [ ] **Step 2: Run** both files. Expected: FAIL.
- [ ] **Step 3: Implement.** Every connection path asks `phoneWireRefusal` and shows the reason like other refused drops. The palette gains **Live items**, and pasting live widgets now follows the limits. Node rows: live sockets on the left, folded by the same rule; bound items have no row. The meter shows live items out of 16. Remove the stage 2 refusal of live widgets.
- [ ] **Step 4: Run** `npx vitest related src/state/displayNodeSync.ts src/state/displays/phoneDocument.ts --run` and `npx tsc -b`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(web-remote): give live items their own inputs`

### Task 15: Preview evaluation and the worker

**Files:**
- Create: `src/state/evaluator/phoneLive.ts`
- Modify: `src/state/graphEvaluator.ts` (`hotNodeIds`, `evaluateGraphFull`), `src/codegen/emitOrder.ts:53`, `src/state/peripherals/webRemoteRuntime.ts`, `src/components/Preview/previewWorker.ts:356`, `src/components/Preview/LEDPreview.tsx`
- Test: `src/state/evaluator/__tests__/phoneLive.test.ts`, `src/components/Preview/__tests__/previewWorker.test.ts`, `workerGate.test.ts`

**Interfaces:**
- Consumes: Task 14's `properties.phoneLive`.
- Produces:

```ts
// state/displays/phoneLive.ts
type PhoneLiveValue = number | string | [string, number, number] | null   // tuple: pattern name, place, count
interface PhoneLiveValues { l: PhoneLiveValue[]; f: number[] | null }      // f: Spectrum bar heights, 0-255
encodePhoneLiveValue(item: PhoneLiveItem, value: unknown): PhoneLiveValue
// state/evaluator/phoneLive.ts
evaluatePhoneLive(node: StudioNode, input: (portId: string) => PortValue | null): PhoneLiveValues
const PHONE_LIVE_OUTPUT = 'phoneLive'                                      // key in the node's evaluated ports
// webRemoteRuntime.ts
publishPhoneLive(nodeId: string, values: PhoneLiveValues): void
readPhoneLive(nodeId: string): PhoneLiveValues | null
```

  Encoding: numbers round to 4 decimals; non-finite is `null`; booleans are 1 or 0; colours are `0xRRGGBB`; text is cut to 63 bytes on a whole character; missing is `null`. A Spectrum's place in `l` is always `null`, because its bars travel in `f`.

- [ ] **Step 1: Create the shared value table** `src/state/peripherals/__tests__/phoneLiveVectors.ts`: rows `{ item, properties, value, encoded, shown }`, covering every live type with a normal value, both range ends, NaN, missing, negative, a colour, `"</script>\n`, and 62 bytes of text followed by an emoji. Tasks 16 and 17 use the same rows.
- [ ] **Step 2: Write the failing tests**
  - `encodes every row of the table`.
  - `lets a page show the status of an output it dims`: a Slider drives the LED output's brightness and the output feeds the remote's Display. The live level equals the Slider value in the same pass, and `findSignalLoops` returns none.
  - `reads a quick tap once`: the press output is true for one pass, with live inputs wired downstream of it.
  - `evaluates what feeds a live item on every frame`: with `auxNodes` false the feeder is evaluated. A remote with no live wire adds nothing to the hot set.
  - `returns live values in every worker answer`: a request with `fullPass: false` has the remote in `liveOutputs`, and `displayDocuments` is never read.
  - `keeps a graph with a Web Remote in the worker`.
- [ ] **Step 3: Run** the three files. Expected: FAIL.
- [ ] **Step 4: Implement.** `WebRemoteInput` evaluates controls only. After its node loop, `evaluateGraphFull` calls `evaluatePhoneLive` for each remote with live items and stores the result under `PHONE_LIVE_OUTPUT`. The main thread publishes from the pass result, whichever thread ran it. `orderingEdges` drops edges into a remote's `widget:` and `display` handles.
- [ ] **Step 5: Run** `npx vitest related src/state/graphEvaluator.ts src/codegen/emitOrder.ts src/components/Preview/previewWorker.ts --run` and `npx tsc -b`. Expected: PASS.
- [ ] **Step 6: Commit** `feat(web-remote): evaluate live items after the graph`

### Task 16: Live items on the page

**Files:**
- Modify: `src/state/peripherals/phonePage/{phoneWidgetHtml,phonePageScript,phonePageStyle}.ts`, `webRemoteRuntime.ts` (`phoneState`), `PhonePreview.tsx`
- Test: `phonePage.test.ts`, `phonePageScript.test.ts`

**Interfaces:**
- Consumes: Task 15, `phoneLiveVectors.ts`.
- Produces: `PhoneState` gains `l?: PhoneLiveValue[]` and `f?: number[]`. The page asks for a Spectrum with `/s?f=1`, or `{ op: 'get', f: 1 }` in preview. `data-l` is the item's index in `phoneLive`.

- [ ] **Step 1: Write the failing tests**
  - `shows every row of the value table as the touch screen does`: the page's text equals `shown`, itself asserted against `formatNumberText`, `displaySwatchCaption` and `displayPatternOrdinal`.
  - `writes live text as text`: `<img onerror>` stays visible text and `document.images` is empty.
  - `polls at the pace of what it shows`

```ts
it.each([
  ['Spectrum on this screen', 100], ['Spectrum on another screen', 1000], ['gauge on this screen', 250],
  ['chart on another screen', 250], ['gauge on another screen', 1000], ['controls only', 1000],
])('%s: %i ms', async (design, wait) => expect(await gapBetweenPolls(design)).toBe(wait))
it('gives a slow board three reply times of rest and never overlaps', async () => {
  expect(await gapBetweenPolls('gauge on this screen', { replyMs: 400 })).toBe(1200); expect(maxInFlight()).toBe(1)
})
it('stops while hidden, resumes at once and waits 1000 ms after a failure', async () => {
  hidePage(); await advance(5000); expect(polls()).toBe(0); showPage(); expect(polls()).toBe(1)
  await failPoll(); await advance(999); expect(polls()).toBe(1); await advance(1); expect(polls()).toBe(2)
})
```

  - `keeps chart history through a screen change and leaves a gap while offline`: sampled at the widget's interval, at most `displayChartPoints` points, two separate line segments after an outage.
  - `asks for the Spectrum only while one is on screen`.
  - `eases a gauge between readings`, and jumps under `prefers-reduced-motion`.
- [ ] **Step 2: Run** both files. Expected: FAIL.
- [ ] **Step 3: Implement.** The number formatter in the page is a static JS port of `formatNumberText`. Include each renderer's script only when the design has that type.
- [ ] **Step 4: Run** both files and `webRemoteUnchanged.test.ts`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(web-remote): show live items on the phone page`

### Task 17: Live values in a normal sketch

**Files:**
- Modify: `src/codegen/peripherals/webRemoteCpp.ts`, `src/nodes/input/codegen.ts`, `src/nodes/output/codegen.ts:528-620`, `src/codegen/emitContext.ts`, `src/codegen/cppGenerator.ts` (1188, 1227), `src/codegen/emitOrder.ts:164`, `src/state/peripherals/webRemoteRam.ts`
- Create: `src/codegen/displays/displayInputExpressions.ts`
- Test: `src/codegen/peripherals/__tests__/webRemoteLiveCpp.test.ts`, `src/codegen/__tests__/emittedDeclarationOrder.test.ts`

**Interfaces:**
- Consumes: Task 14's node properties, `resolveBoundWidgets`, `normalSketchSourceExpressions`.
- Produces: `displayInputReadings(node, ctx): PhoneLiveReading[]`, extracted from `TransportDisplay`'s wire and source reading and used by both; `interface PhoneLiveReading { widgetId: string; role: string; expression: string; live?: string }`; `webRemoteFirmware` option `fed?: ReadonlySet<string>` (widget ids with a reading); `webRemoteLivePublicationCpp(id: string, items: readonly PhoneLiveItem[], readings: readonly PhoneLiveReading[]): string[]`; `EmitContext.phoneLivePublication: string[]`.

- [ ] **Step 1: Write the failing tests**
  - `stores live values after the LED output, at most every 50 ms`: publication follows the LED output's block, inside `if ((uint32_t)(millis() - _wrLiveMs_r) >= 50u)`.
  - `declares control outputs before their readers with live wires in the graph`.
  - `emits only what the design uses`: no text buffer without live text, no `_wrSpectrum` without a Spectrum, and `null` with no storage for an unfed item.
  - `answers with the encoded table`: run the emitted reply builder natively, skipped without g++ like the existing parity tests, and compare `JSON.parse` with `encoded` for every row. Without g++ the test still asserts the emitted escaping lines.
  - `sends the Spectrum only when asked` (`server.arg("f")`).
  - `blanks a value from a board that stopped answering`: the `live` expression gates the store.
  - `leaves panel sketches unchanged after the extraction`: existing panel tests and goldens pass.
- [ ] **Step 2: Run** both files. Expected: FAIL.
- [ ] **Step 3: Implement.** Keep numbers in `static float`, text in `static char[64]` with the existing whole-character cut, and bar heights in `static uint8_t`. Push publication where `customDisplayPublication` is pushed. Treat a remote with a wired live input as a root beside `TERMINAL_NODE_TYPES`, only when it has such a wire. Add these bytes to `webRemoteRamBytes`.
- [ ] **Step 4: Run** `npx vitest related src/codegen/peripherals/webRemoteCpp.ts src/nodes/output/codegen.ts --run` and `npx tsc -b`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(web-remote): send live values from the board`

### Task 18: Validation and linked boards

**Files:**
- Modify: `src/utils/partValidation.ts`, `src/utils/validateGraph.ts`, `src/build/boardLinks.ts` (140, 222, 324), `src/build/boardPartition.ts`
- Test: `webRemoteDesignValidation.test.ts`, `src/state/__tests__/multiBoard.test.ts`

- [ ] **Step 1: Write the failing tests**
  - `stops an imported design with 17 live items or two Spectrums`: one error each, naming the limit.
  - `warns about a binding the wired source cannot answer`, in a panel's words.
  - `in this stage refuses live items in a slideshow or SD player by name`: one error per fed item, removed in Task 21.
  - `carries a live number from another board over the link` and `reports a live type the link cannot carry`: a Spectrum gives an error naming the widget, never a silent drop.
- [ ] **Step 2: Run** both files. Expected: FAIL.
- [ ] **Step 3: Implement** with the existing link wire rules, using the remote's derived inputs as the type source.
- [ ] **Step 4: Run** both files and `npx vitest related src/build/boardLinks.ts --run`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(web-remote): check live items before a build`

### Task 19: Stage 3 proof, measurement tools and docs

**Files:**
- Create: `scripts/bench/web-remote-load.py`
- Modify: `scripts/compile-fixtures/web-remote.ts`, `HelpModal/reference/input.ts`, `README.md`, `CHANGELOG.md`, `docs/design/networking.md`, `docs/plans/bench-backlog.md` (D-02), `docs/release/beta-support-matrix.md`
- Test: `backend/tests/test_web_remote_load.py`

**Interfaces:**
- Produces: `python scripts/bench/web-remote-load.py --host <address> --phones 0|1|2 [--spectrum] [--load-page] --seconds 20`. It polls as the page does and prints reply-time median, 95th percentile and maximum, and failures. Frame rate and longest pause come from the sketch's existing telemetry.

- [ ] **Step 1: Write the failing test** `waits as the page does`: `next_wait(kind: str, last_reply_ms: float) -> float` gives 100, 250 and 1000, and 1200 for a 400 ms reply. Run it, expect FAIL, implement with the standard library only, and expect PASS.
- [ ] **Step 2: Browser check** one page with every live type at the four sizes, with values moving, a chart kept across screens and no console errors. Compare each reading with a touch screen design fed by the same wires.
- [ ] **Step 3: Compile** `live-normal` (16 items with a Spectrum) for ESP32 and `live-normal-small` for ESP8266. Expected: both compile, and the RAM estimate is not below the compiler's figure for the remote's globals.
- [ ] **Step 4: Record the measurement** when figures exist, for ESP32 and ESP8266: no phone, one phone, two phones, and a page load near the limit. If polling costs more than 5% of the frame rate, lower `PHONE_LIVE_LIMITS` or the poll table and update spec, tests and docs together. Until then live items are marked experimental in the support matrix, and nothing waits on it.
- [ ] **Step 5: Docs and commit** `docs: cover live items on the phone page`. **Stage 3 can ship here.**

---

# Stage 4: Live items in Pattern Slideshow and SD player

### Task 20: Live readings through the control graph

**Files:**
- Modify: `src/codegen/displays/templateControlRouting.ts`, `src/codegen/controlGraph.ts`
- Test: `src/codegen/displays/__tests__/phoneLiveRouting.test.ts`

**Interfaces:**
- Consumes: `PhoneLiveReading`, `resolveBoundWidgets`, `createControlGraph(...).input` and `.resolve`.
- Produces: `TemplateControlRouting.phoneLive: { nodeId: string; items: PhoneLiveItem[]; readings: PhoneLiveReading[] } | null`; the control graph gains `requireRemote(nodeId: string): void`, which emits a remote that no control wire reaches.

- [ ] **Step 1: Write the failing tests**
  - `resolves numbers, switches and colours`: one reading each, colours packed as `0xRRGGBB`.
  - `answers bound fields from the show and from the player`: pattern name, place and count in a show, and song title in a player, equal to a panel's expressions for the same source.
  - `refuses a Spectrum and an unsupported wire by name`: `errors` contains the widget's label, and no reading is made.
  - `emits a remote that only shows values`: no control wired, one live wire, and the server is still emitted once.
  - `keeps a control's own value readable by a live item on the same page` with no cycle error.
- [ ] **Step 2: Run** the file. Expected: FAIL.
- [ ] **Step 3: Implement.** Reuse the lookup that chooses a panel's source table by lifting that callback out of `bindCustomDisplaySources`' call into a local `sourceExpressionsFor(nodeId)`.
- [ ] **Step 4: Run** the file and `npx vitest related src/codegen/displays/templateControlRouting.ts --run`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(web-remote): route live items through a show's controls`

### Task 21: Slideshow and SD player sketches

**Files:**
- Modify: `src/codegen/showGenerator.ts` (near 2133), `src/codegen/playerSketchGenerator.ts` (beside its custom display loop), `src/utils/partValidation.ts`, `scripts/compile-fixtures/web-remote.ts`, `HelpModal/reference/input.ts`, `CHANGELOG.md`, `docs/design/networking.md`, `docs/release/beta-support-matrix.md`
- Test: `src/codegen/__tests__/webRemoteLiveTemplates.test.ts`

**Interfaces:**
- Consumes: Task 20's `phoneLive`, Task 17's `webRemoteLivePublicationCpp`.

- [ ] **Step 1: Write the failing tests**
  - `stores live values after the show's LED output` and the same for the player.
  - `serves the same page and reply as a normal sketch`: equal PROGMEM text and an equal reply builder for the same design.
  - `no longer refuses supported live items`, while a Spectrum stays an error by name.
  - `leaves a show with no live items unchanged`: the sketch equals the one from before this task, hashed first as in Task 1.
- [ ] **Step 2: Run** the file. Expected: FAIL.
- [ ] **Step 3: Implement** and narrow the Task 18 error to what routing refuses.
- [ ] **Step 4: Run** `npx vitest related src/codegen/showGenerator.ts src/codegen/playerSketchGenerator.ts --run` and `npx tsc -b`. Expected: PASS.
- [ ] **Step 5: Compile** `live-show` and `live-player` for ESP32, plus ESP8266 for each type the app builds there. Expected: all compile.
- [ ] **Step 6: Browser check** a slideshow page showing the pattern name and place, and a player page showing the song title and progress.
- [ ] **Step 7: Docs and commit** `feat(web-remote): show live items in slideshows and SD players`. **Stage 4 can ship here.**
