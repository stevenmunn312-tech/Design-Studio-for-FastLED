import { describe, expect, it } from 'vitest'
import { buildHardwareManifest } from '../../../build/hardwareManifest'
import { generateCpp } from '../../../codegen/cppGenerator'
import {
  modulePadGeometry, peripheralGroundPadIndex, peripheralPadLabel, peripheralPowerNet, peripheralPowerPadIndex,
  peripheralSignalPadIndex,
} from '../../../components/BuildDiagram/physicalDiagramLayout'
import { fixturePinRequests, modulePinKeys } from '../../../components/Hardware/hardwarePartCatalog'
import type { StudioEdge, StudioNode } from '../../graphStore'
import { evaluateGraphFull } from '../../graphEvaluator'
import { gpioRequirementForProperty, isPropertyEnabled, libraryDefaults, NODE_LIBRARY, propertyLabel } from '../../nodeLibrary'
import { partById, partPinLabelForProperty } from '../../../build/parts/partCatalogue'
import { boardLogicVolts, boardProfileById, fqbnHasFiveVoltLogic } from '../../../build/boards/boardProfiles'
import { partDerivedInputs, partDerivedOutputs } from '../../../build/parts/partPorts'
import { collectPinUses } from '../../../build/hardwareManifest'
import { planProtectedSwitches, protectedSwitchFacts } from '../../../build/power/protectedSwitchPlan'
import { findDeployBlockingErrors, findPinConflicts, protectedSwitchValidationIssues } from '../../../utils/validateGraph'
import {
  powerSwitchActiveHigh, powerSwitchInputs, powerSwitchOutputs, powerSwitchPinKeys,
  powerSwitchPwmHz, protectedSwitchCodeRange, protectedSwitchLimit, protectedSwitchLimitAt, protectedSwitchLimitBoundsA,
  protectedSwitchLimitCode, protectedSwitchPowerOnLimit, protectedSwitchPreview, protectedSwitchSpec,
} from '../powerSwitch'
import { FIRST_BUTTON_HANDLE, buttonPressKey, singleButtonRow } from '../../player/buttonBank'
import { useHardwareInputStore } from '../hardwareInputStore'

const EFUSE = 'mikroe-efuse-5-click'
const LR7843 = 'lr7843-mosfet-module'
const ESP32 = 'esp32:esp32:esp32'

function node(id: string, nodeType: string, properties: Record<string, unknown> = {}): StudioNode {
  const definition = NODE_LIBRARY.find((entry) => entry.type === nodeType)!
  const merged = { ...libraryDefaults(nodeType), ...properties }
  return {
    id,
    type: 'studioNode',
    position: { x: 0, y: 0 },
    data: {
      label: definition.label,
      nodeType,
      category: definition.category,
      properties: merged,
      inputs: partDerivedInputs(nodeType, merged.partId, merged) ?? definition.inputs,
      outputs: partDerivedOutputs(nodeType, merged.partId) ?? definition.outputs,
    },
  } as StudioNode
}

function edge(id: string, source: string, sourceHandle: string, target: string, targetHandle: string): StudioEdge {
  return { id, source, sourceHandle, target, targetHandle } as StudioEdge
}

const efuse = (properties: Record<string, unknown> = {}) =>
  node('fuse', 'PowerSwitchOutput', { partId: EFUSE, signalPin: 25, faultPin: 34, powerGoodPin: 35, sdaPin: 21, sclPin: 22, ...properties })

/** A whole normal sketch: a button switching the eFuse, its Fault blacking out the LED output. */
function sketchGraph(wireFault = true, wirePowerGood = false, extra: StudioNode[] = []) {
  const nodes = [
    node('btn', 'ButtonBank', { buttons: singleButtonRow(12) }),
    efuse(),
    node('not', 'Not'),
    node('fill', 'SolidColor', { r: 255, g: 120, b: 20 }),
    node('out', 'MatrixOutput', { form: 'string', ledCount: 30, dataPin: 5 }),
    ...extra,
  ]
  const edges = [
    edge('on', 'btn', FIRST_BUTTON_HANDLE, 'fuse', 'on'),
    edge('frame', 'fill', 'frame', 'out', 'frame'),
    ...(wireFault ? [edge('fault', 'fuse', 'fault', 'not', 'x'), edge('blank', 'not', 'result', 'out', 'enabled')] : []),
    ...(wirePowerGood ? [edge('pg', 'fuse', 'powerGood', 'out', 'enabled')] : []),
  ]
  return { nodes, edges }
}

