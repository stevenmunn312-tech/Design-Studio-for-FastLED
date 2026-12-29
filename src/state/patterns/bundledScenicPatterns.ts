// Twenty-one calm patterns for a matrix of 16x16 or larger: seven of drifting
// cloud, seven of wandering shapes and seven countryside scenes. They are paced
// to hold the eye: something always moves, nothing flashes, and strong colour
// appears only as a small focal point on a quieter ground.
import type { SavedPattern } from './patternLibrary'
import { PatternGraphBuilder } from './patternGraphBuilder'
import { SCENIC_SCENES, type SceneCode } from './scenicSceneCode'

type Seed = Omit<SavedPattern, 'id' | 'createdAt' | 'categoryId' | 'bundled'>

class Scenic extends PatternGraphBuilder {
  /** A value that glides between two ends and back every `seconds`; `phase` is in turns. */
  glide(id: string, from: number, to: number, seconds: number, phase = 0): string {
    // Whole turns change nothing, so the stored phase stays inside its slider.
    this.node(`${id}Wave`, 'Wave', { frequency: 1 / seconds, phase: phase % 1 })
    this.node(id, 'MapRange', { inMin: 0, inMax: 1, outMin: from, outMax: to })
    this.wire(`${id}Wave`, 'result', id, 'value')
    return id
  }
  /** Smooth looping noise. FastLED's 8-bit noise is cheaper, but it moves a
   *  whole cloud by a visible step at a time. */
  noise(id: string, scale: number, speed: number, seed: number): string {
    this.node(id, 'FieldNoise', { noiseType: 'noise4d', scale, speed, seed })
    return id
  }
  /** `field` between `low` and `high`, spread over the full range. */
  spread(id: string, field: string, low: number, high: number, invert = false): string {
    this.node(id, 'FieldLevels', { low, high, invert }).wire(field, 'field', id, 'field')
    return id
  }
  /** `field` pushed about by two slow noises, so its forms fold into each other. */
  stir(id: string, field: string, strength: number, seed: number, speed = 0.14): string {
    this.node(`${id}X`, 'FieldNoise', { scale: 0.14, speed, seed, octaves: 1 })
    this.node(`${id}Y`, 'FieldNoise', { scale: 0.14, speed: speed * 0.8, seed: seed + 17, octaves: 1 })
    this.node(id, 'FieldTransform', { strength, edgeMode: 'mirror' })
    this.wire(field, 'field', id, 'field').wire(`${id}X`, 'field', id, 'dx').wire(`${id}Y`, 'field', id, 'dy')
    return id
  }
  paint(id: string, field: string, palette: string): string {
    this.node(id, 'FieldToFrame')
    this.wire(field, 'field', id, 'field').wire(palette, 'palette', id, 'paletteIn')
    return id
  }
  /** `field` travelling along a palette and back every `seconds`, so there is no
   *  seam where the ends meet. The field moves, not the palette: turning a
   *  palette resamples it into sixteen entries, a small jump at every entry. */
  flow(id: string, field: string, palette: string, seconds: number): string {
    if (!this.nodes.some((node) => node.id === 'travel')) this.node('travel', 'Wave', { waveform: 'sawtooth', frequency: 1 / seconds })
    this.node(`${id}Flow`, 'FieldFormula', { formula: 'abs(2 * (fieldIn + a - floor(fieldIn + a)) - 1)' })
    this.wire(field, 'field', `${id}Flow`, 'fieldIn').wire('travel', 'result', `${id}Flow`, 'a')
    return this.paint(id, `${id}Flow`, palette)
  }
  /** One frame over another. A mask shows `over` only where the mask is light. */
  lay(id: string, under: string, over: string, blendMode: string, amount: number, mask?: string): string {
    this.node(id, 'Blend', { blendMode, amount })
    this.wire(under, 'frame', id, 'a').wire(over, 'frame', id, 'b')
    if (mask) this.wire(mask, 'frame', id, 'mask')
    return id
  }
  seed(frame: string): Seed {
    this.output().wire(frame, 'frame', 'out', 'frame')
    return {
      name: this.name, bestOn: ['matrix'], inputs: [],
      outputs: [{ id: 'frame', label: 'Frame', dataType: 'frame' }], subgraph: this.arranged(['out']),
    }
  }
}

