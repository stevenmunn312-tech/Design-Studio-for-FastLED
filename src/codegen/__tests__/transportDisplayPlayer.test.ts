import { describe, it, expect } from 'vitest'
import { playerDisplaysFromGraph } from '../player/playerDisplays'
import { generatePlayerSketch } from '../playerSketchGenerator'
import { NODE_LIBRARY, libraryDefaults } from '../../state/nodeLibrary'
import type { StudioNode, StudioEdge } from '../../state/graphStore'
import { TFT_DISPLAY_CPP_FORWARD } from '../displays/tftDisplayCpp'
import { fixedTransportGeometry, nowPlayingGeometry } from '../../state/displays/transportDisplay'
import { assertWireable } from '../../test-utils/assertWireable'

const PLAIN = 'st7789-tft-240x240'
const TOUCH = 'st7789v-xpt2046-touch-240x320'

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

const edge = (id: string, s: string, sh: string, t: string, th: string) =>
  ({ id, source: s, target: t, sourceHandle: sh, targetHandle: th } as unknown as StudioEdge)

const resolve = (nodes: StudioNode[], edges: StudioEdge[] = []) => {
  assertWireable(nodes, edges)
  return playerDisplaysFromGraph(nodes as never, edges as never)
}

const sketch = (nodes: StudioNode[], edges: StudioEdge[] = []) =>
  generatePlayerSketch({}, undefined, { displays: resolve(nodes, edges) })

describe('resolving a colour panel for a player sketch', () => {
  it('finds it and keeps its own controller and rotation', () => {
    const displays = resolve([node('tft', 'TransportDisplay', { partId: TOUCH, tftRotation: '90' })])
    expect(displays.tft).toHaveLength(1)
    expect(displays.tft[0].controller.id).toBe('ST7789V')
    expect(displays.tft[0].rotation).toBe('90')
  })

  // Resolved to an object here rather than left as a part id, because the
  // window origin, the MADCTL byte and the size the layout resolves against
  // all come from it. Re-resolving in the generator is how the two halves
  // would come to disagree.
  it('carries the resolved controller rather than a part id to look up again', () => {
    const display = resolve([node('tft', 'TransportDisplay', { partId: PLAIN })]).tft[0]
    expect(display.controller.width).toBe(240)
    expect(display.controller.height).toBe(240)
  })

  it('takes the pins the node was configured with', () => {
    const display = resolve([
      node('tft', 'TransportDisplay', { partId: PLAIN, csPin: 15, backlightPin: 27 }),
    ]).tft[0]
    expect(display.csPin).toBe(15)
    expect(display.backlightPin).toBe(27)
  })

  // One envelope in, so every field the layout reads comes from the
  // generator's own table at once rather than one wire at a time.
  it('fills the player readings from one wire', () => {
    const displays = resolve(
      [node('m', 'PatternMaster'), node('tft', 'TransportDisplay', { partId: PLAIN })],
      [edge('e', 'm', 'display', 'tft', 'display')],
    )
    expect(displays.tft[0].layout).toBe('Now Playing')
    expect(displays.tft[0].sources.title).toBe('songTitle')
    expect(displays.tft[0].sources.volume).toBeDefined()
    expect(displays.unresolved).toEqual([])
  })

  // A player sketch runs a fixed template, so a panel fed from a Wave has no
  // value to read. Naming it is what stops the sketch building successfully
  // with a panel that never shows the thing it was wired to — asked once now,
  // about the one socket, instead of once per port.
  it('reports a source the template cannot evaluate', () => {
    const displays = resolve(
      [node('w', 'Wave'), node('tft', 'TransportDisplay', { partId: PLAIN })],
      [edge('e', 'w', 'result', 'tft', 'display')],
    )
    expect(displays.tft[0].layout).toBe('Waiting')
    expect(displays.unresolved).toContainEqual({ display: 'tft', port: 'display', source: 'Wave' })
  })

  // A slideshow is a source this generator honours nowhere: it builds the show
  // controller instead, so the panel waits rather than drawing a half-show.
  it('reports a slideshow plugged into a player sketch', () => {
    const displays = resolve(
      [node('s', 'PatternSlideshow'), node('tft', 'TransportDisplay', { partId: PLAIN })],
      [edge('e', 's', 'display', 'tft', 'display')],
    )
    expect(displays.tft[0].layout).toBe('Waiting')
    expect(displays.unresolved.map((entry) => entry.display)).toContain('tft')
  })

  it('finds nothing when the graph has no colour panel', () => {
    expect(resolve([node('m', 'PatternMaster')]).tft).toEqual([])
  })
})

