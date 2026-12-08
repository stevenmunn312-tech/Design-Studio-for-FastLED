import { expandGroups } from '../state/expandGroups'
import type { StudioNode, StudioEdge } from '../state/graphStore'
import { unresolvedSketchNotice, withoutUnresolved } from '../build/parts/partResolution'
import type { GroupRegistry } from '../state/graphEvaluator'
import { resolvePaletteId, paletteCppRef, customPaletteDeclarationsCpp } from '../state/palettes/paletteCatalog'
import { scalarControlCpp, MAP_FLOAT_CPP } from './scalarControlCpp'
import { KELVIN_TO_RGB_CPP } from './helpers/kelvinCpp'
import { CPP_SHIM_HELPERS } from '../nodes/shared/fastledShims'
import { displayTextCppHelpers } from './displays/displayTextCpp'
import {
  type SegmentDisplayEmit,
  SEGMENT_DISPLAY_CPP_FORWARD,
  segmentDisplayHelpersCpp, segmentDisplayHelperProfile,
  segmentDisplayGlobalCpp,
} from './displays/segmentDisplayCpp'
import { networkSketchCpp, networkUsedIn } from './peripherals/networkCpp'
import { powerLimitSetupCpp } from './output/powerLimitCpp'
import { environmentTransport } from '../state/peripherals/environmentSensor'
import { segmentControllerFor, segmentControllerIsI2c } from '../state/displays/segmentDisplay'
import { partById } from '../build/parts/partCatalogue'
import { moduleClocks, rtcModuleDevice, rtcModuleIn } from '../state/peripherals/rtcModule'
import { protectedSwitchSpec } from '../state/peripherals/powerSwitch'
import { boardSyncGlobalsCpp, boardSyncIdentity, boardSyncServiceCallCpp, clockSyncRoleIn } from './peripherals/boardSyncCpp'
import { boardLinkFirmware, boardLinkPlan, boardLinkSends } from './peripherals/espNowLinkCpp'
import { boardLinkControlsSendExpr } from './peripherals/boardLinkControlsCpp'
import { BOARD_LINK_IN_NODE_TYPE, BOARD_LINK_OUT_NODE_TYPE, boardLinkPropertiesOf } from '../build/boardLinks'
import { getBoardLinkKey } from '../state/peripherals/boardLinkKey'
import { wiredNetworkIn } from '../state/peripherals/ethernetModule'
import {
  NODE_LIBRARY,
  resolveNodeNumericProperties,
  HUB75_CHIPSET,
  oledTransportForProps,
  inputClampRange,
  isPaletteBuilderNodeType,
  nodeDisplayLabel,
  bypassPort,
  SPI_CHIPSETS,
  FLOAT_TO_BOOL_THRESHOLD,
  isSinkDefinition,
} from '../state/nodeLibrary'
import { ledOutputManualExprs, withOutputGammaTables } from './output/ledOutputRuntimeCpp'
import { LED_OUTPUT_ACTION_PORTS, ledOutputStatus, LED_OUTPUT_RUNTIME_DEFAULT } from '../state/output/ledOutputRuntime'
import { type PlayerControlButtonEmit, PLAYER_CONTROLS_CPP, ledOutputLatchGlobalCpp } from './player/playerControlsCpp'
import { type IrRemoteProjectNode, irRemoteProjectEmission } from './peripherals/irRemoteCpp'
import { type MidiDinReader, midiDinEmission } from './peripherals/midiDinCpp'
import { firmwareUartPorts } from '../build/pins/uartAssignment'
import { DMX_LEVEL_CPP, dmxSenderEmission } from './peripherals/dmxSenderCpp'
import { dmxNetworkSenderEmission } from './peripherals/dmxNetworkSenderCpp'
import { boardNetworkIdentity, networkBoardIn } from '../state/peripherals/boardNetwork'
import { gpioExpanderSketchCpp } from './peripherals/gpioExpanderCpp'
import { adcExpanderSketchCpp } from './peripherals/adcExpanderCpp'
import { i2cMultiplexerGlobalsCpp } from './peripherals/i2cMultiplexerCpp'
import { adcExpanderEmitsFor, gpioExpanderEmitsFor, i2cBusBehind } from './peripherals/pinProvidersCpp'
import { i2cMultiplexerLinks, muxChannelRef, opensChannelAtLoopLines } from '../state/peripherals/i2cMultiplexer'
import { dmxArtNetDestinations, dmxNetworkSlots, dmxNetworkUniverses, dmxSentFixtures, dmxSentSlots } from '../state/peripherals/dmxFixture'
import { midiInterfaceIn } from '../state/peripherals/midiSource'
import { dmxTransceiverIn } from '../state/peripherals/dmxTransceiver'
import { type MasterSpeedEmit, masterClockLoopCpp, masterSpeedUpdateCpp } from './player/masterSpeedCpp'
import { clampMasterSpeed, MASTER_SPEED_DEFAULT, MASTER_SPEED_MIN, MASTER_SPEED_MAX } from '../state/player/masterSpeed'
import { boardSendsBlockInterrupts, loopPacingCpp, withLoopPacing } from './loopPacing'
import { withLedDriver } from './output/ledDriverCpp'
import { selectedLedDriver } from '../build/ledDriverSelection'
import {
  type InfoDisplayEmit,
  INFO_DISPLAY_CPP_FORWARD,
  infoDisplayHelpersCpp, infoDisplayHelperProfile,
  infoDisplayGlobalCpp,
  infoDisplayStartupStageBatchCpp,
} from './displays/infoDisplayCpp'
import {
  type TftDisplayEmit,
  TFT_DISPLAY_CPP_INCLUDES,
  TFT_DISPLAY_CPP_FORWARD,
  tftDisplayHelpersCpp,
  tftDisplayHelperProfile,
  tftDisplayGlobalCpp,
} from './displays/tftDisplayCpp'
import { type TftTouchEmit, TFT_TOUCH_CPP_HELPERS, RESISTIVE_TOUCH_CPP_HELPERS, tftTouchGlobalCpp } from './displays/tftTouchCpp'
import {
  customDisplayLvglTapExpression,
  type CustomDisplayLvglEmit,
  CUSTOM_DISPLAY_LVGL_INCLUDE,
  CUSTOM_DISPLAY_LVGL_FORWARD,
  CUSTOM_DISPLAY_LVGL_HELPERS,
  CUSTOM_DISPLAY_LVGL_HUE_COLOR_CPP,
  CUSTOM_DISPLAY_LVGL_NAVIGATION_CPP,
  CUSTOM_DISPLAY_LVGL_TEXT_ENTRY_CPP,
  CUSTOM_DISPLAY_LVGL_CHART_CPP,
  CUSTOM_DISPLAY_LVGL_TEXT_FIT_CPP,
  CUSTOM_DISPLAY_LVGL_SPECTRUM_CPP,
  CUSTOM_DISPLAY_LVGL_TIMING_CPP,
  customDisplayLvglGlobalCpp,
  customDisplayNeedsKeyboard,
  customDisplayNeedsNavigation,
  customDisplayLvglInitCpp,
  customDisplayLvglTimingSetupCpp,
  customDisplayLvglTimingLoopCpp,
} from './displays/customDisplayLvglCpp'
import { RANGE_SCALE_LOG_CPP } from '../state/rangeScale'
import {
  type CustomDisplayPanelEmit,
  customDisplayPanelGlobalCpp,
  customDisplayPanelHelpersCpp,
} from './displays/customDisplayPanelCpp'
import { parseDisplayWidgetPortId } from '../state/displays/displayRegistry'
import { customDisplayMountPlan, displayRuntimeId } from '../state/displays/mountedDisplays'
import { toggleWidgetSource } from '../state/displays/designControlBundle'
import { customDisplayAssetsCpp } from './displays/customDisplayAssetsCpp'
import { buildXYTable } from '../state/output/xyLayout'
import {
  outputMirrorLeaders,
  outputRoutes,
  compositionDims,
  outputRenderPasses,
  leadingOutputRoutes,
} from '../state/output/outputRouting'
import { outputForm, isLinearForm, outputCanvasDims, outputLedTotal } from '../state/output/ledOutputForm'
import { halfDim, renderScaleHalf, wantsSupersample } from '../state/output/renderScale'
import { SHAPE_COUNT_MACRO, shapeCountDefineCpp, shapeMapFor, shapeTableCpp, shapeTableName } from './output/shapeMapCpp'
import { selectedPhysicalBoardProfile } from '../build/boards/boardProfiles'
import {
  boardSupportsTelemetry,
  TELEMETRY_GLOBALS_CPP,
  TELEMETRY_SERIAL_BEGIN_CPP,
  TELEMETRY_LOOP_BEGIN_CPP,
  TELEMETRY_REPORT_CPP,
  timedNodeBlock,
  withTelemetryGlobals,
} from './deviceTelemetryCpp'
import { distinctTelemetryLabels, telemetryNodeMapLine } from '../state/upload/deviceTelemetry'
import { rtcI2cPinsForProfile } from '../build/pins/rtcPins'
import { powerMonitorHelperCpp, powerMonitorSetupCpp } from './peripherals/powerMonitorCpp'
import { DMX_RECEIVER_HELPER_CPP, DMX_RECEIVER_INCLUDES_CPP } from './peripherals/dmxReceiverCpp'
import { presenceSensorSetupCpp, PRESENCE_SENSOR_HELPER_CPP } from './peripherals/presenceSensorCpp'
import { TEMPERATURE_SENSOR_HELPER_CPP } from './peripherals/temperatureSensorCpp'
import { DISTANCE_SENSOR_HELPER_CPP, distanceSensorLibraryInclude } from './peripherals/distanceSensorCpp'
import { JOYSTICK_HELPER_CPP } from './peripherals/joystickCpp'
import { ANALOG_SENSOR_HELPER_CPP } from './peripherals/analogSensorCpp'
import { ANALOG_SENSOR_NODE_TYPE } from '../state/peripherals/analogSensor'
import { keypadHelpersFor, keypadScansOnController } from './peripherals/keypadCpp'
import { motionVectorHelperBlocksCpp } from './peripherals/motionVectorCpp'
import { touchPadHelperBlocksCpp } from './peripherals/touchPadCpp'
import { lightSensorSetupCpp, lightSensorHelperBlocksCpp } from './peripherals/lightSensorCpp'
import { environmentSensorForwardsCpp, environmentSensorHelperBlocksCpp } from './peripherals/environmentSensorCpp'
import { lightSensorTransport } from '../state/peripherals/lightSensor'
import { distanceSensorTransport, i2cDistanceBusPeers } from '../state/peripherals/distanceSensor'
import { controllerSettings, i2cClockHz, ledPropsWithController } from '../build/controllerSettings'
import { withI2cClock } from './peripherals/wireBeginCpp'
import { sanitizePin } from './hardwarePins'
import { resolveAudioCapabilitySource } from '../state/audio/audioCapabilities'
import { amplifierIdleCpp } from './audio/amplifierIdle'
import { TRANSITION_3D_HELPERS_CPP } from './helpers/transitionHelperCpp'
import { FRAME_SAMPLE_HELPER_CPP } from './helpers/frameSampleHelperCpp'
import { SDF_HELPER_CPP } from './helpers/sdfHelperCpp'
import { LATTICE_HELPER_CPP, LATTICE_CPP_FORWARD, WORLEY_HASH_CPP } from './helpers/latticeHelperCpp'
import { HUE_MIX_HELPER_CPP } from './helpers/hueMixHelperCpp'
import { HSV_HELPER_CPP } from './helpers/hsvHelperCpp'
import { WRAP_X_HELPER_CPP } from './helpers/wrapXHelperCpp'
import { TRUCHET_HELPER_CPP } from './helpers/truchetHelperCpp'
import { TURING_HELPER_CPP } from './helpers/turingHelperCpp'
import { ATAN16_HELPER_CPP, LATTICE_Q12_CPP } from '../nodes/shared/integerPatterns'
import { FLUID_HELPER_CPP } from './helpers/fluidHelperCpp'
import { pressSourceBounces } from '../state/player/pressSource'
import { FOURIER_HELPER_CPP } from './helpers/fourierHelperCpp'
import { SIMPLEX_HELPER_CPP } from './helpers/simplexHelperCpp'
import { SYMMETRY_HELPER_CPP } from './helpers/symmetryHelperCpp'
import {
  type StereoVuEmit,
  STEREO_VU_CPP_FORWARD,
  stereoVuBuiltInPaletteId,
  stereoVuGlobalCpp,
  stereoVuHelpersCpp,
  stereoVuNeeds,
  stereoVuPins,
  stereoVuRailSetupOptions,
} from './audio/stereoVuMeterCpp'
import { audioEngineForGraph } from './audio/audioEngineCpp'
import { safeId, cppComment, floatLit } from './cppLiterals'
import { hub75HardwareFromProps, hub75IncludesCpp, hub75GlobalsCpp, hub75SetupCpp } from './output/hub75Cpp'
import {
  ledHardwareFromProps,
  overclockDefineCpp,
  psramBufferDecl,
  PSRAM_ALLOC_CPP,
  fastledSetupCpp,
} from './output/ledHardwareCpp'
import { RTC_CPP_FORWARD, rtcHelperCpp, rtcChipHelperCpp } from './peripherals/rtcCpp'
import { AUDIO_EMITTERS } from '../nodes/audio/codegen'
import { AUDIO_REACTIVE_EMITTERS } from '../nodes/audioReactive/codegen'
import { CODE_EMITTERS } from '../nodes/code/codegen'
import { COLOR_EMITTERS } from '../nodes/color/codegen'
import { COMPOSITE_EMITTERS } from '../nodes/composite/codegen'
import { FIELD_EMITTERS } from '../nodes/field/codegen'
import { GENERATIVE_EMITTERS } from '../nodes/generative/codegen'
import { GRAPH_EMITTERS } from '../nodes/graph/codegen'
import { INPUT_EMITTERS } from '../nodes/input/codegen'
import { MATH_EMITTERS } from '../nodes/math/codegen'
import { OUTPUT_EMITTERS } from '../nodes/output/codegen'
import { SHAPES_EMITTERS } from '../nodes/shapes/codegen'
import { SHOW_EMITTERS } from '../nodes/show/codegen'
import { SIGNAL_EMITTERS } from '../nodes/signal/codegen'
import { SIMULATIONS_EMITTERS } from '../nodes/simulations/codegen'
import type { BufferUse, GenerateCppOptions, SketchEmitContext, NodeEmitter } from './emitContext'
import { bufferAliasCpp, bufferDeclCpp } from './renderBuffers'
import { type EmittedNodeBlock, firstFrameOnlyCpp, frameInvariantNodeIds, frozenNodeIds } from './frameInvariance'
import { shareScratchBuffers } from './scratchSharing'
import { finishCpp } from './cppCleanup'
import { withQualifiedMinMax } from './cppMinMax'
import { boardCppFacts, specializeCpp } from './cppSpecialize'
import { withBootEntropy } from './bootEntropyCpp'
import { SHOW_PIPELINE_NOTES } from '../nodes/show/codegen'
import { SERIAL_DEBUG_INPUT_TYPES } from './controlInputCpp'
export { PSRAM_ALLOC_CPP, psramBufferDecl, ledHardwareFromProps, overclockDefineCpp, fastledSetupCpp } from './output/ledHardwareCpp'
export type { LedHardware } from './output/ledHardwareCpp'
export { hub75HardwareFromProps, hub75IncludesCpp, hub75GlobalsCpp, hub75DisplayVar, hub75BlitRowsCpp, hub75SetupCpp } from './output/hub75Cpp'
export type { Hub75VirtualGrid, Hub75Hardware } from './output/hub75Cpp'
export { audioEngineForGraph } from './audio/audioEngineCpp'
export { cppComment } from './cppLiterals'