// ── Drifting cloud ──────────────────────────────────────────────────────────

/** One stirred cloud travelling slowly through its palette, so every form changes colour as it goes. */
function driftingCloud(name: string, colors: string[], options: { scale: number; seed: number; seconds: number }): Seed {
  const g = new Scenic(name)
  g.stir('drift', g.noise('cloud', options.scale, 0.016, options.seed), 5, options.seed + 40)
  g.stops('colours', colors)
  return g.seed(g.flow('scene', g.spread('soft', 'drift', 0.05, 0.95), 'colours', options.seconds))
}

const pastelCumulus = () => driftingCloud('Pastel Cumulus',
  ['#34508e', '#7e6cac', '#d88ca2', '#eac0ae', '#9cb4d8'],
  { scale: 0.045, seed: 21, seconds: 60 })

const seaGlass = () => driftingCloud('Sea Glass Drift',
  ['#123c68', '#0b3a4a', '#257e80', '#5cb4a8', '#b0dcc0'],
  { scale: 0.055, seed: 94, seconds: 54 })

/** Sunlight through leaves: gold gaps open and close in layered green. */
function dappledCanopy(): Seed {
  const g = new Scenic('Dappled Canopy')
  g.stir('rustle', g.noise('leaves', 0.1, 0.015, 5), 5, 50, 0.24)
  g.stops('green', ['#062016', '#12482a', '#38763a', '#86a850'])
  g.paint('canopy', g.spread('shade', 'rustle', 0.12, 0.88), 'green')
  // The gaps are the same leaves turned round, so they move apart from the green.
  g.node('turned', 'FieldTransform', { angle: -155, edgeMode: 'mirror' }).wire('rustle', 'field', 'turned', 'field')
  g.spread('gaps', 'turned', 0.55, 0.95)
  g.stops('sun', ['#000000', '#8a6a24', '#f6d88a'])
  g.paint('light', 'gaps', 'sun')
  return g.seed(g.lay('scene', 'canopy', 'light', 'screen', 0.85))
}

/** Long soft currents running across the panel, bent as if round stones. */
function brookwater(): Seed {
  const g = new Scenic('Brookwater')
  g.node('current', 'GradientField', { angle: 68, repeat: 2, speed: 0.07 })
  // Folded about its middle, so a repeat has no hard edge where it wraps.
  g.node('fold', 'FieldMath', { fieldOp: 'difference', value: 0.5 })
  g.wire('current', 'field', 'fold', 'a')
  g.spread('streams', 'fold', 0, 0.5)
  g.stir('stones', 'streams', 7, 31, 0.2)
  g.spread('depth', g.noise('bed', 0.1, 0.012, 77), 0.25, 0.75)
  g.node('water', 'FieldMath', { fieldOp: 'mix', t: 0.42 })
  g.wire('stones', 'field', 'water', 'a').wire('depth', 'field', 'water', 'b')
  g.stops('stream', ['#07283e', '#0f4a62', '#2c7f8c', '#7fb9ae', '#dfe6cc'], [0, 0.3, 0.55, 0.78, 1])
  return g.seed(g.paint('scene', 'water', 'stream'))
}

/** Two clouds of different colour over dark ground: one is the noise's peaks and
 *  the other its hollows, so they meet and mingle along their edges but never pile up. */
