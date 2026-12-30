// The bonus audio pack: ten patterns that morph between a calm and a driving
// look with the music's mood, twenty audio-reactive scenes on the same mood
// and beat rig, then small game scenes, each drawn by one Code node. Appended
// to the Audio Reactive shelf; ids come from position, so new patterns go on
// the end.
import { AudioPackBuilder } from './audioPackBuilder'
import { MAZE_GRAZER_GLOBAL, MAZE_GRAZER_LOOP } from './mazeGrazerCode'
import { ROAD_HOPPERS_GLOBAL, ROAD_HOPPERS_LOOP } from './roadHoppersCode'
import { SKY_SIEGE_GLOBAL, SKY_SIEGE_LOOP } from './skySiegeCode'


/** Field morph: one render path. Calm = soft drifting cloud in pastels;
 *  driving = expanding ring bands bent by that cloud, hard-edged, vivid. */
function silkAndThunder() {
  const g = new AudioPackBuilder('Silk and Thunder')
  g.node('noise', 'FieldNoise', { noiseType: 'fbm', speed: 0.06, scale: 0.34, octaves: 3 })
  // fbm sits in the middle third; stretch it so the cloud spans the palette.
  g.node('cloud', 'FieldLevels', { low: 0.3, high: 0.7 })
  g.wire('noise', 'field', 'cloud', 'field')
  // Hyde: rings running outward, faster with mood. Folded so each band has two soft sides.
  g.byMood('ringSpeed', 0.015, 0.09)
  g.node('rings', 'GradientField', { gradientType: 'radial', repeat: 2 })
  g.wire('ringSpeed', 'result', 'rings', 'speed')
  g.node('fold', 'FieldMath', { fieldOp: 'difference', value: 0.5 })
  g.wire('rings', 'field', 'fold', 'a')
  g.node('crest', 'FieldLevels', { low: 0, high: 0.5 })
  g.wire('fold', 'field', 'crest', 'field')
  g.node('bent', 'FieldTransform', { strength: 5, edgeMode: 'mirror' })
  g.wire('crest', 'field', 'bent', 'field').wire('noise', 'field', 'bent', 'dx').wire('noise', 'field', 'bent', 'dy')
  // On a kick the rings swell and the cloud bends them harder.
  g.onKick('ringZoom', 1, 1.28)
  g.onKick('bendKick', 5, 8)
  g.wire('ringZoom', 'result', 'bent', 'zoom').wire('bendKick', 'result', 'bent', 'strength')
  g.node('morph', 'FieldMath', { fieldOp: 'mix' })
  g.wire('cloud', 'field', 'morph', 'a').wire('bent', 'field', 'morph', 'b').wire('mood', 'result', 'morph', 't')
  g.stops('pastel', ['#ffb3d1', '#ffd9a8', '#b0f0cc', '#a8d8ff', '#c4b0ff', '#ffb3d1'])
  g.stops('vivid', ['#ff1464', '#ff1464', '#1a0a4a', '#00d0ff', '#00d0ff', '#1a0a4a', '#ff7a00', '#ff1464'], [0, 0.2, 0.3, 0.4, 0.6, 0.7, 0.85, 1])
  g.node('palette', 'PaletteBlend')
  g.wire('pastel', 'palette', 'palette', 'paletteA').wire('vivid', 'palette', 'palette', 'paletteB').wire('mood', 'result', 'palette', 'amount')
  g.turning('turned', 'palette', 40)
  g.node('paint', 'FieldToFrame')
  g.wire('morph', 'field', 'paint', 'field').wire('turned', 'palette', 'paint', 'paletteIn').wire('lift', 'result', 'paint', 'brightness')
  return g.finish('paint')
}

/** Frame morph, heavier: a blurred pastel plasma cross-fades into a crisp
 *  tiled neon plasma; swirl and tile count follow mood. */
function mistAndNeon() {
  const g = new AudioPackBuilder('Mist and Neon')
  g.node('pastel', 'Poline', { anchorA: '#ffdcc8', anchorB: '#d8c8fa', anchorC: '#c2eef2', points: 6 })
  g.node('mist', 'Plasma', { plasmaStyle: 'classic', speed: 0.1, scale: 0.26 })
  g.wire('pastel', 'palette', 'mist', 'paletteIn')
  g.node('soft', 'Blur2D', { amount: 0.3 })
  g.wire('mist', 'frame', 'soft', 'frame')
  g.byMood('swirl', 1.6, 0)
  g.node('drift', 'FrameWarp', { motion: 'swirl', motionSpeed: 0.1, edgeMode: 'mirror' })
  g.wire('soft', 'frame', 'drift', 'frame').wire('swirl', 'result', 'drift', 'strength')
  g.node('neon', 'Poline', { anchorA: '#ff5a14', anchorB: '#16063a', anchorC: '#b428ff', points: 6 })
  g.byMood('nSpeed', 0.12, 0.5)
  g.node('glow', 'Plasma', { plasmaStyle: 'classic', scale: 0.5 })
  g.wire('neon', 'palette', 'glow', 'paletteIn').wire('nSpeed', 'result', 'glow', 'speed')
  // On a kick the plasma under the tiles swells, so every tile pumps at once.
  g.onKick('glowScale', 0.5, 0.76)
  g.wire('glowScale', 'result', 'glow', 'scale')
  g.byMood('spin', 0, 12)
  g.node('tiles', 'TileSymmetry', { group: 'p4m', cells: 2 })
  g.wire('glow', 'frame', 'tiles', 'frame').wire('spin', 'result', 'tiles', 'spin')
  g.node('mix', 'Blend', { blendMode: 'normal' })
  g.wire('drift', 'frame', 'mix', 'a').wire('tiles', 'frame', 'mix', 'b').wire('mood', 'result', 'mix', 'amount')
  // After the cross-fade, so the mist breathes too.
  g.node('kick', 'BrightnessMod')
  g.wire('mix', 'frame', 'kick', 'frame').wire('lift', 'result', 'kick', 'brightness')
  return g.finish('kick')
}

// ---- shared pieces for the group of ten ----

/** Pastel-to-vivid palette by mood, slowly turning. Both lists are closed loops. */
function colours(g: AudioPackBuilder, pastel: string[], vivid: string[], vividAt?: number[], seconds = 40) {
  g.stops('pastel', pastel)
  g.stops('vivid', vivid, vividAt)
  g.node('palette', 'PaletteBlend')
  g.wire('pastel', 'palette', 'palette', 'paletteA').wire('vivid', 'palette', 'palette', 'paletteB').wire('mood', 'result', 'palette', 'amount')
  g.turning('turned', 'palette', seconds)
}
/** Field through the mood palette, with the beat's brightness pulse. */
function paintField(g: AudioPackBuilder, field: string) {
  g.node('paint', 'FieldToFrame')
  g.wire(field, 'field', 'paint', 'field').wire('turned', 'palette', 'paint', 'paletteIn').wire('lift', 'result', 'paint', 'brightness')
  return g.finish('paint')
}
/** Calm frame cross-faded to the driving frame by mood, then the brightness pulse. */
function crossFade(g: AudioPackBuilder, calm: string, driving: string) {
  g.node('mix', 'Blend', { blendMode: 'normal' })
  g.wire(calm, 'frame', 'mix', 'a').wire(driving, 'frame', 'mix', 'b').wire('mood', 'result', 'mix', 'amount')
  g.node('kick', 'BrightnessMod')
  g.wire('mix', 'frame', 'kick', 'frame').wire('lift', 'result', 'kick', 'brightness')
  return g.finish('kick')
}
/** A soft drifting cloud that spans the palette. */
function cloud(g: AudioPackBuilder, speed = 0.06, scale = 0.34) {
  g.node('noise', 'FieldNoise', { noiseType: 'fbm', speed, scale, octaves: 3 })
  g.node('cloud', 'FieldLevels', { low: 0.3, high: 0.7 })
  g.wire('noise', 'field', 'cloud', 'field')
}
/** Mix the cloud into a driving field by mood. */
function morph(g: AudioPackBuilder, driving: string, calm = 'cloud') {
  g.node('morph', 'FieldMath', { fieldOp: 'mix' })
  g.wire(calm, 'field', 'morph', 'a').wire(driving, 'field', 'morph', 'b').wire('mood', 'result', 'morph', 't')
  return 'morph'
}

