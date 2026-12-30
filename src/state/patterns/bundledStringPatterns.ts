import type { StudioEdge, StudioNode } from '../graphStore'
import type { SavedPattern } from './patternLibrary'
import { NODE_LIBRARY } from '../nodeLibrary'
import { trailsDecayForTrail } from '../../nodes/composite/trails'
import { drawn, PatternGraphBuilder } from './patternGraphBuilder'

type Seed = Omit<SavedPattern, 'id' | 'createdAt' | 'categoryId' | 'bundled'>
type Engine = { type: string; props?: Record<string, unknown> }
type Modulation = { source: 'bass' | 'mids' | 'treble' | 'energy' | 'vocals'; port: string; range: [number, number]; target?: 'base' | 'overlay' | 'finish' }
interface Recipe {
  name: string
  base: Engine
  colors: [string, string, string]
  overlay?: Engine
  amount?: number
  finish?: Engine
  mod?: Modulation[]
}

const definitions = new Map(NODE_LIBRARY.map((definition) => [definition.type, definition]))
const framePorts = [{ id: 'frame', label: 'Frame', dataType: 'frame' }]

function node(id: string, type: string, x: number, y: number, props: Record<string, unknown> = {}): StudioNode {
  const definition = definitions.get(type)
  if (!definition) throw new Error(`Unknown string pattern node: ${type}`)
  return {
    id, type: 'studioNode', position: { x, y },
    data: {
      label: definition.label, nodeType: type, category: definition.category,
      properties: { ...definition.defaultProperties, ...props },
      inputs: definition.inputs.map((port) => ({ ...port })),
      outputs: definition.outputs.map((port) => ({ ...port })),
    },
  } as StudioNode
}

/** One-dimensional engines only: no vertical flames, radial masks or 2-D geometry.
 * Audio controls are mapped to useful ranges rather than raw levels driving speed
 * to zero or scanner widths below one pixel. All nodes already support firmware. */
function build(recipe: Recipe, audio: boolean): Seed {
  const nodes: StudioNode[] = []
  const edges: StudioEdge[] = []
  const wire = (source: string, sourceHandle: string, target: string, targetHandle: string) => {
    edges.push({ id: `e-${edges.length}`, source, sourceHandle, target, targetHandle, type: 'glowEdge', reconnectable: 'target' } as StudioEdge)
  }
  const takesPalette = (engine?: Engine) =>
    !!engine && !!definitions.get(engine.type)?.inputs.some((port) => port.id === 'paletteIn')
  const add = (id: string, engine: Engine, x: number, y: number) => {
    const created = node(id, engine.type, x, y, engine.props)
    nodes.push(created)
    if (takesPalette(engine)) wire('palette', 'palette', id, 'paletteIn')
  }
  // Rainbow and Candle make their own colour, so a recipe built on one alone
  // gets no palette node: unwired, Graph Health flagged it in four recipes.
  if ([recipe.base, recipe.overlay, recipe.finish].some(takesPalette)) {
    nodes.push(node('palette', 'Poline', -680, -240, {
      anchorA: recipe.colors[0], anchorB: recipe.colors[1], anchorC: recipe.colors[2], points: 6,
    }))
  }
  add('base', recipe.base, -360, 0)
  let tail = 'base'
  if (recipe.overlay) {
    add('overlay', recipe.overlay, -360, 280)
    nodes.push(node('mix', 'Blend', -40, 0, { blendMode: 'screen', amount: recipe.amount ?? 0.45 }))
    wire('base', 'frame', 'mix', 'a')
    wire('overlay', 'frame', 'mix', 'b')
    tail = 'mix'
  }
  if (recipe.finish) {
    add('finish', recipe.finish, 280, 0)
    wire(tail, 'frame', 'finish', 'frame')
    tail = 'finish'
  }
  if (audio) {
    nodes.push({
      id: 'audio', type: 'studioNode', position: { x: -1600, y: 80 },
      data: { label: 'Audio', nodeType: 'GroupInput', category: 'composite',
        properties: { paramId: 'param0' }, inputs: [], outputs: [{ id: 'out', label: 'Audio', dataType: 'audio' }] },
    } as StudioNode)
    const mods = recipe.mod ?? []
    if (mods.some((mod) => ['bass', 'mids', 'treble'].includes(mod.source))) {
      nodes.push(node('fft', 'FFTAnalyzer', -1280, -160, { smoothing: 0.82, gain: 1.2 }))
      wire('audio', 'out', 'fft', 'audio')
    }
    if (mods.some((mod) => ['energy', 'vocals'].includes(mod.source))) {
      nodes.push(node('features', 'AudioFeatures', -1280, 200, { smoothing: 0.82, gate: 0.1 }))
      wire('audio', 'out', 'features', 'audio')
    }
    mods.forEach((mod, index) => {
      const id = `map-${index}`
      nodes.push(node(id, 'MapRange', -960, index * 220, { inMin: 0, inMax: 1, outMin: mod.range[0], outMax: mod.range[1] }))
      wire(['energy', 'vocals'].includes(mod.source) ? 'features' : 'fft', mod.source, id, 'value')
      wire(id, 'result', mod.target ?? 'base', mod.port)
    })
  }
  nodes.push({
    id: 'out', type: 'studioNode', position: { x: 600, y: 0 },
    data: { label: 'Group Output', nodeType: 'GroupOutput', category: 'output', properties: {}, inputs: framePorts.map((port) => ({ ...port })), outputs: [] },
  } as StudioNode)
  wire(tail, 'frame', 'out', 'frame')
  return {
    name: recipe.name, bestOn: ['string'],
    inputs: audio ? [{ id: 'param0', label: 'Audio', dataType: 'audio' }] : [],
    outputs: framePorts.map((port) => ({ ...port })), subgraph: { nodes, edges },
  }
}

