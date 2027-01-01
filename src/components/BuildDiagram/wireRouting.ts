// Wire routes on the physical assembly diagram: controller lanes, the level
// shifter corridors, and the control pads the modules wire to.
import type { PhysicalBoardProfile } from '../../build/boards/boardProfiles'
import type { HardwareManifestItem } from '../../build/hardwareManifest'
import {
  type LevelShifterTerminalPoint,
  type LevelShifterGeometry,
  LEVEL_SHIFTER_X,
  levelShifterChipY,
  type ItemLayout,
  type ProviderLink,
  PROVIDER_CORRIDOR_X,
  PROVIDER_CORRIDOR_SPACING,
  padApproach,
  peripheralPadPoint,
  peripheralApproach,
  peripheralSignalEndPoint,
  peripheralLaneBase,
  PERIPHERAL_RENDER_H,
  PERIPHERAL_LANE_SPACING,
  outputHasDataExtender,
  outputIsSingleRow,
  OUTPUT_STRIP_CARD_HEIGHT,
  OUTPUT_CARD_HEIGHT,
} from './physicalDiagramLayout'
import {
  CONTROLLER_SLOT_X,
  type ControllerRender,
  type ControllerTerminalPoint,
  controllerConnectionPoint,
} from './controllerGeometry'
import type { PhysicalDiagramConnection } from './signalPresentation'

/**
 * Two descent bands share the gap between the controller and the level shifter, and
 * they must not overlap.
 *
 * Bus wires (mic, output data) all terminate above y~520, so they can hug the
 * board in 266..290 where the USB connector block is no obstacle. Control wires run all
 * the way down to the module lanes, so they need 296..328 — clear of that block
 * (ends x=291) and of the level-shifter input approach (starts x=390).
 */
const RIGHT_CONTROLLER_LANE_X = 266
// Keep the whole left fan outside the controller slot. Starting this at x=90
// put the first few vertical corridors inside the widest board artwork
// (which begins at x=74), so the render painted those wires out of sight.
const LEFT_CONTROLLER_LANE_X = CONTROLLER_SLOT_X - 8
const CONTROLLER_LANE_SPACING = 6

/** Room right of the last part-to-part corridor for its hover stroke. */
const PROVIDER_CORRIDOR_MARGIN = 14

/**
 * Expand the sheet to include every left-hand corridor and its hover stroke,
 * and to the right every corridor a part-to-part wire changes rows in.
 */
export function physicalDiagramFrame(leftLaneCount: number, providerCorridors = 0) {
  const x = Math.min(0, LEFT_CONTROLLER_LANE_X - Math.max(0, leftLaneCount - 1) * CONTROLLER_LANE_SPACING - 24)
  const right = providerCorridors > 0
    ? Math.max(1120, PROVIDER_CORRIDOR_X + ((providerCorridors - 1) * PROVIDER_CORRIDOR_SPACING) + PROVIDER_CORRIDOR_MARGIN)
    : 1120
  return { x, width: right - x }
}

/**
 * A left-rail pin has to get around the board to reach anything on the right,
 * and below is the only clear band — the wiring-plan callout fills the top-left
 * corner (x 30..302, y 28..96), leaving no room to cross above.
 *
 * How far below has to follow the board: this was a fixed 542, which is just
 * under the 426-tall DevKitC the diagram was built around. A shorter board left
 * every left-rail wire diving hundreds of units past its own bottom edge and
 * climbing back up — most visible on the 276-tall ESP-32D, where the mic sits
 * *above* the descent. Deriving the band from the render's own bottom keeps the
 * loop tight whatever board is selected, and clears the caption underneath it,
 * which the old fixed depth actually crossed on the DevKitC.
 */
const CONTROLLER_CAPTION_CLEARANCE = 40
const CONTROLLER_DETOUR_FALLBACK_Y = 542

