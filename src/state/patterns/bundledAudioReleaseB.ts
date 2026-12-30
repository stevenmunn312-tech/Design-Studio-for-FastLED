import { AudioReleaseBuilder, type AudioReleaseSeed } from './audioReleaseBuilder'
import { METER_TO_LOUDNESS } from '../../audio/stereoLevels'

function pitchHold(
  b: AudioReleaseBuilder, id: string, port: string, confidence: string,
  triggerSource: string, triggerHandle: string, fallback: number,
): string {
  b.node(`${id}Confident`, 'Compare', { b: 0.55 })
  b.wire('pitch', confidence, `${id}Confident`, 'a')
  b.node(`${id}Fallback`, 'Switch', { a: fallback })
  b.wire('pitch', port, `${id}Fallback`, 'b').wire(`${id}Confident`, 'result', `${id}Fallback`, 'select')
  b.node(`${id}Trigger`, 'Logic', { logicOp: 'and' })
  b.wire(triggerSource, triggerHandle, `${id}Trigger`, 'a').wire(`${id}Confident`, 'result', `${id}Trigger`, 'b')
  b.node(id, 'SampleHold')
  b.wire(`${id}Fallback`, 'result', id, 'value').wire(`${id}Trigger`, 'result', id, 'trigger')
  return id
}

function shade(b: AudioReleaseBuilder, source: string): string {
  b.node('shade', 'FieldToFrame')
  b.wire(source, 'field', 'shade', 'field').wire('palette', 'palette', 'shade', 'paletteIn')
  return 'shade'
}

/** Wine velvet hanging in upright folds, with a warm sheen along each crest. */
function resonantVelvet(): AudioReleaseSeed {
  const b = new AudioReleaseBuilder('Resonant Velvet', ['matrix'], ['#1c0010', '#b01040', '#ffc8a0'])
  // Its own slow follower: the shared drive is already full on calm music at close range.
  b.node('slow', 'Smooth', { response: 1.2 })
  b.wire('features', 'loudness', 'slow', 'value')
  b.map('sway', 'slow', 'result', 0.008, 0.28, 0.02, 0.3)
  b.node('folds', 'GradientField', { angle: 0, repeat: 2 })
  b.wire('sway', 'result', 'folds', 'speed')
  b.node('pleats', 'FieldMath', { fieldOp: 'difference', value: 0.5 })
  b.wire('folds', 'field', 'pleats', 'a')
  // Bass swings the cloth: the one response to a hit. A drop throws it further.
  b.node('hang', 'FieldNoise', { speed: 0.12, scale: 0.2, octaves: 1, seed: 47 })
  b.node('swing', 'FieldLevels', { low: 0.25, high: 0.75 })
  b.wire('hang', 'field', 'swing', 'field')
  b.node('bass', 'Smooth', { response: 0.08, fall: 0.3 })
  b.wire('fft', 'bass', 'bass', 'value')
  b.map('swell', 'bass', 'result', 1.2, 6.5, 0.2, 0.9)
  b.map('fling', 'dropEnvelope', 'result', 0, 3)
  b.node('throw', 'Math', { mathOp: 'add' })
  b.wire('swell', 'result', 'throw', 'a').wire('fling', 'result', 'throw', 'b')
  b.node('drape', 'FieldTransform', { edgeMode: 'mirror' })
  b.wire('pleats', 'field', 'drape', 'field').wire('swing', 'field', 'drape', 'dx').wire('throw', 'result', 'drape', 'strength')
  b.node('velvet', 'CustomPalette', {
    colors: ['#1c0010', '#5a0428', '#b01040', '#f05070', '#ffc8a0'], positions: [0, 0.35, 0.65, 0.88, 1],
  })
  // A build brings out the sheen on the crests.
  b.map('sheen', 'buildup', 'result', 0.5, 0.38)
  b.node('cloth', 'FieldToFrame')
  b.wire('drape', 'field', 'cloth', 'field').wire('velvet', 'palette', 'cloth', 'paletteIn').wire('sheen', 'result', 'cloth', 'high')
  return b.finish('cloth')
}