/**
 * The Trails finish that gives a Juggle recipe the tails Juggle's own Trail
 * knob (0 none, 1 longest) gave it before Juggle drew bare dots.
 */
const juggleTails = (trail: number): Engine => ({ type: 'Trails', props: { decay: trailsDecayForTrail(trail) } })

const ocean: Recipe['colors'] = ['#001a40', '#008aaf', '#a4fff0']
const ember: Recipe['colors'] = ['#240004', '#ff3500', '#ffd080']
const forest: Recipe['colors'] = ['#001b0b', '#24b55a', '#d4ff91']
const violet: Recipe['colors'] = ['#170035', '#a400e8', '#ff80df']
const ice: Recipe['colors'] = ['#001850', '#2288ff', '#e4ffff']
const candy: Recipe['colors'] = ['#320046', '#ff247c', '#ffc848']

/** A standard graph too particular for a recipe. Its bed is named `base`, as a recipe's is. */
function plain(name: string, draw: (b: PatternGraphBuilder) => string): Seed {
  const [nodes, edges] = drawn(name, draw)
  return { name, bestOn: ['string'], inputs: [], outputs: framePorts.map((port) => ({ ...port })), subgraph: { nodes, edges } }
}

/** A comet swings from one end of a night sky to the other and back, passing
 *  behind a warm moon that hangs in the middle. */
const moonComet = plain('String Moon Comet', (b) => {
  b.node('haze', 'FieldNoise', { speed: 0.12, scale: 0.14, octaves: 1, seed: 5 })
  b.stops('night', ['#020620', '#06144c', '#0c2a78'])
  b.paint('base', 'haze', 'night', { low: 0.25, high: 0.8 })
  b.node('swing', 'Wave', { frequency: 0.08 })
  b.node('path', 'MapRange', { outMin: 0.02, outMax: 0.98 }).wire('swing', 'result', 'path', 'value')
  b.node('head', 'Shape', { shape: 'ellipse', size: 1.6, scaleWithMatrix: false, thickness: 0, fill: '#c8e0ff' }).wire('path', 'result', 'head', 'cx')
  b.node('tail', 'Trails', { decay: 0.27 }).wire('head', 'frame', 'tail', 'frame')
  b.blend('sky', 'base', 'tail', 'screen')
  b.node('moon', 'Shape', { shape: 'ellipse', size: 2.6, scaleWithMatrix: false, thickness: 2, fill: '#ffe8b0', edge: '#b07830' }).wire('sky', 'frame', 'moon', 'base')
  return 'moon'
})

/** Drops in four sweet colours fall the same way at two speeds, each with a
 *  bright head and a tail behind it. */
const candyRain = plain('String Candy Rain', (b) => {
  b.stops('sweets', ['#000000', '#ff3090', '#60002c', '#000000', '#000000', '#30f0a8', '#005030', '#000000'], [0, 0.05, 0.24, 0.4, 0.5, 0.55, 0.74, 0.9])
  b.node('base', 'PaletteGradient', { angle: 180, repeat: 2, speed: 0.12 }).wire('sweets', 'palette', 'base', 'paletteIn')
  b.stops('syrup', ['#000000', '#ffd040', '#603000', '#000000', '#000000', '#40a0ff', '#001c60', '#000000'], [0, 0.05, 0.2, 0.32, 0.5, 0.55, 0.7, 0.82])
  b.node('near', 'PaletteGradient', { angle: 180, repeat: 2, speed: 0.2 }).wire('syrup', 'palette', 'near', 'paletteIn')
  return b.blend('rain', 'base', 'near', 'lighten')
})

/** Seven candles set in evergreen. A draught widens and narrows each flame in
 *  its own time, and a light flicker runs through them all. */
const candleGarland = plain('String Candle Garland', (b) => {
  b.node('string', 'GradientField', { repeat: 7 })
  b.math('wick', 'difference', 'string', undefined, { value: 0.5 })
  b.node('draught', 'FieldNoise', { speed: 0.8, scale: 0.35, octaves: 1, seed: 7 })
  b.math('gutter', 'multiply', 'draught', undefined, { value: 0.42 })
  b.math('flame', 'add', 'wick', 'gutter')
  b.node('flicker', 'NoiseSignal', { speed: 1, min: 0.75, max: 1, octaves: 3, seed: 2 })
  b.stops('wax', ['#fff4c0', '#ffc040', '#f06808', '#4c1404', '#063c10', '#042408'], [0, 0.16, 0.4, 0.55, 0.68, 1])
  b.paint('base', 'flame', 'wax', { low: 0.12 })
  b.wire('flicker', 'value', 'base', 'high')
  return 'base'
})

/** A rose glow swells out from the middle twice a beat, lub then dub, and sinks
 *  back to deep red. The beat moves where the palette starts, so the ends of
 *  the string never flash. */
