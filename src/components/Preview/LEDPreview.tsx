import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent, type CSSProperties } from 'react'
import { useGraphStore, getGroupRegistry, matrixTileLayout, rootGraphNodes, ROOT_GRAPH_ID } from '../../state/graphStore'
import { openGroupAudioKind, openGroupInputsFor } from '../../state/evaluator/openGroupInputs'
import { setPreviewPipelineMs } from '../../audio/analysisDelay'
import { cloneFrame } from '../../state/evaluator/frames'
import { useUiStore } from '../../state/uiStore'
import { useAudioStore } from '../../state/audio/audioStore'
import type { Frame } from '../../state/graphEvaluator'
import { usePreviewStore } from '../../state/previewStore'
import { useShowPlayback } from '../../state/player/showPlayback'
import { localTrackTitle, usePlayerTransport } from '../../state/player/playerTransport'
import { tapTerminalFrameLazily, terminalFrameTap } from './terminalFrameTap'
import { readAudioFileTags, type AudioTags } from '../../audio/id3Tags'
import { usePatternLibrary } from '../../state/patterns/patternLibrary'
import { useMusicStore } from '../../state/player/musicStore'
import { useUploadStore } from '../../state/upload/uploadStore'
import { normalizeRadioStations } from '../../state/player/radioStations'
import { DEMO_TRACK_FILE, demoTrackUrl } from '../../state/player/demoTrack'
import {
  fetchRadioTitle, radioPreviewTracks, splitStreamTitle,
  RADIO_PREVIEW_START_TIMEOUT_MS, RADIO_PREVIEW_TITLE_POLL_MS,
} from '../../state/player/radioPreview'
import { showAudioSpectrum } from '../../state/player/showAudio'
import { showStateAt } from '../../state/player/showPreview'
import { WebGLLEDRenderer } from './webglRenderer'
import { renderPreviewFrame, renderShapeFrame } from './frameCanvas'
import { shapeLayoutFor, type ShapeLayout } from '../Hardware/ledPreviewGeometry'
import RecordPopup from './RecordPopup'
import { isDiffusedStyle, type PreviewStyle } from './previewStyles'
import { graphConsumesAudio } from './previewAudioUsage'
import { graphAudioCapabilityKind } from '../../state/audio/audioCapabilities'
import { useDecoderAudioStore } from '../../state/audio/decoderAudioStore'
import { consumeLiveBeats } from '../../state/audio/liveAudioSignal'
import { publishPhoneLiveOutputs } from '../../state/evaluator/phoneLive'
import { releaseWebRemotePresses } from '../../state/peripherals/webRemoteRuntime'
import PreviewSpectrum from './PreviewSpectrum'
import {
  nextSpectrumVisualizerMode,
  spectrumVisualizerLabel,
} from './spectrumVisualizerModes'
import DevPerformanceHud from './DevPerformanceHud'
import { recordPerfFrame } from '../../dev/perfMonitor'
import {
  IconAdd,
  IconClear,
  IconNext,
  IconPause,
  IconPlay,
  IconPrev,
  IconVolume,
  IconVolumeMuted,
} from './PlayerIcons'
import styles from './LEDPreview.module.css'
import { Icon } from '../icons/Icon'
import { frameAmbient } from '../../utils/signalVisual'
import { idleFrame } from './idleFrame'
import { frameGate } from './frameGate'
import { publishOutputStreamFrame, publishStreamFrame, useStreamStore } from '../../state/output/streamStore'
import { outputRoutes } from '../../state/output/outputRouting'
import { evaluatePreviewPasses, selectPreviewRoute, type PreviewPassResult } from './previewEvaluation'
import { pruneNodePorts, snapshotLiveState, unpackFrame, unpackNodePorts, type PortFrameCache, type PreviewWorkerResponse } from './previewWorker'
import { PreviewWorkerClient } from './previewWorkerClient'
import { deviceEntryResets } from '../../state/player/deviceEntryResets'
import { refreshDeviceEntryResets } from '../../state/player/deviceEntryResetsRefresh'
import { songShowParamSlots } from '../../state/player/showParams'
import { workerEvaluable } from './workerGate'
import { LED_OUTPUT_FORM_LABELS, outputSizeLabelFor, type LedOutputForm } from '../../state/output/ledOutputForm'
import { advanceStagePresentation, exitStagePresentation, toggleStageFullscreen } from '../../utils/stagePresentation'
import { controllerSettings } from '../../build/controllerSettings'
import { masterSpeedFromOutputs, masterSpeedOriginShift, MASTER_SPEED_DEFAULT } from '../../state/player/masterSpeed'
import type { StereoVuFrame } from '../../state/audio/stereoVuMeter'
import { combinedStereoVuFixture, drawStereoVuRail } from './stereoVuCombinedPreview'
import { previewGridDimensions } from './previewGrid'
import { fullscreenMatrixDimensions, resampleFullscreenFrame } from './fullscreenMatrix'
import {
  activePatternGroupIdFromPreview,
  activeStagePatternEngineId,
  activeStagePatternName,
  libraryLookup,
} from './stagePatternName'
import { shouldExpandPreviewAudioTools } from './previewChrome'
import EditableRange from '../EditableRange/EditableRange'

// Statically replaced at build time, so the telemetry branches (phase timers +
// the per-frame context object for the dev HUD) are dead-code-stripped in prod.
const PERF_TELEMETRY = import.meta.env.DEV

const MAX_CANVAS_PX = 448
const STAGE_CANVAS_PX = 840
const VU_RAIL_WIDTH = 28
const STAGE_VU_RAIL_WIDTH = 56
/** How long the double-click step hint stays up after hover or a step. */
const STAGE_HINT_MS = 2500
const VU_COMPOSITION_GUTTER = 22
const BYTES_PER_MIB = 1024 * 1024
const MEMORY_SAMPLE_INTERVAL_MS = 30_000
const PREVIEW_PUBLISH_INTERVAL_MS = 125
const VU_PREVIEW_PUBLISH_INTERVAL_MS = 1000 / 30

interface PerformanceWithMemory extends Performance {
  memory?: { usedJSHeapSize: number }
  measureUserAgentSpecificMemory?: () => Promise<{ bytes: number }>
}

async function measurePageMemoryMb(): Promise<number | null> {
  const extendedPerformance = performance as PerformanceWithMemory
  if (window.crossOriginIsolated && extendedPerformance.measureUserAgentSpecificMemory) {
    try {
      const measurement = await extendedPerformance.measureUserAgentSpecificMemory()
      return Math.round(measurement.bytes / BYTES_PER_MIB)
    } catch {
      // Fall through to the legacy heap-only reading when measurement is denied.
    }
  }

  const heap = extendedPerformance.memory
  return heap ? Math.round(heap.usedJSHeapSize / BYTES_PER_MIB) : null
}

function fmtTime(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds))
  return `${Math.floor(safe / 60)}:${String(safe % 60).padStart(2, '0')}`
}

// A locally-opened audio file in the simple player's playlist.
interface LocalTrack {
  id: string
  name: string
  url: string
  /** The file's ID3 tags, once read; empty until then or when it has none. */
  tags?: AudioTags
  /** The bundled demo track rather than a file the user opened. */
  demo?: boolean
}

let nextTrackId = 0

const DEMO_LOCAL_TRACK: LocalTrack = { id: 'demo-track', name: DEMO_TRACK_FILE, url: demoTrackUrl(), demo: true }

// Mirror the firmware's FastLED.setBrightness master dim: scale the terminal
// frame by the Board node's `brightness` (0–255, default 200 matching
// the generated sketch) so the preview matches what the hardware shows. Only
// the graph's own frame is dimmed — the idle shimmer isn't a real output, and
// show playback drives brightness through its own SET_BRIGHTNESS events.
/** Copy an evaluator-pooled frame into the caller-owned route buffer (or a
 * fresh one when the size changed), so the in-place master-brightness scale
 * below never touches a frame the evaluator still publishes to node previews. */
function ownFrame(source: Frame, reuse: Frame | null): Frame {
  if (!reuse || reuse.length !== source.length || reuse[0]?.length !== source[0]?.length) return cloneFrame(source)
  for (let y = 0; y < source.length; y++) {
    const from = source[y], to = reuse[y]
    for (let x = 0; x < from.length; x++) { to[x].r = from[x].r; to[x].g = from[x].g; to[x].b = from[x].b }
  }
  return reuse
}

function applyMasterBrightness(frame: Frame | null, brightness: number): Frame | null {
  if (!frame) return null
  if (brightness >= 255) return frame
  const s = brightness / 255
  // Scale in place: `frame` here is the caller-owned route buffer (routeFrame
  // reuse), a per-frame throwaway — mutating it avoids allocating a whole new
  // Frame + one RGB object per pixel on every 60fps preview tick.
  for (const row of frame) for (const px of row) { px.r *= s; px.g *= s; px.b *= s }
  return frame
}

/** Reuse the selected route buffer as a real black frame while an existing
 * output has no Frame cable. Only the Live Stream route still uses it; the
 * main preview shows the idle sweep instead. */
function clearOutputFrame(reuse: Frame | null, width: number, height: number): Frame {
  const frame = reuse && reuse.length === height && (reuse[0]?.length ?? 0) === width
    ? reuse
    : Array.from({ length: height }, () => Array.from({ length: width }, () => ({ r: 0, g: 0, b: 0 })))
  for (const row of frame) for (const pixel of row) { pixel.r = 0; pixel.g = 0; pixel.b = 0 }
  return frame
}

