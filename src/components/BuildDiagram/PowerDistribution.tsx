// The power section of the physical assembly diagram: supply, main fuse,
// fuse block and the feed harness to each LED output.
import { injectionLocation, type SupplyRecommendation, type ElectricalPlanSummary } from '../../build/power/electricalPlan'
import { type FuseBlockCircuitCount, fuseBlockAllocations } from '../../build/power/powerDistribution'
import { injectionCapacitorFor, railNetLabel } from '../../build/power/ledRail'
import { formatAmps as formatMainsAmps } from '../../build/power/mainsBanks'
import { partById, partRenderSrc } from '../../build/parts/partCatalogue'
import { partOptionFor } from '../../build/parts/partOptions'
import { POWER_SUPPLY_NODE_TYPE } from '../../state/peripherals/powerSupply'
import psuRender from '../../assets/components/5v-psu-terminals.webp'
import capacitorRender from '../../assets/components/panasonic-eeufr0j102b-1000uf.webp'
import capacitor25vRender from '../../assets/components/panasonic-eeufr1e102-1000uf-25v.webp'
import fuseBlock2Render from '../../assets/components/fuse-block-2-circuit.webp'
import fuseBlock4Render from '../../assets/components/fuse-block-4-circuit.webp'
import fuseBlock6Render from '../../assets/components/fuse-block-6-circuit.webp'
import fuseBlock8Render from '../../assets/components/fuse-block-8-circuit.webp'
import fuseBlock10Render from '../../assets/components/fuse-block-10-circuit.webp'
import fuseBlock12Render from '../../assets/components/fuse-block-12-circuit.webp'
import styles from './BuildDiagramWorkspace.module.css'
import { NetStub } from './netStubs'
import { HoverWire } from './wireHover'
import { withWireJumps } from './wireJumps'
import {
  FUSE_BLOCK_START_X,
  FUSE_BLOCK_CELL_WIDTH,
  POWER_FEED_PAIR_GAP,
  type PowerZoneBand,
  powerDistributionSectionLayout,
  fuseColumnSplit,
  fuseSlotForFeed,
  fuseBlockPoints,
  feedIndexForFuseSlot,
  groundCombLaneY,
  FUSE_BLOCK_CELL_HEIGHT,
  FUSE_BLOCK_ROTATION,
  POWER_BRANCH_ROW_SPACING,
  feedCombLaneY,
} from './physicalDiagramLayout'
import { formatAmps } from './signalPresentation'

const FUSE_BLOCK_RENDERS: Record<FuseBlockCircuitCount, string> = {
  2: fuseBlock2Render,
  4: fuseBlock4Render,
  6: fuseBlock6Render,
  8: fuseBlock8Render,
  10: fuseBlock10Render,
  12: fuseBlock12Render,
}

/**
 * Feed-lane harness for one PSU zone.
 *
 * Every branch runs down and to the right into its own vertical lane, and the
 * lanes are ordered right to left as the destination row gets deeper. A lane
 * drop therefore always happens to the left of every shallower row's run, so
 * the fan-out never crosses itself. Each pair keeps its ground immediately
 * left of its positive for the same reason: the ground lands 32px lower, so it
 * has to pass the positive row on the outside.
 */
const LANE_BAND_RIGHT = 742
const LANE_BAND_LEFT = FUSE_BLOCK_START_X + FUSE_BLOCK_CELL_WIDTH + 28
const LANE_MAX_PITCH = 24
const LANE_MIN_PITCH = 7
/** Rails the left-column feeds drop down, outside the block and inside the PSU. */
const LEFT_RAIL_X = FUSE_BLOCK_START_X - 16
const LEFT_RAIL_STEP = 10
const LEFT_RAIL_MIN_X = 230
/**
 * PSU trunk risers, kept left of every branch rail. The ground riser is the
 * outer one so the two trunks never cross each other on their way in.
 */
const PSU_POSITIVE_TRUNK_X = 212
/** Main fuse on the short run between the PSU terminal and the positive riser. */
const MAIN_FUSE_X = 180
const PSU_GROUND_TRUNK_X = 196
const RAIL_STUB_POSITIVE_X = 760
const RAIL_STUB_GROUND_X = 780
const RAIL_STUB_Y = 96
const SUPPLY_RENDER_X = 42
const SUPPLY_RENDER_WIDTH = 123
const SUPPLY_RENDER_HEIGHT = 220

function cataloguedTerminalPoint(supply: SupplyRecommendation, psuY: number, index: number) {
  if (!supply.converter) return undefined
  const part = partById(supply.converter.partId)
  return renderPoint(part?.render, part?.powerConverter?.terminalPositions?.[index], psuY)
}

/** A point given as a ratio of a part's render, once the render is fitted into the supply cell. */
function renderPoint(render: { widthPx: number; heightPx: number } | undefined, position: [number, number] | undefined, psuY: number) {
  if (!position || !render) return undefined
  const scale = Math.min(SUPPLY_RENDER_WIDTH / render.widthPx, SUPPLY_RENDER_HEIGHT / render.heightPx)
  const width = render.widthPx * scale
  const height = render.heightPx * scale
  const x = SUPPLY_RENDER_X + ((SUPPLY_RENDER_WIDTH - width) / 2) + (position[0] * width)
  const y = psuY + ((SUPPLY_RENDER_HEIGHT - height) / 2) + (position[1] * height)
  return { x, y }
}

/**
 * Panasonic EEUFR0J102B render, cropped to its own alpha bounds. The part is
 * drawn from the side with both leads out the left, positive above the striped
 * negative, so the leads sit straight on the two feed wires.
 */