const roseHeartbeat = plain('String Rose Heartbeat', (b) => {
  b.node('pace', 'Interval', { interval: 1.25 })
  b.node('lub', 'Envelope', { attack: 0.14, decay: 0.4 }).wire('pace', 'pulse', 'lub', 'trigger')
  b.node('wait', 'Trigger', { triggerOp: 'delay', delayTime: 0.34 }).wire('pace', 'pulse', 'wait', 'trigger')
  b.node('dub', 'Envelope', { attack: 0.14, decay: 0.7 }).wire('wait', 'out', 'dub', 'trigger')
  b.node('soft', 'Math', { mathOp: 'multiply', b: 0.7 }).wire('dub', 'result', 'soft', 'a')
  b.node('beat', 'Math', { mathOp: 'max' }).wire('lub', 'result', 'beat', 'a').wire('soft', 'result', 'beat', 'b')
  b.node('swell', 'MapRange', { outMin: 0.6, outMax: 0.08 }).wire('beat', 'result', 'swell', 'value')
  b.node('middle', 'ShapeField', { fieldMode: 'falloff', size: 0.02, range: 0.55 })
  b.levels('heart', 'middle', 0, 1, { invert: true })
  b.node('velvet', 'FieldNoise', { speed: 0.2, scale: 0.3, octaves: 1, seed: 4 })
  b.math('body', 'mix', 'heart', 'velvet', { t: 0.3 })
  b.stops('rose', ['#34000c', '#74041c', '#d81048', '#ff4078', '#ffb0c4'])
  b.paint('base', 'body', 'rose')
  b.wire('swell', 'result', 'base', 'low')
  return 'base'
})

/** One lantern runs along a string of candles turned low, so it stands out. */
const lanternChase = plain('String Lantern Chase', (b) => {
  b.node('base', 'Candle', { mode: 'perPixel', warmth: 0.9 })
  b.node('bed', 'BrightnessMod', { brightness: 0.3 }).wire('base', 'frame', 'bed', 'frame')
  b.node('palette', 'Poline', { anchorA: ember[0], anchorB: ember[1], anchorC: ember[2], points: 6 })
  b.node('overlay', 'Scanner', { width: 4, speed: 0.32, trail: 0.5 }).wire('palette', 'palette', 'overlay', 'paletteIn')
  return b.blend('mix', 'bed', 'overlay', 'screen')
})

const standard: (Recipe | Seed)[] = [
  { name: 'String Ocean Drift', colors: ocean, base: { type: 'Pacifica', props: { speed: 0.18, scale: 0.38 } } },
  { name: 'String Ember Scanner', colors: ember, base: { type: 'Scanner', props: { speed: 0.28, width: 3, trail: 0.64, axis: 'horizontal' } } },
  moonComet,
  { name: 'String Carnival Juggle', colors: candy, base: { type: 'Juggle', props: { count: 7, speed: 0.48, seed: 102 } }, finish: juggleTails(0.33) },
  { name: 'String Forest Fireflies', colors: forest, base: { type: 'TwinkleFox', props: { speed: 0.2, density: 0.28, seed: 103 } } },
  { name: 'String Ice Diamonds', colors: ice, base: { type: 'TwinkleFox', props: { speed: 0.65, density: 0.55, seed: 104 } } },
  { name: 'String Sunset Confetti', colors: ember, base: { type: 'Confetti', props: { speed: 0.3, density: 0.12, trail: 0.45, seed: 105 } } },
  candyRain,
  { name: 'String Rainbow Conveyor', colors: candy, base: { type: 'Rainbow', props: { speed: 0.24, deltaHue: 9 } } },
  { name: 'String Silk Ribbon', colors: violet, base: { type: 'Pride2015', props: { speed: 0.2, scale: 0.25 } } },
  candleGarland,
  { name: 'String Lavender Plasma', colors: violet, base: { type: 'Plasma', props: { speed: 0.17 } } },
  { name: 'String Moss Marble', colors: forest, base: { type: 'Plasma', props: { plasmaStyle: 'sineGrid', speed: 0.14, scale: 0.36 } } },
  roseHeartbeat,
  { name: 'String Whitecap Stars', colors: ocean, base: { type: 'Pacifica', props: { speed: 0.26 } }, overlay: { type: 'TwinkleFox', props: { speed: 0.45, density: 0.16, seed: 108 } }, amount: 0.5 },
  lanternChase,
  { name: 'String Neon Duet', colors: violet, base: { type: 'Scanner', props: { speed: 0.23, width: 2 } }, overlay: { type: 'Juggle', props: { count: 2, speed: 0.55, seed: 109 } }, amount: 0.8, finish: juggleTails(0.5) },
  { name: 'String Frosted Confetti', colors: ice, base: { type: 'Plasma', props: { plasmaStyle: 'sineGrid', speed: 0.08, scale: 0.24 } }, overlay: { type: 'Confetti', props: { density: 0.13, trail: 0.32, seed: 111 } } },
  { name: 'String Rainbow Spark Train', colors: candy, base: { type: 'Rainbow', props: { speed: 0.45, deltaHue: 18 } }, overlay: { type: 'Juggle', props: { count: 3, speed: 0.62, seed: 112 } }, amount: 0.7, finish: juggleTails(0.39) },
  { name: 'String Midnight Jewels', colors: violet, base: { type: 'TwinkleFox', props: { speed: 0.12, density: 0.35, seed: 113 } }, finish: { type: 'Trails', props: { decay: 0.16 } } },
]