/** Deep jewel-toned cloud into woven arcs: a Truchet weave that turns and is bent by the cloud. */
function velvetAndVoltage() {
  const g = new AudioPackBuilder('Velvet and Voltage')
  cloud(g)
  g.node('weave', 'Truchet', { lattice: 'square', motif: 'arcs', cells: 3, lineWidth: 0.16 })
  g.byMood('turn', 0, 14)
  g.onKick('zoom', 1, 1.3)
  g.onKick('bend', 2, 5)
  g.node('bent', 'FieldTransform', { edgeMode: 'mirror' })
  g.wire('weave', 'field', 'bent', 'field').wire('noise', 'field', 'bent', 'dx').wire('noise', 'field', 'bent', 'dy')
  g.wire('turn', 'result', 'bent', 'spin').wire('zoom', 'result', 'bent', 'zoom').wire('bend', 'result', 'bent', 'strength')
  colours(g, ['#2a1466', '#5a1e8c', '#8c2a7a', '#2a3a9c', '#2a1466'],
    ['#12062e', '#12062e', '#ffe600', '#ffffff', '#00e5ff', '#12062e'], [0, 0.35, 0.5, 0.62, 0.8, 1])
  return paintField(g, morph(g, 'bent'))
}

/** Cloud into a six-fold kaleidoscope of hard-edged shards cut from the same cloud. */
function petalAndShard() {
  const g = new AudioPackBuilder('Petal and Shard')
  cloud(g, 0.07, 0.3)
  g.byMood('spin', 0, 9)
  g.node('fold', 'FieldSymmetry', { group: 'p6m', cells: 2 })
  g.wire('noise', 'field', 'fold', 'field').wire('spin', 'result', 'fold', 'spin')
  g.node('shard', 'FieldLevels', { low: 0.38, high: 0.62, steps: 4 })
  g.wire('fold', 'field', 'shard', 'field')
  g.onKick('zoom', 1, 1.35)
  g.node('pump', 'FieldTransform', { strength: 0, edgeMode: 'mirror' })
  g.wire('shard', 'field', 'pump', 'field').wire('zoom', 'result', 'pump', 'zoom')
  colours(g, ['#ffd6e8', '#fff0c8', '#d6f5e0', '#d6e4ff', '#ffd6e8'],
    ['#ff0055', '#3d0066', '#00ffa2', '#001a33', '#ffb300', '#ff0055'])
  return paintField(g, morph(g, 'pump'))
}

/** A slow deep-sea swell into fast zigzag chevrons. */
function tideAndStorm() {
  const g = new AudioPackBuilder('Tide and Storm')
  cloud(g, 0.05, 0.3)
  g.byMood('run', 0.012, 0.085)
  g.node('bands', 'GradientField', { gradientType: 'linear', angle: 35, repeat: 3 })
  g.wire('run', 'result', 'bands', 'speed')
  g.node('crestFold', 'FieldMath', { fieldOp: 'difference', value: 0.5 })
  g.wire('bands', 'field', 'crestFold', 'a')
  g.node('crest', 'FieldLevels', { low: 0, high: 0.5 })
  g.wire('crestFold', 'field', 'crest', 'field')
  g.node('zig', 'FieldSymmetry', { group: 'pm', cells: 2 })
  g.wire('crest', 'field', 'zig', 'field')
  g.onKick('bend', 2, 6)
  g.onKick('zoom', 1, 1.22)
  g.node('bent', 'FieldTransform', { edgeMode: 'mirror' })
  g.wire('zig', 'field', 'bent', 'field').wire('noise', 'field', 'bent', 'dx').wire('noise', 'field', 'bent', 'dy')
  g.wire('bend', 'result', 'bent', 'strength').wire('zoom', 'result', 'bent', 'zoom')
  // Jekyll: one wide swell rolling down the panel, its edge made uneven by the cloud.
  g.node('swellBands', 'GradientField', { gradientType: 'linear', angle: 90, repeat: 1, speed: 0.02 })
  g.node('swellFold', 'FieldMath', { fieldOp: 'difference', value: 0.5 })
  g.wire('swellBands', 'field', 'swellFold', 'a')
  g.node('swellCrest', 'FieldLevels', { low: 0, high: 0.5 })
  g.wire('swellFold', 'field', 'swellCrest', 'field')
  g.node('swell', 'FieldTransform', { strength: 7, edgeMode: 'mirror' })
  g.wire('swellCrest', 'field', 'swell', 'field').wire('noise', 'field', 'swell', 'dx').wire('noise', 'field', 'swell', 'dy')
  colours(g, ['#003a5c', '#006a7a', '#00a0a0', '#5cd0c0', '#006a7a', '#003a5c'],
    ['#001a66', '#001a66', '#00c8ff', '#ffffff', '#ff3d00', '#001a66'], [0, 0.3, 0.48, 0.58, 0.78, 1])
  return paintField(g, morph(g, 'bent', 'swell'))
}

/** A Julia set seen through fog that clears: its constant drifts, the blur lifts with mood. */
function whisperAndRoar() {
  const g = new AudioPackBuilder('Whisper and Roar')
  cloud(g, 0.06, 0.32)
  g.node('orbitA', 'Wave', { waveform: 'sine', frequency: 1 / 23 })
  g.node('orbitB', 'Wave', { waveform: 'sine', frequency: 1 / 31, phase: 0.25 })
  g.map('cRe', 'orbitA', 'result', -0.82, -0.7)
  g.map('cIm', 'orbitB', 'result', 0.1, 0.24)
  g.node('julia', 'FractalField', { fractalType: 'julia', iterations: 24, smooth: true })
  g.wire('cRe', 'result', 'julia', 'cRe').wire('cIm', 'result', 'julia', 'cIm')
  g.byMood('turn', 2, 16)
  g.onKick('zoom', 1, 1.3)
  g.node('view', 'FieldTransform', { strength: 0, edgeMode: 'mirror' })
  g.wire('julia', 'field', 'view', 'field').wire('turn', 'result', 'view', 'spin').wire('zoom', 'result', 'view', 'zoom')
  g.node('spread', 'FieldLevels', { low: 0, high: 0.55 })
  g.wire('view', 'field', 'spread', 'field')
  g.byMood('fog', 1.5, 0)
  g.node('soft', 'FieldBlur')
  g.wire('spread', 'field', 'soft', 'field').wire('fog', 'result', 'soft', 'radius')
  colours(g, ['#ff9a3c', '#ffb86b', '#ff7a5c', '#d9586b', '#ffcf8a', '#ff9a3c'],
    ['#0a0020', '#7a00ff', '#ff0080', '#ffd000', '#0a0020', '#00e0c0', '#0a0020'], undefined, 30)
  return paintField(g, morph(g, 'soft'))
}

