// How much a loud passage moves a bundled audio pattern, heard through the real
// microphone analyser at room level. The pattern library review held flicker
// down and nothing held movement up, so several patterns came out too calm:
// their speed was mapped over a loudness that music in a room never reaches.
import { describe, expect, it } from 'vitest'
import { FastLedAudioAnalyzer } from '../../../audio/fastledReactive'
import { levelsFromSampleChannels } from '../../../audio/stereoLevels'
import { MIC_FFT_SIZE, MIC_SAMPLE_RATE, MIC_SPECTRUM_BARS } from '../../../audio/micAnalysis'
import { evaluateGraph, type AudioOverride, type PortValue } from '../../graphEvaluator'
import { withRandomSource } from '../../evaluator/random'
import { groupInputIsAudioTyped, groupInputRole } from '../audioReactiveSubgraph'
import { AUDIO_BUNDLED_PATTERNS } from '../bundledPatterns'

const FPS = 30
const SECONDS = 6
/** Movement is judged once the slow loudness followers have settled. */
const SETTLED = 3 * FPS
/** Loud music in a room: about 0.22 on the Loudness scale, which peaks near 0.34. */
const ROOM_RMS = 0.06
/** A frame whose mean channel change is above this reads as a flash. */
const FLASH = 0.06
/** Two frames of the fifteen in a beat may flash; a third is a strobe. */
const MOST_FLASHES = 0.19

/** Kick, hat and pad at 120 BPM, as the microphone analyser reports them per preview frame. */
function loudRoom(): AudioOverride[] {
  const pcm = new Float32Array(SECONDS * MIC_SAMPLE_RATE)
  let seed = 1
  let power = 0
  for (let i = 0; i < pcm.length; i++) {
    const t = i / MIC_SAMPLE_RATE
    const beat = t % 0.5
    seed = (seed * 1103515245 + 12345) & 0x7fffffff
    pcm[i] = Math.sin(2 * Math.PI * (50 + 40 * Math.exp(-beat / 0.03)) * beat) * Math.exp(-beat / 0.12) * 0.8
      + (seed / 0x7fffffff - 0.5) * Math.exp(-beat / 0.03) * 0.5
      + (Math.sin(2 * Math.PI * 110 * t) + Math.sin(2 * Math.PI * 440 * t) * 0.6) * 0.12
    power += pcm[i] ** 2
  }
  const scale = ROOM_RMS / Math.sqrt(power / pcm.length)
  for (let i = 0; i < pcm.length; i++) pcm[i] *= scale

  const analyzer = new FastLedAudioAnalyzer(MIC_FFT_SIZE)
  const frames: AudioOverride[] = []
  let hop = 0
  for (let k = 1; k <= SECONDS * FPS; k++) {
    let beat = false
    let frame: AudioOverride | null = null
    for (; (hop + 1) * MIC_FFT_SIZE <= (k * MIC_SAMPLE_RATE) / FPS; hop++) {
      const block = pcm.slice(hop * MIC_FFT_SIZE, (hop + 1) * MIC_FFT_SIZE)
      const spectrum: number[] = new Array(MIC_SPECTRUM_BARS).fill(0)
      const r = analyzer.process(block, MIC_SAMPLE_RATE, ((hop + 1) * MIC_FFT_SIZE * 1000) / MIC_SAMPLE_RATE, 1, spectrum, 450)
      const levels = levelsFromSampleChannels(block, block, 1, 1)
      beat ||= r.beat
      frame = {
        active: true, micActive: true, nativeFastLed: true, beat, beatConfidence: r.beatConfidence, bpm: r.bpm,
        bass: r.bass, mids: r.mids, treble: r.treble, micBass: r.bass, micMids: r.mids, micTreble: r.treble,
        spectrum, detectorSpectrum: spectrum, previewSpectrum: spectrum,
        leftLevel: levels.left, rightLevel: levels.right, channelCount: 1,
        vibe: { ...r.vibe }, structure: { ...r.structure }, pitch: r.pitch, samples: [...(r.samples ?? [])],
      }
    }
    if (frame) frames.push(frame)
  }
  return frames
}

const audio = loudRoom()

