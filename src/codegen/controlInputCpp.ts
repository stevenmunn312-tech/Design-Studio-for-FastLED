// GPIO controls shared by normal sketches and the fixed show controller.
import { POWER_MONITOR_DEBUG_HELPER_CPP, powerMonitorHelperCpp, powerMonitorSetupCpp, powerMonitorLoopCpp } from './peripherals/powerMonitorCpp'
import { analogPinLevelCpp, digitalReadCpp, inputPinModeCpp, sanitizePin } from './hardwarePins'
import { buttonBankHandle, normalizeButtonBankEntries } from '../state/player/buttonBank'
import { irRemoteButtonHandle, normalizeIrRemoteButtons } from '../state/peripherals/irRemote'
import type { IrRemoteProjectNode } from './peripherals/irRemoteCpp'
import { presenceSensorLoopCpp, presenceSensorSetupCpp, PRESENCE_SENSOR_HELPER_CPP } from './peripherals/presenceSensorCpp'
import { lightSensorHelperBlocksCpp, lightSensorLoopCpp, lightSensorSetupCpp } from './peripherals/lightSensorCpp'
import { lightSensorDevice } from '../state/peripherals/lightSensor'
import { lightSensorTransport } from '../state/peripherals/lightSensor'
import { nativeTouchCpp, touchButtonPressedLevel, touchElectrodeSpec } from '../state/peripherals/touchButton'
import { environmentSensorHelperBlocksCpp, environmentSensorLoopCpp } from './peripherals/environmentSensorCpp'
import { environmentSensorSpec, environmentTransport } from '../state/peripherals/environmentSensor'
import { TEMPERATURE_SENSOR_HELPER_CPP, temperatureSensorLoopCpp } from './peripherals/temperatureSensorCpp'
import { motionVectorHelperBlocksCpp, motionVectorLoopCpp, motionVectorSetupCpp } from './peripherals/motionVectorCpp'
import { touchPadHelperBlocksCpp, touchPadLoopCpp, touchPadPadsRead, touchPadSetupCpp } from './peripherals/touchPadCpp'
import { keypadHelpersFor, keypadKeysRead, keypadLoopCpp, keypadScansOnController, keypadSetupCpp } from './peripherals/keypadCpp'
import { touchPadPadPort } from '../state/peripherals/touchPad'
import { keypadKeyPort } from '../state/peripherals/keypad'
import { JOYSTICK_HELPER_CPP, joystickLoopCpp, joystickSetupCpp } from './peripherals/joystickCpp'
import { DISTANCE_SENSOR_HELPER_CPP, distanceSensorIncludes, distanceSensorLoopCpp, distanceSensorSetupCpp } from './peripherals/distanceSensorCpp'
import { distanceSensorTransport } from '../state/peripherals/distanceSensor'
import { encoderCountScale, encoderLevelSpan, encoderLevelStartCount, encoderUsesPullup } from '../state/peripherals/encoder'
import { ENCODER_COUNTS_PER_STEP } from '../state/patterns/patternSelection'
import { digitalSensorLoopCpp, digitalSensorSetupCpp } from './peripherals/digitalSensorCpp'
import { ANALOG_SENSOR_HELPER_CPP, analogSensorLoopCpp } from './peripherals/analogSensorCpp'
import { ANALOG_SENSOR_NODE_TYPE } from '../state/peripherals/analogSensor'
import { DIGITAL_SENSOR_NODE_TYPE } from '../state/peripherals/digitalSensor'
import { buttonRead } from '../state/peripherals/button'
import { potPositionCpp } from '../state/peripherals/potentiometer'