export function controllerDetourBaseY(render: Pick<ControllerRender, 'y' | 'height'> | undefined) {
  return render ? render.y + render.height + CONTROLLER_CAPTION_CLEARANCE : CONTROLLER_DETOUR_FALLBACK_Y
}

/** Bottom edge of the wiring-plan callout, which owns the top-left corner. */
const WIRING_PLAN_CALLOUT_BOTTOM = 96
/** Room the lane fan needs before crossing above the board is worth doing. */
const CONTROLLER_TOP_BAND_MIN = 56
const CONTROLLER_TOP_BAND_INSET = 14

/**
 * Band above the board for left-rail wires whose target is also up there, or
 * `undefined` when the board reaches too close to the callout to fit one.
 *
 * A board that fills the column top to bottom (the DevKitC) leaves no gap, so
 * those wires still take the long way under it. A shorter board bottom-aligned
 * in the same column does leave a gap, and crossing it turns a loop around the
 * entire board into a short hop.
 */
export function controllerTopBandY(render: Pick<ControllerRender, 'y' | 'height'> | undefined) {
  if (!render) return undefined
  if (render.y - WIRING_PLAN_CALLOUT_BOTTOM < CONTROLLER_TOP_BAND_MIN) return undefined
  return WIRING_PLAN_CALLOUT_BOTTOM + CONTROLLER_TOP_BAND_INSET
}

export function routeFromController(
  point: ControllerTerminalPoint,
  targetX: number,
  targetY: number,
  rightSlot: number,
  leftSlot: number,
  leftLaneCount: number,
  detourBaseY: number,
  topBandY: number | undefined,
) {
  const rightLane = RIGHT_CONTROLLER_LANE_X + (rightSlot * CONTROLLER_LANE_SPACING)
  if (point.side === 'right') return `M${point.x} ${point.y}H${rightLane}V${targetY}H${targetX}`
  const laneSlot = leftSlot
  const leftLane = LEFT_CONTROLLER_LANE_X - (laneSlot * CONTROLLER_LANE_SPACING)
  // Cross above the board when there's a band for it and the target is up
  // there too; otherwise drop under the board as before. Deeper lanes sit
  // nearer the board on top so the fan stays nested either way.
  const overTheTop = topBandY !== undefined && targetY < topBandY + 40
  const bandY = overTheTop
    ? topBandY + ((leftLaneCount - 1 - laneSlot) * 7)
    : detourBaseY + (laneSlot * 7)
  return `M${point.x} ${point.y}H${leftLane}V${bandY}H${rightLane}V${targetY}H${targetX}`
}

/**
 * Level-shifter corridors, one per output.
 *
 * These used to be shared constants — every right-side Y pin dropped down the
 * same x=650 vertical and every right-side A pin came in via x=410 — so wires
 * for different outputs were drawn on top of each other rather than merely
 * close. Each output now owns its own corridor and detour lane.
 */
const LS_CORRIDOR_SPACING = 12
const LEVEL_SHIFTER_PIN_LEAD_OVERLAP = 4

/**
 * The main harness is intentionally painted behind component photographs, but
 * that also hides the last few units of a route where it meets a DIP leg. This
 * short overlaid lead restores only the physical pin connection on top of the
 * photograph without pulling the complete harness over the package body.
 */
export function levelShifterPinLeadPath(geometry: LevelShifterGeometry, point: LevelShifterTerminalPoint, chipY: number) {
  const x = point.x - LEVEL_SHIFTER_X
  const y = point.y - chipY
  const outsideImageX = point.side === 'left'
    ? geometry.render.x - LEVEL_SHIFTER_PIN_LEAD_OVERLAP
    : geometry.render.x + geometry.render.width + LEVEL_SHIFTER_PIN_LEAD_OVERLAP
  return `M${x} ${y}H${outsideImageX}`
}

/** Between the controller-side input approach and the chip body (starts x=453). */
function levelShifterEntryX(geometry: LevelShifterGeometry, outputIndex: number) {
  return 402 + ((outputIndex % geometry.channels) * LS_CORRIDOR_SPACING)
}

