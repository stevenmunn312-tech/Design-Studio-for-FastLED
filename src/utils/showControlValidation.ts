/*
 * Rules for shows and player controls: what the show engine needs, how
 * controls map and collide, and controls that are wired but can do nothing.
 * Split from validateGraph.ts, which still exports all of it.
 */
import type { StudioNode, StudioEdge } from '../state/graphStore'
import { NODE_LIBRARY } from '../state/nodeLibrary'
import { formatSignalRange, outputSignalRange, signalRangeMismatch } from '../nodes/shared/signalRange'
import type { SignalRangeMismatch } from '../nodes/shared/signalRange'
import { playerControlFunction, type PlayerControlFunction } from '../state/player/playerControlAssignments'
import { buttonBankEntryForHandle } from '../state/player/buttonBank'
import { hasAudioOutputStage } from '../state/audio/audioOutput'
import { controlChainDestinations, controlChainSinks } from '../codegen/player/playerDisplays'
import type { DisplayDocumentRegistry } from '../state/displays/displayDocument'
import { displayControlWires, displayControlWiresInertReason } from '../state/player/wireFirstControls'
import { engineFrameOutputs, musicPlayerHasMusic } from '../state/upload/buildMode'
import { shownDesignId } from '../state/displays/transportDisplay'
import {
  displayDocumentTouchOutputPorts, displayWidgetIsControl, displayWidgetTouchOutputPorts, normalizeDisplayControlRole,
} from '../state/displays/displayRegistry'
import { selectedAudioCapabilityKind } from '../state/audio/audioCapabilities'
import { outputPortDataType } from '../build/boardLinks'
import { nodeLabel } from './graphDiagnostics'
import { PATTERN_SET_SWITCH_TYPE, collectionPatternIds, patternSetSources } from '../state/patterns/patternSets'
import { asSlideshowOrder, changedOnlyByControls } from '../state/patterns/patternSlideshow'

interface PlayerControlMappingIssue {
  id: string
  domain: 'volume' | 'brightness'
  nodeIds: string[]
  nodeLabel: string
  message: string
}

interface DirectControlCollisionIssue {
  id: string
  nodeIds: string[]
  nodeLabel: string
  title: string
  message: string
  fix: string
}

interface ShowEngineIssue {
  id: string
  severity: 'error' | 'warning'
  title: string
  message: string
  fix: string
  nodeIds: string[]
  nodeLabel: string
}

/** A wired Pattern Set Switch: what plays through it, and what each side holds. */
function patternSetSwitchIssues(nodes: StudioNode[], edges: StudioEdge[]): ShowEngineIssue[] {
  const byId = new Map(nodes.map((node) => [node.id, node]))
  return nodes.filter((node) => node.data.nodeType === PATTERN_SET_SWITCH_TYPE).flatMap((node) => {
    const found: ShowEngineIssue[] = []
    const report = (id: string, severity: ShowEngineIssue['severity'], title: string, message: string, fix: string, others: string[] = []) =>
      found.push({ id: `${node.id}-${id}`, severity, title, message, fix, nodeIds: [node.id, ...others], nodeLabel: nodeLabel(node) })
    const targets = edges.filter((edge) => edge.source === node.id).flatMap((edge) => byId.get(edge.target) ?? [])
    if (targets.length === 0) return found
    for (const target of targets) {
      if (target.data.nodeType === 'PatternSlideshow') {
        if (patternSetSources(nodes, edges, target.id).sets
          && asSlideshowOrder((target.data.properties as Record<string, unknown>).order) === 'Sequence') {
          report('sequence', 'error', 'A Sequence cannot run across two pattern sets',
            `${nodeLabel(target)} is set to Sequence, whose steps walk one list of patterns, but a Pattern Set Switch feeds it two.`,
            'Set Pattern Order to Random or Sequential, or wire one Pattern Collection straight to the slideshow.', [target.id])
        }
      } else {
        report('engine', 'error', 'Pattern Set Switch works with a Pattern Slideshow only',
          `${nodeLabel(target)} cannot switch between two pattern sets, so the build would have no patterns to play.`,
          'Use a Pattern Slideshow, or wire one Pattern Collection straight in.', [target.id])
      }
    }
    for (const [port, name] of [['a', 'Patterns A'], ['b', 'Patterns B']] as const) {
      const edge = edges.find((entry) => entry.target === node.id && entry.targetHandle === port)
      const source = edge && byId.get(edge.source)
      if (source && source.data.nodeType !== 'PatternCollection') {
        report(`${port}-source`, 'error', `${name} needs a Pattern Collection`,
          `${nodeLabel(source)} is wired to ${name}, and the switch reads patterns only from a Pattern Collection.`,
          `Wire a Pattern Collection into ${name}.`, [source.id])
      } else if (collectionPatternIds(source).length === 0) {
        report(`${port}-empty`, 'warning', `${name} has no patterns`,
          `Nothing is in the set on ${name}, so the switch has only one set to play and Select does nothing.`,
          source ? `Add patterns to ${nodeLabel(source)}.` : `Wire a Pattern Collection into ${name}.`, source ? [source.id] : [])
      }
    }
    return found
  })
}

