// Colour panels beside the ST7789 and ILI9341: the ST7735's small glass and
// the GC9A01's round one, and the refusal of a layout a small glass cannot hold.
import { afterEach, describe, expect, it } from 'vitest'
import { registerParts, resetRegisteredPartsForTests } from '../../../build/parts/partCatalogue'
import { validatePartManifest, type PartManifest } from '../../../build/parts/manifest/partManifest'
import { PART_MANIFEST_VERSION } from '../../../build/parts/manifest/vocabulary'
import { generateCpp } from '../../../codegen/cppGenerator'
import { tftInitSequence, tftInitStreamCpp } from '../../../codegen/displays/tftInitSequence'
import type { StudioEdge, StudioNode } from '../../graphStore'
import { libraryDefaults, NODE_LIBRARY, tftControllerForProps } from '../../nodeLibrary'
import { tftLayoutFitValidationIssues } from '../../../utils/validateGraph'
import { tftChipFor, tftRotatedSize, tftWindowOrigin } from '../tftSurface'
import { TRANSPORT_DISPLAY_LAYOUTS, transportLayoutFits } from '../transportDisplay'

afterEach(() => resetRegisteredPartsForTests())

function panelPart(partId: string, controller: string, resolutionPx: [number, number], tftPanel: Record<string, unknown>): PartManifest {
  return {
    manifestVersion: PART_MANIFEST_VERSION, revision: 1, partId, label: `Test ${controller} panel`,
    partTypes: ['TransportDisplay'], categories: [], verification: 'reviewed',
    sources: [{ facts: ['dimensionsMm'], ref: 'https://example.test/datasheet' }],
    dimensionsMm: { width: 35, height: 57 }, pinLabelsLeftToRight: ['GND', 'VCC', 'SCL', 'SDA', 'RST', 'DC', 'CS', 'BL'], supplyRail: 'v3v3',
    display: { controller, resolutionPx, interface: '4-wire SPI', touchController: null },
    tftPanel,
  } as unknown as PartManifest
}
const SMALL = 'test-st7735-128x160'
const ROUND = 'test-gc9a01-round'
const small = () => panelPart(SMALL, 'ST7735S', [128, 160], { colorOrder: 'RGB', mirroredColumns: false, invert: false, columnOffset: 2, rowOffset: 1 })
const round = () => panelPart(ROUND, 'GC9A01', [240, 240], { colorOrder: 'BGR', mirroredColumns: true, invert: true })

function node(id: string, nodeType: string, properties: Record<string, unknown> = {}): StudioNode {
  const definition = NODE_LIBRARY.find((entry) => entry.type === nodeType)!
  return {
    id, type: 'studioNode', position: { x: 0, y: 0 },
    data: {
      label: `${definition.label} ${id}`, nodeType, category: definition.category,
      properties: { ...libraryDefaults(nodeType), ...properties }, inputs: definition.inputs, outputs: definition.outputs,
    },
  } as unknown as StudioNode
}
const edge = (source: string, sourceHandle: string, target: string, targetHandle: string) =>
  ({ id: `${source}-${target}-${targetHandle}`, source, sourceHandle, target, targetHandle }) as StudioEdge

describe('the chips', () => {
  it('are found by any name of their family, with their own frame memory', () => {
    expect(tftChipFor('ST7735S')).toMatchObject({ id: 'ST7735', ramWidth: 132, ramHeight: 162 })
    expect(tftChipFor('ST7735R')?.id).toBe('ST7735')
    expect(tftChipFor('GC9A01A')).toMatchObject({ id: 'GC9A01', ramWidth: 240, ramHeight: 240 })
    // A longer name is never taken for a shorter one.
    expect(tftChipFor('ST7789V')?.id).toBe('ST7789V')
  })

  it('each get their own power-on sequence, and an unknown chip still gets the ST7789 one', () => {
    const st7735 = tftInitSequence('ST7735')
    expect(st7735.map((step) => step.cmd)).toEqual([0xB1, 0xB2, 0xB3, 0xB4, 0xC0, 0xC1, 0xC2, 0xC3, 0xC4, 0xC5, 0xE0, 0xE1])
    expect(st7735.at(-1)?.data).toHaveLength(16)
    const gc = tftInitSequence('GC9A01')
    // Opens the second register page before anything else, and sends four gamma tables.
    expect(gc.slice(0, 4).map((step) => [step.cmd, step.data?.length ?? 0])).toEqual([[0xEF, 0], [0xEB, 1], [0xFE, 0], [0xEF, 0]])
    expect(gc.filter((step) => step.cmd >= 0xF0 && step.cmd <= 0xF3)).toHaveLength(4)
    // Neither sends MADCTL, COLMOD, inversion, sleep-out or display-on: the driver does.
    for (const step of [...st7735, ...gc]) expect([0x36, 0x3A, 0x21, 0x20, 0x11, 0x29]).not.toContain(step.cmd)
    expect(tftInitSequence('ILI9488')).toBe(tftInitSequence('ST7789V'))
    // A command with no data is a zero count in the stream the driver walks.
    expect(tftInitStreamCpp('_x', 'GC9A01').lines[1]).toContain('0xEF, 0x00, 0xEB, 0x01, 0x14, 0xFE, 0x00,')
  })
})

