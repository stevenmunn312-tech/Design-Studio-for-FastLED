# Power conversion and supply protection

Roadmap step 8 ([hardware expansion roadmap](hardware-expansion-roadmap.md)):
make a 12/24 V source and its conversion to 5 V explicit in the Build Diagram
power model, and protect each supply at its source. It ships in three slices,
in this order, each marked experimental in the
[support matrix](../release/beta-support-matrix.md) until a bench row
exists. The independent electrical review (HW-14) checks the result; it does
not gate it.

## Parts

| Slice | Part | Why this one |
| --- | --- | --- |
| A. Controller buck | LM2596 adjustable buck module (the common 43 x 21 mm board, IN+/IN-/OUT+/OUT-, trimpot) | The most common hobby buck; TI datasheet for the regulator, many matching module listings for the board. |
| B. Rail converter | Mean Well SD-100A-5 (9.5-18 V in, 5 V 18 A) and SD-100B-5 (19-36 V in, 5 V 20 A) | Enclosed, isolated, datasheet-backed (case 902, 199 x 98 x 38 mm, 7-way terminal block). One body, two input ranges. |
| C. Main supply protection | No new module: a bolt-down main fuse and a sized trunk per supply | Done; see below. |

Sources, datasheets and CAD for each converter live in the asset workspace under
`Parts/<part>/reference/`, recorded in each part's `Sources.md`. Nothing from
there enters the repo except through the importers.

## Shared model: the source

Today every supply is a 5 V PSU and the controller is always on USB-C
(`calculateElectricalPlan` returns `controllerPowerPath: 'USB-C power
(controller only)'`). Both converter slices need one new fact: the build has a
DC **source** at some voltage that is not 5 V. It belongs to the converter,
not to a separate node, because a source with nothing converting it does not
change anything the diagram draws.

- New hardware-only node `PowerConverter` (hidden on the graph canvas like
  `Board`, created from the Hardware shelf, root graph only). Properties:
  `partId` and `sourceVoltage` (volts). It carries no signal, so it has no
  evaluator or codegen case; it is registered where a hardware-only node must
  be and nowhere else.
- The part decides the converter's **role**, read from a `powerConverter`
  block in `part.json` (the same importer-block pattern as
  `pixelDataExtender`): `role: 'controller' | 'led-rail'`, input range,
  output voltage, continuous output current, typical efficiency, isolation.
  No role or rating is restated in TypeScript.
- Validation (`findDeployBlockingErrors` is not involved; this is Build
  Diagram guidance) goes through the electrical plan's own issues: a source
  voltage outside the part's input range is a **blocking** plan issue; more
  than one controller converter is blocking; more than one rail converter
  part type is blocking (mixing 18 A and 20 A converters in one plan is not
  supported).

## Slice A: controller buck (LM2596), done

