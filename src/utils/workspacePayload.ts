import type { StudioEdge, StudioNode, WorkspaceExtras } from '../state/graphStore'
import type { PersistedWorkspace } from '../state/workspacePersistence'
import { sanitizeSavedParts } from '../build/parts/savedParts'

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

function isWorkspaceNode(value: unknown): value is StudioNode {
  if (!isPlainObject(value) || typeof value.id !== 'string' || !value.id) return false
  if (!isPlainObject(value.data)) return false
  return typeof value.data.nodeType === 'string'
}

function finite(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0
}

/**
 * A node the canvas can draw. Identity and type are required (without them
 * the node is dropped); a missing or broken position, or properties that are
 * not an object, are repaired: React Flow throws on a node with no position,
 * which took the whole canvas down after the project was made current.
 */
function loadableNode(value: StudioNode): StudioNode {
  const position: Record<string, unknown> = isPlainObject(value.position) ? value.position : {}
  const data = value.data as unknown as Record<string, unknown>
  const repairedPosition = { x: finite(position.x), y: finite(position.y) }
  const propertiesOk = data.properties === undefined || isPlainObject(data.properties)
  if (repairedPosition.x === position.x && repairedPosition.y === position.y && propertiesOk) return value
  return {
    ...value,
    position: repairedPosition,
    data: (propertiesOk ? data : { ...data, properties: {} }) as unknown as StudioNode['data'],
  }
}

/** An edge the evaluator can wire: all four endpoints present. The evaluator
 *  skips an edge missing a handle, so accepting one here would load it as a
 *  silent no-op (the downstream port falls back to its default) instead of
 *  counting it as dropped. */
function isWorkspaceEdge(value: unknown): value is StudioEdge {
  if (!isPlainObject(value)) return false
  return typeof value.source === 'string' && typeof value.target === 'string'
    && typeof value.sourceHandle === 'string' && typeof value.targetHandle === 'string'
}

/** Top-level workspace object whose `nodes` and `edges` are arrays.
 *  Item shape is not required: one bad node is dropped, not the file. */
export function isWorkspacePayload(
  value: unknown,
): value is WorkspaceExtras & { nodes: unknown[]; edges: unknown[] } {
  return isPlainObject(value) && Array.isArray(value.nodes) && Array.isArray(value.edges)
}

export interface SanitizedWorkspacePayload {
  workspace: PersistedWorkspace
  dropped: number
}

function keepLists(nodes: unknown[], edges: unknown[]): { nodes: StudioNode[]; edges: StudioEdge[]; dropped: number } {
  const keptNodes = nodes.filter(isWorkspaceNode).map(loadableNode)
  const keptEdges = edges.filter(isWorkspaceEdge)
  return {
    nodes: keptNodes,
    edges: keptEdges,
    dropped: (nodes.length - keptNodes.length) + (edges.length - keptEdges.length),
  }
}

/** Copy a payload that passed `isWorkspacePayload`, leaving out nodes and
 *  edges that cannot be loaded. Null when the top level is not a workspace. */
export function sanitizeWorkspacePayload(value: unknown): SanitizedWorkspacePayload | null {
  if (!isWorkspacePayload(value)) return null
  const active = keepLists(value.nodes, value.edges)
  let dropped = active.dropped
  let graphData: PersistedWorkspace['graphData']
  if (value.graphData !== undefined) {
    graphData = {}
    if (!isPlainObject(value.graphData)) {
      dropped += 1
    } else {
      for (const [id, content] of Object.entries(value.graphData)) {
        if (!isPlainObject(content)) {
          dropped += 1
          continue
        }
        const nestedNodes = Array.isArray(content.nodes) ? content.nodes : []
        const nestedEdges = Array.isArray(content.edges) ? content.edges : []
        if (content.nodes !== undefined && !Array.isArray(content.nodes)) dropped += 1
        if (content.edges !== undefined && !Array.isArray(content.edges)) dropped += 1
        const nested = keepLists(nestedNodes, nestedEdges)
        dropped += nested.dropped
        graphData[id] = { nodes: nested.nodes, edges: nested.edges }
      }
    }
  }
  const graphsAreUsable = value.graphs === undefined || isPlainObject(value.graphs)
  if (!graphsAreUsable) dropped += 1
  const workspace: PersistedWorkspace = {
    ...(value as PersistedWorkspace),
    nodes: active.nodes,
    edges: active.edges,
    ...(graphData !== undefined ? { graphData } : {}),
  }
  if (!graphsAreUsable) delete workspace.graphs
  // The embedded part map is bounded and rebuilt field by field; an envelope
  // is only a claim until `registerEmbeddedParts` verifies its signature.
  if (value.parts !== undefined) {
    const saved = sanitizeSavedParts(value.parts)
    dropped += saved.dropped
    workspace.parts = saved.parts
  }
  return { dropped, workspace }
}

export function workspaceLoadStatus(base: string, dropped: number): string {
  if (dropped <= 0) return base
  const items = dropped === 1 ? 'item' : 'items'
  return `${base}. Skipped ${dropped} invalid ${items}.`
}
