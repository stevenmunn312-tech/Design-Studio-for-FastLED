import { describe, expect, it } from 'vitest'
import { captureLoudnessCpp, decodedLoudnessCpp, LEGACY_ENVELOPE_LEVEL_CPP } from '../../codegen/audio/stereoLevelCpp'
import {
  audioLoudness,
  conditionRmsLevel,
  DECODED_LOUDNESS_SCALE,
  decodedLoudness,
  envelopeChannelLevel,
  legacyChannelLevel,
  LOUDNESS_RMS_REFERENCE,
  METER_TO_LOUDNESS,
  levelsFromSampleChannels,
  normalizedRmsLevel,
  resolveStereoLevels,
  VU_RMS_NOISE_GATE,
  VU_RMS_REFERENCE,
} from '../stereoLevels'

const FIXTURE_SIZE = 512
const silence = () => new Float32Array(FIXTURE_SIZE)
const tone = (amplitude: number) => Float32Array.from(
  { length: FIXTURE_SIZE },
  (_, i) => amplitude * Math.sin((2 * Math.PI * 8 * i) / FIXTURE_SIZE),
)
const impulse = () => {
  const samples = silence()
  samples[0] = 1
  return samples
}

describe('stereo VU levels', () => {
  it('covers the fixed silence, steady, impulse, channel-isolation, mono, and clipping fixtures', () => {
    expect(levelsFromSampleChannels(silence(), silence(), 2)).toEqual({ left: 0, right: 0, channelCount: 2 })
    expect(normalizedRmsLevel(tone(0.4))).toBeGreaterThan(0.5)
    expect(normalizedRmsLevel(impulse())).toBeGreaterThan(0)

    const leftOnly = levelsFromSampleChannels(tone(0.2), silence(), 2)
    const rightOnly = levelsFromSampleChannels(silence(), tone(0.2), 2)
    expect(leftOnly.left).toBeGreaterThan(0)
    expect(leftOnly.right).toBe(0)
    expect(rightOnly.left).toBe(0)
    expect(rightOnly.right).toBeGreaterThan(0)

    const mono = levelsFromSampleChannels(tone(0.2), silence(), 1)
    expect(mono.left).toBe(mono.right)
    expect(normalizedRmsLevel(new Float32Array(FIXTURE_SIZE).fill(2))).toBe(1)
  })
  it('maps the documented RMS reference to full scale', () => {
    expect(normalizedRmsLevel(new Float32Array(64).fill(VU_RMS_REFERENCE))).toBe(1)
  })

  it('gates silence and non-finite samples safely', () => {
    expect(normalizedRmsLevel(new Float32Array(64).fill(VU_RMS_NOISE_GATE / 2))).toBe(0)
    expect(normalizedRmsLevel([Number.NaN, Number.POSITIVE_INFINITY])).toBe(0)
    expect(normalizedRmsLevel([])).toBe(0)
  })

  it('keeps true stereo channels independent', () => {
    const levels = levelsFromSampleChannels(
      new Float32Array(64).fill(0.4),
      new Float32Array(64).fill(0.02),
      2,
    )
    expect(levels.channelCount).toBe(2)
    expect(levels.left).toBeGreaterThan(levels.right)
    expect(levels.left).toBeGreaterThan(0.7)
  })

  it('mirrors a mono capture even if the unused right buffer contains data', () => {
    const levels = levelsFromSampleChannels(
      new Float32Array(64).fill(0.1),
      new Float32Array(64).fill(0.9),
      1,
    )
    expect(levels).toEqual({ left: levels.left, right: levels.left, channelCount: 1 })
  })

  it('resolves a complete stereo Audio payload', () => {
    expect(resolveStereoLevels({ leftLevel: 0.8, rightLevel: 0.2, channelCount: 2 }))
      .toEqual({ left: 0.8, right: 0.2, channelCount: 2 })
  })

  it('mirrors partial and legacy mono Audio payloads', () => {
    expect(resolveStereoLevels({ leftLevel: 0.6, channelCount: 2 }))
      .toEqual({ left: 0.6, right: 0.6, channelCount: 1 })
    expect(resolveStereoLevels({ micBass: 0.3, micMids: 0.6, micTreble: 0.9 }))
      .toEqual({ left: 0.6, right: 0.6, channelCount: 1 })
  })

  it('uses adaptive microphone bands instead of the quieter raw capture RMS', () => {
    expect(resolveStereoLevels({
      micActive: true,
      nativeFastLed: true,
      leftLevel: 0.45,
      rightLevel: 0.45,
      channelCount: 1,
      micBass: 1,
      micMids: 0.9,
      micTreble: 0.8,
    })).toEqual({ left: 1, right: 1, channelCount: 1 })
  })

  it('clamps invalid and out-of-range payload levels', () => {
    expect(resolveStereoLevels({ leftLevel: -1, rightLevel: 4, channelCount: 2 }))
      .toEqual({ left: 0, right: 1, channelCount: 2 })
    expect(resolveStereoLevels({ leftLevel: Number.NaN, rightLevel: Number.NaN }))
      .toEqual({ left: 0, right: 0, channelCount: 1 })
  })
})

