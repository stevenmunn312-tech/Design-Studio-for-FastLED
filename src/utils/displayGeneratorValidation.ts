/*
 * Which firmware generator a graph selects and what its displays, output
 * runtime and Master Speed may do under it. Split from validateGraph.ts, which
 * still exports all of it.
 */
import { TERMINAL_NODE_TYPES } from '../codegen/emitOrder'
import { expandGroups } from '../state/expandGroups'
import type { GroupRegistry } from '../state/evaluator/types'
import { playerControlGraph } from '../codegen/player/playerControlGraph'
import type { StudioNode, StudioEdge } from '../state/graphStore'
import { xptTouchPinsForProps } from '../state/nodeLibrary'
import { tftTransportForProps } from '../state/nodeLibrary'
import { browserThumbnailIssues } from './browserThumbnails'
import { controlChainDestinations, playerDisplaysFromGraph, SHOW_DISPLAY_EXPRESSIONS } from '../codegen/player/playerDisplays'
import { customDisplayLvglPoolWarning } from '../codegen/displays/customDisplayLvglPool'
import type { DisplayDocumentRegistry } from '../state/displays/displayDocument'
import { showControlRouting, showControlOutputIds } from '../codegen/player/showControlRouting'
import {
  customDisplayMountPlan, mountedCustomDisplays, mountedSizeIssue, panelDisplaySourceKind,
} from '../state/displays/mountedDisplays'
import { transportTouchRegions } from '../state/displays/transportTouch'
import {
  normalSketchSourceExpressions, resolveBoundWidgets, unresolvedBindingIssue, PROBE_CLOCK_EXPR, linkedDisplayFieldsOf,
  PROBE_LED_STATUS,
} from '../codegen/displays/displaySourceExpressions'
import { resolveBuildMode } from '../state/upload/buildMode'
import { displayHasTouch, partById } from '../build/parts/partCatalogue'
import { designControlBundle } from '../state/displays/designControlBundle'
import { CUSTOM_DESIGN_LAYOUT, shownDesignId } from '../state/displays/transportDisplay'
import { parseDisplayWidgetPortId } from '../state/displays/displayRegistry'
import { BOARD_LINK_OUT_NODE_TYPE } from '../build/boardLinks'
import { NO_CONTROLS_TO_CARRY, nodeLabel } from './graphDiagnostics'
import { DISPLAY_NODE_TYPES } from './firmwareRamEstimate'

/**
 * Which generator this graph would actually be built by.
 *
 * Mirrors the upload path's own order: `sdShowConnected` (`utils/showUpload.ts`)
 * is tested before `isPatternShow`. Checking the graph shape without that order
 * said no to graphs that would have built fine, and an error nobody can act on
 * teaches people to ignore the drawer.
 *
 * `sdShowConnected` has two arms and only one was mirrored here, so a Show
 * Engine writing a timed show to a card — which builds the *player* sketch —
 * was reported as a show controller, and the same graph without a card, which
 * builds an ordinary sketch, was reported as one too. Neither mattered while
 * every generator but the normal one refused displays outright; both do now
 * that all three draw.
 *
 * One walk because two checks need it — what can draw a display, and what can
 * honour an LED output's run-time controls. They were about to be two copies.
 */
export type SelectedGenerator = 'sketch' | 'show' | 'player'

export function selectedGenerator(nodes: StudioNode[], edges: StudioEdge[]): SelectedGenerator {
  return resolveBuildMode(nodes, edges).mode
}

/**
 * LED-output blackout and dimming a show or player build would silently drop.
 *
 * `cppGenerator` emits these controls from the wired expression, because a
 * normal sketch evaluates the whole graph. The show and player generators do
 * not: they render collected patterns and a fixed transport, with no way to
 * evaluate an arbitrary node feeding an output's `enabled` pin. Emitting
 * nothing there would flash firmware that ignores a physical blackout button,
 * which is the same failure as a display left dark — the user's next move is
 * to suspect the wiring.
 *
 * The SD player has a real route for this and the message names it: Player
 * Controls' LED On/Off and Brightness reach the same place through the
 * transport bundle the player already reads.
 */
