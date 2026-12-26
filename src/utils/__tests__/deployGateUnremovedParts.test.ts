import { afterEach, describe, expect, it } from 'vitest'
import { registerParts, resetRegisteredPartsForTests } from '../../build/parts/partCatalogue'
import type { PartManifest } from '../../build/parts/manifest/partManifest'
import { PART_MANIFEST_VERSION } from '../../build/parts/manifest/vocabulary'
import type { StudioNode } from '../../state/graphStore'
import { findDeployBlockingErrors } from '../validateGraph'

/*
 * Some "cannot build this" rules hold no node out of the sketch: a fixed layout
 * that does not fit its panel, or a strap address. The gate used to re-check the
 * unchanged graph for ever and overflow the stack.
 */

const node = (id: string, nodeType: string, properties: Record<string, unknown>): StudioNode => ({
  id, position: { x: 0, y: 0 },
  data: { nodeType, label: id, category: 'output', inputs: [], outputs: [], properties },
}) as unknown as StudioNode

afterEach(() => resetRegisteredPartsForTests())

const part = (partId: string, partType: string, block: Record<string, unknown>): PartManifest => ({
  manifestVersion: PART_MANIFEST_VERSION, revision: 1, partId, label: partId,
  partTypes: [partType], categories: [], verification: 'reviewed',
  sources: [{ facts: ['dimensionsMm'], ref: 'https://example.test/datasheet' }],
  dimensionsMm: { width: 35, height: 57 }, pinLabelsLeftToRight: ['VCC', 'GND', 'SCL', 'SDA'], supplyRail: 'v3v3',
  ...block,
}) as unknown as PartManifest

describe('the deploy gate with an error that removes no node', () => {
  it('reports a 1.8 inch ST7735 too small for Diagnostics', () => {
    registerParts([part('test-st7735', 'TransportDisplay', {
      display: { controller: 'ST7735S', resolutionPx: [128, 160], interface: '4-wire SPI', touchController: null },
      tftPanel: { colorOrder: 'RGB', mirroredColumns: false, invert: false, columnOffset: 2, rowOffset: 1 },
    })], 'downloaded')
    const errors = findDeployBlockingErrors([
      node('tft', 'TransportDisplay', { partId: 'test-st7735', tftLayout: 'Diagnostics', tftRotation: 0 }),
    ], [])
    expect(errors.filter((message) => message.includes('Diagnostics'))).toHaveLength(1)
  })

  it('reports an HT16K33 address its pads cannot select', () => {
    registerParts([part('test-ht16k33', 'SegmentDisplay', {
      display: { controller: 'HT16K33', resolutionPx: [4, 1], interface: 'I2C', touchController: null },
    })], 'downloaded')
    const errors = findDeployBlockingErrors([
      node('digits', 'SegmentDisplay', { partId: 'test-ht16k33', i2cAddress: '0x20', sdaPin: 21, sclPin: 22 }),
    ], [])
    expect(errors.filter((message) => message.includes('HT16K33'))).toHaveLength(1)
  })
})
