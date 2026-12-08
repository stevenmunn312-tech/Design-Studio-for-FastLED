import { afterEach, describe, expect, it, vi } from 'vitest'
import { NODE_LIBRARY, libraryDefaults } from '../../nodeLibrary'
import type { StudioEdge, StudioNode } from '../../graphStore'
import type { GroupRegistry } from '../../graphEvaluator'
import { NO_DEVICE_ENTRY_RESETS, deviceEntryResets } from '../deviceEntryResets'
import { refreshDeviceEntryResets, resetDeviceEntryResetsRefresh } from '../deviceEntryResetsRefresh'

function node(id: string, nodeType: string, props: Record<string, unknown> = {}): StudioNode {
  const def = NODE_LIBRARY.find((entry) => entry.type === nodeType)
  return {
    id, type: 'studioNode', position: { x: 0, y: 0 },
    data: {
      label: nodeType, nodeType, category: def?.category ?? 'pattern',
      properties: { ...libraryDefaults(nodeType), ...props },
      inputs: def?.inputs ?? [], outputs: def?.outputs ?? [],
    },
  } as unknown as StudioNode
}

const edge = (id: string, s: string, sh: string, t: string, th: string): StudioEdge =>
  ({ id, source: s, target: t, sourceHandle: sh, targetHandle: th }) as unknown as StudioEdge

const pattern = (nodeType: string) => ({
  nodes: [node('p', nodeType), node('go', 'GroupOutput')],
  edges: [edge('e', 'p', 'frame', 'go', 'frame')],
})

afterEach(() => resetDeviceEntryResetsRefresh())

/*
 * The live preview asks every frame; the generator is loaded and run only when
 * the graph changed, and the answer keeps its identity while it says the same,
 * so the worker is not sent it again.
 */
describe('device entry resets on the main thread', () => {
  const groups = { noise: pattern('Noise'), solid: pattern('SolidColor') } as unknown as GroupRegistry
  const nodes = [
    node('show', 'PatternSlideshow'),
    node('pc', 'PatternCollection', { patternIds: ['noise', 'solid'] }),
  ]
  const edges = [edge('w', 'pc', 'patternset', 'show', 'patternset')]

  it('works the answer out with the generator, and keeps it while the graph stands', async () => {
    refreshDeviceEntryResets(nodes, edges, groups)
    // Until the generator has answered, nothing is known and Restart stands.
    expect(deviceEntryResets()).toBe(NO_DEVICE_ENTRY_RESETS)
    await vi.waitFor(() => expect(deviceEntryResets()).toEqual({ show: { noise: true, solid: false } }), { timeout: 60_000 })
    const answered = deviceEntryResets()
    // The registry is rebuilt on every read; the same groups are the same graph.
    refreshDeviceEntryResets(nodes, edges, { ...groups })
    // An edit that leaves the answer as it was keeps its identity.
    refreshDeviceEntryResets([...nodes], edges, groups)
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(deviceEntryResets()).toBe(answered)
  }, 90_000)

  it('asks again when the analysed songs\' show inputs change', async () => {
    // A Path held still (Speed 0) until a show input named gain drives it:
    // only then does the Music Player's build give it a phase to reset.
    const pathGroups = {
      path: {
        nodes: [node('gi', 'GroupInput', { paramId: 'gain' }), node('p', 'Path', { speed: 0 }), node('go', 'GroupOutput')],
        edges: [edge('a', 'gi', 'out', 'p', 'speed'), edge('b', 'p', 'frame', 'go', 'frame')],
      },
    } as unknown as GroupRegistry
    const player = [node('show', 'PatternMaster'), node('pc', 'PatternCollection', { patternIds: ['path'] })]
    refreshDeviceEntryResets(player, edges, pathGroups, player, [])
    await vi.waitFor(() => expect(deviceEntryResets()).toEqual({ show: { path: false } }), { timeout: 60_000 })
    // A new array with the same names is the same question.
    refreshDeviceEntryResets(player, edges, pathGroups, player, [])
    refreshDeviceEntryResets(player, edges, pathGroups, player, ['gain'])
    await vi.waitFor(() => expect(deviceEntryResets()).toEqual({ show: { path: true } }), { timeout: 60_000 })
  }, 90_000)

  it('answers nothing for a graph with no show engine', async () => {
    refreshDeviceEntryResets(nodes, edges, groups)
    await vi.waitFor(() => expect(deviceEntryResets()).not.toBe(NO_DEVICE_ENTRY_RESETS), { timeout: 60_000 })
    refreshDeviceEntryResets([node('pc', 'PatternCollection')], [], groups)
    expect(deviceEntryResets()).toBe(NO_DEVICE_ENTRY_RESETS)
  }, 90_000)
})
