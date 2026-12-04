// One Debug profile for every part on the I2C bus: OLED, RTC, power monitor,
// environment, light and distance sensors, accel & gyro, touch pad and PWM
// driver. The bus fails the same few ways whatever sits on it.

import { usesOffBoardI2cBus } from '../../../build/parts/partReferences'
import type { StudioNode } from '../../graphStore'
import { collectPinUses } from '../../../build/hardwareManifest'
import { i2cAddressFor, formatI2cAddress } from '../../../build/pins/busTopology'
import type { DebugContext, DebugFinding, DebugPart, DebugProbe, DebugProfile } from '../debugProfile'
import { generateI2cScanSketch, I2C_SCAN_PROBE_KIND } from '../../../codegen/sketches/debug/i2cScanSketch'
import { boardTakesWirePins, wireBeginCpp } from '../../../codegen/peripherals/wireBeginCpp'
import { near, num, pinLabel, volts, yes } from '../debugProfile'
import type { DebugFields } from '../debugProtocol'
import { i2cMultiplexerAddress, i2cMultiplexerChip, mayUseI2cMultiplexer } from '../../peripherals/i2cMultiplexer'
import { i2cMultiplexerChannelPinLabels } from '../../../build/parts/manifest/i2cMultiplexerBlock'
import { projectSketch } from './probes'

/** Parts that are on I2C only with some modules (a BH1750 but not an LDR). */
const SOMETIMES_I2C: ReadonlySet<string> = new Set(['LightInput', 'DistanceInput', 'InfoDisplay'])

function i2cPins(node: StudioNode, board?: StudioNode): { sda?: number; scl?: number } {
  const uses = collectPinUses(board ? [board, node] : [node]).filter((use) => use.nodeId === node.id)
  return {
    sda: uses.find((use) => use.propertyKey === 'sdaPin')?.pin,
    scl: uses.find((use) => use.propertyKey === 'sclPin')?.pin,
  }
}

/**
 * The controller pins of the part's bus: for a part on a multiplexer channel,
 * the outermost multiplexer's.
 */
function busPins(ctx: DebugContext): { sda?: number; scl?: number } {
  return i2cPins(ctx.i2cChannel?.way[0]?.mux ?? ctx.i2cChannel?.mux ?? ctx.node, ctx.board)
}

/** The channels opened on the way, for a finding: "channel 2 of the multiplexer at 0x70". */
function wayList(ctx: DebugContext): string {
  return (ctx.i2cChannel?.way ?? []).map((hop) => `channel ${hop.channel} of the multiplexer at ${hex(hop.muxAddress)}`).join(', then ')
}

/** A part that names a multiplexer channel: its SDA and SCL go to that channel's pads. */
function behindMultiplexer(part: DebugPart): boolean {
  return usesOffBoardI2cBus(part.data.properties as Record<string, unknown> | undefined)
}

/** Whether the part, as configured, is an I2C part: on the controller's bus or a multiplexer channel. */
export function onI2c(part: DebugPart): boolean {
  const props = part.data.properties as Record<string, unknown>
  if (behindMultiplexer(part)) return mayUseI2cMultiplexer(part.data.nodeType, props)
  if (!SOMETIMES_I2C.has(part.data.nodeType)) return true
  return i2cPins(part as StudioNode).sda !== undefined
}

/** The opposite, for profiles that cover a node type's non-I2C modules: true
 *  for types that are never on I2C at all. */
export function offI2c(part: DebugPart): boolean {
  return !SOMETIMES_I2C.has(part.data.nodeType) || !onI2c(part)
}

/** The channel's pad names on the multiplexer, such as SD2 and SC2. */
function channelPads(ctx: DebugContext): { sda: string; scl: string } | null {
  return ctx.i2cChannel ? i2cMultiplexerChannelPinLabels(ctx.i2cChannel.channel) : null
}

/** What the multiplexer under test scanned on each channel, for its own scan. */
function channelFinds(fields: DebugFields): { channel: number; found: string[] }[] {
  const rows: { channel: number; found: string[] }[] = []
  for (let channel = 0; channel < 8; channel++) {
    const value = fields[`ch${channel}`]
    if (value === undefined) continue
    rows.push({ channel, found: String(value).split(',').filter(Boolean) })
  }
  return rows
}

