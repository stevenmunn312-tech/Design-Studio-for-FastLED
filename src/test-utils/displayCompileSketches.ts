/**
 * The display compile fixtures, built in memory: every sketch the display
 * compile checks build, each already checked for the symbols that make it the
 * test it is named for. `scripts/compile-fixtures/display.ts` writes them to
 * disk for the compilers; tests that read what ships import them from here,
 * so they run without a generated folder. See docs/reports/compile/displays.md.
 */
import type { StudioNode, StudioEdge } from '../state/graphStore'
import { NODE_LIBRARY, libraryDefaults, tftControllerForProps } from '../state/nodeLibrary'
import { catalogueDisplays, CATALOGUE_ONLY_DISPLAY_PART_IDS } from '../build/parts/partCatalogue'
import { partOptionsFor } from '../build/parts/partOptions'
import { findDisplayGeneratorIssues, findPinConflicts } from '../utils/validateGraph'
import { assertWireable } from '../test-utils/assertWireable'
import { addDisplayScreen, createDisplayDocument, addDisplayWidget, adoptDisplayWidgets, displayContainerInnerBounds } from '../state/displays/displayEditor'
import { applyDisplayTemplate } from '../state/displays/displayTemplates'
import { displayWidgetSources } from '../state/displays/displayRegistry'
import { FIRST_BUTTON_HANDLE, singleButtonRow } from '../state/player/buttonBank'
import type { DisplayDocument, DisplayDocumentRegistry } from '../state/displays/displayDocument'
import { customDisplayAssetByteLength, customDisplayAssetRequests } from '../state/displays/customDisplayResources'
import { CYD_TOUCH_DISPLAY } from '../build/boards/integratedBoardHardware'
import { CUSTOM_DESIGN_LAYOUT } from '../state/displays/transportDisplay'
import { generateCpp } from '../codegen/cppGenerator'
import { generateShowSketch } from '../codegen/showGenerator'
import { buildShowPlayer } from '../utils/showUpload'
import { generateTouchCalibrationSketch, touchCalibrationTargetFor } from '../codegen/sketches/touchCalibrationSketch'

function node(id: string, nodeType: string, properties: Record<string, unknown> = {}): StudioNode {
  const definition = NODE_LIBRARY.find((entry) => entry.type === nodeType)
  return { id, type: 'studioNode', position: { x: 0, y: 0 }, data: {
    label: nodeType, nodeType, category: definition?.category ?? 'output',
    properties: { ...libraryDefaults(nodeType), ...properties }, inputs: definition?.inputs ?? [], outputs: definition?.outputs ?? [],
  } } as StudioNode
}

const edge = (source: string, sourceHandle: string, target: string, targetHandle: string): StudioEdge =>
  ({ id: `${source}-${sourceHandle}-${target}-${targetHandle}`, source, sourceHandle, target, targetHandle }) as StudioEdge

/**
 * One screen with every widget on it, and whatever readings the fixture binds.
 *
 * `bindings` maps a widget id to a field of the source wired into the panel —
 * the same `source` property the inspector's Reads row writes. A bound widget
 * mints no input port and is fed by the generator's own expression table, so
 * these are what put `_rtcClockText`, `songTitle` and `_patNameStr_<stem>` into
 * a compiled sketch. Without them the matrix would build the restructure and
 * leave every line of the binding path untested.
 *
 * The second Text, the Choice Strip, the Step Control, the Colour Picker, the
 * Arc Gauge, the Marquee, and a Container holding a third, wired Text are
 * appended rather than inserted so the widget indices the required-symbol
 * checks name (`_cd_screen[4]` is the first Text) do not move. The Container's
 * child is what builds an LVGL object inside another rather than on the screen.
 */
function fullDocument(id: string, bindings: Readonly<Record<string, string>> = {}): DisplayDocument {
  let document = createDisplayDocument(id, 240, 320)
  for (const type of [
    'Slider', 'Button', 'Toggle', 'Dial', 'Text', 'Numeric Readout', 'Timecode',
    'Progress', 'Value Meter', 'Status Indicator', 'Colour Swatch', 'Pattern Browser', 'Image/Icon',
    'Text', 'Choice Strip', 'Step Control', 'Colour Picker', 'Arc Gauge', 'Marquee',
  ] as const) document = addDisplayWidget(document, type)
  document = addDisplayWidget(addDisplayWidget(document, 'Container'), 'Text')
  const container = document.widgets.find((entry) => entry.type === 'Container')!
  const inner = displayContainerInnerBounds({ ...container, bounds: container.bounds! }, document.theme)
  const child = document.widgets.at(-1)!
  child.bounds = { ...child.bounds!, x: inner.x, y: inner.y }
  document = adoptDisplayWidgets(document, [child.id])
  if (!document.widgets.some((entry) => entry.parentId === container.id)) throw new Error(`${id}: the Text did not go in the Container`)
  // A Text Entry, which brings the keyboard, a Text showing what it types,
  // a Chart, which brings LVGL's chart, and a second screen a Button
  // goes to, which brings navigation: both appended, so no index moves.
  document = addDisplayWidget(addDisplayWidget(addDisplayWidget(document, 'Text Entry'), 'Text'), 'Chart')
  const more = addDisplayScreen(document, 'More')
  document = addDisplayWidget(more.document, 'Button', more.screenId!)
  const goes = document.widgets.find((entry) => entry.type === 'Button')!
  goes.properties = { ...goes.properties, goTo: more.screenId! }
  const icon = document.widgets.find((widget) => widget.type === 'Image/Icon')!
  icon.properties = { ...icon.properties, assetId: 'icon:power', tint: true }
  /*
   * Two of them caption themselves on the glass. A caption is a second LVGL
   * object per widget, pinning a smaller Montserrat face of its own and
   * offsetting the widget it names, so it is the one part of the screen
   * restructure a compile can disagree with — and captioning every widget
   * instead would say less, since a fixture where they all have one cannot
   * show that an uncaptioned widget still gets its full box. A control and a
   * readout, because the two take their strip from different geometry.
   */
  for (const type of ['Slider', 'Numeric Readout'] as const) {
    const widget = document.widgets.find((entry) => entry.type === type)!
    widget.properties = { ...widget.properties, showLabel: true }
  }
  // The second Text is two lines tall, so the reading the graph puts in it
  // brings `_cdFitText`, which centres changing wrapped text on the glass.
  // It grows into the empty rows below it, so no box moves.
  const second = document.widgets.filter((entry) => entry.type === 'Text')[1]
  second.bounds = { ...second.bounds!, height: 56 }
  second.properties = { ...second.properties, maxLines: 2 }
  for (const [widgetId, field] of Object.entries(bindings)) {
    const widget = document.widgets.find((entry) => entry.id === widgetId)
    if (!widget) throw new Error(`${id}: no widget ${widgetId} to bind to ${field}`)
    widget.properties = { ...widget.properties, source: field }
  }
  return document
}

function displayOptions(documents: DisplayDocumentRegistry) {
  return {
    displayDocuments: documents,
    customDisplayAssets: Object.fromEntries(Object.values(documents).map((document) => [
      document.displayId,
      customDisplayAssetRequests(document).map((request) => ({
        ...request,
        data: new Uint8Array(customDisplayAssetByteLength(request)).fill(0x7f),
      })),
    ])),
  }
}

const board = () => node('board', 'Board', {
  profileId: 'generic-esp32-s3-n16r8-44pin-dual-usbc', usePsram: true,
})
const output = () => node('out', 'MatrixOutput', { width: 8, height: 8, dataPin: 4 })
/**
 * A panel, optionally carrying the screen design's binding projection.
 *
 * In the app the graph store writes `widgetSources` onto the panel on every
 * document edit; a fixture builds its nodes by hand and has no store, so it
 * calls the same helper rather than restating the shape. Without this a bound
 * widget compiles as an unbound one and the matrix would quietly test nothing.
 */
/*
 * A panel given a design shows it only while its Layout is Custom design: a
 * fixed layout sets the design aside, wires and all. The fixtures named a
 * design without choosing that layout, so once the set-aside rule landed
 * every custom screen in the matrix was quietly dropped from its sketch.
 */
