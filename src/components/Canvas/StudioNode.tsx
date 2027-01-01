import { lazy, memo, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Handle, Position, useUpdateNodeInternals } from '@xyflow/react'
import type { NodeProps, Node } from '@xyflow/react'
import { boardPartitionOf, GROUP_INPUT_ROLES, groupPortWiredOutside, hasDerivedDisplayPorts, isGroupInputRole, ROOT_GRAPH_ID, rootGraphEdges, rootGraphNodes, useGraphStore, webRemotePage } from '../../state/graphStore'
import { orderPorts } from '../../utils/portOrder'
import { compositionDims } from '../../state/output/outputRouting'
import { ErrorBoundary } from '../Layout/ErrorBoundary'
import type { StudioEdge, StudioNode as StudioNodeT, StudioNodeData } from '../../state/graphStore'
import { useUiStore, type ConnectionDragHint } from '../../state/uiStore'
import { EXPERIMENTAL_LABEL, isExperimentalPropertyOption } from '../../utils/experimentalFeatures'
import { NODE_LIBRARY, NODE_DESCRIPTIONS, CATEGORY_ACCENT_VAR, portColor, propertyMetaFor, propertyOptions, selectOptionLabel, propertyDescription, propertyLabel, hasClampableInputs, bypassPort, nodeDisplayLabel, isPropertyEnabled, libraryDefaults, propertyGroupsFor, supportsScalarExpression, isGpioPinProperty, gpioRequirementForProperty, wireDropRefusal, FLOAT_TO_BOOL_THRESHOLD } from '../../state/nodeLibrary'
import { isPinnableProperty } from '../../state/player/performanceDeck'
import { useUploadStore, boardGpioInfo } from '../../state/upload/uploadStore'
import { evaluateScalarExpression, SCALAR_EXPRESSION_HELP } from '../../nodes/shared/scalarExpression'
import { CUSTOM_FONT_ID } from '../../nodes/shared/customFont'
import { nodeFormulaError, scalarFormulaError } from '../../nodes/shared/formulaLang'
import { signalScopeSamples } from '../../nodes/signal/scope'
import { formatScheduleTime, parseScheduleTime } from '../../nodes/signal/schedule'
import WaveScope from './WaveScope'
import NodePreview, { type PreviewKind } from './NodePreview'
import HardwareLedPreview from '../Hardware/HardwareLedPreview'
import BoardPinPicker from '../Hardware/BoardPinPicker'
import ClampedNumberInput from './ClampedNumberInput'
import { LED_CELL_FILL } from '../Hardware/ledPreviewGeometry'
import {
  corkscrewDiameterMm,
  corkscrewDirection,
  corkscrewHeightMm,
  corkscrewStartAngle,
  corkscrewTurns,
  isLinearForm,
  outputForm,
  outputGridDims,
  ringDirection,
  ringStartAngle,
} from '../../state/output/ledOutputForm'
import { stringPositions } from '../../state/output/stringPositions'
import { partRenderForNodeType } from '../../build/parts/partRenders'
import { usePartCatalogueVersion } from '../../build/parts/usePartCatalogueVersion'
import MatrixSizePopup from './MatrixSizePopup'
import LedPartPicker from './LedPartPicker'
import { ledCountBounds, ledCountEditable, ledProductOf, ledPropertyLocked } from '../../state/output/ledProduct'
import BeatDetectBody from './bodies/BeatDetectBody'
import FFTAnalyzerBody from './bodies/FFTAnalyzerBody'
import AudioCapabilityBody from './bodies/AudioCapabilityBody'
import HardwareInputBody from './bodies/HardwareInputBody'
import ButtonBankBody from './bodies/ButtonBankBody'
import WebRemoteBody from './bodies/WebRemoteBody'
import HomeAssistantBody from './bodies/HomeAssistantBody'
import RunsOnBoardPicker from './bodies/RunsOnBoardPicker'
import IRRemoteBody from './bodies/IRRemoteBody'
import PlayerControlsBody from './bodies/PlayerControlsBody'
import MidiInputBody from './bodies/MidiInputBody'
import DmxInputBody from './bodies/DmxInputBody'
import DmxFixtureBody from './bodies/DmxFixtureBody'
import DdpInputBody from './bodies/DdpInputBody'
import RtcInputBody from './bodies/RtcInputBody'
import LedMatchNote from './bodies/LedMatchNote'
import { hasDebugProfile } from '../../state/debug/debugProfiles'
import { DEBUG_DATA_TYPE, DEBUG_NODE_TYPE, DEBUG_SOURCE_HANDLE } from '../../state/debug/debugNode'
import { capabilityLabel, pinSupports, pinWarningForCapability } from '../../build/boards/boardGpio'
import { buttonBankOutputs } from '../../state/player/buttonBank'
import { phoneWireRefusal } from '../../state/displays/phoneLive'
import { normalizeWebRemoteControls, webRemoteOutputs } from '../../state/peripherals/webRemote'
import { drawnWebRemoteRows, webRemoteSocketPorts } from '../../state/peripherals/webRemoteRows'
import { drawnOutputs, foldedOutputCount } from '../../state/outputFolding'
import { midiChannel, midiUsesUart } from '../../state/peripherals/midiSource'
import { keepsSavedPorts, partDerivedInputs, partDerivedOutputs } from '../../build/parts/partPorts'
import { isPartPinRef } from '../../build/parts/partReferences'
import { usePreviewStore } from '../../state/previewStore'
import { isNodeSavedDefault, useNodeDefaults } from '../../state/nodeDefaults'
import {
  micSupportedForBoardProfile,
  MIC_NO_BOARD_MESSAGE,
  micUnsupportedMessage,
} from '../../build/pins/micPinDefaults'
import { selectedPhysicalBoardProfile } from '../../build/boards/boardProfiles'
import { boardIdOf, isBoardAttachedNodeType } from '../../build/boardPartition'
import { isNetworkEndpointNodeType } from '../../build/boardLinks'
import { boardOrdinalLabel, useBoardNodes } from '../Hardware/boardSelection'
import { boardPinTable } from '../../build/boards/boardPinPolicy'
import { usePerformanceBakeStore } from '../../state/player/performanceBakeStore'
import { getCodeError } from '../../state/graphEvaluator'
import { useMusicStore } from '../../state/player/musicStore'
import { signalPathFor } from '../../utils/signalPath'
import { stopWheelWhileFocused } from './wheelBehavior'
import EditableRange from '../EditableRange/EditableRange'
import { customPaletteStops16, hexToRgb as customHexToRgb, normalizeCustomPalette, rgbToHex } from '../../state/palettes/customPalette'
import { polineStops16, hexToRgb as polineHexToRgb } from '../../state/palettes/polinePalette'
import type { Palette } from '../../state/palettes/ledColor'
import { DISPLAY_SOURCE_NODE_TYPES, type DisplaySignalKind } from '../../state/displays/displaySignal'
import { CUSTOM_DESIGN_LAYOUT,
  asTransportDisplayLayout,
  transportLayoutChoicesForKind,
  transportLayoutForKind,
} from '../../state/displays/transportDisplay'
import styles from './StudioNode.module.css'
import { Icon } from '../icons/Icon'
import {
  CATEGORY_TAG, HARDWARE_INPUT_WIDGET_TYPES, NODE_WIDTH_OVERRIDES, PREVIEW_NOTES,
  editableProperties, hasRgbProperties, rgbSwatches, type RgbSwatch,
} from './studioNodeChrome'
import { portHandleStyle } from './nodeHandleStyle'
import {
  controllableInputsFor, exposableInputsFor, exposedNodeInputs, inputsShownBySettings, labelledForPart, propertyInputsFor,
} from '../../state/propertyInputs'
import { TOUCH_CONTROL_ADD_HANDLE } from '../../state/displays/displayRegistry'
import { isControlDriverPort, touchControlPlan, writeControlDriverValue } from '../../state/player/wireFirstControls'
import PropertyInputMenu from './PropertyInputMenu'
import SegmentNetworkEditor from './SegmentNetworkEditor'
import type { FloatingAnchor } from '../Hardware/FloatingMenu'
import { formatSignalRange, isNormalizedOutput, signalRangeMismatch } from '../../nodes/shared/signalRange'
import { effectiveDataRateMhz } from '../../build/ledDrivers'
import { ledOutputSupplyVolts } from '../../build/controllerSettings'
import { mirrorGlows } from '../../nodes/composite/mirror'
import { nodeBodyLoadEnded, nodeBodyLoadStarted } from '../../utils/nodeBodyLoading'

/** A lazy body's stand-in while its code loads; counted so layout can wait for it (utils/nodeBodyLoading.ts). */
function BodyLoading() {
  useEffect(() => {
    nodeBodyLoadStarted()
    return nodeBodyLoadEnded
  }, [])
  return null
}

const MusicLibraryNodeBody = lazy(() => import('./bodies/MusicLibraryNodeBody'))
const PerformanceGeneratorBody = lazy(() => import('./bodies/PerformanceGeneratorBody'))
const PatternCollectionBody = lazy(() => import('./bodies/PatternCollectionBody'))
const SequenceBody = lazy(() => import('./bodies/SequenceBody'))
const RadioStationsBody = lazy(() => import('./bodies/RadioStationsBody'))
const TransitionSetBody = lazy(() => import('./bodies/TransitionSetBody'))
const PaletteBankBody = lazy(() => import('./bodies/PaletteBankBody'))
const TransitionPickerBody = lazy(() => import('./bodies/TransitionPickerBody').then((m) => ({ default: m.TransitionBody })))
const CustomPaletteEditorBody = lazy(() => import('./bodies/PaletteEditorBody').then((m) => ({ default: m.CustomPaletteEditorBody })))
const PolineEditorBody = lazy(() => import('./bodies/PaletteEditorBody').then((m) => ({ default: m.PolineEditorBody })))
const ImageNodeBody = lazy(() => import('./bodies/ImageNodeBody'))
const TextFontNodeBody = lazy(() => import('./bodies/TextFontNodeBody'))
const SdVideoNodeBody = lazy(() => import('./bodies/SdVideoNodeBody'))
const BoardNodeBody = lazy(() => import('./bodies/BoardNodeBody'))
const Wireframe3DNodeBody = lazy(() => import('./bodies/Wireframe3DNodeBody'))
const TransportDisplayNodeBody = lazy(() => import('./bodies/TransportDisplayNodeBody'))
const InfoDisplayNodeBody = lazy(() => import('./bodies/InfoDisplayNodeBody'))
const SegmentDisplayNodeBody = lazy(() => import('./bodies/SegmentDisplayNodeBody'))
const PowerSwitchNodeBody = lazy(() => import('./bodies/PowerSwitchNodeBody'))
const StereoVuMeterNodeBody = lazy(() => import('./bodies/StereoVuMeterNodeBody'))
const TouchCalibrationBody = lazy(() => import('./bodies/TouchCalibrationBody'))
const DebugNodeBody = lazy(() => import('./bodies/DebugNodeBody'))

type PortDef = { id: string; label: string; dataType: string; carriedByControls?: boolean }
type ConnectionTargetHint = {
  kind: 'compatible' | 'range' | 'blocked'
  title: string
  aria: string
}

const PROP_GROUPS_STORAGE_PREFIX = 'design-studio-for-fastled.propGroupsOpen.'

// Stable empty reference so the pinned-keys selector doesn't return a fresh
// Map() (and force an extra re-render) for the common case of an unpinned node.
const EMPTY_PIN_MAP = new Map<string, string>()

// Shows the latest compile/runtime error from a Code node's preview evaluation.
function CodeError({ nodeId }: { nodeId: string }) {
  const [err, setErr] = useState(() => getCodeError(nodeId))
  useEffect(() => {
    setErr(getCodeError(nodeId))
    return usePreviewStore.subscribe(() => {
      const next = getCodeError(nodeId)
      setErr((current) => (current === next ? current : next))
    })
  }, [nodeId])
  if (!err) return null
  return <div className={styles.codeErr} title={err}><Icon name="warning" size={12} /> {err}</div>
}

// MatrixOutput's size dropdown offers these square presets, plus "Custom"
// which opens MatrixSizePopup for an arbitrary width/height.
const MATRIX_SIZE_PRESETS = [16, 32, 64]

function toHex(r: number, g: number, b: number) {
  return '#' + [r, g, b].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')
}
function hexToRgb(hex: string) {
  const n = parseInt(hex.slice(1), 16)
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 }
}
function isHexColor(v: unknown): v is string {
  return typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v)
}

type RGB = { r: number; g: number; b: number }
function isRGB(v: unknown): v is RGB {
  return typeof v === 'object' && v !== null && 'r' in v && 'g' in v && 'b' in v
}
// Trim a live float to a readable precision for display in a disabled editor.
function showNum(n: number) {
  return Math.round(n * 1000) / 1000
}

function applyNodeSignal(
  aura: HTMLSpanElement | null,
  meter: HTMLSpanElement | null,
  signal: { emissive: string; energy: number } | undefined
) {
  const energy = String(signal?.energy ?? 0)
  aura?.style.setProperty('--signal-emissive', signal?.emissive ?? 'rgb(0 0 0)')
  aura?.style.setProperty('--signal-energy', energy)
  meter?.style.setProperty('--signal-energy', energy)
}

const PORT_STEP: Record<string, number> = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }

/**
 * Keyboard for a port handle. Each node's ports are one Tab stop (its first
 * port carries `tabIndex={0}`, every other `-1`), so Tab still walks a node's
 * properties rather than every socket. From a focused port the arrow keys step
 * through the node's ports in DOM order, property sockets included, and
 * Home/End jump to the ends; Enter or Space starts or finishes a connection.
 * The arrows stop here so React Flow does not also nudge the node.
 */
