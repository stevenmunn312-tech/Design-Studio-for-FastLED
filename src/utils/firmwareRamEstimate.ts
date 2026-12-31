/*
 * The firmware RAM model: what a graph's buffers, palettes, displays and
 * pattern collections allocate on the board, and the budget findings built on
 * it. Split from validateGraph.ts, which still exports all of it.
 */
import { unbuiltCollectionIds } from '../state/patterns/patternSets'
import type { GroupRegistry } from '../state/evaluator/types'
import { expandGroups } from '../state/expandGroups'
import type { StudioNode, StudioEdge } from '../state/graphStore'
import { NODE_LIBRARY } from '../state/nodeLibrary'
import { outputForm } from '../state/output/ledOutputForm'
import { PALETTE_BUILDER_NODE_TYPES } from '../state/nodeLibrary'
import { paletteBankBlend, paletteBankEntries } from '../state/palettes/paletteBank'
import { stereoVuTotalLeds } from '../state/audio/stereoVuSizing'
import { RIPPLE_MAX_RIPPLES, rippleShape } from '../nodes/shared/rippleNetwork'
import { BOIDS_POOL_SIZE, countPoolSize, FLOW_FIELD_COUNT, STARFIELD_COUNT } from '../nodes/simulations/limits'
import { WAVE_SAMPLES } from '../state/evaluator/waveform'
import { matchedLedProperties } from '../state/output/ledOutputMatch'
import { fieldFormulaReadsPrev } from '../nodes/shared/formulaLang'
import { buildXYTable } from '../state/output/xyLayout'
import { leadingOutputRoutes, renderBufferDims } from '../state/output/outputRouting'
import { renderScaleHalf, wantsSupersample } from '../state/output/renderScale'
import { MAX_STRING_PARTICLES } from '../state/evaluator/stringTrack'
import { usesPositions } from '../state/output/stringPositions'
import { OLED_PANEL_RAM_BYTES } from '../codegen/displays/infoDisplayCpp'
import { SEGMENT_DISPLAY_RAM_BYTES } from '../codegen/displays/segmentDisplayCpp'
import { TFT_PANEL_RAM_BYTES } from '../codegen/displays/tftDisplayCpp'
import { CUSTOM_DISPLAY_LVGL_HEAP_BYTES } from '../codegen/displays/customDisplayLvglCpp'
import { customDisplayRamBytes } from '../codegen/displays/customDisplayRam'
import { orderingEdges, reachableFromOutputs, TERMINAL_NODE_TYPES, topoSort } from '../codegen/emitOrder'
import { frameInvariantNodeIds, frozenNodeIds } from '../codegen/frameInvariance'
import { PERSISTENT_FIELD_NODE_TYPES, PERSISTENT_FRAME_NODE_TYPES } from '../codegen/renderBuffers'
import { statementsReadable, storageSlots, type BufferSpan } from '../codegen/scratchSharing'
import type { DisplayDocumentRegistry } from '../state/displays/displayDocument'
import { customDisplayMountPlan } from '../state/displays/mountedDisplays'
import type { PhysicalBoardProfile } from '../build/boards/boardProfiles'
import { advisoryRamBudget, playerStaticRamCeiling, type AdvisoryRamBudget } from '../build/ramBudgets'
import { controllerSettings } from '../build/controllerSettings'
import { isHardwareManagedSignalNodeType } from '../build/hardware'
import { partOptionsFor } from '../build/parts/partOptions'
import { partById } from '../build/parts/partCatalogue'
import { wiredNetworkIn } from '../state/peripherals/ethernetModule'
import { ESP_NOW_INPUT_NODE_TYPE } from '../state/peripherals/espNowInput'
import { WEB_REMOTE_NODE_TYPE } from '../state/peripherals/webRemote'
import { webRemoteRamBytes } from '../state/peripherals/webRemoteRam'
import { usesNetwork } from '../codegen/peripherals/networkCpp'
import { musicPlayerSource, resolveBuildMode } from '../state/upload/buildMode'
import { isBoardLinkNodeType } from '../build/boardLinks'
import { particleMode, particlePoolSize } from '../nodes/simulations/particleModes'
import { ledDrivingOutputs, outputLedCount } from './powerEstimate'
import { selectedBoardProfile } from './boardPinValidation'

export interface FirmwareRamEstimate {
  ledCount: number
  /** The physical `leds` CRGB array — always internal RAM, never PSRAM. */
  ledsArrayBytes: number
  /** The `buf_<id>` CRGB render buffers the sketch declares, those sharing
   *  storage counted once. */
  frameBufferBytes: number
  /** The `field_<id>` float buffers the sketch declares, counted the same way. */
  fieldBufferBytes: number
  /** Known simulation-node state beyond their own render buffer (heat maps,
   *  Game of Life cell grids, Reaction-Diffusion's u/v grids, particle pools,
   *  …) — these stay in internal RAM even when PSRAM is enabled (a noted
   *  follow-up in CLAUDE.md), so they're tracked separately from the buffers. */
  statefulBytes: number
  /** `CRGBPalette16` globals the sketch declares — the shared `paldef_<name>`
   *  tables plus one `pal_<id>` per palette-building node. 48 bytes each, and
   *  always internal: codegen never PSRAM-allocates them. */
  paletteBytes: number
  /** The per-panel globals auxiliary displays declare — an Info Display's two
   *  page-major frames dominate this, a Segment Display's digit cache is tens
   *  of bytes. Always internal, and counted whether or not the display is
   *  wired: a display is a sink, so codegen emits it either way. Flash is not
   *  counted here — the font tables and any baked thumbnails are PROGMEM and
   *  the compile-capacity check measures those for real. */
  displayBytes: number
  /** The Wi-Fi driver ESP-NOW brings up on a board that links to another but
   *  joins no network of its own (`BOARD_LINK_WIFI_DRIVER_RAM_BYTES`); zero
   *  on a board that is on Wi-Fi already or has no link. Always internal. */
  radioBytes: number
  /** The state a Web Remote keeps of its controls. Always internal; its page is in flash. */
  webRemoteBytes: number
  /** Whether the Board's `usePsram` is on (frame/field buffers move to PSRAM). */
  usesPsram: boolean
  /** RAM that must fit in the MCU's internal SRAM regardless of PSRAM. */
  internalBytes: number
  /** RAM offloaded to external PSRAM (0 when `usePsram` is off). */
  psramBytes: number
}

export interface FirmwareRamContributor {
  label: string
  bytes: number
}

export interface FirmwareRamBudgetIssue {
  profile: PhysicalBoardProfile
  estimate: FirmwareRamEstimate
  budgetBytes: number
  largestContributor: FirmwareRamContributor
  message: string
}

const OUTPUT_DATATYPES_BY_NODE_TYPE = new Map(
  NODE_LIBRARY.map((def) => [def.type, new Set(def.outputs.map((o) => o.dataType))])
)

/**
 * Field outputs other than a node's `field` port (Slice Tiling's `cell`). The
 * generator gives each its own `field_<id>_<port>` buffer, but only while a
 * wire reads it, so the budget counts one per wired port.
 */
