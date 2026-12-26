# Board node and hardware capability model

The Board node is the authority for the controller a build targets. This document is the built contract; open work is at the end.

## Boards and physical profiles

A project has one primary Board node (`board-root`) and may add more for a multi-controller build (see [multi-board design](../design/multi-board.md)). A board compiles the partition of the root graph that reaches its own parts (`src/build/boardPartition.ts`). Inside a partition there is exactly one Board, so every capability question below is asked per board.

The Board selects a physical profile, not merely an FQBN, because one FQBN can cover boards with different headers (classic ESP32 DevKits with 30 and 38 pins). The profile gives pin advice, rendering, memory facts and peripheral starting points, and carries one or more compatible FQBNs. The profile picker opens from the board in the Hardware workbench; the pinout button shows the reviewed header map and its confidence.

Hardware lives only in the root graph. Reads use root-graph selectors, writes target the root even while a pattern group is open, and a part can never be captured inside a reusable pattern. Creating a part takes starting pins from the profile. Changing profiles retargets Studio-owned assignments and remembers user-owned choices per board. Attachment to a board is the part's `boardId` property (absent means the primary board), not a graph edge, because the signal graph is shared design.

## What the Board owns

The Board owns values that one firmware image can apply only once:

- `profileId`: exact physical board, or `custom` for the project's own board;
- `customBoard` — that board's definition, retained while a stock board is
  selected;
- `brightness` — global FastLED master brightness;
- `overclock` — global clockless-chipset timing multiplier;
- `powerLimit`, `volts`, and `milliamps` — the controller-wide FastLED cap;
- `psramPolicy` and `psramMode` — render-buffer memory placement;
- `serialRoute` — Auto, Native USB, or UART bridge where the target supports
  USB CDC; and
- the Network group, `wifiHostname`, `useDhcp` and `staticIp` /
  `staticGateway` / `staticSubnet` / `staticDns` — the board's one network
  identity, which every network user on it (Art-Net, sACN, DDP, Web Remote,
  NTP, Frame Stream, internet radio, clock sync) joins with. Its Wi-Fi name
  and password are kept on this machine under the Board's id, never in the
  project (`src/state/peripherals/boardNetwork.ts`).

LED-output-local size, mapping, chipset, colour, routing, correction
and supersampling remain on each output.

## PSRAM policy

`Auto` is deliberately evidence-based. It enables external render buffers only
when the exact physical profile records both PSRAM capacity and its QSPI/OPI
interface. FQBN menu choices alone do not prove the selected module actually
contains PSRAM.

`On` and `Off` are explicit overrides. Legacy boolean saves are interpreted as
explicit choices. Fixed simulation state stays in internal RAM even when render
buffers move to PSRAM, and the upload capacity display explains that boundary.

## Internal-RAM budget

An exact physical profile may declare `internalRamBudgetBytes`: the conservative
share of internal SRAM available to graph-owned allocations after the board
core, networking stack, and generator libraries have taken their baseline. It
is intentionally not the chip's headline SRAM capacity, because
`estimateFirmwareRam` counts only design-owned LED, render, simulation,
palette, and display allocations.

Profiled classic ESP32 boards allow 96 KiB of those allocations and profiled ESP32-S3 boards 192 KiB. When an estimate exceeds the
selected profile's allowance, Graph Health reports an error and Upload and the
compile-capacity check are disabled before a toolchain build begins. The error
names the largest internal allocation category so the first useful reduction
is visible immediately. PSRAM-backed render and field buffers are excluded
from that internal contributor list.

Profiles with no declared allowance get an advisory warning only
(`advisoryRamBudget` in `src/build/ramBudgets.ts`): 60% of the chip's SRAM
when the chip is known, never more than 40,000 bytes, and 40,000 bytes for an
unknown chip. They may still run a compile-capacity check. This fallback is
deliberate: an unknown or custom board should not receive a guessed hard
ceiling.

## Serial route policy

USB routing is part project policy and part desk-local evidence:

- the Board stores `Auto`, `Native USB`, or `UART bridge`;
- the selected serial port remains deployment state; and
- the helper returns the port's VID/PID, manufacturer, product, interface,
  serial number, location, and hardware id without opening it.

Auto recognizes Espressif native USB and common CP210x, CH34x, FTDI, and
Prolific bridges. Unknown identities safely select the UART build. The resolved
route is shared by serial monitoring, RTC write-back, SD-show transfer, Live
Stream, and the build defines used for that upload.

## Profiled boards versus compile targets

The application maintains related but distinct catalogues:

- physical profiles carry renders, dimensions, header pins, safety information,
  memory, and peripheral starting points; and
