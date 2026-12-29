import type { DisplayWidget } from '../../state/displays/displayDocument'
import {
  displayControlHeldValue,
  displayControlRange,
  displayControlRestValue,
  displayPickerStartHue,
  displayTextEntryStart,
  displayWidgetIsControl,
} from '../../state/displays/displayRegistry'
import {
  resolvedDisplayControlValue,
  type DisplayWidgetRuntime,
} from '../../state/displays/displayRuntimeStore'
import { rangePosition, rangeValueAt } from '../../state/rangeScale'

export type DisplayControlValue = boolean | number | string

/** Value the shared preview renderer paints for one evaluated widget. */
export function displayRunValue(
  widget: DisplayWidget,
  runtime: DisplayWidgetRuntime | undefined,
): unknown {
  // A Chart draws what it has read so far, not the latest reading alone.
  if (widget.type === 'Chart') return runtime?.history ?? []
  const fallback = initialDisplayControlValue(widget)
  if (fallback === undefined) return runtime?.roleValues.get('value')
  const held = displayControlHeldValue(widget, resolvedDisplayControlValue(runtime, fallback))
  // A Slider or Dial set to NaN still reports it, but the glass draws it at
  // the minimum (`_cdScaled`).
  return typeof held === 'number' && Number.isNaN(held) ? displayControlRange(widget).min : held
}

export interface DisplayControlRect {
  left: number
  top: number
  width: number
  height: number
}

export function isInteractiveDisplayWidget(widget: DisplayWidget): boolean {
  // Through the registry rather than by naming the four: the `out` role is
  // what makes a widget finger-driven, so a fifth control joins this for free.
  return displayWidgetIsControl(widget.type)
}

export function initialDisplayControlValue(widget: DisplayWidget): DisplayControlValue | undefined {
  // A Colour Picker's state is its hue in degrees; the colour is derived.
  if (widget.type === 'Colour Picker') return displayPickerStartHue(widget)
  if (widget.type === 'Text Entry') return displayTextEntryStart(widget)
  return displayControlRestValue(widget)
}

export function snapDisplayControlValue(widget: DisplayWidget, value: number): number {
  const { min, max, step } = displayControlRange(widget)
  const clamped = Math.max(min, Math.min(max, value))
  const snapped = min + Math.round((clamped - min) / step) * step
  // Only floating-point noise is dropped: the board sends min plus whole
  // steps, so a minimum finer than the step keeps its fraction.
  return Math.max(min, Math.min(max, Number(snapped.toPrecision(12))))
}

/**
 * The value under a point on a Slider: the point's place along the track,
 * along the widget's scale (state/rangeScale.ts), on its step. The LVGL
 * runtime reads the knob's place the same way (`_rsLogValue` for a log one).
 */
export function sliderValueFromPoint(
  widget: DisplayWidget,
  point: { x: number; y: number },
  rect: DisplayControlRect,
): number {
  const { min, max, scale } = displayControlRange(widget)
  const vertical = widget.properties.orientation === 'vertical'
  const amount = vertical
    ? 1 - ((point.y - rect.top) / Math.max(1, rect.height))
    : (point.x - rect.left) / Math.max(1, rect.width)
  return snapDisplayControlValue(widget, rangeValueAt(amount, min, max, scale))
}

/**
 * A Dial dragged `deltaY` pixels from where it was: `travel` pixels upward
 * cross its whole range, measured along its scale, so a log Dial turns a
 * decade for the same drag at either end.
 */
export function dialValueFromDrag(
  widget: DisplayWidget,
  startValue: number,
  deltaY: number,
  travel = 120,
): number {
  const { min, max, scale } = displayControlRange(widget)
  const position = rangePosition(startValue, min, max, scale) - deltaY / Math.max(1, travel)
  return snapDisplayControlValue(widget, rangeValueAt(position, min, max, scale))
}

export function stepDisplayControlValue(widget: DisplayWidget, value: number, direction: -1 | 1): number {
  return snapDisplayControlValue(widget, value + displayControlRange(widget).step * direction)
}

/**
 * Which option of a Choice Strip a point lands on, counting the first as 0.
 * The strip is divided evenly, the same split the LVGL emitter lays out.
 */
export function choiceIndexFromPoint(widget: DisplayWidget, x: number, rect: DisplayControlRect): number {
  const { max } = displayControlRange(widget)
  const count = max + 1
  const index = Math.floor(((x - rect.left) / Math.max(1, rect.width)) * count)
  return Math.max(0, Math.min(max, index))
}

/**
 * Which key of a Step Control a point lands on: -1 for minus, 1 for plus,
 * 0 for the value between them. `keyFraction` is each key's share of the
 * control's width (`displayStepKeyWidth` over the drawn width), so the hit
 * test follows the drawing at any zoom.
 */
export function stepDirectionFromPoint(x: number, rect: DisplayControlRect, keyFraction: number): -1 | 0 | 1 {
  const key = rect.width * keyFraction
  if (x < rect.left + key) return -1
  if (x >= rect.left + rect.width - key) return 1
  return 0
}
