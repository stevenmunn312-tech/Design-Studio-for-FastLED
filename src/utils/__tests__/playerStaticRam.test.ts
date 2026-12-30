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
  // is the linker's region plus the overflow it named. The rows from pattern 81
  // on and classic 154-175 were measured on 2026-12-30, after the audio
  // patterns were rebuilt. Rows 1-40, 41-60, classic 1-10 and S3 1-213 were
  // measured again that night after the standard patterns were reworked; 61-80
  // came out unchanged.
  it.each([
    [S3, 1, 40, 61_740], [S3, 41, 60, 57_828], [S3, 61, 80, 54_572],
    [S3, 81, 153, 156_668], [S3, 154, 213, 148_764], [S3, 81, 190, 198_236],
    [CLASSIC, 1, 10, 52_060], [CLASSIC, 41, 60, 59_540], [CLASSIC, 154, 175, 101_732],
    [CLASSIC, 81, 105, 104_716], [CLASSIC, 81, 153, 158_404],
    [S3, 81, 213, 232_652], [S3, 1, 213, 261_748],
  ])('%s, patterns %i-%i: within 8 KB of the measured %i bytes', (profileId, first, last, measured) => {
    expect(Math.abs(staticBytes(player(profileId, first, last))! - measured)).toBeLessThan(8 * 1024)
  })

  it('refuses a show that overflows the linker or leaves too little heap, and passes the rest', () => {
    // On ESP32-S3 every show of bundled patterns links at 16x16. All 213 (261,748)
    // are refused because they leave less than the heap the player reserves.
    // Classic 81-153 overflows its linker region by 33,824.
    for (const [profileId, first, last] of [[S3, 1, 213], [CLASSIC, 81, 153]] as const) {
      const show = player(profileId, first, last)
      const found = issue(show)
      expect(found?.message).toContain('Take some patterns out of the Pattern Collection')
      expect(validateGraph(show.nodes, show.edges, '', undefined, show.groups).errors).toContain(found!.message)
    }
    expect(issue(player(S3, 81, 190))).toBeNull()
    expect(issue(player(S3, 81, 213))).toBeNull()
    expect(issue(player(CLASSIC, 154, 175))).toBeNull()
    expect(issue(player(CLASSIC, 81, 105))).toBeNull()
  })

  it('counts Code arrays and audio history inside groups', () => {
    const wire = (source: string, target: string, port: string, targetPort = port) =>
      ({ id: `${source}-${target}`, source, sourceHandle: port, target, targetHandle: targetPort }) as StudioEdge
    const group = (id: string, groupId: string, port: string) => {
      const made = node(id, 'Group', { groupId })
      made.data.outputs = [{ id: port, label: port, dataType: port }] as typeof made.data.outputs
      return made
    }
    const inner = {
      nodes: [node('in', 'GroupInput', { paramId: 'audio' }), node('beat', 'BeatDetect'),
        node('code', 'Code', { globalCode: 'static float history[1000];' }), node('go', 'GroupOutput')],
      edges: [wire('in', 'beat', 'out', 'audio'), wire('beat', 'code', 'beat', 'a'), wire('code', 'go', 'frame')],
    }
    const outer = { nodes: [node('mic', 'Audio'), group('g', 'inner', 'frame'), node('go', 'GroupOutput')],
      edges: [wire('mic', 'g', 'audio'), wire('g', 'go', 'frame')] }
    // The same pattern written flat, and wrapped in a group.
    const flat = { nodes: [node('mic', 'Audio'), ...inner.nodes.slice(1)],
      edges: [wire('mic', 'beat', 'audio'), ...inner.edges.slice(1)] }
    const collection = { nodes: [node('collection', 'PatternCollection', { patternIds: ['p'] }), node('go', 'GroupOutput')],
      edges: [wire('collection', 'go', 'patternset')] }
    const show = player(S3, 1, 1)
    const bytes = (nodes: StudioNode[], edges: StudioEdge[], groups: Record<string, unknown>) =>
      sdPlayerStaticRamBytes(nodes, edges, 0, groups as GroupRegistry)!
    const listing = (pattern: unknown) => bytes(
      show.nodes.map((n) => n.id === 'collection' ? node('collection', 'PatternCollection', { patternIds: ['p'] }) : n),
      show.edges, { p: pattern, inner })
    const expected = listing(flat)
    expect(expected).toBeGreaterThan(listing({ nodes: [], edges: [] }) + 4000)
    expect(listing(outer)).toBe(expected)
    // The collection itself sits inside a Group on the canvas.
    const grouped = [...show.nodes.filter((n) => n.id !== 'collection'), group('box', 'box', 'patternset')]
    const edges = [...show.edges.filter((e) => e.id !== 'set'), wire('box', 'master', 'patternset')]
    expect(bytes(grouped, edges, { p: flat, inner, box: collection })).toBe(expected)
  })

  it('leaves a Bluetooth player, whose libraries were not measured, to the graph budget', () => {
    expect(staticBytes(player(CLASSIC, 81, 105, { musicSource: 'Bluetooth' }))).toBeNull()
  })
})
