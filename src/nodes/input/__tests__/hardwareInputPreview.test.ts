/*
 * The preview side of the hardware input nodes: what each publishes on its
 * ports from the run-state its node body writes (hardwareInputStore) or the
 * helper feeds it (DDP, DMX). The reading rules themselves are tested beside
 * their modules in state/peripherals; this holds the wiring between a store
 * key and a port, which is where a renamed key or a dropped default hides.
 */
import { beforeEach, describe, expect, it } from 'vitest'
import { evaluateGraphFull, resetEvaluatorState } from '../../../state/graphEvaluator'
import { NODE_LIBRARY, libraryDefaults } from '../../../state/nodeLibrary'
import { useHardwareInputStore } from '../../../state/peripherals/hardwareInputStore'
import { useDdpStore } from '../../../state/peripherals/ddpStore'
import { useDmxStore } from '../../../state/peripherals/dmxStore'
import { blankDmxSnapshot } from '../../../state/peripherals/dmx'
import { dmxListenUniverse } from '../../../state/peripherals/dmxTransceiver'
import { joystickPreviewKey } from '../../../state/peripherals/joystick'
import { keypadButtonKey, keypadDigit, keypadKeyCount, keypadKeyPort, keypadLastKey } from '../../../state/peripherals/keypad'
import { touchPadButtonKey, touchPadLastElectrode, touchPadPadPort } from '../../../state/peripherals/touchPad'
import { unpluggedPreviewKey } from '../../../state/peripherals/sensorPreview'
import { encoderLevelSpan } from '../../../state/peripherals/encoder'
import { ENCODER_COUNTS_PER_STEP } from '../../../state/patterns/patternSelection'
import type { Frame } from '../../../state/palettes/ledColor'
import type { StudioNode } from '../../../state/graphStore'

function node(id: string, nodeType: string, properties: Record<string, unknown> = {}): StudioNode {
  const definition = NODE_LIBRARY.find((entry) => entry.type === nodeType)!
  return { id, type: 'studioNode', position: { x: 0, y: 0 }, data: {
    label: definition.label, nodeType, category: definition.category,
    properties: { ...libraryDefaults(nodeType), ...properties },
    inputs: definition.inputs, outputs: definition.outputs,
  } } as StudioNode
}

/** One node's published ports. The width and height matter only to DDP. */
const read = (n: StudioNode, width = 8, height = 8, tick = 0) =>
  evaluateGraphFull([n], [], tick, width, height, {}, true, true).outputs.get(n.id)!

const input = () => useHardwareInputStore.getState()

beforeEach(() => {
  resetEvaluatorState()
  useHardwareInputStore.setState({ button: new Map(), pot: new Map(), encoder: new Map() })
})

describe('a knob, a motion line and a stick', () => {
  it('Pot rests at half travel and follows its slider', () => {
    const pot = node('p', 'PotInput')
    expect(read(pot).value).toBe(0.5)
    input().setPot('p', 0.82)
    expect(read(pot).value).toBe(0.82)
  })

  it('Motion is off until its line is held', () => {
    const pir = node('m', 'MotionInput')
    expect(read(pir).motion).toBe(false)
    input().setButton('m', true)
    expect(read(pir).motion).toBe(true)
  })

  it('Joystick reads zero at rest, takes out the deadzone, and reaches full travel', () => {
    const stick = node('j', 'JoystickInput', { deadzone: 0.1 })
    expect(read(stick)).toMatchObject({ x: 0, y: 0, pressed: false })

    // 0.54 is 0.08 off centre: inside a 0.1 deadzone, so still zero.
    input().setPot(joystickPreviewKey('j', 'x'), 0.54)
    expect(read(stick).x).toBe(0)

    input().setPot(joystickPreviewKey('j', 'x'), 1)
    input().setPot(joystickPreviewKey('j', 'y'), 0)
    input().setButton('j', true)
    expect(read(stick)).toMatchObject({ x: 1, y: -1, pressed: true })
  })

  it('each Joystick axis has its own slider', () => {
    const stick = node('j', 'JoystickInput', { deadzone: 0 })
    input().setPot(joystickPreviewKey('j', 'y'), 0.75)
    const out = read(stick)
    expect(out.x).toBe(0)
    expect(out.y).toBeCloseTo(0.5, 6)
  })
})

