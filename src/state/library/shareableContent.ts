// What a shared pattern holds: pattern nodes only, no settings that belong to
// one person's network or bench, and no sign-ins (shareCredentials.ts). Saves
// on this machine do not use this.

import { withoutPhoneDesigns } from '../displayNodeSync'
import { isGroupExcludedNodeType, reachableGroupRegistry } from '../graphGroups'
import type { GraphContent, StudioEdge, StudioNode } from '../graphStoreTypes'
import { NODE_LIBRARY } from '../nodeLibrary'
import { scrubCredentials } from './shareCredentials'

/** Settings that name a device or a server on the sharer's own network or in
 *  their home. A shared pattern carries the node's default instead. */
const LOCAL_TARGET_PROPERTIES: Readonly<Record<string, readonly string[]>> = {
  StreamOutput: ['host'],
  DmxFixture: ['sendTo'],
  HomeAssistantInput: ['name'],
  RTCInput: ['ntpServer'],
  WebRemoteInput: ['title'],
}

function withDefaultTargets(node: StudioNode): StudioNode {
  const nodeType = String(node.data?.nodeType ?? '')
  const keys = LOCAL_TARGET_PROPERTIES[nodeType]
  let properties = node.data?.properties as Record<string, unknown> | undefined
  if (!keys || !properties) return node
  const defaults = NODE_LIBRARY.find((def) => def.type === nodeType)?.defaultProperties as Record<string, unknown> | undefined
  for (const key of keys) {
    if (key in properties && properties[key] !== defaults?.[key]) properties = { ...properties, [key]: defaults?.[key] }
  }
  return properties === node.data.properties ? node : { ...node, data: { ...node.data, properties } }
}

function patternContent(content: GraphContent): GraphContent {
  const dropped = new Set(content.nodes
    .filter((node) => isGroupExcludedNodeType(String(node.data?.nodeType ?? '')))
    .map((node) => node.id))
  return scrubCredentials(withoutPhoneDesigns({
    nodes: content.nodes.filter((node) => !dropped.has(node.id)).map(withDefaultTargets),
    edges: content.edges.filter((edge: StudioEdge) => !dropped.has(edge.source) && !dropped.has(edge.target)),
  }))
}

/** A pattern as it is shared: its nodes and wires without bench parts, scene
 *  sources or phone page designs, and the same for every group it reaches. */
export function shareablePattern(
  content: GraphContent,
  registry: Record<string, GraphContent>,
): { subgraph: GraphContent; groups: Record<string, GraphContent> } {
  const subgraph = patternContent(content)
  const groups = Object.fromEntries(Object.entries(reachableGroupRegistry(subgraph.nodes, registry))
    .map(([id, group]) => [id, patternContent(group)]))
  return { subgraph, groups }
}