const CAPACITOR_ASPECT = 1382 / 504
const CAPACITOR_POSITIVE_LEAD_RATIO = 142 / 504
const CAPACITOR_NEGATIVE_LEAD_RATIO = 361 / 504
const CAPACITOR_HEIGHT = Math.round(POWER_FEED_PAIR_GAP / (CAPACITOR_NEGATIVE_LEAD_RATIO - CAPACITOR_POSITIVE_LEAD_RATIO))
const CAPACITOR_WIDTH = Math.round(CAPACITOR_HEIGHT * CAPACITOR_ASPECT)
/**
 * The feed run ends on the LED panel terminals and the capacitor's own leads
 * pick up from there, so the part reads as bridging the pair at the injection
 * point rather than sitting in series with it.
 */
const FEED_RUN_END = 900
const LED_TERMINAL_X = FEED_RUN_END - 16
const CAPACITOR_X = FEED_RUN_END - 2
const FEED_LABEL_X = 748
const FEED_LABEL_MAX_WIDTH = 344
const APPROX_WIRE_LABEL_CHARACTER_WIDTH = 6.6

/**
 * The catalogue supply a zone's own supply names, with its screws placed on
 * its render: null for the user's own supply, which keeps the generic drawing.
 */
function catalogueSupplyTerminals(supply: SupplyRecommendation, psuY: number) {
  const partId = supply.converter ? undefined : supply.ownedSupply?.partId
  const part = partId ? partById(partId) : undefined
  const spec = part?.powerSupply
  if (!part || !spec) return null
  const at = (index: number) => renderPoint(part.render, spec.terminalPositions?.[index], psuY)
  const outputPositive = at(spec.terminals.lastIndexOf('+V'))
  const outputGround = at(spec.terminals.lastIndexOf('-V'))
  const mains = MAINS_TERMINALS.map((name) => ({ name, point: at(spec.terminals.indexOf(name)) }))
  if (!outputPositive || !outputGround) return null
  return {
    partId: part.partId,
    label: partOptionFor(POWER_SUPPLY_NODE_TYPE, part.partId)?.label ?? part.label,
    spec,
    outputPositive,
    outputGround,
    mains: mains.flatMap(({ name, point }) => point ? [{ name, point }] : []),
  }
}

/**
 * The generic 5 V supply is drawn from its terminal side (560 x 1000 render,
 * fitted to the 123 x 220 cell): +V, +V, -V, -V, PE, N, L top to bottom. Its
 * dots sit on the lower +V and upper -V screws.
 *
 * Terminal centres measured from the SD-100 render after it is fitted into
 * the same 123 x 220 cell as the generic 5 V supply. The seven screws run
 * left-to-right as input +, input -, FG, -V, -V, +V, +V.
 */
function supplyTerminalPoints(supply: SupplyRecommendation, psuY: number) {
  const catalogueSupply = catalogueSupplyTerminals(supply, psuY)
  if (catalogueSupply) return { outputPositive: catalogueSupply.outputPositive, outputGround: catalogueSupply.outputGround }
  if (!supply.converter) {
    return {
      outputPositive: { x: 153, y: psuY + 64 },
      outputGround: { x: 153, y: psuY + 87 },
    }
  }
  // The pack board is already drawn on the battery assembly. This zone only
  // picks up its regulated output, so the dots stay clear of the empty cell.
  if (supply.converter.integrated) {
    return {
      outputPositive: { x: 96, y: psuY + 48 },
      outputGround: { x: 148, y: psuY + 48 },
    }
  }
  const screwY = psuY + 207
  const terminals = supply.converter.terminals
  const lastPositiveIndex = terminals.map((terminal) => terminal.includes('+')).lastIndexOf(true)
  const lastNegativeIndex = terminals.map((terminal) => terminal.includes('-')).lastIndexOf(true)
  const catalogued = {
    inputPositive: cataloguedTerminalPoint(supply, psuY, 0),
    inputGround: cataloguedTerminalPoint(supply, psuY, 1),
    outputPositive: cataloguedTerminalPoint(supply, psuY, lastPositiveIndex),
    outputGround: cataloguedTerminalPoint(supply, psuY, lastNegativeIndex),
  }
  if (catalogued.inputPositive && catalogued.inputGround && catalogued.outputPositive && catalogued.outputGround) {
    return {
      inputPositive: supply.converter.integrated ? undefined : catalogued.inputPositive,
      inputGround: supply.converter.integrated ? undefined : catalogued.inputGround,
      outputPositive: catalogued.outputPositive,
      outputGround: catalogued.outputGround,
    }
  }
  const frameIndex = terminals.findIndex((terminal) => terminal === 'FG' || terminal === 'PE')
  if (terminals.length <= 4) {
    return {
      inputPositive: supply.converter.integrated ? undefined : { x: 62, y: screwY },
      inputGround: supply.converter.integrated ? undefined : { x: 82, y: screwY },
      // Four-terminal converters declare physical left-to-right order as
      // IN+, IN-, OUT+, OUT-. Keep output polarity on those exact pads.
      outputPositive: { x: 108, y: screwY },
      outputGround: { x: 132, y: screwY },
    }
  }
  return {
    inputPositive: { x: 62, y: screwY },
    inputGround: { x: 73, y: screwY },
    frameGround: frameIndex >= 0 ? { x: 83, y: screwY } : undefined,
    outputGround: { x: 105, y: screwY },
    outputPositive: { x: 127, y: screwY },
  }
}

/**
 * "SWITCHED BY BANK A CONTACTOR" for a supply in a switched bank, from the AC
 * plan, with its currents on hover; undefined for a supply on a fixed feed.
 */
function switchedMainsFeed(plan: ElectricalPlanSummary, supply: SupplyRecommendation): { label: string; tip: string } | undefined {
  const nodeId = supply.ownedSupply?.itemId.replace(/^power-supply:/, '')
  if (!nodeId) return undefined
  for (const bank of plan.mains?.banks ?? []) {
    const figures = bank.supplies.find((candidate) => candidate.supplyId === nodeId)
    if (figures) {
      return {
        label: `SWITCHED BY ${bank.title.toUpperCase()}`,
        tip: `${bank.title} switches this supply's mains feed: ${formatMainsAmps(figures.steadyA)} at ${bank.mainsVac} V, ${formatMainsAmps(figures.inrushA)} peak at switch-on.`,
      }
    }
  }
  return undefined
}