export default function LEDPreview() {
  const canvasWrapRef = useRef<HTMLDivElement>(null)
  const canvasRef   = useRef<HTMLCanvasElement>(null)
  const leftVuCanvasRef = useRef<HTMLCanvasElement>(null)
  const rightVuCanvasRef = useRef<HTMLCanvasElement>(null)
  // Reused across frames by routeFrame so the routed/brightness-scaled frame
  // isn't reallocated every 60fps tick (the main preview-pipeline GC churn).
  const routeBufRef = useRef<Frame | null>(null)
  const streamRouteBufRef = useRef<Frame | null>(null)
  // The preview worker, its newest answer (kept to draw again until the next
  // one arrives), and the frame its terminal unpacks into.
  const workerClientRef = useRef<PreviewWorkerClient | null>(null)
  const workerFrameRef = useRef<PreviewWorkerResponse | null>(null)
  const workerTerminalRef = useRef<Frame | null>(null)
  // Node preview frames from the worker, unpacked into the same frames each answer.
  const workerPortFramesRef = useRef<PortFrameCache>(new Map())
  // Set when this browser cannot start a module worker.
  const workerUnavailableRef = useRef(false)
  const glRef       = useRef<WebGLLEDRenderer | null>(null)
  const tickRef     = useRef(0)
  const animRef     = useRef<number>(0)
  const [canvasWrapSize, setCanvasWrapSize] = useState({ width: 0, height: 0, padX: 0, padY: 0 })
  const lastFpsTime   = useRef(performance.now())
  const frameCount    = useRef(0)
  const lastMemorySample = useRef(-MEMORY_SAMPLE_INTERVAL_MS)
  const memorySamplePending = useRef(false)
  // Wall-clock time base so the preview animates at real-time speed regardless
  // of the display refresh rate (matching the firmware's millis()-based timing).
  // Animation milliseconds, accumulated a pass at a time at the Master Speed
  // the pass before resolved, as the sketch's clock is. Adding nothing at
  // speed 0 keeps it exactly still however uneven the frames are.
  const animMs        = useRef(0)
  const masterSpeedRef = useRef(MASTER_SPEED_DEFAULT)
  // Pattern Slideshow owns real elapsed durations whatever Master Speed does.
  const elapsedStartTime = useRef(0)
  const lastStep      = useRef(0)
  // The visible gate's interval: the Board's frame rate, read on each
  // evaluated frame so the preview paces like the sketch it generates.
  const frameStepMs   = useRef(1000 / 60)
  // React-driven node previews and signal lighting do not need the matrix's
  // full 60 fps cadence. Bounding their publish rate prevents a busy graph
  // from queuing UI work faster than React and the canvas thumbnails can draw.
  const lastPreviewPublish = useRef(0)
  // The paired VU is perceived against live audio, so its tiny presentation
  // payload gets a dedicated 30 fps path instead of inheriting the general
  // node-preview throttle above.
  const lastVuPreviewPublish = useRef(0)
  const reportedPreviewErrors = useRef(new Set<string>())
  // Why the preview stopped moving, on either thread, until a pass succeeds.
  const [frameError, setFrameError] = useState<string | null>(null)
  const frameErrorRef = useRef<string | null>(null)
  const lastFrameNow = useRef(0)
  const pauseStartedAt = useRef(0)
  const clearedPreviewStore = useRef(false)

  const libraryPatterns = usePatternLibrary((s) => s.patterns)
  // The show's position changes on every animation frame of playback, so it
  // is read where it is used (getState) and never selected: selecting it
  // rendered this whole panel once a frame.
  const playbackShow = useShowPlayback((s) => s.show)

  const graphHasFrameSignal = useGraphStore((s) => {
    const terminalIds = new Set(s.nodes
      .filter((node) => ['MatrixOutput', 'GroupOutput'].includes(String(node.data.nodeType)))
      .map((node) => node.id))
    return s.edges.some((edge) => terminalIds.has(edge.target) && edge.targetHandle === 'frame')
  })
  const hasFrameSignal = graphHasFrameSignal
  const graphAudioVisualizerLive = useGraphStore((s) => graphConsumesAudio(s.nodes, s.edges, s.displayDocuments))
  const graphAudioSourceKind = useGraphStore((s) => graphAudioCapabilityKind(rootGraphNodes(s)))
  // Whether the show has a spectrum at all does not depend on the position.
  const playbackHasSpectrum = useMemo(
    () => !!playbackShow && showAudioSpectrum(playbackShow.audio, 0) !== null,
    [playbackShow],
  )
  const readPlaybackSpectrum = useCallback(
    () => (playbackShow ? showAudioSpectrum(playbackShow.audio, useShowPlayback.getState().posMs) : null),
    [playbackShow],
  )
  const audioVisualizerLive = graphAudioVisualizerLive || playbackHasSpectrum
  // Every LED output is an explicit Frame route. Keep the preview focused
  // on one route at a time while the evaluator still computes all terminals.
  const outputRouteKey = useGraphStore((s) => JSON.stringify(outputRoutes(s.nodes).map((route) => ({
    id: route.id, label: route.label, form: route.form, width: route.width, height: route.height,
  }))))
  const previewRoutes = useMemo<Array<{ id: string; label: string; form: LedOutputForm; width: number; height: number }>>(
    () => JSON.parse(outputRouteKey),
    [outputRouteKey],
  )
  const previewOutputId = useUiStore((s) => s.previewOutputId)
  const setPreviewOutputId = useUiStore((s) => s.setPreviewOutputId)
  const selectedRouteSummary = previewRoutes.find((route) => route.id === previewOutputId) ?? previewRoutes[0]
  const activeOutputId = selectedRouteSummary?.id ?? ''
  useEffect(() => {
    if (activeOutputId !== previewOutputId) setPreviewOutputId(activeOutputId)
  }, [activeOutputId, previewOutputId, setPreviewOutputId])
  const activeOutput = useGraphStore((s) => s.nodes.find((node) => node.id === activeOutputId && node.data.nodeType === 'MatrixOutput'))
  // A ring, corkscrew or positioned string is drawn where its LEDs are, not as
  // the one-row frame its wire order is. The node's own preview and the
  // hardware bay already do; the main pane draws the same geometry on its
  // canvas, in cells of one LED pitch so the per-LED pixel budget is a matrix's.
  const activeShape = useMemo<ShapeLayout | null>(
    () => activeOutput ? shapeLayoutFor(outputRoutes([activeOutput])[0]) : null,
    [activeOutput],
  )
  const vuMeterId = useGraphStore((s) => rootGraphNodes(s)
    .find((node) => node.data.nodeType === 'StereoVuMeter')?.id ?? '')
  const combinedVuKey = useGraphStore((s) => {
    const fixture = combinedStereoVuFixture(rootGraphNodes(s), activeOutputId)
    return fixture ? `${fixture.id}|${fixture.swapChannels ? 1 : 0}|${fixture.leftLedCount}|${fixture.rightLedCount}|${fixture.standalone ? 1 : 0}` : ''
  })
  const [combinedVuId = '', combinedVuSwapFlag = '0', combinedVuLeftFlag = '16', combinedVuRightFlag = '16', standaloneVuFlag = '0'] = combinedVuKey.split('|')
  const combinedVuSwap = combinedVuSwapFlag === '1'
  const combinedVuLeftCount = Math.max(1, Number(combinedVuLeftFlag) || 16)
  const combinedVuRightCount = Math.max(1, Number(combinedVuRightFlag) || 16)
  // The standalone grid is as tall as the longer rail; each rail still draws
  // its own length in its own column.
  const combinedVuCount = Math.max(combinedVuLeftCount, combinedVuRightCount)
  const standaloneVu = combinedVuId !== '' && standaloneVuFlag === '1'
  // Real hardware dimensions. Fullscreen may derive a denser display-only grid
  // later, but routing, streaming, firmware parity and the W×H readout stay on
  // these physical values.
  const previewGrid = previewGridDimensions(selectedRouteSummary, combinedVuCount, standaloneVu)
  const gridW = previewGrid.width
  const gridH = previewGrid.height
  // Panel-tile grid (MatrixOutput layout==='panels') — 0 when there's nothing
  // to draw gridlines for. Select primitives, not the memoised object itself
  // (matching gridW/gridH's use of matrixDims below): a store selector must
  // return a referentially-stable result for an unchanged snapshot, and an
  // object literal breaks that even when its contents are equal, which
  // spins useSyncExternalStore into an infinite re-render loop. Physical
  // wiring order doesn't change the rendered content, so this is purely a
  // cosmetic overlay (see xyLayout.ts).
  const tileLayoutTilesX = activeOutput ? matrixTileLayout([activeOutput])?.tilesX ?? 0 : 0
  const tileLayoutTilesY = activeOutput ? matrixTileLayout([activeOutput])?.tilesY ?? 0 : 0
  const tileLayout = tileLayoutTilesX > 0 && tileLayoutTilesY > 0
    ? { tilesX: tileLayoutTilesX, tilesY: tileLayoutTilesY }
    : null
  const stageMode = useUiStore((s) => s.stageMode)
  const stageFullscreenStatus = useUiStore((s) => s.stageFullscreenStatus)
  const stageWakeLockStatus = useUiStore((s) => s.stageWakeLockStatus)
  const stageFullscreen = stageMode && stageFullscreenStatus === 'active'
  const stageMatrixFullscreen = stageFullscreen
    && !standaloneVu
    && (!selectedRouteSummary || selectedRouteSummary.form === 'matrix' || selectedRouteSummary.form === 'hub75')
  // Windowed Stage is the operator view and never auto-hides its controls.
  // Fullscreen has a dedicated matrix-only layout; this idle flag remains for
  // any transient Stage chrome added there later.
  const stageQuiet = useUiStore((s) => stageFullscreen && s.stageIdle)
  const stageFullscreenVisited = useUiStore((s) => s.stageFullscreenVisited)
  const stageDoubleClickHint = !stageMode
    ? 'Double-click to enter Stage'
    : stageFullscreen
      ? 'Double-click to exit fullscreen'
      : stageFullscreenVisited || stageFullscreenStatus === 'unavailable'
        ? 'Double-click to exit Stage'
        : 'Double-click to go fullscreen'
  // A native title tooltip stays up while the pointer rests, and fullscreen
  // hides the cursor so it never moves; this hint shows briefly instead.
  const [stageHintVisible, setStageHintVisible] = useState(false)
  const stageHintTimer = useRef<number | undefined>(undefined)
  const flashStageHint = () => {
    setStageHintVisible(true)
    window.clearTimeout(stageHintTimer.current)
    stageHintTimer.current = window.setTimeout(() => setStageHintVisible(false), STAGE_HINT_MS)
  }
  useEffect(() => () => window.clearTimeout(stageHintTimer.current), [])
  const previewPanelOpen = useUiStore((s) => s.previewPanelOpen)
  const evaluationRunning = useUiStore((s) => s.evaluationRunning)
  // Stage-mode pattern name, derived inside a selector that returns a plain
  // string — graph edits (including every drag pointermove) only re-render this
  // panel when the displayed name actually changes. Off stage, skip the walk.
  const stagePatternEngineId = useGraphStore((s) => stageMode && !playbackShow
    ? activeStagePatternEngineId(s.nodes, s.edges, activeOutputId)
    : '')
  // The evaluator publishes the engine's `display` selection at the normal preview cadence.
  // Subscribe to only its active group id so this component wakes when the
  // show advances, but not for every preview-store publish.
  const liveStagePatternGroupId = usePreviewStore((s) => stageMode
    ? activePatternGroupIdFromPreview(s.outputs, stagePatternEngineId)
    : null)
  // On stage, a playing show's pattern index wakes this panel when the show
  // moves to its next pattern; the name below then reads the position itself.
  useShowPlayback((s) => (stageMode && s.show?.patternSet?.length ? showStateAt(s.show, s.posMs).patternIndex : -1))
  const stagePatternName = useGraphStore((s) => {
    if (!stageMode) return null
    const lib = libraryLookup(libraryPatterns)
    return activeStagePatternName(
      s.nodes,
      s.edges,
      s.graphs,
      lib.ids,
      lib.nameCounts,
      playbackShow,
      useShowPlayback.getState().posMs,
      activeOutputId,
      liveStagePatternGroupId,
    )
  })
  const uiEffectsEnabled = useUiStore((s) => s.uiEffectsEnabled)
  const fps = useUiStore((s) => s.fps)
  const memoryMb = useUiStore((s) => s.memoryMb)
  const railWidth = stageMode ? STAGE_VU_RAIL_WIDTH : VU_RAIL_WIDTH
  const vuReservedWidth = combinedVuId && !stageMatrixFullscreen ? railWidth * 2 + VU_COMPOSITION_GUTTER * 2 : 0
  const availableCanvasW = Math.max(0, canvasWrapSize.width - canvasWrapSize.padX - vuReservedWidth)
  const availableCanvasH = Math.max(0, canvasWrapSize.height - canvasWrapSize.padY)
  const fullscreenGrid = stageMatrixFullscreen && availableCanvasW > 0 && availableCanvasH > 0
    ? fullscreenMatrixDimensions(availableCanvasW, availableCanvasH)
    : null
  const renderGridW = fullscreenGrid?.width ?? gridW
  const renderGridH = fullscreenGrid?.height ?? gridH
  // The canvas is sized by the shape's box when there is one: a 24-LED ring is
  // about 8.6 cells square, not 24 cells wide and one tall.
  const sizeGridW = activeShape?.width ?? renderGridW
  const sizeGridH = activeShape?.height ?? renderGridH
  const pixelScaleW = Math.max(2, sizeGridW)
  const pixelScaleH = Math.max(2, sizeGridH)
  const fallbackPixelLimit = stageMode ? STAGE_CANVAS_PX : MAX_CANVAS_PX
  const pixelLimit = Math.min(
    stageFullscreen ? Number.MAX_SAFE_INTEGER : fallbackPixelLimit,
    availableCanvasW > 0 ? availableCanvasW / pixelScaleW : fallbackPixelLimit,
    availableCanvasH > 0 ? availableCanvasH / pixelScaleH : fallbackPixelLimit,
  )
  const pixel = Math.max(1, pixelLimit)
  // One VU rail is one matrix column. Keep the larger width above only as
  // reserved composition space; the visible black substrate follows the
  // current matrix cell pitch as the panel is resized.
  const vuCanvasWidth = Math.max(2, Math.min(railWidth, Math.round(pixel)))
  // Integer drawing-buffer size — floor the *canvas* dimensions, not the per-LED
  // pixel size. Flooring `pixel` and then multiplying by the grid scales the
  // rounding loss with resolution (~1px lost per LED × 64 ≈ a 14% shrink at
  // 64×64), so a denser matrix visibly shrinks. Flooring the product keeps the
  // preview the same physical size at any resolution, with the per-LED size left
  // fractional (the canvas 2D fills and the WebGL shader both handle that).
  const canvasBufW = Math.max(1, Math.floor(sizeGridW * pixel))
  const canvasBufH = Math.max(1, Math.floor(sizeGridH * pixel))
  const gridWRef = useRef(gridW)
  const gridHRef = useRef(gridH)
  const renderGridWRef = useRef(renderGridW)
  const renderGridHRef = useRef(renderGridH)
  const stageMatrixFullscreenRef = useRef(stageMatrixFullscreen)
  const fullscreenFrameRef = useRef<Frame | null>(null)
  const activeOutputIdRef = useRef(activeOutputId)
  const combinedVuIdRef = useRef(combinedVuId)
  const vuMeterIdRef = useRef(vuMeterId)
  const pixelRef = useRef(pixel)
  const canvasBufWRef = useRef(canvasBufW)
  const canvasBufHRef = useRef(canvasBufH)
  const activeShapeRef = useRef(activeShape)
  useEffect(() => {
    gridWRef.current = gridW; gridHRef.current = gridH; pixelRef.current = pixel
    activeShapeRef.current = activeShape
    renderGridWRef.current = renderGridW; renderGridHRef.current = renderGridH
    stageMatrixFullscreenRef.current = stageMatrixFullscreen
    if (!stageMatrixFullscreen) fullscreenFrameRef.current = null
    activeOutputIdRef.current = activeOutputId
    combinedVuIdRef.current = combinedVuId
    vuMeterIdRef.current = vuMeterId
    canvasBufWRef.current = canvasBufW; canvasBufHRef.current = canvasBufH
  }, [gridW, gridH, renderGridW, renderGridH, stageMatrixFullscreen, activeOutputId, combinedVuId, vuMeterId, pixel, canvasBufW, canvasBufH, activeShape])

  // Panel-boundary gridlines: a thin static overlay redrawn only when the
  // tile grid or canvas size changes (not on every animation frame like the
  // main matrix canvas), so it costs nothing during normal playback.
  const tileGridCanvasRef = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const canvas = tileGridCanvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    ctx.clearRect(0, 0, canvas.width, canvas.height)
    if (stageMatrixFullscreen || tileLayoutTilesX <= 0 || tileLayoutTilesY <= 0) return
    const tilesX = tileLayoutTilesX, tilesY = tileLayoutTilesY
    const tileW = canvasBufW / tilesX
    const tileH = canvasBufH / tilesY
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)'
    ctx.lineWidth = 1
    ctx.beginPath()
    for (let tx = 1; tx < tilesX; tx++) {
      const x = Math.round(tx * tileW) + 0.5
      ctx.moveTo(x, 0)
      ctx.lineTo(x, canvasBufH)
    }
    for (let ty = 1; ty < tilesY; ty++) {
      const y = Math.round(ty * tileH) + 0.5
      ctx.moveTo(0, y)
      ctx.lineTo(canvasBufW, y)
    }
    ctx.stroke()
  }, [stageMatrixFullscreen, tileLayoutTilesX, tileLayoutTilesY, canvasBufW, canvasBufH])

  const preview3d = useUiStore((s) => s.preview3d)
  const togglePreview3d = useUiStore((s) => s.togglePreview3d)
  const previewStyle = useUiStore((s) => s.previewStyle)
  const spectrumVisualizerMode = useUiStore((s) => s.spectrumVisualizerMode)
  const setSpectrumVisualizerMode = useUiStore((s) => s.setSpectrumVisualizerMode)
  const micActive = useAudioStore((s) => s.micActive)
  const analyzingMusic = useMusicStore((s) => s.entries.some((entry) => entry.status === 'analyzing'))
  const effectivePreview3d = uiEffectsEnabled && preview3d
  const effectivePreviewStyle: PreviewStyle = uiEffectsEnabled ? previewStyle : 'standard'
  const uiEffectsEnabledRef = useRef(uiEffectsEnabled)
  const previewStyleRef = useRef<PreviewStyle>(effectivePreviewStyle)
  useEffect(() => { uiEffectsEnabledRef.current = uiEffectsEnabled }, [uiEffectsEnabled])
  useEffect(() => { previewStyleRef.current = effectivePreviewStyle }, [effectivePreviewStyle])
  const stageModeRef = useRef(stageMode)
  // Whether the matrix canvas is actually on screen: the panel stays mounted
  // while its dock is closed (the render loop keeps feeding node previews),
  // and stage mode shows it regardless of the dock.
  // The display editor covers the panel (App hides its dock), so the canvas
  // is not on screen there either.
  const displayEditorOpen = useUiStore((s) => s.designWorkspaceView.kind === 'display')
  const previewOnScreen = stageMode || (previewPanelOpen && !displayEditorOpen)
  const previewVisibleRef = useRef(previewOnScreen)
  const evaluationRunningRef = useRef(evaluationRunning)
  useEffect(() => { previewVisibleRef.current = previewOnScreen }, [previewOnScreen])
  useEffect(() => { evaluationRunningRef.current = evaluationRunning }, [evaluationRunning])
  const preview3dRef = useRef(effectivePreview3d)
  const micActiveRef = useRef(micActive)
  const analyzingMusicRef = useRef(analyzingMusic)
  const audioVisualizerLiveRef = useRef(audioVisualizerLive)
  const hasFrameSignalRef = useRef(hasFrameSignal)
  useEffect(() => { stageModeRef.current = stageMode }, [stageMode])
  useEffect(() => { preview3dRef.current = effectivePreview3d }, [effectivePreview3d])
  useEffect(() => { micActiveRef.current = micActive }, [micActive])
  useEffect(() => { analyzingMusicRef.current = analyzingMusic }, [analyzingMusic])
  useEffect(() => { audioVisualizerLiveRef.current = audioVisualizerLive }, [audioVisualizerLive])
  useEffect(() => { hasFrameSignalRef.current = hasFrameSignal }, [hasFrameSignal])
  // Orbit angles for 3D mode (degrees): pitch about X, yaw about Y.
  const [rot, setRot] = useState({ x: 50, y: 0 })
  const drag = useRef<{ x: number; y: number } | null>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const playerRef = useRef<HTMLAudioElement>(null)
  const [tracks, setTracks] = useState<LocalTrack[]>([])
  const [trackIndex, setTrackIndex] = useState(0)
  const [musicReady, setMusicReady] = useState(false)
  const [musicPlaying, setMusicPlaying] = useState(false)
  const [musicCurrentTime, setMusicCurrentTime] = useState(0)
  const [musicDuration, setMusicDuration] = useState(0)
  const [musicError, setMusicError] = useState<string | null>(null)
  const [recordOpen, setRecordOpen] = useState(false)
  // Resume playback after a prev/next track switch once the new file loads.
  const pendingPlayRef = useRef(false)
  const tracksRef = useRef<LocalTrack[]>([])
  useEffect(() => { tracksRef.current = tracks }, [tracks])

  // A Music Player set to Internet Radio plays its stations here in place of
  // the local playlist, through the helper's relay (state/player/radioPreview).
  // A string, so the selector's answer is stable between renders.
  const radioStationsKey = useGraphStore((s) => {
    const player = rootGraphNodes(s).find((node) => node.data.nodeType === 'PatternMaster'
      && (node.data.properties as Record<string, unknown>).musicSource === 'Internet Radio')
    return player ? JSON.stringify(normalizeRadioStations((player.data.properties as Record<string, unknown>).stations)) : ''
  })
  const radioTracks = useMemo(
    () => (radioStationsKey ? radioPreviewTracks(JSON.parse(radioStationsKey)) : null),
    [radioStationsKey],
  )
  const [radioIndex, setRadioIndex] = useState(0)
  const [streamTitle, setStreamTitle] = useState('')
  // Set while a station has been asked to play and has not started; the
  // board's start timeout then skips it, here as there.
  const [radioWaiting, setRadioWaiting] = useState(false)
  // Stations failed in a row, so a dead list (or no helper) stops instead of
  // cycling forever.
  const radioFailuresRef = useRef(0)
  // A Music Player playing local music opens with the bundled demo track
  // queued (not playing: the user presses Play), so its patterns have a song
  // to answer before the user has found one. Clearing the playlist dismisses
  // it for the rest of the session, and the user's own files replace it.
  const hasLocalMusicPlayer = useGraphStore((s) => rootGraphNodes(s).some((node) => node.data.nodeType === 'PatternMaster'
    && (node.data.properties as Record<string, unknown>).musicSource !== 'Internet Radio'))
  const demoDismissedRef = useRef(false)
  useEffect(() => {
    if (!hasLocalMusicPlayer || demoDismissedRef.current) return
    setTracks((current) => (current.length ? current : [DEMO_LOCAL_TRACK]))
  }, [hasLocalMusicPlayer])
  const playlist: LocalTrack[] = radioTracks ?? tracks
  const playlistIndex = radioTracks ? Math.min(radioIndex, Math.max(0, radioTracks.length - 1)) : trackIndex
  const setPlaylistIndex = radioTracks ? setRadioIndex : setTrackIndex

  // When a PerformanceGenerator has a show selected, its transport takes over
  // this player; otherwise the local playlist plays.
  const transport = usePlayerTransport((s) => s.transport)
  const showPosMs = usePlayerTransport((s) => s.posMs)
  const showPlaying = usePlayerTransport((s) => s.playing)
  const volume = usePlayerTransport((s) => s.volume)
  const setVolume = usePlayerTransport((s) => s.setVolume)
  const controlSerial = usePlayerTransport((s) => s.controlSerial)
  const lastAudibleVolume = useRef(volume > 0 ? volume : 0.9)

  // Audio Decoder means the browser-side decoder in this player, just as the
  // same authored choice means the Music Player's decoder tap in firmware.
  // While a show owns the transport its own element is the audible one, and
  // the Performance Generator body hands that to the decoder instead.
  const showOwnsAudio = transport !== null
  useEffect(() => {
    const player = playerRef.current
    if (!player || graphAudioSourceKind !== 'decoder' || showOwnsAudio) return
    useDecoderAudioStore.getState().attachPlayer(player)
    return () => useDecoderAudioStore.getState().detachPlayer(player)
  }, [graphAudioSourceKind, showOwnsAudio])

  useEffect(() => {
    const canvasWrap = canvasWrapRef.current
    if (!canvasWrap) return

    const syncSize = () => {
      // Measure padding here (once per resize) rather than in the render body,
      // where getComputedStyle would force a style recalc on every re-render.
      const style = window.getComputedStyle(canvasWrap)
      setCanvasWrapSize({
        width: canvasWrap.clientWidth,
        height: canvasWrap.clientHeight,
        padX: Number.parseFloat(style.paddingLeft) + Number.parseFloat(style.paddingRight),
        padY: Number.parseFloat(style.paddingTop) + Number.parseFloat(style.paddingBottom),
      })
    }

    syncSize()
    const observer = new ResizeObserver(syncSize)
    observer.observe(canvasWrap)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    if (uiEffectsEnabled) {
      clearedPreviewStore.current = false
      return
    }
    if (clearedPreviewStore.current) return
    usePreviewStore.getState().clear()
    clearedPreviewStore.current = true
  }, [uiEffectsEnabled])

  const onRotateDown = (e: React.PointerEvent) => {
    if (!effectivePreview3d) return
    drag.current = { x: e.clientX, y: e.clientY }
    ;(e.target as HTMLElement).setPointerCapture(e.pointerId)
  }
  const onRotateMove = (e: React.PointerEvent) => {
    if (!effectivePreview3d || !drag.current) return
    const dx = e.clientX - drag.current.x, dy = e.clientY - drag.current.y
    drag.current = { x: e.clientX, y: e.clientY }
    setRot((r) => ({ x: Math.max(0, Math.min(90, r.x - dy * 0.5)), y: r.y + dx * 0.5 }))
  }
  const onRotateUp = () => { drag.current = null }
  useEffect(() => {
    if (!effectivePreview3d) drag.current = null
  }, [effectivePreview3d])

  useEffect(() => () => {
    workerClientRef.current?.dispose()
    workerClientRef.current = null
    workerFrameRef.current = null
  }, [])

  const shapeCanvas = activeShape !== null
  // Set once WebGL is lost or unusable; the grid then draws with Canvas 2D.
  const [canvas2d, setCanvas2d] = useState(false)
  useEffect(() => {
    // A standalone Stereo VU has no matrix canvas; the loop still runs for its
    // rails and the node previews, and restarts when a canvas is mounted.
    const canvas = standaloneVu ? null : canvasRef.current

    // Compile the relatively large preview shader in an idle slice. Doing this
    // synchronously in the passive-effect flush can put ~100 ms of GPU-driver
    // work directly in front of the first meaningful paint in development.
    let useWebGL = false
    let ctx: CanvasRenderingContext2D | null = null
    let idleId: number | null = null
    let fallbackId: number | null = null
    let disposed = false

    const STEP = 1000 / 60   // simulate at 60 steps/sec regardless of display Hz

    // A worker answer as the loop's pass result. Only the shown and streamed
    // routes, Master Speed and the VU unpack on every frame (master brightness
    // then scales the routes in place); every other route, the node previews
    // and a beat count once, on the frame the answer arrives, which is the
    // only one that publishes them.
    const unpackWorkerFrame = (
      response: PreviewWorkerResponse,
      fresh: boolean,
      selectedId: string | undefined,
      streamId: string | undefined,
      needTerminal: boolean,
    ): PreviewPassResult & { fullPass: boolean } => {
      const routedByOutput = new Map<string, Frame | null>()
      for (const [id, packed] of response.routed) {
        const shown = id === selectedId || id === streamId
        if (!fresh && !shown) continue
        const reuse = id === selectedId ? routeBufRef.current : id === streamId ? streamRouteBufRef.current : null
        routedByOutput.set(id, packed ? unpackFrame(packed, reuse) : null)
      }
      // The loop shows the terminal frame only when the graph has no LED
      // output; otherwise only the showcase may read it, and it unpacks then.
      const unpackTerminal = (): Frame | null => {
        const packed = response.terminal
        if (!packed) return null
        // Already handed back to the worker: the last one unpacked will do.
        if (packed.data.length !== packed.w * packed.h * 3) return workerTerminalRef.current
        workerTerminalRef.current = unpackFrame(packed, workerTerminalRef.current)
        return workerTerminalRef.current
      }
      const terminalFrame = needTerminal ? unpackTerminal() : null
      if (needTerminal) terminalFrameTap.frame = terminalFrame
      else tapTerminalFrameLazily(unpackTerminal)
      const portFrames = workerPortFramesRef.current
      const outputs = new Map<string, Record<string, unknown>>(
        fresh && response.outputs ? response.outputs.map(([id, ports]) => [id, unpackNodePorts(portFrames, id, ports)]) : [],
      )
      for (const [id, ports] of response.liveOutputs) outputs.set(id, unpackNodePorts(portFrames, id, ports))
      if (fresh && response.outputs) pruneNodePorts(portFrames, new Set(outputs.keys()))
      return {
        outputs, terminalFrame, routedByOutput,
        sawBeat: fresh && response.sawBeat,
        fullPass: fresh && response.fullPass,
      }
    }

    const loop = () => {
      // A torn-down loop must not run beside its replacement: the two share
      // the frame gate, and the old one would take every step.
      if (disposed) return
      // A single bad frame (e.g. a malformed graph) must not tear down the
      // animation loop, so swallow errors and keep scheduling the next frame.
      try {
        const now = performance.now()
        const frameStart = now
        // Keep the last rendered matrix and node previews frozen while paused.
        // The rAF remains alive only to notice a resume; no graph evaluation,
        // rendering, store publication, or stream-frame publication occurs.
        if (!evaluationRunningRef.current) {
          if (pauseStartedAt.current === 0) pauseStartedAt.current = now
          animRef.current = requestAnimationFrame(loop)
          return
        }
        if (pauseStartedAt.current !== 0) {
          // Remove the paused wall-clock interval from animation time so
          // stateful effects continue from the exact frame where they stopped.
          if (elapsedStartTime.current !== 0) elapsedStartTime.current += now - pauseStartedAt.current
          if (lastFrameNow.current !== 0) lastFrameNow.current += now - pauseStartedAt.current
          pauseStartedAt.current = 0
          lastStep.current = now
        }
        if (elapsedStartTime.current === 0) {
          elapsedStartTime.current = now
          lastStep.current = now
        }
        // Gate to ~60fps off the wall clock: on high-refresh displays this skips
        // the extra rAF callbacks instead of advancing time faster than real.
        // With the preview panel closed, node previews (published at the
        // 125 ms cadence) are the only consumer of this loop, so evaluation
        // drops to that rate — stateful nodes are wall-clock based and resume
        // seamlessly when the panel reopens.
        const visible = previewVisibleRef.current
        const hasLiveVu = Boolean(vuMeterIdRef.current) && uiEffectsEnabledRef.current && !analyzingMusicRef.current
        const hiddenStep = hasLiveVu ? VU_PREVIEW_PUBLISH_INTERVAL_MS : PREVIEW_PUBLISH_INTERVAL_MS
        const step = frameGate(now, lastStep.current, visible ? frameStepMs.current : hiddenStep)
        if (step === null) {
          animRef.current = requestAnimationFrame(loop)
          return
        }
        lastStep.current = step
        const gapMs = lastFrameNow.current === 0 ? STEP : now - lastFrameNow.current
        /*
         * Master Speed scales the gap rather than the elapsed time: `t * speed`
         * would double every animation on the spot the moment the knob moved.
         * See state/player/masterSpeed.ts on why it is the last pass's speed.
         */
        if (lastFrameNow.current !== 0) {
          animMs.current += gapMs - masterSpeedOriginShift(gapMs, masterSpeedRef.current)
        }
        lastFrameNow.current = now
        // t = tick / 60 = seconds elapsed, matching the firmware's millis()/1000.
        const tick = animMs.current / STEP
        const elapsedTick = (now - elapsedStartTime.current) / STEP
        tickRef.current = tick
        const gW = gridWRef.current, gH = gridHRef.current, px = pixelRef.current
        // Read the graph straight from the store each frame — the loop runs at
        // 60 fps anyway, and this keeps the React component free of a full
        // nodes/edges subscription (which would re-render it on every drag).
        const state = useGraphStore.getState()
        const { nodes: graphNodes, edges: graphEdges, trusted } = state
        // Brightness and the composition size are facts about the hardware, so
        // they come from the root graph — a pattern group open on the canvas
        // still renders at the project's matrix size and master brightness.
        const hardwareNodes = rootGraphNodes(state)
        const controller = controllerSettings(hardwareNodes)
        frameStepMs.current = 1000 / controller.frameRate
        const groups = getGroupRegistry()
        // Which collected patterns a Music Player or Pattern Slideshow
        // restarts on the device; the evaluator reads the answer, and the
        // worker is sent it below. Cheap unless the graph changed.
        refreshDeviceEntryResets(graphNodes, graphEdges, groups, hardwareNodes,
          songShowParamSlots(useMusicStore.getState().entries))
        // A pattern group open on the canvas has no Group node binding its
        // inputs, so its audio inputs take the project's live source and the
        // analyzers inside keep reacting while the pattern is edited.
        const openGroupKind = state.activeGraphId === ROOT_GRAPH_ID ? null : openGroupAudioKind(hardwareNodes)
        const groupInputs = openGroupKind ? openGroupInputsFor(graphNodes, openGroupKind) : undefined
        // One evaluation pass feeds both the main matrix and every node preview.
        // Nodes disconnected from the output only feed previews published at
        // the 125 ms cadence, so they're evaluated only on publish frames —
        // the every-frame pass covers the terminal chain and beat emitters.
        const previewsOn = uiEffectsEnabledRef.current && !analyzingMusicRef.current
        const fullPass = previewsOn && now - lastPreviewPublish.current >= PREVIEW_PUBLISH_INTERVAL_MS
        const vuPass = previewsOn && Boolean(vuMeterIdRef.current)
          && now - lastVuPreviewPublish.current >= VU_PREVIEW_PUBLISH_INTERVAL_MS
        const evalStart = PERF_TELEMETRY ? performance.now() : 0
        const routes = outputRoutes(graphNodes)
        const selectedRoute = selectPreviewRoute(routes, activeOutputIdRef.current)
        const currentStreamState = useStreamStore.getState()
        const requestedStreamOutputId = currentStreamState.streaming ? currentStreamState.layout?.outputId : undefined
        // A graph whose every node reads no store is evaluated in the preview
        // worker, for the time its frame will be shown; until the worker's
        // first answer, and for any other graph, this thread evaluates it.
        // See docs/design/preview-worker.md.
        const workerGate = workerEvaluable(graphNodes, graphEdges, groups)
        // Started the first time a graph qualifies, so a project that never
        // does never downloads it.
        if (workerGate && !workerClientRef.current && !workerUnavailableRef.current) {
          workerClientRef.current = PreviewWorkerClient.create()
          workerUnavailableRef.current = workerClientRef.current === null
        }
        const workerClient = workerClientRef.current?.failed ? null : workerClientRef.current
        const arrived = workerClient?.take() ?? null
        if (arrived) {
          if (workerFrameRef.current) workerClient!.release(workerFrameRef.current)
          workerFrameRef.current = arrived
          // A show's presses on the transport, made where the music plays.
          if (workerGate) {
            for (const command of arrived.playerCommands) usePlayerTransport.getState().dispatchControls(command)
          }
        }
        if ((!workerGate || !workerClient) && workerFrameRef.current) {
          workerClient?.release(workerFrameRef.current)
          workerFrameRef.current = null
        }
        const workerFrame = workerGate && workerClient ? workerFrameRef.current : null
        const pass: PreviewPassResult & { fullPass: boolean } = workerFrame
          ? unpackWorkerFrame(workerFrame, arrived === workerFrame, selectedRoute?.id, requestedStreamOutputId, routes.length === 0)
          : {
              ...evaluatePreviewPasses({
                nodes: graphNodes, edges: graphEdges, groups, trusted, groupInputs,
                tick, elapsedTick, gridW: gW, gridH: gH, fullPass, streamOutputId: requestedStreamOutputId,
              }, selectedRoute, { selected: routeBufRef.current, stream: streamRouteBufRef.current }),
              fullPass,
            }
        const { outputs, terminalFrame, routedByOutput, sawBeat } = pass
        const publishFullPass = pass.fullPass
        // For Phone preview. A worker's answer counts once, when it arrives.
        if (!workerFrame) publishPhoneLiveOutputs(graphNodes, graphNodes, outputs)
        else if (arrived) publishPhoneLiveOutputs(graphNodes, workerClient!.answeredNodes, outputs)
        // For the first-launch showcase; see terminalFrameTap.ts. The worker
        // path has already set it.
        if (!workerFrame) terminalFrameTap.frame = terminalFrame
        // Every pass this frame has read the live beats; release them so the
        // next engine frame starts clean (see state/audio/beatLatch.ts). The
        // worker's passes read them from the snapshot sent below, so then they
        // are released when it is taken, and a beat is in exactly one.
        if (!workerFrame) consumeLiveBeats()
        // The worker's frame is shown a step after the audio it read; the
        // decoder holds its analysis that much less (audio/analysisDelay.ts).
        setPreviewPipelineMs(workerFrame ? frameStepMs.current : 0)
        // Read from the pass that just ran, so it lands on the next frame.
        const masterSpeed = masterSpeedFromOutputs(graphNodes, outputs)
        masterSpeedRef.current = masterSpeed
        const evalMs = PERF_TELEMETRY ? performance.now() - evalStart : 0
        const selectedRouted = selectedRoute
          ? routedByOutput.get(selectedRoute.id) ?? null
          : routes.length === 0 && terminalFrame ? ownFrame(terminalFrame, routeBufRef.current) : null
        let frame = selectedRouted
        if (frame) routeBufRef.current = frame
        frame = applyMasterBrightness(frame, controller.brightness)
        // An output with no Frame cable shows the same standby sweep as a graph
        // with no output, at the output's own grid size.
        if (!frame) frame = idleFrame(tick, selectedRoute?.width ?? gW, selectedRoute?.height ?? gH)

        const vuFrame = combinedVuIdRef.current
          ? outputs.get(combinedVuIdRef.current)?.vu as StereoVuFrame | undefined
          : undefined

        // Feed the live-stream send-loop the exact matrix frame the preview
        // just computed — cheap (a reference store, not a copy) since the
        // stream sends at its own throttled rate independent of this 60fps loop.
        // Publish the frame's own real shape, not gW/gH: those are floored to
        // a minimum of 2 for canvas/WebGL sizing, but a strip layout can be a
        // single row (height 1) — publishing the clamped height there made
        // the stream's width/height gate permanently disagree with the
        // receiver's correctly unclamped baked size, silently dropping every
        // frame forever (no error, fps stuck at 0) on any 1-row/1-col strip.
        publishStreamFrame(frame, frame[0]?.length ?? 0, frame.length, selectedRoute?.id)

        // Live Stream belongs to the LED output whose deploy tools flashed the
        // receiver, not whichever output happens to be selected in the preview
        // header. EvaluateGraphFull already produced every terminal, so route
        // and publish that one separately when the two selections differ.
        const streamState = currentStreamState
        const streamOutputId = streamState.streaming ? streamState.layout?.outputId : undefined
        if (streamOutputId && streamOutputId !== selectedRoute?.id) {
          const streamRoute = routes.find((route) => route.id === streamOutputId)
          if (streamRoute) {
            const streamRendered = routedByOutput.get(streamRoute.id) ?? null
            let streamFrame = streamRendered
            if (streamFrame) streamRouteBufRef.current = streamFrame
            streamFrame = applyMasterBrightness(streamFrame, controller.brightness)
            if (!streamFrame) {
              streamFrame = clearOutputFrame(streamRouteBufRef.current, streamRoute.width, streamRoute.height)
              streamRouteBufRef.current = streamFrame
            }
            publishOutputStreamFrame(streamFrame, streamRoute.width, streamRoute.height, streamRoute.id)
          }
        }

        const bw = canvasBufWRef.current, bh = canvasBufHRef.current
        const displayW = renderGridWRef.current, displayH = renderGridHRef.current
        let displayFrame = frame
        if (stageMatrixFullscreenRef.current) {
          displayFrame = resampleFullscreenFrame(
            frame,
            displayW,
            displayH,
            fullscreenFrameRef.current,
          )
          if (displayFrame !== frame) fullscreenFrameRef.current = displayFrame
        }
        const drawStart = PERF_TELEMETRY ? performance.now() : 0
        // Nothing shows the matrix canvas while the panel is hidden — skip the
        // draw (evaluation still ran above so node previews stay live).
        const shape = activeShapeRef.current
        if (visible && shape && canvas && ctx) {
          if (canvas.width !== bw || canvas.height !== bh) {
            canvas.width = bw; canvas.height = bh
          }
          renderShapeFrame(ctx, displayFrame, shape, px)
        } else if (visible && useWebGL && glRef.current) {
          glRef.current.render(displayFrame, displayW, displayH, px, previewStyleRef.current)
        } else if (visible && canvas && ctx) {
          if (canvas.width !== bw || canvas.height !== bh) {
            canvas.width = bw; canvas.height = bh
          }
          renderPreviewFrame(ctx, displayFrame, px, previewStyleRef.current)
        }
        if (visible && combinedVuIdRef.current && !stageMatrixFullscreenRef.current) {
          drawStereoVuRail(leftVuCanvasRef.current, vuFrame?.left ?? [])
          drawStereoVuRail(rightVuCanvasRef.current, vuFrame?.right ?? [])
        }
        const drawMs = PERF_TELEMETRY ? performance.now() - drawStart : 0

        // Sample the matrix itself for an Ambilight-style spill. Updating CSS
        // variables directly at 10 fps avoids making the full preview React
        // tree re-render just to animate decorative light.
        if (visible && !stageMatrixFullscreenRef.current && uiEffectsEnabledRef.current && frameCount.current % 6 === 0 && canvasWrapRef.current) {
          const ambient = frameAmbient(displayFrame)
          const wrap = canvasWrapRef.current
          wrap.style.setProperty('--ambient-nw', ambient.colors[0])
          wrap.style.setProperty('--ambient-ne', ambient.colors[1])
          wrap.style.setProperty('--ambient-sw', ambient.colors[2])
          wrap.style.setProperty('--ambient-se', ambient.colors[3])
          wrap.style.setProperty('--ambient-opacity', String(Math.min(0.78, 0.08 + ambient.energy * 0.7)))
          // A percentage inset resolves independently per axis against the
          // frame's own box (top/bottom against height, left/right against
          // width), so a strip layout's short axis gets almost no spill room
          // and the glow reads as a hard rectangle instead of a soft bloom.
          // Base the spread on the frame's larger side in px so both axes
          // get the same absolute falloff room regardless of aspect ratio.
          wrap.style.setProperty('--ambient-spread', `${Math.max(16, Math.max(bw, bh) * 0.14)}px`)
        }

        // Beat pulses last one evaluation frame, so publish them immediately;
        // otherwise keep React/store work to ~8 fps while the matrix stays at 60.
        const hasBeat = sawBeat
        const publishStart = PERF_TELEMETRY ? performance.now() : 0
        const publishedGeneralPreview = publishFullPass || (previewsOn && hasBeat)
        if (publishedGeneralPreview) {
          if (!publishFullPass) {
            // A beat fired on a hot-only frame: carry the previous auxiliary
            // outputs forward so their previews don't blank until the next
            // full pass repopulates them.
            for (const [id, ports] of usePreviewStore.getState().outputs) {
              if (!outputs.has(id)) outputs.set(id, ports)
            }
          }
          // Output-node and hardware-bay previews consume the physical routed
          // frame, not the evaluator's shared composition frame. Publishing it
          // beside the raw terminal value keeps fit/crop, form changes and ring
          // sampling identical to the main preview. Master brightness is *not*
          // baked in here — HardwareLedPreview applies it on paint, so an
          // output and the node feeding it dim by the same value.
          for (const route of routes) {
            const source = routedByOutput.get(route.id)
            if (source === undefined) {
              const previous = usePreviewStore.getState().outputs.get(route.id)
              if (previous) outputs.set(route.id, previous)
              continue
            }
            const ports = outputs.get(route.id) ?? {}
            outputs.set(route.id, {
              ...ports,
              frame: source,
              previewFrame: source,
            })
          }
          usePreviewStore.getState().setOutputs(outputs, controller.brightness)
          lastPreviewPublish.current = now
        }
        if (vuPass) {
          const vu = outputs.get(vuMeterIdRef.current)?.vu as StereoVuFrame | undefined
          if (vu) {
            // A general publish above already carried this exact hot frame.
            // Otherwise update only the meter, avoiding a 30 fps rebuild of
            // every node preview and signal visual in previewStore.
            if (!publishedGeneralPreview) usePreviewStore.getState().setStereoVu(vuMeterIdRef.current, vu)
            lastVuPreviewPublish.current = now
          }
        }
        // Phase timings and the context object are dev-HUD-only; in production
        // recordPerfFrame is a no-op, so skip building its payload entirely.
        if (PERF_TELEMETRY) {
          const publishMs = performance.now() - publishStart
          const frameMs = performance.now() - frameStart
          recordPerfFrame({
            now,
            gapMs,
            frameMs,
            evalMs,
            drawMs,
            publishMs,
            context: {
              nodes: graphNodes.length,
              edges: graphEdges.length,
              groups: Object.keys(groups).length,
              outputs: outputs.size,
              gridW: gW,
              gridH: gH,
              canvasW: bw,
              canvasH: bh,
              renderer: useWebGL ? 'webgl' : '2d',
              previewStyle: previewStyleRef.current,
              stageMode: stageModeRef.current,
              preview3d: preview3dRef.current,
              micActive: micActiveRef.current,
              audioReactive: audioVisualizerLiveRef.current,
              hidden: document.visibilityState === 'hidden',
              hasSignal: hasFrameSignalRef.current,
            },
          })
        }

        // Ask the worker for the next step's frame, at the time it will be
        // shown, once this frame has published (so a full pass is asked for
        // on the same schedule as here).
        if (workerGate && workerClient?.idle) {
          const nextNow = step + (visible ? frameStepMs.current : hiddenStep)
          workerClient.post({
            nodes: graphNodes, edges: graphEdges, groups, groupIds: workerGate.groupIds, trusted,
            tick: tick + (nextNow - now) * masterSpeed / STEP,
            elapsedTick: (nextNow - elapsedStartTime.current) / STEP,
            gridW: gW, gridH: gH,
            fullPass: previewsOn && nextNow - lastPreviewPublish.current >= PREVIEW_PUBLISH_INTERVAL_MS,
            selectedRouteId: activeOutputIdRef.current,
            streamOutputId: requestedStreamOutputId,
            live: snapshotLiveState(),
            openGroupAudioKind: openGroupKind,
            deviceEntryResets: deviceEntryResets(),
          })
          // The request carries this frame's beats and presses, so they are let go here.
          if (workerFrame) {
            consumeLiveBeats()
            releaseWebRemotePresses()
          }
        }

        // The worker answers a pass that threw with its message and no frame.
        const workerError = workerGate && workerClient ? workerClient.error : null
        if (frameErrorRef.current !== workerError) {
          frameErrorRef.current = workerError
          setFrameError(workerError)
        }

        frameCount.current++
        if (now - lastFpsTime.current >= 1000) {
          const count = frameCount.current
          useUiStore.getState().setFps(count)
          if (!memorySamplePending.current && now - lastMemorySample.current >= MEMORY_SAMPLE_INTERVAL_MS) {
            memorySamplePending.current = true
            lastMemorySample.current = now
            void measurePageMemoryMb()
              .then((memoryMb) => useUiStore.getState().setMemoryMb(memoryMb))
              .finally(() => { memorySamplePending.current = false })
          }
          frameCount.current = 0
          lastFpsTime.current = now
        }
      } catch (err) {
        // A persistent bad graph can fail every animation frame. Log each
        // distinct message once (as text, so devtools does not retain Error
        // objects and stacks indefinitely) while allowing the loop to recover.
        const message = err instanceof Error ? err.message : String(err)
        if (!reportedPreviewErrors.current.has(message)) {
          if (reportedPreviewErrors.current.size >= 20) reportedPreviewErrors.current.clear()
          reportedPreviewErrors.current.add(message)
          console.error(`LED preview frame failed: ${message}`)
        }
        if (frameErrorRef.current !== message) {
          frameErrorRef.current = message
          setFrameError(message)
        }
      }

      animRef.current = requestAnimationFrame(loop)
    }

    const startRenderer = () => {
      if (disposed) return
      // A shaped output draws through Canvas 2D: its emitters sit at arbitrary
      // points, not on the shader's grid. The canvas element is keyed on the
      // shape so a context of the other kind is never asked of the same element.
      if (!canvas) {
        glRef.current = null
      } else if (shapeCanvas || canvas2d) {
        glRef.current = null
        ctx = canvas.getContext('2d')
      } else {
        try {
          glRef.current = new WebGLLEDRenderer(canvas)
          useWebGL = true
        } catch {
          glRef.current = null
          ctx = canvas.getContext('2d')
          // WebGL answered and then failed: this canvas has no 2D context left.
          if (!ctx) setCanvas2d(true)
        }
      }
      animRef.current = requestAnimationFrame(loop)
    }

    // The GPU can take a WebGL context away (sleep, a locked screen, a driver
    // reset). Draw calls on a lost context do nothing and raise nothing, so
    // the preview would stay black, and a canvas that has held a WebGL
    // context can never give a 2D one. So the canvas is replaced and drawn
    // with Canvas 2D from then on: the browser may never restore the context.
    const leaveWebGL = () => { if (!disposed) setCanvas2d(true) }
    canvas?.addEventListener('webglcontextlost', leaveWebGL)

    if (typeof window.requestIdleCallback === 'function') {
      idleId = window.requestIdleCallback(startRenderer, { timeout: 500 })
    } else {
      fallbackId = window.setTimeout(startRenderer, 0)
    }

    return () => {
      disposed = true
      canvas?.removeEventListener('webglcontextlost', leaveWebGL)
      if (idleId !== null) window.cancelIdleCallback(idleId)
      if (fallbackId !== null) window.clearTimeout(fallbackId)
      cancelAnimationFrame(animRef.current)
      glRef.current?.destroy()
      glRef.current = null
    }
  }, [shapeCanvas, canvas2d, standaloneVu])

  // Revoke every playlist object URL on unmount.
  useEffect(() => {
    return () => {
      for (const track of tracksRef.current) if (!track.demo) URL.revokeObjectURL(track.url)
    }
  }, [])

  const currentTrack = playlist[playlistIndex] ?? null
  const currentStation = radioTracks ? radioTracks[playlistIndex] ?? null : null

  // The show transport owns the audio focus — silence the local playlist the
  // moment a show preview becomes active.
  useEffect(() => {
    if (transport) playerRef.current?.pause()
  }, [transport])

  // One volume for both modes: apply the shared value to the local player.
  // Through the decoder engine, never `player.volume`, so the lights do not
  // follow the volume slider (see DecoderAudioEngine).
  useEffect(() => {
    if (playerRef.current) useDecoderAudioStore.getState().setPlayerVolume(playerRef.current, volume)
  }, [volume, currentTrack])

  const openFilePicker = () => {
    // If this element has ever been wrapped for decoder analysis its audible
    // output remains routed through that AudioContext, even after Mic is chosen.
    useDecoderAudioStore.getState().resumePlayer()
    fileInputRef.current?.click()
  }

  const clearMusic = () => {
    const player = playerRef.current
    if (player) {
      player.pause()
      player.removeAttribute('src')
      player.load()
    }
    for (const track of tracks) if (!track.demo) URL.revokeObjectURL(track.url)
    demoDismissedRef.current = true
    pendingPlayRef.current = false
    setTracks([])
    setTrackIndex(0)
    setMusicReady(false)
    setMusicPlaying(false)
    setMusicCurrentTime(0)
    setMusicDuration(0)
    setMusicError(null)
    if (fileInputRef.current) fileInputRef.current.value = ''
  }

  const onPickMusic = (event: ChangeEvent<HTMLInputElement>) => {
    useDecoderAudioStore.getState().resumePlayer()
    const files = Array.from(event.target.files ?? [])
    if (!files.length) return
    const added = files.map((file) => ({
      id: `track-${nextTrackId++}`,
      name: file.name,
      url: URL.createObjectURL(file),
    }))
    // Tags arrive after the track is already playable: reading them must not
    // hold up the press that opened the file.
    for (const [index, file] of files.entries()) {
      const id = added[index].id
      void readAudioFileTags(file).then((tags) => {
        if (!tags.title && !tags.artist && !tags.album) return
        setTracks((current) => current.map((track) => (track.id === id ? { ...track, tags } : track)))
      })
    }
    // Opening files is an explicit playback gesture: select the first newly
    // added track and let onLoadedMetadata start it as soon as it is ready.
    pendingPlayRef.current = true
    // The user's own songs replace the demo track rather than queue behind it.
    const kept = tracks.filter((track) => !track.demo)
    demoDismissedRef.current = true
    setTracks([...kept, ...added])
    setTrackIndex(kept.length)
    setMusicReady(false)
    setMusicPlaying(false)
    setMusicCurrentTime(0)
    setMusicDuration(0)
    setMusicError(null)
    // Reset so re-adding the same file fires another change event.
    event.target.value = ''
  }

  const selectTrack = (index: number, autoplay: boolean) => {
    if (index < 0 || index >= playlist.length) return
    pendingPlayRef.current = autoplay
    setPlaylistIndex(index)
    setStreamTitle('')
    setRadioWaiting(autoplay && radioTracks !== null)
    setMusicReady(false)
    setMusicPlaying(false)
    setMusicCurrentTime(0)
    setMusicDuration(0)
    setMusicError(null)
  }

  const onLoadedMetadata = () => {
    const player = playerRef.current
    if (!player) return
    useDecoderAudioStore.getState().setPlayerVolume(player, usePlayerTransport.getState().volume)
    setMusicDuration(Number.isFinite(player.duration) ? player.duration : 0)
    setMusicReady(true)
    if (pendingPlayRef.current) {
      pendingPlayRef.current = false
      player.play().catch(() => setMusicError('This audio file could not be played in the browser.'))
    }
  }

  const toggleMusicPlayback = () => {
    const player = playerRef.current
    if (!player || !currentTrack) return
    // The element, not this render's `musicPlaying`: two queued presses run
    // in one effect, and the second must see what the first did.
    if (!player.paused) {
      player.pause()
      return
    }
    setMusicError(null)
    useDecoderAudioStore.getState().resumePlayer()
    if (radioTracks) {
      radioFailuresRef.current = 0
      setRadioWaiting(true)
    }
    player.play().catch(() => setMusicError('This audio file could not be played in the browser.'))
  }

  // Stations wrap, as Next and Previous do on the board.
  const stepStation = (direction: 1 | -1, autoplay: boolean) => {
    if (!radioTracks?.length) return
    selectTrack((playlistIndex + direction + radioTracks.length) % radioTracks.length, autoplay)
  }

  // The station did not play: move on, and stop once every one has failed.
  const skipStation = (why: string) => {
    if (!radioTracks?.length) return
    radioFailuresRef.current += 1
    if (radioFailuresRef.current >= radioTracks.length) {
      radioFailuresRef.current = 0
      setRadioWaiting(false)
      pendingPlayRef.current = false
      setMusicPlaying(false)
      setMusicError(useUploadStore.getState().helper
        ? 'No station answered.'
        : 'Internet radio plays in the preview through the upload helper, which is offline.')
      return
    }
    setMusicError(`${currentTrack?.name ?? 'Station'}: ${why}, skipping it.`)
    stepStation(1, true)
  }

  // Prev restarts the current track when it's more than a moment in (or is the
  // first track); otherwise it steps back through the playlist.
  const prevTrack = () => {
    if (radioTracks) {
      stepStation(-1, musicPlaying)
      return
    }
    const player = playerRef.current
    if ((player && player.currentTime > 3) || trackIndex === 0) {
      if (player) player.currentTime = 0
      setMusicCurrentTime(0)
      return
    }
    selectTrack(trackIndex - 1, musicPlaying)
  }

  const nextTrack = () => (radioTracks ? stepStation(1, musicPlaying) : selectTrack(trackIndex + 1, musicPlaying))

  const onTrackEnded = () => {
    // A stream that ends has dropped; the next station plays, as on the board.
    if (radioTracks) {
      skipStation('the stream ended')
      return
    }
    if (trackIndex < tracks.length - 1) {
      selectTrack(trackIndex + 1, true)
      return
    }
    setMusicPlaying(false)
    setMusicCurrentTime(0)
    const player = playerRef.current
    if (player) player.currentTime = 0
  }

  const toggleMute = () => {
    if (volume > 0) {
      lastAudibleVolume.current = volume
      setVolume(0)
    } else {
      setVolume(lastAudibleVolume.current || 0.9)
    }
  }

  // ── Transport view state: show mode when a generator registered itself. ──
  const showMode = transport !== null
  // A blank graph does not need a permanently expanded spectrum, disabled
  // transport and animated wordmark. Keep one direct entry point to local
  // audio, then restore the full workbench as soon as audio/show/performance
  // context makes those controls useful.
  const expandedAudioTools = shouldExpandPreviewAudioTools({
    stageMode,
    showMode,
    audioVisualizerLive,
    hasVu: combinedVuId !== '',
    hasPlaylist: playlist.length > 0,
    hasAudioError: musicError !== null,
  })
  const durationMs = showMode ? transport.durationMs : musicDuration * 1000
  const positionMs = showMode ? Math.min(showPosMs, durationMs) : Math.min(musicCurrentTime, musicDuration) * 1000
  const isPlaying = showMode ? showPlaying : musicPlaying
  // A station opens nothing until played, so it is never "ready" beforehand.
  const canTransport = showMode || musicReady || (radioTracks !== null && radioTracks.length > 0)
  const canPrev = showMode ? true : playlist.length > 0
  const canNext = showMode ? transport.hasNext : radioTracks ? radioTracks.length > 1 : trackIndex < tracks.length - 1
  const trackLabel = showMode
    ? `♪ ${transport.title}`
    : currentStation
      ? `${currentStation.name}${streamTitle ? ` · ${streamTitle}` : ''}${radioTracks!.length > 1 ? ` · ${playlistIndex + 1}/${radioTracks!.length}` : ''}`
    : radioTracks
      ? 'Add a station on the Music Player'
    : currentTrack
      ? `${currentTrack.name}${tracks.length > 1 ? ` · ${trackIndex + 1}/${tracks.length}` : ''}`
      : 'Add local tracks, or preview a generated show'
  const progressPct = durationMs > 0 ? Math.max(0, Math.min(100, (positionMs / durationMs) * 100)) : 0

  // The shared transport's `playing` flag also gates interaction sound effects.
  // Decoder analysis is attached directly to this element above; this effect
  // only publishes its transport position and play state.
  useEffect(() => {
    if (!transport) usePlayerTransport.getState().setPos(musicCurrentTime * 1000, musicPlaying)
  }, [transport, musicCurrentTime, musicPlaying])
  // Which file is open, for a Music Player to report. Published whether or not
  // a show owns the player: the evaluator prefers the show, and clearing this
  // when one takes over would only have to be undone when it lets go.
  useEffect(() => {
    if (currentStation) {
      // As the board reports it: the station is the album, what is on air the
      // title and artist (internetRadioCpp.ts).
      const onAir = streamTitle ? splitStreamTitle(streamTitle) : { title: currentStation.name }
      usePlayerTransport.getState().setLocalTrack({ title: onAir.title, artist: onAir.artist, album: currentStation.name, durationMs: 0 })
      return
    }
    usePlayerTransport.getState().setLocalTrack(currentTrack
      ? {
        // An ID3 title replaces the filename, as it does on the device.
        title: currentTrack.tags?.title || localTrackTitle(currentTrack.name),
        durationMs: musicDuration * 1000,
        artist: currentTrack.tags?.artist,
        album: currentTrack.tags?.album,
      }
      : null)
  }, [currentTrack, currentStation, streamTitle, musicDuration])

  // What is on air, asked of the relay while a station plays.
  const stationUrl = currentStation?.stationUrl ?? ''
  useEffect(() => {
    if (!stationUrl || !musicPlaying) return
    const controller = new AbortController()
    const poll = () => {
      void fetchRadioTitle(stationUrl, controller.signal).then((title) => {
        if (!controller.signal.aborted && title) setStreamTitle(title)
      })
    }
    poll()
    const timer = window.setInterval(poll, RADIO_PREVIEW_TITLE_POLL_MS)
    return () => {
      controller.abort()
      window.clearInterval(timer)
    }
  }, [stationUrl, musicPlaying])

  // A station loads nothing until it is played (preload none: no stream is
  // opened just because the source was switched), so a station chosen while
  // one was playing is started here rather than from its metadata.
  const currentUrl = currentTrack?.url ?? ''
  useEffect(() => {
    if (!radioTracks || !currentUrl || !pendingPlayRef.current) return
    pendingPlayRef.current = false
    useDecoderAudioStore.getState().resumePlayer()
    playerRef.current?.play().catch((error: unknown) => {
      // Pressing Next again before this one started aborts it; that is not a dead station.
      if (error instanceof DOMException && error.name === 'AbortError') return
      skipStation('the station could not be played')
    })
  // Keyed on the station; skipStation reads this render's.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentUrl])

  // A station that has not started within the board's start timeout is
  // skipped. A relay that cannot reach it errors sooner (onError).
  useEffect(() => {
    if (!radioWaiting) return
    const timer = window.setTimeout(() => skipStation('no audio in time'), RADIO_PREVIEW_START_TIMEOUT_MS)
    return () => window.clearTimeout(timer)
  // skipStation reads this render's station; the wait restarts per station.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [radioWaiting, stationUrl])
  useEffect(() => () => usePlayerTransport.getState().setLocalTrack(null), [])
  // The live position, read by the evaluator each frame (playerPositionMs).
  useEffect(() => {
    usePlayerTransport.getState().setLocalClock(() => (playerRef.current?.currentTime ?? 0) * 1000)
    return () => usePlayerTransport.getState().setLocalClock(null)
  }, [])

  const onTogglePlay = () => (showMode ? transport.toggle() : toggleMusicPlayback())
  const onPrev = () => (showMode ? transport.prev() : prevTrack())
  const onNext = () => (showMode ? transport.next() : nextTrack())

  // Simulated Button/Potentiometer/Encoder nodes feed the same semantic
  // Player Controls bundle as generated firmware. Evaluation publishes a
  // serialised command only when something changes, so each button edge is
  // consumed once even though the preview renderer runs continuously.
  useEffect(() => {
    if (controlSerial === 0) return
    // Every command since the last run: React renders once for several
    // dispatches in one frame, and the latest alone dropped the others.
    for (const command of usePlayerTransport.getState().takeControls()) {
      if (command.volume != null) setVolume(command.volume)
      if (command.previous) onPrev()
      if (command.next) onNext()
      if (command.playPause) onTogglePlay()
    }
  // The serial is the event boundary; the callbacks intentionally use the
  // current transport/local-player state captured by this render.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [controlSerial])
  const onSeek = (event: ChangeEvent<HTMLInputElement>) => {
    const ms = Number(event.target.value)
    if (showMode) {
      transport.seek(ms)
      return
    }
    const player = playerRef.current
    setMusicCurrentTime(ms / 1000)
    if (player) player.currentTime = ms / 1000
  }

  return (
    <div data-surface={stageMode ? 'dark' : undefined} className={`${styles.panel} ${stageMode ? styles.panelStage : ''} ${stageFullscreen ? styles.panelStageFullscreen : ''} ${stageMatrixFullscreen ? styles.panelStageMatrixFullscreen : ''}`}>
      <div
        className={`${styles.header} ${stageMode ? styles.headerStage : ''} ${stageQuiet ? styles.stageChromeQuiet : ''}`}
        inert={stageQuiet}
      >
        {stageMode ? (
          <div className={styles.stageIdentity}>
            <span className={styles.liveDot} aria-hidden="true" />
            <span className={styles.stageTitle}>Live output</span>
            <span className={styles.stageMeta}>
              {standaloneVu
                ? combinedVuLeftCount === combinedVuRightCount
                  ? `${combinedVuCount} LEDs per side`
                  : `L ${combinedVuLeftCount} / R ${combinedVuRightCount} LEDs`
                : `${gridW}×${gridH}`} · {fps} FPS · Memory Used: {memoryMb === null ? 'Unavailable' : `${memoryMb} MiB`}
            </span>
          </div>
        ) : (
          <div className={styles.previewIdentity}>
            <span className={styles.previewTitle}>LED Output</span>
          </div>
        )}
        <div className={styles.headerRight} aria-label={stageMode ? 'Stage controls and status' : 'Preview telemetry'}>
          {/* The route picker moved to the hardware view: outputs are
              identified by looking at them there, so they are chosen there
              too rather than by name in a dropdown here. */}
          {stageMode ? (
            <>
              <span
                className={`${styles.stageStatusChip} ${stageFullscreenStatus === 'active' ? styles.stageStatusActive : ''}`}
                title={stageFullscreenStatus === 'unavailable' ? 'Fullscreen was unavailable; Stage is running in this browser window.' : undefined}
              >
                {stageFullscreenStatus === 'active' ? 'Fullscreen' : stageFullscreenStatus === 'requesting' ? 'Going fullscreen' : 'Windowed'}
              </span>
              <span
                className={`${styles.stageStatusChip} ${stageWakeLockStatus === 'active' ? styles.stageStatusActive : ''}`}
                title={stageWakeLockStatus === 'unavailable' ? 'This browser could not keep the display awake.' : undefined}
              >
                {stageWakeLockStatus === 'active'
                  ? 'Screen awake'
                  : stageWakeLockStatus === 'requesting'
                    ? 'Keeping awake'
                    : stageWakeLockStatus === 'unavailable'
                      ? 'Wake lock unavailable'
                      : 'Screen may sleep'}
              </span>
              {/* Capturing a live performance is a Stage job too. The
                  dialog portals to the document, which is what Stage's
                  fullscreen shows, so it opens here as it does docked. */}
              <button
                type="button"
                className={`${styles.stage3dBtn} ${styles.stageRecordBtn}`}
                onClick={() => setRecordOpen(true)}
                title="Record or export the preview as PNG, GIF, or WebM"
              >
                <i aria-hidden="true" /> Record
              </button>
              {/* Stage hides the menu bar, so the 3D toggle it carries is
                  repeated here: the README promises it inside Stage. */}
              <button
                type="button"
                className={`${styles.stage3dBtn} ${effectivePreview3d ? styles.stage3dBtnActive : ''}`}
                onClick={togglePreview3d}
                aria-label="Toggle 3D preview"
                aria-pressed={effectivePreview3d}
                disabled={!uiEffectsEnabled}
                title={
                  !uiEffectsEnabled
                    ? 'Disabled while UI effects are off'
                    : effectivePreview3d ? 'Switch to 2D view' : 'Switch to 3D view (drag to orbit)'
                }
              >
                {effectivePreview3d ? '3D On' : '3D Off'}
              </button>
              <button
                type="button"
                className={styles.fullscreenStageBtn}
                onClick={() => void toggleStageFullscreen()}
                aria-pressed={stageFullscreenStatus === 'active'}
                disabled={stageFullscreenStatus === 'requesting'}
                title={stageFullscreenStatus === 'active' ? 'Exit fullscreen and keep Stage open' : 'Show Stage fullscreen'}
              >
                {stageFullscreenStatus === 'requesting'
                  ? 'Going Fullscreen'
                  : stageFullscreenStatus === 'active'
                    ? 'Exit Fullscreen'
                    : stageFullscreenStatus === 'unavailable'
                      ? 'Retry Fullscreen'
                      : 'Fullscreen'}
              </button>
              <button
                type="button"
                className={styles.exitStageBtn}
                onClick={() => void exitStagePresentation()}
                title="Exit Stage (Esc or F10)"
              >
                Exit Stage <kbd>Esc</kbd>
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                className={styles.recordBtn}
                onClick={() => setRecordOpen(true)}
                title="Record or export the preview as PNG, GIF, or WebM"
              >
                <i aria-hidden="true" /> Record
              </button>
            </>
          )}
        </div>
      </div>
      <div
        ref={canvasWrapRef}
        data-surface="dark"
        className={`${styles.canvasWrap} ${effectivePreview3d ? styles.canvasWrap3d : ''}`}
        onDoubleClick={() => {
          void advanceStagePresentation()
          flashStageHint()
        }}
        onPointerEnter={flashStageHint}
      >
        <div
          className={`${styles.stageHint} ${stageHintVisible ? styles.stageHintVisible : ''}`}
          aria-hidden="true"
        >
          {stageDoubleClickHint}
        </div>
        {import.meta.env.DEV && !stageFullscreen && <DevPerformanceHud />}
        <div className={`${styles.canvasBay} ${combinedVuId ? styles.canvasBayWithVu : ''} ${standaloneVu ? styles.canvasBayVuOnly : ''}`}>
          {combinedVuId && (
            <div className={styles.vuRail} aria-label={combinedVuSwap ? 'Left rail, driven by right audio channel' : 'Left audio rail'}>
              <span>{combinedVuSwap ? 'L · R ch' : 'L'}</span>
              <canvas ref={leftVuCanvasRef} width={vuCanvasWidth} height={canvasBufH} />
            </div>
          )}
          {!standaloneVu && <div className={styles.canvasFrame}>
            {uiEffectsEnabled && (
              <div className={styles.ambilight} aria-hidden="true">
                <i /><i /><i /><i />
              </div>
            )}
            <div className={styles.canvasFrameHeader}>
              <span className={`${styles.visualizerKicker} ${styles.canvasFrameTag}`}>
                {selectedRouteSummary
                  ? [
                      ...(previewRoutes.length > 1 ? [`Route ${previewRoutes.findIndex((route) => route.id === activeOutputId) + 1}`] : []),
                      LED_OUTPUT_FORM_LABELS[selectedRouteSummary.form],
                      outputSizeLabelFor(selectedRouteSummary.form, selectedRouteSummary.width, selectedRouteSummary.height),
                    ].join(' · ')
                  : 'LED output'}
              </span>
            </div>
            <div
              className={styles.canvasStack}
              style={effectivePreview3d ? { transform: `rotateX(${rot.x}deg) rotateY(${rot.y}deg)`, cursor: drag.current ? 'grabbing' : 'grab' } : undefined}
            >
              <canvas
                key={shapeCanvas ? 'shape' : canvas2d ? 'grid-2d' : 'grid'}
                ref={canvasRef}
                width={canvasBufW}
                height={canvasBufH}
                className={`${styles.canvas} ${effectivePreviewStyle === 'standard' ? styles.canvasStandard : ''} ${isDiffusedStyle(effectivePreviewStyle) ? styles.canvasDiffusion : ''} ${isDiffusedStyle(effectivePreviewStyle) && effectivePreview3d ? styles.canvasDiffusion3d : ''} ${effectivePreviewStyle === 'crt' ? styles.canvasCrt : ''}`}
                onPointerDown={onRotateDown}
                onPointerMove={onRotateMove}
                onPointerUp={onRotateUp}
                onPointerCancel={onRotateUp}
              />
              {tileLayout && !stageMatrixFullscreen && (
                <canvas
                  ref={tileGridCanvasRef}
                  width={canvasBufW}
                  height={canvasBufH}
                  className={styles.tileGridOverlay}
                  aria-hidden="true"
                />
              )}
            </div>
          </div>}
          {combinedVuId && (
            <div className={styles.vuRail} aria-label={combinedVuSwap ? 'Right rail, driven by left audio channel' : 'Right audio rail'}>
              <span>{combinedVuSwap ? 'R · L ch' : 'R'}</span>
              <canvas ref={rightVuCanvasRef} width={vuCanvasWidth} height={canvasBufH} />
            </div>
          )}
        </div>
        {frameError && (
          <div className={styles.frameErrorHud} role="alert">
            <span>Preview stopped</span>
            <small>{frameError}</small>
          </div>
        )}
        {!frameError && !hasFrameSignal && !combinedVuId && (
          <div className={styles.standbyHud} aria-live="polite">
            <span><i aria-hidden="true" /> Signal standby</span>
            <small>Patch a frame into output</small>
          </div>
        )}
      </div>
      {/* Windowed Stage keeps this operator panel visible. Explicit fullscreen
          removes it through panelStageFullscreen so the output owns the screen. */}
      <div
        data-surface="dark"
        className={`${styles.visualizer} ${expandedAudioTools ? '' : styles.visualizerIdle} ${stageQuiet ? styles.stageChromeQuiet : ''}`}
        inert={stageQuiet}
      >
        {expandedAudioTools ? (
          <>
          {uiEffectsEnabled && <div className={styles.visualizerGrid} />}
          <div className={styles.visualizerSection}>
            <span className={styles.visualizerKicker}>Spectrum</span>
            <div className={styles.visualizerSettings}>
              <span className={styles.visualizerMeta}>
                {audioVisualizerLive ? 'Live analysis bus' : showMode ? 'Show playback feed' : 'Idle transport'}
              </span>
              {stageMode && (
                <button
                  type="button"
                  className={styles.visualizerToggle}
                  onClick={() => setSpectrumVisualizerMode(nextSpectrumVisualizerMode(spectrumVisualizerMode))}
                  aria-label={`Change spectrum visualizer. Current: ${spectrumVisualizerLabel(spectrumVisualizerMode)}`}
                  title="Show the next Stage spectrum visualizer"
                >
                  <span>{spectrumVisualizerLabel(spectrumVisualizerMode)}</span>
                  <i aria-hidden="true"><Icon name="refresh" /></i>
                </button>
              )}
            </div>
          </div>
          <PreviewSpectrum
            audioVisualizerLive={audioVisualizerLive}
            readSpectrumOverride={readPlaybackSpectrum}
            audioSourceKind={graphAudioSourceKind}
            mode={stageMode ? spectrumVisualizerMode : 'bars'}
          />
          <div className={styles.musicControls}>
            <div className={styles.transportHeader}>
              <span className={styles.visualizerKicker}>Transport</span>
              <div className={styles.transportChips}>
                <span className={styles.transportChip}>{showMode ? 'Show' : 'Local'}</span>
                <span className={styles.transportChip}>{isPlaying ? 'Running' : 'Standing by'}</span>
                <span className={styles.transportChip}>{volume === 0 ? 'Muted' : `${Math.round(volume * 100)}%`}</span>
              </div>
            </div>
            <div className={styles.musicTop}>
              <span className={styles.musicMeta} title={trackLabel}>{trackLabel}</span>
              <span className={styles.musicTime}>
                {fmtTime(positionMs / 1000)} / {fmtTime(durationMs / 1000)}
              </span>
            </div>
            <input
              className={styles.progress}
              type="range"
              min={0}
              max={Math.max(1000, durationMs)}
              step={100}
              value={positionMs}
              onChange={onSeek}
              disabled={!canTransport || durationMs <= 0}
              style={{ '--pp': `${progressPct}%` } as CSSProperties}
              aria-label={showMode ? 'Show preview position' : 'Music playback position'}
            />
            <div className={styles.controlsRow}>
              <div className={styles.controlsSide}>
                {!showMode && (
                  <>
                    <button
                      type="button"
                      className={styles.iconBtn}
                      onClick={openFilePicker}
                      title="Add tracks"
                      aria-label="Add tracks"
                    >
                      <IconAdd />
                    </button>
                    <button
                      type="button"
                      className={styles.iconBtn}
                      onClick={clearMusic}
                      disabled={!tracks.length}
                      title="Clear playlist"
                      aria-label="Clear playlist"
                    >
                      <IconClear />
                    </button>
                  </>
                )}
              </div>
              <div className={styles.controlsCenter}>
                <button
                  type="button"
                  className={styles.iconBtn}
                  onClick={onPrev}
                  disabled={!canTransport || !canPrev}
                  title="Previous"
                  aria-label="Previous track"
                >
                  <IconPrev />
                </button>
                <button
                  type="button"
                  className={styles.playIconBtn}
                  onClick={onTogglePlay}
                  disabled={!canTransport}
                  title={isPlaying ? 'Pause' : 'Play'}
                  aria-label={isPlaying ? 'Pause' : 'Play'}
                >
                  {isPlaying ? <IconPause size={18} /> : <IconPlay size={18} />}
                </button>
                <button
                  type="button"
                  className={styles.iconBtn}
                  onClick={onNext}
                  disabled={!canTransport || !canNext}
                  title="Next"
                  aria-label="Next track"
                >
                  <IconNext />
                </button>
              </div>
              <div className={`${styles.controlsSide} ${styles.volWrap}`}>
                <button
                  type="button"
                  className={styles.iconBtn}
                  onClick={toggleMute}
                  title={volume === 0 ? 'Unmute' : 'Mute'}
                  aria-label={volume === 0 ? 'Unmute' : 'Mute'}
                >
                  {volume === 0 ? <IconVolumeMuted /> : <IconVolume />}
                </button>
                <EditableRange
                  className={styles.vol}
                  min={0}
                  max={1}
                  step={0.01}
                  value={volume}
                  onChange={setVolume}
                  style={{ '--pp': `${volume * 100}%` } as CSSProperties}
                  ariaLabel="Volume"
                />
              </div>
            </div>
            {musicError && !showMode && <p className={styles.musicError} role="alert">{musicError}</p>}
          </div>
          {stageMode && stagePatternName && (
            <div className={`${styles.stagePatternBrand} ${stageQuiet ? styles.stageChromeQuiet : ''}`}>
              <strong className={styles.stagePatternName} title={stagePatternName}>{stagePatternName}</strong>
            </div>
          )}
          </>
        ) : (
          <div className={styles.idleAudioTools}>
            <div className={styles.idleAudioCopy}>
              <span>Audio tools</span>
              <small>Add a track when you want to audition this patch.</small>
            </div>
            <button
              type="button"
              className={styles.idleAddTrack}
              onClick={openFilePicker}
              title="Add tracks"
            >
              <IconAdd />
              <span>Add track</span>
            </button>
          </div>
        )}
        </div>
      <input
        ref={fileInputRef}
        type="file"
        accept="audio/*"
        multiple
        className={styles.fileInput}
        onChange={onPickMusic}
      />
      {recordOpen && <RecordPopup onClose={() => setRecordOpen(false)} />}
      <audio
        ref={playerRef}
        src={currentTrack?.url ?? undefined}
        // The relay answers with CORS, which Web Audio needs to analyse a
        // station; a local track is a same-origin blob either way.
        crossOrigin={radioTracks ? 'anonymous' : undefined}
        preload={radioTracks ? 'none' : 'metadata'}
        onLoadedMetadata={onLoadedMetadata}
        onTimeUpdate={() => setMusicCurrentTime(playerRef.current?.currentTime ?? 0)}
        onPlay={() => setMusicPlaying(true)}
        onPlaying={() => {
          if (!radioTracks) return
          radioFailuresRef.current = 0
          setRadioWaiting(false)
          setMusicError(null)
        }}
        onPause={() => setMusicPlaying(false)}
        onEnded={onTrackEnded}
        onError={() => (radioTracks
          ? skipStation('the station did not answer')
          : setMusicError('This audio file could not be decoded in the browser.'))}
      />
    </div>
  )
}
