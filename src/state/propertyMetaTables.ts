/*
 * How each node property is edited: the control, its range, step and options.
 * `PROPERTY_META` is the rule for a property name on any node;
 * `PROPERTY_META_OVERRIDES` is the rule for one node type. Read through
 * `propertyMeta` in nodeLibrary.ts, which still exports all of this.
 */
import { RGBW_MODE_LABELS, RGBW_MODE_OPTIONS } from './output/chipsetOptions'
import { STUDIO_PALETTES } from './palettes/paletteCatalog'
import { MIC_MAX_GAIN, MIC_MAX_NOISE_GATE } from '../audio/micAnalysis'
import { ANIMARTRIX_EFFECTS } from '../animartrix/catalog'
import { MAX_PIN_NUMBER } from '../build/boards/boardGpio'
import { CLOCKED_DATA_RATES_MHZ } from '../build/ledDrivers'
import { DMX_FIXTURE_COUNT, DMX_FIXTURE_SEND_MODES, SACN_MAX_UNIVERSE } from './peripherals/dmxFixture'
import { DMX_CHANNEL_COUNT } from './peripherals/dmx'
import { ESP_NOW_WHEN_LOST } from './peripherals/espNowInput'
import { LED_OUTPUT_SUPPLY_VOLTS } from '../build/parts/manifest/ledOutputBlock'
import { EASE_PICKER_TYPES, SWEEP_EASE_TYPES } from '../nodes/math/easing'
import { PALETTE_ENDS, SWEEP_MOTIONS } from '../nodes/color/paletteMotion'
import { COLOR_TEMPERATURE_K } from '../nodes/color/colorTemperature'
import { PALETTE_BLACK_POINT_MAX } from '../nodes/color/paletteBlackPoint'
import { STEP_VALUE_ABS_LIMIT } from '../nodes/shared/stepValue'
import { COMPARE_OPS } from '../nodes/math/compare'
import { WAVE_RATE_UNITS } from '../nodes/signal/wave'
import { DATE_TIME_TEXT_MODES } from './displays/displayText'
import { CUSTOM_DESIGN_LAYOUT, TRANSPORT_DISPLAY_LAYOUTS } from './displays/transportDisplay'
import {
  SEGMENT_BRIGHTNESS_MIN,
  SEGMENT_BRIGHTNESS_MAX,
  SEGMENT_I2C_ADDRESSES,
  formatSegmentI2cAddress,
} from './displays/segmentDisplay'
import { PATTERN_SLIDESHOW_ORDERS } from './patterns/patternSlideshow'
import { MUSIC_PLAYER_SOURCES } from './upload/buildMode'
import { OLED_ROTATIONS, OLED_I2C_ADDRESS_OPTIONS } from './displays/oledSurface'
import { JUGGLE_COUNT } from '../nodes/generative/juggle'
import { COLOR_TRAILS_TRAIL_LENGTH } from '../nodes/audioReactive/colorTrails'
import { RAINBOW_AXES, SPIRAL_ARMS } from '../nodes/generative/limits'
import { MIRROR_MODES, MIRROR_SEGMENTS } from '../nodes/composite/mirror'
import { ARRAY_COPIES } from '../nodes/composite/limits'
import { BLEND_NODE_MODES, FEEDBACK_BLEND_MODES } from '../nodes/composite/blendModes'
import { FEEDBACK_TRANSFORMS } from '../nodes/shared/integerPatterns'
import { WARP_MOTIONS } from '../nodes/composite/frameWarpMotion'
import {
  BOID_COLOR_MODES,
  BOIDS_VISUAL_RANGE,
  FLOW_FIELD_COUNT,
  REACTION_DIFFUSION_MAX_STEPS,
  STARFIELD_COUNT,
} from '../nodes/simulations/limits'
import { CLOCK_TIMER_MAX_SEC } from '../nodes/shapes/clockTimer'
import { TEXT_SIZE } from '../nodes/shared/font'
import { TEXT_FONT_OPTIONS, TEXT_FONT_OPTION_LABELS } from '../nodes/shared/customFont'
import { PATH_SHAPES } from '../nodes/shapes/customPath'
import { RTC_YEAR_MAX, RTC_YEAR_MIN } from './peripherals/rtc'
import { TIME_ZONE_LABELS, TIME_ZONE_OPTIONS } from './peripherals/timeZones'
import { DECODER_MAX_VOLUME } from '../build/parts/partFields'
import { MASTER_SPEED_MIN, MASTER_SPEED_MAX } from './player/masterSpeed'
import { MUSIC_PLAYER_MIN_HOLD_SEC } from './player/musicPlayerTiming'
import { PARTICLE_REST_SEC_MAX, PARTICLE_VOLLEY_BURSTS_MAX } from './player/playerDynamics'
import { PARTICLE_STYLES } from './player/particleStyles'
import { WIREFRAME_MODEL_OPTIONS } from '../nodes/shapes/wireframeModel'
import { LED_OUTPUT_FORMS, MAX_LED_RUN, MAX_MATRIX_SIDE } from './output/ledOutputForm'
import { LED_OUTPUT_GAMMA } from './output/ledOutputRuntime'
import { RENDER_RESOLUTIONS } from './output/renderScale'
import { MAX_STEREO_VU_RAIL_LEDS } from './audio/stereoVuSizing'
import { POSITION_PRESETS, POSITIONS_MM_PER_UNIT_MAX, STRIP_LAYOUTS } from './output/stringPositions'
import { NETWORK_LEDS_PER_EDGE, NETWORK_MAX_NODES, NETWORK_PRESETS } from './output/segmentNetwork'
import { RIPPLE_BEHAVIOURS, RIPPLE_LIFETIME_SEC, RIPPLE_WIDTH } from '../nodes/shared/rippleNetwork'
import { DEFAULT_LEVEL_SHIFTER_PART_ID } from './peripherals/levelShifter'
import { relayMaxPinKeys } from './peripherals/relayModule'
import {
  ALL_POWER_SWITCH_CHANNELS,
  POWER_SWITCH_LOAD_TYPES,
  POWER_SWITCH_LOAD_TYPE_LABELS,
  PROTECTED_SWITCH_PART_ID,
  protectedSwitchLimitBoundsA,
} from './peripherals/powerSwitch'
import { PRESENCE_RX_PIN_KEY } from './peripherals/presenceSensor'
import { BUZZER_PITCH_MAX_HZ, BUZZER_PITCH_MIN_HZ } from './peripherals/buzzer'
import { darlingtonPinKeys } from './peripherals/darlingtonDriver'
import { PD_TRIGGER_PART_ID, pdTriggerVoltageOptions } from './peripherals/pdTrigger'
import { requireDefaultSpec } from './peripherals/partSpec'
import { POWER_SUPPLY_CURRENT_A, POWER_SUPPLY_VOLTAGE } from './peripherals/powerSupply'
import { BREAKER_CURVE_OPTIONS, BREAKER_RATING_A, MAINS_VOLTAGES } from './peripherals/contactor'
import { PCA9685_PART_ID, pwmDriverAddressOptions, pwmDriverHzRange } from './peripherals/pwmDriver'
import { DEFAULT_POWER_MONITOR_PART_ID, powerMonitorAddressOptions } from './peripherals/powerMonitor'
import { SLICE_PRESET_NAMES } from '../nodes/field/sliceTiling'
import { HARMONY_KINDS } from './palettes/harmonyPalette'
import { GRADIENT_MIX_MODES, HUE_UNITS } from './palettes/hueMix'
import { NOISE_CONTRAST, NOISE_SHAPES, WORLEY_MODES } from './evaluator/noiseShape'
import { FIELD_NOISE_TYPES, NOISE_TYPES, PLASMA_STYLES } from '../nodes/generative/noiseTypes'
import { LED_SOURCES } from './output/ledSource'
import { MAX_STRING_PARTICLES, RING_TRACK_MAX, RING_TRACK_MIN, STRING_PARTICLE_MODES, STRING_TRACKS } from './evaluator/stringTrack'
import { CANDLE_MODES, SUNRISE_MODES } from './evaluator/classics'
import { RAIN_DIRECTIONS } from './evaluator/digitalRain'
import { FIRE_DIRECTIONS } from '../nodes/simulations/fireDirection'
import {
  AUTOMATON_SPEED_MAX, AUTOMATON_SPEED_MIN, AUTOMATON_TYPES, CYCLIC_STATES_MAX, CYCLIC_STATES_MIN, CYCLIC_THRESHOLD_MAX, CYCLIC_THRESHOLD_MIN,
} from './evaluator/automaton'
import { FLUID_ITERATIONS_MAX, FLUID_ITERATIONS_MIN } from './evaluator/fluid'
import { FRAME_TO_FIELD_CONVERSIONS } from './evaluator/frames'
import { SHAPE_FIELD_KINDS, SHAPE_KINDS } from './evaluator/sdf'
import { POSITION_UNITS, POSITION_UNIT_LABELS } from '../nodes/shapes/positionUnits'
import {
  FRACTAL_DEPTH_MAX, FRACTAL_DEPTH_MIN, FRACTAL_ITERATIONS_MAX, FRACTAL_ITERATIONS_MIN, FRACTAL_TYPES,
} from './evaluator/fractal'
import { GAUGE_DIRECTIONS, GAUGE_SEGMENTS_MAX, GAUGE_STYLES } from './evaluator/gauge'
import { SDV_MAX_SPEED } from './evaluator/sdVideo'
import { FIRE_STYLES } from './evaluator/fireSmoke'
import { PARTICLE_MODES } from '../nodes/simulations/particleModes'
import { FUNCTION_OPS } from '../nodes/math/mathIdentity'
import { LOGIC_OPS } from '../nodes/math/logic'
import { WALLPAPER_GROUP_LABELS, WALLPAPER_GROUPS } from './evaluator/symmetry'
import { TRUCHET_LATTICES, TRUCHET_MOTIFS } from './evaluator/truchet'
import {
  TURING_BASE_RADIUS_MAX, TURING_BASE_RADIUS_MIN, TURING_ITERATIONS_MAX, TURING_SCALES_MAX,
  TURING_SCALES_MIN, TURING_STEP_MAX, TURING_STEP_MIN,
} from './evaluator/turing'
import { REACTION_DIFFUSION_PRESETS } from '../nodes/simulations/reactionDiffusionPresets'
import { PALETTE_BANK_BLEND_MAX } from './palettes/paletteBank'
import {
  FOURIER_MAX_HARMONICS_MAX, FOURIER_MAX_HARMONICS_MIN, FOURIER_OUTLINES, FOURIER_SCALE_MIN,
  FOURIER_SPEED_MAX, FOURIER_THICKNESS_MAX, FOURIER_THICKNESS_MIN,
} from '../nodes/shapes/fourierOutline'
import { BH1750_PART_ID, lightSensorAddressOptions } from './peripherals/lightSensor'
import { BME280_PART_ID, environmentAddressOptions } from './peripherals/environmentSensor'
import { VL53L0X_PART_ID, distanceSensorAddressOptions } from './peripherals/distanceSensor'
import { KEYPAD_MAX_COL_KEYS, KEYPAD_MAX_ROW_KEYS } from './peripherals/keypad'
import { MPR121_PART_ID, TOUCH_PAD_SENSITIVITIES, touchPadAddressOptions } from './peripherals/touchPad'
import { MPU6050_PART_ID, motionVectorAddressOptions } from './peripherals/motionVector'
import { BREATHE_BPM, BREATHE_CURVES, CHASE_DIRECTIONS, CHASE_SPACING, WIPE_DIRECTIONS } from '../nodes/generative/classics1d'
import { GLITTER_MODES } from '../nodes/composite/glitter'
import { FRAME_OFFSET, FRAME_SCALE, FRAME_TRANSFORM_EDGES, FRAME_TRANSFORM_MODES, TRANSFORM_RATE } from '../nodes/composite/frameTransform'
import { BLUR_RADIUS, GRADIENT_REPEAT, GRADIENT_TYPES } from '../nodes/field/gradientField'
import { FIELD_EDGE_MODES, FIELD_STRENGTH, FIELD_TILES, FIELD_ZOOM } from '../nodes/field/fieldTransform'
import { METER_ORIGINS, METER_PEAK_HOLD } from '../nodes/audioReactive/levelMeter'
import { BAND_HZ, BAND_PRESETS } from '../audio/frequencyBand'
import { BEAT_PHASE_BAR, BEAT_PHASE_BPM } from '../audio/beatPhase'
import { FRAME_RATE } from '../build/frameRate'
import { DMX_INPUT_MODES } from './peripherals/dmxTransceiver'
import { ADALIGHT_BAUDS, STREAM_PROTOCOLS } from '../nodes/output/frameStream'
import { MIDI_SOURCES } from './peripherals/midiSource'
import { ENCODER_LEVEL_MAX_CLICKS } from './peripherals/encoder'
import {
  ADDRESSABLE_CHIPSET_OPTIONS,
  COLOR_ORDER_OPTIONS,
  CORRECTION_OPTIONS,
  PALETTES,
  WHITE_POINT_OPTIONS,
} from './chipsetOptions'

