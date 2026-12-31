import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useModalFocus } from '../../../hooks/useModalFocus'
import { usePhonePage, type PhonePage } from '../../../hooks/usePhonePage'
import { namedDesign } from '../../../state/displays/mountedDisplays'
import { rootGraphNodes, useGraphStore } from '../../../state/graphStore'
import { webRemoteControlKind, webRemoteQuantize } from '../../../state/peripherals/webRemote'
import {
  phoneState, readWebRemoteControl, subscribeWebRemote, writeWebRemoteControl,
} from '../../../state/peripherals/webRemoteRuntime'
import { useDisplayAssetRetry } from '../../../utils/phonePageArt'
import styles from './PhonePreview.module.css'

/** The phones a page is tried on, in CSS pixels. */
const PHONE_SIZES = [
  { name: '320 × 568', width: 320, height: 568 },
  { name: '360 × 640', width: 360, height: 640 },
  { name: '412 × 760', width: 412, height: 760 },
  { name: 'Turned sideways', width: 740, height: 340 },
] as const

/**
 * The page in a sandboxed frame, and Studio's side of the talk with it.
 *
 * The page notices it is in a `srcdoc` frame and talks to this window instead
 * of the board: each set it posts lands in the same runtime the node's own
 * controls write, and every change is posted back. The graph's readings go with
 * each answer: they change on most frames, so the page asks for them, at its own
 * pace, as it asks the board.
 *
 * Mounted once per page text (its caller keys it by revision), so a changed
 * page is a new frame with a window of its own. What the old one still had to
 * say comes from a window nobody listens to, and is not read against the new
 * page's control numbers.
 */
function PhoneFrame({ nodeId, page, width, height }: {
  nodeId: string
  page: PhonePage
  width: number
  height: number
}) {
  const frame = useRef<HTMLIFrameElement>(null)
  /** The Buttons this page holds down. */
  const pressed = useRef(new Set<string>())
  const { controls, live, revision, designed } = page

  useEffect(() => {
    const post = (spectrum = false) => {
      const state = phoneState(nodeId, controls, revision, live, spectrum)
      frame.current?.contentWindow?.postMessage({ fls: 'wr', v: designed ? state : state.c }, '*')
    }
    const onMessage = (event: MessageEvent) => {
      if (!frame.current || event.source !== frame.current.contentWindow) return
      const data = event.data as { fls?: unknown; op?: unknown; i?: unknown; v?: unknown; f?: unknown } | null
      if (!data || data.fls !== 'wr') return
      if (data.op === 'set') {
        const control = Number.isInteger(data.i) ? controls[data.i as number] : undefined
        if (control) {
          const value = webRemoteQuantize(control, data.v)
          if (webRemoteControlKind(control.type) === 'press') {
            if (value === true) pressed.current.add(control.id)
            else pressed.current.delete(control.id)
          }
          writeWebRemoteControl(nodeId, control.id, value)
        }
      }
      post(data.op === 'get' && data.f === 1)
    }
    window.addEventListener('message', onMessage)
    const unsubscribe = subscribeWebRemote(nodeId, () => post())
    return () => {
      window.removeEventListener('message', onMessage)
      unsubscribe()
    }
  }, [controls, designed, live, nodeId, revision])

  // A press held when the page goes is let go, as a phone locking would.
  useEffect(() => {
    const held = pressed.current
    return () => {
      for (const id of held) {
        if (readWebRemoteControl(nodeId, id, false) === true) writeWebRemoteControl(nodeId, id, false)
      }
      held.clear()
    }
  }, [nodeId])

  return (
    <iframe
      ref={frame}
      className={styles.phone}
      style={{ width, height }}
      title="Web Remote phone page"
      // Forms, or a Text Entry's submit never fires. Never the same origin.
      sandbox="allow-scripts allow-forms"
      srcDoc={page.html}
    />
  )
}

/**
 * The phone page itself, from the generator the firmware embeds: the page
 * design of this Web Remote, or its list page when it has none.
 */
export function PhonePreview({ nodeId, onClose }: { nodeId: string; onClose: () => void }) {
  const design = useGraphStore((state) => (
    namedDesign(rootGraphNodes(state).find((node) => node.id === nodeId), state.displayDocuments)))
  const trusted = useGraphStore((state) => state.trusted)
  const { page, issues } = usePhonePage(nodeId, design)
  // While the art of a changed design loads, the last page stays as it was.
  const [last, setLast] = useState<{ page: PhonePage; issues: string[] } | null>(null)
  if (page && (page !== last?.page || issues !== last.issues)) setLast({ page, issues })
  const shown = page ? { page, issues } : last
  const [size, setSize] = useState<(typeof PHONE_SIZES)[number]>(PHONE_SIZES[1])
  const dialogRef = useModalFocus<HTMLDivElement>(onClose)

  if (typeof document === 'undefined') return null
  return createPortal(
    <div className={`nodrag nowheel ${styles.overlay}`} onMouseDown={(event) => { if (event.target === event.currentTarget) onClose() }}>
      <div ref={dialogRef} className={styles.dialog} role="dialog" aria-modal="true" aria-labelledby={`${nodeId}-phone-title`} tabIndex={-1}>
        <div className={styles.head}>
          <h2 id={`${nodeId}-phone-title`}>Phone preview</h2>
          <button type="button" className={styles.button} onClick={onClose}>Close</button>
        </div>
        <p>The page the board serves, working against the preview. Controls here and on the node move together.</p>
        <div className={styles.sizes} role="group" aria-label="Phone size">
          {PHONE_SIZES.map((option) => (
            <button
              key={option.name}
              type="button"
              className={styles.button}
              aria-pressed={option === size}
              onClick={() => setSize(option)}
            >
              {option.name}
            </button>
          ))}
        </div>
        {shown && shown.issues.length > 0 && (
          <div className={styles.issues} role="status">
            {shown.issues.map((issue) => <p key={issue}>{issue}</p>)}
            {trusted && (
              <button
                type="button"
                className={styles.button}
                onClick={() => {
                  // This button goes once the art is in, so focus does not wait on it.
                  dialogRef.current?.focus()
                  useDisplayAssetRetry.getState().retry()
                }}
              >
                Try again
              </button>
            )}
          </div>
        )}
        <div className={styles.stage}>
          {shown
            ? <PhoneFrame key={shown.page.revision} nodeId={nodeId} page={shown.page} width={size.width} height={size.height} />
            : <p role="status">Loading the page’s images…</p>}
        </div>
      </div>
    </div>,
    document.body,
  )
}