describe('the eFuse 5 Click in the catalogue', () => {
  it('is a one-channel, active-high, undimmed protected switch with its datasheet limits', () => {
    const entry = partById(EFUSE)
    expect(entry?.dimensionsMm).toEqual({ width: 25.4, height: 57.15 })
    expect(entry?.mosfet?.channels).toBe(1)
    expect(entry?.mosfet?.channelInputLabels).toEqual(['EN'])
    expect(entry?.mosfet?.loadTerminals).toEqual(['VIN', 'GND', 'GND', 'VOUT'])
    expect(powerSwitchActiveHigh(EFUSE)).toBe(true)
    expect(powerSwitchPwmHz(EFUSE)).toBeNull()
    const spec = protectedSwitchSpec(EFUSE)!
    expect(spec).toMatchObject({ device: 'TPS16530', side: 'high', loadSupplyMinV: 4.5, loadSupplyMaxV: 58, logicVolts: 3.3, faultActiveLow: true })
    expect(spec.currentLimit).toMatchObject({ rheostat: 'AD5171', i2cAddress: 0x2C, endToEndOhms: 50000, maxCode: 63, powerOnCode: 32 })
    expect(protectedSwitchSpec(LR7843)).toBeNull()
  })

  it('prints its lines where the header has them', () => {
    expect(partPinLabelForProperty(EFUSE, 'signalPin')).toBe('EN')
    expect(partPinLabelForProperty(EFUSE, 'faultPin')).toBe('FLT')
    expect(partPinLabelForProperty(EFUSE, 'powerGoodPin')).toBe('PGD')
    expect(partPinLabelForProperty(EFUSE, 'sdaPin')).toBe('SDA')
    expect(partPinLabelForProperty(EFUSE, 'sclPin')).toBe('SCL')
    expect(propertyLabel('PowerSwitchOutput', 'signalPin', { partId: EFUSE })).toBe('EN')
  })
})

describe('the current limit', () => {
  const spec = protectedSwitchSpec(EFUSE)!

  it('keeps every code whose tolerance band stays inside the chip\'s 4-30 kΩ', () => {
    // 4 kΩ at -30%: code 8; 30 kΩ at +30%: code 29 (AD5171 50 kΩ, 63 steps, 60 Ω wiper).
    expect(protectedSwitchCodeRange(spec)).toEqual({ minCode: 8, maxCode: 29 })
    const top = protectedSwitchLimitAt(spec, 8)
    expect(top.highA).toBeLessThanOrEqual(spec.currentLimit.maxAmps * (1 + spec.currentLimit.accuracyFraction))
    expect(top.nominalA).toBeCloseTo(18 / 6.40921, 3)
    expect(protectedSwitchLimitBoundsA(EFUSE)).toEqual({ min: 0.8, max: 2.8 })
  })

  it('rounds a request down to the nearest step, never above it, and holds it in range', () => {
    expect(protectedSwitchLimitCode(spec, 1)).toBe(23)
    expect(protectedSwitchLimitAt(spec, 23).nominalA).toBeLessThanOrEqual(1)
    for (const amps of [0.85, 1.3, 1.9, 2.4, 2.75]) {
      expect(protectedSwitchLimitAt(spec, protectedSwitchLimitCode(spec, amps)).nominalA).toBeLessThanOrEqual(amps + 1e-9)
    }
    expect(protectedSwitchLimitCode(spec, 10)).toBe(8)
    expect(protectedSwitchLimitCode(spec, 0.1)).toBe(29)
    expect(protectedSwitchLimitCode(spec, 'nonsense')).toBe(23)
  })

  it('reports the band a set limit can trip in, wider than the nominal figure on both sides', () => {
    const limit = protectedSwitchLimit({ partId: EFUSE, currentLimitA: 2 })!
    expect(limit.lowA).toBeLessThan(limit.nominalA)
    expect(limit.highA).toBeGreaterThan(limit.nominalA)
    expect(protectedSwitchLimit({ partId: LR7843, currentLimitA: 2 })).toBeNull()
  })

  it('fails towards less current when the sketch never writes the rheostat', () => {
    const powerOn = protectedSwitchPowerOnLimit(spec)
    const { maxCode } = protectedSwitchCodeRange(spec)
    expect(powerOn.nominalA).toBeLessThan(protectedSwitchLimitAt(spec, maxCode).nominalA)
  })
})

