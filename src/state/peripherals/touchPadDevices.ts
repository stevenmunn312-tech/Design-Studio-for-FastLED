// The touch controllers a Touch Pad node can be, and the driver each is read with.
//
// A leaf module with no imports, for the same reason as environmentDevices.ts:
// the part type registry reads the chip names while the catalogue is loading.
// The drivers are in src/codegen/peripherals/touchPadCpp.ts.

export type TouchPadDriver = 'mpr121' | 'cap1188'

export interface TouchPadChip {
  driver: TouchPadDriver
  /** How many electrodes the chip has. */
  electrodes: number
  /** The largest touch threshold its register holds. */
  maxThreshold: number
  /**
   * Whether release has a threshold of its own. A chip without one releases
   * at a fixed fraction of the touch threshold, and the node's Release
   * threshold is not used.
   */
  releaseThreshold: boolean
  /**
   * The gains the chip's sensitivity takes, lowest first, when it has a choice:
   * the node's Sensitivity. A higher gain counts a lighter touch, or one
   * through a thicker panel, and also picks up more noise.
   */
  gains?: readonly number[]
}

export const TOUCH_PAD_CHIPS: Readonly<Record<string, TouchPadChip>> = {
  MPR121: { driver: 'mpr121', electrodes: 12, maxThreshold: 255, releaseThreshold: true },
  CAP1188: { driver: 'cap1188', electrodes: 8, maxThreshold: 127, releaseThreshold: false, gains: [1, 2, 4, 8] },
}

/** The chip names a Touch Pad part may carry (the type's devices list in partTypes.ts). */
export const TOUCH_PAD_DEVICES: readonly string[] = Object.keys(TOUCH_PAD_CHIPS)

/** Why a `touchPad` block cannot be used, or null when it can. */
export function touchPadBlockIssue(block: unknown): string | null {
  if (typeof block !== 'object' || block === null) return 'is not an object'
  const b = block as Record<string, unknown>
  const chip = TOUCH_PAD_CHIPS[String(b.device)]
  if (!chip) return null // an unknown device is the part-type registry's finding
  if (Number(b.electrodes) > chip.electrodes) return `electrodes: a ${String(b.device)} has ${chip.electrodes}`
  if (Number(b.touchThreshold) > chip.maxThreshold) return `touchThreshold: a ${String(b.device)} takes ${chip.maxThreshold} at most`
  return null
}
