import { CHIPSET_OPTIONS, RGBW_CHIPSET, RGBW_MODE_OPTIONS } from './output/chipsetOptions'
import { ledPropertyLocked } from './output/ledProduct'
import type { NodeDefinition, NodePort } from '../types'
import { asSlideshowOrder, AUTO_CHANGE_TIMING, changedOnlyByControls } from './patterns/patternSlideshow'
import { INPUT_DEFINITIONS, INPUT_DESCRIPTIONS } from '../nodes/input/definitions'
import { AUDIO_DEFINITIONS, AUDIO_DESCRIPTIONS } from '../nodes/audio/definitions'
import { SIGNAL_DEFINITIONS, SIGNAL_DESCRIPTIONS } from '../nodes/signal/definitions'
import { MATH_DEFINITIONS, MATH_DESCRIPTIONS } from '../nodes/math/definitions'
import { COLOR_DEFINITIONS, COLOR_DESCRIPTIONS } from '../nodes/color/definitions'
import { SHAPES_DEFINITIONS, SHAPES_DESCRIPTIONS } from '../nodes/shapes/definitions'
import { GENERATIVE_DEFINITIONS, GENERATIVE_DESCRIPTIONS } from '../nodes/generative/definitions'
import { SIMULATIONS_DEFINITIONS, SIMULATIONS_DESCRIPTIONS } from '../nodes/simulations/definitions'
import { AUDIO_REACTIVE_DEFINITIONS, AUDIO_REACTIVE_DESCRIPTIONS } from '../nodes/audioReactive/definitions'
import { CODE_DEFINITIONS, CODE_DESCRIPTIONS } from '../nodes/code/definitions'
import { FIELD_DEFINITIONS, FIELD_DESCRIPTIONS } from '../nodes/field/definitions'
import { COMPOSITE_DEFINITIONS, COMPOSITE_DESCRIPTIONS } from '../nodes/composite/definitions'
import { SHOW_DEFINITIONS, SHOW_DESCRIPTIONS } from '../nodes/show/definitions'
import { OUTPUT_DEFINITIONS, OUTPUT_DESCRIPTIONS } from '../nodes/output/definitions'
import { HARDWARE_DEFINITIONS, HARDWARE_DESCRIPTIONS } from '../nodes/hardware/definitions'
import { GRAPH_DEFINITIONS, GRAPH_DESCRIPTIONS } from '../nodes/graph/definitions'
import { evaluateScalarExpression } from '../nodes/shared/scalarExpression'
import { MAX_PIN_NUMBER, NO_PIN, type GpioCapability } from '../build/boards/boardGpio'
import { touchButtonTransport } from './peripherals/touchButton'
import { dataRateOptionsMhz } from '../build/ledDrivers'
import { ledRailOptionsVolts } from '../build/power/ledRail'
import { pwmLoadType, pwmStripSettings } from './peripherals/pwmLedLoad'
import { ledOutputSupplyVolts } from '../build/controllerSettings'
import { isPartPinRef, usesOffBoardI2cBus } from '../build/parts/partReferences'
import { gpioExpanderAddressOptions } from './peripherals/gpioExpander'
import { adcExpanderAddressOptions } from './peripherals/adcExpander'
import { i2cMultiplexerAddressOptions } from './peripherals/i2cMultiplexer'
import {
  DMX_FIXTURE_COUNT_PROPERTY,
  DMX_FIXTURE_NODE_TYPE,
  DMX_FIXTURE_PART_PROPERTY,
  DMX_FIXTURE_TARGET_PROPERTY,
  dmxFixturePartId,
  dmxFixturePartIds,
  dmxFixtureSendMode,
} from './peripherals/dmxFixture'
import { COMPARE_LABELS } from '../nodes/math/compare'
import { segmentControllerFor, segmentControllerIsI2c } from './displays/segmentDisplay'
import { partById, partPinLabelForProperty } from '../build/parts/partCatalogue'
import { ANALOG_SENSOR_NODE_TYPE } from './peripherals/analogSensor'
import { DIGITAL_SENSOR_NODE_TYPE, digitalSensorUsesPullup } from './peripherals/digitalSensor'
import {
  OLED_TRANSPORT_PINS,
  oledControllerFor,
  oledTransportFor,
  type OledController,
  type OledTransport,
} from './displays/oledSurface'
import {
  tftControllerForPanel, tftTransportFor, TFT_TRANSPORT_PINS, PARALLEL_TOUCH_ANALOG_PIN_KEYS,
  type TftController,
} from './displays/tftSurface'
import { colorTrailsPropertyEnabled } from '../nodes/audioReactive/colorTrails'
import { mirrorGlows } from '../nodes/composite/mirror'
import { BOID_PALETTE_MODES } from '../nodes/simulations/limits'
import { isKnownTimeZone } from './peripherals/timeZones'
import { isLinearForm, LED_OUTPUT_FORM_LABELS, outputForm } from './output/ledOutputForm'
import { matrixWiringApplies } from './output/xyLayout'
import { usesNetwork, usesPositions } from './output/stringPositions'
import { dataLinkLabel, dataLinkPartId, dataLinkPartIds } from './peripherals/pixelDataExtender'
import { levelShifterPartIds } from './peripherals/levelShifter'
import { relayChannelPropertyEnabled, relayMaxPinKeys } from './peripherals/relayModule'
import {
  ALL_POWER_SWITCH_CHANNELS,
  PROTECTED_SWITCH_I2C_PIN_KEYS,
  PROTECTED_SWITCH_INPUT_PIN_KEYS,
  powerSwitchPropertyEnabled,
  protectedSwitchLimitBoundsA,
} from './peripherals/powerSwitch'
import { PRESENCE_RX_PIN_KEY } from './peripherals/presenceSensor'
import { buzzerIsPassive } from './peripherals/buzzer'
import { darlingtonPinKeys } from './peripherals/darlingtonDriver'
import { pdTriggerVoltageOptions } from './peripherals/pdTrigger'
import { partIdOrDefault } from './peripherals/partSpec'
import { pwmDriverAddressOptions, pwmDriverHzRange } from './peripherals/pwmDriver'
import { powerMonitorAddressOptions } from './peripherals/powerMonitor'
import { hueUnits } from './palettes/hueMix'
import { ledSource } from './output/ledSource'
import { isPositionUnitKey, positionUnits } from '../nodes/shapes/positionUnits'
import { particleMode, particleModeUsesDecay, particleModeUsesRate } from '../nodes/simulations/particleModes'
import { reactionDiffusionPreset } from '../nodes/simulations/reactionDiffusionPresets'
import { lightSensorAddressOptions, lightSensorTransport } from './peripherals/lightSensor'
import { environmentAddressOptions, environmentTransport } from './peripherals/environmentSensor'
import { distanceSensorAddressOptions, distanceSensorTransport } from './peripherals/distanceSensor'
import { KEYPAD_MAX_COL_KEYS, KEYPAD_MAX_ROW_KEYS, keypadIsRowKey, keypadPinPropertyEnabled } from './peripherals/keypad'
import { touchPadAddressOptions, touchPadChip } from './peripherals/touchPad'
import { motionVectorAddressOptions } from './peripherals/motionVector'
import { frameTransformMode } from '../nodes/composite/frameTransform'
import { dmxUsesNetwork } from './peripherals/dmxTransceiver'
import { isBoardStaticAddressKey } from './peripherals/boardNetwork'
import { streamUsesNetwork } from '../nodes/output/frameStream'
import { encoderUsesPullup } from './peripherals/encoder'
import { SPI_CHIPSETS } from './chipsetOptions'
import { N01, PROPERTY_META, PROPERTY_META_OVERRIDES, type PropertyControl } from './propertyMetaTables'

export {
  PALETTES,
  ADDRESSABLE_CHIPSET_OPTIONS,
  SPI_CHIPSETS,
  CLOCKLESS_CHIPSET_OPTIONS,
  STEREO_VU_DATA_PIN_KEYS,
  STEREO_VU_CLOCK_PIN_KEYS,
  stereoVuPinKeys,
  HUB75_CHIPSET,
  COLOR_ORDER_OPTIONS,
  CORRECTION_OPTIONS,
  WHITE_POINT_OPTIONS,
} from './chipsetOptions'
export { PROPERTY_META, PROPERTY_META_OVERRIDES } from './propertyMetaTables'
export type { PropertyControl } from './propertyMetaTables'
export {
  PROPERTY_DESCRIPTIONS,
  FORMULA_LANG_HELP,
  SCALAR_FORMULA_LANG_HELP,
  PROPERTY_DESCRIPTIONS_OVERRIDES,
  propertyDescription,
} from './propertyDescriptions'
export { PROPERTY_LABELS, propertyLabel } from './propertyLabels'
export { PROPERTY_GROUPS, propertyGroupsFor } from './propertyGroups'
export type { PropertyGroup } from './propertyGroups'

export const NODE_LIBRARY: NodeDefinition[] = [
  ...INPUT_DEFINITIONS,
  ...AUDIO_DEFINITIONS,
  ...SIGNAL_DEFINITIONS,
  ...MATH_DEFINITIONS,
  ...COLOR_DEFINITIONS,
  ...SHAPES_DEFINITIONS,
  ...GENERATIVE_DEFINITIONS,
  ...SIMULATIONS_DEFINITIONS,
  ...AUDIO_REACTIVE_DEFINITIONS,
  ...CODE_DEFINITIONS,
  ...FIELD_DEFINITIONS,
  ...COMPOSITE_DEFINITIONS,
  ...SHOW_DEFINITIONS,
  ...OUTPUT_DEFINITIONS,
  ...HARDWARE_DEFINITIONS,
  ...GRAPH_DEFINITIONS,
]

// One-line descriptions shown as tooltips in the node shelf. Keyed by node
// `type`; a test enforces that every NODE_LIBRARY entry has one.
// Library defaults by node type (empty for programmatically minted types like
// Group/GroupInput). Lets the node renderer backfill properties that were
// added to the library *after* a node was saved, so old graphs surface new
// controls instead of hiding them until the node is recreated.
const DEFAULTS_BY_TYPE = new Map(NODE_LIBRARY.map((n) => [n.type, n.defaultProperties ?? {}]))

export function libraryDefaults(nodeType: string): Record<string, unknown> {
  return DEFAULTS_BY_TYPE.get(nodeType) ?? {}
}

/**
 * Palette producers whose value is *built*, not named.
 *
 * The browser carries one union — `Palette = string | RGB[]` in `ledColor.ts`,
 * a preset name or an ordered list of colours — and resolves it from the value
 * at runtime. Firmware has no runtime union at all: a builder emits its own
 * `pal_<id>` CRGBPalette16 in its emit case, while a selector resolves to a
 * shared `paldef_<name>` preset constant, and which of the two a wire is comes
 * from the *source node*, decided once at generation time.
 *
 * So the two sides model the same fact differently, and the firmware side has
 * to be told which producers build. It was told twice, by hand, in
 * `cppGenerator`'s `paletteExpr` and again in `validateGraph`'s RAM estimate —
 * a fifth palette node joining one list and not the other would emit the right
 * table and price the wrong memory, or reference `pal_<id>` and price nothing.
 *
 * Derived instead, from the one thing that already distinguishes them: a
 * selector *names* a preset, so it carries a `palette` property; a builder
 * makes one out of its inputs and carries none. A new palette node is
 * classified by what it is rather than by being remembered.
 */
export const PALETTE_BUILDER_NODE_TYPES: ReadonlySet<string> = new Set(
  NODE_LIBRARY
    .filter((def) => def.outputs.some((port) => port.dataType === 'palette')
      && (def.defaultProperties ?? {}).palette === undefined)
    .map((def) => def.type),
)

export function isPaletteBuilderNodeType(nodeType: string): boolean {
  return PALETTE_BUILDER_NODE_TYPES.has(nodeType)
}

export const NODE_DESCRIPTIONS: Record<string, string> = {
  ...INPUT_DESCRIPTIONS,
  ...AUDIO_DESCRIPTIONS,
  ...SIGNAL_DESCRIPTIONS,
  ...MATH_DESCRIPTIONS,
  ...COLOR_DESCRIPTIONS,
  ...SHAPES_DESCRIPTIONS,
  ...GENERATIVE_DESCRIPTIONS,
  ...SIMULATIONS_DESCRIPTIONS,
  ...AUDIO_REACTIVE_DESCRIPTIONS,
  ...CODE_DESCRIPTIONS,
  ...FIELD_DESCRIPTIONS,
  ...COMPOSITE_DESCRIPTIONS,
  ...SHOW_DESCRIPTIONS,
  ...OUTPUT_DESCRIPTIONS,
  ...HARDWARE_DESCRIPTIONS,
  ...GRAPH_DESCRIPTIONS,
  Display: 'A screen drawn widget by widget, owned by the TFT Display it was created for.',
}

