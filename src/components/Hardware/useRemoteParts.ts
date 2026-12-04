// The online parts library for the shelf: the verified index, once per session.
//
// With no parts host configured this does nothing: no effect runs a request and
// the state is `off`, so the shelf shows nothing extra.

import { useEffect, useState } from 'react'
import { getPartsLibrary, type PartsLibrary } from '../../build/parts/partsLibrary'
import { buildCategoryTree, type CategoryTree, type IndexLoadResult, type PartsIndex } from '../../build/parts/remote'
import { adoptIndexCategories } from './shelfGrouping'

export type RemotePartsState =
  | { status: 'off' }
  | { status: 'loading' }
  | { status: 'ready'; index: PartsIndex; tree: CategoryTree; offline: boolean }
  | { status: 'unavailable'; reason: 'offline' | 'needs-newer-app' | 'cannot-verify' | 'invalid' }

/**
 * Each library's one network refresh this session, shared by every mount. A
 * second mount while the first is still loading (React's StrictMode, or a
 * quick tab switch on a fresh install) waits for it instead of reading an
 * empty cache. A failed refresh is forgotten, so the next mount tries again.
 */
const sessionLoads = new WeakMap<PartsLibrary, Promise<IndexLoadResult>>()

function sessionIndex(library: PartsLibrary): Promise<IndexLoadResult> {
  let load = sessionLoads.get(library)
  if (!load) {
    load = library.loadIndex({ refresh: true })
    sessionLoads.set(library, load)
    const settled = load
    void settled.then((result) => {
      if (!result.ok && sessionLoads.get(library) === settled) sessionLoads.delete(library)
    }, () => {
      if (sessionLoads.get(library) === settled) sessionLoads.delete(library)
    })
  }
  return load
}

export function useRemoteParts(library: PartsLibrary = getPartsLibrary()): RemotePartsState {
  const [state, setState] = useState<RemotePartsState>(
    library.configured ? { status: 'loading' } : { status: 'off' },
  )

  useEffect(() => {
    if (!library.configured) return
    let cancelled = false
    void sessionIndex(library).then((result) => {
      if (cancelled) return
      if (result.ok) {
        adoptIndexCategories(result.index.categories)
        setState({
          status: 'ready',
          index: result.index,
          tree: buildCategoryTree(result.index.categories, result.index.parts),
          offline: result.refreshError !== undefined,
        })
      } else if (result.reason === 'needs-newer-app' || result.reason === 'cannot-verify' || result.reason === 'invalid') {
        setState({ status: 'unavailable', reason: result.reason })
      } else {
        setState({ status: 'unavailable', reason: 'offline' })
      }
    }, () => {
      if (!cancelled) setState({ status: 'unavailable', reason: 'offline' })
    })
    return () => { cancelled = true }
  }, [library])

  return library.configured ? state : { status: 'off' }
}