function silkAttractor(): AudioReleaseSeed {
  const b = new AudioReleaseBuilder('Silk Attractor', ['matrix'], ['#040d16', '#38bfbb', '#f4d49a'])
  // The attractor: a point that wanders round the middle, with the cloth drawn in rings about it.
  b.node('orbitX', 'Wave', { waveform: 'sine', frequency: 1 / 19 })
  b.node('orbitY', 'Wave', { waveform: 'sine', frequency: 1 / 23, phase: 0.25 })
  b.map('eyeX', 'orbitX', 'result', 0.3, 0.7)
  b.map('eyeY', 'orbitY', 'result', 0.3, 0.7)
  b.map('draw', 'energy', 'result', 0.02, 0.2)
  b.node('rings', 'GradientField', { gradientType: 'radial', repeat: 2 })
  b.wire('eyeX', 'result', 'rings', 'cx').wire('eyeY', 'result', 'rings', 'cy').wire('draw', 'result', 'rings', 'speed')
  b.node('ridge', 'FieldMath', { fieldOp: 'difference', value: 0.5 })
  b.wire('rings', 'field', 'ridge', 'a')
  b.node('threads', 'FieldLevels', { low: 0, high: 0.5 })
  b.wire('ridge', 'field', 'threads', 'field')
  // A slow cloud folds the rings into draped cloth. The one beat response: each beat deepens the folds.
  b.node('drape', 'FieldNoise', { speed: 0.12, scale: 0.3, octaves: 2, seed: 47 })
  b.node('beatSwell', 'Envelope', { attack: 0.08, decay: 0.4 })
  b.wire('beat', 'beat', 'beatSwell', 'trigger')
  b.map('foldDepth', 'beatSwell', 'result', 5, 7)
  const zoom = b.map('open', 'dropEnvelope', 'result', 1, 1.2)
  const tilt = b.map('tilt', 'stereo', 'balance', -8, 8)
  b.node('cloth', 'FieldTransform', { edgeMode: 'mirror' })
  b.wire('threads', 'field', 'cloth', 'field').wire('drape', 'field', 'cloth', 'dx').wire('drape', 'field', 'cloth', 'dy')
  b.wire('foldDepth', 'result', 'cloth', 'strength').wire(zoom, 'result', 'cloth', 'zoom').wire(tilt, 'result', 'cloth', 'angle')
  b.node('silk', 'CustomPalette', { colors: ['#03222c', '#0a5a66', '#38bfbb', '#f0dca0', '#ffb84a'], positions: [0, 0.3, 0.6, 0.85, 1] })
  const sheen = b.map('sheen', 'buildup', 'result', 1, 0.7)
  b.node('shade', 'FieldToFrame', { brightness: 0.88 })
  b.wire('cloth', 'field', 'shade', 'field').wire('silk', 'palette', 'shade', 'paletteIn').wire(sheen, 'result', 'shade', 'high')
  return b.finish('shade')
}

