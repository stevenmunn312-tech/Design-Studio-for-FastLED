import { describe, expect, it, vi } from 'vitest'
import { showStateAt } from '../../state/player/showPreview'
import {
  performanceOptionsFromProperties,
  sortShowEvents,
  generateShow,
  showFileToBinary,
  bakeEnvelope,
  ENVELOPE_RATE_HZ,
  SHOW_PATTERNS,
  SHOW_TRANSITIONS,
  PARTICLE_STYLES,
  showPatternNames,
  generatedShowPatternNames,
  generatedShowPaletteNames,
  performanceTransitionStyles,
  showPaletteNames,
  showTransitionStyles,
} from '../performanceGenerator'
import type { ShowEvent, ShowFile, SongAnalysis, EnergyPoint } from '../../types/showFile'
import { METER_TO_LOUDNESS, VU_RMS_REFERENCE } from '../../audio/stereoLevels'
import { encodeSpectrumBytes, spectrumBytes, SPECTRUM_TRACK_BINS } from '../../audio/spectrumTrack'

// A spectrum track of `frames` frames at `rateHz` where bin b of frame k is fill(k, b).
function spectrumTrack(rateHz: number, frames: number, fill: (k: number, b: number) => number = () => 0) {
  const bytes = new Uint8Array(frames * SPECTRUM_TRACK_BINS)
  for (let k = 0; k < frames; k++) for (let b = 0; b < SPECTRUM_TRACK_BINS; b++) bytes[k * SPECTRUM_TRACK_BINS + b] = fill(k, b)
  return { rateHz, data: encodeSpectrumBytes(bytes) }
}

// An analysis carrying a 0–2s energy track (bass ramps 0→1→0.5), for envelope tests.
const withEnergy: SongAnalysis = {
  title: 'E', durationMs: 2000,
  beats: { timestamps: [], bpm: 120, confidence: 0.9 },
  energy: [
    { t: 0,    bass: 0,   mids: 0.2, treble: 0.4, overall: 0.2 },
    { t: 1000, bass: 1,   mids: 0.6, treble: 0.8, overall: 0.8 },
    { t: 2000, bass: 0.5, mids: 0.5, treble: 0.5, overall: 0.5 },
  ],
  sections: [{ startMs: 0, endMs: 2000, type: 'drop', energy: 0.8 }],
  mood: { energy: 0.7, valence: 0.6, key: 'C major' },
  spectrum: spectrumTrack(50, 0),
  channelLevels: [],
  channelCount: 1,
}

const analysis: SongAnalysis = {
  title: 'Test Song',
  durationMs: 4000,
  beats: { timestamps: [500, 1000, 1500, 2000], bpm: 120, confidence: 0.9 },
  energy: [],
  sections: [
    { startMs: 0, endMs: 2000, type: 'verse', energy: 0.5 },
    { startMs: 2000, endMs: 4000, type: 'drop', energy: 0.9 },
  ],
  mood: { energy: 0.7, valence: 0.6, key: 'C major' },
  spectrum: spectrumTrack(50, 0),
  channelLevels: [],
  channelCount: 1,
}

describe('performanceOptionsFromProperties', () => {
  it('normalises node controls into safe generator options', () => {
    expect(performanceOptionsFromProperties({
      beatIntensity: 2,
      energySensitivity: -1,
      transitionSec: 9,
      paletteMode: 'fixed',
      fixedPalette: 'ice',
    })).toEqual({
      beatIntensity: 1,
      beatFlashes: 0.2,
      particleBursts: 0.7,
      energySensitivity: 0,
      transitionSec: 3,
      paletteMode: 'fixed',
      fixedPalette: 'ice',
      minTime: 10,
    })
  })

  it('falls back from invalid saved values', () => {
    expect(performanceOptionsFromProperties({
      beatIntensity: 'nope',
      energySensitivity: null,
      paletteMode: 'surprise',
      fixedPalette: 'not-a-palette',
    })).toMatchObject({ beatIntensity: 0.8, energySensitivity: 0.7, paletteMode: 'mood', fixedPalette: 'rainbow' })
  })
})

describe('sortShowEvents', () => {
  it('orders by time, then groups same-instant commands (pattern before flash)', () => {
    const events: ShowEvent[] = [
      { t: 1000, cmd: 'BEAT_FLASH', params: { intensity: 200, decay: 200 } },
      { t: 0, cmd: 'BEAT_FLASH', params: { intensity: 200, decay: 200 } },
      { t: 0, cmd: 'SET_PATTERN', params: { name: 'Fire' } },
      { t: 0, cmd: 'SET_PALETTE', params: { name: 'lava' } },
    ]
    const sorted = sortShowEvents(events)
    expect(sorted.map((e) => `${e.t}:${e.cmd}`)).toEqual([
      '0:SET_PATTERN',
      '0:SET_PALETTE',
      '0:BEAT_FLASH',
      '1000:BEAT_FLASH',
    ])
  })

  it('does not mutate the input array', () => {
    const events: ShowEvent[] = [
      { t: 100, cmd: 'SET_SPEED', params: { value: 1 } },
      { t: 0, cmd: 'SET_BRIGHTNESS', params: { value: 200 } },
    ]
    sortShowEvents(events)
    expect(events[0].t).toBe(100)
  })
})

