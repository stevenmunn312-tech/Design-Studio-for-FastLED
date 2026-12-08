import { describe, expect, it } from 'vitest'
import {
  fixedTransportGeometry, nowPlayingGeometry,
  TRANSPORT_DISPLAY_LAYOUTS, type TransportDisplayLayout,
} from '../transportDisplay'
import { asTftRotation, tftMadctl, tftRotatedSize, type TftRotation } from '../tftSurface'
import { TFT_CONTROLLERS } from './tftFixtures'
import { tftControllerForProps } from '../../nodeLibrary'
import { CYD_TOUCH_DISPLAY } from '../../../build/boards/integratedBoardHardware'
import { generateTouchCalibrationSketch, touchCalibrationTargetFor } from '../../../codegen/sketches/touchCalibrationSketch'
import {
  DEFAULT_XPT2046_CALIBRATION,
  TOUCH_CALIBRATION_CORNERS,
  TOUCH_CALIBRATION_SAMPLES_PER_CORNER,
  TOUCH_CALIBRATION_TARGET_PX,
  beginTouchCalibrationCorner,
  captureTouchCalibrationSample,
  createTouchCalibrationCapture,
  mapTransportTouch,
  retryTouchCalibrationCorner,
  touchCalibrationFromSamples,
  touchRegionAt,
  type TouchCalibrationCorner,
  type TouchCalibrationGlass,
  transportTouchActions,
  transportTouchRegions,
} from '../transportTouch'

const panel = TFT_CONTROLLERS.ST7789V

describe('XPT2046 coordinate mapping', () => {
  it.each<[TftRotation, { x: number; y: number }]>([
    ['0', { x: 0, y: 0 }],
    ['90', { x: 0, y: 239 }],
    ['180', { x: 239, y: 319 }],
    ['270', { x: 319, y: 0 }],
  ])('rotates the native top-left at %s', (rotation, expected) => {
    expect(mapTransportTouch(200, 200, panel, rotation)).toEqual(expected)
  })

  /*
   * A press lands on the pixel MADCTL drew there. The picture's mapping is
   * read off the byte tftMadctl sends: MV exchanges the axes, then MX and MY
   * reverse native X and Y. 2026-12-08: 90 and 270 were exchanged, and a CYD
   * calibrated in portrait read every landscape press at the opposite corner.
   */
  it.each<TftRotation>(['0', '90', '180', '270'])('lands a press on the pixel drawn there at %s', (rotation) => {
    const madctl = tftMadctl(panel, rotation)
    const drawnAt = (x: number, y: number) => {
      let nx = madctl & 0x20 ? y : x
      let ny = madctl & 0x20 ? x : y
      if (((madctl & 0x40) !== 0) !== panel.mirroredColumns) nx = panel.width - 1 - nx
      if (madctl & 0x80) ny = panel.height - 1 - ny
      return { nx, ny }
    }
    // Raw counts equal to native pixels: a span of 0..W-1 and 0..H-1.
    const unit = { xMin: 0, xMax: panel.width - 1, yMin: 0, yMax: panel.height - 1, flipX: false, flipY: false }
    const mounted = tftRotatedSize(panel, rotation)
    for (const [x, y] of [[0, 0], [mounted.width - 1, 0], [10, mounted.height - 1], [37, 91]]) {
      const { nx, ny } = drawnAt(x, y)
      expect(mapTransportTouch(nx, ny, panel, rotation, unit)).toEqual({ x, y })
    }
  })

  it('clamps samples outside calibration instead of producing off-screen points', () => {
    expect(mapTransportTouch(-10, 5000, panel, '0')).toEqual({ x: 0, y: 319 })
  })

  it('maps the calibrated far corner inside every mounted size', () => {
    for (const rotation of ['0', '90', '180', '270'] as const) {
      const point = mapTransportTouch(
        DEFAULT_XPT2046_CALIBRATION.xMax,
        DEFAULT_XPT2046_CALIBRATION.yMax,
        panel,
        rotation,
      )
      expect(point).not.toBeNull()
      const size = tftRotatedSize(panel, rotation)
      expect(point!.x).toBeGreaterThanOrEqual(0)
      expect(point!.y).toBeGreaterThanOrEqual(0)
      expect(point!.x).toBeLessThan(size.width)
      expect(point!.y).toBeLessThan(size.height)
    }
  })

  it('rejects an inverted calibration range like the firmware sampler', () => {
    expect(mapTransportTouch(1000, 1000, panel, '0', {
      xMin: 3900, xMax: 200, yMin: 200, yMax: 3900,
    })).toBeNull()
  })
})

