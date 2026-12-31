/*
 * What a node's firmware emitter can read and write while generateCpp builds
 * one sketch. Each category's emitters live in src/nodes/<category>/codegen.ts,
 * beside the same nodes' previews; generateCpp builds the sketch half of this
 * once, adds the per-node half for every node it emits, and dispatches by type.
 */
import type { StudioNode, StudioEdge } from '../state/graphStore'
import type { CaptureSwitch } from './audio/audioEngineCpp'
import type { DisplayDocumentRegistry } from '../state/displays/displayDocument'
import type { BakedCustomDisplayAsset } from '../state/displays/customDisplayResources'
import type { PhonePageArt, PhonePageDesign } from '../state/peripherals/phonePage/phonePageHtml'
import type { OutputRoute } from '../state/output/outputRouting'
import type { SwitchCpp } from './cppLiterals'
import type { ShapeMap } from './output/shapeMapCpp'
import type { LedHardware } from './output/ledHardwareCpp'
import type { Hub75Hardware } from './output/hub75Cpp'
import type { PlayerControlButtonEmit } from './player/playerControlsCpp'
import type { StereoVuEmit } from './audio/stereoVuMeterCpp'
import type { IrRemoteProjectNode } from './peripherals/irRemoteCpp'
import type { MidiDinReader } from './peripherals/midiDinCpp'
import type { SegmentDisplayEmit } from './displays/segmentDisplayCpp'
import type { InfoDisplayEmit } from './displays/infoDisplayCpp'
import type { TftDisplayEmit } from './displays/tftDisplayCpp'
import type { TftTouchEmit } from './displays/tftTouchCpp'
import type { BoardLinkPlan } from './peripherals/espNowLinkCpp'
import type { CustomDisplayLvglEmit } from './displays/customDisplayLvglCpp'
import type { CustomDisplayPanelEmit } from './displays/customDisplayPanelCpp'

/**
 * `externalAudio`: the host sketch already provides the audio-engine globals
 * (used when compiling a pattern subgraph into a controller that hosts the
 * engine), so FFTAnalyzer/BeatDetect reference them without re-emitting it.
 * `psramAllowed`: gate for the Board `usePsram` property — the upload UI
 * passes false when the selected board has no PSRAM support, so a stale
 * toggle can't emit ESP32-only allocation calls into an AVR/RP2040 sketch.
 * `aliasTerminalBuffer`: let the node feeding the single LED output render
 * straight into `leds` instead of into its own buffer that is then copied
 * over wholesale. On by default; a persistent terminal is never aliased. A
 * show's collected patterns alias too, since the show copies `leds` out
 * before the next pattern draws; its post-chain passes false, because it
 * reads the finished `leds`.
 * `displayDocuments`: the screen design a panel names (widgets, bounds,
 * theme) is not on the node — the node carries only its persisted ports and
 * physical/pin properties — so it has to be handed in, keyed by displayId, the
 * same way thumbnails are. `customDisplayAssets`: the finished per-widget PROGMEM
 * bytes, keyed by node id. Upload/export and capacity checks prepare these
 * through useCustomDisplayAssets before generating. Low-level callers may omit
 * them to preview an incomplete document. `phonePageArt`: the SVG text of the
 * pack images each Web Remote page design draws, by design id, from the same hook.
 */
export interface GenerateCppOptions {
  /** Internal pattern extraction retains complete helper blocks until host assembly. */
  deferPruning?: boolean
  externalAudio?: boolean
  nativeFastLedAudio?: boolean
  groupInputExprs?: Record<string, string>
  psramAllowed?: boolean
  aliasTerminalBuffer?: boolean
  bootLabel?: string
  displayDocuments?: DisplayDocumentRegistry
  customDisplayAssets?: Record<string, readonly BakedCustomDisplayAsset[]>
  phonePageArt?: Readonly<Record<string, PhonePageArt>>
}

