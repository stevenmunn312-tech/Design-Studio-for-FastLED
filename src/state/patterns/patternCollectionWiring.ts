import type { Edge } from '@xyflow/react'
import type { StudioNode, StudioNodeData } from '../graphStore'
import { collectionProfiles, type CollectionProfileProps, type CollectionProfiles } from './patternPick'
import { collectionPatternIds, patternSetSources } from './patternSets'
import { paletteBankEntries } from '../palettes/paletteBank'
import { isStudioPalette } from '../palettes/paletteCatalog'

const nodeType = (node: StudioNode) => (node.data as StudioNodeData).nodeType

/**
 * The Pattern Collection wired into a show engine's `patternset` input: its
 * ordered group ids and each pattern's section tags (aligned by index;
 * `[]` means eligible in any section). Both are empty when nothing is wired.
 * Through a live Pattern Set Switch it is both collections, one after the
 * other, each pattern with its own collection's settings (patternSets.ts).
 *
 * Kept in this dependency-light module because live music analysis needs the
 * graph query, while firmware upload additionally needs the much larger
 * code-generation stack. Importing the query must not pull codegen into the
 * editor's startup bundle.
 */
export function wiredPatternCollection(
  nodes: StudioNode[],
  edges: Edge[],
  engineId?: string,
): CollectionProfiles {
  const empty = collectionProfiles([], {})
  const engine = nodes.find((node) => engineId
    ? node.id === engineId
    : nodeType(node) === 'PerformanceGenerator' || nodeType(node) === 'PatternMaster')
  if (!engine) return empty
  return patternSourceProfiles(patternSetSources(nodes, edges, engine.id).collections)
}

/** The settings of each slot, taken from the collection that holds it. */
export function patternSourceProfiles(collections: readonly StudioNode[]): CollectionProfiles {
  const parts = collections.map((collection) =>
    collectionProfiles(collectionPatternIds(collection), collection.data.properties as CollectionProfileProps))
  return {
    ids: parts.flatMap((part) => part.ids),
    sectionTags: parts.flatMap((part) => part.sectionTags),
    weights: parts.flatMap((part) => part.weights),
    energyTags: parts.flatMap((part) => part.energyTags),
    entry: parts.flatMap((part) => part.entry),
  }
}

/**
 * The style names of the TransitionPool wired into a show engine's
 * `transitions` input, or `[]` when none is wired. Music Player, Pattern
 * Slideshow and Performance Generator all read their pool here, so the
 * preview, the show file and the firmware draw from the same styles.
 */
export function wiredTransitionStyles(nodes: StudioNode[], edges: Edge[], engineId: string): string[] {
  const link = edges.find((edge) => edge.target === engineId && edge.targetHandle === 'transitions')
  const set = link && nodes.find((node) => node.id === link.source && nodeType(node) === 'TransitionPool')
  return set ? ((set.data.properties as { transitions?: string[] }).transitions ?? []) : []
}

/** The node wired into a Performance Generator's Palettes input, and the
 *  palettes it offers: `null` when that node builds a palette with no name. */
export interface WiredShowPalettes {
  source: StudioNode
  palettes: string[] | null
}

/**
 * The palettes wired into a show engine's `palettes` input, or `null` when
 * nothing is wired. A show file switches palette by name, so a Palette Bank
 * offers its ticked presets in order and a Palette Selector its one; a
 * palette built from colours (Custom Palette, Poline, a blend…) has no name
 * a show can write, so it offers `null` and Graph Health says why. Show
 * generation, its regenerate trigger and upload all read it here.
 */
export function wiredShowPalettes(nodes: StudioNode[], edges: Edge[], engineId: string): WiredShowPalettes | null {
  const link = edges.find((edge) => edge.target === engineId && edge.targetHandle === 'palettes')
  const source = link && nodes.find((node) => node.id === link.source)
  if (!source) return null
  const properties = (source.data as StudioNodeData).properties ?? {}
  if (nodeType(source) === 'PaletteBank') return { source, palettes: paletteBankEntries(properties) }
  if (nodeType(source) === 'PaletteSelector') {
    const name = String(properties.palette ?? '')
    return { source, palettes: isStudioPalette(name) ? [name] : [] }
  }
  return { source, palettes: null }
}
