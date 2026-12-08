import { describe, expect, it } from 'vitest'
import type { StudioEdge, StudioNode } from '../../state/graphStore'
import { NODE_LIBRARY, libraryDefaults } from '../../state/nodeLibrary'
import { intervalControlFixture } from '../../test-utils/intervalControlFixture'
import { buildShowPlayer } from '../../utils/showUpload'

/*
 * "Set from computer" on an SD Music Player. The player's transfer reader
 * takes every serial line first, so it must hand FLS_RTC_SET to the clock
 * module's handler; dropping it made every set time out.
 */

function node(id: string, nodeType: string, properties: Record<string, unknown> = {}): StudioNode {
  const definition = NODE_LIBRARY.find((entry) => entry.type === nodeType)
  return { id, type: 'studioNode', position: { x: 0, y: 0 }, data: {
    nodeType, label: definition?.label ?? nodeType, category: definition?.category ?? 'graph',
    properties: { ...libraryDefaults(nodeType), ...properties },
    inputs: definition?.inputs ?? [], outputs: definition?.outputs ?? [],
  } } as StudioNode
}
const edge = (source: string, sourceHandle: string, target: string, targetHandle: string): StudioEdge =>
  ({ id: `${source}-${sourceHandle}-${target}-${targetHandle}`, source, sourceHandle, target, targetHandle }) as StudioEdge

function player(withClock: boolean): string {
  const fixture = intervalControlFixture('player')
  if (withClock) {
    fixture.nodes.push(node('rtc', 'RTCInput', { timeSource: 'DS3231' }))
    fixture.edges.push(edge('rtc', 'second', 'period', 'a'))
  }
  return buildShowPlayer(fixture.nodes, fixture.edges, fixture.groups, {
    patternSet: ['pattern'], bakedAudio: false, genericPlayer: true, preferredTrack: '',
  })
}

describe('SD player: Set from computer', () => {
  it('hands FLS_RTC_SET from the transfer reader to the clock module', () => {
    const sketch = player(true)
    const reader = sketch.slice(sketch.indexOf('void provServiceSerial() {'), sketch.indexOf('void setup() {'))
    expect(reader).toContain('if (line.startsWith("FLS_RTC_SET")) {')
    expect(reader).toContain('_rtcHandleSerialLine(line.c_str());')
    expect(sketch).toContain('void _rtcHandleSerialLine(const char *line) {')
    // Only the transfer reader reads serial: the clock's own reader would race it.
    expect(sketch).not.toContain('_rtcHandleSerialSet')
  })

  it('adds nothing to a player with no clock module', () => {
    const sketch = player(false)
    expect(sketch).not.toContain('FLS_RTC_SET')
  })
})
