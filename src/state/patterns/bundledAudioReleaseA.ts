import { AudioReleaseBuilder, type AudioReleaseSeed } from './audioReleaseBuilder'

/** These are musical scenes: each engine has its own build and drop gesture. */
export const RELEASE_AUDIO_A_DESCRIPTIONS: Record<string, string> = {
  'Noctilucent Origami': 'Teal and coral recursive paper fans breathe with bass. A build folds the fans into their alternate pattern; drops open their seams into luminous facets.',
  'Copper Circuit Tide': 'Copper and jade hexagonal circuits drift across the panel. Treble adds fine detail, builds bend the circuits, and drops reconnect the maze with a fading echo.',
  'Chromafluid Cathedral': 'Violet smoke rises through hexagonal stained glass. Stereo balance steers the dye, relative bass feeds it, builds tighten its symmetry, and drops release a spreading puff.',
  'Mycelium Crescendo': 'Moss and amber Turing labyrinths grow slowly in quiet passages. Builds accelerate their fine structure; drops seed a new organism and briefly reveal its bright veins.',
  'Harmonic Lantern Loom': 'Amber paper lanterns hang on every other crossing of an indigo and violet weave and ride its threads sideways, faster when the music is loud. The voice widens the lanterns, pitch tints them from amber to rose, builds swell them, and drops open them wide.',
  'Abyssal Julia Bloom': 'An indigo and seafoam Julia reef slowly turns with the music. Vocals reshape its islands, builds dive inward, and drops pull the camera back into a broad coral bloom.',
  'Opal Resonance Basin': 'Opal waves ripple on each beat. Energy changes their travel speed, builds extend their resonance, and drops send a stronger ripple through a rotating mirrored basin.',
}

function noctilucentOrigami(): AudioReleaseSeed {
  const b = new AudioReleaseBuilder('Noctilucent Origami', ['matrix', 'ring'], ['#030a16', '#16bbaa', '#ff927d'])
  b.node('fans', 'SliceTiling', { lattice: 'hex', depth: 2, preset: 'snowflake', symmetry: 'dihedral', cells: 1.45, edge: 0.025, seed: 421 })
  b.map('fold', 'buildup', 'result', 0.05, 0.92)
  b.map('breathing', 'fft', 'bass', 0.02, 0.5)
  b.map('turn', 'energy', 'result', 1.2, 17)
  b.map('seams', 'dropEnvelope', 'result', 0.012, 0.11)
  b.node('cellColour', 'FieldMath', { fieldOp: 'multiply' })
  b.node('facetDetail', 'FieldLevels', { low: 0, high: 0.62 })
  b.node('shade', 'FieldToFrame')
  b.node('soften', 'Blur2D', { amount: 0.055 })
  b.wire('fold', 'result', 'fans', 'morph')
  b.wire('breathing', 'result', 'fans', 'warp')
  b.wire('turn', 'result', 'fans', 'spin')
  b.wire('seams', 'result', 'fans', 'edge')
  b.wire('fans', 'field', 'cellColour', 'a')
  b.wire('fans', 'cell', 'cellColour', 'b')
  b.wire('cellColour', 'field', 'facetDetail', 'field')
  b.wire('facetDetail', 'field', 'shade', 'field')
  b.wire('palette', 'palette', 'shade', 'paletteIn')
  b.wire('shade', 'frame', 'soften', 'frame')
  return b.finish('soften')
}

function copperCircuitTide(): AudioReleaseSeed {
  const b = new AudioReleaseBuilder('Copper Circuit Tide', ['matrix'], ['#020e13', '#22a38f', '#ffb16b'])
  b.node('circuit', 'Truchet', { lattice: 'hex', motif: 'hexArcs', cells: 2.7, seed: 422 })
  b.map('traceWidth', 'band', 'level', 0.055, 0.17)
  b.map('drift', 'energy', 'result', 0.025, 0.65)
  b.node('warpNoise', 'FieldNoise', { speed: 0.1, scale: 0.2, octaves: 2, seed: 47 })
  // Field Transform pushes in pixels, not a normalised amount. Cross a whole
  // sample during the build so the bend survives small LED resolutions.
  b.map('tension', 'buildup', 'result', 0.08, 3.8)
  b.node('bend', 'FieldTransform')
  b.node('shade', 'FieldToFrame')
  b.node('echo', 'FrameFeedback', { delayFrames: 3, fade: 0.24, blendMode: 'screen' })
  b.map('dropEcho', 'dropEnvelope', 'result', 0.05, 0.56)
  b.wire('song', 'drop', 'circuit', 'reroll')
  b.wire('traceWidth', 'result', 'circuit', 'lineWidth')
  b.wire('drift', 'result', 'circuit', 'scroll')
  b.wire('circuit', 'field', 'bend', 'field')
  b.wire('warpNoise', 'field', 'bend', 'dx')
  b.wire('warpNoise', 'field', 'bend', 'dy')
  b.wire('tension', 'result', 'bend', 'strength')
  b.wire('bend', 'field', 'shade', 'field')
  b.wire('palette', 'palette', 'shade', 'paletteIn')
  b.wire('shade', 'frame', 'echo', 'frame')
  b.wire('dropEcho', 'result', 'echo', 'amount')
  return b.finish('echo')
}