/** Lime veins in green marble. The mids darken the stone between the veins, so
 *  they stand out on a phrase; slow loudness sets how fast they wander. */
const midrangeMarble = custom('String Midrange Marble', (b) => {
  b.node('fft', 'FFTAnalyzer', { gain: 1.2, smoothing: 0.82 }).wire('audio', 'out', 'fft', 'audio')
  b.node('phrase', 'Smooth', { response: 0.08, fall: 0.32 }).wire('fft', 'mids', 'phrase', 'value')
  // Plasma scrolls round its palette, so this one closes on itself.
  b.stops('palette', ['#10903c', '#18a848', '#30cc68', '#d4ff91', '#30cc68', '#18a848', '#10903c'], [0, 0.28, 0.42, 0.5, 0.58, 0.72, 1])
  b.node('veins', 'PaletteTransform').wire('palette', 'palette', 'veins', 'paletteIn')
  b.wire(b.map('open', 'phrase', 'result', 0, 0.36, 0.2, 0.8), 'result', 'veins', 'blackPoint')
  b.node('base', 'Plasma', { plasmaStyle: 'sineGrid', scale: 0.32 }).wire('veins', 'palette', 'base', 'paletteIn')
  b.wire(pace(b, 'pace', 0.06, 1), 'result', 'base', 'speed')
  return 'base'
})

/** Violet and pink confetti that hangs in the air: a kick throws a handful,
 *  and the louder the music, the longer each piece lasts. */
const confettiSustain = custom('String Confetti Sustain', (b) => {
  b.node('drums', 'PercussionDetect', { decay: 0.72 }).wire('audio', 'out', 'drums', 'audio')
  b.node('hit', 'Smooth', { response: 0.08, fall: 0.35 }).wire('drums', 'kick', 'hit', 'value')
  b.node('palette', 'Poline', { anchorA: '#4a10d0', anchorB: '#d020ff', anchorC: '#ff5098', points: 6 })
  b.node('base', 'Confetti', { density: 0.24, seed: 207 }).wire('palette', 'palette', 'base', 'paletteIn')
  b.wire(b.map('burst', 'hit', 'result', 0.18, 0.85, 0.1, 0.7), 'result', 'base', 'density')
  b.wire(pace(b, 'hold', 0.42, 0.58), 'result', 'base', 'trail')
  return 'base'
})

/** Two lanterns cross over a bed of low candles, and swell on every kick. */
const drumLanterns = custom('String Drum Lanterns', (b) => {
  b.node('drums', 'PercussionDetect', { decay: 0.72 }).wire('audio', 'out', 'drums', 'audio')
  b.node('hit', 'Smooth', { response: 0.08, fall: 0.4 }).wire('drums', 'kick', 'hit', 'value')
  b.node('base', 'Candle', { mode: 'perPixel', warmth: 1, flicker: 0.5 })
  b.node('bed', 'BrightnessMod', { brightness: 0.4 }).wire('base', 'frame', 'bed', 'frame')
  b.node('palette', 'Poline', { anchorA: ember[0], anchorB: ember[1], anchorC: ember[2], points: 6 })
  b.node('lantern', 'Scanner', { trail: 0.45 }).wire('palette', 'palette', 'lantern', 'paletteIn')
  b.wire(pace(b, 'pace', 0.1, 0.42), 'result', 'lantern', 'speed')
  b.wire(b.map('swell', 'hit', 'result', 3, 11), 'result', 'lantern', 'width')
  b.node('pair', 'FrameTransform', { flipX: true }).wire('lantern', 'frame', 'pair', 'frame')
  b.blend('two', 'lantern', 'pair', 'lighten')
  return b.blend('mix', 'bed', 'two', 'screen')
})

/** Jewels in six colours glow on dark velvet. A sung phrase lights more of
 *  them; slow loudness sets how fast they twinkle. */
const quietSongJewels = custom('String Quiet Song Jewels', (b) => {
  b.node('voice', 'Smooth', { response: 0.08, fall: 0.45 }).wire('features', 'vocals', 'voice', 'value')
  b.stops('jewels', ['#8a10ff', '#ff20a0', '#2040ff', '#c010e0', '#10c0b0', '#ff3060', '#8a10ff'])
  b.node('base', 'TwinkleFox', { seed: 213 }).wire('jewels', 'palette', 'base', 'paletteIn')
  b.wire(b.map('sung', 'voice', 'result', 0.35, 0.9), 'result', 'base', 'density')
  b.wire(pace(b, 'pace', 0.1, 0.8), 'result', 'base', 'speed')
  b.node('bed', 'GradientFrame', { rA: 16, gA: 6, bA: 60, rB: 44, gB: 0, bB: 62 })
  return b.blend('mix', 'bed', 'base', 'lighten')
})

/** A slow reading of one level, for pace and shape: it never jumps on a hit. */
function slowly(b: PatternGraphBuilder, id: string, source: string, handle: string, out: [number, number], range: [number, number], response = 1.2): string {
  b.node(`${id}Slow`, 'Smooth', { response }).wire(source, handle, `${id}Slow`, 'value')
  return b.map(id, `${id}Slow`, 'result', out[0], out[1], range[0], range[1])
}