export interface ControlInputEmission {
  setup: string[]
  loop: string[]
  /**
   * A colour is a self-contained CRGB and a string a `const char *` the
   * producer declares (a Web Remote's Colour Picker and Text Entry).
   */
  outputs: Record<string, 'bool' | 'float' | 'color' | 'string'>
  /** File-scope helpers required by this input, deduped by the caller. */
  helpers?: string[]
  /** Headers needed by this input, deduped by the caller. */
  includes?: string[]
  /** This input needs the shared diagnostic serial port started. */
  serialDebug?: boolean
  /**
   * The addresses of the I2C multiplexers this input's helpers open a channel
   * on themselves (a Clock reading a clock module behind one), so the caller
   * emits the helper that opens it.
   */
  i2cMultiplexers?: number[]
  /**
   * Set for an IR receiver. The poll itself is not in `loop`: one decode
   * serves every key, so the caller aggregates these and emits it once.
   */
  ir?: IrRemoteProjectNode
}

/**
 * `ports`, when given, are the outputs something reads; an output that costs
 * work on every pass (an Encoder's Level) is left out when nothing does.
 */
/**
 * Inputs with a Debug toggle that prints to the serial monitor. A debug node
 * is built even before anything is wired to it, and its sketch starts Serial.
 */
export const SERIAL_DEBUG_INPUT_TYPES: readonly string[] = ['IRRemoteInput', 'PowerMonitorInput', 'EncoderInput']

/** A rotary encoder's decode function is `_encPoll_<id>`; see `loopPacing.ts`. */
const ENCODER_POLL_PREFIX = '_encPoll_'

