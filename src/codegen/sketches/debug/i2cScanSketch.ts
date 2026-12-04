/**
 * Debug probe: an I2C bus scan. Reads SDA and SCL as plain inputs before the
 * bus starts (an idle bus is held high by its pull-ups), then starts the bus
 * the way the project does (`wireBeginCpp`) and asks every address from 0x08
 * to 0x77 once a second, printing the ones that answer:
 *
 *   FLS_DBG v=1 probe=i2c sdaIdle=1 sclIdle=1 found="3C,68" count=2
 *
 * With a multiplexer on the bus, a part on one of its channels is reachable
 * only while that channel is open, and a part on the controller bus answers
 * whichever channel is open. So the scan first asks with every channel shut,
 * which is the controller bus alone, then opens channels and lists only what
 * the controller bus did not answer. `muxOk` says whether the multiplexer
 * took every command.
 *
 * For a part on a channel, `trunk` is the controller bus and `found` is the
 * part's channel:
 *
 *   FLS_DBG v=1 probe=i2c sdaIdle=1 sclIdle=1 trunk="70" found="29" count=1 muxOk=1
 *
 * For the multiplexer itself, `found` is the controller bus and `ch0`… each
 * of its channels:
 *
 *   FLS_DBG v=1 probe=i2c sdaIdle=1 sclIdle=1 found="70" count=1 ch0="3C" ch1="" … muxOk=1
 *
 * A multiplexer on another's channel is reached through `way`, the channels
 * opened before it, outermost first. The scan opens them at the head of each
 * pass, `wayOk` says whether every one took, and `trunk` (or the mux's own
 * `found`) is then what answers with the way open and the multiplexer's own
 * channels shut: the controller bus and every channel on the way.
 */

export const I2C_SCAN_PROBE_KIND = 'i2c'

export interface I2cScanTarget {
  /** The bus start line for this board, from `wireBeginCpp`. */
  wireBegin: string
  /** The pins to read idle levels from: numbers on ESP boards, else the core's SDA/SCL. */
  sda: number | 'SDA'
  scl: number | 'SCL'
  /** The multiplexer channel the part under test is on. */
  channel?: { muxAddress: number; channel: number }
  /** The multiplexer under test, and how many channels it has. */
  channels?: { muxAddress: number; count: number }
  /** The channels opened before that multiplexer, outermost first; none when it is on the controller bus. */
  way?: { muxAddress: number; channel: number }[]
}

const pinExpr = (pin: number | string) => (typeof pin === 'number' ? String(Math.max(0, Math.min(255, Math.trunc(pin)))) : pin)
const hex = (value: number) => `0x${Math.max(0, Math.min(0x7f, Math.trunc(value))).toString(16).toUpperCase().padStart(2, '0')}`
const clampChannel = (channel: number) => Math.max(0, Math.min(7, Math.trunc(channel)))
const channelCount = (count: number) => Math.max(1, Math.min(8, Math.trunc(count)))

const ON_TRUNK = 'onTrunk[address >> 3] & (1 << (address & 7))'
const MARK_TRUNK = 'onTrunk[address >> 3] |= (uint8_t)(1 << (address & 7));'
const EACH_ADDRESS = 'for (uint8_t address = 0x08; address <= 0x77; address++)'

/** Prints a quoted list field: ` name="` before the loop, `"` after it. */
const openList = (name: string) => `  Serial.print(F(" ${name}=\\""));\n`
const closeList = '  Serial.print(\'"\');\n'

/** The scan of one bus, printing each address that answers. */
function scanLines(options: { skipTrunk?: boolean; markTrunk?: boolean; count: string; indent?: string }): string {
  const pad = options.indent ?? '  '
  const skip = options.skipTrunk ? `${pad}  if (${ON_TRUNK}) continue;\n` : ''
  const mark = options.markTrunk ? ` ${MARK_TRUNK}` : ''
  return `${pad}${EACH_ADDRESS} {\n${skip}${pad}  if (answers(address)) {${mark} printAddress(address, ${options.count}); }\n${pad}}\n`
}

