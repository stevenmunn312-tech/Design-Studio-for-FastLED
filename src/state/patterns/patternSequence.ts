// A looping sequence of collection steps, shared by the Pattern Slideshow and
// the Music Player. The lane editor reads and writes it as a show whose axis
// is the sum of the holds. Firmware compiles the same steps into a table.

import type { ShowEvent, ShowFile } from '../../types/showFile'
import {
  ENERGY_BANDS, isEnergyBand, nextPatternIndex, type EnergyBand, type PickEntry, type PickMoment,
} from './patternPick'

export interface PatternStep {
  /**
   * The collection pattern's group id. This is the saved form, so reordering
   * or deleting collection rows cannot point a step at a different pattern.
   * Omit to pick by the tags below.
   */
  patternId?: string
  /**
   * Collection index, resolved from `patternId` against the wired collection.
   * Absent when the step picks by tag or its pattern left the collection.
   */
  index?: number
  sections?: string[]
  energy?: EnergyBand[]
  /** Seconds, or beats when the Music Player's Beat Transitions is on. */
  hold: number
  transition: string
  transitionSec: number
  speed?: number
  energyValue?: number
  brightness?: number
  palette?: string
  params?: Record<string, number>
  /** Ramp, in seconds, for the optional role and named-input values. */
  rampSec?: number
}

const HOLD_MIN = 0.05

/**
 * Group inputs live audio fills when a build has it, so a step value for one
 * of them is not played there (the preview's `semanticAudioInputs`).
 */
const AUDIO_ROLE_NAMES: ReadonlySet<string> = new Set([
  'bass', 'mids', 'treble', 'kick', 'snare', 'hihat', 'vocals', 'reactivity', 'beat', 'silence',
])

/** A step's value for one named group input, if the step sets it. A named
 *  input of the same name speaks over the Speed, Energy and Brightness fields. */
export function stepRoleValue(step: PatternStep, role: string): number | undefined {
  const named = step.params?.[role]
  if (named !== undefined && Number.isFinite(named)) return named
  const fixed = role === 'speed' ? step.speed
    : role === 'reactivity' ? step.energyValue
      : role === 'brightness' ? step.brightness
        : undefined
  return fixed !== undefined && Number.isFinite(fixed) ? fixed : undefined
}

/**
 * The group inputs these steps drive, in a fixed order: Speed, Energy and
 * Brightness, then each named input that is a C name. The preview and both
 * sketches take the list from here. `liveAudio` leaves out the inputs a build
 * with a microphone, line input or decoded song fills itself.
 */
export function sequenceRoleNames(steps: readonly PatternStep[], liveAudio = false): string[] {
  const names = ['speed', 'reactivity', 'brightness']
  for (const step of steps) {
    for (const name of Object.keys(step.params ?? {})) {
      if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(name) && name !== 'palette' && !names.includes(name)) names.push(name)
    }
  }
  return names.filter((name) => !(liveAudio && AUDIO_ROLE_NAMES.has(name))
    && steps.some((step) => stepRoleValue(step, name) !== undefined))
}

/**
 * What an input holds before the first step that sets it: the value the last
 * such step leaves behind. A sequence loops and a value holds until another
 * step changes it, so this makes the first pass play as every later one does.
 */
export function sequenceRoleStart(steps: readonly PatternStep[], role: string): number {
  for (let index = steps.length - 1; index >= 0; index--) {
    const value = stepRoleValue(steps[index], role)
    if (value !== undefined) return value
  }
  return 0
}

/** Show event params cannot carry an absent field, so a ramp is added only when it runs. */
function withRamp(
  params: Record<string, number | string>,
  rampMs: number,
): Record<string, number | string> {
  return rampMs > 0 ? { ...params, rampMs } : params
}

/**
 * Saved steps, with each `patternId` resolved to its index in `ids` (the wired
 * collection, in order). A step whose pattern is no longer collected keeps the
 * id but has no index, so it picks by its tags until the pattern returns.
 */
