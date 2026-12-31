import { describe, expect, it } from 'vitest'
import { TOUCH_CONTROL_ADD_HANDLE } from '../../displays/displayRegistry'
import { createPhoneDocument } from '../../displays/phoneDocument'
import type { WebRemoteControl } from '../webRemote'
import { drawnWebRemoteRows, webRemoteControlGroups } from '../webRemoteRows'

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

describe('Web Remote control groups', () => {
  const controls = ['a', 'b', 'c', 'd', 'e'].map((id): WebRemoteControl => ({ id, type: 'Toggle', label: id, properties: {} }))
  const page = (screens: string[], on: Record<string, string>) => {
    const base = createPhoneDocument('r', controls)
    return {
      ...base,
      screens: screens.map((id) => ({ id, name: id === 'x' ? 'Main' : id })),
      widgets: base.widgets.map((widget) => (on[widget.id]
        ? { ...widget, screenId: on[widget.id], bounds: { x: 0, y: 0, width: 96, height: 48 } } : widget)),
    }
  }
  const names = (...args: Parameters<typeof webRemoteControlGroups>) => webRemoteControlGroups(...args)
    .map((group) => [group.name, group.controls.map((control) => control.id).join('')])

  it('keeps a remote without a design in one unnamed group', () => {
    expect(names(controls, undefined)).toEqual([[null, 'abcde']])
    expect(names([], undefined)).toEqual([[null, '']])
  })

  it('follows the screens, then the list, with unplaced controls last', () => {
    expect(names(controls, page(['Sound', 'Main'], { a: 'Main', c: 'Sound', d: 'Main' })))
      .toEqual([['Sound', 'c'], ['Main', 'ad'], ['Not placed', 'be']])
  })

  it('leaves out an empty screen and keeps two screens of one name apart', () => {
    expect(names(controls, page(['Main', 'Empty', 'x'], { a: 'x', b: 'Main', c: 'x', d: 'Main', e: 'Main' })))
      .toEqual([['Main', 'bde'], ['Main', 'ac']])
    expect(names([], createPhoneDocument('r', []))).toEqual([])
  })
})
