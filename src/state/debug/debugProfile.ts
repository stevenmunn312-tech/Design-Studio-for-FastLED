// What a Debug node knows about one kind of part: the usual faults, how to
// isolate the part, the low-voltage meter checks that tell the faults apart,
// and how to read the user's readings (docs/development/patterns/debug-node.md).
//
// Profiles are pure data and pure functions. Verdicts come from the readings
// the user supplies, so every finding is phrased as "based on your readings".

import type { StudioNode } from '../graphStore'
import type { DebugFields } from './debugProtocol'
import { boardLogicVolts, selectedPhysicalBoardProfile } from '../../build/boards/boardProfiles'
import { ROOT_BOARD_NODE_ID } from '../../build/hardware'
import { isPartPinRef } from '../../build/parts/partReferences'
import { i2cMultiplexerAddress, muxChannelPath } from '../peripherals/i2cMultiplexer'

/** How sure a finding is. `fault` only when a reading confirms the problem. */
export type DebugTone = 'ok' | 'suspect' | 'fault'

/** A property change that fixes a configuration fault in one click. */
export interface DebugRepair {
  label: string
  nodeId: string
  properties: Record<string, unknown>
}

export interface DebugFinding {
  id: string
  tone: DebugTone
  title: string
  detail: string
  repair?: DebugRepair
}

export interface CommonIssue {
  symptom: string
  cause: string
  fix: string
}

/**
 * One measurement the user makes and types in.
 *
 * `power: 'off'` steps (resistance, continuity) are shown with an "Unplug
 * power first" line by the node; `power: 'on'` steps are DC voltages on the
 * low-voltage side only. No step ever touches mains or the inside of a supply.
 */
export type MeterStep =
  | { id: string; title: string; how: string; kind: 'volts'; power: 'on'; expect: string }
  | { id: string; title: string; how: string; kind: 'ohms'; power: 'off'; expect: string }
  | { id: string; title: string; how: string; kind: 'yesno'; power: 'on' | 'off'; question: string }

/** What the user has entered: meter numbers, yes/no answers, and choices. */
export type MeterReadings = Readonly<Record<string, number | boolean | string | undefined>>

/** A node as far as profile choice reads it. */
export type DebugPart = Pick<StudioNode, 'id'> & { data: Pick<StudioNode['data'], 'nodeType' | 'properties'> }

/** The board facts a profile needs, resolved for the part's own board. */
export interface DebugContext {
  node: StudioNode
  props: Record<string, unknown>
  /** The Board node the part belongs to, when the project has one. */
  board?: StudioNode
  boardLabel: string
  /** GPIO logic level: 5 V on classic AVR, 3.3 V on everything else. */
  logicVolts: number
  /** The multiplexer channel the part is on, when the project can open it. */
  i2cChannel?: DebugI2cChannel
  /** The part's properties when the running probe sketch was built, which can
   *  differ from `props` once a repair or an edit has changed them. */
  testedProps?: Record<string, unknown>
}

/** One channel of one multiplexer: the multiplexer node, its address and the channel. */
export interface DebugI2cHop {
  mux: StudioNode
  muxAddress: number
  channel: number
}

/**
 * A part's multiplexer channel, and `way`: the channels opened before it,
 * outermost first, when its multiplexer is itself on another's channel.
 */
export interface DebugI2cChannel extends DebugI2cHop {
  way: DebugI2cHop[]
}

/**
 * A probe sketch whose generator is loaded only when a run starts
 * (`debugSketchSource` in debugRunStore.ts). A probe built from the project's
 * own code, or from the LED wiring test, needs the whole firmware generator,
 * which has no place in the startup bundle that draws the Debug node.
 */
export type DeferredSketch = () => Promise<string | null>

/**
 * A diagnostic sketch for the part: uploaded in place of the project, it
 * prints `FLS_DBG` lines (debugProtocol.ts) that the node reads live. The
 * sketch initialises only the board and this part, which isolates the part in
 * software as the checklist isolates it on the bench.
 */
