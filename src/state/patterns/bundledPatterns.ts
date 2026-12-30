import type { StudioEdge, StudioNode } from '../graphStore'
import type { SavedPattern } from './patternLibrary'
import type { PatternFormTag } from './patternTags'
import { NODE_LIBRARY } from '../nodeLibrary'
import { drawn } from './patternGraphBuilder'

// Shelf one — the original curated audio-reactive examples.
import auroraCometFoundry from '../../assets/bundled-patterns/Aurora Comet Foundry.json'
import auroraEchoChoir from '../../assets/bundled-patterns/Aurora Echo Choir.json'
import bassCathedralCollapse from '../../assets/bundled-patterns/Bass Cathedral Collapse.json'
import chromasonicVortex from '../../assets/bundled-patterns/Chromasonic Vortex.json'
import chromaticOrbitReactor from '../../assets/bundled-patterns/Chromatic Orbit Reactor.json'
import colorTrails from '../../assets/bundled-patterns/Color Trails.json'
import glassRainResonator from '../../assets/bundled-patterns/Glass Rain Resonator.json'
import kaleidoBassSingularity from '../../assets/bundled-patterns/Kaleido Bass Singularity.json'
import laserMonsoonParade from '../../assets/bundled-patterns/Laser Monsoon Parade.json'
import mainstageConfettiSingularity from '../../assets/bundled-patterns/Mainstage Confetti Singularity.json'
import morphingNeonRiver from '../../assets/bundled-patterns/Morphing Neon River.json'
import percussionSymphony from '../../assets/bundled-patterns/Percussion Symphony.json'
import polarWaveHaloEngine from '../../assets/bundled-patterns/Polar Wave Halo Engine.json'
import prismStorm from '../../assets/bundled-patterns/Prism Storm.json'
import prismaticWaterfallCathedral from '../../assets/bundled-patterns/Prismatic Waterfall Cathedral.json'
import quadrantPulseObservatory from '../../assets/bundled-patterns/Quadrant Pulse Observatory.json'
import rgbBlobThunderGarden from '../../assets/bundled-patterns/RGB Blob Thunder Garden.json'
import spectralFieldVortex from '../../assets/bundled-patterns/Spectral Field Vortex.json'
import spiralusPercussionShrine from '../../assets/bundled-patterns/Spiralus Percussion Shrine.json'
import tidalGlassMeditation from '../../assets/bundled-patterns/Tidal Glass Meditation.json'

// Shelf two — a second audio-reactive set built on nodes the first shelf
// predates or never used: the wave simulator, the geometry field and formula
// point generators, the 3-D wireframe, reaction-diffusion, Game of Life, and the
// Shape/Array pair driven as live geometry.
import bassFurnace from '../../assets/bundled-patterns/Bass Furnace.json'
import beatTemple from '../../assets/bundled-patterns/Beat Temple.json'
import cellularPercussionGrid from '../../assets/bundled-patterns/Cellular Percussion Grid.json'
import emberMandala from '../../assets/bundled-patterns/Ember Mandala.json'
import fibonacciSpiralDrive from '../../assets/bundled-patterns/Fibonacci Spiral Drive.json'
import goldenRatioCathedral from '../../assets/bundled-patterns/Golden Ratio Cathedral.json'
import harmonicShardArray from '../../assets/bundled-patterns/Harmonic Shard Array.json'
import hyperspaceKick from '../../assets/bundled-patterns/Hyperspace Kick.json'
import kickDrumWavefield from '../../assets/bundled-patterns/Kick Drum Wavefield.json'
import lissajousLattice from '../../assets/bundled-patterns/Lissajous Lattice.json'
import phyllotaxisBloom from '../../assets/bundled-patterns/Phyllotaxis Bloom.json'
import reactionBloom from '../../assets/bundled-patterns/Reaction Bloom.json'
import snareRain from '../../assets/bundled-patterns/Snare Rain.json'
import spectrumCathedral from '../../assets/bundled-patterns/Spectrum Cathedral.json'
import strangeAttractorFog from '../../assets/bundled-patterns/Strange Attractor Fog.json'
import subBassScanline from '../../assets/bundled-patterns/Sub Bass Scanline.json'
import turbulentDeep from '../../assets/bundled-patterns/Turbulent Deep.json'
import ultravioletLavaLamp from '../../assets/bundled-patterns/Ultraviolet Lava Lamp.json'
import velvetInkChoir from '../../assets/bundled-patterns/Velvet Ink Choir.json'
import vocalGravityVeil from '../../assets/bundled-patterns/Vocal Gravity Veil.json'
import wireframeBassCage from '../../assets/bundled-patterns/Wireframe Bass Cage.json'
import { AUDIO_SHELF_THREE_SEEDS, PATTERN_EXPANSION_AUDIO_SEEDS } from './bundledAudioShelf3'
import { AUDIO_STRING_SEEDS, DEMOREEL_SEEDS, STANDARD_STRING_SEEDS } from './bundledStringPatterns'
import { SCENIC_SEEDS } from './bundledScenicPatterns'
import { SAVED_AUDIO_SEEDS } from './bundledSavedAudioPatterns'
import { WEBSITE_FEATURED_PATTERNS } from './websiteFeaturedPatterns'
import { RELEASE_AUDIO_A_SEEDS } from './bundledAudioReleaseA'
import { RELEASE_AUDIO_B_SEEDS } from './bundledAudioReleaseB'
import { AUDIO_PACK_SEEDS } from './bundledAudioPack'
import { withEnergyDynamics } from './energyDynamics'

export const AUDIO_REACTIVE_CATEGORY_ID = 'audio-reactive'
export const STANDARD_CATEGORY_ID = 'standard'

type BundledSeed = Omit<SavedPattern, 'id' | 'createdAt' | 'categoryId' | 'bundled'>

type Port = BundledSeed['outputs'][number]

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
  if (!def) throw new Error(`Unknown bundled pattern node type: ${nodeType}`)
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

function pattern(name: string, nodes: StudioNode[], edges: StudioEdge[]): BundledSeed {
  return {
    name,
    inputs: [],
    outputs: clonePorts(FRAME_OUTPUT),
    subgraph: { nodes, edges },
  }
}

