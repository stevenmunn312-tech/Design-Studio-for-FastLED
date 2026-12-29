// @vitest-environment jsdom
import { render } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import FirstProjectGuide from '../FirstProjectGuide'
import { useFirstProjectGuide } from '../../../state/firstProjectGuideStore'
import { ROOT_GRAPH_ID, useGraphStore, type StudioEdge, type StudioNode } from '../../../state/graphStore'
import { useUiStore } from '../../../state/uiStore'
import { useUploadStore } from '../../../state/upload/uploadStore'
import { NODE_LIBRARY, libraryDefaults } from '../../../state/nodeLibrary'

function node(id: string, nodeType: string, properties: Record<string, unknown> = {}): StudioNode {
  const def = NODE_LIBRARY.find((entry) => entry.type === nodeType)
  return { id, type: 'studioNode', position: { x: 0, y: 0 }, data: {
    label: def?.label ?? nodeType, nodeType, category: def?.category ?? 'output',
    properties: { ...libraryDefaults(nodeType), ...properties }, inputs: def?.inputs ?? [], outputs: def?.outputs ?? [],
  } } as StudioNode
}
const edge = (id: string, source: string, target: string) =>
  ({ id, source, sourceHandle: 'frame', target, targetHandle: 'frame' }) as StudioEdge

describe('the first project guide with two boards', () => {
  it('counts no blockers when each board is valid by itself', () => {
    localStorage.clear()
    useUiStore.setState({ workspaceMode: 'graph', activeBoardId: 'board-root' })
    useUploadStore.setState({ selectedFqbn: 'esp32:esp32:esp32', helper: null, ports: [], portsScanned: true, selectedPort: '' })
    useGraphStore.getState().loadGraph([
      node('board-root', 'Board', { profileId: 'esp32-devkit-v1-30pin-esp32d' }),
      node('board-2', 'Board', { profileId: 'esp32-devkit-v1-30pin-esp32d' }),
      node('fire', 'Fire'), node('fire2', 'Fire'),
      node('out', 'MatrixOutput', { dataPin: 5 }), node('out2', 'MatrixOutput', { dataPin: 5, boardId: 'board-2' }),
    ], [edge('e1', 'fire', 'out'), edge('e2', 'fire2', 'out2')], {
      activeGraphId: ROOT_GRAPH_ID, graphs: { [ROOT_GRAPH_ID]: { id: ROOT_GRAPH_ID, name: 'Main' } },
    })
    useFirstProjectGuide.setState({ visible: true, listOpen: false, skipped: ['look'], baseline: null, uploaded: false, offered: true })
    const { container } = render(<FirstProjectGuide />)
    const strip = container.querySelector('[aria-label="First project guide"]')!
    expect(strip.textContent).not.toMatch(/blocks? upload/)
  })
})