const showsDesign = (properties: Record<string, unknown>) =>
  properties.displayId ? { tftLayout: CUSTOM_DESIGN_LAYOUT } : {}
const panel = (id: string, properties: Record<string, unknown> = {}) => node(id, 'TransportDisplay', {
  partId: 'st7789v-xpt2046-touch-240x320', tftRotation: '0',
  // CS 14, not 10: the SD card in the player fixture holds 10, and two devices
  // sharing a bus must still have chip selects of their own.
  sckPin: 12, mosiPin: 11, misoPin: 13, csPin: 14, dcPin: 9, resetPin: 8, backlightPin: 7,
  touchSckPin: 12, touchMosiPin: 11, touchMisoPin: 13, touchCsPin: 6, touchIrqPin: 5,
  ...showsDesign(properties),
  ...properties,
})
const touch = (panelId: string) => node(`${panelId}-touch`, 'TouchInput', { panelId })
const groups = {
  pattern: {
    nodes: [node('fill', 'SolidColor'), node('end', 'GroupOutput')],
    edges: [edge('fill', 'frame', 'end', 'frame')],
  },
}

/*
 * The unbound screen, for the fixtures whose panel has nothing wired into it.
 * Every widget reads from the graph there, which is the pre-binding shape and
 * still a supported one.
 */
const document = fullDocument('screen')
const options = displayOptions({ screen: document })

/*
 * Bound screens, one per generator, because what a build can answer differs.
 *
 * A normal sketch knows the clock and nothing else; a show knows which pattern
 * is running; a player knows the track. Each binds a string and a float, and
 * the clock and the player a `set` role too, so the projection is exercised for
 * a role that is not `value` — a Toggle shows its reading on `set` — as well as
 * for the plain case. A show has no reading a Toggle takes.
 */
const clockDocument = fullDocument('screen', {
  'text-2': 'time', toggle: 'valid', 'value-meter': 'second',
})
const showDocument = fullDocument('screen', {
  'text-2': 'patternName', 'value-meter': 'patternIndex',
})
const playerDocument = fullDocument('screen', {
  'text-2': 'title', toggle: 'playing', 'value-meter': 'volume',
})
const clockOptions = displayOptions({ screen: clockDocument })
const showOptions = displayOptions({ screen: showDocument })
const playerOptions = displayOptions({ screen: playerDocument })
const controls = (...functions: string[]) => node('controls', 'ControlMap', {
  debounceMs: 0, controls: functions,
})
const math = () => node('math', 'Math', { mathOp: 'multiply', b: 0.5 })
const format = () => node('format', 'FormatNumber', { decimals: 2 })
/** A colour every generator can resolve, for the Colour Picker's Set. */
const tint = () => node('tint', 'HSVToRGB', { h: 200, s: 1, v: 1 })
/** The panel showing one of the bound screens above, projection included. */
const boundPanel = (design: DisplayDocument, properties: Record<string, unknown> = {}) => panel('custom-tft', {
  displayId: 'screen', widgetSources: displayWidgetSources(design), ...properties,
})
const common = [
  board(), output(), panel('custom-tft', { displayId: 'screen' }), touch('custom-tft'),
  controls('brightness', 'playPause'), math(), format(), tint(),
]
const commonFor = (design: DisplayDocument, ...functions: string[]) => [
  board(), output(), boundPanel(design), touch('custom-tft'),
  controls(...(functions.length ? functions : ['brightness', 'playPause'])), math(), format(), tint(),
]
const commonWires = [
  edge('custom-tft-touch', 'widget:slider:out', 'math', 'a'),
  edge('math', 'result', 'format', 'value'),
  edge('format', 'text', 'custom-tft', 'widget:text:value'),
  edge('format', 'text', 'custom-tft', 'widget:marquee:value'),
  edge('format', 'text', 'custom-tft', 'widget:text-3:value'),
  edge('math', 'result', 'custom-tft', 'widget:numeric-readout:value'),
  edge('math', 'result', 'controls', 'brightness'),
  // A colour in and a colour out: the picker's Set from a colour node, and
  // its CRGB output read by the Swatch beside it, in every generator.
  edge('tint', 'color', 'custom-tft', 'widget:colour-picker:set'),
  edge('custom-tft-touch', 'widget:colour-picker:out', 'custom-tft', 'widget:colour-swatch:value'),
  edge('math', 'result', 'custom-tft', 'widget:arc-gauge:value'),
  // Typed text out of the keyboard, shown by the Text beside it.
  edge('custom-tft-touch', 'widget:text-entry:out', 'custom-tft', 'widget:text-4:value'),
  edge('math', 'result', 'custom-tft', 'widget:chart:value'),
]

const rtc = () => node('rtc', 'RTCInput', {
  timeSource: 'Manual', startYear: 2026, startMonth: 9, startDay: 9, startHour: 20, startMinute: 30,
})
const fixedPanel = () => panel('fixed-tft', {
  tftLayout: 'Fixed Transport', csPin: 16, dcPin: 17, resetPin: 18, backlightPin: 21,
  touchCsPin: 1, touchIrqPin: 2,
})

const normalNodes = [...commonFor(clockDocument), fixedPanel(), touch('fixed-tft'), rtc(), node('fill', 'SolidColor')]
const normalEdges = [
  ...commonWires,
  edge('custom-tft-touch', 'widget:button:out', 'controls', 'playPause'),
  edge('controls', 'controls', 'out', 'controls'),
  edge('fill', 'frame', 'out', 'frame'),
  edge('rtc', 'display', 'fixed-tft', 'display'),
  // The custom panel needs a source of its own before a widget on it can read a
  // field: binding is about the wire already feeding the panel.
  edge('rtc', 'display', 'custom-tft', 'display'),
]

const showNodes = [
  ...commonFor(showDocument, 'brightness', 'patternNext'), fixedPanel(), touch('fixed-tft'),
  // Two entries, so Next has somewhere to step and the step logic is compiled.
  node('collection', 'PatternCollection', { patternIds: ['pattern', 'pattern'] }),
  node('show', 'PatternSlideshow'), node('speed', 'MasterSpeed', { speed: 0.75 }),
]
const showEdges = [
  ...commonWires,
  edge('custom-tft-touch', 'widget:button:out', 'controls', 'patternNext'),
  // Master Speed takes its knob on its own Speed input, not the bundle.
  edge('math', 'result', 'speed', 'speed'),
  edge('controls', 'controls', 'show', 'controls'),
  edge('collection', 'patternset', 'show', 'patternset'),
  edge('show', 'frame', 'out', 'frame'),
  edge('show', 'display', 'fixed-tft', 'display'),
  edge('show', 'display', 'custom-tft', 'display'),
]

/*
 * A third, non-touch panel on the same SPI host as the SD card, showing Now
 * Playing: the player streams its LED canvas into it live (`_tftPicture`), so
 * the freeze compile builds the picture path beside the card it shares a bus
 * with. Its own CS, DC, reset and backlight are free on the S3.
 */
const nowPlayingPanel = () => panel('np-tft', {
  partId: 'st7789-tft-240x240', tftLayout: 'Now Playing',
  csPin: 15, dcPin: 38, resetPin: 39, backlightPin: 40,
})

const playerNodes = [
  ...commonFor(playerDocument), fixedPanel(), touch('fixed-tft'), nowPlayingPanel(),
  node('player', 'PatternMaster'), node('song', 'SongInfo'),
  node('sd', 'SDCard'), node('amp', 'Amplifier'),
]
const playerEdges = [
  ...commonWires,
  edge('custom-tft-touch', 'widget:button:out', 'controls', 'playPause'),
  edge('controls', 'controls', 'player', 'controls'),
  edge('player', 'frame', 'out', 'frame'),
  edge('player', 'display', 'fixed-tft', 'display'),
  edge('player', 'display', 'np-tft', 'display'),
  edge('player', 'display', 'custom-tft', 'display'),
  edge('player', 'display', 'song', 'display'),
  edge('song', 'title', 'custom-tft', 'widget:text:value'),
  edge('song', 'elapsed', 'custom-tft', 'widget:timecode:value'),
  edge('song', 'progress', 'custom-tft', 'widget:progress:value'),
  edge('song', 'playing', 'custom-tft', 'widget:status-indicator:value'),
]

