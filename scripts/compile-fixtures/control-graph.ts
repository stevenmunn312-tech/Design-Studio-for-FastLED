/** Compile-only D-01 fixtures; never upload. */
import { createHash } from 'node:crypto'
import { mkdirSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { nestedControlFixture } from '../../src/test-utils/intervalControlFixture'
import { FIRST_BUTTON_HANDLE } from '../../src/state/player/buttonBank'
import { assertWireable } from '../../src/test-utils/assertWireable'
import { generateCpp } from '../../src/codegen/cppGenerator'
import { generateShowSketch } from '../../src/codegen/showGenerator'
import { buildShowPlayer } from '../../src/utils/showUpload'
import { findDisplayGeneratorIssues, findExactBoardPinIssues, findPinConflicts } from '../../src/utils/validateGraph'
import { createDisplayDocument, addDisplayWidget } from '../../src/state/displays/displayEditor'
import { displayWidgetSources } from '../../src/state/displays/displayRegistry'
import type { DisplayDocumentRegistry } from '../../src/state/displays/displayDocument'
import type { StudioEdge, StudioNode } from '../../src/state/graphStore'
import { NODE_LIBRARY, libraryDefaults } from '../../src/state/nodeLibrary'
import { useNetworkCredentialsStore } from '../../src/state/peripherals/networkCredentials'

const node = (id: string, nodeType: string, properties: Record<string, unknown> = {}): StudioNode => {
  const definition = NODE_LIBRARY.find((entry) => entry.type === nodeType)
  return { id, type: 'studioNode', position: { x: 0, y: 0 }, data: {
    nodeType, label: definition?.label ?? nodeType, category: definition?.category ?? 'graph',
    properties: { ...libraryDefaults(nodeType), ...properties }, inputs: definition?.inputs ?? [], outputs: definition?.outputs ?? [],
  } } as StudioNode
}
const edge = (source: string, sourceHandle: string, target: string, targetHandle: string): StudioEdge =>
  ({ id: `${source}-${sourceHandle}-${target}-${targetHandle}`, source, sourceHandle, target, targetHandle }) as StudioEdge

/**
 * Show and player panels that exercise the new bindings.
 *
 * Pins stay off the fixture's LED data, button, OLED and, on the player, the
 * SD bus (10–13) and amplifier (14–16). The write-only ST7789 has no touch
 * header. Temperature feeds an hsv-long gradient so one sketch compiles both
 * kelvinToRGB and _hueMix.
 */
function withColourAndPattern(mode: 'show' | 'player', fixture: ReturnType<typeof nestedControlFixture>): {
  nodes: StudioNode[]
  edges: StudioEdge[]
  groups: typeof fixture.groups
  displayDocuments: DisplayDocumentRegistry
} {
  const document = addDisplayWidget(addDisplayWidget(createDisplayDocument('bindings', 240, 240), 'Colour Swatch'), 'Pattern Browser')
  const swatch = document.widgets.find((widget) => widget.type === 'Colour Swatch')!.id
  const engine = mode === 'show' ? 'show' : 'player'
  return {
    nodes: [...fixture.nodes, node('panel', 'TransportDisplay', {
      partId: 'st7789-tft-240x240', tftRotation: '0', tftLayout: 'Custom design', displayId: 'bindings',
      sckPin: 17, mosiPin: 18, csPin: 6, dcPin: 7, resetPin: 21, backlightPin: 1,
      // The Pattern Browser reads the selection inside the Display wire.
      widgetSources: displayWidgetSources(document),
    }), node('temp', 'ColorTemperature'), node('grad', 'GradientSampler', { mixMode: 'hsvLong' })],
    edges: [...fixture.edges,
      edge('temp', 'color', 'grad', 'colorA'),
      edge('grad', 'color', 'panel', `widget:${swatch}:value`),
      edge(engine, 'display', 'panel', 'display')],
    groups: fixture.groups,
    displayDocuments: { bindings: document },
  }
}

/**
 * Local clock chain for every mode.
 *
 * Compile Time has no pins, so it does not share the OLED's I2C bus. A DS3231
 * clock reads the module on the bench, which sits on that bus (SDA 8, SCL 9),
 * so the sketch starts one bus for both parts. The segment module is the
 * clock layout. The button fans out to the clock reset.
 * The player refuses a direct Enabled wire on the LED output, so that build
 * gates the panel instead.
 */
function withLocalClock<T extends { nodes: StudioNode[]; edges: StudioEdge[] }>(
  mode: 'normal' | 'show' | 'player', graph: T, timeSource: 'Compile Time' | 'NTP' | 'DS3231', ethernet: boolean,
): T {
  const consumer = mode === 'player' ? 'panel' : 'out'
  return {
    ...graph,
    nodes: [...graph.nodes,
      // An Ethernet module on the S3 takes HSPI pins the show fixture leaves
      // free (the player's SD card and amplifier sit on 10-16).
      ...(ethernet ? [node('eth', 'EthernetModule', { sckPin: 12, mosiPin: 11, misoPin: 13, csPin: 10, intPin: 14, resetPin: 15 })] : []),
      ...(timeSource === 'DS3231' ? [node('rtc-module', 'RtcModule', { sdaPin: 8, sclPin: 9 })] : []),
      node('rtc', 'RTCInput', timeSource === 'NTP'
        // A zone with daylight saving, so the build carries its rule.
        ? { timeSource, ntpServer: 'pool.ntp.org', timeZone: 'Europe/Paris' }
        : { timeSource }),
      node('clk', 'TempoClock'),
      node('sched', 'ScheduleTrigger'),
      node('digits', 'SegmentDisplay', { partId: 'tm1637-4digit-display', clkPin: 2, dioPin: 3 })],
    edges: [...graph.edges,
      edge('button', FIRST_BUTTON_HANDLE, 'clk', 'reset'),
      edge('clk', 'beat', 'sched', 'enabled'),
      edge('rtc', 'dateTime', 'sched', 'dateTime'),
      edge('sched', 'active', consumer, 'enabled'),
      edge('rtc', 'display', 'digits', 'display')],
  }
}

const outputDir = resolve(process.argv[2] ?? 'artifacts/control-graph-compile')
mkdirSync(outputDir, { recursive: true })
const manifest: Record<string, { bytes: number; sha256: string }> = {}
// D-03: an NTP clock in the show and player sketches, over Wi-Fi and, in the
// show, over a W5500 on the bench. Credentials come from the browser-local
// store under the Board's id, as they do in the app; the fixture seeds it the
// way a user would in the Board's network settings.
useNetworkCredentialsStore.getState().setCredentials('board', { ssid: 'studio-bench', password: 'studio-bench-key' })
const variants = [
  { file: 'normal', mode: 'normal', clock: 'Compile Time', ethernet: false },
  { file: 'show', mode: 'show', clock: 'Compile Time', ethernet: false },
  { file: 'player', mode: 'player', clock: 'Compile Time', ethernet: false },
  { file: 'show-ntp', mode: 'show', clock: 'NTP', ethernet: false },
  { file: 'player-ntp', mode: 'player', clock: 'NTP', ethernet: false },
  { file: 'show-ethernet', mode: 'show', clock: 'NTP', ethernet: true },
  // A Clock reading the DS3231 on the bench, through each of the two emitters
  // that read one: the normal sketch's and the control graph's.
  { file: 'normal-ds3231', mode: 'normal', clock: 'DS3231', ethernet: false },
  { file: 'show-ds3231', mode: 'show', clock: 'DS3231', ethernet: false },
  // The SD player's transfer reader hands Set from computer to the clock.
  { file: 'player-ds3231', mode: 'player', clock: 'DS3231', ethernet: false },
] as const
for (const { file, mode, clock, ethernet } of variants) {
  const fixture = nestedControlFixture(mode)
  const graph = withLocalClock(mode, mode === 'normal'
    ? { ...fixture, displayDocuments: undefined as DisplayDocumentRegistry | undefined }
    : withColourAndPattern(mode, fixture), clock, ethernet)
  const { nodes, edges, groups, displayDocuments } = graph
  assertWireable(nodes, edges, displayDocuments)
  for (const definition of Object.values(groups)) assertWireable(definition.nodes, definition.edges)
  const issues = [
    ...findPinConflicts(nodes, edges),
    ...findExactBoardPinIssues(nodes).errors,
    ...findDisplayGeneratorIssues(nodes, edges, displayDocuments, groups).errors,
  ]
  if (issues.length) throw new Error(`${mode}: ${issues.join('; ')}`)
  const source = mode === 'normal' ? generateCpp(nodes, edges, groups)
    : mode === 'show' ? generateShowSketch(nodes, edges, groups, { displayDocuments })
      : buildShowPlayer(nodes, edges, groups, {
        patternSet: ['pattern'], bakedAudio: false, genericPlayer: true, preferredTrack: '', displayDocuments,
      })
  if (mode !== 'normal') {
    const fastLed = source.indexOf('#include <FastLED.h>')
    const kelvin = source.indexOf('CRGB kelvinToRGB(float kelvin);')
    const hue = source.indexOf('static inline CRGB _hueMix(')
    if (fastLed < 0 || kelvin < fastLed || hue < fastLed) {
      throw new Error(`${mode}: colour helpers are missing after FastLED.h`)
    }
    if (!source.includes('_hueMix(') || !source.includes('kelvinToRGB(')) {
      throw new Error(`${mode}: colour chain was not emitted`)
    }
    const stem = mode === 'show' ? 'show' : 'player'
    if (!source.includes(`_patNameStr_${stem}(_sel_${stem}.active)`)) {
      throw new Error(`${mode}: running pattern name was not emitted`)
    }
  }
  if (!source.includes('LED Matrix') || !source.includes('64 LEDS')) {
    throw new Error(`${mode}: LED status was not emitted`)
  }
  const structAt = source.indexOf('struct _RtcDateTime {')
  const leapAt = source.indexOf('_rtcLeap')
  if (structAt < 0 || leapAt < 0 || structAt > leapAt) {
    throw new Error(`${mode}: RTC struct is missing before _rtcLeap`)
  }
  // The window reading, not its edge state: `_schedulePrevActive_` only feeds
  // Start and End, which nothing here reads, so the normal sketch prunes it.
  const missingClock = ['n_rtc_dateTime', '_clkOrigin_', '_scheduleSeconds_'].filter((symbol) => !source.includes(symbol))
  if (missingClock.length) {
    throw new Error(`${mode}: local clock chain was not emitted (missing ${missingClock.join(', ')})`)
  }
  if (mode !== 'normal') {
    const fastLed = source.indexOf('#include <FastLED.h>')
    const forward = source.indexOf('struct _RtcDateTime;')
    if (fastLed < 0 || forward < fastLed) {
      throw new Error(`${mode}: RTC forward is missing after FastLED.h`)
    }
  }
  if (clock === 'NTP') {
    const bootstraps = source.split('\n').filter((line) => line.includes('void _netEnsureConnected()')).length
    // The fixture's board is a known ESP32, so pruning selects the ESP32
    // branch and folds `FLS_NET_SUPPORTED` away: the network header and a
    // live connect are what show the branch survived.
    const supported = source.includes('#include <WiFi.h>') && !source.includes('FLS_NET_SUPPORTED')
    if (bootstraps !== 1 || !source.includes('_rtcNtpConfigured_rtc') || !supported) {
      throw new Error(`${file}: the network bootstrap was not emitted exactly once`)
    }
    if (ethernet !== source.includes('ETH.begin(ETH_PHY_W5500, 1, 10, 14, 15, _ethSpi)')) {
      throw new Error(`${file}: the wrong network link was emitted`)
    }
    if (ethernet && !source.slice(source.indexOf('void setup()')).includes('_netEnsureConnected();')) {
      throw new Error(`${file}: the wired link is not started in setup`)
    }
  } else if (source.includes('_netEnsureConnected')) {
    throw new Error(`${file}: a local clock emitted network code`)
  }
  if (clock === 'DS3231') {
    // The chip read and one bus start on the pins it shares with the OLED.
    const missing = ['_rtcReadDs3231(', 'Wire.begin(8, 9)'].filter((symbol) => !source.includes(symbol))
    if (missing.length) throw new Error(`${file}: the DS3231 read was not emitted (missing ${missing.join(', ')})`)
    if (mode === 'player' && (!source.includes('_rtcHandleSerialLine(line.c_str());') || source.includes('_rtcHandleSerialSet'))) {
      throw new Error(`${file}: Set from computer does not go through the transfer reader alone`)
    }
  } else if (source.includes('_rtcReadDs3231(')) {
    throw new Error(`${file}: a clock with no module reads a DS3231`)
  }
  writeFileSync(resolve(outputDir, `${file}.ino`), source, 'utf8')
  manifest[file] = { bytes: Buffer.byteLength(source), sha256: createHash('sha256').update(source).digest('hex') }
}
writeFileSync(resolve(outputDir, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`, 'utf8')
console.log(`Wrote control graph fixtures to ${outputDir}`)