describe('generateShow — collection vs enum patterns', () => {
  it('uses the built-in section→pattern names when no collection is wired', () => {
    const show = generateShow(analysis)
    expect(show.version).toBe(1)
    expect(show.patternSet).toBeUndefined()
    const setPattern = show.events.find((e) => e.cmd === 'SET_PATTERN')!
    expect(typeof setPattern.params.name).toBe('string')
    expect(setPattern.params.index).toBeUndefined()
  })

  it('emits a SET_ENERGY event per section carrying the 0–1 section energy', () => {
    const show = generateShow(analysis)
    const energyEvents = show.events.filter((e) => e.cmd === 'SET_ENERGY')
    expect(energyEvents).toHaveLength(analysis.sections.length)
    expect(energyEvents.map((e) => e.params.value)).toEqual(analysis.sections.map((s) => s.energy))
  })

  it('schedules by index into a wired collection (version 2 + patternSet)', () => {
    const ids = ['grp-a', 'grp-b', 'grp-c']
    const show = generateShow(analysis, {}, ids)
    expect(show.version).toBe(2)
    expect(show.patternSet).toEqual(ids)
    const setPatterns = show.events.filter((e) => e.cmd === 'SET_PATTERN')
    expect(setPatterns.length).toBeGreaterThan(0)
    for (const ev of setPatterns) {
      expect(ev.params.name).toBeUndefined()
      const idx = ev.params.index as number
      expect(Number.isInteger(idx)).toBe(true)
      expect(idx).toBeGreaterThanOrEqual(0)
      expect(idx).toBeLessThan(ids.length)
    }
  })

  // Section-aware selection (slice 3): the fixture has a verse section at t=0 and
  // a drop section at t=2000, so tagging makes the per-section pick deterministic.
  it('restricts a tagged collection pattern to its eligible sections', () => {
    const ids = ['g-verse', 'g-drop']
    const tags = [['verse'], ['drop']]   // aligned by index with ids
    const setPatterns = generateShow(analysis, {}, ids, tags).events.filter((e) => e.cmd === 'SET_PATTERN')
    expect(setPatterns).toHaveLength(2)
    expect(setPatterns.find((e) => e.t === 0)!.params.index).toBe(0)      // verse → pattern 0
    expect(setPatterns.find((e) => e.t === 2000)!.params.index).toBe(1)   // drop  → pattern 1
  })

  it('treats an untagged collection pattern as eligible in any section', () => {
    const ids = ['g-intro-only', 'g-any']
    const tags = [['intro'], []]   // pattern 0 never matches verse/drop; pattern 1 is "any"
    const setPatterns = generateShow(analysis, {}, ids, tags).events.filter((e) => e.cmd === 'SET_PATTERN')
    expect(setPatterns.every((e) => e.params.index === 1)).toBe(true)
  })

  it('falls back to the whole set when no pattern matches a section', () => {
    const ids = ['a', 'b']
    const tags = [['intro'], ['intro']]   // nothing is eligible in verse/drop
    const setPatterns = generateShow(analysis, {}, ids, tags).events.filter((e) => e.cmd === 'SET_PATTERN')
    expect(setPatterns.every((e) => [0, 1].includes(e.params.index as number))).toBe(true)
  })

  // A single long section so within-section cycling has room to switch.
  const longAnalysis: SongAnalysis = {
    ...analysis,
    durationMs: 30000,
    sections: [{ startMs: 0, endMs: 30000, type: 'drop', energy: 0.9 }],
  }
  const LONG_SWITCHES = [0, 8000, 16000, 24000]

  it('cycles through several patterns within a long section', () => {
    // 30s section, 5s min hold. Too few beats are tracked to trust, so the
    // grid is even at 120 BPM: a 5s hold rounds up to two 8-beat phrases (8s),
    // switching at 8s and 16s. A switch at 24s would be replaced 6s later by
    // the section's end, which is still a full hold, so it stays too.
    const ids = ['g0', 'g1', 'g2']
    const show = generateShow(longAnalysis, { minTime: 5 }, ids)
    const setPatterns = show.events.filter((e) => e.cmd === 'SET_PATTERN')
    expect(setPatterns.map((e) => e.t)).toEqual(LONG_SWITCHES)
    // No two consecutive slots repeat the same pattern.
    for (let i = 1; i < setPatterns.length; i++) {
      expect(setPatterns[i].params.index).not.toBe(setPatterns[i - 1].params.index)
    }
    // Each switch after the first is preceded by a transition.
    expect(show.events.filter((e) => e.cmd === 'TRANSITION')).toHaveLength(LONG_SWITCHES.length - 1)
  })

  it('cycles enum patterns too, avoiding immediate repeats', () => {
    const setPatterns = generateShow(longAnalysis, { minTime: 5 }).events.filter((e) => e.cmd === 'SET_PATTERN')
    expect(setPatterns.length).toBeGreaterThan(1)
    for (let i = 1; i < setPatterns.length; i++) {
      expect(setPatterns[i].params.name).not.toBe(setPatterns[i - 1].params.name)
    }
  })

  it('holds a single pattern when a section is too short to cycle', () => {
    // The fixture's sections are 2s each — far shorter than the 6s default hold.
    const perSection = generateShow(analysis, {}, ['a', 'b']).events.filter((e) => e.cmd === 'SET_PATTERN')
    expect(perSection).toHaveLength(analysis.sections.length)
  })

  // A transition into the pattern already playing renders that pattern twice a
  // frame, on both the preview and the device, so its state steps twice.
  it('never transitions a pattern into itself, across sections either', () => {
    const sections: SongAnalysis['sections'] = ['intro', 'verse', 'buildup', 'drop', 'chorus', 'bridge', 'outro']
      .map((type, i) => ({ startMs: i * 2000, endMs: (i + 1) * 2000, type: type as SongAnalysis['sections'][number]['type'], energy: 0.5 }))
    const song: SongAnalysis = { ...analysis, durationMs: 14000, sections }
    const transitionPairs = (events: ShowEvent[]) => {
      const key = (event: ShowEvent) => (event.params.index !== undefined ? `#${event.params.index}` : String(event.params.name))
      let playing: string | undefined
      const pairs: [string | undefined, string | undefined][] = []
      events.forEach((event, i) => {
        if (event.cmd === 'TRANSITION') {
          const incoming = events.slice(i + 1).find((next) => next.t === event.t && next.cmd === 'SET_PATTERN')
          pairs.push([playing, incoming && key(incoming)])
        }
        if (event.cmd === 'SET_PATTERN') playing = key(event)
      })
      return pairs
    }
    for (let run = 0; run < 40; run++) {
      for (const show of [generateShow(song), generateShow(song, {}, ['a', 'b']), generateShow(song, {}, ['a', 'b', 'c'])]) {
        const pairs = transitionPairs(show.events)
        expect(pairs.length).toBeGreaterThan(0)
        for (const [outgoing, incoming] of pairs) {
          expect(incoming).toBeDefined()
          expect(incoming).not.toBe(outgoing)
        }
      }
    }

    // Where every section's only eligible pattern is the one playing, it keeps
    // playing: no transition, and no second SET_PATTERN.
    const noIntro = { ...song, sections: sections.slice(1) }
    for (const show of [generateShow(song, {}, ['solo']), generateShow(noIntro, {}, ['any', 'intro-only'], [[], ['intro']])]) {
      expect(show.events.filter((e) => e.cmd === 'TRANSITION')).toHaveLength(0)
      expect(show.events.filter((e) => e.cmd === 'SET_PATTERN').map((e) => e.params.index)).toEqual([0])
    }
  })

  it('does not cycle when only one pattern is available for the section', () => {
    // One pattern in the collection → nothing to switch to, even in a long section.
    const setPatterns = generateShow(longAnalysis, { minTime: 5 }, ['solo']).events.filter((e) => e.cmd === 'SET_PATTERN')
    expect(setPatterns).toHaveLength(1)
    expect(setPatterns[0].params.index).toBe(0)
  })

  it('switches within a section on whole phrases of at least the minimum hold', () => {
    // Beats every 700ms: a 5s hold rounds up to two bars (8 beats, 5.6s), so
    // every switch falls on a beat a whole number of bars after the last.
    const beatsArr = Array.from({ length: 60 }, (_, i) => i * 700)
    const beatSong: SongAnalysis = {
      ...analysis,
      durationMs: 30000,
      beats: { timestamps: beatsArr, bpm: 120, confidence: 0.9 },
      sections: [{ startMs: 0, endMs: 30000, type: 'drop', energy: 0.9 }],
    }
    const setPatterns = generateShow(beatSong, { minTime: 5 }, ['x', 'y']).events.filter((e) => e.cmd === 'SET_PATTERN')
    expect(setPatterns[0].t).toBe(0)                      // first is a plain cut-in
    for (let i = 1; i < setPatterns.length; i++) {
      expect(beatsArr).toContain(setPatterns[i].t)        // lands on a beat
      expect(setPatterns[i].t - setPatterns[i - 1].t).toBeGreaterThanOrEqual(5000)  // held ≥ minimum
    }
    expect(setPatterns.map((e) => e.t)).toEqual([0, 5600, 11200, 16800, 22400])
  })

  it('never brings a pattern in within the minimum hold of the section end', () => {
    const beatsArr = Array.from({ length: 60 }, (_, i) => i * 500)
    const song: SongAnalysis = {
      ...analysis,
      durationMs: 30000,
      beats: { timestamps: beatsArr, bpm: 120, confidence: 0.9 },
      sections: [
        { startMs: 0, endMs: 21000, type: 'verse', energy: 0.5 },
        { startMs: 21000, endMs: 30000, type: 'drop', energy: 0.9 },
      ],
    }
    // 8s holds from 0: 8s, then 16s would be replaced 5s later at the drop.
    const times = generateShow(song, { minTime: 8 }, ['x', 'y', 'z']).events
      .filter((e) => e.cmd === 'SET_PATTERN').map((e) => e.t)
    expect(times).toEqual([0, 8000, 21000])
  })

  it('moves a section boundary onto the beat the music steps on', () => {
    // The section says 9s, as a smoothed detector does; the song steps at 10.5s.
    const energy: EnergyPoint[] = []
    for (let t = 0; t <= 30000; t += 100) {
      const level = t >= 10500 ? 0.9 : 0.2
      energy.push({ t, bass: level, mids: level, treble: level, overall: level })
    }
    const song: SongAnalysis = {
      ...analysis,
      durationMs: 30000,
      beats: { timestamps: Array.from({ length: 60 }, (_, i) => i * 500), bpm: 120, confidence: 0.9 },
      energy,
      sections: [
        { startMs: 0, endMs: 9000, type: 'verse', energy: 0.2 },
        { startMs: 9000, endMs: 30000, type: 'drop', energy: 0.9 },
      ],
    }
    const show = generateShow(song, { minTime: 30 }, ['x', 'y'])
    expect(show.events.filter((e) => e.cmd === 'SET_PATTERN').map((e) => e.t)).toEqual([0, 10500])
    expect(show.events.filter((e) => e.cmd === 'SET_ENERGY').map((e) => e.t)).toEqual([0, 10500])
  })

  it('switches on a change of character inside a section, not just before it', () => {
    // Energy is flat then jumps hard at 15s. Counting holds from the section
    // start alone would switch at 12s and 24s; the change takes the switch
    // instead, and nothing is brought in during the hold before it.
    const energy: EnergyPoint[] = []
    for (let t = 0; t <= 30000; t += 100) energy.push({ t, bass: 0, mids: 0, treble: 0, overall: t >= 15000 ? 0.9 : 0.1 })
    const beatsArr = Array.from({ length: 120 }, (_, i) => i * 250)
    const surgeSong: SongAnalysis = {
      ...analysis,
      durationMs: 30000,
      beats: { timestamps: beatsArr, bpm: 120, confidence: 0.9 },
      energy,
      sections: [{ startMs: 0, endMs: 30000, type: 'chorus', energy: 0.7 }],
    }
    const withSurge = generateShow(surgeSong, { minTime: 10 }, ['x', 'y', 'z']).events.filter((e) => e.cmd === 'SET_PATTERN')
    const noSurge = generateShow({ ...surgeSong, energy: [] }, { minTime: 10 }, ['x', 'y', 'z']).events.filter((e) => e.cmd === 'SET_PATTERN')
    expect(noSurge.map((e) => e.t)).toEqual([0, 12000])
    expect(withSurge.map((e) => e.t)).toEqual([0, 15000])
  })
})

