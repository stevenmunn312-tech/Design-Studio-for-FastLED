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
 * A multiplexer may sit on another's channel: the helper then opens the
 * outer channel first (`i2cMultiplexerGlobalsCpp`).
 *
 * A part on the controller's own bus needs no call: it answers whichever
 * channel is open, and validation keeps its address clear of every part
 * behind a multiplexer.
 */

import type { I2cMuxLink } from '../../state/peripherals/i2cMultiplexer'

const hex = (value: number) => `0x${value.toString(16).toUpperCase().padStart(2, '0')}`

/** The helper's prototype, for a sketch whose own helpers call it before it is defined. */
export const I2C_MULTIPLEXER_FORWARD_CPP = 'static void _i2cBus(uint8_t addr, uint8_t channel);'

/** `_i2cBus(address, channel);`: the statement that opens one channel. */
export function i2cBusSelectCpp(address: number, channel: number): string {
  return `_i2cBus(${hex(address)}, ${channel});`
}

/**
 * The helper for a sketch, given the address of each multiplexer it opens a
 * channel on, and where each multiplexer sits (`i2cMultiplexerLinks`): the
 * GPIO wired to its RESET pad, and the multiplexer and channel it is behind.
 * None emits nothing: a multiplexer no part is behind is never addressed,
 * and powers up with every channel closed.
 *
 * A multiplexer behind another brings that one into the tables too, listed
 * before it. Opening a channel behind one opens every channel on the way,
 * outermost first, and leaves alone a chip whose way in is shut: it cannot
 * be told anything, and nothing behind it is heard. With no multiplexer
 * behind another, the helper is the flat one.
 *
 * A wired RESET is pulsed low before the chip is first written, and again
 * whenever it refuses a write. Reset shuts every channel, which frees the
 * controller bus from a part on a channel that holds a line low, so the next
 * call can open the channel afresh.
 */
export function i2cMultiplexerGlobalsCpp(addresses: readonly number[], links: ReadonlyMap<number, I2cMuxLink> = new Map()): string[] {
  // Each address with every multiplexer it is behind, outermost first.
  const chain = (address: number): number[] => {
    const out: number[] = []
    for (let at: number | undefined = address; at !== undefined && !out.includes(at); at = links.get(at)?.parent?.address) out.unshift(at)
    return out
  }
  const depth = (address: number) => chain(address).length
  const unique = [...new Set(addresses.flatMap(chain))]
    .sort((left, right) => depth(left) - depth(right) || left - right)
  if (unique.length === 0) return []
  const count = unique.length
  const resets = unique.map((address) => links.get(address)?.resetPin ?? undefined)
  const wired = resets.some((pin) => pin !== undefined)
  const unwired = resets.some((pin) => pin === undefined)
  const parents = unique.map((address) => {
    const parent = links.get(address)?.parent
    return parent ? { index: unique.indexOf(parent.address), channel: parent.channel } : null
  })
  const nested = parents.some((parent) => parent !== null)
  const reset = !wired ? [] : [
    // 0xFF: this chip's RESET is not wired.
    `static const uint8_t _muxReset[${count}] = { ${resets.map((pin) => pin === undefined ? '0xFF' : String(pin)).join(', ')} };`,
    'static void _i2cMuxReset(uint8_t i) {',
    ...(unwired ? ['  if (_muxReset[i] == 0xFF) return;'] : []),
    '  pinMode(_muxReset[i], OUTPUT);',
    '  digitalWrite(_muxReset[i], LOW);',
    '  delayMicroseconds(2);',
    '  digitalWrite(_muxReset[i], HIGH);',
    '  _muxOpen[i] = 0;',
    '}',
  ]
  const tables = [
    '// I2C multiplexers: one channel open at a time across them all.',
    `static const uint8_t _muxAddr[${count}] = { ${unique.map(hex).join(', ')} };`,
    // 0xFF is no state a chip is ever given: at most one bit is set.
    `static uint8_t _muxOpen[${count}] = { ${unique.map(() => '0xFF').join(', ')} };`,
    ...(nested ? [
      // 0xFF: on the controller's own bus.
      `static const uint8_t _muxUp[${count}] = { ${parents.map((parent) => parent ? String(parent.index) : '0xFF').join(', ')} };`,
      `static const uint8_t _muxUpCh[${count}] = { ${parents.map((parent) => String(parent?.channel ?? 0)).join(', ')} };`,
    ] : []),
    ...reset,
  ]
  const write = wired
    ? '    if (Wire.endTransmission() == 0) _muxOpen[i] = want; else _i2cMuxReset(i);'
    : '    if (Wire.endTransmission() == 0) _muxOpen[i] = want;'
  if (!nested) {
    return [
      ...tables,
      'static void _i2cBus(uint8_t addr, uint8_t channel) {',
      `  for (uint8_t i = 0; i < ${count}; i++) {`,
      ...(wired ? ['    if (_muxOpen[i] == 0xFF) _i2cMuxReset(i);'] : []),
      '    uint8_t want = _muxAddr[i] == addr ? (uint8_t)(1 << channel) : (uint8_t)0;',
      '    if (_muxOpen[i] == want) continue;',
      '    Wire.beginTransmission(_muxAddr[i]); Wire.write(want);',
      write,
      '  }',
      '}',
    ]
  }
  return [
    ...tables,
    'static void _i2cBus(uint8_t addr, uint8_t channel) {',
    `  uint8_t wants[${count}] = { 0 };`,
    '  // The channel asked for, and each one on the way to it.',
    `  for (uint8_t i = 0; i < ${count}; i++) {`,
    '    if (_muxAddr[i] != addr) continue;',
    '    for (uint8_t at = i, ch = channel; at != 0xFF; ch = _muxUpCh[at], at = _muxUp[at]) wants[at] = (uint8_t)(1 << ch);',
    '  }',
    '  // Outermost first, so the way to an inner chip is open before it is written.',
    `  for (uint8_t i = 0; i < ${count}; i++) {`,
    ...(wired ? ['    if (_muxOpen[i] == 0xFF) _i2cMuxReset(i);'] : []),
    '    if (_muxUp[i] != 0xFF && wants[_muxUp[i]] != (uint8_t)(1 << _muxUpCh[i])) continue;',
    '    uint8_t want = wants[i];',
    '    if (_muxOpen[i] == want) continue;',
    '    Wire.beginTransmission(_muxAddr[i]); Wire.write(want);',
    write,
    '  }',
    '}',
  ]
}
