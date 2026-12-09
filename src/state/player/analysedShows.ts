import type { ShowFile } from '../../types/showFile'
import type { MusicEntry } from './musicStore'

/**
 * The analysed shows among these entries, in order.
 *
 * In a module of its own: the capacity watcher asks on every launch, and
 * beside the show packaging (utils/showUpload.ts) it brought the player
 * sketch generator into the first second of startup.
 */
export function analysedShows(entries: readonly MusicEntry[]): ShowFile[] {
  return entries.flatMap((entry) => entry.status === 'done' && entry.show ? [entry.show] : [])
}