function activateHandleFromKeyboard(event: React.KeyboardEvent<HTMLDivElement>) {
  if (event.key === 'Enter' || event.key === ' ') {
    event.preventDefault()
    event.stopPropagation()
    event.currentTarget.click()
    return
  }
  const step = PORT_STEP[event.key]
  if (step === undefined && event.key !== 'Home' && event.key !== 'End') return
  const node = event.currentTarget.closest('.react-flow__node')
  if (!node) return
  const ports = Array.from(node.querySelectorAll<HTMLElement>('.react-flow__handle[role="button"]'))
  const index = ports.indexOf(event.currentTarget)
  if (index < 0) return
  event.preventDefault()
  event.stopPropagation()
  const next = event.key === 'Home' ? 0
    : event.key === 'End' ? ports.length - 1
      : (index + (step ?? 0) + ports.length) % ports.length
  ports[next].focus()
}

function connectionTargetHint(
  targetNodeType: string,
  targetPort: { id: string; dataType: string },
  drag: ConnectionDragHint | null,
  target?: { properties: Record<string, unknown>; driven: boolean; wiredInputs: ReadonlySet<string> },
): ConnectionTargetHint | null {
  if (!drag) return null
  // A Touch node's trailing socket creates the control it lands on, so it is
  // judged by what the property can take rather than by port compatibility —
  // its own type deliberately matches nothing. Asking here rather than only on
  // drop means the reason shows while the noodle is still in the air.
  if (drag.sourcePortId === TOUCH_CONTROL_ADD_HANDLE) {
    const plan = touchControlPlan(
      targetNodeType, targetPort.id, target?.properties ?? {},
      // A Web Remote replaces the wire on a driven row, as every other source does.
      drag.sourceNodeType === 'WebRemoteInput' ? false : target?.driven ?? false,
      target?.wiredInputs)
    // The shortcut is named only where it would do something. It is offered
    // on the row rather than announced afterwards for the same reason the
    // refusal is: while the noodle is in the air is when it can still change
    // what you do with it.
    const place = drag.canPlaceOnVisibleScreen
      ? ' Hold Ctrl/Cmd to place it on the screen you are watching.'
      : ''
    // A Web Remote's control goes on its phone page, which has no placement.
    const where = drag.sourceNodeType === 'WebRemoteInput' ? ' on the phone remote' : ''
    return plan.ok
      ? {
          kind: 'compatible',
          title: `Creates a ${plan.spec.type} for ${plan.spec.label}${where}.${place}`,
          aria: `Creates a ${plan.spec.type} control for ${plan.spec.label}${where}.${place}`,
        }
      : { kind: 'blocked', title: plan.refusal.message, aria: plan.refusal.message }
  }
  const refusal = wireDropRefusal(drag.sourceDataType, targetNodeType, targetPort)
  if (refusal) {
    return { kind: 'blocked', title: refusal, aria: refusal }
  }
  const sourceRange = drag.sourceRange ?? (isNormalizedOutput(drag.sourceNodeType, drag.sourcePortId)
    ? { min: 0, max: 1 }
    : null)
  const range = sourceRange ? signalRangeMismatch(targetNodeType, targetPort.id, sourceRange) : null
  if (range) {
    const span = formatSignalRange(range)
    const sourceSpan = formatSignalRange(sourceRange!)
    return {
      kind: 'range',
      title: `Compatible type, but this ${sourceSpan} source differs from ${span}. Use Map Range for full control.`,
      aria: `Compatible, with range warning. Use Map Range for the ${span} target range.`,
    }
  }
  if (drag.sourceDataType !== targetPort.dataType) {
    const reading = targetPort.dataType === 'bool'
      ? `Fires as the number rises past ${FLOAT_TO_BOOL_THRESHOLD}.`
      : 'Reads on as 1 and off as 0.'
    return { kind: 'compatible', title: reading, aria: `Compatible. ${reading}` }
  }
  return {
    kind: 'compatible',
    title: `Compatible ${targetPort.dataType} target.`,
    aria: `Compatible ${targetPort.dataType} target.`,
  }
}

function connectionHintClass(hint: ConnectionTargetHint | null): string {
  if (!hint) return ''
  if (hint.kind === 'blocked') return styles.connectionBlocked
  if (hint.kind === 'range') return styles.connectionNeedsAdapter
  return styles.connectionCompatible
}

function SliderProperty({
  label,
  value,
  min,
  max,
  step,
  scale,
  disabled,
  onChange,
}: {
  label: string
  value: number
  min: number
  max: number
  step: number
  scale?: 'log'
  disabled: boolean
  onChange: (value: number) => void
}) {
  return (
    <EditableRange
      className={`nodrag nowheel ${styles.propRange}`}
      wrapClassName={styles.sliderWrap}
      valueClassName={styles.propVal}
      renderValue={showNum}
      value={value}
      min={min}
      max={max}
      step={step}
      scale={scale}
      disabled={disabled}
      ariaLabel={`${label} value`}
      onChange={onChange}
    />
  )
}

interface LivePropertyControlsProps {
  nodeId: string
  nodeType: string
  nodeLabel: string
  rawProps: Record<string, unknown>
  props: Record<string, unknown>
  sourceMap: Map<string, { srcId: string; srcPort: string }>
  exposedInputIds: readonly string[]
  uiEffectsEnabled: boolean
  locked: boolean
  editable: [string, unknown][]
  /** The colour swatches standing in for r/g/b (and rA…bB) triples. */
  swatches: readonly RgbSwatch[]
  isGroupInput: boolean
  showClamp: boolean
  showBypass: boolean
  showSetDefault: boolean
  isCustomDefault: boolean
  updateNodeProperty: (id: string, key: string, value: unknown) => void
  updateNodeProperties: (id: string, updates: Record<string, unknown>) => void
  setGroupInputRole: (nodeId: string, role: string) => void
  /** A GroupInput whose Group port is wired outside: its role is locked. */
  groupPortWired: boolean
  /** propertyKey -> pin id, for properties of this node currently pinned to
   *  the Performance Deck. */
  pinnedKeys: Map<string, string>
  pinProperty: (nodeId: string, propertyKey: string) => void
  unpinProperty: (pinId: string) => void
}

/** A field holding a number or an expression. The text stays as typed while it
 *  still means the stored value: "0." stores 0, and redrawing that as "0"
 *  would drop the point before the next digit. */
function ExpressionInput({ ariaLabel, invalid, disabled, stored, shown, onWrite }: {
  ariaLabel: string
  invalid: boolean
  disabled: boolean
  stored: unknown
  /** The wired value, shown in place of the stored one. */
  shown?: string
  onWrite: (value: number | string) => void
}) {
  const [draft, setDraft] = useState<string | null>(null)
  const parse = (raw: string) => {
    const n = Number(raw)
    return raw.trim() !== '' && Number.isFinite(n) ? n : raw
  }
  return (
    <input
      className={`nodrag ${styles.propInput}`}
      type="text"
      inputMode="decimal"
      aria-label={ariaLabel}
      aria-invalid={invalid ? 'true' : undefined}
      disabled={disabled}
      value={shown ?? (draft !== null && Object.is(parse(draft), stored) ? draft : String(stored))}
      onWheelCapture={stopWheelWhileFocused}
      onChange={(e) => {
        setDraft(e.target.value)
        onWrite(parse(e.target.value))
      }}
      onBlur={() => setDraft(null)}
    />
  )
}

/** A plain number field. While the text is not a number (empty, a lone "-") the
 *  browser reports '', so the stored value is kept rather than written as 0. */
function NumberInput({ ariaLabel, disabled, stored, shown, onWrite }: {
  ariaLabel: string
  disabled: boolean
  stored: number
  /** The wired value, shown in place of the stored one. */
  shown?: number
  onWrite: (value: number) => void
}) {
  const [draft, setDraft] = useState<string | null>(null)
  return (
    <input
      className={`nodrag ${styles.propInput}`}
      type="number"
      step="any"
      disabled={disabled}
      value={shown ?? (draft !== null && (draft === '' || Number(draft) === stored) ? draft : stored)}
      aria-label={ariaLabel}
      onWheelCapture={stopWheelWhileFocused}
      onChange={(e) => {
        setDraft(e.target.value)
        const n = Number(e.target.value)
        if (e.target.value !== '' && Number.isFinite(n)) onWrite(n)
      }}
      onBlur={() => setDraft(null)}
    />
  )
}