/** Topological sort: dependencies before dependents */
function topoSort(nodes: StudioNode[], edges: StudioEdge[]): StudioNode[] {
  const nodeMap = new Map(nodes.map((n) => [n.id, n]))
  const parents = new Map<string, string[]>()
  for (const n of nodes) parents.set(n.id, [])
  for (const e of edges) {
    if (e.source && e.target) parents.get(e.target)?.push(e.source)
  }

  const visited = new Set<string>()
  const result: StudioNode[] = []

  function visit(id: string) {
    if (visited.has(id)) return
    visited.add(id)
    for (const p of parents.get(id) ?? []) visit(p)
    const n = nodeMap.get(id)
    if (n) result.push(n)
  }

  for (const n of nodes) visit(n.id)
  return result
}

/**
 * Keep only the nodes that can actually reach an LED output.
 *
 * `topoSort` walks the whole canvas, and `emit()` ran over every node it
 * returned — so a parked pattern or an abandoned branch still got a
 * `buf_`/`field_` global *and* its full render code in `loop()`, executing
 * every frame after `FastLED.show()` on pixels nothing displays. Walking
 * backward from the outputs first makes the sketch contain only what feeds
 * them, which is also the assumption `estimateFirmwareRam` already documents
 * (src/utils/validateGraph.ts).
 *
 * Every MatrixOutput is a root, mirrors included — an output with nothing
 * wired into it still has to be set up. With no output at all there is nothing
 * to walk back from, so the graph is left alone and validation reports it.
 */
/**
 * Auxiliary displays, which are codegen terminals in their own right rather
 * than steps toward an LED frame.
 *
 * Derived rather than listed. A workbench-owned part that carries signal but
 * publishes no output port is, by definition, something the graph feeds and
 * nothing reads — which is exactly what a terminal is. Listing them instead
 * meant a new display could be added everywhere else and still be pruned out
 * of the sketch, dark on a board that compiled and uploaded cleanly.
 */
/*
 * Every terminal in the library.
 *
 * Ordinary sinks are inputs with no outputs. Output-category nodes with inputs
 * remain terminals when they publish touch intent, so displays, `MatrixOutput`
 * and Master Speed all arrive here without being named. The rule was narrower once — workbench-owned parts
 * only — and a sink outside that class would be walked back from nothing and
 * pruned out of the sketch along with everything feeding it, which is how a
 * configured display used to vanish from a build.
 */
const TERMINAL_NODE_TYPES = new Set([
  ...NODE_LIBRARY
    .filter(isSinkDefinition)
    .map((def) => def.type),
  // A value this board sends over a board link: nothing on this board reads
  // it, so without being a root it and its sources would be pruned.
  BOARD_LINK_OUT_NODE_TYPE,
])

/**
 * Golden ratio for a FormulaPattern/FieldFormula expression that uses PHI,
 * matching formulaLang.ts's MATH_CONSTANTS.PHI. One constant, because the show
 * generator lifts it out of a pattern's sketch by its exact text.
 */
import { PHI_DEFINE_CPP } from './graphControlNodesCpp'
export { PHI_DEFINE_CPP }

function reachableFromOutputs(nodes: StudioNode[], edges: StudioEdge[]): StudioNode[] {
  const outputs = nodes.filter((n) => n.data.nodeType === 'MatrixOutput')
  if (outputs.length === 0) return nodes
  // Board carries no ports — it is the target authority codegen reads as
  // configuration (selectedPhysicalBoardProfile), so it is never "unreachable".
  //
  // An auxiliary display is a root too. It is never upstream of an LED output
  // and never will be, so walking back only from MatrixOutput would prune a
  // configured display and everything feeding it straight out of the sketch —
  // the part would sit dark on a board that compiled and uploaded cleanly,
  // which is the failure the display plan rules out.
  const roots = [
    ...outputs,
    ...nodes.filter((n) => n.data.nodeType === 'Board'),
    ...nodes.filter((n) => TERMINAL_NODE_TYPES.has(n.data.nodeType)),
    // No explicit root for the custom Display document node: it has no
    // physical existence of its own any more (see the panel/document split in
    // docs/design/displays.md#panel-ownership), so an
    // unwired one correctly has nothing to draw with. A screen design is the
    // panel's own property now rather than a node wired into it, so there is
    // no mount edge to follow: the panel is already a root above, and its
    // design comes with it.
  ]

  const sources = new Map<string, string[]>()
  for (const e of edges) {
    if (!e.source || !e.target) continue
    const list = sources.get(e.target)
    if (list) list.push(e.source)
    else sources.set(e.target, [e.source])
  }

  const keep = new Set<string>()
  const stack = roots.map((n) => n.id)
  while (stack.length) {
    const id = stack.pop()!
    if (keep.has(id)) continue
    keep.add(id)
    for (const src of sources.get(id) ?? []) stack.push(src)
  }
  return nodes.filter((n) => keep.has(n.id))
}

/*
 * Every node type's firmware, one table per library category, each beside the
 * same category's previews (src/nodes/<category>/). A type belongs to exactly
 * one table; nodeTables.test.ts holds that. A type with no emitter gets a
 * comment in the sketch saying where it is handled instead.
 */
export const NODE_EMITTER_TABLES = {
  audio: AUDIO_EMITTERS,
  audioReactive: AUDIO_REACTIVE_EMITTERS,
  code: CODE_EMITTERS,
  color: COLOR_EMITTERS,
  composite: COMPOSITE_EMITTERS,
  field: FIELD_EMITTERS,
  generative: GENERATIVE_EMITTERS,
  graph: GRAPH_EMITTERS,
  input: INPUT_EMITTERS,
  math: MATH_EMITTERS,
  output: OUTPUT_EMITTERS,
  shapes: SHAPES_EMITTERS,
  show: SHOW_EMITTERS,
  signal: SIGNAL_EMITTERS,
  simulations: SIMULATIONS_EMITTERS,
} as const
const NODE_EMITTERS = new Map<string, NodeEmitter>(
  Object.values(NODE_EMITTER_TABLES).flatMap((table) => Object.entries(table)),
)