const EXTRA_FIELD_OUTPUTS_BY_NODE_TYPE = new Map(
  NODE_LIBRARY.map((def) => [def.type, def.outputs.filter((o) => o.dataType === 'field' && o.id !== 'field').map((o) => o.id)])
)

/** Input ports that consume a `palette`, so a node's palette references can be resolved. */
const PALETTE_INPUT_PORTS_BY_NODE_TYPE = new Map(
  NODE_LIBRARY.map((def) => [def.type, def.inputs.filter((i) => i.dataType === 'palette').map((i) => i.id)])
)

/**
 * Internal RAM each auxiliary display's global costs, by node type.
 *
 * The figures live with the structs that define them; this is only the routing
 * from a node type to its emitter, and it is the one part of this that cannot
 * be derived — two panels are two different structs. `validateGraph.test.ts`
 * holds it against `DISPLAY_NODE_TYPES` so a third panel cannot be added and
 * silently measured as free. When the planned `DISPLAY_PARTS` registry lands,
 * this map is the first thing it should absorb.
 */
export const DISPLAY_RAM_BYTES_BY_NODE_TYPE: Record<string, number> = {
  InfoDisplay: OLED_PANEL_RAM_BYTES,
  SegmentDisplay: SEGMENT_DISPLAY_RAM_BYTES,
  // The real figure now the driver exists, and it is far below the full-frame
  // estimate that stood here: the colour panel keeps no framebuffer at all.
  // 240x240 is 115 KB and 240x320 is 153 KB, neither of which fits beside
  // FastLED and audio, so each field caches the text or the integer it last
  // drew and repaints only when that changes. Hundreds of bytes rather than
  // the OLED's thousands, on fifty times the pixels.
  TransportDisplay: TFT_PANEL_RAM_BYTES,
  // `Display` has no row on purpose: a screen document is not hardware, so it
  // has no fixed cost of its own. What it costs is its panel's draw buffer and
  // its own widget caches, priced below through the mounted-panel plan — and
  // nothing at all when no panel shows it.
}

/**
 * Every auxiliary display in the library, for the RAM figure above and for the
 * checks that ask what a build can draw.
 *
 * Derived, not listed, for the fixed panels: a workbench-owned node whose
 * catalogued modules carry a display spec is a display. The catalogue is the
 * honest signal — "a sink the bench owns" would sweep in the LED output, and
 * "no outputs" would drop the touch panel that is meant to arrive next, since
 * its whole point is sending something back.
 *
 * `Display` (the document node) is added explicitly rather than derived: the
 * panel/document split (see
 * docs/design/displays.md#panel-ownership) left it
 * selecting no catalogued module of its own, so the same derivation that
 * finds InfoDisplay/SegmentDisplay/TransportDisplay can no longer see it —
 * but it still costs RAM when wired to a panel and still needs the same
 * "what can this build draw" checks below.
 */
export const DISPLAY_NODE_TYPES = new Set([
  ...NODE_LIBRARY
    .filter((def) => isHardwareManagedSignalNodeType(def.type)
      && partOptionsFor(def.type).some((option) => !!partById(option.id)?.display))
    .map((def) => def.type),
  'Display',
])

/**
 * Internal RAM the displays present in `nodes` add to the sketch.
 *
 * Custom screens are priced from the mounted-panel plan, which is what the
 * generators emit from: a design no panel names produces no firmware and so
 * costs nothing, and the panel drawing one is not also charged for the
 * fixed-layout field caches it never emits. The panel is what states the rotation, so rotating it really does
 * move the draw buffer — reading rotation off the document priced a portrait
 * buffer for a landscape screen.
 */
function displayRamBytes(
  nodes: StudioNode[],
  documents?: DisplayDocumentRegistry,
): number {
  const mounted = customDisplayMountPlan(nodes).mounted
  const customPanels = new Set(mounted.map((mount) => mount.panel.id))
  return nodes.reduce(
    (sum, n) => {
      if (n.data.nodeType === 'Display' || customPanels.has(n.id)) return sum
      return sum + (DISPLAY_RAM_BYTES_BY_NODE_TYPE[n.data.nodeType] ?? 0)
    },
    mounted.reduce(
      (sum, mount) => sum + customDisplayRamBytes(mount.panel.data.properties, documents?.[mount.documentId]),
      // LVGL's built-in heap and the shared handler timestamp are emitted once.
      mounted.length > 0 ? CUSTOM_DISPLAY_LVGL_HEAP_BYTES + 4 : 0,
    ),
  )
}

/** `sizeof(CRGBPalette16)` — 16 CRGB entries. */
const PALETTE_BYTES = 48

// Node types whose emit case builds its own `pal_<id>` table rather than
// referencing a shared `paldef_<name>` one. Derived beside the node library
// rather than restated here: this list and `cppGenerator`'s `paletteExpr` were
// two hand-written copies of one fact, and a palette node joining only one of
// them prices memory the sketch does not allocate, or allocates memory nothing
// prices.
const PALETTE_BUILDER_TYPES = PALETTE_BUILDER_NODE_TYPES

// Extra `static` state a handful of simulation nodes allocate beyond their own
// frame/field render buffer — mirrors the arrays cppGenerator.ts emits for
// each (see the matching `case`). Not tracked for every node, just the ones
// with materially large fixed per-LED overhead.
const STATEFUL_EXTRA_BYTES_PER_LED: Record<string, number> = {
  Fire: 1,                // uint8 heat[HEIGHT][WIDTH], every style
  GameOfLife: 7,          // uint8 cells + next + two-back, float bright
  ReactionDiffusion: 12,  // 3 float arrays (u, un, vn); v is its own field buffer
  FluidSim: 24,           // six float arrays (u, v, u0, v0, d, d0); the outputs are their own field buffers
  Automaton: 2,           // uint8 cells + uint8 next
  WaveSim: 12,            // 3 float arrays (p, c, n) beyond its own field buffer
  TuringField: 8,         // float state a plus a (W+1)(H+1) summed-area table
  FourierEpicycles: 3,    // CRGB trail, kept apart from the output it is added to
  FlowField: 4,           // float trail per LED beside its particle pool
  FieldBlur: 4,           // float separable-blur scratch
  StringParticles: 3,     // CRGB trail per track cell (a ring track is shorter)
}

// Particles uses a fixed-size pool independent of matrix size (see the
// `Particles` case in cppGenerator.ts): 6 floats per slot; particles are
// coloured by life when drawn, so the pool keeps no colour.
const PARTICLE_BYTES_PER_SLOT = 24

/**
 * The static pools a node keeps beside its per-LED state, each sized as its
 * emitter sizes it (the case of the same name in the category's codegen.ts).
 *
 * The list is partial. It leaves out every node's few scalars (phases,
 * smoothers, trail clocks), the small particle sets of the audio nodes (Kick
 * Shock, Percussion Blobs, Rain Ripples) and a String Particles ring's index
 * table. Those read low, and the player's RAM ceiling absorbs them.
 */