/** The jobs that change the pattern. A Player Controls node has a row for each, and both players take them as inputs. */
const PATTERN_JOBS: ReadonlySet<string> = new Set(['patternSelect', 'patternPrevious', 'patternNext'])

/** Whether anything wired here can change the pattern. A bundle from a screen or a Home Assistant light is taken to. */
function takesPatternSteps(id: string, nodes: StudioNode[], edges: StudioEdge[], seen = new Set<string>()): boolean {
  if (seen.has(id)) return false
  seen.add(id)
  return edges.some((edge) => {
    if (edge.target !== id) return false
    if (PATTERN_JOBS.has(edge.targetHandle ?? '')) return true
    if (edge.targetHandle !== 'controls') return false
    const source = nodes.find((node) => node.id === edge.source)
    return !!source && (source.data.nodeType !== 'ControlMap' || takesPatternSteps(source.id, nodes, edges, seen))
  })
}

/** Auto Change off with nothing to change the pattern stays on the opening one for good. */
function autoChangeIssues(nodes: StudioNode[], edges: StudioEdge[]): ShowEngineIssue[] {
  return nodes.filter((node) => (node.data.nodeType === 'PatternSlideshow' || node.data.nodeType === 'PatternMaster')
    && changedOnlyByControls(node.data.properties as Record<string, unknown>,
      edges.some((edge) => edge.target === node.id && edge.targetHandle === 'autoChange'))
    && !takesPatternSteps(node.id, nodes, edges)
    && patternSetSources(nodes, edges, node.id).sets === null)
    .map((node) => ({
      id: `${node.id}-auto-change`,
      severity: 'warning',
      title: `Nothing changes the pattern on ${nodeLabel(node)}`,
      message: 'Auto Change is off, so the show stays on the pattern it opens with until a control changes it, and no control is connected.',
      fix: 'Wire a button, remote, encoder or screen control to Previous Pattern or Next Pattern, or turn Auto Change on.',
      nodeIds: [node.id],
      nodeLabel: nodeLabel(node),
    }))
}

/**
 * The two nodes that run a collection, and the hardware each one needs.
 *
 * They used to be one node: a Music Player with no card attached *was* the
 * music-free show, which meant the difference between the two workflows was
 * invisible on the canvas and the failure — a player with nothing to play —
 * looked like a working graph. Now each says what it is, so each can be told
 * what it is missing.
 */