const LivePropertyControls = memo(function LivePropertyControls({
  nodeId,
  nodeType,
  nodeLabel,
  rawProps,
  props,
  sourceMap,
  exposedInputIds,
  uiEffectsEnabled,
  locked,
  editable,
  swatches,
  isGroupInput,
  showClamp,
  showBypass,
  showSetDefault,
  isCustomDefault,
  updateNodeProperty,
  updateNodeProperties,
  setGroupInputRole,
  groupPortWired,
  pinnedKeys,
  pinProperty,
  unpinProperty,
}: LivePropertyControlsProps) {
  // Named as this node's own ports are: a Mosfetti's Level B, not the registry's Level 2.
  const partId = props.partId
  const propertyInputs = useMemo(() => labelledForPart(nodeType, partId, propertyInputsFor(nodeType)), [nodeType, partId])
  const exposableInputs = useMemo(() => labelledForPart(nodeType, partId, exposableInputsFor(nodeType)), [nodeType, partId])
  const connectionDrag = useUiStore((s) => s.connectionDrag)
  const setNodeInputExposed = useGraphStore((s) => s.setNodeInputExposed)
  const disconnectInput = useGraphStore((s) => s.disconnectInput)
  const focusNode = useGraphStore((s) => s.selectNode)
  const revealGraphNodes = useUiStore((s) => s.revealGraphNodes)
  const flashNode = useUiStore((s) => s.flashNode)
  const [inputMenu, setInputMenu] = useState<{ anchor: FloatingAnchor; propertyKey?: string } | null>(null)
  // The segment network's layout editor (docs/design/pattern-nodes.md#segment-networks-and-millimetre-string-positions).
  const [networkEditorOpen, setNetworkEditorOpen] = useState(false)
  const closeInputMenu = useCallback(() => setInputMenu(null), [])
  const updateNodeInternals = useUpdateNodeInternals()
  const propertyAreaRef = useRef<HTMLDivElement>(null)
  // Property groups and previews can move row sockets without changing IDs.
  useEffect(() => {
    if (exposableInputs.length === 0 || typeof ResizeObserver === 'undefined') return
    const area = propertyAreaRef.current
    if (!area) return
    const observer = new ResizeObserver(() => updateNodeInternals(nodeId))
    observer.observe(area)
    return () => observer.disconnect()
  }, [nodeId, exposableInputs, updateNodeInternals])
  // Non-hardware nodes with generated pins (currently DMX) retain the shared
  // picker here until they gain a physical part in the hardware workbench.
  const selectedFqbn = useUploadStore((s) => s.selectedFqbn)
  const pinBoard = useGraphStore((s) => selectedPhysicalBoardProfile(rootGraphNodes(s)))
  const boardGpio = pinBoard ? boardPinTable(pinBoard, selectedFqbn) : boardGpioInfo(selectedFqbn)

  // "Set Default" is meant to keep tracking this node's settings, not just
  // snapshot them once — otherwise a pin edited after the checkbox was
  // ticked (e.g. MicInput's i2sWs) silently falls out of sync with the
  // saved default until the user unchecks/rechecks it. Only the node it was
  // ticked on writes: MicInput is a singleton, any other type may have several.
  const tracksDefault = useNodeDefaults((s) => nodeType === 'MicInput'
    ? isCustomDefault
    : s.ownerByType[nodeType] === nodeId)
  useEffect(() => {
    if (!showSetDefault || !tracksDefault) return
    useNodeDefaults.getState().setDefault(nodeType, rawProps, selectedFqbn)
  }, [showSetDefault, tracksDefault, nodeType, rawProps, selectedFqbn])

  // Port id matching a property key drives that property (evaluator convention);
  // the `paletteIn` port drives the `palette` property, and the `color` port
  // drives the `r/g/b` swatch.
  const portFor = (propKey: string) => propertyInputs.find((port) => port.propertyKey === propKey)?.id
    ?? (propKey === 'palette' ? 'paletteIn' : propKey)
  const drivenBy = (propKey: string) => sourceMap.has(portFor(propKey))
  // Every input with a wire, for rows whose meaning depends on what is
  // plugged in (a slideshow's Beat Transitions waits on a Beat or Audio wire).
  const wiredInputIds = useMemo(() => new Set(sourceMap.keys()), [sourceMap])

  // Live upstream values for this node's wired inputs, pulled from the shared
  // evaluation pass (previewStore). Serialised so the props section only
  // re-renders when one of its own driven values changes. An inline editor
  // shows a number, a switch, a choice or a colour, never a list, so every
  // array is skipped: a frame, and also a field or a palette. A field is one
  // number per LED and changes every frame; serialising it made each node
  // wired to one write out thousands of numbers and render again on every
  // publish (8 ms of each at 64 x 64).
  const liveJson = usePreviewStore((s) => {
    if (!uiEffectsEnabled || sourceMap.size === 0) return ''
    const o: Record<string, unknown> = {}
    for (const [handle, src] of sourceMap) {
      const v = s.outputs.get(src.srcId)?.[src.srcPort]
      if (v === undefined || v === null) continue
      if (Array.isArray(v) || ArrayBuffer.isView(v)) continue
      // Audio cables carry full spectrum arrays. They drive dedicated node
      // bodies, never scalar property editors, so serialising them into this
      // small live-value payload every publish is pure work.
      if (typeof v === 'object' && !Array.isArray(v)
        && Array.isArray((v as { spectrum?: unknown }).spectrum)) continue
      o[handle] = v
    }
    return JSON.stringify(o)
  })
  const liveValues = useMemo<Record<string, unknown>>(
    () => (liveJson ? JSON.parse(liveJson) : {}),
    [liveJson]
  )
  const liveFor = (propKey: string): unknown => liveValues[portFor(propKey)]
  // A wired row says what is driving it. The upstream node's *label*, never
  // its id: an id is a uuid, which tells the reader nothing about the graph.
  const sourceLabelJson = useGraphStore((s) => {
    if (sourceMap.size === 0) return ''
    const labels: Record<string, string> = {}
    for (const { srcId } of sourceMap.values()) {
      const source = s.nodes.find((entry) => entry.id === srcId)
      if (source) labels[srcId] = String(source.data.label ?? source.data.nodeType)
    }
    return JSON.stringify(labels)
  })
  const sourceLabels = useMemo<Record<string, string>>(
    () => (sourceLabelJson ? JSON.parse(sourceLabelJson) : {}),
    [sourceLabelJson],
  )
  const describeSource = (portId: string): string | undefined => {
    const source = sourceMap.get(portId)
    return source ? `${sourceLabels[source.srcId] ?? 'a node'} · ${source.srcPort}` : undefined
  }
  /** Follow a wire back to whatever is driving it, the way Graph Health does. */
  const traceSource = (portId: string) => {
    const srcId = sourceMap.get(portId)?.srcId
    if (!srcId) return
    focusNode(srcId)
    revealGraphNodes([srcId])
    flashNode(srcId)
  }
  const expressionDimsKey = useGraphStore((s) => {
    const { w, h } = rootCompositionDims(s)
    return `${w}:${h}`
  })
  const [expressionW, expressionH] = expressionDimsKey.split(':').map(Number)
  const transportDisplaySourceKind = useGraphStore((s) => {
    if (nodeType !== 'TransportDisplay') return null
    const sourceId = sourceMap.get('display')?.srcId
    if (!sourceId) return null
    const sourceType = rootGraphNodes(s).find((node) => node.id === sourceId)?.data.nodeType
    return (sourceType && DISPLAY_SOURCE_NODE_TYPES[sourceType]) ?? null
  }) as DisplaySignalKind | null
  /*
   * Every presentation this source offers, and the panel's own screen design,
   * always selectable. Choosing a fixed layout sets the design aside rather
   * than deleting it, so the choice is reversible from this one control.
   */
  const transportLayoutOptions = [...transportLayoutChoicesForKind(transportDisplaySourceKind), CUSTOM_DESIGN_LAYOUT]
  const createScreenDesignForPanel = useGraphStore((s) => s.createScreenDesignForPanel)

  const isMatrixOutput = nodeType === 'MatrixOutput'
  const [sizePopupOpen, setSizePopupOpen] = useState(false)
  const propGroups = propertyGroupsFor(nodeType)
  // Which of this node type's property groups are expanded. Shared across all
  // instances of the same node type and persisted so the choice survives a
  // reload; starts fully collapsed to keep the node short.
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>(() => {
    if (!propGroups) return {}
    try {
      const saved = localStorage.getItem(PROP_GROUPS_STORAGE_PREFIX + nodeType)
      return saved ? JSON.parse(saved) : {}
    } catch {
      return {}
    }
  })
  const toggleGroup = (key: string) => {
    setOpenGroups((prev) => {
      const next = { ...prev, [key]: !prev[key] }
      try {
        localStorage.setItem(PROP_GROUPS_STORAGE_PREFIX + nodeType, JSON.stringify(next))
      } catch {
        // localStorage unavailable — the toggle still works for this session
      }
      return next
    })
  }

  if (!(swatches.length > 0 || editable.length > 0 || showClamp || showBypass || isGroupInput || showSetDefault || isMatrixOutput)) return null

  return (
    <div ref={propertyAreaRef} className={styles.props}>
      {exposableInputs.length > 0 && (
        <button type="button" className={`nodrag ${styles.exposeInputs}`} disabled={locked}
          aria-haspopup="menu" aria-expanded={inputMenu !== null}
          title="Give a setting its own input socket, so a wire from another node can drive it"
          onClick={(event) => setInputMenu({ anchor: event.currentTarget })}>
          Expose input…
        </button>
      )}
      {networkEditorOpen && !locked && (
        <SegmentNetworkEditor
          properties={props}
          title={nodeDisplayLabel(nodeType, props, nodeLabel)}
          onClose={() => setNetworkEditorOpen(false)}
          onCommit={(updates) => { updateNodeProperties(nodeId, updates); setNetworkEditorOpen(false) }}
        />
      )}
      {inputMenu && !locked && (
        <PropertyInputMenu anchor={inputMenu.anchor} nodeType={nodeType}
          ports={exposableInputs.filter((port) => inputMenu.propertyKey
            ? port.propertyKey === inputMenu.propertyKey
            // One these settings always draw has nothing to hide, only its wire to trace.
            : sourceMap.has(port.id) || !inputsShownBySettings(nodeType, props, sourceMap).has(port.id))}
          visibleIds={exposedInputIds} connected={sourceMap} describeSource={describeSource}
          onChange={(portId, exposed) => setNodeInputExposed(nodeId, portId, exposed)}
          onTrace={traceSource} onDisconnect={(portId) => disconnectInput(nodeId, portId)}
          onClose={closeInputMenu} />
      )}
      {isGroupInput && (() => {
        // Group-input role: tag this input so a Performance Generator show
        // drives it (reactivity/speed/palette). Sets `paramId` to the role name
        // — the same value the evaluator/codegen key off — so no manual
        // rename is needed. "— input —" is an ordinary (untagged) input.
        const cur = String(props.paramId ?? '')
        const role = isGroupInputRole(cur) ? cur : ''
        return (
          <div className={styles.propRow} title={groupPortWired
            ? 'A wire outside the group feeds this input. Disconnect it there to give the input a show role.'
            : 'Show role this input is driven by'}>
            <span className={styles.propKey}>role</span>
            <select
              className={`nodrag ${styles.propSelect}`}
              disabled={locked || groupPortWired}
              value={role}
              aria-label={`${nodeLabel} role value`}
              onWheelCapture={stopWheelWhileFocused}
              onChange={(e) => setGroupInputRole(nodeId, e.target.value)}
            >
              <option value="">— input —</option>
              {GROUP_INPUT_ROLES.map((r) => <option key={r} value={r}>{r}</option>)}
            </select>
          </div>
        )
      })()}
      {swatches.map(({ keys: [rKey, gKey, bKey], port, label }) => {
        const wired = sourceMap.has(port)
        const live = wired ? liveValues[port] : undefined
        const swatch = isRGB(live)
          ? toHex(live.r, live.g, live.b)
          : toHex(props[rKey] as number, props[gKey] as number, props[bKey] as number)
        // A Colour Picker driving the swatch is a control with a remote here,
        // as a slider driving a number row is: picking moves the picker to
        // that hue and keeps the colour as the disconnect restore.
        const touchSource = wired ? sourceMap.get(port) : undefined
        const drivenByTouchWidget = Boolean(touchSource && isControlDriverPort(touchSource.srcPort))
        return (
          <div
            key={port}
            className={`${styles.propRow}${wired ? ` ${styles.wired}` : ''}`}
            title={wired
              ? drivenByTouchWidget
                ? `Driven by ${describeSource(port)}. Pick here to move it to that hue; disconnect to restore the saved colour.`
                : 'Driven by connection'
              : undefined}
          >
            <span className={styles.propKey}>{label}</span>
            <input
              className={`nodrag ${styles.colorInput}`}
              type="color"
              disabled={(wired && !drivenByTouchWidget) || locked}
              value={swatch}
              aria-label={`${nodeLabel} ${label}`}
              onChange={(e) => {
                const rgb = hexToRgb(e.target.value)
                if (drivenByTouchWidget) writeControlDriverValue(touchSource, useGraphStore.getState().nodes, rgb)
                updateNodeProperties(nodeId, { [rKey]: rgb.r, [gKey]: rgb.g, [bKey]: rgb.b })
              }}
            />
          </div>
        )
      })}
      {(() => {
        const renderPropRow = ([key, val]: [string, unknown]) => {
        const propertyInput = propertyInputs.find((port) => port.propertyKey === key)
        const exposedInput = propertyInput && exposedInputIds.includes(propertyInput.id) ? propertyInput : undefined
        const meta = propertyMetaFor(nodeType, key, props)
        const displayLabel = propertyLabel(nodeType, key, props)
        const controlLabel = displayLabel
        const wired = drivenBy(key)
        const touchSource = wired ? sourceMap.get(portFor(key)) : undefined
        const drivenByTouchWidget = Boolean(touchSource && isControlDriverPort(touchSource.srcPort))
        // A property may be inapplicable to the current variant (e.g. a
        // Transition's `direction` outside wipe): shown but disabled.
        const gated = !isPropertyEnabled(nodeType, key, props, wiredInputIds)
        const disabled = (wired && !drivenByTouchWidget) || gated || locked
        const live = wired ? liveFor(key) : undefined
        const writeValue = (value: unknown) => {
          // A number or a boolean is the control's own state; a colour moves
          // a Colour Picker to its hue (`writeTouchControlValue`).
          if (drivenByTouchWidget) writeControlDriverValue(touchSource, useGraphStore.getState().nodes, value)
          updateNodeProperty(nodeId, key, value)
          // A panel first set to Custom design gets its design there and then,
          // so the choice never leaves the glass with nothing to draw.
          if (nodeType === 'TransportDisplay' && key === 'tftLayout' && value === CUSTOM_DESIGN_LAYOUT
            && !props.displayId) createScreenDesignForPanel(nodeId)
        }
        const expressionCapable = supportsScalarExpression(nodeType, key)
        const expressionResult = expressionCapable
          ? evaluateScalarExpression(val, expressionW, expressionH)
          : null
        const expressionInvalid = expressionCapable && typeof val === 'string' && expressionResult == null
        const isGpioPin = isGpioPinProperty(nodeType, key)
        const gpioRequirement = isGpioPin ? gpioRequirementForProperty(nodeType, key, props) : null
        const gpioPin = typeof val === 'number' ? boardGpio?.recommended.find((pin) => pin.pin === val) : undefined
        const gpioUnavailable = typeof val === 'number' ? boardGpio?.caution.find((pin) => pin.pin === val) : undefined
        const gpioNote = !gpioRequirement || typeof val !== 'number' || !boardGpio
          ? undefined
          : gpioUnavailable
            ? `Unavailable on this board — ${gpioUnavailable.note}`
            : !gpioPin
              ? `Pin ${val} isn't listed for this board`
              : !pinSupports(gpioPin, gpioRequirement.capability)
                ? `Pin ${val} doesn't support ${capabilityLabel(gpioRequirement.capability)}`
                : gpioRequirement.pullup && !pinSupports(gpioPin, 'pullup')
                  ? `Pin ${val} has no internal pull-up`
                  : pinWarningForCapability(gpioPin, gpioRequirement.capability) ?? gpioPin.note
        const ledLocked = nodeType === 'MatrixOutput' && ledPropertyLocked(props, key)
        const rowTitle = ledLocked
          ? 'Set by the part. Make the output custom to edit it.'
          : wired
          ? drivenByTouchWidget
            ? `Driven by ${describeSource(portFor(key))}. Drag here to set it from the graph; disconnect to restore the saved value.`
            : `Driven by ${describeSource(portFor(key))}. Disconnect to restore the saved value.`
          : gated
              ? 'Not used by this mode'
              : expressionCapable
                ? expressionInvalid
                  ? `Invalid expression. ${SCALAR_EXPRESSION_HELP}`
                  : typeof val === 'string'
                    ? `${val} = ${showNum(expressionResult!)}`
                    : `Number or expression. ${SCALAR_EXPRESSION_HELP}`
                : gpioNote ?? propertyDescription(nodeType, key)
        // A cut strip's count runs from one cut unit to the reel, in cut units (state/output/ledProduct.ts).
        const ledProduct = nodeType === 'MatrixOutput' && key === 'ledCount' ? ledProductOf(props) : null
        const ledBounds = ledProduct && ledCountEditable(ledProduct.spec) ? ledCountBounds(ledProduct.spec) : null
        const isTransportLayout = nodeType === 'TransportDisplay' && key === 'tftLayout'
        const selectOptions = meta?.control === 'select'
          ? (isTransportLayout ? transportLayoutOptions : propertyOptions(nodeType, key, props))
          : []
        const selectValue = isTransportLayout
          ? val === CUSTOM_DESIGN_LAYOUT
            ? CUSTOM_DESIGN_LAYOUT
            : asTransportDisplayLayout(val) === 'Diagnostics'
            ? 'Diagnostics'
            : transportDisplaySourceKind
              ? transportLayoutForKind(transportDisplaySourceKind, val) ?? 'Waiting'
              : 'Waiting'
            : typeof live === 'string' && selectOptions.includes(live as never)
            ? live
            : nodeType === 'Truchet' && key === 'motif' && !selectOptions.includes(String(val))
              ? selectOptions[0] ?? String(val)
              // 0 or a rate this chipset does not offer sends at FastLED's default.
              : nodeType === 'MatrixOutput' && key === 'dataRateMhz'
                ? String(effectiveDataRateMhz(String(props.chipset ?? 'WS2812B'), val) ?? val)
                // 0 or a voltage this chipset is not sold at is its usual rail; a product shows its own.
                : nodeType === 'MatrixOutput' && key === 'supplyVolts'
                  ? String(ledOutputSupplyVolts(props))
                  : String(val)
        const connectionHint = propertyInput
          ? connectionTargetHint(nodeType, propertyInput, connectionDrag, { properties: props, driven: wired, wiredInputs: wiredInputIds })
          : null
        const hintedTitle = connectionHint
          ? [rowTitle, connectionHint.title].filter(Boolean).join(' ')
          : rowTitle
        return (
          <div
            key={key}
            className={`${styles.propRow}${gated ? ` ${styles.gated}` : disabled ? ` ${styles.wired}` : ''}${connectionHint ? ` ${connectionHintClass(connectionHint)}` : ''}`}
            title={hintedTitle}
            /* A noodle dropped on the row exposes this socket and lands on it,
               so a hidden property is still a drop target. The canvas reads
               these three off the DOM under the pointer — see NodeGraphCanvas. */
            data-property-input={propertyInput ? `${nodeId}|${propertyInput.id}` : undefined}
            data-property-type={propertyInput?.dataType}
            onContextMenu={propertyInput ? (event) => {
              event.preventDefault()
              event.stopPropagation()
              if (!locked) setInputMenu({ anchor: { left: event.clientX, right: event.clientX,
                top: event.clientY, bottom: event.clientY }, propertyKey: key })
            } : undefined}
          >
            {exposedInput && (
              <Handle type="target" position={Position.Left} id={exposedInput.id}
                title={`${exposedInput.label} · ${exposedInput.dataType}${connectionHint ? ` — ${connectionHint.title}` : ''}`} role="button"
                tabIndex={-1} isConnectable={!locked} aria-disabled={locked}
                aria-label={`Connect to ${nodeLabel} ${exposedInput.label} input, ${exposedInput.dataType}${connectionHint ? `. ${connectionHint.aria}` : ''}. Press Enter or Space to choose a source port.`}
                onKeyDown={activateHandleFromKeyboard} className={`${styles.propertyHandle}${connectionHint ? ` ${connectionHintClass(connectionHint)}` : ''}`}
                style={{ ...portHandleStyle(exposedInput.dataType, portColor(exposedInput.dataType)), top: '50%' }} />
            )}
            <span className={styles.propKey} title={displayLabel}>{displayLabel}</span>
            {meta?.control === 'select' ? (
              <select
                className={`nodrag ${styles.propSelect}`}
                disabled={disabled}
                value={selectValue}
                aria-label={`${controlLabel} value`}
                onWheelCapture={stopWheelWhileFocused}
                onChange={(e) => writeValue(meta.numeric ? Number(e.target.value) : e.target.value)}
              >
                {selectOptions.map((opt) => (
                  <option key={opt} value={opt}>{selectOptionLabel(nodeType, key, opt)}{isExperimentalPropertyOption(nodeType, key, opt) ? ` (${EXPERIMENTAL_LABEL})` : ''}</option>
                ))}
              </select>
            ) : isGpioPin && meta?.control === 'slider' && typeof val === 'number' ? (
              <BoardPinPicker
                nodeId={nodeId}
                nodeType={nodeType}
                propertyKey={key}
                properties={props}
                value={typeof live === 'number' ? live : val}
                min={meta.min}
                max={meta.max}
                disabled={disabled}
                ariaLabel={`${controlLabel} value`}
                onChange={(value) => writeValue(value)}
              />
            ) : meta?.control === 'slider' && meta.entry === 'number' && typeof val === 'number' ? (
              <ClampedNumberInput
                className={`nodrag ${styles.propInput}`}
                value={typeof live === 'number' ? live : val}
                min={ledBounds?.min ?? meta.min}
                max={ledBounds?.max ?? meta.max}
                step={ledBounds?.step ?? meta.step}
                disabled={disabled}
                ariaLabel={`${controlLabel} value`}
                onCommit={(value) => writeValue(value)}
              />
            ) : meta?.control === 'slider' && typeof val === 'number' ? (
              <SliderProperty
                label={controlLabel}
                value={typeof live === 'number' ? live : val}
                min={meta.min}
                max={meta.max}
                step={meta.step}
                scale={meta.scale}
                disabled={disabled}
                onChange={(value) => writeValue(value)}
              />
            ) : meta?.control === 'time' ? (
              <input
                className={`nodrag ${styles.propInput}`}
                type="time"
                step={1}
                disabled={disabled}
                // The picker needs two-digit hours; a hand-edited "9:00" still reads.
                value={(() => { const s = parseScheduleTime(val); return s === null ? '' : formatScheduleTime(s) })()}
                aria-label={`${controlLabel} value`}
                onChange={(e) => { if (e.target.value) writeValue(e.target.value) }}
              />
            ) : isPartPinRef(val) ? (
              // A pin on another part, written by a later version: shown, never
              // edited, so it is kept exactly as saved (partReferences.ts).
              <span className={styles.propKey} title="This version can’t wire a pin on another part yet.">
                On another part ({val.part}, pin {val.pin})
              </span>
            ) : typeof val === 'boolean' ? (
              <input
                className="nodrag"
                type="checkbox"
                disabled={disabled}
                checked={typeof live === 'boolean' ? live : val}
                aria-label={controlLabel}
                onChange={(e) => writeValue(e.target.checked)}
              />
            ) : isHexColor(val) ? (
              <input
                className={`nodrag ${styles.colorInput}`}
                type="color"
                disabled={disabled}
                value={isHexColor(live) ? live : val}
                aria-label={`${controlLabel} color`}
                onChange={(e) => writeValue(e.target.value)}
              />
            ) : expressionCapable ? (
              <ExpressionInput
                ariaLabel={`${controlLabel} value or expression`}
                invalid={expressionInvalid}
                disabled={disabled}
                stored={val}
                shown={wired && live !== undefined ? String(live) : undefined}
                onWrite={writeValue}
              />
            ) : typeof val === 'number' ? (
              <NumberInput
                ariaLabel={`${controlLabel} value`}
                disabled={disabled}
                stored={val}
                shown={typeof live === 'number' ? Number(showNum(live)) : undefined}
                onWrite={writeValue}
              />
            ) : typeof val === 'string' && /^#[0-9a-f]{6}$/i.test(val) ? (
              <input
                className={`nodrag ${styles.colorInput}`}
                type="color"
                disabled={disabled}
                value={isRGB(live) ? toHex(live.r, live.g, live.b) : typeof live === 'string' && /^#[0-9a-f]{6}$/i.test(live) ? live : val}
                aria-label={`${controlLabel} color`}
                onChange={(e) => writeValue(e.target.value)}
              />
            ) : (
              <input
                className={`nodrag ${styles.propInput}`}
                type="text"
                disabled={disabled}
                value={wired && live !== undefined ? String(live) : String(val)}
                aria-label={`${controlLabel} value`}
                onWheelCapture={stopWheelWhileFocused}
                onChange={(e) => writeValue(e.target.value)}
              />
            )}
            {key === 'networkPreset' && !disabled && (
              <button
                type="button"
                className={`nodrag ${styles.pinBtn}`}
                title="Draw the network: nodes, edges and their wiring order"
                aria-label="Edit network"
                onClick={() => setNetworkEditorOpen(true)}
              >
                <Icon name="edit" />
              </button>
            )}
            {!wired && isPinnableProperty(nodeType, key, val) && (() => {
              const pinId = pinnedKeys.get(key)
              return (
                <button
                  type="button"
                  tabIndex={-1}
                  className={`nodrag ${styles.pinBtn}${pinId ? ` ${styles.pinBtnActive}` : ''}`}
                  title={pinId ? 'Unpin from Control Deck' : 'Pin to Control Deck'}
                  aria-label={pinId ? `Unpin ${key} from Control Deck` : `Pin ${key} to Control Deck`}
                  aria-pressed={Boolean(pinId)}
                  onClick={() => (pinId ? unpinProperty(pinId) : pinProperty(nodeId, key))}
                >
                  <Icon name="pin" />
                </button>
              )
            })()}
          </div>
        )
        }

        if (!propGroups) return editable.map(([key, val]) => renderPropRow([key, val]))

        const grouped = new Set<string>()
        for (const g of propGroups) for (const k of g.keys) grouped.add(k)
        const ungrouped = editable.filter(([key]) => !grouped.has(key))
        return (
          <>
            {propGroups.map((group) => {
              const rows = editable.filter(([key]) => group.keys.includes(key))
              // A group whose rows a body draws. The Internet Radio group is
              // only for a player whose source is Internet Radio: an SD or
              // Bluetooth player used to carry it greyed out, a station list
              // nothing explained. The source field's own help says what turns
              // it on, so the group follows `propertyVisible` like its rows.
              const groupBody = nodeType === 'PatternMaster' && group.key === 'radio' && props.musicSource === 'Internet Radio'
                ? (
                    <Suspense fallback={<BodyLoading />}>
                      <RadioStationsBody nodeId={nodeId} disabled={locked} />
                    </Suspense>
                  )
                : null
              if (rows.length === 0 && !groupBody) return null
              const open = Boolean(openGroups[group.key])
              // A grid's size, so only for the forms that have one — a string
              // and a ring are a length, edited as `ledCount` in the Output
              // group above.
              const matrixSizeRow = isMatrixOutput && group.key === 'layout' && !isLinearForm(outputForm(props)) ? (() => {
                const w = Number(props.width ?? 16)
                const h = Number(props.height ?? 16)
                const preset = w === h && MATRIX_SIZE_PRESETS.includes(w) ? String(w) : 'custom'
                return (
                  <div className={styles.propRow} title={ledPropertyLocked(props, 'width') ? 'Set by the part. Make the output custom to edit it.' : 'LED matrix dimensions'}>
                    <span className={styles.propKey}>size</span>
                    <select
                      className={`nodrag ${styles.propSelect}`}
                      disabled={locked || ledPropertyLocked(props, 'width')}
                      value={preset}
                      aria-label={`${nodeLabel} matrix size`}
                      onWheelCapture={stopWheelWhileFocused}
                      onChange={(e) => {
                        const v = e.target.value
                        if (v === 'custom') setSizePopupOpen(true)
                        else updateNodeProperties(nodeId, { width: Number(v), height: Number(v) })
                      }}
                    >
                      <option value="16">16 × 16</option>
                      <option value="32">32 × 32</option>
                      <option value="64">64 × 64</option>
                      <option value="custom">Custom…</option>
                    </select>
                    {/* Outside the node: its CSS transform would confine a fixed overlay to it. */}
                    {sizePopupOpen && createPortal(
                      <MatrixSizePopup
                        width={w}
                        height={h}
                        onApply={(nw, nh) => updateNodeProperties(nodeId, { width: nw, height: nh })}
                        onClose={() => setSizePopupOpen(false)}
                      />,
                      document.body,
                    )}
                  </div>
                )
              })() : null
              const renderedRows = rows.map((row) => renderPropRow(row))
              const exposedRows = rows.filter(([key]) => exposedInputIds.includes(portFor(key)))
              return (
                <div key={group.key} className={styles.propGroup}>
                  <button
                    type="button"
                    className={`nodrag ${styles.propGroupHeader}`}
                    onClick={() => toggleGroup(group.key)}
                    aria-expanded={open}
                  >
                    <span className={`${styles.propGroupCaret}${open ? ` ${styles.propGroupCaretOpen}` : ''}`}>▸</span>
                    {group.label}
                  </button>
                  {open && (
                    <div className={styles.propGroupRows}>
                      {isMatrixOutput && group.key === 'form' && (
                        <LedPartPicker nodeId={nodeId} properties={props} disabled={locked} />
                      )}
                      {group.key === 'layout'
                        ? (
                            <>
                              {renderedRows[0]}
                              {matrixSizeRow}
                              {renderedRows.slice(1)}
                            </>
                          )
                        : renderedRows}
                      {groupBody}
                    </div>
                  )}
                  {!open && exposedRows.map((row) => renderPropRow(row))}
                </div>
              )
            })}
            {ungrouped.map((row) => renderPropRow(row))}
          </>
        )
      })()}
      {showClamp && (
        <div
          className={styles.propRow}
          title="Clamp wired inputs to each control’s range — like inserting a Clamp node on every connection"
        >
          <span className={styles.propKey}>clamp inputs</span>
          <input
            className="nodrag"
            type="checkbox"
            disabled={locked}
            checked={Boolean(props.clampInputs)}
            aria-label={`${nodeLabel} clamp wired inputs`}
            onChange={(e) => updateNodeProperty(nodeId, 'clampInputs', e.target.checked)}
          />
        </div>
      )}
      {showBypass && (
        <div
          className={styles.propRow}
          title="Bypass this node — pass its input straight through unchanged, skipping its own effect"
        >
          <span className={styles.propKey}>bypass</span>
          <input
            className="nodrag"
            type="checkbox"
            disabled={locked}
            checked={Boolean(props.bypassed)}
            aria-label={`${nodeLabel} bypass`}
            onChange={(e) => updateNodeProperty(nodeId, 'bypassed', e.target.checked)}
          />
        </div>
      )}
      {showSetDefault && (
        <div
          className={styles.propRow}
          title={`Remember these settings as the default for new ${nodeLabel} nodes`}
        >
          <span className={styles.propKey}>set default</span>
          <input
            className="nodrag"
            type="checkbox"
            disabled={locked}
            checked={isCustomDefault}
            aria-label={`Use these settings as the default for new ${nodeLabel} nodes`}
            onChange={(e) => {
              if (e.target.checked) useNodeDefaults.getState().setDefault(nodeType, rawProps, selectedFqbn, nodeId)
              else useNodeDefaults.getState().clearDefault(nodeType, selectedFqbn)
            }}
          />
        </div>
      )}
    </div>
  )
})

