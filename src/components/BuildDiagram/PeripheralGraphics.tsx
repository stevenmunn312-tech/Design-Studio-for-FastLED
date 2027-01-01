// Input modules and LED outputs as drawn on the physical assembly diagram.
import type { OutputElectricalPlan } from '../../build/power/electricalPlan'
import type { HardwareManifestItem } from '../../build/hardwareManifest'
import { partRenderSrc, sharedPadsAcrossBoards } from '../../build/parts/partCatalogue'
import buttonModuleRender from '../../assets/components/button-module.webp'
import potentiometerModuleRender from '../../assets/components/potentiometer-module.webp'
import encoderModuleRender from '../../assets/components/encoder-module.webp'
import resistor1kRender from '../../assets/components/1kohm-blue-axial-resistor.webp'
import resistor2kRender from '../../assets/components/2kohm-blue-axial-resistor.webp'
import resistor4k7Render from '../../assets/components/4k7ohm-blue-axial-resistor.webp'
import resistor330Render from '../../assets/components/330ohm-blue-axial-resistor.webp'
import { ohmsLabel } from '../../build/parts/manifest/lampBlock'
import styles from './BuildDiagramWorkspace.module.css'
import { NetStub } from './netStubs'
import { railNetLabel } from '../../build/power/ledRail'
import { HoverWire } from './wireHover'
import {
  type ItemLayout,
  peripheralPadLabel,
  peripheralPowerPadIndex,
  peripheralChannelGroundPadIndexes,
  peripheralGroundPadIndex,
  peripheralHasGround,
  micChannelSelectPadIndex,
  transceiverEnableBridgePads,
  receiveDivider,
  dataPullUp,
  lampResistor,
  peripheralSignalPadIndex,
  peripheralPowerNet,
  stripLeadsCaption,
  mainsSwitchCaption,
  mainsTerminalPoints,
  peripheralPadRadius,
  PERIPHERAL_RENDER_W,
  PART_CAPTION_GAP,
  PART_TITLE_BASELINE,
  OUTPUT_TITLE_BASELINE,
  fitPartTitle,
  peripheralTitleBudget,
  stackedBaselineOffsets,
  DIVIDER_RESISTOR_W,
  DIVIDER_RESISTOR_H,
  PERIPHERAL_RENDER_H,
  peripheralPadPoint,
  outputHasDataExtender,
  OUTPUT_STRIP_CARD_HEIGHT,
  OUTPUT_CARD_HEIGHT,
  DEFAULT_PAD_HOLE_RADIUS,
  outputIsSingleRow,
  positionedStringPoints,
} from './physicalDiagramLayout'
import { outputClockTerminalY } from './wireRouting'
import { LedPixels } from './ControllerGraphic'
import { matrixLedIndex, type ChainEntry, type MatrixFirstRun, type MatrixStartCorner } from '../../state/output/xyLayout'
import {
  type PhysicalDiagramConnection,
  signalPresentation,
  connectionPinLabel,
  formatAmps,
} from './signalPresentation'

/*
 * Modules that predate the catalogue and are still bundled imports rather than
 * `public/parts` assets. Everything else resolves from the part id the item
 * already carries, which is why this list is three entries rather than one per
 * kind — and why adding a part no longer means adding a picture here.
 */
const BUNDLED_RENDERS: Record<string, { href: string; id: string }> = {
  ButtonBank: { href: buttonModuleRender, id: 'button-module' },
  PotInput: { href: potentiometerModuleRender, id: 'potentiometer-module' },
  EncoderInput: { href: encoderModuleRender, id: 'encoder-module' },
}

/**
 * The picture for one manifest item.
 *
 * Derived from the exact module the item names, not from its kind. A kind is a
 * category — four different audio modules share `amplifier`, two OLEDs share
 * `info-display` — so a table keyed by kind can only ever draw one of them, and
 * a kind nobody added a row for draws nothing. Both happened.
 */
function peripheralRender(item: HardwareManifestItem): { href: string; id: string } | null {
  const partId = String(item.facts.partId ?? '')
  const catalogued = partId ? partRenderSrc(partId) : null
  if (catalogued) return { href: catalogued, id: partId }
  return BUNDLED_RENDERS[item.sourceNodeType ?? ''] ?? null
}

