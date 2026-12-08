// The main thread's side of deviceEntryResets.ts: works out, with the code
// generator lazy-loaded, which collected patterns the firmware gives an entry
// reset, whenever the previewed graph changes.
//
// Only the live preview loop imports this, never an evaluator module: the
// generator must not reach the evaluator or the preview worker bundle.

import type { StudioEdge, StudioNode } from '../graphStore'
import type { GroupRegistry } from '../graphEvaluator'
import {
  NO_DEVICE_ENTRY_RESETS, deviceEntryResets, sameDeviceEntryResets, setDeviceEntryResets,
} from './deviceEntryResets'

interface Asked {
  nodes: StudioNode[]
  edges: StudioEdge[]
  groups: GroupRegistry
  capabilityNodes: StudioNode[]
  /** The analysed songs' show inputs, joined: a new array each frame, same names. */
  showParamsKey: string
  showParams: readonly string[]
}

let asked: Asked | null = null
let loading: Promise<typeof import('./showEntryPolicies')> | null = null

// The registry is rebuilt on every read, so it is compared by its groups.
function sameGroups(a: GroupRegistry, b: GroupRegistry): boolean {
  if (a === b) return true
  const ids = Object.keys(a)
  if (ids.length !== Object.keys(b).length) return false
  return ids.every((id) => b[id] !== undefined && a[id].nodes === b[id].nodes && a[id].edges === b[id].edges)
}

const isPlayer = (node: StudioNode) => {
  const type = node.data.nodeType
  return type === 'PatternMaster' || type === 'PatternSlideshow'
}

/**
 * Bring the answer up to date with this graph. Cheap when nothing changed, so
 * the preview loop calls it every frame. The answer lands a few frames later;
 * meanwhile the last one (or none, which keeps Restart) stands.
 */
export function refreshDeviceEntryResets(
  nodes: StudioNode[], edges: StudioEdge[], groups: GroupRegistry, capabilityNodes: StudioNode[] = nodes,
  showParams: readonly string[] = [],
): void {
  const showParamsKey = showParams.join('\n')
  if (asked && asked.nodes === nodes && asked.edges === edges && asked.capabilityNodes === capabilityNodes
    && asked.showParamsKey === showParamsKey && sameGroups(asked.groups, groups)) return
  const request: Asked = { nodes, edges, groups, capabilityNodes, showParamsKey, showParams: [...showParams] }
  asked = request
  // A graph with no show engine never loads the generator.
  if (!nodes.some(isPlayer)) {
    setDeviceEntryResets(NO_DEVICE_ENTRY_RESETS)
    return
  }
  loading ??= import('./showEntryPolicies')
  loading.then((policies) => {
    // A newer graph has asked since; its own answer follows this one.
    if (asked !== request) return
    const next = policies.playerEntryResets(nodes, edges, groups, capabilityNodes, request.showParams)
    if (!sameDeviceEntryResets(next, deviceEntryResets())) setDeviceEntryResets(next)
  }).catch(() => {
    // The chunk failed to load: keep Restart, and try again on the next change.
    loading = null
  })
}

/** For tests: forget what was asked. */
export function resetDeviceEntryResetsRefresh(): void {
  asked = null
  setDeviceEntryResets(NO_DEVICE_ENTRY_RESETS)
}
