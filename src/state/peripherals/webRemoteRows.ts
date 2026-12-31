/*
 * Which rows the Web Remote node draws. A remote with a long control list
 * folds the rows nothing is wired to. The body, the canvas node and the
 * canvas's accessible port count all draw through `drawnWebRemoteRows`. In
 * Edit mode the body draws every row, while the node's accessible output
 * count stays the folded one. Folding is presentation only.
 *
 * With a page design the body lists the rows by screen (`webRemoteControlGroups`).
 */
import {
  displayScreens, displayWidgetScreenId, placedWidgets, type DisplayDocument, type DisplayDocumentRegistry,
} from '../displays/displayDocument'
import { displayWidgetRoom } from '../displays/displayEditor'
import { TOUCH_CONTROL_ADD_HANDLE } from '../displays/displayRegistry'
import type { WebRemoteControl } from './webRemote'

/** A remote with more controls than this folds its unwired rows. */
export const WEB_REMOTE_FOLD_ABOVE = 8

/**
 * The rows drawn, by port id, and how many are folded away. A wired row is
 * always drawn, so a saved wire keeps its socket, and so is Add control.
 */
export function drawnWebRemoteRows<T extends { id: string }>(
  rows: readonly T[],
  wired: ReadonlySet<string>,
  controlCount: number,
  showAll: boolean,
): { drawn: T[]; folded: number } {
  const drawn = showAll || controlCount <= WEB_REMOTE_FOLD_ABOVE
    ? [...rows]
    : rows.filter((row) => row.id === TOUCH_CONTROL_ADD_HANDLE || wired.has(row.id))
  return { drawn, folded: rows.length - drawn.length }
}

/**
 * The output ports the node has a socket for: a page holding all the widgets it
 * can takes no more, so its remote has no Add control.
 */
export function webRemoteSocketPorts<T extends { id: string }>(
  ports: readonly T[],
  properties: Record<string, unknown> | undefined,
  documents: DisplayDocumentRegistry,
): T[] {
  const design = documents[String(properties?.displayId ?? '')]
  return design?.surface === 'phone' && displayWidgetRoom(design) < 1
    ? ports.filter((port) => port.id !== TOUCH_CONTROL_ADD_HANDLE)
    : [...ports]
}

/**
 * The controls by the screen of the page they are on, in screen order and then
 * list order, with those waiting for a place last. A screen without a control
 * is left out. A remote without a design is one group with no name.
 */
export function webRemoteControlGroups(
  controls: readonly WebRemoteControl[],
  document: DisplayDocument | undefined,
): { name: string | null; controls: WebRemoteControl[] }[] {
  if (!document) return [{ name: null, controls: [...controls] }]
  const screenOf = new Map(placedWidgets(document).map((widget) => [widget.id, displayWidgetScreenId(document, widget)]))
  return [
    ...displayScreens(document).map(({ id, name }) => (
      { name, controls: controls.filter((control) => screenOf.get(control.id) === id) })),
    { name: 'Not placed', controls: controls.filter((control) => !screenOf.has(control.id)) },
  ].filter((group) => group.controls.length > 0)
}