function moonflowerRelease(): AudioReleaseSeed {
  const b = new AudioReleaseBuilder('Moonflower Release', ['matrix'], ['#12091d', '#9857cc', '#ffd4b0'])
  // At size 0.5 a lobe reaches the matrix edge at A and B of 1. The flower
  // turns anticlockwise at 1.5 rad/s (85.94 degrees/s) per unit of motion.
  b.node('flower', 'ShapeField', {
    shape: 'superformula', size: 0.5, softness: 0.015,
    symmetry: 8, n1: 0.55, n2: 1.35, n3: 1.35, a: 0.82, b: 0.82,
  })
  b.node('flowerSpin', 'Math', { mathOp: 'multiply', b: -85.94 })
  b.wire('motion', 'result', 'flowerSpin', 'a').wire('flowerSpin', 'result', 'flower', 'spin')
  const opening = b.map('petalOpening', 'buildup', 'result', 0.4, 1.2)
  const breath = b.map('petalBreath', 'fft', 'bass', 0.72, 1.06)
  b.wire(opening, 'result', 'flower', 'n1').wire(breath, 'result', 'flower', 'a').wire(breath, 'result', 'flower', 'b')
  // Multiply the silhouette by a radial palette field to keep its interior textured.
  b.node('radial', 'GradientField', { gradientType: 'radial', repeat: 3 })
  // Offset 0 to 1 passes the three rings once a bar and wraps without a seam.
  const ringTravel = b.map('ringTravel', 'phase', 'bar', 0, 1)
  b.wire(ringTravel, 'result', 'radial', 'offset')
  b.node('texture', 'FieldMath', { fieldOp: 'multiply' })
  b.wire('flower', 'field', 'texture', 'a').wire('radial', 'field', 'texture', 'b')
  const frame = shade(b, 'texture')
  const zoom = b.map('bloom', 'dropEnvelope', 'result', 1, 1.5)
  b.node('blooming', 'FrameTransform', { mode: 'smooth', edgeMode: 'clamp', sampling: 'bilinear' })
  b.wire(frame, 'frame', 'blooming', 'frame').wire(zoom, 'result', 'blooming', 'scale')
  return b.finish('blooming')
}

function interferenceLoom(): AudioReleaseSeed {
  const b = new AudioReleaseBuilder('Interference Loom', ['matrix'], ['#050e1f', '#1d8dcc', '#f29dca'])
  b.node('weave', 'GeometryField', { formulaType: 'lissajousField', freqA: 3, freqB: 2, thickness: 0.14 })
  b.wire('motion', 'result', 'weave', 'speed')
  const width = b.map('weaveWidth', 'buildup', 'result', 0.14, 0.24)
  b.wire(width, 'result', 'weave', 'thickness')
  pitchHold(b, 'heldMode', 'note', 'confidence', 'song', 'downbeat', 60)
  // Low integer ratios respect the field node's 48-sample curve budget.
  const frequency = b.map('weaveFrequency', 'heldMode', 'result', 2, 3, 42, 84)
  b.node('integerMode', 'Function', { fn: 'round' })
  b.wire(frequency, 'result', 'integerMode', 'x').wire('integerMode', 'result', 'weave', 'freqA')
  const tilt = b.map('dropTurn', 'dropEnvelope', 'result', 0, 60)
  b.node('rotateWeave', 'FieldTransform', { edgeMode: 'wrap' })
  b.wire('weave', 'field', 'rotateWeave', 'field').wire(tilt, 'result', 'rotateWeave', 'angle')
  const frame = shade(b, 'rotateWeave')
  b.node('silkTrails', 'Trails', { decay: 0.34 })
  b.wire(frame, 'frame', 'silkTrails', 'frame')
  const decay = b.map('tail', 'vibe', 'trebleAtt', 0.28, 0.6, 0, 2.5)
  b.wire(decay, 'result', 'silkTrails', 'decay')
  return b.finish('silkTrails')
}

function stringMeteorPact(): AudioReleaseSeed {
  const b = new AudioReleaseBuilder('String Meteor Pact', ['string'], ['#06121c', '#0a8fbd', '#ffb77a'])
  b.node('meteors', 'StringParticles', { mode: 'meteors', track: 'row', count: 32, bed: 0.46, trail: 0.5, seed: 841 })
  b.wire('palette', 'palette', 'meteors', 'paletteIn')
  // Slow enough to watch a head cross: any faster and it skips LEDs. Its own
  // slow follower, because the shared drive is full on most driving music.
  b.node('flightSlow', 'Smooth', { response: 0.8 }).wire('features', 'loudness', 'flightSlow', 'value')
  b.map('flight', 'flightSlow', 'result', 0.02, 0.36, 0, 0.3)
  const dropSpeed = b.map('dropSpeed', 'dropEnvelope', 'result', 0, 0.3)
  b.node('launchSpeed', 'Math', { mathOp: 'add' })
  b.wire('flight', 'result', 'launchSpeed', 'a').wire(dropSpeed, 'result', 'launchSpeed', 'b')
  b.wire('launchSpeed', 'result', 'meteors', 'speed')
  // A beat or drop launches a head and its counter-moving debris.
  b.node('launch', 'Logic', { logicOp: 'or' })
  b.wire('beat', 'beat', 'launch', 'a').wire('song', 'drop', 'launch', 'b')
  b.wire('launch', 'result', 'meteors', 'trigger')
  const spawn = b.map('dust', 'band', 'level', 0.01, 0.06)
  // A buildup stretches the short tails until they reach across the string.
  const trail = b.map('chargingTail', 'buildup', 'result', 0.52, 0.9)
  b.wire(spawn, 'result', 'meteors', 'spawn').wire(trail, 'result', 'meteors', 'trail')
  return b.finish('meteors')
}