function poolBytes(
  node: StudioNode, nodes: readonly StudioNode[], edges: readonly StudioEdge[], dims: { w: number; h: number },
): number {
  const p = (node.data.properties ?? {}) as Record<string, unknown>
  // A wired Count can reach the maximum, so it is charged that. So is a saved
  // Count that is neither a number nor numeric text, which only a hand-edited
  // file holds: the emitter (`poolCpp`) then sizes the pool from the library
  // default, so this reads high, by at most 2,880 bytes a node. Blank text and
  // booleans are caught here too, because `Number` would turn them into 0 or 1
  // and the pool would be charged smaller than the one the emitter declares.
  const raw = p.count
  const plainCount = raw == null || (typeof raw === 'number' && Number.isFinite(raw))
    || (typeof raw === 'string' && raw.trim() !== '' && Number.isFinite(Number(raw)))
  const countPool = (fallback: number, bounds: { min: number; max: number }) => countPoolSize(
    edges.some((e) => e.target === node.id && e.targetHandle === 'count') || !plainCount,
    p.count, fallback, bounds)
  switch (node.data.nodeType) {
    // simulations/codegen.ts `_bx_`…`_bny_`: six floats a slot, and an int more
    // when coloured by density, which every flock is charged.
    case 'Boids': return BOIDS_POOL_SIZE * 28
    // simulations/codegen.ts `_sp_`: four floats and a byte.
    case 'StringParticles': return MAX_STRING_PARTICLES * 17
    // simulations/codegen.ts, the `poolCpp` line: x, y and depth.
    case 'Starfield': return countPool(60, STARFIELD_COUNT) * 12
    // simulations/codegen.ts `_fpx_`, `_fpy_`; the trail is per LED, above.
    case 'FlowField': return countPool(80, FLOW_FIELD_COUNT) * 8
    // audioReactive/codegen.ts `_wv_`: the smoothed samples.
    case 'Waveform': return WAVE_SAMPLES * 4
    // simulations/codegen.ts `_rp_`: a uint16 per network LED, then three
    // floats, two bytes and a bool per ripple.
    case 'NetworkRipple': {
      const { shape, ledsPerEdge } = rippleShape(matchedLedProperties('NetworkRipple', node.id, p, nodes, edges).value)
      return shape.edges.length * ledsPerEdge * 2 + RIPPLE_MAX_RIPPLES * 15
    }
    // generative/codegen.ts `_dr_`: three floats a lane. The longer side is
    // charged whichever way the rain falls.
    case 'DigitalRain': return Math.max(dims.w, dims.h) * 12
    default: return 0
  }
}

// One float history per rail plus the aligned StereoVuState emitted by
// stereoVuMeterCpp.ts. The two CRGB rail arrays are counted as physical LED
// storage below, not as state.
const STEREO_VU_STATE_BYTES = 48

const STEREO_VU_HISTORY_BYTES_PER_RAIL_LED = 4

function emittedStereoVuMeters(nodes: StudioNode[], edges: readonly StudioEdge[]): StudioNode[] {
  return nodes.filter((node) =>
    node.data.nodeType === 'StereoVuMeter'
    && edges.some((edge) => edge.target === node.id && edge.targetHandle === 'audio'))
}

/** What one graph allocates, before PSRAM placement and the `leds` array. */
interface GraphAllocations {
  /** CRGB render buffers, persistent ones included and scratch as it shares storage. */
  frameBufferBytes: number
  /** The part of `frameBufferBytes` owned by node types that can keep pixels
   *  between frames. A collected pattern keeps these; the rest is pooled. */
  persistentFrameBytes: number
  fieldBufferBytes: number
  /** The part of `fieldBufferBytes` a node keeps between frames: a Field
   *  Formula reading `prev`, Reaction Diffusion's V. A collected pattern keeps
   *  these; the rest is pooled. */
  persistentFieldBytes: number
  statefulBytes: number
  /** Frame Feedback history rings, placed with the render buffers. */
  feedbackBytes: number
  namedPalettes: Set<string>
  builderPalettes: number
}

/** Nodes feeding `roots`, the roots included: only these get storage in codegen. */
function reachableFrom(roots: readonly string[], edges: readonly StudioEdge[]): Set<string> {
  const incomingByTarget = new Map<string, StudioEdge[]>()
  for (const e of edges) {
    const list = incomingByTarget.get(e.target) ?? []
    list.push(e)
    incomingByTarget.set(e.target, list)
  }
  const reachable = new Set<string>()
  const stack = [...roots]
  while (stack.length) {
    const id = stack.pop()!
    if (reachable.has(id)) continue
    reachable.add(id)
    for (const e of incomingByTarget.get(id) ?? []) stack.push(e.source)
  }
  return reachable
}

/** The nodes in the order codegen emits them, from the graph it emits. */
function emissionOrder(nodes: readonly StudioNode[], edges: readonly StudioEdge[]): StudioNode[] {
  const graph = [...nodes], wires = [...edges]
  return topoSort(reachableFromOutputs(graph, wires), orderingEdges(graph, wires))
}

/** A buffer and the wires that read it. */
interface ScratchBuffer { owner: string; type: BufferSpan['type']; readers: readonly string[] }

/**
 * How many buffers of each type hold `buffers`, once those never live together
 * share storage as scratchSharing.ts lets them.
 *
 * The generator measures lifetimes in the statements it wrote; there are none
 * here, so a lifetime runs over whole nodes in emission order, from the node
 * that draws the buffer to the last one reading it. The slots are then dealt
 * by the generator's own `storageSlots`. Every approximation errs high:
 * - A node's reads and its own drawing always overlap, though the statements
 *   may not, and though the generator lets a node that starts from a copy of
 *   its source work on the source's array in place (or in `leds`).
 * - A buffer a sink reads is held to the end of the loop, because a sink may
 *   read it from code emitted after the nodes, or end on a preprocessor line
 *   that runs its last statement into the next node's.
 * - Nothing is shared when `order` is null, or when a Code node's text names a
 *   buffer itself or leaves the generator unable to tell statements apart,
 *   which stop it sharing.
 */
function sharedScratch(
  buffers: readonly ScratchBuffer[], order: readonly StudioNode[] | null,
): Record<BufferSpan['type'], number> {
  const count = { CRGB: 0, float: 0 }
  const readable = order?.every((n) => {
    if (n.data.nodeType !== 'Code') return true
    const { code, globalCode } = n.data.properties as Record<string, unknown>
    return statementsReadable(String(code ?? '').split('\n')) && !/\b(?:buf|field)_\w/.test(`${code}\n${globalCode}`)
  })
  if (!order || !readable) {
    for (const buffer of buffers) count[buffer.type]++
    return count
  }
  const position = new Map(order.map((n, i) => [n.id, i]))
  const end = order.length
  const spans = buffers.map(({ owner, type, readers }): BufferSpan => {
    const first = position.get(owner) ?? 0
    const last = position.has(owner) ? Math.max(first, ...readers.map((id) => {
      const at = position.get(id)
      return at === undefined ? first : TERMINAL_NODE_TYPES.has(String(order[at].data.nodeType)) ? end : at
    })) : end
    return { type, first, last }
  }).sort((a, b) => a.first - b.first)
  const slots = storageSlots(spans)
  for (const type of ['CRGB', 'float'] as const) {
    count[type] = new Set(slots.filter((_, i) => spans[i].type === type)).size
  }
  return count
}

