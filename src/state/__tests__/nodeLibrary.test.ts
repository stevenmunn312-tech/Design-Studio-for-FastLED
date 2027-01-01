import { describe, it, expect } from 'vitest'
import { isHardwareLibraryHiddenNodeType, isHardwareManagedSignalNodeType, isHardwareOnlyNodeType } from '../../build/hardware'
import { NODE_LIBRARY, NODE_DESCRIPTIONS, PORT_COLORS, portColor, propertyMeta, propertyDescription, propertyLabel, PROPERTY_DESCRIPTIONS, PROPERTY_DESCRIPTIONS_OVERRIDES, PROPERTY_GROUPS, isPropertyEnabled, propertyOptions, isGpioPinProperty, gpioRequirementForProperty, nodeDisplayLabel, isInternalProperty, BUNDLED_TITLES, selectOptionLabel, propertyMetaFor } from '../nodeLibrary'
import { MATH_FUNCTION_NAMES } from '../../nodes/shared/formulaLang'
import { SHIM_NAMES } from '../../nodes/shared/fastledShims'
import { EASE_TYPES, SWEEP_EASE_TYPES } from '../../nodes/math/easing'
import { STEP_VALUE_ABS_LIMIT } from '../../nodes/shared/stepValue'
import { SPIRAL_ARMS } from '../../nodes/generative/limits'
import { MIRROR_SEGMENTS } from '../../nodes/composite/mirror'
import { FLOW_FIELD_COUNT, REACTION_DIFFUSION_MAX_STEPS, STARFIELD_COUNT } from '../../nodes/simulations/limits'
import { CLOCK_TIMER_MAX_SEC } from '../../nodes/shapes/clockTimer'
import { PLAYER_CONTROL_FUNCTIONS, playerControlActionPortsFor } from '../player/playerControlAssignments'

