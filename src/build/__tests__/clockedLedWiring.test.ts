// A clocked strip (APA102 and its family) is planned like a one-wire one, with a
// clock line beside its data line: its own shifter channel, resistor and CI pad.
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import PhysicalAssemblyDiagram from '../../components/BuildDiagram/PhysicalAssemblyDiagram'
import { diagramContentBottom, levelShifterChipBottom, levelShifterForItems } from '../../components/BuildDiagram/physicalDiagramLayout'
import { signalPresentation } from '../../components/BuildDiagram/signalPresentation'
import { generateCpp } from '../../codegen/cppGenerator'
import { libraryDefaults } from '../../state/nodeLibrary'
import { APA102_FAMILY } from '../../state/output/chipsetOptions'
import type { StudioNode } from '../../state/graphStore'
import { boardProfileById } from '../boards/boardProfiles'
import { buildBomRows, buildConnectionRows } from '../buildExports'
import { ensureBuildProfile } from '../buildProfile'
import { boardPinForUse, boardPinLabelForUse, buildHardwareManifest } from '../hardwareManifest'
import { CHIPSET_WIRE } from '../ledDrivers'
import { ledLines } from '../ledLines'
import { calculateElectricalPlan } from '../power/electricalPlan'
import { ledChipsetPlanned } from '../power/ledRail'

function node(id: string, nodeType: string, properties: Record<string, unknown> = {}): StudioNode {
  return {
    id, type: 'studioNode', position: { x: 0, y: 0 },
    data: { label: nodeType, nodeType, category: 'input', properties, inputs: [], outputs: [] },
  } as unknown as StudioNode
}

const strip = (id: string, chipset: string, dataPin: number, clockPin?: number) =>
  node(id, 'MatrixOutput', { form: 'strip', ledCount: 30, chipset, dataPin, ...(clockPin === undefined ? {} : { clockPin }) })

function planFor(nodes: StudioNode[], profileId = 'espressif-esp32-s3-devkitc-1', fqbn = 'esp32:esp32:esp32s3') {
  const exactBoard = boardProfileById(profileId)
  const manifest = buildHardwareManifest([node('board', 'Board', { profileId }), ...nodes], [], fqbn)
  const profile = ensureBuildProfile({ version: 1 })
  const plan = calculateElectricalPlan(manifest, profile, exactBoard)
  const items = manifest.primaryItems
  const connections = items.flatMap((item) => item.pins.map((pin) => ({
    id: `${item.id}:${pin.propertyKey}`, itemId: item.id, pinLabel: boardPinLabelForUse(exactBoard, pin),
    useLabel: pin.label, boardAnchorId: boardPinForUse(exactBoard, pin)?.anchorId,
  })))
  return {
    manifest, plan, items,
    rows: buildConnectionRows(items, plan, exactBoard),
    bom: buildBomRows(manifest, plan, profile, exactBoard),
    sheet: renderToStaticMarkup(createElement(PhysicalAssemblyDiagram, {
      boardProfile: exactBoard, items, plan, connections, selectedItemId: 'controller', onSelectItem: () => undefined,
      exportScope: 'complete-build',
    } as never)),
  }
}

const quantity = (bom: Array<{ item: string; quantity: string }>, name: RegExp) => bom.find((row) => name.test(row.item))?.quantity

