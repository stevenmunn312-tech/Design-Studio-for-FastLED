import { playerControlGraph } from '../codegen/player/playerControlGraph'
import { cppCode } from '../codegen/cppReachability'
import { playerAudioSwitch } from '../codegen/player/playerAudioSwitch'
import { musicPlayerTiming } from '../state/player/musicPlayerTiming'
import { normalizedSeed } from '../state/evaluator/random'
import type { DisplayDocumentRegistry } from '../state/displays/displayDocument'
import type { CustomDisplayAssets } from '../codegen/displays/customDisplayShowCpp'
import type { PhonePageArt } from '../state/peripherals/phonePage/phonePageHtml'

export interface PlayerDisplayBuildOptions {
  displayDocuments?: DisplayDocumentRegistry
  customDisplayAssets?: CustomDisplayAssets
  /** The loaded art of the Web Remote page designs, by design id. */
  phonePageArt?: Readonly<Record<string, PhonePageArt>>
}

// Assembles the music-sync upload payload from the graph and the analysed songs:
// the player sketch and the SD file list (/music/*.mp3 + /shows/*.show). Used
// by the Build & Upload panel when an SDCard node is on the bench, and — via
// `buildShowPlayerForMeasurement` — by the live capacity meter, so the meter
// measures the sketch that will actually be flashed.
//
// There is no provisioner sketch here any more: the player carries the
// file-receive protocol itself, so the helper flashes it once and pushes the
// files through it.

import type { Edge } from '@xyflow/react'
import { useGraphStore } from '../state/graphStore'
import type { StudioNode, StudioNodeData } from '../state/graphStore'
import type { GroupRegistry } from '../state/graphEvaluator'
import type { MusicEntry } from '../state/player/musicStore'
import { bakeBrowserThumbnails } from './browserThumbnails'
import { collectionPatternNames } from './patternNames'
import { generatePlayerSketch, playerConfigFromGraph, playerParticlesFromGraph } from '../codegen/playerSketchGenerator'
import { playerParticlesActive } from '../codegen/player/playerParticlesConfig'
import { playerDisplaysFromGraph } from '../codegen/player/playerDisplays'
import { buildPatternRenderers, patternRenderersUseAudio } from '../codegen/showGenerator'
import {
  generatedShowPaletteNames, generatedShowPatternNames, performanceOptionsFromProperties,
  performanceTransitionStyles, showFileToBinary, showPaletteNames, showPatternNames,
  showTransitionStyles, transitionStyleIds,
} from '../codegen/performanceGenerator'
import { builtinShowPatternClocks, builtinShowPatternGroupId, builtinShowPatternGroups } from '../state/player/builtinShowPatterns'
import type { ShowFile } from '../types/showFile'
import type { ShowUploadFile } from './backendClient'
import { stereoVuEmitsFromGraph } from '../codegen/audio/stereoVuMeterCpp'
import { selectedPhysicalBoardProfile } from '../build/boards/boardProfiles'
import { boardSupportsTelemetry } from '../codegen/deviceTelemetryCpp'
import { wiredPatternCollection, wiredShowPalettes, wiredTransitionStyles } from '../state/patterns/patternCollectionWiring'
import { showFreshnessIssues, type ShowFreshnessIssue } from '../state/player/showFreshness'
import { musicPlayerSource, resolveBuildMode } from '../state/upload/buildMode'
import { bluetoothDeviceName } from '../state/player/bluetoothSink'
import { DEMO_TRACK_FILE } from '../state/player/demoTrack'
import { playerRoleParams, showParamSlots } from '../state/player/showParams'
import { normalizeRadioStations, radioAccessCodeProblem, radioStationPagePort } from '../state/player/radioStations'
import { networkSketchCpp } from '../codegen/peripherals/networkCpp'
import { wirelessUpdateFirmware } from '../codegen/peripherals/wirelessUpdateCpp'
import { wirelessUpdatesIn } from '../state/peripherals/wirelessUpdates'
import { getNetworkCredentials } from '../state/peripherals/networkCredentials'
import { boardNetworkIdentity, networkBoardIn } from '../state/peripherals/boardNetwork'
import { wiredNetworkIn } from '../state/peripherals/ethernetModule'
import { webRemoteMdnsName } from '../state/peripherals/webRemote'
import { homeAssistantShowLink } from '../state/peripherals/homeAssistant'
import { asSlideshowOrder } from '../state/patterns/patternSlideshow'
import { asPatternSteps, sequenceRoleNames } from '../state/patterns/patternSequence'

