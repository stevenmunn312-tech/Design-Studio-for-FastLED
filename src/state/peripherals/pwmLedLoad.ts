import { PART_CATALOGUE, memoByCatalogue, partById, type PartPwmLedLoadSpec } from '../../build/parts/partCatalogue'
import { pwmLedLoadChannelWatts, pwmLedLoadIsColour } from '../../build/parts/manifest/pwmLedLoadBlock'
import { supplyFeedsRail } from '../../build/power/ledRail'
import { mosfetLoadRating } from '../../build/power/mainsBanks'
import { powerSupplyRating, stripSupplyFor } from './powerSupply'
import { powerSwitchChannelCount, powerSwitchOffersRgb, powerSwitchSpec, protectedSwitchSpec } from './powerSwitch'
import { pwmDriverSpec } from './pwmDriver'

/**
 * The plain LED strips a Power Switch or a PWM Driver drives: parts with a
 * `pwmLedLoad` block, listed in the node's `strips`, each with the length
 * fitted.
 *
 * A strip is not a node. It changes nothing the sketch does: the node already
 * dims each channel. What it adds is what the app could not know: the rail
 * the strip runs from and the current it draws, so the plan can check them
 * against the board and size the supply, fuse and wire.
 *
 * On a Power Switch the strips fill the board's channels in list order, so a
 * colour strip's red, green and blue are the first three (the Power Switch's
 * RGB strip load) and a colour strip has to come first. Every strip on one
 * switch board shares its one load supply, the node's `poweredBy`.
 *
 * A PWM Driver's outputs are logic level and carry no load current, so each
 * lead switches through a MOSFET the plan names. Each strip says which channel
 * gates its first lead (`firstChannel`) and which supply it runs from, since
 * its MOSFETs are its own.
 */
export const PWM_STRIPS_PROPERTY = 'strips'
export const PWM_LOAD_LENGTH_DEFAULT_M = 1
/** The bench supply a strip shares; empty is its own supply (`stripSupplyFor`). */
export const PWM_LOAD_SUPPLY_PROPERTY = 'poweredBy'
export const PWM_LOAD_LENGTH_M = { min: 0.1, max: 50, step: 0.1 } as const

/** The nodes that can name plain strips. */
export const PWM_STRIP_NODE_TYPES: ReadonlySet<string> = new Set(['PowerSwitchOutput', 'PwmDriverOutput'])

/**
 * One strip as the node stores it. `firstChannel` and `poweredBy` are read on
 * a PWM Driver only: a Power Switch's strips fill its channels in order and
 * share the node's supply.
 */
export interface PwmStripSetting {
  partId: string
  lengthM: number
  firstChannel: number
  poweredBy: string
}

/** The facts of a strip part, or null for a part that carries no such block. */
export function pwmLedLoadSpec(partId: unknown): PartPwmLedLoadSpec | null {
  return typeof partId === 'string' && partId ? partById(partId)?.pwmLedLoad ?? null : null
}

/** Every strip part the catalogue holds, in catalogue order. */
export const pwmLedLoadPartIds: () => readonly string[] = memoByCatalogue(() =>
  Object.values(PART_CATALOGUE).filter((entry) => entry.pwmLedLoad).map((entry) => entry.partId))

/** A fitted length, held to what the field allows. */
export function pwmLoadLengthM(value: unknown): number {
  const length = Number(value)
  return Number.isFinite(length) ? Math.max(PWM_LOAD_LENGTH_M.min, Math.min(PWM_LOAD_LENGTH_M.max, length)) : PWM_LOAD_LENGTH_DEFAULT_M
}

