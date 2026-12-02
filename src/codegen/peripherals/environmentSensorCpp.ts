import { sanitizePin } from '../hardwarePins'
import {
  ENVIRONMENT_DRIVER_BY_DEVICE, environmentAddress, environmentSensorSpec, formatEnvironmentAddress, type EnvironmentDriver,
} from '../../state/peripherals/environmentSensor'

/**
 * Ahead of the hoisted prototypes. The .ino preprocessor inserts a prototype
 * for `_bmeBegin` and `_bmeMeasure` above this struct, so the type has to be
 * named before any function or those prototypes fail to compile.
 */
export const ENVIRONMENT_SENSOR_CPP_FORWARD = 'struct _Bme280Calibration;'

/**
 * BME280 register reads and Bosch's floating-point compensation formulas.
 * Keeping this small driver in the generated sketch avoids adding three
 * transitive Arduino libraries for one I2C part.
 */
export const ENVIRONMENT_SENSOR_HELPER_CPP: readonly string[] = [
  '// BME280 temperature, humidity and pressure over the shared I2C bus.',
  'struct _Bme280Calibration {',
  '  uint16_t t1, p1; int16_t t2, t3, p2, p3, p4, p5, p6, p7, p8, p9;',
  '  uint8_t h1, h3; int16_t h2, h4, h5; int8_t h6; float tFine;',
  '};',
  'static bool _bmeReadBytes(uint8_t addr, uint8_t reg, uint8_t *out, uint8_t count) {',
  '  Wire.beginTransmission(addr); Wire.write(reg);',
  '  if (Wire.endTransmission() != 0) return false;',
  '  if (Wire.requestFrom((int)addr, (int)count) != count) return false;',
  '  for (uint8_t i = 0; i < count; ++i) out[i] = Wire.read();',
  '  return true;',
  '}',
  'static bool _bmeRead8(uint8_t addr, uint8_t reg, uint8_t &value) { return _bmeReadBytes(addr, reg, &value, 1); }',
  'static bool _bmeRead16LE(uint8_t addr, uint8_t reg, uint16_t &value) {',
  '  uint8_t b[2]; if (!_bmeReadBytes(addr, reg, b, 2)) return false;',
  '  value = (uint16_t)b[0] | ((uint16_t)b[1] << 8); return true;',
  '}',
  'static bool _bmeWrite8(uint8_t addr, uint8_t reg, uint8_t value) {',
  '  Wire.beginTransmission(addr); Wire.write(reg); Wire.write(value); return Wire.endTransmission() == 0;',
  '}',
  'static bool _bmeBegin(uint8_t addr, _Bme280Calibration &c) {',
  '  uint8_t chip = 0; if (!_bmeRead8(addr, 0xD0, chip) || chip != 0x60) return false;',
  '  uint16_t u = 0;',
  '  if (!_bmeRead16LE(addr, 0x88, c.t1) || !_bmeRead16LE(addr, 0x8A, u)) return false; c.t2 = (int16_t)u;',
  '  if (!_bmeRead16LE(addr, 0x8C, u)) return false; c.t3 = (int16_t)u;',
  '  if (!_bmeRead16LE(addr, 0x8E, c.p1)) return false;',
  '  int16_t *p[] = { &c.p2, &c.p3, &c.p4, &c.p5, &c.p6, &c.p7, &c.p8, &c.p9 };',
  '  for (uint8_t i = 0; i < 8; ++i) { if (!_bmeRead16LE(addr, 0x90 + i * 2, u)) return false; *p[i] = (int16_t)u; }',
  '  if (!_bmeRead8(addr, 0xA1, c.h1) || !_bmeRead16LE(addr, 0xE1, u)) return false; c.h2 = (int16_t)u;',
  '  uint8_t e4 = 0, e5 = 0, e6 = 0, h6 = 0;',
  '  if (!_bmeRead8(addr, 0xE3, c.h3) || !_bmeRead8(addr, 0xE4, e4) || !_bmeRead8(addr, 0xE5, e5) || !_bmeRead8(addr, 0xE6, e6) || !_bmeRead8(addr, 0xE7, h6)) return false;',
  '  c.h4 = (int16_t)(((int16_t)e4 << 4) | (e5 & 0x0F)); if (c.h4 & 0x0800) c.h4 |= (int16_t)0xF000;',
  '  c.h5 = (int16_t)(((int16_t)e6 << 4) | (e5 >> 4)); if (c.h5 & 0x0800) c.h5 |= (int16_t)0xF000;',
  '  c.h6 = (int8_t)h6;',
  '  // Humidity x1, temperature x1, pressure x1, normal mode; one-second standby.',
  '  return _bmeWrite8(addr, 0xF2, 0x01) && _bmeWrite8(addr, 0xF5, 0xA0) && _bmeWrite8(addr, 0xF4, 0x27);',
  '}',
  'static bool _bmeMeasure(uint8_t addr, _Bme280Calibration &c, float &temperature, float &humidity, float &pressureHpa) {',
  '  uint8_t b[8]; if (!_bmeReadBytes(addr, 0xF7, b, 8)) return false;',
  '  int32_t rawP = ((int32_t)b[0] << 12) | ((int32_t)b[1] << 4) | (b[2] >> 4);',
  '  int32_t rawT = ((int32_t)b[3] << 12) | ((int32_t)b[4] << 4) | (b[5] >> 4);',
  '  int32_t rawH = ((int32_t)b[6] << 8) | b[7];',
  '  if (rawT == 0x80000 || rawP == 0x80000 || rawH == 0x8000) return false;',
  '  float v1 = ((float)rawT / 16384.0f - (float)c.t1 / 1024.0f) * (float)c.t2;',
  '  float v2 = ((float)rawT / 131072.0f - (float)c.t1 / 8192.0f);',
  '  v2 = v2 * v2 * (float)c.t3; c.tFine = v1 + v2; temperature = c.tFine / 5120.0f;',
  '  v1 = c.tFine / 2.0f - 64000.0f;',
  '  v2 = v1 * v1 * (float)c.p6 / 32768.0f + v1 * (float)c.p5 * 2.0f;',
  '  v2 = v2 / 4.0f + (float)c.p4 * 65536.0f;',
  '  v1 = ((float)c.p3 * v1 * v1 / 524288.0f + (float)c.p2 * v1) / 524288.0f;',
  '  v1 = (1.0f + v1 / 32768.0f) * (float)c.p1; if (v1 == 0.0f) return false;',
  '  float p = 1048576.0f - (float)rawP; p = (p - v2 / 4096.0f) * 6250.0f / v1;',
  '  v1 = (float)c.p9 * p * p / 2147483648.0f; v2 = p * (float)c.p8 / 32768.0f;',
  '  pressureHpa = (p + (v1 + v2 + (float)c.p7) / 16.0f) / 100.0f;',
  '  float h = c.tFine - 76800.0f;',
  '  h = ((float)rawH - ((float)c.h4 * 64.0f + (float)c.h5 / 16384.0f * h)) *',
  '      ((float)c.h2 / 65536.0f * (1.0f + (float)c.h6 / 67108864.0f * h * (1.0f + (float)c.h3 / 67108864.0f * h)));',
  '  h *= 1.0f - (float)c.h1 * h / 524288.0f; humidity = constrain(h, 0.0f, 100.0f);',
  '  return true;',
  '}',
]