export function showEngineIssues(nodes: StudioNode[], edges: StudioEdge[]): ShowEngineIssue[] {
  const issues: ShowEngineIssue[] = []
  // Straight, or through frame nodes the engine runs as its post-chain.
  const reachesOutput = (node: StudioNode): boolean => engineFrameOutputs(node, nodes, edges).length > 0

  for (const master of nodes.filter((node) => node.data.nodeType === 'PatternMaster')) {
    if (!reachesOutput(master)) continue
    const hasMusic = musicPlayerHasMusic(master, nodes)
    const hasAmplifier = hasAudioOutputStage(nodes)
    if (hasMusic && hasAmplifier) continue
    const missing = !hasMusic && !hasAmplifier
      ? 'an SD card and an amplifier'
      : !hasMusic ? 'an SD card' : 'an amplifier'
    issues.push({
      id: `${master.id}-player-hardware`,
      severity: 'error',
      title: `Music Player has no music to play — this build is missing ${missing}`,
      message: 'A Music Player plays music from a card, or from a phone over Bluetooth, and drives an amplifier. '
        + 'Without both a source and an amplifier, the build has no decoder, and the sketch renders this node as a black fill.',
      fix: hasMusic
        ? 'Add an amplifier on the Hardware tab, or swap the Music Player for a Pattern Slideshow, '
          + 'which runs the same collection on a timer and needs neither.'
        : 'Add the missing part on the Hardware tab, set Music Source to Bluetooth to play from a phone, '
          + 'or swap the Music Player for a Pattern Slideshow, which runs the same collection on a timer and needs neither.',
      nodeIds: [master.id],
      nodeLabel: nodeLabel(master),
    })
  }

  for (const slideshow of nodes.filter((node) => node.data.nodeType === 'PatternSlideshow')) {
    const collectionEdge = edges.find((edge) =>
      edge.target === slideshow.id && (edge.targetHandle ?? '') === 'patternset')
    if (!collectionEdge) {
      issues.push({
        id: `${slideshow.id}-patterns`,
        severity: 'warning',
        title: 'Pattern Slideshow has no patterns',
        message: 'No Pattern Collection is wired to the Pattern Slideshow.',
        fix: 'Connect a Pattern Collection pattern-set output to the Pattern Slideshow.',
        nodeIds: [slideshow.id],
        nodeLabel: nodeLabel(slideshow),
      })
    }

    // A slideshow hosts no decoder, so the decoder source has nothing to tap.
    // Caught here rather than on a bench, where it presents as a mic that never
    // hears anything.
    const audioEdge = edges.find((edge) =>
      edge.target === slideshow.id && (edge.targetHandle ?? '') === 'audio')
    const audioNode = audioEdge
      && nodes.find((node) => node.id === audioEdge.source && node.data.nodeType === 'Audio')
    // Audio Reactive fades on silence. With nothing to listen to, every frame
    // is silence, so the slideshow fades to black and stays there. A wired
    // Audio Reactive does the same whenever its wire is on.
    const reactiveWired = edges.some((edge) =>
      edge.target === slideshow.id && edge.targetHandle === 'audioReactive')
    if (!audioNode && (reactiveWired
      || (slideshow.data.properties as Record<string, unknown>).audioReactive === true)) {
      issues.push({
        id: `${slideshow.id}-audio-reactive-unwired`,
        severity: 'error',
        title: 'Audio-reactive Pattern Slideshow has no audio',
        message: 'Audio Reactive fades the slideshow to black during silence. With no Audio node '
          + 'wired to it, the slideshow hears only silence and stays black.',
        fix: 'Wire an Audio node set to Microphone or Line Input into the slideshow\'s Audio input, '
          + (reactiveWired ? 'or disconnect the Audio Reactive wire.' : 'or turn Audio Reactive off.'),
        nodeIds: [slideshow.id],
        nodeLabel: nodeLabel(slideshow),
      })
    }
    if (audioNode) {
      const kind = selectedAudioCapabilityKind(
        nodes, (audioNode.data.properties as Record<string, unknown>).sourceId)
      if (kind === 'decoder') {
        issues.push({
          id: `${slideshow.id}-audio-decoder`,
          severity: 'error',
          title: 'Pattern Slideshow cannot listen to the Audio Decoder',
          message: 'The decoder is the Music Player’s own audio. A slideshow plays no files, '
            + 'so there is no decoded stream for it to analyse.',
          fix: 'Set the Audio node to Microphone or Line Input, or use a Music Player instead.',
          nodeIds: [slideshow.id, audioNode.id],
          nodeLabel: nodeLabel(audioNode),
        })
      }
    }
  }

  issues.push(...patternSetSwitchIssues(nodes, edges), ...autoChangeIssues(nodes, edges))
  return issues
}

/** Check conflicting mappings across a complete chained Player Controls domain. */
export function playerControlMappingIssues(nodes: StudioNode[], edges: StudioEdge[]): PlayerControlMappingIssue[] {
  const controls = nodes.filter((node) => node.data.nodeType === 'ControlMap')
  const byId = new Map(controls.map((node) => [node.id, node]))
  const neighbours = new Map(controls.map((node) => [node.id, new Set<string>()]))
  for (const edge of edges) {
    if (edge.targetHandle !== 'controlsIn' || !byId.has(edge.source) || !byId.has(edge.target)) continue
    neighbours.get(edge.source)?.add(edge.target)
    neighbours.get(edge.target)?.add(edge.source)
  }

  const issues: PlayerControlMappingIssue[] = []
  const visited = new Set<string>()
  for (const control of controls) {
    if (visited.has(control.id)) continue
    const component: string[] = []
    const pending = [control.id]
    visited.add(control.id)
    while (pending.length > 0) {
      const id = pending.pop()!
      component.push(id)
      for (const neighbour of neighbours.get(id) ?? []) {
        if (visited.has(neighbour)) continue
        visited.add(neighbour)
        pending.push(neighbour)
      }
    }

    const componentIds = new Set(component)
    const wiredHandles = new Set(edges
      .filter((edge) => componentIds.has(edge.target) && edge.targetHandle)
      .map((edge) => edge.targetHandle as string))
    for (const domain of ['volume', 'brightness'] as const) {
      const stepHandles = domain === 'volume' ? ['volumeUp', 'volumeDown'] : ['brightnessUp', 'brightnessDown']
      if (!wiredHandles.has(domain) || !stepHandles.some((handle) => wiredHandles.has(handle))) continue
      const first = byId.get(component[0])!
      issues.push({
        id: `player-controls-${component.slice().sort().join('-')}-${domain}`,
        domain,
        nodeIds: component,
        nodeLabel: nodeLabel(first),
        message: `${domain === 'volume' ? 'Volume' : 'Brightness'} has both an absolute control and up/down buttons in the same Player Controls chain`,
      })
    }
  }
  return issues
}

