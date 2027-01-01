/*
 * Firmware for a Web Remote: the phone page in flash, its state, and a small
 * HTTP server that never holds up the LED loop.
 *
 * The server is the core library one on each platform (`WebServer` on ESP32,
 * `ESP8266WebServer` on ESP8266), so a build needs nothing installed. It
 * starts the first time the shared network connection comes up, through
 * `_netEnsureConnected()`/`_netConnected()` from networkCpp.ts, and from then
 * on `handleClient()` serves at most one waiting request per pass.
 *
 * Three routes: `/` sends the page `webRemotePageHtml` built (the same text
 * the studio's phone preview loads), `/s` the state as a JSON array, and a
 * POST to `/set` one control's new value and answers as `/s` does. With a page
 * design the array comes with the page's revision (`PhoneState`), so a page
 * left open across an upload loads itself again instead of driving controls
 * whose numbers moved. That page is never cached, or it would reload for ever.
 * Both inputs of `/set` are bounded before anything reads them: the index must
 * be one or two digits naming a control, the value a short finite number, and
 * each control clamps and snaps it to its own range exactly as the preview
 * does (`webRemoteQuantize`).
 *
 * A Button is true while held. The page repeats its press every 400 ms, and
 * one not repeated for 1.5 s reads as released, so a dropped release (a phone
 * locked mid-press, a lost packet) cannot latch it on.
 *
 * Every table and function here is emitted only for a remote that uses it:
 * no quantiser without a ranged control, no hold timer without a Button, no
 * hue helper without a Colour Picker.
 *
 * A sketch also sends the page's live items. The remote's block runs before the
 * graph and the LED output, so what the page shows is stored after them
 * (`webRemoteLivePublicationCpp`), at most every 50 ms, and a request reads
 * the store. Both run in `loop()`, which is where every sketch serves the page,
 * so nothing guards the store. A reading is the same value
 * `encodePhoneLiveValue` gives in the preview: NAN in the store is no reading,
 * and so is a text whose first byte is 0xFF, which no UTF-8 text holds.
 */

import { cppComment, cppStringLiteral, floatLit, safeId } from '../cppLiterals'
import {
  normalizeWebRemoteControls,
  webRemoteControlDataType,
  webRemoteControlKind,
  webRemoteMdnsName,
  webRemotePortId,
  webRemoteStartState,
  webRemoteStateRange,
  webRemoteTitle,
  type WebRemoteControl,
} from '../../state/peripherals/webRemote'
import { webRemotePageHtml } from '../../state/peripherals/webRemotePage'
import { webRemotePageRevision, type PhonePageDesign } from '../../state/peripherals/phonePage/phonePageHtml'
import { DISPLAY_TEXT_ENTRY_MAX_BYTES, displayPickerTone } from '../../state/displays/displayRegistry'
import { PHONE_LIVE_LIMITS, type PhoneLiveItem } from '../../state/displays/phoneLive'
import type { StudioNode } from '../../state/graphStore'
import type { PhoneLiveReading } from '../displays/displayInputExpressions'
import type { ControlInputEmission } from '../controlInputCpp'
import { networkSketchCpp } from './networkCpp'
import { boardNetworkIdentity, networkBoardIn } from '../../state/peripherals/boardNetwork'

/** How long a held Button may go unrepeated before it reads as released. */
export const WEB_REMOTE_HOLD_TIMEOUT_MS = 1500

/** The least time between two stores of the live values. */
const LIVE_STORE_MS = 50

export interface WebRemoteFirmwareOptions {
  design?: PhonePageDesign
  /**
   * The live widgets this sketch stores a reading for
   * (`webRemoteLivePublicationCpp`); every other one is sent as null. Without
   * it the sketch sends no live values at all.
   */
  fed?: ReadonlySet<string>
}

export interface WebRemoteFirmware {
  /** One block: the platform's server and mDNS headers. */
  include: string
  /** File scope: the page, the state and the request handlers. */
  globals: string
  /** `setup()` lines: the routes. The server itself starts once the network is up. */
  setup: string[]
  /** `loop()` lines: service the server, then declare each control's output. */
  loop: string[]
  /** Each output port's graph type. */
  outputs: Record<string, 'bool' | 'float' | 'color' | 'string'>
}

