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
  return null
}
