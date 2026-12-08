import { describe, it, expect } from 'vitest'
import { generateCpp } from '../cppGenerator'
import { NODE_LIBRARY, libraryDefaults } from '../../state/nodeLibrary'
import type { StudioNode, StudioEdge } from '../../state/graphStore'
import {
  diagnosticsGeometry, transportClockGeometry, transportWaitingGeometry,
} from '../../state/displays/transportDisplay'
import { tftMadctl, tftRotatedSize, tftWindowOrigin } from '../../state/displays/tftSurface'
import { TFT_CONTROLLERS } from '../../state/displays/__tests__/tftFixtures'
import { TFT_DISPLAY_CPP_FORWARD } from '../displays/tftDisplayCpp'

const PLAIN = 'st7789-tft-240x240'
const TOUCH = 'st7789v-xpt2046-touch-240x320'
const PARALLEL = 'ili9341-xc4630-parallel-touch-320x240'

function node(id: string, nodeType: string, props: Record<string, unknown> = {}): StudioNode {
  const def = NODE_LIBRARY.find((n) => n.type === nodeType)!
  return {
    id, type: 'studioNode', position: { x: 0, y: 0 },
    data: {
      label: nodeType, nodeType, category: def.category,
      properties: { ...libraryDefaults(nodeType), ...props },
      inputs: def.inputs, outputs: def.outputs,
    },
  } as unknown as StudioNode
}

const output = node('out', 'MatrixOutput', {
  width: 16, height: 16, dataPin: 4, chipset: 'WS2812B', colorOrder: 'GRB',
})

const build = (props: Record<string, unknown> = {}, extra: StudioNode[] = [], edges: StudioEdge[] = []) =>
  generateCpp([output, node('tft', 'TransportDisplay', { partId: PLAIN, ...props }), ...extra], edges)

describe('a sketch with a colour panel', () => {
  const src = build()

  // The OLED bit-bangs and needs no include; 115 KB a frame does not travel
  // that way, so this driver uses the Arduino SPI library and has to say so.
  it('includes SPI, which the OLED never needed', () => {
    expect(src).toContain('#include <SPI.h>')
  })

  it('omits SPI entirely for a parallel-only panel', () => {
    const parallel = build({ partId: PARALLEL })
    expect(parallel).not.toContain('#include <SPI.h>')
    expect(parallel).not.toMatch(/\bSPI\./)
  })

  it('forward-declares the panel struct and then defines it', () => {
    expect(src).toContain(TFT_DISPLAY_CPP_FORWARD)
    expect(src).toContain('struct TftPanel {')
    expect(src.indexOf(TFT_DISPLAY_CPP_FORWARD)).toBeLessThan(src.indexOf('struct TftPanel {'))
  })

  it('declares one panel, sets it up, and draws it', () => {
    expect(src).toContain('static TftPanel _tft_tft;')
    expect(src).toContain('_tftBegin(_tft_tft,')
    expect(src).toContain('{ // Transport Display')
  })

  // A sketch with no colour panel should carry none of the driver: the helpers
  // are two hundred lines and a font table.
  it('carries none of it when no panel is on the bench', () => {
    const bare = generateCpp([output], [])
    expect(bare).not.toContain(TFT_DISPLAY_CPP_FORWARD)
    expect(bare).not.toContain('struct TftPanel')
    expect(bare).not.toContain('_tftBegin')
  })
})