export const WEB_REMOTE_INCLUDES_CPP = [
  `#if defined(ESP32)`,
  `#include <WebServer.h>`,
  `#include <ESPmDNS.h>`,
  `#elif defined(ESP8266)`,
  `#include <ESP8266WebServer.h>`,
  `#include <ESP8266mDNS.h>`,
  `#endif`,
].join('\n')

/** The page as adjacent C string literals, one source line per page line. */
export function webRemotePageCpp(page: string): string {
  return page.split('\n').map((line, index, lines) => (
    `  ${cppStringLiteral(index < lines.length - 1 ? `${line}\n` : line)}`
  )).join('\n')
}

function startLiteral(control: WebRemoteControl): string {
  const start = webRemoteStartState(control)
  // A text control's number is unused; its text lives in its own buffer.
  return floatLit(typeof start === 'boolean' ? (start ? 1 : 0) : typeof start === 'number' ? start : 0)
}

/** A text control's buffer: the bounded text plus its terminator. */
const TEXT_BYTES = DISPLAY_TEXT_ENTRY_MAX_BYTES + 1

/** A live text's buffer: the bounded text plus its terminator. */
const LIVE_TEXT_BYTES = PHONE_LIVE_LIMITS.textBytes + 1

/** Where one live item is kept, or null for one with no reading. */
type LiveSlot =
  | { kind: 'number' | 'bool'; at: number }
  | { kind: 'text'; buffer: string }
  | { kind: 'pattern'; buffer: string; at: number }
  | { kind: 'bars'; bars: number }

/** The store of a remote's live values, one slot for each item, and how many numbers it holds. */
function liveStore(id: string, items: readonly (PhoneLiveItem | null)[], fed: ReadonlySet<string>) {
  let numbers = 0
  const slots = items.map((item, index): LiveSlot | null => {
    if (!item || !fed.has(item.widgetId)) return null
    const buffer = `_wrLiveText_${id}_${index}`
    switch (item.dataType) {
      case 'string': return { kind: 'text', buffer }
      case 'patternselect': return { kind: 'pattern', buffer, at: (numbers += 2) - 2 }
      case 'audio': return { kind: 'bars', bars: item.bars! }
      case 'bool': return { kind: 'bool', at: numbers++ }
      // A colour is three bytes, which a float holds exactly.
      case 'float':
      case 'color': return { kind: 'number', at: numbers++ }
    }
  })
  return { slots, numbers }
}

/** The most characters a stored number prints: a float is under 3.5e38. */
const NUMBER_CHARS = 40
/** The most characters a text prints: its quotes, and every byte as \u00XX. */
const textChars = (bytes: number) => bytes * 6 + 2

/** The most characters the live part of a reply holds, the bars and the braces among them. */
function liveReplyChars(slots: readonly (LiveSlot | null)[]): number {
  const text = textChars(PHONE_LIVE_LIMITS.textBytes)
  return slots.reduce((sum, slot) => {
    const chars = slot?.kind === 'number' ? NUMBER_CHARS : slot?.kind === 'text' ? text
      : slot?.kind === 'pattern' ? text + 2 * NUMBER_CHARS + 4
        : slot?.kind === 'bars' ? 'null'.length + slot.bars * '255,'.length : 'null'.length
    return sum + chars + 1
  }, '],"l":[],"f":null}'.length)
}

/** A designed page's reply up to its controls' values: the page's revision, then their list. */
const replyOpeningText = (revision: string) => JSON.stringify({ r: revision, c: [] }).slice(0, -2)

/**
 * The most characters a reply with live values holds, which is the memory a
 * sketch asks for in one piece to build it. `fed` are the live widgets it has
 * a reading for.
 */
export function webRemoteLiveReplyChars(
  controls: readonly WebRemoteControl[],
  items: readonly (PhoneLiveItem | null)[],
  fed: ReadonlySet<string>,
): number {
  // A revision is eight hex digits, whichever page it is of.
  return replyOpeningText('00000000').length + liveReplyChars(liveStore('', items, fed).slots) + controls.reduce((sum, control) => {
    const { min, max } = webRemoteStateRange(control)
    return sum + 1 + (webRemoteControlKind(control.type) === 'text'
      ? textChars(TEXT_BYTES - 1) : Math.max(min.toFixed(4).length, max.toFixed(4).length))
  }, 0)
}