/** A golden spiral: wide soft arms on the calm side, thin fast arms on the driving side. */
function shellAndVortex() {
  const g = new AudioPackBuilder('Shell and Vortex')
  g.node('noise', 'FieldNoise', { noiseType: 'fbm', speed: 0.05, scale: 0.3, octaves: 2 })
  // Slow loudness itself, not mood, so the loudest music whirls fastest.
  g.map('whirl', 'moodB', 'result', 0.06, 1, 0.03, 0.22)
  // Wide enough that the arms shade into one another: thin arms left a 16x16 panel empty.
  g.byMood('band', 1.6, 1.15)
  g.node('shell', 'GeometryField', { formulaType: 'fibonacciSpiral', turns: 2, tightness: 0.15 })
  g.wire('whirl', 'result', 'shell', 'speed').wire('band', 'result', 'shell', 'bandWidth')
  g.onKick('zoom', 1, 1.3)
  g.byMood('wobble', 3, 0.6)
  g.node('view', 'FieldTransform', { edgeMode: 'mirror' })
  g.wire('shell', 'field', 'view', 'field').wire('noise', 'field', 'view', 'dx').wire('noise', 'field', 'view', 'dy')
  g.wire('zoom', 'result', 'view', 'zoom').wire('wobble', 'result', 'view', 'strength')
  g.byMood('fog', 1.5, 0)
  g.node('soft', 'FieldBlur')
  g.wire('view', 'field', 'soft', 'field').wire('fog', 'result', 'soft', 'radius')
  colours(g, ['#fff0d0', '#ffb8cc', '#a8c8ff', '#d8ffd0', '#fff0d0'],
    ['#040a34', '#081a5a', '#00b896', '#a8ffe8', '#c8007c', '#220444', '#040a34'])
  // The zoom is the beat response, so the picture is not also flashed on every hit.
  g.node('paint', 'FieldToFrame', { brightness: 0.92 })
  g.wire('soft', 'field', 'paint', 'field').wire('turned', 'palette', 'paint', 'paletteIn')
  return g.finish('paint')
}

/** A soft pastel wheel into a spinning six-fold starburst. */
function dawnAndBlaze() {
  const g = new AudioPackBuilder('Dawn and Blaze')
  g.stops('pastel', ['#ffd9c2', '#ffc2e6', '#d8c8ff', '#c2dcff', '#d0f5e4', '#fff0c2', '#ffd9c2'])
  g.node('wheel', 'PolarGradient', { spin: 0.03, repeat: 1, radialMix: 0.6, radialScroll: 0.04 })
  g.wire('pastel', 'palette', 'wheel', 'paletteIn')
  g.node('soft', 'Blur2D', { amount: 0.3 })
  g.wire('wheel', 'frame', 'soft', 'frame')
  g.stops('vivid', ['#ff2a00', '#ffd000', '#1a0033', '#ff0090', '#1a0033', '#00d0ff', '#ff2a00'])
  g.byMood('spin', 0.04, 0.16)
  g.byMood('rush', 0.04, 0.18)
  g.node('burst', 'PolarGradient', { repeat: 3, radialMix: 0.45 })
  g.wire('vivid', 'palette', 'burst', 'paletteIn').wire('spin', 'result', 'burst', 'spin').wire('rush', 'result', 'burst', 'radialScroll')
  g.node('star', 'Mirror', { mirrorMode: 'radial', segments: 6 })
  g.wire('burst', 'frame', 'star', 'frame')
  g.onKick('scale', 1, 1.3)
  g.node('pump', 'FrameTransform', { edgeMode: 'mirror' })
  g.wire('star', 'frame', 'pump', 'frame').wire('scale', 'result', 'pump', 'scale')
  return crossFade(g, 'soft', 'pump')
}

/** Big slow lava-lamp blobs into small fast neon ones, mirrored four ways. */
function driftAndDrive() {
  const g = new AudioPackBuilder('Drift and Drive')
  g.stops('pastel', ['#3a0a3c', '#7a1a4a', '#d0603a', '#ffb050', '#7a1a4a', '#3a0a3c'])
  g.node('slow', 'Blobs', { speed: 0.12, size: 0.62, count: 3 })
  g.wire('pastel', 'palette', 'slow', 'paletteIn')
  g.node('soft', 'Blur2D', { amount: 0.25 })
  g.wire('slow', 'frame', 'soft', 'frame')
  g.stops('vivid', ['#05001a', '#05001a', '#00ff90', '#fff000', '#ff0060', '#05001a'], [0, 0.3, 0.5, 0.65, 0.82, 1])
  g.byMood('pace', 0.25, 0.62)
  g.onKick('swell', 0.3, 0.46)
  g.node('fast', 'Blobs', { count: 6 })
  g.wire('vivid', 'palette', 'fast', 'paletteIn').wire('pace', 'result', 'fast', 'speed').wire('swell', 'result', 'fast', 'size')
  g.node('quad', 'Mirror', { mirrorMode: 'quad' })
  g.wire('fast', 'frame', 'quad', 'frame')
  return crossFade(g, 'soft', 'quad')
}

/** A moonlit cloud into a hard three-armed spiral. */
function lullabyAndRiot() {
  const g = new AudioPackBuilder('Lullaby and Riot')
  cloud(g, 0.07, 0.3)
  g.stops('pastel', ['#0c1440', '#1c2a70', '#5a6ac0', '#c8d0f0', '#3a4a9c', '#0c1440'])
  g.node('soft', 'FieldToFrame')
  g.wire('cloud', 'field', 'soft', 'field').wire('pastel', 'palette', 'soft', 'paletteIn')
  g.stops('vivid', ['#ff0040', '#ff0040', '#100018', '#ffe000', '#100018', '#00b0ff', '#ff0040'], [0, 0.18, 0.3, 0.5, 0.62, 0.82, 1])
  g.byMood('whirl', 0.18, 0.8)
  g.node('spiral', 'Spiral', { arms: 3 })
  g.wire('vivid', 'palette', 'spiral', 'paletteIn').wire('whirl', 'result', 'spiral', 'speed')
  g.onKick('scale', 1, 1.3)
  g.node('zoomed', 'FrameTransform', { edgeMode: 'mirror' })
  g.wire('spiral', 'frame', 'zoomed', 'frame').wire('scale', 'result', 'zoomed', 'scale')
  // The spiral draws on black: a dim glow under it keeps the panel lit between arms.
  g.node('under', 'Plasma', { plasmaStyle: 'classic', speed: 0.25, scale: 0.3 })
  g.wire('vivid', 'palette', 'under', 'paletteIn')
  g.node('dim', 'BrightnessMod', { brightness: 0.85 })
  g.wire('under', 'frame', 'dim', 'frame')
  g.node('pump', 'Blend', { blendMode: 'lighten', amount: 1 })
  g.wire('dim', 'frame', 'pump', 'a').wire('zoomed', 'frame', 'pump', 'b')
  return crossFade(g, 'soft', 'pump')
}