function graphAllocations(
  nodes: readonly StudioNode[],
  edges: readonly StudioEdge[],
  reachable: ReadonlySet<string>,
  dims: { w: number; h: number },
  aliasedTerminalId: string | null,
  /** Emission order, or null where the sketch's buffers are not known to share. */
  order: readonly StudioNode[] | null,
  /** Nodes that may be drawn once and then keep their buffer. */
  frozen: ReadonlySet<string> = new Set(),
): GraphAllocations {
  const { w, h } = dims
  const renderLedCount = w * h
  const byId = new Map(nodes.map((n) => [n.id, n]))
  let persistentFrameBytes = 0, persistentFieldBytes = 0, statefulBytes = 0, feedbackBytes = 0
  const scratch: ScratchBuffer[] = []
  const readersByOutput = new Map<string, string[]>()
  for (const e of edges) {
    const key = `${e.source}:${e.sourceHandle}`
    readersByOutput.set(key, [...(readersByOutput.get(key) ?? []), e.target])
  }
  for (const id of reachable) {
    const n = byId.get(id)
    if (!n) continue
    const outputTypes = OUTPUT_DATATYPES_BY_NODE_TYPE.get(n.data.nodeType)
    if (outputTypes?.has('frame') && id !== aliasedTerminalId) {
      if (PERSISTENT_FRAME_NODE_TYPES.has(n.data.nodeType) || frozen.has(id)) persistentFrameBytes += renderLedCount * 3
      else scratch.push({ owner: id, type: 'CRGB', readers: readersByOutput.get(`${id}:frame`) ?? [] })
    }
    if (outputTypes?.has('field')) {
      const wiredExtras = (EXTRA_FIELD_OUTPUTS_BY_NODE_TYPE.get(n.data.nodeType) ?? [])
        .filter((port) => readersByOutput.has(`${id}:${port}`))
      const keepsField = PERSISTENT_FIELD_NODE_TYPES.has(n.data.nodeType)
        || (n.data.nodeType === 'FieldFormula'
          && fieldFormulaReadsPrev(String((n.data.properties as Record<string, unknown>).formula ?? '')))
      for (const port of ['field', ...wiredExtras]) {
        if (frozen.has(id) || (port === 'field' && keepsField)) persistentFieldBytes += renderLedCount * 4
        else scratch.push({ owner: id, type: 'float', readers: readersByOutput.get(`${id}:${port}`) ?? [] })
      }
    }
    // ColorTrails' separable subpixel advection needs one intermediate CRGB
    // frame in addition to its persistent output buffer. Codegen declares it
    // as a normal render buffer, so PSRAM moves it together with the others.
    if (n.data.nodeType === 'ColorTrails') scratch.push({ owner: id, type: 'CRGB', readers: [] })
    if (n.data.nodeType === 'SpectrumVisualizer') {
      // levels, peaks, peak velocity (float) + peak hold deadline (uint32)
      // are one value per rendered column; the waterfall reuses its frame buffer.
      statefulBytes += w * 16
    }

    const extraPerLed = STATEFUL_EXTRA_BYTES_PER_LED[n.data.nodeType]
    if (extraPerLed) statefulBytes += renderLedCount * extraPerLed
    statefulBytes += poolBytes(n, nodes, edges, dims)
    // The summed-area table's extra row and column beyond one float per LED.
    if (n.data.nodeType === 'TuringField') statefulBytes += (w + h + 1) * 4
    // A blending Palette Bank keeps its working CRGBPalette16 between frames.
    if (n.data.nodeType === 'PaletteBank'
      && paletteBankBlend(n.data.properties as Record<string, unknown>) > 0
      && paletteBankEntries(n.data.properties as Record<string, unknown>).length > 0) statefulBytes += 48
    if (n.data.nodeType === 'Particles') {
      const mode = particleMode((n.data.properties as Record<string, unknown>)?.particleType)
      statefulBytes += particlePoolSize(mode) * PARTICLE_BYTES_PER_SLOT
    }
    if (n.data.nodeType === 'FrameFeedback') {
      const delay = Math.max(1, Math.min(32, Math.round(Number((n.data.properties as Record<string, unknown>)?.delayFrames ?? 2))))
      // Ring buffer stores `delay` previous outputs plus the slot currently
      // being written. It moves to PSRAM with the render buffers.
      feedbackBytes += renderLedCount * 3 * (delay + 1)
    }
  }

  // Palette globals. Codegen declares one shared `paldef_<name>` per distinct
  // named palette a sketch references, plus one `pal_<id>` per palette-building
  // node — resolved the same way cppGenerator's `paletteExpr` does, reading the
  // palette-typed input ports from NODE_LIBRARY rather than restating which
  // nodes consume one. Errs toward over-counting if an emit case declares a
  // palette port it never samples, which is the safe direction for a budget.
  const namedPalettes = new Set<string>()
  let builderPalettes = 0
  const incomingByHandle = new Map<string, StudioEdge>()
  for (const e of edges) {
    if (e.target && e.targetHandle) incomingByHandle.set(`${e.target}:${e.targetHandle}`, e)
  }
  for (const id of reachable) {
    const n = byId.get(id)
    if (!n) continue
    if (PALETTE_BUILDER_TYPES.has(n.data.nodeType)) builderPalettes++
    for (const port of PALETTE_INPUT_PORTS_BY_NODE_TYPE.get(n.data.nodeType) ?? []) {
      const wired = incomingByHandle.get(`${id}:${port}`)
      const src = wired ? byId.get(wired.source) : undefined
      // A builder upstream resolves to its own `pal_<id>`, already counted above.
      if (src && PALETTE_BUILDER_TYPES.has(src.data.nodeType)) continue
      const props = ((src ?? n).data.properties ?? {}) as Record<string, unknown>
      // An unwired port named after its own preset property (Palette Blend's
      // paletteA, Palette Transform's paletteIn) reads that preset, as codegen does.
      const preset = src ? props.palette : (props[port] ?? props.palette)
      namedPalettes.add(String(preset ?? 'rainbow').toLowerCase())
    }
  }
  const shared = sharedScratch(scratch, order)
  const frameBufferBytes = persistentFrameBytes + shared.CRGB * renderLedCount * 3
  const fieldBufferBytes = persistentFieldBytes + shared.float * renderLedCount * 4
  return { frameBufferBytes, persistentFrameBytes, fieldBufferBytes, persistentFieldBytes, statefulBytes, feedbackBytes, namedPalettes, builderPalettes }
}

