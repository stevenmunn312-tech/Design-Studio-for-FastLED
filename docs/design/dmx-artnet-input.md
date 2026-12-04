# DMX / Art-Net input — design note

Status: implemented (v1 shipped, hardware validation outstanding) · Owner: app ·
Date: 2026-07-28

Lets an external lighting desk or Art-Net controller drive a Studio graph:
a console pushes a universe, the graph reads channels out of it, and the same
wiring works in the browser preview and in generated firmware. This note locks
what v1 actually promises so later slices have a fixed thing to extend.

Shipped in `2ab9ca4` (#126) with the credential fix in `1fb7083` (#127). Written
after implementation, so it records the contract as built.

## The shape of the problem

DMX512 is 512 bytes arriving ~44×/second. Three things make it awkward for a
node graph:

1. **A universe is a buffer, not a value.** Exposing it as node outputs would
   mean 512 ports, or an arbitrary "first 8 channels" cut.
2. **Three runtimes, two transports.** The browser can't open a UDP socket or
   drive an RS-485 transceiver; the ESP32 can do both; and which one is in play
   depends on a node property, not on where the code runs.
3. **Preview must stay useful without hardware.** A designer wiring a DMX graph
   at a desk with no console attached still needs the node to behave sanely.

## Decisions

### One `dmx` port type carrying a whole universe

`src/state/peripherals/dmx.ts` defines `DmxSnapshot` — `universe`, a 512-entry `channels`
array of 0–255 bytes, plus `valid` / `live` / `packetRate` / `lastPacketAt` /
`source`. The `dmx` `dataType` carries that object down one wire. Decoding is a
separate node's job.

Rejected: fanning the source node out into scalar outputs. Sixteen ports would
be arbitrary, 512 unusable, and either choice bakes a channel layout into the
node library instead of leaving it to the patch.

The diagnostic fields (`packetRate`, `lastPacketAt`, `source`) exist for the
node body's status readout and are not graph outputs. `live` is the exception:
`DMXInput` publishes it as a bool so a patch can fall back to its own show when
the desk goes quiet. The sketch keeps only what that output reads
(`_dmxLive_<id>` and the last packet's time); it once also computed a validity
flag and a packet rate that nothing read.

### Source node + decoder node

- **`DMXInput`** (input category) — no inputs, a `dmx` output and a `live`
  bool. Owns the transport choice (`inputMode`: `Art-Net`, `sACN` or
  `DMX512`) and its configuration, including `udpPort`, the one UDP port the
  helper and the sketch both listen on.
- **`DMXChannel`** (signal category) — one `dmx` input, four outputs: `value`
  (0–1), `byte` (0–255), `active` (`byte >= activeThreshold`), and `changed`
  (this frame's byte differs from last frame's).

Channel numbers are 1-based in the UI, 0-based in the buffer; `clampDmxChannel`
holds the UI to 1–512 and both runtimes subtract one at the read site.

`changed` never fires on the first frame a node sees — the evaluator keeps a
per-instance `{ last, seen }` and firmware a `static bool _dmxSeen_<id>`, so a
patch can't get a spurious edge at boot from "0 → whatever the desk was already
sending."

### Preview goes through the helper; firmware talks to the wire

| | Preview (browser) | Firmware `Art-Net` | Firmware `DMX512` |
|---|---|---|---|
| Transport | helper UDP listener, polled | `WiFiUDP` on the sketch's Wi-Fi (`WiFi.h`, `ESP8266WiFi.h` or `WiFiS3.h`) | the sketch's own UART receiver on an RS-485 transceiver |
| Where | `backend/streaming.py` + `dmxStore.ts` | generated `loop()` | generated `loop()` |
| Filter | universe must match the node's | opcode `0x5000` + universe match; `0x2000` (ArtPoll) is answered | null start code only |
| Goes stale after | helper's own liveness check | 2000 ms without a packet | 1000 ms without a packet |
| Boards | any | ESP32 / ESP8266 / Arduino UNO R4 WiFi | ESP32 only |

The helper (`/api/artnet/start|stop|status|snapshot`) owns a long-lived UDP
socket and a per-universe snapshot cache, exactly like the live-stream serial
port: the browser can't hold the socket, and reopening one per poll would drop
packets. `dmxStore.ts` polls status + snapshot every 350 ms and normalizes
whatever comes back through `normalizeDmxChannels`.

Firmware answers a console's ArtPoll with an Art-Net 4 ArtPollReply
(`codegen/peripherals/artPollReplyCpp.ts`), sent back to the poller on port
6454 from the node's own socket. Each Art-Net input is one output port: its
Port-Address is the node's universe, its BindIndex its place among the board's
Art-Net inputs from 1, and its short name the Board's hostname. A targeted
poll outside the universe gets no answer. Only an input on port 6454 hears a
poll; a board that only sends Art-Net does not answer. The preview helper
does not answer polls: the console would find the computer, not the board.

**Preview is Art-Net only, in both modes.** A node set to `DMX512` still shows
the helper's Art-Net feed if one is running, and its body says so outright
("Preview listens for Art-Net or sACN only; firmware reads the DMX transceiver
on the bench").
The alternative — a helper-side USB-DMX dongle path — is a hardware-support
project, not a slice of this one.

### Parity rules

What preview and firmware **must** agree on, and where the tests live:

- Channel indexing, the 0–1 normalization (`byte / 255`), the `active`
  threshold comparison, and `changed`'s first-frame suppression.
- Universe filtering: a packet for a different universe is ignored, and a
  `DMXInput` whose universe doesn't match the live snapshot reads **blank**
  (all zeros, `valid: false`) rather than the wrong desk's data. The universe
  both sides listen to is `dmxListenUniverse`: sACN numbers universes from 1,
  so the Art-Net default of 0 reads as 1 in sACN mode. Left at 0, the sketch
  joined universe 1's multicast group and then kept only universe 0's packets.
- Art-Net parsing: the `Art-Net\0` magic, opcode `0x5000`, the big-endian slot
  count at bytes 16–17, and the ≤512 clamp are implemented twice (Python and
  C++) against the same field offsets.

What deliberately **differs**:

- The DMX512 start code. A packet on the wire begins with it, so the receiver
  drops it (and skips packets whose start code is not null); Art-Net's payload
  begins at byte 18 with no start code. Both land as "channel 1 is
  `channels[0]`."
- Liveness timeouts (1 s vs 2 s), which follow each transport's own refresh rate
  rather than a shared constant.
- Preview has no `DMX512` path at all, as above.

### Wi-Fi credentials never enter the project

`wifiSsid` / `wifiPassword` began as ordinary node properties, which put them in
project files, share links, and the helper-backed `Projects/` JSON mirror in
plain text. `#127` moved them to `src/state/peripherals/networkCredentials.ts` — a
browser-local store, like a saved Wi-Fi password on a phone. Since 2026-11-10
they are the Board's, keyed by the Board node's id; codegen and `validateGraph`
read them through `boardNetworkCredentialsIn` (`state/peripherals/boardNetwork.ts`).

Generated firmware still embeds the plaintext credential, because there is no
other way for a sketch to join a network. That is a property of exporting
firmware, and the export/upload trust warning already covers "this code is going
to a device." What changed is that sharing a *graph* no longer shares a password.

The rest of the network identity is the Board's too, in its Network group:
`wifiHostname` (empty is `fastled-board`, `fastled-board-2` and so on, from the
board's id), `useDhcp`, and `staticIp` / `staticGateway` / `staticSubnet` /
`staticDns` (enabled only when `useDhcp` is off). The DMX node keeps only its
protocol settings (mode, universe, UDP port; DMX512's wiring is the
transceiver's, below) and its body names
the network it joins, with a button to the Board's settings.

**One board, one network identity.** `_netEnsureConnected()` is emitted once
and shared by every network user on the board (Art-Net, sACN, DDP, the Web
Remote, NTP, Frame Stream, internet radio and clock sync), and it joins as the
Board. Each board of a multi-board project compiles its own partition, so each
joins as itself. The node-by-node copies these settings once had, and the
"network nodes disagree" warning they needed, are gone. The connection is
Wi-Fi unless the board has a wired link, in which case it is the cable and no
Wi-Fi credentials are asked for; the addressing still applies to the cable.
See [wired Ethernet](wired-ethernet.md).

## The transceiver

DMX512 needs a part between the XLR cable and the UART. Since 2026-11-10 it is
a bench part of its own, the way a Clock reads its DS3231 and Audio its
Microphone: `DmxTransceiver` (`src/state/peripherals/dmxTransceiver.ts`), the
common "C25B" MAX485 board (`max485-rs485-module`, a verified Blender asset),
added from the Hardware tab's DMX & MIDI shelf, hidden on the canvas and with no
ports. It carries the three GPIOs (`dmxTxPin`, `dmxRxPin`, `dmxEnablePin`),
taken from the board's free pins and moved with it on a board change. The
`DMXInput` keeps the source choice and the outputs, and set to DMX512 it reads
the transceiver on its board; Art-Net and sACN need no part. Adding the
transceiver brings a DMX node set to DMX512 when the graph has none.

Its UART is not a setting. `src/build/pins/uartAssignment.ts` allocates one per
serial reader on the board: the presence sensor's fixed UART1 and the
DFPlayer's fixed port first, then the transceiver takes the lowest UART still
free (UART1, or UART2 beside a radar on a classic ESP32 or S3), and a DIN MIDI
interface after it. The firmware, the Build Diagram's `uart` fact and the
validator all read that one answer. The generator compiles for whichever ESP32
the sketch is built on, so the port is declared under
`CONFIG_IDF_TARGET_ESP32 || CONFIG_IDF_TARGET_ESP32S3` with the one-UART
chips' port in the `#else`, as the DFPlayer driver does.

The Build Diagram draws the transceiver as that module (`dmx-input`): TX to DI,
RX to RO, the enable GPIO to DE, and a short jumper from RE to DE
(`transceiverEnableBridgePads`), since RE is active low and DE active high, and
one line drives both. The bus side goes to the cable rather than the controller,
so the sheet captions the XLR pins (1 to GND, 2 to B, 3 to A) instead of drawing
them. An Art-Net input draws nothing, because it has no hardware.

The module runs on **5 V**, the MAX485's rated 4.75-5.25 V supply, so RO swings
to 5 V, above an ESP32's 3.6 V pin limit. A divider brings it down: 1 kΩ from RO
to a junction the RX wire lands on, and 2 kΩ from the junction to ground, which
gives 3.33 V (3.5 V at 5.25 V). `receiveDivider` places it left of the module,
because the other three wires rise straight to their pads, and
`peripheralSignalEndPoint` ends the RX wire on the junction for both the lane
allocator and the router. Each lead stops at a resistor's end, so no wire
crosses a resistor body. The resistor renders come from
`create_axial_resistor.py`, the 330 Ω model with its bands as a parameter.

Running the chip at 3.3 V was the other option: every line stays in range with
no divider, but it is below the datasheet supply. 5 V was chosen instead
(2026-09-24). Two costs remain for the electrical review. The module's own 10 k
pull-ups hold DI, RE and DE toward 5 V, feeding about 0.17 mA into each driven
ESP32 pin. They also hold the driver on until the firmware takes the enable
pin. The part stays experimental until a bench row confirms it
([support matrix](../release/beta-support-matrix.md)).

## The DMX512 receiver

The sketch reads the line itself (`src/codegen/peripherals/dmxReceiverCpp.ts`),
with no library, since 2026-11-11. `esp_dmx`, used before, does not build on
ESP-IDF 5.5 and has had no release since June 2024.

A packet starts at a break, and a desk may send the next break straight after
the last slot. ESP-IDF's UART driver queues the break event ahead of the bytes
still in the hardware FIFO, so it cannot say where a packet ends. The sketch
therefore lets the public driver configure the port and reads the FIFO in its
own interrupt, through the `uart_ll` accessors the Arduino core itself uses:

- a break ends the packet being received (the UART stores the break as one
  null byte, which is dropped) and starts the next;
- an idle line publishes a packet that is already whole, so a desk that pauses
  between packets is not read a packet late;
- a packet is published only with a null start code, and only when it is as
  long as the packet before it. That costs one packet at start-up and rejects
  one cut short by a late interrupt.

The driver-enable pin is held low and TX is not driven: the sketch only
listens. `dmxReceiverNative.test.ts` runs the emitted interrupt code against a
model of the UART on the host. The `dmx` compile fixture builds it for the
classic ESP32, S3, C3 and C6 on both engines ([run 42921529587](https://github.com/stevenmunn312-tech/Design-Studio-for-FastLED/actions/runs/42921529587),
2026-11-11, 8 of 8). No board has received a real line with it yet.

## Validation

`validateGraph.ts` blocks upload for: DMX512 on a non-ESP32 target (the receiver
reads an ESP32 UART), Art-Net or NTP on a board with no Wi-Fi radio (`fqbnHasWifi` in
`src/state/peripherals/networkCapability.ts`: the ESP cores except the H2 and
P4, and the Arduino UNO R4 WiFi; a wired Ethernet link lifts the gate), and the
transceiver's pins colliding with any other GPIO role — they join the shared
pin-conflict namespace rather than getting their own check. A wired DMX512 node
with no transceiver on its board is an error whose repair, **Add a DMX
transceiver**, puts one on free pins (also a button on the node); a second
transceiver is an error, and one nothing reads is a warning. A board with no
UART left for it (a C3 whose only spare UART the radar holds, say) is an error
naming the holders. Missing SSID and disagreeing Wi-Fi settings are warnings.
Each has a repair line in the Graph Health drawer.

## Deliberately out of v1

- **RDM.** Not planned: nobody here owns DMX hardware to test it against.
  sACN receive and DMX output (the DMX Fixture node, over the line, Art-Net
  or sACN) were out of v1 at first and have since landed; see plan F of the
  [library widening release](../plans/library-widening-release.md).
- **Multiple simultaneous universes.** Firmware gives each `DMXInput` its own
  buffer and socket, but **preview holds exactly one live universe**:
  `dmxStore` is a singleton, the last-mounted node's universe wins, and any
  other `DMXInput` previews blank. Two Art-Net nodes on the same UDP port will
  also collide in firmware. Single-source is the supported v1 shape.
- **A helper-side DMX dongle** for previewing real DMX512 without a board.

## Follow-ups

Hardware validation and remaining topology/network evidence are consolidated in
[bench backlog, HW-13](../plans/bench-backlog.md#firmware-and-show-matrix). Existing recorded support belongs to the
[support matrix](../release/beta-support-matrix.md).
