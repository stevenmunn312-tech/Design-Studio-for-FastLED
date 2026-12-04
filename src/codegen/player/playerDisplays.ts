// Which displays a template sketch drives, and what feeds them.
//
// Two generators are fixed templates rather than compiled graphs — the SD
// player and the generative show controller — so a display's inputs cannot
// come from arbitrary wiring the way they do in a normal sketch. What they can
// come from is the template itself: the node that holds the music is the node
// that knows the title, and a wire from Music Player to a display is a request
// to show that.
//
// Which of those wires a template can honour differs, and that is the only
// thing that differs. The player is holding a file and can answer for the
// track; the show controller is rotating patterns and has no music at all, so
// it honours none of them and every song wire is reported unresolved. Passing
// the expression table in rather than branching on the generator is what keeps
// one resolver serving both: a third template supplies its own table and
// inherits the pin, layout and controller resolution unchanged.
//
// Resolution mirrors `playerControlsFromGraph`: walk the edges once, decide
// what each port is fed by, and report anything that cannot be honoured rather
// than emitting a display that quietly shows nothing.

import { controlReferenceCpp } from '../controlGraph'
import { i2cBusBehind } from '../peripherals/pinProvidersCpp'
import type { I2cMuxLink } from '../../state/peripherals/i2cMultiplexer'
import { infoLayoutForKind, type InfoDisplayLayout } from '../../state/displays/infoDisplay'
import {
  DISPLAY_SOURCE_LABELS, DISPLAY_SOURCE_NODE_TYPES, type DisplaySignalKind,
} from '../../state/displays/displaySignal'
import {
  asOledRotation, oledRotationCommands, asOledAddress, OLED_CONTROLLERS,
  type OledTransport,
} from '../../state/displays/oledSurface'
import {
  oledControllerForProps, oledTransportForProps, requireTftController, tftTransportForProps, xptTouchPinsForProps,
  type XptTouchPins,
} from '../../state/nodeLibrary'
import { shownDesignId,
  asTransportDisplayLayout, transportLayoutForKind, type TransportDisplayLayout,
} from '../../state/displays/transportDisplay'
import { asTftRotation, PARALLEL_TOUCH_ELECTRODES, type TftController, type TftRotation } from '../../state/displays/tftSurface'
import {
  segmentModeForKind, segmentControllerFor, segmentControllerIsI2c, segmentI2cAddress, SEGMENT_I2C_ADDRESSES, clampSegmentBrightness,
  type SegmentDisplayMode,
} from '../../state/displays/segmentDisplay'
import { displayHasTouch, partById } from '../../build/parts/partCatalogue'
import { emittedTouchBounds } from '../../state/displays/transportTouch'
import type { PlayerControlDestination } from '../../state/player/playerControlAssignments'
import { PLAYER_SONG_EXPRESSIONS } from './playerSongInfoCpp'
import type { LedStatusExpressions } from '../displays/displaySourceExpressions'

interface ConfigNode {
  id: string
  data: { nodeType: string; properties: Record<string, unknown> }
}

interface ConfigEdge {
  source: string
  target: string
  sourceHandle?: string | null
  targetHandle?: string | null
}

/** One display in a player sketch, with each port already resolved. */
export interface PlayerInfoDisplay {
  id: string
  partId: string
  controller: string
  layout: InfoDisplayLayout
  /** Which wires carry the bytes; the layout is the same either way. */
  transport: OledTransport
  csPin: number
  dcPin: number
  resetPin: number
  sckPin: number
  mosiPin: number
  /**
   * I2C only: the pins the sketch starts `Wire` on, and the module's strap.
   * Behind an I2C multiplexer the pins are the multiplexer's: the panel keeps
   * pin properties it does not use.
   */
  sdaPin: number
  sclPin: number
  address: number
  /** I2C only: the multiplexer channel the panel is behind, opened ahead of its lines. */
  i2cBus?: { address: number; select: string; links: ReadonlyMap<number, I2cMuxLink> }
  /** The glass this module has, which is what its layout resolves against. */
  width: number
  height: number
  columnOffset: number
  segmentRemap: number
  comScan: number
  enabled: boolean
  /** Runtime gate: the wire feeding Enabled, or the property as a constant. */
  enabledExpr: string
  /** Port id -> C++ expression, for the ports this sketch can honour. */
  powerMonitor?: { volts: string; amps: string; watts: string }
  /** Set when this panel's Display wire is an LED output the template drives. */
  ledStatus?: LedStatusExpressions
  /** The wired local RTC, or null when this panel is not a clock. */
  dateTimeExpr: string | null
  sources: Record<string, string>
}