const STANDARD_PATTERN_SEEDS: BundledSeed[] = [
  pattern(
    'Azure Tideglass',
    [
      studioNode('pal', 'Poline', -760, 40, {
        anchorA: '#041b2d',
        anchorB: '#1e6f8f',
        anchorC: '#5fe7ff',
        points: 6,
      }),
      studioNode('base', 'Pacifica', -440, 40, { speed: 0.16, scale: 0.54 }),
      studioNode('blur', 'Blur2D', -140, 40, { amount: 0.08 }),
      studioNode('sat', 'Saturation', 140, 40, { amount: 1.28 }),
      groupOutput('out', 420, 40),
    ],
    [
      edge('e1', 'pal', 'palette', 'base', 'paletteIn', '#ff5cf0'),
      edge('e2', 'base', 'frame', 'blur', 'frame'),
      edge('e3', 'blur', 'frame', 'sat', 'frame'),
      edge('e4', 'sat', 'frame', 'out', 'frame'),
    ],
  ),
  // One slow octave of noise, wide enough to run round a ring as folded bands.
  // The palette holds the dark sky for a quarter of its length, so the green
  // edge always has night beside it.
  pattern(
    'Aurora Veil',
    [
      studioNode('sky', 'CustomPalette', -760, 40, {
        colors: ['#04081c', '#04081c', '#5020b8', '#109878', '#40f0a0', '#c0ffd8', '#0c5868', '#04081c'],
        positions: [0, 0.26, 0.37, 0.46, 0.55, 0.61, 0.68, 0.8],
      }),
      studioNode('base', 'Noise', -440, 40, { noiseType: 'fbm', speed: 0.4, scale: 0.09, octaves: 1, palette: 'forest', seed: 312 }),
      studioNode('blur', 'Blur2D', -140, 40, { amount: 0.12 }),
      groupOutput('out', 140, 40),
    ],
    [
      edge('e1', 'sky', 'palette', 'base', 'paletteIn', '#ff5cf0'),
      edge('e2', 'base', 'frame', 'blur', 'frame'),
      edge('e3', 'blur', 'frame', 'out', 'frame'),
    ],
  ),
  pattern(
    'Opaline Plasma',
    [
      studioNode('pal', 'Poline', -760, 40, {
        anchorA: '#1b1737',
        anchorB: '#2bc9cb',
        anchorC: '#ffd5a8',
        points: 7,
      }),
      studioNode('base', 'Plasma', -440, 40, { speed: 0.18 }),
      studioNode('blur', 'Blur2D', -140, 40, { amount: 0.1 }),
      studioNode('sat', 'Saturation', 140, 40, { amount: 0.84 }),
      groupOutput('out', 420, 40),
    ],
    [
      edge('e1', 'pal', 'palette', 'base', 'paletteIn', '#ff5cf0'),
      edge('e2', 'base', 'frame', 'blur', 'frame'),
      edge('e3', 'blur', 'frame', 'sat', 'frame'),
      edge('e4', 'sat', 'frame', 'out', 'frame'),
    ],
  ),
  pattern(
    'Kaleido Reef',
    [
      studioNode('pal', 'Poline', -760, 40, {
        anchorA: '#05111f',
        anchorB: '#136f7d',
        anchorC: '#9ff7f7',
        points: 6,
      }),
      studioNode('base', 'Pacifica', -460, 40, { speed: 0.22, scale: 0.68 }),
      studioNode('kale', 'Mirror', -160, 40, { mirrorMode: 'radial', segments: 6 }),
      studioNode('blur', 'Blur2D', 120, 40, { amount: 0.06 }),
      studioNode('sat', 'Saturation', 400, 40, { amount: 1.65 }),
      groupOutput('out', 680, 40),
    ],
    [
      edge('e1', 'pal', 'palette', 'base', 'paletteIn', '#ff5cf0'),
      edge('e2', 'base', 'frame', 'kale', 'frame'),
      edge('e3', 'kale', 'frame', 'blur', 'frame'),
      edge('e4', 'blur', 'frame', 'sat', 'frame'),
      edge('e5', 'sat', 'frame', 'out', 'frame'),
    ],
  ),
  pattern(
    'Velvet Prism',
    [
      studioNode('base', 'Pride2015', -480, 40, { speed: 0.12, scale: 0.32 }),
      studioNode('mirror', 'Mirror', -180, 40, { mirrorMode: 'vertical', glow: false }),
      studioNode('blur', 'Blur2D', 100, 40, { amount: 0.09 }),
      groupOutput('out', 380, 40),
    ],
    [
      edge('e1', 'base', 'frame', 'mirror', 'frame'),
      edge('e2', 'mirror', 'frame', 'blur', 'frame'),
      edge('e3', 'blur', 'frame', 'out', 'frame'),
    ],
  ),
  pattern(
    'Moonlit Lanterns',
    [
      studioNode('ocean', 'PaletteSelector', -1040, -60, { palette: 'ocean' }),
      studioNode('cloud', 'PaletteSelector', -1040, 180, { palette: 'cloud' }),
      studioNode('mix', 'PaletteBlend', -760, 60, { amount: 0.35 }),
      studioNode('base', 'Pacifica', -460, -20, { speed: 0.15, scale: 0.5 }),
      studioNode('twinkle', 'TwinkleFox', -460, 180, { speed: 0.14, density: 0.62, seed: 144 }),
      studioNode('soften', 'Blur2D', -160, 180, { amount: 0.18 }),
      studioNode('blend', 'Blend', 140, 60, { blendMode: 'screen', amount: 0.2 }),
      studioNode('sat', 'Saturation', 440, 60, { amount: 1.7 }),
      groupOutput('out', 720, 60),
    ],
    [
      edge('e1', 'ocean', 'palette', 'mix', 'paletteA', '#ff5cf0'),
      edge('e2', 'cloud', 'palette', 'mix', 'paletteB', '#ff5cf0'),
      edge('e3', 'mix', 'palette', 'base', 'paletteIn', '#ff5cf0'),
      edge('e4', 'mix', 'palette', 'twinkle', 'paletteIn', '#ff5cf0'),
      edge('e5', 'twinkle', 'frame', 'soften', 'frame'),
      edge('e6', 'base', 'frame', 'blend', 'a'),
      edge('e7', 'soften', 'frame', 'blend', 'b'),
      edge('e8', 'blend', 'frame', 'sat', 'frame'),
      edge('e9', 'sat', 'frame', 'out', 'frame'),
    ],
  ),
  // Tall trunks at both sides and in the middle, leaves that hang lower on each
  // trunk so the two bays close in points, and soft shafts of sun that slant
  // down behind the trunks and travel across.
  pattern(
    'Forest Cathedral',
    ...drawn('Forest Cathedral', (b) => {
      b.node('height', 'GradientField', { angle: 90 }).node('bays', 'GradientField', { angle: 0, repeat: 2 })
      // 0 in the middle of a bay, 0.5 in the middle of a trunk.
      b.math('piers', 'difference', 'bays', undefined, { value: 0.5 })
      b.node('shaft', 'GradientField', { angle: 40, repeat: 2, speed: 0.05 })
      b.math('beams', 'difference', 'shaft', undefined, { value: 0.5 })
      b.levels('ray', 'beams', 0, 0.38, { invert: true })
      b.math('fade', 'multiply', 'height', undefined, { value: 0.3 })
      b.math('fall', 'subtract', 'ray', 'fade')
      b.stops('sun', ['#083c20', '#1a6028', '#7c9c34', '#f0cc60', '#fff4c0'], [0, 0.2, 0.45, 0.75, 1])
      b.paint('glade', 'fall', 'sun')
      b.stops('bark', ['#1c0c04', '#1c0c04', '#40200c', '#7c4820'], [0, 0.55, 0.67, 1])
      b.paint('trunks', 'piers', 'bark', { high: 0.5 })
      b.stops('trunkCut', ['#000000', '#000000', '#ffffff', '#ffffff'], [0, 0.55, 0.67, 1])
      b.paint('trunkMask', 'piers', 'trunkCut', { high: 0.5 })
      b.blend('wood', 'glade', 'trunks', 'normal', 'trunkMask')
      b.math('bough', 'multiply', 'piers', undefined, { value: 0.5 })
      b.math('spring', 'subtract', 'height', 'bough')
      b.levels('over', 'spring', 0.06, 0.16, { invert: true })
      b.stops('leafCut', ['#000000', '#ffffff'])
      b.paint('leafMask', 'over', 'leafCut')
      b.node('rustle', 'FieldNoise', { speed: 0.4, scale: 0.6, octaves: 1, seed: 7 })
      b.stops('canopy', ['#0c3c0c', '#2c8c1c', '#80d840'])
      b.paint('leaves', 'rustle', 'canopy', { low: 0.25, high: 0.8 })
      return b.blend('forest', 'wood', 'leaves', 'normal', 'leafMask')
    }),
  ),
  // Three petals wound into a spiral: the radial mix leans each petal over,
  // and the scroll with the spin keeps the flower opening outwards.
  // `repeat` times one minus `radialMix` must be whole, or a seam shows at the left.
  pattern(
    'Spiral Bloom',
    ...drawn('Spiral Bloom', (b) => {
      b.stops('petals', ['#1c0638', '#7024d0', '#f048b0', '#ffb8d0', '#ffe8b0', '#e03c98', '#1c0638'], [0, 0.2, 0.45, 0.6, 0.68, 0.84, 1])
      b.node('swirl', 'PolarGradient', { repeat: 5, radialMix: 0.4, spin: 0.05, radialScroll: -0.05 })
      b.wire('petals', 'palette', 'swirl', 'paletteIn')
      return 'swirl'
    }),
  ),
  // Three particles cross a dark mist, each on a new line every pass, and leave
  // a vapour track that thins out over a second or two.
  pattern(
    'Cloud Chamber',
    ...drawn('Cloud Chamber', (b) => {
      b.node('fog', 'FieldNoise', { speed: 0.35, scale: 0.32, octaves: 1, seed: 9 })
      b.stops('mist', ['#040a1c', '#0c2444', '#285078', '#6488b0'], [0, 0.35, 0.7, 1])
      b.paint('cloud', 'fog', 'mist', { low: 0.25, high: 0.8 })
      // A track two or more LEDs wide, down to a panel eight LEDs high.
      b.node('dot', 'Constant', { value: 'max(1.4, min_dim/16)' })
      // `run` is how far past the far edge a pass goes, which is the wait before the next.
      const particle = (id: string, base: string | null, hz: number, phase: number, along: 'cx' | 'cy', run: [number, number], seed: number, fill: string) => {
        b.node(`${id}Clock`, 'Wave', { waveform: 'sawtooth', frequency: hz, phase, unipolar: true })
        b.node(`${id}Go`, 'MapRange', { outMin: run[0], outMax: run[1] }).wire(`${id}Clock`, 'result', `${id}Go`, 'value')
        b.node(`${id}Aim`, 'NoiseSignal', { speed: 0.02, min: -0.3, max: 1.3, seed })
        b.node(`${id}Slant`, 'MapRange', { outMax: 0.5 }).wire(`${id}Clock`, 'result', `${id}Slant`, 'value').wire(`${id}Aim`, 'value', `${id}Slant`, 'outMin')
        b.node(id, 'Shape', { shape: 'ellipse', scaleWithMatrix: false, thickness: 0, fill }).wire('dot', 'value', id, 'size')
        b.wire(`${id}Go`, 'result', id, along).wire(`${id}Slant`, 'result', id, along === 'cx' ? 'cy' : 'cx')
        if (base) b.wire(base, 'frame', id, 'base')
      }
      particle('alpha', null, 0.21, 0, 'cx', [0, 1.6], 3, '#ffffff')
      particle('beta', 'alpha', 0.17, 0.4, 'cy', [0, 1.6], 14, '#b0f0ff')
      particle('muon', 'beta', 0.25, 0.7, 'cx', [1, -0.6], 41, '#ffd8a0')
      b.node('vapour', 'Trails', { decay: 0.25 }).wire('muon', 'frame', 'vapour', 'frame')
      return b.blend('chamber', 'cloud', 'vapour', 'screen')
    }),
  ),
  pattern(
    'Sunset Silk',
    [
      studioNode('backdrop', 'GradientFrame', -760, -80, {
        rA: 10,
        gA: 22,
        bA: 88,
        rB: 255,
        gB: 78,
        bB: 116,
        angle: 90,
      }),
      // The folds slide round their palette, so it closes on itself. Its two
      // bright folds, coral and gold, have dark plum between them.
      studioNode('pal', 'CustomPalette', -1080, 200, {
        colors: ['#0c0828', '#7a2850', '#ff8c6b', '#50204c', '#ffb64f', '#50204c', '#0c0828'],
        positions: [0, 1 / 6, 2 / 6, 3 / 6, 4 / 6, 5 / 6, 1],
      }),
      studioNode('folds', 'PaletteGradient', -760, 200, { angle: 62, repeat: 1, speed: 0.03 }),
      // A slow swirl bends the straight folds, so the cloth hangs and sways.
      studioNode('drape', 'FrameWarp', -420, 200, { strength: 2.5, motion: 'swirl', motionSpeed: 0.12 }),
      studioNode('blend', 'Blend', -100, 60, { blendMode: 'screen', amount: 0.6 }),
      studioNode('blur', 'Blur2D', 200, 60, { amount: 0.08 }),
      studioNode('sat', 'Saturation', 480, 60, { amount: 1.8 }),
      groupOutput('out', 760, 60),
    ],
    [
      edge('e1', 'pal', 'palette', 'folds', 'paletteIn', '#ff5cf0'),
      edge('e2', 'backdrop', 'frame', 'blend', 'a'),
      edge('e3', 'drape', 'frame', 'blend', 'b'),
      edge('e4', 'blend', 'frame', 'blur', 'frame'),
      edge('e5', 'blur', 'frame', 'sat', 'frame'),
      edge('e6', 'sat', 'frame', 'out', 'frame'),
      edge('e7', 'folds', 'frame', 'drape', 'frame'),
    ],
  ),
  // Blue threads one way and gold the other. The mask is a checker, so each
  // thread passes over one neighbour and under the next.
  pattern(
    'Celestial Weave',
    ...drawn('Celestial Weave', (b) => {
      b.stops('blue', ['#0c0e48', '#3848e8', '#b8d0ff', '#3848e8', '#0c0e48'])
      b.node('warp', 'PaletteGradient', { angle: 45, repeat: 4 }).wire('blue', 'palette', 'warp', 'paletteIn')
      b.stops('gold', ['#240a34', '#c88028', '#fff4c0', '#c88028', '#240a34'])
      b.node('weft', 'PaletteGradient', { angle: 135, repeat: 4 }).wire('gold', 'palette', 'weft', 'paletteIn')
      b.node('across', 'GradientField', { angle: 45, repeat: 2 }).node('down', 'GradientField', { angle: 135, repeat: 2 })
      b.levels('odd', 'across', 0, 1, { steps: 2 })
      b.levels('even', 'down', 0, 1, { steps: 2 })
      b.math('over', 'difference', 'odd', 'even')
      b.stops('cut', ['#000000', '#ffffff'])
      b.paint('crossing', 'over', 'cut')
      b.blend('cloth', 'warp', 'weft', 'normal', 'crossing')
      b.stops('glow', ['#ffffff', '#ffffff', '#707090', '#585878', '#707090', '#ffffff'], [0, 0.15, 0.4, 0.55, 0.75, 1])
      b.node('starlight', 'PaletteGradient', { angle: 160, repeat: 1, speed: 0.06 }).wire('glow', 'palette', 'starlight', 'paletteIn')
      return b.blend('weave', 'cloth', 'starlight', 'multiply')
    }),
  ),
  pattern(
    'Silver Shoal',
    [
      studioNode('pal', 'Poline', -760, 40, {
        anchorA: '#071b2c',
        anchorB: '#3ba7d8',
        anchorC: '#6fffe9',
        points: 6,
      }),
      studioNode('flow', 'FlowField', -460, 40, {
        speed: 0.18,
        scale: 0.48,
        count: 42,
        trail: 0.62,
        seed: 522,
      }),
      studioNode('blur', 'Blur2D', -140, 40, { amount: 0.08 }),
      studioNode('sat', 'Saturation', 140, 40, { amount: 1.45 }),
      groupOutput('out', 420, 40),
    ],
    [
      edge('e1', 'pal', 'palette', 'flow', 'paletteIn', '#ff5cf0'),
      edge('e2', 'flow', 'frame', 'blur', 'frame'),
      edge('e3', 'blur', 'frame', 'sat', 'frame'),
      edge('e4', 'sat', 'frame', 'out', 'frame'),
    ],
  ),
  pattern(
    'Amber Vapor',
    [
      studioNode('pal', 'Poline', -760, 40, {
        anchorA: '#22112e',
        anchorB: '#d86a4d',
        anchorC: '#ffc14f',
        points: 6,
      }),
      studioNode('blobs', 'Blobs', -460, 40, {
        speed: 0.16,
        size: 0.58,
        count: 4,
      }),
      studioNode('mirror', 'Mirror', -140, 40, {
        mirrorMode: 'vertical',
        glow: true,
        glowAmount: 0.14,
      }),
      studioNode('kale', 'Mirror', 160, 40, { mirrorMode: 'radial', segments: 5 }),
      studioNode('blur', 'Blur2D', 460, 40, { amount: 0.12 }),
      studioNode('sat', 'Saturation', 740, 40, { amount: 1.5 }),
      groupOutput('out', 1020, 40),
    ],
    [
      edge('e1', 'pal', 'palette', 'blobs', 'paletteIn', '#ff5cf0'),
      edge('e2', 'blobs', 'frame', 'mirror', 'frame'),
      edge('e3', 'mirror', 'frame', 'kale', 'frame'),
      edge('e4', 'kale', 'frame', 'blur', 'frame'),
      edge('e5', 'blur', 'frame', 'sat', 'frame'),
      edge('e6', 'sat', 'frame', 'out', 'frame'),
    ],
  ),
  // Teal swell lapping up and down with five lamps reflected round it. The same
  // ripple bends both, so the reflections shiver with the water.
  pattern(
    'Quiet Harbor',
    ...drawn('Quiet Harbor', (b) => {
      b.node('lap', 'GradientField', { angle: 90, repeat: 2, speed: 0.04 })
      b.math('wave', 'difference', 'lap', undefined, { value: 0.5 })
      b.node('ripple', 'FieldNoise', { speed: 0.4, scale: 0.3, octaves: 1, seed: 8 })
      b.node('swell', 'FieldTransform', { strength: 3, edgeMode: 'mirror' }).wire('wave', 'field', 'swell', 'field').wire('ripple', 'field', 'swell', 'dy')
      b.stops('tide', ['#021034', '#053a74', '#0c78a4', '#60c8c8'], [0, 0.5, 0.8, 1])
      b.paint('water', 'swell', 'tide', { high: 0.5 })
      b.node('quay', 'GradientField', { gradientType: 'angular', repeat: 5, angle: 20 })
      b.node('glint', 'FieldTransform', { strength: 4, sampling: 'nearest' }).wire('quay', 'field', 'glint', 'field').wire('ripple', 'field', 'glint', 'dx').wire('ripple', 'field', 'glint', 'dy')
      b.math('spot', 'difference', 'glint', undefined, { value: 0.5 })
      b.stops('lamps', ['#ffb848', '#d06810', '#301404', '#000000', '#000000'], [0, 0.18, 0.34, 0.48, 1])
      b.paint('lights', 'spot', 'lamps', { high: 0.5 })
      return b.blend('harbor', 'water', 'lights', 'screen')
    }),
  ),
  pattern(
    'Lantern Orbit',
    [
      studioNode('pal', 'Poline', -760, 40, {
        anchorA: '#1e103a',
        anchorB: '#ff9e45',
        anchorC: '#ffd85a',
        points: 6,
      }),
      studioNode('scan', 'Scanner', -460, 40, {
        speed: 0.12,
        width: 3,
        trail: 0.79,
        axis: 'horizontal',
      }),
      studioNode('array', 'Array', -120, 40, {
        count: 8,
        offsetX: 1.5,
        offsetY: 0,
        angle: 45,
        scale: 0.88,
        falloff: 0.8,
        blendMode: 'lighten',
      }),
      studioNode('blur', 'Blur2D', 220, 40, { amount: 0.16 }),
      studioNode('sat', 'Saturation', 500, 40, { amount: 1.45 }),
      groupOutput('out', 780, 40),
    ],
    [
      edge('e1', 'pal', 'palette', 'scan', 'paletteIn', '#ff5cf0'),
      edge('e2', 'scan', 'frame', 'array', 'frame'),
      edge('e3', 'array', 'frame', 'blur', 'frame'),
      edge('e4', 'blur', 'frame', 'sat', 'frame'),
      edge('e5', 'sat', 'frame', 'out', 'frame'),
    ],
  ),
  // Four green threads and three violet ones turn against each other, passing
  // through one another as a shuttle passes the warp.
  pattern(
    'Boreal Loom',
    ...drawn('Boreal Loom', (b) => {
      b.stops('green', ['#001a14', '#00c878', '#a0ffd0', '#00c878', '#001a14', '#001a14'], [0, 0.15, 0.25, 0.35, 0.5, 1])
      b.node('warp', 'PolarGradient', { repeat: 4, spin: 0.035 }).wire('green', 'palette', 'warp', 'paletteIn')
      b.stops('violet', ['#0c0430', '#6020e0', '#e070ff', '#6020e0', '#0c0430', '#0c0430'], [0, 0.15, 0.25, 0.35, 0.5, 1])
      b.node('weft', 'PolarGradient', { repeat: 3, spin: -0.05 }).wire('violet', 'palette', 'weft', 'paletteIn')
      return b.blend('loom', 'warp', 'weft', 'lighten')
    }),
  ),
  // Five blossom petals fall at their own pace, rocking from side to side and
  // tipping as they go.
  pattern(
    'Petal Drift',
    ...drawn('Petal Drift', (b) => {
      b.node('dusk', 'GradientFrame', { rA: 34, gA: 6, bA: 56, rB: 104, gB: 18, bB: 84, angle: 90 })
      b.node('size', 'Constant', { value: 'max(1.4, 0.115*min_dim)' })
      const petal = (id: string, base: string, hz: number, phase: number, x: number, sway: number, turn: number, fill: string) => {
        b.node(`${id}Fall`, 'Wave', { waveform: 'sawtooth', frequency: hz, phase, unipolar: true })
        b.node(`${id}Rock`, 'Wave', { frequency: hz * 2.3, phase })
        b.node(`${id}X`, 'MapRange', { inMin: -1, outMin: x - sway, outMax: x + sway }).wire(`${id}Rock`, 'result', `${id}X`, 'value')
        b.node(`${id}Turn`, 'MapRange', { inMin: -1, outMin: turn - 75, outMax: turn + 75 }).wire(`${id}Rock`, 'result', `${id}Turn`, 'value')
        b.node(id, 'Shape', { shape: 'ellipse', scaleWithMatrix: false, aspect: 1.8, thickness: 0, fill })
        b.wire('size', 'value', id, 'size').wire(base, 'frame', id, 'base').wire(`${id}Fall`, 'result', id, 'cy')
        b.wire(`${id}X`, 'result', id, 'cx').wire(`${id}Turn`, 'result', id, 'rotation')
      }
      petal('one', 'dusk', 0.08, 0, 0.28, 0.12, 20, '#ff6aa8')
      petal('two', 'one', 0.072, 0.6, 0.7, 0.12, -30, '#ffb0cc')
      petal('three', 'two', 0.085, 0.4, 0.5, 0.14, 60, '#f04890')
      petal('four', 'three', 0.076, 0.2, 0.82, 0.1, 0, '#ff8cb8')
      petal('five', 'four', 0.068, 0.8, 0.16, 0.1, -60, '#ffd0dc')
      b.node('soft', 'Blur2D', { amount: 0.12 }).wire('five', 'frame', 'soft', 'frame')
      return 'soft'
    }),
  ),
  // Diamond panes in black lead. Two stepped diagonals give every pane one
  // level, so it takes one colour, and the jewels move round once in 33 s.
  pattern(
    'Cathedral Glass',
    ...drawn('Cathedral Glass', (b) => {
      b.node('rise', 'GradientField', { angle: 45 }).node('fall', 'GradientField', { angle: 135 })
      b.levels('row', 'rise', 0, 1, { steps: 5 })
      b.levels('column', 'fall', 0, 1, { steps: 5 })
      b.math('pane', 'mix', 'row', 'column', { t: 0.36 })
      // Neighbours in this order mix to a clean colour, so no pane turns grey.
      b.stops('jewels', ['#f01020', '#ffc010', '#10b840', '#1838f8', '#f01020', '#ffc010', '#10b840', '#f01020'])
      b.paint('glass', 'pane', b.turning('daylight', 'jewels', 100 / 3))
      b.node('riseBars', 'GradientField', { angle: 45, repeat: 4 }).node('fallBars', 'GradientField', { angle: 135, repeat: 4 })
      b.math('riseLead', 'difference', 'riseBars', undefined, { value: 0.5 })
      b.math('fallLead', 'difference', 'fallBars', undefined, { value: 0.5 })
      b.math('lead', 'min', 'riseLead', 'fallLead')
      b.stops('came', ['#06060e', '#ffffff'])
      b.paint('leading', 'lead', 'came', { low: 0.02, high: 0.15 })
      return b.blend('window', 'glass', 'leading', 'multiply')
    }),
  ),
  // Ink dropped in water: distance from the centre roughened by noise, with the
  // palette running outwards through it. The grain follows the panel size.
  pattern(
    'Ink Bloom',
    ...drawn('Ink Bloom', (b) => {
      b.node('drop', 'GradientField', { gradientType: 'radial' })
      b.node('grain', 'Constant', { value: 'min(1, 0.12 + 7/min_dim)' })
      b.node('plume', 'FieldNoise', { speed: 0.14, octaves: 3, seed: 5 }).wire('grain', 'value', 'plume', 'scale')
      b.levels('fingers', 'plume', 0.2, 0.8)
      b.math('ink', 'mix', 'drop', 'fingers', { t: 0.4 })
      b.stops('water', ['#04042a', '#1c0c80', '#7828ff', '#c060ff', '#00c0d0', '#065878', '#04042a'], [0, 0.16, 0.34, 0.42, 0.56, 0.72, 0.9])
      b.node('clock', 'Wave', { waveform: 'sawtooth', frequency: 0.07, amplitude: -1, offset: 1 })
      b.node('spread', 'PaletteTransform').wire('water', 'palette', 'spread', 'paletteIn').wire('clock', 'result', 'spread', 'offset')
      return b.paint('bloom', 'ink', 'spread', { low: 0.1, high: 0.75 })
    }),
  ),
  pattern(
    'Starlace Canopy',
    [
      studioNode('pal', 'Poline', -1040, 220, {
        anchorA: '#0d1535',
        anchorB: '#4b77ff',
        anchorC: '#ff66c7',
        points: 6,
      }),
      studioNode('grad', 'PaletteGradient', -1040, -80, {
        angle: 325,
        repeat: 2,
        speed: 0.04,
      }),
      studioNode('twinkle', 'TwinkleFox', -660, 220, {
        speed: 0.16,
        density: 0.68,
        seed: 844,
      }),
      studioNode('blend', 'Blend', -340, 80, { blendMode: 'screen', amount: 0.18 }),
      studioNode('blur', 'Blur2D', -20, 80, { amount: 0.14 }),
      studioNode('sat', 'Saturation', 260, 80, { amount: 1.55 }),
      groupOutput('out', 540, 80),
    ],
    [
      edge('e1', 'pal', 'palette', 'grad', 'paletteIn', '#ff5cf0'),
      edge('e2', 'pal', 'palette', 'twinkle', 'paletteIn', '#ff5cf0'),
      edge('e3', 'grad', 'frame', 'blend', 'a'),
      edge('e4', 'twinkle', 'frame', 'blend', 'b'),
      edge('e5', 'blend', 'frame', 'blur', 'frame'),
      edge('e6', 'blur', 'frame', 'sat', 'frame'),
      edge('e7', 'sat', 'frame', 'out', 'frame'),
    ],
  ),
  // Pattern-node expansion starters, appended so every earlier pattern keeps
  // its positional `bundled-standard-NN` id. See
  // docs/design/pattern-nodes.md, Phase 7.
  pattern(
    'Breathing Rosette',
    [
      studioNode('time', 'TimeNode', -1320, 120),
      studioNode('rate', 'Math', -1060, 120, { mathOp: 'multiply', b: 0.12 }),
      studioNode('breath', 'Function', -800, 120, { fn: 'sin' }),
      studioNode('depth', 'MapRange', -540, 120, { inMin: -1, inMax: 1, outMin: -0.42, outMax: 0.42 }),
      studioNode('pal', 'Poline', -540, -160, {
        anchorA: '#08061c',
        anchorB: '#7a3cff',
        anchorC: '#ffd27a',
        points: 6,
      }),
      studioNode('slices', 'SliceTiling', -260, 40, {
        lattice: 'hex', depth: 2, symmetry: 'dihedral', preset: 'pinwheel',
        cells: 1, spin: 8, morph: 0.3, edge: 0.05, seed: 7,
      }),
      studioNode('shade', 'FieldToFrame', 20, 40, { brightness: 1 }),
      studioNode('blur', 'Blur2D', 300, 40, { amount: 0.05 }),
      groupOutput('out', 580, 40),
    ],
    [
      edge('e1', 'time', 'time', 'rate', 'a'),
      edge('e2', 'rate', 'result', 'breath', 'x'),
      edge('e3', 'breath', 'result', 'depth', 'value'),
      edge('e4', 'depth', 'result', 'slices', 'warp'),
      edge('e5', 'slices', 'field', 'shade', 'field'),
      edge('e6', 'pal', 'palette', 'shade', 'paletteIn', '#ff5cf0'),
      edge('e7', 'shade', 'frame', 'blur', 'frame'),
      edge('e8', 'blur', 'frame', 'out', 'frame'),
    ],
  ),
  pattern(
    'Liquid Mirage',
    [
      studioNode('base', 'Noise', -760, 40, { noiseType: 'worley', speed: 0.3, scale: 0.4, palette: 'synthwave' }),
      studioNode('dx', 'FieldNoise', -760, 260, { speed: 0.12, scale: 0.05, octaves: 1, seed: 11 }),
      studioNode('dy', 'FieldNoise', -760, 460, { speed: 0.1, scale: 0.05, octaves: 1, seed: 29 }),
      studioNode('warp', 'FrameWarp', -440, 140, {
        strength: 4, edgeMode: 'wrap', sampling: 'bilinear',
      }),
      studioNode('feedback', 'FrameFeedback', -140, 140, { delayFrames: 2, fade: 0.08, amount: 0.6, blendMode: 'normal' }),
      studioNode('sat', 'Saturation', 140, 140, { amount: 1.1 }),
      groupOutput('out', 420, 140),
    ],
    [
      edge('e1', 'base', 'frame', 'warp', 'frame'),
      edge('e2', 'dx', 'field', 'warp', 'dx'),
      edge('e3', 'dy', 'field', 'warp', 'dy'),
      edge('e4', 'warp', 'frame', 'feedback', 'frame'),
      edge('e5', 'feedback', 'frame', 'sat', 'frame'),
      edge('e6', 'sat', 'frame', 'out', 'frame'),
    ],
  ),
]

