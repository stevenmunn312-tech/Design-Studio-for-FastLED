# Web Remote phone page: design

Date: 2026-12-31. Status: awaiting Steve's approval. No code until then.

## Intent

A Web Remote serves a plain list of controls to a phone. Steve wants its page to be designed freely in the screen designer that touch screens already use: placed controls, themes, backgrounds, icons, containers and several screens, plus live items fed from the graph.

The reason, as read from the request and not confirmed: a phone should be as capable a control surface as a touch screen, without buying one.

## Goals

- A **Design page** button on the Web Remote node opens the existing designer on a phone canvas.
- One design holds the layout, the controls and the live items.
- Dial joins the control types. A remote holds up to 32 controls.
- Existing controls keep their ids, wires, ranges and start values, and appear in the designer ready to place.
- Phone preview shows the exact page the board serves.
- The graph preview, the phone page and the firmware behave the same.

## Non-goals

- Access from outside the home network, logins, or a phone app.
- A separate landscape layout.
- Chart history kept on the board.
- The graph moving a phone between screens, or writing a control's value (the **Set** inputs a touch screen control has).
- Pictures the user uploads. Art comes from the installed display pack, as on touch screens.

## This would be a failure if

- A current project's page changes, or a wire is lost, without the user designing a page.
- An open phone makes the LEDs visibly stutter in steady use.
- Phone preview and the board disagree.

## Decisions Steve made

- The shared designer with an HTML renderer.
- A phone turned sideways shows the same layout and scrolls.
- Chart history is kept on the phone, so a chart starts empty when the page opens.

He also accepted the direction in the message of 2026-12-31 that recommended the limits, storage, node layout and stages. Items marked **(my call)** were not in that message.

## Approaches considered

1. **Shared design, HTML output. Chosen.** The page is a `DisplayDocument` edited in `DisplayEditor`, drawn for the phone by a new HTML generator. It reuses the designer, themes, undo and copy. It costs one more renderer to keep in step.
2. **Design stored on the node.** Simpler ownership, but it needs its own undo, copy, sharing and normalisation.
3. **An automatic list with sections.** Fits every phone, but gives up free placement, which is the point.

## Ownership and storage

- The design is an entry in the workspace's `displayDocuments`. The Web Remote names it with a `displayId` property, as a `TransportDisplay` panel does. It counts towards the existing limit of 8 designs.
- `DisplayDocument` gains an optional `surface: 'phone'`. Absent means a panel, so saved designs do not change. `DISPLAY_DOCUMENT_SCHEMA_VERSION` stays 1, because raising it would drop every saved design.
- **Once a design exists, it owns the controls.** The node's `controls` list is projected from it on every edit, in one direction, as `widgetSources` is projected onto a panel. The evaluator, the firmware and validation keep reading `controls`.
- The projection holds every control in the design, placed or not, in widget list order. A widget's id is the control's id, so ports stay `remote:<id>` and wires hold. Live items use `widget:<id>:value`.
- Phone documents hold control ids, labels and text to the Web Remote's limits (`safeControlId`, 40-character labels, 120-character text). A phone Toggle also keeps its `initial` start, which the shared property normaliser would drop.
- With a design, every edit to a control goes to the document first: a rename or range change on the node, a removal, and a wire dropped on **Add control**. A control made that way is unplaced and waits in the designer's **Connected** list.
- Existing code also writes a wired control's start value straight into `controls`: on connect (`graphConnections.ts`), on load (`withWiredWebRemoteStarts`) and in board partitioning. For a designed remote the first two write the document, or the next projection would undo them. Partitioning works on a copy for one build and stays as it is.
- **Design page** creates the document from the current controls, all unplaced, in one undo step. Nothing is placed for the user.
- **Remove page design**, on the node, asks first and says how many live wires go. Controls and their wires stay, and the list page returns. One undo restores it.
- These currently recognise only `TransportDisplay` and must recognise a Web Remote too: `pruneOrphanDisplayDocuments` (otherwise loading a project deletes the design), `panelsNamingDocument`, `releaseUnnamedDocument`, `freshDocumentId`, `duplicateNodeDocument`, `syncDisplayNodesInContent`, `syncDisplayProjection` and canvas copy and paste. A duplicated remote gets its own copy of the design.
- A phone design is never offered to a panel to adopt, or the reverse. They share by copy and paste.
- **(my call)** A remote inside a group has no **Design page** button, because designs belong to the main graph. Grouping a selection leaves a designed remote in the main graph, as it leaves hardware parts, so its design cannot be orphaned. A remote without a design can be grouped as today. A designed remote pasted into a group arrives with its controls and no design. Shared patterns leave `displayId` and live inputs out, and the shared remote uses its list page.
- An older app version drops the design on load but keeps the projected controls, up to the 16 it allows. It also drops every Dial, with its wire, because it does not know that type. This applies to list-page remotes too, and the release note says so.

