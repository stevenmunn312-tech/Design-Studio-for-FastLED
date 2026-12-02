/*
 * TCA9548A-family I2C multiplexers over the shared `Wire` bus, with no library.
 *
 * The chip has one control register, written with no register number: bit n
 * connects channel n. `_i2cBus(address, channel)` opens that one channel and
 * closes every channel of every other multiplexer in the sketch, so two parts
 * on one address behind two multiplexers never answer together.
 *
 * The sketch calls it before each run of transfers to a part behind a
 * multiplexer: ahead of the part's setup lines and at the head of its lines
 * in the loop. It remembers what each chip was last told, so a call that
 * changes nothing costs no transfer, and consecutive parts on one channel
 * share one write. The first call writes every chip, whose state is not known
 * after a reset of the controller alone. A write that fails is not
 * remembered, and is tried again at the next call.
 *
 * A part on the controller's own bus needs no call: it answers whichever
 * channel is open, and validation keeps its address clear of every part
 * behind a multiplexer.
 */

const hex = (value: number) => `0x${value.toString(16).toUpperCase().padStart(2, '0')}`

/** The helper's prototype, for a sketch whose own helpers call it before it is defined. */
export const I2C_MULTIPLEXER_FORWARD_CPP = 'static void _i2cBus(uint8_t addr, uint8_t channel);'

/** `_i2cBus(address, channel);`: the statement that opens one channel. */
export function i2cBusSelectCpp(address: number, channel: number): string {
  return `_i2cBus(${hex(address)}, ${channel});`
}

/**
 * The helper for a sketch, given the address of each multiplexer it opens a
 * channel on. None emits nothing: a multiplexer no part is behind is never
 * addressed, and powers up with every channel closed.
 */
export function i2cMultiplexerGlobalsCpp(addresses: readonly number[]): string[] {
  const unique = [...new Set(addresses)].sort((left, right) => left - right)
  if (unique.length === 0) return []
  const count = unique.length
  return [
    '// I2C multiplexers: one channel open at a time across them all.',
    `static const uint8_t _muxAddr[${count}] = { ${unique.map(hex).join(', ')} };`,
    // 0xFF is no state a chip is ever given: at most one bit is set.
    `static uint8_t _muxOpen[${count}] = { ${unique.map(() => '0xFF').join(', ')} };`,
    'static void _i2cBus(uint8_t addr, uint8_t channel) {',
    `  for (uint8_t i = 0; i < ${count}; i++) {`,
    '    uint8_t want = _muxAddr[i] == addr ? (uint8_t)(1 << channel) : (uint8_t)0;',
    '    if (_muxOpen[i] == want) continue;',
    '    Wire.beginTransmission(_muxAddr[i]); Wire.write(want);',
    '    if (Wire.endTransmission() == 0) _muxOpen[i] = want;',
    '  }',
    '}',
  ]
}
