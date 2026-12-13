import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './themes/tokens.css'
import App from './App'
import { ErrorBoundary } from './components/Layout/ErrorBoundary'
import { removeOfflineInstall, servedByDesktopApp, updateIsArriving } from './utils/appUpdate'
import { EMBEDDED } from './utils/embedMode'
import { hydrateProjectStorage } from './state/projectStore'
import { rememberOpenScreens, uploadUnderWay } from './state/reopenAfterReload'

// Dev-only: warn if any infinitely-animated element grows a CSS filter again
// (an unbounded GPU-memory leak in Chromium). Tree-shaken out of production.
if (import.meta.env.DEV) import('./dev/animationFilterGuard')

// A lazy chunk that will not load means this page is older than the files
// behind it: an update (a rebuilt desktop app, a new deploy) activated a new
// service worker, which dropped the old hashed chunks while the old shell was
// still on screen. With no chunk the popup that asked for it throws and the
// whole app unmounts to a blank window. Reloading picks up the new shell; the
// stamp stops a loop when the chunk is missing for some other reason.
function reloadOnce(): boolean {
  const stamp = 'design-studio-for-fastled.chunk-reload'
  try {
    if (Date.now() - Number(sessionStorage.getItem(stamp) ?? 0) < 30_000) return false
    sessionStorage.setItem(stamp, String(Date.now()))
  } catch {
    return false
  }
  // The screen that was asked for opens again on the new build.
  rememberOpenScreens()
  window.location.reload()
  return true
}

window.addEventListener('vite:preloadError', (event) => {
  // Not under a build or an upload: the reload would cut the page off from a
  // board that is half flashed. The screen that asked reports that it could
  // not open, and the status bar keeps the reload on offer for afterwards.
  if (uploadUnderWay()) {
    void import('./state/uiStore').then(({ useUiStore }) => {
      useUiStore.getState().setUpdateReady()
      useUiStore.getState().setStatus('An update is installed, so that screen cannot open yet. Reload the app when the upload has finished.', 'error')
    })
    return
  }
  if (reloadOnce()) event.preventDefault()
})

// The same update, caught earlier. The first page load after an update is
// still served from the old precache, and the new service worker takes over
// some seconds later. Reloading at that moment puts the new build on screen
// in the same launch, instead of leaving the old one running (old bundled
// patterns included) until the app is opened a second time. A first install
// has no previous controller and needs no reload. Once the person has started
// working the reload would pull the page from under them (an upload under
// way, a dialog half filled in), so from then on it is only offered.
const serviceWorkers = 'serviceWorker' in navigator ? navigator.serviceWorker : undefined

// The desktop app's helper serves this page from disk, checked on every load,
// so an offline copy there only ever held the build from before an update.
const DESKTOP = servedByDesktopApp()

// The offline install. An embedded demo (`?iframe=true`) runs inside someone
// else's page for one visit, so it installs nothing (docs/design/embed-mode.md).
if (serviceWorkers && !EMBEDDED && !DESKTOP && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    void serviceWorkers.register('/sw.js', { scope: '/' })
  })
}
if (serviceWorkers?.controller && !DESKTOP) {
  let working = false
  const startWorking = () => { working = true }
  window.addEventListener('pointerdown', startWorking, { capture: true, once: true })
  window.addEventListener('keydown', startWorking, { capture: true, once: true })
  serviceWorkers.addEventListener('controllerchange', () => {
    if (!working) {
      reloadOnce()
      return
    }
    void import('./state/uiStore').then(({ useUiStore }) => {
      useUiStore.getState().setStatus('An update is installed. Reload the app to use it.', 'info')
      useUiStore.getState().setUpdateReady()
    })
  })
}

const root = document.getElementById('root')!

let started = false

// The project list is read from IndexedDB, which answers later: the app opens
// once it is in the store, so nothing is opened or saved over a list still on
// its way. It settles either way; without IndexedDB the store already holds
// what localStorage had.
function start(): void {
  if (started) return
  started = true
  void hydrateProjectStorage().then(() => {
    createRoot(root).render(
      <StrictMode>
        <ErrorBoundary label="Design Studio" root>
          <App />
        </ErrorBoundary>
      </StrictMode>
    )
  })
}

// How long the update notice may stand before the app opens anyway, on the
// build it has. The reload above still follows if the update lands later.
const UPDATE_HOLD_MS = 45_000

// That reload used to arrive ten or more seconds after the project had opened,
// blanking the window on someone already editing. When an update is on its way
// in, wait for it behind a notice and open once, on the new build.
function startAfterUpdate(): void {
  void updateIsArriving(serviceWorkers).then((arriving) => {
    if (!arriving) {
      start()
      return
    }
    const notice = document.createElement('p')
    notice.setAttribute('role', 'status')
    notice.textContent = 'Finishing an update…'
    notice.style.cssText = 'margin:0;height:100vh;display:grid;place-items:center;'
      + 'font:14px system-ui,sans-serif;color:var(--text-secondary,#9aa3ad);background:var(--bg-primary,#0d0f12)'
    root.append(notice)
    setTimeout(() => {
      notice.remove()
      start()
    }, UPDATE_HOLD_MS)
  }, start)
}

// On the desktop app, take down the offline install an earlier build left
// behind. When its worker served this page, the page is the old build: reload
// once to get the current one from the helper.
if (DESKTOP) {
  const cacheStore = 'caches' in window ? window.caches : undefined
  void removeOfflineInstall(serviceWorkers, cacheStore).then((wasServing) => {
    if (!wasServing || !reloadOnce()) start()
  }, start)
} else {
  startAfterUpdate()
}
