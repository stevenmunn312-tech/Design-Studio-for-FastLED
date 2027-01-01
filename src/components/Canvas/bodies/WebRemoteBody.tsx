import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { Handle, Position, useUpdateNodeInternals } from '@xyflow/react'
import {
  addWebRemoteControl,
  removeWebRemoteControl,
  rootGraphNodes,
  updateWebRemoteControl,
  useGraphStore,
  webRemotePage,
  useNodeProperties,
} from '../../../state/graphStore'
import {
  MAX_WEB_REMOTE_CONTROLS,
  WEB_REMOTE_CONTROL_TYPES,
  isWebRemoteControlType,
  normalizeWebRemoteControls,
  webRemoteChoiceOptions,
  webRemoteControlDataType,
  webRemoteControlKind,
  webRemoteControlOutput,
  webRemoteHueStops,
  webRemoteMdnsName,
  webRemotePortId,
  webRemoteQuantize,
  webRemoteStartState,
  webRemoteStateRange,
  type WebRemoteControl,
} from '../../../state/peripherals/webRemote'
import {
  readWebRemoteControl,
  subscribeWebRemote,
  webRemoteRevision,
  writeWebRemoteControl,
} from '../../../state/peripherals/webRemoteRuntime'
import { drawnWebRemoteRows, webRemoteControlGroups } from '../../../state/peripherals/webRemoteRows'
import { useUiStore } from '../../../state/uiStore'
import { boardNetworkIdentity } from '../../../state/peripherals/boardNetwork'
import { wirelessDefaultHost } from '../../../state/peripherals/wirelessUpdates'
import { findBoardAddress } from '../../../utils/backendClient'
import { useNodeBoardId } from '../../Hardware/boardSelection'
import { displayWidgetDefinition, isDisplayRgb, TOUCH_CONTROL_ADD_DATA_TYPE, TOUCH_CONTROL_ADD_HANDLE } from '../../../state/displays/displayRegistry'
import { DISPLAY_DOCUMENT_LIMITS, type DisplayWidgetProperty } from '../../../state/displays/displayDocument'
import { displayWidgetLimitMessage, displayWidgetRoom } from '../../../state/displays/displayEditor'
import { namedDesignCount } from '../../../state/displays/mountedDisplays'
import { NO_PAGE_ROOM } from '../../../state/displays/phoneDocument'
import { PHONE_LIVE_LIMITS, type PhoneLiveItem } from '../../../state/displays/phoneLive'
import type { NodePort } from '../../../types'
import { portColor } from '../../../state/nodeLibrary'
import { RANGE_SCALES } from '../../../state/rangeScale'
import { portHandleStyle } from '../nodeHandleStyle'
import { stopWheelWhileFocused } from '../wheelBehavior'
import styles from './WebRemoteBody.module.css'
import BoardNetworkNote from './BoardNetworkNote'
import { PhonePreview } from './PhonePreview'
import CopyTextButton from '../../CopyTextButton/CopyTextButton'
import EditableRange from '../../EditableRange/EditableRange'

function activateHandleFromKeyboard(event: React.KeyboardEvent<HTMLDivElement>) {
  if (event.key !== 'Enter' && event.key !== ' ') return
  event.preventDefault()
  event.stopPropagation()
  event.currentTarget.click()
}

const NEW_CONTROL_COLOR = portColor(TOUCH_CONTROL_ADD_DATA_TYPE)

function formatValue(control: WebRemoteControl, value: number): string {
  const step = webRemoteStateRange(control).step
  const decimals = Math.min(4, (String(step).split('.')[1] ?? '').length)
  return value.toFixed(decimals)
}