/** The mains terminals of a catalogue supply, in the order they leave its block. */
const MAINS_TERMINALS = ['L', 'N', 'FG'] as const

/**
 * IEC mains colours (brown live, blue neutral, green earth), named in the
 * note. Each wire rises to its own level, the leftmost lowest, so none
 * crosses another, and ends at the sheet edge as the converter inputs do.
 */
const MAINS_WIRES: Record<(typeof MAINS_TERMINALS)[number], { className: string; end: string; rise: number }> = {
  L: { className: styles.mainsLiveWire, end: 'Mains live (L)', rise: 10 },
  N: { className: styles.mainsNeutralWire, end: 'Mains neutral (N)', rise: 20 },
  FG: { className: styles.mainsEarthWire, end: 'Protective earth (FG)', rise: 30 },
}
const MAINS_END_X = 26
/**
 * The note sits between the zone header and the first fuse block's caption,
 * right of the supply's trunk risers and left of the rail stubs.
 */
const MAINS_NOTE_X = 240
const MAINS_NOTE_Y = 90
const MAINS_NOTE_WIDTH = 500
const MAINS_NOTE_LINE = 12

/**
 * The mains side of an exact catalogue supply: L, N and FG leave its block up
 * and to the left, and a note beside it says what must be done before it is
 * first plugged in.
 */
function CatalogueSupplyMains({ supplyId, supply, switchedBy }: {
  supplyId: string
  supply: NonNullable<ReturnType<typeof catalogueSupplyTerminals>>
  /** Which switch feeds this supply's mains, with its figures on hover, when one does. */
  switchedBy?: { label: string; tip: string }
}) {
  const { spec } = supply
  const ranges = spec.inputRangesVac.map(([min, max]) => `${min}-${max}`).join(' / ')
  // The switch rides on the title line: one more line would run the note
  // into the fuse block's caption below it.
  const lines = [
    `MAINS SIDE · ${ranges} VAC${spec.inputRangeSwitch ? ' BY SWITCH' : ''}${switchedBy ? ` · ${switchedBy.label}` : ''}`,
    'Wire it unplugged: earth FG (green) first, then N (blue) and L (brown). Cover the terminals once live.',
    ...(spec.inputRangeSwitch ? ['Set the 115/230 VAC switch on its side to your mains before it is first plugged in.'] : []),
    `Set +V ADJ. to ${spec.outputV} V with a meter before connecting the LEDs (${spec.outputAdjustMinV}-${spec.outputAdjustMaxV} V).`,
  ]
  return <g data-catalogue-supply-mains={supplyId}>
    {supply.mains.map(({ name, point }) => {
      const wire = MAINS_WIRES[name]
      const levelY = point.y - wire.rise
      return <g key={name}>
        <HoverWire
          tip={`${wire.end} · terminal ${name}`}
          data-wire={`${supplyId}-mains-${name}`}
          d={`M${point.x} ${point.y}V${levelY}H${MAINS_END_X}`}
          className={wire.className}
        />
        <circle cx={MAINS_END_X} cy={levelY} r="4" fill="#fffdf4" className={wire.className}><title>{wire.end}</title></circle>
      </g>
    })}
    <g data-mains-note={supplyId} transform={`translate(${MAINS_NOTE_X} ${MAINS_NOTE_Y})`}>
      <rect data-sheet="note" width={MAINS_NOTE_WIDTH} height={8 + (lines.length * MAINS_NOTE_LINE)} rx="5" fill="#fff6ef" stroke="#c98a5a" strokeWidth="1.5" />
      {lines.map((line, index) => (
        <text key={line} x="8" y={14 + (index * MAINS_NOTE_LINE)} className={index === 0 ? styles.physicalSupplyNoteTitle : styles.physicalSupplyNote}>
          {line}
          {index === 0 && switchedBy && <title>{switchedBy.tip}</title>}
        </text>
      ))}
    </g>
  </g>
}

function laneGeometry(feedCount: number) {
  const pitch = Math.round(Math.min(
    LANE_MAX_PITCH,
    Math.max(LANE_MIN_PITCH, (LANE_BAND_RIGHT - LANE_BAND_LEFT) / Math.max(1, feedCount)),
  ))
  const pairGap = Math.max(3, Math.min(7, Math.round(pitch * 0.45)))
  return {
    positive: (index: number) => LANE_BAND_RIGHT - (index * pitch),
    ground: (index: number) => LANE_BAND_RIGHT - (index * pitch) - pairGap,
  }
}

function leftRailGeometry(leftColumnFeedCount: number) {
  const step = leftColumnFeedCount > 1
    ? Math.min(LEFT_RAIL_STEP, (LEFT_RAIL_X - LEFT_RAIL_MIN_X) / (leftColumnFeedCount - 1))
    : LEFT_RAIL_STEP
  return (rank: number) => Math.round(LEFT_RAIL_X - (rank * step))
}

/**
 * The bulk capacitor drawn on each feed: the part `injectionCapacitorFor`
 * names for the zone's rail, so the picture prints the voltage the plan asks
 * for. A rail with no reviewed part draws none.
 */
function zoneCapacitor(volts: number) {
  const capacitor = injectionCapacitorFor(volts)
  if (!capacitor) return undefined
  return {
    ...capacitor,
    render: capacitor.ratedVolts >= 25 ? capacitor25vRender : capacitorRender,
    renderId: capacitor.ratedVolts >= 25 ? 'panasonic-eeufr1e102-1000uf-25v' : 'panasonic-eeufr0j102b-1000uf',
  }
}