/** Fixed text and statements that build a reply, neighbouring text joined into one flash string. */
function replyCpp(parts: readonly (string | { cpp: string[] })[]): string[] {
  const lines: string[] = []
  let text = ''
  const flush = () => {
    if (text.length === 1) lines.push(`  body += '${text}';`)
    else if (text) lines.push(`  body += F(${cppStringLiteral(text)});`)
    text = ''
  }
  for (const part of parts) {
    if (typeof part === 'string') { text += part; continue }
    flush()
    lines.push(...part.cpp)
  }
  flush()
  return lines
}

/** The end of a reply with live values: the controls' closing bracket, `l`, and `f` when it is asked for. */
function liveReplyCpp(id: string, items: readonly (PhoneLiveItem | null)[], slots: readonly (LiveSlot | null)[]): string[] {
  const number = (at: number) => `_wrJsonNumber_${id}(body, _wrLive_${id}[${at}]);`
  const parts: (string | { cpp: string[] })[] = ['],"l":[']
  slots.forEach((slot, index) => {
    if (index > 0) parts.push(',')
    if (!slot || slot.kind === 'bars') parts.push('null')
    else if (slot.kind === 'text') {
      parts.push({ cpp: [`  if (${slot.buffer}[0] == '\\xFF') body += F("null");`, `  else _wrJsonText_${id}(body, ${slot.buffer});`] })
    } else if (slot.kind === 'pattern') {
      parts.push({ cpp: [
        `  if (${slot.buffer}[0] == '\\xFF') body += F("null");`,
        `  else {`,
        `    body += '[';`,
        `    _wrJsonText_${id}(body, ${slot.buffer});`,
        `    body += ',';`,
        `    ${number(slot.at)}`,
        `    body += ',';`,
        `    ${number(slot.at + 1)}`,
        `    body += ']';`,
        `  }`,
      ] })
    } else parts.push({ cpp: [`  ${number(slot.at)}`] })
  })
  parts.push(']')
  if (items.some((item) => item?.type === 'Spectrum')) {
    const bars = slots.find((slot) => slot?.kind === 'bars')
    parts.push({ cpp: [
      `  if (_wrServer_${id}.method() == HTTP_GET && _wrServer_${id}.arg("f").length() > 0) {`,
      ...(bars?.kind === 'bars' ? [
        `    body += F(",\\"f\\":[");`,
        `    for (int bar = 0; bar < ${bars.bars}; bar++) {`,
        `      if (bar) body += ',';`,
        `      body += (int)_wrSpectrum_${id}[bar];`,
        `    }`,
        `    body += ']';`,
      ] : [`    body += F(",\\"f\\":null");`]),
      `  }`,
    ] })
  }
  return replyCpp([...parts, '}'])
}

