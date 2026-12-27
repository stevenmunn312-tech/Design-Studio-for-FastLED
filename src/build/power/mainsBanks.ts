// The AC side of the power plan: banks of mains supplies switched by a relay
// channel or a contactor, and the breaker upstream of each switch.
//
// One pure rule set read by Graph Health (utils/mainsValidation.ts), the
// electrical plan and Build Diagram (electricalPlan.ts, through the manifest)
// and the connection and parts lists (buildExports.ts), so every surface quotes
// the same currents and raises the same problems.
//
// Figures come from the catalogue only. A supply with no `acInput` block, a
// relay with no `mainsSwitch` block, or a driver whose rating the catalogue
// does not state is reported as unknown with a warning, never passed. See
// docs/design/power-model.md#power-converters, "AC side: switched supply banks".

import { partById, type PartMainsSwitchSpec, type PartPowerSupplyAcInput } from '../parts/partCatalogue'
import { powerSupplies, powerSupplyName, powerSupplyPart } from '../../state/peripherals/powerSupply'
import { remoteChannelConflicts, remoteCoilDriver, sharedSupplyInfo } from './sharedSupply'
import { relayChannelCountForPart } from '../../state/peripherals/relayModule'
import {
  powerSwitchChannelInStrip,
  powerSwitchChannels,
  powerSwitchDims,
  powerSwitchSpec,
} from '../../state/peripherals/powerSwitch'
import {
  CONTACTOR_NODE_TYPE,
  channelRef,
  contactorSpec,
  declaredBreaker,
  mainsSwitchSpec,
  mainsVoltage,
  type BreakerCurve,
} from '../../state/peripherals/contactor'
import { ENCLOSURE_AMBIENT_C } from '../../state/peripherals/powerConverter'

/** The low end of the mains tolerance the steady current is sized at (IEC 60038: ±10%). */
export const MAINS_LOW_LINE = 0.9
/** The high end, where an inrush limited by the line voltage peaks. */
export const MAINS_HIGH_LINE = 1.1
/**
 * Share of an SSR's non-repetitive surge rating a load that surges at every
 * switch-on may use. Omron's SSR technical guide (capacitive loads) and the
 * G3MC datasheet both say half.
 */
export const REPETITIVE_SURGE_SHARE = 0.5
/** A breaker carries a continuous load at no more than 80% of its rating (NEC 210.20(A)). */
export const BREAKER_CONTINUOUS_SHARE = 0.8
/**
 * The lower bound of each IEC 60898-1 curve's instantaneous (magnetic) trip
 * band, in multiples of the rating: B 3-5, C 5-10, D 10-20.
 */
export const BREAKER_MAGNETIC_MIN: Readonly<Record<BreakerCurve, number>> = { B: 3, C: 5, D: 10 }

/** The one sentence every surface carries wherever a mains terminal appears. */
export const MAINS_WIRING_STATEMENT = 'Mains wiring must be done by a licensed electrician to local code, inside an enclosure, with the upstream breaker named here. This plan draws the low-voltage control side only and gives no mains wiring routes.'

interface NodeLike {
  id: string
  data: { nodeType: string; label?: unknown; properties: Record<string, unknown> }
}

export type MainsSeverity = 'blocking' | 'warning'

export interface MainsIssue {
  id: string
  severity: MainsSeverity
  /** The node whose inspector holds the fix. */
  nodeId: string
  nodeIds: string[]
  title: string
  message: string
  fix: string
  propertyKey?: string
  /** For a card whose node is not on every board that shows it. */
  nodeLabel?: string
}

/** One switching channel that can feed a bank: a relay channel or a contactor. */
export interface MainsSwitchChannel {
  ref: string
  nodeId: string
  nodeType: string
  channel: number
  /** "Relay Module channel 2", or the node's label for a one-channel part or a contactor. */
  title: string
  partId: string
  partLabel: string
  /** Absent on a relay part that states no mains ratings (the Songle-class modules). */
  spec?: PartMainsSwitchSpec
  /** What the output can switch, from the relay block; a contactor's contacts take either. */
  loadKind: 'ac' | 'dc' | 'ac-dc'
}

/** One supply's mains figures at the declared mains voltage. Null where the catalogue has none. */
export interface SupplyAcFigures {
  supplyId: string
  name: string
  partId?: string
  /** Full-load input current at the low end of the mains tolerance, A rms. */
  steadyA: number | null
  /** Peak inrush at the high end of the mains tolerance, A. */
  inrushA: number | null
  basis?: PartPowerSupplyAcInput['basis']
  /** The datasheet voltage the figures were read at. */
  datasheetVac?: number
  /** Full-load input power, rated output over the datasheet efficiency; null when it gives none. */
  inputW?: number | null
}

export interface MainsBank {
  ref: string
  switchNodeId: string
  channel: number
  title: string
  partId: string
  partLabel: string
  spec?: PartMainsSwitchSpec
  mainsVac: number
  supplies: SupplyAcFigures[]
  /** Null when any supply's figure is unknown. */
  steadyA: number | null
  inrushA: number | null
  /** Apparent input power, V × A. */
  inputVa: number | null
  /** Real full-load input power, W; null when any supply's efficiency is unknown. */
  inputW: number | null
  /** The inrush the switch allows for a load that surges every switch-on; null when it states none. */
  inrushLimitA: number | null
  /**
   * The heatsink an SSR needs at the 40 C enclosure for this bank, in C/W:
   * a number, null when it needs none, undefined when the part gives no table
   * or the current is unknown.
   */
  heatsinkCPerW?: number | null
}

/** The branch circuit feeding one switch node: every bank on it shares the breaker. */
export interface MainsCircuit {
  nodeId: string
  title: string
  mainsVac: number
  breakerA: number | null
  breakerCurve: BreakerCurve | null
  banks: MainsBank[]
  steadyA: number | null
  inrushA: number | null
}

