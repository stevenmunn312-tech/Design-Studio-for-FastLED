import { describe, expect, it } from 'vitest'
import { codeGlobalNames, codeGlobalValidationIssues } from '../codeGlobalValidation'
import { buildGraphDiagnostics, findDeployBlockingErrors, validateGraph } from '../validateGraph'
import type { StudioNode, StudioEdge } from '../../state/graphStore'
import type { GroupRegistry } from '../../state/graphEvaluator'

const node = (id: string, nodeType: string, properties: Record<string, unknown> = {}) =>
  ({ id, type: 'studioNode', position: { x: 0, y: 0 }, data: { label: nodeType, nodeType, category: 'pattern', properties, inputs: [], outputs: [] } }) as unknown as StudioNode
const edge = (s: string, sh: string, t: string, th: string) =>
  ({ id: `${s}-${t}-${th}`, source: s, sourceHandle: sh, target: t, targetHandle: th }) as unknown as StudioEdge
const out = node('out', 'MatrixOutput', { width: 8, height: 8, dataPin: 5, chipset: 'WS2812B', colorOrder: 'GRB' })
const code = (id: string, globalCode: string) => node(id, 'Code', { globalCode, code: 'fill_solid(leds, NUM_LEDS, CHSV(hue++,255,255));' })
const chain = (a: string, b: string) => ({
  nodes: [code('c1', a), code('c2', b), out],
  edges: [edge('c1', 'frame', 'c2', 'frame'), edge('c2', 'frame', 'out', 'frame')],
})
const names = (source: string) => codeGlobalNames(source).map((entry) => entry.name)

describe('file-scope names of a Code node Global section', () => {
  it('lists variables, functions, types, enumerators and palettes', () => {
    expect(names([
      '#include <math.h>',
      '#define SPEED 3',
      'uint8_t hue = 0, sat[4] = {1, 2, 3, 4};',
      'unsigned long last;',
      'static const CRGB* cursor = nullptr;',
      'void helper(uint8_t v) { int local = v; }',
      'enum Mode { IDLE, RUNNING = 4 };',
      'struct Spark { int x; } sparks[8];',
      'CEveryNMillis tick(20);',
      'void (*effect)() = nullptr;',
      'DEFINE_GRADIENT_PALETTE(heat_gp) { 0, 0, 0, 0, 255, 255, 0, 0 };',
      'enum class Side { LEFT };',
    ].join('\n'))).toEqual(['hue', 'sat', 'last', 'cursor', 'helper', 'Mode', 'IDLE', 'RUNNING',
      'Spark', 'sparks', 'tick', 'effect', 'heat_gp', 'Side'])
  })

  it('ignores declarations of things defined elsewhere, comments and guarded arms', () => {
    expect(names([
      '// uint8_t hue;',
      'void helper(uint8_t v);',
      'struct Spark;',
      'extern int total;',
      '#ifndef ONCE',
      '#define ONCE',
      'int once = 0;',
      '#endif',
    ].join('\n'))).toEqual([])
  })
})

describe('two Code nodes declaring one file-scope name', () => {
  it('blocks the normal sketch and names the duplicate and the nodes', () => {
    const { nodes, edges } = chain('uint8_t hue = 0;', 'uint8_t hue = 0;')
    const gate = findDeployBlockingErrors(nodes, edges)
    expect(gate).toEqual([expect.stringMatching(/Two Code nodes declare hue: .*Code and Code.*Rename hue/)])
    expect(validateGraph(nodes, edges).errors).toEqual(gate)
    const card = buildGraphDiagnostics(nodes, edges).find((issue) => issue.id === 'code-global-hue')
    expect(card).toMatchObject({ severity: 'error', nodeIds: ['c1', 'c2'] })
  })

  it('refuses two functions of one name', () => {
    const { nodes, edges } = chain('void spin() { }', 'void spin() { delay(1); }')
    expect(findDeployBlockingErrors(nodes, edges)).toEqual([expect.stringContaining('declare spin')])
  })

  it('allows a shared include, prototype, alias and different names', () => {
    const shared = '#include <math.h>\nvoid spin(uint8_t v);\ntypedef uint8_t Hue;\n'
    const { nodes, edges } = chain(`${shared}Hue hue = 0;`, `${shared}Hue other = 0;`)
    expect(findDeployBlockingErrors(nodes, edges)).toEqual([])
  })

  it('leaves a parked Code node that the sketch does not hold alone', () => {
    const nodes = [code('c1', 'uint8_t hue = 0;'), code('c2', 'uint8_t hue = 0;'), out]
    expect(codeGlobalValidationIssues(nodes, [edge('c1', 'frame', 'out', 'frame')])).toEqual([])
  })

  it('finds a clash with a Code node inside a group, and selects the Group node', () => {
    const groups = { g: { nodes: [code('inner', 'uint8_t hue = 0;'), node('go', 'GroupOutput')], edges: [edge('inner', 'frame', 'go', 'frame')] } } as unknown as GroupRegistry
    const group = node('grp', 'Group', { groupId: 'g' })
    group.data.outputs = [{ id: 'frame', label: 'Frame', dataType: 'frame' }]
    const nodes = [group, code('c2', 'uint8_t hue = 1;'), out]
    const [issue] = codeGlobalValidationIssues(nodes, [edge('grp', 'frame', 'c2', 'frame'), edge('c2', 'frame', 'out', 'frame')], groups)
    expect(issue.nodeIds).toEqual(['grp', 'c2'])
  })

  const pattern = (id: string, value: number) => ({
    nodes: [code(id, `uint8_t hue = ${value};`), node('go', 'GroupOutput')],
    edges: [edge(id, 'frame', 'go', 'frame')],
  })
  const show = [node('pc', 'PatternCollection', { patternIds: ['g0', 'g1'] }), node('pm', 'PatternSlideshow', { minTime: 8, maxTime: 8, transitionSec: 1 }), out]
  const wires = [edge('pc', 'patternset', 'pm', 'patternset'), edge('pm', 'frame', 'out', 'frame')]

  it('blocks a slideshow whose patterns share a name', () => {
    const groups = { g0: pattern('a', 0), g1: pattern('b', 128) } as unknown as GroupRegistry
    const gate = findDeployBlockingErrors(show, wires, '', undefined, groups)
    expect(gate).toContainEqual(expect.stringMatching(/declare hue: .*pattern 1 in PatternCollection.*pattern 2 in PatternCollection/))
    expect(validateGraph(show, wires, '', undefined, groups).errors).toEqual(gate)
    const card = buildGraphDiagnostics(show, wires, { groups }).find((issue) => issue.id === 'code-global-hue')
    expect(card?.nodeIds).toEqual(['pc'])
  })

  it('ignores a collection that is not wired', () => {
    const groups = { g0: pattern('a', 0), g1: pattern('b', 128) } as unknown as GroupRegistry
    expect(codeGlobalValidationIssues(show, [], groups)).toEqual([])
  })
})
