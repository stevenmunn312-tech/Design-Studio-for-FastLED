// How a Performance Generator show's collected patterns enter, as the device
// plays them.
//
// The firmware honours a pattern's Restart/Resume setting through the entry
// reset `buildPatternRenderers` adds to its `render_pN`
// (codegen/player/entryReset.ts). The flag is added only to a Restart pattern
// whose function has a non-const static or a persistent buffer; the player's
// `patternRestart[]` rebases only those, and every other pattern (Resume, or
// Restart with nothing to reset) draws on the show clock. The show preview has
// to make the same call, so it asks the same generator rather than guessing
// from node types.
//
// This module imports the code generator, so only code that is already
// lazy-loaded with it (the Performance Generator body) may import it; the
// live LED preview receives the answer through `showPlayback`. The Music
// Player and Pattern Slideshow get theirs from `playerEntryResets`, loaded
// lazily by deviceEntryResetsRefresh.ts.

import { buildPatternRenderers, showAudioEngine, slideshowPatternsListen } from '../../codegen/showGenerator'
import type { DeviceEntryResets } from './deviceEntryResets'
import type { GroupRegistry } from '../graphEvaluator'
import type { StudioEdge, StudioNode } from '../graphStore'
import type { PatternEntryPolicy } from '../patterns/patternPick'
import { wiredPatternCollection } from '../patterns/patternCollectionWiring'
import { asPatternSteps, sequenceRoleNames } from '../patterns/patternSequence'
import { asSlideshowOrder } from '../patterns/patternSlideshow'
import type { ShowFile } from '../../types/showFile'
import { playerRoleParams } from './showParams'


interface EntryResetMemo {
  edges: unknown
  /** By role params and audio wiring, the two build inputs that differ
   *  between the show engines. */
  answers: Map<string, boolean>
}

// Keyed by the pattern group's node array, which keeps its identity until the
// group is edited.
const entryResetMemo = new WeakMap<object, EntryResetMemo>()

/**
 * Whether the firmware compiles an entry reset for this pattern when it is set
 * to Restart. A pattern the generator cannot compile keeps Restart, which is
 * what the preview did before it asked. `audio` is whether the build hands the
 * patterns live audio (`externalAudio`): the SD players always do, a Pattern
 * Slideshow only on a board with a microphone or line input.
 */
export function patternHasEntryReset(
  groupId: string, groups: GroupRegistry, roleParams: readonly string[] = [], audio = true,
): boolean {
  const def = groups[groupId]
  if (!def) return false
  const key = `${roleParams.join(',')}|${audio ? 1 : 0}`
  let memo = entryResetMemo.get(def.nodes)
  if (!memo || memo.edges !== def.edges) {
    memo = { edges: def.edges, answers: new Map() }
    entryResetMemo.set(def.nodes, memo)
  }
  const known = memo.answers.get(key)
  if (known !== undefined) return known
  let entry: boolean
  try {
    entry = buildPatternRenderers([groupId], groups, [...roleParams], audio, audio, ['restart']).entryReset?.[0] ?? false
  } catch {
    entry = true
  }
  memo.answers.set(key, entry)
  return entry
}

/**
 * Each `patternSet` position's policy as the device plays it: Restart where the
 * pattern is set to Restart and the firmware compiles its entry reset, Resume
 * (the show clock, state kept) everywhere else.
 */
export function deviceEntryPolicies(
  patternSet: readonly string[],
  policies: readonly PatternEntryPolicy[],
  groups: GroupRegistry,
  roleParams: readonly string[] = [],
): PatternEntryPolicy[] {
  return patternSet.map((groupId, index) =>
    policies[index] !== 'resume' && patternHasEntryReset(groupId, groups, roleParams) ? 'restart' : 'resume')
}

/**
 * `deviceEntryPolicies` for one show of a Performance Generator, reading the
 * collection wired into it and the role inputs as `buildShowPayload` does. A
 * show without a collection has no entry policies.
 */
export function showEntryPolicies(
  show: ShowFile,
  nodes: StudioNode[],
  edges: StudioEdge[],
  groups: GroupRegistry,
  useGroupInputs: boolean,
  engineId?: string,
): PatternEntryPolicy[] {
  const patternSet = show.patternSet ?? []
  if (patternSet.length === 0) return []
  const profiles = wiredPatternCollection(nodes, edges, engineId)
  const policies = patternSet.map((id) => profiles.entry[profiles.ids.indexOf(id)] ?? 'restart')
  return deviceEntryPolicies(patternSet, policies, groups, playerRoleParams(useGroupInputs, show.params ?? []))
}

/** The show engines the preview evaluator plays a collection for. */
const PLAYER_TYPES = new Set(['PatternMaster', 'PatternSlideshow'])

/**
 * For each Music Player and Pattern Slideshow in `nodes`, whether each pattern
 * of its wired collection gets an entry reset on the device, built as its
 * firmware builds it. The Music Player's SD sketch compiles the collection with
 * live audio, with the role inputs where the engine sets Use group inputs, and
 * with the named inputs the analysed songs' shows carry (`showParams`, from
 * `showParamSlots`), as `buildShowPlayer` does; the slideshow's with neither,
 * and with live audio only when the board has a microphone or line input
 * (`generateShowSketch`). A player with no collection is left out.
 * Both only draw a root-level engine, so nested players are not answered.
 */
export function playerEntryResets(
  nodes: StudioNode[], edges: StudioEdge[], groups: GroupRegistry, capabilityNodes: StudioNode[] = nodes,
  showParams: readonly string[] = [],
): DeviceEntryResets {
  const out: Record<string, Record<string, boolean>> = {}
  let slideshowAudio: boolean | undefined
  for (const node of nodes) {
    const type = String(node.data.nodeType ?? '')
    if (!PLAYER_TYPES.has(type)) continue
    const { ids, entry } = wiredPatternCollection(nodes, edges, node.id)
    if (ids.length === 0) continue
    let audio = true
    let roleParams: string[] = []
    if (type === 'PatternSlideshow') {
      slideshowAudio ??= !!showAudioEngine(nodes, capabilityNodes, groups, edges, node.id)
      audio = slideshowAudio && slideshowPatternsListen(nodes, edges, node.id)
    } else {
      roleParams = playerRoleParams(
        !!(node.data.properties as { useGroupInputs?: unknown } | undefined)?.useGroupInputs, showParams)
    }
    // A sequence's steps drive group inputs too, in both sketches.
    const props = node.data.properties as { order?: unknown; sequence?: unknown } | undefined
    if (asSlideshowOrder(props?.order) === 'Sequence') {
      for (const name of sequenceRoleNames(asPatternSteps(props?.sequence, ids), audio)) {
        if (!roleParams.includes(name)) roleParams.push(name)
      }
    }
    const answers: Record<string, boolean> = {}
    // A Resume pattern resumes whatever the generator says; it is not asked.
    ids.forEach((id, index) => {
      if (entry[index] !== 'resume') answers[id] = patternHasEntryReset(id, groups, roleParams, audio)
    })
    out[node.id] = answers
  }
  return out
}
