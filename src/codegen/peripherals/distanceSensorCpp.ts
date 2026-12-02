import { sanitizePin } from '../hardwarePins'
import {
  VL53_BOOT_ADDRESS,
  distanceSensorAddress,
  distanceSensorDevice,
  distanceSensorSpec,
  distanceSensorTransport,
  distanceSensorXshutPin,
  formatDistanceSensorAddress,
} from '../../state/peripherals/distanceSensor'

/**
 * HC-SR04 ranging by pulse width. No library: raise Trig for the part's trigger
 * pulse, then time the Echo pulse, which lasts as long as the sound takes to go
 * out and back. Sound covers about 0.343 mm per microsecond at 20 C, so the
 * one-way distance is the pulse width times 0.1715 mm.
 *
 * `pulseIn` waits for the echo, so a timeout one round trip past the maximum
 * range bounds the wait when nothing answers. The sketch takes a reading at most
 * every 60 ms, the module's own recommended cycle, and holds the last good one
 * between readings, so a missing sensor costs a bounded stall about sixteen
 * times a second rather than one on every frame.
 */
export const DISTANCE_SENSOR_HELPER_CPP: readonly string[] = [
  '// HC-SR04 ultrasonic ranging: a Trig pulse out, an Echo pulse width back.',
  'static bool _sr04Measure(uint8_t trig, uint8_t echo, uint16_t triggerUs, uint32_t timeoutUs, float &mm) {',
  '  digitalWrite(trig, LOW); delayMicroseconds(4);',
  '  digitalWrite(trig, HIGH); delayMicroseconds(triggerUs); digitalWrite(trig, LOW);',
  '  uint32_t width = pulseIn(echo, HIGH, timeoutUs);',
  '  if (width == 0) return false;',
  '  mm = (float)width * 0.1715f;',
  '  return true;',
  '}',
]

/**
 * Hold a wired shutdown pin low until this sensor's own boot runs.
 *
 * The normal sketch must not call `distanceSensorSetupCpp` for an I2C sensor:
 * that helper also emits `Wire.begin`, and the sketch starts the bus once.
 * Both paths call this helper.
 */
export function distanceSensorXshutSetupCpp(props: Record<string, unknown>): string[] {
  const pin = distanceSensorXshutPin(props)
  if (pin === null) return []
  return [`  pinMode(${pin}, OUTPUT); digitalWrite(${pin}, LOW);  // hold XSHUT in reset until this sensor is brought up`]
}

/** Trig is an output held low and Echo an input, set once in setup. */
export function distanceSensorSetupCpp(props: Record<string, unknown>): string[] {
  if (distanceSensorTransport(props.partId) === 'i2c') {
    return [
      `  Wire.begin(${sanitizePin(props.sdaPin, 21)}, ${sanitizePin(props.sclPin, 22)});  // VL53 laser sensor I2C bus`,
      ...distanceSensorXshutSetupCpp(props),
    ]
  }
  const trig = sanitizePin(props.trigPin, 27)
  const echo = sanitizePin(props.echoPin, 26)
  return [`  pinMode(${trig}, OUTPUT); digitalWrite(${trig}, LOW); pinMode(${echo}, INPUT);`]
}

/**
 * `connected` follows the last measurement: false until an echo arrives, and
 * again when one stops. The distance keeps its last good value while the sensor
 * is missing, so a brief dropout does not flick a mapped output to zero.
 */