function twoClouds(name: string, ground: string[], first: string[], second: string[], seed: number): Seed {
  const g = new Scenic(name)
  const base = quietGround(g, ground, seed, 0.3)
  g.stir('drift', g.noise('cloud', 0.06, 0.017, seed + 3), 5, seed + 60)
  g.stops('peakTones', first)
  g.paint('peakCloud', g.spread('peaks', 'drift', 0.46, 0.92), 'peakTones')
  g.stops('hollowTones', second)
  g.paint('hollowCloud', g.spread('hollows', 'drift', 0.08, 0.54, true), 'hollowTones')
  g.lay('both', base, 'peakCloud', 'lighten', 1)
  return g.seed(g.lay('scene', 'both', 'hollowCloud', 'lighten', 1))
}

const heatherMist = () => twoClouds('Heather Mist',
  ['#081418', '#102826', '#18382e'], ['#000000', '#4e2e66', '#a870b0'], ['#000000', '#2c6448', '#84bc88'], 12)

const emberDusk = () => twoClouds('Ember Dusk',
  ['#060a24', '#0c1438', '#14224a'], ['#000000', '#7a2c34', '#ee8a58'], ['#000000', '#38306e', '#7c78b8'], 143)

const minglingInks = () => twoClouds('Mingling Inks',
  ['#061024', '#0a2238', '#10384a'], ['#000000', '#843058', '#e88898'], ['#000000', '#8c6420', '#ecbc68'], 208)

// ── Wandering shapes ────────────────────────────────────────────────────────

interface Wanderer {
  shape: string
  size: number
  colors: string[]
  /** Where it roams: x from, x to, y from, y to, as shares of the panel. */
  roam: [number, number, number, number]
  /** Seconds for a crossing and back, across and down. */
  pace: [number, number]
  phase: number
  props?: Record<string, unknown>
}

/** Shapes roaming over a ground, each on its own unhurried path. */
function wander(g: Scenic, ground: string, shapes: Wanderer[], blendMode = 'lighten', amount = 1): string {
  let scene = ground
  shapes.forEach((shape, i) => {
    const id = `shape${i + 1}`
    g.glide(`${id}Across`, shape.roam[0], shape.roam[1], shape.pace[0], shape.phase)
    g.glide(`${id}Down`, shape.roam[2], shape.roam[3], shape.pace[1], shape.phase + 0.3)
    g.node(id, 'ShapeField', { shape: shape.shape, size: shape.size, softness: 0.1, ...shape.props })
    g.wire(`${id}Across`, 'result', id, 'cx').wire(`${id}Down`, 'result', id, 'cy')
    g.stops(`${id}Tones`, shape.colors)
    g.paint(`${id}Paint`, id, `${id}Tones`)
    if (blendMode === 'normal') {
      // Laid over rather than added: the shape itself is the mask.
      g.stops(`${id}Edge`, ['#000000', '#ffffff'])
      g.paint(`${id}Mask`, id, `${id}Edge`)
      scene = g.lay(`${id}Laid`, scene, `${id}Paint`, blendMode, amount, `${id}Mask`)
    } else scene = g.lay(`${id}Laid`, scene, `${id}Paint`, blendMode, amount)
  })
  return scene
}

/** A slow cloud in quiet tones for brighter forms to travel over. */
function quietGround(g: Scenic, colors: string[], seed: number, speed = 0.4): string {
  g.node('airNoise', 'FieldNoise', { scale: 0.1, speed, seed, octaves: 2 })
  g.spread('air', 'airNoise', 0.25, 0.75)
  g.stops('airTones', colors)
  return g.paint('ground', 'air', 'airTones')
}