describe('a clocked LED strip on the Build Diagram', () => {
  it('is planned for the whole APA102 family and for no other clocked chipset', () => {
    for (const chipset of APA102_FAMILY) expect(ledChipsetPlanned(chipset), chipset).toBe(true)
    for (const chipset of ['WS2801', 'HD108', 'HUB75']) expect(ledChipsetPlanned(chipset), chipset).toBe(false)
  })

  it('gives the clock its own shifter channel, resistor and CI pad', () => {
    const { manifest, plan, rows, bom, sheet } = planFor([strip('a', 'APA102', 14, 13)])
    expect(manifest.unsupportedItems).toEqual([])
    expect(plan.outputs[0]).toMatchObject({ nominalVoltage: 5, currentPerLedMa: 60 })
    expect(rows.filter((row) => row.purpose === '3.3 V LED data')).toHaveLength(1)
    expect(rows.filter((row) => row.purpose === '3.3 V LED clock')).toHaveLength(1)
    const shifterPads = rows.filter((row) => /^3\.3 V LED/.test(row.purpose)).map((row) => row.toTerminal)
    expect(new Set(shifterPads).size).toBe(2)
    expect(rows.find((row) => row.purpose === 'Series-protected LED clock')?.toTerminal).toBe('CI')
    expect(quantity(bom, /resistor$/)).toBe('2')
    expect(plan.recommendations.join('\n')).toMatch(/clock to CI/)
    for (const wire of ['data-in', 'level-shifter-input', 'conditioned-data', 'led-data', 'clock-in', 'clock-level-shifter-input', 'conditioned-clock', 'led-clock']) {
      expect(sheet, wire).toContain(`data-wire="output:a-${wire}"`)
    }
    expect(sheet).toContain('data-terminal="output:a-ci"')
    expect(sheet).toContain('data-clock-resistor-for="output:a"')
  })

  it('ties none of the channels it uses, and only those it does not', () => {
    const { rows } = planFor([strip('a', 'SK9822', 14, 13)])
    const used = rows.filter((row) => /^3\.3 V LED/.test(row.purpose)).map((row) => row.toTerminal)
    const tiedLow = rows.filter((row) => /^Tie low/.test(row.purpose)).map((row) => row.toTerminal)
    expect(tiedLow.some((pad) => used.includes(pad))).toBe(false)
    expect(rows.filter((row) => row.purpose === 'Enable level-shifter channel')).toHaveLength(2)
  })

  it('numbers channels across mixed strips and adds a second chip for the fifth line', () => {
    const { items, rows, bom, sheet } = planFor([strip('a', 'APA102', 4, 5), strip('b', 'WS2812B', 6), strip('c', 'HD107', 7, 15)])
    expect(ledLines(items.filter((item) => item.kind === 'matrix-output')).map((line) => `${line.item.sourceNodeId}:${line.kind}:${line.pad}`))
      .toEqual(['a:data:DI', 'a:clock:CI', 'b:data:DIN', 'c:data:DI', 'c:clock:CI'])
    const last = rows.filter((row) => row.purpose === '3.3 V LED clock')[1]
    expect(last.to).toMatch(/level shifter 2$/)
    expect(quantity(bom, /level shifter$/)).toBe('2')
    expect(sheet).toContain('data-wire="level-shifter-2-vcc"')
  })

  it('makes room on the sheet for a chip that only the clock lines need', () => {
    const { items } = planFor([strip('a', 'APA102', 4, 5), strip('b', 'APA102', 6, 7), strip('c', 'APA102', 15, 16)])
    const shifter = levelShifterForItems(items)!
    expect(diagramContentBottom(items)).toBeGreaterThanOrEqual(levelShifterChipBottom(shifter, 1))
  })

  it('never colours the clock wire like a data wire', () => {
    const clock = signalPresentation({ id: 'output:a:clockPin', itemId: 'output:a', pinLabel: '', useLabel: '' }).color
    for (let index = 0; index < 40; index++) {
      expect(signalPresentation({ id: `output:n${index}:dataPin`, itemId: '', pinLabel: '', useLabel: '' }).color).not.toBe(clock)
    }
  })

  it('runs both lines straight to their resistors from a 5 V-logic board', () => {
    const { rows, sheet } = planFor([strip('a', 'APA102', 11, 13)], 'arduino-uno-r3-dip', 'arduino:avr:uno')
    expect(rows.filter((row) => /^5 V LED (data|clock)$/.test(row.purpose)).map((row) => row.to))
      .toEqual([expect.stringMatching(/330 ohm data resistor$/), expect.stringMatching(/330 ohm clock resistor$/)])
    expect(sheet).toContain('data-wire="output:a-clock-in"')
    expect(sheet).not.toContain('level-shifter-1')
  })

  it('draws the clock lines of a clocked Stereo VU Meter', () => {
    const { rows, bom, sheet } = planFor([node('vu', 'StereoVuMeter', { ...libraryDefaults('StereoVuMeter'), chipset: 'APA102', leftDataPin: 4, leftClockPin: 5, rightDataPin: 6, rightClockPin: 7 })])
    expect(rows.filter((row) => row.toTerminal === 'CI')).toHaveLength(2)
    expect(rows.filter((row) => /^5 V conditioned LED/.test(row.purpose))).toHaveLength(4)
    expect(quantity(bom, /level shifter$/)).toBe('1')
    expect(sheet).toContain('data-wire="output:vu:right-conditioned-clock"')
  })

  it('leaves a one-wire strip as it was', () => {
    const { rows, bom, sheet } = planFor([strip('a', 'WS2812B', 14)])
    expect(rows.some((row) => /clock/i.test(row.purpose) || row.toTerminal === 'CI')).toBe(false)
    expect(rows.some((row) => row.toTerminal === 'DIN')).toBe(true)
    expect(quantity(bom, /^Data-line resistor$/)).toBe('1')
    expect(sheet).not.toContain('output:a-clock')
  })
})

describe('SK6822 and APA106', () => {
  it.each(['SK6822', 'APA106'])('%s is planned at 5 V, timed from FastLED and emitted as its own controller', (chipset) => {
    const { plan } = planFor([strip('a', chipset, 14)])
    expect(plan.outputs[0]).toMatchObject({ nominalVoltage: 5, currentPerLedMa: 60 })
    expect(CHIPSET_WIRE[chipset]).toEqual({ kind: 'clockless', bitNs: 1750, bitsPerLed: 24, resetUs: 0 })
    const cpp = generateCpp(
      [node('board', 'Board', { profileId: 'espressif-esp32-s3-devkitc-1' }), node('fill', 'SolidColor', {}), strip('a', chipset, 14)],
      [{ id: 'e', source: 'fill', sourceHandle: 'frame', target: 'a', targetHandle: 'frame' }] as never,
    )
    expect(cpp).toContain(`FastLED.addLeds<${chipset}, DATA_PIN, `)
  })
})
