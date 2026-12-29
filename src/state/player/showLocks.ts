// Locked spans replace the whole-show edited freeze.
//
// An edit locks the section it falls in. Regeneration keeps events inside a
// lock and writes the rest again. At each boundary the regenerated side
// restates pattern, palette, speed, energy and brightness, so neither side
// inherits the other's channels. A legacy edited show with no locks is one
// lock over the whole duration: the first later edit must not unlock the rest.

import type { ShowEvent, ShowFile, SongSection } from '../../types/showFile'
import { showStateAt } from './showPreview'
import { applyRamp, blankRampChannel } from './showRamp'
import { sortShowEvents } from '../../codegen/performanceGenerator'

export interface ShowLock {
  startMs: number
  endMs: number
}

export function normalizeLocks(locks: readonly ShowLock[], durationMs: number): ShowLock[] {
  const spans = locks
    .map((lock) => ({
      startMs: Math.max(0, Math.min(durationMs, Math.round(lock.startMs))),
      endMs: Math.max(0, Math.min(durationMs, Math.round(lock.endMs))),
    }))
    .filter((lock) => lock.endMs > lock.startMs)
    .sort((a, b) => a.startMs - b.startMs || a.endMs - b.endMs)
  const merged: ShowLock[] = []
  for (const lock of spans) {
    const prev = merged[merged.length - 1]
    if (prev && lock.startMs <= prev.endMs) prev.endMs = Math.max(prev.endMs, lock.endMs)
    else merged.push({ ...lock })
  }
  return merged
}

/** `edited` with no lock list is the old whole-show freeze. */
export function effectiveLocks(show: ShowFile, edited: boolean): ShowLock[] {
  if (show.locks) return normalizeLocks(show.locks, show.durationMs)
  if (edited) return [{ startMs: 0, endMs: show.durationMs }]
  return []
}

export function lockContains(lock: ShowLock, t: number): boolean {
  return t >= lock.startMs && t < lock.endMs
}

export function sectionLockAt(sections: readonly SongSection[], t: number): ShowLock | null {
  const section = sections.find((item) => t >= item.startMs && t < item.endMs)
  if (!section) return null
  return { startMs: section.startMs, endMs: section.endMs }
}

const RAMPED_CHANNELS = [
  ['SET_SPEED', 'speed'],
  ['SET_ENERGY', 'energy'],
  ['SET_BRIGHTNESS', 'brightness'],
] as const

/** What `events` leave in force at `t`, before anything that happens at `t`. */
function stateEntering(show: ShowFile, events: readonly ShowEvent[], t: number) {
  return showStateAt({ ...show, events: events.filter((event) => event.t < t) }, t)
}

/** The rest of a `cmd` ramp that `source` is still running at `t`. */
function rampRemainder(source: ShowFile, cmd: ShowEvent['cmd'], t: number): ShowEvent[] {
  const channel = blankRampChannel(0)
  for (const event of source.events) {
    if (event.cmd === cmd && event.t < t) applyRamp(channel, event.t, Number(event.params.value), Number(event.params.rampMs ?? 0))
  }
  const span = channel.span
  if (!span || span.t + span.rampMs <= t) return []
  return [{ t, cmd, params: { value: span.to, rampMs: span.t + span.rampMs - t } }]
}

/**
 * The events that hand `source`'s channels over at `t`. A ramp that `source`
 * is part way through carries on from there, so an edge inside a fade does not
 * hold its half-way level. A real event at `t` is never replaced: sampling a
 * ramp at its start gives the old value, so a restatement would undo it. A real
 * ramp does start from whatever the other side left behind, so where that
 * differs from `source`, its starting value is restated just before it.
 */
