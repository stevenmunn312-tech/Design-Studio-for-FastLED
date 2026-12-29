import { describe, expect, it } from 'vitest'
import { generatePlayerSketch, playerConfigFromGraph } from '../playerSketchGenerator'
import { buildShowPlayer } from '../../utils/showUpload'
import { NODE_LIBRARY, libraryDefaults } from '../../state/nodeLibrary'
import type { StudioNode, StudioEdge } from '../../state/graphStore'
import { FIRST_BUTTON_HANDLE, singleButtonRow } from '../../state/player/buttonBank'
import { intervalControlFixture } from '../../test-utils/intervalControlFixture'

const node = (id: string, type: string, properties: Record<string, unknown> = {}): StudioNode => {
  const d = NODE_LIBRARY.find((entry) => entry.type === type)
  return { id, type: 'studioNode', position: { x: 0, y: 0 }, data: {
    label: d?.label ?? type, nodeType: type, category: d?.category ?? 'graph',
    properties: { ...libraryDefaults(type), ...properties }, inputs: d?.inputs ?? [], outputs: d?.outputs ?? [],
  } } as StudioNode
}
const edge = (source: string, sourceHandle: string, target: string, targetHandle: string) =>
  ({ id: `${source}-${sourceHandle}-${target}-${targetHandle}`, source, sourceHandle, target, targetHandle }) as StudioEdge

const renderers = {
  buffers: [], helpers: [],
  functions: ['void render_p0(uint32_t ms) { (void)ms; }', 'void render_p1(uint32_t ms) { (void)ms; }'],
  count: 2, params: [],
}

describe('Music Player on a new track', () => {
  it('drops the last track\'s transition when the clock rewinds', () => {
    for (const opts of [
      { genericPlayer: true },
      { genericPlayer: true, patternOrder: 'Sequence' as const, sequence: [0, 1].map((index) => ({ index, hold: 4, transition: 'crossfade', transitionSec: 1 })) },
    ]) {
      const cpp = generatePlayerSketch({}, renderers, opts)
      const name = opts.patternOrder ? 'seqPrevPos' : 'previousPosMs'
      const from = cpp.indexOf(`if (posMs < ${name}) {`)
      const rewind = cpp.slice(from, cpp.indexOf(`${name} = posMs;`, from))
      expect(rewind).toContain('transDurMs = 0.0f;')
    }
  })
})

describe('Player Particles with a wired Beat', () => {
  const build = (particles: boolean) => {
    const f = intervalControlFixture('player')
    f.nodes.push(
      node('collection', 'PatternCollection', { patternIds: ['pattern'] }),
      node('beatbtn', 'ButtonBank', { buttons: singleButtonRow(7, { id: 'beat1' }) }),
      node('fx', 'PlayerParticles', { enabled: particles }),
    )
    const handle = FIRST_BUTTON_HANDLE.replace(singleButtonRow(0)[0].id, 'beat1')
    f.edges.push(
      edge('collection', 'patternset', 'player', 'patternset'),
      edge('beatbtn', handle, 'player', 'beat'),
      edge('fx', 'particleFx', 'player', 'particleFx'),
    )
    return buildShowPlayer(f.nodes, f.edges, f.groups, { patternSet: ['pattern'], bakedAudio: false, genericPlayer: true, preferredTrack: '' })
  }

  it('bursts on the wire\'s rising edge, not on the decoder', () => {
    const cpp = build(true)
    expect(cpp).toContain('const bool burstBeat = burstBeatNow && !burstBeatLast;')
    expect(cpp).toContain('  if (burstBeat')
    expect(cpp).not.toContain('if (_audioBeat')
  })
})

describe('Music Player Volume', () => {
  const config = (volume: number, wired = false) => {
    const nodes = [node('pm', 'PatternMaster', { volume }), node('out', 'MatrixOutput', { width: 8, height: 8 })]
    const edges = [edge('pm', 'frame', 'out', 'frame'), ...(wired ? [edge('k', 'value', 'pm', 'volume')] : [])]
    return playerConfigFromGraph(nodes, edges, undefined, 'pm')
  }
  const sketch = (volume: number) => generatePlayerSketch(config(volume), renderers, { genericPlayer: true })

  it('starts the uploaded player at the field', () => {
    // 0.2 of the default max step 18.
    expect(sketch(0.2)).toContain('  audio.setVolume(4);')
    expect(sketch(0.2)).not.toContain('audio.setVolume(PLAYER_MAX_VOLUME);')
    expect(sketch(1)).toContain('  audio.setVolume(PLAYER_MAX_VOLUME);')
  })

  it('leaves the level to a wire when one is plugged in', () => {
    expect(config(0.2, true).volume).toBe(1)
  })
})
