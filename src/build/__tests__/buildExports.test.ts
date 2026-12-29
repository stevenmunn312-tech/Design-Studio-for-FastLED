import { describe, expect, it } from 'vitest'
import { boardProfileById } from '../boards/boardProfiles'
import { bomCsv, buildBomRows, buildConnectionRows, connectionsCsv, rowsToCsv } from '../buildExports'
import { ensureBuildProfile } from '../buildProfile'
import { calculateElectricalPlan } from '../power/electricalPlan'
import { buildHardwareManifest } from '../hardwareManifest'
import type { StudioNode } from '../../state/graphStore'

function outputNode(extra: Record<string, unknown> = {}): StudioNode {
  return {
    id: 'out',
    type: 'studioNode',
    position: { x: 0, y: 0 },
    data: {
      label: 'LED Matrix',
      nodeType: 'MatrixOutput',
      category: 'output',
      properties: { form: 'matrix', width: 16, height: 16, chipset: 'WS2812B', dataPin: 14, ...extra },
      inputs: [],
      outputs: [],
    },
  } as unknown as StudioNode
}

function node(id: string, nodeType: string, properties: Record<string, unknown> = {}): StudioNode {
  return {
    id,
    type: 'studioNode',
    position: { x: 0, y: 0 },
    data: { label: nodeType, nodeType, category: 'input', properties, inputs: [], outputs: [] },
  } as unknown as StudioNode
}