/** One level as a pulse: up in 0.08 s, down over `fall`. */
function pulsing(b: PatternGraphBuilder, id: string, source: string, handle: string, out: [number, number], range: [number, number], fall = 0.4): string {
  b.node(`${id}Pulse`, 'Smooth', { response: 0.08, fall }).wire(source, handle, `${id}Pulse`, 'value')
  return b.map(id, `${id}Pulse`, 'result', out[0], out[1], range[0], range[1])
}

/** The three bands, as node `fft`. */
function bands(b: PatternGraphBuilder) {
  b.node('fft', 'FFTAnalyzer', { smoothing: 0.82, gain: 1.2 }).wire('audio', 'out', 'fft', 'audio')
}

/** Pacifica in the ocean colours, as node `base`. */
function oceanBed(b: PatternGraphBuilder, scale: number) {
  b.node('palette', 'Poline', { anchorA: ocean[0], anchorB: ocean[1], anchorC: ocean[2], points: 6 })
  b.node('base', 'Pacifica', { scale }).wire('palette', 'palette', 'base', 'paletteIn')
}

/** Blue and aqua tides roll along the string. Slow loudness sets their pace and
 *  each bass note gives them a push. The wave size stays put: changing it moves
 *  every wave at once. */
const bassTide = custom('String Bass Tide', (b) => {
  bands(b)
  oceanBed(b, 0.34)
  b.wire(slowly(b, 'flow', 'features', 'loudness', [0.15, 0.95], [0, 0.9]), 'result', 'base', 'speed')
  b.stops('swell', ['#0028c0', '#0068c8', '#00d0d0', '#b0fff4', '#0098d8', '#0028c0'])
  b.node('tide', 'PaletteGradient', { angle: 0, repeat: 1.5 }).wire('swell', 'palette', 'tide', 'paletteIn')
  const steady = slowly(b, 'pace', 'features', 'loudness', [0.08, 0.7], [0, 0.9])
  const push = pulsing(b, 'surge', 'fft', 'bass', [0, 0.35], [0.45, 0.95], 0.45)
  b.node('roll', 'Math', { mathOp: 'add' }).wire(steady, 'result', 'roll', 'a').wire(push, 'result', 'roll', 'b')
  b.wire('roll', 'result', 'tide', 'speed')
  b.node('sea', 'Blend', { blendMode: 'screen', amount: 0.4 }).wire('tide', 'frame', 'sea', 'a').wire('base', 'frame', 'sea', 'b')
  return 'sea'
})

/** Candy ribbons slide along the string, faster on each swell of the music; the
 *  mids slowly tighten the weave. */
const rhythmRibbon = custom('String Rhythm Ribbon', (b) => {
  bands(b)
  b.stops('palette', ['#701098', '#d01c9c', '#ff247c', '#ff7a50', '#ffc848', '#ff5a60', '#c81c9c', '#701098'])
  b.node('base', 'Pride2015').wire('palette', 'palette', 'base', 'paletteIn')
  b.wire(pulsing(b, 'pace', 'features', 'loudness', [0.12, 0.68], [0, 1]), 'result', 'base', 'speed')
  b.wire(slowly(b, 'weave', 'fft', 'mids', [0.09, 0.15], [0.1, 0.85]), 'result', 'base', 'scale')
  return 'base'
})

/** A rainbow belt that runs at the pace of the loudness, with a pull on each bass
 *  note; the treble slowly packs its colours closer. */
const spectrumConveyor = custom('String Spectrum Conveyor', (b) => {
  bands(b)
  b.node('base', 'Rainbow')
  const pull = pulsing(b, 'pull', 'fft', 'bass', [0, 0.3], [0.2, 1])
  b.wire(slowly(b, 'spread', 'fft', 'treble', [5, 12], [0.1, 0.9]), 'result', 'base', 'deltaHue')
  const pace = slowly(b, 'pace', 'features', 'loudness', [0.08, 0.6], [0, 0.9])
  b.node('travel', 'Math', { mathOp: 'add' }).wire(pace, 'result', 'travel', 'a').wire(pull, 'result', 'travel', 'b')
  b.wire('travel', 'result', 'base', 'speed')
  return 'base'
})

/** White crests run over a teal sea at the pace of the loudness. A sung phrase
 *  brightens them, and the treble brings out green spray. The pace range is wide
 *  on purpose: slow loudness reads about 0.26 on calm music and 0.74 on driving. */
const vocalWhitecaps = custom('String Vocal Whitecaps', (b) => {
  bands(b)
  oceanBed(b, 0.27)
  b.wire(slowly(b, 'drift', 'features', 'loudness', [0.12, 1], [0, 0.9]), 'result', 'base', 'speed')
  b.stops('foam', ['#000000', '#000c18', '#007088', '#d8fff8', '#ffffff', '#000000'], [0, 0.3, 0.7, 0.9, 0.96, 1])
  b.node('crests', 'PaletteGradient', { angle: 180, repeat: 4 }).wire('foam', 'palette', 'crests', 'paletteIn')
  b.wire(slowly(b, 'pace', 'features', 'loudness', [0.05, 1], [0, 0.9]), 'result', 'crests', 'speed')
  b.node('swell', 'Blend', { blendMode: 'screen' }).wire('base', 'frame', 'swell', 'a').wire('crests', 'frame', 'swell', 'b')
  b.wire(pulsing(b, 'voice', 'features', 'vocals', [0.45, 1], [0.1, 0.95]), 'result', 'swell', 'amount')
  b.stops('mist', ['#20ffa0', '#60ffd0', '#a0ff80', '#20ffa0'])
  b.node('overlay', 'TwinkleFox', { speed: 0.3, seed: 208 }).wire('mist', 'palette', 'overlay', 'paletteIn')
  b.wire(slowly(b, 'spray', 'fft', 'treble', [0.05, 0.9], [0.1, 0.9], 0.6), 'result', 'overlay', 'density')
  b.wire(b.map('glint', 'driftSlow', 'result', 0.1, 0.9, 0, 0.9), 'result', 'overlay', 'speed')
  b.node('mix', 'Blend', { blendMode: 'screen', amount: 0.9 }).wire('swell', 'frame', 'mix', 'a').wire('overlay', 'frame', 'mix', 'b')
  return 'mix'
})

