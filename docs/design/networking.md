# Networking: Wi-Fi identity, wired Ethernet, DMX / Art-Net input and Web Remote

Status: implemented. The Web Remote, Home Assistant and ESP-NOW Input are
[confirmed on hardware](../release/beta-support-matrix.md#network-and-export-features-confirmed-on-hardware);
live items on a designed page are still experimental on an ESP8266. Art-Net, sACN, the DMX512 receiver and wired
Ethernet are experimental: they compile, and the hardware rows are open (see the [support matrix](../release/beta-support-matrix.md)
and the [bench backlog, HW-13](../plans/bench-backlog.md#firmware-and-show-matrix)). The network
half of DMX is benched with the [network DMX bench](../development/testing/dmx-network-bench.md).
NTP time is in the [RTC clock note](rtc-clock-and-schedule.md). Boards talking to each other are in
[multi-board projects](multi-board.md).

## One board, one network identity

Every network user on a board (Art-Net, sACN, DDP, Web Remote, Home Assistant, NTP, Frame Stream,
internet radio, clock sync, board link, [wireless updates](wireless-updates.md)) shares one connection. `_netEnsureConnected()` and
`_netConnected()` are emitted once per sketch by `src/codegen/peripherals/networkCpp.ts`, which
hands the normal, show and player generators the same headers, bootstrap and setup line. The sketch
joins as the Board.
Each board of a multi-board project compiles its own partition, so each joins as itself.

The identity lives in the Board's Network group (`src/state/peripherals/boardNetwork.ts`):

- `wifiHostname` (empty means `fastled-board`, `fastled-board-2`, and so on from the board id),
  `useDhcp`, and `staticIp` / `staticGateway` / `staticSubnet` / `staticDns` (used only when
  `useDhcp` is off).
- The Wi-Fi name and password are **not** in the project. They sit in a browser-local store
  (`src/state/peripherals/networkCredentials.ts`) keyed by the Board node's id, so sharing a graph
  never shares a password. Generated firmware still embeds the plaintext credential, because a
  sketch has no other way to join; the export and upload trust warning covers that.
- Network nodes keep only their protocol settings and name the network they join, with a button to
  the Board's settings.

With DHCP off, a filled-in address, gateway, subnet or DNS that is not an address blocks the build.
An empty address, gateway or subnet is a warning saying the sketch ignores the static settings and
uses DHCP. A Wi-Fi name over 32 bytes, or a password that is not empty, 8 to 63 characters or a
64-digit hex key, is a warning (`src/utils/wifiCredentialValidation.ts`); nothing checks them on a
wired board. The password and address for wireless updates sit in the same store.

`fqbnHasWifi` (`src/state/peripherals/networkCapability.ts`) answers whether a board can use the
network: the ESP cores except the H2 and P4, and the Arduino UNO R4 WiFi. A wired link lifts the
gate. Missing SSID is a warning.

## Wired Ethernet

Status: compiles on classic ESP32, S2, S3 and C3, alone or sharing its bus with a panel
([compile record](../reports/compile/boards-and-links.md#wired-ethernet-firmware-compile-checks)). No bench row.

A W5500 module carries the sketch's network over a cable for Art-Net and NTP.

**The part.** The WIZnet WIZ850io (`wiz850io-ethernet-module`): a W5500 with the RJ45 MagJack on a
23 x 25 mm board, two 1x6 headers 20.32 mm apart, 3.3 V only (about 141 mA at 100 Mb/s). It was
chosen over the common blue W5500 board because WIZnet publishes a dimension drawing. Only the
jack is on the top side. The render is turned 90 degrees clockwise from WIZnet's drawing, with
J1 (GND, GND, MOSI, SCLK, SCNn, INTn) along the top and J2 (GND, 3V3D, 3V3D, NC, RSTn, MISO)
along the bottom.

**In the graph.** `EthernetModule` is a hardware-only part with no ports, found by scanning the
root graph (`src/state/peripherals/ethernetModule.ts` owns the part list, pin keys and supported
chips). It carries no signal; it only replaces the radio. With it on the bench, the Board's Network
settings stop asking for Wi-Fi credentials and validation stops warning about a missing SSID.
Addressing still applies to the cable.

**Firmware.** Arduino-ESP32 3.x routes `WiFiUDP` sockets and SNTP over whichever interface is up,
so only the bootstrap differs. `ethernetCpp.ts` emits `ETH.begin(ETH_PHY_W5500, ...)` on an
`SPIClass`, sets the hostname and, with DHCP off, `ETH.config`. `_netConnected()` is
`ETH.connected() && ETH.hasIP()`. Only the normal sketch has a network, so only `cppGenerator.ts`
emits it. Two rules are load-bearing:

- **The module gets its own SPI host where the chip has one.** A colour panel drives the default
  `SPI` object, and `SPI.begin` takes pins only the first time. Where `HSPI` exists (classic ESP32,
  S2, S3) the module gets `SPIClass(HSPI)` and its pins are its own. The C3 and C6 have one
  general-purpose host, so the module shares `SPI` and validation requires its SCLK and MOSI to
  match any SPI panel's. `collectPinUses` follows the same rule: on a one-host chip the panel may
  share the bus lines but needs its own chip select; on a chip with a second host every module pin
  is exclusive. Both read `ethernetSpiHostForFqbn`, which treats an unchosen board as one with a
  second host. ESP8266 and non-Espressif targets are refused, including the UNO R4 WiFi (whose
  Wi-Fi carries Art-Net and NTP; the W5500 driver here is the ESP32 core's).
- **The interface starts in `setup()`, before the Art-Net socket opens.** `ETH.begin` creates the
  interface the socket binds to. It does not wait for a cable or an address.

**Ethernet built into the board.** The WT32-ETH01's LAN8720A on the ESP32's own EMAC is a fact of
the board profile (`onboardEthernet`), not a bench part. `wiredNetworkIn` answers which cable the
network uses: the board's own port first, otherwise an Ethernet module. `onboardEthernetBootstrapCpp`
emits `ETH.begin(ETH_PHY_LAN8720, 1, 23, 18, 16, ETH_CLOCK_GPIO0_IN)`. The ten RMII and PHY pins
are reserved, and GPIO0 (the PHY's 50 MHz clock) is on the header for flashing only. A W5500 module
on a WT32 is never started, so validation warns that it is idle.

**Validation** (`ethernetValidationIssues` in `validateGraph.ts`, projected into the deploy gate
and Graph Health):

- an unsupported board when something uses the network (error);
- a module on a board with Ethernet built in (warning);
- on a one-host chip, an SPI panel on different SCLK/MOSI pins (error);
- more than one module (error);
- a module nothing uses (warning).

**Build Diagram.** Drawn from measured pads, powered from 3V3 (`3V3D`). A pad in the top row sits
over one in the bottom row, so `peripheralApproach` makes such a wire climb half a pitch to the
side and jog across under the part's picture. The ground stub hangs from the lowest GND pad
(`peripheralGroundPadIndex`).

**Not done:** a bench row (link up, DHCP and static addressing, Art-Net over the cable, NTP, cable
pull and replug); other W5500 boards; LAN8720/RMII boards other than the WT32-ETH01; networking in
the show and SD-player generators.

## DMX / Art-Net input

A lighting desk or Art-Net controller drives a Studio graph: a console pushes a universe, the graph
reads channels out of it, and the same wiring works in the browser preview and in firmware.

### One `dmx` port type carrying a whole universe

`DmxSnapshot` (`src/state/peripherals/dmx.ts`) holds `universe`, a 512-entry `channels` array of
0-255 bytes, and `valid`, `live`, `packetRate`, `lastPacketAt` and `source`. The `dmx` data type
carries it down one wire; decoding is a separate node's job. Fanning the source out into scalar
outputs was rejected: sixteen ports are arbitrary, 512 unusable, and either bakes a channel layout
into the node library. The diagnostic fields feed the node body's status readout and are not graph
outputs. `live` is the exception: `DMXInput` publishes it as a bool so a patch can fall back to its
own show when the desk goes quiet. The sketch keeps only what that output reads (`_dmxLive_<id>`
and the last packet's time).

### Source node and decoder node

- **`DMXInput`** (input) has no inputs, a `dmx` output and a `live` bool. It owns `inputMode`
  (`Art-Net`, `sACN` or `DMX512`) and `udpPort`, the one UDP port the helper and the sketch listen
  on.
- **`DMXChannel`** (signal) has one `dmx` input and four outputs: `value` (0-1), `byte` (0-255),
  `active` (`byte >= activeThreshold`) and `changed` (this frame's byte differs from the last).

Channel numbers are 1-based in the UI and 0-based in the buffer (`clampDmxChannel` holds the UI to
1-512; both runtimes subtract one at the read site). `changed` never fires on the first frame a
node sees (the evaluator keeps `{ last, seen }`, firmware `static bool _dmxSeen_<id>`).

### Preview through the helper, firmware on the wire

| | Preview (browser) | Firmware `Art-Net` | Firmware `DMX512` |
|---|---|---|---|
| Transport | helper UDP listener, polled | `WiFiUDP` on the sketch's network | the sketch's own UART receiver on an RS-485 transceiver |
| Where | `backend/streaming.py` + `dmxStore.ts` | generated `loop()` | generated `loop()` |
| Filter | universe must match the node's | opcode `0x5000` + universe match; `0x2000` (ArtPoll) is answered | null start code only |
| Stale after | the helper's own liveness check | 2000 ms without a packet | 1000 ms without a packet |
| Boards | any | ESP32, ESP8266, UNO R4 WiFi | ESP32 only |

The helper (`/api/artnet/start|stop|status|snapshot`) owns a long-lived UDP socket and a
per-universe snapshot cache, like the live-stream serial port: the browser cannot hold the socket,
and reopening one per poll would drop packets. `dmxStore.ts` polls every 350 ms and normalises the
result through `normalizeDmxChannels`.

Firmware answers an ArtPoll with an Art-Net 4 ArtPollReply (`artPollReplyCpp.ts`) to the poller on
port 6454. Each Art-Net input is one output port: its Port-Address is the node's universe, its
BindIndex its place among the board's Art-Net inputs from 1, and its short name the Board's
hostname. A targeted poll outside the universe gets no answer. Only an input on port 6454 hears a
poll. The helper does not answer polls (the console would find the computer, not the board).

**Preview is Art-Net only, in every mode.** A node set to `DMX512` still shows the helper's Art-Net
feed if one is running, and says so. A helper-side USB-DMX dongle is a hardware-support project, not
part of this.

### Parity rules

Preview and firmware must agree on:

- channel indexing, the `byte / 255` normalisation, the `active` threshold and `changed`'s
  first-frame suppression;
- universe filtering: a packet for another universe is ignored, and a `DMXInput` whose universe
  does not match the live snapshot reads **blank** (all zeros, `valid: false`). Both sides listen on
  `dmxListenUniverse`: sACN numbers universes from 1, so the Art-Net default 0 reads as 1 in sACN
  mode (left at 0, the sketch joined universe 1's multicast group and kept only universe 0's
  packets);
- Art-Net parsing (`Art-Net\0` magic, opcode `0x5000`, big-endian slot count at bytes 16-17, clamp
  to 512), implemented twice (Python and C++) against the same offsets.

Deliberate differences: the DMX512 start code (dropped by the receiver; Art-Net's payload starts at
byte 18), liveness timeouts that follow each transport's refresh rate, and no `DMX512` path in
preview.

### The transceiver

DMX512 needs a part between the XLR cable and the UART: `DmxTransceiver`
(`src/state/peripherals/dmxTransceiver.ts`), the common "C25B" MAX485 board
(`max485-rs485-module`). It is a bench part added from the Hardware tab's DMX & MIDI shelf, hidden on
the canvas with no ports. It carries three GPIOs (`dmxTxPin`, `dmxRxPin`, `dmxEnablePin`) taken from
the board's free pins and moved with it on a board change. `DMXInput` set to DMX512 reads the
transceiver on its board; Art-Net and sACN need no part. Adding the transceiver brings a DMX node set
to DMX512 when the graph has none.

Its UART is not a setting. `src/build/pins/uartAssignment.ts` allocates one per serial reader: the
presence sensor's fixed UART1 and the DFPlayer's fixed port first, then the transceiver takes the
lowest UART still free (UART1, or UART2 beside a radar on a classic ESP32 or S3), then a DIN MIDI
interface. The firmware, the Build Diagram's `uart` fact and the validator read that one answer.
The port is declared under `CONFIG_IDF_TARGET_ESP32 || CONFIG_IDF_TARGET_ESP32S3` with the
one-UART chips' port in the `#else`.

The Build Diagram draws TX to DI, RX to RO, the enable GPIO to DE, and a short jumper from RE to DE
(`transceiverEnableBridgePads`; RE is active low, DE active high). The sheet captions the XLR pins
(1 to GND, 2 to B, 3 to A) rather than drawing them.

**5 V and the receive divider.** The module runs on 5 V (the MAX485's rated 4.75-5.25 V), so RO
swings above an ESP32's 3.6 V pin limit. A divider of 1 kOhm from RO to the RX junction and 2 kOhm
from the junction to ground gives 3.33 V (3.5 V at 5.25 V). `receiveDivider` places it left of the
module and `peripheralSignalEndPoint` ends the RX wire on the junction. Running the chip at 3.3 V
was the alternative (no divider, but below the datasheet supply); 5 V was chosen 2026-09-24. Two
costs remain for the electrical review: the module's own 10 kOhm pull-ups hold DI, RE and DE toward
5 V (about 0.17 mA into each driven ESP32 pin) and hold the driver on until the firmware takes the
enable pin. The part stays experimental until a bench row confirms it.

### The DMX512 receiver

The sketch reads the line itself (`src/codegen/peripherals/dmxReceiverCpp.ts`), with no library.
`esp_dmx`, used before, does not build on ESP-IDF 5.5 (it reads `uart_periph_signal[n].module`) and
has had no release since June 2024.

A packet starts at a break, and a desk may send the next break straight after the last slot.
ESP-IDF's UART driver queues the break event ahead of the bytes still in the FIFO, so it cannot say
where a packet ends. The sketch lets the public driver configure the port and reads the FIFO in its
own interrupt through the `uart_ll` accessors the Arduino core uses:

- a break ends the packet being received (the UART stores the break as one null byte, dropped) and
  starts the next;
- an idle line publishes a packet that is already whole;
- a packet is published only with a null start code and only when it is as long as the one before
  (one packet lost at start-up; rejects one cut short by a late interrupt).

The driver-enable pin is held low and TX is not driven. `dmxReceiverNative.test.ts` runs the emitted
interrupt code against a UART model on the host. The `dmx` compile fixture builds it on classic
ESP32, S3, C3 and C6 on both engines (8 of 8, 2026-11-11). No board has received a real line with it.

### Validation

`validateGraph.ts` blocks upload for: DMX512 on a non-ESP32 target; Art-Net or NTP on a board with
no radio and no wired link; and transceiver pins colliding with any other GPIO role (they join the
shared pin-conflict namespace). A wired DMX512 node with no transceiver is an error whose repair,
**Add a DMX transceiver**, puts one on free pins (also a node button). A second transceiver is an
error, one nothing reads is a warning, and a board with no UART left (a C3 whose only spare UART the
radar holds) is an error naming the holders. Each has a repair line in Graph Health.

### Out of scope

- **RDM.** Not planned: nobody here owns DMX hardware to test it against. sACN receive and DMX
  output (the DMX Fixture node over the line, Art-Net or sACN) have landed.
- **Multiple simultaneous universes.** Firmware gives each `DMXInput` its own buffer and socket, but
  preview holds exactly one live universe (`dmxStore` is a singleton; the last-mounted node wins and
  other nodes preview blank). Two Art-Net nodes on one UDP port collide in firmware.
- **A helper-side DMX dongle** for previewing DMX512 without a board.

## Web Remote

A **Web Remote** node is an input whose outputs are controls on a web page the board serves over its
network. Open `http://<hostname>.local` (or the board's IP) on a phone on the same network and each
control is a large touch row, or, once a [page is designed](#designed-page), sits where it was placed.
The rest of the graph cannot tell a phone from a pot or touch screen.

| Control | Output | Behaviour |
| --- | --- | --- |
| Button | bool | True while held |
| Toggle | bool | A latch |
| Slider | float | Ranged by Minimum, Maximum, Step (a Scale of log draws the input as the travel; the page carries `RANGE_SCALE_LOG_JS` only then) |
| Dial | float | The same range and Scale, drawn as a ring dragged up and down (`webRemoteDialJs.ts`); only a page with a Dial carries its style and script. The node's own copy is a slider |
| Step Control | float | The same range, moved by minus and plus keys |
| Choice Strip | float | The chosen option's index, first as 0 |
| Colour Picker | colour | A hue at a set saturation and brightness |
| Text Entry | string | One line of text, output only once confirmed |

Controls are the custom-screen control widgets used for their meaning. Everything a control needs is
read from `displayRegistry.ts` (`displayControlRange`, `displayControlStartValue`,
`displayChoiceOptions`, `displayPickerTone`, `displayControlOutput`, `displayTextEntryStart`,
`displayTextEntryClamp`), so a phone control and a screen control start at the same value, move in
the same range and report the same thing.

### The control list

The node stores `controls: { id, type, label, properties }[]`, normalised by
`normalizeWebRemoteControls` (`src/state/peripherals/webRemote.ts`): at most 32, each a known type,
a unique id of lower-case letters, digits and hyphens, a label of at most 40 characters without
control characters, and only the properties its widget type declares, bounded by
`normalizeDisplayWidgetProperties`. Ports are `remote:<id>`, derived from the id and never the label,
so renaming keeps wires. The trailing **Add control...** socket is the Touch node's `add-control`
handle with its `newcontrol` type, which nothing can connect to, so it only serves the wire-first
gesture.

**Adding a control type.** `WEB_REMOTE_CONTROL_TYPES` is the one list and `webRemoteControlKind` maps
a type to its behaviour, so the compiler points at every switch that must learn a new kind (the
page's `controlHtml`, the body's `MiniControl`, the firmware's storage). A type that shares a kind,
as Dial shares `range`, gets no such prompt: check its page markup (`controlHtml` in
`webRemotePage.ts`) and the Scale field condition (`WebRemoteBody.tsx`) by hand.
`webRemoteControlDataType` reads the output type off the widget's `out` role.

**Text Entry.** The output is the confirmed text, never each keystroke. The page draws a form whose
Send key posts the field, and the node's own field confirms on Enter. `displayTextEntryClamp` holds
text to at most Maximum length characters, one line (line breaks become one space), cut on a whole
UTF-8 character to 63 bytes (`DISPLAY_TEXT_ENTRY_MAX_BYTES`). Firmware keeps each text control in its
own `char[64]` and applies the same rule in `_wrSetText`; a request over 256 bytes is refused before
it is read. State goes out as JSON strings escaped by `_wrJsonText`, and the page writes it into the
field's value, never markup.

### Designed page

**Design page** on the node opens the screen designer on a 360 x 640 canvas and creates a page
design holding the remote's controls, none of them placed. The design then owns the controls (see
[custom screens](../development/patterns/custom-screens.md#web-remote-phone-pages)). **Remove page
design**, in Edit mode, brings the list page back and keeps the controls and their wires. A remote
inside a group has no page design, and each project keeps at most 8 screen designs.

A page has one or more screens, a theme, an optional pack background, and Text, Marquee, Image/Icon
and Container widgets beside the controls. Live items (readouts, meters, a gauge, charts, a Spectrum,
and a wired or bound Text or Marquee) show the readings described under the messages below. A Button's
**Go to screen** moves only the phone it was pressed on. **Longer page** raises every screen to at most 1024 px; a guide at 568 px marks where a
small phone starts to scroll. The canvas is scaled to the phone's width, to at most 1.5, and to at
most 1 when the viewport is wider than it is high.

The page is one HTML file with the pack's SVG art inside it as data URIs, and it may be at most
64 KB (65536 bytes) on an ESP32 and 32 KB (32768 bytes) on an ESP8266.

After uploading a changed page, refresh any phone that still has the old list page open: its
controls may otherwise drive a different control.

### Messages

| Request | List page | Designed page |
| --- | --- | --- |
| `GET /s` | `[v0, v1, ...]` | `{"r":"<revision>","c":[v0, v1, ...]}` |
| `POST /set`, form fields `i` (control number) and `v` | answers as `/s` | answers as `/s` |

The values are in control list order: a number for each control, or a string for a Text Entry.
`r` is eight hex digits identifying the page.

A page with live items also gets `"l":[...]`, one reading for each item in the node's `phoneLive`
order, placed or not, and null for no reading (`encodePhoneLiveValue`). `GET /s?f=1` asks for the
Spectrum's bars too, answered as `"f":[...]`, 0 to 255 each, or `"f":null` with no audio; no other
answer has `f`. Phone preview answers this, and so do a normal sketch, a show and a player. A show or
player has no Spectrum to send, so it never answers with `f`.

The page waits between an answer and the next poll: 100 ms with a Spectrum on screen, 250 ms with any
other live item on screen or a Chart on any, else 1000 ms, and always at least three times as long as
the last answer took. After a failure it waits 1000 ms. A Chart's history is kept on the phone, one
reading for each of its intervals, with a gap for the time the board or the phone was away.

Phone preview exchanges the same values with Studio through `postMessage`.

A wired control's start value can differ between preview and board until the first reply. The page is
drawn from the design, while a build starts a control wired to a property at that property's value.

### Wiring a control into existence

Dragging Add control... onto a property row uses the touch derivation: `touchControlPlan` picks a
Slider for a number, a Toggle for a switch, a momentary Button for an action and a Colour
Picker for a colour, or refuses with the same sentences. Player Controls' Volume and Brightness have
no property behind them, so their Slider starts at full; Pattern Selection follows an encoder and is
refused. `connectWireFirstControl` in
`graphStore.ts` hands a Touch node to `connectTouchControl` and a Web Remote to
`connectWebRemoteControl`, which adds the control, exposes the socket and draws the edge in one
`set`, then starts the control at the property's current value (a Toggle keeps it as a boolean
`initial`; `normalizeLoadedGraph` fills in a start an older save lacks). A property driven by a remote
control stays editable: `isControlDriverPort` and `writeControlDriverValue` (`wireFirstControls.ts`)
write the typed value back to the control, clamped and snapped.

### Preview

With more than 8 controls the node folds the rows nothing is wired to behind **Show N unwired**.
The body, the canvas node and its accessible port count share one rule, `drawnWebRemoteRows`
(`src/state/peripherals/webRemoteRows.ts`): a wired row and **Add control...** are always drawn, and
Edit mode shows every row. The choice is session state in `uiStore`, outside the save and undo, and
adding a control from the Add menu shows the unwired rows.

The node body is an operable mini remote. Values live in `webRemoteRuntime.ts`, a transient store
that mutates in place and notifies a per-node revision. A Button pressed and released between two
evaluator passes stays true for exactly one sample.

**Phone preview**, on the node and in the designer, shows the list page or the designed page at
320 x 568, 360 x 640, 412 x 760 or turned 740 x 340. It loads the page into a sandboxed `srcdoc`
frame from the same `webRemotePageHtml` the firmware embeds. The page recognises the frame by its
`about:srcdoc` address and posts each change to Studio with `postMessage` instead of fetching; Studio answers with the whole state, as `/s`
and `/set` do on the device. The frame has `allow-scripts` only and Studio accepts messages only
from it.

### Firmware

`webRemoteFirmware` (`src/codegen/peripherals/webRemoteCpp.ts`):

- **Server.** `WebServer` on ESP32 and `ESP8266WebServer` on ESP8266, chosen by
  `#if defined(ESP32)`. No AsyncWebServer.
- **Routes.** `/` sends the page from PROGMEM, `/s` the state as a JSON array with one number per
  control, a POST to `/set` one control's value. The page polls `/s` every second so two phones
  converge.
- **A page design.** With one, `/` sends the designed page, its images inside it, and both replies
  become `{"r":"<page revision>","c":[...]}`. The page reloads itself when `r` is not its own, so a
  page left open across an upload cannot drive the wrong control. It is sent `no-store`, or the
  reload could fetch the old page again. The board streams it from flash; nothing copies it to RAM.
- **Live values.** Only for a page with live items. The remote's block
  runs before the graph, so `webRemoteLivePublicationCpp` stores what the page shows after the graph
  and the LED output, at most every 50 ms, and the reply reads the store: one `float` for a number,
  switch or colour (`NAN` is no reading), 64 bytes for a text (a first byte of 0xFF is no reading),
  one byte for each Spectrum bar. An item nothing feeds has no storage and is sent as null. The
  store and `handleClient()` both run in `loop()`, so nothing guards it. A reading from another
  board is blank while that board is not heard. `displayInputReadings` finds the readings for a
  panel and a page alike. A wired live input makes the remote a root of the sketch
  (`phoneLiveRemotes`), so what feeds only the page is still generated. A show stores at the end of
  every pass. A player stores wherever it draws its displays, so the page keeps answering while it is
  paused, between songs and with no card; only a file transfer over USB stops both the page and the store.
- **Reply buffer.** With live values the reply is one `String` reserved for the longest the page can
  give, and numbers print without `%f` or a temporary `String`. The longest is 6 characters for a
  text byte, so text costs most: 381 characters for each Text, Marquee or Text Entry, 41 for each number.
  `webRemoteLiveReplyChars` works it out for the sketch and for the check below.
- **Checks before a build** (`webRemoteValidationIssues`). Errors: more than 16 live items or one
  Spectrum, counted from the page and from the saved `phoneLive` list. A wire that a show or player
  cannot carry to a live item is an error from its own control routing. Warnings: a bound item its source cannot
  answer, a designed page the sketch leaves out (no wire, or wires that reach nothing it builds;
  silent while another error stops a show or player build), and on an ESP8266 a reply that could pass 8 KB. A page of live items alone
  still needs an LED output. A wire no board link carries gets the cross-board error alone.
- **Measuring the cost.** `scripts/bench/web-remote-load.py` polls a board as one or two phones
  with the page open do and reports the reply times; frame rate and longest pause come from the
  sketch's [telemetry](../development/testing/display-budget-bench.md). It is measured on an
  ESP32-S3 and a classic ESP32
  ([record](../reports/bench/network-and-performance-bench.md#live-items-on-a-web-remote-page)); the
  ESP8266 is open in [bench row D-02](../plans/bench-backlog.md).
- **Network.** A `usesNetwork` user: one connection, joined as the Board. The server and mDNS
  (`<hostname>.local`, sanitised by `webRemoteMdnsName`) start the first time `_netConnected()` is
  true; a wired link on an ESP32 serves the page too.
- **Never blocking.** `handleClient()` once per pass serves at most one waiting request.
- **Bounded input.** The index is one or two ASCII digits naming a control; the value is at most 16
  characters and finite. Each control clamps and snaps it in a generated `switch` (`_wrQuantize`),
  the same arithmetic as `webRemoteQuantize` in the preview and `q()` on the page.
- **Buttons.** The page repeats a held press every 400 ms; a press not repeated for 1.5 s reads as
  released, so a phone locked mid-press cannot latch a Button on.
- **No dead code.** The quantiser exists only with a ranged control, the hold timer only per Button,
  the hue helper only with a Colour Picker.
- **Escaping.** Authored text reaches the page only HTML-escaped (`escapeHtml`), and the page reaches
  C++ only through `cppStringLiteral`; labels in comments go through `cppComment`. The page's script
  is static and reads numbers from `data-` attributes.
- The Colour Picker's colour is a packed `0xRRGGBB` from `_wrHueRgb`, so no generated function
  returns `CRGB` (the `.ino` prototype hoist would put it above the FastLED include).

| Generator | Support |
| --- | --- |
| Normal sketch | Every control, every output type |
| Pattern show | Through the bounded control graph: floats and booleans to any destination the show accepts, a colour to a destination that takes a self-contained colour |
| SD player | The same, through the player's control graph |

Live items by generator:

| Generator | Support |
| --- | --- |
| Normal sketch | Every wired item; bound items from an LED output, a clock or a power monitor. Nothing in it has a song or a pattern list |
| Pattern show | The pattern's name, place and count; an LED output it drives, a clock or a power monitor; and wired items the control graph carries |
| SD player | The song, and the pattern's name, place and count; the LED output it drives, a clock or a power monitor; and wired items the control graph carries |

A page has one Display input, so its bound items all read one of those sources.

A show or player cannot send a Spectrum, or a wire its control graph cannot carry; both stop the build
by name. It cannot show another board's song or clock either: a show or player board that receives a
display or time wire over a board link is refused before upload.

`createControlGraph` builds a Web Remote as a typed source with `webRemoteControlEmission`, which
carries the shared network with it. The remote has outputs only: a Set input would need a second
channel back to every phone, and the poll already shows the board's state.

### Validation and security

- A board without Wi-Fi is an error naming the board, unless a wired link is on the bench.
- Two Web Remotes are an error (one server on port 80).
- A remote with no controls is a warning.
- A designed page over 64 KB on an ESP32 or 32 KB on an ESP8266, images included, is an error. The
  size is judged only once all of the page's art is loaded; Upload waits for that art.
- With a page design, a wired control that is not placed, a placed control that drives nothing (a
  Button with **Go to screen** does something) and a page with nothing placed are warnings.
- The page has no password: anyone on the network can open it and move the controls, as anyone can
  send Art-Net. It reads and writes only the controls' values.
- **Find address** on the node asks the helper (`GET /api/board/address`) for the number behind the
  `.local` name, because a phone hosting the hotspot often cannot resolve it. It shares `resolve` with
  wireless updates, answers only local addresses and is never saved. A fixed address shows at once.

## ESP-NOW Input

Status: implemented and
[confirmed on hardware](../release/beta-support-matrix.md#network-and-export-features-confirmed-on-hardware).
Asked for in
[issue 210](https://github.com/stevenmunn312-tech/Design-Studio-for-FastLED/issues/210).

`EspNowInput` reads one number that a sketch the user wrote broadcasts. It needs the radio but no
network, so `usesNetwork` leaves it out and `wifiRadioUsedIn` includes it. The settings, the packet
and the code the **Copy sender code** button hands out are in
`src/state/peripherals/espNowInput.ts`; the firmware is
`src/codegen/peripherals/espNowInputCpp.ts`, used by the normal sketch and, through the control
graph, by the show and player.

- **Packet**, nine bytes: `FLS1`, a value number (1 to 255), a little-endian float. Released
  sketches send it, so a new shape needs a new tag.
- **No sender check.** The packet is meant to be simple to send, so any board in range can. Board
  links are the signed path between two Design Studio boards.
- **Channel.** Every node on a board shares one radio, so they must agree on a channel. When the
  sketch joins Wi-Fi the router's channel applies instead.
- **Board links.** Only one ESP-NOW receive callback can be registered, and a link owns the
  channel, so a board holding both is refused.
- **Lost signal.** Connected drops after the timeout; Value holds the last number or reads the
  fallback. Before the first packet it always reads the fallback.
- A collected pattern cannot hold one: a show draws patterns without their setup.

## Home Assistant

Status: implemented and
[confirmed on hardware](../release/beta-support-matrix.md#network-and-export-features-confirmed-on-hardware).

`HomeAssistantInput` makes the board a light in Home Assistant over MQTT: power, brightness and an
effect list, which is either names the user types or the patterns of a show. Home Assistant adds it
by itself through MQTT discovery. The settings and the output rule shared with the preview are in
`src/state/peripherals/homeAssistant.ts`, the broker in `src/state/peripherals/mqttBroker.ts`, the
firmware in `src/codegen/peripherals/homeAssistantCpp.ts` (the normal sketch, and the show and
player through the control graph) and the checks in `src/utils/homeAssistantValidation.ts`.

- **Client.** ESP-IDF's `mqtt_client.h`, which every ESP32 core ships, so the sketch installs no
  library and only an ESP32 can hold the node. MQTT 3.1.1 over plain TCP. `loop()` starts the client
  once the network is up and then only reads and writes a few bytes; announcing, subscribing and
  answering commands run on the client's own task. The client reconnects by itself.
- **Identity.** The chip's MAC address, read at boot: every topic sits under `fls/<mac>` and the
  unique id is `fls_<mac>`, so two boards flashed from one project are two devices. One node a board.
- **Topics**, all retained at QoS 0, in Home Assistant's default light schema (plain payloads):

  | Topic under `fls/<mac>` | Payload |
  | --- | --- |
  | `status` | `online`, and `offline` as the last will |
  | `power`, `power/set` | `ON` or `OFF` |
  | `brightness`, `brightness/set` | `0` to `255` |
  | `effect`, `effect/set` | one of the effect names: the node's own, or the show's patterns |

  The discovery document goes to `homeassistant/light/fls_<mac>/config` on every connection,
  followed by the current state. The discovery prefix is fixed. The document is retained, so
  Home Assistant finds the light again after its own restart without the board listening for the
  birth message; the cost is that a light no longer in use stays listed, unavailable, until it is
  deleted there. It names the application in `origin`, as Home Assistant's discovery asks.
- **Only what is wired is offered.** Brightness when something reads Brightness; the effect list
  when something reads Effect and the node names at least one effect, or when Controls drive the
  sketch's show. The rest is not in the sketch.
- **Outputs.** `homeAssistantOutputs` is the rule for preview and firmware: Brightness steps in
  255ths and reads 0 while the light is off, so one wire into an LED output's Brightness makes a
  light that turns off; Effect is a position in the node's list, from 0. The preview has no broker,
  so controls on the node stand in for Home Assistant. Nothing survives a restart: the board comes
  back at Start On and Start Brightness and reports them.
- **The broker is this machine's.** Address, port, user name and password sit in the credentials
  store under the Board's id, beside the Wi-Fi, and are edited in the Board's Network settings. A
  project or share link can therefore neither carry the password nor choose the server it is sent
  to. With no address the sketch carries no client and does not start the network for the node
  (`networkStartedIn`), and Checks warns; an address or login that cannot be used stops the build.
- **Commands are matched, never copied.** A message is compared with fixed topics and payloads; a
  level from 0 to 255 and a position in the node's own list are all it can set. A message split
  across reads is ignored. Names reach the discovery document through `JSON.stringify` and the
  sketch through `cppStringLiteral`.
- **Security limits.** The sketch holds the broker login in plain text and sends it unencrypted:
  there is no TLS. Anyone who can publish to the broker can control the light. The Help entry and
  the Board's settings say so and ask for a broker account of the board's own.
- **Not built.** Colour, TLS, state kept through a restart, the ESP8266 and UNO R4 WiFi, a
  Connected output, a discovery prefix setting.
- A collected pattern cannot hold one: a show draws patterns without starting their client.

### Effects from a show

The node's Controls output, wired into the Controls of a Pattern Slideshow or a Music Player
(straight or through Player Controls), makes that show's patterns the light's effects. Choosing one
in Home Assistant plays it, and the light's effect is the pattern the show is on.

- **Which show.** `homeAssistantShowEngine`: the first show the Controls reach, by the same chain
  walk every other control bundle uses (`src/state/player/controlChain.ts`). A Performance Generator
  plays its own timed show and takes none. More than one show, or none, is a Checks warning. The
  link is not carried to another board.
- **Names.** `homeAssistantShowEffects` turns the show's pattern names into effect names, position
  for position: one line each, `Pattern N` where a name is blank, and ` (2)` on a repeat, since
  Home Assistant tells effects apart by name. The first 255 patterns are listed. The names typed on
  the node are not used while the Controls drive a show.
- **A choice is a step to that pattern.** It lands on the show's one cursor, and the show reads any
  move of the cursor it did not make as a step: it plays its transition (a cut when the choice
  arrives mid-transition), gives the pattern a whole hold, then carries on from it in its usual
  order. So auto-advance, shuffle and the dwell need no rule of their own, and a pattern chosen
  behaves as one reached with Next would. The pattern already playing is no change. A choice lands
  after any step of the same pass. See
  [player, shows and controls](../development/patterns/player-shows-and-controls.md).
- **What is not played.** A show in Sequence order walks its own list of steps and plays no pattern
  chosen; Checks says so. Behind a Pattern Set Switch only a pattern of the set in play is played,
  as a step never leaves that set.
- **Reporting.** The show hands the light the pattern it is on each pass, and a change is published
  on `effect`, so Home Assistant follows auto-advance, a button on the board and the Pattern Set
  Switch as well as its own commands. An `effect/set` command is not echoed: the state changes when
  the show does, so in Sequence order the list in Home Assistant stays on the pattern playing.
- **Preview.** The node's effect list is the show's patterns and shows the one playing. A choice
  travels in the `playercontrols` bundle as `patternChoice`, on the evaluation it was made in only.
  Effect reads the show's position from its last pass.
- **Firmware.** The show reads the choice from the light itself, so no control bundle carries it and
  a sketch with a bundle gains nothing for it. A light takes one of three links with its show
  (`HomeAssistantShowLink`), and the sketch holds only that link's code: a show that stays on one
  pattern is only listed; a show in Sequence order is also followed; any other show also plays the
  pattern chosen. A sketch that plays no show is built as if the Controls wire were not there.