function addressLabel(ctx: DebugContext): string {
  const address = i2cAddressFor(ctx.node.data.nodeType, ctx.props)
  return address === null ? 'its address' : formatI2cAddress(address)
}

const hex = (address: number) => `0x${address.toString(16).toUpperCase().padStart(2, '0')}`

/**
 * The property change that moves the part to `address`, when its address is
 * a setting and that address is one it can take; null for a fixed-address part.
 */
function addressRepair(ctx: DebugContext, address: number): Record<string, unknown> | null {
  if (!('i2cAddress' in ctx.props)) return null
  const type = ctx.node.data.nodeType
  for (const candidate of [hex(address), hex(address).toLowerCase(), address]) {
    if (i2cAddressFor(type, { ...ctx.props, i2cAddress: candidate }) === address) return { i2cAddress: candidate }
  }
  return null
}

/** The multiplexer node under test: its address and channel count, when its part names a chip. */
function multiplexerUnderTest(ctx: DebugContext): { muxAddress: number; count: number } | null {
  if (ctx.node.data.nodeType !== 'I2cMultiplexer') return null
  const muxAddress = i2cMultiplexerAddress(ctx.props)
  const chip = i2cMultiplexerChip(ctx.props)
  return muxAddress !== null && chip ? { muxAddress, count: chip.channels } : null
}

const addresses = (value: unknown) => String(value ?? '').split(',').filter(Boolean).map((entry) => parseInt(entry, 16)).filter(Number.isFinite)

/** What answered on the multiplexer's channels, as one line for a finding. */
function behindSummary(fields: DebugFields): string {
  const rows = channelFinds(fields).filter((row) => row.found.length > 0)
  if (rows.length === 0) return 'Nothing answers on its channels.'
  return `Behind it: ${rows.map((row) => `channel ${row.channel} answers at ${row.found.map((entry) => hex(parseInt(entry, 16))).join(', ')}`).join('; ')}.`
}