// Single source of truth for category display order, labels, and accent colors.
// `color` is the literal hex used in canvas/SVG contexts (minimap, edges); the
// CSS var is used wherever theming should apply.
// Order here drives the sidebar grouping order, following the authoring
// pipeline: live inputs → audio analysis → control signals → value transforms
// → color → frame generators → fields → frame effects → the show pipeline →
// output. (`composite` keeps its historical id but displays as "Effects".)
// Category hues sweep the wheel in sidebar order at 24° per header (see the
// accent tokens in tokens.css, which these must match); interactive chrome
// has its own accent there.
export const CATEGORIES = [
  { id: 'input',     label: 'Inputs',       accentVar: '--accent-input',     color: '#c9ea47' },
  { id: 'audio',     label: 'Audio',        accentVar: '--accent-audio',     color: '#88ea47' },
  { id: 'signal',    label: 'Signals',      accentVar: '--accent-signal',    color: '#47ea47' },
  { id: 'math',      label: 'Math & Logic', accentVar: '--accent-math',      color: '#47ea88' },
  { id: 'color',     label: 'Color',        accentVar: '--accent-color',     color: '#47eac9' },
  { id: 'pattern',   label: 'Patterns',     accentVar: '--accent-pattern',   color: '#47c9ea' },
  { id: 'field',     label: 'Fields',       accentVar: '--accent-field',     color: '#4788ea' },
  { id: 'composite', label: 'Effects',      accentVar: '--accent-composite', color: '#4747ea' },
  { id: 'show',      label: 'Show',         accentVar: '--accent-show',      color: '#8847ea' },
  { id: 'output',    label: 'Output',       accentVar: '--accent-output',    color: '#c947ea' },
  // `note` keeps its historical id and displays as "Tools": canvas helpers
  // (Comment, Debug) that are never evaluated or emitted.
  { id: 'note',      label: 'Tools',        accentVar: '--accent-note',      color: '#ea47c9' },
] as const

// Ordered sub-headings shown inside a category's sidebar section. A category
// without an entry renders flat. Every node in a listed category should carry
// a `subcategory` matching one of these labels.
export const SUBCATEGORY_ORDER: Record<string, readonly string[]> = {
  math:    ['Math', 'Logic', 'Text'],
  color:   ['Colors', 'Palettes'],
  pattern: ['Shapes & Text', 'Media', 'Generative', 'Simulations', 'Audio-Reactive', 'Code'],
  // Effects by what they change: how layers combine, colour, where pixels
  // land, and what carries over from frame to frame (plus Blur 2D).
  composite: ['Layer', 'Color', 'Geometry', 'Trails & Blur'],
}

// Explicit workflow ordering for categories where the pipeline sequence
// matters more than the library's declaration order (fields compose toward
// Field → Frame; the show category reads top-to-bottom like the show flow).
const CATEGORY_NODE_ORDER: Record<string, readonly string[]> = {
  signal: ['TimeNode', 'Interval', 'Random', 'NoiseSignal', 'Envelope', 'Wave', 'TempoClock', 'Timer', 'ScheduleTrigger', 'DMXChannel'],
  field:  ['FieldFormula', 'GeometryField', 'FieldNoise', 'SliceTiling', 'Truchet', 'WaveSim', 'Automaton', 'FractalField', 'FluidSim', 'TuringField', 'GradientField', 'ShapeField', 'FrameToField', 'FieldMath', 'FieldLevels', 'FieldBlur', 'FieldTransform', 'FieldSymmetry', 'FieldToFrame'],
  show:   ['MusicLibrary', 'PatternCollection', 'PatternSetSwitch', 'TransitionPool', 'ControlMap', 'PlayerParticles', 'PatternMaster', 'PatternSlideshow', 'SongInfo', 'CrossfadeCycle', 'Transition', 'PerformanceGenerator', 'SDCard'],
}

/**
 * The nodes of one category in sidebar display order: grouped by subcategory
 * (per SUBCATEGORY_ORDER), then by CATEGORY_NODE_ORDER where defined, else by
 * library declaration order.
 */
export function categoryNodes(categoryId: string): NodeDefinition[] {
  const nodes = NODE_LIBRARY.filter((n) => n.category === categoryId)
  const subs = SUBCATEGORY_ORDER[categoryId]
  const explicit = CATEGORY_NODE_ORDER[categoryId]
  if (!subs && !explicit) return nodes
  const subIndex = (n: NodeDefinition) => {
    const i = subs?.indexOf(n.subcategory ?? '') ?? -1
    return i === -1 ? subs?.length ?? 0 : i
  }
  const nodeIndex = (n: NodeDefinition) => {
    const i = explicit?.indexOf(n.type) ?? -1
    return i === -1 ? explicit?.length ?? 0 : i
  }
  // Array.sort is stable, so untouched ties keep library order.
  return [...nodes].sort((a, b) => subIndex(a) - subIndex(b) || nodeIndex(a) - nodeIndex(b))
}

// The portless power and network parts. A category of their own so the Help
// reference files them as bench parts rather than as inputs, but not a
// sidebar section: they are added from the hardware view only, so it sits
// outside CATEGORIES and off the sidebar's hue wheel.
export const HARDWARE_CATEGORY = { id: 'hardware', label: 'Hardware', accentVar: '--accent-hardware', color: '#a8b4c4' } as const

/** id → literal hex (canvas/SVG: minimap nodes, edge strokes). */
export const CATEGORY_COLOR: Record<string, string> =
  Object.fromEntries([...CATEGORIES, HARDWARE_CATEGORY].map((c) => [c.id, c.color]))

/** id → CSS var reference (DOM styling: node accents, sidebar). */
export const CATEGORY_ACCENT_VAR: Record<string, string> =
  Object.fromEntries([...CATEGORIES, HARDWARE_CATEGORY].map((c) => [c.id, `var(${c.accentVar})`]))

// Port (handle) colour by declared data type. Compatibility is related but not
// identical: `float` and `bool` deliberately interconnect (see portsCompatible),
// while distinct colours keep analog controls and button events readable.
// Keyed by live port dataType — `nodeLibrary.test.ts` holds it to that. The
// `shows` and `sdcard` entries lived on here after SD Card and Performance
// Generator went portless, colouring handles that no longer exist.
export const PORT_COLORS: Record<string, string> = {
  float: '#9aa0a6',
  bool:  '#c6ff32',
  color: '#ffd24a',
  palette: '#ff5cf0',
  image: '#c6a0ff',
  frame: '#5ad1ff',
  field: '#f5c542',
  audio: '#00e0a4',
  dmx: '#6bf8ff',
  datetime: '#d8ff63',
  patternset: '#38a6ff',
  display: '#ffe066',
  transitionset: '#b388ff',
  playercontrols: '#ff8a65',
  playerparticles: '#ce93d8',
  string: '#ff7bb0',
  // The "Add control…" invitation: neutral, since it carries no signal.
  newcontrol: '#9aa0a6',
  // A part's link to a Debug node: carries no signal, only which part.
  debug: '#ff6b5a',
}

/**
 * Whether a library type is a sink: a node the graph feeds and nothing reads.
 * Ordinary sinks have inputs and no outputs; an output-category node with
 * inputs stays a terminal even when it publishes touch intent. Canvas tools
 * (the `note` category: Comment, Debug) never are, so a Debug node wired to a
 * part does not root that part into the preview or the sketch.
 *
 * One rule for the generator's terminals, the evaluator's hot set and the
 * board partition's sinks.
 */
export function isSinkDefinition(def: NodeDefinition): boolean {
  return def.category !== 'note'
    && def.inputs.length > 0
    && (def.outputs.length === 0 || def.category === 'output')
}

/** Colour for a port's data type (used to tint node handles). */
export function portColor(dataType: string): string {
  return PORT_COLORS[dataType] ?? '#9aa0a6'
}

/**
 * Whether an output of `srcType` may connect to an input of `dstType`.
 * `float`/`bool` interconvert; every other type must match exactly.
 *
 * `string` is deliberately in the "match exactly" group. A number and a flag
 * are the same quantity at two resolutions, so converting between them loses
 * nothing a user would miss; turning a float into text is a decision about
 * decimals, padding, and units, and an implicit conversion would make that
 * decision somewhere nobody can see or change it. `FormatNumber` exists so the
 * decision is a node on the canvas.
 */
export function portsCompatible(srcType: string, dstType: string): boolean {
  if (srcType === dstType) return true
  if ((srcType === 'bool' || srcType === 'float') && (dstType === 'bool' || dstType === 'float')) return true
  return false
}

/**
 * Number inputs that take an on/off wire: the values a maths node works on.
 * There 0 and 1 are the point (a toggle through Smooth is a fade). Any other
 * number is a setting, and "play for at least true seconds" means nothing.
 */
const ON_OFF_VALUE_INPUTS: Readonly<Record<string, readonly string[]>> = {
  Math: ['a', 'b'],
  Clamp: ['value'],
  MapRange: ['value'],
  Ease: ['t'],
  Function: ['x'],
  Expression: ['a', 'b'],
  Smooth: ['value'],
  SampleHold: ['value'],
  Switch: ['a', 'b'],
  Compare: ['a', 'b'],
  FormatNumber: ['value'],
  // Not a value, but a press here steps to the next audio source.
  Audio: ['select'],
}

/**
 * On/off inputs that act on a rising edge, so a level crossing halfway is a
 * press or a beat. Every other on/off input is a switch, which a number
 * drives through Compare, where the crossing point can be seen and set.
 */
const TRIGGER_INPUTS: ReadonlySet<string> = new Set([
  'beat', 'trigger', 'tap', 'sync', 'reset', 'reroll', 'increase', 'decrease',
  'next', 'previous', 'playPause', 'patternNext', 'patternPrevious',
  'volumeUp', 'volumeDown', 'brightnessUp', 'brightnessDown', 'ledToggle',
])

/**
 * Why a wire may not be dropped on an input, or null if it may.
 *
 * Narrower than `portsCompatible`, which still says what the engines can run:
 * a wire already in a saved project keeps loading and working. This rule is
 * for making one, so every gesture that makes one asks it, and the input's
 * highlight while a wire is dragged asks it too.
 */
export function wireDropRefusal(
  srcType: string,
  targetNodeType: string,
  port: { id: string; dataType: string },
): string | null {
  if (!portsCompatible(srcType, port.dataType)) return `${srcType} cannot connect to ${port.dataType}.`
  if (srcType === 'bool' && port.dataType === 'float') {
    return ON_OFF_VALUE_INPUTS[targetNodeType]?.includes(port.id)
      ? null
      : 'An on/off wire cannot set a number.'
  }
  if (srcType === 'float' && port.dataType === 'bool') {
    // A group publishes its inputs under ids of its own, so what one does
    // inside is not known here.
    const triggers = TRIGGER_INPUTS.has(port.id) || targetNodeType === 'Group'
      || (targetNodeType === 'Trigger' && (port.id === 'on' || port.id === 'off'))
    return triggers ? null : 'A number cannot flip a switch. Put a Compare node between them.'
  }
  return null
}

/*
 * A float wired into a bool port reads true from this level up, in the
 * evaluator's `input` and in the firmware's bool and float reads of that port.
 * Any nonzero level used to count as true, so a Kick envelope wired to a
 * pattern's Beat fired on every frame its tail was above zero.
 */
export const FLOAT_TO_BOOL_THRESHOLD = 0.5

export function floatAsBool(value: number): boolean {
  return value >= FLOAT_TO_BOOL_THRESHOLD
}

// ── MatrixOutput hardware options ────────────────────────────────────────────
// Single source for the chipset/correction dropdowns AND the codegen's
// sanitisation (chipset strings are interpolated into C++ template args, so
// cppGenerator only emits values from these lists). 'SK6812-RGBW' is the one
// non-literal entry: codegen maps it to `SK6812` + `.setRgbw(...)` in the
// output's RGBW mode (RGBW_MODE_OPTIONS).
export { CHIPSET_OPTIONS, RGBW_MODE_OPTIONS }

/*
 * Colour channels are 0-255 bytes, but the property names that carry them
 * collide: `b` is a blue channel on Solid Color and a superformula operand on
 * Shape Field, so a global `b` slider would put a 0-255 range on a knob whose
 * domain is nothing of the sort. They are therefore derived per node type from
 * the one fact that distinguishes them — a colour triple is *complete*. A node
 * declaring all of r/g/b (or all of rA/gA/bA, or rB/gB/bB) means the channels;
 * a node declaring `a` and `b` alone means two operands.
 *
 * Deriving it rather than listing the fourteen node types is what keeps a
 * colour node added later from silently falling back to the 0-1 guess that
 * `adoptedControlRange` uses when nothing declares a range — which is what a
 * dropped wire would otherwise mint its slider from.
 */
const COLOR_CHANNEL_TRIPLES = [['r', 'g', 'b'], ['rA', 'gA', 'bA'], ['rB', 'gB', 'bB']] as const

const COLOR_CHANNEL_CONTROL: PropertyControl = { control: 'slider', min: 0, max: 255, step: 1 }

const DERIVED_COLOR_CHANNEL_META: Record<string, Record<string, PropertyControl>> = (() => {
  const out: Record<string, Record<string, PropertyControl>> = {}
  for (const definition of NODE_LIBRARY) {
    const defaults = definition.defaultProperties ?? {}
    for (const triple of COLOR_CHANNEL_TRIPLES) {
      if (!triple.every((key) => key in defaults)) continue
      out[definition.type] ??= {}
      for (const key of triple) out[definition.type][key] = COLOR_CHANNEL_CONTROL
    }
  }
  return out
})()