/**
 * Control hints for inline node property editors (StudioNode), keyed by
 * property name. `select` → dropdown of fixed options; `slider` → range input
 * with the given bounds. Properties not listed fall back to type-based editors
 * (checkbox for booleans, number/text input otherwise). A slider whose range is
 * too wide to drag on a node (a port number, a lux ceiling) sets
 * `entry: 'number'` and is typed into a bounded number field instead; every
 * other reader still treats it as the same bounded range. A slider whose range
 * spans decades sets `scale: 'log'`: every control that turns the range into a
 * position (the node's slider, deck faders, screen and phone controls) then
 * travels it logarithmically, while the value stays in the property's units
 * (state/rangeScale.ts). Its minimum must be above zero.
 */
export type PropertyControl =
  // `numeric` stores the chosen option as a number rather than its text.
  // `labels` shows an option as words while the stored value stays its code.
  | { control: 'select'; options: readonly string[]; numeric?: true; labels?: Readonly<Record<string, string>> }
  | { control: 'slider'; min: number; max: number; step: number; entry?: 'number'; scale?: 'log' }
  // A 24-hour time of day, stored as "HH:MM" or "HH:MM:SS" text.
  | { control: 'time' }

export const PROPERTY_META: Record<string, PropertyControl> = {
  // Enumerated options → dropdown
  palette:    { control: 'select', options: PALETTES },
  paletteA:   { control: 'select', options: PALETTES },
  paletteB:   { control: 'select', options: PALETTES },
  direction:  { control: 'select', options: ['right', 'left', 'up', 'down'] },
  axis:       { control: 'select', options: ['horizontal', 'vertical'] },
  // Text node authoring controls.
  hAlign:        { control: 'select', options: ['left', 'center', 'right'] },
  vAlign:        { control: 'select', options: ['top', 'middle', 'bottom'] },
  displayMode:   { control: 'select', options: ['Digital HH:MM', 'Digital HH:MM:SS', 'Digital 12H', 'Digital + Date', 'Analog', 'Analog + Date', 'Stopwatch', 'Timer'] },
  scrollAxis:    { control: 'select', options: ['horizontal', 'vertical'] },
  // Format Number / Format Date-Time authoring controls. The numeric bounds
  // match normalizeNumberFormat in state/displays/displayText.ts, which clamps to the
  // same range for values that arrive from an import rather than the editor.
  dateTimeFormat:   { control: 'select', options: DATE_TIME_TEXT_MODES },
  decimals:         { control: 'slider', min: 0, max: 4, step: 1 },
  padWidth:         { control: 'slider', min: 1, max: 8, step: 1 },
  maxIntegerDigits: { control: 'slider', min: 1, max: 9, step: 1 },
  letterSpacing: { control: 'slider', min: 0, max: 4, step: 1 },
  tileSize:   { control: 'slider', min: 1, max: 16, step: 1 },
  turns:      { control: 'slider', min: 1, max: 6, step: 1 },
  mode:       { control: 'select', options: ['cycle', 'beat'] },
  waveform:   { control: 'select', options: ['sine', 'triangle', 'square', 'sawtooth'] },
  pathShape:  { control: 'select', options: [...PATH_SHAPES] },
  // Bundled-node selectors — each picks a variant; keep in sync with the
  // matching case in graphEvaluator.ts and cppGenerator.ts.
  noiseType:      { control: 'select', options: [...NOISE_TYPES] },
  mathOp:         { control: 'select', options: ['add', 'subtract', 'multiply', 'divide', 'modulo', 'average', 'min', 'max'] },
  fn:             { control: 'select', options: [...FUNCTION_OPS] },
  logicOp:        { control: 'select', options: [...LOGIC_OPS] },
  compareOp:      { control: 'select', options: COMPARE_OPS },
  transitionType: { control: 'select', options: [
    'crossfade', 'wipe', 'dissolve', 'iris', 'clockwipe', 'push', 'checkerboard',
    'diagonal', 'fadeblack', 'fadewhite', 'blinds', 'ripple', 'spiral', 'curtain',
    'scanlines', 'zoom', 'dolly', 'flip', 'cube', 'door', 'tilt',
    'cuberoll', 'splitflap', 'pageturn', 'tileflip', 'spinaway',
  ] },
  // Blend's modes, derived from the byte kernel so a mode cannot be offered
  // that the preview and sketch do not run (nodes with fewer override it).
  blendMode:      { control: 'select', options: BLEND_NODE_MODES },
  mirrorMode:     { control: 'select', options: [...MIRROR_MODES] },
  glowAmount:     { control: 'slider', min: 0, max: 1, step: 0.01 },
  easeType:       { control: 'select', options: EASE_PICKER_TYPES },
  triggerOp:      { control: 'select', options: ['debounce', 'changed', 'toggle', 'oneShot', 'pulseDivider', 'delay'] },
  feedbackTransform: { control: 'select', options: FEEDBACK_TRANSFORMS, labels: { zoomTurn: 'zoom + turn' } },
  delayFrames:    { control: 'slider', min: 1, max: 32, step: 1 },
  // Debounce and One Shot times span two decades: travelled on a log scale.
  stableTime:     { control: 'slider', min: 0.01, max: 1, step: 0.01, scale: 'log' },
  holdTime:       { control: 'slider', min: 0.02, max: 3, step: 0.02, scale: 'log' },
  divideBy:       { control: 'slider', min: 2, max: 16, step: 1 },
  delayTime:      { control: 'slider', min: 0.05, max: 5, step: 0.05 },
  fieldOp:        { control: 'select', options: ['add', 'subtract', 'multiply', 'mix', 'min', 'max', 'difference'] },
  formulaType:    { control: 'select', options: ['fibonacciSpiral', 'goldenTiling', 'lissajousField'] },
  particleType:   { control: 'select', options: [...PARTICLE_MODES] },
  channel:        { control: 'select', options: ['Left', 'Right'] },
  audioOutput:    { control: 'select', options: ['i2s', 'internalDac'] },
  // Poline position functions — keep in sync with polinePalette.ts POSITION_FNS.
  position:   { control: 'select', options: ['linear', 'sinusoidal', 'quadratic', 'cubic', 'arc', 'smoothStep', 'exponential'] },
  points:     { control: 'slider', min: 1, max: 12, step: 1 },
  chipset:    { control: 'select', options: ADDRESSABLE_CHIPSET_OPTIONS },
  colorOrder: { control: 'select', options: COLOR_ORDER_OPTIONS },
  correction: { control: 'select', options: CORRECTION_OPTIONS },
  whitePoint: { control: 'select', options: WHITE_POINT_OPTIONS },
  rgbwMode:   { control: 'select', options: RGBW_MODE_OPTIONS, labels: RGBW_MODE_LABELS },
  renderResolution: { control: 'select', options: RENDER_RESOLUTIONS },
  overclock:  { control: 'slider', min: 1, max: 1.7, step: 0.05 },
  hub75R1Pin: { control: 'slider', min: 0, max: MAX_PIN_NUMBER, step: 1 },
  hub75G1Pin: { control: 'slider', min: 0, max: MAX_PIN_NUMBER, step: 1 },
  hub75B1Pin: { control: 'slider', min: 0, max: MAX_PIN_NUMBER, step: 1 },
  hub75R2Pin: { control: 'slider', min: 0, max: MAX_PIN_NUMBER, step: 1 },
  hub75G2Pin: { control: 'slider', min: 0, max: MAX_PIN_NUMBER, step: 1 },
  hub75B2Pin: { control: 'slider', min: 0, max: MAX_PIN_NUMBER, step: 1 },
  hub75APin:  { control: 'slider', min: 0, max: MAX_PIN_NUMBER, step: 1 },
  hub75BPin:  { control: 'slider', min: 0, max: MAX_PIN_NUMBER, step: 1 },
  hub75CPin:  { control: 'slider', min: 0, max: MAX_PIN_NUMBER, step: 1 },
  hub75DPin:  { control: 'slider', min: 0, max: MAX_PIN_NUMBER, step: 1 },
  hub75EPin:  { control: 'slider', min: 0, max: MAX_PIN_NUMBER, step: 1 },
  hub75ClkPin: { control: 'slider', min: 0, max: MAX_PIN_NUMBER, step: 1 },
  hub75LatPin: { control: 'slider', min: 0, max: MAX_PIN_NUMBER, step: 1 },
  hub75OePin:  { control: 'slider', min: 0, max: MAX_PIN_NUMBER, step: 1 },
  hub75ColorDepthBits: { control: 'slider', min: 1, max: 8, step: 1 },

  // Bounded numeric ranges → slider
  speed:    { control: 'slider', min: 0, max: 5, step: 0.1 },
  scale:    { control: 'slider', min: 0, max: 2, step: 0.01 },
  fade:     { control: 'slider', min: 0, max: 1, step: 0.01 },
  // Trail length on the shared half-life scale (nodes/shared/trailFade.ts).
  trail:    { control: 'slider', min: 0, max: 1, step: 0.01 },
  thickness:{ control: 'slider', min: 0.5, max: 4, step: 0.05 },
  // Opacity / mix amount, normalised 0–1 (scaled to FastLED's 0–255 in the
  // evaluator + codegen). Shared by Blend / Blur2D / PaletteBlend.
  amount:   { control: 'slider', min: 0, max: 1, step: 0.01 },
  t:        { control: 'slider', min: 0, max: 1, step: 0.01 },
  mix:      { control: 'slider', min: 0, max: 1, step: 0.01 },
  bass:     { control: 'slider', min: 0, max: 1, step: 0.01 },
  mids:     { control: 'slider', min: 0, max: 1, step: 0.01 },
  treble:   { control: 'slider', min: 0, max: 1, step: 0.01 },
  kick:     { control: 'slider', min: 0, max: 1, step: 0.01 },
  snare:    { control: 'slider', min: 0, max: 1, step: 0.01 },
  hihat:    { control: 'slider', min: 0, max: 1, step: 0.01 },
  vocals:   { control: 'slider', min: 0, max: 1, step: 0.01 },
  octaves:  { control: 'slider', min: 1, max: 6, step: 1 },
  px:       { control: 'slider', min: 0, max: 1, step: 0.01 },
  py:       { control: 'slider', min: 0, max: 1, step: 0.01 },
  strength: { control: 'slider', min: 0, max: 4, step: 0.1 },
  spin:     { control: 'slider', min: -360, max: 360, step: 5 },
  tilesX:   { control: 'slider', min: 1, max: 8, step: 1 },
  tilesY:   { control: 'slider', min: 1, max: 8, step: 1 },
  count:    { control: 'slider', min: 1, max: 200, step: 1 },
  frequency:   { control: 'slider', min: 0, max: 4, step: 0.1 },
  orientation: { control: 'slider', min: 0, max: 360, step: 1 },
  angle:       { control: 'slider', min: 0, max: 360, step: 1 },
  repeat:      { control: 'slider', min: 1, max: 8, step: 1 },
  // Wave's `amplitude` and `offset` are free number fields: a sweep spans
  // whatever range its target reads (0–255 for a byte), and both take
  // matrix expressions as BeatSin's low and high did.
  phase:       { control: 'slider', min: 0, max: 1, step: 0.01 },
  // Gray-Scott regimes sit half a thousandth apart (coral's kill is 0.0625).
  feed:     { control: 'slider', min: 0, max: 0.1, step: 0.0005 },
  kill:     { control: 'slider', min: 0, max: 0.1, step: 0.0005 },
  // Seconds between pulses or steps, 0.1 to 20: travelled on a log scale.
  interval: { control: 'slider', min: 0.1, max: 20, step: 0.1, scale: 'log' },
  // Smooth's time constant (seconds to ~63% of a step; 0 = passthrough), and
  // its optional separate one for a falling value (0 = the same as Response).
  response: { control: 'slider', min: 0, max: 2, step: 0.01 },
  fall:     { control: 'slider', min: 0, max: 2, step: 0.01 },
  warmth:   { control: 'slider', min: 0, max: 1, step: 0.01 },
  // HeatColor input, Rainbow spread, Gamma exponent, and the power cap.
  heat:     { control: 'slider', min: 0, max: 1, step: 0.01 },
  deltaHue: { control: 'slider', min: 0, max: 32, step: 1 },
  gamma:    { control: 'slider', min: 1, max: 3.5, step: 0.1 },
  milliamps:{ control: 'slider', min: 100, max: 20000, step: 100 },
  // Show Engine timing. A 0 s hold would chain transitions back to back, so
  // the sliders share the floor `musicPlayerTiming` applies to wired values.
  minTime:       { control: 'slider', min: MUSIC_PLAYER_MIN_HOLD_SEC, max: 30, step: 0.5 },
  maxTime:       { control: 'slider', min: MUSIC_PLAYER_MIN_HOLD_SEC, max: 60, step: 0.5 },
  transitionSec: { control: 'slider', min: 0.1, max: 5, step: 0.1 },

  // Normalised 0–1 control values that were previously free-entry numbers
  // (beat sensitivities, emission/decay rates, HSV sat/val). Bounding them makes
  // editing predictable and lets the `clampInputs` toggle clamp wired signals.
  // Names that mean something different on another node are handled in
  // PROPERTY_META_OVERRIDES below.
  threshold:  { control: 'slider', min: 0, max: 1, step: 0.01 },
  attack:     { control: 'slider', min: 0, max: 1, step: 0.01 },
  decay:      { control: 'slider', min: 0, max: 1, step: 0.01 },
  sensitivity:{ control: 'slider', min: 0, max: 1, step: 0.01 },
  separation: { control: 'slider', min: 0, max: 1, step: 0.01 },
  gate:       { control: 'slider', min: 0, max: 1, step: 0.01 },
  density:    { control: 'slider', min: 0, max: 1, step: 0.01 },
  // How strongly the audio moves an audio-reactive pattern (was `intensity`,
  // then `energy`, which read as Audio Features' Energy output).
  reactivity: { control: 'slider', min: 0, max: 1, step: 0.01 },
  brightness: { control: 'slider', min: 0, max: 1, step: 0.01 },
  boost:      { control: 'slider', min: 0, max: 1, step: 0.01 },
  // Beat Flash overdrive — 1 = the pre-existing flash brightness, up to 2x hotter.
  intensity:  { control: 'slider', min: 0, max: 2, step: 0.05 },
  s:          { control: 'slider', min: 0, max: 1, step: 0.01 },
  v:          { control: 'slider', min: 0, max: 1, step: 0.01 },
  // The one hue-offset unit: degrees round the wheel, wherever a node carries
  // a hue shift (Adjust Color, Hue Shift, Image, Beat Kaleidoscope).
  hueShift:   { control: 'slider', min: -180, max: 180, step: 1 },
  // 0–255 byte ranges (FastLED heat sim + CHSV channels).
  cooling:    { control: 'slider', min: 0, max: 255, step: 1 },
  sparking:   { control: 'slider', min: 0, max: 255, step: 1 },
  hue:        { control: 'slider', min: 0, max: 255, step: 1 },
  sat:        { control: 'slider', min: 0, max: 255, step: 1 },
  val:        { control: 'slider', min: 0, max: 255, step: 1 },
  // Spawn-origin jitter (0 = a shared fixed point, 1 = fully random across the
  // matrix) shared by KickShock/PercussionBlobs/RainRipples's pool spawners.
  spawnSpread: { control: 'slider', min: 0, max: 1, step: 0.01 },
  // 0 runs free; any other value replays the same result (PROPERTY_DESCRIPTIONS).
  seed:       { control: 'slider', min: 0, max: 9999, step: 1 },
}