function wanderingMoons(): Seed {
  const g = new Scenic('Wandering Moons')
  return g.seed(wander(g, quietGround(g, ['#070c22', '#0d1838', '#16284a'], 4), [
    { shape: 'ellipse', size: 0.24, colors: ['#000000', '#4d6a5c', '#8cb89c'], roam: [0.12, 0.8, 0.2, 0.85], pace: [23, 17], phase: 0, props: { softness: 0.2 } },
    { shape: 'ellipse', size: 0.19, colors: ['#000000', '#8c5640', '#e8a27c'], roam: [0.15, 0.9, 0.12, 0.78], pace: [19, 26], phase: 0.4, props: { softness: 0.18 } },
    { shape: 'ellipse', size: 0.28, colors: ['#000000', '#3c4884', '#7c8cc8'], roam: [0.2, 0.88, 0.15, 0.9], pace: [29, 21], phase: 0.7, props: { softness: 0.24 } },
  ]))
}

function paperKites(): Seed {
  const g = new Scenic('Paper Kites')
  return g.seed(wander(g, quietGround(g, ['#2c5c94', '#5b8fbc', '#a8c4cc'], 33, 0.7), [
    { shape: 'polygon', size: 0.27, colors: ['#dc6248', '#dc6248'], roam: [0.15, 0.72, 0.2, 0.62], pace: [21, 13], phase: 0.1, props: { sides: 4, spin: 5, softness: 0.06 } },
    { shape: 'polygon', size: 0.21, colors: ['#ecd08c', '#ecd08c'], roam: [0.35, 0.88, 0.3, 0.85], pace: [17, 23], phase: 0.55, props: { sides: 4, spin: -7, softness: 0.06 } },
    { shape: 'polygon', size: 0.17, colors: ['#ece6dc', '#ece6dc'], roam: [0.12, 0.85, 0.12, 0.8], pace: [26, 19], phase: 0.8, props: { sides: 4, spin: 9, softness: 0.06 } },
  ], 'normal', 0.95))
}

/** Outlines rather than solids: a hexagon's distance field through a palette with one bright band. */
function hexagonWaltz(): Seed {
  const g = new Scenic('Hexagon Waltz')
  const outline = (tone: string, glow: string) => ['#000000', '#000000', tone, glow, tone, '#000000', '#000000']
  const hex = { sides: 6, fieldMode: 'distance', range: 0.26 }
  return g.seed(wander(g, quietGround(g, ['#0a1426', '#10243a', '#1a3444'], 81), [
    { shape: 'polygon', size: 0.32, colors: outline('#2e6a70', '#8cd0c4'), roam: [0.25, 0.75, 0.28, 0.72], pace: [27, 22], phase: 0, props: { ...hex, spin: 7 } },
    { shape: 'polygon', size: 0.22, colors: outline('#80543c', '#eebc8c'), roam: [0.2, 0.85, 0.2, 0.8], pace: [19, 25], phase: 0.35, props: { ...hex, spin: -10 } },
    { shape: 'polygon', size: 0.14, colors: outline('#62487c', '#c4a0d8'), roam: [0.15, 0.85, 0.15, 0.85], pace: [23, 16], phase: 0.7, props: { ...hex, spin: 13 } },
  ]))
}

/** Rings spread from two drifting centres and pass through each other. */
function ringsOnThePond(): Seed {
  const g = new Scenic('Rings on the Pond')
  const centre = (id: string, roam: [number, number, number, number], pace: [number, number], phase: number) => {
    g.glide(`${id}Across`, roam[0], roam[1], pace[0], phase)
    g.glide(`${id}Down`, roam[2], roam[3], pace[1], phase + 0.25)
    g.node(id, 'ShapeField', { shape: 'ellipse', size: 0.01, fieldMode: 'falloff', range: 1.25 })
    g.wire(`${id}Across`, 'result', id, 'cx').wire(`${id}Down`, 'result', id, 'cy')
    g.flow(`${id}Rings`, id, 'water', 12)
  }
  g.stops('water', ['#0c3448', '#1a5a6c', '#74b4b0', '#1a5a6c', '#143c5c', '#90a8c8'])
  centre('left', [0.12, 0.5, 0.25, 0.8], [31, 24], 0)
  centre('right', [0.5, 0.9, 0.15, 0.75], [27, 35], 0.5)
  return g.seed(g.lay('scene', 'leftRings', 'rightRings', 'normal', 0.5))
}

