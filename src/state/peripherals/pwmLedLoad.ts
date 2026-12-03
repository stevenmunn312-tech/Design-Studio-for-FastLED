import { PART_CATALOGUE, memoByCatalogue, partById, type PartPwmLedLoadSpec } from '../../build/parts/partCatalogue'
import { pwmLedLoadChannelWatts, pwmLedLoadIsColour } from '../../build/parts/manifest/pwmLedLoadBlock'
import { mosfetLoadRating } from '../../build/power/mainsBanks'
import { powerSwitchChannelCount, powerSwitchOffersRgb, powerSwitchSpec, protectedSwitchSpec } from './powerSwitch'
import { pwmDriverSpec } from './pwmDriver'

/**
 * The plain LED strip a Power Switch or a PWM Driver drives: a part with a
 * `pwmLedLoad` block, named by the node's `loadPartId` with the length fitted,
 * `loadLengthM`.
 *
 * The strip is not a node. It changes nothing the sketch does: the node
 * already dims each channel. What it adds is what the app could not know: the
 * rail the strip runs from and the current it draws, so the plan can check
 * them against the board and size the supply, fuse and wire.
 *
 * On a Power Switch the strip's leads take the board's channels in order, so a
 * colour strip's red, green and blue are the first three (the Power Switch's
 * RGB strip load) and a white follows on the fourth. A PWM Driver's outputs
 * are logic level and carry no load current, so each lead switches through a
 * MOSFET the plan names, gated by the channels from `loadFirstChannel` on.
 */
export const PWM_LOAD_PART_PROPERTY = 'loadPartId'
export const PWM_LOAD_LENGTH_PROPERTY = 'loadLengthM'
export const PWM_LOAD_LENGTH_DEFAULT_M = 1
/** The bench supply the strip shares; empty is its own supply (`stripSupplyFor`). */
export const PWM_LOAD_SUPPLY_PROPERTY = 'poweredBy'
export const PWM_LOAD_LENGTH_M = { min: 0.1, max: 50, step: 0.1 } as const
/** The PWM Driver channel that gates the strip's first lead; the rest follow in order. */
export const PWM_LOAD_FIRST_CHANNEL_PROPERTY = 'loadFirstChannel'

/** The nodes that can name a plain strip. */
export const PWM_STRIP_NODE_TYPES: ReadonlySet<string> = new Set(['PowerSwitchOutput', 'PwmDriverOutput'])

/** The facts of a strip part, or null for a part that carries no such block. */
export function pwmLedLoadSpec(partId: unknown): PartPwmLedLoadSpec | null {
  return typeof partId === 'string' && partId ? partById(partId)?.pwmLedLoad ?? null : null
}

/** Every strip part the catalogue holds, in catalogue order. */
export const pwmLedLoadPartIds: () => readonly string[] = memoByCatalogue(() =>
  Object.values(PART_CATALOGUE).filter((entry) => entry.pwmLedLoad).map((entry) => entry.partId))

/** The strip a node names; empty when it names none. */
export function pwmLoadPartId(properties: Record<string, unknown>): string {
  return typeof properties[PWM_LOAD_PART_PROPERTY] === 'string' ? String(properties[PWM_LOAD_PART_PROPERTY]).trim() : ''
}

/**
 * Whether a switch board can carry a strip: a channel for each of its leads,
 * each dimmable for a colour strip, and not a protected switch, whose one
 * channel states its load in amps instead.
 */
export function pwmLoadFitsSwitch(switchPartId: unknown, spec: PartPwmLedLoadSpec): boolean {
  if (protectedSwitchSpec(switchPartId)) return false
  if (spec.channels.length > powerSwitchChannelCount(switchPartId)) return false
  return !pwmLedLoadIsColour(spec.channels) || powerSwitchOffersRgb(switchPartId)
}

/** The strips this node's board can carry, for its picker. */
export function pwmLoadOptions(switchPartId: unknown): string[] {
  return pwmLedLoadPartIds().filter((partId) => pwmLoadFitsSwitch(switchPartId, pwmLedLoadSpec(partId)!))
}

/** The strips a PWM Driver can gate, a channel for each lead, for its picker. */
export function pwmDriverLoadOptions(driverPartId: unknown): string[] {
  const channels = pwmDriverSpec(driverPartId)?.channels ?? 0
  return pwmLedLoadPartIds().filter((partId) => pwmLedLoadSpec(partId)!.channels.length <= channels)
}

