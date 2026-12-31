import { useGroupRegistry } from '../../hooks/useGroupRegistry'
import { useStableNodeData } from '../../hooks/useStableNodeData'
import { checksAnnouncement } from './checksAnnouncement'
import { useEffect, useMemo, useRef, useState } from 'react'
import {
  addPatternCollectionTo,
  connectAudioInput,
  connectShowOutput,
  connectTemplateControls,
  insertMapRangeOnEdge,
  movePartPinToFree,
  moveI2cPartsToBoardPins,
  routeControlsToEngine,
  disconnectTouchControls,
  ensureRootAudioNode,
  placeTouchControl,
  setBoardFrameRate,
  setBoardPowerCap,
  dismissSupplyPrompt,
  setBoardLedDriver,
  setOutputDataRate,
  setPanelLayout,
  splitOutputAcrossPins,
  ROOT_GRAPH_ID,
  rootGraphEdges,
  rootGraphNodes,
  useGraphStore,
  useRootNodes,
} from '../../state/graphStore'
import { useProjectStore } from '../../state/projectStore'
import { boardByFqbn, useUploadStore } from '../../state/upload/uploadStore'
import { useNetworkCredentialsStore } from '../../state/peripherals/networkCredentials'
import { useUiStore } from '../../state/uiStore'
import {
  buildGraphDiagnostics,
  i2cStrapAddressAvailable,
  type GraphDiagnostic,
  type GraphDiagnosticAction,
  type GraphDiagnosticCategory,
  type GraphDiagnosticFix,
  type GraphDiagnosticSeverity,
} from '../../utils/validateGraph'
import { nodeLabel } from '../../utils/graphDiagnostics'
import { usePhonePageArtRegistry } from '../../utils/phonePageArt'
import { boardFqbnTargets, buildBoardDiagnostics } from '../../utils/multiBoardValidation'
import { LED_OUTPUT_NODE_TYPE } from '../Hardware/hardwarePartCatalog'
import { addPowerSupplyToBoard, addProviderPartToBoard, addRtcModuleToBoard, PROVIDER_PART_NAMES } from '../Hardware/hardwarePartActions'
import { boardIdOf, boardNodesIn, boardPartition, primaryBoardId } from '../../build/boardPartition'
import { boardLinkSettings, getBoardLinkKey } from '../../state/peripherals/boardLinkKey'
import { usePartCatalogueVersion } from '../../build/parts/usePartCatalogueVersion'
import { ErrorBoundary } from '../Layout/ErrorBoundary'
import styles from './GraphHealthDrawer.module.css'

type Filter = 'all' | GraphDiagnosticSeverity

const CATEGORY_LABELS: Record<GraphDiagnosticCategory, string> = {
  connection: 'Signal path',
  expression: 'Expression',
  pins: 'GPIO',
  layout: 'Layout',
  preview: 'Preview parity',
  power: 'Power',
  memory: 'Memory',
  board: 'Board',
  show: 'Show',
}

/** The part a pin card's button shows, named as its header names it. */
function partLabel(node: Parameters<typeof nodeLabel>[0] | undefined): string {
  return node ? nodeLabel(node) : 'hardware'
}