/** How a contactor's coil is switched, for the diagram caption and the connection list. */
export interface CoilDrive {
  contactorId: string
  contactorTitle: string
  partLabel: string
  coilV: number
  coilMa: number
  coilTerminals: [string, string]
  driverRef: string
  driverNodeId?: string
  driverNodeType?: string
  driverTitle?: string
  /** The coil circuit, terminal to terminal, as the connection list prints it. */
  wiring: Array<{ from: string; fromTerminal: string; to: string; toTerminal: string; purpose: string }>
}

export interface MainsPlan {
  banks: MainsBank[]
  circuits: MainsCircuit[]
  coils: CoilDrive[]
  issues: MainsIssue[]
  recommendations: string[]
  assumptions: string[]
}

function round(value: number, places = 2): number {
  const scale = 10 ** places
  return Math.round(value * scale) / scale
}

export function formatAmps(value: number | null): string {
  return value === null ? 'unknown' : `${round(value, value < 10 ? 2 : 1)} A`
}

function nodeTitle(node: NodeLike): string {
  return String(node.data.label ?? node.data.nodeType)
}

/** The datasheet point nearest the mains voltage. */
function nearest(points: Array<[number, number]>, vac: number): [number, number] {
  return points.reduce((best, point) => Math.abs(point[0] - vac) < Math.abs(best[0] - vac) ? point : best)
}

/**
 * A catalogue supply's mains figures at `mainsVac`, or null for a supply the
 * catalogue gives none for (the user's own, or a part without `acInput`).
 *
 * Steady: the datasheet's input current at its nearest voltage, scaled to the
 * low end of the mains tolerance at the same input power. Inrush: the
 * datasheet peak scaled to the high end, since an inrush limiter's peak
 * follows the line voltage. Both stay the datasheet's basis (typical here).
 */
export function supplyAcFigures(props: Record<string, unknown>, mainsVac: number): Omit<SupplyAcFigures, 'supplyId' | 'name'> | null {
  const part = powerSupplyPart(props)
  const ac = part?.spec.acInput
  if (!part || !ac) return null
  const [currentV, currentA] = nearest(ac.currentA, mainsVac)
  const [inrushV, inrushA] = nearest(ac.inrushPeakA, mainsVac)
  const outputW = (part.spec.outputV * part.spec.ratedCurrentMa) / 1000
  return {
    partId: part.partId,
    steadyA: round((currentA * currentV) / (MAINS_LOW_LINE * mainsVac), 3),
    inrushA: round((inrushA * MAINS_HIGH_LINE * mainsVac) / inrushV, 2),
    basis: ac.basis,
    datasheetVac: currentV,
    inputW: ac.efficiency ? round(outputW / ac.efficiency, 0) : null,
  }
}

/** Every channel on the bench that can switch a supply bank's mains feed. */
export function mainsSwitchChannels<T extends NodeLike>(nodes: readonly T[]): MainsSwitchChannel[] {
  return nodes.flatMap((node): MainsSwitchChannel[] => {
    const props = node.data.properties
    const partId = String(props.partId ?? '')
    const part = partById(partId)
    if (node.data.nodeType === 'RelayOutput') {
      const count = relayChannelCountForPart(partId)
      return Array.from({ length: count }, (_, index) => ({
        ref: channelRef(node.id, index + 1),
        nodeId: node.id,
        nodeType: node.data.nodeType,
        channel: index + 1,
        title: count > 1 ? `${nodeTitle(node)} channel ${index + 1}` : nodeTitle(node),
        partId,
        partLabel: part?.label ?? partId,
        spec: part?.mainsSwitch,
        loadKind: part?.relay?.loadKind ?? 'ac-dc',
      }))
    }
    if (node.data.nodeType === CONTACTOR_NODE_TYPE) {
      return [{
        ref: node.id,
        nodeId: node.id,
        nodeType: node.data.nodeType,
        channel: 1,
        title: nodeTitle(node),
        partId,
        partLabel: part?.label ?? partId,
        spec: mainsSwitchSpec(partId),
        loadKind: 'ac-dc',
      }]
    }
    return []
  })
}

/** One channel that can switch a contactor's coil: a relay channel or a Power Switch channel. */
export interface CoilDriverChannel {
  ref: string
  nodeId: string
  nodeType: string
  channel: number
  title: string
}

export function coilDriverChannels<T extends NodeLike>(nodes: readonly T[]): CoilDriverChannel[] {
  return nodes.flatMap((node): CoilDriverChannel[] => {
    const props = node.data.properties
    if (node.data.nodeType === 'RelayOutput') {
      const count = relayChannelCountForPart(props.partId)
      return Array.from({ length: count }, (_, index) => ({
        ref: channelRef(node.id, index + 1),
        nodeId: node.id,
        nodeType: node.data.nodeType,
        channel: index + 1,
        title: count > 1 ? `${nodeTitle(node)} channel ${index + 1}` : nodeTitle(node),
      }))
    }
    if (node.data.nodeType === 'PowerSwitchOutput') {
      const channels = powerSwitchChannels(props.partId)
      return channels.map((channel) => ({
        ref: channelRef(node.id, channel.index + 1),
        nodeId: node.id,
        nodeType: node.data.nodeType,
        channel: channel.index + 1,
        title: channels.length > 1 ? `${nodeTitle(node)} channel ${channel.label ?? channel.index + 1}` : nodeTitle(node),
      }))
    }
    return []
  })
}

/** "10 A at 250 VAC or 30 V DC" → the DC limits a dry contact states, or null. */
export function relayDcRating(contactRating: string | undefined): { volts: number; amps: number } | null {
  if (!contactRating) return null
  const volts = /(\d+(?:\.\d+)?)\s*V\s*DC/i.exec(contactRating)
  const amps = /(\d+(?:\.\d+)?)\s*A\b/.exec(contactRating)
  return volts && amps ? { volts: Number(volts[1]), amps: Number(amps[1]) } : null
}

/** "10 A at 250 VAC ..." → the AC current a dry contact states, or null. */
export function relayAcRatingA(contactRating: string | undefined): number | null {
  if (!contactRating || !/VAC/i.test(contactRating)) return null
  const amps = /(\d+(?:\.\d+)?)\s*A\b/.exec(contactRating)
  return amps ? Number(amps[1]) : null
}