/** The node's own copy of a control, operable in the preview without a phone. */
function MiniControl({ nodeId, control }: { nodeId: string; control: WebRemoteControl }) {
  const start = webRemoteStartState(control)
  const value = readWebRemoteControl(nodeId, control.id, start)
  const write = (next: unknown) => writeWebRemoteControl(nodeId, control.id, webRemoteQuantize(control, next))
  const kind = webRemoteControlKind(control.type)
  const range = webRemoteStateRange(control)
  const number = typeof value === 'number' ? value : value === true ? 1 : 0
  switch (kind) {
    case 'text':
      return <TextControl control={control} value={typeof value === 'string' ? value : ''} onConfirm={write} />
    case 'press': {
      const text = String(control.properties.text ?? '') || 'Press'
      return (
        <div className={styles.control}>
          <button
            type="button"
            className={`nodrag ${styles.mini} ${styles.press}`}
            aria-pressed={value === true}
            aria-label={`Press ${control.label}`}
            onPointerDown={(event) => { event.currentTarget.setPointerCapture(event.pointerId); write(true) }}
            onPointerUp={() => write(false)}
            onPointerCancel={() => write(false)}
            onLostPointerCapture={() => write(false)}
            onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') write(true) }}
            onKeyUp={(event) => { if (event.key === 'Enter' || event.key === ' ') write(false) }}
          >
            {text}
          </button>
        </div>
      )
    }
    case 'latch': {
      const on = value === true
      return (
        <div className={styles.control}>
          <button
            type="button"
            className={`nodrag ${styles.mini}`}
            aria-pressed={on}
            aria-label={`${control.label}: ${on ? 'on' : 'off'}`}
            onClick={() => write(!on)}
          >
            {on ? String(control.properties.onLabel ?? 'ON') : String(control.properties.offLabel ?? 'OFF')}
          </button>
        </div>
      )
    }
    case 'choice': {
      const options = webRemoteChoiceOptions(control)
      return (
        <div className={`${styles.control} ${styles.choices}`} role="group" aria-label={control.label}>
          {options.map((option, index) => (
            <button
              key={index}
              type="button"
              className={`nodrag ${styles.mini}`}
              aria-pressed={Math.round(number) === index}
              title={option}
              onClick={() => write(index)}
            >
              {option}
            </button>
          ))}
        </div>
      )
    }
    case 'range': {
      if (control.type === 'Step Control') {
        return (
          <div className={styles.control}>
            <button type="button" className={`nodrag ${styles.mini}`} aria-label={`Decrease ${control.label}`} onClick={() => write(number - range.step)}>−</button>
            <span className={styles.value}>{formatValue(control, number)}</span>
            <button type="button" className={`nodrag ${styles.mini}`} aria-label={`Increase ${control.label}`} onClick={() => write(number + range.step)}>+</button>
          </div>
        )
      }
      return (
        <div className={styles.control}>
          <EditableRange
            className="nodrag"
            min={range.min}
            max={range.max}
            step={range.step}
            scale={range.scale}
            value={number}
            ariaLabel={control.label}
            onChange={write}
          />
          <span className={styles.value}>{formatValue(control, number)}</span>
        </div>
      )
    }
    case 'hue': {
      const color = webRemoteControlOutput(control, number)
      const swatch = isDisplayRgb(color) ? `rgb(${color.r}, ${color.g}, ${color.b})` : 'transparent'
      return (
        <div className={styles.control}>
          <EditableRange
            className={`nodrag ${styles.hue}`}
            min={0}
            max={360}
            step={1}
            value={number}
            ariaLabel={`${control.label} hue`}
            style={{ background: `linear-gradient(90deg, ${webRemoteHueStops(control).join(', ')})` }}
            onChange={write}
          />
          <span className={styles.swatch} style={{ background: swatch }} aria-hidden="true" />
        </div>
      )
    }
  }
}

/**
 * A Text Entry's field: typing edits a draft, and only Enter confirms it, the
 * way the phone's Send key and the screen widget's keyboard do.
 */
function TextControl({ control, value, onConfirm }: {
  control: WebRemoteControl
  value: string
  onConfirm: (text: string) => void
}) {
  const [draft, setDraft] = useState(value)
  const [editing, setEditing] = useState(false)
  const shown = editing ? draft : value
  return (
    <div className={styles.control}>
      <input
        className={`nodrag ${styles.fieldInput}`}
        type="text"
        aria-label={`${control.label}, press Enter to send`}
        placeholder={String(control.properties.placeholder ?? '')}
        maxLength={webRemoteStateRange(control).max}
        value={shown}
        onFocus={() => { setDraft(value); setEditing(true) }}
        onBlur={() => setEditing(false)}
        onChange={(event) => setDraft(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter') { onConfirm(draft); event.currentTarget.blur() }
          if (event.key === 'Escape') { event.preventDefault(); event.currentTarget.blur() }
        }}
      />
    </div>
  )
}