const secondDocument = addDisplayWidget(createDisplayDocument('deck', 240, 320), 'Text')
const multiOptions = displayOptions({ screen: document, deck: secondDocument })

// The SPI OLEDs and the MAX7219 bit-bang their clock and data, so they share
// a pair of their own (45, 1) and stay off the colour panels' SPI host (12, 11).
const partNodes = [
  node('segment-tm1637', 'SegmentDisplay', { partId: 'tm1637-4digit-display', clkPin: 2, dioPin: 3 }),
  node('segment-max7219', 'SegmentDisplay', { partId: 'max7219-8digit-7segment', clkPin: 45, dinPin: 1, csPin: 10 }),
  node('oled-sh1106-spi-13', 'InfoDisplay', { partId: 'sh1106-oled-128x64', sckPin: 45, mosiPin: 1, csPin: 9, dcPin: 8, resetPin: 7 }),
  node('oled-sh1106-spi-096', 'InfoDisplay', { partId: 'sh1106-oled-096-128x64-spi', sckPin: 45, mosiPin: 1, csPin: 6, dcPin: 5, resetPin: 21 }),
  node('oled-sh1106-i2c', 'InfoDisplay', { partId: 'sh1106-oled-128x64-i2c', sdaPin: 18, sclPin: 17, i2cAddress: '0x3C' }),
  node('oled-ssd1306-i2c', 'InfoDisplay', { partId: 'ssd1306-oled-128x64', sdaPin: 18, sclPin: 17, i2cAddress: '0x3D' }),
  panel('tft-st7789', { partId: 'st7789-tft-240x240', csPin: 15, dcPin: 14, resetPin: 20, backlightPin: 16 }),
  panel('tft-st7789v', { csPin: 38, dcPin: 39, resetPin: 40, backlightPin: 41, touchCsPin: 42, touchIrqPin: 47 }),
]

/*
 * The third I2C OLED, in its own sketch.
 *
 * Not an oversight in the list above: a generated sketch starts exactly one
 * `Wire`, an SSD1306/SH1106 answers on 0x3C or 0x3D and nothing else, and
 * `part-families` already spends both. A third I2C module therefore cannot
 * share that sketch however its pins are set, so coverage is measured across
 * the fixture set rather than within one sketch.
 */
const altPartNodes = [
  node('oled-ssd1306-4pin', 'InfoDisplay', {
    partId: 'ssd1306-oled-096-128x64-i2c', sdaPin: 18, sclPin: 17, i2cAddress: '0x3C',
  }),
]

/*
 * The parallel shield, in its own sketch.
 *
 * Thirteen lines is more than any other display here, and two of them are
 * sampled touch electrodes that have to sit on ADC1, so sharing the crowded
 * `part-families` set would let the pin budget decide the test rather than the
 * generator. It carries a Touch node because the sheet is the point: without
 * one the sketch compiles the panel and never emits `_resPoint`.
 */
const parallelNodes = [
  panel('tft-xc4630', {
    partId: 'ili9341-xc4630-parallel-touch-320x240',
    csPin: 5, dcPin: 9, resetPin: 21, wrPin: 33, rdPin: 34,
    d0Pin: 7, d1Pin: 8, d2Pin: 39, d3Pin: 40, d4Pin: 41, d5Pin: 42, d6Pin: 47, d7Pin: 48,
  }),
  touch('tft-xc4630'),
]

/*
 * The other board the support matrix advertises.
 *
 * Every fixture above is an ESP32-S3. A classic ESP32 is a different chip
 * family with no PSRAM, a different I2C pair and a far smaller internal RAM
 * ceiling, and it is where the fixed-display path most needs proving —
 * deliberately *without* a custom screen, because a 64 KiB LVGL heap does not
 * fit beside FastLED there (HW-25), and a fixture that pretends otherwise
 * would fail for a reason the matrix already knows about.
 */
const classicBoard = () => node('board', 'Board', { profileId: 'esp32-generic-devkit-38pin' })
const classicNodes = [
  classicBoard(),
  node('out', 'MatrixOutput', { width: 8, height: 8, dataPin: 27 }),
  node('fill', 'SolidColor'),
  node('rtc', 'RTCInput', {
    timeSource: 'Manual', startYear: 2026, startMonth: 9, startDay: 9, startHour: 20, startMinute: 30,
  }),
  panel('classic-tft', {
    partId: 'st7789-tft-240x240', sckPin: 18, mosiPin: 23, csPin: 19, dcPin: 17, resetPin: 16, backlightPin: 13,
  }),
  node('classic-oled', 'InfoDisplay', { partId: 'ssd1306-oled-096-128x64-i2c', sdaPin: 21, sclPin: 22, i2cAddress: '0x3C' }),
  node('classic-digits', 'SegmentDisplay', { partId: 'tm1637-4digit-display', clkPin: 25, dioPin: 26 }),
]
const classicEdges = [
  edge('fill', 'frame', 'out', 'frame'),
  edge('rtc', 'display', 'classic-tft', 'display'),
  edge('rtc', 'display', 'classic-oled', 'display'),
  edge('rtc', 'display', 'classic-digits', 'display'),
]

/*
 * The bench instrument, compiled once.
 *
 * The normal fixture's own graph with the Board's telemetry property on, rather
 * than that fixture flipped: its hash is recorded compile evidence, and a
 * property that rewrote it would invalidate the table to prove one block
 * compiles. This shape is what makes the emission worth checking — a custom
 * screen for `drawbuf` to measure, and a touch panel for the press stamp.
 */
const telemetryNodes = normalNodes.map((entry) => (entry.id === 'board'
  ? node('board', 'Board', {
    profileId: 'generic-esp32-s3-n16r8-44pin-dual-usbc', usePsram: true, reportTelemetry: true,
  })
  : entry))

for (const [name, graph, documents] of [
  ['normal', { nodes: normalNodes, edges: normalEdges }, { screen: clockDocument }],
  ['show', { nodes: showNodes, edges: showEdges }, { screen: showDocument }],
  ['player', { nodes: playerNodes, edges: playerEdges }, { screen: playerDocument }],
  ['telemetry', { nodes: telemetryNodes, edges: normalEdges }, { screen: clockDocument }],
] as const) {
  try {
    assertWireable(graph.nodes, graph.edges, documents)
  } catch (error) {
    throw new Error(`${name}.ino is not a graph the editor can draw: ${error instanceof Error ? error.message : error}`)
  }
}

/*
 * HW-11's display-budget bench, on the repository's ESP32-2432S028R unit.
 *
 * Not part of the pass matrix: these exist so the bench's own numbers are
 * reproducible rather than generated ad hoc and described afterwards. Both take
 * the board's fitted wiring from `integratedBoardHardware.ts` rather than
 * restating pins, so a bench correction there carries into the fixtures. The
 * LED output is the rig's actual strip — 32 pixels on GPIO27, one of the two
 * pads this board leaves free.
 *
 * `cyd-custom` is run 0: a custom screen on a classic ESP32, built expecting
 * the overflow HW-25 rests on. It does not overflow, which is the measurement.
 * `cyd-run1` is the fixed-layout baseline and the one carrying
 * `reportTelemetry`, because it is built to be flashed and read where run 0
 * only ever has to link. Its panel is driven by an RTC, so the layout resolves
 * to Clock — read-only, which is why run 1 yields no touch figure.
 */
const cydBoard = (properties: Record<string, unknown> = {}) =>
  node('board', 'Board', { profileId: 'esp32-2432s028r', ...properties })
const cydPanel = (properties: Record<string, unknown> = {}) =>
  node('panel', 'TransportDisplay', { ...CYD_TOUCH_DISPLAY.panelProperties, tftRotation: '0', ...showsDesign(properties), ...properties })
