import { useEffect, useMemo, useState } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { createPortal } from 'react-dom'
import { getGroupRegistry, useBoardPartition, useGraphStore, useRootEdges, useRootNodes } from '../../state/graphStore'
import { boardFqbnTargets, buildDiagnosticsForBoard, findDeployBlockingErrorsForBoard } from '../../utils/multiBoardValidation'
import { useUiStore } from '../../state/uiStore'
import BoardSelector from '../Hardware/BoardSelector'
import { boardOrdinalLabel, useBoardNodes } from '../Hardware/boardSelection'
import { showWorkspaceCodeQuestion } from '../../utils/trustPrompt'
import { workspaceTrustHolds } from '../../state/patterns/patternTrust'
import { uploadBlockReason, type UploadBlockAction } from '../../utils/uploadBlockReason'
import { useUploadStore, boardByFqbn, engineReady, lastSketchFor } from '../../state/upload/uploadStore'
import { useUploadFields } from '../../state/upload/useUploadFields'
import { useNetworkCredentialsStore } from '../../state/peripherals/networkCredentials'
import { useStreamStore } from '../../state/output/streamStore'
import { streamReceiverSignature, useStreamReceiverRecord } from '../../state/output/streamReceiverRecord'
import { useMusicStore } from '../../state/player/musicStore'
import { useProjectStore } from '../../state/projectStore'
import { useCapacityStore } from '../../state/upload/capacityStore'
import { bakeBrowserThumbnails, codeThumbnailsReady } from '../../utils/browserThumbnails'
import { engineVersionNumber } from '../../utils/backendClient'
import { exactBoardLabel } from '../../build/boards/boardProfiles'
import { collectionPatternNames } from '../../utils/patternNames'
import { generateCpp } from '../../codegen/cppGenerator'
import { generateShowSketch } from '../../codegen/showGenerator'
import { platformioExportBlocker } from '../../codegen/platformio/platformioProject'
import { generateStreamReceiverSketch, streamLayoutForGraph, streamReceiverCapabilityNotes } from '../../codegen/sketches/streamReceiverGenerator'
import { generateWiringDiagnosticSketch } from '../../codegen/sketches/wiringDiagnosticGenerator'
import { BLINK_SERIAL_BAUD, generateBlinkSketch } from '../../codegen/sketches/blinkSketch'
import {
  analysedShows, readySongCount, buildShowPayload, buildShowPlayerForMeasurement, musicPlayerUsesDemoTrack, showPackagingIssues,
} from '../../utils/showUpload'
import { fetchDemoTrack } from '../../state/player/demoTrack'
import { unresolvedPartSummaries } from '../../build/parts/partResolution'
import { usePartCatalogueVersion } from '../../build/parts/usePartCatalogueVersion'
import { findMirroredOutputMismatches, findHub75TopologyDiagnosticErrors, findFirmwareRamBudgetIssue } from '../../utils/validateGraph'
import { formatElapsed, summarizeCapacity } from '../../utils/capacityFormat'
import { useElapsedSeconds } from '../../hooks/useElapsedSeconds'
import { useCodegenGraph } from '../../utils/codegenGraph'
import { useModalFocus } from '../../hooks/useModalFocus'
import { useCustomDisplayAssets } from '../../hooks/useCustomDisplayAssets'
import {
  buildHardwareValidationProfile,
  suggestedValidationAction,
  type HardwareValidationAction,
} from '../../utils/hardwareValidation'
import CodeViewPopup from './CodeViewPopup'
import HardwareValidationPopup from './HardwareValidationPopup'
import OutputConsole from './OutputConsole'
import DeviceTelemetryCard from './DeviceTelemetryCard'
import { useDeviceTelemetryStore } from '../../state/upload/deviceTelemetryStore'
import { boardLinkUploadNotes } from '../../state/upload/boardLinkFlash'
import styles from './Upload.module.css'
import { Icon } from '../icons/Icon'
import { controllerSettings } from '../../build/controllerSettings'
import { selectedPhysicalBoardProfile } from '../../build/boards/boardProfiles'
import { musicPlayerSource, resolveBuildMode } from '../../state/upload/buildMode'
import { USB_ONLY_NOTE } from '../../utils/portStatus'
import { useUploadPort } from '../../state/upload/useUploadPort'
import { buildToolsOfflineHint } from '../../utils/buildTools'
import DesktopDownloadNotice from './DesktopDownloadNotice'
import { graphDrivesOutput, readinessLayers } from '../../utils/readinessLayers'
import { outputForm } from '../../state/output/ledOutputForm'
import ReadinessLayers from './ReadinessLayers'

type ReadinessState = 'ready' | 'checking' | 'missing'

/** Resolves once the current state has painted. A hidden page paints no
 *  frames, so a timer stands in rather than leave an upload waiting. */
function painted(): Promise<void> {
  return new Promise((resolve) => {
    requestAnimationFrame(() => setTimeout(resolve, 0))
    setTimeout(resolve, 250)
  })
}

const CAPACITY_LEVEL_CLASS = {
  ok: 'capacityOk', warn: 'capacityWarn', error: 'capacityError', pending: 'capacityPending',
} as const

/** How often the open Upload tab checks which serial ports are present. */
const PORT_CHECK_INTERVAL_MS = 3000

/**
 * The upload tools.
 *
 * `inline` drops the modal shell so the same body can sit in the hardware
 * pane's Upload tab, where these tools now live — uploading is a bench
 * activity, and the bench is drawn right there. The floating dialog remains
 * for the times the pane is collapsed to nothing, which it is allowed to be.
 *
 * `controlsHost` moves the controls column into the workspace sidebar, which
 * on the Upload tab holds these tools rather than the node library — there is
 * no graph to add nodes to while flashing — leaving the console the rest of
 * the pane. With no host (the sidebar collapsed to nothing, or a test
 * rendering this on its own) the controls fall back to their own column
 * beside the console, so the tools are never merely absent.
 */
interface MatrixOutputDeployPopupProps {
  inline?: boolean
  leftInset?: number
  rightInset?: number
  controlsHost?: HTMLElement | null
}

