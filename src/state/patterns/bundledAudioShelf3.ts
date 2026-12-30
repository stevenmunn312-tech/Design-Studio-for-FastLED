import type { StudioEdge, StudioNode } from '../graphStore'
import type { SavedPattern } from './patternLibrary'
import { NODE_LIBRARY } from '../nodeLibrary'

type BundledSeed = Omit<SavedPattern, 'id' | 'createdAt' | 'categoryId' | 'bundled'>
type Port = BundledSeed['outputs'][number]

const FRAME_OUTPUT: Port[] = [{ id: 'frame', label: 'Frame', dataType: 'frame' }]
const AUDIO_INPUT: Port[] = [{ id: 'param0', label: 'Audio', dataType: 'audio' }]
const NODE_DEFS = new Map(NODE_LIBRARY.map((definition) => [definition.type, definition]))

function clonePorts(ports: { id: string; label: string; dataType: string }[]) {
  return ports.map((port) => ({ ...port }))
}

function studioNode(
  id: string,
  nodeType: string,
  x: number,
  y: number,
  properties: Record<string, unknown> = {},
): StudioNode {
  const definition = NODE_DEFS.get(nodeType)
  if (!definition) throw new Error(`Unknown bundled pattern node type: ${nodeType}`)
  return {
    id,
    type: 'studioNode',
    position: { x, y },
    data: {
      label: definition.label,
      nodeType: definition.type,
      category: definition.category,
      properties: { ...(definition.defaultProperties ?? {}), ...properties },
      inputs: clonePorts(definition.inputs),
      outputs: clonePorts(definition.outputs),
    },
  } as StudioNode
}

function groupOutput(id: string, x: number, y: number): StudioNode {
  return {
    id,
    type: 'studioNode',
    position: { x, y },
    data: {
      label: 'Group Output',
      nodeType: 'GroupOutput',
      category: 'output',
      properties: {},
      inputs: clonePorts(FRAME_OUTPUT),
      outputs: [],
    },
  } as StudioNode
}

function audioIn(x = -1200, y = 40): StudioNode {
  return {
    id: 'audio',
    type: 'studioNode',
    position: { x, y },
    data: {
      label: 'Audio',
      nodeType: 'GroupInput',
      category: 'composite',
      properties: { paramId: 'param0' },
      inputs: [],
      outputs: [{ id: 'out', label: 'Audio', dataType: 'audio' }],
    },
  } as StudioNode
}

function edge(
  id: string,
  source: string,
  sourceHandle: string,
  target: string,
  targetHandle: string,
): StudioEdge {
  return {
    id,
    source,
    sourceHandle,
    target,
    targetHandle,
    type: 'glowEdge',
    reconnectable: 'target',
  } as StudioEdge
}

function audioPattern(name: string, nodes: StudioNode[], edges: StudioEdge[]): BundledSeed {
  return {
    name,
    inputs: clonePorts(AUDIO_INPUT),
    outputs: clonePorts(FRAME_OUTPUT),
    subgraph: { nodes, edges },
  }
}

const fft = (y = -160) => studioNode('fft', 'FFTAnalyzer', -1200, y, {
  bands: 24, gain: 1.2, smoothing: 0.82, tilt: 0.08,
})
const beat = (y = 200) => studioNode('beat', 'BeatDetect', -1200, y, {
  threshold: 0.4, attack: 0.55, decay: 0.3,
})
const perc = (y = 360) => studioNode('perc', 'PercussionDetect', -1200, y, {
  sensitivity: 0.64, decay: 0.76, separation: 0.5,
})
const feat = (y = 520) => studioNode('feat', 'AudioFeatures', -1200, y, {
  sensitivity: 0.55, gate: 0.1, smoothing: 0.82,
})
const listen = [
  edge('in-fft', 'audio', 'out', 'fft', 'audio'),
  edge('in-beat', 'audio', 'out', 'beat', 'audio'),
  edge('in-perc', 'audio', 'out', 'perc', 'audio'),
  edge('in-feat', 'audio', 'out', 'feat', 'audio'),
]

/** The lap Juggle After Dark's balls run: a circle pushed out between
 *  its quarter points, where the balls would otherwise fall inside a ring. */
const JUGGLE_LAP = '1,0 1,0.45 0.86,0.86 0.45,1 0,1 -0.45,1 -0.86,0.86 -1,0.45 -1,0 -1,-0.45 -0.86,-0.86 -0.45,-1 0,-1 0.45,-1 0.86,-0.86 1,-0.45'

/** Juggle After Dark's balls: laps a second when quiet and when loud (minus
 *  is the other way round a ring), and colour. */
const JUGGLE_BALLS = [
  { id: 'ember', rest: 0.05, loud: 0.17, start: 0, r: 255, g: 60, b: 12 },
  { id: 'blue', rest: -0.062, loud: -0.21, start: 0.8, r: 10, g: 120, b: 255 },
  { id: 'gold', rest: 0.072, loud: 0.25, start: 0.3, r: 255, g: 176, b: 20 },
  { id: 'rose', rest: -0.043, loud: -0.145, start: 0.2, r: 240, g: 16, b: 120 },
]

