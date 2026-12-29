import { describe, expect, it } from 'vitest'
import { regenerateKeepingLocks } from '../showLocks'
import { showStateAt } from '../showPreview'
import { generateShow } from '../../../codegen/performanceGenerator'
import type { ShowFile, SongAnalysis } from '../../../types/showFile'

const D = 60000
const analysis = {
  title: 's', durationMs: D,
  beats: { bpm: 120, timestamps: Array.from({ length: 119 }, (_, i) => i * 500) },
  energy: Array.from({ length: 600 }, (_, i) => ({ t: i * 100, bass: 0.5, mids: 0.5, treble: 0.5, overall: 0.5 })),
  sections: [
    { startMs: 0, endMs: 20000, type: 'intro', energy: 0.3 },
    { startMs: 20000, endMs: 40000, type: 'buildup', energy: 0.5 },
    { startMs: 40000, endMs: D, type: 'drop', energy: 0.9 },
  ],
  mood: { energy: 0.5, valence: 0.5 },
  channelLevels: [], channelCount: 2,
  spectrum: { rateHz: 50, data: '' },
} as unknown as SongAnalysis

const levels = (show: ShowFile, times: number[]) => times
  .map((t) => showStateAt(show, t))
  .map((state) => [Math.round(state.brightness), Number(state.speed.toFixed(2))])

describe('regenerating around a locked section', () => {
  const show = generateShow(analysis, { minTime: 30 })

  it('keeps the opening fade-in of a locked intro', () => {
    const out = regenerateKeepingLocks(show, show, [{ startMs: 0, endMs: 20000 }])
    const times = [0, 2500, 5000, 10000, 19000]
    expect(levels(out, times)).toEqual(levels(show, times))
  })

  it('keeps the ramps of a buildup that starts where a lock ends', () => {
    const out = regenerateKeepingLocks(show, show, [{ startMs: 0, endMs: 20000 }])
    const times = [25000, 30000, 39000]
    expect(levels(out, times)).toEqual(levels(show, times))
  })

  // Short first and last sections, so both lock edges fall inside a boundary fade.
  const short = generateShow({
    ...analysis,
    sections: [
      { startMs: 0, endMs: 3000, type: 'intro', energy: 0.3 },
      { startMs: 3000, endMs: 40000, type: 'verse', energy: 0.5 },
      { startMs: 40000, endMs: 57000, type: 'drop', energy: 0.9 },
      { startMs: 57000, endMs: D, type: 'outro', energy: 0.3 },
    ],
  }, { minTime: 30 })
  const brightnessAt = (file: ShowFile, times: number[]) =>
    times.map((t) => Math.round(showStateAt(file, t).brightness))

  it.each([
    ['ends inside the opening fade', 0, 3000],
    ['starts inside the opening fade', 3000, 40000],
    ['ends inside the closing fade', 40000, 57000],
    ['starts inside the closing fade', 57000, D],
  ])('carries the fade across a lock that %s', (_name, startMs, endMs) => {
    const out = regenerateKeepingLocks(short, short, [{ startMs, endMs }])
    const times = [0, 2000, 3000, 4000, 5000, 20000, 56000, 57000, 58000, 59000, D]
    expect(brightnessAt(out, times)).toEqual(brightnessAt(short, times))
    expect(showStateAt(out, D).brightness).toBe(0)
  })

  it('starts each edge ramp from its own side, not from the other side of the lock', () => {
    const side = (early: number, late: number): ShowFile => ({
      version: 1, songTitle: 's', durationMs: D, bpm: 120,
      events: [
        { t: 0, cmd: 'SET_BRIGHTNESS', params: { value: early } },
        { t: 20000, cmd: 'SET_BRIGHTNESS', params: { value: 200, rampMs: 10000 } },
        { t: 30000, cmd: 'SET_BRIGHTNESS', params: { value: late } },
        { t: 40000, cmd: 'SET_BRIGHTNESS', params: { value: 100, rampMs: 10000 } },
      ],
    })
    const out = regenerateKeepingLocks(side(10, 20), side(60, 80), [{ startMs: 20000, endMs: 40000 }])
    // The locked ramp starts where the locked show left off, the fresh one
    // where the fresh show did.
    expect(showStateAt(out, 25000).brightness).toBe((10 + 200) / 2)
    expect(showStateAt(out, 45000).brightness).toBe((80 + 100) / 2)
  })
})