/** "6-28 V DC" and "15 A (module guidance ...)" → a MOSFET board's load limits, or null. */
export function mosfetLoadRating(loadSupply: string | undefined, continuousCurrent: string | undefined): { minV: number; maxV: number; amps: number } | null {
  const range = loadSupply ? /(\d+(?:\.\d+)?)\s*-\s*(\d+(?:\.\d+)?)\s*V/.exec(loadSupply) : null
  const amps = continuousCurrent ? /(\d+(?:\.\d+)?)\s*A\b/.exec(continuousCurrent) : null
  return range && amps ? { minV: Number(range[1]), maxV: Number(range[2]), amps: Number(amps[1]) } : null
}

/** The heatsink an SSR needs for `amps` at 40 C: the first table row at or above it. */
export function heatsinkFor(table: PartMainsSwitchSpec['heatsinkAt40C'], amps: number): number | null | undefined {
  if (!table || table.length === 0) return undefined
  const rows = [...table].sort((a, b) => a[0] - b[0])
  const row = rows.find(([current]) => current >= amps)
  return row ? row[1] : undefined
}

/** The inrush the switch allows for a load that surges at every switch-on. */
export function inrushLimitA(spec: PartMainsSwitchSpec | undefined): number | null {
  if (!spec) return null
  return spec.surgeBasis === 'non-repetitive' ? round(spec.surgePeakA * REPETITIVE_SURGE_SHARE, 1) : spec.surgePeakA
}

function sum(values: Array<number | null>): number | null {
  return values.some((value) => value === null) ? null : round(values.reduce<number>((total, value) => total + (value ?? 0), 0), 3)
}