// Body content width = --node-width (240) − 2×--space-1 (8) horizontal padding.
// Frame previews fill this width and keep the matrix aspect ratio.
const BODY_CONTENT_W = 224
/** Keep wide one-row previews legible and bounded. This is also the cap used
 *  by every generic frame thumbnail below. */
const FRAME_PREVIEW_MAX_AXIS = 128
/** Two one-pixel borders must still leave enough interior for an LED emitter. */
const FRAME_PREVIEW_MIN_HEIGHT = 8
/** How long a node announces itself after the hardware view jumps to it.
 *  Long enough to catch the eye having just moved, short enough not to linger
 *  as if it were a selection state. Must match `.nodeFlash`'s duration. */
const FLASH_MS = 1100
/** A ring's preview is square, and a square as wide as the node body would
 *  dominate a node that already carries the upload UI and a capacity meter. */
const RING_PREVIEW_PX = 116
const CORKSCREW_PREVIEW_H = 150


type StudioNodeProps = NodeProps<Node<StudioNodeData>>

const CATEGORY_CLASS: Record<string, string> = {
  input: styles.categoryInput,
  audio: styles.categoryAudio,
  signal: styles.categorySignal,
  math: styles.categoryMath,
  color: styles.categoryColor,
  pattern: styles.categoryPattern,
  field: styles.categoryField,
  composite: styles.categoryComposite,
  show: styles.categoryShow,
  output: styles.categoryOutput,
  // The bench parts keep the input texture they had before their own category.
  hardware: styles.categoryInput,
  note: styles.categoryNote,
}