/**
 * A single physical action must not reach the same destination twice: once
 * directly and once through a Player Controls node bundle.
 *
 * Two separate buttons mapped to the same Play/Pause or LED Toggle action are
 * fine. The bad shape is one source output feeding both routes. LED outputs
 * apply their bundle and direct inputs in separate passes, so a doubled
 * blackout press toggles off and immediately back on; slideshow pattern steps
 * can similarly advance twice.
 */
export function directControlCollisionIssues(nodes: StudioNode[], edges: StudioEdge[]): DirectControlCollisionIssue[] {
  const byId = new Map(nodes.map((node) => [node.id, node]))
  const libraryByType = new Map(NODE_LIBRARY.map((definition) => [definition.type, definition]))
  const controlMaps = new Set(nodes.filter((node) => node.data.nodeType === 'ControlMap').map((node) => node.id))
  const upstreamMaps = new Map<string, string[]>()
  for (const edge of edges) {
    if (edge.targetHandle !== 'controlsIn' || !controlMaps.has(edge.source) || !controlMaps.has(edge.target)) continue
    upstreamMaps.set(edge.target, [...(upstreamMaps.get(edge.target) ?? []), edge.source])
  }

  const upstreamClosure = (root: string): string[] => {
    const seen = new Set<string>()
    const pending = [root]
    while (pending.length > 0) {
      const id = pending.pop()!
      if (seen.has(id)) continue
      seen.add(id)
      pending.push(...(upstreamMaps.get(id) ?? []))
    }
    return [...seen]
  }

  const sourceKey = (edge: StudioEdge): string => `${edge.source}:${edge.sourceHandle ?? ''}`
  const issues: DirectControlCollisionIssue[] = []
  const seenIssues = new Set<string>()
  for (const destination of nodes) {
    const actionInputs = new Set(libraryByType.get(destination.data.nodeType)?.actionInputs ?? [])
    if (actionInputs.size === 0) continue
    const controlsEdges = edges.filter((edge) =>
      edge.target === destination.id
      && edge.targetHandle === 'controls'
      && controlMaps.has(edge.source))
    if (controlsEdges.length === 0) continue

    const bundledSources = new Map<string, { edge: StudioEdge; controlMapId: string }>()
    for (const controlsEdge of controlsEdges) {
      for (const controlMapId of upstreamClosure(controlsEdge.source)) {
        for (const controlEdge of edges) {
          if (controlEdge.target !== controlMapId) continue
          const action = playerControlFunction(controlEdge.targetHandle)
          if (!action || action.kind !== 'momentary' || !actionInputs.has(action.id)) continue
          bundledSources.set(`${action.id}|${sourceKey(controlEdge)}`, { edge: controlEdge, controlMapId })
        }
      }
    }
    if (bundledSources.size === 0) continue

    for (const directEdge of edges) {
      if (directEdge.target !== destination.id) continue
      const action = playerControlFunction(directEdge.targetHandle)
      if (!action || action.kind !== 'momentary' || !actionInputs.has(action.id)) continue
      const duplicate = bundledSources.get(`${action.id}|${sourceKey(directEdge)}`)
      if (!duplicate) continue
      const issueId = `direct-control-collision-${destination.id}-${action.id}-${directEdge.source}-${directEdge.sourceHandle ?? 'out'}`
      if (seenIssues.has(issueId)) continue
      seenIssues.add(issueId)
      const source = byId.get(directEdge.source)
      const controlMap = byId.get(duplicate.controlMapId)
      const sourceName = source ? nodeLabel(source) : directEdge.source
      const destinationName = nodeLabel(destination)
      const controlMapName = controlMap ? nodeLabel(controlMap) : 'Player Controls'
      issues.push({
        id: issueId,
        nodeIds: [directEdge.source, duplicate.controlMapId, destination.id],
        nodeLabel: destinationName,
        title: `${action.label} reaches ${destinationName} twice`,
        message: `${sourceName} sends ${action.label} to ${destinationName} both directly and through ${controlMapName}. `
          + 'That one press would be applied twice.',
        fix: 'Keep either the direct action wire or the Player Controls route for that source, not both.',
      })
    }
  }
  return issues
}

export interface InertControlIssue {
  id: string
  reason: 'unplaced' | 'unconnected'
  /** A control a template gave a job, which the Touch node's Controls wire
   *  would carry; reported per panel rather than per control. */
  templateRole: boolean
  panelId: string
  touchNodeId: string
  displayId: string
  widgetId: string
  widgetLabel: string
  panelLabel: string
}

/**
 * Touch controls that exist and are doing nothing, in both directions.
 *
 * A control created by wiring it and never placed is the one worth saying out
 * loud: the firmware can read it and no finger can reach it, and there is
 * nothing on the canvas to see, because the widget lives in a screen design
 * one workspace away. The other direction — placed, driving nothing — is
 * visible in the designer but not from the graph.
 *
 * Warnings, and nothing is removed. A control drawn before its wire, or wired
 * before it is composed onto the screen, is an ordinary half-finished state
 * rather than a fault, and deleting either half to resolve it would throw away
 * work the author has not finished doing.
 *
 * The third inert cause — wired to a property the node currently ignores —
 * is deliberately **not** reported here. It is already said on the wire, it is
 * one dropdown away from being live, and a Geometry Field with a knob belonging
 * to another variant is a correct graph; a warning that fires on one of those
 * teaches people to stop reading the drawer.
 */
