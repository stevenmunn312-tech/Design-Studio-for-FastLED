import { describe, expect, it } from 'vitest'
import { esp32I2sPortCount } from '../../state/audio/audioSourceSwitch'
import { boardHasInternalDac, isClassicEsp32Fqbn, isEsp32S3Fqbn } from '../../state/audio/audioOutput'
import { ethernetSpiHostForFqbn } from '../../state/peripherals/ethernetModule'
import { dfPlayerUartPort } from '../../state/peripherals/dfPlayer'
import { chipCheckApplies, chipMismatch } from '../../state/upload/chipCheck'
import type { StudioNode } from '../../state/graphStore'
import { findBoardCompatibilityErrors } from '../../utils/validateGraph'
import { CONTROLLER_DRAW_MA, targetFamilyFromFqbn, type BuildTargetFamily } from '../buildProfile'
import { ledDriverFacts, selectableLedDrivers } from '../ledDrivers'
import { micSupportedForBoard } from '../pins/micPinDefaults'
import { sdSpiPinsForBoard } from '../pins/sdPinDefaults'
import { boardUarts } from '../pins/uartAssignment'

const hub75 = [{
  id: 'out', type: 'studioNode', position: { x: 0, y: 0 },
  data: { label: 'out', nodeType: 'MatrixOutput', category: 'output', properties: { form: 'hub75', width: 64, height: 64 }, inputs: [], outputs: [] },
}] as unknown as StudioNode[]

/** Core board ids of the chips with no family of their own before, from the
 *  core's boards.txt (`build.mcu`, 3.3.12). */
const CHIPS: [string, BuildTargetFamily, number][] = [
  ['esp32c2', 'esp32-c2', 1],
  ['esp32c5', 'esp32-c5', 1],
  ['XIAO_ESP32C5', 'esp32-c5', 1],
  ['waveshare_esp32_c5_zero', 'esp32-c5', 1],
  ['pandabyte_xc5', 'esp32-c5', 1],
  ['canipulator_v2', 'esp32-c5', 1],
  ['esp32c61', 'esp32-c61', 1],
  ['esp32p4', 'esp32-p4', 3],
  ['esp32p4_core_board', 'esp32-p4', 3],
  ['waveshare_p4_poe_eth', 'esp32-p4', 3],
  ['m5stack_tab5', 'esp32-p4', 3],
]

describe.each(CHIPS)('%s', (board, family, i2sPorts) => {
  // Also with the options a saved upload target can carry.
  it.each([`esp32:esp32:${board}`, `esp32:esp32:${board}:CDCOnBoot=cdc`])('is not treated as a classic ESP32 (%s)', (fqbn) => {
    expect(targetFamilyFromFqbn(fqbn)).toBe(family)
    expect(isClassicEsp32Fqbn(fqbn)).toBe(false)
    expect(isEsp32S3Fqbn(fqbn)).toBe(false)
    expect(boardHasInternalDac(fqbn)).toBe(false)
    expect(findBoardCompatibilityErrors(hub75, fqbn).join()).toMatch(/HUB75 output requires/)
    expect(esp32I2sPortCount(fqbn)).toBe(i2sPorts)
    expect(ethernetSpiHostForFqbn(fqbn)).toBeNull()
    expect(sdSpiPinsForBoard(undefined, fqbn)).toBeNull()
    expect(boardUarts(fqbn)).toEqual([1])
    expect(dfPlayerUartPort(fqbn)).toBe(1)
    expect(micSupportedForBoard(fqbn, 'sph0645lm4h-i2s-microphone')).toBe(false)
    expect(selectableLedDrivers(family, fqbn)).toEqual([])
    expect(ledDriverFacts(family, fqbn)).toMatchObject({ parallelOutputs: 1, rmt: null, spiBus: 'LEGACY' })
    expect(CONTROLLER_DRAW_MA[family]).toBe(CONTROLLER_DRAW_MA.unknown)
  })

  it('asks the bootloader only where its answer can be compared', () => {
    const fqbn = `esp32:esp32:${board}`
    // The helper reports a C61 as "ESP32-C6", so it is not asked.
    expect(chipCheckApplies(fqbn)).toBe(family !== 'esp32-c61')
    expect(chipMismatch(family === 'esp32-c61' ? 'ESP32-C6' : family.toUpperCase(), fqbn)).toBeNull()
  })
})
