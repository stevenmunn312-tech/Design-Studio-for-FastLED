/*
 * The label the inspector shows for each property. Split from nodeLibrary.ts,
 * which still exports all of it.
 */
import { partPinLabelForProperty } from '../build/parts/partCatalogue'
import { ANALOG_SENSOR_NODE_TYPE, analogSensorIsDifferential } from './peripherals/analogSensor'
import { powerSwitchPropertyLabel } from './peripherals/powerSwitch'
import { darlingtonPinKeys } from './peripherals/darlingtonDriver'

/** The two colour triples of a gradient or blend node, named by channel and end. */
const COLOR_PAIR_LABELS: Record<string, string> = {
  rA: 'red A', gA: 'green A', bA: 'blue A',
  rB: 'red B', gB: 'green B', bB: 'blue B',
}

/**
 * Per-node overrides for a property's displayed label, written by hand. Every
 * raw camelCase key a node draws a row for needs one (`nodeLibrary.test.ts`
 * holds the rule for the categories that have been swept); a key with no
 * entry shows as itself.
 */
const EXPLICIT_PROPERTY_LABELS: Record<string, Record<string, string>> = {
  PatternCollection: {
    patternIds: 'Patterns',
    patternSections: 'Sections',
    patternWeights: 'Weight',
    patternEnergy: 'Energy',
    patternEntry: 'Entry',
  },
  PatternMaster: {
    musicSource: 'Music Source',
    bluetoothName: 'Bluetooth Name',
    stationPage: 'Phone Station Page',
    stations: 'Stations',
    volume: 'Volume',
    order: 'Pattern Order',
    sequence: 'Sequence',
    autoChange: 'Auto Change',
    beatTransitions: 'Beat Transitions',
    energyPacing: 'Energy Pacing',
    dwellsAndBursts: 'Dwells & Bursts',
    minTime: 'Min Time (s)',
    maxTime: 'Max Time (s)',
    transitionSec: 'Transition (s)',
    seed: 'Seed',
  },
  PatternSlideshow: {
    order: 'Pattern Order',
    sequence: 'Sequence',
    autoChange: 'Auto Change',
    beatTransitions: 'Beat Transitions',
    energyPacing: 'Energy Pacing',
    dwellsAndBursts: 'Dwells & Bursts',
    minTime: 'Min Time (s)',
    maxTime: 'Max Time (s)',
    transitionSec: 'Transition (s)',
    audioReactive: 'Audio Reactive',
    seed: 'Seed',
  },
  // The three show engines label alike, in Title Case to match their ports:
  // one hold is Min Time and one change Transition, on every engine.
  PerformanceGenerator: {
    beatIntensity: 'Beat Intensity',
    beatFlashes: 'Beat Flashes',
    particleBursts: 'Particle Bursts',
    energySensitivity: 'Energy Sensitivity',
    transitionSec: 'Transition (s)',
    minTime: 'Min Time (s)',
    paletteMode: 'Palette Mode',
    fixedPalette: 'Palette',
    useGroupInputs: 'Use Group Inputs',
  },
  Transition: {
    tileSize: 'tile size',
  },
  BuzzerOutput: {
    sigPin: 'SIG',
    pitchHz: 'Pitch (Hz)',
  },
  CoolingFanOutput: {
    pwmPin: 'PWM',
    tachPin: 'RPM',
    speed: 'Speed',
  },
  DFPlayerOutput: {
    uartRxPin: 'Module TX',
    uartTxPin: 'Module RX',
    busyPin: 'BUSY',
    audioOutput: 'Audio out',
  },
  DarlingtonDriverOutput: Object.fromEntries(darlingtonPinKeys().map((key, index) => [key, `${index + 1}B`])),
  PwmDriverOutput: {
    i2cAddress: 'I2C address',
    pwmHz: 'PWM (Hz)',
  },
  InfoDisplay: {
    oledRotation: 'rotation',
    i2cAddress: 'I2C address',
  },
  SegmentDisplay: {
    showColon: 'colon',
    i2cAddress: 'I2C address',
    sdaPin: 'SDA pin',
    sclPin: 'SCL pin',
  },
  GradientField: {
    gradientType: 'type',
    cx: 'center X',
    cy: 'center Y',
    speed: 'scroll',
  },
  ShapeField: {
    fieldMode: 'mode',
    cx: 'center X',
    cy: 'center Y',
    spin: 'spin (°/s)',
    symmetry: 'lobes',
  },
  FieldNoise: {
    noiseType: 'type',
    wrapX: 'wrap X',
    noiseShape: 'shape',
    worleyMode: 'worley',
  },
  GeometryField: {
    formulaType: 'geometry',
    bandWidth: 'band width',
    freqA: 'freq A',
    freqB: 'freq B',
  },
  WaveSim: {
    halfDuplex: 'crests only',
    wrapEdges: 'wrap edges',
    speed: 'steps/frame',
  },
  FluidSim: {
    inject: 'dye',
    injectX: 'source X',
    injectY: 'source Y',
  },
  FractalField: {
    fractalType: 'type',
    cRe: 'c real',
    cIm: 'c imag',
    centerX: 'center X',
    centerY: 'center Y',
  },
  Automaton: {
    automatonType: 'type',
    speed: 'steps/s',
  },
  FieldMath: {
    fieldOp: 'operation',
    value: 'B value',
    t: 'mix',
  },
  FieldSymmetry: {
    offsetX: 'offset X',
    offsetY: 'offset Y',
    spin: 'spin (°/s)',
  },
  FieldTransform: {
    angle: 'angle (°)',
    spin: 'spin (°/s)',
    tilesX: 'tiles X',
    tilesY: 'tiles Y',
    edgeMode: 'edges',
  },
  Blend: {
    blendMode: 'mode',
    amount: 'opacity',
  },
  Glitter: {
    glitterMode: 'mode',
  },
  FrameTransform: {
    rotation: 'rotate (°)',
    rotationRate: 'rate (°/s)',
    scale: 'scale (×)',
    scaleRate: 'rate (%/s)',
    flipX: 'flip X',
    flipY: 'flip Y',
    offsetX: 'offset X (px)',
    offsetY: 'offset Y (px)',
    offsetXRate: 'X rate (px/s)',
    offsetYRate: 'Y rate (px/s)',
    edgeMode: 'edges',
  },
  Breathe: {
    minLevel: 'min level',
  },
  Saturation: {
    keepBrightness: 'keep brightness',
  },
  Array: {
    blendMode: 'combine',
    offsetX: 'step X',
    offsetY: 'step Y',
  },
  Mirror: {
    mirrorMode: 'axis',
    glowAmount: 'glow amount',
    spin: 'spin (°/s)',
  },
  FrameWarp: {
    edgeMode: 'edges',
    motionSpeed: 'motion speed',
  },
  TileSymmetry: {
    offsetX: 'offset X',
    offsetY: 'offset Y',
    spin: 'spin (°/s)',
  },
  FrameFeedback: {
    delayFrames: 'delay (frames)',
    feedbackTransform: 'transform',
    blendMode: 'mode',
    amount: 'opacity',
  },
  // The group header names the zone, so its rows carry the bare field.
  Zones: Object.fromEntries(['a', 'b', 'c', 'd'].flatMap((zone) => [
    [`${zone}Enabled`, 'enabled'], [`${zone}X`, 'x'], [`${zone}Y`, 'y'], [`${zone}W`, 'width'], [`${zone}H`, 'height'], [`${zone}Fit`, 'fit'],
  ])),
  Gauge: {
    gaugeStyle: 'style',
    peakHold: 'peak hold (s)',
    arcStart: 'arc start (°)',
    arcSweep: 'arc sweep (°)',
    ringLeds: 'ring LEDs',
  },
  Text: {
    hAlign: 'align X',
    vAlign: 'align Y',
    scrollAxis: 'scroll axis',
    letterSpacing: 'letter spacing',
  },
  Path: {
    customPoints: 'custom points',
    pathShape: 'shape',
  },
  Wireframe3D: {
    spinX: 'spin X (°/s)',
    spinY: 'spin Y (°/s)',
    spinZ: 'spin Z (°/s)',
    perspectiveStrength: 'perspective',
    depthShade: 'depth shade',
  },
  GradientFrame: {
    ...COLOR_PAIR_LABELS,
    mixMode: 'mix',
  },
  GradientSampler: {
    ...COLOR_PAIR_LABELS,
    mixMode: 'mix',
  },
  ColorTemperature: { kelvin: 'temperature (K)' },
  HueShift: { hueShift: 'hue shift (°)' },
  BeatKaleidoscope: { hueShift: 'hue shift (°)' },
  AdjustColor: { hueShift: 'hue shift (°)', saturation: 'saturation (×)', brightness: 'brightness (×)' },
  // Hue, saturation and brightness read the same on every HSV node; "value"
  // and single letters are jargon.
  HSVToRGB: { hueUnits: 'hue units', h: 'hue', s: 'saturation', v: 'brightness' },
  HueCycle: { s: 'saturation', v: 'brightness' },
  HarmonyPalette: { hue: 'hue (°)', value: 'brightness' },
  PaletteTransform: { paletteIn: 'palette', blackPoint: 'black point' },
  PaletteBank: { select: 'index' },
  PaletteGradient: {
    speed: 'scroll',
  },
  PolarGradient: {
    angleOffset: 'angle (°)',
    spin: 'spin (turns/s)',
    radialMix: 'radial mix',
    radialScroll: 'radial scroll',
  },
  Image: {
    positionX: 'position X',
    positionY: 'position Y',
    flipX: 'flip X',
    flipY: 'flip Y',
    cropX: 'crop X',
    cropY: 'crop Y',
    hueShift: 'hue shift (°)',
    paletteLevels: 'levels',
    playbackRate: 'playback rate',
  },
  Shape: {
    cx: 'center X',
    cy: 'center Y',
    scaleWithMatrix: 'scale with matrix',
  },
  Plasma: {
    plasmaStyle: 'style',
  },
  Noise: {
    noiseType: 'type',
    noiseShape: 'shape',
    worleyMode: 'worley',
    wrapX: 'wrap X',
  },
  Fire: {
    fireStyle: 'style',
  },
  Particles: {
    particleType: 'type',
    rate: 'spawn/frame',
    size: 'dot size',
  },
  Lightning: {
    rate: 'strikes/min',
  },
  Confetti: {
    speed: 'color drift',
  },
  GameOfLife: {
    speed: 'generations/s',
  },
  FormulaPoints: {
    formulaType: 'formula',
    dotSize: 'dot size',
    freqA: 'freq A',
    freqB: 'freq B',
    preset: 'attractor',
  },
  DigitalRain: {
    tailLength: 'tail length',
  },
  FlowField: {
    flowMode: 'flow',
  },
  BeatFlash: {
    flashMode: 'mode',
    colorSource: 'color',
  },
  DanceFlash: { colorSource: 'color' },
  EmberPulse: { colorSource: 'color' },
  GravityWell: { colorSource: 'color' },
  // On the pool patterns decay, thickness and size are multipliers of a
  // ring's or blob's lifetime, width and radius, not rates.
  KickShock: {
    decay: 'lifetime ×',
    thickness: 'ring width ×',
    spawnSpread: 'spread',
    blendMode: 'mode',
  },
  RainRipples: {
    decay: 'lifetime ×',
    thickness: 'ring width ×',
    spawnSpread: 'spread',
    blendMode: 'mode',
  },
  PercussionBlobs: {
    decay: 'lifetime ×',
    size: 'blob size ×',
    spawnSpread: 'spread',
    blendMode: 'mode',
  },
  SpectrumVisualizer: {
    peakHold: 'peak hold (s)',
    peakGravity: 'peak gravity',
    waterfallSpeed: 'rows/s',
  },
  ColorTrails: {
    injectionMode: 'injection',
    flowMode: 'flow',
    flowSpeed: 'flow speed',
    flowStrength: 'flow strength',
    flowScale: 'flow scale',
    independentAxes: 'independent axes',
    xSpeed: 'X speed',
    xStrength: 'X strength',
    xScale: 'X scale',
    ySpeed: 'Y speed',
    yStrength: 'Y strength',
    yScale: 'Y scale',
    trailLength: 'trail length (s)',
    endpointSpeed: 'endpoint speed',
    colorSpeed: 'color speed',
    // Not a random seed: 0 is a profile like any other (see its tooltip).
    seed: 'profile',
  },
  FormatNumber: {
    padWidth: 'pad to',
    showSign: 'show +',
    maxIntegerDigits: 'max digits',
  },
  TouchInput: {
    touchXMin: 'X min',
    touchXMax: 'X max',
    touchYMin: 'Y min',
    touchYMax: 'Y max',
    touchFlipX: 'flip X',
    touchFlipY: 'flip Y',
  },
  MicInput: { serialDebug: 'serial debug', noiseGate: 'noise gate' },
  LineInput: { serialDebug: 'serial debug', noiseGate: 'noise gate' },
  EnvironmentInput: { i2cAddress: 'I2C address' },
  MotionVectorInput: { i2cAddress: 'I2C address' },
  TouchPadInput: {
    i2cAddress: 'I2C address',
    touchThreshold: 'touch threshold',
    releaseThreshold: 'release threshold',
    sensitivity: 'sensitivity',
  },
  EncoderInput: { resetOnPress: 'reset on press', levelStart: 'level start', levelClicks: 'clicks 0 to 1' },
  PowerMonitorInput: {
    i2cAddress: 'I2C address',
    overcurrentAmps: 'overcurrent (A)',
  },
  Math: { mathOp: 'operation' },
  Function: { fn: 'function' },
  Logic: { logicOp: 'operation' },
  Compare: { compareOp: 'operation' },
  MapRange: {
    inMin: 'in min',
    inMax: 'in max',
    outMin: 'out min',
    outMax: 'out max',
    clampOutput: 'clamp output',
  },
  Ease: { easeType: 'curve' },
  Trigger: {
    triggerOp: 'operation',
    stableTime: 'stable time',
  },
  FormatDateTime: { dateTimeFormat: 'format' },
  Boids: {
    visualRange: 'range',
    colorMode: 'color mode',
  },
  Animartrix: { audioAmount: 'audio amount' },
  RtcModule: {
    sdaPin: 'SDA pin',
    sclPin: 'SCL pin',
  },
  GpioExpander: {
    i2cAddress: 'I2C address',
    sdaPin: 'SDA pin',
    sclPin: 'SCL pin',
  },
  I2cMultiplexer: {
    i2cAddress: 'I2C address',
    sdaPin: 'SDA pin',
    sclPin: 'SCL pin',
    resetPin: 'RESET pin',
  },
  AdcExpander: {
    i2cAddress: 'I2C address',
    sdaPin: 'SDA pin',
    sclPin: 'SCL pin',
  },
  Board: {
    levelShifterPartId: 'level shifter',
    powerLimit: 'power cap',
    frameRate: 'frame rate',
    ledDriver: 'LED driver',
    reportTelemetry: 'telemetry',
    wifiHostname: 'hostname',
    useDhcp: 'use DHCP',
    staticIp: 'static IP',
    staticGateway: 'gateway',
    staticSubnet: 'subnet mask',
    staticDns: 'DNS',
    wirelessUpdates: 'wireless updates',
  },
  SliceTiling: {
    bits: 'pattern A',
    bitsB: 'pattern B',
    spin: 'spin (°/s)',
  },
  Truchet: {
    lineWidth: 'line width',
  },
  NetworkRipple: {
    ledSource: 'LED source',
    networkPreset: 'network',
    network: 'network JSON',
    ledsPerEdge: 'LEDs per edge',
    startNode: 'start node',
    lifetime: 'lifetime (s)',
    rate: 'ripples/s',
  },
  StringParticles: {
    ledSource: 'LED source',
    ringLeds: 'ring LEDs',
  },
  ReactionDiffusion: {
    rdPreset: 'preset',
  },
  TuringField: {
    stepSize: 'step size',
    baseRadius: 'base radius',
    speed: 'steps/frame',
  },
  FourierEpicycles: {
    customPoints: 'custom points',
    maxHarmonics: 'max harmonics',
    showCircles: 'show circles',
    showPen: 'show pen',
  },
  PresenceInput: {
    rxPin: 'RX (sensor TX)',
  },
  DistanceInput: {
    xshutPin: 'SHDN',
  },
  MatrixOutput: {
    outputBrightness: 'brightness',
    outputGamma: 'gamma',
    dataLinkPartId: 'data link',
    colorOrder: 'color order',
    dataRateMhz: 'data rate (MHz)',
    supplyVolts: 'strip voltage',
    ledCount: 'LED count',
    ringStartAngle: 'start angle (°)',
    ringDirection: 'direction',
    corkscrewTurns: 'turns',
    corkscrewStartAngle: 'start angle (°)',
    corkscrewDirection: 'direction',
    corkscrewDiameterMm: 'diameter (mm)',
    corkscrewHeightMm: 'height (mm)',
    stripLayout: 'string layout',
    positionsPreset: 'preset',
    positionsWidth: 'width',
    positionsHeight: 'height',
    positionsMmPerUnit: 'mm per pixel',
    networkPreset: 'network',
    network: 'network JSON',
    ledsPerEdge: 'LEDs per edge',
    routeMode: 'route',
    routeX: 'offset X',
    routeY: 'offset Y',
    tilesX: 'tiles X',
    tilesY: 'tiles Y',
    tileSerpentine: 'tile serpentine',
    startCorner: 'start corner',
    firstRun: 'first run',
    tileRotations: 'tile turns',
    customXYMap: 'custom map',
    renderResolution: 'render resolution',
    whitePoint: 'white point',
    rgbwMode: 'white LED',
    hub75WideScan: 'wide scan',
    hub75ColorDepthBits: 'color depth',
  },
  TransportDisplay: {
    tftLayout: 'layout',
    tftRotation: 'rotation',
  },
  StereoVuMeter: {
    targetOutputId: 'target LED output',
    leftLedCount: 'left LEDs',
    rightLedCount: 'right LEDs',
    leftDataPin: 'left data pin',
    rightDataPin: 'right data pin',
    leftClockPin: 'left clock pin',
    rightClockPin: 'right clock pin',
    leftDirection: 'left data-in',
    rightDirection: 'right data-in',
    swapChannels: 'swap channels',
    visualizationPolicy: 'mode',
    visualizationMode: 'visualization',
    cycleInterval: 'interval',
    leftColor: 'left color',
    rightColor: 'right color',
    noiseGate: 'noise gate',
    responseCurve: 'response curve',
    attackMs: 'attack (ms)',
    releaseMs: 'release (ms)',
    peakHoldMs: 'peak hold (ms)',
    peakFall: 'peak fall',
    trailAmount: 'trail amount',
    beatAccent: 'beat accent',
    colorOrder: 'color order',
  },
  DMXInput: {
    inputMode: 'firmware source',
    udpPort: 'UDP port',
  },
  DmxTransceiver: {
    dmxTxPin: 'TX pin',
    dmxRxPin: 'RX pin',
    dmxEnablePin: 'enable pin',
  },
  MidiInterface: {
    midiRxPin: 'RX pin',
  },
  WebRemoteInput: {
    title: 'page title',
  },
  DdpInput: {
    udpPort: 'UDP port',
  },
  EspNowInput: {
    valueNumber: 'value number',
    timeoutSeconds: 'timeout (s)',
    whenLost: 'when lost',
  },
  HomeAssistantInput: {
    startOn: 'start on',
    startBrightness: 'start brightness',
  },
  DMXChannel: {
    activeThreshold: 'active >=',
  },
  RTCInput: {
    timeSource: 'time source',
    ntpServer: 'NTP server',
    timeZone: 'time zone',
    startYear: 'year',
    startMonth: 'month',
    startDay: 'day',
    startHour: 'hour',
    startMinute: 'minute',
    startSecond: 'second',
  },
  PowerSupply: {
    voltage: 'volts',
    ratedCurrentA: 'rated amps',
    switchedBy: 'switched by',
  },
  Contactor: {
    coilDriver: 'coil driven by',
    mainsVac: 'mains volts',
    breakerA: 'breaker amps',
    breakerCurve: 'breaker curve',
  },
  PowerConverter: {
    sourceVoltage: 'source volts',
  },
  BatteryPack: {
    series: 'cells in series',
    parallel: 'parallel strings',
  },
  PdTriggerSource: {
    requestedVoltage: 'requested volts',
  },
  EthernetModule: {
    sckPin: 'SCLK',
    mosiPin: 'MOSI',
    misoPin: 'MISO',
    csPin: 'SCNn',
    intPin: 'INTn',
    resetPin: 'RSTn',
  },
  SDCard: {
    sdCsPin: 'CS',
    sdSckPin: 'SCK',
    sdMisoPin: 'MISO',
    sdMosiPin: 'MOSI',
  },
  ScheduleTrigger: {
    scheduleMode: 'mode',
    dayMode: 'days',
    requireSync: 'require synced time',
  },
  PaletteFromImage: {
    count: 'Colors',
  },
  ControlMap: {
    debounceMs: 'debounce (ms)',
    volumeStep: 'volume step',
    brightnessStep: 'brightness step',
    repeatDelayMs: 'repeat delay (ms)',
    repeatIntervalMs: 'repeat interval (ms)',
  },
  PlayerParticles: {
    randomColor: 'use random color',
    randomStyle: 'use random style',
    volleyBursts: 'bursts in a row',
    restSec: 'rest (s)',
    energyGate: 'min energy',
  },
  Timer: {
    durationSec: 'duration (s)',
  },
  ClockDisplay: {
    displayMode: 'display',
    scaleWithMatrix: 'scale with matrix',
    hAlign: 'align X',
    vAlign: 'align Y',
  },
  AudioFeatures: {
    gate: 'Silence Gate',
  },
  Vibe: {
    unitRange: '0–1 output',
  },
  AudioHue: {
    hueStart: 'hue start',
    hueSpan: 'hue span',
    bassWeight: 'bass weight',
    midsWeight: 'mids weight',
    trebleWeight: 'treble weight',
  },
  FrequencyBand: {
    lowHz: 'low Hz',
    highHz: 'high Hz',
  },
  BeatPhase: {
    beatsPerBar: 'beats per bar',
  },
  LevelMeter: {
    peakHold: 'peak hold',
  },
  StreamOutput: {
    streamProtocol: 'protocol',
  },
  DmxFixture: {
    fixturePartId: 'fixture',
    address: 'DMX address',
    channelCount: 'channels',
    sendOver: 'sent over',
    sendTo: 'send to',
  },
  PowerSwitchOutput: {
    loadType: 'load',
    faultPin: 'FLT',
    powerGoodPin: 'PGD',
    sdaPin: 'SDA',
    sclPin: 'SCL',
    currentLimitA: 'current limit (A)',
    loadCurrentA: 'load current (A)',
    loadVoltage: 'load rail (V)',
  },
  RelayOutput: {
    mainsVac: 'mains volts',
    breakerA: 'breaker amps',
    breakerCurve: 'breaker curve',
  },
  MidiInput: {
    midiSource: 'source',
    cc: 'CC',
  },
  LightInput: {
    maxLux: 'max lux',
  },
  JoystickInput: {
    deadzone: 'dead zone',
  },
}

