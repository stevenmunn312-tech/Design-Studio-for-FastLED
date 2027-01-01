/*
 * The live items of a Web Remote's page: the widgets that show a value from
 * the graph, the inputs they give the node, and how many a page may hold.
 *
 * A widget reads either its own input (`widget:<id>:value`) or a field of the
 * source wired into the remote's Display input. A control only sends, so the
 * `set` input a touch screen gives it is not offered on a page.
 */

import type { NodePort } from '../../types'
import { isWebRemoteControlType, WEB_REMOTE_NODE_TYPE } from '../peripherals/webRemote'
import { rgbToHex } from '../palettes/customPalette'
import { shownPattern } from '../patterns/patternSelection'
import type { DisplayDocument, DisplayWidget, DisplayWidgetType } from './displayDocument'
import {
  DISPLAY_WIDGET_LIBRARY,
  displayAudioHeights,
  displaySpectrumBars,
  displayWidgetBoundField,
  displayWidgetInputPorts,
  displayWidgetPortId,
  displayWidgetSources,
  displayWidgetTakesValue,
  isDisplayRgb,
  parseDisplayWidgetPortId,
  type DisplayWidgetPortDataType,
} from './displayRegistry'
import { displaySourceFieldType } from './displaySourceFields'
import { scaleAndRound, truncateUtf8 } from './displayText'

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

/**
 * A live item's value as it goes to the phone: a number, text, a colour as
 * 0xRRGGBB, a switch as 1 or 0, or the running pattern's name, its place
 * counted from one and how many there are. Null is no reading.
 */
export type PhoneLiveValue = number | string | [name: string, place: number, count: number] | null