describe('what setup tells the driver', () => {
  it('passes the pins the node was configured with', () => {
    const src = build({ csPin: 15, dcPin: 2, resetPin: 4, sckPin: 14, mosiPin: 13, backlightPin: 27 })
    expect(src).toContain('_tftBegin(_tft_tft, 15, 2, 4, 14, 13, 27,')
  })

  // Rotation is how the module is bolted down. Getting the window origin wrong
  // puts the picture off the glass with a band of noise down one edge, which
  // reads as a wiring fault rather than a software one.
  it.each(['0', '90', '180', '270'])('emits the derived geometry at %s degrees', (rotation) => {
    const src = build({ partId: PLAIN, tftRotation: rotation })
    const controller = TFT_CONTROLLERS.ST7789
    const size = tftRotatedSize(controller, rotation as never)
    const origin = tftWindowOrigin(controller, rotation as never)
    const madctl = tftMadctl(controller, rotation as never)
    expect(src).toContain(`${size.width}, ${size.height}, ${origin.col}, ${origin.row}, `
      + `0x${madctl.toString(16).padStart(2, '0')}`)
  })

  // ST7789V starts with ST7789. Resolving it by shortest prefix hands the
  // 240x320 module the 240x240 descriptor and draws eighty rows short.
  it('gives each catalogued module its own size', () => {
    expect(build({ partId: TOUCH })).toContain('240, 320, 0, 0,')
    expect(build({ partId: PLAIN })).toContain('240, 240, 0, 0,')
  })

  it('resolves the layout against the size the panel is mounted at', () => {
    const src = build({ partId: TOUCH, tftRotation: '90' })
    const g = transportWaitingGeometry(320, 240)
    expect(src).toContain(`${g.message.y}, ${g.message.w}, ${g.message.h},`)
  })
})

describe('what the loop draws', () => {
  // A normal sketch resolves exactly one colour content layout: Clock, from a
  // wired RTC (see the describe block below). Now Playing and Fixed Transport
  // are a player's screens and a player renders as a black fill here; Show
  // Status is the slideshow's, and a slideshow builds the show controller
  // instead. So the panel draws its waiting screen whatever the treatment
  // property says for those three — and every coordinate still comes from the
  // shared geometry, which is the only reason the panel can be claimed to
  // match the preview the editor showed.
  it.each(['Now Playing', 'Fixed Transport', 'Show Status'])(
    'draws the waiting screen for a %s panel in a normal sketch',
    (tftLayout) => {
      const src = build({ tftLayout })
      const g = transportWaitingGeometry(240, 240)
      expect(src).toContain(`${g.message.y}, ${g.message.w}, ${g.message.h}, ${g.message.scale},`)
      expect(src).toContain('"WAITING FOR SIGNAL"')
    },
  )

  // The layout fell through to Now Playing before this had its own emitter,
  // so a device drew an empty transport where the preview drew a message.
  it('draws no transport furniture on a waiting panel', () => {
    const src = build({ tftLayout: 'Now Playing' })
    expect(src).not.toContain('_tftBar(_tft_tft,')
    expect(src).not.toContain('"PAUSE"')
  })

  it('emits the display and live touch self-test through the normal sketch path', () => {
    const src = build({ partId: TOUCH, tftLayout: 'Diagnostics', tftRotation: '90' })
    const g = diagnosticsGeometry(320, 240)
    expect(src).toContain('"DISPLAY TEST"')
    expect(src).toContain(`${g.touch.y}, ${g.touch.w}, ${g.touch.h}, ${g.touch.scale},`)
    expect(src).toContain('static bool _touchDown_tft = false;')
    expect(src).toContain('static uint16_t _touchRawX_tft = 0, _touchRawY_tft = 0;')
    // One digitiser: its pen interrupt (GPIO2) folds into the helper's body.
    expect(src).toContain('_xptPoint(15, 255, 255, 200, 3900, 200, 3900, 240, 320,')
    expect(src).toContain('if (digitalRead(2) != LOW) return false;')
    expect(src).toContain('"RAW %u  %u", _touchRawX_tft, _touchRawY_tft')
    expect(src).toContain(`${g.rawCoordinates.y}, ${g.rawCoordinates.w}, ${g.rawCoordinates.h}, ${g.rawCoordinates.scale},`)
    expect(src.indexOf('_touchDown_tft = _xptPoint')).toBeLessThan(src.indexOf('{ // Transport Display'))
  })

  it('labels Diagnostics as non-touch on the plain panel', () => {
    const src = build({ partId: PLAIN, tftLayout: 'Diagnostics' })
    expect(src).toContain('"NO TOUCH"')
    expect(src).toContain('"NO RAW INPUT"')
    expect(src).not.toContain('_xptPoint(')
  })

  // There is one content socket and it takes a `display` envelope, so a
  // string cannot be wired at a panel field any more. That capability moved
  // wholesale to the custom Display node.
  it('names no per-field content variables', () => {
    const src = build()
    expect(src).not.toContain('_tftTitle_tft')
    expect(src).not.toContain('_tftArtist_tft')
    expect(src).not.toContain('_tftProg_tft')
  })

  // A player is not computed in a normal sketch, so there is no canvas of its
  // to picture: the empty frame, and no streamer.
  it('pictures nothing in a normal sketch', () => {
    const src = build({ tftLayout: 'Now Playing' })
    expect(src).not.toContain('_tftPicture')
  })

  it('switches the panel from a wired enable rather than the property', () => {
    expect(build({ enabled: false })).toContain('_tftOn_tft = false;')
    // Always on stores the value the flag starts with, so the gate folds away.
    expect(build({ enabled: true })).not.toContain('_tftOn_tft')
  })
})