## The designer

- Canvas: 360 wide, 640 high by default, 8 px grid. **Longer page** raises the height, to at most 1024, for all screens of the design. There is no portrait/landscape switch.
- A guide at 568 px marks where a small phone starts to scroll.
- The palette groups widgets as Controls, Live items and Layout.
- All 22 widget types are offered. Text Entry uses the phone's own keyboard.
- Panel-only parts are hidden: Enabled, touch calibration, round-glass and LVGL memory warnings, and physical-size warnings. The 48 px touch minimum and 8 px separation stay.
- The canvas uses the phone's system font, not Montserrat, and allows any character. Letter widths differ between phones, so text that does not fit ends in dots.
- Theme presets apply as they do now. The pack's portrait background covers the canvas. The theme colour fills any space around it.
- Panel templates are not offered on a phone canvas in this version **(my call)**: they are composed for small glass.
- A meter shows controls out of 32, live items out of 16, and page size.
- **Try it live** is replaced by **Phone preview**.
- Paste between a touch screen and a phone page copies the widgets, with new ids and no wires. Positions are held inside the canvas. A paste that breaks a limit is refused whole, with the reason.

## The page

- `webRemotePageHtml` stays the one entry point. Without a design its output is unchanged, byte for byte, for a remote with no Dial.
- With a design it returns a page of absolutely positioned elements, using native buttons, sliders and text fields where they exist.
- **Fit.** The canvas is scaled by the phone's width divided by 360, to at most 1.5. When the viewport is wider than it is high, the scale is at most 1. The canvas is centred and scrolls vertically when it is taller than the viewport. Safe areas around a camera notch are respected.
- **Screens.** A Button's **Go to screen** moves only the phone it was pressed on. A page opens on the first screen. The Button also still sends its press.
- **Dial.** A 270 degree ring with the value in the middle. It moves by vertical dragging, through the arithmetic of `dialValueFromDrag`, and by arrow keys. It is announced as a slider. Log scale works as it does for Slider.
- **Dial on the list page.** An ordinary row with the ring in it. In the node's own small remote it is a slider.
- **Images.** The pack's SVG files are embedded once each and reused. They are fetched before generation, as panel art is, and the page generator accepts only finished text. Each file is isolated, so ids inside two files cannot clash.
- **Charts.** The phone samples the latest value at the widget's own interval and keeps its own history. A gap in the connection is a gap in the line. Changing screen keeps the history. Reloading clears it.
- **Missing values.** An unwired or non-finite reading shows the same blank or fallback text as on a touch screen.
- **Connection.** A designed page has no fixed header. A small strip appears only while the board is unreachable.
- **Safety.** Authored text reaches the page only escaped. Live text is written as text, never as markup. The script stays static.

## Live values

- A designed remote gets one input per live widget that is not bound to a source. It also gets a **Display** input when the design has a widget bound to a source, so song details, clock, LED status and pattern names arrive as they do on a panel.
- **Limit: 16 live items across all screens, at most one a Spectrum.** A widget that only shows a reading always counts, wired or not. A Text or Marquee counts only while it is wired or bound, so plain headings are free **(my call)**. A wire that would make a 17th is refused with the reason, as is the designer edit. Controls have their own limit of 32. The design's limit of 64 widgets still applies.
- On a designed page `/s` returns the control values and the live values. Live text is held to 63 bytes, like other display text. Colours are numbers. A Spectrum is sent only when the page asks, which it does while one is on screen.
- `/set` keeps its checks and returns the same reply. The list page keeps today's messages.

| On screen | Wait between polls |
|---|---|
| A Spectrum | 100 ms |
| Any other live item, or a chart on any screen | 250 ms |
| Controls only | 1000 ms |

- Polls never overlap. The wait is the larger of the table's value and three times the last reply's time, so a busy board is asked less often.
- Polling stops while the page is hidden and resumes at once when it is shown. After a failure the wait is 1000 ms.
- While a value is dragged, one update is in flight at a time and the newest value follows. The final value is always sent. Presses and releases are never dropped or reordered.
- Gauges and meters ease between readings.