export function inertControlIssues(
  nodes: StudioNode[],
  edges: StudioEdge[],
  displayDocuments?: DisplayDocumentRegistry,
): InertControlIssue[] {
  if (!displayDocuments) return []
  const issues: InertControlIssue[] = []
  for (const panel of nodes.filter((node) => node.data.nodeType === 'TransportDisplay')) {
    // A design set aside for a fixed layout is not on the glass at all, so
    // "no finger can reach it" is true of every control and says nothing.
    const displayId = shownDesignId(panel.data.properties)
    const document = displayId ? displayDocuments[displayId] : undefined
    if (!document) continue
    const touch = nodes.find((node) => node.data.nodeType === 'TouchInput'
      && String(node.data.properties.panelId ?? '') === panel.id)
    if (!touch) continue

    // This glass's own wires: a shared design is wired panel by panel.
    const wired = displayControlWires(displayId, nodes, edges, panel.id)
    // A template's controls travel on the Touch node's one Controls wire, so
    // once that wire exists they have their jobs without a cable each. A second
    // control with a role already taken is not on it, and is judged like any other.
    const controlsWired = edges.some((edge) => edge.source === touch.id && edge.sourceHandle === 'controls')
    const carried = new Set(displayDocumentTouchOutputPorts(document)
      .flatMap((port) => (port.carriedByControls ? [port.id] : [])))
    for (const widget of document.widgets) {
      const hasRole = displayWidgetIsControl(widget.type)
        && normalizeDisplayControlRole(widget.properties?.controlRole) !== null
      const onBundle = displayWidgetTouchOutputPorts(widget).some((port) => carried.has(port.id))
      if (onBundle && controlsWired) continue
      const templateRole = hasRole && (onBundle || !controlsWired)
      const reason = displayControlWiresInertReason(document, widget, wired.get(widget.id) ?? [], nodes)
      if (reason !== 'unplaced' && reason !== 'unconnected') continue
      issues.push({
        id: `${panel.id}-${widget.id}-${reason}`,
        reason,
        templateRole,
        panelId: panel.id,
        touchNodeId: touch.id,
        displayId,
        widgetId: widget.id,
        widgetLabel: widget.label.trim() || widget.type,
        panelLabel: nodeLabel(panel),
      })
    }
  }
  return issues
}

interface SignalRangeIssue {
  edgeId: string
  sourceId: string
  targetId: string
  targetLabel: string
  message: string
  fix: string
  title: string
  /** The same fact in one line, for the status bar at connection time. */
  hint: string
  /** The domain the target reads, so the drawer's fix can fill it in. */
  range: SignalRangeMismatch
}

/**
 * Wires carrying a 0–1 signal into an input that reads some other domain.
 *
 * The graph on screen is the graph the author drew — nothing is disconnected,
 * nothing errors, the pattern just sits nearly dark. That is the expensive
 * kind of mistake, and the only place it can be caught is here, by comparing
 * what the source promises against the slider the target reads. See
 * `nodes/shared/signalRange.ts` for why one side is derived and the other listed.
 */
export function signalRangeIssues(nodes: StudioNode[], edges: StudioEdge[]): SignalRangeIssue[] {
  const byId = new Map(nodes.map((node) => [node.id, node]))
  const issues: SignalRangeIssue[] = []
  for (const edge of edges) {
    const source = byId.get(edge.source)
    const target = byId.get(edge.target)
    if (!source || !target) continue
    const sourceRange = outputSignalRange(source.data.nodeType, edge.sourceHandle, source.data.properties)
    if (!sourceRange) continue
    const range = signalRangeMismatch(target.data.nodeType, edge.targetHandle, sourceRange)
    if (!range) continue
    const sourcePort = (source.data.outputs as { id: string; label?: string }[] | undefined)
      ?.find((port) => port.id === edge.sourceHandle)
    const targetPort = (target.data.inputs as { id: string; label?: string }[] | undefined)
      ?.find((port) => port.id === edge.targetHandle)
    const sourceName = `${nodeLabel(source)} ${sourcePort?.label ?? edge.sourceHandle}`
    const targetName = `${nodeLabel(target)} ${targetPort?.label ?? edge.targetHandle}`
    const span = formatSignalRange(range)
    const sourceSpan = formatSignalRange(sourceRange)
    issues.push({
      edgeId: String(edge.id),
      sourceId: source.id,
      targetId: target.id,
      targetLabel: nodeLabel(target),
      title: `${targetName} reads ${span}, not 0–1`,
      message: `${sourceName} carries ${sourceSpan}, which does not match ${targetName}'s ${span} range.`,
      fix: `Insert a Map Range between them with In ${sourceSpan} and Out ${span}.`,
      hint: sourceRange.min === 0 && sourceRange.max === 1
        ? `${targetName} reads ${span}, not 0–1 — insert a Map Range with Out ${span}`
        : `${targetName} reads ${span}, not ${sourceSpan} — insert a Map Range with Out ${span}`,
      range,
    })
  }
  return issues
}

