import { DISPLAY_TEXT_ENTRY_MAX_BYTES } from '../displays/displayRegistry'
import { normalizeWebRemoteControls, webRemoteControlKind } from './webRemote'

/** Every control's state is one float. */
const CONTROL_BYTES = 4
/** A Text Entry's text buffer, terminator included. */
const TEXT_BYTES = DISPLAY_TEXT_ENTRY_MAX_BYTES + 1

/** The static RAM a Web Remote's controls take in the sketch. The page itself is in flash. */
export function webRemoteRamBytes(properties: Record<string, unknown>): number {
  return normalizeWebRemoteControls(properties.controls).reduce((sum, control) => (
    sum + CONTROL_BYTES + (webRemoteControlKind(control.type) === 'text' ? TEXT_BYTES : 0)), 0)
}
