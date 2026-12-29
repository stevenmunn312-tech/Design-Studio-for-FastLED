import { describe, expect, it } from 'vitest'
import {
  buildGraphDiagnostics, findBoardCompatibilityErrors, findDeployBlockingErrors,
} from '../validateGraph'
import { captureSwitchSource } from '../../codegen/audio/audioEngineCpp'
import { NODE_LIBRARY, libraryDefaults } from '../../state/nodeLibrary'
import { FIRST_BUTTON_HANDLE, singleButtonRow } from '../../state/player/buttonBank'
import type { StudioEdge, StudioNode } from '../../state/graphStore'

function node(id: string, nodeType: string, properties: Record<string, unknown> = {}): StudioNode {
  const def = NODE_LIBRARY.find((entry) => entry.type === nodeType)
  return { id, type: 'studioNode', position: { x: 0, y: 0 }, data: {
    label: def?.label ?? nodeType, nodeType, category: def?.category ?? 'output',
    properties: { ...libraryDefaults(nodeType), ...properties }, inputs: def?.inputs ?? [], outputs: def?.outputs ?? [],
  } } as StudioNode
}
const edge = (source: string, sourceHandle: string, target: string, targetHandle: string) =>
  ({ id: `${source}-${target}-${targetHandle}`, source, sourceHandle, target, targetHandle }) as StudioEdge

const hub75 = [node('out', 'MatrixOutput', { form: 'hub75', width: 64, height: 64 })]

describe('chip gates follow the chip, not one FQBN string', () => {
  it.each([
    'esp32:esp32:nano_nora', 'esp32:esp32:adafruit_feather_esp32s3',
    'esp32:esp32:lolin_s2_mini', 'esp32:esp32:adafruit_feather_esp32_v2',
  ])('accepts HUB75 on %s', (fqbn) => {
    expect(findBoardCompatibilityErrors(hub75, fqbn).join()).not.toMatch(/HUB75 output requires/)
  })

  it('still refuses HUB75 on a RISC-V ESP32 and a P4', () => {
    for (const fqbn of ['esp32:esp32:XIAO_ESP32C6', 'esp32:esp32:esp32p4']) {
      expect(findBoardCompatibilityErrors(hub75, fqbn).join()).toMatch(/HUB75 output requires/)
    }
  })

  it.each(['esp32:esp32:nano_nora', 'esp32:esp32:adafruit_feather_esp32s3'])('accepts and builds Line In on %s', (fqbn) => {
    const lineIn = node('li', 'LineInput')
    expect(findBoardCompatibilityErrors([lineIn], fqbn).join()).not.toMatch(/ESP32-S3 board/)
    expect(captureSwitchSource(lineIn, fqbn, 0)).not.toBeNull()
  })
})

describe('Checks shows what the deploy gate and validateGraph decide', () => {
  it('has a card for an audio Source switch with more sources than I2S ports', () => {
    const nodes = [
      node('board', 'Board', { profileId: 'espressif-esp32-s3-devkitc-1' }),
      node('mic', 'MicInput'), node('li', 'LineInput', { i2sMclk: 4, i2sBclk: 5, i2sLrclk: 6, i2sDout: 7 }),
      node('audio', 'Audio'), node('btn', 'ButtonBank', { buttons: singleButtonRow(3) }),
      node('pm', 'PatternMaster'), node('sd', 'SDCard'), node('amp', 'Amplifier', { i2sBclk: 15, i2sLrc: 16, i2sDout: 17 }),
      node('out', 'MatrixOutput', { width: 8, height: 8, dataPin: 2 }),
    ]
    const edges = [edge('btn', FIRST_BUTTON_HANDLE, 'audio', 'select'), edge('pm', 'frame', 'out', 'frame')]
    const fqbn = 'esp32:esp32:esp32s3'
    expect(findDeployBlockingErrors(nodes, edges, fqbn).join()).toContain('has 2 I2S ports')
    const cards = buildGraphDiagnostics(nodes, edges, { selectedFqbn: fqbn })
    expect(cards.some((card) => card.severity === 'error' && card.message.includes('has 2 I2S ports'))).toBe(true)
  })

  it('does not call the LED output missing when a Frame Stream is the output', () => {
    const nodes = [node('board', 'Board', { profileId: 'espressif-esp32-s3-devkitc-1' }), node('solid', 'SolidColor'), node('stream', 'StreamOutput')]
    const cards = buildGraphDiagnostics(nodes, [edge('solid', 'frame', 'stream', 'frame')], { selectedFqbn: 'esp32:esp32:esp32s3' })
    expect(cards.map((card) => card.id)).not.toContain('missing-MatrixOutput')
  })
})
