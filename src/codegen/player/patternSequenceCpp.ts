// PROGMEM step table for a Pattern Slideshow or Music Player sequence.
// The dwell / next-pattern block is replaced by this walker. Transition arms
// are narrowed by the caller to the styles these steps name.

import { transitionStyleIds } from '../performanceGenerator'
import { energyMask, type EnergyBand } from '../../state/patterns/patternPick'
import { sequenceRoleStart, stepRoleValue, type PatternStep } from '../../state/patterns/patternSequence'
import { floatLit } from '../cppLiterals'

const SECTION_BITS: Record<string, number> = {
  intro: 1, verse: 2, buildup: 4, drop: 8, chorus: 16, bridge: 32, outro: 64,
}

function sectionMask(tags: readonly string[]): number {
  let mask = 0
  for (const tag of tags) mask |= SECTION_BITS[tag] ?? 0
  return mask
}

function styleId(name: string): number {
  return transitionStyleIds([name])[0] ?? 0
}

/** `countBeats` 'gated' keeps each hold both ways, for a show that switches between them while it runs. */
export function sequenceTableCpp(steps: readonly PatternStep[], countBeats: boolean | 'gated' = false): string {
  const cell = (values: readonly string[]) => values.join(', ')
  const beats = (step: PatternStep) => String(Math.max(1, Math.round(Math.max(0.05, step.hold))))
  const hold = (step: PatternStep) => countBeats === true
    ? beats(step)
    : String(Math.max(1, Math.round(Math.max(0.05, step.hold) * 1000)))
  return [
    `static const int16_t seqIndex[] PROGMEM = { ${cell(steps.map((step) => String(step.index === undefined ? -1 : Math.max(0, Math.round(step.index)))))} };`,
    `static const uint32_t seqHoldMs[] PROGMEM = { ${cell(steps.map(hold))} };`,
    ...(countBeats === 'gated' ? [`static const uint32_t seqHoldBeats[] PROGMEM = { ${cell(steps.map(beats))} };`] : []),
    `static const uint8_t seqTrans[] PROGMEM = { ${cell(steps.map((step) => String(styleId(step.transition))))} };`,
    `static const uint32_t seqTransMs[] PROGMEM = { ${cell(steps.map((step) => String(Math.max(0, Math.round(step.transitionSec * 1000)))))} };`,
    `static const uint8_t seqBand[] PROGMEM = { ${cell(steps.map((step) => String(energyMask((step.energy ?? []) as EnergyBand[]))))} };`,
    `static const uint8_t seqSection[] PROGMEM = { ${cell(steps.map((step) => String(sectionMask(step.sections ?? []))))} };`,
    `static const uint16_t SEQ_COUNT = ${steps.length};`,
  ].join('\n')
}

/** The sketch's name for one step-driven group input's current value. */
export const sequenceRoleVar = (role: string) => `seqRole_${role}`

export interface SequenceRolesCpp {
  /** File-scope values and tables. They go above the pattern dispatch, which reads the values. */
  globals: string[]
  /**
   * Lines for the walker, after the step is settled and before the patterns
   * draw. `now` is the walker's clock in ms; `seqStep` and `seqAt` are in scope.
   */
  service: (now: string, indent: string) => string[]
}

/**
 * The step values a sequence feeds its patterns' group inputs
 * (`evalPatternShow` in nodes/show/evaluate.ts is the preview of this). `roles`
 * are the inputs the compiled patterns take, so nothing is kept for one no
 * pattern reads. A step that does not set an input holds NAN and leaves it be.
 */
export function sequenceRolesCpp(steps: readonly PatternStep[], roles: readonly string[]): SequenceRolesCpp {
  if (roles.length === 0) return { globals: [], service: () => [] }
  const ramps = steps.some((step) => (step.rampSec ?? 0) > 0)
  const cell = (step: PatternStep, role: string) => {
    const value = stepRoleValue(step, role)
    return value === undefined ? 'NAN' : floatLit(value)
  }
  const globals = [
    '// Step values for the patterns\' group inputs. NAN: the step leaves the input as it is.',
    ...roles.flatMap((role) => [
      `static const float seqRoleTo_${role}[] PROGMEM = { ${steps.map((step) => cell(step, role)).join(', ')} };`,
      `static float ${sequenceRoleVar(role)} = ${floatLit(sequenceRoleStart(steps, role))};`,
      ...(ramps ? [`static float seqRoleFrom_${role} = ${floatLit(sequenceRoleStart(steps, role))};`] : []),
    ]),
    ...(ramps
      ? [`static const uint32_t seqRampMs[] PROGMEM = { ${steps.map((step) => String(Math.max(0, Math.round((step.rampSec ?? 0) * 1000)))).join(', ')} };`]
      : []),
  ]
  const service = (now: string, indent: string) => {
    const lines = ramps
      ? [
          '// A new step ramps each input from what it held as the step began.',
          'static uint16_t seqRoleStep = 0xFFFF;',
          'static uint32_t seqRoleAt = 0;',
          'if (seqRoleStep != seqStep || seqRoleAt != seqAt) {',
          '  seqRoleStep = seqStep; seqRoleAt = seqAt;',
          ...roles.map((role) => `  seqRoleFrom_${role} = ${sequenceRoleVar(role)};`),
          '}',
          'const uint32_t seqRampDur = pgm_read_dword(&seqRampMs[seqStep]);',
          `const uint32_t seqRampAt = (uint32_t)(${now} - seqAt);`,
          ...roles.flatMap((role) => [
            `{ const float to = pgm_read_float(&seqRoleTo_${role}[seqStep]);`,
            `  if (!isnan(to)) ${sequenceRoleVar(role)} = (seqRampDur == 0 || seqRampAt >= seqRampDur) ? to`
              + ` : seqRoleFrom_${role} + (to - seqRoleFrom_${role}) * ((float)seqRampAt / (float)seqRampDur); }`,
          ]),
        ]
      : roles.map((role) =>
          `{ const float to = pgm_read_float(&seqRoleTo_${role}[seqStep]); if (!isnan(to)) ${sequenceRoleVar(role)} = to; }`)
    return lines.map((line) => indent + line)
  }
  return { globals, service }
}

/** Resolve one step to a pattern index. Tag steps use the pick helper when it was emitted. */
export function sequenceChooseCpp(target: string, hasPick: boolean, classicNext: string): string[] {
  return [
    `int16_t chosen = (int16_t)pgm_read_word(&seqIndex[seqStep]);`,
    `uint8_t bandBit = pgm_read_byte(&seqBand[seqStep]);`,
    `uint8_t sectionBit = pgm_read_byte(&seqSection[seqStep]);`,
    hasPick
      ? `${target} = chosen < 0 ? patternPick(cur, seqStep == 0 && !seqInit ? 3 : 1, bandBit, sectionBit) : (uint8_t)chosen;`
      : `${target} = chosen < 0 ? (uint8_t)(${classicNext}) : (uint8_t)chosen;`,
  ]
}