describe('buildExports', () => {
  it('quotes CSV fields safely', () => {
    expect(rowsToCsv(['A', 'B'], [['plain', 'with, comma'], ['with "quote"', 'line\nbreak']]))
      .toBe('A,B\r\nplain,"with, comma"\r\n"with ""quote""","line\nbreak"')
  })

  it('generates matching connection and BOM rows from the manifest and plan', () => {
    const manifest = buildHardwareManifest([outputNode()], [], 'esp32:esp32:esp32s3')
    const board = boardProfileById('espressif-esp32-s3-devkitc-1')
    const profile = ensureBuildProfile({
      version: 1,
      controllerPower: { preferredPath: 'usb' },
      outputs: {
        'output:out': {
          physicalLengthMm: 2500,
          ledDensityPerMeter: 60,
          feedCableLengthMm: 500,
          manualInjectionPoints: ['0', '2500'],
        },
      },
    })
    const plan = calculateElectricalPlan(manifest, profile, board)
    const connectionRows = buildConnectionRows(manifest.primaryItems, plan, board)
    const bomRows = buildBomRows(manifest, plan, profile, board)

    expect(connectionRows).toEqual(expect.arrayContaining([
      expect.objectContaining({ fromTerminal: 'GPIO14', to: '74AHCT125 level shifter 1', toTerminal: 'A1' }),
      expect.objectContaining({ from: '74AHCT125 level shifter 1', fromTerminal: 'Y1', purpose: '5 V conditioned LED data' }),
      expect.objectContaining({ from: '5 V PSU 1 fuse-block distribution', purpose: '3.84 A protected branch' }),
      expect.objectContaining({ to: 'LED Matrix center injection @ LED 129', toTerminal: '+5V' }),
      expect.objectContaining({ purpose: 'Fused capacitor positive', toTerminal: '+' }),
    ]))
    // Each shifter chip gets its datasheet's supply bypass, listed and wired.
    expect(connectionRows).toEqual(expect.arrayContaining([
      expect.objectContaining({ from: '74AHCT125 level shifter 1', fromTerminal: 'VCC', to: '74AHCT125 level shifter 1 0.1 uF bypass capacitor' }),
      expect.objectContaining({ from: '74AHCT125 level shifter 1', fromTerminal: 'GND', to: '74AHCT125 level shifter 1 0.1 uF bypass capacitor' }),
    ]))
    expect(bomRows).toEqual(expect.arrayContaining([
      expect.objectContaining({ quantity: '1', item: 'Level-shifter 0.1 uF bypass capacitor', specification: expect.stringContaining('ceramic') }),
    ]))
    expect(bomRows).toEqual(expect.arrayContaining([
      expect.objectContaining({ item: 'LED Matrix start @ LED 1 branch fuse', status: 'calculated' }),
      expect.objectContaining({ quantity: '3', item: 'Power-output electrolytic capacitor', specification: expect.stringContaining('1000 uF, 6.3 V') }),
      expect.objectContaining({ item: 'Recommended 5 V DC power supply 1', specification: '5 V, 20 A, 100 W continuous; derived from the 15.4 A full-white load with 20% target headroom; a FastLED current limit does not reduce it', status: 'calculated' }),
      expect.objectContaining({ item: '5 V PSU 1 fuse block 1', specification: expect.stringContaining('4-circuit fixed fuse block') }),
    ]))
    expect(connectionsCsv(connectionRows)).toContain('Common ground reference')
    expect(bomCsv(bomRows)).toContain('LED Matrix center @ LED 129 branch fuse')
    expect(connectionsCsv(connectionRows, { status: 'Draft - unresolved', ruleSetVersion: 'rules-v1', safety: 'Mains wiring can kill.' }))
      .toContain('Export status,Rule set,Safety')
    expect(bomCsv(bomRows, { status: 'Draft - unresolved', ruleSetVersion: 'rules-v1', safety: 'Mains wiring can kill.' }))
      .toContain('Draft - unresolved,rules-v1,Mains wiring can kill.')
  })

  it('gives each powered part the supply wire the diagram draws', () => {
    const board = boardProfileById('espressif-esp32-s3-devkitc-1')
    const manifest = buildHardwareManifest([node('joy', 'JoystickInput', { xPin: 4, yPin: 5, swPin: 6 })], [], 'esp32:esp32:esp32s3')
    const joystick = manifest.primaryItems.find((item) => item.kind === 'joystick-input')!
    const plan = calculateElectricalPlan(manifest, ensureBuildProfile({ version: 1 }), board)
    const rows = buildConnectionRows(manifest.primaryItems, plan, board).filter((row) => row.to === joystick.title)
    expect(rows).toContainEqual(expect.objectContaining({ fromTerminal: '3V3', purpose: 'Module power' }))

    // On a 5 V-logic board the axes are read against 5 V.
    const uno = node('board', 'Board', { profileId: 'arduino-uno-r3-dip' })
    const onUno = buildHardwareManifest([uno, node('joy', 'JoystickInput', { xPin: 14, yPin: 15, swPin: 6 })], [], 'arduino:avr:uno')
    const unoBoard = boardProfileById('arduino-uno-r3-dip')
    const unoRows = buildConnectionRows(onUno.primaryItems, calculateElectricalPlan(onUno, ensureBuildProfile({ version: 1 }), unoBoard), unoBoard)
    expect(unoRows).toContainEqual(expect.objectContaining({ to: joystick.title, fromTerminal: '5V / VIN' }))
  })

  it('drives LED data from a 5 V-logic board through the resistor alone, with no level shifter', () => {
    const uno = node('board', 'Board', { profileId: 'arduino-uno-r3-dip' })
    const manifest = buildHardwareManifest([uno, outputNode({ dataPin: 6 })], [], 'arduino:avr:uno')
    const output = manifest.primaryItems.find((item) => item.kind === 'matrix-output')!
    expect(output.facts).not.toHaveProperty('levelShifterPartId')
    expect(output.facts.dataLine).toBe('5 V logic from the controller pin, no level shifter')
    const board = boardProfileById('arduino-uno-r3-dip')
    const profile = ensureBuildProfile({ version: 1 })
    const plan = calculateElectricalPlan(manifest, profile, board)
    const connectionRows = buildConnectionRows(manifest.primaryItems, plan, board)
    expect(connectionRows).toContainEqual(expect.objectContaining({ to: 'LED Matrix 330 ohm data resistor', toTerminal: 'Input', purpose: '5 V LED data' }))
    expect(connectionRows.some((row) => /level shifter/.test(`${row.from} ${row.to}`))).toBe(false)
    expect(buildBomRows(manifest, plan, profile, board).some((row) => /level shifter/.test(row.item))).toBe(false)
    expect(plan.recommendations.filter((line) => /level.shifter/.test(line) && !/no level shifter/.test(line))).toEqual([])
    expect(plan.recommendations).toContain("Use one 330 ohm series resistor for each LED data route. The controller's 5 V pins drive the LED data directly, with no level shifter.")

    // The same output on a 3.3 V board keeps its shifter.
    const esp = buildHardwareManifest([node('board', 'Board', { profileId: 'esp32-generic-devkit-38pin' }), outputNode()], [], 'esp32:esp32:esp32')
    const espOutput = esp.primaryItems.find((item) => item.kind === 'matrix-output')!
    expect(espOutput.facts.levelShifterPartId).toBe('sn74ahct125n-dip14')
    expect(espOutput.facts).not.toHaveProperty('dataLine')
  })

  it('routes each supply through a main fuse and lists the fuse and trunk', () => {
    const manifest = buildHardwareManifest([outputNode({ width: 32, height: 34 })], [], 'esp32:esp32:esp32s3')
    const board = boardProfileById('espressif-esp32-s3-devkitc-1')
    const profile = ensureBuildProfile({ version: 1 })
    const plan = calculateElectricalPlan(manifest, profile, board)
    const rows = buildConnectionRows(manifest.primaryItems, plan, board)

    expect(rows).toEqual(expect.arrayContaining([
      expect.objectContaining({ from: '5 V PSU 1', fromTerminal: '+5V', to: '5 V PSU 1 100 A main fuse', toTerminal: 'Input' }),
      expect.objectContaining({ from: '5 V PSU 1 100 A main fuse', to: '5 V PSU 1 fuse-block distribution', toTerminal: 'Positive input stud', purpose: expect.stringContaining('AWG 2') }),
    ]))
    // Nothing reaches the fuse block's positive stud except through the main fuse.
    expect(rows.some((row) => row.from === '5 V PSU 1' && row.toTerminal === 'Positive input stud')).toBe(false)
    expect(buildBomRows(manifest, plan, profile, board)).toEqual(expect.arrayContaining([
      expect.objectContaining({ item: 'PSU 1 main fuse and holder', specification: expect.stringContaining('100 A'), status: 'calculated' }),
      expect.objectContaining({ item: 'PSU 1 trunk conductors (+ and -)', specification: expect.stringContaining('AWG 2'), status: 'calculated' }),
    ]))
  })

  it('exports a configured limit without letting it size the supply', () => {
    const manifest = buildHardwareManifest([
      node('board', 'Board', { powerLimit: true, milliamps: 5000 }),
      outputNode(),
    ], [], 'esp32:esp32:esp32s3')
    const profile = ensureBuildProfile({ version: 1 })
    const board = boardProfileById('espressif-esp32-s3-devkitc-1')
    const plan = calculateElectricalPlan(manifest, profile, board)
    const connectionRows = buildConnectionRows(manifest.primaryItems, plan, board)
    const bomRows = buildBomRows(manifest, plan, profile, board)

    expect(bomRows).toEqual(expect.arrayContaining([
      expect.objectContaining({ item: 'LED Matrix', specification: expect.stringContaining('configured FastLED current limit 5 A') }),
      expect.objectContaining({ item: 'Recommended 5 V DC power supply 1', specification: expect.stringContaining('derived from the 15.4 A full-white load') }),
      expect.objectContaining({ item: 'Recommended 5 V DC power supply 1', specification: expect.stringContaining('a FastLED current limit does not reduce it') }),
    ]))
    expect(connectionRows).toEqual(expect.arrayContaining([
      expect.objectContaining({ to: 'LED Matrix', purpose: expect.stringContaining('configured FastLED current limit 5 A') }),
    ]))
  })

  it('exports the 5 V microSD power and classic ESP-32D SPI wiring', () => {
    const board = boardProfileById('esp32-devkit-v1-30pin-esp32d')
    const manifest = buildHardwareManifest([
      node('board', 'Board', { profileId: board?.id }),
      node('sd', 'SDCard', { partId: 'microsd-module-5v', sdCsPin: 5 }),
    ], [], 'esp32:esp32:esp32doit-devkit-v1')
    const rows = buildConnectionRows(manifest.primaryItems, calculateElectricalPlan(
      manifest,
      ensureBuildProfile({ version: 1 }),
      board,
    ), board)

    expect(rows).toEqual(expect.arrayContaining([
      expect.objectContaining({ fromTerminal: 'GPIO5', purpose: 'Signal' }),
      expect.objectContaining({ fromTerminal: 'GPIO18', purpose: 'Signal' }),
      expect.objectContaining({ fromTerminal: 'GPIO23', purpose: 'Signal' }),
      expect.objectContaining({ fromTerminal: 'GPIO19', purpose: 'Signal' }),
      expect.objectContaining({ fromTerminal: '5V / VIN', toTerminal: 'VCC', purpose: 'Module power' }),
      expect.objectContaining({ fromTerminal: 'GND', toTerminal: 'GND', purpose: 'Common ground reference' }),
    ]))
  })

  /*
   * A DAC-fed power amplifier has no GPIO row, so the table has to carry the
   * line-level wire itself or the part reads as unconnected. And a 12 V board
   * is powered from its own supply: a row naming the controller would tell
   * someone to put twelve volts' worth of load on a 5 V pin.
   */
  it('exports the DAC-to-power-amplifier line and a separate 12 V supply', () => {
    const board = boardProfileById('espressif-esp32-s3-devkitc-1')
    const manifest = buildHardwareManifest([
      node('board', 'Board', { profileId: board?.id }),
      node('dac', 'Amplifier', { model: 'pcm5102a-i2s-dac', i2sBclk: 15, i2sLrc: 16, i2sDout: 17 }),
      node('power', 'PowerAmplifier', { partId: 'dx-0809-stereo-amplifier' }),
    ], [], 'esp32:esp32:esp32s3')
    const rows = buildConnectionRows(manifest.primaryItems, calculateElectricalPlan(
      manifest,
      ensureBuildProfile({ version: 1 }),
      board,
    ), board)
    const amp = rows.filter((row) => row.to === 'DX-0809 stereo power amplifier')

    expect(amp).toEqual(expect.arrayContaining([
      expect.objectContaining({ from: 'Amplifier 12 V supply', toTerminal: '+12V' }),
      expect.objectContaining({ from: 'PCM5102A I2S stereo DAC module', purpose: 'Line-level audio' }),
      expect.objectContaining({ fromTerminal: 'GND', purpose: 'Common ground reference' }),
    ]))
    expect(amp.some((row) => row.fromTerminal === '5V / VIN')).toBe(false)
    expect(amp.some((row) => row.purpose === 'Signal')).toBe(false)
  })

  it('bridges the right board of a MAX98357A stereo pair to the left', () => {
    const board = boardProfileById('espressif-esp32-s3-devkitc-1')
    const manifest = buildHardwareManifest([
      node('board', 'Board', { profileId: board?.id }),
      node('amp', 'Amplifier', { model: 'max98357a-stereo-pair', i2sBclk: 15, i2sLrc: 16, i2sDout: 17 }),
    ], [], 'esp32:esp32:esp32s3')
    const rows = buildConnectionRows(manifest.primaryItems, calculateElectricalPlan(
      manifest,
      ensureBuildProfile({ version: 1 }),
      board,
    ), board)
    const bridges = rows.filter((row) => row.purpose === 'Right board shares this line')
    expect(bridges.map((row) => `${row.fromTerminal}>${row.toTerminal}`))
      .toEqual(['L:LRC>R:LRC', 'L:BCLK>R:BCLK', 'L:DIN>R:DIN', 'L:GND>R:GND', 'L:VIN>R:VIN'])
    // The channel-select pins stay each board's own.
    expect(bridges.some((row) => row.fromTerminal.includes('SD'))).toBe(false)
  })

  it('exports the PCM1802 signal, 5 V, and common-ground wiring', () => {
    const board = boardProfileById('espressif-esp32-s3-devkitc-1')
    const manifest = buildHardwareManifest([
      node('board', 'Board', { profileId: board?.id }),
      node('line', 'LineInput', {
        partId: 'pcm1802-line-in-adc',
        i2sMclk: 15,
        i2sBclk: 16,
        i2sLrclk: 17,
        i2sDout: 18,
      }),
    ], [], 'esp32:esp32:esp32s3')
    const rows = buildConnectionRows(manifest.primaryItems, calculateElectricalPlan(
      manifest,
      ensureBuildProfile({ version: 1 }),
      board,
    ), board)

    expect(rows.filter((row) => row.purpose === 'Signal')).toHaveLength(4)
    expect(rows).toEqual(expect.arrayContaining([
      expect.objectContaining({ fromTerminal: '5V / VIN', toTerminal: '5V', purpose: 'Module power' }),
      expect.objectContaining({ fromTerminal: 'GND', toTerminal: 'GND', purpose: 'Common ground reference' }),
    ]))
  })

  it('counts one button per Button Bank row in the parts list', () => {
    // One node, three switches to buy: the list once said one.
    const bank = node('bank', 'ButtonBank', {
      buttons: [
        { id: 'next', label: 'Next', pin: 4 },
        { id: 'prev', label: 'Previous', pin: 5 },
        { id: 'play', label: 'Play', pin: 6 },
      ],
    })
    const manifest = buildHardwareManifest([outputNode(), bank], [], 'esp32:esp32:esp32s3')
    const board = boardProfileById('espressif-esp32-s3-devkitc-1')
    const profile = ensureBuildProfile({ version: 1, controllerPower: { preferredPath: 'usb' }, outputs: {} })
    const plan = calculateElectricalPlan(manifest, profile, board)
    const item = manifest.primaryItems.find((entry) => entry.sourceNodeId === 'bank')!
    const row = buildBomRows(manifest, plan, profile, board).find((entry) => entry.item === item.title)
    expect(row?.quantity).toBe('3')
    // Everything else is still one part per item.
    expect(buildBomRows(manifest, plan, profile, board).find((entry) => entry.item === 'LED Matrix')?.quantity).toBe('1')
  })

  describe('an LED output split across data pins', () => {
    // Each lane is its own run from its own pin, so it takes its own data
    // resistor and its own level-shifter channel, exactly as a separate output does.
    function laneExports(lanes: number, lanePins: number[], height: number) {
      const manifest = buildHardwareManifest([outputNode({ height, dataPin: 4, dataLanes: lanes, lanePins })], [], 'esp32:esp32:esp32s3')
      const board = boardProfileById('espressif-esp32-s3-devkitc-1')
      const profile = ensureBuildProfile({ version: 1, controllerPower: { preferredPath: 'usb' }, outputs: {} })
      const plan = calculateElectricalPlan(manifest, profile, board)
      return {
        connections: buildConnectionRows(manifest.primaryItems, plan, board),
        bom: buildBomRows(manifest, plan, profile, board),
      }
    }
    const resistorInputs = (rows: ReturnType<typeof buildConnectionRows>) => rows
      .filter((row) => /330 ohm data resistor$/.test(row.to) && row.toTerminal === 'Input')
    const shifterInputs = (rows: ReturnType<typeof buildConnectionRows>) => rows
      .filter((row) => /level shifter \d+$/.test(row.to) && row.purpose === '3.3 V LED data')

    it('gives four lanes four resistors and the four channels of one chip', () => {
      const { connections, bom } = laneExports(4, [5, 6, 7], 16)
      expect(resistorInputs(connections).map((row) => row.to)).toEqual([1, 2, 3, 4].map((lane) => `LED Matrix · lane ${lane} of 4 330 ohm data resistor`))
      expect(shifterInputs(connections).map((row) => `${row.fromTerminal} > ${row.to} ${row.toTerminal}`)).toEqual([
        'GPIO4 > 74AHCT125 level shifter 1 A1',
        'GPIO5 > 74AHCT125 level shifter 1 A2',
        'GPIO6 > 74AHCT125 level shifter 1 A3',
        'GPIO7 > 74AHCT125 level shifter 1 A4',
      ])
      expect(connections.some((row) => row.to.includes('level shifter 2'))).toBe(false)
      expect(bom).toContainEqual(expect.objectContaining({ quantity: '4', item: 'Data-line resistor' }))
      expect(bom).toContainEqual(expect.objectContaining({ quantity: '1', item: '74AHCT125 level shifter' }))
      expect(bom).toContainEqual(expect.objectContaining({ quantity: '1', item: 'Level-shifter 0.1 uF bypass capacitor' }))
    })

    it('opens a second chip, with its own bypass capacitor, for a fifth lane', () => {
      const { connections, bom } = laneExports(5, [5, 6, 7, 15], 20)
      expect(resistorInputs(connections)).toHaveLength(5)
      expect(shifterInputs(connections).map((row) => `${row.to} ${row.toTerminal}`)).toEqual([
        '74AHCT125 level shifter 1 A1',
        '74AHCT125 level shifter 1 A2',
        '74AHCT125 level shifter 1 A3',
        '74AHCT125 level shifter 1 A4',
        '74AHCT125 level shifter 2 A1',
      ])
      for (const chip of [1, 2]) {
        expect(connections).toContainEqual(expect.objectContaining({ from: `74AHCT125 level shifter ${chip}`, fromTerminal: 'VCC', to: `74AHCT125 level shifter ${chip} 0.1 uF bypass capacitor` }))
        expect(connections).toContainEqual(expect.objectContaining({ from: `74AHCT125 level shifter ${chip}`, fromTerminal: 'GND', to: `74AHCT125 level shifter ${chip} 0.1 uF bypass capacitor` }))
      }
      expect(bom).toContainEqual(expect.objectContaining({ quantity: '5', item: 'Data-line resistor' }))
      expect(bom).toContainEqual(expect.objectContaining({ quantity: '2', item: '74AHCT125 level shifter' }))
      expect(bom).toContainEqual(expect.objectContaining({ quantity: '2', item: 'Level-shifter 0.1 uF bypass capacitor' }))
    })

    it('keeps an unsplit output on one resistor and one channel', () => {
      const { connections, bom } = laneExports(1, [], 16)
      expect(resistorInputs(connections).map((row) => row.to)).toEqual(['LED Matrix 330 ohm data resistor'])
      expect(shifterInputs(connections)).toHaveLength(1)
      expect(bom).toContainEqual(expect.objectContaining({ quantity: '1', item: 'Data-line resistor' }))
    })
  })
})
