import { ROOT_BOARD_NODE_ID } from '../build/hardware'

/** The board and port a project last uploaded one of its boards to. */
export interface ProjectUploadTarget {
  selectedFqbn: string
  selectedPort: string
  /**
   * The board link fingerprint (`boardLinkFingerprint`, 0 with no link) of
   * the project firmware last flashed onto this board: the slot table's hash
   * with the link id and key it was signed with, so the Upload tab can say
   * which linked boards run an older link or an old key. Absent until the
   * board's first project upload. See docs/design/multi-board.md#board-links, "Upload".
   */
  flashedLink?: number
  /** Uploads go over the network (wirelessUpdates.ts), not to `selectedPort`. */
  overNetwork?: boolean
}

/**
 * One upload target per Board node, keyed by the Board's id. The primary
 * board's entry is always under `PRIMARY_UPLOAD_TARGET_KEY`, whatever the
 * primary Board node happens to be called, so every reader agrees on which
 * entry is "the project's".
 * See docs/design/multi-board.md, "Upload targets".
 */
export type ProjectUploadTargets = Record<string, ProjectUploadTarget>

export const PRIMARY_UPLOAD_TARGET_KEY = ROOT_BOARD_NODE_ID

export function normalizeUploadTarget(value: unknown): ProjectUploadTarget | undefined {
  if (!value || typeof value !== 'object') return undefined
  const maybe = value as Partial<ProjectUploadTarget>
  if (typeof maybe.selectedFqbn !== 'string' || typeof maybe.selectedPort !== 'string') return undefined
  const hash = maybe.flashedLink
  return {
    selectedFqbn: maybe.selectedFqbn,
    selectedPort: maybe.selectedPort,
    // A 32-bit FNV-1a value, or nothing: a hand-edited save cannot make a
    // board read as up to date with a hash no schema produces.
    ...(typeof hash === 'number' && Number.isInteger(hash) && hash >= 0 && hash <= 0xffffffff
      ? { flashedLink: hash } : {}),
    ...(maybe.overNetwork === true ? { overNetwork: true } : {}),
  }
}

export function sameUploadTarget(a: ProjectUploadTarget | undefined, b: ProjectUploadTarget | undefined): boolean {
  return (a?.selectedFqbn ?? '') === (b?.selectedFqbn ?? '')
    && (a?.selectedPort ?? '') === (b?.selectedPort ?? '')
    && a?.flashedLink === b?.flashedLink
    && (a?.overNetwork ?? false) === (b?.overNetwork ?? false)
}

/** The saved `uploadTargets` map, with every entry cleaned; absent when none survives. */
export function normalizeProjectUploadTargets(
  source: { uploadTargets?: unknown } | null | undefined,
): { uploadTargets: ProjectUploadTargets | undefined } {
  const targets: ProjectUploadTargets = {}
  const raw = source?.uploadTargets
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    for (const [boardId, value] of Object.entries(raw as Record<string, unknown>)) {
      const target = normalizeUploadTarget(value)
      if (boardId && target) targets[boardId] = target
    }
  }
  return {
    uploadTargets: Object.keys(targets).length > 0 ? targets : undefined,
  }
}
