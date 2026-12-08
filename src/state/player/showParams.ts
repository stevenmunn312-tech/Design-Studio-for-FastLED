// The named inputs a Music Player build gives each collected pattern.
//
// The upload (`buildShowPlayer` in utils/showUpload.ts) and the preview's
// entry-reset answer (`playerEntryResets`) must build every render_pN with the
// same inputs, or the preview restarts a pattern the board does not. Both take
// them from here. Pure: no code generator, so the live preview may import it.

import type { ShowFile } from '../../types/showFile'

/** The role inputs "Use group inputs" threads into every collected pattern. */
export const GROUP_ROLE_PARAMS = ['reactivity', 'speed', 'palette'] as const

/**
 * The sketch's SET_PARAM slots for these shows. A show's SET_PARAM carries a
 * position in that show's own `params`, so each name keeps its position, invalid
 * names included (the sketch skips those). A name another show already holds
 * that slot for goes after them.
 */
export function showParamSlots(shows: readonly Pick<ShowFile, 'params'>[]): string[] {
  const slots: string[] = []
  for (const show of shows) {
    show.params?.forEach((name, index) => { if (slots[index] === undefined) slots[index] = name })
  }
  for (const show of shows) {
    for (const name of show.params ?? []) if (!slots.includes(name)) slots.push(name)
  }
  return slots
}

interface SongEntry {
  status: string
  show?: Pick<ShowFile, 'params'> | null
}

const songSlotsMemo = new WeakMap<readonly SongEntry[], string[]>()

/** `showParamSlots` over the analysed songs, as the upload packages them
 *  (`analysedShows`). Kept per entries array, so the preview loop can ask
 *  every frame. */
export function songShowParamSlots(entries: readonly SongEntry[]): string[] {
  let slots = songSlotsMemo.get(entries)
  if (!slots) {
    slots = showParamSlots(entries.flatMap((entry) => (entry.status === 'done' && entry.show ? [entry.show] : [])))
    songSlotsMemo.set(entries, slots)
  }
  return slots
}

/** The named inputs each collected pattern is compiled with: the roles when
 *  Use group inputs is on, then every show input that is a valid C name. */
export function playerRoleParams(useGroupInputs: boolean, showParams: readonly string[]): string[] {
  const params: string[] = useGroupInputs ? [...GROUP_ROLE_PARAMS] : []
  for (const name of showParams) {
    if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(name) && !params.includes(name)) params.push(name)
  }
  return params
}
