import { useMemo } from 'react'
import { usePartCatalogueVersion } from '../../build/parts/usePartCatalogueVersion'
import { getPartsLibrary, installedState, type PartsLibrary } from '../../build/parts/partsLibrary'
import { searchParts, type IndexPart } from '../../build/parts/remote'
import { offeredParts } from '../../build/parts/remote/indexSchema'
import styles from './RemotePartsSection.module.css'
import RemotePartRow from './RemotePartRow'
import { useRemoteParts, type RemotePartsState } from './useRemoteParts'

const MAX_RESULTS = 12

interface RemotePartsSectionProps {
  query: string
  /** Online parts the shelf already shows inside their categories; not repeated here. */
  placed?: ReadonlySet<string>
  /** Test seam; the app uses the shared library. */
  library?: PartsLibrary
}

/**
 * Parts from the signed online library that the shelf's categories do not
 * show: updates for installed parts, and search matches filed under no shelf
 * category. Renders nothing when no parts host is configured.
 */
const NONE_PLACED: ReadonlySet<string> = new Set()

export default function RemotePartsSection({ library = getPartsLibrary(), ...rest }: RemotePartsSectionProps) {
  const remote = useRemoteParts(library)
  return <RemotePartsList {...rest} library={library} remote={remote} />
}

interface RemotePartsListProps extends RemotePartsSectionProps {
  library: PartsLibrary
  /** The index as its one loader holds it; the shelf loads it once for itself and this list. */
  remote: RemotePartsState
}

export function RemotePartsList({ query, placed = NONE_PLACED, library, remote }: RemotePartsListProps) {
  // The catalogue moves when a part registers, which flips its row to Installed.
  const catalogueVersion = usePartCatalogueVersion()
  const trimmed = query.trim()

  const { matches, updates, total } = useMemo(() => {
    if (remote.status !== 'ready') return { matches: [] as IndexPart[], updates: [] as IndexPart[], total: 0 }
    const offered = offeredParts(remote.index)
    const updatable = offered.filter((part) => installedState(part) === 'update')
    const found = trimmed === ''
      ? []
      : searchParts(offered, trimmed, remote.tree)
        .filter((part) => installedState(part) !== 'bundled' && !placed.has(part.partId))
    return { matches: found.slice(0, MAX_RESULTS), updates: updatable, total: found.length }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- installedState reads the catalogue
  }, [remote, trimmed, placed, catalogueVersion])

  if (remote.status === 'off' || remote.status === 'loading') return null
  if (remote.status === 'unavailable') {
    if (trimmed === '') return null
    const text = remote.reason === 'needs-newer-app'
      ? 'The online parts library needs a newer Design Studio.'
      : remote.reason === 'cannot-verify'
        ? 'This app cannot verify downloads here, so the online parts library is off.'
        : 'The online parts library is unavailable right now.'
    return <p className={styles.note} role="status">{text}</p>
  }

  const renderPart = (part: IndexPart) => (
    <RemotePartRow key={part.partId} part={part} library={library} tree={remote.tree} />
  )

  const updateOnly = updates.filter((part) => !matches.some((match) => match.partId === part.partId))
  // Matches the categories show need no second heading here.
  const showSearch = trimmed !== '' && (matches.length > 0 || placed.size === 0)
  if (!showSearch && updateOnly.length === 0) return null

  return (
    <section className={styles.section} aria-label="Online parts library">
      {updateOnly.length > 0 && (
        <>
          <h3 className={styles.heading}>Updates available</h3>
          <ul className={styles.list}>{updateOnly.map(renderPart)}</ul>
        </>
      )}
      {showSearch && (
        <>
          <h3 className={styles.heading}>
            Online parts library{remote.offline ? ' (saved copy)' : ''}
          </h3>
          {matches.length > 0
            ? <ul className={styles.list}>{matches.map(renderPart)}</ul>
            : <p className={styles.note}>No online parts match “{trimmed}”.</p>}
          {total > matches.length && (
            <p className={styles.note}>Showing {matches.length} of {total}. Narrow the search to see the rest.</p>
          )}
        </>
      )}
    </section>
  )
}