/**
 * BMP280: the BME280's temperature and pressure halves with no humidity cell.
 * Same registers and Bosch formulas, a different chip id, and six data bytes.
 * Its own helper, so a sketch with only a BMP280 carries no humidity code.
 */
const BMP280_FORWARD_CPP = 'struct _Bmp280Calibration;'
const BMP280_HELPER_CPP: readonly string[] = [
  '// BMP280 temperature and pressure over the shared I2C bus.',
  'struct _Bmp280Calibration {',
  '  uint16_t t1, p1; int16_t t2, t3, p2, p3, p4, p5, p6, p7, p8, p9; float tFine;',
  '};',
  'static bool _bmpReadBytes(uint8_t addr, uint8_t reg, uint8_t *out, uint8_t count) {',
  '  Wire.beginTransmission(addr); Wire.write(reg);',
  '  if (Wire.endTransmission() != 0) return false;',
  '  if (Wire.requestFrom((int)addr, (int)count) != count) return false;',
  '  for (uint8_t i = 0; i < count; ++i) out[i] = Wire.read();',
  '  return true;',
  '}',
  'static bool _bmpRead16LE(uint8_t addr, uint8_t reg, uint16_t &value) {',
  '  uint8_t b[2]; if (!_bmpReadBytes(addr, reg, b, 2)) return false;',
  '  value = (uint16_t)b[0] | ((uint16_t)b[1] << 8); return true;',
  '}',
  'static bool _bmpWrite8(uint8_t addr, uint8_t reg, uint8_t value) {',
  '  Wire.beginTransmission(addr); Wire.write(reg); Wire.write(value); return Wire.endTransmission() == 0;',
  '}',
  'static bool _bmpBegin(uint8_t addr, _Bmp280Calibration &c) {',
  '  // 0x58 is the production chip id; 0x56 and 0x57 are early samples.',
  '  uint8_t chip = 0; if (!_bmpReadBytes(addr, 0xD0, &chip, 1) || (chip != 0x58 && chip != 0x56 && chip != 0x57)) return false;',
  '  uint16_t u = 0;',
  '  if (!_bmpRead16LE(addr, 0x88, c.t1) || !_bmpRead16LE(addr, 0x8A, u)) return false; c.t2 = (int16_t)u;',
  '  if (!_bmpRead16LE(addr, 0x8C, u)) return false; c.t3 = (int16_t)u;',
  '  if (!_bmpRead16LE(addr, 0x8E, c.p1)) return false;',
  '  int16_t *p[] = { &c.p2, &c.p3, &c.p4, &c.p5, &c.p6, &c.p7, &c.p8, &c.p9 };',
  '  for (uint8_t i = 0; i < 8; ++i) { if (!_bmpRead16LE(addr, 0x90 + i * 2, u)) return false; *p[i] = (int16_t)u; }',
  '  // Temperature x1, pressure x1, normal mode; one-second standby.',
  '  return _bmpWrite8(addr, 0xF5, 0xA0) && _bmpWrite8(addr, 0xF4, 0x27);',
  '}',
  'static bool _bmpMeasure(uint8_t addr, _Bmp280Calibration &c, float &temperature, float &pressureHpa) {',
  '  uint8_t b[6]; if (!_bmpReadBytes(addr, 0xF7, b, 6)) return false;',
  '  int32_t rawP = ((int32_t)b[0] << 12) | ((int32_t)b[1] << 4) | (b[2] >> 4);',
  '  int32_t rawT = ((int32_t)b[3] << 12) | ((int32_t)b[4] << 4) | (b[5] >> 4);',
  '  if (rawT == 0x80000 || rawP == 0x80000) return false;',
  '  float v1 = ((float)rawT / 16384.0f - (float)c.t1 / 1024.0f) * (float)c.t2;',
  '  float v2 = ((float)rawT / 131072.0f - (float)c.t1 / 8192.0f);',
  '  v2 = v2 * v2 * (float)c.t3; c.tFine = v1 + v2; temperature = c.tFine / 5120.0f;',
  '  v1 = c.tFine / 2.0f - 64000.0f;',
  '  v2 = v1 * v1 * (float)c.p6 / 32768.0f + v1 * (float)c.p5 * 2.0f;',
  '  v2 = v2 / 4.0f + (float)c.p4 * 65536.0f;',
  '  v1 = ((float)c.p3 * v1 * v1 / 524288.0f + (float)c.p2 * v1) / 524288.0f;',
  '  v1 = (1.0f + v1 / 32768.0f) * (float)c.p1; if (v1 == 0.0f) return false;',
  '  float p = 1048576.0f - (float)rawP; p = (p - v2 / 4096.0f) * 6250.0f / v1;',
  '  v1 = (float)c.p9 * p * p / 2147483648.0f; v2 = p * (float)c.p8 / 32768.0f;',
  '  pressureHpa = (p + (v1 + v2 + (float)c.p7) / 16.0f) / 100.0f;',
  '  return true;',
  '}',
]

