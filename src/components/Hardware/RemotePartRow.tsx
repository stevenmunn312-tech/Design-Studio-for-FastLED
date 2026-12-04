import { useEffect, useState } from 'react'
import { installedState, type InstallOutcome, type PartsLibrary } from '../../build/parts/partsLibrary'
import type { CategoryTree, IndexPart } from '../../build/parts/remote'
import styles from './RemotePartsSection.module.css'
import { Icon } from '../icons/Icon'

/** The sentence shown on a part when installing it did not work. */
function installFailureMessage(outcome: Exclude<InstallOutcome, { ok: true }>): string {
  switch (outcome.reason) {
    case 'needs-newer-app':
      return 'Needs a newer Design Studio. Update the app to use this part.'
    case 'network':
      return 'Could not download this part. Check your connection and try again.'
    case 'unverified':
      return 'This download could not be verified, so it was not installed.'
    case 'invalid':
      return 'This part’s data is not valid for this version, so it was not installed.'
    case 'kept':
      return 'A bundled or newer copy of this part is already in use.'
    default:
      return 'This part is not available to install.'
  }
}

function verificationLabel(part: IndexPart): string {
  return part.verification === 'bench' ? 'Bench-tested' : 'Reviewed'
}

function categoryPath(part: IndexPart, tree: CategoryTree): string {
  const first = part.categories[0]
  if (!first) return ''
  return tree.lineage(first).map((node) => node.label).reverse().join(' › ')
}

/**
 * The part's picture, fetched on demand and checked against the signed index
 * (hash, WebP, size bound) before it is shown. No picture, or one that fails
 * the check, shows the placeholder.
 */
function PartThumb({ part, library }: { part: IndexPart; library: PartsLibrary }) {
  const [src, setSrc] = useState<string | null>(null)
  const render = part.render
  useEffect(() => {
    if (!render || typeof URL.createObjectURL !== 'function') return
    let cancelled = false
    let url: string | null = null
    void library.renderBytes({ render }).then((bytes) => {
      if (cancelled || !bytes) return
      url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: 'image/webp' }))
      setSrc(url)
    })
    return () => {
      cancelled = true
      if (url) URL.revokeObjectURL(url)
    }
  }, [library, render])
  return (
    <span className={styles.thumb} aria-hidden="true">
      {src ? <img src={src} alt="" draggable={false} /> : <Icon name="field" size={18} />}
    </span>
  )
}

interface RemotePartRowProps {
  part: IndexPart
  library: PartsLibrary
  tree: CategoryTree
  /** Said first in the small print, where the row sits among bench parts. */
  origin?: string
  /** Told the part's id once it is installed, so the shelf can show where its card went. */
  onInstalled?: (partId: string) => void
}

/**
 * One part of the signed online library: its picture, where it is filed, how
 * far it was checked, and the button that downloads or updates it. The caller
 * re-renders on a catalogue change, which flips the row to Installed.
 */
export default function RemotePartRow({ part, library, tree, origin, onInstalled }: RemotePartRowProps) {
  const [working, setWorking] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const state = installedState(part)

  const install = async () => {
    setWorking(true)
    setError(null)
    const outcome = await library.install(part)
    setWorking(false)
    if (!outcome.ok) setError(installFailureMessage(outcome))
    else onInstalled?.(outcome.partId)
  }

  return (
    <li className={styles.part} title={state === 'installed' ? undefined : 'From the online parts library. Download to add it to the shelf.'}>
      <PartThumb part={part} library={library} />
      <span className={styles.copy}>
        <strong>{part.label}</strong>
        <small>
          {[origin, part.manufacturer, origin ? undefined : categoryPath(part, tree), verificationLabel(part)]
            .filter(Boolean).join(' · ')}
        </small>
        {error && <small className={styles.error} role="alert">{error}</small>}
      </span>
      {state === 'installed' && <span className={styles.badge}>Installed</span>}
      {state !== 'installed' && (
        <button
          type="button"
          className={styles.action}
          disabled={working}
          aria-label={`${state === 'update' ? 'Update' : 'Download'} ${part.label}`}
          onClick={() => { void install() }}
        >
          {working ? 'Working…' : state === 'update' ? `Update to rev ${part.revision}` : 'Download'}
        </button>
      )}
    </li>
  )
}