- compile targets carry FQBN, core/platform, flash, PSRAM menu, and build-engine
  information.

The workbench chooses the physical profile. The Upload tab's Board/Port control
owns build engine, detected port, custom compile targets, and core updates. A
profile or target being present means Studio can describe or build for it; only
the beta support matrix records end-to-end hardware support.

## Project custom boards

A project may define one board of its own: Hardware → Family → **Custom
board**. Its versioned definition (`src/build/boards/customBoard.ts`) lives in the
Board node's `customBoard` property beside `profileId: 'custom'`, so it saves,
shares, imports and undoes with the project and needs no local catalogue. It
names a reviewed build template (`src/build/boards/customBoardTemplates.ts`), the
controller power method, the default I2C pair, and two ordered headers of
slots: GPIO (Arduino number, enabled), supply (voltage, direction), ground,
reset, reserved or unconnected, each with an optional printed label.

`selectedPhysicalBoardProfile` resolves the selection through
`resolveBoardSelection` (`boardProfiles.ts`), so every consumer sees the same
board. `resolveCustomBoard` (`src/build/boards/customBoardProfile.ts`) builds the
effective profile:

- **From the template:** FQBNs, target family, processor, memory, PSRAM mode
  and internal-RAM allowance — inherited assumptions about the equivalent
  module, stated as such.
- **From the definition only:** pins, labels, power pads and the schematic
  geometry. No render, indicator, integrated hardware, peripheral starting
  point or verification is inherited; confidence is `user-defined`.
- **Pin pool:** enabled, exposed GPIOs the module supports. Boot straps, UART0
  and native USB are cautions, never handed out automatically, and every chip
  pin the header does not offer is stated unavailable, so an empty or
  exhausted pool stays empty (`boardPinPolicy.ts`).
- **Identity:** the profile ID is `custom:<definition id>:<template>`. Layout
  and name edits keep it, so they move no part; changing the template is a
  board change and retargets as one.

An unresolved definition never falls back to another board. It blocks firmware
in the deploy gate and Graph Health, the workbench draws a repair placeholder,
and board-following retargeting waits until it is repaired. The one editor
(`CustomBoardEditor.tsx`) owns a local draft and applies it through
`graphStore.applyCustomBoard` as one undo step. Only app-placed I2C pins
follow a changed default pair; explicit choices stay and are reported.

The schematic is drawn from one geometry (`customBoardGeometry.ts`) by one SVG
renderer (`customBoardSvg.ts`) for the workbench, pinout, editor preview and
Build Diagram, where terminals and power stubs come from the same pads. The
electrical plan states the declared power method, plans no converter into a
user-declared input and leaves an unchosen method unresolved.

Rules for any change here:

- **Three identities stay separate:** the picker entry (`profileId: 'custom'`), the persistent definition (`customBoard`) and the stock build template. Never register a mutable global custom profile or put the definition in Upload's machine-local `customBoards`. A custom board and its stock reference never share `assignedPinsBoard` or `userPinsByBoard` entries.
- **Bounds:** 0 to 40 positions per side, at least one overall. Counts derive from the slot arrays. Labels render as escaped SVG text; never accept user SVG, URLs or compiler expressions.
- **Empty means empty:** a custom board's pin pool is always explicit (`boardHasExplicitPinPool`); an exhausted or empty pool never falls back to the chip table. GPIO 255 is the unwired sentinel, not a custom GPIO. Duplicate GPIO slots are rejected; repeated GND and supply pads are allowed.
- **Pins come from Arduino numbers, never aliases or row indices.** Aliases are display text. The default I2C pair comes from `defaultI2c`; fixed buses of the template are located by canonical Arduino number, and a missing required pad is reported rather than remapped.
- **Edits keep wiring:** removing an in-use GPIO keeps the assignment, reports it unresolved and blocks the affected build. A pad move changes only the affected wiring-completion fingerprint. A default I2C change previews and updates app-placed defaults atomically; explicit pin choices stay.
- **Power is declared, not inferred:** a label such as VIN claims no 5 V input, regulator or backfeed protection, and the plan never invents USB-C.
- **One geometry:** `customBoardGeometry.ts` yields pads and wire endpoints for the workbench, pinout, editor, Build Diagram, print and exports. Output is labelled "User-defined pinout, schematic", never manufacturer verified. The nominal footprint is schematic, not evidence of clearances.
- **Tests:** `customBoard.test.ts`, `customBoardPins.test.ts`, `customBoardPersistence.test.ts`, `customBoardFirmware.test.ts`, `customBoardDiagram.test.ts`, `CustomBoardEditor.test.tsx`. Normal, show and SD-player sketches for a 15/15 ESP32 and a 22/22 ESP32-S3 custom board compiled on 7 October 2026 ([compile record](../reports/compile/boards-and-links.md#custom-board-compile-checks)).
- **Open:** a real custom layout has not been compared with its documented pinout or bench-tested, so custom boards stay experimental in the [support matrix](../release/beta-support-matrix.md).
- **Later extensions:** several named custom boards and import/export, more target families, duplicate pads as one net, top/bottom headers, verified custom power paths, photographic artwork.

## Pin capability model

Where a profile contains reviewed GPIO data, pin pickers filter by the
connection's required capability: digital input, digital output, analog input,
or the appropriate bus role. They prefer free recommended header pins, expose
caution pins with their reason, and report conflicts across all root hardware.

Profiles without pin-safety data fall back to chip-level validation and say so
in the UI. This distinction avoids presenting an unreviewed pin map as exact
board knowledge.

## Deployment state

The project owns what travels with the design: physical profile, parts, GPIO assignments and controller policies. The Hardware pane's Upload tab (with its Output/Serial console) owns facts true only on this computer: helper availability, build engine, installed toolchain and core, selected port, compile-capacity result and job state.

## Capability sources

The Board and its profile give enough authority for:

- the `Audio` capability, which discovers microphone and PCM1802 line-in hardware plus the SD player's decoded-PCM tap, defaults to Microphone, and keeps all three kinds selectable with setup guidance when the provider is absent (PCM1802 capture is ESP32-S3 only, with left, right and stereo-downmix selection);
- the `Storage` capability, which resolves SD, onboard flash and USB providers from root hardware;
- output-capable and input-capable GPIO selection, with board-specific LED, INMP441, MAX98357A, SD SPI and default I2C assignments where reviewed;
- Wi-Fi and USB-CDC gating, flash/internal-RAM/PSRAM reporting, and board-aware validation, manifests and codegen.

## LED drivers

`src/build/ledDrivers.ts` records what each `BuildTargetFamily`'s LED
drivers can do, read from the pinned FastLED 3.10.10 sources it names. The
wire-time estimate, Graph Health and code generation read it; do not restate
these figures elsewhere. `ledDriverFacts(family, fqbn)` refines a family by
FQBN where one family covers different chips (Teensy 3.x versus 4.x, RP2040
versus RP2350).

| Family | Clockless default | SPI default | Outputs at once | RMT TX | FPU |
| --- | --- | --- | --- | --- | --- |
| ESP32 | RMT | I2S_SPI | 8 | 8 ch, 512 words, 64/block, shared with RX | yes |
| ESP32-S2 | RMT | per controller | 4 | 4 ch, 256 words, 64/block, shared with RX | no |
| ESP32-S3 | RMT | LCD_SPI | 4 | 4 ch, 192 words, 48/block | yes |
| ESP32-C3 | RMT | per controller | 2 | 2 ch, 96 words, 48/block | no |
| ESP32-C6 / H2 | PARLIO (`FLEX_IO, 0`) | per controller | 2 | 2 ch, 96 words, 48/block | no |
| Teensy 4.x | ObjectFLED | per controller | 16 | — | yes |
| Others (AVR, ESP8266, RP2040, SAMD, SAM, Teensy 3.x, Renesas, nRF52) | per-pin controller | per controller | 1 | — | per chip |

An RMT channel asks for 2 blocks with no network up and 3 with Wi-Fi,
Ethernet or Bluetooth up (`FASTLED_RMT_MEM_BLOCKS`,
`FASTLED_RMT_MEM_BLOCKS_NETWORK_MODE`). When the pool cannot hold every
channel at that rate FastLED drops to one block a channel, which is less
robust against network interrupts, and outputs beyond the channels that fit
are sent in turn by its worker pool. `rmtOutputsThatFit` counts the channels
that fit at the asked rate; on the ESP32 and S2 an IR receiver's RX memory
comes out of the same pool. RP2040 counts one output after another: FastLED's
consecutive-pin parallel PIO driver is opt-in.

`CHIPSET_WIRE` gives each offered chipset's bit period, bits per LED and
reset (clockless), or default clock and frame overhead (clocked: APA102 and
APA102HD 6 MHz, SK9822 and SK9822HD 12 MHz, HD107 and HD107HD 6 MHz, HD108
25 MHz, WS2801 1 MHz). `chipsetSendMicros` turns that
into one output's send time. 800 kHz RGB parts cost 30 µs an LED; RGBW parts
32 bits and WS2816 48 bits an LED.

A clocked chipset's LED output carries `dataRateMhz`, chosen from
`CLOCKED_DATA_RATES_MHZ` beside `CHIPSET_WIRE`: APA102 and APA102HD 1–24 MHz
(`apa102.h` defaults to 6 because long strips lose data at full speed), SK9822
and SK9822HD the same list around their 12 MHz default, HD107 and HD107HD
1–40 MHz, HD108
6–40 MHz (the maximum `hd108.h` states), WS2801 1–25 MHz (the datasheet
maximum). FastLED's own HD107 default differs by path (6 MHz through
`addLeds<HD107>`, 40 MHz on the ESP32 channel path), so the Studio defaults
HD107 to 6 MHz and always states its rate in the sketch (`statesDataRate`).
0, or a rate the chipset does not offer, means the default;
`effectiveDataRateMhz` resolves it, and a chipset change resets a rate the new
chipset does not offer, or the old chipset's default, to 0.
`fastledSetupCpp` emits a non-default rate as the `addLeds` template argument
`DATA_RATE_MHZ(n)` and nothing for the default, so default sketches are
unchanged. Rates are whole MHz because software-SPI platforms turn
`DATA_RATE_MHZ` into an integer CPU-cycle divider; ESP32 hardware SPI rounds
the rate down to a divider of its 80 MHz clock. `clockedRateFix` names the next
rate up for wire-time advice.

### Choosing the driver

The Board's `ledDriver` is `auto` (FastLED's choice above) or one of
`selectableLedDrivers(family, fqbn)`; the Board's select lists only those and
is hidden where there are none. A value the selected board does not offer is
`auto` everywhere it is read (`selectedLedDriver`), and a board change resets
it (`withLedDriverNormalized`). Each driver name belongs to one family, so a
name a new board accepts is the driver it named before. Experimental: built
from the FastLED sources, not bench-tested.

