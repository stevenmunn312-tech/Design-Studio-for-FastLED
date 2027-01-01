import { peripheralPadLabel, peripheralPowerNet, peripheralPowerPadIndex } from '../components/BuildDiagram/physicalDiagramLayout'
import { boardDataProvenance, type PhysicalBoardProfile } from './boards/boardProfiles'
import type { BuildProfile } from './buildProfile'
import { injectionLocation, type ElectricalPlanSummary } from './power/electricalPlan'
import { boardPinLabelForUse, POWER_PATH_KINDS, type HardwareManifest, type HardwareManifestItem, type HardwarePinUse } from './hardwareManifest'
import { fuseBlockAllocations } from './power/powerDistribution'
import { partById, sharedPadsAcrossBoards } from './parts/partCatalogue'
import { levelShifterChipTies } from './parts/manifest/levelShifterBlock'
import { planSourceLabel, planSourceVoltageLabel } from './power/planSource'
import { standardFuseRatingFor } from './power/electricalRules'
import { buttonLampLoads } from './power/buttonLampPlan'
import { formatCurrentMa, formatVolts } from './power/powerFormat'
import { chargerUsesCellPads, protectionPads } from '../state/peripherals/battery'
import { levelShifterSpec } from '../state/peripherals/levelShifter'
import { conductorCountWord, conductorPhrase } from '../state/peripherals/pixelDataExtender'
import { uartPlayerSpec, uartPlayerSupplyLabel } from '../state/peripherals/dfPlayer'
import { backupDataInput, injectionCapacitorFor, railNetLabel } from './power/ledRail'
import { ledLines } from './ledLines'
import { MAINS_WIRING_STATEMENT, formatAmps as formatMainsAmps, mainsCircuitStatement } from './power/mainsBanks'

export interface BuildConnectionRow {
  from: string
  fromTerminal: string
  to: string
  toTerminal: string
  purpose: string
}

export interface BuildBomRow {
  quantity: string
  item: string
  specification: string
  status: 'configured' | 'calculated' | 'unresolved'
}

export interface BuildExportMetadata {
  status: string
  ruleSetVersion: string
  /** The safety line, repeated per row: a CSV has nowhere else to put it that
   *  survives a spreadsheet import. */
  safety: string
}

