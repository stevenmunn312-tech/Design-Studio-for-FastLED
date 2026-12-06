import { describe, expect, it } from 'vitest'
import { assignPartPins } from '../partPinAssignment'
import type { StudioNode } from '../../../state/graphStore'
import type { PhysicalBoardProfile } from '../../boards/boardProfiles'
import { singleButtonRow } from '../../../state/player/buttonBank'

/** A board exposing 4, 5, 6 as general purpose, with 5 off limits. */
function profile(safeGeneralPurpose: number[], reserved: number[] = []): PhysicalBoardProfile {
  return {
    label: 'Test Board',
    pinSafety: {
      safeGeneralPurpose,
      useWithCaution: {},
      boardReservedOrNotExposed: Object.fromEntries(reserved.map((pin) => [pin, 'reserved'])),
    },
  } as unknown as PhysicalBoardProfile
}

function nodeWithPin(id: string, nodeType: string, props: Record<string, unknown>): StudioNode {
  return {
    id, type: 'studioNode', position: { x: 0, y: 0 },
    data: { label: id, nodeType, category: 'input', properties: props, inputs: [], outputs: [] },
  } as unknown as StudioNode
}

// The app's default board. On the S3 analog covers GPIO1-20 (1-10 ADC1, 11-20
// ADC2, which the table warns conflicts with Wi-Fi); 21 and 33-48 are digital
// only.
const ESP32_S3 = 'esp32:esp32:esp32s3'

