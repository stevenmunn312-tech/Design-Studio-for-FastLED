// Graph Health cards for the AC side of the power plan: supply banks switched
// by a relay channel or a contactor, their breaker, and the contactor coils.
// The rules are build/power/mainsBanks.ts's, shared with the electrical plan
// and the Build Diagram, so the cards and the sheet never disagree. Red only
// where the plan blocks; an unknown figure is a warning, never a pass
// (tone: docs/development/patterns/validation-and-deploy.md).

import type { StudioNode } from '../state/graphStore'
import { planMainsBanks } from '../build/power/mainsBanks'
import type { GraphDiagnostic } from './validateGraph'

export function mainsDiagnostics(nodes: readonly StudioNode[]): GraphDiagnostic[] {
  const byId = new Map(nodes.map((node) => [node.id, node]))
  return planMainsBanks(nodes).issues.map((issue) => {
    const node = byId.get(issue.nodeId)
    return {
      id: issue.id,
      severity: issue.severity === 'blocking' ? 'error' : 'warning',
      category: 'power',
      title: issue.title,
      message: issue.message,
      fix: issue.fix,
      // The node holding the fix first, so locating the card opens its inspector.
      nodeIds: [issue.nodeId, ...issue.nodeIds.filter((id) => id !== issue.nodeId)],
      nodeLabel: issue.nodeLabel ?? String(node?.data.label ?? node?.data.nodeType ?? ''),
      ...(issue.propertyKey ? { propertyKey: issue.propertyKey } : {}),
    }
  })
}
