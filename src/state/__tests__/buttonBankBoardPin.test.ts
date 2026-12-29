import { describe, expect, it } from 'vitest'
import { ROOT_GRAPH_ID, rootGraphNodes, useGraphStore, type StudioNode } from '../graphStore'
import { NODE_LIBRARY } from '../nodeLibrary'
import { boardProfileById } from '../../build/boards/boardProfiles'
import { useUploadStore } from '../upload/uploadStore'
import { BUTTON_BANK_ADD_HANDLE } from '../player/buttonBank'

function node(id: string, nodeType: string, properties: Record<string, unknown> = {}): StudioNode {
  const def = NODE_LIBRARY.find((entry) => entry.type === nodeType)
  return { id, type: 'studioNode', position: { x: 0, y: 0 }, data: {
    label: nodeType, nodeType, category: def?.category ?? 'input',
    properties, inputs: def?.inputs ?? [], outputs: def?.outputs ?? [],
  } } as StudioNode
}

describe('a Button Bank on a second board', () => {
  it('takes its new button pin from that board', () => {
    const second = 'arduino-uno-r3-dip'
    useUploadStore.setState({ selectedFqbn: 'esp32:esp32:esp32' })
    useGraphStore.setState({
      nodes: [
        node('board-root', 'Board', { profileId: 'esp32-generic-devkit-38pin' }),
        node('board-2', 'Board', { profileId: second }),
        node('bank', 'ButtonBank', { boardId: 'board-2', buttons: [] }),
        node('controls', 'PlayerControls'),
      ],
      edges: [], activeGraphId: ROOT_GRAPH_ID, graphData: {},
      graphs: { [ROOT_GRAPH_ID]: { id: ROOT_GRAPH_ID, name: 'Main' } },
    })
    useGraphStore.getState().onConnect({ source: 'bank', sourceHandle: BUTTON_BANK_ADD_HANDLE, target: 'controls', targetHandle: 'playPause' })
    const bank = rootGraphNodes(useGraphStore.getState()).find((entry) => entry.id === 'bank')!
    const [button] = (bank.data.properties as { buttons: Array<{ pin: number; assignedBoard?: string }> }).buttons
    expect(button.assignedBoard).toBe(second)
    expect(boardProfileById(second)!.pinSafety!.safeGeneralPurpose).toContain(button.pin)
  })
})
