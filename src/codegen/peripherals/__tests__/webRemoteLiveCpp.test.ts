import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { generateCpp } from '../../cppGenerator'
import { reachableFromOutputs } from '../../emitOrder'
import { displayInputReadings } from '../../displays/displayInputExpressions'
import { boardLinkPlan } from '../espNowLinkCpp'
import { webRemoteFirmware, webRemoteLivePublicationCpp } from '../webRemoteCpp'
import { boardPartition } from '../../../build/boardPartition'
import type { DisplayDocument, DisplayWidget } from '../../../state/displays/displayDocument'
import { normalizeDisplayDocument } from '../../../state/displays/displayDocument'
import { createPhoneDocument, phoneDocumentControls } from '../../../state/displays/phoneDocument'
import { encodePhoneLiveValue, heldPhoneLive, type PhoneLiveItem } from '../../../state/displays/phoneLive'
import { syncDisplayNodesInContent } from '../../../state/displayNodeSync'
import { shownPattern } from '../../../state/patterns/patternSelection'
import { NODE_LIBRARY, libraryDefaults } from '../../../state/nodeLibrary'
import { PHONE_LIVE_VECTORS, type PhoneLiveVector } from '../../../state/peripherals/__tests__/phoneLiveVectors'
import { webRemoteRamBytes } from '../../../state/peripherals/webRemoteRam'
import { estimateFirmwareRam } from '../../../utils/firmwareRamEstimate'
import type { StudioEdge, StudioNode } from '../../../state/graphStore'
import type { PhoneLiveReading } from '../../displays/displayInputExpressions'

/*
 * The live values a normal sketch keeps for its phone page: what is stored,
 * when, and the reply they go out in. The reply builder is also run on the PC
 * against the table the preview and the page script are held to; that needs a
 * g++ (WSL's on Windows) and skips without one.
 */

function node(id: string, nodeType: string, properties: Record<string, unknown> = {}): StudioNode {
  const definition = NODE_LIBRARY.find((entry) => entry.type === nodeType)
  return { id, type: 'studioNode', position: { x: 0, y: 0 }, data: {
    label: nodeType, nodeType, category: definition?.category ?? 'output',
    properties: { ...libraryDefaults(nodeType), ...properties },
    inputs: definition?.inputs ?? [], outputs: definition?.outputs ?? [],
  } } as StudioNode
}
const edge = (source: string, sourceHandle: string, target: string, targetHandle: string): StudioEdge => (
  { id: [source, sourceHandle, target, targetHandle].join('-'), source, sourceHandle, target, targetHandle } as StudioEdge)

type Widget = Pick<DisplayWidget, 'id' | 'type'> & Partial<DisplayWidget>
const design = (...widgets: Widget[]): DisplayDocument => normalizeDisplayDocument({
  ...createPhoneDocument('page', []),
  widgets: widgets.map((widget, index) => ({
    label: widget.id, properties: {}, bounds: { x: 0, y: index * 48, width: 200, height: 48 }, ...widget,
  })),
})!

/** A sketch of a designed remote beside `parts`, projected as the store projects it. */
function graph(document: DisplayDocument, parts: StudioNode[], edges: StudioEdge[]) {
  const displayDocuments = { page: document }
  const content = syncDisplayNodesInContent({ nodes: [
    node('board', 'Board', { profileId: 'espressif-esp32-s3-devkitc-1' }), node('r', 'WebRemoteInput', { displayId: 'page' }), ...parts,
    node('fill', 'SolidColor'), node('out', 'MatrixOutput', { width: 8, height: 8, dataPin: 4 }),
  ], edges: [edge('fill', 'frame', 'out', 'frame'), ...edges] }, displayDocuments)
  return { ...content, displayDocuments, cpp: () => generateCpp(content.nodes, content.edges, {}, { displayDocuments }) }
}
const loopOf = (cpp: string) => cpp.slice(cpp.indexOf('void loop() {'))
const functionOf = (cpp: string, name: string) => cpp.slice(cpp.indexOf(`static void ${name}(`)).split('\n}')[0]

const READOUT: Widget = { id: 'temp', type: 'Numeric Readout' }
const math = () => node('math', 'Math', { mathOp: 'multiply', b: 2 })