/** The strips a node lists, each held to what its fields allow; an entry naming no part is dropped. */
export function pwmStripSettings(properties: Record<string, unknown>): PwmStripSetting[] {
  const raw = properties[PWM_STRIPS_PROPERTY]
  if (!Array.isArray(raw)) return []
  return raw.flatMap((entry): PwmStripSetting[] => {
    if (!entry || typeof entry !== 'object') return []
    const value = entry as Record<string, unknown>
    const partId = typeof value.partId === 'string' ? value.partId.trim() : ''
    if (!partId) return []
    const first = Number(value.firstChannel)
    return [{
      partId,
      lengthM: pwmLoadLengthM(value.lengthM),
      firstChannel: Number.isInteger(first) && first >= 0 ? first : 0,
      poweredBy: typeof value.poweredBy === 'string' ? value.poweredBy : '',
    }]
  })
}

/**
 * Whether a switch board can carry a strip on its own: a channel for each of
 * its leads, each dimmable for a colour strip, and not a protected switch,
 * whose one channel states its load in amps instead.
 */
export function pwmLoadFitsSwitch(switchPartId: unknown, spec: PartPwmLedLoadSpec): boolean {
  if (protectedSwitchSpec(switchPartId)) return false
  if (spec.channels.length > powerSwitchChannelCount(switchPartId)) return false
  return !pwmLedLoadIsColour(spec.channels) || powerSwitchOffersRgb(switchPartId)
}

/** The strips a node's board can carry, for its picker. */
export function pwmStripOptions(nodeType: string, partId: unknown): string[] {
  if (nodeType === 'PwmDriverOutput') {
    const channels = pwmDriverSpec(partId)?.channels ?? 0
    return pwmLedLoadPartIds().filter((id) => pwmLedLoadSpec(id)!.channels.length <= channels)
  }
  return pwmLedLoadPartIds().filter((id) => pwmLoadFitsSwitch(partId, pwmLedLoadSpec(id)!))
}

/** How many channels a node's board has for strips. */
export function pwmStripBoardChannels(nodeType: string, partId: unknown): number {
  if (nodeType === 'PwmDriverOutput') return pwmDriverSpec(partId)?.channels ?? 0
  return protectedSwitchSpec(partId) ? 0 : powerSwitchChannelCount(partId)
}

/** The load type a Power Switch's strips put it in: an RGB strip load when the first is a colour strip, else channels. */
export function pwmLoadType(settings: readonly PwmStripSetting[]): 'rgb' | 'channels' | null {
  const spec = settings.length > 0 ? pwmLedLoadSpec(settings[0].partId) : null
  if (!spec) return null
  return pwmLedLoadIsColour(spec.channels) ? 'rgb' : 'channels'
}

/** A strip with its electrical totals at full brightness on every channel. */
export interface PwmLedLoad {
  partId: string
  label: string
  spec: PartPwmLedLoadSpec
  lengthM: number
  volts: number
  watts: number
  /** Every channel fully on. */
  amps: number
  /**
   * The most one channel carries: the heaviest lead's own draw when the part
   * gives each lead's watts, else an even share of every channel on.
   */
  channelAmps: number
  /** The lead that carries `channelAmps`, when the part gives each lead's watts and they differ. */
  heaviestChannel: string | null
  /** That lead's watts a metre, what a length that fits one channel is worked from. */
  heaviestWattsPerMeter: number
}

/** A strip's electrical totals, or null for a part this version lacks. */
export function pwmStripLoad(setting: { partId: string; lengthM: unknown }): PwmLedLoad | null {
  const spec = pwmLedLoadSpec(setting.partId)
  if (!spec) return null
  const lengthM = pwmLoadLengthM(setting.lengthM)
  const watts = spec.wattsPerMeter * lengthM
  const amps = watts / spec.supplyVolts
  const each = pwmLedLoadChannelWatts(spec)
  const heaviestWattsPerMeter = Math.max(...each)
  const uneven = each.some((value) => value !== each[0])
  return {
    partId: setting.partId, label: partById(setting.partId)?.label ?? setting.partId, spec, lengthM,
    volts: spec.supplyVolts, watts, amps,
    channelAmps: (heaviestWattsPerMeter * lengthM) / spec.supplyVolts,
    heaviestChannel: uneven ? spec.channels[each.indexOf(heaviestWattsPerMeter)] : null,
    heaviestWattsPerMeter,
  }
}