function chromafluidCathedral(): AudioReleaseSeed {
  const b = new AudioReleaseBuilder('Chromafluid Cathedral', ['matrix'], ['#080414', '#803cca', '#ffc9a5'])
  b.node('fluid', 'FluidSim', { injectY: 0.76, dissipation: 0.035, diffusion: 0.0001, buoyancy: 0.45 })
  b.map('bassDye', 'vibe', 'bassAtt', 0.16, 0.82, 0, 2.5)
  b.map('stereoSource', 'stereo', 'balance', 0.22, 0.78)
  b.map('fluidMotion', 'energy', 'result', 3, 10)
  b.node('forceX', 'FieldNoise', { speed: 0.1, scale: 0.24, octaves: 2, seed: 311 })
  b.node('forceY', 'FieldNoise', { speed: 0.08, scale: 0.27, octaves: 2, seed: 617 })
  b.node('cathedral', 'FieldSymmetry', { group: 'p6m', cells: 1.1, spin: 2 })
  b.map('vaults', 'buildup', 'result', 1.1, 2.3)
  b.map('dropInjection', 'dropEnvelope', 'result', 0, 0.65)
  b.node('dyeSum', 'Math', { mathOp: 'add' })
  b.node('dyeLimit', 'Clamp', { min: 0, max: 1 })
  b.node('shade', 'FieldToFrame')
  b.node('dyeDetail', 'FieldLevels', { low: 0, high: 0.55 })
  b.wire('bassDye', 'result', 'dyeSum', 'a')
  b.wire('dropInjection', 'result', 'dyeSum', 'b')
  b.wire('dyeSum', 'result', 'dyeLimit', 'value')
  b.wire('dyeLimit', 'result', 'fluid', 'inject')
  b.wire('stereoSource', 'result', 'fluid', 'injectX')
  b.wire('fluidMotion', 'result', 'fluid', 'quality')
  b.wire('forceX', 'field', 'fluid', 'forceX')
  b.wire('forceY', 'field', 'fluid', 'forceY')
  b.wire('song', 'drop', 'fluid', 'trigger')
  b.wire('fluid', 'field', 'cathedral', 'field')
  b.wire('vaults', 'result', 'cathedral', 'cells')
  b.wire('cathedral', 'field', 'dyeDetail', 'field')
  b.wire('dyeDetail', 'field', 'shade', 'field')
  b.wire('palette', 'palette', 'shade', 'paletteIn')
  return b.finish('shade')
}

function myceliumCrescendo(): AudioReleaseSeed {
  const b = new AudioReleaseBuilder('Mycelium Crescendo', ['matrix'], ['#04100d', '#509c64', '#f5c97d'])
  b.node('organism', 'TuringField', { scales: 3, baseRadius: 1, seed: 424 })
  b.map('growth', 'energy', 'result', 1, 4)
  b.map('branching', 'buildup', 'result', 0.025, 0.085)
  b.node('veins', 'FieldLevels', { high: 0.94 })
  b.map('reveal', 'dropEnvelope', 'result', 0.12, 0.38)
  b.node('shade', 'FieldToFrame')
  b.node('soften', 'Blur2D', { amount: 0.065 })
  // The Turing field settles into still veins; a slow wrapped drift keeps the
  // colony moving, and the Music Player's motion clock sets its pace.
  b.node('drift', 'FrameTransform', { mode: 'smooth', edgeMode: 'wrap', sampling: 'bilinear', offsetXRate: 3, offsetYRate: 1.8 })
  b.wire('song', 'drop', 'organism', 'reset')
  b.wire('growth', 'result', 'organism', 'speed')
  b.wire('branching', 'result', 'organism', 'stepSize')
  b.wire('organism', 'field', 'veins', 'field')
  b.wire('reveal', 'result', 'veins', 'low')
  b.wire('veins', 'field', 'shade', 'field')
  b.wire('palette', 'palette', 'shade', 'paletteIn')
  b.wire('shade', 'frame', 'soften', 'frame')
  b.wire('soften', 'frame', 'drift', 'frame')
  return b.finish('drift')
}

