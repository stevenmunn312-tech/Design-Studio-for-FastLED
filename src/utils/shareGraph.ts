import { compressToEncodedURIComponent, decompressFromEncodedURIComponent } from 'lz-string'
import type { StudioNode, StudioEdge, WorkspaceExtras } from '../state/graphStore'
import type { SavedParts } from '../build/parts/savedParts'
import { NewerSaveFormatError, newerSaveFormat, withSaveFormat } from '../state/saveFormat'
import type { PersistedWorkspace } from '../state/workspacePersistence'
import { stripRuntimeFields } from '../state/runtimeFields'
import { scrubCredentials } from '../state/library/shareCredentials'
import { isWorkspacePayload, sanitizeWorkspacePayload } from './workspacePayload'

const HASH_KEY = 'share'

/** Browsers and chat apps start dropping links around here. The builder still
 *  returns the full URL; copying one longer than this warns. */
export const SHARE_URL_WARN_BYTES = 30 * 1024

type WorkspacePayload = { nodes: StudioNode[]; edges: StudioEdge[] } & WorkspaceExtras

export interface SharedWorkspaceRead {
  workspace: WorkspacePayload
  /** Nodes and edges left out because they had no loadable shape. */
  dropped: number
}

function urlFor(workspace: WorkspacePayload): string {
  // A link goes to someone else: the whole project, without any sign-ins.
  const { graphData, ...root } = stripRuntimeFields(workspace)
  const shared = {
    ...root,
    ...scrubCredentials(root),
    ...(graphData ? { graphData: Object.fromEntries(Object.entries(graphData).map(([id, graph]) => [id, scrubCredentials(graph)])) } : {}),
  }
  const compressed = compressToEncodedURIComponent(JSON.stringify(withSaveFormat(shared)))
  const url = new URL(window.location.href)
  url.hash = `${HASH_KEY}=${compressed}`
  return url.toString()
}

/**
 * The link for a workspace. Downloaded parts travel as their signed envelopes
 * so the link opens offline and in an app with no parts host. A signed package
 * adds roughly 1 to 4 KB per part to the compressed link; when those envelopes
 * would push it past `SHARE_URL_WARN_BYTES`, the link carries only each part's
 * id and revision instead, and the receiving app fetches them from the signed
 * index (`PartsLibrary.resolveReferenced`), telling the user about any it
 * cannot find. Part ids and revisions are public, so the short form leaks nothing.
 */
export function buildShareUrl(workspace: WorkspacePayload): string {
  const full = urlFor(workspace)
  const parts = workspace.parts
  if (full.length <= SHARE_URL_WARN_BYTES || !parts) return full
  if (!Object.values(parts).some((entry) => entry.envelope)) return full
  const refs: SavedParts = {}
  for (const [id, entry] of Object.entries(parts)) refs[id] = { revision: entry.revision }
  return urlFor({ ...workspace, parts: refs })
}

/** Null while the link is within the size most apps will carry. */
export function shareUrlSizeWarning(url: string): string | null {
  if (url.length <= SHARE_URL_WARN_BYTES) return null
  const kb = Math.ceil(url.length / 1024)
  return `This share link is ${kb} KB. Links past about 30 KB get cut off by browsers and chat apps. Use Save Project File for a project this size.`
}

/** The workspace a `#share=` link carries, or null when there is none or it is
 *  unreadable. Throws `NewerSaveFormatError` for a link a newer app made: it
 *  is refused whole, since sanitizing would drop what that app added. */
export function readSharedWorkspace(): SharedWorkspaceRead | null {
  const hash = window.location.hash.replace(/^#/, '')
  if (!hash.startsWith(`${HASH_KEY}=`)) return null
  const compressed = hash.slice(HASH_KEY.length + 1)
  let parsed: unknown
  try {
    const json = decompressFromEncodedURIComponent(compressed)
    if (!json) return null
    parsed = JSON.parse(json)
  } catch {
    return null
  }
  const newer = newerSaveFormat(parsed)
  if (newer !== null) throw new NewerSaveFormatError('share link', newer)
  try {
    if (!isWorkspacePayload(parsed)) return null
    const sanitized = sanitizeWorkspacePayload(parsed)
    if (!sanitized) return null
    // The version describes the link, not the workspace.
    const workspace: PersistedWorkspace & { formatVersion?: number } = { ...sanitized.workspace }
    delete workspace.formatVersion
    return { workspace, dropped: sanitized.dropped }
  } catch {
    return null
  }
}

export function clearShareHash() {
  history.replaceState(null, '', window.location.pathname + window.location.search)
}