/** Inline-editor control hint for a node's property, honouring per-node overrides. */
/**
 * Properties that exist for the app's own bookkeeping and never for a user.
 *
 * Declared here so a node can store what it needs without putting it on
 * someone's canvas. The inspector used to decide this with a chain of
 * `key !== 'this'` tests, which meant every new internal field was visible
 * until somebody noticed and added another link — `displayId`, a codegen
 * symbol stem, sat in the open that way.
 */
export const INTERNAL_PROPERTY_KEYS: ReadonlySet<string> = new Set([
  // The stem generated C++ identifiers are built from. Renaming it renames
  // symbols in the sketch and nothing a user can see.
  'displayId',
  // Which catalogue module this part is. Set when the part is taken off the
  // hardware shelf, which is also where a different module is chosen, so the
  // id itself is never something to type.
  'partId',
  // Which widgets read the panel's own source rather than a cable. Projected
  // from the screen design on every edit, never typed.
  'widgetSources',
  // The live items of a Web Remote's page, projected the same way.
  'phoneLive',
  // Which TFT Display a Touch node is the glass of. The two are one physical
  // module and are added together; the node says which panel in words.
  'panelId',
  // Which Board a part, LED output or network endpoint is attached to, chosen
  // on the bench by which board is active when it is added (an endpoint also
  // by its "Runs on" picker); absent means the primary.
  // See docs/design/multi-board.md.
  'boardId',
  // A Board's place in the clock sync: leader, follower or off. Kept
  // consistent across every Board by one store action, never set per board.
  'clockSync',
  // The board link's project id and radio channel, on the primary Board. The
  // id is generated with the first link and names the key in this browser's
  // credentials store; the channel is set in the board options.
  // See docs/design/multi-board.md#board-links.
  'linkId',
  'linkChannel',
  // The bench-only part a Debug node tests, set by "Debug this part"; the node
  // names the part in words.
  'targetPartId',
  // The LED output's retired dithering switch. FastLED 3.10.10 turns temporal
  // dithering off at the first show, so it changed nothing; v1 saves still
  // carry it (saveFormatBaseline.json).
  'dither',
])

export function isInternalProperty(key: string): boolean {
  return INTERNAL_PROPERTY_KEYS.has(key)
}

const GPIO_PIN_CONTROL: PropertyControl = { control: 'slider', min: 0, max: MAX_PIN_NUMBER, step: 1 }

export function propertyMeta(nodeType: string, key: string): PropertyControl | undefined {
  // A hand-written override still wins: the derived colour-channel range is a
  // default for the shape, not a claim about a node that states its own.
  // A GPIO pin falls back to the pin range so the canvas offers the board's
  // pin picker rather than a bare number field: the TFT panel's and the
  // amplifier's pins listed none of their own.
  return PROPERTY_META_OVERRIDES[nodeType]?.[key]
    ?? DERIVED_COLOR_CHANNEL_META[nodeType]?.[key]
    ?? PROPERTY_META[key]
    ?? (isGpioPinProperty(nodeType, key) ? GPIO_PIN_CONTROL : undefined)
}

/**
 * The control a property row draws on this particular node: `propertyMeta`,
 * with a slider's range narrowed where another property of the same node
 * changes what the number means (as `propertyOptions` narrows a select).
 * HSV → RGB's Hue runs to 255 when it is read on the 0–255 wheel.
 */
export function propertyMetaFor(
  nodeType: string,
  key: string,
  properties: Record<string, unknown>,
): PropertyControl | undefined {
  const meta = propertyMeta(nodeType, key)
  const partBounds = meta?.control === 'slider' ? PART_SLIDER_BOUNDS[nodeType]?.[key]?.(properties.partId) : undefined
  if (meta?.control === 'slider' && partBounds !== undefined) return partBounds === null ? undefined : { ...meta, ...partBounds }
  if (nodeType === 'HSVToRGB' && key === 'h' && meta?.control === 'slider' && hueUnits(properties.hueUnits) === 'bytes') {
    return { ...meta, max: 255 }
  }
  // A position is a 0–1 slider, or a free number in pixels: Line's ends, which
  // have no slider of their own, then also take an expression such as max_x.
  if (isPositionUnitKey(nodeType, key)) return positionUnits(properties.units) === 'pixels' ? undefined : N01
  return meta
}

/**
 * What a select option reads as in its dropdown. A bundled node's variant
 * select takes the header that variant gives the node (`BUNDLED_TITLES`),
 * less a "Name · " prefix every variant shares; other camelCase or
 * abbreviated ids take a written label, from the select's own `labels` or
 * the table below. Anything else reads as itself.
 */
export function selectOptionLabel(nodeType: string, key: string, option: string): string {
  // Accessory parts read as the part's own name; the empty link is ordinary wiring.
  if (nodeType === 'MatrixOutput' && key === 'dataLinkPartId') return option === '' ? 'Direct' : dataLinkLabel(option)
  if (nodeType === 'Board' && key === 'levelShifterPartId') return partById(option)?.label ?? option
  if (nodeType === DMX_FIXTURE_NODE_TYPE && key === DMX_FIXTURE_PART_PROPERTY) return option === '' ? 'Plain channels' : partById(option)?.label ?? option
  const bundled = BUNDLED_TITLES[nodeType]
  if (bundled?.prop === key && bundled.labels[option]) {
    const prefix = sharedTitlePrefix(nodeType)
    const label = bundled.labels[option]
    return prefix && label.startsWith(prefix) ? label.slice(prefix.length) : label
  }
  const meta = propertyMeta(nodeType, key)
  const written = meta?.control === 'select' ? meta.labels?.[option] : undefined
  return written ?? SELECT_OPTION_LABELS[nodeType]?.[key]?.[option] ?? SELECT_OPTION_LABELS['*'][key]?.[option] ?? option
}

/** The "Name · " every one of a bundled node's titles starts with, if any. */
function sharedTitlePrefix(nodeType: string): string {
  const labels = Object.values(BUNDLED_TITLES[nodeType]?.labels ?? {})
  const first = /^[^·]+ · /.exec(labels[0] ?? '')?.[0]
  return first && labels.every((label) => label.startsWith(first)) ? first : ''
}

/**
 * Written labels for select options whose ids are not words, by node type,
 * with '*' for a key that reads the same on every node carrying it.
 */
const SELECT_OPTION_LABELS: Record<string, Record<string, Record<string, string>>> = {
  // Saved as DS3231, the only clock chip when the save format was fixed; the module's part names the chip now.
  RTCInput: { timeSource: { DS3231: 'Clock module' } },
  '*': {
    mixMode: { rgb: 'RGB', hsvShort: 'Hue, short way', hsvLong: 'Hue, long way' },
  },
  HarmonyPalette: {
    harmony: {
      complementary: 'Complementary', analogous: 'Analogous', triadic: 'Triadic',
      splitComplementary: 'Split complementary', tetradic: 'Tetradic',
    },
  },
  Poline: {
    position: {
      linear: 'Linear', sinusoidal: 'Sinusoidal', quadratic: 'Quadratic', cubic: 'Cubic',
      arc: 'Arc', smoothStep: 'Smooth step', exponential: 'Exponential',
    },
  },
  HSVToRGB: {
    hueUnits: { degrees: 'Degrees (0–360)', bytes: '0–255 wheel' },
  },
  PaletteSampler: {
    ends: { wrap: 'Wrap', hold: 'Hold ends' },
  },
  PaletteSweep: {
    motion: { pingPong: 'Ping-pong', loop: 'Loop' },
    easing: { linear: 'Linear', inOutSine: 'Sine in/out', inOutQuad: 'Quad in/out', inOutCubic: 'Cubic in/out' },
  },
}

/**
 * Select choices a part-backed node reads from its own part (`partId`), by node
 * type and property. The static `PROPERTY_META` entry holds the type's default
 * part's list, for callers with no node in hand; a node's own list comes from
 * here, so a second part of the same type offers the addresses and voltages its
 * own block lists. An unknown part offers none.
 */
const PART_SELECT_OPTIONS: Record<string, Record<string, (partId: unknown) => readonly string[]>> = {
  LightInput: { i2cAddress: lightSensorAddressOptions },
  MotionVectorInput: { i2cAddress: motionVectorAddressOptions },
  TouchPadInput: { i2cAddress: touchPadAddressOptions },
  DistanceInput: { i2cAddress: distanceSensorAddressOptions },
  EnvironmentInput: { i2cAddress: environmentAddressOptions },
  PwmDriverOutput: { i2cAddress: pwmDriverAddressOptions },
  GpioExpander: { i2cAddress: gpioExpanderAddressOptions },
  AdcExpander: { i2cAddress: adcExpanderAddressOptions },
  I2cMultiplexer: { i2cAddress: i2cMultiplexerAddressOptions },
  PowerMonitorInput: { i2cAddress: powerMonitorAddressOptions },
  PdTriggerSource: { requestedVoltage: pdTriggerVoltageOptions },
}

/**
 * Slider bounds a part-backed node reads from its own part, by node type and
 * property. `null` means the part is unknown and the slider has no range.
 */
const PART_SLIDER_BOUNDS: Record<string, Record<string, (partId: unknown) => { min: number; max: number } | null>> = {
  PwmDriverOutput: { pwmHz: pwmDriverHzRange },
  PowerSwitchOutput: { currentLimitA: protectedSwitchLimitBoundsA },
}

/** Select choices that depend on another property of the same node. */
export function propertyOptions(
  nodeType: string,
  key: string,
  properties: Record<string, unknown>,
): readonly string[] {
  const meta = propertyMeta(nodeType, key)
  if (meta?.control !== 'select') return []
  const partOptions = PART_SELECT_OPTIONS[nodeType]?.[key]
  if (partOptions) return partOptions(properties.partId)
  // Accessory parts are chosen from the catalogue, so a downloaded one is offered the moment it registers.
  // A saved id this version does not hold stays in the list, so the field still shows it; text not
  // shaped like an id is never offered, so the select guard can still blank it before codegen.
  if (nodeType === 'MatrixOutput' && key === 'dataLinkPartId') {
    const saved = dataLinkPartId(properties)
    return ['', ...dataLinkPartIds(), ...(SELECT_ID_SHAPE.test(saved) && saved !== '' && !dataLinkPartIds().includes(saved) ? [saved] : [])]
  }
  if (nodeType === 'Board' && key === 'levelShifterPartId') {
    const saved = String(properties.levelShifterPartId ?? '').trim()
    return [...levelShifterPartIds(), ...(SELECT_ID_SHAPE.test(saved) && saved !== '' && !levelShifterPartIds().includes(saved) ? [saved] : [])]
  }
  if (nodeType === 'MatrixOutput' && key === 'dataRateMhz') {
    return dataRateOptionsMhz(String(properties.chipset ?? 'WS2812B')).map(String)
  }
  // A saved fixture this version lacks stays listed so the field shows it.
  if (nodeType === DMX_FIXTURE_NODE_TYPE && key === DMX_FIXTURE_PART_PROPERTY) {
    const saved = dmxFixturePartId(properties)
    const offered = dmxFixturePartIds()
    return ['', ...offered, ...(SELECT_ID_SHAPE.test(saved) && saved !== '' && !offered.includes(saved) ? [saved] : [])]
  }
  if (nodeType === 'MatrixOutput' && key === 'supplyVolts') {
    // A named product shows its own rail, whatever its chipset is usually sold at.
    const product = ledOutputSupplyVolts(properties)
    return [...new Set([...ledRailOptionsVolts(properties.chipset ?? 'WS2812B'), product])].sort((a, b) => a - b).map(String)
  }
  if (nodeType === 'Truchet' && key === 'motif') {
    return properties.lattice === 'hex'
      ? ['hexArcs']
      : meta.options.filter((option) => option !== 'hexArcs')
  }
  // A curve the picker no longer offers still shows on a node saved with it.
  if (nodeType === 'Ease' && key === 'easeType' && properties.easeType === 'inOutApprox') {
    return [...meta.options, 'inOutApprox']
  }
  // A saved offset the list does not name (the old slider took any quarter
  // hour) still reads, and shows, as itself.
  if (nodeType === 'RTCInput' && key === 'timeZone' && isKnownTimeZone(properties.timeZone)
    && !meta.options.includes(String(properties.timeZone))) {
    return [...meta.options, String(properties.timeZone)]
  }
  return meta.options
}

// Hardware/setup values should remain literal and MatrixOutput width/height
// cannot sensibly refer to the dimensions they are defining. Creative scalar
// properties use expressions when their ordinary editor is a free-entry number;
// bounded sliders stay deliberately simple and predictable.
const SCALAR_EXPRESSION_BLOCKED_TYPES = new Set([
  'MatrixOutput', 'MicInput', 'LineInput', 'TouchButtonInput', 'PotInput', 'EncoderInput',
  'MotionInput', 'LightInput', 'EnvironmentInput', 'TemperatureInput', 'DistanceInput', 'JoystickInput', 'KeypadInput', 'TouchPadInput', 'MotionVectorInput', 'IRRemoteInput', 'PresenceInput',
  'DigitalSensorInput', 'AnalogSensorInput',
  'DMXInput', 'DMXChannel', 'RTCInput', 'WebRemoteInput', 'EspNowInput', 'HomeAssistantInput',
  'MidiInput', 'SDCard', 'EthernetModule', 'RtcModule', 'DmxTransceiver', 'MidiInterface', 'GpioExpander', 'AdcExpander', 'I2cMultiplexer',
  'PowerSupply', 'PowerConverter', 'PdTriggerSource', 'BatteryPack', 'BatteryModule', 'Contactor',
])

