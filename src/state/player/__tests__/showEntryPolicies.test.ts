import { describe, expect, it } from 'vitest'
import { deviceEntryPolicies, patternHasEntryReset, playerEntryResets, showEntryPolicies } from '../showEntryPolicies'
import { buildPatternRenderers } from '../../../codegen/showGenerator'
import { NODE_LIBRARY, libraryDefaults } from '../../nodeLibrary'
import type { StudioEdge, StudioNode } from '../../graphStore'
import type { GroupRegistry } from '../../graphEvaluator'
import type { ShowFile } from '../../../types/showFile'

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

// Noise keeps state on the device (its render_pN gains an entry reset);
// Solid Color draws the same from any clock and has nothing to reset.
const groups = { noise: pattern('Noise'), solid: pattern('SolidColor') } as unknown as GroupRegistry

/*
 * The firmware restarts only a Restart pattern it compiles an entry reset for
 * (`patternRestart[]`); every other pattern draws on the show clock. The
 * preview asks the same generator, so the two cannot disagree.
 */
describe('show entry policies', () => {
  it('matches the entry flags the firmware compiles', () => {
    const firmware = buildPatternRenderers(['noise', 'solid'], groups, [], true, true, ['restart', 'restart']).entryReset
    expect(firmware).toEqual([true, false])
    expect(patternHasEntryReset('noise', groups)).toBe(true)
    expect(patternHasEntryReset('solid', groups)).toBe(false)
    expect(patternHasEntryReset('missing', groups)).toBe(false)
  })

  it('restarts only a stateful Restart pattern', () => {
    expect(deviceEntryPolicies(['noise', 'solid', 'noise'], ['restart', 'restart', 'resume'], groups))
      .toEqual(['restart', 'resume', 'resume'])
  })

  it('reads each pattern\'s setting from the collection wired into the generator', () => {
    const show: ShowFile = {
      version: 2, songTitle: 'S', durationMs: 1000, bpm: 120, patternSet: ['solid', 'noise'], events: [],
    }
    const graph = (patternEntry: Record<string, string>) => ({
      nodes: [
        node('pg', 'PerformanceGenerator'),
        node('pc', 'PatternCollection', { patternIds: ['noise', 'solid'], patternEntry }),
      ],
      edges: [edge('w', 'pc', 'patternset', 'pg', 'patternset')],
    })
    const restart = graph({})
    expect(showEntryPolicies(show, restart.nodes, restart.edges, groups, false, 'pg')).toEqual(['resume', 'restart'])
    const resume = graph({ noise: 'resume' })
    expect(showEntryPolicies(show, resume.nodes, resume.edges, groups, false, 'pg')).toEqual(['resume', 'resume'])
    expect(showEntryPolicies({ ...show, patternSet: undefined }, restart.nodes, restart.edges, groups, false, 'pg')).toEqual([])
  })
})

/*
 * The Music Player and Pattern Slideshow are evaluated in the preview worker,
 * which cannot load the generator, so the main thread works their answer out
 * here and sends it as data (deviceEntryResets.ts).
 */
describe('player entry resets', () => {
  const graph = (engine: string, patternEntry: Record<string, string> = {}) => ({
    nodes: [
      node('show', engine),
      node('pc', 'PatternCollection', { patternIds: ['noise', 'solid'], patternEntry }),
      node('loose', 'PatternSlideshow'),
    ],
    edges: [edge('w', 'pc', 'patternset', 'show', 'patternset')],
  })

  it('answers each engine\'s Restart patterns as its firmware builds them', () => {
    for (const engine of ['PatternMaster', 'PatternSlideshow']) {
      const { nodes, edges } = graph(engine)
      // The unwired slideshow has nothing to answer for.
      expect(playerEntryResets(nodes, edges, groups)).toEqual({ show: { noise: true, solid: false } })
    }
  })

  it('does not ask about a Resume pattern', () => {
    const { nodes, edges } = graph('PatternMaster', { noise: 'resume' })
    expect(playerEntryResets(nodes, edges, groups)).toEqual({ show: { solid: false } })
  })

  it('builds the Music Player with the analysed songs\' show inputs, as the upload does', () => {
    // Speed 0 ships no clock; a show input driving Speed gives the Path a
    // phase, and so an entry reset, on the Music Player only.
    const pathGroups = {
      path: {
        nodes: [node('gi', 'GroupInput', { paramId: 'gain' }), node('p', 'Path', { speed: 0 }), node('go', 'GroupOutput')],
        edges: [edge('a', 'gi', 'out', 'p', 'speed'), edge('b', 'p', 'frame', 'go', 'frame')],
      },
    } as unknown as GroupRegistry
    const wired = (engine: string) => ({
      nodes: [node('show', engine), node('pc', 'PatternCollection', { patternIds: ['path'] })],
      edges: [edge('w', 'pc', 'patternset', 'show', 'patternset')],
    })
    const player = wired('PatternMaster')
    expect(playerEntryResets(player.nodes, player.edges, pathGroups)).toEqual({ show: { path: false } })
    expect(playerEntryResets(player.nodes, player.edges, pathGroups, player.nodes, ['gain']))
      .toEqual({ show: { path: true } })
    expect(buildPatternRenderers(['path'], pathGroups, ['gain'], true, true, ['restart']).entryReset).toEqual([true])
    // The slideshow's sketch takes no show inputs.
    const slideshow = wired('PatternSlideshow')
    expect(playerEntryResets(slideshow.nodes, slideshow.edges, pathGroups, slideshow.nodes, ['gain']))
      .toEqual({ show: { path: false } })
  })

  it('matches the generator with and without live audio', () => {
    expect(patternHasEntryReset('noise', groups, [], false))
      .toBe(buildPatternRenderers(['noise'], groups, [], false, false, ['restart']).entryReset?.[0])
  })
})
