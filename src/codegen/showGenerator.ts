// Generative pattern-show codegen (Phase 4). Turns a
//   PatternCollection → PatternMaster → MatrixOutput
// graph into a single controller sketch: one render_pN() function per collected
// pattern, plus a loop that holds a random pattern for a random dwell and
// crossfades into another (the firmware mirror of evalPatternShow). The
// per-pattern bodies are produced by reusing generateCpp on each pattern's
// subgraph and rewriting it into a function — so every node type already
// supported by the generator works inside a show with no extra wiring.
//
// Implements the full 26-style transition pool (via a wired TransitionPool) and
// the beat trigger (via the hosted audio input's _audioBeat). Remaining scope: a
// single controller file — multi-file (.h-per-pattern) output is a follow-up.
// The full transition pool, beat-triggered early advance, and particle overlay
// were later hardware-validated on ESP32-S3 + INMP441 hardware.

import { xyTableCpp } from './output/xyTableCpp'
import type { StudioNode, StudioEdge } from '../state/graphStore'
import { unresolvedSketchNotice, withoutUnresolved } from '../build/parts/partResolution'
import type { GroupRegistry } from '../state/graphEvaluator'
import { ENGINE_FRAME_NODE_TYPE, enginePostChain, type EnginePostChain } from './enginePostChain'
import { expandGroups } from '../state/expandGroups'
import { resolveAudioCapabilitySource } from '../state/audio/audioCapabilities'
import { customPaletteDeclarationsCpp } from '../state/palettes/paletteCatalog'
import { generateCpp, audioEngineForGraph, psramBufferDecl, PSRAM_ALLOC_CPP, ledHardwareFromProps, overclockDefineCpp, fastledSetupCpp, hub75HardwareFromProps, hub75SetupCpp, hub75IncludesCpp, hub75GlobalsCpp, hub75BlitRowsCpp, PHI_DEFINE_CPP } from './cppGenerator'
import { SPI_CHIPSETS, HUB75_CHIPSET } from '../state/nodeLibrary'
import { transitionStyleIds } from './performanceGenerator'
import { isAudioReactiveSubgraph } from '../state/patterns/audioReactiveSubgraph'
import { PARTICLE_HASH_CPP, PARTICLE_OVERLAY_CPP, TRANSITION_3D_HELPERS_CPP, transitionHelperCpp, transitionSupportCpp } from './helpers/transitionHelperCpp'
import { playerParticleBurstCpp, playerParticlesActive, playerParticlesWiredTo, type PlayerParticlesConfig } from './player/playerParticlesConfig'
import { bootEntropySetupCpp, ESP_RANDOM_INCLUDE_CPP } from './bootEntropyCpp'
import { SDF_HELPER_CPP } from './helpers/sdfHelperCpp'
import { LATTICE_HELPER_CPP, LATTICE_CPP_FORWARD } from './helpers/latticeHelperCpp'
import { TRUCHET_HELPER_CPP } from './helpers/truchetHelperCpp'
import { TURING_HELPER_CPP } from './helpers/turingHelperCpp'
import { ATAN16_HELPER_CPP, LATTICE_Q12_CPP } from '../nodes/shared/integerPatterns'
import { FLUID_HELPER_CPP } from './helpers/fluidHelperCpp'
import { FOURIER_HELPER_CPP } from './helpers/fourierHelperCpp'
import { SIMPLEX_HELPER_CPP } from './helpers/simplexHelperCpp'
import { FRAME_SAMPLE_HELPER_CPP } from './helpers/frameSampleHelperCpp'
import { patternSourceProfiles, wiredTransitionStyles } from '../state/patterns/patternCollectionWiring'
import { SYMMETRY_HELPER_CPP } from './helpers/symmetryHelperCpp'
import { HUE_MIX_HELPER_CPP } from './helpers/hueMixHelperCpp'
import { HSV_HELPER_CPP } from './helpers/hsvHelperCpp'
import { WRAP_X_HELPER_CPP } from './helpers/wrapXHelperCpp'
import { POLINE_HELPER_CPP } from './helpers/polineHelperCpp'
import { displayTextCppHelperBlocks } from './displays/displayTextCpp'
import { CUSTOM_FONT_CPP_BLOCK, fontCppHelper } from '../nodes/shared/fontCpp'
import { DEFAULT_FONT_ID, TEXT_FONT_IDS } from '../nodes/shared/font'
import { buildXYTable } from '../state/output/xyLayout'
import { SHAPE_COUNT_MACRO, shapeCopyCpp, shapeCountDefineCpp, shapeMapFor, shapeTableCpp, shapeTableName } from './output/shapeMapCpp'
import { bothCpp, type SwitchCpp, cppComment, floatLit } from './cppLiterals'
import { sanitizePin } from './hardwarePins'
import { bufferAliasCpp, parseBufferAlias, parseBufferDecl, type RenderBufferType } from './renderBuffers'
import { applyEntryReset, entrySlotCpp, persistentBuffer, type PersistentBuffer } from './player/entryReset'
import { patternPickCpp } from './player/patternPickCpp'
import { type EnergyBand, type PatternEntryPolicy } from '../state/patterns/patternPick'
import { patternSetSources, type PatternSetRanges } from '../state/patterns/patternSets'
import { asPatternSteps, type PatternStep } from '../state/patterns/patternSequence'
import { sequenceRolesCpp, sequenceRoleVar, sequenceTableCpp } from './player/patternSequenceCpp'
import { sequenceRoleNames } from '../state/patterns/patternSequence'
import { patternPacingCpp } from './player/patternPacingCpp'
import { sketchFileBlock } from './sketchBundle'
import {
  SLIDESHOW_MIN_HOLD_SEC,
  SLIDESHOW_SILENCE_FADE_IN_SEC,
  SLIDESHOW_SILENCE_FADE_OUT_SEC,
  SLIDESHOW_SILENCE_THRESHOLD,
  slideshowSettings,
  type PatternSlideshowOrder,
} from '../state/patterns/patternSlideshow'
import { compositionDims, outputRoutes } from '../state/output/outputRouting'
import { isLinearForm, outputCanvasDims, outputForm } from '../state/output/ledOutputForm'
import { halfDim, renderScaleHalf, wantsSupersample } from '../state/output/renderScale'
import { renderScaleDefinesCpp, renderScaleUpscaleCpp, supersampleDownscaleCpp, upscaleIsQuarter } from './output/renderScaleCpp'
import { controllerSettings, i2cClockHz, ledPropsWithController } from '../build/controllerSettings'
import { boardSendsBlockInterrupts, isLoopPacing, loopPacingCpp, withLoopPacing } from './loopPacing'
import { withLedDriver } from './output/ledDriverCpp'
import { selectedLedDriver } from '../build/ledDriverSelection'
import { selectedPhysicalBoardProfile } from '../build/boards/boardProfiles'
import {
  TELEMETRY_LOOP_BEGIN_CPP, TELEMETRY_REPORT_CPP, TELEMETRY_SERIAL_BEGIN_CPP,
  TELEMETRY_GLOBALS_CPP, boardSupportsTelemetry, withTelemetryGlobals,
} from './deviceTelemetryCpp'
import { amplifierIdleCpp } from './audio/amplifierIdle'
import { i2cDisplayBusPins, playerDisplaysFromGraph, SHOW_DISPLAY_EXPRESSIONS } from './player/playerDisplays'
import { boardLinkFirmware } from './peripherals/espNowLinkCpp'
import { getBoardLinkKey } from '../state/peripherals/boardLinkKey'
import { wiredNetworkIn } from '../state/peripherals/ethernetModule'
import {
  infoDisplayHelpersCpp, infoDisplayHelperProfile, INFO_DISPLAY_CPP_FORWARD, infoDisplayGlobalCpp,
  infoDisplaySetupCpp, infoDisplayLoopCpp, infoDisplayStartupStageBatchCpp, type InfoDisplayEmit,
} from './displays/infoDisplayCpp'
import {
  segmentDisplayHelpersCpp, segmentDisplayHelperProfile, SEGMENT_DISPLAY_CPP_FORWARD, segmentDisplayGlobalCpp,
  segmentDisplaySetupCpp, segmentDisplayLoopCpp, type SegmentDisplayEmit,
} from './displays/segmentDisplayCpp'
import {
  tftDisplayHelperProfile, tftDisplayHelpersCpp, TFT_DISPLAY_CPP_FORWARD, TFT_DISPLAY_CPP_INCLUDES,
  tftDisplayGlobalCpp, tftDisplaySetupCpp, tftDisplayLoopCpp, type TftDisplayEmit,
} from './displays/tftDisplayCpp'
import {
  RESISTIVE_TOUCH_CPP_HELPERS, TFT_TOUCH_CPP_HELPERS, tftTouchGlobalCpp, tftTouchServiceCpp, tftTouchSetupCpp, type TftTouchEmit,
} from './displays/tftTouchCpp'
import { PATTERN_SELECTION_CPP, PATTERN_SELECTION_CPP_FORWARD, patternChoiceCpp } from './player/patternSelectionCpp'
import { homeAssistantShowLink } from '../state/peripherals/homeAssistant'
import { patternNameStringCpp, patternNameTableCpp, patternThumbnailTableCpp, THUMBNAIL_DRAW_CPP } from './displays/patternThumbnailCpp'
import {
  bindsAnyField, DISPLAY_NAME_SOURCE_FIELDS, DISPLAY_SELECTION_SOURCE_FIELDS,
} from './displays/displaySourceExpressions'
import { boundDisplaySourceFields } from './displays/customDisplayControlGraph'
import { webRemoteLivePublicationCpp } from './peripherals/webRemoteCpp'
import type { BrowserThumbnails } from '../utils/browserThumbnails'
import type { PatternNames } from '../utils/patternNames'
import {
  STEREO_VU_CPP_FORWARD, stereoVuEmitsFromGraph, stereoVuHelpersCpp, stereoVuNeeds,
  stereoVuGlobalCpp, stereoVuLoopCpp, stereoVuRailSetupOptions,
} from './audio/stereoVuMeterCpp'
import { animSecondsCpp, masterShowClockLoopCpp, masterShowSpeedUpdateCpp, type MasterSpeedEmit } from './player/masterSpeedCpp'
import {
  controlBundleVariable, showControlRouting, SHOW_PATTERN_INDEX, SHOW_SELECTION_STEM,
  type ShowControlRouting,
} from './player/showControlRouting'
import { controlGraphCpp } from './controlGraph'
import { i2cBusBehind } from './peripherals/pinProvidersCpp'
import { environmentSensorForwardsCpp } from './peripherals/environmentSensorCpp'
import { networkSketchCpp } from './peripherals/networkCpp'
import { AUDIO_ANALYSIS_STOP_CPP } from './audio/audioEngineCpp'
import { wirelessUpdateFirmware } from './peripherals/wirelessUpdateCpp'
import { wirelessUpdatesIn } from '../state/peripherals/wirelessUpdates'
import { wireBeginCpp, withI2cClock } from './peripherals/wireBeginCpp'
import { powerLimitSetupCpp } from './output/powerLimitCpp'
import {
  SYNC_NOW_MS, boardSyncFollowerAdoptCpp, boardSyncFollowerAdoptSequenceCpp, boardSyncGlobalsCpp, boardSyncIdentity,
  boardSyncServiceCallCpp, clockSyncRoleIn,
} from './peripherals/boardSyncCpp'
import type { DisplayDocumentRegistry } from '../state/displays/displayDocument'
import { customDisplayShowCpp, type CustomDisplayAssets } from './displays/customDisplayShowCpp'
import type { PhonePageArt } from '../state/peripherals/phonePage/phonePageHtml'
import { PLAYER_CONTROLS_CPP, playerControlsServiceCpp, ledOutputLatchGlobalCpp, ledOutputLatchCpp } from './player/playerControlsCpp'
import {
  ledOutputRuntimeCpp, hub75OutputRuntimeCpp, ledOutputManualExprs, ledOutputRuntimeExpressions, ledOutputGammaExpr, ledOutputGammaPixelCpp, withOutputGammaTables,
} from './output/ledOutputRuntimeCpp'
import {
  clampMasterSpeed, MASTER_SPEED_DEFAULT, MASTER_SPEED_MAX, MASTER_SPEED_MIN,
} from '../state/player/masterSpeed'
import { engineFrameOutputs, resolveBuildMode } from '../state/upload/buildMode'
import { audioFeaturesInCode, mutedAudioCpp } from './audio/audioEngineCpp'
import { cppCode } from './cppReachability'
import { finishCpp } from './cppCleanup'
import { withQualifiedMinMax } from './cppMinMax'
import { boardCppFacts, specializeCpp, specializeSwitch } from './cppSpecialize'

const nodeType = (n: StudioNode) => (n.data as { nodeType?: string }).nodeType
const props = (n: StudioNode) => n.data.properties as Record<string, unknown>
const safeId = (id: string) => id.replace(/[^a-zA-Z0-9_]/g, '_')

/** Whether the graph contains the connected collection → slideshow → output
 * pipeline required by the generative-show exporter. A stray Pattern Slideshow
 * must not hijack an otherwise ordinary sketch export.
 *
 * This keys on `PatternSlideshow` rather than on a Music Player with no card
 * attached: the three generators are told apart by which node is present, not
 * by which hardware is absent. */
export function isPatternShow(nodes: StudioNode[], edges: StudioEdge[]): boolean {
  return resolveBuildMode(nodes, edges).mode === 'show'
}

interface ShowInfo {
  masterId: string
  /** One pattern id per slot: the collection, or A's then B's behind a Pattern Set Switch. */
  patternIds: string[]
  /** The two runs of slots behind a live Pattern Set Switch. */
  sets: PatternSetRanges | null
  /** Shortest and longest hold in seconds, the Music Player's pair. */
  minTime: number
  maxTime: number
  transitionSec: number
  /** Whether the show ever changes pattern by itself: Auto Change on, or wired. */
  autoChange: boolean
  /** Wait for a fresh beat once the hold ends; a Sequence hold counts beats. */
  beatTransitions: boolean
  energyPacing: boolean
  dwellsAndBursts: boolean
  /** Transition style ids (0–15) the show draws from at random. */
  transitionIds: number[]
  /** Walk the collection in order, pick at random, or follow `steps`. */
  order: PatternSlideshowOrder
  weights: number[]
  energy: EnergyBand[][]
  sections: string[][]
  entry: PatternEntryPolicy[]
  steps: PatternStep[]
  /** Whether silence should fade the rendered collection to black. */
  audioReactive: boolean
  /** The Player Particles bundle wired into Particle FX, if any. */
  particleFx: PlayerParticlesConfig | null
  seed: number
}

// Resolve the Pattern Slideshow + the collection feeding its patternset input.
//
// Beat Transitions and the particle overlay are both read: one is a timing
// switch the user turns on, the other a bundle the user wires in. Each bursts
// or waits on the Audio wire's beat, as it does on the Music Player.
function showInfo(nodes: StudioNode[], edges: StudioEdge[], engineId?: string): ShowInfo | null {
  // Straight to an output, or through the frame nodes it runs as its post-chain.
  const master = nodes.find((n) => nodeType(n) === 'PatternSlideshow'
    && (!engineId || n.id === engineId) && engineFrameOutputs(n, nodes, edges).length > 0)
  if (!master) return null
  const { collections, sets } = patternSetSources(nodes, edges, master.id)
  if (collections.length === 0) return null
  const profiles = patternSourceProfiles(collections)
  const patternIds = profiles.ids
  const steps = asPatternSteps(props(master).sequence, patternIds)
  // The evaluator reads the same resolver, so a preview that fades for a second
  // and a device that cuts cannot be built from one graph.
  const wired = (port: string) => edges.some((edge) => edge.target === master.id && edge.targetHandle === port) || null
  const settings = slideshowSettings(props(master), {
    // Beat Transitions needs a Beat wire or the Audio wire's detector; with
    // neither the node shows the row disabled, and the show runs on its timer.
    beatSource: edges.some((edge) => edge.target === master.id
      && (edge.targetHandle === 'beat' || edge.targetHandle === 'audio')),
    // Wired, everything a switch turns on is compiled in and the wire gates it live.
    autoChange: wired('autoChange'),
    audioReactive: wired('audioReactive'),
    beatTransitions: wired('beatTransitions'),
    energyPacing: wired('energyPacing'),
    dwellsAndBursts: wired('dwellsAndBursts'),
  })
  // A sequence walks one list, so it does not run across two sets. Validation
  // refuses the pair; the preview plays Random too.
  const order = sets && settings.order === 'Sequence' ? 'Random' : settings.order
  const sequencing = order === 'Sequence' && steps.length > 0
  const pooledStyles = sequencing
    ? steps.map((step) => step.transition)
    : wiredTransitionStyles(nodes, edges, master.id)
  return {
    masterId: master.id,
    patternIds,
    sets,
    minTime: settings.minTime,
    maxTime: settings.maxTime,
    transitionSec: settings.transitionSec,
    autoChange: settings.autoChange,
    beatTransitions: settings.beatTransitions,
    energyPacing: settings.energyPacing,
    dwellsAndBursts: settings.dwellsAndBursts,
    transitionIds: transitionStyleIds(pooledStyles),
    order,
    weights: profiles.weights,
    energy: profiles.energyTags,
    sections: profiles.sectionTags,
    entry: profiles.entry,
    steps,
    audioReactive: settings.audioReactive,
    particleFx: playerParticlesWiredTo(nodes, edges, master.id),
    seed: settings.seed >>> 0,
  }
}