export { wiredPatternCollection } from '../state/patterns/patternCollectionWiring'

const nodeType = (n: StudioNode) => (n.data as StudioNodeData).nodeType

/**
 * True when the bench has an SD card on it.
 *
 * Presence, not wiring. The card used to be gated on an edge into the LED
 * output's `sdcard` input, but that edge carried nothing — every function that
 * builds the payload, this file's own `buildShowPayload` included, finds the
 * node by scanning and ignores the wiring entirely. So the noodle only ever
 * decided whether the button appeared, which is a job the part's existence
 * does better now that a card is added in the hardware view rather than
 * dragged onto a canvas.
 */
export function sdCardConnected(nodes: StudioNode[]): boolean {
  return nodes.some((n) => nodeType(n) === 'SDCard')
}

export function musicPlayerConnected(nodes: StudioNode[], edges: Edge[]): boolean {
  return resolveBuildMode(nodes, edges).engineKind === 'music-player'
}

/**
 * True only for the offline music-show workflow.
 *
 * Three things, all required. An SD card is ordinary hardware: its presence
 * alone must not replace a normal sketch upload with the music player. A
 * Performance Generator is the graph-level declaration that the card carries
 * timed show files. And the generator's `frame` must actually reach an LED
 * output, because that edge is what names the hardware the player will drive —
 * without it there is no show to build, only a guess about where it would go.
 *
 * That last condition mirrors `isPatternShow`, which has always demanded the
 * Pattern Master's frame reach a MatrixOutput before hijacking the sketch.
 */
export function sdShowConnected(nodes: StudioNode[], edges: Edge[]): boolean {
  return resolveBuildMode(nodes, edges).mode === 'player'
}

/** Number of songs ready (analysed) to upload. */
export function readySongCount(entries: MusicEntry[]): number {
  return entries.filter((e) => e.status === 'done' && e.show).length
}

const safeTitle = (s: string) => s.replace(/[^a-zA-Z0-9_\- ]/g, '_')

/** Names Windows before 11 opens as a device, whatever extension follows. */
const WINDOWS_DEVICE_NAME = /^(con|prn|aux|nul|com\d|lpt\d) *$/i

/** One card file name per song. Titles that differ only in characters a file
 *  name cannot hold, or in case, which FAT ignores, still get their own. */
function songFileNames(titles: readonly string[]): string[] {
  const used = new Set<string>()
  return titles.map((title) => {
    const safe = safeTitle(title)
    const base = WINDOWS_DEVICE_NAME.test(safe) ? `${safe}_` : safe
    let name = base
    for (let n = 2; used.has(name.toLowerCase()); n++) name = `${base} ${n}`
    used.add(name.toLowerCase())
    return name
  })
}

/**
 * Generate the player sketch for a given pattern set.
 *
 * Shared by the real upload and by the capacity meter, so the meter measures
 * the binary that will actually be flashed rather than an approximation of it.
 * Everything that moves the sketch's size is a parameter here; the song title
 * is the one input that does not, which is what lets the meter run before any
 * song has been analysed.
 */