/**
 * Shelf three — ten new audio-reactive library patterns.
 *
 * Each one is built around a visual engine the first two shelves barely used
 * (or never used) as the star of the graph, so they do not read as remixes of
 * Spectrum Visualizer + Beat Flash. Kick, snare, hi-hat, bass and energy are
 * wired into the thing that actually moves, not only into a flash overlay.
 */
export const AUDIO_SHELF_THREE_SEEDS: BundledSeed[] = [
  audioPattern(
    'Juggle After Dark',
    [
      audioIn(), fft(), feat(),
      studioNode('pace', 'Smooth', -880, 460, { response: 1.2 }),
      studioNode('paceClamp', 'Clamp', -560, 460, { min: 0, max: 0.3 }),
      studioNode('catch', 'Smooth', -880, -160, { response: 0.08, fall: 0.25 }),
      studioNode('ballSize', 'MapRange', -560, -160, { inMin: 0, inMax: 1, outMin: 2.2, outMax: 6.5 }),
      studioNode('night', 'SolidColor', -240, -160, { r: 10, g: 6, b: 40 }),
      // Path sweeps a string end to end and laps a ring, so the four balls
      // cross on either. Each is drawn over the last.
      ...JUGGLE_BALLS.flatMap(({ id, rest, loud, start, r, g, b }, i) => [
        studioNode(`${id}Rate`, 'MapRange', -240 + i * 320, 460, { inMin: 0, inMax: 0.3, outMin: rest, outMax: loud }),
        studioNode(id, 'Path', 80 + i * 320, 40, { pathShape: 'custom', customPoints: JUGGLE_LAP, scale: 1, t: start, r, g, b }),
      ]),
      studioNode('trails', 'Trails', 1360, 40, { decay: 0.34 }),
      groupOutput('out', 1680, 40),
    ],
    [
      ...listen.filter((item) => item.id !== 'in-beat' && item.id !== 'in-perc'),
      edge('e-loud', 'feat', 'loudness', 'pace', 'value'),
      edge('e-pace', 'pace', 'result', 'paceClamp', 'value'),
      edge('e-bass', 'fft', 'bass', 'catch', 'value'),
      edge('e-catch', 'catch', 'result', 'ballSize', 'value'),
      ...JUGGLE_BALLS.flatMap(({ id }, i) => [
        edge(`e-${id}-pace`, 'paceClamp', 'result', `${id}Rate`, 'value'),
        edge(`e-${id}-speed`, `${id}Rate`, 'result', id, 'speed'),
        edge(`e-${id}-size`, 'ballSize', 'result', id, 'thickness'),
        edge(`e-${id}-base`, i ? JUGGLE_BALLS[i - 1].id : 'night', 'frame', id, 'base'),
      ]),
      edge('e-j', 'rose', 'frame', 'trails', 'frame'),
      edge('e-o', 'trails', 'frame', 'out', 'frame'),
    ],
  ),

  // Every kick fires a volley from the foot of the panel. The volley is a white
  // stencil: the paper behind it is party-coloured, so each piece keeps the
  // colour of the place it flies through.
  audioPattern(
    'Confetti Cannonade',
    [
      audioIn(), perc(),
      studioNode('fuse', 'Smooth', -880, 80, { response: 0.08, fall: 0.3 }),
      studioNode('volley', 'MapRange', -560, 80, { inMin: 0, inMax: 1, outMin: 0.2, outMax: 0.75 }),
      studioNode('white', 'CustomPalette', -560, 380, { colors: ['#ffffff', '#ffffff'], positions: [0, 1] }),
      studioNode('cannon', 'Particles', -240, 80, {
        particleType: 'fountain', decay: 0.985, size: 1.2, spread: 0.8, gravity: 0.45,
      }),
      // On a small panel a particle is one LED: a blur with its peak
      // stretched back to full makes each piece three LEDs across.
      studioNode('specks', 'FrameToField', 80, 80, { conversion: 'max' }),
      studioNode('spread', 'FieldBlur', 80, 780, { radius: 1 }),
      studioNode('pieces', 'FieldToFrame', 400, 780, { low: 0, high: 0.2 }),
      studioNode('stencil', 'CustomPalette', 80, 1100, { colors: ['#000000', '#ffffff'], positions: [0, 1] }),
      studioNode('party', 'CustomPalette', -240, -300, {
        colors: ['#ff1f4a', '#ff1f4a', '#ffc81a', '#ffc81a', '#20e070', '#20e070', '#18a0ff', '#18a0ff'],
        positions: [0, 0.23, 0.27, 0.48, 0.52, 0.73, 0.77, 1],
      }),
      studioNode('paper', 'PaletteGradient', 80, -300, { angle: 25, repeat: 3 }),
      studioNode('confetti', 'Mask', 400, 80),
      studioNode('stage', 'CustomPalette', 80, 460, {
        colors: ['#200850', '#100a3a', '#500a44'], positions: [0, 0.5, 1],
      }),
      studioNode('hall', 'PaletteGradient', 400, 460, { angle: 90 }),
      studioNode('mix', 'Blend', 720, 80, { blendMode: 'lighten', amount: 1 }),
      groupOutput('out', 1040, 80),
    ],
    [
      edge('in-perc', 'audio', 'out', 'perc', 'audio'),
      edge('e-kick', 'perc', 'kick', 'fuse', 'value'),
      edge('e-fuse', 'fuse', 'result', 'volley', 'value'),
      edge('e-rate', 'volley', 'result', 'cannon', 'rate'),
      edge('e-white', 'white', 'palette', 'cannon', 'paletteIn'),
      edge('e-fly', 'cannon', 'frame', 'specks', 'frame'),
      edge('e-party', 'party', 'palette', 'paper', 'paletteIn'),
      edge('e-paper', 'paper', 'frame', 'confetti', 'frame'),
      edge('e-spread', 'specks', 'field', 'spread', 'field'),
      edge('e-pieces', 'spread', 'field', 'pieces', 'field'),
      edge('e-stencil', 'stencil', 'palette', 'pieces', 'paletteIn'),
      edge('e-cut', 'pieces', 'frame', 'confetti', 'mask'),
      edge('e-stage', 'stage', 'palette', 'hall', 'paletteIn'),
      edge('e-a', 'hall', 'frame', 'mix', 'a'),
      edge('e-b', 'confetti', 'frame', 'mix', 'b'),
      edge('e-o', 'mix', 'frame', 'out', 'frame'),
    ],
  ),

  audioPattern(
    'Firefly Congregation',
    [
      audioIn(), perc(), feat(),
      studioNode('pal', 'Poline', -880, -160, {
        anchorA: '#06140c', anchorB: '#7cff6a', anchorC: '#fff4a8', points: 6,
      }),
      studioNode('rate', 'Math', -880, 80, { mathOp: 'add', b: 0.18 }),
      studioNode('bugs', 'Particles', -520, -20, {
        particleType: 'fireflies', rate: 0.28, decay: 0.94, palette: 'aurora',
        size: 1.35, count: 36, spread: 1, seed: 77,
      }),
      studioNode('veil', 'VocalAurora', -520, 240, { speed: 0.275, palette: 'aurora' }),
      studioNode('mix', 'Blend', -180, 80, { blendMode: 'screen', amount: 0.38 }),
      studioNode('sat', 'Saturation', 420, 80, { amount: 1.28 }),
      groupOutput('out', 700, 80),
    ],
    [
      edge('in-perc', 'audio', 'out', 'perc', 'audio'),
      edge('in-feat', 'audio', 'out', 'feat', 'audio'),
      edge('e-pal', 'pal', 'palette', 'bugs', 'paletteIn'),
      edge('e-hh', 'perc', 'hihat', 'rate', 'a'),
      edge('e-rt', 'rate', 'result', 'bugs', 'rate'),
      edge('e-vc', 'feat', 'vocals', 'veil', 'vocals'),
      edge('e-en', 'feat', 'energy', 'veil', 'reactivity'),
      edge('e-sl', 'feat', 'silence', 'veil', 'silence'),
      edge('e-a', 'veil', 'frame', 'mix', 'a'),
      edge('e-b', 'bugs', 'frame', 'mix', 'b'),
      edge('e-s', 'mix', 'frame', 'sat', 'frame'),
      edge('e-o', 'sat', 'frame', 'out', 'frame'),
    ],
  ),

  // A wall of square tiles at night. Each tile sits at its own place on one
  // closed palette, so as the palette turns, windows light amber one at a time.
  // A kick lights the dark tiles next to the amber ones as well.
  audioPattern(
    'Spectra Mosaic Night',
    [
      audioIn(), perc(), feat(),
      studioNode('slow', 'Smooth', -880, 460, { response: 1.2 }),
      studioNode('slowClamp', 'Clamp', -560, 460, { min: 0, max: 0.3 }),
      studioNode('pass', 'MapRange', -240, 460, { inMin: 0, inMax: 0.3, outMin: 0.04, outMax: 0.38 }),
      studioNode('hour', 'Wave', 80, 460, { waveform: 'sawtooth', amplitude: 1 }),
      studioNode('night', 'CustomPalette', 80, 160, {
        colors: [
          '#0a0a38', '#2a22c0', '#7a24e0', '#0c58b4',
          '#0c124c', '#ff9a20', '#b8306c', '#0a0a38',
        ],
        positions: [0, 0.15, 0.32, 0.5, 0.64, 0.76, 0.88, 1],
      }),
      studioNode('awake', 'CustomPalette', 80, -160, {
        colors: [
          '#0a0a38', '#2a22c0', '#7a24e0', '#5a2090',
          '#ff9a20', '#ffb040', '#b8306c', '#0a0a38',
        ],
        positions: [0, 0.15, 0.32, 0.5, 0.64, 0.76, 0.88, 1],
      }),
      studioNode('lamps', 'PaletteBlend', 400, 160),
      studioNode('turn', 'PaletteTransform', 720, 160),
      studioNode('tiles', 'SliceTiling', 400, -300, { lattice: 'square', depth: 1, cells: 4, seed: 11 }),
      studioNode('step', 'Smooth', -880, -160, { response: 0.08, fall: 0.4 }),
      studioNode('wall', 'FieldToFrame', 1040, 40, { low: 0.25, high: 1, brightness: 0.9 }),
      groupOutput('out', 1360, 40),
    ],
    [
      edge('in-perc', 'audio', 'out', 'perc', 'audio'),
      edge('in-feat', 'audio', 'out', 'feat', 'audio'),
      edge('e-loud', 'feat', 'loudness', 'slow', 'value'),
      edge('e-slow', 'slow', 'result', 'slowClamp', 'value'),
      edge('e-pass', 'slowClamp', 'result', 'pass', 'value'),
      edge('e-hour', 'pass', 'result', 'hour', 'frequency'),
      edge('e-night', 'night', 'palette', 'lamps', 'paletteA'),
      edge('e-awake', 'awake', 'palette', 'lamps', 'paletteB'),
      edge('e-lamps', 'step', 'result', 'lamps', 'amount'),
      edge('e-lit', 'lamps', 'palette', 'turn', 'paletteIn'),
      edge('e-turn', 'hour', 'result', 'turn', 'offset'),
      edge('e-kick', 'perc', 'kick', 'step', 'value'),
      edge('e-tiles', 'tiles', 'cell', 'wall', 'field'),
      edge('e-pal', 'turn', 'palette', 'wall', 'paletteIn'),
      edge('e-o', 'wall', 'frame', 'out', 'frame'),
    ],
  ),

  audioPattern(
    'Midrange Bloom Cathedral',
    [
      audioIn(), fft(), feat(),
      // The mids open the rose; loudness turns it and lets the light run out through its petals.
      studioNode('mids', 'Smooth', -880, -180, { response: 0.08, fall: 0.4 }),
      studioNode('open', 'MapRange', -600, -180, { inMin: 0.2, inMax: 0.8, outMin: 0.23, outMax: 0.48 }),
      studioNode('slow', 'Smooth', -880, 160, { response: 1.2 }),
      studioNode('slowClamp', 'Clamp', -740, 320, { min: 0, max: 0.3 }),
      studioNode('turn', 'MapRange', -600, 160, { inMin: 0, inMax: 0.3, outMin: 2, outMax: 60 }),
      studioNode('flow', 'MapRange', -600, 480, { inMin: 0, inMax: 0.3, outMin: 0.03, outMax: 0.32 }),
      studioNode('rose', 'ShapeField', -300, -60, { shape: 'rose', fieldMode: 'distance', petals: 6, range: 1 }),
      studioNode('light', 'Wave', -300, 480, { waveform: 'sawtooth', amplitude: 1 }),
      studioNode('glass', 'CustomPalette', -300, 800, {
        colors: ['#ffc6f2', '#c040ff', '#2a0650', '#ff4aa0', '#ffb060', '#2a0650', '#6a20d0', '#ffc6f2'],
        positions: [0, 0.16, 0.32, 0.46, 0.58, 0.72, 0.88, 1],
      }),
      studioNode('pal', 'PaletteTransform', 0, 480),
      studioNode('window', 'FieldToFrame', 280, 40),
      groupOutput('out', 560, 40),
    ],
    [
      edge('in-fft', 'audio', 'out', 'fft', 'audio'),
      edge('in-feat', 'audio', 'out', 'feat', 'audio'),
      edge('e-md', 'fft', 'mids', 'mids', 'value'),
      edge('e-op', 'mids', 'result', 'open', 'value'),
      edge('e-sz', 'open', 'result', 'rose', 'size'),
      edge('e-ld', 'feat', 'loudness', 'slow', 'value'),
      edge('e-sc', 'slow', 'result', 'slowClamp', 'value'),
      edge('e-tn', 'slowClamp', 'result', 'turn', 'value'),
      edge('e-sp', 'turn', 'result', 'rose', 'spin'),
      edge('e-fl', 'slowClamp', 'result', 'flow', 'value'),
      edge('e-lt', 'flow', 'result', 'light', 'frequency'),
      edge('e-of', 'light', 'result', 'pal', 'offset'),
      edge('e-pal', 'glass', 'palette', 'pal', 'paletteIn'),
      edge('e-pt', 'pal', 'palette', 'window', 'paletteIn'),
      edge('e-rs', 'rose', 'field', 'window', 'field'),
      edge('e-o', 'window', 'frame', 'out', 'frame'),
    ],
  ),

  audioPattern(
    'Boid Thunder Flock',
    [
      audioIn(), perc(), feat(),
      studioNode('pal', 'Poline', -880, -180, {
        anchorA: '#071018', anchorB: '#1ec8ff', anchorC: '#ffe27a', points: 6,
      }),
      // Slow readings steer the flock, so no bird jumps. The kick alone rolls the
      // thunder: Reactivity is fixed because it moves the rings already out.
      studioNode('flightSlow', 'Smooth', -1880, 80, { response: 1.2 }),
      studioNode('flightClamp', 'Clamp', -1540, 80, { min: 0, max: 0.3 }),
      studioNode('flight', 'MapRange', -880, 80, { inMin: 0, inMax: 0.3, outMin: 0.14, outMax: 0.22 }),
      studioNode('flockSlow', 'Smooth', -1880, 400, { response: 1.2 }),
      studioNode('flockClamp', 'Clamp', -1540, 400, { min: 0.08, max: 0.8 }),
      studioNode('flockSize', 'MapRange', -880, 400, { inMin: 0.08, inMax: 0.8,
        outMin: 'min(20, 0.055*num_leds)', outMax: 'min(44, 0.09*num_leds)' }),
      studioNode('storm', 'CustomPalette', -880, 720, {
        colors: ['#6018ff', '#a030ff', '#3050ff', '#8020ff', '#6018ff'], positions: [0, 0.25, 0.5, 0.75, 1],
      }),
      // The slow fall holds a run of kicks together, so two thin rings at most
      // are out at once and each one reads as a ring.
      studioNode('boom', 'Smooth', -880, 1040, { response: 0.08, fall: 0.25 }),
      // The same kick lifts the colour of the whole sky.
      studioNode('roll', 'MapRange', -180, 440, { inMin: 0, inMax: 1, outMin: 1.1, outMax: 2.1 }),
      studioNode('shock', 'KickShock', -520, 440, {
        reactivity: 1, speed: 0.425, tiles: 1, palette: 'citrus',
        count: 2, decay: 0.7, thickness: 1.4, spawnSpread: 0.35, blendMode: 'add',
      }),
      studioNode('flock', 'Boids', -520, -20, {
        speed: 0.55, count: 28, separation: 0.5, alignment: 0.9, cohesion: 0.7,
        visualRange: 6, colorMode: 'palette', palette: 'citrus', seed: 204,
      }),
      studioNode('wake', 'Trails', -180, -20, { decay: 0.55 }),
      studioNode('mix', 'Blend', 120, 80, { blendMode: 'screen', amount: 0.95 }),
      studioNode('boost', 'Saturation', 420, 80, { amount: 1.6, keepBrightness: true }),
      groupOutput('out', 700, 80),
    ],
    [
      ...listen.filter((item) => item.id !== 'in-beat' && item.id !== 'in-fft'),
      edge('e-pal', 'pal', 'palette', 'flock', 'paletteIn'),
      edge('e-ls', 'feat', 'loudness', 'flightSlow', 'value'),
      edge('e-lc', 'flightSlow', 'result', 'flightClamp', 'value'),
      edge('e-lf', 'flightClamp', 'result', 'flight', 'value'),
      edge('e-sp', 'flight', 'result', 'flock', 'speed'),
      edge('e-es', 'feat', 'energy', 'flockSlow', 'value'),
      edge('e-ec', 'flockSlow', 'result', 'flockClamp', 'value'),
      edge('e-en', 'flockClamp', 'result', 'flockSize', 'value'),
      edge('e-n', 'flockSize', 'result', 'flock', 'count'),
      edge('e-kb', 'perc', 'kick', 'boom', 'value'),
      edge('e-k', 'boom', 'result', 'shock', 'kick'),
      edge('e-rl', 'boom', 'result', 'roll', 'value'),
      edge('e-rb', 'roll', 'result', 'boost', 'amount'),
      edge('e-st', 'storm', 'palette', 'shock', 'paletteIn'),
      edge('e-w', 'flock', 'frame', 'wake', 'frame'),
      edge('e-a', 'wake', 'frame', 'mix', 'a'),
      edge('e-b', 'shock', 'frame', 'mix', 'b'),
      edge('e-c', 'mix', 'frame', 'boost', 'frame'),
      edge('e-o', 'boost', 'frame', 'out', 'frame'),
    ],
  ),

  audioPattern(
    'Radial Kick Halo',
    [
      audioIn(), fft(), perc(), feat(),
      studioNode('pal', 'Poline', -880, -180, {
        anchorA: '#1a0708', anchorB: '#ff3b1f', anchorC: '#ffd27a', points: 6,
      }),
      // The ring count follows the bass slowly, so Kick Shock is the one beat
      // response; its short-lived heat colours stand out from the red rings.
      // A small panel gets fewer rings, so each stays wide enough to see.
      studioNode('bassSlow', 'Smooth', -880, 300, { response: 0.6 }),
      studioNode('rings', 'MapRange', -880, 80, { inMin: 0.05, inMax: 0.95,
        outMin: 'min(5, 0.16*sqrt(w*w+h*h))', outMax: 'min(16, 0.35*sqrt(w*w+h*h))' }),
      studioNode('burst', 'RadialBurst', -520, -40, { speed: 0.7, rings: 8, palette: 'volcano' }),
      studioNode('shock', 'KickShock', -520, 220, {
        reactivity: 0.92, speed: 0.45, tiles: 1, palette: 'heat',
        count: 9, decay: 0.5, thickness: 0.9, spawnSpread: 0.2, blendMode: 'add',
      }),
      studioNode('mix', 'Blend', -180, 80, { blendMode: 'add', amount: 0.8 }),
      studioNode('sat', 'Saturation', 420, 80, { amount: 1.35 }),
      groupOutput('out', 700, 80),
    ],
    [
      ...listen.filter((item) => item.id !== 'in-beat'),
      edge('e-pal', 'pal', 'palette', 'burst', 'paletteIn'),
      edge('e-bi', 'fft', 'bass', 'bassSlow', 'value'),
      edge('e-bs', 'bassSlow', 'result', 'rings', 'value'),
      edge('e-rg', 'rings', 'result', 'burst', 'rings'),
      edge('e-sp', 'feat', 'energy', 'burst', 'speed'),
      edge('e-k', 'perc', 'kick', 'shock', 'kick'),
      edge('e-s', 'perc', 'snare', 'shock', 'snare'),
      edge('e-h', 'perc', 'hihat', 'shock', 'hihat'),
      edge('e-se', 'feat', 'energy', 'shock', 'reactivity'),
      edge('e-a', 'burst', 'frame', 'mix', 'a'),
      edge('e-b', 'shock', 'frame', 'mix', 'b'),
      edge('e-c', 'mix', 'frame', 'sat', 'frame'),
      edge('e-o', 'sat', 'frame', 'out', 'frame'),
    ],
  ),

  audioPattern(
    'Pacifica Whitecap Storm',
    [
      audioIn(), fft(), feat(),
      studioNode('pal', 'Poline', -880, -180, {
        anchorA: '#04207c', anchorB: '#1b8af0', anchorC: '#b8fff4', points: 6,
      }),
      // The wave size is fixed: moving it slides every wave at once. Bass pushes
      // the sea and slow loudness drives dark squalls across it.
      studioNode('pushPulse', 'Smooth', -1880, 0, { response: 0.08, fall: 0.4 }),
      studioNode('pushClamp', 'Clamp', -1540, 0, { min: 0.1, max: 0.9 }),
      studioNode('push', 'MapRange', -880, 80, { inMin: 0.1, inMax: 0.9, outMin: 0.2, outMax: 1 }),
      studioNode('sea', 'Pacifica', -520, -40, { scale: 0.5, palette: 'ocean' }),
      studioNode('windSlow', 'Smooth', -1880, 400, { response: 1.2 }),
      studioNode('windClamp', 'Clamp', -1540, 400, { min: 0, max: 0.9 }),
      studioNode('wind', 'MapRange', -880, 400, { inMin: 0, inMax: 0.9, outMin: 0.1, outMax: 1 }),
      studioNode('gale', 'CustomPalette', -880, 720, {
        colors: ['#ffffff', '#5088ff', '#0010d0', '#6090ff', '#ffffff'], positions: [0, 0.25, 0.5, 0.75, 1],
      }),
      studioNode('squall', 'PaletteGradient', -520, 400, { angle: 180, repeat: 2.5 }),
      studioNode('cross', 'Blend', -180, -40, { blendMode: 'multiply', amount: 1 }),
      studioNode('spray', 'Smooth', -880, 1040, { response: 1.2 }),
      studioNode('caps', 'TrebleSparks', -520, 1040, { density: 0.55, palette: 'ice' }),
      studioNode('mix', 'Blend', 120, 80, { blendMode: 'screen', amount: 0.45 }),
      studioNode('sat', 'Saturation', 420, 80, { amount: 1.22 }),
      groupOutput('out', 700, 80),
    ],
    [
      edge('in-fft', 'audio', 'out', 'fft', 'audio'),
      edge('in-feat', 'audio', 'out', 'feat', 'audio'),
      edge('e-pal', 'pal', 'palette', 'sea', 'paletteIn'),
      edge('e-bp', 'fft', 'bass', 'pushPulse', 'value'),
      edge('e-bc', 'pushPulse', 'result', 'pushClamp', 'value'),
      edge('e-bm', 'pushClamp', 'result', 'push', 'value'),
      edge('e-sp', 'push', 'result', 'sea', 'speed'),
      edge('e-ws', 'feat', 'loudness', 'windSlow', 'value'),
      edge('e-wc', 'windSlow', 'result', 'windClamp', 'value'),
      edge('e-wm', 'windClamp', 'result', 'wind', 'value'),
      edge('e-wq', 'wind', 'result', 'squall', 'speed'),
      edge('e-gp', 'gale', 'palette', 'squall', 'paletteIn'),
      edge('e-ca', 'sea', 'frame', 'cross', 'a'),
      edge('e-cb', 'squall', 'frame', 'cross', 'b'),
      edge('e-ts', 'fft', 'treble', 'spray', 'value'),
      edge('e-tr', 'spray', 'result', 'caps', 'treble'),
      edge('e-a', 'cross', 'frame', 'mix', 'a'),
      edge('e-b', 'caps', 'frame', 'mix', 'b'),
      edge('e-s', 'mix', 'frame', 'sat', 'frame'),
      edge('e-o', 'sat', 'frame', 'out', 'frame'),
    ],
  ),

  audioPattern(
    'Heartline Tracer',
    [
      audioIn(), fft(), feat(),
      studioNode('pal', 'Poline', -880, -200, {
        anchorA: '#a00828', anchorB: '#ff2a5f', anchorC: '#ffd1a0', points: 6,
      }),
      studioNode('tone', 'Smooth', -880, -40, { response: 1 }),
      studioNode('ink', 'PaletteSampler', -520, -160),
      studioNode('paceSlow', 'Smooth', -880, 460, { response: 1.2 }),
      studioNode('pace', 'MapRange', -520, 460, { inMin: 0, inMax: 0.3, outMin: 0.25, outMax: 0.8, clampOutput: true }),
      studioNode('hit', 'Smooth', -880, 200, { response: 0.08, fall: 0.4 }),
      studioNode('beat', 'MapRange', -520, 200, { inMin: 0.2, inMax: 0.95, outMin: 1.2, outMax: 2.3, clampOutput: true }),
      // Path drew loose dots at 32x32; this pen joins each point to the last,
      // so the whole heart stays drawn.
      studioNode('heart', 'FourierEpicycles', -180, 40, {
        outline: 'heart', showCircles: false, showPen: true, scale: 0.86, persistence: 0.85,
      }),
      groupOutput('out', 160, 40),
    ],
    [
      edge('in-fft', 'audio', 'out', 'fft', 'audio'),
      edge('in-feat', 'audio', 'out', 'feat', 'audio'),
      edge('e-pal', 'pal', 'palette', 'ink', 'paletteIn'),
      edge('e-tn', 'fft', 'mids', 'tone', 'value'),
      edge('e-md', 'tone', 'result', 'ink', 't'),
      edge('e-col', 'ink', 'color', 'heart', 'color'),
      edge('e-ld', 'feat', 'loudness', 'paceSlow', 'value'),
      edge('e-pc', 'paceSlow', 'result', 'pace', 'value'),
      edge('e-sp', 'pace', 'result', 'heart', 'speed'),
      edge('e-bs', 'fft', 'bass', 'hit', 'value'),
      edge('e-ht', 'hit', 'result', 'beat', 'value'),
      edge('e-th', 'beat', 'result', 'heart', 'thickness'),
      edge('e-o', 'heart', 'frame', 'out', 'frame'),
    ],
  ),

  audioPattern(
    'Plasma Beat Lattice',
    [
      audioIn(), perc(), feat(),
      studioNode('pal', 'CustomPalette', -880, -180, {
        colors: ['#7a30ff', '#ff20b0', '#ff40c0', '#5030ff', '#1070ff', '#7a30ff'],
        positions: [0, 0.2, 0.4, 0.6, 0.8, 1],
      }),
      studioNode('slow', 'Smooth', -880, 80, { response: 1.2 }),
      studioNode('flowClamp', 'Clamp', -700, 80, { min: 0.02, max: 0.7 }),
      studioNode('flow', 'MapRange', -520, 80, { inMin: 0.02, inMax: 0.7, outMin: 0.08, outMax: 0.9 }),
      // The whole lattice glides, nearly still when calm and quickly when loud.
      studioNode('glideClamp', 'Clamp', -1120, 320, { min: 0.1, max: 0.75 }),
      studioNode('glide', 'MapRange', -1120, 560, { inMin: 0.1, inMax: 0.75, outMin: 0.015, outMax: 0.45 }),
      studioNode('plasma', 'Plasma', -220, -180, { scale: 0.6 }),
      // Two sets of diagonal bars; whichever is brighter wins, so they cross as a lattice.
      studioNode('rise', 'GradientField', -880, 320, { angle: 45, repeat: 3 }),
      studioNode('lean', 'GradientField', -880, 560, { angle: 135, repeat: 3 }),
      studioNode('riseBars', 'FieldMath', -640, 320, { fieldOp: 'difference', value: 0.5 }),
      studioNode('leanBars', 'FieldMath', -640, 560, { fieldOp: 'difference', value: 0.5 }),
      studioNode('lattice', 'FieldMath', -400, 440, { fieldOp: 'max' }),
      // Deep blue between the bars, which let the plasma through.
      studioNode('glow', 'CustomPalette', -400, 680, {
        colors: ['#0808a4', '#1414b0', '#ffffff', '#ffffff'], positions: [0, 0.35, 0.75, 1],
      }),
      // A kick widens the bars, never enough to close the gaps. In loud music
      // the smoothed kick moves between about 0.35 and 0.67.
      studioNode('kick', 'Smooth', -880, 800, { response: 0.08, fall: 0.3 }),
      studioNode('swellClamp', 'Clamp', -760, 960, { min: 0.4, max: 0.66 }),
      studioNode('swell', 'MapRange', -640, 800, { inMin: 0.4, inMax: 0.66, outMin: 0.2, outMax: 0.06 }),
      studioNode('bars', 'FieldToFrame', -160, 440, { high: 0.5 }),
      studioNode('mix', 'Blend', 120, 40, { blendMode: 'multiply', amount: 1 }),
      groupOutput('out', 400, 40),
    ],
    [
      ...listen.filter((item) => item.id !== 'in-beat' && item.id !== 'in-fft'),
      edge('e-pal', 'pal', 'palette', 'plasma', 'paletteIn'),
      edge('e-sl', 'feat', 'loudness', 'slow', 'value'),
      edge('e-fc', 'slow', 'result', 'flowClamp', 'value'),
      edge('e-fl', 'flowClamp', 'result', 'flow', 'value'),
      edge('e-sp', 'flow', 'result', 'plasma', 'speed'),
      edge('e-gc', 'slow', 'result', 'glideClamp', 'value'),
      edge('e-gl', 'glideClamp', 'result', 'glide', 'value'),
      edge('e-gr', 'glide', 'result', 'rise', 'speed'),
      edge('e-ge', 'glide', 'result', 'lean', 'speed'),
      edge('e-rb', 'rise', 'field', 'riseBars', 'a'),
      edge('e-lb', 'lean', 'field', 'leanBars', 'a'),
      edge('e-la', 'riseBars', 'field', 'lattice', 'a'),
      edge('e-lz', 'leanBars', 'field', 'lattice', 'b'),
      edge('e-ki', 'perc', 'kick', 'kick', 'value'),
      edge('e-sc', 'kick', 'result', 'swellClamp', 'value'),
      edge('e-sw', 'swellClamp', 'result', 'swell', 'value'),
      edge('e-bf', 'lattice', 'field', 'bars', 'field'),
      edge('e-bp', 'glow', 'palette', 'bars', 'paletteIn'),
      edge('e-bl', 'swell', 'result', 'bars', 'low'),
      edge('e-ma', 'plasma', 'frame', 'mix', 'a'),
      edge('e-mb', 'bars', 'frame', 'mix', 'b'),
      edge('e-o', 'mix', 'frame', 'out', 'frame'),
    ],
  ),
]