/** The store itself, before its first reading, and the functions that fill and read it. */
function liveGlobalsCpp(id: string, { slots, numbers }: ReturnType<typeof liveStore>, printsNumbers: boolean): string[] {
  const buffers = slots.flatMap((slot) => (slot?.kind === 'text' || slot?.kind === 'pattern' ? [slot.buffer] : []))
  return [
    ...(slots.some(Boolean) ? [`// What the page shows, stored after the graph; NAN and a first byte of 0xFF are no reading.`] : []),
    ...(numbers > 0 ? [`static float _wrLive_${id}[${numbers}] = { ${Array.from({ length: numbers }, () => 'NAN').join(', ')} };`] : []),
    ...buffers.map((buffer) => `static char ${buffer}[${LIVE_TEXT_BYTES}] = "\\xFF";`),
    ...slots.flatMap((slot) => (slot?.kind === 'bars' ? [`static uint8_t _wrSpectrum_${id}[${slot.bars}] = {};`] : [])),
    ...(slots.some(Boolean) ? [`static uint32_t _wrLiveMs_${id} = 0;`] : []),
    ...(buffers.length > 0 ? [
      `// A reading's text, cut on a whole character to the buffer. A byte that is not UTF-8 is a '?'.`,
      `static void _wrSetLive_${id}(char *dst, const char *src) {`,
      `  size_t out = 0;`,
      `  while (*src) {`,
      `    unsigned char lead = (unsigned char)*src;`,
      `    size_t width = lead < 0x80 ? 1 : lead >= 0xF0 ? 4 : lead >= 0xE0 ? 3 : 2;`,
      `    if (width > 1) {`,
      `      uint32_t code = lead & (0xFFu >> (width + 1));`,
      `      bool valid = lead >= 0xC2 && lead <= 0xF4;`,
      `      for (size_t k = 1; valid && k < width; k++) {`,
      `        valid = ((unsigned char)src[k] & 0xC0) == 0x80;`,
      `        code = (code << 6) | ((unsigned char)src[k] & 0x3F);`,
      `      }`,
      `      if (width == 3) valid = valid && code >= 0x800 && (code < 0xD800 || code > 0xDFFF);`,
      `      if (width == 4) valid = valid && code >= 0x10000 && code <= 0x10FFFF;`,
      `      if (!valid) width = 0;`,
      `    }`,
      `    if (out + (width ? width : 1) > ${PHONE_LIVE_LIMITS.textBytes}) break;`,
      `    if (width) memcpy(dst + out, src, width);`,
      `    else { dst[out] = '?'; width = 1; }`,
      `    out += width;`,
      `    src += width;`,
      `  }`,
      `  dst[out] = 0;`,
      `}`,
    ] : []),
    ...(printsNumbers ? [
      `// A number as JSON: four decimals, half away from zero as the preview rounds, null when it is not one.`,
      `static void _wrJsonNumber_${id}(String &body, float value) {`,
      `  if (!isfinite(value)) { body += F("null"); return; }`,
      `  char text[48];`,
      `  double size = fabs((double)value);`,
      `  // From here a float has no decimals, and its digits pass 32 bits.`,
      `  if (size >= 4000000000.0) { body += dtostrf(value, 1, 0, text); return; }`,
      `  uint32_t whole = (uint32_t)size;`,
      `  uint32_t part = (uint32_t)((size - whole) * 10000.0 + 0.5);`,
      `  if (part == 10000u) { whole++; part = 0; }`,
      `  int n = snprintf(text, sizeof(text), "%s%lu", value < 0.0f && (whole || part) ? "-" : "", (unsigned long)whole);`,
      `  if (part) snprintf(text + n, sizeof(text) - n, ".%04lu", (unsigned long)part);`,
      `  body += text;`,
      `}`,
    ] : []),
  ]
}

/**
 * `loop()` lines that store what the page shows, for after the graph and the
 * LED output. `items` are the node's own (`heldPhoneLive`), and `readings`
 * those of the widgets given to `webRemoteFirmware` as `fed`. A reading from
 * another board is stored as none while that board is not heard.
 */