/**
 * The displays that need the I2C bus started, with the pins to start it on:
 * every I2C OLED, then every I2C segment module. The first one names the pins;
 * validation refuses two that disagree.
 */
export function i2cDisplayBusPins(displays: Pick<PlayerDisplays, 'info' | 'segment'>): { sdaPin: number; sclPin: number }[] {
  return [
    ...displays.info.filter((display) => display.transport === 'i2c'),
    ...displays.segment.filter((display) => display.controller === 'HT16K33'),
  ].map((display) => ({ sdaPin: display.sdaPin ?? 21, sclPin: display.sclPin ?? 22 }))
}

export interface PlayerSegmentDisplay {
  id: string
  partId: string
  controller: 'TM1637' | 'MAX7219' | 'HT16K33'
  digits: number
  mode: SegmentDisplayMode
  clkPin: number
  /** DIO on a TM1637, DIN on a MAX7219, the I2C address on an HT16K33. */
  dataPin: number
  csPin: number
  /** An I2C module only: the pins the sketch starts `Wire` on. */
  sdaPin?: number
  sclPin?: number
  brightness: number
  showColon: boolean
  enabled: boolean
  /** Runtime gate: the wire feeding Enabled, or the property as a constant. */
  enabledExpr: string
  powerMonitor?: { volts: string; amps: string; watts: string }
  /** Set when this module's Display wire is an LED output the template drives. */
  ledStatus?: LedStatusExpressions
  /** The wired local RTC, or null when this module is not a clock. */
  dateTimeExpr: string | null
  sources: Record<string, string>
}

/**
 * One colour panel in a player sketch.
 *
 * The controller and rotation travel as resolved objects rather than as a part
 * id, because everything downstream — window origin, MADCTL, the size the
 * layout resolves against — is derived from them, and re-resolving in the
 * generator is how the two halves would come to disagree.
 */
export interface PlayerTransportDisplay {
  id: string
  partId: string
  layout: TransportDisplayLayout
  controller: TftController
  rotation: TftRotation
  csPin: number
  dcPin: number
  resetPin: number
  sckPin: number
  mosiPin: number
  backlightPin: number
  touch: null | (XptTouchPins & {
    xFrom: number
    xTo: number
    yFrom: number
    yTo: number
  })
  /**
   * A bare resistive sheet's four electrodes, when the panel has no digitiser.
   *
   * Present, `tftTouchServiceCpp` reads through `_resPoint` and ignores the
   * XPT2046 pins above; absent, it is an XPT2046 on its own header. Set from
   * the panel's *own* lines, because that is what a bare sheet borrows — it
   * has no header of its own, which is exactly why asking `touchCsPin` and
   * friends for it produced library defaults on pins nothing had claimed.
   */
  resistive?: { xpPin: number; xmPin: number; ypPin: number; ymPin: number }
  enabled: boolean
  /** Runtime gate: the wire feeding Enabled, or the property as a constant. */
  enabledExpr: string
  powerMonitor?: { volts: string; amps: string; watts: string }
  /** Set when this panel's Display wire is an LED output the template drives. */
  ledStatus?: LedStatusExpressions
  /** The wired local RTC, or null when this panel is not a clock. */
  dateTimeExpr: string | null
  sources: Record<string, string>
}

export interface PlayerDisplays {
  info: PlayerInfoDisplay[]
  segment: PlayerSegmentDisplay[]
  tft: PlayerTransportDisplay[]
  /**
   * Ports wired to something this sketch cannot evaluate.
   *
   * The player runs a fixed template, so a display fed from a Wave or a Math
   * node has no value to read here. Naming them is what stops the sketch
   * building successfully with a panel that never shows the thing it was wired
   * to — the failure the display plan rules out.
   */
  unresolved: Array<{ display: string; port: string; source: string }>
}