const cydStrip = () => node('out', 'MatrixOutput', {
  form: 'strip', ledCount: 32, width: 32, height: 1,
  dataPin: 27, chipset: 'WS2812B', colorOrder: 'GRB',
})
const cydCustomDocument = fullDocument('cyd-screen')
const cydCustomNodes = [
  cydBoard(), cydPanel({ displayId: 'cyd-screen' }), touch('panel'),
  node('juggle', 'Juggle'), cydStrip(),
]
const cydCustomEdges = [edge('juggle', 'frame', 'out', 'frame')]
/*
 * No SDA/SCL on the clock, deliberately.
 *
 * `Manual` needs no DS3231, so `isPropertyEnabled` disables both pins and
 * `collectPinUses` claims neither — stating them anyway would read to the next
 * person as a collision with the strip on GPIO27, which on a DS3231 it would
 * genuinely be (`findPinCollisions` calls that "mixes a shared bus line with
 * another role"). This board has GPIO22 and GPIO27 free and the strip holds
 * one, so a real I2C clock does not fit here at all; the bench does not need
 * one, because the panel only has to be drawing something.
 */
const cydRun1Nodes = [
  cydBoard({ reportTelemetry: true }), cydPanel(), touch('panel'),
  node('rtc', 'RTCInput', {
    timeSource: 'Manual', startYear: 2026, startMonth: 9, startDay: 22, startHour: 12, startMinute: 0,
  }),
  node('juggle', 'Juggle'), cydStrip(),
]
const cydRun1Edges = [
  edge('juggle', 'frame', 'out', 'frame'),
  edge('rtc', 'display', 'panel', 'display'),
]

/*
 * The same board and strip, but the custom screen with telemetry on.
 *
 * Run 1 above cannot produce two of the bench's own rows: a Clock layout is
 * read-only, so `touchms` is never emitted, and a fixed layout allocates no
 * LVGL draw buffer, so `drawbuf` has nothing to report. Both come from a custom
 * screen — and run 0 showed one links on this board with 222 KB to spare, so
 * the runtime question HW-25 actually needs answering is reachable.
 */
/*
 * This unit's own touch calibration, not the library defaults.
 *
 * `touch()` mints a TouchInput on `touchXMin` 200 / `touchXMax` 3900 with both
 * flips clear, which is a generic XPT2046 and not this glass: the bench unit
 * reads X right-to-left, so an uncalibrated build lands every press at its
 * mirror. The numbers are the guided calibration recorded in the support matrix
 * for this exact board on 2026-09-14. Direction is a separate fact from range
 * and cannot be expressed as a descending one — `touchXMin` stays the smaller
 * value and `touchFlipX` carries the reversal.
 *
 * Only run 1b takes it. `cyd-custom` is link-only, so calibration cannot change
 * its result, and its recorded run 0 figures are keyed to hash 4c09d5cb35c2;
 * `cyd-run1` draws a read-only Clock layout that samples no touch at all. Both
 * are left byte-identical to what was measured.
 */
const cydTouch = () => node('panel-touch', 'TouchInput', {
  panelId: 'panel',
  touchXMin: 408, touchXMax: 3646, touchYMin: 331, touchYMax: 3674,
  touchFlipX: true, touchFlipY: false,
})
const cydCustomTelemetryNodes = [
  cydBoard({ reportTelemetry: true }), cydPanel({ displayId: 'cyd-screen' }), cydTouch(),
  node('juggle', 'Juggle'), cydStrip(),
]

/*
 * Run 2: the same rig again, built by the show controller instead.
 *
 * The bench keeps a figure per generator because the three allocate
 * differently, so this is deliberately 1b with one thing changed — same board,
 * panel, calibration, strip and screen design, and `isPatternShow` keys the
 * show generator on the PatternSlideshow rather than on anything about the
 * display. What it adds over 1b is pattern rendering and transitions, so the
 * delta between them is the generator and the show, not the screen.
 *
 * One difference is unavoidable and worth stating: the slideshow's `display`
 * output is wired into the panel, where 1b's panel had no source. A show with
 * a screen showing nothing is not a shape anyone builds, and the Pattern
 * Browser on that design is the widget with something to say here.
 */
/*
 * Two patterns, and a registry of its own.
 *
 * The shared `groups` above holds one group, which every other fixture uses
 * because a compile only has to reach the code. A *bench* fixture cannot: with
 * one pattern the slideshow never advances, so the generator emits no
 * transition arm at all and the board renders one frame forever — measuring
 * none of the pattern rendering and transitions this run exists to price. A
 * separate registry rather than extra keys on the shared one, so the existing
 * show and player fixtures keep the exact bytes their records are keyed to.
 *
 * Plasma and a Fire2012-style Fire rather than two SolidColors: a bench figure for "the
 * show generator" should include the per-frame cost of patterns someone would
 * actually put in a collection, and a solid fill costs nothing to render.
 */
const cydGroups = {
  'pattern-a': {
    nodes: [node('plasma', 'Plasma'), node('end-a', 'GroupOutput')],
    edges: [edge('plasma', 'frame', 'end-a', 'frame')],
  },
  'pattern-b': {
    nodes: [node('fire', 'Fire', { fireStyle: 'fire2012', palette: 'heat' }), node('end-b', 'GroupOutput')],
    edges: [edge('fire', 'frame', 'end-b', 'frame')],
  },
}
const cydShowNodes = [
  cydBoard({ reportTelemetry: true }), cydPanel({ displayId: 'cyd-screen' }), cydTouch(),
  node('collection', 'PatternCollection', { patternIds: ['pattern-a', 'pattern-b'] }),
  // Six seconds rather than the default twenty, so an hour's soak crosses
  // hundreds of transitions instead of a handful, and a 90-second capture sees
  // any at all.
  node('show', 'PatternSlideshow', { order: 'Sequential', minTime: 6, maxTime: 6, transitionSec: 1.5 }),
  cydStrip(),
]
const cydShowEdges = [
  edge('collection', 'patternset', 'show', 'patternset'),
  edge('show', 'frame', 'out', 'frame'),
  edge('show', 'display', 'panel', 'display'),
]

/*
 * A template's level control, which reports nothing until a finger moves it.
 *
 * Inserting LED Performance used to publish its Brightness slider's resting
 * value the moment the screen was wired, blacking the LEDs out; Minimal
 * Transport's Volume muted the player the same way. The fix gates each level
 * field on the widget's LVGL tap count, so these two carry exactly that: one
 * template per generator that can act on a level, each on the single Controls
 * wire the app draws for it, and each asserted below to emit the gate around
 * its field.
 */
const ledPerformanceDocument = applyDisplayTemplate(createDisplayDocument('led-screen', 240, 320), 'led-performance')
const minimalTransportDocument = applyDisplayTemplate(createDisplayDocument('player-screen', 240, 320), 'minimal-transport')
const templatePanel = (design: DisplayDocument) => panel('custom-tft', {
  displayId: design.displayId, widgetSources: displayWidgetSources(design),
})
const templateLedNodes = [board(), output(), templatePanel(ledPerformanceDocument), touch('custom-tft'), node('fill', 'SolidColor')]
const templateLedEdges = [
  edge('fill', 'frame', 'out', 'frame'),
  edge('out', 'display', 'custom-tft', 'display'),
  edge('custom-tft-touch', 'controls', 'out', 'controls'),
]
const templatePlayerNodes = [
  board(), output(), templatePanel(minimalTransportDocument), touch('custom-tft'),
  node('player', 'PatternMaster'), node('sd', 'SDCard'), node('amp', 'Amplifier'),
]
const templatePlayerEdges = [
  edge('player', 'frame', 'out', 'frame'),
  edge('player', 'display', 'custom-tft', 'display'),
  edge('custom-tft-touch', 'controls', 'player', 'controls'),
]
// Compile captions, Starts at and the untouched-level gate together on the
// classic ESP32. Keep the existing template fixtures unchanged for their hashes.
const captionLevelDocument = applyDisplayTemplate(createDisplayDocument('caption-level', 240, 320), 'led-performance')
for (const widget of captionLevelDocument.widgets) {
  if (widget.type === 'Slider' || widget.type === 'Numeric Readout') widget.properties.showLabel = true
}
const captionLevelNodes = [
  cydBoard(), cydStrip(), cydPanel({
    displayId: captionLevelDocument.displayId, widgetSources: displayWidgetSources(captionLevelDocument),
  }), touch('panel'), node('fill', 'SolidColor'),
]
const captionLevelEdges = [
  edge('fill', 'frame', 'out', 'frame'),
  edge('out', 'display', 'panel', 'display'),
  edge('panel-touch', 'controls', 'out', 'controls'),
]
for (const [name, graph, documents] of [
  ['template-led', { nodes: templateLedNodes, edges: templateLedEdges }, { 'led-screen': ledPerformanceDocument }],
  ['template-player', { nodes: templatePlayerNodes, edges: templatePlayerEdges }, { 'player-screen': minimalTransportDocument }],
  ['classic-caption-level', { nodes: captionLevelNodes, edges: captionLevelEdges }, { 'caption-level': captionLevelDocument }],
] as const) {
  try {
    assertWireable(graph.nodes, graph.edges, documents)
  } catch (error) {
    throw new Error(`${name}.ino is not a graph the editor can draw: ${error instanceof Error ? error.message : error}`)
  }
}

