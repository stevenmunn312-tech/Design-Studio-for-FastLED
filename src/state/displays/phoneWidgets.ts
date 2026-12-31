import {
  cleanWebRemoteLabel,
  isWebRemoteControlType,
  MAX_WEB_REMOTE_CONTROLS,
  nextWebRemoteControlId,
  normalizeWebRemoteControls,
  safeControlId,
  type WebRemoteControl,
} from '../peripherals/webRemote'
import type { DisplayWidget, DisplayWidgetProperty } from './displayDocument'

/** The authored text a phone page holds, in characters. */
const PHONE_TEXT_MAX = 120

function field(raw: unknown, key: string): unknown {
  return raw !== null && typeof raw === 'object' ? (raw as Record<string, unknown>)[key] : undefined
}

const rawId = (value: unknown): string => typeof value === 'string' ? value.trim() : ''

/** A free id for this widget: its saved one made port-safe, or a stem for its type. */
function phoneWidgetId(saved: unknown, widget: DisplayWidget, used: ReadonlySet<string>): string {
  const stem = safeControlId(saved) || (isWebRemoteControlType(widget.type)
    ? nextWebRemoteControlId([], widget.type)
    : safeControlId(widget.type.replace(/[ /]+/g, '-')))
  let id = stem
  let suffix = 2
  while (used.has(id)) id = `${stem}-${suffix++}`
  return id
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
    if (widget.type === 'Container' && !containers.has(rawId(saved))) containers.set(rawId(saved), id)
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