## Preview

- Controls are sampled once, before anything reads them. Live inputs are evaluated after the rest of the graph.
- Edges into a remote's live inputs and its Display input do not order the graph or count as a loop. A page can therefore show the status of an output it dims, in preview and in the sketch.
- A remote with a wired live input is a root for evaluation and code generation, so what feeds it is not pruned. It is evaluated on every frame. A remote without live inputs behaves as today.
- Control values already travel to the preview worker in its snapshot. Live values must also come back in every answer, because Phone preview runs on the main thread. A graph with a Web Remote stays eligible for the worker.
- Phone preview answers with the same message shape as the board, in the same frame sandbox.

## Firmware

- The server, routes, network, mDNS and one-request-per-pass rule do not change.
- Control outputs are declared before the graph runs. Live values are stored after the LED output has run, at most every 50 ms, and a request reads the stored copy.
- Only what a design uses is emitted: no text buffers without live text, no Spectrum code without one, no Dial code without a Dial.
- **Page limit: 64 KB on ESP32 and 32 KB on ESP8266, images included.** Over it is an error naming the size. The capacity check compiles the real sketch, so it already counts the page.
- The RAM estimate counts control state, text buffers and stored live values.

| Sketch | Controls | Live items |
|---|---|---|
| Normal | All | All |
| Pattern Slideshow, SD player | As today: numbers, switches and colours | Numbers, switches, colours and bound fields the show can answer. A Spectrum, or a wire its control graph cannot carry, is refused by name. |

- With several boards, live inputs follow the rules that board links already have. A type a link cannot carry is reported, not dropped silently.

## The node

- With a design: **Edit page**, **Phone preview**, **Edit**, then live items with sockets on the left, then controls grouped by screen with sockets on the right. Unplaced controls form their own group.
- Wired rows show. The rest, live sockets included, fold behind **Show N unwired**. A wired row is never hidden. The fold applies to any remote with more than 8 controls, designed or not **(my call)**. It is not saved.
- Bound live items need no socket and have no row.
- **Add control** stays until there are 32 controls. Dial is in its menu. Dropping a wire still makes a Slider.

## Validation

- Error: page over its size limit, more than 16 live items or one Spectrum, or a wire the sketch type cannot carry. The designer and the graph refuse the edit or wire that would pass a count limit, so that error means an imported file.
- Warning: a wired control that is not placed, a placed control that drives nothing, and a design with nothing placed. A Button that goes to another screen counts as used.
- A binding the source cannot answer warns, as on a panel.

## Is 32 controls a bad idea?

No hardware reason was found. State is 4 bytes a control, and the board already accepts two-digit control numbers. The costs are a long list page and 64 bytes of RAM for each Text Entry. It has not been tried on a board.

## Risk to measure

The board's server handles one request at a time inside the LED loop. Sending the page may hold the loop briefly, and each poll opens a new connection. The rates and size limits here are judgement, not measurement.

Stage 3 measures the longest loop pause and the frame rate on an ESP32 and an ESP8266: no phone, one phone, two phones, and a page load near the size limit. Rates or limits are lowered if polling costs more than 5% of the frame rate, and the figures go in `docs/design/networking.md`. Without that measurement, live items ship as experimental.

## Stages

Each stage is usable and ships on its own.

1. **Dial and 32 controls** on the list page, and the folding node.
2. **Designed page**: ownership, designer canvas, HTML generator, controls, themes, images, containers, screens, paste. Live widgets are not offered yet.
3. **Live items in normal sketches**, their inputs, polling, preview worker return path, and the measurements.
4. **Live items in Pattern Slideshow and SD player.**

## Proof

- Saved projects without a design produce the same page and sketch as before, apart from the changed control limit.
- One table of values is run through the preview, the page script and the firmware rules, for Dial and every live type.
- Creating, editing, undoing, duplicating, saving, loading and removing a design keeps control wires.
- The page is checked in a browser at 320 × 568, 360 × 640, 412 × 760 and 740 × 340.
- Sample sketches compile for ESP32 and ESP8266, for each sketch type a stage touches.

## Left to the builder

Module layout, message field names, how images are embedded, how the page is scaled, exact wording, and how stored values are laid out in RAM.

## Mockup

`tmp/web-remote-design/mockup.html` (not committed) shows the page, designer, node and list-page Dial that Steve saw. Its readings are simulated.
