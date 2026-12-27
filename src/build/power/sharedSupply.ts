/**
 * What a multi-board partition knows about a supply beyond its own board:
 * the other boards' loads on it, and a mains switch on another board.
 * `boardPartition` records it against the supply node it hands out, which keeps
 * it out of the node's saved data. See docs/design/multi-board.md.
 */
export interface SharedSupplyInfo {
  /** Full white of other boards' LEDs on this supply, in mW. */
  otherLedMw: number
  /** Plain LED strips other boards run from it, every channel full, in mA. */
  otherStripMa: number
  /** Its `switchedBy` names a switch that is on another board, not missing. */
  switchElsewhere: boolean
}

const shared = new WeakMap<object, SharedSupplyInfo>()

export function setSharedSupplyInfo(supply: object, info: SharedSupplyInfo): void {
  shared.set(supply, info)
}

export function sharedSupplyInfo(supply: object): SharedSupplyInfo | undefined {
  return shared.get(supply)
}
