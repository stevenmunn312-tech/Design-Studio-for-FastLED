/**
 * The `lv_conf.h` a custom-screen sketch is built against.
 *
 * This is the helper's own configuration (`_LV_CONF_TEXT` and
 * `_lv_conf_for_sketch` in `backend/toolchain.py`), repeated here so an
 * exported project carries the header the app's builds use without asking the
 * helper for it. `helperBuildTables.test.ts` reads that file and fails when
 * the text, the font sizes or the widget modules differ. The reasons for each
 * setting are recorded there.
 *
 * A generated sketch names what its screens need in two comment markers:
 * `// FLS-LVGL-FONTS:14,22` for the Montserrat sizes it draws and
 * `// FLS-LVGL-WIDGETS:keyboard` for a widget beyond the always-on set.
 * Everything else stays off, so a screen costs the flash of what it shows.
 */

export const LVGL_INCLUDE = '#include <lvgl.h>'

export const LV_CONF_TEXT = `#ifndef LV_CONF_H
#define LV_CONF_H

#define LV_COLOR_DEPTH 16
#define LV_USE_STDLIB_MALLOC LV_STDLIB_BUILTIN
#define LV_MEM_SIZE (64 * 1024U)
#define LV_MEM_POOL_EXPAND_SIZE 0
/* ESP32: lv_init() takes the pool from internal heap, not a static array.
 * Classic ESP32 caps all static data at about 122 KiB, and a 64 KiB array
 * there left an SD player with a custom screen unable to link. The pool stays
 * in internal RAM, so free heap after lv_init() is unchanged. Generated
 * sketches read FLS_LVGL_POOL_FROM_HEAP and check for a free block first. */
#if defined(ESP32)
#define FLS_LVGL_POOL_FROM_HEAP 1
#define LV_MEM_POOL_INCLUDE <esp_heap_caps.h>
#define LV_MEM_POOL_ALLOC(size) heap_caps_malloc((size), MALLOC_CAP_INTERNAL | MALLOC_CAP_8BIT)
/* A full pool or a failed check halts the board; say why on the serial
 * console instead of stopping without a word. */
#define LV_ASSERT_HANDLER_INCLUDE <esp_rom_sys.h>
#define LV_ASSERT_HANDLER { esp_rom_printf("Custom screen: LVGL stopped: its %u-byte pool is full or a check failed.\\n", (unsigned)LV_MEM_SIZE); for (;;) {} }
#endif
#define LV_USE_OS LV_OS_NONE
#define LV_USE_LOG 0
#define LV_USE_ASSERT_NULL 1
#define LV_USE_ASSERT_MALLOC 1
#define LV_USE_FLOAT 0
#define LV_USE_MATRIX 0

#define LV_FONT_MONTSERRAT_8 0
#define LV_FONT_MONTSERRAT_10 0
#define LV_FONT_MONTSERRAT_12 0
#define LV_FONT_MONTSERRAT_14 1
#define LV_FONT_MONTSERRAT_16 0
#define LV_FONT_MONTSERRAT_18 0
#define LV_FONT_MONTSERRAT_20 0
#define LV_FONT_MONTSERRAT_22 0
#define LV_FONT_MONTSERRAT_24 0
#define LV_FONT_MONTSERRAT_26 0
#define LV_FONT_MONTSERRAT_28 0
#define LV_FONT_MONTSERRAT_30 0
#define LV_FONT_MONTSERRAT_32 0
#define LV_FONT_MONTSERRAT_34 0
#define LV_FONT_MONTSERRAT_36 0
#define LV_FONT_MONTSERRAT_38 0
#define LV_FONT_MONTSERRAT_40 0
#define LV_FONT_MONTSERRAT_42 0
#define LV_FONT_MONTSERRAT_44 0
#define LV_FONT_MONTSERRAT_46 0
#define LV_FONT_MONTSERRAT_48 0
#define LV_FONT_DEFAULT &lv_font_montserrat_14

#define LV_USE_ANIMIMG 0
#define LV_USE_ARC 1
#define LV_USE_ARCLABEL 0
#define LV_USE_BAR 1
#define LV_USE_BUTTON 1
#define LV_USE_BUTTONMATRIX 0
#define LV_USE_CALENDAR 0
#define LV_USE_CANVAS 0
#define LV_USE_CHART 0
#define LV_USE_CHECKBOX 0
#define LV_USE_DROPDOWN 0
#define LV_USE_IMAGE 1
#define LV_USE_IMAGEBUTTON 0
#define LV_USE_KEYBOARD 0
#define LV_USE_LABEL 1
#define LV_USE_LED 1
#define LV_USE_LINE 0
#define LV_USE_LIST 0
#define LV_USE_LOTTIE 0
#define LV_USE_MENU 0
#define LV_USE_MSGBOX 0
#define LV_USE_ROLLER 0
#define LV_USE_SCALE 0
#define LV_USE_SLIDER 1
#define LV_USE_SPAN 0
#define LV_USE_SPINBOX 0
#define LV_USE_SPINNER 0
#define LV_USE_SWITCH 1
#define LV_USE_TABLE 0
#define LV_USE_TABVIEW 0
#define LV_USE_TEXTAREA 0
#define LV_USE_TILEVIEW 0
#define LV_USE_WIN 0

#define LV_USE_THEME_DEFAULT 0
#define LV_USE_THEME_SIMPLE 0
#define LV_USE_THEME_MONO 0
#define LV_USE_FLEX 0
#define LV_USE_GRID 0
#define LV_USE_OBSERVER 0
#define LV_BUILD_EXAMPLES 0
#define LV_BUILD_DEMOS 0

#endif
`