function csvCell(value: string): string {
  return /[",\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value
}

function supplyNumber(supplyId: string): string {
  return supplyId.replace('supply-', '')
}

function supplyLabelFor(plan: ElectricalPlanSummary, supplyId: string): string {
  const supply = plan.totals?.supplies.find((candidate) => candidate.id === supplyId)
  return supply?.converter
    ? `${supply.converter.label} zone ${supplyNumber(supplyId)}`
    : `${supply?.voltage ?? 5} V PSU ${supplyNumber(supplyId)}`
}

/** The supply bypass every level-shifter chip gets, in the exports' ASCII spelling. */
export const LEVEL_SHIFTER_BYPASS_NAME = '0.1 uF bypass capacitor'
const LEVEL_SHIFTER_BYPASS_SPEC = '0.1 uF (100 nF) ceramic, X7R, 10 V or higher'

/** A capacitor as the exports spell it: ASCII "uF", for a CSV opened anywhere. */
function capacitorText(volts: number): string {
  return injectionCapacitorFor(volts)?.rating.replace('µ', 'u') ?? `1000 uF, rated for at least ${volts * 2} V`
}

function numberedTerminal(terminals: string[], index: number): string {
  const raw = terminals[index] ?? '?'
  const label = terminals.length > 4 && raw === '+' ? 'V+' : terminals.length > 4 && raw === '-' ? 'V-' : raw
  return terminals.length > 4 ? `${index + 1} ${label}` : label
}

function converterTerminals(terminals: string[]) {
  if (terminals.length === 2) {
    return {
      inputPositive: terminals[0],
      inputNegative: terminals[1],
      frameGround: undefined,
      outputNegative: terminals.find((terminal) => terminal.includes('-')) ?? terminals[1],
      outputPositive: terminals.find((terminal) => terminal.includes('+')) ?? terminals[0],
    }
  }
  const frameIndex = terminals.findIndex((terminal) => terminal === 'FG' || terminal === 'PE')
  const outputNegative = terminals.map((terminal, index) => ({ terminal, index }))
    .filter(({ terminal, index }) => index > 1 && terminal.includes('-') && index !== frameIndex)
  const outputPositive = terminals.map((terminal, index) => ({ terminal, index }))
    .filter(({ terminal, index }) => index > 1 && terminal.includes('+'))
  const grouped = (matches: Array<{ terminal: string; index: number }>, fallbackIndex: number) => matches.length > 0
    ? terminals.length > 4
      ? `${matches.map(({ index }) => index + 1).join('-')} ${matches[0].terminal}`
      : matches[0].terminal
    : numberedTerminal(terminals, fallbackIndex)
  return {
    inputPositive: numberedTerminal(terminals, 0),
    inputNegative: numberedTerminal(terminals, 1),
    frameGround: frameIndex >= 0 ? numberedTerminal(terminals, frameIndex) : undefined,
    outputNegative: grouped(outputNegative, Math.max(2, terminals.length - 1)),
    outputPositive: grouped(outputPositive, Math.max(2, terminals.length - 2)),
  }
}

export function rowsToCsv(headers: string[], rows: string[][]): string {
  return [headers, ...rows].map((row) => row.map(csvCell).join(',')).join('\r\n')
}

/**
 * The AC side's rows: each contactor coil's low-voltage circuit terminal to
 * terminal, then one row per switched bank naming its mains terminals, the
 * supplies they feed and the currents, with the mains statement. Mains
 * conductors are not routed: the row says who wires them, not how.
 */
function mainsConnectionRows(items: HardwareManifestItem[], plan: ElectricalPlanSummary): BuildConnectionRow[] {
  const mains = plan.mains
  if (!mains) return []
  const included = new Set(items.map((item) => item.sourceNodeId))
  // The plan names parts by their node labels; the rest of the list names a
  // relay by its item title, so a channel's rows use that title too.
  const itemTitle = (nodeId: string | undefined, planTitle: string) => {
    const item = items.find((candidate) => candidate.sourceNodeId === nodeId)
    const channel = / channel \S+$/.exec(planTitle)?.[0] ?? ''
    return item ? `${item.title}${channel}` : planTitle
  }
  const rows: BuildConnectionRow[] = []
  for (const coil of mains.coils) {
    if (!included.has(coil.contactorId)) continue
    const rename = (name: string) => name === coil.driverTitle ? itemTitle(coil.driverNodeId, name)
      : name === coil.contactorTitle ? itemTitle(coil.contactorId, name) : name
    for (const wire of coil.wiring) {
      rows.push({ ...wire, from: rename(wire.from), to: rename(wire.to), purpose: `${wire.purpose}; low-voltage coil circuit` })
    }
  }
  for (const circuit of mains.circuits) {
    if (!included.has(circuit.nodeId)) continue
    for (const bank of circuit.banks) {
      rows.push({
        from: itemTitle(bank.switchNodeId, bank.title),
        fromTerminal: bank.spec?.terminals?.join(', ') ?? 'mains contacts',
        to: bank.supplies.map((supply) => supply.name).join(', '),
        toTerminal: 'mains input (not routed)',
        purpose: `Switched mains feed, ${formatMainsAmps(bank.steadyA)} steady and ${formatMainsAmps(bank.inrushA)} inrush at ${bank.mainsVac} V. ${mainsCircuitStatement(circuit)}`,
      })
    }
  }
  return rows
}

/**
 * The AC side's parts: each switch's upstream breaker as declared, an SSR's
 * heatsink, a contactor's coil supply, and one line saying who does the
 * mains wiring.
 */
function mainsBomRows(items: HardwareManifestItem[], plan: ElectricalPlanSummary): BuildBomRow[] {
  const mains = plan.mains
  if (!mains) return []
  const included = new Set(items.map((item) => item.sourceNodeId))
  const itemTitle = (nodeId: string, planTitle: string) => {
    const item = items.find((candidate) => candidate.sourceNodeId === nodeId)
    return item ? `${item.title}${/ channel \S+$/.exec(planTitle)?.[0] ?? ''}` : planTitle
  }
  const rows: BuildBomRow[] = []
  const circuits = mains.circuits.filter((circuit) => included.has(circuit.nodeId))
  for (const circuit of circuits) {
    rows.push({
      quantity: '1',
      item: `Upstream breaker for ${itemTitle(circuit.nodeId, circuit.title)}`,
      specification: circuit.breakerA === null
        ? `Not declared. It must carry ${formatMainsAmps(circuit.steadyA)} continuously at ${circuit.mainsVac} V and suit ${formatMainsAmps(circuit.inrushA)} peak inrush; chosen and fitted by a licensed electrician`
        : `${circuit.breakerA} A${circuit.breakerCurve ? ` ${circuit.breakerCurve} curve` : ', curve not declared'}, as declared; ${formatMainsAmps(circuit.steadyA)} steady and ${formatMainsAmps(circuit.inrushA)} peak inrush at ${circuit.mainsVac} V; fitted by a licensed electrician`,
      status: circuit.breakerA === null ? 'unresolved' : 'configured',
    })
    for (const bank of circuit.banks) {
      if (bank.heatsinkCPerW === undefined) continue
      rows.push({
        quantity: '1',
        item: `Heatsink for ${itemTitle(bank.switchNodeId, bank.title)}`,
        specification: bank.heatsinkCPerW === null
          ? `None needed at ${formatMainsAmps(bank.steadyA)} and a 40 C enclosure; screw the relay to a metal surface`
          : `${bank.heatsinkCPerW} C/W or better at a 40 C enclosure, with thermal compound, for ${formatMainsAmps(bank.steadyA)} (datasheet table)`,
        status: 'calculated',
      })
    }
  }
  for (const coil of mains.coils) {
    if (!included.has(coil.contactorId)) continue
    rows.push({
      quantity: '1',
      item: `${coil.coilV} V DC coil supply for ${itemTitle(coil.contactorId, coil.contactorTitle)}`,
      specification: `${coil.coilV} V DC, at least ${coil.coilMa} mA per coil, always on; not fed through any contactor it drives`,
      status: 'calculated',
    })
  }
  if (circuits.length > 0) {
    rows.push({ quantity: '-', item: 'Mains wiring', specification: MAINS_WIRING_STATEMENT, status: 'unresolved' })
  }
  return rows
}

/**
 * A lit button's lamp, always on: its plus terminal to its rail (through the
 * series resistor a bare LED takes) and its minus to ground. A 12 V or 24 V
 * lamp is fed from its own supply; a row naming the controller would say it
 * could give that.
 */
function lampConnectionRows(item: HardwareManifestItem, controller: string): BuildConnectionRow[] {
  const load = buttonLampLoads([item])[0]
  if (!load) return []
  const { feed, count } = load
  const each = count > 1 ? `, one per button (${count})` : ''
  const rows: BuildConnectionRow[] = []
  const railTerminal = feed.rail === 'v3v3' ? '3V3' : '5V / VIN'
  const source = feed.rail === 'v12' || feed.rail === 'v24'
    ? { from: `Lamp ${feed.railVolts} V supply`, fromTerminal: `+${feed.railVolts}V`, purpose: `Lamp power — not from the controller${each}` }
    : { from: controller, fromTerminal: railTerminal, purpose: `Lamp power, always on${each}` }
  if (feed.seriesOhms) {
    const resistor = `${item.title} ${feed.seriesOhms} ohm lamp resistor`
    rows.push({ ...source, to: resistor, toTerminal: 'Input' })
    rows.push({ from: resistor, fromTerminal: 'Output', to: item.title, toTerminal: feed.positivePad, purpose: 'Lamp current limit' })
  } else {
    rows.push({ ...source, to: item.title, toTerminal: feed.positivePad })
  }
  rows.push({ from: controller, fromTerminal: 'GND', to: item.title, toTerminal: feed.negativePad, purpose: `Lamp return${each}` })
  return rows
}

/**
 * The supply wire the diagram draws to a part's supply pad: same pad, same
 * rail. None for a part the sheet gives no supply. A 12 V or 24 V part is fed
 * from its own supply, never the controller.
 */
function supplyPadRows(item: HardwareManifestItem, controller: string): BuildConnectionRow[] {
  const pad = peripheralPowerPadIndex(item)
  const net = peripheralPowerNet(item)
  if (pad === null || net === null) return []
  const toTerminal = peripheralPadLabel(item, pad)
  if (net === 'v12' || net === 'v24') {
    const volts = net === 'v12' ? 12 : 24
    return [{ from: `Module ${volts} V supply`, fromTerminal: `+${volts}V`, to: item.title, toTerminal, purpose: 'Module power — not from the controller' }]
  }
  return [{ from: controller, fromTerminal: net === 'v5' ? '5V / VIN' : '3V3', to: item.title, toTerminal, purpose: 'Module power' }]
}

export function buildConnectionRows(
  items: HardwareManifestItem[],
  plan: ElectricalPlanSummary,
  exactBoard?: PhysicalBoardProfile,
): BuildConnectionRow[] {
  const rows: BuildConnectionRow[] = []
  const controller = exactBoard?.label ?? 'Controller'
  const outputs = items.filter((item) => item.kind === 'matrix-output')
  const nonOutputs = items.filter((item) => item.kind !== 'matrix-output')
  const boardTerminal = (pin: HardwarePinUse) => boardPinLabelForUse(exactBoard, pin)
  const includedOutputIds = new Set(outputs.map((output) => output.id))
  const includedPlanOutputs = plan.outputs.filter((output) => includedOutputIds.has(output.itemId))
  // The level shifter and a data link's transmitter take 5 V logic power: a
  // 5 V zone's fuse block when there is one, else the controller's own 5 V
  // pin. A 12 V LED rail would destroy a 5 V logic chip.
  const zoneVoltage = (supplyId: string | undefined) => plan.totals?.supplies.find((supply) => supply.id === supplyId)?.voltage ?? 5
  const logicSupplyId = includedPlanOutputs.flatMap((output) => output.injections)
    .find((injection) => injection.supplyId && zoneVoltage(injection.supplyId) <= 5.5)?.supplyId
  const highRailText = [...new Set((plan.totals?.supplies ?? []).map((supply) => supply.voltage).filter((volts) => volts > 5.5))]
    .sort((a, b) => a - b).map((volts) => `${volts} V`).join(' or ') || '12 V'
  const logicPower = logicSupplyId ||includedPlanOutputs.every((output) => output.injections.every((injection) => !injection.supplyId))
    ? { from: `${supplyLabelFor(plan, logicSupplyId ?? 'supply-1')} fuse-block distribution`, terminal: '+5V bus', purpose: '' }
    : { from: controller, terminal: '5V / VIN', purpose: `; from the controller's 5 V rail, never the ${highRailText} LED rail` }
  // The Board's one level shifter part, carried on its outputs. A part this version cannot read
  // never gets here: the manifest holds those outputs as unsupported, so no output row is drawn unshifted.
  const shifterSpec = levelShifterSpec(String(outputs[0]?.facts.levelShifterPartId ?? ''))

  const battery = plan.battery
  if (battery && items.some((item) => item.id === battery.packItemId)) {
    const packLabel = items.find((item) => item.id === battery.packItemId)?.title ?? 'Battery pack'
    const mainFuse = `Battery ${battery.mainFuse.ratingMa ? formatCurrentMa(battery.mainFuse.ratingMa) : 'rated'} main fuse`
    const protection = battery.protection
    const outputTerminals = battery.output && protection && battery.output.itemId === protection.itemId
      ? battery.output.spec.output?.terminals ?? []
      : []
    const pads = protection?.spec.protection
      ? protectionPads(protection.spec.protection.powerTerminals, outputTerminals)
      : undefined
    if (protection && pads?.cellPositive) {
      rows.push({ from: packLabel, fromTerminal: 'B+', to: protection.label, toTerminal: pads.cellPositive, purpose: 'Cell positive onto the protection board' })
      rows.push({ from: protection.label, fromTerminal: pads.protectedPositive ?? pads.cellPositive, to: mainFuse, toTerminal: 'Input', purpose: 'Protected positive into the battery main fuse' })
    } else {
      rows.push({ from: packLabel, fromTerminal: 'B+', to: mainFuse, toTerminal: 'Input', purpose: 'Battery positive; fuse as close to the cells as the holder allows' })
    }
    rows.push({ from: mainFuse, fromTerminal: 'Output', to: '+BATT bus', toTerminal: '+BATT', purpose: 'Fused battery trunk' })
    if (protection && pads?.cellNegative) {
      rows.push({ from: packLabel, fromTerminal: 'B-', to: protection.label, toTerminal: pads.cellNegative, purpose: 'Only the protection board and its B0 sense lead touch the cell negative' })
    }
    if (protection && pads?.protectedNegative) {
      rows.push({ from: protection.label, fromTerminal: pads.protectedNegative, to: 'Common ground bus', toTerminal: 'GND', purpose: 'Protected negative; one system 0 V net' })
    }
    for (const module of battery.modules) {
      const spec = module.spec
      if (spec.balance) {
        rows.push({ from: packLabel, fromTerminal: `B0-B${battery.pack.series}`, to: module.label, toTerminal: spec.balance.balanceTerminals.join(', '), purpose: 'Balance taps in printed order; meter-check before plugging in harness' })
      }
      if (spec.charger && !chargerUsesCellPads(module.itemId, protection?.itemId, spec.charger.batteryTerminals, pads)) {
        const chargerFuseRatingMa = standardFuseRatingFor(spec.charger.maxChargeMa)
        const chargerFuse = `${module.label} ${chargerFuseRatingMa ? formatCurrentMa(chargerFuseRatingMa) : 'rated'} charger branch fuse`
        const cellNegative = pads?.cellNegative ?? 'B-'
        rows.push({ from: '+BATT bus', fromTerminal: '+BATT', to: chargerFuse, toTerminal: 'Input', purpose: 'DC-rated charger branch protection' })
        rows.push({ from: chargerFuse, fromTerminal: 'Output', to: module.label, toTerminal: spec.charger.batteryTerminals[0], purpose: 'Protected charge positive' })
        rows.push(pads?.protectedNegative && protection
          ? { from: protection.label, fromTerminal: pads.protectedNegative, to: module.label, toTerminal: spec.charger.batteryTerminals[1], purpose: `Protected charge return; never connect the charger negative to ${cellNegative}` }
          : { from: 'Common ground bus', fromTerminal: 'GND', to: module.label, toTerminal: spec.charger.batteryTerminals[1], purpose: `Charge return joins system ground only after protection; never land it on ${cellNegative}` })
      }
    }
  }

  const supply = plan.controllerSupply
  if (supply && items.some((item) => item.id === supply.itemId)) {
    const source = planSourceLabel(supply.source)
    const terminals = converterTerminals(supply.terminals)
    const fuse = `${supply.label} ${supply.inputFuse.ratingMa ? formatCurrentMa(supply.inputFuse.ratingMa) : 'rated'} input fuse`
    const wire = supply.inputConductor ? `AWG ${supply.inputConductor.awg} copper` : 'rated copper'
    // On a 12 V LED build the buck shares the LED supply: it is tapped at that
    // supply's terminals, ahead of the LED main fuse, through its own fuse.
    const sharedSupply = supply.sourceSupplyId ? supplyLabelFor(plan, supply.sourceSupplyId) : undefined
    const from = sharedSupply ?? source
    rows.push({ from, fromTerminal: supply.source.kind === 'battery' ? '+BATT' : sharedSupply ? '+V' : '+', to: fuse, toTerminal: 'Input', purpose: `Converter input positive, fused at the source${sharedSupply ? ' terminal ahead of the LED main fuse' : ''}; ${wire}` })
    rows.push({ from: fuse, fromTerminal: 'Output', to: supply.label, toTerminal: terminals.inputPositive, purpose: `Converter input positive; ${wire}` })
    rows.push({ from, fromTerminal: supply.source.kind === 'battery' ? 'P- / GND' : sharedSupply ? '-V' : '-', to: supply.label, toTerminal: terminals.inputNegative, purpose: `Converter input negative; ${wire}` })
    rows.push({ from: supply.label, fromTerminal: terminals.outputPositive, to: controller, toTerminal: supply.powerInPinLabel ?? '5 V input', purpose: `Controller power at ${supply.outputVoltage} V${supply.adjustable ? "; set the converter's output before connecting" : ''}` })
    rows.push({ from: supply.label, fromTerminal: terminals.outputNegative, to: 'Common ground bus', toTerminal: 'GND', purpose: 'Converter negative; joins the controller and LED grounds' })
  } else if (battery?.output?.spec.output) {
    const output = battery.output.spec.output
    rows.push({ from: battery.output.label, fromTerminal: output.terminals.find((terminal) => terminal.includes('+')) ?? '5V+', to: controller, toTerminal: exactBoard?.pins?.find((pin) => pin.role === 'power-in')?.label ?? '5 V input', purpose: 'Controller power from integrated pack output' })
    rows.push({ from: battery.output.label, fromTerminal: output.terminals.find((terminal) => terminal.includes('-')) ?? '5V-', to: 'Common ground bus', toTerminal: 'GND', purpose: 'Controller and LED common negative' })
  } else if (exactBoard?.hasUsb === false) {
    const input = exactBoard.pins?.find((pin) => pin.role === 'power-in')?.label ?? '5 V input'
    rows.push({ from: 'Regulated 5 V supply', fromTerminal: '+5V', to: controller, toTerminal: input, purpose: 'Controller power only; the board has no USB' })
  } else {
    rows.push({ from: 'USB-C power source', fromTerminal: 'USB-C', to: controller, toTerminal: 'USB-C power', purpose: 'Controller power only' })
  }

  for (const item of nonOutputs) {
    // Power-path parts are wired by the power rows below. A controller ground
    // row to one would put the controller's GND on a converter's or BMS's
    // terminal by name, which is not where it joins.
    if (POWER_PATH_KINDS.has(item.kind)) continue
    // A contactor joins no controller line: its coil rows come from the AC plan below.
    if (item.kind === 'contactor') continue
    for (const pin of item.pins) {
      rows.push({
        from: controller,
        fromTerminal: boardTerminal(pin),
        to: item.title,
        toTerminal: pin.label,
        purpose: 'Signal',
      })
    }
    // A line on a GPIO expander or an external ADC runs to that part, not the controller.
    for (const line of item.providerLines ?? []) {
      const provider = items.find((entry) => entry.id === line.providerItemId)
      if (!provider) continue
      rows.push({ from: provider.title, fromTerminal: line.pinLabel, to: item.title, toTerminal: line.label, purpose: 'Signal' })
    }
    if (item.kind === 'pot-input') {
      // A pot takes the rail of whatever reads it: 5 V on a 5 V-logic board.
      const rail = Number(item.facts.supplyVoltage) >= 4.5 ? '5V' : '3V3'
      rows.push({ from: controller, fromTerminal: rail, to: item.title, toTerminal: rail, purpose: 'Logic power' })
    } else if (item.kind === 'mic-input' || item.kind === 'rtc-input') {
      rows.push({ from: controller, fromTerminal: '3V3', to: item.title, toTerminal: item.kind === 'mic-input' ? 'VDD' : '3V3', purpose: 'Logic power' })
    } else if (item.kind === 'amplifier' && item.facts.stage === 'power') {
      // A power amplifier's supply is read off the terminal it prints. A 12 V
      // board is powered from its own supply: the controller has no 12 V to
      // give it, and a row naming the controller would say it did.
      const pads = partById(String(item.facts.partId ?? ''))?.pinLabelsLeftToRight ?? []
      rows.push(pads.includes('+12V')
        ? { from: 'Amplifier 12 V supply', fromTerminal: '+12V', to: item.title, toTerminal: '+12V', purpose: 'Amplifier power — not from the controller' }
        : { from: controller, fromTerminal: '5V / VIN', to: item.title, toTerminal: '+5V', purpose: 'Module power' })
      // Fed by a DAC, the amplifier's only signal is the DAC's line out. It
      // has no GPIO row, so without this the table would show it unconnected.
      if ((item.facts.feed === 'dac' || item.facts.feed === 'dfPlayer') && item.facts.fedBy) {
        rows.push({ from: String(item.facts.fedBy), fromTerminal: 'Line out (L/R)', to: item.title, toTerminal: 'Line in (L/R)', purpose: 'Line-level audio' })
      }
    } else if (item.kind === 'amplifier' && item.facts.stage === 'player') {
      // The module prints VCC, not VIN. 5 V is the recommended supply.
      const player = uartPlayerSpec(item.facts.partId)
      rows.push({
        from: controller,
        fromTerminal: '5V / VIN',
        to: item.title,
        toTerminal: 'VCC',
        purpose: player ? `Module power, ${uartPlayerSupplyLabel(player)}; 5 V recommended` : 'Module power',
      })
    } else if (item.kind === 'amplifier' || item.kind === 'line-input') {
      // A class-D amp's output power is its supply power, so 3.3 V here reads
      // as a weak speaker rather than as a wiring mistake.
      rows.push({
        from: controller,
        fromTerminal: '5V / VIN',
        to: item.title,
        toTerminal: item.kind === 'line-input' ? '5V' : 'VIN',
        purpose: 'Module power',
      })
    } else if (item.kind === 'sd-card') {
      const supplyVoltage = Number(item.facts.supplyVoltage ?? 5)
      rows.push({
        from: controller,
        fromTerminal: supplyVoltage === 3.3 ? '3V3' : '5V / VIN',
        to: item.title,
        toTerminal: supplyVoltage === 3.3 ? '3V3' : 'VCC',
        purpose: 'Module power',
      })
    } else {
      rows.push(...supplyPadRows(item, controller))
    }
    rows.push(...lampConnectionRows(item, controller))
    // A panel SSR's control ground is printed A2-, not GND.
    const groundTerminal = typeof item.facts.groundTerminal === 'string' ? item.facts.groundTerminal : 'GND'
    rows.push({ from: controller, fromTerminal: 'GND', to: item.title, toTerminal: groundTerminal, purpose: 'Common ground reference' })
    // A two-board part is wired from the controller to its left board; the
    // right board joins those same lines, or it never hears the bus.
    for (const pad of sharedPadsAcrossBoards(String(item.facts.partId ?? ''))) {
      rows.push({ from: item.title, fromTerminal: `L:${pad}`, to: item.title, toTerminal: `R:${pad}`, purpose: 'Right board shares this line' })
    }
  }
  rows.push(...mainsConnectionRows(items, plan))

  const lines = ledLines(outputs)
  lines.forEach(({ item, kind, pin, pad }, lineIndex) => {
    if (!pin) return
    const isClock = kind === 'clock'
    const outputPlan = includedPlanOutputs.find((output) => output.itemId === item.id)
    const chip = shifterSpec ? Math.floor(lineIndex / shifterSpec.channels) + 1 : 0
    const channelPads = shifterSpec?.channelPads[lineIndex % shifterSpec.channels]
    const shifter = shifterSpec ? `${shifterSpec.device} level shifter ${chip}` : controller
    const resistor = `${item.title} 330 ohm ${kind} resistor`
    const extenderPartId = typeof item.facts.dataLinkPartId === 'string' ? item.facts.dataLinkPartId : ''
    const extenderLabel = extenderPartId ? (partById(extenderPartId)?.label ?? 'Pixel Data Extender TX/RX pair') : ''
    const railVolts = Number(item.facts.nominalVoltage ?? 5)
    if (shifterSpec && channelPads) {
      rows.push({ from: controller, fromTerminal: boardTerminal(pin), to: shifter, toTerminal: channelPads.in, purpose: `3.3 V LED ${kind}` })
      rows.push({ from: shifter, fromTerminal: channelPads.out, to: resistor, toTerminal: 'Input', purpose: `5 V conditioned LED ${kind}` })
    } else {
      // A 5 V-logic board drives the data at the pixels' level, with no shifter between.
      rows.push({ from: controller, fromTerminal: boardTerminal(pin), to: resistor, toTerminal: 'Input', purpose: `${item.facts.dataLine !== undefined ? '5 V' : '3.3 V'} LED ${kind}` })
    }
    if (isClock) {
      rows.push({ from: resistor, fromTerminal: 'Output', to: item.title, toTerminal: pad, purpose: 'Series-protected LED clock' })
    } else if (extenderPartId) {
      rows.push({ from: resistor, fromTerminal: 'Output', to: `${item.title} ${extenderLabel} TX`, toTerminal: 'DATA', purpose: 'Series-protected pixel data into transmitter' })
      rows.push({ from: `${item.title} ${extenderLabel} TX`, fromTerminal: 'A', to: `${item.title} ${extenderLabel} RX`, toTerminal: 'A', purpose: 'Twisted differential conductor A' })
      rows.push({ from: `${item.title} ${extenderLabel} TX`, fromTerminal: 'B', to: `${item.title} ${extenderLabel} RX`, toTerminal: 'B', purpose: 'Twisted differential conductor B' })
      rows.push({ from: `${item.title} ${extenderLabel} TX`, fromTerminal: 'GND', to: `${item.title} ${extenderLabel} RX`, toTerminal: 'GND', purpose: 'Twisted common-reference conductor; bond grounds even with separate supplies' })
      rows.push({ from: logicPower.from, fromTerminal: logicPower.terminal, to: `${item.title} ${extenderLabel} TX`, toTerminal: '+', purpose: `Transmitter power${logicPower.purpose}` })
      // The receiver runs from the LED side's own rail when its range takes it.
      const receiverVolts = railVolts <= (partById(extenderPartId)?.pixelDataExtender?.supplyMaxV ?? 5) ? railVolts : 5
      rows.push({ from: `${item.title} LED-side ${receiverVolts} V distribution`, fromTerminal: railNetLabel(receiverVolts), to: `${item.title} ${extenderLabel} RX`, toTerminal: '+', purpose: 'Receiver power; do not join separate supply positive outputs' })
      rows.push({
        from: `${item.title} ${extenderLabel} RX`, fromTerminal: 'DATA', to: item.title, toTerminal: 'DIN',
        purpose: outputPlan?.operatingCurrentCapMa != null
          ? `Recovered 5 V pixel data; configured FastLED current limit ${formatCurrentMa(outputPlan.operatingCurrentCapMa)}`
          : 'Recovered 5 V pixel data',
      })
    } else {
      rows.push({
        from: resistor,
        fromTerminal: 'Output',
        to: item.title,
        toTerminal: pad,
        purpose: outputPlan?.operatingCurrentCapMa != null
          ? `Series-protected LED data; configured FastLED current limit ${formatCurrentMa(outputPlan.operatingCurrentCapMa)}`
          : 'Series-protected LED data',
      })
    }
    // A chip with one /OE for every channel (the 74HCT245) gets one enable row.
    const channelIndex = shifterSpec ? lineIndex % shifterSpec.channels : 0
    const sharedEnable = shifterSpec && channelPads && shifterSpec.channelPads.slice(0, channelIndex).some((pads) => pads.oe === channelPads.oe)
    if (shifterSpec && channelPads && !sharedEnable) rows.push({ from: shifter, fromTerminal: channelPads.oe, to: 'Common ground bus', toTerminal: 'GND', purpose: 'Enable level-shifter channel' })
    const backup = isClock ? undefined : backupDataInput(item.facts.chipset)
    if (backup) rows.push({ from: item.title, fromTerminal: backup, to: item.title, toTerminal: 'GND', purpose: "Backup data input tied to ground at the strip's first pixel" })
  })
  if (outputs.length > 0) {
    rows.push({ from: controller, fromTerminal: 'GND', to: 'Common ground bus', toTerminal: 'GND', purpose: 'Common ground reference' })
    for (let chip = 1; shifterSpec && chip <= Math.ceil(lines.length / shifterSpec.channels); chip += 1) {
      rows.push({ from: logicPower.from, fromTerminal: logicPower.terminal, to: `${shifterSpec.device} level shifter ${chip}`, toTerminal: shifterSpec.vccPad, purpose: `Level-shifter power${logicPower.purpose}` })
      rows.push({ from: 'Common ground bus', fromTerminal: 'GND', to: `${shifterSpec.device} level shifter ${chip}`, toTerminal: shifterSpec.gndPad, purpose: 'Level-shifter ground' })
      // Every logic chip's datasheet asks for a bypass capacitor at its supply pins.
      const bypass = `${shifterSpec.device} level shifter ${chip} ${LEVEL_SHIFTER_BYPASS_NAME}`
      rows.push({ from: `${shifterSpec.device} level shifter ${chip}`, fromTerminal: shifterSpec.vccPad, to: bypass, toTerminal: '1', purpose: 'Bypass capacitor across the chip supply; leads as short as possible' })
      rows.push({ from: `${shifterSpec.device} level shifter ${chip}`, fromTerminal: shifterSpec.gndPad, to: bypass, toTerminal: '2', purpose: 'Bypass capacitor return' })
      const usedChannels = Math.min(shifterSpec.channels, lines.length - ((chip - 1) * shifterSpec.channels))
      const ties = levelShifterChipTies(shifterSpec, usedChannels)
      for (const pad of ties.high) {
        rows.push({ from: logicPower.from, fromTerminal: logicPower.terminal, to: `${shifterSpec.device} level shifter ${chip}`, toTerminal: pad, purpose: 'Tie high (sets the data direction or holds an unused input)' })
      }
      for (const pad of ties.low) {
        rows.push({ from: 'Common ground bus', fromTerminal: 'GND', to: `${shifterSpec.device} level shifter ${chip}`, toTerminal: pad, purpose: 'Tie low (an unused input must not float)' })
      }
    }
  }

  const includedInjections = includedPlanOutputs.flatMap((output) => output.injections)
  const includedInjectionIds = new Set(includedInjections.map((injection) => injection.id))
  for (const supply of plan.totals?.supplies ?? []) {
    const supplyInjections = includedInjections.filter((injection) =>
      injection.supplyId === supply.id && includedInjectionIds.has(injection.id))
    if (supplyInjections.length === 0) continue
    const supplyLabel = supplyLabelFor(plan, supply.id)
    const distribution = `${supplyLabel} fuse-block distribution`
    const mainFuse = `${supplyLabel} ${supply.trunk.mainFuse.ratingMa ? formatCurrentMa(supply.trunk.mainFuse.ratingMa) : 'rated'} main fuse`
    const trunkWire = supply.trunk.conductor ? `AWG ${supply.trunk.conductor.awg}` : 'rated'
    if (supply.converter) {
      const converter = supply.converter
      const source = planSourceLabel(converter.source)
      const terminals = converterTerminals(converter.terminals)
      const inputFuse = `${supplyLabel} ${converter.inputFuse.ratingMa ? formatCurrentMa(converter.inputFuse.ratingMa) : 'rated'} input fuse`
      const inputWire = converter.inputConductor ? `AWG ${converter.inputConductor.awg}` : 'rated'
      if (!converter.integrated) {
        rows.push({ from: source, fromTerminal: converter.source.kind === 'battery' ? '+BATT' : '+', to: inputFuse, toTerminal: 'Input', purpose: `Converter input positive, fused at the source; ${inputWire} copper` })
        rows.push({ from: inputFuse, fromTerminal: 'Output', to: supplyLabel, toTerminal: terminals.inputPositive, purpose: `Converter input positive; ${inputWire} copper` })
        rows.push({ from: converter.source.kind === 'battery' ? 'Common ground bus' : source, fromTerminal: converter.source.kind === 'battery' ? 'GND / P-' : '-', to: supplyLabel, toTerminal: terminals.inputNegative, purpose: `Converter input negative; ${inputWire} copper` })
      }
      if (converter.isolated && terminals.frameGround) rows.push({ from: 'Protective earth / metal enclosure', fromTerminal: 'PE', to: supplyLabel, toTerminal: terminals.frameGround, purpose: converter.source.kind === 'battery' ? 'Converter case bond; battery has no protective earth' : 'Converter case protective-earth bond' })
      rows.push({ from: supplyLabel, fromTerminal: terminals.outputNegative, to: distribution, toTerminal: 'Common negative bus', purpose: converter.isolated ? 'Isolated output return; bond to common ground at this distribution point' : 'Common-negative converter return' })
    }
    const rail = railNetLabel(supply.voltage)
    rows.push({ from: supplyLabel, fromTerminal: supply.converter ? converterTerminals(supply.converter.terminals).outputPositive : rail, to: mainFuse, toTerminal: 'Input', purpose: `DC supply positive; fuse at the supply terminal, ${trunkWire} copper` })
    rows.push({ from: mainFuse, fromTerminal: 'Output', to: distribution, toTerminal: 'Positive input stud', purpose: `Protected ${trunkWire} trunk, ${supply.trunk.oneWayLengthMm} mm` })
    if (!supply.converter) {
      rows.push({ from: supplyLabel, fromTerminal: 'GND', to: distribution, toTerminal: 'Common negative bus', purpose: `DC supply return, ${trunkWire} copper` })
    }
    for (const injection of supplyInjections) {
      const destination = `${injection.outputTitle} ${injection.role} injection @ ${injectionLocation(injection)}`
      const fuse = `${destination} ${injection.fuse.ratingMa ? formatCurrentMa(injection.fuse.ratingMa) : 'rated'} branch fuse`
      const capacitor = `${destination} ${capacitorText(supply.voltage).replace(',', '')} electrolytic capacitor`
      rows.push({ from: distribution, fromTerminal: `${rail} bus`, to: fuse, toTerminal: 'Input', purpose: `${formatCurrentMa(injection.designCurrentMa)} protected branch` })
      rows.push({ from: fuse, fromTerminal: 'Output', to: capacitor, toTerminal: '+', purpose: 'Fused capacitor positive' })
      rows.push({ from: distribution, fromTerminal: 'Common negative bus', to: capacitor, toTerminal: '-', purpose: 'Capacitor negative and branch return' })
      rows.push({ from: capacitor, fromTerminal: '+', to: destination, toTerminal: rail, purpose: `Power injection via ${injection.conductor ? `AWG ${injection.conductor.awg}` : 'rated'} copper pair` })
      rows.push({ from: capacitor, fromTerminal: '-', to: destination, toTerminal: 'GND', purpose: 'Power-injection return' })
    }
  }
  const includedSupplyIds = [...new Set(includedInjections.map((injection) => injection.supplyId).filter(Boolean))]
  for (const supplyId of includedSupplyIds.slice(1)) {
    const converter = plan.totals?.supplies.find((supply) => supply.id === supplyId)?.converter
    rows.push({ from: supplyLabelFor(plan, String(supplyId)), fromTerminal: converter ? converterTerminals(converter.terminals).outputNegative : 'GND', to: 'Common ground bus', toTerminal: 'GND', purpose: 'Shared data-reference ground; keep each zone\'s positive rail isolated' })
  }
  return rows
}

/**
 * Physical parts one manifest item stands for. Most items are one part; a
 * Button Bank is one node for every button row, each a switch to buy. A Stereo
 * VU Meter is already two items, one per rail.
 */
export function bomUnitCount(item: HardwareManifestItem): number {
  const buttons = Number(item.facts.buttonCount)
  return Number.isInteger(buttons) && buttons > 0 ? buttons : 1
}

export function buildBomRows(
  manifest: HardwareManifest,
  plan: ElectricalPlanSummary,
  _buildProfile: BuildProfile,
  exactBoard?: PhysicalBoardProfile,
  includedItemIds?: Set<string>,
): BuildBomRow[] {
  const include = (item: HardwareManifestItem) => !includedItemIds || includedItemIds.has(item.id)
  const items = manifest.primaryItems.filter(include)
  const rows: BuildBomRow[] = []
  const outputPlanByItemId = new Map(plan.outputs.map((output) => [output.itemId, output]))
  if (exactBoard) rows.push({ quantity: '1', item: exactBoard.label, specification: boardDataProvenance(exactBoard), status: 'configured' })
  for (const item of items) {
    if (item.kind === 'battery-pack') continue
    if (item.kind === 'power-converter' && item.facts.role === 'led-rail') continue
    const outputPlan = outputPlanByItemId.get(item.id)
    const limit = outputPlan?.operatingCurrentCapMa != null
      ? `; configured FastLED current limit ${formatCurrentMa(outputPlan.operatingCurrentCapMa)}; uncapped full-white ceiling ${formatCurrentMa(outputPlan.designCurrentMa)}`
      : ''
    rows.push({ quantity: String(bomUnitCount(item)), item: item.title, specification: `${item.subtitle}${limit}`, status: 'configured' })
  }
  rows.push(...mainsBomRows(items, plan))
  for (const { item, feed, count } of buttonLampLoads(items)) {
    if (!feed.seriesOhms) continue
    rows.push({ quantity: String(count), item: 'Lamp resistor', specification: `${feed.seriesOhms} ohm, 1/4 W, in series with each ${item.title} lamp's ${feed.positivePad}`, status: 'calculated' })
  }
  if (plan.battery && items.some((item) => item.id === plan.battery!.packItemId)) {
    const battery = plan.battery
    rows.push({ quantity: String(battery.pack.cellCount), item: battery.pack.label, specification: `${battery.pack.series}S${battery.pack.parallel}P matched pack; ${battery.pack.nominalV} V nominal, ${battery.pack.capacityAh} Ah, ${battery.pack.energyWh} Wh`, status: 'configured' })
    rows.push({ quantity: '1', item: 'Battery main fuse and insulated holder', specification: battery.mainFuse.ratingMa && battery.mainFuseClass ? `${formatCurrentMa(battery.mainFuse.ratingMa)} ${battery.mainFuseClass.label}, ${battery.mainFuseClass.maximumVoltageV} V DC / ${battery.mainFuseClass.interruptRatingA} A interrupting minimum; limited by ${battery.limitedBy}` : battery.mainFuse.unresolvedReason ?? 'Unresolved battery fuse class or rating', status: battery.mainFuse.ratingMa && battery.mainFuseClass ? 'calculated' : 'unresolved' })
    const bomPads = battery.protection?.spec.protection
      ? protectionPads(
        battery.protection.spec.protection.powerTerminals,
        battery.output?.itemId === battery.protection.itemId ? battery.output.spec.output?.terminals ?? [] : [],
      )
      : undefined
    const cellPositiveName = bomPads?.cellPositive ?? 'B+'
    const cellNegativeName = bomPads?.cellNegative ?? 'B-'
    const protectedNegativeName = bomPads?.protectedNegative ?? 'P-'
    rows.push({ quantity: '3 runs', item: 'Battery pack conductors', specification: battery.trunkConductor ? `AWG ${battery.trunkConductor.awg} copper minimum for ${cellPositiveName}, +BATT and ${protectedNegativeName}` : 'Unresolved battery conductor size', status: battery.trunkConductor ? 'calculated' : 'unresolved' })
    if (battery.charger) {
      const chargeSpec = battery.charger.spec.charger!
      const onCellPads = chargerUsesCellPads(battery.charger.itemId, battery.protection?.itemId, chargeSpec.batteryTerminals, bomPads)
      if (!onCellPads) {
        const chargerFuseRatingMa = standardFuseRatingFor(chargeSpec.maxChargeMa)
        rows.push({ quantity: '1', item: 'Charger branch fuse and holder', specification: chargerFuseRatingMa ? `${formatCurrentMa(chargerFuseRatingMa)} DC-rated for ${formatCurrentMa(chargeSpec.maxChargeMa)} maximum charge current at 75% loading` : `Unresolved for ${formatCurrentMa(chargeSpec.maxChargeMa)} maximum charge current`, status: chargerFuseRatingMa ? 'calculated' : 'unresolved' })
        rows.push({ quantity: '2 runs', item: 'Charger branch conductors', specification: `From +BATT and ${protectedNegativeName}; never from ${cellNegativeName}`, status: 'calculated' })
      }
      if (chargeSpec.inputProtocols.includes('USB-C')) rows.push({ quantity: '1', item: 'USB-C PD charger and cable', specification: `${chargeSpec.inputMaxW} W minimum${chargeSpec.inputMaxW >= 100 ? '; 5 A e-marked cable' : ''}`, status: 'configured' })
    }
    if (battery.balance) rows.push({ quantity: '1', item: "Board's own balance harness", specification: `Connect ${battery.balance.spec.balance!.balanceTerminals.join(', ')} in the board's printed order`, status: 'configured' })
  }
  const supply = plan.controllerSupply
  if (supply && items.some((item) => item.id === supply.itemId)) {
    rows.push({
      quantity: '1',
      item: `${supply.label} input fuse and inline holder`,
      specification: supply.inputFuse.ratingMa
        ? `${formatCurrentMa(supply.inputFuse.ratingMa)} DC-rated blade or glass fuse at the ${planSourceLabel(supply.source)}; carries the converter's full rated input of ${formatCurrentMa(supply.inputCurrentMa)} at 75% loading`
        : supply.inputFuse.unresolvedReason ?? 'Unresolved input fuse rating',
      status: supply.inputFuse.ratingMa ? 'calculated' : 'unresolved',
    })
    rows.push({
      quantity: '2 runs',
      item: `${supply.label} input conductors (+ and -)`,
      specification: supply.inputConductor
        ? `AWG ${supply.inputConductor.awg} / ${supply.inputConductor.crossSectionMm2} mm2 ${supply.inputConductor.material} minimum from the ${planSourceLabel(supply.source)}`
        : 'Unresolved input conductor size',
      status: supply.inputConductor ? 'calculated' : 'unresolved',
    })
  }
  const outputs = plan.outputs.filter((output) => items.some((item) => item.id === output.itemId))
  const lines = ledLines(items.filter((item) => item.kind === 'matrix-output'))
  const clocked = lines.some((line) => line.kind === 'clock')
  if (outputs.length > 0) {
    const bomShifter = levelShifterSpec(String(items.find((item) => item.kind === 'matrix-output')?.facts.levelShifterPartId ?? ''))
    if (bomShifter) {
      rows.push({
        quantity: String(Math.ceil(lines.length / bomShifter.channels)),
        item: `${bomShifter.device} level shifter`,
        specification: `${bomShifter.supplyMinV}-${bomShifter.supplyMaxV} V supply, input high from ${bomShifter.inputHighMinV} V; one channel per LED data${clocked ? ' or clock line' : ' route'}`,
        status: 'calculated',
      })
      rows.push({
        quantity: String(Math.ceil(lines.length / bomShifter.channels)),
        item: `Level-shifter ${LEVEL_SHIFTER_BYPASS_NAME}`,
        specification: `${LEVEL_SHIFTER_BYPASS_SPEC}; one across each ${bomShifter.device}'s ${bomShifter.vccPad} and ${bomShifter.gndPad} pins, as close to the chip as it fits`,
        status: 'calculated',
      })
    }
    rows.push({ quantity: String(lines.length), item: clocked ? 'Data and clock line resistor' : 'Data-line resistor', specification: `330 ohm at each LED data ${clocked ? 'and clock ' : ''}entry`, status: 'calculated' })
    // One line per link part: each names its own pair, supply range and conductors.
    const linkPartIds = [...new Set(items.map((item) => item.facts.dataLinkPartId).filter((id): id is string => typeof id === 'string'))]
    for (const linkPartId of linkPartIds) {
      const link = partById(linkPartId)
      const spec = link?.pixelDataExtender
      if (!link || !spec) continue
      const count = items.filter((item) => item.facts.dataLinkPartId === linkPartId).length
      rows.push({ quantity: String(count), item: link.label, specification: `Matched one-wire transmitter and receiver; power both ends from ${spec.supplyMinV}-${spec.supplyMaxV} V`, status: 'configured' })
      rows.push({
        quantity: `${count} run${count === 1 ? '' : 's'}`,
        item: 'Differential pixel-data cable',
        specification: `${conductorCountWord(spec.pairConductors.length)} twisted conductors: ${conductorPhrase(spec.pairConductors)}; maximum ${Math.round(spec.maxDistanceMeters * 3.28084)} ft / ${spec.maxDistanceMeters} m per manufacturer`,
        status: 'configured',
      })
    }
  }
  if (plan.totals && outputs.length > 0) {
    const outputIds = new Set(outputs.map((output) => output.itemId))
    const includedInjectionIds = new Set(outputs.flatMap((output) => output.injections.map((injection) => injection.id)))
    const supplies = plan.totals.supplies.filter((supply) => supply.outputIds.some((id) => outputIds.has(id))
      && supply.injectionIds.some((id) => includedInjectionIds.has(id)))
    if (plan.totals.source && supplies.some((supply) => supply.converter)) {
      rows.push({
        quantity: '1',
        item: `Recommended ${plan.totals.source.voltage} V DC source`,
        specification: `${formatCurrentMa(plan.totals.source.recommendedCurrentMa)}, ${plan.totals.source.recommendedWattage} W continuous for the converter inputs${plan.controllerSupply ? ' and controller converter' : ''}`,
        status: 'calculated',
      })
    }
    for (const supply of supplies) {
      const sizingBasis = `derived from the ${formatCurrentMa(supply.designCurrentMa)} full-white load with ${plan.totals.headroomPercent}% target headroom; a FastLED current limit does not reduce it`
      if (supply.converter) {
        const converter = supply.converter
        if (!converter.integrated) rows.push({
          quantity: '1',
          item: converter.label,
          specification: `${planSourceVoltageLabel(converter.source)} in, ${converter.outputVoltage} V out; ${formatCurrentMa(converter.deratedCurrentMa)} continuous at 40 C (${formatCurrentMa(converter.ratedCurrentMa)} nameplate); ${sizingBasis}`,
          status: 'configured',
        })
        if (!converter.integrated) rows.push({
          quantity: '1',
          item: `${supplyLabelFor(plan, supply.id)} input fuse and holder`,
          specification: converter.inputFuse.ratingMa
            ? `${formatCurrentMa(converter.inputFuse.ratingMa)} DC-rated fuse at the ${converter.sourceVoltage} V source; planned converter input ${formatCurrentMa(converter.inputCurrentMa)}`
            : converter.inputFuse.unresolvedReason ?? 'Unresolved converter input fuse rating',
          status: converter.inputFuse.ratingMa ? 'calculated' : 'unresolved',
        })
        if (!converter.integrated) rows.push({
          quantity: '2 runs',
          item: `${supplyLabelFor(plan, supply.id)} input conductors (+ and -)`,
          specification: converter.inputConductor
            ? `AWG ${converter.inputConductor.awg} / ${converter.inputConductor.crossSectionMm2} mm2 ${converter.inputConductor.material} minimum from the ${converter.sourceVoltage} V source`
            : 'Unresolved converter input conductor size',
          status: converter.inputConductor ? 'calculated' : 'unresolved',
        })
      } else {
        const controllerShare = supply.controllerInputMa
          ? `; includes the controller converter's ${formatCurrentMa(supply.controllerInputMa)} rated input`
          : ''
        rows.push({ quantity: '1', item: `Recommended ${supply.voltage} V DC power supply ${supplyNumber(supply.id)}`, specification: `${supply.voltage} V, ${formatCurrentMa(supply.recommendedCurrentMa)}, ${supply.recommendedWattage} W continuous; ${sizingBasis}${controllerShare}`, status: 'calculated' })
      }
      const zone = supply.id.replace('supply-', '')
      const { mainFuse, conductor } = supply.trunk
      rows.push({
        quantity: '1',
        item: `${supply.converter ? `Converter zone ${zone}` : `PSU ${zone}`} main fuse and holder`,
        specification: mainFuse.ratingMa
          ? `${formatCurrentMa(mainFuse.ratingMa)} DC-rated bolt-down fuse (MIDI/ANL class) in an insulated holder at the supply positive; carries ${formatCurrentMa(supply.trunk.sizingCurrentMa)} at 75% loading`
          : mainFuse.unresolvedReason ?? 'Unresolved main fuse rating',
        status: mainFuse.ratingMa ? 'calculated' : 'unresolved',
      })
      rows.push({
        quantity: '2 runs',
        item: `${supply.converter ? `Converter zone ${zone}` : `PSU ${zone}`} trunk conductors (+ and -)`,
        specification: conductor
          ? `AWG ${conductor.awg} / ${conductor.crossSectionMm2} mm2 ${conductor.material} minimum, ${supply.trunk.oneWayLengthMm} mm one-way, ring lugs rated for the cable; ${formatVolts(conductor.voltageDrop)} calculated drop`
          : 'Unresolved trunk conductor size',
        status: conductor ? 'calculated' : 'unresolved',
      })
      const feedCount = supply.injectionIds.filter((id) => includedInjectionIds.has(id)).length
      for (const [blockIndex, block] of fuseBlockAllocations(feedCount).entries()) {
        rows.push({
          quantity: '1',
          // Named as the connection schedule names this supply's distribution.
          item: `${supplyLabelFor(plan, supply.id)} fuse block ${blockIndex + 1}`,
          specification: `${block.circuitCount}-circuit fixed fuse block with common negative bus; ${block.assignedFeedCount} circuit${block.assignedFeedCount === 1 ? '' : 's'} used`,
          status: 'calculated',
        })
      }
    }
    // One line per rail: a 12 V rail needs a 25 V part, never the 6.3 V one.
    for (const volts of [...new Set(supplies.map((supply) => supply.voltage))].sort((a, b) => a - b)) {
      const count = supplies.filter((supply) => supply.voltage === volts)
        .reduce((sum, supply) => sum + supply.injectionIds.filter((id) => includedInjectionIds.has(id)).length, 0)
      const capacitor = injectionCapacitorFor(volts)
      rows.push({
        quantity: String(count),
        item: `Power-output electrolytic capacitor${supplies.some((supply) => supply.voltage !== volts) ? ` (${volts} V zones)` : ''}`,
        specification: `${capacitorText(volts)}, good-quality low-ESR radial electrolytic${capacitor ? ` such as ${capacitor.partNumber}` : ''}; one correctly polarized across ${railNetLabel(volts)} and GND after every branch fuse`,
        status: capacitor ? 'calculated' : 'unresolved',
      })
    }
  }
  for (const output of outputs) {
    for (const injection of output.injections) {
      const location = `${injection.role} @ ${injectionLocation(injection)}`
      rows.push({ quantity: '1 run', item: `${output.title} ${location} feed conductor`, specification: injection.conductor ? `AWG ${injection.conductor.awg} / ${injection.conductor.crossSectionMm2} mm2 ${injection.conductor.material} minimum, ${injection.conductor.oneWayLengthMm} mm one-way, ${formatVolts(injection.conductor.voltageDrop)} calculated drop` : 'Unresolved conductor size', status: injection.conductor ? 'calculated' : 'unresolved' })
      rows.push({ quantity: '1', item: `${output.title} ${location} connector`, specification: injection.connectorMinimumMa ? `${formatCurrentMa(injection.connectorMinimumMa)} minimum continuous rating` : 'Unresolved connector rating', status: injection.connectorMinimumMa ? 'calculated' : 'unresolved' })
      rows.push({ quantity: '1', item: `${output.title} ${location} branch fuse`, specification: injection.fuse.ratingMa ? formatCurrentMa(injection.fuse.ratingMa) : injection.fuse.unresolvedReason ?? 'Unresolved fuse rating', status: injection.fuse.ratingMa ? 'calculated' : 'unresolved' })
    }
  }
  return rows
}

export function connectionsCsv(rows: BuildConnectionRow[], metadata?: BuildExportMetadata): string {
  const metadataHeaders = metadata ? ['Export status', 'Rule set', 'Safety'] : []
  return rowsToCsv(
    ['From', 'From terminal', 'To', 'To terminal', 'Purpose', ...metadataHeaders],
    rows.map((row) => [
      row.from,
      row.fromTerminal,
      row.to,
      row.toTerminal,
      row.purpose,
      ...(metadata ? [metadata.status, metadata.ruleSetVersion, metadata.safety] : []),
    ]),
  )
}

export function bomCsv(rows: BuildBomRow[], metadata?: BuildExportMetadata): string {
  const metadataHeaders = metadata ? ['Export status', 'Rule set', 'Safety'] : []
  return rowsToCsv(
    ['Quantity', 'Item', 'Specification', 'Status', ...metadataHeaders],
    rows.map((row) => [
      row.quantity,
      row.item,
      row.specification,
      row.status,
      ...(metadata ? [metadata.status, metadata.ruleSetVersion, metadata.safety] : []),
    ]),
  )
}