export function asPatternSteps(value: unknown, ids: readonly string[] = []): PatternStep[] {
  if (!Array.isArray(value)) return []
  const steps: PatternStep[] = []
  for (const raw of value) {
    if (!raw || typeof raw !== 'object') continue
    const step = raw as Partial<PatternStep>
    const hold = Number(step.hold)
    const transitionSec = Number(step.transitionSec)
    const patternId = typeof step.patternId === 'string' && step.patternId ? step.patternId : undefined
    const index = patternId === undefined ? -1 : ids.indexOf(patternId)
    const sections = Array.isArray(step.sections) ? step.sections.filter((tag): tag is string => typeof tag === 'string') : undefined
    const energy = Array.isArray(step.energy) ? step.energy.filter(isEnergyBand) : undefined
    const params: Record<string, number> = {}
    if (step.params && typeof step.params === 'object') {
      for (const [key, item] of Object.entries(step.params)) {
        const n = Number(item)
        if (Number.isFinite(n)) params[key] = n
      }
    }
    steps.push({
      ...(patternId !== undefined ? { patternId } : {}),
      ...(index >= 0 ? { index } : {}),
      ...(sections && sections.length ? { sections } : {}),
      ...(energy && energy.length ? { energy } : {}),
      hold: Number.isFinite(hold) && hold > 0 ? hold : 8,
      transition: typeof step.transition === 'string' && step.transition ? step.transition : 'crossfade',
      transitionSec: Number.isFinite(transitionSec) && transitionSec >= 0 ? transitionSec : 1,
      ...(Number.isFinite(Number(step.speed)) ? { speed: Number(step.speed) } : {}),
      ...(Number.isFinite(Number(step.energyValue)) ? { energyValue: Number(step.energyValue) } : {}),
      ...(Number.isFinite(Number(step.brightness)) ? { brightness: Number(step.brightness) } : {}),
      ...(typeof step.palette === 'string' && step.palette ? { palette: step.palette } : {}),
      ...(Object.keys(params).length ? { params } : {}),
      ...(Number.isFinite(Number(step.rampSec)) && Number(step.rampSec) > 0 ? { rampSec: Number(step.rampSec) } : {}),
    })
  }
  return steps
}

/**
 * The saved form of steps the lane editor produced: an index becomes the group
 * id it names in `ids`, and the index itself is not stored.
 */
export function storedPatternSteps(steps: readonly PatternStep[], ids: readonly string[]): PatternStep[] {
  return steps.map(({ index, patternId, ...rest }) => {
    const id = index !== undefined ? ids[index] : patternId
    return id ? { patternId: id, ...rest } : rest
  })
}

/** Milliseconds one step occupies on the editor axis. */
export function stepHoldMs(step: PatternStep, beatMs: number, countBeats: boolean): number {
  const unit = countBeats ? Math.max(1, beatMs) : 1000
  return Math.max(1, Math.round(Math.max(HOLD_MIN, step.hold) * unit))
}

export function sequenceDurationMs(steps: readonly PatternStep[], beatMs: number, countBeats: boolean): number {
  return steps.reduce((sum, step) => sum + stepHoldMs(step, beatMs, countBeats), 0)
}

/** What a step holds that the axis may not draw. It rides on the step's
 *  SET_PATTERN event, so a moved, copied or deleted clip takes it along. */
function carriedStepParams(
  step: PatternStep,
  opening: boolean,
  paramNames: readonly string[],
): Record<string, number | string> {
  const carried: Record<string, number | string> = { stepStyle: step.transition }
  // The opening step has no TRANSITION on the axis, but its transition plays on
  // every wrap.
  if (opening) carried.stepOpenSec = step.transitionSec
  if (step.patternId) carried.stepPatternId = step.patternId
  if (step.sections?.length) carried.stepSections = step.sections.join(',')
  if (step.energy?.length) carried.stepEnergy = step.energy.join(',')
  if (step.rampSec) carried.stepRampSec = step.rampSec
  for (const [name, value] of Object.entries(step.params ?? {})) {
    if (!paramNames.includes(name)) carried[`stepParam:${name}`] = value
  }
  return carried
}

/** A step added from another one picks the same way but takes none of its
 *  transition, ramp or values. */
export function newStepParams(params: ShowEvent['params']): ShowEvent['params'] {
  return Object.fromEntries(Object.entries(params).filter(([key]) => !/^step(Style|OpenSec|RampSec|Param:)/.test(key)))
}

/**
 * Steps become a show the lane editor already knows how to draw. Pattern clips
 * run from one step to the next. The transition is the overlap at the start
 * of the incoming clip. Role values sit on that same instant.
 */