In software and experimental; see
[hardware nodes](../architecture/hardware-model.md#converting-a-12-v-or-24-v-source-to-5-v).
Two departures from the plan below: the controller load is not estimated,
because the input fuse and wire are sized for the module's full rated output
instead; and a `pinout-verified` board is blocked outright.


- `controllerPowerPath` becomes "LM2596 buck, <source> V to 5 V, into the
  board's 5V/VIN pad" when one exists.
- The board profile must name a 5 V input pad; a board without one is a
  blocking plan issue. A `pinout-verified` board (onboard power path not
  verified) turns today's "keep external power off the board" warning into a
  blocking issue for this path, since the path *is* external power.
- Load: the controller plus 5 V peripherals, estimated from the manifest
  (board figure plus per-kind allowances). Over the module's continuous rating
  (2 A, derated from the regulator's 3 A for an unheatsinked board) is
  blocking.
- Diagram: the module beside the controller, source into IN+/IN-, OUT+ to the
  5V/VIN pad, OUT- to the common ground. The note that the trimpot must be set
  to 5.0 V with a meter *before* the board is connected is a plan
  recommendation and a Build Diagram callout, because every one of these
  modules ships at an arbitrary output voltage.
- Connection list and BOM rows follow the diagram.

## Slice B: rail converter (SD-100A/B-5), done

- The imported SD-100A-5 and SD-100B-5 share the verified case-902 render and
  carry their own input ranges, efficiency, isolation and temperature-derating
  curves. The plan sizes them at a 40 °C enclosure ambient: 18 A for the A
  model and 17.333 A for the B model.
- When a rail converter is present, `groupSupplies` packs LED feeds into
  converters instead of generic 5 V PSUs: the group ceiling is the converter's
  continuous rating after headroom instead of `MAX_RECOMMENDED_SUPPLY_CURRENT_MA`,
  and each group is one converter. Separate converter outputs are never
  paralleled, the same rule separate PSUs already follow.
- Input side: each converter's input current is `P_out / efficiency /
  sourceVoltage`, sized with the same headroom rule, and it gets its own
  input fuse and conductor, planned the same way as a supply's main fuse and
  trunk (slice C) but at the source voltage. The
  source recommendation (volts and amps) replaces the 5 V PSU recommendation.
- Terminal use follows the datasheet: 1 V+ in, 2 V- in, 3 FG (to protective
  earth or the enclosure), 4-5 -V out, 6-7 +V out. The converter is isolated
  (1500 VAC I/O), so -V out is bonded to the common ground at the
  distribution point; the diagram draws that bond explicitly rather than
  implying it.
- A controller buck and a rail converter together share the one source; the
  controller buck is budgeted from the source side, not from the LED rail.
  Different source-voltage settings are a blocking plan issue.

## Slice C: main supply protection (done)

The roadmap asked for a protected high-side switch, and an eFuse module was
the first candidate (MikroE eFuse 4 Click, TI TPS25940). It was dropped: the
largest eFuse boards limit at about 5 A and cost around $25 each, while an
LED installation's supply can carry 65 A or more. Such an installation is
protected the conventional way: a heavy trunk from the supply, a main DC fuse
at the supply positive, then branch fuses in the fuse block. The branch half
already existed; the main fuse and trunk did not.

Now each supply zone has a main fuse and trunk, sized and drawn (see
[the Build Diagram rules](../architecture/build-diagram.md)). Sourcing
the trunk sizes exposed that the wire table's ampacities were far above any
90 C conductor table we could find, so the table was replaced with NEC
310.16 at 90 C, and fuse and wire are now coordinated so a standard fuse
always fits the wire it protects. The per-supply cap rose from 60 A to 100 A
for the larger supplies in common use.

The eFuse research (schematic, STEP, datasheets) is kept in the asset
workspace in case a small protected load, such as a controller rail, wants
one later. That later came on 2026-11-30, as a switched load rather than as
supply protection: the MikroE eFuse 5 Click is a protected Power Switch
(`PowerSwitchOutput`), and the plan checks its stated load against its
current limit (`build/power/protectedSwitchPlan.ts`); the main fuse and trunk
above still protect the supply. See the
[roadmap](hardware-expansion-roadmap.md), item 8.

## AC side: switched supply banks (experimental, 2026-11-30)

Roadmap "Families that extend the power model": mains SSRs and contactors
that switch the AC feed of a bank of `PowerSupply` parts. In software and
experimental; no bench run and no HW-14 review yet. One pure helper,
`src/build/power/mainsBanks.ts`, holds every rule; Graph Health
(`utils/mainsValidation.ts`), the electrical plan, the Build Diagram and the
connection and parts lists all read it.

### Model

- **Bank.** A supply's `switchedBy` names the channel that switches its mains
  feed: `<relayNodeId>#<channel>` for a `RelayOutput` channel, or a
  `Contactor` node's id. Empty is always on. Every supply naming one channel
  is one bank, switched together.
- **Circuit.** The switch node carries `mainsVac` (230 or 120), `breakerA`
  (0 is not declared) and `breakerCurve` (B, C, D or Not declared). Every
  bank on one relay module or contactor shares that breaker and may be
  switched together, so the breaker checks sum the banks.
- **Contactor.** A hardware-only node (`Contactor`, no ports, no firmware).
  `coilDriver` names the `RelayOutput` or `PowerSwitchOutput` channel that
  switches its coil; that channel's graph signal is the contactor's switch.
- **Catalogue facts.** A supply's `powerSupply.acInput` (datasheet input
  current and inrush at each printed voltage, with a typical or maximum
  basis); a switch's `mainsSwitch` block (continuous rating and its ambient,
  surge and its basis, zero cross or random, snubber, an SSR's heatsink
  table at 40 °C, a contactor's LED-lamp rating, the mains terminals and their
  render positions); a contactor's `contactor` block (coil volts, kind,
  current, operating range, suppression, terminals).

### Figures and formulas

| Figure | Rule | Source |
| --- | --- | --- |
| Supply steady current | Datasheet AC current at the nearest printed voltage × that voltage ÷ (0.9 × mains). LRS-350: 3.4 A at 230 V → 3.78 A; 6.8 A at 115 V → 7.24 A at 120 V | LRS-350-SPEC 2025-09-12, AC CURRENT (Typ.); ±10% mains tolerance (IEC 60038) is the inference |
| Supply inrush | Datasheet peak × (1.1 × mains) ÷ printed voltage. LRS-350: 60 A → 66 A at 230 V, 68.9 A at 120 V | INRUSH CURRENT (Typ.) 60 A at 115 and 230 VAC; scaling with line voltage is the inference |
| Bank | Sum of its supplies; unknown if any is unknown | — |
| SSR inrush limit | Half the non-repetitive surge: RAM1A23D25 325 A → 162.5 A; G3MC-202P 30 A → 15 A | Omron SSR technical guide (capacitive loads), G3MC datasheet ("keep the inrush to half ... if it occurs repeatedly") |
| Contactor inrush limit | The stated maximum peak: Finder 22.44 176 A | Finder 22 series catalogue S22EN |
| SSR heatsink | First row of the datasheet's 40 °C column at or above the bank current | RAM1A datasheet p. 7 |
| Breaker steady | Blocking above the rating; warning above 80% | NEC 210.20(A) continuous-load rule |
| Breaker inrush | Warning above √2 × the curve's lowest instantaneous multiple × rating (B 3, C 5, D 10) | IEC 60898-1; comparing a millisecond peak with the RMS trip band is cautious, an inference |

