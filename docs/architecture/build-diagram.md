# Build Diagram Architecture

The generated-wiring contract. Independent electrical verification is [HW-14](../../todo.md); its results are under [Independent Electrical Review](#independent-electrical-review). Pattern traps are in [hardware and the Build Diagram](../development/patterns/hardware-and-build-diagram.md).

## Purpose and product contract

Build Diagram turns the configured graph hardware into a beginner-readable wiring reference and shopping list. It is not a form for designing the electrical system.

- The graph owns hardware type, quantity, dimensions, chipset and GPIO. The only extra user input is the exact controller board.
- The app generates the supplies, distribution, fuses, conductors, connectors, injection feeds, logic conditioning, resistors and capacitors. It never asks what supply or wiring the user owns.
- A configured battery pack replaces the fixed DC source. Exact catalogue parts declare chemistry, pack-electronics functions, converter terminals and isolation; the diagram never infers them from names.
- A supported graph with a valid exact-board pin map yields a complete reference with no planning blockers. An invalid GPIO stays a blocker; generation never changes a firmware pin to make the drawing pass.
- Visibility, isolation and Done affect the view and progress only. Current-view exports may reflect visibility; complete-build exports always include every graph-derived item and supporting part.
- Unsupported graph hardware is reported and omitted, never wired speculatively.

## Data Ownership

- **Graph:** controller family, GPIO assignments, hardware nodes, LED chipset,
  pixel count, matrix dimensions, and firmware configuration.
- **Physical board profile:** exact connector positions, valid GPIO exposure,
  power-entry labels, and board confidence notes.
- **Build Profile:** exact-board selection plus view-only state such as item
  visibility and wiring progress. Legacy planning fields may still deserialize
  for backward compatibility but are not required inputs to generation.
- **Electrical plan:** derived recommendation recalculated from the graph,
  board profile, and versioned electrical rules. It is not editable source data.

### Persistence And Compatibility

Exact-board selection, visibility and Done state are saved per project.
Wiring-progress fingerprints remain tied to graph and board identity. Legacy
Build Profile planning fields may deserialize, but owned supplies, manual
injection, controller-power choices and installation facts are ignored by the
generated recommendation workflow. Derived electrical results are recalculated
rather than stored as a second editable source of truth.

## Readiness

Readiness measures completeness of the generated recommendation, not whether the user bought parts. Checks: graph hardware found, exact board matches the target family, every supported terminal has a route, GPIOs are valid with level shifting and series resistance included, and the power plan is complete. The build reference passes when exact board, signal plan and power plan all pass.

## Wiring Invariants

- External LED load current never travels through controller GPIO, USB,
  regulator, or development-board traces.
- Every LED output is powered from fused external distribution and shares a
  ground reference with the controller-side data circuit.
- The controller uses its own low-current USB-C power path in the generated
  reference unless a future reviewed board profile explicitly requires another
  topology.
- Every generated LED feed has positive and ground conductors, branch
  protection, and a stated conductor/connector minimum.
- Every external supply feeds both positive distribution and common ground.
- In a battery build, the protection board's protected negative is common
  ground. Only the protection board touches the cell negative. Pack positive
  lands on the cell-positive pad, and the fused protected positive becomes
  the `+BATT` source for converters and charging hardware.
- Every LED data route includes a 74AHCT125-class 3.3 V to 5 V conditioning
  stage and a 330 ohm series resistor for the current ESP32-S3/WS2812 scope.
- The level shifter has connected VCC, ground, and active-low enable terminals,
  and each chip gets a 0.1 µF ceramic bypass capacitor across its VCC and GND
  pins, listed in the parts list and the connection schedule and drawn under
  the chip as a schematic capacitor whose leads end in +5V and GND net
  symbols (a symbol, not a part render; it prints and exports with the sheet).
- A data route is per lane: an LED output split across data pins is one
  manifest item per lane, so each lane gets its own 330 ohm resistor, its own
  shifter channel and, past a chip's channels, its own further chip and bypass.
- Each LED data resistor sits after the 74AHCT125 output, next to the LED DIN terminal: a resistor beside the controller or shifter leaves the long cable unterminated. Every LED output card shows local GND and +5V net symbols for its panel power terminals; the fused feed routes stay in the power section.
- Every LED injection site includes a bulk electrolytic capacitor across its
  fused positive and ground. No separate ceramic is generated there: addressable
  LED strips and panels carry their own per-pixel decoupling.
- The wiring drawing labels each PSU zone with its recommended voltage, current,
  and wattage, its main fuse and its trunk gauge, all sized for full white.
  A configured FastLED current limit appears on its output card as a running
  limit only.
- Every I2S MEMS microphone route includes supply, ground, BCLK/SCK, WS and
  SD/DOUT, plus a ground symbol on the channel-select pad that picks the left
  slot. Each of those pads is found by the name its own module prints, because
  the three catalogued modules use three different silkscreen orders and print
  supply as `VDD` or `3V` and channel select as `L/R` or `SEL`.
- No line may stop near a part: generated wires terminate on visible terminals.

### Where a wire descends

Between the controller and the series resistors there is one right-hand descent
band, and every wire in it must own its vertical.

- **Bus wires** — LED data — rank first, from `RIGHT_CONTROLLER_LANE_X`. They
  stop above y~520, so they may hug the board past the USB block.
- **Control wires** — every peripheral module's signals — rank after them, and
  never nearer than `CONTROL_CORRIDOR_MIN_SLOT` (x=296). A control wire carries
  on down to the module lanes, straight through the USB block that ends at
  x=291, so the floor is clearance rather than tidiness.

Ranking control wires *after* the bus family is what keeps the two from sharing
a vertical. Interleaving both families by pin height, which the shared lane map
used to do, put a right-rail control pin sitting above every output pin in slot
0 and sent it down through the bus band.

Modules themselves all live in one wrapping peripheral row with their pads along
the bottom edge. A row's control lanes sit below it, ordered by pad x so no
climb crosses another lane's run, and deep enough to clear that row's own
stub captions — including the lower channel-select caption, which is charged
only to the rows that carry one.

## Generated Electrical Defaults

The current bounded WS2812-class rules use:

- 5 V nominal LED power.
- Uncapped full-white load per LED from `ledFullWhiteDraw`
  (`src/build/power/ledDraw.ts`) for injection count, conductor, connector,
  voltage-drop, and branch-fuse calculations: 60 mA for a 5 V RGB LED, 80 mA
  for RGBW, about 1 mA for a HUB75 pixel. The Board, Readiness and Checks
  (`estimatePowerLoad`) read the same figure, so every load agrees.
- 20% supply-current/wattage headroom.
- Hardware is sized to the user's supply, never to the firmware power cap.
  `supplyCeilingMa` gives each zone's hard ceiling; the main fuse, trunk, branch
  feeds and a converter's input side carry the lesser of full white and that
  ceiling, while the supply recommendation and feed count follow full white. The
  ceiling table, cap default, coverage wording, Checks cards and battery sizing
  are in the [power model](../design/power-model.md#sizing-to-the-users-supply).
- Recommended nameplate current rounds the headroom target up to whole amps
  through 10 A and to the next 10 A increment above that. It never rounds
  down.
- 60 pixels per metre when the graph has no physical density metadata.
- 500 mm one-way feed cable when no reviewed physical route is available.
- 5 A maximum design load for start/end feeds and 10 A maximum for centre
  feeds that split into no more than 5 A in either direction.
- 5% of the rail (0.25 V at 5 V) maximum calculated branch feed drop over the
  complete 500 mm one-way copper feed circuit; the same 5% bounds a converter's
  input feed. The allowance is a rule, not a per-project setting: Build Diagram is not a
  form, and the legacy `assumptions.allowedVoltageDropPercent` profile field
  deserializes but is ignored like every other legacy planning field.
- Fuse and wire are coordinated: a fuse carries its load at no more than 75%,
  and the wire is then sized to carry that fuse's standard rating, not just
  the load. Sizing the wire to the load alone could leave no standard fuse
  between the load's minimum and the wire's ampacity.
- Conductor ampacities come from one table, NFPA 70 (2023) Table 310.16,
  90 C copper, not more than three current-carrying conductors, 30 C ambient,
  covering 18 AWG to 2 AWG. Bundles derate in steps down to 50% from ten
  conductors, per 310.15(C)(1). Trunk and branch are judged on this one basis.
- Approximately 100 A maximum recommended capacity per PSU group.
  Injection branches and modest data routes share one PSU while their full-white
  loads fit; larger builds are split into separately fused positive-power
  zones with common signal ground and no paralleled PSU positive outputs.
- Every PSU group has a main fuse at the supply positive and a trunk to its
  fuse blocks, 500 mm one way with its own 0.1 V drop allowance, both sized
  for the group's full-white branch load. Main fuses are bolt-down (MIDI/ANL
  class) ratings up to 150 A; a group whose fuse no listed conductor carries
  is unresolved rather than drawn.
- Reviewed conductor, connector, voltage-drop, derating, and fuse tables for
  each feed and trunk.

These values produce conservative protection and a full-white supply
recommendation from the information the graph can know. They are stated in
the UI and exports rather than presented as questions to a beginner.

## Board Confidence

- **Manufacturer verified:** official pinout and board documentation reviewed.
- **Pinout verified:** header map reviewed; board-level caveats remain visible.
- **Visual match only:** no controller wiring may be generated.

Board-specific facts a future change must keep:

- Generic ESP32-S3 N16R8 44-pin dual USB-C: pinout verified, power-entry label `5VIN`, GPIO35-37 unavailable (octal PSRAM). Unverified USB backfeed shows as a note.
- Arduino Nano ESP32 has no 5 V input: VIN takes 6 to 21 V (`inputVoltage`), so the plan refuses a 5 V controller converter and keeps USB power.
- Pico W power input is VSYS (Schottky-isolated from USB); the D1 Mini's 5V pin is USB VBUS with no diode.
- WT32-ETH01 has no USB (`hasUsb: false`, no USB point). The sheet draws a "5 V supply into 5V, no USB" block, and a controller converter lands on the 5V pad without the backfeed warning.
- ESP32 DevKit v1 30-pin (ESP-32D) is offered for both FQBNs that map to that silicon (`esp32:esp32:esp32doit-devkit-v1`, `esp32:esp32:esp32`), never for an S3 project. GPIO0 is absent on purpose (BOOT is its only connection).
- Boards drawing their own render with wires on measured pads: ESP32-C6-DevKitC-1, LOLIN D1 Mini, Pico W, Teensy 4.1, ESP32-C3 Super Mini.

## Viewport And Export Contract

The user opens the **Build Diagram** tab, confirms the exact controller board
if needed, inspects the generated diagram, connections and BOM, then exports
the current view or complete build reference. Hiding, isolating or marking
hardware Done changes only the view or assembly progress. These actions use
icons with accessible names, and the copy explains the recommended wiring.

- Target authoring size: `1440x900`; supported minimum: `1280x720`.
- Left panel: generic controller-family outline, horizontal reviewed-pinout
  picker, compact graph-hardware action rows, and power summary.
- Centre: generated wiring diagram in a non-scrolling viewport, with left-drag
  panning from any non-interactive sheet artwork or surrounding canvas and
  cursor-centred wheel or trackpad-pinch zoom. Selectable hardware keeps its
  primary-button click gesture.
- Right panel: idle on first load, then exact-board notes, generated readiness,
  connections, BOM, and export controls after a board or hardware selection.
- Panels scroll independently and the diagram remains the priority below the
  target width.
- SVG, print/PDF, Connections CSV, and BOM CSV outputs carry the ruleset version
  and generated readiness state.

## Verification

Unit coverage: graph-derived load, supply and feed recommendations for small and large matrices. Component coverage: physical wires by circuit ID (both ends of every fuse, independent PSU rails kept apart), complete button/potentiometer/encoder wiring, exact-board-only input with invalid-GPIO blocking, visibility/isolation/persistence/export scope, and panel layout. Passing tests do not qualify physical wiring; the independent review below owns formula, table and wording verification.

## Independent Electrical Review

HW-14 is a source review of the generated guidance, not a gate on development. Pass 1 (October 2026, ruleset `build-rules-2026.08.11-v4`) covered the fixed-supply WS2812 5 V path. Pass 2 (October 2026, ruleset `build-rules-2026.10.13-v8`) covered per-supply main fuse and trunk, the NEC 310.16 table, bolt-down fuse classes with interrupt checks, battery packs, buck and isolated rail converters, source-window and bonding rules, and the PD trigger. Neither found a blocking electrical safety issue. Dispositions:

| Caution | Disposition |
| --- | --- |
| Branch drop 0.4 V (8%) | Branches use the fixed 5% rule. The review's per-project setting is declined: Build Diagram is not a form. |
| Wire table with 20 AWG at 15 A | Fixed before review: NEC 310.16 at 90 C, no 20 AWG row (18 AWG carries 14 A). |
| Default 60 LEDs/m and 500 mm feed | Kept; both are listed assumptions the user must check against real length and density. |
| 10 A centre feeds versus strip copper | User caution. The feed wire is sized for it and the injection count splits dense or long runs. |
| 6.3 V capacitor on 5 V | Kept (Panasonic EEUFR0J102B); 10 V would add margin, not safety. |
| Connector ratings | Stepped list at 75% loading; the user matches the physical connector to the stated minimum. |
| Battery short-circuit current from catalogue data | The cell type requires an internal resistance. A cell that cannot yield one raises a warning that the interrupt rating was not checked. An optimistic figure stays a catalogue-review item. |
| Isolated converter bonding | Field wiring is the user's; the output -V bond and FG sentences surface it. |
| Trunk plus branch drop (about 0.35 V on 5 V) | Accepted: the trunk is short and its 0.1 V allowance is stated separately. |

Neither pass replaces professional review of a specific installation. The battery, converter and PD-trigger families leave experimental only when their [bench backlog](../plans/bench-backlog.md) rows hold evidence and the [support matrix](../release/beta-support-matrix.md) says so.

## Current Scope

- Exact board profiles from `BOARD_PROFILES` (`src/build/boards/boardProfiles.ts`).
- WS2812-class strips and matrices, I2S MEMS microphones, buttons, potentiometers and encoders, plus the peripherals in the [hardware model](hardware-model.md).
- One conditioned data route per supported `MatrixOutput`: four routes use the four channels of one 74AHCT125, and later routes add chips in groups of four.
- Experimental lithium battery sources (series/parallel packs, protection, balancing, charging, regulated 5 V, catalogue converter terminals, runtime and fuse interrupt checks).
- One diagram per board: the active board's partition, chosen with the board selector strip. Printed sheets carry the board label. Grounds bonded between boards are the user's wiring ([multi-board](../design/multi-board.md)).

Exports are a low-voltage design-assistance reference. Check them against exact component datasheets and local requirements.