/** The series resistor a bare-LED lamp takes, by value (`LAMP_SERIES_OHMS`), as pictured. */
const LAMP_RESISTOR_PICTURES: Readonly<Record<number, { href: string; id: string }>> = {
  330: { href: resistor330Render, id: '330ohm-blue-axial-resistor' },
  1000: { href: resistor1kRender, id: '1kohm-blue-axial-resistor' },
  2000: { href: resistor2kRender, id: '2kohm-blue-axial-resistor' },
  4700: { href: resistor4k7Render, id: '4k7ohm-blue-axial-resistor' },
}

export function InputGraphic({ layout, connections, selected }: { layout: ItemLayout; connections: PhysicalDiagramConnection[]; selected: boolean }) {
  const { x, y, item } = layout
  const render = peripheralRender(item)
  const padLabel = (index: number) => peripheralPadLabel(item, index)
  const powerPadIndex = peripheralPowerPadIndex(item)
  const groundPadIndex = peripheralGroundPadIndex(item)
  const channelSelectPadIndex = micChannelSelectPadIndex(item)
  const enableBridge = transceiverEnableBridgePads(item)
  const divider = receiveDivider(layout)
  const pullUp = dataPullUp(layout)
  const lampSeries = lampResistor(layout)
  const lampSeriesPicture = lampSeries ? LAMP_RESISTOR_PICTURES[lampSeries.ohms] : undefined
  const enableConnection = enableBridge
    ? connections.find((_, index) => peripheralSignalPadIndex(item, index) === enableBridge[1])
    : undefined
  const powerNet = peripheralPowerNet(item)
  const sharedPads = sharedPadsAcrossBoards(String(item.facts.partId ?? ''))
  const stripLeads = stripLeadsCaption(item)
  const mainsCaption = mainsSwitchCaption(item)
  const mainsTerminals = mainsTerminalPoints(layout)
  const coilLabels = Array.isArray(item.facts.coilPadLabels) ? item.facts.coilPadLabels as string[] : null
  const coilTips = Array.isArray(item.facts.coilPadTips) ? item.facts.coilPadTips as string[] : []
  // The photographed modules already draw each plated ring; colour only the
  // drilled hole inside it, at this part's own measured hole size.
  const padRadius = peripheralPadRadius(item)
  const titleLines = fitPartTitle(item.title, peripheralTitleBudget())
  const titleOffsets = stackedBaselineOffsets(-PART_TITLE_BASELINE, titleLines.length)
  const captionY = y + titleOffsets[0] - PART_CAPTION_GAP
  return (
    <g className={selected ? styles.physicalSelected : undefined}>
      <g data-part-title={item.title}>
        {titleLines.map((line, index) => (
          <text key={index} x={x + (PERIPHERAL_RENDER_W / 2)} y={y + titleOffsets[index]} textAnchor="middle" className={styles.physicalComponentLabel}>{line}</text>
        ))}
      </g>
      {/* Keep the line source named even when its module is hidden or its
          analog connector has no measured pad geometry. */}
      {item.facts.stage === 'power' && (item.facts.feed === 'dac' || item.facts.feed === 'dfPlayer') && (
        <text data-line-in-from={String(item.facts.fedBy)} x={x + (PERIPHERAL_RENDER_W / 2)} y={captionY} textAnchor="middle" className={styles.physicalMetaLabel}>
          {`LINE IN ← ${String(item.facts.fedByModule ?? item.facts.fedBy)} LINE OUT`}
        </text>
      )}
      {/* Wires land on the left board; the right board shares them. The
          sheet draws one wire per board pin, so say which lines to bridge. */}
      {sharedPads.length > 0 && (
        <text data-shared-pads={sharedPads.join(',')} x={x + (PERIPHERAL_RENDER_W / 2)} y={captionY} textAnchor="middle" className={styles.physicalMetaLabel}>
          {`RIGHT BOARD SHARES ${sharedPads.join(' · ')}`}
        </text>
      )}
      {/* The bus side goes to the DMX cable, not the controller, so no wire
          on this sheet shows it. Say where each XLR pin lands. */}
      {item.kind === 'dmx-input' && (
        <text data-dmx-cable="true" x={x + (PERIPHERAL_RENDER_W / 2)} y={captionY} textAnchor="middle" className={styles.physicalMetaLabel}>
          XLR 1 → GND · 2 → B · 3 → A
        </text>
      )}
      {/* An RGB strip load sits on the board's output terminals, which no
          controller wire reaches. Say which channel takes each colour lead;
          the strip's + goes to the load supply, as the item's facts say. */}
      {stripLeads !== null && (
        <text data-rgb-strip-leads={stripLeads} x={x + (PERIPHERAL_RENDER_W / 2)} y={captionY} textAnchor="middle" className={styles.physicalMetaLabel}>
          {`STRIP ${stripLeads}`}
        </text>
      )}
      {/* A switch feeding a supply bank: its currents and breaker. The mains
          side is never routed here; the statement is on hover and in the lists. */}
      {mainsCaption !== null && (
        <text data-mains-caption={mainsCaption} x={x + (PERIPHERAL_RENDER_W / 2)} y={captionY} textAnchor="middle" className={styles.physicalMetaLabel}>
          {mainsCaption}
          {typeof item.facts.mainsStatement === 'string' && <title>{item.facts.mainsStatement}</title>}
        </text>
      )}
      {divider && ([
        ['1 kΩ', resistor1kRender, '1kohm-blue-axial-resistor', divider.seriesX],
        ['2 kΩ', resistor2kRender, '2kohm-blue-axial-resistor', divider.shuntX],
      ] as const).map(([value, href, id, left]) => (
        <g key={id} data-divider-resistor={value}>
          <text x={left + (DIVIDER_RESISTOR_W / 2)} y={divider.y - 9} textAnchor="middle" className={styles.physicalComponentLabel}>{value}</text>
          <image
            data-component-render={id}
            href={href}
            x={left}
            y={divider.y - (DIVIDER_RESISTOR_H / 2)}
            width={DIVIDER_RESISTOR_W}
            height={DIVIDER_RESISTOR_H}
            preserveAspectRatio="xMidYMid meet"
            className={styles.physicalBoardRender}
          />
        </g>
      ))}
      {pullUp && (
        <g data-pull-up-resistor="4.7 kΩ">
          <text x={pullUp.resistorX + (DIVIDER_RESISTOR_W / 2)} y={pullUp.y - 9} textAnchor="middle" className={styles.physicalComponentLabel}>4.7 kΩ</text>
          <image
            data-component-render="4k7ohm-blue-axial-resistor"
            href={resistor4k7Render}
            x={pullUp.resistorX}
            y={pullUp.y - (DIVIDER_RESISTOR_H / 2)}
            width={DIVIDER_RESISTOR_W}
            height={DIVIDER_RESISTOR_H}
            preserveAspectRatio="xMidYMid meet"
            className={styles.physicalBoardRender}
          />
        </g>
      )}
      {lampSeries && lampSeriesPicture && (
        <g data-lamp-resistor={lampSeries.ohms}>
          {/* Below the resistor: above it sit the pads' ground captions. */}
          <text x={lampSeries.resistorX + (DIVIDER_RESISTOR_W / 2)} y={lampSeries.y + (DIVIDER_RESISTOR_H / 2) + 12} textAnchor="middle" className={styles.physicalComponentLabel}>{ohmsLabel(lampSeries.ohms)}</text>
          <image
            data-component-render={lampSeriesPicture.id}
            href={lampSeriesPicture.href}
            x={lampSeries.resistorX}
            y={lampSeries.y - (DIVIDER_RESISTOR_H / 2)}
            width={DIVIDER_RESISTOR_W}
            height={DIVIDER_RESISTOR_H}
            preserveAspectRatio="xMidYMid meet"
            className={styles.physicalBoardRender}
          />
        </g>
      )}
      {render && (
        <image
          data-component-render={render.id}
          href={render.href}
          x={x}
          y={y}
          width={PERIPHERAL_RENDER_W}
          height={PERIPHERAL_RENDER_H}
          preserveAspectRatio="xMidYMid meet"
          className={styles.physicalBoardRender}
        />
      )}
      {/* The layout maps semantic power, signal, and ground roles onto the
          photographed pad order for each module variant. */}
      {powerPadIndex !== null && (
        <g data-terminal={`${item.id}-3v3`}>
          <circle cx={peripheralPadPoint(layout, powerPadIndex).x} cy={peripheralPadPoint(layout, powerPadIndex).y} r={padRadius} className={`${styles.peripheralPowerTerminal} ${styles.photoTerminalFill}`} />
          <title>{powerNet === 'v12' ? 'VCC · 12V, from a separate amplifier supply' : powerNet === 'v24' ? 'VCC · 24V, from a separate supply' : powerNet === 'v5' ? 'VCC · 5V' : 'VCC · 3V3'}</title>
        </g>
      )}
      {connections.map((connection, index) => {
        const padIndex = peripheralSignalPadIndex(item, index)
        const point = peripheralPadPoint(layout, padIndex)
        const presentation = signalPresentation(connection)
        return (
          <g key={connection.id} data-terminal={`${item.id}-${connection.id}`} data-signal-role={presentation.role}>
            <circle cx={point.x} cy={point.y} r={padRadius} className={`${styles.peripheralSignalTerminal} ${styles.photoTerminalFill}`} style={{ fill: presentation.color }} />
            <title>{padLabel(padIndex)} · {connectionPinLabel(connection)}</title>
          </g>
        )
      })}
      {peripheralHasGround(item) && (
        <g data-terminal={`${item.id}-gnd`}>
          <circle
            cx={peripheralPadPoint(layout, groundPadIndex).x}
            cy={peripheralPadPoint(layout, groundPadIndex).y}
            r={padRadius}
            className={`${styles.peripheralGroundTerminal} ${styles.photoTerminalFill}`}
          />
          <title>GND</title>
        </g>
      )}
      {/* Mains terminals are labelled where they sit, with no conductor drawn
          from them: mains wiring is for a licensed electrician. */}
      {mainsTerminals.map((terminal) => (
        <g key={terminal.label} data-mains-terminal={terminal.label}>
          <circle cx={terminal.x} cy={terminal.y} r={padRadius + 1.5} fill="none" stroke="#c98a5a" strokeWidth="2" />
          <text x={terminal.x} y={terminal.y - padRadius - 4} textAnchor="middle" className={styles.physicalMetaLabel}>{terminal.label}</text>
          <title>{terminal.label} · mains terminal, not routed here. {String(item.facts.mainsStatement ?? '')}</title>
        </g>
      ))}
      {/* A contactor's coil: each terminal's low-voltage lead and what it meets.
          A1 leaves past the top edge and A2 past the bottom, clear of the
          mains screws beside them, then runs out to its label. */}
      {coilLabels && coilLabels.map((label, padIndex) => {
        const point = peripheralPadPoint(layout, padIndex)
        const endX = x + 58
        const edgeY = point.y < y + (PERIPHERAL_RENDER_H / 2) ? y + 3 : y + PERIPHERAL_RENDER_H - 3
        return (
          <g key={label} data-coil-terminal={padLabel(padIndex)}>
            <HoverWire tip={coilTips[padIndex] ?? label} data-wire={`${item.id}-coil-${padIndex}`} d={`M${point.x} ${point.y}V${edgeY}H${endX}`} className={styles.signalWire} style={{ fill: 'none' }} />
            <circle cx={point.x} cy={point.y} r={padRadius} className={`${styles.peripheralSignalTerminal} ${styles.photoTerminalFill}`} />
            <text x={endX - 4} y={edgeY + 3} textAnchor="end" className={styles.physicalMetaLabel}>{label}</text>
          </g>
        )
      })}
      {/* Each numbered GND returns its own channel, so each is drawn as ground. */}
      {peripheralChannelGroundPadIndexes(item).map((padIndex) => (
        <g key={padIndex} data-terminal={`${item.id}-gnd-${padLabel(padIndex)}`}>
          <circle
            cx={peripheralPadPoint(layout, padIndex).x}
            cy={peripheralPadPoint(layout, padIndex).y}
            r={padRadius}
            className={`${styles.peripheralGroundTerminal} ${styles.photoTerminalFill}`}
          />
          <title>{padLabel(padIndex)} · GND</title>
        </g>
      ))}
      {/* A microphone's channel-select pad carries no GPIO, so it is not one of
          the item's connections and needs drawing beside them. */}
      {channelSelectPadIndex !== null && (
        <g data-terminal={`${item.id}-channel-select`} data-channel-select-pad={padLabel(channelSelectPadIndex)}>
          <circle
            cx={peripheralPadPoint(layout, channelSelectPadIndex).x}
            cy={peripheralPadPoint(layout, channelSelectPadIndex).y}
            r={padRadius}
            className={`${styles.peripheralGroundTerminal} ${styles.photoTerminalFill}`}
          />
          <title>{padLabel(channelSelectPadIndex)} · GND for left channel</title>
        </g>
      )}
      {/* RE has no GPIO of its own: a short jumper ties it to DE, so the one
          enable wire drives both. Drawn in the enable wire's colour, arching
          over the board side of the pads: the controller's wires arrive from
          below, and a bridge dipping under them read as a hook on DE. */}
      {enableBridge && (() => {
        const re = peripheralPadPoint(layout, enableBridge[0])
        const de = peripheralPadPoint(layout, enableBridge[1])
        const color = enableConnection ? signalPresentation(enableConnection).color : undefined
        const arch = Math.min(re.y, de.y) - (padRadius * 3)
        return (
          <g data-terminal={`${item.id}-enable-bridge`} data-enable-bridge={`${padLabel(enableBridge[0])}-${padLabel(enableBridge[1])}`}>
            <HoverWire
              tip={`${padLabel(enableBridge[0])} bridged to ${padLabel(enableBridge[1])} · one enable GPIO drives both`}
              data-wire={`${item.id}-enable-bridge`}
              d={`M ${re.x} ${re.y} C ${re.x} ${arch} ${de.x} ${arch} ${de.x} ${de.y}`}
              className={styles.signalWire}
              style={{ fill: 'none', ...(color ? { stroke: color } : {}) }}
            />
            <circle cx={re.x} cy={re.y} r={padRadius} className={`${styles.peripheralSignalTerminal} ${styles.photoTerminalFill}`} style={color ? { fill: color } : undefined} />
          </g>
        )
      })()}
    </g>
  )
}

