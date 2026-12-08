// Which collected patterns the firmware gives an entry reset, for each Music
// Player and Pattern Slideshow, as the show preview reads it.
//
// The device restarts a pattern set to Restart only when its compiled
// render_pN has something to reset (`patternHasEntryReset` in
// showEntryPolicies.ts); every other pattern draws on the show clock, as
// Resume does. Working that out runs the code generator, which must stay out
// of the evaluator and the preview worker. So the main thread works it out
// with the generator lazy-loaded (deviceEntryResetsRefresh.ts) and puts the
// answer here; the preview worker is sent it with its request.
//
// Until an answer is here, a Restart pattern restarts, as the preview always
// did.

/** Player node id, then collected group id: whether the firmware compiles that
 *  pattern's entry reset when it is set to Restart. */
export type DeviceEntryResets = Readonly<Record<string, Readonly<Record<string, boolean>>>>

export const NO_DEVICE_ENTRY_RESETS: DeviceEntryResets = Object.freeze({})

let current: DeviceEntryResets = NO_DEVICE_ENTRY_RESETS

export function deviceEntryResets(): DeviceEntryResets {
  return current
}

/** Replace the answer; returns the one it replaces. */
export function setDeviceEntryResets(next: DeviceEntryResets): DeviceEntryResets {
  const previous = current
  current = next
  return previous
}

/** Whether two answers say the same thing, so an unchanged one keeps its
 *  identity (and is not sent to the worker again). */
export function sameDeviceEntryResets(a: DeviceEntryResets, b: DeviceEntryResets): boolean {
  if (a === b) return true
  const players = Object.keys(a)
  if (players.length !== Object.keys(b).length) return false
  for (const player of players) {
    const left = a[player]
    const right = b[player]
    if (!right) return false
    const groups = Object.keys(left)
    if (groups.length !== Object.keys(right).length) return false
    for (const group of groups) if (left[group] !== right[group]) return false
  }
  return true
}
