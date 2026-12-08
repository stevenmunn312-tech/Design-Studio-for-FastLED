import { describe, expect, it } from 'vitest'
import { formatCurrentMa, formatVolts, formatWatts } from '../powerFormat'

describe('powerFormat', () => {
  it('prints currents to three significant figures, in mA below an amp', () => {
    expect(formatCurrentMa(122880)).toBe('123 A')
    expect(formatCurrentMa(15360)).toBe('15.4 A')
    expect(formatCurrentMa(7500)).toBe('7.5 A')
    expect(formatCurrentMa(3840)).toBe('3.84 A')
    expect(formatCurrentMa(20000)).toBe('20 A')
    expect(formatCurrentMa(157.4)).toBe('157 mA')
    expect(formatCurrentMa(999.7)).toBe('1 A')
    expect(formatCurrentMa(0)).toBe('0 mA')
    expect(formatCurrentMa(Number.NaN)).toBe('Unknown')
  })

  it('sets a drawn label tight without changing its figure', () => {
    expect(formatCurrentMa(7500, { compact: true })).toBe('7.5A')
    expect(formatCurrentMa(500, { compact: true })).toBe('500mA')
  })

  it('prints a calculated drop to two figures and a rail to three', () => {
    expect(formatVolts(0.157)).toBe('0.16 V')
    expect(formatVolts(0.0423)).toBe('0.042 V')
    expect(formatVolts(5)).toBe('5 V')
    expect(formatVolts(3.3)).toBe('3.3 V')
    expect(formatVolts(12.6)).toBe('12.6 V')
  })

  it('prints power to three significant figures', () => {
    expect(formatWatts(100)).toBe('100 W')
    expect(formatWatts(18.432)).toBe('18.4 W')
    expect(formatWatts(1234)).toBe('1.23 kW')
  })
})
