import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, render, waitFor } from '@testing-library/react'
import CapacityWatcher from '../CapacityWatcher'
import { useGraphStore } from '../../../state/graphStore'
import { useUploadStore } from '../../../state/upload/uploadStore'
import { useCapacityStore } from '../../../state/upload/capacityStore'
import { NODE_LIBRARY } from '../../../state/nodeLibrary'
import { createDisplayDocument } from '../../../state/displays/displayEditor'
import { createPhoneDocument } from '../../../state/displays/phoneDocument'
import { bakeCustomDisplayAssets } from '../../../utils/bakeCustomDisplayAssets'
import { generateCpp } from '../../../codegen/cppGenerator'
import { clearPatternContentTrustForTests } from '../../../state/patterns/patternTrust'

vi.mock('../../../codegen/cppGenerator', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../codegen/cppGenerator')>()
  return { ...actual, generateCpp: vi.fn(actual.generateCpp) }
})

vi.mock('../../../utils/bakeCustomDisplayAssets', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../utils/bakeCustomDisplayAssets')>()
  return { bakeCustomDisplayAssets: vi.fn((document) => actual.bakeCustomDisplayAssets(document,
    async (request) => new Uint8ClampedArray(request.width * request.height * 4).fill(255))) }
})

const output = {
  id: 'matrix',
  type: 'studioNode',
  position: { x: 0, y: 0 },
  data: {
    label: 'LED Matrix', nodeType: 'MatrixOutput', category: 'output',
    properties: { form: 'matrix', width: 16, height: 16, chipset: 'WS2812B', colorOrder: 'GRB', dataPin: 5 },
    inputs: [], outputs: [],
  },
}

const board = {
  id: 'board',
  type: 'studioNode',
  position: { x: 0, y: 0 },
  data: {
    label: 'Board', nodeType: 'Board', category: 'output',
    properties: { psramPolicy: 'on', psramMode: 'opi' }, inputs: [], outputs: [],
  },
}

const pattern = {
  id: 'sc',
  type: 'studioNode',
  position: { x: 0, y: 0 },
  data: {
    label: 'Solid Color', nodeType: 'SolidColor', category: 'pattern',
    properties: {}, inputs: [], outputs: [],
  },
}

function setGraph(wired: boolean) {
  useGraphStore.setState({
    nodes: [pattern, output] as never[],
    edges: (wired
      ? [{ id: 'e', source: 'sc', target: 'matrix', sourceHandle: 'frame', targetHandle: 'frame' }]
      : []) as never[],
    selectedNodeId: null,
    graphData: {},
    graphs: { root: { id: 'root', name: 'Main' } },
    activeGraphId: 'root',
  })
}

