import { describe, expect, it } from 'vitest'
import { buildGraphDiagnostics, findDeployBlockingErrors, validateGraph } from '../validateGraph'
import { NODE_LIBRARY, libraryDefaults } from '../../state/nodeLibrary'
import { FIRST_BUTTON_HANDLE, singleButtonRow } from '../../state/player/buttonBank'
import type { StudioEdge, StudioNode } from '../../state/graphStore'
import type { GroupRegistry } from '../../state/graphEvaluator'

function node(id: string, nodeType: string, properties: Record<string, unknown> = {}): StudioNode {
  const def = NODE_LIBRARY.find((entry) => entry.type === nodeType) ?? { label: nodeType, category: 'output' as const, inputs: [], outputs: [] }
  return { id, type: 'studioNode', position: { x: 0, y: 0 }, data: {
    label: def.label, nodeType, category: def.category,
    properties: { ...libraryDefaults(nodeType), ...properties }, inputs: def.inputs, outputs: def.outputs,
  } } as StudioNode
}

const edge = (source: string, sourceHandle: string, target: string, targetHandle: string): StudioEdge =>
  ({ id: `${source}-${target}-${targetHandle}`, source, sourceHandle, target, targetHandle }) as StudioEdge

const groups = {
  g0: { nodes: [node('sc', 'SolidColor'), node('go', 'GroupOutput')], edges: [edge('sc', 'frame', 'go', 'frame')] },
} as unknown as GroupRegistry

const ENGINES = {
  show: 'PatternSlideshow',
  player: 'PatternMaster',
} as const

const OMITTED = [
  'RelayOutput', 'PowerSwitchOutput', 'PwmDriverOutput', 'DarlingtonDriverOutput', 'BuzzerOutput',
  'CoolingFanOutput', 'DFPlayerOutput', 'StreamOutput', 'DmxFixture',
]

function graph(engine: string, part: string, wired: boolean) {
  const added = node('part', part)
  const player = engine === 'PatternMaster'
  const nodes = [
    node('board', 'Board', { profileId: 'espressif-esp32-s3-devkitc-1' }),
    node('pc', 'PatternCollection', { patternIds: ['g0'] }),
    node('engine', engine),
    node('out', 'MatrixOutput', { width: 8, height: 8, dataPin: 5 }),
    node('btn', 'ButtonBank', { buttons: singleButtonRow(4) }),
    added,
    ...(player ? [node('card', 'SDCard'), node('amp', 'Amplifier')] : []),
  ]
  const edges = [
    edge('pc', 'patternset', 'engine', 'patternset'),
    edge('engine', 'frame', 'out', 'frame'),
    ...(player ? [edge('card', 'sd', 'engine', 'sd'), edge('engine', 'audio', 'amp', 'audio')] : []),
    ...(wired ? [edge('btn', FIRST_BUTTON_HANDLE, 'part', (added.data.inputs as { id: string }[])[0].id)] : []),
  ]
  return { nodes, edges }
}

const refusal = (part: string) => `${NODE_LIBRARY.find((entry) => entry.type === part)!.label}: `

describe.each(Object.entries(ENGINES))('parts a %s build leaves out', (_mode, engine) => {
  it.each(OMITTED)('refuses the upload for a wired %s and names it', (part) => {
    const { nodes, edges } = graph(engine, part, true)
    const omitted = (errors: string[]) => errors.filter((error) => error.startsWith(refusal(part)) && /does not drive/.test(error))
    expect(omitted(findDeployBlockingErrors(nodes, edges, 'esp32:esp32:esp32s3', undefined, groups))).toHaveLength(1)
    expect(omitted(validateGraph(nodes, edges, 'esp32:esp32:esp32s3', undefined, groups).errors)).toHaveLength(1)
  })

  it('raises a Graph Health card on the part itself', () => {
    const { nodes, edges } = graph(engine, 'BuzzerOutput', true)
    const card = buildGraphDiagnostics(nodes, edges, { selectedFqbn: 'esp32:esp32:esp32s3', groups })
      .filter((entry) => entry.title === 'This build leaves a wired part out')
    expect(card).toHaveLength(1)
    expect(card[0]).toMatchObject({ severity: 'error', nodeIds: ['part'] })
  })

  it('says nothing about a part that is not wired', () => {
    const { nodes, edges } = graph(engine, 'RelayOutput', false)
    expect(findDeployBlockingErrors(nodes, edges, 'esp32:esp32:esp32s3', undefined, groups)
      .filter((error) => /does not drive/.test(error))).toEqual([])
  })
})