function foldedPaper(): Seed {
  const g = new Scenic('Folded Paper')
  const fold = (spin: number) => ({ sides: 3, spin, softness: 0.08 })
  return g.seed(wander(g, quietGround(g, ['#0e1626', '#1a2638', '#263646'], 57), [
    { shape: 'polygon', size: 0.36, colors: ['#000000', '#3c7c84'], roam: [0.25, 0.7, 0.3, 0.7], pace: [29, 23], phase: 0.2, props: fold(6) },
    { shape: 'polygon', size: 0.3, colors: ['#000000', '#a05c6c'], roam: [0.3, 0.8, 0.25, 0.75], pace: [22, 28], phase: 0.6, props: fold(-8) },
    { shape: 'polygon', size: 0.24, colors: ['#000000', '#a88840'], roam: [0.15, 0.85, 0.2, 0.8], pace: [25, 18], phase: 0.9, props: fold(11) },
  ], 'screen', 0.8))
}

/** Bands breathing out from a slowly turning flower as it roams. */
function petalCompass(): Seed {
  const g = new Scenic('Petal Compass')
  g.glide('across', 0.32, 0.68, 26)
  g.glide('down', 0.34, 0.66, 19, 0.3)
  g.glide('open', 0.16, 0.3, 14)
  g.node('flower', 'ShapeField', { shape: 'superformula', symmetry: 6, n1: 1.2, n2: 1.3, n3: 1.3, spin: 8, fieldMode: 'distance', range: 0.75 })
  g.wire('across', 'result', 'flower', 'cx').wire('down', 'result', 'flower', 'cy').wire('open', 'result', 'flower', 'size')
  g.stops('petals', ['#dca4a8', '#6c4c80', '#241c40', '#28506c', '#94c0b4'])
  return g.seed(g.flow('scene', 'flower', 'petals', 18))
}

/** Two sets of broad soft stripes sliding through each other, like woven cloth. */
function picnicWeave(): Seed {
  const g = new Scenic('Picnic Weave')
  const stripes = (id: string, from: number, to: number, seconds: number, speed: number, colors: string[]) => {
    g.glide(`${id}Turn`, from, to, seconds)
    g.node(`${id}Run`, 'GradientField', { repeat: 2, speed })
    g.wire(`${id}Turn`, 'result', `${id}Run`, 'angle')
    g.node(`${id}Fold`, 'FieldMath', { fieldOp: 'difference', value: 0.5 }).wire(`${id}Run`, 'field', `${id}Fold`, 'a')
    g.spread(id, `${id}Fold`, 0.08, 0.42)
    g.stops(`${id}Tones`, colors)
    g.paint(`${id}Paint`, id, `${id}Tones`)
  }
  stripes('warp', 20, 70, 53, 0.05, ['#12283c', '#2c5c68', '#6c9c90'])
  stripes('weft', 110, 160, 41, 0.04, ['#1c1430', '#6c4450', '#c48c74'])
  return g.seed(g.lay('scene', 'warpPaint', 'weftPaint', 'screen', 0.85))
}

// ── Countryside ─────────────────────────────────────────────────────────────

function countryside({ name, globalCode, code }: SceneCode): Seed {
  const g = new Scenic(name)
  g.node('scene', 'Code', { globalCode, code })
  return g.seed('scene')
}

/** In shelf order: a pattern's bundled id is its position, so add at the end. */
export const SCENIC_SEEDS: Seed[] = [
  pastelCumulus(), seaGlass(), dappledCanopy(), brookwater(), heatherMist(), emberDusk(), minglingInks(),
  wanderingMoons(), paperKites(), hexagonWaltz(), ringsOnThePond(), foldedPaper(), petalCompass(), picnicWeave(),
  ...SCENIC_SCENES.map(countryside),
]