export function generateCpp(
  nodes: StudioNode[], edges: StudioEdge[], groups: GroupRegistry = {},
  // See GenerateCppOptions for what each option changes.
  opts: GenerateCppOptions = {},
): string {
  // A node naming a part this version does not have, or wiring a pin or bus on
  // another part, is left out with its wires. Generating it from the default
  // part's spec would flash a guess (build/parts/partResolution.ts).
  const buildable = withoutUnresolved(nodes, edges, { expanderPins: true })
  if (buildable.held.length > 0) {
    return unresolvedSketchNotice(buildable.held) + generateCpp(buildable.nodes, buildable.edges, groups, opts)
  }
  if (nodes.length === 0) return '// No nodes in graph\n'

  // Capability nodes can point at root hardware that is intentionally not on
  // a signal edge. Preserve the authored graph while the render graph below is
  // flattened and pruned to what reaches an LED output.
  const capabilityNodes = nodes
  const bootTitle = opts.bootLabel?.trim() || 'FASTLED BUILD'
  const bootDevice = selectedPhysicalBoardProfile(capabilityNodes)?.label ?? 'FASTLED CONTROLLER'
  const amplifierIdle = amplifierIdleCpp(capabilityNodes)

  // Inline any Group nodes so the rest of the generator works on a flat graph.
  const flat = expandGroups(nodes, edges, groups)
  if (flat.errors.length) throw new Error(flat.errors.join('\n'))
  nodes = flat.nodes
  edges = flat.edges

  const incoming = new Map<string, { srcId: string; srcPort: string }>()
  for (const e of edges) {
    if (e.source && e.target && e.sourceHandle && e.targetHandle)
      incoming.set(`${e.target}:${e.targetHandle}`, { srcId: e.source, srcPort: e.sourceHandle })
  }

  const nodeMap = new Map(nodes.map((n) => [n.id, n]))
  // The board link, when this partition receives or sends over one
  // (docs/design/multi-board.md#board-links). Null for a one-board project.
  const boardLink = boardLinkPlan(nodes)

  const allOutputNodes = nodes.filter((n) => n.data.nodeType === 'MatrixOutput')
  const controller = controllerSettings(nodes)
  /*
   * Runs wired in parallel off one GPIO are one controller, not several: the
   * pixels reach the mirror down the leader's wire, so it gets no `leds` array,
   * no `addLeds`, and no blit. `outputMirrorLeaders` decides which is which
   * (same frame + same data pin), and everything downstream here works from
   * the leaders alone — including whether this is a single-output sketch at
   * all, so two mirrored panels emit the same simple sketch one panel does.
   */
  const mirrorLeaders = outputMirrorLeaders(outputRoutes(nodes), edges)
  const isMirrorOf = (node: StudioNode) => {
    const leader = mirrorLeaders.get(node.id)
    return leader && leader !== node.id ? leader : null
  }
  const outputNodes = allOutputNodes.filter((n) => !isMirrorOf(n))
  const outputNode = outputNodes[0]
  const multipleOutputs = outputNodes.length > 1
  const rawProps = (n: StudioNode) => n.data.properties as Record<string, unknown>

  // Sanitise numeric properties so a stray/garbage value (e.g. a hex string
  // pasted into the width field) can't emit `#define WIDTH NaN` and break the
  // compile — clamp to sane integer bounds, matching the live-preview clamps.
  const intProp = (val: unknown, def: number, min: number, max: number) => {
    const n = Math.round(Number(val))
    return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : def
  }
  const composition = compositionDims(nodes, edges)
  const leaderIds = new Set(outputNodes.map((node) => node.id))
  const renderPasses = outputRenderPasses(nodes, edges)
    .map((pass) => ({ ...pass, routes: pass.routes.filter((route) => leaderIds.has(route.id)) }))
    .filter((pass) => pass.routes.length > 0)
  const nativeMultiRender = multipleOutputs && renderPasses.some((pass) =>
    pass.routes.some((route) => route.routeMode === 'native'))
  const largestRenderPass = renderPasses.reduce((largest, pass) =>
    pass.width * pass.height > largest.width * largest.height ? pass : largest,
  renderPasses[0] ?? { key: '16x16', width: 16, height: 16, routes: [] })
  // What the single output physically is (src/state/output/ledOutputForm.ts). A string
  // renders on its own 1 x N grid, a ring on the square its circle is inscribed
  // in, a matrix or panel on its panel — so the render canvas comes from the
  // form rather than from width/height, which the chain forms do not use.
  const singleForm = outputNode ? outputForm(rawProps(outputNode)) : 'matrix'
  const singleLinear = !multipleOutputs && isLinearForm(singleForm)
  const singleCanvas = outputNode ? outputCanvasDims(rawProps(outputNode)) : { width: 16, height: 16 }
  const width      = multipleOutputs ? (nativeMultiRender ? largestRenderPass.width : composition.w) : singleCanvas.width
  const height     = multipleOutputs ? (nativeMultiRender ? largestRenderPass.height : composition.h) : singleCanvas.height
  const expressionScale = !multipleOutputs && !singleLinear && outputNode && wantsSupersample(rawProps(outputNode)) ? 2 : 1
  // Half-resolution render: the graph runs on a canvas half the panel's size
  // and the blit upscales it (src/state/output/renderScale.ts).
  const rs = !multipleOutputs && !!outputNode && renderScaleHalf(rawProps(outputNode))
  const renderW = rs ? halfDim(width) : width * expressionScale
  const renderH = rs ? halfDim(height) : height * expressionScale
  const props = (n: StudioNode) => resolveNodeNumericProperties(
    n.data.nodeType as string,
    rawProps(n),
    renderW,
    renderH,
  )
  const dataPin    = sanitizePin(outputNode ? props(outputNode).dataPin : undefined, 5)
  // Chipset, colour order, master brightness, correction, dithering, overclock
  // — sanitised centrally (shared with the show/player generators).
  const hw = ledHardwareFromProps(ledPropsWithController(outputNode ? props(outputNode) : {}, nodes))
  // HUB75 has no FastLED driver — it's driven via a separate DMA library
  // instead of addLeds<>()/leds[]/show(). Scoped to a single LED output
  // route for now; findUnimplementedChipsetErrors blocks every other
  // combination (multi-route, panel chaining, supersample) before deploy.
  const isHub75 = !multipleOutputs && hw.chipset === HUB75_CHIPSET
  const hub75Hw = isHub75 ? hub75HardwareFromProps(ledPropsWithController(props(outputNode!), nodes), width, height) : null
  // Serpentine (zig-zag) matrices wire alternate rows in reverse; buffers stay
  // row-major and MatrixOutput remaps grid → physical index via XY(). Panel/
  // custom layouts (src/state/output/xyLayout.ts) fold into the same XY() remap, so
  // there's one physical-wiring code path regardless of which combination of
  // pixel serpentine, multi-panel tiling, or a custom map is in play.
  const xyTable = buildXYTable(width, height, outputNode ? props(outputNode) : {})
  // Supersample: render every buffer at SS× the panel resolution (so WIDTH/
  // HEIGHT/NUM_LEDS become the render size) and average each SS×SS block down
  // into the physical `leds` (PANEL_LEDS) at MatrixOutput. 1 = off (unchanged
  // output). 2× only for now, matching the preview.
  // A single chain has no 2 x 2 block to average down, whatever a supersample
  // flag left over from an earlier form still says.
  const supersample = !multipleOutputs && !singleLinear && !!outputNode && wantsSupersample(props(outputNode)) ? 2 : 1
  const ss = supersample > 1
  // Physical strip length + panel width for the XY map (differ from the render
  // NUM_LEDS/WIDTH only when supersampling).
  // A ring's LEDs sit around a circle inscribed in the render canvas, a
  // corkscrew's along an unwrapped cylinder, and a positioned string's at one
  // baked (x, y) each, so each owns a physical count the way a supersampled
  // panel does — the render buffer is NUM_LEDS either way, and the chain
  // FastLED drives is not. Single-output: WIDTH/HEIGHT are the shape's own
  // canvas, so its map is built against exactly that.
  const shape = !multipleOutputs && outputNode ? shapeMapFor(outputRoutes([outputNode])[0], width, height) : null
  // Supersampling and a half-resolution render both render on a grid that is
  // not the panel, so the physical array and XY() follow the PANEL_* macros.
  const split = ss || rs
  const physLeds = shape ? SHAPE_COUNT_MACRO[shape.kind] : split ? 'PANEL_LEDS' : 'NUM_LEDS'
  const panelW = split ? 'PANEL_W' : 'WIDTH'
  // Optional power cap (FastLED.setMaxPowerInVoltsAndMilliamps) — dims globally
  // to keep the PSU draw under a limit so a big matrix can't brown out the board.
  // Every physical run, mirrors included — a parallel panel is a second panel
  // on the PSU even though it shares an array.
  const powerLimit = controller.powerLimit
  const volts = controller.volts
  const milliamps = controller.milliamps
  // Per-node render buffers in external PSRAM (ESP32 family; see PSRAM_ALLOC_CPP).
  const usePsram = opts.psramAllowed !== false && controller.usePsram

  const passIndexByRoute = new Map<string, number>()
  renderPasses.forEach((pass, index) => pass.routes.forEach((route) => passIndexByRoute.set(route.id, index)))
  const outputConfigs = leadingOutputRoutes(nodes, edges).map((route) => {
    const p = props(route.node)
    const pass = renderPasses[passIndexByRoute.get(route.id) ?? 0] ?? largestRenderPass
    return {
      ...route,
      safeId: safeId(route.id),
      dataPin: sanitizePin(p.dataPin, 5),
      hardware: ledHardwareFromProps(ledPropsWithController(p, nodes)),
      xyTable: buildXYTable(route.width, route.height, p),
      /** Physical LEDs on this route: a panel's grid, or a chain's length. */
      ledTotal: outputLedTotal(p),
      passIndex: passIndexByRoute.get(route.id) ?? 0,
      renderWidth: pass.width,
      renderHeight: pass.height,
      shape: shapeMapFor(route, pass.width, pass.height),
    }
  })

  // A reachable Audio capability backed by physical capture turns on FastLED's
  // audio processor. `emitEngine` means this sketch hosts it;
  // `useAudioGlobals` means a connected analyzer may reference the shared live
  // levels (or the host controller's `externalAudio`) instead of silence.
  // Everything below works from the nodes that actually feed an output — an
  // unused hardware providers must not emit the I2S engine any more than a parked Fire
  // node should emit a buffer and a simulation.
  const live = reachableFromOutputs(nodes, edges)
  // Hardware diagnostics also work before an output is wired.
  for (const node of nodes) {
    if (SERIAL_DEBUG_INPUT_TYPES.includes(node.data.nodeType) && node.data.properties.debug === true
        && !live.some((entry) => entry.id === node.id)) live.push(node)
  }
  // A second laser sensor that does not feed an output still has to hold its
  // shutdown pin, or the one that does feed an output boots into a peer awake at 0x29.
  for (const peer of i2cDistanceBusPeers(nodes, live)) live.push(peer)
  const audio = audioEngineForGraph(live, capabilityNodes, groups, edges)
  const emitEngine = !!audio
  const useAudioGlobals = emitEngine || !!opts.externalAudio
  const nativeFastLedAudio = emitEngine || !!opts.nativeFastLedAudio

  const hasExplicitAudioInput = (nodeId: string, port = 'audio'): boolean => {
    if (!useAudioGlobals) return false
    const upstream = incoming.get(`${nodeId}:${port}`)
    if (!upstream) return false
    const source = nodeMap.get(upstream.srcId)
    if (!source) return false
    if (source.data.nodeType === 'Audio') {
      return resolveAudioCapabilitySource(
        capabilityNodes,
        (source.data.properties as Record<string, unknown>).sourceId,
      ) !== null
    }
    return true
  }

  /*
   * Widget wires are left out of the ordering; a panel's own inputs are not.
   *
   * Custom widget outputs are sampled before evaluation and their input wires
   * publish after it, so treating both as one graph vertex invents a cycle for
   * ordinary slider -> Math -> readout/set wiring on the same panel.
   *
   * This used to drop *every* edge into a panel, on the reasoning that a
   * display has no outputs and so cannot be a cycle's source. That stopped
   * being true when the document node was folded into the panel and the widget
   * outputs moved onto it — and the over-broad filter took `display` and
   * `enabled` with it. A source feeding nothing but a panel then had no reason
   * to be ordered before it, so an RTC driving a fixed Clock layout emitted its
   * value *after* the block that reads it: a sketch naming an undeclared
   * variable, which every text-level test reads as correct.
   *
   * `topoSort` is a DFS over a visited set, so a genuine feedback loop through
   * `enabled` orders arbitrarily rather than hanging.
   */
  const sorted = topoSort(live, edges
    .filter((edge) => (
      nodeMap.get(edge.target)?.data.nodeType !== 'TransportDisplay'
        || !parseDisplayWidgetPortId(String(edge.targetHandle ?? ''))
    ))
    /*
     * A Touch node emits nothing of its own.
     *
     * The bundle its `controls` output names is declared inside the emit case
     * of the *panel* it belongs to, because the pins are the panel's. Ordering
     * a consumer after the Touch node therefore guarantees nothing: the panel
     * can still land later, and the reader then names a variable that does not
     * exist yet. Wiring a Touch node straight into an LED output's Controls is
     * a supported shape, and it emitted exactly that until this rewrite - the
     * existing fixtures all happened to route through a Player Controls node, whose own
     * node does emit, which is why it went unnoticed.
     */
    .map((edge) => {
      const source = nodeMap.get(String(edge.source ?? ''))
      if (source?.data.nodeType !== 'TouchInput') return edge
      const panelId = String((source.data.properties as Record<string, unknown>).panelId ?? '')
      return nodeMap.has(panelId) ? { ...edge, source: panelId } : edge
    }))

  /*
   * The node feeding the output used to fill its own `buf_` and then have the
   * whole thing `memmove`d into `leds` — one redundant NUM_LEDS buffer plus a
   * full-frame copy every loop. When the blit really is that plain copy, the
   * node can just render into `leds` directly.
   *
   * Conditions: a single non-HUB75 route whose blit is the unmapped memmove
   * (a ring map, supersample or XY table all rewrite pixel positions on the
   * way out, so the buffers genuinely differ), and the source's frame output
   * feeds nothing but this output — a second consumer would otherwise read a
   * buffer that FastLED also owns. A persistent source is refused later, once
   * it has emitted: see `aliasedTerminalId`.
   */
  const aliasCandidateId: string | null = (() => {
    if (opts.aliasTerminalBuffer === false) return null
    if (multipleOutputs || isHub75 || shape || split || xyTable) return null
    if (!outputNode) return null
    const up = incoming.get(`${outputNode.id}:frame`)
    if (!up || up.srcPort !== 'frame') return null
    const consumers = edges.filter((e) => e.source === up.srcId && e.sourceHandle === 'frame')
    if (consumers.length !== 1) return null
    return live.some((n) => n.id === up.srcId) ? safeId(up.srcId) : null
  })()
  // A clock that arrives over a board link is turned back into the struct an
  // RTC writes, with the same calendar helpers.
  const emitRtcHelpers = sorted.some((n) => n.data.nodeType === 'RTCInput' || (n.data.nodeType === BOARD_LINK_IN_NODE_TYPE
    && (boardLinkPropertiesOf(n)?.dataType === 'datetime' || boardLinkPropertiesOf(n)?.displayKind === 'clock')))
  const needsDs3231 = moduleClocks(sorted).length > 0
  // Everything sharing the board's one `Wire` bus. A 4-pin OLED joins the
  // DS3231 on it, which is why `Wire.begin` is started once below rather than
  // by whichever part happens to be set up first.
  const i2cOleds = sorted.filter((n) => n.data.nodeType === 'InfoDisplay'
    && oledTransportForProps(props(n)) === 'i2c')
  // A segment module on the bus (an HT16K33 backpack); the other controllers have pins of their own.
  const i2cSegmentDisplays = sorted.filter((n) => n.data.nodeType === 'SegmentDisplay'
    && segmentControllerIsI2c(segmentControllerFor(partById(String(props(n).partId ?? ''))?.display?.controller)))
  const powerMonitors = sorted.filter((n) => n.data.nodeType === 'PowerMonitorInput')
  const presenceSensors = sorted.filter((n) => n.data.nodeType === 'PresenceInput')
  const temperatureSensors = sorted.filter((n) => n.data.nodeType === 'TemperatureInput')
  const distanceSensors = sorted.filter((n) => n.data.nodeType === 'DistanceInput')
  const pulseDistanceSensors = distanceSensors.filter((n) => distanceSensorTransport(props(n).partId) === 'pulse')
  const i2cDistanceSensors = distanceSensors.filter((n) => distanceSensorTransport(props(n).partId) === 'i2c')
  const analogSensors = sorted.filter((n) => n.data.nodeType === ANALOG_SENSOR_NODE_TYPE)
  const joysticks = sorted.filter((n) => n.data.nodeType === 'JoystickInput')
  const keypads = sorted.filter((n) => n.data.nodeType === 'KeypadInput')
  const digitalLightSensors = sorted.filter((n) => n.data.nodeType === 'LightInput'
    && lightSensorTransport(props(n).partId) === 'i2c')
  const environmentSensors = sorted.filter((n) => n.data.nodeType === 'EnvironmentInput')
  // Those on the I2C bus; a DHT22 is on a data pin of its own.
  const i2cEnvironmentSensors = environmentSensors.filter((n) => environmentTransport(props(n).partId) !== 'gpio')
  const motionVectors = sorted.filter((n) => n.data.nodeType === 'MotionVectorInput')
  const touchPads = sorted.filter((n) => n.data.nodeType === 'TouchPadInput')
  const pwmDrivers = sorted.filter((n) => n.data.nodeType === 'PwmDriverOutput')
  // A GPIO expander has no ports to be sorted by: it is found in the whole
  // graph, and emitted only while a part's pin is on it.
  const gpioExpanderEmits = gpioExpanderEmitsFor(nodes, sorted)
  const gpioExpanderCpp = gpioExpanderSketchCpp(gpioExpanderEmits)
  // An external ADC, likewise: found in the whole graph, emitted while a part's analog line is on it.
  const adcExpanderEmits = adcExpanderEmitsFor(nodes, sorted)
  const adcExpanderCpp = adcExpanderSketchCpp(adcExpanderEmits)
  // An I2C multiplexer, likewise found in the whole graph. A part behind one
  // has its channel opened ahead of its setup lines and at the head of its
  // loop lines; `i2cBusesOpened` is what the helper is then built from, so a
  // multiplexer no emitted part is behind is never addressed.
  const i2cBusesOpened = new Set<number>()
  const i2cBusSelect = (node: StudioNode): string | null => {
    const bus = i2cBusBehind(nodes, node)
    if (!bus) return null
    i2cBusesOpened.add(bus.address)
    return bus.select
  }
  // An expander or ADC behind one opens its channel in its own poll and flush.
  for (const provider of [...gpioExpanderEmits, ...adcExpanderEmits]) if (provider.bus) i2cBusesOpened.add(provider.bus.address)
  // So does the clock module, in its read and set.
  const rtcModuleNode = needsDs3231 ? rtcModuleIn(nodes) : null
  const rtcSelect = rtcModuleNode ? i2cBusSelect(rtcModuleNode) ?? undefined : undefined
  // A protected switch writes its current limit to a rheostat on the bus.
  const protectedSwitches = sorted.filter((n) => n.data.nodeType === 'PowerSwitchOutput' && protectedSwitchSpec(props(n).partId) !== null)
  const needsWire = needsDs3231 || i2cOleds.length > 0 || i2cSegmentDisplays.length > 0 || powerMonitors.length > 0
    || digitalLightSensors.length > 0 || i2cEnvironmentSensors.length > 0 || motionVectors.length > 0 || touchPads.length > 0 || pwmDrivers.length > 0
    || i2cDistanceSensors.length > 0 || protectedSwitches.length > 0 || gpioExpanderEmits.length > 0 || adcExpanderEmits.length > 0
  /*
   * The header follows the driver.
   *
   * `infoDisplayHelpersCpp` emits the OLED driver per transport
   * (`infoDisplayHelperProfile`), so `Wire` is called only when a panel is
   * I2C, and `needsWire` already counts those. An SPI-only panel once kept
   * the header because the driver compiled both transports whatever the
   * panel; gating the include then, without gating the driver, gave a sketch
   * that called `Wire` undeclared. Keep the two gates on the same fact.
   */
  const needsWireHeader = needsWire
  /*
   * Master Speed, if the graph has one.
   *
   * A knob with nothing wired to it is a constant and needs no feedback; a
   * wired one is resolved at the foot of the loop for the next pass, because
   * its source is emitted below the clock and may itself read `t`. Same rule
   * the browser follows — see state/player/masterSpeed.ts.
   */
  const speedNode = sorted.find((n) => n.data.nodeType === 'MasterSpeed')
  const masterSpeedEmit: MasterSpeedEmit = {
    present: !!speedNode,
    speedExpr: speedNode && incoming.has(`${speedNode.id}:speed`)
        ? floatExpr(speedNode.id, 'speed', props(speedNode), 'speed', MASTER_SPEED_DEFAULT)
        : null,
    initial: clampMasterSpeed(speedNode ? props(speedNode).speed : MASTER_SPEED_DEFAULT),
    min: MASTER_SPEED_MIN,
    max: MASTER_SPEED_MAX,
  }
  // The DMX512 receiver only where an input has the bench's transceiver to read; with
  // none the node rests idle and the validator says why.
  const dmxInputs = sorted.filter((n) => n.data.nodeType === 'DMXInput')
  const needsDmx512 = dmxTransceiverIn(nodes) !== null
    && dmxInputs.some((n) => String(props(n).inputMode ?? 'Art-Net') === 'DMX512')
  // A reachable network user brings the connection up. Its settings are the
  // Board's and the link is found in the whole graph, not `sorted`: neither
  // the Board nor a cable has ports to sort by.
  const network = networkUsedIn(sorted) ? networkSketchCpp(nodes) : null
  // A syncing Board is itself a network user, so `network` is never null
  // when `clockSync` is set. A normal sketch has no show state to carry.
  const clockSync = clockSyncRoleIn(nodes)

  /*
   * A float wired into a bool port, read as the switch the evaluator's `input`
   * makes of it (FLOAT_TO_BOOL_THRESHOLD), or null for any other wire.
   */
  function floatIntoBool(nodeId: string, portId: string): string | null {
    const up = incoming.get(`${nodeId}:${portId}`)
    if (!up) return null
    const portType = (id: string, side: 'inputs' | 'outputs', port: string) =>
      (nodeMap.get(id)?.data[side] as { id: string; dataType?: string }[] | undefined)
        ?.find((entry) => entry.id === port)?.dataType
    if (portType(nodeId, 'inputs', portId) !== 'bool' || portType(up.srcId, 'outputs', up.srcPort) !== 'float') return null
    return `(n_${safeId(up.srcId)}_${safeId(up.srcPort)} >= ${floatLit(FLOAT_TO_BOOL_THRESHOLD)})`
  }

  // Resolve a float input to a C++ expression
  function floatExpr(nodeId: string, portId: string, nodeProps: Record<string, unknown>, propKey: string, def: number): string {
    const up = incoming.get(`${nodeId}:${portId}`)
    if (up) {
      const asBool = floatIntoBool(nodeId, portId)
      const expr = asBool ? `(${asBool} ? 1.0f : 0.0f)` : `n_${safeId(up.srcId)}_${safeId(up.srcPort)}`
      // Mirror the evaluator's `clampInputs` toggle: clamp wired signals to the
      // control's range so the firmware matches the live preview.
      if (nodeProps.clampInputs) {
        const r = inputClampRange(nodeMap.get(nodeId)?.data.nodeType as string, propKey)
        if (r) return `constrain(${expr}, ${r.min}, ${r.max})`
      }
      return expr
    }
    // `nodeProps` is already numeric-resolved; the check catches a key with no
    // numeric library default, which would otherwise emit a bare `NaN`.
    const pv = Number(nodeProps[propKey] ?? def)
    return String(Number.isFinite(pv) ? pv : def)
  }

  /*
   * A Player Controls node row or direct action fed by a screen Toggle counts the
   * finger's taps instead of edge-detecting the value, because the value also
   * follows the Toggle's Set feedback (a template binds Play to `playing`) and
   * would echo every transport change back as a press. See
   * `toggleWidgetSource`. Any other source keeps the debounced contact.
   */
  function pressButton(nodeId: string, port: string, repeat: boolean): PlayerControlButtonEmit {
    const wire = incoming.get(`${nodeId}:${port}`)
    const documents = opts.displayDocuments ?? {}
    const toggle = wire ? toggleWidgetSource(nodeMap.get(wire.srcId), wire.srcPort, nodeMap, documents) : null
    const document = toggle ? documents[toggle.documentId] : undefined
    const tap = toggle && document
      ? customDisplayLvglTapExpression({
        id: safeId(displayRuntimeId(toggle.panelId, toggle.documentId, nodes)),
        document,
        bindings: {},
      }, toggle.widgetId)
      : null
    if (tap) return { port, expr: tap, repeat: false, edge: 'tap' }
    return { port, expr: boolExpr(nodeId, port), repeat, debounce: pressSourceBounces(wire ? nodeMap.get(wire.srcId)?.data.nodeType : undefined) }
  }

  function boolExpr(nodeId: string, portId: string): string {
    const up = incoming.get(`${nodeId}:${portId}`)
    if (up) return floatIntoBool(nodeId, portId) ?? `n_${safeId(up.srcId)}_${safeId(up.srcPort)}`
    return 'false'
  }

  function colorExpr(nodeId: string, portId: string, fallback = 'CRGB::Black'): string {
    const up = incoming.get(`${nodeId}:${portId}`)
    if (up) return `n_${safeId(up.srcId)}_${safeId(up.srcPort)}`
    return fallback
  }

  // Canonical ids of every palette `fastledPalette` resolves below. The emit
  // pass runs before the declarations are written, so this set is complete by
  // the time it gates them.
  const usedPalettes = new Set<string>()

  // Resolve a palette name to its baked `paldef_*` table, recording the
  // canonical id so only the palettes this sketch names are declared. Each
  // declaration is a non-const 48-byte global, so unused ones cost real RAM.
  function fastledPalette(name: string): string {
    const id = resolvePaletteId(name.toLowerCase())
    usedPalettes.add(id)
    return paletteCppRef(id)
  }

  // Resolve the FastLED palette for a palette-consuming port: runtime palette
  // builders resolve to their generated `pal_*` value; selectors resolve to a
  // preset constant; otherwise use the consuming node's palette property.
  function paletteExpr(nodeId: string, portId: string, nodeProps: Record<string, unknown>): string {
    const up = incoming.get(`${nodeId}:${portId}`)
    if (up) {
      const src = nodeMap.get(up.srcId)
      if (src) {
        // Palette builders create a CRGBPalette16 in their emit cases; reference
        // it by name. A palette-role GroupInput (collection-show codegen)
        // likewise resolves to its `pal_<id>` copy of the render_pN param.
        if (isPaletteBuilderNodeType(src.data.nodeType)) return `pal_${safeId(up.srcId)}`
        if (src.data.nodeType === 'GroupInput' && String(props(src).paramId ?? '') === 'palette') return `pal_${safeId(up.srcId)}`
        return fastledPalette(String(props(src).palette ?? 'rainbow'))
      }
    }
    return fastledPalette(String(nodeProps.palette ?? 'rainbow'))
  }

  const stereoVuNodes = sorted
    .filter((node) => node.data.nodeType === 'StereoVuMeter' && hasExplicitAudioInput(node.id))
  // What the meters' modes and policies reach, shared by their one renderer.
  // Read first, so a palette is resolved (and declared) only when a mode draws one.
  const vuNeeds = stereoVuNeeds(stereoVuNodes.map((node) => ({ properties: props(node) })))
  const stereoVuMeters: StereoVuEmit[] = stereoVuNodes
    .map((node) => {
      const p = props(node)
      return {
        id: safeId(node.id),
        // Several LED outputs pre-scale each route and leave FastLED's shared
        // master at 255. Fold the Board ceiling into the fixture's own scale,
        // as the show sketch does, so it stays fixture x Board.
        properties: multipleOutputs
          ? { ...p, brightness: (Number(p.brightness ?? 0.65) || 0) * controller.brightness / 255 }
          : p,
        ...stereoVuPins(p),
        activeExpr: p.enabled === false ? 'false' : emitEngine ? '(bool)_audioProcessor' : 'true',
        leftExpr: '_audioLeftLevel',
        rightExpr: '_audioRightLevel',
        beatExpr: '_audioBeat',
        paletteExpr: vuNeeds.palette ? paletteExpr(node.id, 'paletteIn', p) : undefined,
      }
    })

  const loopLines: string[] = []
  const customDisplaySamples: string[] = []
  const customDisplayPublication: string[] = []
  // pinMode(...) calls contributed by hardware-input nodes, emitted in setup().
  // A Set so two nodes reading the same pin don't emit it twice.
  const pinSetupLines = new Set<string>()
  // Collected while walking, emitted once ahead of the walk. A pattern body
  // is this loop copied into render_pN, which would decode during the render
  // and a second time if the controller also polls, so those compilations
  // leave the receiver to the controller.
  const irNodes: IrRemoteProjectNode[] = []
  // The DIN MIDI nodes the bench's one MIDI interface serves, read by one
  // shared parser emitted after the walk (peripherals/midiDinCpp.ts).
  const midiDinReaders: MidiDinReader[] = []
  const setupLines: string[] = []
  if (needsWire) {
    /*
     * One bus, started once, before any device on it.
     *
     * The pins come from the DS3231 where there is one and from the first I2C
     * display otherwise. A build whose devices name different pairs cannot be
     * served by one `Wire` — `findDisplayGeneratorIssues` reports that as an
     * error rather than letting the second device quietly never answer.
     */
    const i2cBoard = selectedPhysicalBoardProfile(nodes)
    const boardPins = rtcI2cPinsForProfile(i2cBoard)
    // The DS3231 is the bench's module, found in the whole graph: it has no
    // ports to be sorted by, and a Clock set to DS3231 is what reads it.
    // A part behind a multiplexer keeps pin properties it does not use, so
    // the pair is read from a part on the controller's own bus, or from the
    // multiplexer the parts are behind.
    const i2cParts = [
      ...(rtcModuleNode ? [rtcModuleNode] : []),
      ...i2cOleds, ...i2cSegmentDisplays, ...powerMonitors, ...digitalLightSensors, ...i2cEnvironmentSensors, ...motionVectors, ...touchPads, ...pwmDrivers,
      ...i2cDistanceSensors, ...protectedSwitches, ...gpioExpanderEmits.map((emit) => emit.node), ...adcExpanderEmits.map((emit) => emit.node),
    ]
    const busNode = i2cParts.find((node) => !muxChannelRef(props(node)))
      ?? [...i2cParts, ...sorted].map((node) => i2cBusBehind(nodes, node)?.multiplexer).find((mux) => mux !== undefined)
    const busProps = busNode ? props(busNode) : {}
    const sdaPin = sanitizePin(busProps.sdaPin, boardPins?.sda.arduinoPin ?? 21)
    const sclPin = sanitizePin(busProps.sclPin, boardPins?.scl.arduinoPin ?? 22)
    const supportsExplicitWirePins = i2cBoard?.targetFamilies.some((family) =>
      family === 'esp8266' || family.startsWith('esp32'))
    setupLines.push(boardPins && supportsExplicitWirePins
      ? `  Wire.begin(${sdaPin}, ${sclPin});  // I2C pins from the parts on the bus`
      : `  Wire.begin();  // I2C parts on the board's default SDA/SCL pins`)
    if (needsDs3231) {
      setupLines.push(`  Serial.begin(115200);  // accepts deliberate FLS_RTC_SET commands from Studio`)
    }
    const onItsBus = (node: StudioNode) => { const select = i2cBusSelect(node); return select ? [`  ${select}`] : [] }
    for (const monitor of powerMonitors) setupLines.push(...onItsBus(monitor), powerMonitorSetupCpp(props(monitor)))
    for (const sensor of digitalLightSensors) setupLines.push(...onItsBus(sensor), ...lightSensorSetupCpp(props(sensor)))
  }
  for (const sensor of presenceSensors) {
    setupLines.push(...presenceSensorSetupCpp(props(sensor), sanitizePin(props(sensor).rxPin, 18)))
  }
  // File-scope lines contributed by Code nodes (helpers, persistent vars, etc.),
  // emitted between the buffer declarations and setup().
  const globalLines: string[] = []
  const needsMapFloat: boolean[] = [false]
  const needsWorley = { v: false }
  const needsSimplex = { v: false }
  const need3d = { v: false }
  const needsKelvin = { v: false }
  const needsT = { v: false }
  const needsShims = { v: false }
  const needsPhi = { v: false }
  const needsSdf = { v: false }
  const needsLattice = { v: false }
  const needsTruchet = { v: false }
  const needsTuring = { v: false }
  const needsFluid = { v: false }
  const needsSdVideo = { v: false }
  const needsFourier = { v: false }
  const needsSymmetry = { v: false }
  const needsAtan16 = { v: false }
  const needsLatticeQ = { v: false }
  const needsHueMix = { v: false }
  const needsHsv = { v: false }
  const needsWrapX = { v: false }
  const needsFrameSample = { v: false }
  const needsDisplayText = { number: false, dateTime: false }
  const segmentDisplays: SegmentDisplayEmit[] = []
  const infoDisplays: InfoDisplayEmit[] = []
  const tftDisplays: TftDisplayEmit[] = []
  // Nodes producing a `playercontrols` bundle, and outputs latching one.
  const playerControlNodes: string[] = []
  const ledLatchOutputs: string[] = []
  // Panels that sample XPT2046, whether to report coordinates on a
  // Diagnostics screen or to publish a control bundle from their buttons.
  const tftTouches: TftTouchEmit[] = []
  // The freeform LVGL screens: one control/object-tree emit and one physical
  // panel/touch driver emit per screen design, kept apart because they
  // come from different modules — the first is a pure function of the
  // document, the second is real hardware setup neither module wants to own.
  /*
   * Bench telemetry, asked for on the Board and honoured only where it can work.
   *
   * A board with no `Serial.printf` cannot report, and emitting the block anyway
   * would break a build to add an instrument nobody asked to be broken for — so
   * the property is treated as a request rather than a guarantee, the same way
   * PSRAM is. Validation names the refusal; this simply does not emit.
   */
  const telemetryBoard = selectedPhysicalBoardProfile(nodes)
  const telemetryAsked = nodes.some((node) => node.data.nodeType === 'Board'
    && props(node).reportTelemetry === true)
  const emitTelemetry = telemetryAsked && boardSupportsTelemetry(telemetryBoard?.targetFamilies)

  const customDisplays: CustomDisplayLvglEmit[] = []
  const customDisplayPanels: CustomDisplayPanelEmit[] = []
  const needsXyMap = { v: false }
  // Frame-producing nodes each render into their own CRGB buffer, so multiple
  // layers can coexist and be composited. Collected here, declared as globals.
  const frameBufs = new Set<string>()
  // Field-producing nodes (FieldFormula …) render into a parallel float buffer.
  const fieldBufs = new Set<string>()
  // Stateful feedback history rings, by node id and slot count. They move to
  // PSRAM with the ordinary render buffers.
  const feedbackHistoryBufs = new Map<string, number>()
  // Buffers whose previous pixels are evaluator state rather than disposable
  // intermediates (`ownBuf({ persists: true })`), by declared name. Native
  // passes keep one correctly-sized static copy per template instance; the
  // others stay the one sequentially reused global set. The declaration says
  // so too, which is how a show tells them from the scratch it pools.
  const persistentBufs = new Set<string>()
  // The candidate renders into `leds` only if its buffer is scratch. The output
  // dims `leds` in place and blackout clears it, so a buffer that carries
  // pixels between frames (Trails, Confetti, …) would compound the dimmer every
  // frame and lose its state. Persistence is known only once the candidate has
  // emitted, which is always before the output that reads it.
  const aliasedTerminalId = (): string | null => (
    aliasCandidateId && !persistentBufs.has(`buf_${aliasCandidateId}`) ? aliasCandidateId : null
  )

  // Which panels have a screen design — the same walk validation, the RAM
  // estimate and the asset bake use, so they all agree on what this sketch
  // contains. A panel without one draws the fixed layout it falls back to.
  const customMounts = customDisplayMountPlan(nodes)
  const customDisplayOwners = new Set(customMounts.mounted.map((mount) => mount.panel.id))

  // Everything a node's emitter may read or collect into, built once.
  const sketch: SketchEmitContext = {
    nodes, edges, opts, bootTitle, bootDevice, incoming, nodeMap, isMirrorOf, multipleOutputs, intProp,
    nativeMultiRender, width, height, props, hw, isHub75, hub75Hw, xyTable, ss, rs, shape,
    physLeds, outputConfigs, nativeFastLedAudio, audioSwitch: audio?.switched ?? null, hasExplicitAudioInput, aliasedTerminalId, floatExpr,
    pressButton, boolExpr, colorExpr, fastledPalette, paletteExpr, stereoVuMeters, loopLines,
    customDisplaySamples, customDisplayPublication, pinSetupLines, irNodes, midiDinReaders, setupLines, globalLines,
    needsMapFloat, needsWorley, needsSimplex, need3d, needsKelvin, needsT, needsShims, needsPhi, needsSdf, needsLattice, needsTruchet, needsTuring, needsFluid, needsSdVideo, needsFourier, needsSymmetry, needsAtan16, needsLatticeQ, needsHueMix, needsHsv, needsWrapX, needsFrameSample, needsDisplayText,
    segmentDisplays, infoDisplays, tftDisplays, playerControlNodes, ledLatchOutputs, tftTouches,
    emitTelemetry, customDisplays, customDisplayPanels, needsXyMap, frameBufs, feedbackHistoryBufs,
    customDisplayOwners, boardLink, i2cBusSelect,
  }

  function emit(node: StudioNode): void {
    const id = safeId(node.id)
    const p = props(node)
    const type = node.data.nodeType as string

    const ln = (s: string) => loopLines.push(s)
    const v = (port: string) => `n_${id}_${port}`
    const f = (port: string, pk: string, def: number) => floatExpr(node.id, port, p, pk, def)

    /*
     * A colour whose channels can each carry a wire. The whole-colour input
     * still wins wherever it is connected, exactly as it won over the channel
     * fields before they had sockets, so a wire into a channel underneath it
     * is the same no-op that field already was.
     *
     * An unwired channel folds to its own literal, so a node nobody has wired
     * emits the identical CRGB it always did. A wired one is clamped and
     * rounded here because the evaluator resolves the same channel through
     * `byte()`, which clamps to 0-255 and rounds; a plain cast truncates, and
     * the firmware would sit a count under the preview all the way up the
     * slider. Rounding is `+ 0.5f` into an integer cast rather than `roundf`,
     * matching how every other channel in this file is quantised.
     */
    const channelColor = (
      port: string | null,
      dr: number,
      dg: number,
      db: number,
      keys: readonly [string, string, string] = ['r', 'g', 'b'],
    ): string => {
      if (port && incoming.get(`${node.id}:${port}`)) return colorExpr(node.id, port)
      const channel = (key: string, def: number) => (
        incoming.get(`${node.id}:${key}`)
          ? `(uint8_t)(constrain(${f(key, key, def)}, 0.0f, 255.0f) + 0.5f)`
          : String(Number(p[key] ?? def))
      )
      return `CRGB(${channel(keys[0], dr)}, ${channel(keys[1], dg)}, ${channel(keys[2], db)})`
    }

    /*
     * One channel of a linear A-to-B mix, rounded rather than truncated: the
     * evaluator rounds both gradient nodes with `Math.round`, and a cast alone
     * left the firmware a count under the preview across the whole ramp.
     */
    const gradientChannel = (a: string, b: string, channel: string, t: string) =>
      `(uint8_t)(${a}.${channel}*(1-${t})+${b}.${channel}*${t}+0.5f)`

    // This node's own frame buffer (registers it for global declaration).
    const fbuf = `buf_${id}`
    const ownBuf = (use: BufferUse = {}) => {
      frameBufs.add(id)
      if (use.persists) persistentBufs.add(fbuf)
      return fbuf
    }
    // The buffer of the node feeding `port`, or null if unconnected.
    const srcBuf = (port: string): string | null => {
      const up = incoming.get(`${node.id}:${port}`)
      if (!up) return null
      frameBufs.add(safeId(up.srcId))
      return `buf_${safeId(up.srcId)}`
    }
    /*
     * This output's blackout and dimming, for `ledOutputRuntimeCpp`.
     *
     * A wire where there is one, and otherwise the field beside the socket —
     * the same order the evaluator resolves them in, so the bench and the
     * preview agree. Null on both sides where the port is unwired *and* the
     * field is still lit and undimmed, so an output nobody has touched emits
     * nothing at all and its sketch is byte-for-byte the one it always was.
     * The dimmer reads `outputBrightness`; the Board's `brightness` is the
     * separate global controller setting.
     */
    const outputRuntimeEmit = (target: StudioNode, array: string, count: string) => {
      const stem = safeId(target.id)
      const manual = ledOutputManualExprs(props(target))
      const wiredEnabled = incoming.has(`${target.id}:enabled`)
        ? boolExpr(target.id, 'enabled')
        : manual.enabledExpr
      const wiredBrightness = incoming.has(`${target.id}:brightness`)
        ? floatExpr(target.id, 'brightness', props(target), 'brightness', 1)
        : manual.brightnessExpr
      // A latched bundle is one more factor, combined the way
      // composeLedOutputRuntime combines it: ANDed for blackout, multiplied for
      // level. Neither port needs a precedence rule that way — an unwired one
      // contributes its identity and vanishes from the expression.
      //
      // The direct action ports count as well as the bundle, and asking only
      // about `controls` was a silent parity break: a button on Toggle
      // blackout emitted its latch, flipped `_ledOn_`, and then emitted no
      // runtime block to read it, because both expressions were still null.
      // The preview blacked the fixture out and the device did nothing.
      // Derived from the port list rather than a second copy of the three ids.
      const latched = incoming.has(`${target.id}:controls`)
        || LED_OUTPUT_ACTION_PORTS.some((port) => incoming.has(`${target.id}:${port.id}`))
      return {
        id: stem,
        array,
        count,
        enabledExpr: latched
          ? (wiredEnabled ? `(${wiredEnabled}) && _ledOn_${stem}` : `_ledOn_${stem}`)
          : wiredEnabled,
        brightnessExpr: latched
          ? (wiredBrightness ? `(${wiredBrightness}) * _ledLevel_${stem}` : `_ledLevel_${stem}`)
          : wiredBrightness,
      }
    }

    /*
     * What a status panel draws about the LED output wired into it.
     *
     * The same two expressions `ledOutputRuntimeCpp` scales the pixels with,
     * so a panel reporting 72% and a fixture running at 72% are the same
     * number by construction rather than by two agreeing calculations. The
     * other three readings are compile-time facts — a fixture's name, form and
     * LED count cannot change on the device — and come from the same
     * `ledOutputStatus` helper the evaluator uses, so the fixture row reads
     * identically in preview and on the glass.
     *
     * Ordering is what makes this correct, and it is not incidental: the
     * `display` edge puts the panel after the output in the topological sort,
     * so `_ledOn_`/`_ledLevel_` are this pass's values rather than last
     * pass's. That is the whole reason the Display socket is a real port.
     */
    const ledStatusEmit = (source: StudioNode | undefined | null) => {
      if (!source || source.data.nodeType !== 'MatrixOutput') return undefined
      const runtime = outputRuntimeEmit(source, '', '')
      // The runtime handed in supplies only geometry and naming here; the two
      // live readings are expressions, resolved above.
      const status = ledOutputStatus(
        // The same title the canvas draws, and for the same reason the
        // evaluator resolves it this way: a node label is not persisted.
        nodeDisplayLabel(
          source.data.nodeType, props(source), String(source.data.label ?? 'LED output'),
        ),
        props(source), LED_OUTPUT_RUNTIME_DEFAULT,
      )
      return {
        name: status.name,
        formLabel: status.formLabel,
        ledCount: status.ledCount,
        enabledExpr: runtime.enabledExpr ?? 'true',
        brightnessExpr: runtime.brightnessExpr ?? '1.0f',
      }
    }

    // A statement that seeds `fbuf` from a frame input (or black if unwired).
    const seedFrom = (port: string) => {
      const s = srcBuf(port)
      return s ? `::memmove(${fbuf}, ${s}, sizeof(CRGB) * NUM_LEDS);` : `fill_solid(${fbuf}, NUM_LEDS, CRGB::Black);`
    }
    // A node's `field` output is `field_<id>`; any other field output it has
    // (Slice Tiling's `cell`) is `field_<id>_<port>`, so a second output never
    // shares the first one's buffer.
    const fieldBufName = (nodeId: string, port = 'field') =>
      port === 'field' ? safeId(nodeId) : `${safeId(nodeId)}_${safeId(port)}`
    // This node's own float field buffer for an output port.
    const ownField = (port = 'field', use: BufferUse = {}) => {
      const name = fieldBufName(node.id, port)
      fieldBufs.add(name)
      if (use.persists) persistentBufs.add(`field_${name}`)
      return `field_${name}`
    }
    // The float field buffer of the node output feeding `port`, or null if unconnected.
    const srcField = (port: string): string | null => {
      const up = incoming.get(`${node.id}:${port}`)
      if (!up) return null
      const name = fieldBufName(up.srcId, up.srcPort || 'field')
      fieldBufs.add(name)
      return `field_${name}`
    }

    // Bypassed effect-chain nodes just copy their matching frame/field input
    // into their own buffer, skipping their own render entirely — mirrors the
    // evaluator's bypass so firmware matches the live A/B preview.
    if (p.bypassed) {
      const nodeOutputs = node.data.outputs as { id: string; dataType?: string }[]
      const nodeInputs = node.data.inputs as { id: string; dataType?: string }[]
      const bp = bypassPort(nodeOutputs, nodeInputs)
      const bpType = bp ? nodeOutputs.find((o) => o.id === bp.outPort)?.dataType : undefined
      // A bypassed node skips its own body, so any scalar side outputs it also
      // publishes (e.g. Clock Display's transport readouts) still need a
      // declaration or a downstream reference would not compile.
      const declareScalarOutputs = () => {
        for (const o of nodeOutputs) {
          if (o.dataType === 'float') ln(`  float ${v(o.id)} = 0.0f;`)
          else if (o.dataType === 'bool') ln(`  bool ${v(o.id)} = false;`)
        }
      }
      if (bp && bpType === 'frame') {
        ownBuf()
        ln(`  ${seedFrom(bp.inPort)}`)
        declareScalarOutputs()
        return
      }
      if (bp && bpType === 'field') {
        declareScalarOutputs()
        const src = srcField(bp.inPort)
        const buf = ownField()
        ln(src ? `  memcpy(${buf}, ${src}, sizeof(float) * NUM_LEDS);` : `  memset(${buf}, 0, sizeof(float) * NUM_LEDS);`)
        return
      }
    }

    const scalar = scalarControlCpp(type, id, p, (port, fallback) => f(port, port, fallback))
    if (scalar) {
      scalar.loop.forEach(ln)
      needsMapFloat[0] ||= scalar.needsMapFloat
      needsDisplayText.number ||= scalar.needsDisplayText
      needsT.v ||= scalar.needsTime
      return
    }

    const emitter = NODE_EMITTERS.get(type)
    if (!emitter) {
      // A part with no ports (the Board, a supply, a card) has nothing for the
      // loop to compute, so saying it is unsupported was wrong in every sketch.
      const definition = NODE_LIBRARY.find((entry) => entry.type === type)
      const portless = !!definition && definition.inputs.length === 0 && definition.outputs.length === 0
      if (portless && !SHOW_PIPELINE_NOTES[type]) return
      ln(`  // ${type} — ${SHOW_PIPELINE_NOTES[type] ?? 'not yet supported in code gen'}`)
      return
    }
    emitter({
      ...sketch,
      node, id, p, type, ln, v, f, channelColor, gradientChannel, ownBuf, srcBuf, outputRuntimeEmit,
      ledStatusEmit, seedFrom, ownField, srcField,
    })
  }

  // Emit all node snippets first to collect needsMapFloat and needsT flags.
  // With telemetry on, each node's block is timed for the `top` key and named,
  // by index, in the map comment beside the telemetry globals. A native
  // multi-output render is a template defined above those globals, so its
  // nodes are not timed.
  const timedLabels: string[] = []
  // Each node's block is collected first so the nodes that draw the same
  // pixels every frame can be chosen with their readers known, then drawn once
  // (frameInvariance.ts). Pattern extraction keeps every node live.
  const ownFieldsOf = (stem: string) => [...fieldBufs].filter((name) => name === stem || name.startsWith(`${stem}_`))
  const emitted: (EmittedNodeBlock & { node: StudioNode })[] = []
  for (const node of sorted) {
    const from = loopLines.length
    emit(node)
    const stem = safeId(node.id)
    // A part behind an I2C multiplexer: its channel is opened ahead of its
    // lines, unless the part opens it itself where it talks.
    const block = loopLines.splice(from)
    const bus = block.length > 0 && opensChannelAtLoopLines(node.data.nodeType) ? i2cBusSelect(node) : null
    emitted.push({
      node, id: node.id, nodeType: node.data.nodeType, block: bus ? [`  ${bus}  // this part's I2C multiplexer channel`, ...block] : block,
      ownsBuffer: frameBufs.has(stem) || ownFieldsOf(stem).length > 0,
    })
  }
  const frozen = opts.deferPruning ? new Set<string>()
    : frozenNodeIds(emitted, edges, frameInvariantNodeIds(sorted, edges))
  for (const { node, block } of emitted) {
    const stem = safeId(node.id)
    let lines = block
    if (frozen.has(node.id)) {
      if (frameBufs.has(stem)) persistentBufs.add(`buf_${stem}`)
      for (const name of ownFieldsOf(stem)) persistentBufs.add(`field_${name}`)
      lines = firstFrameOnlyCpp(stem, block)
    }
    const timed = emitTelemetry && !nativeMultiRender ? timedNodeBlock(lines, timedLabels.length) : null
    loopLines.push(...(timed ?? lines))
    if (timed) timedLabels.push(nodeDisplayLabel(node.data.nodeType, props(node), String(node.data.label ?? node.data.nodeType)))
  }
  const irEmission = irRemoteProjectEmission(irNodes)
  for (const line of irEmission.setup) pinSetupLines.add(line)
  // A DIN MIDI node only joins the reader when the interface is on the bench.
  const midiWing = midiDinReaders.length ? midiInterfaceIn(nodes) : null
  const midiDin = midiDinEmission(midiWing ? midiDinReaders : [], {
    rxPin: sanitizePin((midiWing?.data.properties as Record<string, unknown> | undefined)?.midiRxPin, 16),
    ports: firmwareUartPorts(nodes, 'midi'),
  })
  setupLines.push(...midiDin.setup)
  // The DMX sender only where a fixture has the bench's transceiver to send through, and no DMX
  // node reads the line; otherwise the fixtures emit nothing and the validator says why.
  const dmxSendTransceiver = dmxSentFixtures(nodes).length ? dmxTransceiverIn(nodes) : null
  const dmxWiring = dmxSendTransceiver?.data.properties as Record<string, unknown> | undefined
  const dmxSender = dmxSenderEmission(dmxWiring ? {
    txPin: sanitizePin(dmxWiring.dmxTxPin, 17),
    enablePin: sanitizePin(dmxWiring.dmxEnablePin, 21),
    ports: firmwareUartPorts(nodes, 'dmx'),
    slots: dmxSentSlots(nodes),
  } : null)
  setupLines.push(...dmxSender.setup)
  // The fixtures sent over the network, by universe, on the board's one connection.
  const dmxNetworkBoard = networkBoardIn(nodes)
  const dmxNetSender = dmxNetworkSenderEmission(
    dmxNetworkUniverses(nodes).map((universe) => ({
      protocol: universe.protocol, universe: universe.universe, slots: dmxNetworkSlots(universe),
      ...(universe.protocol === 'Art-Net' ? { destinations: dmxArtNetDestinations(universe) } : {}),
    })),
    { name: boardNetworkIdentity(dmxNetworkBoard).hostname, seed: `${dmxNetworkBoard?.id ?? ''}:${boardNetworkIdentity(dmxNetworkBoard).hostname}` },
  )
  loopLines.push(...customDisplayPublication)

  /*
   * What this board sends over the link, read from the wire into each
   * link-out after the graph has run. A display is sent field by field: a
   * normal sketch answers a clock and a power reading, and has no track or
   * pattern to send, so those fields go out at rest.
   */
  const link = boardLink ? boardLinkFirmware(boardLink, boardLinkSends(boardLink, (linkOut, linkProps, field) => {
    const up = incoming.get(`${linkOut.id}:value`)
    if (!up) return null
    const value = `n_${safeId(up.srcId)}_${safeId(up.srcPort)}`
    if (field === null) return value
    if (linkProps.dataType === 'playercontrols') return boardLinkControlsSendExpr(value, field)
    if (linkProps.displayKind === 'clock') return `n_${safeId(up.srcId)}_dateTime`
    if (linkProps.displayKind === 'powerMonitor') return `n_${safeId(up.srcId)}_${safeId(field)}`
    return null
  }), {
    joinsWifi: !!network && !wiredNetworkIn(nodes),
    key: getBoardLinkKey(boardLink.context.linkId),
    telemetry: emitTelemetry,
  }) : null
  if (link) loopLines.push(...link.stage)

  const lines: string[] = []

  // Header (the overclock define must precede the FastLED include)
  const clocklessRoutes = outputConfigs.filter((route) => !SPI_CHIPSETS.has(route.hardware.chipset))
  const overclockHw = multipleOutputs && clocklessRoutes.length > 0
    ? { ...clocklessRoutes[0].hardware, overclock: Math.max(...clocklessRoutes.map((route) => route.hardware.overclock)) }
    : hw
  lines.push(...overclockDefineCpp(overclockHw))
  lines.push(FASTLED_INCLUDE)
  lines.push(...irEmission.includes)
  if (isHub75) lines.push(...hub75IncludesCpp(hub75Hw!))
  if (needsWireHeader) lines.push(`#include <Wire.h>`)
  for (const include of new Set(i2cDistanceSensors.map((n) => distanceSensorLibraryInclude(props(n).partId)))) lines.push(include)
  // The colour panel is driven through the Arduino SPI library rather than
  // bit-banged: a 240x240 frame is 115 KB, which no software loop ships in
  // time. The OLED beside it needs no include for exactly the opposite reason.
  // A custom Display's own panel driver needs the same library, so one push
  // covers both rather than risking two identical #include lines.
  if (tftDisplays.some((display) => !display.parallel) || customDisplayPanels.length > 0) {
    lines.push(TFT_DISPLAY_CPP_INCLUDES)
  }
  if (customDisplays.length > 0) lines.push(CUSTOM_DISPLAY_LVGL_INCLUDE)
  if (network) lines.push(network.include)
  if (link) lines.push(link.include)
  if (needsDmx512) lines.push(...DMX_RECEIVER_INCLUDES_CPP)
  if (audio) lines.push(audio.include)
  // Above every function, because the Arduino .ino preprocessor hoists a
  // prototype for each one to a point above where these types are defined.
  // A helper taking one by reference then fails to compile on a line this
  // generator never wrote.
  if (infoDisplays.length > 0) lines.push(INFO_DISPLAY_CPP_FORWARD)
  if (needsLattice.v) lines.push(LATTICE_CPP_FORWARD)
  if (segmentDisplays.length > 0) lines.push(SEGMENT_DISPLAY_CPP_FORWARD)
  if (tftDisplays.length > 0) lines.push(TFT_DISPLAY_CPP_FORWARD)
  if (customDisplays.length > 0) lines.push(CUSTOM_DISPLAY_LVGL_FORWARD)
  if (stereoVuMeters.length > 0) lines.push(STEREO_VU_CPP_FORWARD)
  if (emitRtcHelpers) lines.push(RTC_CPP_FORWARD)
  lines.push(...environmentSensorForwardsCpp(environmentSensors.map((n) => n.data.properties as Record<string, unknown>)))
  lines.push(``)
  if (ss) {
    lines.push(`#define SS       ${supersample}          // supersample factor: render at SS×, downscale`)
    lines.push(`#define PANEL_W  ${width}`)
    lines.push(`#define PANEL_H  ${height}`)
    lines.push(`#define PANEL_LEDS (PANEL_W * PANEL_H)   // physical LED count`)
    lines.push(`#define WIDTH    (PANEL_W * SS)`)
    lines.push(`#define HEIGHT   (PANEL_H * SS)`)
    lines.push(`#define NUM_LEDS (WIDTH * HEIGHT)        // render-buffer resolution`)
  } else if (rs) {
    lines.push(`#define PANEL_W  ${width}`)
    lines.push(`#define PANEL_H  ${height}`)
    lines.push(`#define PANEL_LEDS (PANEL_W * PANEL_H)   // physical LED count`)
    lines.push(`#define WIDTH    ${renderW}             // render size: half the panel, upscaled at the output`)
    lines.push(`#define HEIGHT   ${renderH}`)
    lines.push(`#define NUM_LEDS (WIDTH * HEIGHT)        // render-buffer resolution`)
  } else {
    lines.push(`#define WIDTH    ${width}`)
    lines.push(`#define HEIGHT   ${height}`)
    lines.push(`#define NUM_LEDS (WIDTH * HEIGHT)`)
  }
  if (shape) lines.push(shapeCountDefineCpp(shape))
  if (multipleOutputs) {
    for (const route of outputConfigs) {
      lines.push(`#define DATA_PIN_${route.safeId} ${route.dataPin}`)
      if (SPI_CHIPSETS.has(route.hardware.chipset)) lines.push(`#define CLOCK_PIN_${route.safeId} ${route.hardware.clockPin}`)
    }
  } else if (!isHub75 && outputNode) {
    lines.push(`#define DATA_PIN ${dataPin}`)
    if (SPI_CHIPSETS.has(hw.chipset)) lines.push(`#define CLOCK_PIN ${hw.clockPin}`)
  }
  lines.push(...amplifierIdle.defines)
  lines.push(``)
  if (multipleOutputs) {
    for (const route of outputConfigs) lines.push(`CRGB leds_${route.safeId}[${route.ledTotal}];`)
  } else if (isHub75) {
    lines.push(...hub75GlobalsCpp(hub75Hw!))
  } else if (outputNode) {
    lines.push(`CRGB leds[${physLeds}];`)
  }
  // One render buffer per frame-producing node so layers can be composited, and
  // one float buffer per field-producing node (FieldFormula …). With `usePsram`
  // these become pointers allocated in setup() (leds stays internal — see
  // PSRAM_ALLOC_CPP); otherwise they're plain static arrays.
  // Native passes declare their persistent buffers inside the pass template.
  const buffers = [
    ...[...frameBufs].map((b) => ['CRGB', `buf_${b}`] as const),
    ...[...fieldBufs].map((b) => ['float', `field_${b}`] as const),
  ]
    .filter(([, name]) => !(nativeMultiRender && persistentBufs.has(name)))
  // Scratch buffers never live at once share one array, and a node seeding
  // its buffer from a source nothing reads afterwards works on that array in
  // place (scratchSharing.ts). The node feeding the output writes into `leds`
  // itself, as does a chain seeding it — an alias, so every reference to it in
  // the loop is unchanged. A buffer named outside the loop keeps its own.
  const aliasId = aliasedTerminalId()
  const outsideLoop = [...globalLines, ...setupLines, ...customDisplaySamples, ...pinSetupLines].join('\n')
  const scratch = new Map(buffers.filter(([, name]) => !persistentBufs.has(name)
    && !new RegExp(`\\b${name}\\b`).test(outsideLoop)).map(([type, name]) => [name, type]))
  const sharing = shareScratchBuffers(loopLines, scratch, aliasId ? `buf_${aliasId}` : null)
  loopLines.splice(0, loopLines.length, ...sharing.loop)
  const psramAllocs: string[] = []
  const aliasLines: string[] = []
  for (const [type, name] of buffers) {
    const target = sharing.aliases.get(name)
    // Never a PSRAM buffer for `leds`: `leds` is always internal.
    if (target === 'leds') { lines.push(bufferAliasCpp(type, name, target, false)); continue }
    if (target) { aliasLines.push(bufferAliasCpp(type, name, target, usePsram)); continue }
    const d = bufferDeclCpp(type, name, persistentBufs)
    const ps = usePsram ? psramBufferDecl(d) : null
    if (ps) { lines.push(ps.decl); psramAllocs.push(ps.alloc) }
    else lines.push(d)
  }
  lines.push(...aliasLines)
  if (!nativeMultiRender) {
    for (const [id, capacity] of feedbackHistoryBufs) {
      const d = `CRGB _fb_${id}[${capacity}][NUM_LEDS];`
      const ps = usePsram ? psramBufferDecl(d) : null
      if (ps) { lines.push(ps.decl); psramAllocs.push(ps.alloc) }
      else lines.push(d)
    }
  }
  lines.push(``)
  if (usePsram) {
    lines.push(PSRAM_ALLOC_CPP)
    lines.push(``)
  }

  if (needsShims.v) {
    lines.push(CPP_SHIM_HELPERS)
    lines.push(``)
  }

  if (needsDisplayText.number || needsDisplayText.dateTime) {
    lines.push(displayTextCppHelpers({ ...needsDisplayText, copy: false }))
    lines.push(``)
  }

  if (segmentDisplays.length > 0) {
    lines.push(segmentDisplayHelpersCpp(segmentDisplayHelperProfile(segmentDisplays)))
    for (const display of segmentDisplays) lines.push(segmentDisplayGlobalCpp(display))
    lines.push(``)
  }

  if (infoDisplays.length > 0) {
    lines.push(infoDisplayHelpersCpp(infoDisplayHelperProfile(infoDisplays)))
    for (const display of infoDisplays) lines.push(infoDisplayGlobalCpp(display))
    lines.push(``)
  }

  if (playerControlNodes.length > 0) {
    lines.push(PLAYER_CONTROLS_CPP)
    // Latch state is per output rather than per bundle: two fixtures wired to
    // one Player Controls both go dark on a press, and each then remembers its
    // own level from there.
    for (const output of ledLatchOutputs) lines.push(ledOutputLatchGlobalCpp(output))
    lines.push(``)
  }

  // One _xptPoint definition regardless of how many panels sample it — a
  // touch-capable TransportDisplay and a touch-capable custom Display can
  // both be on the same bench.
  let xptPointHelpersEmitted = false
  const emitXptPointHelpersOnce = (): void => {
    if (xptPointHelpersEmitted) return
    lines.push(TFT_TOUCH_CPP_HELPERS)
    // `_resPoint` calls `_touchMap`, which lives in the block above, so it is
    // only ever appended after it - and only when a bare sheet is fitted,
    // since an SPI-only build has no use for the analog reads.
    // A bare sheet can be read by either half — a fixed layout or a screen
    // design — so the analog reads are gated on any panel in the build having
    // one, not on the fixed-layout list alone. Asking only that list emitted a
    // screen design's `_resPoint` call with nothing defining it.
    if (tftTouches.some((touch) => touch.resistive)
      || customDisplayPanels.some((panel) => panel.resistive)) {
      lines.push(RESISTIVE_TOUCH_CPP_HELPERS)
    }
    xptPointHelpersEmitted = true
  }
  if (tftDisplays.length > 0) {
    lines.push(tftDisplayHelpersCpp(tftDisplayHelperProfile(tftDisplays)))
    if (tftTouches.length > 0) emitXptPointHelpersOnce()
    for (const touch of tftTouches) lines.push(tftTouchGlobalCpp(touch))
    for (const display of tftDisplays) lines.push(tftDisplayGlobalCpp(display))
    lines.push(``)
  }

  if (customDisplays.length > 0) {
    lines.push(CUSTOM_DISPLAY_LVGL_HELPERS)
    // A placed Colour Picker calls it only where its output is read.
    if ([...customDisplaySamples, ...loopLines].some((line) => line.includes('_cdHueColor('))) lines.push(CUSTOM_DISPLAY_LVGL_HUE_COLOR_CPP)
    // Only a log-scale Slider or Dial travels its range logarithmically.
    if ([...customDisplaySamples, ...loopLines].some((line) => line.includes('_rsLog'))) lines.push(RANGE_SCALE_LOG_CPP)
    if (customDisplays.some((display) => customDisplayNeedsNavigation(display.document))) lines.push(CUSTOM_DISPLAY_LVGL_NAVIGATION_CPP)
    if (customDisplays.some((display) => customDisplayNeedsKeyboard(display.document))) lines.push(CUSTOM_DISPLAY_LVGL_TEXT_ENTRY_CPP)
    // Called only from a reading's update, so only where one is bound.
    if (customDisplayPublication.some((line) => line.includes('_cdFitText('))) lines.push(CUSTOM_DISPLAY_LVGL_TEXT_FIT_CPP)
    if (customDisplayPublication.some((line) => line.includes('_cdChartSample('))) lines.push(CUSTOM_DISPLAY_LVGL_CHART_CPP)
    if (customDisplayPublication.some((line) => line.includes('_cdSpectrumSample('))) lines.push(CUSTOM_DISPLAY_LVGL_SPECTRUM_CPP)
    lines.push(CUSTOM_DISPLAY_LVGL_TIMING_CPP)
    if (customDisplayPanels.some((panel) => panel.touch)) emitXptPointHelpersOnce()
    const emittedAssets = new Set<string>()
    for (const display of customDisplays) {
      const assetStem = display.assetId ?? display.id
      if (display.assets && !emittedAssets.has(assetStem)) {
        emittedAssets.add(assetStem)
        lines.push(customDisplayAssetsCpp(assetStem, display.document, display.assets))
      }
      lines.push(customDisplayLvglGlobalCpp(display))
    }
    for (const panel of customDisplayPanels) {
      lines.push(customDisplayPanelGlobalCpp(panel))
      lines.push(customDisplayPanelHelpersCpp(panel))
    }
    lines.push(``)
  }

  if (stereoVuMeters.length > 0) {
    lines.push(stereoVuHelpersCpp(vuNeeds))
    lines.push(``)
  }

  if (needsPhi.v) {
    lines.push(PHI_DEFINE_CPP)
    lines.push(``)
  }

  if (needsSdf.v) {
    lines.push(SDF_HELPER_CPP)
    lines.push(``)
  }

  if (needsLatticeQ.v) {
    lines.push(LATTICE_Q12_CPP)
    lines.push(``)
  }

  if (needsLattice.v) {
    lines.push(LATTICE_HELPER_CPP)
    lines.push(``)
  }

  if (needsTruchet.v) {
    lines.push(TRUCHET_HELPER_CPP)
    lines.push(``)
  }

  if (needsTuring.v) {
    lines.push(TURING_HELPER_CPP)
    lines.push(``)
  }

  if (needsFluid.v) {
    lines.push(FLUID_HELPER_CPP)
    lines.push(``)
  }

  if (needsFourier.v) {
    lines.push(FOURIER_HELPER_CPP)
    lines.push(``)
  }

  if (needsWrapX.v) {
    lines.push(WRAP_X_HELPER_CPP)
    lines.push(``)
  }

  if (needsHsv.v) {
    lines.push(HSV_HELPER_CPP)
    lines.push(``)
  }

  if (needsHueMix.v) {
    lines.push(HUE_MIX_HELPER_CPP)
    lines.push(``)
  }

  if (needsAtan16.v) {
    lines.push(ATAN16_HELPER_CPP)
    lines.push(``)
  }

  if (needsSymmetry.v) {
    lines.push(SYMMETRY_HELPER_CPP)
    lines.push(``)
  }

  if (needsXyMap.v && !nativeMultiRender) {
    lines.push(`// Row-major coordinate map for FastLED 3.10+'s blur2d (buffers are always`)
    lines.push(`// row-major; serpentine wiring is remapped only at MatrixOutput).`)
    lines.push(`fl::XYMap _xyMap = fl::XYMap::constructRectangularGrid(WIDTH, HEIGHT);`)
    lines.push(``)
  }

  if (needsMapFloat[0]) {
    lines.push(MAP_FLOAT_CPP)
    lines.push(``)
  }

  if (needsKelvin.v) {
    lines.push(`// Approximate black-body white point for a colour temperature (Kelvin).`)
    lines.push(KELVIN_TO_RGB_CPP)
    lines.push(``)
  }

  if (needsFrameSample.v) {
    lines.push(FRAME_SAMPLE_HELPER_CPP)
    lines.push()
  }

  if (need3d.v) {
    lines.push(TRANSITION_3D_HELPERS_CPP)
    lines.push()
  }

  if (needsWorley.v) {
    lines.push(WORLEY_HASH_CPP)
    lines.push(``)
  }

  if (needsSimplex.v) {
    lines.push(SIMPLEX_HELPER_CPP)
    lines.push(``)
  }

  // A shape's map is the composition pixel each LED reads, baked from the same
  // pure helper the live preview routes through, so the circle on the bench and
  // the circle in the preview are the same circle by construction.
  if (multipleOutputs) {
    for (const route of outputConfigs) {
      if (!route.shape) continue
      lines.push(...shapeTableCpp(route.shape, {
        table: shapeTableName(route.shape.kind, `_${route.safeId}`),
        length: String(route.shape.table.length),
        label: cppComment(route.label),
      }))
      lines.push(``)
    }
  } else if (shape) {
    const macro = SHAPE_COUNT_MACRO[shape.kind]
    lines.push(...shapeTableCpp(shape, {
      table: shapeTableName(shape.kind),
      length: shape.kind === 'positions' ? `${macro} * 2` : macro,
    }))
    lines.push(``)
  }

  if (multipleOutputs) {
    for (const route of outputConfigs) {
      if (!route.xyTable) continue
      lines.push(`// Physical wiring map for ${cppComment(route.label)}.`)
      lines.push(`const uint16_t _xytable_${route.safeId}[${route.width * route.height}] PROGMEM = { ${route.xyTable.join(',')} };`)
      lines.push(`uint16_t XY_${route.safeId}(uint8_t x, uint8_t y) { return pgm_read_word(&_xytable_${route.safeId}[(uint16_t)y * ${route.width} + x]); }`)
      lines.push(``)
    }
  } else if (xyTable) {
    lines.push(`// Physical wiring map (grid index -> physical LED index), baked from`)
    lines.push(`// LED output layout/serpentine/tile settings.`)
    lines.push(`const uint16_t _xytable[${width * height}] PROGMEM = { ${xyTable.join(',')} };`)
    lines.push(`uint16_t XY(uint8_t x, uint8_t y) { return pgm_read_word(&_xytable[(uint16_t)y * ${panelW} + x]); }`)
    lines.push(``)
  }

  if (audio) {
    lines.push(...audio.code)
    lines.push(``)
  }

  for (const meter of stereoVuMeters) {
    const id = stereoVuBuiltInPaletteId(meter, vuNeeds)
    if (id) usedPalettes.add(id)
  }

  // Ahead of every helper that opens a multiplexer channel: the clock's among them.
  const i2cMultiplexerGlobals = i2cMultiplexerGlobalsCpp([...i2cBusesOpened], i2cMultiplexerLinks(nodes))
  if (i2cMultiplexerGlobals.length) {
    lines.push(...i2cMultiplexerGlobals)
    lines.push('')
  }
  if (emitRtcHelpers) {
    lines.push(...rtcHelperCpp())
  }
  if (needsDs3231) {
    lines.push(...rtcChipHelperCpp(rtcModuleDevice(nodes), rtcSelect))
  }
  if (powerMonitors.length > 0) lines.push(...powerMonitorHelperCpp(powerMonitors.map(props)))
  if (presenceSensors.length > 0) lines.push(...PRESENCE_SENSOR_HELPER_CPP)
  if (needsDmx512) lines.push(...DMX_RECEIVER_HELPER_CPP)
  lines.push(...lightSensorHelperBlocksCpp(digitalLightSensors.map(props)).flatMap((block) => block.split('\n')))
  // Only the chips this sketch reads: a BMP280 alone carries no humidity code.
  lines.push(...environmentSensorHelperBlocksCpp(environmentSensors.map((n) => n.data.properties as Record<string, unknown>)).flatMap((block) => block.split('\n')))
  if (temperatureSensors.length > 0) lines.push(...TEMPERATURE_SENSOR_HELPER_CPP)
  if (pulseDistanceSensors.length > 0) lines.push(...DISTANCE_SENSOR_HELPER_CPP)
  if (analogSensors.length > 0) lines.push(...ANALOG_SENSOR_HELPER_CPP)
  if (joysticks.length > 0) lines.push(...JOYSTICK_HELPER_CPP)
  // A keypad on a GPIO expander is scanned by the expander's own routine.
  lines.push(...keypadHelpersFor(keypads.filter((n) => keypadScansOnController(props(n))).map((n) => props(n).partId)))
  if (motionVectors.length > 0) lines.push(...motionVectorHelperBlocksCpp(motionVectors.map((sensor) => props(sensor))))
  if (touchPads.length > 0) lines.push(...touchPadHelperBlocksCpp(touchPads.map((sensor) => props(sensor))))

  if (network) lines.push(network.bootstrap)
  if (clockSync) { lines.push(boardSyncGlobalsCpp(clockSync, false, false, boardSyncIdentity(nodes))); lines.push(``) }
  if (link) lines.push(link.globals)

  lines.push(...customPaletteDeclarationsCpp(usedPalettes))
  lines.push(``)

  for (const meter of stereoVuMeters) lines.push(stereoVuGlobalCpp(meter, vuNeeds))
  if (stereoVuMeters.length > 0) lines.push(``)

  // File-scope code from Code nodes (helpers, persistent vars, palettes).
  if (globalLines.length) {
    lines.push(...globalLines)
  }
  if (irEmission.globals.length) {
    lines.push(...irEmission.globals)
    lines.push('')
  }
  if (midiDin.globals.length) {
    lines.push(...midiDin.globals)
    lines.push('')
  }
  if (dmxSender.globals.length || dmxNetSender.globals.length) lines.push(...DMX_LEVEL_CPP)
  if (dmxSender.globals.length) {
    lines.push(...dmxSender.globals)
    lines.push('')
  }
  if (dmxNetSender.globals.length) {
    lines.push(...dmxNetSender.globals)
    lines.push('')
  }
  if (gpioExpanderCpp.globals.length) {
    lines.push(...gpioExpanderCpp.globals)
    lines.push('')
  }
  if (adcExpanderCpp.globals.length) {
    lines.push(...adcExpanderCpp.globals)
    lines.push('')
  }

  if (nativeMultiRender) {
    // One source render body, instantiated once per distinct shape. Template
    // instantiation gives every pass its own function-local static evaluator
    // state, while buf_/field_ remain one maximum-sized global set reused by
    // the calls in sequence.
    const renderBody = loopLines.map((line) => line
      .replace(/\bNUM_LEDS\b/g, 'RENDER_LEDS')
      .replace(/\bWIDTH\b/g, 'RENDER_WIDTH')
      .replace(/\bHEIGHT\b/g, 'RENDER_HEIGHT'))
    // Explicit template prototype keeps Arduino's .ino preprocessor from
    // inventing a non-template overload above the definition. The template
    // header shares the signature's line: when this is the sketch's first
    // function, arduino-cli inserts its prototypes at the signature's line,
    // which would otherwise split the header from the function it names.
    lines.push(`template<uint8_t RENDER_PASS, int RENDER_WIDTH, int RENDER_HEIGHT> float renderOutputPass(float t);`)
    lines.push(`template<uint8_t RENDER_PASS, int RENDER_WIDTH, int RENDER_HEIGHT> float renderOutputPass(float t) {`)
    lines.push(`  static constexpr int RENDER_LEDS = RENDER_WIDTH * RENDER_HEIGHT;`)
    for (const name of persistentBufs) {
      lines.push(`  static ${name.startsWith('field_') ? 'float' : 'CRGB'} ${name}[RENDER_LEDS];`)
    }
    for (const [id, capacity] of feedbackHistoryBufs) {
      lines.push(`  static CRGB _fb_${id}[${capacity}][RENDER_LEDS];`)
    }
    if (needsXyMap.v) {
      lines.push(`  static fl::XYMap _xyMap = fl::XYMap::constructRectangularGrid(RENDER_WIDTH, RENDER_HEIGHT);`)
    }
    lines.push(...renderBody)
    lines.push(`  return ${masterSpeedEmit.speedExpr
      ? `constrain(${masterSpeedEmit.speedExpr}, ${masterSpeedEmit.min.toFixed(1)}f, ${masterSpeedEmit.max.toFixed(1)}f)`
      : `${masterSpeedEmit.initial.toFixed(4)}f`};`)
    lines.push(`}`)
    lines.push(``)
  }

  if (emitTelemetry) {
    // After every panel, so `sizeof` sees the buffers rather than a number this
    // generator guessed at — an estimate that reports itself proves nothing.
    lines.push(TELEMETRY_GLOBALS_CPP)
    if (timedLabels.length) lines.push(telemetryNodeMapLine(distinctTelemetryLabels(timedLabels)))
  }
  lines.push(`void setup() {`)
  lines.push(...amplifierIdle.setup)
  lines.push(...psramAllocs)
  lines.push(...pinSetupLines)
  // Share one serial port between telemetry, hardware diagnostics and RTC commands.
  const inputDebug = sorted.some((node) => SERIAL_DEBUG_INPUT_TYPES.includes(node.data.nodeType) && props(node).debug === true)
  if ((emitTelemetry || irEmission.debug || inputDebug) && !needsDs3231) {
    lines.push(emitTelemetry ? TELEMETRY_SERIAL_BEGIN_CPP : '  Serial.begin(115200);  // Hardware diagnostics')
  } else if (link?.receives && !needsDs3231) {
    lines.push('  Serial.begin(115200);  // board link reports a schema mismatch')
  }
  // Must run before any other LVGL call — every custom Display's screen and
  // panel setup below (in setupLines) creates LVGL objects.
  if (customDisplays.length > 0) lines.push(...customDisplayLvglInitCpp())
  // The wired interface has to exist before an Art-Net socket is opened on it
  // in setupLines below. Starting it does not wait for a cable or an address.
  if (network) lines.push(...network.setup)
  lines.push(...setupLines)
  // After the panels and touch above have driven their chip selects high.
  if (needsSdVideo.v) lines.push(`#if defined(ESP32)`, `  _sdvReady = _sdvMount();`, `#endif`)
  // After the network setup: a linked board on Wi-Fi starts the connection it rides.
  if (link) lines.push(...link.setup)
  if (customDisplays.length > 0) lines.push(customDisplayLvglTimingSetupCpp())
  lines.push(...infoDisplayStartupStageBatchCpp(infoDisplays, 1))
  lines.push(...infoDisplayStartupStageBatchCpp(infoDisplays, 2))
  if (multipleOutputs) {
    for (const route of outputConfigs) {
      lines.push(...fastledSetupCpp(route.hardware, {
        dataPinMacro: `DATA_PIN_${route.safeId}`,
        clockPinMacro: `CLOCK_PIN_${route.safeId}`,
        brightness: null,
        ledCountMacro: String(route.ledTotal),
        ledsName: `leds_${route.safeId}`,
        controllerName: `controller_${route.safeId}`,
      }))
    }
    lines.push(`  FastLED.setBrightness(255);  // controller brightness is applied while routing pixels`)
  } else if (isHub75) {
    lines.push(...hub75SetupCpp(hub75Hw!))
  } else if (outputNode) {
    lines.push(...fastledSetupCpp(hw, (split || shape) ? { ledCountMacro: physLeds } : {}))
  }
  for (const meter of stereoVuMeters) {
    const meterHw = ledHardwareFromProps(meter.properties)
    lines.push(...fastledSetupCpp(meterHw, stereoVuRailSetupOptions(meter, 'left')))
    lines.push(...fastledSetupCpp(meterHw, stereoVuRailSetupOptions(meter, 'right')))
  }
  // A HUB75 panel registers no FastLED controller, so nothing above set the Board's level for the rails.
  if (isHub75 && stereoVuMeters.length > 0) lines.push(`  FastLED.setBrightness(${controller.brightness});`)
  if (stereoVuMeters.length > 0) {
    lines.push(`  // The fixture scales its own pixels first; the Board's FastLED master brightness`)
    lines.push(`  // and global power limiter then apply to the matrix and both rails together.`)
  }
  // HUB75 has no FastLED CLEDController registered, so setMaxPowerInVoltsAndMilliamps
  // would have nothing to throttle.
  if (powerLimit && !isHub75 && (outputNode || stereoVuMeters.length > 0)) {
    lines.push(...powerLimitSetupCpp(nodes, volts, milliamps))
  }
  lines.push(...infoDisplayStartupStageBatchCpp(infoDisplays, 3))
  lines.push(...infoDisplayStartupStageBatchCpp(infoDisplays, 4))
  if (emitEngine) lines.push(`  setupAudio();`)
  lines.push(...infoDisplayStartupStageBatchCpp(infoDisplays, 5))
  lines.push(...infoDisplayStartupStageBatchCpp(infoDisplays, 6))
  lines.push(`}`)
  lines.push(``)

  lines.push(`void loop() {`)
  if (emitTelemetry) lines.push(TELEMETRY_LOOP_BEGIN_CPP)
  if (emitEngine) lines.push(`  updateAudio();`)
  if (needsDs3231) lines.push(`  _rtcHandleSerialSet();`)
  if (needsT.v) lines.push(...masterClockLoopCpp(masterSpeedEmit, clockSync !== null))
  // After the clock snapshot: a follower's offset applies from the next pass.
  if (clockSync) lines.push(boardSyncServiceCallCpp(clockSync, null))
  if (link) lines.push(...link.receive)
  for (const panel of customDisplayPanels) {
    if (!panel.touch) continue
    const read = `lv_indev_read(_cdIndev_${panel.id});`
    lines.push(panel.enabledExpr === 'true' ? `  ${read}` : `  if (_cdPanelOn_${panel.id}) ${read}`)
  }
  lines.push(...customDisplaySamples)
  // After the snapshot and before the walk, including a multi-output render
  // function that reads these bools from file scope. One decode per pass.
  lines.push(...irEmission.sample)
  lines.push(...midiDin.poll)
  lines.push(...gpioExpanderCpp.poll)
  lines.push(...adcExpanderCpp.poll)
  if (nativeMultiRender) {
    renderPasses.forEach((pass, index) => {
      const call = `renderOutputPass<${index}, ${pass.width}, ${pass.height}>(${needsT.v ? 't' : '0.0f'})`
      if (index === 0 && masterSpeedEmit.speedExpr && needsT.v) lines.push(`  _tSpeed = ${call};  // resolved for the next frame`)
      else lines.push(`  ${call};`)
    })
  } else {
    lines.push(...loopLines)
    if (needsT.v) lines.push(...masterSpeedUpdateCpp(masterSpeedEmit))
  }
  lines.push(...dmxSender.send)
  lines.push(...dmxNetSender.send)
  lines.push(...gpioExpanderCpp.flush)
  if (multipleOutputs || stereoVuMeters.length > 0) {
    lines.push(`  FastLED.show();`)
  }
  // Bounded by its own wall-clock gate, so a fast LED loop cannot over-service
  // it and a slow one still redraws promptly.
  if (customDisplays.length > 0) lines.push(customDisplayLvglTimingLoopCpp())
  if (link) lines.push(...link.transmit)
  // Before the pacing delay: the report then measures the work a pass did, not
  // the sleep it was told to take.
  if (emitTelemetry) lines.push(TELEMETRY_REPORT_CPP)
  lines.push(loopPacingCpp(controller.frameRate))
  lines.push(`}`)

  const source = specializeCpp(withoutUnusedFastLed(withTelemetryGlobals(lines)).join('\n'), boardCppFacts(capabilityNodes))
  if (opts.deferPruning) return source
  const hasTerminal = nodes.some((node) => TERMINAL_NODE_TYPES.has(node.data.nodeType))
  const finished = hasTerminal ? withoutUnusedFastLed(finishCpp(source).split('\n')).join('\n') : source
  // Seeded after pruning, so only a random call that survived it earns one.
  const seeded = withBootEntropy(finished)
  // Last, on the finished text, so the Board's LED driver meets every output's
  // `addLeds` line the way the show and player generators' passes do.
  return withQualifiedMinMax(withLedDriver(
    withI2cClock(withOutputGammaTables(withLoopPacing(
      seeded === finished ? finished : specializeCpp(seeded, boardCppFacts(capabilityNodes)),
      { sendsBlockInterrupts: boardSendsBlockInterrupts(capabilityNodes) },
    )), i2cClockHz(controller.i2cSpeed)),
    selectedLedDriver(capabilityNodes),
  ))
}