function actionLabel(action: GraphDiagnosticAction, fix?: Partial<GraphDiagnosticFix>): string {
  if (fix?.repair?.kind === 'set-frame-rate') return `Lower to ${fix.repair.frameRate} fps`
  if (fix?.repair?.kind === 'set-data-rate') return `Clock at ${fix.repair.dataRateMhz} MHz`
  if (fix?.repair?.kind === 'split-across-pins') return `Split across ${fix.repair.dataLanes} pins`
  if (fix?.repair?.kind === 'set-panel-layout') return `Use ${fix.repair.layout}`
  if (fix?.repair?.kind === 'set-led-driver') return fix.repair.ledDriver === 'auto' ? 'Use FastLED’s driver' : `Use ${fix.repair.ledDriver}`
  if (fix?.repair?.kind === 'add-bench-part') return `Add a ${PROVIDER_PART_NAMES[fix.repair.nodeType]}`
  if (fix?.repair?.kind === 'set-power-cap') return `Cap at ${Number((fix.repair.milliamps / 1000).toFixed(2))} A`
  if (fix?.repair?.kind === 'set-i2c-address') return `Use ${fix.repair.address}`
  if (action === 'choose-board') return 'Choose board'
  // Named rather than a bare "Fix", so the button says what will appear on the
  // canvas before it appears there.
  if (action === 'insert-map-range') return 'Insert Map Range'
  if (action === 'place-touch-control') return 'Place on screen'
  if (action === 'connect-template-controls') return 'Connect them'
  if (action === 'move-pin') return 'Move to a free pin'
  if (action === 'set-pins') return "Restore the board's pins"
  if (action === 'move-i2c-pins') return 'Fix'
  if (action === 'open-board-settings') return 'Open Board settings'
  if (action === 'connect-show-output') return 'Connect it'
  if (action === 'add-pattern-collection') return 'Add a collection'
  if (action === 'route-controls-to-engine') return 'Move the wire'
  if (action === 'disconnect-touch-controls') return 'Disconnect Controls'
  if (action === 'open-start-gallery') return 'Open the Start Gallery'
  if (action === 'open-led-outputs') return 'Show LED outputs'
  if (action === 'open-audio-outputs') return 'Choose a DAC'
  if (action === 'add-audio-node') return 'Add Audio node'
  if (action === 'connect-audio') return 'Connect Audio'
  if (action === 'renew-board-link-key') return 'Make a new key'
  if (action === 'add-rtc-module') return 'Add a clock module'
  if (action === 'add-bench-part') return 'Add the part'
  if (action === 'add-power-supply') return 'Add Power Supply'
  if (action === 'dismiss-supply-prompt') return 'Not now'
  return 'Open library'
}

/**
 * The Checks drawer. "Graph health" was its first name, and the code keeps
 * it; the title changed because the checks cover the bench and the board as
 * much as the graph (GPIO, Board, Power), and because the drawer never said
 * that its red group is what holds Upload back. Now the group is called that.
 */
export default function GraphHealthDrawer() {
  // Its own boundary: a check that throws must not take the canvas or the
  // Upload tab down with it. Any graph change retries, so fixing what the
  // throw was about brings the drawer back.
  // A drag is not a graph change: the checks read ids and data, never a
  // position, so neither the retry nor the checks run on a pointer move.
  const nodes = useStableNodeData(useGraphStore((state) => state.nodes))
  const edges = useGraphStore((state) => state.edges)
  const graphChange = useMemo(() => ({ nodes, edges }), [nodes, edges])
  return (
    <ErrorBoundary label="Checks" resetKey={graphChange} floating>
      <ChecksDrawer />
    </ErrorBoundary>
  )
}