export function sequenceToShow(
  steps: readonly PatternStep[],
  beatMs: number,
  countBeats: boolean,
  paramNames: readonly string[] = [],
): ShowFile {
  const events: ShowEvent[] = []
  let t = 0
  steps.forEach((step, order) => {
    const holdMs = stepHoldMs(step, beatMs, countBeats)
    if (order > 0 && step.transitionSec > 0) {
      events.push({
        t,
        cmd: 'TRANSITION',
        params: { type: step.transition, duration: step.transitionSec },
      })
    }
    events.push({
      t,
      cmd: 'SET_PATTERN',
      params: {
        ...(step.index === undefined ? { index: -1, tag: 1 } : { index: step.index }),
        ...carriedStepParams(step, order === 0, paramNames),
      },
    })
    const rampMs = step.rampSec && step.rampSec > 0 ? Math.round(step.rampSec * 1000) : 0
    if (step.speed !== undefined) events.push({ t, cmd: 'SET_SPEED', params: withRamp({ value: step.speed }, rampMs) })
    if (step.brightness !== undefined) events.push({ t, cmd: 'SET_BRIGHTNESS', params: withRamp({ value: step.brightness }, rampMs) })
    if (step.energyValue !== undefined) events.push({ t, cmd: 'SET_ENERGY', params: withRamp({ value: step.energyValue }, rampMs) })
    if (step.palette) events.push({ t, cmd: 'SET_PALETTE', params: { name: step.palette } })
    if (step.params) {
      for (const [name, value] of Object.entries(step.params)) {
        const index = paramNames.indexOf(name)
        if (index < 0) continue
        events.push({ t, cmd: 'SET_PARAM', params: withRamp({ index, value }, rampMs) })
      }
    }
    t += holdMs
  })
  return {
    version: 2,
    songTitle: 'Sequence',
    durationMs: Math.max(t, 1),
    bpm: countBeats && beatMs > 0 ? Math.round(60000 / beatMs) : 120,
    events,
    ...(paramNames.length ? { params: [...paramNames] } : {}),
  }
}

function eventRampSec(event: ShowEvent | undefined): number | undefined {
  if (!event) return undefined
  const rampMs = Number(event.params.rampMs ?? 0)
  return rampMs > 0 ? rampMs / 1000 : undefined
}

/**
 * The inverse of sequenceToShow. A pattern event with no index is a tag step.
 * Each step reads what its own pattern event carries, never the step that used
 * to sit at its position.
 */
export function showToSequence(
  show: ShowFile,
  _previous: readonly PatternStep[],
  beatMs: number,
  countBeats: boolean,
): PatternStep[] {
  const patterns = show.events
    .map((event, index) => ({ event, index }))
    .filter((item) => item.event.cmd === 'SET_PATTERN')
  if (patterns.length === 0) return []
  const unit = countBeats ? Math.max(1, beatMs) : 1000
  return patterns.map((item, order) => {
    const start = item.event.t
    const end = patterns[order + 1]?.event.t ?? show.durationMs
    const hold = Math.max(HOLD_MIN, (end - start) / unit)
    const at = show.events.filter((event) => event.t === start)
    const transition = at.find((event) => event.cmd === 'TRANSITION')
    const speed = at.find((event) => event.cmd === 'SET_SPEED')
    const brightness = at.find((event) => event.cmd === 'SET_BRIGHTNESS')
    const energy = at.find((event) => event.cmd === 'SET_ENERGY')
    const palette = at.find((event) => event.cmd === 'SET_PALETTE')
    const carried = item.event.params
    const tagged = carried.index === undefined || Number(carried.index) < 0 || carried.tag === 1
    const sections = carried.stepSections ? String(carried.stepSections).split(',') : []
    const bands = carried.stepEnergy ? String(carried.stepEnergy).split(',').filter(isEnergyBand) : []
    const params: Record<string, number> = {}
    for (const [key, value] of Object.entries(carried)) {
      if (key.startsWith('stepParam:')) params[key.slice('stepParam:'.length)] = Number(value)
    }
    for (const event of at) {
      if (event.cmd !== 'SET_PARAM') continue
      const name = show.params?.[Number(event.params.index)]
      if (!name) continue
      params[name] = Number(event.params.value)
    }
    // With no value drawn on the step there is no ramp to read off the axis.
    const values = at.filter((event) => event.cmd === 'SET_PARAM' || event === speed || event === brightness || event === energy)
    const rampSec = values.length > 0
      ? values.map(eventRampSec).find((sec) => sec !== undefined)
      : Number(carried.stepRampSec ?? 0)
    const index = Math.max(0, Math.round(Number(carried.index)))
    const step: PatternStep = {
      ...(tagged ? {} : { index }),
      // A step whose pattern left the collection draws as a tag step; keep its
      // id so it plays that pattern again once the pattern returns.
      ...(tagged && carried.stepPatternId ? { patternId: String(carried.stepPatternId) } : {}),
      ...(sections.length ? { sections } : {}),
      ...(bands.length ? { energy: bands } : {}),
      hold,
      transition: String((transition ? transition.params.type : carried.stepStyle) ?? 'crossfade'),
      transitionSec: transition ? Number(transition.params.duration ?? 1) : Number(carried.stepOpenSec ?? 0),
      ...(speed ? { speed: Number(speed.params.value) } : {}),
      ...(brightness ? { brightness: Number(brightness.params.value) } : {}),
      ...(energy ? { energyValue: Number(energy.params.value) } : {}),
      ...(palette ? { palette: String(palette.params.name) } : {}),
      ...(Object.keys(params).length ? { params } : {}),
      ...(rampSec ? { rampSec } : {}),
    }
    return step
  })
}