export function webRemoteLivePublicationCpp(
  id: string,
  items: readonly (PhoneLiveItem | null)[],
  readings: readonly PhoneLiveReading[],
): string[] {
  const { slots } = liveStore(id, items, new Set(readings.map(({ widgetId }) => widgetId)))
  const stores = slots.flatMap((slot, index) => {
    if (!slot) return []
    const take = (role: string) => readings.find((entry) => entry.widgetId === items[index]!.widgetId && entry.role === role)!
    const { expression, live } = take('value')
    const number = (at: number, value: string) => `    _wrLive_${id}[${at}] = ${live ? `${live} ? ${value} : NAN` : value};`
    switch (slot.kind) {
      case 'number': return [number(slot.at, `(float)(${expression})`)]
      case 'bool': return [number(slot.at, `${live ? '(' : ''}(${expression}) ? 1.0f : 0.0f${live ? ')' : ''}`)]
      case 'text': {
        const store = `_wrSetLive_${id}(${slot.buffer}, ${expression});`
        return [live ? `    if (${live}) ${store} else ${slot.buffer}[0] = '\\xFF';` : `    ${store}`]
      }
      case 'pattern': {
        const count = take('patternCount').expression
        return [
          `    if (${live ? `${live} && ` : ''}(float)(${count}) >= 1.0f) _wrSetLive_${id}(${slot.buffer}, ${expression}); else ${slot.buffer}[0] = '\\xFF';`,
          `    _wrLive_${id}[${slot.at}] = (float)(${take('patternIndex').expression});`,
          `    _wrLive_${id}[${slot.at + 1}] = (float)(${count});`,
        ]
      }
      case 'bars': return [
        `    for (int bar = 0; bar < ${slot.bars}; bar++) {`,
        `      int lo = bar * 32 / ${slot.bars}, next = (bar + 1) * 32 / ${slot.bars}, hi = next > lo ? next : lo + 1;`,
        `      float sum = 0.0f;`,
        `      for (int bin = lo; bin < hi; bin++) sum += isfinite(${expression}[bin]) ? ${expression}[bin] : 0.0f;`,
        `      _wrSpectrum_${id}[bar] = (uint8_t)lroundf(constrain(sum / (float)(hi - lo), 0.0f, 1.0f) * 255.0f);`,
        `    }`,
      ]
    }
  })
  if (stores.length === 0) return []
  return [
    `#if FLS_NET_SUPPORTED`,
    `  // Web Remote: what its page shows, stored for the next request.`,
    `  if ((uint32_t)(millis() - _wrLiveMs_${id}) >= ${LIVE_STORE_MS}u) {`,
    `    _wrLiveMs_${id} = millis();`,
    ...stores,
    `  }`,
    `#endif`,
  ]
}

/** Each output port's graph type, which needs no page built. */
export function webRemoteOutputTypes(properties: Record<string, unknown>): WebRemoteFirmware['outputs'] {
  return Object.fromEntries(normalizeWebRemoteControls(properties.controls)
    .map((control) => [webRemotePortId(control.id), webRemoteControlDataType(control.type)]))
}

/**
 * The firmware for one Web Remote node. `id` is the node's C++-safe id,
 * `hostname` the shared connection's hostname (announced over mDNS), `design`
 * the page to serve in place of the list.
 */