describe('fixed-layout touch regions', () => {
  it('derives Now Playing hit areas from its visible state and volume fields', () => {
    const g = nowPlayingGeometry(320, 240)
    expect(transportTouchRegions(panel, '90', 'Now Playing')).toEqual([
      { action: 'playPause', rect: g.state },
      { action: 'volume', rect: g.volume, valueAxis: 'x' },
    ])
  })

  // Show Status is read-only. Its LED toggle and brightness bar were drawn
  // from readings a Slideshow does not have, and both went with them to the
  // custom-display layer, which can wire an LED output's Controls directly.
  it('offers no hit areas on a read-only Show Status panel', () => {
    expect(transportTouchRegions(panel, '0', 'Show Status')).toEqual([])
  })

  it('offers no hit areas on a waiting panel', () => {
    expect(transportTouchRegions(panel, '0', 'Waiting')).toEqual([])
  })

  it('maps every Fixed Transport button and its volume bar', () => {
    const g = fixedTransportGeometry(240, 320)
    expect(transportTouchRegions(panel, '0', 'Fixed Transport')).toEqual([
      { action: 'previous', rect: g.previous.rect },
      { action: 'playPause', rect: g.playPause.rect },
      { action: 'next', rect: g.next.rect },
      { action: 'volume', rect: g.volume, valueAxis: 'x' },
    ])
  })

  it('derives its published actions from the visible controls', () => {
    expect(transportTouchActions(panel, '0', 'Fixed Transport'))
      .toEqual(['previous', 'playPause', 'next', 'volume'])
    expect(transportTouchActions(panel, '0', 'Show Status')).toEqual([])
  })

  it('returns an absolute slider value and rejects empty panel space', () => {
    const regions = transportTouchRegions(panel, '0', 'Now Playing')
    const volume = regions[1].rect
    expect(touchRegionAt({ x: volume.x + volume.w - 1, y: volume.y }, regions))
      .toEqual({ action: 'volume', value: 1 })
    expect(touchRegionAt({ x: 0, y: 0 }, regions)).toBeNull()
  })
})