// ---- the twenty plain audio patterns ----

/** A closed palette that turns once every `seconds`. */
function turningStops(g: AudioPackBuilder, colors: string[], seconds: number, at?: number[]) {
  g.stops('stops', colors, at)
  g.turning('turned', 'stops', seconds)
}
/** A folded repeat: each band a crest with two soft sides. */
function crest(g: AudioPackBuilder, id: string, source: string) {
  g.node(`${id}Fold`, 'FieldMath', { fieldOp: 'difference', value: 0.5 })
  g.wire(source, 'field', `${id}Fold`, 'a')
  g.node(id, 'FieldLevels', { low: 0, high: 0.5 })
  g.wire(`${id}Fold`, 'field', id, 'field')
}

/** Six broad petals in flowing bands; the flower swells on the bass and turns faster as the music lifts. */
function subBloom() {
  const g = new AudioPackBuilder('Sub Bloom')
  g.punch('size', 'bass', 0.3, 0.44)
  g.byMood('spin', 3, 22)
  for (const [i, rotation] of [0, 60, 120].entries()) {
    g.node(`rose${i}`, 'ShapeField', { shape: 'rose', fieldMode: 'distance', petals: 2, rotation, range: 0.5 })
    g.wire('size', 'result', `rose${i}`, 'size').wire('spin', 'result', `rose${i}`, 'spin')
  }
  g.node('pair', 'FieldMath', { fieldOp: 'max' })
  g.wire('rose0', 'field', 'pair', 'a').wire('rose1', 'field', 'pair', 'b')
  g.node('flower', 'FieldMath', { fieldOp: 'max' })
  g.wire('pair', 'field', 'flower', 'a').wire('rose2', 'field', 'flower', 'b')
  turningStops(g, ['#ff2d7a', '#ffb347', '#14063c', '#7b2dff', '#00d4ff', '#14063c', '#ff2d7a'], 7)
  return paintField(g, 'flower')
}

/** Nested triangles flowing outward and turning: a prism tunnel that spins up with the music and swells on the bass. */
function prismTunnel() {
  const g = new AudioPackBuilder('Prism Tunnel')
  g.node('noise', 'FieldNoise', { noiseType: 'fbm', speed: 0.08, scale: 0.3, octaves: 2 })
  g.punch('size', 'bass', 0.26, 0.38)
  g.byMood('spin', 6, 40)
  g.node('prism', 'ShapeField', { shape: 'polygon', fieldMode: 'distance', sides: 3, range: 0.5 })
  g.wire('size', 'result', 'prism', 'size').wire('spin', 'result', 'prism', 'spin')
  g.byMood('wobble', 0.6, 2.4)
  g.node('view', 'FieldTransform', { edgeMode: 'mirror' })
  g.wire('prism', 'field', 'view', 'field').wire('noise', 'field', 'view', 'dx').wire('noise', 'field', 'view', 'dy').wire('wobble', 'result', 'view', 'strength')
  turningStops(g, ['#00f0ff', '#0a0030', '#ff00c8', '#ffe600', '#0a0030', '#6a2dff', '#00f0ff'], 6)
  return paintField(g, 'view')
}

/** Hanging curtains of light that sway with the cloud and shiver on the treble. */
function auroraCurtain() {
  const g = new AudioPackBuilder('Aurora Curtain')
  g.byMood('drift', 0.09, 0.3)
  g.node('noise', 'FieldNoise', { noiseType: 'fbm', scale: 0.28, octaves: 2 })
  g.wire('drift', 'result', 'noise', 'speed')
  g.byMood('slide', 0.012, 0.045)
  g.node('stripes', 'GradientField', { gradientType: 'linear', angle: 0, repeat: 2 })
  g.wire('slide', 'result', 'stripes', 'speed')
  crest(g, 'folds', 'stripes')
  g.punch('shiver', 'treble', 5, 9)
  g.node('sway', 'FieldTransform', { edgeMode: 'mirror' })
  g.wire('folds', 'field', 'sway', 'field').wire('noise', 'field', 'sway', 'dx').wire('shiver', 'result', 'sway', 'strength')
  // Bright at the top of each curtain, fading toward the ground.
  g.node('height', 'GradientField', { gradientType: 'linear', angle: 90, repeat: 1 })
  g.node('upper', 'FieldLevels', { low: 0, high: 1, invert: true })
  g.wire('height', 'field', 'upper', 'field')
  g.node('rise', 'FieldTransform', { strength: 3, edgeMode: 'clamp' })
  g.wire('upper', 'field', 'rise', 'field').wire('noise', 'field', 'rise', 'dy')
  g.node('curtain', 'FieldMath', { fieldOp: 'multiply' })
  g.wire('sway', 'field', 'curtain', 'a').wire('rise', 'field', 'curtain', 'b')
  g.stops('stops', ['#020818', '#063a4a', '#00ff9c', '#7dffd8', '#9a5cff', '#ff5ccf'], [0, 0.18, 0.45, 0.62, 0.82, 1])
  g.node('paint', 'FieldToFrame')
  g.wire('curtain', 'field', 'paint', 'field').wire('stops', 'palette', 'paint', 'paletteIn').wire('lift', 'result', 'paint', 'brightness')
  return g.finish('paint')
}

/** A grid of hexagonal cells with bands flowing out of each core; every cell pumps on the bass. */
function hexReactor() {
  const g = new AudioPackBuilder('Hex Reactor')
  g.punch('size', 'bass', 0.3, 0.42)
  g.byMood('spin', 0, 14)
  g.node('cell', 'ShapeField', { shape: 'polygon', fieldMode: 'distance', sides: 6, range: 0.5 })
  g.wire('size', 'result', 'cell', 'size').wire('spin', 'result', 'cell', 'spin')
  g.node('grid', 'FieldTransform', { strength: 0, tilesX: 2, tilesY: 2, edgeMode: 'mirror' })
  g.wire('cell', 'field', 'grid', 'field')
  turningStops(g, ['#001014', '#00ffb0', '#eaff00', '#001014', '#ff5a00', '#ffd0a0', '#001014'], 8)
  return paintField(g, 'grid')
}

/** A cloud folded through a second cloud and read as contour bands: molten metal with one hot seam, stirred harder as the music lifts. */
function liquidChrome() {
  const g = new AudioPackBuilder('Liquid Chrome')
  g.byMood('flow', 0.05, 0.16)
  g.node('metal', 'FieldNoise', { noiseType: 'fbm', scale: 0.3, octaves: 2 })
  g.wire('flow', 'result', 'metal', 'speed')
  g.node('stir', 'FieldNoise', { noiseType: 'fbm', speed: 0.07, scale: 0.22, octaves: 2, seed: 5 })
  g.punch('fold', 'bass', 4, 9)
  g.node('warped', 'FieldTransform', { edgeMode: 'mirror' })
  g.wire('metal', 'field', 'warped', 'field').wire('stir', 'field', 'warped', 'dx').wire('stir', 'field', 'warped', 'dy').wire('fold', 'result', 'warped', 'strength')
  g.node('spread', 'FieldLevels', { low: 0.3, high: 0.7 })
  g.wire('warped', 'field', 'spread', 'field')
  turningStops(g, ['#0a0a12', '#c8d4f0', '#2a3350', '#ffffff', '#101422', '#8a94b4', '#ff3d6e', '#0a0a12'], 22)
  return paintField(g, 'spread')
}

