import { partById, type PartTouchPadSpec } from '../../build/parts/partCatalogue'
import { partIdOrDefault } from './partSpec'
import { TOUCH_PAD_CHIPS, type TouchPadChip } from './touchPadDevices'

export const MPR121_PART_ID = 'adafruit-mpr121-touch-sensor'

/** The part's touch pad block; `null` for an unknown part (a missing id is the default part). */
export function touchPadSpec(partId: unknown): PartTouchPadSpec | null {
  return partById(partIdOrDefault(partId, MPR121_PART_ID))?.touchPad ?? null
}

/** The chip a part carries, with its driver; null for an unknown part or an unknown chip. */
export function touchPadChip(partId: unknown): TouchPadChip | null {
  const device = touchPadSpec(partId)?.device
  return device ? TOUCH_PAD_CHIPS[device] ?? null : null
}

export function formatTouchPadAddress(address: number): string {
  return `0x${address.toString(16).toUpperCase().padStart(2, '0')}`
}

export function touchPadAddressOptions(partId: unknown): string[] {
  return touchPadSpec(partId)?.i2cAddresses.map(formatTouchPadAddress) ?? []
}

/** The address this node answers on, or `null` when the part cannot be strapped to it. */
export function touchPadAddress(props: Record<string, unknown>): number | null {
  const spec = touchPadSpec(props.partId)
  if (!spec) return null
  const raw = props.i2cAddress
  if (raw === undefined || raw === null || raw === '') return spec.defaultI2cAddress
  const value = typeof raw === 'number' ? raw : Number.parseInt(String(raw), 16)
  return Number.isInteger(value) && spec.i2cAddresses.includes(value) ? value : null
}

/**
 * A threshold property as the chip's 8-bit register value, falling back to the
 * part's own figure; `null` when the node's part is unknown.
 */
export function touchPadThreshold(props: Record<string, unknown>, which: 'touch' | 'release'): number | null {
  const spec = touchPadSpec(props.partId)
  if (!spec) return null
  const fallback = which === 'touch' ? spec.touchThreshold : spec.releaseThreshold
  const raw = props[which === 'touch' ? 'touchThreshold' : 'releaseThreshold']
  // Held to what the chip's register takes: 7 bits on a CAP1188.
  const top = touchPadChip(props.partId)?.maxThreshold ?? 255
  if (raw === undefined || raw === null || raw === '') return Math.min(top, fallback)
  const value = Math.round(Number(raw))
  return Number.isFinite(value) ? Math.max(1, Math.min(top, value)) : Math.min(top, fallback)
}

/** The Sensitivity choices, as saved: a chip takes those of them in its `gains`. */
export const TOUCH_PAD_SENSITIVITIES = ['1x', '2x', '4x', '8x'] as const

/** The node's Sensitivity as the place of its gain in the chip's list: 0, the lowest, for anything else. */
export function touchPadGainIndex(props: Record<string, unknown>): number {
  const gains = touchPadChip(props.partId)?.gains ?? []
  return Math.max(0, gains.indexOf(Number.parseInt(String(props.sensitivity ?? ''), 10)))
}

/**
 * The thresholds a part ships with, as node properties; empty for an unknown
 * part. A threshold is in the chip's own counts, so one carried over from
 * another chip means something else: an MPR121's 12 is a hair trigger on a
 * CAP1188, which ships at 64.
 */
export function touchPadPartThresholds(partId: unknown): { touchThreshold?: number; releaseThreshold?: number } {
  const spec = touchPadSpec(partId)
  return spec ? { touchThreshold: spec.touchThreshold, releaseThreshold: spec.releaseThreshold } : {}
}

/** Preview run-state keys: one button per electrode, and the last one touched. */
export const touchPadButtonKey = (nodeId: string, electrode: number) => `${nodeId}:touchpad:${electrode}`
export const touchPadLastElectrode = (nodeId: string) => `${nodeId}:touchpad:last`

export function touchPadElectrodeCount(partId: unknown): number {
  return touchPadSpec(partId)?.electrodes ?? 0
}

/** How many electrodes the node's per-pad outputs cover: the MPR121's twelve, the most any chip has. */
export const TOUCH_PAD_PAD_COUNT = 12

/** The per-electrode output for electrode `n`: true while that pad is touched. */
export const touchPadPadPort = (electrode: number) => `pad${electrode}`

/** Which electrode a per-pad output reads, or null for any other port. */
export function touchPadPadIndex(port: string): number | null {
  const match = /^pad(\d+)$/.exec(port)
  const electrode = match ? Number(match[1]) : NaN
  return Number.isInteger(electrode) && electrode < TOUCH_PAD_PAD_COUNT ? electrode : null
}