/** One strip on its node: its place in the list, its totals and the channel each lead takes. */
export interface PwmStrip {
  /** 1-based, in list order. */
  number: number
  setting: PwmStripSetting
  /** Null for a part this version lacks, whose leads are then unknown. */
  load: PwmLedLoad | null
  /** The board channel each lead takes, numbered from 0, in the strip's lead order. */
  leads: { lead: string; channel: number }[]
}

/**
 * A node's strips with the channels their leads take: a PWM Driver's from each
 * strip's first channel, a Power Switch's filling the board in list order. A
 * strip this version lacks takes no channels, so the ones after it are placed
 * as if it were not there.
 */
export function pwmStrips(nodeType: string, properties: Record<string, unknown>): PwmStrip[] {
  let next = 0
  return pwmStripSettings(properties).map((setting, index) => {
    const load = pwmStripLoad(setting)
    const first = nodeType === 'PwmDriverOutput' ? setting.firstChannel : next
    const leads = load ? load.spec.channels.map((lead, offset) => ({ lead, channel: first + offset })) : []
    next = first + leads.length
    return { number: index + 1, setting, load, leads }
  })
}

/** The bench supply id a strip names: its own on a PWM Driver, the node's on a Power Switch; empty is its own supply. */
export function pwmStripSupplyId(nodeType: string, properties: Record<string, unknown>, strip: PwmStrip): string {
  const id = nodeType === 'PwmDriverOutput' ? strip.setting.poweredBy : properties[PWM_LOAD_SUPPLY_PROPERTY]
  return typeof id === 'string' ? id : ''
}

/** How a lead is named in a sentence: "its white (w) lead". */
const CHANNEL_NAMES: Record<string, string> = { r: 'red', g: 'green', b: 'blue', w: 'white', cw: 'cool white', ww: 'warm white' }
export function pwmChannelName(channel: string): string {
  return `${CHANNEL_NAMES[channel] ?? channel} (${channel})`
}

export interface PwmLoadIssue {
  id: 'board' | 'order' | 'overlap' | 'rail-mix' | 'voltage' | 'current' | 'run' | 'supply-voltage' | 'supply-current'
  blocking: boolean
  title: string
  detail: string
  fix: string
}

/** A finding about one strip of a node, by its number in the list. */
export interface PwmStripIssue extends PwmLoadIssue {
  strip: number
}

const amps = (value: number) => `${(Math.round(value * 10) / 10).toFixed(1)} A`

/** "channel 4" or "channels 4 to 6", in the board's own numbering. */
function channelSpan(first: number, last: number): string {
  return first === last ? `channel ${first}` : `channels ${first} to ${last}`
}

/** A bench supply as the strip checks see it. */
export interface PwmLoadSupply {
  name: string
  voltage: number
  ratedCurrentMa: number
}

/** A strip at another voltage than the bench supply it names. */
export function pwmStripSupplyVoltageIssue(load: PwmLedLoad, supply: PwmLoadSupply): PwmLoadIssue | null {
  if (supplyFeedsRail(supply.voltage, load.volts)) return null
  return {
    id: 'supply-voltage', blocking: true,
    title: `The strip cannot run from ${supply.name}`,
    detail: `${load.label} runs from ${load.volts} V, and ${supply.name} is a ${Number(supply.voltage.toFixed(2))} V supply. ${load.volts > supply.voltage ? 'The strip will not light.' : 'That voltage can damage the strip.'}`,
    fix: `Power the strip from a ${load.volts} V supply under Powered by, or give it its own supply.`,
  }
}

/**
 * The strips on one bench supply, every node's together, against its rating.
 * LEDs sharing that supply are the power cap's to keep inside what the strips
 * leave (`supplySegments`).
 */
