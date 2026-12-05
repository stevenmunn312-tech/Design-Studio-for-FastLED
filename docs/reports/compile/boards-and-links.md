# Compile checks: boards and links

Compile-only evidence for controller boards, custom boards, ESP-NOW board links, wired Ethernet and IR remote receivers. Bench results for board links are in [network and performance bench](../bench/network-and-performance-bench.md). Support status is in the [support matrix](../../release/beta-support-matrix.md). Fixture generators live in `scripts/compile-fixtures/`; `artifacts/` and `backend/sketches/` are gitignored, so the tables here are the durable result. Run compiles one at a time.

## Board-link compile checks

Each pair is one root graph cut by `boardPartition`, as the Upload tab cuts
it, so a fixture is the sketch that board would be flashed with. The pins are
the bench wiring. Board telemetry is on, so the link counters the bench reads
are compiled in. Both halves of each pair carry the same schema hash, and the
generator refuses a sketch with no link code.

| Run | Board | What crosses the link |
| --- | --- | --- |
| 1 | ESP32-S3 Music Player, 26x17 matrix, SD card, MAX98357A | sends the XC4630's Fixed Transport fields; receives the touch sheet's presses and volume |
| 1 | Classic ESP32 with the XC4630 parallel shield and its resistive touch | the other half of the above |
| 2 | ESP32-S3 Music Player, as run 1 | sends the OLED's Now Playing fields; receives the encoder's position (volume) and press (Next) |
| 2 | Classic ESP32 with an SSD1306 128x64 on I2C and a bare encoder | the other half of the above |
| 3 | Classic ESP32, 8x8 matrix behind a Brightness node | receives a Web Remote slider |
| 3 | ESP8266 (LOLIN D1 mini) serving the Web Remote | sends the slider |

### Reproduce

```powershell
npm run gen:compile-fixtures -- board-links
python scripts/compile-fixtures/compile-matrix.py --only board-links/
```

The matrix runs the six legs one at a time through `compile-display-smoke.py`,
which uses the helper's real build path and never flashes. `artifacts/` is
gitignored, so this page is the durable result.

### Results, 24 October 2026

Toolchain: arduino-cli 1.5.1, ESP32 core 3.3.11, ESP8266 core 3.1.2 and
FastLED 3.10.8. The ESP32-S3 target is
`esp32:esp32:esp32s3:PSRAM=opi,FlashSize=16M,PartitionScheme=app3M_fat9M_16MB`.

| Fixture | Target | Source | Result | Flash | RAM |
| --- | --- | --- | --- | --- | --- |
| `run1-board1-player` | ESP32-S3 | `3999fdf6` | **Pass** | 1,410,939 (44%) | 61,756 (18%) |
| `run1-board2-xc4630` | `esp32:esp32:esp32` | `04ffce7a` | **Pass** | 898,340 (28%) | 47,288 (14%) |
| `run2-board1-player` | ESP32-S3 | `853213b7` | **Pass** | 1,410,219 (44%) | 61,580 (18%) |
| `run2-board2-oled-encoder` | `esp32:esp32:esp32` | `73dae2c0` | **Pass** | 916,419 (29%) | 50,404 (15%) |
| `run3-board1-esp32` | `esp32:esp32:esp32` | `6fc51274` | **Pass** | 933,251 (29%) | 48,736 (14%) |
| `run3-board2-esp8266-remote` | `esp8266:esp8266:d1_mini` | `0863ecfd` | **Pass** | 305,920 (29%) | 29,300 (36%) |

RAM is static allocation. The Wi-Fi driver's heap cost on the render board is
a runtime figure, and the bench row measures it.

## Controller-board compile checks

A new controller board needs a compile only where its build differs from a
target that already passes. The ESP32-C3 Super Mini, ESP32-C6-DevKitC-1, LOLIN
D1 Mini, Pico W and Teensy 4.1 build on FQBNs the other records already cover,
so their profiles needed none.

### Arduino Nano ESP32

The board's core numbers pins by their D and A names unless its Pin Numbering
menu says otherwise. Studio's sketches use GPIO numbers, so the helper builds
`esp32:esp32:nano_nora` as
`esp32:esp32:nano_nora:PinNumbers=byGPIONumber,PartitionScheme=default`
(`_arduino_fqbn` in `backend/toolchain.py`). The board's partition menu has no
`huge_app`, so it keeps its own 16 MB table with a 3 MB app slot.

The fixture comes from a real Studio graph on the `arduino-nano-esp32` profile:
two LED outputs on D6 (GPIO9) and D12 (GPIO47), a pot on A0 (GPIO1), and a
BH1750 on A4/A5 (GPIO11/12), the board's default I2C pair. Fixture generation
refuses a sketch whose pins are not those GPIO numbers. The build log shows
`BOARD_USES_HW_GPIO_NUMBERS` defined, so the core's D-number remap is off.

#### Reproduce

```powershell
npm run gen:compile-fixtures -- nano-esp32
python scripts/compile-fixtures/compile-presence-smoke.py arduino-cli backend/sketches/nano-esp32-fixtures/nano-esp32.ino --fqbn esp32:esp32:nano_nora --tag nano-esp32 --label nano-esp32
```

The runner uses the helper's real `_compile_upload` path and never flashes.
`backend/sketches/` is gitignored, so this page is the durable result. Run
compiles one at a time; they share one arduino-cli workspace.

#### Result, 8 October 2026

Toolchain: arduino-cli 1.5.1, ESP32 core 3.3.11 and FastLED 3.10.5.

Source hash: `nano-esp32` `5af01433`.

