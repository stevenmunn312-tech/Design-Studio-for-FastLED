import { describe, expect, it } from 'vitest'
import { buildHardwareManifest } from '../hardwareManifest'
import { outputNeedsLevelShifter } from '../../state/peripherals/levelShifter'
import type { StudioNode } from '../../state/graphStore'

function node(id: string, nodeType: string, properties: Record<string, unknown> = {}): StudioNode {
  return {
    id, type: 'studioNode', position: { x: 0, y: 0 },
    data: { label: nodeType, nodeType, category: 'output', properties, inputs: [], outputs: [] },
  } as unknown as StudioNode
}

const output = (id: string, dataPin: number) =>
  node(id, 'MatrixOutput', { form: 'matrix', width: 8, height: 8, chipset: 'WS2812B', dataPin })

/*
 * A board with its own 5 V output buffers (Sparkle Motion, QuinLED Dig-Uno)
 * needs no level shifter on the bench for LEDs on those outputs.
 */
describe('boards with level-shifted LED outputs', () => {
  const sparkle = () => node('board', 'Board', { profileId: 'adafruit-sparkle-motion' })
  const outputs = (manifest: ReturnType<typeof buildHardwareManifest>) =>
    manifest.primaryItems.filter((item) => item.kind === 'matrix-output')

  it('fits no level shifter when every LED output is on a buffered pad', () => {
    const manifest = buildHardwareManifest([sparkle(), output('a', 21), output('b', 22)], [], 'esp32:esp32:esp32')
    for (const item of outputs(manifest)) {
      expect(item.facts).not.toHaveProperty('levelShifterPartId')
      expect(item.facts.dataLine).toMatch(/board’s own level-shifted output/)
    }
  })

  it('keeps the shifter when an output leaves the buffered pads', () => {
    const manifest = buildHardwareManifest([sparkle(), output('a', 21), output('b', 4)], [], 'esp32:esp32:esp32')
    for (const item of outputs(manifest)) expect(item.facts.levelShifterPartId).toBeTruthy()
  })

  it('reads a 3.3 V pin as needing a shifter unless the board buffers it', () => {
    expect(outputNeedsLevelShifter(3.3, [21], [21, 22])).toBe(false)
    expect(outputNeedsLevelShifter(3.3, [4], [21, 22])).toBe(true)
    expect(outputNeedsLevelShifter(5, [4])).toBe(false)
  })
})