export function buildShowPlayer(
  nodes: StudioNode[],
  edges: Edge[],
  groups: GroupRegistry,
  opts: {
    patternSet?: string[]; bakedAudio: boolean; preferredTrack: string; genericPlayer?: boolean
    /** A performance player's songs, as safe titles, in play order from `preferredTrack`. */
    tracks?: readonly string[]
    fqbn?: string; psramAllowed?: boolean; projectName?: string
    /** The shows going onto the card; a performance player compiles the patterns and transitions they name. */
    shows?: readonly ShowFile[]
  } & PlayerDisplayBuildOptions,
): string {
  // A collection (version 2) show carries its pattern group ids in patternSet;
  // compile those subgraphs into render_pN() so the player draws the user's own
  // patterns instead of the built-in enum set. "Use group inputs" threads the
  // section energy, (normalised) speed, and palette into each pattern's
  // `reactivity`/`speed`/`palette` roles.
  const build = resolveBuildMode(nodes, edges)
  const selectedEngine = build.mode === 'player' ? build.engine : null
  const pgProps = (selectedEngine?.data as StudioNodeData | undefined)?.properties
    ?? (nodes.find((n) => nodeType(n) === 'PerformanceGenerator' || nodeType(n) === 'PatternMaster')?.data as StudioNodeData | undefined)?.properties
    ?? {}
  const profiles = wiredPatternCollection(nodes, edges, selectedEngine?.id)
  // Shared with the preview's entry-reset answer (state/player/showParams.ts).
  const showParams = showParamSlots(opts.shows ?? [])
  const roleParams = playerRoleParams(!!pgProps.useGroupInputs, showParams)
  const patternSet = opts.patternSet ?? []
  const entryPolicies = patternSet.length > 0
    ? patternSet.map((id) => profiles.entry[profiles.ids.indexOf(id)] ?? 'restart')
    : undefined
  // A show without a collection names built-in patterns. They compile from the
  // nodes the preview draws them with, taking the show's palette and its raw
  // 0–2 speed, as the preview sets them on the nodes, each at its own clock.
  const builtinNames = !opts.genericPlayer && patternSet.length === 0
    ? opts.shows?.length ? showPatternNames(opts.shows) : generatedShowPatternNames()
    : []
  // A Music Player's sequence drives the group inputs its steps set. The
  // decoded song fills the audio ones itself.
  const stepInputs = opts.genericPlayer && asSlideshowOrder(pgProps.order) === 'Sequence'
    ? sequenceRoleNames(asPatternSteps(pgProps.sequence, patternSet), true).filter((name) => !roleParams.includes(name))
    : []
  const renderers = patternSet.length > 0
    ? buildPatternRenderers(patternSet, groups, [...roleParams, ...stepInputs], true, true, entryPolicies)
    : builtinNames.length > 0
      ? {
          ...buildPatternRenderers(builtinNames.map(builtinShowPatternGroupId), builtinShowPatternGroups(builtinNames),
            ['speed', 'palette'], true, true, undefined, builtinShowPatternClocks(builtinNames)),
          rawSpeed: true,
        }
      : undefined
  const particleFx = playerParticlesFromGraph(nodes, edges, selectedEngine?.id)
  // FastLED's audio processor is sizeable. Link it when a compiled pattern
  // consumes audio or Player Particles needs live beat events.
  // Names are not baked: they cost no evaluation and no trust decision, so a
  // panel keeps naming patterns even where the pictures could not be made.
  const patternNames = collectionPatternNames(
    nodes, edges, useGraphStore.getState().graphs,
    build.templateDisplaySourceIds ?? undefined,
  )
  const order = asSlideshowOrder(pgProps.order)
  // A wired Auto Change can turn on at any moment, so its timing is compiled in.
  const patternTiming = musicPlayerTiming({
    ...pgProps, ...(edges.some((edge) => edge.target === selectedEngine?.id && edge.targetHandle === 'autoChange') ? { autoChange: true } : {}),
  })
  // The control graph takes the player as a Home Assistant light that drives
  // it needs it: its patterns as the light's effects, and how far the light
  // goes with a player that plays this way.
  const controlGraph = playerControlGraph(
    nodes, edges, opts.displayDocuments, selectedEngine?.id, groups,
    selectedEngine && opts.genericPlayer ? {
      patternNames: patternNames[selectedEngine.id] ?? [],
      link: homeAssistantShowLink(patternSet.length, order === 'Sequence'),
    } : null,
    opts.phonePageArt,
  )
  const stereoVuMeters = stereoVuEmitsFromGraph(nodes, edges, {
    active: opts.bakedAudio ? '(_decoderTapLive || audioEnvFrames > 0)' : '_decoderTapLive',
    left: '_audioLeftLevel', right: '_audioRightLevel', beat: '_audioBeat',
  }, controlGraph.scalarInputs)
  // A Music Player draws from its own pool. A performance player compiles the
  // styles its shows composite, edits included, and no transition when none
  // changes pattern; with no show yet, those a generated show can reach, which
  // is none from a one-pattern collection.
  const wiredStyles = selectedEngine ? wiredTransitionStyles(nodes, edges, selectedEngine.id) : []
  const performanceStyles = opts.shows?.length ? showTransitionStyles(opts.shows)
    : patternSet.length === 1 ? [] : performanceTransitionStyles(wiredStyles)
  const transitionIds = opts.genericPlayer ? transitionStyleIds(wiredStyles)
    : performanceStyles.length ? transitionStyleIds(performanceStyles) : []
  const hasEnergyTags = profiles.energyTags.some((tags) => tags.length > 0)
  const ramps = (opts.shows ?? []).some((show) => show.events.some((event) => Number(event.params.rampMs ?? 0) > 0))
  const decoderTap = patternRenderersUseAudio(renderers)
    || playerParticlesActive(particleFx, controlGraph.particleInputs)
    || stereoVuMeters.length > 0
    || (opts.genericPlayer === true && patternTiming.autoChange && (pgProps.beatTransitions === true || pgProps.energyPacing === true || hasEnergyTags
      || !!controlGraph.timingInputs.beatTransitions || !!controlGraph.timingInputs.energyPacing))
    || controlGraph.usesDecoderBeat
  return generatePlayerSketch(playerConfigFromGraph(nodes, edges, opts.fqbn, selectedEngine?.id), renderers, {
    audioEnvelope: opts.bakedAudio && (!!renderers || stereoVuMeters.length > 0),
    decoderTap,
    preferredTrack: opts.preferredTrack,
    tracks: opts.tracks,
    genericPlayer: opts.genericPlayer,
    patternOrder: order,
    // A timed Performance show plays its own schedule; only the Music Player
    // draws its picks from the random generators a Seed fixes.
    seed: opts.genericPlayer ? normalizedSeed(pgProps.seed) : 0,
    patternProfiles: patternSet.length > 1 && patternTiming.autoChange ? {
      weights: patternSet.map((id) => profiles.weights[profiles.ids.indexOf(id)] ?? 1),
      energy: patternSet.map((id) => profiles.energyTags[profiles.ids.indexOf(id)] ?? []),
      sections: patternSet.map((id) => profiles.sectionTags[profiles.ids.indexOf(id)] ?? []),
    } : undefined,
    sequence: order === 'Sequence' ? asPatternSteps(pgProps.sequence, patternSet) : undefined,
    ramps,
    showParams,
    patternTiming,
    transitionIds,
    // The palettes a SET_PALETTE can name: the shows', or a generated show's.
    paletteNames: opts.genericPlayer ? [] : opts.shows?.length
      ? showPaletteNames(opts.shows)
      : generatedShowPaletteNames({
        ...performanceOptionsFromProperties(pgProps),
        palettes: selectedEngine ? wiredShowPalettes(nodes, edges, selectedEngine.id)?.palettes ?? [] : [],
      }),
    psramAllowed: opts.psramAllowed,
    controlGraph,
    customDisplayAssets: opts.customDisplayAssets,
    // Asked for on the Board, honoured only where Serial.printf exists.
    telemetry: nodes.some((n) => nodeType(n) === 'Board'
      && (n.data as StudioNodeData).properties?.reportTelemetry === true)
      && boardSupportsTelemetry(selectedPhysicalBoardProfile(nodes)?.targetFamilies),
    // The panel on a finished build is fed by the player itself, so each wire
    // from Music Player is resolved to the expression that reads it on device.
    displays: playerDisplaysFromGraph(nodes, edges, {
      controlSources: controlGraph.displaySources,
      sourceIds: build.templateDisplaySourceIds ?? undefined,
      ledStatusFor: controlGraph.ledStatusFor,
      clockFor: controlGraph.clockFor,
    }),
    // Baked here rather than in the generator: baking evaluates patterns, and
    // only this side knows whether the workspace has been trusted. Without it
    // a Pattern Browser builds and says NO PATTERNS.
    thumbnails: bakeBrowserThumbnails(
      nodes, edges, groups, useGraphStore.getState().trusted,
      build.templateDisplaySourceIds ?? undefined,
    ),
    patternNames,
    particleFx,
    stereoVuMeters,
    bootLabel: opts.projectName,
    deviceLabel: selectedPhysicalBoardProfile(nodes)?.label,
    bluetooth: opts.genericPlayer && selectedEngine && musicPlayerSource(selectedEngine) === 'Bluetooth'
      ? { name: bluetoothDeviceName(pgProps.bluetoothName) }
      : undefined,
    radio: opts.genericPlayer && selectedEngine && musicPlayerSource(selectedEngine) === 'Internet Radio'
      ? internetRadioFromGraph(nodes, selectedEngine)
      : undefined,
    wirelessUpdate: wirelessUpdatesIn(nodes)
      ? { network: networkSketchCpp(nodes), firmware: (options) => wirelessUpdateFirmware(nodes, options) }
      : undefined,
    // The Audio node's Source switch: the decoder and a microphone or line input.
    audioSwitch: opts.genericPlayer ? playerAudioSwitch(nodes, edges, opts.fqbn) : undefined,
  })
}