| Fixture | Result | Flash | RAM |
| --- | --- | --- | --- |
| nano-esp32 | pass | 521,555 / 3,145,728 (16%) | 62,148 / 327,680 (18%) |

Not established: uploading. The board flashes through Arduino's DFU
bootloader, which `arduino-cli upload` drives for this FQBN, but no board has
been flashed from Studio yet.

### WT32-ETH01

The board's Ethernet is a LAN8720A on the ESP32's internal EMAC, which no other
record builds: the W5500 fixtures in the
[Ethernet record](#wired-ethernet-firmware-compile-checks) reach their module over SPI. The
helper builds `esp32:esp32:wt32-eth01` with the `huge_app` partition scheme,
like every classic ESP32 it knows.

The fixture comes from a real Studio graph on the `wt32-eth01` profile, with no
Ethernet module on the bench: Art-Net channel 1 dims an LED output on IO4, an
NTP clock's seconds fill a meter on IO14, and a BH1750 on IO33/IO32, the core's
default I2C pair, sets the meter's brightness. Fixture generation refuses a
sketch that does not start the PHY with
`ETH.begin(ETH_PHY_LAN8720, 1, 23, 18, 16, ETH_CLOCK_GPIO0_IN)`, or that calls
`WiFi.begin`, names the W5500 or includes `SPI.h`.

#### Reproduce

```powershell
npm run gen:compile-fixtures -- wt32-eth01
python scripts/compile-fixtures/compile-presence-smoke.py arduino-cli backend/sketches/wt32-eth01-fixtures/wt32-eth01.ino --fqbn esp32:esp32:wt32-eth01 --tag wt32-eth01 --label wt32-eth01
```

#### Result, 9 October 2026

Toolchain: arduino-cli 1.5.1, ESP32 core 3.3.11 and FastLED 3.10.5.

Source hash: `wt32-eth01` `b12de715`.

| Fixture | Result | Flash | RAM |
| --- | --- | --- | --- |
| wt32-eth01 | pass | 662,003 / 3,145,728 (21%) | 38,944 / 327,680 (11%) |

Not established: uploading and running. The board has no USB; it flashes
through a USB-to-serial adapter on TXD0 and RXD0 with IO0 held to GND at
reset, which `arduino-cli upload` drives like any esptool board, but no board
has been flashed from Studio yet.

## Custom-board compile checks

These fixtures are the compile check in
[custom boards, step 8](../../architecture/board-capabilities.md#project-custom-boards).
Two custom boards are built from the same data the editor saves:

- a 15/15 board on the generic ESP32 38-pin DevKit template, compiled for
  `esp32:esp32:esp32`;
- a 22/22 board on the generic ESP32-S3 N16R8 44-pin template, with PSRAM on,
  compiled for `esp32:esp32:esp32s3:PSRAM=opi,FlashSize=16M,PartitionScheme=app3M_fat9M_16MB`.

Each header lists its GPIOs in an order that does not match their numbers, then
a ground, a 3.3 V supply and unconnected positions to fill the side. Each board
sets a custom default I2C pair (GPIO16/17 on the ESP32, GPIO8/9 on the S3).
Three I2C devices share it. An INA219 at 0x40 and an SSD1306 OLED set the pair
explicitly. An INA226 at 0x41 has no pins of its own and follows the board
default. The INA219 drives the OLED. The INA226 drives an ST7789 240×240 panel
showing the **Power Monitor** custom-screen template. An 8×8 LED output takes
its data from a header GPIO.

Each board is compiled in all three generators:

| Fixture | Generator | Extra parts |
| --- | --- | --- |
| `<board>-normal` | normal sketch | Solid Color into the LED output |
| `<board>-show` | generative show | Pattern Slideshow over a one-pattern collection |
| `<board>-player` | SD player | Pattern Master, SD card on the panel's SPI bus, I2S amplifier |

The show and player fixtures also give the Power Monitor its first compile in
those two generators. Until now only the normal sketch had been compiled
([INA226 compile record](sensors-and-inputs.md#ina226-compile-checks)).

### What the generator checks

`scripts/compile-fixtures/custom-board.ts` refuses to write a fixture set
unless each sketch passes these checks:

- the graph is wireable, has no pin conflicts and no board-pin errors;
- the sketch starts I2C once, as `Wire.begin(<sda>, <scl>)` with the custom
  pair, and every I2C device resolves to that pair;
- the LED data pin is defined as its Arduino GPIO number, not a header row or
  alias;
- both monitors are set up at their addresses and sampled once per loop;
- volts, amps and watts reach the OLED from the INA219 and the custom screen
  from the INA226.

It then checks every pin against the Build Diagram. For each pin in the
hardware manifest it looks up the board pin the diagram uses and asserts that
its GPIO is the one in the sketch. It also asserts that the diagram endpoint
lands on that pad's position in the custom-board geometry. The comparison is
saved beside each sketch as `<fixture>.graph.json`, and `manifest.json` lists
each fixture's source hash and connections.

| Use | ESP32 15/15 | ESP32-S3 22/22 |
| --- | --- | --- |
| LED data | L12 / GPIO5 | L12 / GPIO4 |
| I2C SDA, SCL (INA219, INA226, OLED) | L1 / GPIO16, L2 / GPIO17 | L1 / GPIO8, L2 / GPIO9 |
| Panel SCK, MOSI | L3 / GPIO18, L5 / GPIO23 | L3 / GPIO12, L4 / GPIO11 |
| Panel CS, DC, RESET | L6 / GPIO27, L7 / GPIO26, L8 / GPIO25 | L6 / GPIO14, L7 / GPIO15, L8 / GPIO16 |
| SD CS, MISO (player) | L13 / GPIO4, L4 / GPIO19 | L13 / GPIO10, L5 / GPIO13 |
| I2S BCLK, LRC, DOUT (player) | L9 / GPIO32, L10 / GPIO33, L11 / GPIO22 | L9 / GPIO17, L10 / GPIO18, L11 / GPIO21 |

**Reproduce:** `npm run gen:compile-fixtures -- custom-board`, then `compile-display-smoke.py arduino-cli artifacts/custom-board-compile/<fixture>.ino --fqbn esp32:esp32:esp32` for `esp32-normal`, `esp32-show`, `esp32-player`; `compile-display-smoke.py arduino-cli artifacts/custom-board-compile/<fixture>.ino` for `esp32s3-normal`, `esp32s3-show`, `esp32s3-player`.

### Results, 7 October 2026

Toolchain: arduino-cli 1.5.1, ESP32 core 3.3.11, FastLED 3.10.5, LVGL 9.5.0
and the pinned player audio library 3.0.12. The classic ESP32 builds use the
helper's `huge_app` partition setting. The fixtures ran serially, ESP32 first.
This first run predates the LVGL pool fix, so LVGL's pool is static RAM in
every row.

| Fixture | Source SHA-256 | Result | Flash bytes | Static RAM bytes |
| --- | --- | --- | ---: | ---: |
| `esp32-normal` | `ef4afa521fbc` | Passed | 609,823 (19%) | 107,292 (32%) |
| `esp32-show` | `3fa9a67d0d6e` | Passed | 615,779 (19%) | 107,496 (32%) |
| `esp32-player` | `cce53a3f1c0a` | **Failed: DRAM overflow** | n/a | 136 bytes over `dram0_0_seg` |
| `esp32s3-normal` | `458203ec8392` | Passed | 639,015 (20%) | 107,156 (32%) |
| `esp32s3-show` | `9029b5ffea66` | Passed | 643,639 (20%) | 107,236 (32%) |
| `esp32s3-player` | `fec8fb066579` | Passed | 1,317,687 (41%) | 122,580 (37%) |

The ESP32 normal and show builds compiled before the runner fix in `003be694`,
so they have no JSON report; their rows come from the build logs. The later
rows match their JSON reports.

#### The classic ESP32 SD player did not fit

`esp32-player` compiled every object and failed at link:
`region 'dram0_0_seg' overflowed by 136 bytes`. On classic ESP32 that region
holds all static data and is 124,580 bytes long. The linker map shows what
fills it:

| Allocation | Bytes |
| --- | ---: |
| LVGL's static memory pool (`work_mem_int`, `LV_MEM_SIZE`) | 65,536 |
| Custom-screen draw buffer for the 240×240 panel | 9,600 |
| Player provisioning receive block | 4,096 |
| SSD1306 frame buffer | 2,068 |
| Everything else: core, FreeRTOS, Wi-Fi and lwIP (linked by the audio library), I2S, I2C | the rest |

None of these allocations depends on the custom board, so a stock 38-pin
DevKit with the same graph should overflow the same way; that was not compiled.
This is the first classic-ESP32 SD player with a custom screen in any compile
record. The fixed LVGL pool takes more than half of the static segment, which
leaves a player with a custom screen little room: this graph, with an OLED
beside the panel, is 136 bytes over. The helper caught the overflow and
reported it as **Too big**, but one line of its advice, "choose a smaller LVGL
heap where the screen permits it", named a setting the app does not have.

The same graph on the ESP32-S3, which has more internal RAM, linked with
122,580 bytes of static RAM.

### After the LVGL pool fix, 7 October 2026

On ESP32, the helper's `lv_conf.h` now has `lv_init()` take LVGL's 64 KiB pool
from internal heap (`LV_MEM_POOL_ALLOC` with `MALLOC_CAP_INTERNAL`) instead of
a static array. The pool is still in internal RAM, so free heap after
`lv_init()` should be unchanged. Generated sketches check for a free block
before `lv_init()` and stop with a console message if there is none. The
message goes through the ROM's `esp_rom_printf`: a first build that used
`Serial` added 10,300 bytes of UART driver to the normal sketch, which had no
other serial use. The **Too big** advice no longer mentions an LVGL heap
setting.

The fixtures were regenerated, so their source hashes changed. The normal
sketch covers the normal generator's init path; the SD player covers the path
the generative show shares. Same toolchain as above; fbuild 2.5.26 for the
fbuild row. Its LVGL archive came from an earlier fbuild build of this change,
which needed the helper's response-file workaround for archiving LVGL on
Windows ([runbook §12](../../runbooks/fbuild-workarounds.md)).

| Fixture | Engine | Source SHA-256 | Result | Flash bytes | Static RAM bytes |
| --- | --- | --- | --- | ---: | ---: |
| `esp32-normal` | arduino-cli | `30c2380d1412` | Passed | 609,943 (19%) | 41,756 (12%) |
| `esp32-player` | arduino-cli | `8684082642a5` | Passed | 1,299,347 (41%) | 59,172 (18%) |
| `esp32-player` | fbuild | `8684082642a5` | Passed | 1,488,978 (36% of 4 MB) | 56,340 (17%) |
| `esp32s3-player` | arduino-cli | `dbd68d2fc4f9` | Passed | 1,317,839 (41%) | 57,044 (17%) |

The linker maps confirm the move. `work_mem_int` is gone from both player
builds, and the classic player's `.dram0.bss` is exactly 65,536 bytes smaller.
Static RAM fell by exactly 65,536 bytes for the classic normal sketch (from
107,292) and the S3 player (from 122,580). The free-block check costs 120 bytes
of flash in the normal sketch and 152 in the S3 player. The fbuild row compiles
the same `lv_conf.h` on the second engine.

Compile evidence does not show that the pool can be allocated at boot.
At `lv_init()` on a classic ESP32 the largest free internal block should be
well over 64 KiB, but that is owed a bench check: the CYD's free heap and a
custom screen starting there.

### Both engines, 8 October 2026

All twelve legs passed in one `compile-matrix.py` run, each fixture at the
same source hash on both engines: Arduino CLI 1.5.1 as above, and fbuild
2.5.37. This is the first fbuild build of five of the six fixtures. The fbuild
half needed the helper's response-file recovery for the LVGL archive on
`esp32-normal`, `esp32-player`, `esp32s3-normal` and `esp32s3-player`
([FastLED/fbuild#1656](https://github.com/FastLED/fbuild/issues/1656)).

| Fixture | Source SHA-256 | Arduino flash | Arduino RAM | fbuild flash | fbuild RAM |
| --- | --- | ---: | ---: | ---: | ---: |
| `esp32-normal` | `30c2380d1412` | 609,943 | 41,756 | 820,183 | 41,759 |
| `esp32-show` | `81d74b4a5fd4` | 615,891 | 41,960 | 826,849 | 41,953 |
| `esp32-player` | `8684082642a5` | 1,299,347 | 59,172 | 1,488,978 | 56,340 |
| `esp32s3-normal` | `49e78656c00d` | 639,143 | 41,620 | 927,754 | 98,068 |
| `esp32s3-show` | `cca684d1931d` | 643,763 | 41,700 | 933,530 | 98,417 |
| `esp32s3-player` | `dbd68d2fc4f9` | 1,317,839 | 57,044 | 1,604,321 | 112,783 |

Three Arduino CLI rows ran with the LVGL pool fix for the first time:
`esp32-show`, `esp32s3-normal` and `esp32s3-show`. Each is exactly 65,536
bytes lower in static RAM than in the first results table above.

### What this establishes

On both targets, custom SDA/SCL reach a single `Wire.begin` shared by three
I2C devices, and the generated GPIOs are the Arduino numbers the Build Diagram
draws. The normal sketch, the generative show and the SD player compile on
both boards, the classic-ESP32 SD player only with the LVGL pool fix. The
Power Monitor's readouts compile in the generative show and the SD player on
both targets. The custom layouts have not been compared against a physical
board.

## Wired-Ethernet firmware compile checks

Each Art-Net fixture reads universe 0, channel 1 and uses it as LED-output
brightness; the NTP fixture maps the synced clock's seconds to brightness. The
`wifi` fixture is the same Art-Net graph without the module, guarding the
Wi-Fi bootstrap that was renamed to `_netEnsureConnected`/`_netConnected`.
See [wired Ethernet](../../design/networking.md#wired-ethernet).

| Fixture | What it covers | Target | Module pins (SCLK, MOSI, MISO, SCNn, INTn, RSTn) |
| --- | --- | --- | --- |
| `artnet` | Art-Net over the W5500, `SPIClass(HSPI)` | `esp32:esp32:esp32` | library defaults 25, 26, 35, 32, 33, 27 |
| `ntp` | NTP time sync over the W5500 | `esp32:esp32:esp32` | library defaults |
| `static` | Art-Net with `ETH.config` static addressing | `esp32:esp32:esp32` | library defaults |
| `c3` | Art-Net on a one-host chip, sharing `SPI` | `esp32:esp32:esp32c3` | 4, 6, 5, 7, 10, 3 |
| `c3-panel` | `c3` with an ST7789 panel on the same SCLK and MOSI, its own select | `esp32:esp32:esp32c3` | 4, 6, 5, 7, 10, 3 |
| `s2` | Art-Net on ESP32-S2's `HSPI` | `esp32:esp32:esp32s2` | 36, 35, 37, 34, 33, 38 |
| `s3` | Art-Net on ESP32-S3's `HSPI`, a panel on the default SPI pins beside it | `esp32:esp32:esp32s3` | 16, 17, 18, 15, 21, 47 |
| `wifi` | The same Art-Net graph on Wi-Fi (guard) | `esp32:esp32:esp32` | no module |

The S2 and S3 pins avoid the SPI flash and PSRAM lines the classic defaults
fall on there. Every fixture except the classic ones names its board profile
(ESP32-C3-DevKitM-1, ESP32-S2-DevKitC-1, ESP32-S3-DevKitC-1).

Fixture generation refuses a set where any graph fails the deploy gate or its
board's pin checks for its target, where an Ethernet sketch lacks exactly one
`ETH.begin(ETH_PHY_W5500, ...)` or still calls `WiFi.begin` (or the guard does
the reverse), or where a panel fixture does not start the network from `setup()` or begin
the panel through `_spiBusBegin`. On a one-host chip both clients use that
helper, so a write-only panel cannot drop the module's MISO.

### Reproduce

```powershell
python scripts/compile-fixtures/compile-matrix.py --only ethernet/
```

That regenerates the fixtures and compiles them one at a time on Arduino CLI
through `compile-presence-smoke.py --label ethernet`, which uses the helper's
real `_compile_upload` path in its own arduino-cli workspace and never
flashes. `backend/sketches/` is gitignored, so this page is the durable result.

### Results, 8 October 2026

Toolchain: arduino-cli 1.5.1 and ESP32 core 3.3.11, with the helper's
`huge_app` partition on every target.

| Fixture | Target | Source | Result | Flash | RAM |
| --- | --- | --- | --- | --- | --- |
| artnet | `esp32:esp32:esp32` | `e6d6f05d` | pass | 654,203 / 3,145,728 (20%) | 36,480 / 327,680 (11%) |
| ntp | `esp32:esp32:esp32` | `570d8bf8` | pass | 656,959 / 3,145,728 (20%) | 35,920 / 327,680 (10%) |
| static | `esp32:esp32:esp32` | `0785b376` | pass | 657,071 / 3,145,728 (20%) | 36,480 / 327,680 (11%) |
| wifi | `esp32:esp32:esp32` | `ea5c6f2b` | pass | 1,013,099 / 3,145,728 (32%) | 51,776 / 327,680 (15%) |
| c3 | `esp32:esp32:esp32c3` | `25120aae` | pass | 720,234 / 3,145,728 (22%) | 26,644 / 327,680 (8%) |
| c3-panel | `esp32:esp32:esp32c3` | `7fd27a8e` | pass | 722,694 / 3,145,728 (22%) | 26,756 / 327,680 (8%) |
| s2 | `esp32:esp32:esp32s2` | `f359437f` | pass | 626,766 / 3,145,728 (19%) | 30,768 / 327,680 (9%) |
| s3 | `esp32:esp32:esp32s3` | `5f1fbbff` | pass | 675,067 / 3,145,728 (21%) | 34,808 / 327,680 (10%) |

What the numbers show:

- The four classic sources are unchanged since 25 September. `ntp` and `wifi`
  are byte-identical; `artnet` and `static` are 64 bytes larger with the same
  source, so the difference comes from outside the sketch.
- The same Art-Net graph is about 360 KB of flash and 15 KB of RAM smaller over
  Ethernet than over Wi-Fi: with a module on the bench the sketch never starts
  the radio, so the Wi-Fi driver is not linked.
- On the C3 the shared panel costs 2,460 bytes of flash and 112 bytes of RAM
  against the morning `c3` build. `c3-panel` was compiled again after the
  shared SPI host helper: 14 bytes more flash than its morning result, RAM
  unchanged. The other seven rows are that morning's builds. Regenerating
  them now includes the helper on the one-host branch, so those six changed
  source prefixes will not match a fresh generation. `wifi` is unchanged.

Writing the `c3-panel` fixture found a validation defect: on a one-host chip
the Ethernet check required the panel to share the module's SCLK and MOSI,
while the pin-collision walk refused that sharing as a mixed-role collision,
so no C3 or C6 with a panel and a module could pass the deploy gate. Fixed in
`f35e377a`; the module's bus lines now take SPI roles on a one-host chip.

Seven of the eight fixtures also passed on fbuild 2.5.37 the same morning, all
but `s3`, before fbuild was put on hold. They are not part of this record's
result.

### Not covered

- Anything on hardware: link-up, DHCP, Art-Net over the cable, NTP sync and
  cable recovery are the bench row.
- ESP32-C6, which takes the C3's shared-bus branch.

## IR remote firmware compile checks

The fixtures come from real graphs. They are not hand-written sketches. Each IR
fixture wires four learned NEC keys through one receiver on GPIO 12: Power goes
through a Trigger toggle to LED-output Enabled, and Brightness Up/Down/Reset go
through a Step Value to the output's exposed Brightness. That is the same
program `irRemoteWorkflow.test.ts` asserts.

| Fixture | Generator | What it proves |
| --- | --- | --- |
| `normal` | `generateCpp` | One `FLS_IR_RECEIVER.decode()` in a live-graph sketch |
| `slideshow` | `generateShowSketch` | The same poll inside the pattern-show controller |
| `player` | `buildShowPlayer` | The SD player, routed through Control Map, alongside ESP32-audioI2S |
| `learn` | `generateIrLearnSketch` | Temporary learner with every saved protocol decoder enabled |
| `no-ir` | `generateCpp` | A sketch with no receiver does not pull in IRremote. The generator refuses to write the fixture set if it contains the include. |

**Reproduce:** `npm run gen:compile-fixtures -- ir`, then `compile-ir-smoke.py arduino-cli backend/sketches/ir-remote-fixtures/<fixture>.ino --fqbn esp32:esp32:esp32 --tag esp32` for `normal`; `compile-ir-smoke.py fbuild backend/sketches/ir-remote-fixtures/<fixture>.ino --fqbn esp32:esp32:esp32 --tag esp32` for `normal`.

The runner compiles through the helper's own `_compile_upload` or
`_compile_upload_fbuild` path and never flashes. It writes
`<fixture>.<engine>.<tag>.log` and a `.json` report beside the sketch. The
report holds the source SHA-256, the toolchain, the pinned IRremote version and
the flash/RAM figures. `backend/sketches/` is gitignored, so the tables below
are the durable record.

### fbuild 2.5.44 recheck, 24 October 2026

fbuild 2.5.44 bundles the upstream fixes for the three blocked families
([FastLED/fbuild#1689](https://github.com/FastLED/fbuild/issues/1689)). Only
those four legs ran, in one `compile-matrix.py` run, with FastLED vendored at
the newly pinned 3.10.8 tag. Both fixtures changed since the 2.5.37 recheck,
and none of these legs ever passed on fbuild, so there is no size baseline.

| Fixture | Target (FQBN) | Source SHA-256 | Result | Flash | RAM |
| --- | --- | --- | --- | ---: | ---: |
| normal | `rp2040:rp2040:rpipico` | `232dbf2a88ce` | **fail** (new cause, below) | — | — |
| normal | `arduino:renesas_uno:unor4wifi` | `232dbf2a88ce` | **pass** | 38,103 | 17,705 |
| normal | `adafruit:samd:adafruit_feather_m0` | `232dbf2a88ce` | **pass** | 36,987 | 5,960 |
| no-ir | `adafruit:samd:adafruit_feather_m0` | `c8478f37d4ea` | **pass** | 31,273 | 5,110 |

- **Renesas** ([#1671](https://github.com/FastLED/fbuild/issues/1671)) and
  **SAMD21** ([#1672](https://github.com/FastLED/fbuild/issues/1672)) are
  fixed: both build without any helper flags.
- **RP2040** ([#1670](https://github.com/FastLED/fbuild/issues/1670)): boot2
  now assembles, and the build stops one step later. fbuild compiles the Pico
  core's own `Adafruit_TinyUSB_Arduino` library, which stops at
  `#error TinyUSB is not selected, please select it in "Tools->Menu->USB Stack"`.
  FastLED's SD backend pulls in the core's `SD`, `SPI` and `LittleFS`
  libraries, whose sources include `<Adafruit_TinyUSB.h>` under
  `#ifdef USE_TINYUSB`; fbuild follows that include although the macro is not
  defined. A FastLED-only Pico sketch reproduces it, a plain sketch does not.
  Reported as [FastLED/fbuild#1719](https://github.com/FastLED/fbuild/issues/1719)
  and fixed on fbuild `main` the same day by #1721; not in a release yet.

### fbuild 2.5.37 recheck, 8 October 2026

All seventeen fbuild legs ran in one `compile-matrix.py` run on fbuild 2.5.37,
after the pin moved from 2.5.26. Every leg that passed on 2.5.26 passes. RP2040,
Renesas and SAMD21 fail as before, for the reasons in [Findings](#findings).
The sources changed since the tables below for every fixture except `no-ir`
(the noise-tolerant repeat handling of 4 October), so most size differences
are not fbuild's.

| Fixture | Target (FQBN) | Source SHA-256 | Result | Flash | RAM | Δ flash | Δ RAM |
| --- | --- | --- | --- | ---: | ---: | ---: | ---: |
| normal | `esp32:esp32:esp32s3` | `a59d39f138aa` | pass | 726,231 | 80,681 | +1,024 | +297 |
| slideshow | `esp32:esp32:esp32s3` | `6510b10fb7e7` | pass | 732,119 | 81,009 | +1,055 | +297 |
| player | `esp32:esp32:esp32s3` | `e7b9ff4658d6` | pass | 1,363,149 | 95,498 | +0 | +41 |
| learn | `esp32:esp32:esp32s3` | `a2c93b554e87` | pass | 383,416 | 74,312 | −229,694 | −962 |
| normal | `esp32:esp32:esp32` | `a59d39f138aa` | pass | 623,350 | 28,652 | +195 | +21 |
| slideshow | `esp32:esp32:esp32` | `6510b10fb7e7` | pass | 630,149 | 28,846 | +225 | +20 |
| player | `esp32:esp32:esp32` | `e7b9ff4658d6` | pass | 1,289,748 | 43,018 | +0 | +123 |
| no-ir | `esp32:esp32:esp32` | `401d7057dea5` | pass | 603,791 | 27,576 | +0 | +0 |
| normal | `arduino:avr:uno` | `a59d39f138aa` | pass | 9,001 | 999 | +236 | +14 |
| normal | `arduino:megaavr:nona4809` | `a59d39f138aa` | pass | 10,117 | 1,475 | +235 | +11 |
| normal | `esp8266:esp8266:nodemcuv2` | `a59d39f138aa` | pass | 271,155 | 29,133 | +194 | +21 |
| normal | `teensy:avr:teensy41` | `a59d39f138aa` | pass | 74,752 | 83,292 | +0 | +0 |
| normal | `STMicroelectronics:stm32:blackpill_f411ce` | `a59d39f138aa` | pass | 35,717 | 5,222 | +133 | +20 |
| normal | `rp2040:rp2040:rpipico` | `a59d39f138aa` | **fail** (as before) | — | — | | |
| normal | `arduino:renesas_uno:unor4wifi` | `a59d39f138aa` | **fail** (as before) | — | — | | |
| normal | `adafruit:samd:adafruit_feather_m0` | `a59d39f138aa` | **fail** (as before) | — | — | | |
| no-ir | `adafruit:samd:adafruit_feather_m0` | `401d7057dea5` | **fail** (as before) | — | — | | |

Deltas are against each leg's previous fbuild 2.5.26 report. `no-ir`, with an
unchanged source, is byte-identical. The `learn` sketch is 229,694 bytes
smaller. The display record's `isolated-tft`, whose Arduino CLI build did not
change, shrank by a similar 230,041 bytes on fbuild 2.5.37, so the drop is
almost certainly fbuild's.

### STM32 on Arduino CLI, 8 October 2026

The app names STM32 boards by their PlatformIO ids, which STM32duino does not
have. `_arduino_fqbn` in `backend/toolchain.py` now hands arduino-cli the
series board and chip instead, from `_PIO_BOARDS`, so
`STMicroelectronics:stm32:blackpill_f411ce` builds as
`STMicroelectronics:stm32:GenF4:pnum=BLACKPILL_F411CE`. The leg runs in
`compile-matrix.py` (`--only @stm32`).

| Fixture | Target (FQBN) | Core | Source SHA-256 | Result | Flash | RAM |
| --- | --- | --- | --- | --- | ---: | ---: |
| normal | `STMicroelectronics:stm32:blackpill_f411ce` | 2.12.0 | `a59d39f138aa` | pass | 25,428 / 524,288 (4%) | 3,716 / 131,072 (2%) |

Toolchain: arduino-cli 1.5.1. The same source is 35,717 bytes of flash on
fbuild 2.5.37, which builds a different core release.

### Mbed Nano boards on Arduino CLI, 8 October 2026

Studio offers two boards on Arduino's Mbed core, the Nano 33 BLE and the Nano
RP2040 Connect. With `arduino:mbed_nano` 4.6.0 installed, neither builds the
IR fixture, and neither builds `no-ir` either: both stop inside FastLED 3.10.5
before reaching any IR code.

| Fixture | Target (FQBN) | Result | First error |
| --- | --- | --- | --- |
| normal, no-ir | `arduino:mbed_nano:nano33ble` | **fail** | `clockless_arm_nrf52.h:119`: `'configMAX_SYSCALL_INTERRUPT_PRIORITY' was not declared` |
| normal, no-ir | `arduino:mbed_nano:nanorp2040connect` | **fail** | `clockless_rp_pio_parallel.h:182`: no declaration of `gpio_init` |

FastLED's nRF52 driver is written against the Adafruit nRF52 core: it takes
an interrupt priority from that core's FreeRTOS configuration and uses nrfx
calls newer than the SDK 15 copy the Mbed core ships. Defining the missing
priority in the sketch only moves the failure to the next missing names
(`nrf_gpiote_event_t`, `nrf_timer_cc_set`), and the sketch's defines do not
reach FastLED's own compilation units anyway. The RP2040 driver likewise
expects the Pico SDK's GPIO API, which the Mbed core does not expose to it.
Neither is something a generated sketch can work around; both need FastLED
to support the Mbed core. Both boards were withdrawn from Studio the same day,
their Blender assets deleted, and IR validation now refuses `mbed_nano`.

### Arduino Due on Arduino CLI, 8 October 2026

Studio offered the Arduino Due on Arduino's SAM core. With `arduino:sam` 1.6.12
installed, the `no-ir` fixture fails inside FastLED 3.10.5 before reaching any
Studio code. IR itself was never in question: Arduino-IRremote 4.7.1 does not
declare `sam`, so validation already refused IR there.

| Fixture | Target (FQBN) | Compiler | Source SHA-256 | Result | Flash |
| --- | --- | --- | --- | --- | ---: |
| no-ir | `arduino:sam:arduino_due_x` | GCC 4.8.3-2014q1 (the core's own) | `401d7057dea5` | **fail** | — |
| no-ir | `arduino:sam:arduino_due_x` | GCC 7-2017q4, by `--build-property compiler.path=` | `401d7057dea5` | pass | 34,616 / 524,288 (6%) |

Toolchain: arduino-cli 1.5.1. The core's compiler stops with eight errors, the
first in `fl/stl/type_traits.h:967`: FastLED calls the `__is_trivially_copyable`
builtin, which GCC 4.8 lacks, and `fl/stl/align.h` asks it to align to a
dependent type, which it cannot evaluate. FastLED's own source files go through
the same compiler, so a generated sketch cannot work around it. Pointing the
core at the GCC 7-2017q4 that ships with the UNO R4 core
(`arduino:renesas_uno` 1.6.0) built the same source with no errors or warnings,
twice from an empty build folder. That compiler is not part of the SAM core,
the core's own prebuilt library was compiled with GCC 4.8.3, and the result was
never run on a board. The Due was withdrawn from Studio the same day: the board
importer skips its asset (`WITHDRAWN_PROFILES` in
`scripts/assets/import-board-assets.py`).

### ESP32-S3 capture, 3 October 2026

S3 now captures the demodulated signal with native RMT and feeds the pinned
IRremote decoders. These builds use arduino-cli 1.5.1 with Arduino-ESP32
3.3.11 and FastLED 3.10.5, or fbuild 2.5.26 with vendored FastLED 3.10.4.
Both engines use IRremote 4.7.1 (`498dc591` under fbuild). The native capture
API requires Arduino-ESP32 3.x / ESP-IDF 5 or newer.

Source hashes: `normal` `30143483`, `slideshow` `5d5dd6ce`, `player`
`6a43eab2`, `learn` `dfeed856`. The `no-ir` fixture remains `401d7057`.

| Fixture | Target (FQBN) | Engine | Result | Flash | RAM |
| --- | --- | --- | --- | --- | --- |
| normal | `esp32:esp32:esp32s3` | arduino-cli | pass | 439,051 | 27,852 |
| normal | `esp32:esp32:esp32s3` | fbuild | pass | 725,207 | 80,384 |
| slideshow | `esp32:esp32:esp32s3` | arduino-cli | pass | 443,755 | 27,932 |
| slideshow | `esp32:esp32:esp32s3` | fbuild | pass | 731,064 | 80,712 |
| player | `esp32:esp32:esp32s3` | arduino-cli | pass | 1,085,259 | 43,300 |
| player | `esp32:esp32:esp32s3` | fbuild | pass | 1,363,149 | 95,457 |
| learn | `esp32:esp32:esp32s3` | arduino-cli | pass | 316,273 | 22,728 |
| learn | `esp32:esp32:esp32s3` | fbuild | pass | 613,110 | 75,274 |
| normal (timer-path regression) | `esp32:esp32:esp32` | arduino-cli | pass | 406,471 | 28,732 |

Use the same reproduction commands above with `--fqbn esp32:esp32:esp32s3`
and `--tag esp32s3-rmt`, substituting each fixture name. The emitted C++
capture adapter also has a native harness covering tick conversion, repeat
gaps measured at capture time, maximum-length 48-bit frames with leading
idle, and re-arming after empty, malformed, or truncated captures. This
evidence does not replace receiver/remote testing on a physical board.

### Matrix, 22–23 September 2026

Toolchains: arduino-cli 1.5.1 and fbuild 2.5.26. Both engines used IRremote
4.7.1: arduino-cli from its library install, fbuild from its vendored `v4.7.1`
checkout (`498dc591`). FastLED 3.10.5 was used under arduino-cli.

Source hashes: `normal` `aaf9974c`, `slideshow` `1cc80143`, `player`
`fc892707`, `no-ir` `401d7057`.

| Fixture | Target (FQBN) | Engine | Result | Flash | RAM |
| --- | --- | --- | --- | --- | --- |
| normal | `esp32:esp32:esp32` (core 3.3.11) | arduino-cli | pass | 406,407 | 28,732 |
| normal | `esp32:esp32:esp32` | fbuild | pass | 623,155 | 28,631 |
| slideshow | `esp32:esp32:esp32` | arduino-cli | pass | 412,291 | 28,928 |
| slideshow | `esp32:esp32:esp32` | fbuild | pass | 629,924 | 28,826 |
| player | `esp32:esp32:esp32` | arduino-cli | pass | 1,094,367 | 45,712 |
| player | `esp32:esp32:esp32` | fbuild | pass | 1,289,748 | 42,895 |
| no-ir | `esp32:esp32:esp32` | arduino-cli | pass | 391,091 | 27,668 |
| no-ir | `esp32:esp32:esp32` | fbuild | pass | 603,791 | 27,576 |
| normal | `arduino:avr:uno` (1.8.8) | arduino-cli | pass | 8,744 | 978 |
| normal | `arduino:avr:uno` | fbuild | pass | 8,765 | 985 |
| normal | `arduino:megaavr:nona4809` (1.8.8) | arduino-cli | pass | 9,930 | 1,461 |
| normal | `arduino:megaavr:nona4809` | fbuild | pass | 9,882 | 1,464 |
| normal | `esp8266:esp8266:nodemcuv2` (3.1.2) | arduino-cli | pass | 241,520 | 29,984 |
| normal | `esp8266:esp8266:nodemcuv2` | fbuild | pass | 270,961 | 29,112 |
| normal | `rp2040:rp2040:rpipico` (6.1.0) | arduino-cli | pass | 71,308 | 11,328 |
| normal | `rp2040:rp2040:rpipico` | fbuild | **fail** (fbuild boot2, see below) | — | — |
| normal | `arduino:renesas_uno:unor4wifi` (1.6.0) | arduino-cli | pass | 59,056 | 8,592 |
| normal | `adafruit:samd:adafruit_feather_m0` (1.7.17) | arduino-cli | pass | 53,568 | not reported |
| normal | `teensy:avr:teensy41` (1.62.0) | arduino-cli | pass | not reported | not reported |
| normal | `teensy:avr:teensy41` | fbuild | pass | 74,752 | 83,292 |
| normal | `STMicroelectronics:stm32:blackpill_f411ce` | fbuild | pass | 35,584 | 5,202 |
| normal | `STMicroelectronics:stm32:blackpill_f411ce` | arduino-cli | not buildable then (no `pnum`; passes since 8 October, see below) | — | — |
| normal | `arduino:renesas_uno:unor4wifi` | fbuild | **fail** (fbuild's Renesas core, see below) | — | — |
| normal | `adafruit:samd:adafruit_feather_m0` | fbuild | **fail** (SAMD21 unsupported under fbuild, see below) | — | — |
| no-ir | `adafruit:samd:adafruit_feather_m0` | fbuild | **fail** (same, without IR) | — | — |

On classic ESP32, the IR receiver adds 15,316 bytes of flash and 1,064 bytes of
RAM under arduino-cli (`normal` minus `no-ir`). Part of that difference is the
Trigger and Step Value the IR graph also carries.

### Findings

- **IRremote must be included before `Audio.h`.** ESP32-audioI2S declares `using namespace std` in its public header. After that, IRremote 4.7.1's global `void_t` alias collides with `std::void_t`, and its `has_ull_print` specialization becomes ambiguous. The player generator emits graph includes ahead of `Audio.h` (`5724bfc8`), and `irRemoteGenerators.test.ts` asserts that order. No upstream library is patched.
- **fbuild 2.5.26 failed three families**, each reported upstream: RP2040 stopped assembling the core's `boot2_w25q080_2_padded_checksum.S` (`macro names must be identifiers`); the Renesas core 1.2.2 omits `<cstring>` in `api/IPAddress.cpp`; SAMD21 lacks `ARDUINO_ARCH_SAMD` and then fails to link (`multiple definition of 'EIC_Handler'`). The 2.5.37 and 2.5.44 rechecks above give the current state.

### Outstanding

- The fbuild legs for RP2040, Renesas and SAMD21, each after its fbuild fix.

The architectures the pinned release declares that Studio offers no board on
(`mbed`, `mbed_nano`, `mbed_rp2040`, `riscv`, `nRF5`, `STM32F1`) are refused by
validation since 8 October 2026, so nothing is owed for them. On the evidence
above, `mbed` and `mbed_rp2040` would meet the same FastLED drivers as the Mbed
Nano boards, and FastLED 3.10.5 has no platform for the VEGA ARIES boards that
are IRremote's only `riscv` target.
