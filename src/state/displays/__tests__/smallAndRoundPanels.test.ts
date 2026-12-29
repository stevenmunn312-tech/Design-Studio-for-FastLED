// Colour panels beside the ST7789 and ILI9341: the ST7735's small glass and
// the GC9A01's round one, and the refusal of a layout a small glass cannot hold.
import { afterEach, describe, expect, it } from 'vitest'
import { registerParts, resetRegisteredPartsForTests } from '../../../build/parts/partCatalogue'
import { validatePartManifest, type PartManifest } from '../../../build/parts/manifest/partManifest'
import { requiredManifestVersion } from '../../../build/parts/manifest/manifestVersion'
import { PART_MANIFEST_VERSION } from '../../../build/parts/manifest/vocabulary'
import { generateCpp } from '../../../codegen/cppGenerator'
import { tftInitSequence, tftInitStreamCpp } from '../../../codegen/displays/tftInitSequence'
import type { StudioEdge, StudioNode } from '../../graphStore'
import { libraryDefaults, NODE_LIBRARY, tftControllerForProps } from '../../nodeLibrary'
import { tftLayoutFitValidationIssues } from '../../../utils/validateGraph'
import { fitTftText, TFT_SCROLL_HOLD_STEPS, TFT_SCROLL_STEP_MS, tftChipFor, tftRotatedSize, tftWindowOrigin } from '../tftSurface'
import {
  TRANSPORT_DISPLAY_LAYOUTS, diagnosticsGeometry, fixedTransportGeometry, ledStatusGeometry, nowPlayingGeometry, renderTransportDisplay,
  showStatusGeometry, transportClockGeometry, transportLayoutFits, transportNameAges, transportPowerGeometry, transportWaitingGeometry,
  type TransportNameClock,
} from '../transportDisplay'
import { transportTouchRegions } from '../transportTouch'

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
const round = () => panelPart(ROUND, 'GC9A01', [240, 240], { colorOrder: 'BGR', mirroredColumns: true, invert: true, round: true })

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

  it('show whole Fixed Transport button words on small glass, on the glass and apart', () => {
    for (const [width, height] of [[128, 160], [160, 128], [128, 128], [80, 160], [160, 80]]) {
      const g = fixedTransportGeometry(width, height)
      const buttons = [g.previous, g.playPause, g.next]
      const words = ['PREV', 'PAUSE', 'NEXT']
      expect(buttons.map((b, i) => fitTftText(words[i], b.label.w, b.label.scale)), `${width}x${height}`).toEqual(words)
      expect(transportLayoutFits('Fixed Transport', width, height), `${width}x${height}`).toBe(true)
      for (const b of buttons) {
        expect(b.rect.h).toBeGreaterThanOrEqual(b.label.h + 2)
        expect(b.rect.y + b.rect.h).toBeLessThanOrEqual(g.volume.y)
        expect(b.rect.y).toBeGreaterThanOrEqual(g.pattern.y + g.pattern.h)
      }
      const [first, second] = buttons
      expect(second.rect.x >= first.rect.x + first.rect.w || second.rect.y >= first.rect.y + first.rect.h).toBe(true)
    }
    // The 240-pixel composition keeps its three scale-2 buttons.
    expect(fixedTransportGeometry(240, 320).previous.label).toMatchObject({ x: 10, w: 66, scale: 2 })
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

describe('round glass', () => {
  const D = 240
  /** Every box of a geometry, however it is nested. */
  const boxes = (value: unknown): Array<{ x: number; y: number; w: number; h: number }> => {
    if (!value || typeof value !== 'object') return []
    const box = value as { x?: unknown; y?: unknown; w?: unknown; h?: unknown }
    const own = typeof box.x === 'number' && typeof box.y === 'number' && typeof box.w === 'number' && typeof box.h === 'number'
      ? [box as { x: number; y: number; w: number; h: number }] : []
    return [...own, ...Object.values(value).flatMap(boxes)]
  }
  const inCircle = (box: { x: number; y: number; w: number; h: number }) =>
    [box.x, box.x + box.w].every((x) => [box.y, box.y + box.h].every((y) => Math.hypot(x - (D / 2), y - (D / 2)) <= D / 2))
  const roundOf = {
    Waiting: transportWaitingGeometry, Clock: transportClockGeometry, 'Now Playing': nowPlayingGeometry,
    'Fixed Transport': fixedTransportGeometry, 'Show Status': showStatusGeometry, 'LED Status': ledStatusGeometry,
    'Power Monitor': transportPowerGeometry, Diagnostics: diagnosticsGeometry,
  } as const

  it('is a fact the part states, for a square glass only, and needs format 2', () => {
    expect(validatePartManifest(round(), 'downloaded').status).toBe('ok')
    expect(requiredManifestVersion(round() as unknown as Record<string, unknown>).version).toBe(2)
    expect(validatePartManifest(panelPart('oval', 'ST7789V', [240, 320], { colorOrder: 'RGB', mirroredColumns: false, invert: false, round: true }), 'downloaded').status).toBe('invalid')
    registerParts([round(), small()], 'downloaded')
    expect(tftControllerForProps({ partId: ROUND })?.round).toBe(true)
    expect(tftControllerForProps({ partId: SMALL })?.round).toBeUndefined()
  })

  it('keeps every box of every layout inside the circle', () => {
    for (const layout of TRANSPORT_DISPLAY_LAYOUTS) {
      const all = boxes(roundOf[layout](D, D, true))
      expect(all.length, layout).toBeGreaterThan(0)
      for (const box of all) expect(inCircle(box), `${layout} ${JSON.stringify(box)}`).toBe(true)
      expect(transportLayoutFits(layout, D, D, true), layout).toBe(true)
    }
  })

  it('is where a rectangle\'s layouts do not fit: their corners are behind the bezel', () => {
    // The same glass size laid out as a square leaves boxes outside the circle.
    for (const layout of ['Now Playing', 'Fixed Transport', 'Show Status', 'LED Status', 'Power Monitor'] as const) {
      expect(boxes(roundOf[layout](D, D)).every(inCircle), layout).toBe(false)
    }
  })

  it('leaves the square compositions exactly as they were', () => {
    for (const layout of TRANSPORT_DISPLAY_LAYOUTS) {
      expect(roundOf[layout](D, D, false), layout).toEqual(roundOf[layout](D, D))
    }
    expect(nowPlayingGeometry(D, D).picture).toMatchObject({ x: 72, w: 96, h: 96 })
  })

  it('keeps the type sizes and the order of a 240-pixel panel, with a smaller picture', () => {
    const now = nowPlayingGeometry(D, D, true)
    const square = nowPlayingGeometry(D, D)
    expect([now.title.scale, now.artist.scale, now.elapsed.scale, now.state.scale]).toEqual([square.title.scale, square.artist.scale, square.elapsed.scale, square.state.scale])
    const order = [now.picture.y, now.title.y, now.artist.y, now.pattern.y, now.progress.y, now.elapsed.y, now.state.y]
    expect([...order].sort((a, b) => a - b)).toEqual(order)
    // A square picture, a whole multiple of 8, smaller than the full 96.
    expect(now.picture.w).toBe(now.picture.h)
    expect(now.picture.w % 8).toBe(0)
    expect(now.picture.w).toBeGreaterThanOrEqual(64)
    expect(now.picture.w).toBeLessThan(96)
    // Rows are centred, and narrower away from the middle of the glass.
    expect(now.title.align).toBe('center')
    expect(now.title.x + (now.title.w / 2)).toBe(D / 2)
    expect(now.state.x).toBeGreaterThan(now.title.x)
    // The transport row still holds PAUSE, VOL and a bar worth drawing.
    expect(now.volume.w).toBeGreaterThanOrEqual(40)
    // Show Status keeps its full picture.
    expect(showStatusGeometry(D, D, true).picture).toMatchObject({ w: 96, h: 96 })
  })

  it('puts each touch region on the control the round composition draws', () => {
    registerParts([round()], 'downloaded')
    const controller = tftControllerForProps({ partId: ROUND })!
    const fixed = fixedTransportGeometry(D, D, true)
    expect(transportTouchRegions(controller, '0', 'Fixed Transport')).toEqual([
      { action: 'previous', rect: fixed.previous.rect },
      { action: 'playPause', rect: fixed.playPause.rect },
      { action: 'next', rect: fixed.next.rect },
      { action: 'volume', rect: fixed.volume, valueAxis: 'x' },
    ])
    const now = nowPlayingGeometry(D, D, true)
    expect(transportTouchRegions(controller, '0', 'Now Playing')).toEqual([
      { action: 'playPause', rect: now.state },
      { action: 'volume', rect: now.volume, valueAxis: 'x' },
    ])
    // Every region is on the glass, and differs from where the square composition would put it.
    for (const layout of ['Fixed Transport', 'Now Playing'] as const) {
      const regions = transportTouchRegions(controller, '0', layout)
      for (const region of regions) expect(inCircle(region.rect), `${layout} ${region.action}`).toBe(true)
      expect(regions.map((region) => region.rect)).not.toEqual(transportTouchRegions({ ...controller, round: undefined }, '0', layout).map((region) => region.rect))
    }
  })

  it('reaches the preview and the sketch through the part', () => {
    registerParts([round()], 'downloaded')
    const controller = tftControllerForProps({ partId: ROUND })!
    const surface = renderTransportDisplay(controller, '0', {
      layout: 'LED Status', data: { name: 'LED String', formLabel: 'LED String', ledCount: 144, enabled: true, brightness: 0.72 },
    })
    expect(surface.round).toBe(true)
    // Nothing is drawn behind the bezel.
    for (let y = 0; y < D; y++) {
      for (let x = 0; x < D; x++) {
        if (Math.hypot(x + 0.5 - (D / 2), y + 0.5 - (D / 2)) > D / 2) expect(surface.data[(y * D) + x], `${x},${y}`).toBe(0)
      }
    }
    // The same panel stated as a square draws the same clock in other places.
    const flat = panelPart('test-gc9a01-flat', 'GC9A01', [240, 240], { colorOrder: 'BGR', mirroredColumns: true, invert: true })
    registerParts([flat], 'downloaded')
    const sketch = (partId: string) => generateCpp([
      node('clock', 'RTCInput', {}), node('panel', 'TransportDisplay', { partId, tftRotation: '0' }),
      node('fill', 'SolidColor', {}), node('out', 'MatrixOutput', { width: 8, height: 8, dataPin: 5 }),
    ], [edge('clock', 'display', 'panel', 'display'), edge('fill', 'frame', 'out', 'frame')])
    expect(transportClockGeometry(D, D, true).time.x).toBeGreaterThan(transportClockGeometry(D, D).time.x)
    expect(sketch(ROUND)).not.toBe(sketch('test-gc9a01-flat'))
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