/** The load type a strip puts the node in: an RGB strip load for a colour strip, else channels. */
export function pwmLoadType(spec: PartPwmLedLoadSpec): 'rgb' | 'channels' {
  return pwmLedLoadIsColour(spec.channels) ? 'rgb' : 'channels'
}

/** The fitted length, held to what the field allows. */
export function pwmLoadLengthM(properties: Record<string, unknown>): number {
  const value = Number(properties[PWM_LOAD_LENGTH_PROPERTY])
  return Number.isFinite(value) ? Math.max(PWM_LOAD_LENGTH_M.min, Math.min(PWM_LOAD_LENGTH_M.max, value)) : PWM_LOAD_LENGTH_DEFAULT_M
}

/** A node's strip with its electrical totals at full brightness on every channel. */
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

/** The strip a Power Switch or PWM Driver node drives, or null when it names none or one this version lacks. */
export function pwmStripLoad(properties: Record<string, unknown>): PwmLedLoad | null {
  const partId = pwmLoadPartId(properties)
  const spec = pwmLedLoadSpec(partId)
  if (!spec) return null
  const lengthM = pwmLoadLengthM(properties)
  const watts = spec.wattsPerMeter * lengthM
  const amps = watts / spec.supplyVolts
  const each = pwmLedLoadChannelWatts(spec)
  const heaviestWattsPerMeter = Math.max(...each)
  const uneven = each.some((value) => value !== each[0])
  return {
    partId, label: partById(partId)?.label ?? partId, spec, lengthM,
    volts: spec.supplyVolts, watts, amps,
    channelAmps: (heaviestWattsPerMeter * lengthM) / spec.supplyVolts,
    heaviestChannel: uneven ? spec.channels[each.indexOf(heaviestWattsPerMeter)] : null,
    heaviestWattsPerMeter,
  }
}

/** How a lead is named in a sentence: "its white (w) lead". */
const CHANNEL_NAMES: Record<string, string> = { r: 'red', g: 'green', b: 'blue', w: 'white', cw: 'cool white', ww: 'warm white' }
export function pwmChannelName(channel: string): string {
  return `${CHANNEL_NAMES[channel] ?? channel} (${channel})`
}

export interface PwmLoadIssue {
  id: 'board' | 'voltage' | 'current' | 'run' | 'supply-voltage' | 'supply-current'
  blocking: boolean
  title: string
  detail: string
  fix: string
}

const amps = (value: number) => `${(Math.round(value * 10) / 10).toFixed(1)} A`

/** A bench supply as the strip checks see it. */
export interface PwmLoadSupply {
  name: string
  voltage: number
  ratedCurrentMa: number
}

/**
 * What is wrong with a strip on the bench supply it names (Powered by): the
 * supply's voltage against the strip's, and the strip alone against the
 * supply's rating. LEDs sharing that supply are the power cap's to keep
 * inside what the strip leaves (`supplySegments`). One list for Graph Health
 * and the electrical plan.
 */
export function pwmLoadSupplyIssues(load: PwmLedLoad, supply: PwmLoadSupply): PwmLoadIssue[] {
  if (supply.voltage !== load.volts) {
    return [{
      id: 'supply-voltage', blocking: true,
      title: `The strip cannot run from ${supply.name}`,
      detail: `${load.label} runs from ${load.volts} V, and ${supply.name} is a ${Number(supply.voltage.toFixed(2))} V supply. ${load.volts > supply.voltage ? 'The strip will not light.' : 'That voltage can damage the strip.'}`,
      fix: `Power the strip from a ${load.volts} V supply under Powered by, or give it its own supply.`,
    }]
  }
  const drawMa = load.amps * 1000
  if (drawMa <= supply.ratedCurrentMa) return []
  return [{
    id: 'supply-current', blocking: false,
    title: `The strip draws more than ${supply.name} supplies`,
    detail: `${load.lengthM} m of ${load.label} draws ${amps(load.amps)} with every channel full, and ${supply.name} is rated ${amps(supply.ratedCurrentMa / 1000)}. Nothing limits the strip's current, so the supply is overloaded whenever the strip is bright.`,
    fix: `Use a ${load.volts} V supply rated for the strip, fit a shorter strip, or give it its own supply.`,
  }]
}

/**
 * What is wrong with a strip on this switch board. One list, read by Graph
 * Health and by the electrical plan, so the two cannot disagree.
 */