describe('generateShow — beat accents (flash vs particles)', () => {
  it('mixes particle bursts into the beat accents', () => {
    const spy = vi.spyOn(Math, 'random').mockReturnValue(0)   // always roll into the particle branch
    try {
      const bursts = generateShow(analysis).events.filter((e) => e.cmd === 'PARTICLE_BURST')
      expect(bursts.length).toBeGreaterThan(0)
      for (const ev of bursts) {
        expect(Number(ev.params.intensity)).toBeGreaterThan(0)
        expect(ev.params.hue).toBeDefined()
      }
    } finally { spy.mockRestore() }
  })

  // Forty accent beats in a drop, and a roll that climbs evenly through 0..1,
  // so the share of beats each kind gets can be counted.
  const accentShares = (options: Parameters<typeof generateShow>[1]) => {
    const beats = Array.from({ length: 40 }, (_, i) => 2000 + i * 50)
    let n = 0
    const random = vi.spyOn(Math, 'random').mockImplementation(() => ((n++ % 40) + 0.5) / 40)
    try {
      const events = generateShow({ ...analysis, beats: { timestamps: beats, bpm: 120, confidence: 0.9 } }, options).events
      // Pattern and palette choices roll too, so count shares, not exact beats.
      const count = (cmd: string) => events.filter((e) => e.cmd === cmd).length
      return { flashes: count('BEAT_FLASH'), bursts: count('PARTICLE_BURST'), events }
    } finally { random.mockRestore() }
  }

  it('gives no accents with both shares at 0 and every beat one with a share at 1', () => {
    expect(accentShares({ beatFlashes: 0, particleBursts: 0 })).toMatchObject({ flashes: 0, bursts: 0 })
    expect(accentShares({ beatFlashes: 1, particleBursts: 0 })).toMatchObject({ flashes: 40, bursts: 0 })
    expect(accentShares({ beatFlashes: 0, particleBursts: 1 })).toMatchObject({ flashes: 0, bursts: 40 })
  })

  it('gives each kind about its share of the accent beats', () => {
    const half = accentShares({ beatFlashes: 0.25, particleBursts: 0.5 })
    // A burst rolls again for its hue and style, so the split is near the
    // shares, not exact.
    expect(half.bursts).toBeGreaterThan(8)
    expect(half.bursts).toBeLessThan(30)
    expect(half.flashes).toBeGreaterThan(2)
    expect(half.flashes).toBeLessThan(30)
    expect(half.flashes + half.bursts).toBeLessThan(40)
    const more = accentShares({ beatFlashes: 0.25, particleBursts: 0.75 })
    expect(more.bursts).toBeGreaterThan(half.bursts)
  })

  it('never puts a flash and a burst on one beat, and bursts win an over-full mix', () => {
    const full = accentShares({ beatFlashes: 1, particleBursts: 1 })
    expect(full).toMatchObject({ flashes: 0, bursts: 40 })
    const mixed = accentShares({ beatFlashes: 1, particleBursts: 0.5 })
    expect(mixed.flashes + mixed.bursts).toBe(40)
    const accents = mixed.events.filter((e) => e.cmd === 'BEAT_FLASH' || e.cmd === 'PARTICLE_BURST')
    expect(new Set(accents.map((e) => e.t)).size).toBe(accents.length)
  })

  it('reads the shares from node properties, and an old Beat Flash checkbox as a share', () => {
    expect(performanceOptionsFromProperties({})).toMatchObject({ beatFlashes: 0.2, particleBursts: 0.7 })
    expect(performanceOptionsFromProperties({ beatFlashes: 5, particleBursts: -1 })).toMatchObject({ beatFlashes: 1, particleBursts: 0 })
    expect(performanceOptionsFromProperties({ beatFlash: false }).beatFlashes).toBe(0)
    expect(performanceOptionsFromProperties({ beatFlash: true }).beatFlashes).toBe(0.2)
    expect(performanceOptionsFromProperties({ beatFlash: false, beatFlashes: 0.6 }).beatFlashes).toBe(0.6)
  })

  it('softens full-frame white flashes without reducing particle intensity', () => {
    const spy = vi.spyOn(Math, 'random')
    try {
      spy.mockReturnValue(0.8)   // past the burst share, inside the flash share
      const flashes = generateShow(analysis, { beatIntensity: 1 }).events
        .filter((e) => e.cmd === 'BEAT_FLASH')
      expect(Math.max(...flashes.map((e) => Number(e.params.intensity)))).toBe(140)

      spy.mockReturnValue(0)
      const bursts = generateShow(analysis, { beatIntensity: 1 }).events
        .filter((e) => e.cmd === 'PARTICLE_BURST')
      expect(Math.max(...bursts.map((e) => Number(e.params.intensity)))).toBe(255)
    } finally { spy.mockRestore() }
  })

  it('shares accents out the same way in a verse and a drop', () => {
    // The default mix is bursts up to 0.7, flashes from there to 0.9, then bare.
    const kinds = (roll: number) => {
      const spy = vi.spyOn(Math, 'random').mockReturnValue(roll)
      try {
        const accents = generateShow(analysis).events.filter((e) =>
          e.cmd === 'BEAT_FLASH' || e.cmd === 'PARTICLE_BURST')
        return {
          verse: [...new Set(accents.filter((e) => e.t < 2000).map((e) => e.cmd))],
          drop: [...new Set(accents.filter((e) => e.t >= 2000).map((e) => e.cmd))],
        }
      } finally { spy.mockRestore() }
    }
    expect(kinds(0.5)).toEqual({ verse: ['PARTICLE_BURST'], drop: ['PARTICLE_BURST'] })
    expect(kinds(0.8)).toEqual({ verse: ['BEAT_FLASH'], drop: ['BEAT_FLASH'] })
    expect(kinds(0.95)).toEqual({ verse: [], drop: [] })
  })

  it('round-trips a PARTICLE_BURST (cmd id 7, intensity+hue+style) through the binary', () => {
    const spy = vi.spyOn(Math, 'random').mockReturnValue(0)
    try {
      const view = new DataView(showFileToBinary(generateShow(analysis)))
      const count = view.getUint32(11, true)
      let off = 15, found = false
      for (let i = 0; i < count; i++) {
        const cmd = view.getUint8(off + 4), pc = view.getUint8(off + 5)
        if (cmd === 7) { expect(pc).toBe(3); found = true }   // PARTICLE_BURST: intensity, hue, style
        off += 4 + 1 + 1 + pc * 4
      }
      expect(found).toBe(true)
    } finally { spy.mockRestore() }
  })

  it('tags each particle burst with an in-range style id', () => {
    const spy = vi.spyOn(Math, 'random').mockReturnValue(0)   // force particle bursts
    try {
      const bursts = generateShow(analysis).events.filter((e) => e.cmd === 'PARTICLE_BURST')
      expect(bursts.length).toBeGreaterThan(0)
      for (const ev of bursts) {
        const s = Number(ev.params.style)
        expect(Number.isInteger(s)).toBe(true)
        expect(s).toBeGreaterThanOrEqual(0)
        expect(s).toBeLessThan(PARTICLE_STYLES.length)
      }
    } finally { spy.mockRestore() }
  })
})