/** Between the chip body (ends x=587) and the output corridors. */
function levelShifterWrapX(geometry: LevelShifterGeometry, outputIndex: number) {
  return 591 + ((outputIndex % geometry.channels) * 9)
}

/**
 * Between the chip and the LED panels, one corridor per LED line.
 *
 * The panels start at x=820 with each output's 330 ohm resistor 62 units left
 * of that and its "330Ω" label left of the resistor, so every corridor has to
 * stay left of x=718 or it runs through the resistors and labels of the
 * outputs below it. At 13 units apart that is room for eight; a ninth used to
 * start inside the label column and a twelfth past its own resistor, so the
 * wire doubled back to reach it. Past eight the corridors close up to share
 * the room evenly.
 */
const LS_OUTPUT_CORRIDOR_X = 626
export const LS_OUTPUT_CORRIDOR_MAX_X = 718
const LS_OUTPUT_CORRIDOR_SPACING = 13

export function levelShifterOutputX(outputIndex: number, outputCount = outputIndex + 1) {
  const room = LS_OUTPUT_CORRIDOR_MAX_X - LS_OUTPUT_CORRIDOR_X
  const spacing = Math.min(LS_OUTPUT_CORRIDOR_SPACING, room / Math.max(1, outputCount - 1))
  return LS_OUTPUT_CORRIDOR_X + (outputIndex * spacing)
}

/** Lane below each chip, used by whichever side has to wrap around it. */
function levelShifterDetourY(geometry: LevelShifterGeometry, outputIndex: number) {
  return levelShifterChipY(geometry, outputIndex) + geometry.frameHeight + 18 + ((outputIndex % geometry.channels) * 13)
}

export function routeToLevelShifterInput(geometry: LevelShifterGeometry, outputIndex: number, point: LevelShifterTerminalPoint) {
  if (point.side === 'left') return `M390 ${point.y}H${point.x}`
  // Leave the input approach vertically before wrapping under the chip. Travelling
  // right first can reuse the exact Y channel of a previous channel's output
  // (Y2 and A3 are level on this DIP), drawing two different wires on top of
  // each other between the entry corridors.
  return `M390 ${point.y}V${levelShifterDetourY(geometry, outputIndex)}H${levelShifterWrapX(geometry, outputIndex)}V${point.y}H${point.x}`
}

export function routeFromLevelShifterOutput(
  geometry: LevelShifterGeometry,
  outputIndex: number,
  point: LevelShifterTerminalPoint,
  targetX: number,
  targetY: number,
  outputCount = outputIndex + 1,
) {
  const corridorX = levelShifterOutputX(outputIndex, outputCount)
  if (point.side === 'right') return `M${point.x} ${point.y}H${corridorX}V${targetY}H${targetX}`
  return `M${point.x} ${point.y}H${levelShifterEntryX(geometry, outputIndex)}V${levelShifterDetourY(geometry, outputIndex)}H${corridorX}V${targetY}H${targetX}`
}

/**
 * Control signals leave the controller, drop to their own lane below the module
 * row, run across, and climb into their pad.
 *
 * Lanes are ordered by pad x, which makes the routing planar: a wire only ever
 * climbs at a point that deeper lanes have not yet reached, so no climb crosses
 * another lane's horizontal run.
 */