export function PowerDistributionSections({ plan, bands, shadowFilter }: {
  plan: ElectricalPlanSummary
  bands: PowerZoneBand[]
  /** `url(#…)` of the owning sheet's drop-shadow filter; ids are per sheet. */
  shadowFilter?: string
}) {
  const injections = plan.outputs.flatMap((output) => output.injections)
  const sections = (plan.totals?.supplies ?? []).map((supply, index) => {
    const assigned = injections.filter((injection) => injection.supplyId === supply.id)
    const sectionLayout = powerDistributionSectionLayout(assigned.length)
    return {
      supply,
      assigned,
      sectionY: bands[index]?.y ?? 0,
      sectionHeight: sectionLayout.sectionHeight,
      sectionLayout,
    }
  })
  return <g>
    {sections.map(({ supply, assigned, sectionY, sectionHeight, sectionLayout }, supplyIndex) => {
      const blocks = fuseBlockAllocations(assigned.length).map((allocation, blockIndex) => ({
        ...allocation,
        blockIndex,
        x: FUSE_BLOCK_START_X,
        y: sectionLayout.blockTops[blockIndex] ?? sectionLayout.fuseBlockY,
      }))
      const lanes = laneGeometry(assigned.length)
      const leftColumnTotal = blocks.reduce((sum, block) => sum + fuseColumnSplit(block.assignedFeedCount).leftCount, 0)
      const leftRail = leftRailGeometry(leftColumnTotal)
      // Left-column feeds share one rail fan and one comb, ranked by feed order
      // so the deepest row takes the outermost rail and the lowest comb lane.
      const leftColumnRanks = new Map<string, number>()
      assigned.forEach((injection, index) => {
        const block = blocks.find((candidate) => index >= candidate.firstFeedIndex && index < candidate.firstFeedIndex + candidate.assignedFeedCount)
        if (!block) return
        if (fuseSlotForFeed(index - block.firstFeedIndex, block.assignedFeedCount, block.circuitCount).isRightColumn) return
        leftColumnRanks.set(injection.id, leftColumnRanks.size)
      })
      const terminals = supplyTerminalPoints(supply, sectionLayout.psuY)
      // An exact catalogue supply: its own render, its screws, and its mains side.
      const catalogueSupply = catalogueSupplyTerminals(supply, sectionLayout.psuY)
      const psuPositive = terminals.outputPositive
      const mainFuseText = supply.trunk.mainFuse.ratingMa ? formatAmps(supply.trunk.mainFuse.ratingMa) : 'RATED'
      const trunkWireText = supply.trunk.conductor ? `AWG ${supply.trunk.conductor.awg}` : 'WIRE TBD'
      const psuGround = terminals.outputGround
      // The zone's LED rail: +5V, or +12V for a WS2811 or WS2815 zone.
      const rail = railNetLabel(supply.voltage)
      const railKind = supply.voltage > 5.5 ? 'v12' as const : 'v5' as const
      const capacitor = zoneCapacitor(supply.voltage)
      // A four-terminal converter often prints OUT+ immediately left of OUT-.
      // Drop the positive lead below both pads before heading right so it does
      // not run through the negative terminal on its way to the trunk riser.
      const positiveBusY = supply.converter && psuPositive.x < psuGround.x
        ? psuPositive.y + 24
        : psuPositive.y
      // The turned block has its + stud on top: +5 V drops onto it from the
      // lane above. Ground crosses the block in the clear band under that stud
      // and drops the gutter between the screw columns onto the - stud, so
      // nothing runs under the block where the ground comb and left feeds go.
      const positiveBus = blocks.map((block, blockIndex) => {
        const point = fuseBlockPoints(block.circuitCount, block.x, block.y).positive
        // The first lane is level with the PSU terminal, so that run is dead
        // straight; later blocks step down the same riser.
        const laneY = sectionLayout.positiveLaneYs[blockIndex]
        const terminalLead = positiveBusY === psuPositive.y
          ? `M${psuPositive.x} ${psuPositive.y}H${PSU_POSITIVE_TRUNK_X}`
          : `M${psuPositive.x} ${psuPositive.y}V${positiveBusY}H${PSU_POSITIVE_TRUNK_X}`
        return `${terminalLead}V${laneY}H${point.x}V${point.y}`
      }).join('')
      const groundBus = blocks.map((block, blockIndex) => {
        const point = fuseBlockPoints(block.circuitCount, block.x, block.y).ground
        const entryY = sectionLayout.groundEntryYs[blockIndex]
        // A catalogue supply's block runs along its top edge with -V left of +V:
        // ground rises above the screws so it never runs across the +V screws.
        if (catalogueSupply) {
          return `M${psuGround.x} ${psuGround.y}V${psuGround.y - 14}H${PSU_GROUND_TRUNK_X}V${entryY}H${point.x}V${point.y}`
        }
        return supply.converter
          ? `M${psuGround.x} ${psuGround.y}V${psuGround.y + 14}H${PSU_GROUND_TRUNK_X}V${entryY}H${point.x}V${point.y}`
          : `M${psuGround.x} ${psuGround.y}H${PSU_GROUND_TRUNK_X}V${entryY}H${point.x}V${point.y}`
      }).join('')

      // Each feed's route, worked out once so the ground runs can hop every
      // +5 V run they cross: with + on the block's sides and ground along its
      // bottom, some crossings cannot be routed away. Ground hops because its
      // runs always have room either side of a crossing; a +5 V run can meet
      // its own ground a few pixels before its corner.
      const routes = assigned.map((injection, index) => {
        const rowY = sectionLayout.firstBranchY + (index * POWER_BRANCH_ROW_SPACING)
        const block = blocks.find((candidate) => index >= candidate.firstFeedIndex && index < candidate.firstFeedIndex + candidate.assignedFeedCount)!
        const localIndex = index - block.firstFeedIndex
        const { slot, isRightColumn, columnRank } = fuseSlotForFeed(localIndex, block.assignedFeedCount, block.circuitCount)
        const leftRank = leftColumnRanks.get(injection.id) ?? 0
        const points = fuseBlockPoints(block.circuitCount, block.x, block.y)
        const { x: fuseX, y: fuseY } = points.circuit(slot)
        // Ground returns take bus screws right to left in feed order, so the
        // comb under the block fans out without any return crossing another.
        const groundScrew = localIndex
        const { x: groundX, y: groundY } = points.groundCircuit(groundScrew)
        const positiveLaneX = lanes.positive(index)
        const groundLaneX = lanes.ground(index)
        const groundRowY = rowY + POWER_FEED_PAIR_GAP
        // Right-column feeds leave straight out to their lane. Left-column
        // feeds drop down a rail beside the block and cross under it in the
        // feed comb, so nothing ever has to climb back over the block.
        const railX = leftRail(leftRank)
        const feedCombY = feedCombLaneY(sectionLayout.feedCombY, leftRank)
        const positivePath = isRightColumn
          ? `M${fuseX} ${fuseY}H${positiveLaneX}V${rowY}H${FEED_RUN_END}`
          : `M${fuseX} ${fuseY}H${railX}V${feedCombY}H${positiveLaneX}V${rowY}H${FEED_RUN_END}`
        const groundPath = `M${groundX} ${groundY}V${groundCombLaneY(block.y, localIndex)}H${groundLaneX}V${groundRowY}H${FEED_RUN_END}`
        return { rowY, block, slot, isRightColumn, columnRank, points, fuseX, fuseY, groundScrew, groundX, groundY, groundRowY, positivePath, groundPath }
      })
      const positiveRuns = [positiveBus, ...routes.map((route) => route.positivePath)]

      return <g key={supply.id} data-power-zone={supply.id} data-power-zone-y={sectionY} transform={`translate(0 ${sectionY})`}>
        <rect data-sheet="frame" x="24" y="0" width="1072" height={sectionHeight} rx="12" fill="none" stroke="#a9afac" strokeWidth="2" />
        <text x="42" y="32" className={styles.physicalPowerLabel}>{supply.converter?.integrated ? 'PACK OUTPUT' : supply.converter ? 'CONVERTER' : 'PSU'} ZONE {supplyIndex + 1} · {supply.converter ? supply.converter.label : supply.ownedSupply ? supply.ownedSupply.title.toUpperCase() : 'RECOMMENDED POWER SUPPLY'}</text>
        <text data-psu-recommendation={supply.recommendedCurrentMa} data-owned-supply={supply.ownedSupply?.itemId} x="42" y="58" className={styles.physicalPowerValue}>
          {supply.converter
            ? `${supply.converter.source.kind === 'battery' ? `${supply.converter.source.minV}-${supply.converter.source.ceilingV} V BATT` : `${supply.converter.sourceVoltage} V IN`} · 5 V OUT · ${formatAmps(supply.converter.deratedCurrentMa)} AT 40 °C`
            : supply.ownedSupply
              ? `${catalogueSupply ? catalogueSupply.label.toUpperCase() : 'YOUR SUPPLY'} ${supply.ownedSupply.voltage} V · ${formatAmps(supply.ownedSupply.ratedCurrentMa)} · ${supply.ownedSupply.wattage} W · FULL WHITE ${formatAmps(supply.designCurrentMa)}`
              : `${supply.voltage} V · ${formatAmps(supply.recommendedCurrentMa)} · ${supply.recommendedWattage} W${supply.controllerInputMa ? ' · INCLUDES CONTROLLER BUCK' : ''}`}
        </text>
        <text data-main-fuse-label={supply.id} x="42" y="82" className={styles.physicalMetaLabel}>{`MAIN FUSE ${mainFuseText} · TRUNK ${trunkWireText}`}</text>

        {supply.converter?.integrated ? (
          <g data-integrated-pack-output={supply.converter.partId}>
            <NetStub
              x={psuPositive.x}
              y={psuPositive.y}
              kind="v5"
              direction="left"
              lead={28}
              wireId={`${supply.id}-pack-output-positive`}
              label={supply.converter.terminals.find((terminal) => terminal.includes('+')) ?? '5V+'}
              labelInside
            />
            <NetStub
              x={psuGround.x}
              y={psuGround.y}
              kind="gnd"
              direction="left"
              lead={18}
              wireId={`${supply.id}-pack-output-negative`}
              label={supply.converter.terminals.find((terminal) => terminal.includes('-')) ?? '5V-'}
              labelInside
            />
          </g>
        ) : <>
          <image
            data-component-render={supply.converter?.partId ?? catalogueSupply?.partId ?? '5v-psu'}
            href={(supply.converter ? partRenderSrc(supply.converter.partId) : catalogueSupply ? partRenderSrc(catalogueSupply.partId) : null) ?? psuRender}
            x={SUPPLY_RENDER_X}
            y={sectionLayout.psuY}
            width={SUPPLY_RENDER_WIDTH}
            height={SUPPLY_RENDER_HEIGHT}
            preserveAspectRatio="xMidYMid meet"
            className={styles.physicalBoardRender}
            filter={shadowFilter}
          />
          <circle cx={psuPositive.x} cy={psuPositive.y} r="6" fill="#d84938" stroke="#f0a093" strokeWidth="2" data-terminal={`${supply.id}-positive`}>
            <title>{supply.converter ? `Converter ${supply.converter.terminals.filter((terminal) => terminal.includes('+')).slice(-1)[0] ?? 'positive'} output` : catalogueSupply ? `PSU +V output terminal (${catalogueSupply.spec.outputV} V)` : `PSU ${rail} output terminal`}</title>
          </circle>
          <circle cx={psuGround.x} cy={psuGround.y} r="6" fill="#202425" stroke="#f2c766" strokeWidth="2" data-terminal={`${supply.id}-ground`}>
            <title>{supply.converter ? `Converter ${supply.converter.terminals.filter((terminal) => terminal.includes('-')).slice(-1)[0] ?? 'negative'} output / common-ground bond` : 'PSU negative output terminal / common ground'}</title>
          </circle>
        </>}

        {catalogueSupply && <CatalogueSupplyMains supplyId={supply.id} supply={catalogueSupply} switchedBy={switchedMainsFeed(plan, supply)} />}

        {supply.converter && terminals.inputPositive && terminals.inputGround && <g data-converter-terminal-labels={supply.id}>
          {[
            { label: supply.converter.terminals[0] ?? 'IN+', point: terminals.inputPositive },
            { label: supply.converter.terminals[1] ?? 'IN-', point: terminals.inputGround },
            { label: supply.converter.terminals.filter((terminal) => terminal.includes('+')).slice(-1)[0] ?? 'OUT+', point: terminals.outputPositive },
            { label: supply.converter.terminals.filter((terminal) => terminal.includes('-')).slice(-1)[0] ?? 'OUT-', point: terminals.outputGround },
          ].map(({ label, point }) => (
            <text key={label} x={point.x} y={point.y + 18} textAnchor="middle" className={styles.physicalPinLabel}>{label}</text>
          ))}
        </g>}

        {supply.converter && terminals.inputPositive && terminals.inputGround && <g data-rail-converter-input={supply.id}>
          <HoverWire
            tip={`${supply.converter.source.kind === 'battery' ? '+BATT' : `${supply.converter.sourceVoltage} V source positive`} · ${supply.converter.inputFuse.ratingMa ? formatAmps(supply.converter.inputFuse.ratingMa) : 'rated'} fuse · ${supply.converter.inputConductor ? `AWG ${supply.converter.inputConductor.awg}` : 'wire TBD'}`}
            data-wire={`${supply.id}-converter-input-positive`}
            d={`M26 ${sectionLayout.psuY + 180}H46V${terminals.inputPositive.y}H${terminals.inputPositive.x}`}
            className={styles.mainPowerWire}
          />
          <HoverWire
            tip={`${supply.converter.source.kind === 'battery' ? 'P- common negative' : `${supply.converter.sourceVoltage} V source negative`} · converter ${supply.converter.terminals[1] ?? 'input negative'}`}
            data-wire={`${supply.id}-converter-input-negative`}
            d={`M26 ${sectionLayout.psuY + 232}H${terminals.inputGround.x}V${terminals.inputGround.y}`}
            className={styles.mainGroundWire}
          />
          {supply.converter.isolated && terminals.frameGround && <HoverWire
            tip="Protective earth / metal enclosure · converter terminal 3 FG"
            data-wire={`${supply.id}-converter-frame-ground`}
            d={`M26 ${sectionLayout.psuY + 244}H${terminals.frameGround.x}V${terminals.frameGround.y}`}
            className={styles.groundWire}
          />}
          {supply.converter.source.kind === 'battery'
            ? <NetStub x={26} y={sectionLayout.psuY + 180} kind="vbat" direction="left" wireId={`${supply.id}-battery-input`} labelInside />
            : <circle cx="26" cy={sectionLayout.psuY + 180} r="5" fill="#d84938"><title>{supply.converter.sourceVoltage} V source positive</title></circle>}
          {supply.converter.source.kind === 'battery'
            ? <NetStub x={26} y={sectionLayout.psuY + 232} kind="gnd" direction="left" wireId={`${supply.id}-battery-negative-input`} label="P− / GND" labelInside />
            : <circle cx="26" cy={sectionLayout.psuY + 232} r="5" fill="#202425"><title>{`${supply.converter.sourceVoltage} V source negative`}</title></circle>}
          {supply.converter.isolated && terminals.frameGround && <circle cx="26" cy={sectionLayout.psuY + 244} r="5" fill="#6f8b73"><title>{supply.converter.source.kind === 'battery' ? 'Metal enclosure bond' : 'Protective earth / metal enclosure'}</title></circle>}
          <g data-converter-input-fuse={supply.converter.inputFuse.ratingMa ?? 'unresolved'}>
            <rect x="34" y={sectionLayout.psuY + 172} width="24" height="16" rx="3" fill="#f4f2ea" stroke="#1f2426" strokeWidth="2" />
            <line x1="34" y1={sectionLayout.psuY + 180} x2="58" y2={sectionLayout.psuY + 180} stroke="#1f2426" strokeWidth="1.5" />
          </g>
        </g>}

        {/* Origin of the rails the level shifter and controller reach by shared-net symbol. */}
        <NetStub x={RAIL_STUB_POSITIVE_X} y={RAIL_STUB_Y} kind={railKind} direction="up" wireId={`${supply.id}-rail-positive`} />
        <NetStub x={RAIL_STUB_GROUND_X} y={RAIL_STUB_Y} kind="gnd" direction="up" wireId={`${supply.id}-rail-ground`} />

        <g data-fuse-value-schedule={`${supply.id}`}>
          <text x="42" y={sectionLayout.scheduleY} className={styles.physicalLegendTitle}>FUSE BLOCK VALUES</text>
          {blocks.flatMap((block) => {
            const values = Array.from({ length: block.circuitCount }, (_, slot) => {
              const localIndex = feedIndexForFuseSlot(slot, block.assignedFeedCount, block.circuitCount)
              const injection = localIndex < 0 ? undefined : assigned[block.firstFeedIndex + localIndex]
              const value = injection?.fuse.ratingMa ? formatAmps(injection.fuse.ratingMa) : 'SPARE'
              return `${slot + 1}: ${value}`
            })
            const lines = []
            for (let start = 0; start < values.length; start += 6) {
              lines.push({ block: block.blockIndex + 1, values: values.slice(start, start + 6), continuation: start > 0 })
            }
            return lines
          }).map((line, lineIndex) => (
            <text key={`${line.block}-${lineIndex}`} x="42" y={sectionLayout.scheduleY + 21 + (lineIndex * 18)} className={styles.physicalWireLabel}>
              {line.continuation ? '           ' : `BLOCK ${line.block} · `}{line.values.join('  ·  ')}
            </text>
          ))}
        </g>

        {blocks.map((block) => {
          const points = fuseBlockPoints(block.circuitCount, block.x, block.y)
          const { x: positiveX, y: positiveY } = points.positive
          const { x: groundX, y: groundY } = points.ground
          const spareCount = block.circuitCount - block.assignedFeedCount
          return <g key={`${supply.id}-block-${block.blockIndex + 1}`} data-fuse-block-circuits={block.circuitCount}>
            <text
              x={block.x + (FUSE_BLOCK_CELL_WIDTH / 2)}
              y={sectionLayout.positiveLaneYs[block.blockIndex] - 14}
              textAnchor="middle"
              className={styles.physicalMetaLabel}
            >
              {block.circuitCount}-CIRCUIT FIXED FUSE BLOCK{spareCount ? ` · ${spareCount} SPARE` : ''}
            </text>
            <image
              data-component-render={`fuse-block-${block.circuitCount}-circuit`}
              href={FUSE_BLOCK_RENDERS[block.circuitCount]}
              x={block.x}
              y={block.y}
              width={FUSE_BLOCK_CELL_WIDTH}
              height={FUSE_BLOCK_CELL_HEIGHT}
              preserveAspectRatio="xMidYMid meet"
              transform={`rotate(${FUSE_BLOCK_ROTATION} ${block.x + (FUSE_BLOCK_CELL_WIDTH / 2)} ${block.y + (FUSE_BLOCK_CELL_HEIGHT / 2)})`}
              className={styles.physicalBoardRender}
            />
            {/* Turning the block turns its printed numbers too. Each cap is
                drawn again from the unturned render, clipped to its own box, so
                circuit numbers read upright and match the fuse schedule. */}
            {Array.from({ length: block.circuitCount }, (_, slot) => {
              const cap = points.fuseCap(slot)
              const left = cap.turned.x - (cap.width / 2)
              const top = cap.turned.y - (cap.height / 2)
              return <svg key={slot} data-upright-fuse-cap={slot + 1} x={left} y={top} width={cap.width} height={cap.height} overflow="hidden">
                <image
                  href={FUSE_BLOCK_RENDERS[block.circuitCount]}
                  x={block.x + (cap.turned.x - cap.unturned.x) - left}
                  y={block.y + (cap.turned.y - cap.unturned.y) - top}
                  width={FUSE_BLOCK_CELL_WIDTH}
                  height={FUSE_BLOCK_CELL_HEIGHT}
                  preserveAspectRatio="xMidYMid meet"
                />
              </svg>
            })}
            <circle data-terminal={`${supply.id}-fuse-block-${block.blockIndex + 1}-positive`} cx={positiveX} cy={positiveY} r="5" fill="#d84938" stroke="#ffd1d7" strokeWidth="2" />
            <circle data-terminal={`${supply.id}-fuse-block-${block.blockIndex + 1}-ground`} cx={groundX} cy={groundY} r="5" fill="#202425" stroke="#f2c766" strokeWidth="2" />
          </g>
        })}

        {/* Drawn after the block renders: the +5 V trunk ends on a stud inside
            the artwork and ground crosses it, so both read as wires over it. */}
        <HoverWire tip={`${supply.converter ? 'Converter' : 'PSU'} zone ${supplyIndex + 1} ${rail} · ${mainFuseText} main fuse, then ${trunkWireText} trunk to the fuse blocks`} data-wire={`${supply.id}-positive-bus`} data-wire-role="main-psu-positive" d={positiveBus} className={styles.mainPowerWire} />
        {/* Main fuse, drawn over the trunk at the supply terminal where it is
            fitted: between the PSU artwork and the ground riser, which the
            positive run crosses on its way to the fuse blocks. */}
        <g data-main-fuse={supply.trunk.mainFuse.ratingMa ?? 'unresolved'} data-trunk-awg={supply.trunk.conductor?.awg ?? 'unresolved'}>
          <rect x={MAIN_FUSE_X - 12} y={positiveBusY - 8} width="24" height="16" rx="3" fill="#f4f2ea" stroke="#1f2426" strokeWidth="2" />
          <line x1={MAIN_FUSE_X - 12} y1={positiveBusY} x2={MAIN_FUSE_X + 12} y2={positiveBusY} stroke="#1f2426" strokeWidth="1.5" />
          <title>{`${mainFuseText} main fuse at the supply positive · ${trunkWireText} trunk, ${supply.trunk.oneWayLengthMm} mm`}</title>
        </g>
        <HoverWire tip={`${supply.converter ? 'Converter' : 'PSU'} zone ${supplyIndex + 1} GND · main ground bus`} data-wire={`${supply.id}-ground-bus`} data-wire-role="main-psu-ground" d={withWireJumps(groundBus, positiveRuns)} className={styles.mainGroundWire} />

        {/* Every +5 V branch is drawn before any ground return, so a ground
            run's hop reads as passing over the +5 V run it crosses. */}
        {assigned.map((injection, index) => {
          const { slot, isRightColumn, columnRank, positivePath } = routes[index]
          const fuseText = injection.fuse.ratingMa ? formatAmps(injection.fuse.ratingMa) : 'RATED'
          const wireText = injection.conductor ? `AWG ${injection.conductor.awg}` : 'WIRE TBD'
          const destination = `${injection.outputTitle} · ${injection.role.toUpperCase()} @ ${injectionLocation(injection)}`
          const feedLabel = `${destination} · ${formatAmps(injection.designCurrentMa)} · ${wireText} · 500 mm`
          return <HoverWire
            key={injection.id}
            tip={`Fused ${rail} · ${fuseText} fuse, circuit ${slot + 1} · ${feedLabel}`}
            data-wire={`${injection.id}-fused-positive`}
            data-feed-column={isRightColumn ? 'right' : 'left'}
            data-feed-column-rank={columnRank}
            d={positivePath}
            className={styles.powerWire}
          />
        })}
        {assigned.map((injection, index) => {
          const { rowY, block, slot, points, fuseX, fuseY, groundScrew, groundX, groundY, groundRowY, groundPath } = routes[index]
          const fuseText = injection.fuse.ratingMa ? formatAmps(injection.fuse.ratingMa) : 'RATED'
          const wireText = injection.conductor ? `AWG ${injection.conductor.awg}` : 'WIRE TBD'
          const destination = `${injection.outputTitle} · ${injection.role.toUpperCase()} @ ${injectionLocation(injection)}`
          const feedLabel = `${destination} · ${formatAmps(injection.designCurrentMa)} · ${wireText} · 500 mm`
          const fitFeedLabel = feedLabel.length * APPROX_WIRE_LABEL_CHARACTER_WIDTH > FEED_LABEL_MAX_WIDTH
          const { x: positiveX, y: positiveY } = points.positive
          const capacitorY = rowY - (CAPACITOR_HEIGHT * CAPACITOR_POSITIVE_LEAD_RATIO)
          // Lead tips: where the part's own leads meet the two feed wires.
          const capacitorLeadX = CAPACITOR_X + 8

          return <g key={injection.id}>
            {/* The unfused positive path is physically internal to the rendered block. */}
            <path data-wire={`${injection.id}-positive`} d={`M${positiveX} ${positiveY}V${fuseY}H${fuseX}`} className={styles.powerWire} opacity="0" />
            <g data-terminal={`${injection.id}-fuse`}>
              <circle cx={fuseX} cy={fuseY} r="6" fill="#d84938" stroke="#ffd1d7" strokeWidth="2" />
              <title>{fuseText} branch fuse · circuit {slot + 1}</title>
            </g>
            <circle
              data-terminal={`${injection.id}-ground-screw`}
              cx={groundX}
              cy={groundY}
              r="4"
              fill="#202425"
              stroke="#f2c766"
              strokeWidth="2"
            >
              <title>Ground return · negative bus screw {groundScrew + 1}</title>
            </circle>
            <HoverWire
              tip={`GND return · ground screw ${groundScrew + 1} · ${destination}`}
              data-wire={`${injection.id}-ground`}
              data-ground-screw-slot={groundScrew + 1}
              data-ground-screw-count={block.circuitCount}
              d={withWireJumps(groundPath, positiveRuns)}
              className={styles.groundWire}
            />
            {/* Both captions sit above the pair: the gap below it belongs to the
                next feed, and the capacitor owns the space beside the wires. */}
            <text
              data-power-feed-label={injection.id}
              x={FEED_LABEL_X}
              y={rowY - 36}
              textLength={fitFeedLabel ? FEED_LABEL_MAX_WIDTH : undefined}
              lengthAdjust={fitFeedLabel ? 'spacingAndGlyphs' : undefined}
              className={styles.physicalWireLabel}
            >
              {feedLabel}
            </text>
            {capacitor && <g data-terminal={`${injection.id}-capacitor`}>
              <image
                data-component-render={capacitor.renderId}
                href={capacitor.render}
                x={CAPACITOR_X}
                y={capacitorY}
                width={CAPACITOR_WIDTH}
                height={CAPACITOR_HEIGHT}
                preserveAspectRatio="xMidYMid meet"
                className={styles.physicalBoardRender}
              />
              <circle data-terminal={`${injection.id}-capacitor-positive`} cx={capacitorLeadX} cy={rowY} r="4" fill="#d84938" stroke="#ffd1d7" />
              <circle data-terminal={`${injection.id}-capacitor-negative`} cx={capacitorLeadX} cy={groundRowY} r="4" fill="#202425" stroke="#f2c766" />
              <title>{`${capacitor.partNumber} · ${capacitor.rating} · positive lead to fused ${rail}, striped negative lead to common ground`}</title>
            </g>}
            <text x={FEED_LABEL_X} y={rowY - 22} className={styles.physicalWireLabel}>{capacitor ? `${capacitor.rating.replace(', ', ' · ')} · STRIPED LEAD TO GND` : `NO REVIEWED CAPACITOR FOR ${supply.voltage} V`}</text>
            {/* Polarity is carried by the wire colours, the legend and the
                capacitor note, so the pair stays free of per-row pin text. */}
            <circle cx={LED_TERMINAL_X} cy={rowY} r="6" fill="#d84938" stroke="#f0a093" data-terminal={`${injection.id}-led-positive`}>
              <title>{`${injection.outputTitle} ${rail} injection · ${injection.role.toUpperCase()} @ ${injectionLocation(injection)}`}</title>
            </circle>
            <circle cx={LED_TERMINAL_X} cy={groundRowY} r="6" fill="#202425" stroke="#aeb6b7" data-terminal={`${injection.id}-led-ground`}>
              <title>{injection.outputTitle} ground return · {injection.role.toUpperCase()} @ {injectionLocation(injection)}</title>
            </circle>
          </g>
        })}
      </g>
    })}
    {/* Zone negatives are one net: bond them along the shared ground riser. */}
    {sections.length > 1 && <HoverWire
      tip="Common ground · bonds every supply-zone negative"
      data-wire="multi-psu-common-ground"
      d={`M${PSU_GROUND_TRUNK_X} ${sections[0].sectionY + supplyTerminalPoints(sections[0].supply, sections[0].sectionLayout.psuY).outputGround.y}V${sections[sections.length - 1].sectionY + supplyTerminalPoints(sections[sections.length - 1].supply, sections[sections.length - 1].sectionLayout.psuY).outputGround.y}`}
      className={styles.groundWire}
    />}
  </g>
}

export function WireLabel({ x, y, children }: { x: number; y: number; children: string }) {
  return <text x={x} y={y} className={styles.physicalWireLabel}>{children}</text>
}