function loopBody(target: I2cScanTarget): string {
  const head = `  Serial.print(F("FLS_DBG v=1 probe=${I2C_SCAN_PROBE_KIND} sdaIdle="));
  Serial.print(sdaIdle);
  Serial.print(F(" sclIdle="));
  Serial.print(sclIdle);
`
  const count = '  Serial.print(F(" count="));\n  Serial.print(count);\n'
  const hasWay = (target.way?.length ?? 0) > 0
  const muxOk = `${hasWay ? '  Serial.print(F(" wayOk="));\n  Serial.print(wayOk ? 1 : 0);\n' : ''}  Serial.print(F(" muxOk="));\n  Serial.print(muxOk ? 1 : 0);\n`
  const shut = `${hasWay ? '  bool wayOk = muxWay();\n' : ''}  bool muxOk = muxSelect(0);`
  if (target.channel) {
    const open = `(uint8_t)(1 << ${clampChannel(target.channel.channel)})`
    return `  memset(onTrunk, 0, sizeof(onTrunk));
${shut}
  uint8_t trunk = 0, count = 0;
${head}${openList('trunk')}${scanLines({ markTrunk: true, count: 'trunk' })}${closeList}  muxOk = muxSelect(${open}) && muxOk;
${openList('found')}${scanLines({ skipTrunk: true, count: 'count' })}${closeList}${count}${muxOk}`
  }
  if (target.channels) {
    return `  memset(onTrunk, 0, sizeof(onTrunk));
${shut}
  uint8_t count = 0;
${head}${openList('found')}${scanLines({ markTrunk: true, count: 'count' })}${closeList}${count}  for (uint8_t channel = 0; channel < ${channelCount(target.channels.count)}; channel++) {
    muxOk = muxSelect((uint8_t)(1 << channel)) && muxOk;
    uint8_t found = 0;
    Serial.print(F(" ch"));
    Serial.print(channel);
    Serial.print(F("=\\""));
${scanLines({ skipTrunk: true, count: 'found', indent: '    ' })}    Serial.print('"');
  }
  muxOk = muxSelect(0) && muxOk;
${muxOk}`
  }
  return `  uint8_t count = 0;
${head}${openList('found')}${scanLines({ count: 'count' })}${closeList}${count}`
}

/** `muxWay()`: opens each channel on the way, outermost first; nothing with none. */
function wayHelper(way: readonly { muxAddress: number; channel: number }[]): string {
  if (way.length === 0) return ''
  const writes = way.map((hop) => `  Wire.beginTransmission(${hex(hop.muxAddress)});
  Wire.write((uint8_t)(1 << ${clampChannel(hop.channel)}));
  ok = Wire.endTransmission() == 0 && ok;
`).join('')
  return `
// The channels on the way to it, outermost first.
static bool muxWay() {
  bool ok = true;
${writes}  return ok;
}
`
}

export function generateI2cScanSketch(target: I2cScanTarget): string {
  const muxAddress = target.channel?.muxAddress ?? target.channels?.muxAddress
  const muxHelpers = muxAddress === undefined ? '' : `
// The multiplexer: one byte, one bit per open channel; 0 shuts them all.
static const uint8_t MUX_ADDR = ${hex(muxAddress)};
static uint8_t onTrunk[16];

static bool muxSelect(uint8_t channels) {
  Wire.beginTransmission(MUX_ADDR);
  Wire.write(channels);
  return Wire.endTransmission() == 0;
}
${wayHelper(target.way ?? [])}`
  return `// Debug: I2C scan — generated by Design Studio for FastLED.
//
// A temporary measuring sketch, not your project. It lists every address that
// answers on the bus, once a second at 115200. Upload the project again when
// you are done.
#include <Wire.h>

static uint8_t sdaIdle = 0, sclIdle = 0;
static uint32_t probePrinted = 0;
${muxHelpers}
static bool answers(uint8_t address) {
  Wire.beginTransmission(address);
  return Wire.endTransmission() == 0;
}

static void printAddress(uint8_t address, uint8_t &count) {
  if (count > 0) Serial.print(',');
  if (address < 0x10) Serial.print('0');
  Serial.print(address, HEX);
  count++;
}

void setup() {
  Serial.begin(115200);
  delay(200);
  pinMode(${pinExpr(target.sda)}, INPUT);
  pinMode(${pinExpr(target.scl)}, INPUT);
  delay(5);
  sdaIdle = digitalRead(${pinExpr(target.sda)});
  sclIdle = digitalRead(${pinExpr(target.scl)});
${target.wireBegin}
  Serial.println(F("FLS_DBG v=1 probe=${I2C_SCAN_PROBE_KIND} state=ready"));
}

void loop() {
  if (millis() - probePrinted < 1000) return;
  probePrinted = millis();
${loopBody(target)}  Serial.println();
}
`
}
