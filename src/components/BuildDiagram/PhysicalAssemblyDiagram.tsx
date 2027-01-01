import { ledHighRailLabel, railNetLabel } from '../../build/power/ledRail'
import { useId, useRef, type CSSProperties } from 'react'
import type { ElectricalPlanSummary } from '../../build/power/electricalPlan'
import type { PhysicalBoardProfile } from '../../build/boards/boardProfiles'
import { POWER_PATH_KINDS, type HardwareManifestItem } from '../../build/hardwareManifest'
import { partRenderSrc } from '../../build/parts/partCatalogue'
import { ohmsLabel } from '../../build/parts/manifest/lampBlock'
import resistorRender from '../../assets/components/330ohm-blue-axial-resistor.webp'
import styles from './BuildDiagramWorkspace.module.css'
import { NetStub, CommonNetCallout } from './netStubs'
import { type WireTooltipHandle, WireBloomFilter, HoverWire, WireTooltip } from './wireHover'
import { wireTooltipHandlers } from './wireTooltipHandlers'
import type { BuildSectionLayers } from './diagramSections'
import {
  itemLayouts,
  amplifierSourceItem,
  analogAudioPads,
  extraAnalogGroundPads,
  PERIPHERAL_RENDER_H,
  powerSectionStartY,
  peripheralPowerNet,
  physicalAssemblyDiagramHeight,
  levelShifterTerminalPoint,
  levelShifterTiePoints,
  peripheralPowerPadIndex,
  peripheralPadPoint,
  peripheralChannelGroundPadIndexes,
  peripheralGroundPadIndex,
  micChannelSelectPadIndex,
  receiveDivider,
  dataPullUp,
  lampTerminals,
  lampResistor,
  PERIPHERAL_STUB_LEAD,
  peripheralSignalPadIndex,
  peripheralSignalEndPoint,
  peripheralPadLabel,
  peripheralApproach,
  peripheralRearRoute,
  peripheralStubPlaces,
  CHANNEL_SELECT_STUB_DROP,
  DIVIDER_RESISTOR_W,
  levelShifterSupplyPoint,
  levelShifterBypassPoint,
  levelShifterChipY,
  levelShifterChipCount,
  levelShifterForItems,
  outputDataDirect,
  levelShifterPinLabel,
  LEVEL_SHIFTER_X,
  LEVEL_SHIFTER_WIDTH,
  type LevelShifterTerminalPoint,
  type LevelShifterGeometry,
  COMMON_NET_CALLOUT_HEIGHT,
  COMMON_NET_CALLOUT_GAP,
  diagramContentBottom,
  powerZoneBands,
  batteryBand,
  providerLinks,
  type ItemLayout,
  type ProviderLink,
} from './physicalDiagramLayout'
import {
  CONTROLLER_SLOT_CENTER_X,
  controllerBox,
  controllerPowerPoint,
  controllerConnectionPoint,
  type ControllerTerminalPoint,
} from './controllerGeometry'
import { ControllerConverterGraphic, ControllerGraphic, CustomControllerPowerNote, PowerPinControllerNote } from './ControllerGraphic'
import { OutputGraphic, InputGraphic } from './PeripheralGraphics'
import { PowerDistributionSections, WireLabel } from './PowerDistribution'
import { BatteryAssembly } from './BatteryAssembly'
import { type PhysicalDiagramConnection, signalPresentation } from './signalPresentation'
import {
  assignControlLanes,
  controllerDetourBaseY,
  controllerTopBandY,
  assignControlCorridors,
  routeFromController,
  outputClockTerminalY,
  outputDataTerminalY,
  routeToLevelShifterInput,
  routeFromLevelShifterOutput,
  routeToControlPad,
  levelShifterPinLeadPath,
  physicalDiagramFrame,
  assignProviderLanes,
  routeProviderWire,
} from './wireRouting'
import { withWireJumps } from './wireJumps'
import { splitButtonRows } from './buttonRows'
import { ledLines, type LedLine } from '../../build/ledLines'

interface PhysicalAssemblyDiagramProps {
  boardProfile: PhysicalBoardProfile
  items: HardwareManifestItem[]
  connections: PhysicalDiagramConnection[]
  plan: ElectricalPlanSummary
  selectedItemId: string
  onSelectItem: (itemId: string) => void
  exportScope?: 'current-view' | 'complete-build'
  /** Which subsystem layers this sheet draws. Defaults to the complete build. */
  layers?: BuildSectionLayers
  /**
   * Window onto the full sheet, in diagram units. Printing puts one PSU zone on
   * a page by cropping to that zone's band rather than by re-laying the sheet
   * out, so a printed zone keeps the coordinates the on-screen sheet gave it.
   */
  crop?: { y: number; height: number }
}

/** Where an LED line meets its output's card. */
function lineTerminalY({ kind, layout }: { kind: LedLine['kind']; layout: ItemLayout }) {
  return kind === 'clock' ? outputClockTerminalY(layout) : outputDataTerminalY(layout)
}

const ALL_LAYERS: BuildSectionLayers = { signalWires: true, levelShifter: true, powerDistribution: true }

const CANVAS_WIDTH = 1120
const DATA_RESISTOR_WIDTH = 52
const DATA_RESISTOR_HEIGHT = 36
const DATA_RESISTOR_LEAD = 10

function dataResistorX(outputX: number) {
  return outputX - DATA_RESISTOR_WIDTH - DATA_RESISTOR_LEAD
}

/** Half the gap between a bypass capacitor's plates, half a plate's height, and each lead's length. */
const BYPASS_PLATE_HALF_GAP = 3
const BYPASS_PLATE_HALF_HEIGHT = 7
const BYPASS_LEAD = 14

/**
 * The 0.1 µF ceramic bypass capacitor each level-shifter chip gets, as the
 * connection list and parts list name it: a schematic symbol under the chip,
 * its leads ending in the +5V and GND symbols of the chip's own supply pins.
 * It is a symbol, not a picture: no part render stands for it.
 */
