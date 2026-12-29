import { describe, expect, it } from 'vitest'
import { BUNDLED_PATTERNS } from '../bundledPatterns'
import { evaluateGraphFull, type Frame } from '../../graphEvaluator'
import { propertyMeta } from '../../nodeLibrary'
import { bandsToSpectrum } from '../../player/showAudio'
import { releaseAudio } from './audioReleaseFixtures'

/*
 * Saved values a node's own range throws away: a control in the graph that
 * looks connected and does nothing.
 */
const subgraph = (name: string) => BUNDLED_PATTERNS.find((pattern) => pattern.name === name)!.subgraph

/** Four seconds of a pattern in a room, through its own inputs: every fourth (or `every`-th) frame `nodeId` drew. */
let serial = 0
function play(name: string, room: { level: number; kicks: boolean }, nodeId: string, every = 4): number[][] {
  const pattern = BUNDLED_PATTERNS.find((entry) => entry.name === name)!
  const prefix = `drive-test-${serial++}/`, drawn: number[][] = []
  for (let i = 0; i < 120; i++) {
    const audio = releaseAudio(i, 'quiet')
    // A steady room with no hits in it, or the same room with a kick twice a second.
    const hit = room.kicks && i % 15 < 2
    const bass = hit ? 0.9 : 0.1
    Object.assign(audio, { leftLevel: room.level, rightLevel: room.level, beat: hit, bass, micBass: bass, mids: 0.1, micMids: 0.1, treble: 0.1, micTreble: 0.1 })
    audio.spectrum = audio.detectorSpectrum = bandsToSpectrum(bass, 0.1, 0.1)
    if (audio.vibe) Object.assign(audio.vibe, { bass: hit ? 2 : 1, bassAtt: 1, bassSpike: hit, midSpike: false, trebleSpike: false })
    const bound = Object.fromEntries(pattern.inputs.map((port) => [port.id, audio]))
    const result = evaluateGraphFull(pattern.subgraph.nodes, pattern.subgraph.edges, i * 2, 16, 16,
      {}, false, true, prefix, audio, i * 2, bound)
    const frame = result.outputs.get(nodeId)?.frame as Frame
    if (i >= 60 && i % every === 0) drawn.push(frame.flat().flatMap((c) => [c.r, c.g, c.b]))
  }
  return drawn
}
const difference = (a: number[], b: number[]) => a.reduce((sum, v, i) => sum + Math.abs(v - b[i]), 0) / a.length
/** The mean change between the frames of a run, 0 to 255. */
const motion = (frames: number[][]) => frames.slice(1).reduce((sum, f, i) => sum + difference(f, frames[i]), 0) / (frames.length - 1)