/**
 * AHT20 and AHT21: one command starts a conversion (0xAC 0x33 0x00) and, 80 ms
 * or more later, six bytes hold a status byte and two 20-bit readings.
 */
const AHT2X_HELPER_CPP: readonly string[] = [
  '// AHT20 / AHT21 temperature and humidity over the shared I2C bus.',
  'static bool _ahtBegin(uint8_t addr) {',
  '  Wire.beginTransmission(addr); Wire.write(0xBE); Wire.write(0x08); Wire.write(0x00); return Wire.endTransmission() == 0;',
  '}',
  'static bool _ahtStart(uint8_t addr) {',
  '  Wire.beginTransmission(addr); Wire.write(0xAC); Wire.write(0x33); Wire.write(0x00); return Wire.endTransmission() == 0;',
  '}',
  'static bool _ahtRead(uint8_t addr, float &temperature, float &humidity) {',
  '  if (Wire.requestFrom((int)addr, 6) != 6) return false;',
  '  uint8_t b[6]; for (uint8_t i = 0; i < 6; ++i) b[i] = Wire.read();',
  '  if (b[0] & 0x80) return false;  // still converting',
  '  uint32_t rawH = ((uint32_t)b[1] << 12) | ((uint32_t)b[2] << 4) | (b[3] >> 4);',
  '  uint32_t rawT = ((uint32_t)(b[3] & 0x0F) << 16) | ((uint32_t)b[4] << 8) | b[5];',
  '  humidity = (float)rawH * 100.0f / 1048576.0f;',
  '  temperature = (float)rawT * 200.0f / 1048576.0f - 50.0f;',
  '  return true;',
  '}',
]

