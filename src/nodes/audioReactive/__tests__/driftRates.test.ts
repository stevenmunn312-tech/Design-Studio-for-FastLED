import { describe, expect, it } from 'vitest'
import { DRIFT_RATES, driftRate, driftRateCpp } from '../driftRates'

/*
 * Each audio pattern's drift rate is one pair of constants read by the
 * preview (`driftRate`) and by the emitter (`driftRateCpp`). This evaluates
 * the emitted C++ as arithmetic and holds it to the preview's number, so a
 * change to how either side is written cannot move the board alone.
 */
function evalCpp(expr: string, vars: Record<string, number>): number {
  const js = expr.replace(/(\d)f\b/g, '$1')
  return Number(new Function(...Object.keys(vars), `return ${js}`)(...Object.values(vars)))
}

describe('audio drift rates: preview and firmware read one value', () => {
  it.each(Object.entries(DRIFT_RATES))('%s', (_name, rate) => {
    for (const speed of [0, 0.25, 1, 2]) for (const level of [0, 0.37, 1]) {
      const emitted = evalCpp(driftRateCpp(rate, '_spd', '_level'), { _spd: speed, _level: level })
      expect(emitted).toBeCloseTo(driftRate(rate, speed, level), 12)
    }
    // Silence still moves at the floor; a full level adds the gain.
    expect(driftRate(rate, 1, 0)).toBe(rate.floor)
    expect(driftRate(rate, 1, 1)).toBeCloseTo(rate.floor + rate.gain, 12)
  })

  // The exact text each emitter wrote before the rates were shared: the
  // sketches these nodes generate are unchanged, byte for byte.
  it('writes whole numbers as float literals, so the sketch does no integer maths', () => {
    expect(driftRateCpp(DRIFT_RATES.prismStorm, 'speed', 'mids')).toBe('speed*(4.0f+mids*8.0f)')
    expect(driftRateCpp(DRIFT_RATES.vocalAurora, '_spd', '_level')).toBe('_spd*(0.15f+_level*0.35f)')
    expect(driftRateCpp(DRIFT_RATES.beatKaleidoscope, 's', '_strength')).toBe('s*(0.15f+_strength*0.35f)')
    expect(driftRateCpp(DRIFT_RATES.spectraMosaic, 's', '_strength')).toBe('s*(0.4f+_strength*0.8f)')
    expect(driftRateCpp(DRIFT_RATES.turbulentBloomFast, 's', '_tr')).toBe('s*(1.5f+_tr*2.0f)')
    expect(driftRateCpp(DRIFT_RATES.turbulentBloomSlow, 's', '_m')).toBe('s*(0.3f+_m*0.6f)')
    expect(driftRateCpp(DRIFT_RATES.audioFlow, '_spd', '_m')).toBe('_spd*(0.2f+_m*1.5f)')
  })
})
