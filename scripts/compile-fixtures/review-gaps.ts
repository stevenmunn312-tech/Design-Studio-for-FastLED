/**
 * Generate the sketches the 2026-11-26 firmware review found no compile leg
 * for: code a board could be sent that nothing had ever built.
 *
 * - `chipsets-*`: every LED chipset form `fastledSetupCpp` writes that the
 *   other fixtures leave at WS2812B: an RGBW tail, the 16-bit and RGBCW
 *   parts, a clocked part with a data rate, and the same lines after the
 *   Board's LED driver has rebuilt them.
 * - `stream-receiver-*`: the Live Stream receiver, on a board of each kind of
 *   serial link it is offered on, and once with a fixed display.
 * - `hub75-s3`: the HUB75 library's ESP32-S3 branch.
 * - `line-in-s3`: the PCM1802 line input adapter.
 * - `sd-pin-probe`: the onboard-card pin probe.
 * - `show-i2c-pico`: a show with an I2C sensor on a board whose `Wire.begin`
 *   takes no pins. It failed to build before the review.
 * - `stream-receiver-displays`, `wiring-test-displays`, `wiring-test-vu`: the
 *   standalone sketches with the project's displays and VU rails.
 * - `vu-normal`, `vu-show`: the Stereo VU meter outside the SD player.
 * - `player-bluetooth`, `player-radio`: the two streaming players.
 * - `formula-beat-*`: a formula's beat and trig shims, on an AVR and an ESP32.
 * - `vu-clocked`, `wiring-test-vu-clocked`: Stereo VU rails on a clocked
 *   chipset, in a normal sketch and in the wiring test.
 * - `link-waiting-displays`: a segment module and an SPI TFT on a second
 *   board, fed over a board link, so each carries its link-lost screen.
 * - `text-font-imported-*`: Text in imported fonts, on an AVR and an ESP32: a
 *   wired Text in a 16-row font (a `uint16_t` glyph table, and `1 << 15` in
 *   an AVR's 16-bit int) over a typed Text in an 8-row one.
 * - `clock-font-imported-uno`: Clock Display's PROGMEM glyph tables, read
 *   inside a lambda, in a 16-row imported font on an AVR.
 * - `fonts-progmem-*`: all three PROGMEM font reads in one sketch, on each
 *   other core family: megaAVR, ESP8266, Teensy 4, STM32, RP2040, Renesas,
 *   SAMD21, SAMD51, ESP32-S3 and the RISC-V ESP32-C6.
 *
 * Every graph is checked by the deploy gate for its board before it is
 * written, and the manifest names the board each one builds on.
 */
