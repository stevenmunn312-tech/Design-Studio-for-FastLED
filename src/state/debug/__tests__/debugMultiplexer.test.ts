// The Debug node's I2C scan for a part on an I2C multiplexer channel, and for
// the multiplexer itself: the scan shuts every channel to list the controller
// bus, then opens channels and lists only what the controller bus did not.
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { StudioNode } from '../../graphStore'
import { NODE_LIBRARY, libraryDefaults } from '../../nodeLibrary'
import { registerParts, resetRegisteredPartsForTests } from '../../../build/parts/partCatalogue'
import type { PartManifest } from '../../../build/parts/manifest/partManifest'
import { PART_MANIFEST_VERSION } from '../../../build/parts/manifest/vocabulary'
import { generateI2cScanSketch } from '../../../codegen/sketches/debug/i2cScanSketch'
import { parseDebugLine } from '../debugProtocol'
import { debugContextFor, type DeferredSketch } from '../debugProfile'
import { debugProfileFor } from '../debugProfiles'
import { ANALOG_SENSOR_PROFILE } from '../profiles/modules'
import { VL53L0X_PART_ID } from '../../peripherals/distanceSensor'

const MUX = 'test-tca9548a-breakout'

const tca: PartManifest = {
  manifestVersion: PART_MANIFEST_VERSION, revision: 1, partId: MUX, label: 'Test TCA9548A board',
  partTypes: ['I2cMultiplexer'], categories: [], verification: 'reviewed',
  sources: [{ facts: ['dimensionsMm'], ref: 'https://example.test/datasheet' }],
  dimensionsMm: { width: 18, height: 28 }, pinLabelsLeftToRight: ['VIN', 'GND', 'SDA', 'SCL'], supplyRail: 'v3v3',
  i2cMultiplexer: { device: 'TCA9548A', i2cAddresses: [0x70, 0x71], defaultI2cAddress: 0x70 },
} as PartManifest

function node(id: string, nodeType: string, properties: Record<string, unknown> = {}): StudioNode {
  const definition = NODE_LIBRARY.find((entry) => entry.type === nodeType)!
  return {
    id, type: 'studioNode', position: { x: 0, y: 0 },
    data: {
      label: `${definition.label} ${id}`, nodeType, category: definition.category,
      properties: { ...libraryDefaults(nodeType), ...properties }, inputs: definition.inputs, outputs: definition.outputs,
    },
  } as unknown as StudioNode
}

const board = () => node('board-root', 'Board', { profileId: 'espressif-esp32-devkitc-v4-38pin' })
const mux = (properties: Record<string, unknown> = {}) => node('mux', 'I2cMultiplexer', { partId: MUX, sdaPin: 25, sclPin: 26, ...properties })
const laser = (channel = 1) => node('laser', 'DistanceInput', { partId: VL53L0X_PART_ID, sdaPin: 21, sclPin: 22, i2cBus: { part: 'mux', channel } })
const fields = (line: string) => parseDebugLine(`FLS_DBG v=1 probe=i2c sdaIdle=1 sclIdle=1 ${line}`)!.fields
const titles = (findings: { tone: string; title: string }[]) => findings.map((entry) => `${entry.tone}: ${entry.title}`)

beforeEach(() => { registerParts([tca], 'downloaded') })
afterEach(() => resetRegisteredPartsForTests())