describe('guided touch calibration', () => {
  // A CYD's ILI9341, upright: the glass the bench numbers below came from.
  const glass: TouchCalibrationGlass = { width: 240, height: 320, rotation: '0' }
  const points = {
    topLeft: { x: 220, y: 210 },
    topRight: { x: 3880, y: 205 },
    bottomRight: { x: 3890, y: 3870 },
    bottomLeft: { x: 215, y: 3885 },
  } as const

  function fillCurrent(capture: ReturnType<typeof createTouchCalibrationCapture>) {
    const corner = TOUCH_CALIBRATION_CORNERS[capture.cornerIndex].id
    let next = capture
    for (let i = 0; i < TOUCH_CALIBRATION_SAMPLES_PER_CORNER; i += 1) {
      const point = points[corner]
      next = captureTouchCalibrationSample(next, {
        x: point.x + (i === 0 ? 40 : 0),
        y: point.y + (i === 0 ? -40 : 0),
      })
    }
    return next
  }

  /*
   * The repository's own CYD, from the bench record: raw X runs right-to-left
   * with USB at the bottom, raw Y top-to-bottom. A bounds-only calibration
   * cannot say this — min and max are the same two numbers either way — so
   * every press mapped to the mirror of where it happened and the run looked
   * like a success.
   */
  const reversedX = {
    topLeft: { x: 3850, y: 100 },
    topRight: { x: 290, y: 105 },
    bottomRight: { x: 295, y: 3640 },
    bottomLeft: { x: 3840, y: 3630 },
  } as const

  function fourCorners(at: Record<TouchCalibrationCorner, { x: number; y: number }>) {
    return Object.fromEntries(TOUCH_CALIBRATION_CORNERS.map(({ id }) => [
      id,
      Array.from({ length: TOUCH_CALIBRATION_SAMPLES_PER_CORNER }, () => at[id]),
    ])) as Record<TouchCalibrationCorner, { x: number; y: number }[]>
  }

  it('reads the axis direction out of the corners it asked for', () => {
    const result = touchCalibrationFromSamples(fourCorners(reversedX), glass)
    // The bounds stay ordered: direction is the fact they cannot carry.
    expect(result).toMatchObject({ xMin: 66, xMax: 4071, flipX: true, flipY: false })
  })

  it('calls an ordinary panel neither way round', () => {
    expect(touchCalibrationFromSamples(fourCorners(points), glass))
      .toMatchObject({ flipX: false, flipY: false })
  })

  // The reason the flag exists: without it the left edge answers as the right.
  it('maps a reversed axis to the side the finger was on', () => {
    const calibration = touchCalibrationFromSamples(fourCorners(reversedX), glass)!
    const controller = TFT_CONTROLLERS.ST7789V
    const left = mapTransportTouch(reversedX.topLeft.x, reversedX.topLeft.y, controller, '0', calibration)
    const right = mapTransportTouch(reversedX.topRight.x, reversedX.topRight.y, controller, '0', calibration)
    // Under the targets' centres, half a box in from each edge.
    expect(Math.abs(left!.x - 13.5)).toBeLessThanOrEqual(1)
    expect(Math.abs(right!.x - (controller.width - 1 - 13.5))).toBeLessThanOrEqual(1)

    // And the same bounds without the flag land on the opposite sides, which
    // is exactly what the bench saw.
    const blind = { ...calibration, flipX: false }
    expect(mapTransportTouch(reversedX.topLeft.x, reversedX.topLeft.y, controller, '0', blind)!.x)
      .toBeGreaterThan(controller.width / 2)
  })

  it('ignores readings until the current corner is armed', () => {
    const capture = captureTouchCalibrationSample(createTouchCalibrationCapture(), { x: 200, y: 200 })
    expect(capture.samples.topLeft).toEqual([])
    expect(capture.phase).toBe('ready')
  })

  it('captures every corner and derives jitter-resistant raw bounds', () => {
    let capture = createTouchCalibrationCapture(glass)
    for (let corner = 0; corner < TOUCH_CALIBRATION_CORNERS.length; corner += 1) {
      capture = beginTouchCalibrationCorner(capture)
      capture = fillCurrent(capture)
    }
    expect(capture.phase).toBe('complete')
    // The corner medians, carried out from the targets to the glass's edges
    // and held to the digitiser's twelve bits.
    expect(capture.result).toEqual({
      xMin: 0, xMax: 4095, yMin: 38, yMax: 4047, flipX: false, flipY: false,
    })
  })

  it('rejects out-of-range readings and lets a captured corner be retried', () => {
    let capture = beginTouchCalibrationCorner(createTouchCalibrationCapture())
    capture = captureTouchCalibrationSample(capture, { x: -1, y: 200 })
    expect(capture.samples.topLeft).toHaveLength(0)
    capture = fillCurrent(capture)
    expect(capture.phase).toBe('captured')
    capture = retryTouchCalibrationCorner(capture)
    expect(capture.phase).toBe('collecting')
    expect(capture.samples.topLeft).toEqual([])
  })

  it('refuses bounds that do not span both axes', () => {
    const samples = Object.fromEntries(TOUCH_CALIBRATION_CORNERS.map(({ id }) => [
      id,
      Array.from({ length: TOUCH_CALIBRATION_SAMPLES_PER_CORNER }, () => ({ x: 1000, y: 1000 })),
    ])) as Parameters<typeof touchCalibrationFromSamples>[0]
    expect(touchCalibrationFromSamples(samples, glass)).toBeNull()
  })

  it('cannot finish a run whose panel is unknown', () => {
    let capture = createTouchCalibrationCapture()
    for (let corner = 0; corner < TOUCH_CALIBRATION_CORNERS.length; corner += 1) {
      capture = fillCurrent(beginTouchCalibrationCorner(capture))
    }
    expect(capture.result).toBeNull()
    expect(capture.error).toMatch(/not linked to a display panel/)
  })
})

/*
 * The targets are squares in the mounted corners, so a finger lands half a box
 * in from each edge. Calibrating with those readings as the edges stretched
 * every press outward (about 1.13x across 240 pixels), and on a rotated panel
 * the corners name different native edges.
 */