const FASTLED_INCLUDE = '#include <FastLED.h>'

/**
 * Leave FastLED out of a sketch that never draws an LED.
 *
 * A screen-only build - a panel and a screen design, no LED output anywhere
 * - needs no FastLED, and the include is expensive, because arduino-cli
 * compiles every source file in a library folder whether the sketch uses it
 * or not. The loop's pacing call names no FastLED symbol, and
 * `withLoopPacing` gives a sketch with no send the sleep-only form.
 *
 * Decided from what was actually emitted rather than from a list of features
 * that imply FastLED, so a node added later that draws pixels keeps the
 * include without anyone remembering to say so. Deliberately conservative:
 * anything that so much as looks like FastLED keeps it, because being wrong
 * that way costs a compile we already pay for today, while being wrong the
 * other way breaks the build.
 */
export function withoutUnusedFastLed(lines: string[]): string[] {
  // `fl::` is FastLED's own namespace; the lib8tion names cover the random,
  // wave, easing and fixed-point maths helpers emitted code calls by name.
  const uses = /\bfl::|\b(FastLED|CRGB\w*|CHSV|CHSVPalette\w*|ColorFromPalette|CLEDController|CPixelView|fill_solid|fill_rainbow|fill_gradient\w*|fadeToBlackBy|fadeLightBy|nblend|blend|nscale8\w*|blend8|beat(?:sin)?\d*|inoise\d*|EVERY_N_\w+|q(?:add|sub|mul)\d+|scale\d+\w*|random\d+\w*|ease\d+\w*|(?:sin|cos)\d+|(?:tri|quad|cubic)wave\d+|lerp\d+by\d+|map8|sqrt16|(?:dim|brighten)8\w*|avg\d+\w*|(?:abs|add|sub|mul)8)\b/
  const needed = lines.some((line) => line !== FASTLED_INCLUDE && uses.test(line))
  if (needed) return lines
  return lines.filter((line) => line !== FASTLED_INCLUDE)
}