/** The beat's brightness pulse on a finished frame. */
function lit(g: AudioPackBuilder, frame: string) {
  g.node('kick', 'BrightnessMod')
  g.wire(frame, 'frame', 'kick', 'frame').wire('lift', 'result', 'kick', 'brightness')
  return g.finish('kick')
}
/** A soft glow around whatever is bright: the frame screened over a blurred copy of itself. */
function bloom(g: AudioPackBuilder, id: string, frame: string, amount = 0.7, blur = 0.45) {
  g.node(`${id}Blur`, 'Blur2D', { amount: blur })
  g.wire(frame, 'frame', `${id}Blur`, 'frame')
  g.node(id, 'Blend', { blendMode: 'screen', amount })
  g.wire(frame, 'frame', id, 'a').wire(`${id}Blur`, 'frame', id, 'b')
  return id
}
/** A dim field of deep colour to sit under sparse shapes, so the panel is never black. */
function underGlow(g: AudioPackBuilder, id: string, colors: string[], brightness = 0.3) {
  g.stops(`${id}Stops`, colors)
  g.node(`${id}Noise`, 'FieldNoise', { noiseType: 'fbm', speed: 0.05, scale: 0.26, octaves: 2 })
  g.node(`${id}Spread`, 'FieldLevels', { low: 0.3, high: 0.7 })
  g.wire(`${id}Noise`, 'field', `${id}Spread`, 'field')
  g.node(id, 'FieldToFrame', { brightness })
  g.wire(`${id}Spread`, 'field', id, 'field').wire(`${id}Stops`, 'palette', id, 'paletteIn')
  return id
}
function over(g: AudioPackBuilder, id: string, under: string, top: string, blendMode = 'lighten') {
  g.node(id, 'Blend', { blendMode, amount: 1 })
  g.wire(under, 'frame', id, 'a').wire(top, 'frame', id, 'b')
  return id
}

/** The spectrum folded into a rose window: each pane's colour runs from deep violet at the rim to gold at the heart. */
function roseWindowSpectrum() {
  const g = new AudioPackBuilder('Rose Window Spectrum')
  g.stops('glass', ['#2ee6ff', '#3a6bff', '#f72585', '#ffb000', '#fff3b0'], [0, 0.16, 0.3, 0.44, 0.6])
  g.node('bars', 'SpectrumVisualizer', { style: 'Centre Mirror', bands: 16, gain: 0.42, smoothing: 0.88, peakHold: 0 })
  g.wire('audio', 'out', 'bars', 'audio').wire('glass', 'palette', 'bars', 'paletteIn')
  g.byMood('turn', 2, 10)
  g.node('window', 'Mirror', { mirrorMode: 'radial', segments: 6 })
  g.wire('bars', 'frame', 'window', 'frame').wire('turn', 'result', 'window', 'spin')
  bloom(g, 'glow', 'window', 0.8)
  underGlow(g, 'nave', ['#10063a', '#3a1a8c', '#10063a', '#7a1a6a', '#10063a'], 0.7)
  return lit(g, over(g, 'scene', 'nave', 'glow'))
}

/** The spectrum bent into a ring that leaves a zooming trail behind it. */
function orbitHalo() {
  const g = new AudioPackBuilder('Orbit Halo')
  g.stops('ring', ['#00f5d4', '#00bbf9', '#9b5de5', '#f15bb5', '#fee440', '#00f5d4'])
  g.turning('turned', 'ring', 18)
  g.node('orbit', 'SpectrumVisualizer', { style: 'Orbit', bands: 24, gain: 1.3, smoothing: 0.6 })
  g.wire('audio', 'out', 'orbit', 'audio').wire('turned', 'palette', 'orbit', 'paletteIn')
  g.byMood('echo', 0.55, 0.8)
  g.node('trail', 'FrameFeedback', { feedbackTransform: 'zoomTurn', scale: 1.06, angle: 4, fade: 0.1, blendMode: 'lighten' })
  g.wire('orbit', 'frame', 'trail', 'frame').wire('echo', 'result', 'trail', 'amount')
  bloom(g, 'glow', 'trail', 0.6)
  underGlow(g, 'deep', ['#020016', '#0a1040', '#020016', '#2a0a40', '#020016'], 0.3)
  return lit(g, over(g, 'scene', 'deep', 'glow'))
}

/** Kick, snare and hi-hat each throw rings across a two-by-two grid. */
function shockLattice() {
  const g = new AudioPackBuilder('Shock Lattice')
  g.node('perc', 'PercussionDetect', { sensitivity: 0.55, decay: 0.72, separation: 0.4 })
  g.wire('audio', 'out', 'perc', 'audio')
  g.stops('volt', ['#ff006e', '#fb5607', '#ffbe0b', '#8338ec', '#3a86ff', '#ff006e'])
  g.byMood('pace', 0.35, 0.75)
  g.node('shock', 'KickShock', { tiles: 2, count: 10, thickness: 1.4, decay: 1, reactivity: 0.75 })
  g.wire('perc', 'kick', 'shock', 'kick').wire('perc', 'snare', 'shock', 'snare').wire('perc', 'hihat', 'shock', 'hihat')
  g.wire('volt', 'palette', 'shock', 'paletteIn').wire('pace', 'result', 'shock', 'speed')
  bloom(g, 'glow', 'shock', 0.7)
  underGlow(g, 'floor', ['#08001c', '#1a0440', '#08001c', '#00203a', '#08001c'], 0.4)
  return lit(g, over(g, 'scene', 'floor', 'glow'))
}

/** Each beat drops a ripple into dark water lit from below. */
function neonRain() {
  const g = new AudioPackBuilder('Neon Rain')
  g.node('beat', 'BeatDetect', { threshold: 0.4 })
  g.wire('audio', 'out', 'beat', 'audio')
  g.stops('drops', ['#00e5ff', '#7cfff0', '#ffffff', '#ff4fd8', '#8a5cff', '#00e5ff'])
  g.byMood('pace', 0.3, 0.7)
  g.node('rain', 'RainRipples', { count: 10, thickness: 1.3, decay: 1.2, spawnSpread: 1, reactivity: 0.8 })
  g.wire('beat', 'beat', 'rain', 'trigger').wire('drops', 'palette', 'rain', 'paletteIn').wire('pace', 'result', 'rain', 'speed')
  // Music with no drum beat still rains: a slow steady drip under the beat's drops.
  g.node('drip', 'Interval', { interval: 1.6 })
  g.node('slowRain', 'RainRipples', { count: 4, thickness: 1.2, decay: 1.4, spawnSpread: 1, speed: 0.3, reactivity: 0.6 })
  g.wire('drip', 'pulse', 'slowRain', 'trigger').wire('drops', 'palette', 'slowRain', 'paletteIn')
  over(g, 'both', 'slowRain', 'rain')
  bloom(g, 'glow', 'both', 0.75)
  underGlow(g, 'water', ['#001a30', '#0070a8', '#001a30', '#3a1aa0', '#001a30'], 0.8)
  return lit(g, over(g, 'scene', 'water', 'glow'))
}

