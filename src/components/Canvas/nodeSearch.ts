import { CATEGORIES, NODE_DESCRIPTIONS } from '../../state/nodeLibrary'
import type { NodeDefinition } from '../../types'

const CATEGORY_LABELS = new Map<string, string>(CATEGORIES.map((category) => [category.id, category.label]))

/**
 * How well a node answers a search, or null when it does not: a label that
 * starts with the query first, then a label that contains it, then its type,
 * category or subcategory, then its description. The canvas search picker
 * lists matches in this order, so Enter adds the best one.
 */
export function nodeSearchRank(def: NodeDefinition, query: string): number | null {
  const needle = query.trim().toLowerCase()
  if (needle === '') return 0
  const label = def.label.toLowerCase()
  if (label.startsWith(needle)) return 0
  if (label.includes(needle)) return 1
  const kind = [def.type, CATEGORY_LABELS.get(def.category) ?? def.category, def.subcategory ?? '']
    .join(' ')
    .toLowerCase()
  if (kind.includes(needle)) return 2
  if ((NODE_DESCRIPTIONS[def.type] ?? '').toLowerCase().includes(needle)) return 3
  return null
}

/** The nodes that match a search, best first, ties in library order. */
export function searchNodes(defs: readonly NodeDefinition[], query: string): NodeDefinition[] {
  return defs
    .map((def, index) => ({ def, index, rank: nodeSearchRank(def, query) }))
    .filter((entry): entry is { def: NodeDefinition; index: number; rank: number } => entry.rank !== null)
    .sort((a, b) => a.rank - b.rank || a.index - b.index)
    .map((entry) => entry.def)
}
