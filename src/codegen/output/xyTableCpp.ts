/**
 * The wiring map of a matrix (grid index to physical LED index) and its
 * lookup, for every generator.
 *
 * A map whose every index fits a byte is stored as bytes, half the flash of
 * `uint16_t`: every panel of 256 LEDs or fewer. A map that changes nothing
 * (a second output wired row by row) is the arithmetic alone.
 */
export function xyTableCpp(
  table: readonly number[],
  options: { suffix?: string; length: string | number; width: string | number },
): string[] {
  const suffix = options.suffix ?? ''
  const index = `(uint16_t)y * ${options.width} + x`
  if (table.every((led, cell) => led === cell)) {
    return [`uint16_t XY${suffix}(uint8_t x, uint8_t y) { return ${index}; }`]
  }
  const bytes = table.every((led) => led < 256)
  return [
    `const ${bytes ? 'uint8_t' : 'uint16_t'} _xytable${suffix}[${options.length}] PROGMEM = { ${table.join(',')} };`,
    `uint16_t XY${suffix}(uint8_t x, uint8_t y) { return ${bytes ? 'pgm_read_byte' : 'pgm_read_word'}(&_xytable${suffix}[${index}]); }`,
  ]
}
