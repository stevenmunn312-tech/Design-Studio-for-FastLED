import { describe, expect, it } from 'vitest'
import { ROOT_GRAPH_ID, rootGraphNodes, useGraphStore, type StudioNode } from '../graphStore'
import { NODE_LIBRARY } from '../nodeLibrary'

function node(id: string, nodeType: string, properties: Record<string, unknown> = {}): StudioNode {
  const def = NODE_LIBRARY.find((entry) => entry.type === nodeType)
  return {
    id,
    type: 'studioNode',
    position: { x: 0, y: 0 },
    data: {
      label: nodeType, nodeType, category: def?.category ?? 'pattern', properties,
      inputs: def?.inputs ?? [], outputs: def?.outputs ?? [],
    },
  } as unknown as StudioNode
}

// Two runs of one frame share a data pin only when one controller drives both.
describe('adopting a mirrored data pin', () => {
  function pinAfterWiring(secondBoardId: string | undefined, via: 'onConnect' | 'connectRoot') {
    useGraphStore.setState({
      nodes: [
        node('board-root', 'Board'),
        node('board-2', 'Board'),
        node('color', 'SolidColor'),
        node('a', 'MatrixOutput', { dataPin: 16 }),
        node('b', 'MatrixOutput', { dataPin: 5, ...(secondBoardId ? { boardId: secondBoardId } : {}) }),
      ],
      edges: [], activeGraphId: ROOT_GRAPH_ID, graphData: {},
      graphs: { [ROOT_GRAPH_ID]: { id: ROOT_GRAPH_ID, name: 'Main' } },
    } as never)
    for (const target of ['a', 'b']) {
      useGraphStore.getState()[via]({ source: 'color', sourceHandle: 'frame', target, targetHandle: 'frame' })
    }
    return rootGraphNodes(useGraphStore.getState()).find((entry) => entry.id === 'b')!.data.properties.dataPin
  }

  it.each(['onConnect', 'connectRoot'] as const)('keeps another board’s output on its own pin (%s)', (via) => {
    expect(pinAfterWiring('board-2', via)).toBe(5)
  })

  it('still adopts the pin of an output on the same board', () => {
    expect(pinAfterWiring(undefined, 'onConnect')).toBe(16)
    expect(pinAfterWiring('board-root', 'onConnect')).toBe(16)
  })
})
