import { playNoodleConnectSfx } from '../../audio/interactionSfx'
import { useGraphStore } from '../../state/graphStore'
import { useUiStore } from '../../state/uiStore'

/**
 * Wiring into a Pattern Collection's `pattern` input absorbs a Group into the
 * collection instead of drawing a noodle; anything else is refused. Returns
 * whether the connection was answered here, so every other one is wired as usual.
 */
export function absorbIntoCollection(connection: { source: string | null; target: string | null; targetHandle?: string | null }): boolean {
  if (connection.targetHandle !== 'pattern') return false
  const { nodes, addToCollection } = useGraphStore.getState()
  if (nodes.find((n) => n.id === connection.target)?.data.nodeType !== 'PatternCollection') return false
  const { setStatus } = useUiStore.getState()
  const source = nodes.find((n) => n.id === connection.source)
  if (source?.data.nodeType !== 'Group') {
    setStatus('Group your pattern first, then connect it to the collection', 'info')
    return true
  }
  addToCollection(connection.target!, source.id)
  playNoodleConnectSfx()
  setStatus(`Added “${source.data.label ?? 'pattern'}” to the collection`, 'success')
  return true
}
