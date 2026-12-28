# Hardware expansion roadmap

Status: **candidate roadmap, not an implementation promise**

The next physical hardware that would make Design Studio more useful for
complete LED installations. It favours control, power integrity, monitoring and
long cable runs over arbitrary Arduino breakouts. A part listed here is not
supported until its module, firmware path and physical build pass the normal
evidence gates. What is supported today, and at what level, is in the [support
matrix](../release/beta-support-matrix.md); bench rows are in the [bench
backlog](bench-backlog.md). How parts are described and delivered is in the
[parts library](../design/parts-library.md).

The original P0 families are all in the app and experimental with bench rows
open: logic-level MOSFET switching, INA219/INA226 monitors, the MAX485 DMX
transceiver, IR receivers, LD2410 presence, BH1750 light, TTP223 touch, W5500
Ethernet, the NLED differential pixel-data pair and LM2596/SD-100 converters,
followed by environment, distance, motion, joystick, keypad, fan, DFPlayer,
buzzer, PCA9685, ULN2803A, SSR, contactor, battery and eFuse parts. The
[power model](../design/power-model.md) covers batteries, converters and mains
banks.

## Selection rules

- Add an exact, source-backed module rather than a generic picture standing in
  for incompatible supplier variants.
- Prefer hardware that creates a useful graph signal, safely drives a load, or
  explains a real Build Diagram connection.
- Keep electrical role and graph role separate. A buck belongs in the power
  plan; a light sensor in the signal graph; a MOSFET module can be in both.
- Do not claim support from code generation alone. Compile evidence and a
  recorded bench run are separate requirements.
- Mains switching, batteries and high-current distribution are power-model
  work: each extends the electrical plan and the Build Diagram, ships
  experimental, and gets the HW-14 review afterwards.

## Definition of done for each addition

A part is not complete when its picture appears in the shelf. Cover what its
role uses:

1. A source-backed Blender package: editable `.blend`, final transparent render,
   `part.json` and `Sources.md`. Header holes are unpopulated plated holes by
   default; onboard jumpers stay fitted when that is the reference board's normal
   state. Every unpopulated through-hole is a real hole the render shows the
   background through (`through_holes.py` in the asset workspace drills and
   checks each).
2. Catalogue import with exact dimensions, pin labels, voltage and current facts
   and safety notes.
3. Shelf entry, inspector fields, GPIO and bus requirements, pin allocation and
   board-retarget behaviour.
4. A graph node only when the part carries a signal. Power-only fixtures stay in
   Hardware and the Build Diagram.
5. Preview and firmware parity for every claimed signal or output.
6. Hardware manifest, Build Diagram geometry, connection list and parts list.
7. Graph Health diagnostics for incompatible boards, voltage domains, missing
   support parts and unsafe or incomplete wiring.
8. Help content, generated node-reference assets, registry and codegen tests,
   compile evidence and a recorded physical bench run.

## Next candidates

A desk survey of 2026-11-30 (the WLED compatible-controllers list, QuinLED,
Adafruit's guides, Make: "Best Boards for LEDs in 2026" and the pinned FastLED
sources). Every row ships experimental until its bench row passes. "Data only"
means a part manifest and importer render, publishable without an app release.