/** Streaks of light flying out from the centre: rays cut into dashes that rush faster as the music lifts. */
function hyperdrive() {
  const g = new AudioPackBuilder('Hyperdrive')
  g.node('spokes', 'GradientField', { gradientType: 'angular', repeat: 8 })
  crest(g, 'rays', 'spokes')
  g.node('thin', 'FieldLevels', { low: 0.55, high: 1 })
  g.wire('rays', 'field', 'thin', 'field')
  g.byMood('warp', 0.03, 0.11)
  g.node('rush', 'GradientField', { gradientType: 'radial', repeat: 3 })
  g.wire('warp', 'result', 'rush', 'speed')
  crest(g, 'dashes', 'rush')
  g.node('streaks', 'FieldMath', { fieldOp: 'multiply' })
  g.wire('thin', 'field', 'streaks', 'a').wire('dashes', 'field', 'streaks', 'b')
  g.punch('zoom', 'bass', 1, 1.25)
  g.byMood('roll', 2, 12)
  g.node('view', 'FieldTransform', { strength: 0, edgeMode: 'clamp' })
  g.wire('streaks', 'field', 'view', 'field').wire('zoom', 'result', 'view', 'zoom').wire('roll', 'result', 'view', 'spin')
  g.stops('light', ['#000000', '#1a2aa0', '#5ab4ff', '#ffffff'], [0, 0.25, 0.6, 1])
  g.node('stars', 'FieldToFrame')
  g.wire('view', 'field', 'stars', 'field').wire('light', 'palette', 'stars', 'paletteIn')
  bloom(g, 'glow', 'stars', 0.7, 0.35)
  underGlow(g, 'nebula', ['#06021c', '#2a1470', '#06021c', '#701458', '#06021c', '#144a70', '#06021c'], 0.6)
  return lit(g, over(g, 'scene', 'nebula', 'glow'))
}

/** Two sets of rings whose centres wander: where they cross, moiré bands bloom and slide. */
function moireDrums() {
  const g = new AudioPackBuilder('Moire Drums')
  g.byMood('rush', 0.006, 0.024)
  for (const [i, f] of [1 / 11, 1 / 17].entries()) {
    g.node(`swayX${i}`, 'Wave', { waveform: 'sine', frequency: f, phase: i * 0.3 })
    g.node(`swayY${i}`, 'Wave', { waveform: 'sine', frequency: f * 0.73, phase: 0.25 + i * 0.4 })
    g.map(`cx${i}`, `swayX${i}`, 'result', 0.3, 0.7)
    g.map(`cy${i}`, `swayY${i}`, 'result', 0.3, 0.7)
    g.node(`rings${i}`, 'GradientField', { gradientType: 'radial', repeat: 1 })
    g.wire(`cx${i}`, 'result', `rings${i}`, 'cx').wire(`cy${i}`, 'result', `rings${i}`, 'cy').wire('rush', 'result', `rings${i}`, 'speed')
    crest(g, `bands${i}`, `rings${i}`)
  }
  g.node('cross', 'FieldMath', { fieldOp: 'difference' })
  g.wire('bands0', 'field', 'cross', 'a').wire('bands1', 'field', 'cross', 'b')
  g.punch('zoom', 'bass', 1, 1.2)
  g.node('view', 'FieldTransform', { strength: 0, edgeMode: 'mirror' })
  g.wire('cross', 'field', 'view', 'field').wire('zoom', 'result', 'view', 'zoom')
  turningStops(g, ['#050014', '#3d0e8c', '#ff2a9d', '#ffd23f', '#050014', '#0e6e8c', '#3df5ff', '#050014'], 28)
  return paintField(g, 'view')
}

/** Two glowing rings: a wide one that pumps on the bass, a fine one that follows the mids. */
function twinHalo() {
  const g = new AudioPackBuilder('Twin Halo')
  g.punch('wide', 'bass', 0.5, 0.78, 0.16, 0.4)
  g.punch('fine', 'mids', 0.2, 0.4, 0.16, 0.35)
  const ring = (id: string, size: string, colors: string[]) => {
    // Distance from the centre, less the ring's radius: near zero on the ring itself.
    g.node(`${id}Disc`, 'GradientField', { gradientType: 'radial', repeat: 1 })
    g.node(`${id}Fold`, 'FieldMath', { fieldOp: 'difference' })
    g.wire(`${id}Disc`, 'field', `${id}Fold`, 'a').wire(size, 'result', `${id}Fold`, 'value')
    g.node(`${id}Band`, 'FieldLevels', { low: 0, high: 0.14, invert: true })
    g.wire(`${id}Fold`, 'field', `${id}Band`, 'field')
    g.stops(`${id}Stops`, colors, [0, 0.35, 0.75, 1])
    g.node(id, 'FieldToFrame')
    g.wire(`${id}Band`, 'field', id, 'field').wire(`${id}Stops`, 'palette', id, 'paletteIn')
  }
  ring('outer', 'wide', ['#000000', '#5a0a8c', '#ff3da0', '#ffe8f4'])
  ring('inner', 'fine', ['#000000', '#0a4a8c', '#3df0ff', '#f0ffff'])
  g.node('pair', 'Blend', { blendMode: 'add', amount: 1 })
  g.wire('outer', 'frame', 'pair', 'a').wire('inner', 'frame', 'pair', 'b')
  bloom(g, 'glow', 'pair', 0.85, 0.5)
  underGlow(g, 'night', ['#04021a', '#1a0a50', '#04021a', '#400a40', '#04021a'], 0.6)
  return lit(g, over(g, 'scene', 'night', 'glow'))
}