/**
 * The node a frame wire feeds into `leds` without a buffer of its own, as
 * cppGenerator's terminal alias decides it: the wire's only reader, and not a
 * type that can keep its pixels.
 */
function terminalAliasSource(
  feed: StudioEdge | undefined, byId: ReadonlyMap<string, StudioNode>, edges: readonly StudioEdge[],
): string | null {
  if (!feed || feed.sourceHandle !== 'frame') return null
  if (PERSISTENT_FRAME_NODE_TYPES.has(String(byId.get(feed.source)?.data.nodeType))) return null
  const consumers = edges.filter((e) => e.source === feed.source && e.sourceHandle === 'frame')
  return consumers.length === 1 ? feed.source : null
}

/** One pattern subgraph priced on its own: what feeds its Group Output. Its
 *  last node draws into `leds` in a show, as it does alone in a sketch. */
function patternAllocations(
  group: { nodes: readonly StudioNode[]; edges: readonly StudioEdge[] },
  dims: { w: number; h: number },
): GraphAllocations {
  const terminals = group.nodes.filter((n) => n.data.nodeType === 'GroupOutput').map((n) => n.id)
  const byId = new Map(group.nodes.map((n) => [n.id, n]))
  const feed = group.edges.find((e) => terminals.includes(e.target) && e.targetHandle === 'frame')
  // The show generator ends the pattern at an LED output it adds after every
  // other node, and the order nodes come in decides the order they are emitted.
  const ordered = [
    ...group.nodes.filter((n) => n.data.nodeType !== 'GroupOutput'),
    ...group.nodes.filter((n) => n.data.nodeType === 'GroupOutput')
      .map((n) => ({ ...n, data: { ...n.data, nodeType: 'MatrixOutput' } })),
  ]
  return graphAllocations(group.nodes, group.edges, reachableFrom(terminals, group.edges), dims,
    terminals.length === 1 ? terminalAliasSource(feed, byId, group.edges) : null,
    emissionOrder(ordered, group.edges))
}

/** What one pattern asks of firmware RAM at a canvas size, split the way a
 *  show sketch places it. */
export interface PatternFirmwareRam {
  /** Stays allocated for as long as the pattern is in the sketch: persistent
   *  frame and field buffers, Frame Feedback history, simulation state and
   *  palette tables. In a Pattern Collection every pattern pays its own. */
  keptBytes: number
  /** Render buffers the pattern only needs while it draws. A collection pools
   *  these at its largest pattern's size, so only the largest one counts. */
  scratchBytes: number
  /** Every render buffer and Frame Feedback ring, kept and scratch, without
   *  simulation state and palettes. */
  bufferBytes: number
  /** Kept and scratch together: the pattern running alone in a sketch. */
  totalBytes: number
  /** What stays in internal RAM on a board that keeps render buffers in
   *  PSRAM: simulation state and palette tables. */
  internalWithPsramBytes: number
}

/**
 * The same per-node model the deploy gate prices a Pattern Collection with
 * (`collectionAllocations`), for one pattern at a time, so Pattern Insights
 * and the collection picker cannot drift from it. It does not look inside
 * nested groups, so callers inline them first (`expandGroups`), and it leaves
 * out the `leds` array and the show's two transition frames, which belong to
 * the sketch rather than to a pattern.
 */
export function estimatePatternFirmwareRam(
  group: { nodes: readonly StudioNode[]; edges: readonly StudioEdge[] },
  dims: { w: number; h: number },
): PatternFirmwareRam {
  const pattern = patternAllocations(group, dims)
  const keptBytes = pattern.persistentFrameBytes + pattern.persistentFieldBytes
    + pattern.statefulBytes + pattern.feedbackBytes
    + (pattern.namedPalettes.size + pattern.builderPalettes) * PALETTE_BYTES
  const scratchBytes = (pattern.frameBufferBytes - pattern.persistentFrameBytes)
    + (pattern.fieldBufferBytes - pattern.persistentFieldBytes)
  const internalWithPsramBytes = pattern.statefulBytes
    + (pattern.namedPalettes.size + pattern.builderPalettes) * PALETTE_BYTES
  const bufferBytes = pattern.frameBufferBytes + pattern.fieldBufferBytes + pattern.feedbackBytes
  return { keptBytes, scratchBytes, bufferBytes, totalBytes: keptBytes + scratchBytes, internalWithPsramBytes }
}

/** The internal-RAM budget a pattern is weighed against: the selected board's
 *  declared graph-allocation budget, the one the deploy gate enforces. */
export interface PatternRamBudget {
  budgetBytes: number
  boardLabel: string
  /** Render buffers go to PSRAM on this build, so they are not in the budget. */
  usesPsram: boolean
}

/** Undefined when no board is chosen or its budget is not declared. */
export function patternRamBudget(nodes: StudioNode[]): PatternRamBudget | undefined {
  const profile = selectedBoardProfile(nodes)
  if (!profile || profile.internalRamBudgetBytes === undefined) return undefined
  return {
    budgetBytes: profile.internalRamBudgetBytes,
    boardLabel: profile.label,
    usesPsram: controllerSettings(nodes).usePsram,
  }
}

/**
 * What the patterns of every reachable Pattern Collection add to a show
 * sketch. Only one pattern renders at a time, so scratch buffers, already
 * shared within each pattern (`sharedScratch`), are pooled at the largest
 * pattern's count of each type (showGenerator's `_pool_*`). Persistent
 * buffers, Frame Feedback rings, simulation state and palettes are each
 * pattern's own, so they add up. Two transition frames (`showA`/`showB`) are
 * counted whenever there is a collection, which over-counts a show without
 * transitions by those two frames: the safe direction for a budget.
 */
function collectionAllocations(
  nodes: readonly StudioNode[],
  edges: readonly StudioEdge[],
  reachable: ReadonlySet<string>,
  groups: GroupRegistry,
  dims: { w: number; h: number },
): GraphAllocations | null {
  const patternIds = new Set<string>()
  const unbuilt = unbuiltCollectionIds(nodes, edges)
  for (const node of nodes) {
    if (node.data.nodeType !== 'PatternCollection' || !reachable.has(node.id) || unbuilt.has(node.id)) continue
    const ids = (node.data.properties as Record<string, unknown>)?.patternIds
    if (Array.isArray(ids)) for (const id of ids) if (typeof id === 'string') patternIds.add(id)
  }
  const total: GraphAllocations = {
    frameBufferBytes: 0, persistentFrameBytes: 0, fieldBufferBytes: 0, persistentFieldBytes: 0, statefulBytes: 0, feedbackBytes: 0,
    namedPalettes: new Set(), builderPalettes: 0,
  }
  let scratchFrame = 0, scratchField = 0, priced = 0
  for (const id of patternIds) {
    const group = groups[id]
    if (!group) continue
    priced++
    // The model does not look inside Group nodes, so nested groups are inlined.
    const pattern = patternAllocations(expandGroups([...group.nodes], [...group.edges], groups), dims)
    total.persistentFrameBytes += pattern.persistentFrameBytes
    total.persistentFieldBytes += pattern.persistentFieldBytes
    scratchFrame = Math.max(scratchFrame, pattern.frameBufferBytes - pattern.persistentFrameBytes)
    scratchField = Math.max(scratchField, pattern.fieldBufferBytes - pattern.persistentFieldBytes)
    total.statefulBytes += pattern.statefulBytes
    total.feedbackBytes += pattern.feedbackBytes
    for (const name of pattern.namedPalettes) total.namedPalettes.add(name)
    total.builderPalettes += pattern.builderPalettes
  }
  if (priced === 0) return null
  const transitionFrames = 2 * dims.w * dims.h * 3
  total.frameBufferBytes = total.persistentFrameBytes + scratchFrame + transitionFrames
  total.fieldBufferBytes = total.persistentFieldBytes + scratchField
  return total
}

