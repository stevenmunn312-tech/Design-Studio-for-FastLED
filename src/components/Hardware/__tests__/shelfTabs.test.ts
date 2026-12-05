// Every online part has a shelf tab before it is downloaded, and keeps that
// tab after: the shelf files both by the part's own categories.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { boardProfileById } from '../../../build/boards/boardProfiles'
import { PART_CATEGORIES_DATA } from '../../../build/generated/partCategoriesData'
import { registerParts, resetRegisteredPartsForTests } from '../../../build/parts/partCatalogue'
import type { PartManifest } from '../../../build/parts/manifest/partManifest'
import { PART_MANIFEST_VERSION } from '../../../build/parts/manifest/vocabulary'
import { PWM_STRIPS_PROPERTY } from '../../../state/peripherals/pwmLedLoad'
import { hardwareShelfCategories } from '../hardwareShelfModel'
import { shelfTabForCategories } from '../shelfGrouping'

afterEach(() => resetRegisteredPartsForTests())

function shelf() {
  const addFixturePart = vi.fn()
  const categories = hardwareShelfCategories({
    nodes: [],
    selectedFqbn: 'esp32:esp32:esp32s3',
    boardProfile: boardProfileById('espressif-esp32-s3-devkitc-1')!,
    nextLedPin: 14,
    hasPartOfType: () => false,
    inputPartBlocker: () => null,
    addInputPart: vi.fn(),
    addFixturePart,
    addLedOutput: vi.fn(),
  })
  return { categories, addFixturePart }
}

/** The tab and group a part's card sits in, once per card. */
function homes(partId: string): string[] {
  return shelf().categories.flatMap((category) => category.items
    .filter((item) => item.partId === partId)
    .map((item) => `${category.id} | ${item.subcategory ?? ''}`))
}

const part = (partId: string, partType: string, categories: string[], block: Record<string, unknown>): PartManifest => ({
  manifestVersion: PART_MANIFEST_VERSION, revision: 1, partId, label: `Test ${partId}`,
  partTypes: [partType], categories, verification: 'reviewed',
  sources: [{ facts: ['dimensionsMm'], ref: 'https://example.test/datasheet' }],
  dimensionsMm: { width: 25, height: 30 }, pinLabelsLeftToRight: ['VCC', 'GND', 'SCL', 'SDA'], supplyRail: 'v3v3',
  ...block,
}) as unknown as PartManifest

describe('shelf tabs', () => {
  it('has a tab for every top category of the tree, so no online part is filed nowhere', () => {
    const tabs = shelf().categories.map((category) => category.id)
    const roots = PART_CATEGORIES_DATA.filter((category) => category.parent === null).map((category) => category.id)
    expect(roots.filter((id) => !tabs.includes(id))).toEqual([])
  })

  it('files expanders, ADC boards and multiplexers under I/O expansion before and after download', () => {
    const tabs = shelf().categories.map((category) => category.id)
    expect(shelfTabForCategories(tabs, ['io-expansion'])).toBe('io-expansion')
    // Its own first category wins over the analog-sensors group it is also filed in.
    expect(shelfTabForCategories(tabs, ['io-expansion', 'analog-sensors'])).toBe('io-expansion')
    registerParts([
      part('test-mcp', 'GpioExpander', ['io-expansion'], { gpioExpander: { device: 'MCP23017', i2cAddresses: [0x20], defaultI2cAddress: 0x20 } }),
      part('test-ads', 'AdcExpander', ['io-expansion', 'analog-sensors'], { adcExpander: { device: 'ADS1115', i2cAddresses: [0x48], defaultI2cAddress: 0x48 } }),
    ], 'downloaded')
    expect(homes('test-mcp')).toEqual(['io-expansion | '])
    expect(homes('test-ads')).toEqual(['io-expansion | '])
  })

  it('shows a downloaded plain strip among the strips, and adds it on a Power Switch', () => {
    registerParts([{
      manifestVersion: PART_MANIFEST_VERSION, revision: 1, partId: 'test-white-strip', label: 'Test white strip',
      partTypes: ['PowerSwitchOutput'], categories: ['led-strips'], verification: 'reviewed',
      sources: [{ facts: ['dimensionsMm'], ref: 'https://example.test/datasheet' }],
      dimensionsMm: { width: 100, height: 10 }, supplyRail: 'none',
      pwmLedLoad: { channels: ['w'], supplyVolts: 12, wattsPerMeter: 9.6 },
    } as unknown as PartManifest], 'downloaded')
    expect(homes('test-white-strip')).toEqual(['led-outputs | Strips'])
    const { categories, addFixturePart } = shelf()
    const led = categories.find((category) => category.id === 'led-outputs')!.items
    const card = led.find((item) => item.partId === 'test-white-strip')!
    expect(card.disabled).toBe(false)
    // One Strips heading: the plain strip sorts in with the addressable ones.
    const groups = led.map((item) => item.subcategory).filter(Boolean)
    expect(groups.filter((group, index) => group !== groups[index - 1]).filter((group) => group === 'Strips')).toHaveLength(1)
    card.onSelect()
    expect(addFixturePart).toHaveBeenCalledWith(
      expect.objectContaining({ nodeType: 'PowerSwitchOutput' }),
      expect.any(String),
      { [PWM_STRIPS_PROPERTY]: [{ partId: 'test-white-strip', lengthM: 1 }] },
    )
  })
})
