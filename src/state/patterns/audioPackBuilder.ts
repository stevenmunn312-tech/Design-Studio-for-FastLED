// Graph builder for the bonus audio pack (`bundledAudioPack.ts`). Every pattern
// starts from the same rig: a slow mood signal that tells calm music from
// driving music, and one beat response whose source and depth follow that mood.
import type { StudioNode } from '../graphStore'
import { withEnergyDynamics, type EnergyDynamicsSeed } from './energyDynamics'
import { PatternGraphBuilder } from './patternGraphBuilder'

/** Mood: 0 = Jekyll (calm), 1 = Hyde (driving). Slow absolute loudness on the
 *  room scale, two cascaded followers (about 4 s), eased so the pattern rests
 *  in one state or the other and crosses in between. */
const BEAT = { rise: 0.09, fall: 0.2, average: 0.7, full: 0.12, calmFloor: 0.9, drivingFloor: 0.68 }
const MOOD = { inMin: 0.03, inMax: 0.1, rise: 1.6, fall: 2 }

export class AudioPackBuilder extends PatternGraphBuilder {
  constructor(name: string, public lightFloor = 0.8) {
    super(name)
    this.nodes.push({ id: 'audio', type: 'studioNode', position: { x: 0, y: 0 },
      data: { label: 'Audio', nodeType: 'GroupInput', category: 'composite', properties: { paramId: 'param0' }, inputs: [],
        outputs: [{ id: 'out', label: 'Audio', dataType: 'audio' }] } } as StudioNode)
    this.node('features', 'AudioFeatures', { sensitivity: 0.55, gate: 0.025, smoothing: 0.7 })
    this.wire('audio', 'out', 'features', 'audio')
    this.node('moodA', 'Smooth', { response: MOOD.rise, fall: MOOD.fall })
    this.node('moodB', 'Smooth', { response: MOOD.rise, fall: MOOD.fall })
    this.wire('features', 'loudness', 'moodA', 'value').wire('moodA', 'result', 'moodB', 'value')
    this.map('moodLin', 'moodB', 'result', 0, 1, MOOD.inMin, MOOD.inMax)
    this.node('mood', 'Ease', { easeType: 'inOutCubic' })
    this.wire('moodLin', 'result', 'mood', 't')
    // One beat response on both sides, its source and depth set by mood.
    // Jekyll follows the mids (a plucked string, a voice) and breathes a
    // little; Hyde follows the bass (the kick) and hits harder.
    this.node('fft', 'FFTAnalyzer', { gain: 1.05, smoothing: 0.75, tilt: 0.08 })
    this.wire('audio', 'out', 'fft', 'audio')
    this.node('beatSource', 'MapRange', { inMin: 0, inMax: 1 })
    this.wire('mood', 'result', 'beatSource', 'value').wire('fft', 'mids', 'beatSource', 'outMin').wire('fft', 'bass', 'beatSource', 'outMax')
    // A hit is the level standing above its own recent average: a sustained
    // bass line or pad lifts both and leaves nothing, a kick or a pluck shows.
    this.node('pulse', 'Smooth', { response: BEAT.rise, fall: BEAT.fall })
    this.node('pulseAvg', 'Smooth', { response: BEAT.average, fall: BEAT.average })
    this.wire('beatSource', 'result', 'pulse', 'value').wire('beatSource', 'result', 'pulseAvg', 'value')
    this.node('hit', 'Math', { mathOp: 'subtract' })
    this.wire('pulse', 'result', 'hit', 'a').wire('pulseAvg', 'result', 'hit', 'b')
    this.map('pulseClamp', 'hit', 'result', 0, 1, 0, BEAT.full)
    // Brightness between a floor and full: the floor drops as mood rises.
    this.byMood('beatFloor', BEAT.calmFloor, BEAT.drivingFloor)
    this.node('lift', 'MapRange', { inMin: 0, inMax: 1, outMax: 1 })
    this.wire('pulseClamp', 'result', 'lift', 'value').wire('beatFloor', 'result', 'lift', 'outMin')
    // The same hit, for shapes, on the Hyde side only: nothing at mood 0.
    // Eased in and out more slowly than the brightness pulse: a shape that
    // jumps in one frame reads as a glitch, one that swells reads as a kick.
    this.node('shapeRaw', 'Math', { mathOp: 'multiply' })
    this.wire('pulseClamp', 'result', 'shapeRaw', 'a').wire('mood', 'result', 'shapeRaw', 'b')
    this.node('shapeKick', 'Smooth', { response: 0.15, fall: 0.3 })
    this.wire('shapeRaw', 'result', 'shapeKick', 'value')
  }
  /** A 0..1 hit on one band: its level standing above its own recent average. */
  hit(id: string, band: 'bass' | 'mids' | 'treble'): string {
    this.node(`${id}Fast`, 'Smooth', { response: 0.06, fall: 0.2 })
    this.node(`${id}Slow`, 'Smooth', { response: 0.7, fall: 0.7 })
    this.wire('fft', band, `${id}Fast`, 'value').wire('fft', band, `${id}Slow`, 'value')
    this.node(`${id}Diff`, 'Math', { mathOp: 'subtract' })
    this.wire(`${id}Fast`, 'result', `${id}Diff`, 'a').wire(`${id}Slow`, 'result', `${id}Diff`, 'b')
    return this.map(id, `${id}Diff`, 'result', 0, 1, 0, 0.12)
  }
  /** How much of the sound sits in one band, 0..1, slow enough to steer colour or structure. */
  level(id: string, band: 'bass' | 'mids' | 'treble'): string {
    this.map(`${id}Raw`, 'fft', band, 0, 1, 0.25, 0.75)
    this.node(id, 'Smooth', { response: 0.3, fall: 0.5 })
    this.wire(`${id}Raw`, 'result', id, 'value')
    return id
  }
  /** A value resting at `rest` that swells toward `peak` on a band's hits; loud music swells further than quiet. */
  punch(id: string, band: 'bass' | 'mids' | 'treble', rest: number, peak: number, rise = 0.1, fall = 0.3): string {
    if (!this.nodes.some((n) => n.id === 'drive')) this.byMood('drive', 0.4, 1)
    if (!this.nodes.some((n) => n.id === `${band}Hit`)) this.hit(`${band}Hit`, band)
    this.node(`${id}Scaled`, 'Math', { mathOp: 'multiply' })
    this.wire(`${band}Hit`, 'result', `${id}Scaled`, 'a').wire('drive', 'result', `${id}Scaled`, 'b')
    this.node(`${id}Ease`, 'Smooth', { response: rise, fall })
    this.wire(`${id}Scaled`, 'result', `${id}Ease`, 'value')
    this.node(id, 'MapRange', { inMin: 0, inMax: 1, outMin: rest, outMax: peak })
    this.wire(`${id}Ease`, 'result', id, 'value')
    return id
  }
  /** A shape value that sits at `rest` and reaches `hit` on a beat, Hyde side only. */
  onKick(id: string, rest: number, hit: number): string {
    this.node(id, 'MapRange', { inMin: 0, inMax: 1, outMin: rest, outMax: hit })
    this.wire('shapeKick', 'result', id, 'value')
    return id
  }
  /** A value that goes from `calm` to `driving` with mood. */
  byMood(id: string, calm: number, driving: number): string {
    this.node(id, 'MapRange', { inMin: 0, inMax: 1, outMin: calm, outMax: driving })
    this.wire('mood', 'result', id, 'value')
    return id
  }
  finish(frameNode: string, handle = 'frame'): EnergyDynamicsSeed {
    this.output()
    // True silence rests the frame low; any music at all, however quiet, lights the calm side.
    this.node('rest', 'Switch', { a: 1, b: 0.3 })
    this.wire('features', 'silence', 'rest', 'select')
    this.node('restSmooth', 'Smooth', { response: 0.4, fall: 1.5 })
    this.wire('rest', 'result', 'restSmooth', 'value')
    this.node('restLight', 'BrightnessMod')
    this.wire(frameNode, handle, 'restLight', 'frame').wire('restSmooth', 'result', 'restLight', 'brightness')
    this.wire('restLight', 'frame', 'out', 'frame')
    const { nodes, edges } = this.arranged(['out', 'audio'])
    return withEnergyDynamics({ name: this.name, bestOn: ['matrix'],
      inputs: [{ id: 'param0', label: 'Audio', dataType: 'audio' }], outputs: [{ id: 'frame', label: 'Frame', dataType: 'frame' }],
      subgraph: { nodes, edges } } as EnergyDynamicsSeed, { lightFloor: this.lightFloor })
  }
}