// Build a render function body for one pattern by reusing generateCpp on its
// subgraph (terminated at a synthetic MatrixOutput) and rewriting the result:
// drop the boilerplate, hoist its buffers/helpers, and wrap the loop body in a
// function. Per-pattern buffers are prefixed so two patterns can't collide.
/**
 * One collected pattern. `buffers` are the declarations it keeps for itself:
 * those that carry pixels between frames, and FrameFeedback history. Its
 * scratch buffers are counted instead, and renamed onto the shared pool.
 */
interface PatternUnit {
  buffers: string[]
  scratch: Record<RenderBufferType, number>
  helpers: Map<string, string>
  fn: string
}

// Only one collected pattern renders at a time, even through a transition
// (outgoing into showA, then incoming into showB), so scratch needs only the
// largest pattern's set, not the sum.
const scratchPoolName = (type: RenderBufferType, slot: number) =>
  `_pool_${type === 'CRGB' ? 'buf' : 'field'}_${slot}`

// C++ parameter type per group-input role. Float roles (reactivity/speed) pass a
// scalar; the palette role passes a CRGBPalette16 by const reference.
const ROLE_CPP_TYPE: Record<string, string> = {
  reactivity: 'float',
  speed:   'float',
  palette: 'const CRGBPalette16&',
}
/** A role's C++ parameter, as every render_pN declares it and a player passing it through does. */
export const roleSig = (p: string) => `${ROLE_CPP_TYPE[p] ?? 'float'} ${p}`