/**
 * Master Speed in a build whose clock is not the sketch's own.
 *
 * A music player's animation time *is* the track position — patterns are
 * synced to what is playing. Scaling that would slide the LEDs off the music,
 * so refusing here is the correct behaviour rather than a missing feature. A
 * show controller has separate wall and animation clocks, so its own Master
 * Speed slider is safe: dwell and transitions continue on elapsed seconds.
 * Its fixed template evaluates the same bounded scalar-control graph used by
 * display widgets and output controls, so a supported wire into Speed is live.
 */
function masterSpeedGeneratorErrors(
  nodes: StudioNode[], generator: SelectedGenerator,
): string[] {
  const knobs = nodes.filter((node) => node.data.nodeType === 'MasterSpeed')
  if (knobs.length === 0 || generator === 'sketch') return []
  const names = knobs.map((node) => nodeLabel(node)).join(', ')
  if (generator === 'player') {
    return [`${names}: a music-player build animates on the track's own position, so scaling time would slide the LEDs off the music. Remove it, or drive the patterns from a normal sketch.`]
  }
  return []
}

/**
 * The parts the show and player templates emit something for. Any other sink is
 * driven by a normal sketch alone, so a new one is refused here until a
 * template learns it.
 */
const TEMPLATE_DRIVEN_SINKS: ReadonlySet<string> = new Set([
  'MatrixOutput', 'StereoVuMeter', 'InfoDisplay', 'TransportDisplay', 'SegmentDisplay',
  'MasterSpeed', BOARD_LINK_OUT_NODE_TYPE,
])

export interface OmittedPartIssue {
  nodeId: string
  nodeLabel: string
  message: string
  fix: string
}

/**
 * Wired parts a show or player build would leave silent: no pinMode, no write,
 * while the preview shows them responding.
 */
export function findOmittedPartIssues(
  nodes: StudioNode[],
  edges: StudioEdge[],
  groups: GroupRegistry = {},
): OmittedPartIssue[] {
  const generator = selectedGenerator(nodes, edges)
  if (generator === 'sketch') return []
  const build = generator === 'player' ? 'a music-player build' : 'a generated show controller'
  const graph = expandGroups(nodes, edges, groups)
  const wired = new Set(graph.edges.flatMap((edge) => [edge.source, edge.target]))
  return graph.nodes
    .filter((node) => wired.has(node.id) && TERMINAL_NODE_TYPES.has(node.data.nodeType)
      && !TEMPLATE_DRIVEN_SINKS.has(node.data.nodeType))
    .map((node) => ({
      nodeId: node.id,
      nodeLabel: nodeLabel(node),
      message: `${nodeLabel(node)}: ${build} does not drive this part, so it would do nothing on the board.`,
      fix: 'Remove it from this build, or drive it from a normal sketch.',
    }))
}

