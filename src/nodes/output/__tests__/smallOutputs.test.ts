/*
 * The small output nodes: what the preview publishes for each and the line
 * the sketch emits, plus the Frame Stream rules the library, the emitter and
 * validation share. The displays and the LED output have their own suites.
 */
import { beforeEach, describe, expect, it } from 'vitest'
import { evaluateGraphFull, resetEvaluatorState } from '../../../state/graphEvaluator'
import { generateCpp } from '../../../codegen/cppGenerator'
import { NODE_LIBRARY, libraryDefaults } from '../../../state/nodeLibrary'
import { clampMasterSpeed, MASTER_SPEED_DEFAULT } from '../../../state/player/masterSpeed'
import {
  ADALIGHT_BAUDS, DDP_CHUNK_PIXELS, DDP_DATA_TYPE_RGB8, DDP_PORT, adalightBaud, streamProtocol, streamUsesNetwork,
} from '../frameStream'
import type { StudioEdge, StudioNode } from '../../../state/graphStore'

function node(id: string, nodeType: string, properties: Record<string, unknown> = {}): StudioNode {
  const definition = NODE_LIBRARY.find((entry) => entry.type === nodeType)!
  return { id, type: 'studioNode', position: { x: 0, y: 0 }, data: {
    label: definition.label, nodeType, category: definition.category,
    properties: { ...libraryDefaults(nodeType), ...properties },
    inputs: definition.inputs, outputs: definition.outputs,
  } } as StudioNode
}
let edgeCount = 0
const edge = (source: string, sourceHandle: string, target: string, targetHandle: string): StudioEdge =>
  ({ id: `e${++edgeCount}`, source, sourceHandle, target, targetHandle }) as StudioEdge

const outputsOf = (nodes: StudioNode[], edges: StudioEdge[] = []) =>
  evaluateGraphFull(nodes, edges, 0, 8, 8, {}, true, true).outputs

beforeEach(() => resetEvaluatorState())

describe('Frame Stream rules', () => {
  it('is DDP unless it is plainly Adalight', () => {
    expect(streamProtocol('adalight')).toBe('adalight')
    expect(streamProtocol('ddp')).toBe('ddp')
    for (const junk of [undefined, null, '', 'Adalight', 7]) expect(streamProtocol(junk)).toBe('ddp')
  })

  it('needs the network for DDP and not for Adalight, which is serial', () => {
    expect(streamUsesNetwork({ streamProtocol: 'ddp' })).toBe(true)
    expect(streamUsesNetwork({})).toBe(true)
    expect(streamUsesNetwork({ streamProtocol: 'adalight' })).toBe(false)
  })

  it('accepts only a listed Adalight baud, else the default', () => {
    for (const baud of ADALIGHT_BAUDS) expect(adalightBaud(baud)).toBe(baud)
    expect(adalightBaud('921600')).toBe(921600)
    for (const junk of [9600, 0, -1, 'fast', undefined, NaN]) expect(adalightBaud(junk)).toBe(115200)
  })

  it('keeps one DDP packet under a 1500-byte MTU', () => {
    // 10-byte DDP header, 8-byte UDP header, 20-byte IPv4 header.
    expect(DDP_CHUNK_PIXELS * 3 + 10 + 8 + 20).toBeLessThanOrEqual(1500)
    expect(DDP_PORT).toBe(4048)
    expect(DDP_DATA_TYPE_RGB8).toBe(0x0b)
  })
})

