import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { TFT_TOUCH_CPP_HELPERS } from '../tftTouchCpp'

/*
 * `_xptPoint` run on the host against an emulated XPT2046.
 *
 * The digitiser converts whatever channel it is asked for, finger or not, so a
 * panel whose pen interrupt is left unwired has nothing but the pressure
 * channels to say whether anyone is touching it. Before Z1/Z2 were read such a
 * panel reported a press on every pass, at whatever the idle sheet read.
 */

const nativeGpp = spawnSync('g++', ['--version']).status === 0
const wslGpp = !nativeGpp && process.platform === 'win32'
  && spawnSync('wsl', ['--exec', 'g++', '--version']).status === 0
const compilerPath = (value: string) => wslGpp
  ? value.replace(/\\/g, '/').replace(/^([a-z]):/i, (_, drive: string) => `/mnt/${drive.toLowerCase()}`)
  : value

describe('XPT2046 sampling, as text', () => {
  it('tests pressure only when no pen interrupt is wired, and reads each axis as a median', () => {
    const point = TFT_TOUCH_CPP_HELPERS.slice(TFT_TOUCH_CPP_HELPERS.indexOf('static bool _xptPoint('))
    expect(point).toMatch(/if \(irq != 255\) \{\s*if \(digitalRead\(irq\) != LOW\) return false;\s*\} else if \(!_xptPressed\(/)
    expect(point).toMatch(/_xptAxis\(cs, sck, mosi, miso, 0xD0\)/)
    expect(point).toMatch(/_xptAxis\(cs, sck, mosi, miso, 0x90\)/)
    expect(TFT_TOUCH_CPP_HELPERS).toMatch(/_xptRead12\(cs, sck, mosi, miso, 0xB0\)/)
    expect(TFT_TOUCH_CPP_HELPERS).toMatch(/_xptRead12\(cs, sck, mosi, miso, 0xC0\)/)
  })
})

describe.skipIf(!nativeGpp && !wslGpp)('XPT2046 sampling, executed', () => {
  it('reports no press from an untouched polled panel, and a median point from a touched one', () => {
    const directory = path.resolve(mkdtempSync(path.join(tmpdir(), 'xpt-touch-')))
    if (!directory.startsWith(path.resolve(tmpdir()) + path.sep)) throw new Error('Unexpected native-test directory')
    try {
      const source = path.join(directory, 'xpt.cpp')
      const binary = path.join(directory, nativeGpp && process.platform === 'win32' ? 'xpt.exe' : 'xpt')
      writeFileSync(source, `#include <cstdint>
#include <cassert>
#include <cstdio>
#define SPI_HAS_TRANSACTION
enum { MSBFIRST, SPI_MODE0, LOW, HIGH };
template <typename T> T constrain(T v, T lo, T hi) { return v < lo ? lo : (v > hi ? hi : v); }
struct SPISettings { SPISettings(int, int, int) {} };

// The emulated digitiser: what each channel converts to, and a queue of one-off
// readings that replace the steady value for the next conversions of a channel.
struct Channel { uint16_t steady; uint16_t queue[8]; int queued; int reads; };
Channel channels[4];  // X (0xD0), Y (0x90), Z1 (0xB0), Z2 (0xC0)
int current = -1;
int irqLevel = HIGH;
int channelOf(uint8_t command) {
  switch (command) { case 0xD0: return 0; case 0x90: return 1; case 0xB0: return 2; case 0xC0: return 3; }
  assert(false); return -1;
}
struct MockSPI {
  void beginTransaction(SPISettings) {}
  void endTransaction() {}
  void transfer(uint8_t command) { current = channelOf(command); }
  uint16_t transfer16(uint16_t) {
    Channel &c = channels[current];
    uint16_t value = c.reads < c.queued ? c.queue[c.reads] : c.steady;
    c.reads++;
    return (uint16_t)(value << 3);
  }
} SPI;
void digitalWrite(uint8_t, int) {}
int digitalRead(uint8_t) { return irqLevel; }

${TFT_TOUCH_CPP_HELPERS}

void reset(uint16_t x, uint16_t y, uint16_t z1, uint16_t z2) {
  uint16_t steady[4] = { x, y, z1, z2 };
  for (int i = 0; i < 4; i++) { channels[i] = Channel(); channels[i].steady = steady[i]; }
}

int main() {
  int16_t px = -1, py = -1;
  uint16_t rawX = 7, rawY = 7;
  // Untouched, nothing wired to IRQ: Z1 near 0 and Z2 near full scale.
  reset(1800, 2100, 3, 4090);
  assert(!_xptPoint(6, 255, 255, 255, 255, 0, 4095, 0, 4095, 240, 320, 0, px, py, rawX, rawY));
  assert(rawX == 7 && rawY == 7);
  // A bus stuck high or low reads Z1 and Z2 alike, and is no press either.
  reset(4095, 4095, 4095, 4095);
  assert(!_xptPoint(6, 255, 255, 255, 255, 0, 4095, 0, 4095, 240, 320, 0, px, py, rawX, rawY));
  reset(0, 0, 0, 0);
  assert(!_xptPoint(6, 255, 255, 255, 255, 0, 4095, 0, 4095, 240, 320, 0, px, py, rawX, rawY));

  // Touched: the first X conversion is thrown away, and one spike among the
  // three kept is outvoted.
  reset(2000, 1000, 600, 2500);
  channels[0].queued = 4;
  channels[0].queue[0] = 4000; channels[0].queue[1] = 2000; channels[0].queue[2] = 3900; channels[0].queue[3] = 2002;
  assert(_xptPoint(6, 255, 255, 255, 255, 0, 4095, 0, 4095, 240, 320, 0, px, py, rawX, rawY));
  assert(rawX == 2002 && rawY == 1000);
  assert(channels[0].reads == 4 && channels[1].reads == 4);
  // Pressure is checked before and after the position.
  assert(channels[2].reads == 2 && channels[3].reads == 2);

  // A finger lifted during the read is not reported at the point it left.
  reset(2000, 1000, 600, 2500);
  channels[2].queued = 1; channels[2].queue[0] = 600;
  channels[2].steady = 2;
  channels[3].queued = 1; channels[3].queue[0] = 2500;
  channels[3].steady = 4093;
  assert(!_xptPoint(6, 255, 255, 255, 255, 0, 4095, 0, 4095, 240, 320, 0, px, py, rawX, rawY));

  // A wired pen interrupt keeps the say: high is no press, and no pressure is read.
  reset(2000, 1000, 3, 4090);
  irqLevel = HIGH;
  assert(!_xptPoint(6, 5, 255, 255, 255, 0, 4095, 0, 4095, 240, 320, 0, px, py, rawX, rawY));
  irqLevel = LOW;
  assert(_xptPoint(6, 5, 255, 255, 255, 0, 4095, 0, 4095, 240, 320, 0, px, py, rawX, rawY));
  assert(channels[2].reads == 0 && channels[3].reads == 0);
  assert(rawX == 2000 && rawY == 1000);
  puts("ok");
}
`)
      const args = ['-std=c++17', '-Wall', '-Wextra', '-Werror', source, '-o', binary]
      execFileSync(wslGpp ? 'wsl' : 'g++', wslGpp ? ['--exec', 'g++', ...args.map(compilerPath)] : args)
      const output = execFileSync(wslGpp ? 'wsl' : binary, wslGpp ? ['--exec', compilerPath(binary)] : []).toString()
      expect(output.trim()).toBe('ok')
    } finally {
      rmSync(directory, { recursive: true, force: true })
    }
  }, 60_000)
})