// A normalised 0–1 slider, the standard for `speed`/`scale` and most reactive
// controls. The evaluator/codegen map these onto each node's internal rate (see
// speedRange.ts), so the slider is uniform even where the underlying range
// differs.
export const N01: PropertyControl = { control: 'slider', min: 0, max: 1, step: 0.01 }

// Shape, Text, Clock Display and Line: positions as 0–1 or pixels (positionUnits.ts).
const POSITION_UNITS_META: PropertyControl = { control: 'select', options: POSITION_UNITS, labels: POSITION_UNIT_LABELS }

// Text and Clock Display: whole pixels per font pixel (font.ts textSize).
const TEXT_SIZE_META: PropertyControl = { control: 'slider', min: TEXT_SIZE.min, max: TEXT_SIZE.max, step: 1 }

// Text and Clock Display: which bitmap font draws them (font.ts TEXT_FONTS),
// or the font imported into the node (customFont.ts).
const TEXT_FONT_META: PropertyControl = { control: 'select', options: TEXT_FONT_OPTIONS, labels: TEXT_FONT_OPTION_LABELS }

const LED_SOURCE_META: PropertyControl = { control: 'select', options: [...LED_SOURCES], labels: { match: 'Match LED output', custom: 'Custom' } }

const TOUCH_CALIBRATION_META: Record<string, PropertyControl> = {
  touchXMin: { control: 'slider', min: 0, max: 4095, step: 1 },
  touchXMax: { control: 'slider', min: 0, max: 4095, step: 1 },
  touchYMin: { control: 'slider', min: 0, max: 4095, step: 1 },
  touchYMax: { control: 'slider', min: 0, max: 4095, step: 1 },
}

// Per-node overrides for property names that collide across nodes with a
// different meaning or range. Most `speed`/`scale` sliders are 0–1 (normalised
// via speedRange.ts); the simulation patterns use a steps-per-second rate, and
// `rate` is a 0–1 emission rate for Particles but strikes a minute for Lightning.
/** The upstream circuit a mains switch (a relay module or a contactor) declares for the AC plan. */
const MAINS_CIRCUIT_META: Record<string, PropertyControl> = {
  mainsVac: { control: 'select', options: [...MAINS_VOLTAGES] },
  breakerA: { control: 'slider', min: BREAKER_RATING_A.min, max: BREAKER_RATING_A.max, step: BREAKER_RATING_A.step, entry: 'number' },
  breakerCurve: { control: 'select', options: [...BREAKER_CURVE_OPTIONS] },
}