describe('generateShow — fade to black on silence', () => {
  it('ramps brightness down to 0 during a silent gap and back up after', () => {
    const energy = []
    for (let t = 0; t <= 4000; t += 100) energy.push({ t, bass: 0, mids: 0, treble: 0, overall: (t >= 1500 && t < 2500) ? 0 : 0.5 })
    const silentGap: SongAnalysis = { ...analysis, energy }
    const br = generateShow(silentGap).events.filter((e) => e.cmd === 'SET_BRIGHTNESS')
    expect(br.some((e) => Number(e.params.value) === 0 && e.t >= 1500 && e.t <= 2500)).toBe(true)  // faded out
    expect(br.some((e) => Number(e.params.value) > 0 && e.t >= 2500)).toBe(true)                    // restored
  })

  it('stays dark when a section starts inside a silence that runs to the end', () => {
    const energy = []
    for (let t = 0; t <= 20000; t += 100) energy.push({ t, bass: 0, mids: 0, treble: 0, overall: t >= 8000 ? 0 : 0.5 })
    const quietEnd: SongAnalysis = {
      ...analysis,
      durationMs: 20000,
      beats: { ...analysis.beats, timestamps: [] },
      energy,
      sections: [
        { startMs: 0, endMs: 11000, type: 'verse', energy: 0.5 },
        { startMs: 11000, endMs: 20000, type: 'buildup', energy: 0.8 },
      ],
    }
    const show = generateShow(quietEnd)
    for (const t of [9000, 11000, 13000, 16000]) expect(showStateAt(show, t).brightness).toBe(0)
  })

  it('stays dark until the sound returns when a section starts inside a silence', () => {
    const energy = []
    for (let t = 0; t <= 20000; t += 100) energy.push({ t, bass: 0, mids: 0, treble: 0, overall: (t >= 6000 && t < 16000) ? 0 : 0.5 })
    const quietMiddle: SongAnalysis = {
      ...analysis,
      durationMs: 20000,
      beats: { ...analysis.beats, timestamps: [] },
      energy,
      sections: [
        { startMs: 0, endMs: 11000, type: 'verse', energy: 0.5 },
        { startMs: 11000, endMs: 20000, type: 'buildup', energy: 0.8 },
      ],
    }
    const show = generateShow(quietMiddle)
    for (const t of [9000, 11000, 13000, 15900]) expect(showStateAt(show, t).brightness).toBe(0)
    expect(showStateAt(show, 16500).brightness).toBeGreaterThan(0)
  })

  it('does not add an interior blackout when the song never goes silent', () => {
    const energy = []
    for (let t = 0; t <= 4000; t += 100) energy.push({ t, bass: 0.5, mids: 0.5, treble: 0.5, overall: 0.5 })
    const loud: SongAnalysis = { ...analysis, energy }
    const show = generateShow(loud)
    for (let t = 100; t < loud.durationMs; t += 100) expect(showStateAt(show, t).brightness).toBeGreaterThan(0)
  })
})