export function assignControlLanes(
  peripheralLayouts: ItemLayout[],
  connections: PhysicalDiagramConnection[],
) {
  const lanes = new Map<string, { index: number; y: number }>()
  const rows = new Map<number, Array<{ id: string; padX: number; rowTop: number }>>()
  // The lane base follows the row's own stub depth, so a row holding a module
  // with a channel-select stub starts its lanes below that deeper caption
  // rather than through it. `itemLayouts` sizes the row from the same rule.
  const rowItems = new Map<number, HardwareManifestItem[]>()
  peripheralLayouts.forEach((layout) => {
    rowItems.set(layout.y, [...(rowItems.get(layout.y) ?? []), layout.item])
    const own = connections.filter((connection) => connection.itemId === layout.item.id)
    own.forEach((connection, index) => {
      const entry = rows.get(layout.y) ?? []
      // Ordered by where the wire climbs, which is not always its pad's x.
      const climbX = peripheralApproach(layout, index)?.x ?? peripheralSignalEndPoint(layout, index).x
      entry.push({ id: connection.id, padX: climbX, rowTop: layout.y })
      rows.set(layout.y, entry)
    })
  })
  rows.forEach((entries, rowTop) => {
    const base = peripheralLaneBase(rowItems.get(rowTop) ?? [])
    entries
      .slice()
      .sort((a, b) => a.padX - b.padX)
      .forEach((entry, index) => {
        lanes.set(entry.id, {
          index,
          y: entry.rowTop + PERIPHERAL_RENDER_H + base + (index * PERIPHERAL_LANE_SPACING),
        })
      })
  })
  return lanes
}

/** One part-to-part wire, placed: its two ends and the lanes and corridor it runs in. */
export interface ProviderWirePlacement {
  consumerPad: { x: number; y: number }
  providerPad: { x: number; y: number }
  consumerApproach: { x: number; jogY: number } | null
  providerApproach: { x: number; jogY: number } | null
  consumerLaneY: number
  /** Equal to `consumerLaneY` when both parts are in one row. */
  providerLaneY: number
  /** The corridor the wire changes rows in, or null when it stays in one row. */
  corridorX: number | null
}

/**
 * Lanes for the wires between two parts (a part's line to a GPIO expander pin
 * or an ADC channel).
 *
 * They run below the row's control lanes, one lane each, so a wire's
 * horizontal run crosses no control wire; where it climbs to a pad it crosses
 * the control lanes that pass under that pad, and hops them (`withWireJumps`
 * in the diagram). Some crossing is topological: both ends are pads on the
 * bottom edge of a row, and a pad between them may be wired to the controller.
 *
 * A wire whose parts are in different rows takes a lane under each and joins
 * them through a corridor right of the last column. Corridors are ranked
 * nearest rows first, so a wire passing a row runs outside the wires that end
 * in it, then rightmost provider pad first, so the wires fanning into one
 * expander nest.
 *
 * Within a row the wires that stay in it come first, narrowest span on top so
 * they nest. Then the wires that leave upwards, inner corridor on top; then
 * those that leave downwards, outer corridor on top. In that order no two
 * part-to-part wires cross where they turn into the corridors: a wire's
 * vertical run only ever passes the ends of the lanes above or below it.
 */
