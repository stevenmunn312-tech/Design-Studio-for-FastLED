import { describe, expect, it } from 'vitest'
import type { StudioEdge, StudioNode } from '../../state/graphStore'
import { NODE_LIBRARY, libraryDefaults } from '../../state/nodeLibrary'
import { generateCpp } from '../cppGenerator'
import { boardCppFacts } from '../cppSpecialize'
import { stereoVuGlobalCpp, stereoVuNeeds } from '../audio/stereoVuMeterCpp'
import { blankStereoVuState, stereoVuSettings } from '../../state/audio/stereoVuMeter'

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
const edge = (source: string, sourceHandle: string, target: string, targetHandle: string): StudioEdge => ({
  id: `${source}-${sourceHandle}-${target}-${targetHandle}`, source, sourceHandle, target, targetHandle,
}) as StudioEdge

describe('faults found by the 2026-11-26 firmware review', () => {
  // The S2's ADC returns 13 bits. Divided by 4095 a pot was full at half travel.
  it.each([
    ['lolin-s2-mini', '8191.0f', '4095.0f'],
    ['esp32-generic-devkit-38pin', '4095.0f', '8191.0f'],
  ])('scales analogRead by the ADC width of the board (%s)', (profileId, expected, absent) => {
    const out = node('out', 'MatrixOutput', { width: 8, height: 8, dataPin: 5 })
    out.data.exposedInputs = ['brightness']
    const cpp = generateCpp([
      node('board', 'Board', { profileId }), node('pot', 'PotInput', { pin: 3 }), node('fill', 'SolidColor'), out,
    ], [edge('pot', 'value', 'out', 'brightness'), edge('fill', 'frame', 'out', 'frame')])
    expect(cpp).toContain(`#define DS_ANALOG_FULL_SCALE ${expected}`)
    expect(cpp).not.toContain(absent)
  })

  // The Board has no ports, so there is nothing for the loop to compute. Every
  // real sketch used to say `// Board — not yet supported in code gen`.
  it('says nothing in the loop about a part with no ports', () => {
    const cpp = generateCpp([
      node('board', 'Board', { profileId: 'esp32-generic-devkit-38pin' }), node('fill', 'SolidColor'),
      node('out', 'MatrixOutput', { width: 8, height: 8, dataPin: 5 }),
    ], [edge('fill', 'frame', 'out', 'frame')])
    expect(cpp).not.toContain('not yet supported in code gen')
  })

  // The Board names the chip, so an arm for another chip is not in the sketch.
  it('knows which ESP32 the selected board is', () => {
    const facts = (profileId: string) => boardCppFacts([node('board', 'Board', { profileId })])
    expect(facts('lolin-c3-mini')).toMatchObject({
      ESP32: true, ARDUINO_ARCH_ESP32: true, CONFIG_IDF_TARGET_ESP32C3: true,
      CONFIG_IDF_TARGET_ESP32: false, CONFIG_IDF_TARGET_ESP32S3: false, ESP8266: false, ARDUINO_ARCH_AVR: false,
    })
    expect(facts('esp32-generic-devkit-38pin')).toMatchObject({ CONFIG_IDF_TARGET_ESP32: true, CONFIG_IDF_TARGET_ESP32C3: false })
    // megaAVR boards share the `avr` family and do not define ARDUINO_ARCH_AVR.
    expect(facts('arduino-uno-r3-dip')).not.toHaveProperty('ARDUINO_ARCH_AVR')
    expect(facts('arduino-uno-r3-dip')).toMatchObject({ ESP32: false, TEENSYDUINO: false })
  })

  // No sketch set the I2C clock, so every bus ran at the cores' 100 kHz. The
  // Board's I2C speed defaults to fast mode, which every catalogued part takes.
  describe('the I2C bus clock', () => {
    const graph = (board: Record<string, unknown>) => {
      const out = node('out', 'MatrixOutput', { width: 8, height: 8, dataPin: 5 })
      out.data.exposedInputs = ['brightness']
      return generateCpp([
        node('board', 'Board', { profileId: 'esp32-generic-devkit-38pin', ...board }),
        node('env', 'EnvironmentInput', { sdaPin: 21, sclPin: 22 }), node('fill', 'SolidColor'), out,
      ], [edge('env', 'humidity', 'out', 'brightness'), edge('fill', 'frame', 'out', 'frame')])
    }

    it('is 400 kHz unless the Board says otherwise, set once after the bus starts', () => {
      const cpp = graph({})
      expect(cpp.match(/Wire\.setClock\(400000\);/g)).toHaveLength(1)
      const lines = cpp.split('\n')
      const begin = lines.findIndex((line) => /^\s*Wire\.begin\(/.test(line))
      expect(lines[begin + 1]).toContain('Wire.setClock(400000);')
    })

    it('is left at the cores\' default at 100 kHz', () => {
      expect(graph({ i2cSpeed: '100k' })).not.toContain('Wire.setClock')
    })
  })

  // The firmware seeds its shuffle table from the fixture's C identifier. The
  // preview seeded its own from the identifier and the audio source, so a
  // default (Shuffle) fixture cycled its modes in a different order on the board.
  it('shuffles Stereo VU modes in the same order in the preview and on the board', () => {
    const properties = { ...libraryDefaults('StereoVuMeter'), leftDataPin: 16, rightDataPin: 17 }
    const meter = {
      id: 'side_vu', properties, leftPin: 16, rightPin: 17, leftClockPin: 0, rightClockPin: 0, clocked: false,
      activeExpr: 'true', leftExpr: '0.0f', rightExpr: '0.0f', beatExpr: 'false', brightnessExpr: '0.65f',
    }
    const emitted = stereoVuGlobalCpp(meter, stereoVuNeeds([meter]))
    const table = /\{ ((?:\d+, )+\d+) \}\n\};/.exec(emitted)![1].split(', ').map(Number)
    // What the evaluator passes for a meter whose id is `side-vu`, fed by `audio`.
    const preview = blankStereoVuState(stereoVuSettings(properties, 'side-vu:audio', 'side_vu'))
    expect(preview.shuffleOrder).toEqual(table)
    // The old seed, which is why they differed.
    expect(blankStereoVuState(stereoVuSettings(properties, 'side-vu:audio')).shuffleOrder).not.toEqual(table)
  })

  // Several LED outputs once left FastLED's master at 255 and scaled each
  // route themselves; the rails are not a route, so they ran above the Board's
  // level. The master now carries the Board's level for routes and rails alike.
  it('holds Stereo VU rails to the Board brightness beside a second LED output', () => {
    const nodes = [
      node('board', 'Board', { profileId: 'esp32-generic-devkit-38pin', brightness: 128 }),
      node('mic', 'MicInput', { i2sSck: 26, i2sWs: 25, i2sSd: 33 }), node('audio', 'Audio', { sourceId: 'mic' }),
      node('scanner', 'Scanner'),
      node('a', 'MatrixOutput', { form: 'strip', ledCount: 30, dataPin: 4 }),
      node('b', 'MatrixOutput', { form: 'strip', ledCount: 30, dataPin: 13 }),
      node('vu', 'StereoVuMeter', { targetOutputId: 'a', leftDataPin: 16, rightDataPin: 17, brightness: 0.5 }),
    ]
    const edges = [edge('scanner', 'frame', 'a', 'frame'), edge('scanner', 'frame', 'b', 'frame'), edge('audio', 'audio', 'vu', 'audio')]
    const config = (cpp: string) => /const StereoVuConfig _vuConfig_vu = \{[^;]*\};/.exec(cpp)?.[0] ?? ''
    const two = generateCpp(nodes, edges)
    const one = generateCpp(nodes.filter((entry) => entry.id !== 'b'), edges.filter((entry) => entry.target !== 'b'))
    expect(two).toContain('FastLED.setBrightness(128);')
    expect(one).toContain('FastLED.setBrightness(128);')
    // Either way the fixture keeps its own 0.5 and FastLED applies the Board.
    expect(config(one)).not.toEqual('')
    expect(config(two)).toEqual(config(one))
  })
})
