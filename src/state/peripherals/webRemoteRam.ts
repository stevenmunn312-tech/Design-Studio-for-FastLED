import { displayWidgetPortId, DISPLAY_TEXT_ENTRY_MAX_BYTES } from '../displays/displayRegistry'
import { heldPhoneLive, PHONE_LIVE_LIMITS, PHONE_LIVE_SOURCE_INPUT, type PhoneLiveItem } from '../displays/phoneLive'
import { normalizeWebRemoteControls, webRemoteControlKind } from './webRemote'

/** Every control's state is one float, and so is a live number, switch or colour. */
const NUMBER_BYTES = 4
/** A millisecond time, or a flag with the padding beside it. */
const WORD_BYTES = 4
/** A Text Entry's text buffer, terminator included. */
const TEXT_BYTES = DISPLAY_TEXT_ENTRY_MAX_BYTES + 1
const LIVE_TEXT_BYTES = PHONE_LIVE_LIMITS.textBytes + 1

function liveBytes({ dataType, bars = 0 }: PhoneLiveItem): number {
  switch (dataType) {
    case 'string': return LIVE_TEXT_BYTES
    case 'patternselect': return LIVE_TEXT_BYTES + 2 * NUMBER_BYTES
    case 'audio': return Math.ceil(bars / 4) * 4
    case 'float': case 'bool': case 'color': return NUMBER_BYTES
  }
}

/**
 * The static RAM a Web Remote's own state takes in the sketch: its controls,
 * and the live values stored for its page. The page itself is in flash, and
 * the core library's server object is not counted. `wiredInputs` are the
 * node's inputs with a wire, for only a fed item is stored; without them every
 * item is taken to be.
 */
export function webRemoteRamBytes(properties: Record<string, unknown>, wiredInputs?: ReadonlySet<string>): number {
  const controls = normalizeWebRemoteControls(properties.controls).reduce((sum, control) => {
    const kind = webRemoteControlKind(control.type)
    return sum + NUMBER_BYTES + (kind === 'text' ? TEXT_BYTES : kind === 'press' ? WORD_BYTES : 0)
  }, 0)
  const stored = heldPhoneLive(properties.phoneLive).filter((item): item is PhoneLiveItem => item !== null && (!wiredInputs
    || wiredInputs.has(item.field === null ? displayWidgetPortId(item.widgetId, 'value') : PHONE_LIVE_SOURCE_INPUT)))
  return Math.max(NUMBER_BYTES, controls) + WORD_BYTES
    + (stored.length > 0 ? stored.reduce((sum, item) => sum + liveBytes(item), WORD_BYTES) : 0)
}
