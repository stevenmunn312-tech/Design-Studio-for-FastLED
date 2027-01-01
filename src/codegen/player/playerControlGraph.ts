import type { GroupRegistry } from '../../state/evaluator/types'
import type { StudioNode, StudioEdge } from '../../state/graphStore'
import type { DisplayDocumentRegistry } from '../../state/displays/displayDocument'
import { SONG_INFO_PORTS } from '../../state/player/songInfo'
import { PLAYER_SONG_EXPRESSIONS } from './playerSongInfoCpp'
import { timingPortsRead } from '../../state/patterns/patternSlideshow'
import { templateControlRouting } from '../displays/templateControlRouting'
import { resolveShowTarget } from '../../state/player/showTarget'
import { playerSourceExpressions } from '../displays/displaySourceExpressions'
import { controlReferenceCpp, type ControlReference } from '../controlGraph'
import { DISPLAY_TEXT_BUFFER_BYTES } from '../../state/displays/displayText'
import { expandGroups } from '../../state/expandGroups'
import { resolveAudioCapabilitySource } from '../../state/audio/audioCapabilities'
import { AUDIO_SOURCE_INPUT, audioSourceSwitchFor } from '../../state/audio/audioSourceSwitch'
import { beatDetectThreshold } from '../../audio/beatDetection'
import { nativeBeatGateCpp } from '../audio/nativeBeatGateCpp'
import { floatLit, safeId } from '../cppLiterals'
import { stereoVuControlInputs } from '../audio/stereoVuMeterCpp'
import { enginePostChain, routePostChain } from '../enginePostChain'
import { playerParticleControlInputs, playerParticleLiveInputs } from './playerParticlesConfig'
import type { HomeAssistantShow } from '../../state/peripherals/homeAssistant'
import { phonePageDesigns } from '../../state/displays/mountedDisplays'
import type { PhonePageArt } from '../../state/peripherals/phonePage/phonePageHtml'

/**
 * One player, one cursor, one collection.
 *
 * Stem-composed symbol names (_sel_player, THUMB_COUNT_player) are derived from
 * this by both the emitting and the referencing code.
 */
export const PLAYER_SELECTION_STEM = 'player'

/**
 * What an SD player can answer for a widget bound to its panel's source.
 *
 * The track it is holding, from the one table the fixed layouts already read,
 * plus the pattern it is rendering. It lives beside the routing walk rather
 * than in the sketch generator because validation, the asset hook and the
 * sketch all resolve their bindings through this one walk — a table held by the
 * generator alone would have had the other two reporting every bound field as
 * unanswerable.
 */
export const PLAYER_SOURCE_EXPRESSIONS = playerSourceExpressions(PLAYER_SONG_EXPRESSIONS, {
  // Counted from one, matching what the browser publishes and what a person
  // reading "3 of 12" expects.
  indexExpr: `((float)(_sel_${PLAYER_SELECTION_STEM}.active + 1))`,
  countExpr: '((float)PATTERN_COUNT)',
  nameExpr: `_patNameStr_${PLAYER_SELECTION_STEM}(_sel_${PLAYER_SELECTION_STEM}.active)`,
})

/**
 * The node types this template runs, and whose runtime song sources it owns.
 *
 * Both build this sketch: a Music Player decodes a track and rotates its own
 * collection, a Performance Generator plays one against a timed show file.
 * Either is holding a file, so either can answer for the track — which is why
 * they share `DISPLAY_SOURCE_NODE_TYPES`' `player` kind as well.
 */
const PLAYER_ENGINE_NODE_TYPES = ['PatternMaster', 'PerformanceGenerator']

