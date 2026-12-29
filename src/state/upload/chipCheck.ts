// Whether the chip that answers on a port is the one the project builds for.
//
// The helper asks an Espressif board's ROM bootloader what it is before a
// build starts (`/api/serial/chip`). A build for another chip otherwise fails
// only at the flash, after the whole build and, on a first run, after the
// wrong chip's tools have downloaded.
import { targetFamilyFromFqbn } from '../../build/buildProfile'

/** Target families a bootloader answer can be compared with. Not the C61, which
 *  the helper names "ESP32-C6". */
const ESPRESSIF_FAMILIES = new Set([
  'esp32', 'esp32-s2', 'esp32-s3', 'esp32-c2', 'esp32-c3', 'esp32-c5', 'esp32-c6', 'esp32-h2', 'esp32-p4', 'esp8266',
])

/** Whether an upload to this target is worth asking the bootloader about. */
export function chipCheckApplies(fqbn: string): boolean {
  return ESPRESSIF_FAMILIES.has(targetFamilyFromFqbn(fqbn))
}

export interface ChipMismatch {
  /** What answered on the port, as esptool names it: "ESP32-S3". */
  detected: string
  /** What the project builds for, in the same style: "ESP32". */
  target: string
}

/**
 * The mismatch between the chip on the port and the upload target, or null
 * when they agree, the board did not answer, or the target is not an
 * Espressif chip. A null answer never stops an upload.
 */
export function chipMismatch(detected: string | null | undefined, fqbn: string): ChipMismatch | null {
  if (!detected || !chipCheckApplies(fqbn)) return null
  const target = targetFamilyFromFqbn(fqbn)
  if (detected.toLowerCase() === target) return null
  return { detected: detected.toUpperCase(), target: target.toUpperCase() }
}

/** What the Output console says when the wrong chip answers. */
export function chipMismatchMessage(mismatch: ChipMismatch, port: string): string {
  const article = (name: string) => (/^E/i.test(name) ? 'an' : 'a')
  return [
    '',
    `[error] The board on ${port} is ${article(mismatch.detected)} ${mismatch.detected}, but this project is set to build for ${article(mismatch.target)} ${mismatch.target}.`,
    'Nothing was built or uploaded.',
    `On the Hardware tab, click the board and choose your ${mismatch.detected} board, then press Upload again.`,
    `If the project's board is right, press Upload again and it builds for ${mismatch.target} anyway.`,
    '',
  ].join('\n')
}