/** One leading LED output run, with everything its setup and blit need. */
export interface OutputEmitConfig extends OutputRoute {
  safeId: string
  dataPin: number
  hardware: LedHardware
  xyTable: number[] | null
  /** Physical LEDs on this route: a panel's grid, or a chain's length. */
  ledTotal: number
  passIndex: number
  renderWidth: number
  renderHeight: number
  /** The ring, corkscrew or position map this route reads its render pass
   *  through, or null for a grid and a straight chain. */
  shape: ShapeMap | null
}

/** A set-once flag an emitter raises to pull a helper into the sketch. */
export interface Need { v: boolean }

/**
 * How a node uses its own buffer across frames.
 *
 * A buffer that `persists` carries pixels from one frame into the next, so it
 * must belong to that node alone: native multi-render keeps it per pass, and a
 * show keeps it per pattern. Every other buffer is written in full before it
 * is read each frame, so passes and collected patterns share one set.
 */
export interface BufferUse { persists?: boolean }

/** The sketch being generated: its graph, its hardware, and what emitters collect into it. */
export interface SketchEmitContext {
  nodes: StudioNode[]
  edges: StudioEdge[]
  opts: GenerateCppOptions
  bootTitle: string
  bootDevice: string
  incoming: Map<string, { srcId: string; srcPort: string }>
  nodeMap: Map<string, StudioNode>
  /** The output this one mirrors off the same pin, or null for a leader. */
  isMirrorOf: (node: StudioNode) => string | null
  multipleOutputs: boolean
  intProp: (val: unknown, def: number, min: number, max: number) => number
  nativeMultiRender: boolean
  width: number
  height: number
  /** A node's properties with scalar expressions resolved at render size. */
  props: (n: StudioNode) => Record<string, unknown>
  hw: LedHardware
  isHub75: boolean
  hub75Hw: Hub75Hardware | null
  xyTable: number[] | null
  ss: boolean
  /** Half-resolution render upscaled into the panel (matrix, single output). */
  rs: boolean
  /** Single output: its ring, corkscrew or position map, or null. */
  shape: ShapeMap | null
  physLeds: 'RING_LEDS' | 'CORKSCREW_LEDS' | 'POS_LEDS' | 'PANEL_LEDS' | 'NUM_LEDS'
  outputConfigs: OutputEmitConfig[]
  nativeFastLedAudio: boolean
  /** The sketch's audio source switch, when its engine hosts one. */
  audioSwitch: CaptureSwitch | null
  /** Whether `port` on this node (its `audio` input unless named) is fed by live audio. */
  hasExplicitAudioInput: (nodeId: string, port?: string) => boolean
  /** The node rendering straight into `leds`, once that node has emitted. */
  aliasedTerminalId: () => string | null
  floatExpr: (nodeId: string, portId: string, nodeProps: Record<string, unknown>, propKey: string, def: number) => string
  pressButton: (nodeId: string, port: string, repeat: boolean) => PlayerControlButtonEmit
  boolExpr: (nodeId: string, portId: string) => string
  colorExpr: (nodeId: string, portId: string, fallback?: string) => string
  fastledPalette: (name: string) => string
  paletteExpr: (nodeId: string, portId: string, nodeProps: Record<string, unknown>) => string
  stereoVuMeters: StereoVuEmit[]
  loopLines: string[]
  customDisplaySamples: string[]
  customDisplayPublication: string[]
  /** What a Web Remote's page shows, stored once the graph and the LED output have run. */
  phoneLivePublication: string[]
  pinSetupLines: Set<string>
  /** The statement that opens a part's I2C multiplexer channel, or null for a part on the controller's own bus. */
  i2cBusSelect: (node: StudioNode) => string | null
  irNodes: IrRemoteProjectNode[]
  /** The DIN-mode MIDI nodes the one jack reader serves, collected as each is emitted. */
  midiDinReaders: MidiDinReader[]
  setupLines: string[]
  globalLines: string[]
  needsMapFloat: boolean[]
  needsWorley: Need
  /** `_snoise2`, the preview's 2D simplex noise (helpers/simplexHelperCpp.ts). */
  needsSimplex: Need
  need3d: Need
  needsKelvin: Need
  needsT: Need
  needsShims: Need
  needsPhi: Need
  needsSdf: Need
  needsLattice: Need
  needsTruchet: Need
  needsTuring: Need
  needsSdVideo: Need
  needsFluid: Need
  needsFourier: Need
  needsSymmetry: Need
  /** `_atan2_16` from shared/integerPatterns.ts, the integer kernels' angle. */
  needsAtan16: Need
  /** `_latticeCellQ12`, the integer square/hex cell finder (shared/integerPatterns.ts). */
  needsLatticeQ: Need
  needsHueMix: Need
  /** `_hsv` and friends, the preview's colour wheel (helpers/hsvHelperCpp.ts). */
  needsHsv: Need
  needsWrapX: Need
  needsFrameSample: Need
  needsDisplayText: { number: boolean; dateTime: boolean }
  segmentDisplays: SegmentDisplayEmit[]
  infoDisplays: InfoDisplayEmit[]
  tftDisplays: TftDisplayEmit[]
  playerControlNodes: string[]
  ledLatchOutputs: string[]
  tftTouches: TftTouchEmit[]
  emitTelemetry: boolean
  customDisplays: CustomDisplayLvglEmit[]
  customDisplayPanels: CustomDisplayPanelEmit[]
  needsXyMap: Need
  frameBufs: Set<string>
  feedbackHistoryBufs: Map<string, number>
  customDisplayOwners: Set<string>
  /** The board link this partition takes part in, or null (see espNowLinkCpp.ts). */
  boardLink: BoardLinkPlan | null
  /** The page design a main-graph Web Remote serves, by its node id. */
  phoneDesign: (remoteId: string) => PhonePageDesign | undefined
}

