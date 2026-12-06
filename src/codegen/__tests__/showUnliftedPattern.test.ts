import { describe, expect, it, vi } from 'vitest'
import { generateShowSketch } from '../showGenerator'
import { NODE_LIBRARY, libraryDefaults } from '../../state/nodeLibrary'
import type { StudioEdge, StudioNode } from '../../state/graphStore'
import type { GroupRegistry } from '../../state/graphEvaluator'

/*
 * A show lifts a pattern's file-scope declarations and its loop() body; the
 * pattern's setup() never runs there. A node that ever needs a setup step or
 * a file-scope name no lift rule knows must stop the show at generation, not
 * leave a sketch that skips the step or does not compile.
 *
 * No shipped node needs either today, so the probe adds them to the pattern's
 * sketch text for a node named for it.
 */
const probe = vi.hoisted(() => ({ setup: false, global: false }))

vi.mock('../cppGenerator', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../cppGenerator')>()
  return {
    ...actual,
    generateCpp: (...args: Parameters<typeof actual.generateCpp>) => {
      let cpp = actual.generateCpp(...args)
      if (!args[0].some((n) => n.id === 'probe')) return cpp
      if (probe.setup) cpp = cpp.replace('void setup() {\n', 'void setup() {\n  _probeBegin();\n')
      if (probe.global) {
        cpp = cpp.replace('void setup() {\n', 'static uint8_t _probeLevel = 0;\nvoid setup() {\n')
          .replace('void loop() {\n', 'void loop() {\n  _probeLevel++;\n')
      }
      return cpp
    },
  }
})

function node(id: string, nodeType: string, properties: Record<string, unknown> = {}): StudioNode {
  const definition = NODE_LIBRARY.find((entry) => entry.type === nodeType)
  return { id, type: 'studioNode', position: { x: 0, y: 0 }, data: {
    label: nodeType, nodeType, category: definition?.category ?? 'output',
    properties: { ...libraryDefaults(nodeType), ...properties },
    inputs: definition?.inputs ?? [], outputs: definition?.outputs ?? [],
  } } as StudioNode
}

const edge = (source: string, sourceHandle: string, target: string, targetHandle: string): StudioEdge =>
  ({ id: `${source}-${target}`, source, sourceHandle, target, targetHandle }) as StudioEdge

const groups = {
  pattern: {
    nodes: [node('probe', 'SolidColor'), node('end', 'GroupOutput')],
    edges: [edge('probe', 'frame', 'end', 'frame')],
  },
} as unknown as GroupRegistry

const show = () => generateShowSketch(
  [node('out', 'MatrixOutput', { width: 8, height: 8, dataPin: 4 }),
    node('collection', 'PatternCollection', { patternIds: ['pattern'] }), node('show', 'PatternSlideshow')],
  [edge('collection', 'patternset', 'show', 'patternset'), edge('show', 'frame', 'out', 'frame')],
  groups,
)

describe('a pattern the show cannot lift', () => {
  it('lifts an ordinary pattern without complaint', () => {
    probe.setup = false
    probe.global = false
    expect(show()).toContain('void render_p0(')
  })

  it('refuses a pattern whose setup() has a step an empty pattern lacks', () => {
    probe.setup = true
    probe.global = false
    expect(show).toThrow('Pattern "pattern" cannot run in a show: it needs setup steps the show does not run (_probeBegin();)')
  })

  it('refuses a pattern whose loop reads a file-scope name no rule lifts', () => {
    probe.setup = false
    probe.global = true
    expect(show).toThrow('file-scope names the show does not declare (_probeLevel)')
  })
})