/** Sensirion's reply to every SHT3x and SHT4x read: two 16-bit words, each followed by its CRC-8. */
const SHT_READ_HELPER_CPP: readonly string[] = [
  '// Sensirion CRC-8: polynomial 0x31, start 0xFF, over each two-byte word.',
  'static uint8_t _shtCrc(const uint8_t *data) {',
  '  uint8_t crc = 0xFF;',
  '  for (uint8_t i = 0; i < 2; ++i) {',
  '    crc ^= data[i];',
  '    for (uint8_t bit = 0; bit < 8; ++bit) crc = (crc & 0x80) ? (uint8_t)((crc << 1) ^ 0x31) : (uint8_t)(crc << 1);',
  '  }',
  '  return crc;',
  '}',
  'static bool _shtReadWords(uint8_t addr, uint16_t &first, uint16_t &second) {',
  '  if (Wire.requestFrom((int)addr, 6) != 6) return false;',
  '  uint8_t b[6]; for (uint8_t i = 0; i < 6; ++i) b[i] = Wire.read();',
  '  if (_shtCrc(b) != b[2] || _shtCrc(b + 3) != b[5]) return false;',
  '  first = ((uint16_t)b[0] << 8) | b[1]; second = ((uint16_t)b[3] << 8) | b[4];',
  '  return true;',
  '}',
]

/** SHT30, SHT31 and SHT35: single shot, high repeatability, no clock stretching (0x2400), ready in 15 ms. */
const SHT3X_HELPER_CPP: readonly string[] = [
  '// SHT3x temperature and humidity over the shared I2C bus.',
  'static bool _sht3Start(uint8_t addr) {',
  '  Wire.beginTransmission(addr); Wire.write(0x24); Wire.write(0x00); return Wire.endTransmission() == 0;',
  '}',
  'static bool _sht3Read(uint8_t addr, float &temperature, float &humidity) {',
  '  uint16_t rawT = 0, rawH = 0; if (!_shtReadWords(addr, rawT, rawH)) return false;',
  '  temperature = -45.0f + 175.0f * (float)rawT / 65535.0f;',
  '  humidity = 100.0f * (float)rawH / 65535.0f;',
  '  return true;',
  '}',
]

/** SHT40, SHT41 and SHT45: high-precision measurement (0xFD), ready in 10 ms. */
const SHT4X_HELPER_CPP: readonly string[] = [
  '// SHT4x temperature and humidity over the shared I2C bus.',
  'static bool _sht4Start(uint8_t addr) {',
  '  Wire.beginTransmission(addr); Wire.write(0xFD); return Wire.endTransmission() == 0;',
  '}',
  'static bool _sht4Read(uint8_t addr, float &temperature, float &humidity) {',
  '  uint16_t rawT = 0, rawH = 0; if (!_shtReadWords(addr, rawT, rawH)) return false;',
  '  temperature = -45.0f + 175.0f * (float)rawT / 65535.0f;',
  '  humidity = constrain(-6.0f + 125.0f * (float)rawH / 65535.0f, 0.0f, 100.0f);',
  '  return true;',
  '}',
]

