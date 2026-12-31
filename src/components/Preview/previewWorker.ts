import type { StudioEdge, StudioNode } from '../../state/graphStore'
import type { Frame, GroupDef, GroupRegistry } from '../../state/graphEvaluator'
import { outputRoutes } from '../../state/output/outputRouting'
import { EVALUATOR_STORES } from './evaluatorStores'
import { playerPositionMs, usePlayerTransport, type PreviewPlayerCommand } from '../../state/player/playerTransport'
import { graphReadState, setGraphReader, type GraphReadState } from '../../state/graphReader'
import { applyWebRemoteSnapshot, snapshotWebRemotes, type WebRemoteSnapshot } from '../../state/peripherals/webRemoteRuntime'
import { PHONE_LIVE_OUTPUT } from '../../state/evaluator/phoneLive'
import type { AudioCapabilityKind } from '../../state/audio/audioCapabilities'
import { openGroupInputsFor } from '../../state/evaluator/openGroupInputs'
import { evaluatePreviewPasses, selectPreviewRoute, type PreviewRouteBuffers } from './previewEvaluation'
import { NO_DEVICE_ENTRY_RESETS, setDeviceEntryResets, type DeviceEntryResets } from '../../state/player/deviceEntryResets'

/*
 * The preview worker's protocol, and the handler the worker runs.
 *
 * The main thread keeps the clock and sends one request a frame: the tick,
 * and the graph's changes since the last request, by object identity. The
 * worker evaluates with the same `evaluatePreviewPasses` the main thread uses
 * and answers with packed frames. A frame crosses as a Float64Array of
 * r, g, b per pixel, so every value arrives exactly as the evaluator made it,
 * and its buffer is transferred, not copied. The main thread hands buffers
 * back with its next request. See docs/design/preview-worker.md.
 *
 * Live state goes with each request: the data of the stores an admitted
 * node reads (audio, the hardware-input widgets, MIDI, DMX, DDP, the player
 * transport), the Web Remote's controls, the test-signal switch and the
 * graphs' names. The worker writes
 * them into its own copies of those stores before the pass, so the nodes read
 * them exactly as they do on the main thread. The one write an admitted node
 * makes, a Music Player's or Performance Generator's press on the transport
 * (`dispatchControls`), is caught in the worker and sent back to be made on
 * the main thread.
 */

/** The stores the worker is sent each frame; every other store is blocked. */
export const LIVE_STATE_STORES: ReadonlySet<string> = new Set([
  'useAudioStore', 'useDecoderAudioStore', 'useUiStore',
  'useHardwareInputStore', 'useMidiStore', 'useDmxStore', 'useDdpStore',
  'usePlayerTransport',
])

/** For a store of which an admitted node reads only a little (the rest is the
 *  app's, and large), the fields sent. Every other live store is sent whole. */
export const LIVE_FIELDS: Readonly<Record<string, readonly string[]>> = {
  useUiStore: ['testSignal'],
}

/** What the worker is sent of the graph store, read through `graphReader.ts`:
 *  the graphs' names, which a show publishes for its patterns. The screen
 *  designs are a display panel's, and display panels stay on this thread. */
export const LIVE_GRAPH_FIELDS: readonly (keyof GraphReadState)[] = ['graphs']
const LIVE_GRAPH_KEY = 'graphReader'

/** What the Web Remotes' controls are set to. It lives in module maps, not a
 *  Zustand store (`webRemoteRuntime.ts`), so the gate test's spies cannot see
 *  it read; previewWorker.test.ts holds it. */
const LIVE_WEB_REMOTES_KEY = 'webRemotes'

/** Store actions an admitted node calls, which the worker catches and the
 *  main thread makes: only the transport's presses. */
export const CAUGHT_ACTIONS: readonly string[] = ['usePlayerTransport.dispatchControls']

/** Each live store's data, by store name. */
export type PreviewLiveState = Record<string, Record<string, unknown>>

const LIVE_STORES = EVALUATOR_STORES.filter(([name]) => LIVE_STATE_STORES.has(name))

/** Node types whose ports the loop reads on every frame, not only on a
 *  publish: Master Speed sets the next frame's clock, the VU feeds its rails. */
const EVERY_FRAME_OUTPUT_TYPES = new Set(['MasterSpeed', 'StereoVuMeter'])

export interface PackedFrame {
  w: number
  h: number
  data: Float64Array
}

/** A frame inside a node's published ports, marked so it can be unpacked. */
export interface PackedPortFrame extends PackedFrame {
  packedFrame: true
}

