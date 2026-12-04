/**
 * The sketch's animation clock over weeks of uptime, compiled with the host
 * `g++`: the emitted `t` line, the integrated speed and drift phases, and the
 * Sunrise and Lightning blocks, run frame by frame across the first wrap of
 * the clock, at day 40, and across the 2^32 ms rollover of `millis()`.
 * Float seconds since power-on, the clock before the wrap, are measured
 * alongside to show what the wrap fixes. Skipped where no `g++` exists.
 */
import { describe, expect, it } from 'vitest'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import type { StudioNode } from '../../../state/graphStore'
import { GENERATIVE_EMITTERS } from '../../../nodes/generative/codegen'
import { driftPhasesCpp, speedPhaseCpp } from '../../../nodes/shared/speedClockCpp'
import { ANIM_WRAP_MS, masterClockLoopCpp } from '../masterSpeedCpp'

const HAS_GPP = spawnSync('g++', ['--version']).status === 0

/** One node's emitted block, with a probe line appended after the first line containing `after`. */
function nodeBlock(type: string, props: Record<string, number>, after: string, probe: string): string[] {
  const lines: string[] = []
  const node = { id: type, data: { nodeType: type, properties: props } } as unknown as StudioNode
  const emit = GENERATIVE_EMITTERS[type]
  emit({
    node, id: type, p: props, ln: (line: string) => lines.push(line),
    f: (_port: string, prop: string, fallback: number) => String(props[prop] ?? fallback),
    ownBuf: () => `buf_${type}`, incoming: new Map(), boolExpr: () => 'false', needsT: { v: false },
  } as never)
  const at = lines.findIndex((line) => line.includes(after))
  if (at < 0) throw new Error(`${type}: no line contains ${after}`)
  lines.splice(at + 1, 0, `    ${probe}`)
  return lines
}

const plainClock = masterClockLoopCpp({ present: false, speedExpr: null, initial: 1, min: 0, max: 4 })
const halfClock = masterClockLoopCpp({ present: true, speedExpr: null, initial: 0.5, min: 0, max: 4 })

function program(): string {
  const speed: string[] = []
  const phase = speedPhaseCpp((line) => speed.push(line), 'probe', '1.0f')
  const drift: string[] = []
  driftPhasesCpp((line) => drift.push(line), '_dLast', '_dDt', [['_dPhase', '1.0f']])
  return `#include <cstdint>
#include <cstdio>
#include <cmath>
#include <algorithm>
using std::min; using std::max; using std::isfinite;
#define NUM_LEDS 1
struct CRGB { uint8_t r, g, b; CRGB() : r(0), g(0), b(0) {} CRGB(uint8_t a, uint8_t c, uint8_t d) : r(a), g(c), b(d) {} };
static void fill_solid(CRGB *p, int n, CRGB c) { for (int i = 0; i < n; i++) p[i] = c; }
#define constrain(v, lo, hi) ((v) < (lo) ? (lo) : ((v) > (hi) ? (hi) : (v)))
static uint32_t g_ms;
static uint32_t millis() { return g_ms; }
static CRGB buf_Sunrise[1], buf_Lightning[1];
static float g_sun = 0, g_bolt = 0;
struct Out { float t, phase, drift, sun, bolt; };

static Out frame(uint32_t ms) {
  g_ms = ms;
${plainClock.join('\n')}
${speed.join('\n')}
${drift.join('\n')}
${nodeBlock('Sunrise', { mode: 0, start: 8000, duration: 1000 }, '_p=isfinite', 'g_sun=_p;').join('\n')}
${nodeBlock('Lightning', { rate: 6, intensity: 1 }, 'expf(-(_dt-_le)', 'g_bolt=_lvl;').join('\n')}
  return Out{ t, ${phase}, _dPhase, g_sun, g_bolt };
}

static float half(uint32_t ms) {
  g_ms = ms;
${halfClock.join('\n')}
  return t;
}

/* Runs frames 16 ms apart from \`from\` for \`count\` frames and reports the
   worst step error, the wraps seen, and what the probes did. */
static void window(const char *name, uint32_t from, uint32_t count) {
  float worst = 0, oldWorst = 0, halfWorst = 0, maxPhase = 0, maxDrift = 0, lastSun = -1;
  int wraps = 0, phaseResets = 0, sunDrops = 0, strikes = 0, strikesAfterWrap = 0;
  Out prev = frame(from); float prevOld = (float)from / 1000.0f, prevHalf = half(from);
  for (uint32_t i = 1; i < count; i++) {
    uint32_t ms = from + i * 16u;
    Out o = frame(ms);
    float old = (float)ms / 1000.0f, h = half(ms);
    if (o.t < prev.t) wraps++;
    else worst = fmaxf(worst, fabsf((o.t - prev.t) - 0.016f));
    if (old >= prevOld) oldWorst = fmaxf(oldWorst, fabsf((old - prevOld) - 0.016f));
    if (h >= prevHalf) halfWorst = fmaxf(halfWorst, fabsf((h - prevHalf) - 0.008f));
    if (o.phase < prev.phase) phaseResets++;
    if (o.sun < prev.sun) sunDrops++;
    if (o.bolt > 0.5f && prev.bolt <= 0.5f) { strikes++; if (wraps) strikesAfterWrap++; }
    maxPhase = fmaxf(maxPhase, o.phase); maxDrift = fmaxf(maxDrift, o.drift);
    lastSun = o.sun;
    prev = o; prevOld = old; prevHalf = h;
  }
  printf("%s wraps=%d worstMs=%.3f oldWorstMs=%.3f halfWorstMs=%.3f phaseResets=%d maxPhase=%.1f maxDrift=%.1f sunDrops=%d sun=%.2f strikes=%d afterWrap=%d\\n",
    name, wraps, worst * 1000, oldWorst * 1000, halfWorst * 1000, phaseResets, maxPhase, maxDrift, sunDrops, lastSun, strikes, strikesAfterWrap);
}

int main() {
  window("boot", 16u, 9200000u / 16u);
  window("day40", 40u * 86400000u, 20000u);
  window("rollover", 0xFFFFFFFFu - 30000u, 4000u);
  return 0;
}
`
}