/** The node being emitted and the helpers bound to it. */
export interface NodeEmitContext {
  node: StudioNode
  /** The node id made safe for a C++ identifier. */
  id: string
  /** Its properties, scalar expressions resolved. */
  p: Record<string, unknown>
  type: string
  /** Append one line to loop(). */
  ln: (line: string) => void
  /** This node's variable for an output port: `n_<id>_<port>`. */
  v: (port: string) => string
  /** A float input: the wire's expression, else the property's literal. */
  f: (port: string, pk: string, def: number) => string
  /** A switch property and its input of the same name: the wire's expression, else the setting. */
  sw: (key: string, def: boolean) => SwitchCpp
  /** A colour whose channels can each carry a wire. */
  channelColor: (port: string | null, dr: number, dg: number, db: number, keys?: readonly [string, string, string]) => string
  /** One channel of a linear A-to-B mix, rounded as the evaluator rounds it. */
  gradientChannel: (a: string, b: string, channel: string, t: string) => string
  /**
   * This node's own frame buffer, declared on first use. Pass `persists` when
   * the node reads last frame's pixels back out of it (a fade, an accumulate,
   * a partial write); every other buffer is scratch that a later render may
   * reuse. See BufferUse.
   */
  ownBuf: (use?: BufferUse) => string
  /** The buffer of the node feeding `port`, or null if unconnected. */
  srcBuf: (port: string) => string | null
  /** An LED output's blackout and dimming expressions. */
  outputRuntimeEmit: (target: StudioNode, array: string, count: string) => {
    id: string; array: string; count: string; enabledExpr: string | null; brightnessExpr: string | null
  }
  /** What a status panel draws about the LED output wired into it. */
  ledStatusEmit: (source: StudioNode | null | undefined) => {
    name: string; formLabel: string; ledCount: number; enabledExpr: string; brightnessExpr: string
  } | undefined
  /** A statement that seeds this node's buffer from a frame input, or black. */
  seedFrom: (port: string) => string
  /** This node's own float field buffer for an output port (`field` unless named). */
  ownField: (port?: string, use?: BufferUse) => string
  /** The field buffer of the node output feeding `port`, or null if unconnected. */
  srcField: (port: string) => string | null
}

export type EmitContext = SketchEmitContext & NodeEmitContext

/** One node type's firmware: appends its declarations and loop lines to the sketch. */
export type NodeEmitter = (ctx: EmitContext) => void
export type NodeEmitters = Record<string, NodeEmitter>