// DFR0665: one physical SPI header serves the panel, XPT2046 and card.
// Hidden separate-touch defaults deliberately differ from the real shared pins.
const iliPanel = (properties: Record<string, unknown> = {}) => panel('ili-panel', {
  partId: 'ili9341-xpt2046-touch-320x240', tftRotation: '90',
  touchSckPin: 18, touchMosiPin: 23, touchMisoPin: 19, ...properties,
})
const iliFixedNodes = [board(), output(), node('fill', 'SolidColor'), iliPanel({ tftLayout: 'Diagnostics' }), touch('ili-panel')]
const iliFixedEdges = [edge('fill', 'frame', 'out', 'frame')]
const iliVideoNodes = [
  ...iliFixedNodes.filter((entry) => entry.id !== 'fill'), node('sd', 'SDCard'),
  node('video', 'SDVideo', { clip: { id: 'spi-test', name: 'shared-spi', w: 8, h: 8, fps: 30, frames: 60 } }),
]
const iliVideoEdges = [edge('video', 'frame', 'out', 'frame')]
const iliLedDocument = applyDisplayTemplate(createDisplayDocument('ili-led', 320, 240), 'led-performance')
const iliPlayerDocument = applyDisplayTemplate(createDisplayDocument('ili-player', 320, 240), 'minimal-transport')
const iliDesignPanel = (design: DisplayDocument) => iliPanel({
  displayId: design.displayId, tftLayout: CUSTOM_DESIGN_LAYOUT, widgetSources: displayWidgetSources(design),
})
const iliCustomNodes = [board(), output(), node('fill', 'SolidColor'), iliDesignPanel(iliLedDocument), touch('ili-panel')]
const iliCustomEdges = [
  ...iliFixedEdges, edge('out', 'display', 'ili-panel', 'display'), edge('ili-panel-touch', 'controls', 'out', 'controls'),
]
const iliShowNodes = [
  board(), output(), iliDesignPanel(iliLedDocument), touch('ili-panel'),
  node('collection', 'PatternCollection', { patternIds: ['pattern'] }), node('show', 'PatternSlideshow'),
]
const iliShowEdges = [
  edge('collection', 'patternset', 'show', 'patternset'), edge('show', 'frame', 'out', 'frame'),
  edge('out', 'display', 'ili-panel', 'display'), edge('ili-panel-touch', 'controls', 'out', 'controls'),
]
const iliPlayerNodes = [
  board(), output(), iliDesignPanel(iliPlayerDocument), touch('ili-panel'),
  node('player', 'PatternMaster'), node('sd', 'SDCard'), node('amp', 'Amplifier'),
]
const iliPlayerEdges = [
  edge('player', 'frame', 'out', 'frame'), edge('player', 'display', 'ili-panel', 'display'),
  edge('ili-panel-touch', 'controls', 'player', 'controls'),
]
for (const [nodes, edges, design] of [
  [iliCustomNodes, iliCustomEdges, iliLedDocument],
  [iliShowNodes, iliShowEdges, iliLedDocument],
  [iliPlayerNodes, iliPlayerEdges, iliPlayerDocument],
] as const) {
  const documents = { [design.displayId]: design }
  assertWireable(nodes, edges, documents)
  const { errors } = findDisplayGeneratorIssues(nodes, edges, documents)
  if (errors.length) throw new Error(`ILI9341 fixture has invalid display wiring: ${errors.join('; ')}`)
}

/*
 * D-02 screens and widgets: a design with two screens, moved by a Go to
 * screen button and by the panel's wired Screen input, a Text Entry whose
 * typed text reaches a Text, a Chart filling at its interval and a Spectrum
 * following a microphone. A show analyses no live audio and refuses a
 * Spectrum, so its design leaves that widget out; it adds a second panel on
 * Show Status, which pictures the slideshow's pattern. Documents of their
 * own, so the widget indices the other fixtures name do not move.
 */
const screensDesign = (spectrum: boolean) => {
  let design = createDisplayDocument('screens', 240, 320)
  for (const type of ['Slider', 'Button', 'Text Entry', 'Text', 'Chart'] as const) design = addDisplayWidget(design, type)
  if (spectrum) design = addDisplayWidget(design, 'Spectrum')
  // A second Slider and a Dial on a log scale, appended so no index above
  // moves. Each sets the other, so both the reading and the position
  // conversions are compiled.
  for (const type of ['Slider', 'Dial'] as const) {
    design = addDisplayWidget(design, type)
    const widget = design.widgets.at(-1)!
    widget.properties = { ...widget.properties, scale: 'log', min: 0.1, max: 10, initial: 1 }
  }
  const more = addDisplayScreen(design, 'More')
  design = addDisplayWidget(more.document, 'Text', more.screenId!)
  const goes = design.widgets.find((entry) => entry.type === 'Button')!
  goes.properties = { ...goes.properties, goTo: more.screenId! }
  return design
}
const screensNormalDocument = screensDesign(true)
const screensShowDocument = screensDesign(false)
const screensParts = (design: DisplayDocument) => [
  board(), output(),
  panel('custom-tft', { displayId: 'screens', widgetSources: displayWidgetSources(design) }), touch('custom-tft'),
  math(), format(),
]
const screensWires = [
  // The slider picks the screen: 0 is the first, 1 is More.
  edge('custom-tft-touch', 'widget:slider:out', 'custom-tft', 'screen'),
  edge('custom-tft-touch', 'widget:text-entry:out', 'custom-tft', 'widget:text:value'),
  edge('custom-tft-touch', 'widget:slider:out', 'math', 'a'),
  edge('math', 'result', 'custom-tft', 'widget:chart:value'),
  edge('math', 'result', 'format', 'value'),
  edge('format', 'text', 'custom-tft', 'widget:text-2:value'),
  edge('custom-tft-touch', 'widget:slider-2:out', 'custom-tft', 'widget:dial:set'),
  edge('custom-tft-touch', 'widget:dial:out', 'custom-tft', 'widget:slider-2:set'),
]
const screensNormalNodes = [
  ...screensParts(screensNormalDocument), node('fill', 'SolidColor'),
  // I2S pins clear of the panel and the LED data pin.
  node('mic', 'MicInput', { i2sWs: 39, i2sSck: 40, i2sSd: 41 }), node('audio', 'Audio', { sourceId: 'mic' }),
]
const screensNormalEdges = [
  ...screensWires, edge('fill', 'frame', 'out', 'frame'),
  edge('audio', 'audio', 'custom-tft', 'widget:spectrum:value'),
]
const screensShowNodes = [
  ...screensParts(screensShowDocument),
  panel('status-tft', {
    tftLayout: 'Show Status', csPin: 16, dcPin: 17, resetPin: 18, backlightPin: 21, touchCsPin: 1, touchIrqPin: 2,
  }),
  node('collection', 'PatternCollection', { patternIds: ['pattern', 'pattern'] }), node('show', 'PatternSlideshow'),
]
const screensShowEdges = [
  ...screensWires,
  edge('collection', 'patternset', 'show', 'patternset'), edge('show', 'frame', 'out', 'frame'),
  edge('show', 'display', 'status-tft', 'display'),
]
for (const [name, nodes, edges, design] of [
  ['screens-normal', screensNormalNodes, screensNormalEdges, screensNormalDocument],
  ['screens-show', screensShowNodes, screensShowEdges, screensShowDocument],
] as const) {
  assertWireable(nodes, edges, { screens: design })
  const { errors } = findDisplayGeneratorIssues(nodes, edges, { screens: design }, groups)
  if (errors.length) throw new Error(`${name} has invalid display wiring: ${errors.join('; ')}`)
}

