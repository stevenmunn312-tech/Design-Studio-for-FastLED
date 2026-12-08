// Start-up handling of an app update delivered by the service worker.
//
// After an update (a rebuilt desktop app, a new deploy) the first page load is
// still served from the old precache. The new service worker installs in the
// background and takes over some seconds later, and the page must then reload:
// the old shell's lazy chunks are gone. Reloading at that moment used to blank
// a project the user had already started editing. So start-up asks first: when
// an update is on its way in, the app waits for it behind a short notice and
// opens once, on the new build.

/** The slice of a service worker registration this module reads. */
export interface UpdateRegistration {
  installing: unknown
  waiting: unknown
  update: () => Promise<unknown>
}

export interface UpdateContainer {
  controller: unknown
  getRegistration: () => Promise<UpdateRegistration | undefined>
}

/** How long start-up may spend asking whether an update exists. */
export const UPDATE_CHECK_MS = 1500

function within<T>(promise: Promise<T>, ms: number): Promise<T | undefined> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(undefined), ms)
    promise.then(
      (value) => { clearTimeout(timer); resolve(value) },
      () => { clearTimeout(timer); resolve(undefined) },
    )
  })
}

/**
 * Whether a new version is installing right now, so the page is about to be
 * reloaded onto it. False on a first install (nothing controls the page yet),
 * when there is no update, and when the check does not answer in time: a slow
 * or absent network must not hold the app shut.
 */
export async function updateIsArriving(
  container: UpdateContainer | undefined,
  checkMs: number = UPDATE_CHECK_MS,
): Promise<boolean> {
  if (!container?.controller) return false
  const registration = await within(container.getRegistration(), checkMs)
  if (!registration) return false
  if (registration.installing || registration.waiting) return true
  await within(registration.update(), checkMs)
  return Boolean(registration.installing || registration.waiting)
}

/**
 * Whether the desktop app's helper served this page. It answers
 * `/helper-origin.js` with its own address; every other host serves the empty
 * file, so the global stays unset.
 */
export function servedByDesktopApp(): boolean {
  return typeof window !== 'undefined'
    && typeof (window as { __FLS_HELPER_ORIGIN__?: unknown }).__FLS_HELPER_ORIGIN__ === 'string'
}

/** The slices of the service worker container and Cache Storage that removal reads. */
export interface InstalledWorkers {
  controller: unknown
  getRegistrations: () => Promise<readonly { unregister: () => Promise<boolean> }[]>
}

export interface CacheStore {
  keys: () => Promise<string[]>
  delete: (key: string) => Promise<boolean>
}

/** How long start-up may spend removing an old offline install. */
export const REMOVAL_MS = 3000

/**
 * Removes the offline install: every service worker registration and every
 * cache it filled. The desktop app serves its page from its own helper, so an
 * offline copy only ever held the build from before an update, and the first
 * launch after the update kept running it. Resolves true when an old worker was
 * serving this very page, which then needs one reload to come from the helper.
 * A removal that does not answer in time lets the app open on what it has.
 */
export async function removeOfflineInstall(
  container: InstalledWorkers | undefined,
  cacheStore: CacheStore | undefined,
  ms: number = REMOVAL_MS,
): Promise<boolean> {
  if (!container) return false
  const serving = Boolean(container.controller)
  const removal = (async () => {
    const registrations = await container.getRegistrations().catch(() => [])
    await Promise.all(registrations.map((registration) => registration.unregister().catch(() => false)))
    const keys = cacheStore ? await cacheStore.keys().catch(() => []) : []
    await Promise.all(keys.map((key) => cacheStore!.delete(key).catch(() => false)))
    return true
  })()
  return Boolean(await within(removal, ms)) && serving
}
