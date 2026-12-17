import { describe, expect, it } from 'vitest'
import { BOARD_PROFILES, boardProfileById } from '../../../build/boards/boardProfiles'
import { controllerPowerPoint, controllerRender, renderTerminalPoint } from '../controllerGeometry'

const measured = BOARD_PROFILES.flatMap((profile) => {
  const render = controllerRender(profile)
  return render ? [[profile.id, profile, render] as const] : []
})

describe('measured controller renders', () => {
  it('covers the reviewed boards', () => {
    expect(measured.map(([id]) => id)).toEqual(expect.arrayContaining([
      'espressif-esp32-s3-devkitc-1',
      'esp32-c3-super-mini',
      'esp32-c6-devkitc-1',
      'esp8266-lolin-d1-mini',
      'raspberry-pi-pico-w',
      'teensy-4-1',
      'arduino-nano-esp32',
      'wt32-eth01',
      'quinled-dig-uno',
      'quinled-dig-quad',
      'arduino-uno-r3-dip',
      'arduino-nano-classic',
      'espressif-esp32-devkitc-v4-38pin',
      'raspberry-pi-pico',
      'teensy-4-0',
      'seeed-xiao-esp32c3',
      'esp8266-nodemcu-v2-amica',
      // Rebuilt 2026-11-30 with their real header layouts.
      'arduino-mega-2560-rev3',
      'adafruit-feather-esp32-s3',
      // Authored after v1.0.5 from the makers' pinouts.
      'raspberry-pi-pico-2',
      'raspberry-pi-pico-2-w',
      'arduino-uno-r3-smd',
      'lolin-c3-mini',
      'esp32-c3-devkitm-1',
      'seeed-xiao-esp32c6',
      'arduino-uno-r4-minima',
      'arduino-uno-r4-wifi',
      'adafruit-feather-esp32-s2',
      'adafruit-qt-py-esp32-s2',
      'espressif-esp32-s2-devkitc-1',
      'esp32-c6-devkitm-1',
      'esp32-h2-devkitm-1',
      'lolin-s2-mini',
      'esp8266-wemos-d1-r2',
      'arduino-nano-every',
      'arduino-nano-33-iot',
      'arduino-leonardo',
      // Models rebuilt 2026-11-30 to the real header layouts.
      'adafruit-feather-esp32-v2',
      'esp8266-adafruit-feather-huzzah',
      'esp32-c6-super-mini',
      'esp32-h2-super-mini',
    ]))
  })

  it('gives a board with no USB no USB point', () => {
    expect(controllerPowerPoint('usb', boardProfileById('wt32-eth01')!)).toBeUndefined()
    expect(controllerPowerPoint('usb', boardProfileById('arduino-nano-esp32')!)).toBeDefined()
  })

  /*
   * One rail position per header pad: one short and the last wire lands on its
   * neighbour, one long and a pad nobody has gets a wire.
   */
  it.each(measured)('gives %s one measured pad per header pin', (_id, profile, render) => {
    // An underside pad lands inside the inset; every other pad inside the board.
    const underside = render.underside
    const box = (anchorId: string) => (underside && anchorId in underside.anchorPoints ? underside : render)
    const inBox = (anchorId: string) => {
      const point = renderTerminalPoint(render, anchorId)
      expect(point, anchorId).toBeDefined()
      const frame = box(anchorId)
      expect(point!.x).toBeGreaterThan(frame.x)
      expect(point!.x).toBeLessThan(frame.x + frame.width)
      expect(point!.y).toBeGreaterThan(frame.y)
      expect(point!.y).toBeLessThan(frame.y + frame.height)
    }
    const undersideIds = Object.keys(underside?.anchorPoints ?? {})
    const topPins = (profile.pins ?? []).filter((pin) => !undersideIds.includes(pin.anchorId))
    expect(undersideIds.every((anchorId) => (profile.pins ?? []).some((pin) => pin.anchorId === anchorId))).toBe(true)
    for (const anchorId of undersideIds) inBox(anchorId)
    if (render.anchorPoints) {
      expect(Object.keys(render.anchorPoints).sort()).toEqual(topPins.map((pin) => pin.anchorId).sort())
      for (const pin of topPins) inBox(pin.anchorId)
      return
    }
    const onRail = (prefix: string) => topPins.filter((pin) => pin.anchorId.startsWith(`${prefix}-`))
    expect(onRail(render.leftPrefix)).toHaveLength(render.pinsPerRail)
    expect(onRail(render.rightPrefix)).toHaveLength(render.pinsPerRail)
    for (const pin of [...onRail(render.leftPrefix), ...onRail(render.rightPrefix)]) inBox(pin.anchorId)
  })

  it.each(measured)('lands the %s rail stubs on its own 3V3 and ground pads', (_id, profile, render) => {
    const byAnchor = new Map((profile.pins ?? []).map((pin) => [pin.anchorId, pin]))
    // The 3V3 stub lands on the board's 3.3 V output, which the nRF52840 DK
    // prints as VDD; only a board with no such pad may leave the anchor out.
    const logicSupply = (profile.pins ?? []).filter((pin) => pin.role === 'power-out' && (pin.label === '3V3' || pin.label === 'VDD'))
    if (render.powerAnchors.v3v3) expect(logicSupply.map((pin) => pin.anchorId)).toContain(render.powerAnchors.v3v3)
    else expect(logicSupply).toEqual([])
    expect(byAnchor.get(render.powerAnchors.ground)?.role).toBe('ground')
  })

  // Pads are measured in the render's own pixels and only ratios reach the
  // sheet, so the spec's aspect must be the shipped image's.
  it.each(measured)('measures %s in the shipped render’s aspect', (id, profile, render) => {
    expect(render.href).toBe(`/boards/${id}.webp`)
    const shipped = profile.render!
    expect(render.sourceHeight / render.sourceWidth).toBeCloseTo(shipped.heightPx / shipped.widthPx, 2)
  })
})