describe('CapacityWatcher', () => {
  beforeEach(() => {
    localStorage.clear()
    useGraphStore.setState({ displayDocuments: {}, trusted: true })
    useUploadStore.setState({
      selectedFqbn: 'esp32:esp32:esp32s3',
      selectedPort: 'COM7',
      ports: [],
      helper: undefined,
      installedCores: [],
      openBoardPopup: vi.fn(),
    })
    useCapacityStore.getState().clear()
  })

  it('renders nothing — it is a driver, not a view', () => {
    setGraph(true)
    const { container } = render(<CapacityWatcher />)
    expect(container.firstChild).toBeNull()
  })

  it.each(['normal', 'show', 'player'])('measures baked artwork and invalidates it on document-only edits (%s)', async (generator) => {
    setGraph(true)
    const document = createDisplayDocument('screen-document')
    document.widgets = [{ id: 'art', type: 'Image/Icon', label: 'Art',
      bounds: { x: 0, y: 0, width: 24, height: 24 },
      properties: { assetId: 'icon:power', tint: true } }]
    // One node: the panel carries its pins, its rotation and the screen drawn
    // on it.
    const screen = {
      ...output, id: 'screen', data: { ...output.data, nodeType: 'TransportDisplay',
        properties: {
          partId: 'st7789v-xpt2046-touch-240x320', tftRotation: '90',
          tftLayout: 'Custom design', displayId: document.displayId,
        } },
    }
    useGraphStore.setState({
      nodes: [...useGraphStore.getState().nodes, screen] as never[],
      edges: [...useGraphStore.getState().edges] as never[],
      displayDocuments: { [document.displayId]: document },
    })
    if (generator !== 'normal') {
      const showNode = (id: string, nodeType: string, properties = {}) => ({
        ...pattern, id, data: { ...pattern.data, nodeType, properties },
      })
      useGraphStore.setState({
        nodes: [...useGraphStore.getState().nodes, showNode('coll', 'PatternCollection', { patternIds: ['p'] }),
          showNode('show', generator === 'player' ? 'PatternMaster' : 'PatternSlideshow'),
          ...(generator === 'player' ? [showNode('sd', 'SDCard'), showNode('amp', 'Amplifier')] : [])] as never[],
        edges: [...useGraphStore.getState().edges,
          { id: 's1', source: 'coll', sourceHandle: 'patternset', target: 'show', targetHandle: 'patternset' },
          { id: 's2', source: 'show', sourceHandle: 'frame', target: 'matrix', targetHandle: 'frame' },
        ] as never[],
        graphData: { p: { nodes: [pattern, showNode('end', 'GroupOutput')],
          edges: [{ id: 'p1', source: 'sc', sourceHandle: 'frame', target: 'end', targetHandle: 'frame' }] } } as never,
        graphs: { root: { id: 'root', name: 'Main' }, p: { id: 'p', name: 'Pattern' } },
      })
    }
    render(<CapacityWatcher />)
    expect((await useCapacityStore.getState().target?.generate?.()) ?? null).toBeNull()
    await waitFor(async () => expect((await useCapacityStore.getState().target?.generate?.()) ?? null).toContain('_cdAsset_screen_document_0_map[] PROGMEM'))
    const originalCode = ((await useCapacityStore.getState().target?.generate?.()) ?? null)
    if (generator === 'show') expect(originalCode).toContain('void render_p0(')
    if (generator === 'player') expect(originalCode).toContain('Music-Sync Player')
    expect(originalCode).toContain('.w = 24')
    const edited = { ...document, widgets: [{ ...document.widgets[0],
      bounds: { ...document.widgets[0].bounds!, width: 32 } }] }
    act(() => useGraphStore.setState({ displayDocuments: { [document.displayId]: edited } }))
    expect((await useCapacityStore.getState().target?.generate?.()) ?? null).toBeNull()
    await waitFor(async () => expect((await useCapacityStore.getState().target?.generate?.()) ?? null).toContain('.w = 32'))
    expect((await useCapacityStore.getState().target?.generate?.()) ?? null).not.toBe(originalCode)
    expect(bakeCustomDisplayAssets).toHaveBeenCalledWith(edited)
  })

  it('measures the designed phone page with its art, and an edit makes the reading stale', async () => {
    setGraph(true)
    const svg = '<svg xmlns="http://www.w3.org/2000/svg"/>'
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, text: async () => svg })))
    const page = createPhoneDocument('page', [])
    page.widgets = [{ id: 'art', type: 'Image/Icon', label: 'Art',
      bounds: { x: 0, y: 0, width: 96, height: 48 }, properties: { assetId: 'icon:power' } }]
    const wire = { id: 'w', source: 'r', sourceHandle: 'remote:level', target: 'matrix', targetHandle: 'brightness' }
    const remote = { ...pattern, id: 'r', data: { ...pattern.data, label: 'Web Remote', nodeType: 'WebRemoteInput',
      category: 'input', properties: {
        controls: [{ id: 'level', type: 'Slider', label: 'Level', properties: {} }], displayId: 'page' } } }
    useGraphStore.setState({ nodes: [...useGraphStore.getState().nodes, remote] as never[],
      edges: [...useGraphStore.getState().edges, wire] as never[], displayDocuments: { page } })
    render(<CapacityWatcher />)
    const sketch = async () => (await useCapacityStore.getState().target?.generate?.()) ?? null
    await waitFor(async () => expect(await sketch()).toContain('%3Csvg xmlns=%22'))
    const key = useCapacityStore.getState().target?.inputKey
    act(() => useGraphStore.setState({ displayDocuments: { page: { ...page, theme: { ...page.theme } } } }))
    await waitFor(() => expect(useCapacityStore.getState().target?.generate).toBeTruthy())
    expect(useCapacityStore.getState().target?.inputKey).not.toBe(key)
    vi.unstubAllGlobals()
  })

  it('says there is nothing to measure, rather than staying quiet', async () => {
    // A sketch with nothing wired to the LEDs measures a design nobody is
    // building — but the store still has to be told. Skipping the call left the
    // previous reading on screen describing a graph that no longer existed,
    // which is worse than showing no number.
    setGraph(false)
    const setTarget = vi.spyOn(useCapacityStore.getState(), 'setTarget')
    render(<CapacityWatcher />)
    expect(setTarget).toHaveBeenCalledTimes(1)
    expect(((await setTarget.mock.calls[0][0].generate?.()) ?? null)).toBeNull()
    setTarget.mockRestore()
  })

  it('publishes the target without compiling anything', () => {
    // The check became user-initiated: this component tracks what *would* be
    // built so an existing reading can be called stale, and that is all. If it
    // ever starts a build again it can take the helper's build lock ahead of
    // the user's own Upload — the collision that motivated the change.
    setGraph(true)
    const check = vi.spyOn(useCapacityStore.getState(), 'check')
    const setTarget = vi.spyOn(useCapacityStore.getState(), 'setTarget')
    render(<CapacityWatcher />)
    expect(setTarget).toHaveBeenCalled()
    expect(check).not.toHaveBeenCalled()
    check.mockRestore()
    setTarget.mockRestore()
  })

  /*
   * Thumbnails are flash, and this is the thing that measures flash.
   *
   * The bake lives outside `generateCpp` — a text emitter has no way to know
   * whether the workspace is trusted — so every caller that wants the real
   * figure has to do it. Leaving it out here would understate a Pattern
   * Browser build by one 256-byte table per pattern, on exactly the build most
   * likely to be near the ceiling.
   */
  describe('a Pattern Browser is measured with its pictures', () => {
    const nodeOf = (id: string, nodeType: string, properties: Record<string, unknown> = {}) => {
      const def = NODE_LIBRARY.find((entry) => entry.type === nodeType)
      return {
        id,
        type: 'studioNode',
        position: { x: 0, y: 0 },
        data: {
          label: nodeType, nodeType, category: 'output', properties,
          inputs: def?.inputs ?? [], outputs: def?.outputs ?? [],
        },
      }
    }

    function setBrowserGraph() {
      useGraphStore.setState({
        nodes: [
          pattern,
          output,
          nodeOf('coll', 'PatternCollection', { patternIds: ['white'] }),
          nodeOf('master', 'PatternSlideshow'),
          nodeOf('brw', 'InfoDisplay', {
            partId: 'sh1106-oled-128x64',
            csPin: 1, dcPin: 2, resetPin: 5, sckPin: 6, mosiPin: 7,
          }),
        ] as never[],
        // Collection -> slideshow -> output, with the panel on the slideshow's
        // Display wire: that is what makes this a show build with a browser.
        edges: [
          { id: 'e', source: 'master', target: 'matrix', sourceHandle: 'frame', targetHandle: 'frame' },
          { id: 'e1', source: 'coll', target: 'master', sourceHandle: 'patternset', targetHandle: 'patternset' },
          { id: 'e2', source: 'master', target: 'brw', sourceHandle: 'display', targetHandle: 'display' },
        ] as never[],
        selectedNodeId: null,
        // The registry is read off graphData, so the pattern group lives here.
        graphData: {
          white: {
            nodes: [
              nodeOf('c', 'SolidColor', { r: 255, g: 255, b: 255 }),
              nodeOf('o', 'GroupOutput'),
            ],
            edges: [{ id: 'ge', source: 'c', target: 'o', sourceHandle: 'frame', targetHandle: 'frame' }],
          },
        } as never,
        graphs: {
          root: { id: 'root', name: 'Main' },
          white: { id: 'white', name: 'White' },
        },
        activeGraphId: 'root',
        trusted: true,
      })
    }

    it('measures the baked table, not a sketch without it', async () => {
      setBrowserGraph()
      const setTarget = vi.spyOn(useCapacityStore.getState(), 'setTarget')
      render(<CapacityWatcher />)

      const code = ((await setTarget.mock.calls[0][0].generate?.()) ?? null)
      // Named for the show's one selection, not for the panel: two panels on
      // one show must read one table.
      expect(code).toContain('THUMB_COUNT_show')
      expect(code).toContain('PROGMEM')
      setTarget.mockRestore()
    })
  })

  describe('SD shows measure the player', () => {
    const sdCard = {
      id: 'sd',
      type: 'studioNode',
      position: { x: 0, y: 0 },
      data: {
        label: 'SD Card', nodeType: 'SDCard', category: 'show',
        properties: { sdCsPin: 10 }, inputs: [], outputs: [],
      },
    }
    const performanceGenerator = {
      id: 'performance',
      type: 'studioNode',
      position: { x: 0, y: 0 },
      data: {
        label: 'Performance Generator', nodeType: 'PerformanceGenerator', category: 'show',
        properties: {}, inputs: [], outputs: [],
      },
    }

    // The generator's frame edge is what makes this a show: it names the LED
    // output the player will drive. Without it there is no target, so there is
    // no player to measure — see resolveShowTarget.
    const showEdge = { id: 'show', source: 'performance', target: 'matrix', sourceHandle: 'frame', targetHandle: 'frame' }

    function setShowGraph() {
      useGraphStore.setState({
        nodes: [sdCard, performanceGenerator, output] as never[],
        edges: [showEdge] as never[],
        selectedNodeId: null,
        graphData: {},
        graphs: { root: { id: 'root', name: 'Main' } },
        activeGraphId: 'root',
      })
    }

    it('measures the player sketch, not the one an SD show never flashes', async () => {
      // The player is a different binary — audio and SD libraries, showA/showB,
      // a buffer per pattern — and always the larger one. Measuring the normal
      // sketch reported comfortable headroom for designs that could not link.
      setShowGraph()
      const setTarget = vi.spyOn(useCapacityStore.getState(), 'setTarget')
      render(<CapacityWatcher />)

      const { subject } = setTarget.mock.calls[0][0]
      const code = ((await setTarget.mock.calls[0][0].generate?.()) ?? null)
      expect(subject).toBe('player')
      expect(code).toContain('Music-Sync Player')
      expect(code).toContain('void provServiceSerial() {')
      setTarget.mockRestore()
    })

    it('measures nothing for a show that has not said where it plays', () => {
      // No target, no player: the sketch that would be measured is one the
      // upload path refuses to build.
      setShowGraph()
      useGraphStore.setState({ edges: [] as never[] })
      const setTarget = vi.spyOn(useCapacityStore.getState(), 'setTarget')
      render(<CapacityWatcher />)
      expect(setTarget.mock.calls[0][0].subject).toBe('sketch')
      setTarget.mockRestore()
    })

    it('measures the player once the show names its output', async () => {
      setShowGraph()
      const setTarget = vi.spyOn(useCapacityStore.getState(), 'setTarget')
      render(<CapacityWatcher />)
      expect(((await setTarget.mock.calls[0][0].generate?.()) ?? null)).not.toBeNull()
      setTarget.mockRestore()
    })

    it('measures the PSRAM player against the same board option the upload sends', async () => {
      useGraphStore.setState({
        nodes: [board, sdCard, performanceGenerator, output] as never[],
        edges: [showEdge] as never[],
        selectedNodeId: null,
        graphData: {},
        graphs: { root: { id: 'root', name: 'Main' } },
        activeGraphId: 'root',
      })
      const setTarget = vi.spyOn(useCapacityStore.getState(), 'setTarget')
      render(<CapacityWatcher />)
      expect(setTarget.mock.calls[0][0].fqbn).toBe('esp32:esp32:esp32s3:PSRAM=opi')
      expect(((await setTarget.mock.calls[0][0].generate?.()) ?? null)).toContain('CRGB* showA = nullptr;')
      expect(((await setTarget.mock.calls[0][0].generate?.()) ?? null)).toContain('psramFound() ? ps_malloc(n) : nullptr')
      setTarget.mockRestore()
    })

    it('keeps the measured player static on a board without PSRAM support', async () => {
      useUploadStore.setState({ selectedFqbn: 'arduino:avr:uno' })
      useGraphStore.setState({
        nodes: [board, sdCard, performanceGenerator, output] as never[],
        edges: [showEdge] as never[],
        selectedNodeId: null,
        graphData: {},
        graphs: { root: { id: 'root', name: 'Main' } },
        activeGraphId: 'root',
      })
      const setTarget = vi.spyOn(useCapacityStore.getState(), 'setTarget')
      render(<CapacityWatcher />)
      expect(setTarget.mock.calls[0][0].fqbn).toBe('arduino:avr:uno')
      expect(((await setTarget.mock.calls[0][0].generate?.()) ?? null)).toContain('CRGB showA[NUM_LEDS];')
      expect(((await setTarget.mock.calls[0][0].generate?.()) ?? null)).not.toContain('psramFound()')
      setTarget.mockRestore()
    })
  })

  it('has something to measure once a frame does reach it', async () => {
    setGraph(true)
    const setTarget = vi.spyOn(useCapacityStore.getState(), 'setTarget')
    render(<CapacityWatcher />)
    expect(((await setTarget.mock.calls[0][0].generate?.()) ?? null)).not.toBeNull()
    setTarget.mockRestore()
  })

  // A check compiles the sketch, and a Code node's text is C++ in it.
  it('offers nothing to compile while code from elsewhere waits on Run it', async () => {
    clearPatternContentTrustForTests()
    const code = {
      id: 'code', type: 'studioNode', position: { x: 0, y: 0 },
      data: { label: 'Code', nodeType: 'Code', category: 'pattern', properties: { code: 'leds[0] = CRGB::Red; // theirs' }, inputs: [], outputs: [] },
    }
    useGraphStore.setState({
      nodes: [code, output] as never[],
      edges: [{ id: 'e', source: 'code', target: 'matrix', sourceHandle: 'frame', targetHandle: 'frame' }] as never[],
      selectedNodeId: null, graphData: {}, graphs: { root: { id: 'root', name: 'Main' } }, activeGraphId: 'root',
      trusted: false,
    })
    expect(useGraphStore.getState().trusted).toBe(false)
    render(<CapacityWatcher />)
    await waitFor(() => expect(useCapacityStore.getState().status).toBe('awaiting-trust'))
    expect(useCapacityStore.getState().target?.generate).toBeNull()

    act(() => useGraphStore.getState().setTrusted(true))
    await waitFor(() => expect(useCapacityStore.getState().target?.generate).not.toBeNull())
  })

  it('reports toolchain-missing without hitting the network', async () => {
    setGraph(true)
    render(<CapacityWatcher />)
    await waitFor(() => expect(useCapacityStore.getState().status).toBe('toolchain-missing'))
  })

  it('publishes an instant blocker instead of a compile target when the selected board budget is exceeded', async () => {
    setGraph(true)
    /*
     * Three screens and a 64x64 matrix, where this used to be one screen.
     *
     * The classic-ESP32 graph-allocation budget was raised from 48 KiB to
     * 96 KiB on 2026-09-22 after a custom screen was measured running on that
     * chip, so a single design is now something the gate should admit rather
     * than refuse. What this test is actually about is unchanged: an
     * over-budget graph must publish an instant blocker instead of going near
     * a toolchain. Three designs plus a real matrix is over by a clear margin —
     * the LVGL heap is charged once and the per-screen buffers three times.
     */
    const documents = ['a', 'b', 'c'].map((id) => createDisplayDocument(`screen-${id}`))
    const board = {
      ...output,
      id: 'board',
      data: { ...output.data, nodeType: 'Board', properties: { profileId: 'esp32-generic-devkit-38pin' } },
    }
    const panels = documents.map((document, index) => ({
      ...output,
      id: `panel-${index}`,
      data: { ...output.data, nodeType: 'TransportDisplay',
        properties: { partId: 'st7789v-xpt2046-touch-240x320', tftRotation: '0', tftLayout: 'Custom design', displayId: document.displayId } },
    }))
    const leds = {
      ...output,
      id: 'big-matrix',
      data: { ...output.data, properties: { ...output.data.properties, width: 64, height: 64 } },
    }
    useGraphStore.setState({
      nodes: [...useGraphStore.getState().nodes, board, leds, ...panels] as never[],
      displayDocuments: Object.fromEntries(documents.map((document) => [document.displayId, document])),
    })

    render(<CapacityWatcher />)

    await waitFor(() => expect(useCapacityStore.getState().status).toBe('preparation-failed'))
    const target = useCapacityStore.getState().target
    expect((await target?.generate?.()) ?? null).toBeNull()
    expect(target?.preparationError).toContain('exceeds Generic ESP32 DevKit, 38-pin')
    expect(target?.preparationError).toContain('Largest contributor: display allocations')
  })

  /*
   * Generating the sketch walks every collected pattern and bakes their
   * thumbnails, seconds of work for a large collection. Publishing the target
   * used to do it on every edit — and, through a registry rebuilt on each
   * click, on every selection change too — which froze the editor. Only a
   * check may generate, and only a codegen-relevant edit may move the key.
   */
  it('publishes a target without generating the sketch, and ignores selection and moves', () => {
    setGraph(true)
    vi.mocked(generateCpp).mockClear()
    render(<CapacityWatcher />)
    const key = useCapacityStore.getState().target?.key
    expect(useCapacityStore.getState().target?.generate).toBeTypeOf('function')
    act(() => useGraphStore.setState((s) => ({
      nodes: s.nodes.map((node) => node.id === 'sc'
        ? { ...node, selected: true, position: { x: 40, y: 12 } }
        : node),
    })))
    expect(useCapacityStore.getState().target?.key).toBe(key)
    act(() => useGraphStore.setState((s) => ({
      nodes: s.nodes.map((node) => node.id === 'sc'
        ? { ...node, data: { ...node.data, properties: { color: '#ff0000' } } }
        : node),
    })))
    expect(useCapacityStore.getState().target?.key).not.toBe(key)
    expect(generateCpp).not.toHaveBeenCalled()
  })
})
