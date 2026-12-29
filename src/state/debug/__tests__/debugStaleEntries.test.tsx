// What a Debug node holds is about one part and one probe sketch: neither a new
// target nor a repaired setting may be judged by it.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render } from '@testing-library/react'
import DebugNodeBody from '../../../components/Canvas/bodies/DebugNodeBody'
import { useGraphStore, type StudioNode } from '../../graphStore'
import { useUploadStore } from '../../upload/uploadStore'
import { useUiStore } from '../../uiStore'
import { useDebugRunStore } from '../debugRunStore'
import { useDebugSessionStore } from '../debugSessionStore'
import { NODE_LIBRARY, libraryDefaults } from '../../nodeLibrary'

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

const initialUpload = useUploadStore.getState()

beforeEach(() => {
  useDebugRunStore.setState({ run: null })
  useDebugSessionStore.setState({ readings: {}, isolated: {}, parts: {} })
  useUiStore.setState({ activeBoardId: 'board-root' } as never)
  useGraphStore.getState().loadGraph([], [])
})

afterEach(() => {
  useDebugRunStore.setState({ run: null })
  useUploadStore.setState(initialUpload, true)
})

describe('Debug node stale entries', () => {
  it('drops the old part’s readings and ticks when the target changes', () => {
    useGraphStore.setState({ nodes: [node('pir', 'MotionInput'), node('relay', 'RelayOutput'), node('d', 'Debug', { targetPartId: 'pir' })], edges: [] })
    const view = render(<DebugNodeBody nodeId="d" />)
    act(() => {
      useDebugSessionStore.getState().setReading('d', 'vcc', 0)
      useDebugSessionStore.getState().setIsolated('d', 0, true)
    })
    expect(view.queryByText(/The module has no power/)).not.toBeNull()

    act(() => useGraphStore.getState().updateNodeProperty('d', 'targetPartId', 'relay'))

    expect(view.queryByText(/The module has no power/)).toBeNull()
    expect(useDebugSessionStore.getState().isolated.d).toBeUndefined()
  })

  it('judges colour answers by the order the test was built with', async () => {
    useGraphStore.setState({ nodes: [node('out', 'MatrixOutput', { colorOrder: 'GRB' }), node('d', 'Debug', { targetPartId: 'out' })], edges: [], trusted: true })
    useUploadStore.setState({
      selectedPort: 'COM7', busy: false, serialBaud: 115200,
      runUpload: vi.fn(async () => true), startSerial: vi.fn(async () => {}), stopSerial: vi.fn(),
    })
    // Answers left from an earlier run are not this run's observations.
    useDebugSessionStore.getState().setReading('d', 'probe-red', 'G')
    await useDebugRunStore.getState().start('d')
    expect(useDebugSessionStore.getState().readings.d?.['probe-red']).toBeUndefined()

    act(() => useDebugRunStore.setState((s) => ({ run: { ...s.run!, fields: { step: 'red' } } })))
    const view = render(<DebugNodeBody nodeId="d" />)
    const answer = (group: RegExp, label: string) => {
      const box = view.getByRole('group', { name: group })
      fireEvent.click([...box.querySelectorAll('button')].find((b) => b.textContent === label)!)
    }
    answer(/solid red/, 'Green')
    answer(/solid green/, 'Red')
    fireEvent.click(view.getByRole('button', { name: 'Set Color Order to RGB' }))

    expect(view.queryByRole('button', { name: /Set Color Order to/ })).toBeNull()
    expect(view.queryByText(/Color Order now matches the strip/)).not.toBeNull()
  })
})
