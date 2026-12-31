import type { DisplayDocument } from '../../state/displays/displayDocument'
import { PHONE_CANVAS, phoneControlCount } from '../../state/displays/phoneDocument'
import { MAX_WEB_REMOTE_CONTROLS } from '../../state/peripherals/webRemote'
import styles from './PhoneCanvasControls.module.css'

/** How far one press of Longer page or Shorter page moves the end of the page. */
const HEIGHT_STEP = 8 * PHONE_CANVAS.grid

/** Where a small phone starts to scroll, drawn across a page's canvas. */
export function PhoneFoldGuide() {
  return <div className={styles.guide} style={{ top: PHONE_CANVAS.foldGuide }}>Small phones scroll below here</div>
}

/**
 * What is true of a whole phone page: its height, and how much of its limits
 * it uses. `pageBytes` is the size of the page the board serves, or null while
 * it is not known.
 *
 * A height button at its end stays focusable: `onHeight` says why nothing moved.
 */
export function PhoneCanvasControls({ document, pageBytes, onHeight }: {
  document: DisplayDocument
  pageBytes: number | null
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
      {pageBytes !== null && (
        <div className={styles.row}><span>Page size</span><span>{Math.ceil(pageBytes / 1024)} KB</span></div>
      )}
    </section>
  )
}