/**
 * True for a node type that carries no ports at all, so nothing can ever be
 * wired to it: `Comment`, and the hardware-only parts the hardware view owns
 * (`Board`, `Amplifier`), which exist physically but carry no signal.
 *
 * Connection diagnostics use this rather than naming types one by one — a
 * portless node cannot be *dis*connected, so reporting it as unwired is noise
 * the user has no way to act on.
 */
export function isPortlessNodeType(nodeType: string): boolean {
  const definition = NODE_LIBRARY.find((entry) => entry.type === nodeType)
  return definition ? definition.inputs.length === 0 && definition.outputs.length === 0 : false
}

// A default may itself be an expression, so a fresh node fits whatever matrix
// it lands on (none does now: Line's ends were `max_x`, `max_y` until its 0–1
// Units made 1 the last pixel). Only one whose value
// follows the matrix counts: a bit pattern such as Slice Tiling's '0110' also
// parses, and must stay text. Memoised per property: the per-frame resolver
// asks about every string property, and compiling each colour or option string
// would churn the expression cache.
const expressionDefaultCache = new Map<string, boolean>()

function hasScalarExpressionDefault(nodeType: string, key: string): boolean {
  const fallback = libraryDefaults(nodeType)[key]
  if (typeof fallback === 'number') return true
  if (typeof fallback !== 'string') return false
  const cacheKey = `${nodeType}.${key}`
  let result = expressionDefaultCache.get(cacheKey)
  if (result === undefined) {
    const square = evaluateScalarExpression(fallback, 16, 16)
    result = propertyMeta(nodeType, key)?.control === undefined
      && square != null && square !== evaluateScalarExpression(fallback, 24, 8)
    expressionDefaultCache.set(cacheKey, result)
  }
  return result
}

export function supportsScalarExpression(nodeType: string, key: string): boolean {
  if (SCALAR_EXPRESSION_BLOCKED_TYPES.has(nodeType)) return false
  if (!hasScalarExpressionDefault(nodeType, key)) return false
  return propertyMeta(nodeType, key)?.control !== 'slider'
}

/**
 * The properties preview, firmware and the control graph read: every property
 * whose library default is a number comes back as a finite number.
 *
 * Valid expression strings become their current matrix-relative values, and a
 * numeric string becomes its number. Anything else — invalid source, `NaN`, an
 * empty string, an object or array from an old or hand-edited save — falls back
 * to that property's library default, so a node's clamps and array sizes never
 * see NaN and the sketch never contains a bare `NaN` literal. Validation and the
 * editors read the stored properties, so they still show and report the
 * original value rather than discarding it.
 *
 * A select's value is an option id. One that is neither an option nor shaped
 * like an id (a hand-edited or shared save can hold any text) reads as the
 * empty string, so no emitter can carry it into the sketch: these nodes sit
 * outside the trust prompt, and `*` + `/` in a comment would end it and start
 * code. Empty rather than the default, because it is unknown to the node
 * exactly as the text was, and each node keeps its own answer to an unknown
 * option (Symmetry reads one as p1, not its default p4m).
 */
export function resolveNodeNumericProperties(
  nodeType: string,
  properties: Record<string, unknown>,
  width: number,
  height: number,
): Record<string, unknown> {
  let resolved: Record<string, unknown> | null = null
  const defaults = libraryDefaults(nodeType)
  for (const [key, value] of Object.entries(properties)) {
    if (typeof value === 'number' && Number.isFinite(value)) continue
    // A pin on another part is not a number to resolve: it stays as saved (partReferences.ts).
    if (isPartPinRef(value)) continue
    const expressionCapable = supportsScalarExpression(nodeType, key)
    const fallback = typeof defaults[key] === 'number'
      ? defaults[key]
      : expressionCapable ? evaluateScalarExpression(defaults[key], width, height) : null
    if (typeof fallback !== 'number') {
      if (typeof value === 'string' && !SELECT_ID_SHAPE.test(value)) {
        const meta = propertyMeta(nodeType, key)
        if (meta?.control === 'select' && !propertyOptions(nodeType, key, properties).includes(value)) {
          resolved ??= { ...properties }
          resolved[key] = ''
        }
      }
      continue
    }
    const result = expressionCapable
      ? evaluateScalarExpression(value, width, height)
      : finiteNumber(value)
    resolved ??= { ...properties }
    resolved[key] = result ?? fallback
  }
  return resolved ?? properties
}

/** What an option id may look like when it is not (or no longer) an option. */
const SELECT_ID_SHAPE = /^[\w .+-]{0,48}$/

function finiteNumber(value: unknown): number | null {
  if (typeof value !== 'string' || value.trim() === '') return null
  const n = Number(value)
  return Number.isFinite(n) ? n : null
}

/**
 * The [min, max] a wired float input is clamped to when a node's `clampInputs`
 * toggle is on — taken from the property's slider bounds (per-node aware).
 * `null` when the property has no bounded slider, in which case the wired value
 * passes through unclamped.
 */
export function inputClampRange(nodeType: string, key: string): { min: number; max: number } | null {
  const m = propertyMeta(nodeType, key)
  return m?.control === 'slider' ? { min: m.min, max: m.max } : null
}

/** Whether a node has any float input whose value can be clamped — i.e. whether
 *  the "clamp inputs" toggle would do anything, so it's worth showing. */
export function hasClampableInputs(nodeType: string, inputs: { id: string; dataType?: string }[]): boolean {
  return inputs.some((p) => p.dataType === 'float' && inputClampRange(nodeType, p.id) != null)
}

// Every GPIO-typed property that should render as the board-aware pin picker
// (StudioNode.tsx's PinPickerField) instead of a plain bounded slider. Mirrors
// hardwareManifest.ts's collectPinUses except for MatrixOutput, whose specialised
// node body owns its hardware controls.
const GPIO_PIN_PROPERTIES: Record<string, Set<string>> = {
  MicInput: new Set(['i2sWs', 'i2sSck', 'i2sSd']),
  LineInput: new Set(['i2sMclk', 'i2sBclk', 'i2sLrclk', 'i2sDout']),
  DmxTransceiver: new Set(['dmxTxPin', 'dmxRxPin', 'dmxEnablePin']),
  MidiInterface: new Set(['midiRxPin']),
  TouchButtonInput: new Set(['pin']),
  ButtonBank: new Set(['pin']),
  PotInput: new Set(['pin']),
  EncoderInput: new Set(['pinA', 'pinB', 'pinSW']),
  MotionInput: new Set(['pin']),
  DigitalSensorInput: new Set(['pin']),
  AnalogSensorInput: new Set(['pin']),
  PresenceInput: new Set([PRESENCE_RX_PIN_KEY]),
  LightInput: new Set(['pin', 'sdaPin', 'sclPin']),
  EnvironmentInput: new Set(['pin', 'sdaPin', 'sclPin']),
  TemperatureInput: new Set(['pin']),
  DistanceInput: new Set(['trigPin', 'echoPin', 'sdaPin', 'sclPin', 'xshutPin']),
  JoystickInput: new Set(['xPin', 'yPin', 'swPin']),
  KeypadInput: new Set([...KEYPAD_MAX_ROW_KEYS, ...KEYPAD_MAX_COL_KEYS]),
  MotionVectorInput: new Set(['sdaPin', 'sclPin']),
  TouchPadInput: new Set(['sdaPin', 'sclPin']),
  IRRemoteInput: new Set(['pin']),
  RelayOutput: new Set(relayMaxPinKeys()),
  PowerSwitchOutput: new Set([
    ...ALL_POWER_SWITCH_CHANNELS.map((channel) => channel.pinKey),
    ...PROTECTED_SWITCH_INPUT_PIN_KEYS,
    ...PROTECTED_SWITCH_I2C_PIN_KEYS,
  ]),
  PowerMonitorInput: new Set(['sdaPin', 'sclPin']),
  BuzzerOutput: new Set(['sigPin']),
  CoolingFanOutput: new Set(['pwmPin', 'tachPin']),
  DFPlayerOutput: new Set(['uartRxPin', 'uartTxPin', 'busyPin']),
  PwmDriverOutput: new Set(['sdaPin', 'sclPin']),
  DarlingtonDriverOutput: new Set(darlingtonPinKeys()),
  RtcModule: new Set(['sdaPin', 'sclPin']),
  GpioExpander: new Set(['sdaPin', 'sclPin']),
  AdcExpander: new Set(['sdaPin', 'sclPin']),
  I2cMultiplexer: new Set(['sdaPin', 'sclPin', 'resetPin']),
  SegmentDisplay: new Set(['clkPin', 'dioPin', 'dinPin', 'csPin', 'sdaPin', 'sclPin']),
  InfoDisplay: new Set(Object.values(OLED_TRANSPORT_PINS).flat()),
  // The panel node owns every pin; `Display` (the document) has none.
  // Both transports' lines, derived rather than restated: which of them a given
  // panel actually shows is `transportDisplayPinKeysForProps`'s answer.
  TransportDisplay: new Set([...Object.values(TFT_TRANSPORT_PINS).flat(), 'backlightPin']),
  SDCard: new Set(['sdCsPin', 'sdSckPin', 'sdMisoPin', 'sdMosiPin']),
  EthernetModule: new Set(['sckPin', 'mosiPin', 'misoPin', 'csPin', 'intPin', 'resetPin']),
  Amplifier: new Set(['i2sBclk', 'i2sLrc', 'i2sDout']),
  MatrixOutput: new Set([
    'dataPin', 'clockPin',
    'hub75R1Pin', 'hub75G1Pin', 'hub75B1Pin', 'hub75R2Pin', 'hub75G2Pin', 'hub75B2Pin',
    'hub75APin', 'hub75BPin', 'hub75CPin', 'hub75DPin', 'hub75EPin',
    'hub75ClkPin', 'hub75LatPin', 'hub75OePin',
  ]),
  StereoVuMeter: new Set(['leftDataPin', 'rightDataPin', 'leftClockPin', 'rightClockPin']),
}

export function isGpioPinProperty(nodeType: string, key: string): boolean {
  return GPIO_PIN_PROPERTIES[nodeType]?.has(key) ?? false
}

export interface GpioPropertyRequirement {
  capability: GpioCapability
  pullup: boolean
}

/** Electrical capability required by each generated use of an Arduino pin.
 *  `pullup` is dynamic for Button/Encoder because their property controls the
 *  emitted INPUT vs INPUT_PULLUP pinMode. */
