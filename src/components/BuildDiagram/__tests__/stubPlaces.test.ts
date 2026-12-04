import { afterEach, describe, expect, it } from 'vitest'
import {
  PERIPHERAL_RENDER_H, PERIPHERAL_RENDER_W, PERIPHERAL_STUB_LEAD, STUB_STAGGER,
  peripheralGroundPadIndex, peripheralLaneBase, peripheralPowerPadIndex, peripheralStubDrop, peripheralStubPlaces,
  type ItemLayout,
} from '../physicalDiagramLayout'
import { partById, registerParts, resetRegisteredPartsForTests, type PartCatalogueEntry } from '../../../build/parts/partCatalogue'
import type { HardwareManifestItem } from '../../../build/hardwareManifest'

const INA219 = 'adafruit-ina219-current-sensor'

function layout(partId: string): ItemLayout {
  const item = {
    id: 'monitor', kind: 'power-monitor-input', title: 'Monitor', subtitle: '', sourceNodeId: 'monitor',
    supported: true, pins: [], facts: { partId },
  } as unknown as HardwareManifestItem
  return { item, x: 100, y: 200, width: PERIPHERAL_RENDER_W, height: PERIPHERAL_RENDER_H }
}

afterEach(() => resetRegisteredPartsForTests())

describe('supply and ground stubs', () => {
  it('steps a stub down when it sits too close to the one beside it to share a caption line', () => {
    const at = layout(INA219)
    const places = peripheralStubPlaces(at)
    const supply = places.get(peripheralPowerPadIndex(at.item)!)!
    const ground = places.get(peripheralGroundPadIndex(at.item))!
    // VIN and GND are neighbours on a 2.54 mm header.
    expect(ground.x - supply.x).toBeLessThan(26)
    expect(ground.lead - supply.lead).toBe(STUB_STAGGER)
    expect(supply.route).toBeUndefined()
    // The lanes below the row make room for the deeper caption.
    expect(peripheralStubDrop(at.item)).toBeGreaterThan(0)
    expect(peripheralLaneBase([at.item])).toBeGreaterThan(peripheralLaneBase([]))
  })

  it('hangs a side column beside the part, lowest pad innermost, with every symbol below the picture', () => {
    // The INA219 with its supply pads moved up the right edge, as on a PCF8574 board.
    const base = partById(INA219) as PartCatalogueEntry
    const pads = base.pads!.map((pad) => pad.label === 'VIN' ? { ...pad, xPx: 392, yPx: 120 }
      : pad.label === 'GND' ? { ...pad, xPx: 392, yPx: 100 } : pad)
    const [registered] = registerParts([{ ...base, partId: 'side-column-test', pads }], 'downloaded')
    expect(registered.status).toBe('added')
    const at = layout('side-column-test')
    const places = peripheralStubPlaces(at)
    const supply = places.get(peripheralPowerPadIndex(at.item)!)!
    const ground = places.get(peripheralGroundPadIndex(at.item))!
    const rightEdge = at.x + PERIPHERAL_RENDER_W
    expect(supply.route).toMatch(/^M[\d.]+ [\d.]+H[\d.]+$/)
    expect(supply.x).toBeGreaterThan(rightEdge)
    // VIN is the lower pad, so its stub is the inner one and GND's run crosses nothing.
    expect(ground.x).toBeGreaterThan(supply.x)
    for (const place of [supply, ground]) {
      expect(place.lead).toBeGreaterThanOrEqual(PERIPHERAL_STUB_LEAD)
      expect(place.y + place.lead).toBeGreaterThan(at.y + PERIPHERAL_RENDER_H / 2)
    }
  })
})
