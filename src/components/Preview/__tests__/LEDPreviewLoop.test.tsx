// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, render } from '@testing-library/react'

const ticks: number[] = []
vi.mock('../previewEvaluation', async (importActual) => {
  const actual = await importActual<typeof import('../previewEvaluation')>()
  return {
    ...actual,
    evaluatePreviewPasses: (...args: Parameters<typeof actual.evaluatePreviewPasses>) => {
      ticks.push(args[0].tick)
      return actual.evaluatePreviewPasses(...args)
    },
  }
})

import LEDPreview from '../LEDPreview'
import { useGraphStore, type StudioNode } from '../../../state/graphStore'
import { NODE_LIBRARY, libraryDefaults } from '../../../state/nodeLibrary'
import { createPhoneDocument } from '../../../state/displays/phoneDocument'
import {
  applyWebRemoteSnapshot, readPhoneLive, resetWebRemoteRuntime, snapshotWebRemotes, writeWebRemoteControl,
} from '../../../state/peripherals/webRemoteRuntime'
import { createPreviewWorkerHandler, type PreviewWorkerRequest } from '../previewWorker'

const drawn = new Map<HTMLCanvasElement, number>()
const fakeContext = (hit: () => void) => {
  const gradient = { addColorStop: () => {} }
  const store: Record<string | symbol, unknown> = {}
  return new Proxy(store, {
    get: (target, key) => key in target ? target[key] : () => {
      if (key === 'fillRect' || key === 'drawImage' || key === 'fill' || key === 'putImageData') hit()
      if (key === 'createImageData' || key === 'getImageData') return { data: new Uint8ClampedArray(4) }
      return gradient
    },
    set: (target, key, value) => { target[key] = value; return true },
  })
}

let queue: FrameRequestCallback[] = []
let now = 1000
const frames = (count: number, gaps = [17]) => act(() => {
  for (let i = 0; i < count; i++) {
    now += gaps[i % gaps.length]
    const run = queue; queue = []
    for (const cb of run) cb(now)
  }
})

const node = (id: string, nodeType: string, properties: Record<string, unknown> = {}) => {
  const def = NODE_LIBRARY.find((n) => n.type === nodeType)!
  return {
    id, type: 'studioNode', position: { x: 0, y: 0 },
    data: { label: nodeType, nodeType, category: def.category, properties: { ...libraryDefaults(nodeType), ...properties }, inputs: def.inputs, outputs: def.outputs },
  } as unknown as StudioNode
}

beforeEach(() => {
  queue = []
  ticks.length = 0
  drawn.clear()
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })
  vi.stubGlobal('requestIdleCallback', (cb: () => void) => { cb(); return 1 })
  vi.stubGlobal('cancelIdleCallback', () => {})
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => { queue.push(cb); return queue.length })
  vi.stubGlobal('cancelAnimationFrame', () => {})
  vi.spyOn(performance, 'now').mockImplementation(() => now)
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement, kind: string) {
    if (kind !== '2d') return null
    return fakeContext(() => drawn.set(this, (drawn.get(this) ?? 0) + 1)) as never
  } as never)
})

afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks() })

describe('the preview render loop', () => {
  it('draws to the canvas mounted after a matrix, a standalone VU, then a matrix', () => {
    const matrix = node('out', 'MatrixOutput', { width: 8, height: 8 })
    const vu = node('vu', 'StereoVuMeter', { targetOutputId: '' })
    act(() => { useGraphStore.getState().loadGraph([matrix, vu], []) })
    const view = render(<LEDPreview />)
    const main = () => view.container.querySelector('[class*="canvasStack"] canvas') as HTMLCanvasElement | null
    frames(10)
    const first = main()!
    expect(drawn.get(first) ?? 0).toBeGreaterThan(0)

    act(() => { useGraphStore.setState({ nodes: [vu] }) })
    ticks.length = 0
    frames(5)
    expect(main()).toBeNull()
    expect(ticks.length).toBeGreaterThan(0)

    act(() => { useGraphStore.setState({ nodes: [matrix, vu] }) })
    frames(20)
    const second = main()!
    expect(second).not.toBe(first)
    expect(drawn.get(second) ?? 0).toBeGreaterThan(0)
  })

  it('holds the clock exactly still at Master Speed 0, however uneven the frames', () => {
    act(() => {
      useGraphStore.getState().loadGraph([
        node('solid', 'SolidColor'),
        node('speed', 'MasterSpeed', { speed: 0 }),
        node('out', 'MatrixOutput', { width: 8, height: 8 }),
      ], [{ id: 'e', source: 'solid', sourceHandle: 'frame', target: 'out', targetHandle: 'frame' }])
    })
    render(<LEDPreview />)
    frames(30, [16, 22, 17, 30, 20, 26])
    expect(ticks.length).toBeGreaterThan(10)
    const settled = ticks.slice(3)
    expect(settled).toEqual(settled.map(() => settled[0]))
  })
})

