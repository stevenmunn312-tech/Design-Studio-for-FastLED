import { formatI2cAddress, powerMonitorAddress, powerMonitorLimitAmps, powerMonitorSpec } from '../../state/peripherals/powerMonitor'

/*
 * One 16-bit register, high byte first, as all three chips send it. The
 * INA219 and INA226 drivers both read through it.
 */
const POWER_MONITOR_READ_HELPER_CPP: readonly string[] = [
  '// INA2xx register read over the shared I2C bus.',
  'static bool _inaRead(uint8_t addr, uint8_t reg, int16_t &value) {',
  '  Wire.beginTransmission(addr);',
  '  Wire.write(reg);',
  '  if (Wire.endTransmission() != 0) return false;',
  '  if (Wire.requestFrom((int)addr, 2) != 2) return false;',
  '  uint8_t hi = Wire.read();',
  '  uint8_t lo = Wire.read();',
  '  value = (int16_t)((hi << 8) | lo);',
  '  return true;',
  '}',
]

/*
 * INA219 reads, straight off the registers over the shared `Wire` bus.
 *
 * No library: the two registers needed are read-only and need no calibration.
 * Bus voltage (0x02) is the voltage at Vin- against GND, 4 mV per bit in bits
 * 15..3. Shunt voltage (0x01) is signed, 10 uV per bit; amps are that divided by
 * the fitted shunt, which comes from the catalogue rather than from the
 * calibration register, so nothing here has to agree with a second copy of the
 * shunt value. The chip powers up continuously converting both at 12 bits over
 * a +/-320 mV shunt range, which covers the fitted shunt's full +/-3.2 A; setup
 * rewrites that configuration anyway so a board that was reconfigured by other
 * firmware reads the same way.
 *
 * A monitor that does not answer reads 0 on every output rather than holding a
 * stale value: a measurement nobody made must not look like a real one.
 */
export const POWER_MONITOR_HELPER_CPP: readonly string[] = [
  '// INA219 power monitor: bus and shunt voltage over the shared I2C bus.',
  'static void _ina219Begin(uint8_t addr) {',
  '  // 32 V bus range, /8 PGA (+/-320 mV shunt), 12-bit, shunt and bus continuous.',
  '  Wire.beginTransmission(addr);',
  '  Wire.write((uint8_t)0x00);',
  '  Wire.write((uint8_t)0x39);',
  '  Wire.write((uint8_t)0x9F);',
  '  Wire.endTransmission();',
  '}',
  'static void _ina219Measure(uint8_t addr, float shuntOhms, float &volts, float &amps) {',
  '  int16_t bus = 0, shunt = 0;',
  '  if (!_inaRead(addr, 0x02, bus) || !_inaRead(addr, 0x01, shunt)) {',
  '    volts = 0.0f;',
  '    amps = 0.0f;',
  '    return;',
  '  }',
  '  volts = (float)(((uint16_t)bus) >> 3) * 0.004f;',
  '  amps = ((float)shunt * 0.00001f) / shuntOhms;',
  '}',
]

/*
 * INA226 reads, the same two read-only registers as the INA219 with different
 * scales: bus voltage (0x02) is unsigned at 1.25 mV per bit, shunt voltage (0x01)
 * is signed at 2.5 uV per bit, and amps are that divided by the fitted shunt from
 * the catalogue, so the calibration register is never needed. Setup writes the
 * power-up configuration (0x4127: no averaging, 1.1 ms conversions, shunt and bus
 * continuous) so a board reconfigured by other firmware reads the same way. The
 * shunt range is +/-81.92 mV, which a 2 milliohm shunt turns into +/-40 A, so the
 * module's quoted 20 A is well inside it.
 */
export const POWER_MONITOR_INA226_HELPER_CPP: readonly string[] = [
  '// INA226 power monitor: bus and shunt voltage over the shared I2C bus.',
  'static void _ina226Begin(uint8_t addr) {',
  '  // Continuous shunt and bus conversion, no averaging (the power-up value).',
  '  Wire.beginTransmission(addr);',
  '  Wire.write((uint8_t)0x00);',
  '  Wire.write((uint8_t)0x41);',
  '  Wire.write((uint8_t)0x27);',
  '  Wire.endTransmission();',
  '}',
  'static void _ina226Measure(uint8_t addr, float shuntOhms, float &volts, float &amps) {',
  '  int16_t bus = 0, shunt = 0;',
  '  if (!_inaRead(addr, 0x02, bus) || !_inaRead(addr, 0x01, shunt)) {',
  '    volts = 0.0f;',
  '    amps = 0.0f;',
  '    return;',
  '  }',
  '  volts = (float)((uint16_t)bus) * 0.00125f;',
  '  amps = ((float)shunt * 0.0000025f) / shuntOhms;',
  '}',
]