export function findOutputRuntimeIssues(
  nodes: StudioNode[],
  edges: StudioEdge[],
  displayDocuments?: DisplayDocumentRegistry,
  groups: GroupRegistry = {},
): { errors: string[] } {
  const build = resolveBuildMode(nodes, edges)
  const generator = build.mode
  if (generator === 'sketch') return { errors: expandGroups(nodes, edges, groups).errors }

  const speedErrors = [
    ...masterSpeedGeneratorErrors(nodes, generator),
    ...findOmittedPartIssues(nodes, edges, groups).map((issue) => `${issue.message} ${issue.fix}`),
  ]
  const templateControls = generator === 'show'
    ? showControlRouting(nodes, edges, displayDocuments, build.engine?.id, groups)
    : generator === 'player'
      ? playerControlGraph(nodes, edges, displayDocuments, build.engine?.id, groups) : null
  // An output's own Enabled and Brightness fields are fixed values, which the
  // player sketch applies to that output's frame (playerConfigFromGraph's
  // outputEnabled/outputBrightness), so they need no rule here.
  if (generator === 'player') {
    return { errors: [...speedErrors, ...(templateControls?.errors ?? [])] }
  }
  const showOutputs = generator === 'show'
    ? showControlOutputIds(nodes, edges, build.engine?.id) : new Set<string>()

  // The show's Controls and scalar paths are resolved above. The SD player owns its own
  // transport latch rather than these per-output inputs.
  const RUNTIME_PORTS = new Set(['enabled', 'brightness', 'controls', 'ledToggle', 'brightnessUp', 'brightnessDown'])
  const wired = nodes.filter((node) => node.data.nodeType === 'MatrixOutput'
    && edges.some((edge) => edge.target === node.id
      && RUNTIME_PORTS.has(String(edge.targetHandle))
      && !(generator === 'show' && showOutputs.has(node.id))))
  if (wired.length === 0) return { errors: [...speedErrors, ...(templateControls?.errors ?? [])] }

  const errors: string[] = []
  const names = wired.map((node) => nodeLabel(node)).join(', ')
  errors.push(`${names}: a generated show controller cannot read these Enabled, Brightness or LED action wires. `
    + 'Wire supported controls to a slideshow LED output; use a normal sketch for other output routes.')

  return { errors: [...errors, ...speedErrors, ...(templateControls?.errors ?? [])] }
}

/**
 * Displays the selected build cannot actually drive.
 *
 * The rule this enforces is the display plan's blunt one: a generator either
 * emits a display and its bindings or it says why not. What it must never do is
 * build successfully and leave the part dark, because the first thing anyone
 * does then is doubt their wiring — and the wiring is fine.
 *
 * Two ways that happens. A generator with no display support at all will drop
 * the part outright. And the SD player, which does support displays, runs a
 * fixed template rather than a compiled graph, so it can read the Music Player
 * it is built around and nothing else; a display fed from a Wave has no value
 * to show there however reasonable the wire looks on the canvas.
 */
/** How each build path names itself in a sentence about what it cannot supply. */
const GENERATOR_LABELS: Record<'sketch' | 'show' | 'player', string> = {
  sketch: 'a normal sketch',
  show: 'a generated show controller',
  player: 'an SD player',
}