/** Clears the TX DATA caption and the RX wire's turn on either side of the pair's render. */
const EXTENDER_RENDER_INSET = 40

/** A positioned string pictured where its LEDs hang: the wire as a polyline
 *  through the LED points, the LEDs as dots, the span in millimetres below. */
function PositionedString({ points, item }: { points: Array<[number, number]>; item: HardwareManifestItem }) {
  const span = item.facts.spanMm as { widthMm: number; heightMm: number } | undefined
  const path = points.map(([px, py], index) => `${index === 0 ? 'M' : 'L'}${px.toFixed(1)} ${py.toFixed(1)}`).join(' ')
  const bottom = Math.max(...points.map(([, py]) => py))
  return (
    <g data-positioned-string={points.length} data-span-mm={span ? `${span.widthMm}x${span.heightMm}` : undefined}>
      <path d={path} fill="none" stroke="#515759" strokeWidth="1.5" strokeLinejoin="round" />
      {points.map(([px, py], index) => (
        <circle key={index} cx={px} cy={py} r="2.2" fill="#f2f4e6" />
      ))}
      {span && (
        <text x={points.reduce((sum, [px]) => sum + px, 0) / points.length} y={Math.min(bottom + 14, 160)} textAnchor="middle" className={styles.physicalMetaLabel}>
          {span.widthMm} × {span.heightMm} mm
        </text>
      )}
    </g>
  )
}

