import {
  cleanWebRemoteLabel,
  isWebRemoteControlType,
  MAX_WEB_REMOTE_CONTROLS,
  nextWebRemoteControlId,
  normalizeWebRemoteControls,
  safeControlId,
  uniqueControlId,
  type WebRemoteControl,
} from '../peripherals/webRemote'
import type { DisplayWidget, DisplayWidgetProperty, DisplayWidgetType } from './displayDocument'

/** The page's canvas, in CSS pixels. `foldGuide` is where a small phone starts to scroll. */
export const PHONE_CANVAS = { width: 360, height: 640, maxHeight: 1024, grid: 8, foldGuide: 568 } as const

/** Clear space between the page's edges and a widget added or placed on it. */
export const PHONE_PAGE_MARGIN = 16

/**
 * The size a control or live item starts at on a phone page, in CSS pixels. A
 * themed icon key is square at `iconKey`. Widgets not listed keep their
 * registry size.
 */
export const PHONE_START_SIZES: Readonly<{
  widgets: Partial<Record<DisplayWidgetType, { width: number; height: number }>>
  iconKey: { width: number; height: number }
}> = {
  widgets: {
    Button: { width: 160, height: 56 },
    Toggle: { width: 160, height: 96 },
    Slider: { width: 328, height: 72 },
    Dial: { width: 160, height: 160 },
    // Half width, so one of each control fits a 640 px screen.
    'Step Control': { width: 160, height: 72 },
    'Choice Strip': { width: 328, height: 72 },
    'Colour Picker': { width: 328, height: 72 },
    'Text Entry': { width: 328, height: 72 },
    'Numeric Readout': { width: 160, height: 72 },
    Timecode: { width: 160, height: 72 },
    Progress: { width: 328, height: 48 },
    'Value Meter': { width: 328, height: 72 },
    'Status Indicator': { width: 160, height: 56 },
    'Colour Swatch': { width: 160, height: 72 },
    'Pattern Browser': { width: 328, height: 96 },
    'Arc Gauge': { width: 160, height: 160 },
    Chart: { width: 328, height: 160 },
    Spectrum: { width: 328, height: 160 },
  },
  iconKey: { width: 72, height: 72 },
}

/**
 * How a widget arrives on a phone page: the size it starts at, and its
 * name shown unless the user already chose. A Button's face names it, and a
 * themed icon key is its icon alone.
 */
export function phoneStartWidget(widget: Pick<DisplayWidget, 'type' | 'properties'>): {
  size?: { width: number; height: number }
  properties: Record<string, DisplayWidgetProperty>
} {
  const { type, properties } = widget
  const size = PHONE_START_SIZES.widgets[type]
  if (!size) return { properties }
  if (properties.presentation === 'icon' && properties.assetId) return { size: PHONE_START_SIZES.iconKey, properties }
  if (type === 'Button' || properties.showLabel !== undefined) return { size, properties }
  return { size, properties: { ...properties, showLabel: true } }
}

/** A page height on the grid, from the default to the maximum; anything else is the default. */
export function phoneCanvasHeight(value: unknown): number {
  const { height, maxHeight, grid } = PHONE_CANVAS
  const number = Number(value)
  return Number.isFinite(number)
    ? Math.round(Math.max(height, Math.min(maxHeight, number)) / grid) * grid
    : height
}

/** The authored text a phone page holds, in characters. */
export const PHONE_TEXT_MAX = 120

function field(raw: unknown, key: string): unknown {
  return raw !== null && typeof raw === 'object' ? (raw as Record<string, unknown>)[key] : undefined
}

const rawId = (value: unknown): string => typeof value === 'string' ? value.trim() : ''

/** A free id for this widget: its saved one made port-safe, or a stem for its type. */
function phoneWidgetId(saved: unknown, widget: DisplayWidget, used: ReadonlySet<string>): string {
  const stem = safeControlId(saved) || (isWebRemoteControlType(widget.type)
    ? nextWebRemoteControlId([], widget.type)
    : safeControlId(widget.type.replace(/[ /]+/g, '-')))
  return uniqueControlId(stem, used)
}

function phoneText(properties: Record<string, DisplayWidgetProperty>): Record<string, DisplayWidgetProperty> {
  return Object.fromEntries(Object.entries(properties).map(([key, value]) => [
    key,
    typeof value === 'string' ? [...value].slice(0, PHONE_TEXT_MAX).join('') : value,
  ]))
}

/**
 * A phone page's widgets held to the Web Remote's limits: port-safe ids, its
 * label, text and control rules, and at most its number of controls.
 * `normalized[i]` is what the document normaliser read from `raw[i]`; the ids
 * come from `raw`, since a saved one need not be a valid document id yet.
 *
 * A control's properties are read from `raw` by the node list's own rule, so
 * the page and the node agree, and a Toggle keeps its `initial`. Whatever else
 * the widget carries for drawing stays on it.
 */
export function normalizePhoneWidgets(raw: readonly unknown[], normalized: DisplayWidget[]): DisplayWidget[] {
  const used = new Set<string>()
  const containers = new Map<string, string>()
  let controls = 0
  const kept = normalized.flatMap((widget, index) => {
    const isControl = isWebRemoteControlType(widget.type)
    if (isControl && controls++ >= MAX_WEB_REMOTE_CONTROLS) return []
    const saved = field(raw[index], 'id')
    const id = phoneWidgetId(saved, widget, used)
    used.add(id)
    // A Container with no saved id has no children to claim.
    const from = rawId(saved)
    if (widget.type === 'Container' && from && !containers.has(from)) containers.set(from, id)
    return [{ widget: { ...widget, id }, source: raw[index], isControl }]
  })
  // One pass over all the controls, so a blank label is numbered by position
  // as the node list numbers it.
  const projected: WebRemoteControl[] = normalizeWebRemoteControls(kept
    .filter((entry) => entry.isControl)
    .map(({ widget, source }) => ({
      id: widget.id,
      type: widget.type,
      label: field(source, 'label'),
      properties: field(source, 'properties'),
    })))
  let next = 0
  return kept.map(({ widget, source, isControl }) => {
    const control = isControl ? projected[next++] : null
    const parentId = containers.get(rawId(field(source, 'parentId')))
    const { id, type, label, bounds, screenId, properties } = widget
    return {
      id,
      type,
      label: control ? control.label : cleanWebRemoteLabel(label, ''),
      ...(bounds ? { bounds, screenId } : {}),
      ...(parentId ? { parentId } : {}),
      properties: phoneText({ ...properties, ...control?.properties }),
    }
  })
}