export function distanceSensorLoopCpp(
  props: Record<string, unknown>,
  id: string,
  local: (port: 'distance' | 'connected') => string,
): string[] {
  if (distanceSensorTransport(props.partId) === 'i2c') {
    const device = distanceSensorDevice(props.partId)
    return device === 'VL53L4CD' ? vl53l4cdLoopCpp(props, id, local)
      : device === 'VL53L1X' ? vl53l1xLoopCpp(props, id, local) : vl53l0xLoopCpp(props, id, local)
  }
  const trig = sanitizePin(props.trigPin, 27)
  const echo = sanitizePin(props.echoPin, 26)
  const spec = distanceSensorSpec(props.partId)
  if (!spec) return []
  // One round trip past the maximum range, in microseconds.
  const timeoutUs = Math.round((spec.maxMm * 2) / 0.343) + 1000
  return [
    `  static float _sr04Mm_${id} = 0.0f; static bool _sr04Ok_${id} = false; static uint32_t _sr04T_${id} = 0;`,
    '  {',
    '    uint32_t _sr04Now = millis();',
    `    if (_sr04Now - _sr04T_${id} >= 60) {`,
    `      _sr04T_${id} = _sr04Now;`,
    `      float _sr04Value = 0.0f; _sr04Ok_${id} = _sr04Measure(${trig}, ${echo}, ${spec.triggerPulseUs ?? 10}, ${timeoutUs}, _sr04Value);`,
    `      if (_sr04Ok_${id}) _sr04Mm_${id} = _sr04Value;`,
    '    }',
    '  }',
    `  float ${local('distance')} = _sr04Mm_${id};`,
    `  bool ${local('connected')} = _sr04Ok_${id};`,
  ]
}

/*
 * VL53L0X ranging through Pololu's VL53L0X library, pinned to the release the
 * sketch was compiled against. The sensor's start-up and calibration sequence
 * is long and sensitive, so it is the library's, not generated here.
 *
 * The sensor runs back to back and is read at most every 60 ms, the same cadence
 * as the ultrasonic part, so a read finds a finished measurement rather than
 * blocking the frame for the sensor's own budget. A sensor that does not answer,
 * or times out, leaves `connected` false and is set up again once a second; that
 * set-up can stall for a few timeouts, so an unplugged sensor costs a short hitch
 * each second. A reading of 8190 or more is the library's "nothing in range", and
 * the distance holds its last good value rather than jumping.
 */
export const VL53L0X_VERSION = '1.3.1'
export const VL53L1X_VERSION = '1.3.1'
export const VL53L4CD_VERSION = '1.0.0'

/** The library header a sensor's chip needs. */
export function distanceSensorLibraryInclude(partId: unknown): string {
  const device = distanceSensorDevice(partId)
  return device === 'VL53L4CD' ? '#include <VL53L4CD.h>' : device === 'VL53L1X' ? '#include <VL53L1X.h>' : '#include <VL53L0X.h>'
}

/** Wire and the chip's library, for the show and player compilers. */
export function distanceSensorIncludes(partId: unknown): string[] {
  return ['#include <Wire.h>', distanceSensorLibraryInclude(partId)]
}

/**
 * Lines that bring one chip up at 0x29 and then move it, or `null` when this
 * sensor is the original single-sensor case (unwired shutdown, address 0x29).
 * That case keeps the historical line array so existing sketches stay the same.
 *
 * `setAddress` writes the new address and stores it on the object. The object's
 * address field is private, so a retry after the chip falls back to 0x29 assigns
 * a fresh object rather than trying to point the old one at 0x29. Register
 * writes such as `startContinuous` run only after the move. A failed `init`
 * drives shutdown low again so the chip does not sit on 0x29 while the next
 * sensor boots.
 */
function vl53Boot(
  props: Record<string, unknown>,
  id: string,
  device: 'VL53L0X' | 'VL53L1X' | 'VL53L4CD',
): { release: string[]; assign: string; addressLine: string | null; park: string | null } | null {
  const xshut = distanceSensorXshutPin(props)
  const address = distanceSensorAddress(props) ?? VL53_BOOT_ADDRESS
  if (xshut === null && address === VL53_BOOT_ADDRESS) return null
  return {
    release: xshut === null ? [] : [
      `    digitalWrite(${xshut}, LOW); delay(10);`,
      `    digitalWrite(${xshut}, HIGH); delay(10);`,
    ],
    assign: `    _vl_${id} = ${device}();`,
    addressLine: address === VL53_BOOT_ADDRESS ? null : `      _vl_${id}.setAddress(${formatDistanceSensorAddress(address)});`,
    park: xshut === null ? null : ` else digitalWrite(${xshut}, LOW);`,
  }
}

