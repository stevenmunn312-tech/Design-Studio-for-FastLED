// The rules a `pwmLedLoad` block must meet beyond the shapes in blockSpecs.ts.
// Pure, so the manifest validator and the load reader
// (state/peripherals/pwmLedLoad.ts) apply the same rule.

/**
 * A plain (non-addressable) LED strip's channels, in the order its leads are
 * taken by a switch board's channels. Colour comes first and in that order,
 * because the Power Switch drives red, green and blue from its first three.
 */
export const PWM_LED_LOAD_CHANNELS = ['r', 'g', 'b', 'w', 'cw', 'ww'] as const
export type PwmLedLoadChannel = (typeof PWM_LED_LOAD_CHANNELS)[number]

/** The rails a plain strip is sold for, as the LED outputs' are. */
export const PWM_LED_LOAD_SUPPLY_VOLTS = [5, 12, 24] as const

/** Whether the strip's first three channels are red, green and blue: a colour strip. */
export function pwmLedLoadIsColour(channels: readonly string[]): boolean {
  return channels[0] === 'r' && channels[1] === 'g' && channels[2] === 'b'
}

/** Why a `pwmLedLoad` block cannot be used, or null when it can. */
export function pwmLedLoadBlockIssue(block: unknown): string | null {
  if (typeof block !== 'object' || block === null) return 'is not an object'
  const b = block as Record<string, unknown>
  const channels = Array.isArray(b.channels) ? b.channels.map(String) : []
  if (new Set(channels).size !== channels.length) return 'names a channel twice'
  const colour = channels.filter((channel) => channel === 'r' || channel === 'g' || channel === 'b')
  if (colour.length > 0 && !pwmLedLoadIsColour(channels)) return 'a colour strip lists r, g, b first and in that order'
  const whites = channels.slice(colour.length)
  // One white (w), or a tunable pair (cw, ww); never both.
  if (whites.join() !== '' && whites.join() !== 'w' && whites.join() !== 'cw,ww') {
    return 'after any colour channels, the whites are w alone, or cw then ww'
  }
  // Each lead's own watts: one for each channel, none above every channel on,
  // and every channel on no more than all of them together.
  if (Array.isArray(b.channelWattsPerMeter)) {
    const each = b.channelWattsPerMeter.map(Number)
    const total = Number(b.wattsPerMeter)
    if (each.length !== channels.length) return 'channelWattsPerMeter gives one figure for each channel'
    if (each.some((watts) => watts > total)) return 'no channel draws more than wattsPerMeter, every channel on'
    if (total > each.reduce((sum, watts) => sum + watts, 0) + 1e-9) return 'wattsPerMeter is no more than channelWattsPerMeter added up'
  }
  return null
}

/**
 * Each lead's watts a metre at full: the datasheet's own figures when the part
 * gives them, else every channel on shared evenly between the leads.
 */
export function pwmLedLoadChannelWatts(spec: { channels: readonly string[]; wattsPerMeter: number; channelWattsPerMeter?: readonly number[] }): number[] {
  return spec.channelWattsPerMeter && spec.channelWattsPerMeter.length === spec.channels.length
    ? [...spec.channelWattsPerMeter]
    : spec.channels.map(() => spec.wattsPerMeter / spec.channels.length)
}
