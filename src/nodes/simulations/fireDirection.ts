import { IS_ROW_STRING_CPP, isRowString } from '../shared/stringCanvas'

/*
 * Which way Fire burns. `auto`, the default, rises up a matrix or ring and
 * burns from the first LED along a string, where `up` left a heat grid one
 * row tall with nothing to rise into. The preview resolves it on its own
 * canvas; the sketch resolves it at generation time, or, when each output
 * renders on its own canvas, from the pass's own WIDTH and HEIGHT
 * (`FIRE_ALONG_CPP`).
 */
export const FIRE_DIRECTIONS = ['auto', 'up', 'down', 'left', 'right'] as const
export type FireDirectionChoice = typeof FIRE_DIRECTIONS[number]
export type FireDirection = Exclude<FireDirectionChoice, 'auto'>

export function fireDirectionChoice(value: unknown): FireDirectionChoice {
  return (FIRE_DIRECTIONS as readonly string[]).includes(String(value)) ? value as FireDirectionChoice : 'auto'
}

/** The direction Fire burns on a W x H canvas. */
export function fireDirection(value: unknown, W: number, H: number): FireDirection {
  const choice = fireDirectionChoice(value)
  return choice === 'auto' ? (isRowString(W, H) ? 'right' : 'up') : choice
}

/** True on a canvas where `auto` burns along the rows; a C++ constant expression. */
export const FIRE_ALONG_CPP = IS_ROW_STRING_CPP

/*
 * The heat grid, and its way back to the canvas.
 *
 * The simulation always runs in a canonical [P][S] grid: P (primary) is the
 * distance from the flame base (index 0 is the base, where sparks land) and S
 * (secondary) is the position across the flame's width, so one cool,
 * propagate and spark loop serves every direction. The mapping back to real
 * (x, y) happens once, when the palette is sampled for the output frame.
 *
 * Each rule is here twice, side by side: the preview's function and the C++
 * the sketch runs. Change the two together; `fireDirection.test.ts` evaluates
 * the C++ and compares.
 */

const fireRunsAlongRows = (direction: string): boolean => direction === 'left' || direction === 'right'

/** The length of the grid's P axis on a W x H canvas. */
export function firePrimaryLen(direction: FireDirection, W: number, H: number): number {
  return fireRunsAlongRows(direction) ? W : H
}

/** The length of the grid's S axis on a W x H canvas. */
export function fireSecondaryLen(direction: FireDirection, W: number, H: number): number {
  return fireRunsAlongRows(direction) ? H : W
}

/**
 * Both lengths as C++, over the `WIDTH` and `HEIGHT` macro names and never
 * baked numbers, so the heat array tracks whatever those expand to, the
 * supersampled render size included. `auto` is only passed when each output
 * renders a canvas of its own, and then picks per pass.
 */
export function fireGridCpp(direction: FireDirectionChoice): { P: string; S: string } {
  if (direction === 'auto') return { P: `(${FIRE_ALONG_CPP}?WIDTH:HEIGHT)`, S: `(${FIRE_ALONG_CPP}?HEIGHT:WIDTH)` }
  return fireRunsAlongRows(direction) ? { P: 'WIDTH', S: 'HEIGHT' } : { P: 'HEIGHT', S: 'WIDTH' }
}

/** The canvas pixel a heat cell lands on. */
export function fireToXY(direction: FireDirection, p: number, s: number, W: number, H: number): [number, number] {
  switch (direction) {
    case 'down':  return [s, p]
    case 'left':  return [W - 1 - p, s]
    case 'right': return [p, s]
    case 'up':
    default:      return [s, H - 1 - p]
  }
}

/** `fireToXY` as C++ over the expressions for p and s. `auto` is `right` along a row string, else `up`. */
export function fireXYCpp(direction: FireDirectionChoice, pExpr: string, sExpr: string): { x: string; y: string } {
  switch (direction) {
    case 'auto':  return { x: `(${FIRE_ALONG_CPP}?(${pExpr}):(${sExpr}))`, y: `(${FIRE_ALONG_CPP}?(${sExpr}):(HEIGHT-1-(${pExpr})))` }
    case 'down':  return { x: sExpr, y: pExpr }
    case 'left':  return { x: `(WIDTH-1-(${pExpr}))`, y: sExpr }
    case 'right': return { x: pExpr, y: sExpr }
    case 'up':
    default:      return { x: sExpr, y: `(HEIGHT-1-(${pExpr}))` }
  }
}