export function pwmStripsSupplyCurrentIssue(supply: PwmLoadSupply, drawMa: number, strips: number): PwmLoadIssue | null {
  if (drawMa <= supply.ratedCurrentMa) return null
  const one = strips === 1
  return {
    id: 'supply-current', blocking: false,
    title: `${one ? 'The LED strip draws' : 'The LED strips draw'} more than ${supply.name} supplies`,
    detail: `${one ? 'The LED strip' : `The ${strips} LED strips`} on ${supply.name} ${one ? 'draws' : 'draw'} ${amps(drawMa / 1000)} with every channel full, and ${supply.name} is rated ${amps(supply.ratedCurrentMa / 1000)}. Nothing limits a strip's current, so the supply is overloaded whenever ${one ? 'the strip is' : 'they are'} bright.`,
    fix: `Use a ${Number(supply.voltage.toFixed(2))} V supply rated for ${one ? 'the strip' : 'the strips'}, fit shorter strips, or give ${one ? 'the strip' : 'some of them'} its own supply.`,
  }
}

/** A strip longer than one feed lights evenly; `leadsTo` is where each feed's colour leads join. */
function pwmLoadRunIssues(load: PwmLedLoad, leadsTo: string): PwmLoadIssue[] {
  if (load.spec.maxRunM === undefined || load.lengthM <= load.spec.maxRunM) return []
  return [{
    id: 'run', blocking: false,
    title: 'The strip is longer than one feed can light evenly',
    detail: `${load.label} is made to be fed every ${load.spec.maxRunM} m; at ${load.lengthM} m the far end will be dimmer and off-colour.`,
    fix: `Feed power again every ${load.spec.maxRunM} m, or from both ends: join each feed's + to the supply + and its colour leads to ${leadsTo}.`,
  }]
}

/**
 * What is wrong with one strip on a Power Switch, given the strip before it
 * whose voltage the board's one load supply is set by. Channels are named
 * from 1, as the boards print them.
 */
function switchStripIssues(switchPartId: unknown, strip: PwmStrip, load: PwmLedLoad, railStrip: PwmLedLoad | undefined): PwmLoadIssue[] {
  if (protectedSwitchSpec(switchPartId)) {
    return [{
      id: 'board', blocking: true,
      title: 'A protected switch cannot carry a strip',
      detail: 'This protected switch states its load in amps under Load current, and its limit is set for that.',
      fix: 'Remove the strip, or choose a MOSFET switch board.',
    }]
  }
  const colour = pwmLedLoadIsColour(load.spec.channels)
  if (colour && strip.number !== 1) {
    return [{
      id: 'order', blocking: true,
      title: 'A colour strip has to be the first on a Power Switch',
      detail: `${load.label} is a colour strip, and a Power Switch dims colour on its RGB strip load, channels 1 to 3. Here it would start on channel ${strip.leads[0].channel + 1}.`,
      fix: 'Move the colour strip to the top of the list, or put it on its own switch board.',
    }]
  }
  const count = powerSwitchChannelCount(switchPartId)
  const first = strip.leads[0].channel + 1
  const last = strip.leads[strip.leads.length - 1].channel + 1
  if (last > count || (colour && !powerSwitchOffersRgb(switchPartId))) {
    return [{
      id: 'board', blocking: true,
      title: 'This switch board cannot carry the strip',
      detail: `${load.label} has ${load.spec.channels.length} lead${load.spec.channels.length === 1 ? '' : 's'} to switch${colour ? ', each dimmed for colour' : ''}, which would take ${channelSpan(first, last)}, and this board has ${count} channel${count === 1 ? '' : 's'}.`,
      fix: 'Choose a switch board with a dimmable channel for each lead, or fewer or smaller strips.',
    }]
  }
  const issues: PwmLoadIssue[] = []
  if (railStrip && railStrip.volts !== load.volts) {
    issues.push({
      id: 'rail-mix', blocking: true,
      title: 'The strips on one switch board need one voltage',
      detail: `Every strip on a Power Switch shares the board's one load supply, and ${load.label} runs from ${load.volts} V while ${railStrip.label} runs from ${railStrip.volts} V.`,
      fix: 'Use strips made for the same voltage, or move this strip to its own switch board.',
    })
  }
  const mosfet = powerSwitchSpec(switchPartId)
  const rating = mosfetLoadRating(mosfet?.loadSupply, mosfet?.continuousCurrent)
  if (rating && (load.volts < rating.minV || load.volts > rating.maxV)) {
    issues.push({
      id: 'voltage', blocking: true,
      title: `The strip's ${load.volts} V is outside what the switch board takes`,
      detail: `${load.label} runs from ${load.volts} V, and this board switches ${rating.minV} to ${rating.maxV} V.`,
      fix: `Use a switch board rated for ${load.volts} V, or a strip made for ${rating.minV} to ${rating.maxV} V.`,
    })
  }
  if (rating && load.channelAmps > rating.amps) {
    const metres = Math.floor((rating.amps * load.volts) / load.heaviestWattsPerMeter * 10) / 10
    const drawn = load.heaviestChannel
      ? `draws ${amps(load.channelAmps)} on its ${pwmChannelName(load.heaviestChannel)} lead`
      : `draws ${amps(load.channelAmps)} a channel`
    issues.push({
      id: 'current', blocking: true,
      title: 'The strip draws more than a channel can switch',
      detail: `${load.lengthM} m of ${load.label} ${drawn} at full brightness, and this board switches ${amps(rating.amps)} a channel.`,
      fix: `Fit ${metres} m or less on this board, or split the strip across two switch boards.`,
    })
  }
  return [...issues, ...pwmLoadRunIssues(load, 'the same channel outputs')]
}

