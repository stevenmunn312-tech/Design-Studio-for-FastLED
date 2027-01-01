# Multi-board projects and board links

Status: implemented, experimental (compiled on ESP32, ESP32-S3 and ESP8266; board-link bench
runs 1 to 3 passed, see the [bench record](../reports/bench/network-and-performance-bench.md#board-links-over-esp-now) and
[compile checks](../reports/compile/boards-and-links.md#board-link-compile-checks)). The support claim is in the
[support matrix](../release/beta-support-matrix.md).

One project drives several controllers that stay in time with each other. A **board link**
carries the controls and readings a wire carries between boards over ESP-NOW, so one board can
drive the LEDs and music while another drives the screen, buttons and encoders.

## The model

A project has one or more **Board** nodes in its root graph. The first, `board-root`, is the
**primary** board and exists in every project. Extra boards come from the Hardware pane's board
menu ("Add another controller") and have ids `board-2`, `board-3`, and so on. All are hidden,
unselectable root nodes.

- Every hardware part and LED output belongs to one board through the optional `boardId` property
  on its root node. No `boardId` means the primary board.
- Pattern nodes, controls and other signal nodes belong to no board. They are shared design, and a
  board compiles whatever part of it reaches its own outputs and sinks.
- The app keeps its one-board code. What changes is its input: a **board partition** from
  `boardPartition(nodes, edges, boardId)` in `src/build/boardPartition.ts`. Inside a partition there
  is exactly one Board, so `find(Board)`, `controllerSettings`, `collectPinUses`,
  `buildHardwareManifest`, `generateCpp`, `generateShowSketch`, `findDeployBlockingErrors` and the
  rest work unchanged. Pin conflicts, capacity, power and RAM are per board by construction.
- `activeBoardId` (session-only, `uiStore`) names the board the Hardware pane, Build Diagram and
  Upload tab work on. It resets to the primary board on load.

### Partition rules

A board's partition holds:

1. its Board node and the nodes **anchored** to it (below);
2. every node upstream of those, walking against the wires, stopping at a node **foreign** to this
   board (anchored to another board, or taking a wire a link cannot carry from a foreign node);
3. a **link-in** in place of each wire from a foreign node into this board, when the wire's type can
   be carried; otherwise the wire is a cross-board error;
4. a **link-out** for each value another board receives from this board, plus the nodes upstream
   of it that this board must compute to send it;
5. signal nodes no board needs (an unfinished patch, or a sink such as Master Speed that every
   sketch applies), in every board where they are not foreign. They are diagnosed once by id;
6. the edges whose both ends are in the partition.

The cut sits as close to the source as a link can carry it. An encoder on Board 2 feeding a Map
Range that feeds Board 1's Player Controls sends the encoder's raw value; Board 1 computes the
Map Range.

**Anchors.** A node is anchored to a board when its value can only be computed there:

- a bench part or LED output, on its `boardId`;
- a **network endpoint**: Web Remote, DMX/Art-Net input, DDP input, and a networked Stream Output.
  Each is a radio or socket on one board, so it carries `boardId` and its inspector shows a "Runs
  on" picker when the project has more than one board;
- a **generator owner**: Music Player, Performance Generator and Pattern Slideshow. Each is the
  sketch generator of the board whose LED output it drives, so it anchors to every board whose LED
  output it reaches. Two boards showing one slideshow are both anchors (the synced-show case).

Every other signal node is unanchored and compiled on each board that needs it.

**Shared supplies.** A power supply is a physical thing that can feed LEDs on two boards, so a
partition follows the explicit reference: besides its own supplies (first, so they stay the
default) it holds any supply one of its loads names under **Powered by**, and any whose
**Switched by** channel is on one of its parts. A chosen supply is never swapped for another.
The other boards' LEDs and strips on it count against its rating: each board's share is in
proportion to full white, so the caps together stay inside the rating. A supply has no ports or
firmware, so no sketch changes. These figures are recorded beside the partition's copy of the
supply (`build/power/sharedSupply.ts`), never saved. A supply a board holds only because it
switches it is never that board's default for an output that names none. The mains bank is planned
and checked on the switch's board; the supply's own board does not report the switch missing. A
contactor whose coil is driven from another board is checked against that driver on its own
board.

A relay or Power Switch channel is one physical output, so one wired to two contactor coils, or to
a coil and a supply's mains feed, is a conflict wherever the users are. When the channel and its
users are not all on one board, one card names each user and its board, and every board involved
carries it on its sheet and in Checks. Supplies on several boards may share a channel as one bank.

**Cross-board errors.** `findCrossBoardIssues` (on the whole root graph) reports a wire no link can
carry, naming both nodes and both boards ("A wire crosses boards"), and puts it in both boards'
deploy gates (`findDeployBlockingErrorsForBoard`). A wire a link can carry draws as a **link
wire** (dashed, radio mark, tooltip "Board 2 to Board 1 over ESP-NOW"). Two boards showing one
pattern is not a cross-board wire.

### Upload targets

Each board has its own FQBN and port. The project stores
`uploadTargets: Record<boardId, { selectedFqbn, selectedPort }>`, with the primary's entry under
`PRIMARY_UPLOAD_TARGET_KEY`. `uploadStore.selectedFqbn` and `selectedPort` describe the active
board. Boards upload one at a time, because the helper runs one build and one serial port at a
time. The status line is kept per board.

### Save shape

- Extra Board nodes are kept on load (`ensureRootBoardNode`); the primary stays `board-root`.
- Parts and outputs: optional `boardId`; absent means primary. Network endpoints take it too.
- Board properties: `clockSync` (`'off' | 'leader' | 'follower'`, default `'off'`), `linkId`,
  `linkChannel`.
- Removing a board moves its network endpoints to the primary rather than deleting them.
- A saved one-board project is unchanged.

### Build Diagram and electrical plan

The Build Diagram shows one board at a time, chosen by the active-board selector. Each board's
supply, fuse and trunk are sized from that board's own outputs, and the plan's sheet says which
board each page belongs to. A shared supply's sentences and overload warnings, on the sheet and in
Checks, and the power cap count every board's LEDs and plain strips. Bonded grounds between boards are the user's wiring, noted on the
sheet and not modelled. No wire is drawn for a link: each sheet says which boards it links to, and
that ESP-NOW range drops through metal enclosures.

## Keeping boards in time

With `clockSync` on, every board brings up the sketch's one network connection (the bootstrap
Art-Net and NTP use, `src/codegen/peripherals/networkCpp.ts`). The primary board **leads**: twice
a second it broadcasts a UDP datagram on port 6464 (`FLSY`, version, its sketch clock in
milliseconds, and in a generative show the current and next pattern, the transition type, whether
a transition runs and when the phase started; version 2 adds the project's link id, the hash of
the show's pattern ids and a boot id the leader draws once). Each follower keeps `offset = leaderMs - millis()`
and reads `_syncNowMs() = millis() + offset`. The emitters that used `millis()` for animation time
(`float t`, the Master Speed accumulator, the show's `now`) read `_syncNowMs()` on every board; on
the leader and on an unsynced board the offset is zero, so the code is one path.

- A follower running the same show adopts the leader's pattern, transition and phase start when
  they differ and it is not mid-transition, and makes no picks of its own while locked. A
  sequence-driven follower adopts the pattern only and keeps its own transition timing.
- A follower ignores a datagram from another project (a different link id; a project with none
  sends and accepts 0), adopts show state only from the same collection, and starts its offset
  window again when the leader's boot id changes. Turning sync on with two or more boards gives the
  project its link id, and every board's sketch carries the primary Board's. Every synced board
  needs the version 2 firmware.
- Lock is lost five seconds after the last datagram. The follower then runs its own clock and
  picks until the leader is heard again.
- In a show the sync service runs after the clock snapshot and before the dwell and pick logic.
- A show stays in step only when every board carries the same collection in the same order.
  Local controls change only their own board. The SD/music player is not synced: its clock is the
  track position.
- `setBoardClockSync(enabled)` is the one store action that keeps `clockSync` consistent: the
  primary becomes leader and every other board a follower; a board added while sync is on starts as
  a follower.
- A Board with sync on counts as a network user. All network users on a board share its one
  identity: the Board's Network group in the board options (hostname, default `fastled-board` for
  the primary and `fastled-board-<n>` for others, DHCP or static address), with Wi-Fi name and
  password kept in the browser-local store under the Board node's id
  (`state/peripherals/boardNetwork.ts`). Firmware: `boardSyncCpp.ts`.

## Board links

### Why

One ESP32 that renders LEDs, decodes audio and draws an LVGL screen runs short of pins, heap and
CPU at once. Moving the user interface to a second board frees all three on the render board. The
same link serves an ESP8266 running a Web Remote that sets an ESP32's brightness and volume. The
render board pays about 75 KB of internal heap for the radio (130 KB free without the link, 55 KB
with it, on an ESP32-S3 Music Player), on or off Wi-Fi; a screen with LVGL still costs more.

### What the user does

Nothing new: no link node, no link configuration. The user puts parts on two boards in the
Hardware pane and wires them as usual. Studio sends the value or refuses the wire with a message
saying what to move. The preview evaluates the whole root graph, so a linked value reaches its
consumer in the same pass, as if the link were perfect.

### Synthetic link nodes

`boardPartition` emits two library-hidden, never-saved node types: `BoardLinkIn` (no inputs, one
output) and `BoardLinkOut` (one input, no outputs), each carrying its link slot and the data type
of the wire it replaces. Every one-board consumer then works unchanged. `BoardLinkOut` is a sink,
so the derived `HOT_NODE_TYPES` and `TERMINAL_NODE_TYPES` must include it or evaluation and
codegen prune it. `boardLinkSchema(nodes, edges)` returns the slot table both sides compile from.

### What a link carries

| Wire type | Carried as | On the wire |
| --- | --- | --- |
| `float` | the value | 4 bytes, IEEE 754 little-endian |
| `bool` held (Toggle, switch, PIR) | the level | 1 byte |
| `bool` momentary (Button, panel button, keypad key, remote Button) | a press counter and the level | 2 + 1 bytes |
| `color` | packed `0xRRGGBB` | 3 bytes |
| `string` | the text, at most 63 bytes | 1 + n bytes |
| `datetime` | Unix seconds | 4 bytes |
| `display` | one slot per field the receiving panel or phone page binds | per field |
| `playercontrols` from a Touch Screen | one slot per press and level its panel publishes | per field |

`frame`, `audio`, `field`, `image`, `palette`, `music`, `patternset`, `transitionset`,
`playerparticles`, `storage` and `dmx` cannot cross, nor a `playercontrols` bundle from anything
but a Touch Screen. A frame stream needs more bandwidth than ESP-NOW gives a control link, and the
others are structures the receiving sketch does not have. A Song Info node takes the player's
`display` wire, so one on the receiving board reads the player's fields over the link.

- **Display wire.** Decomposed at schema time into the fields the receiving panel uses (from
  `displaySourceFields.ts`), answered on the sending side by `PLAYER_SOURCE_EXPRESSIONS` or
  `SHOW_SOURCE_EXPRESSIONS` and on the receiving side by a source table beside the existing ones
  (`SKETCH_DISPLAY_SOURCE_KINDS` treats a linked player as answerable in a normal sketch). The LED
  `picture` is never sent; validation warns where a layout binds it. A display slot takes one frame
  index per field, and the slot bounds count frame indexes. Not carried: a linked LED-output status
  and a Pattern Browser's thumbnails.
- **Touch Screen controls.** Carried as the finished bundle its board builds: one counted press per
  one-shot field and, per level (Volume, Brightness), the level with a flag that a finger set it.
  `touchControlsFields` in `src/build/boardLinkControls.ts` reads the fields from the graph alone.
  The receiving board rebuilds the bundle with the service a Player Controls node uses.
- **Absolute values only.** Every slot is a value, never a step, so a lost frame heals at the next.
- **Presses are counters.** The receiver turns each increment into exactly one true pass. Presses
  made while the link is down are dropped, not replayed: on reconnect the receiver adopts the
  counter without firing.
- **Start values.** Before the first frame a link-in reads the sending node's start value, compiled
  into both sketches (Web Remote controls start at their real state; every other source at 0, false,
  black or empty text).
- **Link lost** one second after the last valid frame. Held values keep their last value, so a
  Board 2 reset does not change the LEDs. Momentary levels fall to false. A linked display signal
  becomes absent, so the panel draws its "WAITING FOR SIGNAL" screen (a screen design has none: its
  bound widgets read blank).

### The protocol

Studio numbers the slots and generates both sketches from the same table, so nothing is negotiated.

- **Addressing.** Frames go to the broadcast address, so no MAC address is typed into Studio.
  ESP-NOW does not acknowledge or retry broadcast frames; the heartbeat covers that.
- **Frame.** Version 2. Little-endian, written byte by byte: `FLLK`, version, sender board index, flags, link
  id (32 bits), schema hash (32), sender boot session (32, random at boot), frame counter (32),
  slots as an index byte and a value, then an 8-byte authentication tag. At most 250 bytes.
- **Flags.** Bit 0 is the beat; bit 1 (quiet) says the sender is about to leave its channel, and
  receivers then wait six seconds, not one, before calling it lost. A clock slot's word carries
  Synced in its top bit, so a linked Clock reports Synced and Stale as the sender's does.
- **When sent.** On change, at most every 20 ms with only changed slots, plus a heartbeat every
  200 ms with every number slot and one text slot in rotation.
- **Authentication.** HMAC-SHA256 over the frame with a 128-bit project link key, truncated to 8
  bytes. A receiver drops a frame with a wrong link id, schema hash or tag, or a counter not above
  the last in its session. A new session id with a valid tag is accepted (a sender reset).
  ESP-NOW's own encryption is not used because it works only on unicast peers.
- **Schema mismatch.** A board running pre-edit firmware sends a different hash; its frames are
  dropped, the telemetry says "link schema mismatch", and the Upload tab warns first.

**Radio channel.** ESP-NOW peers must share a channel.

- No linked board on Wi-Fi: every linked board uses the primary Board's `linkChannel` (default 1).
- A linked board on Wi-Fi uses the access point's channel, and every linked board that joins Wi-Fi
  must join the same network (validation enforces it). Wired Ethernet does not move the radio.
- A linked board that joins no Wi-Fi beside one that does follows that network's channel: it scans
  for the network by name at start and again after three seconds of silence, at most every ten
  (every minute for a send-only board). A rescan looks on the last channel first; only when the
  network is not there does it scan every channel, and a sender marks its frames quiet before it
  goes. With the network listed nowhere it returns to the link channel. A full scan takes about
  1.6 s; frames sent during it are lost.
- A linked board that joins Wi-Fi retries the join itself, from ten seconds to a minute, with the
  core's auto-reconnect off, and parks its radio on the link channel between attempts. While a join
  holds the radio it marks its frames quiet and does not count the silence against its senders.
- A linked board on Wi-Fi turns modem sleep off, or frames are missed between beacons.

**Key and link id.** The link id is made once per project, on the primary Board (`linkId`). The key
is made when the first link wire is drawn, never on load. It is not in the project file: it lives
in the browser-local credentials store beside the Wi-Fi passwords, keyed by link id. A project
opened on another machine has no key, and Graph Health offers a new one, which means reflashing
every linked board. Duplicate and Save As take a new link id and key
(`state/peripherals/boardLinkCopy.ts`); Save As adopts the id only once the copy is saved.

### Firmware

`src/codegen/peripherals/espNowLinkCpp.ts`, emitted only when the partition holds a link-in or
link-out, with only the parts it uses. The show and player plumbing is in `boardLinkTemplate.ts`.

- **ESP32** through `esp_now.h`, core 3.x and 2.0.17 (the receive callback signature differs, chosen
  by `ESP_ARDUINO_VERSION_MAJOR`). HMAC through mbedTLS.
- **ESP8266** through `espnow.h` (combo role), HMAC through BearSSL, chosen by
  `#if defined(ESP32)` so the sketch specialiser keeps one branch.
- **No work in the receive callback.** It copies a frame into a small ring under a lock; `loop()`
  verifies and applies frames before the graph is evaluated and sends after it.
- **No send callback.** Broadcast has no delivery report worth reading, and the signature changed
  across IDF versions.
- **Generators.** In a normal sketch a link-in is a value expression and a link-out a terminal. In
  show and player sketches a link-in is a typed source in `createControlGraph` and a link-out reads
  the control graph value or generator field expression.
- **Telemetry.** The serial line adds frames received, frames dropped by reason, and milliseconds
  since the last valid frame.
- **Escaping.** No user text reaches the C++ except labels in comments through `cppComment`; the
  key is a byte array written from validated bytes.
- The codec is checked byte for byte against a TypeScript mirror on the host (WSL g++).

### Validation

Per-board validation (`src/utils/multiBoardValidation.ts`) validates each partition with its own
FQBN. The Graph Health drawer merges findings by id and prefixes a board-specific one ("Board 2:
...") when there is more than one board. Link rules are in `src/utils/boardLinkValidation.ts`.

- A board with no output and no sink is a warning ("Board N drives nothing"); the one-board "LED
  output is missing" error is dropped for it while another board has an output.
- With sync on, each board needs a network path ("Board N cannot keep time with the others") and
  credentials unless wired ("Board N has no Wi-Fi credentials for clock sync"). A follower whose
  collection order differs from the leader's gets a warning ("Board N's show will not stay in
  step").
- A link needs ESP-NOW on both ends: an ESP32 with a radio (classic, S2, S3, C3, C6) or an ESP8266.
- A board's sketch runs one show or player. A Display wire to another board from a second one on the
  same board is refused on the sending board, by name.
- A wire a link cannot carry keeps the cross-board error with the type and the fix ("Audio cannot
  cross boards. Put the microphone on Board 1."). For a Web Remote's phone page it names the live
  items the wire is for.
- Linked boards on Wi-Fi must share one network.
- Slots are bounded: 64 per sending board and 8 text slots (`BOARD_LINK_MAX_SLOTS`,
  `BOARD_LINK_MAX_TEXT_SLOTS`).
- No link key on this machine is an error with a fix that makes one.
- A remote panel binding the LED picture is a warning. A linked screen reading time or a screen into
  a show or Music Player board is refused, since their control graph carries only numbers, switches,
  presses, colours and text.
- The per-board RAM estimate adds the Wi-Fi driver's cost on a linked board not already on the
  network.

### Upload

The Upload tab records a fingerprint of the schema hash, link id and key for each board's last
flash and warns when a board differs: "The link changed since Board 2 was uploaded. Upload Board 2
as well." Order does not matter; an out-of-date board drops frames until both match. A new key or
a copy asks for every other linked board to be uploaded again.

### Limits

- Range is ESP-NOW's: a few tens of metres indoors, less through metal. The bench held 15 m through
  four walls without loss. A press reaches the other board in about 250 ms end to end on the
  bench's Music Player.
- Only boards from one project link to each other.

## Out of scope

- A single sketch driving two boards' outputs, or outputs attached to no board.
- Frames or audio between boards.
- A wired link (UART or RS-485) as a second transport: no radio heap, suits a fixed install. The
  first follow-on.
- UDP as a transport, and clock sync over ESP-NOW so synced shows work without a router.
- A Link Status node (the waiting screen and telemetry report a lost link).
- Music player sync, and sync without a network.
- Pin memory per board instance: `userPinsByBoard` stays keyed by profile id, so two boards of the
  same profile share remembered pins.
- Parallel uploads.
- Boards from different projects, and links to devices Studio did not build.