/**
 * Standard patterns added after the string recipes shipped: the website's ten
 * featured patterns, read from their own module so the site and the shelf
 * show one graph, then Opaline Sunset. They follow the string seeds for the
 * same reason the late audio seeds follow theirs: a `bundled-standard-NN` id
 * is a pattern's position, so nothing is ever interleaved.
 */
const STANDARD_LATE_SEEDS: BundledSeed[] = [
  ...WEBSITE_FEATURED_PATTERNS.map(({ name, inputs, outputs, subgraph }) => ({ name, inputs, outputs, subgraph })),
  pattern(
    'Opaline Sunset',
    [
      // Sky above the horizon, sea below it, read top to bottom.
      studioNode('sky', 'CustomPalette', -580, -400, {
        colors: ['#0a0530', '#3a1466', '#a5236f', '#f0562e', '#ffc24d', '#7a2a3a', '#2a0d3f', '#060218'],
        positions: [0, 0.2, 0.4, 0.54, 0.635, 0.66, 0.8, 1],
      }),
      studioNode('height', 'GradientField', -1540, -160, { angle: 90 }),
      studioNode('drift', 'FieldNoise', -1860, -80, { speed: 0.06, scale: 0.16, octaves: 1, seed: 7 }),
      studioNode('haze', 'FieldTransform', -580, -180, { strength: 1.3 }),
      studioNode('scene', 'FieldToFrame', -260, -220),
      // The sun, cut off at the horizon.
      studioNode('sunGlow', 'ShapeField', -1220, -520, { fieldMode: 'falloff', cy: 0.6, size: 0.1, range: 0.2 }),
      studioNode('above', 'FieldLevels', -1220, 40, { low: 0.62, high: 0.66, invert: true }),
      studioNode('sun', 'FieldMath', -900, -80, { fieldOp: 'subtract' }),
      // Its path on the water: ripple lines rolling in. A repeated gradient
      // has a hard edge where it wraps, and thresholding that switched whole
      // rows at once, so it is folded about its middle first: each line is
      // a crest with two soft sides. The drift then breaks the lines up.
      studioNode('roll', 'Wave', -2500, 40, { frequency: 0.02, unipolar: false, waveform: 'sawtooth' }),
      studioNode('swell', 'GradientField', -2180, 40, { angle: 90, repeat: 5 }),
      studioNode('crest', 'FieldMath', -1860, 260, { fieldOp: 'difference', value: 0.5 }),
      studioNode('chop', 'FieldTransform', -1540, 180, { strength: 1.6 }),
      studioNode('glints', 'FieldLevels', -1220, 320, { low: 0.14, high: 0.36 }),
      studioNode('column', 'ShapeField', -1220, 600, { cy: 0.84, aspect: 0.65, softness: 0.14 }),
      studioNode('path', 'FieldMath', -900, 180, { fieldOp: 'multiply' }),
      studioNode('light', 'FieldMath', -580, 220, { fieldOp: 'max' }),
      studioNode('gold', 'CustomPalette', -580, 480, {
        colors: ['#000000', '#5a1010', '#ff6a14', '#ffd75e', '#fff6d8'],
        positions: [0, 0.35, 0.66, 0.9, 1],
      }),
      studioNode('shine', 'FieldToFrame', -260, 60),
      studioNode('lit', 'Blend', 60, -300, { blendMode: 'screen', amount: 1 }),
      // Opal fire: pastel plasma, masked so it is strongest in the high sky.
      studioNode('fire', 'CustomPalette', -260, 340, {
        colors: ['#000000', '#1fd6c2', '#101030', '#ff6ad5', '#101030', '#a996ff', '#000000'],
        positions: [0, 0.18, 0.34, 0.5, 0.66, 0.82, 1],
      }),
      studioNode('opal', 'Plasma', 60, -80, { speed: 0.1, scale: 0.4 }),
      studioNode('high', 'GradientFrame', 60, 200, { rA: 255, gA: 255, rB: 0, bB: 0, angle: 90 }),
      studioNode('sheen', 'Blend', 380, 40, { blendMode: 'screen', amount: 0.55 }),
      groupOutput('out', 700, 40),
    ],
    [
      edge('e1', 'height', 'field', 'haze', 'field'),
      edge('e2', 'drift', 'field', 'haze', 'dy'),
      edge('e3', 'haze', 'field', 'scene', 'field'),
      edge('e4', 'sky', 'palette', 'scene', 'paletteIn', '#ff5cf0'),
      edge('e5', 'height', 'field', 'above', 'field'),
      edge('e6', 'above', 'field', 'sun', 'a'),
      edge('e7', 'sunGlow', 'field', 'sun', 'b'),
      edge('e8', 'roll', 'result', 'swell', 'offset', '#9aa0a6'),
      edge('e9', 'swell', 'field', 'crest', 'a'),
      edge('e10', 'crest', 'field', 'chop', 'field'),
      edge('e11', 'drift', 'field', 'chop', 'dy'),
      edge('e12', 'chop', 'field', 'glints', 'field'),
      edge('e13', 'column', 'field', 'path', 'a'),
      edge('e14', 'glints', 'field', 'path', 'b'),
      edge('e15', 'sun', 'field', 'light', 'a'),
      edge('e16', 'path', 'field', 'light', 'b'),
      edge('e17', 'light', 'field', 'shine', 'field'),
      edge('e18', 'gold', 'palette', 'shine', 'paletteIn', '#ff5cf0'),
      edge('e19', 'scene', 'frame', 'lit', 'a'),
      edge('e20', 'shine', 'frame', 'lit', 'b'),
      edge('e21', 'fire', 'palette', 'opal', 'paletteIn', '#ff5cf0'),
      edge('e22', 'lit', 'frame', 'sheen', 'a'),
      edge('e23', 'opal', 'frame', 'sheen', 'b'),
      edge('e24', 'high', 'frame', 'sheen', 'mask'),
      edge('e25', 'sheen', 'frame', 'out', 'frame'),
    ],
  ),
]

