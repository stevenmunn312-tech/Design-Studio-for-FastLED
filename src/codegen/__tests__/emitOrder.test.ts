import { describe, expect, it } from 'vitest'
import { findSignalLoops, orderingEdges, reachableFromOutputs, topoSort } from '../emitOrder'
import { generateCpp } from '../cppGenerator'
import { NODE_LIBRARY, libraryDefaults } from '../../state/nodeLibrary'
import type { StudioEdge, StudioNode } from '../../state/graphStore'
import { findDeployBlockingErrors, signalLoopIssues } from '../../utils/validateGraph'

const node = (id: string, type: string, properties: Record<string, unknown> = {}): StudioNode => {
  const def = NODE_LIBRARY.find((entry) => entry.type === type)!
  return {
    id, type: 'studioNode', position: { x: 0, y: 0 },
    data: {
      label: def.label, nodeType: type, category: def.category,
      properties: { ...libraryDefaults(type), ...properties }, inputs: def.inputs, outputs: def.outputs,
    },
  } as StudioNode
}
const edge = (source: string, target: string): StudioEdge =>
  ({ id: `${source}-${target}`, source, sourceHandle: 'frame', target, targetHandle: 'frame' }) as StudioEdge

describe('a build with no LED output', () => {
  const nodes = [node('p', 'Plasma'), node('s', 'StreamOutput'), node('parked', 'Code', { code: 'THIS IS NOT CPP(' })]
  const edges = [edge('p', 's')]

  it('keeps only what feeds its other outputs', () => {
    expect(reachableFromOutputs(nodes, edges).map((n) => n.id)).toEqual(['p', 's'])
    expect(generateCpp(nodes, edges)).not.toContain('THIS IS NOT CPP(')
  })

  it('leaves a graph with no output of any kind alone', () => {
    const bare = [node('p', 'Plasma'), node('parked', 'Code')]
    expect(reachableFromOutputs(bare, [])).toEqual(bare)
  })
})

describe('the live items of a Web Remote page', () => {
  const wire = (source: string, sourceHandle: string, target: string, targetHandle: string): StudioEdge =>
    ({ id: `${source}-${sourceHandle}-${target}-${targetHandle}`, source, sourceHandle, target, targetHandle }) as StudioEdge
  const remote = node('r', 'WebRemoteInput', {
    controls: [{ id: 'level', type: 'Slider', label: 'Level', properties: { min: 0, max: 1, step: 0.01 } }],
  })
  const others = [node('twice', 'Math', { mathOp: 'multiply', b: 2 }), node('fill', 'SolidColor'), node('out', 'MatrixOutput', { width: 8, height: 8 })]
  const plain = [edge('fill', 'out'), wire('r', 'remote:level', 'out', 'brightness'), wire('r', 'remote:level', 'twice', 'a')]
  const live = [wire('twice', 'result', 'r', 'widget:double:value'), wire('out', 'display', 'r', 'display')]

  it('lets a control feed the readings on its own page, in either canvas order', () => {
    for (const nodes of [[remote, ...others], [...others, remote]]) {
      expect(findSignalLoops(nodes, [...plain, ...live])).toEqual([])
      expect(signalLoopIssues(nodes, [...plain, ...live])).toEqual([])
      expect(findDeployBlockingErrors(nodes, [...plain, ...live]).filter((message) => message.includes('loop'))).toEqual([])
      const order = topoSort(nodes, orderingEdges(nodes, [...plain, ...live])).map(({ id }) => id)
      expect(order.indexOf('r')).toBeLessThan(order.indexOf('twice'))
      expect(order.indexOf('r')).toBeLessThan(order.indexOf('out'))
    }
  })

  it('still finds a loop that does not go through the page', () => {
    const nodes = [remote, ...others, node('back', 'Math')]
    const ring = [wire('twice', 'result', 'back', 'a'), wire('back', 'result', 'twice', 'b'), wire('back', 'result', 'out', 'enabled')]
    expect(findSignalLoops(nodes, [...plain, ...live, ...ring]).map((loop) => loop.map(({ id }) => id).sort())).toEqual([['back', 'twice']])
  })

  it('orders a remote without live wires by the same edges as before', () => {
    expect(orderingEdges([remote, ...others], plain)).toEqual(plain)
  })
})