export function assignProviderLanes(
  peripheralLayouts: ItemLayout[],
  connections: PhysicalDiagramConnection[],
  links: readonly ProviderLink[],
) {
  const layoutOf = new Map(peripheralLayouts.map((layout) => [layout.item.id, layout]))
  const rowItems = new Map<number, HardwareManifestItem[]>()
  const controlCount = new Map<number, number>()
  for (const layout of peripheralLayouts) {
    rowItems.set(layout.y, [...(rowItems.get(layout.y) ?? []), layout.item])
    controlCount.set(layout.y, (controlCount.get(layout.y) ?? 0)
      + connections.filter((connection) => connection.itemId === layout.item.id).length)
  }
  const placed = links.flatMap((link) => {
    const consumer = layoutOf.get(link.consumer.id)
    const provider = layoutOf.get(link.provider.id)
    if (!consumer || !provider) return []
    const consumerPad = peripheralPadPoint(consumer, link.consumerPad)
    const providerPad = peripheralPadPoint(provider, link.providerPad)
    const consumerApproach = padApproach(consumer, link.consumerPad)
    const providerApproach = padApproach(provider, link.providerPad)
    return [{
      link, consumer, provider, consumerPad, providerPad, consumerApproach, providerApproach,
      consumerX: consumerApproach?.x ?? consumerPad.x, providerX: providerApproach?.x ?? providerPad.x,
    }]
  })
  // A corridor for each wire that changes rows.
  const corridorOf = new Map(placed
    .filter((wire) => wire.consumer.y !== wire.provider.y)
    .sort((a, b) => Math.abs(a.consumer.y - a.provider.y) - Math.abs(b.consumer.y - b.provider.y) || b.providerX - a.providerX)
    .map((wire, index) => [wire.link.id, index] as const))
  // Each row's wires with their place in its lane order: group, then key.
  const rows = new Map<number, Array<{ id: string; group: number; key: number }>>()
  const request = (rowTop: number, id: string, group: number, key: number) =>
    rows.set(rowTop, [...(rows.get(rowTop) ?? []), { id, group, key }])
  for (const wire of placed) {
    const corridor = corridorOf.get(wire.link.id)
    if (corridor === undefined) {
      request(wire.consumer.y, wire.link.id, 0, Math.abs(wire.consumerX - wire.providerX))
      continue
    }
    // In its lower row a wire leaves upwards; in its upper row, downwards.
    for (const [rowTop, otherTop] of [[wire.consumer.y, wire.provider.y], [wire.provider.y, wire.consumer.y]]) {
      if (otherTop < rowTop) request(rowTop, wire.link.id, 1, corridor)
      else request(rowTop, wire.link.id, 2, -corridor)
    }
  }
  const laneY = new Map<string, number>()
  rows.forEach((entries, rowTop) => {
    const first = rowTop + PERIPHERAL_RENDER_H + peripheralLaneBase(rowItems.get(rowTop) ?? [])
      + ((controlCount.get(rowTop) ?? 0) * PERIPHERAL_LANE_SPACING)
    entries
      .slice()
      .sort((a, b) => a.group - b.group || a.key - b.key)
      .forEach((entry, index) => laneY.set(`${rowTop}:${entry.id}`, first + (index * PERIPHERAL_LANE_SPACING)))
  })
  const placements = new Map<string, ProviderWirePlacement>()
  for (const wire of placed) {
    const corridor = corridorOf.get(wire.link.id)
    placements.set(wire.link.id, {
      consumerPad: wire.consumerPad, providerPad: wire.providerPad,
      consumerApproach: wire.consumerApproach, providerApproach: wire.providerApproach,
      consumerLaneY: laneY.get(`${wire.consumer.y}:${wire.link.id}`) ?? wire.consumer.y,
      providerLaneY: laneY.get(`${wire.provider.y}:${wire.link.id}`) ?? wire.provider.y,
      corridorX: corridor === undefined ? null : PROVIDER_CORRIDOR_X + (corridor * PROVIDER_CORRIDOR_SPACING),
    })
  }
  return placements
}

/** The path of a part-to-part wire, from the part's pad to the provider's. */
export function routeProviderWire(wire: ProviderWirePlacement) {
  const leave = wire.consumerApproach
    ? `V${wire.consumerApproach.jogY}H${wire.consumerApproach.x}V${wire.consumerLaneY}`
    : `V${wire.consumerLaneY}`
  const across = wire.corridorX === null ? '' : `H${wire.corridorX}V${wire.providerLaneY}`
  const arrive = wire.providerApproach
    ? `H${wire.providerApproach.x}V${wire.providerApproach.jogY}H${wire.providerPad.x}V${wire.providerPad.y}`
    : `H${wire.providerPad.x}V${wire.providerPad.y}`
  return `M${wire.consumerPad.x} ${wire.consumerPad.y}${leave}${across}${arrive}`
}