describe('Frame Stream in the sketch', () => {
  const source = () => node('c', 'TheaterChase')
  const wired = (properties: Record<string, unknown>) => {
    const stream = node('s', 'StreamOutput', properties)
    return generateCpp([source(), stream], [edge('c', 'frame', 's', 'frame')])
  }

  it('says so and sends nothing when no frame is wired in', () => {
    const cpp = generateCpp([node('s', 'StreamOutput')], [])
    expect(cpp).toContain('// Frame Stream: nothing wired in')
    expect(cpp).not.toContain('_streamUdp_')
    expect(cpp).not.toContain('Adalight')
  })

  it('DDP sends to the set host and port, in chunks, behind the network guard', () => {
    const cpp = wired({ streamProtocol: 'ddp', host: '10.0.0.7', port: 5000 })
    expect(cpp).toContain('// Frame Stream (DDP)')
    expect(cpp).toContain('const IPAddress _host(10, 0, 0, 7);')
    expect(cpp).toMatch(/_streamUdp_\w+\.beginPacket\(_host, 5000\)/)
    expect(cpp).toContain(`_off+=${DDP_CHUNK_PIXELS}`)
    expect(cpp).toMatch(/#if FLS_NET_SUPPORTED\s+WiFiUDP _streamUdp_/)
    expect(cpp).not.toContain("'A','d','a'")
  })

  it('DDP falls back to the default host and port when they are not usable', () => {
    const cpp = wired({ streamProtocol: 'ddp', host: 'not an address', port: 0 })
    expect(cpp).toContain('const IPAddress _host(192, 168, 1, 50);')
    // Port 0 is below the allowed range: held to 1, never sent as 0.
    expect(cpp).not.toMatch(/beginPacket\(_host, 0\)/)
  })

  it('Adalight opens serial at the chosen baud, writes the checksummed header, and uses no network', () => {
    const cpp = wired({ streamProtocol: 'adalight', baud: 500000 })
    expect(cpp).toContain('Serial.begin(500000);  // Adalight frame stream')
    expect(cpp).toContain("_hdr[6]={'A','d','a',_hi,_lo,(uint8_t)(_hi^_lo^0x55)}")
    expect(cpp).toContain('NUM_LEDS*3')
    expect(cpp).not.toContain('_streamUdp_')
  })

  it('Adalight refuses a baud that is not on the list', () => {
    expect(wired({ streamProtocol: 'adalight', baud: 9600 })).toContain('Serial.begin(115200);  // Adalight frame stream')
  })
})

describe('Master Speed', () => {
  it('publishes its speed, held to the allowed range', () => {
    expect(outputsOf([node('m', 'MasterSpeed')]).get('m')!.speed).toBe(clampMasterSpeed(MASTER_SPEED_DEFAULT))
    expect(outputsOf([node('m', 'MasterSpeed', { speed: 2 })]).get('m')!.speed).toBe(clampMasterSpeed(2))
    const wild = outputsOf([node('m', 'MasterSpeed', { speed: 1e9 })]).get('m')!.speed as number
    expect(wild).toBe(clampMasterSpeed(1e9))
    expect(wild).toBeLessThan(1e9)
  })
})

describe('Cooling Fan', () => {
  it('runs at a positive speed and stops at zero', () => {
    const on = outputsOf([node('f', 'CoolingFanOutput', { speed: 1 })]).get('f')!
    expect(on.running).toBe(true)
    expect(on.rpm as number).toBeGreaterThan(0)

    const off = outputsOf([node('f', 'CoolingFanOutput', { speed: 0 })]).get('f')!
    expect(off).toMatchObject({ rpm: 0, running: false })
  })

  it('turns faster for a higher speed', () => {
    const rpm = (speed: number) => outputsOf([node('f', 'CoolingFanOutput', { speed })]).get('f')!.rpm as number
    expect(rpm(1)).toBeGreaterThan(rpm(0.5))
  })
})

describe('DFPlayer', () => {
  it('reads as playing when Play is on, from its property when nothing is wired', () => {
    expect(outputsOf([node('d', 'DFPlayerOutput', { play: false })]).get('d')!.playing).toBe(false)
    expect(outputsOf([node('d', 'DFPlayerOutput', { play: true })]).get('d')!.playing).toBe(true)
  })

  it('sends the Play property to the sketch when nothing is wired to Play', () => {
    const sketch = (play: boolean) => generateCpp(
      [node('d', 'DFPlayerOutput', { play }), node('s', 'SolidColor'), node('o', 'MatrixOutput')],
      [edge('s', 'frame', 'o', 'frame')])
    // 0x12 is the command that starts the track; with Play off it is folded away.
    expect(sketch(true)).toContain('0x12, _dfTrack_d')
    expect(sketch(false)).not.toContain('0x12, _dfTrack_d')
    // A fixed Play never changes, so there is no start/stop-on-change code.
    expect(sketch(true)).not.toContain('_dfLastPlay_d')
  })

  it('lets a wire speak for Play over the property', () => {
    const cpp = generateCpp(
      [node('b', 'JoystickInput'), node('d', 'DFPlayerOutput', { play: true }), node('s', 'SolidColor'), node('o', 'MatrixOutput')],
      [edge('b', 'pressed', 'd', 'play'), edge('s', 'frame', 'o', 'frame')])
    expect(cpp).toContain('_dfWantPlay_d = n_b_pressed')
  })
})

describe('sinks the browser cannot drive', () => {
  // Input-only nodes: evaluation prunes anything that is not a known sink, so
  // each must still be evaluated on its own or its wired logic never runs.
  it.each(['BuzzerOutput', 'DarlingtonDriverOutput', 'PwmDriverOutput', 'RelayOutput'])('%s is evaluated as a terminal', (type) => {
    expect(outputsOf([node('o', type)]).has('o')).toBe(true)
  })

  // A load must not pulse while the board resets: the resting level is
  // written before the pin becomes an output, and an unwired input holds it.
  it.each(['BuzzerOutput', 'DarlingtonDriverOutput', 'RelayOutput'])('%s latches its resting level before the pin is an output', (type) => {
    const cpp = generateCpp([node('o', type)], [])
    const pins = [...cpp.matchAll(/pinMode\((\d+), OUTPUT\);/g)].map((match) => match[1])
    expect(pins.length).toBeGreaterThan(0)
    for (const pin of pins) {
      const latch = cpp.match(new RegExp(`digitalWrite\\(${pin}, (HIGH|LOW)\\);`))
      expect(latch, `pin ${pin} has no latch`).not.toBeNull()
      expect(cpp.indexOf(latch![0])).toBeLessThan(cpp.indexOf(`pinMode(${pin}, OUTPUT);`))
      // Nothing is wired, so the loop holds that same resting level and the
      // sketch never writes the other one to this pin.
      const resting = latch![1]
      const active = resting === 'HIGH' ? 'LOW' : 'HIGH'
      const loop = cpp.slice(cpp.indexOf('void loop()'))
      expect(loop).toContain(`digitalWrite(${pin}, ${resting});`)
      expect(cpp).not.toContain(`digitalWrite(${pin}, ${active})`)
    }
  })
})