function harmonicLanternLoom(): AudioReleaseSeed {
  const b = new AudioReleaseBuilder('Harmonic Lantern Loom', ['matrix'], ['#9aaaff', '#e0bfff', '#fff0cc'])
  // The cloth: indigo threads slide sideways through still violet ones.
  b.node('indigo', 'CustomPalette', { colors: ['#060318', '#3428c8', '#060318'], positions: [0.2, 0.5, 0.8] })
  b.node('violet', 'CustomPalette', { colors: ['#060318', '#6a26c0', '#060318'], positions: [0.2, 0.5, 0.8] })
  b.map('weave', 'energy', 'result', 0.02, 0.5)
  b.node('warp', 'PaletteGradient', { angle: 0, repeat: 3 })
  b.node('weft', 'PaletteGradient', { angle: 90, repeat: 3 })
  b.node('cloth', 'Blend', { blendMode: 'lighten', amount: 1 })
  // The lanterns hang on every other crossing. The thread spacing seen along a
  // diagonal is the same three repeats, and a diagonal runs at half the warp's
  // speed, so each lantern rides its own thread.
  b.map('ride', 'energy', 'result', 0.01, 0.25)
  b.node('row1', 'GradientField', { gradientType: 'linear', angle: 45, repeat: 3 })
  b.node('row2', 'GradientField', { gradientType: 'linear', angle: 315, repeat: 3 })
  b.node('from1', 'FieldMath', { fieldOp: 'difference', value: 0.5 })
  b.node('from2', 'FieldMath', { fieldOp: 'difference', value: 0.5 })
  b.node('crossings', 'FieldMath', { fieldOp: 'add' })
  b.node('glow', 'CustomPalette', { colors: ['#ffffff', '#c0c0c0', '#000000'], positions: [0, 0.4, 1] })
  // The voice widens the lanterns, a build swells them and a drop opens them wide.
  b.node('voice', 'Smooth', { response: 0.08, fall: 0.45 })
  b.node('swell', 'Expression', { formula: '0.3*a + 0.5*b' })
  b.node('flame', 'Expression', { formula: '0.45 + 0.15*a + b' })
  b.node('lanterns', 'FieldToFrame')
  // A confident pitch slides their light from amber towards rose.
  b.node('confidentPitch', 'Compare', { b: 0.55 })
  b.node('safeNote', 'Switch', { a: 57 })
  b.node('noteGlide', 'Smooth', { response: 1 })
  b.map('noteColor', 'noteGlide', 'result', 0, 1, 40, 84)
  b.node('tint', 'GradientSampler', { rA: 255, gA: 150, bA: 20, rB: 255, gB: 70, bB: 60, mixMode: 'rgb' })
  b.node('paper', 'SolidColor')
  b.node('hang', 'Blend', { blendMode: 'normal', amount: 1 })
  b.wire('indigo', 'palette', 'warp', 'paletteIn')
  b.wire('violet', 'palette', 'weft', 'paletteIn')
  b.wire('weave', 'result', 'warp', 'speed')
  b.wire('warp', 'frame', 'cloth', 'a')
  b.wire('weft', 'frame', 'cloth', 'b')
  b.wire('ride', 'result', 'row1', 'speed')
  b.wire('ride', 'result', 'row2', 'speed')
  b.wire('row1', 'field', 'from1', 'a')
  b.wire('row2', 'field', 'from2', 'a')
  b.wire('from1', 'field', 'crossings', 'a')
  b.wire('from2', 'field', 'crossings', 'b')
  b.wire('glow', 'palette', 'lanterns', 'paletteIn')
  b.wire('features', 'vocals', 'voice', 'value')
  b.wire('voice', 'result', 'flame', 'a')
  b.wire('buildup', 'result', 'swell', 'a')
  b.wire('dropEnvelope', 'result', 'swell', 'b')
  b.wire('swell', 'result', 'flame', 'b')
  b.wire('crossings', 'field', 'lanterns', 'field')
  b.wire('flame', 'result', 'lanterns', 'high')
  b.wire('pitch', 'confidence', 'confidentPitch', 'a')
  b.wire('confidentPitch', 'result', 'safeNote', 'select')
  b.wire('pitch', 'note', 'safeNote', 'b')
  b.wire('safeNote', 'result', 'noteGlide', 'value')
  b.wire('noteColor', 'result', 'tint', 't')
  b.wire('tint', 'color', 'paper', 'color')
  b.wire('cloth', 'frame', 'hang', 'a')
  b.wire('paper', 'frame', 'hang', 'b')
  b.wire('lanterns', 'frame', 'hang', 'mask')
  return b.finish('hang')
}

