import { describe, expect, it } from 'vitest'
import { xyTableCpp } from '../xyTableCpp'

describe('xyTableCpp', () => {
  it('stores a map of small indices as bytes', () => {
    const [table, lookup] = xyTableCpp([0, 1, 3, 2], { length: 4, width: 2 })
    expect(table).toBe('const uint8_t _xytable[4] PROGMEM = { 0,1,3,2 };')
    expect(lookup).toContain('pgm_read_byte(&_xytable[(uint16_t)y * 2 + x])')
  })

  it('keeps words once an index passes 255', () => {
    const map = Array.from({ length: 257 }, (_, cell) => 256 - cell)
    const [table, lookup] = xyTableCpp(map, { suffix: '_a', length: 'NUM_LEDS', width: 'WIDTH' })
    expect(table).toMatch(/^const uint16_t _xytable_a\[NUM_LEDS\] PROGMEM/)
    expect(lookup).toContain('pgm_read_word(&_xytable_a[')
  })

  it('emits no table for a map that changes nothing', () => {
    expect(xyTableCpp([0, 1, 2, 3], { suffix: '_b', length: 4, width: 2 }))
      .toEqual(['uint16_t XY_b(uint8_t x, uint8_t y) { return (uint16_t)y * 2 + x; }'])
  })
})
