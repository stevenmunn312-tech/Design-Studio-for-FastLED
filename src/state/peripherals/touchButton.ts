import { partById, type PartTouchElectrodeSpec, type PartTouchSensorSpec } from '../../build/parts/partCatalogue'
import { partIdOrDefault } from './partSpec'

export const DEFAULT_TOUCH_BUTTON_PART_ID = 'seeed-grove-touch-sensor'

/**
 * A Touch Button is read one of two ways, and its part says which.
 *
 * A module (a TTP223 board) senses the finger itself and drives one digital
 * line; its `touchSensor` block gives the level. A bare electrode (a wire, a
 * piece of copper foil, a painted pad) is sensed by the controller's own touch
 * pin: an ESP32, S2 or S3 pad read with `touchRead`. Its `touchElectrode` block
 * gives how far the reading must move to count as a touch. The node, its
 * output and its preview are the same either way.
 */
export type TouchButtonTransport = 'module' | 'native'

/**
 * The module contract imported from its source-backed part package; `null`
 * for an electrode and for an unknown part (a missing id is the default part).
 */
export function touchButtonSpec(partId: unknown): PartTouchSensorSpec | null {
  return partById(partIdOrDefault(partId, DEFAULT_TOUCH_BUTTON_PART_ID))?.touchSensor ?? null
}

/** The electrode contract; `null` for a module and for an unknown part. */
export function touchElectrodeSpec(partId: unknown): PartTouchElectrodeSpec | null {
  return partById(partIdOrDefault(partId, DEFAULT_TOUCH_BUTTON_PART_ID))?.touchElectrode ?? null
}

/** How the node's part is read; `null` for an unknown part, which reads nothing. */
export function touchButtonTransport(partId: unknown): TouchButtonTransport | null {
  if (touchButtonSpec(partId)) return 'module'
  return touchElectrodeSpec(partId) ? 'native' : null
}

/** Arduino level which means a finger is present for this exact module; `null` for an electrode or an unknown part. */
export function touchButtonPressedLevel(partId: unknown): 'HIGH' | 'LOW' | null {
  const spec = touchButtonSpec(partId)
  return spec ? (spec.activeLevel === 'low' ? 'LOW' : 'HIGH') : null
}

export interface NativeTouchCpp {
  helpers: string[]
  setup: string[]
  /** Ends by declaring `bool <touchedVar>`. */
  loop: string[]
}

/**
 * How far a reading has moved toward "touched". The classic ESP32's reading
 * falls when touched; the S2's and S3's rises. One block, emitted once however
 * many pads the sketch reads.
 */
const NATIVE_TOUCH_MOVE_CPP = [
  '#if defined(CONFIG_IDF_TARGET_ESP32)',
  '#define DS_TOUCH_MOVE(rest, raw) ((rest) - (raw))  // the reading falls when touched',
  '#else',
  '#define DS_TOUCH_MOVE(rest, raw) ((raw) - (rest))  // the reading rises when touched',
  '#endif',
].join('\n')

/** Readings averaged into the resting level at start-up. */
const BASELINE_SAMPLES = 8
/** The resting level follows drift by one part in this many per pass, while untouched. */
const BASELINE_FOLLOW = 16

/**
 * The sketch for one electrode on a native touch pin.
 *
 * The raw reading means nothing on its own: it depends on the pad, the wire
 * and the chip. So the sketch takes the resting level at start-up and calls a
 * touch a move of `thresholdPercent` away from it. The classic ESP32's reading
 * falls when touched; the S2's and S3's rises. The resting level follows slow
 * drift (temperature, humidity) only while the pad is untouched and within
 * half the threshold, so a held touch is not learned as the new rest. A pad
 * held during start-up reads as untouched until it is released and reset.
 *
 * The baseline is kept times BASELINE_FOLLOW so the fraction is not lost: a
 * low resting level drifts by counts smaller than the divisor.
 */
export function nativeTouchCpp(id: string, pin: number, thresholdPercent: number, touchedVar: string): NativeTouchCpp {
  const base = `_tchBase_${id}`
  const percent = Math.max(1, Math.min(90, Math.round(thresholdPercent)))
  // Every line is whole and names its node: setup lines are kept as a set, and
  // a shared `{` or `#if` would be dropped for the second pad.
  return {
    helpers: [NATIVE_TOUCH_MOVE_CPP, `static int32_t ${base} = 0;`],
    setup: [
      `  for (uint8_t i = 0; i < ${BASELINE_SAMPLES}; i++) { ${base} += (int32_t)touchRead(${pin}); delay(2); } ${base} *= ${BASELINE_FOLLOW / BASELINE_SAMPLES};`,
    ],
    loop: [
      `  int32_t _tchRaw_${id} = (int32_t)touchRead(${pin});`,
      `  int32_t _tchRest_${id} = ${base} / ${BASELINE_FOLLOW};`,
      `  int32_t _tchMove_${id} = DS_TOUCH_MOVE(_tchRest_${id}, _tchRaw_${id});`,
      `  int32_t _tchStep_${id} = (_tchRest_${id} * ${percent}) / 100;`,
      `  bool ${touchedVar} = _tchMove_${id} > _tchStep_${id};`,
      `  if (_tchMove_${id} < _tchStep_${id} / 2) ${base} += _tchRaw_${id} - _tchRest_${id};`,
    ],
  }
}