const I2C_SCAN_PROBE: DebugProbe = {
  kind: I2C_SCAN_PROBE_KIND,
  instruction: 'Leave the part connected and powered; the board scans the bus every second.',
  unavailable: (ctx) => behindMultiplexer(ctx.node) && !ctx.i2cChannel
    ? 'The part names a multiplexer channel the project cannot open. Choose its multiplexer and channel first.'
    : null,
  sketch: (ctx) => {
    if (behindMultiplexer(ctx.node) && !ctx.i2cChannel) return null
    const pins = busPins(ctx)
    if (pins.sda === undefined || pins.scl === undefined) return null
    const boardNodes = ctx.board ? [ctx.board] : []
    const takesPins = boardTakesWirePins(boardNodes)
    const channels = multiplexerUnderTest(ctx)
    const hop = (entry: { muxAddress: number; channel: number }) => ({ muxAddress: entry.muxAddress, channel: entry.channel })
    const route = ctx.i2cChannel ? [...ctx.i2cChannel.way, ctx.i2cChannel].map(hop) : []
    // A multiplexer under test has every channel to it on its way; a part, all but its own.
    const way = channels ? route : route.slice(0, -1)
    return generateI2cScanSketch({
      wireBegin: wireBeginCpp(boardNodes, pins.sda, pins.scl, 'I2C bus under test'),
      sda: takesPins ? pins.sda : 'SDA',
      scl: takesPins ? pins.scl : 'SCL',
      ...(ctx.i2cChannel && !channels ? { channel: hop(ctx.i2cChannel) } : {}),
      ...(channels ? { channels } : {}),
      ...(way.length > 0 ? { way } : {}),
    })
  },
  readout: (fields) => [
    ...(fields.trunk !== undefined ? [{ label: 'Main bus', value: String(fields.trunk || 'nothing') }] : []),
    { label: fields.trunk !== undefined ? 'On the channel' : 'Answering', value: String(fields.found || 'nothing') },
    ...channelFinds(fields).map((row) => ({ label: `Channel ${row.channel}`, value: row.found.join(', ') || 'nothing' })),
    ...(fields.wayOk !== undefined ? [{ label: 'Channels on the way', value: fields.wayOk === 1 ? 'open' : 'refused' }] : []),
    ...(fields.muxOk !== undefined ? [{ label: 'Multiplexer', value: fields.muxOk === 1 ? 'answers' : 'does not answer' }] : []),
    { label: 'Idle SDA / SCL', value: `${fields.sdaIdle === 1 ? 'high' : 'low'} / ${fields.sclIdle === 1 ? 'high' : 'low'}` },
  ],
  interpret: (ctx, fields) => {
    if (typeof fields.count !== 'number') return []
    const channel = ctx.i2cChannel
    const pads = channelPads(ctx)
    const found = addresses(fields.found)
    const expected = i2cAddressFor(ctx.node.data.nodeType, ctx.props)
    const multiplexer = multiplexerUnderTest(ctx)
    if (channel && fields.wayOk === 0) {
      return [{
        id: 'probe-scan', tone: 'fault', title: 'A multiplexer on the way does not answer',
        detail: `Based on the test, opening ${wayList(ctx)} got no reply, so nothing behind it is heard. Check that multiplexer first: its SDA, SCL, power and address jumpers, and the wires on to the next one.`,
      }]
    }
    if (channel && pads && multiplexer && expected !== null && !found.includes(expected)) {
      return [{
        id: 'probe-scan', tone: 'fault', title: `The multiplexer does not answer on channel ${channel.channel} of ${hex(channel.muxAddress)}`,
        detail: `Based on the test, the channel opens but nothing replies at ${hex(expected)}. Check its SDA is on the ${pads.sda} pad and SCL on ${pads.scl}, that it has power, and its address jumpers.`,
      }]
    }
    if (channel && pads && !multiplexer) {
      if (fields.muxOk === 0) {
        return [{
          id: 'probe-scan', tone: 'fault', title: `The multiplexer does not answer at ${hex(channel.muxAddress)}`,
          detail: 'Based on the test, the command that opens the channel got no reply, so the channel stays shut. Check the multiplexer first: its SDA, SCL, power and address jumpers.',
        }]
      }
      if (expected !== null && !found.includes(expected) && addresses(fields.trunk).includes(expected)) {
        return [{
          id: 'probe-scan', tone: 'fault',
          title: channel.way.length === 0 ? `The part answers on the main bus, not channel ${channel.channel}` : `The part answers without channel ${channel.channel} open`,
          detail: channel.way.length === 0
            ? `Based on the test, ${hex(expected)} answers with every channel shut, so the module is wired to the board’s SDA and SCL. Move its SDA to the multiplexer’s ${pads.sda} pad and SCL to ${pads.scl}.`
            : `Based on the test, ${hex(expected)} answers with channel ${channel.channel} of ${hex(channel.muxAddress)} shut, so the module is wired ahead of it: to the board’s SDA and SCL, or to a channel on the way. Move its SDA to that multiplexer’s ${pads.sda} pad and SCL to ${pads.scl}.`,
        }]
      }
    }
    if (expected !== null && found.includes(expected)) {
      return [{
        id: 'probe-scan', tone: 'ok', title: `The part answers at ${hex(expected)}`,
        detail: channel && !multiplexer
          ? `Based on the test, the multiplexer opens channel ${channel.channel} and the part answers there.`
          : `Based on the test, the bus works and the part is where the project looks for it.${multiplexer ? ` ${behindSummary(fields)}` : ''}`,
      }]
    }
    if (found.length === 0 && channel && pads && !multiplexer) {
      return [{
        id: 'probe-scan', tone: 'fault', title: `Nothing answers on channel ${channel.channel}`,
        detail: `Based on the test, the multiplexer opens the channel but no device replies on it. Check the module’s SDA is on the ${pads.sda} pad and SCL on ${pads.scl}, not swapped, and that the module has power.`,
      }]
    }
    if (found.length === 0) {
      const lowLine = fields.sdaIdle === 0 || fields.sclIdle === 0
      return [{
        id: 'probe-scan', tone: 'fault', title: 'Nothing answers on the bus',
        detail: lowLine
          ? 'Based on the test, a bus line sits low before the scan even starts: no pull-ups, an unpowered module, or a short to GND.'
          : 'Based on the test, the lines idle high but no device replies. SDA and SCL are swapped, or the module has no power.',
      }]
    }
    const listed = found.map(hex).join(', ')
    const single = found.length === 1 ? found[0] : null
    const repair = single !== null ? addressRepair(ctx, single) : null
    return [{
      id: 'probe-scan', tone: 'fault',
      title: expected === null ? `Found ${listed}` : `The part answers at ${listed}, not ${hex(expected)}`,
      detail: repair
        ? `Based on the test, the module is strapped to ${listed}. Set the project to the same address.`
        : `Based on the test, ${listed} answered${expected === null ? '' : `, but nothing at ${hex(expected)}`}. Check the module’s address jumpers, or whether another module is the one answering.`,
      ...(repair ? { repair: { label: `Use ${listed}`, nodeId: ctx.node.id, properties: repair } } : {}),
    }]
  },
}

