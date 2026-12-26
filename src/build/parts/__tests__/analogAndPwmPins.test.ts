import { describe, expect, it } from 'vitest'
import { BOARD_PROFILES } from '../../boards/boardProfiles'
import { boardPinTable } from '../../boards/boardPinPolicy'
import { pinSupports } from '../../boards/boardGpio'
import { profileI2cDefault } from '../../boards/boardI2cDefaults'
import { assignPartPins } from '../partPinAssignment'
import { BOARD_PWM_PINS, pinCanDim } from '../../boards/boardPwmPins'
import { assignHardwarePartPins } from '../../pins/i2cPinAssignment'
import { libraryDefaults } from '../../../state/nodeLibrary'
import type { StudioNode } from '../../../state/graphStore'
import { buildGraphDiagnostics, findDeployBlockingErrors } from '../../../utils/validateGraph'

const node = (id: string, nodeType: string, properties: Record<string, unknown>): StudioNode => ({
  id, position: { x: 0, y: 0 },
  data: { nodeType, label: id, category: 'hardware', inputs: [], outputs: [], properties: { ...libraryDefaults(nodeType), ...properties } },
}) as unknown as StudioNode

const exposedAnalog = BOARD_PROFILES.filter((profile) => {
  const table = boardPinTable(profile, profile.compatibleFqbns[0])
  return profile.pins?.some((pad) => pad.gpio !== undefined && pad.availability !== 'unavailable'
    && table?.recommended.some((note) => note.pin === pad.gpio && pinSupports(note, 'analogInput')))
})

describe('analog parts', () => {
  it('places a Potentiometer on every board with an exposed analog pin', () => {
    expect(exposedAnalog.map((profile) => profile.id)).toEqual(expect.arrayContaining(
      ['arduino-uno-r3-dip', 'arduino-nano-classic', 'arduino-mega-2560-rev3', 'raspberry-pi-pico', 'teensy-4-0', 'esp8266-lolin-d1-mini']))
    for (const profile of exposedAnalog) {
      const fqbn = profile.compatibleFqbns[0]
      const board = node('board', 'Board', { profileId: profile.id })
      const assigned = assignPartPins(profile, fqbn, [board], [{ key: 'pin', capability: 'analogInput' }])
      expect(assigned.ok ? '' : assigned.reason, profile.id).toBe('')
      if (!assigned.ok) continue
      const errors = findDeployBlockingErrors([board, node('pot', 'PotInput', assigned.pins)], [], fqbn)
      expect(errors.filter((message) => /pot/i.test(message) && /pin/i.test(message)), profile.id).toEqual([])
    }
  })

  it('takes the I2C pair only when nothing else is left', () => {
    const uno = BOARD_PROFILES.find((profile) => profile.id === 'arduino-uno-r3-dip')!
    const bus = profileI2cDefault(uno)!
    const taken: number[] = []
    let nodes = [node('board', 'Board', { profileId: uno.id })]
    for (let index = 0; index < 6; index += 1) {
      const assigned = assignPartPins(uno, 'arduino:avr:uno', nodes, [{ key: 'pin', capability: 'analogInput' }])
      if (!assigned.ok) break
      taken.push(assigned.pins.pin)
      nodes = [...nodes, node(`pot${index}`, 'PotInput', assigned.pins)]
    }
    expect(taken.slice(-2).sort()).toEqual([bus.sda.arduinoPin, bus.scl.arduinoPin].sort())
  })
})

describe('a dimmed Power Switch', () => {
  it('is placed on a pin that can dim', () => {
    for (const id of ['arduino-uno-r3-dip', 'arduino-nano-classic']) {
      const profile = BOARD_PROFILES.find((entry) => entry.id === id)!
      const assigned = assignHardwarePartPins(
        profile, profile.compatibleFqbns[0], [node('board', 'Board', { profileId: id })],
        [{ key: 'signalPin', capability: 'digitalOutput' }], 'PowerSwitchOutput', {})
      expect(assigned.ok && [3, 5, 6, 9, 10, 11].includes(assigned.pins.signalPin), id).toBe(true)
    }
    expect(Object.keys(BOARD_PWM_PINS).every((id) => BOARD_PROFILES.some((entry) => entry.id === id))).toBe(true)
    expect(pinCanDim(undefined, 2)).toBe(true)
  })

  it('is reported when its level is below full on a pin without PWM', () => {
    const cards = (pin: number, level: number) => buildGraphDiagnostics([
      node('board', 'Board', { profileId: 'arduino-uno-r3-dip' }),
      node('switch', 'PowerSwitchOutput', { signalPin: pin, level }),
    ], []).filter((issue) => issue.title.includes('cannot dim'))
    expect(cards(2, 0.5)).toHaveLength(1)
    expect(cards(2, 1)).toHaveLength(0)
    expect(cards(3, 0.5)).toHaveLength(0)
  })
})