function intProp(value: unknown, fallback: number): number {
  const n = Math.round(Number(value))
  return Number.isFinite(n) ? Math.max(0, Math.min(255, n)) : fallback
}

/**
 * What a `playercontrols` chain can end at.
 *
 * One union, shared with the connection-time picker: `playerControlAssignments`
 * names which of these act on each function, this walk names which of them a
 * given bundle reaches, and the picker intersects the two. Declaring the
 * kinds twice would let a new destination reach the generators while the
 * picker went on offering it nothing.
 */
export type ControlChainSink = PlayerControlDestination

/** The node types a chain can end at, and what each of them is. */
const CONTROL_CHAIN_SINKS: Record<string, ControlChainSink | undefined> = {
  PatternMaster: 'player',
  PerformanceGenerator: 'performance',
  MatrixOutput: 'output',
  PatternSlideshow: 'engine',
}

/**
 * Every node a control bundle lands on, following Player Controls links.
 *
 * One walk for all of them, because "does this wire go anywhere" is one
 * question with several answers now. A panel wired to an LED output is serviced
 * by a normal sketch; one wired to Music Player is serviced by the SD player;
 * one wired to a Pattern Slideshow browses that show's collection; one wired
 * to several is serviced by whichever generator the graph selects. Answering
 * only the player half is what made a touch panel look unroutable in a plain
 * sketch for as long as an LED output had nothing to receive it on.
 */
export function controlChainDestinations(
  sourceId: string,
  edges: ConfigEdge[],
  byId: Map<string, ConfigNode>,
): Set<string> {
  const found = new Set<string>()
  const pending = [sourceId]
  const seen = new Set<string>()
  while (pending.length) {
    const id = pending.pop()!
    if (seen.has(id)) continue
    seen.add(id)
    for (const edge of edges) {
      if (edge.source !== id || edge.sourceHandle !== 'controls') continue
      const target = byId.get(edge.target)
      if (!target) continue
      if (target.data.nodeType === 'ControlMap' && edge.targetHandle === 'controlsIn') pending.push(target.id)
      else if (edge.targetHandle === 'controls' && CONTROL_CHAIN_SINKS[target.data.nodeType]) found.add(target.id)
    }
  }
  return found
}

export function controlChainSinks(
  sourceId: string,
  edges: ConfigEdge[],
  byId: Map<string, ConfigNode>,
): Set<ControlChainSink> {
  const found = new Set<ControlChainSink>()
  for (const id of controlChainDestinations(sourceId, edges, byId)) {
    const kind = CONTROL_CHAIN_SINKS[byId.get(id)!.data.nodeType]
    if (kind) found.add(kind)
  }
  return found
}

/** Whether this display's control bundle reaches the Music Player through the
 * same Player Controls chain as physical buttons and encoders. */
export function displayControlsPlayer(
  displayId: string,
  edges: ConfigEdge[],
  byId: Map<string, ConfigNode>,
): boolean {
  const sinks = controlChainSinks(displayId, edges, byId)
  // Either engine is a transport this sketch can command: both build the same
  // SD player, and both are holding a file to play, pause and skip through.
  return sinks.has('player') || sinks.has('performance')
}

/*
 * What a generative show controller can answer for a display, and what it cannot.
 *
 * Deliberately empty, and the emptiness is the statement. A generative show
 * rotates patterns; it is not holding a file, so there is no title, no artist,
 * no elapsed time and no volume anywhere in the sketch. Wiring one of Music
 * Player's song outputs to a panel in a show is therefore reported unresolved
 * rather than filled with a plausible zero — the same rule the browser follows
 * when it leaves artist blank instead of guessing it from a filename.
 *
 * What the controller *does* know it supplies without a wire, below: which
 * pattern is running and how many there are. Those come from the show's own
 * state rather than from a port, because they are the show, not the music.
 */
export const SHOW_DISPLAY_EXPRESSIONS: Record<string, string> = {}

