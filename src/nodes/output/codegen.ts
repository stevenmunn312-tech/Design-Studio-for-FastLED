import { finiteClampCpp, nanZeroCpp, finiteOrCpp } from '../shared/finiteCpp'
import { SEGMENT_I2C_ADDRESSES, segmentControllerIsI2c, segmentI2cAddress } from '../../state/displays/segmentDisplay'
import { type SegmentDisplayEmit, segmentDisplaySetupCpp, segmentDisplayLoopCpp } from '../../codegen/displays/segmentDisplayCpp'
import { segmentControllerFor, clampSegmentBrightness, segmentModeForKind } from '../../state/displays/segmentDisplay'
import { MAX_PIN_NUMBER, NO_PIN } from '../../build/boards/boardGpio'
import {
  BUZZER_PIN_FALLBACK, BUZZER_PITCH_DEFAULT_HZ, BUZZER_PITCH_MAX_HZ, BUZZER_PITCH_MIN_HZ, buzzerActiveHigh, buzzerIsPassive,
} from '../../state/peripherals/buzzer'
import {
  DARLINGTON_PIN_FALLBACKS, darlingtonActiveHigh, darlingtonChannelId, darlingtonPinKeys,
} from '../../state/peripherals/darlingtonDriver'
import { PWM_DRIVER_HELPER_CPP } from '../../codegen/peripherals/pwmDriverCpp'
import { dmxLevelCpp, dmxSlotCpp } from '../../codegen/peripherals/dmxSenderCpp'
import {
  DMX_FIXTURE_COLOUR_PORT, dmxFixtureAddress, dmxFixtureNodeChannels, dmxFixtureSendMode, dmxFixtureUniverse, dmxSentFixtures,
  type DmxNetworkProtocol,
} from '../../state/peripherals/dmxFixture'
import { dmxNetworkSlotCpp } from '../../codegen/peripherals/dmxNetworkSenderCpp'
import { DMX_CHANNEL_COUNT } from '../../state/peripherals/dmx'
import {
  PWM_DRIVER_FULL_COUNT, formatPwmDriverAddress, pwmDriverAddress, pwmDriverChannelId, pwmDriverPrescale, pwmDriverSpec,
} from '../../state/peripherals/pwmDriver'
import {
  oledControllerForProps,
  oledTransportForProps,
  requireTftController,
  transportDisplayPinKeysForProps,
  tftTransportForProps,
  xptTouchPinsForProps,
} from '../../state/nodeLibrary'
import {
  hub75OutputRuntimeCpp, ledOutputGammaExpr, ledOutputGammaPixelCpp, ledOutputRuntimeCpp,
} from '../../codegen/output/ledOutputRuntimeCpp'
import { renderScaleUpscaleCpp, upscaleIsQuarter } from '../../codegen/output/renderScaleCpp'
import { halfDim } from '../../state/output/renderScale'
import { SHAPE_COUNT_MACRO, shapeCopyCpp, shapeTableName } from '../../codegen/output/shapeMapCpp'
import { playerControlsServiceCpp, designControlBundleEmit, ledOutputLatchCpp } from '../../codegen/player/playerControlsCpp'
import { normalizeButtonEdgeSettings } from '../../state/player/transportBridge'
import { displayControlEdges } from '../../state/player/wireFirstControls'
import { displayRuntimeId } from '../../state/displays/mountedDisplays'
import { propertyInputsFor } from '../../state/propertyInputs'
import {
  type InfoDisplayEmit,
  columnOffsetFor,
  infoDisplaySetupCpp,
  infoDisplayLoopCpp,
} from '../../codegen/displays/infoDisplayCpp'
import { infoLayoutForKind } from '../../state/displays/infoDisplay'
import { DISPLAY_SOURCE_NODE_TYPES, sketchAnswersDisplayKind } from '../../state/displays/displaySignal'
import { boardLinkUpExpr, linkedDisplayOf, type LinkedDisplay } from '../../codegen/peripherals/espNowLinkCpp'
import { boardLinkPropertiesOf } from '../../build/boardLinks'
import { type TftDisplayEmit, tftDisplaySetupCpp, tftDisplayLoopCpp } from '../../codegen/displays/tftDisplayCpp'
import {
  shownDesignId,
  type TransportDisplayLayout,
  asTransportDisplayLayout,
  transportLayoutForKind,
} from '../../state/displays/transportDisplay'
import { asTftRotation, PARALLEL_TOUCH_ELECTRODES } from '../../state/displays/tftSurface'
import { type TftTouchEmit, tftTouchSetupCpp, tftTouchServiceCpp } from '../../codegen/displays/tftTouchCpp'
import {
  type CustomDisplayLvglBinding,
  type CustomDisplayLvglEmit,
  customDisplayLvglLoopCpp,
  customDisplayLvglOutputExpression,
  customDisplayLvglSetupCpp,
  customDisplayLvglTapExpression,
} from '../../codegen/displays/customDisplayLvglCpp'
import {
  customDisplayPanelFromProps,
  customDisplayPanelSetupCpp,
  customDisplayPanelEnableCpp,
} from '../../codegen/displays/customDisplayPanelCpp'
import { DISPLAY_SCREEN_INPUT_ID, displayDocumentPorts, displayWidgetFormatsNumber, parseDisplayWidgetPortId } from '../../state/displays/displayRegistry'
import { designControlBundle } from '../../state/displays/designControlBundle'
import { resolveBoundWidgets, normalSketchSourceExpressions } from '../../codegen/displays/displaySourceExpressions'
import { OLED_CONTROLLERS, asOledAddress, oledRotationCommands, asOledRotation } from '../../state/displays/oledSurface'
import { displayHasTouch, partById } from '../../build/parts/partCatalogue'
import { digitalWriteCpp, sanitizePin } from '../../codegen/hardwarePins'
import { isPartPinRef } from '../../build/parts/partReferences'
import { type TransportTouchAction, TRANSPORT_TOUCH_ACTION_TYPES, emittedTouchBounds } from '../../state/displays/transportTouch'
import { relayActiveHigh, relayPinKeys } from '../../state/peripherals/relayModule'
import {
  POWER_SWITCH_PIN_FALLBACKS, POWER_SWITCH_RGB_COMPONENTS, POWER_SWITCH_RGB_SIGNAL_PORTS, powerSwitchActiveHigh,
  powerSwitchChannelDims, powerSwitchChannels, powerSwitchPwmHz, powerSwitchRgb, powerSwitchRgbColor,
  powerSwitchSeparateChannels, PROTECTED_SWITCH_FAULT_PIN_FALLBACK, PROTECTED_SWITCH_POWER_GOOD_PIN_FALLBACK,
  protectedSwitchLimit, protectedSwitchSpec, type PowerSwitchChannel,
} from '../../state/peripherals/powerSwitch'
import {
  type DimmedPowerSwitchChannel, PROTECTED_SWITCH_LIMIT_HELPER_CPP, powerSwitchPwmHelperCpp, powerSwitchPwmLoopCpp,
  powerSwitchPwmPlan, powerSwitchPwmSetupCpp, protectedSwitchLoopCpp, protectedSwitchPinSetupCpp, protectedSwitchSetupCpp,
} from '../../codegen/peripherals/powerSwitchCpp'
import type { StudioNode } from '../../state/graphStore'
import { stereoVuLoopCpp, stereoVuNeeds } from '../../codegen/audio/stereoVuMeterCpp'
import type { NodeEmitters } from '../../codegen/emitContext'
import { safeId, cppComment } from '../../codegen/cppLiterals'
import { hub75BlitRowsCpp } from '../../codegen/output/hub75Cpp'
import { coolingFanGlobalCpp, coolingFanLoopCpp, coolingFanSetupCpp } from '../../codegen/peripherals/coolingFanCpp'
import {
  COOLING_FAN_PWM_PIN_FALLBACK,
  COOLING_FAN_TACH_PIN_FALLBACK,
  coolingFanSpec,
} from '../../state/peripherals/coolingFan'
import { dfPlayerGlobalCpp, dfPlayerLoopCpp, dfPlayerSetupCpp, DFPLAYER_HELPER_CPP } from '../../codegen/peripherals/dfPlayerCpp'
import { parseIpv4 } from '../../utils/ipv4'
import { DDP_CHUNK_PIXELS, DDP_DATA_TYPE_RGB8, DDP_PORT, adalightBaud, streamProtocol } from './frameStream'
import {
  DFPLAYER_BUSY_PIN_FALLBACK,
  DFPLAYER_RX_PIN_FALLBACK,
  DFPLAYER_TX_PIN_FALLBACK,
  uartPlayerSpec,
} from '../../state/peripherals/dfPlayer'

/**
 * Every dimmed Power Switch channel in the sketch, in node then channel
 * order, an RGB strip's three among them. The PWM plan needs all of them at
 * once: channels share LEDC timers on ESP32 core 2, and one frequency on
 * ESP8266 and RP2040.
 */
