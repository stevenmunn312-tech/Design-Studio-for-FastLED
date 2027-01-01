/*
 * How the inspector groups a node type's properties into sections. Split from
 * nodeLibrary.ts, which still exports all of it.
 */
import { BOARD_NETWORK_KEYS } from './peripherals/boardNetwork'

/** A named, collapsible section of a node's inline property editors (StudioNode). */
export interface PropertyGroup {
  key: string
  label: string
  keys: string[]
}

/**
 * Collapsible-section layout for nodes whose property list is long enough to
 * dwarf the node otherwise: every node that draws more than six rows at its
 * defaults is listed here (`nodeLibrary.test.ts` holds the rule); everything
 * else falls back to a flat list (`propertyGroupsFor` returns `null`). A
 * property not covered by any group still renders, ungrouped, after the
 * listed sections — so adding a new property to one of these nodes degrades
 * gracefully instead of disappearing. Groups start collapsed, so a node's
 * master controls (the player's volume, the LED output's enable switch) lead
 * in a group of their own rather than trailing the sections ungrouped. A row
 * the node's current mode does not use is hidden, not listed disabled, so a
 * per-variant group (Geometry Field's three fields) drops out whole while
 * another variant is chosen.
 */
export const PROPERTY_GROUPS: Record<string, PropertyGroup[]> = {
  // The board's one network identity, which every network node on it shares.
  // Its Wi-Fi name and password sit beside these in the Board's settings, kept
  // on this machine rather than as properties (networkCredentials.ts).
  Board: [
    { key: 'dataLine', label: 'LED Data Line', keys: ['levelShifterPartId'] },
    { key: 'network', label: 'Network', keys: [...BOARD_NETWORK_KEYS, 'wirelessUpdates'] },
  ],
  DMXInput: [
    { key: 'source', label: 'Firmware Source', keys: ['inputMode', 'universe', 'udpPort'] },
  ],
  DdpInput: [
    { key: 'source', label: 'Listener', keys: ['udpPort'] },
  ],
  EspNowInput: [
    { key: 'source', label: 'Listener', keys: ['channel', 'valueNumber'] },
    { key: 'lost', label: 'Signal lost', keys: ['timeoutSeconds', 'whenLost', 'fallback'] },
  ],
  WebRemoteInput: [
    { key: 'page', label: 'Page', keys: ['title'] },
  ],
  StreamOutput: [
    { key: 'target', label: 'Target', keys: ['streamProtocol', 'host', 'port', 'baud'] },
  ],
  RTCInput: [
    { key: 'source', label: 'Clock Source', keys: ['timeSource'] },
    { key: 'network', label: 'NTP', keys: ['ntpServer'] },
    { key: 'zone', label: 'Time Zone', keys: ['timeZone'] },
    { key: 'manualStart', label: 'Manual Start', keys: ['startYear', 'startMonth', 'startDay', 'startHour', 'startMinute', 'startSecond'] },
  ],
  // Enable and Require Synced Time decide whether the schedule runs at all,
  // so they lead the Timing group rather than sitting among the day rules.
  ScheduleTrigger: [
    { key: 'timing', label: 'Timing', keys: ['enabled', 'scheduleMode', 'start', 'end', 'requireSync'] },
    { key: 'days', label: 'Day Rules', keys: ['dayMode', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'] },
  ],
  MatrixOutput: [
    { key: 'output', label: 'Output', keys: ['enabled', 'outputBrightness'] },
    { key: 'form', label: 'Output Geometry', keys: [
      'form', 'ledCount', 'ringStartAngle', 'ringDirection',
      'corkscrewTurns', 'corkscrewStartAngle', 'corkscrewDirection',
      'corkscrewDiameterMm', 'corkscrewHeightMm',
    ] },
    { key: 'wiring', label: 'Wiring', keys: ['chipset', 'dataLinkPartId', 'colorOrder', 'dataPin', 'dataLanes', 'lanePins', 'clockPin', 'dataRateMhz', 'supplyVolts', 'serpentine'] },
    { key: 'hub75', label: 'HUB75 Wiring', keys: [
      'hub75R1Pin', 'hub75G1Pin', 'hub75B1Pin', 'hub75R2Pin', 'hub75G2Pin', 'hub75B2Pin',
      'hub75APin', 'hub75BPin', 'hub75CPin', 'hub75DPin', 'hub75WideScan', 'hub75EPin',
      'hub75ClkPin', 'hub75LatPin', 'hub75OePin', 'hub75ColorDepthBits',
    ] },
    { key: 'layout', label: 'Layout', keys: ['layout', 'startCorner', 'firstRun', 'tilesX', 'tilesY', 'tileSerpentine', 'tileRotations', 'customXYMap'] },
    { key: 'positions', label: 'String Layout', keys: ['stripLayout', 'positionsPreset', 'networkPreset', 'ledsPerEdge', 'positionsWidth', 'positionsHeight', 'positionsMmPerUnit', 'positions', 'network'] },
    { key: 'rendering', label: 'Rendering', keys: ['renderResolution', 'correction', 'whitePoint', 'rgbwMode', 'outputGamma'] },
    // The least-used group last: a crop offset into a larger frame.
    { key: 'routing', label: 'Frame Route', keys: ['routeMode', 'routeX', 'routeY'] },
    // No 'brightness' or power group here: master brightness, the power cap
    // and overclock are the Board's, brightness on FastLED's native 0-255. The
    // output's own normalised runtime dimmer has the distinct
    // `outputBrightness` property, so the two scales cannot share one name.
  ],
  StereoVuMeter: [
    { key: 'mounting', label: 'Mounting', keys: ['targetOutputId', 'leftDirection', 'rightDirection', 'swapChannels'] },
    { key: 'wiring', label: 'Wiring', keys: [
      'leftLedCount', 'rightLedCount', 'chipset', 'colorOrder',
      'leftDataPin', 'rightDataPin', 'leftClockPin', 'rightClockPin',
    ] },
    { key: 'visualization', label: 'Visualization', keys: [
      'visualizationPolicy', 'visualizationMode', 'cycleInterval', 'palette', 'leftColor', 'rightColor',
    ] },
    { key: 'response', label: 'Response', keys: [
      'gain', 'noiseGate', 'responseCurve', 'attackMs', 'releaseMs', 'peakHoldMs', 'peakFall',
      'trailAmount', 'beatAccent',
    ] },
    { key: 'power', label: 'Power', keys: ['brightness', 'enabled'] },
  ],
  Image: [
    { key: 'transform', label: 'Transform', keys: ['fit', 'positionX', 'positionY', 'rotation', 'flipX', 'flipY', 'zoom', 'cropX', 'cropY', 'sampling'] },
    { key: 'color', label: 'Color', keys: ['brightness', 'saturation', 'contrast', 'hueShift', 'gamma', 'monochrome', 'paletteLevels', 'dithering'] },
    { key: 'playback', label: 'Playback', keys: ['loop', 'playbackRate'] },
  ],
  Shape: [
    { key: 'position', label: 'Position', keys: ['units', 'cx', 'cy', 'size', 'scaleWithMatrix', 'aspect', 'rotation'] },
    { key: 'geometry', label: 'Geometry', keys: ['shape', 'sides', 'thickness', 'wrap', 'filled'] },
    { key: 'color', label: 'Color', keys: ['fill', 'edge'] },
  ],
  ShapeField: [
    { key: 'position', label: 'Position', keys: ['cx', 'cy', 'size', 'aspect', 'rotation', 'spin'] },
    { key: 'geometry', label: 'Geometry', keys: ['shape', 'sides', 'petals', 'symmetry', 'n1', 'n2', 'n3', 'a', 'b'] },
    { key: 'output', label: 'Field', keys: ['fieldMode', 'softness', 'range'] },
  ],
  SliceTiling: [
    { key: 'geometry', label: 'Geometry', keys: ['lattice', 'cells', 'rotation', 'spin', 'symmetry'] },
    { key: 'subdivision', label: 'Subdivision', keys: ['depth', 'warp', 'edge'] },
    { key: 'pattern', label: 'Pattern', keys: ['preset', 'bits', 'bitsB', 'morph'] },
    { key: 'cell', label: 'Cell output', keys: ['seed'] },
  ],
  FourierEpicycles: [
    { key: 'outline', label: 'Outline', keys: ['outline', 'customPoints', 'maxHarmonics', 'harmonics'] },
    { key: 'motion', label: 'Motion', keys: ['speed', 'persistence'] },
    { key: 'drawing', label: 'Drawing', keys: ['scale', 'thickness', 'showCircles', 'showPen', 'r', 'g', 'b'] },
  ],
  TuringField: [
    { key: 'simulation', label: 'Simulation', keys: ['speed', 'stepSize'] },
    { key: 'scales', label: 'Scales', keys: ['scales', 'baseRadius'] },
    { key: 'variation', label: 'Variation', keys: ['seed'] },
  ],
  Truchet: [
    { key: 'geometry', label: 'Geometry', keys: ['lattice', 'motif', 'cells', 'lineWidth'] },
    { key: 'motion', label: 'Motion', keys: ['scroll', 'rotation'] },
    { key: 'variation', label: 'Variation', keys: ['seed'] },
  ],
  Wireframe3D: [
    { key: 'model', label: 'Model', keys: ['model'] },
    { key: 'rotation', label: 'Rotation', keys: ['spinX', 'spinY', 'spinZ'] },
    { key: 'projection', label: 'Projection', keys: ['scale', 'projection', 'perspectiveStrength'] },
    { key: 'appearance', label: 'Appearance', keys: ['depthShade'] },
  ],
  MicInput: [
    { key: 'levels', label: 'Levels', keys: ['gain', 'noiseGate'] },
    { key: 'i2s', label: 'I2S Pins', keys: ['i2sWs', 'i2sSck', 'i2sSd', 'channel'] },
    { key: 'debug', label: 'Debug', keys: ['serialDebug'] },
  ],
  LineInput: [
    { key: 'levels', label: 'Levels', keys: ['gain', 'noiseGate'] },
    { key: 'i2s', label: 'I2S Pins', keys: ['i2sMclk', 'i2sBclk', 'i2sLrclk', 'i2sDout', 'channel'] },
    { key: 'debug', label: 'Debug', keys: ['serialDebug'] },
  ],
  // Measured by Calibrate touch, which stays outside the group so the action
  // stays visible while the six raw readings stay folded.
  TouchInput: [
    { key: 'calibration', label: 'Calibration', keys: [
      'touchXMin', 'touchXMax', 'touchYMin', 'touchYMax', 'touchFlipX', 'touchFlipY',
    ] },
  ],
  SpectrumVisualizer: [
    { key: 'display', label: 'Display', keys: ['style', 'bands', 'palette'] },
    { key: 'response', label: 'Response', keys: ['gain', 'smoothing', 'tilt'] },
    { key: 'peaks', label: 'Peak Dots', keys: ['peakHold', 'peakGravity'] },
    { key: 'waterfall', label: 'Waterfall', keys: ['waterfallSpeed'] },
    { key: 'threeBand', label: 'Three Band', keys: ['reactivity', 'speed', 'mirror'] },
  ],
  ClockDisplay: [
    { key: 'display', label: 'Display', keys: ['displayMode', 'units', 'x', 'y', 'hAlign', 'vAlign', 'font', 'size', 'radius', 'scaleWithMatrix'] },
  ],
  ColorTrails: [
    { key: 'audio', label: 'Audio', keys: ['bass', 'mids', 'treble'] },
    { key: 'style', label: 'Style', keys: ['injectionMode', 'flowMode'] },
    // Linked, Flow shows its three rows and the axis groups drop out;
    // Independent axes swaps them (colorTrailsPropertyEnabled).
    { key: 'flow', label: 'Flow', keys: ['flowSpeed', 'flowStrength', 'flowScale', 'independentAxes'] },
    { key: 'xFlow', label: 'Column Flow', keys: ['xSpeed', 'xStrength', 'xScale'] },
    { key: 'yFlow', label: 'Row Flow', keys: ['ySpeed', 'yStrength', 'yScale'] },
    { key: 'motion', label: 'Motion', keys: ['displacement', 'endpointSpeed'] },
    { key: 'color', label: 'Color & Trails', keys: ['colorSpeed', 'trailLength', 'palette'] },
    { key: 'randomness', label: 'Randomness', keys: ['seed'] },
  ],
  Animartrix: [
    { key: 'pattern', label: 'AnimARTrix Pattern', keys: ['effect'] },
    { key: 'motion', label: 'Motion', keys: ['speed'] },
    { key: 'audio', label: 'Audio Reactivity', keys: ['audioAmount'] },
  ],
  NetworkRipple: [
    { key: 'network', label: 'Network', keys: ['ledSource', 'networkPreset', 'network', 'ledsPerEdge'] },
    { key: 'ripples', label: 'Ripples', keys: ['behaviour', 'startNode', 'speed', 'rate', 'lifetime', 'width', 'trail', 'seed'] },
    { key: 'color', label: 'Color', keys: ['palette'] },
  ],
  StringParticles: [
    { key: 'track', label: 'Track', keys: ['ledSource', 'track', 'ringLeds'] },
    { key: 'particles', label: 'Particles', keys: ['mode', 'count', 'spawn', 'speed', 'trail', 'bed'] },
    { key: 'color', label: 'Color', keys: ['palette'] },
  ],
  Boids: [
    { key: 'flock', label: 'Flock', keys: ['speed', 'count', 'separation', 'alignment', 'cohesion', 'visualRange'] },
    { key: 'color', label: 'Color', keys: ['colorMode', 'palette'] },
  ],
  // `t` stays ungrouped so its row, the one T socket, sits in view; the body's
  // picker cards edit `transitionType`.
  Transition: [
    { key: 'direction', label: 'Direction', keys: ['direction', 'axis'] },
    { key: 'shape', label: 'Shape', keys: ['tileSize', 'count', 'turns'] },
  ],
  PerformanceGenerator: [
    { key: 'response', label: 'Response', keys: ['beatIntensity', 'beatFlashes', 'particleBursts', 'energySensitivity'] },
    { key: 'timing', label: 'Timing', keys: ['transitionSec', 'minTime'] },
    { key: 'palette', label: 'Palette', keys: ['paletteMode', 'fixedPalette'] },
    { key: 'inputs', label: 'Inputs', keys: ['useGroupInputs'] },
  ],
  PatternCollection: [
    { key: 'patterns', label: 'Patterns', keys: ['patternIds', 'patternSections', 'patternWeights', 'patternEnergy', 'patternEntry'] },
  ],
  PatternMaster: [
    { key: 'playback', label: 'Playback', keys: ['musicSource', 'bluetoothName', 'volume', 'order', 'sequence', 'autoChange'] },
    // Drawn by RadioStationsBody, always present and disabled unless Music
    // Source is Internet Radio, so the stations sit where the source is chosen.
    { key: 'radio', label: 'Internet Radio', keys: ['stations', 'stationPage'] },
    { key: 'timing', label: 'Timing', keys: ['beatTransitions', 'minTime', 'maxTime', 'transitionSec', 'energyPacing', 'dwellsAndBursts'] },
    { key: 'randomness', label: 'Randomness', keys: ['seed'] },
  ],
  // Audio Reactive sits with playback because it decides which timing rows
  // listen: Beat Transitions, Energy Pacing and Dwells & Bursts. The hold and
  // the transition always apply. The rows keep the Music Player's order, so
  // the two nodes read alike.
  PatternSlideshow: [
    { key: 'playback', label: 'Playback', keys: ['order', 'sequence', 'autoChange', 'audioReactive'] },
    { key: 'timing', label: 'Timing', keys: ['beatTransitions', 'minTime', 'maxTime', 'transitionSec', 'energyPacing', 'dwellsAndBursts'] },
    { key: 'randomness', label: 'Randomness', keys: ['seed'] },
  ],
  ControlMap: [
    { key: 'buttons', label: 'Buttons', keys: ['debounceMs', 'repeatDelayMs', 'repeatIntervalMs'] },
    { key: 'steps', label: 'Steps', keys: ['volumeStep', 'brightnessStep'] },
  ],
  PlayerParticles: [
    { key: 'appearance', label: 'Appearance', keys: ['enabled', 'intensity', 'randomStyle', 'style', 'randomColor', 'color'] },
    { key: 'frequency', label: 'Frequency', keys: ['volleyBursts', 'restSec', 'energyGate'] },
  ],
  Array: [
    { key: 'position', label: 'Position', keys: ['offsetX', 'offsetY', 'angle', 'scale'] },
    { key: 'repeat', label: 'Repeat', keys: ['count', 'falloff', 'blendMode'] },
  ],
  // Field Transform mirrors Frame Warp's push and sampling, with the turn,
  // zoom and tiles between them.
  FieldTransform: [
    { key: 'push', label: 'Push', keys: ['strength'] },
    { key: 'turn', label: 'Turn', keys: ['angle', 'spin'] },
    { key: 'scale', label: 'Zoom & Tiles', keys: ['zoom', 'tilesX', 'tilesY'] },
    { key: 'sampling', label: 'Sampling', keys: ['edgeMode', 'sampling'] },
  ],
  FrameWarp: [
    { key: 'push', label: 'Push', keys: ['motion', 'motionSpeed', 'strength'] },
    { key: 'sampling', label: 'Sampling', keys: ['edgeMode', 'sampling'] },
  ],
  // Each move pairs its value with its rate; Exact drops Scale and Sampling.
  FrameTransform: [
    { key: 'mode', label: 'Mode', keys: ['mode'] },
    { key: 'rotate', label: 'Rotate', keys: ['rotation', 'rotationRate'] },
    { key: 'scale', label: 'Scale', keys: ['scale', 'scaleRate'] },
    { key: 'offset', label: 'Offset', keys: ['offsetX', 'offsetY', 'offsetXRate', 'offsetYRate'] },
    { key: 'flip', label: 'Flip', keys: ['flipX', 'flipY'] },
    { key: 'sampling', label: 'Sampling', keys: ['edgeMode', 'sampling'] },
  ],
  FrameFeedback: [
    { key: 'delay', label: 'Delay', keys: ['delayFrames', 'fade'] },
    { key: 'blend', label: 'Blend', keys: ['blendMode', 'amount'] },
    { key: 'transform', label: 'Transform', keys: ['feedbackTransform', 'offsetX', 'offsetY', 'angle', 'scale'] },
  ],
  GradientFrame: [
    { key: 'colorA', label: 'Color A', keys: ['rA', 'gA', 'bA'] },
    { key: 'colorB', label: 'Color B', keys: ['rB', 'gB', 'bB'] },
  ],
  // Style decides which of the bar, ring and arc rows exist, so they share
  // its group and the unused ones drop out with it.
  Gauge: [
    { key: 'style', label: 'Style', keys: ['gaugeStyle', 'direction', 'thickness', 'ringLeds', 'arcStart', 'arcSweep'] },
    { key: 'reading', label: 'Reading', keys: ['value', 'segments', 'peakHold'] },
    { key: 'color', label: 'Color', keys: ['palette'] },
  ],
  Text: [
    { key: 'text', label: 'Text', keys: ['text', 'font', 'size', 'letterSpacing', 'wrap'] },
    { key: 'position', label: 'Position', keys: ['units', 'x', 'y', 'hAlign', 'vAlign'] },
    { key: 'scroll', label: 'Scroll', keys: ['scroll', 'scrollAxis'] },
  ],
  Wave: [
    { key: 'shape', label: 'Shape', keys: ['waveform', 'unipolar'] },
    { key: 'rate', label: 'Rate', keys: ['rateUnit', 'frequency', 'bpm', 'phase'] },
    { key: 'level', label: 'Level', keys: ['amplitude', 'offset'] },
  ],
  Noise: [
    { key: 'noise', label: 'Noise', keys: ['noiseType', 'noiseShape', 'contrast', 'worleyMode', 'octaves', 'frequency', 'orientation', 'seed', 'wrapX'] },
    { key: 'motion', label: 'Motion', keys: ['speed', 'scale'] },
    { key: 'color', label: 'Color', keys: ['palette'] },
  ],
  FieldNoise: [
    { key: 'noise', label: 'Noise', keys: ['noiseType', 'noiseShape', 'contrast', 'worleyMode', 'octaves', 'frequency', 'orientation', 'seed', 'wrapX'] },
    { key: 'motion', label: 'Motion', keys: ['speed', 'scale'] },
  ],
  GradientField: [
    { key: 'ramp', label: 'Ramp', keys: ['gradientType', 'angle', 'cx', 'cy', 'repeat'] },
    { key: 'motion', label: 'Motion', keys: ['offset', 'speed'] },
  ],
  Fire: [
    { key: 'flame', label: 'Flame', keys: ['fireStyle', 'intensity', 'cooling', 'sparking', 'turbulence'] },
    { key: 'shape', label: 'Shape', keys: ['direction', 'mirror'] },
    { key: 'color', label: 'Color', keys: ['palette'] },
  ],
  Particles: [
    { key: 'mode', label: 'Mode', keys: ['particleType', 'rate', 'decay', 'count'] },
    { key: 'physics', label: 'Physics', keys: ['spread', 'gravity', 'bounce', 'size'] },
    { key: 'color', label: 'Color', keys: ['palette'] },
  ],
  FormulaPoints: [
    { key: 'formula', label: 'Formula', keys: ['formulaType', 'preset', 'count', 'speed'] },
    { key: 'shape', label: 'Shape', keys: ['freqA', 'freqB', 'petals', 'chaos'] },
    { key: 'trail', label: 'Trail', keys: ['trail', 'dotSize'] },
    { key: 'color', label: 'Color', keys: ['palette'] },
  ],
  DigitalRain: [
    { key: 'rain', label: 'Rain', keys: ['direction', 'density', 'speed', 'tailLength', 'flicker'] },
    { key: 'color', label: 'Color', keys: ['palette'] },
  ],
  FlowField: [
    { key: 'flow', label: 'Flow', keys: ['flowMode', 'speed', 'scale'] },
    { key: 'particles', label: 'Particles', keys: ['count', 'trail'] },
    { key: 'color', label: 'Color', keys: ['palette'] },
  ],
  // Live audio fires on FastLED's beat, gated by Threshold alone, so Attack
  // and Decay, which shape only a baked show's envelope, start folded away
  // and Threshold renders on its own after them.
  BeatDetect: [
    { key: 'baked', label: 'Baked show', keys: ['attack', 'decay'] },
  ],
  BeatFlash: [
    { key: 'envelope', label: 'Envelope', keys: ['attack', 'decay', 'intensity'] },
    { key: 'blend', label: 'Blend', keys: ['flashMode'] },
    { key: 'color', label: 'Color', keys: ['colorSource', 'palette', 'r', 'g', 'b'] },
  ],
  KickShock: [
    { key: 'drums', label: 'Drums', keys: ['kick', 'snare', 'hihat'] },
    { key: 'motion', label: 'Motion', keys: ['reactivity', 'speed'] },
    { key: 'rings', label: 'Rings', keys: ['count', 'decay', 'thickness', 'spawnSpread', 'tiles'] },
    { key: 'color', label: 'Color', keys: ['palette', 'blendMode'] },
  ],
  PercussionBlobs: [
    { key: 'drums', label: 'Drums', keys: ['kick', 'snare', 'hihat'] },
    { key: 'blobs', label: 'Blobs', keys: ['count', 'size', 'decay', 'spawnSpread'] },
    { key: 'color', label: 'Color', keys: ['palette', 'blendMode'] },
  ],
  RainRipples: [
    { key: 'motion', label: 'Motion', keys: ['reactivity', 'speed'] },
    { key: 'ripples', label: 'Ripples', keys: ['count', 'decay', 'thickness', 'spawnSpread'] },
    { key: 'color', label: 'Color', keys: ['palette', 'blendMode'] },
  ],
  SpectraMosaic: [
    { key: 'audio', label: 'Audio', keys: ['bass', 'mids', 'treble'] },
    { key: 'motion', label: 'Motion', keys: ['reactivity', 'speed', 'tiles'] },
    { key: 'color', label: 'Color', keys: ['palette'] },
  ],
  FormatNumber: [
    { key: 'number', label: 'Number', keys: ['value', 'decimals', 'padWidth', 'maxIntegerDigits', 'showSign'] },
    { key: 'text', label: 'Text', keys: ['prefix', 'suffix'] },
  ],
  // One group per field; the chosen field's rows are the only ones shown,
  // so the others' groups drop out whole.
  GeometryField: [
    { key: 'geometry', label: 'Geometry', keys: ['formulaType', 'speed'] },
    { key: 'spiral', label: 'Spiral', keys: ['turns', 'tightness', 'bandWidth'] },
    { key: 'golden', label: 'Golden Tiling', keys: ['density', 'phase'] },
    { key: 'lissajous', label: 'Lissajous', keys: ['freqA', 'freqB', 'thickness'] },
  ],
  FluidSim: [
    { key: 'source', label: 'Source', keys: ['inject', 'injectX', 'injectY'] },
    { key: 'flow', label: 'Flow', keys: ['viscosity', 'diffusion', 'dissipation', 'buoyancy'] },
    { key: 'solver', label: 'Solver', keys: ['quality'] },
  ],
  FractalField: [
    { key: 'set', label: 'Set', keys: ['fractalType', 'cRe', 'cIm', 'iterations', 'smooth'] },
    { key: 'view', label: 'View', keys: ['depth', 'centerX', 'centerY', 'rotation'] },
  ],
  Automaton: [
    { key: 'rule', label: 'Rule', keys: ['automatonType', 'rule', 'states', 'threshold', 'spawn'] },
    { key: 'timing', label: 'Timing', keys: ['speed', 'seed'] },
  ],
  Zones: [
    { key: 'zoneA', label: 'Zone A', keys: ['aEnabled', 'aX', 'aY', 'aW', 'aH', 'aFit'] },
    { key: 'zoneB', label: 'Zone B', keys: ['bEnabled', 'bX', 'bY', 'bW', 'bH', 'bFit'] },
    { key: 'zoneC', label: 'Zone C', keys: ['cEnabled', 'cX', 'cY', 'cW', 'cH', 'cFit'] },
    { key: 'zoneD', label: 'Zone D', keys: ['dEnabled', 'dX', 'dY', 'dW', 'dH', 'dFit'] },
  ],
}

/** Collapsible property-group layout for a node type, or `null` if it should
 *  render as a flat list (the default for most node types). */
export function propertyGroupsFor(nodeType: string): PropertyGroup[] | null {
  return PROPERTY_GROUPS[nodeType] ?? null
}
