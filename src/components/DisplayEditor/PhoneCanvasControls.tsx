import { useEffect, useMemo, useState } from 'react'
import { resolveBoardSelection } from '../../build/boards/boardProfiles'
import { usePhonePage } from '../../hooks/usePhonePage'
import type { DisplayDocument } from '../../state/displays/displayDocument'
import { PHONE_CANVAS, phoneControlCount } from '../../state/displays/phoneDocument'
import { rootGraphNodes, useGraphStore } from '../../state/graphStore'
import { WEB_REMOTE_PAGE_LIMIT, webRemotePageLimit } from '../../state/peripherals/networkCapability'
import { MAX_WEB_REMOTE_CONTROLS } from '../../state/peripherals/webRemote'
import { useNodeBoardId } from '../Hardware/boardSelection'
import styles from './PhoneCanvasControls.module.css'

/** How far one press of Longer page or Shorter page moves the end of the page. */
const HEIGHT_STEP = 8 * PHONE_CANVAS.grid

/** How long a page rests after an edit before it is measured. */
const MEASURE_AFTER_MS = 300

const kilobytes = (bytes: number) => Math.ceil(bytes / 1024)

/** Where a small phone starts to scroll, drawn across a page's canvas. */
export function PhoneFoldGuide() {
  return <div className={styles.guide} style={{ top: PHONE_CANVAS.foldGuide }}>Small phones scroll below here</div>
}

/**
 * What is true of a whole phone page: its height, and how much of its limits
 * it uses. `pageBytes` is the size of the page the board serves, or null while
 * it is not known, `pageIssue` why it cannot be measured, and `pageLimit` the
 * largest that board can serve.
 *
 * A height button at its end stays focusable: `onHeight` says why nothing moved.
 */
export function PhoneCanvasControls({ document, pageBytes, pageIssue, pageLimit, onHeight }: {
  document: DisplayDocument
  pageBytes: number | null
  pageIssue?: string
  pageLimit: number
  onHeight: (height: number) => void
}) {
  const { height } = document.designSize
  const controls = phoneControlCount(document)
  return (
    <section className={styles.page} aria-labelledby="display-inspector-page">
      <h3 id="display-inspector-page">This page</h3>
      <p>Every screen is {height} px long.</p>
      <div className={styles.height}>
        <button type="button" aria-disabled={height >= PHONE_CANVAS.maxHeight} onClick={() => onHeight(height + HEIGHT_STEP)}>Longer page</button>
        <button type="button" aria-disabled={height <= PHONE_CANVAS.height} onClick={() => onHeight(height - HEIGHT_STEP)}>Shorter page</button>
      </div>
      <div className={styles.row}><span>Controls</span><span>{controls} / {MAX_WEB_REMOTE_CONTROLS}</span></div>
      <div
        className={styles.meter}
        role="meter"
        aria-label="Controls"
        aria-valuemin={0}
        aria-valuemax={MAX_WEB_REMOTE_CONTROLS}
        aria-valuenow={controls}
        aria-valuetext={`${controls} of ${MAX_WEB_REMOTE_CONTROLS}`}
      >
        <span style={{ width: `${(controls / MAX_WEB_REMOTE_CONTROLS) * 100}%` }} />
      </div>
      {pageIssue !== undefined && (
        <>
          <div className={styles.row}><span>Page size</span><span>not measured</span></div>
          <p>{pageIssue}</p>
        </>
      )}
      {pageIssue === undefined && pageBytes !== null && (
        <>
          <div className={styles.row}><span>Page size</span><span>{kilobytes(pageBytes)} / {kilobytes(pageLimit)} KB</span></div>
          <div
            className={`${styles.meter} ${pageBytes > pageLimit ? styles.over : ''}`}
            role="meter"
            aria-label="Page size"
            aria-valuemin={0}
            aria-valuemax={pageLimit}
            aria-valuenow={Math.min(pageBytes, pageLimit)}
            aria-valuetext={`${kilobytes(pageBytes)} of ${kilobytes(pageLimit)} KB${pageBytes > pageLimit ? ', too big for the board' : ''}`}
          >
            <span style={{ width: `${Math.min(1, pageBytes / pageLimit) * 100}%` }} />
          </div>
        </>
      )}
    </section>
  )
}

/** The largest page the board this remote runs on serves; an ESP32's when none is chosen. */
function usePageLimit(remoteId: string): number {
  const boardId = useNodeBoardId(remoteId)
  return useGraphStore((state) => {
    const board = rootGraphNodes(state).find((node) => node.id === boardId)
    const fqbn = resolveBoardSelection(board?.data.properties ?? {}).profile?.compatibleFqbns[0]
    return Math.min(webRemotePageLimit(fqbn ?? ''), WEB_REMOTE_PAGE_LIMIT.esp32)
  })
}

/**
 * The size of the page a remote serves for this design. Making the page is
 * work, so a run of edits is measured once, when it ends. Until then, and while
 * a new image loads, the last size stands. When an image did not load there is
 * no size, and `issue` says why.
 */
function usePhonePageBytes(remoteId: string, design: DisplayDocument): { bytes: number | null; issue?: string } {
  const [rested, setRested] = useState(design)
  useEffect(() => {
    const timer = setTimeout(() => setRested(design), MEASURE_AFTER_MS)
    return () => clearTimeout(timer)
  }, [design])
  const { page, complete, issues } = usePhonePage(remoteId, rested.displayId === design.displayId ? rested : design)
  const measured = useMemo(() => (complete && page ? new TextEncoder().encode(page.html).length : null), [complete, page])
  const [last, setLast] = useState<{ displayId: string; bytes: number } | null>(null)
  if (measured !== null && (last?.bytes !== measured || last.displayId !== design.displayId)) {
    setLast({ displayId: design.displayId, bytes: measured })
  }
  if (issues.length > 0) return { bytes: null, issue: issues[0] }
  return { bytes: measured ?? (last?.displayId === design.displayId ? last.bytes : null) }
}

/** `PhoneCanvasControls` for the page of a remote. `stored` is the design without a drag in progress. */
export function PhonePageControls({ remoteId, stored, document, onHeight }: {
  remoteId: string
  stored: DisplayDocument
  document: DisplayDocument
  onHeight: (height: number) => void
}) {
  const size = usePhonePageBytes(remoteId, stored)
  const pageLimit = usePageLimit(remoteId)
  return <PhoneCanvasControls document={document} pageBytes={size.bytes} pageIssue={size.issue} pageLimit={pageLimit} onHeight={onHeight} />
}