describe('the node', () => {
  it('has On alone for an input and Fault and Power Good for outputs', () => {
    expect(powerSwitchInputs(EFUSE).map((port) => port.id)).toEqual(['on'])
    expect(powerSwitchOutputs(EFUSE).map((port) => [port.id, port.dataType])).toEqual([['fault', 'bool'], ['powerGood', 'bool']])
    expect(partDerivedOutputs('PowerSwitchOutput', EFUSE)?.map((port) => port.id)).toEqual(['fault', 'powerGood'])
    // A bare MOSFET board keeps its ports exactly.
    expect(powerSwitchInputs(LR7843).map((port) => port.id)).toEqual(['on', 'level'])
    expect(partDerivedOutputs('PowerSwitchOutput', LR7843)).toEqual([])
  })

  it('shows the protected settings only on a protected switch, and no Level there', () => {
    for (const key of ['faultPin', 'powerGoodPin', 'sdaPin', 'sclPin', 'currentLimitA', 'loadCurrentA', 'loadVoltage']) {
      expect(isPropertyEnabled('PowerSwitchOutput', key, { partId: EFUSE }), key).toBe(true)
      expect(isPropertyEnabled('PowerSwitchOutput', key, { partId: LR7843 }), key).toBe(false)
    }
    expect(isPropertyEnabled('PowerSwitchOutput', 'level', { partId: EFUSE })).toBe(false)
    expect(isPropertyEnabled('PowerSwitchOutput', 'loadType', { partId: EFUSE })).toBe(false)
    expect(isPropertyEnabled('PowerSwitchOutput', 'level', { partId: LR7843 })).toBe(true)
  })

  it('claims EN as an output and FLT and PGD as inputs without pull-ups, and joins the I2C bus', () => {
    expect(powerSwitchPinKeys(EFUSE)).toEqual(['signalPin', 'faultPin', 'powerGoodPin'])
    expect(modulePinKeys('PowerSwitchOutput', EFUSE)).toEqual(['signalPin', 'faultPin', 'powerGoodPin'])
    expect(fixturePinRequests('PowerSwitchOutput', EFUSE)).toEqual([
      { key: 'signalPin', capability: 'digitalOutput' },
      { key: 'faultPin', capability: 'digitalInput' },
      { key: 'powerGoodPin', capability: 'digitalInput' },
    ])
    expect(gpioRequirementForProperty('PowerSwitchOutput', 'faultPin', { partId: EFUSE })).toEqual({ capability: 'digitalInput', pullup: false })
    expect(gpioRequirementForProperty('PowerSwitchOutput', 'sdaPin', { partId: EFUSE })).toBeNull()
    const uses = collectPinUses([efuse()])
    expect(uses.map((use) => use.propertyKey).sort()).toEqual(['faultPin', 'powerGoodPin', 'sclPin', 'sdaPin', 'signalPin'])
    expect(collectPinUses([node('sw', 'PowerSwitchOutput', { partId: LR7843, signalPin: 25 })]).map((use) => use.propertyKey)).toEqual(['signalPin'])
  })

  it('refuses a second board on the same bus: the rheostat address is fixed', () => {
    const two = [efuse(), node('fuse2', 'PowerSwitchOutput', { partId: EFUSE, signalPin: 26, faultPin: 32, powerGoodPin: 33 })]
    expect(findPinConflicts(two, [], ESP32).some((message) => /0x2C/i.test(message))).toBe(true)
    expect(findPinConflicts([efuse()], [], ESP32)).toEqual([])
  })
})

