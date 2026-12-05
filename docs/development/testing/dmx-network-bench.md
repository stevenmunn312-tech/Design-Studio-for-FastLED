# Network DMX bench: Art-Net and sACN without DMX hardware

Art-Net and sACN are UDP, so the network half of DMX can be bench verified with an ESP32 and free PC
software. No fixture, desk, transceiver or Art-Net node is needed. Design:
[networking](../../design/networking.md#dmx--art-net-input).

| Run | Feature | Support-matrix rows it feeds |
| --- | --- | --- |
| A | DMX / Art-Net input in Art-Net mode, and the ArtPoll reply | Art-Net firmware |
| B | DMX Fixture sent over Art-Net: broadcast, then Send to | DMX output over the network |
| C | DMX Fixture sent over sACN | DMX output over the network |
| D | DMX / Art-Net input in sACN mode | Art-Net firmware (sACN receive) |
| E | Two boards: one sends, the other receives (optional) | both |

The DMX512 line (the C25B transceiver, break timing, a real fixture) is not covered and stays
experimental until a community report. RDM is not built.

## What you need

- One ESP32 with a few addressable LEDs on its LED output (a second for run E). Record the board,
  FQBN and core version.
- A Windows PC on the **same 2.4 GHz network** as the board. A guest network or an access point with
  client isolation drops the board's packets.
- [QLC+](https://www.qlcplus.org/) 4.x (the console), [sACNView](https://www.sacnview.org/) (watches
  and sends sACN) and [Wireshark](https://www.wireshark.org/) (its `artnet` display filter decodes
  the board's packets), all free.
- Allow all three on **private** networks when Windows asks. A blocked firewall prompt is the usual
  reason nothing arrives.

In each uploaded project, enter the Wi-Fi name and password in the Board's Network settings and set
the hostname to `dmx-bench`. Note the PC's IPv4 address (`ipconfig`, the Wi-Fi adapter).

## Run A: Art-Net in, and the board in QLC+'s node list

Open the DMX / Art-Net help page and press **Try it live** on "Patch the matrix as a two-channel
fixture". Channel 1 dims the LEDs and channel 2 picks a colour. Set the LED output's data pin and
size. Keep source **Art-Net**, universe **0**, UDP port **6454**. Upload.

1. In QLC+ **Inputs/Outputs**, select Universe 1 and tick **Output** on the Art-Net line for the PC's
   Wi-Fi address. QLC+ Universe 1 sends Art-Net universe 0.
2. Open the Art-Net plugin's configuration (wrench). Its node list shows the board within seconds:
   IP the board's address, short name `dmx-bench`, long name `dmx-bench (Design Studio for FastLED)`.
   Screenshot it. **This is the ArtPoll reply check.**
3. In **Simple Desk**, raise channel 1: the LEDs brighten with no visible lag. Move channel 2: the
   colour walks the rainbow.
4. Untick the Art-Net output. Within about two seconds the node's Live output turns false (wire Live
   to a Frame Switch to see it on the LEDs).
5. Optional: add a second DMX / Art-Net node on universe 1, upload, and check the node list shows two
   ports or entries for the board.

Pass: the board is in the node list, both channels follow, and Live drops.

## Run B: Art-Net out, broadcast and then Send to

A **Wave** node into the first input of a **DMX Fixture**: 3 channels, DMX address 1, sent over
**Art-Net**, universe 0, send to empty. Wire two more Wave nodes at other speeds into inputs 2 and 3.
Upload.

1. Start Wireshark on the Wi-Fi adapter with filter `artnet`.
2. Broadcast: packets go from the board's IP to `255.255.255.255`, port 6454, about 40 a second, each
   an ArtDmx for universe 0 with channels 1 to 3 changing and the sequence counting up.
3. Set **send to** to the PC's IP and upload again. Packets now go to that address only.
4. Optional, in QLC+: tick **Input** on Universe 1's Art-Net line. The indicator flashes while the
   board sends.

Pass: broadcast in step 2, unicast only in step 3, levels follow the Wave nodes.

## Run C: sACN out

The run B graph, sent over **sACN**, universe **1**. Upload.

1. In sACNView, open the universe list or **Scope** for universe 1.
2. A source named `dmx-bench` appears at priority 100, channels 1 to 3 moving with the Wave nodes.
3. Restart the board. sACNView still shows one source, because the CID stays the same.

Pass: one source with the hostname, moving levels, and the same source after a restart.

## Run D: sACN in

The run A example with source **sACN** and universe **1**. Upload.

1. In sACNView, **Transmit** on universe 1 with **multicast**. Move channels 1 and 2: the LEDs follow.
2. Repeat with **unicast** to the board's IP.

Multicast over Wi-Fi can be poor on some access points. If step 1 fails and step 2 passes, record
both; that still passes sACN receive.

## Run E: board to board (optional)

Board 1 sends (run B graph, Art-Net, universe 0, send to empty). Board 2 receives (run A graph,
Art-Net, universe 0). Give them different hostnames.

1. Board 2's LEDs follow board 1's Wave on channel 1.
2. Set board 1's send to to board 2's IP. The LEDs still follow.
3. Power off board 1. Board 2's Live drops within about two seconds.

## Recording results

For each run note pass or fail, the date, the board, FQBN and core, software versions, and the access
point or router model, plus the QLC+ node-list screenshot and one Wireshark screenshot. Each passed
run adds a dated row to the [support matrix](../../release/beta-support-matrix.md) and clears its
entry in the [bench backlog](../../plans/bench-backlog.md).