function vl53l0xLoopCpp(props: Record<string, unknown>, id: string, local: (port: 'distance' | 'connected') => string): string[] {
  const boot = vl53Boot(props, id, 'VL53L0X')
  const head = [
    `  static VL53L0X _vl_${id}; static bool _vlReady_${id} = false, _vlTried_${id} = false, _vlOk_${id} = false;`,
    `  static uint32_t _vlInit_${id} = 0, _vlRead_${id} = 0; static float _vlMm_${id} = 0.0f;`,
    `  if (!_vlReady_${id} && (!_vlTried_${id} || millis() - _vlInit_${id} >= 1000)) {`,
    `    _vlTried_${id} = true; _vlInit_${id} = millis();`,
  ]
  const tail = [
    `  if (_vlReady_${id} && millis() - _vlRead_${id} >= 60) {`,
    `    _vlRead_${id} = millis();`,
    `    uint16_t _vlRaw_${id} = _vl_${id}.readRangeContinuousMillimeters();`,
    `    if (_vl_${id}.timeoutOccurred()) { _vlReady_${id} = false; _vlOk_${id} = false; }`,
    `    else { _vlOk_${id} = true; if (_vlRaw_${id} < 8190) _vlMm_${id} = (float)_vlRaw_${id}; }`,
    '  }',
    `  if (!_vlReady_${id}) _vlOk_${id} = false;`,
    `  float ${local('distance')} = _vlMm_${id};`,
    `  bool ${local('connected')} = _vlOk_${id};`,
  ]
  if (!boot) {
    return [
      ...head,
      `    _vl_${id}.setTimeout(50);`,
      `    _vlReady_${id} = _vl_${id}.init();`,
      `    if (_vlReady_${id}) _vl_${id}.startContinuous();`,
      '  }',
      ...tail,
    ]
  }
  const started = boot.addressLine === null
    ? [`    if (_vlReady_${id}) _vl_${id}.startContinuous();${boot.park ?? ''}`]
    : [
      `    if (_vlReady_${id}) {`,
      boot.addressLine,
      `      _vl_${id}.startContinuous();`,
      `    }${boot.park ?? ''}`,
    ]
  return [
    ...head,
    ...boot.release,
    boot.assign,
    `    _vl_${id}.setTimeout(50);`,
    `    _vlReady_${id} = _vl_${id}.init();`,
    ...started,
    '  }',
    ...tail,
  ]
}

/*
 * VL53L1X ranging through Pololu's VL53L1X library, pinned like the VL53L0X's.
 * The chip is set to long distance mode with a 50 ms timing budget and read every
 * 50 ms, which reaches about 4 m. Unlike the VL53L0X it is read without blocking:
 * `dataReady` says a measurement is waiting, and a reading is accepted only when
 * the library reports a valid range status, so a poor reflection holds the last good
 * distance instead of publishing noise. The library's `init` checks the chip's model
 * id, so an absent sensor fails at once with no stall; one that stops answering
 * for a second is set up again. `connected` is false until the first measurement.
 */
