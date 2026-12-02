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
import { TFT_SCROLL_HOLD_STEPS, TFT_SCROLL_STEP_MS, tftChipFor, tftRotatedSize, tftWindowOrigin } from '../tftSurface'
import {
  TRANSPORT_DISPLAY_LAYOUTS, nowPlayingGeometry, renderTransportDisplay, showStatusGeometry, transportLayoutFits, transportNameAges,
  type TransportNameClock,
} from '../transportDisplay'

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
const STRIP = 'test-st7735-80x160'
const strip = () => panelPart(STRIP, 'ST7735S', [80, 160], { colorOrder: 'BGR', mirroredColumns: false, invert: true, columnOffset: 26, rowOffset: 1 })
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
  it('all fit 240x240, and the picture layouts have a composition for small glass', () => {
    for (const layout of TRANSPORT_DISPLAY_LAYOUTS) expect(transportLayoutFits(layout, 240, 240), layout).toBe(true)
    for (const [width, height] of [[128, 160], [160, 128], [128, 128], [80, 160]]) {
      for (const layout of ['Clock', 'Power Monitor', 'LED Status', 'Now Playing', 'Show Status'] as const) {
        expect(transportLayoutFits(layout, width, height), `${layout} ${width}x${height}`).toBe(true)
      }
    }
    // The 80x160 glass on its side has rows for the words and none for a picture.
    expect(transportLayoutFits('Now Playing', 160, 80)).toBe(false)
  })

  it('keep the 240-pixel compositions exactly as they were', () => {
    // Same blocks, same order, at the large metrics: 96-pixel picture, 8-pixel margin, scale 2 rows.
    expect(nowPlayingGeometry(240, 320).picture).toMatchObject({ w: 96, h: 96 })
    expect(nowPlayingGeometry(240, 240).title).toMatchObject({ x: 8, w: 224, scale: 2 })
    expect(showStatusGeometry(240, 240).pattern).toMatchObject({ x: 8, y: 8, scale: 2 })
    expect(showStatusGeometry(320, 240).picture).toMatchObject({ w: 96, h: 96 })
  })

  it('shrink the rows and the picture on small glass, in the same order', () => {
    const now = nowPlayingGeometry(128, 160)
    expect(now.picture).toMatchObject({ w: 72, h: 72 })
    // The one line that names what is playing keeps scale 2; the rest are 1.
    expect([now.title.scale, now.artist.scale, now.elapsed.scale, now.state.scale]).toEqual([2, 1, 1, 1])
    const order = [now.picture.y, now.title.y, now.artist.y, now.pattern.y, now.progress.y, now.elapsed.y, now.state.y]
    expect([...order].sort((a, b) => a - b)).toEqual(order)
    expect(now.state.y + now.state.h).toBe(160 - 4)
    // Less height, a smaller picture; the rows keep their size.
    expect(nowPlayingGeometry(128, 128).picture.w).toBe(40)
    // A strip too narrow for ten characters at scale 2 names the track at scale 1.
    expect(nowPlayingGeometry(80, 160).title.scale).toBe(1)
    expect(showStatusGeometry(80, 160).pattern.scale).toBe(1)
    expect(showStatusGeometry(128, 160).picture).toMatchObject({ w: 96, h: 96 })
  })

  it('are refused by validation where they do not fit, and passed where they do', () => {
    registerParts([small(), strip(), round()], 'downloaded')
    const ids = (partId: string, source: string, tftRotation = '0') => tftLayoutFitValidationIssues(
      [node('src', source, {}), node('panel', 'TransportDisplay', { partId, tftRotation })], [edge('src', 'display', 'panel', 'display')],
    ).map((issue) => issue.id)
    expect(ids(SMALL, 'RTCInput')).toEqual([])
    expect(ids(SMALL, 'PatternSlideshow')).toEqual([])
    expect(ids(SMALL, 'PatternMaster')).toEqual([])
    expect(ids(ROUND, 'PatternSlideshow')).toEqual([])
    expect(ids(STRIP, 'PatternMaster')).toEqual([])
    expect(ids(STRIP, 'PatternMaster', '90')).toEqual(['panel-tft-layout-fit'])
  })
})

describe('a long name on small glass', () => {
  it('travels through its row in the preview, from its start each time it changes', () => {
    registerParts([small()], 'downloaded')
    const controller = tftControllerForProps({ partId: SMALL })!
    const clock: TransportNameClock = new Map()
    const frame = (patternName: string, nowMs: number) => renderTransportDisplay(controller, '0', {
      layout: 'Show Status',
      data: { patternName, patternIndex: 0, patternCount: 3, nameAges: transportNameAges(clock, { patternName }, nowMs) },
    }).data
    const long = 'Midnight Aurora Cascade'
    const moving = (TFT_SCROLL_HOLD_STEPS + 4) * TFT_SCROLL_STEP_MS
    const start = frame(long, 1000)
    // Resting, then moved on; a still frame with no ages is the resting one.
    expect(frame(long, 1000 + (TFT_SCROLL_STEP_MS * 2))).toEqual(start)
    const later = frame(long, 1000 + moving)
    expect(later).not.toEqual(start)
    expect(renderTransportDisplay(controller, '0', {
      layout: 'Show Status', data: { patternName: long, patternIndex: 0, patternCount: 3 },
    }).data).toEqual(start)
    // A new name starts from its own beginning; the first one, back again, does too.
    frame('Another Very Long Pattern Name', 1000 + moving)
    expect(frame(long, 1000 + moving + 10)).toEqual(start)
    // A name that fits stands still however long it has been up.
    expect(frame('Aurora', 5000)).toEqual(frame('Aurora', 5000 + moving))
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