/*
 * A Pattern Browser reading the show's selection, so the name is printed
 * above its place in the collection ("2 of 5") by one bounded snprintf: the
 * line a compile can disagree with, since the other fixtures bind a Text to
 * the name and the Browser there reads from the graph.
 */
const browserDocument = (() => {
  const design = addDisplayWidget(createDisplayDocument('browser', 240, 320), 'Pattern Browser')
  const browser = design.widgets.find((entry) => entry.type === 'Pattern Browser')!
  browser.properties = { ...browser.properties, source: 'selection' }
  return design
})()
const browserNodes = [
  board(), output(),
  panel('custom-tft', { displayId: 'browser', widgetSources: displayWidgetSources(browserDocument) }),
  node('collection', 'PatternCollection', { patternIds: ['pattern', 'pattern'] }), node('show', 'PatternSlideshow'),
]
const browserEdges = [
  edge('collection', 'patternset', 'show', 'patternset'), edge('show', 'frame', 'out', 'frame'),
  edge('show', 'display', 'custom-tft', 'display'),
]

/*
 * An XPT2046 with its pen interrupt left unwired. The sheet is then read by
 * pressure (Z1 and Z2) before and after the median-of-three axis reads, which
 * every other fixture skips because each wires the IRQ.
 */
const noIrqDocument = addDisplayWidget(createDisplayDocument('no-irq', 240, 320), 'Slider')
const noIrqNodes = [
  board(), output(), node('fill', 'SolidColor'),
  panel('custom-tft', { displayId: 'no-irq', touchIrqPin: 255 }), touch('custom-tft'),
  controls('brightness'),
]
const noIrqEdges = [
  edge('fill', 'frame', 'out', 'frame'),
  // The slider has to reach something, or the glass is never read.
  edge('custom-tft-touch', 'widget:slider:out', 'controls', 'brightness'),
  edge('controls', 'controls', 'out', 'controls'),
]
for (const [name, nodes, edges, design] of [
  ['pattern-browser-show', browserNodes, browserEdges, browserDocument],
  ['xpt-no-irq', noIrqNodes, noIrqEdges, noIrqDocument],
] as const) {
  const documents = { [design.displayId]: design }
  assertWireable(nodes, edges, documents)
  const { errors } = findDisplayGeneratorIssues(nodes, edges, documents, groups)
  if (errors.length) throw new Error(`${name} has invalid display wiring: ${errors.join('; ')}`)
}

/** The ILI9341 test panel's controller; a fixture with none proves nothing. */
function iliController() {
  const controller = tftControllerForProps(iliPanel().data.properties)
  if (!controller) throw new Error('ili9341-calibration: the test panel has no TFT controller')
  return controller
}

export const sketches: Record<string, string> = {
  'screens-normal': generateCpp(screensNormalNodes, screensNormalEdges, {}, displayOptions({ screens: screensNormalDocument })),
  'screens-show': generateShowSketch(screensShowNodes, screensShowEdges, groups, {
    ...displayOptions({ screens: screensShowDocument }), patternNames: { show: ['Aurora Drift', 'Ember Cascade'] },
  }),
  'pattern-browser-show': generateShowSketch(browserNodes, browserEdges, groups, {
    ...displayOptions({ browser: browserDocument }), patternNames: { show: ['Aurora Drift', 'Ember Cascade'] },
  }),
  'xpt-no-irq': generateCpp(noIrqNodes, noIrqEdges, {}, displayOptions({ 'no-irq': noIrqDocument })),
  'ili9341-fixed': generateCpp(iliFixedNodes, iliFixedEdges),
  'ili9341-sd-video': generateCpp(iliVideoNodes, iliVideoEdges),
  'ili9341-custom': generateCpp(iliCustomNodes, iliCustomEdges, {}, displayOptions({ 'ili-led': iliLedDocument })),
  'ili9341-show': generateShowSketch(iliShowNodes, iliShowEdges, groups, displayOptions({ 'ili-led': iliLedDocument })),
  'ili9341-player': buildShowPlayer(iliPlayerNodes, iliPlayerEdges, groups, {
    ...displayOptions({ 'ili-player': iliPlayerDocument }), patternSet: ['pattern'],
    bakedAudio: false, genericPlayer: true, preferredTrack: '',
  }),
  'ili9341-calibration': generateTouchCalibrationSketch(touchCalibrationTargetFor(
    iliPanel().data.properties, iliController(), '90',
  )),
  normal: generateCpp(normalNodes, normalEdges, {}, clockOptions),
  show: generateShowSketch(showNodes, showEdges, groups, {
    ...showOptions,
    // Real names, so the table a bound pattern name turns on is compiled with
    // something in it rather than as the empty-collection reader.
    patternNames: { show: ['Aurora Drift', 'Ember Cascade'] },
  }),
  player: buildShowPlayer(playerNodes, playerEdges, groups, {
    ...playerOptions, patternSet: ['pattern'], bakedAudio: false, genericPlayer: true, preferredTrack: '',
  }),
  'isolated-tft': generateCpp([board(), fixedPanel(), rtc()], [edge('rtc', 'display', 'fixed-tft', 'display')]),
  headless: generateShowSketch(
    [board(), output(), node('button', 'ButtonBank', { buttons: singleButtonRow(2) }), controls('patternNext'),
      node('collection', 'PatternCollection', { patternIds: ['pattern', 'pattern'] }), node('show', 'PatternSlideshow')],
    [edge('button', FIRST_BUTTON_HANDLE, 'controls', 'patternNext'), edge('controls', 'controls', 'show', 'controls'),
      edge('collection', 'patternset', 'show', 'patternset'), edge('show', 'frame', 'out', 'frame')],
    groups,
  ),
  disabled: generateCpp(
    [board(), output(), panel('custom-tft', { enabled: false, displayId: 'screen' }), node('fill', 'SolidColor')],
    [edge('fill', 'frame', 'out', 'frame')], {}, options,
  ),
  'multi-panel': generateCpp(
    [board(), output(), panel('custom-tft', { displayId: 'screen' }),
      panel('deck-tft', { displayId: 'deck', csPin: 16, dcPin: 17, resetPin: 18, backlightPin: 21 }),
      node('fill', 'SolidColor')],
    [edge('fill', 'frame', 'out', 'frame')], {}, multiOptions,
  ),
  // Two glasses, one drawing. Each panel keeps its own screen symbols; the
  // image table is emitted once under the document id.
  'shared-design': generateCpp(
    [board(), output(), panel('custom-tft', { displayId: 'screen' }), touch('custom-tft'),
      panel('deck-tft', {
        displayId: 'screen',
        csPin: 16, dcPin: 17, resetPin: 18, backlightPin: 21,
        touchCsPin: 15, touchIrqPin: 2,
      }), touch('deck-tft'),
      node('fill', 'SolidColor')],
    [edge('fill', 'frame', 'out', 'frame')], {}, options,
  ),
  'part-families': generateCpp(
    [board(), output(), rtc(), node('fill', 'SolidColor'), ...partNodes],
    [edge('fill', 'frame', 'out', 'frame'), ...partNodes.map((entry) => edge('rtc', 'display', entry.id, 'display'))],
  ),
  'part-families-i2c': generateCpp(
    [board(), output(), rtc(), node('fill', 'SolidColor'), ...altPartNodes],
    [edge('fill', 'frame', 'out', 'frame'), ...altPartNodes.map((entry) => edge('rtc', 'display', entry.id, 'display'))],
  ),
  'part-parallel': generateCpp(
    [board(), output(), rtc(), node('fill', 'SolidColor'), ...parallelNodes],
    [
      edge('fill', 'frame', 'out', 'frame'),
      edge('rtc', 'display', 'tft-xc4630', 'display'),
      // The sheet has to reach something, or the panel compiles and the read
      // is never emitted - which is the half of this part worth proving.
      edge('tft-xc4630-touch', 'controls', 'out', 'controls'),
    ],
  ),
  telemetry: generateCpp(telemetryNodes, normalEdges, {}, clockOptions),
  'classic-esp32-fixed': generateCpp(classicNodes, classicEdges),
  'cyd-custom': generateCpp(cydCustomNodes, cydCustomEdges, {}, displayOptions({ 'cyd-screen': cydCustomDocument }) as never),
  'cyd-run1': generateCpp(cydRun1Nodes, cydRun1Edges),
  'cyd-custom-telemetry': generateCpp(cydCustomTelemetryNodes, cydCustomEdges, {}, displayOptions({ 'cyd-screen': cydCustomDocument }) as never),
  'cyd-run2': generateShowSketch(cydShowNodes, cydShowEdges, cydGroups, {
    ...displayOptions({ 'cyd-screen': cydCustomDocument }),
    patternNames: { show: ['Aurora Drift', 'Ember Wash'] },
  } as never),
  'template-led': generateCpp(templateLedNodes, templateLedEdges, {}, displayOptions({ 'led-screen': ledPerformanceDocument }) as never),
  'template-player': buildShowPlayer(templatePlayerNodes, templatePlayerEdges, groups, {
    ...displayOptions({ 'player-screen': minimalTransportDocument }), patternSet: ['pattern'], bakedAudio: false, genericPlayer: true, preferredTrack: '',
  } as never),
  'classic-caption-level': generateCpp(captionLevelNodes, captionLevelEdges, {}, displayOptions({ 'caption-level': captionLevelDocument })),
}

