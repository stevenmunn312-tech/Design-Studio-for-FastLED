import { createPortal } from 'react-dom'
import { useModalFocus } from '../../../hooks/useModalFocus'
import { useGraphStore } from '../../../state/graphStore'
import { useTouchCalibrationStore } from '../../../state/displays/touchCalibrationStore'
import {
  TOUCH_CALIBRATION_CORNERS,
  TOUCH_CALIBRATION_SAMPLES_PER_CORNER,
  type RawTouchPoint,
} from '../../../state/displays/transportTouch'
import { useUploadFields } from '../../../state/upload/useUploadFields'
import styles from './TouchCalibrationBody.module.css'

function representative(points: readonly RawTouchPoint[]): RawTouchPoint | null {
  if (points.length === 0) return null
  const middle = Math.floor(points.length / 2)
  return {
    x: [...points].sort((a, b) => a.x - b.x)[middle].x,
    y: [...points].sort((a, b) => a.y - b.y)[middle].y,
  }
}

function CornerMap({ activeIndex, completed }: { activeIndex: number; completed: number }) {
  return (
    <div className={styles.cornerMap} aria-hidden="true">
      {TOUCH_CALIBRATION_CORNERS.map((corner, index) => (
        <span
          key={corner.id}
          className={`${styles.cornerTarget} ${styles[corner.id]} ${index === activeIndex ? styles.cornerActive : ''} ${index < completed ? styles.cornerDone : ''}`}
        >
          {index < completed ? '✓' : index + 1}
        </span>
      ))}
      <span className={styles.glassLabel}>Touch glass</span>
    </div>
  )
}