export function findDisplayGeneratorIssues(
  nodes: StudioNode[],
  edges: StudioEdge[],
  displayDocuments?: DisplayDocumentRegistry,
  groups: GroupRegistry = {},
): { errors: string[]; warnings: string[] } {
  const displays = nodes.filter((node) => DISPLAY_NODE_TYPES.has(node.data.nodeType))
  if (displays.length === 0) return { errors: [], warnings: [] }

  const errors: string[] = []
  const warnings: string[] = []

  /*
   * A display naming a module the catalogue does not have is a build nobody
   * can check.
   *
   * Everything downstream falls back to a plausible panel rather than
   * refusing — the controller resolvers to ST7789, the generators to their
   * own pin defaults — so the sketch is emitted against a guess, and the
   * guess is what gets flashed. Naming it here is the only place the *cause*
   * is visible; without it the graph reports either nothing at all or a
   * scattering of pin errors about a module the author never chose.
   */
  for (const display of displays) {
    // Scoped to the colour panel, which is where the claim is true. An OLED
    // or a segment module resolves its transport to a default rather than to
    // nothing, so its pins are still collected and still checked; only this
    // node had a reader that answered an unknown module with no pins at all.
    if (display.data.nodeType !== 'TransportDisplay') continue
    const props = display.data.properties as Record<string, unknown>
    const partId = String(props.partId ?? '')
    if (partById(partId)) continue
    errors.push(
      `${nodeLabel(display)} has no module selected${partId ? ` ("${partId}" is not a known part)` : ''}`
      + ', so its pins cannot be checked against the board. Choose the module on the node.',
    )
  }

  const build = resolveBuildMode(nodes, edges)
  const generator = build.mode
  const nodeById = new Map(nodes.map((node) => [node.id, node]))
  const templateControls = generator === 'show'
    ? showControlRouting(nodes, edges, displayDocuments, build.engine?.id, groups)
    : generator === 'player'
      ? playerControlGraph(nodes, edges, displayDocuments, build.engine?.id, groups) : null
  const templateSourceIds = build.templateDisplaySourceIds ?? undefined
  const resolvedTft = new Map(playerDisplaysFromGraph(nodes as never, edges as never, {
    expressions: generator === 'show' ? SHOW_DISPLAY_EXPRESSIONS : undefined,
    kinds: generator === 'show' ? ['slideshow'] : generator === 'player'
      ? ['player'] : ['clock', 'player', 'slideshow'],
    controlSources: templateControls?.displaySources,
    sourceIds: templateSourceIds,
    ledStatusFor: templateControls?.ledStatusFor,
    clockFor: templateControls?.clockFor,
  }).tft.map((display) => [display.id, display]))

  // All three generators draw a configured display now:
  //
  //   normal sketch      cppGenerator          emits it from the node walk
  //   SD player          playerSketchGenerator resolves it against the player
  //   pattern show       showGenerator         resolves it against the show
  //
  // What still separates them is what each has to *say*. The player is holding
  // a file; the show is rotating patterns and has no music at all; a normal
  // sketch has neither and evaluates the wire itself. Those differences show
  // up below as unresolved ports and as a transport a Controls wire can reach,
  // not as a generator that leaves the part dark.
  // Geometry belongs to the panel, so every build path asks the panel — a
  // normal sketch had no equivalent check at all and emitted a landscape
  // design onto a portrait panel without a word. The template plan resolves
  // this through the same helper, so its copy of the message is dropped rather
  // than reported twice.
  const mountPlan = customDisplayMountPlan(nodes)
  for (const mounted of mountedCustomDisplays(nodes)) {
    const document = displayDocuments?.[mounted.documentId]
    if (!document) continue
    const issue = mountedSizeIssue(nodeLabel(mounted.document), mounted.geometry, document.designSize)
    if (issue) errors.push(issue)
  }
  // One LVGL pool serves every design this sketch mounts, and running out of
  // it stops the board at start-up, so the estimate warns before that.
  const poolWarning = customDisplayLvglPoolWarning([...new Set(mountPlan.mounted.map((mount) => mount.documentId))]
    .flatMap((id) => displayDocuments?.[id] ?? []))
  if (poolWarning) warnings.push(poolWarning)
  // A design nobody has plugged in is free to sit in the workspace — it costs
  // no RAM, bakes no images and blocks no build. What it cannot do is drive
  // anything: its widgets are never created, so a normal sketch referenced a
  // control variable it had not declared. The wire is the mistake, not the
  for (const issue of templateControls?.custom.errors ?? []) {
    if (!errors.includes(issue)) errors.push(issue)
  }

  /*
   * Widgets reading a field this build has no source for.
   *
   * A warning rather than an error, and deliberately so: a binding is often a
   * template's default — a Now Playing screen dropped on a panel before the
   * Music Player is wired — and the widget draws its own fallback text, the
   * same blank a fixed Now Playing layout leaves for the same missing reading.
   * Saying it once per panel and field is enough to explain a screen that looks
   * emptier than the editor did.
   */
  if (templateControls) {
    for (const { label, field } of templateControls.custom.unresolvedSources) {
      warnings.push(unresolvedBindingIssue(label, field, GENERATOR_LABELS[generator]))
    }
  } else {
    for (const mounted of mountPlan.mounted) {
      const document = displayDocuments?.[mounted.documentId]
      if (!document) continue
      // A normal sketch answers for a clock and nothing else: its Music Player
      // renders as a black fill and a Pattern Slideshow would have built the
      // show controller instead. The probe asks which fields the table holds,
      // not what they emit to.
      const kind = panelDisplaySourceKind(mounted.panel, nodes, edges)
      // A reading from another board answers exactly the fields its link
      // carries, which the partition chose from this panel's own bindings.
      const linked = linkedDisplayFieldsOf(mounted.panel, nodes, edges)
      const table = linked ?? normalSketchSourceExpressions(
        kind === 'clock' ? PROBE_CLOCK_EXPR : null,
        kind === 'ledOutput' ? PROBE_LED_STATUS : null,
        kind === 'powerMonitor' ? { volts: '_probeVolts', amps: '_probeAmps', watts: '_probeWatts' } : null,
      )
      const unresolved = resolveBoundWidgets(mounted.panel.data.properties.widgetSources, table).unresolved
      for (const { field } of unresolved) {
        warnings.push(unresolvedBindingIssue(nodeLabel(mounted.panel), field, GENERATOR_LABELS.sketch))
      }
    }
  }

  // The outputs this show renders, resolved once for every panel below.
  const renderedShowOutputs = generator === 'show'
    ? showControlOutputIds(nodes, edges, build.engine?.id) : null
  /** Panels whose glass belongs to an authored document rather than a layout. */
  const customMountedPanels = new Set(mountPlan.mounted.map((mount) => mount.panel.id))

  for (const display of displays.filter((node) => node.data.nodeType === 'TransportDisplay')) {
    const props = display.data.properties as Record<string, unknown>
    /*
     * A design set aside keeps its wires, and they read at rest in preview
     * and firmware alike. Worth one line, because the fixed layout on the
     * glass gives no hint that some controls elsewhere went quiet.
     */
    if (String(props.displayId ?? '') && !shownDesignId(props)) {
      const glass = nodes.find((node) => node.data.nodeType === 'TouchInput'
        && String((node.data.properties as Record<string, unknown>).panelId ?? '') === display.id)
      const restingWires = edges.filter((edge) => (
        (edge.source === glass?.id && parseDisplayWidgetPortId(String(edge.sourceHandle ?? ''))?.role === 'out')
        || (edge.target === display.id && parseDisplayWidgetPortId(String(edge.targetHandle ?? '')))
      )).length
      if (restingWires > 0) {
        warnings.push(`${nodeLabel(display)} is showing a fixed layout, so ${restingWires} `
          + `${restingWires === 1 ? 'wire' : 'wires'} to its screen design ${restingWires === 1 ? 'is' : 'are'} at rest. `
          + `Set Layout to ${CUSTOM_DESIGN_LAYOUT} to use ${restingWires === 1 ? 'it' : 'them'} again.`)
      }
    }
    if (!displayHasTouch(String(props.partId ?? ''))) continue
    if (tftTransportForProps(props) === 'spi') {
      const touch = xptTouchPinsForProps(props)
      const sharesClock = touch.sckPin === Number(props.sckPin ?? 18)
      const sharesData = touch.mosiPin === Number(props.mosiPin ?? 23)
      // A hardware transaction uses both host outputs; software SPI must not
      // reclaim either output from the panel's peripheral.
      if (sharesClock !== sharesData) {
        errors.push(`${nodeLabel(display)}: touch shares only part of the panel's SPI bus. `
          + 'Share both SCK and MOSI, or give touch its own SCK and MOSI pins.')
      }
    }
    /*
     * Touch leaves through the Touch node, not the panel.
     *
     * A panel has no outputs at all now — the digitiser is a separate chip and
     * became a node of its own, linked to the glass by `panelId`. This asked
     * whether the *panel* sourced a `controls` edge, which nothing can do, so
     * every branch below was unreachable and a genuinely misrouted touch panel
     * was reported as fine.
     */
    const touchNode = nodes.find((node) => node.data.nodeType === 'TouchInput'
      && String((node.data.properties as Record<string, unknown>).panelId ?? '') === display.id)
    // Controls that leave over a board link are answered on the board that
    // receives them, which sees the bundle arrive like any other.
    const controlsWired = !!touchNode
      && edges.some((edge) => edge.source === touchNode.id && edge.sourceHandle === 'controls'
        && nodeById.get(edge.target)?.data.nodeType !== BOARD_LINK_OUT_NODE_TYPE)
    // A fixed panel's touch regions are transport and volume — no layout emits
    // pattern intent — so an LED output's latch is the only thing it can
    // command outside a player build. In a show it has to be an output that
    // show actually renders: a latch on an output the slideshow never draws to
    // is a wire to a part of the graph the controller does not build.
    const destinations = touchNode
      ? controlChainDestinations(touchNode.id, edges as never, nodeById as never)
      : new Set<string>()
    const reachesOutput = [...destinations].some((id) =>
      nodeById.get(id)?.data.nodeType === 'MatrixOutput'
      && (renderedShowOutputs === null || renderedShowOutputs.has(id)))
    const resolved = resolvedTft.get(display.id)
    const touchActions = resolved
      ? transportTouchRegions(resolved.controller, resolved.rotation, resolved.layout)
      : []
    /*
     * A panel showing a screen design has no fixed layout to sample: its
     * Controls carry whichever of the design's widgets a template gave a job
     * (Previous, Play, Next, Volume...), and nothing else. So the questions are
     * the design's, not the layout's — every branch below reads the resolved
     * fixed layout, which is Waiting here, and would repair the wrong thing.
     */
    if (controlsWired && customMountedPanels.has(display.id)) {
      const document = displayDocuments?.[String(props.displayId ?? '')]
      // Asked without the Touch node, so a control also wired individually
      // still counts: it has a job either way, and "has none" would be false.
      const fields = new Set(document
        ? designControlBundle(display, document, nodes, edges).map((control) => control.field)
        : [])
      const lampFields = ['ledToggle', 'brightness'].some((field) => fields.has(field as never))
      const reachesEngine = !!build.engine && destinations.has(build.engine.id)
      if (fields.size === 0) {
        errors.push(
          `${nodeLabel(display)}${NO_CONTROLS_TO_CARRY} `
          + 'Only controls a template placed (Previous, Play, Next, Volume, Brightness, Blackout) travel on Controls; '
          + "wire any other widget's own output on the Touch node to what it should command, or disconnect Controls.",
        )
      } else if (generator === 'player' && !reachesEngine) {
        errors.push(
          `${nodeLabel(display)} has its Touch node's Controls wired, but that chain does not reach Music Player. `
          + 'Complete the control chain so the player sketch samples touch, or disconnect Controls.',
        )
      } else if (generator !== 'player' && !reachesOutput && !(generator === 'show' && reachesEngine)) {
        errors.push(
          `${nodeLabel(display)} has its Touch node's Controls wired, but the chain does not reach anything this build can act on. `
          + "Wire it through to an LED output's Controls input, or disconnect it.",
        )
      } else if (generator === 'sketch' && !lampFields) {
        errors.push(
          `${nodeLabel(display)}'s screen design carries only music transport on Controls, which an LED output cannot use. `
          + 'Add Brightness or Blackout controls to the design, or export a music-player build through Upload show to SD.',
        )
      }
    } else if (controlsWired && generator === 'sketch' && !reachesOutput) {
      errors.push(
        `${nodeLabel(display)} has its Touch node's Controls wired, but the chain does not reach anything a normal sketch can act on. `
        + "Wire it through to an LED output's Controls input to drive blackout and brightness, "
        + 'disconnect it to use the panel as a read-only display, or export a music-player build through Upload show to SD.',
      )
    } else if (controlsWired && generator === 'show' && !reachesOutput) {
      errors.push(
        `${nodeLabel(display)} has its Touch node's Controls wired, but the chain does not reach a slideshow LED output's Controls input. `
        + 'A show has no transport to command from a fixed screen; '
        + 'disconnect Controls for a read-only display, or use a music-player build for music actions.',
      )
    } else if (controlsWired && generator === 'player'
      && (!build.engine || !destinations.has(build.engine.id))) {
      errors.push(
        `${nodeLabel(display)} has its Touch node's Controls wired, but that chain does not reach Music Player. `
        + 'Complete the control chain so the player sketch samples touch, or disconnect Controls to use the panel as read-only.',
      )
    } else if (controlsWired && generator === 'player' && touchActions.length === 0) {
      errors.push(`${nodeLabel(display)} resolves to the read-only ${resolved?.layout ?? 'Waiting'} layout, so its Touch node emits no actions. `
        + "Wire Music Player to the panel's Display input and choose Now Playing or Fixed Transport, "
        + "or disconnect the Touch node's Controls.")
    } else if (controlsWired && generator !== 'player' && reachesOutput) {
      const actionDescription = touchActions.length > 0
        ? 'only music transport and volume actions, which an LED output cannot consume'
        : 'no touch actions'
      errors.push(`${nodeLabel(display)} resolves to ${resolved?.layout ?? 'Waiting'}, which has ${actionDescription}. `
        + 'Give the panel a screen design whose Toggle and Slider outputs drive the LED output for blackout and brightness, '
        + "or disconnect the Touch node's Controls to keep this fixed screen read-only.")
    }
    const calibrationProps = (touchNode?.data.properties ?? props) as Record<string, unknown>
    const raw = (key: string, fallback: number) => {
      const value = Number(calibrationProps[key] ?? fallback)
      return Number.isFinite(value) ? value : fallback
    }
    const xMin = raw('touchXMin', 200)
    const xMax = raw('touchXMax', 3900)
    const yMin = raw('touchYMin', 200)
    const yMax = raw('touchYMax', 3900)
    if (xMin < 0 || xMax > 4095 || xMin >= xMax || yMin < 0 || yMax > 4095 || yMin >= yMax) {
      errors.push(`${nodeLabel(display)} has invalid touch calibration. Each minimum must be below its maximum and all four raw XPT2046 values must be between 0 and 4095.`)
    }
  }

  // A collection too big to picture bakes nothing, and the panel then says
  // "NO PATTERNS" — the same thing it says for a browser wired to nobody. The
  // difference matters and only this message carries it.
  for (const { display, issue } of browserThumbnailIssues(nodes, edges, templateSourceIds)) {
    errors.push(`${nodeLabel(display)}: ${issue}`)
  }

  // Both template generators resolve a display's ports against what the
  // template itself knows, so both can be handed a wire they cannot read. Same
  // walk, same message shape, and the table is the generator's own — a show
  // controller reports every song wire, because it has no song.
  if (generator === 'player' || generator === 'show') {
    const template = generator === 'show'
      ? {
        expressions: SHOW_DISPLAY_EXPRESSIONS,
        kinds: ['slideshow'] as const,
        label: 'show controller sketch',
        fix: 'the Pattern Slideshow this show runs on',
      }
      : {
        expressions: undefined,
        kinds: ['player'] as const,
        label: 'SD player sketch',
        fix: 'the Music Player this build plays from',
      }
    for (const issue of playerDisplaysFromGraph(
      nodes as never, edges as never, {
        expressions: template.expressions,
        kinds: template.kinds,
        controlSources: templateControls?.displaySources,
        sourceIds: templateSourceIds,
        ledStatusFor: templateControls?.ledStatusFor,
        clockFor: templateControls?.clockFor,
      },
    ).unresolved) {
      const display = nodes.find((node) => node.id === issue.display)
      // A simple panel has one content input, so name it as one thing rather
      // than as a port id nobody typed.
      const what = issue.port === 'display' ? 'its Display input' : issue.port
      warnings.push(
        `${display ? nodeLabel(display) : 'A display'}: ${what} is wired to ${issue.source}, which the ${template.label} cannot read. `
        + `On the device that panel stays blank — wire it to ${template.fix}, or drive the display from a normal sketch.`,
      )
    }
  }

  return { errors, warnings }
}