export function findSignalRangeWarnings(nodes: StudioNode[], edges: StudioEdge[]): string[] {
  return signalRangeIssues(nodes, edges).map((issue) => `${issue.message} ${issue.fix}`)
}

/**
 * The same finding, one line, for the moment the wire is drawn.
 *
 * A range mismatch is a fact about the two ports, not about how finished the
 * graph is, so it is the one thing worth saying immediately: it is already
 * wrong and no later wiring makes it right. Everything else Graph Health
 * reports can be transiently true halfway through building a patch, which is
 * why the drawer keeps it and the canvas does not.
 */
export function findSignalRangeHints(nodes: StudioNode[], edges: StudioEdge[]): string[] {
  return signalRangeIssues(nodes, edges).map((issue) => issue.hint)
}

/**
 * One control given two jobs on the same Player Controls node.
 *
 * A press is one event, so a button wired to both Brightness Up and
 * Brightness Down sends +step and -step in the same frame and nets to
 * nothing; a pair that does not cancel is still one press doing two things,
 * which no physical control can be read as doing. Every row is a port that
 * accepts the wire, so nothing stops it being drawn; this is where it is said.
 */
export function sharedControlSourceIssues(nodes: StudioNode[], edges: StudioEdge[]): string[] {
  const byId = new Map(nodes.map((node) => [node.id, node]))
  const jobsBySource = new Map<string, { target: StudioNode; source: StudioNode; functions: string[] }>()
  for (const edge of edges) {
    const target = byId.get(edge.target)
    const source = byId.get(edge.source)
    if (!target || !source || target.data.nodeType !== 'ControlMap') continue
    const entry = playerControlFunction(edge.targetHandle)
    if (!entry) continue
    const key = `${edge.target}|${edge.source}|${edge.sourceHandle ?? ''}`
    const existing = jobsBySource.get(key)
    if (existing) existing.functions.push(entry.label)
    else jobsBySource.set(key, { target, source, functions: [entry.label] })
  }
  const issues: string[] = []
  for (const { target, source, functions } of jobsBySource.values()) {
    if (functions.length < 2) continue
    issues.push(
      `${nodeLabel(source)} drives ${functions.length} controls on ${nodeLabel(target)} `
      + `(${functions.join(', ')}). One press cannot mean two things — `
      + 'give each job its own control, or disconnect the wires you do not want.',
    )
  }
  return issues
}

/**
 * The buttons that do a continuous job in steps, by that job's id: up then
 * down, or previous then next.
 *
 * Only the pairing lives here. The words come from the node the wire lands
 * on, so advice names rows the author can find there — Previous Pattern and
 * Next Pattern for Pattern Selection, not a "Pattern Selection Up" that no
 * node has.
 */
const CONTINUOUS_CONTROL_STEPPERS: Readonly<Record<string, readonly [string, string]>> = {
  volume: ['volumeUp', 'volumeDown'],
  brightness: ['brightnessUp', 'brightnessDown'],
  patternSelect: ['patternPrevious', 'patternNext'],
}

const LIBRARY_BY_TYPE = new Map(NODE_LIBRARY.map((definition) => [definition.type, definition]))

interface PortLike { id: string; label: string; dataType: string }

/** An input as this node declares it: its own minted ports first, then the library's. */
function declaredInput(node: StudioNode, id: string | null | undefined): PortLike | undefined {
  const own = (node.data as { inputs?: readonly PortLike[] }).inputs?.find((port) => port.id === id)
  return own ?? LIBRARY_BY_TYPE.get(node.data.nodeType)?.inputs.find((port) => port.id === id)
}

/** An output in words, including a Button's rows, which live in its properties. */
function outputPortName(node: StudioNode, handle: string | null | undefined): string {
  const own = (node.data as { outputs?: readonly PortLike[] }).outputs
  const library = LIBRARY_BY_TYPE.get(node.data.nodeType)?.outputs ?? []
  const button = node.data.nodeType === 'ButtonBank'
    ? buttonBankEntryForHandle((node.data.properties as Record<string, unknown>).buttons, handle) : undefined
  const ports = own?.length ? own : library
  const port = button?.label ?? ports.find((entry) => entry.id === handle)?.label
  return port && (button || ports.length > 1) ? `${nodeLabel(node)}’s ${port}` : nodeLabel(node)
}

