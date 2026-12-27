import { afterEach, describe, expect, it } from 'vitest'
import { renderShowFrame, createShowRenderContext } from '../showPreview'
import { resetEvaluatorState, type GroupRegistry } from '../../graphEvaluator'
import { NODE_LIBRARY, libraryDefaults } from '../../nodeLibrary'
import type { StudioEdge, StudioNode } from '../../graphStore'
import type { ShowFile } from '../../../types/showFile'

function node(id: string, type: string): StudioNode {
  const definition = NODE_LIBRARY.find((entry) => entry.type === type)
  return { id, type: 'studioNode', position: { x: 0, y: 0 }, data: {
    label: type, nodeType: type, category: definition?.category ?? 'graph',
    properties: { ...libraryDefaults(type) }, inputs: definition?.inputs ?? [], outputs: definition?.outputs ?? [],
  } } as StudioNode
}
const groups: GroupRegistry = {
  plasma: {
    nodes: [node('p', 'Plasma'), node('go', 'GroupOutput')],
    edges: [{ id: 'e', source: 'p', sourceHandle: 'frame', target: 'go', targetHandle: 'frame' } as StudioEdge],
  },
}
const show: ShowFile = {
  version: 2, songTitle: 's', durationMs: 60000, bpm: 120, patternSet: ['plasma'],
  events: [
    { t: 0, cmd: 'SET_PATTERN', params: { index: 0 } },
    { t: 0, cmd: 'SET_BRIGHTNESS', params: { value: 255 } },
  ],
}

afterEach(() => resetEvaluatorState())

describe('seeking a Performance show back before a pattern entered', () => {
  it('starts the pattern clock again from the new position, never below zero', () => {
    const context = createShowRenderContext()
    const at = (ms: number) => renderShowFrame(show, ms, 8, 6, groups, false, true, [], context)
    const entry = at(20000)
    // The same as a pattern entering there, not one running 15 s before its start.
    expect(at(5000)).toEqual(entry)
    expect(at(5500)).not.toEqual(entry)
  })
})