function vl53l1xLoopCpp(props: Record<string, unknown>, id: string, local: (port: 'distance' | 'connected') => string): string[] {
  const boot = vl53Boot(props, id, 'VL53L1X')
  const head = [
    `  static VL53L1X _vl_${id}; static bool _vlReady_${id} = false, _vlTried_${id} = false, _vlOk_${id} = false;`,
    `  static uint32_t _vlInit_${id} = 0, _vlSeen_${id} = 0; static float _vlMm_${id} = 0.0f;`,
    `  if (!_vlReady_${id} && (!_vlTried_${id} || millis() - _vlInit_${id} >= 1000)) {`,
    `    _vlTried_${id} = true; _vlInit_${id} = millis();`,
  ]
  const tail = [
    `  if (_vlReady_${id} && _vl_${id}.dataReady()) {`,
    `    uint16_t _vlRaw_${id} = _vl_${id}.read(false);`,
    `    _vlSeen_${id} = millis(); _vlOk_${id} = true;`,
    `    if (_vl_${id}.ranging_data.range_status == VL53L1X::RangeValid) _vlMm_${id} = (float)_vlRaw_${id};`,
    '  }',
    `  if (_vlReady_${id} && millis() - _vlSeen_${id} >= 1000) _vlReady_${id} = false;`,
    `  if (!_vlReady_${id}) _vlOk_${id} = false;`,
    `  float ${local('distance')} = _vlMm_${id};`,
    `  bool ${local('connected')} = _vlOk_${id};`,
  ]
  if (!boot) {
    return [
      ...head,
      `    _vlReady_${id} = _vl_${id}.init();`,
      `    if (_vlReady_${id}) {`,
      `      _vl_${id}.setDistanceMode(VL53L1X::Long); _vl_${id}.setMeasurementTimingBudget(50000);`,
      `      _vl_${id}.startContinuous(50); _vlSeen_${id} = millis();`,
      '    }',
      '  }',
      ...tail,
    ]
  }
  return [
    ...head,
    ...boot.release,
    boot.assign,
    `    _vlReady_${id} = _vl_${id}.init();`,
    `    if (_vlReady_${id}) {`,
    ...(boot.addressLine === null ? [] : [boot.addressLine]),
    `      _vl_${id}.setDistanceMode(VL53L1X::Long); _vl_${id}.setMeasurementTimingBudget(50000);`,
    `      _vl_${id}.startContinuous(50); _vlSeen_${id} = millis();`,
    `    }${boot.park ?? ''}`,
    '  }',
    ...tail,
  ]
}

/*
 * VL53L4CD ranging through Pololu's VL53L4CD library, pinned like the other
 * two. It is the short-range chip of the family: 1 mm to about 1.3 m, with no
 * distance mode to choose. It is given a 50 ms timing budget and ranges back
 * to back, and is read as the VL53L1X is, without blocking: `dataReady` says a
 * measurement is waiting, and a reading is kept only when the library reports
 * range status 0, "no problems", so a poor reflection holds the last good
 * distance. A timeout is set before `init` so an absent chip cannot hold the
 * sketch; one that stops answering for a second is set up again. `connected`
 * is false until the first measurement.
 */
function vl53l4cdLoopCpp(props: Record<string, unknown>, id: string, local: (port: 'distance' | 'connected') => string): string[] {
  const boot = vl53Boot(props, id, 'VL53L4CD')
  return [
    `  static VL53L4CD _vl_${id}; static bool _vlReady_${id} = false, _vlTried_${id} = false, _vlOk_${id} = false;`,
    `  static uint32_t _vlInit_${id} = 0, _vlSeen_${id} = 0; static float _vlMm_${id} = 0.0f;`,
    `  if (!_vlReady_${id} && (!_vlTried_${id} || millis() - _vlInit_${id} >= 1000)) {`,
    `    _vlTried_${id} = true; _vlInit_${id} = millis();`,
    ...(boot ? [...boot.release, boot.assign] : []),
    `    _vl_${id}.setTimeout(500);`,
    `    _vlReady_${id} = _vl_${id}.init();`,
    `    if (_vlReady_${id}) {`,
    ...(boot?.addressLine ? [boot.addressLine] : []),
    `      _vl_${id}.setRangeTiming(50, 0);`,
    `      _vl_${id}.startContinuous(); _vlSeen_${id} = millis();`,
    `    }${boot?.park ?? ''}`,
    '  }',
    `  if (_vlReady_${id} && _vl_${id}.dataReady()) {`,
    `    uint16_t _vlRaw_${id} = _vl_${id}.read(false);`,
    `    _vlSeen_${id} = millis(); _vlOk_${id} = true;`,
    `    if (_vl_${id}.ranging_data.range_status == 0) _vlMm_${id} = (float)_vlRaw_${id};`,
    '  }',
    `  if (_vlReady_${id} && millis() - _vlSeen_${id} >= 1000) _vlReady_${id} = false;`,
    `  if (!_vlReady_${id}) _vlOk_${id} = false;`,
    `  float ${local('distance')} = _vlMm_${id};`,
    `  bool ${local('connected')} = _vlOk_${id};`,
  ]
}