/** A text field that commits on blur or Enter, so typing is one undo step. */
function DraftField({ label, value, onCommit, maxLength }: {
  label: string
  value: string
  onCommit: (value: string) => void
  maxLength?: number
}) {
  const [draft, setDraft] = useState(value)
  useEffect(() => setDraft(value), [value])
  // Set only while Escape blurs the field: that blur still sees the typed draft.
  const abandoning = useRef(false)
  return (
    <input
      className={`nodrag ${styles.fieldInput}`}
      type="text"
      aria-label={label}
      value={draft}
      maxLength={maxLength}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={() => { if (!abandoning.current && draft !== value) onCommit(draft) }}
      onKeyDown={(event) => {
        if (event.key === 'Enter') event.currentTarget.blur()
        if (event.key === 'Escape') {
          event.preventDefault()
          setDraft(value)
          abandoning.current = true
          event.currentTarget.blur()
          abandoning.current = false
        }
      }}
    />
  )
}

function NumberField({ label, value, onCommit }: { label: string; value: number; onCommit: (value: number) => void }) {
  return (
    <label className={styles.field}>
      {label}
      <DraftField
        label={label}
        value={String(value)}
        onCommit={(text) => {
          const next = Number(text)
          if (text.trim() !== '' && Number.isFinite(next)) onCommit(next)
        }}
      />
    </label>
  )
}

/** The settings each control type shows in Edit mode: the widget's own fields. */
function ControlSettings({ nodeId, control }: { nodeId: string; control: WebRemoteControl }) {
  const set = (properties: Record<string, DisplayWidgetProperty>) => updateWebRemoteControl(nodeId, control.id, { properties })
  const kind = webRemoteControlKind(control.type)
  const text = (key: string, label: string, fallback: string) => (
    <label className={styles.field}>
      {label}
      <DraftField label={`${control.label} ${label}`} value={String(control.properties[key] ?? fallback)} onCommit={(value) => set({ [key]: value })} />
    </label>
  )
  if (kind === 'press') return <div className={styles.editFields}>{text('text', 'button text', '')}</div>
  if (kind === 'latch') return <div className={styles.editFields}>{text('offLabel', 'off', 'OFF')}{text('onLabel', 'on', 'ON')}</div>
  if (kind === 'choice') return <div className={styles.editFields}>{text('options', 'options, comma separated', '')}</div>
  if (kind === 'text') {
    return (
      <div className={styles.editFields}>
        {text('text', 'starts with', '')}
        {text('placeholder', 'hint when empty', '')}
        <NumberField label="max length" value={webRemoteStateRange(control).max} onCommit={(value) => set({ maxLength: value })} />
      </div>
    )
  }
  if (kind === 'hue') {
    const tone = (key: 'saturation' | 'brightness') => Number(control.properties[key] ?? 1)
    return (
      <div className={styles.editFields}>
        <NumberField label="saturation" value={tone('saturation')} onCommit={(value) => set({ saturation: value })} />
        <NumberField label="brightness" value={tone('brightness')} onCommit={(value) => set({ brightness: value })} />
      </div>
    )
  }
  const range = webRemoteStateRange(control)
  return (
    <div className={styles.editFields}>
      <NumberField label="min" value={range.min} onCommit={(value) => set({ min: value })} />
      <NumberField label="max" value={range.max} onCommit={(value) => set({ max: value })} />
      <NumberField label="step" value={range.step} onCommit={(value) => set({ step: value })} />
      {/* A slider or dial can travel a range that spans decades
          logarithmically; a Step Control moves a step at a time and has no
          travel to scale. */}
      {(control.type === 'Slider' || control.type === 'Dial') && (
        <label className={styles.field}>
          scale
          <select
            className={`nodrag ${styles.fieldInput}`}
            aria-label={`${control.label} scale`}
            value={control.properties.scale === 'log' ? 'log' : 'linear'}
            onWheelCapture={stopWheelWhileFocused}
            onChange={(event) => set({ scale: event.target.value })}
          >
            {RANGE_SCALES.map((scale) => <option key={scale} value={scale}>{scale}</option>)}
          </select>
        </label>
      )}
    </div>
  )
}

const NO_INPUTS: NodePort[] = []

/** What a noodle in the air would do on a socket, as the canvas node reads it. */
interface InputHint { kind: 'compatible' | 'range' | 'blocked'; title: string; aria: string }

