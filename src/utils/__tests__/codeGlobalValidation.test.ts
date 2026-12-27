import { describe, expect, it } from 'vitest'
import { generateCpp } from '../../codegen/cppGenerator'
import { buildPatternRenderers, generateShowSketch } from '../../codegen/showGenerator'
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
const calling = (id: string, globalCode: string, call: string) => node(id, 'Code', { globalCode, code: call })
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

  const pair = (a: [string, string], b: [string, string]) => ({
    nodes: [calling('c1', ...a), calling('c2', ...b), out],
    edges: chain('', '').edges,
  })
  const blocked = (a: [string, string], b: [string, string]) => {
    const { nodes, edges } = pair(a, b)
    return findDeployBlockingErrors(nodes, edges)
  }

  it('refuses two functions of one name', () => {
    expect(blocked(['void spin() { }', 'spin();'], ['void spin() { delay(1); }', 'spin();']))
      .toEqual([expect.stringContaining('declare spin')])
  })

  it.each([
    ['void spin(int speed) { }', 'void spin(const int other = 2) { }'],
    ['void spin(uint8_t a[4]) { }', 'void spin(uint8_t *values) { }'],
    ['void spin(void) { }', 'void spin( ) { }'],
    ['void spin(void (*f)(int)) { }', 'void spin(void (*f)(int)) { }'],
  ])('refuses one signature written two ways: %s', (a, b) => {
    expect(blocked([a, 'spin(0);'], [b, 'spin(0);'])).toEqual([expect.stringContaining('declare spin')])
  })

  it.each([
    ['void spin(int speed) { }', 'void spin(float speed) { }'],
    ['void spin() { }', 'void spin(uint8_t v) { }'],
    ['void spin(CRGB* p) { }', 'void spin(const CRGB* p) { }'],
    ['void spin(CRGB& c) { }', 'void spin(CHSV& c) { }'],
    ['void spin(Array<int, 4> a) { }', 'void spin(int a) { }'],
  ])('allows overloads: %s', (a, b) => {
    expect(blocked([a, 'spin(x);'], [b, 'spin(y);'])).toEqual([])
  })

  it('allows a duplicate that the sketch prunes because neither node uses it', () => {
    const globals = 'uint8_t spare = 0;\nvoid unused() { spare++; }'
    const { nodes, edges } = pair([globals, 'fill_solid(leds, NUM_LEDS, CRGB::Red);'], [globals, 'fadeToBlackBy(leds, NUM_LEDS, 9);'])
    expect(generateCpp(nodes, edges)).not.toMatch(/\b(?:spare|unused)\b/)
    expect(findDeployBlockingErrors(nodes, edges)).toEqual([])
  })

  it('still refuses a duplicate that only one of the two nodes uses', () => {
    expect(blocked(['uint8_t hue = 0;', 'hue++;'], ['uint8_t hue = 0;', 'fadeToBlackBy(leds, NUM_LEDS, 9);']))
      .toEqual([expect.stringContaining('declare hue')])
  })

  it('tells a group used twice to use it once, not to rename', () => {
    const groups = { g: { nodes: [code('inner', 'uint8_t hue = 0;'), node('go', 'GroupOutput')], edges: [edge('inner', 'frame', 'go', 'frame')] } } as unknown as GroupRegistry
    const group = (id: string) => {
      const entry = node(id, 'Group', { groupId: 'g' })
      entry.data.outputs = [{ id: 'frame', label: 'Frame', dataType: 'frame' }]
      return entry
    }
    const nodes = [group('a'), group('b'), node('mix', 'Blend'), out]
    const [issue] = codeGlobalValidationIssues(nodes, [edge('a', 'frame', 'mix', 'a'), edge('b', 'frame', 'mix', 'b'), edge('mix', 'frame', 'out', 'frame')], groups)
    expect(issue.title).toBe('A group used twice declares hue')
    expect(issue.fix).toMatch(/^Use the group only once/)
    expect(issue.fix).not.toContain('Rename')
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

  it('allows one pattern listed twice, whose Global section is written once', () => {
    const groups = { g0: pattern('a', 0) } as unknown as GroupRegistry
    const twice = [node('pc', 'PatternCollection', { patternIds: ['g0', 'g0'] }), show[1], out]
    expect(generateShowSketch(twice, wires, groups).match(/^uint8_t hue = 0;/gm)).toHaveLength(1)
    // The Music Player takes these helpers as they are.
    expect(buildPatternRenderers(['g0', 'g0'], groups).helpers.join('\n').match(/uint8_t hue = 0;/g)).toHaveLength(1)
    expect(findDeployBlockingErrors(twice, wires, '', undefined, groups)).toEqual([])
  })

  it('ignores a collection that is not wired', () => {
    const groups = { g0: pattern('a', 0), g1: pattern('b', 128) } as unknown as GroupRegistry
    expect(codeGlobalValidationIssues(show, [], groups)).toEqual([])
  })
})