const AUDIO_PATTERN_SEEDS = [
  auroraCometFoundry,
  auroraEchoChoir,
  bassCathedralCollapse,
  chromasonicVortex,
  chromaticOrbitReactor,
  colorTrails,
  glassRainResonator,
  kaleidoBassSingularity,
  laserMonsoonParade,
  mainstageConfettiSingularity,
  morphingNeonRiver,
  percussionSymphony,
  polarWaveHaloEngine,
  prismStorm,
  prismaticWaterfallCathedral,
  quadrantPulseObservatory,
  rgbBlobThunderGarden,
  spectralFieldVortex,
  spiralusPercussionShrine,
  tidalGlassMeditation,
  // Appended, never interleaved: `materializeBundledPatterns` derives each
  // pattern's stable `bundled-audio-NN` id from its position, and a collection
  // or a saved rating refers to a pattern by that id.
  bassFurnace,
  beatTemple,
  cellularPercussionGrid,
  emberMandala,
  fibonacciSpiralDrive,
  goldenRatioCathedral,
  harmonicShardArray,
  hyperspaceKick,
  kickDrumWavefield,
  lissajousLattice,
  phyllotaxisBloom,
  reactionBloom,
  snareRain,
  spectrumCathedral,
  strangeAttractorFog,
  subBassScanline,
  turbulentDeep,
  ultravioletLavaLamp,
  vocalGravityVeil,
  wireframeBassCage,
  // Shelf three — appended, never interleaved. Ids stay `bundled-audio-NN`
  // from position, so a collection that names 01–40 is not retargeted.
  ...AUDIO_SHELF_THREE_SEEDS,
  // The pattern-node expansion's audio starter, appended the same way.
  ...PATTERN_EXPANSION_AUDIO_SEEDS,
] as unknown as BundledSeed[]

