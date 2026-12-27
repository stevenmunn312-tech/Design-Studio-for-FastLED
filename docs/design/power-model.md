# Power model: supplies, converters, batteries and switched banks

How the Build Diagram electrical plan models power sources and protection
beyond a plain 5 V supply. Everything here is Build Diagram guidance: it adds
no graph signal and no firmware, ships experimental in the [support
matrix](../release/beta-support-matrix.md), and needs no compile. The general
sizing rules (fuse and wire tables, headroom, voltage drop, the supply
coverage wording) are in the [Build Diagram
contract](../architecture/build-diagram.md#generated-electrical-defaults); the
node model is in [hardware nodes](../architecture/hardware-model.md). The
independent electrical review (HW-14) checks the generated guidance; it does
not gate development.

Code: `src/build/power/` (`electricalPlan.ts`, `supplyCeiling.ts`,
`powerCap.ts`, `batteryPlan.ts`, `mainsBanks.ts`, `ledRailSource.ts`,
`protectedSwitchPlan.ts`, `pwmLoadPlan.ts`).

## Sizing to the user's supply

People build with the supply they own. A 5 A supply on a 10 A full-white load
does not settle at 5 A: it hiccups, sags or overheats. So the supply is the
basis, and wiring stays safe even if the firmware cap is cleared or never
flashed.

| Source | Hard current ceiling | Hardware sized to |
| --- | --- | --- |
| Mains PSU the user enters (`PowerSupply` node, custom `voltage` and `ratedCurrentA`) | Its rating | The rating, or full white if lower |
| Converter whose part states `outputCurrentLimit: 'fixed'` (LM2596, Mean Well SD-100) | Its rating | The rating |
| Battery direct, or a converter with limit `none` (plain boost, pack output) | None | Full white |
| Adjustable converter (`outputCurrentLimit: 'adjustable'`) | None until a current setting exists | Full white |
| No supply entered | None known | Full white, and a recommendation |

- `supplyCeilingMa(zone)` returns the ceiling; `sizingCurrentMa = min(fullWhite,
  ceiling)`. Main fuse, trunk, branch feeds and a converter's input side all
  read it. Feed counts and per-feed limits still follow full white (they bound
  the strip's copper).
- The firmware cap defaults to `min(full white, 0.85 x supplies - controllerDraw)`,
  rounded down to 50 mA (`powerCap.ts`, `CONTROLLER_DRAW_MA` per board family,
  peak radio transmit draw). Only supplies at the LEDs' voltage count. With
  several supplies the cap stays one global figure (FastLED's model) and cannot
  protect any one supply. The cap never sizes hardware.
- The cap is the LEDs' own budget, so sketches tell FastLED 3.10.10 to charge no
  controller draw to it (`powerLimitCpp.ts`). FastLED does charge 5 mW of idle draw
  per LED, and keeps every LED off when the cap is no higher than that sum; Checks
  warns about such a cap.
- Fuses keep the 75% continuous-loading rule. A fuse sits at the battery
  positive in every battery case.
- With several supplies each should cover its own segment at full white. A
  supply below its segment is **advice**, not a blocker: the wiring is still
  sized to that supply, so exports are not held.
- One load figure: `ledFullWhiteDraw` (`ledDraw.ts`) feeds both
  `estimatePowerLoad` and `calculateElectricalPlan`.
- The "which supply do you have" prompt appears from 5 A of full white, not when
  any power-path part is on the bench, and `supplyPromptDismissed` hides it for
  the project. All supply cards are warnings with fixes; none holds an upload.
- A supply whose voltage differs from the LED rail it powers blocks. Within 10% of the rail it is
  that rail (`supplyFeedsRail`, `build/power/ledRail.ts`: the WS2812B datasheet's 4.5 to 5.5 V),
  so a supply labelled 5.1 V feeds 5 V LEDs and sizes their cap.
- `ELECTRICAL_RULESET_VERSION` is bumped when a rule changes plan output.
- A Power Supply the user entered is one zone whatever it carries; only a
  recommended supply is packed to about 100 A.
- Every surface says the same three things through `supplyCoverageSentences`:
  "Full white needs 15.4 A. Your 5 A supply allows about 25% brightness. Wired
  for a 5 V 5 A supply." With no supply entered they show the suggested supply.
- Checks carries the supply cards (`supplyDiagnostics`, `src/utils/validateGraph.ts`),
  all warnings: a supply below full white with no cap (fix: cap at the default),
  a cap above what the supply allows (fix: lower it), one of several supplies
  below its segment, and a battery with no output-limited LED rail (keep a BMS
  with low-voltage cutoff).
- Hardware is sized to the supply, not the cap. A 5 A supply keeps a 7.5 A fuse
  because the 75% rule covers the 110-150% a supply delivers before its own
  protection acts.

## Supply and PD trigger nodes

`PowerSupply` (`state/peripherals/powerSupply.ts`) is a config-only node, one per
physical supply.

- **Own supply.** With no `partId` the user types `voltage` and `ratedCurrentA`,
  held to 3-48 V and 0.5-200 A (`powerSupplyRating`). The bench draws the generic
  `5v-psu.webp` with no run to it; the Build Diagram draws `5v-psu-terminals.webp`
  with wires on the +V and -V screws.
- **Catalogued supply.** A `partId` naming a `powerSupply` block (Mean Well
  LRS-350-5 and LRS-350-12) is rated by the block's `outputV` and
  `ratedCurrentMa`. The shelf stamps the same figures into the node
  (`powerSupplyPartFacts`) so a part this version lacks (`partResolution` holds
  it) still plans sanely; the inspector hides the typed fields. The manifest
  item (kind `power-supply`, on the power path) carries the `partId`, the plan
  copies it onto `ownedSupply`, and the diagram draws the part's render with the
  trunk on its last -V and +V screws (`terminalPositions`), L, N and FG wired out
  in IEC colours and a mains-side note built from the block. An LRS-350 holds full
  load to 50 C, so the plan's 40 C enclosure needs no derating.
- **Which supply feeds an output.** Each LED load (`MatrixOutput`,
  `StereoVuMeter`) names its supply in `poweredBy`; `supplyForLoad` falls back to
  the first supply when it is unset or names a removed one. The manifest copies
  the answer onto each output as `supplyItemId`. **Powered by** shows only with
  more than one supply. A zone sits on one supply and never mixes supplies; an
  output whose supply voltage is not its chipset's is blocked.
- **Under a rail converter** outputs are not put on a supply. The supply they
  name is the converters' shared DC source (`totals.source.ownedSupply`): blocked
  when its voltage differs from the converter's source voltage, advised when the
  converters' combined input draw exceeds it.
- The Board's power cap starts from the supplies feeding the LEDs
  (`defaultPowerCapMa`).

`PdTriggerSource` is the ZY12PDN: no ports, pins or firmware. Its `pdTrigger`
block carries the selectable voltages, a default and the current and power
ratings. `requestedVoltage` is a string from that list, read by
`pdTriggerVoltage` (`null` for a voltage the module cannot request). The manifest
item is kind `pd-trigger` with the voltage as a fact. The bench draws no run to
it and the diagram leaves it out of the peripheral rows. One valid trigger with
no Battery Pack is the converters' source: `converterSourceFor`
(`state/peripherals/pdTrigger.ts`) gives their manifest items its requested
voltage in place of the typed Source V, so the voltage is entered once.
`pdTriggerWarnings` (`electricalPlan.ts`) warns, never blocks (a trigger may feed
something the plan cannot see): more than one trigger (each converter then keeps
its typed voltage), and a converter input current above the trigger's rating.

**Open:** a CC/CV converter needs a `currentSettingA` on `PowerConverter` so an
`adjustable` part gives a ceiling. The LM2596 and a 300 W module are `adjustable`
in the catalogue, but no node carries a setting yet. Upstream of a rail
converter the cap stays at full white until that exists.

## Power converters

`PowerConverter` is a hardware-only node (hidden on the graph canvas, root graph
only) with `partId` and `sourceVoltage`. The part's `powerConverter` block
decides its **role** (`controller` or `led-rail`), input range, output voltage,
continuous current, efficiency, isolation and terminal positions. No rating is
restated in TypeScript.

- A module rated for either job lists both in its `roles`; the converter's
  **Feeds** field (`feeds`, read through `converterRoleFor`) chooses, and `role`
  is what a new converter takes. The TPS61023 1S 5 V boost is the first: on
  **LED rail** it makes a 5 V zone, on **Controller** it powers the board from one
  cell, where the LM2596 cannot hold 5 V. Every reader takes the role from the
  manifest item (`facts.role`), never the part, so one bench can hold one of each.
- The diagram draws a controller converter in the USB block's place under the
  board, joined to the board's pin by a matching `CTRL 5V` symbol on OUT+ rather
  than a wire across the board. A module without a measured `CONVERTER_PAD_MM`
  entry is drawn from its catalogue `terminalPositions`, and the power zones start
  below it (`controllerConverterBottom`). The converter sits in no peripheral row.
- Controller-converter findings also block a board with no `power-in` pin, and
  say not to run USB at the same time unless the board isolates its 5 V pin.
- One SD-100 model is the type for every generated 5 V zone: feeds are packed
  only while the converter keeps 20% headroom at a 40 C enclosure ambient, a feed
  larger than one zone is split across isolated zones, and the plan blocks when
  one pixel still does not fit. The B model's 20 A nameplate derates to 17.333 A
  at 40 C from its imported curve; the A model stays 18 A. Terminals follow the
  printed seven: 1 V+ and 2 V- from the source, 3 FG to protective earth or the
  enclosure, 4-5 -V bonded to common ground, 6-7 +V through the zone's main fuse.
- A source voltage outside the part's input range blocks. More than one
  controller converter blocks. Two models of one rail are refused.
- **Controller buck (LM2596).** The controller power path becomes "LM2596 buck,
  <source> V to 5 V, into the board's 5V/VIN pad". The board profile must name a
  5 V input pad; a `pinout-verified` board is blocked outright (the path is
  external power). The input fuse and wire are sized for the module's full rated
  output; the controller load is not estimated. Every such module ships at an
  arbitrary output voltage, so the diagram calls out setting the trimpot to
  5.0 V with a meter before connecting.
- **Rail converter (Mean Well SD-100A-5, SD-100B-5).** `groupSupplies` packs LED
  feeds into converters instead of generic PSUs; the group ceiling is the
  converter's derated rating (sized at 40 C ambient), and outputs are never
  paralleled. Input current is `P_out / efficiency / sourceVoltage`, with its
  own fuse and conductor at the source voltage. The converter is isolated, so
  -V out is bonded to common ground at the distribution point and the diagram
  draws that bond. A controller buck and a rail converter share one source;
  different source voltages block.
- **Main supply protection.** Each supply zone has a bolt-down main fuse at the
  supply positive and a sized trunk (up to 100 A a supply). Small eFuse boards
  were rejected for supply protection: they limit near 5 A and installations
  reach 65 A or more. A small protected load is a switched part instead: the
  MikroE eFuse 5 Click is a `PowerSwitchOutput` part with a `protection` block,
  and `protectedSwitchPlan.ts` checks its stated load against its current-limit
  trip band (its rheostat has +/-30% tolerance).

## Lithium battery source

- `BatteryPack` is a portless node whose part is the exact cell, with `series`
  and `parallel`. `BatteryModule` ("Pack Electronics") is one physical board; its
  `batteryModule` block declares its functions: `protection`, `balance`,
  `charger`, `output` (a 5 V rail made on the board). A board with an `output`
  is planned as a rail converter. A protecting and charging board with no
  regulated output has a **Use** setting (`use`): Charging only stops it counting
  as the pack's protection.
- The controller runs from the pack through a `controller`-role converter (the
  LM2596 on 4S, the TPS61023 boost with **Feeds** set to Controller on 1S). The
  boost's input is sized for its full 1 A at the pack's protected minimum (about
  2.2 A) and counts toward the battery main fuse.
- **Source window.** `minV` = S x the protection board's over-discharge voltage
  (input current, fuses and wire are sized here). `fullV` = S x the charger's
  volts per cell, else the cell's charge voltage. `ceilingV` = S x the larger of
  the charger's volts per cell and the protection board's over-charge threshold
  (the over-voltage check). A fixed source stays one voltage; a converter fed by
  a pack hides its own source-voltage setting.
- **Ground.** The protection board's protected negative (P- or OUT-) is the one
  0 V net. Converter input negatives and the charger join it; isolated outputs
  bond to it at their distribution point. Only the protection board's B- and the
  B0 sense lead touch the cell negative. A converter's FG bonds to a metal
  enclosure if there is one.
- **Fuses.** The battery main fuse leaves the protected positive (or the
  cell-positive lead when no separate protected positive exists). It is sized for
  the greater of full-white discharge and charge current at 75%, capped by the
  protection board's and the parallel cells' continuous ratings. Every
  battery-side fuse must interrupt the prospective short circuit at the pack's
  maximum voltage, estimated as `P x cell charge voltage / cell internal
  resistance` (high, since wire resistance is ignored). A cited table of fuse
  classes (blade, MIDI, ANL, MRBF, Class T) gives DC voltage and interrupting
  rating.
- **Sizing and runtime.** Hardware is sized for full white; a FastLED limit is a
  running limit only. Runtime is rated energy over full-white power through
  converter efficiency ("at most about"), with the runtime at a configured limit
  as information. Adafruit's NeoPixel Uberguide advises runs of at least a couple
  of hours, so under two hours warns, and above 30 A of pack current the plan
  recommends a professional with high-power low-voltage experience.
- Every build keeps the usual LED front end: a 74AHCT125 level shifter, a 330 ohm
  data resistor and a 1000 uF capacitor per feed. The IP2368 board only charges;
  its USB-C can also discharge the pack, which the plan never uses for the LED
  load.

### Battery rules

| Id | Severity | Condition |
| --- | --- | --- |
| `battery-pack-count` | blocking | More than one pack |
| `battery-function-count` | blocking | Two boards provide the same function as wired |
| `battery-module-orphan` | warning | A board with no pack |
| `battery-no-protection` | blocking | No board protects the pack |
| `battery-protection-unsupported` | blocking | Separate-port or positive-switched protection |
| `battery-no-balance` | warning | More than one cell in series and no balancing board |
| `battery-<board>-series` | blocking | A board's series count differs from the pack's |
| `battery-<board>-chemistry` | blocking | A board does not take the cell's chemistry |
| `<converter>:source-window-high` | blocking | `ceilingV` above the converter's rated input |
| `<converter>:source-window-never` | blocking | `fullV` below the converter's minimum input |
| `<converter>:source-window-low` | warning | `minV` less trunk and input drop is below the converter's minimum |
| `battery-cutoff-below-cell` | warning | Over-discharge below the cell's rated cut-off |
| `battery-main-fuse` | blocking | No standard fuse between design current / 0.75 and the protection or cell limit |
| `battery-fuse-interrupt` | blocking | No fuse class covers `ceilingV` and the prospective current |
| `battery-charger-voltage` | blocking | Charger volts per cell above the cell's charge voltage |
| `battery-charge-current` | blocking | Charge current above the protection board's or cells' rating |
| `battery-charge-temperature` | warning | Protection board has no temperature sensor |
| `battery-discharge-rate` | warning | Full white empties the pack in under two hours |
| `battery-led-without-rail` | blocking | A pack and LED outputs but no rail converter or board output |
| `battery-controller-usb` | warning | A pack, but the controller is on USB from no battery source |
| `battery-no-load` | warning | A pack nothing draws from |
| `pd-trigger-battery` | warning | A PD trigger and a pack together; the pack is the source |

Recommendations: main fuse position; every negative to P-; balance leads
connected in the board's order from B0 and checked with a meter, plugged in last;
a USB-C PD charger of at least the board's input wattage with a 5 A e-marked
cable for 100 W; the balancer's standby drain; FG to a metal enclosure.

**Reference builds** (Steve's own; each is a [bench backlog](../plans/bench-backlog.md)
row): a 1S Li-ion pack with a boost, charge and protection module for about ten
LEDs; a 4S pack with a balancing BMS, a buck to 5 V and the IP2368 charger for a
16x16 matrix; and the same with a 60 A BMS (BM3451) and a 60 A buck for a 32x32
matrix with a 30 A software limit (about 61 A at full white, so two bucks and
hardware sized for full white). Alternative boards, a separate 10 A protection
board with the charger board wired as a charger only, and a standalone 4S
balancer are modelled too.

**Deferred:** a state-of-charge signal in the graph (a Power Monitor on the pack
or a serial BMS); separate-port and positive-switched protection boards;
commercial packs with a built-in BMS as one part. Large motor drivers were
dropped: LED installations do not need them.

## AC side: switched supply banks

Mains SSRs and contactors switch the AC feed of a bank of `PowerSupply` parts.
One pure helper, `src/build/power/mainsBanks.ts`, holds every rule; Graph Health
(`utils/mainsValidation.ts`), the electrical plan, the diagram and the lists all
read it.

- **Bank.** A supply's `switchedBy` names the channel that switches its mains
  feed: `<relayNodeId>#<channel>` for a `RelayOutput` channel, or a `Contactor`
  node's id. Empty is always on. Supplies naming one channel are one bank.
- **Circuit.** The switch node carries `mainsVac` (230 or 120), `breakerA` (0 is
  not declared) and `breakerCurve` (B, C, D or not declared). Banks on one relay
  module or contactor share that breaker, so the breaker checks sum them.
- **Contactor.** A hardware-only node with no ports or firmware. `coilDriver`
  names the `RelayOutput` or `PowerSwitchOutput` channel that switches its coil.
- **Catalogue facts.** A supply's `powerSupply.acInput` (datasheet current and
  inrush at each printed voltage, typical or maximum); a switch's `mainsSwitch`
  block (rating and ambient, surge, zero cross, snubber, SSR heatsink table at
  40 C, a contactor's LED-lamp rating, mains terminals); a contactor's
  `contactor` block (coil volts, kind, current, range, suppression).

| Figure | Rule | Source |
| --- | --- | --- |
| Supply steady current | Datasheet AC current at the nearest printed voltage x that voltage / (0.9 x mains) | LRS-350 spec (typ.); +/-10% mains tolerance (IEC 60038) is the inference |
| Supply inrush | Datasheet peak x (1.1 x mains) / printed voltage | Scaling with line voltage is the inference |
| Bank | Sum of its supplies; unknown if any is unknown | |
| SSR inrush limit | Half the non-repetitive surge (RAM1A23D25 162.5 A; G3MC-202P 15 A) | Omron SSR guide, G3MC datasheet |
| Contactor inrush limit | The stated maximum peak (Finder 22.44: 176 A) | Finder 22 series catalogue |
| SSR heatsink | First row of the datasheet's 40 C column at or above the bank current | RAM1A datasheet |
| Breaker steady | Blocking above the rating; warning above 80% | NEC 210.20(A) |
| Breaker inrush | Warning above sqrt(2) x the curve's lowest instantaneous multiple (B 3, C 5, D 10) x rating | IEC 60898-1; cautious |

Two LRS-350 supplies are about 7.56 A and 132 A at 230 V: they pass the RAM1A23D25
and the Finder 22.44, and a third blocks both on inrush.

**Blocking:** bank inrush over the switch limit; steady current over the
switch's rating or the breaker; mains above the switch's voltage; a DC-only
switch on a bank; an AC-only SSR driving a DC coil; a coil driver rated below the
coil's volts or current; an RGB-strip channel driving a coil; one channel driving
two coils, or a coil and a bank. **Warning:** a supply with no AC figures
(unknown, never passed); a relay with no inrush rating; a rating below 40 C; the
contactor's LED-lamp rating exceeded; breaker or curve not declared; breaker
above 80%; inrush past the trip band; a breaker larger than the switch; no coil
driver; a MOSFET coil board with no flyback diode; a dimmed coil channel; a
switch without a snubber; a contactor switching nothing. These are Graph Health
cards, not deploy gates, because the firmware is only the relay channel.

**Mains wiring is never drawn.** The sheet draws the low-voltage control side in
full (GPIO to the SSR's A1+ and A2- to ground, a contactor's A1 and A2 with what
each meets, the coil supply). A switch's mains terminals are labelled with the
bank's currents and breaker in a caption; no mains conductor leaves them. The
connection list gives one row per bank, marked "not routed". The LRS-350 supply
notes say L, N and FG are for a licensed electrician and keep only the settings
made on the supply (115/230 VAC switch, +V ADJ.). Every one of these carries:

> Mains wiring must be done by a licensed electrician to local code, inside an
> enclosure, with the upstream breaker named here. This plan draws the
> low-voltage control side only and gives no mains wiring routes.

Parts chosen: Carlo Gavazzi RAM1A23D25 (branded, full datasheet, 25 A AC-51,
325 A surge, zero cross, 2.5 V pick-up so a 3.3 V GPIO drives it) over the
unbranded "SSR-25DA", Crydom D2425 and Omron G3NA-225B; Finder 22.44.0.024.4310
(AgSnO2 contacts, 176 A peak, 1000 W LED-lamp rating, 24 V coil at 250 mA) over
the 22.32 (200 W LED lamps, below one LRS-350) and 230 V-coil contactors (the
coil circuit would be mains).

## Open items

- Bench rows for the battery builds, SSR and contactor, protected switch, and
  converters; the HW-14 review of the AC side.
- The `currentSettingA` converter setting (see above).
- Power draw of expanders and other bench parts is not in the plan.
