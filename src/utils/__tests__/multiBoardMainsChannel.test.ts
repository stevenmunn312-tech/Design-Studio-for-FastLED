import { describe, expect, it } from 'vitest'
import type { StudioNode } from '../../state/graphStore'
import { boardPartition } from '../../build/boardPartition'
import { planMainsBanks } from '../../build/power/mainsBanks'
import { buildBoardDiagnostics, buildDiagnosticsForBoard } from '../multiBoardValidation'

function node(id: string, nodeType: string, properties: Record<string, unknown> = {}): StudioNode {
  return {
    id, type: 'studioNode', position: { x: 0, y: 0 },
    data: { label: id, nodeType, category: 'output', properties, inputs: [], outputs: [] },
  } as unknown as StudioNode
}

const boards = [node('board-root', 'Board'), node('board-2', 'Board')]
const onTwo = { boardId: 'board-2' }
const relay = node('Relay', 'RelayOutput', { partId: 'relay-module-2ch-5v' })
const coil = (id: string, extra: Record<string, unknown> = {}) =>
  node(id, 'Contactor', { partId: 'finder-22-44-0-024-4310', coilDriver: 'Relay#1', ...extra })
const supply = (id: string, extra: Record<string, unknown> = {}) =>
  node(id, 'PowerSupply', { partId: 'mean-well-lrs-350-5', voltage: 5, ratedCurrentA: 60, switchedBy: 'Relay#1', ...extra })
const options = { targets: {} }
const conflicts = <T extends { id: string }>(issues: T[]) => issues.filter((issue) => /:(coil-shared|double-use)/.test(issue.id))
const onBoard = (nodes: StudioNode[], boardId: string) => conflicts(buildDiagnosticsForBoard(nodes, [], boardId, options))
const onSheet = (nodes: StudioNode[], boardId: string) =>
  conflicts(planMainsBanks(boardPartition(nodes, [], boardId).nodes).issues)

describe('one relay channel used from two boards', () => {
  const cases: Array<[string, StudioNode[], string, string[]]> = [
    ['two contactor coils', [coil('Coil A'), coil('Coil B', onTwo)], 'coil-shared', ['Coil A on Board 1', 'Coil B on Board 2']],
    ['a coil here and a mains load there', [coil('Coil A'), supply('PSU', onTwo)], 'double-use', ['Coil A on Board 1', 'PSU on Board 2']],
    ['a mains load here and a coil there', [supply('PSU'), coil('Coil B', onTwo)], 'double-use', ['Coil B on Board 2', 'PSU on Board 1']],
    ['a coil and a mains load, both away from the relay', [coil('Coil B', onTwo), supply('PSU', onTwo)], 'double-use', ['Coil B on Board 2', 'PSU on Board 2', 'Relay is on Board 1']],
  ]

  it.each(cases)('is one blocking card for %s, on every board involved', (_name, users, rule, named) => {
    const nodes = [...boards, relay, ...users]
    const all = conflicts(buildBoardDiagnostics(nodes, [], options))
    expect(all).toHaveLength(1)
    expect(all[0]).toMatchObject({ id: `mains:Relay#1:${rule}`, severity: 'error' })
    expect(all[0].title).not.toMatch(/^Board/)
    for (const text of named) expect(all[0].message).toContain(text)
    for (const boardId of ['board-root', 'board-2']) {
      expect(onBoard(nodes, boardId)).toHaveLength(1)
      expect(onSheet(nodes, boardId)).toHaveLength(1)
    }
  })

  it('words the card as the one-board rule does', () => {
    const together = conflicts(buildBoardDiagnostics([boards[0], relay, coil('Coil A'), coil('Coil B')], [], options))[0]
    const apart = conflicts(buildBoardDiagnostics([...boards, relay, coil('Coil A'), coil('Coil B', onTwo)], [], options))[0]
    expect(apart.title).toBe(together.title)
    expect(apart.message.startsWith(together.message)).toBe(true)
    expect(apart.fix).toBe(together.fix)
  })

  it('is forgotten once the boards give each coil its own channel', () => {
    const nodes = [...boards, relay, coil('Coil A'), coil('Coil B', onTwo)]
    const stale = boardPartition(nodes, [], 'board-root').board!
    const next = [stale, boards[1], relay, coil('Coil A'), coil('Coil B', { ...onTwo, coilDriver: 'Relay#2' })]
    expect(conflicts(buildBoardDiagnostics(next, [], options))).toEqual([])
    expect(onSheet(next, 'board-root')).toEqual([])
  })

  it('lets supplies on two boards share the channel as one bank', () => {
    const nodes = [...boards, relay, supply('PSU A'), supply('PSU B', onTwo)]
    expect(conflicts(buildBoardDiagnostics(nodes, [], options))).toEqual([])
    const banks = planMainsBanks(boardPartition(nodes, [], 'board-root').nodes).banks
    expect(banks.map((bank) => bank.supplies.length)).toEqual([2])
  })
})

describe('a channel the relay module on another board does not have', () => {
  it('is reported for a contactor coil', () => {
    const nodes = [...boards, relay, coil('Coil B', { ...onTwo, coilDriver: 'Relay#3' })]
    expect(buildBoardDiagnostics(nodes, [], options).filter((c) => c.id === 'mains:Coil B:coil-driver-missing')).toHaveLength(1)
  })

  it('is reported for a supply', () => {
    const nodes = [...boards, relay, supply('PSU', { ...onTwo, switchedBy: 'Relay#3' })]
    expect(buildBoardDiagnostics(nodes, [], options).filter((c) => c.id === 'mains:PSU:switch-missing')).toHaveLength(1)
  })
})