/*
 * DHT22 / AM2302: temperature and humidity on one data pin, no bus.
 *
 * The controller holds the line low for a little over 1 ms and releases it.
 * The sensor answers with 80 us low and 80 us high, then 40 bits, each 50 us
 * low followed by a high of about 27 us for a 0 and 70 us for a 1: two bytes
 * of humidity, two of temperature (tenths, the top bit of temperature its
 * sign) and their sum. A read takes about 5 ms and is timed with `micros()`
 * with interrupts left on, so the LED output is not disturbed; an interrupt
 * that lands inside a bit spoils the sum, and that read is thrown away.
 *
 * The sensor converts no faster than once in 2 s, so it is read every 2.5 s
 * and first after 2 s of power. The last good reading is held through two
 * bad reads in a row and dropped to 0 at the third, which is a missing sensor.
 *
 * A DHT11 sends the same 40 bits after a start low of at least 18 ms, too
 * long to wait out in a frame. Its loop drives the line low on one pass and
 * reads on the first pass 20 ms or more later, so `_dhtReceive` starts at the
 * release and is shared. Its bytes are a whole number and a tenths digit, not
 * a 16-bit count of tenths.
 */
const DHT_RECEIVE_HELPER_CPP: readonly string[] = [
  '// The 40 bits a DHT sensor answers with once its data line is released.',
  'static bool _dhtHeld(uint8_t pin, uint8_t level, uint16_t timeoutUs, uint16_t &heldUs) {',
  '  const uint32_t from = micros();',
  '  while (digitalRead(pin) == level) {',
  '    if ((uint32_t)(micros() - from) > timeoutUs) return false;',
  '  }',
  '  heldUs = (uint16_t)(micros() - from);',
  '  return true;',
  '}',
  'static bool _dhtReceive(uint8_t pin, uint8_t data[5]) {',
  '  uint16_t held = 0;',
  '  for (uint8_t i = 0; i < 5; ++i) data[i] = 0;',
  '  pinMode(pin, INPUT_PULLUP);',
  '  // The line rises, then the sensor answers: low, high, and the first bit begins.',
  '  if (!_dhtHeld(pin, HIGH, 200, held) || !_dhtHeld(pin, LOW, 200, held) || !_dhtHeld(pin, HIGH, 200, held)) return false;',
  '  for (uint8_t i = 0; i < 40; ++i) {',
  '    if (!_dhtHeld(pin, LOW, 150, held) || !_dhtHeld(pin, HIGH, 150, held)) return false;',
  '    data[i / 8] = (uint8_t)((data[i / 8] << 1) | (held > 45 ? 1 : 0));',
  '  }',
  '  return (uint8_t)(data[0] + data[1] + data[2] + data[3]) == data[4];',
  '}',
]

const DHT22_HELPER_CPP: readonly string[] = [
  '// DHT22 / AM2302 temperature and humidity sensor on one data pin.',
  'static bool _dhtRead(uint8_t pin, float &temperature, float &humidity) {',
  '  uint8_t data[5];',
  '  pinMode(pin, OUTPUT); digitalWrite(pin, LOW); delayMicroseconds(1100);',
  '  if (!_dhtReceive(pin, data)) return false;',
  '  humidity = constrain((float)(((uint16_t)data[0] << 8) | data[1]) * 0.1f, 0.0f, 100.0f);',
  '  temperature = (float)(((uint16_t)(data[2] & 0x7F) << 8) | data[3]) * ((data[2] & 0x80) ? -0.1f : 0.1f);',
  '  return true;',
  '}',
]

const DHT11_HELPER_CPP: readonly string[] = [
  '// DHT11 temperature and humidity sensor on one data pin; the caller has held the line low.',
  'static bool _dht11Read(uint8_t pin, float &temperature, float &humidity) {',
  '  uint8_t data[5];',
  '  if (!_dhtReceive(pin, data)) return false;',
  '  humidity = constrain((float)data[0] + (float)data[1] * 0.1f, 0.0f, 100.0f);',
  '  // Below zero the top bit of the tenths byte is set and the whole number counts down from -1.',
  '  temperature = ((data[3] & 0x80) ? -1.0f - (float)data[2] : (float)data[2]) + (float)(data[3] & 0x0F) * 0.1f;',
  '  return true;',
  '}',
]