function LevelShifterBypass({ shifter, chipIndex }: { shifter: LevelShifterGeometry; chipIndex: number }) {
  const { x, y } = levelShifterBypassPoint(shifter, chipIndex)
  const chip = chipIndex + 1
  const plates = [x - BYPASS_PLATE_HALF_GAP, x + BYPASS_PLATE_HALF_GAP]
  return <g data-level-shifter-bypass={chip}>
    <title>{`0.1 µF ceramic bypass capacitor across ${shifter.name} level shifter ${chip} pins ${levelShifterPinLabel(shifter, shifter.spec.vccPad)} and ${levelShifterPinLabel(shifter, shifter.spec.gndPad)}; fit it at the chip with the shortest leads`}</title>
    <NetStub x={plates[0]} y={y} kind="v5" direction="left" lead={BYPASS_LEAD} wireId={`level-shifter-${chip}-bypass-vcc`} />
    <NetStub x={plates[1]} y={y} kind="gnd" direction="right" lead={BYPASS_LEAD} wireId={`level-shifter-${chip}-bypass-ground`} />
    {plates.map((plateX) => (
      <line key={plateX} data-bypass-plate="true" x1={plateX} y1={y - BYPASS_PLATE_HALF_HEIGHT} x2={plateX} y2={y + BYPASS_PLATE_HALF_HEIGHT} className={styles.bypassCapacitorPlate} />
    ))}
    <text x={x} y={y + 18} textAnchor="middle" className={styles.physicalComponentLabel} style={{ fontSize: 11 }}>0.1 µF</text>
  </g>
}