export const PROPERTY_META_OVERRIDES: Record<string, Record<string, PropertyControl>> = {
  // Typed rather than dragged, over the whole range the normaliser accepts, so
  // a 0–255 brightness or a 60–180 BPM counter can be set.
  StepValue: {
    initial: { control: 'slider', min: -STEP_VALUE_ABS_LIMIT, max: STEP_VALUE_ABS_LIMIT, step: 0.01, entry: 'number' },
    minimum: { control: 'slider', min: -STEP_VALUE_ABS_LIMIT, max: STEP_VALUE_ABS_LIMIT, step: 0.01, entry: 'number' },
    maximum: { control: 'slider', min: -STEP_VALUE_ABS_LIMIT, max: STEP_VALUE_ABS_LIMIT, step: 0.01, entry: 'number' },
    step: { control: 'slider', min: 0.01, max: STEP_VALUE_ABS_LIMIT, step: 0.01, entry: 'number' },
  },
  TransportDisplay: {
    // The canvas narrows this to what the wired source can show
    // (transportLayoutChoicesForKind); this full list is what Help documents.
    tftLayout: { control: 'select', options: [...TRANSPORT_DISPLAY_LAYOUTS, CUSTOM_DESIGN_LAYOUT] },
    tftRotation: { control: 'select', options: ['0', '90', '180', '270'] },
  },
  TouchInput: TOUCH_CALIBRATION_META,
  InfoDisplay: {
    oledRotation: { control: 'select', options: OLED_ROTATIONS },
    // Hex, because that is what the module's silkscreen and its datasheet
    // print. A decimal 60 beside a board marked 0x3C helps nobody.
    i2cAddress: { control: 'select', options: OLED_I2C_ADDRESS_OPTIONS },
    csPin: { control: 'slider', min: 0, max: MAX_PIN_NUMBER, step: 1 },
    dcPin: { control: 'slider', min: 0, max: MAX_PIN_NUMBER, step: 1 },
    resetPin: { control: 'slider', min: 0, max: MAX_PIN_NUMBER, step: 1 },
    sckPin: { control: 'slider', min: 0, max: MAX_PIN_NUMBER, step: 1 },
    mosiPin: { control: 'slider', min: 0, max: MAX_PIN_NUMBER, step: 1 },
    sdaPin: { control: 'slider', min: 0, max: MAX_PIN_NUMBER, step: 1 },
    sclPin: { control: 'slider', min: 0, max: MAX_PIN_NUMBER, step: 1 },
  },
  MasterSpeed: {
    speed: { control: 'slider', min: MASTER_SPEED_MIN, max: MASTER_SPEED_MAX, step: 0.01 },
  },
  DmxFixture: {
    // Empty is a plain run of channels; `propertyOptions` lists the fixtures in the library.
    fixturePartId: { control: 'select', options: [''] },
    address: { control: 'slider', min: 1, max: DMX_CHANNEL_COUNT, step: 1, entry: 'number' },
    channelCount: { control: 'slider', ...DMX_FIXTURE_COUNT, entry: 'number' },
    sendOver: { control: 'select', options: [...DMX_FIXTURE_SEND_MODES] },
    universe: { control: 'slider', min: 0, max: SACN_MAX_UNIVERSE, step: 1, entry: 'number' },
  },
  StreamOutput: {
    streamProtocol: { control: 'select', options: [...STREAM_PROTOCOLS] },
    port: { control: 'slider', min: 1, max: 65535, step: 1, entry: 'number' },
    baud: { control: 'select', options: ADALIGHT_BAUDS.map(String) },
  },
  SegmentDisplay: {
    clkPin: { control: 'slider', min: 0, max: MAX_PIN_NUMBER, step: 1 },
    dioPin: { control: 'slider', min: 0, max: MAX_PIN_NUMBER, step: 1 },
    dinPin: { control: 'slider', min: 0, max: MAX_PIN_NUMBER, step: 1 },
    csPin: { control: 'slider', min: 0, max: MAX_PIN_NUMBER, step: 1 },
    sdaPin: { control: 'slider', min: 0, max: MAX_PIN_NUMBER, step: 1 },
    sclPin: { control: 'slider', min: 0, max: MAX_PIN_NUMBER, step: 1 },
    i2cAddress: { control: 'select', options: SEGMENT_I2C_ADDRESSES.map(formatSegmentI2cAddress) },
    brightness: { control: 'slider', min: SEGMENT_BRIGHTNESS_MIN, max: SEGMENT_BRIGHTNESS_MAX, step: 1 },
  },
  DMXInput: {
    inputMode: { control: 'select', options: [...DMX_INPUT_MODES] },
    universe: { control: 'slider', min: 0, max: 32767, step: 1, entry: 'number' },
    udpPort: { control: 'slider', min: 1, max: 65535, step: 1, entry: 'number' },
  },
  // The transceiver's GPIOs, edited on the bench; the UART is allocated.
  DmxTransceiver: {
    dmxTxPin: { control: 'slider', min: 0, max: MAX_PIN_NUMBER, step: 1 },
    dmxRxPin: { control: 'slider', min: 0, max: MAX_PIN_NUMBER, step: 1 },
    dmxEnablePin: { control: 'slider', min: 0, max: MAX_PIN_NUMBER, step: 1 },
  },
  MidiInterface: {
    midiRxPin: { control: 'slider', min: 0, max: MAX_PIN_NUMBER, step: 1 },
  },
  DMXChannel: {
    channel: { control: 'slider', min: 1, max: 512, step: 1 },
    activeThreshold: { control: 'slider', min: 0, max: 255, step: 1 },
  },
  DdpInput: {
    udpPort: { control: 'slider', min: 1, max: 65535, step: 1, entry: 'number' },
  },
  EspNowInput: {
    channel: { control: 'slider', min: 1, max: 13, step: 1 },
    valueNumber: { control: 'slider', min: 1, max: 255, step: 1, entry: 'number' },
    timeoutSeconds: { control: 'slider', min: 1, max: 60, step: 1 },
    whenLost: { control: 'select', options: [...ESP_NOW_WHEN_LOST] },
    fallback: { control: 'slider', min: 0, max: 1, step: 0.01 },
  },
  HomeAssistantInput: {
    startBrightness: { control: 'slider', min: 0, max: 1, step: 0.01 },
  },
  RTCInput: {
    timeSource: { control: 'select', options: ['Compile Time', 'Manual', 'NTP', 'DS3231'] },
    timeZone: { control: 'select', options: TIME_ZONE_OPTIONS, labels: TIME_ZONE_LABELS },
    startMonth: { control: 'slider', min: 1, max: 12, step: 1 },
    startDay: { control: 'slider', min: 1, max: 31, step: 1 },
    startHour: { control: 'slider', min: 0, max: 23, step: 1 },
    startMinute: { control: 'slider', min: 0, max: 59, step: 1 },
    startSecond: { control: 'slider', min: 0, max: 59, step: 1 },
    startYear: { control: 'slider', min: RTC_YEAR_MIN, max: RTC_YEAR_MAX, step: 1, entry: 'number' },
  },
  ScheduleTrigger: {
    scheduleMode: { control: 'select', options: ['Window', 'Trigger'] },
    dayMode: { control: 'select', options: ['Every day', 'Weekdays', 'Weekends', 'Custom'] },
    start: { control: 'time' },
    end: { control: 'time' },
  },
  PaletteFromImage: {
    count: { control: 'slider', min: 2, max: 8, step: 1 },
  },
  ColorTemperature: {
    kelvin: { control: 'slider', min: COLOR_TEMPERATURE_K.min, max: COLOR_TEMPERATURE_K.max, step: 50 },
  },
  AdjustColor: {
    saturation: { control: 'slider', min: 0, max: 2, step: 0.01 },
    brightness: { control: 'slider', min: 0, max: 2, step: 0.01 },
  },
  HueCycle: {
    rate: { control: 'slider', min: 0, max: 4, step: 0.01 },
  },
  HSVToRGB: {
    hueUnits: { control: 'select', options: [...HUE_UNITS] },
    h: { control: 'slider', min: 0, max: 360, step: 1 },
  },
  PaletteSweep: {
    rate: { control: 'slider', min: 0, max: 4, step: 0.01 },
    motion: { control: 'select', options: SWEEP_MOTIONS },
    easing: { control: 'select', options: SWEEP_EASE_TYPES },
  },
  PaletteSampler: {
    ends: { control: 'select', options: PALETTE_ENDS },
  },
  BrightnessMod: {
    brightness: { control: 'slider', min: 0, max: 3, step: 0.01 },
  },
  Text: {
    units: POSITION_UNITS_META,
    x: N01,
    y: N01,
    // Cells a second; negative scrolls the other way.
    scroll: { control: 'slider', min: -20, max: 20, step: 0.5 },
    size: TEXT_SIZE_META,
    font: TEXT_FONT_META,
  },
  ClockDisplay: {
    units: POSITION_UNITS_META,
    x: N01,
    y: N01,
    size: TEXT_SIZE_META,
    font: TEXT_FONT_META,
    radius: { control: 'slider', min: 2, max: 16, step: 0.5 },
  },
  Timer: {
    mode: { control: 'select', options: ['Stopwatch', 'Timer'] },
    durationSec: { control: 'slider', min: 0, max: CLOCK_TIMER_MAX_SEC, step: 1, entry: 'number' },
  },
  BeatFlash: {
    flashMode:   { control: 'select', options: ['lighten', 'add', 'replace'] },
    colorSource: { control: 'select', options: ['solid', 'palette'] },
  },
  DanceFlash: {
    seed: { control: 'slider', min: 0, max: 9999, step: 1 },
    // DANCE_FLASH_GAPS in nodes/audioReactive/danceFlash.ts; a test holds the two equal.
    gap: { control: 'select', options: ['30 s', '1–2 min', '2–5 min'] },
    colorSource: { control: 'select', options: ['solid', 'palette'] },
  },
  FFTAnalyzer:       {
    bands:     { control: 'slider', min: 8, max: 32, step: 1 },
    gain:      { control: 'slider', min: 0.25, max: 4, step: 0.05 },
    smoothing: { control: 'slider', min: 0, max: 0.95, step: 0.01 },
    tilt:      { control: 'slider', min: 0, max: 1, step: 0.01 },
  },
  PerformanceGenerator: {
    beatIntensity:      { control: 'slider', min: 0, max: 1, step: 0.05 },
    beatFlashes:        { control: 'slider', min: 0, max: 1, step: 0.05 },
    particleBursts:     { control: 'slider', min: 0, max: 1, step: 0.05 },
    energySensitivity:  { control: 'slider', min: 0, max: 1, step: 0.05 },
    transitionSec:      { control: 'slider', min: 0.1, max: 3, step: 0.1 },
    minTime:            { control: 'slider', min: 1, max: 30, step: 1 },
    paletteMode:        { control: 'select', options: ['mood', 'cycle', 'fixed'] },
    fixedPalette:       { control: 'select', options: STUDIO_PALETTES },
  },
  // Envelope's decay is a duration in seconds, not the shared 0–1 rate.
  Wave: {
    rateUnit: { control: 'select', options: [...WAVE_RATE_UNITS] },
    // Hundredths, not the shared tenth: a slow breath is 0.15 Hz or 0.07 Hz,
    // and a typed value off the step is refused.
    frequency: { control: 'slider', min: 0, max: 4, step: 0.01 },
    bpm: { control: 'slider', min: 1, max: 220, step: 1 },
  },
  Envelope: {
    attack: { control: 'slider', min: 0, max: 5, step: 0.05 },
    decay: { control: 'slider', min: 0.05, max: 5, step: 0.05 },
  },
  Random: {
    seed: { control: 'slider', min: 0, max: 9999, step: 1 },
  },
  NoiseSignal: {
    speed: N01,
    octaves: { control: 'slider', min: 1, max: 3, step: 1 },
    seed: { control: 'slider', min: 0, max: 9999, step: 1 },
  },
  // Board brightness is FastLED.setBrightness's native 0–255 (the shared
  // `brightness` meta is a 0–1 frame-level scale).
  Board: {
    brightness: { control: 'slider', min: 0, max: 255, step: 1 },
    overclock: { control: 'slider', min: 1, max: 2, step: 0.05 },
    frameRate: { control: 'slider', min: FRAME_RATE.min, max: FRAME_RATE.max, step: 1 },
    // One level shifter part for every LED data line on the board; `propertyOptions` lists the catalogue's.
    levelShifterPartId: { control: 'select', options: [DEFAULT_LEVEL_SHIFTER_PART_ID] },
  },
  MatrixOutput: {
    form: { control: 'select', options: LED_OUTPUT_FORMS },
    // Empty is Direct; `propertyOptions` lists the link parts the catalogue holds.
    dataLinkPartId: { control: 'select', options: [''] },
    outputBrightness: { control: 'slider', min: 0, max: 1, step: 0.01 },
    outputGamma: { control: 'slider', min: LED_OUTPUT_GAMMA.min, max: LED_OUTPUT_GAMMA.max, step: 0.1 },
    dataPin: { control: 'slider', min: 0, max: MAX_PIN_NUMBER, step: 1 },
    clockPin: { control: 'slider', min: 0, max: MAX_PIN_NUMBER, step: 1 },
    // Every rate any clocked chipset offers; `propertyOptions` narrows it to
    // the chosen chipset's own list (src/build/ledDrivers.ts).
    dataRateMhz: {
      control: 'select',
      numeric: true,
      options: [...new Set(Object.values(CLOCKED_DATA_RATES_MHZ).flat())].sort((a, b) => a - b).map(String),
    },
    // Every LED rail; `propertyOptions` narrows it to the ones the chosen chipset is sold at.
    supplyVolts: {
      control: 'select',
      numeric: true,
      options: LED_OUTPUT_SUPPLY_VOLTS.map(String),
      labels: Object.fromEntries(LED_OUTPUT_SUPPLY_VOLTS.map((volts) => [String(volts), `${volts} V`])),
    },
    // Up to the largest matrix's LED count, too wide a range to drag.
    ledCount: { control: 'slider', min: 1, max: MAX_LED_RUN, step: 1, entry: 'number' },
    // A full turn either way, so a ring can be rotated to wherever its data-in
    // pad physically ended up without reaching for a negative number.
    ringStartAngle: { control: 'slider', min: 0, max: 359, step: 1 },
    ringDirection: { control: 'select', options: ['cw', 'ccw'] },
    corkscrewTurns: { control: 'slider', min: 0.5, max: 32, step: 0.5 },
    corkscrewStartAngle: { control: 'slider', min: 0, max: 359, step: 1 },
    corkscrewDirection: { control: 'select', options: ['cw', 'ccw'] },
    corkscrewDiameterMm: { control: 'slider', min: 10, max: 2000, step: 10 },
    corkscrewHeightMm: { control: 'slider', min: 10, max: 4000, step: 10 },
    // 'strip' is gone: a run of tape is a `form` now, not a wiring order.
    layout: { control: 'select', options: ['matrix', 'panels', 'custom'] },
    startCorner: {
      control: 'select',
      options: ['top-left', 'top-right', 'bottom-left', 'bottom-right'],
      labels: { 'top-left': 'Top-left', 'top-right': 'Top-right', 'bottom-left': 'Bottom-left', 'bottom-right': 'Bottom-right' },
    },
    firstRun: {
      control: 'select',
      options: ['horizontal', 'vertical'],
      labels: { horizontal: 'Horizontal (rows)', vertical: 'Vertical (columns)' },
    },
    stripLayout: { control: 'select', options: STRIP_LAYOUTS },
    positionsPreset: { control: 'select', options: POSITION_PRESETS },
    positionsWidth: { control: 'slider', min: 2, max: MAX_MATRIX_SIDE, step: 1 },
    positionsHeight: { control: 'slider', min: 1, max: MAX_MATRIX_SIDE, step: 1 },
    positionsMmPerUnit: { control: 'slider', min: 1, max: POSITIONS_MM_PER_UNIT_MAX, step: 1 },
    networkPreset: { control: 'select', options: NETWORK_PRESETS },
    ledsPerEdge: { control: 'slider', min: NETWORK_LEDS_PER_EDGE.min, max: NETWORK_LEDS_PER_EDGE.max, step: 1 },
    routeMode: { control: 'select', options: ['native', 'fit', 'crop'] },
    routeX: { control: 'slider', min: 0, max: 63, step: 1 },
    routeY: { control: 'slider', min: 0, max: 63, step: 1 },
    // xyLayout.ts divides the matrix into at most 16 panels each way.
    tilesX: { control: 'slider', min: 1, max: 16, step: 1 },
    tilesY: { control: 'slider', min: 1, max: 16, step: 1 },
  },
  StereoVuMeter: {
    // A rail is its own length, not an LED output's (state/audio/stereoVuSizing.ts).
    leftLedCount: { control: 'slider', min: 1, max: MAX_STEREO_VU_RAIL_LEDS, step: 1, entry: 'number' },
    rightLedCount: { control: 'slider', min: 1, max: MAX_STEREO_VU_RAIL_LEDS, step: 1, entry: 'number' },
    leftDataPin: { control: 'slider', min: 0, max: MAX_PIN_NUMBER, step: 1 },
    rightDataPin: { control: 'slider', min: 0, max: MAX_PIN_NUMBER, step: 1 },
    leftClockPin: { control: 'slider', min: 0, max: MAX_PIN_NUMBER, step: 1 },
    rightClockPin: { control: 'slider', min: 0, max: MAX_PIN_NUMBER, step: 1 },
    leftDirection: { control: 'select', options: ['Bottom', 'Top'] },
    rightDirection: { control: 'select', options: ['Bottom', 'Top'] },
    chipset: { control: 'select', options: ADDRESSABLE_CHIPSET_OPTIONS },
    visualizationPolicy: { control: 'select', options: ['Manual', 'Timed cycle', 'Beat cycle', 'Shuffle'] },
    visualizationMode: { control: 'select', options: [
      'Classic Ladder', 'Palette Fill', 'Solid Channel', 'Segmented Blocks',
      'Peak Cap', 'Falling Comet', 'Center Burst', 'Frame-Inward',
      'Dot Runner', 'History Trail', 'Stereo Balance', 'Beat Spark',
    ] },
    cycleInterval: { control: 'slider', min: 1, max: 120, step: 1 },
    gain: { control: 'slider', min: 0.1, max: 8, step: 0.05 },
    noiseGate: { control: 'slider', min: 0, max: 0.25, step: 0.005 },
    responseCurve: { control: 'slider', min: 0.2, max: 2, step: 0.05 },
    attackMs: { control: 'slider', min: 0, max: 500, step: 5 },
    releaseMs: { control: 'slider', min: 20, max: 3000, step: 10 },
    peakHoldMs: { control: 'slider', min: 0, max: 3000, step: 10 },
    peakFall: { control: 'slider', min: 0.1, max: 4, step: 0.05 },
    trailAmount: { control: 'slider', min: 0, max: 1, step: 0.01 },
    beatAccent: { control: 'slider', min: 0, max: 1, step: 0.01 },
  },
  // Saturation's amount is 0–2 (1 = unchanged), not the shared 0–1 opacity.
  Saturation: {
    amount: { control: 'slider', min: 0, max: 2, step: 0.01 },
  },
  BeatDetect: {
    threshold: { control: 'slider', min: 0, max: 1, step: 0.01 },
    attack:    { control: 'slider', min: 0, max: 1, step: 0.01 },
    decay:     { control: 'slider', min: 0, max: 1, step: 0.01 },
  },
  PercussionDetect: {
    sensitivity: { control: 'slider', min: 0, max: 1, step: 0.01 },
    decay:       { control: 'slider', min: 0, max: 1, step: 0.01 },
    separation:  { control: 'slider', min: 0, max: 1, step: 0.01 },
  },
  AudioFeatures: {
    sensitivity: { control: 'slider', min: 0, max: 1, step: 0.01 },
    gate:        { control: 'slider', min: 0, max: 1, step: 0.01 },
    smoothing:   { control: 'slider', min: 0, max: 0.95, step: 0.01 },
  },
  Vibe: {
    gain: { control: 'slider', min: 0.25, max: 4, step: 0.05 },
  },
  AudioHue: {
    // The unwired band fallbacks share the generic 0–1 slider; the three
    // weights are their own controls so the mix can be retuned per patch.
    bassWeight:   { control: 'slider', min: 0, max: 1, step: 0.01 },
    midsWeight:   { control: 'slider', min: 0, max: 1, step: 0.01 },
    trebleWeight: { control: 'slider', min: 0, max: 1, step: 0.01 },
    mode:     { control: 'select', options: ['balance', 'weighted'] },
    hueStart: { control: 'slider', min: 0, max: 360, step: 1 },
    hueSpan:  { control: 'slider', min: 0, max: 360, step: 1 },
  },
  AudioFlow: {
    speed: { control: 'slider', min: 0, max: 1, step: 0.01 },
    scale: { control: 'slider', min: 0, max: 1, step: 0.01 },
  },
  ColorTrails: {
    injectionMode:{ control: 'select', options: ['Moving Line', 'Rainbow Border', 'Both'] },
    flowMode:     { control: 'select', options: ['Scrolling', 'Morphing 2D'] },
    flowSpeed:    { control: 'slider', min: -2, max: 2, step: 0.01 },
    flowStrength: { control: 'slider', min: 0.1, max: 1, step: 0.01 },
    flowScale:    { control: 'slider', min: 0.1, max: 4, step: 0.01 },
    xSpeed:       { control: 'slider', min: -2, max: 2, step: 0.01 },
    xStrength:    { control: 'slider', min: 0.1, max: 1, step: 0.01 },
    xScale:       { control: 'slider', min: 0.1, max: 4, step: 0.01 },
    ySpeed:       { control: 'slider', min: -2, max: 2, step: 0.01 },
    yStrength:    { control: 'slider', min: 0.1, max: 1, step: 0.01 },
    yScale:       { control: 'slider', min: 0.1, max: 4, step: 0.01 },
    displacement: { control: 'slider', min: 0, max: 4, step: 0.05 },
    endpointSpeed:{ control: 'slider', min: 0, max: 2, step: 0.01 },
    colorSpeed:   { control: 'slider', min: 0, max: 1, step: 0.01 },
    trailLength:  { control: 'slider', ...COLOR_TRAILS_TRAIL_LENGTH },
  },
  Animartrix: {
    effect:      { control: 'select', options: ANIMARTRIX_EFFECTS },
    speed:       { control: 'slider', min: 0, max: 2, step: 0.01 },
    audioAmount: { control: 'slider', min: 0, max: 2, step: 0.01 },
  },
  MidrangeWaves: {
    speed: { control: 'slider', min: 0, max: 1, step: 0.01 },
  },
  LevelMeter: {
    level: N01,
    origin: { control: 'select', options: [...METER_ORIGINS] },
    peakHold: { control: 'slider', min: METER_PEAK_HOLD.min, max: METER_PEAK_HOLD.max, step: 0.1 },
  },
  FrequencyBand: {
    band: { control: 'select', options: Object.keys(BAND_PRESETS) },
    lowHz: { control: 'slider', min: BAND_HZ.min, max: BAND_HZ.max, step: 1, entry: 'number' },
    highHz: { control: 'slider', min: BAND_HZ.min, max: BAND_HZ.max, step: 1, entry: 'number' },
    gain: { control: 'slider', min: 0.25, max: 4, step: 0.05 },
    smoothing: { control: 'slider', min: 0, max: 0.95, step: 0.01 },
  },
  BeatPhase: {
    bpm: { control: 'slider', min: BEAT_PHASE_BPM.min, max: BEAT_PHASE_BPM.max, step: 1 },
    beatsPerBar: { control: 'slider', min: BEAT_PHASE_BAR.min, max: BEAT_PHASE_BAR.max, step: 1 },
  },
  PaletteTransform: {
    paletteIn: { control: 'select', options: PALETTES },
    offset: { control: 'slider', min: 0, max: 1, step: 0.01 },
    blackPoint: { control: 'slider', min: 0, max: PALETTE_BLACK_POINT_MAX, step: 0.01 },
    brightness: N01,
  },
  SpectrumVisualizer: {
    style:          { control: 'select', options: ['Bars', 'Centre Mirror', 'Ribbon', 'Orbit', 'Waterfall', 'Three Band'] },
    speed:          { control: 'slider', min: 0, max: 1, step: 0.01 },
    bands:          { control: 'slider', min: 4, max: 32, step: 1 },
    gain:           { control: 'slider', min: 0.25, max: 4, step: 0.05 },
    smoothing:      { control: 'slider', min: 0, max: 0.95, step: 0.01 },
    tilt:           { control: 'slider', min: 0, max: 1, step: 0.01 },
    peakHold:       { control: 'slider', min: 0, max: 2, step: 0.05 },
    peakGravity:    { control: 'slider', min: 0.2, max: 6, step: 0.1 },
    waterfallSpeed: { control: 'slider', min: 1, max: 30, step: 1 },
  },
  Waveform: {
    style:     { control: 'select', options: ['line', 'filled', 'mirror', 'ring'] },
    gain:      { control: 'slider', min: 0.25, max: 8, step: 0.05 },
    thickness: { control: 'slider', min: 0.5, max: 4, step: 0.1 },
    smoothing: { control: 'slider', min: 0, max: 0.95, step: 0.01 },
  },
  MidrangeBloom: {
    speed: { control: 'slider', min: 0, max: 1, step: 0.01 },
  },
  BassRings: {
    speed: { control: 'slider', min: 0, max: 1, step: 0.01 },
  },
  TreblePrism: {
    speed: { control: 'slider', min: 0, max: 1, step: 0.01 },
  },
  AudioCascade: {
    speed: { control: 'slider', min: 0, max: 1, step: 0.01 },
  },
  // count/thickness/decay are pool-spawner tuning knobs (KickShock/RainRipples
  // share the "ring" shape; PercussionBlobs uses `size` in place of `thickness`
  // since a metaball has no ring band). All are multipliers on the node's
  // built-in base values (1 = unchanged), not the generic 0–1/px meanings
  // those names have elsewhere.
  KickShock: {
    speed: N01,
    tiles:     { control: 'slider', min: 1, max: 8, step: 1 },
    count:     { control: 'slider', min: 2, max: 16, step: 1 },
    thickness: { control: 'slider', min: 0.25, max: 3, step: 0.05 },
    decay:     { control: 'slider', min: 0.3, max: 3, step: 0.05 },
    blendMode: { control: 'select', options: ['add', 'max'] },
  },
  VocalAurora:      { speed: N01 },
  PercussionBlobs: {
    count:     { control: 'slider', min: 4, max: 24, step: 1 },
    size:      { control: 'slider', min: 0.25, max: 3, step: 0.05 },
    decay:     { control: 'slider', min: 0.3, max: 3, step: 0.05 },
    blendMode: { control: 'select', options: ['add', 'max'] },
  },
  EmberPulse: {
    speed: N01,
    colorSource: { control: 'select', options: ['heat', 'palette'] },
  },
  TurbulentBloom:   { speed: N01 },
  GravityWell: {
    speed: N01,
    colorSource: { control: 'select', options: ['solid', 'palette'] },
  },
  RainRipples: {
    speed: N01,
    count:     { control: 'slider', min: 2, max: 16, step: 1 },
    thickness: { control: 'slider', min: 0.25, max: 3, step: 0.05 },
    decay:     { control: 'slider', min: 0.3, max: 3, step: 0.05 },
    blendMode: { control: 'select', options: ['add', 'max'] },
  },
  HiHatShards:       { speed: N01 },
  // BeatKaleidoscope's hue shift comes from AudioHue (0-360°), so it keeps the
  // full turn rather than the generic -180 to 180.
  BeatKaleidoscope: {
    speed: N01,
    hueShift: { control: 'slider', min: 0, max: 360, step: 1 },
  },
  // No generic `tiles` key exists elsewhere (tilesX/tilesY are separate).
  SpectraMosaic: {
    speed: N01,
    tiles: { control: 'slider', min: 2, max: 8, step: 1 },
  },
  // Normalised speed/scale pattern nodes (internal range in speedRange.ts).
  Noise: {
    speed: N01, scale: N01, seed: { control: 'slider', min: 0, max: 9999, step: 1 },
    noiseShape: { control: 'select', options: [...NOISE_SHAPES] },
    worleyMode: { control: 'select', options: [...WORLEY_MODES] },
    contrast: { control: 'slider', min: NOISE_CONTRAST.min, max: NOISE_CONTRAST.max, step: 0.05 },
  },
  Plasma:          { speed: N01, scale: N01, plasmaStyle: { control: 'select', options: [...PLASMA_STYLES] } },
  Rainbow:         { speed: N01, axis: { control: 'select', options: [...RAINBOW_AXES] } },
  RadialBurst:     { speed: N01, rings: { control: 'slider', min: 1, max: 32, step: 1 } },
  Spiral:          { speed: N01, arms: { control: 'slider', min: SPIRAL_ARMS.min, max: SPIRAL_ARMS.max, step: 1 } },
  // Radial's fold: its wedges, and Tile Symmetry's Rotation and Spin.
  Mirror: {
    segments: { control: 'slider', min: MIRROR_SEGMENTS.min, max: MIRROR_SEGMENTS.max, step: 1 },
    rotation: { control: 'slider', min: -180, max: 180, step: 1 },
    spin: { control: 'slider', min: -360, max: 360, step: 5 },
  },
  Starfield:       {
    speed: N01,
    seed: { control: 'slider', min: 0, max: 9999, step: 1 },
    count: { control: 'slider', min: STARFIELD_COUNT.min, max: STARFIELD_COUNT.max, step: 1 },
  },
  NetworkRipple: {
    speed: N01, trail: N01,
    rate:      { control: 'slider', min: 0, max: 10, step: 0.1 },
    lifetime:  { control: 'slider', min: RIPPLE_LIFETIME_SEC.min, max: RIPPLE_LIFETIME_SEC.max, step: 0.1 },
    width:     { control: 'slider', min: RIPPLE_WIDTH.min, max: RIPPLE_WIDTH.max, step: 1 },
    startNode: { control: 'slider', min: -1, max: NETWORK_MAX_NODES - 1, step: 1 },
    seed:      { control: 'slider', min: 0, max: 9999, step: 1 },
    behaviour: { control: 'select', options: [...RIPPLE_BEHAVIOURS] },
    ledSource: LED_SOURCE_META,
    networkPreset: { control: 'select', options: NETWORK_PRESETS },
    ledsPerEdge: { control: 'slider', min: NETWORK_LEDS_PER_EDGE.min, max: NETWORK_LEDS_PER_EDGE.max, step: 1 },
  },
  StringParticles: {
    speed: N01, spawn: N01, trail: N01, bed: N01,
    seed:     { control: 'slider', min: 0, max: 9999, step: 1 },
    count:    { control: 'slider', min: 1, max: MAX_STRING_PARTICLES, step: 1 },
    ringLeds: { control: 'slider', min: RING_TRACK_MIN, max: RING_TRACK_MAX, step: 1, entry: 'number' },
    track:    { control: 'select', options: [...STRING_TRACKS] },
    mode:     { control: 'select', options: [...STRING_PARTICLE_MODES] },
    ledSource: LED_SOURCE_META,
  },
  Boids:           {
    speed: N01,
    seed:        { control: 'slider', min: 0, max: 9999, step: 1 },
    count:       { control: 'slider', min: 2, max: 80, step: 1 },
    separation:  { control: 'slider', min: 0, max: 1, step: 0.01 },
    alignment:   { control: 'slider', min: 0, max: 1, step: 0.01 },
    cohesion:    { control: 'slider', min: 0, max: 1, step: 0.01 },
    visualRange: { control: 'slider', min: BOIDS_VISUAL_RANGE.min, max: BOIDS_VISUAL_RANGE.max, step: 0.5 },
    colorMode:   { control: 'select', options: [...BOID_COLOR_MODES] },
  },
  GradientFrame: { mixMode: { control: 'select', options: [...GRADIENT_MIX_MODES] } },
  GradientSampler: { mixMode: { control: 'select', options: [...GRADIENT_MIX_MODES] } },
  PaletteGradient: { speed: N01 },
  HarmonyPalette: {
    hue: { control: 'slider', min: 0, max: 360, step: 1 },
    harmony: { control: 'select', options: HARMONY_KINDS },
    saturation: N01,
    value: N01,
    spread: N01,
    shade: N01,
  },
  PolarGradient: {
    angleOffset: { control: 'slider', min: 0, max: 360, step: 1 },
    spin: { control: 'slider', min: -1, max: 1, step: 0.01 },
    repeat: { control: 'slider', min: 1, max: 16, step: 1 },
    radialMix: N01,
    radialScroll: { control: 'slider', min: -1, max: 1, step: 0.01 },
  },
  Blobs:           { speed: N01, size: N01, count: { control: 'slider', min: 1, max: 6, step: 1 } },
  FlowField: {
    speed: N01, scale: N01, seed: { control: 'slider', min: 0, max: 9999, step: 1 },
    flowMode: { control: 'select', options: ['angle', 'curl'] },
    count: { control: 'slider', min: FLOW_FIELD_COUNT.min, max: FLOW_FIELD_COUNT.max, step: 1 },
  },
  Pride2015:       { speed: N01, scale: N01, palette: { control: 'select', options: ['none', ...PALETTES] } },
  Pacifica:        { speed: N01, scale: N01 },
  TwinkleFox:      { speed: N01, seed: { control: 'slider', min: 0, max: 9999, step: 1 } },
  Scanner:         {
    speed: N01,
    width: { control: 'slider', min: 1, max: 16, step: 1 },
  },
  TheaterChase:    {
    speed: N01,
    spacing: { control: 'slider', min: CHASE_SPACING.min, max: CHASE_SPACING.max, step: 1 },
    direction: { control: 'select', options: [...CHASE_DIRECTIONS] },
  },
  ColorWipe:       { speed: N01, direction: { control: 'select', options: [...WIPE_DIRECTIONS] } },
  Breathe:         {
    // 1 to 240 breaths a minute, most of them under 30: a log scale.
    bpm: { control: 'slider', min: BREATHE_BPM.min, max: BREATHE_BPM.max, step: 1, scale: 'log' },
    minLevel: N01,
    curve: { control: 'select', options: [...BREATHE_CURVES] },
  },
  Confetti:        { speed: N01, seed: { control: 'slider', min: 0, max: 9999, step: 1 } },
  Glitter:         {
    glitterMode: { control: 'select', options: [...GLITTER_MODES] },
    seed: { control: 'slider', min: 0, max: 9999, step: 1 },
  },
  // Negative turns counter-clockwise, shrinks first, or slides the other way.
  // Fine rate steps, because a slow slide wants fractions of a pixel a second;
  // the rows' labels name each unit.
  FrameTransform:  {
    mode: { control: 'select', options: [...FRAME_TRANSFORM_MODES] },
    rotation: { control: 'slider', min: -180, max: 180, step: 1 },
    rotationRate: { control: 'slider', min: TRANSFORM_RATE.min, max: TRANSFORM_RATE.max, step: 0.1 },
    scale: { control: 'slider', min: FRAME_SCALE.min, max: FRAME_SCALE.max, step: 0.05 },
    scaleRate: { control: 'slider', min: TRANSFORM_RATE.min, max: TRANSFORM_RATE.max, step: 0.1 },
    offsetX: { control: 'slider', min: FRAME_OFFSET.min, max: FRAME_OFFSET.max, step: 0.1 },
    offsetY: { control: 'slider', min: FRAME_OFFSET.min, max: FRAME_OFFSET.max, step: 0.1 },
    offsetXRate: { control: 'slider', min: TRANSFORM_RATE.min, max: TRANSFORM_RATE.max, step: 0.1 },
    offsetYRate: { control: 'slider', min: TRANSFORM_RATE.min, max: TRANSFORM_RATE.max, step: 0.1 },
    edgeMode: { control: 'select', options: [...FRAME_TRANSFORM_EDGES] },
    sampling: { control: 'select', options: ['bilinear', 'nearest'] },
  },
  Candle:          { flicker: N01, warmth: N01, mode: { control: 'select', options: [...CANDLE_MODES] } },
  Lightning:       { rate: { control: 'slider', min: 0.5, max: 60, step: 0.5 }, intensity: N01 },
  Sunrise:         {
    mode: { control: 'select', options: [...SUNRISE_MODES] },
    progress: N01,
    // Seconds on the shared clock: a slider an hour long moves 50 s a pixel.
    duration: { control: 'slider', min: 1, max: 3600, step: 1, entry: 'number' },
    start: { control: 'slider', min: 0, max: 3600, step: 1, entry: 'number' },
  },
  DigitalRain:     {
    direction: { control: 'select', options: [...RAIN_DIRECTIONS] },
    density: N01, speed: N01, flicker: N01,
    tailLength: { control: 'slider', min: 2, max: 64, step: 1 },
    seed: { control: 'slider', min: 0, max: 9999, step: 1 },
  },
  TVSimulator:     { cutRate: { control: 'slider', min: 0.05, max: 4, step: 0.05 }, brightness: N01 },
  Juggle:          {
    speed: N01,
    seed: { control: 'slider', min: 0, max: 9999, step: 1 },
    count: { control: 'slider', min: JUGGLE_COUNT.min, max: JUGGLE_COUNT.max, step: 1 },
  },
  Particles: {
    rate:    { control: 'slider', min: 0, max: 1, step: 0.01 },
    seed:    { control: 'slider', min: 0, max: 9999, step: 1 },
    size:    { control: 'slider', min: 0.25, max: 3, step: 0.05 },
    count:   { control: 'slider', min: 2, max: 80, step: 1 },
    spread:  { control: 'slider', min: 0, max: 2, step: 0.05 },
    gravity: { control: 'slider', min: 0, max: 3, step: 0.05 },
    bounce:  { control: 'slider', min: 0, max: 1.5, step: 0.05 },
  },
  FormulaPoints: {
    // `formulaType` is scoped here rather than the generic PROPERTY_META map
    // because GeometryField (field category) uses the same property name for
    // its own, different variant list — an override always wins over the
    // generic map, so this stays correct regardless of what GeometryField's
    // entry ends up looking like.
    formulaType: { control: 'select', options: ['phyllotaxis', 'lissajousPath', 'rosePath', 'logisticMap', 'attractor'] },
    speed: N01,
    dotSize: { control: 'slider', min: 0.25, max: 3, step: 0.05 },
    // phyllotaxis / logisticMap / attractor
    count: { control: 'slider', min: 8, max: 300, step: 1 },
    // lissajousPath / rosePath / attractor
    trail: N01,
    // lissajousPath
    freqA: { control: 'slider', min: 1, max: 8, step: 1 },
    freqB: { control: 'slider', min: 1, max: 8, step: 1 },
    // rosePath
    petals: { control: 'slider', min: 1, max: 12, step: 1 },
    // logisticMap
    chaos: { control: 'slider', min: 3, max: 4, step: 0.01 },
    // attractor
    preset: { control: 'select', options: ['classic', 'swirl', 'web'] },
  },
  // Blinds, checkerboard and spiral divisions across the frame, not the
  // shared 1-200 particle count: past a few dozen they are a pixel wide.
  Transition: {
    count: { control: 'slider', min: 1, max: 32, step: 1 },
  },
  Array: {
    count:     { control: 'slider', min: ARRAY_COPIES.min, max: ARRAY_COPIES.max, step: 1 },
    offsetX:   { control: 'slider', min: -16, max: 16, step: 0.5 },
    offsetY:   { control: 'slider', min: -16, max: 16, step: 0.5 },
    angle:     { control: 'slider', min: -180, max: 180, step: 1 },
    scale:     { control: 'slider', min: 0.25, max: 2, step: 0.05 },
    falloff:   { control: 'slider', min: 0, max: 1, step: 0.01 },
    blendMode: { control: 'select', options: ['lighten', 'add', 'over'] },
  },
  MicInput: {
    gain:      { control: 'slider', min: 0, max: MIC_MAX_GAIN, step: 0.05 },
    noiseGate: { control: 'slider', min: 0, max: MIC_MAX_NOISE_GATE, step: 50 },
    // Board-aware pickers narrow these to the selected board; the shared
    // 0–255 ceiling preserves numeric Arduino pin aliases on larger boards.
    i2sWs:  { control: 'slider', min: 0, max: MAX_PIN_NUMBER, step: 1 },
    i2sSck: { control: 'slider', min: 0, max: MAX_PIN_NUMBER, step: 1 },
    i2sSd:  { control: 'slider', min: 0, max: MAX_PIN_NUMBER, step: 1 },
  },
  LineInput: {
    // A stereo ADC (audioEngineCpp's pcm1802 adapter) can sum both channels.
    channel:   { control: 'select', options: ['Left', 'Right', 'Both'] },
    gain:      { control: 'slider', min: 0, max: MIC_MAX_GAIN, step: 0.05 },
    noiseGate: { control: 'slider', min: 0, max: MIC_MAX_NOISE_GATE, step: 50 },
    i2sMclk:  { control: 'slider', min: 0, max: MAX_PIN_NUMBER, step: 1 },
    i2sBclk:  { control: 'slider', min: 0, max: MAX_PIN_NUMBER, step: 1 },
    i2sLrclk: { control: 'slider', min: 0, max: MAX_PIN_NUMBER, step: 1 },
    i2sDout:  { control: 'slider', min: 0, max: MAX_PIN_NUMBER, step: 1 },
  },
  TouchButtonInput: {
    pin: { control: 'slider', min: 0, max: MAX_PIN_NUMBER, step: 1 },
  },
  // A Button stores pins inside its row collection, but the shared hardware
  // picker still asks for the electrical contract under the logical `pin` key.
  ButtonBank: {
    pin: { control: 'slider', min: 0, max: MAX_PIN_NUMBER, step: 1 },
  },
  PotInput: {
    pin: { control: 'slider', min: 0, max: MAX_PIN_NUMBER, step: 1 },
  },
  MotionInput: {
    pin: { control: 'slider', min: 0, max: MAX_PIN_NUMBER, step: 1 },
  },
  DigitalSensorInput: {
    pin: { control: 'slider', min: 0, max: MAX_PIN_NUMBER, step: 1 },
  },
  AnalogSensorInput: {
    pin: { control: 'slider', min: 0, max: MAX_PIN_NUMBER, step: 1 },
  },
  PresenceInput: {
    [PRESENCE_RX_PIN_KEY]: { control: 'slider', min: 0, max: MAX_PIN_NUMBER, step: 1 },
  },
  IRRemoteInput: {
    pin: { control: 'slider', min: 0, max: MAX_PIN_NUMBER, step: 1 },
  },
  LightInput: {
    pin: { control: 'slider', min: 0, max: MAX_PIN_NUMBER, step: 1 },
    sdaPin: { control: 'slider', min: 0, max: MAX_PIN_NUMBER, step: 1 },
    sclPin: { control: 'slider', min: 0, max: MAX_PIN_NUMBER, step: 1 },
    i2cAddress: { control: 'select', options: lightSensorAddressOptions(BH1750_PART_ID) },
    maxLux: { control: 'slider', min: 100, max: 100_000, step: 100, entry: 'number' },
  },
  TemperatureInput: {
    pin: { control: 'slider', min: 0, max: MAX_PIN_NUMBER, step: 1 },
  },
  MotionVectorInput: {
    i2cAddress: { control: 'select', options: motionVectorAddressOptions(MPU6050_PART_ID) },
    sdaPin: { control: 'slider', min: 0, max: MAX_PIN_NUMBER, step: 1 },
    sclPin: { control: 'slider', min: 0, max: MAX_PIN_NUMBER, step: 1 },
  },
  TouchPadInput: {
    i2cAddress: { control: 'select', options: touchPadAddressOptions(MPR121_PART_ID) },
    sdaPin: { control: 'slider', min: 0, max: MAX_PIN_NUMBER, step: 1 },
    sclPin: { control: 'slider', min: 0, max: MAX_PIN_NUMBER, step: 1 },
    touchThreshold: { control: 'slider', min: 1, max: 255, step: 1 },
    releaseThreshold: { control: 'slider', min: 1, max: 255, step: 1 },
    sensitivity: { control: 'select', options: [...TOUCH_PAD_SENSITIVITIES] },
  },
  KeypadInput: Object.fromEntries([...KEYPAD_MAX_ROW_KEYS, ...KEYPAD_MAX_COL_KEYS].map((key) => [
    key, { control: 'slider' as const, min: 0, max: MAX_PIN_NUMBER, step: 1 },
  ])),
  JoystickInput: {
    xPin: { control: 'slider', min: 0, max: MAX_PIN_NUMBER, step: 1 },
    yPin: { control: 'slider', min: 0, max: MAX_PIN_NUMBER, step: 1 },
    swPin: { control: 'slider', min: 0, max: MAX_PIN_NUMBER, step: 1 },
    deadzone: { control: 'slider', min: 0, max: 0.4, step: 0.01 },
  },
  DistanceInput: {
    trigPin: { control: 'slider', min: 0, max: MAX_PIN_NUMBER, step: 1 },
    echoPin: { control: 'slider', min: 0, max: MAX_PIN_NUMBER, step: 1 },
    sdaPin: { control: 'slider', min: 0, max: MAX_PIN_NUMBER, step: 1 },
    sclPin: { control: 'slider', min: 0, max: MAX_PIN_NUMBER, step: 1 },
    xshutPin: { control: 'slider', min: 0, max: MAX_PIN_NUMBER, step: 1 },
    i2cAddress: { control: 'select', options: distanceSensorAddressOptions(VL53L0X_PART_ID) },
  },
  EnvironmentInput: {
    i2cAddress: { control: 'select', options: environmentAddressOptions(BME280_PART_ID) },
    pin: { control: 'slider', min: 0, max: MAX_PIN_NUMBER, step: 1 },
    sdaPin: { control: 'slider', min: 0, max: MAX_PIN_NUMBER, step: 1 },
    sclPin: { control: 'slider', min: 0, max: MAX_PIN_NUMBER, step: 1 },
  },
  RelayOutput: {
    ...Object.fromEntries(
      relayMaxPinKeys().map((key) => [key, {
        control: 'slider' as const, min: 0, max: MAX_PIN_NUMBER, step: 1,
      }]),
    ),
    ...MAINS_CIRCUIT_META,
  },
  Contactor: MAINS_CIRCUIT_META,
  PowerSwitchOutput: {
    loadType: { control: 'select', options: [...POWER_SWITCH_LOAD_TYPES], labels: POWER_SWITCH_LOAD_TYPE_LABELS },
    brightness: N01,
    ...Object.fromEntries(ALL_POWER_SWITCH_CHANNELS.flatMap((channel) => [
      [channel.pinKey, { control: 'slider' as const, min: 0, max: MAX_PIN_NUMBER, step: 1 }],
      [channel.level, { control: 'slider' as const, min: 0, max: 1, step: 0.01 }],
    ])),
    faultPin: { control: 'slider', min: 0, max: MAX_PIN_NUMBER, step: 1 },
    powerGoodPin: { control: 'slider', min: 0, max: MAX_PIN_NUMBER, step: 1 },
    sdaPin: { control: 'slider', min: 0, max: MAX_PIN_NUMBER, step: 1 },
    sclPin: { control: 'slider', min: 0, max: MAX_PIN_NUMBER, step: 1 },
    currentLimitA: { control: 'slider', ...requireDefaultSpec(protectedSwitchLimitBoundsA(PROTECTED_SWITCH_PART_ID), 'protected switch limit'), step: 0.05 },
    loadCurrentA: { control: 'slider', min: 0, max: 5, step: 0.05 },
    loadVoltage: { control: 'slider', min: 0, max: 60, step: 0.5 },
  },
  BuzzerOutput: {
    sigPin: { control: 'slider', min: 0, max: MAX_PIN_NUMBER, step: 1 },
    // Pitch is heard by ratio: each octave takes the same travel.
    pitchHz: { control: 'slider', min: BUZZER_PITCH_MIN_HZ, max: BUZZER_PITCH_MAX_HZ, step: 10, scale: 'log' },
  },
  CoolingFanOutput: {
    pwmPin: { control: 'slider', min: 0, max: MAX_PIN_NUMBER, step: 1 },
    tachPin: { control: 'slider', min: 0, max: MAX_PIN_NUMBER, step: 1 },
    speed: { control: 'slider', min: 0, max: 1, step: 0.01 },
  },
  DFPlayerOutput: {
    uartRxPin: { control: 'slider', min: 0, max: MAX_PIN_NUMBER, step: 1 },
    uartTxPin: { control: 'slider', min: 0, max: MAX_PIN_NUMBER, step: 1 },
    busyPin: { control: 'slider', min: 0, max: MAX_PIN_NUMBER, step: 1 },
    track: { control: 'slider', min: 1, max: 3000, step: 1 },
    volume: { control: 'slider', min: 0, max: 1, step: 0.01 },
    audioOutput: { control: 'select', options: ['Speaker', 'Line Out'] },
  },
  DarlingtonDriverOutput: Object.fromEntries(darlingtonPinKeys().map((key) => [key, {
    control: 'slider' as const, min: 0, max: MAX_PIN_NUMBER, step: 1,
  }])),
  PwmDriverOutput: {
    i2cAddress: { control: 'select', options: pwmDriverAddressOptions(PCA9685_PART_ID) },
    pwmHz: { control: 'slider', ...requireDefaultSpec(pwmDriverHzRange(PCA9685_PART_ID), 'PWM driver range'), step: 1 },
    sdaPin: { control: 'slider', min: 0, max: MAX_PIN_NUMBER, step: 1 },
    sclPin: { control: 'slider', min: 0, max: MAX_PIN_NUMBER, step: 1 },
  },
  PowerMonitorInput: {
    i2cAddress: { control: 'select', options: powerMonitorAddressOptions(DEFAULT_POWER_MONITOR_PART_ID) },
    overcurrentAmps: { control: 'slider', min: 0.1, max: 20, step: 0.1 },
    sdaPin: { control: 'slider', min: 0, max: MAX_PIN_NUMBER, step: 1 },
    sclPin: { control: 'slider', min: 0, max: MAX_PIN_NUMBER, step: 1 },
  },
  EncoderInput: {
    pinA: { control: 'slider', min: 0, max: MAX_PIN_NUMBER, step: 1 },
    pinB: { control: 'slider', min: 0, max: MAX_PIN_NUMBER, step: 1 },
    pinSW: { control: 'slider', min: 0, max: MAX_PIN_NUMBER, step: 1 },
    levelStart: { control: 'slider', min: 0, max: 1, step: 0.01 },
    levelClicks: { control: 'slider', min: 1, max: ENCODER_LEVEL_MAX_CLICKS, step: 1, entry: 'number' },
  },
  CrossfadeCycle: {
    fade: { control: 'slider', min: 0, max: 20, step: 0.1 },
  },
  // The I2S decoder's 0–21 volume steps, typed in the part's hardware panel.
  Amplifier: { maxVolume: { control: 'slider', min: 0, max: DECODER_MAX_VOLUME, step: 1, entry: 'number' } },
  PowerSupply: {
    voltage: { control: 'slider', min: POWER_SUPPLY_VOLTAGE.min, max: POWER_SUPPLY_VOLTAGE.max, step: POWER_SUPPLY_VOLTAGE.step },
    ratedCurrentA: { control: 'slider', min: POWER_SUPPLY_CURRENT_A.min, max: POWER_SUPPLY_CURRENT_A.max, step: POWER_SUPPLY_CURRENT_A.step },
  },
  PowerConverter: {
    sourceVoltage: { control: 'slider', min: 5, max: 48, step: 0.5 },
  },
  BatteryPack: {
    series: { control: 'slider', min: 1, max: 8, step: 1 },
    parallel: { control: 'slider', min: 1, max: 20, step: 1 },
  },
  PdTriggerSource: {
    requestedVoltage: { control: 'select', options: pdTriggerVoltageOptions(PD_TRIGGER_PART_ID) },
  },
  EthernetModule: {
    sckPin:   { control: 'slider', min: 0, max: MAX_PIN_NUMBER, step: 1 },
    mosiPin:  { control: 'slider', min: 0, max: MAX_PIN_NUMBER, step: 1 },
    misoPin:  { control: 'slider', min: 0, max: MAX_PIN_NUMBER, step: 1 },
    csPin:    { control: 'slider', min: 0, max: MAX_PIN_NUMBER, step: 1 },
    intPin:   { control: 'slider', min: 0, max: MAX_PIN_NUMBER, step: 1 },
    resetPin: { control: 'slider', min: 0, max: MAX_PIN_NUMBER, step: 1 },
  },
  SDCard: {
    sdCsPin:   { control: 'slider', min: 0, max: MAX_PIN_NUMBER, step: 1 },
    sdSckPin:  { control: 'slider', min: 0, max: MAX_PIN_NUMBER, step: 1 },
    sdMisoPin: { control: 'slider', min: 0, max: MAX_PIN_NUMBER, step: 1 },
    sdMosiPin: { control: 'slider', min: 0, max: MAX_PIN_NUMBER, step: 1 },
  },
  // MIDI note/CC numbers are conventionally 0–127; MidiInputBody shows the
  // note name (e.g. "60 → C4") alongside the raw number.
  MidiInput: {
    note: { control: 'slider', min: 0, max: 127, step: 1 },
    cc:   { control: 'slider', min: 0, max: 127, step: 1 },
    midiSource: { control: 'select', options: [...MIDI_SOURCES] },
    channel: { control: 'slider', min: 0, max: 16, step: 1 },
  },
  FrameFeedback: {
    // Turned again every frame the echo comes round, so a few degrees is a
    // slow swirl and anything past ~10° smears into a blur.
    angle:     { control: 'slider', min: -45, max: 45, step: 0.5 },
    blendMode: { control: 'select', options: FEEDBACK_BLEND_MODES },
    offsetX:   { control: 'slider', min: -16, max: 16, step: 0.5 },
    offsetY:   { control: 'slider', min: -16, max: 16, step: 0.5 },
    scale:     { control: 'slider', min: 0.25, max: 4, step: 0.05 },
  },
  FrameWarp: {
    strength: { control: 'slider', min: 0, max: 8, step: 0.1 },
    motion:   { control: 'select', options: WARP_MOTIONS },
    // Cycles a second; negative runs the motion backwards.
    motionSpeed: { control: 'slider', min: -2, max: 2, step: 0.01 },
    edgeMode: { control: 'select', options: ['clamp', 'wrap', 'black'] },
    sampling: { control: 'select', options: ['bilinear', 'nearest'] },
  },
  FieldTransform: {
    strength: { control: 'slider', min: FIELD_STRENGTH.min, max: FIELD_STRENGTH.max, step: 0.1 },
    angle: { control: 'slider', min: -180, max: 180, step: 1 },
    spin: { control: 'slider', min: -360, max: 360, step: 1 },
    zoom: { control: 'slider', min: FIELD_ZOOM.min, max: FIELD_ZOOM.max, step: 0.05 },
    tilesX: { control: 'slider', min: FIELD_TILES.min, max: FIELD_TILES.max, step: 1 },
    tilesY: { control: 'slider', min: FIELD_TILES.min, max: FIELD_TILES.max, step: 1 },
    edgeMode: { control: 'select', options: [...FIELD_EDGE_MODES] },
    sampling: { control: 'select', options: ['bilinear', 'nearest'] },
  },
  FieldSymmetry: {
    group: { control: 'select', options: [...WALLPAPER_GROUPS], labels: WALLPAPER_GROUP_LABELS },
    cells: { control: 'slider', min: 0.5, max: 8, step: 0.1 },
    rotation: { control: 'slider', min: -180, max: 180, step: 1 },
    spin: { control: 'slider', min: -360, max: 360, step: 5 },
    offsetX: { control: 'slider', min: -8, max: 8, step: 0.1 },
    offsetY: { control: 'slider', min: -8, max: 8, step: 0.1 },
  },
  TileSymmetry: {
    group: { control: 'select', options: [...WALLPAPER_GROUPS], labels: WALLPAPER_GROUP_LABELS },
    cells: { control: 'slider', min: 0.5, max: 8, step: 0.1 },
    rotation: { control: 'slider', min: -180, max: 180, step: 1 },
    spin: { control: 'slider', min: -360, max: 360, step: 5 },
    offsetX: { control: 'slider', min: -8, max: 8, step: 0.1 },
    offsetY: { control: 'slider', min: -8, max: 8, step: 0.1 },
  },
  Shape: {
    units:     POSITION_UNITS_META,
    cx:        N01,
    cy:        N01,
    // Half-height in pixels on a 16-pixel matrix (circumradius for a
    // polygon); Scale with matrix grows it with the matrix.
    size:      { control: 'slider', min: 0.5, max: 32, step: 0.5 },
    shape:     { control: 'select', options: [...SHAPE_KINDS] },
    aspect:    { control: 'slider', min: 0.25, max: 4, step: 0.05 },
    // Fractional sides morph the polygon between vertex counts.
    sides:     { control: 'slider', min: 3, max: 10, step: 0.1 },
    rotation:  { control: 'slider', min: -180, max: 180, step: 1 },
    thickness: { control: 'slider', min: 0, max: 6, step: 0.1 },
  },
  // B Value stands in for a field, so it is clamped to 0–1 in preview and
  // firmware; a bare number field took 2 and silently drew 1.
  FieldMath: { value: N01 },
  FieldLevels: {
    low: N01,
    high: N01,
    steps: { control: 'slider', min: 1, max: 16, step: 1 },
  },
  FieldToFrame: {
    low: N01,
    high: N01,
  },
  FrameToField: {
    conversion: { control: 'select', options: [...FRAME_TO_FIELD_CONVERSIONS] },
  },
  GradientField: {
    gradientType: { control: 'select', options: [...GRADIENT_TYPES] },
    cx: N01,
    cy: N01,
    offset: { control: 'slider', min: -1, max: 1, step: 0.01 },
    speed: N01,
    repeat: { control: 'slider', min: GRADIENT_REPEAT.min, max: GRADIENT_REPEAT.max, step: 1 },
  },
  FieldBlur: { radius: { control: 'slider', min: BLUR_RADIUS.min, max: BLUR_RADIUS.max, step: 1 } },
  ShapeField: {
    shape: { control: 'select', options: [...SHAPE_FIELD_KINDS] },
    fieldMode: { control: 'select', options: ['fill', 'distance', 'falloff'] },
    cx: N01,
    cy: N01,
    size: { control: 'slider', min: 0.01, max: 1, step: 0.01 },
    rotation: { control: 'slider', min: -180, max: 180, step: 1 },
    spin: { control: 'slider', min: -360, max: 360, step: 5 },
    sides: { control: 'slider', min: 3, max: 10, step: 0.1 },
    aspect: { control: 'slider', min: 0.25, max: 4, step: 0.05 },
    petals: { control: 'slider', min: 1, max: 12, step: 1 },
    symmetry: { control: 'slider', min: 1, max: 20, step: 1 },
    n1: { control: 'slider', min: 0.05, max: 5, step: 0.05 },
    n2: { control: 'slider', min: 0.05, max: 5, step: 0.05 },
    n3: { control: 'slider', min: 0.05, max: 5, step: 0.05 },
    a: { control: 'slider', min: 0.2, max: 3, step: 0.05 },
    b: { control: 'slider', min: 0.2, max: 3, step: 0.05 },
    softness: N01,
    range: { control: 'slider', min: 0.01, max: 2, step: 0.01 },
  },
  SliceTiling: {
    lattice: { control: 'select', options: ['hex', 'square', 'triangle'] },
    depth: { control: 'slider', min: 1, max: 3, step: 1 },
    symmetry: { control: 'select', options: ['rotational', 'dihedral'] },
    preset: { control: 'select', options: [...SLICE_PRESET_NAMES, 'custom'] },
    cells: { control: 'slider', min: 0.5, max: 8, step: 0.1 },
    rotation: { control: 'slider', min: -180, max: 180, step: 1 },
    spin: { control: 'slider', min: -360, max: 360, step: 5 },
    warp: { control: 'slider', min: -1, max: 1, step: 0.01 },
    morph: N01,
    edge: { control: 'slider', min: 0, max: 0.5, step: 0.01 },
    seed: { control: 'slider', min: 0, max: 9999, step: 1 },
  },
  // No slider for the ends, so Pixels take an expression such as max_x;
  // `propertyMetaFor` draws 0–1 as a slider.
  Line: { units: POSITION_UNITS_META, thickness: { control: 'slider', min: 0.5, max: 6, step: 0.1 } },
  // A fraction of half the shorter side (a strip's length): past 1 the point
  // leaves the canvas.
  Path: {
    scale: { control: 'slider', min: 0.1, max: 1, step: 0.01 },
    speed: { control: 'slider', min: -FOURIER_SPEED_MAX, max: FOURIER_SPEED_MAX, step: 0.01 },
  },
  FourierEpicycles: {
    outline: { control: 'select', options: [...FOURIER_OUTLINES] },
    maxHarmonics: { control: 'slider', min: FOURIER_MAX_HARMONICS_MIN, max: FOURIER_MAX_HARMONICS_MAX, step: 1 },
    harmonics: { control: 'slider', min: 1, max: FOURIER_MAX_HARMONICS_MAX, step: 0.1 },
    speed: { control: 'slider', min: -FOURIER_SPEED_MAX, max: FOURIER_SPEED_MAX, step: 0.01 },
    scale: { control: 'slider', min: FOURIER_SCALE_MIN, max: 1, step: 0.01 },
    thickness: { control: 'slider', min: FOURIER_THICKNESS_MIN, max: FOURIER_THICKNESS_MAX, step: 0.05 },
    persistence: { control: 'slider', min: 0, max: 1, step: 0.01 },
  },
  PaletteBank: {
    blend: { control: 'slider', min: 0, max: PALETTE_BANK_BLEND_MAX, step: 1 },
    // A position in the bank; past the end it wraps, as Next does.
    select: { control: 'slider', min: 0, max: 15, step: 1 },
  },
  Truchet: {
    lattice: { control: 'select', options: [...TRUCHET_LATTICES] },
    motif: { control: 'select', options: [...TRUCHET_MOTIFS] },
    cells: { control: 'slider', min: 0.5, max: 8, step: 0.1 },
    lineWidth: { control: 'slider', min: 0, max: 0.5, step: 0.01 },
    scroll: { control: 'slider', min: -8, max: 8, step: 0.05 },
    rotation: { control: 'slider', min: -180, max: 180, step: 1 },
    seed: { control: 'slider', min: 0, max: 9999, step: 1 },
  },
  Wireframe3D: {
    model:      { control: 'select', options: WIREFRAME_MODEL_OPTIONS },
    spinX:      { control: 'slider', min: -180, max: 180, step: 1 },
    spinY:      { control: 'slider', min: -180, max: 180, step: 1 },
    spinZ:      { control: 'slider', min: -180, max: 180, step: 1 },
    scale:      { control: 'slider', min: 0.2, max: 2, step: 0.05 },
    projection: { control: 'select', options: ['orthographic', 'perspective'] },
    perspectiveStrength: N01,
  },
  GameOfLife:        { speed: { control: 'slider', min: 1, max: 30,  step: 1 }, seed: { control: 'slider', min: 0, max: 9999, step: 1 } },
  ReactionDiffusion: {
    rdPreset: { control: 'select', options: [...REACTION_DIFFUSION_PRESETS] },
    steps: { control: 'slider', min: 1, max: REACTION_DIFFUSION_MAX_STEPS, step: 1 },
    seed: { control: 'slider', min: 0, max: 9999, step: 1 },
  },
  // The Music Player and the Pattern Slideshow share their timing controls
  // outright, so a hand that knows one knows the other. A hold of 0 s would
  // chain transitions back to back; both resolvers floor it at 1 s.
  PatternMaster: {
    volume: N01,
    musicSource: { control: 'select', options: MUSIC_PLAYER_SOURCES },
    order: { control: 'select', options: PATTERN_SLIDESHOW_ORDERS },
    minTime: { control: 'slider', min: 1, max: 300, step: 1, scale: 'log' },
    maxTime: { control: 'slider', min: 1, max: 300, step: 1, scale: 'log' },
    transitionSec: { control: 'slider', min: 0, max: 10, step: 0.1 },
    seed: { control: 'slider', min: 0, max: 9999, step: 1 },
  },
  PatternSlideshow: {
    order: { control: 'select', options: PATTERN_SLIDESHOW_ORDERS },
    interval: { control: 'slider', min: 1, max: 300, step: 1 },
    minTime: { control: 'slider', min: 1, max: 300, step: 1, scale: 'log' },
    maxTime: { control: 'slider', min: 1, max: 300, step: 1, scale: 'log' },
    transitionSec: { control: 'slider', min: 0, max: 10, step: 0.1 },
    seed: { control: 'slider', min: 0, max: 9999, step: 1 },
  },
  ControlMap: {
    debounceMs: { control: 'slider', min: 0, max: 250, step: 5 },
    volumeStep: { control: 'slider', min: 0.01, max: 0.25, step: 0.01 },
    brightnessStep: { control: 'slider', min: 0.01, max: 0.25, step: 0.01 },
    repeatDelayMs: { control: 'slider', min: 0, max: 1000, step: 25 },
    repeatIntervalMs: { control: 'slider', min: 25, max: 500, step: 5 },
  },
  PlayerParticles: {
    style: { control: 'select', options: PARTICLE_STYLES },
    intensity: { control: 'slider', min: 0, max: 1, step: 0.01 },
    volleyBursts: { control: 'slider', min: 1, max: PARTICLE_VOLLEY_BURSTS_MAX, step: 1 },
    restSec: { control: 'slider', min: 0, max: PARTICLE_REST_SEC_MAX, step: 0.5 },
    energyGate: { control: 'slider', min: 0, max: 1, step: 0.01 },
  },
  FluidSim: {
    inject: N01, injectX: N01, injectY: N01, viscosity: N01, diffusion: N01, buoyancy: N01,
    dissipation: { control: 'slider', min: 0, max: 0.2, step: 0.001 },
    quality: { control: 'slider', min: FLUID_ITERATIONS_MIN, max: FLUID_ITERATIONS_MAX, step: 1 },
  },
  FractalField: {
    fractalType: { control: 'select', options: [...FRACTAL_TYPES] },
    cRe: { control: 'slider', min: -2, max: 2, step: 0.001 },
    cIm: { control: 'slider', min: -2, max: 2, step: 0.001 },
    depth: { control: 'slider', min: FRACTAL_DEPTH_MIN, max: FRACTAL_DEPTH_MAX, step: 0.01 },
    centerX: { control: 'slider', min: -2, max: 2, step: 0.001 },
    centerY: { control: 'slider', min: -2, max: 2, step: 0.001 },
    rotation: { control: 'slider', min: -180, max: 180, step: 1 },
    iterations: { control: 'slider', min: FRACTAL_ITERATIONS_MIN, max: FRACTAL_ITERATIONS_MAX, step: 1 },
  },
  SDVideo: {
    speed: { control: 'slider', min: 0, max: SDV_MAX_SPEED, step: 0.05 },
  },
  Gauge: {
    gaugeStyle: { control: 'select', options: [...GAUGE_STYLES] },
    direction: { control: 'select', options: [...GAUGE_DIRECTIONS] },
    value: N01,
    segments: { control: 'slider', min: 0, max: GAUGE_SEGMENTS_MAX, step: 1 },
    peakHold: { control: 'slider', min: 0, max: 10, step: 0.1 },
    thickness: N01,
    arcStart: { control: 'slider', min: 0, max: 359, step: 1 },
    arcSweep: { control: 'slider', min: 10, max: 360, step: 1 },
    ringLeds: { control: 'slider', min: RING_TRACK_MIN, max: RING_TRACK_MAX, step: 1, entry: 'number' },
  },
  Automaton: {
    automatonType: { control: 'select', options: [...AUTOMATON_TYPES] },
    rule: { control: 'slider', min: 0, max: 255, step: 1 },
    states: { control: 'slider', min: CYCLIC_STATES_MIN, max: CYCLIC_STATES_MAX, step: 1 },
    threshold: { control: 'slider', min: CYCLIC_THRESHOLD_MIN, max: CYCLIC_THRESHOLD_MAX, step: 1 },
    spawn: N01,
    speed: { control: 'slider', min: AUTOMATON_SPEED_MIN, max: AUTOMATON_SPEED_MAX, step: 1 },
    seed: { control: 'slider', min: 0, max: 9999, step: 1 },
  },
  WaveSim: {
    speed:   { control: 'slider', min: 1, max: 12,    step: 1 },
    damping: { control: 'slider', min: 0.8, max: 0.999, step: 0.001 },
    impulse: { control: 'slider', min: 0.1, max: 1,   step: 0.01 },
  },
  TuringField: {
    speed: { control: 'slider', min: 1, max: TURING_ITERATIONS_MAX, step: 1 },
    stepSize: { control: 'slider', min: TURING_STEP_MIN, max: TURING_STEP_MAX, step: 0.01 },
    scales: { control: 'slider', min: TURING_SCALES_MIN, max: TURING_SCALES_MAX, step: 1 },
    baseRadius: { control: 'slider', min: TURING_BASE_RADIUS_MIN, max: TURING_BASE_RADIUS_MAX, step: 0.5 },
    seed: { control: 'slider', min: 0, max: 9999, step: 1 },
  },
  FieldNoise: {
    noiseType: { control: 'select', options: [...FIELD_NOISE_TYPES] },
    speed: N01,
    scale: N01,
    seed: { control: 'slider', min: 0, max: 9999, step: 1 },
    noiseShape: { control: 'select', options: [...NOISE_SHAPES] },
    worleyMode: { control: 'select', options: [...WORLEY_MODES] },
    contrast: { control: 'slider', min: NOISE_CONTRAST.min, max: NOISE_CONTRAST.max, step: 0.05 },
  },
  GeometryField: {
    speed: N01,
    // fibonacciSpiral (turns reuses the shared 1–6 `turns` slider below)
    tightness: { control: 'slider', min: 0.02, max: 0.5, step: 0.01 },
    bandWidth: { control: 'slider', min: 0.02, max: 0.6, step: 0.01 },
    // goldenTiling
    density: { control: 'slider', min: 2, max: 40, step: 1 },
    phase:   { control: 'slider', min: 0, max: 1, step: 0.01 },
    // lissajousField
    freqA: { control: 'slider', min: 1, max: 8, step: 1 },
    freqB: { control: 'slider', min: 1, max: 8, step: 1 },
    thickness: { control: 'slider', min: 0.02, max: 0.3, step: 0.01 },
  },
  Image: {
    fit:       { control: 'select', options: ['stretch', 'contain', 'cover', 'original'] },
    sampling:  { control: 'select', options: ['nearest', 'smooth'] },
    positionX: { control: 'slider', min: 0, max: 1, step: 0.01 },
    positionY: { control: 'slider', min: 0, max: 1, step: 0.01 },
    rotation:  { control: 'select', options: ['0', '90', '180', '270'] },
    zoom:      { control: 'slider', min: 1, max: 8, step: 0.1 },
    cropX:     { control: 'slider', min: 0, max: 1, step: 0.01 },
    cropY:     { control: 'slider', min: 0, max: 1, step: 0.01 },
    saturation:{ control: 'slider', min: 0, max: 2, step: 0.01 },
    contrast:  { control: 'slider', min: 0, max: 2, step: 0.01 },
    gamma:     { control: 'slider', min: 1, max: 3.5, step: 0.1 },
    paletteLevels: { control: 'select', options: ['full', '2', '4', '8', '16', '32'] },
    dithering: { control: 'select', options: ['none', 'ordered2x2', 'ordered4x4'] },
    // Animation-only (disabled for a still image via isPropertyEnabled).
    playbackRate: { control: 'slider', min: 0.25, max: 4, step: 0.05 },
  },
  TempoClock: {
    bpm:         { control: 'slider', min: 40, max: 220, step: 1 },
    beatsPerBar: { control: 'slider', min: 1, max: 16, step: 1 },
    subdivision: { control: 'slider', min: 1, max: 8, step: 1 },
  },
  Fire: {
    direction:   { control: 'select', options: [...FIRE_DIRECTIONS] },
    fireStyle:   { control: 'select', options: [...FIRE_STYLES] },
    intensity:   N01,
    // Whole steps: the kernel is 1, 3 or 5 cells wide on both sides.
    turbulence:  { control: 'slider', min: 0, max: 2, step: 1 },
    seed:        { control: 'slider', min: 0, max: 9999, step: 1 },
  },
  Zones: {
    aX: N01, aY: N01, aW: N01, aH: N01,
    bX: N01, bY: N01, bW: N01, bH: N01,
    cX: N01, cY: N01, cW: N01, cH: N01,
    dX: N01, dY: N01, dW: N01, dH: N01,
  },
}
