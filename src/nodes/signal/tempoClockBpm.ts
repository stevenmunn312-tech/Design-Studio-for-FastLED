/**
 * Tempo Clock's tempo as both sides count it: at least 1 BPM, at most
 * `TEMPO_CLOCK_MAX_BPM` (100 beats a second, past any frame rate), rounded to
 * a thousandth of a beat a minute. The sketch counts whole milliseconds and
 * thousandths of a BPM in `uint32_t`, so its beat count and phase never lose
 * precision on a long run (a float of beats since the origin did, in quanta
 * that grew by the hour); the cap keeps those products inside 32 bits.
 * Firmware: `clockCpp` in codegen/signalControlCpp.ts.
 */
export const TEMPO_CLOCK_MAX_BPM = 6000

export function tempoClockBpm(bpm: number): number {
  const clamped = Number.isFinite(bpm) ? Math.min(TEMPO_CLOCK_MAX_BPM, Math.max(1, bpm)) : 1
  return Math.round(clamped * 1000) / 1000
}
