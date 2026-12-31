/*
 * A Web Remote's page design: a display document marked `surface: 'phone'`.
 *
 * The document owns the controls. A widget's id is its control's id and the
 * list the node keeps is read off the widgets, placed or not.
 */

import {
  appendWebRemoteControl,
  isWebRemoteControlType,
  MAX_WEB_REMOTE_CONTROLS,
  nextWebRemoteControlId,
  normalizeWebRemoteControls,
  type WebRemoteControl,
  type WebRemoteControlType,
} from '../peripherals/webRemote'
import {
  DISPLAY_DOCUMENT_LIMITS,
  displayScreens,
  displayWidgetParent,
  displayWidgetScreenId,
  isPlacedWidget,
  normalizeDisplayDocument,
  placedWidgets,
  withoutDisplayParent,
  type DisplayDocument,
  type DisplayWidget,
  type DisplayWidgetProperty,
  type DisplayWidgetType,
} from './displayDocument'
import {
  createDisplayDocument,
  displayLayoutIssues,
  displayWidgetLimitMessage,
  displayWidgetRoom,
  removeDisplayWidgets,
  unplaceDisplayWidgets,
} from './displayEditor'
import { displayWidgetDefinition, displayWidgetIsBound } from './displayRegistry'
import { PHONE_CANVAS, PHONE_TEXT_MAX, phoneCanvasHeight } from './phoneWidgets'

export { PHONE_CANVAS, PHONE_TEXT_MAX }

/** Why a project that holds all the designs it can takes no page. */
export const NO_PAGE_ROOM = `No room for another page design: a project keeps at most ${DISPLAY_DOCUMENT_LIMITS.documents} `
  + 'screen designs. Remove one to add a page.'

export function isPhoneDocument(document: DisplayDocument | null | undefined): boolean {
  return document?.surface === 'phone'
}

const LAYOUT_WIDGETS: readonly DisplayWidgetType[] = ['Container', 'Image/Icon', 'Text', 'Marquee']

/** Where the designer's palette lists a widget on a phone page. */
export function phoneWidgetGroup(type: DisplayWidgetType): 'Controls' | 'Live items' | 'Layout' {
  if (isWebRemoteControlType(type)) return 'Controls'
  return LAYOUT_WIDGETS.includes(type) ? 'Layout' : 'Live items'
}

const controlWidget = (control: WebRemoteControl): DisplayWidget => ({
  id: control.id,
  type: control.type,
  label: control.label,
  properties: { ...control.properties },
})

/** A new page holding these controls, none of them placed. */
export function createPhoneDocument(displayId: string, controls: readonly WebRemoteControl[]): DisplayDocument {
  return {
    ...createDisplayDocument(displayId, PHONE_CANVAS.width, PHONE_CANVAS.height),
    surface: 'phone',
    gridSize: PHONE_CANVAS.grid,
    widgets: normalizeWebRemoteControls(controls).map(controlWidget),
  }
}

/** The controls the node carries for this page, in widget list order. */
export function phoneDocumentControls(document: DisplayDocument): WebRemoteControl[] {
  return normalizeWebRemoteControls(document.widgets.filter((widget) => isWebRemoteControlType(widget.type)))
}

/** How many of the page's widgets are controls. */
export function phoneControlCount(document: DisplayDocument): number {
  return document.widgets.filter((widget) => isWebRemoteControlType(widget.type)).length
}

/** Why the page cannot take the controls among these widgets, or null when it can. */
export function phoneControlRefusal(
  document: DisplayDocument,
  adding: readonly Pick<DisplayWidget, 'type'>[],
): string | null {
  const controls = adding.filter((widget) => isWebRemoteControlType(widget.type)).length
  const room = Math.max(0, MAX_WEB_REMOTE_CONTROLS - phoneControlCount(document))
  if (controls <= room) return null
  return room === 0
    ? `This page has all ${MAX_WEB_REMOTE_CONTROLS} controls it can hold. Remove one to add another.`
    : `This page can hold ${MAX_WEB_REMOTE_CONTROLS} controls and has room for ${room} more, not ${controls}. Remove some first.`
}

/** Whether a widget shows a reading from the graph, which a phone page cannot yet do. */
function isLiveWidget(widget: Pick<DisplayWidget, 'type' | 'properties'>): boolean {
  if (phoneWidgetGroup(widget.type) === 'Live items') return true
  return (widget.type === 'Text' || widget.type === 'Marquee') && displayWidgetIsBound(widget)
}

/**
 * Why the page cannot take these widgets as well, or null when it can. Every
 * add and paste asks here, and takes all of them or none.
 */
export function phoneEditRefusal(
  document: DisplayDocument,
  adding: readonly Pick<DisplayWidget, 'type' | 'properties'>[],
  /** The live input handles that have a wire. */
  wiredHandles: ReadonlySet<string>,
): string | null {
  // Read once live items are offered: a Text or Marquee will then count as
  // live only while it is wired or bound.
  void wiredHandles
  if (adding.length > displayWidgetRoom(document)) return displayWidgetLimitMessage(document, adding.length)
  const live = adding.find(isLiveWidget)
  if (live) {
    const name = displayWidgetDefinition(live.type).label
    const what = phoneWidgetGroup(live.type) === 'Live items' ? name : `${name} that reads a source`
    return `A phone page cannot show live items yet, so it cannot take the ${what}. Leave that widget out.`
  }
  return phoneControlRefusal(document, adding)
}

