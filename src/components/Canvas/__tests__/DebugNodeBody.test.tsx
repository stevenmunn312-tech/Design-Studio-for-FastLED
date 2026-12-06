import { beforeEach, describe, expect, it } from 'vitest'
import { render } from '@testing-library/react'
import DebugNodeBody from '../bodies/DebugNodeBody'
import { useGraphStore } from '../../../state/graphStore'
import type { StudioNode } from '../../../state/graphStore'
import { useUploadStore } from '../../../state/upload/uploadStore'
import { NODE_LIBRARY, libraryDefaults } from '../../../state/nodeLibrary'

function node(id: string, nodeType: string, properties: Record<string, unknown> = {}): StudioNode {
  const def = NODE_LIBRARY.find((entry) => entry.type === nodeType)
  return {
    id, type: 'studioNode', position: { x: 0, y: 0 },
    data: {
      label: def?.label ?? nodeType, nodeType, category: def?.category ?? 'input',
      properties: { ...libraryDefaults(nodeType), ...properties },
      inputs: def?.inputs ?? [], outputs: def?.outputs ?? [],
    },
  } as unknown as StudioNode
}

describe('DebugNodeBody project checks', () => {
  beforeEach(() => {
    useGraphStore.getState().loadGraph([], [])
  })

  it('runs the board pin checks against the board the project builds for', () => {
    useUploadStore.setState({ selectedFqbn: 'arduino:avr:uno' })
    useGraphStore.setState({
      nodes: [node('pot', 'PotInput', { pin: 5 }), node('debug', 'Debug', { targetPartId: 'pot' })],
      edges: [],
    })
    const view = render(<DebugNodeBody nodeId="debug" />)
    expect(view.getByRole('region', { name: 'Project checks' }).textContent)
      .toContain('Pin is incompatible with the selected board')
  })
})