/**
 * Where each curated pattern looks best — the same claim a user makes with the
 * "best displayed on" chips, made here because bundled patterns are read-only
 * in the UI (see `patternTags.ts` for why the claim is authored rather than
 * measured).
 *
 * Keyed by name and kept as one table rather than as an argument to twenty
 * `pattern(...)` calls, so these are read, compared and revised as a set — and
 * so the audio patterns, which arrive as JSON assets plus the TypeScript
 * third shelf, are judged in the same place as the standard shelf.
 *
 * Every bundled pattern names one or two outputs, never all three: a tag on
 * every output ranks nothing. Pattern Insights judges a pattern on the outputs
 * it names, and an untagged one on a matrix only, so a curated pattern always
 * says where it should be judged.
 *
 * The reasoning, so a later pass can disagree with something specific:
 *   string  a line-native effect — a sweep, a trail, a twinkle, or one of the
 *           FastLED demos (Pacifica, Pride2015) that was written for tape
 *   matrix  losing the second axis loses the idea — spectrum bar height, a
 *           waterfall's scroll, Zones' quadrants, Boids' flocking, a warped
 *           field, Animartrix
 *   ring    angular or radial content that comes round without a seam
 */
// Audio patterns added after the string shelf shipped. They follow the string
// seeds for the same reason shelf three follows shelf two: a pattern's
// `bundled-audio-NN` id is its position, so nothing is ever interleaved.
const AUDIO_LATE_SEEDS = [
  // Stam fluid fed by the bass, puffed by the kick, stirred by a mids-driven
  // noise force and folded through a spinning p6m wallpaper symmetry.
  velvetInkChoir,
] as unknown as BundledSeed[]