const audio: (Recipe | Seed)[] = [
  { name: 'String Bass Runner', colors: ember, base: { type: 'Scanner', props: { width: 3, trail: 0.55 } }, mod: [{ source: 'bass', port: 'speed', range: [0.12, 0.8] }] },
  { name: 'String Treble Diamonds', colors: ice, base: { type: 'TwinkleFox', props: { speed: 0.58, seed: 202 } }, mod: [{ source: 'treble', port: 'density', range: [0.06, 0.85] }] },
  bassTide,
  rhythmRibbon,
  spectrumConveyor,
  midrangeMarble,
  { name: 'String Pulse Plasma', colors: violet, base: { type: 'Plasma' }, finish: { type: 'BrightnessMod' }, mod: [{ source: 'mids', port: 'speed', range: [0.08, 0.7] }, { source: 'bass', target: 'finish', port: 'brightness', range: [0.15, 1] }] },
  { name: 'String Bass Dot Choir', colors: ember, base: { type: 'Juggle', props: { speed: 0.4, seed: 205 } }, mod: [{ source: 'bass', port: 'count', range: [1, 9] }, { source: 'treble', target: 'finish', port: 'decay', range: [trailsDecayForTrail(0.57), trailsDecayForTrail(0.27)] }], finish: juggleTails(0.39) },
  { name: 'String Wide Kick Scanner', colors: violet, base: { type: 'Scanner', props: { speed: 0.3 } }, mod: [{ source: 'bass', port: 'width', range: [1, 12] }, { source: 'mids', port: 'trail', range: [0.49, 0.66] }] },
  { name: 'String Firefly Crescendo', colors: forest, base: { type: 'TwinkleFox', props: { seed: 206 } }, mod: [{ source: 'energy', port: 'density', range: [0.08, 0.9] }, { source: 'vocals', port: 'speed', range: [0.1, 0.65] }] },
  confettiSustain,
  vocalWhitecaps,
  drumLanterns,
  { name: 'String Stereo Neon Dance', colors: violet, base: { type: 'Scanner', props: { width: 2 } }, overlay: { type: 'Juggle', props: { count: 3, seed: 209 } }, amount: 0.75, mod: [{ source: 'bass', port: 'speed', range: [0.1, 0.65] }, { source: 'treble', target: 'overlay', port: 'speed', range: [0.15, 0.85] }], finish: juggleTails(0.39) },
  { name: 'String Frost Percussion', colors: ice, base: { type: 'Plasma', props: { plasmaStyle: 'sineGrid', speed: 0.12, scale: 0.24 } }, overlay: { type: 'Confetti', props: { seed: 211 } }, mod: [{ source: 'mids', target: 'overlay', port: 'density', range: [0.02, 0.43] }, { source: 'bass', port: 'scale', range: [0.1, 0.5] }] },
  { name: 'String Festival Spark Train', colors: candy, base: { type: 'Rainbow', props: { deltaHue: 14 } }, overlay: { type: 'Juggle', props: { count: 4, seed: 212 } }, amount: 0.8, mod: [{ source: 'energy', port: 'speed', range: [0.08, 0.6] }, { source: 'bass', target: 'overlay', port: 'count', range: [1, 10] }], finish: juggleTails(0.39) },
  quietSongJewels,
]

/** A graph too particular for a recipe: laid out by hand, ending in `out`.
 *  Audio Features is `features`, so the shared energy stage reads it too. */
function custom(name: string, draw: (b: PatternGraphBuilder) => string): Seed {
  const b = new PatternGraphBuilder(name)
  b.nodes.push({
    id: 'audio', type: 'studioNode', position: { x: 0, y: 0 },
    data: { label: 'Audio', nodeType: 'GroupInput', category: 'composite',
      properties: { paramId: 'param0' }, inputs: [], outputs: [{ id: 'out', label: 'Audio', dataType: 'audio' }] },
  } as StudioNode)
  b.node('features', 'AudioFeatures', { sensitivity: 0.55, gate: 0.1, smoothing: 0.72 }).wire('audio', 'out', 'features', 'audio')
  const tail = draw(b)
  b.output().wire(tail, 'frame', 'out', 'frame')
  return {
    name, bestOn: ['string'], inputs: [{ id: 'param0', label: 'Audio', dataType: 'audio' }],
    outputs: framePorts.map((port) => ({ ...port })), subgraph: b.arranged(['audio', 'out']),
  }
}

/** Slow loudness as a speed input: `rest` when quiet, `full` when loud. Gradient
 *  Field doubles it into cycles a second. */