Two LRS-350s are about 7.56 A and 132 A at 230 V: they pass the RAM1A23D25
and the Finder 22.44, and a third blocks both on inrush.

### Rules

Blocking: bank inrush over the switch's limit; steady current over its
rating; steady current over the breaker; the mains above the switch's
voltage; a DC-only switch on a bank; an AC-only SSR driving a DC coil; a coil
driver rated below the coil's volts or current; an RGB-strip channel driving a
coil; one channel driving two coils, or a coil and a bank. Warning: a supply
with no AC figures (unknown, never passed); a relay with no inrush rating; a
rating stated below 40 °C; the contactor's LED-lamp rating exceeded; breaker
or curve not declared; breaker above 80%; inrush past the trip band; a
breaker larger than the switch; no coil driver; a MOSFET board with no
flyback diode on the coil; a dimmed coil channel; a switch without a snubber;
a contactor switching nothing. Graph Health shows these as cards; they are not
deploy gates, because the firmware is only the relay channel.

### Mains wiring on the sheet (decision for Steve to confirm)

The Build Diagram draws the low-voltage side in full: the GPIO to the SSR's
A1+ and A2- to ground, a contactor's A1 and A2 with what each meets (the relay
channel's NO and the 24 V supply's 0 V, or the 24 V positive and a MOSFET
channel's switched output), and the coil supply in the connection list and
parts list. A switch's mains terminals are drawn as labelled terminals with
the bank's currents and breaker in a caption; no mains conductor leaves them.
Each switched supply's mains note says which switch feeds it. The connection
list gives one row per bank naming the switch's mains terminals and the
supplies they feed, marked "not routed", and the parts list names the breaker
as declared. Every one of those carries this statement:

> Mains wiring must be done by a licensed electrician to local code, inside an
> enclosure, with the upstream breaker named here. This plan draws the
> low-voltage control side only and gives no mains wiring routes.

The existing SSR board set no other convention: the Grove relay's load
terminals were never drawn. The exact LRS-350 supplies did at first: the sheet
drew their L, N and FG as coloured leads to the sheet edge, with a note to
earth FG first. They were brought in line on 2026-12-01 (Steve): no mains lead
is drawn, and the supply's note says that L, N and FG are for a licensed
electrician and keeps only the two settings made on the supply itself (the
115/230 VAC switch and +V ADJ.).

### Parts

| Part | Why | Rejected |
| --- | --- | --- |
| Carlo Gavazzi RAM1A23D25 (`RelayOutput`) | Branded, distributor-sold, full datasheet: 25 A AC-51 on a heatsink, 325 A surge, zero cross, built-in snubber, 2.5 V pick-up so a 3.3 V GPIO drives it, 44.8 × 58.2 mm | Unbranded "SSR-25DA" (widely counterfeited, no trustworthy data); Sensata Crydom D2425 (control from 3 V leaves almost no margin below a 3.3 V pin; its full datasheet was not reachable to check); Omron G3NA-225B DC5-24 (a 5-24 VDC input needs a driver from a 3.3 V pin) |
| Finder 22.44.0.024.4310 (`Contactor`) | AgSnO2 contacts "for high inrush current loads", 176 A making peak, 1000 W LED-lamp rating, 24 V AC/DC coil at 250 mA that a relay module or the YYNMOS-4 can switch | Finder 22.32 (25 A, 120 A peak, but only 200 W of LED lamps: one LRS-350 exceeds it); 230 V-coil contactors (the coil circuit would be mains) |

## Order of work

1. Blender models and `part.json` for the LM2596 module and the SD-100 case; import.
2. `PowerConverter` node, the `powerConverter` catalogue block, shelf entry.
3. Slice A: done (LM2596 model, `PowerConverter`, plan, diagram, exports).
4. Slice B: done (SD-100 models, derating, source sizing, diagram and exports).
5. Slice C: done (main fuse, trunk, wire table, 100 A cap).
6. Docs: hardware nodes design note, support matrix rows, todo.