const BUNDLED_BEST_ON: Record<string, PatternFormTag[]> = {
  // Standard shelf
  'Azure Tideglass': ['string', 'ring'],
  'Aurora Veil': ['ring'],
  'Kaleido Reef': ['matrix'],
  'Velvet Prism': ['string', 'ring'],
  'Moonlit Lanterns': ['string', 'ring'],
  'Forest Cathedral': ['matrix'],
  'Spiral Bloom': ['matrix', 'ring'],
  'Sunset Silk': ['matrix'],
  'Celestial Weave': ['matrix'],
  'Amber Vapor': ['ring'],
  'Quiet Harbor': ['ring'],
  'Lantern Orbit': ['string', 'ring'],
  'Boreal Loom': ['ring'],
  'Petal Drift': ['matrix'],
  'Cathedral Glass': ['matrix'],
  'Ink Bloom': ['matrix'],
  'Starlace Canopy': ['string', 'ring'],

  // The website's featured patterns and Opaline Sunset. Paper Lantern Drift is
  // a row of lanterns, which a line and a circle both hold. The rest were drawn
  // for a matrix and checked on one: silk folds, moss tracery, birds over a
  // moon, pearls, a ring of light, a hex tiling, a flower and a horizon all
  // need the second axis.
  'Stillwater Halo': ['matrix'],
  'Roseglass Quietude': ['matrix'],
  'Mosslight Cloister': ['matrix'],
  'Paper Lantern Drift': ['string', 'ring'],
  'Moonpool Aviary': ['matrix'],
  'Quiet Filigree': ['matrix'],
  'Tiled Aurora Silk': ['matrix'],
  'Veil of Petals': ['matrix'],
  'Pearl Tissue': ['matrix'],
  'Opaline Sunset': ['matrix'],

  // Untagged until 2026-11-17 as fields that read on any form. Rendered on all
  // three that day: the noise and the two flow fields became flicker or
  // scattered dots on a line and a circle, while Opaline Plasma's slow blobs
  // came round a ring as seamless arcs.
  'Opaline Plasma': ['matrix', 'ring'],
  'Cloud Chamber': ['matrix'],
  'Silver Shoal': ['matrix'],
  'Echo Basin': ['matrix'],

  // Audio-reactive shelf
  'Aurora Comet Foundry': ['ring'],
  'Aurora Echo Choir': ['string'],
  'Bass Cathedral Collapse': ['matrix'],
  'Chromasonic Vortex': ['matrix', 'ring'],
  'Chromatic Orbit Reactor': ['matrix', 'ring'],
  'Color Trails': ['string', 'ring'],
  'Glass Rain Resonator': ['matrix'],
  'Kaleido Bass Singularity': ['matrix', 'ring'],
  'Laser Monsoon Parade': ['matrix'],
  'Mainstage Confetti Singularity': ['string', 'ring'],
  'Morphing Neon River': ['string', 'matrix'],
  'Percussion Symphony': ['string', 'matrix'],
  'Polar Wave Halo Engine': ['matrix', 'ring'],
  'Prism Storm': ['matrix'],
  'Prismatic Waterfall Cathedral': ['matrix'],
  'Quadrant Pulse Observatory': ['matrix'],
  'RGB Blob Thunder Garden': ['matrix'],
  'Spectral Field Vortex': ['matrix', 'ring'],
  'Spiralus Percussion Shrine': ['matrix', 'ring'],
  'Tidal Glass Meditation': ['string', 'ring'],

  // Audio-reactive shelf two. Decided from renders of each pattern at 32x32
  // and at 60x1, not from its node list: Kick Drum Wavefield's rings
  // become waves running from the middle of a tape to both ends,
  // while Bass Furnace collapses into per-pixel flicker
  // without the vertical axis a flame climbs. Turbulent Deep's marbled
  // field keeps its swirls only on a matrix.
  'Bass Furnace': ['matrix'],
  'Turbulent Deep': ['matrix'],
  'Beat Temple': ['matrix', 'ring'],
  'Cellular Percussion Grid': ['matrix'],
  'Ember Mandala': ['matrix', 'ring'],
  'Fibonacci Spiral Drive': ['matrix'],
  'Golden Ratio Cathedral': ['matrix', 'ring'],
  // Ring dropped 2026-11-17: the content sits inside the circle a ring reads, so a ring stays dark.
  'Harmonic Shard Array': ['matrix'],
  'Hyperspace Kick': ['matrix', 'ring'],
  'Kick Drum Wavefield': ['string', 'matrix'],
  'Lissajous Lattice': ['matrix'],
  'Phyllotaxis Bloom': ['matrix'],
  'Reaction Bloom': ['matrix'],
  'Snare Rain': ['matrix', 'ring'],
  'Spectrum Cathedral': ['matrix'],
  'Strange Attractor Fog': ['matrix'],
  'Sub Bass Scanline': ['string', 'matrix'],
  'Ultraviolet Lava Lamp': ['matrix'],
  'Velvet Ink Choir': ['matrix'],
  'Vocal Gravity Veil': ['matrix', 'ring'],
  'Wireframe Bass Cage': ['matrix'],

  // Audio-reactive shelf three. Each is built around a visual engine the
  // earlier shelves did not star, so the tag follows that engine: juggle is
  // line-native, a heart path and a bloom want a plane or a
  // circle, and the flock / mosaic / halo collapse without a second axis.
  'Juggle After Dark': ['string', 'ring'],
  // String dropped 2026-12-30: the volleys climb the panel, and a string has no height.
  'Confetti Cannonade': ['matrix'],
  'Firefly Congregation': ['matrix'],
  'Spectra Mosaic Night': ['matrix'],
  'Midrange Bloom Cathedral': ['matrix', 'ring'],
  'Boid Thunder Flock': ['matrix'],
  'Radial Kick Halo': ['matrix', 'ring'],
  'Pacifica Whitecap Storm': ['string', 'ring'],
  // Ring dropped 2026-11-17: the content sits inside the circle a ring reads, so a ring stays dark.
  'Heartline Tracer': ['matrix'],
  'Plasma Beat Lattice': ['matrix', 'ring'],

  // Pattern-node expansion starters. A rosette is radial by construction and
  // keeps its idea on a ring; the feedback smear and the Truchet maze both
  // need a second axis to read as anything but noise on a line.
  'Breathing Rosette': ['matrix', 'ring'],
  'Liquid Mirage': ['matrix'],
  'Truchet Beat Maze': ['matrix'],

  // Promoted library patterns. Psydance arrays a rotating shape over
  // AnimARTrix; on one row neither the tiling nor the turn survives.
  'Psydance': ['matrix'],
  // Tagged from their node lists, not from renders: each stars an engine
  // whose idea is the second axis (an arrayed or mirrored tile, bar height,
  // a mosaic, a well, ripples).
  'Polar Bloom': ['matrix'],
  'Prism Fracture': ['matrix'],
  'Ultraviolet Kaleido Pulse': ['matrix'],
  'Neon Prism EQ': ['matrix'],
  'Peacock Mosaic Drift': ['matrix'],
  'Event Horizon': ['matrix'],
  'Monsoon Echo': ['matrix'],
  // Checked by eye on a matrix, 2026-11-10.
  'Aurora Voice': ['matrix'],
  'Cascade Surge': ['matrix'],
  'Cinder Storm': ['matrix'],
  'Sunset Bloom Spectrum': ['matrix'],
  'Citrus Spectrum Bars': ['matrix'],
}