// Single-entry cache mapping node id → serialised incoming-wiring key, rebuilt
// once per edges array. Every mounted node's wiring selector runs on every
// store update (including each drag pointermove), so one O(E) pass here
// replaces an O(E) scan per node per update.
let incomingKeysEdges: StudioEdge[] | null = null
let incomingKeysCache = new Map<string, string>()

// Output handles that carry at least one wire, per node, rebuilt once per
// edges identity — the same caching shape as `incomingKeyFor` below.
let wiredOutputsEdges: StudioEdge[] | null = null
let wiredOutputsCache = new Map<string, string>()
let rootDimsCache: { nodes: StudioNodeT[]; edges: StudioEdge[]; dims: { w: number; h: number } } | null = null

/**
 * The project's matrix size, read by every node's selectors on every store
 * update. Worked out once per root-graph change instead of once per selector
 * per node, since all of them read the same root graph.
 */
function rootCompositionDims(s: Parameters<typeof rootGraphNodes>[0]): { w: number; h: number } {
  const nodes = rootGraphNodes(s)
  const edges = rootGraphEdges(s)
  if (rootDimsCache?.nodes !== nodes || rootDimsCache.edges !== edges) {
    rootDimsCache = { nodes, edges, dims: compositionDims(nodes, edges) }
  }
  return rootDimsCache.dims
}

function wiredOutputsKeyFor(edges: StudioEdge[], nodeId: string): string {
  if (edges !== wiredOutputsEdges) {
    wiredOutputsEdges = edges
    wiredOutputsCache = new Map()
    for (const e of edges) {
      if (!e.source || !e.sourceHandle) continue
      wiredOutputsCache.set(e.source, `${wiredOutputsCache.get(e.source) ?? ''}${e.sourceHandle};`)
    }
  }
  return wiredOutputsCache.get(nodeId) ?? ''
}

function incomingKeyFor(edges: StudioEdge[], nodeId: string): string {
  if (edges !== incomingKeysEdges) {
    incomingKeysEdges = edges
    incomingKeysCache = new Map()
    for (const e of edges) {
      if (e.target && e.targetHandle && e.source && e.sourceHandle) {
        const prev = incomingKeysCache.get(e.target) ?? ''
        incomingKeysCache.set(e.target, `${prev}${e.targetHandle}>${e.source}:${e.sourceHandle};`)
      }
    }
  }
  return incomingKeysCache.get(nodeId) ?? ''
}