describe('preview and firmware', () => {
  it('previews Power Good from the gate and never a fault', () => {
    expect(protectedSwitchPreview(true)).toEqual({ fault: false, powerGood: true })
    const { nodes, edges } = sketchGraph(true, true)
    expect(evaluateGraphFull(nodes, edges, 0).outputs.get('fuse')).toMatchObject({ load: 0, fault: false, powerGood: false })
    useHardwareInputStore.getState().setButton(buttonPressKey('btn'), true)
    const on = evaluateGraphFull(nodes, edges, 0).outputs.get('fuse')
    useHardwareInputStore.getState().setButton(buttonPressKey('btn'), false)
    expect(on).toMatchObject({ load: 1, fault: false, powerGood: true })
  })

  it('writes the limit in setup, latches EN low, and reads only the flags a wire takes', () => {
    const { nodes, edges } = sketchGraph(true, false)
    const cpp = generateCpp(nodes, edges)
    expect(cpp).toContain('#include <Wire.h>')
    expect(cpp).toMatch(/Wire\.begin\(/)
    expect(cpp).toContain('static void flsEfuseLimit(uint8_t addr, uint8_t code)')
    expect(cpp).toContain('Wire.write((uint8_t)0x00);')
    expect(cpp).not.toMatch(/Wire\.write\(\(uint8_t\)0x80\)/)
    expect(cpp).toContain('flsEfuseLimit(0x2C, 23);')
    expect(cpp.indexOf('Wire.begin(')).toBeLessThan(cpp.indexOf('flsEfuseLimit(0x2C, 23);'))
    expect(cpp).toContain('digitalWrite(25, LOW);')
    expect(cpp).toMatch(/digitalWrite\(25, n_btn_\w+ \? HIGH : LOW\);/)
    expect(cpp).toContain('bool n_fuse_fault = digitalRead(34) == LOW;')
    expect(cpp).toContain('pinMode(34, INPUT);')
    // Power Good is not wired, so the sketch neither configures nor reads PGD.
    expect(cpp).not.toContain('n_fuse_powerGood')
    expect(cpp).not.toContain('pinMode(35')
    // No dimming on an eFuse.
    expect(cpp).not.toContain('flsPwmWrite')
  })

  it('carries no eFuse code in a sketch without one', () => {
    const cpp = generateCpp([
      node('sw', 'PowerSwitchOutput', { partId: LR7843, signalPin: 25 }),
      node('fill', 'SolidColor'),
      node('out', 'MatrixOutput', { form: 'string', ledCount: 30, dataPin: 5 }),
    ], [edge('frame', 'fill', 'frame', 'out', 'frame')])
    expect(cpp).not.toContain('flsEfuseLimit')
    expect(cpp).not.toContain('#include <Wire.h>')
  })

  it('reads Power Good when a wire takes it', () => {
    const { nodes, edges } = sketchGraph(false, true)
    const cpp = generateCpp(nodes, edges)
    expect(cpp).toContain('bool n_fuse_powerGood = digitalRead(35) == HIGH;')
    expect(cpp).not.toContain('n_fuse_fault')
  })
})

describe('the Build Diagram', () => {
  const item = () => buildHardwareManifest([efuse()], [], ESP32).items.find((entry) => entry.kind === 'power-switch-output')!

  it('draws every wire on a measured pad and powers the board from 3V3', () => {
    const manifestItem = item()
    expect(manifestItem.supported).toBe(true)
    const pads = manifestItem.pins.map((_, index) => peripheralPadLabel(manifestItem, peripheralSignalPadIndex(manifestItem, index)))
    expect(pads.sort()).toEqual(['EN', 'FLT', 'PGD', 'SCL', 'SDA'])
    expect(peripheralPadLabel(manifestItem, peripheralPowerPadIndex(manifestItem)!)).toBe('3V3')
    expect(peripheralPowerNet(manifestItem)).toBe('v3v3')
    expect(peripheralPadLabel(manifestItem, peripheralGroundPadIndex(manifestItem))).toBe('GND')
    expect(modulePadGeometry(EFUSE)?.length).toBe(16)
  })

  it('states the limit band and the stated load for the plan', () => {
    const facts = item().facts
    expect(facts.currentLimit).toMatch(/^1\.0 A set; trips between /)
    expect(facts.currentLimitCode).toBe(23)
    expect(facts.loadSupplyMinV).toBe(4.5)
    expect(facts.loadSupplyMaxV).toBe(58)
  })
})

describe('the electrical plan and Graph Health', () => {
  const manifestFor = (properties: Record<string, unknown>) => buildHardwareManifest([efuse(properties)], [], ESP32)

  it('asks for the load, then checks it against the band the limit trips in', () => {
    expect(planProtectedSwitches(manifestFor({ loadCurrentA: 0 })).warnings.map((issue) => issue.id)).toEqual(['power-switch-output:fuse:protected-switch-load'])
    const limit = protectedSwitchLimit({ partId: EFUSE, currentLimitA: 2 })!
    const near = planProtectedSwitches(manifestFor({ currentLimitA: 2, loadCurrentA: Math.ceil((limit.lowA + 0.05) * 10) / 10 }))
    expect(near.warnings.map((issue) => issue.id)).toEqual(['power-switch-output:fuse:protected-switch-near-limit'])
    const over = planProtectedSwitches(manifestFor({ currentLimitA: 2, loadCurrentA: 4.9 }))
    expect(over.blockers.map((issue) => issue.id)).toEqual(['power-switch-output:fuse:protected-switch-over-limit'])
    const fine = planProtectedSwitches(manifestFor({ currentLimitA: 2, loadCurrentA: 1 }))
    expect([...fine.blockers, ...fine.warnings]).toEqual([])
    expect(fine.recommendations[0]).toMatch(/size the wires from VIN to the load for/)
  })

  it('blocks a rail outside VIN\'s range in the plan and in Graph Health', () => {
    expect(planProtectedSwitches(manifestFor({ loadVoltage: 60 })).blockers.map((issue) => issue.id)).toContain('power-switch-output:fuse:protected-switch-voltage')
    const { nodes, edges } = sketchGraph()
    nodes[1] = efuse({ loadVoltage: 3.3 })
    const issues = protectedSwitchValidationIssues(nodes, edges, ESP32)
    expect(issues.find((issue) => issue.id === 'fuse-protected-switch-voltage')?.severity).toBe('error')
    expect(findDeployBlockingErrors(nodes, edges, ESP32).some((message) => message.includes('cannot switch a 3.3 V rail'))).toBe(true)
  })

  it('refuses a 5 V board and reports missing lines and an unwired On', () => {
    expect(fqbnHasFiveVoltLogic('arduino:avr:uno')).toBe(true)
    expect(fqbnHasFiveVoltLogic(ESP32)).toBe(false)
    // The same rule decides a board's logic rail, from its profile or its FQBN.
    expect(boardLogicVolts(boardProfileById('arduino-uno-r4-minima'))).toBe(5)
    expect(boardLogicVolts(boardProfileById('arduino-uno-r3-dip'))).toBe(5)
    expect(boardLogicVolts(boardProfileById('esp32-generic-devkit-38pin'))).toBe(3.3)
    expect(boardLogicVolts(undefined, 'arduino:megaavr:nona4809')).toBe(5)
    expect(boardLogicVolts(undefined, ESP32)).toBe(3.3)
    const { nodes, edges } = sketchGraph()
    expect(protectedSwitchValidationIssues(nodes, edges, 'arduino:avr:uno').map((issue) => issue.id)).toContain('fuse-protected-switch-logic')
    nodes[1] = efuse({ faultPin: '' })
    const ids = protectedSwitchValidationIssues(nodes, edges.filter((entry) => entry.id !== 'on'), ESP32).map((issue) => issue.id)
    expect(ids).toEqual(expect.arrayContaining(['fuse-protected-switch-pins', 'fuse-protected-switch-on']))
  })

  it('warns about a load over the limit, without blocking the upload', () => {
    const { nodes, edges } = sketchGraph()
    nodes[1] = efuse({ currentLimitA: 1, loadCurrentA: 3 })
    const issue = protectedSwitchValidationIssues(nodes, edges, ESP32).find((entry) => entry.id === 'fuse-protected-switch-over-limit')
    expect(issue?.severity).toBe('warning')
    expect(issue?.title).toMatch(/over its limit/)
    expect(findDeployBlockingErrors(nodes, edges, ESP32).some((message) => message.includes('over its limit'))).toBe(false)
  })

  it('refuses a Fault wire left on a board swapped for a bare MOSFET board, and the sketch still builds', () => {
    const { nodes, edges } = sketchGraph()
    nodes[1] = node('fuse', 'PowerSwitchOutput', { partId: LR7843, signalPin: 25 })
    const issue = protectedSwitchValidationIssues(nodes, edges, ESP32).find((entry) => entry.id === 'fuse-protected-switch-stale-outputs')
    expect(issue?.severity).toBe('error')
    expect(issue?.edgeIds).toEqual(['fault'])
    // The wire still reaches Not, so the flag reads false, and the sketch
    // folds that constant away rather than naming a variable nothing declares.
    const cpp = generateCpp(nodes, edges)
    if (cpp.includes('n_fuse_fault')) expect(cpp).toContain('bool n_fuse_fault = false;')
    expect(cpp).not.toMatch(/digitalRead\(34\)/)
    expect(cpp).not.toContain('flsEfuseLimit')
  })

  it('says nothing about a healthy, wired protected switch', () => {
    const { nodes, edges } = sketchGraph()
    nodes[1] = efuse({ currentLimitA: 2, loadCurrentA: 1 })
    expect(protectedSwitchValidationIssues(nodes, edges, ESP32)).toEqual([])
    expect(protectedSwitchFacts(buildHardwareManifest(nodes, edges, ESP32).items.find((entry) => entry.kind === 'power-switch-output')!)).not.toBeNull()
  })
})
