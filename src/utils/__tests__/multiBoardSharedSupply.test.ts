import { describe, expect, it } from 'vitest'
import type { StudioNode } from '../../state/graphStore'
import { boardPartition } from '../../build/boardPartition'
import { estimatePowerLoad } from '../powerEstimate'
import { buildGraphDiagnostics } from '../validateGraph'
import { buildBoardDiagnostics, buildDiagnosticsForBoard } from '../multiBoardValidation'

function node(id: string, nodeType: string, properties: Record<string, unknown> = {}): StudioNode {
  return {
    id, type: 'studioNode', position: { x: 0, y: 0 },
    data: { label: id, nodeType, category: 'output', properties, inputs: [], outputs: [] },
  } as unknown as StudioNode
}

const boards = [node('board-root', 'Board'), node('board-2', 'Board')]
const supply = (id: string, ratedCurrentA: number, extra: Record<string, unknown> = {}) =>
  node(id, 'PowerSupply', { voltage: 5, ratedCurrentA, ...extra })
const output = (id: string, properties: Record<string, unknown> = {}) =>
  node(id, 'MatrixOutput', { width: 16, height: 16, ...properties })
const onTwo = { boardId: 'board-2' }
const options = { targets: {} }
const view = (nodes: StudioNode[], boardId: string) => boardPartition(nodes, [], boardId).nodes
const supplyIds = (nodes: StudioNode[]) => nodes.filter((n) => n.data.nodeType === 'PowerSupply').map((n) => n.id)

describe('a supply that feeds LED outputs on two boards', () => {
  it('is the supply the other board is checked against, not that board\'s own', () => {
    const nodes = [...boards, supply('psu', 5), supply('own', 40, onTwo), output('outB', { ...onTwo, poweredBy: 'psu' })]
    expect(supplyIds(view(nodes, 'board-2'))).toEqual(['own', 'psu'])
    expect(estimatePowerLoad(view(nodes, 'board-2'))?.supply?.segments.map((s) => s.nodeId)).toEqual(['psu'])
  })

  it('leaves a board\'s own supply as the default for an output that names none', () => {
    const nodes = [...boards, supply('psu', 5), supply('own', 40, onTwo),
      output('named', { ...onTwo, poweredBy: 'psu' }), output('unset', onTwo)]
    const segments = estimatePowerLoad(view(nodes, 'board-2'))!.supply!.segments
    expect(segments.map((s) => s.nodeId).sort()).toEqual(['own', 'psu'])
  })

  it('splits the rating so the two boards\' caps stay inside it together', () => {
    const nodes = [...boards, supply('psu', 10), output('outA', { poweredBy: 'psu' }),
      output('outB', { ...onTwo, poweredBy: 'psu' })]
    const one = estimatePowerLoad(view(nodes, 'board-root'))!
    const two = estimatePowerLoad(view(nodes, 'board-2'))!
    expect(one.supply!.ratingMa).toBe(5000)
    expect(two.supply!.ratingMa).toBe(5000)
    expect(one.supply!.otherBoardsMa).toBe(5000)
    expect(one.defaultCapMa + two.defaultCapMa).toBeLessThanOrEqual(8500)
    const cards = buildBoardDiagnostics(nodes, [], options).filter((c) => c.id.endsWith('-supply-uncapped'))
    expect(cards).toHaveLength(2)
    expect(cards[0].message).toContain('share of your supply')
  })

  it('reports a 12 V supply chosen for 5 V LEDs on the other board', () => {
    const nodes = [...boards, node('psu', 'PowerSupply', { voltage: 12, ratedCurrentA: 5 }),
      output('outB', { ...onTwo, poweredBy: 'psu' })]
    expect(buildBoardDiagnostics(nodes, [], options).some((c) => c.id === 'outB-led-supply-voltage')).toBe(true)
  })

  it('does not save what the other boards draw, and forgets it with one board', () => {
    const nodes = [...boards, supply('psu', 10), output('outA'), output('outB', { ...onTwo, poweredBy: 'psu' })]
    const copy = view(nodes, 'board-root').find((n) => n.id === 'psu')!
    expect(JSON.parse(JSON.stringify(copy))).toEqual(JSON.parse(JSON.stringify(nodes[2])))
    const alone = [nodes[0], copy, nodes[3]]
    expect(estimatePowerLoad(view(alone, 'board-root'))!.supply!.ratingMa).toBe(10000)
  })
})

describe('a mains switch on a different board from its supply', () => {
  const nodes = [...boards, node('relay', 'RelayOutput', onTwo),
    supply('psu', 60, { partId: 'mean-well-lrs-350-5', switchedBy: 'relay#1' }), output('outA'), output('outB', onTwo)]

  it('is not reported as missing, and the switch\'s board plans the supply', () => {
    expect(supplyIds(view(nodes, 'board-2'))).toEqual(['psu'])
    expect(buildBoardDiagnostics(nodes, [], options).some((c) => c.id === 'mains:psu:switch-missing')).toBe(false)
  })

  it('is still reported when the switch is on no board', () => {
    const gone = nodes.filter((n) => n.id !== 'relay')
    expect(buildBoardDiagnostics(gone, [], options).some((c) => c.id === 'mains:psu:switch-missing')).toBe(true)
  })
})

describe('buildDiagnosticsForBoard', () => {
  const errors = (issues: Array<{ severity: string }>) => issues.filter((issue) => issue.severity === 'error').length

  it('counts an LED output with no input as blocking, as Checks does', () => {
    const nodes = [boards[0], output('out')]
    const own = buildDiagnosticsForBoard(nodes, [], 'board-root', options)
    expect(own.some((c) => c.id === 'out-input')).toBe(true)
    expect(errors(own)).toBe(errors(buildGraphDiagnostics(nodes, [])))
    expect(errors(own)).toBe(errors(buildBoardDiagnostics(nodes, [], options)))
  })

  it('leaves another board\'s errors out', () => {
    const nodes = [...boards, output('outB', onTwo)]
    expect(buildDiagnosticsForBoard(nodes, [], 'board-2', options).some((c) => c.id === 'outB-input')).toBe(true)
    expect(buildDiagnosticsForBoard(nodes, [], 'board-root', options).some((c) => c.id === 'outB-input')).toBe(false)
  })
})
