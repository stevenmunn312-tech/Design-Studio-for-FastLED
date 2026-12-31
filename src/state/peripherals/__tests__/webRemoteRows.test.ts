import { describe, expect, it } from 'vitest'
import { TOUCH_CONTROL_ADD_HANDLE } from '../../displays/displayRegistry'
import { drawnWebRemoteRows } from '../webRemoteRows'

const rows = Array.from({ length: 9 }, (_, i) => ({ id: `remote:s${i}` }))

describe('Web Remote rows', () => {
  it('folds only a remote with more than 8 controls, and never a wired row', () => {
    expect(drawnWebRemoteRows(rows.slice(0, 8), new Set(), 8, false)).toEqual({ drawn: rows.slice(0, 8), folded: 0 })
    expect(drawnWebRemoteRows(rows, new Set(['remote:s4']), 9, false)).toEqual({ drawn: [rows[4]], folded: 8 })
    expect(drawnWebRemoteRows(rows, new Set(['remote:s4']), 9, true).drawn).toEqual(rows)
  })

  it('always draws the Add control socket, and does not count it as folded', () => {
    const add = { id: TOUCH_CONTROL_ADD_HANDLE }
    expect(drawnWebRemoteRows([...rows, add], new Set(), 9, false)).toEqual({ drawn: [add], folded: 9 })
  })
})
