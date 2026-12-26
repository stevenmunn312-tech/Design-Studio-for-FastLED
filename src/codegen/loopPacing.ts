/**
 * The frame pacing at the end of every sketch's loop(): a wait for the next
 * frame's deadline at the Board's frame-rate cap. One helper, so the normal
 * sketch, a show controller and the player all honour the same Board
 * property, and the preview's own gate (LEDPreview) reads the same setting.
 *
 * Not `FastLED.delay`. In the pinned FastLED 3.10.10 it calls `show()` at least
 * once more and keeps re-sending until the time is up, so every frame went out
 * twice and the sleep was added to the work instead of absorbing it: a 2 ms
 * pass under the 60 fps default measured 50 fps, and a strip whose send takes
 * 30 ms could not pass 16 fps. A fixed deadline makes the cap something the
 * sketch meets whenever a frame's work and send fit inside it.
 */
import { FRAME_RATE } from '../build/frameRate'
import { selectedPhysicalBoardProfile } from '../build/boards/boardProfiles'
import { IR_REMOTE_INCLUDE } from './peripherals/irRemoteCpp'

/**
 * Whether the selected board's clockless LED send runs with interrupts off.
 * FastLED does that on AVR and megaAVR (`FASTLED_ALLOW_INTERRUPTS` is 0
 * there); the ESP, ARM and RP2040 drivers send from a peripheral or keep
 * interrupts on.
 */
export function boardSendsBlockInterrupts(nodes: Parameters<typeof selectedPhysicalBoardProfile>[0]): boolean {
  return selectedPhysicalBoardProfile(nodes)?.targetFamilies.includes('avr') === true
}

function clampFps(frameRate: number): number {
  return Math.max(FRAME_RATE.min, Math.min(FRAME_RATE.max, Number.isFinite(frameRate) ? frameRate : FRAME_RATE.default))
}

/** One frame, in whole microseconds: 60 fps is 16,667. */
export function loopPacingUs(frameRate: number): number {
  return Math.round(1_000_000 / clampFps(frameRate))
}

export function loopPacingCpp(frameRate: number): string {
  return `  _paceFrame(${loopPacingUs(frameRate)});  // ~${Math.round(clampFps(frameRate))} fps`
}

/** Whether a sketch line is the pacing call (any frame rate). */
export function isLoopPacing(line: string): boolean {
  return /^ {2}_paceFrame\(\d+\);\s+\/\/ ~\d+ fps$/.test(line)
}

const PACE_HELPER_SIGNATURE = 'void _paceFrame(uint32_t periodUs) {'

/**
 * The pacing function: one sleep until the frame's deadline.
 *
 * It sends nothing while it waits. Re-sending the frame in the wait was for
 * FastLED's temporal dithering, which does not act at the frame rates a
 * paced sketch reaches by re-sending: in the pinned FastLED 3.10.10
 * `CFastLED::show` clears each controller's dither for the frame whenever its
 * measured refresh rate is under `FL_DITHER_ENABLE_MIN_REFRESH_HZ` (100), and
 * `endShowLeds` restores it afterwards. So dithering acts only on a sketch
 * whose Frame rate is 100 or more and whose board keeps up; below that the
 * refreshes only re-sent identical bytes, cost the send time and power, and
 * on boards that send with interrupts off blocked them.
 *
 * A frame that overruns by more than a whole period restarts the schedule
 * from now rather than sending a burst to catch up; a smaller overrun is
 * taken out of the next frame, which keeps the average at the cap.
 */
export function loopPacingHelperCpp(polls: readonly string[] = []): string[] {
  // Inputs that must be read more often than once a frame (a rotary encoder)
  // are polled through the wait, about once a millisecond. Without any the
  // wait is one sleep.
  const poll = polls.map((name) => `${name}();`).join(' ')
  const sleep = polls.length
    ? [
        `    while ((left = (int32_t)(_paceDeadlineUs - micros())) > 1000) { ${poll} delay(1); }`,
        '    if (left > 0) delayMicroseconds((uint32_t)left);',
      ]
    : [
        '    delay((uint32_t)left / 1000ul);',
        '    delayMicroseconds((uint32_t)left % 1000ul);',
      ]
  return [
    '// ── Frame pacing ─────────────────────────────────────────────────────────────',
    '// Each frame waits for a fixed deadline, so the wait absorbs the work instead',
    '// of adding to it, and the frame is sent once rather than re-sent to wait.',
    'static uint32_t _paceDeadlineUs = 0;',
    '',
    PACE_HELPER_SIGNATURE,
    '  uint32_t now = micros();',
    '  // First frame, or one late by more than a period: restart rather than catch up.',
    '  if (_paceDeadlineUs == 0 || (int32_t)(now - _paceDeadlineUs) > (int32_t)periodUs) _paceDeadlineUs = now;',
    '  int32_t left = (int32_t)(_paceDeadlineUs - now);',
    '  if (left > 0) {',
    ...sleep,
    '  }',
    '  _paceDeadlineUs += periodUs;',
    '}',
    '',
  ]
}

/**
 * Add the pacing function to a finished sketch, above `loop()`.
 *
 * Added last, from the sketch text, so every generator gets the same function.
 * It names no FastLED symbol, so a screen-only sketch trimmed of FastLED still
 * compiles. A sketch without the pacing call is returned unchanged.
 */
export function withLoopPacing(source: string, opts: { sendsBlockInterrupts?: boolean } = {}): string {
  const lines = source.split('\n')
  const loopAt = lines.findIndex((line) => line === 'void loop() {')
  if (loopAt < 0 || lines.includes(PACE_HELPER_SIGNATURE) || !lines.some(isLoopPacing)) return source
  const sends = lines.some((line) => {
    const code = line.replace(/\/\/.*$/, '')
    return !/^\s*(\*|\/\*)/.test(code) && /\bFastLED\.show\(\);/.test(code)
  })
  // Each `static void _encPoll_<id>() {` a rotary encoder brought.
  const polls = lines.flatMap((line) => /^static void (_encPoll_\w+)\(\) \{$/.exec(line)?.[1] ?? [])
  // An AVR sends LEDs with interrupts off, and IRremote reads its receiver from
  // a timer interrupt: a send that lands inside a code cuts it short. With a
  // receiver on such a board the frame goes out only while the receiver is
  // idle.
  const quiet = sends && opts.sendsBlockInterrupts === true && lines.includes(IR_REMOTE_INCLUDE)
  if (quiet) {
    for (let i = loopAt; i < lines.length; i++) {
      const send = /^(\s*)FastLED\.show\(\);\s*$/.exec(lines[i])
      if (send) lines[i] = `${send[1]}if (IrReceiver.isIdle()) FastLED.show();  // not across an IR code: this board sends with interrupts off`
    }
  }
  lines.splice(loopAt, 0, ...loopPacingHelperCpp(polls))
  return lines.join('\n')
}