describe('generateShow — boundary fades', () => {
  const longShow: SongAnalysis = {
    ...analysis,
    durationMs: 20000,
    beats: { ...analysis.beats, timestamps: [] },
    sections: [{ startMs: 0, endMs: 20000, type: 'verse', energy: 0.5 }],
  }

  it('fades in from black for five seconds and out to black over the final five seconds', () => {
    const show = generateShow(longShow)
    const at = (t: number) => showStateAt(show, t).brightness

    expect(at(0)).toBe(0)
    expect(at(2500)).toBe(104)
    expect(at(5000)).toBe(208)
    expect(at(15000)).toBe(208)
    expect(at(17500)).toBe(104)
    expect(at(20000)).toBe(0)
  })
})

describe('generateShow — boundary fades around silence', () => {
  // A 20 s verse (steady brightness 208) that is silent over each [from, to) span.
  const withSilences = (...spans: [number, number][]): SongAnalysis => {
    const energy = []
    for (let t = 0; t <= 20000; t += 100) {
      const quiet = spans.some(([from, to]) => t >= from && t < to)
      energy.push({ t, bass: 0, mids: 0, treble: 0, overall: quiet ? 0 : 0.5 })
    }
    return {
      ...analysis,
      durationMs: 20000,
      beats: { ...analysis.beats, timestamps: [] },
      energy,
      sections: [{ startMs: 0, endMs: 20000, type: 'verse', energy: 0.5 }],
    }
  }
  const brightness = (song: SongAnalysis) => {
    const show = generateShow(song)
    return (t: number) => showStateAt(show, t).brightness
  }
  // The closing fade of a track with no silence.
  const closing = (t: number) => (208 * (20000 - t)) / 5000

  it('starts the opening fade when the sound does', () => {
    const at = brightness(withSilences([0, 3000]))
    for (const t of [0, 1000, 2500, 3000]) expect(at(t)).toBe(0)
    expect(at(5500)).toBe(104)
    expect(at(8000)).toBe(208)
    expect(at(17500)).toBe(104)
    expect(at(20000)).toBe(0)
  })

  it('still closes a track whose silent opening reaches into the last five seconds', () => {
    const at = brightness(withSilences([0, 17000]))
    for (const t of [0, 5000, 15000, 17000]) expect(at(t)).toBe(0)
    expect(at(17400)).toBeCloseTo(closing(17400), 0)
    expect(at(20000)).toBe(0)
  })

  it('stays on the closing fade after a silence inside the last five seconds', () => {
    const at = brightness(withSilences([16000, 17000]))
    for (const t of [16500, 17000]) expect(at(t)).toBe(0)
    expect(at(17200)).toBeGreaterThan(0)
    for (let t = 17000; t <= 20000; t += 50) expect(at(t)).toBeLessThanOrEqual(closing(t) + 0.5)
    expect(at(17400)).toBeCloseTo(closing(17400), 0)
    expect(at(18700)).toBeCloseTo(closing(18700), 0)
    expect(at(20000)).toBe(0)
  })

  it('stays dark in a silence that runs across the start of the closing fade', () => {
    const at = brightness(withSilences([14900, 17000]))
    for (const t of [15300, 16000, 17000]) expect(at(t)).toBe(0)
    expect(at(17400)).toBeCloseTo(closing(17400), 0)
    expect(at(20000)).toBe(0)
  })

  it('goes dark at once for a silence that starts just before the closing fade and runs to the end', () => {
    const at = brightness(withSilences([14900, 20100]))
    for (const t of [15300, 16000, 18000, 20000]) expect(at(t)).toBe(0)
  })

  it('handles two silences inside the last five seconds', () => {
    const at = brightness(withSilences([15500, 16000], [17000, 18000]))
    for (const t of [16000, 17500, 18000]) expect(at(t)).toBe(0)
    for (let t = 16000; t <= 20000; t += 50) expect(at(t)).toBeLessThanOrEqual(closing(t) + 0.5)
    expect(at(18400)).toBeCloseTo(closing(18400), 0)
    expect(at(20000)).toBe(0)
  })

  it('does not open toward black when a silence covers the end of the opening fade', () => {
    const at = brightness(withSilences([4800, 6000]))
    expect(at(2500)).toBe(104)
  })

  // The same 20 s track with no silence, in sections that change at each cut.
  const cutAt = (...cuts: [number, 'drop' | 'buildup'][]): SongAnalysis => ({
    ...withSilences(),
    sections: [[0, 'verse'] as const, ...cuts].map(([startMs, type], i) => ({
      startMs, endMs: cuts[i]?.[0] ?? 20000, type, energy: i === 0 ? 0.5 : 0.8,
    })),
  })

  it.each(['drop', 'buildup'] as const)('still ends dark when a %s starts inside the last five seconds', (type) => {
    const at = brightness(cutAt([17000, type]))
    for (let t = 15000; t <= 20000; t += 50) expect(at(t)).toBeCloseTo(closing(t), 0)
  })

  it.each(['drop', 'buildup'] as const)('keeps fading up when a %s starts inside the first five seconds', (type) => {
    const at = brightness(cutAt([2000, type]))
    const full = at(5000)
    for (let t = 0; t <= 5000; t += 50) expect(at(t)).toBeCloseTo((full * t) / 5000, 0)
  })

  it('carries a buildup on after the opening fade', () => {
    const at = brightness(cutAt([2000, 'buildup']))
    expect(at(5000)).toBeLessThan(255)
    expect(at(10000)).toBeGreaterThan(at(5000))
    expect(at(14900)).toBeGreaterThan(at(10000))
  })

  it('comes back from an early silence where the opening fade has got to', () => {
    const at = brightness(withSilences([1000, 2000]))
    for (const t of [1500, 2000]) expect(at(t)).toBe(0)
    for (let t = 0; t <= 5000; t += 50) expect(at(t)).toBeLessThanOrEqual((208 * t) / 5000 + 0.5)
    for (const t of [2400, 3000, 4000]) expect(at(t)).toBeCloseTo((208 * t) / 5000, 0)
    expect(at(5000)).toBe(208)
  })

  it('shares the sound that is left between the two fades', () => {
    const at = brightness(withSilences([0, 14900]))
    for (const t of [0, 10000, 14900]) expect(at(t)).toBe(0)
    expect(at(16175)).toBeCloseTo(104, 0)
    expect(at(17450)).toBeCloseTo(208, 0)
    expect(at(18725)).toBeCloseTo(104, 0)
    expect(at(20000)).toBe(0)
  })

  it('fades a short sound up and back down before a silence that lasts to the end', () => {
    const at = brightness(withSilences([3000, 20100]))
    expect(at(0)).toBe(0)
    expect(at(750)).toBeCloseTo(104, 0)
    expect(at(1500)).toBe(208)
    expect(at(2250)).toBeCloseTo(104, 0)
    for (const t of [3000, 5000, 15000, 20000]) expect(at(t)).toBe(0)
  })

  it('shares a short sound between two silences, one of them to the end', () => {
    const at = brightness(withSilences([0, 16000], [18000, 20100]))
    for (const t of [0, 15000, 16000]) expect(at(t)).toBe(0)
    expect(at(16500)).toBeCloseTo(104, 0)
    expect(at(17000)).toBeCloseTo(208, 0)
    expect(at(17500)).toBeCloseTo(104, 0)
    for (const t of [18000, 19000, 20000]) expect(at(t)).toBe(0)
  })

  it('keeps the full fade and the cut when ten seconds of sound come before the closing silence', () => {
    const at = brightness(withSilences([12000, 20100]))
    expect(at(2500)).toBe(104)
    expect(at(11900)).toBe(208)
    expect(at(12400)).toBe(0)
  })

  it('fades a very short track up and back down', () => {
    const at = brightness({ ...withSilences(), durationMs: 4000, energy: [], sections: [{ startMs: 0, endMs: 4000, type: 'verse', energy: 0.5 }] })
    expect(at(0)).toBe(0)
    expect(at(1000)).toBeCloseTo(104, 0)
    expect(at(2000)).toBe(208)
    expect(at(3000)).toBeCloseTo(104, 0)
    expect(at(4000)).toBe(0)
  })
})