function list(names: string[]): string {
  if (names.length <= 1) return names.join('')
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`
}

/** The switch named by a supply's `switchedBy`, when it is on the bench. */
export function supplySwitchRef(props: Record<string, unknown>): string {
  return typeof props.switchedBy === 'string' ? props.switchedBy.trim() : ''
}

/** One channel wired to more than one contactor coil. */
function sharedCoilIssue(ref: string, title: string, users: string[]): MainsIssue {
  return {
    id: `mains:${ref}:coil-shared`, severity: 'blocking', nodeId: users[0], nodeIds: users,
    title: `${title} drives more than one contactor coil`,
    message: 'One channel switches every coil it is wired to at once, and its rating is checked for one coil.',
    fix: 'Give each contactor its own channel under Coil driven by.',
    propertyKey: 'coilDriver',
  }
}

/** One channel wired to a supply bank's mains feed and a contactor coil. */
function doubleUseIssue(ref: string, title: string, switchNodeId: string, nodeIds: string[]): MainsIssue {
  return {
    id: `mains:${ref}:double-use`, severity: 'blocking', nodeId: switchNodeId, nodeIds,
    title: `${title} both switches mains and drives a contactor coil`,
    message: 'One relay channel cannot carry a supply bank\'s mains feed and a coil at the same time.',
    fix: 'Give the contactor coil its own channel, or move the supplies to the contactor under Switched by.',
  }
}

/**
 * Channels wired to two things where a board's partition cannot see it: the
 * channel and everything naming it are not all on one board. Read over the
 * whole root graph, with the one-board rules' wording, plus who uses the
 * channel and where. `boardPartition` hands each issue to every board in
 * `boardIds`.
 */
export function crossBoardChannelIssues<T extends NodeLike>(
  nodes: readonly T[],
  boardOf: (node: T) => string,
  boardName: (boardId: string) => string,
): Array<{ boardIds: string[]; issue: MainsIssue }> {
  const byId = new Map(nodes.map((node) => [node.id, node]))
  const supplies = powerSupplies(nodes)
  const contactors = nodes.filter((node) => node.data.nodeType === CONTACTOR_NODE_TYPE && contactorSpec(node.data.properties.partId))
  const mainsRefs = new Set(mainsSwitchChannels(nodes).map((channel) => channel.ref))
  return coilDriverChannels(nodes).flatMap((channel) => {
    const coils = contactors.filter((node) => String(node.data.properties.coilDriver ?? '').trim() === channel.ref)
    const fed = mainsRefs.has(channel.ref)
      ? supplies.filter((supply) => supplySwitchRef(supply.data.properties) === channel.ref)
      : []
    if (coils.length === 0 || coils.length + fed.length < 2) return []
    const driver = byId.get(channel.nodeId)!
    const users = [...coils, ...fed]
    const userBoards = users.map(boardOf)
    const boardIds = [...new Set([boardOf(driver), ...userBoards])]
    if (boardIds.length < 2) return []
    const named = users.map((user, index) =>
      `${fed.includes(user) ? powerSupplyName(nodes, user) : nodeTitle(user)} on ${boardName(userBoards[index])}`)
    const where = userBoards.includes(boardOf(driver)) ? '' : ` ${nodeTitle(driver)} is on ${boardName(boardOf(driver))}.`
    const found: MainsIssue[] = []
    if (coils.length > 1) found.push(sharedCoilIssue(channel.ref, channel.title, coils.map((node) => node.id)))
    if (fed.length > 0) {
      found.push(doubleUseIssue(channel.ref, channel.title, channel.nodeId,
        [channel.nodeId, ...fed.map((node) => node.id), ...coils.map((node) => node.id)]))
    }
    return found.map((issue) => ({
      boardIds,
      issue: {
        ...issue,
        message: `${issue.message} It is wired to ${list(named)}.${where}`,
        nodeLabel: nodeTitle(byId.get(issue.nodeId)!),
      },
    }))
  })
}

/** The banks, circuits, coil drives and problems for the bench. */
export function planMainsBanks<T extends NodeLike>(nodes: readonly T[]): MainsPlan {
  const issues: MainsIssue[] = []
  const recommendations: string[] = []
  const channels = mainsSwitchChannels(nodes)
  const byRef = new Map(channels.map((channel) => [channel.ref, channel]))
  const nodeById = new Map(nodes.map((node) => [node.id, node]))
  const supplies = powerSupplies(nodes)
  // Coil drivers on another board (a multi-board partition records them), so
  // this board's contactors are checked against them.
  const remoteDrivers = [...new Map(nodes.flatMap((node) => {
    const driver = remoteCoilDriver(node) as T | undefined
    return driver ? [[driver.id, driver] as const] : []
  })).values()]
  for (const driver of remoteDrivers) nodeById.set(driver.id, driver)

  // Supplies naming a switch that is not on the bench: say so rather than
  // planning them as always on.
  for (const supply of supplies) {
    const ref = supplySwitchRef(supply.data.properties)
    if (ref !== '' && !byRef.has(ref) && sharedSupplyInfo(supply)?.switchElsewhere) {
      recommendations.push(`${powerSupplyName(nodes, supply)}'s mains is switched by a part on another board; that board's sheet and checks cover the switch.`)
    } else if (ref !== '' && !byRef.has(ref)) {
      issues.push({
        id: `mains:${supply.id}:switch-missing`, severity: 'warning', nodeId: supply.id, nodeIds: [supply.id],
        title: `${powerSupplyName(nodes, supply)} names a mains switch that is not on the bench`,
        message: 'Its Switched by setting points at a relay channel or contactor that was removed, so the plan treats this supply as always on.',
        fix: 'Choose the relay channel or contactor that switches it under Switched by, or set it to Always on.',
        propertyKey: 'switchedBy',
      })
    }
  }

  const banks: MainsBank[] = []
  for (const channel of channels) {
    const switchNode = nodeById.get(channel.nodeId)
    if (!switchNode) continue
    const fed = supplies.filter((supply) => supplySwitchRef(supply.data.properties) === channel.ref)
    if (fed.length === 0) continue
    const mainsVac = mainsVoltage(switchNode.data.properties.mainsVac)
    const figures: SupplyAcFigures[] = fed.map((supply) => {
      const known = supplyAcFigures(supply.data.properties, mainsVac)
      return {
        supplyId: supply.id,
        name: powerSupplyName(nodes, supply),
        ...(known ?? { steadyA: null, inrushA: null }),
      }
    })
    const steadyA = sum(figures.map((figure) => figure.steadyA))
    const inrushA = sum(figures.map((figure) => figure.inrushA))
    const spec = channel.spec
    banks.push({
      ref: channel.ref,
      switchNodeId: channel.nodeId,
      channel: channel.channel,
      title: channel.title,
      partId: channel.partId,
      partLabel: channel.partLabel,
      spec,
      mainsVac,
      supplies: figures,
      steadyA,
      inrushA,
      inputVa: steadyA === null ? null : round(steadyA * mainsVac, 0),
      inputW: sum(figures.map((figure) => figure.inputW ?? null)),
      inrushLimitA: inrushLimitA(spec),
      heatsinkCPerW: spec?.heatsinkAt40C && steadyA !== null ? heatsinkFor(spec.heatsinkAt40C, steadyA) : undefined,
    })
  }

  // Coil drives, read before the bank checks so a channel used for both is caught.
  const coils: CoilDrive[] = []
  const driverUse = new Map<string, string[]>()
  const driverChannels = new Map(coilDriverChannels([...nodes, ...remoteDrivers]).map((channel) => [channel.ref, channel]))
  for (const node of nodes.filter((candidate) => candidate.data.nodeType === CONTACTOR_NODE_TYPE)) {
    const props = node.data.properties
    const coil = contactorSpec(props.partId)
    const title = nodeTitle(node)
    const partLabel = partById(String(props.partId ?? ''))?.label ?? String(props.partId ?? '')
    if (!coil) continue
    const ref = typeof props.coilDriver === 'string' ? props.coilDriver.trim() : ''
    const driver = ref === '' ? undefined : driverChannels.get(ref)
    const coilA = coil.coilCurrentMa / 1000
    const coilLabel = `${coil.coilVoltageV} V DC, ${coil.coilCurrentMa} mA`
    if (ref !== '') driverUse.set(ref, [...(driverUse.get(ref) ?? []), node.id])
    const [a1, a2] = coil.coilTerminals
    const coilSupply = `${coil.coilVoltageV} V DC coil supply`
    const plus = `+${coil.coilVoltageV} V`
    const wiring: CoilDrive['wiring'] = []
    if (driver?.nodeType === 'RelayOutput') {
      wiring.push(
        { from: coilSupply, fromTerminal: plus, to: driver.title, toTerminal: 'COM', purpose: 'Coil supply into the relay contact' },
        { from: driver.title, fromTerminal: 'NO', to: title, toTerminal: a1, purpose: `Normally open contact to the coil (${coilLabel})` },
        { from: title, fromTerminal: a2, to: coilSupply, toTerminal: '0 V', purpose: 'Coil return' },
      )
    } else if (driver?.nodeType === 'PowerSwitchOutput') {
      wiring.push(
        { from: coilSupply, fromTerminal: plus, to: title, toTerminal: a1, purpose: `Coil supply positive (${coilLabel})` },
        { from: title, fromTerminal: a2, to: driver.title, toTerminal: 'switched output (load -)', purpose: 'The MOSFET switches the coil return' },
        { from: driver.title, fromTerminal: 'load-supply negative', to: coilSupply, toTerminal: '0 V', purpose: 'MOSFET board load ground' },
      )
    }
    coils.push({
      contactorId: node.id,
      contactorTitle: title,
      partLabel,
      coilV: coil.coilVoltageV,
      coilMa: coil.coilCurrentMa,
      coilTerminals: coil.coilTerminals,
      driverRef: ref,
      driverNodeId: driver?.nodeId,
      driverNodeType: driver?.nodeType,
      driverTitle: driver?.title,
      wiring,
    })

    if (ref === '') {
      issues.push({
        id: `mains:${node.id}:coil-undriven`, severity: 'warning', nodeId: node.id, nodeIds: [node.id],
        title: `Nothing switches the ${title} coil`,
        message: `Its ${coil.coilVoltageV} V coil needs a relay channel or a Power Switch channel to turn it on, so the supplies it feeds stay off.`,
        fix: `Choose the channel that switches its coil under Coil driven by. A relay module channel or a MOSFET channel rated for ${coil.coilVoltageV} V does it.`,
        propertyKey: 'coilDriver',
      })
      continue
    }
    if (!driver) {
      issues.push({
        id: `mains:${node.id}:coil-driver-missing`, severity: 'warning', nodeId: node.id, nodeIds: [node.id],
        title: `The channel switching the ${title} coil is not on the bench`,
        message: 'Coil driven by points at a relay or Power Switch channel that was removed.',
        fix: 'Choose the channel that switches its coil under Coil driven by.',
        propertyKey: 'coilDriver',
      })
      continue
    }
    const driverNode = nodeById.get(driver.nodeId)
    const driverProps = driverNode?.data.properties ?? {}
    const ids = [node.id, driver.nodeId]
    if (driver.nodeType === 'RelayOutput') {
      const relay = partById(String(driverProps.partId ?? ''))?.relay
      if (relay?.loadKind === 'ac') {
        issues.push({
          id: `mains:${node.id}:coil-ac-only`, severity: 'blocking', nodeId: node.id, nodeIds: ids,
          title: `${driver.title} cannot switch the ${title} coil`,
          message: `${driver.title} is an AC-only solid-state relay and the coil runs from ${coil.coilVoltageV} V DC. A DC load latches it on: once on, the contactor would never open.`,
          fix: 'Drive the coil from a mechanical relay channel or a MOSFET Power Switch channel instead, under Coil driven by.',
          propertyKey: 'coilDriver',
        })
      } else {
        const dc = relayDcRating(relay?.contactRating)
        if (!dc) {
          issues.push({
            id: `mains:${node.id}:coil-driver-unknown`, severity: 'warning', nodeId: node.id, nodeIds: ids,
            title: `${driver.title}'s DC contact rating is unknown`,
            message: `The catalogue gives no DC rating for this relay's contacts, so the plan cannot check them against the ${coilLabel} coil.`,
            fix: `Check the relay's datasheet covers ${coil.coilVoltageV} V DC at ${coil.coilCurrentMa} mA, or use a catalogued relay module.`,
            propertyKey: 'coilDriver',
          })
        } else if (coil.coilVoltageV > dc.volts || coilA > dc.amps) {
          issues.push({
            id: `mains:${node.id}:coil-driver-rating`, severity: 'blocking', nodeId: node.id, nodeIds: ids,
            title: `${driver.title} cannot switch the ${title} coil`,
            message: `The coil needs ${coilLabel}; the relay's contacts are rated ${dc.amps} A at ${dc.volts} V DC.`,
            fix: 'Choose a channel rated for the coil under Coil driven by.',
            propertyKey: 'coilDriver',
          })
        }
        if (coil.coilSuppression === 'none') {
          issues.push({
            id: `mains:${node.id}:coil-suppression`, severity: 'warning', nodeId: node.id, nodeIds: ids,
            title: `The ${title} coil has no suppression of its own`,
            message: 'Each time the relay opens, the coil\'s stored energy arcs across its contacts.',
            fix: `Fit a 1N4007 diode across ${a1} and ${a2}, cathode to ${a1} (the + side).`,
          })
        }
      }
    } else if (driver.nodeType === 'PowerSwitchOutput') {
      const mosfet = powerSwitchSpec(driverProps.partId)
      const rating = mosfetLoadRating(mosfet?.loadSupply, mosfet?.continuousCurrent)
      const channel = powerSwitchChannels(driverProps.partId)[driver.channel - 1]
      if (channel && powerSwitchChannelInStrip(driverProps, channel)) {
        issues.push({
          id: `mains:${node.id}:coil-strip-channel`, severity: 'blocking', nodeId: node.id, nodeIds: ids,
          title: `${driver.title} is part of an RGB strip`,
          message: 'An RGB strip channel is always dimmed with PWM, so it cannot hold a contactor coil on.',
          fix: 'Drive the coil from a channel outside the strip, or set the Power Switch Load to Channels.',
          propertyKey: 'coilDriver',
        })
      } else if (channel && powerSwitchDims(driverProps.partId, driverProps[channel.level], false)) {
        issues.push({
          id: `mains:${node.id}:coil-dimmed`, severity: 'warning', nodeId: node.id, nodeIds: ids,
          title: `${driver.title} dims the ${title} coil`,
          message: 'Its Level is below 1, so the channel runs as PWM. A contactor coil needs it fully on or fully off; dimmed, it can chatter.',
          fix: `Set ${driver.title}'s Level to 1 and switch the contactor with On only.`,
        })
      }
      if (!rating) {
        issues.push({
          id: `mains:${node.id}:coil-driver-unknown`, severity: 'warning', nodeId: node.id, nodeIds: ids,
          title: `${driver.title}'s load rating is unknown`,
          message: `The catalogue does not state this board's load voltage and current, so the plan cannot check it against the ${coilLabel} coil.`,
          fix: `Check its datasheet covers ${coil.coilVoltageV} V at ${coil.coilCurrentMa} mA, or use a catalogued board.`,
          propertyKey: 'coilDriver',
        })
      } else if (coil.coilVoltageV > rating.maxV || coil.coilVoltageV < rating.minV || coilA > rating.amps) {
        issues.push({
          id: `mains:${node.id}:coil-driver-rating`, severity: 'blocking', nodeId: node.id, nodeIds: ids,
          title: `${driver.title} cannot switch the ${title} coil`,
          message: `The coil needs ${coilLabel}; this board switches ${rating.minV}-${rating.maxV} V at up to ${rating.amps} A per channel.`,
          fix: `Choose a board rated for ${coil.coilVoltageV} V under Coil driven by, such as the YYNMOS-4, or a relay channel.`,
          propertyKey: 'coilDriver',
        })
      }
      if (mosfet && !mosfet.flybackDiode && coil.coilSuppression !== 'diode') {
        issues.push({
          id: `mains:${node.id}:coil-flyback`, severity: 'warning', nodeId: node.id, nodeIds: ids,
          title: `Fit a flyback diode on the ${title} coil`,
          message: `${driver.title} has no flyback diode, and the coil's own ${coil.coilSuppression === 'varistor' ? 'varistor clamps its switch-off spike at a voltage the catalogue does not give' : 'protection is none'}, so the MOSFET may see more than it is rated for when the coil turns off.`,
          fix: `Fit a 1N4007 diode across ${a1} and ${a2}, cathode to ${a1} (the +${coil.coilVoltageV} V side), or use a board with a flyback diode per channel such as the YYNMOS-4.`,
        })
      }
    }
  }
  for (const [ref, users] of driverUse) {
    if (users.length > 1) {
      issues.push(sharedCoilIssue(ref, driverChannels.get(ref)?.title ?? ref, users))
    }
  }

  // The bank checks: the switch against its bank.
  for (const bank of banks) {
    const node = nodeById.get(bank.switchNodeId)
    if (!node) continue
    const ids = [bank.switchNodeId, ...bank.supplies.map((supply) => supply.supplyId)]
    const channel = byRef.get(bank.ref)
    const names = list(bank.supplies.map((supply) => supply.name))
    const at = `at ${bank.mainsVac} V`
    if (driverUse.has(bank.ref)) {
      issues.push(doubleUseIssue(bank.ref, bank.title, bank.switchNodeId, [...ids, ...(driverUse.get(bank.ref) ?? [])]))
    }
    if (channel?.loadKind === 'dc') {
      issues.push({
        id: `mains:${bank.ref}:dc-only`, severity: 'blocking', nodeId: bank.switchNodeId, nodeIds: ids,
        title: `${bank.title} switches DC only`,
        message: `${names} take mains AC, and this part is rated for DC loads only.`,
        fix: 'Switch the bank with the RAM1A23D25 SSR or the Finder 22.44 contactor.',
      })
    }
    const spec = bank.spec
    if (spec && MAINS_HIGH_LINE * bank.mainsVac > spec.maxLoadVac) {
      issues.push({
        id: `mains:${bank.ref}:voltage`, severity: 'blocking', nodeId: bank.switchNodeId, nodeIds: ids,
        title: `${bank.title} is not rated for ${bank.mainsVac} V mains`,
        message: `Mains can rise to ${round(MAINS_HIGH_LINE * bank.mainsVac, 0)} V; ${bank.partLabel} takes at most ${spec.maxLoadVac} VAC.`,
        fix: 'Choose a switch rated for your mains, or correct Mains on the switch.',
        propertyKey: 'mainsVac',
      })
    }
    const unknown = bank.supplies.filter((supply) => supply.steadyA === null || supply.inrushA === null)
    if (unknown.length > 0) {
      const unknownNames = list(unknown.map((supply) => supply.name))
      issues.push({
        id: `mains:${bank.ref}:unknown-supply`, severity: 'warning', nodeId: unknown[0].supplyId, nodeIds: ids,
        title: `Mains current and inrush for ${unknownNames} are unknown`,
        message: `The catalogue has no AC input figures for ${unknownNames}, so the plan cannot check ${bank.title} or the breaker for this bank. Its steady current and inrush show as unknown.`,
        fix: 'Choose the exact catalogue supply under Part, or check the input current and inrush on its datasheet against the switch and breaker yourself.',
        propertyKey: 'partId',
      })
    }
    if (bank.steadyA !== null) {
      if (spec) {
        if (bank.steadyA > spec.continuousA) {
          issues.push({
            id: `mains:${bank.ref}:steady`, severity: 'blocking', nodeId: bank.switchNodeId, nodeIds: ids,
            title: `${bank.title} is too small for its supply bank`,
            message: `${names} draw ${formatAmps(bank.steadyA)} ${at}; ${bank.partLabel} carries ${spec.continuousA} A (${spec.continuousBasis}).`,
            fix: 'Split the bank across two switches under Switched by, or use a larger switch.',
          })
        } else if (spec.continuousAmbientC < ENCLOSURE_AMBIENT_C) {
          issues.push({
            id: `mains:${bank.ref}:steady-ambient`, severity: 'warning', nodeId: bank.switchNodeId, nodeIds: ids,
            title: `${bank.title}'s rating is for ${spec.continuousAmbientC} °C`,
            message: `${names} draw ${formatAmps(bank.steadyA)}. ${bank.partLabel} carries ${spec.continuousA} A at ${spec.continuousAmbientC} °C and less when warmer; the plan sizes enclosures at ${ENCLOSURE_AMBIENT_C} °C.`,
            fix: 'Read the derating curve on its datasheet for your enclosure, or use the RAM1A23D25 SSR or the Finder 22.44 contactor.',
          })
        }
      } else {
        const ratingA = relayAcRatingA(partById(bank.partId)?.relay?.contactRating)
        if (ratingA !== null && bank.steadyA > ratingA) {
          issues.push({
            id: `mains:${bank.ref}:steady`, severity: 'blocking', nodeId: bank.switchNodeId, nodeIds: ids,
            title: `${bank.title} is too small for its supply bank`,
            message: `${names} draw ${formatAmps(bank.steadyA)} ${at}; the relay contacts are rated ${ratingA} A for a resistive load.`,
            fix: 'Switch the bank with the Finder 22.44 contactor or the RAM1A23D25 SSR.',
          })
        }
      }
    }
    if (!spec) {
      issues.push({
        id: `mains:${bank.ref}:inrush-unknown`, severity: 'warning', nodeId: bank.switchNodeId, nodeIds: ids,
        title: `${bank.title} has no inrush rating`,
        message: `The catalogue gives this relay a resistive rating only. Supplies with input capacitors draw ${formatAmps(bank.inrushA)} for an instant at switch-on, which can weld relay contacts.`,
        fix: 'Switch the bank with the Finder 22.44 contactor or the RAM1A23D25 SSR, which state the inrush they take.',
      })
    } else if (bank.inrushA !== null && bank.inrushLimitA !== null && bank.inrushA > bank.inrushLimitA) {
      issues.push({
        id: `mains:${bank.ref}:inrush`, severity: 'blocking', nodeId: bank.switchNodeId, nodeIds: ids,
        title: `${bank.title} cannot take the bank's inrush`,
        message: spec.surgeBasis === 'non-repetitive'
          ? `${names} draw about ${formatAmps(bank.inrushA)} peak at switch-on. ${bank.partLabel} survives ${spec.surgePeakA} A once; a load that surges every time it is switched may use half, ${formatAmps(bank.inrushLimitA)}.`
          : `${names} draw about ${formatAmps(bank.inrushA)} peak at switch-on, over the ${spec.surgePeakA} A peak ${bank.partLabel} is rated to make.`,
        fix: 'Put fewer supplies on this switch and give the rest their own channel or contactor under Switched by.',
      })
    }
    if (spec?.snubber === 'none') {
      issues.push({
        id: `mains:${bank.ref}:snubber`, severity: 'warning', nodeId: bank.switchNodeId, nodeIds: ids,
        title: `${bank.partLabel} has no built-in snubber`,
        message: 'Its datasheet expects load-side protection to be fitted with the mains wiring.',
        fix: 'Give the electrician its datasheet so the protection it names is fitted.',
      })
    }
    // Real input watts when every supply states its efficiency, else apparent power, which is never lower.
    const lampLoad = bank.inputW ?? bank.inputVa
    if (spec?.lampLedW !== undefined && lampLoad !== null && lampLoad > spec.lampLedW) {
      issues.push({
        id: `mains:${bank.ref}:lamp-rating`, severity: 'warning', nodeId: bank.switchNodeId, nodeIds: ids,
        title: `${bank.title} is past its LED-load rating`,
        message: `${names} take about ${lampLoad} ${bank.inputW !== null ? 'W' : 'VA'} from the mains at full load; the maker rates ${bank.partLabel} for ${spec.lampLedW} W of 230 V LED lamps.`,
        fix: 'Split the bank across two contactors under Switched by to stay inside the lamp rating.',
      })
    }
    if (bank.heatsinkCPerW !== undefined && bank.steadyA !== null) {
      recommendations.push(bank.heatsinkCPerW === null
        ? `${bank.title}: at ${formatAmps(bank.steadyA)} and a ${ENCLOSURE_AMBIENT_C} °C enclosure the datasheet needs no heatsink, but the relay must still be screwed to a metal surface.`
        : `${bank.title}: mount the ${bank.partLabel} on a heatsink of ${bank.heatsinkCPerW} °C/W or better, with thermal compound, for ${formatAmps(bank.steadyA)} at a ${ENCLOSURE_AMBIENT_C} °C enclosure (datasheet table).`)
    }
  }

  // The circuits: one breaker per switch node, every bank on it together.
  const circuits: MainsCircuit[] = []
  for (const nodeId of [...new Set(banks.map((bank) => bank.switchNodeId))]) {
    const node = nodeById.get(nodeId)
    if (!node) continue
    const onCircuit = banks.filter((bank) => bank.switchNodeId === nodeId)
    const breaker = declaredBreaker(node.data.properties)
    const circuit: MainsCircuit = {
      nodeId,
      title: nodeTitle(node),
      mainsVac: onCircuit[0].mainsVac,
      breakerA: breaker.ratingA,
      breakerCurve: breaker.curve,
      banks: onCircuit,
      steadyA: sum(onCircuit.map((bank) => bank.steadyA)),
      inrushA: sum(onCircuit.map((bank) => bank.inrushA)),
    }
    circuits.push(circuit)
    const ids = [nodeId, ...onCircuit.flatMap((bank) => bank.supplies.map((supply) => supply.supplyId))]
    const title = circuit.title
    if (circuit.breakerA === null) {
      issues.push({
        id: `mains:${nodeId}:breaker-missing`, severity: 'warning', nodeId, nodeIds: ids,
        title: `No upstream breaker declared for ${title}`,
        message: `The plan cannot check the breaker against ${formatAmps(circuit.steadyA)} steady and ${formatAmps(circuit.inrushA)} inrush until it knows the breaker that feeds ${title}.`,
        fix: `Enter that breaker's rating and curve under Breaker on ${title}, as your electrician has it or will fit it.`,
        propertyKey: 'breakerA',
      })
      continue
    }
    if (circuit.breakerCurve === null) {
      issues.push({
        id: `mains:${nodeId}:breaker-curve`, severity: 'warning', nodeId, nodeIds: ids,
        title: `The breaker curve for ${title} is not declared`,
        message: 'The plan checks inrush against a B curve, the most sensitive, until you choose one.',
        fix: `Choose the breaker's curve (B, C or D, printed on it) under Breaker curve on ${title}.`,
        propertyKey: 'breakerCurve',
      })
    }
    if (circuit.steadyA !== null) {
      if (circuit.steadyA > circuit.breakerA) {
        issues.push({
          id: `mains:${nodeId}:breaker-steady`, severity: 'blocking', nodeId, nodeIds: ids,
          title: `The ${circuit.breakerA} A breaker for ${title} is too small`,
          message: `The supplies it feeds draw ${formatAmps(circuit.steadyA)} at full load, more than the breaker carries.`,
          fix: 'Split the supplies across two breakers and switches, or have the electrician confirm a larger breaker suits the wiring.',
          propertyKey: 'breakerA',
        })
      } else if (circuit.steadyA > BREAKER_CONTINUOUS_SHARE * circuit.breakerA) {
        issues.push({
          id: `mains:${nodeId}:breaker-continuous`, severity: 'warning', nodeId, nodeIds: ids,
          title: `The ${circuit.breakerA} A breaker for ${title} is above 80% loaded`,
          message: `The supplies draw ${formatAmps(circuit.steadyA)} at full load. A breaker carrying a load for hours should carry no more than ${round(BREAKER_CONTINUOUS_SHARE * circuit.breakerA, 1)} A.`,
          fix: 'Split the supplies across two breakers, or have the electrician confirm the circuit for a continuous load.',
          propertyKey: 'breakerA',
        })
      }
    }
    const curve = circuit.breakerCurve ?? 'B'
    const tripPeakA = round(Math.SQRT2 * BREAKER_MAGNETIC_MIN[curve] * circuit.breakerA, 0)
    if (circuit.inrushA !== null && circuit.inrushA > tripPeakA) {
      issues.push({
        id: `mains:${nodeId}:breaker-inrush`, severity: 'warning', nodeId, nodeIds: ids,
        title: `The ${circuit.breakerA} A ${curve}-curve breaker for ${title} may trip at switch-on`,
        message: `The supplies on it surge to about ${formatAmps(circuit.inrushA)} peak together. A ${curve} curve can trip instantly from ${BREAKER_MAGNETIC_MIN[curve]} times its rating, about ${tripPeakA} A peak. The surge lasts milliseconds, so it may hold, but the plan cannot show it will.`,
        fix: `Switch the banks on one at a time, put fewer supplies on this circuit, or ask the electrician about a ${curve === 'D' ? 'larger' : curve === 'C' ? 'D-curve' : 'C- or D-curve'} breaker.`,
        propertyKey: 'breakerCurve',
      })
    }
    const smallest = Math.min(...onCircuit.map((bank) => bank.spec?.continuousA ?? Number.POSITIVE_INFINITY))
    if (Number.isFinite(smallest) && circuit.breakerA > smallest) {
      issues.push({
        id: `mains:${nodeId}:breaker-above-switch`, severity: 'warning', nodeId, nodeIds: ids,
        title: `The ${circuit.breakerA} A breaker is larger than ${title} is rated`,
        message: `${title} is rated ${smallest} A, so an overload between the two would not trip the breaker.`,
        fix: `Use a breaker of ${smallest} A or less, if the supplies' current allows it.`,
        propertyKey: 'breakerA',
      })
    }
  }

  // A contactor nothing is switched through is not wrong, only unfinished.
  for (const node of nodes.filter((candidate) => candidate.data.nodeType === CONTACTOR_NODE_TYPE)) {
    if (!banks.some((bank) => bank.switchNodeId === node.id)) {
      issues.push({
        id: `mains:${node.id}:contactor-idle`, severity: 'warning', nodeId: node.id, nodeIds: [node.id],
        title: `${nodeTitle(node)} switches no supply`,
        message: 'No Power Supply names it under Switched by, so the plan has no bank to check it against.',
        fix: 'Open each supply it feeds and choose this contactor under Switched by.',
      })
    }
  }

  for (const bank of banks) {
    recommendations.push(`${bank.title} switches ${list(bank.supplies.map((supply) => supply.name))}: ${formatAmps(bank.steadyA)} steady at ${bank.mainsVac} V and about ${formatAmps(bank.inrushA)} peak at switch-on${bank.inrushLimitA !== null ? ` (the switch allows ${formatAmps(bank.inrushLimitA)})` : ''}.`)
    if (bank.spec) {
      recommendations.push(bank.spec.turnOn === 'zero-cross'
        ? `${bank.title} turns on at a mains voltage zero. The plan still counts the supplies' full datasheet inrush.`
        : `${bank.title} closes at any point in the mains cycle, so the bank can see its full inrush.`)
    }
  }
  for (const coil of coils) {
    if (coil.driverTitle) {
      recommendations.push(`Power the ${coil.contactorTitle} coil (${coil.coilTerminals.join('-')}, ${coil.coilV} V, ${coil.coilMa} mA) from a separate ${coil.coilV} V DC supply that no contactor switches; ${coil.driverTitle} switches it.`)
    }
  }
  if (banks.length > 0) recommendations.push(MAINS_WIRING_STATEMENT)

  // A conflict that spans boards replaces this board's own, partial view of it.
  const spanning = nodes.flatMap((node) => remoteChannelConflicts(node))
  const spanningIds = new Set(spanning.map((issue) => issue.id))

  return {
    banks,
    circuits,
    coils,
    issues: [...issues.filter((issue) => !spanningIds.has(issue.id)), ...spanning],
    recommendations,
    assumptions: banks.length === 0 ? [] : [
      `Mains input current is the supply datasheet's figure at the nearest printed voltage, scaled to ${Math.round(MAINS_LOW_LINE * 100)}% of the declared mains at the same input power; inrush is scaled to ${Math.round(MAINS_HIGH_LINE * 100)}%. The datasheet figures are typical, not maximum.`,
      `An SSR's non-repetitive surge rating is halved for supplies that surge at every switch-on (Omron SSR technical guide, capacitive loads); a contactor's stated maximum peak is used as it stands.`,
      `Breakers carry a continuous load at no more than ${Math.round(BREAKER_CONTINUOUS_SHARE * 100)}% of their rating. Inrush is compared with ${Math.SQRT2.toFixed(2)} times the lower bound of the curve's instantaneous trip band (IEC 60898-1: B 3, C 5, D 10 times the rating); the surge is shorter than the trip test, so this is cautious.`,
      'Every bank on one relay module or contactor shares that switch\'s breaker and may be switched on together.',
    ],
  }
}

/** The mains statement for one circuit, naming its breaker as declared. */
export function mainsCircuitStatement(circuit: Pick<MainsCircuit, 'breakerA' | 'breakerCurve'>): string {
  const breaker = circuit.breakerA === null
    ? 'Upstream breaker: not declared.'
    : `Upstream breaker: ${circuit.breakerA} A${circuit.breakerCurve ? ` ${circuit.breakerCurve} curve` : ', curve not declared'}.`
  return `${MAINS_WIRING_STATEMENT} ${breaker}`
}