export function gpioRequirementForProperty(
  nodeType: string,
  key: string,
  props: Record<string, unknown>,
): GpioPropertyRequirement | null {
  if (!isGpioPinProperty(nodeType, key)) return null
  // SHDN/XSHUT is a plain output. It has to be decided before the I2C pair
  // below, which returns no GPIO capability for every other distance pin.
  if (nodeType === 'DistanceInput' && key === 'xshutPin') return { capability: 'digitalOutput', pullup: false }
  // So is a multiplexer's RESET, pulsed low by the sketch.
  if (nodeType === 'I2cMultiplexer' && key === 'resetPin') return { capability: 'digitalOutput', pullup: false }
  // An I2C bus pair is not an ordinary digital-output assignment.
  if (nodeType === 'RtcModule' || nodeType === 'GpioExpander' || nodeType === 'AdcExpander' || nodeType === 'I2cMultiplexer' || nodeType === 'PowerMonitorInput' || (nodeType === 'EnvironmentInput' && key !== 'pin')
    || nodeType === 'MotionVectorInput' || nodeType === 'TouchPadInput' || nodeType === 'PwmDriverOutput'
    || (nodeType === 'SegmentDisplay' && (key === 'sdaPin' || key === 'sclPin'))
    || (nodeType === 'LightInput' && lightSensorTransport(props.partId) === 'i2c')
    || (nodeType === 'DistanceInput' && distanceSensorTransport(props.partId) === 'i2c')
    || (nodeType === 'PowerSwitchOutput' && (PROTECTED_SWITCH_I2C_PIN_KEYS as readonly string[]).includes(key))) return null
  // A protected switch's FLT and PGD are open-drain lines the board pulls up itself.
  if (nodeType === 'PowerSwitchOutput' && (PROTECTED_SWITCH_INPUT_PIN_KEYS as readonly string[]).includes(key)) {
    return { capability: 'digitalInput', pullup: false }
  }
  // A DHT22's data line is driven low and released, so the pin must be able to output; its pull-up idles it high.
  if (nodeType === 'EnvironmentInput') return { capability: 'digitalOutput', pullup: true }
  if (nodeType === 'PotInput' || nodeType === 'LightInput' || nodeType === ANALOG_SENSOR_NODE_TYPE) return { capability: 'analogInput', pullup: false }
  // The part says whether the sketch enables the controller's pull-up; a module that drives the line itself gets none.
  if (nodeType === DIGITAL_SENSOR_NODE_TYPE) return { capability: 'digitalInput', pullup: digitalSensorUsesPullup(props.partId) }
  // A receiver module drives the line both ways through its own open-collector
  // output stage and its module pull-up, the same as a PIR — a pull-up here
  // would fight it rather than hold the idle level.
  // A bare electrode is sensed by the chip's own touch pad, which only some pins have.
  if (nodeType === 'TouchButtonInput' && touchButtonTransport(props.partId) === 'native') return { capability: 'touch', pullup: false }
  if (nodeType === 'MotionInput' || nodeType === 'IRRemoteInput' || nodeType === 'PresenceInput'
    || nodeType === 'TouchButtonInput') {
    return { capability: 'digitalInput', pullup: false }
  }
  // The 1-Wire bus is driven low and released, so the pin must be able to output; an input-only GPIO cannot.
  if (nodeType === 'CoolingFanOutput') {
    return key === 'tachPin'
      ? { capability: 'digitalInput', pullup: true }
      : { capability: 'digitalOutput', pullup: false }
  }
  if (nodeType === 'DFPlayerOutput') {
    return key === 'uartTxPin'
      ? { capability: 'digitalOutput', pullup: false }
      : { capability: 'digitalInput', pullup: key === 'busyPin' }
  }
  if (nodeType === 'RelayOutput' || nodeType === 'PowerSwitchOutput' || nodeType === 'BuzzerOutput' || nodeType === 'DarlingtonDriverOutput' || nodeType === 'TemperatureInput') return { capability: 'digitalOutput', pullup: false }
  // Rows read through the controller's pull-up; columns are driven low one at a time.
  if (nodeType === 'KeypadInput') return keypadIsRowKey(key) ? { capability: 'digitalInput', pullup: true } : { capability: 'digitalOutput', pullup: false }
  // Two analog axes, and a switch that pulls SW to ground through the controller's pull-up.
  if (nodeType === 'JoystickInput') return key === 'swPin' ? { capability: 'digitalInput', pullup: true } : { capability: 'analogInput', pullup: false }
  // Trig is driven, Echo is read; the module drives Echo both ways, so no pull-up.
  if (nodeType === 'DistanceInput') return { capability: key === 'trigPin' ? 'digitalOutput' : 'digitalInput', pullup: false }
  if (nodeType === 'EncoderInput') return { capability: 'digitalInput', pullup: encoderUsesPullup(props) }
  if (nodeType === 'ButtonBank') {
    return { capability: 'digitalInput', pullup: props.pullup !== false }
  }
  if (nodeType === 'DmxTransceiver' && key === 'dmxRxPin') {
    return { capability: 'digitalInput', pullup: false }
  }
  if (nodeType === 'MidiInterface' && key === 'midiRxPin') {
    return { capability: 'digitalInput', pullup: false }
  }
  if (nodeType === 'MicInput' && key === 'i2sSd') {
    return { capability: 'digitalInput', pullup: false }
  }
  if (nodeType === 'LineInput' && key === 'i2sDout') {
    return { capability: 'digitalInput', pullup: false }
  }
  if (nodeType === 'SDCard' && key === 'sdMisoPin') {
    return { capability: 'digitalInput', pullup: false }
  }
  // The W5500 drives MISO and INTn; the module holds INTn high itself.
  if (nodeType === 'EthernetModule' && (key === 'misoPin' || key === 'intPin')) {
    return { capability: 'digitalInput', pullup: false }
  }
  if (nodeType === 'TransportDisplay'
    && (key === 'misoPin' || key === 'touchMisoPin' || key === 'touchIrqPin')) {
    return { capability: 'digitalInput', pullup: false }
  }
  /*
   * On a bare resistive sheet four of the panel's own lines are also the touch
   * electrodes; the two the firmware samples have to read analog as well as
   * drive. The other two only drive, so they stay plain outputs.
   *
   * `analogInput` is the binding half of that pair rather than an alternative
   * to it: every analog-capable pin on these parts is also an output, so
   * asking for the stricter capability satisfies both. Saying so here is what
   * keeps touch off ADC2 without a rule of its own - `assignPartPins` already
   * orders pins carrying an applicable caveat last, and the ESP32-S3's ADC2
   * caveat is that analogRead may fail while Wi-Fi is active. A panel placed
   * on ADC2 would work perfectly on a bench and go dead the moment anything
   * turned the radio on.
   */
  if (nodeType === 'TransportDisplay'
    && PARALLEL_TOUCH_ANALOG_PIN_KEYS.includes(key)
    && tftTransportForProps(props) === 'parallel') {
    return { capability: 'analogInput', pullup: false }
  }
  return { capability: 'digitalOutput', pullup: false }
}

/**
 * Whether a node's primary output can be bypassed — i.e. it produces a `frame`
 * or `field` and has an input of that same type to pass through unchanged.
 * `Comment` and other port-less nodes are naturally excluded (no outputs).
 */
export function bypassPort(outputs: { id: string; dataType?: string }[], inputs: { id: string; dataType?: string }[]): { outPort: string; inPort: string } | null {
  for (const o of outputs) {
    if (o.dataType !== 'frame' && o.dataType !== 'field') continue
    const match = inputs.find((i) => i.dataType === o.dataType)
    if (match) return { outPort: o.id, inPort: match.id }
  }
  return null
}

/**
 * Where a node lands when it is dropped onto an existing noodle.
 *
 * Splicing has to choose one input and one output out of the several a node may
 * have, and the choice is not cosmetic: dropping Blend on a frame cable should
 * make that stream the base layer, not the thing composited over it.
 *
 * The rule is *declaration order*, with `spliceInput` as the override. That
 * works because the library declares a node's primary input first — Mask takes
 * `frame` before `mask`, Clamp `value` before `min`, Field Transform `field` before
 * `dx` — so the first compatible input is nearly always the pass-through one.
 * Blend is the exception the override exists for: `a` and `b` are peers, and
 * only one of them is the layer underneath.
 *
 * Stated here rather than inline in the canvas so the choice is testable, and
 * so reordering a node's inputs for the sake of the inspector cannot silently
 * move where a drop lands.
 */
export function spliceTargetPorts(
  def: Pick<NodeDefinition, 'type' | 'inputs' | 'outputs' | 'spliceInput'>,
  sourceDataType: string,
  targetDataType: string,
  /** The input the cable already feeds, so the new wire into it obeys `wireDropRefusal`. */
  target?: { nodeType: string; portId: string },
): { inPort: string; outPort: string } | null {
  const takes = (port: NodePort) => wireDropRefusal(sourceDataType, def.type, port) === null
  const preferred = def.spliceInput
    ? def.inputs.find((port) => port.id === def.spliceInput && takes(port))
    : undefined
  const inPort = preferred ?? def.inputs.find(takes)
  const outPort = def.outputs.find((port) => target
    ? wireDropRefusal(port.dataType, target.nodeType, { id: target.portId, dataType: targetDataType }) === null
    : portsCompatible(port.dataType, targetDataType))
  return inPort && outPort ? { inPort: inPort.id, outPort: outPort.id } : null
}

/**
 * Bundled nodes (Noise / Math / Transition) collapse several former node types
 * behind one entry, selected by a variant property. This maps each to that
 * property plus the human-readable header shown per variant, so the node title
 * reflects the current selection. Keep the variant keys in sync with the
 * matching `PROPERTY_META` options and the evaluator/codegen cases.
 */
export const BUNDLED_TITLES: Readonly<Record<string, { prop: string; labels: Record<string, string> }>> = {
  // The one output node titles itself after the thing it is: LED String, LED
  // Matrix, LED Ring, LED Corkscrew, HUB75 Panel.
  MatrixOutput: { prop: 'form', labels: LED_OUTPUT_FORM_LABELS },
  ClockDisplay: {
    prop: 'displayMode',
    labels: {
      'Digital HH:MM': 'Clock · HH:MM',
      'Digital HH:MM:SS': 'Clock · HH:MM:SS',
      'Digital 12H': 'Clock · 12H',
      'Digital + Date': 'Clock · Time + Date',
      Analog: 'Clock · Analog',
      'Analog + Date': 'Clock · Analog + Date',
      Stopwatch: 'Clock · Stopwatch',
      Timer: 'Clock · Timer',
    },
  },
  Noise: {
    prop: 'noiseType',
    labels: { noise4d: 'Noise 4D', worley: 'Worley', plasma: 'Plasma Fractal', fbm: 'Fractal Noise', inoise8: 'FastLED Noise', gabor: 'Gabor Noise' },
  },
  Plasma: {
    prop: 'plasmaStyle',
    labels: { classic: 'Plasma', sineGrid: 'Sine Grid', sine2d: 'Sine 2D' },
  },
  Path: {
    prop: 'pathShape',
    labels: {
      circle: 'Path · Circle', heart: 'Path · Heart', lissajous: 'Path · Lissajous', rose: 'Path · Rose',
      star: 'Path · Star', square: 'Path · Square', infinity: 'Path · Infinity', custom: 'Path · Custom',
    },
  },
  FourierEpicycles: {
    prop: 'outline',
    labels: {
      circle: 'Epicycles · Circle', heart: 'Epicycles · Heart', lissajous: 'Epicycles · Lissajous',
      rose: 'Epicycles · Rose', star: 'Epicycles · Star', square: 'Epicycles · Square',
      infinity: 'Epicycles · Infinity', custom: 'Epicycles · Custom',
    },
  },
  Math: {
    prop: 'mathOp',
    labels: { add: 'Add', subtract: 'Subtract', multiply: 'Multiply', divide: 'Divide', modulo: 'Modulo', average: 'Average', min: 'Min', max: 'Max' },
  },
  Function: {
    prop: 'fn',
    labels: { sin: 'Sin', cos: 'Cos', abs: 'Abs', sqrt: 'Sqrt', square: 'Square', floor: 'Floor', round: 'Round' },
  },
  Logic: {
    prop: 'logicOp',
    labels: { and: 'And', or: 'Or', xor: 'Xor', nand: 'Nand', nor: 'Nor' },
  },
  Compare: { prop: 'compareOp', labels: COMPARE_LABELS },
  Transition: {
    prop: 'transitionType',
    labels: {
      crossfade: 'Crossfade', wipe: 'Wipe', dissolve: 'Dissolve',
      iris: 'Iris', clockwipe: 'Clock Wipe', push: 'Push', checkerboard: 'Checkerboard',
      diagonal: 'Diagonal Wipe', fadeblack: 'Fade · Black', fadewhite: 'Fade · White',
      blinds: 'Blinds', ripple: 'Ripple Wipe', spiral: 'Spiral Wipe', curtain: 'Curtain',
      scanlines: 'Scan Lines', zoom: 'Zoom', dolly: 'Dolly', flip: 'Card Flip',
      cube: 'Cube Rotate', door: 'Door Swing', tilt: 'Slab Tilt',
      cuberoll: 'Cube Roll', splitflap: 'Split Flap', pageturn: 'Page Turn',
      tileflip: 'Tile Flip', spinaway: 'Spin Away',
    },
  },
  SpectrumVisualizer: {
    prop: 'style',
    labels: {
      Bars: 'Spectrum · Bars',
      'Centre Mirror': 'Spectrum · Mirror',
      Ribbon: 'Spectrum · Ribbon',
      Orbit: 'Spectrum · Orbit',
      Waterfall: 'Spectrum · Waterfall',
      'Three Band': 'Spectrum · Three Band',
    },
  },
  Blend: {
    prop: 'blendMode',
    labels: { normal: 'Blend', multiply: 'Multiply', screen: 'Screen', overlay: 'Overlay', add: 'Add', difference: 'Difference', lighten: 'Lighten' },
  },
  Mirror: {
    prop: 'mirrorMode',
    labels: { horizontal: 'Mirror · Horizontal', vertical: 'Mirror · Vertical', quad: 'Mirror · Quad', diagonal: 'Mirror · Diagonal', radial: 'Mirror · Radial' },
  },
  FieldMath: {
    prop: 'fieldOp',
    labels: { add: 'Field Add', subtract: 'Field Subtract', multiply: 'Field Multiply', mix: 'Field Mix', min: 'Field Min', max: 'Field Max', difference: 'Field Difference' },
  },
  GeometryField: {
    prop: 'formulaType',
    labels: {
      fibonacciSpiral: 'Geometry · Fibonacci Spiral',
      goldenTiling: 'Geometry · Golden Tiling',
      lissajousField: 'Geometry · Lissajous',
    },
  },
  Particles: {
    prop: 'particleType',
    labels: {
      fountain: 'Fountain', drops: 'Drops', fireworks: 'Fireworks', sparkle: 'Sparkle Rain',
      comet: 'Comet', snow: 'Snow', rain: 'Rain', embers: 'Embers',
      bubbles: 'Bubbles', vortex: 'Vortex', fireflies: 'Fireflies',
      meteor: 'Meteor', tornado: 'Tornado', pinwheel: 'Pinwheel',
      bounce: 'Bounce', chase: 'Chase', waterfall: 'Waterfall', luminova: 'Luminova',
    },
  },
  FormulaPoints: {
    prop: 'formulaType',
    labels: {
      phyllotaxis: 'Formula · Phyllotaxis',
      lissajousPath: 'Formula · Lissajous Path',
      rosePath: 'Formula · Rose Path',
      logisticMap: 'Formula · Logistic Map',
      attractor: 'Formula · de Jong Attractor',
    },
  },
  Ease: {
    prop: 'easeType',
    labels: {
      inOutCubic: 'Ease In/Out · Cubic',
      inOutQuad: 'Ease In/Out · Quad',
      linear: 'Linear',
      inOutApprox: 'Ease In/Out · Fast Approx',
      inQuad: 'Ease In · Quad',
      outQuad: 'Ease Out · Quad',
      inCubic: 'Ease In · Cubic',
      outCubic: 'Ease Out · Cubic',
      inSine: 'Ease In · Sine',
      outSine: 'Ease Out · Sine',
      inOutSine: 'Ease In/Out · Sine',
      triwave: 'Triangle Wave',
      quadwave: 'Quad Wave',
      cubicwave: 'Cubic Wave',
    },
  },
  Trigger: {
    prop: 'triggerOp',
    labels: { debounce: 'Debounce', changed: 'Changed', toggle: 'Toggle', oneShot: 'One Shot', pulseDivider: 'Pulse Divider', delay: 'Trigger Delay' },
  },
}

