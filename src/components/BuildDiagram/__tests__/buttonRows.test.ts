import { describe, expect, it } from 'vitest'
import { splitButtonRows } from '../buttonRows'
import type { HardwareManifestItem, HardwarePinUse, HardwareProviderLine } from '../../../build/hardwareManifest'

function pinUse(row: string, pin: number, signalOrder?: number): HardwarePinUse {
  return { label: `Button ${row} pin`, nodeId: 'bank', nodeType: 'ButtonBank', propertyKey: `buttons.r${row}.pin`, pin, requirement: null, signalOrder }
}

function bank(pins: HardwarePinUse[], providerLines: HardwareProviderLine[] = [], facts: Record<string, unknown> = {}): HardwareManifestItem {
  return {
    id: 'button-input:bank', kind: 'button-input', title: 'Button', subtitle: '', sourceNodeId: 'bank',
    supported: true, pins, providerLines, facts: { partId: 'tactile-switch-12mm', ...facts },
  } as unknown as HardwareManifestItem
}

const connection = (item: HardwareManifestItem, pin: HardwarePinUse) => ({ id: `${item.id}:${pin.propertyKey}`, itemId: item.id })

describe('splitButtonRows', () => {
  it('draws each row of a Button as its own switch with its own wire', () => {
    const pins = [pinUse('1', 25), pinUse('2', 26), pinUse('3', 27)]
    const item = bank(pins, [], { lampCount: 3 })
    const other = { id: 'pot', itemId: 'pot-input:pot' }
    const split = splitButtonRows([item], [...pins.map((pin) => connection(item, pin)), other])
    expect(split.items.map((row) => [row.id, row.title, row.pins.map((pin) => pin.pin)])).toEqual([
      ['button-input:bank#1', 'Button 1', [25]],
      ['button-input:bank#2', 'Button 2', [26]],
      ['button-input:bank#3', 'Button 3', [27]],
    ])
    expect(split.items.every((row) => row.facts.lampCount === 1)).toBe(true)
    expect(split.connections.map((entry) => entry.itemId)).toEqual(['button-input:bank#1', 'button-input:bank#2', 'button-input:bank#3', 'pot-input:pot'])
    expect(split.sourceOf.get('button-input:bank#2')).toBe(item.id)
  })

  it('splits rows on an expander pin too, each row its part\'s first line', () => {
    const line = (row: number, pin: number): HardwareProviderLine => ({
      propertyKey: `buttons[${row}].pin`, order: row, label: `Button ${row + 1} pin`, providerItemId: 'gpio-expander:gpx', pin, pinLabel: `P${pin}`,
    })
    const split = splitButtonRows([bank([], [line(0, 0), line(1, 1)])], [])
    expect(split.items.map((row) => row.providerLines?.map((entry) => [entry.pinLabel, entry.order]))).toEqual([[['P0', 0]], [['P1', 0]]])
  })

  it('leaves a one-row Button, and every other part, as it is', () => {
    const single = bank([pinUse('1', 25)])
    const split = splitButtonRows([single], [connection(single, single.pins[0])])
    expect(split.items).toEqual([single])
    expect(split.sourceOf.size).toBe(0)
  })
})
