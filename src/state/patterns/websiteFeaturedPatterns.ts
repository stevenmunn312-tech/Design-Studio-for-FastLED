import type { StudioEdge, StudioNode } from '../graphStore'
import type { SavedPattern } from './patternLibrary'
import { NODE_LIBRARY } from '../nodeLibrary'
import { drawn } from './patternGraphBuilder'

export interface WebsiteFeaturedPatternAsset {
  slug: string
  summary: string
  moods: string[]
  pattern: SavedPattern
}

type PatternSeed = Omit<SavedPattern, 'id' | 'createdAt'> & {
  slug: string
  summary: string
  moods: string[]
}

type Port = SavedPattern['outputs'][number]

const FRAME_OUTPUT: Port[] = [{ id: 'frame', label: 'Frame', dataType: 'frame' }]

const NODE_DEFS = new Map(NODE_LIBRARY.map((def) => [def.type, def]))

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
  const def = NODE_DEFS.get(nodeType)
  if (!def) throw new Error(`Unknown website pattern node type: ${nodeType}`)
  return {
    id,
    type: 'studioNode',
    position: { x, y },
    data: {
      label: def.label,
      nodeType: def.type,
      category: def.category,
      properties: { ...(def.defaultProperties ?? {}), ...properties },
      inputs: clonePorts(def.inputs),
      outputs: clonePorts(def.outputs),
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

function edge(
  id: string,
  source: string,
  sourceHandle: string,
  target: string,
  targetHandle: string,
  stroke?: string,
): StudioEdge {
  return {
    id,
    source,
    sourceHandle,
    target,
    targetHandle,
    type: 'glowEdge',
    reconnectable: 'target',
    ...(stroke ? { style: { stroke } } : {}),
  } as StudioEdge
}

function asset(
  slug: string,
  name: string,
  summary: string,
  moods: string[],
  nodes: StudioNode[],
  edges: StudioEdge[],
): PatternSeed {
  return {
    slug,
    name,
    summary,
    moods,
    inputs: [],
    outputs: clonePorts(FRAME_OUTPUT),
    subgraph: { nodes, edges },
  }
}

/**
 * The Standard shelf bundles these in this order (`STANDARD_LATE_SEEDS` in
 * `bundledPatterns.ts`) and a bundled id is a pattern's position, so add a
 * new one at the end and never reorder or remove one.
 */
const WEBSITE_PATTERN_SEEDS: PatternSeed[] = [
  asset(
    'stillwater-halo',
    'Stillwater Halo',
    'A ring of moonlight breathes on dark water while glassy ripples roll out beneath it.',
    ['soothing', 'oceanic', 'luxury'],
    [
      // Dark water. The palette closes on itself, so turning it (flow) rolls
      // the ripple crests outward without a seam.
      studioNode('depths', 'CustomPalette', -580, -940, {
        colors: ['#02030f', '#07224a', '#1596a8', '#07224a', '#02030f', '#07224a', '#1596a8', '#02030f'],
        positions: [0, 0.14, 0.25, 0.36, 0.5, 0.64, 0.75, 1],
      }),
      studioNode('tide', 'Wave', -580, -720, { waveform: 'sawtooth', rateUnit: 'Hz', frequency: 0.06, amplitude: -1, offset: 1 }),
      studioNode('flow', 'PaletteTransform', -260, -460),
      studioNode('rings', 'GradientField', -580, -320, { gradientType: 'radial' }),
      studioNode('glassX', 'FieldNoise', -580, 20, { speed: 0.09, scale: 0.2, octaves: 1, seed: 5 }),
      studioNode('glassY', 'FieldNoise', -580, 360, { speed: 0.07, scale: 0.2, octaves: 1, seed: 17 }),
      studioNode('water', 'FieldTransform', -260, -140, { strength: 1.4 }),
      studioNode('ripples', 'FieldToFrame', 60, -100),
      studioNode('breathWave', 'Wave', -1220, 40, { waveform: 'sine', rateUnit: 'Hz', frequency: 0.07 }),
      studioNode('breath', 'MapRange', -900, 40, { outMin: 0.25, outMax: 0.34 }),
      // The halo. Its distance field reads 0 outside the ring, 0.5 on it and up
      // to 1 in the pool inside, and moonlight puts its white at 0.5.
      studioNode('disc', 'ShapeField', -580, 700, { shape: 'ellipse', fieldMode: 'distance', range: 0.2 }),
      studioNode('lens', 'FieldTransform', -260, 260, { strength: 1.4 }),
      studioNode('moonlight', 'CustomPalette', -260, 660, {
        colors: ['#000000', '#0a1a6a', '#35c8e8', '#ffffff', '#ffe2c0', '#0a5a6a', '#031c26'],
        positions: [0, 0.3, 0.44, 0.5, 0.57, 0.7, 1],
      }),
      studioNode('halo', 'FieldToFrame', 60, 180),
      studioNode('glow', 'Blend', 380, 40, { blendMode: 'screen', amount: 1 }),
      groupOutput('out', 700, 40),
    ],
    [
      edge('e1', 'depths', 'palette', 'flow', 'paletteIn', '#ff5cf0'),
      edge('e2', 'tide', 'result', 'flow', 'offset', '#9aa0a6'),
      edge('e3', 'rings', 'field', 'water', 'field'),
      edge('e4', 'glassX', 'field', 'water', 'dx'),
      edge('e5', 'glassY', 'field', 'water', 'dy'),
      edge('e6', 'water', 'field', 'ripples', 'field'),
      edge('e7', 'flow', 'palette', 'ripples', 'paletteIn', '#ff5cf0'),
      edge('e8', 'breathWave', 'result', 'breath', 'value', '#9aa0a6'),
      edge('e9', 'breath', 'result', 'disc', 'size', '#9aa0a6'),
      edge('e10', 'disc', 'field', 'lens', 'field'),
      edge('e11', 'glassX', 'field', 'lens', 'dx'),
      edge('e12', 'glassY', 'field', 'lens', 'dy'),
      edge('e13', 'lens', 'field', 'halo', 'field'),
      edge('e14', 'moonlight', 'palette', 'halo', 'paletteIn', '#ff5cf0'),
      edge('e15', 'ripples', 'frame', 'glow', 'a'),
      edge('e16', 'halo', 'frame', 'glow', 'b'),
      edge('e17', 'glow', 'frame', 'out', 'frame'),
    ],
  ),
  asset(
    'roseglass-quietude',
    'Roseglass Quietude',
    'A dusk-to-coral bloom with slow plasma breathing through polished glass.',
    ['warm', 'ambient', 'romantic'],
    [
      studioNode('backdrop', 'GradientFrame', -760, -80, {
        rA: 18,
        gA: 10,
        bA: 44,
        rB: 255,
        gB: 114,
        bB: 120,
        angle: 90,
      }),
      // Plasma scrolls round its palette; one that does not close on itself
      // drew a hard, jagged edge where its two ends met.
      studioNode('pal', 'CustomPalette', -760, 200, {
        colors: ['#140820', '#5a1840', '#ff7d8f', '#ffd0b1', '#ff7d8f', '#5a1840', '#140820'],
        positions: [0, 1 / 6, 2 / 6, 3 / 6, 4 / 6, 5 / 6, 1],
      }),
      studioNode('plasma', 'Plasma', -420, 200, { speed: 0.2, scale: 0.38 }),
      studioNode('blend', 'Blend', -100, 60, { blendMode: 'screen', amount: 0.6 }),
      studioNode('blur', 'Blur2D', 200, 60, { amount: 0.08 }),
      studioNode('sat', 'Saturation', 480, 60, { amount: 1.42 }),
      groupOutput('out', 760, 60),
    ],
    [
      edge('e1', 'pal', 'palette', 'plasma', 'paletteIn', '#ff5cf0'),
      edge('e2', 'backdrop', 'frame', 'blend', 'a'),
      edge('e3', 'plasma', 'frame', 'blend', 'b'),
      edge('e4', 'blend', 'frame', 'blur', 'frame'),
      edge('e5', 'blur', 'frame', 'sat', 'frame'),
      edge('e6', 'sat', 'frame', 'out', 'frame'),
    ],
  ),
  asset(
    'mosslight-cloister',
    'Mosslight Cloister',
    'Glowing moss traces pointed arches over dark stone, mirrored left and right and always slowly regrowing.',
    ['earthy', 'calm', 'organic'],
    [
      // Noise is scaled per LED, so the scale halves on a panel twice the size
      // and the arches stay as large as they are at 16x16.
      studioNode('grain', 'Constant', -760, 300, { value: 'min(0.25, 4/min_dim)' }),
      // Bright only in one narrow band, so the noise draws lines, not patches.
      studioNode('moss', 'CustomPalette', -760, 20, {
        colors: ['#04140c', '#0c3c14', '#4c9018', '#d0f050', '#2c7018', '#04140c'],
        positions: [0, 0.2, 0.4, 0.6, 0.8, 1],
      }),
      studioNode('noise', 'Noise', -460, 20, { noiseType: 'fbm', speed: 0.5, octaves: 1, palette: 'forest', seed: 812 }),
      studioNode('mirror', 'Mirror', -160, 20, {
        mirrorMode: 'horizontal',
        glow: true,
        glowAmount: 0.18,
      }),
      // The hue leans a few degrees each way. Hue Shift reads degrees, so the
      // 0 to 1 swing is mapped on purpose: wired straight in, Graph Health
      // reads it as a mistake and offers to stretch it across the wheel.
      studioNode('swing', 'Wave', -460, 300, { rateUnit: 'BPM', bpm: 3, unipolar: true }),
      studioNode('lean', 'MapRange', -160, 300, { outMin: -10.8, outMax: 18 }),
      studioNode('shift', 'HueShift', 140, 20),
      studioNode('blur', 'Blur2D', 440, 20, { amount: 0.08 }),
      groupOutput('out', 720, 20),
    ],
    [
      edge('e1', 'grain', 'value', 'noise', 'scale', '#9aa0a6'),
      edge('e3', 'moss', 'palette', 'noise', 'paletteIn', '#ff5cf0'),
      edge('e4', 'noise', 'frame', 'mirror', 'frame'),
      edge('e5', 'mirror', 'frame', 'shift', 'frame'),
      edge('e6', 'swing', 'result', 'lean', 'value', '#9aa0a6'),
      edge('e7', 'shift', 'frame', 'blur', 'frame'),
      edge('e8', 'blur', 'frame', 'out', 'frame'),
      edge('e9', 'lean', 'result', 'shift', 'hueShift', '#9aa0a6'),
    ],
  ),
  asset(
    'paper-lantern-drift',
    'Paper Lantern Drift',
    'Amber paper lanterns drift past in a slow row, each glowing from the middle with plum dusk between them.',
    ['warm', 'zen', 'architectural'],
    // Four lanterns along a string; on a square frame, which is what a ring
    // samples, three spaced round the circle, so none shrinks to a spark.
    ...drawn('Paper Lantern Drift', (b) => {
      b.node('line', 'GradientField', { angle: 70, repeat: 4, speed: 0.03 })
      b.node('hoop', 'GradientField', { gradientType: 'angular', repeat: 3, speed: 0.03 })
      b.node('long', 'Constant', { value: 'min(1, aspect-1)' })
      b.math('row', 'mix', 'hoop', 'line')
      b.wire('long', 'value', 'row', 't')
      b.math('spacing', 'difference', 'row', undefined, { value: 0.5 })
      b.node('breeze', 'FieldNoise', { speed: 0.12, scale: 0.15, octaves: 1, seed: 9 })
      b.node('sway', 'Constant', { value: 'min(6, 0.11*max_dim)' })
      b.node('drift', 'FieldTransform', { edgeMode: 'mirror' }).wire('spacing', 'field', 'drift', 'field').wire('breeze', 'field', 'drift', 'dx').wire('sway', 'value', 'drift', 'strength')
      b.math('dim', 'multiply', 'breeze', undefined, { value: 0.3 })
      b.math('candles', 'subtract', 'drift', 'dim')
      b.stops('paper', ['#1c0a2c', '#1c0a2c', '#7a1808', '#f06c14', '#ffb040', '#fff0c0'], [0, 0.25, 0.42, 0.62, 0.82, 1])
      return b.paint('lanterns', 'candles', 'paper', { high: 0.38 })
    }),
  ),
  asset(
    'moonpool-aviary',
    'Moonpool Aviary',
    'Three coral birds beat their wings across a pale moon that wobbles on a deep blue pool.',
    ['floating', 'dreamy', 'cinematic'],
    ...drawn('Moonpool Aviary', (b) => {
      b.node('ripple', 'FieldNoise', { speed: 0.3, scale: 0.3, octaves: 1, seed: 6 })
      b.node('wobble', 'Constant', { value: 'max(1, 0.09*min_dim)' })
      b.node('round', 'Constant', { value: '0.24*min(1.7, sqrt(max_dim/min_dim))' })
      b.node('disc', 'ShapeField', { fieldMode: 'distance', range: 0.55 }).wire('round', 'value', 'disc', 'size')
      b.node('moon', 'FieldTransform').wire('disc', 'field', 'moon', 'field').wire('ripple', 'field', 'moon', 'dx').wire('wobble', 'value', 'moon', 'strength')
      b.stops('pool', ['#06184c', '#082868', '#1858a8', '#6090d0', '#e8ecd8', '#fff4d0'], [0, 0.22, 0.4, 0.49, 0.54, 1])
      b.paint('water', 'moon', 'pool')
      b.node('span', 'Constant', { value: '0.17*min_dim/w' }).node('pen', 'Constant', { value: 'max(1.3, 0.065*min_dim)' })
      // Two lines from the wing tips to the body. Lines add to what is under
      // them, so the birds are drawn white on black and used as a mask.
      const bird = (id: string, base: string | null, hz: number, phase: number, y: number, beat: number) => {
        b.node(`${id}Flap`, 'Wave', { frequency: beat, phase })
        b.node(`${id}Tip`, 'MapRange', { outMin: y + 0.07, outMax: y - 0.11 }).wire(`${id}Flap`, 'result', `${id}Tip`, 'value')
        b.node(`${id}Fly`, 'Wave', { waveform: 'sawtooth', frequency: hz, phase, unipolar: true })
        b.node(`${id}X`, 'MapRange', { outMin: -0.2, outMax: 1.2 }).wire(`${id}Fly`, 'result', `${id}X`, 'value')
        b.node(`${id}L`, 'Math', { mathOp: 'subtract' }).wire(`${id}X`, 'result', `${id}L`, 'a').wire('span', 'value', `${id}L`, 'b')
        b.node(`${id}R`, 'Math', { mathOp: 'add' }).wire(`${id}X`, 'result', `${id}R`, 'a').wire('span', 'value', `${id}R`, 'b')
        const wing = (line: string, tip: string, under: string | null) => {
          b.node(line, 'Line', { r: 255, g: 255, b: 255, y2: y })
          b.wire(tip, 'result', line, 'x1').wire(`${id}Tip`, 'result', line, 'y1').wire(`${id}X`, 'result', line, 'x2').wire('pen', 'value', line, 'thickness')
          if (under) b.wire(under, 'frame', line, 'base')
        }
        wing(`${id}Left`, `${id}L`, base)
        wing(id, `${id}R`, `${id}Left`)
      }
      bird('lead', null, 0.08, 0, 0.35, 0.8)
      bird('second', 'lead', 0.08, 0.84, 0.62, 0.9)
      bird('third', 'second', 0.1, 0.45, 0.84, 1)
      b.node('plumage', 'SolidColor', { r: 255, g: 60, b: 40 })
      return b.blend('flock', 'water', 'plumage', 'normal', 'third')
    }),
  ),
  asset(
    'quiet-filigree',
    'Quiet Filigree',
    'Layered diagonal ribbons that feel woven, luminous, and almost textile-like.',
    ['elegant', 'woven', 'gallery'],
    [
      // Blue ribbons one way and lilac threads the other, with dark between.
      studioNode('pal', 'CustomPalette', -760, 40, {
        colors: ['#02061c', '#0a2a80', '#2090ff', '#0a2a80', '#02061c', '#02061c'],
        positions: [0, 0.22, 0.4, 0.58, 0.8, 1],
      }),
      studioNode('thread', 'CustomPalette', -760, 460, {
        colors: ['#000000', '#000000', '#a890f0', '#000000', '#000000'],
        positions: [0, 0.22, 0.5, 0.78, 1],
      }),
      studioNode('grad', 'PaletteGradient', -460, 40, {
        angle: 18,
        repeat: 3,
        speed: 0.03,
      }),
      studioNode('weft', 'PaletteGradient', -460, 460, {
        angle: 126,
        repeat: 4,
        speed: 0.03,
      }),
      studioNode('lace', 'Blend', -120, 40, { blendMode: 'screen', amount: 1 }),
      studioNode('sat', 'Saturation', 220, 40, { amount: 1.38 }),
      groupOutput('out', 500, 40),
    ],
    [
      edge('e1', 'pal', 'palette', 'grad', 'paletteIn', '#ff5cf0'),
      edge('e2', 'thread', 'palette', 'weft', 'paletteIn', '#ff5cf0'),
      edge('e3', 'grad', 'frame', 'lace', 'a'),
      edge('e4', 'weft', 'frame', 'lace', 'b'),
      edge('e5', 'lace', 'frame', 'sat', 'frame'),
      edge('e6', 'sat', 'frame', 'out', 'frame'),
    ],
  ),
  asset(
    'tiled-aurora-silk',
    'Tiled Aurora Silk',
    'Aurora green, violet and rose silk folds through a slowly turning hexagonal tiling, lit from within.',
    ['mesmeric', 'silken', 'immersive'],
    [
      // Plasma scrolls round its palette, so this one closes on itself. Three
      // lobes with a trough between each pair keep two colours and a dark in
      // most frames; two lobes left whole frames one colour.
      studioNode('aurora', 'CustomPalette', -260, 40, {
        colors: ['#0a1850', '#3fe8a0', '#0a1850', '#8a3df0', '#0a1850', '#ff5fd0', '#0a1850'],
        positions: [0, 0.167, 0.333, 0.5, 0.667, 0.833, 1],
      }),
      studioNode('silk', 'Plasma', 60, 40, { speed: 0.1, scale: 0.3 }),
      studioNode('tiles', 'TileSymmetry', 380, 40, { group: 'p6m', cells: 1.4, spin: 3 }),
      groupOutput('out', 700, 40),
    ],
    [
      edge('e1', 'aurora', 'palette', 'silk', 'paletteIn', '#ff5cf0'),
      edge('e2', 'silk', 'frame', 'tiles', 'frame'),
      edge('e3', 'tiles', 'frame', 'out', 'frame'),
    ],
  ),
  asset(
    'echo-basin',
    'Echo Basin',
    'A slow current leaves luminous after-images, like ripples remembering where they have been.',
    ['liquid', 'reflective', 'slow-burn'],
    [
      studioNode('pal', 'Poline', -760, 40, {
        anchorA: '#071c2c',
        anchorB: '#40a9cc',
        anchorC: '#c7fff6',
        points: 6,
      }),
      studioNode('flow', 'FlowField', -460, 40, {
        speed: 0.11,
        scale: 0.36,
        count: 30,
        trail: 0.65,
        seed: 244,
      }),
      studioNode('feedback', 'FrameFeedback', -140, 40, {
        delayFrames: 3,
        amount: 0.38,
        fade: 0.06,
        blendMode: 'screen',
        feedbackTransform: 'scale',
        scale: 0.985,
      }),
      studioNode('blur', 'Blur2D', 160, 40, { amount: 0.1 }),
      studioNode('sat', 'Saturation', 440, 40, { amount: 1.18 }),
      groupOutput('out', 720, 40),
    ],
    [
      edge('e1', 'pal', 'palette', 'flow', 'paletteIn', '#ff5cf0'),
      edge('e2', 'flow', 'frame', 'feedback', 'frame'),
      edge('e3', 'feedback', 'frame', 'blur', 'frame'),
      edge('e4', 'blur', 'frame', 'sat', 'frame'),
      edge('e5', 'sat', 'frame', 'out', 'frame'),
    ],
  ),
  asset(
    'veil-of-petals',
    'Veil of Petals',
    'Layered petals unfurl from a glowing heart through rose, blush and peach, never still.',
    ['botanical', 'ornamental', 'soft-focus'],
    [
      // The palette closes on itself; turning it (cycle) sends the bands
      // outward, so the flower keeps unfurling.
      studioNode('rose', 'CustomPalette', -900, -560, {
        colors: ['#3a0838', '#b3175f', '#ff5c9a', '#ffd0de', '#ffb37a', '#e02a7a', '#3a0838'],
        positions: [0, 0.16, 0.34, 0.5, 0.64, 0.82, 1],
      }),
      studioNode('unfurl', 'Wave', -900, -340, { waveform: 'sawtooth', rateUnit: 'Hz', frequency: 0.06 }),
      studioNode('cycle', 'PaletteTransform', -580, -480),
      // Six broad petals: three two-petal roses a sixth of a turn apart. A rose
      // of more petals has thin ones, which read as a star on a small matrix.
      studioNode('petalA', 'ShapeField', -1220, -240, {
        shape: 'rose',
        fieldMode: 'distance',
        petals: 2,
        size: 0.5,
        range: 0.9,
        rotation: 0,
        spin: 4,
      }),
      studioNode('petalB', 'ShapeField', -1220, 320, {
        shape: 'rose',
        fieldMode: 'distance',
        petals: 2,
        size: 0.5,
        range: 0.9,
        rotation: 60,
        spin: 4,
      }),
      studioNode('petalC', 'ShapeField', -900, 60, {
        shape: 'rose',
        fieldMode: 'distance',
        petals: 2,
        size: 0.5,
        range: 0.9,
        rotation: 120,
        spin: 4,
      }),
      studioNode('pair', 'FieldMath', -900, 620, { fieldOp: 'max' }),
      studioNode('bloom', 'FieldMath', -580, -160, { fieldOp: 'max' }),
      studioNode('petals', 'FieldToFrame', -260, -100, { low: 0.1, high: 0.72 }),
      // A heart that stays lit whatever colour the petals are passing through.
      studioNode('core', 'ShapeField', -580, 100, { shape: 'ellipse', fieldMode: 'falloff', size: 0.03, range: 0.24 }),
      studioNode('ember', 'CustomPalette', -580, 660, { colors: ['#fff4c8', '#ff9a3c', '#5a1030', '#000000'], positions: [0, 0.3, 0.65, 1] }),
      studioNode('heart', 'FieldToFrame', -260, 180),
      studioNode('flower', 'Blend', 60, 40, { blendMode: 'screen', amount: 0.85 }),
      studioNode('soften', 'Blur2D', 380, 40, { amount: 0.1 }),
      groupOutput('out', 700, 40),
    ],
    [
      edge('e1', 'rose', 'palette', 'cycle', 'paletteIn', '#ff5cf0'),
      edge('e2', 'unfurl', 'result', 'cycle', 'offset', '#9aa0a6'),
      edge('e3', 'petalA', 'field', 'pair', 'a'),
      edge('e4', 'petalB', 'field', 'pair', 'b'),
      edge('e5', 'pair', 'field', 'bloom', 'a'),
      edge('e6', 'petalC', 'field', 'bloom', 'b'),
      edge('e7', 'bloom', 'field', 'petals', 'field'),
      edge('e8', 'cycle', 'palette', 'petals', 'paletteIn', '#ff5cf0'),
      edge('e9', 'core', 'field', 'heart', 'field'),
      edge('e10', 'ember', 'palette', 'heart', 'paletteIn', '#ff5cf0'),
      edge('e11', 'petals', 'frame', 'flower', 'a'),
      edge('e12', 'heart', 'frame', 'flower', 'b'),
      edge('e13', 'flower', 'frame', 'soften', 'frame'),
      edge('e14', 'soften', 'frame', 'out', 'frame'),
    ],
  ),
  asset(
    'pearl-tissue',
    'Pearl Tissue',
    'Round pearls in blush and cream, rimmed with lilac and teal, slide past each other like living cells.',
    ['organic', 'pearlescent', 'showpiece'],
    // Worley noise is 0 at the middle of each cell. The scale follows the panel,
    // so a pearl stays three or more LEDs wide on the smallest.
    ...drawn('Pearl Tissue', (b) => {
      b.node('grain', 'Constant', { value: 'min(0.6, 0.1 + 8/min_dim)' })
      b.node('cells', 'FieldNoise', { noiseType: 'worley', speed: 0.08, seed: 4 }).wire('grain', 'value', 'cells', 'scale')
      b.stops('nacre', ['#fff8e8', '#ffd0d8', '#c8a0e0', '#58a8b8', '#30285c', '#18142c'], [0, 0.2, 0.42, 0.6, 0.78, 1])
      return b.paint('pearls', 'cells', 'nacre', { low: 0.04, high: 0.85 })
    }),
  ),
]

function materializeWebsitePatternAssets(
  seeds: PatternSeed[],
  createdAtBase: number,
): WebsiteFeaturedPatternAsset[] {
  return seeds.map((entry, index) => {
    const { slug, summary, moods, ...pattern } = entry
    return {
      slug,
      summary,
      moods,
      pattern: {
        ...pattern,
        id: `website-featured-${String(index + 1).padStart(2, '0')}`,
        createdAt: createdAtBase + index,
      },
    }
  })
}

export const WEBSITE_FEATURED_PATTERN_ASSETS = materializeWebsitePatternAssets(
  WEBSITE_PATTERN_SEEDS,
  Date.UTC(2026, 7, 3, 0, 0, 0),
)

export const WEBSITE_FEATURED_PATTERNS: SavedPattern[] = WEBSITE_FEATURED_PATTERN_ASSETS.map(
  ({ pattern }) => pattern,
)