export interface PanelEnableRecoveryIssue {
  panelId: string
  touchNodeId: string
  panelLabel: string
  message: string
  fix: string
}

/**
 * A panel whose only way back on is the glass it just turned off.
 *
 * Enabled is one runtime signal with one meaning everywhere: dark, no touch
 * read, widget outputs at rest. That contract is what makes this shape a trap
 * rather than a bug — the firmware is behaving exactly as specified, and the
 * panel is simply unreachable until the board is reflashed or power-cycled.
 *
 * Deliberately not repaired by waking the panel on the next press, and not by
 * quietly converting the toggle into a momentary control: either would make
 * Enabled mean something different on this panel than on every other one, and
 * the user asked for a latch. It is reported so the consequence is visible at
 * the moment the connection is drawn, and left to the user to answer — usually
 * with a physical button, a schedule, or a second panel.
 *
 * The rule is the unambiguous one: warn only when the panel's own Touch node
 * is the *sole* origin of the signal. An origin is a node in the upstream
 * closure of Enabled with nothing feeding it, so a Toggle, a Player Controls node or
 * any amount of logic between the glass and the panel is seen through. A graph
 * that also mixes in some constant is not flagged, which can miss a contrived
 * shape; that is the right way to be wrong here, because a warning that fires
 * on a correct graph is what teaches people to stop reading the drawer.
 */