function stringStereoLanterns(): AudioReleaseSeed {
  const b = new AudioReleaseBuilder('String Stereo Lanterns', ['string'], ['#16091c', '#c84b7c', '#ffd2a0'])
  b.node('coolPalette', 'Poline', { anchorA: '#041b20', anchorB: '#29aaa8', anchorC: '#b2e5ff', points: 6 })
  b.node('warm', 'Scanner', { width: 2, trail: 0.61, axis: 'horizontal' })
  b.node('cool', 'Scanner', { width: 2, trail: 0.61, axis: 'horizontal' })
  b.wire('palette', 'palette', 'warm', 'paletteIn').wire('coolPalette', 'palette', 'cool', 'paletteIn')
  // Full speed at the channel level that filled the meter when this was tuned.
  const fullSpeedLevel = 1 / METER_TO_LOUDNESS
  const leftSpeed = b.map('leftSpeed', 'stereo', 'left', 0.035, 0.6, 0, fullSpeedLevel)
  const rightSpeed = b.map('rightSpeed', 'stereo', 'right', 0.035, 0.6, 0, fullSpeedLevel)
  const width = b.map('lanternWidth', 'buildup', 'result', 1.4, 7)
  b.wire(leftSpeed, 'result', 'warm', 'speed').wire(rightSpeed, 'result', 'cool', 'speed')
  b.wire(width, 'result', 'warm', 'width').wire(width, 'result', 'cool', 'width')
  b.node('reverse', 'FrameTransform', { flipX: true })
  b.wire('cool', 'frame', 'reverse', 'frame')
  b.node('lanterns', 'Blend', { blendMode: 'screen', amount: 0.5 })
  b.wire('warm', 'frame', 'lanterns', 'a').wire('reverse', 'frame', 'lanterns', 'b')
  const balance = b.map('balance', 'stereo', 'balance', 0.22, 0.9)
  b.wire(balance, 'result', 'lanterns', 'amount')
  b.node('burst', 'StringParticles', { mode: 'meteors', track: 'row', count: 24, bed: 0, spawn: 0.01, trail: 0.55, seed: 843 })
  b.wire('coolPalette', 'palette', 'burst', 'paletteIn').wire('song', 'drop', 'burst', 'trigger')
  const burstSpeed = b.map('burstSpeed', 'dropEnvelope', 'result', 0.16, 0.9)
  b.wire(burstSpeed, 'result', 'burst', 'speed')
  b.node('celebration', 'Blend', { blendMode: 'add', amount: 0.65 })
  b.wire('lanterns', 'frame', 'celebration', 'a').wire('burst', 'frame', 'celebration', 'b')
  return b.finish('celebration')
}