function restate(source: ShowFile, merged: readonly ShowEvent[], t: number): ShowEvent[] {
  const state = showStateAt(source, t)
  const real = merged.filter((event) => event.t === t)
  const restated: ShowEvent[] = []
  if (!real.some((event) => event.cmd === 'SET_PATTERN')) {
    restated.push(state.patternIndex >= 0
      ? { t, cmd: 'SET_PATTERN', params: { index: state.patternIndex } }
      : { t, cmd: 'SET_PATTERN', params: { name: state.pattern } })
  }
  if (!real.some((event) => event.cmd === 'SET_PALETTE')) {
    restated.push({ t, cmd: 'SET_PALETTE', params: { name: state.palette } })
  }
  for (const [cmd, channel] of RAMPED_CHANNELS) {
    const first = real.find((event) => event.cmd === cmd)
    if (!first) {
      restated.push({ t, cmd, params: { value: state[channel] } }, ...rampRemainder(source, cmd, t))
    } else if (Number(first.params.rampMs ?? 0) > 0) {
      const from = stateEntering(source, source.events, t)[channel]
      if (stateEntering(source, merged, t)[channel] !== from) restated.push({ t, cmd, params: { value: from } })
    }
  }
  return restated
}

/**
 * Keep `locked` events inside each span, take `fresh` events outside them, and
 * restate the five channels at both edges. The start edge copies the locked
 * show, so regenerated history does not leak in. The end edge copies the fresh
 * show, so locked history does not leak out.
 */
export function regenerateKeepingLocks(locked: ShowFile, fresh: ShowFile, locks: readonly ShowLock[]): ShowFile {
  const spans = normalizeLocks(locks, Math.max(locked.durationMs, fresh.durationMs))
  if (spans.length === 0) return fresh
  const inside = (t: number) => spans.some((lock) => lockContains(lock, t))
  let events = sortShowEvents([
    ...locked.events.filter((event) => inside(event.t)),
    ...fresh.events.filter((event) => !inside(event.t)),
  ])
  // The sort is stable, so a restatement listed first lands ahead of a real
  // ramp on the same instant.
  const handOver = (source: ShowFile, t: number) => {
    events = sortShowEvents([...restate(source, events, t), ...events])
  }
  for (const lock of spans) {
    handOver(locked, lock.startMs)
    if (lock.endMs < fresh.durationMs) handOver(fresh, lock.endMs)
  }
  return {
    ...fresh,
    events,
    ...(locked.sections ? { sections: locked.sections } : {}),
    locks: spans,
  }
}

function eventKey(event: ShowEvent): string {
  return JSON.stringify([event.t, event.cmd, event.params])
}

/** Section spans that contain an event the edit added, removed or retimed. */
export function locksForEventChanges(
  previous: ShowFile,
  next: ShowFile,
  sections: readonly SongSection[],
): ShowLock[] {
  const before = new Set(previous.events.map(eventKey))
  const after = new Set(next.events.map(eventKey))
  const locks: ShowLock[] = []
  const mark = (t: number) => {
    const lock = sectionLockAt(sections, t)
    if (lock) locks.push(lock)
  }
  for (const event of next.events) if (!before.has(eventKey(event))) mark(event.t)
  for (const event of previous.events) if (!after.has(eventKey(event))) mark(event.t)
  return normalizeLocks(locks, next.durationMs)
}

/**
 * The locks after an edit: `base` plus the section of every event the edit
 * added, removed or retimed. A change outside every section, or a show with
 * no sections, locks the whole show.
 */
export function locksAfterEdit(
  previous: ShowFile,
  next: ShowFile,
  sections: readonly SongSection[],
  base: readonly ShowLock[],
): ShowLock[] {
  const before = new Set(previous.events.map(eventKey))
  const after = new Set(next.events.map(eventKey))
  const changed = [
    ...next.events.filter((event) => !before.has(eventKey(event))),
    ...previous.events.filter((event) => !after.has(eventKey(event))),
  ]
  if (changed.length === 0) return normalizeLocks(base, next.durationMs)
  const unmapped = changed.some((event) => !sectionLockAt(sections, event.t))
  if (sections.length === 0 || unmapped) return [{ startMs: 0, endMs: Math.max(next.durationMs, 1) }]
  return normalizeLocks([...base, ...locksForEventChanges(previous, next, sections)], next.durationMs)
}

export function formatLockSpan(lock: ShowLock): string {
  const fmt = (ms: number) => {
    const s = Math.max(0, Math.round(ms / 1000))
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
  }
  return `${fmt(lock.startMs)}–${fmt(lock.endMs)}`
}
