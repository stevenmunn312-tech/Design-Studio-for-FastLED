/*
 * One table of live readings: what the graph gives a live item, how it
 * crosses to a phone, and the words a touch screen shows for it. The
 * evaluator, the page script and the firmware are each tested against these
 * rows, so plain data only.
 *
 * `shown` is the words alone, lines joined by a line break; a bar, a dot or a
 * plotted line has none. It is checked against the touch screen's own
 * formatting in `state/evaluator/__tests__/phoneLive.test.ts`. A reading that
 * is missing shows what one that is not a number shows on the glass, not the
 * example the designer draws.
 */

import type { DisplayWidgetProperty, DisplayWidgetType } from '../../displays/displayDocument'
import type { PhoneLiveItem, PhoneLiveValue } from '../../displays/phoneLive'

export interface PhoneLiveVector {
  name: string
  item: PhoneLiveItem
  properties: Record<string, DisplayWidgetProperty>
  value: unknown
  encoded: PhoneLiveValue
  shown: string
  /** A Spectrum's bar heights, which travel apart from the other values. */
  bars?: number[] | null
}

const DATA_TYPES: Partial<Record<DisplayWidgetType, PhoneLiveItem['dataType']>> = {
  Text: 'string', Marquee: 'string', 'Status Indicator': 'bool', 'Colour Swatch': 'color',
  'Pattern Browser': 'patternselect', Spectrum: 'audio',
}

function row(
  type: DisplayWidgetType, name: string, properties: PhoneLiveVector['properties'], value: unknown,
  encoded: PhoneLiveValue, shown: string, bars?: number[] | null,
): PhoneLiveVector {
  const item: PhoneLiveItem = {
    widgetId: 'item', type, dataType: DATA_TYPES[type] ?? 'float',
    field: type === 'Pattern Browser' ? 'selection' : null,
    ...(type === 'Spectrum' ? { bars: Number(properties.bars) } : {}),
  }
  return { name: `${type}, ${name}`, item, properties, value, encoded, shown, ...(bars === undefined ? {} : { bars }) }
}

const ONE = { decimals: 1 }
const DB = { decimals: 2, prefix: 'L ', suffix: ' dB' }
const RANGE = { min: 0, max: 100 }
const SWATCH = { showHex: true, showRgb: true }
const HEADING = { text: 'Nothing yet' }
const HOSTILE = '"</script>\n'
const LONG = 'x'.repeat(62)
const names = { ids: ['a', 'b', 'c'], names: ['Fire', 'Ocean', ''], count: 3 }
/** 32 bins: silence, then full, with one reading in between. */
const BINS = Array.from({ length: 32 }, (_, bin) => (bin < 8 ? 0 : bin < 16 ? 0.25 : 1))

