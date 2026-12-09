import { describe, it, expect, beforeEach } from 'vitest'
import { usePreviewStore } from '../previewStore'

// A minimal 1×1 frame; a fresh object every call, like the evaluator's pool.
const frame = () => [[{ r: 9, g: 8, b: 7 }]]

function publish(entries: Record<string, Record<string, unknown>>) {
  usePreviewStore.getState().setOutputs(new Map(Object.entries(entries)))
}

const published = (nodeId: string) => usePreviewStore.getState().outputs.get(nodeId)?.frame

describe('previewStore frame copies', () => {
  beforeEach(() => usePreviewStore.getState().clear())

  it('copies each frame into one store-owned buffer per port', () => {
    const source = frame()
    publish({ a: { frame: source } })
    const c1 = published('a') as { r: number }[][]
    expect(c1).not.toBe(source)
    expect(c1).toEqual(source)
    // The pool hands the next pass a recycled frame: the store's copy holds.
    source[0][0].r = 200
    expect(c1[0][0].r).toBe(9)
    publish({ a: { frame: [[{ r: 1, g: 2, b: 3 }]] } })
    expect(published('a')).toBe(c1)   // rewritten in place, no second buffer
    expect(c1[0][0]).toEqual({ r: 1, g: 2, b: 3 })
  })

  it('tells subscribers of every publish, though the frame keeps its identity', () => {
    let calls = 0
    const stop = usePreviewStore.subscribe(() => { calls += 1 })
    publish({ a: { frame: frame() } })
    publish({ a: { frame: frame() } })
    stop()
    expect(calls).toBe(2)
  })

  it('keeps a frame carried forward from the last publish', () => {
    publish({ a: { frame: [[{ r: 4, g: 5, b: 6 }]] } })
    const ports = usePreviewStore.getState().outputs.get('a')!
    publish({ a: ports })
    expect(usePreviewStore.getState().outputs.get('a')).toBe(ports)
    expect(published('a')).toEqual([[{ r: 4, g: 5, b: 6 }]])
  })

  it('takes a new buffer when the frame changes size', () => {
    publish({ a: { frame: frame() } })
    const small = published('a')
    publish({ a: { frame: [[{ r: 1, g: 1, b: 1 }, { r: 2, g: 2, b: 2 }]] } })
    expect(published('a')).not.toBe(small)
    expect(published('a')).toEqual([[{ r: 1, g: 1, b: 1 }, { r: 2, g: 2, b: 2 }]])
  })

  it('forgets the copy buffers of nodes that stop publishing', () => {
    publish({ a: { frame: frame() } })
    const before = published('a')
    // 'a' was deleted from the graph: the next publish no longer contains it,
    // so its copy buffer must be released rather than retained forever.
    publish({ b: { value: 1 } })
    expect(published('a')).toBeUndefined()
    // Re-adding a node with the same id starts from fresh buffers.
    publish({ a: { frame: frame() } })
    expect(published('a')).not.toBe(before)
    publish({ a: { frame: frame() } })
    expect(published('a')).not.toBe(before)
  })

  it('publishes a live Stereo VU frame without replacing other node previews', () => {
    publish({ vu: { status: 'ready' }, matrix: { frame: frame() } })
    const matrixBefore = usePreviewStore.getState().outputs.get('matrix')
    const vu = { active: true, left: [{ r: 1, g: 2, b: 3 }], right: [] }

    usePreviewStore.getState().setStereoVu('vu', vu)

    expect(usePreviewStore.getState().outputs.get('vu')).toEqual({ status: 'ready', vu })
    expect(usePreviewStore.getState().outputs.get('matrix')).toBe(matrixBefore)
  })
})