export interface PreviewWorkerRequest {
  /** The graph's node order and the nodes that changed, when it changed. */
  nodes?: { order: string[]; changed: StudioNode[] }
  edges?: StudioEdge[]
  /** The reachable groups, and the ones that changed, when any did. */
  groups?: { ids: string[]; changed: [string, GroupDef][] }
  trusted: boolean
  tick: number
  elapsedTick: number
  gridW: number
  gridH: number
  fullPass: boolean
  selectedRouteId: string
  streamOutputId: string | undefined
  live: PreviewLiveState
  /** For a group opened on the canvas, the source its audio inputs bind to. */
  openGroupAudioKind: AudioCapabilityKind | null
  /** Which collected patterns the firmware restarts, when the answer changed.
   *  Worked out on the main thread, which may load the code generator. */
  deviceEntryResets?: DeviceEntryResets
  /** Buffers of results the main thread has finished with. */
  returned: ArrayBuffer[]
}

export interface PreviewWorkerResponse {
  tick: number
  fullPass: boolean
  terminal: PackedFrame | null
  routed: [string, PackedFrame | null][]
  /** Whether a node fired a beat this pass. */
  sawBeat: boolean
  /** Every evaluated node's ports, on a full pass or a beat, frames packed. */
  outputs: [string, Record<string, unknown>][] | null
  /** The ports of Master Speed, the Stereo VU and every Web Remote with live
   *  items, on every pass. */
  liveOutputs: [string, Record<string, unknown>][]
  /** Presses this pass made on the player transport, for the main thread. */
  playerCommands: PreviewPlayerCommand[]
  /** Set when the pass threw. `fatal` when the worker cannot run this graph
   *  (it read a blocked store, or a value would not cross): the main thread
   *  then takes the preview back. */
  error?: string
  fatal?: boolean
}

/** Thrown in the worker by a store's `getState`, which holds nothing there. */
export const STORE_READ_ERROR = 'preview worker: store read'

const isFrame = (value: unknown): value is Frame =>
  Array.isArray(value) && Array.isArray(value[0]) && typeof (value[0] as unknown[])[0] === 'object'

export function packFrame(frame: Frame, take: (length: number) => Float64Array): PackedFrame {
  const h = frame.length
  const w = frame[0]?.length ?? 0
  const data = take(w * h * 3)
  let i = 0
  for (const row of frame) {
    for (const pixel of row) { data[i++] = pixel.r; data[i++] = pixel.g; data[i++] = pixel.b }
  }
  return { w, h, data }
}

/** Unpack into `reuse` when it is the right size, else into a new frame. */
export function unpackFrame(packed: PackedFrame, reuse: Frame | null): Frame {
  const { w, h, data } = packed
  const frame = reuse && reuse.length === h && (reuse[0]?.length ?? 0) === w
    ? reuse
    : Array.from({ length: h }, () => Array.from({ length: w }, () => ({ r: 0, g: 0, b: 0 })))
  let i = 0
  for (const row of frame) {
    for (const pixel of row) { pixel.r = data[i++]; pixel.g = data[i++]; pixel.b = data[i++] }
  }
  return frame
}

/**
 * A node's ports with any frame unpacked. With `reuse`, a port's frame is
 * unpacked into the one it had in the last answer, so a node preview costs a
 * copy per answer rather than a new frame: that frame is rewritten by the
 * next answer carrying the port, and previewStore copies what it keeps at
 * publish. Without it, each frame is one of its own.
 */
export function unpackPorts(ports: Record<string, unknown>, reuse?: Map<string, Frame>): Record<string, unknown> {
  let out: Record<string, unknown> | null = null
  for (const [port, value] of Object.entries(ports)) {
    if (!value || typeof value !== 'object' || !(value as Partial<PackedPortFrame>).packedFrame) continue
    out ??= { ...ports }
    const frame = unpackFrame(value as PackedPortFrame, reuse?.get(port) ?? null)
    reuse?.set(port, frame)
    out[port] = frame
  }
  return out ?? ports
}

/** The frames `unpackPorts` reuses, per node and port. */
export type PortFrameCache = Map<string, Map<string, Frame>>

/** Unpack one node's ports through `cache`, which keeps that node's frames. */
export function unpackNodePorts(cache: PortFrameCache, id: string, ports: Record<string, unknown>): Record<string, unknown> {
  let reuse = cache.get(id)
  if (!reuse) cache.set(id, (reuse = new Map()))
  return unpackPorts(ports, reuse)
}

