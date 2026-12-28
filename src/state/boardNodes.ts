/*
 * Board nodes: creating one, the root board every project has, and the clock
 * sync and board link settings kept on it.
 * Split from graphStore.ts, which still exports the public names.
 */
import { boardLinkSettings } from './peripherals/boardLinkKey'
import { useUiStore } from './uiStore'
import { boardProfileById } from '../build/boards/boardProfiles'
import { DEFAULT_BOARD_PROFILE_ID, ROOT_BOARD_NODE_ID } from '../build/hardware'
import { DEFAULT_BOARD_CONTROLLER_PROPERTIES } from '../build/controllerSettings'
import { boardNodesIn, isBoardAttachedNodeType } from '../build/boardPartition'
import { isNetworkEndpointNodeType } from '../build/boardLinks'
import { type BoardClockSync, type StudioNode } from './graphStoreTypes'

export function boardClockSync(value: unknown): BoardClockSync {
  return value === 'leader' || value === 'follower' ? value : 'off'
}

/** Extra boards stack below the primary's hidden slot, one row each. */
const BOARD_NODE_ROW_HEIGHT = 120

export function createBoardNode(
  id: string,
  profileId = DEFAULT_BOARD_PROFILE_ID,
  ordinal = 0,
  clockSync: BoardClockSync = 'off',
): StudioNode {
  const profile = boardProfileById(profileId)
  return {
    id,
    type: 'studioNode',
    position: { x: -720, y: -360 + ordinal * BOARD_NODE_ROW_HEIGHT },
    hidden: true,
    selectable: false,
    draggable: false,
    data: {
      label: 'Board',
      nodeType: 'Board',
      category: 'output',
      properties: { profileId: profile?.id ?? DEFAULT_BOARD_PROFILE_ID, ...DEFAULT_BOARD_CONTROLLER_PROPERTIES, clockSync },
      inputs: [],
      outputs: [],
    },
  } as StudioNode
}

export function createRootBoardNode(profileId = DEFAULT_BOARD_PROFILE_ID): StudioNode {
  return createBoardNode(ROOT_BOARD_NODE_ID, profileId)
}

/** The smallest free `board-<n>`, n ≥ 2. Ids are never reused within a load
 *  only because the gap is filled: remove board-2 and the next add is board-2
 *  again, which is what a user who deleted a mistake expects. */
export function nextBoardNodeId(nodes: readonly StudioNode[]): string {
  const taken = new Set(nodes.map((node) => node.id))
  for (let n = 2; ; n += 1) {
    const id = `board-${n}`
    if (!taken.has(id)) return id
  }
}

function v1BoardProperties(properties: Record<string, unknown>): Record<string, unknown> {
  const current = { ...properties }
  delete current.usePsram
  delete current.usbCdcOnBoot
  return current
}

/**
 * The board link's settings, when a Board carries them: a malformed `linkId`
 * is dropped (the repair, or the next first link, assigns one) and a
 * `linkChannel` that is not a channel reads as the default. Absent stays
 * absent, so a project that never linked saves exactly as before. See
 * docs/design/multi-board.md#board-links.
 */
function withBoardLinkSettingsNormalized(properties: Record<string, unknown>): Record<string, unknown> {
  if (!('linkId' in properties) && !('linkChannel' in properties)) return properties
  const settings = boardLinkSettings(properties)
  const next = { ...properties }
  if (settings.linkId) next.linkId = settings.linkId
  else delete next.linkId
  if ('linkChannel' in next) next.linkChannel = settings.channel
  return next
}

/**
 * Every Board node is kept and brought to the same shape: hidden, fixed,
 * controller defaults filled in, a resolved profile and a valid `clockSync`.
 * The primary is `board-root` when present, else the first Board; its id is
 * never rewritten, because parts name it. See docs/design/multi-board.md.
 */
export function ensureRootBoardNode(nodes: StudioNode[]): StudioNode[] {
  const boardNodes = boardNodesIn(nodes)
  if (boardNodes.length === 0) return [...nodes, createRootBoardNode()]
  const boardIds = new Set(boardNodes.map((board) => board.id))
  return nodes.map((node) => {
    if (!boardIds.has(node.id)) return node
    const props = (node.data.properties ?? {}) as Record<string, unknown>
    const currentProps = v1BoardProperties(props)
    const explicitProfileId = typeof props.profileId === 'string' && props.profileId
      ? props.profileId
      : DEFAULT_BOARD_PROFILE_ID
    return {
      ...node,
      hidden: true,
      selectable: false,
      draggable: false,
      data: {
        ...node.data,
        label: 'Board',
        category: 'output',
        properties: withBoardLinkSettingsNormalized({
          ...DEFAULT_BOARD_CONTROLLER_PROPERTIES,
          ...currentProps,
          profileId: explicitProfileId,
          clockSync: boardClockSync(props.clockSync),
        }),
        inputs: [],
        outputs: [],
      },
    }
  })
}

/**
 * A part added while a non-primary board is active belongs to that board.
 * Only the attachment is written, and only when the part carries none and
 * the active board is a real, non-primary Board: a one-board project keeps
 * its parts `boardId`-free, so its save reads exactly as before.
 *
 * A network endpoint (Web Remote, Home Assistant, DMX, DDP, Stream Output) added to the root
 * graph is stamped the same way, since it too runs on one board; one added
 * inside a group is not, because only root nodes are anchored to a board.
 */
export function stampActiveBoard(node: StudioNode, rootNodes: readonly StudioNode[], inRootGraph: boolean): StudioNode {
  const attached = isBoardAttachedNodeType(node.data.nodeType)
    || (inRootGraph && isNetworkEndpointNodeType(node.data.nodeType))
  if (!attached) return node
  const properties = (node.data.properties ?? {}) as Record<string, unknown>
  if (typeof properties.boardId === 'string' && properties.boardId) return node
  const { activeBoardId } = useUiStore.getState()
  const boards = boardNodesIn(rootNodes)
  if (boards.length < 2 || activeBoardId === boards[0].id) return node
  if (!boards.some((board) => board.id === activeBoardId)) return node
  return { ...node, data: { ...node.data, properties: { ...properties, boardId: activeBoardId } } }
}