export default function WebRemoteBody({ nodeId, inputHint }: {
  nodeId: string
  inputHint?: (port: NodePort) => InputHint | null
}) {
  const props = useNodeProperties(nodeId)
  const controls = useMemo(() => normalizeWebRemoteControls(props.controls), [props.controls])
  useSyncExternalStore(
    (listener) => subscribeWebRemote(nodeId, listener),
    () => webRemoteRevision(nodeId),
  )
  const [editing, setEditing] = useState(false)
  const [previewOpen, setPreviewOpen] = useState(false)
  const [refused, setRefused] = useState(false)
  const updateNodeInternals = useUpdateNodeInternals()
  // Designs belong to the main graph, so a remote inside a group has no page.
  const inMainGraph = useGraphStore((s) => rootGraphNodes(s).some((node) => node.id === nodeId))
  const design = useGraphStore((s) => webRemotePage(s, nodeId))
  const designsFull = useGraphStore((s) => (
    namedDesignCount(rootGraphNodes(s), s.displayDocuments) >= DISPLAY_DOCUMENT_LIMITS.documents))
  // A refusal is answered once there is room, so it cannot come back by itself.
  if (refused && !designsFull) setRefused(false)
  const noPageRoom = refused && !design && designsFull
  const designButton = useRef<HTMLButtonElement>(null)
  // A long remote folds its unwired rows (`webRemoteRows.ts`). Edit shows them all.
  const wiredKey = useGraphStore((s) => s.edges
    .filter((edge) => edge.source === nodeId)
    .map((edge) => edge.sourceHandle)
    .join('|'))
  // The inputs of the page's live items fold by the same rule.
  const inputs = useGraphStore((s) => (
    (s.nodes.find((node) => node.id === nodeId)?.data.inputs as NodePort[] | undefined) ?? NO_INPUTS))
  const wiredInputKey = useGraphStore((s) => s.edges
    .filter((edge) => edge.target === nodeId)
    .map((edge) => edge.targetHandle)
    .join('|'))
  const showUnwired = useUiStore((s) => s.webRemoteShownUnwired[nodeId] === true)
  const setUnwiredShown = useUiStore((s) => s.setWebRemoteUnwiredShown)
  const groups = webRemoteControlGroups(controls, design)
  const rows = groups.flatMap((group, index) => (
    group.controls.map((control) => ({ id: webRemotePortId(control.id), control, group: index }))))
  const wired = new Set(wiredKey.split('|'))
  const wiredInputs = new Set(wiredInputKey.split('|'))
  const foldable = editing ? 0 : drawnWebRemoteRows(rows, wired, controls.length, false).folded
    + drawnWebRemoteRows(inputs, wiredInputs, controls.length, false).folded
  const { drawn } = drawnWebRemoteRows(rows, wired, controls.length, editing || showUnwired)
  const { drawn: drawnInputs } = drawnWebRemoteRows(inputs, wiredInputs, controls.length, editing || showUnwired)
  const liveCount = ((props.phoneLive as PhoneLiveItem[] | undefined) ?? []).length
  // A page holds other widgets too, and may be full before its controls are.
  const fullPage = design && displayWidgetRoom(design) < 1 ? displayWidgetLimitMessage(design, 1) : null
  // Every row drawn or folded moves sockets, and so does all that is drawn
  // among or above them: headings, the fold button, a refusal.
  const portKey = [
    drawnInputs.map((port) => port.id).join('|'), inputs.length > 0,
    drawn.map((row) => `${row.group}/${row.id}`).join('|'), foldable > 0, design !== undefined, noPageRoom, fullPage !== null,
  ].join('::')

  // The page answers to the name of the board it runs on.
  const boardId = useNodeBoardId(nodeId)
  const hostname = useGraphStore((s) =>
    webRemoteMdnsName(boardNetworkIdentity(rootGraphNodes(s).find((node) => node.id === boardId)).hostname))
  const address = `http://${hostname}.local`
  // A fixed address is known already; any other is looked up, and holds for the name it was asked of.
  const host = useGraphStore((s) => {
    const board = rootGraphNodes(s).find((node) => node.id === boardId)
    return board ? wirelessDefaultHost(board) : `${hostname}.local`
  })
  const fixed = !host.endsWith('.local')
  const [lookup, setLookup] = useState<{ host: string; address?: string; error?: string } | null>(null)
  const asked = lookup?.host === host ? lookup : null
  const finding = asked !== null && !asked.address && !asked.error
  const number = fixed ? host : asked?.address
  const findAddress = async () => {
    setLookup({ host })
    const found = await findBoardAddress(host)
    // The name may have changed, and been asked again, while this was away.
    setLookup((now) => (now?.host === host ? { host, ...found } : now))
  }
  useEffect(() => updateNodeInternals(nodeId), [editing, nodeId, portKey, number, asked?.error, updateNodeInternals])

  const openDesign = () => {
    if (!design) useGraphStore.getState().createPhoneDesign(nodeId)
    const page = webRemotePage(useGraphStore.getState(), nodeId)
    setRefused(!page)
    if (page) useUiStore.getState().openDisplayWorkspace(page.displayId)
  }

  const removeDesign = async () => {
    const liveWires = useGraphStore.getState().edges.filter((edge) => edge.target === nodeId).length
    const ok = await useUiStore.getState().requestConfirm({
      title: 'Remove the page design?',
      message: 'The layout and its screens go, and the phone gets the plain list page again. '
        + (liveWires > 0 ? `${liveWires === 1 ? '1 wire into its live items goes' : `${liveWires} wires into its live items go`} too. ` : '')
        + 'The controls and their wires stay. Undo brings the design back.',
      confirmLabel: 'Remove design',
      tone: 'danger',
    })
    if (!ok) return
    useGraphStore.getState().removePhoneDesign(nodeId)
    // The button that asked is gone with the design.
    designButton.current?.focus({ preventScroll: true })
  }

  return (
    <div className={styles.body} aria-label="Web Remote controls">
      <div className={styles.toolbar}>
        <div className={styles.addressRow}>
          <span className={`nodrag ${styles.address}`} title="Open this on a phone on the same network">{address}</span>
          <CopyTextButton className={`nodrag ${styles.toolButton}`} text={address} label="Copy" title="Copy this address" />
        </div>
        <div className={`${styles.addressRow} ${styles.numberRow}`}>
          {number && <>
            <span className={`nodrag ${styles.address}`} title="The same page by number, for a phone that cannot open the .local name">{`http://${number}`}</span>
            <CopyTextButton className={`nodrag ${styles.toolButton}`} text={`http://${number}`} label="Copy" title="Copy the address by number" />
          </>}
          {!fixed && (
            <button type="button" className={`nodrag ${styles.toolButton}`} disabled={finding} onClick={() => { void findAddress() }}
              title="Look up the board's number from this computer, for a phone that cannot open the .local name. Both must be on the same network.">
              {finding ? 'Looking…' : number ? 'Find again' : 'Find address'}
            </button>
          )}
        </div>
        {asked?.error && <p className={styles.note} role="alert">{asked.error}</p>}
        {inMainGraph && (
          <button ref={designButton} type="button" className={`nodrag ${styles.toolButton}`} onClick={openDesign}>
            {design ? 'Edit page' : 'Design page'}
          </button>
        )}
        <button type="button" className={`nodrag ${styles.toolButton}`} onClick={() => setPreviewOpen(true)}>
          Phone preview
        </button>
        <button type="button" className={`nodrag ${styles.toolButton}`} aria-pressed={editing} onClick={() => setEditing(!editing)}>
          {editing ? 'Done' : 'Edit'}
        </button>
      </div>
      {noPageRoom && <p className={styles.note} role="alert">{NO_PAGE_ROOM}</p>}
      {inputs.length > 0 && (
        <div className={styles.groupHead}>
          <span>Live items</span>
          <span>{liveCount} of {PHONE_LIVE_LIMITS.items}</span>
        </div>
      )}
      {drawnInputs.map((port) => {
        const hint = inputHint?.(port)
        return (
          <div className={`${styles.row} ${styles.liveRow} ${hint ? styles[hint.kind] : ''}`} key={port.id}>
            <Handle
              type="target"
              position={Position.Left}
              id={port.id}
              title={`${port.label} · ${port.dataType}${hint ? ` — ${hint.title}` : ''}`}
              role="button"
              tabIndex={0}
              aria-label={`Connect to Web Remote ${port.label} input, ${port.dataType}${hint ? `. ${hint.aria}` : ''}. Press Enter or Space to ${wiredInputs.has(port.id) ? 'replace the existing connection' : 'choose a source port'}.`}
              onKeyDown={activateHandleFromKeyboard}
              style={{ ...portHandleStyle(port.dataType, portColor(port.dataType)), top: '50%', left: -8 }}
            />
            <span className={styles.label} title={port.label}>{port.label}</span>
          </div>
        )
      })}
      {/* The headings carry the total; with every row folded there is none. */}
      {design && drawn.length === 0 && (
        <div className={styles.groupHead}>
          <span>Controls</span>
          <span>{controls.length} of {MAX_WEB_REMOTE_CONTROLS}</span>
        </div>
      )}
      {drawn.flatMap(({ id: port, control, group }, index) => {
        const color = portColor(webRemoteControlDataType(control.type))
        const { name } = groups[group]
        const heading = name !== null && drawn[index - 1]?.group !== group && (
          <div className={styles.groupHead} key={`group:${group}`}>
            <span title={name}>Controls · {name}</span>
            {index === 0 && <span>{controls.length} of {MAX_WEB_REMOTE_CONTROLS}</span>}
          </div>
        )
        return [heading, (
          <div className={`${styles.row} ${editing ? styles.editRow : ''}`} key={control.id}>
            {editing ? (
              <>
                <div className={styles.editHead}>
                  <DraftField
                    label={`${control.label} name`}
                    value={control.label}
                    maxLength={40}
                    onCommit={(label) => updateWebRemoteControl(nodeId, control.id, { label })}
                  />
                  <span className={styles.typeTag}>{displayWidgetDefinition(control.type).label}</span>
                  <button
                    type="button"
                    className={`nodrag ${styles.mini}`}
                    aria-label={`Remove ${control.label}`}
                    title="Remove this control and its wires"
                    onClick={() => removeWebRemoteControl(nodeId, control.id)}
                  >
                    ×
                  </button>
                </div>
                <ControlSettings nodeId={nodeId} control={control} />
              </>
            ) : (
              <>
                <span className={styles.label} title={control.label}>{control.label}</span>
                <MiniControl nodeId={nodeId} control={control} />
              </>
            )}
            <Handle
              type="source"
              position={Position.Right}
              id={port}
              title={`${control.label} · ${webRemoteControlDataType(control.type)}`}
              role="button"
              tabIndex={0}
              aria-label={`Connect from Web Remote ${control.label} output, ${webRemoteControlDataType(control.type)}. Press Enter or Space to choose a destination port.`}
              onKeyDown={activateHandleFromKeyboard}
              style={{ ...portHandleStyle(webRemoteControlDataType(control.type), color), top: '50%', right: -8 }}
            />
          </div>
        )]
      })}
      {foldable > 0 && (
        <button
          type="button"
          className={`nodrag ${styles.fold}`}
          aria-expanded={showUnwired}
          onClick={() => setUnwiredShown(nodeId, !showUnwired)}
          title={showUnwired ? `Fold the ${inputs.length > 0 ? 'rows' : 'controls'} nothing is wired to` : `Show every ${inputs.length > 0 ? 'row' : 'control'}`}
        >
          {showUnwired ? 'Hide unwired' : `Show ${foldable} unwired`}
        </button>
      )}
      {fullPage !== null && controls.length < MAX_WEB_REMOTE_CONTROLS && <p className={styles.note}>{fullPage}</p>}
      {fullPage === null && controls.length < MAX_WEB_REMOTE_CONTROLS && (
        <div className={`${styles.row} ${styles.addRow}`}>
          <span className={styles.addLabel}>Add control…</span>
          <select
            className={`nodrag ${styles.addSelect}`}
            aria-label="Add a control of type"
            value=""
            onChange={(event) => {
              // A control just added must not vanish into the fold.
              if (isWebRemoteControlType(event.target.value) && addWebRemoteControl(nodeId, event.target.value)) {
                setUnwiredShown(nodeId, true)
              }
            }}
          >
            <option value="" disabled>Add…</option>
            {WEB_REMOTE_CONTROL_TYPES.map((type) => (
              <option key={type} value={type}>{displayWidgetDefinition(type).label}</option>
            ))}
          </select>
          <Handle
            type="source"
            position={Position.Right}
            id={TOUCH_CONTROL_ADD_HANDLE}
            title="Drag onto a property row to make a control for it"
            role="button"
            tabIndex={0}
            aria-label="Connect from Web Remote Add control to make a control for a property."
            onKeyDown={activateHandleFromKeyboard}
            style={{ ...portHandleStyle(TOUCH_CONTROL_ADD_DATA_TYPE, NEW_CONTROL_COLOR), top: '50%', right: -8 }}
          />
        </div>
      )}
      {editing && design && (
        <button type="button" className={`nodrag ${styles.toolButton} ${styles.removeDesign}`} onClick={() => { void removeDesign() }}>
          Remove page design
        </button>
      )}
      <BoardNetworkNote nodeId={nodeId} />
      {previewOpen && <PhonePreview nodeId={nodeId} onClose={() => setPreviewOpen(false)} />}
    </div>
  )
}