function TouchCalibrationDialog({ nodeId }: { nodeId: string }) {
  const session = useTouchCalibrationStore((state) => state.session?.nodeId === nodeId
    ? state.session
    : null)
  const restart = useTouchCalibrationStore((state) => state.restart)
  const prepare = useTouchCalibrationStore((state) => state.prepare)
  const beginCorner = useTouchCalibrationStore((state) => state.beginCorner)
  const retryCorner = useTouchCalibrationStore((state) => state.retryCorner)
  const cancel = useTouchCalibrationStore((state) => state.cancel)
  const updateNodeProperties = useGraphStore((state) => state.updateNodeProperties)
  const { selectedPort, serialConnected, serialError, busy, status, openBoardPopup } = useUploadFields('selectedPort', 'serialConnected', 'serialError', 'busy', 'status', 'openBoardPopup')
  const close = () => cancel()
  const dialogRef = useModalFocus<HTMLDivElement>(close)

  const current = session ? TOUCH_CALIBRATION_CORNERS[session.cornerIndex] : null
  const currentSamples = session && current ? session.samples[current.id] : []
  const currentPoint = representative(currentSamples)
  const completed = session
    ? session.cornerIndex + (session.phase === 'captured' || session.phase === 'complete' ? 1 : 0)
    : 0

  const save = () => {
    if (!session?.result) return
    updateNodeProperties(nodeId, {
      touchXMin: session.result.xMin,
      touchXMax: session.result.xMax,
      touchYMin: session.result.yMin,
      touchYMax: session.result.yMax,
      // Direction is half the answer: a range alone maps a reversed axis to
      // the mirror of where the press happened.
      touchFlipX: session.result.flipX === true,
      touchFlipY: session.result.flipY === true,
    })
    cancel()
  }

  const choosePort = () => {
    cancel()
    openBoardPopup()
  }

  if (!session) return null
  return createPortal(
        <div
          className={`nodrag nowheel ${styles.overlay}`}
          onMouseDown={(event) => { if (event.target === event.currentTarget) close() }}
        >
          <div
            ref={dialogRef}
            className={styles.dialog}
            role="dialog"
            aria-modal="true"
            aria-labelledby="touch-calibration-title"
            tabIndex={-1}
          >
            <header className={styles.header}>
              <div>
                <div className={styles.title} id="touch-calibration-title">Calibrate touch</div>
                <div className={styles.subtitle}>Measure this panel’s raw 12-bit touch range.</div>
              </div>
              <button type="button" className={styles.closeButton} onClick={close} aria-label="Close touch calibration">×</button>
            </header>

            {/*
              * The port, not the connection.
              *
              * Connecting is the wizard's job now, so the only thing left for
              * the user here is naming which board — and that is the one fact
              * the app cannot work out for itself.
              */}
            <div className={styles.connectionRow}>
              <span className={`${styles.connectionDot} ${serialConnected ? styles.connected : ''}`} aria-hidden="true" />
              <div className={styles.connectionText}>
                <strong>{selectedPort ? 'Board' : 'No board chosen'}</strong>
                <span>{selectedPort || 'Choose the port this panel is wired to'}</span>
              </div>
              {!selectedPort && (
                <button type="button" className={styles.secondaryButton} onClick={choosePort}>Choose port</button>
              )}
            </div>

            {serialError && <div className={styles.error} role="alert">{serialError}</div>}

            <div className={styles.captureLayout}>
              <CornerMap activeIndex={session.cornerIndex} completed={completed} />

              <section className={styles.capturePanel} aria-live="polite">
                <div className={styles.stepLine}>
                  {session.phase === 'prepare'
                    ? 'Step 1 of 2'
                    : `Corner ${session.cornerIndex + 1} of ${TOUCH_CALIBRATION_CORNERS.length}`}
                </div>

                {/*
                  * One button instead of a checklist.
                  *
                  * What the board has to be running to answer is this wizard's
                  * problem, not the user's: a measuring sketch built from the
                  * panel alone, so a graph that cannot be deployed — a screen
                  * with no LED output, say — calibrates just the same.
                  */}
                {session.phase === 'prepare' && (
                  <>
                    <h3>Put the measuring sketch on the board</h3>
                    <p>
                      This uploads a small sketch that reports raw touch readings, replacing
                      what the board is running. Your project goes back on afterwards.
                    </p>
                    <button
                      type="button"
                      className={styles.primaryButton}
                      disabled={!selectedPort || session.preparing || busy}
                      onClick={() => { void prepare() }}
                    >
                      {session.preparing ? 'Uploading…' : 'Upload calibration sketch'}
                    </button>
                    {session.preparing && (
                      <div className={styles.rawReadout}>{status.message}</div>
                    )}
                    {session.error && <div className={styles.error} role="alert">{session.error}</div>}
                  </>
                )}

                {session.phase === 'ready' && current && (
                  <>
                    <h3>Start at the {current.label}</h3>
                    <p>Use a stylus or fingertip. Start capture, then press and hold the marked corner until five readings arrive.</p>
                    <button type="button" className={styles.primaryButton} onClick={beginCorner}>
                      Start {current.label}
                    </button>
                    {/* A serial port that refused to open after a good upload:
                        the sketch is on the board, so the run is recoverable. */}
                    {session.error && <div className={styles.error} role="alert">{session.error}</div>}
                  </>
                )}

                {session.phase === 'collecting' && current && (
                  <>
                    <h3>Hold the {current.label}</h3>
                    <p>Keep steady while the running sketch sends raw samples.</p>
                    <div className={styles.sampleMeter} role="progressbar" aria-label={`${current.label} samples`} aria-valuemin={0} aria-valuemax={TOUCH_CALIBRATION_SAMPLES_PER_CORNER} aria-valuenow={currentSamples.length}>
                      {Array.from({ length: TOUCH_CALIBRATION_SAMPLES_PER_CORNER }, (_, index) => (
                        <span key={index} className={index < currentSamples.length ? styles.sampleFilled : ''} />
                      ))}
                    </div>
                    <div className={styles.rawReadout}>
                      {session.latest ? `Raw X ${session.latest.x} · Y ${session.latest.y}` : 'Waiting for a raw touch reading…'}
                    </div>
                  </>
                )}

                {session.phase === 'captured' && current && (
                  <>
                    <h3>{current.label[0].toUpperCase() + current.label.slice(1)} captured</h3>
                    <p>Lift your finger before moving to the next corner.</p>
                    <div className={styles.rawReadout}>Median X {currentPoint?.x} · Y {currentPoint?.y}</div>
                    <div className={styles.actions}>
                      <button type="button" className={styles.secondaryButton} onClick={retryCorner}>Retry corner</button>
                      <button type="button" className={styles.primaryButton} onClick={beginCorner}>
                        Capture {TOUCH_CALIBRATION_CORNERS[session.cornerIndex + 1].label}
                      </button>
                    </div>
                  </>
                )}

                {session.phase === 'complete' && (
                  <>
                    <h3>Calibration ready</h3>
                    {session.result ? (
                      <>
                        <p>Saving writes these onto the Touch Screen node. Upload your project afterwards to run with them.</p>
                        <dl className={styles.bounds}>
                          <div><dt>X min</dt><dd>{session.result.xMin}</dd></div>
                          <div><dt>X max</dt><dd>{session.result.xMax}</dd></div>
                          <div><dt>Y min</dt><dd>{session.result.yMin}</dd></div>
                          <div><dt>Y max</dt><dd>{session.result.yMax}</dd></div>
                        </dl>
                        {(session.result.flipX || session.result.flipY) && (
                          <p className={styles.axisNote}>
                            This digitiser counts backwards along{' '}
                            {session.result.flipX && session.result.flipY
                              ? 'both axes'
                              : session.result.flipX ? 'X (right to left)' : 'Y (bottom to top)'}.
                            Saved with the bounds, so presses land where you made them.
                          </p>
                        )}
                        <div className={styles.actions}>
                          <button type="button" className={styles.secondaryButton} onClick={restart}>Restart</button>
                          <button type="button" className={styles.primaryButton} onClick={save}>Save calibration</button>
                        </div>
                      </>
                    ) : (
                      <>
                        <div className={styles.error} role="alert">{session.error}</div>
                        <div className={styles.actions}>
                          <button type="button" className={styles.secondaryButton} onClick={restart}>Restart</button>
                          <button type="button" className={styles.primaryButton} onClick={retryCorner}>Retry last corner</button>
                        </div>
                      </>
                    )}
                  </>
                )}
              </section>
            </div>

            <footer className={styles.footer}>
              <span>The board runs a temporary measuring sketch. Upload your project again when you are done.</span>
              <button type="button" className={styles.cancelButton} onClick={close}>Cancel</button>
            </footer>
          </div>
        </div>,
        document.body,
  )
}

export default function TouchCalibrationBody({ nodeId }: { nodeId: string }) {
  const open = useTouchCalibrationStore((state) => state.session?.nodeId === nodeId)
  const start = useTouchCalibrationStore((state) => state.start)
  return (
    <>
      <button
        type="button"
        className={`nodrag ${styles.calibrateButton}`}
        onClick={() => start(nodeId)}
      >
        Calibrate touch
      </button>
      {open && <TouchCalibrationDialog nodeId={nodeId} />}
    </>
  )
}