import { createHash } from 'node:crypto'
import { mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { generateCpp } from '../../src/codegen/cppGenerator'
import { generateShowSketch } from '../../src/codegen/showGenerator'
import { generateStreamReceiverSketch } from '../../src/codegen/sketches/streamReceiverGenerator'
import { generateWiringDiagnosticSketch } from '../../src/codegen/sketches/wiringDiagnosticGenerator'
import { buildShowPlayer } from '../../src/utils/showUpload'
import { CYD_SD_CANDIDATES, generateSdPinProbeSketch } from '../../src/codegen/sketches/sdPinProbeSketch'
import type { GroupRegistry } from '../../src/state/graphEvaluator'
import { NODE_LIBRARY, libraryDefaults } from '../../src/state/nodeLibrary'
import type { StudioEdge, StudioNode } from '../../src/state/graphStore'
import { boardPartition, findCrossBoardIssues } from '../../src/build/boardPartition'
import { TEXT_FONTS } from '../../src/nodes/shared/font'
import { asCustomFont, customFontKey } from '../../src/nodes/shared/customFont'
import { useBoardLinkKeyStore } from '../../src/state/peripherals/boardLinkKey'
import { findBoardPinCompatibility, findDeployBlockingErrors, findPinConflicts } from '../../src/utils/validateGraph'

function node(id: string, nodeType: string, properties: Record<string, unknown> = {}): StudioNode {
  // A group's own output is not a library node.
  const definition = nodeType === 'GroupOutput'
    ? { label: 'Group Output', category: 'composite', inputs: [{ id: 'frame', label: 'Frame', dataType: 'frame' }], outputs: [] }
    : NODE_LIBRARY.find((entry) => entry.type === nodeType)
  if (!definition) throw new Error(`no node type ${nodeType}`)
  return {
    id, type: 'studioNode', position: { x: 0, y: 0 },
    data: {
      label: definition.label, nodeType, category: definition.category,
      properties: { ...libraryDefaults(nodeType), ...properties },
      inputs: definition.inputs, outputs: definition.outputs,
    },
  } as StudioNode
}

const edge = (source: string, sourceHandle: string, target: string, targetHandle: string): StudioEdge =>
  ({ id: `${source}-${sourceHandle}-${target}-${targetHandle}`, source, sourceHandle, target, targetHandle }) as StudioEdge

const CLASSIC = 'esp32:esp32:esp32'
const S3 = 'esp32:esp32:esp32s3'
const C6 = 'esp32:esp32:esp32c6'
const UNO = 'arduino:avr:uno'
const D1_MINI = 'esp8266:esp8266:d1_mini'
const PICO_W = 'rp2040:rp2040:rpipicow'
const R4_WIFI = 'arduino:renesas_uno:unor4wifi'

const board = (profileId: string, properties: Record<string, unknown> = {}) => node('board', 'Board', { profileId, ...properties })

interface Fixture { fqbn: string; source: string }
const fixtures: Record<string, Fixture> = {}

/** Refuse a graph the app would refuse: a fixture nobody could build proves nothing. */
function checked(name: string, fqbn: string, nodes: StudioNode[], edges: StudioEdge[], groups: GroupRegistry = {}): void {
  const errors = [
    ...findPinConflicts(nodes, edges),
    ...findDeployBlockingErrors(nodes, edges, fqbn, undefined, groups),
    ...findBoardPinCompatibility(nodes, fqbn).errors,
  ]
  if (errors.length > 0) throw new Error(`${name}: the deploy gate refuses it: ${[...new Set(errors)].join('; ')}`)
}

// ── LED chipsets ────────────────────────────────────────────────────────────
interface Strip { chipset: string; pin: number; clock?: number; rate?: number }

function chipsets(name: string, fqbn: string, boardNode: StudioNode, strips: Strip[]): void {
  const outputs = strips.map((strip, index) => node(`o${index}`, 'MatrixOutput', {
    form: 'strip', ledCount: 8, dataPin: strip.pin, chipset: strip.chipset, colorOrder: 'GRB',
    ...(strip.clock !== undefined ? { clockPin: strip.clock } : {}),
    ...(strip.rate !== undefined ? { dataRateMhz: strip.rate } : {}),
  }))
  const nodes = [boardNode, node('fill', 'SolidColor', { r: 255, g: 80, b: 0 }), ...outputs]
  const edges = outputs.map((output) => edge('fill', 'frame', output.id, 'frame'))
  checked(name, fqbn, nodes, edges)
  fixtures[name] = { fqbn, source: generateCpp(nodes, edges) }
}

chipsets('chipsets-esp32', CLASSIC, board('esp32-generic-devkit-38pin'), [
  { chipset: 'SK6812-RGBW', pin: 4 }, { chipset: 'WS2816', pin: 13 }, { chipset: 'SM16824E', pin: 14 },
  { chipset: 'NEOPIXEL', pin: 16 }, { chipset: 'WS2815', pin: 17 },
  { chipset: 'APA102', pin: 23, clock: 18, rate: 12 }, { chipset: 'HD108', pin: 25, clock: 26, rate: 40 },
])
// The APA102 family's other parts. HD107 at its default states its rate.
chipsets('chipsets-apa102-family-esp32', CLASSIC, board('esp32-generic-devkit-38pin'), [
  { chipset: 'HD107', pin: 23, clock: 18 }, { chipset: 'HD107HD', pin: 25, clock: 26, rate: 40 },
  { chipset: 'SK9822', pin: 27, clock: 14 }, { chipset: 'SK9822HD', pin: 32, clock: 33, rate: 24 },
])
chipsets('chipsets-uno', UNO, board('arduino-uno-r3-dip'), [
  { chipset: 'SK6812-RGBW', pin: 2 }, { chipset: 'WS2816', pin: 3 }, { chipset: 'SM16824E', pin: 4 },
  { chipset: 'APA102', pin: 11, clock: 13, rate: 24 }, { chipset: 'HD108', pin: 5, clock: 6, rate: 40 },
])
// Through the Board's LED driver, which rebuilds each clockless line as a channel.
chipsets('chipsets-c6-rmt', C6, board('esp32-c6-devkitc-1', { ledDriver: 'RMT' }), [
  { chipset: 'SK6812-RGBW', pin: 4 }, { chipset: 'WS2811', pin: 5 }, { chipset: 'NEOPIXEL', pin: 6 },
  { chipset: 'SM16824E', pin: 7 }, { chipset: 'WS2816', pin: 10 },
])

// The chipsets added for 12 V and 24 V strips: plain `addLeds`, then through the Board's LED
// driver, which rebuilds every one but WS2814 (its controller sends four channels itself).
chipsets('chipsets-rails-esp32', CLASSIC, board('esp32-generic-devkit-38pin'), [
  { chipset: 'WS2813', pin: 4 }, { chipset: 'WS2814', pin: 13 }, { chipset: 'WS2818', pin: 14 },
  { chipset: 'UCS1903B', pin: 16 }, { chipset: 'UCS2903', pin: 17 },
  { chipset: 'SK6822', pin: 18 }, { chipset: 'APA106', pin: 19 },
])
chipsets('chipsets-rails-c6-rmt', C6, board('esp32-c6-devkitc-1', { ledDriver: 'RMT' }), [
  { chipset: 'WS2813', pin: 4 }, { chipset: 'WS2814', pin: 5 }, { chipset: 'WS2818', pin: 6 },
  { chipset: 'UCS1903B', pin: 7 }, { chipset: 'UCS2903', pin: 10 },
  { chipset: 'SK6822', pin: 11 }, { chipset: 'APA106', pin: 18 },
])

// ── Live Stream receiver ────────────────────────────────────────────────────
for (const [name, fqbn, profileId, pin] of [
  ['stream-receiver-s3', S3, 'espressif-esp32-s3-devkitc-1', 5],
  ['stream-receiver-esp8266', D1_MINI, 'esp8266-lolin-d1-mini', 4],
  // A 16 MHz AVR: its own baud rate (1,000,000), since it cannot make 921600.
  ['stream-receiver-uno', UNO, 'arduino-uno-r3-dip', 6],
] as const) {
  const small = fqbn === UNO
  const nodes = [board(profileId), node('out', 'MatrixOutput', {
    form: 'matrix', width: small ? 8 : 16, height: small ? 8 : 16, dataPin: pin, serpentine: true,
  })]
  const source = generateStreamReceiverSketch(nodes, 'out')
  if (!source) throw new Error(`${name}: no receiver sketch`)
  fixtures[name] = { fqbn, source }
}

// With a fixed display, on an ArduinoCore-API board: the display's layout
// calls `max`, which is ambiguous there beside FastLED's unless qualified.
// It failed to build before the second review pass.
{
  const nodes = [board('arduino-uno-r4-wifi'),
    node('out', 'MatrixOutput', { form: 'matrix', width: 8, height: 8, dataPin: 6 }),
    node('oled', 'InfoDisplay', { partId: 'sh1106-oled-128x64-i2c' })]
  const source = generateStreamReceiverSketch(nodes, 'out')
  if (!source) throw new Error('stream-receiver-r4-oled: no receiver sketch')
  fixtures['stream-receiver-r4-oled'] = { fqbn: R4_WIFI, source }
}

// ── HUB75 on the S3 ─────────────────────────────────────────────────────────
{
  const nodes = [board('espressif-esp32-s3-devkitc-1'), node('rtc', 'RTCInput', { timeSource: 'Compile Time' }),
    node('text', 'Text', { text: 'BIG', size: 2, y: 0.25 }),
    node('clock', 'ClockDisplay', { displayMode: 'Digital HH:MM', size: 2, y: 0.75 }),
    node('out', 'MatrixOutput', { form: 'hub75', width: 64, height: 32 })]
  const edges = [edge('text', 'frame', 'clock', 'base'), edge('rtc', 'dateTime', 'clock', 'dateTime'), edge('clock', 'frame', 'out', 'frame')]
  checked('hub75-s3', S3, nodes, edges)
  fixtures['hub75-s3'] = { fqbn: S3, source: generateCpp(nodes, edges) }
}

// ── PCM1802 line input ──────────────────────────────────────────────────────
{
  const nodes = [board('generic-esp32-s3-n16r8-44pin-dual-usbc'),
    node('out', 'MatrixOutput', { width: 8, height: 8, dataPin: 4 }),
    node('line', 'LineInput', { i2sMclk: 14, i2sBclk: 15, i2sLrclk: 16, i2sDout: 17 }),
    node('pulse', 'BassPulse'), node('audio', 'Audio', { sourceId: 'line' })]
  const edges = [edge('audio', 'audio', 'pulse', 'audio'), edge('pulse', 'frame', 'out', 'frame')]
  checked('line-in-s3', S3, nodes, edges)
  fixtures['line-in-s3'] = { fqbn: S3, source: generateCpp(nodes, edges) }
}

// ── SD pin probe ────────────────────────────────────────────────────────────
// No graph: the probe is built from its candidate pin sets alone.
fixtures['sd-pin-probe'] = { fqbn: CLASSIC, source: generateSdPinProbeSketch({ candidates: CYD_SD_CANDIDATES, deselectPins: [15, 33] }) }

// ── A show with an I2C sensor, on a board whose Wire.begin takes no pins ────
{
  const groups = {
    pattern: {
      nodes: [node('fill', 'SolidColor'), node('end', 'GroupOutput')],
      edges: [edge('fill', 'frame', 'end', 'frame')],
    },
  } as unknown as GroupRegistry
  const out = node('out', 'MatrixOutput', { width: 8, height: 8, dataPin: 2 })
  out.data.exposedInputs = ['brightness']
  const nodes = [board('raspberry-pi-pico-w'),
    node('env', 'EnvironmentInput', { partId: 'adafruit-bme280-environment-sensor', sdaPin: 4, sclPin: 5, i2cAddress: '0x77' }),
    node('map', 'MapRange', { inMin: 0, inMax: 100, outMin: 0.1, outMax: 1, clamp: true }),
    node('control-map', 'ControlMap', { controls: ['brightness'] }),
    node('collection', 'PatternCollection', { patternIds: ['pattern'] }),
    node('show', 'PatternSlideshow'), out]
  const edges = [edge('env', 'humidity', 'map', 'value'), edge('map', 'result', 'control-map', 'brightness'),
    edge('control-map', 'controls', 'show', 'controls'), edge('collection', 'patternset', 'show', 'patternset'),
    edge('show', 'frame', 'out', 'frame')]
  checked('show-i2c-pico', PICO_W, nodes, edges, groups)
  fixtures['show-i2c-pico'] = { fqbn: PICO_W, source: generateShowSketch(nodes, edges, groups) }
}

// ── Standalone sketches with every fixed display ───────────────────────────
// The receiver and the wiring test carry the project's displays (a waiting
// screen each). Nothing built them with one before the second review pass.
{
  const nodes = [board('esp32-generic-devkit-38pin'),
    node('out', 'MatrixOutput', { form: 'matrix', width: 8, height: 8, dataPin: 4 }),
    node('oled', 'InfoDisplay', { partId: 'sh1106-oled-128x64-i2c', sdaPin: 21, sclPin: 22 }),
    node('seg', 'SegmentDisplay', { partId: 'tm1637-4digit-display', clkPin: 25, dioPin: 26 }),
    node('tft', 'TransportDisplay', {
      partId: 'st7789-tft-240x240', tftLayout: 'Now Playing', sckPin: 18, mosiPin: 23, misoPin: 19,
      csPin: 15, dcPin: 27, resetPin: 17, backlightPin: 32,
    })]
  const receiver = generateStreamReceiverSketch(nodes, 'out')
  const wiringTest = generateWiringDiagnosticSketch(nodes, 'out')
  if (!receiver || !wiringTest) throw new Error('displays-esp32: no standalone sketch')
  fixtures['stream-receiver-displays'] = { fqbn: CLASSIC, source: receiver }
  fixtures['wiring-test-displays'] = { fqbn: CLASSIC, source: wiringTest }
}

// ── Stereo VU rails ─────────────────────────────────────────────────────────
// Only the SD player built the meter before: not a normal sketch, a show, or
// the wiring test that lights each rail.
{
  const meter = () => node('vu', 'StereoVuMeter', {
    targetOutputId: 'out', leftLedCount: 24, rightLedCount: 24, leftDataPin: 16, rightDataPin: 17,
    chipset: 'WS2812B', colorOrder: 'GRB',
  })
  const mic = () => [node('mic', 'MicInput', { i2sSck: 26, i2sWs: 25, i2sSd: 33 }), node('audio', 'Audio', { sourceId: 'mic' })]
  const out = () => node('out', 'MatrixOutput', { form: 'matrix', width: 8, height: 8, dataPin: 4 })

  const normalNodes = [board('esp32-generic-devkit-38pin'), ...mic(), node('scanner', 'Scanner'), out(), meter()]
  const normalEdges = [edge('scanner', 'frame', 'out', 'frame'), edge('audio', 'audio', 'vu', 'audio')]
  checked('vu-normal', CLASSIC, normalNodes, normalEdges)
  fixtures['vu-normal'] = { fqbn: CLASSIC, source: generateCpp(normalNodes, normalEdges) }

  // One mode on Manual: the renderer carries that mode alone, with no history,
  // palette, peak or shuffle. Then two fixtures on one board, Peak Cap beside
  // History Trail: one renderer for both, history arrays for the second only.
  const manualNodes = [board('esp32-generic-devkit-38pin'), ...mic(), node('scanner', 'Scanner'), out(),
    node('vu', 'StereoVuMeter', {
      ...(meter().data.properties as Record<string, unknown>), visualizationMode: 'Classic Ladder', visualizationPolicy: 'Manual',
    })]
  checked('vu-manual', CLASSIC, manualNodes, normalEdges)
  const manual = generateCpp(manualNodes, normalEdges)
  const renderer = manual.slice(manual.indexOf('Stereo VU Meter renderer'), manual.indexOf('// Stereo VU Meter vu:'))
  if (/History|CRGBPalette16& palette|_vuPeak|shuffle/.test(renderer)) {
    throw new Error('vu-manual: the renderer carries code its one mode never reaches')
  }
  fixtures['vu-manual'] = { fqbn: CLASSIC, source: manual }
  const mixedNodes = [board('esp32-generic-devkit-38pin'), ...mic(), node('scanner', 'Scanner'), out(),
    node('vu', 'StereoVuMeter', { ...(meter().data.properties as Record<string, unknown>), visualizationMode: 'Peak Cap', visualizationPolicy: 'Manual' }),
    node('vu2', 'StereoVuMeter', {
      ...(meter().data.properties as Record<string, unknown>), leftDataPin: 18, rightDataPin: 19,
      visualizationMode: 'History Trail', visualizationPolicy: 'Manual',
    })]
  const mixedEdges = [...normalEdges, edge('audio', 'audio', 'vu2', 'audio')]
  checked('vu-mixed', CLASSIC, mixedNodes, mixedEdges)
  fixtures['vu-mixed'] = { fqbn: CLASSIC, source: generateCpp(mixedNodes, mixedEdges) }

  const groups = {
    pattern: { nodes: [node('fill', 'SolidColor'), node('end', 'GroupOutput')], edges: [edge('fill', 'frame', 'end', 'frame')] },
  } as unknown as GroupRegistry
  const showNodes = [board('esp32-generic-devkit-38pin'), ...mic(),
    node('collection', 'PatternCollection', { patternIds: ['pattern'] }),
    node('show', 'PatternSlideshow', { minTime: 8, maxTime: 8, transitionSec: 1 }), out(), meter()]
  const showEdges = [edge('collection', 'patternset', 'show', 'patternset'), edge('show', 'frame', 'out', 'frame'),
    edge('audio', 'audio', 'vu', 'audio')]
  checked('vu-show', CLASSIC, showNodes, showEdges, groups)
  fixtures['vu-show'] = { fqbn: CLASSIC, source: generateShowSketch(showNodes, showEdges, groups) }

  const wiringTest = generateWiringDiagnosticSketch([board('esp32-generic-devkit-38pin'), out(), meter()], 'out')
  if (!wiringTest) throw new Error('wiring-test-vu: no sketch')
  fixtures['wiring-test-vu'] = { fqbn: CLASSIC, source: wiringTest }

  // The same rails on a clocked chipset: each takes a clock pin, in the
  // meter's own `addLeds` and in the wiring test's.
  const clockedMeter = () => node('vu', 'StereoVuMeter', {
    ...(meter().data.properties as Record<string, unknown>), chipset: 'APA102', colorOrder: 'BGR',
    leftClockPin: 18, rightClockPin: 19,
  })
  const clockedNodes = [board('esp32-generic-devkit-38pin'), ...mic(), node('scanner', 'Scanner'), out(), clockedMeter()]
  checked('vu-clocked', CLASSIC, clockedNodes, normalEdges)
  fixtures['vu-clocked'] = { fqbn: CLASSIC, source: generateCpp(clockedNodes, normalEdges) }
  const clockedWiringTest = generateWiringDiagnosticSketch([board('esp32-generic-devkit-38pin'), out(), clockedMeter()], 'out')
  if (!clockedWiringTest) throw new Error('wiring-test-vu-clocked: no sketch')
  fixtures['wiring-test-vu-clocked'] = { fqbn: CLASSIC, source: clockedWiringTest }
}

// ── Displays fed over a board link ──────────────────────────────────────────
// A panel whose source is on another board gives way to a link-lost screen
// while that board is not heard. The board-link fixtures build it on an OLED
// and a parallel TFT; this is the segment module and an SPI TFT.
{
  const LINK_ID = '5e97a1c4'
  useBoardLinkKeyStore.getState().createKey(LINK_ID)
  const on2 = { boardId: 'board-2' }
  const nodes = [
    node('board-root', 'Board', { profileId: 'generic-esp32-s3-n16r8-44pin-dual-usbc', usePsram: true, linkId: LINK_ID }),
    node('out', 'MatrixOutput', { width: 8, height: 8, dataPin: 1 }),
    node('card', 'SDCard', { sdMisoPin: 13, sdMosiPin: 11, sdSckPin: 12, sdCsPin: 10 }),
    node('amp', 'Amplifier', { model: 'MAX98357A', i2sLrc: 18, i2sBclk: 17, i2sDout: 16 }),
    node('collection', 'PatternCollection', { patternIds: ['pattern'] }),
    node('master', 'PatternMaster'),
    node('board-2', 'Board', { profileId: 'esp32-generic-devkit-38pin' }),
    node('seg', 'SegmentDisplay', { ...on2, partId: 'tm1637-4digit-display', clkPin: 25, dioPin: 26 }),
    node('tft', 'TransportDisplay', {
      ...on2, partId: 'st7789-tft-240x240', tftLayout: 'Now Playing', sckPin: 18, mosiPin: 23, misoPin: 19,
      csPin: 15, dcPin: 27, resetPin: 17, backlightPin: 32,
    }),
  ]
  const edges = [
    edge('collection', 'patternset', 'master', 'patternset'), edge('master', 'frame', 'out', 'frame'),
    edge('card', 'storage', 'master', 'storage'), edge('master', 'audio', 'amp', 'audio'),
    edge('master', 'display', 'seg', 'display'), edge('master', 'display', 'tft', 'display'),
  ]
  const crossing = findCrossBoardIssues(nodes, edges)
  if (crossing.length > 0) throw new Error(`link-waiting-displays: a wire cannot cross boards: ${JSON.stringify(crossing)}`)
  const part = boardPartition(nodes, edges, 'board-2')
  checked('link-waiting-displays', CLASSIC, part.nodes, part.edges)
  fixtures['link-waiting-displays'] = { fqbn: CLASSIC, source: generateCpp(part.nodes, part.edges) }
}

// ── The Bluetooth and Internet Radio players ───────────────────────────────
// Neither had a fixture. The Bluetooth player builds with arduino-cli only.
{
  const group = (inner: StudioNode[], edges: StudioEdge[]) => ({ nodes: [...inner, node('go', 'GroupOutput')], edges })
  const groups = {
    reactive: group([node('au', 'Audio', { sourceId: 'decoder:sd' }), node('fft', 'FFTAnalyzer'), node('sc', 'SolidColor', { b: 60 })],
      [edge('au', 'audio', 'fft', 'audio'), edge('fft', 'bass', 'sc', 'r'), edge('sc', 'frame', 'go', 'frame')]),
    plasma: group([node('pl', 'Plasma')], [edge('pl', 'frame', 'go', 'frame')]),
  } as unknown as GroupRegistry
  for (const [name, musicSource] of [['player-bluetooth', 'Bluetooth'], ['player-radio', 'Internet Radio']] as const) {
    const nodes = [board('esp32-generic-devkit-38pin'), node('amp', 'Amplifier'),
      ...(musicSource === 'Internet Radio' ? [node('sd', 'SDCard', { sdCsPin: 5, sdSckPin: 18, sdMisoPin: 19, sdMosiPin: 23 })] : []),
      node('master', 'PatternMaster', {
        musicSource, beatTransitions: true, stationPage: true, stations: [{ name: 'Test', url: 'http://example.com/live' }],
      }),
      node('collection', 'PatternCollection', { patternIds: ['reactive', 'plasma'] }),
      node('out', 'MatrixOutput', { width: 8, height: 8, dataPin: 4, chipset: 'WS2812B', colorOrder: 'GRB' }),
      node('oled', 'InfoDisplay', { partId: 'sh1106-oled-128x64-i2c', sdaPin: 32, sclPin: 33 }),
      node('audio', 'Audio', { sourceId: 'decoder:master' }),
      node('vu', 'StereoVuMeter', {
        targetOutputId: '', leftLedCount: 24, rightLedCount: 24, leftDataPin: 16, rightDataPin: 17, chipset: 'WS2812B', colorOrder: 'GRB',
      })]
    const edges = [edge('master', 'frame', 'out', 'frame'), edge('collection', 'patternset', 'master', 'patternset'),
      edge('master', 'display', 'oled', 'display'), edge('audio', 'audio', 'vu', 'audio')]
    checked(name, CLASSIC, nodes, edges, groups)
    fixtures[name] = { fqbn: CLASSIC, source: buildShowPlayer(nodes, edges, groups, {
      patternSet: ['reactive', 'plasma'], bakedAudio: false, preferredTrack: '', genericPlayer: true, fqbn: CLASSIC,
    }) }
  }
}

// ── 2026-12-05 review, section J ────────────────────────────────────────────
// Blur2D takes FastLED's one-dimensional blur on a strip and the 2D one on a
// panel; each branch is a different FastLED call, so each gets a build.
for (const [name, fqbn, profileId, output] of [
  ['blur-strip-uno', UNO, 'arduino-uno-r3-dip', { form: 'strip', ledCount: 30, dataPin: 6 }],
  ['blur-matrix-esp32', CLASSIC, 'esp32-generic-devkit-38pin', { form: 'matrix', width: 16, height: 16, dataPin: 4, serpentine: true }],
] as const) {
  const nodes = [board(profileId), node('fill', 'Starfield', { seed: 7 }), node('blur', 'Blur2D', { amount: 0.5 }),
    node('out', 'MatrixOutput', output)]
  const edges = [edge('fill', 'frame', 'blur', 'frame'), edge('blur', 'frame', 'out', 'frame')]
  checked(name, fqbn, nodes, edges)
  fixtures[name] = { fqbn, source: generateCpp(nodes, edges) }
}

// Mirror's radial fold on a one-column canvas, which now folds as a row.
{
  const nodes = [board('esp32-generic-devkit-38pin'), node('fill', 'Starfield'),
    node('mirror', 'Mirror', { mirrorMode: 'radial', segments: 6 }),
    node('out', 'MatrixOutput', { form: 'matrix', width: 1, height: 30, dataPin: 4 })]
  const edges = [edge('fill', 'frame', 'mirror', 'frame'), edge('mirror', 'frame', 'out', 'frame')]
  checked('mirror-radial-column', CLASSIC, nodes, edges)
  fixtures['mirror-radial-column'] = { fqbn: CLASSIC, source: generateCpp(nodes, edges) }
}

// Every node with a Seed, seeded: each draws from a generator of its own (a
// struct local to the node's code) rather than reseeding FastLED's. On an AVR
// too, whose older compiler is the likelier one to refuse that struct.
function seeded(name: string, fqbn: string, profileId: string, pins: number[], types: string[]): void {
  const nodes: StudioNode[] = [board(profileId)]
  const edges: StudioEdge[] = []
  types.forEach((type, index) => {
    const id = `n${index}`
    nodes.push(node(id, type, { seed: 11 + index }))
    let frame = id
    if (type === 'Automaton') {
      nodes.push(node(`c${index}`, 'FieldToFrame'))
      edges.push(edge(id, 'field', `c${index}`, 'field'))
      frame = `c${index}`
    }
    nodes.push(node(`o${index}`, 'MatrixOutput', { form: 'matrix', width: 8, height: 8, dataPin: pins[index], serpentine: true }))
    edges.push(edge(frame, 'frame', `o${index}`, 'frame'))
  })
  checked(name, fqbn, nodes, edges)
  fixtures[name] = { fqbn, source: generateCpp(nodes, edges) }
}
seeded('seeded-esp32', CLASSIC, 'esp32-generic-devkit-38pin', [4, 13, 14, 16, 17, 18, 19, 21, 22],
  ['Particles', 'FlowField', 'NetworkRipple', 'StringParticles', 'Starfield', 'Boids', 'GameOfLife', 'Automaton', 'DigitalRain'])
// Two nodes, not three: Particles' six float arrays took the sketch to 4.4 KB
// of an Uno's 2 KB of RAM.
seeded('seeded-uno', UNO, 'arduino-uno-r3-dip', [3, 5], ['Starfield', 'DigitalRain'])

// A formula's beat and trig shims: `_fbeatsin8/16` hold FastLED's beatsin on
// the formula's clock, in integer types an AVR's 16-bit int could get wrong.
for (const [name, fqbn, profileId, dataPin] of [
  ['formula-beat-uno', UNO, 'arduino-uno-r3-dip', 6],
  ['formula-beat-esp32', CLASSIC, 'esp32-generic-devkit-38pin', 4],
] as const) {
  const nodes = [board(profileId),
    node('rate', 'Expression', { formula: 'beatsin16(90, 0, 1000) / 1000 + sin16(t * 4000) / 65536' }),
    node('formula', 'FormulaPattern', { formula: 'beatsin8(60, 0, 200) / 255 + sin8(x * 255 + a * 40) / 510 + cos8(y * 255) / 1020' }),
    node('out', 'MatrixOutput', { form: 'matrix', width: 8, height: 8, dataPin, serpentine: true })]
  const edges = [edge('rate', 'result', 'formula', 'a'), edge('formula', 'frame', 'out', 'frame')]
  checked(name, fqbn, nodes, edges)
  fixtures[name] = { fqbn, source: generateCpp(nodes, edges) }
}

// Imported fonts (customFont.ts). The wired Text's font has sixteen rows, the
// tallest that imports: its table and columns are `uint16_t`, and the row test
// shifts `1 << 15`. The typed Text under it bakes columns from a second font.
const IMPORTED_TALL = { name: 'Tall', w: 5, h: 16, glyphs: Object.fromEntries(
  Object.entries(TEXT_FONTS['5x8'].glyphs).map(([ch, rows]) => [ch, rows.flatMap((row) => [row, row])])) }
const IMPORTED_FLIPPED = { name: 'Flipped', w: 6, h: 8, glyphs: Object.fromEntries(
  Object.entries(TEXT_FONTS['6x8'].glyphs).map(([ch, rows]) => [ch, [...rows].reverse()])) }
const IMPORTED_TALL_KEY = customFontKey(asCustomFont(IMPORTED_TALL)!)
for (const [name, fqbn, profileId, dataPin] of [
  ['text-font-imported-uno', UNO, 'arduino-uno-r3-dip', 6],
  ['text-font-imported-esp32', CLASSIC, 'esp32-generic-devkit-38pin', 4],
] as const) {
  const nodes = [board(profileId),
    node('typed', 'Text', { text: 'gy', font: 'custom', customFont: IMPORTED_FLIPPED, vAlign: 'top' }),
    node('value', 'TextValue', { text: 'Ab1' }),
    node('wired', 'Text', { font: 'custom', customFont: IMPORTED_TALL, scroll: 4, wrap: true }),
    node('out', 'MatrixOutput', { form: 'matrix', width: 8, height: 16, dataPin, serpentine: true })]
  const edges = [edge('typed', 'frame', 'wired', 'base'), edge('value', 'text', 'wired', 'text'), edge('wired', 'frame', 'out', 'frame')]
  checked(name, fqbn, nodes, edges)
  fixtures[name] = { fqbn, source: generateCpp(nodes, edges) }
}

// Clock Display in the same 16-row font, on the Timer face so it needs no
// clock: its two glyph tables are PROGMEM locals read inside a lambda, which
// the Text legs above do not reach.
{
  const nodes = [board('arduino-uno-r3-dip'), node('timer', 'Timer', { mode: 'Timer', durationSec: 300 }),
    node('clock', 'ClockDisplay', { displayMode: 'Timer', font: 'custom', customFont: IMPORTED_TALL }),
    node('out', 'MatrixOutput', { form: 'matrix', width: 8, height: 16, dataPin: 6, serpentine: true })]
  const edges = [edge('timer', 'seconds', 'clock', 'seconds'), edge('clock', 'frame', 'out', 'frame')]
  checked('clock-font-imported-uno', UNO, nodes, edges)
  fixtures['clock-font-imported-uno'] = { fqbn: UNO, source: generateCpp(nodes, edges) }
}

// All three PROGMEM reads in one sketch (a wired Text's table, a typed Text's
// columns, the clock's glyphs) on every other core family installed here:
// each declares PROGMEM and the pgm_read macros its own way.
const FONT_FAMILY_LEGS = [
  ['fonts-progmem-megaavr', 'arduino:megaavr:nona4809', 'arduino-nano-every', 6],
  ['fonts-progmem-esp8266', D1_MINI, 'esp8266-lolin-d1-mini', 4],
  ['fonts-progmem-teensy41', 'teensy:avr:teensy41', 'teensy-4-1', 2],
  ['fonts-progmem-stm32', 'STMicroelectronics:stm32:blackpill_f411ce', 'weact-black-pill-f411ce', 6],
  ['fonts-progmem-rp2040', 'rp2040:rp2040:rpipico', 'raspberry-pi-pico', 2],
  ['fonts-progmem-renesas', R4_WIFI, 'arduino-uno-r4-wifi', 6],
  ['fonts-progmem-samd21', 'adafruit:samd:adafruit_feather_m0_express', 'adafruit-feather-m0-express', 6],
  ['fonts-progmem-samd51', 'adafruit:samd:adafruit_feather_m4', 'adafruit-feather-m4-express', 6],
  ['fonts-progmem-esp32s3', S3, 'espressif-esp32-s3-devkitc-1', 4],
  ['fonts-progmem-esp32c6', C6, 'esp32-c6-devkitc-1', 4],
] as const
for (const [name, fqbn, profileId, dataPin] of FONT_FAMILY_LEGS) {
  const nodes = [board(profileId),
    node('typed', 'Text', { text: 'gy', font: 'custom', customFont: IMPORTED_FLIPPED, vAlign: 'top' }),
    node('value', 'TextValue', { text: 'Ab1' }),
    node('wired', 'Text', { font: 'custom', customFont: IMPORTED_TALL, scroll: 4, wrap: true }),
    node('timer', 'Timer', { mode: 'Timer', durationSec: 300 }),
    node('clock', 'ClockDisplay', { displayMode: 'Timer', font: '5x8' }),
    node('out', 'MatrixOutput', { form: 'matrix', width: 16, height: 16, dataPin, serpentine: true })]
  const edges = [edge('typed', 'frame', 'wired', 'base'), edge('value', 'text', 'wired', 'text'),
    edge('wired', 'frame', 'clock', 'base'), edge('timer', 'seconds', 'clock', 'seconds'), edge('clock', 'frame', 'out', 'frame')]
  checked(name, fqbn, nodes, edges)
  fixtures[name] = { fqbn, source: generateCpp(nodes, edges) }
}

// What each sketch must contain to be the test it is named for.
const required: Record<string, string[]> = {
  'blur-strip-uno': ['blur1d('],
  'blur-matrix-esp32': ['blur2d('],
  'seeded-esp32': ['_Rn_'],
  'seeded-uno': ['_Rn_'],
  'formula-beat-uno': ['_fbeatsin8(t, ', '_fbeatsin16(t, ', '_fsin8(', '_fcos8(', '_fsin16('],
  'formula-beat-esp32': ['_fbeatsin8(t, ', '_fbeatsin16(t, '],
  'chipsets-esp32': ['.setRgbw(', 'WS2816', 'SM16824E', 'DATA_RATE_MHZ(12)', 'DATA_RATE_MHZ(40)'],
  'chipsets-uno': ['.setRgbw(', 'DATA_RATE_MHZ(24)'],
  'chipsets-c6-rmt': ['setExclusiveDriver', 'TypedChannel'],
  'chipsets-rails-esp32': ['addLeds<WS2813,', 'addLeds<WS2814,', 'addLeds<WS2818,', 'addLeds<UCS1903B,', 'addLeds<UCS2903,', 'addLeds<SK6822,', 'addLeds<APA106,'],
  'chipsets-rails-c6-rmt': ['TIMING_WS2813', 'TIMING_WS2818', 'TIMING_UCS1903B_800KHZ', 'TIMING_UCS2903', 'TIMING_SK6822', 'addLeds<WS2814,'],
  'stream-receiver-s3': ['Serial.begin(921600);'],
  'stream-receiver-uno': ['Serial.begin(1000000);'],
  'stream-receiver-r4-oled': ['_oledText(', 'fl::max('],
  'stream-receiver-displays': ['_oledBeginI2c(', '_segBegin(', '_tftBegin(', 'Serial.setRxBufferSize(4096);'],
  'wiring-test-displays': ['_oledBeginI2c(', '_tftBegin(', '_paceFrame('],
  'vu-normal': ['_stereoVuRender('],
  'vu-show': ['_stereoVuRender('],
  'wiring-test-vu': ['drawVuRail('],
  'vu-clocked': ['_stereoVuRender(', '#define VU_LEFT_CLOCK_PIN_vu 18', '#define VU_RIGHT_CLOCK_PIN_vu 19'],
  'wiring-test-vu-clocked': ['drawVuRail(', '#define VU_LEFT_CLOCK_PIN 18', '#define VU_RIGHT_CLOCK_PIN 19'],
  'clock-font-imported-uno': ['static const char _clkChars_clock[] PROGMEM = "', 'static const uint16_t _clkGlyphs_clock[][5] PROGMEM = {',
    '_cols[_c] = pgm_read_word(&_clkGlyphs_clock[_g][_c]);'],
  ...Object.fromEntries(FONT_FAMILY_LEGS.map(([name]) => [name, [
    `return pgm_read_word(&_fontCols_${IMPORTED_TALL_KEY}[ch - 33][c]);`, 'pgm_read_byte(&_txt_typed_0[',
    '_cols[_c] = pgm_read_byte(&_clkGlyphs_clock[_g][_c]);', '(char)pgm_read_byte(&_clkChars_clock[_g]) == _ch',
  ]])),
  'link-waiting-displays': ['_lnkBegin(', '_segAllDash(_segBuf_seg', '_tftAbsent_tft'],
  ...Object.fromEntries(['text-font-imported-uno', 'text-font-imported-esp32'].map((name) => [name, [
    `static uint16_t _fontCol_${IMPORTED_TALL_KEY}(char ch, int c) {`, `uint16_t _col = _fontCol_${IMPORTED_TALL_KEY}(_ts[`,
    'for (int _r = 0; _r < 16; _r++) if (_col & (1 << _r))', 'static const uint8_t _txt_typed_0[] PROGMEM = {', 'pgm_read_byte(&_txt_typed_0[',
  ]])),
  'player-bluetooth': ['_a2dp'],
  'player-radio': ['audio.connecttohost(', '_radioTaskLoop'],
  'hub75-s3': ['MatrixPanel_I2S_DMA'],
  'line-in-s3': ['StudioPcm1802Input'],
  'sd-pin-probe': ['SD.begin('],
  'show-i2c-pico': ['Wire.begin();', '_bmeMeasure('],
}
for (const [name, symbols] of Object.entries(required)) {
  const missing = symbols.filter((symbol) => !fixtures[name].source.includes(symbol))
  if (missing.length) throw new Error(`${name}: missing ${missing.join(', ')}`)
}
if (/Wire\.begin\(\d/.test(fixtures['show-i2c-pico'].source)) throw new Error('show-i2c-pico: Wire.begin was given pins the RP2040 core does not take')

const outputDir = resolve(process.argv[2] ?? 'artifacts/review-gaps-compile')
mkdirSync(outputDir, { recursive: true })
for (const file of readdirSync(outputDir)) if (file.endsWith('.ino')) rmSync(resolve(outputDir, file))
const manifest: Record<string, { fqbn: string; bytes: number; sha256: string }> = {}
for (const [name, { fqbn, source }] of Object.entries(fixtures)) {
  writeFileSync(resolve(outputDir, `${name}.ino`), source, 'utf8')
  manifest[name] = { fqbn, bytes: Buffer.byteLength(source), sha256: createHash('sha256').update(source).digest('hex') }
}
writeFileSync(resolve(outputDir, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`, 'utf8')
console.log(`wrote ${Object.keys(fixtures).length} review-gap compile fixtures to ${outputDir}`)