export default function MatrixOutputDeployPopup({
  inline = false,
  leftInset = 0,
  rightInset = 0,
  controlsHost = null,
}: MatrixOutputDeployPopupProps = {}) {
  const [readinessOpen, setReadinessOpen] = useState(false)
  const [validationAction, setValidationAction] = useState<HardwareValidationAction | null>(null)
  // The active board's partition, not the root graph: the sketch, the deploy
  // gate, the readiness rows and the diagnostics below all describe the one
  // board being flashed. Groups and display documents are shared design and
  // stay as they are. See docs/design/multi-board.md.
  const activeBoardId = useUiStore((state) => state.activeBoardId)
  const { nodes, edges, board: activeBoard } = useBoardPartition(activeBoardId)
  const rootNodes = useRootNodes()
  const rootEdges = useRootEdges()
  const boards = useBoardNodes()
  const projectTrusted = useGraphStore((state) => state.trusted)
  const workspaceNodes = useGraphStore((state) => state.nodes)
  const graphData = useGraphStore((state) => state.graphData)
  const supplyPromptDismissed = useGraphStore((state) => state.buildProfile?.supplyPromptDismissed === true)
  const telemetryRun = useDeviceTelemetryStore((state) => state.run)
  const entries = useMusicStore((s) => s.entries)
  const currentProjectId = useProjectStore((s) => s.currentProjectId)
  const projectName = useProjectStore((s) =>
    s.projects.find((project) => project.id === s.currentProjectId)?.name ?? '')
  const uploadTargets = useProjectStore((s) =>
    s.projects.find((project) => project.id === s.currentProjectId)?.uploadTargets)
  const {
    helper, installedCores, selectedFqbn, selectedPort, busy, runStartedAt, status, codeViewOpen,
    refreshHelper, refreshPorts, installCore, activeOutputNodeId,
    openBoardPopup, openCliPopup, openCodeView, closeDeployPopup, openSetupWizard, runUpload, runLastUpload, runShowUpload, exportIno,
    exportPlatformio, exportBinary,
    cancelUpload, setEngine,
    cardReader, setCardReader,
  } = useUploadFields(
    'helper', 'installedCores', 'selectedFqbn', 'selectedPort',
    'busy', 'runStartedAt', 'status', 'codeViewOpen', 'refreshHelper', 'refreshPorts',
    'installCore', 'activeOutputNodeId', 'openBoardPopup', 'openCliPopup', 'openCodeView', 'closeDeployPopup',
    'openSetupWizard', 'runUpload', 'runLastUpload', 'runShowUpload', 'exportIno', 'exportPlatformio', 'exportBinary',
    'cancelUpload', 'setEngine', 'cardReader', 'setCardReader',
  )
  const hasLastSketch = useUploadStore((s) => !!lastSketchFor(s, currentProjectId))
  const { streaming, starting: streamStarting, fps: streamFps, error: streamError, start: startStreaming, stop: stopStreaming } = useStreamStore(useShallow((s) => ({
    streaming: s.streaming, starting: s.starting, fps: s.fps, error: s.error, start: s.start, stop: s.stop,
  })))
  const dialogRef = useModalFocus<HTMLDivElement>(closeDeployPopup)

  const outputNode = nodes.find((n) => n.id === activeOutputNodeId && n.data.nodeType === 'MatrixOutput')
    ?? nodes.find((n) => n.data.nodeType === 'MatrixOutput')
  const ownProps = ((outputNode?.data.properties ?? {}) as Record<string, unknown>)
  const nodeId = outputNode?.id ?? ''
  const isHub75 = outputForm(ownProps) === 'hub75'
  const build = useMemo(() => resolveBuildMode(nodes, edges), [nodes, edges])
  const hasBuildOutput = build.capabilities.buildable
  // A card is ordinary storage hardware until a connected engine selects the
  // player build. SD selection wins over a simultaneous slideshow path.
  const hasSdShow = build.mode === 'player'
  const hasMusicPlayer = build.engineKind === 'music-player'
  // The phone holds the music, so there are no songs to send and no card to write.
  const bluetoothPlayer = hasMusicPlayer && !!build.engine && musicPlayerSource(build.engine) === 'Bluetooth'
  // A radio streams its stations, so it has no songs to send either.
  const radioPlayer = hasMusicPlayer && !!build.engine && musicPlayerSource(build.engine) === 'Internet Radio'

  const board = boardByFqbn(selectedFqbn)
  const platformioBlocker = platformioExportBlocker(selectedFqbn, board?.label)
  const usingFbuild = helper?.engine === 'fbuild'
  const activeEngineReady = engineReady(helper)
  const psramOptions = board?.psram
  const physicalProfile = selectedPhysicalBoardProfile(nodes)
  const psramSupported = !!psramOptions || !!physicalProfile?.psramMode
  const controller = controllerSettings(nodes)
  const usePsram = psramSupported && controller.usePsram
  const psramChoice = psramOptions?.find((o) => o.id === controller.psramMode) ?? psramOptions?.[0]

  // See CapacityWatcher: keyed on the codegen-relevant graph so a node drag
  // behind this popup doesn't re-run the sketch generator every frame.
  const codegenGraph = useCodegenGraph(nodes, edges)
  const codegenBuild = useMemo(
    () => resolveBuildMode(codegenGraph.nodes, codegenGraph.edges),
    [codegenGraph],
  )
  const customAssets = useCustomDisplayAssets(codegenGraph.nodes,
    true, codegenGraph.edges)
  /** Null when the sketch can be generated now; else resolves when it can. */
  const thumbnailsReady = () => codeThumbnailsReady(
    codegenGraph.nodes, codegenGraph.edges, getGroupRegistry(), customAssets.trusted,
    codegenBuild.templateDisplaySourceIds ?? undefined,
  )
  function generateCurrentCode() {
    if (customAssets.pending || customAssets.errors.length > 0) return ''
    // A confirmation dialog may have been open while the document changed.
    if (customAssets.documents !== useGraphStore.getState().displayDocuments
      || customAssets.trusted !== useGraphStore.getState().trusted) return ''
    const groups = getGroupRegistry()
    // A group can change while a confirmation is open, just like a document.
    const preparedGroups = customAssets.groups
    if (Object.keys(groups).length !== Object.keys(preparedGroups).length
      || Object.entries(groups).some(([id, group]) => group.nodes !== preparedGroups[id]?.nodes
        || group.edges !== preparedGroups[id]?.edges)) return ''
    if (codegenBuild.mode === 'player') return buildShowPlayerForMeasurement(codegenGraph.nodes, codegenGraph.edges, groups,
      selectedFqbn, psramSupported, projectName,
      { displayDocuments: customAssets.documents, customDisplayAssets: customAssets.assets,
        phonePageArt: customAssets.phoneArt, shows: analysedShows(entries) }) ?? ''
    // Baked here rather than inside the generator: baking evaluates patterns,
    // and only this side knows whether the workspace has been trusted.
    const opts = {
      psramAllowed: psramSupported,
      bootLabel: projectName,
      thumbnails: bakeBrowserThumbnails(
        codegenGraph.nodes, codegenGraph.edges, groups, customAssets.trusted,
        codegenBuild.templateDisplaySourceIds ?? undefined,
      ),
      // Names are not baked: they cost no evaluation and no trust decision, so
      // a panel keeps naming patterns even where the pictures could not be made.
      patternNames: collectionPatternNames(
        codegenGraph.nodes, codegenGraph.edges, useGraphStore.getState().graphs,
        codegenBuild.templateDisplaySourceIds ?? undefined,
      ),
      displayDocuments: customAssets.documents,
      customDisplayAssets: customAssets.assets,
      phonePageArt: customAssets.phoneArt,
    }
    return codegenBuild.mode === 'show'
      ? generateShowSketch(codegenGraph.nodes, codegenGraph.edges, groups, opts)
      : generateCpp(codegenGraph.nodes, codegenGraph.edges, groups, opts)
  }
  // While this is open, notice a board being unplugged or plugged in: a quick
  // presence check that opens no port, so it cannot disturb the serial monitor
  // or an upload. Paused while the page is hidden.
  useEffect(() => {
    const check = () => {
      if (document.visibilityState === 'visible') void useUploadStore.getState().checkPorts()
    }
    const timer = setInterval(check, PORT_CHECK_INTERVAL_MS)
    return () => clearInterval(timer)
  }, [])

  // Generated only while the code view shows it. A large show or player
  // sketch takes seconds to build, and generating it whenever this tab mounted
  // froze the switch to Upload for that long; upload and export generate their
  // own copy when clicked. The view opens first and says it is generating, so
  // the click answers before the work starts. `null` means still generating.
  const [code, setCode] = useState<string | null>(null)
  useEffect(() => {
    setCode(null)
    if (!codeViewOpen) return
    // A timer inside a frame callback runs after that frame has painted.
    let timer: ReturnType<typeof setTimeout> | undefined
    let closed = false
    const generate = async () => {
      const wait = thumbnailsReady()
      if (wait) await wait
      if (!closed) setCode(generateCurrentCode())
    }
    const frame = requestAnimationFrame(() => { timer = setTimeout(() => void generate(), 0) })
    return () => { closed = true; cancelAnimationFrame(frame); clearTimeout(timer) }
    // generateCurrentCode reads exactly these.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [codeViewOpen, codegenGraph, codegenBuild, psramSupported, projectName, selectedFqbn,
    customAssets.pending, customAssets.errors, customAssets.documents, customAssets.assets, customAssets.phoneArt, customAssets.trusted, customAssets.groups,
    entries])

  const { port, overNetwork } = useUploadPort()
  // "Board 2 · ESP32-S3 DevKit · COM7": which board is being built, once
  // there is more than one to tell apart.
  const boardPrefix = boards.length > 1 && activeBoard ? `${boardOrdinalLabel(boards, activeBoard.id)} · ` : ''
  const target = `${boardPrefix}${exactBoardLabel(nodes, selectedFqbn) ?? board?.label ?? 'No board'} · ${port.text}`
  const portDetected = port.state === 'connected'
  const helperReady = !!helper
  const coreReady = !!board && (usingFbuild || installedCores.includes(board.core))
  const uploadReady = helperReady && activeEngineReady && coreReady && portDetected
  // The tests and the Stream Receiver are flashed over USB alone.
  const usbReady = uploadReady && !overNetwork

  // Every graph rule that blocks a build, in the one list validateGraph and
  // Graph Health read too. Assembling it here is what let rules go missing from
  // the buttons while the drawer called them errors; see
  // findDeployBlockingErrors. The prepared documents are passed because a custom
  // screen's bindings cannot be resolved without them. Asked of the root graph
  // for the active board, so a wire into another board's part blocks this
  // board's build too (docs/design/multi-board.md).
  // Wi-Fi names and passwords live outside the graph, and the network checks
  // read them: without this, a name typed in kept its "missing SSID" warning.
  const networkCredentials = useNetworkCredentialsStore((state) => state.byNodeId)
  // Parts register after load too; the gate must see them.
  const catalogueVersion = usePartCatalogueVersion()
  const graphBlockers = useMemo(
    () => findDeployBlockingErrorsForBoard(rootNodes, rootEdges, activeBoardId, selectedFqbn, customAssets.documents, customAssets.groups, customAssets.phoneArt),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the validators read credentials from their store
    [rootNodes, rootEdges, activeBoardId, selectedFqbn, customAssets.documents, customAssets.groups, customAssets.phoneArt, networkCredentials, catalogueVersion],
  )
  // Parts this version cannot build are named first and by their own words
  // (utils/uploadBlockReason.ts); they are also in `graphBlockers` above.
  // Only an ordinary sketch reads a GPIO expander, so only there is a pin on one buildable.
  const expanderPins = build.mode === 'sketch'
  // eslint-disable-next-line react-hooks/exhaustive-deps -- unresolvedPartSummaries reads the catalogue
  const unresolvedParts = useMemo(() => unresolvedPartSummaries(nodes, { expanderPins }), [nodes, expanderPins, catalogueVersion])
  // Uneven parallel runs are worth saying and never worth blocking — a star
  // with half-length arms is a real build, not a misconfiguration.
  const mirrorNotes = useMemo(() => findMirroredOutputMismatches(nodes, edges), [nodes, edges])
  // Linked boards flashed with an older link drop this board's frames until
  // they are uploaded too: said here, never a blocker, since order does not
  // matter (docs/design/multi-board.md#board-links, "Upload").
  const linkNotes = useMemo(
    () => boardLinkUploadNotes(rootNodes, rootEdges, uploadTargets, activeBoardId),
    [rootNodes, rootEdges, uploadTargets, activeBoardId],
  )
  const liveStreamNotes = useMemo(() => streamReceiverCapabilityNotes(nodes, edges), [nodes, edges])
  const hub75TopologyErrors = useMemo(
    () => findHub75TopologyDiagnosticErrors(nodes, nodeId),
    [nodes, nodeId],
  )
  const ramBudgetIssue = useMemo(
    () => findFirmwareRamBudgetIssue(nodes, edges, customAssets.documents, customAssets.groups),
    [nodes, edges, customAssets.documents, customAssets.groups],
  )

  // Live controller-capacity meter (see CapacityWatcher.tsx, which drives
  // the actual debounced compile-check) — the measured result is the
  // authority here: only a *confirmed* overflow blocks Upload, so editing is
  // never blocked just because a check hasn't completed yet.
  const {
    status: capacityStatus, result: capacityResult, subject: capacitySubject,
    target: capacityTarget, check: runCapacityCheck, cancel: cancelCapacityCheck,
    checkStartedAt: capacityCheckStartedAt,
  } = useCapacityStore(useShallow((s) => ({
    status: s.status, result: s.result, subject: s.subject, target: s.target,
    check: s.check, cancel: s.cancel, checkStartedAt: s.checkStartedAt,
  })))
  const capacitySummary = useMemo(
    () => summarizeCapacity(board, capacityStatus, capacityResult, capacitySubject, capacityTarget?.preparationError),
    [board, capacityStatus, capacityResult, capacitySubject, capacityTarget?.preparationError],
  )
  const canCheckCapacity = !!capacityTarget?.generate && capacityTarget.toolchainReady && capacityStatus !== 'checking'
  const checkingCapacity = capacityStatus === 'checking'
  const checkElapsed = useElapsedSeconds(capacityCheckStartedAt, checkingCapacity)
  const runElapsed = useElapsedSeconds(runStartedAt, busy)
  // Upload was clicked and its sketch is still being generated: seconds for a
  // large project, before the run itself starts and `busy` takes over.
  const [preparing, setPreparing] = useState(false)
  // A capacity check holds the helper's build for minutes, so everything that
  // flashes the board or opens its port waits for it, or for its Cancel.
  const flashLocked = busy || preparing || checkingCapacity
  const capacityCheckLabel = capacityStatus === 'checking' ? `Checking · ${formatElapsed(checkElapsed)}`
    : capacityStatus === 'measured' ? 'Recheck'
    : 'Check capacity'
  // Only a *current* measurement blocks. 'measured' means the reading was taken
  // against the graph and board as they stand; a 'stale' overflow describes a
  // design the user may already have shrunk, and blocking on it would trap them
  // behind a number they have no obligation to refresh.
  const capacityOverflow = capacityStatus === 'measured'
    && capacityResult?.target === (usePsram && psramChoice ? `${selectedFqbn}:${psramChoice.opt}` : selectedFqbn)
    && !capacityResult.ok && capacityResult.overflow

  // Deduped because two of these sources legitimately name the same problem: a
  // control-routing error blocks an asset bake (so the hook reports it, itself
  // deduped for the same reason) and is also an output-runtime error in the
  // deploy gate. The list is rendered one line per entry, keyed by the message.
  // A show whose `.show` files no longer match the wired collection is refused
  // at upload, so it is said here, where the button is, rather than as a status
  // bar message after it is pressed. The handler keeps its own check for the
  // moment between this render and the click.
  const stalePackaging = useMemo(
    () => hasSdShow ? showPackagingIssues(nodes, edges, entries, customAssets.groups).map((issue) => issue.message) : [],
    [hasSdShow, nodes, edges, entries, customAssets.groups],
  )
  const blockingErrors = [...new Set([
    ...customAssets.errors,
    ...stalePackaging,
    ...(customAssets.pending ? ['Preparing display images…'] : []),
    ...graphBlockers,
    ...(ramBudgetIssue ? [ramBudgetIssue.message] : []),
    ...(capacityOverflow ? [`${board?.label ?? 'This board'}: design is too large to fit (live capacity check)`] : []),
  ])]
  // Blockers in words, minus the two that have a home of their own: graph
  // problems live in Checks, and waiting on trust is the bar above the canvas.
  const trustMessages = new Set(projectTrusted ? [] : customAssets.errors)
  // The same test the bar makes: an untrusted project holds something only
  // while it carries Formula or Code nodes or a network listener. A shared
  // "Plasma → LED output" graph holds nothing and uploads without a question.
  const trustHolds = useMemo(
    () => (projectTrusted ? false : (() => {
      const holds = workspaceTrustHolds(workspaceNodes, graphData)
      return holds.formulaOrCode || holds.artnet
    })()),
    [projectTrusted, workspaceNodes, graphData],
  )
  const measuredBlockers = blockingErrors.filter((message) =>
    !graphBlockers.includes(message) && !trustMessages.has(message)
    && message !== 'Preparing display images…')
  const showGraphHealth = () => {
    if (!useUiStore.getState().graphHealthOpen) useUiStore.getState().toggleGraphHealth()
  }
  const canBuild = hasBuildOutput && blockingErrors.length === 0 && !trustHolds
  const canShowUpload = hasSdShow && blockingErrors.length === 0 && !trustHolds
  const suggestedAction = useMemo(() => suggestedValidationAction(nodes, edges), [nodes, edges])
  const readiness = useMemo(() => {
    // "Build tools", "compiler" and "board support": the words someone
    // flashing a board has, not the toolchain's own. The compiler row keeps
    // the engines' real names because they are what the picker below shows.
    const helperRow = helper === undefined
      ? { label: 'Build tools', state: 'checking' as ReadinessState, detail: 'Checking for the build tools…' }
      : !helper
        ? {
            label: 'Build tools',
            state: 'missing' as ReadinessState,
            detail: buildToolsOfflineHint(),
            actionLabel: 'Retry',
            action: () => { void refreshHelper() },
          }
        : {
            label: 'Build tools',
            state: 'ready' as ReadinessState,
            detail: 'Running on this machine.',
          }

    const engineRow = helper === undefined
      ? { label: 'Compiler', state: 'checking' as ReadinessState, detail: 'Waiting for the build tools…' }
      : !helper
        ? {
            label: 'Compiler',
            state: 'missing' as ReadinessState,
            detail: 'The build tools choose the compiler once they are running.',
            actionLabel: 'Retry',
            action: () => { void refreshHelper() },
          }
        : !activeEngineReady
          ? {
              label: 'Compiler',
              state: 'missing' as ReadinessState,
              detail: 'No compiler is set up yet.',
              actionLabel: 'Set up compiler',
              action: openCliPopup,
            }
          : usingFbuild && bluetoothPlayer
            ? {
                label: 'Compiler',
                state: 'missing' as ReadinessState,
                detail: 'The Bluetooth Music Player builds with arduino-cli only. Choose it under Advanced below.',
                actionLabel: 'Set up compiler',
                action: openCliPopup,
              }
          : usingFbuild
            ? { label: 'Compiler', state: 'ready' as ReadinessState, detail: ['Using fbuild', engineVersionNumber(helper.fbuildVersion)].filter(Boolean).join(' ') }
            : { label: 'Compiler', state: 'ready' as ReadinessState, detail: ['Using arduino-cli', engineVersionNumber(helper.version)].filter(Boolean).join(' ') }

    const coreRow = helper === undefined
      ? { label: 'Board support', state: 'checking' as ReadinessState, detail: 'Checking the board support package…' }
      : !helper
        ? {
            label: 'Board support',
            state: 'missing' as ReadinessState,
            detail: 'The build tools check the board support package once they are running.',
            actionLabel: 'Retry',
            action: () => { void refreshHelper() },
          }
        : !activeEngineReady
          ? {
              label: 'Board support',
              state: 'missing' as ReadinessState,
              detail: 'Set up the compiler first; it installs the board support package.',
              actionLabel: 'Set up compiler',
              action: openCliPopup,
            }
          : usingFbuild
            ? { label: 'Board support', state: 'ready' as ReadinessState, detail: `fbuild downloads the ${board?.label ?? 'selected board'} support package on the first compile.` }
            : !board
              ? {
                  label: 'Board support',
                  state: 'missing' as ReadinessState,
                  detail: 'Choose a board first.',
                  actionLabel: 'Choose board',
                  action: openBoardPopup,
                }
              : !coreReady
                ? {
                    label: 'Board support',
                    state: 'missing' as ReadinessState,
                    detail: `${board.label} needs its board support package (${board.core}) installed.`,
                    actionLabel: 'Install board support',
                    action: () => { void installCore(board.core) },
                  }
                : { label: 'Board support', state: 'ready' as ReadinessState, detail: `${board.label} board support package is installed.` }

    // The row's detail is the shared port sentence, so the heading, this row
    // and the footer cannot describe one port two ways.
    const connectionRow = port.state === 'checking'
      ? { label: 'Connection', state: 'checking' as ReadinessState, detail: port.detail }
      : port.state === 'offline'
        ? {
            label: 'Connection',
            state: 'missing' as ReadinessState,
            detail: port.detail,
            actionLabel: 'Retry build tools',
            action: () => { void refreshHelper() },
          }
        : port.state === 'none'
          ? {
              label: 'Connection',
              state: 'missing' as ReadinessState,
              detail: port.detail,
              actionLabel: 'Choose port',
              action: openBoardPopup,
            }
          : port.state === 'disconnected'
            ? {
                label: 'Connection',
                state: 'missing' as ReadinessState,
                detail: port.detail,
                actionLabel: 'Refresh ports',
                action: () => { void refreshPorts() },
              }
            : streaming
              ? {
                  label: 'Connection',
                  state: 'ready' as ReadinessState,
                  detail: 'Live Stream owns the port now; Upload will stop it automatically first.',
                }
              : { label: 'Connection', state: 'ready' as ReadinessState, detail: port.detail }

    return [helperRow, engineRow, coreRow, connectionRow]
  }, [
    helper,
    activeEngineReady,
    usingFbuild,
    bluetoothPlayer,
    board,
    coreReady,
    port,
    streaming,
    refreshHelper,
    openCliPopup,
    installCore,
    openBoardPopup,
    refreshPorts,
  ])

  // The Graph row counts what Checks counts. The deploy gate above is what
  // disables the buttons and can hold less: an LED output with no input is a
  // Checks error that the buttons cover through `hasBuildOutput` instead.
  const graphDiagnostics = useMemo(
    () => buildDiagnosticsForBoard(rootNodes, rootEdges, activeBoardId, {
      targets: boardFqbnTargets(rootNodes, uploadTargets, activeBoardId, selectedFqbn),
      defaultFqbn: selectedFqbn, target: 'matrix', capabilityNodes: rootNodes,
      displayDocuments: customAssets.documents, groups: customAssets.groups, phonePageArt: customAssets.phoneArt,
      supplyPromptDismissed,
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the validators read credentials from their store
    [rootNodes, rootEdges, activeBoardId, uploadTargets, selectedFqbn, customAssets.documents, customAssets.groups, customAssets.phoneArt, networkCredentials, supplyPromptDismissed, catalogueVersion],
  )
  const graphErrors = graphDiagnostics.filter((issue) => issue.severity === 'error').length || graphBlockers.length
  const graphWarnings = graphDiagnostics.filter((issue) => issue.severity === 'warning').length
  const layers = useMemo(() => readinessLayers({
    previewLive: graphDrivesOutput(nodes, edges),
    graphErrors,
    graphWarnings,
    capacity: capacitySummary,
    port,
  }), [nodes, edges, graphErrors, graphWarnings, capacitySummary, port])

  const readinessIssues = readiness.filter((row) => row.state !== 'ready').map((row) => `${row.label}: ${row.detail}`)
  const hasReadinessIssues = readinessIssues.length > 0

  const streamLayout = useMemo(() => streamLayoutForGraph(nodes, nodeId), [nodes, nodeId])
  // The receiver this output needs, and whether the selected port last took
  // exactly that one. Frames sent to a pattern sketch, or to a receiver built
  // for another size, pins or wiring, light nothing or the wrong LEDs.
  const receiverSketch = useMemo(() => generateStreamReceiverSketch(nodes, nodeId), [nodes, nodeId])
  const receiverSignature = receiverSketch ? streamReceiverSignature(receiverSketch) : null
  const flashedReceiver = useStreamReceiverRecord((s) => (selectedPort ? s.receivers[selectedPort] : undefined))
  const receiverReady = !!receiverSignature && flashedReceiver === receiverSignature
  const receiverNotReadyNote = flashedReceiver
    ? 'Flash the Stream Receiver again: this output needs a different receiver from the one last flashed (size, pins, wiring or power cap changed).'
    : 'Flash the Stream Receiver first; Live Stream starts once the board runs it.'
  async function offerValidationAfter(action: HardwareValidationAction, operation: Promise<boolean | void> | void) {
    // A run that never started leaves the status of the one before it.
    if (await operation === false) return
    if (useUploadStore.getState().status.phase !== 'done') return
    const profile = buildHardwareValidationProfile({
      nodes,
      edges,
      selectedFqbn,
      helper,
      capacityResult,
      action,
    })
    // An invitation, not a form: most setups are new to the tested list, and
    // a dialog after every upload would be a chore rather than a thank-you.
    if (profile.gaps.length > 0) {
      useUiStore.getState().setStatus(
        'Uploaded. If you try it out, Share a report… on the Upload tab helps grow the list of tested builds.',
        'success',
      )
    }
  }

  function handleFlashReceiver() {
    const sketch = generateStreamReceiverSketch(nodes, nodeId)
    if (sketch) {
      void runUpload(sketch, usePsram ? psramChoice?.opt : undefined, {
        cache: false,
        streamReceiver: streamReceiverSignature(sketch),
      })
    }
  }
  // Needs a board and a port and nothing else: no LED output, no graph, no
  // deploy check. It is the test for when those are what is in doubt.
  function handleFlashBlink() {
    void runUpload(generateBlinkSketch(), undefined, { cache: false })
  }
  function handleFlashWiringTest() {
    const sketch = generateWiringDiagnosticSketch(nodes, nodeId)
    if (sketch) void offerValidationAfter('wiring-test', runUpload(sketch, undefined, { cache: false }))
  }
  function handleFlashHub75Topology() {
    const sketch = generateWiringDiagnosticSketch(nodes, nodeId, 'hub75-panel-topology')
    if (sketch) void offerValidationAfter('wiring-test', runUpload(sketch, undefined, { cache: false }))
  }
  function handleToggleStream() {
    if (streaming) { stopStreaming(); return }
    if (!selectedPort || !streamLayout || !receiverReady) return
    // No report dialog here: it would cover the board the user is now
    // watching. The Share a report… card above stays one click away.
    void startStreaming(selectedPort, streamLayout)
  }

  const readySongs = readySongCount(entries)
  const usesDemoTrack = musicPlayerUsesDemoTrack(nodes, edges, entries)
  const cardReaderTip = cardReader
    ? 'The studio will pause and ask you to move the card to a reader, write the files, then ask for it back before flashing.'
    : 'Songs go to the card over serial — reliable everywhere, but minutes per song.'

  /** Runs an upload's own preparation with the button already saying so:
   *  generating a sketch blocks the page, so the label has to paint first. */
  async function prepareUpload<T>(prepare: () => T | Promise<T>): Promise<T> {
    setPreparing(true)
    try {
      await painted()
      return await prepare()
    } finally {
      setPreparing(false)
    }
  }

  function handleShowUpload() {
    if (trustHolds) return
    void (async () => {
      const payload = await prepareUpload(prepareShowPayload)
      if (payload) await offerValidationAfter('sd-show', runShowUpload(payload))
    })()
  }

  async function prepareShowPayload() {
    // A drifted show plays the wrong patterns in time with the music, which
    // looks like a broken feature rather than a file that needs rebuilding.
    const stale = showPackagingIssues(nodes, edges, entries, getGroupRegistry())
    if (stale.length > 0) {
      useUiStore.getState().setStatus(stale[0].message, 'error')
      return null
    }
    if (customAssets.pending || customAssets.errors.length > 0) return null
    // A Music Player with no song of its own gets the demo track the
    // preview played, so the flashed board is not silent.
    let demoTrack: Blob | undefined
    if (musicPlayerUsesDemoTrack(nodes, edges, entries)) {
      try {
        demoTrack = await fetchDemoTrack()
      } catch (error) {
        useUiStore.getState().setStatus(error instanceof Error ? error.message : String(error), 'error')
        return null
      }
    }
    const wait = thumbnailsReady()
    if (wait) await wait
    return buildShowPayload(nodes, edges, entries, getGroupRegistry(), {
      demoTrack,
      fqbn: selectedFqbn,
      psramAllowed: psramSupported,
      fqbnOpt: usePsram ? psramChoice?.opt : undefined,
      projectName,
      displayDocuments: customAssets.documents,
      customDisplayAssets: customAssets.assets,
      phonePageArt: customAssets.phoneArt,
    })
  }

  // No "upload anyway?" confirm here: the trust decision is made once, on the
  // bar above the canvas, and while something waits on it Upload is held with
  // a link to that question beside the button (`waitingForTrust` below).
  function handleUpload() {
    if (trustHolds) return
    void (async () => {
      // Generate again at the irreversible boundary. The memo above keeps View
      // Code cheap while nodes are dragged, but it can retain a pre-HMR sketch
      // in a local development session. Upload must always compile what the
      // current generator says now; only "Re-upload last firmware" intentionally
      // sends an older cached source unchanged.
      const uploadCode = await prepareUpload(async () => {
        const wait = thumbnailsReady()
        if (wait) await wait
        return generateCurrentCode()
      })
      if (!uploadCode) return
      await offerValidationAfter(suggestedAction, runUpload(uploadCode, usePsram ? psramChoice?.opt : undefined))
    })()
  }

  function handleLastUpload() {
    void offerValidationAfter(suggestedAction, runLastUpload())
  }
  function handleExportIno() {
    void (async () => {
      const wait = thumbnailsReady()
      if (wait) await wait
      const exportCode = generateCurrentCode()
      if (exportCode) exportIno(exportCode)
    })()
  }

  /* The same sketch as a project PlatformIO builds. Nothing is compiled here,
     so it needs no build tools and holds for nothing a compile would. */
  function handleExportPlatformio() {
    void (async () => {
      const wait = thumbnailsReady()
      if (wait) await wait
      const exportCode = generateCurrentCode()
      if (exportCode) exportPlatformio(exportCode, usePsram ? psramChoice?.opt : undefined)
    })()
  }

  /* The same compile an upload runs, stopping at the image instead of the
     board — so it generates the sketch at the same point Upload does, rather
     than exporting whatever View Code happens to be memoizing. */
  function handleExportBinary() {
    if (trustHolds) return
    void (async () => {
      const wait = thumbnailsReady()
      if (wait) await wait
      const exportCode = generateCurrentCode()
      if (!exportCode) return
      await exportBinary(exportCode, usePsram ? psramChoice?.opt : undefined)
    })()
  }

  const phaseClass =
    preparing ? styles.stBusy
    : status.phase === 'error' ? styles.stError
    : status.phase === 'done' ? styles.stDone
    : status.phase === 'idle' ? ''
    : styles.stBusy

  // One Upload button, whatever shape the graph is.
  //
  // A Performance Generator plus SD Card runs the music-sync player rather
  // than a normal sketch, so uploading provisions the card and flashes that
  // player. A standalone SD Card remains on the normal sketch path.
  const isShowUpload = hasSdShow
  const canUploadNow = isShowUpload
    ? canShowUpload && (readySongs > 0 || hasMusicPlayer)
    : canBuild

  const uploadDisabled = !canUploadNow || !uploadReady || flashLocked
  // The first thing in the way, and the button that clears it — said once,
  // beside the button it explains (see utils/uploadBlockReason.ts).
  const blockReason = uploadDisabled && !checkingCapacity
    ? uploadBlockReason({
      busy: busy || preparing,
      hasBuildOutput,
      isShowUpload,
      showHasContent: readySongs > 0 || hasMusicPlayer,
      waitingForTrust: trustMessages.size > 0 || trustHolds,
      unresolvedParts,
      graphBlockerCount: graphBlockers.length,
      preparing: customAssets.pending,
      otherBlockers: measuredBlockers,
      tools: readiness,
    })
    : null
  const runBlockAction = (action: UploadBlockAction) => {
    if (action.kind === 'show-code-question') showWorkspaceCodeQuestion()
    else if (action.kind === 'show-graph-health') showGraphHealth()
    else if (action.kind === 'open-graph') useUiStore.getState().setWorkspaceMode('graph')
    else readiness.find((row) => row.label === action.label)?.action?.()
  }
  // Everything else still in the way, below the one named beside the button.
  const listedBlockers = measuredBlockers.filter((message) => message !== blockReason?.text)

  const uploadTitle =
    busy ? status.message
    : preparing ? 'Generating the sketch'
    : checkingCapacity ? 'A capacity check is running. Cancel it, or wait for it to finish.'
    : isShowUpload
      ? readySongs === 0 && !hasMusicPlayer
        ? 'Add a Music Player pattern collection, or analyse at least one song first'
        : blockingErrors.length > 0 ? blockingErrors.join('\n')
        : readinessIssues.length > 0 ? readinessIssues.join('\n')
        : bluetoothPlayer
          ? 'Flash the Bluetooth player, then pair your phone with the board'
        : radioPlayer
          ? 'Flash the internet radio player; it joins Wi-Fi and plays the first station'
        : usesDemoTrack
          ? `Write the demo track to ${cardReader ? 'a card in your reader' : 'the SD card over serial'} alongside any songs already there, then flash the player`
        : cardReader
          ? `Write ${readySongs} song${readySongs === 1 ? '' : 's'} to a card in your reader, then flash the player`
          : `Write ${readySongs} song${readySongs === 1 ? '' : 's'} to the SD card over serial, then flash the player`
      : !hasBuildOutput ? 'Connect a pattern to the LED output to enable upload'
        : blockingErrors.length > 0 ? blockingErrors.join('\n')
        : readinessIssues.length > 0 ? readinessIssues.join('\n')
        : 'Compile & upload to the board'

  // A failure stays until the next run, so the button goes back to naming what
  // it does (pressing it is the retry) and the line beneath says what failed.
  const uploadLabel =
    preparing ? 'Preparing…'
    : checkingCapacity && !busy ? `Checking capacity · ${formatElapsed(checkElapsed)}`
    : status.phase === 'idle' || (status.phase === 'error' && !busy)
      ? (isShowUpload ? (hasMusicPlayer ? '♪ Flash Music Player' : `♪ Upload show (${readySongs})`) : '↑ Upload')
    : status.phase === 'done' ? '✓ Done'
    : busy && status.phase !== 'cancelled' ? `${status.message} · ${formatElapsed(runElapsed)}`
    : status.message
  const runFailure = status.phase === 'error' && !busy && !preparing ? status : null
  // Said where the wait is happening; Help and the board popup say it too, but
  // nobody is reading those four minutes into a first build.
  const slowBuildNote = busy && status.phase !== 'uploading' && runElapsed >= 30

  /*
   * The bench instrument appears when it was asked for, and stays while it has
   * something to say. Keyed on the Board's own property rather than on the
   * serial connection, so it is visible *before* the upload that makes it
   * report — and kept visible while a run exists, so turning the property off
   * mid-soak cannot take the evidence off screen with it.
   */
  const telemetryAsked = useMemo(() => nodes.some((node) => node.data.nodeType === 'Board'
    && node.data.properties?.reportTelemetry === true), [nodes])
  const showTelemetry = telemetryAsked || telemetryRun !== null

  const controls = (
    <div className={styles.deployControls}>
        <div className={styles.popupHeader}>
          <div>
            <div className={styles.wizardKicker}>Upload</div>
            <div className={styles.wizardTitle}>Deploy to hardware</div>
          </div>
          {/* Nothing to close when this *is* the pane — the tab strip is how
              you leave, and an × that dismissed the whole bottom half would be
              a different action wearing the same button. */}
          {!inline && (
            <button className={styles.closeBtn} onClick={closeDeployPopup} title="Close" aria-label="Close upload tools">×</button>
          )}
        </div>

        <DesktopDownloadNotice />
        <BoardSelector />
        <div className={`${styles.targetBig} ${styles.deployTarget}`}>{target}</div>
        <div className={styles.targetActionRow}>
          {/* The guided setup used to hang off the output node's strip, which
              was its only way in. Moving upload here without it would have
              quietly removed the wizard from the app. */}
          <button
            className={styles.setupBtn}
            disabled={!outputNode}
            onClick={() => { if (outputNode) openSetupWizard(outputNode.id) }}
            title={outputNode
              ? 'Open the guided LED-output setup wizard'
              : 'Add an LED output to use its setup wizard'}
          >
            <Icon name="sparkle" /> Setup…
          </button>
        </div>
        {hasBuildOutput && (
          /* The check compiles the whole design against the board, so it runs
           * only when asked — see capacityStore. This is the deliberate place
           * to ask: you are about to flash, which is exactly when "does it
           * fit" is worth a real build. */
          <div className={styles.capacityLine}>
            <span
              className={`${styles.capacityText} ${styles[CAPACITY_LEVEL_CLASS[capacitySummary.tone]]}`}
              title={capacityResult && !capacityResult.ok && capacityResult.log
                ? `${capacitySummary.line}\n\nController-capacity check failed:\n${capacityResult.log.slice(-1500)}`
                : capacitySummary.line}
            >
              {capacitySummary.line}
            </span>
            {(canCheckCapacity || capacityStatus === 'checking') && (
              <button
                type="button"
                className={styles.inlineActionBtn}
                onClick={runCapacityCheck}
                disabled={!canCheckCapacity}
                title="Compile this design against the selected board to measure flash/SRAM. Nothing is flashed. Progress shows in Output."
              >
                {capacityCheckLabel}
              </button>
            )}
          </div>
        )}

        <ReadinessLayers
          layers={layers}
          actions={canCheckCapacity || capacityStatus === 'checking'
            ? { capacity: { label: capacityCheckLabel, run: runCapacityCheck, disabled: !canCheckCapacity } }
            : undefined}
        />

        <button
          className={`${styles.wizardButtonBase} ${styles.readinessToggle}`}
          onClick={() => setReadinessOpen((open) => !open)}
          aria-expanded={readinessOpen}
        >
          {/* Only the tools and the port: "Ready to upload" here once sat
              beside a graph with errors and a design nobody had measured. */}
          <span className={styles.readinessTitle}>Build tools &amp; port</span>
          <span className={`${styles.readinessSummary} ${hasReadinessIssues ? styles.missingBadge : styles.readyBadge}`}>
            {hasReadinessIssues ? 'Action needed' : 'Ready'}
          </span>
        </button>

        {readinessOpen && (
          <div className={styles.readinessPanel} aria-label="Build tools and port">
            {readiness.map((row) => (
              <div key={row.label} className={styles.readinessRow}>
                <div className={styles.readinessText}>
                  <div className={styles.readinessLabelRow}>
                    <span className={styles.readinessLabel}>{row.label}</span>
                    <span
                      className={
                        row.state === 'ready' ? `${styles.readinessBadge} ${styles.readyBadge}`
                        : row.state === 'checking' ? `${styles.readinessBadge} ${styles.checkingBadge}`
                        : `${styles.readinessBadge} ${styles.missingBadge}`
                      }
                    >
                      {row.state === 'ready' ? 'Ready' : row.state === 'checking' ? 'Checking' : 'Fix'}
                    </span>
                  </div>
                  <div className={styles.readinessDetail}>{row.detail}</div>
                </div>
                {row.state === 'missing' && row.actionLabel && row.action && (
                  <button
                    className={styles.readinessAction}
                    aria-label={`${row.actionLabel}: ${row.label}`}
                    onClick={row.action}
                    disabled={busy}
                    title={`${row.actionLabel}: ${row.label}`}
                  >
                    {row.actionLabel}
                  </button>
                )}
              </div>
            ))}
            {/* The compiler choice is an advanced one: the build tools pick a
                working compiler themselves, and the two names mean nothing
                until something goes wrong. So it lives at the bottom of this
                panel, not beside Setup on the main row. */}
            {helper && (
              <details className={styles.readinessAdvanced}>
                <summary>Advanced: compiler</summary>
                <div className={styles.uploadEnginePicker} role="group" aria-label="Compiler">
                  <span className={styles.uploadEngineLabel}>Compile with</span>
                  <div className={styles.consoleTabs}>
                    <button
                      type="button"
                      className={usingFbuild ? styles.consoleTabActive : styles.consoleTab}
                      disabled={busy || !helper.fbuild}
                      onClick={() => { void setEngine('fbuild') }}
                      title={helper.fbuild
                        ? 'Compile and upload with fbuild, which downloads its own board support'
                        : 'fbuild is not installed on this machine'}
                    >
                      fbuild
                    </button>
                    <button
                      type="button"
                      className={!usingFbuild ? styles.consoleTabActive : styles.consoleTab}
                      disabled={busy || !helper.arduinoCli}
                      onClick={() => { void setEngine('arduino-cli') }}
                      title={helper.arduinoCli
                        ? 'Compile and upload with arduino-cli, the recommended compiler'
                        : 'arduino-cli is not installed on this machine'}
                    >
                      arduino-cli
                    </button>
                  </div>
                </div>
              </details>
            )}
          </div>
        )}

        {/* Only on the show path: it changes how the songs reach the card,
            and a normal sketch upload never touches one. Persisted, because it
            describes the user's desk rather than this particular upload. */}
        {isShowUpload && !bluetoothPlayer && !radioPlayer && (
          <label className={styles.cardReaderRow} title={cardReaderTip}>
            <input
              type="checkbox"
              checked={cardReader}
              disabled={busy}
              onChange={(e) => setCardReader(e.target.checked)}
            />
            <span>
              Card reader available
              <em> — much faster song transfers</em>
            </span>
          </label>
        )}

        <div className={styles.primaryActionDock}>
          <button
            className={`${styles.wizardButtonBase} ${styles.uploadBtn} ${phaseClass}`}
            disabled={uploadDisabled}
            aria-busy={flashLocked}
            aria-describedby={blockReason ? 'upload-block-reason' : undefined}
            onClick={isShowUpload ? handleShowUpload : handleUpload}
            title={uploadTitle}
          >
            <span className={flashLocked ? styles.busyText : undefined}>{uploadLabel}</span>
          </button>

          {/* Only while something is running. A board compile is minutes long,
            * and the commonest reason to want out is noticing the wrong board. */}
          {busy ? (
            <button
              className={`${styles.wizardButtonBase} ${styles.cancelBuildBtn}`}
              onClick={() => { void cancelUpload() }}
              disabled={status.phase === 'cancelled'}
              title="Stop the running build. Nothing is sent to the board."
            >
              {status.phase === 'cancelled' ? 'Cancelling…' : '✕ Cancel'}
            </button>
          ) : checkingCapacity && (
            <button
              className={`${styles.wizardButtonBase} ${styles.cancelBuildBtn}`}
              onClick={cancelCapacityCheck}
              title="Stop the capacity check. Nothing was flashed, and the last reading stays as it was."
            >
              ✕ Cancel capacity check
            </button>
          )}
        </div>

        {runFailure && (
          <div className={styles.runFailure} role="alert">
            <strong>{runFailure.message}</strong>
            {runFailure.detail && <span>{runFailure.detail}</span>}
          </div>
        )}
        {slowBuildNote && (
          <div className={styles.streamNote} role="status">
            A board&rsquo;s first build can take several minutes. Later builds are quick.
          </div>
        )}
        {blockReason && (
          <div className={styles.blockReason}>
            <span id="upload-block-reason">{blockReason.text}</span>
            {blockReason.action && (
              <button
                type="button"
                className={styles.inlineActionBtn}
                onClick={() => runBlockAction(blockReason.action!)}
                disabled={busy}
              >
                {blockReason.actionLabel}
              </button>
            )}
          </div>
        )}
        {listedBlockers.length > 0 && (
          <div className={styles.streamError}>
            {listedBlockers.map((c) => <div key={c}>{c}</div>)}
          </div>
        )}
        {/* Only an image can be retried: a graph error, such as a group
            placed inside itself, is not a display-image problem. */}
        {customAssets.errors.some((error) => !customAssets.routingErrors.includes(error)) && customAssets.trusted && (
          <button className={styles.wizardButtonBase} onClick={customAssets.retry}>
            Retry display images
          </button>
        )}

        {mirrorNotes.length > 0 && (
          <div className={styles.streamNote}>
            {mirrorNotes.map((note) => <div key={note}>{note}</div>)}
          </div>
        )}
        {linkNotes.length > 0 && (
          <div className={styles.streamNote}>
            {linkNotes.map((note) => <div key={note}>{note}</div>)}
          </div>
        )}

        <section className={styles.actionGroup} aria-labelledby="firmware-actions-title">
          <div className={styles.actionGroupHeader}>
            <strong id="firmware-actions-title">Firmware</strong>
            <span>Reuse, inspect, or export the generated firmware</span>
          </div>
          <div className={styles.deployActions}>
          <button
            className={`${styles.wizardButtonBase} ${styles.exportBtn}`}
            disabled={flashLocked || !hasLastSketch}
            onClick={handleLastUpload}
            title={hasLastSketch ? 'Send the firmware this project last uploaded again, without regenerating it' : 'Upload once to keep a quick re-upload of that firmware for this project'}
          >
            ↻ Re-upload last firmware
          </button>

          <button
            className={`${styles.wizardButtonBase} ${styles.exportBtn}`}
            disabled={!hasBuildOutput || blockingErrors.length > 0}
            onClick={handleExportIno}
            title={!hasBuildOutput ? 'Connect a pattern to the LED output to enable export' : blockingErrors.length > 0 ? blockingErrors.join('\n') : 'Download the generated .ino sketch'}
          >
            ↓ Export .ino
          </button>

          <button
            className={`${styles.wizardButtonBase} ${styles.exportBtn}`}
            disabled={!hasBuildOutput || blockingErrors.length > 0 || platformioBlocker !== null}
            onClick={handleExportPlatformio}
            title={
              !hasBuildOutput ? 'Connect a pattern to the LED output to enable export'
              : blockingErrors.length > 0 ? blockingErrors.join('\n')
              : platformioBlocker
                ?? 'Download a PlatformIO project: platformio.ini for this board, the pinned libraries and the sketch'
            }
          >
            ↓ Export PlatformIO
          </button>

          <button
            className={`${styles.wizardButtonBase} ${styles.exportBtn}`}
            disabled={busy || !hasBuildOutput || blockingErrors.length > 0 || trustHolds || !activeEngineReady}
            onClick={handleExportBinary}
            title={
              !hasBuildOutput ? 'Connect a pattern to the LED output to enable export'
              : blockingErrors.length > 0 ? blockingErrors.join('\n')
              : trustHolds ? 'Review “Run code from this file?” above the canvas before building unfamiliar code.'
              : !activeEngineReady ? 'Start the build tools to compile a firmware image'
              : busy ? status.message
              : 'Compile this design and download the firmware image (nothing is sent to the board)'
            }
          >
            ↓ Export Binary
          </button>

          <button
            className={`${styles.wizardButtonBase} ${styles.exportBtn}`}
            disabled={!hasBuildOutput || customAssets.pending || customAssets.errors.length > 0}
            onClick={openCodeView}
            title={hasBuildOutput ? 'View the generated .ino sketch' : 'Connect a pattern to the LED output to view the generated .ino sketch'}
          >
            <span aria-hidden="true">{'</>'}</span> View Code
          </button>
          </div>
        </section>

        <section className={styles.actionGroup} aria-labelledby="diagnostic-actions-title">
          <div className={styles.actionGroupHeader}>
            <strong id="diagnostic-actions-title">Diagnostics</strong>
            <span>Flash focused tests before trusting the full design</span>
          </div>
          <div className={styles.deployActions}>
          <button
            className={`${styles.wizardButtonBase} ${styles.exportBtn}`}
            disabled={!usbReady || flashLocked || streaming}
            onClick={handleFlashBlink}
            title={
              overNetwork ? USB_ONLY_NOTE : !uploadReady && readinessIssues.length > 0
                ? readinessIssues.join('\n')
                : `Flash a sketch that only blinks the board’s built-in LED and counts on the serial port (${BLINK_SERIAL_BAUD} baud). It uses no library, no wiring and nothing from the project, so it shows whether the build tools, cable, port and board work. It replaces what the board is running until the next upload.`
            }
          >
            <Icon name="sun" /> Flash Blink
          </button>

          <button
            className={`${styles.wizardButtonBase} ${styles.exportBtn}`}
            disabled={!outputNode || !usbReady || blockingErrors.length > 0 || flashLocked}
            onClick={handleFlashWiringTest}
            title={
              overNetwork ? USB_ONLY_NOTE : !outputNode
                ? 'Add an LED output to flash its wiring test'
                : blockingErrors.length > 0
                ? blockingErrors.join('\n')
                : readinessIssues.length > 0
                  ? readinessIssues.join('\n')
                  : 'Flash a standalone wiring diagnostic sketch using the current Board controller settings plus this output’s pins, color order, and layout'
            }
          >
            <Icon name="flask" /> Flash Wiring Test
          </button>

          {isHub75 && (
            <button
              className={`${styles.wizardButtonBase} ${styles.exportBtn} ${styles.topologyBtn}`}
              disabled={!usbReady || flashLocked || streaming || blockingErrors.length > 0 || hub75TopologyErrors.length > 0}
              onClick={handleFlashHub75Topology}
              title={
                overNetwork ? USB_ONLY_NOTE : hub75TopologyErrors.length > 0
                  ? hub75TopologyErrors.join('\n')
                  : blockingErrors.length > 0
                    ? blockingErrors.join('\n')
                  : readinessIssues.length > 0
                    ? readinessIssues.join('\n')
                    : 'Hold a dedicated per-panel HUB75 topology pattern using the current panel grid, serpentine chain, and tile-rotation settings'
              }
            >
              <Icon name="compass" /> Flash HUB75 Topology
            </button>
          )}
          </div>

          <div className={styles.validationCard}>
            <div className={styles.validationCardText}>
              <strong>Tried it on your hardware?</strong>
              <span>A quick report of what worked helps grow the list of tested builds.</span>
            </div>
            <button className={styles.validationCardButton} onClick={() => setValidationAction(streaming ? 'live-stream' : suggestedAction)}>
              Share a report…
            </button>
          </div>
        </section>

        <section className={styles.actionGroup} aria-labelledby="live-actions-title">
          <div className={styles.actionGroupHeader}>
            <strong id="live-actions-title">Live control</strong>
            <span>Prepare the receiver, then stream preview frames</span>
          </div>
          <div className={styles.deployActions}>
          <button
            className={`${styles.wizardButtonBase} ${styles.exportBtn}`}
            disabled={!outputNode || !canBuild || !usbReady || flashLocked || streaming}
            onClick={handleFlashReceiver}
            title={overNetwork ? USB_ONLY_NOTE : !outputNode
              ? 'Add an LED output to use live frame streaming'
              : readinessIssues.length > 0
                ? readinessIssues.join('\n')
                : 'Flash a tiny generic receiver sketch once — after that, Live Stream pushes preview frames straight to the board without recompiling'}
          >
            <Icon name="bolt" /> Flash Stream Receiver
          </button>

          <button
            className={`${styles.wizardButtonBase} ${styles.exportBtn} ${streaming ? styles.streamBtnActive : ''}`}
            disabled={!outputNode || !canBuild || busy || (checkingCapacity && !streaming) || streamStarting || !helperReady || !portDetected || (!streaming && (overNetwork || !receiverReady))}
            onClick={handleToggleStream}
            title={
              !outputNode
                ? 'Add an LED output to use live frame streaming'
                : streaming
                ? 'Stop pushing live preview frames to the board'
                : !helperReady
                  ? 'Start the build tools to enable live streaming'
                  : overNetwork
                    ? USB_ONLY_NOTE
                  : !portDetected
                    ? port.detail
                    : !receiverReady
                      ? receiverNotReadyNote
                      : 'Push live preview frames to the Stream Receiver on this board'
            }
          >
            <Icon name="broadcast" /> {streamStarting ? 'Opening stream…' : streaming ? `Streaming — ${streamFps} fps` : 'Live Stream'}
          </button>
          </div>
          {(liveStreamNotes.length > 0 || (outputNode && !streaming && !receiverReady)) && (
            <div className={styles.streamNote}>
              {outputNode && !streaming && !receiverReady && <div>{receiverNotReadyNote}</div>}
              {liveStreamNotes.map((note) => <div key={note}>{note}</div>)}
            </div>
          )}
        </section>

        {streamError && <div className={styles.streamError}>{streamError}</div>}
    </div>
  )

  /* Both of these paint a fixed-position overlay, so they are deliberately not
     part of `controls`: portaled into the sidebar they would sit under its
     `will-change: transform`, which makes that panel the containing block and
     would confine a full-screen dialog to the sidebar's own width. */
  const modals = (
    <>
      {codeViewOpen && (
        <CodeViewPopup
          code={code}
          onUpload={handleUpload}
          uploadDisabled={!canBuild || !uploadReady || flashLocked}
          // The same gate as Export .ino.
          downloadBlocked={!hasBuildOutput ? 'Connect a pattern to the LED output to enable export'
            : blockingErrors.length > 0 ? blockingErrors.join('\n') : undefined}
          uploadTitle={
            busy ? status.message
            : preparing ? 'Generating the sketch'
            : checkingCapacity ? 'A capacity check is running. Cancel it, or wait for it to finish.'
            : !hasBuildOutput ? 'Connect a pattern to the LED output to enable upload'
            : blockingErrors.length > 0 ? blockingErrors.join('\n')
            : readinessIssues.length > 0 ? readinessIssues.join('\n')
            : 'Compile & upload to the board'
          }
          busy={busy}
          preparing={preparing}
        />
      )}
      {validationAction && (
        <HardwareValidationPopup
          nodes={nodes}
          edges={edges}
          selectedFqbn={selectedFqbn}
          helper={helper}
          capacityResult={capacityResult}
          initialAction={validationAction}
          onClose={() => setValidationAction(null)}
        />
      )}
    </>
  )

  /* The card reads the console's one serial connection, so it travels with the
     console rather than with `controls` — the docked branch below renders the
     console alone, and the card has to follow it there too. One column, so the
     card sits under the console: as a second grid item it fell into a row of
     its own below a console already filling the height, and was clipped. */
  const consolePane = (
    <div className={styles.consoleColumn}>
      <OutputConsole embedded />
      {showTelemetry && <DeviceTelemetryCard />}
    </div>
  )

  const body = (
    <div className={styles.deployWorkbench}>
      {controls}
      {consolePane}
    </div>
  )

  if (inline) {
    const docked = controlsHost !== null
    return (
      <>
        {docked && createPortal(
          <div className={styles.deployDock}>{controls}</div>,
          controlsHost,
        )}
        <div
          className={styles.inlineDeploy}
          style={{ marginLeft: leftInset, marginRight: rightInset }}
        >
          {docked ? consolePane : body}
          {modals}
        </div>
      </>
    )
  }

  return (
    <div className={styles.overlay} onMouseDown={(event) => { if (event.target === event.currentTarget) closeDeployPopup() }}>
      <div
        ref={dialogRef}
        className={`${styles.popup} ${styles.deployPopup}`}
        role="dialog"
        aria-modal="true"
        aria-label="Upload tools"
        tabIndex={-1}
      >
        {body}
        {modals}
      </div>
    </div>
  )
}
