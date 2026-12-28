import { describe, expect, it } from 'vitest'
import { generateCpp } from '../cppGenerator'
import { buildGraphDiagnostics, findDeployBlockingErrors, signalLoopIssues } from '../../utils/validateGraph'
import { dfPlayerLoopCpp } from '../peripherals/dfPlayerCpp'
import { infoDisplayGlobalCpp, type InfoDisplayEmit } from '../displays/infoDisplayCpp'
import { tftDisplayGlobalCpp, type TftDisplayEmit } from '../displays/tftDisplayCpp'
import { libraryDefaults, NODE_LIBRARY } from '../../state/nodeLibrary'
import type { StudioEdge, StudioNode } from '../../state/graphStore'

function node(id: string, nodeType: string, properties: Record<string, unknown> = {}): StudioNode {
  const definition = NODE_LIBRARY.find((entry) => entry.type === nodeType)!
  return {
    id, type: 'studioNode', position: { x: 0, y: 0 },
    data: {
      label: definition.label, nodeType, category: definition.category,
      properties: { ...libraryDefaults(nodeType), ...properties }, inputs: definition.inputs, outputs: definition.outputs,
    },
  } as unknown as StudioNode
}
const edge = (source: string, sourceHandle: string, target: string, targetHandle: string) =>
  ({ id: `${source}-${target}-${targetHandle}`, source, sourceHandle, target, targetHandle }) as StudioEdge

describe('AVR math', () => {
  // avr-libc has neither exp2f nor log2f.
  it.each(['FlowField', 'StringParticles', 'GameOfLife', 'FractalField'])('%s emits neither exp2f nor log2f', (type) => {
    const source = node('src', type)
    const output = (source.data.outputs as Array<{ id: string; dataType: string }>)[0]
    const nodes = [source, node('out', 'MatrixOutput', { width: 8, height: 8 })]
    const edges = output.dataType === 'frame'
      ? [edge('src', output.id, 'out', 'frame')]
      : [edge('src', output.id, 'colors', 'field'), edge('colors', 'frame', 'out', 'frame')]
    if (output.dataType !== 'frame') nodes.push(node('colors', 'FieldToFrame'))
    const cpp = generateCpp(nodes, edges)
    expect(cpp).toContain(output.dataType === 'frame' ? 'buf_src' : 'Fractal (')
    expect(cpp).not.toMatch(/\b(exp2f|log2f)\b|floatLit/)
  })
})

describe('DFPlayer command pacing', () => {
  it('compares elapsed time, so it survives the millis() wrap', () => {
    const cpp = dfPlayerLoopCpp({
      id: 'p', rxPin: 1, txPin: 2, busyPin: 3, playExpr: 'true', nextExpr: 'false', previousExpr: 'false',
      trackExpr: '1.0f', volumeExpr: '1.0f', playingVar: 'playing',
      spec: { baud: 9600, commandGapMs: 100, bootMs: 1000 } as never,
    }).join('\n')
    expect(cpp).toContain('if (millis() - _dfSentMs_p >= 100u) {')
    expect(cpp).not.toMatch(/millis\(\) \+/)
  })
})

describe('dtostrf on SAMD', () => {
  const include = '#if defined(ARDUINO_ARCH_SAMD)\n#include <avr/dtostrf.h>\n#endif'
  it('is declared for a Power Monitor layout only', () => {
    const oled = (layout: string) => infoDisplayGlobalCpp({ id: 'd', layout } as unknown as InfoDisplayEmit)
    const tft = (layout: string) => tftDisplayGlobalCpp({ id: 'd', layout, controller: {} } as unknown as TftDisplayEmit)
    for (const emit of [oled, tft]) {
      expect(emit('Power Monitor')).toContain(include)
      expect(emit('Clock')).not.toContain('dtostrf')
    }
  })
})

describe('a feedback loop between signal nodes', () => {
  const nodes = [node('a', 'Math'), node('b', 'Math'), node('s', 'SolidColor'), node('out', 'MatrixOutput')]
  const ring = [edge('a', 'result', 'b', 'a'), edge('b', 'result', 'a', 'a'), edge('a', 'result', 's', 'r'), edge('s', 'frame', 'out', 'frame')]

  it('blocks the build and names the nodes', () => {
    const loops = signalLoopIssues(nodes, ring)
    expect(loops).toHaveLength(1)
    expect(loops[0].nodeIds).toEqual(expect.arrayContaining(['a', 'b']))
    expect(findDeployBlockingErrors(nodes, ring).some((message) => message.includes('loop'))).toBe(true)
    expect(buildGraphDiagnostics(nodes, ring).some((issue) => issue.title === 'Wires form a loop')).toBe(true)
  })

  it('passes a straight chain and a parked loop', () => {
    expect(signalLoopIssues(nodes, ring.filter((wire) => wire.source !== 'b'))).toEqual([])
    expect(signalLoopIssues(nodes, ring.filter((wire) => wire.target !== 's'))).toEqual([])
  })
})

describe('firmware audit, December 2026', () => {
  const output = () => node('out', 'MatrixOutput', { width: 8, height: 8 })

  // ESP32's parsePacket() returns 0 while a byte of the last datagram is unread.
  it.each([
    ['Art-Net', '_artnetUdp_dmx'],
    ['sACN', '_sacnUdp_dmx'],
  ])('drains each %s datagram after reading it', (protocol, udp) => {
    const cpp = generateCpp(
      [node('dmx', 'DMXInput', { inputMode: protocol }), output()],
      [edge('dmx', 'value', 'out', 'brightness')],
    )
    const read = cpp.indexOf(`${udp}.read(`)
    expect(read).toBeGreaterThan(-1)
    expect(cpp.slice(read, read + 400)).toContain(`while (${udp}.available() > 0) (void)${udp}.read();`)
  })

  // millis() is below its last reading, and can be 0, at its 49.7-day rollover.
  it('starts a Timer from a flag, not from a zero or backward clock', () => {
    const cpp = generateCpp(
      [node('count', 'Timer'), output()],
      [edge('count', 'seconds', 'out', 'brightness')],
    )
    expect(cpp).toContain('if (!_tmrInit_count) { _tmrInit_count = true;')
    expect(cpp).not.toMatch(/_tmrNow_count < _tmrLastMs_count/)
  })
})
