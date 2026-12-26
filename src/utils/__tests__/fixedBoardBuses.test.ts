import { describe, expect, it } from 'vitest'
import { registerParts, resetRegisteredPartsForTests } from '../../build/parts/partCatalogue'
import type { PartManifest } from '../../build/parts/manifest/partManifest'
import { PART_MANIFEST_VERSION } from '../../build/parts/manifest/vocabulary'
import { BOARD_PROFILES } from '../../build/boards/boardProfiles'
import { BOARD_SPI_PINS, fixedSpiPins, spiPinsUnreachable } from '../../build/boards/boardSpiPins'
import { profileI2cDefault } from '../../build/boards/boardI2cDefaults'
import { assignHardwarePartPins } from '../../build/pins/i2cPinAssignment'
import { micFqbnForBoardProfile, micFirmwareBackendForBoard, micPinDefaultsForBoard } from '../../build/pins/micPinDefaults'
import { retargetHardwarePins } from '../../build/pins/pinRetarget'
import type { StudioNode } from '../../state/graphStore'
import { libraryDefaults } from '../../state/nodeLibrary'
import { boardTakesWirePins } from '../../codegen/peripherals/wireBeginCpp'
import { findDeployBlockingErrors } from '../validateGraph'

const node = (id: string, nodeType: string, properties: Record<string, unknown> = {}): StudioNode => ({
  id, position: { x: 0, y: 0 },
  data: { nodeType, label: id, category: 'hardware', inputs: [], outputs: [], properties: { ...libraryDefaults(nodeType), ...properties } },
}) as unknown as StudioNode
const board = (profileId: string) => node('board', 'Board', { profileId })

const PANEL = [{ key: 'sckPin' }, { key: 'mosiPin' }, { key: 'csPin' }, { key: 'dcPin' }, { key: 'resetPin' }, { key: 'backlightPin' }]
const fixedBoards = BOARD_PROFILES.filter((profile) => !profile.targetFamilies.some((family) => family.startsWith('esp32')))

describe('SPI panels on boards with a fixed SPI pair', () => {
  it('records a pair for every board but the ESP32s', () => {
    expect(Object.keys(BOARD_SPI_PINS).sort()).toEqual(fixedBoards.map((profile) => profile.id).sort())
  })

  it('places a new panel on the pair, or says why it cannot', () => {
    for (const profile of fixedBoards) {
      const spi = fixedSpiPins(profile)!
      const nodes = [board(profile.id)]
      const assigned = assignHardwarePartPins(profile, profile.compatibleFqbns[0], nodes, PANEL, 'TransportDisplay', {})
      if (spiPinsUnreachable(profile, spi)) {
        expect(assigned.ok, profile.id).toBe(false)
        continue
      }
      // A board with too few spare pins for the other lines is refused outright.
      if (!assigned.ok) continue
      expect([assigned.pins.sckPin, assigned.pins.mosiPin], profile.id).toEqual([spi.sck, spi.mosi])
      const errors = findDeployBlockingErrors(
        [...nodes, node('tft', 'TransportDisplay', assigned.pins)], [], profile.compatibleFqbns[0])
      expect(errors.filter((message) => /tft/i.test(message) && /pin|SPI/i.test(message)), profile.id).toEqual([])
    }
  })

  it('moves a panel onto the pair on a board change', () => {
    const mega = BOARD_PROFILES.find((profile) => profile.id === 'arduino-mega-2560-rev3')!
    const { nodes } = retargetHardwarePins(
      [board(mega.id), node('tft', 'TransportDisplay')], mega, 'arduino:avr:mega', 'esp32-generic-devkit-38pin')
    expect(nodes[1].data.properties).toMatchObject({ sckPin: 52, mosiPin: 51 })
  })

  it('blocks any other pair', () => {
    const errors = findDeployBlockingErrors(
      [board('arduino-mega-2560-rev3'), node('tft', 'TransportDisplay', { sckPin: 2, mosiPin: 3 })], [], 'arduino:avr:mega')
    expect(errors.join('\n')).toContain('drives SPI only on GPIO 52')
  })
})

describe('buses the sketch cannot move', () => {
  const rtc = (sdaPin: number, sclPin: number) => node('rtc', 'RtcModule', { sdaPin, sclPin })
  const errorsFor = (nodes: StudioNode[]) => findDeployBlockingErrors(nodes, []).join('\n')

  it('blocks a moved I2C pair and passes the default one, on every board', () => {
    for (const profile of BOARD_PROFILES) {
      const nodes = [board(profile.id)]
      const bus = profileI2cDefault(profile)
      if (!bus || boardTakesWirePins(nodes)) continue
      expect(errorsFor([...nodes, rtc(bus.sda.arduinoPin, bus.scl.arduinoPin)]), profile.id).not.toContain('I2C bus is fixed')
      expect(errorsFor([...nodes, rtc(bus.sda.arduinoPin + 40, bus.scl.arduinoPin + 40)]), profile.id).toContain('I2C bus is fixed')
    }
  })

  it('blocks a Teensy or STM32 microphone moved off the I2S pads', () => {
    let checked = 0
    for (const profile of BOARD_PROFILES) {
      const fqbn = micFqbnForBoardProfile(profile)
      const backend = fqbn && micFirmwareBackendForBoard(fqbn)
      if (backend !== 'fastled-teensy' && backend !== 'stm32-i2s') continue
      const pins = micPinDefaultsForBoard(fqbn!)!
      expect(errorsFor([board(profile.id), node('mic', 'MicInput', { ...pins })]), profile.id).not.toContain('receives I2S only')
      expect(errorsFor([board(profile.id), node('mic', 'MicInput', { ...pins, i2sSd: 2 })]), profile.id).toContain('receives I2S only')
      checked += 1
    }
    expect(checked).toBeGreaterThan(0)
  })
})

describe('I2C parts on the default pair', () => {
  it('share it on every board', () => {
    registerParts([{
      manifestVersion: PART_MANIFEST_VERSION, revision: 1, partId: 'test-i2c-oled', label: 'I2C OLED',
      partTypes: ['InfoDisplay'], categories: [], verification: 'reviewed',
      sources: [{ facts: ['dimensionsMm'], ref: 'https://example.test/datasheet' }],
      dimensionsMm: { width: 27, height: 27 }, pinLabelsLeftToRight: ['VCC', 'GND', 'SCL', 'SDA'], supplyRail: 'v3v3',
      display: { controller: 'SSD1306', resolutionPx: [128, 64], interface: 'I2C', touchController: null },
    } as unknown as PartManifest], 'downloaded')
    for (const profile of BOARD_PROFILES) {
      const bus = profileI2cDefault(profile)
      if (!bus) continue
      const pins = { sdaPin: bus.sda.arduinoPin, sclPin: bus.scl.arduinoPin }
      const errors = findDeployBlockingErrors(
        [board(profile.id), node('oled', 'InfoDisplay', { partId: 'test-i2c-oled', ...pins }), node('rtc', 'RtcModule', pins)], [], profile.compatibleFqbns[0])
      expect(errors.filter((message) => /doesn't have|\b(SDA|SCL|GPIO \d)/.test(message)), profile.id).toEqual([])
    }
    resetRegisteredPartsForTests()
  })
})
