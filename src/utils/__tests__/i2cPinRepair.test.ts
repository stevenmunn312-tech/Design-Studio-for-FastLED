import { beforeEach, describe, expect, it } from 'vitest'
import { moveI2cPartsToBoardPins, movePartPinToFree, useGraphStore, type StudioNode } from '../../state/graphStore'
import { NODE_LIBRARY, libraryDefaults } from '../../state/nodeLibrary'
import { buildGraphDiagnostics } from '../validateGraph'

function node(id: string, nodeType: string, properties: Record<string, unknown> = {}): StudioNode {
  const definition = NODE_LIBRARY.find((entry) => entry.type === nodeType)
  return {
    id, type: 'studioNode', position: { x: 0, y: 0 },
    data: {
      label: definition?.label ?? nodeType, nodeType, category: definition?.category ?? 'output',
      properties: { ...libraryDefaults(nodeType), ...properties },
      inputs: definition?.inputs ?? [], outputs: definition?.outputs ?? [],
    },
  } as StudioNode
}

const FQBN = 'esp32:esp32:XIAO_ESP32S3'
const cards = () => {
  const state = useGraphStore.getState()
  return buildGraphDiagnostics(state.nodes, state.edges, { selectedFqbn: FQBN })
}

describe('an I2C line on a pin the board cannot use', () => {
  beforeEach(() => {
    useGraphStore.getState().loadGraph([
      node('board-root', 'Board', { profileId: 'seeed-xiao-esp32s3' }),
      node('rtc', 'RtcModule', { sdaPin: 39, sclPin: 40 }),
      node('oled', 'InfoDisplay', { partId: 'ssd1306-oled-096-128x64-i2c', sdaPin: 39, sclPin: 40 }),
    ], [])
  })

  it('is repaired by moving the whole bus, never one part of it', () => {
    const offered = cards().filter((card) => card.repair && ['move-pin', 'move-i2c-pins'].includes(card.repair.kind))
    expect(offered.length).toBeGreaterThan(0)
    // Press the first button offered, as the drawer would.
    const repair = offered[0].repair!
    const result = repair.kind === 'move-pin'
      ? movePartPinToFree(repair.nodeId, repair.propertyKey)
      : moveI2cPartsToBoardPins()
    expect(result.ok).toBe(true)
    expect(cards().map((card) => card.id)).not.toContain('i2c-split-bus')
    const pins = useGraphStore.getState().nodes.filter((entry) => entry.id !== 'board-root')
      .map((entry) => `${entry.data.properties.sdaPin}/${entry.data.properties.sclPin}`)
    expect(new Set(pins).size).toBe(1)
    expect(pins[0]).not.toBe('39/40')
  })
})