function stringHarmonicTide(): AudioReleaseSeed {
  const b = new AudioReleaseBuilder('String Harmonic Tide', ['string'], ['#091929', '#178ac0', '#d9ccff'])
  pitchHold(b, 'noteColor', 'keyRoot', 'keyConfidence', 'pitch', 'noteOn', 2)
  const hue = b.map('keyHue', 'noteColor', 'result', 175, 315, 0, 11)
  const spread = b.map('harmonySpread', 'buildup', 'result', 0.2, 0.9)
  b.node('harmony', 'HarmonyPalette', { harmony: 'analogous', saturation: 0.8, value: 0.9 })
  b.wire(hue, 'result', 'harmony', 'hue').wire(spread, 'result', 'harmony', 'spread')
  b.node('musicalPalette', 'PaletteBlend', { amount: 0.35 })
  b.wire('palette', 'palette', 'musicalPalette', 'paletteA').wire('harmony', 'palette', 'musicalPalette', 'paletteB')
  b.node('barColor', 'PaletteTransform')
  b.wire('musicalPalette', 'palette', 'barColor', 'paletteIn').wire('phase', 'bar', 'barColor', 'offset')
  b.node('tide', 'PaletteGradient', { angle: 0, repeat: 1.4 })
  b.wire('barColor', 'palette', 'tide', 'paletteIn').wire('motion', 'result', 'tide', 'speed')
  const folds = b.map('folds', 'energy', 'result', 1, 4)
  b.wire(folds, 'result', 'tide', 'repeat')
  b.node('tideBed', 'BrightnessMod', { brightness: 0.26 })
  b.wire('tide', 'frame', 'tideBed', 'frame')
  b.node('foam', 'StringParticles', { mode: 'drift', track: 'row', count: 20, trail: 0.47, seed: 844 })
  b.wire('barColor', 'palette', 'foam', 'paletteIn').wire('motion', 'result', 'foam', 'speed')
  const foam = b.map('foamDensity', 'band', 'level', 0.005, 0.28)
  b.wire(foam, 'result', 'foam', 'spawn')
  b.node('shore', 'Blend', { blendMode: 'screen', amount: 0.8 })
  b.wire('tideBed', 'frame', 'shore', 'a').wire('foam', 'frame', 'shore', 'b')
  const surge = b.map('surge', 'dropEnvelope', 'result', 0, 0.22)
  b.node('spray', 'Glitter', { r: 162, g: 205, b: 255, seed: 845 })
  b.wire('shore', 'frame', 'spray', 'frame').wire(surge, 'result', 'spray', 'density')
  return b.finish('spray')
}

/** Four spatial studies and three line-native studies, each with its own musical response. */
export const RELEASE_AUDIO_B_SEEDS: AudioReleaseSeed[] = [
  resonantVelvet(), silkAttractor(), moonflowerRelease(), interferenceLoom(),
  stringMeteorPact(), stringStereoLanterns(), stringHarmonicTide(),
]

export const RELEASE_AUDIO_B_DESCRIPTIONS: Record<string, string> = {
  'Resonant Velvet': 'Wine velvet hangs in upright folds with a warm sheen on each crest. Loudness draws the cloth along, bass swings it, builds bring out the sheen, and a drop throws the folds wide.',
  'Silk Attractor': 'Turquoise and gold silk hangs in folds round a wandering point. Loudness draws the cloth along, each beat deepens its folds, and buildups raise its sheen. Drops open the cloth; stereo balance tilts it.',
  'Moonflower Release': 'A lavender superformula flower breathes with bass over a bar-synchronised radial texture. Buildups open its petals, then drops expand the entire bloom.',
  'Interference Loom': 'A held, confident pitch selects low integer Lissajous ratios. Energy animates the weave, buildups thicken its strands, and drops turn the loom. Relative treble controls the trailing silk.',
  'String Meteor Pact': 'A quiet blue dust bed supports meteors with counter-moving debris. Beats and drops launch heads that fly faster as the music gets louder. A presence band adds a little dust, buildups stretch the tails, and drops give the meteors extra speed.',
  'String Stereo Lanterns': 'Warm and cool scanners respond independently to left and right channel levels. Stereo balance mixes the lanterns, buildups widen them, and drops launch a separate turquoise meteor shower.',
  'String Harmonic Tide': 'Confident musical key colours a restrained moving tide. Bar phase scrolls its palette, energy adds folds, and a presence band adds foam. Buildups widen its colour harmony; drops add cold spray.',
}
