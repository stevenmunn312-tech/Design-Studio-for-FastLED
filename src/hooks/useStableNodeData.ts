import { useRef } from 'react'
import { sameNodeData } from '../utils/sameNodeData'

/**
 * The previous node list while every node keeps its id and `data` object.
 *
 * React Flow replaces the whole `nodes` array on every pointer move of a drag,
 * on a selection and on a measured size, so a `useMemo` keyed on the raw array
 * re-runs for changes its body cannot see. Keyed on this list, a derivation
 * that reads only ids and data (the graph checks, the deploy blockers) runs
 * again only for a real edit. Never for anything that reads a node's
 * position, selection or measured size.
 */
export function useStableNodeData<T extends { id: string; data: unknown }>(nodes: T[]): T[] {
  const stable = useRef(nodes)
  if (!sameNodeData(nodes, stable.current)) stable.current = nodes
  return stable.current
}