describe('Touch Pad', () => {
  const pad = () => node('t', 'TouchPadInput')

  it('reads nothing touched, and every pad port false, at rest', () => {
    const out = read(pad())
    expect(out).toMatchObject({ electrode: 0, touched: false, count: 0, connected: true })
    expect(out[touchPadPadPort(0)]).toBe(false)
    expect(out[touchPadPadPort(11)]).toBe(false)
  })

  it('reports the lowest pad held, how many are held, and each pad on its own port', () => {
    input().setButton(touchPadButtonKey('t', 7), true)
    input().setButton(touchPadButtonKey('t', 3), true)
    const out = read(pad())
    expect(out).toMatchObject({ electrode: 3, touched: true, count: 2 })
    expect(out[touchPadPadPort(3)]).toBe(true)
    expect(out[touchPadPadPort(7)]).toBe(true)
    expect(out[touchPadPadPort(4)]).toBe(false)
  })

  it('keeps the last electrode after release, as the sketch does', () => {
    input().setPot(touchPadLastElectrode('t'), 9)
    expect(read(pad())).toMatchObject({ electrode: 9, touched: false, count: 0 })
  })

  it('unplugged, nothing reads as touched even with a pad held', () => {
    input().setButton(touchPadButtonKey('t', 2), true)
    input().setButton(unpluggedPreviewKey('t'), true)
    const out = read(pad())
    expect(out).toMatchObject({ touched: false, count: 0, connected: false })
    expect(out[touchPadPadPort(2)]).toBe(false)
  })
})

describe('Keypad', () => {
  const keypad = () => node('k', 'KeypadInput')
  const partId = () => keypad().data.properties.partId

  it('has a port for every key and none pressed at rest', () => {
    const out = read(keypad())
    const keys = keypadKeyCount(partId())
    expect(keys).toBeGreaterThan(0)
    expect(out.pressed).toBe(false)
    for (let key = 0; key < keys; key += 1) expect(out[keypadKeyPort(key)]).toBe(false)
  })

  it('reads Digit 0 before any press, as the sketch does', () => {
    expect(read(keypad())).toMatchObject({ key: 0, digit: 0 })
    input().setPot(keypadLastKey('k'), 0)
    expect(read(keypad()).digit).toBe(keypadDigit(partId(), 0))
  })

  it('reports the held key on its own port only', () => {
    input().setButton(keypadButtonKey('k', 5), true)
    input().setPot(keypadLastKey('k'), 5)
    const out = read(keypad())
    expect(out).toMatchObject({ key: 5, pressed: true })
    expect(out[keypadKeyPort(5)]).toBe(true)
    expect(out[keypadKeyPort(4)]).toBe(false)
  })

  it('holds Key after release, and Digit through a key that is not a number', () => {
    const keys = keypadKeyCount(partId())
    const digitKey = Array.from({ length: keys }, (_, key) => key).find((key) => (keypadDigit(partId(), key) ?? 0) > 0)!
    const letterKey = Array.from({ length: keys }, (_, key) => key).find((key) => keypadDigit(partId(), key) === null)!
    expect(digitKey).toBeDefined()
    expect(letterKey).toBeDefined()
    const digit = keypadDigit(partId(), digitKey)

    input().setPot(keypadLastKey('k'), digitKey)
    expect(read(keypad())).toMatchObject({ key: digitKey, pressed: false, digit })

    // A letter key becomes the last key; Digit keeps the number before it.
    input().setPot(keypadLastKey('k'), letterKey)
    expect(read(keypad())).toMatchObject({ key: letterKey, digit })
  })
})