/** Add an unplaced control, or return the page unchanged when it has no room. */
export function appendPhoneControl(
  document: DisplayDocument,
  type: WebRemoteControlType,
  label?: string,
  properties: Record<string, DisplayWidgetProperty> = displayWidgetDefinition(type).defaultProperties,
): { document: DisplayDocument; added: WebRemoteControl | null } {
  const { added } = appendWebRemoteControl(phoneDocumentControls(document), type, label, properties)
  if (!added || document.widgets.length >= DISPLAY_DOCUMENT_LIMITS.widgetsPerDocument) {
    return { document, added: null }
  }
  // The id has to be free among every widget, not only the controls.
  const id = nextWebRemoteControlId(document.widgets.map((widget) => ({ ...added, id: widget.id })), type)
  const control = { ...added, id }
  return { document: { ...document, widgets: [...document.widgets, controlWidget(control)] }, added: control }
}

/** Change one control's label or properties, keeping its id and type. */
export function patchPhoneControl(
  document: DisplayDocument,
  controlId: string,
  patch: { label?: string; properties?: Record<string, DisplayWidgetProperty> },
): DisplayDocument {
  const matches = (widget: DisplayWidget) => widget.id === controlId && isWebRemoteControlType(widget.type)
  if (!document.widgets.some(matches)) return document
  const next = {
    ...document,
    widgets: document.widgets.map((widget) => matches(widget)
      ? {
          ...widget,
          ...(patch.label !== undefined ? { label: patch.label } : {}),
          properties: { ...widget.properties, ...patch.properties },
        }
      : widget),
  }
  return normalizeDisplayDocument(next) ?? document
}

/**
 * `page` with a control `from` holds put back, after the one it followed
 * there. It keeps its place and its container unless that now breaks a layout
 * rule it did not break in `from`; then it comes back unplaced.
 */
function withPhoneControlBack(page: DisplayDocument, from: DisplayDocument, control: DisplayWidget): DisplayDocument {
  const present = new Set(page.widgets.map((widget) => widget.id))
  const previous = from.widgets.slice(0, from.widgets.indexOf(control)).reverse().find((widget) => present.has(widget.id))
  const at = previous ? page.widgets.findIndex((widget) => widget.id === previous.id) + 1 : 0
  const holding = (widget: DisplayWidget) => (
    { ...page, widgets: [...page.widgets.slice(0, at), widget, ...page.widgets.slice(at)] })
  if (!isPlacedWidget(control)) return holding(control)
  const issues = (document: DisplayDocument) => displayLayoutIssues(document)
    .filter((issue) => issue.widgetId === control.id || issue.otherWidgetId === control.id)
    .map((issue) => issue.message)
  const screenId = displayWidgetScreenId(from, control)
  const known = new Set(issues(from))
  const fits = (document: DisplayDocument) => issues(document).every((message) => known.has(message))
  const placed = { ...control, screenId }
  if (displayScreens(page).some((screen) => screen.id === screenId)) {
    const inside = holding(placed)
    if (displayWidgetParent(inside, placed) && fits(inside)) return inside
    const loose = holding(withoutDisplayParent(placed))
    if (fits(loose)) return loose
  }
  return unplaceDisplayWidgets(holding(control), [control.id])
}

/**
 * `page` with the controls that differ between two versions of it changed the
 * same way: those only `to` holds are put back, and those only `from` holds
 * are taken off. Everything else about the page stays. A control past the
 * page's limits is not put back.
 *
 * `strangers` are the ids at which `page` holds a widget of its own making
 * rather than the control `from` has there. Those widgets are left alone, and
 * the ids still so for `to` are returned: no wire of `to`'s control is theirs.
 */
export function carryPhoneControls(
  page: DisplayDocument,
  from: DisplayDocument,
  to: DisplayDocument,
  strangers: ReadonlySet<string>,
): { page: DisplayDocument; strangers: ReadonlySet<string> } {
  const typesOf = (document: DisplayDocument) => new Map(document.widgets
    .filter((widget) => isWebRemoteControlType(widget.type)).map((widget) => [widget.id, widget.type]))
  const had = typesOf(from)
  const has = typesOf(to)
  let next = removeDisplayWidgets(page, page.widgets
    .filter(({ id, type }) => had.get(id) === type && !has.has(id) && !strangers.has(id)).map(({ id }) => id))
  const still = new Set([...strangers].filter((id) => has.has(id)))
  for (const control of to.widgets) {
    if (!has.has(control.id) || had.has(control.id)) continue
    if (next.widgets.some((widget) => widget.id === control.id)) still.add(control.id)
    else if (next.widgets.length < DISPLAY_DOCUMENT_LIMITS.widgetsPerDocument
      && typesOf(next).size < MAX_WEB_REMOTE_CONTROLS) next = withPhoneControlBack(next, to, control)
  }
  return { page: next === page ? page : normalizeDisplayDocument(next) ?? page, strangers: still }
}

/**
 * Make the page longer or shorter in grid steps, between the default height
 * and the maximum, and never above the end of a placed widget.
 */
export function resizePhoneDocument(document: DisplayDocument, height: number): DisplayDocument {
  if (!Number.isFinite(height)) return document
  const { grid } = PHONE_CANVAS
  const end = Math.max(0,
    ...placedWidgets(document).map(({ bounds }) => Math.ceil((bounds.y + bounds.height) / grid) * grid))
  const next = phoneCanvasHeight(Math.max(end, height))
  return next === document.designSize.height
    ? document
    : { ...document, designSize: { ...document.designSize, height: next } }
}