/** Mean channel change per frame (0 to 1), and the share of frames that flash. */
function movement(name: string): { mean: number; flashes: number } {
  const pattern = AUDIO_BUNDLED_PATTERNS.find((entry) => entry.name === name)
  if (!pattern) throw new Error(`No bundled audio pattern named ${name}`)
  const [width, height] = pattern.bestOn?.[0] === 'string' ? [60, 1] : [16, 16]
  const group = `__movement_${pattern.id}`
  let seed = 1
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 4294967296
  }
  const changes: number[] = []
  let previous: number[] | null = null
  audio.forEach((heard, k) => {
    const bound: Record<string, PortValue> = {}
    for (const node of pattern.subgraph.nodes) {
      if (node.data.nodeType !== 'GroupInput' || !groupInputIsAudioTyped(node)) continue
      const role = groupInputRole(node)
      if (role) bound[role] = heard
    }
    const frame = withRandomSource(random, () => evaluateGraph(pattern.subgraph.nodes, pattern.subgraph.edges,
      (k * 60) / FPS, width, height, { [group]: pattern.subgraph }, `${group}/`, new Set([group]), bound, heard, true))
    const flat = (frame ?? []).flatMap((row) => row.flatMap((c) => [c.r / 255, c.g / 255, c.b / 255]))
    const last = previous
    if (last && k >= SETTLED) changes.push(flat.reduce((sum, v, i) => sum + Math.abs(v - last[i]), 0) / flat.length)
    previous = flat
  })
  return {
    mean: changes.reduce((sum, v) => sum + v, 0) / changes.length,
    flashes: changes.filter((v) => v > FLASH).length / changes.length,
  }
}

/** The least a loud room may move each pattern whose movement was retuned or
 *  checked after the library review. Mean channel change per frame, 0 to 1. */
const LEAST: Readonly<Record<string, number>> = {
  'Aurora Echo Choir': 0.026,
  'Morphing Neon River': 0.038,
  'Tidal Glass Meditation': 0.026,
  'Bass Furnace': 0.0225,
  'Fibonacci Spiral Drive': 0.021,
  'Opal Resonance Basin': 0.03,
  'Resonant Velvet': 0.0138,
  'String Singing Candles': 0.0232,
  'String Midrange Marble': 0.0187,
  'String Meteor Pact': 0.028,
  'Turbulent Deep': 0.029,
  'Boid Thunder Flock': 0.0355,
  'Midrange Bloom Cathedral': 0.0383,
  'Vocal Gravity Veil': 0.03,
  'Psydance': 0.0355,
  'Juggle After Dark': 0.03,
  'Harmonic Shard Array': 0.0285,
  'Chromatic Orbit Reactor': 0.0214,
  'Laser Monsoon Parade': 0.0237,
  'Polar Wave Halo Engine': 0.0253,
  'Prismatic Waterfall Cathedral': 0.0252,
  'RGB Blob Thunder Garden': 0.0359,
  'Spiralus Percussion Shrine': 0.0262,
  'Beat Temple': 0.0208,
  'Ember Mandala': 0.0219,
  'Reaction Bloom': 0.0198,
  'Strange Attractor Fog': 0.0298,
  'Ultraviolet Lava Lamp': 0.0312,
  'Pacifica Whitecap Storm': 0.036,
  'Plasma Beat Lattice': 0.0319,
  'String Bass Tide': 0.0416,
  'String Rhythm Ribbon': 0.0325,
  'String Spectrum Conveyor': 0.0265,
  'String Vocal Whitecaps': 0.0417,
  'Velvet Ink Choir': 0.0386,
  'Aurora Voice': 0.0188,
  'Chromafluid Cathedral': 0.0185,
  'Ember Storm': 0.0323,
}

/** Music in a room peaks near 0.34 Loudness; a range that ends past this never opens. */
const ROOM_PEAK = 0.4

/** Map Ranges fed by raw Loudness, through any Smooth or Clamp, that end past the room's peak. */
function unreachableLoudnessRanges(pattern: (typeof AUDIO_BUNDLED_PATTERNS)[number]): string[] {
  const { nodes, edges } = pattern.subgraph
  const found: string[] = []
  const seen = new Set<string>()
  const follow = (source: string, handle?: string) => {
    for (const edge of edges) {
      if (edge.source !== source || (handle && edge.sourceHandle !== handle) || seen.has(edge.target)) continue
      const node = nodes.find((entry) => entry.id === edge.target)
      const type = String(node?.data.nodeType)
      if (!node || !['Smooth', 'Clamp', 'MapRange'].includes(type) || (type === 'MapRange' && edge.targetHandle !== 'value')) continue
      seen.add(node.id)
      const inMax = Number((node.data.properties as Record<string, unknown>).inMax)
      if (type !== 'MapRange') follow(node.id)
      else if (inMax > ROOM_PEAK) found.push(`${pattern.name}: ${node.id} ends at ${inMax}`)
    }
  }
  for (const node of nodes) if (node.data.nodeType === 'AudioFeatures') follow(node.id, 'loudness')
  return found
}

describe('bundled audio pattern movement', () => {
  it('maps Loudness over a range that music in a room reaches', () => {
    expect(AUDIO_BUNDLED_PATTERNS.flatMap(unreachableLoudnessRanges)).toEqual([])
  })

  it.each(Object.entries(LEAST))('%s moves in a loud room without flashing', (name, least) => {
    const { mean, flashes } = movement(name)
    expect(mean).toBeGreaterThan(least)
    expect(flashes).toBeLessThan(MOST_FLASHES)
  })
})
