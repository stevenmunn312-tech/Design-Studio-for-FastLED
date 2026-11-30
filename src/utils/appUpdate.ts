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
