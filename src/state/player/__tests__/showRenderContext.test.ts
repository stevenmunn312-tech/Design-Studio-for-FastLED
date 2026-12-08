import { describe, expect, it, vi } from 'vitest'

vi.mock('../../audio/audioStore', () => ({
  useAudioStore: { getState: () => ({ active: false, bass: 0, mids: 0, treble: 0, beat: false, bpm: 120, spectrum: Array(16).fill(0) }) },
}))

// Counted, so a test can read the clock and the state namespace each render used.
vi.mock('../../graphEvaluator', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../graphEvaluator')>()
  return { ...actual, evaluateGraph: vi.fn(actual.evaluateGraph) }
})

import { evaluateGraph } from '../../graphEvaluator'
import { createShowRenderContext, renderShowFrame } from '../showPreview'
import type { ShowFile } from '../../../types/showFile'

const mk = (id: string, nodeType: string, properties: Record<string, unknown>, inputs: unknown[] = [], outputs: unknown[] = []) =>
  ({ id, type: 'studioNode', position: { x: 0, y: 0 }, data: { label: nodeType, nodeType, category: 'pattern', properties, inputs, outputs } })
const solid = () => ({
  nodes: [
    mk('white', 'SolidColor', { r: 255, g: 255, b: 255 }, [], [{ id: 'frame', dataType: 'frame' }]),
    mk('go', 'GroupOutput', {}, [{ id: 'frame', dataType: 'frame' }], []),
  ],
  edges: [{ id: 'e', source: 'white', sourceHandle: 'frame', target: 'go', targetHandle: 'frame' }],
})

/** A collection show playing pattern 0, then pattern 1 from 1 s. */
function twoPatternShow(a: string, b: string): { show: ShowFile; groups: Parameters<typeof renderShowFrame>[4] } {
  return {
    show: {
      version: 2, songTitle: 'S', durationMs: 4000, bpm: 120, patternSet: [a, b],
      events: [
        { t: 0, cmd: 'SET_BRIGHTNESS', params: { value: 255 } },
        { t: 0, cmd: 'SET_PATTERN', params: { index: 0 } },
        { t: 1000, cmd: 'SET_PATTERN', params: { index: 1 } },
      ],
    },
    groups: { [a]: solid(), [b]: solid() } as unknown as Parameters<typeof renderShowFrame>[4],
  }
}

/** Tick and state namespace of the last pattern render. */
function lastRender(): { tick: number; prefix: string } {
  const call = vi.mocked(evaluateGraph).mock.calls.at(-1)!
  return { tick: Number(call[2]), prefix: String(call[6]) }
}

describe('show render contexts', () => {
  /*
   * A bake renders the whole song in chunks while the live LED preview keeps
   * drawing between them. With one shared state, each bake frame moved the
   * live preview's entry slots (restarting its pattern) and stepped the same
   * pattern state.
   */
  it('keeps a bake from moving the live preview\'s entry clock or pattern state', () => {
    const { show, groups } = twoPatternShow('liveA', 'liveB')
    renderShowFrame(show, 1500, 2, 2, groups)
    const bake = createShowRenderContext()
    renderShowFrame(show, 0, 2, 2, groups, false, true, [], bake)
    const baked = lastRender()
    renderShowFrame(show, 1600, 2, 2, groups)
    const live = lastRender()

    // Pattern 1 entered the live preview at 1.5 s, so 100 ms later it is 6 ticks in.
    expect(live.tick).toBeCloseTo(6, 6)
    expect(live.prefix).toBe('__show_liveB/')
    expect(baked.prefix).not.toBe('__show_liveA/')
    expect(baked.prefix.endsWith('__show_liveA/')).toBe(true)
  })

  it('gives each new context its own clean namespace', () => {
    const { show, groups } = twoPatternShow('nsA', 'nsB')
    renderShowFrame(show, 0, 2, 2, groups, false, true, [], createShowRenderContext())
    const first = lastRender().prefix
    renderShowFrame(show, 0, 2, 2, groups, false, true, [], createShowRenderContext())
    expect(lastRender().prefix).not.toBe(first)
  })

  /*
   * The device rebases only a stateful Restart pattern; a Resume one (and a
   * stateless Restart one, which showEntryPolicies hands over as Resume) keeps
   * the show clock.
   */
  it('keeps the show clock for a pattern that enters on Resume', () => {
    const { show, groups } = twoPatternShow('resumeA', 'resumeB')
    const context = createShowRenderContext()
    renderShowFrame(show, 1500, 2, 2, groups, false, true, ['restart', 'resume'], context)
    renderShowFrame(show, 1600, 2, 2, groups, false, true, ['restart', 'resume'], context)
    expect(lastRender().tick).toBeCloseTo(1600 * 0.06, 6)

    const restart = createShowRenderContext()
    renderShowFrame(show, 1500, 2, 2, groups, false, true, ['restart', 'restart'], restart)
    renderShowFrame(show, 1600, 2, 2, groups, false, true, ['restart', 'restart'], restart)
    expect(lastRender().tick).toBeCloseTo(100 * 0.06, 6)
  })
})