function cppPrototype(definition: string): string | null {
  const match = definition.match(/^([^\n{]+?\([^)]*\))\s*\{/m)
  return match ? `${match[1]};` : null
}

/**
 * File-scope helper blocks a pattern's sketch can carry that the per-line
 * capture below cannot lift: the SDF, lattice and frame-sampling helpers span several
 * functions and a struct, so HELPER_SIGS' signature-to-closing-brace capture
 * would stop at the first one, and PHI is a `#define`. generateCpp emits each
 * as one constant, so a sketch holds the whole block or none of it, and the
 * block is found by its exact text. Anything before `void setup()` that no
 * rule lifts is dropped from the show, and a render function calling into it
 * does not compile; showGenerator.test.ts sweeps the library for that.
 */
const SHARED_HELPER_BLOCKS: Record<string, string> = {
  ...Object.fromEntries(displayTextCppHelperBlocks({ number: true, dateTime: true, copy: true })
    .map((block, index) => [`displayText:${index}`, block])),
  font: fontCppHelper(),
  // One block per other font a wired Text can name. A pattern's sketch holds
  // only the ones its own nodes use, so a show carries no font nothing draws.
  ...Object.fromEntries(TEXT_FONT_IDS.filter((id) => id !== DEFAULT_FONT_ID)
    .map((id) => [`font:${id}`, fontCppHelper(id)])),
  phi: PHI_DEFINE_CPP,
  sdf: SDF_HELPER_CPP,
  latticeQ: LATTICE_Q12_CPP,
  lattice: LATTICE_HELPER_CPP,
  truchet: TRUCHET_HELPER_CPP,
  turing: TURING_HELPER_CPP,
  atan16: ATAN16_HELPER_CPP,
  fluid: FLUID_HELPER_CPP,
  fourier: FOURIER_HELPER_CPP,
  simplex: SIMPLEX_HELPER_CPP,
  symmetry: SYMMETRY_HELPER_CPP,
  hueMix: HUE_MIX_HELPER_CPP,
  hsv: HSV_HELPER_CPP,
  wrapX: WRAP_X_HELPER_CPP,
  // Only a Poline with a wired anchor builds its palette at run time.
  poline: POLINE_HELPER_CPP,
  frameSample: FRAME_SAMPLE_HELPER_CPP,
  // After the sampler it calls. A pattern holding a 3D Transition node brings
  // it; so does a 3D style in the show's own pool, and the set dedupes them.
  transition3d: TRANSITION_3D_HELPERS_CPP,
}

// The `reactivity` show role has no physical noodle once the Group is absorbed by a
// collection. When the show is not driving it as a render parameter and the
// host supplies audio globals, it follows the mean of the three bands, as the
// browser preview does (showPreview.ts renderStateFrame).
const REACTIVITY_FROM_AUDIO = '((_audioBass + _audioMids + _audioTreble) / 3.0f)'
/** The sketch's name for a Pattern Slideshow's wired Audio Reactive. */
const SHOW_REACTIVE = '_showReactive'

/**
 * How a compiled unit is named and where its buffers live. A collected
 * pattern is `render_p<N>`, its symbols `p<N>_`, and its scratch shared with
 * the other patterns, since only one renders at a time. The post-chain runs
 * after the pattern has drawn, so it keeps buffers of its own.
 */
interface PatternUnitNaming {
  fn: string
  prefix: string
  pooled: boolean
}

/**
 * The unit's animation clock in seconds from the show's `ms`. A clock other
 * than 1 runs the pattern's animation that many times as fast as the show,
 * as the preview scales its tick for it; timers on raw `millis()` keep real
 * time, as the preview's elapsed tick does.
 */
function unitClockCpp(clock: number): string {
  return clock === 1 ? animSecondsCpp('ms') : `${animSecondsCpp('ms')} * ${floatLit(clock)}`
}

/** The name a column-0 C++ declaration or definition introduces, if any. */
function fileScopeName(line: string): string | undefined {
  if (/^\s/.test(line) || /^(?:\/\/|\/\*|\*|#|\}|\{)/.test(line)) return undefined
  return line.match(/^(?:(?:static|const|constexpr|volatile|inline|extern)\s+)*[A-Za-z_][\w:<>,]*[\s*&]+\**([A-Za-z_]\w*)\s*(?:\[|=|;|\(|\{)/)?.[1]
}

/**
 * A collected pattern's loop without its own `FastLED.show();`: the show sends
 * one frame after compositing. Only the call goes, so the rest of its line
 * stays. Where the call was the whole body of an `if`, `else`, loop or label,
 * `{}` stands in, or the next statement would become that body.
 */
function withoutShowCalls(lines: string[]): string[] {
  const source = lines.join('\n')
  const code = cppCode(source)
  let result = ''
  let from = 0
  for (const call of code.matchAll(/(?<![\w.>])FastLED\s*\.\s*show\s*\(\s*\)\s*;/g)) {
    const before = code.slice(0, call.index).trimEnd()
    const kept = source.slice(from, call.index)
    const body = /(?:\)|:|\belse|\bdo)$/.test(before)
    // Line breaks are kept, so the lines below still match the ones given.
    result += (body ? `${kept}{}` : kept.replace(/(?<=\S)[ \t]+$/, '')) + call[0].replace(/[^\n]/g, '')
    from = call.index + call[0].length
  }
  result += source.slice(from)
  return result.split('\n').filter((line, i) => line.trim() !== '' || lines[i].trim() === '')
}

/**
 * A pattern is lifted into the show by its file-scope declarations and its
 * `loop()` body; its `setup()` never runs there. Until the show lifts a
 * node's setup, refuse a pattern that needs a setup step an empty pattern
 * does not have, or a file-scope name no rule lifts, instead of emitting a
 * sketch that skips the step or does not compile.
 */
function assertNothingUnlifted(groupId: string, unlifted: string[], baseline: () => string, lifted: string): void {
  // A dropped forward declaration of a name the lifted code defines is one
  // the show writes itself (the lattice helpers' structs).
  const defined = new Set(lifted.split('\n').map(fileScopeName))
  const candidates: { line: string; setup?: true; name?: string }[] = []
  let inSetup = false
  for (const line of unlifted) {
    if (line === 'void setup() {') { inSetup = true; continue }
    if (inSetup && line === '}') { inSetup = false; continue }
    if (!line.trim() || /^\s*\/\//.test(line)) continue
    if (inSetup) { candidates.push({ line, setup: true }); continue }
    // A macro the lifted code uses is a file-scope name like any other.
    const name = line.match(/^#define\s+([A-Za-z_]\w*)/)?.[1] ?? fileScopeName(line)
    // The show declares every `paldef_*` palette its patterns use itself.
    if (name && !name.startsWith('paldef_') && !defined.has(name) && new RegExp(`\\b${name}\\b`).test(lifted)) {
      candidates.push({ line, name })
    }
  }
  if (candidates.length === 0) return
  // What an empty pattern's sketch has anyway is not missing. Generated only
  // now: a second whole-sketch generation per pattern doubled show builds.
  const known = new Set(baseline().split('\n'))
  const setup = candidates.filter((entry) => entry.setup && !known.has(entry.line)).map((entry) => entry.line.trim())
  const names = candidates.filter((entry) => entry.name && !known.has(entry.line)).map((entry) => entry.name as string)
  if (setup.length === 0 && names.length === 0) return
  const parts = [
    ...(setup.length ? [`setup steps the show does not run (${setup.join(' ')})`] : []),
    ...(names.length ? [`file-scope names the show does not declare (${names.join(', ')})`] : []),
  ]
  throw new Error(`Pattern "${groupId}" cannot run in a show: it needs ${parts.join(' and ')}.`)
}

function buildPattern(
  groupId: string, groups: GroupRegistry, index: number, roleParams: string[] = [],
  externalAudio = false, nativeFastLedAudio = false,
  naming: PatternUnitNaming = { fn: `render_p${index}`, prefix: `p${index}`, pooled: true },
  clock = 1,
): PatternUnit {
  const fnName = naming.fn
  // Signature: render_pN(uint32_t ms[, float reactivity, …][, const CRGBPalette16& palette])
  // — one extra param per exposed role when "Use group inputs" is on.
  const sig = `uint32_t ms${roleParams.map((p) => `, ${roleSig(p)}`).join('')}`
  const sub = groups[groupId]
  const empty: PatternUnit = {
    buffers: [], scratch: { CRGB: 0, float: 0 }, helpers: new Map(),
    fn: `void ${fnName}(${sig}) { fill_solid(leds, NUM_LEDS, CRGB::Black); }`,
  }
  if (!sub) return empty

  // Re-terminate the subgraph at a MatrixOutput so generateCpp renders to `leds`.
  const out = sub.nodes.find((n) => nodeType(n) === 'GroupOutput')
  if (!out) return empty
  const term = sub.edges.find((e) => e.target === out.id && e.targetHandle === 'frame')
  if (!term) return empty
  const matrix = { id: `__mo_${index}`, type: 'studioNode', position: { x: 0, y: 0 },
    data: { label: 'Matrix', nodeType: 'MatrixOutput', category: 'output', properties: {}, inputs: [{ id: 'frame' }], outputs: [] } } as unknown as StudioNode
  // Keep inputs supplied by an explicit render parameter or by the host audio
  // globals. Edges from every other GroupInput are removed so downstream nodes
  // correctly fall back to their own property defaults.
  const groupInputExprs: Record<string, string> = externalAudio && !roleParams.includes('reactivity')
    ? { reactivity: REACTIVITY_FROM_AUDIO }
    : {}
  const groupInputRole = (n: StudioNode) => String((n.data.properties as { paramId?: string }).paramId ?? '')
  const isAudioGI = (n: StudioNode) => ((n.data.outputs as { dataType?: string }[] | undefined)?.[0]?.dataType ?? '') === 'audio'
  const keepGI = (n: StudioNode) => roleParams.includes(groupInputRole(n))
    || groupInputRole(n) in groupInputExprs
    || (externalAudio && isAudioGI(n))
  const nodes = [...sub.nodes.filter((n) => nodeType(n) !== 'GroupOutput' && (nodeType(n) !== 'GroupInput' || keepGI(n))), matrix]
  const keptIds = new Set(nodes.map((n) => n.id))
  const retainedEdges = sub.edges
    .filter((e) => e.target !== out.id && keptIds.has(e.source) && keptIds.has(e.target))
  if (keptIds.has(term.source)) retainedEdges.push(
    { id: `__e_${index}`, source: term.source, sourceHandle: term.sourceHandle, target: matrix.id, targetHandle: 'frame' } as StudioEdge,
  )

  // `externalAudio` lets the pattern's FFTAnalyzer/BeatDetect reference the
  // controller-hosted audio globals (the controller emits the engine once).
  // A collected pattern's last node draws straight into `leds`, as in a
  // normal sketch, instead of into a pool buffer copied over. Every pattern
  // renders through `leds` in turn, which is safe because a scratch buffer is
  // rewritten whole each frame and the show copies `leds` out (showA, showB)
  // before the next pattern draws; a persistent terminal such as Trails keeps
  // its own buffer (`aliasedTerminalId`). The post-chain does not alias: it
  // reads the finished `leds` through its Engine Frame.
  const sketch = generateCpp(nodes, retainedEdges, groups, {
    externalAudio, nativeFastLedAudio, groupInputExprs, aliasTerminalBuffer: naming.pooled, deferPruning: true,
  })
  let lines = sketch.split('\n')
  // FrameFeedback history and baked image palettes are per-node globals too.
  // Prefix them alongside buf_/field_ so two collected patterns cloned from
  // the same starter cannot collide on the same generated symbol. Other
  // `pal_*` values are function-local and deliberately keep their old names.
  const imagePaletteSymbols = nodes
    .filter((node) => nodeType(node) === 'PaletteFromImage')
    .map((node) => `pal_${safeId(node.id)}`)
  // Slice Tiling's baked pattern bits (`_bits_<id>`, `_bitsB_<id>`) are
  // per-node file-scope tables as well. A scratch buffer is renamed onto its
  // pool slot instead, on first use, so a declared buffer nothing reads
  // takes no slot.
  const scratchTypes = new Map<string, RenderBufferType>()
  for (const decl of lines.map(parseBufferDecl)) {
    if (decl && !decl.persists) scratchTypes.set(decl.name, decl.type)
  }
  // A buffer sharing another's storage within the pattern takes that one's
  // pool slot, and one drawing into `leds` is `leds`.
  const sharedWith = new Map<string, string>()
  for (const alias of lines.map(parseBufferAlias)) {
    if (alias) sharedWith.set(alias.name, alias.target)
  }
  const ownerOf = (name: string): string => {
    const target = sharedWith.get(name)
    return target === undefined ? name : ownerOf(target)
  }
  const scratch: Record<RenderBufferType, number> = { CRGB: 0, float: 0 }
  const pooled = new Map<string, string>()
  const poolSlot = (name: string, type: RenderBufferType) => {
    if (!pooled.has(name)) pooled.set(name, scratchPoolName(type, scratch[type]++))
    return pooled.get(name)!
  }
  // Renames names in the code only: the user's own text in a string literal
  // (or a comment) may look like one.
  const renameCode = (source: string, name: RegExp, to: (match: string) => string) => {
    const code = cppCode(source)
    let result = ''
    let from = 0
    for (const found of code.matchAll(name)) {
      result += source.slice(from, found.index) + to(found[0])
      from = found.index + found[0].length
    }
    return result + source.slice(from)
  }
  const pfx = (source: string) => {
    let result = renameCode(source, /\b(?:buf|field)_[A-Za-z0-9_]+\b|\b_fb_[A-Za-z0-9_]+\b|\b_bitsB?_[A-Za-z0-9_]+\b/g, (m) => {
      const owner = ownerOf(m)
      // Kept under its own name and pointed at `leds` (below): a Code node
      // shadows `leds` with a local initialised from its buffer's name.
      if (owner === 'leds') return `${naming.prefix}_${m}`
      const type = naming.pooled ? scratchTypes.get(owner) : undefined
      return type ? poolSlot(owner, type) : `${naming.prefix}_${naming.pooled ? m : owner}`
    })
    for (const symbol of imagePaletteSymbols) {
      result = renameCode(result, new RegExp(`\\b${symbol}\\b`, 'g'), () => `${naming.prefix}_${symbol}`)
    }
    return result
  }

  const buffers: string[] = []
  const helpers = new Map<string, string>()
  const body: string[] = []
  // Lines no rule below lifts: the boilerplate around the pattern, and, if a
  // node ever brings one, a setup step or file-scope name the show would drop.
  const unlifted: string[] = []

  // Known generateCpp helper functions: hoist once (shared, identical across
  // patterns), keyed by name so duplicates dedupe.
  const HELPER_SIGS: Record<string, RegExp> = {
    mapFloat: /^float mapFloat\(/, kelvinToRGB: /^CRGB kelvinToRGB\(/,
    _worleyHash: /^float _worleyHash\(/, XY: /^uint16_t XY\(/,
  }
  let remaining = sketch
  for (const [name, block] of Object.entries(SHARED_HELPER_BLOCKS)) {
    if (remaining.includes(block)) {
      helpers.set(name, block)
      remaining = remaining.split(block).join('')
    }
  }
  // An imported font's block is named by a hash of its glyphs, so it is found
  // by shape. Patterns holding the same font share the one block.
  remaining = remaining.replace(CUSTOM_FONT_CPP_BLOCK, (block: string, key: string) => {
    helpers.set(`font:${key}`, block)
    return ''
  })
  // Shared blocks can sit between Code-node globals and setup. Remove them
  // before that capture so they cannot also be emitted as per-pattern globals.
  lines = remaining.split('\n')

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    const decl = parseBufferDecl(line)
    // Unpooled, a unit keeps its scratch too, but never the host's own canvas.
    if (decl) { if (decl.persists || (!naming.pooled && decl.name !== 'leds')) buffers.push(pfx(line)); continue }
    const alias = parseBufferAlias(line)
    if (alias) {
      if (ownerOf(alias.name) === 'leds') buffers.push(bufferAliasCpp('CRGB', pfx(alias.name), 'leds', false))
      continue
    }
    const sliceBits = line.match(/^static const uint8_t (_bitsB?_[A-Za-z0-9_]+)\[8\] PROGMEM=/)
    if (sliceBits) { helpers.set(`sliceBits:${naming.prefix}:${sliceBits[1]}`, pfx(line)); continue }
    // FrameFeedback's history ring buffer: `CRGB _fb_<id>[<capacity>][NUM_LEDS];`.
    if (/^CRGB _fb_[A-Za-z0-9_]+\[\d+\]\[NUM_LEDS\];$/.test(line)) { buffers.push(pfx(line)); continue }
    // PaletteFromImage is fully baked at generation time and emitted as a
    // file-scope constant. Hoist it with a per-pattern-prefixed symbol.
    const imagePalette = line.match(/^const CRGBPalette16 (pal_[A-Za-z0-9_]+)\(/)
    if (imagePalette) {
      helpers.set(`imagePalette:${naming.prefix}:${imagePalette[1]}`, pfx(line))
      continue
    }
    // Formula shims are emitted as one-line helper functions. They used to be
    // discarded here, leaving calls such as `_fsin8(...)` undeclared.
    const shim = line.match(/^float (_f[A-Za-z0-9_]+)\(/)
    if (shim) { helpers.set(shim[1], line); continue }
    // The row-major XYMap Blur2D needs (one-line declaration, shared by all
    // patterns that blur — same name, so hoisting dedupes it).
    if (/^fl::XYMap _xyMap/.test(line)) { helpers.set('_xyMap', line); continue }
    // Code-node file-scope declarations are emitted immediately before setup.
    // Preserve the complete block (including user functions and blank lines).
    if (/^\/\/ .*Code node .*globals/.test(line)) {
      const block: string[] = []
      for (; i < lines.length && lines[i] !== 'void setup() {'; i++) block.push(pfx(lines[i]))
      helpers.set(`codeGlobals:${naming.prefix}`, block.join('\n').trimEnd())
      i--
      continue
    }
    const helper = Object.entries(HELPER_SIGS).find(([, re]) => re.test(line))
    if (helper) {
      const block: string[] = []
      for (; i < lines.length; i++) { block.push(lines[i]); if (lines[i] === '}') break }
      helpers.set(helper[0], block.join('\n'))
      continue
    }
    if (line === 'void loop() {') {
      const loop: string[] = []
      for (i++; i < lines.length && lines[i] !== '}'; i++) if (!isLoopPacing(lines[i])) loop.push(lines[i])
      for (const l of withoutShowCalls(loop)) body.push(pfx(l).replace(animSecondsCpp('millis()'), unitClockCpp(clock)))
      break
    }
    unlifted.push(line)
  }
  assertNothingUnlifted(groupId, unlifted, () => generateCpp([matrix], [], groups, {
    externalAudio, nativeFastLedAudio, groupInputExprs, aliasTerminalBuffer: naming.pooled, deferPruning: true,
  }), [...body, ...helpers.values()].join('\n'))

  return { buffers, scratch, helpers, fn: [`void ${fnName}(${sig}) {`, ...body, '}'].join('\n') }
}

/** A compiled post-chain: its buffers and helpers, and `postFrame()` itself. */
export interface PostFrameRenderer {
  buffers: string[]
  helpers: string[]
  fn: string
  /** The C++ argument for each chain input, in parameter order. */
  args: string[]
}

/**
 * Compile an engine's post-chain into `postFrame(uint32_t ms, …)`, which
 * reads the engine's finished `leds` and leaves the chain's result there.
 *
 * The chain becomes a group: an `EngineFrame` stands in for the engine and
 * copies `leds` into a buffer of its own, each number or switch wired in
 * from outside becomes a role parameter, and the frame that reached the LED
 * output ends at a Group Output. `buildPattern` compiles it as it does a
 * collected pattern, but with buffers of its own rather than the patterns'
 * shared scratch, since it runs once a pattern has finished with that.
 *
 * An Audio node whose source is on the bench becomes an audio Group Input, as
 * a collected pattern's is, so what it feeds reads the host's audio globals:
 * the part it names is not among the nodes compiled here.
 */
export function buildPostFrame(
  chain: EnginePostChain, nodes: readonly StudioNode[], edges: readonly StudioEdge[], groups: GroupRegistry,
  args: readonly string[], externalAudio = false, nativeFastLedAudio = false,
): PostFrameRenderer {
  const node = (id: string, nodeType: string, properties: Record<string, unknown>, inputs: { id: string; dataType: string }[], outputs: { id: string; dataType: string }[]) =>
    ({ id, type: 'studioNode', position: { x: 0, y: 0 }, data: { label: nodeType, nodeType, category: 'graph', properties, inputs, outputs } }) as unknown as StudioNode
  const groupId = '__post_frame'
  const outputId = '__post_out'
  const chainNodes = nodes.filter((entry) => chain.nodeIds.has(entry.id)).map((entry) => (
    nodeType(entry) === 'Audio' && resolveAudioCapabilitySource(nodes, props(entry).sourceId)
      ? node(entry.id, 'GroupInput', { paramId: 'audio' }, [], [{ id: 'audio', dataType: 'audio' }])
      : entry))
  const groupNodes: StudioNode[] = [
    ...chainNodes,
    node(chain.engineId, ENGINE_FRAME_NODE_TYPE, {}, [], [{ id: 'frame', dataType: 'frame' }]),
    ...chain.inputs.map((input) => node(`__post_in_${input.param}`, 'GroupInput', { paramId: input.param }, [], [{ id: 'out', dataType: 'float' }])),
    node(outputId, 'GroupOutput', {}, [{ id: 'frame', dataType: 'frame' }], []),
  ]
  const fromOutside = new Set(chain.inputs.map((input) => `${input.nodeId}:${input.port}`))
  const groupEdges: StudioEdge[] = [
    ...edges.filter((edge) => chain.nodeIds.has(edge.target)
      && (chain.nodeIds.has(edge.source) || (edge.source === chain.engineId && edge.sourceHandle === 'frame'))
      && !fromOutside.has(`${edge.target}:${edge.targetHandle}`)),
    ...chain.inputs.map((input) => ({
      id: `__post_in_${input.param}_edge`, source: `__post_in_${input.param}`, sourceHandle: 'out',
      target: input.nodeId, targetHandle: input.port,
    }) as StudioEdge),
    { id: '__post_out_edge', source: chain.terminal.source, sourceHandle: chain.terminal.sourceHandle, target: outputId, targetHandle: 'frame' } as StudioEdge,
  ]
  const params = chain.inputs.map((input) => input.param)
  const unit = buildPattern(groupId, { ...groups, [groupId]: { nodes: groupNodes, edges: groupEdges } as never }, 0, params,
    externalAudio, nativeFastLedAudio, { fn: 'postFrame', prefix: 'post', pooled: false })
  return { buffers: unit.buffers, helpers: [...unit.helpers.values()], fn: unit.fn, args: [...args] }
}

/**
 * The audio engine a show sketch hosts: for an Audio node on the main canvas,
 * or one inside a Group that the frame nodes after the show are made from.
 */
export function showAudioEngine(
  nodes: StudioNode[], capabilityNodes: StudioNode[], groups: GroupRegistry, edges: StudioEdge[], engineId: string,
  /** A wireless update has to end the analysis task before it writes flash. */
  stoppable = false,
): ReturnType<typeof audioEngineForGraph> {
  const expanded = expandGroups(nodes, edges, groups)
  const chain = enginePostChain(expanded.nodes, expanded.edges, engineId)
  const onCanvas = new Set(nodes.map((node) => node.id))
  const grouped = expanded.nodes.filter((node) => nodeType(node) === 'Audio' && !onCanvas.has(node.id) && chain?.nodeIds.has(node.id))
  return audioEngineForGraph([...nodes, ...grouped], capabilityNodes, groups, edges, { ownCore: true, stoppable })
}

/** The C++ call that runs a compiled post-chain on this pass's `leds`. */
export function postFrameCallCpp(post: PostFrameRenderer, msExpr: string): string {
  return `  postFrame(${[msExpr, ...post.args.map((arg) => `(float)(${arg})`)].join(', ')});  // the frame nodes after the engine`
}

/**
 * Whether a Pattern Slideshow's patterns hear its Audio wire: one is wired, and
 * Audio Reactive is on or wired. Otherwise they are compiled deaf, as the
 * preview plays them, whatever else in the graph hosts the microphone.
 */
export function slideshowPatternsListen(nodes: StudioNode[], edges: StudioEdge[], engineId: string): boolean {
  const into = edges.filter((edge) => edge.target === engineId)
  const engine = nodes.find((node) => node.id === engineId)
  return into.some((edge) => edge.targetHandle === 'audio'
    && nodes.some((node) => node.id === edge.source && nodeType(node) === 'Audio'))
    && ((!!engine && props(engine).audioReactive === true) || into.some((edge) => edge.targetHandle === 'audioReactive'))
}

/** The reusable C++ pieces for a set of collected patterns: per-pattern frame
 *  buffers, deduped helpers, and one `render_pN(uint32_t ms)` per pattern.
 *  Shared by the generative show sketch and the music-sync collection player. */
export interface PatternRenderers {
  buffers: string[]
  helpers: string[]
  functions: string[]
  count: number
  /** Role params threaded into every render_pN (e.g. ['reactivity']); [] when off. */
  params: string[]
  /** Per pattern, whether its subgraph listens to audio (isAudioReactiveSubgraph):
   *  the generic player fades only those to black on silence. Absent means
   *  every pattern fades. */
  audioReactive?: boolean[]
  /**
   * The `speed` role takes SET_SPEED's raw 0–2 multiplier rather than the
   * normalised 0–1 a collection's role takes: built-in show patterns, whose
   * preview sets the multiplier as the node's own speed.
   */
  rawSpeed?: boolean
  /** True for each Restart pattern whose renderer gained `, bool entry`. */
  entryReset?: boolean[]
}

/** Whether the compiled pattern collection reads the player's shared audio
 * globals. Keeping this decision on the emitted code also covers audio nodes
 * nested inside groups without maintaining a second graph traversal here. */
export function patternRenderersUseAudio(renderers: PatternRenderers | undefined): boolean {
  if (!renderers) return false
  const audioGlobal = /\b_audio(?:Bass|Mids|Treble|Bpm|Beat|Spectrum)\b/
  const blocks = [...renderers.helpers, ...renderers.functions]
  return blocks.some((code) => audioGlobal.test(code))
    || Object.values(audioFeaturesInCode(blocks)).some(Boolean)
}

/**
 * `clocks`, by position, runs a pattern's animation that many times as fast as
 * the show (1 when absent): the built-in Simplex2D's, whose node tops out
 * below the rate the pattern had (builtinShowPatterns.ts).
 */
export function buildPatternRenderers(
  patternIds: string[], groups: GroupRegistry, roleParams: string[] = [],
  externalAudio = false, nativeFastLedAudio = false,
  entryPolicies?: readonly PatternEntryPolicy[],
  clocks?: readonly number[],
): PatternRenderers {
  const units = patternIds.map((id, i) => buildPattern(id, groups, i, roleParams, externalAudio, nativeFastLedAudio,
    undefined, clocks?.[i] ?? 1))
  const usedRoles = roleParams.filter((role) => units.some((unit) =>
    new RegExp(`\\b${role}\\b`).test(cppCode(unit.fn.slice(unit.fn.indexOf('{'))))))
  for (const unit of units) {
    for (const role of roleParams.filter((role) => !usedRoles.includes(role))) {
      unit.fn = unit.fn.replace(`, ${roleSig(role)}`, '')
    }
  }
  const entryReset = entryPolicies?.length
    ? units.map((unit, index) => {
        if (entryPolicies[index] === 'resume') return false
        const persistent = unit.buffers.map(persistentBuffer).filter((buffer): buffer is PersistentBuffer => buffer !== null)
        const reset = applyEntryReset(unit.fn, persistent)
        unit.fn = reset.fn
        return reset.entry
      })
    : undefined
  const helpers = new Map<string, string>()
  for (const u of units) for (const [k, v] of u.helpers) helpers.set(k, v)
  const pool = (['CRGB', 'float'] as const).flatMap((type) =>
    Array.from({ length: Math.max(0, ...units.map((u) => u.scratch[type])) },
      (_, slot) => `${type} ${scratchPoolName(type, slot)}[NUM_LEDS];`))
  return {
    buffers: [
      ...(pool.length > 0 ? ['// Scratch shared by every pattern: only one renders at a time.', ...pool] : []),
      ...units.flatMap((u) => u.buffers),
    ],
    // Patterns with the same Code globals (one listed twice) share one copy.
    helpers: [...new Set(helpers.values())],
    functions: units.map((u) => u.fn),
    count: units.length,
    params: usedRoles,
    audioReactive: patternIds.map((id) => isAudioReactiveSubgraph(groups[id]?.nodes ?? [])),
    ...(entryReset ? { entryReset } : {}),
  }
}

type ResolvedShowDisplays = ReturnType<typeof playerDisplaysFromGraph>

/**
 * Whether this show needs a pattern cursor, and who asked for it.
 *
 * Derived from every consumer rather than from one of them. An OLED Pattern
 * Browser used to be the only thing that counted, so a TFT-only Show Status
 * emitted `_sel_show.highlight` against a variable no line declared, and
 * physical Pattern Next with no screen at all was dropped silently. The rule
 * is now the plain one: anything that reads the cursor, and anything that
 * commands it, keeps it.
 */
interface ShowSelectionPlan {
  /** Emit the cursor at all. */
  used: boolean
  variable: string
  stem: string
  /** The control bundle carrying pattern intent, or null when nothing does. */
  commands: string | null
  /** Whether a panel names patterns, and so needs the name table in flash. */
  names: boolean
  /** Whether a name is wanted as an expression, not into a caller's buffer. */
  nameStrings: boolean
}

/**
 * The fixed layouts that picture the LEDs: the show's own composition canvas,
 * `leds`, streamed live, so a collection of any size is pictured and no
 * pattern is baked.
 */
const PICTURE_LAYOUTS: ReadonlySet<string> = new Set(['Now Playing', 'Show Status'])

function showSelectionPlan(
  displays: ResolvedShowDisplays,
  patternCommands: string | null,
  boundFields: ReadonlySet<string> = new Set(),
  /** A pattern chosen outright lands on the cursor: a Home Assistant light's effect. */
  chosen = false,
): ShowSelectionPlan {
  // Naming a pattern and picturing one are different needs: a Show Status
  // panel names without picturing, so the name table follows this rather than
  // the browser's thumbnail table. A Pattern Browser widget is the same cost.
  const nameStrings = bindsAnyField(boundFields, DISPLAY_NAME_SOURCE_FIELDS)
  const names = nameStrings
    || displays.info.some((display) => display.layout === 'Pattern Browser')
    || displays.tft.some((display) => display.layout === 'Show Status')
  return {
    // A bound widget is one more reader of the cursor, counted here beside the
    // fixed layouts rather than left to reference a variable no line declares.
    used: names || patternCommands !== null || chosen
      || bindsAnyField(boundFields, DISPLAY_SELECTION_SOURCE_FIELDS),
    variable: `_sel_${SHOW_SELECTION_STEM}`,
    stem: SHOW_SELECTION_STEM,
    commands: patternCommands,
    names,
    nameStrings,
  }
}

/**
 * The cursor itself: declaration, reset, the intent applied to it, and the
 * show's own advance published back into it.
 *
 * Emitted from the generator rather than from the display half, because a
 * headless build — three buttons and no screen — needs every one of these and
 * has no display half at all.
 */
function showSelectionCpp(
  plan: ShowSelectionPlan, patternCount: number, names: readonly string[], holdSteps = false,
  /** The run of positions a step stays inside, as C++; absent is the whole collection. */
  range: typeof SET_RANGE_CPP | null = null,
  /** The loop variable holding a position chosen outright since the last pass (a Home Assistant light's effect), when a light chooses. */
  chosen: string | null = null,
): {
  forwards: string[]
  helpers: string[]
  setup: string[]
  apply: string[]
  publish: string[]
} {
  if (!plan.used) return { forwards: [], helpers: [], setup: [], apply: [], publish: [] }
  const bundle = plan.commands
  return {
    forwards: [PATTERN_SELECTION_CPP_FORWARD],
    // PATTERN_COUNT is already defined by the controller above, so the
    // selection reads it rather than restating it.
    helpers: [
      PATTERN_SELECTION_CPP,
      `static PatternSel ${plan.variable};`,
      ...(plan.names ? [patternNameTableCpp(plan.stem, names)] : []),
      // Only for a screen that wants the name as one expression; the fixed
      // layouts read into their own buffers and would pay for nothing.
      ...(plan.nameStrings ? [patternNameStringCpp(plan.stem)] : []),
    ],
    setup: [`  _selBegin(${plan.variable});`],
    // A step moves the running pattern. A sequence takes its steps itself,
    // walking the step list rather than the collection. A pattern chosen
    // outright lands after the steps, so it has the last word of its pass.
    apply: [
      ...(!bundle || holdSteps ? [] : range
        ? [
          `  ${plan.variable}.active -= ${range.first};   // Previous and Next stay inside the set in play`,
          `  _selUpdate(${plan.variable}, ${range.count}, ${bundle}.patternSteps);`,
          `  ${plan.variable}.active += ${range.first};`,
        ]
        : [`  _selUpdate(${plan.variable}, PATTERN_COUNT, ${bundle}.patternSteps);`]),
      ...(chosen ? patternChoiceCpp(plan.variable, chosen, range) : []),
    ],
    // The show's own advance goes through the selection, exactly as the SD
    // player's does, so a panel and the pixels never disagree about which
    // pattern is running.
    publish: patternCount > 0
      ? [`  _selSetActive(${plan.variable}, PATTERN_COUNT, ${SHOW_PATTERN_INDEX});`]
      : [],
  }
}

/**
 * Puts the cursor on the show's opening pick on the first pass. The opening
 * pick is drawn, so without this the cursor would sit on pattern 0 while the
 * LEDs ran another, and the first pass would read the difference as a step.
 */
function selectionSeedCpp(variable: string): string[] {
  return [
    '  static bool selSeeded = false;',
    `  if (!selSeeded) { selSeeded = true; _selSetActive(${variable}, PATTERN_COUNT, cur); }`,
  ]
}

/** C++ for the run of slots the set in play covers, behind a Pattern Set Switch. */
const SET_RANGE_CPP = { first: 'SET_FIRST[showSet]', count: 'SET_COUNT[showSet]' } as const

interface ShowDisplayEmission {
  /** Extra include lines the drivers need. */
  includes: string[]
  /** Struct forward declarations, ahead of the preprocessor's prototypes. */
  forwards: string[]
  /** Driver helpers, tables and per-display globals, at file scope. */
  helpers: string[]
  /** Lines for setup(). */
  setup: string[]
  /** Lines for loop(), after the frame has been shipped. */
  loop: string[]
  /** Touch intent sampled once, before controls and rendering. */
  sample: string[]
  /** OLEDs that receive the shared six-stage startup sequence. */
  info: InfoDisplayEmit[]
}

const NO_SHOW_DISPLAYS: ShowDisplayEmission = {
  includes: [], forwards: [], helpers: [], setup: [], loop: [], sample: [], info: [],
}

/**
 * Build the display half of a show controller sketch.
 *
 * The controller is a fixed template like the SD player, so it resolves a
 * display's ports through the same walk rather than through the node-by-node
 * emission a normal sketch does. What differs is only the expression table it
 * hands in — `SHOW_DISPLAY_EXPRESSIONS`, empty because a show has no music to
 * answer for. Touch bundles reach the show's per-output latches, while music
 * actions still require a player. Sampling is emitted before graph controls;
 * drawing stays after the LED frame has shipped.
 */
function showDisplaysCpp(
  nodes: StudioNode[],
  displays: ResolvedShowDisplays,
  opts: { thumbnails?: BrowserThumbnails; bootLabel?: string; canvas: { width: number; height: number } },
  controls: ShowControlRouting,
  selection: ShowSelectionPlan,
  telemetry: boolean,
): ShowDisplayEmission {
  const hasInfo = displays.info.length > 0
  const hasSegment = displays.segment.length > 0
  const hasTft = displays.tft.length > 0
  if (!hasInfo && !hasSegment && !hasTft) return NO_SHOW_DISPLAYS

  const browsers = displays.info.filter((display) => display.layout === 'Pattern Browser')
  // Keyed by the browser's own node id in the bake; a controller sketch has
  // exactly one show, so whichever browser was baked, the pictures are of the
  // collection this sketch is rendering.
  const thumbnails = Object.values(opts.thumbnails ?? {})[0] ?? []
  const selVar = selection.variable
  const bootTitle = opts.bootLabel?.trim() || 'FASTLED BUILD'
  const bootDevice = selectedPhysicalBoardProfile(nodes)?.label ?? 'FASTLED CONTROLLER'

  const infoEmits: InfoDisplayEmit[] = displays.info.map((display) => ({
    id: safeId(display.id),
    // The multiplexer channel the panel is behind, if any.
    ...(display.i2cBus ? { busSelect: display.i2cBus.select } : {}),
    controller: display.controller,
    transport: display.transport,
    csPin: display.csPin,
    dcPin: display.dcPin,
    resetPin: display.resetPin,
    sckPin: display.sckPin,
    mosiPin: display.mosiPin,
    address: display.address,
    width: display.width,
    height: display.height,
    columnOffset: display.columnOffset,
    segmentRemap: display.segmentRemap,
    comScan: display.comScan,
    layout: display.layout,
    powerMonitor: display.powerMonitor,
    enabledExpr: display.enabledExpr,
    titleExpr: display.sources.title ?? null,
    line2Expr: display.sources.line2 ?? null,
    valueExpr: display.sources.value ?? '0.0f',
    progressExpr: display.sources.progress ?? '0.0f',
    playingExpr: display.sources.playing ?? 'false',
    volumeExpr: display.sources.volume ?? '0.0f',
    durationExpr: display.sources.duration ?? '0.0f',
    dateTimeExpr: display.dateTimeExpr,
    boot: { project: bootTitle, device: bootDevice },
    indicatorExprs: [1, 2, 3, 4].map((i) => display.sources[`indicator${i}`] ?? 'false'),
    ...(display.ledStatus ? { ledStatus: display.ledStatus } : {}),
    ...(display.layout === 'Pattern Browser'
      ? { browser: { tableStem: SHOW_SELECTION_STEM, selVar } }
      : {}),
  }))

  const segmentEmits: SegmentDisplayEmit[] = displays.segment.map((display) => ({
    id: safeId(display.id),
    controller: display.controller,
    digits: display.digits,
    clkPin: display.clkPin,
    dataPin: display.dataPin,
    csPin: display.csPin,
    brightness: display.brightness,
    mode: display.mode,
    showColon: display.showColon,
    valueExpr: display.sources.value ?? '0.0f',
    dateTimeExpr: display.dateTimeExpr,
    powerMonitor: display.powerMonitor,
    enabledExpr: display.enabledExpr,
    ...(display.ledStatus ? { ledStatus: display.ledStatus } : {}),
  }))

  const tftEmits: TftDisplayEmit[] = displays.tft.map((display) => ({
    id: safeId(display.id),
    controller: display.controller,
    rotation: display.rotation,
    layout: display.layout,
    csPin: display.csPin,
    dcPin: display.dcPin,
    resetPin: display.resetPin,
    sckPin: display.sckPin,
    mosiPin: display.mosiPin,
    backlightPin: display.backlightPin,
    ...(display.parallel ? { parallel: display.parallel } : {}),
    powerMonitor: display.powerMonitor,
    enabledExpr: display.enabledExpr,
    ...(display.ledStatus ? { ledStatus: display.ledStatus } : {}),
    // The wired local RTC, when this template accepted the clock. Null draws
    // the layout's empty clock rather than a guessed time.
    dateTimeExpr: display.dateTimeExpr,
    titleExpr: display.sources.title ?? null,
    artistExpr: display.sources.artist ?? null,
    patternNameExpr: display.sources.patternName ?? null,
    // No music, so none of these have a reading behind them. Zero rather than
    // a player accessor that does not exist in this sketch.
    elapsedExpr: display.sources.elapsedSec ?? '0.0f',
    durationExpr: display.sources.durationSec ?? '0.0f',
    progressExpr: display.sources.progress ?? '0.0f',
    playingExpr: display.sources.playing ?? 'false',
    volumeExpr: display.sources.volume ?? '0.0f',
    // The one thing a show controller genuinely knows, supplied without a
    // wire: a Show Status panel dropped into a generative show reports the
    // running pattern out of the collection with nothing else to configure.
    patternIndexExpr: display.sources.patternIndex ?? SHOW_PATTERN_INDEX,
    patternCountExpr: display.sources.patternCount ?? 'PATTERN_COUNT',
    // Names come from the sketch's own name table, which is emitted for this
    // panel rather than borrowed from a Pattern Browser's thumbnails — a
    // TFT-only show has no thumbnails and still knows what it is playing.
    ...(selection.names
      ? { patternNames: { tableStem: selection.stem, selVar } }
      : {}),
    diagnosticTouch: display.layout === 'Diagnostics' && display.touch !== null,
    ...(PICTURE_LAYOUTS.has(display.layout)
      ? { picture: { pixels: 'leds', width: opts.canvas.width, height: opts.canvas.height } }
      : {}),
  }))

  const touchEmits: TftTouchEmit[] = displays.tft
    .filter((display) => display.touch !== null)
    .map((display) => ({
      id: safeId(display.id),
      controller: display.controller,
      rotation: display.rotation,
      layout: display.layout,
      enabledExpr: `_tftOn_${safeId(display.id)}`,
      telemetry,
      touch: display.touch!,
      ...(display.resistive ? { resistive: display.resistive } : {}),
    }))
  const touchBundleIds = new Set([...controls.touchIds].map(safeId))
  const hasSpiTft = tftEmits.some((display) => !display.parallel)

  // The header follows the driver, not the transport: the shared OLED driver
  // compiles its Wire branch whichever bus the panel is on, so an SPI-only
  // build still has to declare it. Starting the bus stays gated on there
  // actually being an I2C device with pins to start it on.
  const i2cDisplays = i2cDisplayBusPins(displays)

  return {
    includes: [
      ...(i2cDisplays.length > 0 ? ['#include <Wire.h>'] : []),
      ...(hasSpiTft ? [TFT_DISPLAY_CPP_INCLUDES] : []),
    ],
    forwards: [
      ...(hasInfo ? [INFO_DISPLAY_CPP_FORWARD] : []),
      ...(hasSegment ? [SEGMENT_DISPLAY_CPP_FORWARD] : []),
      ...(hasTft ? [TFT_DISPLAY_CPP_FORWARD] : []),
    ],
    helpers: [
      hasInfo ? infoDisplayHelpersCpp(infoDisplayHelperProfile(infoEmits)) : '',
      hasInfo ? infoEmits.map(infoDisplayGlobalCpp).join('\n') : '',
      browsers.length > 0 ? THUMBNAIL_DRAW_CPP : '',
      browsers.length > 0 ? patternThumbnailTableCpp(SHOW_SELECTION_STEM, thumbnails) : '',
      hasSegment ? segmentDisplayHelpersCpp(segmentDisplayHelperProfile(segmentEmits)) : '',
      hasSegment ? segmentEmits.map(segmentDisplayGlobalCpp).join('\n') : '',
      hasTft ? tftDisplayHelpersCpp(tftDisplayHelperProfile(tftEmits)) : '',
      touchEmits.length > 0 ? TFT_TOUCH_CPP_HELPERS : '',
      // `_resPoint` uses `_touchMap` from the block above.
      touchEmits.some((touch) => touch.resistive) ? RESISTIVE_TOUCH_CPP_HELPERS : '',
      touchEmits.length > 0 ? touchEmits.map(tftTouchGlobalCpp).join('\n') : '',
      hasTft ? tftEmits.map(tftDisplayGlobalCpp).join('\n') : '',
    ].filter(Boolean),
    setup: [
      ...(i2cDisplays.length > 0
        ? [wireBeginCpp(nodes, i2cDisplays[0].sdaPin, i2cDisplays[0].sclPin, 'I2C displays')]
        : []),
      ...infoEmits.flatMap(infoDisplaySetupCpp),
      ...segmentEmits.flatMap(segmentDisplaySetupCpp),
      ...tftEmits.flatMap(tftDisplaySetupCpp),
      ...touchEmits.flatMap(tftTouchSetupCpp),
    ],
    loop: [
      // A panel behind a multiplexer has its channel opened ahead of its lines.
      ...infoEmits.flatMap((display) => [...(display.busSelect ? [`  ${display.busSelect}`] : []), ...infoDisplayLoopCpp(display)]),
      ...segmentEmits.flatMap(segmentDisplayLoopCpp),
      ...tftEmits.flatMap(tftDisplayLoopCpp),
    ],
    sample: touchEmits.flatMap((touch) => {
      const variable = controlBundleVariable(touch.id)
      return touchBundleIds.has(touch.id)
        ? [`  PlayerControlsValue ${variable};`, ...tftTouchServiceCpp(touch, { kind: 'bundle', variable })]
        : tftTouchServiceCpp(touch)
    }),
    info: infoEmits,
  }
}

export function generateShowSketch(
  nodes: StudioNode[], edges: StudioEdge[], groups: GroupRegistry = {},
  // `psramAllowed` mirrors generateCpp's option: the upload UI passes false
  // when the selected board has no PSRAM support. `thumbnails` are the baked
  // Pattern Browser pictures, handed in for the same reason generateCpp takes
  // them: baking evaluates patterns, and a text emitter has no way to know
  // whether the workspace has been trusted.
  opts: {
    psramAllowed?: boolean
    thumbnails?: BrowserThumbnails
    patternNames?: PatternNames
    bootLabel?: string
    displayDocuments?: DisplayDocumentRegistry
    customDisplayAssets?: CustomDisplayAssets
    phonePageArt?: Readonly<Record<string, PhonePageArt>>
  } = {},
): string {
  // A show reads a part on a GPIO expander, an external ADC or an I2C
  // multiplexer channel, through its control graph and its OLEDs.
  const live = withoutUnresolved(nodes, edges, { expanderPins: true })
  if (live.held.length > 0) {
    return unresolvedSketchNotice(live.held) + generateShowSketch(live.nodes, live.edges, groups, opts)
  }
  const build = resolveBuildMode(nodes, edges)
  if (build.mode !== 'show') return generateCpp(nodes, edges, groups, opts)
  const info = showInfo(nodes, edges, build.engine?.id)
  if (!info) return generateCpp(nodes, edges, groups, opts)
  if (info.patternIds.length === 0) {
    return '// Pattern Master has no patterns — add patterns to its Pattern Collection.\n' + generateCpp(nodes, edges, groups, opts)
  }

  const master = nodes.find((node) => node.id === info.masterId)
  const routedOutputIds = new Set(master ? engineFrameOutputs(master, nodes, edges).map((output) => output.id) : [])
  const routedOutputs = nodes.filter((node) => nodeType(node) === 'MatrixOutput' && routedOutputIds.has(node.id))
  const out = routedOutputs[0]
  const op = out ? props(out) : {}
  const controller = controllerSettings(nodes)
  const amplifierIdle = amplifierIdleCpp(nodes)
  const multiOutput = routedOutputs.length > 1
  const dims = compositionDims(routedOutputs)
  // `width`/`height` are the matrix and panel forms' grid — a string and a
  // ring are a length, and reading the raw properties handed them the stale
  // 16x16 defaults, so a show on a 60-LED string emitted NUM_LEDS 256 and drove
  // the wrong geometry. outputCanvasDims is the form-aware answer generateCpp
  // has always used.
  const single = outputCanvasDims(op)
  const panelW = multiOutput ? dims.w : single.width
  const panelH = multiOutput ? dims.h : single.height
  const dataPin = sanitizePin(op.dataPin, 5)
  const hw = ledHardwareFromProps(ledPropsWithController(op, nodes))
  // HUB75 is restricted to a single LED output route (findHub75ConfigIssues
  // in validateGraph.ts), so this only ever applies in the !multiOutput branch
  // below — mirrors generateCpp's own isHub75 gate.
  const isHub75 = !multiOutput && hw.chipset === HUB75_CHIPSET
  const hub75Hw = isHub75 ? hub75HardwareFromProps(ledPropsWithController(op, nodes), panelW, panelH) : null
  // Render resolution, as a normal sketch applies it: the patterns, transitions
  // and post-chain run on a canvas twice or half the panel's size, and the
  // blit averages or upscales it onto the LEDs.
  const supersample = !multiOutput && !isHub75 && !isLinearForm(outputForm(op)) && wantsSupersample(op)
  const halfRender = !multiOutput && !isHub75 && renderScaleHalf(op)
  const scaled = supersample || halfRender
  const width = supersample ? panelW * 2 : halfRender ? halfDim(panelW) : panelW
  const height = supersample ? panelH * 2 : halfRender ? halfDim(panelH) : panelH
  const routes = outputRoutes(routedOutputs).map((route) => ({
    ...route,
    safeId: safeId(route.id),
    hardware: ledHardwareFromProps(ledPropsWithController(props(route.node), nodes)),
    dataPin: sanitizePin(props(route.node).dataPin, 5),
    xyTable: buildXYTable(route.width, route.height, props(route.node)),
    // A ring, corkscrew or positioned string on this route reads the shared
    // composition through its map — the same map the preview routes through.
    shape: shapeMapFor(route, width, height),
  }))
  // The show composes every pattern and transition into `leds`, WIDTH x
  // HEIGHT. A shape-mapped chain and a wired matrix read that canvas through a
  // table, so they drive a physical array of their own: the same
  // composition/physical split a normal sketch makes at its LED output.
  const singleRoute = !multiOutput && out && !isHub75 ? routes[0] : null
  const singleShape = singleRoute ? singleRoute.shape : null
  const singleXy = singleRoute && !singleShape ? singleRoute.xyTable : null
  const physical = singleShape
    ? { array: 'ledsOut', count: SHAPE_COUNT_MACRO[singleShape.kind] }
    : scaled
      ? { array: 'ledsOut', count: 'PANEL_LEDS' }
      : singleXy
        ? { array: 'ledsOut', count: 'NUM_LEDS' }
        : { array: 'leds', count: 'NUM_LEDS' }
  // "Use PSRAM": every collected pattern contributes its own set of render
  // buffers, so a show is the heaviest static-RAM consumer — move those (and
  // the two transition compositing buffers) to external PSRAM. The sub-pattern
  // sketches always emit plain arrays (their synthetic MatrixOutput carries no
  // properties); the conversion happens here, at the show level.
  const usePsram = opts.psramAllowed !== false && controller.usePsram

  // A microphone or line-input provider selected by Audio turns the controller into an audio
  // host. Collected patterns' FFTAnalyzer/BeatDetect nodes read the live band
  // globals (externalAudio), so an audio-reactive
  // pattern reacts on-device the same way it does in the live preview.
  // Asked of the listener itself, which is left out for an unusable password.
  const takesUpdates = wirelessUpdateFirmware(nodes, { announced: false, serial: false, quiet: [] }) !== null
  const audio = showAudioEngine(nodes, nodes, groups, edges, info.masterId, takesUpdates)
  const slideshowAudioConnected = edges.some((edge) =>
    edge.target === info.masterId
    && edge.targetHandle === 'audio'
    && nodes.some((node) => node.id === edge.source && nodeType(node) === 'Audio'))
  const slideshowAudioAvailable = !!audio && slideshowPatternsListen(nodes, edges, info.masterId)
  // A wired Audio Reactive switches everything that listens while the show runs.
  const reactiveWired = edges.some((edge) => edge.target === info.masterId && edge.targetHandle === 'audioReactive')
  // Two sets may share a pattern. It takes a slot in each, and one function.
  const { sets } = info
  const slotIds = info.patternIds
  const compiledIds = sets ? [...new Set(slotIds)] : slotIds
  const slotFunction = slotIds.map((id, slot) => (sets ? compiledIds.indexOf(id) : slot))
  const sequenceActive = info.order === 'Sequence' && info.steps.length > 0
  // The group inputs the steps drive; live audio keeps the ones it fills.
  // A gated Reactivity is live audio while the gate is on and the step's value while it is off.
  const liveStepInputs = sequenceActive ? sequenceRoleNames(info.steps, slideshowAudioAvailable) : []
  const stepInputs = sequenceActive && slideshowAudioAvailable && reactiveWired
    ? sequenceRoleNames(info.steps).filter((role) => role === 'reactivity' || liveStepInputs.includes(role))
    : liveStepInputs
  const renderers = buildPatternRenderers(compiledIds, groups, stepInputs, slideshowAudioAvailable, slideshowAudioAvailable, compiledIds.map((_, fn) =>
    (slotFunction.some((entry, slot) => entry === fn && info.entry[slot] !== 'resume') ? 'restart' : 'resume')))
  // Only the inputs a compiled pattern reads are kept.
  const sequenceRoles = sequenceRolesCpp(info.steps, renderers.params)
  const roleArgs = renderers.params.map((role) => (role === 'reactivity' && slideshowAudioAvailable
    ? `, ${SHOW_REACTIVE} ? ${REACTIVITY_FROM_AUDIO} : ${sequenceRoleVar(role)}`
    : `, ${sequenceRoleVar(role)}`)).join('')
  const slotCount = slotIds.length
  // A collection of one never transitions — the dwell simply never ends — so
  // the whole transition apparatus (showA/showB, the style pool, and the
  // compositing switch) is left out rather than emitted unreachable.
  // An empty sequence holds the current pattern instead of dwelling.
  const rotates = info.order === 'Sequence' ? sequenceActive : slotCount > 1
  // Two sets of one pattern each change only when the switch does.
  const canChange = rotates && (!sets || Math.max(...sets.count) > 1)
  // With Auto Change off only a control, a set switch or a leader changes it.
  const advances = canChange && info.autoChange
  // Root displays and their control chains live outside collected patterns.
  // Resolve them against the controller template rather than the pattern walk.
  // Keyed by the engine, and a controller sketch runs exactly one show, so
  // the sole entry is this show's collection whatever node id it came under.
  const patternNames = Object.values(opts.patternNames ?? {})[0] ?? []
  const controls = showControlRouting(nodes, edges, opts.displayDocuments, info.masterId, groups, {
    patternNames,
    // How far a Home Assistant light that drives this show goes with it. A
    // show that does not rotate never leaves its first pattern. Sets of one
    // pattern each change only with the switch, so the light has that to
    // report and no second pattern to choose.
    link: !rotates ? 'list' : canChange ? homeAssistantShowLink(slotCount, info.order === 'Sequence') : 'follow',
  }, opts.phonePageArt)
  if (controls.errors.length > 0) throw new Error(controls.errors.join('\n'))
  const stereoVuMeters = stereoVuEmitsFromGraph(nodes, edges, {
    active: audio ? '(bool)_audioProcessor' : 'false',
    left: audio ? '_audioLeftLevel' : '0.0f',
    right: audio ? '_audioRightLevel' : '0.0f',
    beat: audio ? '_audioBeat' : 'false',
  }, controls.scalarInputs)
  // What the meters' modes and policies reach, shared by their one renderer.
  const vuNeeds = stereoVuNeeds(stereoVuMeters)
  const clockSync = clockSyncRoleIn(nodes)
  // A wired Transition can open a fade the property set to a cut.
  const transitions = sequenceActive
    ? info.steps.some((step) => step.transitionSec > 0)
    : rotates && (info.transitionSec > 0 || !!controls.timingInputs.transitionSec)
      && (info.autoChange || !!controls.patternCommands || !!controls.showLight?.chosen || !!sets || clockSync === 'follower')
  // A pool of one is a constant style, with nothing to draw from.
  const pooled = transitions && info.transitionIds.length > 1
  // Beat and energy timing read the slideshow's own Audio wire, as the preview
  // does. Both are off unless Audio Reactive is on (slideshowSettings).
  const timingAudio = slideshowAudioConnected && !!audio
  // A wired Beat overrides the Audio wire's detector, as on the Music Player.
  // Without either there is no beat: Beat Transitions resolved off above, and
  // the overlay below has nothing to burst on.
  const beatExpr = controls.timingInputs.beat ?? (timingAudio ? '_audioBeat' : null)
  const beatGated = advances && info.beatTransitions
  // Sequence holds count beats; Sequential and Random draw a hold between Min
  // and Max Time, paced as the Music Player paces it.
  const countBeats = sequenceActive && info.beatTransitions
  const holdTiming = advances && !sequenceActive
  const gateExpr = controls.timingInputs.audioReactive
  const reactive = gateExpr && (slideshowAudioAvailable || beatGated || countBeats || (holdTiming && info.dwellsAndBursts))
    ? SHOW_REACTIVE : null
  /** A timing switch the show uses: on for good, or its wire. */
  const timingSwitch = (port: 'beatTransitions' | 'energyPacing' | 'dwellsAndBursts', used: boolean): SwitchCpp =>
    used && (controls.timingInputs[port] ?? true)
  const pacingOptions = {
    energyPacing: timingSwitch('energyPacing', info.energyPacing && timingAudio),
    dwellsAndBursts: timingSwitch('dwellsAndBursts', info.dwellsAndBursts),
    gate: reactive,
  }
  // Whether changes wait for beats now: Beat Transitions while Audio Reactive is on.
  const beatOn = bothCpp(timingSwitch('beatTransitions', info.beatTransitions), reactive ?? true)
  const muted = reactive && slideshowAudioAvailable
    ? mutedAudioCpp([...renderers.helpers, ...renderers.functions], reactive)
    : { before: [], after: [] }
  // Player Particles bursts on the same beat, with Audio Reactive on or off:
  // wiring an enabled bundle is itself the ask. The preview reads the same
  // wires the same way, and a wired Enabled can switch the overlay on.
  const particleFx = beatExpr && playerParticlesActive(info.particleFx, controls.particleInputs) ? info.particleFx : null
  const burst = particleFx ? playerParticleBurstCpp(particleFx, controls.particleInputs) : null
  // Frame nodes between the slideshow and its LEDs, run on the finished canvas.
  const postFrame = controls.post
    ? buildPostFrame(controls.post.chain, controls.post.nodes, controls.post.edges, {}, controls.post.args, !!audio, !!audio)
    : null
  const speedNode = nodes.find((node) => nodeType(node) === 'MasterSpeed')
  // An OLED behind an I2C multiplexer opens its own channel; the control
  // graph's helper has to know that multiplexer too.
  const displayI2cBuses = nodes.filter((node) => nodeType(node) === 'InfoDisplay')
    .flatMap((node) => { const bus = i2cBusBehind(nodes, node); return bus ? [bus.address] : [] })
  const controlGraph = controlGraphCpp(controls.graph, animSecondsCpp(speedNode ? 'animNow' : 'now'), displayI2cBuses)
  // Clock sync and wireless updates: the Board is a network user, so the connection comes up even
  // when no control in the graph asks for it. The same Board identity and text
  // as an NTP clock or Web Remote in the control graph would emit, so the
  // include, bootstrap and setup sets below dedupe to one connection.
  const boardNetwork = clockSync || wirelessUpdatesIn(nodes) ? networkSketchCpp(nodes) : null
  const boardNetworkIncludes = boardNetwork ? [boardNetwork.include] : []
  const boardNetworkHelpers = boardNetwork ? [boardNetwork.bootstrap] : []
  const boardNetworkSetup = boardNetwork ? boardNetwork.setup.filter((line) => !controlGraph.setup.includes(line)) : []
  // The board link: what arrives is read before the control graph, what this
  // board sends is staged once the frame has shipped. It rides the network
  // only where this sketch brings one up.
  const linkFirmware = controls.link ? boardLinkFirmware(controls.link.plan, controls.link.sends, {
    joinsWifi: [...controlGraph.helpers, ...boardNetworkHelpers].some((block) => block.includes('void _netEnsureConnected()'))
      && !wiredNetworkIn(nodes),
    key: getBoardLinkKey(controls.link.plan.context.linkId),
    telemetry: nodes.some((entry) => entry.data.nodeType === 'Board' && entry.data.properties?.reportTelemetry === true)
      && boardSupportsTelemetry(selectedPhysicalBoardProfile(nodes)?.targetFamilies),
  }) : null
  const initialMasterSpeed = clampMasterSpeed(speedNode ? props(speedNode).speed : MASTER_SPEED_DEFAULT)
  const masterSpeedEmit: MasterSpeedEmit = {
    present: !!speedNode,
    // A wired Speed is live; unwired, the visible slider is the constant.
    speedExpr: controls.masterSpeedInputExpr,
    initial: initialMasterSpeed,
    min: MASTER_SPEED_MIN,
    max: MASTER_SPEED_MAX,
  }
  // Resolved once, then asked two questions: what has to be drawn, and who
  // needs the pattern cursor. Both readers and commanders count, which is what
  // keeps a TFT-only Show Status and a screenless Pattern Next working.
  const resolvedDisplays = playerDisplaysFromGraph(
    nodes as never, edges as never,
    {
      expressions: SHOW_DISPLAY_EXPRESSIONS, transportTouch: false, kinds: ['slideshow'],
      controlTouchIds: controls.touchIds, controlSources: controls.displaySources,
      sourceIds: build.templateDisplaySourceIds ?? undefined,
      ledStatusFor: controls.ledStatusFor,
      clockFor: controls.clockFor,
    },
  )
  const phoneLive = controls.phoneLive
  const selection = showSelectionPlan(
    resolvedDisplays,
    controls.patternCommands,
    // A pattern field sent over a board link reads the cursor as a bound widget does.
    // A phone page names the pattern from it; the place and count it shows are read without one.
    new Set([...boundDisplaySourceFields(controls.custom), ...(controls.link?.fields ?? []),
      ...DISPLAY_NAME_SOURCE_FIELDS.filter((field) => phoneLive?.ownFields.has(field))]),
    !!controls.showLight?.chosen,
  )
  const selectionCpp = showSelectionCpp(
    selection, slotCount, patternNames,
    info.order === 'Sequence',
    sets ? SET_RANGE_CPP : null,
    controls.showLight?.chosen ?? null,
  )
  const telemetryAsked = nodes.some((entry) => entry.data.nodeType === 'Board'
    && entry.data.properties?.reportTelemetry === true)
  const emitTelemetry = telemetryAsked
    && boardSupportsTelemetry(selectedPhysicalBoardProfile(nodes)?.targetFamilies)
  const displays = showDisplaysCpp(
    nodes, resolvedDisplays, { ...opts, canvas: { width, height } }, controls, selection, emitTelemetry,
  )
  const customDisplays = customDisplayShowCpp(controls.custom, opts.customDisplayAssets, emitTelemetry)
  // The running pattern is published for the panels, the cursor, a Home
  // Assistant light that reports it and a phone page that shows its place.
  const publishesPattern = displays.helpers.length > 0 || selection.used || controls.showLight !== null
    || !!phoneLive?.ownFields.has('patternIndex')
  const outputRuntimeExpressions = (outputId: string) => {
    const id = safeId(outputId)
    // An unwired port means the field beside it, exactly as it does in the
    // normal sketch and the preview. Status panels read this same helper.
    const manual = ledOutputManualExprs(
      nodes.find((node) => node.id === outputId)?.data.properties)
    return {
      id,
      ...ledOutputRuntimeExpressions(id, manual, controls.scalarOutputs.get(outputId), controls.outputs.has(outputId)),
    }
  }
  // The output's Gamma field, which a multi-output blit applies per pixel
  // before the Board's level instead.
  const outputGamma = (outputId: string) =>
    ledOutputGammaExpr(nodes.find((node) => node.id === outputId)?.data.properties)
  const outputRuntime = (outputId: string, array: string, count: string, gammaExpr: string | null = null): string[] =>
    ledOutputRuntimeCpp({ ...outputRuntimeExpressions(outputId), array, count, gammaExpr })
  const fastLedDecls = new Set<string>()
  if (transitions) fastLedDecls.add('void compositeTransition(uint8_t type, CRGB* out, const CRGB* a, const CRGB* b, float tt);')
  for (const block of [...renderers.helpers, ...renderers.functions, ...(postFrame ? [...postFrame.helpers, postFrame.fn] : []), ...controlGraph.helpers]) {
    const proto = cppPrototype(block)
    if (proto && /CRGB(?:Palette16)?/.test(proto)) fastLedDecls.add(proto)
  }

  const L: string[] = []
  L.push('// Design Studio for FastLED — generative pattern show (Phase 4, first slice)')
  const clockless = routes.filter((route) => !SPI_CHIPSETS.has(route.hardware.chipset))
  const sharedHw = multiOutput && clockless.length
    ? { ...clockless[0].hardware, overclock: Math.max(...clockless.map((route) => route.hardware.overclock)) }
    : hw
  for (const d of overclockDefineCpp(sharedHw)) L.push(d)
  const wirelessUpdate = wirelessUpdateFirmware(nodes, {
    announced: controlGraph.loop.some((line) => line.includes('MDNS.begin(')),
    serial: emitTelemetry || controlGraph.irDebug || controlGraph.powerMonitorDebug || linkFirmware?.receives === true,
    quiet: [
      ...(isHub75 ? ['dma_display->clearScreen();'] : []),
      ...(!isHub75 || stereoVuMeters.length > 0 ? ['FastLED.clear(true);'] : []),
      ...(audio?.ownCore ? AUDIO_ANALYSIS_STOP_CPP : []),
    ],
  })
  const fastLedIncludeAt = L.length
  L.push('#include <FastLED.h>')
  if (isHub75) L.push(...hub75IncludesCpp(hub75Hw!))
  if (audio) L.push(audio.include)
  for (const include of new Set([...controlGraph.includes, ...boardNetworkIncludes, ...displays.includes, ...customDisplays.includes,
    ...(linkFirmware ? [linkFirmware.include] : [])])) L.push(include)
  if (wirelessUpdate) L.push(wirelessUpdate.include)
  L.push('')
  L.push('// Explicit FastLED-typed declarations keep the Arduino preprocessor')
  L.push('// from injecting its own before <FastLED.h>, which breaks CRGB names.')
  L.push('// The display structs are forward-declared here for the same reason:')
  L.push('// the preprocessor hoists helper prototypes above the point those')
  L.push('// types are defined, so a helper taking one by reference fails on a')
  L.push('// line nothing in this generator wrote.')
  for (const decl of fastLedDecls) L.push(decl)
  if (renderers.helpers.includes(LATTICE_HELPER_CPP)) L.push(LATTICE_CPP_FORWARD)
  for (const decl of new Set([...displays.forwards, ...selectionCpp.forwards, ...customDisplays.forwards, ...controlGraph.forwards])) L.push(decl)
  if (stereoVuMeters.length > 0) L.push(STEREO_VU_CPP_FORWARD)
  L.push(...environmentSensorForwardsCpp(nodes.filter((node) => nodeType(node) === 'EnvironmentInput').map((node) => node.data.properties as Record<string, unknown>)))
  L.push('')
  if (scaled) {
    L.push(...renderScaleDefinesCpp({ supersample, panelW, panelH, renderW: width, renderH: height }))
  } else {
    L.push(`#define WIDTH    ${width}`)
    L.push(`#define HEIGHT   ${height}`)
    L.push('#define NUM_LEDS (WIDTH * HEIGHT)')
  }
  if (singleShape) L.push(shapeCountDefineCpp(singleShape))
  if (multiOutput) {
    for (const route of routes) {
      L.push(`#define DATA_PIN_${route.safeId} ${route.dataPin}`)
      if (SPI_CHIPSETS.has(route.hardware.chipset)) L.push(`#define CLOCK_PIN_${route.safeId} ${route.hardware.clockPin}`)
    }
  } else if (!isHub75) {
    L.push(`#define DATA_PIN ${dataPin}`)
    if (SPI_CHIPSETS.has(hw.chipset)) L.push(`#define CLOCK_PIN ${hw.clockPin}`)
  }
  L.push(...amplifierIdle.defines)
  L.push(`#define PATTERN_COUNT ${slotCount}`)
  L.push('')
  // `leds` stays a static internal-RAM array even with PSRAM on (FastLED's
  // ESP32 drivers read it from ISR/DMA context); everything else moves. HUB75
  // still renders every pattern/transition into `leds` too — it's the CPU-side
  // composition buffer regardless of chipset — but the physical output is the
  // DMA display object instead of a registered CLEDController.
  L.push('CRGB leds[NUM_LEDS];')
  if (physical.array !== 'leds') L.push(`CRGB ${physical.array}[${physical.count}];   // the chain FastLED drives; leds is the composition canvas`)
  if (isHub75) L.push(...hub75GlobalsCpp(hub75Hw!))
  if (multiOutput) for (const route of routes) L.push(`CRGB leds_${route.safeId}[${route.width * route.height}];`)
  const showBufs = [
    ...(transitions ? [
      'CRGB showA[NUM_LEDS];   // outgoing pattern during a transition',
      'CRGB showB[NUM_LEDS];   // incoming pattern during a transition',
    ] : []),
    ...renderers.buffers,
    ...(postFrame?.buffers ?? []),
  ]
  const psramAllocs: string[] = []
  for (const b of showBufs) {
    const ps = usePsram ? psramBufferDecl(b) : null
    if (ps) { L.push(ps.decl); psramAllocs.push(ps.alloc) }
    else L.push(b)
  }
  L.push('')
  if (usePsram) { L.push(PSRAM_ALLOC_CPP); L.push('') }
  if (pooled) {
    // The random pool of transition style ids the controller draws from.
    L.push(`const uint8_t TRANS_POOL[] = { ${info.transitionIds.join(', ')} };`)
    L.push(`#define TRANS_POOL_N ${info.transitionIds.length}`)
    L.push('')
  }
  // Palette declarations are non-const 48-byte globals, so an unused one costs
  // real RAM — all 29 of them is ~1.4KB. A normal sketch narrows to the
  // palettes it names as it emits them; here the pattern bodies arrive as
  // finished text from separate generateCpp runs, so the union is recovered
  // afterwards by looking for the `paldef_*` symbols they actually reference.
  const paletteDeclMarker = L.length
  L.push('')
  L.push('')
  if (audio) { for (const line of audio.code) L.push(line); L.push('') }
  if (stereoVuMeters.length > 0) {
    L.push(stereoVuHelpersCpp(vuNeeds))
    L.push('')
    for (const meter of stereoVuMeters) L.push(stereoVuGlobalCpp(meter, vuNeeds))
    L.push('')
  }
  // A pattern and a root control chain may both need mapFloat; the shared
  // emitter gives them identical helpers, emitted once at file scope. A 3D
  // transition brings the same frame sampler Frame Warp and Symmetry use.
  for (const h of new Set([
    ...(transitions ? transitionSupportCpp(info.transitionIds) : []),
    ...renderers.helpers, ...(postFrame?.helpers ?? []), ...controlGraph.helpers, ...boardNetworkHelpers, ...customDisplays.shared,
  ])) {
    L.push(h); L.push('')
  }
  // After the network bootstrap it calls. A rotating show carries its state
  // in the datagram; a single pattern has nothing to adopt, and a sequence
  // adopts the pattern only, so it has no use for the leader's style.
  // The datagram names the project and the show, so a board follows only its own.
  if (clockSync) {
    L.push(boardSyncGlobalsCpp(clockSync, rotates, pooled && !sequenceActive, boardSyncIdentity(nodes, info.patternIds)))
    L.push('')
  }
  if (linkFirmware) L.push(linkFirmware.globals)
  if (transitions) { L.push(transitionHelperCpp(info.transitionIds)); L.push('') }
  if (particleFx) {
    // The same sparks the Music Player throws (playerSketchGenerator.ts), as
    // one function over `leds`. A fixed style keeps only its arm.
    L.push('// Particle-burst overlay: keep PARTICLE_LIFE_MS/PARTICLE_COUNT in sync with')
    L.push('// renderParticleBurst in the preview. The volley-then-rest cadence is Player')
    L.push("// Particles' Bursts in a Row and Rest, normalised by playerDynamics.ts.")
    L.push(`#define PARTICLE_VOLLEY_BURSTS ${particleFx.volleyBursts}`)
    L.push(`#define PARTICLE_REST_MS   ${particleFx.restMs}`)
    L.push('uint32_t burstStart = 0;        // ms the current particle burst began')
    L.push('float    burstIntensity = 0.0f; // 0–1 spark brightness (0 = no burst)')
    L.push(`CRGB     burstColor = CRGB(${particleFx.color.r}, ${particleFx.color.g}, ${particleFx.color.b});`)
    L.push(`uint8_t  burstStyle = ${particleFx.style};        // particle motion style`)
    L.push(PARTICLE_HASH_CPP)
    L.push(burst!.styleVaries ? PARTICLE_OVERLAY_CPP : specializeSwitch(PARTICLE_OVERLAY_CPP, 'burstStyle', particleFx.style))
  }

  if (multiOutput) {
    for (const route of routes) {
      if (route.shape) {
        L.push(...shapeTableCpp(route.shape, {
          table: shapeTableName(route.shape.kind, `_${route.safeId}`),
          length: String(route.shape.table.length),
          label: cppComment(route.label),
        }))
        L.push('')
      }
      if (!route.xyTable) continue
      L.push(...xyTableCpp(route.xyTable, { suffix: `_${route.safeId}`, length: route.width * route.height, width: route.width }))
      L.push('')
    }
  } else if (singleShape) {
    L.push(...shapeTableCpp(singleShape, {
      table: shapeTableName(singleShape.kind),
      length: singleShape.kind === 'positions' ? `${physical.count} * 2` : physical.count,
    }))
    L.push('')
  } else if (singleXy) {
    L.push(`// Physical wiring map (grid index -> physical LED index), baked from`)
    L.push(`// LED output layout/serpentine/tile settings.`)
    L.push(...xyTableCpp(singleXy, { length: physical.count, width: scaled ? 'PANEL_W' : 'WIDTH' }))
    L.push('')
  }

  // One header per pattern beside the controller. Each block becomes
  // `pattern_N.h` in the compiled sketch folder (src/codegen/sketchBundle.ts);
  // as one file the blocks are comments and the sketch is the same sketch.
  renderers.functions.forEach((fn, index) => { L.push(sketchFileBlock(`pattern_${index}.h`, fn)); L.push('') })
  if (postFrame) { L.push(postFrame.fn); L.push('') }

  // The bundle type belongs to every chain that builds one, not just to the
  // LED latches: a panel sampled into a bundle and a slideshow commanded by
  // one both name PlayerControlsValue with no output involved.
  if (controls.controls.length > 0 || controls.outputs.size > 0 || controls.touchIds.size > 0) {
    L.push(PLAYER_CONTROLS_CPP)
  }
  for (const id of controls.outputs.keys()) L.push(ledOutputLatchGlobalCpp(safeId(id)))
  if (publishesPattern) {
    // The running pattern, published for the panels and for the cursor. A
    // file-scope global rather than the loop's own `cur` because a
    // single-pattern show has no `cur` at all, and because a display helper
    // reads it from outside loop().
    L.push(`static uint8_t ${SHOW_PATTERN_INDEX} = 0;`)
    L.push('')
  }
  for (const helper of new Set([...selectionCpp.helpers, ...displays.helpers, ...customDisplays.helpers])) { L.push(helper); L.push('') }

  if (reactive) L.push(`static bool ${reactive} = false;   // the wired Audio Reactive`, '')
  // Pattern dispatch table (renders pattern i into `leds`).
  const entryOn = renderers.entryReset?.some(Boolean) === true
  // By slot: a pattern both sets share may restart in one and resume in the other.
  const entryFlags = slotFunction.map((fn, slot) => renderers.entryReset?.[fn] === true && info.entry[slot] !== 'resume')
  if (sequenceRoles.globals.length > 0) { L.push(...sequenceRoles.globals); L.push('') }
  L.push(`void renderPattern(uint8_t i, uint32_t ms${entryOn ? ', bool entry' : ''}) {`)
  L.push('  switch (i) {')
  slotFunction.forEach((fn, slot) => {
    const entry = renderers.entryReset?.[fn] ? `, ${entryFlags[slot] ? 'entry' : 'false'}` : ''
    L.push(`    case ${slot}: render_p${fn}(ms${roleArgs}${entry}); break;`)
  })
  L.push('  }')
  L.push('}')
  L.push('')
  if (entryOn) {
    L.push(entrySlotCpp(entryFlags))
    L.push('')
  }

  // Bench telemetry, asked for on the Board and honoured only where Serial.printf
  // exists. Emitted after every helper so its sizeof sees the real draw buffers.
  if (emitTelemetry) {
    L.push(TELEMETRY_GLOBALS_CPP)
  }

  for (const line of controlGraph.globals) L.push(line)
  if (controlGraph.globals.length > 0) L.push('')
  if (wirelessUpdate) { L.push(wirelessUpdate.globals); L.push('') }
  L.push('void setup() {')
  if (emitTelemetry || controlGraph.irDebug || controlGraph.powerMonitorDebug) L.push(emitTelemetry
    ? TELEMETRY_SERIAL_BEGIN_CPP : '  Serial.begin(115200);  // Hardware diagnostics')
  else if (linkFirmware?.receives) L.push('  Serial.begin(115200);  // board link reports a schema mismatch')
  L.push(...amplifierIdle.setup)
  for (const a of psramAllocs) L.push(a)
  if (multiOutput) {
    for (const route of routes) {
      for (const s of fastledSetupCpp(route.hardware, {
        dataPinMacro: `DATA_PIN_${route.safeId}`,
        clockPinMacro: `CLOCK_PIN_${route.safeId}`,
        brightness: null,
        ledCountMacro: String(route.width * route.height),
        ledsName: `leds_${route.safeId}`,
        controllerName: `controller_${route.safeId}`,
      })) L.push(s)
    }
    // The Board's level, applied by FastLED at show time (see cppGenerator).
    L.push(`  FastLED.setBrightness(${controller.brightness});`)
  } else if (isHub75) {
    for (const s of hub75SetupCpp(hub75Hw!)) L.push(s)
  } else {
    for (const s of fastledSetupCpp(hw, physical.array !== 'leds' ? { ledCountMacro: physical.count, ledsName: physical.array } : {})) L.push(s)
  }
  for (const meter of stereoVuMeters) {
    const meterHw = ledHardwareFromProps(ledPropsWithController(meter.properties, nodes))
    for (const s of fastledSetupCpp(meterHw, stereoVuRailSetupOptions(meter, 'left'))) L.push(s)
    for (const s of fastledSetupCpp(meterHw, stereoVuRailSetupOptions(meter, 'right'))) L.push(s)
  }
  if (isHub75 && stereoVuMeters.length > 0) L.push(`  FastLED.setBrightness(${controller.brightness});`)
  if (controller.powerLimit && (!isHub75 || stereoVuMeters.length > 0)) {
    L.push(...powerLimitSetupCpp(nodes, controller.volts, controller.milliamps))
  }
  // Filled in once the sketch is written, from the generators it calls.
  const seedMarker = L.length
  L.push('')
  if (audio) L.push('  setupAudio();')
  for (const line of displays.setup) L.push(line)
  L.push(...selectionCpp.setup)
  L.push(...customDisplays.setup)
  const displayStartsI2c = displays.setup.some((line) => line.trimStart().startsWith('Wire.begin('))
  L.push(...controlGraph.setup.filter((line) => !displayStartsI2c || !line.trimStart().startsWith('Wire.begin(')))
  L.push(...boardNetworkSetup)
  if (linkFirmware) L.push(...linkFirmware.setup)
  for (let step = 1; step <= 6; step++) {
    for (const line of infoDisplayStartupStageBatchCpp(displays.info, step)) L.push(line)
  }
  L.push('}')
  L.push('')

  // Controller: hold a pattern for the interval, then transition into the next
  // one over transitionSec. Which one is "next" is the order the node states.
  // Mirrors evalPatternShow.
  // A fixed hold stays one constant; anything that can vary it goes through
  // the Music Player's pacing helper.
  // The hold is Min to Max Time with or without Audio Reactive, wired or not.
  const holdInputs = { minTime: controls.timingInputs.minTime, maxTime: controls.timingInputs.maxTime }
  const pacing = holdTiming && (info.minTime !== info.maxTime || pacingOptions.energyPacing || pacingOptions.dwellsAndBursts
    || !!holdInputs.minTime || !!holdInputs.maxTime)
    // Only a cursor step mid-transition restarts a hold.
    ? patternPacingCpp(pacingOptions, 'now', transitions && (selection.used || !!sets))
    : null
  const dwellMs = Math.round(info.minTime * 1000)
  const transMs = Math.round(info.transitionSec * 1000)
  const timingExpr = (port: 'minTime' | 'maxTime' | 'transitionSec', value: number) =>
    (port === 'transitionSec' ? controls.timingInputs.transitionSec : holdInputs[port]) ?? `${value.toFixed(4)}f`
  // Read every pass, so a wired Min, Max or Transition moves the show live.
  const transDur = controls.timingInputs.transitionSec ? 'transitionMs' : String(transMs)
  const holdDue = pacing ? 'paceHoldMs()' : String(dwellMs)
  // With Audio Reactive or Beat Transitions off a hold ends on its timer.
  const beatDue = beatGated ? (typeof beatOn === 'string' ? ` && (beatEdge || !${beatOn})` : ' && beatEdge') : ''
  const paceNext = pacing ? ` ${pacing.next}` : ''
  const paceReset = pacing ? ' paceReset();' : ''
  // Sequential starts at the top of the collection, because a slideshow whose
  // order was chosen deliberately should begin where the list does.
  const sequential = info.order === 'Sequential'
  // Behind a Pattern Set Switch every pick stays inside the set in play.
  const { first: setFirst, count: setCount } = SET_RANGE_CPP
  const inSet = (pick: string) => (sets ? `(uint8_t)(${setFirst} + ${pick})` : pick)
  const curInSet = sets ? `(uint8_t)(cur - ${setFirst})` : 'cur'
  const pickCount = sets ? setCount : 'PATTERN_COUNT'
  const firstPattern = sequential ? (sets ? setFirst : '0') : inSet(`random8(${pickCount})`)
  const nextPattern = inSet(sequential
    ? `(${curInSet} + 1) % ${pickCount}`
    : `(${curInSet} + 1 + random8(${pickCount} - 1)) % ${pickCount}`)
  const sharedSlots = compiledIds.length < slotCount
  const pick = patternPickCpp(
    info.weights, info.energy, 'random8',
    info.steps.some((step) => step.index === undefined) ? info.sections : [],
    sets ? SET_RANGE_CPP : undefined,
  )
  if (sets) {
    L.push('// Pattern Set Switch: patterns A come first in the table, then patterns B.')
    L.push(`const uint8_t SET_FIRST[2] = { ${sets.start.join(', ')} };`)
    L.push(`const uint8_t SET_COUNT[2] = { ${sets.count.join(', ')} };`)
    if (sharedSlots) L.push(`const uint8_t SLOT_PATTERN[PATTERN_COUNT] = { ${slotFunction.join(', ')} };`)
    L.push('static uint8_t showSet = 0;   // the set in play, 0 for A and 1 for B')
    L.push('')
  }
  if (pick.needsTable) {
    L.push(pick.prelude)
    L.push('')
  }
  if (sequenceActive) {
    L.push(sequenceTableCpp(info.steps, countBeats && typeof beatOn === 'string' ? 'gated' : countBeats))
    L.push('')
  }
  const weightedNext = pick.needsTable ? inSet(`patternPick(${curInSet}, 1, 0, 0)`) : nextPattern
  const weightedFirst = pick.needsTable ? inSet(sequential ? 'patternPick(0, 3, 0, 0)' : 'patternPick(0, 0, 0, 0)') : firstPattern
  // Behind a switch, only the patterns that listen go dark in a quiet room.
  const listens = slotIds.map((id) => isAudioReactiveSubgraph(groups[id]?.nodes ?? []))
  const fadeBySlot = !!sets && slideshowAudioAvailable && listens.some(Boolean) && !listens.every(Boolean)
  // A wired Auto Change, off: the hold never runs down, and starts afresh
  // when the switch comes back on.
  const holdGate = advances && !sequenceActive && controls.timingInputs.autoChange
    ? `if (!(${controls.timingInputs.autoChange})) phaseStart = now;   // Auto Change off` : null
  // A set of one pattern has nothing to move on to.
  const setCanAdvance = sets && Math.min(...sets.count) === 1 ? `${setCount} > 1 && ` : ''
  if (fadeBySlot) {
    L.push('// Which patterns listen, so only those fade in silence.')
    L.push(`const uint8_t SLOT_LISTENS[PATTERN_COUNT] PROGMEM = { ${listens.map(Number).join(', ')} };`)
    L.push('')
  }
  L.push('void loop() {')
  if (emitTelemetry) L.push(TELEMETRY_LOOP_BEGIN_CPP)
  if (wirelessUpdate) L.push(wirelessUpdate.service)
  // Timed controls and patterns observe one clock snapshot. A wired Master
  // Speed is resolved below and takes effect on the next pass, as does a
  // follower's clock offset: the sync service runs after this snapshot.
  L.push(`  uint32_t now = ${clockSync ? SYNC_NOW_MS : 'millis()'};`)
  L.push(...masterShowClockLoopCpp(masterSpeedEmit))
  if (linkFirmware) L.push(...linkFirmware.receive)
  L.push(...displays.sample)
  L.push(...customDisplays.sample)
  L.push(...controls.sample)
  L.push(...controlGraph.loop)
  for (const control of controls.controls) L.push(...playerControlsServiceCpp(control))
  // After the control graph, which is where a wired Enabled acquires a value.
  L.push(...customDisplays.enable)
  for (const [id, variable] of controls.outputs) L.push(...ledOutputLatchCpp({ id: safeId(id), controls: variable }))
  if (audio) L.push('  updateAudio();   // refresh audio band levels once per frame')
  if (reactive) L.push(`  ${reactive} = ${gateExpr};`)
  if (particleFx) {
    // _audioBeat is a one-pass pulse (audioEngineCpp), so it needs no edge.
    // The same moves as the preview's particleVolleyFire and the player.
    L.push('  // Player Particles turns the live beat into a configured burst in volleys:')
    L.push('  // PARTICLE_VOLLEY_BURSTS beats in a row each burst, then the sparks rest')
    L.push('  // PARTICLE_REST_MS.')
    // Min Energy needs band levels to measure; a Beat wire with no audio
    // host has none, so every beat spends a burst, as the preview's does.
    const energyGated = particleFx.energyGate > 0 && timingAudio
    if (energyGated) {
      L.push(`  // Min Energy: a beat quieter than ${particleFx.energyGate.toFixed(2)} mean band energy spends no burst.`)
    }
    L.push('  static uint8_t burstVolleyLeft = 0;')
    L.push(`  if (${beatExpr}${burst!.enabled ? ` && ${burst!.enabled}` : ''}${energyGated
      ? ` && (_audioBass + _audioMids + _audioTreble) / 3.0f >= ${particleFx.energyGate.toFixed(3)}f`
      : ''}) {`)
    L.push('    if (burstVolleyLeft == 0 && (burstStart == 0 || now - burstStart >= PARTICLE_REST_MS)) {')
    L.push('      burstVolleyLeft = PARTICLE_VOLLEY_BURSTS;')
    L.push('    }')
    L.push('    if (burstVolleyLeft > 0) {')
    L.push('      burstVolleyLeft--;')
    L.push('      burstStart = now;')
    L.push(`      burstIntensity = ${burst!.intensity};`)
    if (burst!.styleVaries) L.push(`      burstStyle = ${burst!.style};`)
    if (burst!.colorVaries) L.push(`      burstColor = ${burst!.color};`)
    L.push('    }')
    L.push('  }')
    L.push(...burst!.liveIntensity)
  }
  if (beatGated) {
    // Without a live beat to wait for, the current pattern keeps playing,
    // as it does in the preview and on the Music Player.
    L.push(`  const bool beatNow = ${beatExpr ?? 'false'};`)
    L.push('  static bool lastBeat = beatNow;')
    L.push('  bool beatEdge = beatNow && !lastBeat;')
    L.push('  lastBeat = beatNow;')
  }
  const holdLimits = holdTiming && (pacing || controls.timingInputs.transitionSec)
  if (holdLimits) {
    L.push(`  const float minHold = max(${SLIDESHOW_MIN_HOLD_SEC.toFixed(1)}f, constrain(${timingExpr('minTime', info.minTime)}, 0.0f, 86400.0f));`)
    L.push(`  const float maxHold = max(minHold, constrain(${timingExpr('maxTime', info.maxTime)}, 0.0f, 86400.0f));`)
  }
  // Only a transition reads it: the pacing helper, and a wired Transition,
  // which is live even where nothing else times a hold (two one-pattern sets).
  // A sequence reads each step's own length instead.
  if (transitions && !sequenceActive && (pacing || controls.timingInputs.transitionSec)) {
    L.push(`  const uint32_t transitionMs = (uint32_t)(constrain(${timingExpr('transitionSec', info.transitionSec)}, 0.0f, 86400.0f) * 1000.0f);`)
  }
  if (holdLimits && pacing) L.push(...pacing.declarations.split('\n').map((line) => line.replace(/^ {2}/, '')))
  if (sets) {
    L.push(`  const uint8_t setWanted = ${controls.patternSetSelect ?? 'false'} ? 1 : 0;`)
    L.push('  static bool setSeeded = false;   // the board opens on whichever set the switch already names')
    L.push('  if (!setSeeded) { setSeeded = true; showSet = setWanted; }')
  }
  if (transitions) {
    L.push(`  static uint8_t  cur = ${sequenceActive ? '0' : weightedFirst}, nxt = 0${pooled || (sequenceActive && transitions) ? ', transType = 0' : ''};`)
    L.push('  static bool     transitioning = false;')
    L.push('  static uint32_t phaseStart = 0;')
    // A sequence owns the cursor itself; Next and Previous move its step.
    if (selection.used && !sequenceActive) {
      L.push(...selectionSeedCpp(selection.variable))
      // Steps land on the cursor before anything renders, so a stepped
      // pattern is the one this pass draws rather than the next one.
      L.push(...selectionCpp.apply)
      // The cursor names where the LEDs are heading, so any difference from
      // it is a step. Holding, a step gets the show's own transition.
      // Mid-transition it cuts: stepping fast lands on each pattern in turn
      // rather than queueing crossfades the fixture is still working through.
      L.push(`  uint8_t selTarget = (uint8_t)${selection.variable}.active;`)
      L.push('  if (!transitioning && selTarget != cur) {')
      L.push('    nxt = selTarget;')
      if (pooled) L.push('    transType = TRANS_POOL[random8(TRANS_POOL_N)];')
      L.push('    transitioning = true; phaseStart = now;')
      L.push('  } else if (transitioning && selTarget != nxt) {')
      L.push(`    cur = selTarget; transitioning = false; phaseStart = now;${paceReset}`)
      L.push('  }')
    }
  }
  L.push(...masterShowSpeedUpdateCpp(masterSpeedEmit))
  // The sync service runs once the show state it reports exists (the statics
  // above), and before the dwell and pick logic a locked follower must not
  // run: a follower adopts the leader's pattern, transition and phase start
  // here, and `locked` guards its own picks below. A cursor-driven show also
  // moves its cursor with the adoption, or the cursor would step it back.
  const syncCursor = selection.used && !sequenceActive ? selection.variable : null
  const syncService = (show: { cur: string; nxt: string; transType: string; transitioning: string; phaseStart: string } | null) =>
    clockSync ? [boardSyncServiceCallCpp(clockSync, show)] : []
  const syncAdopt = (lines: string[]) => clockSync === 'follower' ? lines : []
  const locked = (condition: string) => clockSync === 'follower' && rotates ? `!_syncLocked() && ${condition}` : condition
  // A set change leaves this set where it is and returns to where the other
  // was left, or to its opening pattern the first time (evalPatternShow). It
  // comes after the sync service: a locked follower plays the leader's set.
  const setChange = (): string[] => {
    if (!sets) return []
    const playing = transitions ? 'transitioning ? nxt : cur' : 'cur'
    return [
      '  static int16_t setLast[2] = { -1, -1 };',
      ...(clockSync === 'follower' ? [`  if (_syncLocked()) showSet = (${playing}) >= SET_FIRST[1] ? 1 : 0;`] : []),
      `  if (${clockSync === 'follower' ? '!_syncLocked() && ' : ''}setWanted != showSet) {`,
      `    setLast[showSet] = ${playing};`,
      '    showSet = setWanted;',
      `    const uint8_t setTarget = setLast[showSet] >= 0 ? (uint8_t)setLast[showSet] : ${weightedFirst};`,
      ...(transitions
        ? [
          `    if (transitioning${sharedSlots ? ' || SLOT_PATTERN[setTarget] == SLOT_PATTERN[cur]' : ''}) {`,
          `      cur = setTarget; transitioning = false;${paceReset}`,
          '    } else {',
          '      nxt = setTarget; transitioning = true;',
          ...(pooled ? ['      transType = TRANS_POOL[random8(TRANS_POOL_N)];'] : []),
          '    }',
          '    phaseStart = now;',
        ]
        : [`    cur = setTarget;${advances ? ` phaseStart = now;${paceNext}` : ''}`]),
      '  }',
    ]
  }
  if (muted.before.length > 0) L.push('  // Audio Reactive off: the patterns hear silence, and nothing else does.', ...muted.before)
  const slotListens = (slot: string) => `(float)pgm_read_byte(&SLOT_LISTENS[${slot}])`
  const patternNow = masterSpeedEmit.present ? 'animNow' : 'now'
  const renderCall = (indexExpr: string, slot: number, allowNew: boolean) => entryOn
    ? `renderCollected(${slot}, (uint8_t)(${indexExpr}), ${patternNow}, ${allowNew ? 'true' : 'false'})`
    : `renderPattern(${indexExpr}, ${patternNow})`
  if (sequenceActive) {
    if (!transitions) {
      L.push('  static uint8_t cur = 0, nxt = 0;')
      L.push('  static bool transitioning = false;')
    }
    const stepExpr = selection.commands ? `${selection.commands}.patternSteps` : '0'
    // A step whose pattern left the collection picks by its tags instead, the
    // way resolveStepPattern does. The opening tag step takes the first
    // eligible pattern without a draw.
    const tagPick = (opening: boolean) => pick.needsTable
      ? `patternPick(cur, ${opening ? 3 : 1}, bandBit, sectionBit)`
      : opening ? '0' : `(uint8_t)(${nextPattern})`
    const choose = (target: string, opening = false) =>
      `${target} = (chosen >= 0 && chosen < PATTERN_COUNT) ? (uint8_t)chosen : ${tagPick(opening)};`
    L.push('  static uint16_t seqStep = 0;')
    L.push('  static uint32_t seqAt = 0;')
    if (countBeats) L.push('  static uint16_t seqBeats = 0;')
    L.push('  static bool seqInit = false;')
    L.push('  if (!seqInit) {')
    L.push('    seqInit = true; seqAt = now; seqStep = 0;')
    L.push('    int16_t chosen = (int16_t)pgm_read_word(&seqIndex[0]);')
    L.push('    uint8_t bandBit = pgm_read_byte(&seqBand[0]);')
    L.push('    uint8_t sectionBit = pgm_read_byte(&seqSection[0]);')
    L.push(`    ${choose('cur', true)}`)
    L.push('  }')
    L.push(...syncService({
      cur: 'cur', nxt: 'nxt', transType: transitions ? 'transType' : '0',
      transitioning: 'transitioning', phaseStart: transitions ? 'phaseStart' : 'seqAt',
    }))
    L.push(...syncAdopt(boardSyncFollowerAdoptSequenceCpp()))
    L.push(`  int16_t seqDelta = (int16_t)(${stepExpr});`)
    // A beat-counted hold counts beats while it holds and ignores the clock.
    const seqTimeDue = 'now - seqAt >= pgm_read_dword(&seqHoldMs[seqStep])'
    const seqBeatDue = (table: string) => `beatEdge && (uint32_t)seqBeats + 1 >= pgm_read_dword(&${table}[seqStep])`
    const seqHoldDue = !countBeats ? seqTimeDue
      : typeof beatOn === 'string' ? `(${beatOn} ? (${seqBeatDue('seqHoldBeats')}) : (${seqTimeDue}))`
        : seqBeatDue('seqHoldMs')
    // Next and Previous do not wait out a transition; a hold coming due does.
    L.push(`  bool seqDue = ${locked(`(seqDelta != 0 || (!transitioning && ${seqHoldDue}))`)};`)
    if (countBeats) L.push(`  if (!seqDue && !transitioning && beatEdge${typeof beatOn === 'string' ? ` && ${beatOn}` : ''}) seqBeats++;`)
    L.push('  if (seqDue) {')
    L.push('    if (seqDelta != 0) {')
    L.push('      int nextStep = (int)seqStep + seqDelta;')
    L.push('      while (nextStep < 0) nextStep += SEQ_COUNT;')
    L.push('      seqStep = (uint16_t)(nextStep % SEQ_COUNT);')
    L.push('    } else seqStep = (uint16_t)((seqStep + 1) % SEQ_COUNT);')
    L.push(`    seqAt = now;${countBeats ? ' seqBeats = 0;' : ''}`)
    L.push('    int16_t chosen = (int16_t)pgm_read_word(&seqIndex[seqStep]);')
    L.push('    uint8_t bandBit = pgm_read_byte(&seqBand[seqStep]);')
    L.push('    uint8_t sectionBit = pgm_read_byte(&seqSection[seqStep]);')
    L.push(`    ${choose('nxt')}`)
    if (transitions) {
      // Only a step gets here mid-transition, and it cuts, as the preview does.
      L.push('    if (transitioning) { cur = nxt; transitioning = false; phaseStart = now; }')
      L.push('    else if (nxt != cur) {')
      L.push('      transType = pgm_read_byte(&seqTrans[seqStep]);')
      L.push('      transitioning = true; phaseStart = now;')
      L.push('    } else cur = nxt;')
      L.push('  }')
      L.push(...sequenceRoles.service('now', '  '))
      L.push('  if (transitioning) {')
      L.push('    uint32_t seqTransDur = pgm_read_dword(&seqTransMs[seqStep]);')
      L.push('    float p = seqTransDur > 0 ? (float)fl::max<int32_t>(0, (int32_t)(now - phaseStart)) / (float)seqTransDur : 1.0f;')
      L.push('    if (p >= 1.0f) p = 1.0f;')
      L.push(`    ${renderCall('cur', 0, false)}; ::memmove(showA, leds, sizeof(CRGB) * NUM_LEDS);`)
      L.push(`    ${renderCall('nxt', 1, true)}; ::memmove(showB, leds, sizeof(CRGB) * NUM_LEDS);`)
      L.push('    compositeTransition(transType, leds, showA, showB, p);')
      L.push(`    if (p >= 1.0f) { ${entryOn ? 'commitEntrySlot(); ' : ''}cur = nxt; transitioning = false; phaseStart = now; }`)
      L.push('  } else {')
      L.push(`    ${renderCall('cur', 0, true)};`)
      L.push('  }')
    } else {
      L.push('    cur = nxt;')
      L.push('  }')
      L.push(...sequenceRoles.service('now', '  '))
      L.push(`  ${renderCall('cur', 0, true)};`)
    }
    if (publishesPattern) L.push(`  ${SHOW_PATTERN_INDEX} = cur;`)
    L.push('')
  } else if (!rotates) {
    L.push(...syncService(null))
    L.push(entryOn
      ? `  ${renderCall('0', 0, true)};`
      : `  render_p0(${patternNow});   // the collection holds a single pattern`)
    L.push('')
  } else if (!transitions) {
    L.push(`  static uint8_t cur = ${weightedFirst};`)
    if (advances || clockSync) L.push('  static uint32_t phaseStart = 0;')
    if (selection.used) {
      L.push(...selectionSeedCpp(selection.variable))
      L.push(...selectionCpp.apply)
      L.push(`  cur = (uint8_t)${selection.variable}.active;`)
    }
    L.push(...syncService({ cur: 'cur', nxt: '0', transType: '0', transitioning: 'false', phaseStart: 'phaseStart' }))
    L.push(...syncAdopt(boardSyncFollowerAdoptCpp({ transitions: false, transType: null, cursor: syncCursor })))
    L.push(...setChange())
    if (holdGate) L.push(`  ${holdGate}`)
    if (advances) L.push(`  if (${locked(`${setCanAdvance}now - phaseStart >= ${holdDue}${beatDue}`)}) { cur = ${weightedNext}; phaseStart = now;${paceNext} }`)
    L.push(`  ${renderCall('cur', 0, true)};`)
    if (fadeBySlot) L.push(`  const float showListens = ${slotListens('cur')};`)
    if (publishesPattern) L.push(`  ${SHOW_PATTERN_INDEX} = cur;`)
  } else {
    L.push(...syncService({
      cur: 'cur', nxt: 'nxt', transType: pooled ? 'transType' : String(info.transitionIds[0]),
      transitioning: 'transitioning', phaseStart: 'phaseStart',
    }))
    L.push(...syncAdopt(boardSyncFollowerAdoptCpp({ transitions: true, transType: pooled ? 'transType' : null, cursor: syncCursor })))
    L.push(...setChange())
    if (fadeBySlot) L.push(`  float showListens = ${slotListens('cur')};`)
    L.push('  if (!transitioning) {')
    L.push(`    ${renderCall('cur', 0, true)};`)
    if (holdGate) L.push(`    ${holdGate}`)
    if (advances) {
      L.push(`    if (${locked(`${setCanAdvance}now - phaseStart >= ${holdDue}${beatDue}`)}) {`)
      L.push(`      nxt = ${weightedNext};`)
      if (pooled) L.push('      transType = TRANS_POOL[random8(TRANS_POOL_N)];')
      L.push('      transitioning = true; phaseStart = now;')
      L.push('    }')
    }
    L.push('  } else {')
    L.push(`    float p = ${transDur} > 0 ? (float)fl::max<int32_t>(0, (int32_t)(now - phaseStart)) / ${transDur} : 1.0f;`)
    L.push('    if (p >= 1.0f) p = 1.0f;')
    L.push(`    ${renderCall('cur', 0, false)}; ::memmove(showA, leds, sizeof(CRGB) * NUM_LEDS);  // outgoing`)
    L.push(`    ${renderCall('nxt', 1, true)}; ::memmove(showB, leds, sizeof(CRGB) * NUM_LEDS);  // incoming`)
    L.push(`    compositeTransition(${pooled ? 'transType' : info.transitionIds[0]}, leds, showA, showB, p);`)
    if (fadeBySlot) L.push(`    showListens += (${slotListens('nxt')} - showListens) * p;`)
    L.push(`    if (p >= 1.0f) { ${entryOn ? 'commitEntrySlot(); ' : ''}cur = nxt; transitioning = false; phaseStart = now;${paceNext} }`)
    L.push('  }')
    L.push('')
    if (publishesPattern) {
      // A transition names the pattern it is heading to. A step lands on that
      // name at once, and the cursor's step logic above reads any other value
      // as a fresh step.
      L.push(`  ${SHOW_PATTERN_INDEX} = transitioning ? nxt : cur;`)
      L.push('')
    }
  }
  L.push(...muted.after)
  // Sparks go on before the silence fade, so they fade with the pattern as
  // the preview's do.
  if (particleFx) {
    L.push(`  ${burst!.enabled ? `if ${burst!.enabled} ` : ''}particleOverlay(burstStart, burstStyle, burstColor.r, burstColor.g, burstColor.b, burstIntensity, now);`)
    L.push('')
  }
  // Audio Reactive with nothing to hear is a graph error, so the fade is
  // emitted only where there is audio to measure.
  if (slideshowAudioAvailable && (!sets || listens.some(Boolean))) {
    L.push('  // Audio-reactive slideshows fade the pattern to true black during silence.')
    L.push('  float _slideshowEnergy = constrain((_audioBass + _audioMids + _audioTreble) / 3.0f, 0.0f, 1.0f);')
    L.push(`  float _slideshowFadeTarget = _slideshowEnergy <= ${SLIDESHOW_SILENCE_THRESHOLD.toFixed(3)}f ? 0.0f : 1.0f;`)
    L.push('  static float _slideshowFade = 1.0f;')
    L.push('  static uint32_t _slideshowFadeLastMs = now;')
    L.push('  float _slideshowFadeDt = (now - _slideshowFadeLastMs) / 1000.0f;')
    L.push('  _slideshowFadeLastMs = now;')
    L.push(`  float _slideshowFadeSec = _slideshowFadeTarget < _slideshowFade ? ${SLIDESHOW_SILENCE_FADE_OUT_SEC.toFixed(3)}f : ${SLIDESHOW_SILENCE_FADE_IN_SEC.toFixed(3)}f;`)
    L.push('  float _slideshowFadeStep = _slideshowFadeDt / _slideshowFadeSec;')
    L.push('  if (_slideshowFadeTarget < _slideshowFade) _slideshowFade = max(_slideshowFadeTarget, _slideshowFade - _slideshowFadeStep);')
    L.push('  else _slideshowFade = min(_slideshowFadeTarget, _slideshowFade + _slideshowFadeStep);')
    if (reactive) L.push(`  if (!${reactive}) _slideshowFade = 1.0f;   // not listening, so silence is not a reason to go dark`)
    L.push(fadeBySlot
      ? '  uint8_t _slideshowFade8 = (uint8_t)((1.0f - (1.0f - _slideshowFade) * showListens) * 255.0f + 0.5f);'
      : '  uint8_t _slideshowFade8 = (uint8_t)(_slideshowFade * 255.0f + 0.5f);')
    L.push('  if (_slideshowFade8 == 0) fill_solid(leds, NUM_LEDS, CRGB::Black);')
    L.push('  else if (_slideshowFade8 < 255) for (int _i = 0; _i < NUM_LEDS; _i++) leds[_i].nscale8_video(_slideshowFade8);')
    L.push('')
  }
  // The post-chain animates on the Master Speed clock, as in preview.
  if (postFrame) L.push(postFrameCallCpp(postFrame, masterSpeedEmit.present ? 'animNow' : 'millis()'))
  if (multiOutput) {
    for (const route of routes) {
      const dest = `leds_${route.safeId}`
      const index = route.xyTable ? `XY_${route.safeId}(_x, _y)` : `_y * ${route.width} + _x`
      const post = ledOutputGammaPixelCpp(outputGamma(route.id))
      if (route.shape) {
        L.push(...shapeCopyCpp(route.shape, {
          src: 'leds', leds: dest, table: shapeTableName(route.shape.kind, `_${route.safeId}`), count: String(route.shape.ledCount),
          srcW: 'WIDTH', srcH: 'HEIGHT', post,
        }))
      } else if (route.routeMode === 'crop') {
        L.push(`  for (int _y = 0; _y < ${route.height}; _y++) for (int _x = 0; _x < ${route.width}; _x++) {`)
        L.push(`    int _sx = (${route.routeX} + _x) % WIDTH, _sy = (${route.routeY} + _y) % HEIGHT;`)
        L.push(`    CRGB _c = leds[_sy * WIDTH + _sx]; ${post} ${dest}[${index}] = _c;`)
        L.push('  }')
      } else {
        L.push(`  for (int _y = 0; _y < ${route.height}; _y++) for (int _x = 0; _x < ${route.width}; _x++) {`)
        L.push(`    int _x0 = _x * WIDTH / ${route.width}, _x1 = (_x + 1) * WIDTH / ${route.width};`)
        L.push(`    int _y0 = _y * HEIGHT / ${route.height}, _y1 = (_y + 1) * HEIGHT / ${route.height};`)
        L.push('    if (_x1 <= _x0) _x1 = _x0 + 1; if (_y1 <= _y0) _y1 = _y0 + 1;')
        L.push('    uint32_t _r = 0, _g = 0, _b = 0, _n = 0;')
        L.push('    for (int _sy = _y0; _sy < min(HEIGHT, _y1); _sy++) for (int _sx = _x0; _sx < min(WIDTH, _x1); _sx++) { CRGB _p = leds[_sy * WIDTH + _sx]; _r += _p.r; _g += _p.g; _b += _p.b; _n++; }')
        L.push(`    CRGB _c = _n ? CRGB(_r / _n, _g / _n, _b / _n) : CRGB::Black; ${post} ${dest}[${index}] = _c;`)
        L.push('  }')
      }
      L.push(...outputRuntime(route.id, dest, String(route.width * route.height)))
    }
  } else if (!isHub75 && out) {
    if (singleShape) {
      L.push(...shapeCopyCpp(singleShape, {
        src: 'leds', leds: physical.array, table: shapeTableName(singleShape.kind), count: physical.count, srcW: 'WIDTH', srcH: 'HEIGHT',
      }))
    } else if (scaled) {
      const blit = { src: 'leds', leds: physical.array, dstIndex: singleXy ? 'XY(_x, _y)' : '_y * PANEL_W + _x' }
      L.push(...(supersample ? supersampleDownscaleCpp(blit) : renderScaleUpscaleCpp({
        ...blit, srcW: 'WIDTH', srcH: 'HEIGHT', dstW: 'PANEL_W', dstH: 'PANEL_H',
        quarter: upscaleIsQuarter(width, height, panelW, panelH),
      })))
    } else if (singleXy) {
      L.push(`  for (int _y = 0; _y < HEIGHT; _y++) for (int _x = 0; _x < WIDTH; _x++) ${physical.array}[XY(_x, _y)] = leds[_y * WIDTH + _x];`)
    }
    L.push(...outputRuntime(out.id, physical.array, physical.count, outputGamma(out.id)))
  }
  for (const meter of stereoVuMeters) L.push(stereoVuLoopCpp(meter, vuNeeds))
  if (isHub75) {
    if (out) L.push(...hub75OutputRuntimeCpp(outputRuntimeExpressions(out.id), hw.brightness))
    L.push(...hub75BlitRowsCpp(hub75Hw!))
  }
  if (!isHub75 || stereoVuMeters.length > 0) {
    L.push('  FastLED.show();')
  }
  if (linkFirmware) L.push(...linkFirmware.stage, ...linkFirmware.transmit)
  // After the frame has shipped, never before it. A panel repaint is worth
  // several LED frames of SPI time, and the acceptance gate for displays is no
  // regression to wall-clock LED timing — so the pixels go out first and the
  // panels catch up in the slack. Each of these is already change-gated, so a
  // steady display costs a comparison per loop.
  L.push(...selectionCpp.publish)
  // A Home Assistant light that follows the show is told its pattern, as a panel is.
  if (controls.showLight) L.push(...controls.showLight.shown(SHOW_PATTERN_INDEX))
  for (const line of displays.loop) L.push(line)
  L.push(...customDisplays.loop)
  if (phoneLive) L.push(...webRemoteLivePublicationCpp(safeId(phoneLive.nodeId), phoneLive.items, phoneLive.readings))
  if (emitTelemetry) L.push(TELEMETRY_REPORT_CPP)
  L.push(loopPacingCpp(controller.frameRate))
  L.push('}')

  // The show draws from FastLED's random8; a collected pattern may call
  // Arduino's random(). A show seed replaces the boot entropy
  // (bootEntropyCpp.ts) for a repeatable show. Spliced before the palettes,
  // whose marker sits above this one.
  const body = L.join('\n')
  const usesFastLedRandom = /\brandom(?:8|16)\(/.test(body)
  const entropySeeds = info.seed ? [] : bootEntropySetupCpp(body)
  L.splice(seedMarker, 1, ...(info.seed
    ? usesFastLedRandom ? [`  random16_set_seed(${info.seed}u);`] : []
    : entropySeeds))

  // Splice in only the palettes something else in the sketch actually names.
  const paletteDecls = customPaletteDeclarationsCpp()
  const withoutPalettes = [...L.slice(0, paletteDeclMarker), ...L.slice(paletteDeclMarker + 1)].join('\n')
  L.splice(paletteDeclMarker, 1, ...paletteDecls.filter((decl) => {
    const symbol = /^CRGBPalette16 (paldef_[A-Za-z0-9_]+)\(/.exec(decl)?.[1]
    return symbol ? new RegExp(`\\b${symbol}\\b`).test(withoutPalettes) : true
  }))
  // Last, because every marker above sits below the include.
  if (entropySeeds.length) L.splice(fastLedIncludeAt, 0, ...ESP_RANDOM_INCLUDE_CPP)

  return withQualifiedMinMax(withLedDriver(
    withI2cClock(withOutputGammaTables(withLoopPacing(
      finishCpp(specializeCpp(withTelemetryGlobals(L).join('\n'), boardCppFacts(nodes))),
      { sendsBlockInterrupts: boardSendsBlockInterrupts(nodes) },
    )), i2cClockHz(controller.i2cSpeed)),
    selectedLedDriver(nodes),
  ))
}