function ChecksDrawer() {
  const nodes = useStableNodeData(useGraphStore((state) => state.nodes))
  const capabilityNodes = useStableNodeData(useRootNodes())
  const edges = useGraphStore((state) => state.edges)
  const groups = useGroupRegistry()
  const displayDocuments = useGraphStore((state) => state.displayDocuments)
  const phonePageArt = usePhonePageArtRegistry(capabilityNodes, displayDocuments)
  const supplyPromptDismissed = useGraphStore((state) => state.buildProfile?.supplyPromptDismissed === true)
  const activeGraphId = useGraphStore((state) => state.activeGraphId)
  const graphs = useGraphStore((state) => state.graphs)
  const focusNode = useGraphStore((state) => state.focusNode)
  const selectedFqbn = useUploadStore((state) => state.selectedFqbn)
  const openBoardPopup = useUploadStore((state) => state.openBoardPopup)
  const open = useUiStore((state) => state.graphHealthOpen)
  const toggle = useUiStore((state) => state.toggleGraphHealth)
  const workspaceMode = useUiStore((state) => state.workspaceMode)
  const revealGraphNodes = useUiStore((state) => state.revealGraphNodes)
  const setStatus = useUiStore((state) => state.setStatus)
  const activeBoardId = useUiStore((state) => state.activeBoardId)
  const uploadTargets = useProjectStore((state) =>
    state.projects.find((project) => project.id === state.currentProjectId)?.uploadTargets)
  const [filter, setFilter] = useState<Filter>('all')
  // Wi-Fi names and passwords live outside the graph, and the network checks
  // read them: without this, a name typed in kept its "missing SSID" warning.
  const networkCredentials = useNetworkCredentialsStore((state) => state.byNodeId)
  // A part that registers after load (a download, a save's embedded copy) clears its "unknown part" card.
  const catalogueVersion = usePartCatalogueVersion()

  // The root graph is validated one board at a time, each against its own
  // FQBN, and merged (multiBoardValidation); with one board that is exactly
  // buildGraphDiagnostics on the root. A group is validated as itself.
  const diagnostics = useMemo(() => (activeGraphId === ROOT_GRAPH_ID
    ? buildBoardDiagnostics(nodes, edges, {
        targets: boardFqbnTargets(nodes, uploadTargets, activeBoardId, selectedFqbn),
        defaultFqbn: selectedFqbn,
        target: 'matrix',
        capabilityNodes,
        displayDocuments, groups, phonePageArt,
        supplyPromptDismissed,
      })
    : buildGraphDiagnostics(nodes, edges, {
        selectedFqbn,
        target: 'group',
        capabilityNodes,
        displayDocuments, groups,
      // eslint-disable-next-line react-hooks/exhaustive-deps -- the validators read credentials from their store
      })), [activeGraphId, activeBoardId, uploadTargets, capabilityNodes, edges, nodes, selectedFqbn, displayDocuments, groups, phonePageArt, networkCredentials, supplyPromptDismissed, catalogueVersion])
  const errors = diagnostics.filter((issue) => issue.severity === 'error').length
  const warnings = diagnostics.length - errors

  // Arriving on Upload with something blocking it opens the drawer, once per
  // arrival, so the reason the button is disabled is on screen without a
  // hunt. Session-only (not `toggle`, which persists): closing it again is
  // respected until the next trip to Upload.
  const lastWorkspace = useRef<typeof workspaceMode | null>(null)
  useEffect(() => {
    const arrived = workspaceMode === 'upload' && lastWorkspace.current !== 'upload'
    lastWorkspace.current = workspaceMode
    if (arrived && errors > 0 && !useUiStore.getState().graphHealthOpen) {
      useUiStore.setState({ graphHealthOpen: true })
    }
  }, [workspaceMode, errors])
  const visible = filter === 'all' ? diagnostics : diagnostics.filter((issue) => issue.severity === filter)
  const health = errors > 0 ? 'error' : warnings > 0 ? 'warning' : 'clear'
  // Validators are grouped by subsystem rather than globally sorted. The
  // compact rail still needs to lead with a blocker when a warning happened to
  // be collected first.
  const highestPriority = diagnostics.find((issue) => issue.severity === 'error') ?? diagnostics[0]
  const graphName = graphs[activeGraphId]?.name ?? (activeGraphId === ROOT_GRAPH_ID ? 'Main' : 'Group')
  const boardLabel = boardByFqbn(selectedFqbn)?.label ?? 'No board selected'

  // A Board node lives on the Hardware bench, not the canvas: an issue about
  // the board itself (drives nothing, clock sync) is shown by making that
  // board the active one and opening Hardware, never by framing the graph.
  const boardOf = (issue: GraphDiagnostic) => (issue.nodeIds.length === 1
    ? capabilityNodes.find((node) => node.id === issue.nodeIds[0] && node.data.nodeType === 'Board') ?? null
    : null)
  const showBoard = (boardId: string, label: string) => {
    const ui = useUiStore.getState()
    ui.setActiveBoardId(boardId)
    ui.setWorkspaceMode('hardware')
    setStatus(`Showing ${label} on Hardware`, 'info')
  }

  // A part is inspected on the board it is attached to: the bench shows only
  // the active board, so opening the inspector alone would leave a Board 2
  // part's card pointing at Board 1.
  const showPart = (id: string) => {
    const ui = useUiStore.getState()
    const part = capabilityNodes.find((node) => node.id === id)
    if (part) {
      const boards = boardNodesIn(capabilityNodes)
      ui.setActiveBoardId(boardIdOf(part, boards[0]?.id ?? activeBoardId, new Set(boards.map((board) => board.id))))
    }
    ui.setHardwarePaneTab('hardware')
    ui.setHardwareInspectorNodeId(id)
  }

  const locate = (issue: GraphDiagnostic) => {
    if (issue.nodeIds.length === 0) return
    focusNode(issue.nodeIds[0])
    // The drawer is open in Hardware and Upload too, where the canvas is not
    // on screen — locating has to bring it back before framing anything.
    if (issue.edgeIds?.length) {
      // A connection problem: frame the wires' ends and light the wires.
      useUiStore.getState().revealGraphEdges(issue.edgeIds, issue.nodeIds)
      setStatus(issue.edgeIds.length === 1 ? 'Showing the wire' : `Showing ${issue.edgeIds.length} wires`, 'info')
      return
    }
    revealGraphNodes(issue.nodeIds)
    setStatus(`Located ${issue.nodeLabel ?? 'graph issue'}`, 'info')
  }

  const openScreen = (displayId: string) => {
    useUiStore.getState().openDisplayWorkspace(displayId)
    setStatus('Screen design opened', 'info')
  }

  // Takes the card's lead fix or one of its `moreFixes` alike.
  // `issue` is the fix to perform, the card's own or one of its further
  // fixes; `card` is the card it is on.
  const runAction = (issue: Partial<GraphDiagnosticFix>, card?: GraphDiagnostic) => {
    if (issue.repair?.kind === 'set-frame-rate') {
      const result = setBoardFrameRate(issue.repair.frameRate, issue.repair.boardId)
      setStatus(result.ok ? `Board frame rate lowered to ${result.frameRate} fps` : result.reason, result.ok ? 'success' : 'info')
      return
    }
    if (issue.repair?.kind === 'set-power-cap') {
      const result = setBoardPowerCap(issue.repair.milliamps, issue.repair.boardId)
      setStatus(result.ok ? `Power cap on at ${Number((result.milliamps / 1000).toFixed(2))} A` : result.reason, result.ok ? 'success' : 'info')
      return
    }
    if (issue.repair?.kind === 'add-power-supply') {
      const result = addPowerSupplyToBoard(issue.repair.boardId)
      if (result.ok) useUiStore.getState().setWorkspaceMode('hardware')
      setStatus(result.ok ? 'Added a Power Supply — type the volts and amps off its label on the Hardware tab' : result.reason, result.ok ? 'success' : 'info')
      return
    }
    if (issue.repair?.kind === 'dismiss-supply-prompt') {
      dismissSupplyPrompt()
      setStatus('Hidden for this project. The Build Diagram keeps suggesting a supply until you add yours.', 'info')
      return
    }
    if (issue.repair?.kind === 'set-led-driver') {
      const result = setBoardLedDriver(issue.repair.ledDriver, issue.repair.boardId)
      setStatus(result.ok
        ? result.ledDriver === 'auto' ? 'Board back on FastLED’s own LED driver' : `Board LED driver set to ${result.ledDriver}`
        : result.reason, result.ok ? 'success' : 'info')
      return
    }
    if (issue.repair?.kind === 'add-rtc-module') {
      // The module, not another Clock: the Clock is already there and set to it.
      const result = addRtcModuleToBoard(issue.repair.boardId)
      setStatus(result.ok
        ? `Added ${result.label}${result.pins.length ? ` on the I2C pins ${result.pins.join(' and ')}` : ''} — the Clock reads it now`
        : result.reason, result.ok ? 'success' : 'info')
      return
    }
    if (issue.repair?.kind === 'add-bench-part') {
      // The part, not another node: the DMX or MIDI node is already there and set to it.
      const result = addProviderPartToBoard(issue.repair.nodeType, issue.repair.boardId)
      setStatus(result.ok
        ? `Added ${result.label}${result.pins.length ? ` on pin${result.pins.length > 1 ? 's' : ''} ${result.pins.join(', ')}` : ''} — its UART is allocated automatically`
        : result.reason, result.ok ? 'success' : 'info')
      return
    }
    if (issue.repair?.kind === 'set-panel-layout') {
      const done = setPanelLayout(issue.repair.panelId, issue.repair.layout)
      setStatus(done ? `TFT Display switched to ${issue.repair.layout}` : 'That panel has already changed', done ? 'success' : 'info')
      return
    }
    if (issue.repair?.kind === 'set-data-rate') {
      const result = setOutputDataRate(issue.repair.nodeId, issue.repair.dataRateMhz)
      setStatus(result.ok ? `LED output clocked at ${result.dataRateMhz} MHz` : result.reason, result.ok ? 'success' : 'info')
      return
    }
    if (issue.repair?.kind === 'split-across-pins') {
      const result = splitOutputAcrossPins(issue.repair.nodeId, issue.repair.dataLanes, issue.repair.lanePins)
      setStatus(result.ok ? `LED output split across ${result.dataLanes} data pins (GPIO ${result.lanePins.join(', ')} added)` : result.reason,
        result.ok ? 'success' : 'info')
      return
    }
    if (issue.repair?.kind === 'move-i2c-pins') {
      const result = moveI2cPartsToBoardPins(issue.repair.boardId)
      setStatus(result.ok ? `I2C hardware moved to SDA ${result.pins.sdaPin} and SCL ${result.pins.sclPin}` : result.reason,
        result.ok ? 'success' : 'info')
      return
    }
    if (issue.action === 'choose-board') {
      openBoardPopup()
      return
    }
    if (issue.repair?.kind === 'renew-board-link-key') {
      // Re-checked first: a second key would strand every board already
      // flashed with the first, so a card read after the fix changes nothing.
      const primary = boardNodesIn(capabilityNodes)[0]
      if (getBoardLinkKey(boardLinkSettings(primary?.data.properties).linkId)) {
        setStatus('This computer already has the board link key', 'info')
        return
      }
      const linkId = useGraphStore.getState().renewBoardLinkKey()
      setStatus(linkId
        ? 'New board link key made — upload every linked board so they all use it'
        : 'There is no Board to keep the link on', linkId ? 'success' : 'info')
      return
    }
    if (issue.repair?.kind === 'signal-range') {
      const { edgeId, outMin, outMax } = issue.repair
      const done = insertMapRangeOnEdge(edgeId, outMin, outMax)
      setStatus(
        done
          ? `Map Range inserted, mapping 0–1 to ${outMin}–${outMax}`
          : 'That wire is no longer there — the graph has changed since this was reported',
        done ? 'success' : 'info',
      )
      return
    }
    if (issue.repair?.kind === 'place-touch-control') {
      const { displayId, widgetId } = issue.repair
      const placed = placeTouchControl(displayId, widgetId)
      // A diagnostic can be read after the thing it names has been dealt with,
      // so the repair says it found nothing rather than reporting a success it
      // did not have — the same stance `insertMapRangeOnEdge` takes.
      setStatus(
        placed
          ? `${placed.label || placed.type} placed at ${placed.bounds.x}, ${placed.bounds.y}`
          : 'That control is no longer waiting — the screen design has changed since this was reported',
        placed ? 'success' : 'info',
      )
      return
    }
    if (issue.action === 'add-audio-node') {
      const id = ensureRootAudioNode()
      if (!id) return
      focusNode(id)
      revealGraphNodes([id])
      setStatus('Audio node added to the graph', 'success')
      return
    }
    if (issue.action === 'open-audio-outputs') {
      useUiStore.getState().openHardwareShelf('Amplifier')
      setStatus('Choose a PCM5102A or UDA1334A DAC from the Audio outputs shelf', 'info')
      return
    }
    if (issue.action === 'open-led-outputs') {
      useUiStore.getState().openHardwareShelf(LED_OUTPUT_NODE_TYPE)
      setStatus('LED outputs opened on the Hardware shelf', 'info')
      return
    }
    if (issue.action === 'open-start-gallery') {
      useUiStore.getState().openTemplates()
      return
    }
    if (issue.action === 'open-board-settings') {
      // A card about one board's settings opens that board's menu.
      const board = card ? boardOf(card) : null
      if (board) useUiStore.getState().setActiveBoardId(board.id)
      useUiStore.getState().openHardwareBoardMenu()
      setStatus(!card || card.category === 'power'
        ? 'On the Board, tick Enable global power cap; it starts at the full-white draw, so lower it if your supply is smaller'
        : card.fix, 'info')
      return
    }
    if (issue.repair?.kind === 'set-i2c-address') {
      // Re-checked against the live bench: the card may be older than the
      // graph, and a second part may have taken the address since.
      const { nodeId, address } = issue.repair
      const state = useGraphStore.getState()
      const root = rootGraphNodes(state)
      // Each board has its own I2C bus, whatever GPIO numbers the others use.
      const owner = root.find((node) => node.id === nodeId)
      const done = !!owner && i2cStrapAddressAvailable(
        boardPartition(root, rootGraphEdges(state), boardIdOf(owner, primaryBoardId(root))).nodes, nodeId, address)
      if (done) useGraphStore.getState().updateNodeProperty(nodeId, 'i2cAddress', address)
      setStatus(done
        ? `Address set to ${address} — set the same on the module's strap or solder jumper`
        : 'That address is no longer free — the bench has changed since this was reported', done ? 'success' : 'info')
      return
    }
    if (issue.repair?.kind === 'set-pins') {
      useGraphStore.getState().updateNodeProperties(issue.repair.nodeId, issue.repair.pins)
      setStatus("Pins set to the board's own — wire the part to match", 'success')
      return
    }
    if (issue.repair?.kind === 'move-pin') {
      const result = movePartPinToFree(issue.repair.nodeId, issue.repair.propertyKey)
      setStatus(result.ok ? `Moved to GPIO ${result.pin}` : result.reason, result.ok ? 'success' : 'info')
      return
    }
    if (issue.repair?.kind === 'route-controls-to-engine') {
      const done = routeControlsToEngine(issue.repair.edgeId, issue.repair.engineId)
      useUiStore.getState().clearLocatedEdges()
      setStatus(done ? 'Controls wire moved — the lights now follow it through the player' : 'That wire has already changed', done ? 'success' : 'info')
      return
    }
    if (issue.repair?.kind === 'disconnect-touch-controls') {
      const done = disconnectTouchControls(issue.repair.touchId)
      useUiStore.getState().clearLocatedEdges()
      setStatus(done ? 'Controls wire disconnected' : 'That wire has already changed', done ? 'success' : 'info')
      return
    }
    if (issue.repair?.kind === 'connect-show-output') {
      const done = connectShowOutput(issue.repair.engineId, issue.repair.outputId)
      setStatus(done ? 'Show connected to its LED output' : 'That output is no longer free', done ? 'success' : 'info')
      return
    }
    if (issue.repair?.kind === 'connect-audio') {
      const audioId = issue.repair.audioId ?? ensureRootAudioNode('decoder')
      const done = audioId !== null && connectAudioInput(audioId, issue.repair.targetId)
      setStatus(done ? 'Audio connected' : 'That Audio input has already changed', done ? 'success' : 'info')
      return
    }
    if (issue.repair?.kind === 'add-pattern-collection') {
      const result = addPatternCollectionTo(issue.repair.playerId)
      setStatus(
        result === 'added' ? 'Pattern Collection added — now add the patterns you want it to play'
          : result === 'connected' ? 'Pattern Collection connected'
          : 'That Music Player is no longer there',
        result ? 'success' : 'info',
      )
      return
    }
    if (issue.repair?.kind === 'connect-template-controls') {
      const result = connectTemplateControls(issue.repair.panelId)
      setStatus(
        result.connected > 0
          ? `Connected ${result.connected} screen control${result.connected === 1 ? '' : 's'}`
          : result.unrouted[0]?.reason ?? 'Those controls are already connected',
        result.connected > 0 ? 'success' : 'info',
      )
      return
    }
    useUiStore.setState({ sidebarOpen: true })
    setStatus('Node library opened', 'info')
  }

  return (
    <section className={`${styles.drawer} ${open ? styles.drawerOpen : ''}`} aria-label="Checks">
      <div className={styles.rail}>
        <button
          className={styles.summary}
          type="button"
          onClick={toggle}
          aria-expanded={open}
          aria-controls="graph-health-body"
        >
          <span className={`${styles.signalRail} ${styles[health]}`} aria-hidden="true">
            <i /><i /><i /><i />
          </span>
          <span className={styles.identity}>
            <span className={styles.title}>Checks</span>
            <span className={styles.scope}>{graphName}{open ? ' · live diagnostics' : ''}</span>
            {!open && (
              <span
                className={`${styles.priority} ${highestPriority ? styles[highestPriority.severity] : styles.clear}`}
                title={highestPriority?.title ?? 'All good'}
              >
                {highestPriority?.title ?? 'All good'}
              </span>
            )}
          </span>
        </button>
        {/* What a screen reader hears when the checks change: one sentence
            naming the worst problem, not the counts, board chip and chevron
            run together ("1 blocks upload1 suggestionESP32"). */}
        <span className={styles.srOnly} aria-live="polite">{checksAnnouncement(errors, warnings, highestPriority?.title)}</span>
        <div className={styles.telemetry}>
          {errors > 0 && <span className={`${styles.count} ${styles.errorCount}`}>{errors === 1 ? '1 blocks upload' : `${errors} block upload`}</span>}
          {warnings > 0 && <span className={`${styles.count} ${styles.warningCount}`}>{warnings} suggestion{warnings === 1 ? '' : 's'}</span>}
          {diagnostics.length === 0 && <span className={`${styles.count} ${styles.clearCount}`}>All good</span>}
          <span className={styles.board}>{boardLabel}</span>
          <button className={styles.chevron} type="button" onClick={toggle} aria-label={open ? 'Collapse checks' : 'Expand checks'}>
            {open ? '⌄' : '⌃'}
          </button>
        </div>
      </div>

      {open && (
        <div className={styles.body} id="graph-health-body">
          <div className={styles.toolbar} aria-label="Diagnostic filters">
            <span className={styles.toolbarLabel}>Show</span>
            {(['all', 'error', 'warning'] as Filter[]).map((value) => {
              const count = value === 'all' ? diagnostics.length : value === 'error' ? errors : warnings
              return (
                <button
                  key={value}
                  type="button"
                  className={`${styles.filter} ${filter === value ? styles.filterActive : ''}`}
                  onClick={() => setFilter(value)}
                  aria-pressed={filter === value}
                >
                  {value === 'all' ? 'Everything' : value === 'error' ? 'Blocks upload' : 'Suggestions'}
                  <span>{count}</span>
                </button>
              )
            })}
            <span className={styles.scanNote}>Rechecks after every graph or board change</span>
          </div>

          <div className={styles.issueList}>
            {visible.map((issue) => (
              <article key={issue.id} className={`${styles.issue} ${styles[issue.severity]}`}>
                <span className={styles.severityMark} aria-hidden="true">{issue.severity === 'error' ? '!' : 'i'}</span>
                <div className={styles.issueCopy}>
                  <div className={styles.issueMeta}>
                    <span>{CATEGORY_LABELS[issue.category]}</span>
                    {issue.nodeLabel && <span>{issue.nodeLabel}</span>}
                  </div>
                  <h3>{issue.title}</h3>
                  <p className={styles.message}>{issue.message}</p>
                  {issue.fix && <p className={styles.fix}><span>Next step</span>{' '}{issue.fix}</p>}
                </div>
                <div className={styles.issueActions}>
                  {issue.category === 'pins' ? issue.nodeIds.map((id) => (
                    <button key={id} type="button" onClick={() => showPart(id)}>
                      Show {partLabel(capabilityNodes.find((node) => node.id === id))} hardware
                    </button>
                  )) : boardOf(issue) ? (
                    <button type="button" onClick={() => showBoard(issue.nodeIds[0], issue.nodeLabel ?? 'board')}>
                      Show {issue.nodeLabel ?? 'board'} on Hardware
                    </button>
                  ) : issue.nodeIds.length > 0 && (
                    <button type="button" onClick={() => locate(issue)}>
                      {issue.edgeIds?.length
                        ? issue.edgeIds.length > 1 ? `Show ${issue.edgeIds.length} wires` : 'Show the wire'
                        : issue.nodeIds.length > 1 ? `Locate ${issue.nodeIds.length} nodes` : 'Locate node'}
                    </button>
                  )}
                  {issue.screenDesignId && (
                    <button type="button" onClick={() => openScreen(issue.screenDesignId!)}>
                      Open screen design
                    </button>
                  )}
                  {issue.action && <button type="button" title={issue.action === 'move-i2c-pins' ? 'Move I2C items onto SDA and SCL pins.' : undefined} onClick={() => runAction(issue, issue)}>{actionLabel(issue.action, issue)}</button>}
                  {issue.moreFixes?.map((fix, index) => (
                    <button key={`${fix.action}-${index}`} type="button" onClick={() => runAction(fix, issue)}>{actionLabel(fix.action, fix)}</button>
                  ))}
                </div>
              </article>
            ))}
            {visible.length === 0 && (
              <div className={styles.emptyState}>
                <span className={styles.emptyPulse} aria-hidden="true" />
                <strong>{diagnostics.length === 0 ? 'Every check passes' : filter === 'error' ? 'Nothing blocks upload' : 'No suggestions'}</strong>
                <span>{diagnostics.length === 0 ? 'Connections, expressions, hardware, and resource checks all pass.' : 'Choose Everything to see the rest.'}</span>
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  )
}
