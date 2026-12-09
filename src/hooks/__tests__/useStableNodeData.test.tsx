import { renderHook } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { useStableNodeData } from '../useStableNodeData'

const data = { a: {}, b: {} }
const list = (x: number, bData: object = data.b) => [
  { id: 'a', data: data.a, position: { x, y: 0 } },
  { id: 'b', data: bData, position: { x: 0, y: 0 } },
]

describe('useStableNodeData', () => {
  it('keeps the first list across a drag, a new array with the same data', () => {
    const first = list(0)
    const { result, rerender } = renderHook(({ nodes }) => useStableNodeData(nodes), { initialProps: { nodes: first } })
    rerender({ nodes: list(40) })
    expect(result.current).toBe(first)
  })

  it('hands on the new list when a node gets new data, is added or is removed', () => {
    const { result, rerender } = renderHook(({ nodes }) => useStableNodeData(nodes), { initialProps: { nodes: list(0) } })
    const edited = list(0, {})
    rerender({ nodes: edited })
    expect(result.current).toBe(edited)
    const shorter = edited.slice(0, 1)
    rerender({ nodes: shorter })
    expect(result.current).toBe(shorter)
  })
})
