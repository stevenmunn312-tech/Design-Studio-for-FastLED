import { MAX_PIN_NUMBER } from '../build/boards/boardGpio'
import { isPartPinRef } from '../build/parts/partReferences'
import { safeId } from './cppLiterals'
import { gpioExpanderReadCpp, gpioExpanderWriteCpp } from './peripherals/gpioExpanderCpp'
import { adcExpanderLevelCpp } from './peripherals/adcExpanderCpp'
import { ANALOG_FULL_SCALE_CPP, analogLevelCpp } from './helpers/analogReadCpp'

// Every hardware-facing generator routes user-entered Arduino pin values
// through this helper so fractional, non-finite, and wildly out-of-range
// values never reach firmware. Board-specific availability and electrical
// capabilities are checked separately by validateGraph.
//
// A `{ part, pin }` reference to a pin on another part (partReferences.ts) is not
// a GPIO and never becomes one: it reads as unset. Code is not generated for a
// node holding one at all (`withoutUnresolved`); this keeps the helper honest
// for any caller that reaches it anyway.
export function sanitizePin(value: unknown, fallback: number, min = 0, max = MAX_PIN_NUMBER): number {
  if (isPartPinRef(value)) return fallback
  // A cleared pin field is '' and Number('') is 0, so without this guard an
  // empty field compiled as GPIO 0 while the hardware manifest treated it as
  // unset; both sides must agree on the board default.
  if (typeof value === 'string' && value.trim() === '') return fallback
  const n = Math.round(Number(value))
  return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : fallback
}

// A digital pin as the sketch reaches it: a controller GPIO through the
// Arduino calls, or a pin of a GPIO expander through that expander's words
// (peripherals/gpioExpanderCpp.ts). Only the parts an expander may carry call
// these (state/peripherals/gpioExpander.ts), so a reference anywhere else still
// reads as unset through `sanitizePin`.

/** `digitalRead(5)`, or the level last read from an expander pin. */
export function digitalReadCpp(value: unknown, fallback: number): string {
  return isPartPinRef(value)
    ? gpioExpanderReadCpp(safeId(value.part), value.pin)
    : `digitalRead(${sanitizePin(value, fallback)})`
}

/**
 * `pinMode(5, INPUT);`, or null for an expander pin, whose direction and
 * pull-up the expander sets for all its pins at once.
 */
export function inputPinModeCpp(value: unknown, fallback: number, pullUp: boolean): string | null {
  return isPartPinRef(value) ? null : `pinMode(${sanitizePin(value, fallback)}, ${pullUp ? 'INPUT_PULLUP' : 'INPUT'});`
}

/** `digitalWrite(5, level);`, or the same level set on an expander pin. */
export function digitalWriteCpp(value: unknown, fallback: number, level: string): string {
  return isPartPinRef(value)
    ? gpioExpanderWriteCpp(safeId(value.part), value.pin, level)
    : `digitalWrite(${sanitizePin(value, fallback)}, ${level});`
}

/**
 * An analog pin as a level from 0 to 1: the controller's own `analogRead`
 * over its full scale, or the last level of an external ADC's channel
 * (peripherals/adcExpanderCpp.ts). `prelude` is what must be emitted before the
 * expression: the full-scale definition for a controller pin, nothing for an
 * ADC channel. Only the parts an ADC may carry call this
 * (state/peripherals/adcExpander.ts).
 */
export function analogPinLevelCpp(value: unknown, fallback: number): { prelude: readonly string[]; level: string } {
  return isPartPinRef(value)
    ? { prelude: [], level: adcExpanderLevelCpp(safeId(value.part), value.pin) }
    : { prelude: ANALOG_FULL_SCALE_CPP, level: analogLevelCpp(sanitizePin(value, fallback)) }
}