FastLED 3.10.10 keeps only portable `fl::Bus` selectors: each chip's parallel
engines sit behind `Bus::FLEX_IO` with an instance index, so the Board stores
the driver's name and `SelectableLedDriver` carries its `channelBus` and
`which`.

| Family | Offered (`ledDriver`) | Bus | At once | Takes | Traits header |
| --- | --- | --- | --- | --- | --- |
| ESP32-S3 | LCD_CLOCKLESS | `FLEX_IO, 0` | 16 | LCD_CAM | `lcd_spi/bus_traits.h` |
| ESP32-C6 / H2 | RMT (instead of PARLIO) | `RMT, 0` | 2 | RMT | `rmt/rmt_5/bus_traits.h` |

The classic ESP32 has no parallel clockless driver in 3.10.10: it removed
`FASTLED_ESP32_I2S`, which now only warns and leaves the LEDs on RMT, and its
I2S `FLEX_IO` slots declare `BusSupports` for SPI chipsets only (the clockless
engine is "ready for the swap" upstream). The S3's older I2S LCD_CAM driver is
a placeholder with no `BusTraits`. Neither is offered, and a saved `I2S` on
either board falls back to `auto`.

`withLedDriver` (`src/codegen/output/ledDriverCpp.ts`) applies the choice to
each generator's finished sketch. `FastLED.setExclusiveDriver<B, N>()` only
registers the driver above the platform default: a legacy
`addLeds<WS2812B, PIN>` controller binds RMT in its own constructor and
ignores it. So each clockless output is rebuilt on
`fl::TypedChannel<B, fl::ClocklessChipset, N>` with `ChannelOptions::mBus`
and `mBusWhich` set and added with `FastLED.add`; WS2816 and the clocked
chipsets keep `addLeds`. UART, clockless-over-SPI and BIT_BANG are not
offered: none sends a frame faster than the default.

Graph Health (`src/utils/ledDriverIssues.ts`) blocks a driver whose
peripheral is taken (LCD_CAM with a HUB75 panel on the S3), advises on
parallel lanes with different timings and on outputs the channel driver
cannot take, each with a fix back to `auto`. The parallel TFT panels are driven by GPIO writes, not
LCD_CAM, so they do not conflict. The wire-time estimate counts the chosen
driver's `parallelOutputs`, and `suggestParallelLedDriver` adds the LCD_CAM
fix when an S3 graph on `auto` has more clockless outputs than RMT sends at
once.

## Open work

Not shipped: timed-sequence authoring beyond the RTC/ScheduleTrigger tools, and a Raspberry Pi/Linux code-generation backend ([post-v1 plan, D-03](../plans/post-v1.md)). The two-view component contract is in [hardware model](hardware-model.md).