describe('calibration from the corner targets, on every mounting', () => {
  const native = { width: 240, height: 320 }
  // A digitiser reading 3900 at native x = 0 and 250 at the last column (a
  // reversed X, as on the CYD), and 180 to 3800 down native Y.
  const truth = { x0: 3900, x1: 250, y0: 180, y1: 3800 }
  const rawAt = (nx: number, ny: number) => ({
    x: Math.round(truth.x0 + (truth.x1 - truth.x0) * nx / (native.width - 1)),
    y: Math.round(truth.y0 + (truth.y1 - truth.y0) * ny / (native.height - 1)),
  })
  const inset = (TOUCH_CALIBRATION_TARGET_PX - 1) / 2

  it.each<TftRotation>(['0', '90', '180', '270'])('rotation %s', (rotation) => {
    const controller = { ...TFT_CONTROLLERS.ILI9341, width: native.width, height: native.height }
    const mounted = tftRotatedSize(controller, rotation)
    const centres: Record<TouchCalibrationCorner, { x: number; y: number }> = {
      topLeft: { x: inset, y: inset },
      topRight: { x: mounted.width - 1 - inset, y: inset },
      bottomRight: { x: mounted.width - 1 - inset, y: mounted.height - 1 - inset },
      bottomLeft: { x: inset, y: mounted.height - 1 - inset },
    }
    // Mounted to native: the inverse of what mapTransportTouch applies.
    const toNative = ({ x, y }: { x: number; y: number }) => {
      switch (rotation) {
        case '90': return { x: native.width - 1 - y, y: x }
        case '180': return { x: native.width - 1 - x, y: native.height - 1 - y }
        case '270': return { x: y, y: native.height - 1 - x }
        default: return { x, y }
      }
    }
    const samples = Object.fromEntries(TOUCH_CALIBRATION_CORNERS.map(({ id }) => {
      const at = toNative(centres[id])
      return [id, Array.from({ length: TOUCH_CALIBRATION_SAMPLES_PER_CORNER }, () => rawAt(at.x, at.y))]
    })) as Record<TouchCalibrationCorner, { x: number; y: number }[]>

    const calibration = touchCalibrationFromSamples(samples, { ...native, rotation })!
    expect(calibration).toMatchObject({ flipX: true, flipY: false })
    expect(Math.abs(calibration.xMin - truth.x1)).toBeLessThanOrEqual(2)
    expect(Math.abs(calibration.xMax - truth.x0)).toBeLessThanOrEqual(2)
    expect(Math.abs(calibration.yMin - truth.y0)).toBeLessThanOrEqual(2)
    expect(Math.abs(calibration.yMax - truth.y1)).toBeLessThanOrEqual(2)

    // Each target's reading lands under that target, not out at the edge.
    for (const { id } of TOUCH_CALIBRATION_CORNERS) {
      const raw = samples[id][0]
      const point = mapTransportTouch(raw.x, raw.y, controller, rotation, calibration)!
      expect(Math.abs(point.x - centres[id].x), `${id} x`).toBeLessThanOrEqual(1)
      expect(Math.abs(point.y - centres[id].y), `${id} y`).toBeLessThanOrEqual(1)
    }
  })
})

/*
 * A layout publishes only the controls it draws.
 *
 * This used to be decided by falling through to Now Playing's regions for any
 * layout not named above them, which is the wrong way round: a screen that
 * draws no controls reported playPause and volume from rectangles with nothing
 * in them. A Clock panel answered a press on its date row as a transport
 * command, and LED Status inherited the same phantom controls the day it was
 * added — while its own comment said it was read-only.
 *
 * Derived over the whole layout list rather than checking the two that were
 * wrong, so a layout added later is read-only until someone writes its regions
 * — safe by default for a report screen, and an obvious omission for an
 * interactive one.
 */
describe('only interactive layouts publish touch actions', () => {
  const INTERACTIVE = new Set<TransportDisplayLayout>(['Now Playing', 'Fixed Transport'])

  it.each(TRANSPORT_DISPLAY_LAYOUTS)('%s', (layout) => {
    const regions = transportTouchRegions(TFT_CONTROLLERS.ST7789V, '0', layout)
    if (INTERACTIVE.has(layout)) {
      expect(regions.length, layout).toBeGreaterThan(0)
      return
    }
    expect(regions, layout).toEqual([])
  })

  // The two that do draw controls, named so a silent regression in either is a
  // failure rather than a quietly shorter list.
  it('draws the transport it advertises', () => {
    const fixed = transportTouchRegions(TFT_CONTROLLERS.ST7789V, '0', 'Fixed Transport')
    expect(fixed.map((region) => region.action)).toEqual(['previous', 'playPause', 'next', 'volume'])
    const playing = transportTouchRegions(TFT_CONTROLLERS.ST7789V, '0', 'Now Playing')
    expect(playing.map((region) => region.action)).toEqual(['playPause', 'volume'])
  })
})

// The fit places each reading at the centre of a box this size; the sketch
// draws the boxes. If the two drift, every calibration is off by the difference.
it('fits to the targets the measuring sketch draws', () => {
  const properties = CYD_TOUCH_DISPLAY.panelProperties
  const sketch = generateTouchCalibrationSketch(touchCalibrationTargetFor(
    properties, tftControllerForProps(properties)!, asTftRotation(properties.tftRotation),
  ))
  const size = TOUCH_CALIBRATION_TARGET_PX
  expect(sketch).toContain(`_tftRect(_calPanel, 0, 0, ${size}, ${size}, TFT_C_ACCENT);`)
})
