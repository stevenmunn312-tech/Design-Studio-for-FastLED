// Sign-ins never go to someone else with a graph. This module imports types
// only, so the share link can use it without pulling in the node library.

import type { GraphContent, StudioNode } from '../graphStoreTypes'

/** Property names that hold a sign-in or a network's identity. Older projects
 *  kept Wi-Fi settings on nodes (now networkCredentials.ts). */
const CREDENTIAL_KEY = /(password|passwd|passphrase|ssid|secret|token|api_?key|mqtt_?(host|port|user)|broker_?(host|url|user))$/i

/** Query parameters of a URL that sign the request in. */
const CREDENTIAL_PARAM = /^(password|passwd|pwd|token|access_?token|auth|api_?key|key|secret|sig|signature)=/i

function shareableUrl(value: string): string {
  const match = /^(\s*[a-z][a-z0-9+.-]*:\/\/)([^/?#]*)([^?#]*)(\?[^#]*)?(#.*)?$/i.exec(value)
  if (!match) return value
  const [, scheme, authority, path, query = '', fragment = ''] = match
  const host = authority.slice(authority.lastIndexOf('@') + 1)
  const params = query.slice(1).split('&')
  const kept = params.filter((param) => !CREDENTIAL_PARAM.test(param))
  if (host === authority && kept.length === params.length) return value
  return `${scheme}${host}${path}${kept.length && query ? `?${kept.join('&')}` : ''}${fragment}`
}

/** The value without sign-ins, or the value itself when it holds none. */
function withoutCredentials(value: unknown): unknown {
  if (typeof value === 'string') return shareableUrl(value)
  if (Array.isArray(value)) {
    const next = value.map(withoutCredentials)
    return next.some((entry, i) => entry !== value[i]) ? next : value
  }
  if (!value || typeof value !== 'object') return value
  let changed = false
  const next: Record<string, unknown> = {}
  for (const [key, entry] of Object.entries(value)) {
    if (CREDENTIAL_KEY.test(key)) {
      changed = true
      continue
    }
    next[key] = withoutCredentials(entry)
    if (next[key] !== entry) changed = true
  }
  return changed ? next : value
}

function scrubNode(node: StudioNode): StudioNode {
  const properties = node.data?.properties
  if (!properties) return node
  const next = withoutCredentials(properties) as Record<string, unknown>
  return next === properties ? node : { ...node, data: { ...node.data, properties: next } }
}

/** A graph without sign-ins, every node and wire kept: the rule for sharing a
 *  whole project, which keeps its bench. */
export function scrubCredentials(content: GraphContent): GraphContent {
  return { nodes: content.nodes.map(scrubNode), edges: content.edges }
}