describe('generateShow — extra transitions from a wired TransitionPool', () => {
  it('only ever uses the rule-based crossfade/wipe/dissolve pool when no extras are given', () => {
    const show = generateShow(analysis)
    const types = show.events.filter((e) => e.cmd === 'TRANSITION').map((e) => e.params.type)
    expect(types.length).toBeGreaterThan(0)
    expect(types.every((t) => ['crossfade', 'wipe', 'dissolve'].includes(t as string))).toBe(true)
  })

  it('mixes in the extra pool when a TransitionPool is wired', () => {
    // Force the 50/50 gate to always take the extra branch, and its index pick
    // to always land on the first entry, so the result is deterministic.
    const spy = vi.spyOn(Math, 'random').mockReturnValue(0)
    try {
      const show = generateShow(analysis, {}, [], [], ['iris', 'zoom'])
      const types = show.events.filter((e) => e.cmd === 'TRANSITION').map((e) => e.params.type)
      expect(types.length).toBeGreaterThan(0)
      expect(types.every((t) => t === 'iris')).toBe(true)
    } finally {
      spy.mockRestore()
    }
  })

  it('numbers built-in patterns by the slots the player compiled', () => {
    const show = {
      ...generateShow(analysis),
      events: [
        { t: 0, cmd: 'SET_PATTERN' as const, params: { name: 'Spiral' } },
        { t: 10, cmd: 'SET_PATTERN' as const, params: { name: 'Plasma' } },
      ],
    }
    // Editor order, whatever order the show names them in.
    expect(showPatternNames([show])).toEqual(['Plasma', 'Spiral'])
    const view = new DataView(showFileToBinary(show, showPatternNames([show])))
    let off = 15
    const ids: number[] = []
    for (let i = 0; i < 2; i++) {
      ids.push(view.getFloat32(off + 6, true))
      off += 4 + 1 + 1 + view.getUint8(off + 5) * 4
    }
    expect(ids).toEqual([1, 0])
  })

  describe('palette modes', () => {
    // Calm and energetic sections alternate in a bright song.
    const moods: SongAnalysis = {
      ...analysis,
      durationMs: 8000,
      sections: [
        { startMs: 0, endMs: 2000, type: 'verse', energy: 0.3 },
        { startMs: 2000, endMs: 4000, type: 'chorus', energy: 0.9 },
        { startMs: 4000, endMs: 6000, type: 'verse', energy: 0.3 },
        { startMs: 6000, endMs: 8000, type: 'chorus', energy: 0.9 },
      ],
    }
    const palettes = (mode: 'mood' | 'cycle' | 'fixed', fixedPalette = '') => generateShow(moods, { paletteMode: mode, fixedPalette })
      .events.filter((event) => event.cmd === 'SET_PALETTE').map((event) => String(event.params.name))

    it('Mood follows each section mood and keeps one palette per mood', () => {
      for (let run = 0; run < 10; run++) {
        const [calm, lively, calmAgain, livelyAgain] = palettes('mood')
        expect(['ocean', 'forest', 'laguna', 'opal']).toContain(calm)
        expect(['rainbow', 'party', 'citrus', 'synthwave']).toContain(lively)
        expect(calmAgain).toBe(calm)
        expect(livelyAgain).toBe(lively)
      }
    })

    it('Cycle steps through the palettes in order, one per section', () => {
      const spy = vi.spyOn(Math, 'random').mockReturnValue(0)
      try {
        expect(palettes('cycle')).toEqual(['rainbow', 'party', 'citrus', 'synthwave'])
      } finally {
        spy.mockRestore()
      }
    })

    it('Fixed keeps its palette for every section', () => {
      expect(palettes('fixed', 'lava')).toEqual(['lava', 'lava', 'lava', 'lava'])
    })

    const banked = (mode: 'mood' | 'cycle' | 'fixed', bank: string[]) => generateShow(moods, { paletteMode: mode, fixedPalette: 'ice', palettes: bank })
      .events.filter((event) => event.cmd === 'SET_PALETTE').map((event) => String(event.params.name))

    it('Cycle steps through a wired bank in its own order, from its first', () => {
      expect(banked('cycle', ['lava', 'opal', 'party'])).toEqual(['lava', 'opal', 'party', 'lava'])
    })

    it('Mood gives calm sections the bank’s quieter half and lively ones its vivid half', () => {
      for (let run = 0; run < 10; run++) {
        const [calm, lively, calmAgain, livelyAgain] = banked('mood', ['party', 'ocean', 'lava', 'forest'])
        expect(['forest', 'ocean']).toContain(calm)
        expect(['lava', 'party']).toContain(lively)
        expect(calmAgain).toBe(calm)
        expect(livelyAgain).toBe(lively)
      }
      expect(banked('mood', ['noir'])).toEqual(['noir', 'noir', 'noir', 'noir'])
    })

    it('Fixed ignores the bank, and an empty or unknown bank uses the built-ins', () => {
      expect(banked('fixed', ['party'])).toEqual(['ice', 'ice', 'ice', 'ice'])
      expect(generatedShowPaletteNames({ paletteMode: 'cycle', palettes: ['lava', 'nope', 'lava'] })).toEqual(['lava'])
      expect(generatedShowPaletteNames({ paletteMode: 'mood', palettes: [] })).toContain('rainbow')
      expect(banked('cycle', ['nope'])).toHaveLength(4)
    })
  })

  it('names the patterns, palettes and transitions a show can reach', () => {
    expect(generatedShowPatternNames()).not.toContain('SolidColor')
    expect(generatedShowPatternNames()).toContain('Kaleidoscope')
    expect(generatedShowPaletteNames({ paletteMode: 'fixed', fixedPalette: 'ocean' })).toEqual(['ocean'])
    expect(performanceTransitionStyles(['iris', 'wipe'])).toEqual(['crossfade', 'wipe', 'dissolve', 'iris'])
    const events: ShowEvent[] = [
      { t: 0, cmd: 'SET_PATTERN', params: { name: 'Plasma' } },
      { t: 0, cmd: 'SET_PALETTE', params: { name: 'lava' } },
      { t: 5, cmd: 'TRANSITION', params: { type: 'cube', duration: 1 } },
      { t: 5, cmd: 'SET_PATTERN', params: { name: 'Spiral' } },
    ]
    const show = { ...generateShow(analysis), events }
    expect(showPaletteNames([show])).toEqual(['lava'])
    expect(showTransitionStyles([show])).toEqual(['cube'])
  })

  // A transition blends the pattern before it into whichever plays during it,
  // so one that never changes pattern composites nothing and compiles nothing.
  it('reaches only the transitions that change pattern', () => {
    const events: ShowEvent[] = [
      { t: 0, cmd: 'SET_PATTERN', params: { name: 'Plasma' } },
      // Into the pattern already playing.
      { t: 5000, cmd: 'TRANSITION', params: { type: 'cube', duration: 1 } },
      { t: 5000, cmd: 'SET_PATTERN', params: { name: 'Plasma' } },
      // A change that lands inside the transition's second still blends.
      { t: 10000, cmd: 'TRANSITION', params: { type: 'iris', duration: 1 } },
      { t: 10500, cmd: 'SET_PATTERN', params: { name: 'Spiral' } },
      // No length, or a change after it ends, is a cut.
      { t: 20000, cmd: 'TRANSITION', params: { type: 'door', duration: 0 } },
      { t: 20000, cmd: 'SET_PATTERN', params: { name: 'Plasma' } },
      { t: 30000, cmd: 'TRANSITION', params: { type: 'zoom', duration: 1 } },
      { t: 31500, cmd: 'SET_PATTERN', params: { name: 'Fire' } },
      // A later transition takes over before this one sees a change.
      { t: 40000, cmd: 'TRANSITION', params: { type: 'blinds', duration: 2 } },
      { t: 40500, cmd: 'TRANSITION', params: { type: 'flip', duration: 1 } },
      { t: 41000, cmd: 'SET_PATTERN', params: { name: 'Plasma' } },
    ]
    expect(showTransitionStyles([{ ...generateShow(analysis), events }])).toEqual(['iris', 'flip'])

    // A collection show compares positions.
    const collection: ShowEvent[] = [
      { t: 0, cmd: 'SET_PATTERN', params: { index: 1 } },
      { t: 5000, cmd: 'TRANSITION', params: { type: 'cube', duration: 1 } },
      { t: 5000, cmd: 'SET_PATTERN', params: { index: 1 } },
      { t: 9000, cmd: 'TRANSITION', params: { type: 'wipe', duration: 1 } },
      { t: 9000, cmd: 'SET_PATTERN', params: { index: 0 } },
    ]
    expect(showTransitionStyles([{ ...generateShow(analysis, {}, ['a', 'b']), events: collection }])).toEqual(['wipe'])
  })

  it('round-trips an extra transition style through the binary export', () => {
    const spy = vi.spyOn(Math, 'random').mockReturnValue(0)
    try {
      const show = generateShow(analysis, {}, [], [], ['iris'])
      const view = new DataView(showFileToBinary(show))
      const count = view.getUint32(11, true)
      let off = 15
      let foundIrisId = -1
      for (let i = 0; i < count; i++) {
        const cmd = view.getUint8(off + 4)          // t_ms(4) then cmd(1)
        const pc = view.getUint8(off + 5)           // param count byte
        if (cmd === 5) foundIrisId = view.getFloat32(off + 6, true)   // 5 = TRANSITION, first param = type id
        off += 4 + 1 + 1 + pc * 4
      }
      expect(foundIrisId).toBe(3)   // iris's stable id in TRANSITION_IDS
    } finally {
      spy.mockRestore()
    }
  })
})

