// What the Upload tab calls the local helper (`backend/`): the build tools.
//
// "Helper" is its name in the code and on the command line; to someone
// flashing a board it is the thing that compiles and uploads, so every piece
// of user copy says "build tools", as the First project guide does. This is
// also the one place that says how to start them, because the answer differs
// by how Studio was opened: the portable desktop build starts them itself,
// while a source checkout starts them from the terminal. An embedded demo has
// none to start (docs/design/embed-mode.md), so it says where to get them.

import { BACKEND_URL } from './backendClient'
import { PUBLIC_SITE_URL } from './communityUpload'
import { EMBEDDED } from './embedMode'

/** What an embedded demo says in place of "not running": the build tools come
 *  with the desktop version. `DesktopDownloadNotice` follows it with the link. */
export const DESKTOP_DOWNLOAD_MESSAGE = 'Download the desktop version to use build tools.'

/** The public site as a visitor reads it: the address without its scheme. */
export const PUBLIC_SITE_LABEL = new URL(PUBLIC_SITE_URL).host

/**
 * True when this page is served by the build tools themselves, which is how
 * the portable desktop build runs: the launcher serves the static site from
 * the same process as the helper. A Vite dev or preview server has its own
 * origin.
 */
export function servedByBuildTools(pageUrl = typeof window === 'undefined' ? undefined : window.location.href): boolean {
  if (!pageUrl) return false
  try {
    return loopbackOrigin(new URL(pageUrl)) === loopbackOrigin(new URL(BACKEND_URL))
  } catch {
    return false
  }
}

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]'])

/** An origin with every loopback name read as one, since the launcher's
 *  `localhost:8008` is the same process when opened as `127.0.0.1:8008`. */
function loopbackOrigin(url: URL): string {
  const host = LOOPBACK_HOSTS.has(url.hostname) ? 'loopback' : url.hostname
  return `${url.protocol}//${host}:${url.port}`
}

/**
 * True when this page came from a web server rather than this computer: the
 * public site, or anywhere else Studio is hosted. Nobody there has a source
 * checkout or a terminal to run a helper in; the build tools they can get are
 * the desktop version's.
 */
export function servedFromTheWeb(pageUrl = typeof window === 'undefined' ? undefined : window.location.href): boolean {
  if (!pageUrl) return false
  try {
    const url = new URL(pageUrl)
    return /^https?:$/.test(url.protocol) && !LOOPBACK_HOSTS.has(url.hostname)
  } catch {
    return false
  }
}

/** The "not running" sentence, with the way to start them for this setup. */
export function buildToolsOfflineHint(bundled = servedByBuildTools(), embedded = EMBEDDED, hosted = servedFromTheWeb()): string {
  if (embedded) return `${DESKTOP_DOWNLOAD_MESSAGE} ${PUBLIC_SITE_LABEL}`
  if (hosted && !bundled) {
    return `Build tools are not running. They come with the desktop version: start it if it is installed, or download it from ${PUBLIC_SITE_LABEL}, then press Retry.`
  }
  return bundled
    ? 'Build tools are not running. The desktop build starts them with Studio: close Studio and open it again from its launcher, then press Retry.'
    : 'Build tools are not running. In a source checkout, run npm run helper in a second terminal (npm run dev starts them too), then press Retry.'
}
