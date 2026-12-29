import { AudioReleaseBuilder, type AudioReleaseSeed } from './audioReleaseBuilder'

/** These are musical scenes: each engine has its own build and drop gesture. */
export const RELEASE_AUDIO_A_DESCRIPTIONS: Record<string, string> = {
  'Noctilucent Origami': 'A zigzag-pleated sheet of paper, night blue on one side and coral on the other. Bass works the folds open and shut, loudness slides the sheet along, a build deepens its shadows, and a drop spreads the coral side.',
  'Copper Circuit Tide': 'Copper and jade hexagonal circuits drift across the panel. Treble adds fine detail, builds bend the circuits, and drops reconnect the maze with a fading echo.',
  'Chromafluid Cathedral': 'Pointed arches of liquid colour, one inside the other. The colours travel through the arches, faster when the music is loud, and bass bends them. Builds crowd more arches in; drops throw them wide.',
  'Mycelium Crescendo': 'Moss and amber Turing labyrinths grow slowly in quiet passages. Builds accelerate their fine structure; drops seed a new organism and briefly reveal its bright veins.',
  'Harmonic Lantern Loom': 'Amber paper lanterns hang on every other crossing of an indigo and violet weave and ride its threads sideways, faster when the music is loud. The voice widens the lanterns, pitch tints them from amber to rose, builds swell them, and drops open them wide.',
  'Abyssal Julia Bloom': 'An indigo and seafoam Julia reef slowly turns with the music. Vocals reshape its islands, builds dive inward, and drops pull the camera back into a broad coral bloom.',
  'Opal Resonance Basin': 'Opal bands of pink, mint and violet travel out across a bowl, faster when the music is loud. Each beat sends a ripple through the stone, builds extend its resonance, and drops send a stronger one.',
}