describe('bakeEnvelope + baked audio', () => {
  it('resamples the energy track to the fixed frame rate with interpolation, then AGC-rescales it', () => {
    const env = bakeEnvelope(withEnergy)
    expect(env.rateHz).toBe(ENVELOPE_RATE_HZ)
    expect(env.bass).toHaveLength(100)          // 2000ms × 50/1000
    expect(env.bass[0]).toBeCloseTo(0)          // first point — no signal yet to normalise against
    // 500ms: the rolling peak (shared across bands, tracking whatever's
    // loudest so far — treble at 0.6 here) has been chasing the rising
    // envelope, so bass reads well above its raw linear-interpolated 0.5.
    expect(env.bass[25]).toBeCloseTo(0.833, 2)
    expect(env.bass[50]).toBeCloseTo(1, 1)      // 1000ms → the peak point
  })

  it('AGC-rescales a quiet section after a loud peak so it still reacts, unlike whole-song normalisation', () => {
    // A loud spike at 1s, then a much quieter but non-trivial tail running out
    // to 25s. Whole-song normalisation (the old behaviour) would divide the
    // quiet tail by the spike's peak, permanently crushing it to a flat 0.2.
    // The rolling peak decays with an ~11.5s half-life, so by 24s out it's
    // decayed enough to let the tail read well above its raw 0.2.
    const quietTail: SongAnalysis = {
      title: 'Q', durationMs: 25000,
      beats: { timestamps: [], bpm: 120, confidence: 0.9 },
      energy: [
        { t: 0,     bass: 0,   mids: 0,   treble: 0,   overall: 0 },
        { t: 1000,  bass: 1,   mids: 1,   treble: 1,   overall: 1 },
        { t: 1200,  bass: 0,   mids: 0,   treble: 0,   overall: 0 },
        { t: 3000,  bass: 0.2, mids: 0.2, treble: 0.2, overall: 0.2 },
        { t: 25000, bass: 0.2, mids: 0.2, treble: 0.2, overall: 0.2 },
      ],
      sections: [{ startMs: 0, endMs: 25000, type: 'verse', energy: 0.3 }],
      mood: { energy: 0.3, valence: 0.5, key: 'C major' },
      spectrum: spectrumTrack(50, 0),
      channelLevels: [],
      channelCount: 1,
    }
    const env = bakeEnvelope(quietTail)
    const tailIdx = Math.round(24 * ENVELOPE_RATE_HZ)   // 24s — well after the spike's decay
    expect(env.bass[tailIdx]).toBeGreaterThan(0.5)
    expect(env.bass[tailIdx]).toBeGreaterThan(0.2)   // strictly better than the old flat whole-song-normalised reading
  })

  it('generateShow attaches the envelope only when the analysis has energy', () => {
    expect(generateShow(withEnergy).audio).toBeDefined()
    expect(generateShow(withEnergy).audio!.rateHz).toBe(50)
    expect(generateShow(analysis).audio).toBeUndefined()   // fixture has energy: []
  })

  it('writes the tagged trailer with silent levels when the analysis has none', () => {
    const show = generateShow(withEnergy)
    expect(show.audio).toMatchObject({ version: 4, channelCount: 1 })
    const view = new DataView(showFileToBinary(show))
    // Walk the header + events to reach the trailing envelope block.
    let off = 15
    const count = view.getUint32(11, true)
    for (let i = 0; i < count; i++) { off += 4 + 1; const pc = view.getUint8(off); off += 1 + pc * 4 }
    expect(String.fromCharCode(...new Uint8Array(view.buffer, off, 4))).toBe('AENV')
    off += 4
    expect(view.getUint8(off++)).toBe(4)                // envelope version
    expect(view.getUint8(off++)).toBe(50)               // rate
    expect(view.getUint8(off++)).toBe(1)                // channels
    const frames = view.getUint32(off, true); off += 4
    expect(view.getUint8(off++)).toBe(SPECTRUM_TRACK_BINS)
    expect(frames).toBe(show.audio!.bass.length)
    // 5 band/level bytes per frame, then the spectrum block, nothing trailing.
    expect(view.byteLength).toBe(off + frames * (5 + SPECTRUM_TRACK_BINS))
    expect(view.getUint8(off + 50 * 5)).toBe(255)       // frame 50 bass (1.0) → 255
    expect(view.getUint8(off + 50 * 5 + 3)).toBe(0)     // no levels → silent rails
  })

  it('writes a tagged version-4 trailer with independent stereo levels', () => {
    const stereoAnalysis: SongAnalysis = {
      ...withEnergy,
      channelCount: 2,
      channelLevels: [
        { t: 0, left: 0.8, right: 0.2 },
        { t: 2000, left: 0.4, right: 0.6 },
      ],
      channelLevelReference: VU_RMS_REFERENCE,
    }
    const show = generateShow(stereoAnalysis)
    expect(show.audio).toMatchObject({ version: 4, channelCount: 2 })
    expect(show.audio!.leftLevel[0]).toBeCloseTo(0.8)
    expect(show.audio!.rightLevel[0]).toBeCloseTo(0.2)

    const view = new DataView(showFileToBinary(show))
    let off = 15
    const count = view.getUint32(11, true)
    for (let i = 0; i < count; i++) { off += 5; const pc = view.getUint8(off); off += 1 + pc * 4 }
    expect(String.fromCharCode(...new Uint8Array(view.buffer, off, 4))).toBe('AENV')
    off += 4
    expect(view.getUint8(off++)).toBe(4)
    expect(view.getUint8(off++)).toBe(50)
    expect(view.getUint8(off++)).toBe(2)
    const frames = view.getUint32(off, true); off += 4
    off += 1                                            // bins
    expect(view.byteLength).toBe(off + frames * (5 + SPECTRUM_TRACK_BINS))
    expect(view.getUint8(off + 3)).toBeCloseTo(Math.round(0.8 * 255), 0)
    expect(view.getUint8(off + 4)).toBeCloseTo(Math.round(0.2 * 255), 0)
  })

  it('restates levels stored on the old scale, from an analysis or a version 3 show', () => {
    const legacyAnalysis: SongAnalysis = {
      ...withEnergy,
      channelCount: 2,
      channelLevels: [{ t: 0, left: 1, right: 0.5 }, { t: 2000, left: 1, right: 0.5 }],
    }
    const show = generateShow(legacyAnalysis)
    expect(show.audio!.version).toBe(4)
    expect(show.audio!.leftLevel[0]).toBeCloseTo(1 / METER_TO_LOUDNESS, 9)
    expect(show.audio!.rightLevel[0]).toBeCloseTo(0.5 / METER_TO_LOUDNESS, 9)

    // A saved version 3 show (timeline edits kept) is written as version 4.
    const saved: ShowFile = { ...show, audio: { ...show.audio!, version: 3, leftLevel: show.audio!.leftLevel.map(() => 1) } }
    const view = new DataView(showFileToBinary(saved))
    let off = 15
    const count = view.getUint32(11, true)
    for (let i = 0; i < count; i++) { off += 5; const pc = view.getUint8(off); off += 1 + pc * 4 }
    off += 4
    expect(view.getUint8(off)).toBe(4)
    off += 8
    expect(view.getUint8(off + 3)).toBe(Math.round(255 / METER_TO_LOUDNESS))
  })

  it('bakes the analysis spectrum at the envelope rate and writes it after the levels', () => {
    // 25 Hz source: bin b of frame k reads 10k + b, so a 50 Hz bake lands
    // halfway between source frames on odd envelope frames.
    const show = generateShow({ ...withEnergy, spectrum: spectrumTrack(25, 50, (k, b) => 10 * k + b) })
    const env = show.audio!
    const baked = spectrumBytes(env, env.spectrum)
    expect(baked.length).toBe(env.bass.length * SPECTRUM_TRACK_BINS)
    expect(baked[2 * SPECTRUM_TRACK_BINS + 3]).toBe(13)   // frame 2 = source frame 1
    expect(baked[3 * SPECTRUM_TRACK_BINS + 3]).toBe(18)   // frame 3 = halfway to source frame 2

    const bytes = new Uint8Array(showFileToBinary(show))
    const tail = bytes.subarray(bytes.length - baked.length)
    expect([...tail]).toEqual([...baked])
  })
})