function pace(b: PatternGraphBuilder, id: string, rest: number, full: number, loudest = 0.3): string {
  b.node(`${id}Slow`, 'Smooth', { response: 1.2 }).wire('features', 'loudness', `${id}Slow`, 'value')
  return b.map(id, `${id}Slow`, 'result', rest, full, 0, loudest)
}

/** A comet with a sharp head and a long tail crosses a dim night sky. A sung
 *  phrase stretches the tail and heats the head; slow loudness sets the pace. */
const vocalComet = custom('String Vocal Comet', (b) => {
  b.node('voice', 'Smooth', { response: 0.08, fall: 0.45 }).wire('features', 'vocals', 'voice', 'value')
  b.stops('night', ['#01020c', '#08123c', '#2b0f5c', '#0a3358', '#01020c'])
  b.node('sky', 'FieldNoise', { noiseType: 'fbm', speed: 0.1, scale: 0.2, octaves: 2, seed: 201 })
  b.node('base', 'FieldToFrame', { low: 0.25, high: 0.75, brightness: 0.7 })
  b.wire('sky', 'field', 'base', 'field').wire('night', 'palette', 'base', 'paletteIn')
  b.node('flight', 'GradientField', { gradientType: 'linear', angle: 180 })
  b.wire(pace(b, 'pace', 0.05, 0.17), 'result', 'flight', 'speed')
  // The scroll adds to the ramp, so the ramp is 0 at the head and climbs to 1 a
  // string's length behind it: the highest value drawn is where the tail ends.
  b.stops('ice', ['#dff8ff', '#20a0ff', '#0838b8', '#030f4a', '#000000'], [0, 0.2, 0.47, 0.73, 1])
  b.node('comet', 'FieldToFrame').wire('flight', 'field', 'comet', 'field').wire('ice', 'palette', 'comet', 'paletteIn')
  b.wire(b.map('tail', 'voice', 'result', 0.28, 0.66), 'result', 'comet', 'high')
  b.wire(b.map('heat', 'voice', 'result', 0.75, 1), 'result', 'comet', 'brightness')
  b.node('mix', 'Blend', { blendMode: 'screen', amount: 1 })
  b.wire('base', 'frame', 'mix', 'a').wire('comet', 'frame', 'mix', 'b')
  return 'mix'
})

/** Plum underglow with a slow drift; every snare throws a handful of candy
 *  sprinkles that skid a little way and fade. */
const snareSprinkles = custom('String Snare Sprinkles', (b) => {
  b.node('drums', 'PercussionDetect', { sensitivity: 0.62, decay: 0.72, separation: 0.4 }).wire('audio', 'out', 'drums', 'audio')
  b.node('hit', 'Smooth', { response: 0.08, fall: 0.3 }).wire('drums', 'snare', 'hit', 'value')
  b.stops('plum', ['#14001c', '#4a0838', '#2a0a66', '#5c1420', '#14001c'])
  b.node('glow', 'FieldNoise', { noiseType: 'fbm', speed: 0.12, scale: 0.18, octaves: 2, seed: 203 })
  b.node('base', 'FieldToFrame', { low: 0.25, high: 0.75, brightness: 0.6 })
  b.wire('glow', 'field', 'base', 'field').wire('plum', 'palette', 'base', 'paletteIn')
  // String Particles wash out to white where they overlap, so they are drawn
  // white and used as a mask: each sprinkle takes its colour from a candy band.
  b.stops('sugar', ['#ffffff', '#ffffff'])
  b.node('sprinkles', 'StringParticles', { track: 'row', mode: 'drift', count: 16, spawn: 0.01, speed: 0.045, trail: 0.4, seed: 203 })
  b.wire(b.map('launch', 'hit', 'result', 0.002, 0.16, 0.25, 0.6), 'result', 'sprinkles', 'spawn').wire('sugar', 'palette', 'sprinkles', 'paletteIn')
  b.stops('candy', ['#ff1f6b', '#ff6a10', '#ffd12e', '#20e0a8', '#2a9cff', '#b040ff', '#ff1f6b'])
  b.node('colors', 'PaletteGradient', { angle: 0, repeat: 3.4, speed: 0.01 }).wire('candy', 'palette', 'colors', 'paletteIn')
  b.node('candies', 'Mask').wire('colors', 'frame', 'candies', 'frame').wire('sprinkles', 'frame', 'candies', 'mask')
  b.node('mix', 'Blend', { blendMode: 'lighten', amount: 1 })
  b.wire('base', 'frame', 'mix', 'a').wire('candies', 'frame', 'mix', 'b')
  return 'mix'
})

/** A row of separate candles, one every seven or eight LEDs, dark between.
 *  Each flame breathes to its own draught; a sung phrase makes them all taller
 *  and leans them along the string. */