describe('live values in a normal sketch', () => {
  it('stores live values after the LED output, at most every 50 ms', () => {
    const cpp = graph(design(READOUT), [math()], [edge('math', 'result', 'r', 'widget:temp:value')]).cpp()
    const loop = loopOf(cpp)
    const gate = loop.indexOf('  if ((uint32_t)(millis() - _wrLiveMs_r) >= 50u) {')
    expect(gate).toBeGreaterThan(loop.indexOf('n_math_result ='))
    const show = loop.indexOf('FastLED.show();')
    expect(show).toBeGreaterThan(0)
    expect(gate).toBeGreaterThan(show)
    expect(loop.slice(gate)).toContain('    _wrLiveMs_r = millis();\n    _wrLive_r[0] = (float)(n_math_result);\n  }')
    expect(cpp).toContain('static float _wrLive_r[1] = { NAN };')
  })

  it('stores once for two LED outputs of different shapes', () => {
    const cpp = graph(design({ id: 'lit', type: 'Status Indicator', properties: { source: 'lit' } }, READOUT),
      [math(), node('strip', 'MatrixOutput', { form: 'string', width: 30, height: 1, dataPin: 5 })],
      [edge('fill', 'frame', 'strip', 'frame'), edge('strip', 'display', 'r', 'display'), edge('math', 'result', 'r', 'widget:temp:value')]).cpp()
    // One body renders every shape in turn. Its store is outside both outputs' own blocks and at file scope, so one gate holds for all.
    const body = cpp.slice(cpp.indexOf('float renderOutputPass(float t) {')).split('\n}')[0]
    const gate = '  }\n  // Web Remote: what its page shows, stored for the next request.\n  if ((uint32_t)(millis() - _wrLiveMs_r) >= 50u) {'
    expect(body.split(gate)).toHaveLength(2)
    for (const output of ['leds_strip[', 'leds_out[']) expect(body.lastIndexOf(output)).toBeGreaterThan(0)
    for (const output of ['leds_strip[', 'leds_out[']) expect(body.indexOf(gate)).toBeGreaterThan(body.lastIndexOf(output))
    expect(cpp.split('static float _wrLive_r[2] = { NAN, NAN };')).toHaveLength(2)
    expect(loopOf(cpp)).not.toContain('_wrLive')
  })

  it('keeps the live values of two Web Remotes apart', () => {
    const pages = { page: design(READOUT), other: { ...design({ id: 'title', type: 'Text', properties: { source: 'time' } }, READOUT), displayId: 'other' } }
    const content = syncDisplayNodesInContent({ nodes: [
      node('board', 'Board', { profileId: 'espressif-esp32-s3-devkitc-1' }), node('r', 'WebRemoteInput', { displayId: 'page' }),
      node('r2', 'WebRemoteInput', { displayId: 'other' }), math(), node('rtc', 'RTCInput'), node('fill', 'SolidColor'),
      node('out', 'MatrixOutput', { width: 8, height: 8, dataPin: 4 }),
    ], edges: [edge('fill', 'frame', 'out', 'frame'), edge('math', 'result', 'r', 'widget:temp:value'),
      edge('math', 'result', 'r2', 'widget:temp:value'), edge('rtc', 'display', 'r2', 'display')] }, pages)
    const cpp = generateCpp(content.nodes, content.edges, {}, { displayDocuments: pages })
    expect(cpp).toContain('static float _wrLive_r[1] = { NAN };')
    expect(cpp).toContain('static float _wrLive_r2[1] = { NAN };')
    expect(cpp).toContain('static char _wrLiveText_r2_0[64]')
    expect(cpp).not.toContain('_wrLiveText_r_')
    const loop = loopOf(cpp)
    expect(loop).toContain('    _wrLiveMs_r = millis();\n    _wrLive_r[0] = (float)(n_math_result);\n  }')
    expect(loop).toContain('    _wrLiveMs_r2 = millis();\n    _wrSetLive_r2(_wrLiveText_r2_0, _rtcClockText(n_rtc_dateTime));\n    _wrLive_r2[0] = (float)(n_math_result);\n  }')
    expect(functionOf(cpp, '_wrSendState_r')).not.toContain('_r2')
    expect(functionOf(cpp, '_wrSendState_r2')).toContain('_wrJsonNumber_r2(body, _wrLive_r2[0]);')
  })

  it('keeps what feeds only the page, and nothing for a page nothing feeds', () => {
    const wired = graph(design(READOUT), [math()], [edge('math', 'result', 'r', 'widget:temp:value')])
    expect(reachableFromOutputs(wired.nodes, wired.edges).map(({ id }) => id)).toEqual(expect.arrayContaining(['r', 'math']))
    const bare = graph(design(READOUT), [math()], [])
    expect(reachableFromOutputs(bare.nodes, bare.edges).map(({ id }) => id)).not.toContain('r')
    expect(bare.cpp()).not.toContain('_wr')
  })

  it('builds a page of readings on a board with no LED output', () => {
    const wired = graph(design(READOUT), [math()], [edge('math', 'result', 'r', 'widget:temp:value')])
    const only = wired.nodes.filter(({ id }) => id !== 'fill' && id !== 'out')
    const cpp = generateCpp(only, wired.edges.filter(({ target }) => target === 'r'), {}, wired)
    expect(cpp).toContain('_wrLive_r[0] = (float)(n_math_result);')
  })

  it('reads a control on the same page', () => {
    const page = design({ id: 'level', type: 'Slider' }, READOUT)
    const cpp = graph(page, [math()], [edge('r', 'remote:level', 'math', 'a'), edge('math', 'result', 'r', 'widget:temp:value')]).cpp()
    const at = ['float n_r_remote_level =', 'n_math_result =', '_wrLive_r[0] ='].map((text) => loopOf(cpp).indexOf(text))
    expect(Math.min(...at)).toBeGreaterThan(0)
    expect([...at].sort((a, b) => a - b)).toEqual(at)
  })

  it('emits only what the design uses', () => {
    const cpp = graph(design(READOUT, { id: 'loose', type: 'Progress' }, { id: 'heard', type: 'Spectrum' }, { id: 'title', type: 'Text', properties: { source: 'time' } }),
      [math()], [edge('math', 'result', 'r', 'widget:temp:value')]).cpp()
    for (const absent of ['_wrLiveText_', '_wrSetLive_', '_wrJsonText_', '_wrSpectrum_', '_audioSpectrum']) expect(cpp, absent).not.toContain(absent)
    expect(cpp).toContain('static float _wrLive_r[1] = { NAN };')
    const reply = functionOf(cpp, '_wrSendState_r')
    expect(reply).toContain('  _wrJsonNumber_r(body, _wrLive_r[0]);\n  body += F(",null,null,null]");')
    // Asked for, a Spectrum with nothing wired has no audio to show.
    expect(reply).toContain(String.raw`body += F(",\"f\":null");`)
  })

  it('keeps no store and no clock when nothing listed is fed', () => {
    const page = design({ id: 'level', type: 'Slider' }, READOUT)
    const cpp = graph(page, [node('speed', 'MasterSpeed')], [edge('r', 'remote:level', 'speed', 'speed')]).cpp()
    expect(cpp).not.toContain('_wrLive')
    expect(functionOf(cpp, '_wrSendState_r')).toContain(String.raw`body += F("],\"l\":[null]}");`)
  })

  it('answers as before for a page with no live items', () => {
    const page = design({ id: 'level', type: 'Slider' }, { id: 'words', type: 'Text' })
    const { live, ...plain } = { live: [], document: page, art: {} }
    const properties = { controls: phoneDocumentControls(page) }
    expect(webRemoteFirmware('r', properties, 'x', { design: { ...plain, live }, fed: new Set() }))
      .toEqual(webRemoteFirmware('r', properties, 'x', { design: { ...plain, live } }))
  })

  it('serves no live values where a sketch does not give any, as in a show', () => {
    const page = design({ id: 'level', type: 'Slider' }, READOUT)
    const item: PhoneLiveItem = { widgetId: 'temp', type: 'Numeric Readout', dataType: 'float', field: null }
    const { globals } = webRemoteFirmware('r', { controls: phoneDocumentControls(page) }, 'x', { design: { document: page, art: {}, live: [item] } })
    expect(functionOf(globals, '_wrSendState_r')).not.toContain(String.raw`\"l\"`)
  })

  it('sends the Spectrum only when asked', () => {
    const cpp = graph(design({ id: 'bars', type: 'Spectrum', properties: { bars: 8 } }),
      [node('mic', 'MicInput'), node('audio', 'Audio', { sourceId: 'mic' })], [edge('audio', 'audio', 'r', 'widget:bars:value')]).cpp()
    expect(cpp).toContain('static uint8_t _wrSpectrum_r[8] = {};')
    expect(loopOf(cpp)).toContain('_audioSpectrum[bin]')
    const reply = functionOf(cpp, '_wrSendState_r')
    const asked = reply.indexOf('  if (_wrServer_r.method() == HTTP_GET && _wrServer_r.arg("f").length() > 0) {')
    expect(asked).toBeGreaterThan(0)
    expect(reply.indexOf('_wrSpectrum_r[bar]')).toBeGreaterThan(asked)
  })

  it('reads bound fields as a panel reads them', () => {
    const page = design(
      { id: 'clock', type: 'Text', properties: { source: 'time' } },
      { id: 'secs', type: 'Numeric Readout', properties: { source: 'second' } },
      // Not a clock's, so this sketch has no reading for it.
      { id: 'song', type: 'Text', properties: { source: 'title' } },
      // A damaged file: a number cannot show words.
      { id: 'odd', type: 'Progress', properties: { source: 'date' } },
    )
    const cpp = graph(page, [node('rtc', 'RTCInput')], [edge('rtc', 'display', 'r', 'display')]).cpp()
    const loop = loopOf(cpp)
    expect(loop).toContain('    _wrSetLive_r(_wrLiveText_r_0, _rtcClockText(n_rtc_dateTime));')
    expect(loop).toContain('    _wrLive_r[0] = (float)(((float)(n_rtc_dateTime).second));')
    expect(cpp).toContain('const char *_rtcClockText(')
    expect(functionOf(cpp, '_wrSendState_r')).toContain('  body += F(",null,null]}");')
    const lamp = graph(design({ id: 'lit', type: 'Status Indicator', properties: { source: 'lit' } }, { id: 'level', type: 'Slider' }),
      [], [edge('out', 'display', 'r', 'display'), edge('r', 'remote:level', 'out', 'brightness')])
    expect(loopOf(lamp.cpp())).toContain('_wrLive_r[0] =')
  })

  it('stores a colour as one number and a switch as on or off', () => {
    const page = design({ id: 'tint', type: 'Colour Picker' }, { id: 'on', type: 'Toggle' }, { id: 'sw', type: 'Colour Swatch' }, { id: 'st', type: 'Status Indicator' })
    const loop = loopOf(graph(page, [], [edge('r', 'remote:tint', 'r', 'widget:sw:value'), edge('r', 'remote:on', 'r', 'widget:st:value')]).cpp())
    expect(loop).toContain('_wrLive_r[0] = (float)((((uint32_t)(n_r_remote_tint).r << 16) | ((uint32_t)(n_r_remote_tint).g << 8) | (uint32_t)(n_r_remote_tint).b));')
    expect(loop).toContain('_wrLive_r[1] = (n_r_remote_on) ? 1.0f : 0.0f;')
  })

  it('takes a number wired into a switch as on from a half, as the preview does', () => {
    const cpp = graph(design({ id: 'st', type: 'Status Indicator' }), [math()], [edge('math', 'result', 'r', 'widget:st:value')]).cpp()
    expect(loopOf(cpp)).toMatch(/_wrLive_r\[0\] = \(.*n_math_result.*>= 0\.5f.*\) \? 1\.0f : 0\.0f;/)
  })

  it('has no reading for a switch bound to a number, as the preview has none', () => {
    // A damaged file: the designer offers a switch only fields that are one.
    const cpp = graph(design({ id: 'st', type: 'Status Indicator', properties: { source: 'brightness' } }, { id: 'bar', type: 'Progress', properties: { source: 'lit' } }),
      [], [edge('out', 'display', 'r', 'display')]).cpp()
    expect(functionOf(cpp, '_wrSendState_r')).toContain(String.raw`\"l\":[null,`)
    expect(cpp).toContain('static float _wrLive_r[1] = { NAN };')
    expect(loopOf(cpp)).toContain('    _wrLive_r[0] = (float)(')
  })

  it('blanks a value from a board that stopped answering', () => {
    const lines = webRemoteLivePublicationCpp('r', [
      { widgetId: 'n', type: 'Progress', dataType: 'float', field: null }, { widgetId: 't', type: 'Text', dataType: 'string', field: null },
    ], [{ widgetId: 'n', role: 'value', expression: 'n_a', live: '_lnkUp0' }, { widgetId: 't', role: 'value', expression: 'n_b', live: '_lnkUp0' }])
    expect(lines).toContain('    _wrLive_r[0] = _lnkUp0 ? (float)(n_a) : NAN;')
    expect(lines).toContain(String.raw`    if (_lnkUp0) _wrSetLive_r(_wrLiveText_r_1, n_b); else _wrLiveText_r_1[0] = '\xFF';`)

    // The gate comes from the link a wire arrives over.
    const nodes = [node('board-root', 'Board'), node('board-2', 'Board'), node('enc', 'EncoderInput', { boardId: 'board-2' }),
      node('meter', 'TransportDisplay'), node('out', 'MatrixOutput')]
    const part = boardPartition(nodes, [edge('enc', 'position', 'meter', 'widget:n:value')], 'board-root')
    const incoming = new Map(part.edges.map((wire) => [`${wire.target}:${wire.targetHandle}`, { srcId: wire.source, srcPort: wire.sourceHandle! }]))
    const readings = displayInputReadings(part.nodes.find(({ id }) => id === 'meter')!, {
      p: {}, incoming, nodeMap: new Map(part.nodes.map((entry) => [entry.id, entry])), boardLink: boardLinkPlan(part.nodes),
      hasExplicitAudioInput: () => false, ledStatusEmit: () => undefined,
    }, [{ id: 'widget:n:value', dataType: 'float' }])
    expect(readings).toEqual([{ widgetId: 'n', role: 'value', expression: expect.stringMatching(/^n_/), live: expect.stringMatching(/^_lnkUp\d$/) }])
  })

  it('counts what it stores in the RAM estimate', () => {
    const page = design({ id: 'go', type: 'Button' }, READOUT, { id: 'words', type: 'Text', properties: { source: 'time' } }, { id: 'loose', type: 'Progress' }, { id: 'bars', type: 'Spectrum', properties: { bars: 10 } })
    const { nodes, edges, displayDocuments, cpp } = graph(page, [math(), node('rtc', 'RTCInput')], [
      edge('math', 'result', 'r', 'widget:temp:value'), edge('rtc', 'display', 'r', 'display')])
    const remote = nodes.find(({ id }) => id === 'r')!
    const wired = new Set(['widget:temp:value', 'display'])
    // The press, its hold timer and the server's flag; then a number, a text and the store's clock.
    expect(webRemoteRamBytes(remote.data.properties, wired)).toBe(12 + 4 + 64 + 4)
    // Without the wires, everything the page lists: the free Progress and ten bars in whole words.
    expect(webRemoteRamBytes(remote.data.properties)).toBe(12 + 4 + 64 + 4 + 4 + 12)
    expect(estimateFirmwareRam(nodes, edges, displayDocuments)!.webRemoteBytes).toBe(84)
    const statics = [...cpp().matchAll(/^static (float|uint32_t|char|uint8_t|bool) _wr\w+(?:\[(\d+)\])? =/gm)]
      .reduce((sum, [, type, count]) => sum + Number(count ?? 1) * (type === 'float' || type === 'uint32_t' ? 4 : 1), 0)
    expect(webRemoteRamBytes(remote.data.properties, wired)).toBeGreaterThanOrEqual(statics)
  })

  it('writes the reply with its own escaping, without the heap', () => {
    const { globals } = firmwareFor('r', [{ item: { widgetId: 't', type: 'Text', dataType: 'string', field: null }, readings: [reading('t', '""')] },
      { item: { widgetId: 'n', type: 'Progress', dataType: 'float', field: null }, readings: [reading('n', '1.0f')] }])
    expect(globals).toContain(String.raw`if (ch == '"' || ch == '\\') { body += '\\'; body += (char)ch; }`)
    expect(globals).toContain(String.raw`else if (ch < 0x20) { char esc[7]; snprintf(esc, sizeof(esc), "\\u%04x", ch); body += esc; }`)
    expect(globals).toContain(String.raw`if (_wrLiveText_r_0[0] == '\xFF') body += F("null");`)
    expect(globals).toContain('  if (!isfinite(value)) { body += F("null"); return; }')
    // `%f` allocates in newlib, and the small printf libraries have no 64-bit integers.
    expect(globals).not.toMatch(/%[0-9.]*f"|%ll/)
    expect(functionOf(globals, '_wrSendState_r')).not.toContain('String(')
  })
})

interface Fed { item: PhoneLiveItem; readings: PhoneLiveReading[] }
const reading = (widgetId: string, expression: string, role = 'value'): PhoneLiveReading => ({ widgetId, role, expression })

const CONTROL_PAGE = design(
  { id: 'level', type: 'Slider', properties: { min: -1000, max: 1000, step: 0.5, initial: -12.5 } },
  { id: 'name', type: 'Text Entry', properties: { text: 'Hi "you"' } },
)

function firmwareFor(id: string, fed: Fed[]) {
  const live = fed.map(({ item }) => item)
  const readings = fed.flatMap((entry) => entry.readings)
  const { globals } = webRemoteFirmware(id, { controls: phoneDocumentControls(CONTROL_PAGE) }, 'x', {
    design: { document: CONTROL_PAGE, art: {}, live }, fed: new Set(readings.map(({ widgetId }) => widgetId)),
  })
  return { globals, publish: webRemoteLivePublicationCpp(id, live, readings) }
}

const nativeGpp = spawnSync('g++', ['--version']).status === 0
const wslGpp = !nativeGpp && process.platform === 'win32'
  && spawnSync('wsl', ['--exec', 'g++', '--version']).status === 0
const compilerPath = (value: string) => (wslGpp
  ? value.replace(/\\/g, '/').replace(/^([a-z]):/i, (_, drive: string) => `/mnt/${drive.toLowerCase()}`)
  : value)

// The Arduino calls the emitted code makes. `String` counts the times it had to grow.
const ARDUINO = `#include <cmath>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <string>
using std::isfinite;
#define ESP32 1
#define FLS_NET_SUPPORTED 1
#define PROGMEM
#define constrain(v, lo, hi) ((v) < (lo) ? (lo) : (v) > (hi) ? (hi) : (v))
struct __FlashStringHelper;
#define F(text) (reinterpret_cast<const __FlashStringHelper *>(text))
static uint32_t now = 1000;
static uint32_t millis() { return now; }
static char *dtostrf(double value, int width, unsigned precision, char *out) { sprintf(out, "%*.*f", width, (int)precision, value); return out; }
static int grown = 0;
class String {
  std::string text; size_t room = 0;
  String &add(const std::string &more) { text += more; if (text.size() > room) { grown++; room = text.size(); } return *this; }
public:
  String(const char *from = "") : text(from), room(text.size()) {}
  void reserve(size_t bytes) { room = bytes; }
  String &operator+=(char c) { return add(std::string(1, c)); }
  String &operator+=(const char *more) { return add(more); }
  String &operator+=(const __FlashStringHelper *more) { return add(reinterpret_cast<const char *>(more)); }
  String &operator+=(int value) { return add(std::to_string(value)); }
  size_t length() const { return text.size(); }
  const char *c_str() const { return text.c_str(); }
  char operator[](unsigned at) const { return text[at]; }
  float toFloat() const { return (float)atof(text.c_str()); }
};
enum HTTPMethod { HTTP_GET, HTTP_POST };
static HTTPMethod asked = HTTP_GET;
static const char *bars = "";
struct WebServer {
  WebServer(int) {}
  HTTPMethod method() const { return asked; }
  String arg(const char *name) const { return String(name[0] == 'f' ? bars : ""); }
  void sendHeader(const char *, const char *) {}
  void send(int, const char *, const String &body) { printf("%s\\n", body.c_str()); }
  void send_P(int, const char *, const char *) {}
};
`

/** The replies of remotes fed these readings: before the first store, after it, and after it with the bars asked for. */
function run(remotes: Fed[][], helpers = ''): { replies: Record<string, unknown>[][]; grown: number } {
  const parts = remotes.map((fed, index) => ({ id: `r${index}`, ...firmwareFor(`r${index}`, fed) }))
  const dir = path.resolve(mkdtempSync(path.join(tmpdir(), 'remote-live-')))
  try {
    const source = path.join(dir, 'live.cpp')
    const exe = path.join(dir, nativeGpp && process.platform === 'win32' ? 'live.exe' : 'live')
    writeFileSync(source, [
      ARDUINO, helpers,
      ...parts.map(({ globals }) => globals),
      ...parts.map(({ id, publish }) => `static void store_${id}() {\n${publish.join('\n')}\n}`),
      'int main() {',
      ...parts.flatMap(({ id }) => [
        `  bars = ""; _wrSendState_${id}();`, `  store_${id}(); _wrSendState_${id}();`,
        `  bars = "1"; _wrSendState_${id}();`, `  asked = HTTP_POST; _wrSendState_${id}(); asked = HTTP_GET;`,
      ]),
      '  printf("%d\\n", grown);', '  return 0;', '}', '',
    ].join('\n'))
    const args = ['-std=c++17', '-Wall', '-Wextra', '-Werror', '-Wno-unused-function', '-Wno-unused-variable', source, '-o', exe]
    execFileSync(wslGpp ? 'wsl' : 'g++', wslGpp ? ['--exec', 'g++', ...args.map(compilerPath)] : args)
    const bytes = execFileSync(wslGpp ? 'wsl' : exe, wslGpp ? ['--exec', compilerPath(exe)] : [])
    // Fatal: a reply that is not UTF-8 fails here.
    const lines = new TextDecoder('utf-8', { fatal: true }).decode(bytes).trimEnd().split(/\r?\n/)
    const replies = parts.map((_, index) => lines.slice(index * 4, index * 4 + 4).map((line) => JSON.parse(line)))
    return { replies, grown: Number(lines.at(-1)) }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

const cppText = (text: string) => JSON.stringify(text)

/** A table row's value as the graph's C++ has it. Nothing for a row with nothing to read, which a sketch does not feed. */
function rowReadings(row: PhoneLiveVector, id: string, index: number): { readings: PhoneLiveReading[]; helper: string } {
  const { value, item: { dataType } } = row
  const one = (expression: string) => ({ readings: [reading(id, expression)], helper: '' })
  const none = { readings: [], helper: '' }
  if (value === null) return none
  switch (dataType) {
    case 'float': return one(typeof value === 'boolean' ? String(value) : Number.isNaN(value) ? 'NAN'
      : Number.isFinite(Math.fround(value as number)) ? `(float)${String(value)}` : 'INFINITY')
    case 'bool': return one(String(value))
    // A CRGB holds three bytes, so only a colour that is one gets here.
    case 'color': return row.encoded === null ? none : one(`${row.encoded}u`)
    case 'string': return one(cppText(value as string))
    case 'patternselect': {
      const shown = shownPattern(value)
      return { helper: '', readings: [reading(id, cppText(shown?.name ?? '')), reading(id, `${shown?.place ?? 0}.0f`, 'patternIndex'), reading(id, `${shown?.count ?? 0}.0f`, 'patternCount')] }
    }
    case 'audio': {
      const bins = (value as { detectorSpectrum: number[] }).detectorSpectrum
      return { readings: [reading(id, `bins${index}`)], helper: `static const float bins${index}[32] = { ${bins.map((bin) => (Number.isNaN(bin) ? 'NAN' : bin)).join(', ')} };\n` }
    }
  }
}

describe.skipIf(!nativeGpp && !wslGpp)('the reply on the host', () => {
  it('answers with the encoded table', () => {
    // Sixteen rows to a remote, one Spectrum each.
    const rows = PHONE_LIVE_VECTORS.map((row, index) => ({ row, id: `w${index}`, ...rowReadings(row, `w${index}`, index) }))
    const remotes: (typeof rows)[] = []
    for (const entry of rows) {
      const room = remotes.find((held) => held.length < 16
        && !(entry.row.bars !== undefined && held.some(({ row }) => row.bars !== undefined)))
      if (room) room.push(entry); else remotes.push([entry])
    }
    const { replies, grown } = run(remotes.map((held) => held.map(({ row, id, readings }) => ({ item: { ...row.item, widgetId: id }, readings }))),
      rows.map(({ helper }) => helper).join(''))
    remotes.forEach((held, index) => {
      const [before, after, withBars, set] = replies[index]
      const encoded = held.map(({ row }) => (typeof row.value === 'number' && !Number.isFinite(Math.fround(row.value)) ? null : row.encoded))
      held.forEach(({ row }, slot) => expect((after.l as unknown[])[slot], row.name).toEqual(encoded[slot]))
      expect(before.l).toEqual(held.map(() => null))
      expect(after.c).toEqual([-12.5, 'Hi "you"'])
      expect('f' in after || 'f' in set).toBe(false)
      expect(set).toEqual(after)
      const spectrum = held.find(({ row }) => row.bars !== undefined)
      expect(withBars.f).toEqual(spectrum?.row.bars)
    })
    expect(grown).toBe(0)
  }, 120_000)

  it('rounds as the preview rounds, ties and large numbers too', () => {
    const values = [0.03125, -0.03125, 0.00005, -0.00004, 0.99996, -0.99996, 99999.9999, 429496.71875, 4000000.5, 16777217,
      3999999744, 4000000000, 4294967296, 1e12, -3.4e38, 1e-30].map(Math.fround)
    const item = (id: string): PhoneLiveItem => ({ widgetId: id, type: 'Progress', dataType: 'float', field: null })
    const { replies } = run([values.map((value, index) => ({ item: item(`w${index}`), readings: [reading(`w${index}`, `(float)${value}`)] }))])
    expect(replies[0][1].l).toEqual(values.map((value) => encodePhoneLiveValue(item('x'), value)))
  }, 60_000)

  it('keeps text whole, valid and inside the room it reserved', () => {
    const item = (id: string): PhoneLiveItem => ({ widgetId: id, type: 'Text', dataType: 'string', field: null })
    const texts: [cpp: string, expected: string][] = [
      ['"\\001\\037\\177\\t"', '\u0001\u001f\u007f\t'],
      [`"${'\\001'.repeat(80)}"`, '\u0001'.repeat(63)],
      ['"\\\\ \\" </script>"', '\\ " </script>'],
      // Latin-1 from a file tag, a lone continuation, a cut character, an overlong one, a surrogate, past the last.
      ['"caf\\351"', 'caf?'], ['"\\200x"', '?x'], ['"a\\342\\202"', 'a??'], ['"\\300\\257"', '??'],
      ['"\\355\\240\\200"', '???'], ['"\\364\\220\\200\\200"', '????'], ['"\\374\\204\\200\\200"', '????'],
      [cppText(`${'é'.repeat(31)}é`), 'é'.repeat(31)], [cppText('漢'.repeat(30)), '漢'.repeat(21)], [cppText('😀'.repeat(20)), '😀'.repeat(15)],
    ]
    const full = (index: number) => ({ item: item(`w${index}`), readings: [reading(`w${index}`, texts[1][0])] })
    const { replies, grown } = run([
      texts.map(([cpp], index) => ({ item: item(`w${index}`), readings: [reading(`w${index}`, cpp)] })),
      Array.from({ length: 16 }, (_, index) => full(index)),
    ])
    expect(replies[0][1].l).toEqual(texts.map(([, expected]) => expected))
    expect(replies[1][1].l).toEqual(Array.from({ length: 16 }, () => '\u0001'.repeat(63)))
    expect(grown).toBe(0)
  }, 60_000)
})

it('holds a damaged list to the items a page may have', () => {
  expect(heldPhoneLive([null, { widgetId: 'a', type: 'Text' }])[0]).toBeNull()
  const page = design(READOUT)
  const { nodes, edges, displayDocuments } = graph(page, [math()], [edge('math', 'result', 'r', 'widget:temp:value')])
  const damaged = nodes.map((entry) => (entry.id !== 'r' ? entry : {
    ...entry, data: { ...entry.data, properties: { ...entry.data.properties, phoneLive: [7, ...(entry.data.properties.phoneLive as unknown[])] } },
  }))
  expect(functionOf(generateCpp(damaged, edges, {}, { displayDocuments }), '_wrSendState_r'))
    .toContain('null,");\n  _wrJsonNumber_r(body, _wrLive_r[0]);')
})