// Only emitted when diagnostics are requested. Use Serial.print for boards
// without printf, and keep all I/O in setup/loop (never in an interrupt).
export const POWER_MONITOR_DEBUG_HELPER_CPP: readonly string[] = `
// chip: 0 INA219, 1 INA226, 2 INA260 (an INA226 with a 2 milliohm shunt built in).
static void _powerMonitorDebugPrefix(uint8_t addr, uint8_t chip) {
  Serial.print(F("FLS_POWER_DEBUG device=")); Serial.print(chip == 2 ? F("INA260") : chip == 1 ? F("INA226") : F("INA219"));
  Serial.print(F(" addr=0x")); Serial.print(addr, HEX);
}
static bool _powerMonitorDebugRead(uint8_t addr, uint8_t chip, uint8_t reg, int16_t &value, bool log) {
  Wire.beginTransmission(addr);
  Wire.write(reg);
  uint8_t error = Wire.endTransmission();
  if (error != 0) {
    if (log) {
      _powerMonitorDebugPrefix(addr, chip);
      Serial.print(F(" read_failed reg=0x")); Serial.print(reg, HEX);
      Serial.print(F(" i2c_error=")); Serial.print(error);
      Serial.println(F(" (check power, ground, SDA/SCL and address jumpers)"));
    }
    return false;
  }
  int received = Wire.requestFrom((int)addr, 2);
  if (received != 2) {
    while (Wire.available()) Wire.read();
    if (log) {
      _powerMonitorDebugPrefix(addr, chip);
      Serial.print(F(" short_read reg=0x")); Serial.print(reg, HEX);
      Serial.print(F(" bytes=")); Serial.print(received); Serial.println(F(" expected=2"));
    }
    return false;
  }
  uint8_t hi = Wire.read(), lo = Wire.read();
  value = (int16_t)((hi << 8) | lo);
  return true;
}
static void _powerMonitorDebugBegin(uint8_t addr, uint8_t chip, float shuntOhms, float limit) {
  uint16_t config = chip == 2 ? 0x6127 : chip == 1 ? 0x4127 : 0x399F;
  Wire.beginTransmission(addr);
  Wire.write((uint8_t)0x00);
  Wire.write((uint8_t)(config >> 8)); Wire.write((uint8_t)config);
  uint8_t error = Wire.endTransmission();
  _powerMonitorDebugPrefix(addr, chip);
  Serial.print(F(" setup i2c_error=")); Serial.print(error);
  Serial.print(F(" shunt_ohms=")); Serial.print(shuntOhms, 4);
  Serial.print(F(" limit_A=")); Serial.print(limit, 3);
  Serial.print(F(" config_expected=0x")); Serial.println(config, HEX);
  int16_t actual = 0;
  if (_powerMonitorDebugRead(addr, chip, 0x00, actual, true)) {
    _powerMonitorDebugPrefix(addr, chip);
    Serial.print(F(" config_actual=0x")); Serial.print((uint16_t)actual, HEX);
    Serial.print(F(" config_match=")); Serial.println((uint16_t)actual == config ? 1 : 0);
  }
}
static void _powerMonitorDebugMeasure(uint8_t addr, uint8_t chip, float shuntOhms, float limit, float &volts, float &amps, bool log) {
  int16_t bus = 0, shunt = 0;
  bool busOk = _powerMonitorDebugRead(addr, chip, 0x02, bus, log);
  bool shuntOk = _powerMonitorDebugRead(addr, chip, 0x01, shunt, log);
  bool connected = busOk && shuntOk;
  volts = connected ? (chip != 0 ? (float)((uint16_t)bus) * 0.00125f : (float)(((uint16_t)bus) >> 3) * 0.004f) : 0.0f;
  amps = connected ? ((float)shunt * (chip != 0 ? 0.0000025f : 0.00001f)) / shuntOhms : 0.0f;
  if (log) {
    _powerMonitorDebugPrefix(addr, chip);
    Serial.print(F(" connected=")); Serial.print(connected ? 1 : 0);
    Serial.print(F(" bus_ok=")); Serial.print(busOk ? 1 : 0);
    Serial.print(F(" shunt_ok=")); Serial.print(shuntOk ? 1 : 0);
    Serial.print(F(" bus_raw=0x")); Serial.print((uint16_t)bus, HEX);
    Serial.print(F(" shunt_raw=")); Serial.print(shunt);
    Serial.print(F(" volts=")); Serial.print(volts, 3);
    Serial.print(F(" amps=")); Serial.print(amps, 4);
    Serial.print(F(" watts=")); Serial.print(volts * amps, 3);
    Serial.print(F(" overcurrent=")); Serial.println(amps > limit ? 1 : 0);
    // The same reading for a Debug node's power probe (state/debug/debugProtocol.ts).
    Serial.print(F("FLS_DBG v=1 probe=power connected=")); Serial.print(connected ? 1 : 0);
    Serial.print(F(" volts=")); Serial.print(volts, 3);
    Serial.print(F(" amps=")); Serial.print(amps, 4);
    Serial.print(F(" limit=")); Serial.println(limit, 3);
  }
}
`.trim().split('\n')

/**
 * The INA260 is an INA226 with a 2 milliohm shunt inside the package: the same
 * two registers at the same scales, so its "current" register is the INA226's
 * shunt register read through that shunt (1.25 mA a bit). It shares the INA226
 * read. Only its configuration word differs (0x6127: two reserved bits read 1).
 */
