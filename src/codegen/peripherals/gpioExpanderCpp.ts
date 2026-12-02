import type { GpioExpanderDevice } from '../../build/parts/manifest/gpioExpanderBlock'

/*
 * A GPIO expander's pins, over the shared `Wire` bus, with no library.
 *
 * The parts wired to an expander never talk to it. Each frame the sketch reads
 * every input pin in one transaction before the graph runs, and writes the
 * output pins in one after it, only when one changed. Between the two a part
 * reads and writes bits of two words, `_gpxIn_<id>` and `_gpxOut_<id>`, through
 * `_gpxRead_<id>` and `_gpxWrite_<id>`, in place of `digitalRead` and
 * `digitalWrite` (codegen/hardwarePins.ts).
 *
 * Which pins are inputs, which are pulled up and where each output rests is
 * known when the sketch is generated (state/peripherals/gpioExpander.ts), so
 * they are constants and the chip is set up in one go: the output latch first,
 * so a relay does not click as its pin becomes an output. The chip is set up on
 * first contact and again after any failed transfer, retried once a second
 * while it is absent. Until it answers an input reads its resting level: high
 * where it is pulled up, low elsewhere.
 *
 * MCP23017 (IOCON.BANK = 0, its reset state): IODIR 0x00, GPPU 0x0C, GPIO 0x12
 * and OLAT 0x14, each a pair of bytes for port A then port B.
 *
 * PCF8574 and PCF8574A have no registers: one byte written is the port, and a
 * pin written high is an input resting on its weak pull-up. So every input bit
 * is always written 1, and one byte read is the port.
 *
 * A matrix keypad is the exception to "never talk to it". Its scan pulls one
 * column low and reads the rows, column by column, which the frame's one read
 * and one write cannot do. An expander that carries a keypad gets
 * `_gpxKeypad_<id>`, which the keypad calls each frame in place of the
 * controller's own scan: two transfers a column and one to put the port back.
 * On an MCP23017 a column is pulled low by making it an output for that step
 * (its latch bit is 0); on a PCF8574 by writing its bit 0. A failed transfer
 * reads as no key and sends the expander back to be set up again.
 */

/** One expander as the sketch drives it. Masks are by pin number, bit 0 for pin 0. */
export interface GpioExpanderEmit {
  /** The expander node's id, already safe for an identifier. */
  id: string
  device: GpioExpanderDevice
  address: number
  /** Pins the sketch reads. */
  inputMask: number
  /** Input pins whose pull-up the sketch turns on (ignored by a chip that always pulls up). */
  pullUpMask: number
  /** Pins the sketch drives. */
  outputMask: number
  /** The level each driven pin rests at before the graph first sets it. */
  outputRestMask: number
  /** A matrix keypad is on this expander, so it needs `_gpxKeypad_<id>`. */
  keypad?: boolean
  /**
   * `_i2cBus(0x70, 2);` for an expander on an I2C multiplexer channel: put
   * ahead of each of its transfers, the chip's set-up, the frame's read, the
   * frame's write and a keypad scan (codegen/peripherals/i2cMultiplexerCpp.ts).
   */
  select?: string
}

export interface GpioExpanderEmission {
  /** Whole helper blocks, shared by every expander of one chip: each emitted once. */
  helpers: string[]
  globals: string[]
  /** Called once a frame before the graph. */
  poll: string[]
  /** Called once a frame after the graph. */
  flush: string[]
}

const hex = (value: number, digits: number) => `0x${value.toString(16).toUpperCase().padStart(digits, '0')}`

const MCP23017_HELPER_CPP: readonly string[] = [
  '// MCP23017 GPIO expander over the shared I2C bus.',
  'static bool _mcpWrite16(uint8_t addr, uint8_t reg, uint16_t value) {',
  '  Wire.beginTransmission(addr); Wire.write(reg);',
  '  Wire.write((uint8_t)(value & 0xFF)); Wire.write((uint8_t)(value >> 8));',
  '  return Wire.endTransmission() == 0;',
  '}',
]

const MCP23017_READ_HELPER_CPP: readonly string[] = [
  'static bool _mcpRead16(uint8_t addr, uint8_t reg, uint16_t *value) {',
  '  Wire.beginTransmission(addr); Wire.write(reg);',
  '  if (Wire.endTransmission(false) != 0) return false;',
  '  if (Wire.requestFrom((int)addr, 2) != 2) return false;',
  '  uint8_t low = (uint8_t)Wire.read();',
  '  *value = (uint16_t)(low | ((uint16_t)Wire.read() << 8));',
  '  return true;',
  '}',
]