export function controlInputCpp(
  nodeType: string, id: string, p: Record<string, unknown>, ports?: ReadonlySet<string>,
): ControlInputEmission | null {
  const setup: string[] = [], loop: string[] = [], helpers: string[] = []
  const outputs: ControlInputEmission['outputs'] = {}
  let ir: IrRemoteProjectNode | undefined
  const v = (port: string) => `n_${id}_${port.replace(/[^a-zA-Z0-9_]/g, '_')}`
  // A controller GPIO, or a pin of a GPIO expander, whose mode the expander sets.
  const button = (port: string, pin: unknown, fallback: number, pullup: boolean) => {
    const mode = inputPinModeCpp(pin, fallback, pullup)
    if (mode) setup.push(`  ${mode}`)
    loop.push(`  bool ${v(port)} = ${digitalReadCpp(pin, fallback)} == ${pullup ? 'LOW' : 'HIGH'};`)
    outputs[port] = 'bool'
  }
  switch (nodeType) {
    case 'TouchButtonInput': {
      const electrode = touchElectrodeSpec(p.partId)
      if (electrode) {
        const native = nativeTouchCpp(id, sanitizePin(p.pin, 4), electrode.thresholdPercent, v('touched'))
        helpers.push(...native.helpers)
        setup.push(...native.setup)
        loop.push(...native.loop)
        outputs.touched = 'bool'
        break
      }
      const pressed = touchButtonPressedLevel(p.partId)
      if (pressed === null) break
      const mode = inputPinModeCpp(p.pin, 4, false)
      if (mode) setup.push(`  ${mode}`)
      loop.push(`  bool ${v('touched')} = ${digitalReadCpp(p.pin, 4)} == ${pressed};`)
      outputs.touched = 'bool'
      break
    }
    case 'ButtonBank':
      for (const b of normalizeButtonBankEntries(p.buttons)) {
        const handle = buttonBankHandle(b.id)
        // A button with no GPIO yet (-1) is never pressed. Sanitised, it
        // would read GPIO0, a boot strapping pin, as the button.
        if (typeof b.pin === 'number' && b.pin < 0) {
          loop.push(`  bool ${v(handle)} = false; // no GPIO assigned`)
          outputs[handle] = 'bool'
        } else {
          // A controller GPIO, or a pin of a GPIO expander, whose mode the expander sets.
          const read = buttonRead(p, b.pullup)
          const mode = inputPinModeCpp(b.pin, 0, read.pullup)
          if (mode) setup.push(`  ${mode}`)
          loop.push(`  bool ${v(handle)} = ${digitalReadCpp(b.pin, 0)} == ${read.pressedLevel === 'low' ? 'LOW' : 'HIGH'};`)
          outputs[handle] = 'bool'
        }
      }
      break
    case 'PotInput': {
      const wiper = analogPinLevelCpp(p.pin, 4)
      loop.push(...wiper.prelude, `  float ${v('value')} = ${potPositionCpp(p, wiper.level)};`)
      outputs.value = 'float'
      break
    }
    case 'EncoderInput': {
      const pinA = sanitizePin(p.pinA, 6), pinB = sanitizePin(p.pinB, 7)
      const pullup = encoderUsesPullup(p)
      const scale = encoderCountScale(p)
      for (const pin of [pinA, pinB]) setup.push(`  pinMode(${pin}, ${pullup ? 'INPUT_PULLUP' : 'INPUT'});`)
      // Level counts with Position but is held to 0..span as it goes, so
      // turning back from an end moves it at once (state/peripherals/encoder.ts).
      const debug = p.debug === true
      const level = !ports || ports.has('level') || debug
      const span = encoderLevelSpan(p), start = encoderLevelStartCount(p)
      // Every catalogued part counts a whole number per transition (1 or 2).
      const step = (factor: number) => factor === 1 ? '_d' : `_d * ${factor}`
      // The decode is a function with file-scope state, not loop statics, so
      // the frame wait can call it too (`withLoopPacing` finds `_encPoll_`).
      // Sampled once a frame, a detent whose middle state was shorter than a
      // frame read as no movement: a brisk turn, or any slow frame, lost steps.
      helpers.push([
        `// Rotary encoder ${id}: polled in loop() and through the frame wait.`,
        `static int8_t _encLast_${id} = 0;`,
        `static float _encPos_${id} = 0;`,
        ...(level ? [`static int16_t _encLvl_${id} = ${start};`] : []),
        `static void ${ENCODER_POLL_PREFIX}${id}() {`,
        `  static const int8_t _encTbl_${id}[16]={0,-1,1,0, 1,0,0,-1, -1,0,0,1, 0,1,-1,0};`,
        `  int8_t _a=digitalRead(${pinA}),_b=digitalRead(${pinB}); int8_t _s=(_a<<1)|_b;`,
        `  int8_t _d=_encTbl_${id}[(_encLast_${id}<<2)|_s]; _encLast_${id}=_s;`,
        `  _encPos_${id}+=${step(scale)};${level ? ` _encLvl_${id}=constrain(_encLvl_${id}+${step(Math.round(scale))},0,${span});` : ''}`,
        `}`,
      ].join('\n'))
      loop.push(`  ${ENCODER_POLL_PREFIX}${id}();`)
      button('pressed', p.pinSW, 8, pullup)
      if (p.resetOnPress === true) {
        loop.push(`  static bool _encSwLast_${id} = false;`)
        loop.push(`  if (${v('pressed')} && !_encSwLast_${id}) { _encPos_${id} = 0;${level ? ` _encLvl_${id} = ${start};` : ''} }`)
        loop.push(`  _encSwLast_${id} = ${v('pressed')};`)
      }
      // Counted in quadrature steps, published in clicks: whole at each detent.
      loop.push(`  float ${v('position')} = _encPos_${id} / ${ENCODER_COUNTS_PER_STEP}.0f;`)
      outputs.position = 'float'
      if (level) {
        loop.push(`  float ${v('level')} = _encLvl_${id} / ${span}.0f;`)
        outputs.level = 'float'
      }
      if (debug) {
        // Every change of Level and every edge of the switch, raw: a bouncing
        // contact shows as several presses, which is what this is for. Printed
        // with print, not printf, which the AVR and Renesas cores do not have.
        loop.push(`  static int16_t _encDbgLvl_${id} = -1; static bool _encDbgSw_${id} = false;`)
        loop.push(`  if (_encLvl_${id} != _encDbgLvl_${id}) { _encDbgLvl_${id} = _encLvl_${id}; Serial.print(F("[encoder] level=")); Serial.print(${v('level')}, 3); Serial.print(F(" position=")); Serial.println(${v('position')}, 2); }`)
        loop.push(`  if (${v('pressed')} != _encDbgSw_${id}) { _encDbgSw_${id} = ${v('pressed')}; Serial.println(${v('pressed')} ? "[encoder] press" : "[encoder] release"); }`)
      }
      break
    }
    case 'IRRemoteInput': {
      const buttons = normalizeIrRemoteButtons(p.buttons)
      for (const button of buttons) outputs[irRemoteButtonHandle(button.id)] = 'bool'
      ir = { id, pin: sanitizePin(p.pin, 13), buttons, debug: p.debug === true }
      break
    }
    case 'PresenceInput': {
      setup.push(...presenceSensorSetupCpp(p, sanitizePin(p.rxPin, 18)))
      loop.push(...presenceSensorLoopCpp((port) => v(port)))
      outputs.presence = 'bool'
      outputs.moving = 'bool'
      outputs.still = 'bool'
      outputs.distance = 'float'
      outputs.connected = 'bool'
      break
    }
    case 'PowerMonitorInput': {
      setup.push(`  Wire.begin(${sanitizePin(p.sdaPin, 21)}, ${sanitizePin(p.sclPin, 22)});  // Power monitor I2C bus`)
      setup.push(powerMonitorSetupCpp(p))
      loop.push(...powerMonitorLoopCpp(p, v))
      Object.assign(outputs, { volts: 'float', amps: 'float', watts: 'float', overcurrent: 'bool' })
      break
    }
    case 'LightInput': {
      const digital = lightSensorTransport(p.partId) === 'i2c'
      if (digital) {
        setup.push(`  Wire.begin(${sanitizePin(p.sdaPin, 21)}, ${sanitizePin(p.sclPin, 22)});  // ${lightSensorDevice(p.partId) === 'BH1750FVI' ? 'BH1750' : lightSensorDevice(p.partId) ?? 'BH1750'} I2C bus`)
        setup.push(...lightSensorSetupCpp(p))
      }
      loop.push(...lightSensorLoopCpp(p, id, (port) => v(port)))
      outputs.level = 'float'
      outputs.lux = 'float'
      break
    }
    case 'EnvironmentInput': {
      // A DHT22 is on a data pin of its own and starts no bus.
      if (environmentTransport(p.partId) !== 'gpio') setup.push(`  Wire.begin(${sanitizePin(p.sdaPin, 21)}, ${sanitizePin(p.sclPin, 22)});  // ${environmentSensorSpec(p.partId)?.device ?? 'BME280'} I2C bus`)
      loop.push(...environmentSensorLoopCpp(p, id, (port) => v(port)))
      outputs.temperature = 'float'
      outputs.humidity = 'float'
      outputs.pressure = 'float'
      break
    }
    case 'TemperatureInput': {
      // The pin is driven and released by the probe helpers; the external
      // pull-up holds the idle level, so no pinMode is emitted here.
      loop.push(...temperatureSensorLoopCpp(p, id, (port) => v(port)))
      outputs.temperature = 'float'
      outputs.connected = 'bool'
      break
    }
    case 'MotionVectorInput': {
      setup.push(motionVectorSetupCpp(p))
      loop.push(...motionVectorLoopCpp(p, id, (port) => v(port)))
      for (const port of ['accelX', 'accelY', 'accelZ', 'gyroX', 'gyroY', 'gyroZ', 'shake']) outputs[port] = 'float'
      outputs.connected = 'bool'
      break
    }
    case 'TouchPadInput': {
      setup.push(touchPadSetupCpp(p))
      const pads = touchPadPadsRead(ports)
      loop.push(...touchPadLoopCpp(p, id, (port) => v(port), pads))
      outputs.electrode = 'float'
      outputs.touched = 'bool'
      outputs.count = 'float'
      outputs.connected = 'bool'
      for (const electrode of pads) outputs[touchPadPadPort(electrode)] = 'bool'
      break
    }
    case 'KeypadInput': {
      setup.push(...keypadSetupCpp(p))
      const keys = keypadKeysRead(p.partId, ports)
      const digit = !ports || ports.has('digit')
      loop.push(...keypadLoopCpp(p, id, (port) => v(port), keys, digit))
      outputs.key = 'float'
      outputs.pressed = 'bool'
      if (digit) outputs.digit = 'float'
      for (const key of keys) outputs[keypadKeyPort(key)] = 'bool'
      break
    }
    case 'JoystickInput': {
      setup.push(...joystickSetupCpp(p))
      loop.push(...joystickLoopCpp(p, (port) => v(port)))
      outputs.x = 'float'
      outputs.y = 'float'
      outputs.pressed = 'bool'
      break
    }
    case DIGITAL_SENSOR_NODE_TYPE: {
      setup.push(...digitalSensorSetupCpp(p))
      loop.push(...digitalSensorLoopCpp(p, id, (port) => v(port)))
      outputs.active = 'bool'
      break
    }
    case ANALOG_SENSOR_NODE_TYPE: {
      loop.push(...analogSensorLoopCpp(p, id, (port) => v(port)))
      outputs.value = 'float'
      break
    }
    case 'DistanceInput': {
      setup.push(...distanceSensorSetupCpp(p))
      loop.push(...distanceSensorLoopCpp(p, id, (port) => v(port)))
      outputs.distance = 'float'
      outputs.connected = 'bool'
      break
    }
    default: return null
  }
  return {
    setup,
    loop,
    outputs,
    ...(helpers.length ? { helpers } : {}),
    ...(nodeType === 'PresenceInput' ? { helpers: [PRESENCE_SENSOR_HELPER_CPP.join('\n')] } : {}),
    ...(nodeType === 'LightInput' && lightSensorTransport(p.partId) === 'i2c'
      ? { helpers: lightSensorHelperBlocksCpp([p]), includes: ['#include <Wire.h>'] }
      : {}),
    ...(nodeType === 'PowerMonitorInput'
      ? { helpers: [
        powerMonitorHelperCpp([{ ...p, debug: false }]).join('\n'),
        ...(p.debug === true ? [POWER_MONITOR_DEBUG_HELPER_CPP.join('\n')] : []),
      ], includes: ['#include <Wire.h>'], serialDebug: p.debug === true }
      : {}),
    ...(nodeType === 'EncoderInput' && p.debug === true ? { serialDebug: true } : {}),
    ...(nodeType === 'EnvironmentInput'
      ? { helpers: environmentSensorHelperBlocksCpp([p]), includes: environmentTransport(p.partId) === 'gpio' ? [] : ['#include <Wire.h>'] }
      : {}),
    ...(nodeType === ANALOG_SENSOR_NODE_TYPE ? { helpers: [ANALOG_SENSOR_HELPER_CPP.join('\n')] } : {}),
    ...(nodeType === 'TemperatureInput' ? { helpers: [TEMPERATURE_SENSOR_HELPER_CPP.join('\n')] } : {}),
    ...(nodeType === 'TouchPadInput'
      ? { helpers: touchPadHelperBlocksCpp([p]), includes: ['#include <Wire.h>'] }
      : {}),
    ...(nodeType === 'MotionVectorInput'
      ? { helpers: motionVectorHelperBlocksCpp([p]), includes: ['#include <Wire.h>'] }
      : {}),
    ...(nodeType === 'KeypadInput' && keypadScansOnController(p) ? { helpers: [keypadHelpersFor([p.partId]).join('\n')] } : {}),
    ...(nodeType === 'JoystickInput' ? { helpers: [JOYSTICK_HELPER_CPP.join('\n')] } : {}),
    ...(nodeType === 'DistanceInput'
      ? (distanceSensorTransport(p.partId) === 'i2c'
        ? { includes: distanceSensorIncludes(p.partId) }
        : { helpers: [DISTANCE_SENSOR_HELPER_CPP.join('\n')] })
      : {}),
    ...(ir ? { ir } : {}),
  }
}
