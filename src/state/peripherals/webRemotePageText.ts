/*
 * What the list page and the designed page both write: escaped text, numbers,
 * a control's start, and the script rule that puts a value on its step.
 */

import { webRemoteStartState, type WebRemoteControl } from './webRemote'

/** HTML text or a double-quoted attribute value. */
export function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

/** A finite number as page text; anything else as 0. */
export function num(value: unknown): string {
  const n = Number(value)
  if (!Number.isFinite(n)) return '0'
  return String(Math.round(n * 1e6) / 1e6)
}

/** Decimal places worth showing for a step: its own, at most four. */
export function decimals(step: number): number {
  const fraction = num(step).split('.')[1] ?? ''
  return Math.min(4, fraction.length)
}

/** Where a control starts, as the number its state is sent as; 0 for a text. */
export function startNumber(control: WebRemoteControl): number {
  const start = webRemoteStartState(control)
  return typeof start === 'boolean' ? (start ? 1 : 0) : typeof start === 'number' ? start : 0
}

/** `q(c, x)`: a value held to its control's range and step, as `webRemoteQuantize` holds it. */
export const WEB_REMOTE_QUANTIZE_JS = [
  'function q(c,x){var lo=+c.dataset.min,hi=+c.dataset.max,s=+c.dataset.step;x=+x;if(!isFinite(x))x=lo;',
  'x=Math.min(hi,Math.max(lo,x));if(s>0)x=lo+Math.round((x-lo)/s)*s;return Math.min(hi,Math.max(lo,Math.round(x*1e6)/1e6));}',
].join('\n')