/*
 * A fixture wiring two parts to one pin is not a compile subject, it is a
 * mistake waiting to be blamed on the toolchain. These pins are hand-picked so
 * that modules can deliberately share a bus, which the allocator would not do
 * — so check them the way the app checks a user's graph.
 */
const fixtureGraphs: Record<string, { nodes: StudioNode[]; edges: StudioEdge[] }> = {
  'screens-normal': { nodes: screensNormalNodes, edges: screensNormalEdges },
  'screens-show': { nodes: screensShowNodes, edges: screensShowEdges },
  'pattern-browser-show': { nodes: browserNodes, edges: browserEdges },
  'xpt-no-irq': { nodes: noIrqNodes, edges: noIrqEdges },
  'ili9341-fixed': { nodes: iliFixedNodes, edges: iliFixedEdges },
  'ili9341-sd-video': { nodes: iliVideoNodes, edges: iliVideoEdges },
  'ili9341-custom': { nodes: iliCustomNodes, edges: iliCustomEdges },
  'ili9341-show': { nodes: iliShowNodes, edges: iliShowEdges },
  'ili9341-player': { nodes: iliPlayerNodes, edges: iliPlayerEdges },
  normal: { nodes: normalNodes, edges: normalEdges },
  show: { nodes: showNodes, edges: showEdges },
  player: { nodes: playerNodes, edges: playerEdges },
  'shared-design': {
    nodes: [board(), output(), panel('custom-tft', { displayId: 'screen' }), touch('custom-tft'),
      panel('deck-tft', {
        displayId: 'screen',
        csPin: 16, dcPin: 17, resetPin: 18, backlightPin: 21,
        touchCsPin: 15, touchIrqPin: 2,
      }), touch('deck-tft'), node('fill', 'SolidColor')],
    edges: [edge('fill', 'frame', 'out', 'frame')],
  },
  'part-families': { nodes: [board(), output(), rtc(), ...partNodes], edges: [] },
  'part-families-i2c': { nodes: [board(), output(), rtc(), ...altPartNodes], edges: [] },
  'part-parallel': { nodes: [board(), output(), rtc(), ...parallelNodes], edges: [] },
  telemetry: { nodes: telemetryNodes, edges: normalEdges },
  'classic-esp32-fixed': { nodes: classicNodes, edges: classicEdges },
  'cyd-custom': { nodes: cydCustomNodes, edges: cydCustomEdges },
  'cyd-run1': { nodes: cydRun1Nodes, edges: cydRun1Edges },
  'cyd-custom-telemetry': { nodes: cydCustomTelemetryNodes, edges: cydCustomEdges },
  'cyd-run2': { nodes: cydShowNodes, edges: cydShowEdges },
  'template-led': { nodes: templateLedNodes, edges: templateLedEdges },
  'template-player': { nodes: templatePlayerNodes, edges: templatePlayerEdges },
  'classic-caption-level': { nodes: captionLevelNodes, edges: captionLevelEdges },
}
for (const [name, graph] of Object.entries(fixtureGraphs)) {
  const conflicts = findPinConflicts(graph.nodes)
  if (conflicts.length > 0) throw new Error(`${name}.ino fixture has pin conflicts: ${conflicts.join('; ')}`)
}

/*
 * Every module a user can actually choose is compiled somewhere.
 *
 * Derived from the catalogue rather than restated, for the same reason
 * `displayPartCoverage.test.ts` derives its cases: a display imported tomorrow
 * should fail here until it has been compiled once, instead of quietly staying
 * outside the matrix — which is exactly what happened to the generic four-pin
 * SSD1306. `CATALOGUE_ONLY` comes from the catalogue itself, so that a
 * *newly* unoffered part is still a failure rather than a silent skip.
 */
const CATALOGUE_ONLY = CATALOGUE_ONLY_DISPLAY_PART_IDS
const fixtureNodes = [...partNodes, ...altPartNodes, ...parallelNodes, ...common, fixedPanel(), ...playerNodes, ...iliFixedNodes]
const compiledParts = new Set(fixtureNodes.map((entry) => String(entry.data.properties.partId ?? '')))
const offeredParts = new Set(['InfoDisplay', 'TransportDisplay', 'SegmentDisplay']
  .flatMap((nodeType) => partOptionsFor(nodeType).map((option) => option.id)))
for (const entry of catalogueDisplays()) {
  if (CATALOGUE_ONLY.includes(entry.partId)) {
    if (offeredParts.has(entry.partId)) {
      throw new Error(`${entry.partId} is offered in a part menu but exempted from the compile matrix`)
    }
    continue
  }
  if (!offeredParts.has(entry.partId)) {
    throw new Error(`${entry.partId} is catalogued but offered by no part menu; name it in CATALOGUE_ONLY or offer it`)
  }
  if (!compiledParts.has(entry.partId)) {
    throw new Error(`${entry.partId} is offered to users but compiled by no fixture`)
  }
}

/*
 * A shared-host digitiser reads with no SPI pins of its own (255). Where every
 * call in a sketch passes the same IRQ, SCK and rotation, the firmware pruning
 * pass folds those three parameters into the helper, since each decides a
 * branch, so the call carries CS, MOSI and MISO and then the calibration; the
 * calibration sketch, which reads at several rotations, keeps the full form.
 */
const sharedTouchRead = '_xptPoint(6, 255, 255, 200,'