// The scale Loudness's readers were tuned on, measured from the RMS directly.
const roomLoudness = (rms: number) => Math.max(0, Math.min(1,
  (rms - VU_RMS_NOISE_GATE) / (LOUDNESS_RMS_REFERENCE - VU_RMS_NOISE_GATE)))

describe('meter and Loudness scales', () => {
  it('fills the meter at about -6 dBFS, with Loudness still full at -12 dBFS', () => {
    expect(20 * Math.log10(VU_RMS_REFERENCE)).toBeCloseTo(-6, 0)
    expect(conditionRmsLevel(LOUDNESS_RMS_REFERENCE)).toBeCloseTo(1 / METER_TO_LOUDNESS, 12)
    expect(audioLoudness({ leftLevel: conditionRmsLevel(LOUDNESS_RMS_REFERENCE), rightLevel: 0 })).toBeCloseTo(1, 12)
  })

  it('reads capture Loudness from the meter exactly as it read the RMS before', () => {
    for (const rms of [0, 0.004, 0.01, 0.05, 0.12, 0.2, 0.25, 0.4]) {
      const meter = conditionRmsLevel(rms)
      expect(audioLoudness({ leftLevel: meter, rightLevel: meter * 0.5 }), `rms ${rms}`).toBeCloseTo(roomLoudness(rms), 12)
    }
  })

  it('restates a level stored on the old scale, and only from version 3 envelopes', () => {
    for (const rms of [0.01, 0.1, 0.2, 0.25]) {
      expect(legacyChannelLevel(roomLoudness(rms)), `rms ${rms}`).toBeCloseTo(conditionRmsLevel(rms), 12)
    }
    // A clipped old level stays at the old full scale rather than jumping to today's.
    expect(envelopeChannelLevel(3, 1)).toBeCloseTo(1 / METER_TO_LOUDNESS, 12)
    expect(envelopeChannelLevel(4, 0.7)).toBe(0.7)
    expect(envelopeChannelLevel(4, Number.NaN)).toBe(0)
    expect(Number.parseFloat(LEGACY_ENVELOPE_LEVEL_CPP)).toBeCloseTo(1 / METER_TO_LOUDNESS, 5)
  })
})

describe('decoded music loudness', () => {
  it('puts the line-level meter on the room scale the energy stage reads', () => {
    // DECODED_LOUDNESS_SCALE applies on the Loudness scale, as when it was tuned.
    for (const rms of [0.03, 0.1, 0.2, 0.25]) {
      const meter = conditionRmsLevel(rms)
      expect(decodedLoudness(meter, meter * 0.4), `rms ${rms}`).toBeCloseTo(roomLoudness(rms) * DECODED_LOUDNESS_SCALE, 12)
    }
    // A straight line: half the meter reads half the loudness.
    expect(decodedLoudness(0.4, 0.4)).toBeCloseTo(decodedLoudness(0.8, 0.8) / 2)
    // A loud master no longer stops at the old clip point.
    expect(decodedLoudness(1, 1)).toBeGreaterThan(DECODED_LOUDNESS_SCALE * 1.9)
    expect(decodedLoudness(Number.NaN, 0)).toBe(0)
  })

  it('is read as stated, and capture without it reads the louder meter', () => {
    expect(audioLoudness({ leftLevel: 0.9, rightLevel: 0.8, loudness: 0.27 })).toBeCloseTo(0.27)
    expect(audioLoudness({ leftLevel: 0.2, rightLevel: 0.3 })).toBeCloseTo(0.3 * METER_TO_LOUDNESS)
    expect(audioLoudness({ leftLevel: 0.2, rightLevel: 0.9 })).toBe(1)
  })

  it('emits the same scales for the hardware', () => {
    const literal = (value: number) => `${Number(value.toPrecision(6))}f`
    expect(decodedLoudnessCpp()).toBe(
      `_audioLoudness = min(1.0f, max(_audioLeftLevel, _audioRightLevel) * ${literal(METER_TO_LOUDNESS * DECODED_LOUDNESS_SCALE)});`)
    expect(captureLoudnessCpp()).toBe(
      `_audioLoudness = min(1.0f, max(_audioLeftLevel, _audioRightLevel) * ${literal(METER_TO_LOUDNESS)});`)
  })
})
