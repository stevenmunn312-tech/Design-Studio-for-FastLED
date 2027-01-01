import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react'
import {
  enterDisplayHistoryScope,
  leaveDisplayHistoryScope,
  rootGraphEdges,
  rootGraphNodes,
  connectTemplateControls,
  useGraphStore,
  type StudioEdge,
} from '../../state/graphStore'
import {
  DISPLAY_WIDGET_LIBRARY,
  displaySourceFieldsForWidget,
  displayWidgetBoundField,
  displayWidgetSourceOnlyField,
  displayWidgetTakesValue,
  displayWidgetGlyphId,
  displayWidgetPorts,
  displayControlStartValue,
  DISPLAY_SCREEN_INPUT_ID,
  displayControlRestValue,
  displayWidgetIsBound,
  displayWidgetShowsLabel,
  type DisplayWidgetPortRole,
  type DisplayWidgetPropertyDefinition,
} from '../../state/displays/displayRegistry'
import {
  addDisplayScreen,
  addDisplayWidget,
  adoptDisplayWidgets,
  canAddDisplayScreen,
  duplicateDisplayScreen,
  editingDisplayScreenId,
  moveDisplayScreen,
  removeDisplayScreen,
  renameDisplayScreen,
  alignDisplayWidgets,
  constrainDisplayWidgetBounds,
  displayContainerChildren,
  displayLayoutIssues,
  displayLiveTextWidgets,
  displayWidgetsWithChildren,
  distributeDisplayWidgets,
  duplicateDisplayWidgets,
  displayWidgetLimitMessage,
  displayWidgetRoom,
  pasteDisplayWidgets,
  resizeDisplayDocument,
  removeDisplayWidgets,
  restackDisplayWidgets,
  translateDisplayWidgets,
  unplaceDisplayWidgets,
  updateDisplayWidget,
  type DisplayLayoutIssue,
  type DisplayRestack,
} from '../../state/displays/displayEditor'
import {
  DISPLAY_DOCUMENT_LIMITS,
  displayScreens,
  displayWidgetParent,
  isPlacedWidget,
  displayWidgetScreenId,
  placedWidgets,
  screenWidgets,
  type DisplayBounds,
  type DisplayDocument,
  type DisplayOrientation,
  type DisplayWidget,
  type DisplayWidgetType,
} from '../../state/displays/displayDocument'
import {
  resolveDisplayThemeTokens,
} from '../../state/displays/displayTheme'
import {
  applyDisplayTemplate,
  displayTemplatesForSource,
  templateComposition,
  type DisplayTemplate,
  displayTemplate,
  type DisplayTemplateId,
} from '../../state/displays/displayTemplates'
import {
  displayAssetUrl,
  displayAsset,
  displayAssetsByCategory,
  displayAssetsForSlot,
  displayControlsForTheme,
  type DisplayAssetEntry,
} from '../../state/displays/displayAssets'
import {
  DISPLAY_THEME_PRESETS,
  applyDisplayThemePreset,
  displayThemeBackgroundFor,
  displayThemePreset,
  phoneBackgroundAssetId,
} from '../../state/displays/displayThemePresets'
import {
  isPhoneDocument, PHONE_CANVAS, PHONE_TEXT_MAX, phoneEditRefusal, phoneWidgetGroup, resizePhoneDocument,
} from '../../state/displays/phoneDocument'
import { phoneLiveInputs, phoneLiveItems, phoneLiveRefusal } from '../../state/displays/phoneLive'
import { DISPLAY_SIGNAL_KINDS, DISPLAY_SOURCE_LABELS, type DisplaySignalKind } from '../../state/displays/displaySignal'
import { nodeDisplayLabel } from '../../state/nodeLibrary'
import { parseWebRemotePortId, WEB_REMOTE_LABEL_MAX } from '../../state/peripherals/webRemote'
import {
  documentDisplaySourceKind, documentDisplaySourceLabel, mountedPanelGeometry, panelsNamingDocument,
  panelsShowingDocument, phoneRemoteFor,
} from '../../state/displays/mountedDisplays'
import { displayWidgetTargetRangeRepair } from '../../state/displays/displayControlRangeRepair'
import { displayDensityLimits, displayPxToMm } from '../../state/displays/displayDensity'
import {
  controlDestination,
  controlDestinationLabel,
  displayControlEdges,
  displayControlInertMessage,
  displayControlInitialValues,
  displayControlWires,
  displayControlWiresInertReason,
  displayWidgetWires,
  placeTouchControlIn,
} from '../../state/player/wireFirstControls'
import { DISPLAY_SOURCE_FROM_GRAPH } from '../../state/displays/displaySourceFields'
import { useUiStore } from '../../state/uiStore'
import DisplayWidgetPreview from './DisplayWidgetPreview'
import { PhonePageControls, PhoneFoldGuide } from './PhoneCanvasControls'
import { PhonePreview } from '../Canvas/bodies/PhonePreview'
import ClampedNumberInput from '../Canvas/ClampedNumberInput'
import { boundsFieldRange, propertyFieldRange } from './inspectorRanges'
import {
  displayBackgroundStyle as backgroundStyle,
  displayThemeVariables as editorVariables,
  displayWidgetClipStyle,
  displayWidgetThemeVariables as widgetThemeVariables,
} from './displayPreviewStyles'
import { customDisplayLvglPoolWarning } from '../../codegen/displays/customDisplayLvglPool'
import styles from './DisplayEditor.module.css'

type Gesture = {
  widgetId: string
  widgetIds: string[]
  kind: 'move' | 'resize'
  pointerId: number
  start: { x: number; y: number }
  bounds: DisplayBounds
  document: DisplayDocument
}

let displayWidgetClipboard: DisplayWidget[] = []
// A paste from a phone page keeps a group's layout on a panel too.
let displayClipboardFromPhone = false

const CONTROL_LABELS: Readonly<Record<string, string>> = {
  'play-pause': 'Play / Pause',
  previous: 'Previous track',
  next: 'Next track',
  volume: 'Volume',
  'volume-up': 'Volume up',
  'volume-down': 'Volume down',
  'led-toggle': 'LED power',
  brightness: 'Brightness',
  'brightness-up': 'Brightness up',
  'brightness-down': 'Brightness down',
  'pattern-select': 'Pattern select',
  'pattern-previous': 'Previous pattern',
  'pattern-next': 'Next pattern',
  confirm: 'Confirm',
  shuffle: 'Shuffle',
  'auto-advance': 'Auto advance',
  freeze: 'Freeze',
}

const TOGGLE_CONTROL_ICONS = new Set(['play-pause', 'led-toggle', 'shuffle', 'auto-advance', 'freeze'])

function issuesForWidget(issues: readonly DisplayLayoutIssue[], widgetId: string): DisplayLayoutIssue[] {
  return issues.filter((issue) => issue.widgetId === widgetId || issue.otherWidgetId === widgetId)
}

function validationAnnouncement(issues: readonly DisplayLayoutIssue[]): string {
  if (issues.length === 0) return 'Layout valid.'
  return `${issues.length} layout ${issues.length === 1 ? 'issue' : 'issues'}. ${issues.map((issue) => issue.message).join(' ')}`
}

/** A widget's ports. A phone page's controls only send. */
function listedPortRoles(document: DisplayDocument, type: DisplayWidgetType): readonly DisplayWidgetPortRole[] {
  const ports = DISPLAY_WIDGET_LIBRARY[type].portRoles
  return isPhoneDocument(document) ? ports.filter((port) => port.role !== 'set') : ports
}

/**
 * The fields a widget on a phone page can read. With nothing wired into the
 * remote's Display input these are the fields of every source, each named with
 * the sources that have it: the input is only there once a widget reads one.
 */
function phoneSourceFields(kind: DisplaySignalKind | null, sourceLabel: string, type: DisplayWidgetType): { id: string; label: string }[] {
  if (kind) return displaySourceFieldsForWidget(kind, type).map(({ id, label }) => ({ id, label: `${sourceLabel} ${label}` }))
  const fields = new Map<string, { label: string; sources: string[] }>()
  for (const source of DISPLAY_SIGNAL_KINDS) {
    for (const { id, label } of displaySourceFieldsForWidget(source, type)) {
      const field = fields.get(id) ?? { label, sources: [] }
      field.sources.push(DISPLAY_SOURCE_LABELS[source])
      fields.set(id, field)
    }
  }
  return [...fields].map(([id, { label, sources }]) => ({ id, label: `${label} (${sources.join(' or ')})` }))
}

function widgetAnnouncement(
  document: DisplayDocument,
  widgetId: string | null,
  issues: readonly DisplayLayoutIssue[] = [],
): string {
  const widget = document.widgets.find((entry) => entry.id === widgetId)
  if (!widget) return 'No widget selected.'
  const ports = listedPortRoles(document, widget.type)
    .map((port) => `${port.direction} ${port.dataType} ${port.role}`)
    .join(', ')
  // A connected widget has no position to read out until it is placed.
  if (!isPlacedWidget(widget)) {
    return `${widget.label || widget.type}. ${widget.type}. Connected, not yet placed. Ports: ${ports}.`
  }
  const { x, y, width, height } = widget.bounds
  const widgetIssues = issuesForWidget(issues, widget.id)
  const validation = widgetIssues.length > 0
    ? ` ${widgetIssues.length} validation ${widgetIssues.length === 1 ? 'issue' : 'issues'}: ${widgetIssues.map((issue) => issue.message).join(' ')}`
    : ' No validation issues.'
  return `${widget.type}, ${widget.label}. Position ${x}, ${y}. Size ${width} by ${height}. ${ports || 'No graph ports'}.${validation}`
}

function selectionAnnouncement(
  document: DisplayDocument,
  widgetIds: readonly string[],
  issues: readonly DisplayLayoutIssue[] = [],
): string {
  if (widgetIds.length === 0) return 'No widget selected.'
  if (widgetIds.length === 1) return widgetAnnouncement(document, widgetIds[0], issues)
  const selectedIssues = issues.filter((issue) => (
    widgetIds.includes(issue.widgetId) || (issue.otherWidgetId ? widgetIds.includes(issue.otherWidgetId) : false)
  ))
  return `${widgetIds.length} widgets selected. ${validationAnnouncement(selectedIssues)}`
}

/** What a restack did, for the announcement. */
const RESTACKED: Readonly<Record<DisplayRestack, string>> = {
  front: 'brought to the front',
  forward: 'brought forward',
  backward: 'sent backward',
  back: 'sent to the back',
}

/** Widget properties that set the value range rather than the look. */
const RANGE_PROPERTY_KEYS: ReadonlySet<string> = new Set(['min', 'max', 'step', 'initial', 'scale'])

/** A port's data type, in the words the inspector uses beside it. */
const DATA_TYPE_WORDS: Readonly<Record<string, string>> = {
  bool: 'on/off',
  float: 'a number',
  int: 'a number',
  string: 'text',
  color: 'a colour',
}

/**
 * What one port does, as a sentence rather than as "output · bool": a reading
 * arrives on the screen, a touch leaves it, and Set lets the graph move a
 * control that a finger also moves.
 */
function portSentence(port: DisplayWidgetPortRole): string {
  const what = DATA_TYPE_WORDS[port.dataType] ?? port.dataType
  if (port.role === 'out') return `Sends ${what} when touched`
  if (port.role === 'set') return `Can be set to ${what} by the graph`
  return `Shows ${what}`
}

/**
 * A phone control's label. The page stores it trimmed, and a blank one as its
 * type and number, so what is being typed is kept here alone, until the field
 * is left or the design changes some other way, as Undo changes it.
 */