/** Forget the frames of nodes an answer no longer carries (deleted ones). */
export function pruneNodePorts(cache: PortFrameCache, ids: ReadonlySet<string>): void {
  for (const id of cache.keys()) if (!ids.has(id)) cache.delete(id)
}

const isPlainObject = (value: unknown): value is Record<string, unknown> => {
  if (!value || typeof value !== 'object' || Array.isArray(value) || ArrayBuffer.isView(value)) return false
  const proto = Object.getPrototypeOf(value)
  return proto === Object.prototype || proto === null
}

const isData = (value: object): boolean =>
  Array.isArray(value) || ArrayBuffer.isView(value) || value instanceof Map || value instanceof Set || isPlainObject(value)

/** A record without what cannot cross a thread boundary: functions (a
 *  store's actions) and objects of a class (a media element). Maps, sets and
 *  typed arrays (a widget's pots, a DDP frame) cross as they are. */
export function plainData(record: object): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(record)) {
    if (typeof value === 'function') continue
    if (value && typeof value === 'object' && !isData(value)) continue
    out[key] = value
  }
  return out
}

/** What the worker is sent each frame, read from this thread's stores. */
export function snapshotLiveState(): PreviewLiveState {
  const live: PreviewLiveState = {}
  for (const [name, store] of LIVE_STORES) {
    const state = store.getState() as Record<string, unknown>
    const fields = LIVE_FIELDS[name]
    live[name] = fields ? Object.fromEntries(fields.map((field) => [field, state[field]])) : plainData(state)
  }
  // The local track's position is a clock function on this thread; the
  // worker gets its reading, and the show transport without its controls.
  const player = usePlayerTransport.getState()
  live.usePlayerTransport = {
    ...live.usePlayerTransport,
    posMs: playerPositionMs(player),
    transport: player.transport ? plainData(player.transport) : null,
  }
  live[LIVE_GRAPH_KEY] = { graphs: graphReadState().graphs }
  live[LIVE_WEB_REMOTES_KEY] = { remotes: snapshotWebRemotes() }
  return live
}

/** Write the live state where the evaluator reads it; returns how to put
 *  the graph reader back, since a test runs the handler on the main thread. */
function applyLiveState(live: PreviewLiveState): () => void {
  for (const [name, store] of LIVE_STORES) if (live[name]) store.setState(live[name])
  applyWebRemoteSnapshot((live[LIVE_WEB_REMOTES_KEY]?.remotes ?? new Map()) as WebRemoteSnapshot)
  const graphs = (live[LIVE_GRAPH_KEY]?.graphs ?? {}) as GraphReadState['graphs']
  const previous = setGraphReader(() => ({
    graphs,
    get displayDocuments(): GraphReadState['displayDocuments'] {
      throw new Error(`${STORE_READ_ERROR}: graph store displayDocuments`)
    },
  }))
  return () => { setGraphReader(previous) }
}

/** A node's ports ready to post: frames packed, live signals made plain. */
function postablePorts(ports: Record<string, unknown>, take: (length: number) => Float64Array): Record<string, unknown> {
  let out: Record<string, unknown> | null = null
  for (const [port, value] of Object.entries(ports)) {
    let next: unknown = value
    if (isFrame(value)) next = { ...packFrame(value, take), packedFrame: true } satisfies PackedPortFrame
    // An Audio node publishes its store's state, actions included.
    else if (isPlainObject(value) && Object.values(value).some((entry) => typeof entry === 'function')) next = plainData(value)
    if (next === value) continue
    out ??= { ...ports }
    out[port] = next
  }
  return out ?? ports
}

/** Every buffer a response carries, to transfer it and later hand it back. */
export function responseBuffers(response: PreviewWorkerResponse): ArrayBuffer[] {
  const buffers: ArrayBuffer[] = []
  const add = (packed: PackedFrame | null) => { if (packed) buffers.push(packed.data.buffer as ArrayBuffer) }
  add(response.terminal)
  for (const [, packed] of response.routed) add(packed)
  for (const [, ports] of [...(response.outputs ?? []), ...response.liveOutputs]) {
    for (const value of Object.values(ports)) {
      if (value && typeof value === 'object' && (value as Partial<PackedPortFrame>).packedFrame) add(value as PackedPortFrame)
    }
  }
  return buffers
}

/**
 * The worker's state and its answer to one request. Plain functions, so a
 * test runs the worker's exact path without a Worker.
 */