describe('the emitted player sketch', () => {
  // A panel needs its one wire to draw anything: unwired it is a waiting
  // screen, which is a different sketch and is covered separately below.
  const src = sketch(
    [node('m', 'PatternMaster'), node('tft', 'TransportDisplay', { partId: PLAIN })],
    [edge('feed', 'm', 'display', 'tft', 'display')],
  )

  it('carries the driver, the panel and its setup', () => {
    expect(src).toContain(TFT_DISPLAY_CPP_FORWARD)
    expect(src).toContain('struct TftPanel {')
    expect(src).toContain('static TftPanel _tft_tft;')
    expect(src).toContain('_tftBegin(_tft_tft,')
    expect(src).toContain('{ // Transport Display')
  })

  // playerSketchGenerator already includes SPI for the SD card, so this must
  // not add a second one.
  it('includes SPI exactly once', () => {
    expect(src.split('#include <SPI.h>').length - 1).toBe(1)
  })

  it('draws the same geometry the normal sketch does', () => {
    const g = nowPlayingGeometry(240, 240)
    expect(src).toContain(`_tftBar(_tft_tft, ${g.progress.x}, ${g.progress.y}, ${g.progress.w}, ${g.progress.h},`)
  })

  // The player knows its own transport without being wired to itself, so an
  // unwired Now Playing panel on a player still shows the track.
  it('falls back to the sketch own readings rather than to zero', () => {
    expect(src).toContain('songElapsedSec()')
    expect(src).toContain('songDurationSec()')
    expect(src).toContain('songProgress()')
    expect(src).toContain('songPlaying()')
  })

  // Any size of collection: the panel streams the canvas the player composed,
  // so nothing is baked and no table is emitted.
  it('pictures the LED canvas the player composes', () => {
    const displays = resolve(
      [node('m', 'PatternMaster'), node('tft', 'TransportDisplay', { partId: PLAIN })],
      [edge('feed', 'm', 'display', 'tft', 'display')],
    )
    const src = generatePlayerSketch({}, undefined, { displays })
    expect(src).toMatch(/_tftPicture\(_tft_tft, \d+, \d+, \d+, \d+, leds, \d+, \d+\);/)
    expect(src).toContain('static void _tftPicture(')
    // Render resolution scales the canvas, so the picture is read at its size.
    const at = (renderResolution: 'Half' | '2x smooth') =>
      generatePlayerSketch({ ledWidth: 16, ledHeight: 8, renderResolution }, undefined, { displays })
    expect(at('Half')).toMatch(/_tftPicture\(.*, leds, 8, 4\);/)
    expect(at('2x smooth')).toMatch(/_tftPicture\(.*, leds, 32, 16\);/)
    expect(src).not.toContain('_artData_')
  })

  it('shows a wired title from the player', () => {
    const wired = sketch(
      [node('m', 'PatternMaster'), node('tft', 'TransportDisplay', { partId: PLAIN })],
      [edge('e', 'm', 'display', 'tft', 'display')],
    )
    expect(wired).toContain('const char *_tftTitle_tft = songTitle;')
  })

  // Unwired says so. A blank panel and a dead panel look identical, and the
  // treatment property cannot conjure content out of a socket with no cable.
  it('draws the waiting screen for a panel with nothing plugged in', () => {
    const status = sketch([node('tft', 'TransportDisplay', { partId: PLAIN, tftLayout: 'Show Status' })])
    expect(status).toContain('"WAITING FOR SIGNAL"')
    // The player's own song helpers are always in the sketch; what matters is
    // that the panel's loop reads none of them.
    expect(status).not.toContain('_tftTitle_tft')
  })

  it('carries none of the driver for a player with no colour panel', () => {
    const bare = generatePlayerSketch({}, undefined, {})
    expect(bare).not.toContain('struct TftPanel')
    expect(bare).not.toContain('_tftBegin')
  })
})