function dimmedPowerSwitchChannels(
  nodes: readonly StudioNode[],
  incoming: ReadonlyMap<string, unknown>,
  props: (node: StudioNode) => Record<string, unknown>,
): DimmedPowerSwitchChannel[] {
  return nodes.filter((candidate) => candidate.data.nodeType === 'PowerSwitchOutput').flatMap((candidate) => {
    const q = props(candidate)
    const hz = powerSwitchPwmHz(q.partId)
    if (hz === null) return []
    return powerSwitchChannels(q.partId)
      .filter((channel) => powerSwitchChannelDims(q, channel, (port) => incoming.has(`${candidate.id}:${port}`)))
      .map((channel) => ({ key: `${candidate.id}:${channel.index}`, hz }))
  })
}

/** Every ESP32 core-2 LEDC user, allocated together to avoid channel clashes. */
function esp32PwmChannels(
  nodes: StudioNode[],
  incoming: ReadonlyMap<string, unknown>,
  props: (node: StudioNode) => Record<string, unknown>,
): DimmedPowerSwitchChannel[] {
  return [
    ...dimmedPowerSwitchChannels(nodes, incoming, props),
    ...nodes.filter((candidate) => candidate.data.nodeType === 'CoolingFanOutput').flatMap((candidate) => {
      const spec = coolingFanSpec(props(candidate).partId)
      return spec ? [{ key: `${candidate.id}:fan`, hz: spec.pwmHz }] : []
    }),
  ]
}

/** A power reading that arrives over a board link: its three fields. */
function linkedPowerMonitor(linked: LinkedDisplay) {
  return { volts: linked.fields.volts ?? 'NAN', amps: linked.fields.amps ?? 'NAN', watts: linked.fields.watts ?? 'NAN' }
}

/**
 * A colour panel's rows from a display that arrives over a board link. Show
 * Status counts the running pattern from zero, as a show holds it, and the
 * field counts from one, as a person reads it.
 */
function linkedTransportFields(linked: LinkedDisplay, field: (id: string) => string | undefined): Partial<TftDisplayEmit> {
  return {
    waitingExpr: `!${linked.upExpr}`,
    titleExpr: field('title') ?? null,
    artistExpr: field('artist') ?? null,
    patternNameExpr: field('patternName') ?? null,
    elapsedExpr: field('elapsed') ?? '0.0f',
    durationExpr: field('duration') ?? '0.0f',
    progressExpr: field('progress') ?? '0.0f',
    playingExpr: field('playing') ?? 'false',
    volumeExpr: field('volume') ?? '0.0f',
    patternIndexExpr: field('patternIndex') ? `(${field('patternIndex')} - 1.0f)` : '0.0f',
    patternCountExpr: field('patternCount') ?? '0.0f',
  }
}

function powerMonitorExpressions(sourceId: string | undefined) {
  if (!sourceId) return undefined
  const stem = `n_${safeId(sourceId)}`
  return { volts: `${stem}_volts`, amps: `${stem}_amps`, watts: `${stem}_watts` }
}