function parse(line: string): Record<string, number> {
  return Object.fromEntries(line.split(' ').slice(1).map((pair) => {
    const [key, value] = pair.split('=')
    return [key, Number(value)]
  }))
}

describe.skipIf(!HAS_GPP)('animation clock over weeks of uptime', () => {
  it('steps within a millisecond, wraps cleanly, and keeps Sunrise and Lightning going', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'anim-clock-'))
    try {
      const source = path.join(dir, 'clock.cpp'), binary = path.join(dir, 'clock')
      writeFileSync(source, program())
      execFileSync('g++', ['-O2', '-Wall', '-Wno-unused-variable', '-Wno-unused-but-set-variable', '-o', binary, source])
      const lines = execFileSync(binary, { encoding: 'utf8' }).trim().split('\n')
      const [boot, day40, rollover] = lines.map(parse)
      const wrapSec = ANIM_WRAP_MS / 1000

      // From power-on past the first wrap at 8388.608 s.
      expect(boot.wraps).toBe(1)
      expect(boot.worstMs).toBeLessThan(1)
      // Speed and drift phases start again at the wrap, so they stay as small as t.
      expect(boot.phaseResets).toBe(1)
      expect(boot.maxPhase).toBeLessThan(wrapSec + 1)
      expect(boot.maxDrift).toBeLessThan(wrapSec + 1)
      // A Sunrise from 8000 s to 9000 s straddles the wrap and still finishes, never dimming.
      expect(boot.sunDrops).toBe(0)
      expect(boot.sun).toBe(1)
      // Six strikes a minute go on after the wrap; before, the next strike waited for t to catch up.
      expect(boot.afterWrap).toBeGreaterThan(40)

      // Forty days in: float seconds since power-on step in quarter seconds; the wrapped clock does not.
      expect(day40.oldWorstMs).toBeGreaterThan(100)
      expect(day40.worstMs).toBeLessThan(1)
      expect(day40.halfWorstMs).toBeLessThan(1)
      expect(day40.sun).toBe(1)
      expect(day40.sunDrops).toBe(0)

      // millis() rolls over at 2^32 ms, a whole number of wraps: one clean wrap, nothing else.
      expect(rollover.wraps).toBe(1)
      expect(rollover.worstMs).toBeLessThan(1)
      expect(rollover.sun).toBe(1)
      expect(rollover.sunDrops).toBe(0)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  }, 120_000)
})