/** Only the engine this template runs owns runtime song sources. */
export function playerControlGraph(
  nodes: StudioNode[], edges: StudioEdge[], documents?: DisplayDocumentRegistry, engineId?: string, groups: GroupRegistry = {},
  /** The player as a Home Assistant light that drives it needs it: its patterns' names and how far the light goes. */
  light: Omit<HomeAssistantShow, 'engineId'> | null = null,
  /** The loaded art of the page designs, by design id. */
  phonePageArt?: Readonly<Record<string, PhonePageArt>>,
) {
  // Read off the graph as given: a remote inside a group serves its list page.
  const phoneDesign = phonePageDesigns(nodes, documents, phonePageArt)
  const expanded = expandGroups(nodes, edges, groups)
  nodes = expanded.nodes
  edges = expanded.edges
  const master = nodes.find((node) => PLAYER_ENGINE_NODE_TYPES.includes(node.data.nodeType)
    && (!engineId || node.id === engineId))
  // The track report is opened by a Song Info node now, not by the player's
  // own ports. Only one actually fed by this player counts: an unwired Song
  // Info node has no music behind it, and resolving it to the template's
  // accessors anyway would report the track on a wire nothing connected.
  const songNodes = master
    ? nodes.filter((node) => node.data.nodeType === 'SongInfo'
      && edges.some((edge) => edge.target === node.id
        && edge.targetHandle === 'display' && edge.source === master.id))
    : []
  const songNodeIds = new Set(songNodes.map((node) => node.id))
  const sources: ControlReference[] = songNodes.flatMap((node) => (
    SONG_INFO_PORTS.map((port) => ({ nodeId: node.id, port: port.id, type: port.dataType }))
  ))
  // An SD player's Audio source is its decoder. Native Beat Detect forwards
  // the same beat as the detector inside a collected pattern.
  const decoderBeats = new Set(nodes.filter((node) => node.data.nodeType === 'BeatDetect'
    && edges.some((edge) => edge.target === node.id && edge.targetHandle === 'audio'
      && edge.sourceHandle === 'audio'
      && nodes.some((source) => source.id === edge.source && source.data.nodeType === 'Audio'
        && resolveAudioCapabilitySource(nodes, source.data.properties.sourceId)?.kind === 'decoder')))
    .map((node) => node.id))
  sources.push(...[...decoderBeats].map((nodeId): ControlReference => ({ nodeId, port: 'beat', type: 'bool' })))
  // The Audio node's Source switch, read with the other controls: a press as
  // a bool, a number as a float (state/audio/audioSourceSwitch.ts).
  const audioSwitch = audioSourceSwitchFor(nodes, edges)
  const audioSourceInput = audioSwitch && audioSwitch.sources.length > 1
    ? [{ nodeId: audioSwitch.audioNode.id, port: AUDIO_SOURCE_INPUT, type: audioSwitch.drive === 'press' ? 'bool' as const : 'float' as const }]
    : []
  const drivenOutput = master ? resolveShowTarget(nodes, edges, master.id).target : null
  // Frame nodes between the player and its LEDs: their number inputs are read
  // here, with the rest of the player's controls.
  const postChain = enginePostChain(nodes, edges, master?.id)
  // The LED output's own Enabled and Brightness, wired: read with the other
  // controls and applied to the strip as a normal sketch applies them.
  const outputScalars = drivenOutput
    ? (['enabled', 'brightness'] as const)
      .filter((port) => edges.some((edge) => edge.target === drivenOutput.id && edge.targetHandle === port))
      .map((port) => ({ nodeId: drivenOutput.id, port, type: port === 'enabled' ? 'bool' as const : 'float' as const }))
    : []
  const vuInputs = stereoVuControlInputs(nodes, edges)
  // A wired Beat drives Beat Transitions and Player Particles' bursts.
  const particleWire = edges.find((edge) => edge.target === master?.id && edge.targetHandle === 'particleFx')
  const bursts = !!particleWire && (
    !!nodes.find((node) => node.id === particleWire.source)?.data.properties.enabled
    || edges.some((edge) => edge.target === particleWire.source && edge.targetHandle === 'enabled'))
  // With Auto Change off for good nothing waits for a beat, nor reads the switches that pace a change.
  const beatTiming = timingPortsRead(master, edges, ['beatTransitions']).length > 0
  const beatSwitchWired = edges.some((edge) => edge.target === master?.id && edge.targetHandle === 'beatTransitions')
  const routing = templateControlRouting(nodes, edges, documents, {
    label: 'an SD player', widgetLabel: 'the SD player', engineId: master?.id ?? null,
    destinationIds: new Set(master ? [master.id] : []), sampledSources: sources,
    scalarInputs: master?.data.nodeType === 'PatternMaster' ? [
      ...((beatTiming && (master.data.properties.beatTransitions === true || beatSwitchWired)) || bursts ? [{ nodeId: master.id, port: 'beat', type: 'bool' as const }] : []),
      ...timingPortsRead(master, edges, ['minTime', 'maxTime', 'transitionSec']).map((port) => ({ nodeId: master.id, port, type: 'float' as const })),
      ...timingPortsRead(master, edges, PLAYER_TIMING_SWITCHES).map((port) => ({ nodeId: master.id, port, type: 'bool' as const })),
      // Player Particles' wired ports, read live as the preview reads them.
      ...playerParticleControlInputs(nodes, edges, master.id),
      ...(postChain?.inputs ?? []),
      ...outputScalars,
      ...vuInputs,
      ...audioSourceInput,
    ] : [...(postChain?.inputs ?? []), ...outputScalars, ...vuInputs],
    sourceExpressions: PLAYER_SOURCE_EXPRESSIONS,
    // The output's wired Enabled and Brightness, or its own fields. Its Controls
    // and LED actions are refused, so status does not latch, and it does not
    // fold in the player's master brightness: the player dims its own frame.
    ledStatus: { drivenIds: new Set(drivenOutput ? [drivenOutput.id] : []), latch: false },
    show: master && light ? { engineId: master.id, ...light } : null,
    phoneDesign,
  })
  routing.errors.push(...expanded.errors)
  const post = routePostChain(postChain, nodes, edges, routing.scalarInputs, routing.errors)
  // Enabled and Brightness on the output the player drives are read above.
  // Its Controls and LED actions would latch a second lamp beside the
  // player's own, so they go to the player instead.
  const outputRuntimePorts = ['controls', 'ledToggle', 'brightnessUp', 'brightnessDown']
  for (const output of nodes.filter((node) => node.data.nodeType === 'MatrixOutput')) {
    const ports = output.id === drivenOutput?.id ? outputRuntimePorts : ['enabled', 'brightness', ...outputRuntimePorts]
    if (edges.some((edge) => edge.target === output.id && ports.includes(edge.targetHandle ?? ''))) {
      routing.errors.push(`${output.data.label || output.id}: an SD player build cannot read ${output.id === drivenOutput?.id ? 'Controls or LED actions' : 'Enabled, Brightness, Controls or LED actions'} wired to ${output.id === drivenOutput?.id ? 'the LED output' : 'an LED output it does not drive'}. `
        + `Route lighting through ${master?.data.nodeType === 'PerformanceGenerator' ? 'Performance Generator' : 'Music Player'} instead; use Player Controls for continuous brightness or a named direct action where one exists.`)
    }
  }
  // Snapshot strings too: a Next action can reset tag buffers in this pass.
  const usedSources = [...routing.graph.usedSamples.values()].filter((source) => songNodeIds.has(source.nodeId))
  const sample = usedSources.flatMap((source) => {
    const variable = controlReferenceCpp(source), expression = source.port === 'volume' ? 'playerVolume' : PLAYER_SONG_EXPRESSIONS[source.port]
    return source.type === 'string'
      ? [`  char ${variable}[${DISPLAY_TEXT_BUFFER_BYTES}]; _dsCopy(${variable}, ${expression});`]
      : [`  ${source.type} ${variable} = ${expression};`]
  })
  const usedDecoderBeats = [...routing.graph.usedSamples.values()].filter((source) => decoderBeats.has(source.nodeId))
  // The same gate the node applies in a pattern and in preview. Its Threshold
  // is read from the node: this sample runs before the control graph, so a
  // wire into it has nothing to resolve against.
  for (const source of usedDecoderBeats) {
    const node = nodes.find((entry) => entry.id === source.nodeId)
    if (edges.some((edge) => edge.target === source.nodeId && edge.targetHandle === 'threshold')) {
      routing.errors.push(`${node?.data.label || source.nodeId}: an SD player build reads Beat Detect's Threshold from the node. Unwire Threshold and set it on the node.`)
    }
    const beat = controlReferenceCpp(source)
    sample.push(...nativeBeatGateCpp(
      { beat, threshold: `${beat}_thr`, cooldownMs: `${beat}_cool`, state: beat },
      floatLit(beatDetectThreshold(node?.data.properties.threshold)),
    ))
  }
  const bundle = master ? routing.bundles.get(master.id) : undefined
  const hasPatternControls = routing.controls.some((control) => control.patternPositionExpr
    || control.buttons.some((button) => button.port.startsWith('pattern')))
  const outputRuntime = drivenOutput ? {
    id: safeId(drivenOutput.id),
    enabledExpr: routing.scalarInputs.get(`${drivenOutput.id}:enabled`) ?? null,
    brightnessExpr: routing.scalarInputs.get(`${drivenOutput.id}:brightness`) ?? null,
  } : null
  return { ...routing, sample, bundle, hasPatternControls, hasSongSources: usedSources.length > 0, post, outputRuntime,
    usesDecoderBeat: usedDecoderBeats.length > 0,
    /** The Audio node's wired Source, read in the loop; absent when nothing switches. */
    audioSourceExpr: audioSwitch ? routing.scalarInputs.get(`${audioSwitch.audioNode.id}:${AUDIO_SOURCE_INPUT}`) : undefined,
    timingInputs: Object.fromEntries(['beat', 'minTime', 'maxTime', 'transitionSec', ...PLAYER_TIMING_SWITCHES].map((port) =>
      [port, routing.scalarInputs.get(`${master?.id}:${port}`)])),
    /** Wired Player Particles ports, by port; absent ports use the node's field. */
    particleInputs: master?.data.nodeType === 'PatternMaster'
      ? playerParticleLiveInputs(nodes, edges, master.id, routing.scalarInputs) : {},
  }
}