export function webRemoteFirmware(
  id: string,
  properties: Record<string, unknown>,
  hostname: unknown,
  { design, fed }: WebRemoteFirmwareOptions = {},
): WebRemoteFirmware {
  const controls = normalizeWebRemoteControls(properties.controls)
  const count = Math.max(1, controls.length)
  const page = webRemotePageHtml(properties.title, controls, design)
  // F(): a plain literal would sit in an ESP8266's RAM.
  const replyOpening = design ? replyOpeningText(webRemotePageRevision(page)) : ''
  const v = (port: string) => `n_${id}_${safeId(port)}`
  const val = `_wrVal_${id}`
  const server = `_wrServer_${id}`
  const presses = controls.map((control, index) => ({ control, index }))
    .filter(({ control }) => webRemoteControlKind(control.type) === 'press')
  const ranged = controls.some((control) => {
    const kind = webRemoteControlKind(control.type)
    return kind !== 'press' && kind !== 'latch'
  })
  const hues = controls.some((control) => webRemoteControlKind(control.type) === 'hue')
  const texts = controls.map((control, index) => ({ control, index }))
    .filter(({ control }) => webRemoteControlKind(control.type) === 'text')
  const textBuffer = (index: number) => `_wrText_${id}_${index}`

  const items = design && fed ? design.live : []
  const store = items.length > 0 ? liveStore(id, items, fed!) : null
  const storesText = store?.slots.some((slot) => slot?.kind === 'text' || slot?.kind === 'pattern') === true
  // With live values a phone asks up to ten times a second, so a reply makes
  // one allocation, sized for the longest there can be, and no temporary String.
  const replyChars = store
    ? webRemoteLiveReplyChars(controls, items, fed!)
    : count * 10 + texts.length * TEXT_BYTES + 2 + replyOpening.length
  const numberOf = (expression: string) => (store
    ? `_wrJsonNumber_${id}(body, ${expression});` : `body += String(${expression}, 4);`)

  const cases = controls.map((control, index) => {
    const kind = webRemoteControlKind(control.type)
    const note = `// ${cppComment(control.label)}`
    if (kind === 'press') {
      return `    case ${index}: ${val}[${index}] = v >= 0.5f ? 1.0f : 0.0f; if (v >= 0.5f) _wrHeldMs_${id}_${index} = millis(); break;  ${note}`
    }
    if (kind === 'latch') return `    case ${index}: ${val}[${index}] = v >= 0.5f ? 1.0f : 0.0f; break;  ${note}`
    if (kind === 'text') return null
    const range = webRemoteStateRange(control)
    return `    case ${index}: ${val}[${index}] = _wrQuantize_${id}(v, ${floatLit(range.min, 6)}, ${floatLit(range.max, 6)}, ${floatLit(range.step, 6)}); break;  ${note}`
  })

  const numericCases = cases.filter((line): line is string => line !== null)

  const globals = [
    `// Web Remote "${cppComment(webRemoteTitle(properties.title))}": a phone control page served over Wi-Fi.`,
    `static const char _wrPage_${id}[] PROGMEM =`,
    `${webRemotePageCpp(page)};`,
    `static float ${val}[${count}] = { ${controls.length > 0 ? controls.map(startLiteral).join(', ') : '0.0f'} };`,
    ...texts.map(({ control, index }) => (
      `static char ${textBuffer(index)}[${TEXT_BYTES}] = ${cppStringLiteral(webRemoteStartState(control))};  // ${cppComment(control.label)}`
    )),
    ...(hues ? [
      `// The six-sector HSV every Colour Picker shares (displayHueColor), packed 0xRRGGBB.`,
      `static uint32_t _wrHueRgb_${id}(float hue, float saturation, float value) {`,
      `  float h = fmodf(fmodf(isfinite(hue) ? hue : 0.0f, 360.0f) + 360.0f, 360.0f) / 60.0f;`,
      `  float v = constrain(value, 0.0f, 1.0f);`,
      `  float c = v * constrain(saturation, 0.0f, 1.0f);`,
      `  float x = c * (1.0f - fabsf(fmodf(h, 2.0f) - 1.0f));`,
      `  float r = 0.0f, g = 0.0f, b = 0.0f;`,
      `  switch ((int)h) {`,
      `    case 0: r = c; g = x; break;`,
      `    case 1: r = x; g = c; break;`,
      `    case 2: g = c; b = x; break;`,
      `    case 3: g = x; b = c; break;`,
      `    case 4: r = x; b = c; break;`,
      `    default: r = c; b = x; break;`,
      `  }`,
      `  float m = v - c;`,
      `  return ((uint32_t)lroundf((r + m) * 255.0f) << 16) | ((uint32_t)lroundf((g + m) * 255.0f) << 8) | (uint32_t)lroundf((b + m) * 255.0f);`,
      `}`,
    ] : []),
    `#if FLS_NET_SUPPORTED`,
    `#if defined(ESP32)`,
    `static WebServer ${server}(80);`,
    `#else`,
    `static ESP8266WebServer ${server}(80);`,
    `#endif`,
    `static bool _wrStarted_${id} = false;`,
    ...presses.map(({ index }) => `static uint32_t _wrHeldMs_${id}_${index} = 0;`),
    ...(ranged ? [
      `// Clamp into range and snap to the step from the minimum, as the page and preview do.`,
      `static float _wrQuantize_${id}(float v, float lo, float hi, float step) {`,
      `  v = constrain(v, lo, hi);`,
      `  if (step > 0.0f) v = lo + roundf((v - lo) / step) * step;`,
      `  return constrain(v, lo, hi);`,
      `}`,
    ] : []),
    ...(store ? liveGlobalsCpp(id, store, store.numbers > 0 || controls.length > texts.length) : []),
    ...(texts.length > 0 ? [
      `// Confirmed text, held to the field: at most maxChars characters and the`,
      `// buffer's bytes, cut on a whole UTF-8 character, one line (a run of line`,
      `// breaks is one space), as displayTextEntryClamp holds it in the preview.`,
      `static void _wrSetText_${id}(char *dst, const String &src, int maxChars) {`,
      `  const char *text = src.c_str();`,
      `  size_t len = src.length(), n = 0, out = 0;`,
      `  int chars = 0;`,
      `  bool lineBreak = false;`,
      `  while (n < len) {`,
      `    unsigned char ch = (unsigned char)text[n];`,
      String.raw`    if (ch == '\r' || ch == '\n') {`,
      `      if (!lineBreak) {`,
      `        if (chars >= maxChars || out + 1 > ${TEXT_BYTES - 1}) break;`,
      `        dst[out++] = ' ';`,
      `        chars++;`,
      `      }`,
      `      lineBreak = true;`,
      `      n++;`,
      `      continue;`,
      `    }`,
      `    lineBreak = false;`,
      `    size_t width = ch < 0x80 ? 1 : ch >= 0xF0 ? 4 : ch >= 0xE0 ? 3 : ch >= 0xC0 ? 2 : 1;`,
      `    if (chars >= maxChars || out + width > ${TEXT_BYTES - 1} || n + width > len) break;`,
      `    memcpy(dst + out, text + n, width);`,
      `    out += width;`,
      `    n += width;`,
      `    chars++;`,
      `  }`,
      `  dst[out] = 0;`,
      `}`,
    ] : []),
    ...(texts.length > 0 || storesText ? [
      `// One text as a JSON string: quotes and backslashes escaped, control bytes as \\u00XX.`,
      `static void _wrJsonText_${id}(String &body, const char *text) {`,
      `  body += '"';`,
      `  for (const char *p = text; *p; p++) {`,
      `    unsigned char ch = (unsigned char)*p;`,
      String.raw`    if (ch == '"' || ch == '\\') { body += '\\'; body += (char)ch; }`,
      String.raw`    else if (ch < 0x20) { char esc[7]; snprintf(esc, sizeof(esc), "\\u%04x", ch); body += esc; }`,
      `    else body += (char)ch;`,
      `  }`,
      `  body += '"';`,
      `}`,
    ] : []),
    `// A control index: one or two digits naming a control, else -1.`,
    `static int _wrIndex_${id}(const String &text) {`,
    `  if (text.length() < 1 || text.length() > 2) return -1;`,
    `  int index = 0;`,
    `  for (unsigned int k = 0; k < text.length(); k++) {`,
    `    char digit = text[k];`,
    `    if (digit < '0' || digit > '9') return -1;`,
    `    index = index * 10 + (digit - '0');`,
    `  }`,
    `  return index < ${controls.length} ? index : -1;`,
    `}`,
    `static void _wrSendState_${id}() {`,
    `  String body;`,
    `  body.reserve(${replyChars});`,
    design ? `  body += F(${cppStringLiteral(replyOpening)});` : `  body += '[';`,
    ...(store && controls.length === 0 ? [] : texts.length === 0 ? [
      `  for (int i = 0; i < ${controls.length}; i++) {`,
      `    if (i) body += ',';`,
      `    ${numberOf(`${val}[i]`)}`,
      `  }`,
    ] : controls.flatMap((control, index) => [
      ...(index > 0 ? [`  body += ',';`] : []),
      webRemoteControlKind(control.type) === 'text'
        ? `  _wrJsonText_${id}(body, ${textBuffer(index)});`
        : `  ${numberOf(`${val}[${index}]`)}`,
    ])),
    ...(store ? liveReplyCpp(id, items, store.slots) : [design ? `  body += F("]}");` : `  body += ']';`]),
    `  ${server}.sendHeader("Cache-Control", "no-store");`,
    `  ${server}.send(200, "application/json", body);`,
    `}`,
    `static void _wrSendPage_${id}() {`,
    ...(design ? [`  ${server}.sendHeader("Cache-Control", "no-store");`] : []),
    `  ${server}.send_P(200, "text/html", _wrPage_${id});`,
    `}`,
    `static void _wrNotFound_${id}() {`,
    `  ${server}.send(404, "text/plain", "Not found");`,
    `}`,
    `static void _wrHandleSet_${id}() {`,
    `  int i = _wrIndex_${id}(${server}.arg("i"));`,
    `  String raw = ${server}.arg("v");`,
    ...(texts.length > 0 ? [
      // Text is taken whole, then cut to the field; four bytes a character
      // is the most an over-long request can usefully carry.
      `  if (i < 0 || raw.length() > ${TEXT_BYTES * 4}) {`,
      `    ${server}.send(400, "text/plain", "Bad control");`,
      `    return;`,
      `  }`,
      `  switch (i) {`,
      ...texts.map(({ control, index }) => (
        `    case ${index}: _wrSetText_${id}(${textBuffer(index)}, raw, ${webRemoteStateRange(control).max}); _wrSendState_${id}(); return;  // ${cppComment(control.label)}`
      )),
      `  }`,
    ] : []),
    `  float v = raw.toFloat();`,
    `  if (i < 0 || raw.length() == 0 || raw.length() > 16 || !isfinite(v)) {`,
    `    ${server}.send(400, "text/plain", "Bad control");`,
    `    return;`,
    `  }`,
    ...(numericCases.length > 0 ? [`  switch (i) {`, ...numericCases, `  }`] : []),
    `  _wrSendState_${id}();`,
    `}`,
    `#endif`,
    ``,
  ].join('\n')

  const setup = [
    `#if FLS_NET_SUPPORTED`,
    `  ${server}.on("/", HTTP_GET, _wrSendPage_${id});`,
    `  ${server}.on("/s", HTTP_GET, _wrSendState_${id});`,
    `  ${server}.on("/set", HTTP_POST, _wrHandleSet_${id});`,
    `  ${server}.onNotFound(_wrNotFound_${id});`,
    `#endif`,
  ]

  const outputLines = controls.map((control, index) => {
    const port = webRemotePortId(control.id)
    const dataType = webRemoteControlDataType(control.type)
    if (dataType === 'bool') return `  bool ${v(port)} = ${val}[${index}] >= 0.5f;`
    if (dataType === 'string') return `  const char *${v(port)} = ${textBuffer(index)};`
    if (dataType === 'color') {
      const tone = displayPickerTone(control)
      return `  CRGB ${v(port)} = CRGB(_wrHueRgb_${id}(${val}[${index}], ${floatLit(tone.saturation)}, ${floatLit(tone.brightness)}));`
    }
    return `  float ${v(port)} = ${val}[${index}];`
  })

  const loop = [
    `  // Web Remote: serve at most one waiting request, never wait for one.`,
    `  _netEnsureConnected();`,
    `#if FLS_NET_SUPPORTED`,
    `  if (_netConnected()) {`,
    `    if (!_wrStarted_${id}) {`,
    `      ${server}.begin();`,
    `      if (MDNS.begin(${cppStringLiteral(webRemoteMdnsName(hostname))})) MDNS.addService("http", "tcp", 80);`,
    `      _wrStarted_${id} = true;`,
    `    }`,
    `    ${server}.handleClient();`,
    `#if defined(ESP8266)`,
    `    MDNS.update();`,
    `#endif`,
    `  }`,
    ...presses.map(({ index }) => (
      `  if (${val}[${index}] >= 0.5f && (uint32_t)(millis() - _wrHeldMs_${id}_${index}) > ${WEB_REMOTE_HOLD_TIMEOUT_MS}u) ${val}[${index}] = 0.0f;`
    )),
    `#endif`,
    ...outputLines,
  ]

  return { include: WEB_REMOTE_INCLUDES_CPP, globals, setup, loop, outputs: webRemoteOutputTypes(properties) }
}


/**
 * A Web Remote as a typed control source for the show and SD player
 * templates' control graph: its floats and booleans, and a Colour Picker's
 * colour as a self-contained CRGB, sampled before the graph pass like any
 * other input. It carries the shared network with it, as an NTP clock's
 * emission does, so the template starts the same connection; the control
 * graph dedupes those identical blocks when both are present.
 */
export function webRemoteControlEmission(
  id: string,
  properties: Record<string, unknown>,
  nodes: readonly StudioNode[],
  options: WebRemoteFirmwareOptions = {},
): ControlInputEmission {
  // The remote is itself a network user; the connection is the Board's, and
  // so is the name the page answers to.
  const network = networkSketchCpp(nodes)
  const firmware = webRemoteFirmware(id, properties, boardNetworkIdentity(networkBoardIn(nodes)).hostname, options)
  return {
    setup: [...network.setup, ...firmware.setup],
    loop: firmware.loop,
    outputs: firmware.outputs,
    includes: [network.include, firmware.include],
    helpers: [network.bootstrap, firmware.globals],
  }
}
