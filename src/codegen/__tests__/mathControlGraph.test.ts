import { describe, expect, it } from 'vitest'
import type { StudioEdge, StudioNode } from '../../state/graphStore'
import { NODE_LIBRARY, libraryDefaults } from '../../state/nodeLibrary'
import { createControlGraph, controlGraphCpp } from '../controlGraph'
import { generateCpp } from '../cppGenerator'
import { CPP_SHIM_HELPER_LINES, PHI_DEFINE_CPP } from '../graphControlNodesCpp'
import { compileCppSnippet } from '../../test-utils/cppSnippet'

/*
 * A show's or player's control graph once refused Smooth, Ease, Switch, Not,
 * Sample & Hold, Timer and Expression, so a template could not smooth a knob
 * or time a hold. Each now runs the normal sketch's own lines.
 */

function node(id: string, nodeType: string, properties: Record<string, unknown> = {}): StudioNode {
  const definition = NODE_LIBRARY.find((entry) => entry.type === nodeType)
  return {
    id, type: 'studioNode', position: { x: 0, y: 0 },
    data: {
      label: definition?.label ?? nodeType, nodeType, category: definition?.category ?? 'math',
      properties: { ...libraryDefaults(nodeType), ...properties },
      inputs: definition?.inputs ?? [], outputs: definition?.outputs ?? [],
    },
  } as StudioNode
}

const edge = (source: string, sourceHandle: string, target: string, targetHandle: string): StudioEdge => ({
  id: `${source}-${sourceHandle}-${target}-${targetHandle}`,
  source, sourceHandle, target, targetHandle,
}) as StudioEdge

const linesOf = (source: string, marker: string) => source.split('\n').filter((line) => line.includes(marker))

describe('math nodes in a control graph', () => {
  it.each([
    ['Smooth', 'result', 'float', { response: 0.4, fall: 0.1 }, '_smT_m'],
    ['Ease', 'result', 'float', { easeType: 'inOutCubic' }, 'n_m_result'],
    ['Switch', 'result', 'float', { select: true }, 'n_m_result'],
    ['Not', 'result', 'bool', {}, 'n_m_result'],
    ['SampleHold', 'result', 'float', {}, '_shP_m'],
    ['Timer', 'seconds', 'float', { mode: 'Timer', durationSec: 30 }, '_tmr'],
    ['Timer', 'done', 'bool', { mode: 'Stopwatch' }, '_tmr'],
    ['Expression', 'result', 'float', { formula: 'a * 2 + sin(t)' }, 'n_m_result'],
  ] as const)('%s resolves its %s', (nodeType, port, type, props, marker) => {
    const graph = createControlGraph([node('m', nodeType, props)], [])
    expect(graph.resolve('m', port, type)).not.toBeNull()
    expect([...graph.errors]).toEqual([])
    expect(controlGraphCpp(graph).loop.join('\n')).toContain(marker)
  })

  it('emits the normal sketch lines for a wired Smooth, Sample & Hold and Switch', () => {
    const knob = node('k', 'Wave')
    const nodes = [knob, node('s', 'Smooth', { response: 0.3 }), node('h', 'SampleHold'), node('w', 'Switch'), node('i', 'Interval')]
    const edges = [
      edge('k', 'result', 's', 'value'),
      edge('s', 'result', 'h', 'value'), edge('i', 'pulse', 'h', 'trigger'),
      edge('h', 'result', 'w', 'b'), edge('i', 'pulse', 'w', 'select'),
    ]
    const graph = createControlGraph(nodes, edges)
    expect(graph.resolve('w', 'result', 'float')).not.toBeNull()
    expect([...graph.errors]).toEqual([])
    const loop = controlGraphCpp(graph).loop.join('\n')
    const normal = generateCpp(nodes, edges)
    for (const marker of ['_smT_s', '_shP_h', 'n_w_result']) {
      const lines = linesOf(loop, marker)
      expect(lines.length, marker).toBeGreaterThan(0)
      for (const line of lines) expect(normal, marker).toContain(line)
    }
  })

  it('takes a fixed Smooth time as a passthrough and a wired one as a filter', () => {
    const fixed = createControlGraph([node('m', 'Smooth', { response: 0, fall: 0 })], [])
    fixed.resolve('m', 'result', 'float')
    const still = controlGraphCpp(fixed).loop.join('\n')
    expect(still).toContain('float n_m_result = 0;')
    expect(still).not.toContain('_smT_m')
    const wired = createControlGraph([node('c', 'Constant', { value: 0 }), node('m', 'Smooth', { response: 0, fall: 0 })], [edge('c', 'value', 'm', 'response')])
    expect(wired.resolve('m', 'result', 'float')).not.toBeNull()
    expect(controlGraphCpp(wired).loop.join('\n')).toContain('_smT_m')
  })

  it('follows Timer Run and Switch Select switches when unwired', () => {
    const loopOf = (n: StudioNode, port: string, type: 'float' | 'bool') => {
      const graph = createControlGraph([n], [])
      expect(graph.resolve(n.id, port, type)).not.toBeNull()
      return controlGraphCpp(graph).loop.join('\n')
    }
    expect(loopOf(node('t', 'Timer', { mode: 'Stopwatch', run: false }), 'seconds', 'float')).toContain('if (false) _tmrAcc_t')
    expect(loopOf(node('t', 'Timer', { mode: 'Stopwatch' }), 'seconds', 'float')).toContain('  _tmrAcc_t = _tmrAcc_t + _tmrDt_t;')
    const b = loopOf(node('w', 'Switch', { select: true }), 'result', 'float')
    expect(b).toContain('float n_w_result = (true) ? (1) : (0);')
  })

  it('gives an Expression the control clock, the canvas size and its helpers', () => {
    const graph = createControlGraph([node('m', 'Expression', { formula: 'beatsin8(60) / 255 * PHI + W' })], [])
    expect(graph.resolve('m', 'result', 'float')).not.toBeNull()
    const compiled = controlGraphCpp(graph)
    const loop = compiled.loop.join('\n')
    expect(loop).toContain('float _controlTime = ')
    expect(loop).toContain('float t=_controlTime; (void)t;')
    expect(loop).not.toContain('WIDTH')
    for (const line of CPP_SHIM_HELPER_LINES) expect(compiled.helpers).toContain(line)
    expect(compiled.helpers).toContain(PHI_DEFINE_CPP)
  })

  it('runs an Expression the same as the preview formula', () => {
    const graph = createControlGraph([node('c', 'Constant', { value: 3 }), node('m', 'Expression', { formula: 'a * 2 + b' })], [edge('c', 'value', 'm', 'a')])
    expect(graph.resolve('m', 'result', 'float')).not.toBeNull()
    const loop = controlGraphCpp(graph, '0.0f').loop
    // The harness runs JavaScript, where `(void)a;` does not parse.
    const step = compileCppSnippet(loop.map((line) => line.replace(/\(void\)\w+;/g, '')), [], ['n_m_result'])
    expect(step(0).n_m_result).toBe(6)
  })

  it('integrates a Hue Cycle rate on the control clock', () => {
    const graph = createControlGraph([node('h', 'HueCycle', { rate: 0.2 })], [])
    expect(graph.resolve('h', 'color', 'color')).not.toBeNull()
    const loop = controlGraphCpp(graph).loop.join('\n')
    expect(loop).toContain('static float _phase_h = 0.0f, _phase_hT = -1.0f;')
    expect(loop).toContain('_controlTime < _phase_hT')
    expect(loop).not.toContain('fmodf(_controlTime * (0.2)')
  })
})