/**
 * Whether an input is one of the jobs a physical control is given.
 *
 * Player Controls has a row per job, and every node a Controls wire can end
 * at also takes some jobs as wires of their own — an LED output's Brightness,
 * Music Player's Volume and Next. A port named for a job, of that job's type,
 * on a node that reads the Controls bundle means that job, which is what lets
 * one rule judge both.
 */
function controlJobInput(target: StudioNode, handle: string | null | undefined): PlayerControlFunction | undefined {
  const entry = playerControlFunction(handle)
  if (!entry) return undefined
  if (target.data.nodeType === 'ControlMap') return entry
  if (declaredInput(target, 'controls')?.dataType !== 'playercontrols') return undefined
  return declaredInput(target, entry.id)?.dataType === entry.dataType ? entry : undefined
}

/**
 * A press driving a level, or a level driving a press.
 *
 * `portsCompatible` lets bool and float interconvert, which is right for
 * arithmetic and wrong for a physical control: a button on Volume or on an
 * LED output's Brightness jumps between off and full — and rests at off, so
 * the fixture stays dark until somebody holds the button — while a knob on
 * Play / Pause fires each time it passes halfway.
 */
function controlKindMismatch(
  target: StudioNode,
  edge: StudioEdge,
  source: StudioNode | undefined,
): { title: string; message: string; fix: string } | null {
  const entry = controlJobInput(target, edge.targetHandle)
  if (!entry || !source) return null
  // A Button's rows are read from its properties as well as its ports.
  const sourceType = outputPortDataType(source, edge.sourceHandle)
  if ((sourceType !== 'bool' && sourceType !== 'float') || sourceType === entry.dataType) return null
  const job = `${declaredInput(target, entry.id)?.label ?? entry.label} on ${nodeLabel(target)}`
  if (entry.kind === 'momentary') {
    return {
      title: 'A knob is doing a button’s job',
      message: `${job} is driven by a knob, so it fires each time the knob passes halfway.`,
      fix: 'Use a button.',
    }
  }
  const steppers = (CONTINUOUS_CONTROL_STEPPERS[entry.id] ?? [])
    .map((id) => declaredInput(target, id)?.label)
    .filter((label): label is string => !!label)
  // An output's or player's own step inputs are hidden until exposed or wired.
  const hidden = target.data.nodeType === 'ControlMap' ? '' : ' (Expose input shows them)'
  return {
    title: 'A button is doing a knob’s job',
    message: `${job} is driven by a press, so it only jumps between off and full.`,
    fix: steppers.length === 2
      ? `Use a knob, or the ${steppers[0]} and ${steppers[1]} rows${hidden} for buttons.`
      : 'Use a knob or a slider.',
  }
}

interface PlayerControlIssue {
  nodeId: string
  nodeLabel: string
  edgeId: string
  title: string
  message: string
  fix: string
}

/**
 * A wired Player Controls row that nothing downstream can act on, or a
 * control of the wrong kind on any control job.
 *
 * Every function is a port on the node, so a wire can land on one whose job
 * the bundle's destination does not have — Volume on a chain that reaches
 * only an LED output, Next Pattern on a Performance Generator whose patterns
 * come from the show file. The wire connects and does nothing, which is the
 * failure that leaves someone pressing a button and blaming their soldering.
 * A bundle that reaches nothing yet is not judged: the node body says so.
 *
 * The kind rule (`controlKindMismatch`) is judged wherever a job is wired:
 * on a Player Controls row, and straight into the node that does the job.
 */
export function unusablePlayerControlIssues(nodes: StudioNode[], edges: StudioEdge[]): PlayerControlIssue[] {
  const byId = new Map(nodes.map((node) => [node.id, node]))
  const issues: PlayerControlIssue[] = []
  const reached = new Map<string, { sinks: Set<string>; names: string[] }>()
  const reach = (control: StudioNode) => {
    let found = reached.get(control.id)
    if (!found) {
      found = {
        sinks: controlChainSinks(control.id, edges, byId),
        names: [...controlChainDestinations(control.id, edges, byId)]
          .map((id) => byId.get(id)).filter((node): node is StudioNode => !!node).map(nodeLabel).sort(),
      }
      reached.set(control.id, found)
    }
    return found
  }
  for (const edge of edges) {
    const target = byId.get(edge.target)
    const entry = target && controlJobInput(target, edge.targetHandle)
    if (!target || !entry) continue
    if (target.data.nodeType === 'ControlMap') {
      const { sinks, names } = reach(target)
      if (sinks.size > 0 && !entry.destinations.some((destination) => sinks.has(destination))) {
        issues.push({
          nodeId: target.id, nodeLabel: nodeLabel(target), edgeId: edge.id,
          title: 'A control here does nothing',
          message: `${entry.label} on ${nodeLabel(target)} does nothing: its Controls reach ${names.join(', ')}, which cannot act on it.`,
          fix: 'Move the wire to a row the destination can act on, or wire Controls to a node that has this job.',
        })
        continue
      }
    }
    const mismatch = controlKindMismatch(target, edge, byId.get(edge.source))
    if (mismatch) issues.push({ nodeId: target.id, nodeLabel: nodeLabel(target), edgeId: edge.id, ...mismatch })
  }
  return issues
}