const SAMPLE_GRID = 4
const SAMPLE_PITCH = 128 / SAMPLE_GRID

function compassWord(dx: number, dy: number): string {
  return dx > 0 ? 'right' : dx < 0 ? 'left' : dy > 0 ? 'down' : 'up'
}

/**
 * Where the data-in wire meets a matrix and which way the first run goes,
 * drawn over the card's sample grid.
 *
 * The ringed LED and its arrow come from `dataIn`, which the manifest reads
 * back from the firmware's own XY table, so they hold for tiled, rotated and
 * custom-mapped matrices and for each lane of a split chain. A plain matrix
 * also gets its whole order traced through the sample grid by
 * `matrixLedIndex`, the rule that table is built from, so a zig-zag reads as a
 * zig-zag. The sample is four by four whatever the real size: it shows the
 * order, not the count.
 */
function MatrixDataEntry({ item, x, y, color }: { item: HardwareManifestItem; x: number; y: number; color: string }) {
  const entry = item.facts.dataIn as ChainEntry | undefined
  if (!entry) return null
  const centre = (cell: number) => (cell * SAMPLE_PITCH) + (SAMPLE_PITCH / 2)
  const startX = x + centre(entry.x * (SAMPLE_GRID - 1))
  const startY = y + centre(entry.y * (SAMPLE_GRID - 1))
  const moves = entry.dx !== 0 || entry.dy !== 0
  // The arrow covers the first run of the sample: from LED 0 to the far edge,
  // three cells from a corner. A custom map may start mid-grid or head for an
  // edge it is already on, so the arrow is cut to stay on the panel.
  const room = (at: number, step: number) => step > 0 ? (SAMPLE_GRID - 1) * (1 - at) : step < 0 ? (SAMPLE_GRID - 1) * at : Infinity
  const reach = Math.max(0.6, Math.min(room(entry.x, entry.dx), room(entry.y, entry.dy), SAMPLE_GRID - 1)) * SAMPLE_PITCH
  const tipX = startX + (entry.dx * reach)
  const tipY = startY + (entry.dy * reach)
  // An arrowhead as a plain triangle, so the exported SVG needs no marker defs.
  const head = `${tipX},${tipY} ${tipX - (entry.dx * 9) - (entry.dy * 5)},${tipY - (entry.dy * 9) - (entry.dx * 5)} ${tipX - (entry.dx * 9) + (entry.dy * 5)},${tipY - (entry.dy * 9) + (entry.dx * 5)}`
  const corner = `${entry.y <= 0.5 ? 'top' : 'bottom'}-${entry.x <= 0.5 ? 'left' : 'right'}`
  const wiring = item.facts.layout === 'matrix' && item.facts.laneCount === undefined && typeof item.facts.startCorner === 'string'
    ? {
        serpentine: item.facts.serpentine === true,
        startCorner: item.facts.startCorner as MatrixStartCorner,
        firstRun: item.facts.firstRun as MatrixFirstRun,
      }
    : null
  const order: Array<[number, number]> = []
  if (wiring) {
    for (let cy = 0; cy < SAMPLE_GRID; cy += 1) {
      for (let cx = 0; cx < SAMPLE_GRID; cx += 1) {
        order[matrixLedIndex(cx, cy, SAMPLE_GRID, SAMPLE_GRID, wiring)] = [x + centre(cx), y + centre(cy)]
      }
    }
  }
  // A zig-zag is one unbroken line. Runs that all go the same way are drawn
  // apart: the return lead between them is not part of the LED order.
  const strokes = !wiring
    ? []
    : wiring.serpentine
      ? [order]
      : Array.from({ length: SAMPLE_GRID }, (_, run) => order.slice(run * SAMPLE_GRID, (run + 1) * SAMPLE_GRID))
  return (
    <g
      data-matrix-data-in={corner}
      data-matrix-first-run={moves ? (entry.dx !== 0 ? 'horizontal' : 'vertical') : undefined}
      pointerEvents="none"
    >
      <title>{`LED 0 · data in at the ${corner} corner${moves ? `, first run going ${compassWord(entry.dx, entry.dy)}` : ''}`}</title>
      {strokes.map((points, index) => (
        <polyline key={index} data-matrix-run={index} points={points.map(([px, py]) => `${px},${py}`).join(' ')} fill="none" stroke={color} strokeWidth="1.5" strokeOpacity="0.85" strokeLinejoin="round" />
      ))}
      {moves && <line x1={startX} y1={startY} x2={tipX - (entry.dx * 6)} y2={tipY - (entry.dy * 6)} stroke={color} strokeWidth="3" strokeLinecap="round" />}
      {moves && <polygon points={head} fill={color} />}
      <circle cx={startX} cy={startY} r="8" fill="#15191a" stroke={color} strokeWidth="2.5" />
      {/* A style, not a fill attribute, which any sheet rule for text would beat. */}
      <text x={startX} y={startY + 3.5} textAnchor="middle" style={{ fontSize: 10, fontWeight: 700, fill: '#ffffff' }}>0</text>
    </g>
  )
}

