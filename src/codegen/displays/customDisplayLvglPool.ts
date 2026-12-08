import type { DisplayDocument } from '../../state/displays/displayDocument'
import { DISPLAY_TEXT_BUFFER_BYTES } from '../../state/displays/displayText'
import { CUSTOM_DISPLAY_LVGL_HEAP_BYTES, customDisplayLvglSetupCpp } from './customDisplayLvglCpp'

/*
 * How much of LVGL's fixed pool a screen design takes.
 *
 * The pool is `CUSTOM_DISPLAY_LVGL_HEAP_BYTES`, shared by every custom screen
 * in the sketch, and running out of it stops the board in an LVGL assert. The
 * estimate reads the setup code the build would emit, so a widget that later
 * creates one more object or sets one more local style is priced without a
 * second list to keep in step.
 *
 * The sizes are LVGL 9.5 on a 32-bit target with `LV_USE_FLOAT 0`, rounded up,
 * plus the allocator's header on every block. They are an estimate meant to
 * err high: `lv_mem_monitor()` on the bench is the measurement.
 */

/** The allocator's header and alignment, on every block. */
const BLOCK_BYTES = 8

/** One object of each class the generator creates, before its own allocations. */
const OBJECT_BYTES: Readonly<Record<string, number>> = {
  obj: 48,
  label: 96,
  button: 48,
  bar: 168,
  slider: 200,
  arc: 96,
  switch: 56,
  image: 112,
  chart: 136,
  keyboard: 240,
}

/** A parent's child list and scroll state, allocated with its first child. */
const PARENT_BYTES = 48

/** A child's slot in its parent's list. */
const CHILD_BYTES = 4

/** One entry in an object's style list, local or shared. */
const STYLE_ENTRY_BYTES = 8

/** A local style itself: the style and its property array, two blocks. */
const LOCAL_STYLE_BYTES = 8 + 2 * BLOCK_BYTES

/** One property in a local style: its value and its id. */
const STYLE_PROPERTY_BYTES = 5

/** A chart series, and each of its points. */
const CHART_SERIES_BYTES = 32
const CHART_POINT_BYTES = 4

/** A keyboard's button areas and control bytes. */
const KEYBOARD_KEYS_BYTES = 1024

/**
 * LVGL's own: the display, its layers and refresh areas, the input device,
 * timers, and what drawing borrows while it renders a frame (draw tasks and a
 * glyph's mask, up to a 48 px face).
 */
const FIXED_BYTES = 8 * 1024

/** Above this share of the pool the editor and Graph Health warn. */
export const CUSTOM_DISPLAY_LVGL_POOL_WARN_RATIO = 0.85

/** Estimated bytes of LVGL's pool one screen design holds once drawn, without LVGL's own share. */
export function customDisplayLvglDesignPoolBytes(document: DisplayDocument): number {
  const lines = customDisplayLvglSetupCpp({ id: 'pool', document })
  let bytes = 0
  const parents = new Set<string>()
  const localStyles = new Set<string>()
  const styledObjects = new Set<string>()
  for (const line of lines) {
    const created = /lv_(\w+)_create\(([^)]*)\)/.exec(line)
    if (created) {
      const [, kind, parent] = created
      bytes += (OBJECT_BYTES[kind] ?? OBJECT_BYTES.obj) + BLOCK_BYTES
      // A label's text is the runtime's copy, at most its buffer.
      if (kind === 'label') bytes += DISPLAY_TEXT_BUFFER_BYTES + BLOCK_BYTES
      if (kind === 'keyboard') bytes += KEYBOARD_KEYS_BYTES
      if (parent && parent !== 'nullptr') {
        bytes += CHILD_BYTES
        if (!parents.has(parent)) {
          parents.add(parent)
          bytes += PARENT_BYTES + 2 * BLOCK_BYTES
        }
      }
      continue
    }
    const local = /lv_obj_set_style_\w+\(([^,]+),.*?(_cdSel\([^)]*\)|LV_PART_\w+)\);\s*$/.exec(line)
    if (local) {
      const [, target, selector] = local
      const key = `${target.trim()}|${selector.trim()}`
      if (!localStyles.has(key)) {
        localStyles.add(key)
        bytes += STYLE_ENTRY_BYTES + LOCAL_STYLE_BYTES
      }
      styledObjects.add(target.trim())
      bytes += STYLE_PROPERTY_BYTES
      continue
    }
    const shared = /lv_obj_add_style\(([^,]+),/.exec(line)
    if (shared) {
      bytes += STYLE_ENTRY_BYTES
      styledObjects.add(shared[1].trim())
      continue
    }
    const points = /lv_chart_set_point_count\([^,]+,\s*(\d+)\)/.exec(line)
    if (points) {
      bytes += Number(points[1]) * CHART_POINT_BYTES
      continue
    }
    if (line.includes('lv_chart_add_series(')) bytes += CHART_SERIES_BYTES + BLOCK_BYTES
  }
  // Each styled object's list of styles is one more block.
  bytes += styledObjects.size * BLOCK_BYTES
  // A shared style's property array, once per design.
  bytes += lines.filter((line) => line.includes('lv_style_init(')).length * (LOCAL_STYLE_BYTES + 6 * STYLE_PROPERTY_BYTES)
  return bytes
}

/** Estimated bytes of LVGL's pool these designs take in one sketch, LVGL's own share included. */
export function customDisplayLvglPoolBytes(documents: readonly DisplayDocument[]): number {
  if (documents.length === 0) return 0
  return FIXED_BYTES + documents.reduce((sum, document) => sum + customDisplayLvglDesignPoolBytes(document), 0)
}

/** A warning when the designs come close to the pool, or null. */
export function customDisplayLvglPoolWarning(documents: readonly DisplayDocument[]): string | null {
  const bytes = customDisplayLvglPoolBytes(documents)
  if (bytes < CUSTOM_DISPLAY_LVGL_HEAP_BYTES * CUSTOM_DISPLAY_LVGL_POOL_WARN_RATIO) return null
  const kib = (value: number) => Math.round(value / 1024)
  return `${documents.length === 1 ? 'This design takes' : 'These designs take'} about ${kib(bytes)} KiB of the ${kib(CUSTOM_DISPLAY_LVGL_HEAP_BYTES)} KiB `
    + 'the screen library has for objects and styles. Past that the board stops at start-up. '
    + 'Remove widgets or screens: every screen is built when the board starts.'
}
