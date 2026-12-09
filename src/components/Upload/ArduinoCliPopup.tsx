import { useState } from 'react'
import { useUploadFields } from '../../state/upload/useUploadFields'
import styles from './Upload.module.css'
import { useModalFocus } from '../../hooks/useModalFocus'

// Shown when the helper is running but neither build engine is usable — fbuild
// isn't installed (it ships in backend/requirements.txt; a stale venv is the
// usual cause) and the recommended arduino-cli engine isn't found either. Two ways out
// for arduino-cli: point the helper at an existing binary, or have it download
// + install one.
export default function ArduinoCliPopup() {
  const { busy, locate, installCli, closeCliPopup } = useUploadFields('busy', 'locate', 'installCli', 'closeCliPopup')
  const dialogRef = useModalFocus<HTMLDivElement>(closeCliPopup)
  const [path, setPath] = useState('')
  const [error, setError] = useState<string | null>(null)

  async function handleLocate() {
    setError(null)
    const res = await locate(path.trim())
    if (!res.ok) setError(res.error ?? 'Could not use that file')
  }

  return (
    <div className={styles.overlay} onMouseDown={(e) => { if (e.target === e.currentTarget) closeCliPopup() }}>
      <div ref={dialogRef} className={styles.popup} role="dialog" aria-modal="true" aria-label="Compiler not found" tabIndex={-1}>
        <div className={styles.popupHeader}>
          <span>Compiler not found</span>
          <button className={styles.closeBtn} onClick={closeCliPopup} title="Close" aria-label="Close">×</button>
        </div>

        <div className={styles.note}>
          The build tools couldn't find the <code>arduino-cli</code> compiler. Point them at a copy you already have, or install one.
        </div>

        <div className={styles.sectionTitle}>Specify its location</div>
        <div className={styles.portRow}>
          <input
            className={styles.textInput}
            type="text"
            aria-label="Path to arduino-cli"
            placeholder={'e.g. C:\\tools\\arduino-cli.exe'}
            value={path}
            onChange={(e) => setPath(e.target.value)}
          />
          <button className={styles.refreshBtn} onClick={handleLocate} disabled={!path.trim() || busy} title="Use this path">Set</button>
        </div>
        {error && <div className={`${styles.note} ${styles.noteWarn}`}>{error}</div>}

        <div className={styles.divider} />

        <div className={styles.sectionTitle}>Or install it</div>
        <button className={styles.installBtn} onClick={installCli} disabled={busy}>
          {busy ? 'Installing…' : '⤓ Download & install arduino-cli'}
        </button>
        <div className={styles.note}>
          Downloads the official binary. Your board's support package installs from Build tools &amp; port before the first upload.
        </div>
      </div>
    </div>
  )
}