export interface SequenceCursor {
  /** Index into the step list. */
  index: number
  /** Show time, in seconds, when this step began. */
  start: number
  /** Beats counted inside this step. The beat that begins the step is zero. */
  beats: number
  /** Collection index resolved for this step. A tag step draws once, on entry. */
  patternIndex: number
}

/** No step resolved yet, so the first advance resolves step 0 as the opening. */
export function blankSequenceCursor(): SequenceCursor {
  return { index: 0, start: 0, beats: 0, patternIndex: -1 }
}

export interface SequenceAdvance {
  cursor: SequenceCursor
  /** True on the frame a new step begins, which is when Restart clears state. */
  entered: boolean
  step: PatternStep | null
}

/**
 * One preview frame of a sequence.
 * `t` is the show clock in seconds. `stepDelta` is Next/Previous (Player
 * Controls). An empty list holds `current` and does not advance. Beat holds
 * count `beatEdge` and ignore the clock; second holds ignore beats.
 */
export function advanceSequence(
  steps: readonly PatternStep[],
  cursor: SequenceCursor,
  entries: readonly PickEntry[],
  current: number,
  t: number,
  beatEdge: boolean,
  countBeats: boolean,
  stepDelta: number,
  rand: () => number,
): SequenceAdvance {
  if (steps.length === 0) {
    return { cursor: { ...cursor, patternIndex: current }, entered: false, step: null }
  }
  const count = steps.length
  let index = ((cursor.index % count) + count) % count
  let start = cursor.start
  let beats = cursor.beats
  let patternIndex = cursor.patternIndex
  let entered = false
  const jump = Math.trunc(stepDelta)
  if (jump !== 0) {
    index = ((index + jump) % count + count) % count
    start = t
    beats = 0
    entered = true
  } else {
    const hold = Math.max(HOLD_MIN, steps[index].hold)
    const due = countBeats ? beatEdge && beats + 1 >= hold : t >= start + hold
    if (due) {
      index = (index + 1) % count
      start = t
      beats = 0
      entered = true
    } else if (countBeats && beatEdge) {
      beats += 1
    }
  }
  // The opening step resolves the way the sketches open: an explicit index,
  // or the first eligible pattern with no draw.
  const opening = !entered && patternIndex < 0
  if (entered || opening || patternIndex >= Math.max(entries.length, 1)) {
    patternIndex = resolveStepPattern(steps[index], entries, current, rand, opening ? 'opening' : 'next')
  }
  return {
    cursor: { index, start, beats, patternIndex },
    entered,
    step: steps[index],
  }
}

export function resolveStepPattern(
  step: PatternStep,
  entries: readonly PickEntry[],
  current: number,
  rand: () => number,
  mode: 'next' | 'opening' = 'next',
): number {
  if (entries.length === 0) return 0
  if (step.index !== undefined && Number.isFinite(step.index)) {
    const index = Math.round(step.index)
    if (index >= 0 && index < entries.length) return index
  }
  const moment: PickMoment = {
    energy: null,
    section: null,
    energies: step.energy ?? null,
    sections: step.sections ?? null,
  }
  return nextPatternIndex(entries, current, moment, mode, rand).index
}

export function stepMomentTags(step: PatternStep): { sections: string[]; energy: EnergyBand[] } {
  return {
    sections: step.sections ?? [],
    energy: (step.energy ?? []).filter((band) => (ENERGY_BANDS as readonly string[]).includes(band)),
  }
}
