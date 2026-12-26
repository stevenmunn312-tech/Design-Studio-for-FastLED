import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render } from '@testing-library/react'
import { useGraphStore } from '../../../../state/graphStore'
import { NODE_LIBRARY } from '../../../../state/nodeLibrary'
import { CustomPaletteEditorBody, PolineEditorBody } from '../PaletteEditorBody'
import { TransitionBody } from '../TransitionPickerBody'

function nodeData(type: string, properties: Record<string, unknown>) {
  const def = NODE_LIBRARY.find((n) => n.type === type)!
  return {
    label: def.label,
    nodeType: def.type,
    category: def.category,
    properties,
    inputs: def.inputs,
    outputs: def.outputs,
  }
}

function installCanvasMock() {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    createImageData: (w: number, h: number) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }),
    putImageData: vi.fn(),
  } as unknown as CanvasRenderingContext2D)
}

describe('palette and transition node bodies', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    installCanvasMock()
    useGraphStore.setState({
      nodes: [],
      edges: [],
      graphs: { root: { id: 'root', name: 'Main' } },
      graphData: {},
      activeGraphId: 'root',
      selectedNodeId: null,
    })
  })

  it('picks a Transition type from its cards', () => {
    useGraphStore.setState({
      nodes: [{
        id: 'tr',
        type: 'studioNode',
        position: { x: 0, y: 0 },
        data: nodeData('Transition', { transitionType: 'crossfade', t: 0.25 }),
      }],
    })

    const { getByTitle } = render(<TransitionBody nodeId="tr" />)
    fireEvent.click(getByTitle('Use wipe'))

    expect(useGraphStore.getState().nodes[0].data.properties.t).toBe(0.25)
    expect(useGraphStore.getState().nodes[0].data.properties.transitionType).toBe('wipe')
  })

  it('edits CustomPalette stops directly', () => {
    useGraphStore.setState({
      nodes: [{
        id: 'cp',
        type: 'studioNode',
        position: { x: 0, y: 0 },
        data: nodeData('CustomPalette', {
          colors: ['#000000', '#ffffff'],
          positions: [0, 1],
        }),
      }],
    })

    const { getByLabelText, getByText } = render(<CustomPaletteEditorBody nodeId="cp" />)
    fireEvent.change(getByLabelText('Stop 1 color'), { target: { value: '#112233' } })
    fireEvent.click(getByText('add'))

    const props = useGraphStore.getState().nodes[0].data.properties
    expect(props.colors).toContain('#112233')
    expect(props.colors).toHaveLength(3)
    expect(props.positions).toHaveLength(3)
  })

  it('numbers the CustomPalette stops its Color 1–4 inputs drive', () => {
    const colors = ['#000000', '#222222', '#444444', '#666666', '#888888', '#ffffff']
    useGraphStore.setState({
      nodes: [{
        id: 'cp', type: 'studioNode', position: { x: 0, y: 0 },
        data: nodeData('CustomPalette', { colors, positions: [0, 0.2, 0.4, 0.6, 0.8, 1] }),
      }],
    })
    const { queryByTestId, getByLabelText } = render(<CustomPaletteEditorBody nodeId="cp" />)
    // A wire binds to a stop's place from the left, so the body says which.
    for (let i = 0; i < 4; i++) expect(queryByTestId(`stop-port-${i}`)?.textContent).toBe(String(i + 1))
    expect(queryByTestId('stop-port-4')).toBeNull()
    expect(getByLabelText('Stop 2 color').getAttribute('title')).toBe('Wire the Color 2 input to drive this stop')
  })

  it('moves a CustomPalette colour to its neighbour stop', () => {
    useGraphStore.setState({
      nodes: [{
        id: 'cp',
        type: 'studioNode',
        position: { x: 0, y: 0 },
        data: nodeData('CustomPalette', {
          colors: ['#ff0000', '#00ff00', '#0000ff'],
          positions: [0, 0.3, 1],
        }),
      }],
    })

    const { getAllByTitle } = render(<CustomPaletteEditorBody nodeId="cp" />)
    // Swapping positions too was undone by the re-sort on save.
    fireEvent.click(getAllByTitle('Move right')[0])

    const props = useGraphStore.getState().nodes[0].data.properties
    expect(props.colors).toEqual(['#00ff00', '#ff0000', '#0000ff'])
    expect(props.positions).toEqual([0, 0.3, 1])
  })

  it('keeps hold of a stop dragged past its neighbours', () => {
    const colors = ['#000000', '#ff0000', '#00ff00', '#0000ff', '#ffffff']
    useGraphStore.setState({
      nodes: [{
        id: 'cp', type: 'studioNode', position: { x: 0, y: 0 },
        data: nodeData('CustomPalette', { colors, positions: [0, 0.2, 0.4, 0.6, 1] }),
      }],
    })
    const { getByLabelText } = render(<CustomPaletteEditorBody nodeId="cp" />)
    const handle = [getByLabelText('Stop 2 color')]
      .map((el) => { let at: HTMLElement | null = el; while (at && !at.style.left) at = at.parentElement; return at! })[0]
    HTMLElement.prototype.setPointerCapture = vi.fn()
    HTMLElement.prototype.hasPointerCapture = vi.fn(() => true)
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(
      { left: 0, width: 100, right: 100, top: 0, bottom: 10, height: 10, x: 0, y: 0, toJSON: () => ({}) })
    fireEvent.pointerDown(handle, { pointerId: 1, clientX: 20, buttons: 1 })
    for (const clientX of [30, 45, 70, 80]) fireEvent.pointerMove(handle, { pointerId: 1, clientX, buttons: 1 })

    const props = useGraphStore.getState().nodes[0].data.properties
    expect(props.colors).toEqual(['#000000', '#00ff00', '#0000ff', '#ff0000', '#ffffff'])
    expect(props.positions).toEqual([0, 0.4, 0.6, 0.8, 1])
    expect(handle.isConnected).toBe(true)

    // The swatch is the handle too: a still press opens its picker, a drag does not.
    const swatch = getByLabelText('Stop 3 color')
    const stop = swatch.parentElement!
    const picker = vi.spyOn(swatch, 'click')
    fireEvent.pointerDown(swatch, { pointerId: 2, clientX: 60 })
    fireEvent.pointerMove(stop, { pointerId: 2, clientX: 50 })
    fireEvent.click(stop)
    expect(picker).not.toHaveBeenCalled()
    fireEvent.pointerDown(swatch, { pointerId: 3, clientX: 50 })
    fireEvent.click(stop)
    expect(picker).toHaveBeenCalledOnce()
  })

  it('exports a CustomPalette as a palette file', () => {
    const clicks: string[] = []
    const spy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      clicks.push(`${this.download}|${decodeURIComponent(this.href.replace(/^data:[^,]*,/, ''))}`)
    })
    useGraphStore.setState({
      nodes: [{
        id: 'cp',
        type: 'studioNode',
        position: { x: 0, y: 0 },
        data: { ...nodeData('CustomPalette', { colors: ['#000000', '#ffffff'], positions: [0, 1] }), label: 'Mono' },
      }],
    })
    try {
      const { getByLabelText } = render(<CustomPaletteEditorBody nodeId="cp" />)
      fireEvent.click(getByLabelText('Export palette'))
      expect(clicks).toHaveLength(1)
      const [name, json] = clicks[0].split('|')
      expect(name).toBe('Mono.fastled-palette.json')
      expect(JSON.parse(json)).toEqual({
        kind: 'fastled-library',
        version: 1,
        formatVersion: 1,
        palettes: [{ name: 'Mono', stops: [{ position: 0, color: '#000000' }, { position: 1, color: '#ffffff' }] }],
      })
    } finally {
      spy.mockRestore()
    }
  })

  it('locks a wired Poline anchor swatch to its wire', () => {
    useGraphStore.setState({
      nodes: [{
        id: 'src',
        type: 'studioNode',
        position: { x: 0, y: 0 },
        data: nodeData('HSVToRGB', { hueUnits: 'bytes', h: 0, s: 1, v: 1 }),
      }, {
        id: 'pl',
        type: 'studioNode',
        position: { x: 0, y: 0 },
        data: nodeData('Poline', {
          anchorA: '#1020ff',
          anchorB: '#ff20a0',
          anchorC: '#20ffd0',
          points: 4,
          position: 'sinusoidal',
        }),
      }],
      edges: [{ id: 'e1', source: 'src', sourceHandle: 'color', target: 'pl', targetHandle: 'colorA' }],
    })

    // The board builds the palette from the wire too, so nothing is flagged.
    const { container, queryByText } = render(<PolineEditorBody nodeId="pl" />)
    expect(queryByText('preview-only wires')).toBeNull()
    expect((container.querySelector('input[type="color"]') as HTMLInputElement | null)?.disabled).toBe(true)
  })
})
