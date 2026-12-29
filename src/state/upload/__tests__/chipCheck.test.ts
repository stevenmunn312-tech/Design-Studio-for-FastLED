// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { chipCheckApplies, chipMismatch, chipMismatchMessage } from '../chipCheck'

describe('chipMismatch', () => {
  it('names an ESP32-S3 answering on a project built for the classic ESP32', () => {
    expect(chipMismatch('ESP32-S3', 'esp32:esp32:esp32')).toEqual({ detected: 'ESP32-S3', target: 'ESP32' })
    expect(chipMismatch('ESP32', 'esp32:esp32:esp32s3')).toEqual({ detected: 'ESP32', target: 'ESP32-S3' })
    expect(chipMismatch('ESP8266', 'esp32:esp32:esp32c3')).toEqual({ detected: 'ESP8266', target: 'ESP32-C3' })
  })

  it('tells a C61 from a C6', () => {
    expect(chipMismatch('ESP32-C6', 'esp32:esp32:esp32c61')).toEqual({ detected: 'ESP32-C6', target: 'ESP32-C61' })
    expect(chipMismatch('ESP32-C61', 'esp32:esp32:esp32c6')).toEqual({ detected: 'ESP32-C61', target: 'ESP32-C6' })
    expect(chipMismatch('ESP32-C61', 'esp32:esp32:esp32c61')).toBeNull()
  })

  it('passes a board that is the chip the project builds for', () => {
    expect(chipMismatch('ESP32-S3', 'esp32:esp32:esp32s3')).toBeNull()
    expect(chipMismatch('esp32-s3', 'esp32:esp32:adafruit_feather_esp32s3')).toBeNull()
    expect(chipMismatch('ESP32', 'esp32:esp32:esp32:PSRAM=enabled')).toBeNull()
    expect(chipMismatch('ESP8266', 'esp8266:esp8266:d1_mini')).toBeNull()
  })

  it('never stops an upload when the board did not answer', () => {
    expect(chipMismatch(null, 'esp32:esp32:esp32')).toBeNull()
    expect(chipMismatch(undefined, 'esp32:esp32:esp32')).toBeNull()
    expect(chipMismatch('', 'esp32:esp32:esp32')).toBeNull()
  })

  it('does not ask about boards that are not Espressif chips', () => {
    expect(chipCheckApplies('rp2040:rp2040:rpipico')).toBe(false)
    expect(chipCheckApplies('teensy:avr:teensy41')).toBe(false)
    expect(chipCheckApplies('arduino:avr:uno')).toBe(false)
    expect(chipCheckApplies('esp32:esp32:esp32')).toBe(true)
    expect(chipMismatch('ESP32-S3', 'rp2040:rp2040:rpipico')).toBeNull()
  })

  it('says what answered, that nothing was built, and how to carry on', () => {
    const text = chipMismatchMessage({ detected: 'ESP32-S3', target: 'ESP32' }, 'COM3')
    expect(text).toContain('The board on COM3 is an ESP32-S3, but this project is set to build for an ESP32.')
    expect(text).toContain('Nothing was built or uploaded.')
    expect(text).toContain('choose your ESP32-S3 board')
    expect(text).toContain('press Upload again and it builds for ESP32 anyway')
  })
})