/** Header label for a node — for bundled nodes this reflects the selected
 *  variant (e.g. a `Math` node with `mathOp: 'multiply'` reads "Multiply"). */
export function nodeDisplayLabel(nodeType: string, properties: Record<string, unknown>, fallback: string): string {
  const cfg = BUNDLED_TITLES[nodeType]
  if (!cfg) return fallback
  return cfg.labels[String(properties[cfg.prop] ?? '')] ?? fallback
}

// Particles variant groups for the extra size/count/spread/gravity/bounce
// controls (isPropertyEnabled below) — keep in sync with the matching mode
// bodies in graphEvaluator.ts's evalParticles and cppGenerator.ts's `Particles`
// case, which are the ones that actually read each property.
const PARTICLE_COUNT_MODES = new Set(['bounce', 'fireflies', 'luminova'])

const PARTICLE_SPREAD_MODES = new Set(['fountain', 'drops', 'sparkle', 'rain', 'snow', 'waterfall'])

const PARTICLE_GRAVITY_MODES = new Set(['fountain', 'drops', 'fireworks', 'waterfall'])

const PARTICLE_BOUNCE_MODES = new Set(['drops', 'waterfall'])

/** Whether a node's inline property editor should be enabled. A property may be
 *  inapplicable to the current variant (e.g. Transition `direction` only applies
 *  to a wipe), in which case the editor is shown disabled but keeps its value. */
/** Pin properties whose relevance depends on the chosen segment controller. */
const SEGMENT_PIN_PROPERTIES = new Set(['clkPin', 'dioPin', 'dinPin', 'csPin', 'sdaPin', 'sclPin'])

/** The segment controller a node's chosen module uses. */
export function segmentControllerForProps(properties: Record<string, unknown>) {
  return segmentControllerFor(partById(String(properties.partId ?? ''))?.display?.controller)
}

/** Every pin property either OLED transport wires, for the gate below. */
const OLED_PIN_PROPERTIES = new Set(Object.values(OLED_TRANSPORT_PINS).flat())

/** The transport a node's chosen OLED module ships on. */
export function oledTransportForProps(properties: Record<string, unknown>): OledTransport {
  return oledTransportFor(partById(String(properties.partId ?? ''))?.display?.interface)
}

/** The OLED controller a node's chosen module drives, or null if it drives none. */
export function oledControllerForProps(properties: Record<string, unknown>): OledController | null {
  const display = partById(String(properties.partId ?? ''))?.display
  const base = oledControllerFor(display?.controller)
  if (!base || !display?.resolutionPx) return base
  // The glass is a fact about the module: a 128x32 module on the same chip has
  // half the pages. The generated panel carries its own size, but its buffers
  // are sized for the controller's ceiling, so a module never reads larger.
  const width = Math.min(display.resolutionPx[0], base.width)
  const height = Math.min(display.resolutionPx[1], base.height)
  return width === base.width && height === base.height ? base : { ...base, width, height }
}

/** The panel a TransportDisplay carrying no module choice is (the node's default `partId`). */
export const DEFAULT_TRANSPORT_DISPLAY_PART_ID = 'st7789-tft-240x240'

/**
 * The colour controller a node's chosen module drives, or null if it drives
 * none.
 *
 * The twin of `oledControllerForProps`, and resolved through the catalogue for
 * the same reason: which silicon is behind the glass is a fact about the part,
 * not a second property for the user to keep in step with their module choice.
 */
export function tftControllerForProps(properties: Record<string, unknown>): TftController | null {
  // A panel nobody has chosen a module for is the node's default part; one whose
  // id this version does not have, or whose controller it does not drive, has no
  // controller, and no other panel's is substituted: such a node is held
  // (`build/parts/partResolution.ts`) and every reader treats it as unresolved.
  const entry = partById(partIdOrDefault(properties.partId, DEFAULT_TRANSPORT_DISPLAY_PART_ID))
  if (!entry) return null
  // Which silicon is behind the glass is code (the chip's RAM and init
  // sequence); the glass size, subpixel order, scan direction, inversion and
  // window offsets are the part's own facts, read from its `display` and
  // `tftPanel` blocks. A part without the latter has no descriptor and is held.
  const cached = TFT_DESCRIPTORS.get(entry)
  if (cached !== undefined) return cached
  const { display, tftPanel } = entry
  const descriptor = display && tftPanel
    ? tftControllerForPanel(display.controller, display.resolutionPx, tftPanel)
    : null
  TFT_DESCRIPTORS.set(entry, descriptor)
  return descriptor
}

/** Resolved descriptors by catalogue entry, so a part always resolves to the same object. */
const TFT_DESCRIPTORS = new WeakMap<object, TftController | null>()

/**
 * `tftControllerForProps` for the code that builds firmware, which only ever
 * sees a panel `build/parts/partResolution.ts` let through. Reaching it with a
 * panel this version cannot resolve is a bug in that gate, so it says so rather
 * than emitting a different panel's registers.
 */
export function requireTftController(properties: Record<string, unknown>): TftController {
  const controller = tftControllerForProps(properties)
  if (!controller) {
    throw new Error(`The panel part "${String(properties.partId ?? '')}" has no colour controller this version drives, and should have been held before code was generated`)
  }
  return controller
}

/** Every pin property either colour transport wires, for the gate below. */
const TFT_PIN_PROPERTIES = new Set([...Object.values(TFT_TRANSPORT_PINS).flat(), 'backlightPin'])

const TRANSPORT_DISPLAY_BASE_PINS = [
  'sckPin', 'mosiPin', 'csPin', 'dcPin', 'resetPin', 'backlightPin',
] as const

const TRANSPORT_DISPLAY_TOUCH_PINS = [
  'misoPin', 'touchCsPin', 'touchIrqPin', 'touchSckPin', 'touchMosiPin', 'touchMisoPin',
] as const

/**
 * Pin properties that may read `NO_PIN` because the firmware guards them.
 *
 * Derived from the sketch, not from taste: `tftDisplayCpp`/`customDisplayPanelCpp`
 * skip reset and backlight when they are 255, and `tftTouchCpp` skips the touch
 * IRQ. A VL53 shutdown pin is the same value when one sensor leaves SHDN
 * unconnected: the sketch emits no `pinMode` for it. An OLED's reset is driven
 * unconditionally, which is why `InfoDisplay` has no entry here.
 */
const UNWIRABLE_PIN_PROPERTIES: Record<string, readonly string[]> = {
  TransportDisplay: ['resetPin', 'backlightPin', 'touchIrqPin'],
  DistanceInput: ['xshutPin'],
  I2cMultiplexer: ['resetPin'],
}

/** Whether this property may be `NO_PIN` because the sketch guards that value. */
export function pinPropertyMayBeUnwired(nodeType: string, key: string): boolean {
  return UNWIRABLE_PIN_PROPERTIES[nodeType]?.includes(key) ?? false
}

/**
 * Whether this pin property is stating that nothing is wired to it.
 *
 * Every walk that treats a pin property as a claim on a GPIO — pin collection,
 * board compatibility, allocation, the Build Diagram's wires — has to ask this
 * first, or an integrated board's tied panel reset reads as a part sitting on
 * GPIO 255 and the build is refused for wiring that does not exist.
 */
export function pinPropertyIsUnwired(nodeType: string, key: string, value: unknown): boolean {
  return value === NO_PIN && pinPropertyMayBeUnwired(nodeType, key)
}

/** Pins physically present for the selected catalogued colour-display module. */
export function transportDisplayPinKeysForProps(properties: Record<string, unknown>): string[] {
  const display = partById(String(properties.partId ?? ''))?.display
  /*
   * A module the catalogue cannot resolve is still built, so it must still
   * claim pins.
   *
   * This once answered `[]`, which is the one answer that is never true of
   * something being flashed: `collectPinUses` walks these keys, so those pins
   * became invisible to collision checking, board-availability checking and
   * allocation while the sketch drove them. A graph with a data line on a GPIO
   * the chip does not have, and an LED string sharing a pin with a touch IRQ,
   * reported "pins ok" and uploaded. A panel this version cannot resolve is now
   * held out of the sketch (`build/parts/partResolution.ts`), but it still claims
   * the whole header, so validation reports collisions with a wire the user
   * drew rather than hiding them.
   *
   * The touch header is included because the generators gate touch on the graph
   * publishing controls, not on the catalogue naming a digitiser, and they take
   * those five pins from the same defaults.
   * same defaults. Claiming what is driven is the whole contract here.
   */
  if (!display) return [...TRANSPORT_DISPLAY_BASE_PINS, ...TRANSPORT_DISPLAY_TOUCH_PINS]
  if (tftTransportFor(display.interface) === 'parallel') {
    // A parallel panel wires the same thirteen lines whether or not a touch
    // sheet is fitted, because the sheet has no lines of its own.
    return [...TFT_TRANSPORT_PINS.parallel]
  }
  // An SPI panel without a digitiser has no touch header to wire.
  if (!display.touchController) return [...TRANSPORT_DISPLAY_BASE_PINS]
  // A digitiser on the panel's own SCLK/MOSI/MISO pads has only its select and
  // interrupt to wire; the bus lines are already the panel's.
  const ownBus = touchBusPinKeysForProps(properties).sck === 'touchSckPin'
  return [
    ...TRANSPORT_DISPLAY_BASE_PINS,
    ...TRANSPORT_DISPLAY_TOUCH_PINS.filter((key) => ownBus || !TOUCH_BUS_PIN_KEYS.has(key)),
  ]
}

const TOUCH_BUS_PIN_KEYS = new Set(['touchSckPin', 'touchMosiPin', 'touchMisoPin'])

/**
 * Which panel properties carry the XPT2046's clock, data-in and data-out.
 *
 * Two module shapes exist. The 2.4-inch ST7789V module breaks the digitiser's
 * bus out on its own T_CLK/T_DIN/T_DO pads, which can be jumpered to the
 * panel's bus or wired somewhere else entirely, as the CYD does. The DFRobot
 * ILI9341 breakout has one SCLK, one MOSI and one MISO pad, shared on the
 * board by panel, digitiser and card, so there is no separate touch line to
 * describe and offering one would invite wiring a pad that does not exist.
 *
 * Read from the printed pads: a module that prints no touch clock has none. A
 * part the catalogue cannot resolve keeps the separate keys, which is what the
 * generators' fallback panel has always emitted.
 */
export function touchBusPinKeysForProps(
  properties: Record<string, unknown>,
): { sck: string; mosi: string; miso: string } {
  const partId = String(properties.partId ?? '')
  const shared = partById(partId)?.display?.touchController
    && partPinLabelForProperty(partId, 'touchSckPin') === null
  return shared
    ? { sck: 'sckPin', mosi: 'mosiPin', miso: 'misoPin' }
    : { sck: 'touchSckPin', mosi: 'touchMosiPin', miso: 'touchMisoPin' }
}

/** The XPT2046's pins as a generator emits them. */
export interface XptTouchPins {
  csPin: number
  irqPin: number
  sckPin: number
  mosiPin: number
  misoPin: number
  /**
   * Whether the digitiser shares the panel's clock and MOSI, so it has to be
   * read through the panel's SPI host rather than bit-banged.
   *
   * Bit-banging pins the SPI peripheral owns does not share them. On the ESP32
   * core, `pinMode` on a pin the SPI bus holds runs the bus's detach callback,
   * which unroutes SCK and stops the bus, so the panel goes dark the moment
   * touch setup runs. And once the bus holds a pin, `digitalWrite` on it is
   * refused. A shared bus therefore means a shared host, read in its own
   * slower transaction.
   */
  sharesPanelBus: boolean
}

/**
 * Every generator's XPT2046 pins, with the defaults they have always used.
 *
 * Four generators used to restate this list, and a module whose digitiser
 * has no bus pads of its own would have had to be taught four times.
 */
export function xptTouchPinsForProps(properties: Record<string, unknown>): XptTouchPins {
  const pin = (key: string, fallback: number) => {
    const value = Math.round(Number(properties[key] ?? fallback))
    return Number.isFinite(value) ? Math.max(0, Math.min(MAX_PIN_NUMBER, value)) : fallback
  }
  const bus = touchBusPinKeysForProps(properties)
  const sckPin = pin(bus.sck, 18)
  const mosiPin = pin(bus.mosi, 23)
  return {
    csPin: pin('touchCsPin', 15),
    irqPin: pin('touchIrqPin', 2),
    sckPin,
    mosiPin,
    misoPin: pin(bus.miso, 19),
    sharesPanelBus: tftTransportForProps(properties) === 'spi'
      && sckPin === pin('sckPin', 18) && mosiPin === pin('mosiPin', 23),
  }
}