function StudioNode({ id, data, selected }: StudioNodeProps) {
  const d = data as StudioNodeData
  const nodeRef = useRef<HTMLDivElement>(null)
  const updateNodeInternals = useUpdateNodeInternals()
  const signalAuraRef = useRef<HTMLSpanElement>(null)
  const signalMeterRef = useRef<HTMLSpanElement>(null)
  const def = useMemo(() => NODE_LIBRARY.find((entry) => entry.type === d.nodeType), [d.nodeType])
  const sparkPortId = useUiStore((s) =>
    s.sparkPort?.nodeId === id ? (s.sparkPort?.portId ?? null) : null
  )
  /*
   * "I am the one you just clicked on the bench." The hardware view moves the
   * canvas here, and a moved viewport alone does not say which node it moved
   * for — especially in a dense patch where several nodes land on screen.
   *
   * Keyed on the nonce rather than the id so clicking the same part twice
   * flashes twice. One-shot, and box-shadow rather than a filter: an animated
   * CSS filter is the Chromium GPU-memory leak this project already spent a
   * long hunt on (see src/dev/animationFilterGuard.ts).
   */
  const flashNonce = useUiStore((s) => (s.nodeFlash.nodeId === id ? s.nodeFlash.nonce : 0))
  const [flashing, setFlashing] = useState(false)
  const flashTimer = useRef<number | null>(null)
  const lastFlash = useRef(0)
  useEffect(() => {
    // Only ever acts on a *rising* nonce. The store clears the flash on a timer
    // to drop the node's raised z-index, which drives this selector back to 0;
    // cancelling the pulse on that edge — as an effect cleanup would — used to
    // leave the node lit permanently.
    if (!flashNonce || flashNonce === lastFlash.current) return
    lastFlash.current = flashNonce
    setFlashing(true)
    if (flashTimer.current) window.clearTimeout(flashTimer.current)
    flashTimer.current = window.setTimeout(() => setFlashing(false), FLASH_MS)
  }, [flashNonce])
  useEffect(() => () => {
    if (flashTimer.current) window.clearTimeout(flashTimer.current)
  }, [])
  const uiEffectsEnabled = useUiStore((s) => s.uiEffectsEnabled)
  const connectionDrag = useUiStore((s) => s.connectionDrag)
  const selectedFqbn = useUploadStore((s) => s.selectedFqbn)
  const selectedBoardProfile = useGraphStore((s) => selectedPhysicalBoardProfile(rootGraphNodes(s)))
  const signalPathDimEnabled = useUiStore((s) => s.signalPathDimEnabled)
  const focusState = useGraphStore((s) => {
    if (!signalPathDimEnabled || !s.selectedNodeId) return 'neutral'
    return signalPathFor(s.edges, s.selectedNodeId).has(id) ? 'active' : 'dim'
  })
  // Matrix dimensions (from MatrixOutput) set the frame-preview aspect ratio.
  // The matrix a preview thumbnail is drawn for is the project's, not the
  // active graph's — inside a pattern group there is no LED output to read.
  const gridW = useGraphStore((s) => Math.max(1, Math.min(FRAME_PREVIEW_MAX_AXIS, rootCompositionDims(s).w)))
  const gridH = useGraphStore((s) => Math.max(1, Math.min(FRAME_PREVIEW_MAX_AXIS, rootCompositionDims(s).h)))
  const updateNodeProperty = useGraphStore((s) => s.updateNodeProperty)
  const updateNodeProperties = useGraphStore((s) => s.updateNodeProperties)
  const setNodeMinimized = useGraphStore((s) => s.setNodeMinimized)
  const setNodeOutputsShown = useGraphStore((s) => s.setNodeOutputsShown)
  const removeNodeCompletely = useGraphStore((s) => s.removeNodeCompletely)
  const setGroupInputRole = useGraphStore((s) => s.setGroupInputRole)
  const pinProperty = useGraphStore((s) => s.pinProperty)
  const unpinProperty = useGraphStore((s) => s.unpinProperty)
  // Select the stable `pins` array reference (only changes on an actual
  // mutation) and derive the per-node lookup with useMemo — building the Map
  // inside the selector itself would return a fresh object every call and
  // spin useSyncExternalStore into an infinite re-render loop.
  const allPins = useGraphStore((s) => s.performanceDeck.pins)
  const pinnedKeys = useMemo(() => {
    const forNode = allPins.filter((p) => p.nodeId === id)
    return forNode.length === 0 ? EMPTY_PIN_MAP : new Map(forNode.map((p) => [p.propertyKey, p.id]))
  }, [allPins, id])
  const bakeStatus = usePerformanceBakeStore((s) => s.byNode[id]?.status)
  const bakeLocked = (bakeStatus ?? usePerformanceBakeStore.getState().byNode[id]?.status ?? 'idle') !== 'idle'
  const categoryAccent = CATEGORY_ACCENT_VAR[d.category] ?? 'var(--accent-output)'
  const rawProps = d.properties as Record<string, unknown>
  const minimized = d.minimized === true
  // A screen design's ports are derived onto the node by the store — widget
  // inputs onto the panel, widget outputs onto the Touch node paired with it —
  // so both halves are read from the node rather than the library. Asking the
  // library for a Touch node's outputs returns the declared `controls` bundle
  // alone, which draws a node with none of the named controls its screen
  // publishes even though the wiring and the saved file both have them.
  // `data.inputs` / `data.outputs` remember a Tidy swap. The library (or the
  // derived list) is still which ports exist; the saved list is only their order.
  const savedInputs = Array.isArray(d.inputs) ? d.inputs : undefined
  const savedOutputs = Array.isArray(d.outputs) ? d.outputs : undefined
  const declaredInputs = orderPorts(
    (hasDerivedDisplayPorts(d.nodeType) || keepsSavedPorts(d.nodeType, rawProps)
      ? d.inputs ?? def?.inputs ?? []
      : partDerivedInputs(d.nodeType, rawProps.partId, rawProps) ?? def?.inputs ?? d.inputs ?? []) as PortDef[],
    savedInputs,
  )
  // A template control the Touch node's Controls wire already carries is not
  // drawn as its own output unless something is wired to it directly.
  const wiredOutputsKey = useGraphStore((s) => wiredOutputsKeyFor(s.edges, id))
  const showAllOutputs = d.showAllOutputs === true
  const showUnwiredControls = useUiStore((s) => s.webRemoteShownUnwired[id] === true)
  // Only a Web Remote's sockets depend on a design.
  const remoteDesign = useGraphStore((s) => (d.nodeType === 'WebRemoteInput' ? webRemotePage(s, id) : undefined))
  // A part this version does not have keeps the outputs it was saved with.
  const keepsSavedOutputs = keepsSavedPorts(d.nodeType, rawProps)
  // A tall sensor folds its less common outputs (`outputFolding.ts`); a wired
  // one is always drawn.
  const { outputs, foldedOutputs } = useMemo(() => {
    const wiredOutputs = new Set(wiredOutputsKey.split(';').filter(Boolean))
    const all = orderPorts(
      (partDerivedOutputs(d.nodeType, rawProps.partId)
        ?? (d.nodeType === 'ButtonBank'
          ? buttonBankOutputs(rawProps.buttons)
          : d.nodeType === 'WebRemoteInput'
            ? webRemoteOutputs(rawProps.controls)
            : hasDerivedDisplayPorts(d.nodeType) || keepsSavedOutputs
              ? d.outputs ?? def?.outputs ?? []
              : def?.outputs ?? d.outputs ?? [])) as PortDef[],
      savedOutputs,
    ).filter((port) => !port.carriedByControls || wiredOutputs.has(port.id))
    const drawn = drawnOutputs(d.nodeType, all, wiredOutputs, showAllOutputs)
    return {
      // A long Web Remote folds its unwired rows by its own rule.
      outputs: d.nodeType === 'WebRemoteInput'
        ? drawnWebRemoteRows(webRemoteSocketPorts(drawn, remoteDesign), wiredOutputs,
          drawn.filter((port) => port.id !== TOUCH_CONTROL_ADD_HANDLE).length, showUnwiredControls).drawn
        : drawn,
      foldedOutputs: foldedOutputCount(d.nodeType, all, wiredOutputs),
    }
  }, [d.nodeType, d.outputs, def?.outputs, rawProps.buttons, rawProps.controls, rawProps.partId, keepsSavedOutputs, savedOutputs, wiredOutputsKey, showAllOutputs, showUnwiredControls, remoteDesign])

  // Which of this node's input ports are wired, and to which upstream port. When
  // a port is wired the evaluator ignores the matching property, so a pot or
  // audio band makes the inline editor read-only. A touch widget is the
  // exception: the slider is a remote for that widget, so it stays editable.
  // Selected as a stable string so the node only re-renders when its own wiring
  // changes; the parsed source map feeds the live-value lookup below.
  const incomingKey = useGraphStore((s) => incomingKeyFor(s.edges, id))
  const sourceMap = useMemo(() => {
    const m = new Map<string, { srcId: string; srcPort: string }>()
    for (const part of incomingKey.split(';').filter(Boolean)) {
      const [handle, rest] = part.split('>')
      // Widget ports are `widget:<id>:out`. Split only on the first colon so
      // the source node id stays one token and the handle keeps its colons.
      const split = rest.indexOf(':')
      const srcId = split < 0 ? rest : rest.slice(0, split)
      const srcPort = split < 0 ? '' : rest.slice(split + 1)
      m.set(handle, { srcId, srcPort })
    }
    return m
  }, [incomingKey])
  const exposableInputs = exposableInputsFor(d.nodeType)
  const exposedInputs = exposedNodeInputs(d.nodeType, d.exposedInputs, new Set(sourceMap.keys()), rawProps)
  const exposedInputIds = exposedInputs.map((port) => port.id)
  // Separate state commands belong to Toggle. Keep an existing wire visible
  // when switching operation so the user can remove or reconnect it.
  const activeInputs = declaredInputs.filter((port) => d.nodeType !== 'Trigger'
    || rawProps.triggerOp === 'toggle' || !['on', 'off'].includes(port.id) || sourceMap.has(port.id))
  const unexposedInputs = activeInputs.filter((port) => !exposableInputs.some((exposable) => exposable.id === port.id))
  // A page's live inputs fold with its controls.
  const alwaysDrawnInputs = d.nodeType === 'WebRemoteInput'
    ? drawnWebRemoteRows(unexposedInputs, new Set(sourceMap.keys()),
      normalizeWebRemoteControls(rawProps.controls).length, showUnwiredControls).drawn
    : unexposedInputs
  // An exposed property input draws its socket on its own field row. An action
  // input is a press with no field behind it, so exposing one gives it a port
  // row instead, in declaration order; without that, the Palette Bank's Next
  // and Previous had no socket at all on an expanded node.
  const exposedActionIds = new Set(exposedInputs.filter((port) => port.kind === 'action').map((port) => port.id))
  const inputs = activeInputs.filter((port) => alwaysDrawnInputs.includes(port) || exposedActionIds.has(port.id))
  const compactInputs = [...alwaysDrawnInputs, ...exposedInputs]
  const inputHint = (port: { id: string; dataType: string }): ConnectionTargetHint | null => {
    const hint = connectionTargetHint(d.nodeType, port, connectionDrag)
    if (!hint || hint.kind === 'blocked' || !remoteDesign) return hint
    const full = phoneWireRefusal(remoteDesign, port.id, new Set(sourceMap.keys()))
    return full ? { kind: 'blocked', title: full, aria: full } : hint
  }
  /*
   * A part with a Debug profile shows its debug socket while a Debug node is
   * on the canvas, and whenever a debug wire already leaves it. Otherwise the
   * socket would sit on every part for a tool that is rarely out.
   */
  const debugProfiled = useMemo(
    () => hasDebugProfile({ id, data: { nodeType: d.nodeType, properties: d.properties ?? {} } }),
    [id, d.nodeType, d.properties],
  )
  const debugNodeOnCanvas = useGraphStore((s) => debugProfiled && s.nodes.some((node) => node.data.nodeType === DEBUG_NODE_TYPE))
  const debugWired = useGraphStore((s) => debugProfiled && s.edges.some((edge) => edge.source === id && edge.sourceHandle === DEBUG_SOURCE_HANDLE))
  const showDebugSocket = debugProfiled && (debugNodeOnCanvas || debugWired)
  const portLayoutKey = `${compactInputs.map((port) => port.id).join('|')}::${outputs.map((port) => port.id).join('|')}::${showDebugSocket ? 'debug' : ''}`
  const rowCount = d.nodeType === 'ButtonBank' || d.nodeType === 'IRRemoteInput' || d.nodeType === 'WebRemoteInput'
    ? 0
    : Math.max(inputs.length, outputs.length)
  const paletteEditorLiveJson = usePreviewStore((s) => {
    if (d.nodeType !== 'CustomPalette' && d.nodeType !== 'Poline') return ''
    const ports = d.nodeType === 'CustomPalette'
      ? ['color0', 'color1', 'color2', 'color3']
      : ['colorA', 'colorB', 'colorC']
    const values: Record<string, RGB> = {}
    for (const port of ports) {
      const src = sourceMap.get(port)
      if (!src) continue
      const value = s.outputs.get(src.srcId)?.[src.srcPort]
      if (isRGB(value)) values[port] = value
    }
    return JSON.stringify(values)
  })
  const paletteEditorLive = useMemo<Record<string, RGB>>(
    () => (paletteEditorLiveJson ? JSON.parse(paletteEditorLiveJson) : {}),
    [paletteEditorLiveJson],
  )

  // Inline property editors (Blender-style). A node with `r/g/b` shows one
  // colour swatch; an imported font (`customFont`, an object) has its own body.
  const props = useMemo(() => {
    // Layer the saved properties over the library defaults, so a property
    // added to the library after this node was saved still gets an editor
    // (showing its default value until first edited).
    return { ...libraryDefaults(d.nodeType), ...rawProps }
  }, [d.nodeType, rawProps])
  const palettePreviewPropsJson = useGraphStore((s) => {
    if (d.nodeType !== 'CustomPalette' && d.nodeType !== 'Poline') return ''
    const node = s.nodes.find((n) => n.id === id)
    const p = (node?.data.properties ?? rawProps) as Record<string, unknown>
    return d.nodeType === 'CustomPalette'
      ? JSON.stringify({ colors: p.colors, positions: p.positions })
      : JSON.stringify({ anchorA: p.anchorA, anchorB: p.anchorB, anchorC: p.anchorC, points: p.points, position: p.position })
  })
  const palettePreviewProps = useMemo<Record<string, unknown>>(
    () => (palettePreviewPropsJson ? { ...props, ...JSON.parse(palettePreviewPropsJson) } : props),
    [palettePreviewPropsJson, props],
  )
  const palettePreviewOverride = useMemo<Palette | undefined>(() => {
    if (d.nodeType === 'CustomPalette') {
      const local = normalizeCustomPalette(palettePreviewProps.colors, palettePreviewProps.positions)
      const colors = local.colors.map((color, i) => paletteEditorLive[`color${i}`] ?? customHexToRgb(color))
      return customPaletteStops16(colors, local.positions)
    }
    if (d.nodeType === 'Poline') {
      const a = paletteEditorLive.colorA ? rgbToHex(paletteEditorLive.colorA) : String(palettePreviewProps.anchorA ?? '#1020ff')
      const b = paletteEditorLive.colorB ? rgbToHex(paletteEditorLive.colorB) : String(palettePreviewProps.anchorB ?? '#ff20a0')
      const c = paletteEditorLive.colorC ? rgbToHex(paletteEditorLive.colorC) : String(palettePreviewProps.anchorC ?? '#20ffd0')
      return polineStops16(
        [polineHexToRgb(a), polineHexToRgb(b), polineHexToRgb(c)],
        Number(palettePreviewProps.points ?? 4),
        String(palettePreviewProps.position ?? 'sinusoidal'),
      )
    }
    return undefined
  }, [d.nodeType, paletteEditorLive, palettePreviewProps])
  const hasRGB = hasRgbProperties(props)
  // Mirror's r/g/b is only the glow tint, so hide its swatch until glow is on;
  // Boids only uses its r/g/b in the 'solid' colour mode; the solid colour of
  // Beat Flash, Dance Flash and Gravity Well is unused while Color is
  // Palette — hide it then.
  // (The editable filter below still uses hasRGB, so r/g/b never leak into the
  // generic field list while the swatch is hidden.)
  const showRGB = hasRGB
    && (d.nodeType !== 'Mirror' || mirrorGlows(props, new Set(sourceMap.keys())))
    && (d.nodeType !== 'Boids' || props.colorMode === 'solid')
    && (!['BeatFlash', 'DanceFlash', 'GravityWell'].includes(d.nodeType) || isPropertyEnabled(d.nodeType, 'r', props))
  // A gradient's A and B colours get a swatch each alongside, whatever showRGB says.
  const swatches = useMemo(
    () => rgbSwatches(d.nodeType, props).filter((swatch) => swatch.keys[0] !== 'r' || showRGB),
    [d.nodeType, props, showRGB],
  )
  // A GroupInput's `paramId` is edited via a dedicated role dropdown (below), not
  // the generic text field. `patternSections` is an object rendered by the
  // PatternCollection body's section chips.
  const isGroupInput = d.nodeType === 'GroupInput'
  const groupPortWired = useGraphStore((s) => {
    if (!isGroupInput) return false
    const paramId = String(rawProps?.paramId ?? '')
    return !isGroupInputRole(paramId) && groupPortWiredOutside(s, s.activeGraphId, paramId)
  })
  const isComment = d.nodeType === 'Comment'
  // A Comment's own color picker tints the node directly (sticky-note
  // convention) instead of the fixed category accent every other node uses.
  const accent = isComment && isHexColor(props.color) ? props.color : categoryAccent
  const editable = editableProperties(d.nodeType, props, new Set(exposedInputs
    .map((port) => (port.kind === 'property' ? port.propertyKey : undefined))
    .filter((key): key is string => Boolean(key))))
  // The "clamp inputs" toggle is rendered specially (it has no entry in the
  // node's default properties); show it only where it would do something.
  const showClamp = hasClampableInputs(d.nodeType, inputs)
  // "Bypass" — mute this node's own effect and pass its matching frame/field
  // input straight through; only offered where that's possible.
  const showBypass = bypassPort(outputs, inputs) != null

  // "Set Default" — pins this node's current properties as the starting point
  // for future nodes of the same type (persisted; see nodeDefaults.ts). Only
  // offered on nodes whose settings are hardware/rig-specific and rarely
  // change once dialled in (mic pins, matrix wiring).
  const showSetDefault = d.nodeType === 'MicInput' || d.nodeType === 'MatrixOutput'
  const micUnavailable = d.nodeType === 'MicInput'
    && (!selectedBoardProfile || !micSupportedForBoardProfile(selectedBoardProfile, d.properties.partId))
  const micUnavailableMessage = !selectedBoardProfile
    ? MIC_NO_BOARD_MESSAGE
    : micUnsupportedMessage(d.properties.partId)
  const isCustomDefault = useNodeDefaults((s) => d.nodeType === 'MicInput'
    ? selectedFqbn in s.micOverridesByFqbn
    : isNodeSavedDefault(s, d.nodeType, id, d.properties as Record<string, unknown>))

  // Wave, Noise LFO and Envelope show a scope of their configured shape at
  // the top of the body; this shifts the port handles below it down by the
  // scope height + the body's flex gap.
  const isBeatDetect = d.nodeType === 'BeatDetect'
  const isFFTAnalyzer = d.nodeType === 'FFTAnalyzer'
  const isHardwareInput = HARDWARE_INPUT_WIDGET_TYPES.has(d.nodeType)
  /*
   * A thumbnail of the part this node is, in the preview slot.
   *
   * Small deliberately. A photoreal module either shrinks past recognition or
   * grows enough to wreck the density that makes a node graph readable, and
   * these nodes already carry a live widget and their pin fields — so the
   * picture confirms which part you are looking at and then gets out of the
   * way. The hardware view is where it is drawn at a size worth studying.
   */
  usePartCatalogueVersion()
  const partRender = partRenderForNodeType(d.nodeType, props)
  const scopeSamples = signalScopeSamples(d.nodeType, props)
  // Frame / palette / colour nodes show a live preview of their primary output,
  // driven from the shared evaluation pass (previewStore).
  const outPort = outputs[0]
  const previewKind: PreviewKind | null =
    !scopeSamples && outPort
      ? outPort.dataType === 'frame' ? 'frame'
      : outPort.dataType === 'palette' ? 'palette'
      : outPort.dataType === 'color' ? 'color'
      : null
      : null
  // Frame previews fill the node width at the matrix aspect ratio; palette /
  // colour / wave previews use the fixed scope height.
  const framePreviewH = Math.max(
    FRAME_PREVIEW_MIN_HEIGHT,
    Math.round((BODY_CONTENT_W * gridH) / gridW),
  )
  /*
   * The LED output's own preview, drawn in the shape of the thing it drives.
   *
   * This node has no output port, so it never qualified for the generic
   * preview above — the one node whose whole job is "here is what goes to the
   * LEDs" showed nothing of them. It reads the same publish the hardware view
   * does, through the same component, so a ring draws a ring rather than a row
   * of cells standing in for one.
   */
  const outputShape = useMemo(() => {
    if (d.nodeType !== 'MatrixOutput') return null
    const form = outputForm(rawProps)
    const grid = outputGridDims(rawProps)
    if (form === 'ring') {
      return {
        cols: grid.width,
        rows: 1,
        // A square, but not a 224px one — the node already carries ~20
        // properties, the upload UI and a capacity meter.
        height: RING_PREVIEW_PX,
        width: RING_PREVIEW_PX,
        cellFill: LED_CELL_FILL,
        ring: {
          ledCount: grid.width,
          startAngle: ringStartAngle(rawProps),
          direction: ringDirection(rawProps),
        },
        corkscrew: null,
        frameThumbnail: false,
      }
    }
    if (form === 'corkscrew') {
      const diameter = corkscrewDiameterMm(rawProps)
      const physicalHeight = corkscrewHeightMm(rawProps)
      return {
        cols: grid.width,
        rows: 1,
        height: CORKSCREW_PREVIEW_H,
        width: Math.max(48, Math.min(160, Math.round(CORKSCREW_PREVIEW_H * diameter / physicalHeight))),
        cellFill: LED_CELL_FILL,
        ring: null,
        corkscrew: {
          ledCount: grid.width,
          turns: corkscrewTurns(rawProps),
          startAngle: corkscrewStartAngle(rawProps),
          direction: corkscrewDirection(rawProps),
        },
        frameThumbnail: false,
      }
    }
    const positioned = stringPositions(rawProps)
    if (positioned) {
      // A positioned string is drawn over the canvas it reads, at the canvas's
      // own aspect, so the curve of the string is the curve on screen.
      return {
        cols: grid.width,
        rows: 1,
        height: Math.max(FRAME_PREVIEW_MIN_HEIGHT, Math.round((BODY_CONTENT_W * positioned.canvasH) / positioned.canvasW)),
        width: null,
        cellFill: LED_CELL_FILL,
        ring: null,
        corkscrew: null,
        positions: positioned,
        frameThumbnail: false,
      }
    }
    if (form === 'strip') {
      // A string is already the same one-row frame shown by its upstream node.
      // Use the generic thumbnail's axis cap, aspect ratio and wrapper as well
      // as its emitter renderer; otherwise a long run becomes tall capsules
      // here while the exact same pixels are small dots at the source.
      const cols = Math.min(FRAME_PREVIEW_MAX_AXIS, grid.width)
      return {
        cols,
        rows: 1,
        height: Math.max(FRAME_PREVIEW_MIN_HEIGHT, Math.round(BODY_CONTENT_W / cols)),
        width: null,
        cellFill: LED_CELL_FILL,
        ring: null,
        corkscrew: null,
        frameThumbnail: true,
      }
    }
    return {
      cols: grid.width,
      rows: grid.height,
      height: Math.round((BODY_CONTENT_W * grid.height) / grid.width),
      width: null,
      cellFill: LED_CELL_FILL,
      ring: null,
      corkscrew: null,
      frameThumbnail: false,
    }
  }, [d.nodeType, rawProps])
  // Per-node opt-out of the live preview thumbnail (a small toggle button on
  // the preview itself), so a busy graph can be quieted node by node.
  const previewHidden = Boolean(rawProps.previewHidden)
  // The MusicLibrary node embeds the full library UI in its body, so it needs a
  // wider frame than the default node width.
  const isMusicLibrary = d.nodeType === 'MusicLibrary'
  const musicLibraryAnalyzing = useMusicStore((s) => s.entries.some((entry) => entry.status === 'analyzing'))
  // The Code node embeds a multi-line C++ editor, so it needs a wider frame.
  const isCode = d.nodeType === 'Code'
  // Formula Pattern and Expression embed the Code node's editor with their
  // parse error beneath it; Expression's vocabulary is the scalar one.
  const isFormulaNode = d.nodeType === 'FormulaPattern' || d.nodeType === 'Expression'
  const formulaError = d.nodeType === 'FormulaPattern' ? nodeFormulaError(String(props.formula ?? ''))
    : d.nodeType === 'Expression' ? scalarFormulaError(String(props.formula ?? ''))
    : null
  const signalKey = outPort ? `${id}:${outPort.id}` : null
  const categoryClass = CATEGORY_CLASS[d.category] ?? ''
  const categoryTag = CATEGORY_TAG[d.category] ?? 'MOD'
  const displayName = nodeDisplayLabel(d.nodeType, props, d.label)
  // A "BOARD 2" pill: which controller a part or output belongs to, shown
  // only once the project has more than one (docs/design/multi-board.md). A
  // pill rather than a title suffix, because the title clips to its width.
  // A network endpoint is anchored too, but only in the root graph: one
  // inside a group is part of a pattern no board owns.
  const boards = useBoardNodes()
  const inRootGraph = useGraphStore((s) => s.activeGraphId === ROOT_GRAPH_ID)
  const runsOnBoard = boards.length > 1 && inRootGraph && isNetworkEndpointNodeType(d.nodeType)
  const boardSuffix = boards.length > 1 && (isBoardAttachedNodeType(d.nodeType) || runsOnBoard)
    ? boardOrdinalLabel(boards, boardIdOf({ data: d } as StudioNodeT, boards[0].id, new Set(boards.map((board) => board.id))))
    : null
  // With several boards the canvas shows every board's nodes, while the
  // bench, Build Diagram and Upload show the active board's alone. A node the
  // active board does not compile is dimmed, so switching boards changes the
  // canvas too instead of leaving it the one view that did not notice.
  const activeBoardId = useUiStore((s) => s.activeBoardId)
  const onOtherBoard = useGraphStore((s) => boards.length > 1 && s.activeGraphId === ROOT_GRAPH_ID
    && !boardPartitionOf(s, activeBoardId).nodes.some((node) => node.id === id))
  const minimizedType = (outputs[0]?.dataType ?? inputs[0]?.dataType ?? 'control').toUpperCase()
  const minimizedTypeLine = def?.subcategory
    ? `${minimizedType} · ${def.subcategory.toUpperCase()}`
    : minimizedType
  const minimizedDescription = NODE_DESCRIPTIONS[d.nodeType] ?? d.label
  /*
   * The title bar says what this node is, on hover.
   *
   * Two nodes from the same family sit side by side with their names cut
   * short — "Player _" and "Player _" — and the first instinct is to hover the
   * title, which until now said nothing. The name is given in full because the
   * header is exactly where it gets truncated.
   */
  const headerTooltip = (NODE_DESCRIPTIONS[d.nodeType]
    ? `${displayName} — ${NODE_DESCRIPTIONS[d.nodeType]}`
    : displayName) + ' · Right-click for Help for this node'
  const showLiveNodeVisuals = uiEffectsEnabled

  useEffect(() => {
    if (!showLiveNodeVisuals || !signalKey) {
      applyNodeSignal(signalAuraRef.current, signalMeterRef.current, undefined)
      return
    }
    applyNodeSignal(signalAuraRef.current, signalMeterRef.current, usePreviewStore.getState().signals.get(signalKey))
    return usePreviewStore.subscribe((state) => {
      applyNodeSignal(signalAuraRef.current, signalMeterRef.current, state.signals.get(signalKey))
    })
  }, [showLiveNodeVisuals, signalKey])

  // Collapsing swaps the normal row handles for compact header handles. Tell
  // React Flow to remeasure them after the DOM has committed so every noodle
  // stays attached to its original port while the node changes height.
  useEffect(() => {
    const frame = window.requestAnimationFrame(() => updateNodeInternals(id))
    return () => window.cancelAnimationFrame(frame)
  }, [id, minimized, portLayoutKey, updateNodeInternals])

  return (
    <div
      ref={nodeRef}
      className={`${styles.node} ${minimized ? styles.nodeMinimized : ''} ${categoryClass} ${selected ? styles.nodeSelected : ''} ${focusState === 'dim' ? styles.nodeDim : focusState === 'active' ? styles.nodePath : ''} ${previewKind === 'frame' ? styles.nodeFrameSource : ''} ${flashing ? styles.nodeFlash : ''} ${isMusicLibrary && musicLibraryAnalyzing ? styles.nodeMusicAnalyzing : ''} ${micUnavailable ? styles.nodeDisabled : ''} ${onOtherBoard ? styles.nodeOtherBoard : ''}`}
      data-other-board={onOtherBoard || undefined}
      style={{
        width: NODE_WIDTH_OVERRIDES[d.nodeType],
        '--node-accent': accent,
      } as React.CSSProperties}
    >
      <span ref={signalAuraRef} className={styles.signalAura} aria-hidden="true" />
      <div className={styles.header} title={headerTooltip}>
        {minimized && compactInputs.map((input, index) => {
          const inputColor = portColor(input.dataType)
          const connectionHint = inputHint(input)
          return (
            <Handle
              key={`compact-input-${input.id}`}
              type="target"
              position={Position.Left}
              id={input.id}
              title={`${input.label} · ${input.dataType}${connectionHint ? ` — ${connectionHint.title}` : ''}`}
              role="button"
              tabIndex={index === 0 ? 0 : -1}
              isConnectable={!micUnavailable}
              aria-disabled={micUnavailable}
              aria-label={`Connect to ${displayName} ${input.label} input, ${input.dataType}${connectionHint ? `. ${connectionHint.aria}` : ''}. Press Enter or Space to ${sourceMap.has(input.id) ? 'replace the existing connection' : 'choose a source port'}.`}
              onKeyDown={activateHandleFromKeyboard}
              className={connectionHintClass(connectionHint)}
              style={{
                ...portHandleStyle(input.dataType, inputColor),
                top: `${((index + 1) / (compactInputs.length + 1)) * 100}%`,
                left: -8,
              }}
            />
          )
        })}
        {minimized && outputs.map((output, index) => {
          const outputColor = portColor(output.dataType)
          return (
            <Handle
              key={`compact-output-${output.id}`}
              type="source"
              position={Position.Right}
              id={output.id}
              title={`${output.label} · ${output.dataType}`}
              role="button"
              tabIndex={index === 0 && compactInputs.length === 0 ? 0 : -1}
              isConnectable={!micUnavailable}
              aria-disabled={micUnavailable}
              aria-label={`Connect from ${displayName} ${output.label} output, ${output.dataType}. Press Enter or Space to choose a destination port.`}
              onKeyDown={activateHandleFromKeyboard}
              style={{
                ...portHandleStyle(output.dataType, outputColor),
                top: `${((index + 1) / (outputs.length + 1)) * 100}%`,
                right: -8,
              }}
            />
          )
        })}
        <span className={styles.headerTitle}>{displayName}</span>
        <span className={styles.headerMeta}>
          {boardSuffix && <span className={styles.headerBoard} title={`On ${boardSuffix}`}>{boardSuffix.toUpperCase()}</span>}
          <span className={styles.headerTag}>{categoryTag}</span>
          {showLiveNodeVisuals && (
            <span ref={signalMeterRef} className={styles.headerMeter} aria-hidden="true">
              <span style={{ opacity: 'clamp(0.2, calc(var(--signal-energy) * 1.5), 1)' }} />
              <span style={{ opacity: 'clamp(0.12, calc((var(--signal-energy) - 0.18) * 1.8), 1)' }} />
              <span style={{ opacity: 'clamp(0.08, calc((var(--signal-energy) - 0.42) * 2.1), 1)' }} />
            </span>
          )}
        </span>
        <span className={styles.headerActions}>
          <button
            type="button"
            className={`nodrag nopan ${styles.headerAction}`}
            onPointerDown={(event) => event.stopPropagation()}
            onDoubleClick={(event) => event.stopPropagation()}
            onClick={(event) => {
              event.stopPropagation()
              setNodeMinimized(id, !minimized)
            }}
            title={minimized ? 'Restore node' : 'Minimize node'}
            aria-label={`${minimized ? 'Restore' : 'Minimize'} ${displayName} node`}
          >
            {minimized ? '□' : '−'}
          </button>
          <button
            type="button"
            className={`nodrag nopan ${styles.headerAction} ${styles.headerDelete}`}
            disabled={d.nodeType === 'Board'}
            onPointerDown={(event) => event.stopPropagation()}
            onDoubleClick={(event) => event.stopPropagation()}
            onClick={(event) => {
              event.stopPropagation()
              removeNodeCompletely(id)
            }}
            title={d.nodeType === 'Board' ? 'The controller board cannot be deleted' : 'Delete node'}
            aria-label={`Delete ${displayName} node`}
          >
            ×
          </button>
        </span>
      </div>
      {minimized && (
        <div className={styles.minimizedInfo}>
          <span className={styles.minimizedType} aria-label={`Node type: ${minimizedTypeLine}`}>
            {minimizedTypeLine}
          </span>
          <span className={styles.minimizedDescription}>{minimizedDescription}</span>
        </div>
      )}
      {!minimized && <div className={styles.body}>
        {micUnavailable && (
          <div className={styles.hardwareUnsupported} role="status">
            {micUnavailableMessage}
          </div>
        )}
        {isComment && (
          <textarea
            className={`nodrag ${styles.commentEditor}`}
            spellCheck={false}
            value={String(props.text ?? '')}
            placeholder="Note…"
            aria-label={`${displayName} comment text`}
            onWheelCapture={stopWheelWhileFocused}
            onChange={(e) => updateNodeProperty(id, 'text', e.target.value)}
          />
        )}
        {showLiveNodeVisuals && scopeSamples && <WaveScope samples={scopeSamples} />}
        {showLiveNodeVisuals && isBeatDetect && <BeatDetectBody nodeId={id} />}
        {showLiveNodeVisuals && isFFTAnalyzer && <FFTAnalyzerBody nodeId={id} bands={Number(props.bands ?? 24)} />}
        {d.nodeType === 'Audio' && <AudioCapabilityBody nodeId={id} sourceId={props.sourceId} />}
        {/* Hardware-input widgets are functional preview controls, not purely
            decorative FX, so keep them available even when UI FX are off. */}
        {isHardwareInput && <HardwareInputBody nodeId={id} nodeType={d.nodeType} resetOnPress={props.resetOnPress === true} partId={props.partId} maxLux={props.maxLux} deadzone={props.deadzone} />}
        {d.nodeType === 'ButtonBank' && <ButtonBankBody nodeId={id} />}
        {d.nodeType === 'IRRemoteInput' && <IRRemoteBody nodeId={id} />}
        {runsOnBoard && <RunsOnBoardPicker nodeId={id} />}
        {d.nodeType === 'WebRemoteInput' && <WebRemoteBody nodeId={id} inputHint={inputHint} />}
        {d.nodeType === 'HomeAssistantInput' && <HomeAssistantBody nodeId={id} />}
        {d.nodeType === 'ControlMap' && <PlayerControlsBody nodeId={id} />}
        {d.nodeType === 'DMXInput' && <DmxInputBody nodeId={id} />}
        {d.nodeType === 'DmxFixture' && <DmxFixtureBody nodeId={id} />}
        {d.nodeType === 'DdpInput' && <DdpInputBody nodeId={id} />}
        {d.nodeType === 'RTCInput' && <RtcInputBody nodeId={id} />}
        {(d.nodeType === 'NetworkRipple' || d.nodeType === 'StringParticles') && props.ledSource === 'match' && <LedMatchNote nodeId={id} />}
        {d.nodeType === 'MidiInput' && (
          <MidiInputBody
            nodeId={id}
            note={Math.round(Number(props.note ?? 60))}
            cc={Math.round(Number(props.cc ?? 1))}
            channel={midiChannel(props.channel)}
            din={midiUsesUart(props)}
          />
        )}
        {(d.nodeType === 'CustomPalette' || d.nodeType === 'Poline') && (
          <Suspense fallback={<BodyLoading />}>
            {d.nodeType === 'CustomPalette' && <CustomPaletteEditorBody nodeId={id} topPlacement />}
            {d.nodeType === 'Poline' && <PolineEditorBody nodeId={id} topPlacement />}
          </Suspense>
        )}
        {showLiveNodeVisuals && previewKind && outPort && d.nodeType !== 'CustomPalette' && d.nodeType !== 'Poline' && (
          previewHidden ? (
            <button
              type="button"
              className={`nodrag ${styles.previewToggleCollapsed}`}
              onClick={() => updateNodeProperty(id, 'previewHidden', false)}
              title="Show preview"
              aria-label="Show preview"
            >
              ▸ preview
            </button>
          ) : (
            <div data-surface="dark" className={styles.previewWrap}>
              <NodePreview
                nodeId={id}
                kind={previewKind}
                port={outPort.id}
                height={previewKind === 'frame' ? framePreviewH : undefined}
                cols={gridW}
                rows={gridH}
                valueOverride={palettePreviewOverride}
              />
              <button
                type="button"
                className={`nodrag ${styles.previewToggle}`}
                onClick={() => updateNodeProperty(id, 'previewHidden', true)}
                title="Hide preview"
                aria-label="Hide preview"
              >
                ▾
              </button>
            </div>
          )
        )}
        {partRender && (
          previewHidden ? (
            <button
              type="button"
              className={`nodrag ${styles.previewToggleCollapsed}`}
              onClick={() => updateNodeProperty(id, 'previewHidden', false)}
              title="Show part"
              aria-label="Show part"
            >
              ▸ part
            </button>
          ) : (
            <div data-surface="dark" className={styles.previewWrap}>
              <img
                className={styles.partThumb}
                src={partRender.src}
                alt={partRender.label}
                title={partRender.label}
                draggable={false}
              />
              <button
                type="button"
                className={`nodrag ${styles.previewToggle}`}
                onClick={() => updateNodeProperty(id, 'previewHidden', true)}
                title="Hide part"
                aria-label="Hide part"
              >
                ▾
              </button>
            </div>
          )
        )}
        {showLiveNodeVisuals && outputShape && (
          previewHidden ? (
            <button
              type="button"
              className={`nodrag ${styles.previewToggleCollapsed}`}
              onClick={() => updateNodeProperty(id, 'previewHidden', false)}
              title="Show preview"
              aria-label="Show preview"
            >
              ▸ preview
            </button>
          ) : (
            <div data-surface="dark" className={styles.previewWrap}>
              {outputShape.frameThumbnail ? (
                <NodePreview
                  nodeId={id}
                  kind="frame"
                  port="previewFrame"
                  height={outputShape.height}
                  cols={outputShape.cols}
                  rows={outputShape.rows}
                  ledValues
                />
              ) : (
                <div
                  className={`${styles.outputShape} ${outputShape.ring ? styles.outputShapeRing : ''} ${outputShape.corkscrew ? styles.outputShapeCorkscrew : ''}`}
                  style={{
                    height: outputShape.height,
                    width: outputShape.width ?? undefined,
                  }}
                >
                  <HardwareLedPreview
                    nodeId={id}
                    cols={outputShape.cols}
                    rows={outputShape.rows}
                    cellFill={outputShape.cellFill}
                    ring={outputShape.ring}
                    corkscrew={outputShape.corkscrew}
                    positions={outputShape.positions}
                    className={styles.outputShapeLeds}
                  />
                </div>
              )}
              <button
                type="button"
                className={`nodrag ${styles.previewToggle}`}
                onClick={() => updateNodeProperty(id, 'previewHidden', true)}
                title="Hide preview"
                aria-label="Hide preview"
              >
                ▾
              </button>
            </div>
          )
        )}
        {Array.from({ length: rowCount }).map((_, i) => {
          const input = inputs[i]
          const output = outputs[i]
          const inputColor = input ? portColor(input.dataType) : null
          const outputColor = output ? portColor(output.dataType) : null
          /*
           * An always-drawn input is still backed by a property, and an exposed
           * action row by its `actionInputs` entry, so either is a drop target
           * for the Touch node's add-control socket exactly as a hidden
           * property row is — tagged the same way, read off the DOM by
           * the canvas. Judged with this node's own properties and whether
           * the port is already driven, or the hint in the air would claim a
           * control is possible on a port that will refuse it on release.
           */
          const controllable = input
            && controllableInputsFor(d.nodeType).some((port) => port.id === input.id)
          const inputHint = input
            ? connectionTargetHint(d.nodeType, input, connectionDrag, controllable
              ? { properties: d.properties ?? {}, driven: sourceMap.has(input.id), wiredInputs: new Set(sourceMap.keys()) }
              : undefined)
            : null
          return (
            <div
              key={i}
              className={`${styles.portRow}${inputHint ? ` ${connectionHintClass(inputHint)}` : ''}`}
              data-property-input={controllable && input ? `${id}|${input.id}` : undefined}
              data-property-type={controllable && input ? input.dataType : undefined}
            >
              {input && inputColor && (
                <>
                  <Handle
                    type="target"
                    position={Position.Left}
                    id={input.id}
                    title={`${input.label} · ${input.dataType}${inputHint ? ` — ${inputHint.title}` : ''}`}
                    role="button"
                    tabIndex={i === 0 ? 0 : -1}
                    isConnectable={!micUnavailable}
                    aria-disabled={micUnavailable}
                    aria-label={`Connect to ${displayName} ${input.label} input, ${input.dataType}${inputHint ? `. ${inputHint.aria}` : ''}. Press Enter or Space to ${sourceMap.has(input.id) ? 'replace the existing connection' : 'choose a source port'}.`}
                    onKeyDown={activateHandleFromKeyboard}
                    className={connectionHintClass(inputHint)}
                    style={{ ...portHandleStyle(input.dataType, inputColor), top: '50%', left: -8 }}
                  />
                  {sparkPortId === input.id && <span className={styles.spark} />}
                </>
              )}
              <span className={styles.portLabel}>{input?.label ?? ''}</span>
              <span className={styles.portLabelRight}>{output?.label ?? ''}</span>
              {output && outputColor && (
                <Handle
                  type="source"
                  position={Position.Right}
                  id={output.id}
                  title={`${output.label} · ${output.dataType}`}
                  role="button"
                  tabIndex={i === 0 && !input ? 0 : -1}
                  isConnectable={!micUnavailable}
                  aria-disabled={micUnavailable}
                  aria-label={`Connect from ${displayName} ${output.label} output, ${output.dataType}. Press Enter or Space to choose a destination port.`}
                  onKeyDown={activateHandleFromKeyboard}
                  style={{ ...portHandleStyle(output.dataType, outputColor), top: '50%', right: -8 }}
                />
              )}
            </div>
          )
        })}

        {foldedOutputs > 0 && (
          <button
            type="button"
            className={`nodrag ${styles.outputFold}`}
            aria-expanded={showAllOutputs}
            onClick={() => setNodeOutputsShown(id, !showAllOutputs)}
            title={showAllOutputs ? 'Fold the less common outputs; wired ones stay' : 'Show every output this node has'}
          >
            {showAllOutputs ? 'Fewer outputs' : `${foldedOutputs} more output${foldedOutputs === 1 ? '' : 's'}`}
          </button>
        )}

        <Suspense fallback={<BodyLoading />}>
          {d.nodeType === 'MusicLibrary' && <MusicLibraryNodeBody />}
          {d.nodeType === 'PerformanceGenerator' && <PerformanceGeneratorBody nodeId={id} />}
          {d.nodeType === 'Image' && <ImageNodeBody nodeId={id} />}
          {(d.nodeType === 'Text' || d.nodeType === 'ClockDisplay') && props.font === CUSTOM_FONT_ID && <TextFontNodeBody nodeId={id} />}
          {d.nodeType === 'SDVideo' && <SdVideoNodeBody nodeId={id} />}
          {d.nodeType === 'Board' && <BoardNodeBody nodeId={id} />}
          {d.nodeType === 'Wireframe3D' && props.model === 'custom' && <Wireframe3DNodeBody nodeId={id} />}
          {d.nodeType === 'TransportDisplay' && <TransportDisplayNodeBody nodeId={id} />}
          {d.nodeType === 'InfoDisplay' && <InfoDisplayNodeBody nodeId={id} />}
          {d.nodeType === 'SegmentDisplay' && <SegmentDisplayNodeBody nodeId={id} />}
          {d.nodeType === 'PowerSwitchOutput' && <PowerSwitchNodeBody nodeId={id} partId={rawProps.partId} loadType={rawProps.loadType} />}
          {d.nodeType === 'StereoVuMeter' && <StereoVuMeterNodeBody nodeId={id} />}
          {d.nodeType === 'TouchInput' && <TouchCalibrationBody nodeId={id} />}
          {d.nodeType === DEBUG_NODE_TYPE && <DebugNodeBody nodeId={id} />}

          {d.nodeType === 'PatternCollection' && <PatternCollectionBody nodeId={id} />}
          {(d.nodeType === 'PatternSlideshow' || d.nodeType === 'PatternMaster') && <SequenceBody nodeId={id} />}
          {d.nodeType === 'Transition' && <TransitionPickerBody nodeId={id} />}
          {d.nodeType === 'TransitionPool' && <TransitionSetBody nodeId={id} />}
          {d.nodeType === 'PaletteBank' && <PaletteBankBody nodeId={id} />}


        </Suspense>

        {isCode && (
          <>
            <div className={styles.codeLabel}>Global</div>
            <textarea
              className={`nodrag ${styles.codeEditor}`}
              style={{ minHeight: 56 }}
              spellCheck={false}
              value={String(props.globalCode ?? '')}
              placeholder="// file scope: helpers, palettes, persistent vars"
              aria-label={`${displayName} global code`}
              onWheelCapture={stopWheelWhileFocused}
              onChange={(e) => updateNodeProperty(id, 'globalCode', e.target.value)}
            />
            <div className={styles.codeLabel}>Loop</div>
            <textarea
              className={`nodrag ${styles.codeEditor}`}
              spellCheck={false}
              value={String(props.code ?? '')}
              placeholder="// loop body — runs each frame, writes into leds[]"
              aria-label={`${displayName} loop code`}
              onWheelCapture={stopWheelWhileFocused}
              onChange={(e) => updateNodeProperty(id, 'code', e.target.value)}
            />
            <CodeError nodeId={id} />
          </>
        )}

        {isFormulaNode && (
          <>
            <div className={styles.codeLabel}>Formula</div>
            <textarea
              className={`nodrag ${styles.codeEditor}`}
              style={{ minHeight: 56 }}
              spellCheck={false}
              value={String(props.formula ?? '')}
              placeholder={d.nodeType === 'Expression' ? 'sin(t)*0.5+0.5' : 'sin(x*6+t)*0.5+0.5'}
              aria-label={`${displayName} formula`}
              aria-invalid={formulaError ? 'true' : undefined}
              disabled={bakeLocked}
              onWheelCapture={stopWheelWhileFocused}
              onChange={(e) => updateNodeProperty(id, 'formula', e.target.value)}
            />
            {formulaError && <div className={styles.codeErr} title={formulaError}><Icon name="warning" size={12} /> {formulaError}</div>}
          </>
        )}

        <LivePropertyControls
          nodeId={id}
          nodeType={d.nodeType}
          nodeLabel={d.label}
          rawProps={rawProps}
          props={props}
          sourceMap={sourceMap}
          exposedInputIds={exposedInputIds}
          uiEffectsEnabled={uiEffectsEnabled}
          locked={bakeLocked || micUnavailable}
          editable={editable}
          swatches={swatches}
          isGroupInput={isGroupInput}
          showClamp={showClamp}
          showBypass={showBypass}
          showSetDefault={showSetDefault}
          isCustomDefault={isCustomDefault}
          updateNodeProperty={updateNodeProperty}
          updateNodeProperties={updateNodeProperties}
          setGroupInputRole={setGroupInputRole}
          groupPortWired={groupPortWired}
          pinnedKeys={pinnedKeys}
          pinProperty={pinProperty}
          unpinProperty={unpinProperty}
        />

        {PREVIEW_NOTES[d.nodeType] && (
          <div className={styles.previewNote} title={PREVIEW_NOTES[d.nodeType].title}>
            ⓘ {PREVIEW_NOTES[d.nodeType].text}
          </div>
        )}
      </div>}
      {showDebugSocket && (
        <Handle
          type="source"
          position={Position.Bottom}
          id={DEBUG_SOURCE_HANDLE}
          title="Debug · wire to a Debug node to test this part"
          role="button"
          tabIndex={-1}
          aria-label={`Connect from ${displayName} Debug socket. Press Enter or Space to choose a Debug node.`}
          onKeyDown={activateHandleFromKeyboard}
          style={{ ...portHandleStyle(DEBUG_DATA_TYPE, portColor(DEBUG_DATA_TYPE)), bottom: -7, left: '50%' }}
        />
      )}
    </div>
  )
}

/**
 * One node that throws while drawing (a malformed save, a body that meets data
 * it never expected) shows its own notice instead of taking the whole canvas
 * down with it. A change to the node's data, such as an undo, clears it.
 */
function GuardedStudioNode(props: StudioNodeProps) {
  const label = typeof props.data?.label === 'string' && props.data.label.trim() !== '' ? props.data.label : 'This node'
  return (
    <ErrorBoundary label={label} resetKey={props.data}>
      <StudioNode {...props} />
    </ErrorBoundary>
  )
}

export default memo(GuardedStudioNode)