const singingCandles = custom('String Singing Candles', (b) => {
  b.node('voice', 'Smooth', { response: 0.08, fall: 0.28 }).wire('features', 'vocals', 'voice', 'value')
  // A still ramp eight times along the string, through a palette that is the
  // same both ways, draws the flames; drifting noise lifts and dims each one.
  b.node('row', 'GradientField', { gradientType: 'linear', repeat: 8 })
  b.stops('wax', ['#380800', '#a82400', '#ff5a08', '#ff9c30', '#ff9c30', '#ff5a08', '#a82400', '#380800'], [0, 0.13, 0.27, 0.46, 0.54, 0.73, 0.87, 1])
  b.node('flames', 'FieldToFrame').wire('row', 'field', 'flames', 'field').wire('wax', 'palette', 'flames', 'paletteIn')
  b.node('draught', 'FieldNoise', { noiseType: 'fbm', speed: 1, scale: 0.5, octaves: 1, contrast: 2.2, seed: 207 })
  b.stops('glow', ['#8c8c8c', '#ffffff'])
  b.node('height', 'FieldToFrame', { low: 0.1 }).wire('draught', 'field', 'height', 'field').wire('glow', 'palette', 'height', 'paletteIn')
  b.wire(b.map('sung', 'voice', 'result', 0.9, 0.5), 'result', 'height', 'high')
  b.wire(b.map('lean', 'voice', 'result', 0, 0.1), 'result', 'row', 'offset')
  b.node('base', 'Mask').wire('flames', 'frame', 'base', 'frame').wire('height', 'frame', 'base', 'mask')
  return 'base'
})

export const STANDARD_STRING_SEEDS = standard.map((entry) => 'subgraph' in entry ? entry : build(entry, false))
/** The custom graphs sit at the positions their recipes had: ids are positional. */
const audioSeeds = audio.map((entry) => 'subgraph' in entry ? entry : build(entry, true))
audioSeeds.splice(1, 0, vocalComet)
audioSeeds.splice(3, 0, snareSprinkles)
audioSeeds.splice(7, 0, singingCandles)
export const AUDIO_STRING_SEEDS = audioSeeds

// ── DemoReel100 ────────────────────────────────────────────────────────────
// The six patterns of FastLED's DemoReel100 example, each built from the node
// that already does its job, so someone arriving from FastLED sees the sketch
// they know as a graph they can change. Five are in the style of the original
// rather than byte-exact (the Studio's Confetti and Juggle have their own
// colour and motion rules); `bpm` has no node, so it is the original lines in
// a Code node.

/** A chain of frame nodes ending in the group's output, with no palette node:
 *  each engine keeps the palette named in its own properties. */
function chain(name: string, steps: Engine[]): Seed {
  const nodes = steps.map((step, index) => node(`n${index}`, step.type, -360 + index * 320, 0, step.props))
  const out = {
    id: 'out', type: 'studioNode', position: { x: -360 + steps.length * 320, y: 0 },
    data: { label: 'Group Output', nodeType: 'GroupOutput', category: 'output', properties: {}, inputs: framePorts.map((port) => ({ ...port })), outputs: [] },
  } as StudioNode
  const ids = [...nodes.map((entry) => entry.id), 'out']
  const edges = ids.slice(1).map((target, index) => ({
    id: `e-${index}`, source: ids[index], sourceHandle: 'frame', target, targetHandle: 'frame', type: 'glowEdge', reconnectable: 'target',
  } as StudioEdge))
  return { name, bestOn: ['string'], inputs: [], outputs: framePorts.map((port) => ({ ...port })), subgraph: { nodes: [...nodes, out], edges } }
}

/** DemoReel100 turns its base hue once every 5.12 s: 256 steps of 20 ms. The
 *  Rainbow node's Speed is hue units a second out of 120, so this is that rate. */
const DEMOREEL_HUE_SPEED = (1000 / 20) / 120

const demoReelRainbow: Engine = { type: 'Rainbow', props: { speed: Math.round(DEMOREEL_HUE_SPEED * 1000) / 1000, deltaHue: 7, axis: 'string' } }
const demoReelTails = juggleTails(0.35)

/** The original `bpm()`, with the sketch's shared `gHue` kept as its own static. */
export const DEMOREEL_BPM_CODE = [
  '// bpm, from FastLED\'s DemoReel100: coloured stripes pulsing at 62 beats a minute.',
  'static uint8_t gHue = 0;',
  'uint8_t BeatsPerMinute = 62;',
  'CRGBPalette16 palette = PartyColors_p;',
  'uint8_t beat = beatsin8(BeatsPerMinute, 64, 255);',
  'for (int i = 0; i < NUM_LEDS; i++) {',
  '  leds[i] = ColorFromPalette(palette, gHue + (i * 2), beat - gHue + (i * 10));',
  '}',
  'EVERY_N_MILLISECONDS(20) { gHue++; }',
].join('\n')

/** In the sketch's own order, which is the order the starter plays them in. */
export const DEMOREEL_SEEDS: Seed[] = [
  chain('DemoReel Rainbow', [demoReelRainbow]),
  chain('DemoReel Rainbow Glitter', [demoReelRainbow, { type: 'Glitter', props: { density: 0.33, seed: 301 } }]),
  chain('DemoReel Confetti', [{ type: 'Confetti', props: { palette: 'rainbow', speed: 0.45, density: 0.2, trail: 0.45, seed: 302 } }]),
  chain('DemoReel Sinelon', [{ type: 'Juggle', props: { palette: 'rainbow', count: 1, speed: 0.45, seed: 0 } }, demoReelTails]),
  chain('DemoReel Juggle', [{ type: 'Juggle', props: { palette: 'rainbow', count: 8, speed: 0.25, seed: 0 } }, demoReelTails]),
  chain('DemoReel BPM', [{ type: 'Code', props: { globalCode: '', code: DEMOREEL_BPM_CODE } }]),
]
export const DEMOREEL_PATTERN_NAMES = DEMOREEL_SEEDS.map((seed) => seed.name)
