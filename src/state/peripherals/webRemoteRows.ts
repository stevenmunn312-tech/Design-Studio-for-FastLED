/*
 * Which rows the Web Remote node draws. A remote with a long control list
 * folds the rows nothing is wired to. The body, the canvas node and the
 * canvas's accessible port count all draw through `drawnWebRemoteRows`. In
 * Edit mode the body draws every row, while the node's accessible output
 * count stays the folded one. Folding is presentation only.
 */
import { TOUCH_CONTROL_ADD_HANDLE } from '../displays/displayRegistry'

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