const INA260_CONFIG = 0x6127

/** The debug helper's chip number: 0 INA219, 1 INA226, 2 INA260. */
function powerMonitorChip(props: Record<string, unknown>): 0 | 1 | 2 {
  const device = powerMonitorSpec(props.partId)?.device
  return device === 'INA260' ? 2 : device === 'INA226' ? 1 : 0
}

/** True when this node's part is read with the INA226 driver rather than the INA219's. */
export function powerMonitorIsIna226(props: Record<string, unknown>): boolean {
  return powerMonitorChip(props) !== 0
}

/**
 * The helper blocks for each device that appears, each once however many
 * monitors use it, and the shared register read with them. Separate blocks,
 * so a control graph that dedupes whole blocks holds the read once when an
 * INA219 and an INA226 are both in the sketch.
 */
export function powerMonitorHelperBlocksCpp(monitors: readonly Record<string, unknown>[]): (readonly string[])[] {
  const ina219 = monitors.some((props) => !powerMonitorIsIna226(props))
  const ina226 = monitors.some(powerMonitorIsIna226)
  return [
    ...(ina219 || ina226 ? [POWER_MONITOR_READ_HELPER_CPP] : []),
    ...(ina219 ? [POWER_MONITOR_HELPER_CPP] : []),
    ...(ina226 ? [POWER_MONITOR_INA226_HELPER_CPP] : []),
    ...(monitors.some((props) => props.debug === true) ? [POWER_MONITOR_DEBUG_HELPER_CPP] : []),
  ]
}

/** The same blocks as one run of lines. */
export function powerMonitorHelperCpp(monitors: readonly Record<string, unknown>[]): string[] {
  return powerMonitorHelperBlocksCpp(monitors).flat()
}

/** The address the generated sketch talks to, as a C literal. */
export function powerMonitorAddressCpp(props: Record<string, unknown>): string {
  const spec = powerMonitorSpec(props.partId)
  if (!spec) return ''
  return formatI2cAddress(powerMonitorAddress(props) ?? spec.defaultI2cAddress)
}

export function powerMonitorSetupCpp(props: Record<string, unknown>): string {
  const spec = powerMonitorSpec(props.partId)
  if (!spec) return ''
  if (props.debug === true) {
    return `  _powerMonitorDebugBegin(${powerMonitorAddressCpp(props)}, ${powerMonitorChip(props)}, ${spec.shuntOhms.toFixed(4)}f, ${powerMonitorLimitAmps(props.overcurrentAmps).toFixed(3)}f);`
  }
  if (powerMonitorChip(props) === 2) {
    // Its power-up configuration, written whole on one line: continuous shunt and bus, no averaging.
    const address = powerMonitorAddressCpp(props)
    return `  Wire.beginTransmission(${address}); Wire.write((uint8_t)0x00); Wire.write((uint8_t)0x${(INA260_CONFIG >> 8).toString(16)}); Wire.write((uint8_t)0x${(INA260_CONFIG & 0xff).toString(16)}); Wire.endTransmission();  // INA260`
  }
  return `  ${powerMonitorIsIna226(props) ? '_ina226Begin' : '_ina219Begin'}(${powerMonitorAddressCpp(props)});`
}

/**
 * One node's reading, as three locals named by `local(port)`. Watts is derived
 * here, exactly as the preview derives it.
 */
export function powerMonitorLoopCpp(
  props: Record<string, unknown>,
  local: (port: 'volts' | 'amps' | 'watts' | 'overcurrent') => string,
): string[] {
  const ohms = powerMonitorSpec(props.partId)?.shuntOhms
  if (ohms === undefined) return []
  const debug = props.debug === true
  const stamp = `${local('volts')}_debugLast`
  const due = `${local('volts')}_debugDue`
  return [
    ...(debug ? [
      `  static uint32_t ${stamp} = 0;`,
      `  bool ${due} = (uint32_t)(millis() - ${stamp}) >= 1000u;`,
      `  if (${due}) ${stamp} = millis();`,
    ] : []),
    `  float ${local('volts')} = 0.0f, ${local('amps')} = 0.0f;`,
    debug
      ? `  _powerMonitorDebugMeasure(${powerMonitorAddressCpp(props)}, ${powerMonitorChip(props)}, ${ohms.toFixed(4)}f, ${powerMonitorLimitAmps(props.overcurrentAmps).toFixed(3)}f, ${local('volts')}, ${local('amps')}, ${due});`
      : `  ${powerMonitorIsIna226(props) ? '_ina226Measure' : '_ina219Measure'}(${powerMonitorAddressCpp(props)}, ${ohms.toFixed(4)}f, ${local('volts')}, ${local('amps')});`,
    `  float ${local('watts')} = ${local('volts')} * ${local('amps')};`,
    `  bool ${local('overcurrent')} = ${local('amps')} > ${powerMonitorLimitAmps(props.overcurrentAmps).toFixed(3)}f;`,
  ]
}