/**
 * Rough RAM budget for the generated sketch: the physical `leds` array plus
 * every frame/field render buffer reachable from MatrixOutput (unreached
 * nodes get no buffer in codegen, so isolated nodes don't inflate this), plus
 * known-heavy simulation-node state. With `groups` it inlines the Group nodes
 * in the graph, as codegen does, and prices the patterns a reachable Pattern
 * Collection compiles into a show (`collectionAllocations`).
 */
export function estimateFirmwareRam(
  graphNodes: StudioNode[],
  graphEdges: StudioEdge[],
  displayDocuments?: DisplayDocumentRegistry,
  groups?: GroupRegistry,
): FirmwareRamEstimate | null {
  const { nodes, edges } = groups && graphNodes.some((node) => node.data.nodeType === 'Group')
    ? expandGroups(graphNodes, graphEdges, groups)
    : { nodes: graphNodes, edges: graphEdges }
  const outputs = ledDrivingOutputs(nodes)
  const stereoVuMeters = emittedStereoVuMeters(nodes, edges)
  if (outputs.length === 0 && stereoVuMeters.length === 0) return null
  // The canvas the sketch sizes its buffers by. With a long string beside a
  // matrix, the all-native composition (widest by tallest) would price
  // buffers no pass allocates and refuse a graph that fits.
  const { w, h } = renderBufferDims(nodes, edges)
  // Runs wired in parallel off one pin share a single `leds` array, so RAM
  // counts them once — unlike power, which counts every physical run because
  // each one is a real panel on the PSU.
  const controllers = new Set(leadingOutputRoutes(nodes, edges).map((route) => route.id))
  const outputLedCountTotal = outputs
    .filter((output) => controllers.has(output.id))
    .reduce((sum, output) => sum + outputLedCount(output), 0)
  const stereoVuLedCount = stereoVuMeters.reduce((sum, meter) =>
    sum + stereoVuTotalLeds(meter.data.properties as Record<string, unknown>), 0)
  const ledCount = outputLedCountTotal + stereoVuLedCount

  // Only nodes that actually feed the terminal frame get a buffer in the
  // generated sketch — walk backward from MatrixOutput to find them.
  const incomingByTarget = new Map<string, StudioEdge[]>()
  for (const e of edges) {
    const list = incomingByTarget.get(e.target) ?? []
    list.push(e)
    incomingByTarget.set(e.target, list)
  }
  const byId = new Map(nodes.map((n) => [n.id, n]))
  const reachable = reachableFrom([...outputs.map((output) => output.id), ...stereoVuMeters.map((meter) => meter.id)], edges)

  // The node feeding a single plain output renders into `leds` rather than
  // owning a buffer that is copied over (cppGenerator's terminal alias), so it
  // is not counted. The conditions are restated here rather than shared,
  // because codegen's own check runs against expression-resolved properties it
  // derives internally; when the two disagree this over-counts by one frame,
  // which is the safe direction for a budget. The compile-check meter remains
  // the authority on actual usage. A node type that can persist is never
  // aliased: whether this one does depends on its variant, so assume it does.
  // With frame nodes after a show engine this can read one frame low: the last
  // of them is taken to alias `leds`, and the post-chain never does.
  // Null for a show or player, whose own generator does not emit this graph.
  const order = resolveBuildMode(nodes, edges).mode === 'sketch' ? emissionOrder(nodes, edges) : null
  // Only a plain sketch draws a still node once and keeps its buffer. Asked
  // with empty blocks, the rule cannot see what a node's text reads, so it
  // names every node codegen could freeze and possibly more. A frozen buffer
  // is one no other shares, so naming too many errs high.
  const frozen = !order ? new Set<string>() : frozenNodeIds(
    order.map((n) => ({ id: n.id, nodeType: n.data.nodeType, block: [''], ownsBuffer: true })),
    edges, frameInvariantNodeIds(nodes, edges))
  const aliasedTerminalId = (() => {
    if (outputs.length !== 1) return null
    const output = outputs[0]
    const p = output.data.properties as Record<string, unknown>
    if (outputForm(p) === 'ring' || outputForm(p) === 'corkscrew' || wantsSupersample(p) || renderScaleHalf(p) || usesPositions(p)) return null
    if (outputForm(p) === 'hub75') return null
    if (buildXYTable(w, h, p)) return null
    const source = terminalAliasSource((incomingByTarget.get(output.id) ?? []).find((e) => e.targetHandle === 'frame'), byId, edges)
    // A node drawn once keeps a buffer of its own. A show's patterns freeze
    // nothing, so their alias skips this.
    if (source && frozen.has(source)) return null
    return source
  })()

  const dims = { w, h }
  // A plain sketch shares scratch as a pattern does. The nodes after a show
  // engine compile as a separate pass whose order this does not model, so
  // theirs are charged one buffer each, which errs high. What feeds another
  // sink of a plain sketch, such as a Frame Stream, is drawn beside the rest
  // and is counted with it.
  const emitted = order ? new Set([...reachable, ...order.map((n) => n.id)]) : reachable
  const root = graphAllocations(nodes, edges, emitted, dims, aliasedTerminalId, order, frozen)
  const patterns = groups ? collectionAllocations(nodes, edges, reachable, groups, dims) : null
  const frameBufferBytes = root.frameBufferBytes + (patterns?.frameBufferBytes ?? 0)
  const fieldBufferBytes = root.fieldBufferBytes + (patterns?.fieldBufferBytes ?? 0)
  let statefulBytes = root.statefulBytes + (patterns?.statefulBytes ?? 0)
  const feedbackBytes = root.feedbackBytes + (patterns?.feedbackBytes ?? 0)
  // Each rail keeps its own float history, so the per-LED figure is per rail
  // LED: `stereoVuTotalLeds` is both rails and the constant is one float.
  statefulBytes += stereoVuMeters.reduce((sum, meter) =>
    sum + STEREO_VU_STATE_BYTES
      + stereoVuTotalLeds(meter.data.properties as Record<string, unknown>) * STEREO_VU_HISTORY_BYTES_PER_RAIL_LED, 0)

  // Palette globals. Codegen declares one shared `paldef_<name>` per distinct
  // named palette a sketch references, plus one `pal_<id>` per palette-building
  // node — resolved the same way cppGenerator's `paletteExpr` does, reading the
  // palette-typed input ports from NODE_LIBRARY rather than restating which
  // nodes consume one. Errs toward over-counting if an emit case declares a
  // palette port it never samples, which is the safe direction for a budget.
  const namedPalettes = new Set([...root.namedPalettes, ...(patterns?.namedPalettes ?? [])])
  const builderPalettes = root.builderPalettes + (patterns?.builderPalettes ?? 0)
  const paletteBytes = (namedPalettes.size + builderPalettes) * PALETTE_BYTES

  // Displays are sinks, so they are not in `reachable` and never will be —
  // they are walked *from*, not to. Count them over the whole graph instead.
  const displayBytes = displayRamBytes(nodes, displayDocuments)

  const radioBytes = boardLinkRadioBytes(nodes)
  const webRemoteBytes = nodes.reduce((sum, node) => (
    node.data.nodeType === WEB_REMOTE_NODE_TYPE
      // A show or player stores no live values.
      ? sum + webRemoteRamBytes(node.data.properties, new Set(order === null ? [] : (incomingByTarget.get(node.id) ?? []).map((edge) => edge.targetHandle ?? '')))
      : sum), 0)

  // A show or player composes in a canvas of its own, which render resolution
  // sizes apart from the LEDs. FastLED never sends it, but it stays internal.
  const scaledOutput = outputs.length === 1 && [wantsSupersample, renderScaleHalf].some((asks) => asks(outputs[0].data.properties as Record<string, unknown>))
  if (scaledOutput && order === null) statefulBytes += w * h * 3

  const ledsArrayBytes = ledCount * 3
  const usesPsram = controllerSettings(nodes).usePsram
  if (!usesPsram) statefulBytes += feedbackBytes
  const psramBytes = usesPsram ? frameBufferBytes + fieldBufferBytes + feedbackBytes : 0
  const internalBytes = ledsArrayBytes + statefulBytes + paletteBytes + displayBytes + radioBytes + webRemoteBytes
    + (usesPsram ? 0 : frameBufferBytes + fieldBufferBytes)

  return { ledCount, ledsArrayBytes, frameBufferBytes, fieldBufferBytes, statefulBytes, paletteBytes, displayBytes, radioBytes, webRemoteBytes, usesPsram, internalBytes, psramBytes }
}