/** Every name in the table above, so a test can prove each one still matches a
 *  pattern — a rename would otherwise orphan a judgement in silence. */
export const BUNDLED_BEST_ON_NAMES = Object.keys(BUNDLED_BEST_ON)

function materializeBundledPatterns(
  patterns: BundledSeed[],
  prefix: string,
  categoryId: string,
  createdAtBase: number,
): SavedPattern[] {
  return patterns.map((entry, index) => ({
    ...entry,
    id: `bundled-${prefix}-${String(index + 1).padStart(2, '0')}`,
    createdAt: createdAtBase + index,
    categoryId,
    bundled: true,
    bestOn: entry.bestOn ?? BUNDLED_BEST_ON[entry.name],
  }))
}

/** Curated standard patterns are the included non-audio showcase shelf. Ids
 *  come from position, so a new seed list goes on the end. */
export const STANDARD_BUNDLED_PATTERNS = materializeBundledPatterns(
  [...STANDARD_PATTERN_SEEDS, ...STANDARD_STRING_SEEDS, ...STANDARD_LATE_SEEDS, ...DEMOREEL_SEEDS, ...SCENIC_SEEDS],
  'standard',
  STANDARD_CATEGORY_ID,
  Date.UTC(2026, 6, 29, 0, 0, 0),
)

