// The online library can only add parts of a registered part type, so a
// hardware node type that is missing from the registry is a kind of part no
// user can ever download. Each one must be registered or say why it is not.
import { describe, expect, it } from 'vitest'
import { NODE_LIBRARY } from '../../../state/nodeLibrary'
import { isHardwareNodeType } from '../../hardware'
import { partTypeById } from '../partTypes'

/** Hardware node types that name no library part, and why. */
const NO_PART_TYPE: Record<string, string> = {
  Board: 'a controller is a board profile, imported by import-board-assets.py, not a library part',
  StereoVuMeter: 'two LED columns driven as meters; the LEDs are an LED output product',
  TouchInput: 'the glass of a touch panel: its chip and pins belong to the display part',
}

describe('hardware node types and the part type registry', () => {
  const hardwareTypes = NODE_LIBRARY.map((node) => node.type).filter(isHardwareNodeType)

  it('registers every hardware node type, or records why it names no part', () => {
    const unaccounted = hardwareTypes.filter((type) => !partTypeById(type) && !NO_PART_TYPE[type])
    expect(unaccounted).toEqual([])
  })

  it('keeps the exceptions current', () => {
    const stale = Object.keys(NO_PART_TYPE).filter((type) => partTypeById(type) || !hardwareTypes.includes(type))
    expect(stale).toEqual([])
  })
})

describe('chips that share a driver with the one it was written for', () => {
  it('are named by their type, so a part built round one is data', () => {
    const drives = (nodeType: string, device: string) => partTypeById(nodeType)!.devices!.includes(device)
    for (const device of ['HC-SR04', 'HC-SR04P', 'RCWL-1601', 'JSN-SR04T', 'AJ-SR04M']) expect(drives('DistanceInput', device), device).toBe(true)
    for (const device of ['HLK-LD2410C', 'HLK-LD2410B', 'HLK-LD2410']) expect(drives('PresenceInput', device), device).toBe(true)
    for (const device of ['MAX485', 'MAX3485', 'SP3485', 'SN75176']) expect(drives('DmxTransceiver', device), device).toBe(true)
    for (const device of ['H11L1MS', 'H11L1', '6N138', '6N137']) expect(drives('MidiInterface', device), device).toBe(true)
    // Seven channels where the node drives eight: not the same part.
    expect(drives('DarlingtonDriverOutput', 'ULN2003A')).toBe(false)
  })
})