const PCF8574_HELPER_CPP: readonly string[] = [
  '// PCF8574 GPIO expander over the shared I2C bus.',
  'static bool _pcfWrite(uint8_t addr, uint8_t value) {',
  '  Wire.beginTransmission(addr); Wire.write(value);',
  '  return Wire.endTransmission() == 0;',
  '}',
]

const PCF8574_READ_HELPER_CPP: readonly string[] = [
  'static bool _pcfRead(uint8_t addr, uint8_t *value) {',
  '  if (Wire.requestFrom((int)addr, 1) != 1) return false;',
  '  *value = (uint8_t)Wire.read();',
  '  return true;',
  '}',
]

/** `_gpxRead_<id>(pin)`: the level last read from an expander pin, as `digitalRead` gives it. */
export function gpioExpanderReadCpp(id: string, pin: number): string {
  return `_gpxRead_${id}(${pin})`
}

/**
 * `_gpxKeypad_<id>(rows, cols, 4, 4)`: the key a keypad on this expander has
 * down, as row * columns + column, or -1. `rows` and `cols` are arrays of the
 * expander's pin numbers.
 */
export function gpioExpanderKeypadScanCpp(id: string, rows: string, cols: string, rowCount: number, columnCount: number): string {
  return `_gpxKeypad_${id}(${rows}, ${cols}, ${rowCount}, ${columnCount})`
}

/** `_gpxWrite_<id>(pin, level);`: sets an expander pin, sent to the chip after the graph. */
export function gpioExpanderWriteCpp(id: string, pin: number, level: string): string {
  return `_gpxWrite_${id}(${pin}, ${level});`
}

function chipCpp(emit: GpioExpanderEmit, reads: boolean) {
  const { id, device } = emit
  const address = hex(emit.address, 2)
  if (device === 'MCP23017') {
    return {
      word: 'uint16_t',
      helpers: [MCP23017_HELPER_CPP.join('\n'), ...(reads ? [MCP23017_READ_HELPER_CPP.join('\n')] : [])],
      // The latch, then the pull-ups, then the directions: an output is at its resting level as it starts to drive.
      begin: `_mcpWrite16(${address}, 0x14, _gpxOut_${id}) && _mcpWrite16(${address}, 0x0C, ${hex(emit.pullUpMask & emit.inputMask, 4)}) && _mcpWrite16(${address}, 0x00, ${hex(~emit.outputMask & 0xFFFF, 4)})`,
      read: `_mcpRead16(${address}, 0x12, &_gpxIn_${id})`,
      write: `_mcpWrite16(${address}, 0x14, _gpxOut_${id})`,
      rest: hex(emit.pullUpMask & emit.inputMask, 4),
      digits: 4,
      // The directions at rest, and one column made an output: its latch bit is 0, so it pulls low.
      scanIdle: hex(~emit.outputMask & 0xFFFF, 4),
      scanStep: (idle: string, port: string) => `_mcpWrite16(${address}, 0x00, (uint16_t)(${idle} & ~(1u << cols[c]))) && _mcpRead16(${address}, 0x12, &${port})`,
      scanRestore: (idle: string) => `_mcpWrite16(${address}, 0x00, ${idle})`,
    }
  }
  // Every pin that is not driven is written high, which is what makes it an input.
  const inputs = hex(~emit.outputMask & 0xFF, 2)
  return {
    word: 'uint8_t',
    helpers: [PCF8574_HELPER_CPP.join('\n'), ...(reads ? [PCF8574_READ_HELPER_CPP.join('\n')] : [])],
    begin: `_pcfWrite(${address}, (uint8_t)(_gpxOut_${id} | ${inputs}))`,
    read: `_pcfRead(${address}, &_gpxIn_${id})`,
    write: `_pcfWrite(${address}, (uint8_t)(_gpxOut_${id} | ${inputs}))`,
    // Every input rests on the chip's own pull-up.
    rest: hex(emit.inputMask & 0xFF, 2),
    digits: 2,
    // The port at rest, and one column written 0, which pulls it low.
    scanIdle: `(uint8_t)(_gpxOut_${id} | ${inputs})`,
    scanStep: (idle: string, port: string) => `_pcfWrite(${address}, (uint8_t)(${idle} & ~(1u << cols[c]))) && _pcfRead(${address}, &${port})`,
    scanRestore: (idle: string) => `_pcfWrite(${address}, ${idle})`,
  }
}

/**
 * The sketch for one expander. An expander nothing is wired to emits nothing:
 * there is no pin to read or drive, so the chip is never addressed.
 */