export function findUnusablePlayerControlWarnings(nodes: StudioNode[], edges: StudioEdge[]): string[] {
  return unusablePlayerControlIssues(nodes, edges).map((issue) => `${issue.message} ${issue.fix}`)
}

/** The control graph's typed refusal, as the routing walks append it. */
const CONTROL_GRAPH_TYPE_CAUSE = /\.([A-Za-z0-9_:-]+): control graph requires (bool|float|color); this source or port is unsupported\./

const CONTROL_VALUE_WORDS: Record<string, string> = { bool: 'on / off', float: 'a level', color: 'a colour' }

/**
 * A firmware refusal that leads with its cause.
 *
 * The routing walks headline the consumer ("LED Matrix: a generated show
 * controller cannot evaluate the wire feeding brightness."), follow it with
 * general advice, and append the control graph's own reason last, in its
 * terms ("Button.button-1: control graph requires float; …"). Read in that
 * order the one sentence that says what is wrong arrives after the advice
 * for every other case. This finds that reason, says it in the canvas's
 * words — the row and port labels the author sees — and puts it first. When
 * the reason is a button on a level, or a knob on a press, the fix is the
 * same rule's fix rather than the general advice.
 */
export function controlGraphCause(
  text: string,
  nodes: StudioNode[],
  edges: StudioEdge[],
): { message: string; fix?: string; edgeIds: string[] } | null {
  const match = CONTROL_GRAPH_TYPE_CAUSE.exec(text)
  if (!match) return null
  const before = text.slice(0, match.index)
  // The walk names a node by its label, or its id when it has none.
  const source = nodes
    .map((node) => ({ node, name: String(node.data.label || node.id) }))
    .filter(({ name }) => name && before.endsWith(name))
    .sort((a, b) => b.name.length - a.name.length)[0]
  if (!source) return null
  const [, port, required] = match
  const rest = `${before.slice(0, before.length - source.name.length)} ${text.slice(match.index + match[0].length)}`
    .replace(/\s+/g, ' ').trim()
  const byId = new Map(nodes.map((node) => [node.id, node]))
  const wires = edges.filter((edge) => edge.source === source.node.id && (edge.sourceHandle ?? '') === port)
  const wire = wires.find((edge) => {
    const target = byId.get(edge.target)
    return target && declaredInput(target, edge.targetHandle)?.dataType === required
  }) ?? wires[0]
  const target = wire && byId.get(wire.target)
  const kind = wire && target ? controlKindMismatch(target, wire, source.node) : null
  const inputLabel = wire && target ? declaredInput(target, wire.targetHandle)?.label : undefined
  const split = rest.match(/^(.+?[.!?])(?:\s+(\S[\s\S]*))?$/)
  const advice = split?.[2]
  // The walk names the input by its id; the node shows its label.
  const headline = (split?.[1] ?? rest).replace(
    `the wire feeding ${wire?.targetHandle}.`, `the wire feeding ${inputLabel ?? wire?.targetHandle}.`)
  if (kind) return { message: `${kind.message} ${headline}`.trim(), fix: kind.fix, edgeIds: [wire!.id] }
  const from = outputPortName(source.node, port)
  const actual = outputPortDataType(source.node, port)
  const into = target ? `${inputLabel ?? wire!.targetHandle} on ${nodeLabel(target)}` : ''
  const want = CONTROL_VALUE_WORDS[required] ?? required
  // A matching kind means the source itself is what the build cannot read
  // (a Beat Detect on a microphone under an SD player), not the value it sends.
  const cause = actual === required
    ? `${from} is not something this build can read${into ? ` for ${into}` : ''}.`
    : actual && CONTROL_VALUE_WORDS[actual]
      ? `${from} sends ${CONTROL_VALUE_WORDS[actual]}, but ${into || 'the input it feeds'} needs ${want}.`
      : `${from} is not something this build can read as ${want}${into ? ` for ${into}` : ''}.`
  return {
    message: `${cause} ${headline}`.trim(),
    ...(advice ? { fix: advice } : {}),
    edgeIds: wire ? [wire.id] : [],
  }
}

export function findSharedControlSourceWarnings(nodes: StudioNode[], edges: StudioEdge[]): string[] {
  return sharedControlSourceIssues(nodes, edges)
}

export function findPlayerControlMappingWarnings(nodes: StudioNode[], edges: StudioEdge[]): string[] {
  return playerControlMappingIssues(nodes, edges).map((issue) => `${issue.message} — the absolute control will override button changes`)
}
