import { describe, expect, it } from 'vitest'
import { BOARD_PROFILES, type PhysicalBoardProfile } from '../../boards/boardProfiles'
import { profileI2cDefault } from '../../boards/boardI2cDefaults'
import { fixedSpiPins } from '../../boards/boardSpiPins'
import { sdSpiPinsForBoard } from '../sdPinDefaults'
import { nextFreeLedDataPin } from '../ledPinAssignment'

const busPins = (profile: PhysicalBoardProfile): number[] => {
  const i2c = profileI2cDefault(profile)
  const sd = sdSpiPinsForBoard(profile)
  const spi = fixedSpiPins(profile)
  return [
    ...(i2c ? [i2c.sda.arduinoPin, i2c.scl.arduinoPin] : []),
    ...(sd ? [sd.cs, sd.sck, sd.miso, sd.mosi] : []),
    ...(spi ? [spi.sck, spi.miso, spi.mosi] : []),
  ]
}

describe('the automatic LED data pin', () => {
  it('leaves the I2C and SPI pins alone where the board has another', () => {
    for (const profile of BOARD_PROFILES) {
      const led = profile.peripheralPins?.fastLedData
      const reserved = profile.pinSafety?.boardReservedOrNotExposed ?? {}
      const offered = [
        ...(led ? [led.recommendedDefault, ...led.commonAlternatives] : []),
        ...(profile.pinSafety?.safeGeneralPurpose ?? []),
      ].filter((pin) => !(String(pin) in reserved))
      const bus = busPins(profile)
      if (!offered.some((pin) => !bus.includes(pin))) continue
      expect(bus, profile.id).not.toContain(nextFreeLedDataPin(profile, []))
    }
  })
})
