/**
 * What a multi-board partition knows about a supply or contactor beyond its own
 * board: the other boards' loads on a supply, a mains switch on another board,
 * a coil driver on another board, a relay channel wired to two things
 * across boards, and a Web Remote wire no link carries. `boardPartition` records it against the
 * node it hands out, which keeps it out of the node's saved data. See
 * docs/design/multi-board.md.
 */
import type { MainsIssue } from './mainsBanks'

export interface SharedSupplyInfo {
  /** Full white of other boards' LEDs on this supply, in mW. */
  otherLedMw: number
  /** Plain LED strips other boards run from it, every channel full, in mA. */
  otherStripMa: number
  /** How many strips make up `otherStripMa`. */
  otherStrips: number
  /** The Power Switches and PWM Drivers on other boards carrying them. */
  otherStripCarriers: string[]
  /** Its `switchedBy` names a switch that is on another board, not missing. */
  switchElsewhere: boolean
  /**
   * In this board's view only because a relay or contactor here switches its
   * mains: it feeds nothing on this board, so it is never the supply a load
   * that names none falls back to.
   */
  switchedOnly: boolean
}

const shared = new WeakMap<object, SharedSupplyInfo>()

export function setSharedSupplyInfo(supply: object, info: SharedSupplyInfo): void {
  shared.set(supply, info)
}

export function sharedSupplyInfo(supply: object): SharedSupplyInfo | undefined {
  return shared.get(supply)
}

/** A supply nothing is yet recorded about. */
export function emptySharedSupplyInfo(): SharedSupplyInfo {
  return { otherLedMw: 0, otherStripMa: 0, otherStrips: 0, otherStripCarriers: [], switchElsewhere: false, switchedOnly: false }
}

/** The relay or Power Switch on another board that a contactor's coil is driven from. */
const coilDrivers = new WeakMap<object, object>()

export function setRemoteCoilDriver(contactor: object, driver: object): void {
  coilDrivers.set(contactor, driver)
}

export function remoteCoilDriver(contactor: object): object | undefined {
  return coilDrivers.get(contactor)
}

/** Cross-board channel conflicts, recorded against each involved board's Board node. */
const channelConflicts = new WeakMap<object, readonly MainsIssue[]>()

export function setRemoteChannelConflicts(board: object, issues: readonly MainsIssue[]): void {
  channelConflicts.set(board, issues)
}

export function remoteChannelConflicts(board: object): readonly MainsIssue[] {
  return channelConflicts.get(board) ?? []
}

const uncrossable = new WeakSet<object>()

/** Marks a node with a wire no board link carries, which its partition leaves out. */
export function setUncrossableWire(node: object): void {
  uncrossable.add(node)
}

export function hasUncrossableWire(node: object): boolean {
  return uncrossable.has(node)
}