/** What a template generator can answer for, and what it can act on. */
export interface TemplateDisplayOptions {
  /** Typed control-graph expressions prepared by the template, by consumer port. */
  controlSources?: ReadonlyMap<string, string>
  /**
   * Music Player output handle -> the C++ expression that reads it here.
   *
   * Defaults to the SD player's table. A generator hands in its own rather
   * than being branched on, so an unlisted handle is reported unresolved by
   * the same path for every template.
   */
  expressions?: Record<string, string>
  /**
   * Whether a wired Controls output reaches a transport this template has.
   *
   * False when the template has no music transport. A show instead supplies
   * controlTouchIds and routes sampled bundles to its output latches.
   * Diagnostics touch is unaffected — it only reports coordinates.
   */
  transportTouch?: boolean
  /** Fixed panels whose bundles the caller routes to its own output latches. */
  controlTouchIds?: ReadonlySet<string>
  /**
   * Which `Display` sources this template can honour.
   *
   * A simple panel's content is one wire, so "can this generator draw this
   * panel" is one question: is the thing plugged in something this sketch has.
   * The player has a track, the show has a rotation, and neither has the
   * other's — so a panel wired across is reported here rather than emitted
   * blank.
   */
  kinds?: readonly DisplaySignalKind[]
  /** Source nodes this template actually runs. A matching node type elsewhere
   * in a mixed graph is not a runtime value this firmware can publish. */
  sourceIds?: ReadonlySet<string>
  /**
   * LED-output status for a fixture this template drives.
   *
   * Absent, or null for an output the template does not run, and the panel
   * stays unresolved — the same warning an unsupported source already gets.
   * A reading accepts `ledOutput` even when that kind is not in `kinds`,
   * because the show and the player publish status without listing it as a
   * content source.
   */
  ledStatusFor?: (outputId: string) => LedStatusExpressions | null
  /**
   * An RTC's `dateTime` for a clock this template can read.
   *
   * Absent, and the panel stays unresolved. A reading accepts `clock` before
   * the kind list and before `sourceIds`. Omitting the provider keeps today's
   * "Clock" warning.
   */
  clockFor?: (rtcId: string) => string | null
}

/**
 * Resolve a simple display's one content input to the source kind behind it.
 *
 * Null means the panel draws its waiting screen: either nothing is plugged in,
 * which is a legitimate state a panel states outright, or something is that
 * this generator cannot answer for — which is reported.
 */
function resolveDisplayKind(
  displayId: string,
  edges: ConfigEdge[],
  byId: Map<string, ConfigNode>,
  unresolved: PlayerDisplays['unresolved'],
  kinds: readonly DisplaySignalKind[],
  sourceIds?: ReadonlySet<string>,
  ledStatusFor?: (outputId: string) => LedStatusExpressions | null,
  clockFor?: (rtcId: string) => string | null,
): DisplaySignalKind | null {
  const edge = edges.find((e) => e.target === displayId && e.targetHandle === 'display')
  if (!edge) return null
  const source = byId.get(edge.source)
  if (!source) return null
  const kind = DISPLAY_SOURCE_NODE_TYPES[source.data.nodeType]
  if (!kind) {
    unresolved.push({ display: displayId, port: 'display', source: source.data.nodeType })
    return null
  }
  // Before the kind list: a template answers for the fixture it drives even
  // though LED status is not one of its content kinds. No reading, and the
  // panel stays unresolved rather than drawing an empty LED Status.
  if (kind === 'ledOutput') {
    if (!ledStatusFor?.(source.id)) {
      unresolved.push({ display: displayId, port: 'display', source: DISPLAY_SOURCE_LABELS[kind] })
      return null
    }
    return kind
  }
  // Before the kind list and before sourceIds. No symbol, and the panel
  // stays unresolved rather than drawing an empty clock.
  if (kind === 'clock') {
    const symbol = clockFor?.(source.id) ?? null
    if (!symbol) {
      unresolved.push({ display: displayId, port: 'display', source: DISPLAY_SOURCE_LABELS.clock })
      return null
    }
    return kind
  }
  if (kind !== 'powerMonitor' && !kinds.includes(kind)) {
    unresolved.push({ display: displayId, port: 'display', source: DISPLAY_SOURCE_LABELS[kind] })
    return null
  }
  if (kind !== 'powerMonitor' && sourceIds && !sourceIds.has(source.id)) {
    unresolved.push({ display: displayId, port: 'display', source: DISPLAY_SOURCE_LABELS[kind] })
    return null
  }
  return kind
}