/** The Music Player's timing switches, which a wire can drive while it plays. */
const PLAYER_TIMING_SWITCHES = ['autoChange', 'beatTransitions', 'energyPacing', 'dwellsAndBursts'] as const

export type PlayerControlGraph = ReturnType<typeof playerControlGraph>

/**
 * Apply the shared bundle to the player's one transport, after sampling.
 *
 * Pattern steps land one of two ways. Outside Sequence order a step moves the
 * cursor, and the rotation reads any move it did not make as a step. Sequence
 * order walks its own step list: with `sequenceSteps`, steps land in
 * `seqDelta`, where the walker takes them.
 */
export function playerControlApplyCpp(
  bundle: string | undefined, hasPatternSelection: boolean, selectionStem: string, sequenceSteps = false,
): string[] {
  if (!bundle) return []
  return [
    `  if (${bundle}.playPause) playerPlayPause();`,
    `  if (${bundle}.previous) changePlayerTrack(-1);`,
    `  if (${bundle}.next) changePlayerTrack(1);`,
    `  if (${bundle}.hasVolume || ${bundle}.volumeDelta != 0.0f) {`,
    `    playerVolume = constrain((${bundle}.hasVolume ? ${bundle}.volume : playerVolume) + ${bundle}.volumeDelta, 0.0f, 1.0f);`,
    `    applyPlayerVolume();`,
    `  }`,
    `  if (${bundle}.ledToggle) ledsEnabled = !ledsEnabled;`,
    `  if (${bundle}.hasBrightness || ${bundle}.brightnessDelta != 0.0f || ${bundle}.ledToggle) {`,
    `    playerBrightness = constrain((${bundle}.hasBrightness ? ${bundle}.brightness : playerBrightness) + ${bundle}.brightnessDelta, 0.0f, 1.0f);`,
    `    applyPlayerBrightness();`,
    `  }`,
    ...(sequenceSteps
      ? [`  seqDelta += ${bundle}.patternSteps;   // Sequence order walks its own steps`]
      : hasPatternSelection ? [`  _selUpdate(_sel_${selectionStem}, PATTERN_COUNT, ${bundle}.patternSteps);`] : []),
  ]
}