/** Per-node overrides for a property's displayed label (defaults to the raw key). */
export const PROPERTY_LABELS: Record<string, Record<string, string>> = EXPLICIT_PROPERTY_LABELS

/**
 * Display text for a node's property row (StudioNode's inline editors).
 * Pass the node's properties where a label follows its part: a four-channel
 * power switch names its rows after the letters printed on the board.
 */
export function propertyLabel(nodeType: string, key: string, properties?: Record<string, unknown>): string {
  if (nodeType === 'Trigger' && key === 'initialState') return 'Start on'
  if (nodeType === 'PowerSwitchOutput' && properties) {
    const channelLabel = powerSwitchPropertyLabel(key, properties)
    if (channelLabel) return channelLabel
  }
  // The KY-012 prints SIG beside its signal pin, the KY-006 only S.
  if (nodeType === 'BuzzerOutput' && key === 'sigPin' && properties) {
    const printed = partPinLabelForProperty(String(properties.partId ?? ''), key)
    if (printed) return printed
  }
  // A differential sensor's two signal pads are S+ and S-, both on an ADC.
  if (nodeType === ANALOG_SENSOR_NODE_TYPE && key === 'pin' && properties && analogSensorIsDifferential(properties.partId)) return 'S+ input'
  if (nodeType === ANALOG_SENSOR_NODE_TYPE && key === 'negPin') return 'S- input'
  return PROPERTY_LABELS[nodeType]?.[key] ?? key
}