export const I2C_PROFILE: DebugProfile = {
  nodeTypes: [
    'InfoDisplay', 'RtcModule', 'EnvironmentInput', 'LightInput',
    'DistanceInput', 'MotionVectorInput', 'TouchPadInput', 'PwmDriverOutput', 'GpioExpander', 'AdcExpander', 'I2cMultiplexer',
  ],
  applies: onI2c,
  probe: I2C_SCAN_PROBE,
  commonIssues: [
    {
      symptom: 'Nothing on the bus answers.',
      cause: 'SDA and SCL swapped, the module unpowered, or GND missing.',
      fix: 'Module SDA goes to the board’s SDA pin and SCL to SCL; check VCC and GND at the module.',
    },
    {
      symptom: 'The part answers, but not where the project looks.',
      cause: 'The module is strapped to another address, such as 0x3D instead of 0x3C.',
      fix: 'Read the address off the module’s solder jumpers and set the same address in the project.',
    },
    {
      symptom: 'Works on the bench, fails with long wires or several modules.',
      cause: 'Too much bus capacitance, or no pull-up resistors on SDA and SCL.',
      fix: 'Keep I2C wires short (under 50 cm). Most breakouts carry pull-ups; a bare chip needs 4.7 kΩ to the logic supply on each line.',
    },
    {
      symptom: 'Two parts each work alone but not together.',
      cause: 'Both answer on the same address.',
      fix: 'Change one module’s address jumper, or give one of them its own bus.',
    },
  ],
  isolation: (ctx) => {
    const pins = busPins(ctx)
    const pads = channelPads(ctx)
    if (ctx.i2cChannel && pads) {
      const { way } = ctx.i2cChannel
      // Each multiplexer from the controller in, then the module on the last one's channel.
      const chain = [...way, ctx.i2cChannel]
      const hops = chain.slice(1).map((hop, index) => {
        const into = i2cMultiplexerChannelPinLabels(chain[index].channel)
        return `Multiplexer at ${hex(hop.muxAddress)}: SDA to the ${hex(chain[index].muxAddress)} multiplexer’s ${into.sda} pad and SCL to ${into.scl}.`
      })
      if (way.length === 0) {
        hops.unshift(`Multiplexer SDA to ${pinLabel(pins.sda)} and SCL to ${pinLabel(pins.scl)}.`)
      } else {
        hops.unshift(`Multiplexer at ${hex(chain[0].muxAddress)}: SDA to ${pinLabel(pins.sda)} and SCL to ${pinLabel(pins.scl)}.`)
      }
      return [
        `Unplug power. Disconnect every other I2C module, leaving ${way.length === 0 ? 'the multiplexer' : 'the multiplexers'} and this part.`,
        `${hops.join(' ')} Module SDA to the ${way.length === 0 ? '' : `${hex(ctx.i2cChannel.muxAddress)} `}multiplexer’s ${pads.sda} pad and SCL to ${pads.scl}.`,
        'Module VCC to the supply the module’s label asks for, GND to GND.',
        `The project opens channel ${ctx.i2cChannel.channel} and expects this part at ${addressLabel(ctx)}.`,
      ]
    }
    return [
      'Unplug power. Disconnect every other I2C module so this one is alone on the bus.',
      `Module SDA to ${pinLabel(pins.sda)}, SCL to ${pinLabel(pins.scl)}, VCC to the supply the module’s label asks for, GND to GND.`,
      `The project expects this part at ${addressLabel(ctx)}.`,
    ]
  },
  meterSteps: (ctx) => {
    const pins = busPins(ctx)
    const pads = channelPads(ctx)
    // Behind a multiplexer the part's wires end at the channel's pads, and the
    // channel's own pull-ups are on the module, so both are checked at that end.
    const sdaEnd = pads ? `the multiplexer’s ${pads.sda} pad` : pinLabel(pins.sda)
    const sclEnd = pads ? `the multiplexer’s ${pads.scl} pad` : pinLabel(pins.scl)
    return [
      {
        id: 'sda-wire', title: 'SDA wire', kind: 'yesno', power: 'off',
        how: `Meter on continuity. One probe on ${sdaEnd}, the other on the module’s SDA pad.`,
        question: 'Does it beep?',
      },
      {
        id: 'scl-wire', title: 'SCL wire', kind: 'yesno', power: 'off',
        how: `One probe on ${sclEnd}, the other on the module’s SCL pad.`,
        question: 'Does it beep?',
      },
      {
        id: 'vcc', title: 'Module supply', kind: 'volts', power: 'on',
        how: 'Black probe on the module’s GND pad, red probe on its VCC pad.',
        expect: 'the voltage on the module’s label, usually 3.3 V or 5 V',
      },
      {
        id: 'sda-idle', title: 'SDA at rest', kind: 'volts', power: 'on',
        how: `Black probe on GND, red probe on ${pads ? 'the module’s SDA pad' : pinLabel(pins.sda)}.`,
        expect: `about ${volts(ctx.logicVolts)}: the pull-ups hold an idle bus high`,
      },
      {
        id: 'scl-idle', title: 'SCL at rest', kind: 'volts', power: 'on',
        how: `Red probe on ${pads ? 'the module’s SCL pad' : pinLabel(pins.scl)}.`,
        expect: `about ${volts(ctx.logicVolts)}`,
      },
    ]
  },
  scopeTips: [
    'A logic analyser with an I2C decoder shows each transfer: the address byte, then ACK (SDA pulled low on the ninth clock) if a device answered, NACK if nothing did.',
    'On a scope, edges should rise within about a microsecond at 400 kHz. Slow, rounded rising edges mean weak pull-ups or long wires; try 100 kHz in the Board options.',
  ],
  interpret: (ctx, readings) => {
    const findings: DebugFinding[] = []
    const vcc = num(readings, 'vcc')
    const sda = num(readings, 'sda-idle')
    const scl = num(readings, 'scl-idle')
    for (const [id, line] of [['sda-wire', 'SDA'], ['scl-wire', 'SCL']] as const) {
      if (yes(readings, id) === false) {
        findings.push({
          id, tone: 'fault', title: `The ${line} wire is open`,
          detail: `Based on your readings, nothing joins the board’s ${line} pin to the module’s ${line} pad. Reseat or replace that wire, and check it is not on the other line’s pin.`,
        })
      }
    }
    if (vcc !== undefined && vcc < 1) {
      findings.push({
        id: 'vcc', tone: 'fault', title: 'The module has no power',
        detail: 'Based on your readings, there is no supply at the module. An unpowered module also drags SDA and SCL low.',
      })
    }
    const lines = [sda, scl].filter((value): value is number => value !== undefined)
    if (lines.some((value) => ctx.logicVolts < 4 && value > 4)) {
      findings.push({
        id: 'pullups', tone: 'fault', title: 'The bus is pulled up to 5 V on a 3.3 V board',
        detail: `Based on your readings, SDA or SCL idles above ${ctx.boardLabel}’s 3.3 V. The module’s pull-ups go to its 5 V supply: power it from 3V3, or use a level shifter.`,
      })
    } else if (lines.some((value) => value < 0.5)) {
      findings.push({
        id: 'pullups', tone: 'fault', title: 'A bus line is held low',
        detail: vcc !== undefined && vcc >= 1
          ? 'Based on your readings, a line that should idle high sits at 0 V. It has no pull-up resistor, or it is shorted to GND. A bare chip needs 4.7 kΩ to the logic supply on each line.'
          : 'Based on your readings, a line that should idle high sits at 0 V. Power the module first: an unpowered module holds the bus down.',
      })
    } else if (sda !== undefined && scl !== undefined && near(sda, ctx.logicVolts, 0.2) && near(scl, ctx.logicVolts, 0.2)) {
      findings.push({
        id: 'pullups', tone: 'ok', title: 'The bus idles correctly',
        detail: `Based on your readings, both lines rest at the logic level. If the part still does not answer, check SDA and SCL are not swapped and the module is strapped to ${addressLabel(ctx)}.`,
      })
    }
    return findings
  },
}