describe('XPT2046 player controls', () => {
  const graph = [
    node('tft', 'TransportDisplay', {
      partId: TOUCH, tftRotation: '90', touchCsPin: 15, touchIrqPin: 2,
      touchSckPin: 18, touchMosiPin: 23, touchMisoPin: 19,
    }),
    node('tft-touch', 'TouchInput', {
      panelId: 'tft', touchXMin: 321, touchXMax: 3789, touchYMin: 245, touchYMax: 3821,
    }),
    node('pc', 'ControlMap'),
    node('m', 'PatternMaster'),
  ]
  const wires = [
    edge('feed', 'm', 'display', 'tft', 'display'),
    edge('touch-controls', 'tft-touch', 'controls', 'pc', 'controlsIn'),
    edge('player-controls', 'pc', 'controls', 'm', 'controls'),
  ]

  it('only enables touch when its controls bundle reaches the player', () => {
    expect(resolve(graph, wires).tft[0].touch).toMatchObject({
      csPin: 15, irqPin: 2, sckPin: 18, mosiPin: 23, misoPin: 19,
      // Emitted as a span, low end first — a reversed axis arrives here
      // descending rather than as a flag the firmware branches on.
      xFrom: 321, xTo: 3789, yFrom: 245, yTo: 3821,
    })
    expect(resolve(graph, []).tft[0].touch).toBeNull()
    expect(resolve([node('plain', 'TransportDisplay', { partId: PLAIN })]).tft[0].touch).toBeNull()
  })

  it('emits the shared-SPI sampler, calibrated rotation, and visible hit regions', () => {
    const src = sketch(graph, wires)
    const g = nowPlayingGeometry(320, 240)
    expect(src).toContain('static uint16_t _xptRead12(')
    // One digitiser: its pen interrupt (GPIO2) folds into the helper's body.
    expect(src).toContain('_xptPoint(15, 255, 255, 321, 3789, 245, 3821, 240, 320,')
    expect(src).toContain('if (digitalRead(2) != LOW) return false;')
    expect(src).toContain(`_touchX_tft >= ${g.state.x} && _touchX_tft < ${g.state.x + g.state.w}`)
    expect(src).toContain('if (audio.pauseResume()) playerPaused = !playerPaused;')
    expect(src).toContain(`(_touchX_tft - ${g.volume.x}) / ${g.volume.w - 1}.0f`)
  })

  it('does not carry touch code for an unwired touch panel', () => {
    expect(sketch([node('tft', 'TransportDisplay', { partId: TOUCH })]))
      .not.toContain('static uint16_t _xptRead12(')
  })

  it('samples an unwired touch panel when Diagnostics is the selected self-test', () => {
    const src = sketch([
      node('m', 'PatternMaster'),
      node('tft', 'TransportDisplay', { partId: TOUCH, tftLayout: 'Diagnostics' }),
    ])
    expect(src).toContain('static uint16_t _xptRead12(')
    expect(src).toContain('static bool _touchDown_tft = false;')
    expect(src).toContain('"TOUCH READY"')
    expect(src).toContain('"RAW %u  %u", _touchRawX_tft, _touchRawY_tft')
  })

  it('routes every visible Fixed Transport button through player actions', () => {
    const fixedGraph = graph.map((candidate) => candidate.id === 'tft'
      ? node('tft', 'TransportDisplay', { ...candidate.data.properties, tftLayout: 'Fixed Transport' })
      : candidate)
    const src = sketch(fixedGraph, wires)
    const g = fixedTransportGeometry(320, 240)
    expect(src).toContain(`_touchX_tft >= ${g.previous.rect.x} && _touchX_tft < ${g.previous.rect.x + g.previous.rect.w}`)
    expect(src).toContain('changePlayerTrack(-1);')
    expect(src).toContain('changePlayerTrack(1);')
    expect(src).toContain('if (audio.pauseResume()) playerPaused = !playerPaused;')
  })
})

describe('a player driving every display at once', () => {
  const src = sketch([
    node('m', 'PatternMaster'),
    node('tft', 'TransportDisplay', { partId: PLAIN }),
    node('oled', 'InfoDisplay', { partId: 'sh1106-oled-128x64', infoLayout: 'Now Playing' }),
    node('seg', 'SegmentDisplay', { partId: 'tm1637-4digit-display', clkPin: 18, dioPin: 19 }),
  ])

  // Whatever supporting definitions a new emit needs, both generators must
  // emit them. Teaching one and not the other is what broke a build before.
  it('builds all three drivers into one player sketch', () => {
    expect(src).toContain('struct TftPanel {')
    expect(src).toContain('struct OledPanel {')
    expect(src).toContain('struct SegDisplay {')
  })

  it('emits each driver exactly once', () => {
    expect(src.split('struct TftPanel {').length - 1).toBe(1)
    expect(src.split('static const char _tftChars[]').length - 1).toBe(1)
  })
})