export function createPreviewWorkerHandler(): (request: PreviewWorkerRequest) => PreviewWorkerResponse {
  const nodeById = new Map<string, StudioNode>()
  // Kept as the same arrays until the graph changes: the evaluator caches its
  // hot set on their identity.
  let nodes: StudioNode[] = []
  let edges: StudioEdge[] = []
  const groupById = new Map<string, GroupDef>()
  let groups: GroupRegistry = {}
  const buffers: PreviewRouteBuffers = { selected: null, stream: null }
  // Sent only when it changes, so kept between requests.
  let entryResets: DeviceEntryResets = NO_DEVICE_ENTRY_RESETS
  const free = new Map<number, ArrayBuffer[]>()
  const take = (length: number): Float64Array => {
    const buffer = free.get(length)?.pop()
    return buffer ? new Float64Array(buffer) : new Float64Array(length)
  }

  return (request) => {
    for (const buffer of request.returned) {
      const length = buffer.byteLength / Float64Array.BYTES_PER_ELEMENT
      const list = free.get(length) ?? []
      if (list.length < 16) list.push(buffer)
      free.set(length, list)
    }
    if (request.nodes) {
      for (const node of request.nodes.changed) nodeById.set(node.id, node)
      const keep = new Set(request.nodes.order)
      for (const id of [...nodeById.keys()]) if (!keep.has(id)) nodeById.delete(id)
      nodes = request.nodes.order.map((id) => nodeById.get(id)!).filter(Boolean)
    }
    if (request.edges) edges = request.edges
    if (request.groups) {
      for (const [id, def] of request.groups.changed) groupById.set(id, def)
      const keep = new Set(request.groups.ids)
      for (const id of [...groupById.keys()]) if (!keep.has(id)) groupById.delete(id)
      groups = Object.fromEntries(groupById)
    }
    if (request.deviceEntryResets) entryResets = request.deviceEntryResets

    const playerCommands: PreviewPlayerCommand[] = []
    const base = { tick: request.tick, fullPass: request.fullPass, sawBeat: false, liveOutputs: [], playerCommands }
    // Presses are caught for the main thread rather than made here, where
    // nothing plays.
    const dispatch = usePlayerTransport.getState().dispatchControls
    usePlayerTransport.setState({ dispatchControls: (command) => { playerCommands.push(command) } })
    let restoreGraphReader = () => {}
    // Put back afterwards, since a test runs the handler on the main thread.
    const mainEntryResets = setDeviceEntryResets(entryResets)
    try {
      restoreGraphReader = applyLiveState(request.live)
      const routes = outputRoutes(nodes)
      const selectedRoute = selectPreviewRoute(routes, request.selectedRouteId)
      const result = evaluatePreviewPasses({
        nodes, edges, groups,
        trusted: request.trusted,
        groupInputs: request.openGroupAudioKind ? openGroupInputsFor(nodes, request.openGroupAudioKind) : undefined,
        tick: request.tick,
        elapsedTick: request.elapsedTick,
        gridW: request.gridW,
        gridH: request.gridH,
        fullPass: request.fullPass,
        streamOutputId: request.streamOutputId,
      }, selectedRoute, buffers)
      const routed: [string, PackedFrame | null][] = []
      for (const [id, frame] of result.routedByOutput) {
        if (id === selectedRoute?.id && frame) buffers.selected = frame
        if (id === request.streamOutputId && frame) buffers.stream = frame
        routed.push([id, frame ? packFrame(frame, take) : null])
      }
      // A beat publishes the node previews on the frame it lands, as the
      // main thread does, so they need this pass's ports too.
      const outputs = request.fullPass || result.sawBeat
        ? [...result.outputs].map(([id, ports]): [string, Record<string, unknown>] => [id, postablePorts(ports, take)])
        : null
      const liveOutputs: [string, Record<string, unknown>][] = []
      for (const [id, ports] of result.outputs) {
        const type = String(nodeById.get(id)?.data.nodeType ?? '')
        // Phone preview runs on the main thread, whatever the pass was for.
        if (EVERY_FRAME_OUTPUT_TYPES.has(type) || PHONE_LIVE_OUTPUT in ports) liveOutputs.push([id, postablePorts(ports, take)])
      }
      return {
        ...base,
        sawBeat: result.sawBeat,
        terminal: result.terminalFrame ? packFrame(result.terminalFrame, take) : null,
        routed,
        outputs,
        liveOutputs,
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      return { ...base, terminal: null, routed: [], outputs: null, error: message, fatal: message.startsWith(STORE_READ_ERROR) }
    } finally {
      usePlayerTransport.setState({ dispatchControls: dispatch })
      restoreGraphReader()
      setDeviceEntryResets(mainEntryResets)
    }
  }
}
