// How a music-sync show gets its sound out.
//
// Derived from the parts on the bench rather than asked as a question. Adding a
// MAX98357A *is* the statement "this build uses I2S" — asking again afterwards
// invites the two answers to disagree, and the app would have no way to tell
// which one described the hardware in front of the user.
//
// The setting it replaces lived on the SD Card node, alongside a volume, which
// conflated where the music is stored with how it comes out. That is the same
// conflation the Amplifier split already corrected once for the I2S pins.

import type { StudioNode } from '../graphStore'
import { targetFamilyFromFqbn } from '../../build/buildProfile'
import { resolvePartIdentity } from '../../build/parts/partOptions'
import { dfPlayerAudioOutput } from '../peripherals/dfPlayer'

export type AudioOutputMode = 'i2s' | 'internalDac'

/** An original (classic) ESP32 target, as opposed to the S2/S3/C3/C6/H2. */
export function isClassicEsp32Fqbn(fqbn: string): boolean {
  if (!fqbn.startsWith('esp32:esp32:')) return false
  // Board ids do not all spell their chip the same way (`nano_nora`,
  // `lolin_s2_mini`), so ask the shared family lookup about the id alone,
  // without any board options. It has no P4 family, so that is ruled out here.
  const board = fqbn.split(':').slice(0, 3).join(':')
  return targetFamilyFromFqbn(board) === 'esp32' && !/esp32p4/i.test(board)
}

/** An ESP32-S3 target, whatever its board id spells (`nano_nora` is one). */
export function isEsp32S3Fqbn(fqbn: string): boolean {
  if (!fqbn.startsWith('esp32:esp32:')) return false
  return targetFamilyFromFqbn(fqbn.split(':').slice(0, 3).join(':')) === 'esp32-s3'
}

/** Targets supported by Studio's internal-DAC audio playback implementation.
 * Other boards can have hardware DACs without supporting that decoder path. */
export function boardHasInternalDac(fqbn: string): boolean {
  return fqbn.startsWith('esp32:esp32:esp32') && isClassicEsp32Fqbn(fqbn)
}

/**
 * The stage on the board's own pins: an I2S amplifier or DAC.
 *
 * An output chain has two roles, and each is its own node type so a bench can
 * hold both: this one takes I2S from the board, and a `PowerAmplifier` takes
 * line level and drives the speakers. Resolving "the amplifier" as the first
 * Amplifier node found was only correct while a bench could hold one audio
 * part — a PCM5102A feeding a DX-0809 is two, and which of them decides how the
 * board makes its sound is a question about role, not array order.
 */
export function i2sAudioStage(nodes: readonly StudioNode[]): StudioNode | undefined {
  return nodes.find((node) => node.data.nodeType === 'Amplifier')
}

/** The analog power amplifier driving the speakers, if there is one. */
export function powerAmplifierStage(nodes: readonly StudioNode[]): StudioNode | undefined {
  return nodes.find((node) => node.data.nodeType === 'PowerAmplifier')
}

/** A self-contained UART player whose analog output can feed the power stage. */
export function dfPlayerStage(nodes: readonly StudioNode[]): StudioNode | undefined {
  return nodes.find((node) => node.data.nodeType === 'DFPlayerOutput')
}

/** Source physically wired into a power amplifier, before compatibility is judged. */
export function powerAmplifierSource(nodes: readonly StudioNode[]): StudioNode | undefined {
  return i2sAudioStage(nodes) ?? dfPlayerStage(nodes)
}

// "Is there anything that makes a sound" is asked by the build-mode resolver
// too, which is kept free of imports, so the answer lives there.
export { hasAudioOutputStage } from '../upload/buildMode'

/**
 * The part whose software volume the decoder applies: the stage the board
 * drives, the I2S amplifier or DAC. A power amplifier after a DAC has only
 * the analog knob on its board, and one with no DAC is refused.
 */
export function audioVolumeStage(nodes: readonly StudioNode[]): StudioNode | undefined {
  return i2sAudioStage(nodes)
}

/**
 * What feeds the power amplifier its line level.
 *
 * - `dac`: an I2S DAC's line out — the chain the plan calls Option B.
 * - `internalDac`: nothing else is on the bench, so the classic ESP32's own
 *   DAC on GPIO25/26, which only that board has.
 * - `speakerAmp`: the I2S stage is a speaker amplifier. Its bridge-tied output
 *   is not line level and neither leg is ground, so this is a bench that
 *   cannot be wired, not a third way to feed one.
 */
export type PowerAmplifierFeed = 'dac' | 'dfPlayer' | 'internalDac' | 'speakerAmp'

export function powerAmplifierFeed(nodes: readonly StudioNode[]): PowerAmplifierFeed | null {
  if (!powerAmplifierStage(nodes)) return null
  const stage = powerAmplifierSource(nodes)
  if (!stage) return 'internalDac'
  if (stage.data.nodeType === 'DFPlayerOutput') {
    return dfPlayerAudioOutput((stage.data.properties as Record<string, unknown>).audioOutput) === 'Line Out'
      ? 'dfPlayer'
      : 'speakerAmp'
  }
  const identity = resolvePartIdentity('Amplifier', stage.data.properties as Record<string, unknown>)
  // Read from the part's own `i2sAudio` block. A part this version does not have
  // has no entry, so it resolves as a speaker amplifier (a bench that cannot be
  // wired) rather than borrowing a DAC's line out.
  return identity?.entry?.i2sAudio?.output === 'line' ? 'dac' : 'speakerAmp'
}

/**
 * The output this graph will actually use.
 *
 * `internalDac` is what the parts call for, not a path that plays: the pinned
 * ESP32-audioI2S (3.0.12, IDF 5) cannot drive the internal DAC, so validation
 * refuses a player build that resolves here (`powerAmplifierFeedIssues`, and a
 * player with no audio stage at all).
 *
 * An I2S stage means I2S — a DAC feeding a power amplifier included, because
 * the thing on the board's pins is still the DAC. A power amplifier with no I2S
 * stage means the opposite: it cannot decode I2S at all, so the sound has to
 * arrive as line level from the board's own DAC. Letting "there is an
 * amplifier" stand in for "this build uses I2S" would generate an I2S sketch
 * for a part physically unable to accept one, and produce silence with
 * nothing to explain it.
 *
 * With nothing on the bench, a classic ESP32 still falls back to its built-in
 * DAC, because that is the only way that board makes a sound unaided.
 */
export function audioOutputMode(nodes: StudioNode[], fqbn = ''): AudioOutputMode {
  if (i2sAudioStage(nodes)) return 'i2s'
  if (powerAmplifierStage(nodes)) return 'internalDac'
  return boardHasInternalDac(fqbn) ? 'internalDac' : 'i2s'
}

