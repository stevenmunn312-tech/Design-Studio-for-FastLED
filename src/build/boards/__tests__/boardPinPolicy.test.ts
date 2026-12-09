import { describe, expect, it } from 'vitest'
import { boardLacksPad, boardPinTable } from '../boardPinPolicy'
import { boardPinForGpio, boardProfileById } from '../boardProfiles'
import { BOARD_GPIO_BY_FQBN } from '../boardGpio'

describe('boardPinTable', () => {
  it('withdraws the pins an exact board reserves, with the board\'s reason', () => {
    const devkit = boardProfileById('espressif-esp32-s3-devkitc-1')!
    const table = boardPinTable(devkit, 'esp32:esp32:esp32s3')!

    for (const gpio of [35, 36, 37]) {
      expect(table.recommended.some((note) => note.pin === gpio)).toBe(false)
      const caution = table.caution.find((note) => note.pin === gpio)
      expect(caution?.capabilities).toEqual([])
      expect(caution?.note).toMatch(/N8R8/)
    }
    // Pins the board does not reserve keep the chip table's advice.
    expect(table.recommended.some((note) => note.pin === 38)).toBe(true)
  })

  it('withdraws chip pins the board has no pad for, matching its pin map', () => {
    // The XIAO ESP32S3 brings out eleven GPIOs; the S3 chip table offers
    // thirty-odd. The picker must offer only what the Build Diagram can draw.
    const xiao = boardProfileById('seeed-xiao-esp32s3')!
    const table = boardPinTable(xiao, 'esp32:esp32:esp32s3')!
    const onBoard = new Set(xiao.pins!.filter((pin) => pin.availability !== 'unavailable').map((pin) => pin.gpio))
    expect(table.recommended.length).toBeGreaterThan(0)
    for (const note of table.recommended) expect(onBoard.has(note.pin)).toBe(true)
    const gpio21 = table.caution.find((note) => note.pin === 21)
    expect(gpio21?.capabilities).toEqual([])
    expect(gpio21?.note).toMatch(/Not brought out to a header pin or pad on the Seeed Studio XIAO ESP32S3/)
    expect(boardLacksPad(xiao, 21)).toBe(true)
    expect(boardLacksPad(xiao, 1)).toBe(false)
  })

  it('keeps a mapped pin the pin review does not name', () => {
    const devkit = boardProfileById('espressif-esp32-s3-devkitc-1')!
    expect(boardLacksPad(devkit, 48)).toBe(false)
    expect(boardPinTable(devkit, 'esp32:esp32:esp32s3')!.recommended.some((note) => note.pin === 48)).toBe(true)
  })

  // Core variant files: leonardo pins_arduino.h (A6-A11 are 24-29, D4 to D12),
  // grand_central_m4 variant.cpp (62 and 63 are PB20 and PB21, D20 and D21
  // again), nona4809 pins_arduino.h (A4 and A5 are 18 and 19, the I2C pads).
  it('finds the pad for a pin number that is another name for it', () => {
    const cases: [string, number, number][] = [
      ['arduino-leonardo', 24, 4], ['arduino-leonardo', 29, 12], ['arduino-micro', 27, 9],
      ['sparkfun-pro-micro-5v', 28, 10], ['adafruit-grand-central-m4', 62, 20],
      ['adafruit-grand-central-m4', 63, 21], ['arduino-nano-every', 18, 22], ['arduino-nano-every', 19, 23],
    ]
    for (const [id, alias, own] of cases) {
      const profile = boardProfileById(id)!
      expect(boardLacksPad(profile, alias), `${id} ${alias}`).toBe(false)
      expect(boardPinForGpio(profile, alias)?.anchorId, `${id} ${alias}`).toBe(boardPinForGpio(profile, own)?.anchorId)
      expect(boardPinForGpio(profile, own)?.gpio).toBe(own)
    }
    // A Pro Micro has no D12, so its A11 (29) has no pad either.
    expect(boardPinForGpio(boardProfileById('sparkfun-pro-micro-5v')!, 29)).toBeUndefined()
  })

  it('makes no pad claim for a board without a pool or pin map', () => {
    expect(boardLacksPad(undefined, 21)).toBe(false)
    const unmapped = { ...boardProfileById('seeed-xiao-esp32s3')!, pins: [] }
    expect(boardLacksPad(unmapped, 21)).toBe(false)
  })

  it('leaves the chip table alone without an exact board', () => {
    expect(boardPinTable(undefined, 'esp32:esp32:esp32s3')).toBe(BOARD_GPIO_BY_FQBN['esp32:esp32:esp32s3'])
  })
})