describe('the Clock layout, from a wired RTC', () => {
  const wire = (id: string, sc: string, sh: string, t: string, th: string): StudioEdge =>
    ({ id, source: sc, target: t, sourceHandle: sh, targetHandle: th }) as unknown as StudioEdge

  it('reads the wired RTCInput\'s own dateTime struct', () => {
    const rtc = node('rtc', 'RTCInput', {})
    const src = build({}, [rtc], [wire('feed', 'rtc', 'display', 'tft', 'display')])
    expect(src).toContain('n_rtc_dateTime.valid')
    expect(src).toContain('(int)n_rtc_dateTime.hour')
    expect(src).toContain('(int)n_rtc_dateTime.minute')
    expect(src).toContain('(int)n_rtc_dateTime.second')
    expect(src).toContain('"%02d:%02d:%02d"')
    expect(src).toContain('n_rtc_dateTime.synced && !n_rtc_dateTime.stale')
    expect(src).toContain('"SYNCED"')
    expect(src).toContain('"NOT SYNCED"')
    expect(src).toContain('"NO CLOCK"')
  })

  it('generates the clock panel without requiring an LED output', () => {
    const rtc = node('rtc', 'RTCInput', {})
    const panel = node('tft', 'TransportDisplay', { partId: TOUCH })
    const src = generateCpp(
      [rtc, panel],
      [wire('feed', 'rtc', 'display', 'tft', 'display')],
    )

    expect(src).toContain('_tftBegin(_tft_tft,')
    expect(src).toContain('"%02d:%02d:%02d"')
    expect(src).not.toContain('FastLED.addLeds<')
  })

  it('draws through the shared geometry, matching the preview', () => {
    const rtc = node('rtc', 'RTCInput', {})
    const src = build({}, [rtc], [wire('feed', 'rtc', 'display', 'tft', 'display')])
    const g = transportClockGeometry(240, 240)
    expect(src).toContain(`${g.time.y}, ${g.time.w}, ${g.time.h}, ${g.time.scale},`)
    expect(src).toContain(`${g.date.y}, ${g.date.w}, ${g.date.h}, ${g.date.scale},`)
    expect(src).toContain(`${g.status.y}, ${g.status.w}, ${g.status.h}, ${g.status.scale},`)
  })

  it('is not offered as a tftLayout treatment, since a clock has only one', () => {
    const rtc = node('rtc', 'RTCInput', {})
    const src = build(
      { tftLayout: 'Fixed Transport' },
      [rtc],
      [wire('feed', 'rtc', 'display', 'tft', 'display')],
    )
    // tftLayout only chooses between the treatments the wired source offers;
    // Clock offers one, so the property cannot steer it onto another source's
    // screen the way it can for a Music Player.
    expect(src).toContain('"%02d:%02d:%02d"')
    expect(src).not.toContain('_tftBar(_tft_tft,')
  })
})