export interface PhoneLiveValues {
  /** One value for each live item, in `phoneLive` order. */
  l: PhoneLiveValue[]
  /** The Spectrum's bar heights, 0-255, or null with no audio to show. */
  f: number[] | null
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

/** The input of the source that bound live items read. */
export const PHONE_LIVE_SOURCE_INPUT = 'display'

/** Whether an input of a node of this type feeds the live items of a page. */
export function isPhoneLiveInput(nodeType: unknown, handle: string | null | undefined): boolean {
  return nodeType === WEB_REMOTE_NODE_TYPE
    && (handle === PHONE_LIVE_SOURCE_INPUT || parseDisplayWidgetPortId(handle ?? '') !== null)
}

/** The inputs a page gives its remote: Display when a widget reads a source, then one for each other live widget. */
export function phoneLiveInputs(document: DisplayDocument): NodePort[] {
  const widgets = document.widgets.filter(canBeLive)
  return [
    ...(widgets.some((widget) => displayWidgetBoundField(widget) !== null)
      ? [{ id: PHONE_LIVE_SOURCE_INPUT, label: 'Display', dataType: 'display' }] : []),
    ...widgets.flatMap(displayWidgetInputPorts).map(({ id, label, dataType }) => ({ id, label, dataType })),
  ]
}

/** `widgetSources` for a remote: which of its live widgets read the Display source, and which field. */
export function phoneLiveSources(document: DisplayDocument): ReturnType<typeof displayWidgetSources> {
  return displayWidgetSources({ widgets: document.widgets.filter(canBeLive) })
}

/** What a message calls a widget of the page: its label, or its type without one. */
export function phoneWidgetName(document: DisplayDocument, widgetId: unknown): string {
  const widget = document.widgets.find((entry) => entry.id === widgetId)
  return widget ? widget.label || widget.type : typeof widgetId === 'string' ? widgetId : 'an unknown item'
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

/**
 * A node's `phoneLive` as the evaluator and the firmware may trust it. A saved
 * file can hold any list, so only the items a page may have are read, and one
 * that cannot be shown is null, which keeps the others at their own index.
 */
export function heldPhoneLive(phoneLive: unknown): (PhoneLiveItem | null)[] {
  if (!Array.isArray(phoneLive)) return []
  let spectrums = 0
  return phoneLive.slice(0, PHONE_LIVE_LIMITS.items).map((entry: Partial<PhoneLiveItem> | null | undefined) => {
    const { widgetId, type, field, bars } = entry ?? {}
    if (typeof widgetId !== 'string' || typeof type !== 'string' || !Object.hasOwn(DISPLAY_WIDGET_LIBRARY, type) || !canBeLive({ type })) return null
    if (type === 'Spectrum' && ++spectrums > PHONE_LIVE_LIMITS.spectrums) return null
    return {
      widgetId, type,
      dataType: valuePort(type).dataType,
      field: typeof field === 'string' ? field : null,
      ...(type === 'Spectrum' ? { bars: displaySpectrumBars({ properties: { bars: bars as number } }) } : {}),
    }
  })
}

/**
 * Whether an item can show the field it is bound to. The designer offers only
 * fields of the item's own type, so any other pair is a damaged file, shown as
 * no reading. A switch field in a number item is 1 or 0, as on a panel.
 */
export function phoneLiveFieldFits({ field, dataType }: PhoneLiveItem): boolean {
  if (field === null) return true
  const type = displaySourceFieldType(field)
  return type === dataType || (type === 'bool' && dataType === 'float')
}

/**
 * The readings a sketch can send for these items. An item bound to a field it
 * cannot show has none, as in the preview; and a pattern is sent with its
 * place and count, so without both it has no reading either.
 */
export function shownPhoneLiveReadings<T extends { widgetId: string; role: string }>(
  items: readonly (PhoneLiveItem | null)[], readings: readonly T[],
): T[] {
  const shown = new Set(items.flatMap((item) => {
    if (!item || !phoneLiveFieldFits(item)) return []
    const roles = item.dataType === 'patternselect' ? ['value', 'patternIndex', 'patternCount'] : ['value']
    return roles.every((role) => readings.some((entry) => entry.widgetId === item.widgetId && entry.role === role)) ? [item.widgetId] : []
  }))
  return readings.filter(({ widgetId }) => shown.has(widgetId))
}

/** Whether two `phoneLive` lists hold the same items in the same places. */
export function samePhoneLive(a: unknown, b: unknown): boolean {
  return a === b || JSON.stringify(heldPhoneLive(a)) === JSON.stringify(heldPhoneLive(b))
}

/** From here up a number has no fourth decimal left to round. */
const WHOLE_FROM = 1e12

/** Four decimals, the most a readout shows. Null when it is not a number. */
function liveNumber(value: number): number | null {
  if (!Number.isFinite(value) || Math.abs(value) >= WHOLE_FROM) return Number.isFinite(value) ? value : null
  // Adding 0 makes -0 a plain 0, which is what JSON sends.
  return scaleAndRound(value, 4)! / 1e4 + 0
}

const liveText = (text: string) => truncateUtf8(text, PHONE_LIVE_LIMITS.textBytes, '')

/**
 * What the graph gives an item, as the phone is sent it. Null is every kind of
 * no reading: not wired, a field the source does not have, or not a number. A
 * Spectrum's own value is always null: its bars go apart (`encodePhoneLiveBars`).
 */
export function encodePhoneLiveValue({ dataType }: PhoneLiveItem, value: unknown): PhoneLiveValue {
  switch (dataType) {
    case 'string': return typeof value === 'string' ? liveText(value) : null
    case 'color': return isDisplayRgb(value) ? parseInt(rgbToHex(value).slice(1), 16) : null
    case 'patternselect': {
      const pattern = shownPattern(value)
      return pattern && [liveText(pattern.name), pattern.place, pattern.count]
    }
    case 'float':
    case 'bool': return typeof value === 'boolean' ? Number(value) : typeof value === 'number' ? liveNumber(value) : null
    case 'audio': return null
  }
}

/** A Spectrum's bars as bytes, or null with no audio. */
export function encodePhoneLiveBars({ bars = 0 }: PhoneLiveItem, value: unknown): number[] | null {
  return displayAudioHeights(value, bars)?.map((height) => Math.round(height * 255)) ?? null
}