export function OutputGraphic({ layout, connection, clockConnection, selected, plan, powerPlanBelow }: { layout: ItemLayout; connection?: PhysicalDiagramConnection; clockConnection?: PhysicalDiagramConnection; selected: boolean; plan?: OutputElectricalPlan; powerPlanBelow: boolean }) {
  const { x, y, width, height, item } = layout
  const presentation = connection ? signalPresentation(connection) : { role: 'data', color: '#24963e' }
  const singleRow = outputIsSingleRow(item)
  const positioned = positionedStringPoints(item, { x: x + ((width - 128) / 2), y: y + 18, width: 128, height: 128 })
  const dataOffset = singleRow ? 34 : 66
  const groundOffset = singleRow ? 18 : 34
  const powerOffset = singleRow ? 50 : 98
  const backupOffset = singleRow ? 66 : 114
  // The LED rail, named by its own voltage: +5V, +12V, +24V.
  const railVolts = Number(item.facts.nominalVoltage ?? 5)
  const railKind = railVolts > 5.5 ? 'v12' as const : 'v5' as const
  const railLabel = railNetLabel(railVolts)
  const railId = `${Number(railVolts.toFixed(1))}v`
  // A WS2815's backup data input, tied to the card's GND at the first pixel.
  const backupData = typeof item.facts.backupDataInput === 'string' ? item.facts.backupDataInput : undefined
  const extender = outputHasDataExtender(item)
  const baseHeight = singleRow ? OUTPUT_STRIP_CARD_HEIGHT : OUTPUT_CARD_HEIGHT
  const extenderY = y + baseHeight + 8
  const extenderPartId = extender ? String(item.facts.dataLinkPartId) : ''
  const extenderRender = extenderPartId ? partRenderSrc(extenderPartId) : null
  const maxDistanceFeet = Math.round(Number(item.facts.dataLinkMaxDistanceMeters ?? 0) * 3.28084)
  const linkConductors = Array.isArray(item.facts.dataLinkConductors) ? item.facts.dataLinkConductors.map(String) : []
  const titleLines = fitPartTitle(item.title, width)
  const titleOffsets = stackedBaselineOffsets(-OUTPUT_TITLE_BASELINE, titleLines.length)
  return (
    <g data-output-card={item.id} className={selected ? styles.physicalSelected : undefined}>
      <g data-part-title={item.title}>
        {titleLines.map((line, index) => (
          <text key={index} x={x + (width / 2)} y={y + titleOffsets[index]} textAnchor="middle" className={styles.physicalComponentLabel}>{line}</text>
        ))}
      </g>
      <text x={x + (width / 2)} y={y - 14} textAnchor="middle" className={styles.physicalMetaLabel}>{item.subtitle}</text>
      <rect x={x} y={y} width={width} height={height} rx="8" fill="#202426" stroke={selected ? '#1fa5ad' : '#0f1213'} strokeWidth={selected ? 4 : 2} />
      <rect x={x + 18} y={y + (singleRow ? 10 : 12)} width={width - 30} height={singleRow ? 48 : 140} fill="#15191a" stroke="#515759" />
      {positioned
        ? <PositionedString points={positioned} item={item} />
        : singleRow
          ? <LedPixels x={x + ((width - 128) / 2)} y={y + 18} width={128} height={32} singleRow />
          : <LedPixels x={x + ((width - 128) / 2)} y={y + 18} width={128} height={128} />}
      {!positioned && !singleRow && <MatrixDataEntry item={item} x={x + ((width - 128) / 2)} y={y + 18} color={presentation.color} />}
      <NetStub x={x} y={y + groundOffset} kind="gnd" direction="left" wireId={`${item.id}-led-ground-net`} />
      <NetStub x={x} y={y + powerOffset} kind={railKind} direction="left" wireId={`${item.id}-led-${railId}-net`} label={railLabel} />
      <g data-terminal={`${item.id}-gnd`}>
        <circle cx={x} cy={y + groundOffset} r="5" fill="#202425" stroke="#f2c766" strokeWidth="2" />
        <title>LED GND · common ground</title>
      </g>
      <g data-terminal={`${item.id}-${railId}`}>
        <circle cx={x} cy={y + powerOffset} r="5" fill="#d84938" stroke="#ffd1d7" strokeWidth="2" />
        <title>{`LED ${railLabel} · fused supply`}</title>
      </g>
      {backupData && (
        <g data-terminal={`${item.id}-${backupData.toLowerCase()}`} data-backup-data-tie={backupData}>
          {/* Its own pad on the card edge, below the power pad, tied to the
              common ground by symbol: the strip's first pixel has no earlier
              pixel to feed it. */}
          <NetStub x={x} y={y + backupOffset} kind="gnd" direction="left" wireId={`${item.id}-backup-data-ground`} label={`${backupData} → GND`} />
          <circle cx={x} cy={y + backupOffset} r="5" fill="#d9a14a" stroke="#202425" strokeWidth="2" />
          <text x={x + 14} y={y + backupOffset + 4} className={styles.physicalPinLabel}>{backupData}</text>
          <title>{`${backupData} · backup data input, tied to GND at the strip's first pixel`}</title>
        </g>
      )}
      {[
        { label: clockConnection ? 'DI' : 'DIN', terminalY: y + dataOffset, signal: presentation },
        ...(clockConnection ? [{ label: 'CI', terminalY: outputClockTerminalY(layout), signal: signalPresentation(clockConnection) }] : []),
      ].map(({ label, terminalY, signal }) => (
        <g key={label} data-terminal={`${item.id}-${label.toLowerCase()}`} data-signal-role={signal.role}>
          <circle cx={x} cy={terminalY} r="6" fill="#d9a14a" />
          <circle cx={x} cy={terminalY} r={DEFAULT_PAD_HOLE_RADIUS} fill={signal.color} />
          <text x={x + 14} y={terminalY + 4} className={styles.physicalPinLabel}>{label}</text>
        </g>
      ))}
      {plan?.operatingCurrentCapMa != null && (
        <text data-operating-current-cap={plan.operatingCurrentCapMa} x={x + (width / 2)} y={y + (singleRow ? 74 : 158)} textAnchor="middle" className={styles.physicalCurrentCapLabel}>CURRENT LIMIT {formatAmps(plan.operatingCurrentCapMa)}</text>
      )}
      {/* Only points down the sheet when the PSU zones are actually on it. */}
      {plan && <text x={x + (width / 2)} y={y + (singleRow ? 88 : plan.operatingCurrentCapMa != null ? 170 : 167)} textAnchor="middle" className={styles.physicalBoardSubSilk}>{plan.recommendedFeedCount} FUSED FEEDS · {powerPlanBelow ? 'PSU PLAN BELOW' : 'SEE POWER SECTION'}</text>}
      {extender && (
        <g data-pixel-data-extender={extenderPartId}>
          <rect x={x + 8} y={extenderY} width={width - 16} height={110} rx="6" fill="#171b1c" stroke="#515759" />
          <text x={x + (width * 0.36)} y={extenderY + 15} textAnchor="middle" className={styles.physicalPinLabel}>TX</text>
          <text x={x + (width * 0.64)} y={extenderY + 15} textAnchor="middle" className={styles.physicalPinLabel}>RX</text>
          {extenderRender && <image
            data-component-render={extenderPartId}
            href={extenderRender}
            x={x + EXTENDER_RENDER_INSET}
            y={extenderY + 20}
            width={width - (2 * EXTENDER_RENDER_INSET)}
            height={58}
            preserveAspectRatio="xMidYMid meet"
            className={styles.physicalBoardRender}
          />}
          <g data-terminal={`${item.id}-tx-data`} data-signal-role={presentation.role}>
            <circle cx={x} cy={extenderY + 51} r="6" fill="#d9a14a" />
            <circle cx={x} cy={extenderY + 51} r={DEFAULT_PAD_HOLE_RADIUS} fill={presentation.color} />
            <text x={x + 9} y={extenderY + 44} className={styles.physicalPinLabel}>TX DATA</text>
          </g>
          <HoverWire
            tip="Conditioned pixel data · into the link transmitter"
            data-wire={`${item.id}-extender-tx-data`}
            data-signal-role={presentation.role}
            d={`M${x} ${extenderY + 51}H${x + EXTENDER_RENDER_INSET}`}
            className={styles.signalWire}
            style={{ stroke: presentation.color }}
          />
          <HoverWire
            tip="Link receiver data out · to LED DIN"
            data-wire={`${item.id}-extender-rx-data`}
            data-signal-role={presentation.role}
            d={`M${x + width - EXTENDER_RENDER_INSET} ${extenderY + 51}H${x + width - 8}V${y + 6}H${x}V${y + dataOffset}`}
            className={styles.signalWire}
            style={{ stroke: presentation.color }}
          />
          <text x={x + (width / 2)} y={extenderY + 91} textAnchor="middle" className={styles.physicalPinLabel}>
            {`${linkConductors.map((name) => `${name}↔${name}`).join(' · ')} · TWISTED`}
          </text>
          <text x={x + (width / 2)} y={extenderY + 105} textAnchor="middle" className={styles.physicalBoardSubSilk}>
            {`POWER BOTH ENDS · ${maxDistanceFeet || 1000} FT MAX`}
          </text>
        </g>
      )}
    </g>
  )
}