/** Embers blown across a smoky red sky, few and slow on quiet music, thick and fast on loud. */
function emberStorm() {
  const g = new AudioPackBuilder('Ember Storm')
  g.stops('ember', ['#600800', '#ff4000', '#ff8800', '#ffc050'])
  g.byMood('rate', 0.4, 1)
  g.byMood('many', 0.85, 1)
  g.node('embers', 'DigitalRain', { direction: 'right', tailLength: 9, flicker: 0.1, seed: 3 })
  g.wire('ember', 'palette', 'embers', 'paletteIn').wire('rate', 'result', 'embers', 'speed').wire('many', 'result', 'embers', 'density')
  // Tilted so they climb as they fly, and enlarged so the turn leaves no empty corner.
  g.node('wind', 'FrameTransform', { mode: 'smooth', rotation: -20, scale: 1.4 })
  g.wire('embers', 'frame', 'wind', 'frame')
  g.node('sparks', 'BrightnessMod', { brightness: 1.7 })
  g.wire('wind', 'frame', 'sparks', 'frame')
  // Fronts of firelit smoke cross the same way, torn by noise.
  // The storm's own pace follows loudness, which goes on rising after the mood is full.
  g.node('slow', 'Smooth', { response: 1.2 })
  g.wire('features', 'loudness', 'slow', 'value')
  g.map('gust', 'slow', 'result', 0.06, 0.5, 0.02, 0.75)
  g.node('fronts', 'GradientField', { angle: 160, repeat: 1 })
  g.wire('gust', 'result', 'fronts', 'speed')
  g.node('billow', 'FieldMath', { fieldOp: 'difference', value: 0.5 })
  g.wire('fronts', 'field', 'billow', 'a')
  g.node('smoke', 'FieldNoise', { speed: 0.3, scale: 0.5, octaves: 1, seed: 9 })
  g.node('torn', 'FieldLevels', { low: 0.25, high: 0.65 })
  g.wire('smoke', 'field', 'torn', 'field')
  g.node('cloud', 'FieldMath', { fieldOp: 'multiply' })
  g.wire('torn', 'field', 'cloud', 'a').wire('billow', 'field', 'cloud', 'b')
  g.stops('ash', ['#40000c', '#780810', '#c01c00', '#ff5000'], [0, 0.3, 0.65, 1])
  g.node('sky', 'FieldToFrame', { high: 0.42 })
  g.wire('cloud', 'field', 'sky', 'field').wire('ash', 'palette', 'sky', 'paletteIn')
  return lit(g, over(g, 'storm', 'sky', 'sparks'))
}

/** A sine-grid plasma folded into six-fold jewels that turn and pump. */
function jewelBox() {
  const g = new AudioPackBuilder('Jewel Box')
  g.stops('gems', ['#e0115f', '#14063c', '#0fd9c0', '#14063c', '#ffc933', '#14063c', '#e0115f'])
  g.turning('turned', 'gems', 30)
  g.byMood('pace', 0.08, 0.24)
  g.punch('scale', 'bass', 0.42, 0.5, 0.15, 0.35)
  g.node('plasma', 'Plasma', { plasmaStyle: 'sineGrid' })
  g.wire('turned', 'palette', 'plasma', 'paletteIn').wire('pace', 'result', 'plasma', 'speed').wire('scale', 'result', 'plasma', 'scale')
  g.byMood('spin', 1, 8)
  g.node('cut', 'TileSymmetry', { group: 'p6m', cells: 2 })
  g.wire('plasma', 'frame', 'cut', 'frame').wire('spin', 'result', 'cut', 'spin')
  return lit(g, bloom(g, 'glow', 'cut', 0.4, 0.3))
}

/** Circuit traces on a dark board; pulses of light run outward along them in time with the music. */
function circuitPulse() {
  const g = new AudioPackBuilder('Circuit Pulse')
  g.node('traces', 'Truchet', { lattice: 'square', motif: 'smith', cells: 3, lineWidth: 0.13 })
  g.byMood('run', 0.03, 0.1)
  g.node('rings', 'GradientField', { gradientType: 'radial', repeat: 2 })
  g.wire('run', 'result', 'rings', 'speed')
  crest(g, 'wave', 'rings')
  g.node('sharp', 'FieldLevels', { low: 0.35, high: 1 })
  g.wire('wave', 'field', 'sharp', 'field')
  g.node('live', 'FieldMath', { fieldOp: 'multiply' })
  g.wire('traces', 'field', 'live', 'a').wire('sharp', 'field', 'live', 'b')
  g.stops('signal', ['#000000', '#0050a0', '#00ffc0', '#fff6c0'], [0, 0.2, 0.6, 1])
  g.node('lines', 'FieldToFrame')
  g.wire('live', 'field', 'lines', 'field').wire('signal', 'palette', 'lines', 'paletteIn')
  // The board itself: the same traces, dim, so the layout shows between pulses.
  g.stops('copper', ['#03140f', '#147a5a'], [0, 1])
  g.node('board', 'FieldToFrame')
  g.wire('traces', 'field', 'board', 'field').wire('copper', 'palette', 'board', 'paletteIn')
  bloom(g, 'glow', 'lines', 0.8, 0.4)
  return lit(g, over(g, 'scene', 'board', 'glow'))
}

/** Broad ribbons of colour pulled through a slow current, like dye in silk; the current quickens and twists harder as the music lifts. */
function silkCurrent() {
  const g = new AudioPackBuilder('Silk Current')
  g.byMood('eddy', 0.05, 0.2)
  g.node('current', 'FieldNoise', { noiseType: 'fbm', scale: 0.24, octaves: 2 })
  g.wire('eddy', 'result', 'current', 'speed')
  g.byMood('slide', 0.01, 0.04)
  g.node('stripes', 'GradientField', { gradientType: 'linear', angle: 30, repeat: 2 })
  g.wire('slide', 'result', 'stripes', 'speed')
  crest(g, 'ribbons', 'stripes')
  g.punch('pull', 'bass', 9, 14, 0.14, 0.4)
  g.node('woven', 'FieldTransform', { edgeMode: 'mirror' })
  g.wire('ribbons', 'field', 'woven', 'field').wire('current', 'field', 'woven', 'dx').wire('current', 'field', 'woven', 'dy').wire('pull', 'result', 'woven', 'strength')
  turningStops(g, ['#ff5d8f', '#ffd166', '#1a0633', '#06d6a0', '#4cc9f0', '#1a0633', '#b5179e', '#ff5d8f'], 26)
  return paintField(g, 'woven')
}

/** A wire icosahedron tumbling in space, trailing spiralling echoes of itself; it swells on the bass. */
function ghostCrystal() {
  const g = new AudioPackBuilder('Ghost Crystal')
  g.node('hue', 'HueCycle', { rate: 0.03, s: 0.75, v: 1 })
  g.byMood('spinA', 14, 70)
  g.byMood('spinB', 22, 110)
  g.punch('size', 'bass', 0.85, 1.15, 0.12, 0.35)
  g.node('solid', 'Wireframe3D', { model: 'icosahedron', projection: 'perspective', perspectiveStrength: 0.5, depthShade: true })
  g.wire('hue', 'color', 'solid', 'color').wire('spinA', 'result', 'solid', 'spinX').wire('spinB', 'result', 'solid', 'spinY').wire('size', 'result', 'solid', 'scale')
  g.byMood('echo', 0.6, 0.82)
  g.node('trail', 'FrameFeedback', { feedbackTransform: 'zoomTurn', scale: 1.07, angle: 5, fade: 0.1, blendMode: 'lighten' })
  g.wire('solid', 'frame', 'trail', 'frame').wire('echo', 'result', 'trail', 'amount')
  bloom(g, 'glow', 'trail', 0.7, 0.35)
  underGlow(g, 'void', ['#040214', '#160a48', '#040214', '#3a0a3c', '#040214'], 0.6)
  return lit(g, over(g, 'scene', 'void', 'glow'))
}