describe('showFileToBinary — version 2 collection shows', () => {
  it('stamps version 2 and encodes the pattern index directly', () => {
    const show = generateShow(analysis, {}, ['a', 'b'])
    const view = new DataView(showFileToBinary(show))
    expect(view.getUint8(4)).toBe(2)   // version byte (after the 4-byte magic)

    // Walk to the first SET_PATTERN event and read its index param.
    let off = 4 + 1 + 2 + 4 + 4   // version + bpm + duration + count
    const count = view.getUint32(11, true)
    let found = -1
    for (let i = 0; i < count; i++) {
      off += 4                       // t
      const cmd = view.getUint8(off++)
      const nParams = view.getUint8(off++)
      if (cmd === 0) { found = view.getFloat32(off, true); break }
      off += nParams * 4
    }
    expect(found).toBeGreaterThanOrEqual(0)
    expect(found).toBeLessThan(2)
  })

  it('keeps version 1 for enum shows', () => {
    const view = new DataView(showFileToBinary(generateShow(analysis)))
    expect(view.getUint8(4)).toBe(1)
  })
})

describe('editor option lists', () => {
  it('exposes round-trippable patterns and transitions for the editor dropdowns', () => {
    expect(SHOW_PATTERNS).toContain('Plasma')
    expect(SHOW_PATTERNS).toContain('Fire2012')
    expect(SHOW_TRANSITIONS).toEqual([
      'crossfade', 'wipe', 'dissolve', 'iris', 'clockwipe', 'push', 'checkerboard',
      'diagonal', 'fadeblack', 'fadewhite', 'blinds', 'ripple', 'spiral', 'curtain',
      'scanlines', 'zoom', 'dolly', 'flip', 'cube', 'door', 'tilt',
      'cuberoll', 'splitflap', 'pageturn', 'tileflip', 'spinaway',
    ])
  })
})