/** The least time between reads of a DHT22, and the wait after power-up before the first. */
const DHT22_READ_INTERVAL_MS = 2500
const DHT22_POWER_UP_MS = 2000

function dht22LoopCpp(
  id: string, pin: number, local: (port: 'temperature' | 'humidity' | 'pressure') => string,
): string[] {
  return [
    `  static bool _dhtRead_${id} = false;`,
    `  static uint8_t _dhtMissed_${id} = 0;`,
    `  static uint32_t _dhtAt_${id} = 0;`,
    `  static float _dhtT_${id} = 0.0f;`,
    `  static float _dhtH_${id} = 0.0f;`,
    `  if (_dhtRead_${id} ? (uint32_t)(millis() - _dhtAt_${id}) >= ${DHT22_READ_INTERVAL_MS}u : millis() >= ${DHT22_POWER_UP_MS}u) {`,
    `    _dhtRead_${id} = true; _dhtAt_${id} = millis();`,
    `    if (_dhtRead(${pin}, _dhtT_${id}, _dhtH_${id})) _dhtMissed_${id} = 0;`,
    `    else if (_dhtMissed_${id} < 3 && ++_dhtMissed_${id} == 3) { _dhtT_${id} = 0.0f; _dhtH_${id} = 0.0f; }`,
    `  }`,
    `  float ${local('temperature')} = _dhtT_${id}, ${local('humidity')} = _dhtH_${id}, ${local('pressure')} = 0.0f;`,
  ]
}

/** How long a DHT11's start signal is held low before it is released and read. */
const DHT11_START_LOW_MS = 20

function dht11LoopCpp(
  id: string, pin: number, local: (port: 'temperature' | 'humidity' | 'pressure') => string,
): string[] {
  return [
    `  static bool _dhtRead_${id} = false;`,
    `  static bool _dhtLow_${id} = false;`,
    `  static uint8_t _dhtMissed_${id} = 0;`,
    `  static uint32_t _dhtAt_${id} = 0;`,
    `  static float _dhtT_${id} = 0.0f;`,
    `  static float _dhtH_${id} = 0.0f;`,
    `  if (_dhtLow_${id}) {`,
    `    if ((uint32_t)(millis() - _dhtAt_${id}) >= ${DHT11_START_LOW_MS}u) {`,
    `      _dhtLow_${id} = false;`,
    `      if (_dht11Read(${pin}, _dhtT_${id}, _dhtH_${id})) _dhtMissed_${id} = 0;`,
    `      else if (_dhtMissed_${id} < 3 && ++_dhtMissed_${id} == 3) { _dhtT_${id} = 0.0f; _dhtH_${id} = 0.0f; }`,
    `    }`,
    `  } else if (_dhtRead_${id} ? (uint32_t)(millis() - _dhtAt_${id}) >= ${DHT22_READ_INTERVAL_MS}u : millis() >= ${DHT22_POWER_UP_MS}u) {`,
    `    _dhtRead_${id} = true; _dhtLow_${id} = true; _dhtAt_${id} = millis();`,
    `    pinMode(${pin}, OUTPUT); digitalWrite(${pin}, LOW);`,
    `  }`,
    `  float ${local('temperature')} = _dhtT_${id}, ${local('humidity')} = _dhtH_${id}, ${local('pressure')} = 0.0f;`,
  ]
}

/** The driver a node's part is read with; null for an unknown part or chip. */
export function environmentDriver(props: Record<string, unknown>): EnvironmentDriver | null {
  const device = environmentSensorSpec(props.partId)?.device
  return device ? ENVIRONMENT_DRIVER_BY_DEVICE[device] ?? null : null
}

function driversOf(sensors: readonly Record<string, unknown>[]): Set<EnvironmentDriver> {
  return new Set(sensors.flatMap((props) => {
    const driver = environmentDriver(props)
    return driver ? [driver] : []
  }))
}