/**
 * The pattern-node expansion's audio starter: Beat Detect rerolls a 10 PRINT
 * Truchet maze on every beat, bass widens its lines, and Trails softens the
 * cut from one maze to the next. Appended after shelf three by `bundledPatterns.ts`, so every
 * earlier pattern keeps its positional id.
 */
export const PATTERN_EXPANSION_AUDIO_SEEDS: BundledSeed[] = [
  audioPattern(
    'Truchet Beat Maze',
    [
      audioIn(), fft(), beat(),
      studioNode('width', 'MapRange', -880, -160, { inMin: 0, inMax: 1, outMin: 0.08, outMax: 0.22 }),
      studioNode('pal', 'Poline', -880, 400, {
        anchorA: '#030a1a', anchorB: '#00b3ff', anchorC: '#ff4fd8', points: 6,
      }),
      studioNode('maze', 'Truchet', -560, 40, {
        lattice: 'square', motif: 'tenPrint', cells: 5, lineWidth: 0.1, scroll: 0.15, rotation: 0, seed: 12,
      }),
      studioNode('shade', 'FieldToFrame', -260, 40, { brightness: 1 }),
      studioNode('trails', 'Trails', 40, 40, { decay: 0.7 }),
      studioNode('boost', 'Saturation', 340, 40, { amount: 1.525, keepBrightness: true }),
      groupOutput('out', 640, 40),
    ],
    [
      edge('in-fft', 'audio', 'out', 'fft', 'audio'),
      edge('in-beat', 'audio', 'out', 'beat', 'audio'),
      edge('e-bass', 'fft', 'bass', 'width', 'value'),
      edge('e-width', 'width', 'result', 'maze', 'lineWidth'),
      edge('e-reroll', 'beat', 'beat', 'maze', 'reroll'),
      edge('e-field', 'maze', 'field', 'shade', 'field'),
      edge('e-pal', 'pal', 'palette', 'shade', 'paletteIn'),
      edge('e-t', 'shade', 'frame', 'trails', 'frame'),
      edge('e-c', 'trails', 'frame', 'boost', 'frame'),
      edge('e-o', 'boost', 'frame', 'out', 'frame'),
    ],
  ),
]