describe('live values for a phone page', () => {
  const wire = (source: string, sourceHandle: string, target: string, targetHandle: string) => (
    { id: `${source}-${target}-${targetHandle}`, source, sourceHandle, target, targetHandle })
  /** A page whose Slider dims the output, and shows its own value. */
  const loadPage = () => act(() => {
    useGraphStore.getState().loadGraph(
      [node('r', 'WebRemoteInput', { displayId: 'r' }), node('fill', 'SolidColor'), node('out', 'MatrixOutput', { width: 4, height: 4 })],
      [wire('fill', 'frame', 'out', 'frame'), wire('r', 'remote:level', 'out', 'brightness'), wire('r', 'remote:level', 'r', 'widget:reading:value')],
      { displayDocuments: { r: { ...createPhoneDocument('r', []), widgets: [
        { id: 'level', type: 'Slider', label: 'Level', properties: { min: 0, max: 1, step: 0.01, initial: 0.25 } },
        { id: 'reading', type: 'Numeric Readout', label: 'Reading', properties: {} },
      ] } } } as never,
    )
  })
  /** A worker that evaluates a request when the test says so. */
  class HeldWorker {
    static last: HeldWorker | null = null
    onmessage: ((event: { data: unknown }) => void) | null = null
    private readonly handle = createPreviewWorkerHandler()
    private request: PreviewWorkerRequest | null = null
    constructor() { HeldWorker.last = this }
    postMessage(request: PreviewWorkerRequest) { this.request = structuredClone(request) }
    terminate() {}
    answer() {
      const { request } = this
      this.request = null
      if (!request) return
      // A real worker's controls are a copy of its own.
      const controls = snapshotWebRemotes()
      const response = structuredClone(this.handle(request))
      applyWebRemoteSnapshot(controls)
      this.onmessage?.({ data: response })
    }
  }
  afterEach(() => { resetWebRemoteRuntime(); HeldWorker.last = null })

  it('are kept from every pass on this thread', () => {
    loadPage()
    render(<LEDPreview />)
    frames(2)
    expect(readPhoneLive('r')).toEqual({ l: [0.25], f: null })
    writeWebRemoteControl('r', 'level', 0.5)
    frames(1)
    expect(readPhoneLive('r')).toEqual({ l: [0.5], f: null })
  })

  it('are kept from the worker\'s answers, and not from one that comes after the remote went', () => {
    vi.stubGlobal('Worker', HeldWorker)
    loadPage()
    render(<LEDPreview />)
    frames(2)
    writeWebRemoteControl('r', 'level', 0.75)
    // The first answer was asked for before the drag, the second after it.
    HeldWorker.last!.answer()
    frames(1)
    expect(readPhoneLive('r')).toEqual({ l: [0.25], f: null })
    HeldWorker.last!.answer()
    frames(1)
    expect(readPhoneLive('r')).toEqual({ l: [0.75], f: null })

    HeldWorker.last!.answer()
    act(() => { useGraphStore.getState().onNodesChange([{ type: 'remove', id: 'r' }]) })
    expect(readPhoneLive('r')).toBeNull()
    frames(3)
    expect(readPhoneLive('r')).toBeNull()
  })
})
