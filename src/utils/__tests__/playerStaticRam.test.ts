import { describe, expect, it } from 'vitest'
import { BUNDLED_PATTERNS } from '../../state/patterns/bundledPatterns'
import { libraryDefaults, NODE_LIBRARY } from '../../state/nodeLibrary'
import type { GroupRegistry } from '../../state/graphEvaluator'
import type { StudioEdge, StudioNode } from '../../state/graphStore'
import { estimateFirmwareRam, findFirmwareRamBudgetIssue, sdPlayerStaticRamBytes } from '../firmwareRamEstimate'
import { validateGraph } from '../validateGraph'

const S3 = 'espressif-esp32-s3-devkitc-1'
const CLASSIC = 'esp32-generic-devkit-38pin'

function node(id: string, nodeType: string, properties: Record<string, unknown> = {}): StudioNode {
  const definition = NODE_LIBRARY.find((entry) => entry.type === nodeType)
  return {
    id, type: 'studioNode', position: { x: 0, y: 0 },
    data: {
      label: nodeType, nodeType, category: definition?.category ?? 'output',
      properties: { ...libraryDefaults(nodeType), ...properties },
      inputs: definition?.inputs ?? [], outputs: definition?.outputs ?? [],
    },
  } as StudioNode
}

/** The `pattern-collections` compile fixture's graph: bundled patterns
 *  `first` to `last`, counted from one, on a 16x16 matrix. */
function player(profileId: string, first: number, last: number, master: Record<string, unknown> = {}) {
  const patterns = BUNDLED_PATTERNS.slice(first - 1, last)
  const nodes = [
    node('board', 'Board', { profileId }), node('sd', 'SDCard'), node('amp', 'Amplifier'),
    node('master', 'PatternMaster', master),
    node('out', 'MatrixOutput', { form: 'matrix', width: 16, height: 16 }),
    node('collection', 'PatternCollection', { patternIds: patterns.map((pattern) => pattern.id) }),
  ]
  const edges = [
    { id: 'frame', source: 'master', sourceHandle: 'frame', target: 'out', targetHandle: 'frame' },
    { id: 'set', source: 'collection', sourceHandle: 'patternset', target: 'master', targetHandle: 'patternset' },
  ] as StudioEdge[]
  const groups = Object.fromEntries(patterns.map((pattern) => [pattern.id, pattern.subgraph])) as unknown as GroupRegistry
  return { nodes, edges, groups }
}

const staticBytes = ({ nodes, edges, groups }: ReturnType<typeof player>) =>
  sdPlayerStaticRamBytes(nodes, edges, estimateFirmwareRam(nodes, edges, undefined, groups)!.internalBytes, groups)

const issue = ({ nodes, edges, groups }: ReturnType<typeof player>) =>
  findFirmwareRamBudgetIssue(nodes, edges, undefined, groups)

describe('SD player static RAM', () => {
  // Global variables arduino-cli reported on 2026-12-27; an overflowing sketch
  // is the linker's region plus the overflow it named.
  it.each([
    [S3, 1, 40, 60_420], [S3, 41, 60, 64_684], [S3, 61, 80, 54_572],
    [S3, 81, 153, 197_828], [S3, 154, 213, 159_764], [S3, 81, 190, 249_820],
    [CLASSIC, 1, 10, 46_404], [CLASSIC, 41, 60, 66_396], [CLASSIC, 154, 175, 111_660],
    [CLASSIC, 81, 105, 141_276], [CLASSIC, 81, 153, 199_564],
  ])('%s, patterns %i-%i: within 8 KB of the measured %i bytes', (profileId, first, last, measured) => {
    expect(Math.abs(staticBytes(player(profileId, first, last))! - measured)).toBeLessThan(8 * 1024)
  })

  it('refuses the shows that overflowed the linker and passes the ones that linked', () => {
    for (const [profileId, first, last] of [[S3, 81, 213], [CLASSIC, 81, 105]] as const) {
      const show = player(profileId, first, last)
      const found = issue(show)
      expect(found?.message).toContain('Take some patterns out of the Pattern Collection')
      expect(validateGraph(show.nodes, show.edges, '', undefined, show.groups).errors).toContain(found!.message)
    }
    expect(issue(player(S3, 81, 190))).toBeNull()
    expect(issue(player(CLASSIC, 154, 175))).toBeNull()
  })

  it('leaves a Bluetooth player, whose libraries were not measured, to the graph budget', () => {
    expect(staticBytes(player(CLASSIC, 81, 105, { musicSource: 'Bluetooth' }))).toBeNull()
  })
})