/** Whether this panel's module drives an 8-bit parallel bus. */
export function tftTransportForProps(properties: Record<string, unknown>) {
  return tftTransportFor(partById(String(properties.partId ?? ''))?.display?.interface)
}

const SLIDESHOW_REACTIVE_TIMING = new Set(['beatTransitions', 'energyPacing', 'dwellsAndBursts'])

/**
 * Nodes whose disabled properties stay on the node, greyed, instead of
 * hidden. Hiding is the default because most modes leave many dead rows; a
 * slideshow's switch swaps six timing rows, and seeing the other half greyed
 * is what tells you Audio Reactive is the thing that turns it on.
 */
const SHOWS_DISABLED_PROPERTIES = new Set(['PatternSlideshow'])

/**
 * The rows a player's pattern changes leave unused: the timing while Auto
 * Change is off with no wire to turn it on, and the switch itself in a
 * Sequence, which times its own steps.
 */
function autoChangeIgnores(
  nodeType: string, key: string, properties: Record<string, unknown>, wiredInputs?: ReadonlySet<string>,
): boolean {
  if (nodeType !== 'PatternMaster' && nodeType !== 'PatternSlideshow') return false
  if (key === 'autoChange') return asSlideshowOrder(properties.order) === 'Sequence'
  return AUTO_CHANGE_TIMING.has(key) && changedOnlyByControls(properties, wiredInputs?.has('autoChange') === true)
}

/** The Music Player's Internet Radio group, which its body draws. */
export const RADIO_GROUP_KEYS: ReadonlySet<string> = new Set(['stations', 'stationPage'])

export function showsDisabledProperties(nodeType: string, key: string): boolean {
  return SHOWS_DISABLED_PROPERTIES.has(nodeType) || (nodeType === 'PatternMaster' && (key === 'autoChange' || AUTO_CHANGE_TIMING.has(key)))
}

/**
 * Whether a row applies under the node's current settings.
 *
 * `wiredInputs` names the input ports with a wire, for the few rows whose
 * meaning depends on what is plugged in rather than on another property;
 * omitted, those rows are judged on the properties alone.
 */
