// The template generators (wiring test, stream receiver, SD player, show) have
// to drive a panel the way the normal sketch does: same bus, same touch read,
// same starting value for each on-screen control.
import { describe, expect, it } from 'vitest'
import type { StudioEdge, StudioNode } from '../../state/graphStore'
import { NODE_LIBRARY, libraryDefaults } from '../../state/nodeLibrary'
import { addDisplayWidget, createDisplayDocument, placeDisplayWidget } from '../../state/displays/displayEditor'
import { touchControlPlan, touchControlWidget } from '../../state/player/wireFirstControls'
import { buildShowPlayer } from '../../utils/showUpload'
import { generateShowSketch } from '../showGenerator'
import { generateStreamReceiverSketch } from '../sketches/streamReceiverGenerator'
import { generateWiringDiagnosticSketch } from '../sketches/wiringDiagnosticGenerator'

function node(id: string, nodeType: string, properties: Record<string, unknown> = {}): StudioNode {
  const definition = NODE_LIBRARY.find((entry) => entry.type === nodeType)!
  return {
    id, type: 'studioNode', position: { x: 0, y: 0 }, data: {
      label: nodeType, nodeType, category: definition?.category ?? 'output',
      properties: { ...libraryDefaults(nodeType), ...properties },
      inputs: definition?.inputs ?? [], outputs: definition?.outputs ?? [],
    },
  } as StudioNode
}
const edge = (source: string, sourceHandle: string, target: string, targetHandle: string): StudioEdge =>
  ({ id: `${source}-${sourceHandle}-${target}-${targetHandle}`, source, sourceHandle, target, targetHandle }) as StudioEdge

// GPIO 4 is D/C here, which is also the backlight property's default: the
// shield has no backlight line, so none may be driven.
const PARALLEL = {
  partId: 'ili9341-xc4630-parallel-touch-320x240', tftRotation: '0', csPin: 2, dcPin: 4, resetPin: 7,
  wrPin: 8, rdPin: 9, d0Pin: 5, d1Pin: 6, d2Pin: 14, d3Pin: 15, d4Pin: 21, d5Pin: 38, d6Pin: 39, d7Pin: 40,
}
const board = node('board', 'Board', { profileId: 'generic-esp32-s3-n16r8-44pin-dual-usbc' })
const strip = node('out', 'MatrixOutput', { form: 'strip', ledCount: 32, dataPin: 1 })

const playerNodes = [
  board, strip,
  node('sd', 'SDCard', { sdCsPin: 10, sdMosiPin: 11, sdSckPin: 12, sdMisoPin: 13 }),
  node('amp', 'Amplifier', { i2sDout: 16, i2sBclk: 17, i2sLrc: 18 }),
  node('audio', 'Audio', { sourceId: 'kind:decoder' }),
  node('collection', 'PatternCollection', { patternIds: [] }),
  node('player', 'PatternMaster'),
]
const playerEdges = [
  edge('audio', 'audio', 'player', 'audio'), edge('collection', 'patternset', 'player', 'patternset'),
  edge('player', 'frame', 'out', 'frame'),
]

const showNodes = [
  node('collection', 'PatternCollection', { patternIds: ['pattern'] }), node('show', 'PatternSlideshow'),
  node('out', 'MatrixOutput', { width: 8, height: 8, dataPin: 27 }),
]
const showEdges = [edge('collection', 'patternset', 'show', 'patternset'), edge('show', 'frame', 'out', 'frame')]
const groups = {
  pattern: {
    nodes: [node('fill', 'SolidColor'), node('end', 'GroupOutput')],
    edges: [edge('fill', 'frame', 'end', 'frame')],
  },
}

const begins = (sketch: string) => sketch.split('\n').filter((line) => /^\s+_tftBegin\(/.test(line)).join('\n')

describe('a fixed layout on a parallel touch panel, in the template sketches', () => {
  const panel = node('panel', 'TransportDisplay', { ...PARALLEL, tftLayout: 'Diagnostics' })
  const touch = node('panel-touch', 'TouchInput', { panelId: 'panel' })
  const builds: Record<string, () => string> = {
    wiring: () => generateWiringDiagnosticSketch([board, strip, panel])!,
    receiver: () => generateStreamReceiverSketch([board, strip, panel])!,
    player: () => buildShowPlayer([...playerNodes, panel], playerEdges, {}, {} as never),
    show: () => generateShowSketch([...showNodes, panel, touch], showEdges, groups),
  }

  it.each(Object.keys(builds))('%s drives the 8-bit bus and no backlight line', (name) => {
    const begin = begins(builds[name]())
    // cs, dc, rst, no SCK or MOSI, no backlight.
    expect(begin).toContain('_tftBegin(_tft_panel, 2, 4, 7, 255, 255, 255,')
    expect(begin).toContain('_tftData_panel, 8, 9,')
  })

  it.each(Object.keys(builds))('%s reads the bare sheet, not an XPT2046', (name) => {
    const sketch = builds[name]()
    expect(sketch).toContain('static bool _resPoint(uint8_t xp')
    expect(sketch).toMatch(/_resPoint\(\d/)
    expect(sketch).not.toMatch(/_xptPoint\(\s*\d/)
  })
})

describe('a screen design on a parallel touch panel, in the template sketches', () => {
  const documents = { screen: addDisplayWidget(createDisplayDocument('screen', 240, 320), 'Button') }
  const glass = [
    node('panel', 'TransportDisplay', { ...PARALLEL, tftLayout: 'Custom design', displayId: 'screen' }),
    node('panel-touch', 'TouchInput', { panelId: 'panel' }),
  ]
  const builds: Record<string, () => string> = {
    player: () => buildShowPlayer([...playerNodes, ...glass], playerEdges, {}, { displayDocuments: documents } as never),
    show: () => generateShowSketch([...showNodes, ...glass], showEdges, groups, { displayDocuments: documents }),
  }

  it.each(Object.keys(builds))('%s defines the resistive read it calls, once', (name) => {
    const sketch = builds[name]()
    expect(sketch).toMatch(/_resPoint\(\d/)
    expect(sketch.split('static bool _resPoint(uint8_t xp')).toHaveLength(2)
  })
})

describe('a screen control wired to a property, in a show sketch', () => {
  it('starts at the property rather than at zero', () => {
    const out = showNodes[2].data.properties as Record<string, unknown>
    out.outputBrightness = 0.5
    const plan = touchControlPlan('MatrixOutput', 'brightness', out)
    if (!plan.ok) throw new Error(plan.refusal.message)
    let document = createDisplayDocument('screen', 240, 320)
    document = placeDisplayWidget({ ...document, widgets: [touchControlWidget('slider', plan.spec)] }, 'slider')
    const glass = [
      node('tft', 'TransportDisplay', {
        partId: 'st7789v-xpt2046-touch-240x320', tftRotation: '0', tftLayout: 'Custom design', displayId: 'screen',
      }),
      node('tft-touch', 'TouchInput', { panelId: 'tft' }),
    ]
    const show = generateShowSketch(
      [...showNodes, ...glass], [...showEdges, edge('tft-touch', 'widget:slider:out', 'out', 'brightness')],
      groups, { displayDocuments: { screen: document } },
    )
    expect(show).toContain('n_tft_touch_widget_slider_out')
    expect(show).toContain('_cd_screen[0].floatValue = 0.5')
  })
})