export interface DebugProbe {
  /** The `probe=` name the sketch prints; lines with another name are ignored. */
  kind: string
  /** What the user does while it runs. */
  instruction: string
  /**
   * The sketch's source, or a function that generates it on demand; null when
   * the part has no usable pin to probe.
   */
  sketch: (ctx: DebugContext) => string | DeferredSketch | null
  /** Why this board cannot run the probe at all, or null when it can. */
  unavailable?: (ctx: DebugContext) => string | null
  /** Live values to show from the latest line. */
  readout: (fields: DebugFields) => { label: string; value: string }[]
  /** Questions about what the user sees, given the latest line. Answers are
   *  stored as `probe-<id>` in the node's readings. */
  questions?: (fields: DebugFields) => ProbeQuestion[]
  /**
   * Findings from the latest line, and the answers given. `fields` also holds
   * `max_<key>`: the highest value of each number since the run started.
   * Phrased as based on the test results.
   */
  interpret: (ctx: DebugContext, fields: DebugFields, answers?: MeterReadings) => DebugFinding[]
}

/** A question asked while a probe runs, such as "What colour is the strip?". */
export interface ProbeQuestion {
  id: string
  question: string
  choices: readonly { value: string; label: string }[]
}

export interface DebugProfile {
  /** Node types this profile covers. */
  nodeTypes: readonly string[]
  /** For a node type with more than one kind of module: whether this profile
   *  fits the part as configured. Absent means it always does. */
  applies?: (part: DebugPart) => boolean
  commonIssues: readonly CommonIssue[]
  /** Isolation checklist, in order. */
  isolation: (ctx: DebugContext) => string[]
  meterSteps: (ctx: DebugContext) => MeterStep[]
  /** What a healthy signal looks like on a scope or logic analyser. */
  scopeTips: readonly string[]
  /** Findings from the readings entered so far; empty until there are some. */
  interpret: (ctx: DebugContext, readings: MeterReadings) => DebugFinding[]
  /** A diagnostic sketch, for parts that have one. */
  probe?: DebugProbe
}

/** The board node a part belongs to: its `boardId`, else the primary board. */
function boardNodeFor(node: StudioNode, rootNodes: readonly StudioNode[]): StudioNode | undefined {
  const boardId = String((node.data.properties as Record<string, unknown>).boardId ?? '') || ROOT_BOARD_NODE_ID
  const boards = rootNodes.filter((entry) => entry.data.nodeType === 'Board')
  return boards.find((entry) => entry.id === boardId) ?? boards[0]
}

/** The channel the part is on, when it names one the project's sketch opens. */
function i2cChannelFor(node: StudioNode, rootNodes: readonly StudioNode[]): DebugI2cChannel | undefined {
  const hops = (muxChannelPath(rootNodes, node) ?? []).map((hop): DebugI2cHop | null => {
    const mux = rootNodes.find((entry) => entry.id === hop.muxId)
    const muxAddress = mux ? i2cMultiplexerAddress(mux.data.properties as Record<string, unknown>) : null
    return mux && muxAddress !== null ? { mux, muxAddress, channel: hop.channel } : null
  })
  const own = hops.at(-1)
  if (!own || hops.some((hop) => hop === null)) return undefined
  return { ...own, way: hops.slice(0, -1) as DebugI2cHop[] }
}

export function debugContextFor(node: StudioNode, rootNodes: readonly StudioNode[]): DebugContext {
  const board = boardNodeFor(node, rootNodes)
  const profile = board ? selectedPhysicalBoardProfile([board]) : undefined
  const i2cChannel = i2cChannelFor(node, rootNodes)
  return {
    node,
    props: node.data.properties as Record<string, unknown>,
    ...(board ? { board } : {}),
    boardLabel: profile?.label ?? 'your board',
    logicVolts: boardLogicVolts(profile),
    ...(i2cChannel ? { i2cChannel } : {}),
  }
}

// ── Reading helpers shared by profiles ──────────────────────────────────────

export function num(readings: MeterReadings, id: string): number | undefined {
  const value = readings[id]
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined
}

export function yes(readings: MeterReadings, id: string): boolean | undefined {
  const value = readings[id]
  return typeof value === 'boolean' ? value : undefined
}

/** Within `fraction` of `target` (default 15%). */
export function near(value: number, target: number, fraction = 0.15): boolean {
  return Math.abs(value - target) <= Math.max(0.1, target * fraction)
}

export function volts(value: number): string {
  return `${Number(value.toFixed(2))} V`
}

/** A pin by the number the project uses for it. */
export function pinLabel(pin: unknown): string {
  if (isPartPinRef(pin)) return `channel ${pin.pin} of the external chip it is wired to`
  const n = Number(pin)
  return Number.isFinite(n) && n >= 0 ? `pin ${n}` : 'its signal pin'
}