function noctilucentOrigami(): AudioReleaseSeed {
  const b = new AudioReleaseBuilder('Noctilucent Origami', ['matrix', 'ring'], ['#030a16', '#16bbaa', '#ff927d'])
  // Slanted pleats mirrored strip by strip make the zigzag of a folded sheet.
  // The slant is how far the sheet is folded: bass works it open and shut.
  b.node('breath', 'Smooth', { response: 0.12, fall: 0.45 })
  b.wire('fft', 'bass', 'breath', 'value')
  b.map('fold', 'breath', 'result', 76, 59, 0.2, 0.8)
  b.map('glide', 'energy', 'result', 0.008, 0.2)
  b.node('pleats', 'GradientField', { gradientType: 'linear', repeat: 2 })
  b.wire('fold', 'result', 'pleats', 'angle').wire('glide', 'result', 'pleats', 'speed')
  // Mirrored across only: a cell that also repeats down the panel tears wherever the pleats do not fit it.
  b.node('sheet', 'FieldTransform', { strength: 0, tilesX: 2, tilesY: 1, edgeMode: 'mirror', sampling: 'nearest' })
  b.wire('pleats', 'field', 'sheet', 'field')
  // Two sides of the paper, each shaded from its crease: night blue to ice, wine to coral.
  b.node('paper', 'CustomPalette', { colors: ['#06124a', '#1470b0', '#78d8e8', '#3a0a3c', '#c83c64', '#f0a088'], positions: [0, 0.3, 0.52, 0.56, 0.8, 1] })
  b.node('shade', 'FieldToFrame', { brightness: 0.85 })
  // A build deepens the shadowed side; a drop stretches the lit coral side across the paper.
  b.map('shadow', 'buildup', 'result', 0, 0.3)
  b.map('seams', 'dropEnvelope', 'result', 1, 0.85)
  b.wire('sheet', 'field', 'shade', 'field').wire('paper', 'palette', 'shade', 'paletteIn').wire('shadow', 'result', 'shade', 'low').wire('seams', 'result', 'shade', 'high')
  return b.finish('shade')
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

/** Nested pointed arches of liquid colour: the light travels through them, and a slow cloud bends them. */
function chromafluidCathedral(): AudioReleaseSeed {
  const b = new AudioReleaseBuilder('Chromafluid Cathedral', ['matrix'], ['#080414', '#803cca', '#ffc9a5'])
  // The farther of two pier feet at every point: circles from each side that meet in a pointed arch.
  b.node('leftFoot', 'Constant', { value: '0.5 - 0.3*min(1, h/w)' })
  b.node('rightFoot', 'Constant', { value: '0.5 + 0.3*min(1, h/w)' })
  b.node('leftPier', 'ShapeField', { fieldMode: 'falloff', cy: 1, size: 0.01, range: 2 })
  b.node('rightPier', 'ShapeField', { fieldMode: 'falloff', cy: 1, size: 0.01, range: 2 })
  b.wire('leftFoot', 'value', 'leftPier', 'cx').wire('rightFoot', 'value', 'rightPier', 'cx')
  b.node('vault', 'FieldMath', { fieldOp: 'max' })
  b.wire('leftPier', 'field', 'vault', 'a').wire('rightPier', 'field', 'vault', 'b')
  // Bass bends the arches: the one response to a hit.
  b.node('bass', 'Smooth', { response: 0.08, fall: 0.4 })
  b.wire('fft', 'bass', 'bass', 'value')
  b.map('swirl', 'bass', 'result', 1.5, 5.5, 0.2, 0.9)
  b.node('current', 'FieldNoise', { speed: 0.12, scale: 0.24, octaves: 2, seed: 311 })
  b.node('fluid', 'FieldTransform', { edgeMode: 'mirror' })
  b.wire('vault', 'field', 'fluid', 'field').wire('swirl', 'result', 'fluid', 'strength')
  b.wire('current', 'field', 'fluid', 'dx').wire('current', 'field', 'fluid', 'dy')
  // Loudness sets how fast the colours travel through the arches.
  b.node('chroma', 'CustomPalette', {
    colors: ['#803cca', '#ff4a90', '#ffc9a5', '#30081e', '#10c0b0', '#2040d0', '#0a0430', '#803cca'],
    positions: [0, 1 / 7, 2 / 7, 3 / 7, 4 / 7, 5 / 7, 6 / 7, 1],
  })
  // Its own slow follower: the shared drive is already full on calm music at close range.
  b.node('slow', 'Smooth', { response: 1.2 })
  b.wire('features', 'loudness', 'slow', 'value')
  b.map('procession', 'slow', 'result', 0.03, 0.3, 0.02, 0.6)
  b.node('travel', 'Wave', { waveform: 'sawtooth' })
  b.node('dye', 'PaletteTransform')
  b.wire('procession', 'result', 'travel', 'frequency').wire('travel', 'result', 'dye', 'offset')
  b.wire('chroma', 'palette', 'dye', 'paletteIn')
  // One trip through the palette spans the panel. A build crowds more arches in; a drop throws them wide.
  b.map('crowd', 'buildup', 'result', 1, 0.65)
  b.map('fling', 'dropEnvelope', 'result', 0, 0.6)
  b.node('open', 'Math', { mathOp: 'add' })
  b.wire('crowd', 'result', 'open', 'a').wire('fling', 'result', 'open', 'b')
  b.node('span', 'Math', { mathOp: 'multiply', b: 'min(1, 0.55*max(w/h, h/w))' })
  b.wire('open', 'result', 'span', 'a')
  b.node('shade', 'FieldToFrame')
  b.wire('fluid', 'field', 'shade', 'field').wire('dye', 'palette', 'shade', 'paletteIn').wire('span', 'result', 'shade', 'high')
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
  // Wave Sim takes whole solver steps per frame. More than three, or rings
  // that outlast the beat, leave full-contrast speckle that changes every frame.
  b.map('waveSpeed', 'energy', 'result', 1, 3.99)
  b.map('resonance', 'buildup', 'result', 0.94, 0.985)
  b.node('basin', 'FieldSymmetry', { group: 'p4m', cells: 1, spin: 1.8 })
  b.map('stereoTurn', 'stereo', 'balance', -14, 14)
  b.node('waveDetail', 'FieldLevels', { low: 0, high: 0.4 })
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
  // The stone: bowl-shaped bands bent by a slow cloud, in a closed opal palette.
  b.node('cloud', 'FieldNoise', { speed: 0.12, scale: 0.3, octaves: 1, seed: 47 })
  b.node('veins', 'FieldLevels', { low: 0.3, high: 0.7 })
  b.wire('cloud', 'field', 'veins', 'field')
  b.node('bowl', 'GradientField', { gradientType: 'radial', repeat: 1 })
  b.node('stone', 'FieldMath', { fieldOp: 'mix', t: 0.3 })
  b.wire('bowl', 'field', 'stone', 'a').wire('veins', 'field', 'stone', 'b')
  // A wave lifts the stone's value, so each ring slides the colours along.
  b.map('strike', 'dropEnvelope', 'result', 0.22, 0.42)
  b.node('ringed', 'FieldMath', { fieldOp: 'mix', t: 0.22 })
  b.wire('strike', 'result', 'ringed', 't')
  b.wire('stone', 'field', 'ringed', 'a').wire('waveDetail', 'field', 'ringed', 'b')
  b.node('opal', 'CustomPalette', { colors: ['#f088b4', '#c8e0d8', '#28a898', '#142860', '#7c58d0', '#e088b0', '#40a8b0', '#f088b4'], positions: [0, 0.14, 0.28, 0.42, 0.56, 0.7, 0.84, 1] })
  // The colours run round the closed palette, so the bands travel out from the middle, faster when loud.
  b.map('shimmer', 'energy', 'result', 0.02, 0.3)
  b.node('travel', 'Wave', { waveform: 'sawtooth', amplitude: 1 })
  b.wire('shimmer', 'result', 'travel', 'frequency')
  b.map('outward', 'travel', 'result', 1, 0)
  b.node('play', 'PaletteTransform')
  b.wire('opal', 'palette', 'play', 'paletteIn').wire('outward', 'result', 'play', 'offset')
  b.node('shade', 'FieldToFrame', { low: 0.05, high: 0.85, brightness: 0.85 })
  b.wire('ringed', 'field', 'shade', 'field').wire('play', 'palette', 'shade', 'paletteIn')
  return b.finish('shade')
}

export const RELEASE_AUDIO_A_SEEDS: AudioReleaseSeed[] = [
  noctilucentOrigami(), copperCircuitTide(), chromafluidCathedral(), myceliumCrescendo(),
  harmonicLanternLoom(), abyssalJuliaBloom(), opalResonanceBasin(),
]