/**
 * What is wrong with one strip on a PWM Driver: its leads have to fit the
 * driver's channels and not share one with a strip before it. Nothing on the
 * driver limits a strip's voltage or current, because each lead switches
 * through the MOSFET the plan sizes for it (`pwmDriverMosfetAdvice`).
 */
function driverStripIssues(driverPartId: unknown, strip: PwmStrip, load: PwmLedLoad, before: readonly PwmStrip[]): PwmLoadIssue[] {
  const channels = pwmDriverSpec(driverPartId)?.channels ?? 0
  const first = strip.leads[0].channel
  const last = strip.leads[strip.leads.length - 1].channel
  const leads = strip.leads.length
  if (last >= channels) {
    const latest = channels - leads
    return [{
      id: 'board', blocking: true,
      title: 'The strip\'s leads run past the driver\'s last channel',
      detail: `${load.label} has ${leads} lead${leads === 1 ? '' : 's'}, which would take ${channelSpan(first, last)}, and this driver's channels are 0 to ${channels - 1}.`,
      fix: latest >= 0 ? `Start the strip at channel ${latest} or lower.` : 'Choose a strip with fewer leads.',
    }]
  }
  const taken = new Map(before.flatMap((other) => other.leads.map(({ channel }) => [channel, other] as const)))
  const clash = strip.leads.find(({ channel }) => taken.has(channel))
  if (clash) {
    const other = taken.get(clash.channel)!
    return [{
      id: 'overlap', blocking: true,
      title: 'Two strips share a channel',
      detail: `${load.label} would take ${channelSpan(first, last)}, and channel ${clash.channel} already dims strip ${other.number}, ${other.load?.label ?? other.setting.partId}.`,
      fix: `Give each strip its own channels: start this one at channel ${Math.max(...taken.keys()) + 1} or later, if that fits.`,
    }]
  }
  return pwmLoadRunIssues(load, 'the same MOSFETs\' drains')
}

/**
 * What is wrong with a node's strips against its board, strip by strip. One
 * list, read by Graph Health and by the electrical plan, so the two cannot
 * disagree. A strip this version lacks is not judged here; its finding is
 * Graph Health's. With more than one strip, each title says which.
 */