describe('I2C scan sketch with a multiplexer', () => {
  const base = { wireBegin: '  Wire.begin(25, 26);', sda: 25, scl: 26 } as const

  it('leaves a plain scan without multiplexer code', () => {
    const sketch = generateI2cScanSketch(base)
    expect(sketch).not.toMatch(/muxSelect|onTrunk|MUX_ADDR/)
    expect(sketch).toContain('found=')
  })

  it('lists the controller bus with every channel shut, then the part’s channel without it', () => {
    const sketch = generateI2cScanSketch({ ...base, channel: { muxAddress: 0x71, channel: 5 } })
    expect(sketch).toContain('static const uint8_t MUX_ADDR = 0x71;')
    const shut = sketch.indexOf('muxSelect(0)'), trunk = sketch.indexOf(' trunk='), open = sketch.indexOf('muxSelect((uint8_t)(1 << 5))'), found = sketch.indexOf(' found=')
    expect(shut).toBeGreaterThan(-1)
    expect([shut < trunk, trunk < open, open < found]).toEqual([true, true, true])
    expect(sketch).toContain('muxOk=')
    expect(sketch).not.toMatch(/ ch"|channel < /)
  })

  it('scans each of the multiplexer’s channels and shuts them after', () => {
    const sketch = generateI2cScanSketch({ ...base, channels: { muxAddress: 0x70, count: 4 } })
    expect(sketch).toContain('channel < 4')
    expect(sketch).toContain('muxSelect((uint8_t)(1 << channel))')
    expect(sketch).toContain('muxOk = muxSelect(0) && muxOk;')
    expect(sketch).not.toContain(' trunk=')
  })

  it('clamps a channel and a count out of range', () => {
    expect(generateI2cScanSketch({ ...base, channel: { muxAddress: 0x70, channel: 12 } })).toContain('(1 << 7)')
    expect(generateI2cScanSketch({ ...base, channels: { muxAddress: 0x70, count: 20 } })).toContain('channel < 8')
  })
})

describe('A part on a multiplexer channel', () => {
  it('gets the I2C checks, and an LDR naming a channel keeps the analog ones', () => {
    expect(debugProfileFor(laser())?.probe?.kind).toBe('i2c')
    const ldr = node('ldr', 'LightInput', { partId: 'photosensitive-ldr-module', i2cBus: { part: 'mux', channel: 0 } })
    expect(debugProfileFor(ldr)).toBe(ANALOG_SENSOR_PROFILE)
  })

  it('scans from the multiplexer’s controller pins and opens the part’s channel', () => {
    const part = laser(3)
    const ctx = debugContextFor(part, [board(), mux({ i2cAddress: '0x71' }), part])
    expect(ctx.i2cChannel).toMatchObject({ muxAddress: 0x71, channel: 3 })
    const sketch = debugProfileFor(part)!.probe!.sketch(ctx) as string
    expect(sketch).toContain('Wire.begin(25, 26);')
    expect(sketch).toContain('MUX_ADDR = 0x71;')
    expect(sketch).toContain('(1 << 3)')
  })

  it('says why it cannot scan a channel the project cannot open', () => {
    const part = laser()
    const ctx = debugContextFor(part, [board(), part])
    expect(ctx.i2cChannel).toBeUndefined()
    const probe = debugProfileFor(part)!.probe!
    expect(probe.unavailable?.(ctx)).toMatch(/multiplexer channel/)
    expect(probe.sketch(ctx)).toBeNull()
  })

  it('tells the wiring at the channel’s pads', () => {
    const part = laser(2)
    const ctx = debugContextFor(part, [board(), mux(), part])
    const profile = debugProfileFor(part)!
    expect(profile.isolation(ctx).join(' ')).toMatch(/SD2 pad and SCL to SC2/)
    expect(profile.meterSteps(ctx).find((step) => step.id === 'sda-wire')!.how).toMatch(/SD2 pad/)
  })

  it('reads the scan: a silent multiplexer, a part on the main bus, an empty channel and a found part', () => {
    const part = laser(2)
    const ctx = debugContextFor(part, [board(), mux(), part])
    const probe = debugProfileFor(part)!.probe!
    expect(titles(probe.interpret(ctx, fields('trunk="" found="" count=0 muxOk=0'))))
      .toEqual(['fault: The multiplexer does not answer at 0x70'])
    const mainBus = probe.interpret(ctx, fields('trunk="29,70" found="" count=0 muxOk=1'))
    expect(titles(mainBus)).toEqual(['fault: The part answers on the main bus, not channel 2'])
    expect(mainBus[0].detail).toMatch(/SD2 pad and SCL to SC2/)
    expect(titles(probe.interpret(ctx, fields('trunk="70" found="" count=0 muxOk=1'))))
      .toEqual(['fault: Nothing answers on channel 2'])
    expect(titles(probe.interpret(ctx, fields('trunk="70" found="29" count=1 muxOk=1'))))
      .toEqual(['ok: The part answers at 0x29'])
  })

  it('opens the channel in the project probe of a power monitor', async () => {
    const monitor = node('power', 'PowerMonitorInput', { i2cBus: { part: 'mux', channel: 4 } })
    const ctx = debugContextFor(monitor, [board(), mux(), monitor])
    const sketch = await (debugProfileFor(monitor)!.probe!.sketch(ctx) as DeferredSketch)()
    expect(sketch).toContain('_i2cBus(0x70, 4);')
  })
})

describe('The multiplexer itself', () => {
  it('scans each of its channels', () => {
    const part = mux()
    const sketch = debugProfileFor(part)!.probe!.sketch(debugContextFor(part, [board(), part])) as string
    expect(sketch).toContain('Wire.begin(25, 26);')
    expect(sketch).toContain('channel < 8')
  })

  it('lists what answers behind it', () => {
    const part = mux()
    const ctx = debugContextFor(part, [board(), part])
    const probe = debugProfileFor(part)!.probe!
    const line = fields('found="70" count=1 ch0="29" ch1="" ch2="3C,68" ch3="" ch4="" ch5="" ch6="" ch7="" muxOk=1')
    const [finding] = probe.interpret(ctx, line)
    expect(finding.title).toBe('The part answers at 0x70')
    expect(finding.detail).toMatch(/channel 0 answers at 0x29; channel 2 answers at 0x3C, 0x68\./)
    expect(probe.readout(line).map((row) => `${row.label}: ${row.value}`)).toEqual(expect.arrayContaining([
      'Channel 2: 3C, 68', 'Channel 1: nothing', 'Multiplexer: answers',
    ]))
  })
})

describe('Behind a multiplexer on another’s channel', () => {
  // The outer chip at 0x70 on the controller; the inner at 0x71 on its channel 2; the laser on the inner's channel 1.
  const inner = () => node('inner', 'I2cMultiplexer', { partId: MUX, i2cAddress: '0x71', sdaPin: 32, sclPin: 33, i2cBus: { part: 'mux', channel: 2 } })
  const nested = (part: StudioNode) => [board(), mux(), inner(), part]
  const deepLaser = () => node('laser', 'DistanceInput', { partId: VL53L0X_PART_ID, i2cBus: { part: 'inner', channel: 1 } })

  it('opens the way at the head of each pass, on the outer chip’s pins', () => {
    const part = deepLaser()
    const ctx = debugContextFor(part, nested(part))
    expect(ctx.i2cChannel).toMatchObject({ muxAddress: 0x71, channel: 1, way: [{ muxAddress: 0x70, channel: 2 }] })
    const sketch = debugProfileFor(part)!.probe!.sketch(ctx) as string
    expect(sketch).toContain('Wire.begin(25, 26);')
    expect(sketch).toContain('MUX_ADDR = 0x71;')
    const way = sketch.indexOf('bool wayOk = muxWay();'), shut = sketch.indexOf('bool muxOk = muxSelect(0);'), open = sketch.indexOf('muxSelect((uint8_t)(1 << 1))')
    expect([way > -1, way < shut, shut < open]).toEqual([true, true, true])
    expect(sketch).toMatch(/Wire\.beginTransmission\(0x70\);\n\s+Wire\.write\(\(uint8_t\)\(1 << 2\)\);/)
    expect(sketch).toContain('wayOk=')
    // A part one channel in has no way to open.
    const flat = laser(2)
    expect(debugProfileFor(flat)!.probe!.sketch(debugContextFor(flat, [board(), mux(), flat])) as string).not.toMatch(/muxWay|wayOk/)
  })

  it('reads a refused way, a part ahead of its channel and a found part', () => {
    const part = deepLaser()
    const ctx = debugContextFor(part, nested(part))
    const probe = debugProfileFor(part)!.probe!
    const refused = probe.interpret(ctx, fields('trunk="70" found="" count=0 wayOk=0 muxOk=0'))
    expect(titles(refused)).toEqual(['fault: A multiplexer on the way does not answer'])
    expect(refused[0].detail).toContain('channel 2 of the multiplexer at 0x70')
    const ahead = probe.interpret(ctx, fields('trunk="29,70,71" found="" count=0 wayOk=1 muxOk=1'))
    expect(titles(ahead)).toEqual(['fault: The part answers without channel 1 open'])
    expect(ahead[0].detail).toMatch(/SD1 pad and SCL to SC1/)
    expect(titles(probe.interpret(ctx, fields('trunk="70,71" found="29" count=1 wayOk=1 muxOk=1')))).toEqual(['ok: The part answers at 0x29'])
  })

  it('tells the wiring of each multiplexer on the way', () => {
    const part = deepLaser()
    const ctx = debugContextFor(part, nested(part))
    const steps = debugProfileFor(part)!.isolation(ctx).join(' ')
    expect(steps).toContain('Multiplexer at 0x70: SDA to')
    expect(steps).toContain('Multiplexer at 0x71: SDA to the 0x70 multiplexer’s SD2 pad and SCL to SC2.')
    expect(steps).toContain('Module SDA to the 0x71 multiplexer’s SD1 pad and SCL to SC1.')
  })

  it('scans the inner multiplexer’s channels with the way to it open', () => {
    const part = inner()
    const ctx = debugContextFor(part, [board(), mux(), part])
    const probe = debugProfileFor(part)!.probe!
    const sketch = probe.sketch(ctx) as string
    expect(sketch).toContain('Wire.begin(25, 26);')
    expect(sketch).toContain('MUX_ADDR = 0x71;')
    expect(sketch).toContain('channel < 8')
    expect(sketch).toContain('bool wayOk = muxWay();')
    expect(sketch).not.toContain(' trunk=')
    expect(titles(probe.interpret(ctx, fields('found="70" count=1 ch0="" ch1="" ch2="" ch3="" ch4="" ch5="" ch6="" ch7="" wayOk=1 muxOk=0'))))
      .toEqual(['fault: The multiplexer does not answer on channel 2 of 0x70'])
    expect(titles(probe.interpret(ctx, fields('found="70,71" count=2 ch0="" ch1="29" ch2="" ch3="" ch4="" ch5="" ch6="" ch7="" wayOk=1 muxOk=1'))))
      .toEqual(['ok: The part answers at 0x71'])
  })

  it('brings every multiplexer on the way into the project probe', async () => {
    const monitor = node('power', 'PowerMonitorInput', { i2cBus: { part: 'inner', channel: 4 } })
    const ctx = debugContextFor(monitor, nested(monitor))
    const sketch = await (debugProfileFor(monitor)!.probe!.sketch(ctx) as DeferredSketch)()
    expect(sketch).toContain('_i2cBus(0x71, 4);')
    expect(sketch).toContain('static const uint8_t _muxUp[2] = { 0xFF, 0 };')
  })
})
