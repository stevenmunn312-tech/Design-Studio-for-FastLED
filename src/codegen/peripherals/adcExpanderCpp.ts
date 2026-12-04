import type { AdcExpanderDevice } from '../../build/parts/manifest/adcExpanderBlock'
import { ADC_EXPANDER_CHIPS } from '../../build/parts/manifest/adcExpanderBlock'
import { adcPairIndex, type AdcConversion } from '../../state/peripherals/adcExpander'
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
 * ADS1115, 1.3 ms at the slow end of its rate tolerance), and its result is
 * collected no sooner than 2 ms after it began, timed in microseconds, so a
 * loop faster than that never reads a conversion still running. A wait timed
 * in milliseconds could end after little more than 1 ms, and the read would
 * then return the conversion before it, another channel's level.
 *
 * The ALERT/RDY pad is left unwired. The sketch polls once a frame, so a
 * ready signal would collect sooner only in a loop faster than 2 ms, and then
 * by less than a millisecond.
 *
 * Each conversion (state/peripherals/adcExpander.ts `adcConversions`) reads
 * an input against ground or, for a differential sensor, one input against
 * its pair, with the narrowest gain whose range holds what that input must
 * read (`gainFor`): the whole rail for a knob, less for a sensor whose
 * reading tops out lower, so its steps are finer. The result is 16 signed
 * bits, 32768 counts for the range's top; the 12-bit ADS1015 left-aligns its
 * result in the same 16, so one sum serves both.
 *
 * It is reported as a level from 0 to 1, held to that range: against ground,
 * of the ADC's rail, as a controller's own pin reports one of its logic rail;
 * for a pair, of the part's own range from `minVolts` to `maxVolts`, so the
 * sensor's `minVolts + level * (maxVolts - minVolts)` is the volts across it
 * (codegen/peripherals/analogSensorCpp.ts). The counts to a level are a scale
 * and, for a pair, an offset.
 *
 * Config register (0x01): one byte holding start a conversion, the inputs,
 * the range and single-shot, worked out here per conversion; then the data
 * rate and the comparator off. Conversion register (0x00): the result. A
 * transfer that fails changes nothing: the level holds, and the next frame
 * starts again.
 */

/** The least time between starting a conversion and collecting it, in microseconds. */
const CONVERSION_US = 2000

/** One ADC as the sketch drives it. */
export interface AdcExpanderEmit {
  /** The ADC node's id, already safe for an identifier. */
  id: string
  device: AdcExpanderDevice
  address: number
  /** The rail the ADC runs from, which a level of 1 stands for (state/peripherals/adcExpander.ts). */
  railVolts: 5 | 3.3
  /** The conversions, in input order; never empty. */
  conversions: readonly AdcConversion[]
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
  'static bool _adsStart(uint8_t addr, uint8_t config, uint8_t rateBits) {',
  '  Wire.beginTransmission(addr); Wire.write((uint8_t)0x01);',
  '  Wire.write(config);  // start, inputs, range, single-shot',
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

/** `_adcLevel_<id>(channel)`: the last level of an ADC channel, 0 to 1 of the ADC's rail. */
export function adcExpanderLevelCpp(id: string, channel: number): string {
  return `_adcLevel_${id}(${channel})`
}

const hex = (value: number) => `0x${value.toString(16).toUpperCase().padStart(2, '0')}`

/**
 * The gain for a conversion: the narrowest full-scale range that holds
 * `needVolts`, else the widest. `fullScaleVolts` runs widest first.
 */
export function gainFor(fullScaleVolts: readonly number[], needVolts: number): { volts: number; pgaBits: number } {
  let pgaBits = 0
  fullScaleVolts.forEach((volts, bits) => { if (volts >= needVolts) pgaBits = bits })
  return { volts: fullScaleVolts[pgaBits], pgaBits }
}

/** The sketch for one ADC. One with no conversion emits nothing: the chip is never addressed. */
export function adcExpanderEmission(emit: AdcExpanderEmit): AdcExpanderEmission {
  if (emit.conversions.length === 0) return { helpers: [], globals: [], poll: [] }
  const { id } = emit
  const address = hex(emit.address)
  const chip = ADC_EXPANDER_CHIPS[emit.device]
  const count = emit.conversions.length
  const words = emit.conversions.map((conversion) => {
    const gain = gainFor(chip.fullScaleVolts, conversion.needVolts)
    const mux = conversion.negChannel === null ? 4 + conversion.channel : adcPairIndex(chip, conversion.channel, conversion.negChannel)
    // Volts a count, over what a level of 1 stands for; a pair's level starts at its minVolts.
    const span = conversion.span ? conversion.span.maxVolts - conversion.span.minVolts : emit.railVolts
    return {
      config: hex(0x81 | (mux << 4) | (gain.pgaBits << 1)),
      scale: floatLit(gain.volts / 32768 / span, 9),
      offset: conversion.span ? floatLit((0 - conversion.span.minVolts) / span, 9) : null,
    }
  })
  const globals: string[] = []
  // A word every conversion shares is a literal; one that differs is a table read at the conversion's place.
  const perConversion = (type: string, name: string, values: readonly string[]) => {
    if (values.every((value) => value === values[0])) return values[0]
    globals.push(`static const ${type} ${name}_${id}[${count}] = { ${values.join(', ')} };`)
    return `${name}_${id}[_adcAt_${id}]`
  }
  const config = perConversion('uint8_t', '_adcConfig', words.map((word) => word.config))
  const scale = perConversion('float', '_adcScale', words.map((word) => word.scale))
  const offset = words.some((word) => word.offset !== null)
    ? ` + ${perConversion('float', '_adcOffset', words.map((word) => word.offset ?? '0.0f'))}`
    : ''
  return {
    helpers: [ADS_HELPER_CPP.join('\n')],
    globals: [
      `static const uint8_t _adcChannels_${id}[${count}] = { ${emit.conversions.map((conversion) => conversion.channel).join(', ')} };`,
      ...globals,
      `static float _adcLevels_${id}[4] = { 0.0f, 0.0f, 0.0f, 0.0f };`,
      `static uint8_t _adcAt_${id} = 0;`,
      `static bool _adcBusy_${id} = false;`,
      `static uint32_t _adcT_${id} = 0;  // micros() when the conversion began`,
      `static inline float _adcLevel_${id}(uint8_t channel) { return _adcLevels_${id}[channel]; }`,
      `static void _adcPoll_${id}() {`,
      `  if (_adcBusy_${id} && micros() - _adcT_${id} < ${CONVERSION_US}u) return;`,
      ...(emit.select ? [`  ${emit.select}`] : []),
      `  if (_adcBusy_${id}) {`,
      '    int16_t counts = 0;',
      `    if (_adsRead(${address}, &counts)) {`,
      `      _adcLevels_${id}[_adcChannels_${id}[_adcAt_${id}]] = constrain((float)counts * ${scale}${offset}, 0.0f, 1.0f);`,
      ...(count > 1 ? [`      _adcAt_${id} = (uint8_t)((_adcAt_${id} + 1) % ${count});`] : []),
      '    }',
      '  }',
      `  _adcBusy_${id} = _adsStart(${address}, ${config}, ${chip.fastestRateBits});`,
      `  _adcT_${id} = micros();`,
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