describe('the parts', () => {
  it('pass, and a glass that does not fit the chip is refused', () => {
    expect(validatePartManifest(small(), 'downloaded').status).toBe('ok')
    expect(validatePartManifest(round(), 'downloaded').status).toBe('ok')
    // 128 columns at offset 6 run past the ST7735's 132.
    const wide = panelPart('wide', 'ST7735S', [128, 160], { colorOrder: 'RGB', mirroredColumns: false, invert: false, columnOffset: 6 })
    expect(validatePartManifest(wide, 'downloaded').status).toBe('invalid')
    expect(validatePartManifest(panelPart('big', 'GC9A01', [240, 320], { colorOrder: 'BGR', mirroredColumns: false, invert: true }), 'downloaded').status).toBe('invalid')
  })

  it('give the node its glass, offsets and rotated window', () => {
    registerParts([small(), round()], 'downloaded')
    const controller = tftControllerForProps({ partId: SMALL })!
    expect(controller).toMatchObject({ id: 'ST7735', width: 128, height: 160, columnOffset: 2, rowOffset: 1 })
    expect(tftRotatedSize(controller, '90')).toEqual({ width: 160, height: 128 })
    expect(tftWindowOrigin(controller, '0')).toEqual({ col: 2, row: 1 })
    expect(tftControllerForProps({ partId: ROUND })).toMatchObject({ id: 'GC9A01', width: 240, height: 240, invert: true })
  })
})

describe('layouts on a small glass', () => {
  it('all fit 240x240, and Now Playing and Show Status do not fit 128x160', () => {
    for (const layout of TRANSPORT_DISPLAY_LAYOUTS) expect(transportLayoutFits(layout, 240, 240), layout).toBe(true)
    expect(transportLayoutFits('Clock', 128, 160)).toBe(true)
    expect(transportLayoutFits('Power Monitor', 128, 160)).toBe(true)
    expect(transportLayoutFits('LED Status', 128, 160)).toBe(true)
    expect(transportLayoutFits('Now Playing', 128, 160)).toBe(false)
    expect(transportLayoutFits('Show Status', 128, 160)).toBe(false)
  })

  it('are refused by validation where they do not fit, and passed where they do', () => {
    registerParts([small(), round()], 'downloaded')
    const titles = (partId: string, source: string) => tftLayoutFitValidationIssues(
      [node('src', source, {}), node('panel', 'TransportDisplay', { partId })], [edge('src', 'display', 'panel', 'display')],
    ).map((issue) => issue.id)
    expect(titles(SMALL, 'RTCInput')).toEqual([])
    expect(titles(SMALL, 'PatternSlideshow')).toEqual(['panel-tft-layout-fit'])
    expect(titles(ROUND, 'PatternSlideshow')).toEqual([])
  })
})

describe('the sketch', () => {
  it('sends each panel its own sequence, window and inversion', () => {
    registerParts([small(), round()], 'downloaded')
    const sketch = (partId: string) => generateCpp([
      node('clock', 'RTCInput', {}), node('panel', 'TransportDisplay', { partId, tftRotation: '0' }),
      node('fill', 'SolidColor', {}), node('out', 'MatrixOutput', { width: 8, height: 8, dataPin: 5 }),
    ], [edge('clock', 'display', 'panel', 'display'), edge('fill', 'frame', 'out', 'frame')])
    const st = sketch(SMALL)
    expect(st).toContain('0xB1, 0x03, 0x01, 0x2C, 0x2D,')
    // 128x160 glass at column 2, row 1, not inverted.
    expect(st).toMatch(/_tftBegin\(_tft_panel, [^;]*, 128, 160, 2, 1, 0x[0-9a-f]{2}, false, /)
    const gc = sketch(ROUND)
    expect(gc).toContain('0xEF, 0x00, 0xEB, 0x01, 0x14, 0xFE, 0x00,')
    expect(gc).toMatch(/_tftBegin\(_tft_panel, [^;]*, 240, 240, 0, 0, 0x[0-9a-f]{2}, true, /)
    expect(gc).not.toContain('0xB1, 0x03, 0x01, 0x2C, 0x2D,')
  })
})