describe('bundled pattern drive values', () => {
  it('Spectral Field Vortex turns its arms faster for a louder room', () => {
    const quiet = play('Spectral Field Vortex', { level: 0.03, kicks: false }, 'arms')
    const loud = play('Spectral Field Vortex', { level: 0.3, kicks: false }, 'arms')
    expect(motion(quiet)).toBeGreaterThan(0)
    expect(motion(loud)).toBeGreaterThan(motion(quiet) * 1.5)
  })

  it('Spectral Field Vortex zooms its picture on a kick', () => {
    // How far the zoom node's picture is from the arms it was given.
    const zoomed = (kicks: boolean) => {
      const room = { level: 0.2, kicks }
      const arms = play('Spectral Field Vortex', room, 'arms'), pull = play('Spectral Field Vortex', room, 'pull')
      return Math.max(...pull.map((frame, i) => difference(frame, arms[i])))
    }
    expect(zoomed(false)).toBeLessThan(1)
    expect(zoomed(true)).toBeGreaterThan(5)
  })

  it('Kick Drum Wavefield throws its waves further on a kick', () => {
    const still = play('Kick Drum Wavefield', { level: 0.2, kicks: false }, 'surge')
    const hit = play('Kick Drum Wavefield', { level: 0.2, kicks: true }, 'surge')
    expect(motion(still)).toBeGreaterThan(0)
    expect(motion(hit)).toBeGreaterThan(motion(still) * 1.2)
  })

  it('Spectra Mosaic Night lights windows on a kick without lifting the frame brightness control', () => {
    const still = play('Spectra Mosaic Night', { level: 0.2, kicks: false }, 'wall')
    const hit = play('Spectra Mosaic Night', { level: 0.2, kicks: true }, 'wall')
    expect(Math.max(...hit.map((frame, i) => difference(frame, still[i])))).toBeGreaterThan(5)
    expect(subgraph('Spectra Mosaic Night').edges.some((e) => e.target === 'wall' && e.targetHandle === 'brightness')).toBe(false)
  })

  it('Hyperspace Kick runs its streaks outwards, and faster for a louder room', () => {
    // Compare each frame with the one before it, moved one LED out or in: the smaller difference is the way the light went.
    const at = (x: number, y: number) => (Math.max(0, Math.min(15, y)) * 16 + Math.max(0, Math.min(15, x))) * 3
    const frames = play('Hyperspace Kick', { level: 0.02, kicks: false }, 'streaks', 1)
    let out = 0, inwards = 0
    frames.slice(1).forEach((frame, i) => {
      for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
        const dx = x - 7.5, dy = y - 7.5, r = Math.hypot(dx, dy)
        if (r < 3 || r > 7) continue
        out += Math.abs(frame[at(x, y)] - frames[i][at(Math.round(x - dx / r), Math.round(y - dy / r))])
        inwards += Math.abs(frame[at(x, y)] - frames[i][at(Math.round(x + dx / r), Math.round(y + dy / r))])
      }
    })
    expect(out).toBeLessThan(inwards)
    const speed = (level: number) => motion(play('Hyperspace Kick', { level, kicks: false }, 'sky', 1))
    expect(speed(0.3)).toBeGreaterThan(speed(0.03) * 1.5)
  })

  it('Hyperspace Kick stretches its streaks on a kick', () => {
    const light = (kicks: boolean) => Math.max(...play('Hyperspace Kick', { level: 0.2, kicks }, 'sky')
      .map((frame) => frame.reduce((sum, v) => sum + v, 0) / frame.length))
    expect(light(true)).toBeGreaterThan(light(false) * 1.1)
  })

  it('Kaleido Bass Singularity opens its dark middle on a kick', () => {
    const lit = (kicks: boolean) => Math.min(...play('Kaleido Bass Singularity', { level: 0.2, kicks }, 'eye')
      .map((frame) => frame.reduce((sum, v) => sum + v, 0) / frame.length))
    expect(lit(true)).toBeLessThan(lit(false) - 5)
  })

  it('Cellular Percussion Grid answers a kick in its bottom row only', () => {
    const still = play('Cellular Percussion Grid', { level: 0.2, kicks: false }, 'rows')
    const hit = play('Cellular Percussion Grid', { level: 0.2, kicks: true }, 'rows')
    // Rows of 16 LEDs, three channels each: the bottom third against the top two.
    const lift = (from: number, to: number) => Math.max(...hit.map((frame, i) =>
      difference(frame.slice(from * 48, to * 48), still[i].slice(from * 48, to * 48))))
    expect(lift(11, 16)).toBeGreaterThan(lift(0, 10) + 5)
  })

  it('Kick Drum Wavefield saves a scroll its slider can return to', () => {
    const surge = subgraph('Kick Drum Wavefield').nodes.find((n) => n.id === 'surge')!
    const meta = propertyMeta('PolarGradient', 'radialScroll')
    if (meta?.control !== 'slider') throw new Error('radialScroll is not a slider')
    expect(Number(surge.data.properties.radialScroll)).toBeGreaterThanOrEqual(meta.min)
    expect(Number(surge.data.properties.radialScroll)).toBeLessThanOrEqual(meta.max)
  })

  it('Ultraviolet Kaleido Pulse saves a speed its slider can return to', () => {
    const kaleidoscope = subgraph('Ultraviolet Kaleido Pulse').nodes
      .find((n) => n.data.nodeType === 'BeatKaleidoscope')!
    const meta = propertyMeta('BeatKaleidoscope', 'speed')
    if (meta?.control !== 'slider') throw new Error('speed is not a slider')
    expect(Number(kaleidoscope.data.properties.speed)).toBeGreaterThanOrEqual(meta.min)
    expect(Number(kaleidoscope.data.properties.speed)).toBeLessThanOrEqual(meta.max)
  })
})