function abyssalJuliaBloom(): AudioReleaseSeed {
  const b = new AudioReleaseBuilder('Abyssal Julia Bloom', ['matrix'], ['#020c21', '#35b8b0', '#ff987b'])
  b.node('reef', 'FractalField', { fractalType: 'julia', cRe: -0.745, cIm: 0.19, iterations: 28, smooth: true })
  b.map('vocalIslands', 'features', 'vocals', 0.14, 0.225)
  // Depth is doublings: 1.05x to 2.75x as the build-up rises. The drop pulls
  // the dive back toward 0.78x (-0.36 doublings): Out Min follows the dive,
  // and the drop envelope is how far along the way to Out Max the depth sits.
  b.map('dive', 'buildup', 'result', 0.07, 1.46)
  b.node('pullback', 'MapRange', { outMax: -0.36 })
  b.node('turn', 'FieldTransform', { edgeMode: 'wrap' })
  b.map('current', 'energy', 'result', 1.2, 14)
  b.node('colour', 'PaletteTransform')
  b.map('mood', 'song', 'valence', -0.08, 0.12)
  b.node('shade', 'FieldToFrame')
  b.wire('vocalIslands', 'result', 'reef', 'cIm')
  b.wire('dive', 'result', 'pullback', 'outMin')
  b.wire('dropEnvelope', 'result', 'pullback', 'value')
  b.wire('pullback', 'result', 'reef', 'depth')
  b.wire('reef', 'field', 'turn', 'field')
  b.wire('current', 'result', 'turn', 'spin')
  b.wire('palette', 'palette', 'colour', 'paletteIn')
  b.wire('mood', 'result', 'colour', 'offset')
  b.wire('turn', 'field', 'shade', 'field')
  b.wire('colour', 'palette', 'shade', 'paletteIn')
  return b.finish('shade')
}

function opalResonanceBasin(): AudioReleaseSeed {
  const b = new AudioReleaseBuilder('Opal Resonance Basin', ['matrix'], ['#040c21', '#628cda', '#bbfff0'])
  b.node('water', 'WaveSim', { wrapEdges: true, halfDuplex: false })
  b.node('splashTrigger', 'Logic', { logicOp: 'or' })
  b.node('impact', 'Math', { mathOp: 'max' })
  b.map('splash', 'impact', 'result', 0.22, 1)
  // Wave Sim takes whole solver steps per frame. Two to seven steps under a
  // 13x level gain turned the wrapped interference left by earlier splashes
  // into full-contrast speckle that changed completely every frame. One to
  // three steps, rings that die out between beats and a gentler gain keep
  // each beat's ring readable; the feedback carries it from frame to frame.
  b.map('waveSpeed', 'energy', 'result', 1, 3.99)
  b.map('resonance', 'buildup', 'result', 0.94, 0.975)
  b.node('basin', 'FieldSymmetry', { group: 'p4m', cells: 1, spin: 1.8 })
  b.node('waveDetail', 'FieldLevels', { low: 0, high: 0.2 })
  b.map('stereoTurn', 'stereo', 'balance', -14, 14)
  b.node('shade', 'FieldToFrame')
  b.node('glide', 'FrameFeedback', { delayFrames: 1, fade: 0, amount: 0.6, blendMode: 'normal' })
  b.wire('beat', 'beat', 'splashTrigger', 'a')
  b.wire('song', 'drop', 'splashTrigger', 'b')
  b.wire('splashTrigger', 'result', 'water', 'trigger')
  b.wire('perc', 'kick', 'impact', 'a')
  b.wire('dropEnvelope', 'result', 'impact', 'b')
  b.wire('splash', 'result', 'water', 'impulse')
  b.wire('waveSpeed', 'result', 'water', 'speed')
  b.wire('resonance', 'result', 'water', 'damping')
  b.wire('water', 'field', 'basin', 'field')
  b.wire('stereoTurn', 'result', 'basin', 'rotation')
  b.wire('basin', 'field', 'waveDetail', 'field')
  b.wire('waveDetail', 'field', 'shade', 'field')
  b.wire('palette', 'palette', 'shade', 'paletteIn')
  b.wire('shade', 'frame', 'glide', 'frame')
  return b.finish('glide')
}

export const RELEASE_AUDIO_A_SEEDS: AudioReleaseSeed[] = [
  noctilucentOrigami(), copperCircuitTide(), chromafluidCathedral(), myceliumCrescendo(),
  harmonicLanternLoom(), abyssalJuliaBloom(), opalResonanceBasin(),
]