describe('two panels on one bench', () => {
  const src = generateCpp([
    output,
    node('a', 'TransportDisplay', { partId: PLAIN, tftLayout: 'Now Playing', csPin: 5 }),
    node('b', 'TransportDisplay', { partId: TOUCH, tftLayout: 'Show Status', csPin: 15 }),
  ], [])

  it('gives each its own panel and its own setup', () => {
    expect(src).toContain('static TftPanel _tft_a;')
    expect(src).toContain('static TftPanel _tft_b;')
    expect(src).toContain('_tftBegin(_tft_a, 5,')
    expect(src).toContain('_tftBegin(_tft_b, 15,')
  })

  // The helpers are a font table and two hundred lines of driver. Emitting
  // them twice is not a warning, it is a redefinition error.
  it('emits the shared driver exactly once', () => {
    expect(src.split('struct TftPanel {').length - 1).toBe(1)
    expect(src.split('static const char _tftChars[]').length - 1).toBe(1)
    expect(src.split('#include <SPI.h>').length - 1).toBe(1)
  })

  it('draws each at its own mounted size', () => {
    expect(src).toContain('240, 240, 0, 0,')
    expect(src).toContain('240, 320, 0, 0,')
  })
})

describe('beside the other displays', () => {
  // A sketch can carry all three. Each driver names its own symbols, so the
  // font table exists once per driver rather than colliding.
  const src = generateCpp([
    output,
    node('tft', 'TransportDisplay', { partId: PLAIN }),
    node('oled', 'InfoDisplay', { partId: 'sh1106-oled-128x64', infoLayout: 'Status' }),
    node('seg', 'SegmentDisplay', { partId: 'tm1637-4digit-display', clkPin: 18, dioPin: 19 }),
  ], [])

  it('builds all three into one sketch', () => {
    expect(src).toContain('struct TftPanel {')
    expect(src).toContain('struct OledPanel {')
    expect(src).toContain('struct SegDisplay {')
  })

  it('keeps the two font tables apart', () => {
    expect(src).toContain('static const char _tftChars[]')
    expect(src).toContain('static const char _oledChars[]')
  })
})


/*
 * The panel as a control surface in a normal sketch.
 *
 * Until an LED output could latch a bundle there was nothing here for a press
 * to reach, so validation refused the wire and the generator emitted no touch
 * sampling at all. Both halves changed together: the panel publishes the same
 * `playercontrols` bundle a Player Controls node does, resolved from the same
 * hit geometry the browser preview uses.
 */