/** Struct forward declarations for the sensors a sketch reads, ahead of the hoisted prototypes. */
export function environmentSensorForwardsCpp(sensors: readonly Record<string, unknown>[]): string[] {
  const drivers = driversOf(sensors)
  return [
    ...(drivers.has('bme280') ? [ENVIRONMENT_SENSOR_CPP_FORWARD] : []),
    ...(drivers.has('bmp280') ? [BMP280_FORWARD_CPP] : []),
  ]
}

/**
 * The driver code for exactly the chips a sketch reads, as whole blocks. A
 * generator that gathers helpers from each node keeps them as a set of
 * blocks, so the Sensirion read the SHT3x and SHT4x share is a block of its
 * own and is emitted once when a sketch has both.
 */
export function environmentSensorHelperBlocksCpp(sensors: readonly Record<string, unknown>[]): string[] {
  const drivers = driversOf(sensors)
  return [
    ...(drivers.has('bme280') ? [ENVIRONMENT_SENSOR_HELPER_CPP] : []),
    ...(drivers.has('bmp280') ? [BMP280_HELPER_CPP] : []),
    ...(drivers.has('aht2x') ? [AHT2X_HELPER_CPP] : []),
    ...(drivers.has('sht3x') || drivers.has('sht4x') ? [SHT_READ_HELPER_CPP] : []),
    ...(drivers.has('sht3x') ? [SHT3X_HELPER_CPP] : []),
    ...(drivers.has('sht4x') ? [SHT4X_HELPER_CPP] : []),
    ...(drivers.has('dht22') || drivers.has('dht11') ? [DHT_RECEIVE_HELPER_CPP] : []),
    ...(drivers.has('dht22') ? [DHT22_HELPER_CPP] : []),
    ...(drivers.has('dht11') ? [DHT11_HELPER_CPP] : []),
  ].map((block) => block.join('\n'))
}

/** The struct forward declarations the given helper blocks need. */
export function environmentSensorForwardsForHelpersCpp(helpers: readonly string[]): string[] {
  return [
    ...(helpers.some((block) => block.includes('struct _Bme280Calibration {')) ? [ENVIRONMENT_SENSOR_CPP_FORWARD] : []),
    ...(helpers.some((block) => block.includes('struct _Bmp280Calibration {')) ? [BMP280_FORWARD_CPP] : []),
  ]
}

/** How often the sensor is read: the BME280's and BMP280's standby time, and ample for a single-shot chip. */
const ENVIRONMENT_READ_INTERVAL_MS = 1000

/**
 * A chip that converts on command: each pass reads the conversion the pass
 * before started, then starts the next, so the sketch never waits on the chip.
 */
function singleShotLoopCpp(
  id: string, address: string, prefix: '_aht' | '_sht3' | '_sht4', begin: string | null,
  local: (port: 'temperature' | 'humidity' | 'pressure') => string,
): string[] {
  const started = `_envStarted_${id}`
  return [
    `  static bool _envRead_${id} = false;`,
    ...(begin ? [`  static bool _envReady_${id} = false;`] : []),
    `  static bool ${started} = false;`,
    `  static uint32_t _envAt_${id} = 0;`,
    `  static float _envT_${id} = 0.0f;`,
    `  static float _envH_${id} = 0.0f;`,
    `  if (!_envRead_${id} || (uint32_t)(millis() - _envAt_${id}) >= ${ENVIRONMENT_READ_INTERVAL_MS}u) {`,
    `    _envRead_${id} = true; _envAt_${id} = millis();`,
    `    if (${started} && !${prefix}Read(${address}, _envT_${id}, _envH_${id})) { _envT_${id} = 0.0f; _envH_${id} = 0.0f;${begin ? ` _envReady_${id} = false;` : ''} }`,
    ...(begin
      ? [
          // A pass that initialises the chip leaves it 1 s to settle before the first conversion.
          `    if (!_envReady_${id}) { _envReady_${id} = ${begin}(${address}); ${started} = false; }`,
          `    else ${started} = ${prefix}Start(${address});`,
        ]
      : [`    ${started} = ${prefix}Start(${address});`]),
    `  }`,
    `  float ${local('temperature')} = _envT_${id}, ${local('humidity')} = _envH_${id}, ${local('pressure')} = 0.0f;`,
  ]
}

