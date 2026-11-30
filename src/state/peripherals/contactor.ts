import {
  partById,
  type PartContactorSpec,
  type PartMainsSwitchSpec,
} from '../../build/parts/partCatalogue'
import { partIdOrDefault } from './partSpec'

/**
 * A contactor on the bench: one node per physical contactor. It carries no
 * signal and has no firmware of its own. A relay or Power Switch channel
 * switches its coil (`coilDriver`), and the supplies whose mains feed it
 * switches name it in `switchedBy`. The AC plan (`build/power/mainsBanks.ts`)
 * reads its catalogue `contactor` and `mainsSwitch` blocks.
 */
export const CONTACTOR_NODE_TYPE = 'Contactor'
export const DEFAULT_CONTACTOR_PART_ID = 'finder-22-44-0-024-4310'

/** The nominal mains voltages a bank can be planned at, as select values. */
export const MAINS_VOLTAGES = ['230', '120'] as const
export const DEFAULT_MAINS_VOLTAGE = '230'
/** IEC 60898-1 miniature-breaker curves. */
export const BREAKER_CURVES = ['B', 'C', 'D'] as const
export type BreakerCurve = typeof BREAKER_CURVES[number]
export const BREAKER_CURVE_UNDECLARED = 'Not declared'
/** The curve select's choices; anything but B, C or D is undeclared. */
export const BREAKER_CURVE_OPTIONS = [BREAKER_CURVE_UNDECLARED, ...BREAKER_CURVES] as const
/** Bounds the breaker-rating field accepts; 0 means not declared. */
export const BREAKER_RATING_A = { min: 0, max: 125, step: 1, default: 0 } as const

/** The properties every mains switch (a relay module or a contactor) carries for its upstream circuit. */
export const MAINS_CIRCUIT_DEFAULTS = {
  mainsVac: DEFAULT_MAINS_VOLTAGE,
  breakerA: BREAKER_RATING_A.default,
  breakerCurve: BREAKER_CURVE_UNDECLARED,
} as const

/** The keys of `MAINS_CIRCUIT_DEFAULTS`, shown only on a switch that feeds a bank. */
export const MAINS_CIRCUIT_KEYS: readonly string[] = Object.keys(MAINS_CIRCUIT_DEFAULTS)

export function contactorSpec(partId: unknown): PartContactorSpec | undefined {
  return partById(partIdOrDefault(partId, DEFAULT_CONTACTOR_PART_ID))?.contactor
}

/** A part's mains-switching ratings: an SSR relay part or a contactor. Absent when it has none. */
export function mainsSwitchSpec(partId: unknown): PartMainsSwitchSpec | undefined {
  const id = typeof partId === 'string' ? partId.trim() : ''
  return id === '' ? undefined : partById(id)?.mainsSwitch
}

/**
 * A reference to one switching channel: `<nodeId>#<channel>` with the
 * channel counted from 1. A contactor is named by its node id alone.
 */
export function channelRef(nodeId: string, channel: number): string {
  return `${nodeId}#${channel}`
}

export function parseChannelRef(ref: unknown): { nodeId: string; channel: number } | null {
  if (typeof ref !== 'string' || ref.trim() === '') return null
  const match = /^(.*)#(\d+)$/.exec(ref.trim())
  if (!match) return { nodeId: ref.trim(), channel: 1 }
  const channel = Number(match[2])
  return match[1] !== '' && channel >= 1 ? { nodeId: match[1], channel } : null
}

/** The declared nominal mains voltage, falling back to 230 V. */
export function mainsVoltage(value: unknown): number {
  return String(value) === '120' ? 120 : 230
}

/** The declared breaker: its rating in A (null when not declared) and its curve (null when not declared). */
export function declaredBreaker(props: Record<string, unknown>): { ratingA: number | null; curve: BreakerCurve | null } {
  const rating = Number(props.breakerA)
  const curve = String(props.breakerCurve ?? '')
  return {
    ratingA: Number.isFinite(rating) && rating > 0 ? Math.min(BREAKER_RATING_A.max, rating) : null,
    curve: (BREAKER_CURVES as readonly string[]).includes(curve) ? curve as BreakerCurve : null,
  }
}