export function isPropertyEnabled(
  nodeType: string, key: string, properties: Record<string, unknown>, wiredInputs?: ReadonlySet<string>,
): boolean {
  if (nodeType === 'ColorTrails') return colorTrailsPropertyEnabled(key, properties, wiredInputs)
  // A part on an I2C multiplexer channel is wired to that channel's pads, not to controller pins.
  if ((key === 'sdaPin' || key === 'sclPin') && usesOffBoardI2cBus(properties)) return false
  // A touch chip with no release threshold of its own (a CAP1188) has nothing to set.
  if (nodeType === 'TouchPadInput' && key === 'releaseThreshold') return touchPadChip(properties.partId)?.releaseThreshold !== false
  // Only a chip with a choice of gain (a CAP1188) has a Sensitivity to set.
  if (nodeType === 'TouchPadInput' && key === 'sensitivity') return touchPadChip(properties.partId)?.gains !== undefined
  if (nodeType === 'PatternMaster' && key === 'bluetoothName') return properties.musicSource === 'Bluetooth'
  if (nodeType === 'PatternMaster' && RADIO_GROUP_KEYS.has(key)) return properties.musicSource === 'Internet Radio'
  // A channel the selected board does not have has no pin to wire and no load to dim.
  // A strip channel keeps its pin but not its Level.
  if (nodeType === 'PowerSwitchOutput') {
    // The first strip decides the load type: a colour strip is an RGB strip load.
    if (key === 'loadType' && pwmLoadType(pwmStripSettings(properties)) !== null) return false
    return powerSwitchPropertyEnabled(key, properties)
  }
  if (nodeType === 'RelayOutput') return relayChannelPropertyEnabled(key, properties.partId)
  // A named fixture brings its own channel list.
  if (nodeType === DMX_FIXTURE_NODE_TYPE && key === DMX_FIXTURE_COUNT_PROPERTY) return dmxFixturePartId(properties) === ''
  if (nodeType === DMX_FIXTURE_NODE_TYPE && key === 'universe') return dmxFixtureSendMode(properties) !== 'DMX line'
  if (nodeType === DMX_FIXTURE_NODE_TYPE && key === DMX_FIXTURE_TARGET_PROPERTY) return dmxFixtureSendMode(properties) === 'Art-Net'
  if (nodeType === 'KeypadInput') return keypadPinPropertyEnabled(key, properties.partId)
  // Only a passive buzzer has a pitch to set; an active one's is its own.
  if (nodeType === 'BuzzerOutput' && key === 'pitchHz') return buzzerIsPassive(properties.partId)
  if (nodeType === 'DistanceInput' && ['trigPin', 'echoPin', 'sdaPin', 'sclPin', 'i2cAddress', 'xshutPin'].includes(key)) {
    return distanceSensorTransport(properties.partId) === 'i2c'
      ? ['sdaPin', 'sclPin', 'i2cAddress', 'xshutPin'].includes(key)
      : ['trigPin', 'echoPin'].includes(key)
  }
  // An environment sensor is on the I2C bus or (a DHT22) on one data pin, never both.
  if (nodeType === 'EnvironmentInput' && ['pin', 'sdaPin', 'sclPin', 'i2cAddress'].includes(key)) {
    return (environmentTransport(properties.partId) === 'gpio') === (key === 'pin')
  }
  if (nodeType === 'LightInput' && ['pin', 'sdaPin', 'sclPin', 'i2cAddress', 'maxLux'].includes(key)) {
    const digital = lightSensorTransport(properties.partId) === 'i2c'
    return digital ? key !== 'pin' : key === 'pin'
  }
  // A segment module wires the pins its controller has and no others. Showing a
  // live DIO field beside a MAX7219 would invite wiring a pin the generated
  // sketch never drives.
  // The address is an I2C module's; a TM1637 or MAX7219 has none.
  if (nodeType === 'SegmentDisplay' && key === 'i2cAddress') return segmentControllerIsI2c(segmentControllerForProps(properties))
  if (nodeType === 'SegmentDisplay' && SEGMENT_PIN_PROPERTIES.has(key)) {
    return segmentControllerForProps(properties).pins.includes(key)
  }
  // The same rule one transport further out: a 4-pin I2C OLED has no CS, DC or
  // reset line to wire, and a 7-pin SPI one answers to no address. Offering
  // either would describe wiring the module does not have.
  if (nodeType === 'InfoDisplay') {
    const transport = oledTransportForProps(properties)
    if (OLED_PIN_PROPERTIES.has(key)) return OLED_TRANSPORT_PINS[transport].includes(key)
    if (key === 'i2cAddress') return transport === 'i2c'
  }
  // Every colour-panel pin property either transport can wire, so a line one
  // transport does not have is hidden rather than left enabled by falling past
  // the gate. Derived from the transport map: listing the two SPI groups here
  // meant the parallel lines were not covered and showed on every SPI panel.
  if (nodeType === 'TransportDisplay' && TFT_PIN_PROPERTIES.has(key)) {
    return transportDisplayPinKeysForProps(properties).includes(key)
  }
  // The board's one network identity: a static address only counts with DHCP off.
  if (nodeType === 'Board' && isBoardStaticAddressKey(key)) return properties.useDhcp === false
  if (nodeType === 'StreamOutput') {
    const network = streamUsesNetwork(properties)
    if (key === 'host' || key === 'port') return network
    if (key === 'baud') return !network
  }
  // DMX512's wiring is the transceiver's, on the bench; only the UDP port is the node's.
  if (nodeType === 'DMXInput' && key === 'udpPort') return dmxUsesNetwork(properties)
  if (nodeType === 'RTCInput') {
    if (key === 'ntpServer') return String(properties.timeSource ?? 'Compile Time') === 'NTP'
    // NTP and a clock module both keep UTC; the zone turns it into local time.
    if (key === 'timeZone') return ['NTP', 'DS3231'].includes(String(properties.timeSource ?? 'Compile Time'))
    if (key.startsWith('start')) return String(properties.timeSource ?? 'Compile Time') === 'Manual'
  }
  if (nodeType === 'ScheduleTrigger') {
    if (key === 'end') return String(properties.scheduleMode ?? 'Window') === 'Window'
    if (key === 'monday' || key === 'tuesday' || key === 'wednesday' || key === 'thursday' || key === 'friday' || key === 'saturday' || key === 'sunday') {
      return String(properties.dayMode ?? 'Every day') === 'Custom'
    }
  }
  if (nodeType === 'FourierEpicycles' && key === 'customPoints') {
    return properties.outline === 'custom'
  }
  // Max harmonics bounds a wired Harmonics; a fixed one sizes the table itself.
  if (nodeType === 'FourierEpicycles' && key === 'maxHarmonics') {
    return !wiredInputs || wiredInputs.has('harmonics')
  }
  // Exact copies whole pixels: it has no scale and samples nothing.
  if (nodeType === 'FrameTransform' && (key === 'scale' || key === 'scaleRate' || key === 'edgeMode' || key === 'sampling')) {
    return frameTransformMode(properties.mode) === 'smooth'
  }
  if (nodeType === 'Wave' && (key === 'frequency' || key === 'bpm')) {
    return (key === 'bpm') === (properties.rateUnit === 'BPM')
  }
  if (nodeType === 'Fire' && key === 'intensity') {
    return properties.fireStyle !== 'fire2012'
  }
  if (nodeType === 'Noise' && key === 'worleyMode') {
    return properties.noiseType === 'worley'
  }
  if (nodeType === 'Noise' && key === 'octaves') {
    return ['fbm', 'inoise8'].includes(String(properties.noiseType ?? 'fbm'))
  }
  if (nodeType === 'Noise' && (key === 'frequency' || key === 'orientation')) {
    return properties.noiseType === 'gabor'
  }
  if (nodeType === 'FieldNoise' && key === 'worleyMode') {
    return properties.noiseType === 'worley'
  }
  if (nodeType === 'FieldNoise' && key === 'octaves') {
    return ['fbm', 'simplex'].includes(String(properties.noiseType ?? 'fbm'))
  }
  if (nodeType === 'FieldNoise' && (key === 'frequency' || key === 'orientation')) {
    return properties.noiseType === 'gabor'
  }
  if (nodeType === 'FieldMath' && key === 't') {
    return properties.fieldOp === 'mix'
  }
  if (nodeType === 'GradientField' && key === 'angle') {
    return properties.gradientType !== 'radial'
  }
  if (nodeType === 'FractalField' && (key === 'cRe' || key === 'cIm')) {
    return properties.fractalType === undefined || properties.fractalType === 'julia'
  }
  if (nodeType === 'Gauge') {
    const style = properties.gaugeStyle ?? 'bar'
    const round = style === 'ring' || style === 'arc'
    if (key === 'direction' || key === 'thickness') return !round
    if (key === 'ringLeds' || key === 'arcStart') return round
    if (key === 'arcSweep') return style === 'arc'
    if (key === 'segments') return style !== 'dot'
  }
  if (nodeType === 'Automaton') {
    if (key === 'rule') return properties.automatonType === undefined || properties.automatonType === 'elementary'
    if (key === 'states' || key === 'threshold') return properties.automatonType === 'cyclic'
    if (key === 'spawn') return properties.automatonType === 'sand'
  }
  if (nodeType === 'Sunrise') {
    if (key === 'progress') return properties.mode === 'manual'
    if (key === 'duration' || key === 'start' || key === 'trigger') return properties.mode !== 'manual'
  }
  if (nodeType === 'StringParticles') {
    // Match reads the track off the LED output, so the node's own are the override.
    if (key === 'track') return ledSource(properties.ledSource) === 'custom'
    if (key === 'ringLeds') return ledSource(properties.ledSource) === 'custom' && properties.track === 'ring'
    if (key === 'bed') return properties.mode === 'meteors'
    if (key === 'trigger') return properties.mode === 'meteors'
  }
  // Solid takes the colour; every other colour mode reads the palette.
  if (nodeType === 'Boids') {
    const palette = BOID_PALETTE_MODES.has(String(properties.colorMode ?? 'solid'))
    if (key === 'palette' || key === 'paletteIn') return palette
    if (key === 'color' || key === 'r' || key === 'g' || key === 'b') return !palette
  }
  // As on the LED output, the network JSON is read only by the custom preset.
  if (nodeType === 'NetworkRipple' && (key === 'networkPreset' || key === 'ledsPerEdge')) {
    return ledSource(properties.ledSource) === 'custom'
  }
  if (nodeType === 'NetworkRipple' && key === 'network') {
    return ledSource(properties.ledSource) === 'custom' && properties.networkPreset === 'custom'
  }
  if (nodeType === 'Path' && key === 'customPoints') {
    return properties.pathShape === 'custom'
  }
  // A named preset fixes both rates, so their knobs, and any wire into them,
  // do nothing until the preset is Custom again.
  if (nodeType === 'ReactionDiffusion' && (key === 'feed' || key === 'kill')) {
    return reactionDiffusionPreset(properties.rdPreset) === 'custom'
  }
  if (nodeType === 'PerformanceGenerator' && key === 'fixedPalette') {
    return String(properties.paletteMode ?? 'mood') === 'fixed'
  }
  if (nodeType === 'StereoVuMeter') {
    if (key === 'cycleInterval') return properties.visualizationPolicy !== 'Manual'
    // A clock line only exists on an SPI chipset, as on the LED output.
    if (key === 'leftClockPin' || key === 'rightClockPin') return SPI_CHIPSETS.has(String(properties.chipset ?? 'WS2812B'))
  }
  if (nodeType === 'Image') {
    // Playback controls only apply once an animation (not a still) is loaded.
    if (key === 'playbackRate' || key === 'loop') return properties.animation != null
  }
  if (nodeType === 'Shape') {
    const shape = String(properties.shape ?? 'polygon')
    if (key === 'sides')  return shape === 'polygon'
    if (key === 'aspect') return shape === 'rect' || shape === 'ellipse'
    // Fill colour is unused when only the outline is drawn.
    if (key === 'fill')   return properties.filled === true
  }
  if (nodeType === 'ShapeField') {
    const shape = String(properties.shape ?? 'ellipse')
    const mode = String(properties.fieldMode ?? 'fill')
    if (key === 'sides') return shape === 'polygon'
    if (key === 'aspect') return shape === 'ellipse' || shape === 'rect'
    if (key === 'petals') return shape === 'rose'
    if (['symmetry', 'n1', 'n2', 'n3', 'a', 'b'].includes(key)) return shape === 'superformula'
    if (key === 'softness') return mode === 'fill'
    if (key === 'range') return mode === 'distance' || mode === 'falloff'
  }
  if (nodeType === 'SliceTiling' && (key === 'bits' || key === 'bitsB')) {
    return properties.preset === 'custom'
  }
  if (nodeType === 'Wireframe3D' && key === 'perspectiveStrength') {
    return properties.projection === 'perspective'
  }
  if (nodeType === 'ClockDisplay') {
    const mode = String(properties.displayMode ?? 'Digital HH:MM')
    const analog = mode === 'Analog' || mode === 'Analog + Date'
    // Scale with matrix sizes the analogue face, so it goes with Radius.
    if (key === 'radius' || key === 'scaleWithMatrix') return analog
    if (key === 'hAlign' || key === 'vAlign') return !analog
    // Plain Analog draws no digits; Analog + Date draws the date at Size, in Font.
    if (key === 'size' || key === 'font') return mode !== 'Analog'
  }
  if (nodeType === 'Timer' && key === 'durationSec') return properties.mode !== 'Stopwatch'
  if (nodeType === 'MatrixOutput') {
    // A named LED product owns these; the node shows the part's value (state/output/ledProduct.ts).
    if (ledPropertyLocked(properties, key)) return false
    if (key === 'routeX' || key === 'routeY') return properties.routeMode === 'crop'
    // The form decides which of this node's ~40 properties are even questions.
    const form = outputForm(properties)
    const hub75 = form === 'hub75'
    const linear = isLinearForm(form)
    // Chain forms are a length; a matrix and a panel are a grid.
    if (key === 'ledCount') return linear && !usesNetwork(properties)
    if (key === 'width' || key === 'height') return !linear
    if (key === 'ringStartAngle' || key === 'ringDirection') return form === 'ring'
    if (key === 'corkscrewTurns' || key === 'corkscrewStartAngle' || key === 'corkscrewDirection'
      || key === 'corkscrewDiameterMm' || key === 'corkscrewHeightMm') return form === 'corkscrew'
    // HUB75 is a form, so its chipset is implied rather than chosen.
    if (key === 'chipset') return !hub75
    const spi = !hub75 && SPI_CHIPSETS.has(String(properties.chipset ?? 'WS2812B'))
    // HUB75 is driven over its own pin ribbon via a DMA library, not FastLED's
    // addLeds<>() — the single data pin, wire colour order and per-pixel
    // serpentine all stop applying.
    if (key === 'dataPin' || key === 'colorOrder') return !hub75
    // Stays editable while it names an extender, so a chipset change that
    // made the choice invalid can still be undone from the field itself.
    if (key === 'dataLinkPartId') return (!hub75 && !spi) || dataLinkPartId(properties) !== ''
    // Serpentine zig-zags alternate *rows*, which a one-row form does not have.
    if (key === 'serpentine') return !hub75 && !linear
    // Only an LED matrix has a corner and a direction to choose, and a custom
    // map states every LED outright.
    if (key === 'startCorner' || key === 'firstRun') return matrixWiringApplies(properties)
    // The clock pin and its rate only exist on SPI chipsets.
    if (key === 'clockPin' || key === 'dataRateMhz') return spi
    // Only an RGBW strip has a white diode to fill.
    if (key === 'rgbwMode') return !hub75 && properties.chipset === RGBW_CHIPSET
    // A choice only where the chipset is sold at more than one voltage (a WS2811).
    if (key === 'supplyVolts') return !hub75 && ledRailOptionsVolts(properties.chipset ?? 'WS2812B').length > 1
    if (key.startsWith('hub75')) {
      if (key === 'hub75EPin') return hub75 && properties.hub75WideScan === true
      return hub75
    }
    // Render resolution is a matrix-panel choice: a chain has no 2 x 2 block to
    // average down or second axis to save on, and HUB75 resamples neither way.
    if (key === 'renderResolution') return form === 'matrix'
    // A HUB75 driver brightens through a curve of its own (ledOutputGamma).
    if (key === 'outputGamma') return !hub75
    if (key === 'layout') return !linear
    if (key === 'tilesX' || key === 'tilesY' || key === 'tileSerpentine' || key === 'tileRotations')
      return !linear && properties.layout === 'panels'
    if (key === 'customXYMap') return !linear && properties.layout === 'custom'
    // A positioned layout is a string-only choice, and its sub-settings only
    // matter once it is chosen.
    if (key === 'stripLayout') return form === 'strip'
    if (key === 'positionsWidth' || key === 'positionsHeight') return usesPositions(properties)
    if (key === 'positionsPreset') return usesPositions(properties) && !usesNetwork(properties)
    if (key === 'positions') return usesPositions(properties) && !usesNetwork(properties) && properties.positionsPreset !== 'catenary'
    if (key === 'positionsMmPerUnit') return usesPositions(properties) && (usesNetwork(properties) || properties.positionsPreset !== 'catenary')
    if (key === 'networkPreset' || key === 'ledsPerEdge') return usesNetwork(properties)
    if (key === 'network') return usesNetwork(properties) && properties.networkPreset === 'custom'
  }
  if (nodeType === 'Mirror') {
    // Radial folds into wedges, which have no single partner to glow with.
    const radial = properties.mirrorMode === 'radial'
    if (key === 'glow') return !radial
    if (key === 'glowAmount') return mirrorGlows(properties, wiredInputs)
    if (key === 'segments' || key === 'rotation' || key === 'spin') return radial
  }
  if (nodeType === 'Trigger') {
    const op = String(properties.triggerOp ?? 'debounce')
    switch (key) {
      case 'initialState': return op === 'toggle'
      case 'stableTime': return op === 'debounce'
      case 'holdTime':   return op === 'oneShot'
      case 'divideBy':   return op === 'pulseDivider'
      case 'delayTime':  return op === 'delay'
    }
  }
  if (nodeType === 'GeometryField') {
    const ft = String(properties.formulaType ?? 'fibonacciSpiral')
    switch (key) {
      case 'turns':
      case 'tightness':
      case 'bandWidth':
        return ft === 'fibonacciSpiral'
      case 'density':
      case 'phase':
        return ft === 'goldenTiling'
      case 'freqA':
      case 'freqB':
      case 'thickness':
        return ft === 'lissajousField'
    }
  }
  if (autoChangeIgnores(nodeType, key, properties, wiredInputs)) return false
  // Audio Reactive turns on the timing that listens; the hold always applies.
  if (nodeType === 'PatternSlideshow') {
    // A wired Audio Reactive can turn on at any moment, so its rows stay live.
    const reactive = properties.audioReactive === true || wiredInputs?.has('audioReactive') === true
    // Beat Transitions waits on a beat and Energy Pacing measures a level, so
    // each row is live only once the wire that feeds it is plugged in: Beat
    // or Audio for the one, Audio for the other. The resolver and both
    // engines treat an unfed switch the same way (slideshowSettings).
    if (key === 'beatTransitions') return reactive && (!wiredInputs || wiredInputs.has('beat') || wiredInputs.has('audio'))
    if (key === 'energyPacing') return reactive && (!wiredInputs || wiredInputs.has('audio'))
    if (SLIDESHOW_REACTIVE_TIMING.has(key)) return reactive
  }
  if (nodeType === 'Transition') {
    const tt = String(properties.transitionType ?? 'crossfade')
    switch (key) {
      case 'direction': return tt === 'wipe' || tt === 'push'
      case 'axis':      return tt === 'blinds' || tt === 'curtain'
      case 'tileSize':  return tt === 'checkerboard'
      case 'count':     return tt === 'blinds'
      case 'turns':     return tt === 'spiral'
    }
  }
  // Frequency Band reads Low and High only on its Custom band.
  if (nodeType === 'FrequencyBand' && (key === 'lowHz' || key === 'highHz')) {
    return properties.band === undefined || properties.band === 'Custom'
  }
  // Audio → Hue reads Hue Start and Span on Balance, the weights on Weighted Sum.
  if (nodeType === 'AudioHue') {
    const weighted = properties.mode !== 'balance'
    if (key === 'bassWeight' || key === 'midsWeight' || key === 'trebleWeight') return weighted
    if (key === 'hueStart' || key === 'hueSpan') return !weighted
  }
  // Beat Flash and Dance Flash read their R, G, B or their palette, as Color
  // chooses; Gravity Well too, with Palette its default.
  if (nodeType === 'BeatFlash' || nodeType === 'DanceFlash' || nodeType === 'GravityWell') {
    const palette = (properties.colorSource ?? (nodeType === 'GravityWell' ? 'palette' : 'solid')) === 'palette'
    if (key === 'palette') return palette
    if (key === 'r' || key === 'g' || key === 'b') return !palette
  }
  // Ember Pulse reads its palette only on Palette; Heat is the HeatColor ramp.
  if (nodeType === 'EmberPulse' && key === 'palette') return properties.colorSource === 'palette'
  if (nodeType === 'SpectrumVisualizer') {
    const style = String(properties.style ?? 'Bars')
    const threeBand = style === 'Three Band'
    if (key === 'waterfallSpeed') return style === 'Waterfall'
    if (key === 'peakHold' || key === 'peakGravity') return style !== 'Waterfall' && !threeBand
    // Three Band eases its unwired bands with Smoothing; it has no Tilt.
    if (key === 'tilt') return !threeBand
    if (key === 'reactivity' || key === 'speed' || key === 'mirror') return threeBand
  }
  if (nodeType === 'FrameWarp' && key === 'motionSpeed') return String(properties.motion ?? 'swirl') !== 'none'
  if (nodeType === 'FrameFeedback') {
    const mode = String(properties.feedbackTransform ?? 'none')
    switch (key) {
      case 'offsetX':
      case 'offsetY':
        return mode === 'translate'
      case 'angle':
        return mode === 'rotate' || mode === 'zoomTurn'
      case 'scale':
        return mode === 'scale' || mode === 'zoomTurn'
    }
  }
  if (nodeType === 'Particles') {
    // A removed mode (orbit, confetti) runs as fountain, so it gates as one.
    const pt = particleMode(properties.particleType)
    switch (key) {
      // Fixed-population modes size their pool directly from `count`,
      // decoupled from spawn `rate`.
      case 'count':   return PARTICLE_COUNT_MODES.has(pt)
      // Modes that spawn across (part of) the matrix width.
      case 'spread':  return PARTICLE_SPREAD_MODES.has(pt)
      // Modes with a built-in vertical acceleration constant.
      case 'gravity': return PARTICLE_GRAVITY_MODES.has(pt)
      // Modes with a floor-bounce restitution constant.
      case 'bounce':  return PARTICLE_BOUNCE_MODES.has(pt)
      // Spawning modes; comet, meteor and the fixed-count ones never read it.
      case 'rate':    return particleModeUsesRate(pt)
      // Modes whose particles fade; snow, bubbles and the steady ones do not.
      case 'decay':   return particleModeUsesDecay(pt)
    }
  }
  if (nodeType === 'FormulaPoints') {
    const ft = String(properties.formulaType ?? 'phyllotaxis')
    switch (key) {
      // Time-driven variants — the others churn from `count` iterations/frame
      // instead, so `speed` doesn't apply.
      case 'speed':
        return ft === 'phyllotaxis' || ft === 'lissajousPath' || ft === 'rosePath'
      // Points-per-frame variants.
      case 'count':
        return ft === 'phyllotaxis' || ft === 'logisticMap' || ft === 'attractor'
      // Trail/accumulate variants (own a persistent, fading render buffer).
      case 'trail':
        return ft === 'lissajousPath' || ft === 'rosePath' || ft === 'attractor'
      case 'freqA':
      case 'freqB':
        return ft === 'lissajousPath'
      case 'petals':
        return ft === 'rosePath'
      case 'chaos':
        return ft === 'logisticMap'
      case 'preset':
        return ft === 'attractor'
    }
  }
  // Enabled does not gate the overlay's settings: they stay visible while it is
  // off, so the burst can be set up before it is switched on. Only a random
  // pick replaces the fixed value it stands in for.
  if (nodeType === 'PlayerParticles') {
    if (key === 'color') return properties.randomColor !== true
    if (key === 'style') return properties.randomStyle !== true
  }
  return true
}