| Hardware | Work | Why |
| --- | --- | --- |
| APA102 / SK9822 5 V strips, 60 and 144 LEDs/m | Data only, once a stamped product shows a clock pin through the Build Diagram | The second FastLED family. `APA102`, `SK9822` and `HD107` (each with its HD controller) are in `CHIPSET_OPTIONS` and `ledHardwareCpp.ts` emits the clock pin, but no product uses it. |
| QuinLED Dig-Next-2 | Render, profile, and its microphone as fitted board hardware | ESP32 (8 MB flash, 2 MB PSRAM), two level-shifted outputs, 5-48 V, fused and relayed channels, built-in mic. |
| Adafruit Sparkle Motion and Mini renders; Sparkle Motion Stick profile and render | Renders for two existing profiles; one new profile | The two profiles draw the generic schematic. The full board's I2S mic and IR receiver are fitted hardware. |
| Waveshare ESP32-S3-Matrix | Profile, render, an 8x8 LED output and QMI8658 IMU as fitted board hardware | Needs `integratedBoardHardware.ts`, which only covers the CYD panel, to materialise an LED output. |
| Adafruit Feather RP2040 SCORPIO; Pimoroni Plasma 2040 or 2350 W | Profile and render each; depends on the Pico-family build path | Eight and two level-shifted PIO outputs. |
| SK6822 / APA106 (through-hole), other closed-list chipsets | Code: `CHIPSET_OPTIONS` entries, then product parts | Each has a FastLED controller class. |
| QuinLED Dig-Octa Brainboard-32-8L | Profile, render, Ethernet as a board fact | Eight outputs, Ethernet and micro-SD. Larger job: after Dig-Next-2. |
| Digital and analog sensor parts, native-touch electrode, DMX fixture parts, expander and ADC modules | Data only | The types exist; the library has no part for several of them. Each needs a source-checked part and, where it has a body, assets. |
| Parts for generic button, pot and encoder modules | Manifests replacing hard-coded pictures | See [parts library open work](../design/parts-library.md#open-work). |

## Hardware that needs an app release

The online library adds parts of a type, chip and size the installed app already
drives (`src/build/parts/partTypes.ts`). Everything below needs code first, so it
ships in an app release and not as a library part. This is the one list of such
hardware; being on it is not a promise to build it.

| Hardware | What the app lacks |
| --- | --- |
| **LEDs** | |
| APA102, SK9822, HD107 strips | The sketch drives them, but the Build Diagram does not plan clocked strips (`PLANNED_ONE_WIRE_CHIPSETS` in `src/build/power/ledRail.ts`). |
| WS2816 and SM16824E strips | Driven by the sketch; their wiring is not reviewed, so the Build Diagram does not plan them. |
| SK6822, APA106 | A chipset entry. FastLED has a controller class for each. |
| WS2805 RGBCCT strips | Five channels a pixel; no FastLED class. |
| GS8208, TM1814, UCS2904, FW1906 | No FastLED support. |
| UCS7604 | In FastLED master; not checked against the pinned release. |
| HUB75 panels over 64 pixels a side, or not 1/16 or 1/32 scan | `ledOutputBlock.ts` and the `scan` field stop there. |
| **Sensors** | |
| Colour (TCS34725), gesture (APDS-9960), thermal camera (AMG8833) | A part type each. |
| Load cell, heart rate, GPS, RFID | A part type each. |
| LD2450 radar | A part type; it does not share the LD2410 frame. |
| Analog and PDM microphones, MSGEQ7 | A capture path; FastLED audio needs I2S. |
| **Outputs, displays and links** | |
| Servo, stepper | A part type each. |
| ULN2003A | The Darlington node is fixed at eight channels; this chip has seven. |
| HT16K33 8-digit and 14-segment boards | The driver covers the four-digit, 7-segment board only. |
| CAN, LoRa, nRF24, other UART serial devices | A part type each. |
| USB and BLE MIDI | A part type; MIDI input is DIN only. |
| **Controllers** | |
| Any new board, including those under [next candidates](#next-candidates) | Boards are profiles built into the app, never library parts. |
| HUB75 on MatrixPortal M4 | HUB75 output is ESP32-only ([HUB75 output](../design/hub75-output.md)); it needs a SAMD51 driver and the board's fixed pins. |

**Not planned even with a release**

- Gledopto and Athom controllers: no verified GPIO map found.
- Pixelblaze: closed firmware; it does not run Arduino sketches.

## Controller profiles

New boards arrive as exact measured profiles with pin maps, not broad compile
families. A profile is done when it is authored from the maker's documents and
the Build Diagram draws its render with every wire on a measured pad. Board
render gates (`src/build/boards/__tests__/boardRenderGates.test.ts`) enforce
this: the `UNMEASURED`, `LABELS_DISAGREE` and similar exception lists only
shrink, and an entry no longer needed fails the test.

Every authored profile with a render draws it on measured pads. The Sparkle
Motion and Mini have no render, and the MatrixPortal M4 is still a generated map.

Known render gaps, awaiting a published figure or a board in hand:

- nRF52840 DK: Nordic publishes no dimensioned drawing, so the outline
  (63.5 x 132 mm), header position and mounting holes are measured on its
  pinout diagram. The authored profile still says 63.5 x 101.6 mm.
- ESP32-2432S028R (CYD): connectors are placed from a photograph; the USB socket
  is drawn centred and the buttons are not where the real board has them.
- Board pictures draw USB-C on every board (the model rebuild's connector rule);
  profiles whose real board has Micro-USB or USB-B say so in a caveat.
- ESP32-C6 and H2 Super Mini interior pads are read from photographs to a few
  tenths of a millimetre.
- The Zero's picture shows one socket for two.

The gates are described in the [hardware and Build Diagram
patterns](../development/patterns/hardware-and-build-diagram.md) and the import
rules in the [asset import contract](../development/hardware-asset-import.md).
The board generators (`board_family_generator_v2.py`) refuse rails or holes with
no `rail_source`, and `import-board-assets.py` runs `measure-board-holes.py`
itself. Model only from published dimensions, drawings, pinouts and
photographs, never from vendor CAD or board files.
