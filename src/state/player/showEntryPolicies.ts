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
// live LED preview receives the answer through `showPlayback`.

import { buildPatternRenderers } from '../../codegen/showGenerator'
import type { GroupRegistry } from '../graphEvaluator'
import type { StudioEdge, StudioNode } from '../graphStore'
import type { PatternEntryPolicy } from '../patterns/patternPick'
import { wiredPatternCollection } from '../patterns/patternCollectionWiring'
import type { ShowFile } from '../../types/showFile'

/** The role inputs `buildShowPayload` gives every render_pN when Use group
 *  inputs is on, before the show's own named inputs. */
const ROLE_PARAMS = ['reactivity', 'speed', 'palette']

interface EntryResetMemo {
  edges: unknown
  roles: string
  entry: boolean
}

// Keyed by the pattern group's node array, which keeps its identity until the
// group is edited.
const entryResetMemo = new WeakMap<object, EntryResetMemo>()

/**
 * Whether the firmware compiles an entry reset for this pattern when it is set
 * to Restart. A pattern the generator cannot compile keeps Restart, which is
 * what the preview did before it asked.
 */
export function patternHasEntryReset(groupId: string, groups: GroupRegistry, roleParams: readonly string[] = []): boolean {
  const def = groups[groupId]
  if (!def) return false
  const roles = roleParams.join(',')
  const memo = entryResetMemo.get(def.nodes)
  if (memo && memo.edges === def.edges && memo.roles === roles) return memo.entry
  let entry: boolean
  try {
    entry = buildPatternRenderers([groupId], groups, [...roleParams], true, true, ['restart']).entryReset?.[0] ?? false
  } catch {
    entry = true
  }
  entryResetMemo.set(def.nodes, { edges: def.edges, roles, entry })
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
  const roleParams = useGroupInputs ? [...ROLE_PARAMS] : []
  for (const name of show.params ?? []) {
    if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(name) && !roleParams.includes(name)) roleParams.push(name)
  }
  return deviceEntryPolicies(patternSet, policies, groups, roleParams)
}