export function gpioExpanderEmission(emit: GpioExpanderEmit): GpioExpanderEmission {
  const reads = emit.inputMask !== 0
  const writes = emit.outputMask !== 0
  if (!reads && !writes) return { helpers: [], globals: [], poll: [], flush: [] }
  const { id } = emit
  const chip = chipCpp(emit, reads)
  const globals = [
    `static bool _gpxReady_${id} = false, _gpxTried_${id} = false;`,
    `static uint32_t _gpxT_${id} = 0;`,
    `static ${chip.word} _gpxOut_${id} = ${hex(emit.outputRestMask & emit.outputMask, chip.digits)};`,
  ]
  if (reads) {
    globals.push(
      `static ${chip.word} _gpxIn_${id} = ${chip.rest};`,
      `static inline int _gpxRead_${id}(uint8_t pin) { return (_gpxIn_${id} >> pin) & 1; }`,
    )
  }
  if (writes) {
    globals.push(
      `static ${chip.word} _gpxSent_${id} = 0;`,
      `static inline void _gpxWrite_${id}(uint8_t pin, int level) {`,
      `  if (level) _gpxOut_${id} |= (${chip.word})(1u << pin); else _gpxOut_${id} &= (${chip.word})~(1u << pin);`,
      '}',
    )
  }
  globals.push(
    `static void _gpxBegin_${id}() {`,
    `  if (_gpxReady_${id} || (_gpxTried_${id} && millis() - _gpxT_${id} < 1000)) return;`,
    `  _gpxTried_${id} = true; _gpxT_${id} = millis();`,
    ...(emit.select ? [`  ${emit.select}`] : []),
    `  _gpxReady_${id} = ${chip.begin};`,
    ...(writes ? [`  _gpxSent_${id} = _gpxOut_${id};`] : []),
    '}',
  )
  if (emit.keypad && reads) {
    globals.push(
      `static int8_t _gpxKeypad_${id}(const uint8_t *rows, const uint8_t *cols, uint8_t rowCount, uint8_t columnCount) {`,
      `  if (!_gpxReady_${id}) return -1;`,
      ...(emit.select ? [`  ${emit.select}`] : []),
      `  const ${chip.word} idle = ${chip.scanIdle};`,
      '  int8_t found = -1;',
      '  bool ok = true;',
      '  for (uint8_t c = 0; ok && found < 0 && c < columnCount; ++c) {',
      `    ${chip.word} port = 0;`,
      `    ok = ${chip.scanStep('idle', 'port')};`,
      '    for (uint8_t r = 0; ok && r < rowCount; ++r) {',
      '      if (!((port >> rows[r]) & 1)) { found = (int8_t)(r * columnCount + c); break; }',
      '    }',
      '  }',
      `  ok = ${chip.scanRestore('idle')} && ok;`,
      `  if (!ok) { _gpxReady_${id} = false; return -1; }`,
      '  return found;',
      '}',
    )
  }
  // Behind a multiplexer the channel is opened just ahead of each transfer,
  // so an expander with nothing to read or send leaves the channel alone.
  const poll = [`  _gpxBegin_${id}();`]
  if (reads) {
    poll.push(
      ...(emit.select ? [`  if (_gpxReady_${id}) ${emit.select}`] : []),
      `  if (_gpxReady_${id} && !${chip.read}) { _gpxReady_${id} = false; _gpxIn_${id} = ${chip.rest}; }`,
    )
  }
  const flush = writes ? [
    `  if (_gpxReady_${id} && _gpxOut_${id} != _gpxSent_${id}) {`,
    ...(emit.select ? [`    ${emit.select}`] : []),
    `    if (${chip.write}) _gpxSent_${id} = _gpxOut_${id}; else _gpxReady_${id} = false;`,
    '  }',
  ] : []
  return { helpers: chip.helpers, globals, poll, flush }
}

/**
 * Every expander of one sketch: each chip's helpers once, then each expander's
 * own words, with the frame's reads before the graph and its writes after.
 */
export function gpioExpanderSketchCpp(emits: readonly GpioExpanderEmit[]): Omit<GpioExpanderEmission, 'helpers'> {
  const each = emits.map(gpioExpanderEmission)
  // Blocks, not lines: two helpers share lines such as a closing brace.
  const helpers = [...new Set(each.flatMap((emission) => emission.helpers))]
  return {
    globals: [...helpers, ...each.flatMap((emission) => emission.globals)],
    poll: each.flatMap((emission) => emission.poll),
    flush: each.flatMap((emission) => emission.flush),
  }
}