/**
 * One controller-edge corridor per control wire, grouped by the rail the wire
 * actually leaves.
 *
 * The peripheral-lane index cannot double as this slot: it restarts on every
 * module row and, historically, wrapped after five. Left-side control wires
 * share the bus lane map, because both families descend on the same
 * `LEFT_CONTROLLER_LANE_X` fan and could otherwise interleave less than one
 * wire stroke apart.
 *
 * Right-side control wires share the same right-hand descent as the bus
 * family and are ranked *after* every bus wire rather than interleaved with
 * them by pin height, which is what the shared map used to do. Two rules
 * decide the offset and both are physical. Past the bus wires, because two
 * wires on one vertical is the thing this slot exists to prevent. And never
 * nearer than `CONTROL_CORRIDOR_MIN_SLOT`, because a bus wire stops above
 * y~520 while a control wire carries on down to the module lanes, straight
 * through the USB block that ends at x=291 — the clearance the 296..328 band
 * was named for. Under the old interleaving a right-rail control pin sitting
 * above every output pin took slot 0 and descended through both.
 */
const CONTROL_CORRIDOR_MIN_SLOT = 5

export function assignControlCorridors(
  peripheralLayouts: ItemLayout[],
  controllerConnections: PhysicalDiagramConnection[],
  boardProfile: PhysicalBoardProfile,
  leftLaneSlots: ReadonlyMap<string, number>,
  busCorridorCount: number,
) {
  const peripheralIds = new Set(peripheralLayouts.map((layout) => layout.item.id))
  const slots = new Map<string, number>()
  const rightward: Array<{ id: string; y: number }> = []
  controllerConnections.forEach((connection, index) => {
    if (!peripheralIds.has(connection.itemId)) return
    const point = controllerConnectionPoint(connection, index, controllerConnections.length, boardProfile)
    if (point.side === 'right') {
      rightward.push({ id: connection.id, y: point.y })
      return
    }
    const slot = leftLaneSlots.get(connection.id)
    if (slot !== undefined) slots.set(connection.id, slot)
  })
  const offset = Math.max(busCorridorCount, CONTROL_CORRIDOR_MIN_SLOT)
  // Deepest pin outermost, the same nesting rule the left fan follows.
  rightward
    .sort((a, b) => b.y - a.y)
    .forEach((entry, rank) => slots.set(entry.id, offset + rank))
  return slots
}

export function routeToControlPad(
  point: ControllerTerminalPoint,
  pad: { x: number; y: number },
  laneY: number,
  corridorSlot: number,
  /** Where to climb instead of the pad's own x; see `peripheralApproach`. */
  approach: { x: number; jogY: number } | null = null,
) {
  // Left-side pins exit past the board edge before dropping; the USB block
  // and the board render both sit between the header and the lanes.
  const corridorX = point.side === 'right'
    ? RIGHT_CONTROLLER_LANE_X + (corridorSlot * CONTROLLER_LANE_SPACING)
    : LEFT_CONTROLLER_LANE_X - (corridorSlot * CONTROLLER_LANE_SPACING)
  if (approach) {
    return `M${point.x} ${point.y}H${corridorX}V${laneY}H${approach.x}V${approach.jogY}H${pad.x}V${pad.y}`
  }
  return `M${point.x} ${point.y}H${corridorX}V${laneY}H${pad.x}V${pad.y}`
}

export function outputDataTerminalY(layout: ItemLayout) {
  // The card's own test, not the form alone: a positioned string is a strip
  // drawn full size, and the short card's DIN offset is its GND pad.
  const singleRow = outputIsSingleRow(layout.item)
  if (outputHasDataExtender(layout.item)) {
    const baseHeight = singleRow ? OUTPUT_STRIP_CARD_HEIGHT : OUTPUT_CARD_HEIGHT
    return layout.y + baseHeight + 59
  }
  return layout.y + (singleRow ? 34 : 66)
}

/** Where a clocked output's clock line lands on its card: the free row below the power pad. */
export function outputClockTerminalY(layout: ItemLayout) {
  return layout.y + (outputIsSingleRow(layout.item) ? 66 : 130)
}
