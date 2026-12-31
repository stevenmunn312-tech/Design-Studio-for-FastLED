/*
 * A Web Remote's page design: a display document marked `surface: 'phone'`.
 *
 * The document owns the controls. A widget's id is its control's id and the
 * list the node keeps is read off the widgets, placed or not.
 */

import {
  appendWebRemoteControl,
  isWebRemoteControlType,
  nextWebRemoteControlId,
  normalizeWebRemoteControls,
  type WebRemoteControl,
  type WebRemoteControlType,
} from '../peripherals/webRemote'
import {
  DISPLAY_DOCUMENT_LIMITS,
  normalizeDisplayDocument,
  placedWidgets,
  type DisplayDocument,
  type DisplayWidget,
  type DisplayWidgetProperty,
} from './displayDocument'
import { createDisplayDocument } from './displayEditor'
import { displayWidgetDefinition } from './displayRegistry'

/** The page's canvas, in CSS pixels. `foldGuide` is where a small phone starts to scroll. */
export const PHONE_CANVAS = { width: 360, height: 640, maxHeight: 1024, grid: 8, foldGuide: 568 } as const

export function isPhoneDocument(document: DisplayDocument | null | undefined): boolean {
  return document?.surface === 'phone'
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
 * Make the page longer or shorter in grid steps, between the default height
 * and the maximum, and never above the end of a placed widget.
 */
export function resizePhoneDocument(document: DisplayDocument, height: number): DisplayDocument {
  if (!Number.isFinite(height)) return document
  const { grid, maxHeight } = PHONE_CANVAS
  const end = Math.max(PHONE_CANVAS.height,
    ...placedWidgets(document).map(({ bounds }) => Math.ceil((bounds.y + bounds.height) / grid) * grid))
  const next = Math.min(maxHeight, Math.max(end, Math.round(height / grid) * grid))
  return next === document.designSize.height
    ? document
    : { ...document, designSize: { ...document.designSize, height: next } }
}
