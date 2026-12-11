/**
 * The smallest sketch that proves a board can be built for and flashed.
 *
 * It answers one question: does the chain from this computer to this board
 * work? Build tools, board choice, USB cable, port and bootloader, with the
 * graph, FastLED and all wiring taken out of the question. When it runs and a
 * project does not, the fault is in the project or the wiring; when it does
 * not run, nothing in the project could have.
 *
 * Generated from nothing: no graph, no validation, no library. The board's
 * own core says which pin its LED is on (`LED_BUILTIN`), so there is no pin
 * table to keep; on a board whose core names none, the serial line is the
 * proof. Like the other diagnostic sketches it is temporary: the board runs
 * it until the project is uploaded again.
 */

export const BLINK_SERIAL_BAUD = 115200
/** What the sketch prints each second, followed by a count. */
export const BLINK_SERIAL_MARKER = 'FLS blink'

export function generateBlinkSketch(): string {
  return `// Design Studio for FastLED: blink test.
// Flashes the board's built-in LED once a second and counts on the serial
// port at ${BLINK_SERIAL_BAUD} baud. It uses no library and no wiring.

void setup() {
  Serial.begin(${BLINK_SERIAL_BAUD});
#ifdef LED_BUILTIN
  pinMode(LED_BUILTIN, OUTPUT);
#endif
}

void loop() {
  static unsigned long count = 0;
#ifdef LED_BUILTIN
  digitalWrite(LED_BUILTIN, HIGH);
#endif
  Serial.print(F("${BLINK_SERIAL_MARKER} "));
  Serial.print(count++);
#ifdef LED_BUILTIN
  Serial.println(F(" (built-in LED blinking)"));
#else
  Serial.println(F(" (this board names no built-in LED)"));
#endif
  delay(500);
#ifdef LED_BUILTIN
  digitalWrite(LED_BUILTIN, LOW);
#endif
  delay(500);
}
`
}