export function findPanelEnableRecoveryIssues(
  nodes: StudioNode[],
  edges: StudioEdge[],
): PanelEnableRecoveryIssue[] {
  const panels = nodes.filter((node) => node.data.nodeType === 'TransportDisplay')
  if (panels.length === 0) return []

  const incoming = new Map<string, StudioEdge[]>()
  for (const edge of edges) incoming.set(edge.target, [...(incoming.get(edge.target) ?? []), edge])

  const issues: PanelEnableRecoveryIssue[] = []
  for (const panel of panels) {
    const enabledEdges = (incoming.get(panel.id) ?? []).filter((edge) => edge.targetHandle === 'enabled')
    if (enabledEdges.length === 0) continue
    const touchNode = nodes.find((node) => node.data.nodeType === 'TouchInput'
      && String(node.data.properties.panelId ?? '') === panel.id)
    if (!touchNode) continue

    // Upstream closure of Enabled, collecting the nodes nothing feeds.
    const origins = new Set<string>()
    const seen = new Set<string>()
    const pending = enabledEdges.map((edge) => edge.source)
    while (pending.length > 0) {
      const id = pending.pop()!
      if (seen.has(id)) continue
      seen.add(id)
      const sources = (incoming.get(id) ?? []).map((edge) => edge.source)
      if (sources.length === 0) origins.add(id)
      else pending.push(...sources)
    }
    if (origins.size !== 1 || !origins.has(touchNode.id)) continue

    const label = nodeLabel(panel)
    issues.push({
      panelId: panel.id,
      touchNodeId: touchNode.id,
      panelLabel: label,
      message: `${label} is switched off by its own touchscreen and by nothing else. `
        + 'A panel that is off reads no touch, so the control that turned it off cannot turn it back on '
        + 'and the screen stays dark until the board is restarted.',
      fix: 'Give Enabled a second source the panel does not own — a physical button, a schedule, or a '
        + 'control on another panel. Combine the two with a logic node rather than replacing this wire.',
    })
  }
  return issues
}