export function pwmStripIssues(nodeType: string, properties: Record<string, unknown>): PwmStripIssue[] {
  const strips = pwmStrips(nodeType, properties)
  const several = strips.length > 1
  const railStrip = strips.find((strip) => strip.load)?.load ?? undefined
  return strips.flatMap((strip, index) => {
    if (!strip.load) return []
    const issues = nodeType === 'PwmDriverOutput'
      ? driverStripIssues(properties.partId, strip, strip.load, strips.slice(0, index))
      : switchStripIssues(properties.partId, strip, strip.load, railStrip === strip.load ? undefined : railStrip)
    return issues.map((issue) => ({ ...issue, strip: strip.number, title: several ? `Strip ${strip.number}: ${issue.title}` : issue.title }))
  })
}

/**
 * The MOSFET each lead of a PWM Driver's strip switches through, in one
 * sentence. Ratings carry twice the lead's voltage and current, the usual
 * margin for a switch that runs hot in a closed box. The gate has to turn
 * fully on from the driver's logic level, which is 3.3 V on most boards.
 */
export function pwmDriverMosfetAdvice(strip: PwmStrip, load: PwmLedLoad): string {
  const minAmps = Math.max(1, Math.ceil(load.channelAmps * 2))
  const minVolts = Math.ceil(load.volts * 2)
  const gates = strip.leads.map(({ lead, channel }) => `${lead.toUpperCase()} on channel ${channel}`).join(', ')
  return `Switch each lead through its own logic-level N-MOSFET (${gates}): drain to the lead, source to ground, gate to the channel's output with a 10 kΩ resistor from gate to ground so the strip stays off while the driver starts. `
    + `Choose one rated ${minVolts} V and ${minAmps} A or more, with its on-resistance given at a gate voltage of 2.5 V so 3.3 V logic turns it fully on`
    + `${load.channelAmps > 5 ? `, and fit it to a heatsink: a lead carries ${amps(load.channelAmps)}` : ''}. `
    + 'The strip\'s + goes to its supply; join that supply\'s negative, the MOSFETs\' sources and the driver\'s GND.'
}

/** A strip on the bench with the node carrying it and the bench supply it names, if any. */
export interface BenchPwmStrip<T> {
  node: T
  strip: PwmStrip
  load: PwmLedLoad
  supply: T | undefined
}

type BenchNode = { id: string; data: { nodeType: string; properties: Record<string, unknown> } }

/** Every strip this version knows on the bench, with its supply. */
export function benchPwmStrips<T extends BenchNode>(nodes: readonly T[]): BenchPwmStrip<T>[] {
  return nodes.flatMap((node) => {
    if (!PWM_STRIP_NODE_TYPES.has(node.data.nodeType)) return []
    const props = node.data.properties
    return pwmStrips(node.data.nodeType, props).flatMap((strip) => strip.load ? [{
      node, strip, load: strip.load,
      supply: stripSupplyFor(nodes, { poweredBy: pwmStripSupplyId(node.data.nodeType, props, strip) }),
    }] : [])
  })
}

/**
 * Each bench supply's plain-strip draw with every channel full, in mA, and how
 * many strips make it, for strips at the supply's own voltage: one at another
 * voltage is refused, so it is not counted on the supply.
 */
export function benchStripDraws<T extends BenchNode>(nodes: readonly T[]): Map<string, { drawMa: number; strips: number }> {
  const draws = new Map<string, { drawMa: number; strips: number }>()
  for (const { load, supply } of benchPwmStrips(nodes)) {
    if (!supply || !supplyFeedsRail(powerSupplyRating(supply.data.properties).voltage, load.volts)) continue
    const entry = draws.get(supply.id) ?? { drawMa: 0, strips: 0 }
    entry.drawMa += load.amps * 1000
    entry.strips += 1
    draws.set(supply.id, entry)
  }
  return draws
}