/** Every bundled audio pattern shares the energy stage, so each one gets
 *  brighter in a straight line from silence to full volume. The shelves,
 *  string recipes, late seed and promoted user graphs take it here; two
 *  promoted graphs already hold it as saved `dyn*` nodes and are left as
 *  they are, and the release builder applies it itself. A promoted graph
 *  used to load unshaped so the library would deduplicate it against the
 *  user's saved copy, but then it looked the same at 10% volume as at 100%.
 *  Every pattern rests at the same low floor: sparse patterns once rested at
 *  0.7 so a quiet verse could not go black, which left them nearly as bright
 *  at 10% volume as at full. */
const shapedAudioSeeds = (seeds: BundledSeed[]) =>
  seeds.map((seed) => seed.subgraph.nodes.some((node) => node.id === 'dynEnergy')
    ? seed
    : withEnergyDynamics(seed) as BundledSeed)

/** Release candidates remain bundled until the final fifty are selected. */
export const AUDIO_BUNDLED_PATTERNS = materializeBundledPatterns(
  [...shapedAudioSeeds([...AUDIO_PATTERN_SEEDS, ...AUDIO_STRING_SEEDS, ...AUDIO_LATE_SEEDS, ...SAVED_AUDIO_SEEDS]),
    ...RELEASE_AUDIO_A_SEEDS, ...RELEASE_AUDIO_B_SEEDS,
    // The bonus pack builds its own energy stage, like the release builder.
    ...AUDIO_PACK_SEEDS as BundledSeed[]],
  'audio',
  AUDIO_REACTIVE_CATEGORY_ID,
  Date.UTC(2026, 6, 29, 12, 0, 0),
)

export const BUNDLED_PATTERNS: SavedPattern[] = [
  ...STANDARD_BUNDLED_PATTERNS,
  ...AUDIO_BUNDLED_PATTERNS,
]