/**
 * The heap the ESP32 Wi-Fi driver takes once ESP-NOW starts it: Espressif's
 * default configuration (ESP-IDF's "Wi-Fi Buffer Usage": ten static RX
 * buffers of 1.6 KB, the dynamic RX and TX buffers, the management queues and
 * the driver's own state), which Arduino-core measurements put at a 40-50 KB
 * fall in free heap on `WiFi.mode(WIFI_STA)`. The top of that range, because a
 * budget errs high. The figure awaits the board-link bench row
 * (docs/plans/bench-backlog.md), which records what a linked render board really pays; replace
 * it with that measurement. See docs/design/multi-board.md#board-links, "Limits".
 */
export const BOARD_LINK_WIFI_DRIVER_RAM_BYTES = 50 * 1024

/**
 * What a board partition pays for its board link's radio, or an ESP-NOW Input's. A board already on
 * Wi-Fi (an Art-Net, NTP, Web Remote or clock-sync user that is not on a
 * cable) has the driver up anyway, so the link costs it nothing more; a board
 * on wired Ethernet alone, or on no network, starts the driver for the link.
 */
function boardLinkRadioBytes(nodes: readonly StudioNode[]): number {
  if (!nodes.some((node) => isBoardLinkNodeType(String(node.data.nodeType)) || node.data.nodeType === ESP_NOW_INPUT_NODE_TYPE)) return 0
  const onWifi = nodes.some(usesNetwork) && !wiredNetworkIn(nodes)
  return onWifi ? 0 : BOARD_LINK_WIFI_DRIVER_RAM_BYTES
}

/**
 * The "worth a heads-up" figure for a board whose exact profile declares no
 * design-allocation budget: a known chip's share of its own SRAM, else a flat
 * 40,000 bytes (`advisoryRamBudget`). Advisory only: only a selected board's
 * declared budget turns the estimate into a hard pre-build verdict. Null when
 * the board has a declared budget, which `findFirmwareRamBudgetIssue` judges.
 */
export function advisoryRamBudgetFor(nodes: StudioNode[], selectedFqbn = ''): AdvisoryRamBudget | null {
  const profile = selectedBoardProfile(nodes)
  if (profile?.internalRamBudgetBytes !== undefined) return null
  return advisoryRamBudget([selectedFqbn, ...(profile?.compatibleFqbns ?? [])].filter(Boolean))
}

/** "~2,048 bytes" below 10 KB, where kilobytes round a small chip's whole RAM away; "~38 KB" above. */
function ramAmount(bytes: number): string {
  return bytes < 10 * 1024 ? `~${Math.round(bytes).toLocaleString('en-US')} bytes` : `~${Math.round(bytes / 1024)} KB`
}

/** The advisory warning's sentence, or null when the estimate is within it. */
export function advisoryRamMessage(nodes: StudioNode[], selectedFqbn: string, internalBytes: number): string | null {
  const budget = advisoryRamBudgetFor(nodes, selectedFqbn)
  if (!budget || internalBytes <= budget.bytes) return null
  return budget.sram
    ? `LED and display allocations need ${ramAmount(internalBytes)} of internal RAM, and this board's ${budget.sram.chip} has ${ramAmount(budget.sram.bytes)} in all, which the core and the sketch share`
    : `LED and display allocations need ${ramAmount(internalBytes)} of internal RAM before other framework and network overhead, which is large for many boards`
}

/** Internal-only categories, kept separate so an over-budget verdict can tell
 * the user which part of the design is worth shrinking first. */
export function firmwareRamContributors(estimate: FirmwareRamEstimate): FirmwareRamContributor[] {
  const contributors: FirmwareRamContributor[] = [
    { label: 'display allocations', bytes: estimate.displayBytes },
    { label: 'physical LED array', bytes: estimate.ledsArrayBytes },
    { label: 'simulation state', bytes: estimate.statefulBytes },
    { label: 'palette tables', bytes: estimate.paletteBytes },
    { label: 'board link radio', bytes: estimate.radioBytes },
    { label: 'web remote', bytes: estimate.webRemoteBytes },
  ]
  if (!estimate.usesPsram) {
    contributors.push(
      { label: 'frame render buffers', bytes: estimate.frameBufferBytes },
      { label: 'field render buffers', bytes: estimate.fieldBufferBytes },
    )
  }
  return contributors.filter((contributor) => contributor.bytes > 0)
}

/** Static RAM an SD player sketch takes before any graph allocation: the core,
 *  the SD and audio libraries and the player's own state. It errs low:
 *  the collections that read no audio measure 37.0-40.0 KB above their graph
 *  estimate. `playerStaticRamCeiling` keeps enough back to absorb it. */