export function environmentAddressCpp(props: Record<string, unknown>): string {
  const spec = environmentSensorSpec(props.partId)
  if (!spec) return ''
  // A chip on a pin of its own has no address.
  if (spec.defaultI2cAddress === undefined) return ''
  return formatEnvironmentAddress(environmentAddress(props) ?? spec.defaultI2cAddress)
}

export function environmentSensorLoopCpp(
  props: Record<string, unknown>,
  id: string,
  local: (port: 'temperature' | 'humidity' | 'pressure') => string,
): string[] {
  const address = environmentAddressCpp(props)
  const driver = environmentDriver(props)
  if (driver === 'dht22') return dht22LoopCpp(id, sanitizePin(props.pin, 4), local)
  if (driver === 'dht11') return dht11LoopCpp(id, sanitizePin(props.pin, 4), local)
  if (driver === 'aht2x') return singleShotLoopCpp(id, address, '_aht', '_ahtBegin', local)
  if (driver === 'sht3x') return singleShotLoopCpp(id, address, '_sht3', null, local)
  if (driver === 'sht4x') return singleShotLoopCpp(id, address, '_sht4', null, local)
  if (driver === 'bmp280') {
    return [
      `  static _Bmp280Calibration _bmpCal_${id} = {};`,
      `  static bool _bmpReady_${id} = false;`,
      `  static bool _bmpRead_${id} = false;`,
      `  static uint32_t _bmpAt_${id} = 0;`,
      `  static float _bmpT_${id} = 0.0f;`,
      `  static float _bmpP_${id} = 0.0f;`,
      `  if (!_bmpRead_${id} || (uint32_t)(millis() - _bmpAt_${id}) >= ${ENVIRONMENT_READ_INTERVAL_MS}u) {`,
      `    _bmpRead_${id} = true; _bmpAt_${id} = millis();`,
      `    if (!_bmpReady_${id}) _bmpReady_${id} = _bmpBegin(${address}, _bmpCal_${id});`,
      `    if (!_bmpReady_${id} || !_bmpMeasure(${address}, _bmpCal_${id}, _bmpT_${id}, _bmpP_${id})) {`,
      `      _bmpReady_${id} = false; _bmpT_${id} = 0.0f; _bmpP_${id} = 0.0f;`,
      `    }`,
      `  }`,
      `  float ${local('temperature')} = _bmpT_${id}, ${local('humidity')} = 0.0f, ${local('pressure')} = _bmpP_${id};`,
    ]
  }
  // The sensor is set to convert once a second (standby 1000 ms in
  // `_bmeBegin`), so reading it every frame fetched the same sample about
  // sixty times and ran the float compensation each time. Read at the rate it
  // samples and hold the result between; a missing sensor is retried at the
  // same rate rather than on every frame.
  return [
    `  static _Bme280Calibration _bmeCal_${id} = {};`,
    `  static bool _bmeReady_${id} = false;`,
    `  static bool _bmeRead_${id} = false;`,
    `  static uint32_t _bmeAt_${id} = 0;`,
    `  static float _bmeT_${id} = 0.0f;`,
    `  static float _bmeH_${id} = 0.0f;`,
    `  static float _bmeP_${id} = 0.0f;`,
    `  if (!_bmeRead_${id} || (uint32_t)(millis() - _bmeAt_${id}) >= ${ENVIRONMENT_READ_INTERVAL_MS}u) {`,
    `    _bmeRead_${id} = true; _bmeAt_${id} = millis();`,
    `    if (!_bmeReady_${id}) _bmeReady_${id} = _bmeBegin(${address}, _bmeCal_${id});`,
    `    if (!_bmeReady_${id} || !_bmeMeasure(${address}, _bmeCal_${id}, _bmeT_${id}, _bmeH_${id}, _bmeP_${id})) {`,
    `      _bmeReady_${id} = false; _bmeT_${id} = 0.0f; _bmeH_${id} = 0.0f; _bmeP_${id} = 0.0f;`,
    `    }`,
    `  }`,
    `  float ${local('temperature')} = _bmeT_${id}, ${local('humidity')} = _bmeH_${id}, ${local('pressure')} = _bmeP_${id};`,
  ]
}
