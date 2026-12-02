import type { AdcExpanderDevice } from '../../build/parts/manifest/adcExpanderBlock'
import { ADC_EXPANDER_CHIPS } from '../../build/parts/manifest/adcExpanderBlock'
import { ADC_REFERENCE_VOLTS } from '../../state/peripherals/adcExpander'
import { floatLit } from '../cppLiterals'

/*
 * An ADS1115 or ADS1015 over the shared `Wire` bus, with no library.
 *
 * The chip converts one input at a time, so the sketch never waits for it.
 * Once a frame, before the graph, `_adcPoll_<id>` collects the conversion it
 * started the frame before and starts the next channel's. A part reads the
 * last level of its channel through `_adcLevel_<id>(channel)` in place of
 * `analogRead` (codegen/hardwarePins.ts). With n channels in use each is
 * fresh every n frames.
 *
 * A conversion is single-shot at the chip's fastest rate (about 1.2 ms on an
 * ADS1115), and its result is collected no sooner than 2 ms after it began, so
 * a loop faster than that never reads a conversion still running.
 *
 * The input is measured against ground with the +/-4.096 V range, which takes
 * the whole 3.3 V rail. The result is 16 signed bits, 32768 counts for 4.096 V;
 * the 12-bit ADS1015 left-aligns its result in the same 16, so one sum serves
 * both. It is reported as a level from 0 to 1 of 3.3 V, held to that range.
 *
 * Config register (0x01): start a conversion, AINn against GND, +/-4.096 V,
 * single-shot; then the data rate and the comparator off. Conversion register
 * (0x00): the result. A transfer that fails changes nothing: the level holds,
 * and the next frame starts again.
 */

/** Volts for one count: 4.096 V over 32768 counts. */
const VOLTS_PER_COUNT = 4.096 / 32768
/** The least time between starting a conversion and collecting it. */
const CONVERSION_MS = 2

/** One ADC as the sketch drives it. */
export interface AdcExpanderEmit {
  /** The ADC node's id, already safe for an identifier. */
  id: string
  device: AdcExpanderDevice
  address: number
  /** The channels converted, in order; never empty. */
  channels: readonly number[]
  /**
   * `_i2cBus(0x70, 2);` for an ADC on an I2C multiplexer channel, opened in
   * the poll ahead of its transfers (codegen/peripherals/i2cMultiplexerCpp.ts).
   */
  select?: string
}

export interface AdcExpanderEmission {
  /** A whole helper block, shared by every ADC: emitted once. */
  helpers: string[]
  globals: string[]
  /** Called once a frame before the graph. */
  poll: string[]
}

const ADS_HELPER_CPP: readonly string[] = [
  '// ADS1115 / ADS1015 ADC over the shared I2C bus.',
  'static bool _adsStart(uint8_t addr, uint8_t channel, uint8_t rateBits) {',
  '  Wire.beginTransmission(addr); Wire.write((uint8_t)0x01);',
  '  Wire.write((uint8_t)(0xC3 | (channel << 4)));  // start, AINn to GND, +/-4.096 V, single-shot',
  '  Wire.write((uint8_t)((rateBits << 5) | 0x03));  // data rate, comparator off',
  '  return Wire.endTransmission() == 0;',
  '}',
  'static bool _adsRead(uint8_t addr, int16_t *counts) {',
  '  Wire.beginTransmission(addr); Wire.write((uint8_t)0x00);',
  '  if (Wire.endTransmission(false) != 0) return false;',
  '  if (Wire.requestFrom((int)addr, 2) != 2) return false;',
  '  uint8_t high = (uint8_t)Wire.read();',
  '  *counts = (int16_t)(((uint16_t)high << 8) | (uint8_t)Wire.read());',
  '  return true;',
  '}',
]

/** `_adcLevel_<id>(channel)`: the last level of an ADC channel, 0 to 1 of 3.3 V. */
export function adcExpanderLevelCpp(id: string, channel: number): string {
  return `_adcLevel_${id}(${channel})`
}

const hex = (value: number) => `0x${value.toString(16).toUpperCase().padStart(2, '0')}`

/** The sketch for one ADC. One with no channel in use emits nothing: the chip is never addressed. */
export function adcExpanderEmission(emit: AdcExpanderEmit): AdcExpanderEmission {
  if (emit.channels.length === 0) return { helpers: [], globals: [], poll: [] }
  const { id } = emit
  const address = hex(emit.address)
  const rate = ADC_EXPANDER_CHIPS[emit.device].fastestRateBits
  const count = emit.channels.length
  // Counts to a level: volts over the 3.3 V reference.
  const scale = floatLit(VOLTS_PER_COUNT / ADC_REFERENCE_VOLTS, 9)
  return {
    helpers: [ADS_HELPER_CPP.join('\n')],
    globals: [
      `static const uint8_t _adcChannels_${id}[${count}] = { ${emit.channels.join(', ')} };`,
      `static float _adcLevels_${id}[4] = { 0.0f, 0.0f, 0.0f, 0.0f };`,
      `static uint8_t _adcAt_${id} = 0;`,
      `static bool _adcBusy_${id} = false;`,
      `static uint32_t _adcT_${id} = 0;`,
      `static inline float _adcLevel_${id}(uint8_t channel) { return _adcLevels_${id}[channel]; }`,
      `static void _adcPoll_${id}() {`,
      `  if (_adcBusy_${id} && millis() - _adcT_${id} < ${CONVERSION_MS}u) return;`,
      ...(emit.select ? [`  ${emit.select}`] : []),
      `  if (_adcBusy_${id}) {`,
      '    int16_t counts = 0;',
      `    if (_adsRead(${address}, &counts)) {`,
      `      _adcLevels_${id}[_adcChannels_${id}[_adcAt_${id}]] = constrain((float)counts * ${scale}, 0.0f, 1.0f);`,
      ...(count > 1 ? [`      _adcAt_${id} = (uint8_t)((_adcAt_${id} + 1) % ${count});`] : []),
      '    }',
      '  }',
      `  _adcBusy_${id} = _adsStart(${address}, _adcChannels_${id}[_adcAt_${id}], ${rate});`,
      `  _adcT_${id} = millis();`,
      '}',
    ],
    poll: [`  _adcPoll_${id}();`],
  }
}

/** Every ADC of one sketch: the helpers once, then each ADC's own words. */
export function adcExpanderSketchCpp(emits: readonly AdcExpanderEmit[]): Omit<AdcExpanderEmission, 'helpers'> {
  const each = emits.map(adcExpanderEmission)
  // Whole blocks, never lines: two helpers share lines such as a closing brace.
  const helpers = [...new Set(each.flatMap((emission) => emission.helpers))]
  return {
    globals: [...helpers, ...each.flatMap((emission) => emission.globals)],
    poll: each.flatMap((emission) => emission.poll),
  }
}