describe('nodeLibrary', () => {
  it('defines dedicated semantic Music Player control and particle bundles', () => {
    const controls = NODE_LIBRARY.find((n) => n.type === 'ControlMap')
    expect(controls).toMatchObject({
      label: 'Player Controls',
      category: 'show',
      outputs: [{ id: 'controls', dataType: 'playercontrols' }],
    })
    // The bundle input, then one port per function, each an id the evaluator
    // and the generators already read — covered in playerControlAssignments.test.ts.
    expect(controls?.inputs.map(({ id }) => id)).toEqual([
      'controlsIn', ...PLAYER_CONTROL_FUNCTIONS.map((entry) => entry.id),
    ])
    expect(PLAYER_CONTROL_FUNCTIONS.map((entry) => entry.id)).toEqual([
      'playPause', 'previous', 'next', 'volume', 'volumeUp', 'volumeDown',
      'ledToggle', 'brightness', 'brightnessUp', 'brightnessDown',
      'patternSelect', 'patternPrevious', 'patternNext',
    ])

    const particles = NODE_LIBRARY.find((n) => n.type === 'PlayerParticles')
    expect(particles).toMatchObject({
      label: 'Player Particles',
      category: 'show',
      outputs: [{ id: 'particleFx', dataType: 'playerparticles' }],
      defaultProperties: { enabled: true, style: 'rise', intensity: 0.8, volleyBursts: 3, restSec: 4, energyGate: 0 },
    })
    expect(particles?.inputs.map((input) => input.id)).toEqual([
      'enabled', 'color', 'intensity', 'randomStyle', 'randomColor',
    ])
    expect(PROPERTY_GROUPS.PlayerParticles.map((group) => group.keys)).toEqual([
      ['enabled', 'intensity', 'randomStyle', 'style', 'randomColor', 'color'],
      ['volleyBursts', 'restSec', 'energyGate'],
    ])

    const player = NODE_LIBRARY.find((n) => n.type === 'PatternMaster')!
    const playerActions = playerControlActionPortsFor('player').map((port) => port.id)
    expect(player.inputs.map((input) => input.id)).toEqual([
      'audio', 'controls', 'patternset', 'transitions', 'particleFx',
      'beat', 'volume', 'autoChange', 'minTime', 'maxTime', 'transitionSec', 'beatTransitions', 'energyPacing', 'dwellsAndBursts',
      ...playerActions,
    ])
    expect(player.actionInputs).toEqual(playerActions)
    expect(player.inputs).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: 'controls', dataType: 'playercontrols' }),
      expect.objectContaining({ id: 'particleFx', dataType: 'playerparticles' }),
    ]))
    expect(player.inputs.map((p) => p.id)).not.toEqual(expect.arrayContaining([
      'particles', 'particleColor', 'particleIntensity', 'randomColor', 'randomStyle',
    ]))
    expect(player.defaultProperties).not.toHaveProperty('particles')
    expect(PORT_COLORS).toMatchObject({ playercontrols: expect.any(String), playerparticles: expect.any(String) })
  })

  it('exposes an Audio capability source with an explicit audio output', () => {
    const audio = NODE_LIBRARY.find((node) => node.type === 'Audio')
    expect(audio).toMatchObject({
      category: 'input',
      defaultProperties: { sourceId: 'kind:microphone' },
      outputs: [{ id: 'audio', dataType: 'audio' }],
    })
  })

  it('keeps PCM1802 line in hardware-created and signal-carrying', () => {
    const lineIn = NODE_LIBRARY.find((node) => node.type === 'LineInput')
    expect(lineIn).toMatchObject({
      label: 'Line In',
      outputs: [{ id: 'audio', dataType: 'audio' }],
      defaultProperties: { partId: 'pcm1802-line-in-adc', channel: 'Both' },
    })
    expect(isHardwareLibraryHiddenNodeType('LineInput')).toBe(true)
    expect(isHardwareManagedSignalNodeType('LineInput')).toBe(true)
    expect(gpioRequirementForProperty('LineInput', 'i2sDout', {})).toEqual({
      capability: 'digitalInput', pullup: false,
    })
    expect(gpioRequirementForProperty('LineInput', 'i2sMclk', {})).toEqual({
      capability: 'digitalOutput', pullup: false,
    })
  })

  it('gives Image nodes placement and transform defaults', () => {
    expect(NODE_LIBRARY.find((n) => n.type === 'Image')?.defaultProperties).toEqual({
      fit: 'stretch',
      positionX: 0.5,
      positionY: 0.5,
      rotation: '0',
      flipX: false,
      flipY: false,
      sampling: 'nearest',
      brightness: 1,
      background: '#000000',
      zoom: 1,
      cropX: 0.5,
      cropY: 0.5,
      saturation: 1,
      contrast: 1,
      hueShift: 0,
      monochrome: false,
      gamma: 1,
      paletteLevels: 'full',
      dithering: 'none',
      playbackRate: 1,
      loop: true,
    })
  })

  it('gives the Image node animation playback defaults', () => {
    // The Image node handles both stills and animations, so it carries the
    // playback defaults too (AnimatedImage was merged into it).
    expect(NODE_LIBRARY.find((n) => n.type === 'Image')?.defaultProperties).toMatchObject({
      playbackRate: 1,
      loop: true,
      sampling: 'nearest',
      paletteLevels: 'full',
    })
    expect(NODE_LIBRARY.find((n) => n.type === 'AnimatedImage')).toBeUndefined()
  })

  it('connects Image data to a bounded palette extraction node', () => {
    const image = NODE_LIBRARY.find((n) => n.type === 'Image')
    const extract = NODE_LIBRARY.find((n) => n.type === 'PaletteFromImage')
    expect(image?.outputs).toContainEqual({ id: 'image', label: 'Image Data', dataType: 'image' })
    expect(extract).toMatchObject({
      category: 'color',
      subcategory: 'Palettes',
      inputs: [{ id: 'image', label: 'Image', dataType: 'image' }],
      outputs: [{ id: 'palette', label: 'Palette', dataType: 'palette' }],
      defaultProperties: { count: 6 },
    })
    expect(propertyMeta('PaletteFromImage', 'count')).toEqual({
      control: 'slider',
      min: 2,
      max: 8,
      step: 1,
    })
    expect(propertyLabel('PaletteFromImage', 'count')).toBe('Colors')
  })

  it('ships a Line that spans the matrix at 0–1 Units', () => {
    expect(NODE_LIBRARY.find((n) => n.type === 'Line')?.defaultProperties).toMatchObject({
      units: 'normalized', x1: 0, y1: 0, x2: 1, y2: 1,
    })
  })

  it('makes RadialBurst ring density and KickShock tiling functional controls', () => {
    const radial = NODE_LIBRARY.find((n) => n.type === 'RadialBurst')
    const shock = NODE_LIBRARY.find((n) => n.type === 'KickShock')
    expect(radial?.inputs.find((port) => port.id === 'rings')?.label).toBe('Rings')
    expect(radial?.defaultProperties).toMatchObject({ rings: 8 })
    expect(propertyMeta('RadialBurst', 'rings')).toMatchObject({ control: 'slider', min: 1, max: 32 })
    expect(shock?.defaultProperties).toMatchObject({ tiles: 1 })
    expect(propertyMeta('KickShock', 'tiles')).toMatchObject({ control: 'slider', min: 1, max: 8 })
  })

  it('gives formula nodes editable inputs and in-app vocabulary help', () => {
    expect(NODE_LIBRARY.find((n) => n.type === 'FormulaPattern')?.defaultProperties).toMatchObject({ a: 0, b: 0 })
    const help = propertyDescription('FormulaPattern', 'formula') ?? ''
    expect(help).toMatch(/Variables: x, y, cx, cy, r, angle, t, W, H, a, b\./)
    expect(help).toMatch(/Constants: PI, PHI\./)
    for (const name of [...MATH_FUNCTION_NAMES, ...SHIM_NAMES]) expect(help, name).toMatch(new RegExp(`[ :]${name}[,.]`))
    expect(propertyDescription('FieldFormula', 'formula')).toMatch(/beatsin8.*fieldIn/)
  })

  it('every node in the shelf has a tooltip description', () => {
    const missing = NODE_LIBRARY.filter((n) => !NODE_DESCRIPTIONS[n.type]).map((n) => n.type)
    expect(missing).toEqual([])
  })

  // D-08.8 lock-in: a property with no tooltip falls back to the Help
  // reference's generated sentence, which is where undocumented knobs hid.
  it('every editable property of every node has a tooltip description', () => {
    const missing: string[] = []
    for (const node of NODE_LIBRARY) {
      for (const key of Object.keys(node.defaultProperties ?? {})) {
        if (!isInternalProperty(key) && !propertyDescription(node.type, key)) missing.push(`${node.type}.${key}`)
      }
    }
    expect(missing).toEqual([])
  })

  it('every per-node tooltip override names a property or input that node has', () => {
    const byType = new Map(NODE_LIBRARY.map((n) => [n.type, n]))
    const stale: string[] = []
    for (const [nodeType, overrides] of Object.entries(PROPERTY_DESCRIPTIONS_OVERRIDES)) {
      const node = byType.get(nodeType)
      if (!node) { stale.push(nodeType); continue }
      const known = new Set([...Object.keys(node.defaultProperties ?? {}), ...node.inputs.map((port) => port.id)])
      // Edited on the node body and stored only when they differ from the
      // default, so they are absent from defaultProperties.
      // A differential sensor's S- (`negPin`) is written only when its part has one.
      const bodyEdited = new Set(['patternWeights', 'patternEnergy', 'patternEntry', 'sequence', 'negPin'])
      for (const key of Object.keys(overrides)) {
        if (!known.has(key) && !bodyEdited.has(key)) stale.push(`${nodeType}.${key}`)
      }
    }
    expect(stale).toEqual([])
  })

  // A colour for a dataType nothing carries tints a handle that cannot exist;
  // a live dataType with no colour silently falls back to the float/bool grey
  // and stops reading as its own type. Both are drift, so both are caught.
  it('colours exactly the port dataTypes that exist', () => {
    const live = new Set<string>()
    for (const node of NODE_LIBRARY) {
      for (const port of node.inputs) live.add(port.dataType)
      for (const port of node.outputs) live.add(port.dataType)
    }
    expect(live.size).toBeGreaterThan(8)
    expect(Object.keys(PORT_COLORS).filter((t) => !live.has(t))).toEqual([])
    expect([...live].filter((t) => !(t in PORT_COLORS)).sort()).toEqual([])
  })

  it('descriptions are concise single lines', () => {
    for (const [type, desc] of Object.entries(NODE_DESCRIPTIONS)) {
      expect(desc, type).not.toContain('\n')
      expect(desc.length, type).toBeLessThanOrEqual(80)
    }
  })

  it('property tooltip descriptions are single lines with no per-node override collisions', () => {
    for (const [key, desc] of Object.entries(PROPERTY_DESCRIPTIONS)) {
      expect(desc, key).not.toContain('\n')
    }
    for (const [nodeType, overrides] of Object.entries(PROPERTY_DESCRIPTIONS_OVERRIDES)) {
      for (const [key, desc] of Object.entries(overrides)) {
        expect(desc, `${nodeType}.${key}`).not.toContain('\n')
      }
    }
  })

  it('propertyDescription prefers a per-node override over the generic description', () => {
    expect(propertyDescription('Fire', 'direction')).toMatch(/^Which way the flame rises. Auto/)
    expect(propertyDescription('Transition', 'direction')).toBe('Slide direction for the Wipe / Push styles.')
    expect(propertyDescription('SDCard', 'audioOutput')).toBe(PROPERTY_DESCRIPTIONS.audioOutput)
    expect(propertyDescription('DFPlayerOutput', 'audioOutput')).toMatch(/^Speaker uses/)
    expect(propertyDescription('Shape', 'nonexistentProp')).toBeUndefined()
  })

  it('slider ranges match the clamps preview and firmware apply', () => {
    // Fire clamps intensity to 0-1 and Blobs keeps 1-6 blobs on both sides.
    expect(propertyMeta('Fire', 'intensity')).toMatchObject({ control: 'slider', min: 0, max: 1 })
    expect(propertyMeta('Blobs', 'count')).toMatchObject({ control: 'slider', min: 1, max: 6 })
    // The rest name the same constant the preview and the sketch bound to.
    expect(propertyMeta('Spiral', 'arms')).toMatchObject({ min: SPIRAL_ARMS.min, max: SPIRAL_ARMS.max })
    expect(propertyMeta('Mirror', 'segments')).toMatchObject({ min: MIRROR_SEGMENTS.min, max: MIRROR_SEGMENTS.max })
    expect(propertyMeta('FlowField', 'count')).toMatchObject({ min: FLOW_FIELD_COUNT.min, max: FLOW_FIELD_COUNT.max })
    expect(propertyMeta('Starfield', 'count')).toMatchObject({ min: STARFIELD_COUNT.min, max: STARFIELD_COUNT.max })
    expect(propertyMeta('ReactionDiffusion', 'steps')).toMatchObject({ min: 1, max: REACTION_DIFFUSION_MAX_STEPS })
    expect(propertyMeta('Timer', 'durationSec')).toMatchObject({ min: 0, max: CLOCK_TIMER_MAX_SEC })
    // xyLayout.ts divides a panel layout into at most 16 tiles each way.
    expect(propertyMeta('MatrixOutput', 'tilesX')).toMatchObject({ min: 1, max: 16 })
    expect(propertyMeta('MatrixOutput', 'tilesY')).toMatchObject({ min: 1, max: 16 })
  })

  it('bounds every number a beginner would otherwise type freely', () => {
    for (const [nodeType, key] of [
      ['Spiral', 'arms'], ['Mirror', 'segments'], ['Shape', 'size'],
      ['Timer', 'durationSec'], ['Amplifier', 'maxVolume'],
      ['RTCInput', 'startYear'], ['Text', 'scroll'], ['Path', 'scale'], ['FrameFeedback', 'angle'],
    ]) {
      expect(propertyMeta(nodeType, key)?.control, `${nodeType}.${key}`).toBe('slider')
    }
  })

  it('types wide-range settings into a bounded number field rather than a slider', () => {
    for (const [nodeType, key] of [
      ['DMXInput', 'universe'], ['DMXInput', 'udpPort'], ['LightInput', 'maxLux'],
      ['Timer', 'durationSec'], ['RTCInput', 'startYear'], ['Amplifier', 'maxVolume'],
      ['Sunrise', 'duration'], ['Sunrise', 'start'],
    ]) {
      expect(propertyMeta(nodeType, key), `${nodeType}.${key}`).toMatchObject({ control: 'slider', entry: 'number' })
    }
  })

  it('port colours distinguish bool events from float controls despite compatibility', () => {
    expect(portColor('float')).not.toBe(portColor('bool'))
    expect(portColor('frame')).not.toBe(portColor('color'))
    expect(portColor('palette')).not.toBe(portColor('audio'))
    expect(portColor('patternset')).not.toBe(portColor('audio'))
    expect(portColor('mystery')).toBe(portColor('float'))  // unknown → default
  })

  it('HueCycle exposes a bounded cycles-per-second color source', () => {
    const hueCycle = NODE_LIBRARY.find((n) => n.type === 'HueCycle')
    expect(hueCycle?.category).toBe('color')
    expect(hueCycle?.inputs.map((port) => port.id)).toEqual(['rate', 's', 'v'])
    expect(hueCycle?.outputs).toEqual([{ id: 'color', label: 'Color', dataType: 'color' }])
    expect(hueCycle?.defaultProperties).toEqual({ rate: 0.1, s: 1, v: 1 })
    expect(propertyMeta('HueCycle', 'rate')).toMatchObject({ control: 'slider', min: 0, max: 4, step: 0.01 })
  })

  it('PaletteSweep bundles palette sampling, round-trip rate, and easing', () => {
    const sweep = NODE_LIBRARY.find((n) => n.type === 'PaletteSweep')
    expect(sweep?.category).toBe('color')
    expect(sweep?.inputs.map((port) => port.id)).toEqual(['paletteIn', 'rate'])
    expect(sweep?.outputs).toEqual([{ id: 'color', label: 'Color', dataType: 'color' }])
    expect(sweep?.defaultProperties).toEqual({ palette: 'rainbow', rate: 0.1, motion: 'pingPong', easing: 'inOutSine' })
    expect(propertyMeta('PaletteSweep', 'rate')).toMatchObject({ control: 'slider', min: 0, max: 4, step: 0.01 })
    expect(propertyMeta('PaletteSweep', 'motion')).toEqual({ control: 'select', options: ['pingPong', 'loop'] })
    // Ease's own curves, so one name is one curve on both nodes.
    expect(propertyMeta('PaletteSweep', 'easing')).toEqual({
      control: 'select', options: ['linear', 'inOutSine', 'inOutQuad', 'inOutCubic'],
    })
    for (const easing of SWEEP_EASE_TYPES) expect(EASE_TYPES).toContain(easing)
  })

  it('BeatDetect sliders use a narrow, beat-friendly range', () => {
    expect(NODE_LIBRARY.find((n) => n.type === 'BeatDetect')?.defaultProperties).toMatchObject({
      threshold: 0.4,
      attack: 0.55,
      decay: 0.25,
    })
    expect(propertyMeta('BeatDetect', 'threshold')).toMatchObject({ control: 'slider', min: 0, max: 1 })
    expect(propertyMeta('BeatDetect', 'attack')).toMatchObject({ control: 'slider', min: 0, max: 1 })
    expect(propertyMeta('BeatDetect', 'decay')).toMatchObject({ control: 'slider', min: 0, max: 1 })
  })

  it('BeatDetect outputs only Beat and BPM; its readout shows the tuning diagnostics', () => {
    const bd = NODE_LIBRARY.find((n) => n.type === 'BeatDetect')
    expect(bd?.outputs.map((p) => p.id)).toEqual([
      'beat', 'bpm',
    ])
  })

  it('PercussionDetect exposes kick/snare/hihat with tunable heuristics', () => {
    const pd = NODE_LIBRARY.find((n) => n.type === 'PercussionDetect')
    expect(pd?.category).toBe('audio')
    expect(pd?.outputs.map((p) => p.id)).toEqual(['kick', 'snare', 'hihat'])
    expect(pd?.defaultProperties).toMatchObject({ sensitivity: 0.55, decay: 0.72, separation: 0.4 })
    expect(propertyMeta('PercussionDetect', 'sensitivity')).toMatchObject({ control: 'slider', min: 0, max: 1 })
    expect(propertyMeta('PercussionDetect', 'separation')).toMatchObject({ control: 'slider', min: 0, max: 1 })
  })

  it('AudioFeatures exposes vocals, energy, loudness, silence and level controls in Audio', () => {
    const af = NODE_LIBRARY.find((n) => n.type === 'AudioFeatures')
    expect(af?.category).toBe('audio')
    // Level is declared last, so the outputs before it keep their places.
    expect(af?.outputs.map((p) => p.id)).toEqual(['vocals', 'energy', 'loudness', 'silence', 'level'])
    expect(af?.defaultProperties).toMatchObject({ sensitivity: 0.5, gate: 0.12, smoothing: 0.8 })
    expect(propertyMeta('AudioFeatures', 'gate')).toMatchObject({ control: 'slider', min: 0, max: 1 })
    expect(propertyMeta('AudioFeatures', 'smoothing')).toMatchObject({ control: 'slider', min: 0, max: 0.95 })
  })

  it("AudioFeatures.gate has a display label and tooltip explaining what it gates", () => {
    expect(propertyLabel('AudioFeatures', 'gate')).toBe('Silence Gate')
    expect(propertyDescription('AudioFeatures', 'gate')).toMatch(/silence/i)
  })

  it('AudioHue has default properties so it renders without being wired', () => {
    const audioHue = NODE_LIBRARY.find((n) => n.type === 'AudioHue')
    expect(audioHue?.defaultProperties).toEqual({
      mode: 'balance', hueStart: 0, hueSpan: 240,
      bass: 0.5, mids: 0.5, treble: 0.5,
      bassWeight: 0.5, midsWeight: 0.3, trebleWeight: 0.2,
    })
  })

  it('AudioHue exposes its band mix as bounded, labelled weights', () => {
    for (const key of ['bassWeight', 'midsWeight', 'trebleWeight']) {
      expect(propertyMeta('AudioHue', key)).toEqual({ control: 'slider', min: 0, max: 1, step: 0.01 })
      expect(propertyDescription('AudioHue', key)).toMatch(/Weighted Sum: how much \w+ contributes/)
    }
    expect(propertyLabel('AudioHue', 'bassWeight')).toBe('bass weight')
    expect(propertyLabel('AudioHue', 'midsWeight')).toBe('mids weight')
    expect(propertyLabel('AudioHue', 'trebleWeight')).toBe('treble weight')
  })

  it("FFTAnalyzer's bands tooltip says it only sizes the meter", () => {
    expect(propertyDescription('FFTAnalyzer', 'bands')).toMatch(/meter/i)
    expect(propertyDescription('FFTAnalyzer', 'bands')).toMatch(/display only/i)
  })

  it('MicInput exposes FastLED processor gain without obsolete custom gate controls', () => {
    const mic = NODE_LIBRARY.find((n) => n.type === 'MicInput')
    expect(mic?.category).toBe('input')
    expect(mic?.defaultProperties).toMatchObject({
      gain: 1,
    })
    expect(mic?.defaultProperties).not.toHaveProperty('agc')
    expect(mic?.defaultProperties).not.toHaveProperty('threshold')
    expect(mic?.defaultProperties).not.toHaveProperty('attack')
    expect(mic?.defaultProperties).not.toHaveProperty('decay')
    expect(mic?.defaultProperties).not.toHaveProperty('sampleRate')
    expect(propertyMeta('MicInput', 'gain')).toMatchObject({ control: 'slider', min: 0, max: 20 })
  })

  it('AudioFlow exposes speed/scale as normalized animatable inputs', () => {
    const af = NODE_LIBRARY.find((n) => n.type === 'AudioFlow')
    expect(af?.inputs.map((p) => p.id)).toEqual(['bass', 'mids', 'treble', 'speed', 'scale', 'paletteIn', 'audio'])
    expect(af?.defaultProperties).toMatchObject({ speed: 0.5, scale: 0.5, palette: 'rainbow' })
    expect(propertyMeta('AudioFlow', 'speed')).toMatchObject({ control: 'slider', min: 0, max: 1 })
    expect(propertyMeta('AudioFlow', 'scale')).toMatchObject({ control: 'slider', min: 0, max: 1 })
  })

  it('ColorTrails exposes autonomous flow controls plus optional audio modulation', () => {
    const trails = NODE_LIBRARY.find((n) => n.type === 'ColorTrails')
    expect(trails?.subcategory).toBe('Audio-Reactive')
    expect(NODE_DESCRIPTIONS.ColorTrails).toContain('Stefan Petrick')
    // Every flow knob is a port as well as a field: the evaluator and the
    // generator already read each one wire-then-property, so declaring them
    // only decides whether a socket can be drawn on it.
    expect(trails?.inputs.map((p) => p.id)).toEqual([
      'bass', 'mids', 'treble', 'beat', 'paletteIn',
      'flowSpeed', 'flowStrength', 'flowScale',
      'xSpeed', 'xStrength', 'xScale', 'ySpeed', 'yStrength', 'yScale',
      'displacement', 'endpointSpeed', 'colorSpeed', 'trailLength', 'independentAxes', 'audio',
    ])
    expect(trails?.defaultProperties).toMatchObject({
      injectionMode: 'Moving Line', flowMode: 'Scrolling',
      flowSpeed: 0.1, flowStrength: 1, flowScale: 0.33, independentAxes: false,
      xSpeed: 0.1, xStrength: 1, xScale: 0.33,
      ySpeed: 0.1, yStrength: 1, yScale: 0.32,
      displacement: 1.8, endpointSpeed: 0.35, colorSpeed: 0.1,
      trailLength: 14.4, palette: 'rainbow', seed: 42,
    })
    expect(propertyMeta('ColorTrails', 'flowSpeed')).toMatchObject({ control: 'slider', min: -2, max: 2 })
    expect(propertyMeta('ColorTrails', 'xSpeed')).toMatchObject({ control: 'slider', min: -2, max: 2 })
    expect(propertyMeta('ColorTrails', 'injectionMode')).toMatchObject({ control: 'select', options: ['Moving Line', 'Rainbow Border', 'Both'] })
    expect(propertyMeta('ColorTrails', 'flowMode')).toMatchObject({ control: 'select', options: ['Scrolling', 'Morphing 2D'] })
    expect(propertyMeta('ColorTrails', 'displacement')).toMatchObject({ control: 'slider', min: 0, max: 4 })
    // Seconds of half-life, covering the old Persistence (0.9–0.9999 a frame is 0.11–115.5 s).
    expect(propertyMeta('ColorTrails', 'trailLength')).toMatchObject({ control: 'slider', min: 0.1, max: 120 })
  })

  it('ColorTrails links its axes until Independent axes shows the X and Y sets', () => {
    const linked = { ...NODE_LIBRARY.find((n) => n.type === 'ColorTrails')!.defaultProperties }
    const apart = { ...linked, independentAxes: true }
    for (const key of ['flowSpeed', 'flowStrength', 'flowScale']) {
      expect(isPropertyEnabled('ColorTrails', key, linked), key).toBe(true)
      expect(isPropertyEnabled('ColorTrails', key, apart), key).toBe(false)
    }
    for (const key of ['xSpeed', 'xStrength', 'xScale', 'ySpeed', 'yStrength', 'yScale']) {
      expect(isPropertyEnabled('ColorTrails', key, linked), key).toBe(false)
      expect(isPropertyEnabled('ColorTrails', key, apart), key).toBe(true)
    }
    for (const key of ['independentAxes', 'trailLength', 'displacement']) {
      expect(isPropertyEnabled('ColorTrails', key, linked), key).toBe(true)
      expect(isPropertyEnabled('ColorTrails', key, apart), key).toBe(true)
    }
  })

  it('AnimARTrix exposes the credited five-effect audio-reactive instrument', () => {
    const animartrix = NODE_LIBRARY.find((n) => n.type === 'Animartrix')
    expect(animartrix?.label).toBe('AnimARTrix')
    expect(animartrix?.subcategory).toBe('Audio-Reactive')
    expect(NODE_DESCRIPTIONS.Animartrix).toContain('Stefan Petrick')
    expect(animartrix?.inputs.map((p) => p.id)).toEqual([
      'bass', 'mids', 'treble', 'kick', 'snare', 'hihat', 'beat', 'speed', 'audioAmount', 'audio',
    ])
    expect(animartrix?.defaultProperties).toMatchObject({ effect: 'Water', speed: 0.65, audioAmount: 1 })
    // Each band is a field as well as a socket, holding exactly the reading the
    // evaluator and the generator already fell back to — so an unwired band is
    // dialable for judging the pattern without audio, and reads the same as it
    // always did until someone moves it.
    expect(animartrix?.defaultProperties).toMatchObject({
      bass: 0, mids: 0, treble: 0, kick: 0, snare: 0, hihat: 0,
    })
    expect(animartrix?.propertyInputs).toMatchObject({
      bass: 'bass', mids: 'mids', treble: 'treble', kick: 'kick', snare: 'snare', hihat: 'hihat',
    })
    expect(propertyMeta('Animartrix', 'effect')).toMatchObject({
      control: 'select',
      options: ['Water', 'Polar Waves', 'RGB Blobs', 'Spiralus', 'Complex Kaleido'],
    })
    expect(propertyMeta('Animartrix', 'audioAmount')).toMatchObject({ control: 'slider', min: 0, max: 2 })
  })

  it('MidrangeWaves exposes reactivity, normalized speed, and palette inputs', () => {
    const mw = NODE_LIBRARY.find((n) => n.type === 'MidrangeWaves')
    expect(mw?.inputs.map((p) => p.id)).toEqual(['mids', 'reactivity', 'speed', 'paletteIn', 'audio'])
    expect(mw?.defaultProperties).toMatchObject({ reactivity: 0.7, speed: 0.5, palette: 'ocean' })
    expect(propertyMeta('MidrangeWaves', 'reactivity')).toMatchObject({ control: 'slider', min: 0, max: 1 })
    expect(propertyMeta('MidrangeWaves', 'speed')).toMatchObject({ control: 'slider', min: 0, max: 1 })
  })

  it('SpectrumVisualizer Three Band exposes palette-driven reactivity and speed controls', () => {
    const visualizer = NODE_LIBRARY.find((n) => n.type === 'SpectrumVisualizer')
    expect(visualizer?.inputs.map((p) => p.id)).toEqual(expect.arrayContaining(['bass', 'mids', 'treble', 'reactivity', 'speed', 'paletteIn']))
    expect(visualizer?.propertyInputs).toMatchObject({ reactivity: 'reactivity', speed: 'speed' })
    expect(visualizer?.defaultProperties).toMatchObject({ reactivity: 0.7, speed: 0.6, mirror: true })
    expect(propertyMeta('SpectrumVisualizer', 'style')).toMatchObject({ options: expect.arrayContaining(['Three Band']) })
    expect(propertyMeta('SpectrumVisualizer', 'reactivity')).toMatchObject({ control: 'slider', min: 0, max: 1 })
    expect(propertyMeta('SpectrumVisualizer', 'speed')).toMatchObject({ control: 'slider', min: 0, max: 1 })
    for (const key of ['reactivity', 'speed', 'mirror']) {
      expect(isPropertyEnabled('SpectrumVisualizer', key, { style: 'Three Band' }), key).toBe(true)
      expect(isPropertyEnabled('SpectrumVisualizer', key, { style: 'Bars' }), key).toBe(false)
    }
    // Three Band eases its unwired bands with Smoothing.
    expect(isPropertyEnabled('SpectrumVisualizer', 'smoothing', { style: 'Three Band' })).toBe(true)
    for (const key of ['tilt', 'peakHold', 'peakGravity']) {
      expect(isPropertyEnabled('SpectrumVisualizer', key, { style: 'Three Band' }), key).toBe(false)
    }
  })

  it('SpectrumVisualizer exposes full-spectrum display and falling-peak controls', () => {
    const visualizer = NODE_LIBRARY.find((n) => n.type === 'SpectrumVisualizer')
    expect(visualizer?.subcategory).toBe('Audio-Reactive')
    expect(visualizer?.inputs.map((p) => p.id)).toEqual([
      'audio', 'paletteIn',
      'gain', 'smoothing', 'tilt', 'peakHold', 'peakGravity', 'waterfallSpeed',
      'bass', 'mids', 'treble', 'reactivity', 'speed', 'mirror',
    ])
    // `bands` sizes the emitted band array, so it has no socket.
    expect(visualizer?.inputs.map((p) => p.id)).not.toContain('bands')
    expect(visualizer?.propertyInputs).not.toHaveProperty('bands')
    expect(visualizer?.defaultProperties).toMatchObject({
      style: 'Bars', bands: 16, gain: 1.25, smoothing: 0.58, tilt: 0.2,
      peakHold: 0.4, peakGravity: 1.8, waterfallSpeed: 10, palette: 'citrus',
    })
    expect(propertyMeta('SpectrumVisualizer', 'style')).toMatchObject({
      control: 'select', options: ['Bars', 'Centre Mirror', 'Ribbon', 'Orbit', 'Waterfall', 'Three Band'],
    })
    expect(propertyMeta('SpectrumVisualizer', 'bands')).toMatchObject({ control: 'slider', min: 4, max: 32 })
    expect(propertyMeta('SpectrumVisualizer', 'peakHold')).toMatchObject({ control: 'slider', min: 0, max: 2 })
    expect(isPropertyEnabled('SpectrumVisualizer', 'peakGravity', { style: 'Bars' })).toBe(true)
    expect(isPropertyEnabled('SpectrumVisualizer', 'peakGravity', { style: 'Waterfall' })).toBe(false)
    expect(isPropertyEnabled('SpectrumVisualizer', 'waterfallSpeed', { style: 'Waterfall' })).toBe(true)
  })

  /*
   * A power amplifier takes line level, never I2S, so it carries no pin
   * properties at all: offering BCLK/LRC/DIN would invite three jumpers to
   * pads that do not exist on the part.
   */
  it('gives a power amplifier no GPIO properties', () => {
    const def = NODE_LIBRARY.find((n) => n.type === 'PowerAmplifier')!
    expect(Object.keys(def.defaultProperties ?? {}).filter((key) => isGpioPinProperty('PowerAmplifier', key))).toEqual([])
    // Nor a volume: the decoder's is the DAC's, the stage the board drives.
    expect(def.defaultProperties).not.toHaveProperty('maxVolume')
  })

  it('BassRings exposes bass, reactivity, normalized speed, and palette inputs', () => {
    const br = NODE_LIBRARY.find((n) => n.type === 'BassRings')
    expect(br?.inputs.map((p) => p.id)).toEqual(['bass', 'reactivity', 'speed', 'paletteIn', 'audio'])
    expect(br?.defaultProperties).toMatchObject({ reactivity: 0.7, speed: 0.5, palette: 'lava' })
    expect(propertyMeta('BassRings', 'reactivity')).toMatchObject({ control: 'slider', min: 0, max: 1 })
    expect(propertyMeta('BassRings', 'speed')).toMatchObject({ control: 'slider', min: 0, max: 1 })
  })

  it('MidrangeBloom exposes reactivity, normalized speed, and palette inputs', () => {
    const mb = NODE_LIBRARY.find((n) => n.type === 'MidrangeBloom')
    expect(mb?.inputs.map((p) => p.id)).toEqual(['mids', 'reactivity', 'speed', 'paletteIn', 'audio'])
    expect(mb?.defaultProperties).toMatchObject({ reactivity: 0.7, speed: 0.5, palette: 'party' })
    expect(propertyMeta('MidrangeBloom', 'reactivity')).toMatchObject({ control: 'slider', min: 0, max: 1 })
    expect(propertyMeta('MidrangeBloom', 'speed')).toMatchObject({ control: 'slider', min: 0, max: 1 })
  })

  it('TrebleSparks exposes a palette input with a cool default', () => {
    const ts = NODE_LIBRARY.find((n) => n.type === 'TrebleSparks')
    expect(ts?.inputs.map((p) => p.id)).toEqual(['treble', 'density', 'paletteIn', 'audio'])
    expect(ts?.defaultProperties).toMatchObject({ density: 0.5, palette: 'ice' })
  })

  it('TreblePrism exposes reactivity, normalized speed, and a palette input', () => {
    const tp = NODE_LIBRARY.find((n) => n.type === 'TreblePrism')
    expect(tp?.inputs.map((p) => p.id)).toEqual(['treble', 'reactivity', 'speed', 'paletteIn', 'audio'])
    expect(tp?.defaultProperties).toMatchObject({ reactivity: 0.7, speed: 0.5, palette: 'amethyst' })
    expect(propertyMeta('TreblePrism', 'reactivity')).toMatchObject({ control: 'slider', min: 0, max: 1 })
    expect(propertyMeta('TreblePrism', 'speed')).toMatchObject({ control: 'slider', min: 0, max: 1 })
  })

  it('Confetti exposes normalized speed, palette input, and fading speckle defaults', () => {
    const cf = NODE_LIBRARY.find((n) => n.type === 'Confetti')
    expect(cf?.inputs.map((p) => p.id)).toEqual(['speed', 'paletteIn', 'density', 'trail'])
    expect(cf?.defaultProperties).toMatchObject({ speed: 0.45, density: 0.25, trail: 0.35, palette: 'party' })
    expect(propertyMeta('Confetti', 'speed')).toMatchObject({ control: 'slider', min: 0, max: 1 })
  })

  it('Juggle exposes normalized speed, palette input, and a bounded dot count', () => {
    const jg = NODE_LIBRARY.find((n) => n.type === 'Juggle')
    expect(jg?.inputs.map((p) => p.id)).toEqual(['speed', 'paletteIn', 'count'])
    expect(jg?.defaultProperties).toMatchObject({ speed: 0.5, count: 4, palette: 'rainbow' })
    expect(jg?.defaultProperties).not.toHaveProperty('trail')
    expect(propertyMeta('Juggle', 'speed')).toMatchObject({ control: 'slider', min: 0, max: 1 })
    expect(propertyMeta('Juggle', 'count')).toMatchObject({ control: 'slider', min: 1, max: 8 })
  })

  it('Path exposes base/color/t/speed inputs with selectable curve presets', () => {
    const path = NODE_LIBRARY.find((n) => n.type === 'Path')
    expect(path?.inputs.map((p) => p.id)).toEqual(['base', 'color', 't', 'speed', 'scale', 'thickness', 'r', 'g', 'b'])
    expect(path?.defaultProperties).toMatchObject({ pathShape: 'circle', t: 0, speed: 0.25, scale: 0.8, thickness: 1.25 })
    expect(propertyMeta('Path', 'pathShape')).toMatchObject({ control: 'select' })
    expect((propertyMeta('Path', 'pathShape') as { options?: string[] }).options).toEqual(['circle', 'heart', 'lissajous', 'rose', 'star', 'square', 'infinity', 'custom'])
    expect(propertyMeta('Path', 'thickness')).toMatchObject({ control: 'slider', min: 0.5 })
  })

  it('Noise exposes both frame and raw field outputs', () => {
    const nz = NODE_LIBRARY.find((n) => n.type === 'Noise')
    expect(nz?.outputs.map((p) => p.id)).toEqual(['frame', 'field'])
    expect(propertyMeta('Noise', 'noiseType')).toMatchObject({ control: 'select' })
    expect((propertyMeta('Noise', 'noiseType') as { options?: string[] }).options).toContain('noise4d')
  })

  it('Saturation carries the old Color Boost as Keep Brightness', () => {
    expect(NODE_LIBRARY.some((n) => n.type === 'ColorBoost')).toBe(false)
    const sat = NODE_LIBRARY.find((n) => n.type === 'Saturation')
    expect(sat?.inputs.map((p) => p.id)).toEqual(['frame', 'amount', 'keepBrightness'])
    expect(sat?.defaultProperties).toEqual({ amount: 1, keepBrightness: false })
    expect(propertyMeta('Saturation', 'amount')).toMatchObject({ control: 'slider', min: 0, max: 2 })
  })

  it('BrightnessMod exposes a safe amplification range', () => {
    expect(propertyMeta('BrightnessMod', 'brightness')).toEqual({
      control: 'slider', min: 0, max: 3, step: 0.01,
    })
  })

  it('AudioCascade exposes full-spectrum audio inputs with normalized controls', () => {
    const ac = NODE_LIBRARY.find((n) => n.type === 'AudioCascade')
    expect(ac?.inputs.map((p) => p.id)).toEqual(['bass', 'mids', 'treble', 'reactivity', 'speed', 'paletteIn', 'audio'])
    expect(ac?.defaultProperties).toMatchObject({ reactivity: 0.7, speed: 0.5, palette: 'rainbow' })
    expect(propertyMeta('AudioCascade', 'reactivity')).toMatchObject({ control: 'slider', min: 0, max: 1 })
    expect(propertyMeta('AudioCascade', 'speed')).toMatchObject({ control: 'slider', min: 0, max: 1 })
  })

  it('MusicLibrary shelves with the show pipeline nodes', () => {
    const musicLibrary = NODE_LIBRARY.find((n) => n.type === 'MusicLibrary')
    expect(musicLibrary?.category).toBe('show')
    expect(musicLibrary?.defaultProperties).toEqual({})
  })

  it('RTCInput is the library Clock: schedule-friendly fields and a time-source choice', () => {
    const rtc = NODE_LIBRARY.find((n) => n.type === 'RTCInput')
    expect(rtc?.category).toBe('input')
    expect(rtc?.label).toBe('Clock')
    // A library node now, like Audio; the DS3231 is its provider on the bench.
    expect(isHardwareLibraryHiddenNodeType('RTCInput')).toBe(false)
    expect(isHardwareOnlyNodeType('RtcModule')).toBe(true)
    const module = NODE_LIBRARY.find((n) => n.type === 'RtcModule')
    expect(module?.inputs).toEqual([])
    expect(module?.outputs).toEqual([])
    expect(module?.defaultProperties).toMatchObject({ partId: 'ds3231-rtc-module', sdaPin: 21, sclPin: 22 })
    expect(rtc?.inputs).toEqual([])
    expect(rtc?.outputs.map((port) => port.id)).toEqual([
      // The same reading addressed to a simple panel, which takes one wire.
      'display',
      'dateTime', 'valid', 'synced', 'stale', 'hour', 'minute', 'second', 'weekday', 'day', 'month', 'year', 'secondsOfDay', 'weekend',
    ])
    expect(rtc?.defaultProperties).not.toHaveProperty('sdaPin')
    expect(rtc?.defaultProperties).toMatchObject({
      timeSource: 'Compile Time',
      ntpServer: 'pool.ntp.org',
      timeZone: 'UTC',
      startYear: 2026,
      startMonth: 1,
      startDay: 1,
      startHour: 12,
      startMinute: 0,
      startSecond: 0,
    })
    expect(isPropertyEnabled('RTCInput', 'startYear', { timeSource: 'Manual' })).toBe(true)
    expect(isPropertyEnabled('RTCInput', 'startYear', { timeSource: 'Compile Time' })).toBe(false)
    expect(isPropertyEnabled('RTCInput', 'ntpServer', { timeSource: 'NTP' })).toBe(true)
    expect(isPropertyEnabled('RTCInput', 'ntpServer', { timeSource: 'Manual' })).toBe(false)
    expect(isGpioPinProperty('RTCInput', 'sdaPin')).toBe(false)
    expect(isGpioPinProperty('RtcModule', 'sdaPin')).toBe(true)
    expect(propertyMeta('RTCInput', 'timeSource')).toEqual({
      control: 'select',
      options: ['Compile Time', 'Manual', 'NTP', 'DS3231'],
    })
  })

  it('ScheduleTrigger exposes window state, both pulses, and window progress', () => {
    const sched = NODE_LIBRARY.find((n) => n.type === 'ScheduleTrigger')
    expect(sched?.category).toBe('signal')
    expect(sched?.outputs.map((port) => port.id)).toEqual(['active', 'start', 'end', 'progress'])
    // One clock wire, plus the switch that pauses the schedule.
    expect(sched?.inputs.map((port) => port.id)).toEqual(['dateTime', 'enabled'])
    expect(propertyMeta('ScheduleTrigger', 'start')).toEqual({ control: 'time' })
    // The end of a window only makes sense for the Window mode.
    expect(isPropertyEnabled('ScheduleTrigger', 'end', { scheduleMode: 'Window' })).toBe(true)
    expect(isPropertyEnabled('ScheduleTrigger', 'end', { scheduleMode: 'Trigger' })).toBe(false)
  })

  it('Trigger shows initial state only for the Toggle variant', () => {
    const trigger = NODE_LIBRARY.find((n) => n.type === 'Trigger')
    expect(trigger?.defaultProperties).toMatchObject({ initialState: false })
    expect(isPropertyEnabled('Trigger', 'initialState', { triggerOp: 'toggle' })).toBe(true)
    expect(isPropertyEnabled('Trigger', 'initialState', { triggerOp: 'debounce' })).toBe(false)
    expect(isPropertyEnabled('Trigger', 'stableTime', { triggerOp: 'toggle' })).toBe(false)
  })

  it('ClockDisplay offers RTC-fed clock layouts plus Stopwatch/Timer faces that draw a wired Seconds', () => {
    const clock = NODE_LIBRARY.find((n) => n.type === 'ClockDisplay')
    expect(clock?.category).toBe('pattern')
    expect(clock?.subcategory).toBe('Shapes & Text')
    expect(clock?.inputs.map((port) => port.id)).toEqual([
      'dateTime', 'base', 'color', 'seconds', 'x', 'y', 'radius',
      'r', 'g', 'b',
    ])
    expect(clock?.outputs.map((port) => port.id)).toEqual(['frame'])
    expect(clock?.defaultProperties).toMatchObject({
      displayMode: 'Digital HH:MM',
      x: 0.5,
      y: 0.5,
      radius: 6,
    })
    expect(clock?.defaultProperties).not.toHaveProperty('run')
    expect(clock?.defaultProperties).not.toHaveProperty('durationSec')
    expect(propertyMeta('ClockDisplay', 'displayMode')).toEqual({
      control: 'select',
      options: ['Digital HH:MM', 'Digital HH:MM:SS', 'Digital 12H', 'Digital + Date', 'Analog', 'Analog + Date', 'Stopwatch', 'Timer'],
    })
    expect(propertyMeta('ClockDisplay', 'radius')).toMatchObject({ control: 'slider', min: 2, max: 16 })
    expect(propertyLabel('Timer', 'durationSec')).toBe('duration (s)')
    expect(nodeDisplayLabel('ClockDisplay', { displayMode: 'Analog + Date' }, 'Clock Display')).toBe('Clock · Analog + Date')
    expect(isPropertyEnabled('ClockDisplay', 'radius', { displayMode: 'Analog' })).toBe(true)
    expect(isPropertyEnabled('ClockDisplay', 'radius', { displayMode: 'Digital HH:MM' })).toBe(false)
  })

  it('Timer is a signal node with a transport, and Duration only matters in Timer mode', () => {
    const timer = NODE_LIBRARY.find((n) => n.type === 'Timer')
    expect(timer?.category).toBe('signal')
    expect(timer?.label).toBe('Timer')
    expect(timer?.inputs.map((port) => port.id)).toEqual(['run', 'reset', 'durationSec'])
    expect(timer?.outputs.map((port) => [port.id, port.dataType])).toEqual([['seconds', 'float'], ['done', 'bool']])
    expect(timer?.defaultProperties).toMatchObject({ mode: 'Timer', run: true, reset: false, durationSec: 300 })
    expect(propertyMeta('Timer', 'mode')).toEqual({ control: 'select', options: ['Stopwatch', 'Timer'] })
    expect(isPropertyEnabled('Timer', 'durationSec', { mode: 'Timer' })).toBe(true)
    expect(isPropertyEnabled('Timer', 'durationSec', { mode: 'Stopwatch' })).toBe(false)
  })

  it('bounds Show duration and SD SPI pins to their runtime ranges', () => {
    expect(propertyMeta('CrossfadeCycle', 'fade')).toEqual({ control: 'slider', min: 0, max: 20, step: 0.1 })
    for (const key of ['sdCsPin', 'sdSckPin', 'sdMisoPin', 'sdMosiPin']) {
      expect(propertyMeta('SDCard', key), key).toEqual({ control: 'slider', min: 0, max: 255, step: 1 })
    }
  })

  it('PerformanceGenerator exposes a frame output, which is where its show is going', () => {
    // Not because a normal sketch renders it — it does not; the SD player drives
    // the LEDs from the card. It exists because the destination has to be
    // *stated*: without it the player took its LED config from whichever
    // MatrixOutput came first in the node array, and the canvas showed a chain
    // that stopped in mid-air next to an output asking to be fed.
    // `shows` stays gone: it was a cable to the SD Card, which is a bench part.
    // `display` is the second output, and is a real one: the generator holds a
    // track, so it answers for it on the same envelope Music Player publishes.
    expect(NODE_LIBRARY.find((n) => n.type === 'PerformanceGenerator')?.outputs).toEqual([
      { id: 'frame', label: 'Show', dataType: 'frame' },
      { id: 'display', label: 'Display', dataType: 'display' },
    ])
    // The collection it schedules, then the transition pool and the palettes
    // it chooses from, then Controls and its on-demand direct actions.
    const generator = NODE_LIBRARY.find((n) => n.type === 'PerformanceGenerator')
    const performanceActions = playerControlActionPortsFor('performance').map((port) => port.id)
    expect(generator?.inputs.map((p) => p.id))
      .toEqual(['patternset', 'transitions', 'palettes', 'controls', ...performanceActions])
    expect(generator?.actionInputs).toEqual(performanceActions)
    expect(generator?.defaultProperties).toMatchObject({ useGroupInputs: true })
    // The show plays down the Show wire like any engine's frames, so there is
    // no switch for where it is drawn.
    expect(generator?.defaultProperties).not.toHaveProperty('showInMainPreview')
  })

  it('adds the PIR and LDR as bench parts, not sidebar nodes', () => {
    // Both are physical modules, so they follow the same rule every other part
    // does: they exist because they are on the hardware view. Draggable from
    // the sidebar, a graph could claim a sensor no board is wired to.
    for (const type of ['MotionInput', 'LightInput']) {
      const def = NODE_LIBRARY.find((n) => n.type === type)
      expect(def, type).toBeTruthy()
      expect(def!.category).toBe('input')
      expect(isHardwareLibraryHiddenNodeType(type), type).toBe(true)
      expect(isHardwareManagedSignalNodeType(type), type).toBe(true)
    }

    expect(NODE_LIBRARY.find((n) => n.type === 'MotionInput')!.outputs)
      .toEqual([{ id: 'motion', label: 'Motion', dataType: 'bool' }])
    expect(NODE_LIBRARY.find((n) => n.type === 'LightInput')!.outputs)
      .toEqual([
        { id: 'level', label: 'Level', dataType: 'float' },
        { id: 'lux', label: 'Lux', dataType: 'float' },
      ])
  })

  it('Particles gates its extra variant-specific controls by particleType', () => {
    const p = NODE_LIBRARY.find((n) => n.type === 'Particles')
    expect(p?.defaultProperties).toMatchObject({ size: 1, count: 24, spread: 1, gravity: 1, bounce: 1 })
    expect(propertyMeta('Particles', 'size')).toMatchObject({ control: 'slider', min: 0.25, max: 3 })

    // `size` applies to every mode; the rest are gated to the modes that read them.
    expect(isPropertyEnabled('Particles', 'size', { particleType: 'fountain' })).toBe(true)
    expect(isPropertyEnabled('Particles', 'size', { particleType: 'fireflies' })).toBe(true)

    expect(isPropertyEnabled('Particles', 'count', { particleType: 'fireflies' })).toBe(true)
    expect(isPropertyEnabled('Particles', 'count', { particleType: 'bounce' })).toBe(true)
    expect(isPropertyEnabled('Particles', 'count', { particleType: 'luminova' })).toBe(true)
    expect(isPropertyEnabled('Particles', 'count', { particleType: 'fountain' })).toBe(false)

    expect(isPropertyEnabled('Particles', 'spread', { particleType: 'fountain' })).toBe(true)
    expect(isPropertyEnabled('Particles', 'spread', { particleType: 'comet' })).toBe(false)

    expect(isPropertyEnabled('Particles', 'gravity', { particleType: 'drops' })).toBe(true)
    expect(isPropertyEnabled('Particles', 'gravity', { particleType: 'snow' })).toBe(false)

    expect(isPropertyEnabled('Particles', 'bounce', { particleType: 'drops' })).toBe(true)
    expect(isPropertyEnabled('Particles', 'bounce', { particleType: 'fountain' })).toBe(false)

    // Rate drives the spawning displays only; Decay only the ones that fade.
    expect(isPropertyEnabled('Particles', 'rate', { particleType: 'fountain' })).toBe(true)
    for (const mode of ['bounce', 'fireflies', 'luminova', 'comet', 'meteor']) {
      expect(isPropertyEnabled('Particles', 'rate', { particleType: mode }), mode).toBe(false)
    }
    expect(isPropertyEnabled('Particles', 'decay', { particleType: 'luminova' })).toBe(true)
    for (const mode of ['snow', 'bubbles', 'fireflies', 'bounce']) {
      expect(isPropertyEnabled('Particles', 'decay', { particleType: mode }), mode).toBe(false)
    }
    // A removed mode runs as fountain on both sides, so it gates as fountain does.
    for (const mode of ['orbit', 'confetti']) {
      expect(isPropertyEnabled('Particles', 'count', { particleType: mode }), mode).toBe(false)
      expect(isPropertyEnabled('Particles', 'rate', { particleType: mode }), mode).toBe(true)
      expect(isPropertyEnabled('Particles', 'gravity', { particleType: mode }), mode).toBe(true)
    }
  })

  it('Fire keeps the direction/turbulence/mirror/seed controls for every style', () => {
    const n = NODE_LIBRARY.find((nd) => nd.type === 'Fire')
    expect(n?.defaultProperties).toMatchObject({
      direction: 'auto', turbulence: 1, mirror: false, seed: 0,
    })
    expect(n?.defaultProperties).not.toHaveProperty('paletteMix')
    expect(propertyMeta('Fire', 'direction')).toMatchObject({ control: 'select' })
    expect((propertyMeta('Fire', 'direction') as { options?: string[] }).options)
      .toEqual(['auto', 'up', 'down', 'left', 'right'])
    // Both sides round turbulence to a whole kernel width, so the slider steps by one.
    expect(propertyMeta('Fire', 'turbulence')).toMatchObject({ control: 'slider', min: 0, max: 2, step: 1 })
    for (const key of ['direction', 'turbulence', 'mirror', 'seed']) {
      expect(isPropertyEnabled('Fire', key, { fireStyle: 'fire2012' }), key).toBe(true)
    }
    // The classic Fire2012 style runs on cooling/sparking, not intensity.
    expect(isPropertyEnabled('Fire', 'intensity', { fireStyle: 'fire2012' })).toBe(false)
  })

  it('Frame Transform runs its rates both ways and shows Scale and Sampling only when Smooth', () => {
    for (const rate of ['rotationRate', 'scaleRate', 'offsetXRate', 'offsetYRate']) {
      expect(propertyMeta('FrameTransform', rate), rate).toMatchObject({ control: 'slider', min: -360, max: 360 })
    }
    for (const key of ['scale', 'scaleRate', 'edgeMode', 'sampling']) {
      expect(isPropertyEnabled('FrameTransform', key, { mode: 'smooth' }), key).toBe(true)
      expect(isPropertyEnabled('FrameTransform', key, { mode: 'exact' }), key).toBe(false)
    }
    for (const key of ['rotation', 'rotationRate', 'offsetX', 'offsetYRate', 'flipX']) {
      expect(isPropertyEnabled('FrameTransform', key, { mode: 'exact' }), key).toBe(true)
    }
    // Each rate names its unit.
    expect(propertyLabel('FrameTransform', 'rotationRate')).toBe('rate (°/s)')
    expect(propertyLabel('FrameTransform', 'scaleRate')).toBe('rate (%/s)')
    expect(propertyLabel('FrameTransform', 'offsetXRate')).toBe('X rate (px/s)')
  })

  it('Comment has no ports and a text + color default', () => {
    const c = NODE_LIBRARY.find((n) => n.type === 'Comment')
    expect(c?.category).toBe('note')
    expect(c?.inputs).toEqual([])
    expect(c?.outputs).toEqual([])
    expect(c?.defaultProperties).toMatchObject({ text: 'Note', color: '#ffd24a' })
  })

  it('bounds the Input category GPIO fallback to Arduino numeric pin aliases', () => {
    expect(propertyMeta('MicInput', 'i2sWs')).toEqual({ control: 'slider', min: 0, max: 255, step: 1 })
    expect(propertyMeta('MicInput', 'i2sSck')).toEqual({ control: 'slider', min: 0, max: 255, step: 1 })
    expect(propertyMeta('MicInput', 'i2sSd')).toEqual({ control: 'slider', min: 0, max: 255, step: 1 })
    expect(propertyMeta('ButtonBank', 'pin')).toEqual({ control: 'slider', min: 0, max: 255, step: 1 })
    expect(propertyMeta('PotInput', 'pin')).toEqual({ control: 'slider', min: 0, max: 255, step: 1 })
    expect(propertyMeta('EncoderInput', 'pinA')).toEqual({ control: 'slider', min: 0, max: 255, step: 1 })
    expect(propertyMeta('EncoderInput', 'pinB')).toEqual({ control: 'slider', min: 0, max: 255, step: 1 })
    expect(propertyMeta('EncoderInput', 'pinSW')).toEqual({ control: 'slider', min: 0, max: 255, step: 1 })
  })

  it('bounds MidiInput note/cc to a 0-127 slider', () => {
    expect(propertyMeta('MidiInput', 'note')).toEqual({ control: 'slider', min: 0, max: 127, step: 1 })
    expect(propertyMeta('MidiInput', 'cc')).toEqual({ control: 'slider', min: 0, max: 127, step: 1 })
  })

  it('flags hardware-input and SDCard GPIO properties for the board-aware picker', () => {
    expect(isGpioPinProperty('MicInput', 'i2sWs')).toBe(true)
    expect(isGpioPinProperty('MicInput', 'i2sSck')).toBe(true)
    expect(isGpioPinProperty('MicInput', 'i2sSd')).toBe(true)
    expect(isGpioPinProperty('MicInput', 'gain')).toBe(false)
    expect(isGpioPinProperty('ButtonBank', 'pin')).toBe(true)
    expect(isGpioPinProperty('PotInput', 'pin')).toBe(true)
    expect(isGpioPinProperty('EncoderInput', 'pinA')).toBe(true)
    expect(isGpioPinProperty('EncoderInput', 'pinB')).toBe(true)
    expect(isGpioPinProperty('EncoderInput', 'pinSW')).toBe(true)
    expect(isGpioPinProperty('EncoderInput', 'resetOnPress')).toBe(false)
    expect(isGpioPinProperty('SDCard', 'sdCsPin')).toBe(true)
    expect(isGpioPinProperty('SDCard', 'sdSckPin')).toBe(true)
    expect(isGpioPinProperty('SDCard', 'sdMisoPin')).toBe(true)
    expect(isGpioPinProperty('SDCard', 'sdMosiPin')).toBe(true)
    expect(isGpioPinProperty('SDCard', 'i2sBclk')).toBe(false)
    expect(isGpioPinProperty('SDCard', 'maxVolume')).toBe(false)
    expect(isGpioPinProperty('MatrixOutput', 'dataPin')).toBe(true)
    expect(isGpioPinProperty('MatrixOutput', 'clockPin')).toBe(true)
    expect(isGpioPinProperty('MatrixOutput', 'brightness')).toBe(false)
    expect(isGpioPinProperty('MatrixOutput', 'hub75R1Pin')).toBe(true)
    expect(isGpioPinProperty('MatrixOutput', 'hub75OePin')).toBe(true)
    expect(isGpioPinProperty('MatrixOutput', 'hub75ColorDepthBits')).toBe(false)
  })

  it('assigns electrical requirements to generated pin roles', () => {
    expect(gpioRequirementForProperty('PotInput', 'pin', {})).toEqual({
      capability: 'analogInput',
      pullup: false,
    })
    expect(gpioRequirementForProperty('ButtonBank', 'pin', { pullup: true })).toEqual({
      capability: 'digitalInput',
      pullup: true,
    })
    expect(gpioRequirementForProperty('EncoderInput', 'pinA', { pullup: false })).toEqual({
      capability: 'digitalInput',
      pullup: false,
    })
    expect(gpioRequirementForProperty('MicInput', 'i2sSd', {})).toEqual({
      capability: 'digitalInput',
      pullup: false,
    })
    expect(gpioRequirementForProperty('MicInput', 'i2sSck', {})).toEqual({
      capability: 'digitalOutput',
      pullup: false,
    })
    expect(gpioRequirementForProperty('SDCard', 'sdMisoPin', {})).toEqual({
      capability: 'digitalInput',
      pullup: false,
    })
    expect(gpioRequirementForProperty('SDCard', 'sdMosiPin', {})).toEqual({
      capability: 'digitalOutput',
      pullup: false,
    })
  })

  it('bounds MatrixOutput pins to the shared GPIO range', () => {
    expect(propertyMeta('MatrixOutput', 'dataPin')).toEqual({ control: 'slider', min: 0, max: 255, step: 1 })
    expect(propertyMeta('MatrixOutput', 'clockPin')).toEqual({ control: 'slider', min: 0, max: 255, step: 1 })
    expect(propertyMeta('MatrixOutput', 'hub75R1Pin')).toEqual({ control: 'slider', min: 0, max: 255, step: 1 })
    expect(propertyMeta('MatrixOutput', 'hub75ColorDepthBits')).toEqual({ control: 'slider', min: 1, max: 8, step: 1 })
  })

  it('offers the white LED mode only on an RGBW strip, under Rendering', () => {
    expect(isPropertyEnabled('MatrixOutput', 'rgbwMode', { form: 'strip', chipset: 'SK6812-RGBW' })).toBe(true)
    expect(isPropertyEnabled('MatrixOutput', 'rgbwMode', { form: 'strip', chipset: 'SK6812' })).toBe(false)
    expect(isPropertyEnabled('MatrixOutput', 'rgbwMode', { form: 'hub75', chipset: 'SK6812-RGBW' })).toBe(false)
    expect(propertyOptions('MatrixOutput', 'rgbwMode', { chipset: 'SK6812-RGBW' })).toEqual(['exact', 'white', 'boosted', 'max', 'off'])
    expect(selectOptionLabel('MatrixOutput', 'rgbwMode', 'off')).toBe('RGB only')
    expect(propertyLabel('MatrixOutput', 'rgbwMode')).toBe('white LED')
    expect(PROPERTY_GROUPS.MatrixOutput.find((group) => group.key === 'rendering')?.keys).toContain('rgbwMode')
  })

  it('offers a data rate only on clocked chipsets, from that chipset\'s list', () => {
    expect(isPropertyEnabled('MatrixOutput', 'dataRateMhz', { form: 'strip', chipset: 'APA102' })).toBe(true)
    expect(isPropertyEnabled('MatrixOutput', 'dataRateMhz', { form: 'strip', chipset: 'WS2812B' })).toBe(false)
    expect(isPropertyEnabled('MatrixOutput', 'dataRateMhz', { form: 'hub75', chipset: 'HD108' })).toBe(false)
    expect(propertyOptions('MatrixOutput', 'dataRateMhz', { chipset: 'HD108' })).toEqual(['6', '8', '10', '12', '16', '20', '25', '30', '40'])
    expect(propertyOptions('MatrixOutput', 'dataRateMhz', { chipset: 'WS2812B' })).toEqual([])
    expect(propertyMeta('MatrixOutput', 'dataRateMhz')).toMatchObject({ control: 'select', numeric: true })
    expect(propertyDescription('MatrixOutput', 'dataRateMhz')).toMatch(/long APA102 runs lose data/)
  })

  it('gates MatrixOutput HUB75 wiring to the HUB75 chipset', () => {
    const hub75 = { form: 'hub75', chipset: 'HUB75' }
    const ws2812 = { form: 'matrix', chipset: 'WS2812B' }
    expect(isPropertyEnabled('MatrixOutput', 'hub75R1Pin', hub75)).toBe(true)
    expect(isPropertyEnabled('MatrixOutput', 'hub75ClkPin', hub75)).toBe(true)
    expect(isPropertyEnabled('MatrixOutput', 'hub75ColorDepthBits', hub75)).toBe(true)
    expect(isPropertyEnabled('MatrixOutput', 'hub75R1Pin', ws2812)).toBe(false)
    // A single-wire chipset still owns dataPin/colorOrder/serpentine; HUB75 doesn't.
    expect(isPropertyEnabled('MatrixOutput', 'dataPin', hub75)).toBe(false)
    expect(isPropertyEnabled('MatrixOutput', 'colorOrder', hub75)).toBe(false)
    expect(isPropertyEnabled('MatrixOutput', 'serpentine', hub75)).toBe(false)
    expect(isPropertyEnabled('MatrixOutput', 'dataPin', ws2812)).toBe(true)
  })

  it('offers Start corner and First run only on an LED matrix that is not custom-mapped', () => {
    for (const key of ['startCorner', 'firstRun']) {
      expect(isPropertyEnabled('MatrixOutput', key, { form: 'matrix', layout: 'matrix' })).toBe(true)
      expect(isPropertyEnabled('MatrixOutput', key, { form: 'matrix', layout: 'panels' })).toBe(true)
      expect(isPropertyEnabled('MatrixOutput', key, { form: 'matrix', layout: 'custom' })).toBe(false)
      for (const form of ['hub75', 'strip', 'ring', 'corkscrew']) {
        expect(isPropertyEnabled('MatrixOutput', key, { form })).toBe(false)
      }
    }
    expect(NODE_LIBRARY.find((definition) => definition.type === 'MatrixOutput')?.defaultProperties)
      .toMatchObject({ startCorner: 'top-left', firstRun: 'horizontal' })
    expect(selectOptionLabel('MatrixOutput', 'startCorner', 'bottom-left')).toBe('Bottom-left')
    expect(selectOptionLabel('MatrixOutput', 'firstRun', 'vertical')).toBe('Vertical (columns)')
  })

  it('gates MatrixOutput hub75EPin on hub75WideScan', () => {
    expect(isPropertyEnabled('MatrixOutput', 'hub75EPin', { form: 'hub75', chipset: 'HUB75', hub75WideScan: true })).toBe(true)
    expect(isPropertyEnabled('MatrixOutput', 'hub75EPin', { form: 'hub75', chipset: 'HUB75', hub75WideScan: false })).toBe(false)
    expect(isPropertyEnabled('MatrixOutput', 'hub75EPin', { form: 'matrix', chipset: 'WS2812B', hub75WideScan: true })).toBe(false)
  })

  it('MatrixOutput defaults HUB75 wiring off with a full pin set to fall back on', () => {
    const matrixOutput = NODE_LIBRARY.find((n) => n.type === 'MatrixOutput')
    expect(matrixOutput?.defaultProperties?.chipset).toBe('WS2812B')
    expect(matrixOutput?.defaultProperties).toMatchObject({
      hub75WideScan: false,
      hub75ColorDepthBits: 8,
    })
    const pins = [
      'hub75R1Pin', 'hub75G1Pin', 'hub75B1Pin', 'hub75R2Pin', 'hub75G2Pin', 'hub75B2Pin',
      'hub75APin', 'hub75BPin', 'hub75CPin', 'hub75DPin', 'hub75EPin',
      'hub75ClkPin', 'hub75LatPin', 'hub75OePin',
    ]
    const values = pins.map((key) => (matrixOutput?.defaultProperties as Record<string, unknown>)[key])
    for (const value of values) expect(typeof value).toBe('number')
    // No two HUB75 lines should default onto the same GPIO.
    expect(new Set(values).size).toBe(values.length)
  })

  it('EncoderInput defaults resetOnPress to off', () => {
    const enc = NODE_LIBRARY.find((n) => n.type === 'EncoderInput')
    expect(enc?.defaultProperties).toMatchObject({ resetOnPress: false })
  })

  it('math todo nodes expose editable defaults before wiring', () => {
    const defaults = (type: string) => NODE_LIBRARY.find((n) => n.type === type)?.defaultProperties ?? {}
    expect(defaults('Math')).toEqual({ mathOp: 'add', a: 0, b: 0 })
    expect(defaults('Clamp')).toMatchObject({ value: 0, min: 0, max: 1 })
    expect(defaults('MapRange')).toMatchObject({ value: 0, inMin: 0, inMax: 1, outMin: 0, outMax: 1, clampOutput: false })
    expect(NODE_LIBRARY.find((n) => n.type === 'MapRange')?.inputs.map((port) => port.id)).toEqual([
      'value', 'inMin', 'inMax', 'outMin', 'outMax',
    ])
    // The ranges are nearly always typed: only Value is drawn until asked for.
    expect(NODE_LIBRARY.find((n) => n.type === 'MapRange')?.defaultExposedInputs).toEqual(['value'])
    expect(NODE_LIBRARY.find((n) => n.type === 'Clamp')?.defaultExposedInputs).toEqual(['value'])
    expect(defaults('Ease')).toMatchObject({ easeType: 'inOutCubic', t: 0 })
    expect(defaults('Function')).toEqual({ fn: 'sin', x: 0 })
    expect(defaults('Smooth')).toMatchObject({ value: 0, response: 0.25 })
    expect(defaults('SampleHold')).toMatchObject({ value: 0 })
    expect(defaults('Compare')).toMatchObject({ a: 0, b: 0.5 })
  })

  it('lets Step Value be typed across the range its normaliser accepts', () => {
    // A 0–255 brightness or a 60–180 BPM counter once could not be set: the
    // ±100 sliders refused anything outside them.
    for (const key of ['initial', 'minimum', 'maximum']) {
      expect(propertyMeta('StepValue', key), key).toMatchObject({ min: -STEP_VALUE_ABS_LIMIT, max: STEP_VALUE_ABS_LIMIT, entry: 'number' })
    }
    expect(propertyMeta('StepValue', 'step')).toMatchObject({ max: STEP_VALUE_ABS_LIMIT, entry: 'number' })
  })

  it('exposes every Ease variant with a descriptive bundled title', () => {
    // Fast Approx is a CPU detail with no visible difference: not offered,
    // but a node saved with it still shows and runs it.
    expect(propertyMeta('Ease', 'easeType')).toEqual({
      control: 'select',
      options: EASE_TYPES.filter((type) => type !== 'inOutApprox'),
    })
    expect(propertyOptions('Ease', 'easeType', {})).not.toContain('inOutApprox')
    expect(propertyOptions('Ease', 'easeType', { easeType: 'inOutApprox' })).toContain('inOutApprox')
    for (const easeType of EASE_TYPES) {
      expect(nodeDisplayLabel('Ease', { easeType }, 'Ease'), easeType).not.toBe('Ease')
    }
    // Every two-ended curve says so in the same words.
    for (const easeType of EASE_TYPES.filter((type) => type.startsWith('inOut'))) {
      expect(nodeDisplayLabel('Ease', { easeType }, 'Ease'), easeType).toMatch(/^Ease In\/Out · /)
    }
    expect(nodeDisplayLabel('Ease', { easeType: 'unknown' }, 'Ease')).toBe('Ease')
  })

  it('names select options in their dropdowns rather than showing raw ids', () => {
    // A bundled variant select reads as the header it gives the node...
    expect(selectOptionLabel('Trigger', 'triggerOp', 'pulseDivider')).toBe('Pulse Divider')
    expect(selectOptionLabel('Ease', 'easeType', 'inQuad')).toBe('Ease In · Quad')
    // ...less the "Name · " every one of its titles shares.
    expect(selectOptionLabel('Path', 'pathShape', 'circle')).toBe('Circle')
    expect(selectOptionLabel('SpectrumVisualizer', 'style', 'Centre Mirror')).toBe('Mirror')
    // Written labels for ids that are not words, on every node that has them.
    expect(selectOptionLabel('GradientSampler', 'mixMode', 'hsvShort')).toBe('Hue, short way')
    expect(selectOptionLabel('GradientFrame', 'mixMode', 'hsvLong')).toBe('Hue, long way')
    expect(selectOptionLabel('HarmonyPalette', 'harmony', 'splitComplementary')).toBe('Split complementary')
    expect(selectOptionLabel('Poline', 'position', 'smoothStep')).toBe('Smooth step')
    expect(selectOptionLabel('HSVToRGB', 'hueUnits', 'bytes')).toBe('0–255 wheel')
    // Anything else reads as itself.
    expect(selectOptionLabel('Noise', 'palette', 'ocean')).toBe('ocean')
  })

  it('narrows HSV → RGB Hue to 255 on the 0–255 wheel', () => {
    expect(propertyMetaFor('HSVToRGB', 'h', { hueUnits: 'degrees' })).toMatchObject({ max: 360 })
    expect(propertyMetaFor('HSVToRGB', 'h', { hueUnits: 'bytes' })).toMatchObject({ max: 255 })
    expect(propertyMetaFor('HSVToRGB', 's', { hueUnits: 'bytes' })).toEqual(propertyMeta('HSVToRGB', 's'))
  })

  // Derived from the title table, so a variant added to a select without a
  // title (Luminova was) shows up here rather than as the bare node name.
  it('titles every option of every bundled node variant select', () => {
    for (const [nodeType, { prop }] of Object.entries(BUNDLED_TITLES)) {
      for (const option of propertyOptions(nodeType, prop, {})) {
        expect(nodeDisplayLabel(nodeType, { [prop]: option }, '<untitled>'), `${nodeType} ${option}`).not.toBe('<untitled>')
      }
    }
  })

  it('color todo nodes expose editable defaults and bounded hue controls', () => {
    const defaults = (type: string) => NODE_LIBRARY.find((n) => n.type === type)?.defaultProperties ?? {}
    expect(defaults('GradientSampler')).toEqual({
      t: 0, rA: 0, gA: 200, bA: 255, rB: 255, gB: 0, bB: 255, mixMode: 'rgb',
    })
    expect(defaults('RGBToHSV')).toMatchObject({ r: 0, g: 0, b: 0 })
    expect(defaults('HSVToRGB')).toEqual({ hueUnits: 'degrees', h: 0, s: 1, v: 1 })
    expect(propertyMeta('HSVToRGB', 'h')).toEqual({ control: 'slider', min: 0, max: 360, step: 1 })
  })

  it('signal todo nodes expose bounded controls and compatibility defaults', () => {
    expect(NODE_LIBRARY.find((n) => n.type === 'Random')?.defaultProperties).toMatchObject({ min: 0, max: 1, seed: 0 })
    expect(propertyMeta('Random', 'seed')).toEqual({ control: 'slider', min: 0, max: 9999, step: 1 })
    expect(NODE_LIBRARY.find((n) => n.type === 'Envelope')?.defaultProperties).toMatchObject({ attack: 0, decay: 0.5 })
    expect(propertyMeta('Envelope', 'attack')).toEqual({ control: 'slider', min: 0, max: 5, step: 0.05 })
    expect(propertyMeta('Envelope', 'decay')).toEqual({ control: 'slider', min: 0.05, max: 5, step: 0.05 })
    expect(propertyMeta('Wave', 'bpm')).toEqual({ control: 'slider', min: 1, max: 220, step: 1 })
  })

  it('explains that Function needs an explicit X signal to animate', () => {
    expect(propertyDescription('Function', 'x')).toMatch(/does not animate on its own/i)
  })

  it('has tooltips for serialDebug and pullup', () => {
    expect(propertyDescription('MicInput', 'serialDebug')).toMatch(/serial monitor/i)
    expect(propertyDescription('EncoderInput', 'pullup')).toMatch(/INPUT_PULLUP/)
  })
})