/**
 * An Internet Radio player's stations, card playlist and phone page, and the
 * shared network it streams over. The access code, like the Wi-Fi password,
 * comes from this browser's credential store, never from the project.
 */
function internetRadioFromGraph(nodes: StudioNode[], player: StudioNode) {
  const props = player.data.properties as Record<string, unknown>
  // The board's own name: the page answers where the board does.
  const hostname = boardNetworkIdentity(networkBoardIn(nodes)).hostname
  const hasWebRemote = nodes.some((node) => nodeType(node) === 'WebRemoteInput')
  const code = getNetworkCredentials(player.id).accessCode ?? ''
  return {
    stations: normalizeRadioStations(props.stations),
    card: nodes.some((node) => nodeType(node) === 'SDCard'),
    page: props.stationPage === true
      ? {
          port: radioStationPagePort(hasWebRemote),
          // A Web Remote announces the board already; a second MDNS.begin would fight it.
          mdnsName: hasWebRemote ? null : webRemoteMdnsName(hostname),
          hostName: webRemoteMdnsName(hostname),
          wired: wiredNetworkIn(nodes) !== null,
          accessCode: radioAccessCodeProblem(code) === null ? code : '',
        }
      : null,
    network: networkSketchCpp(nodes),
  }
}

/**
 * The player sketch the capacity meter should measure, or null when there is
 * no show to build.
 *
 * Deliberately independent of the analysed songs. The player's size is set by
 * the collection's patterns, the LED configuration and the audio path — not by
 * which track it opens — so waiting for an analysis would blank the meter for
 * exactly as long as someone is composing the show, which is when it earns its
 * place. A baked envelope is assumed because it is the larger build: reporting
 * the smaller one and then flashing the bigger is the failure this whole
 * change exists to stop. The analysed shows are taken when there are some
 * (`options.shows`), only because they decide which transitions compile.
 */
