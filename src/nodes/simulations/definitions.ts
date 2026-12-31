// Simulation pattern node definitions: ports, default properties, sidebar
// placement and Help descriptions. src/state/nodeLibrary.ts merges every
// category's definitions into NODE_LIBRARY in sidebar order.
import type { NodeDefinition } from '../../types'
import { REACTION_DIFFUSION_RATES } from './reactionDiffusionPresets'

export const SIMULATIONS_DEFINITIONS: NodeDefinition[] = [
  {
    // `direction` rotates which edge sparks (the flame base) and which way heat
    // rises, and `auto` rises up a matrix and burns along a string;
    // `turbulence` widens the sideways diffusion kernel in whole steps (1 = the
    // original 3-wide average); `mirror` folds the flame symmetric across its
    // width; `seed` (0 = free-running) switches cooling/sparking to a deterministic per-instance PRNG
    // so the same seed reproduces the same flame. See PROPERTY_META overrides
    // and the Fire cases in evaluate.ts/codegen.ts. `fireStyle` picks the heat
    // algorithm: classic, smoke (classic dimmed by a drifting noise layer) or
    // fire2012 (FastLED's Fire2012, which ignores `intensity`).
    type: 'Fire',
    label: 'Fire',
    category: 'pattern',
    subcategory: 'Simulations',
    inputs: [
      { id: 'intensity', label: 'Intensity', dataType: 'float' },
      { id: 'cooling', label: 'Cooling', dataType: 'float' },
      { id: 'sparking', label: 'Sparking', dataType: 'float' },
      { id: 'paletteIn', label: 'Palette', dataType: 'palette' },
      { id: 'turbulence', label: 'Turbulence', dataType: 'float' },
      { id: 'mirror', label: 'Mirror', dataType: 'bool' },
    ],
    propertyInputs: { intensity: 'intensity', cooling: 'cooling', sparking: 'sparking', palette: 'paletteIn', turbulence: 'turbulence', mirror: 'mirror' },
    outputs: [{ id: 'frame', label: 'Frame', dataType: 'frame' }],
    defaultProperties: {
      // Wire-or-field: the same reading the evaluator and the generator already
      // fall back to, now dialable so a pattern can be judged without audio.
      intensity: 0.7,
      cooling: 55, sparking: 120, palette: 'fire',
      direction: 'auto', turbulence: 1, mirror: false, seed: 0, fireStyle: 'classic',
    },
  },
  {
    // Bundled particle systems — `particleType` selects the simulation. All
    // variants share the (rate, palette, decay)→frame signature; the evaluator and
    // codegen dispatch on the variant. Each particle is coloured by its life
    // (age) through the palette. See PROPERTY_META.particleType.
    // Five extra controls are gated to the variants they actually affect (see
    // isPropertyEnabled): `count` sets the pool size directly for the
    // fixed-population modes (bounce/fireflies/luminova, decoupled from
    // `rate`); `spread` widens/narrows the spawn area for width-spawning modes;
    // `gravity`/`bounce` scale the built-in accel/restitution constants for
    // modes with a falling or floor-bouncing motion. `size` scales the
    // rendered particle radius and applies to every mode.
    type: 'Particles',
    label: 'Particles',
    category: 'pattern',
    subcategory: 'Simulations',
    inputs: [
      { id: 'rate', label: 'Rate', dataType: 'float' },
      { id: 'decay', label: 'Decay', dataType: 'float' },
      { id: 'paletteIn', label: 'Palette', dataType: 'palette' },
      { id: 'size', label: 'Size', dataType: 'float' },
      { id: 'spread', label: 'Spread', dataType: 'float' },
      { id: 'gravity', label: 'Gravity', dataType: 'float' },
      { id: 'bounce', label: 'Bounce', dataType: 'float' },
    ],
    /*
     * `count` and `seed` are deliberately absent. Firmware bakes `count` as a
     * loop bound; `seed` is read once behind a one-shot guard, so a wire into
     * it would be sampled on the first frame and never again. Flocking is the
     * Boids node, not a Particles variant.
     */
    propertyInputs: {
      rate: 'rate', decay: 'decay', palette: 'paletteIn',
      size: 'size', spread: 'spread', gravity: 'gravity', bounce: 'bounce',
    },
    outputs: [{ id: 'frame', label: 'Frame', dataType: 'frame' }],
    defaultProperties: {
      particleType: 'fountain', rate: 0.3, decay: 0.92, palette: 'party',
      size: 1, count: 24, spread: 1, gravity: 1, bounce: 1, seed: 0,
    },
  },
  {
    // Curated stateful point/trajectory generators, selected by a dropdown —
    // the pattern-category, self-contained-frame-generator sibling of
    // GeometryField (field category). See
    // docs/design/field-pipeline.md#nodes.
    type: 'FormulaPoints',
    label: 'Formula Points',
    category: 'pattern',
    subcategory: 'Simulations',
    /*
     * Every numeric knob is a property input, so a touch control or an LFO can
     * drive the shape live — the same treatment GeometryField has, and for the
     * same reason: these are all values that mean something at runtime.
     *
     * The two selects stay properties. `formulaType` picks which block the
     * generator emits and `preset` picks the de Jong constants it bakes, both
     * at generation time, so neither has anything to branch on at runtime.
     *
     * Only the knobs `isPropertyEnabled` allows for the chosen variant do
     * anything; a wire into another variant's knob is inert by construction
     * (the generator emits one block, the evaluator reads one variant's
     * params) rather than by a rule anyone has to maintain.
     */
    inputs: [
      { id: 'paletteIn', label: 'Palette', dataType: 'palette' },
      { id: 'speed', label: 'Speed', dataType: 'float' },
      { id: 'dotSize', label: 'Dot Size', dataType: 'float' },
      { id: 'count', label: 'Count', dataType: 'float' },
      { id: 'trail', label: 'Trail', dataType: 'float' },
      { id: 'freqA', label: 'Freq A', dataType: 'float' },
      { id: 'freqB', label: 'Freq B', dataType: 'float' },
      { id: 'petals', label: 'Petals', dataType: 'float' },
      { id: 'chaos', label: 'Chaos', dataType: 'float' },
    ],
    propertyInputs: {
      palette: 'paletteIn',
      speed: 'speed',
      dotSize: 'dotSize',
      count: 'count',
      trail: 'trail',
      freqA: 'freqA',
      freqB: 'freqB',
      petals: 'petals',
      chaos: 'chaos',
    },
    outputs: [{ id: 'frame', label: 'Frame', dataType: 'frame' }],
    defaultProperties: {
      formulaType: 'phyllotaxis',
      speed: 0.3,
      dotSize: 1,
      palette: 'rainbow',
      // phyllotaxis / logisticMap / attractor
      count: 60,
      // lissajousPath / rosePath / attractor
      trail: 0.46,
      // lissajousPath
      freqA: 3,
      freqB: 2,
      // rosePath
      petals: 5,
      // logisticMap
      chaos: 3.8,
      // attractor
      preset: 'classic',
    },
  },
  {
    // Flow field — particles drift along a noise direction field, leaving trails.
    type: 'FlowField',
    label: 'Flow Field',
    category: 'pattern',
    subcategory: 'Simulations',
    inputs: [
      { id: 'speed', label: 'Speed', dataType: 'float' },
      { id: 'scale', label: 'Scale', dataType: 'float' },
      { id: 'count', label: 'Count', dataType: 'float' },
      { id: 'trail', label: 'Trail', dataType: 'float' },
      { id: 'paletteIn', label: 'Palette', dataType: 'palette' },
    ],
    propertyInputs: {
      speed: 'speed', scale: 'scale', count: 'count',
      trail: 'trail', palette: 'paletteIn',
    },
    outputs: [{ id: 'frame', label: 'Frame', dataType: 'frame' }],
    defaultProperties: { speed: 0.67, scale: 0.32, count: 80, trail: 0.53, palette: 'ocean', seed: 0, flowMode: 'angle' },
  },
  {
    // String Particles — a 1-D particle pool drawn along a row, column or ring track.
    type: 'StringParticles',
    label: 'String Particles',
    category: 'pattern',
    subcategory: 'Simulations',
    inputs: [
      { id: 'spawn', label: 'Spawn', dataType: 'float' },
      { id: 'trigger', label: 'Trigger', dataType: 'bool' },
      { id: 'speed', label: 'Speed', dataType: 'float' },
      { id: 'trail', label: 'Trail', dataType: 'float' },
      { id: 'paletteIn', label: 'Palette', dataType: 'palette' },
    ],
    propertyInputs: { spawn: 'spawn', speed: 'speed', trail: 'trail', palette: 'paletteIn' },
    outputs: [{ id: 'frame', label: 'Frame', dataType: 'frame' }],
    defaultProperties: { track: 'row', mode: 'drift', count: 12, ringLeds: 60, ledSource: 'match', bed: 0.3, spawn: 0.5, speed: 0.5, trail: 0.46, palette: 'rainbow', seed: 0 },
  },
  {
    // Ripples travelling the edges of a segment network, choosing a turn at
    // every node: the Chromancer model (docs/design/pattern-nodes.md#segment-networks-and-millimetre-string-positions).
    // Matches the LED output's network by default (ledSource, resolved in
    // state/output/ledOutputMatch.ts), as String Particles matches a ring's
    // LED count; its own network fields are the Custom override and the
    // fallback where no output is reachable. Labelled Network Ripple: it draws only on a
    // segment network, apart from Radial Burst's and Rain Ripples' rings.
    type: 'NetworkRipple',
    label: 'Network Ripple',
    category: 'pattern',
    subcategory: 'Simulations',
    inputs: [
      { id: 'trigger', label: 'Trigger', dataType: 'bool' },
      { id: 'speed', label: 'Speed', dataType: 'float' },
      { id: 'rate', label: 'Rate', dataType: 'float' },
      { id: 'trail', label: 'Trail', dataType: 'float' },
      { id: 'paletteIn', label: 'Palette', dataType: 'palette' },
    ],
    propertyInputs: { speed: 'speed', rate: 'rate', trail: 'trail', palette: 'paletteIn' },
    outputs: [{ id: 'frame', label: 'Frame', dataType: 'frame' }],
    defaultProperties: {
      ledSource: 'match', networkPreset: 'hexagons', network: '', ledsPerEdge: 4, behaviour: 'straight', startNode: -1,
      speed: 0.4, rate: 1, lifetime: 3, width: 3, trail: 0.46, palette: 'rainbow', seed: 0,
    },
  },
  {
    // Warp starfield — single-pixel stars fly outward from the centre.
    type: 'Starfield',
    label: 'Starfield',
    category: 'pattern',
    subcategory: 'Simulations',
    inputs: [
      { id: 'paletteIn', label: 'Palette', dataType: 'palette' },
      { id: 'speed', label: 'Speed', dataType: 'float' },
      { id: 'count', label: 'Count', dataType: 'float' },
    ],
    propertyInputs: { speed: 'speed', count: 'count', palette: 'paletteIn' },
    outputs: [{ id: 'frame', label: 'Frame', dataType: 'frame' }],
    defaultProperties: { speed: 0.33, count: 60, palette: 'ice', seed: 0 },
  },
  {
    // Boids — Reynolds flocking swarm (separation / alignment / cohesion).
    type: 'Boids',
    label: 'Boids',
    category: 'pattern',
    subcategory: 'Simulations',
    inputs: [
      { id: 'color', label: 'Color', dataType: 'color' },
      { id: 'paletteIn', label: 'Palette', dataType: 'palette' },
      { id: 'speed', label: 'Speed', dataType: 'float' },
      { id: 'count', label: 'Count', dataType: 'float' },
      { id: 'separation', label: 'Separation', dataType: 'float' },
      { id: 'alignment', label: 'Alignment', dataType: 'float' },
      { id: 'cohesion', label: 'Cohesion', dataType: 'float' },
      { id: 'visualRange', label: 'Range', dataType: 'float' },
      { id: 'r', label: 'R', dataType: 'float' },
      { id: 'g', label: 'G', dataType: 'float' },
      { id: 'b', label: 'B', dataType: 'float' },
    ],
    propertyInputs: {
      speed: 'speed', count: 'count', separation: 'separation',
      alignment: 'alignment', cohesion: 'cohesion',
      visualRange: 'visualRange', palette: 'paletteIn',
      r: 'r', g: 'g', b: 'b',
    },
    outputs: [{ id: 'frame', label: 'Frame', dataType: 'frame' }],
    defaultProperties: { speed: 0.5, count: 24, separation: 0.6, alignment: 0.5, cohesion: 0.4, visualRange: 4, colorMode: 'solid', r: 120, g: 200, b: 255, palette: 'rainbow', seed: 0 },
  },
  {
    // Gray-Scott reaction-diffusion — organic spots/stripes that evolve. A
    // named `rdPreset` fixes feed and kill; `custom` reads the two knobs. The
    // Field output is the V concentration the frame is coloured from. The
    // knobs start on the coral pair: the textbook 0.055/0.062 only holds its
    // starting square on this solver, so a fresh node showed a still blob.
    type: 'ReactionDiffusion',
    label: 'Reaction Diffusion',
    category: 'pattern',
    subcategory: 'Simulations',
    inputs: [
      { id: 'feed', label: 'Feed', dataType: 'float' },
      { id: 'kill', label: 'Kill', dataType: 'float' },
      { id: 'steps', label: 'Steps', dataType: 'float' },
      { id: 'paletteIn', label: 'Palette', dataType: 'palette' },
    ],
    propertyInputs: { feed: 'feed', kill: 'kill', steps: 'steps', palette: 'paletteIn' },
    outputs: [
      { id: 'frame', label: 'Frame', dataType: 'frame' },
      { id: 'field', label: 'Field', dataType: 'field' },
    ],
    defaultProperties: { rdPreset: 'custom', ...REACTION_DIFFUSION_RATES.coral, steps: 8, palette: 'ocean', seed: 0 },
  },
  {
    // Conway's Game of Life with fading trails; reseeds when it stagnates.
    type: 'GameOfLife',
    label: 'Game of Life',
    category: 'pattern',
    subcategory: 'Simulations',
    inputs: [
      { id: 'paletteIn', label: 'Palette', dataType: 'palette' },
      { id: 'speed', label: 'Generations/s', dataType: 'float' },
      { id: 'trail', label: 'Trail', dataType: 'float' },
    ],
    propertyInputs: { speed: 'speed', trail: 'trail', palette: 'paletteIn' },
    outputs: [{ id: 'frame', label: 'Frame', dataType: 'frame' }],
    defaultProperties: { speed: 8, trail: 0.37, palette: 'mojito', seed: 0 },
  },
]

export const SIMULATIONS_DESCRIPTIONS: Record<string, string> = {
  Fire: 'Rising fire: the classic flame, a smoky one, or FastLED Fire2012.',
  Particles: 'Eighteen particle displays: weather, fireworks, trails, swirls, and more.',
  FormulaPoints: 'Points by formula: phyllotaxis, Lissajous/rose, logistic map, de Jong attractor.',
  FlowField: 'Particles drifting along a noise flow field, with trails.',
  StringParticles: 'Particles on one line: a string, a column or an LED ring.',
  NetworkRipple: 'Ripples that travel the edges of a segment network, turning at each node.',
  Starfield: 'Warp starfield — stars fly outward from the centre, brightening as they near.',
  Boids: 'Flocking swarm — agents steer by separation, alignment and cohesion.',
  ReactionDiffusion: 'Gray-Scott reaction-diffusion — organic spots & stripes, with named presets.',
  GameOfLife: 'Conway’s Game of Life with fading trails.',
}