export function playerDisplaysFromGraph(
  nodes: ConfigNode[],
  edges: ConfigEdge[],
  options: TemplateDisplayOptions = {},
): PlayerDisplays {
  const expressions = options.expressions ?? PLAYER_SONG_EXPRESSIONS
  // The panel's Enabled: the wire when one is resolved, the property when not.
  // One expression per panel, so drawing, touch and output-rest cannot each
  // decide separately whether the screen is on.
  const enabledExprFor = (id: string, props: Record<string, unknown>) =>
    options.controlSources?.get(`${id}:enabled`) ?? (props.enabled !== false ? 'true' : 'false')
  const kinds = options.kinds ?? ['player']
  const sourceIds = options.sourceIds
  const ledStatusFor = options.ledStatusFor
  const clockFor = options.clockFor
  const dateTimeOf = (displayId: string): string | null => {
    const edge = edges.find((candidate) => candidate.target === displayId && candidate.targetHandle === 'display')
    return edge ? clockFor?.(edge.source) ?? null : null
  }
  const ledStatusOf = (displayId: string): LedStatusExpressions | undefined => {
    const edge = edges.find((candidate) => candidate.target === displayId && candidate.targetHandle === 'display')
    return edge ? ledStatusFor?.(edge.source) ?? undefined : undefined
  }
  const powerMonitorFor = (displayId: string) => {
    const edge = edges.find((candidate) => candidate.target === displayId && candidate.targetHandle === 'display')
    if (!edge || nodes.find((node) => node.id === edge.source)?.data.nodeType !== 'PowerMonitorInput') return undefined
    const reading = (port: string) => controlReferenceCpp({ nodeId: edge.source, port, type: 'float' })
    return { volts: reading('volts'), amps: reading('amps'), watts: reading('watts') }
  }
  const transportTouch = options.transportTouch !== false
  const byId = new Map(nodes.map((node) => [node.id, node]))
  const unresolved: PlayerDisplays['unresolved'] = []
  const info: PlayerInfoDisplay[] = []
  const segment: PlayerSegmentDisplay[] = []
  const tft: PlayerTransportDisplay[] = []
  // The same test `mountedCustomDisplays` applies: a panel showing a design.
  // Asked of the props directly because this walk takes config-only nodes.
  const designedPanels = new Set(nodes
    .filter((node) => node.data.nodeType === 'TransportDisplay' && shownDesignId(node.data.properties))
    .map((node) => node.id))

  for (const node of nodes) {
    const props = node.data.properties
    if (node.data.nodeType === 'InfoDisplay') {
      const partId = String(props.partId ?? 'sh1106-oled-128x64')
      const controller = oledControllerForProps(node.data.properties)
      const rotation = oledRotationCommands(asOledRotation(props.oledRotation))
      const kind = resolveDisplayKind(node.id, edges, byId, unresolved, kinds, sourceIds, ledStatusFor, clockFor)
      // One envelope in, so the fields come from the generator's own table
      // rather than one wire at a time. Nothing to forget, and nothing that
      // resolves in preview and not here.
      const sources: Record<string, string> = kind === 'player'
        ? {
          title: expressions.title,
          value: expressions.elapsed,
          duration: expressions.duration,
          progress: expressions.progress,
          playing: expressions.playing,
          volume: expressions.volume,
        }
        : {}
      const transport = oledTransportForProps(props)
      const bus = transport === 'i2c' ? i2cBusBehind(nodes as never, node as never) : null
      const busPins = bus ? bus.multiplexer.data.properties as Record<string, unknown> : props
      info.push({
        id: node.id,
        partId,
        controller: controller?.id ?? OLED_CONTROLLERS.SH1106.id,
        layout: kind ? infoLayoutForKind(kind) : 'Waiting',
        transport,
        csPin: intProp(props.csPin, 5),
        dcPin: intProp(props.dcPin, 16),
        resetPin: intProp(props.resetPin, 17),
        sckPin: intProp(props.sckPin, 18),
        mosiPin: intProp(props.mosiPin, 23),
        sdaPin: intProp(busPins.sdaPin, 21),
        sclPin: intProp(busPins.sclPin, 22),
        address: asOledAddress(props.i2cAddress),
        ...(bus ? { i2cBus: { address: bus.address, select: bus.select, links: bus.links } } : {}),
        width: controller?.width ?? OLED_CONTROLLERS.SH1106.width,
        height: controller?.height ?? OLED_CONTROLLERS.SH1106.height,
        columnOffset: controller?.columnOffset ?? 0,
        segmentRemap: rotation.segmentRemap,
        comScan: rotation.comScan,
        enabled: props.enabled !== false,
        enabledExpr: enabledExprFor(node.id, props),
        powerMonitor: kind === 'powerMonitor' ? powerMonitorFor(node.id) : undefined,
        ledStatus: kind === 'ledOutput' ? ledStatusOf(node.id) : undefined,
        dateTimeExpr: kind === 'clock' ? dateTimeOf(node.id) : null,
        sources,
      })
      continue
    }

    if (node.data.nodeType === 'TransportDisplay') {
      // A panel drawing a screen design is the custom-display half's to emit.
      // Emitting a fixed layout for it too painted both onto one glass and
      // read the digitiser twice — once for LVGL, once for fixed hit regions.
      if (designedPanels.has(node.id)) {
        // A design replaces the fixed layout, but a clock wire still has to
        // be accepted or named. Other sources keep the widget-field report.
        const displayEdge = edges.find((candidate) => candidate.target === node.id && candidate.targetHandle === 'display')
        const displaySource = displayEdge ? byId.get(displayEdge.source) : undefined
        if (displaySource && DISPLAY_SOURCE_NODE_TYPES[displaySource.data.nodeType] === 'clock') {
          resolveDisplayKind(node.id, edges, byId, unresolved, kinds, sourceIds, ledStatusFor, clockFor)
        }
        continue
      }
      const partId = String(props.partId ?? 'st7789-tft-240x240')
      const part = partById(partId)
      // Touch leaves through the Touch node that names this panel, not through
      // the panel itself. Falling back to the panel id kept legacy callers
      // working only for an edge the editor cannot create.
      const touchNode = nodes.find((candidate) => candidate.data.nodeType === 'TouchInput'
        && String(candidate.data.properties.panelId ?? '') === node.id)
      const touchProps = (touchNode?.data.properties ?? {}) as Record<string, unknown>
      // Diagnostics is device lifecycle rather than content, so it comes from
      // the property and never asks what is plugged in. Everything else is the
      // one envelope, resolved exactly as the OLED above resolves its own.
      const diagnostics = asTransportDisplayLayout(props.tftLayout) === 'Diagnostics'
      const kind = diagnostics ? null : resolveDisplayKind(node.id, edges, byId, unresolved, kinds, sourceIds, ledStatusFor, clockFor)
      // A source this generator honours can still have no colour layout, and
      // that is reported rather than falling back to a screen built for
      // something else.
      const resolved = kind ? transportLayoutForKind(kind, props.tftLayout) : null
      if (kind && !resolved) {
        unresolved.push({ display: node.id, port: 'display', source: DISPLAY_SOURCE_LABELS[kind] })
      }
      // One envelope in, so the fields come from the generator's own table
      // rather than one wire at a time.
      const sources: Record<string, string> = kind === 'player'
        ? {
          title: expressions.title,
          artist: expressions.artist,
          elapsedSec: expressions.elapsed,
          durationSec: expressions.duration,
          progress: expressions.progress,
          playing: expressions.playing,
          volume: expressions.volume,
        }
        : {}
      tft.push({
        id: node.id,
        partId,
        layout: diagnostics ? 'Diagnostics' : resolved ?? 'Waiting',
        controller: requireTftController(props),
        rotation: asTftRotation(props.tftRotation),
        csPin: intProp(props.csPin, 5),
        dcPin: intProp(props.dcPin, 16),
        resetPin: intProp(props.resetPin, 17),
        sckPin: intProp(props.sckPin, 18),
        mosiPin: intProp(props.mosiPin, 23),
        backlightPin: intProp(props.backlightPin, 4),
        touch: displayHasTouch(part?.partId ?? '')
          && (diagnostics
            || options.controlTouchIds?.has(node.id)
            || (transportTouch && touchNode !== undefined
              && displayControlsPlayer(touchNode.id, edges, byId)))
          ? {
            ...xptTouchPinsForProps(props),
            // See emittedTouchBounds: a reversed axis leaves here as a
            // descending span rather than a flag the firmware branches on.
            ...emittedTouchBounds(touchProps),
          }
          : null,
        // The electrode map names which panel property plays each role, so the
        // four are read from the panel — they are its lines, borrowed for the
        // duration of a read. Same derivation as the normal generator's, and
        // deliberately keyed on the transport rather than on a part id.
        ...(tftTransportForProps(props) === 'parallel'
          ? {
            resistive: {
              xpPin: intProp(props[PARALLEL_TOUCH_ELECTRODES.xp], 7),
              xmPin: intProp(props[PARALLEL_TOUCH_ELECTRODES.xm], 9),
              ypPin: intProp(props[PARALLEL_TOUCH_ELECTRODES.yp], 5),
              ymPin: intProp(props[PARALLEL_TOUCH_ELECTRODES.ym], 8),
            },
          }
          : {}),
        enabled: props.enabled !== false,
        enabledExpr: enabledExprFor(node.id, props),
        powerMonitor: kind === 'powerMonitor' ? powerMonitorFor(node.id) : undefined,
        ledStatus: kind === 'ledOutput' ? ledStatusOf(node.id) : undefined,
        dateTimeExpr: kind === 'clock' ? dateTimeOf(node.id) : null,
        sources,
      })
      continue
    }

    if (node.data.nodeType === 'SegmentDisplay') {
      const partId = String(props.partId ?? 'tm1637-4digit-display')
      const controller = segmentControllerFor(partById(partId)?.display?.controller)
      const isI2c = segmentControllerIsI2c(controller)
      const isMax = controller.id === 'MAX7219'
      const kind = resolveDisplayKind(node.id, edges, byId, unresolved, kinds, sourceIds, ledStatusFor, clockFor)
      // A segment module reads one number, and which number is the kind:
      // elapsed seconds from a player, an ordinal from a show.
      const sources: Record<string, string> = kind === 'player'
        ? { value: expressions.elapsed }
        : {}
      segment.push({
        id: node.id,
        partId,
        controller: isI2c ? 'HT16K33' : isMax ? 'MAX7219' : 'TM1637',
        digits: controller.digits,
        mode: kind ? segmentModeForKind(kind) : 'Waiting',
        clkPin: intProp(props.clkPin, 18),
        // An I2C module has no data pin: the field carries its address.
        dataPin: isI2c ? segmentI2cAddress(props) ?? SEGMENT_I2C_ADDRESSES[0]
          : isMax ? intProp(props.dinPin, 19) : intProp(props.dioPin, 19),
        csPin: intProp(props.csPin, 21),
        ...(isI2c ? { sdaPin: intProp(props.sdaPin, 21), sclPin: intProp(props.sclPin, 22) } : {}),
        brightness: clampSegmentBrightness(props.brightness, controller),
        showColon: props.showColon !== false && controller.hasColon,
        enabled: props.enabled !== false,
        enabledExpr: enabledExprFor(node.id, props),
        powerMonitor: kind === 'powerMonitor' ? powerMonitorFor(node.id) : undefined,
        ledStatus: kind === 'ledOutput' ? ledStatusOf(node.id) : undefined,
        dateTimeExpr: kind === 'clock' ? dateTimeOf(node.id) : null,
        sources,
      })
    }
  }

  return { info, segment, tft, unresolved }
}