describe('a touch panel driving an LED output', () => {
  const wire = (id: string, sc: string, sh: string, t: string, th: string): StudioEdge =>
    ({ id, source: sc, target: t, sourceHandle: sh, targetHandle: th }) as unknown as StudioEdge
  const panel = (layout: string) => node('tft', 'TransportDisplay', {
    partId: 'st7789v-xpt2046-touch-240x320', tftLayout: layout,
    csPin: 15, dcPin: 2, resetPin: 4, sckPin: 14, mosiPin: 13, backlightPin: 27,
    touchCsPin: 21, touchIrqPin: 22, touchSckPin: 14, touchMosiPin: 13, touchMisoPin: 12,
  })
  const solid = node('c', 'SolidColor', { r: 255, g: 255, b: 255 })
  const out = node('out', 'MatrixOutput', {
    form: 'matrix', width: 4, height: 4, chipset: 'WS2812B', colorOrder: 'GRB', dataPin: 5,
  })
  const frameWire = wire('ef', 'c', 'frame', 'out', 'frame')

  // The glass is its own node now, so the wire into the LED output leaves the
  // Touch node rather than the panel. The digitiser's pins stay on the panel,
  // where the module's wiring lives.
  const touch = node('touch', 'TouchInput', { panelId: 'tft' })
  const build = (layout = 'Show Status') => generateCpp(
    [solid, panel(layout), touch, out],
    [frameWire, wire('t', 'touch', 'controls', 'out', 'controls')],
  )

  it('samples the controller and publishes a bundle', () => {
    const src = build()
    expect(src).toContain('struct PlayerControlsValue')
    expect(src).toContain('PlayerControlsValue n_touch_controls;')
    expect(src).toContain('_xptPoint(')
  })

  it('samples the controller for a direct fixed-layout output without a Player Controls node', () => {
    const player = node('player', 'PatternMaster')
    const juggle = node('juggle', 'Juggle', { speed: 0 })
    const src = generateCpp(
      [player, panel('Fixed Transport'), touch, juggle, out],
      [
        wire('feed', 'player', 'display', 'tft', 'display'),
        wire('speed', 'touch', 'volume', 'juggle', 'speed'),
        wire('frame', 'juggle', 'frame', 'out', 'frame'),
      ],
    )

    expect(src).toContain('float n_touch_volume = 0.0f;')
    expect(src).toContain('n_touch_volume = constrain((_touchX_tft')
    expect(src).toContain('n_touch_volume = 0.0f;')
    expect(src).not.toContain('PlayerControlsValue n_touch_controls;')
  })

  it('publishes direct outputs and the Controls bundle from one touch sample', () => {
    const player = node('player', 'PatternMaster')
    const juggle = node('juggle', 'Juggle', { speed: 0 })
    const src = generateCpp(
      [player, panel('Fixed Transport'), touch, juggle, out],
      [
        wire('feed', 'player', 'display', 'tft', 'display'),
        wire('speed', 'touch', 'volume', 'juggle', 'speed'),
        wire('controls', 'touch', 'controls', 'out', 'controls'),
        wire('frame', 'juggle', 'frame', 'out', 'frame'),
      ],
    )

    expect(src).toContain('PlayerControlsValue n_touch_controls;')
    expect(src).toContain('float n_touch_volume = 0.0f;')
    expect(src).toContain('n_touch_volume = constrain((_touchX_tft')
    expect(src).toContain('n_touch_controls.hasVolume = true;')
  })

  // A normal sketch draws the waiting screen, which has no controls on it, so
  // there is no hit region to write and the bundle stays inert. Touch-driven
  // LED control did not disappear with the fixed layouts — it moved to the
  // custom Display node, whose authored buttons this generator does emit.
  it('writes no layout actions, because a waiting screen has no controls', () => {
    const src = build()
    expect(src).not.toContain('n_touch_controls.ledToggle = true;')
    expect(src).not.toContain('n_touch_controls.hasBrightness = true;')
    expect(src).not.toContain('n_touch_controls.playPause = true;')
  })

  // Whatever a panel does publish must still reach the latch, and must never
  // reach for a player transport function no normal sketch defines.
  it('feeds the output latch without naming a player transport', () => {
    const src = build()
    expect(src).toContain('n_touch_controls')
    expect(src).toContain('_ledOn_out')
    for (const symbol of ['changePlayerTrack', 'applyPlayerBrightness', 'audio.pauseResume']) {
      expect(src).not.toContain(symbol)
    }
  })

  // A read-only panel is still valid, and still costs nothing.
  it('samples nothing for a panel whose Controls output is unwired', () => {
    const src = generateCpp([solid, panel('Show Status'), out], [frameWire])
    expect(src).not.toContain('_xptPoint(')
    expect(src).not.toContain('PlayerControlsValue')
  })

  // Diagnostics reports coordinates whether or not anything listens, which is
  // the point of it — you use it to find the calibration numbers.
  it('still samples for Diagnostics with nothing wired', () => {
    const src = generateCpp([solid, panel('Diagnostics'), out], [frameWire])
    expect(src).toContain('_xptPoint(')
    expect(src).not.toContain('PlayerControlsValue')
  })
})