/**
 * The power monitor (INA219/INA226): the I2C checks, plus the voltage at the
 * load to compare with what the monitor reads. Its probe is the project's own
 * power monitor code with debug on, which prints an FLS_DBG power line.
 */
export const POWER_MONITOR_PROFILE: DebugProfile = {
  ...I2C_PROFILE,
  nodeTypes: ['PowerMonitorInput'],
  applies: undefined,
  meterSteps: (ctx) => [
    ...I2C_PROFILE.meterSteps(ctx),
    {
      id: 'load-volts', title: 'Voltage at the monitored load', kind: 'volts', power: 'on',
      how: 'Black probe on the load’s GND, red probe on its + where it leaves the monitor (IN−).',
      expect: 'the supply voltage the load runs from',
    },
  ],
  probe: {
    kind: 'power',
    instruction: 'Run the load as you normally would; the monitor reports a few times a second.',
    sketch: (ctx) => projectSketch(ctx, { debug: true }),
    readout: (fields) => [
      { label: 'Connected', value: fields.connected === 1 ? 'yes' : 'no' },
      { label: 'Volts', value: `${Number(fields.volts ?? 0).toFixed(2)} V` },
      { label: 'Amps', value: `${Number(fields.amps ?? 0).toFixed(3)} A` },
    ],
    interpret: (_ctx, fields, answers = {}) => {
      if (typeof fields.connected !== 'number') return []
      if (fields.connected !== 1) {
        return [{ id: 'probe-power', tone: 'fault', title: 'The monitor does not answer', detail: 'Based on the test, its registers cannot be read. Work through the I2C checks: power, SDA/SCL and the address jumpers.' }]
      }
      const busVolts = Number(fields.volts ?? 0), amps = Number(fields.amps ?? 0)
      const findings: DebugFinding[] = []
      if (amps < -0.01) {
        findings.push({ id: 'probe-direction', tone: 'fault', title: 'Current reads backwards', detail: 'Based on the test, current flows from IN− to IN+. Swap the two load wires at the monitor: supply to IN+, load to IN−.' })
      }
      const meter = typeof answers['load-volts'] === 'number' ? answers['load-volts'] : undefined
      if (meter !== undefined && meter > 0.5 && Math.abs(busVolts - meter) / meter > 0.1) {
        findings.push({ id: 'probe-volts', tone: 'suspect', title: 'The monitor and your meter disagree on voltage', detail: `Based on the test, it reads ${busVolts.toFixed(2)} V where your meter reads ${meter.toFixed(2)} V. Check its bus-voltage input (VBUS or IN−) is on the load supply.` })
      }
      if (findings.length === 0) {
        findings.push({ id: 'probe-power', tone: 'ok', title: 'The monitor reads the load', detail: `Based on the test, it reads ${busVolts.toFixed(2)} V at ${amps.toFixed(3)} A.` })
      }
      return findings
    },
  },
}