export const PHONE_LIVE_VECTORS: readonly PhoneLiveVector[] = [
  row('Numeric Readout', 'normal', ONE, 42.5, 42.5, '42.5'),
  row('Numeric Readout', 'low end', ONE, 0, 0, '0.0'),
  row('Numeric Readout', 'high end', ONE, 100, 100, '100.0'),
  row('Numeric Readout', 'negative, rounded', DB, -12.34567, -12.3457, 'L -12.35 dB'),
  row('Numeric Readout', 'just under zero', { decimals: 4 }, -0.00001, 0, '0.0000'),
  row('Numeric Readout', 'too wide for its field', ONE, 1234567, 1234567, 'EEE'),
  row('Numeric Readout', 'far too large', { decimals: 0 }, 1.5e308, 1.5e308, 'EEE'),
  row('Numeric Readout', 'not a number', DB, NaN, null, 'L --- dB'),
  row('Numeric Readout', 'infinite', ONE, Infinity, null, '---'),
  row('Numeric Readout', 'missing', DB, null, null, 'L --- dB'),

  row('Timecode', 'normal', { showHours: false }, 83.4, 83.4, '1:23'),
  row('Timecode', 'zero', { showHours: true }, 0, 0, '0:00:00'),
  row('Timecode', 'past an hour', { showHours: false }, 3661, 3661, '1:01:01'),
  row('Timecode', 'negative', { showHours: false }, -5, -5, '0:00'),
  row('Timecode', 'not a number', { showHours: false }, NaN, null, '---'),
  row('Timecode', 'missing', { showHours: false }, null, null, '---'),

  row('Arc Gauge', 'normal', { ...RANGE, decimals: 2, showValue: true }, 33.333333, 33.3333, '33.33'),
  row('Arc Gauge', 'low end', { ...RANGE, decimals: 0, showValue: true }, 0, 0, '0'),
  row('Arc Gauge', 'high end', { ...RANGE, decimals: 0, showValue: true }, 100, 100, '100'),
  row('Arc Gauge', 'negative, value hidden', { ...RANGE, showValue: false }, -3, -3, ''),
  row('Arc Gauge', 'not a number', { ...RANGE, decimals: 0, showValue: true, suffix: '%' }, NaN, null, '---%'),
  row('Arc Gauge', 'missing', { ...RANGE, decimals: 0, showValue: true }, null, null, '---'),

  ...(['Progress', 'Value Meter', 'Chart'] as const).flatMap((type) => [
    row(type, 'normal', RANGE, 62.5, 62.5, ''),
    row(type, 'low end', RANGE, 0, 0, ''),
    row(type, 'high end', RANGE, 100, 100, ''),
    row(type, 'negative', RANGE, -1, -1, ''),
    row(type, 'fed a switch', RANGE, true, 1, ''),
    row(type, 'not a number', RANGE, NaN, null, ''),
    row(type, 'missing', RANGE, null, null, ''),
  ]),

  row('Status Indicator', 'on', { onLabel: 'Lit', offLabel: 'Dark' }, true, 1, 'Lit'),
  row('Status Indicator', 'off', { onLabel: 'Lit', offLabel: 'Dark' }, false, 0, 'Dark'),
  row('Status Indicator', 'missing', { onLabel: 'Lit', offLabel: 'Dark' }, null, null, 'Dark'),

  row('Colour Swatch', 'normal', SWATCH, { r: 255, g: 136, b: 0 }, 0xff8800, '#FF8800\n255, 136, 0'),
  row('Colour Swatch', 'black', { showHex: true, showRgb: false }, { r: 0, g: 0, b: 0 }, 0, '#000000'),
  row('Colour Swatch', 'white', { showHex: false, showRgb: true }, { r: 255, g: 255, b: 255 }, 0xffffff, '255, 255, 255'),
  row('Colour Swatch', 'channels out of range', SWATCH, { r: -5, g: 300, b: 127.6 }, 0x00ff80, '#00FF80\n0, 255, 128'),
  row('Colour Swatch', 'no caption', { showHex: false, showRgb: false }, { r: 1, g: 2, b: 3 }, 0x010203, ''),
  row('Colour Swatch', 'not a number', SWATCH, { r: NaN, g: 0, b: 0 }, null, ''),
  row('Colour Swatch', 'missing', SWATCH, null, null, ''),

  ...(['Text', 'Marquee'] as const).flatMap((type) => [
    row(type, 'normal', HEADING, 'Ocean', 'Ocean', 'Ocean'),
    row(type, 'empty', HEADING, '', '', ''),
    row(type, 'markup, a quote and a line break', HEADING, HOSTILE, HOSTILE, HOSTILE),
    row(type, 'an emoji past the last byte', HEADING, `${LONG}😀`, LONG, LONG),
    row(type, 'an emoji that just fits', HEADING, `${'x'.repeat(59)}😀`, `${'x'.repeat(59)}😀`, `${'x'.repeat(59)}😀`),
    row(type, 'missing', HEADING, null, null, 'Nothing yet'),
  ]),

  row('Pattern Browser', 'first', { showOrdinal: true }, { ...names, activeIndex: 0 }, ['Fire', 1, 3], 'Fire\n1 of 3'),
  row('Pattern Browser', 'last, by its id', { showOrdinal: true }, { ...names, activeIndex: 2 }, ['c', 3, 3], 'c\n3 of 3'),
  row('Pattern Browser', 'position hidden', { showOrdinal: false }, { ...names, activeIndex: 1 }, ['Ocean', 2, 3], 'Ocean'),
  row('Pattern Browser', 'a long name', { showOrdinal: false },
    { ids: ['a'], names: [`${LONG}😀`], activeIndex: 0, count: 1 }, [`${LONG.slice(0, 60)}...`, 1, 1], `${LONG.slice(0, 60)}...`),
  row('Pattern Browser', 'no patterns', { showOrdinal: true }, { ids: [], names: [], activeIndex: -1, count: 0 }, null, 'No patterns\n0 of 0'),
  row('Pattern Browser', 'missing', { showOrdinal: true }, null, null, 'No patterns\n0 of 0'),

  row('Spectrum', 'normal', { bars: 4 }, { detectorSpectrum: BINS, spectrum: [] }, null, '', [0, 64, 255, 255]),
  row('Spectrum', 'over and under range', { bars: 4 },
    { detectorSpectrum: BINS.map((_, bin) => (bin < 8 ? -1 : 7)) }, null, '', [0, 255, 255, 255]),
  row('Spectrum', 'a bin that is not a number', { bars: 4 },
    { detectorSpectrum: BINS.map((value, bin) => (bin === 8 ? NaN : value)) }, null, '', [0, 56, 255, 255]),
  row('Spectrum', 'missing', { bars: 4 }, null, null, '', null),
]
