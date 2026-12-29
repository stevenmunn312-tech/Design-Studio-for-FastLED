// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render } from '@testing-library/react'
import HardwarePane from '../HardwarePane'
import { HARDWARE_SHELF_HOST_ID } from '../HardwarePartsShelf'
import { ROOT_GRAPH_ID, useGraphStore } from '../../../state/graphStore'
import { usePreviewStore } from '../../../state/previewStore'
import { useUiStore } from '../../../state/uiStore'
import { useUploadStore } from '../../../state/upload/uploadStore'
import { NODE_LIBRARY } from '../../../state/nodeLibrary'
import { DEFAULT_BOARD_PROFILE_ID, ROOT_BOARD_NODE_ID } from '../../../build/hardware'

function node(type: string, id: string, properties: Record<string, unknown> = {}) {
  const definition = NODE_LIBRARY.find((entry) => entry.type === type)!
  return {
    id, type: 'studioNode', position: { x: 0, y: 0 }, hidden: type === 'Board',
    data: {
      label: definition.label, nodeType: definition.type, category: definition.category,
      properties, inputs: definition.inputs, outputs: definition.outputs,
    },
  }
}

function rails(leftLedCount: number, rightLedCount: number) {
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })
  useGraphStore.setState({
    nodes: [
      node('Board', ROOT_BOARD_NODE_ID, { profileId: DEFAULT_BOARD_PROFILE_ID }),
      node('StereoVuMeter', 'vu', { leftLedCount, rightLedCount, leftDataPin: 4, rightDataPin: 5, leftDirection: 'Bottom' }),
    ] as never,
    edges: [], activeGraphId: ROOT_GRAPH_ID,
    graphs: { [ROOT_GRAPH_ID]: { id: ROOT_GRAPH_ID, name: 'Main' } }, graphData: {},
  })
  useUploadStore.setState({ selectedFqbn: 'esp32:esp32:esp32s3' })
  useUiStore.setState({
    hardwarePaneTab: 'hardware', viewCenter: { x: 0, y: 0 }, sidebarOpen: false, previewPanelOpen: false,
    hardwareInspectorNodeId: null, controllerHintDismissed: false, activeBoardId: ROOT_BOARD_NODE_ID,
  })
  const { container } = render(<><div id={HARDWARE_SHELF_HOST_ID} /><HardwarePane /></>)
  const pair = container.querySelector('[aria-label="Stereo VU Meter paired LED strings"]')!
  return [...pair.children] as HTMLElement[]
}

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('unequal stereo VU rails on the bench', () => {
  it('lights every drawn LED of the shorter rail beside a broken longer one', () => {
    const pixels = Array.from({ length: 40 }, () => ({ r: 255, g: 255, b: 255 }))
    usePreviewStore.getState().setOutputs(new Map([['vu', { vu: { left: pixels, right: [] } }]]) as never, 255)
    const [left] = rails(40, 200)
    const fills = [...left.querySelectorAll('svg > g')].map((group) => group.getAttribute('fill'))
    expect(fills.length).toBeGreaterThan(0)
    expect(fills.filter((fill) => fill === 'rgb(0 0 0)')).toHaveLength(0)
  })

  it('draws the shorter rail shorter, at the longer rail’s LED pitch', () => {
    const pitch = rails(4, 8).map((wrap) => {
      const span = Number(wrap.querySelector('svg')!.getAttribute('viewBox')!.split(' ')[3])
      return (wrap.style.height ? parseFloat(wrap.style.height) / 100 : 1) / span
    })
    expect(pitch[0]).toBeCloseTo(pitch[1], 6)
  })
})