export default function PhysicalAssemblyDiagram({ boardProfile, items: manifestItems, connections: manifestConnections, plan, selectedItemId, onSelectItem: onSelectManifestItem, exportScope = 'current-view', layers = ALL_LAYERS, crop }: PhysicalAssemblyDiagramProps) {
  // Each row of a Button is its own switch here; selecting one selects the Button.
  const { items, connections, sourceOf } = splitButtonRows(manifestItems, manifestConnections)
  const isSelected = (itemId: string | undefined) => itemId !== undefined && (itemId === selectedItemId || sourceOf.get(itemId) === selectedItemId)
  const onSelectItem = (itemId: string) => onSelectManifestItem(sourceOf.get(itemId) ?? itemId)
  const boardLabel = boardProfile.label
  const layouts = itemLayouts(items)
  const outputLayouts = layouts.filter((layout) => layout.item.kind === 'matrix-output')
  // The Board's one level shifter part, read from its manifest. Without one this version can draw
  // there is nothing to route through, and the data runs go straight from the controller to the panel.
  const shifter = levelShifterForItems(items)
  const peripheralLayouts = layouts.filter((layout) => layout.item.kind !== 'matrix-output' && !POWER_PATH_KINDS.has(layout.item.kind))
  const outputConnections = connections.filter((connection) => outputLayouts.some((layout) => layout.item.id === connection.itemId))
  // Each output's data line, then its clock line when it is clocked: one shifter channel and one resistor each.
  const lines = ledLines(outputLayouts.map((layout) => layout.item)).map((line) => ({ ...line, layout: outputLayouts[line.outputIndex] }))
  const lineConnection = (line: LedLine | undefined) =>
    line?.pin && outputConnections.find((entry) => entry.id === `${line.item.id}:${line.pin!.propertyKey}`)
  const controllerConnections = [...outputConnections, ...connections.filter((connection) => !outputConnections.includes(connection))]
  const controller3v3 = controllerPowerPoint('3v3', boardProfile)
  const controllerGround = controllerPowerPoint('ground', boardProfile)
  const controllerUsb = controllerPowerPoint('usb', boardProfile)
  // Drawn only on a sheet that shows the converter itself.
  const controllerSupply = plan.controllerSupply && items.some((item) => item.id === plan.controllerSupply?.itemId)
    ? plan.controllerSupply
    : undefined
  const powerSectionY = powerSectionStartY(items, layers, plan)
  const batteryLayout = batteryBand(items, plan, layers)
  const showPowerDistribution = layers.powerDistribution && (outputLayouts.length > 0 || Boolean(batteryLayout))
  // Every rail a peripheral takes: its own supply, and a lit button's lamp.
  const peripheralRails = new Set(peripheralLayouts.flatMap((layout) => [peripheralPowerNet(layout.item), lampTerminals(layout.item)?.feed.rail]))
  const usesThreeVolt = peripheralRails.has('v3v3')
  const usesTwelveVolt = peripheralRails.has('v12')
  const usesTwentyFourVolt = peripheralRails.has('v24')
  const controlLanes = assignControlLanes(peripheralLayouts, connections)
  const detourBaseY = controllerDetourBaseY(controllerBox(boardProfile))
  const topBandY = controllerTopBandY(controllerBox(boardProfile))
  /**
   * Left-rail lanes ordered by how far each wire has to travel, not by the
   * order its connection happens to appear in.
   *
   * Every left-rail wire leaves its pad horizontally, so a lane belonging to a
   * pad further along the rail crosses the horizontal exit of every pad before
   * it. Ranking by distance from the band the wires are heading for puts the
   * longest run in the outermost lane, and the fan nests instead of crossing.
   */
  const controllerLaneEntries = controllerConnections.map((connection, index) => ({
    connection,
    point: controllerConnectionPoint(connection, index, controllerConnections.length, boardProfile),
  }))
  const laneSlots = (side: ControllerTerminalPoint['side']) => new Map(
    controllerLaneEntries
      .filter(({ point }) => point.side === side)
      .sort((a, b) => (topBandY === undefined ? b.point.y - a.point.y : a.point.y - b.point.y))
      .map(({ connection }, rank) => [connection.id, rank] as const)
  )
  const leftLaneSlots = laneSlots('left')
  // Wires between two parts: a part's line to the GPIO expander pin or ADC
  // channel that carries it.
  const providerLanes = layers.signalWires
    ? assignProviderLanes(peripheralLayouts, connections, providerLinks(items))
    : new Map<string, never>()
  const providerCorridors = [...providerLanes.values()].filter((wire) => wire.corridorX !== null).length
  const frame = physicalDiagramFrame(layers.signalWires ? leftLaneSlots.size : 0, providerCorridors)
  // Every output route eventually descends on the controller's right, even
  // when its pad is on the left rail, so the bus family ranks together here.
  // Right-rail control wires descend on the same side and take their slots
  // from beyond this count, so no component family can claim a corridor
  // another family is already occupying.
  const busConnectionIds = new Set(outputConnections.map((connection) => connection.id))
  const rightLaneSlots = new Map(
    controllerLaneEntries
      .filter(({ connection }) => busConnectionIds.has(connection.id))
      .sort((a, b) => (topBandY === undefined ? b.point.y - a.point.y : a.point.y - b.point.y))
      .map(({ connection }, rank) => [connection.id, rank] as const)
  )
  const leftLaneSlot = (connection: PhysicalDiagramConnection, fallback: number) =>
    leftLaneSlots.get(connection.id) ?? fallback
  const rightLaneSlot = (connection: PhysicalDiagramConnection, fallback: number) =>
    rightLaneSlots.get(connection.id) ?? fallback
  const controlCorridors = assignControlCorridors(peripheralLayouts, controllerConnections, boardProfile, leftLaneSlots, rightLaneSlots.size)
  // Every control wire's path, by connection. Drawn below; a part-to-part wire
  // hops each one it crosses.
  const controlPaths = new Map<string, string>()
  for (const layout of peripheralLayouts) {
    connections.filter((connection) => connection.itemId === layout.item.id).forEach((connection, index) => {
      const lane = controlLanes.get(connection.id)
      const corridorSlot = controlCorridors.get(connection.id)
      if (!lane || corridorSlot === undefined) return
      const controllerPoint = controllerConnectionPoint(connection, controllerConnections.indexOf(connection), controllerConnections.length, boardProfile)
      controlPaths.set(connection.id, routeToControlPad(
        controllerPoint, peripheralSignalEndPoint(layout, index), lane.y, corridorSlot, peripheralApproach(layout, index)))
    })
  }
  const providerWires: Array<{ link: ProviderLink; path: string }> = []
  for (const link of providerLinks(items)) {
    const wire = providerLanes.get(link.id)
    if (!wire) continue
    const path = routeProviderWire(wire)
    // It hops the control wires and the part-to-part wires drawn before it.
    providerWires.push({ link, path: withWireJumps(path, [...controlPaths.values(), ...providerWires.map((earlier) => routeProviderWire(providerLanes.get(earlier.link.id)!))]) })
  }
  const canvasHeight = physicalAssemblyDiagramHeight(items, plan, layers)
  // The red power wires carry each zone's own rail: +5V, or +5V / +24V beside a 24 V zone.
  const railLegend = [...new Set((plan.totals?.supplies ?? []).map((supply) => supply.voltage))]
    .sort((a, b) => a - b).map(railNetLabel).join(' / ') || '+5V'
  // Room past the 3-character '+5V' the legend was laid out for.
  const legendShift = Math.max(0, (railLegend.length - 3) * 7)
  const viewTop = crop?.y ?? 0
  const viewHeight = crop?.height ?? canvasHeight
  const wireTooltip = useRef<WireTooltipHandle>(null)
  // Per-instance ids. The print document draws this sheet several times on one
  // page, after the on-screen copy; with shared ids every `url(#…)` resolved to
  // the first copy, which print hides, and Chrome then dropped each filtered
  // element (the level shifter, resistor, USB badge and PSU) from the paper.
  const idBase = useId().replace(/[^a-zA-Z0-9_-]/g, '')
  const shadowId = `component-shadow-${idBase}`
  const shadowFilter = `url(#${shadowId})`
  const bloomId = `wire-bloom-${idBase}`
  const cropClipId = `crop-${idBase}`
  const descId = `physical-diagram-desc-${idBase}`

  return (
    <svg
      className={styles.physicalDiagram}
      viewBox={`${frame.x} ${viewTop} ${frame.width} ${viewHeight}`}
      width={frame.width}
      style={{ '--physical-diagram-width': `${frame.width}px`, '--wire-bloom-filter': `url(#${bloomId})` } as CSSProperties}
      height={viewHeight}
      role="img"
      data-build-export={exportScope}
      // Named by aria-label rather than a root <title>: browsers show a root
      // title as a native tooltip over the whole sheet, which covered the
      // wire tooltip a moment after it appeared.
      aria-label="Generated physical LED controller wiring diagram"
      aria-describedby={descId}
      {...wireTooltipHandlers(wireTooltip)}
    >
      <desc id={descId}>Every visible wire terminates at a labelled controller, audio input, level-shifter, LED, protection, distribution, capacitor, or supply terminal.</desc>
      <defs>
        <filter id={shadowId} x="-30%" y="-30%" width="160%" height="160%"><feDropShadow dx="0" dy="5" stdDeviation="6" floodColor="#111" floodOpacity=".22" /></filter>
        <WireBloomFilter id={bloomId} height={canvasHeight} />
        {/* The page letterboxes a cropped sheet, and an SVG only clips at its
            viewport, so without this the strip beside the band (the shared-net
            callout above a zone, the next zone below it) prints too. */}
        {crop && <clipPath id={cropClipId}><rect x={frame.x} y={viewTop} width={frame.width} height={viewHeight} /></clipPath>}
      </defs>
      <g clipPath={crop ? `url(#${cropClipId})` : undefined}>

      <rect data-pan-background="true" data-sheet="paper" x={frame.x} width={frame.width} height={canvasHeight} fill="#f4f4f1" />
      <g opacity=".23">
        {Array.from({ length: 22 }, (_, index) => <line key={`v${index}`} x1={index * 52} y1="0" x2={index * 52} y2={canvasHeight} stroke="#afb4b4" strokeWidth=".7" />)}
        {Array.from({ length: Math.ceil(canvasHeight / 52) }, (_, index) => <line key={`h${index}`} x1="0" y1={index * 52} x2={CANVAS_WIDTH} y2={index * 52} stroke="#afb4b4" strokeWidth=".7" />)}
      </g>

      <g className={styles.physicalWires}>
        {layers.signalWires && lines.map((line, index) => {
          const { layout, kind, pad } = line
          const connection = lineConnection(line)
          if (!connection) return null
          const controllerIndex = controllerConnections.indexOf(connection)
          const controllerPoint = controllerConnectionPoint(connection, controllerIndex, controllerConnections.length, boardProfile)
          const presentation = signalPresentation(connection)
          const active = selectedItemId === 'controller' || isSelected(layout.item.id)
          const wireClass = active ? styles.signalWire : styles.dimWire
          const wireStyle = active ? { stroke: presentation.color } : undefined
          const signalTip = `${connection.pinLabel} · ${connection.useLabel}`
          const shifterName = `Level shifter ${shifter ? Math.floor(index / shifter.channels) + 1 : 1}`
          const channelPads = shifter?.spec.channelPads[index % shifter.channels]
          const lineKey = `${layout.item.id}-${kind}`
          const terminalY = lineTerminalY(line)
          // A 5 V-logic board drives the line itself: pin, 330 Ω resistor, DIN.
          if (layers.levelShifter && outputDataDirect(layout.item)) {
            const resistorX = dataResistorX(layout.x)
            return <g key={lineKey}>
              <HoverWire tip={`${signalTip} · 5 V ${kind} to 330Ω resistor`} data-wire={`${lineKey}-in`} data-signal-role={presentation.role} d={routeFromController(controllerPoint, resistorX, terminalY, rightLaneSlot(connection, controllerIndex), leftLaneSlot(connection, controllerIndex), leftLaneSlots.size, detourBaseY, topBandY)} className={wireClass} style={wireStyle} />
              <HoverWire tip={`330Ω resistor · ${layout.item.title} ${pad}`} data-wire={`${layout.item.id}-led-${kind}`} data-signal-role={presentation.role} d={`M${resistorX + DATA_RESISTOR_WIDTH} ${terminalY}H${layout.x}`} className={wireClass} style={wireStyle} />
            </g>
          }
          // Without the shifter layer there is nothing to route through, so the
          // data run goes straight from the controller pin to the panel.
          if (!layers.levelShifter || !shifter || !channelPads) {
            return <HoverWire key={lineKey} tip={signalTip} data-wire={`${lineKey}-in`} data-signal-role={presentation.role} d={routeFromController(controllerPoint, layout.x, terminalY, rightLaneSlot(connection, controllerIndex), leftLaneSlot(connection, controllerIndex), leftLaneSlots.size, detourBaseY, topBandY)} className={wireClass} style={wireStyle} />
          }
          const inputPoint = levelShifterTerminalPoint(shifter, index, 'a')
          const outputPoint = levelShifterTerminalPoint(shifter, index, 'y')
          const resistorX = dataResistorX(layout.x)
          return <g key={lineKey}>
            <HoverWire tip={`${signalTip} · to ${shifterName} ${channelPads.in}`} data-wire={`${lineKey}-in`} data-signal-role={presentation.role} d={routeFromController(controllerPoint, 390, inputPoint.y, rightLaneSlot(connection, controllerIndex), leftLaneSlot(connection, controllerIndex), leftLaneSlots.size, detourBaseY, topBandY)} className={wireClass} style={wireStyle} />
            <HoverWire tip={`${signalTip} · ${shifterName} ${channelPads.in}`} data-wire={`${layout.item.id}-${kind === 'clock' ? 'clock-' : ''}level-shifter-input`} data-signal-role={presentation.role} d={routeToLevelShifterInput(shifter, index, inputPoint)} className={wireClass} style={wireStyle} />
            <HoverWire tip={`${shifterName} ${channelPads.out} · 5 V ${kind} to 330Ω resistor`} data-wire={`${layout.item.id}-conditioned-${kind}`} data-signal-role={presentation.role} d={routeFromLevelShifterOutput(shifter, index, outputPoint, resistorX, terminalY, lines.length)} className={wireClass} style={wireStyle} />
            <HoverWire tip={`330Ω resistor · ${layout.item.title} ${pad}`} data-wire={`${layout.item.id}-led-${kind}`} data-signal-role={presentation.role} d={`M${resistorX + DATA_RESISTOR_WIDTH} ${terminalY}H${layout.x}`} className={wireClass} style={wireStyle} />
          </g>
        })}
        {peripheralLayouts.map((layout) => {
          const peripheralConnections = connections.filter((connection) => connection.itemId === layout.item.id)
          const vccIndex = peripheralPowerPadIndex(layout.item)
          const vccNet = peripheralPowerNet(layout.item)
          const stubPlaces = peripheralStubPlaces(layout)
          const vccPlace = vccIndex === null ? undefined : stubPlaces.get(vccIndex)
          const groundIndex = peripheralGroundPadIndex(layout.item)
          const groundPad = peripheralPadPoint(layout, groundIndex)
          const groundPlace = stubPlaces.get(groundIndex)
          const channelSelectIndex = micChannelSelectPadIndex(layout.item)
          const channelSelectPad = channelSelectIndex === null ? null : peripheralPadPoint(layout, channelSelectIndex)
          const divider = receiveDivider(layout)
          const pullUp = dataPullUp(layout)
          const dividerConnection = divider ? peripheralConnections[divider.signalIndex] : undefined
          const dividerActive = selectedItemId === 'controller' || isSelected(layout.item.id)
          const dividerColor = dividerConnection ? signalPresentation(dividerConnection).color : undefined
          const pullUpConnection = pullUp ? peripheralConnections[pullUp.signalIndex] : undefined
          const lamp = lampTerminals(layout.item)
          const lampFeedResistor = lampResistor(layout)
          const pullUpColor = pullUpConnection ? signalPresentation(pullUpConnection).color : undefined
          return <g key={layout.item.id}>
            {vccPlace && vccNet && (
              <NetStub
                {...vccPlace}
                kind={vccNet}
                direction="down"
                wireId={`${layout.item.id}-${layout.item.kind === 'sd-card' ? 'power' : '3v3'}`}
              />
            )}
            {layers.signalWires && peripheralConnections.map((connection, index) => {
              const padIndex = peripheralSignalPadIndex(layout.item, index)
              const viaDivider = divider?.signalIndex === index
              // Name the pad the wire lands on, as printed on the part. The use
              // label speaks for the controller, so an amplifier's data line
              // read "I2S DOUT" over a pad silkscreened DIN.
              const padName = peripheralPadLabel(layout.item, padIndex)
              const lane = controlLanes.get(connection.id)
              const corridorSlot = controlCorridors.get(connection.id)
              const path = controlPaths.get(connection.id)
              if (!lane || corridorSlot === undefined || !path) return null
              const presentation = signalPresentation(connection)
              const active = selectedItemId === 'controller' || isSelected(layout.item.id)
              return <HoverWire
                key={connection.id}
                tip={viaDivider
                  ? `${connection.pinLabel} · 1 kΩ / 2 kΩ divider from ${layout.item.title} ${padName}`
                  : padName ? `${connection.pinLabel} · ${layout.item.title} ${padName}` : `${connection.pinLabel} · ${connection.useLabel}`}
                data-wire={connection.id}
                data-signal-role={presentation.role}
                data-control-lane={lane.index}
                data-control-corridor={corridorSlot}
                d={path}
                className={active ? styles.signalWire : styles.dimWire}
                style={active ? { stroke: presentation.color } : undefined}
              />
            })}
            {groundPlace && (
              <NetStub {...groundPlace} kind="gnd" direction="down" wireId={`${layout.item.id}-ground`} />
            )}
            {peripheralChannelGroundPadIndexes(layout.item).map((padIndex) => {
              const pad = peripheralPadPoint(layout, padIndex)
              const name = peripheralPadLabel(layout.item, padIndex)
              // A leg under the part's body hangs its symbol beside the part,
              // level with the shared ground, reached over the top.
              const rear = peripheralRearRoute(layout, padIndex)
              if (rear) {
                return <NetStub
                  key={padIndex}
                  x={rear.x}
                  y={groundPad.y}
                  route={`M${pad.x} ${pad.y}V${rear.overY}H${rear.x}V${groundPad.y}`}
                  kind="gnd"
                  direction="down"
                  lead={PERIPHERAL_STUB_LEAD}
                  wireId={`${layout.item.id}-ground-${name}`}
                />
              }
              const place = stubPlaces.get(padIndex) ?? { ...pad, lead: PERIPHERAL_STUB_LEAD }
              return <NetStub key={padIndex} {...place} kind="gnd" direction="down" wireId={`${layout.item.id}-ground-${name}`} />
            })}
            {/*
              A lit button's lamp is always on: its minus pad to ground, its
              plus pad to its rail, or for a bare LED through the series
              resistor drawn with the part (PeripheralGraphics).
            */}
            {lamp && (
              <g data-button-lamp={layout.item.id}>
                <NetStub {...peripheralPadPoint(layout, lamp.negative)} kind="gnd" direction="down" lead={PERIPHERAL_STUB_LEAD} wireId={`${layout.item.id}-lamp-ground`} />
                {lampFeedResistor ? (
                  <>
                    {([
                      [`${layout.item.title} ${lamp.feed.positivePad} · to the ${ohmsLabel(lampFeedResistor.ohms)} lamp resistor`, lampFeedResistor.padLead, 'in'],
                      [`${ohmsLabel(lampFeedResistor.ohms)} lamp resistor · to +5V`, lampFeedResistor.supplyLead, 'out'],
                    ] as const).map(([tip, d, part]) => (
                      <HoverWire key={part} tip={tip} data-wire={`${layout.item.id}-lamp-${part}`} d={d} className={styles.powerWire} />
                    ))}
                    <NetStub {...lampFeedResistor.supply} kind={lamp.feed.rail} direction="down" lead={PERIPHERAL_STUB_LEAD} wireId={`${layout.item.id}-lamp-supply`} />
                  </>
                ) : (
                  // One step deeper than its neighbours, so its caption clears theirs.
                  <NetStub {...peripheralPadPoint(layout, lamp.positive)} kind={lamp.feed.rail} direction="down" lead={PERIPHERAL_STUB_LEAD + CHANNEL_SELECT_STUB_DROP} wireId={`${layout.item.id}-lamp-supply`} />
                )}
              </g>
            )}
            {/*
              A microphone's channel-select pad picks its I2S slot by being tied
              to ground, so it carries the same ground symbol as the GND pad
              rather than a drawn strap between the two — one net, one symbol,
              per the common-net rule the callout states. A longer lead keeps
              its qualifying label off the plain GND label beside it.
            */}
            {channelSelectPad && (
              <NetStub
                x={channelSelectPad.x}
                y={channelSelectPad.y}
                kind="gnd"
                direction="down"
                lead={PERIPHERAL_STUB_LEAD + CHANNEL_SELECT_STUB_DROP}
                label="GND (LEFT)"
                wireId={`${layout.item.id}-channel-select`}
                wireRole="channel-select"
              />
            )}
            {/*
              A 5 V receiver's RO reaches RX through a divider: down out of the
              pad and left through 1 kΩ to the junction the RX wire climbs to,
              then 2 kΩ on to ground. The resistor bodies are drawn with the
              module; these are the leads between them.
            */}
            {/*
              A bare 1-Wire probe's DATA line idles high through a 4.7 kΩ
              resistor to 3.3 V: down out of the pad to the junction the
              controller wire climbs to, then right through the resistor to the
              3.3 V symbol. The resistor body is drawn with the module.
            */}
            {pullUp && layers.signalWires && (
              <g data-data-pull-up={layout.item.id}>
                {([
                  [`${layout.item.title} DATA · to the junction`, `M${pullUp.dataPad.x} ${pullUp.dataPad.y}V${pullUp.y}`, 'data'],
                  ['DATA junction · to the 4.7 kΩ pull-up', `M${pullUp.junction.x} ${pullUp.y}H${pullUp.resistorX}`, 'in'],
                  ['4.7 kΩ pull-up · to 3V3', `M${pullUp.resistorX + DIVIDER_RESISTOR_W} ${pullUp.y}H${pullUp.supply.x}`, 'out'],
                ] as const).map(([tip, d, part]) => (
                  <HoverWire
                    key={part}
                    tip={tip}
                    data-wire={`${layout.item.id}-pull-up-${part}`}
                    d={d}
                    className={dividerActive ? styles.signalWire : styles.dimWire}
                    style={dividerActive && pullUpColor ? { stroke: pullUpColor } : undefined}
                  />
                ))}
                <circle data-pull-up-junction="true" cx={pullUp.junction.x} cy={pullUp.junction.y} r={3} style={pullUpColor ? { fill: pullUpColor } : undefined} />
                <NetStub x={pullUp.supply.x} y={pullUp.supply.y} kind="v3v3" direction="down" lead={PERIPHERAL_STUB_LEAD} wireId={`${layout.item.id}-pull-up-3v3`} />
              </g>
            )}
            {divider && layers.signalWires && (
              <g data-receive-divider={layout.item.id}>
                {([
                  [`${layout.item.title} RO · to the 1 kΩ`, `M${divider.roPad.x} ${divider.roPad.y}V${divider.y}H${divider.seriesX + DIVIDER_RESISTOR_W}`, 'ro'],
                  ['1 kΩ · to the RX junction', `M${divider.seriesX} ${divider.y}H${divider.junction.x}`, 'series'],
                  ['RX junction · to the 2 kΩ', `M${divider.junction.x} ${divider.y}H${divider.shuntX + DIVIDER_RESISTOR_W}`, 'junction'],
                  ['2 kΩ · to GND', `M${divider.shuntX} ${divider.y}H${divider.ground.x}`, 'shunt'],
                ] as const).map(([tip, d, part]) => (
                  // Each lead stops at a resistor's end, so no wire is drawn
                  // across a resistor body whichever layer paints last.
                  <HoverWire
                    key={part}
                    tip={tip}
                    data-wire={`${layout.item.id}-divider-${part}`}
                    d={d}
                    className={dividerActive ? styles.signalWire : styles.dimWire}
                    style={dividerActive && dividerColor ? { stroke: dividerColor } : undefined}
                  />
                ))}
                <circle data-divider-junction="true" cx={divider.junction.x} cy={divider.junction.y} r={3} style={dividerColor ? { fill: dividerColor } : undefined} />
                <NetStub x={divider.ground.x} y={divider.ground.y} kind="gnd" direction="down" lead={PERIPHERAL_STUB_LEAD} wireId={`${layout.item.id}-divider-ground`} />
              </g>
            )}
          </g>
        })}
        {providerWires.map(({ link, path }) => {
          const active = selectedItemId === 'controller' || isSelected(link.consumer.id) || isSelected(link.provider.id)
          const color = signalPresentation({ id: link.id, itemId: link.consumer.id, pinLabel: '', useLabel: '' }).color
          const from = peripheralPadLabel(link.consumer, link.consumerPad)
          return <HoverWire
            key={link.id}
            tip={`${link.consumer.title} ${from} · ${link.provider.title} ${link.line.pinLabel}`}
            data-wire={link.id}
            data-provider-wire={link.provider.id}
            d={path}
            className={active ? styles.signalWire : styles.dimWire}
            style={active ? { stroke: color } : undefined}
          />
        })}
        {layers.levelShifter && shifter && Array.from({ length: levelShifterChipCount(lines.length, shifter) }, (_, chipIndex) => {
          const usedChannels = Math.min(shifter.channels, lines.length - (chipIndex * shifter.channels))
          const vccPoint = levelShifterSupplyPoint(shifter, chipIndex, 'vcc')
          const groundPoint = levelShifterSupplyPoint(shifter, chipIndex, 'gnd')
          return <g key={`level-shifter-wires-${chipIndex}`}>
            <NetStub x={vccPoint.x} y={vccPoint.y} kind="v5" direction="right" wireId={`level-shifter-${chipIndex + 1}-vcc`} />
            <NetStub x={groundPoint.x} y={groundPoint.y} kind="gnd" direction="left" lead={26} wireId={`level-shifter-${chipIndex + 1}-ground`} />
            <LevelShifterBypass shifter={shifter} chipIndex={chipIndex} />
            {levelShifterTiePoints(shifter, chipIndex, usedChannels).map((tie) => (
              <NetStub
                key={`tie-${tie.label}`}
                x={tie.point.x}
                y={tie.point.y}
                kind={tie.kind}
                direction={tie.point.side === 'left' ? 'left' : 'right'}
                lead={tie.point.side === 'left' ? 26 : undefined}
                wireId={`level-shifter-${chipIndex + 1}-tie-${tie.label}`}
              />
            ))}
            {Array.from({ length: usedChannels }, (_, channelIndex) => {
              const oePoint = levelShifterTerminalPoint(shifter, (chipIndex * shifter.channels) + channelIndex, 'oe')
              // A chip with one /OE for every channel (the 74HCT245) gets one stub.
              const oePad = shifter.spec.channelPads[channelIndex].oe
              if (shifter.spec.channelPads.slice(0, channelIndex).some((pads) => pads.oe === oePad)) return null
              // /OE ties low. Four identical cross-canvas runs per chip carried no
              // information beyond that, so each becomes a stub on its own pin side.
              return <NetStub
                key={channelIndex}
                x={oePoint.x}
                y={oePoint.y}
                kind="gnd"
                direction={oePoint.side === 'left' ? 'left' : 'right'}
                lead={oePoint.side === 'left' ? 26 : undefined}
                wireId={`level-shifter-${chipIndex + 1}-oe-${channelIndex + 1}`}
              />
            })}
          </g>
        })}
        {/*
          Source ends of the two rails the controller supplies, so each net
          still shows both ends. Each stub points away from the rail its pad is
          on — these were hardcoded left/right for the first board's pad
          placement, so a board whose 3V3 sits on the other rail aimed its stub
          into the board and had it painted over by the render.
        */}
        {/* A custom board lacking a declared rail draws no stub for it: its
            absence is reported, never placed at a stock board's pad. */}
        {controllerGround && <NetStub x={controllerGround.x} y={controllerGround.y} kind="gnd" direction={controllerGround.side} lead={26} wireId="controller-common-ground" />}
        {usesThreeVolt && controller3v3 && <NetStub x={controller3v3.x} y={controller3v3.y} kind="v3v3" direction={controller3v3.side} lead={26} wireId="controller-3v3-rail" />}
      </g>

      {layers.levelShifter && (shifter || outputLayouts.some((layout) => outputDataDirect(layout.item))) && outputLayouts.length > 0 && <g filter={shadowFilter}>
        {lines.map((line) => (
          <g key={`${line.item.id}-${line.kind}-resistor`} {...{ [`data-${line.kind}-resistor-for`]: line.item.id }} transform={`translate(${dataResistorX(line.layout.x)} ${lineTerminalY(line) - (DATA_RESISTOR_HEIGHT / 2)})`}>
            {/* On the incoming data wire, clear of the strip's GND stub label that
                sits above the resistor at the LED terminals. */}
            <text x={-6} y={(DATA_RESISTOR_HEIGHT / 2) - 5} textAnchor="end" className={styles.physicalComponentLabel} style={{ fontSize: 12 }}>330Ω</text>
            <image
              data-component-render="330ohm-blue-axial-resistor"
              href={resistorRender}
              x="0"
              y="0"
              width={DATA_RESISTOR_WIDTH}
              height={DATA_RESISTOR_HEIGHT}
              preserveAspectRatio="xMidYMid meet"
              className={styles.physicalBoardRender}
            />
          </g>
        ))}
        {shifter && Array.from({ length: levelShifterChipCount(lines.length, shifter) }, (_, chipIndex) => {
          const chipY = levelShifterChipY(shifter, chipIndex * shifter.channels)
          const usedChannels = Math.min(shifter.channels, lines.length - (chipIndex * shifter.channels))
          const vccPoint = levelShifterSupplyPoint(shifter, chipIndex, 'vcc')
          const groundPoint = levelShifterSupplyPoint(shifter, chipIndex, 'gnd')
          const shifterRender = partRenderSrc(shifter.partId)
          // Tied pads (DIR, a spare channel's input and /OE) are drawn by their tie, not as a channel terminal.
          const chipTies = levelShifterTiePoints(shifter, chipIndex, usedChannels)
          const tied = new Set(chipTies.map((tie) => tie.label))
          return <g key={`level-shifter-${chipIndex}`} transform={`translate(${LEVEL_SHIFTER_X} ${chipY})`}>
            <text x={LEVEL_SHIFTER_WIDTH / 2} y="-14" textAnchor="middle" className={styles.physicalComponentLabel}>{shifter.name} level shifter {chipIndex + 1}</text>
            {shifterRender && <image data-component-render={shifter.partId} href={shifterRender} x={shifter.render.x} y={shifter.render.y} width={shifter.render.width} height={shifter.render.height} preserveAspectRatio="xMidYMid meet" className={styles.physicalBoardRender} />}
            <path
              data-level-shifter-pin-lead={`level-shifter-${chipIndex + 1}-vcc`}
              d={levelShifterPinLeadPath(shifter, vccPoint, chipY)}
              className={styles.powerWire}
            />
            <path
              data-level-shifter-pin-lead={`level-shifter-${chipIndex + 1}-gnd`}
              d={levelShifterPinLeadPath(shifter, groundPoint, chipY)}
              className={styles.groundWire}
            />
            <g data-terminal={`level-shifter-${chipIndex + 1}-vcc`}>
              <circle cx={vccPoint.x - LEVEL_SHIFTER_X} cy={vccPoint.y - chipY} r="6" fill="#d84938" stroke="#ffd1d7" strokeWidth="2" />
              <text x={vccPoint.x - LEVEL_SHIFTER_X - 12} y={vccPoint.y - chipY + 4} textAnchor="end" className={styles.physicalChipLabel}>{levelShifterPinLabel(shifter, shifter.spec.vccPad)}</text>
            </g>
            {chipTies.map((tie) => {
              const x = tie.point.x - LEVEL_SHIFTER_X
              const y = tie.point.y - chipY
              const left = tie.point.side === 'left'
              return <g key={`tie-${tie.label}`} data-terminal={`level-shifter-${chipIndex + 1}-tie-${tie.label}`}>
                <path d={levelShifterPinLeadPath(shifter, tie.point, chipY)} className={tie.kind === 'v5' ? styles.powerWire : styles.groundWire} />
                <circle cx={x} cy={y} r="5" fill={tie.kind === 'v5' ? '#d84938' : '#202425'} stroke={tie.kind === 'v5' ? '#ffd1d7' : '#f2c766'} strokeWidth="2" />
                <text x={x + (left ? 12 : -12)} y={y + 4} textAnchor={left ? 'start' : 'end'} className={styles.physicalChipLabel}>{levelShifterPinLabel(shifter, tie.label)}</text>
              </g>
            })}
            {Array.from({ length: shifter.channels }, (_, channelIndex) => {
              const lineIndex = (chipIndex * shifter.channels) + channelIndex
              const inputPoint = levelShifterTerminalPoint(shifter, lineIndex, 'a')
              const outputPoint = levelShifterTerminalPoint(shifter, lineIndex, 'y')
              const oePoint = levelShifterTerminalPoint(shifter, lineIndex, 'oe')
              const channelPads = shifter.spec.channelPads[channelIndex]
              const line = lines[lineIndex]
              const connection = lineConnection(line)
              const presentation = connection && signalPresentation(connection)
              const active = selectedItemId === 'controller' || isSelected(line?.item.id)
              const signalLeadClass = active ? styles.signalWire : styles.dimWire
              const signalLeadStyle = active && presentation ? { stroke: presentation.color } : undefined
              const terminal = (point: LevelShifterTerminalPoint, label: string) => {
                const x = point.x - LEVEL_SHIFTER_X
                const y = point.y - chipY
                return <><circle cx={x} cy={y} r="5" fill="#d2d5d1" stroke="#465054" strokeWidth="2" /><text x={x + (point.side === 'left' ? 12 : -12)} y={y + 4} textAnchor={point.side === 'left' ? 'start' : 'end'} className={styles.physicalChipLabel}>{label}</text></>
              }
              return <g key={channelIndex}>
                {channelIndex < usedChannels && <>
                  <path
                    data-level-shifter-pin-lead={`level-shifter-${chipIndex + 1}-a${channelIndex + 1}`}
                    d={levelShifterPinLeadPath(shifter, inputPoint, chipY)}
                    className={signalLeadClass}
                    style={signalLeadStyle}
                  />
                  <path
                    data-level-shifter-pin-lead={`level-shifter-${chipIndex + 1}-y${channelIndex + 1}`}
                    d={levelShifterPinLeadPath(shifter, outputPoint, chipY)}
                    className={signalLeadClass}
                    style={signalLeadStyle}
                  />
                  <path
                    data-level-shifter-pin-lead={`level-shifter-${chipIndex + 1}-oe${channelIndex + 1}`}
                    d={levelShifterPinLeadPath(shifter, oePoint, chipY)}
                    className={styles.groundWire}
                  />
                </>}
                {!tied.has(channelPads.in) && <g data-terminal={`level-shifter-${chipIndex + 1}-a${channelIndex + 1}`}>{terminal(inputPoint, levelShifterPinLabel(shifter, channelPads.in))}</g>}
                <g data-terminal={`level-shifter-${chipIndex + 1}-y${channelIndex + 1}`}>{terminal(outputPoint, levelShifterPinLabel(shifter, channelPads.out))}</g>
                {!tied.has(channelPads.oe) && <g data-terminal={`level-shifter-${chipIndex + 1}-oe${channelIndex + 1}`}>{terminal(oePoint, levelShifterPinLabel(shifter, channelPads.oe))}</g>}
              </g>
            })}
            <g data-terminal={`level-shifter-${chipIndex + 1}-gnd`}>
              <circle cx={groundPoint.x - LEVEL_SHIFTER_X} cy={groundPoint.y - chipY} r="6" fill="#202425" stroke="#f2c766" strokeWidth="2" />
              <text x={groundPoint.x - LEVEL_SHIFTER_X + 12} y={groundPoint.y - chipY + 4} className={styles.physicalChipLabel}>{levelShifterPinLabel(shifter, shifter.spec.gndPad)}</text>
            </g>
          </g>
        })}
      </g>}

      {/* The callout follows the stubs, not the PSU zones — a section sheet that
          drops power still draws net symbols and must still explain them. */}
      {(layouts.length > 0 || batteryLayout) && (
        <CommonNetCallout
          x={320}
          y={showPowerDistribution
            ? powerSectionY - COMMON_NET_CALLOUT_HEIGHT - COMMON_NET_CALLOUT_GAP
            : diagramContentBottom(items, layers) + COMMON_NET_CALLOUT_GAP}
          width={776}
          powerBelow={showPowerDistribution}
          twelveVolt={usesTwelveVolt}
          twentyFourVolt={usesTwentyFourVolt}
          levelShifter={shifter !== null}
          // Only with no 5 V output: a 5 V zone then powers the shifter, as the connection list says.
          ledHighRail={ledHighRailLabel(outputLayouts.map((layout) => Number(layout.item.facts.nominalVoltage ?? 5)))}
          battery={Boolean(plan.battery)}
        />
      )}
      {batteryLayout && <BatteryAssembly items={items} plan={plan} band={batteryLayout} />}
      {showPowerDistribution && <PowerDistributionSections plan={plan} bands={powerZoneBands(items, plan, layers)} shadowFilter={shadowFilter} />}

      {controllerSupply ? (
        <ControllerConverterGraphic supply={controllerSupply} boardProfile={boardProfile} shadowFilter={shadowFilter} x={(controllerUsb?.x ?? CONTROLLER_SLOT_CENTER_X) - 92} y={592} />
      ) : !controllerUsb && boardProfile.hasUsb === false ? (
        <PowerPinControllerNote boardProfile={boardProfile} x={CONTROLLER_SLOT_CENTER_X - 92} y={592} />
      ) : !controllerUsb ? (
        <CustomControllerPowerNote boardProfile={boardProfile} x={CONTROLLER_SLOT_CENTER_X - 92} y={592} />
      ) : <g filter={shadowFilter} transform={`translate(${controllerUsb.x - 92} 592)`}>
        <rect data-sheet="panel" width="184" height="62" rx="12" fill="#e9ecea" stroke="#879092" strokeWidth="2" />
        <path d="M138 19h30v24h-30l-12-12z" fill="#aeb7ba" stroke="#5f696c" />
        {/* Deliberately does not name the connector type. Board renders are
            visually normalised to USB-C, so a type here would assert something
            the physical board may not have — the render shows the shape and
            the label just marks the controller's power inlet. */}
        <text x="18" y="27" className={styles.physicalComponentLabel}>USB power</text>
        <text x="18" y="46" className={styles.physicalMetaLabel}>controller only</text>
        <HoverWire tip="USB power · controller only" data-wire="controller-usb-power" d={`M92 0V${controllerUsb.y - 592}`} className={styles.logicPowerWire} />
      </g>}

      <g role="button" tabIndex={0} aria-label={`Select ${boardLabel}`} onClick={() => onSelectItem('controller')} onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') onSelectItem('controller') }} className={styles.physicalClickable}>
        {/* A sheet without signal runs shows no signal pins either, so the
            header strip carries only the terminals that sheet actually uses. */}
        <ControllerGraphic boardProfile={boardProfile} connections={layers.signalWires ? controllerConnections : []} selected={selectedItemId === 'controller'} />
      </g>
      {outputLayouts.map((layout) => <g key={layout.item.id} role="button" tabIndex={0} aria-label={`Select ${layout.item.title}`} onClick={() => onSelectItem(layout.item.id)} onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') onSelectItem(layout.item.id) }} className={styles.physicalClickable}><OutputGraphic layout={layout} connection={lineConnection(lines.find((line) => line.layout === layout && line.kind === 'data'))} clockConnection={lineConnection(lines.find((line) => line.layout === layout && line.kind === 'clock'))} selected={isSelected(layout.item.id)} plan={plan.outputs.find((entry) => entry.itemId === layout.item.id)} powerPlanBelow={showPowerDistribution} /></g>)}
      {peripheralLayouts.map((layout) => <g key={layout.item.id} role="button" tabIndex={0} aria-label={`Select ${layout.item.title}`} onClick={() => onSelectItem(layout.item.id)} onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') onSelectItem(layout.item.id) }} className={styles.physicalClickable}><InputGraphic layout={layout} connections={connections.filter((connection) => connection.itemId === layout.item.id)} selected={isSelected(layout.item.id)} /></g>)}

      {layers.signalWires && peripheralLayouts.map((target) => {
        const sourceItem = amplifierSourceItem(target.item, items)
        const source = peripheralLayouts.find((layout) => layout.item === sourceItem)
        if (!source) return null
        const outputPads = analogAudioPads(source.item, 'out')
        const inputPads = analogAudioPads(target.item, 'in')
        if (!outputPads || !inputPads) return null
        const active = selectedItemId === 'controller' || isSelected(source.item.id) || isSelected(target.item.id)
        return <g key={target.item.id} data-audio-chain={target.item.id} className={styles.physicalWires}>
          {outputPads.map((padIndex, index) => {
            const start = peripheralPadPoint(source, padIndex)
            const end = peripheralPadPoint(target, inputPads[index])
            const exitY = source.y + source.height - 16 - index * 8
            const corridorX = target.x + target.width + 10 + index * 8
            const entryY = target.y + PERIPHERAL_RENDER_H + 32 + index * 8
            const channel = ['L', 'R', 'GND'][index]
            return <HoverWire key={channel}
              data-wire={`${target.item.id}-line-${channel}`}
              tip={`${source.item.title} ${peripheralPadLabel(source.item, padIndex)} · ${target.item.title} ${peripheralPadLabel(target.item, inputPads[index])}`}
              d={`M${start.x} ${start.y}V${exitY}H${corridorX}V${entryY}H${end.x}V${end.y}`}
              className={active ? styles.signalWire : styles.dimWire}
              style={active ? { stroke: ['#9460d4', '#dc4084', '#334b42'][index] } : undefined} />
          })}
          {/* An amplifier with differential inputs prints one signal ground per channel: join them all. */}
          {extraAnalogGroundPads(target.item, inputPads[2]).map((padIndex) => {
            const start = peripheralPadPoint(target, inputPads[2])
            const end = peripheralPadPoint(target, padIndex)
            return <HoverWire key={`ground-${padIndex}`}
              data-wire={`${target.item.id}-line-GND-${padIndex}`}
              tip={`${source.item.title} ground · ${target.item.title} ${peripheralPadLabel(target.item, padIndex)}`}
              d={`M${start.x} ${start.y}V${target.y + PERIPHERAL_RENDER_H + 48}H${end.x}V${end.y}`}
              className={active ? styles.signalWire : styles.dimWire}
              style={active ? { stroke: '#334b42' } : undefined} />
          })}
        </g>
      })}

      <g transform="translate(30 28)">
        <rect data-sheet="panel" width="272" height="68" rx="8" fill="#ffffff" stroke="#d2d4d1" />
        <text x="16" y="24" className={styles.physicalLegendTitle}>GENERATED WIRING PLAN</text>
        <text x="16" y="45" className={styles.physicalLegendMeta}>{manifestItems.length + 1} graph devices · {connections.length} GPIO routes</text>
        <text x="16" y="60" className={styles.physicalLegendMeta}>{plan.ruleSetVersion}</text>
      </g>
      <g transform={`translate(${620 - legendShift} ${canvasHeight - 22})`}>
        <line x1="0" y1="0" x2="28" y2="0" className={styles.powerWire} /><WireLabel x={36} y={4}>{railLegend}</WireLabel>
        <g transform={`translate(${legendShift} 0)`}>
        <line x1="80" y1="0" x2="108" y2="0" className={styles.groundWire} /><WireLabel x={116} y={4}>GND</WireLabel>
        <line x1="166" y1="0" x2="194" y2="0" className={styles.signalWire} /><WireLabel x={202} y={4}>SIGNAL</WireLabel>
        <g transform="translate(292 -8)">
          <g className={styles.groundStubSymbol}>
            <line x1={-6} y1={4} x2={6} y2={4} /><line x1={-4} y1={8} x2={4} y2={8} /><line x1={-1.5} y1={12} x2={1.5} y2={12} />
          </g>
        </g>
        <WireLabel x={306} y={4}>SHARED NET — SEE CALLOUT</WireLabel>
        </g>
      </g>
      </g>
      <WireTooltip ref={wireTooltip} />
    </svg>
  )
}