export function pwmLoadIssues(switchPartId: unknown, load: PwmLedLoad): PwmLoadIssue[] {
  const issues: PwmLoadIssue[] = []
  if (!pwmLoadFitsSwitch(switchPartId, load.spec)) {
    issues.push({
      id: 'board', blocking: true,
      title: 'This switch board cannot carry the strip',
      detail: `${load.label} has ${load.spec.channels.length} lead${load.spec.channels.length === 1 ? '' : 's'} to switch${pwmLedLoadIsColour(load.spec.channels) ? ', each dimmed for colour' : ''}, and this board has ${powerSwitchChannelCount(switchPartId)} channel${powerSwitchChannelCount(switchPartId) === 1 ? '' : 's'}.`,
      fix: 'Choose a switch board with a dimmable channel for each lead, or a strip with fewer.',
    })
    return issues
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

/** The channel a PWM Driver's strip starts on, held to a whole channel number. */
export function pwmLoadFirstChannel(properties: Record<string, unknown>): number {
  const value = Number(properties[PWM_LOAD_FIRST_CHANNEL_PROPERTY])
  return Number.isInteger(value) && value >= 0 ? value : 0
}

/**
 * Which PWM Driver channel gates each of the strip's leads, in the strip's
 * lead order: the channels from the first one on. A lead past the driver's
 * last channel is still listed; `pwmDriverLoadIssues` refuses it.
 */
export function pwmDriverStripChannels(properties: Record<string, unknown>, spec: PartPwmLedLoadSpec): { lead: string; channel: number }[] {
  const first = pwmLoadFirstChannel(properties)
  return spec.channels.map((lead, index) => ({ lead, channel: first + index }))
}

/**
 * What is wrong with a strip on a PWM Driver: its leads have to fit the
 * driver's channels from the first one on. Nothing on the driver limits the
 * strip's voltage or current, because each lead switches through the MOSFET
 * the plan sizes for it (`pwmDriverMosfetAdvice`). One list for Graph Health
 * and the electrical plan.
 */
export function pwmDriverLoadIssues(properties: Record<string, unknown>, load: PwmLedLoad): PwmLoadIssue[] {
  const channels = pwmDriverSpec(properties.partId)?.channels ?? 0
  const first = pwmLoadFirstChannel(properties)
  const leads = load.spec.channels.length
  if (first + leads > channels) {
    const last = channels - leads
    return [{
      id: 'board', blocking: true,
      title: 'The strip\'s leads run past the driver\'s last channel',
      detail: `${load.label} has ${leads} lead${leads === 1 ? '' : 's'}, which would take channels ${first} to ${first + leads - 1}, and this driver's channels are 0 to ${channels - 1}.`,
      fix: last >= 0 ? `Start the strip at channel ${last} or lower.` : 'Choose a strip with fewer leads.',
    }]
  }
  return pwmLoadRunIssues(load, 'the same MOSFETs\' drains')
}

/** The strip's findings on whichever node names it. */
export function pwmStripIssues(nodeType: string, properties: Record<string, unknown>, load: PwmLedLoad): PwmLoadIssue[] {
  return nodeType === 'PwmDriverOutput' ? pwmDriverLoadIssues(properties, load) : pwmLoadIssues(properties.partId, load)
}

/**
 * The MOSFET each lead of a PWM Driver's strip switches through, in one
 * sentence. Ratings carry twice the lead's voltage and current, the usual
 * margin for a switch that runs hot in a closed box. The gate has to turn
 * fully on from the driver's logic level, which is 3.3 V on most boards.
 */
export function pwmDriverMosfetAdvice(properties: Record<string, unknown>, load: PwmLedLoad): string {
  const leads = pwmDriverStripChannels(properties, load.spec)
  const minAmps = Math.max(1, Math.ceil(load.channelAmps * 2))
  const minVolts = Math.ceil(load.volts * 2)
  const gates = leads.map(({ lead, channel }) => `${lead.toUpperCase()} on channel ${channel}`).join(', ')
  return `Switch each lead through its own logic-level N-MOSFET (${gates}): drain to the lead, source to ground, gate to the channel's output with a 10 kΩ resistor from gate to ground so the strip stays off while the driver starts. `
    + `Choose one rated ${minVolts} V and ${minAmps} A or more, with its on-resistance given at a gate voltage of 2.5 V so 3.3 V logic turns it fully on`
    + `${load.channelAmps > 5 ? `, and fit it to a heatsink: a lead carries ${amps(load.channelAmps)}` : ''}. `
    + 'The strip\'s + goes to its supply; join that supply\'s negative, the MOSFETs\' sources and the driver\'s GND.'
}