export function buildShowPlayerForMeasurement(
  nodes: StudioNode[],
  edges: Edge[],
  groups: GroupRegistry = {},
  fqbn = '',
  psramAllowed = false,
  projectName = '',
  options: PlayerDisplayBuildOptions & { shows?: readonly ShowFile[] } = {},
): string | null {
  const build = resolveBuildMode(nodes, edges)
  if (build.mode !== 'player') return null
  const { ids } = wiredPatternCollection(nodes, edges, build.engine?.id)
  return buildShowPlayer(nodes, edges, groups, {
    patternSet: ids,
    bakedAudio: build.engineKind !== 'music-player',
    preferredTrack: '',
    genericPlayer: build.engineKind === 'music-player',
    fqbn,
    psramAllowed,
    projectName,
    ...options,
  })
}

export { analysedShows } from '../state/player/analysedShows'

/**
 * Why the analysed shows on hand cannot be packaged as they stand.
 *
 * The one place that asks, so the deploy popup can say it and
 * `buildShowPayload` can refuse on it without the two drifting apart. Empty
 * when the shows and the wired collection agree, which is the normal case and
 * the one the generator keeps true by regenerating on a change.
 */
export function showPackagingIssues(
  nodes: StudioNode[],
  edges: Edge[],
  entries: MusicEntry[],
  groups: GroupRegistry = {},
): ShowFreshnessIssue[] {
  const build = resolveBuildMode(nodes, edges)
  // A generic music player compiles the wired collection directly and reads no
  // `.show` file, so a stale show is not part of what it builds.
  if (build.engineKind === 'music-player') return []
  const done = entries.filter((e) => e.status === 'done' && e.show)
  if (done.length === 0) return []
  const { ids } = wiredPatternCollection(nodes, edges, build.engine?.id)
  return showFreshnessIssues(
    done.map((entry) => ({
      songTitle: entry.show!.songTitle,
      patternSet: entry.show!.patternSet,
      edited: entry.edited,
      locks: entry.show!.locks,
      durationMs: entry.show!.durationMs,
      events: entry.show!.events,
    })),
    ids,
    new Set(Object.keys(groups)),
  )
}

/** Where the bundled demo track lands on the card. */
export const DEMO_TRACK_SD_PATH = `/music/${safeTitle(DEMO_TRACK_FILE.replace(/\.mp3$/i, ''))}.mp3`

/**
 * True when an upload would leave an SD-card Music Player with no song of its
 * own to play: no analysed song in the Music Library. The demo track goes onto
 * the card then, so a board flashed from the starter plays the same music the
 * preview did instead of sitting silent. Songs the user copied onto the card
 * themselves are invisible from here; the demo only joins them.
 */
export function musicPlayerUsesDemoTrack(nodes: StudioNode[], edges: Edge[], entries: MusicEntry[]): boolean {
  const build = resolveBuildMode(nodes, edges)
  return build.engineKind === 'music-player' && !!build.engine
    && musicPlayerSource(build.engine) === 'SD Card'
    && !entries.some((entry) => entry.status === 'done' && entry.show)
}