describe('assignPartPins', () => {
  it('takes the board profile pool in order', () => {
    const result = assignPartPins(profile([4, 5, 6]), ESP32_S3, [], [{ key: 'pin' }])
    expect(result).toEqual({ ok: true, pins: { pin: 4 } })
  })

  it('gives a multi-pin part distinct pins', () => {
    // An encoder that reused one pin three times would look assigned and be
    // unwirable.
    const result = assignPartPins(profile([4, 5, 6, 7]), ESP32_S3, [], [
      { key: 'pinA' }, { key: 'pinB' }, { key: 'pinSW' },
    ])
    expect(result).toEqual({ ok: true, pins: { pinA: 4, pinB: 5, pinSW: 6 } })
  })

  it('skips pins the graph already claims', () => {
    const nodes = [nodeWithPin('b', 'ButtonBank', { buttons: singleButtonRow(4) })]
    const result = assignPartPins(profile([4, 5, 6]), ESP32_S3, nodes, [{ key: 'pin' }])
    expect(result).toEqual({ ok: true, pins: { pin: 5 } })
  })

  it('skips pins the board reserves', () => {
    const result = assignPartPins(profile([4, 5, 6], [4, 5]), ESP32_S3, [], [{ key: 'pin' }])
    expect(result).toEqual({ ok: true, pins: { pin: 6 } })
  })

  it('refuses rather than guessing when the board is full', () => {
    const nodes = [nodeWithPin('b', 'ButtonBank', { buttons: singleButtonRow(4) })]
    const result = assignPartPins(profile([4]), 'unknown:board:xyz', nodes, [{ key: 'pin' }])
    expect(result.ok).toBe(false)
  })

  // A board that states its pads knows it is full, and says so by name along
  // with who holds each pin, so the refusal reads as a count, not a fault.
  it('names the board and the parts holding its pins when it is full', () => {
    const nodes = [
      nodeWithPin('Mode button', 'TouchButtonInput', { pin: 4 }),
      nodeWithPin('Next button', 'TouchButtonInput', { pin: 6 }),
    ]
    const result = assignPartPins(profile([4, 5, 6], [5]), ESP32_S3, nodes, [{ key: 'pin' }])
    expect(result.ok).toBe(false)
    const reason = result.ok ? '' : result.reason
    expect(reason).toMatch(/^The Test Board is full/)
    expect(reason).toMatch(/GPIO 4 by Mode button/)
    expect(reason).toMatch(/GPIO 6 by Next button/)
    // A reserved pin was never spare, so it is not reported as taken.
    expect(reason).not.toMatch(/GPIO 5/)
  })

  it('says how many pins are left when a part needs more than that', () => {
    const nodes = [nodeWithPin('Mode button', 'TouchButtonInput', { pin: 4 })]
    const result = assignPartPins(profile([4, 5]), ESP32_S3, nodes, [
      { key: 'pinA' }, { key: 'pinB' }, { key: 'pinSW' },
    ])
    expect(result).toEqual({
      ok: false,
      reason: 'The Test Board has 1 spare pin left (GPIO 5) and this part needs 3. Remove a part to free more.',
    })
  })

  it('says a board lists no analog pin rather than calling it full', () => {
    // 21 and 33 are digital only on the S3.
    const result = assignPartPins(profile([21, 33]), ESP32_S3, [], [
      { key: 'pin', capability: 'analogInput' },
    ])
    expect(result).toEqual({ ok: false, reason: 'The Test Board has no pin listed as analog-capable' })
  })

  it('keeps the general wording when the pool came from the chip table', () => {
    // No allowlist means no claim about which pads the board exposes.
    expect(assignPartPins(undefined, 'unknown:board:xyz', [], [{ key: 'pin' }]))
      .toEqual({ ok: false, reason: 'No free GPIO on this board' })
  })

  describe('analog capability', () => {
    it('picks a pin that actually has an ADC', () => {
      // 21 and 33 are digital only on the S3; 7 is ADC1. A potentiometer on a
      // pin without an ADC reads garbage and says nothing about it.
      const result = assignPartPins(profile([21, 33, 7]), ESP32_S3, [], [
        { key: 'pin', capability: 'analogInput' },
      ])
      expect(result).toEqual({ ok: true, pins: { pin: 7 } })
    })

    it('prefers ADC1 over an ADC2 pin that Wi-Fi would kill', () => {
      // 11 is ADC2 and carries the board's Wi-Fi warning; 7 is ADC1 and clean.
      // A pot on ADC2 works on the bench and stops converting in the install.
      const result = assignPartPins(profile([11, 7]), ESP32_S3, [], [
        { key: 'pin', capability: 'analogInput' },
      ])
      expect(result).toEqual({ ok: true, pins: { pin: 7 } })
    })

    it('still offers a warned pin when it is the only one', () => {
      // Refusing outright would block a board someone can legitimately wire.
      const result = assignPartPins(profile([11]), ESP32_S3, [], [
        { key: 'pin', capability: 'analogInput' },
      ])
      expect(result).toEqual({ ok: true, pins: { pin: 11 } })
    })

    it('says so when the board has no analog pin left', () => {
      const result = assignPartPins(profile([21, 33]), ESP32_S3, [], [
        { key: 'pin', capability: 'analogInput' },
      ])
      expect(result).toEqual({ ok: false, reason: 'The Test Board has no pin listed as analog-capable' })
    })

    it('assigns analog lines before digital ones so a mixed part still finds ADCs', () => {
      // Four analog electrodes and two strobes, six analog-capable pins and
      // two digital-only. Digital-first would spend four ADCs on strobes and
      // then refuse the electrodes on a board that still had four ADCs.
      const result = assignPartPins(profile([21, 33, 7, 8, 9, 10]), ESP32_S3, [], [
        { key: 'wrPin' }, { key: 'rdPin' },
        { key: 'csPin', capability: 'analogInput' },
        { key: 'dcPin', capability: 'analogInput' },
        { key: 'd0Pin', capability: 'analogInput' },
        { key: 'd1Pin', capability: 'analogInput' },
      ])
      expect(result.ok).toBe(true)
      if (!result.ok) return
      expect(new Set([result.pins.csPin, result.pins.dcPin, result.pins.d0Pin, result.pins.d1Pin]))
        .toEqual(new Set([7, 8, 9, 10]))
      expect(new Set([result.pins.wrPin, result.pins.rdPin])).toEqual(new Set([21, 33]))
    })

    it('never assumes an unlisted pin has an ADC', () => {
      // 99 is not in any table. Digital is a safe assumption on an exposed pin;
      // an ADC is not, and guessing wrong is the silent failure.
      expect(assignPartPins(profile([99]), ESP32_S3, [], [{ key: 'pin' }]))
        .toEqual({ ok: true, pins: { pin: 99 } })
      expect(assignPartPins(profile([99]), ESP32_S3, [], [{ key: 'pin', capability: 'analogInput' }]))
        .toEqual({ ok: false, reason: 'The Test Board has no pin listed as analog-capable' })
    })
  })

  it('falls back to the board GPIO table when the profile has no pool', () => {
    // A profile knows which pads are broken out; the FQBN table only knows the
    // chip. Better than nothing, and the order says which is trusted first.
    const result = assignPartPins(undefined, ESP32_S3, [], [{ key: 'pin' }])
    expect(result.ok).toBe(true)
  })

  describe('analog inputs on a classic ESP32', () => {
    const ESP32 = 'esp32:esp32:esp32'
    const classic = (safeGeneralPurpose: number[]) => ({
      label: 'Classic',
      pinSafety: { safeGeneralPurpose, useWithCaution: { 34: 'input only', 35: 'input only' }, boardReservedOrNotExposed: {} },
    } as unknown as PhysicalBoardProfile)

    it('reaches the input-only ADC1 pads once the pool is taken', () => {
      const nodes = [nodeWithPin('a', 'PotInput', { pin: 32 }), nodeWithPin('b', 'PotInput', { pin: 33 })]
      expect(assignPartPins(classic([32, 33]), ESP32, nodes, [{ key: 'pin', capability: 'analogInput' }]))
        .toEqual({ ok: true, pins: { pin: 34 } })
      // A digital role never gets an input-only pad.
      expect(assignPartPins(classic([32, 33]), ESP32, nodes, [{ key: 'pin', capability: 'digitalOutput' }]).ok).toBe(false)
    })

    it('ranks an ADC2 pad last only while the radio is on', () => {
      expect(assignPartPins(classic([25, 32]), ESP32, [], [{ key: 'pin', capability: 'analogInput' }], { wifiRadio: true }))
        .toEqual({ ok: true, pins: { pin: 32 } })
      expect(assignPartPins(classic([25, 32]), ESP32, [], [{ key: 'pin', capability: 'analogInput' }], { wifiRadio: false }))
        .toEqual({ ok: true, pins: { pin: 25 } })
    })
  })
})