/** Glowing warp and weft threads that sway through each other; the weave pulls tighter on the mids. */
function lissajousLoom() {
  const g = new AudioPackBuilder('Lissajous Loom')
  g.byMood('sway', 0.05, 0.18)
  g.byMood('slide', 0.008, 0.03)
  g.punch('pull', 'mids', 5, 9, 0.14, 0.4)
  const threads = (id: string, angle: number, seed: number, colors: string[]) => {
    g.node(`${id}Lines`, 'GradientField', { gradientType: 'linear', angle, repeat: 3 })
    g.wire('slide', 'result', `${id}Lines`, 'speed')
    crest(g, `${id}Crest`, `${id}Lines`)
    g.node(`${id}Thin`, 'FieldLevels', { low: 0.62, high: 1 })
    g.wire(`${id}Crest`, 'field', `${id}Thin`, 'field')
    g.node(`${id}Wind`, 'FieldNoise', { noiseType: 'fbm', scale: 0.2, octaves: 1, seed })
    g.wire('sway', 'result', `${id}Wind`, 'speed')
    g.node(`${id}Bent`, 'FieldTransform', { edgeMode: 'mirror' })
    g.wire(`${id}Thin`, 'field', `${id}Bent`, 'field').wire(`${id}Wind`, 'field', `${id}Bent`, 'dx').wire(`${id}Wind`, 'field', `${id}Bent`, 'dy').wire('pull', 'result', `${id}Bent`, 'strength')
    g.stops(`${id}Stops`, colors, [0, 0.3, 0.7, 1])
    g.node(id, 'FieldToFrame')
    g.wire(`${id}Bent`, 'field', id, 'field').wire(`${id}Stops`, 'palette', id, 'paletteIn')
  }
  threads('warp', 0, 1, ['#000000', '#7a0a6a', '#ff3d9a', '#ffe0b0'])
  threads('weft', 90, 7, ['#000000', '#0a3a8c', '#2ee6ff', '#eaffff'])
  g.node('weave', 'Blend', { blendMode: 'add', amount: 1 })
  g.wire('warp', 'frame', 'weave', 'a').wire('weft', 'frame', 'weave', 'b')
  bloom(g, 'glow', 'weave', 0.7, 0.4)
  underGlow(g, 'cloth', ['#06021c', '#1c0a55', '#06021c', '#3a0a40', '#06021c'], 0.6)
  return lit(g, over(g, 'scene', 'cloth', 'glow'))
}

/** Living cells of stained glass: their walls drift, colour bands flow out of each core, and every cell breathes on the bass. */
function stainedCells() {
  const g = new AudioPackBuilder('Stained Cells')
  g.byMood('drift', 0.04, 0.14)
  g.node('cells', 'FieldNoise', { noiseType: 'worley', worleyMode: 'f1', scale: 0.22, octaves: 1 })
  g.wire('drift', 'result', 'cells', 'speed')
  g.node('stir', 'FieldNoise', { noiseType: 'fbm', speed: 0.06, scale: 0.24, octaves: 2, seed: 3 })
  g.punch('breathe', 'bass', 1, 1.22, 0.14, 0.4)
  g.byMood('melt', 1, 2.5)
  g.node('view', 'FieldTransform', { edgeMode: 'mirror' })
  g.wire('cells', 'field', 'view', 'field').wire('stir', 'field', 'view', 'dx').wire('stir', 'field', 'view', 'dy')
  g.wire('breathe', 'result', 'view', 'zoom').wire('melt', 'result', 'view', 'strength')
  turningStops(g, ['#05050f', '#d00000', '#ffba08', '#05050f', '#1f6bff', '#b14cff', '#05050f'], 22)
  return paintField(g, 'view')
}

/** Kick, snare and hi-hat each bloom as soft coloured lights over a dark garden. */
function drumGarden() {
  const g = new AudioPackBuilder('Drum Garden')
  g.node('perc', 'PercussionDetect', { sensitivity: 0.55, decay: 0.72, separation: 0.4 })
  g.wire('audio', 'out', 'perc', 'audio')
  g.stops('petals', ['#ff4d6d', '#ffb703', '#8ecae6', '#c77dff', '#80ffdb', '#ff4d6d'])
  g.turning('turned', 'petals', 26)
  g.byMood('reach', 0.55, 0.75)
  g.node('lights', 'PercussionBlobs', { count: 8, decay: 0.55, spawnSpread: 1, blendMode: 'lighten' })
  g.wire('perc', 'kick', 'lights', 'kick').wire('perc', 'snare', 'lights', 'snare').wire('perc', 'hihat', 'lights', 'hihat')
  g.wire('turned', 'palette', 'lights', 'paletteIn').wire('reach', 'result', 'lights', 'size')
  bloom(g, 'glow', 'lights', 0.5, 0.4)
  underGlow(g, 'soil', ['#04100c', '#0a3a2a', '#04100c', '#2a0a3a', '#04100c'], 0.6)
  return lit(g, over(g, 'scene', 'soil', 'glow'))
}

/** Frogs cross a busy road, leaping on the beat; all of it one Code node
 *  (roadHoppersCode.ts). A is the beat hit, B the mood: driving music opens
 *  every lane and sends more frogs out. */
function roadHoppers() {
  const g = new AudioPackBuilder('Road Hoppers')
  g.node('game', 'Code', { globalCode: ROAD_HOPPERS_GLOBAL, code: ROAD_HOPPERS_LOOP })
  g.wire('pulseClamp', 'result', 'game', 'a').wire('mood', 'result', 'game', 'b')
  return g.finish('game')
}

/** A drone fleet marches on the beat and a cannon fires back on it; all of
 *  it one Code node (skySiegeCode.ts). A is the beat hit, B the mood:
 *  driving music brings a bigger fleet, more bombs and a passing saucer. */
function skySiege() {
  const g = new AudioPackBuilder('Sky Siege')
  g.node('game', 'Code', { globalCode: SKY_SIEGE_GLOBAL, code: SKY_SIEGE_LOOP })
  g.wire('pulseClamp', 'result', 'game', 'a').wire('mood', 'result', 'game', 'b')
  return g.finish('game')
}

/** A grazer clears a fresh maze of dots while hunters give chase; all of it
 *  one Code node (mazeGrazerCode.ts). A is the beat hit, B the mood: the
 *  maze glows on the beat and driving music lets more hunters out. */
function mazeGrazer() {
  const g = new AudioPackBuilder('Maze Grazer')
  g.node('game', 'Code', { globalCode: MAZE_GRAZER_GLOBAL, code: MAZE_GRAZER_LOOP })
  g.wire('pulseClamp', 'result', 'game', 'a').wire('mood', 'result', 'game', 'b')
  return g.finish('game')
}

/** In shelf order. Exported as builders so an offline render can make one pattern at a time. */
export const AUDIO_PACK_BUILDERS = [
  silkAndThunder, mistAndNeon, velvetAndVoltage, petalAndShard, tideAndStorm,
  whisperAndRoar, shellAndVortex, dawnAndBlaze, driftAndDrive, lullabyAndRiot,
  subBloom, prismTunnel, auroraCurtain, hexReactor, liquidChrome,
  roseWindowSpectrum, orbitHalo, shockLattice, neonRain, hyperdrive,
  moireDrums, twinHalo, emberStorm, jewelBox, circuitPulse,
  silkCurrent, ghostCrystal, lissajousLoom, stainedCells, drumGarden,
  roadHoppers, skySiege, mazeGrazer,
]

export const AUDIO_PACK_SEEDS = AUDIO_PACK_BUILDERS.map((build) => build())