const SD_PLAYER_BASE_RAM_BYTES = 34_000

/** What live analysis of the playing track adds: the decoder tap's 20 KB block
 *  ring, its copies of the newest block and the detectors' own state. */
const SD_PLAYER_LIVE_AUDIO_RAM_BYTES = 28_000

/** Audio nodes that keep the last 32-band spectrum (float) and a few scalars. */
const SPECTRUM_HISTORY_NODE_TYPES = new Set(['BeatDetect', 'PercussionDetect', 'AudioFeatures'])
const SPECTRUM_HISTORY_BYTES = 136

const AUDIO_INPUT_NODE_TYPES = new Set(
  NODE_LIBRARY.filter((def) => def.inputs.some((input) => input.dataType === 'audio')).map((def) => def.type)
)

const CPP_SCALAR_BYTES: Record<string, number> = {
  bool: 1, uint8_t: 1, int8_t: 1, char: 1, byte: 1, uint16_t: 2, int16_t: 2,
  int: 4, long: 4, float: 4, uint32_t: 4, int32_t: 4, CRGB: 3, CHSV: 3,
}

/** The arrays a Code node's Global text declares, sized by a literal or a
 *  `#define`. Anything it cannot read counts as nothing. */
function codeGlobalArrayBytes(globalCode: string): number {
  const defines = new Map([...globalCode.matchAll(/^\s*#define\s+(\w+)\s+(\d+)\s*$/gm)].map((m) => [m[1], Number(m[2])]))
  let bytes = 0
  for (const match of globalCode.matchAll(/^(?:static\s+)?(\w+)\s+\w+((?:\[\w+\])+)\s*(?:=|;)/gm)) {
    const count = [...match[2].matchAll(/\[(\w+)\]/g)]
      .reduce((product, [, size]) => product * (defines.get(size) ?? (Number(size) || 0)), 1)
    bytes += count * (CPP_SCALAR_BYTES[match[1]] ?? 0)
  }
  return bytes
}

/**
 * The static RAM an SD Music Player or Performance show links with, or null
 * for any other sketch. `internalBytes` counts what the graph allocates and
 * is judged against a budget sized for a plain sketch. A player adds its own
 * libraries, and each audio pattern its own history, so a show inside that
 * budget could still fail at the linker. Bluetooth and radio players are left
 * out: they link other libraries, which this was not measured on.
 */
export function sdPlayerStaticRamBytes(
  graphNodes: StudioNode[],
  graphEdges: StudioEdge[],
  internalBytes: number,
  groups?: GroupRegistry,
): number | null {
  // A collection can sit inside a Group on the canvas, as in `estimateFirmwareRam`.
  const { nodes, edges } = groups && graphNodes.some((node) => node.data.nodeType === 'Group')
    ? expandGroups(graphNodes, graphEdges, groups)
    : { nodes: graphNodes, edges: graphEdges }
  const build = resolveBuildMode(nodes, edges)
  if (build.mode !== 'player' || !build.engine) return null
  if (build.engineKind === 'music-player' && musicPlayerSource(build.engine) !== 'SD Card') return null
  const collected = new Set(nodes
    .filter((node) => node.data.nodeType === 'PatternCollection'
      && edges.some((edge) => edge.source === node.id && edge.target === build.engine!.id))
    .flatMap((node) => (node.data.properties as Record<string, unknown>).patternIds)
    .filter((id): id is string => typeof id === 'string'))
  let patternBytes = 0
  let readsAudio = false
  for (const id of collected) {
    const definition = groups?.[id]
    if (!definition) continue
    // Nested groups are inlined, as in `collectionAllocations`.
    const group = expandGroups([...definition.nodes], [...definition.edges], groups!)
    const outputs = group.nodes.filter((node) => node.data.nodeType === 'GroupOutput').map((node) => node.id)
    const reachable = reachableFrom(outputs, group.edges)
    for (const node of group.nodes) {
      if (!reachable.has(node.id)) continue
      const type = node.data.nodeType
      if (AUDIO_INPUT_NODE_TYPES.has(type) && group.edges.some((edge) => edge.target === node.id && edge.targetHandle === 'audio')) {
        readsAudio = true
        if (SPECTRUM_HISTORY_NODE_TYPES.has(type)) patternBytes += SPECTRUM_HISTORY_BYTES
      }
      if (type === 'Code') {
        patternBytes += codeGlobalArrayBytes(String((node.data.properties as Record<string, unknown>).globalCode ?? ''))
      }
    }
  }
  return internalBytes + patternBytes + SD_PLAYER_BASE_RAM_BYTES + (readsAudio ? SD_PLAYER_LIVE_AUDIO_RAM_BYTES : 0)
}

/**
 * A hard internal-RAM verdict exists only when the exact selected board has a
 * declared allowance. Profiles without one deliberately retain the historical
 * flat warning: guessing a limit for an unknown/custom board would be worse
 * than asking its compiler for a measurement.
 */
export function findFirmwareRamBudgetIssue(
  nodes: StudioNode[],
  edges: StudioEdge[],
  displayDocuments?: DisplayDocumentRegistry,
  groups?: GroupRegistry,
): FirmwareRamBudgetIssue | null {
  const profile = selectedBoardProfile(nodes)
  const budgetBytes = profile?.internalRamBudgetBytes
  if (!profile || budgetBytes === undefined) return null
  const estimate = estimateFirmwareRam(nodes, edges, displayDocuments, groups)
  if (!estimate) return null
  const overBudget = estimate.internalBytes > budgetBytes
  const playerBytes = overBudget ? null : sdPlayerStaticRamBytes(nodes, edges, estimate.internalBytes, groups)
  const playerCeiling = playerBytes === null ? null : playerStaticRamCeiling(budgetBytes)
  if (!overBudget && (playerBytes === null || playerCeiling === null || playerBytes <= playerCeiling)) return null
  const largestContributor = firmwareRamContributors(estimate)
    .sort((a, b) => b.bytes - a.bytes)[0]
    ?? { label: 'graph allocations', bytes: estimate.internalBytes }
  const estimatedKb = Math.round(estimate.internalBytes / 1024)
  const budgetKb = Math.round(budgetBytes / 1024)
  const contributorKb = Math.round(largestContributor.bytes / 1024)
  const largest = `Largest contributor: ${largestContributor.label} (~${contributorKb} KB).`
  if (playerBytes !== null && playerCeiling !== null) {
    return {
      profile, estimate, budgetBytes: playerCeiling, largestContributor,
      message: `This show needs ~${Math.round(playerBytes / 1024)} KB of internal RAM with the player's own code, and ${profile.label} has room for ~${Math.round(playerCeiling / 1024)} KB. Take some patterns out of the Pattern Collection. ${largest}`,
    }
  }
  return {
    profile,
    estimate,
    budgetBytes,
    largestContributor,
    message: `Estimated internal RAM (~${estimatedKb} KB) exceeds ${profile.label}'s ~${budgetKb} KB design budget. ${largest}`,
  }
}
