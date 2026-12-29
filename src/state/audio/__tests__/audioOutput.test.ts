import { describe, it, expect } from 'vitest'
import { audioOutputMode, audioVolumeStage, boardHasInternalDac, isClassicEsp32Fqbn, powerAmplifierFeed } from '../audioOutput'
import type { StudioNode } from '../../graphStore'

function node(id: string, nodeType: string, properties: Record<string, unknown> = {}): StudioNode {
  return {
    id, type: 'studioNode', position: { x: 0, y: 0 },
    data: { label: nodeType, nodeType, category: 'output', properties, inputs: [], outputs: [] },
  } as unknown as StudioNode
}

const CLASSIC = 'esp32:esp32:esp32'
const S3 = 'esp32:esp32:esp32s3'

const sdCard = () => node('sd', 'SDCard')
const amp = (model: string) => node('amp', 'Amplifier', { model })
const power = (partId = 'dx-0809-stereo-amplifier') => node('power', 'PowerAmplifier', { partId })

describe('boardHasInternalDac', () => {
  it('is true only for the classic ESP32', () => {
    expect(boardHasInternalDac(CLASSIC)).toBe(true)
    expect(boardHasInternalDac(S3)).toBe(false)
    expect(boardHasInternalDac('esp32:esp32:esp32c3')).toBe(false)
    expect(boardHasInternalDac('arduino:avr:uno')).toBe(false)
  })
})

describe('audioOutputMode', () => {
  it('uses I2S for an I2S amplifier or DAC', () => {
    expect(audioOutputMode([amp('max98357a-i2s-amplifier')], CLASSIC)).toBe('i2s')
    expect(audioOutputMode([amp('pcm5102a-i2s-dac')], CLASSIC)).toBe('i2s')
    expect(audioOutputMode([amp('uda1334a-i2s-dac')], S3)).toBe('i2s')
  })

  /*
   * A power amplifier has no I2S receiver, so with nothing ahead of it
   * generating an I2S sketch would flash a board that cannot make a sound and
   * say nothing about why.
   */
  it('uses the internal DAC for a power amplifier with nothing feeding it', () => {
    expect(audioOutputMode([power('pam8403-3w-stereo-amplifier')], CLASSIC)).toBe('internalDac')
  })

  it('still reports the internal DAC for an unfed power amp on a board without one', () => {
    // The mode is what the part needs; validation refuses the build, since
    // no board's own DAC plays under the pinned audio library, and answering
    // 'i2s' here would quietly generate a sketch the part cannot use.
    expect(audioOutputMode([power()], S3)).toBe('internalDac')
  })

  /*
   * The chain the power amplifier exists for. The part on the board's pins is
   * the DAC, so the build is I2S whatever follows it — on a board with no DAC
   * of its own, which is the whole reason to put one in the chain.
   */
  it('uses I2S when a DAC feeds the power amplifier, whatever the array order', () => {
    expect(audioOutputMode([power(), amp('pcm5102a-i2s-dac')], S3)).toBe('i2s')
    expect(audioOutputMode([amp('uda1334a-i2s-dac'), power()], CLASSIC)).toBe('i2s')
  })

  it('falls back to the internal DAC on a classic ESP32 with no amplifier', () => {
    expect(audioOutputMode([sdCard()], CLASSIC)).toBe('internalDac')
  })

  it('keeps I2S on a board with no DAC and no amplifier', () => {
    expect(audioOutputMode([sdCard()], S3)).toBe('i2s')
  })
})

describe('powerAmplifierFeed', () => {
  it('is null with no power amplifier on the bench', () => {
    expect(powerAmplifierFeed([amp('pcm5102a-i2s-dac')])).toBeNull()
  })

  it('names the DAC, the internal DAC, or an impossible speaker-amp feed', () => {
    expect(powerAmplifierFeed([amp('pcm5102a-i2s-dac'), power()])).toBe('dac')
    expect(powerAmplifierFeed([amp('uda1334a-i2s-dac'), power()])).toBe('dac')
    expect(powerAmplifierFeed([power()])).toBe('internalDac')
    expect(powerAmplifierFeed([amp('max98357a-i2s-amplifier'), power()])).toBe('speakerAmp')
    expect(powerAmplifierFeed([amp('max98357a-stereo-pair'), power()])).toBe('speakerAmp')
  })
})

describe('audioVolumeStage', () => {
  // One volume per build: the stage the board drives.
  // A power amplifier has no volume of its own: its only feed that the
  // decoder drives is a DAC, and the internal-DAC feed is refused.
  it('is the DAC when one feeds the power amplifier, and nothing without one', () => {
    expect(audioVolumeStage([power(), amp('pcm5102a-i2s-dac')])?.data.nodeType).toBe('Amplifier')
    expect(audioVolumeStage([power()])).toBeUndefined()
    expect(audioVolumeStage([sdCard()])).toBeUndefined()
  })
})

describe('isClassicEsp32Fqbn', () => {
  it.each([
    'esp32:esp32:esp32', 'esp32:esp32:esp32doit-devkit-v1', 'esp32:esp32:nodemcu-32s', 'esp32:esp32:esp32wrover',
    'esp32:esp32:wt32-eth01', 'esp32:esp32:adafruit_feather_esp32_v2',
  ])('accepts %s', (fqbn) => {
    expect(isClassicEsp32Fqbn(fqbn)).toBe(true)
  })

  // Some board ids do not spell their chip the way the chip's own id does.
  it.each([
    'esp32:esp32:nano_nora', 'esp32:esp32:lolin_s3', 'esp32:esp32:lolin_s2_mini', 'esp32:esp32:lolin_c3_mini',
    'esp32:esp32:XIAO_ESP32C6', 'esp32:esp32:adafruit_qtpy_esp32s2', 'esp32:esp32:esp32p4',
    'esp32:esp32:esp32s3:PSRAM=opi', 'esp8266:esp8266:d1_mini',
  ])('refuses %s', (fqbn) => {
    expect(isClassicEsp32Fqbn(fqbn)).toBe(false)
  })
})
