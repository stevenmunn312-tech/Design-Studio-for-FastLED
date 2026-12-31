/*
 * The live items of a Web Remote's page: the widgets that show a value from
 * the graph, the inputs they give the node, and how many a page may hold.
 *
 * A widget reads either its own input (`widget:<id>:value`) or a field of the
 * source wired into the remote's Display input. A control only sends, so the
 * `set` input a touch screen gives it is not offered on a page.
 */

import type { NodePort } from '../../types'
import { isWebRemoteControlType } from '../peripherals/webRemote'
import type { DisplayDocument, DisplayWidget, DisplayWidgetType } from './displayDocument'
import {
  DISPLAY_WIDGET_LIBRARY,
  displaySpectrumBars,
  displayWidgetBoundField,
  displayWidgetInputPorts,
  displayWidgetPortId,
  displayWidgetSources,
  displayWidgetTakesValue,
  parseDisplayWidgetPortId,
  type DisplayWidgetPortDataType,
} from './displayRegistry'

export const PHONE_LIVE_LIMITS = { items: 16, spectrums: 1, textBytes: 63 } as const

/** One live item as the node carries it, for the evaluator and the firmware. */
export interface PhoneLiveItem {
  widgetId: string
  type: DisplayWidgetType
  dataType: DisplayWidgetPortDataType
  /** The field of the Display source it shows, or null for its own input. */
  field: string | null
  /** A Spectrum's bars. */
  bars?: number
}

type LiveWidget = Pick<DisplayWidget, 'type' | 'properties'>

/** Whether a widget of this type can show a value from the graph on a page. */
function canBeLive({ type }: Pick<DisplayWidget, 'type'>): boolean {
  return displayWidgetTakesValue(type) && !isWebRemoteControlType(type)
}

/** Whether a widget is a live item with no wire: a plain Text or Marquee is only a heading. */
function isLiveUnwired(widget: LiveWidget): boolean {
  return canBeLive(widget)
    && ((widget.type !== 'Text' && widget.type !== 'Marquee') || displayWidgetBoundField(widget) !== null)
}

const valuePort = (type: DisplayWidgetType) => DISPLAY_WIDGET_LIBRARY[type].portRoles.find((port) => port.role === 'value')!

/** The page's live items, placed or not, in widget list order. `wiredHandles` are the remote's inputs that have a wire. */
export function phoneLiveItems(document: DisplayDocument, wiredHandles: ReadonlySet<string>): PhoneLiveItem[] {
  return document.widgets
    .filter((widget) => isLiveUnwired(widget)
      || (canBeLive(widget) && wiredHandles.has(displayWidgetPortId(widget.id, 'value'))))
    .map((widget) => ({
      widgetId: widget.id,
      type: widget.type,
      dataType: valuePort(widget.type).dataType,
      field: displayWidgetBoundField(widget),
      ...(widget.type === 'Spectrum' ? { bars: displaySpectrumBars(widget) } : {}),
    }))
}

/** The inputs a page gives its remote: Display when a widget reads a source, then one for each other live widget. */
export function phoneLiveInputs(document: DisplayDocument): NodePort[] {
  const widgets = document.widgets.filter(canBeLive)
  return [
    ...(widgets.some((widget) => displayWidgetBoundField(widget) !== null)
      ? [{ id: 'display', label: 'Display', dataType: 'display' }] : []),
    ...widgets.flatMap(displayWidgetInputPorts).map(({ id, label, dataType }) => ({ id, label, dataType })),
  ]
}

/** `widgetSources` for a remote: which of its live widgets read the Display source, and which field. */
export function phoneLiveSources(document: DisplayDocument): ReturnType<typeof displayWidgetSources> {
  return displayWidgetSources({ widgets: document.widgets.filter(canBeLive) })
}

const FULL = `This page has all ${PHONE_LIVE_LIMITS.items} live items it can hold. Remove or disconnect one first.`

/**
 * Why the page cannot take the live items among these unwired widgets, or null
 * when it can. A page already past a limit, as an edited file may be, still
 * takes any widget that is not live.
 */
export function phoneLiveRefusal(
  document: DisplayDocument,
  adding: readonly LiveWidget[],
  wiredHandles: ReadonlySet<string>,
): string | null {
  const live = adding.filter(isLiveUnwired)
  if (live.length === 0) return null
  const held = phoneLiveItems(document, wiredHandles)
  const spectrums = (items: readonly Pick<DisplayWidget, 'type'>[]) => items.filter(({ type }) => type === 'Spectrum').length
  if (spectrums(live) > 0 && spectrums(held) + spectrums(live) > PHONE_LIVE_LIMITS.spectrums) {
    return 'A page can hold only one Spectrum.'
  }
  const room = Math.max(0, PHONE_LIVE_LIMITS.items - held.length)
  if (live.length <= room) return null
  return room === 0
    ? FULL
    : `This page can hold ${PHONE_LIVE_LIMITS.items} live items and has room for ${room} more, not ${live.length}. Remove some first.`
}

/**
 * Why the page cannot take a wire into this input, or null when it can. Only
 * the first wire into a Text or Marquee makes a live item; any other input
 * belongs to one already counted.
 */
export function phoneWireRefusal(
  document: DisplayDocument,
  targetHandle: string,
  wiredHandles: ReadonlySet<string>,
): string | null {
  const port = parseDisplayWidgetPortId(targetHandle)
  const widget = document.widgets.find((entry) => entry.id === port?.widgetId)
  if (!widget || !canBeLive(widget) || isLiveUnwired(widget) || wiredHandles.has(targetHandle)) return null
  return phoneLiveItems(document, wiredHandles).length >= PHONE_LIVE_LIMITS.items ? FULL : null
}
