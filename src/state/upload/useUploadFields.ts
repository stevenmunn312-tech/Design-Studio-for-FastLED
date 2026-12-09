import { useShallow } from 'zustand/react/shallow'
import { useUploadStore, type UploadState } from './uploadStore'

/**
 * The named fields of the upload store, re-rendering only when one of them
 * changes. `useUploadStore()` with no selector re-renders on every change to
 * the store, and during a build that is every chunk of log: a popup that
 * shows only the port was redrawn hundreds of times a compile.
 */
export function useUploadFields<K extends keyof UploadState>(...keys: K[]): Pick<UploadState, K> {
  return useUploadStore(useShallow((state) => {
    const picked = {} as Pick<UploadState, K>
    for (const key of keys) picked[key] = state[key]
    return picked
  }))
}
