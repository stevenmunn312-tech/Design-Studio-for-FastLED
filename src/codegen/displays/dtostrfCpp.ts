/**
 * `dtostrf`, which the Power Monitor layouts format readings with. The SAMD
 * cores ship it in a header `Arduino.h` does not include.
 */
export const DTOSTRF_INCLUDE_CPP = `#if defined(ARDUINO_ARCH_SAMD)
#include <avr/dtostrf.h>
#endif`