function PhoneLabelField({ label, document, onLabel }: {
  label: string
  document: DisplayDocument
  /** Stores the label, and returns the design as stored. */
  onLabel: (label: string) => DisplayDocument
}) {
  const [typed, setTyped] = useState<{ text: string; document: DisplayDocument } | null>(null)
  if (typed && typed.document !== document) setTyped(null)
  return (
    <input
      value={typed?.document === document ? typed.text : label}
      maxLength={WEB_REMOTE_LABEL_MAX}
      onChange={(event) => setTyped({ text: event.target.value, document: onLabel(event.target.value) })}
      onBlur={() => setTyped(null)}
    />
  )
}

export default function DisplayEditor() {
  const view = useUiStore((state) => state.designWorkspaceView)
  const fitViewRequest = useUiStore((state) => state.fitViewRequest)
  const closeDisplayWorkspace = useUiStore((state) => state.closeDisplayWorkspace)
  const openLiveTouchScreen = useUiStore((state) => state.openLiveTouchScreen)
  const revealGraphEdges = useUiStore((state) => state.revealGraphEdges)
  const revealGraphNodes = useUiStore((state) => state.revealGraphNodes)
  const requestConfirm = useUiStore((state) => state.requestConfirm)
  const focusNode = useGraphStore((state) => state.focusNode)
  const displayId = view.kind === 'display' ? view.displayId : ''
  const persisted = useGraphStore((state) => state.displayDocuments[displayId])
  const setDisplayDocument = useGraphStore((state) => state.setDisplayDocument)
  const updateNodeProperty = useGraphStore((state) => state.updateNodeProperty)
  // The panel this design is drawn for. It states the size, so the editor
  // names it and offers the way back to it rather than leaving the author to
  // find it on the canvas (HW-07).
  const mountedPanel = useGraphStore((state) => (displayId
    ? panelsShowingDocument(displayId, rootGraphNodes(state))[0]
    : undefined))
  // The Web Remote whose phone page this is. A page has no panel, so everything
  // that asks for glass above and below finds none.
  const phoneRemote = useGraphStore((state) => phoneRemoteFor(displayId, rootGraphNodes(state)))
  const isPhone = isPhoneDocument(persisted)
  const owner = isPhone ? phoneRemote : mountedPanel
  const ownerLabel = isPhone && phoneRemote
    ? nodeDisplayLabel(phoneRemote.data.nodeType, phoneRemote.data.properties, phoneRemote.data.label)
    : String(owner?.data.label ?? (isPhone ? 'Web Remote' : 'TFT Display'))
  // The panel's Enabled state, said in the header: the property is on the
  // node, and a design edited for a panel that is switched off, or wired to a
  // control, should say so where the design is.
  const panelEnabled = useGraphStore((state) => {
    if (!mountedPanel) return null
    const wired = rootGraphEdges(state).some((edge) => edge.target === mountedPanel.id && edge.targetHandle === 'enabled')
    if (wired) return 'wired'
    return mountedPanel.data.properties.enabled === false ? 'off' : 'on'
  })
  /*
   * What the panel this design sits on is showing.
   *
   * A widget can read a field of that source instead of drawing a cable, so
   * the inspector needs the source's field list. Nothing wired means no fields,
   * which is the honest answer: the widget keeps its own text until a source
   * arrives.
   */
  const sourceKind = useGraphStore((state) => (displayId
    ? documentDisplaySourceKind(displayId, rootGraphNodes(state), rootGraphEdges(state))
    : null))
  // The node's own name, not the kind's: two node types publish the player
  // envelope, and this label is read beside the field the author is binding.
  const sourceLabel = useGraphStore((state) => (displayId
    ? documentDisplaySourceLabel(displayId, rootGraphNodes(state), rootGraphEdges(state))
    : ''))
  // A round glass is a fact of the panel's part, not of the drawing.
  const roundGlass = useGraphStore((state) => {
    const panel = displayId ? panelsShowingDocument(displayId, rootGraphNodes(state))[0] : undefined
    return Boolean(panel && mountedPanelGeometry(panel.data.properties)?.controller.round)
  })
  // The wires into the panels showing this design, or into the remote whose
  // page it is, as one string so the selector is stable.
  const panelInputHandles = useGraphStore((state) => {
    if (!displayId) return ''
    const nodes = rootGraphNodes(state)
    const panels = new Set([...panelsShowingDocument(displayId, nodes), phoneRemoteFor(displayId, nodes)].map((panel) => panel?.id))
    return rootGraphEdges(state)
      .flatMap((edge) => (panels.has(edge.target) && edge.targetHandle ? [edge.targetHandle] : []))
      .sort().join('\n')
  })
  const wiredHandles = useMemo(() => new Set(panelInputHandles.split('\n')), [panelInputHandles])
  const templates = displayTemplatesForSource(sourceKind, persisted
    ? { ...persisted.designSize, round: roundGlass }
    : undefined)
  const viewportRef = useRef<HTMLDivElement>(null)
  const gesture = useRef<Gesture | null>(null)
  const [draft, setDraft] = useState<DisplayDocument | null>(persisted ?? null)
  const draftRef = useRef<DisplayDocument | null>(persisted ?? null)
  const [selectedIds, setSelectedIds] = useState<string[]>([])
  // The screen of the design being drawn. Kept by id, so reordering the
  // screens keeps the author on the one they were drawing.
  const [screenChoice, setScreenChoice] = useState<string | null>(null)
  const [zoom, setZoom] = useState(1)
  // This picker chooses the icon *set*, while the Screen theme in the
  // inspector controls colour tokens. Keeping them separate lets an author
  // audition a control family without unexpectedly repainting their screen.
  const [controlThemeId, setControlThemeId] = useState(() => DISPLAY_THEME_PRESETS[0]?.id ?? '')
  const [announcement, setAnnouncement] = useState('Display editor opened.')
  // Set when the author chooses to build widget by widget, so the start card
  // stops covering the screen they are about to fill. Per visit on purpose:
  // reopening an empty screen offers the templates again.
  const [startDismissed, setStartDismissed] = useState(false)
  // Why the last edit of a phone page was refused, or which wires the last one
  // removed, until the design changes.
  const [notice, setNotice] = useState<{ text: string; document: DisplayDocument | undefined } | null>(null)
  if (notice && notice.document !== persisted) setNotice(null)
  const [phonePreviewOpen, setPhonePreviewOpen] = useState(false)
  // Closed with its remote or design, so an undo does not open it again.
  if (phonePreviewOpen && (!phoneRemote || !persisted)) setPhonePreviewOpen(false)
  const firstWidgetButtonRef = useRef<HTMLButtonElement>(null)
  const graphNodes = useGraphStore((state) => rootGraphNodes(state))
  const graphEdges = useGraphStore((state) => rootGraphEdges(state))
  const targetRangeRepair = useMemo(() => {
    const current = draft ?? persisted
    if (!displayId || selectedIds.length !== 1 || !current) return null
    const widget = current.widgets.find((entry) => entry.id === selectedIds[0])
    return widget
      ? displayWidgetTargetRangeRepair(displayId, widget, graphNodes, graphEdges)
      : null
  }, [displayId, draft, graphEdges, graphNodes, persisted, selectedIds])
  /*
   * The one thing each control on this screen drives, for the Connected
   * group's captions. Whether it is wired at all is `displayControlWires`.
   */
  const controlEdges = useMemo(
    () => (displayId ? displayControlEdges(displayId, graphNodes, graphEdges) : new Map<string, StudioEdge>()),
    [displayId, graphEdges, graphNodes],
  )

  useEffect(() => {
    if (!displayId) return
    enterDisplayHistoryScope(displayId)
    return () => leaveDisplayHistoryScope(displayId)
  }, [displayId])

  useEffect(() => {
    if (!gesture.current) {
      draftRef.current = persisted ?? null
      setDraft(persisted ?? null)
      if (persisted) {
        setSelectedIds((ids) => ids.filter((id) => persisted.widgets.some((widget) => widget.id === id)))
      }
    }
  }, [persisted])

  const document = draft ?? persisted
  // What the glass this design is drawn for allows: how big a control must
  // be to hit and text to read, from the panel's measured size and touch.
  const panelPartId = String(mountedPanel?.data.properties.partId ?? '')
  const densityLimits = useMemo(() => (panelPartId ? displayDensityLimits(panelPartId) : null), [panelPartId])
  // Text the graph supplies cannot be measured, so a round glass judges its box.
  const liveText = useMemo(() => (document ? displayLiveTextWidgets(document, wiredHandles) : new Set<string>()), [document, wiredHandles])
  const issues = useMemo(() => document ? displayLayoutIssues(document, 'touch-tft', densityLimits, roundGlass, liveText) : [], [document, densityLimits, roundGlass, liveText])
  // The screen library's fixed pool, as this design alone would fill it.
  const poolWarning = useMemo(() => document && !isPhone ? customDisplayLvglPoolWarning([document]) : null, [document, isPhone])
  const issuesByWidget = useMemo(() => new Map(document?.widgets.map((widget) => (
    [widget.id, issuesForWidget(issues, widget.id)]
  )) ?? []), [document, issues])
  const geometryIssueIds = useMemo(() => new Set(issues.flatMap((issue) => (
    issue.code === 'collision' || issue.code === 'separation' ? [issue.widgetId, issue.otherWidgetId ?? ''] : []
  ))), [issues])

  const displayWidth = document?.designSize.width ?? 0
  const displayHeight = document?.designSize.height ?? 0
  const fit = useCallback(() => {
    if (!displayWidth || !displayHeight || !viewportRef.current) return
    const { clientWidth, clientHeight } = viewportRef.current
    const next = Math.min(2, Math.max(0.35, Math.min(
      (clientWidth - 96) / displayWidth,
      (clientHeight - 96) / displayHeight,
    )))
    setZoom(next)
  }, [displayHeight, displayWidth])

  useEffect(() => { fit() }, [fit, fitViewRequest.nonce])

  useEffect(() => {
    if (!persisted) closeDisplayWorkspace()
  }, [closeDisplayWorkspace, persisted])

  // A baked background is offered only at the document's own resolution: the
  // pack ships one per shape per theme, and stretching a 240x320 image across a
  // 320x240 screen is not a choice worth offering. A phone page takes each
  // theme's portrait one, which covers the canvas.
  const backgroundChoices = useMemo(() => (isPhone
    ? DISPLAY_THEME_PRESETS.flatMap((preset) => displayAsset(phoneBackgroundAssetId(preset.id) ?? '') ?? [])
    : document
      ? displayAssetsByCategory('background').filter((asset) => (
        asset.width === document.designSize.width && asset.height === document.designSize.height
      ))
      : []), [document, isPhone])

  if (!document) return null

  const screens = displayScreens(document)
  const currentScreenId = editingDisplayScreenId(document, screenChoice)
  const currentScreenIndex = Math.max(0, screens.findIndex((screen) => screen.id === currentScreenId))
  const currentScreen = screens[currentScreenIndex]
  // The pixels this view draws and edits: the screen being drawn, only.
  const onScreen = screenWidgets(document, currentScreenId)

  /** Store an edit. The draft takes it as stored, so it never holds what the store does not. */
  const commit = (next: DisplayDocument, message?: string) => {
    setDisplayDocument(next)
    const stored = useGraphStore.getState().displayDocuments[next.displayId] ?? next
    draftRef.current = stored
    setDraft(stored)
    if (message) setAnnouncement(message)
    return stored
  }

  /** Say why nothing happened. A phone page shows the reason as well as announcing it. */
  const refuse = (reason: string) => {
    setAnnouncement(reason)
    if (isPhone) setNotice({ text: reason, document: persisted })
  }

  /** Store a change of what a widget reads, and say when a wire went with the input it used. */
  const commitReads = (next: DisplayDocument) => {
    const before = rootGraphEdges(useGraphStore.getState())
    const stored = commit(next)
    const kept = new Set(rootGraphEdges(useGraphStore.getState()).map((edge) => edge.id))
    const lost = before.filter((edge) => !kept.has(edge.id)).length
    if (lost === 0) return
    const text = lost === 1
      ? '1 connection was removed with the input it used. Undo brings it back.'
      : `${lost} connections were removed with the inputs they used. Undo brings them back.`
    setAnnouncement(text)
    setNotice({ text, document: stored })
  }

  const select = (widgetId: string | null, additive = false) => {
    const next = widgetId === null
      ? []
      : additive
        ? selectedIds.includes(widgetId)
          ? selectedIds.filter((id) => id !== widgetId)
          : [...selectedIds, widgetId]
        : [widgetId]
    setSelectedIds(next)
    setAnnouncement(selectionAnnouncement(document, next, issues))
  }

  /** Why the design cannot take these widgets as well, or null when it can. Every add asks here. */
  const addRefusal = (adding: readonly Pick<DisplayWidget, 'type' | 'properties'>[]): string | null => {
    if (isPhone) return phoneEditRefusal(document, adding, wiredHandles)
    return adding.length > displayWidgetRoom(document) ? displayWidgetLimitMessage(document, adding.length) : null
  }

  /** Whether there is room for these widgets; says why not when there is not. */
  const roomFor = (adding: readonly Pick<DisplayWidget, 'type' | 'properties'>[]) => {
    const reason = addRefusal(adding)
    if (reason === null) return true
    refuse(reason)
    return false
  }

  const add = (type: DisplayWidgetType) => {
    if (!roomFor([{ type, properties: {} }])) return
    const next = addDisplayWidget(document, type, currentScreenId)
    const widget = next.widgets.at(-1)!
    commit(next, widget.bounds
      ? `${widget.type} added at ${widget.bounds.x}, ${widget.bounds.y}.`
      : `${widget.type} added.`)
    setSelectedIds([widget.id])
  }

  /**
   * Move a connected control out of the group and onto the screen.
   *
   * The widget is not created here — it was created the moment its wire was
   * dropped on a property. It only gains bounds, which is the entire
   * difference between waiting and live.
   */
  const place = (widgetId: string) => {
    // Through the same helper Graph Health's repair uses, so a control placed
    // from the group and one placed from the drawer land in the same rectangle
    // and adopt their target's range on the same terms.
    const next = placeTouchControlIn(document, displayId, widgetId, graphNodes, graphEdges, currentScreenId)
    if (next === document) return
    const widget = next.widgets.find((entry) => entry.id === widgetId)!
    commit(next, widgetAnnouncement(next, widgetId, displayLayoutIssues(next, 'touch-tft', densityLimits, roundGlass, liveText)))
    setSelectedIds([widget.id])
  }

  const addControlIcon = (asset: DisplayAssetEntry) => {
    const iconName = asset.id.split(':').at(-1) ?? 'Control'
    const type: DisplayWidgetType = TOGGLE_CONTROL_ICONS.has(iconName)
      ? 'Toggle'
      : 'Button'
    if (!roomFor([{ type, properties: {} }])) return
    const next = addDisplayWidget(document, type, currentScreenId, { assetId: asset.id, presentation: 'icon' })
    const widget = next.widgets.at(-1)!
    const label = CONTROL_LABELS[iconName] ?? iconName
    const configured: DisplayDocument = {
      ...next,
      widgets: [...next.widgets.slice(0, -1), { ...widget, label }],
    }
    const added = configured.widgets.at(-1)!
    commit(configured, added.bounds
      ? `${asset.label} control added at ${added.bounds.x}, ${added.bounds.y}.`
      : `${asset.label} control added.`)
    setSelectedIds([added.id])
  }

  const backgroundChoice = document?.theme.background.kind === 'image'
    ? document.theme.background.assetId
    : document?.theme.background.kind ?? 'solid'

  const setBackground = (choice: string) => {
    if (!document) return
    const current = document.theme.background
    if (choice === 'solid') {
      commit({ ...document, theme: { ...document.theme, background: { kind: 'solid', color: document.theme.surfaceColor } } }, 'Background set to a solid colour.')
      return
    }
    if (choice === 'gradient') {
      commit({
        ...document,
        theme: {
          ...document.theme,
          background: current.kind === 'gradient' ? current : {
            kind: 'gradient',
            startColor: document.theme.surfaceColor,
            endColor: document.theme.background.kind === 'solid' ? document.theme.background.color : '#080b12',
            direction: 'vertical',
          },
        },
      }, 'Background set to a gradient.')
      return
    }
    const asset = displayAsset(choice)
    if (!asset) return
    commit({ ...document, theme: { ...document.theme, background: { kind: 'image', assetId: asset.id } } }, `${asset.label} background applied.`)
  }

  /**
   * What auto-wiring did, as a sentence.
   *
   * The controls it left alone matter more than the ones it connected: a
   * connected control is visible on the canvas, while an unconnected one is
   * indistinguishable from a bug unless something says why. The first reason
   * is named in full rather than counted, because with one source wired they
   * are usually all the same reason.
   */
  const routingAnnouncement = (result: ReturnType<typeof connectTemplateControls>): string => {
    const wired = result.connected > 0
      ? `Connected ${result.connected} control${result.connected === 1 ? '' : 's'}.`
      : 'No controls were connected.'
    if (result.unrouted.length === 0) return wired
    return `${wired} ${result.unrouted.length} left unconnected: ${result.unrouted[0].reason}`
  }

  const insertTemplate = (id: DisplayTemplateId) => {
    const template = displayTemplate(id)
    if (!template) return
    const next = applyDisplayTemplate(document, id, controlThemeId, currentScreenId, roundGlass)
    const added = next.widgets.slice(document.widgets.length)
    if (added.length === 0) {
      // Refused for room: a template that fits this glass places at least one widget.
      const room = displayWidgetRoom(document)
      setAnnouncement(room === 0
        ? `${template.label} template not inserted. ${displayWidgetLimitMessage(document, 1)}`
        : `${template.label} template not inserted: it needs more widgets than the ${room} this design has room for.`)
      return
    }
    const placed = `${template.label} template inserted with ${added.length} widgets. ${validationAnnouncement(displayLayoutIssues(next, 'touch-tft', densityLimits, roundGlass, liveText))}`
    commit(next, placed)
    setSelectedIds(added.map((widget) => widget.id))
    // In the same tick as the commit above, so the widgets and the wires they
    // command with collapse into one undo step. A template that took two undos
    // to remove would be worse than one that arrived unwired.
    if (!mountedPanel) return
    const routed = connectTemplateControls(mountedPanel.id)
    // Appended rather than replacing: what was placed and what it reached are
    // both worth hearing, and the screen-reader announcement is one string.
    if (routed.connected > 0 || routed.unrouted.length > 0) {
      setAnnouncement(`${placed} ${routingAnnouncement(routed)}`)
    }
  }

  /**
   * Fill in the connections a template could not make when it was placed.
   *
   * The same action, offered again: a panel wired to its player after the
   * screen was drawn has destinations it did not have before. Repeated use is
   * idempotent because the plan declines an input that already has something
   * on it — including the wire this action drew last time — so pressing it
   * twice is safe and pressing it after a manual rewire respects the rewire.
   */
  const connectControls = () => {
    if (!mountedPanel) return
    setAnnouncement(routingAnnouncement(connectTemplateControls(mountedPanel.id)))
  }

  /** One shelf entry, shared by the mapped group and the rest. */
  /*
   * The start card's own template entry. It says "Start with" rather than
   * "Insert", and so has a name of its own: the palette's shelf stays the
   * place to add a layout to a screen that already has something on it.
   */
  const startTemplateButton = (template: DisplayTemplate) => {
    const preview = displayAsset(`template:${template.id}`)
    return (
      <button
        key={template.id}
        type="button"
        className={styles.startTemplate}
        aria-label={`Start with the ${template.label} template`}
        title={template.description}
        onClick={() => insertTemplate(template.id)}
      >
        {preview
          ? <img src={displayAssetUrl(preview)} alt="" aria-hidden="true" />
          : <span className={styles.startTemplateBlank} aria-hidden="true" />}
        <span>{template.label}</span>
      </button>
    )
  }

  const templateButton = (template: DisplayTemplate) => (
    <button
      key={template.id}
      type="button"
      className={styles.templateButton}
      aria-label={`Insert ${template.label} template`}
      title={template.description}
      onClick={() => insertTemplate(template.id)}
    >
      {displayAsset(`template:${template.id}`) && (
        <img
          className={styles.templatePreview}
          src={displayAssetUrl(displayAsset(`template:${template.id}`)!)}
          alt=""
          aria-hidden="true"
        />
      )}
      <span>{template.label}</span>
      <small>{(templateComposition(template, document.designSize.width, document.designSize.height, roundGlass) ?? template.widgets).length} widgets</small>
    </button>
  )

  const beginGesture = (event: ReactPointerEvent, widgetId: string, kind: Gesture['kind']) => {
    if (event.button !== 0) return
    const widget = document.widgets.find((entry) => entry.id === widgetId)
    // Only a widget on the canvas can be dragged; one in the Connected group
    // has no geometry to move.
    if (!widget || !isPlacedWidget(widget)) return
    event.stopPropagation()
    const additive = event.shiftKey || event.ctrlKey || event.metaKey
    if (additive && selectedIds.includes(widgetId)) {
      select(widgetId, true)
      return
    }
    const widgetIds = additive
      ? [...selectedIds, widgetId]
      : selectedIds.includes(widgetId) && selectedIds.length > 1
        ? selectedIds
        : [widgetId]
    event.currentTarget.setPointerCapture(event.pointerId)
    setSelectedIds(widgetIds)
    setAnnouncement(selectionAnnouncement(document, widgetIds, issues))
    gesture.current = {
      widgetId,
      widgetIds,
      kind,
      pointerId: event.pointerId,
      start: { x: event.clientX, y: event.clientY },
      bounds: widget.bounds,
      document,
    }
  }

  const continueGesture = (event: ReactPointerEvent) => {
    const active = gesture.current
    if (!active || active.pointerId !== event.pointerId) return
    const dx = (event.clientX - active.start.x) / zoom
    const dy = (event.clientY - active.start.y) / zoom
    const next = active.kind === 'move'
      ? translateDisplayWidgets(active.document, active.widgetIds, dx, dy)
      : updateDisplayWidget(active.document, active.widgetId, (widget) => ({
        ...widget,
        bounds: constrainDisplayWidgetBounds(active.document, widget.type, {
          ...active.bounds,
          width: active.bounds.width + dx,
          height: active.bounds.height + dy,
        }),
      }))
    draftRef.current = next
    setDraft(next)
  }

  const endGesture = (event: ReactPointerEvent) => {
    const active = gesture.current
    if (!active || active.pointerId !== event.pointerId) return
    gesture.current = null
    // Which container a widget is in is settled where it lands, not while it
    // is dragged, so nothing jumps above or below it on the way there. A
    // resized child stays where it is; a resized container takes in what it
    // now wholly covers.
    const dragged = draftRef.current
    // A click that moved nothing is a selection, not an edit: settling it would
    // take an undo step and drop Redo.
    if (!dragged || JSON.stringify(dragged) === JSON.stringify(active.document)) {
      draftRef.current = active.document
      setDraft(active.document)
      return
    }
    const settledIds = active.kind === 'move'
      ? active.widgetIds
      : dragged.widgets.find((widget) => widget.id === active.widgetId)?.type === 'Container' ? [active.widgetId] : []
    const next = adoptDisplayWidgets(dragged, settledIds)
    if (next !== persisted) {
      draftRef.current = next
      setDraft(next)
      setDisplayDocument(next)
      setAnnouncement(widgetAnnouncement(next, active.widgetId, displayLayoutIssues(next, 'touch-tft', densityLimits, roundGlass, liveText)))
    }
  }

  const selectedWidgets = document.widgets.filter((widget) => selectedIds.includes(widget.id))
  const selected = selectedWidgets.length === 1 ? selectedWidgets[0] : null
  /*
   * The Connected group is derived, not a second list: it is exactly the
   * widgets this document holds that have no bounds. Nothing has to be kept in
   * step with it, and "placed" and "connected" cannot disagree.
   */
  const connectedWidgets = document.widgets.filter((widget) => !isPlacedWidget(widget))
  /*
   * Why each control is doing nothing, from the one predicate the wire on the
   * graph canvas is drawn from. Only two of its three causes can appear here —
   * a widget nobody placed has no pixels to dim — and that falls out of what
   * is on the screen rather than needing a rule.
   */
  // A control driving two inputs, or a different one on each glass of a shared
  // design, has no single wire to caption; it is still connected.
  const controlWires = displayControlWires(displayId, graphNodes, graphEdges)
  // Where each wired control rests, on the panel this design is drawn for.
  // A phone page's controls rest at their own start; a Toggle keeps one there.
  const controlSeeds: Record<string, number | boolean> = isPhone
    ? Object.fromEntries(document.widgets.map((widget) => [widget.id, widget.type === 'Toggle' && widget.properties.initial === true]))
    : mountedPanel
      ? displayControlInitialValues(displayId, graphNodes, graphEdges, mountedPanel.id)
      : {}
  const inertReasons = new Map(document.widgets.flatMap((widget) => {
    const reason = displayControlWiresInertReason(document, widget, controlWires.get(widget.id) ?? [], graphNodes, graphEdges)
    return reason ? [[widget.id, reason] as const] : []
  }))
  const unnamedCaption = (widgetId: string) => {
    if (!controlWires.has(widgetId)) return 'Not connected'
    const perPanel = panelsNamingDocument(displayId, graphNodes)
      .map((panel) => displayControlWires(displayId, graphNodes, graphEdges, panel.id).get(widgetId)?.length ?? 0)
    return perPanel.every((count) => count <= 1) ? 'Drives a different input on each panel' : 'Drives more than one input'
  }

  const matchTargetRange = () => {
    if (!selected || !targetRangeRepair) return
    commit(updateDisplayWidget(document, selected.id, (widget) => ({
      ...widget,
      properties: {
        ...widget.properties,
        min: targetRangeRepair.min,
        max: targetRangeRepair.max,
        step: targetRangeRepair.step,
        ...(targetRangeRepair.scale ? { scale: targetRangeRepair.scale } : {}),
      },
    })), `${selected.label || selected.type} range matched ${targetRangeRepair.targetLabel}.`)
  }

  const applySelectionTransform = (next: DisplayDocument, message: string) => {
    if (next === document) return
    commit(adoptDisplayWidgets(next, selectedIds), message)
  }

  const restackSelection = (direction: DisplayRestack) => {
    const next = restackDisplayWidgets(document, selectedIds, direction)
    if (next === document) return
    commit(next, `${selectedIds.length === 1 ? 'Widget' : `${selectedIds.length} widgets`} ${RESTACKED[direction]}.`)
  }
  // A container comes with what it holds, as one piece, for every edit that
  // moves, copies or removes widgets.
  const withChildren = (widgetIds: readonly string[]) => displayWidgetsWithChildren(document, widgetIds)

  const copySelection = () => {
    const ids = new Set(withChildren(selectedIds))
    displayWidgetClipboard = document.widgets.filter((widget) => ids.has(widget.id)).map((widget) => structuredClone(widget))
    displayClipboardFromPhone = isPhone
    setAnnouncement(`${displayWidgetClipboard.length} ${displayWidgetClipboard.length === 1 ? 'widget' : 'widgets'} copied.`)
  }

  const pasteSelection = () => {
    // Onto the screen being drawn, wherever the copies came from.
    if (displayWidgetClipboard.length === 0 || !roomFor(displayWidgetClipboard)) return
    const result = pasteDisplayWidgets(
      document, displayWidgetClipboard, document.gridSize, currentScreenId, displayClipboardFromPhone,
    )
    if (result.widgetIds.length === 0) return
    commit(result.document, `${result.widgetIds.length} ${result.widgetIds.length === 1 ? 'widget' : 'widgets'} pasted.`)
    setSelectedIds(result.widgetIds)
  }

  // Controls with a wire on any panel showing this design.
  const wiredControlIds = (state: ReturnType<typeof useGraphStore.getState>) => new Set(
    displayControlWires(displayId, rootGraphNodes(state), rootGraphEdges(state)).keys(),
  )

  // The wires that go with these widgets' ports. Every panel naming the
  // design loses the port, so every panel's wires count, and so do those from
  // the Web Remote whose page it is.
  const wiresInto = (
    state: ReturnType<typeof useGraphStore.getState>,
    source: DisplayDocument,
    widgetIds: readonly string[],
  ) => {
    const panelIds = new Set(panelsNamingDocument(displayId, rootGraphNodes(state)).map((node) => node.id))
    const touchIds = new Set(rootGraphNodes(state)
      .filter((node) => node.data.nodeType === 'TouchInput'
        && panelIds.has(String(node.data.properties.panelId ?? '')))
      .map((node) => node.id))
    const portIds = new Set(source.widgets
      .filter((widget) => widgetIds.includes(widget.id))
      .flatMap((widget) => displayWidgetPorts(widget).map((port) => port.id)))
    if (isPhone) {
      // The Display input goes with the last widget that reads it.
      const left = new Set(phoneLiveInputs(removeDisplayWidgets(source, widgetIds)).map((port) => port.id))
      for (const port of phoneLiveInputs(source)) if (!left.has(port.id)) portIds.add(port.id)
    }
    return rootGraphEdges(state).filter((edge) => (
      (panelIds.has(edge.target) && portIds.has(edge.targetHandle ?? ''))
      || (touchIds.has(edge.source) && portIds.has(edge.sourceHandle ?? ''))
      || (panelIds.has(edge.source) && widgetIds.includes(parseWebRemotePortId(edge.sourceHandle) ?? ''))
    ))
  }

  const removeSelection = async (widgetIds: readonly string[], action: 'cut' | 'deleted') => {
    if (widgetIds.length === 0) return
    /*
     * Deleting a wired control from the screen returns it to the Connected
     * group; it does not destroy it.
     *
     * A control that has been placed, sized and themed must not evaporate
     * because of one keystroke while its wire — drawn in another workspace,
     * on another undo stack — is still there. Pressing Delete again, on the
     * group entry, is the real removal, and that one still asks.
     *
     * Cut is deliberately exempt: it puts a copy on the clipboard, so its
     * removal has to be real or the clipboard would hold a duplicate of
     * something still in the document.
     */
    const state = useGraphStore.getState()
    // Asked of the live store rather than of `controlEdges`, which is this
    // render's snapshot: whether a wire exists decides whether a widget is
    // destroyed, so it is read at the moment of the decision.
    const wired = wiredControlIds(state)
    const returning = action === 'deleted'
      ? widgetIds.filter((id) => {
        const widget = document.widgets.find((entry) => entry.id === id)
        return widget !== undefined && isPlacedWidget(widget) && wired.has(id)
      })
      : []
    const doomed = widgetIds.filter((id) => !returning.includes(id))
    if (returning.length > 0 && doomed.length === 0) {
      commit(
        unplaceDisplayWidgets(document, returning),
        `${returning.length} ${returning.length === 1 ? 'control' : 'controls'} returned to Connected, still wired.`,
      )
      setSelectedIds([])
      return
    }
    if (returning.length > 0) {
      // A mixed selection: take the wired ones off the screen first, then fall
      // through to the ordinary delete for the rest, so one keystroke still
      // does one comprehensible thing to each widget.
      commit(unplaceDisplayWidgets(document, returning))
    }
    // Through the draft rather than `document`: an unplace above has already
    // replaced it, and removing from the stale one would put those widgets
    // back on the screen.
    const current = draftRef.current ?? document
    const wiredEdges = wiresInto(state, current, doomed)
    if (wiredEdges.length > 0) {
      const ok = await requestConfirm({
        title: doomed.length === 1 ? 'Delete wired widget?' : 'Delete wired widgets?',
        message: `${wiredEdges.length} ${wiredEdges.length === 1 ? 'connection uses' : 'connections use'} the selected widget ${wiredEdges.length === 1 ? 'port' : 'ports'}. Deleting ${doomed.length === 1 ? 'it' : 'them'} will remove ${wiredEdges.length === 1 ? 'that connection' : 'those connections'} too.`,
        confirmLabel: action === 'cut' ? 'Cut and disconnect' : 'Delete and disconnect',
        cancelLabel: 'Keep widget',
        tone: 'danger',
      })
      if (!ok) return
    }
    if (action === 'cut') {
      displayWidgetClipboard = current.widgets
        .filter((widget) => doomed.includes(widget.id))
        .map((widget) => structuredClone(widget))
      displayClipboardFromPhone = isPhone
    }
    commit(
      removeDisplayWidgets(current, doomed),
      `${doomed.length} ${doomed.length === 1 ? 'widget' : 'widgets'} ${action}.`,
    )
    setSelectedIds([])
  }

  /*
   * Orientation is the *panel's* property, not the document's.
   *
   * Before the panel/document split this wrote `tftRotation` onto the `Display`
   * node, where nothing read it — so turning a design landscape left it
   * attached to a portrait panel and only a template build said so. Now the
   * connected panels are rotated and the design is sized from what they then
   * present, in one undoable action. An unmounted document has no panel to ask,
   * so it keeps swapping its own edges until something is plugged into it.
   */
  const setDisplayOrientation = (orientation: Extract<DisplayOrientation, '0' | '90'>) => {
    const state = useGraphStore.getState()
    const panels = displayId
      ? panelsShowingDocument(displayId, rootGraphNodes(state))
      : []
    for (const panel of panels) updateNodeProperty(panel.id, 'tftRotation', orientation)
    const mounted = panels[0]
      ? mountedPanelGeometry({ ...panels[0].data.properties, tftRotation: orientation })
      : null
    const shortEdge = Math.min(document.designSize.width, document.designSize.height)
    const longEdge = Math.max(document.designSize.width, document.designSize.height)
    const designSize = mounted
      ? { width: mounted.width, height: mounted.height }
      : orientation === '0'
        ? { width: shortEdge, height: longEdge }
        : { width: longEdge, height: shortEdge }
    const resized = resizeDisplayDocument(document, designSize, orientation, mounted?.controller.round)
    const background = resized.theme.background
    const [category, themeId] = background.kind === 'image' ? background.assetId.split(':') : []
    const matchingBackground = category === 'background' && themeId
      ? displayAsset(`background:${themeId}:${designSize.width}x${designSize.height}`)
      : undefined
    const next = matchingBackground
      ? { ...resized, theme: { ...resized.theme, background: { kind: 'image' as const, assetId: matchingBackground.id } } }
      : resized
    commit(next, `${orientation === '0' ? 'Portrait' : 'Landscape'} view applied at ${designSize.width} × ${designSize.height}.`)
  }

  /** Make a phone page longer or shorter, for all its screens. */
  const setPageHeight = (height: number) => {
    const next = resizePhoneDocument(document, height)
    if (next !== document) {
      commit(next, `Every screen is now ${next.designSize.height} px long.`)
      return
    }
    refuse(height > document.designSize.height
      ? `The page is at its longest, ${PHONE_CANVAS.maxHeight} px.`
      : document.designSize.height === PHONE_CANVAS.height
        ? `The page is at its shortest, ${PHONE_CANVAS.height} px.`
        : shorterPageBlocked())
  }

  /** Which widget holds the end of the page down, naming its screen when another is open. */
  const shorterPageBlocked = () => {
    const atEnd = placedWidgets(document)
      .filter(({ bounds }) => bounds.y + bounds.height > document.designSize.height - PHONE_CANVAS.grid)
    const here = atEnd.some((widget) => displayWidgetScreenId(document, widget) === currentScreenId)
    const elsewhere = here || atEnd.length === 0
      ? undefined
      : screens.find((screen) => screen.id === displayWidgetScreenId(document, atEnd[0]))
    return elsewhere
      ? `The page cannot be shorter: a widget on ${elsewhere.name} reaches its end. Open that screen and move it up first.`
      : 'The page cannot be shorter: a widget reaches its end. Move it up first.'
  }

  const openScreen = (screenId: string, message?: string) => {
    setScreenChoice(screenId)
    setSelectedIds([])
    setNotice(null)
    const index = displayScreens(document).findIndex((screen) => screen.id === screenId)
    setAnnouncement(message ?? `${displayScreens(document)[index]?.name ?? 'Screen'} open, screen ${index + 1} of ${displayScreens(document).length}.`)
  }

  const addScreen = () => {
    const result = addDisplayScreen(document, undefined, currentScreenId)
    if (!result.screenId) return
    commit(result.document)
    setScreenChoice(result.screenId)
    setSelectedIds([])
    setAnnouncement(`${displayScreens(result.document).find((screen) => screen.id === result.screenId)?.name} added.`)
  }

  const duplicateScreen = () => {
    if (!roomFor(onScreen)) return
    const result = duplicateDisplayScreen(document, currentScreenId)
    if (!result.screenId) return
    commit(result.document)
    setScreenChoice(result.screenId)
    setSelectedIds([])
    setAnnouncement(`${currentScreen.name} duplicated.`)
  }

  /*
   * Removing a screen takes what is drawn on it with it, so it asks first
   * when there is anything to lose. A control whose wire still exists goes
   * back to the Connected group instead, as deleting it from the canvas does.
   */
  const removeScreen = async () => {
    if (screens.length <= 1) return
    const state = useGraphStore.getState()
    const wired = wiredControlIds(state)
    const keep = onScreen.filter((widget) => wired.has(widget.id)).map((widget) => widget.id)
    const lost = onScreen.length - keep.length
    // Down to one screen, the panel loses its Screen input and the wire into it.
    const panelIds = new Set(panelsNamingDocument(displayId, rootGraphNodes(state)).map((node) => node.id))
    const screenWires = screens.length === 2
      ? rootGraphEdges(state).filter((edge) => panelIds.has(edge.target) && edge.targetHandle === DISPLAY_SCREEN_INPUT_ID).length
      : 0
    if (lost > 0 || screenWires > 0) {
      const cut = wiresInto(state, document, onScreen.map((widget) => widget.id).filter((id) => !keep.includes(id))).length
      const ok = await requestConfirm({
        title: `Delete ${currentScreen.name}?`,
        message: [
          lost > 0 ? `${lost} ${lost === 1 ? 'widget' : 'widgets'} on this screen will be deleted.` : '',
          cut > 0 ? `${cut} ${cut === 1 ? 'connection' : 'connections'} to ${lost === 1 ? 'it' : 'them'} will be removed too.` : '',
          screenWires > 0 ? `With one screen left there is no Screen input, so ${screenWires} ${screenWires === 1 ? 'connection' : 'connections'} into it will be removed.` : '',
          keep.length > 0 ? `${keep.length} wired ${keep.length === 1 ? 'control goes' : 'controls go'} back to Connected.` : '',
          'Buttons that go to this screen will go nowhere.',
        ].filter(Boolean).join(' '),
        confirmLabel: 'Delete screen',
        cancelLabel: 'Keep screen',
        tone: 'danger',
      })
      if (!ok) return
    }
    const next = removeDisplayScreen(document, currentScreenId, keep)
    commit(next, `${currentScreen.name} deleted.`)
    setScreenChoice(displayScreens(next)[Math.max(0, currentScreenIndex - 1)]?.id ?? null)
    setSelectedIds([])
  }

  /*
   * One inspector control for one widget property. Shared by the Appearance
   * and Connection sections, which split the same registry list by what a
   * property changes rather than keeping two copies of this switch.
   */
  /*
   * The inspector splits one widget's settings by what they change. A range
   * decides what number a control sends or how a reading is scaled, so it sits
   * with the connection; everything else is only how the widget looks.
   */
  const selectedProperties = selected ? DISPLAY_WIDGET_LIBRARY[selected.type].propertyInspector : []
  const appearanceProperties = selectedProperties.filter((property) => !RANGE_PROPERTY_KEYS.has(property.key))
  const rangeProperties = selectedProperties.filter((property) => RANGE_PROPERTY_KEYS.has(property.key))
  const selectedPorts = selected ? listedPortRoles(document, selected.type) : []
  // A widget bound to a panel source mints no socket, so its value port is
  // not a place a wire can land and is left out of the list.
  const listedPorts = selected && displayWidgetIsBound(selected)
    ? selectedPorts.filter((port) => port.role !== 'value')
    : selectedPorts
  const selectedWires = selected && displayId
    ? displayWidgetWires(displayId, selected.id, graphNodes, graphEdges)
    : []

  const renderProperty = (widget: DisplayWidget, property: DisplayWidgetPropertyDefinition) => {
    const value = widget.properties[property.key]
    const updateProperty = (nextValue: string | number | boolean) => commit(updateDisplayWidget(document, widget.id, (current) => ({
      ...current,
      properties: { ...current.properties, [property.key]: nextValue },
    })))
    if (property.control.control === 'toggle') {
      return (
        <label key={property.key} className={styles.check}>
          <input type="checkbox" checked={value === true} onChange={(event) => updateProperty(event.target.checked)} />
          {property.label}
        </label>
      )
    }
    if (property.control.control === 'select') {
      return (
        <label key={property.key}>{property.label}
          <select value={typeof value === 'string' ? value : ''} onChange={(event) => updateProperty(event.target.value)}>
            {property.control.options.map((option) => <option key={option} value={option}>{option}</option>)}
          </select>
        </label>
      )
    }
    if (property.control.control === 'number') {
      // Settled on blur, not per keystroke, and a Minimum never passes its
      // Maximum (nor a Maximum its Minimum).
      const range = propertyFieldRange(property.key, property.control, widget.properties)
      // Starts at shows where the control rests: its minimum when unset, and
      // a stored value outside the range held inside it.
      const rests = property.key === 'initial' ? displayControlStartValue(widget) : undefined
      const shown = rests
        ?? (typeof value === 'number' && Number.isFinite(value) ? value : Math.min(range.max, Math.max(range.min, 0)))
      return (
        // Keyed by widget too: a half-typed value must not follow the selection.
        <label key={`${widget.id}:${property.key}`}>{property.label}
          <ClampedNumberInput
            value={shown}
            min={range.min}
            max={range.max}
            step={property.control.step}
            ariaLabel={property.label}
            onCommit={updateProperty}
          />
        </label>
      )
    }
    if (property.control.control === 'color') {
      return <label key={property.key}>{property.label}<input type="color" value={typeof value === 'string' ? value : '#ffffff'} onChange={(event) => updateProperty(event.target.value)} /></label>
    }
    if (property.control.control === 'screen') {
      // The design's own screens, less the one this widget is on: going to
      // the screen already showing is going nowhere.
      const own = displayScreens(document).find((screen) => screen.id === (widget.screenId ?? currentScreenId))
      return (
        <label key={property.key}>{property.label}
          <select value={typeof value === 'string' ? value : ''} onChange={(event) => updateProperty(event.target.value)}>
            <option value="">Nowhere</option>
            {displayScreens(document).filter((screen) => screen.id !== own?.id).map((screen) => (
              <option key={screen.id} value={screen.id}>{screen.name}</option>
            ))}
          </select>
          {screens.length < 2 && <span className={styles.hint}>Add a screen to go to with Add screen above the canvas.</span>}
        </label>
      )
    }
    if (property.control.control === 'asset') {
      // The pack is the list. Typing an id by hand could only ever
      // produce one the registry drops, so the inspector offers
      // what is installed and nothing else.
      const choices = displayAssetsForSlot(property.control.kinds)
      return (
        <label key={property.key}>{property.label}
          <select value={typeof value === 'string' ? value : ''} onChange={(event) => updateProperty(event.target.value)}>
            <option value="">{property.control.optional ? 'None' : 'Choose an asset'}</option>
            {choices.map((asset) => <option key={asset.id} value={asset.id}>{asset.label}</option>)}
          </select>
        </label>
      )
    }
    return (
      <label key={property.key}>{property.label}
        <input value={typeof value === 'string' ? value : ''} maxLength={property.control.control === 'text' ? property.control.maxLength ?? (isPhone ? PHONE_TEXT_MAX : undefined) : undefined} onChange={(event) => updateProperty(event.target.value)} />
      </label>
    )
  }

  const phoneScreenHint = screens.length === 1
    ? 'A page can have several screens, with Buttons that go between them.'
    : currentScreenIndex === 0
      ? `The first of ${screens.length} screens: the one the page opens on.`
      : `Screen ${currentScreenIndex + 1} of ${screens.length}.`

  const paletteButton = (definition: (typeof DISPLAY_WIDGET_LIBRARY)[DisplayWidgetType]) => {
    const glyph = displayAsset(displayWidgetGlyphId(definition.type))
    return (
      <button
        key={definition.type}
        ref={definition.type === Object.values(DISPLAY_WIDGET_LIBRARY)[0].type ? firstWidgetButtonRef : undefined}
        type="button"
        aria-label={`Add ${definition.label} widget`}
        onClick={() => add(definition.type)}
      >
        {glyph && <img className={styles.paletteGlyph} src={displayAssetUrl(glyph)} alt="" aria-hidden="true" />}
        <span>{definition.label}</span>
        <small>{listedPortRoles(document, definition.type).map((port) => port.direction === 'input' ? 'In' : 'Out').join(' + ') || 'Visual'}</small>
      </button>
    )
  }

  /** One group of a phone page's palette. */
  const phonePalette = (group: ReturnType<typeof phoneWidgetGroup>, hint: string, refusal: string | null) => (
    <section aria-label={group}>
      <h2>{group}</h2>
      <p className={styles.groupHint}>{hint}</p>
      {refusal && <p className={styles.hint}>{refusal}</p>}
      <div className={styles.paletteList}>
        {Object.values(DISPLAY_WIDGET_LIBRARY).filter(({ type }) => phoneWidgetGroup(type) === group).map(paletteButton)}
      </div>
    </section>
  )

  return (
    <>
    <section
      className={styles.editor}
      aria-label={isPhone ? `Phone page designer for ${ownerLabel}` : `Display editor for ${displayId}`}
      onKeyDown={(event) => {
        if (event.target instanceof HTMLInputElement || event.target instanceof HTMLSelectElement) return
        const direction = event.key
        const mod = event.ctrlKey || event.metaKey
        if (mod && direction.toLowerCase() === 'a') {
          event.preventDefault()
          event.stopPropagation()
          const ids = onScreen.map((widget) => widget.id)
          setSelectedIds(ids)
          setAnnouncement(selectionAnnouncement(document, ids, issues))
          return
        }
        if (mod && direction.toLowerCase() === 'c' && selectedWidgets.length > 0) {
          event.preventDefault()
          event.stopPropagation()
          copySelection()
          return
        }
        if (mod && direction.toLowerCase() === 'x' && selectedWidgets.length > 0) {
          event.preventDefault()
          event.stopPropagation()
          void removeSelection(withChildren(selectedIds), 'cut')
          return
        }
        if (mod && direction.toLowerCase() === 'v') {
          event.preventDefault()
          event.stopPropagation()
          pasteSelection()
          return
        }
        if (selectedWidgets.length === 0) return
        if (direction === 'Delete' || direction === 'Backspace') {
          event.preventDefault()
          event.stopPropagation()
          void removeSelection(withChildren(selectedIds), 'deleted')
          return
        }
        // The usual drawing-program keys: Ctrl+] and Ctrl+[ step up and down
        // the stack, with Shift to go all the way.
        if (mod && (event.code === 'BracketRight' || event.code === 'BracketLeft')) {
          event.preventDefault()
          event.stopPropagation()
          const up = event.code === 'BracketRight'
          restackSelection(event.shiftKey ? (up ? 'front' : 'back') : (up ? 'forward' : 'backward'))
          return
        }
        if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'd') {
          event.preventDefault()
          event.stopPropagation()
          const copies = withChildren(selectedIds)
          if (!roomFor(document.widgets.filter((widget) => copies.includes(widget.id)))) return
          const result = duplicateDisplayWidgets(document, copies)
          commit(result.document, `${selectedIds.length} ${selectedIds.length === 1 ? 'widget' : 'widgets'} duplicated.`)
          setSelectedIds(result.widgetIds)
          return
        }
        if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(direction)) return
        event.preventDefault()
        event.stopPropagation()
        const amount = event.shiftKey ? 1 : document.gridSize
        const dx = direction === 'ArrowLeft' ? -amount : direction === 'ArrowRight' ? amount : 0
        const dy = direction === 'ArrowUp' ? -amount : direction === 'ArrowDown' ? amount : 0
        const next = adoptDisplayWidgets(translateDisplayWidgets(document, selectedIds, dx, dy, !event.shiftKey), selectedIds)
        commit(next, selectionAnnouncement(next, selectedIds, displayLayoutIssues(next, 'touch-tft', densityLimits, roundGlass, liveText)))
      }}
    >
      <header className={styles.header}>
        <div className={styles.breadcrumb}>
          <button type="button" onClick={closeDisplayWorkspace}>Graph</button>
          <span aria-hidden="true">/</span>
          {owner && (
            <>
              <button
                type="button"
                onClick={() => { closeDisplayWorkspace(); focusNode(owner.id) }}
              >
                {ownerLabel}
              </button>
              <span aria-hidden="true">/</span>
            </>
          )}
          <strong>{isPhone ? 'Phone page' : 'Screen design'}</strong>
          <span className={styles.resolution}>{document.designSize.width} × {document.designSize.height}</span>
          {panelEnabled && (
            <span
              className={styles.resolution}
              title={panelEnabled === 'wired'
                ? 'The panel’s Enabled input is wired to a control on the graph'
                : panelEnabled === 'off'
                  ? 'The panel is switched off on its node, so this design does not show until it is enabled'
                  : 'The panel is enabled on its node'}
            >
              Enabled: {panelEnabled}
            </span>
          )}
        </div>
        <div className={styles.toolbar} aria-label="Display canvas controls">
          {phoneRemote && <button type="button" onClick={() => setPhonePreviewOpen(true)}>Phone preview</button>}
          {!isPhone && (
            <>
              <button
                type="button"
                onClick={() => { if (displayId) openLiveTouchScreen(displayId) }}
                title="Try the screen live on the graph, touch and all, in a floating window"
              >
                Try it live
              </button>
              <div className={styles.orientationSwitch} role="group" aria-label="Display orientation">
                <button type="button" aria-pressed={document.designSize.height >= document.designSize.width} onClick={() => setDisplayOrientation('0')}>Portrait</button>
                <button type="button" aria-pressed={document.designSize.width > document.designSize.height} onClick={() => setDisplayOrientation('90')}>Landscape</button>
              </div>
            </>
          )}
          <button type="button" onClick={() => { const ids = onScreen.map((widget) => widget.id); setSelectedIds(ids); setAnnouncement(selectionAnnouncement(document, ids, issues)) }} disabled={onScreen.length === 0}>Select all</button>
          <button type="button" onClick={copySelection} disabled={selectedWidgets.length === 0}>Copy</button>
          <button type="button" onClick={pasteSelection} disabled={displayWidgetClipboard.length === 0}>Paste</button>
          <button type="button" onClick={() => setZoom((value) => Math.max(0.35, value - 0.1))} aria-label="Zoom out">−</button>
          <output aria-label="Display zoom">{Math.round(zoom * 100)}%</output>
          <button type="button" onClick={() => setZoom((value) => Math.min(2, value + 0.1))} aria-label="Zoom in">＋</button>
          <button type="button" onClick={fit}>Fit</button>
        </div>
      </header>
      {/*
        * The design's screens. The panel starts on the first; a Button's Go to
        * screen, or the panel's Screen input, moves between them. A phone page
        * opens on the first and has no Screen input.
        */}
      <nav className={styles.screenTabs} aria-label="Screens">
        <div role="tablist" aria-label="Screens of this design">
          {screens.map((screen, index) => (
            <button
              key={screen.id}
              type="button"
              role="tab"
              aria-selected={screen.id === currentScreenId}
              title={index === 0
                ? `${screen.name}: the screen the ${isPhone ? 'page opens' : 'panel starts'} on`
                : `${screen.name}: screen ${isPhone ? index + 1 : index}`}
              onClick={() => openScreen(screen.id)}
            >
              {screen.name}
              {index === 0 && screens.length > 1 && <small aria-hidden="true">start</small>}
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={addScreen}
          disabled={!canAddDisplayScreen(document)}
          title={canAddDisplayScreen(document)
            ? 'Add an empty screen after this one'
            : `A design holds at most ${DISPLAY_DOCUMENT_LIMITS.screensPerDocument} screens`}
        >
          Add screen
        </button>
      </nav>

      {/* The announcement below says this already, so it is read out once. */}
      {notice && <p className={styles.notice} aria-hidden="true">{notice.text}</p>}

      <div className={styles.body}>
        <aside className={styles.palette} aria-label="Widget palette">
            {/*
              * Controls created by dropping a wire on a property, waiting for
              * somewhere to live. They are listed first because they are the
              * ones this screen is already committed to drawing.
              */}
            {connectedWidgets.length > 0 && (
              <section className={styles.connected} aria-label="Connected controls">
                <h2>Connected</h2>
                <p>{isPhone ? 'Controls waiting for a place on the page.' : 'Wired in the graph, waiting for a place on the screen.'}</p>
                <div className={styles.connectedList}>
                  {connectedWidgets.map((widget) => {
                    const glyph = displayAsset(displayWidgetGlyphId(widget.type))
                    const edge = controlEdges.get(widget.id)
                    const drives = edge ? controlDestination(edge, graphNodes) : null
                    const name = widget.label || widget.type
                    const wired = controlWires.has(widget.id)
                      || wiresInto(useGraphStore.getState(), document, [widget.id]).length > 0
                    /*
                     * The property is dropped from the caption when the widget
                     * is already named after it, which a wire-first control
                     * always is. This column is narrow enough that "Juggle ·
                     * Co…" spends the whole line repeating the line above it;
                     * "Juggle" answers the only question left.
                     */
                    const caption = !drives
                      ? unnamedCaption(widget.id)
                      : drives.property && drives.property !== name
                        ? `${drives.node} · ${drives.property}`
                        : drives.node
                    return (
                      <div key={widget.id} className={styles.connectedEntry}>
                        <button
                          type="button"
                          className={styles.connectedPlace}
                          aria-label={`Place ${name} on the screen`}
                          title={`Place ${name} on the screen`}
                          onClick={() => place(widget.id)}
                        >
                          {glyph && <img className={styles.paletteGlyph} src={displayAssetUrl(glyph)} alt="" aria-hidden="true" />}
                          <span>
                            {name}
                            <small title={(edge ? controlDestinationLabel(edge, graphNodes) : null) ?? caption}>
                              {caption}
                            </small>
                          </span>
                        </button>
                        <button
                          type="button"
                          className={styles.connectedRemove}
                          aria-label={wired ? `Delete ${name} and its connection` : `Delete ${name}`}
                          title={wired ? 'Delete this control and its connection' : 'Delete this control'}
                          onClick={() => void removeSelection([widget.id], 'deleted')}
                        >
                          ×
                        </button>
                      </div>
                    )
                  })}
                </div>
              </section>
            )}
            {isPhone ? (
              <>
                {phonePalette('Controls', 'What a finger changes. Each sends its value to the graph.', addRefusal([{ type: 'Button', properties: {} }]))}
                {phonePalette('Live items', 'What the graph shows on the phone. Each gets its own input.', addRefusal([{ type: 'Numeric Readout', properties: {} }]))}
                {phonePalette('Layout', 'Words, pictures and frames.', addRefusal([{ type: 'Container', properties: {} }]))}
              </>
            ) : (
              <>
                <h2>Widgets</h2>
                <p>Place readouts and controls on the touch screen.</p>
                {displayWidgetRoom(document) === 0 && <p className={styles.hint}>{displayWidgetLimitMessage(document, 1)}</p>}
                <div className={styles.paletteList}>
                  {Object.values(DISPLAY_WIDGET_LIBRARY).map(paletteButton)}
                </div>
              </>
            )}
            <section className={styles.controlIcons} aria-label="Custom button icons">
              <h2>Button icons</h2>
              <label>Icon theme
                <select value={controlThemeId} onChange={(event) => setControlThemeId(event.target.value)}>
                  {DISPLAY_THEME_PRESETS.map((preset) => (
                    <option key={preset.id} value={preset.id}>{preset.name}</option>
                  ))}
                </select>
              </label>
              <p>Click an icon to add it as a themed control.{isPhone ? '' : ' Templates use this set too.'}</p>
              <div className={styles.controlIconGrid}>
                {displayControlsForTheme(controlThemeId).map((asset) => (
                  <button
                    key={asset.id}
                    type="button"
                    className={styles.controlIconButton}
                    aria-label={`Add ${asset.label} control`}
                    title={`Add ${asset.label} control`}
                    onClick={() => addControlIcon(asset)}
                  >
                    <img src={displayAssetUrl(asset)} alt="" aria-hidden="true" />
                    <span>{asset.label.replace(/^.*?\s/, '')}</span>
                  </button>
                ))}
              </div>
            </section>
            {!isPhone && (
              <>
                <h2>Templates</h2>
                <p>Insert a starting layout of ordinary widgets.</p>
                {mountedPanel && (
                  <button
                    type="button"
                    className={styles.templateConnect}
                    onClick={connectControls}
                  >
                    Connect template controls
                  </button>
                )}
                {/*
                  * The layouts the wired source can fill come first.
                  *
                  * Which those are is derived from the bindings each template
                  * carries, so the list follows the panel's own wire rather than a
                  * per-template list of sources. Nothing is hidden: a template that
                  * reads everything off the graph is correct on any panel, and a
                  * panel with nothing wired simply has no mapped group.
                  */}
                {templates.mapped.length > 0 && (
                  <>
                    <h3 className={styles.paletteGroup}>Mapped to {sourceLabel}</h3>
                    <div className={styles.paletteList}>
                      {templates.mapped.map(templateButton)}
                    </div>
                    <h3 className={styles.paletteGroup}>Other layouts</h3>
                  </>
                )}
                <div className={styles.paletteList}>
                  {templates.other.map(templateButton)}
                </div>
              </>
            )}
          </aside>

        <div ref={viewportRef} className={styles.viewport} onPointerMove={continueGesture} onPointerUp={endGesture} onPointerCancel={endGesture}>
          {/*
            * An empty screen opens on its two ways to begin: a whole layout,
            * or one widget at a time. The layouts the panel's own source can
            * fill come first, by the same template/source mapping the shelf
            * uses, and the rest follow rather than being hidden.
            */}
          {!isPhone && onScreen.length === 0 && !startDismissed && (
            <section className={styles.startCard} aria-labelledby="display-start-heading">
              <h2 id="display-start-heading">Start with a template</h2>
              <p>
                A template is a finished layout of ordinary widgets you can move, restyle or delete.
                {mountedPanel ? ' Its controls are connected to the graph as it is inserted.' : ''}
              </p>
              {templates.mapped.length > 0 && (
                <>
                  <h3>Suits {sourceLabel}</h3>
                  <div className={styles.startTemplates}>{templates.mapped.map(startTemplateButton)}</div>
                  <h3>Other layouts</h3>
                </>
              )}
              <div className={styles.startTemplates}>{templates.other.map(startTemplateButton)}</div>
              <div className={styles.startAlternative}>
                <span>
                  {connectedWidgets.length > 0
                    ? `Or place your ${connectedWidgets.length} connected control${connectedWidgets.length === 1 ? '' : 's'} and add widgets one at a time.`
                    : 'Or build it yourself, one widget at a time.'}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setStartDismissed(true)
                    firstWidgetButtonRef.current?.focus()
                    firstWidgetButtonRef.current?.scrollIntoView?.({ block: 'nearest' })
                  }}
                >
                  Add widgets one at a time
                </button>
              </div>
            </section>
          )}
          <div className={styles.screenSizer} style={{ width: document.designSize.width * zoom, height: document.designSize.height * zoom }}>
            <div
              className={styles.screen}
              data-testid="display-screen"
              style={{
                ...backgroundStyle(resolveDisplayThemeTokens(document.theme).background, isPhone),
                ...editorVariables(document),
                width: document.designSize.width,
                height: document.designSize.height,
                // What the bezel of a round glass leaves in view.
                ...(roundGlass ? { borderRadius: '50%' } : {}),
                transform: `scale(${zoom})`,
              }}
              onPointerDown={() => select(null)}
              // The browser drags an icon as a picture, which cancels the widget's own drag.
              onDragStart={(event) => event.preventDefault()}
            >
              {onScreen.map((widget) => {
                const definition = DISPLAY_WIDGET_LIBRARY[widget.type]
                const isSelected = selectedIds.includes(widget.id)
                const inert = inertReasons.get(widget.id)
                const widgetIssues = issuesByWidget.get(widget.id) ?? []
                const issueDescriptionId = widgetIssues.length > 0 ? `display-widget-issues-${widget.id}` : undefined
                // A control is drawn where it rests: on the property it drives.
                const rest = displayControlRestValue(widget, controlSeeds[widget.id])
                const widgetState = rest === true ? 'active' : 'default'
                return (
                  <button
                    key={widget.id}
                    type="button"
                    className={`${styles.widget} ${isPhone ? styles.phoneWidget : ''} ${isSelected ? styles.selected : ''} ${geometryIssueIds.has(widget.id) ? styles.collision : ''} ${inert ? styles.inertWidget : ''}`}
                    title={inert ? displayControlInertMessage(inert) : undefined}
                    style={{
                      left: widget.bounds.x,
                      top: widget.bounds.y,
                      width: widget.bounds.width,
                      height: widget.bounds.height,
                      ...widgetThemeVariables(document.theme, widgetState),
                      ...displayWidgetClipStyle(document, widget),
                    }}
                    data-widget-state={widgetState}
                    data-widget-type={widget.type}
                    aria-label={inert
                      ? `${widgetAnnouncement(document, widget.id)} ${displayControlInertMessage(inert)}`
                      : widgetAnnouncement(document, widget.id)}
                    aria-describedby={issueDescriptionId}
                    aria-invalid={widgetIssues.length > 0}
                    aria-pressed={isSelected}
                    onPointerDown={(event) => beginGesture(event, widget.id, 'move')}
                    onClick={(event) => {
                      event.stopPropagation()
                      if (event.detail === 0) select(widget.id, event.shiftKey || event.ctrlKey || event.metaKey)
                    }}
                  >
                    <DisplayWidgetPreview widget={widget} renderer={definition.previewRenderer} theme={document.theme} state={widgetState} value={rest} phone={isPhone} />
                    {widgetIssues.length > 0 && (
                      <span id={issueDescriptionId} className={styles.srOnly}>
                        {widgetIssues.map((issue) => issue.message).join(' ')}
                      </span>
                    )}
                    {isSelected && (
                      <span
                        className={styles.resizeHandle}
                        aria-hidden="true"
                        onPointerDown={(event) => beginGesture(event, widget.id, 'resize')}
                      />
                    )}
                  </button>
                )
              })}
              {isPhone && <PhoneFoldGuide />}
            </div>
          </div>
        </div>

        <aside className={styles.inspector} aria-label="Widget inspector">
          <h2>{selected ? selected.type : selectedWidgets.length > 1 ? `${selectedWidgets.length} widgets` : 'Screen'}</h2>
          {selected ? (
            <>
              <section className={styles.inspectorSection} aria-labelledby="display-inspector-appearance">
              <h3 id="display-inspector-appearance">Appearance</h3>
              <p className={styles.sectionHint}>How it looks on the screen. Nothing here changes what it is connected to.</p>
              <label>Label{isPhone
                ? <PhoneLabelField key={selected.id} label={selected.label} document={document} onLabel={(label) => commit(updateDisplayWidget(document, selected.id, (widget) => ({ ...widget, label })))} />
                : <input value={selected.label} maxLength={80} onChange={(event) => commit(updateDisplayWidget(document, selected.id, (widget) => ({ ...widget, label: event.target.value })))} />}</label>
              <label className={styles.check}>
                <input
                  type="checkbox"
                  checked={displayWidgetShowsLabel(selected)}
                  onChange={(event) => commit(updateDisplayWidget(document, selected.id, (widget) => ({
                    ...widget,
                    properties: { ...widget.properties, showLabel: event.target.checked },
                  })))}
                />
                Show Label
              </label>
              {isPlacedWidget(selected) && (
                <div className={styles.bounds}>
                  {(['x', 'y', 'width', 'height'] as const).map((key) => (
                    <label key={`${selected.id}:${key}`}>{key}<ClampedNumberInput
                      value={selected.bounds[key]}
                      {...boundsFieldRange(key, selected.bounds, document.designSize)}
                      step={1}
                      ariaLabel={key}
                      onCommit={(typed) => {
                        const next = updateDisplayWidget(document, selected.id, (widget) => (widget.bounds ? { ...widget, bounds: { ...widget.bounds, [key]: typed } } : widget))
                        // A typed position is a move; a typed size settles only a container.
                        commit(key === 'x' || key === 'y' || selected.type === 'Container' ? adoptDisplayWidgets(next, [selected.id]) : next)
                      }}
                    /></label>
                  ))}
                </div>
              )}
              {isPlacedWidget(selected) && (() => {
                const parent = displayWidgetParent(document, selected)
                const held = selected.type === 'Container' ? displayContainerChildren(document, selected.id).length : 0
                const note = parent
                  ? `In ${parent.label || 'its container'}. It moves with it and is cut off at its edge; drag it out to take it out.`
                  : selected.type === 'Container'
                    ? held > 0
                      ? `Holds ${held} ${held === 1 ? 'widget' : 'widgets'}, which move, copy and delete with it.`
                      : 'Drop widgets wholly inside it, or draw it round them, and they move, copy and delete with it.'
                    : null
                return note ? <p className={styles.sectionHint}>{note}</p> : null
              })()}
              <div className={styles.selectionActions} aria-label="Stacking order">
                <button type="button" onClick={() => restackSelection('front')} title="Ctrl+Shift+]">To front</button>
                <button type="button" onClick={() => restackSelection('forward')} title="Ctrl+]">Forward</button>
                <button type="button" onClick={() => restackSelection('backward')} title="Ctrl+[">Backward</button>
                <button type="button" onClick={() => restackSelection('back')} title="Ctrl+Shift+[">To back</button>
              </div>
              {appearanceProperties.length > 0 && (
                <div className={styles.properties}>
                  {appearanceProperties.map((property) => renderProperty(selected, property))}
                </div>
              )}
              </section>
              <section className={styles.inspectorSection} aria-labelledby="display-inspector-connection">
              <h3 id="display-inspector-connection">Connection</h3>
              <p className={styles.sectionHint}>
                {selectedPorts.length === 0
                  ? 'This widget is only a picture: it reads nothing from the graph and sends nothing to it.'
                  : 'What it shows from the graph, or what a touch on it sends there.'}
              </p>
              {displayWidgetSourceOnlyField(selected.type) && (
                <p className={styles.hint}>
                  Reads the pattern selection from the player or slideshow wired into the {isPhone ? 'remote’s Display input' : 'panel'}, so it needs no wire of its own.
                </p>
              )}
              {isPhone && phoneWidgetGroup(selected.type) !== 'Controls' && displayWidgetTakesValue(selected.type)
                && !displayWidgetSourceOnlyField(selected.type) && (() => {
                const bound = displayWidgetBoundField(selected)
                const fields = phoneSourceFields(sourceKind, sourceLabel, selected.type)
                const missing = bound !== null && !fields.some((field) => field.id === bound)
                const setSource = (source: string) => {
                  const next = { ...selected, properties: { ...selected.properties, source } }
                  // Reading a source makes a live item of a Text that was only a heading.
                  const isLive = phoneLiveItems(document, wiredHandles).some((item) => item.widgetId === selected.id)
                  const reason = isLive ? null : phoneLiveRefusal(document, [next], wiredHandles)
                  if (reason) refuse(reason)
                  else commitReads(updateDisplayWidget(document, selected.id, () => next))
                }
                return (
                  <label>Reads
                    <select value={bound ?? DISPLAY_SOURCE_FROM_GRAPH} onChange={(event) => setSource(event.target.value)}>
                      <option value={DISPLAY_SOURCE_FROM_GRAPH}>A wire from the graph</option>
                      {missing && <option value={bound}>{phoneSourceFields(null, '', selected.type).find((field) => field.id === bound)?.label ?? bound}</option>}
                      {fields.map((field) => <option key={field.id} value={field.id}>{field.label}</option>)}
                    </select>
                    <span className={styles.hint}>
                      {bound === null
                        ? 'This widget has its own input on the remote. Connect a wire to it in Graph.'
                        : !sourceKind
                          ? 'Connect that source to the remote’s Display input in Graph.'
                          : missing
                            ? `${sourceLabel} does not have this. Choose another, or connect a different source to the remote’s Display input.`
                            : 'Read straight from what is wired into the remote’s Display input, so this widget needs no wire of its own.'}
                    </span>
                  </label>
                )
              })()}
              {!isPhone && displayWidgetTakesValue(selected.type) && !displayWidgetSourceOnlyField(selected.type) && (() => {
                const fields = displaySourceFieldsForWidget(sourceKind, selected.type)
                const source = typeof selected.properties.source === 'string' ? selected.properties.source : ''
                const setSource = (next: string) => commitReads(updateDisplayWidget(document, selected.id, (widget) => ({
                  ...widget,
                  properties: { ...widget.properties, source: next },
                })))
                return (
                  <label>Reads
                    <select
                      value={fields.some((field) => field.id === source) ? source : DISPLAY_SOURCE_FROM_GRAPH}
                      onChange={(event) => setSource(event.target.value)}
                    >
                      <option value={DISPLAY_SOURCE_FROM_GRAPH}>A wire from the graph</option>
                      {fields.map((field) => (
                        <option key={field.id} value={field.id}>
                          {sourceLabel} {field.label}
                        </option>
                      ))}
                    </select>
                    <span className={styles.hint}>
                      {fields.length === 0
                        ? 'Nothing is wired into this panel yet, so there is nothing to read from it. Connect a wire to this widget’s own socket on the panel instead.'
                        : source && source !== DISPLAY_SOURCE_FROM_GRAPH
                          ? 'Read straight from what is wired into the panel, so this widget needs no wire of its own.'
                          : 'This widget gets its own socket on the panel. Connect a wire to it in Graph.'}
                    </span>
                  </label>
                )
              })()}
              {rangeProperties.map((property) => renderProperty(selected, property))}
              {targetRangeRepair && (
                <button type="button" onClick={matchTargetRange}>
                  Match target range
                  <small>{targetRangeRepair.targetLabel}: {targetRangeRepair.min}-{targetRangeRepair.max}, step {targetRangeRepair.step}{targetRangeRepair.scale === 'log' ? ', log scale' : ''}</small>
                </button>
              )}
              {listedPorts.length > 0 && (
                <ul className={styles.wires} aria-label="Connections">
                  {listedPorts.map((port) => {
                    const wires = selectedWires.filter((wire) => wire.role === port.role)
                    return (
                      <li key={port.role}>
                        <span className={styles.wirePort}>{portSentence(port)}</span>
                        <span className={wires.length > 0 ? styles.wireConnected : styles.wireLoose}>
                          {wires.length === 0
                            ? 'Not connected'
                            : wires.map((wire) => `${wire.direction === 'in' ? 'from' : 'to'} ${wire.otherEnd}`).join(', ')}
                        </span>
                      </li>
                    )
                  })}
                </ul>
              )}
              {listedPorts.length > 0 && owner && (
                <button
                  type="button"
                  className={styles.showWiring}
                  onClick={() => {
                    if (selectedWires.length > 0) {
                      const ends = new Set<string>()
                      for (const wire of selectedWires) { ends.add(wire.edge.source); ends.add(wire.edge.target) }
                      revealGraphEdges(selectedWires.map((wire) => wire.edge.id), [...ends])
                    } else {
                      revealGraphNodes([owner.id])
                    }
                  }}
                >
                  {selectedWires.length > 0 ? 'Show wiring in Graph' : 'Wire it in Graph'}
                </button>
              )}
              </section>
              <button className={styles.delete} type="button" onClick={() => { void removeSelection(withChildren([selected.id]), 'deleted') }}>Delete widget</button>
            </>
          ) : selectedWidgets.length > 1 ? (
            <>
              <p>Move, align, distribute, duplicate, or delete the selected widgets as one group.</p>
              <div className={styles.selectionActions} aria-label="Selection layout controls">
                <button type="button" onClick={() => applySelectionTransform(alignDisplayWidgets(document, selectedIds, 'left'), 'Widgets aligned left.')}>Left</button>
                <button type="button" onClick={() => applySelectionTransform(alignDisplayWidgets(document, selectedIds, 'horizontal-centre'), 'Widgets aligned horizontally.')}>Centre X</button>
                <button type="button" onClick={() => applySelectionTransform(alignDisplayWidgets(document, selectedIds, 'right'), 'Widgets aligned right.')}>Right</button>
                <button type="button" onClick={() => applySelectionTransform(alignDisplayWidgets(document, selectedIds, 'top'), 'Widgets aligned top.')}>Top</button>
                <button type="button" onClick={() => applySelectionTransform(alignDisplayWidgets(document, selectedIds, 'vertical-centre'), 'Widgets aligned vertically.')}>Centre Y</button>
                <button type="button" onClick={() => applySelectionTransform(alignDisplayWidgets(document, selectedIds, 'bottom'), 'Widgets aligned bottom.')}>Bottom</button>
                <button type="button" disabled={selectedWidgets.length < 3} onClick={() => applySelectionTransform(distributeDisplayWidgets(document, selectedIds, 'horizontal'), 'Widgets distributed horizontally.')}>Distribute X</button>
                <button type="button" disabled={selectedWidgets.length < 3} onClick={() => applySelectionTransform(distributeDisplayWidgets(document, selectedIds, 'vertical'), 'Widgets distributed vertically.')}>Distribute Y</button>
              </div>
              <div className={styles.selectionActions} aria-label="Stacking order">
                <button type="button" onClick={() => restackSelection('front')} title="Ctrl+Shift+]">To front</button>
                <button type="button" onClick={() => restackSelection('forward')} title="Ctrl+]">Forward</button>
                <button type="button" onClick={() => restackSelection('backward')} title="Ctrl+[">Backward</button>
                <button type="button" onClick={() => restackSelection('back')} title="Ctrl+Shift+[">To back</button>
              </div>
              <button className={styles.delete} type="button" onClick={() => { void removeSelection(withChildren(selectedIds), 'deleted') }}>Delete widgets</button>
            </>
          ) : (
            <>
              <p>Select a widget to change how it looks and what it is connected to.</p>
              <section className={styles.inspectorSection} aria-labelledby="display-inspector-screen">
                <h3 id="display-inspector-screen">This screen</h3>
                <p className={styles.sectionHint}>
                  {isPhone ? phoneScreenHint : screens.length === 1
                    ? 'A design can have several screens. Buttons go between them, and the panel gains a Screen input to choose one from the graph.'
                    : currentScreenIndex === 0
                      ? `The first of ${screens.length} screens: the one the panel starts on, and 0 on its Screen input.`
                      : `Screen ${currentScreenIndex + 1} of ${screens.length}: ${currentScreenIndex} on the panel's Screen input, which counts the first as 0.`}
                </p>
                <label>Name
                  <input
                    // Remounted when the name changes underneath it, as Undo does.
                    key={`${currentScreenId}:${currentScreen.name}`}
                    defaultValue={currentScreen.name}
                    maxLength={DISPLAY_DOCUMENT_LIMITS.screenNameLength}
                    onBlur={(event) => {
                      const next = renameDisplayScreen(document, currentScreenId, event.target.value)
                      if (next !== document) commit(next, `Screen renamed ${event.target.value.trim()}.`)
                      else event.target.value = currentScreen.name
                    }}
                    onKeyDown={(event) => { if (event.key === 'Enter') event.currentTarget.blur() }}
                  />
                </label>
                <div className={styles.selectionActions} aria-label="Screen actions">
                  <button type="button" disabled={currentScreenIndex === 0} onClick={() => commit(moveDisplayScreen(document, currentScreenId, -1), `${currentScreen.name} moved earlier.`)}>Earlier</button>
                  <button type="button" disabled={currentScreenIndex === screens.length - 1} onClick={() => commit(moveDisplayScreen(document, currentScreenId, 1), `${currentScreen.name} moved later.`)}>Later</button>
                  <button type="button" disabled={!canAddDisplayScreen(document)} onClick={duplicateScreen}>Duplicate</button>
                  <button type="button" disabled={screens.length <= 1} onClick={() => { void removeScreen() }}>Delete screen</button>
                </div>
              </section>
              {densityLimits && (
                <p className={styles.sectionHint} aria-label="Panel size limits">
                  This {densityLimits.diagonalInches.toFixed(1)}-inch panel shows {densityLimits.pxPerMm.toFixed(1)} pixels per millimetre.
                  {densityLimits.touchAccuracyMm !== null
                    ? ` Make controls at least ${densityLimits.touchTargetPx} px (${displayPxToMm(densityLimits, densityLimits.touchTargetPx)} mm) across and ${densityLimits.separationPx} px apart,`
                    : ''}
                  {` ${densityLimits.touchAccuracyMm !== null ? 'and' : 'Make'} text ${densityLimits.minFontPx} px or larger. Layout issues say where a design falls short.`}
                </p>
              )}
              {!isPhone && <label>Grid<ClampedNumberInput value={document.gridSize} min={1} max={64} step={1} ariaLabel="Grid" onCommit={(gridSize) => commit({ ...document, gridSize })} /></label>}
              <label>Theme
                <select
                  value=""
                  onChange={(event) => {
                    const preset = displayThemePreset(event.target.value)
                    if (!preset) return
                    const theme = applyDisplayThemePreset(document.theme, preset.id)
                    // A screen already wearing baked art keeps wearing it, in
                    // the new theme's own set: dropping to a gradient because
                    // someone tried a palette loses the choice they made. A
                    // phone page always takes the theme's portrait art.
                    const baked = isPhone ? phoneBackgroundAssetId(preset.id) : document.theme.background.kind === 'image'
                      ? displayThemeBackgroundFor(preset, document.designSize)
                      : undefined
                    commit(
                      { ...document, theme: baked ? { ...theme, background: { kind: 'image', assetId: baked } } : theme },
                      `${preset.name} theme applied.`,
                    )
                  }}
                >
                  <option value="">Choose a theme…</option>
                  {DISPLAY_THEME_PRESETS.map((preset) => (
                    <option key={preset.id} value={preset.id}>{preset.name}</option>
                  ))}
                </select>
              </label>
              <label>Background
                <select value={backgroundChoice} onChange={(event) => setBackground(event.target.value)}>
                  <option value="solid">Solid colour</option>
                  <option value="gradient">Gradient</option>
                  {backgroundChoices.map((asset) => (
                    <option key={asset.id} value={asset.id}>{asset.label}</option>
                  ))}
                </select>
              </label>
            </>
          )}
          {isPhone && phoneRemote && <PhonePageControls remoteId={phoneRemote.id} stored={persisted ?? document} document={document} wiredHandles={wiredHandles} onHeight={setPageHeight} />}
          {poolWarning && <p className={styles.hint}>{poolWarning}</p>}
          {issues.length > 0 && (
            <div className={styles.issues} role="group" aria-label="Layout issues">
              <strong>{issues.length} layout {issues.length === 1 ? 'issue' : 'issues'}</strong>
              {issues.slice(0, 4).map((issue, index) => <p key={`${issue.widgetId}-${issue.code}-${index}`}>{issue.message}</p>)}
            </div>
          )}
        </aside>
      </div>
      <div className={styles.srOnly} role="status" aria-label="Display editor announcements" aria-live="polite" aria-atomic="true">{announcement}</div>
      <div className={styles.srOnly} role="status" aria-label="Display validation status" aria-live="polite" aria-atomic="true">
        {validationAnnouncement(issues)}
      </div>
    </section>
    {/* Beside the editor, whose keys must not act on what is pressed in the dialog. */}
    {phonePreviewOpen && phoneRemote && <PhonePreview nodeId={phoneRemote.id} onClose={() => setPhonePreviewOpen(false)} />}
    </>
  )
}