describe('sensors with an Unplugged switch', () => {
  it.each(['TemperatureInput', 'DistanceInput', 'MotionVectorInput', 'PresenceInput'])('%s reports connected until unplugged', (type) => {
    const sensor = node('s', type)
    expect(read(sensor).connected).toBe(true)
    input().setButton(unpluggedPreviewKey('s'), true)
    expect(read(sensor).connected).toBe(false)
  })

  it('Motion Vector starts lying flat: one g on Z, nothing turning, no shake', () => {
    const out = read(node('s', 'MotionVectorInput'))
    expect(out.accelX).toBeCloseTo(0, 6)
    expect(out.accelY).toBeCloseTo(0, 6)
    expect(out.accelZ).toBeCloseTo(1, 6)
    expect(out.gyroX).toBeCloseTo(0, 6)
    expect(out.shake).toBeCloseTo(0, 6)
  })
})

describe('Encoder', () => {
  const clicks = (n: number) => n * ENCODER_COUNTS_PER_STEP

  it('publishes Position in clicks and starts Level where it is set to start', () => {
    const encoder = node('e', 'EncoderInput', { levelStart: 0.25, levelClicks: 20 })
    expect(read(encoder)).toMatchObject({ position: 0, level: 0.25, pressed: false })
    input().setEncoder('e', { position: clicks(3) })
    const out = read(encoder)
    expect(out.position).toBe(3)
    expect(out.level).toBeCloseTo(0.25 + 3 / 20, 6)
  })

  it('stops Level at its ends while Position keeps counting', () => {
    const encoder = node('e', 'EncoderInput', { levelStart: 0.5, levelClicks: 10 })
    read(encoder)
    input().setEncoder('e', { position: clicks(40) })
    expect(read(encoder)).toMatchObject({ position: 40, level: 1 })
    // Back five clicks from the stop is five clicks below full, not 35 above.
    input().setEncoder('e', { position: clicks(35) })
    expect(read(encoder).level).toBeCloseTo(0.5, 6)
    expect(encoderLevelSpan({ levelClicks: 10 })).toBe(clicks(10))
  })

  it('returns Level to its start on a press only with Reset On Press', () => {
    for (const resetOnPress of [false, true]) {
      resetEvaluatorState()
      useHardwareInputStore.setState({ encoder: new Map() })
      const encoder = node('e', 'EncoderInput', { levelStart: 0.5, levelClicks: 10, resetOnPress })
      read(encoder)
      input().setEncoder('e', { position: clicks(2) })
      expect(read(encoder).level).toBeCloseTo(0.7, 6)
      input().setEncoder('e', { pressed: true })
      expect(read(encoder).level).toBeCloseTo(resetOnPress ? 0.5 : 0.7, 6)
    }
  })
})

describe('frames and universes from the helper', () => {
  it('DDP lays the bytes out row by row and reads black past what arrived', () => {
    // Two pixels of a 2x2 matrix: red, then green.
    useDdpStore.setState({ pixels: Uint8Array.from([255, 0, 0, 0, 255, 0]), live: true })
    const out = read(node('d', 'DdpInput'), 2, 2)
    const frame = out.frame as Frame
    expect(frame[0][0]).toMatchObject({ r: 255, g: 0, b: 0 })
    expect(frame[0][1]).toMatchObject({ r: 0, g: 255, b: 0 })
    expect(frame[1][0]).toMatchObject({ r: 0, g: 0, b: 0 })
    expect(frame[1][1]).toMatchObject({ r: 0, g: 0, b: 0 })
    expect(out.live).toBe(true)

    useDdpStore.setState({ live: false })
    expect(read(node('d', 'DdpInput'), 2, 2).live).toBe(false)
  })

  it('DMX is live only for the universe it listens to', () => {
    const dmx = node('x', 'DMXInput')
    const universe = dmxListenUniverse(dmx.data.properties)
    const heard = { ...blankDmxSnapshot(universe), live: true }
    useDmxStore.setState({ snapshot: heard })
    expect(read(dmx)).toMatchObject({ live: true, dmx: heard })

    // Another universe's data is not this node's: blank, and not live.
    useDmxStore.setState({ snapshot: { ...blankDmxSnapshot(universe + 1), live: true } })
    const out = read(dmx)
    expect(out.live).toBe(false)
    expect(out.dmx).toEqual(blankDmxSnapshot(universe))
  })
})