/**
 * Build the player sketch and the SD file list. Returns null when there are no
 * analysed songs to upload, or when the shows no longer match the collection
 * they were generated from — packaging a drifted show writes a card that plays
 * the wrong patterns in perfect sync, which reads as a broken feature rather
 * than a stale file. The player reads `/music/*.mp3` and the matching
 * `/shows/<name>.show`, so both share the song's safe title.
 */
export function buildShowPayload(
  nodes: StudioNode[],
  edges: Edge[],
  entries: MusicEntry[],
  groups: GroupRegistry = {},
  opts: {
    fqbn?: string; psramAllowed?: boolean; fqbnOpt?: string; projectName?: string
    /** The bundled demo track's bytes, written when `musicPlayerUsesDemoTrack`. */
    demoTrack?: Blob
  } & PlayerDisplayBuildOptions = {},
): { player: string; files: ShowUploadFile[]; fqbnOpt?: string } | null {
  const done = entries.filter((e) => e.status === 'done' && e.show)
  const build = resolveBuildMode(nodes, edges)
  const genericPlayer = build.engineKind === 'music-player'
  if (done.length === 0 && !genericPlayer) return null
  if (showPackagingIssues(nodes, edges, entries, groups).length > 0) return null
  const { ids: playerPatternSet } = wiredPatternCollection(nodes, edges, build.engine?.id)

  // A collection (version 2) show carries its pattern group ids in patternSet;
  // compile those subgraphs into render_pN() so the player draws the user's own
  // patterns instead of the built-in enum set. "Use group inputs" threads the
  // section energy, (normalised) speed, and palette into each pattern's
  // `reactivity`/`speed`/`palette` roles.
  // Name the songs the player should open: the library's first ready song,
  // then the rest in library order, each with its own show. Without them the
  // sketch scans /music and takes whatever sorts first, which on a card
  // carrying files from an earlier session is somebody else's song — and its
  // show, so the result looks like broken sync rather than the wrong file.
  const fileNames = songFileNames(done.map((entry) => entry.show!.songTitle))
  const tracks = genericPlayer ? [] : fileNames
  const player = buildShowPlayer(nodes, edges, groups, {
    patternSet: genericPlayer ? playerPatternSet : done[0].show!.patternSet,
    // Decoded PCM is primary; retain the analysed envelope as a fallback when
    // a show file it plays carries one.
    bakedAudio: !genericPlayer && done.some((entry) => !!entry.show?.audio),
    preferredTrack: tracks[0] ?? '',
    tracks,
    genericPlayer,
    shows: done.map((entry) => entry.show!),
    fqbn: opts.fqbn,
    psramAllowed: opts.psramAllowed,
    projectName: opts.projectName,
    displayDocuments: opts.displayDocuments,
    customDisplayAssets: opts.customDisplayAssets,
    phonePageArt: opts.phonePageArt,
  })

  // The same slots the player compiled its built-in patterns in.
  const builtinSlots = showPatternNames(done.map((entry) => entry.show!))
  const files: ShowUploadFile[] = []
  const playerCode = cppCode(player)
  const roleCommands = new Set(['SET_PALETTE', 'SET_SPEED', 'SET_ENERGY'])
  // A Bluetooth player's music is on the phone and a radio's on the air:
  // flash them, and write no card.
  const streamed = genericPlayer && !!build.engine && musicPlayerSource(build.engine) !== 'SD Card'
  for (const [index, e] of streamed ? [] : done.entries()) {
    const title = fileNames[index]
    files.push({ path: `/music/${title}.mp3`, data: e.file })
    // A music player never opens a show file.
    if (!genericPlayer) {
      const show = {
        ...e.show!,
        events: e.show!.events.filter((event) => !roleCommands.has(event.cmd)
          || playerCode.includes(`case CMD_${event.cmd}:`)),
        audio: /\baudioEnv\b/.test(playerCode) ? e.show!.audio : undefined,
      }
      files.push({ path: `/shows/${title}.show`, data: new Blob([showFileToBinary(show, builtinSlots)]) })
    }
  }
  if (opts.demoTrack && musicPlayerUsesDemoTrack(nodes, edges, entries)) {
    files.push({ path: DEMO_TRACK_SD_PATH, data: opts.demoTrack })
  }
  return { player, files, fqbnOpt: opts.fqbnOpt }
}
