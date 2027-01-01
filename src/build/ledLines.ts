/**
 * The logic lines that run from the controller to the LED outputs.
 *
 * A one-wire output has its data line. A clocked output (APA102 and its
 * family) has a clock line beside it, which needs the same conditioning: its
 * own level-shifter channel and its own 330 ohm resistor. The sheet, the
 * connection list, the parts list and the print pages all number shifter
 * channels from this one list, so a channel means the same pad in each.
 */
import type { HardwareManifestItem, HardwarePinUse } from './hardwareManifest'

export interface LedLine {
  item: HardwareManifestItem
  /** The output's place among the outputs listed. */
  outputIndex: number
  kind: 'data' | 'clock'
  /** The controller pin; undefined on an output whose pin is not set. */
  pin: HardwarePinUse | undefined
  /** The pad the line lands on at the first LED, as the strip prints it. */
  pad: 'DIN' | 'DI' | 'CI'
}

const CLOCK_PIN_KEYS: ReadonlySet<string> = new Set(['clockPin', 'leftClockPin', 'rightClockPin'])

/** The clock line's pin of a clocked LED output, or undefined on a one-wire one. */
export function ledClockPin(item: HardwareManifestItem): HardwarePinUse | undefined {
  return item.pins.find((pin) => CLOCK_PIN_KEYS.has(pin.propertyKey))
}

/** Every line of these LED outputs in shifter-channel order: each output's data, then its clock. */
export function ledLines(outputs: readonly HardwareManifestItem[]): LedLine[] {
  return outputs.flatMap((item, outputIndex): LedLine[] => {
    const clock = ledClockPin(item)
    const data: LedLine = { item, outputIndex, kind: 'data', pin: item.pins.find((pin) => pin !== clock), pad: clock ? 'DI' : 'DIN' }
    return clock ? [data, { item, outputIndex, kind: 'clock', pin: clock, pad: 'CI' }] : [data]
  })
}