export const requiredSymbols: Record<string, readonly string[]> = {
  // The wired Screen input, the keyboard and its typed text, the Chart and,
  // in the normal sketch, the Spectrum reading the sketch's 32-bin array.
  'screens-normal': ['float _cdScreenValue = (float)(n_custom_tft_touch_widget_slider_out);', 'lv_screen_load(_cdScreens_screens[_cdScreenIndex]);',
    'lv_keyboard_create(', '_cdSetText(_cd_screens[3], n_custom_tft_touch_widget_text_entry_out)',
    '_cdChartSample(_cd_screens[4], ', '_cdSpectrumSample(_cd_screens[5], _audioSpectrum, 16);',
    '_rsLogValue(', '_rsLogPosition('],
  // The same in a show, beside Show Status picturing the running pattern.
  'screens-show': ['float _cdScreenValue = (float)(n_custom_tft_touch_widget_slider_out);', 'lv_screen_load(_cdScreens_screens[_cdScreenIndex]);',
    'lv_keyboard_create(', '_cdSetText(_cd_screens[3], n_custom_tft_touch_widget_text_entry_out)',
    '_cdChartSample(_cd_screens[4], ', '_tftPicture(_tft_status_tft, ', '_rsLogValue(', '_rsLogPosition('],
  // The name over its place, clipped to the name's bytes and printed once.
  'pattern-browser-show': ['_patNameStr_show(_sel_show.active)', 'long _cdCount = lroundf((float)(',
    '"%.40s\\n%ld of %ld"', '"No patterns" "\\n" "0 of 0"'],
  // Pressure before and after a median-of-three read, with no IRQ to wait on.
  'xpt-no-irq': ['#define XPT_Z_MIN 400', 'static bool _xptPressed(', '_xptMedian3('],
  'ili9341-fixed': [sharedTouchRead, '_spiBusBegin(12, 13, 11);', '_tftBegin(_tft_ili_panel'],
  'ili9341-sd-video': ['_spiBusBegin(SDV_SCK, SDV_MISO, SDV_MOSI);', sharedTouchRead],
  'ili9341-custom': ['lv_display_create(320, 240)', sharedTouchRead, '_spiBusBegin(12, 13, 11);'],
  'ili9341-show': ['lv_display_create(320, 240)', sharedTouchRead, '_spiBusBegin(12, 13, 11);'],
  'ili9341-player': ['lv_display_create(320, 240)', sharedTouchRead, '_spiBusBegin(SD_SCK, SD_MISO, SD_MOSI);'],
  'ili9341-calibration': ['_xptPoint(6, 5, 255, 255, 255,', '_spiBusBegin(12, 13, 11);'],
  // The last four of each generator's list are the binding path: a string read
  // through that build's own table, a `set` role, a float, and — where the build
  // has one — the flash table the reading needs. They are named per generator
  // because what a build can answer is a fact about the generator.
  normal: ['lv_display_set_default(_cdDisp_custom_tft)', 'n_custom_tft_touch_widget_slider_out', '_cdSetText(_cd_screen[4]', '_tftClockValid_fixed_tft',
    '_cdSetText(_cd_screen[13], _rtcClockText(', '_cdFitText(_cd_screen[13].object', '_cdSetChecked(_cd_screen[2], (bool)((n_rtc_dateTime).valid))', 'float _cdReading = (float)(((float)(n_rtc_dateTime).second));', '_cdSetInteger(_cd_screen[8], _cdScaled(_cdReading, '],
  show: ['lv_display_set_default(_cdDisp_custom_tft)', '_pcE_controls_patternNext.update', '_selUpdate(_sel_show', '_tftNameActive_fixed_tft',
    // Master Speed takes its knob on its own Speed input, for the next pass.
    '_showAnimSpeed = isfinite(n_math_result) ? constrain(n_math_result, 0.0f, 4.0f) : 1.0f;',
    // Show Status pictures the LEDs: the show's own canvas, streamed live.
    'static void _tftPicture(', '_tftPicture(_tft_fixed_tft, ',
    '_cdSetText(_cd_screen[13], _patNameStr_show(_sel_show.active))', '_cdFitText(_cd_screen[13].object', 'static char _patNameStr_show_buf['],
  player: ['lv_display_set_default(_cdDisp_custom_tft)', 'char n_song_title[64]', '_cdSetText(_cd_screen[4], n_song_title)', 'audio.loop();',
    // Now Playing pictures the player's LED canvas, on the bus the card uses.
    'static void _tftPicture(', '_tftPicture(_tft_np_tft, ',
    '_cdSetText(_cd_screen[13], songTitle)', '_cdSetChecked(_cd_screen[2], (bool)(songPlaying()))'],
  'isolated-tft': ['_tftClockValid_fixed_tft', '_tftPaint(_tft_fixed_tft'],
  headless: ['_pcE_controls_patternNext.update', '_selUpdate(_sel_show'],
  // Off is a constant here, so the latch folds away: the backlight is held
  // low and nothing reads the glass (checked below).
  disabled: ['lv_display_create(240, 320)', 'if (_cdPanel_custom_tft.bl != 255) digitalWrite(_cdPanel_custom_tft.bl, LOW);'],
  'multi-panel': ['_cdScreen_screen = lv_obj_create', '_cdScreen_deck = lv_obj_create', '_cdDisp_custom_tft', '_cdDisp_deck_tft'],
  'shared-design': [
    '_cdScreen_custom_tft = lv_obj_create', '_cdScreen_deck_tft = lv_obj_create',
    '_cdDisp_custom_tft', '_cdDisp_deck_tft',
    'static const lv_image_dsc_t _cdAsset_screen_0',
    // Each glass samples its own runtime array. Nothing reads these toggles,
    // so the samples are kept only for the touch they clear.
    '_cdBoolOutput(_cd_custom_tft[',
    '_cdBoolOutput(_cd_deck_tft[',
  ],
  'part-families': ['SEG_KIND_TM1637', 'SEG_KIND_MAX7219', '_oledBeginSpi', '_oledBeginI2c', '_tftPaint'],
  'part-families-i2c': ['_oledBeginI2c', '#include <Wire.h>'],
  telemetry: ['void _telReport() {', 'FLS_STAT uptime=', '_telTouchPress();', 'drawbuf=',
    'Serial.begin(115200)'],
  'classic-esp32-fixed': ['_tftClockValid_classic_tft', '_oledBeginI2c', 'SEG_KIND_TM1637'],
  'classic-caption-level': [
    'lv_label_set_text(_cdCaption_caption_level_1, "Brightness")',
    'lv_label_set_text(_cdCaption_caption_level_5, "Frame rate")',
    '_cd_caption_level[1].floatValue = 1.0f;',
    'lv_slider_set_value(_cd_caption_level[1].object, 10000, LV_ANIM_OFF)',
  ],
}

// Every missing symbol at once, so one stale expectation does not hide the next.
const missingSymbols = Object.entries(requiredSymbols).flatMap(([name, symbols]) => symbols
  .filter((symbol) => !sketches[name].includes(symbol))
  .map((symbol) => `${name}.ino is missing required binding symbol: ${symbol}`))
if (missingSymbols.length) throw new Error(missingSymbols.join('\n'))
if (sketches.disabled.includes('lv_indev_read(')) throw new Error('disabled.ino reads the glass of a panel that is off')
// The pressure is read before and after the axes: the definition and two calls.
if ((sketches['xpt-no-irq'].match(/_xptPressed\(/g) ?? []).length < 3) {
  throw new Error('xpt-no-irq.ino does not check the pressure around its read')
}
// The unwired IRQ pin is never set up as an input.
if (/pinMode\(255,/.test(sketches['xpt-no-irq'])) throw new Error('xpt-no-irq.ino sets up the unwired pen interrupt')
if (sketches.headless.includes('#include <lvgl.h>')) throw new Error('headless.ino unexpectedly includes LVGL')
if (sketches['shared-design'].includes('_cdScreen_screen')) {
  throw new Error('shared-design.ino keyed a shared screen by the document id')
}
const sharedAssetDefs = sketches['shared-design'].match(/static const lv_image_dsc_t _cdAsset_screen_0 =/g) ?? []
if (sharedAssetDefs.length !== 1) {
  throw new Error(`shared-design.ino emitted the shared image table ${sharedAssetDefs.length} times`)
}
for (const [name, field] of [['template-led', 'Brightness'], ['template-player', 'Volume'], ['classic-caption-level', 'Brightness']] as const) {
  // The field is set only inside `if (<taps> > 0) {`, never at rest.
  const gated = new RegExp(String.raw`if \(([^
]*) > 0\) \{
\s*\S+\.has${field} = true;`)
  if (!gated.test(sketches[name])) throw new Error(`${name}.ino sets ${field} without waiting for a touch`)
}