/** The Montserrat sizes LVGL ships: 8 to 48 in steps of 2. */
export const LVGL_FONT_SIZES: readonly number[] = Array.from({ length: 21 }, (_, index) => 8 + index * 2)

/** The LVGL modules each widget marker name switches on. Unknown names are ignored. */
export const LVGL_WIDGET_MODULES: Record<string, readonly string[]> = {
  keyboard: ['KEYBOARD', 'BUTTONMATRIX', 'TEXTAREA'],
  chart: ['CHART'],
}

const FONT_MARKER = /^\/\/ FLS-LVGL-FONTS:([0-9,]+)$/gm
const WIDGET_MARKER = /^\/\/ FLS-LVGL-WIDGETS:([a-z,]+)$/gm

/** `lv_conf.h` with only the fonts and widgets the sketch's markers name. */
export function lvConfForSketch(code: string): string {
  const requested = new Set<number>()
  for (const marker of code.matchAll(FONT_MARKER)) {
    for (const size of marker[1].split(',')) {
      if (/^\d+$/.test(size) && LVGL_FONT_SIZES.includes(Number(size))) requested.add(Number(size))
    }
  }
  if (requested.size === 0) requested.add(14)
  let config = LV_CONF_TEXT
  for (const size of LVGL_FONT_SIZES) {
    config = config.replace(
      `#define LV_FONT_MONTSERRAT_${size} ${size === 14 ? 1 : 0}`,
      `#define LV_FONT_MONTSERRAT_${size} ${requested.has(size) ? 1 : 0}`,
    )
  }
  config = config.replace(
    '#define LV_FONT_DEFAULT &lv_font_montserrat_14',
    `#define LV_FONT_DEFAULT &lv_font_montserrat_${Math.min(...requested)}`,
  )
  const modules = new Set<string>()
  for (const marker of code.matchAll(WIDGET_MARKER)) {
    for (const name of marker[1].split(',')) {
      for (const module of LVGL_WIDGET_MODULES[name] ?? []) modules.add(module)
    }
  }
  for (const module of [...modules].sort()) {
    config = config.replace(`#define LV_USE_${module} 0`, `#define LV_USE_${module} 1`)
  }
  return config
}
