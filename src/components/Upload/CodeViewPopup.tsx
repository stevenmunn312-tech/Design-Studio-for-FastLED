import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useUploadStore } from '../../state/upload/uploadStore'
import styles from './Upload.module.css'
import { useModalFocus } from '../../hooks/useModalFocus'

// Read-only "show me the code" panel — the exact string the upload tab
// would export/upload, for learning the generated firmware or debugging a
// preview-vs-firmware mismatch. Opened from the node's "View Code" button.
// Line numbers are a display-only gutter (aria-hidden, unselectable) so they
// never end up in the Copy/Download text, which stay the raw generated code.
// `code` is null while the sketch is still being generated.
export default function CodeViewPopup({
  code,
  onUpload,
  uploadDisabled,
  uploadTitle,
  busy,
  preparing,
  downloadBlocked,
}: {
  code: string | null
  onUpload?: () => void
  uploadDisabled?: boolean
  uploadTitle?: string
  busy?: boolean
  /** Upload was clicked and its sketch is still being generated. */
  preparing?: boolean
  /** Why the sketch cannot be exported; Download is disabled while set. */
  downloadBlocked?: string
}) {
  const closeCodeView = useUploadStore((s) => s.closeCodeView)
  const dialogRef = useModalFocus<HTMLDivElement>(closeCodeView)
  const exportIno = useUploadStore((s) => s.exportIno)
  const copyResetRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'failed'>('idle')

  useEffect(() => () => {
    if (copyResetRef.current) clearTimeout(copyResetRef.current)
  }, [])

  const copyCode = async () => {
    try {
      await navigator.clipboard.writeText(code ?? '')
      setCopyState('copied')
    } catch {
      setCopyState('failed')
    }
    if (copyResetRef.current) clearTimeout(copyResetRef.current)
    copyResetRef.current = setTimeout(() => setCopyState('idle'), 2000)
  }

  const copyLabel = copyState === 'copied' ? 'Copied' : copyState === 'failed' ? 'Copy failed' : 'Copy'
  const lines = useMemo(() => (code ? code.split('\n') : []), [code])
  const lineCount = lines.length

  return createPortal(
    <div className={styles.overlay} onMouseDown={(e) => { if (e.target === e.currentTarget) closeCodeView() }}>
      <div ref={dialogRef} className={styles.codePopup} role="dialog" aria-modal="true" aria-label="Generated code" tabIndex={-1}>
        <div className={styles.popupHeader}>
          <span>Generated Sketch <span className={styles.codeLineCount}>{code === null ? 'generating…' : `${lineCount} lines`}</span></span>
          <div className={styles.codeHeaderActions}>
            {onUpload && (
              <button
                className={styles.consoleUploadBtn}
                onClick={onUpload}
                disabled={uploadDisabled}
                title={uploadTitle ?? 'Compile & upload this sketch to the board'}
              >
                {preparing ? 'Preparing…' : busy ? 'Uploading…' : '↑ Upload'}
              </button>
            )}
            <button className={styles.consoleCopyBtn} onClick={() => { if (code) exportIno(code) }} disabled={!code || !!downloadBlocked} title={downloadBlocked ?? 'Download the generated .ino sketch'}>
              Download
            </button>
            <button className={styles.consoleCopyBtn} onClick={copyCode} disabled={!code} title="Copy the full sketch as text" aria-live="polite">
              {copyLabel}
            </button>
            <button className={styles.closeBtn} onClick={closeCodeView} title="Close" aria-label="Close generated code">×</button>
          </div>
        </div>
        {code ? (
          <div className={styles.codeBody}>
            <div className={styles.codeGutter} aria-hidden="true">
              {lines.map((_, i) => <span key={i}>{i + 1}</span>)}
            </div>
            <pre className={styles.codeText}>{code}</pre>
          </div>
        ) : (
          <div className={styles.codeBody}>
            <pre className={styles.codeText} role={code === null ? 'status' : undefined}>
              {code === null ? '// generating the sketch…' : '// nothing to generate yet'}
            </pre>
          </div>
        )}
      </div>
    </div>,
    document.body
  )
}