export const OUTPUT_EMITTERS: NodeEmitters = {
  DarlingtonDriverOutput({ node, p, ln, boolExpr, pinSetupLines }) {
    // Each input is active-high. Latch it LOW before the pin becomes an output so
    // no load pulses on during reset or setup.
    const activeHigh = darlingtonActiveHigh(p.partId)
    if (activeHigh === null) return
    const [on, off] = activeHigh ? ['HIGH', 'LOW'] : ['LOW', 'HIGH']
    for (const [index, key] of darlingtonPinKeys().entries()) {
      const pin = sanitizePin(p[key], DARLINGTON_PIN_FALLBACKS[index])
      pinSetupLines.add(`  digitalWrite(${pin}, ${off});`)
      pinSetupLines.add(`  pinMode(${pin}, OUTPUT);`)
      ln(`  digitalWrite(${pin}, ${boolExpr(node.id, darlingtonChannelId(index))} ? ${on} : ${off});`)
    }
  },
  PwmDriverOutput({ node, id, p, ln, f, incoming, globalLines }) {
    // Only a wired channel is written, and only when its count moves past
    // ADC flicker (`_pcaChanged`), so a quiet graph leaves the bus quiet. The
    // chip is configured on first contact and again after any failed write,
    // retried once a second while it is absent.
    if (!globalLines.includes(PWM_DRIVER_HELPER_CPP[0])) globalLines.push(...PWM_DRIVER_HELPER_CPP)
    const spec = pwmDriverSpec(p.partId)
    const prescale = pwmDriverPrescale(p)
    if (!spec || prescale === null) return
    const address = formatPwmDriverAddress(pwmDriverAddress(p) ?? spec.defaultI2cAddress)
    const channels = Array.from({ length: spec.channels }, (_, channel) => channel)
      .filter((channel) => incoming.has(`${node.id}:${pwmDriverChannelId(channel)}`))
    ln(`  static bool _pwmReady_${id} = false, _pwmTried_${id} = false; static uint32_t _pwmT_${id} = 0;`)
    for (const channel of channels) {
      const c = `${id}_${channel}`
      ln(`  static uint16_t _pwmLast_${c} = 0xFFFF, _pwmHeld_${c} = 0xFFFF, _pwmSince_${c} = 0; static int8_t _pwmDir_${c} = 0;`)
    }
    ln(`  if (!_pwmReady_${id} && (!_pwmTried_${id} || millis() - _pwmT_${id} >= 1000)) {`)
    ln(`    _pwmTried_${id} = true; _pwmT_${id} = millis();`)
    ln(`    _pwmReady_${id} = _pcaBegin(${address}, ${prescale});`)
    if (channels.length) ln(`    ${channels.map((channel) => `_pwmLast_${id}_${channel} = 0xFFFF;`).join(' ')}`)
    ln('  }')
    for (const channel of channels) {
      const port = pwmDriverChannelId(channel)
      const c = `${id}_${channel}`
      const duty = `_pwmDuty_${c}`
      ln(`  if (_pwmReady_${id}) {`)
      ln(`    uint16_t ${duty} = (uint16_t)(${finiteClampCpp(f(port, port, 0))} * ${PWM_DRIVER_FULL_COUNT}.0f + 0.5f);`)
      ln(`    if (_pcaChanged(${duty}, _pwmLast_${c}, _pwmHeld_${c}, _pwmSince_${c}, _pwmDir_${c})) { if (_pcaSet(${address}, ${channel}, ${duty})) _pwmLast_${c} = ${duty}; else _pwmReady_${id} = false; }`)
      ln('  }')
    }
  },
  BuzzerOutput({ node, id, p, ln, f, boolExpr, pinSetupLines }) {
    // Latch the silent level before the pin becomes an output so reset and
    // setup do not chirp.
    const activeHigh = buzzerActiveHigh(p.partId)
    if (activeHigh === null) return
    const [on, off] = activeHigh ? ['HIGH', 'LOW'] : ['LOW', 'HIGH']
    const pin = sanitizePin(p.sigPin, BUZZER_PIN_FALLBACK)
    pinSetupLines.add(`  digitalWrite(${pin}, ${off});`)
    pinSetupLines.add(`  pinMode(${pin}, OUTPUT);`)
    if (!buzzerIsPassive(p.partId)) {
      ln(`  digitalWrite(${pin}, ${boolExpr(node.id, 'on')} ? ${on} : ${off});`)
      return
    }
    // A passive buzzer: tone() plays the square wave, noTone() rests the pin
    // low. Both are called only when the sound starts, stops or changes pitch,
    // because restarting the generator every frame would click. The pitch is
    // rounded and clamped as buzzerPitchHz does, and a NaN lands on the minimum.
    // On AVR, tone() takes over IRremote's receive timer, so a sketch with an
    // IR receiver hands the timer back when the tone stops (IRremote's own
    // remedy); FLS_IR_RECEIVER is defined exactly when the sketch has one.
    ln(`  { static bool _bzOn_${id} = false; static uint16_t _bzHz_${id} = 0;`)
    ln(`    float _bzP = ${f('pitch', 'pitchHz', BUZZER_PITCH_DEFAULT_HZ)};`)
    ln(`    uint16_t _bzWant = _bzP > ${BUZZER_PITCH_MAX_HZ}.0f ? ${BUZZER_PITCH_MAX_HZ} : (_bzP >= ${BUZZER_PITCH_MIN_HZ}.0f ? (uint16_t)(_bzP + 0.5f) : ${BUZZER_PITCH_MIN_HZ});`)
    ln(`    if (${boolExpr(node.id, 'on')}) {`)
    ln(`      if (!_bzOn_${id} || _bzWant != _bzHz_${id}) { tone(${pin}, _bzWant); _bzOn_${id} = true; _bzHz_${id} = _bzWant; }`)
    ln(`    } else if (_bzOn_${id}) {`)
    ln(`      noTone(${pin}); _bzOn_${id} = false;`)
    ln('#if defined(ARDUINO_ARCH_AVR) && defined(FLS_IR_RECEIVER)')
    ln('      FLS_IR_RECEIVER.restartTimer();')
    ln('#endif')
    ln('    } }')
  },
  CoolingFanOutput({ id, p, ln, f, v, setupLines, globalLines, nodes, incoming, props }) {
    const spec = coolingFanSpec(p.partId)
    if (!spec) return
    const plan = powerSwitchPwmPlan(esp32PwmChannels(nodes, incoming, props))
    const emit = {
      id,
      pwmPin: sanitizePin(p.pwmPin, COOLING_FAN_PWM_PIN_FALLBACK),
      tachPin: sanitizePin(p.tachPin, COOLING_FAN_TACH_PIN_FALLBACK),
      channel: plan.ledcChannels.get(`${id}:fan`) ?? 0,
      speedExpr: nanZeroCpp(f('speed', 'speed', 1)),
      rpmVar: v('rpm'),
      runningVar: v('running'),
      spec,
    }
    globalLines.push(...coolingFanGlobalCpp(emit))
    setupLines.push(...coolingFanSetupCpp(emit))
    for (const line of coolingFanLoopCpp(emit)) ln(line)
  },
  DFPlayerOutput({ node, id, p, ln, f, v, boolExpr, setupLines, globalLines }) {
    const spec = uartPlayerSpec(p.partId)
    if (!spec) return
    if (!globalLines.includes(DFPLAYER_HELPER_CPP[0])) globalLines.push(...DFPLAYER_HELPER_CPP)
    const emit = {
      id,
      rxPin: sanitizePin(p.uartRxPin, DFPLAYER_RX_PIN_FALLBACK),
      txPin: sanitizePin(p.uartTxPin, DFPLAYER_TX_PIN_FALLBACK),
      busyPin: sanitizePin(p.busyPin, DFPLAYER_BUSY_PIN_FALLBACK),
      playExpr: boolExpr(node.id, 'play'),
      nextExpr: boolExpr(node.id, 'next'),
      previousExpr: boolExpr(node.id, 'previous'),
      trackExpr: finiteOrCpp(f('track', 'track', 1)),
      volumeExpr: finiteOrCpp(f('volume', 'volume', 0.7)),
      playingVar: v('playing'),
      spec,
    }
    globalLines.push(...dfPlayerGlobalCpp(emit))
    setupLines.push(...dfPlayerSetupCpp(emit))
    for (const line of dfPlayerLoopCpp(emit)) ln(line)
  },
  // One DMX channel from each input, written into the packet of the line or
  // network universe it is sent on (codegen/peripherals/dmxSenderCpp.ts and
  // dmxNetworkSenderCpp.ts). A red, green or blue channel nothing is wired
  // into takes its part of a wired Colour; any other rests at the fixture
  // part's default byte. On the line with no transceiver to send through, or a
  // DMX node reading it, there is no packet to write.
  DmxFixture({ node, p, ln, f, incoming, nodes, colorExpr }) {
    const mode = dmxFixtureSendMode(p)
    if (mode === 'DMX line' && !dmxSentFixtures(nodes).some((fixture) => fixture.id === node.id)) return
    const universe = mode === 'DMX line' ? null : { protocol: mode as DmxNetworkProtocol, universe: dmxFixtureUniverse(p) }
    const slotCpp = (channel: number) => (universe ? dmxNetworkSlotCpp(universe, channel) : dmxSlotCpp(channel))
    const address = dmxFixtureAddress(p)
    const colour = incoming.has(`${node.id}:${DMX_FIXTURE_COLOUR_PORT}`) ? colorExpr(node.id, DMX_FIXTURE_COLOUR_PORT) : null
    for (const [index, channel] of dmxFixtureNodeChannels(node).entries()) {
      const slot = address + index
      if (slot > DMX_CHANNEL_COUNT) break
      ln(incoming.has(`${node.id}:${channel.id}`)
        ? `  ${slotCpp(slot)} = ${dmxLevelCpp(f(channel.id, channel.id, 0))};`
        : colour && channel.colour
          ? `  ${slotCpp(slot)} = ${colour}.${channel.colour};`
          : `  ${slotCpp(slot)} = ${channel.defaultByte};`)
    }
  },
  RelayOutput({ node, p, ln, boolExpr, pinSetupLines }) {
    // Idle level comes from the part. A mechanical module is active-low, so
    // the latch is HIGH before the pin becomes an output and reset does not
    // click the relay. An active-high phototriac board must sit LOW instead:
    // its transistor turns the load on at HIGH, including during reset.
    const activeHigh = relayActiveHigh(p.partId)
    const [energised, idle] = activeHigh ? ['HIGH', 'LOW'] : ['LOW', 'HIGH']
    const fallbacks = [5, 16, 17, 18, 19, 21, 22, 23]
    for (const [index, key] of relayPinKeys(p.partId).entries()) {
      // A channel on a GPIO expander rests at idle in the expander's own setup.
      if (!isPartPinRef(p[key])) {
        const pin = sanitizePin(p[key], fallbacks[index])
        pinSetupLines.add(`  digitalWrite(${pin}, ${idle});`)
        pinSetupLines.add(`  pinMode(${pin}, OUTPUT);`)
      }
      ln(`  ${digitalWriteCpp(p[key], fallbacks[index], `${boolExpr(node.id, `channel${index + 1}`)} ? ${energised} : ${idle}`)}`)
    }
  },
  PowerSwitchOutput({ node, id, p, ln, f, v, boolExpr, colorExpr, pinSetupLines, setupLines, incoming, edges, nodes, props, globalLines, i2cBusSelect }) {
    // Every channel is active-high: a HIGH pin turns its MOSFET on, through
    // the LR7843's optocoupler or straight into the Mosfetti's gate. Latch the
    // off level before enabling each output so no load pulses on during setup.
    const activeHigh = powerSwitchActiveHigh(p.partId)
    const [on, off] = activeHigh ? ['HIGH', 'LOW'] : ['LOW', 'HIGH']
    const hz = powerSwitchPwmHz(p.partId)
    const wired = (port: string) => incoming.has(`${node.id}:${port}`)
    const pinOf = (channel: PowerSwitchChannel) => sanitizePin(p[channel.pinKey], POWER_SWITCH_PIN_FALLBACKS[channel.index])
    // Dimmed: the same gate and level rule as the preview (powerSwitchGate,
    // powerSwitchLoad), carried by PWM at the part's frequency.
    const pwm = (channel: PowerSwitchChannel, pwmHz: number, gateExpr: string, levelExpr: string) => {
      const plan = powerSwitchPwmPlan(esp32PwmChannels(nodes, incoming, props))
      const helper = powerSwitchPwmHelperCpp(plan.sharedHz)
      if (!globalLines.includes(helper)) globalLines.push(helper)
      const emit = {
        id: channel.index === 0 ? id : `${id}_${channel.index + 1}`,
        pin: pinOf(channel),
        channel: plan.ledcChannels.get(`${node.id}:${channel.index}`) ?? 0,
        hz: pwmHz,
        activeHigh,
        gateExpr,
        levelExpr,
      }
      for (const line of powerSwitchPwmSetupCpp(emit)) pinSetupLines.add(line)
      return powerSwitchPwmLoopCpp(emit)
    }
    // An RGB strip on the first three channels: one gate, and each channel's
    // level is its colour component scaled by Brightness (powerSwitchRgbLevels).
    // The colour is read once a frame; a strip that can never light reads none.
    if (hz !== null && powerSwitchRgb(p)) {
      const gateExpr = wired('on') ? boolExpr(node.id, 'on') : String(POWER_SWITCH_RGB_SIGNAL_PORTS.some(wired))
      const strip = powerSwitchChannels(p.partId).slice(0, POWER_SWITCH_RGB_COMPONENTS.length)
      const field = powerSwitchRgbColor(p.color)
      ln(`  { // Power Switch: RGB strip`)
      if (gateExpr !== 'false') {
        ln(`    CRGB _c=${colorExpr(node.id, 'color', `CRGB(${field.r}, ${field.g}, ${field.b})`)}; float _br=constrain(${nanZeroCpp(f('brightness', 'brightness', 1))},0.0f,1.0f);`)
      }
      for (const [index, channel] of strip.entries()) {
        for (const line of pwm(channel, hz, gateExpr, `_c.${POWER_SWITCH_RGB_COMPONENTS[index]}/255.0f*_br`)) ln(`  ${line}`)
      }
      ln(`  }`)
    }
    for (const channel of powerSwitchSeparateChannels(p)) {
      const pin = pinOf(channel)
      const levelWired = wired(channel.level)
      if (hz === null || !powerSwitchChannelDims(p, channel, wired)) {
        pinSetupLines.add(`  digitalWrite(${pin}, ${off});`)
        pinSetupLines.add(`  pinMode(${pin}, OUTPUT);`)
        ln(`  digitalWrite(${pin}, ${boolExpr(node.id, channel.on)} ? ${on} : ${off});`)
        continue
      }
      const gateExpr = wired(channel.on) ? boolExpr(node.id, channel.on) : String(levelWired)
      for (const line of pwm(channel, hz, gateExpr, f(channel.level, channel.level, 1))) ln(line)
    }
    // A protected switch: its current limit is written in setup, before the
    // loop above can raise EN, and Fault and Power Good are read only while a
    // wire takes them, so a switch nobody watches carries neither read.
    const protection = protectedSwitchSpec(p.partId)
    const limit = protectedSwitchLimit(p)
    const read = (port: string) => edges.some((edge) => edge.source === node.id && edge.sourceHandle === port)
    if (!protection || !limit) {
      // A bare MOSFET board has no flags. A wire left on Fault or Power Good
      // after a board swap still reaches its reader, so it reads false, as the
      // preview's missing output does; validation refuses the upload and
      // names the wire (`protectedSwitchValidationIssues`).
      for (const port of ['fault', 'powerGood']) if (read(port)) ln(`  bool ${v(port)} = false;`)
      return
    }
    if (!globalLines.includes(PROTECTED_SWITCH_LIMIT_HELPER_CPP[0])) globalLines.push(...PROTECTED_SWITCH_LIMIT_HELPER_CPP)
    const emit = {
      // A fixed word rather than the node's label: user text never reaches the sketch here.
      label: 'Protected switch',
      address: protection.currentLimit.i2cAddress,
      code: limit.code,
      nominalA: limit.nominalA,
      faultPin: read('fault') ? sanitizePin(p.faultPin, PROTECTED_SWITCH_FAULT_PIN_FALLBACK) : null,
      faultActiveLow: protection.faultActiveLow,
      powerGoodPin: read('powerGood') ? sanitizePin(p.powerGoodPin, PROTECTED_SWITCH_POWER_GOOD_PIN_FALLBACK) : null,
      faultVar: v('fault'),
      powerGoodVar: v('powerGood'),
    }
    // Behind an I2C multiplexer, the limit's one write opens the channel first.
    const bus = i2cBusSelect(node)
    setupLines.push(...(bus ? [`  ${bus}`] : []), protectedSwitchSetupCpp(emit))
    for (const line of protectedSwitchPinSetupCpp(emit)) pinSetupLines.add(line)
    for (const line of protectedSwitchLoopCpp(emit)) ln(line)
  },
  InfoDisplay({ node, id, p, ln, ledStatusEmit, bootTitle, bootDevice, incoming, nodeMap, intProp, boolExpr, setupLines, infoDisplays, boardLink, i2cBusSelect }) {
    // One content input, and a normal sketch has exactly one source it can
    // answer for: an RTC. A player or a slideshow plugged in here builds a
    // different generator, which validation reports before upload; the
    // panel draws its waiting screen rather than a blank one. One that
    // arrives over a board link is answered from the fields it carries.
    const displayUp = incoming.get(`${node.id}:display`)
    const displaySource = displayUp && nodeMap.get(displayUp.srcId)
    const linked = linkedDisplayOf(boardLink, displaySource)
    const kind = linked?.kind ?? (displaySource
      ? DISPLAY_SOURCE_NODE_TYPES[String(displaySource.data.nodeType ?? '')]
      : undefined)
    const clockExpr = linked ? linked.clockExpr : kind === 'clock' && displayUp
      ? `n_${safeId(displayUp.srcId)}_dateTime`
      : null
    // A Pattern Browser pictures a collection from tables only the sending
    // board has, so a linked slideshow draws the waiting screen here.
    const answerable = sketchAnswersDisplayKind(kind, !!linked) && !(linked && kind === 'slideshow')
    const field = (fieldId: string) => linked?.fields[fieldId]
    const controller = oledControllerForProps(p)
    const transport = oledTransportForProps(p)
    const emit: InfoDisplayEmit = {
      id,
      controller: controller?.id ?? OLED_CONTROLLERS.SH1106.id,
      transport,
      csPin: intProp(p.csPin, 5, 0, MAX_PIN_NUMBER),
      dcPin: intProp(p.dcPin, 16, 0, MAX_PIN_NUMBER),
      resetPin: intProp(p.resetPin, 17, 0, MAX_PIN_NUMBER),
      sckPin: intProp(p.sckPin, 18, 0, MAX_PIN_NUMBER),
      mosiPin: intProp(p.mosiPin, 23, 0, MAX_PIN_NUMBER),
      address: asOledAddress(p.i2cAddress),
      width: controller?.width ?? OLED_CONTROLLERS.SH1106.width,
      height: controller?.height ?? OLED_CONTROLLERS.SH1106.height,
      columnOffset: columnOffsetFor(controller),
      segmentRemap: oledRotationCommands(asOledRotation(p.oledRotation)).segmentRemap,
      comScan: oledRotationCommands(asOledRotation(p.oledRotation)).comScan,
      layout: kind && answerable ? infoLayoutForKind(kind) : 'Waiting',
      powerMonitor: kind === 'powerMonitor'
        ? (linked ? linkedPowerMonitor(linked) : powerMonitorExpressions(displayUp?.srcId)) : undefined,
      ledStatus: kind === 'ledOutput' && !linked ? ledStatusEmit(displaySource) : undefined,
      enabledExpr: incoming.get(`${node.id}:enabled`)
        ? boolExpr(node.id, 'enabled')
        : (p.enabled === false ? 'false' : 'true'),
      ...(linked && answerable ? { waitingExpr: `!${linked.upExpr}` } : {}),
      titleExpr: field('title') ?? null,
      line2Expr: null,
      valueExpr: field('elapsed') ?? '0.0f',
      progressExpr: field('progress') ?? '0.0f',
      playingExpr: field('playing') ?? 'false',
      volumeExpr: field('volume') ?? '0.0f',
      durationExpr: field('duration') ?? '0.0f',
      dateTimeExpr: clockExpr,
      boot: { project: bootTitle, device: bootDevice },
      ...(transport === 'i2c' ? { busSelect: i2cBusSelect(node) ?? undefined } : {}),
    }
    infoDisplays.push(emit)
    for (const line of infoDisplaySetupCpp(emit)) setupLines.push(line)
    for (const line of infoDisplayLoopCpp(emit)) ln(line)
  },
  TransportDisplay({ node, id, p, ln, ledStatusEmit, nodes, edges, opts, incoming, nodeMap, intProp, nativeMultiRender, boolExpr, customDisplaySamples, customDisplayPublication, setupLines, globalLines, needsDisplayText, tftDisplays, playerControlNodes, tftTouches, emitTelemetry, customDisplays, customDisplayPanels, customDisplayOwners, hasExplicitAudioInput, boardLink }) {
    // A panel draws its screen design when it has one, and one of the
    // fixed layouts otherwise (see
    // docs/design/displays.md#panel-ownership).
    // The design is named by the panel's `displayId`. Widget ports stay on
    // this panel. The LVGL screen and widget objects use the document id
    // while one panel shows the design, and this panel's id when another
    // panel shows it too, so two glasses do not declare one symbol twice.
    // Image bytes stay under the document id and are emitted once. The
    // physical driver — struct instance, SPI pins, LVGL display object —
    // is keyed by this panel's id. Call order matters: the panel's setup
    // lines must precede the document's, since LVGL creates widgets
    // against whichever display was most recently made the default.
    const documentId = shownDesignId(p)
    const document = documentId ? opts.displayDocuments?.[documentId] : undefined
    // Fixed layouts format their own fields. Only a screen design's Numeric
    // Readout or Arc Gauge calls the shared graph number formatter; Text and
    // Timecode use the LVGL runtime's own helpers.
    if (document?.widgets.some((widget) => displayWidgetFormatsNumber(widget.type))) {
      needsDisplayText.number = true
    }
    // What this sketch can answer for a bound widget: a clock, and the
    // LED output it is driving. Not a player or a slideshow — one of those
    // in a normal sketch renders as a black fill, so its fields are the
    // same blanks the fixed layouts below leave.
    const panelDisplayUp = incoming.get(`${node.id}:display`)
    // A display that arrives over a board link answers from the fields it
    // carries, a player's or a slideshow's included: they arrive rather than
    // being computed here.
    const panelLinked = linkedDisplayOf(boardLink, panelDisplayUp ? nodeMap.get(panelDisplayUp.srcId) : undefined)
    const panelSourceKind = panelLinked?.kind ?? (panelDisplayUp
      ? DISPLAY_SOURCE_NODE_TYPES[String(nodeMap.get(panelDisplayUp.srcId)?.data.nodeType ?? '')]
      : null)
    const panelClockExpr = panelSourceKind === 'clock' && panelDisplayUp
      ? `n_${safeId(panelDisplayUp.srcId)}_dateTime`
      : null
    // The other source a normal sketch can fill a bound widget from: the
    // fixture this sketch is driving, read the same way the fixed LED
    // Status layout above reads it.
    const panelLedStatus = panelSourceKind === 'ledOutput' && panelDisplayUp
      ? ledStatusEmit(nodeMap.get(panelDisplayUp.srcId))
      : null

    if (document && customDisplayOwners.has(node.id)) {
      // One glass, one symbol stem. Shared drawings use the panel id;
      // a drawing one panel shows keeps the document id existing sketches name.
      const instanceId = safeId(displayRuntimeId(node.id, documentId, nodes))
      const assetStem = safeId(documentId)
      const ports = displayDocumentPorts(document)
      const widgetInputExpr = (up: { srcId: string; srcPort: string } | undefined, dataType: string | undefined, portId?: string): string | null => {
        if (!up) return null
        // Live audio is the sketch's own 32-bin spectrum, not a wire value;
        // with no audio engine there is nothing to read and the widget stays empty.
        if (dataType === 'audio') return portId && hasExplicitAudioInput(node.id, portId) ? '_audioSpectrum' : null
        const varExpr = `n_${safeId(up.srcId)}_${safeId(up.srcPort)}`
        if (dataType === 'color') {
          return `(((uint32_t)(${varExpr}).r << 16) | ((uint32_t)(${varExpr}).g << 8) | (uint32_t)(${varExpr}).b)`
        }
        return varExpr
      }
      const bindingsByWidget: Record<string, CustomDisplayLvglBinding[]> = {}
      for (const port of ports.inputs) {
        const parsed = parseDisplayWidgetPortId(port.id)
        if (!parsed) continue
        const up = incoming.get(`${node.id}:${port.id}`)
        const expr = widgetInputExpr(up, port.dataType, port.id)
        if (expr === null) continue
        // A wire from another board is current only while that board is heard.
        const upNode = up ? nodeMap.get(up.srcId) : undefined
        const linkProps = upNode && boardLink ? boardLinkPropertiesOf(upNode) : null
        const live = linkProps && boardLink ? boardLinkUpExpr(boardLink, linkProps.senderBoardId) : undefined
        const bindings = bindingsByWidget[parsed.widgetId] ?? (bindingsByWidget[parsed.widgetId] = [])
        bindings.push({ role: parsed.role, expression: expr, ...(live ? { live } : {}) })
      }
      /*
       * Widgets reading the panel's own source rather than a cable.
       *
       * A normal sketch can answer for a clock and for the fixture it
       * drives. Not a player: one in a normal sketch renders as a black
       * fill, so its fields are the same blanks the fixed layouts above
       * already leave. A field this sketch has no reading for is reported
       * by name rather than filled in.
       */
      const sourceExpressions = panelLinked
        ? (panelLinked.clockExpr ? normalSketchSourceExpressions(panelLinked.clockExpr) : panelLinked.fields)
        : normalSketchSourceExpressions(
          panelClockExpr, panelLedStatus,
          panelSourceKind === 'powerMonitor' ? powerMonitorExpressions(panelDisplayUp?.srcId) : null,
        )
      for (const bound of resolveBoundWidgets(p.widgetSources, sourceExpressions).bindings) {
        const bindings = bindingsByWidget[bound.widgetId] ?? (bindingsByWidget[bound.widgetId] = [])
        bindings.push({
          role: bound.role as CustomDisplayLvglBinding['role'], expression: bound.expression,
          ...(panelLinked ? { live: panelLinked.upExpr } : {}),
        })
      }

      /*
       * What each control reads before anyone touches it.
       *
       * A widget's value is runtime state the document does not store, so
       * a build started every control at zero: a slider wired to an LED
       * output's brightness reported 0 and the strip stayed dark, on a
       * panel that may not even be fitted yet. The app seeds a new control
       * from the property it drives for exactly this reason
       * (`connectTouchControl`), and this is that same value reaching
       * firmware — read through the one panel-to-Touch-to-edge walk rather
       * than a second opinion about which wire a widget is on.
       */
      const initialValues: Record<string, number | boolean> = {}
      for (const [widgetId, controlEdge] of displayControlEdges(documentId, nodes, edges, node.id)) {
        const target = nodeMap.get(controlEdge.target)
        const key = controlEdge.targetHandle ?? ''
        if (!target || !key) continue
        const driven = propertyInputsFor(target.data.nodeType)
          .find((port) => port.id === key)?.propertyKey ?? key
        const current = (target.data.properties as Record<string, unknown>)[driven]
        if (typeof current === 'number' && Number.isFinite(current)) initialValues[widgetId] = current
        else if (typeof current === 'boolean') initialValues[widgetId] = current
      }

      const custom: CustomDisplayLvglEmit = {
        id: instanceId,
        ...(assetStem === instanceId ? {} : { assetId: assetStem }),
        document,
        bindings: bindingsByWidget,
        // Keyed by the design, because the artwork belongs to the screen
        // rather than to the glass it happens to be drawn on.
        assets: opts.customDisplayAssets?.[documentId],
        initialValues,
        // The panel's Screen input, when the design has screens to choose
        // and something chooses between them.
        ...(() => {
          const screenExpr = widgetInputExpr(incoming.get(`${node.id}:${DISPLAY_SCREEN_INPUT_ID}`), 'float')
          return screenExpr ? { screenExpr } : {}
        })(),
      }
      const touchNode = nodes.find((entry) => entry.data.nodeType === 'TouchInput'
        && String((entry.data.properties as Record<string, unknown>).panelId ?? '') === node.id)
      const touchProps = (touchNode?.data.properties ?? {}) as Record<string, unknown>
      const panel = customDisplayPanelFromProps(id, p, touchProps)
      panel.manualTouch = true
      panel.telemetry = emitTelemetry
      // The same Enabled the fixed layouts below already honour. Without
      // it this arm emitted setup, touch sampling and publication whatever
      // the panel's switch said, so turning a custom screen off produced
      // byte-for-byte identical firmware.
      panel.enabledExpr = incoming.get(`${node.id}:enabled`)
        ? boolExpr(node.id, 'enabled')
        : (p.enabled === false ? 'false' : 'true')
      const gate = `_cdPanelOn_${panel.id}`
      customDisplays.push(custom)
      // A dark panel invalidates nothing, so LVGL redraws nothing and the
      // bus stays quiet; re-enabling resumes from the image already on it.
      customDisplayPublication.push(
        ...(panel.enabledExpr === 'true'
          ? customDisplayLvglLoopCpp(custom)
          : [`  if (${gate}) {`, ...customDisplayLvglLoopCpp(custom).map((line) => `  ${line}`), `  }`]),
      )

      for (const port of ports.outputs) {
        const parsed = parseDisplayWidgetPortId(port.id)
        if (!parsed) continue
        const expr = customDisplayLvglOutputExpression(custom, parsed.widgetId)
        if (expr === null) continue
        // A Colour Picker's colour is a CRGB, as every colour wire is here; a
        // Text Entry's text is the runtime's own bounded buffer.
        const cppType = port.dataType === 'bool' ? 'bool'
          : port.dataType === 'color' ? 'CRGB'
            : port.dataType === 'string' ? 'const char *'
              : 'float'
        if (!touchNode) continue
        // Named for the Touch node, because that is the node a wire leaves:
        // the panel draws the widget, but the touch surface publishes the
        // control value.
        const name = `n_${safeId(touchNode.id)}_${safeId(port.id)}`
        const rest = cppType === 'bool' ? 'false' : cppType === 'CRGB' ? 'CRGB::Black' : cppType === 'const char *' ? '""' : '0.0f'
        // A control nobody can touch reports its rest value rather than
        // the position its finger left it in.
        const value = panel.enabledExpr === 'true' ? expr : `${gate} ? (${expr}) : ${rest}`
        if (nativeMultiRender) globalLines.push(`static ${cppType} ${name};`)
        customDisplaySamples.push(`  ${nativeMultiRender ? '' : `${cppType} `}${name} = ${value};`)
      }

      customDisplayPanels.push(panel)
      setupLines.push(...customDisplayPanelSetupCpp(panel), ...customDisplayLvglSetupCpp(custom))
      // Emitted at this node's own place in the walk, so a wired Enabled
      // has been computed by the time it is read.
      for (const line of customDisplayPanelEnableCpp(panel)) ln(line)
      // The design's role-stamped controls, on the Touch node's Controls:
      // the same bundle the preview builds, from the samples above. The
      // topological walk already orders this node ahead of any reader,
      // since a Touch node's edges are credited to its panel.
      if (touchNode && edges.some((e) => e.source === touchNode.id && e.sourceHandle === 'controls')) {
        const touchId = safeId(touchNode.id)
        const outputs = new Map(ports.outputs.map((port) => [port.id, port]))
        for (const line of playerControlsServiceCpp(designControlBundleEmit(
          touchId, `n_${touchId}_controls`,
          designControlBundle(node, document, nodes, edges, touchNode.id),
          (portId) => (outputs.has(portId) ? `n_${touchId}_${safeId(portId)}` : null),
          (widgetId) => customDisplayLvglTapExpression(custom, widgetId),
        ))) ln(line)
        playerControlNodes.push(touchId)
      }
      return
    }

    // Fixed layouts, from `display`. A normal sketch answers for a clock
    // the same way the OLED does — the wired RTCInput's own
    // `_RtcDateTimeValue` — and for nothing else; wiring arbitrary
    // readings onto a panel is what a wired Custom Display is for above,
    // not a fixed layout's job.
    const displayUp = incoming.get(`${node.id}:display`)
    const displaySource = displayUp && nodeMap.get(displayUp.srcId)
    const linked = linkedDisplayOf(boardLink, displaySource)
    const kind = linked?.kind ?? (displaySource
      ? DISPLAY_SOURCE_NODE_TYPES[String(displaySource.data.nodeType ?? '')]
      : undefined)
    const clockExpr = linked ? linked.clockExpr : kind === 'clock' && displayUp
      ? `n_${safeId(displayUp.srcId)}_dateTime`
      : null
    const field = (fieldId: string) => linked?.fields[fieldId]
    const layout: TransportDisplayLayout = asTransportDisplayLayout(p.tftLayout) === 'Diagnostics'
      ? 'Diagnostics'
      // Deliberately not narrowed to the kinds a normal sketch can fill.
      // A colour panel's layout carries touch regions as well as content,
      // and Fixed Transport's finger-sized buttons driving a Juggle in a
      // player-less sketch is a supported shape: the rows read blank and
      // the glass still works.
      : (kind ? transportLayoutForKind(kind, p.tftLayout) : null) ?? 'Waiting'
    const controller = requireTftController(p)
    const rotation = asTftRotation(p.tftRotation)
    // A panel can read touch without naming a digitiser: a bare resistive
    // sheet has no controller at all, so asking only for one read this
    // board as having no touch and emitted the panel without its read.
    const touchCapable = displayHasTouch(String(p.partId ?? ''))
    const diagnosticTouch = layout === 'Diagnostics' && touchCapable
    const touchNode = touchCapable
      ? nodes.find((entry) => entry.data.nodeType === 'TouchInput'
        && String((entry.data.properties as Record<string, unknown>).panelId ?? '') === node.id)
      : undefined
    // A design set aside for this fixed layout keeps its wires; whatever
    // they feed reads the widgets at rest, the value a switched-off
    // panel's controls report. Declared only where something reads them.
    const restingTouch = nodes.find((entry) => entry.data.nodeType === 'TouchInput'
      && String((entry.data.properties as Record<string, unknown>).panelId ?? '') === node.id)
    if (restingTouch && String(p.displayId ?? '')) {
      for (const port of (restingTouch.data.outputs as { id: string; dataType?: string }[] | undefined) ?? []) {
        if (parseDisplayWidgetPortId(port.id)?.role !== 'out') continue
        if (!edges.some((e) => e.source === restingTouch.id && e.sourceHandle === port.id)) continue
        ln(port.dataType === 'bool'
          ? `  bool n_${safeId(restingTouch.id)}_${safeId(port.id)} = false;`
          : port.dataType === 'string'
            ? `  const char *n_${safeId(restingTouch.id)}_${safeId(port.id)} = "";`
            : `  float n_${safeId(restingTouch.id)}_${safeId(port.id)} = 0.0f;`)
      }
    }
    const directVars: Record<string, { variable: string; dataType: 'bool' | 'float' }> = {}
    if (touchNode) {
      const touchId = safeId(touchNode.id)
      for (const edge of edges) {
        if (edge.source !== touchNode.id) continue
        const action = edge.sourceHandle as TransportTouchAction
        if (!action || !TRANSPORT_TOUCH_ACTION_TYPES[action]) continue
        const dataType = TRANSPORT_TOUCH_ACTION_TYPES[action]
        const varName = `n_${touchId}_${safeId(action)}`
        if (directVars[action]) continue
        directVars[action] = { variable: varName, dataType }
      }
    }
    // A panel samples touch when Diagnostics needs raw coordinates, when
    // the Controls bundle is wired, or when a fixed-layout action is wired
    // directly. The listening is no longer done through a port on the panel
    // — a display has no outputs — so the question is whether the Touch
    // node sharing this module has any of those outputs wired. The pins are
    // still the panel's, because the digitiser's lines are wiring on this
    // module.
    const publishesControls = Boolean(touchNode
      && edges.some((e) => e.source === touchNode.id && e.sourceHandle === 'controls'))
    const publishesDirectControls = Object.keys(directVars).length > 0
    const emit: TftDisplayEmit = {
      id,
      controller,
      rotation,
      layout,
      csPin: intProp(p.csPin, 5, 0, MAX_PIN_NUMBER),
      dcPin: intProp(p.dcPin, 16, 0, MAX_PIN_NUMBER),
      resetPin: intProp(p.resetPin, 17, 0, MAX_PIN_NUMBER),
      sckPin: intProp(p.sckPin, 18, 0, MAX_PIN_NUMBER),
      mosiPin: intProp(p.mosiPin, 23, 0, MAX_PIN_NUMBER),
      // A line the fitted module does not have is not wired, whatever the
      // property still holds from another module. The XC4630 has no BL pin
      // at all, and emitting the stored default put its backlight on the
      // same GPIO as a data line - a collision no pin check could see,
      // because an ungated property is never claimed in the first place.
      backlightPin: transportDisplayPinKeysForProps(p).includes('backlightPin')
        ? intProp(p.backlightPin, 4, 0, MAX_PIN_NUMBER)
        : NO_PIN,
      enabledExpr: incoming.get(`${node.id}:enabled`)
        ? boolExpr(node.id, 'enabled')
        : (p.enabled === false ? 'false' : 'true'),
      dateTimeExpr: clockExpr,
      // A player screen is not answerable in a normal sketch, so these
      // are the blanks Waiting/Clock/Diagnostics never read. They stay on
      // the emit type rather than becoming optional because the two
      // template generators do fill them.
      titleExpr: null,
      artistExpr: null,
      patternNameExpr: null,
      elapsedExpr: '0.0f',
      durationExpr: '0.0f',
      progressExpr: '0.0f',
      playingExpr: 'false',
      volumeExpr: '0.0f',
      patternIndexExpr: '0.0f',
      patternCountExpr: '0.0f',
      powerMonitor: kind === 'powerMonitor'
        ? (linked ? linkedPowerMonitor(linked) : powerMonitorExpressions(displayUp?.srcId)) : undefined,
      ledStatus: kind === 'ledOutput' && !linked ? ledStatusEmit(displaySource) : undefined,
      diagnosticTouch,
      ...(linked ? linkedTransportFields(linked, field) : {}),
    }
    // No artwork table here. Now Playing is a player screen and a player
    // in a normal sketch renders as a black fill, so this generator can
    // never resolve that layout — the two template generators bake and
    // emit the pictures instead.
    // Which bus this module speaks, and - for a bare sheet - which of its
    // own lines the read borrows. Both come from the part rather than from
    // anything the graph says, because they are facts about the module.
    const tftTransport = tftTransportForProps(p)
    if (tftTransport === 'parallel') {
      emit.parallel = {
        dataPins: Array.from({ length: 8 }, (_, bit) =>
          intProp(p[`d${bit}Pin`], bit, 0, MAX_PIN_NUMBER)),
        wrPin: intProp(p.wrPin, 33, 0, MAX_PIN_NUMBER),
        rdPin: intProp(p.rdPin, 34, 0, MAX_PIN_NUMBER),
      }
    }
    tftDisplays.push(emit)
    if (diagnosticTouch || publishesControls || publishesDirectControls) {
      const touchProps = (touchNode?.data.properties ?? {}) as Record<string, unknown>
      const touch: TftTouchEmit = {
        id, controller, rotation, layout, enabledExpr: `_tftOn_${id}`,
        telemetry: emitTelemetry,
        touch: {
          ...xptTouchPinsForProps(p),
          // Calibration belongs to the glass, so it is read from the Touch
          // node when there is one. A panel showing its own Diagnostics
          // screen with no Touch node beside it still needs bounds, and
          // falls back to the library defaults.
          // Oriented, not raw: a reversed axis is emitted as a descending
          // span so the firmware's one linear map covers both directions.
          ...emittedTouchBounds(touchProps),
        },
        // The electrode map names which panel property plays each role, so
        // the four are read from the panel - they are its lines, borrowed.
        ...(tftTransport === 'parallel'
          ? {
            resistive: {
              xpPin: intProp(p[PARALLEL_TOUCH_ELECTRODES.xp], 7, 0, MAX_PIN_NUMBER),
              xmPin: intProp(p[PARALLEL_TOUCH_ELECTRODES.xm], 9, 0, MAX_PIN_NUMBER),
              ypPin: intProp(p[PARALLEL_TOUCH_ELECTRODES.yp], 5, 0, MAX_PIN_NUMBER),
              ymPin: intProp(p[PARALLEL_TOUCH_ELECTRODES.ym], 8, 0, MAX_PIN_NUMBER),
            },
          }
          : {}),
      }
      tftTouches.push(touch)
      setupLines.push(...tftTouchSetupCpp(touch))
      for (const { variable, dataType } of Object.values(directVars)) {
        if (dataType === 'bool') {
          ln(`  bool ${variable} = false;`)
        } else {
          ln(`  float ${variable} = 0.0f;`)
        }
      }
      if (publishesControls && touchNode) {
        // Named for the Touch node, because that is what downstream reads:
        // the bundle is this glass's output, and the panel is only where
        // the digitiser happens to be wired.
        const touchId = safeId(touchNode.id)
        const bundle = `n_${touchId}_controls`
        playerControlNodes.push(touchId)
        ln(`  PlayerControlsValue ${bundle};`)
        const sink = publishesDirectControls
          ? { kind: 'bundleDirect' as const, variable: bundle, variables: directVars }
          : { kind: 'bundle' as const, variable: bundle }
        for (const line of tftTouchServiceCpp(touch, sink)) ln(line)
      } else if (publishesDirectControls) {
        for (const line of tftTouchServiceCpp(touch, { kind: 'direct', variables: directVars })) ln(line)
      } else {
        for (const line of tftTouchServiceCpp(touch)) ln(line)
      }
    }
    for (const line of tftDisplaySetupCpp(emit)) setupLines.push(line)
    for (const line of tftDisplayLoopCpp(emit)) ln(line)
  },
  SegmentDisplay({ node, id, p, ln, ledStatusEmit, incoming, nodeMap, intProp, boolExpr, setupLines, segmentDisplays, boardLink }) {
    // Same one input as the OLED, same one source a normal sketch has, or
    // the fields a board link carries.
    const displayUp = incoming.get(`${node.id}:display`)
    const displaySource = displayUp && nodeMap.get(displayUp.srcId)
    const linked = linkedDisplayOf(boardLink, displaySource)
    const segKind = linked?.kind ?? (displaySource
      ? DISPLAY_SOURCE_NODE_TYPES[String(displaySource.data.nodeType ?? '')]
      : undefined)
    const segClockExpr = linked ? linked.clockExpr : segKind === 'clock' && displayUp
      ? `n_${safeId(displayUp.srcId)}_dateTime`
      : null
    const segAnswerable = sketchAnswersDisplayKind(segKind, !!linked)
    // Elapsed seconds from a player, the running pattern from a slideshow.
    const segValue = linked ? linked.fields[segKind === 'slideshow' ? 'patternIndex' : 'elapsed'] : undefined
    const segCtl = segmentControllerFor(partById(String(p.partId ?? ''))?.display?.controller)
    const isMax = segCtl.id === 'MAX7219'
    const isI2c = segmentControllerIsI2c(segCtl)
    const emit: SegmentDisplayEmit = {
      id,
      controller: isI2c ? 'HT16K33' : isMax ? 'MAX7219' : 'TM1637',
      digits: segCtl.digits,
      clkPin: intProp(p.clkPin, 18, 0, MAX_PIN_NUMBER),
      // An I2C module has no data pin: the field carries its address.
      dataPin: isI2c ? segmentI2cAddress(p) ?? SEGMENT_I2C_ADDRESSES[0]
        : isMax ? intProp(p.dinPin, 19, 0, MAX_PIN_NUMBER) : intProp(p.dioPin, 19, 0, MAX_PIN_NUMBER),
      csPin: intProp(p.csPin, 21, 0, MAX_PIN_NUMBER),
      brightness: clampSegmentBrightness(p.brightness, segCtl),
      mode: segKind && segAnswerable ? segmentModeForKind(segKind) : 'Waiting',
      powerMonitor: segKind === 'powerMonitor'
        ? (linked ? linkedPowerMonitor(linked) : powerMonitorExpressions(displayUp?.srcId)) : undefined,
      ledStatus: segKind === 'ledOutput' && !linked ? ledStatusEmit(displaySource) : undefined,
      ...(linked && segAnswerable ? { waitingExpr: `!${linked.upExpr}` } : {}),
      showColon: p.showColon !== false,
      valueExpr: segValue ?? '0.0f',
      dateTimeExpr: segClockExpr,
      enabledExpr: incoming.get(`${node.id}:enabled`)
        ? boolExpr(node.id, 'enabled')
        : (p.enabled === false ? 'false' : 'true'),
    }
    segmentDisplays.push(emit)
    for (const line of segmentDisplaySetupCpp(emit)) setupLines.push(line)
    for (const line of segmentDisplayLoopCpp(emit)) ln(line)
  },
  MatrixOutput({ node, id, ln, srcBuf, outputRuntimeEmit, incoming, nodeMap, isMirrorOf, multipleOutputs, nativeMultiRender, width, height, hw, isHub75, hub75Hw, xyTable, ss, rs, shape, physLeds, outputConfigs, aliasedTerminalId, pressButton, stereoVuMeters, playerControlNodes, ledLatchOutputs }) {
    const mirrorOf = isMirrorOf(node)
    if (mirrorOf) {
      const leader = nodeMap.get(mirrorOf)
      ln(`  // ${cppComment(String(node.data.label ?? 'LED output'))} is wired in parallel with`)
      ln(`  // ${cppComment(String(leader?.data.label ?? 'the first output'))} on the same pin — same wire, same pixels.`)
      return
    }
    const multiRoute = multipleOutputs
      ? outputConfigs.find((candidate) => candidate.id === node.id)!
      : null
    if (nativeMultiRender && multiRoute) {
      ln(`  if constexpr (RENDER_PASS == ${multiRoute.passIndex}) {`)
    }
    // Before anything reads _ledOn_/_ledLevel_ below. Topological order
    // puts the node that built the bundle earlier in the same loop body,
    // so it is a local in scope here.
    const directActionPorts = ['ledToggle', 'brightnessUp', 'brightnessDown'] as const
    const directButtons = directActionPorts
      .filter((port) => incoming.has(`${node.id}:${port}`))
      .map((port) => pressButton(node.id, port, port !== 'ledToggle'))
    if (directButtons.length > 0) {
      const directId = `${id}_direct`
      const variable = `n_${directId}_controls`
      for (const line of playerControlsServiceCpp({
        id: directId,
        variable,
        upstream: null,
        buttons: directButtons,
        volumeExpr: null,
        brightnessExpr: null,
        patternPositionExpr: null,
        // The preview's settings: a contact is debounced, and pressButton
        // marks a computed source to skip it (state/player/pressSource.ts).
        settings: normalizeButtonEdgeSettings({}),
        volumeStep: 0.05,
        brightnessStep: 0.05,
      })) ln(line)
      playerControlNodes.push(directId)
      if (!ledLatchOutputs.includes(id)) ledLatchOutputs.push(id)
      for (const line of ledOutputLatchCpp({ id, controls: variable })) ln(line)
    }
    const controlsWire = incoming.get(`${node.id}:controls`)
    if (controlsWire) {
      if (!ledLatchOutputs.includes(id)) ledLatchOutputs.push(id)
      for (const line of ledOutputLatchCpp({
        id, controls: `n_${safeId(controlsWire.srcId)}_${safeId(controlsWire.srcPort)}`,
      })) ln(line)
    }
    const src = srcBuf('frame')
    if (isHub75) {
      for (const line of hub75OutputRuntimeCpp(outputRuntimeEmit(node, '', ''), hw.brightness)) ln(line)
      if (!src) {
        ln(`  dma_display->clearScreen();`)
      } else {
        for (const line of hub75BlitRowsCpp(hub75Hw!, `${src}[_y * WIDTH + _x]`)) ln(line)
      }
      return
    }
    if (multipleOutputs) {
      const route = multiRoute!
      const leds = `leds_${route.safeId}`
      // Gamma here; the Board's level follows at show time (FastLED.setBrightness).
      const post = ledOutputGammaPixelCpp(ledOutputGammaExpr(node.data.properties))
      const xy = route.xyTable ? `XY_${route.safeId}(_x, _y)` : `_y * ${route.width} + _x`
      if (!src) {
        ln(`  fill_solid(${leds}, ${route.ledTotal}, CRGB::Black);`)
      } else if (route.shape) {
        for (const line of shapeCopyCpp(route.shape, {
          src, leds, table: shapeTableName(route.shape.kind, `_${route.safeId}`), count: String(route.shape.ledCount),
          srcW: 'WIDTH', srcH: 'HEIGHT', post,
        })) ln(line)
      } else if (route.routeMode === 'native' && route.renderScale < 1) {
        for (const line of renderScaleUpscaleCpp({
          src, srcW: 'WIDTH', srcH: 'HEIGHT', dstW: String(route.width), dstH: String(route.height),
          leds, dstIndex: xy, post,
          quarter: upscaleIsQuarter(route.renderWidth, route.renderHeight, route.width, route.height),
        })) ln(line)
      } else if (route.routeMode === 'native' && route.supersample > 1) {
        const ssFactor = route.supersample
        ln(`  for (int _y = 0; _y < ${route.height}; _y++) for (int _x = 0; _x < ${route.width}; _x++) {`)
        ln(`    uint16_t _r = 0, _g = 0, _b = 0;`)
        ln(`    for (int _sy = 0; _sy < ${ssFactor}; _sy++) for (int _sx = 0; _sx < ${ssFactor}; _sx++) {`)
        ln(`      CRGB _p = ${src}[(_y * ${ssFactor} + _sy) * WIDTH + (_x * ${ssFactor} + _sx)]; _r += _p.r; _g += _p.g; _b += _p.b;`)
        ln(`    }`)
        ln(`    CRGB _c(_r / ${ssFactor * ssFactor}, _g / ${ssFactor * ssFactor}, _b / ${ssFactor * ssFactor}); ${post}`)
        ln(`    ${leds}[${xy}] = _c;`)
        ln(`  }`)
      } else if (route.routeMode === 'native') {
        ln(`  for (int _y = 0; _y < ${route.height}; _y++) for (int _x = 0; _x < ${route.width}; _x++) {`)
        ln(`    CRGB _c = ${src}[_y * WIDTH + _x]; ${post}`)
        ln(`    ${leds}[${xy}] = _c;`)
        ln(`  }`)
      } else if (route.routeMode === 'crop') {
        ln(`  for (int _y = 0; _y < ${route.height}; _y++) for (int _x = 0; _x < ${route.width}; _x++) {`)
        ln(`    int _sx = (${route.routeX} + _x) % WIDTH, _sy = (${route.routeY} + _y) % HEIGHT;`)
        ln(`    CRGB _c = ${src}[_sy * WIDTH + _sx]; ${post}`)
        ln(`    ${leds}[${xy}] = _c;`)
        ln(`  }`)
      } else {
        ln(`  for (int _y = 0; _y < ${route.height}; _y++) for (int _x = 0; _x < ${route.width}; _x++) {`)
        ln(`    int _x0 = _x * WIDTH / ${route.width}, _x1 = (_x + 1) * WIDTH / ${route.width};`)
        ln(`    int _y0 = _y * HEIGHT / ${route.height}, _y1 = (_y + 1) * HEIGHT / ${route.height};`)
        ln(`    if (_x1 <= _x0) _x1 = _x0 + 1; if (_y1 <= _y0) _y1 = _y0 + 1;`)
        ln(`    uint32_t _r = 0, _g = 0, _b = 0, _n = 0;`)
        ln(`    for (int _sy = _y0; _sy < min(HEIGHT, _y1); _sy++) for (int _sx = _x0; _sx < min(WIDTH, _x1); _sx++) { CRGB _p = ${src}[_sy * WIDTH + _sx]; _r += _p.r; _g += _p.g; _b += _p.b; _n++; }`)
        ln(`    CRGB _c = _n ? CRGB(_r / _n, _g / _n, _b / _n) : CRGB::Black; ${post}`)
        ln(`    ${leds}[${xy}] = _c;`)
        ln(`  }`)
      }
      for (const line of ledOutputRuntimeCpp(outputRuntimeEmit(node, leds, String(route.ledTotal)))) ln(line)
      if (nativeMultiRender) ln(`  }`)
      return
    }
    if (!src) {
      ln(`  fill_solid(leds, ${physLeds}, CRGB::Black);`)
    } else if (shape) {
      for (const line of shapeCopyCpp(shape, {
        src, leds: 'leds', table: shapeTableName(shape.kind), count: SHAPE_COUNT_MACRO[shape.kind], srcW: 'WIDTH', srcH: 'HEIGHT',
      })) ln(line)
    } else if (rs) {
      for (const line of renderScaleUpscaleCpp({
        src, srcW: 'WIDTH', srcH: 'HEIGHT', dstW: 'PANEL_W', dstH: 'PANEL_H',
        leds: 'leds', dstIndex: xyTable ? 'XY(_x, _y)' : '_y * PANEL_W + _x',
        quarter: upscaleIsQuarter(halfDim(width), halfDim(height), width, height),
      })) ln(line)
    } else if (ss) {
      // Average each SS×SS block of the render buffer into one physical LED.
      const dst = xyTable ? 'XY(_x, _y)' : `_y * PANEL_W + _x`
      ln(`  for (int _y = 0; _y < PANEL_H; _y++) for (int _x = 0; _x < PANEL_W; _x++) {`)
      ln(`    uint16_t _r = 0, _g = 0, _b = 0;`)
      ln(`    for (int _sy = 0; _sy < SS; _sy++) for (int _sx = 0; _sx < SS; _sx++) {`)
      ln(`      CRGB _c = ${src}[(_y * SS + _sy) * WIDTH + (_x * SS + _sx)];`)
      ln(`      _r += _c.r; _g += _c.g; _b += _c.b;`)
      ln(`    }`)
      ln(`    leds[${dst}] = CRGB(_r / (SS * SS), _g / (SS * SS), _b / (SS * SS));`)
      ln(`  }`)
    } else if (xyTable) {
      ln(`  for (int _y = 0; _y < HEIGHT; _y++) for (int _x = 0; _x < WIDTH; _x++) leds[XY(_x, _y)] = ${src}[_y * WIDTH + _x];`)
    } else if (src !== `buf_${aliasedTerminalId()}`) {
      ln(`  ::memmove(leds, ${src}, sizeof(CRGB) * NUM_LEDS);`)
    }
    for (const line of ledOutputRuntimeCpp({
      ...outputRuntimeEmit(node, 'leds', String(physLeds)), gammaExpr: ledOutputGammaExpr(node.data.properties),
    })) ln(line)
    if (stereoVuMeters.length === 0) ln(`  FastLED.show();`)
  },
  StereoVuMeter({ id, ln, stereoVuMeters }) {
    const meter = stereoVuMeters.find((candidate) => candidate.id === id)
    if (meter) ln(stereoVuLoopCpp(meter, stereoVuNeeds(stereoVuMeters)))
    else ln(`  // Stereo VU Meter omitted: no reachable, resolved Audio connection.`)
  },
  // DDP: the frame in 480-pixel packets, each a 10-byte header (flags with
  // push on the last, sequence, RGB8 type, destination 1, byte offset,
  // length) over the shared network. Adalight: "Ada", a count and checksum,
  // then the bytes, on the USB serial at the chosen baud.
  StreamOutput({ node, id, p, ln, srcBuf, intProp, setupLines, globalLines, incoming }) {
    const src = srcBuf('frame')
    if (!src || !incoming.has(`${node.id}:frame`)) { ln(`  // Frame Stream: nothing wired in`); return }
    if (streamProtocol(p.streamProtocol) === 'adalight') {
      const baud = adalightBaud(p.baud)
      setupLines.push(`  Serial.begin(${baud});  // Adalight frame stream`)
      ln(`  { // Frame Stream (Adalight)`)
      ln(`    uint16_t _n=NUM_LEDS-1; uint8_t _hi=(uint8_t)(_n>>8),_lo=(uint8_t)(_n&0xFF),_hdr[6]={'A','d','a',_hi,_lo,(uint8_t)(_hi^_lo^0x55)};`)
      ln(`    Serial.write(_hdr,6); Serial.write((const uint8_t*)${src},NUM_LEDS*3); }`)
      return
    }
    const host = parseIpv4(p.host) ?? [192, 168, 1, 50]
    const port = intProp(p.port, DDP_PORT, 1, 65535)
    globalLines.push(`#if FLS_NET_SUPPORTED`)
    globalLines.push(`WiFiUDP _streamUdp_${id};`)
    globalLines.push(`#endif`)
    setupLines.push(`#if FLS_NET_SUPPORTED`)
    setupLines.push(`  _streamUdp_${id}.begin(0);`)
    setupLines.push(`#endif`)
    ln(`  _netEnsureConnected();`)
    ln(`#if FLS_NET_SUPPORTED`)
    ln(`  if (_netConnected()) { // Frame Stream (DDP)`)
    ln(`    static uint8_t _seq_${id}=1; const IPAddress _host(${host.join(', ')});`)
    ln(`    for (int _off=0; _off<NUM_LEDS; _off+=${DDP_CHUNK_PIXELS}) {`)
    ln(`      int _cnt=min(${DDP_CHUNK_PIXELS}, NUM_LEDS-_off); uint32_t _bo=(uint32_t)_off*3u; uint16_t _bl=(uint16_t)(_cnt*3);`)
    ln(`      uint8_t _hdr[10]={(uint8_t)(0x40|((_off+_cnt>=NUM_LEDS)?0x01:0)),_seq_${id},${DDP_DATA_TYPE_RGB8},1,(uint8_t)(_bo>>24),(uint8_t)(_bo>>16),(uint8_t)(_bo>>8),(uint8_t)_bo,(uint8_t)(_bl>>8),(uint8_t)_bl};`)
    ln(`      _streamUdp_${id}.beginPacket(_host, ${port}); _streamUdp_${id}.write(_hdr, 10); _streamUdp_${id}.write((const uint8_t*)(${src}+_off), _bl); _streamUdp_${id}.endPacket();`)
    ln(`    }`)
    ln(`    _seq_${id}=(uint8_t)(_seq_${id}%15+1);`)
    ln(`  }`)
    ln(`#endif`)
  },
  MasterSpeed() {
    // Emitted by the loop's clock, not here: it changes what `t` is rather
    // than computing anything of its own. Its wired source still has to be
    // emitted, which is why it is a walk root above.
  },
}
