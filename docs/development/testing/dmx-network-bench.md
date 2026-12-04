# Network DMX bench: Art-Net and sACN without DMX hardware

Art-Net and sACN are UDP on the local network, so every network half of DMX
can be bench verified with an ESP32 and free PC software. No fixture, desk,
transceiver or Art-Net node is needed. This covers:

| Run | Feature | Support-matrix rows it feeds |
| --- | --- | --- |
| A | DMX / Art-Net input in Art-Net mode, and the ArtPoll reply | Art-Net firmware |
| B | DMX Fixture sent over Art-Net: broadcast, then Send to | DMX output over the network |
| C | DMX Fixture sent over sACN | DMX output over the network |
| D | DMX / Art-Net input in sACN mode | Art-Net firmware (sACN receive) |
| E | Two boards: one sends, the other receives (optional) | both |

The DMX512 line (the C25B transceiver, break timing, a real fixture) is not
covered and stays experimental until a community report. RDM is not built.

## What you need

- One ESP32 with a few addressable LEDs on its LED output (a second ESP32 for
  run E). Record the board, FQBN and core version.
- A Windows PC on the **same 2.4 GHz network** as the board. A guest network
  or an access point with client isolation drops the board's packets; use the
  main network.
- [QLC+](https://www.qlcplus.org/) 4.x (free): the lighting console.
- [sACNView](https://www.sacnview.org/) (free): watches and sends sACN.
- [Wireshark](https://www.wireshark.org/) (free): shows the board's Art-Net
  packets. Its `artnet` display filter decodes them.
- When Windows asks, allow QLC+, sACNView and Wireshark on **private**
  networks. A blocked firewall prompt is the usual reason nothing arrives.

In each project you upload, open the Board's Network settings and enter the
Wi-Fi name and password. Set the hostname to `dmx-bench` so the board is easy
to find in each tool. Note the PC's IP address (`ipconfig`, the Wi-Fi
adapter's IPv4 Address).

## Run A: Art-Net in, and the board in QLC+'s node list

Graph: open the DMX / Art-Net help page and press **Try it live** on its
example, "Patch the matrix as a two-channel fixture". It opens as its own
project. Channel 1 dims the LEDs and channel 2 picks a colour. Set the LED
output's data pin and size to your LEDs. Keep firmware source **Art-Net**, universe **0** and UDP port
**6454**. Upload.

1. In QLC+, open **Inputs/Outputs**. Select Universe 1 and tick **Output** on
   the Art-Net line for the PC's Wi-Fi address. By default, QLC+ Universe 1
   sends Art-Net universe 0.
2. Open the Art-Net plugin's configuration (the wrench button). Its node list
   should show the board within a few seconds:
   - IP: the board's address.
   - Short name: `dmx-bench`.
   - Long name: `dmx-bench (Design Studio for FastLED)`.

   Take a screenshot. **This is the ArtPoll reply check.**
3. Open **Simple Desk**. Raise channel 1: the LEDs brighten with the fader,
   with no visible lag. Move channel 2: the colour walks the rainbow.
4. Untick the Art-Net output in step 1. Within about two seconds the node's
   Live output turns false. To see this on the LEDs, wire Live to a Frame
   Switch first.
5. Optional: add a second DMX / Art-Net node on universe 1, upload, and check
   that the node list in step 2 shows two ports or two entries for the board.

Pass: the board is in the node list, both channels follow, and Live drops.

## Run B: Art-Net out, broadcast and then Send to

Graph: a **Wave** node into the first input of a **DMX Fixture**. Set the
fixture to channels **3**, DMX address **1**, sent over **Art-Net**, universe
**0**, send to empty. Wire two more Wave nodes at other speeds into inputs 2
and 3. Upload.

1. Start Wireshark on the Wi-Fi adapter with display filter `artnet`.
2. Broadcast: packets come from the board's IP to `255.255.255.255`, port
   6454, about 40 a second. Each packet decodes as ArtDmx, universe 0, with
   channels 1 to 3 changing and the sequence number counting up.
3. Set **send to** to the PC's IP address and upload again. The packets now
   go to the PC's address only, with no broadcast.
4. Optional, with QLC+: tick **Input** on Universe 1's Art-Net line. The
   input indicator flashes while the board sends.

Pass: broadcast packets in step 2, unicast only in step 3, and levels follow
the Wave nodes.

## Run C: sACN out

Same graph as run B, with sent over **sACN** and universe **1**. Upload.

1. In sACNView, open the universe list or **Scope** for universe 1.
2. A source named `dmx-bench` appears at priority 100. Channels 1 to 3 move
   with the Wave nodes.
3. Restart the board. sACNView still shows one source, not a second one,
   because the CID stays the same across restarts.

Pass: one source with the hostname, moving levels, and the same source after
a restart.

## Run D: sACN in

Graph: the run A example, with firmware source **sACN** and universe **1**.
Upload.

1. In sACNView, start **Transmit** on universe 1 with **multicast**. Move
   channel 1 and channel 2: the LEDs follow, as in run A.
2. Repeat with **unicast** to the board's IP address.

Multicast over Wi-Fi can be poor on some access points. If step 1 fails but
step 2 passes, record both results; that still counts as a pass for sACN
receive.

## Run E: board to board (optional, two ESP32s)

Board 1 is the sender: the run B graph, over Art-Net, universe 0, send to
empty. Board 2 is the receiver: the run A graph, Art-Net, universe 0. Give
the boards different hostnames.

1. Board 2's LEDs follow board 1's Wave on channel 1.
2. Set board 1's send to to board 2's IP address. The LEDs still follow.
3. Power off board 1. Board 2's Live drops within about two seconds.

## Recording results

For each run, note pass or fail, the date, the board, FQBN and core, the
software versions, and the access point or router model. Add the QLC+ node-list
screenshot and one Wireshark screenshot. Each passed run adds a dated row to
the [support matrix](../../release/beta-support-matrix.md) and clears its entry
in the [bench backlog](../../plans/bench-backlog.md).
