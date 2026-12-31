import { customDisplayId as safeId } from './customDisplayId'
// Deterministic LVGL 9 object tree for a panel's own screen design.
//
// This module deliberately stops at the LVGL boundary. The panel driver and
// browser-side rasterizer are separate slices, while customDisplayAssetsCpp
// supplies the finished PROGMEM tables. It owns the parts that are purely a
// function of a normalized DisplayDocument: objects, styles, font selection,
// callbacks, bounded caches and bindings.

import {
  displayScreenIndex,
  displayScreens,
  displayWidgetGoTo,
  displayWidgetParent,
  displayWidgetScreenId,
  isPlacedWidget,
  placedWidgets,
  type DisplayBounds,
  type DisplayDocument,
  type DisplayWidget,
  type DisplayWidgetProperty,
  type PlacedDisplayWidget,
} from '../../state/displays/displayDocument'
import {
  DISPLAY_PATTERN_BROWSER_EMPTY,
  DISPLAY_SPECTRUM_REFRESH_MS,
  DISPLAY_KEYBOARD_FONT_SIZE,
  DISPLAY_KEYBOARD_HEIGHT_RATIO,
  DISPLAY_PICKER_MARKER_PX,
  displayChartIntervalMs,
  displayChartPoints,
  displayChoiceOptions,
  displayControlRange,
  displayControlRestValue,
  displayControlStartValue,
  displayGaugeGeometry,
  DISPLAY_DIAL_KNOB_PAD_PX,
  displayMarqueeSpeed,
  displayMeterZones,
  displayPickerStartHue,
  displayPickerStops,
  displayPickerTone,
  displayStepDecimals,
  displayStepKeyWidth,
  displaySpectrumBars,
  DISPLAY_SWATCH_DARK_INK_LUMA,
  displaySwatchCaptionFlags,
  displayTextEntryMaxLength,
  displayToggleLabels,
  displayPatternOrdinal,
  displayTextEntryStart,
  displayWidgetBodyFallback,
  displayWidgetCaptionLayout,
  displayWidgetContentBounds,
  displayWidgetDefinition,
  displayWidgetHasScale,
  displayWidgetIsNumericControl,
  type DisplayWidgetPortRoleId,
} from '../../state/displays/displayRegistry'
import { rangePosition } from '../../state/rangeScale'
import {
  DISPLAY_WIDGET_TEXT_INSET_PX, resolveDisplayThemeTokens, displayWidgetTextTokens, type DisplayWidgetStateTokens,
} from '../../state/displays/displayTheme'
import { DISPLAY_TEXT_BUFFER_BYTES, cppPanelStringLiteral, displayString, formatNumberText, normalizeNumberFormat } from '../../state/displays/displayText'
import { displayLabelLayout, type DisplayLabelBlock } from '../../state/displays/displayTextExtent'
import {
  customDisplayAssetRequests,
  customDisplayFontSize,
  customDisplayFontSizes,
  type BakedCustomDisplayAsset,
} from '../../state/displays/customDisplayResources'
import { customDisplayAssetIndex, customDisplayAssetSymbol } from './customDisplayAssetsCpp'
import { displayContainerInnerBounds } from '../../state/displays/displayEditor'

/** `FLS_LVGL_POOL_FROM_HEAP` comes from the helper's lv_conf.h, through lvgl.h. */
export const CUSTOM_DISPLAY_LVGL_INCLUDE = [
  '#include <lvgl.h>',
  '#if defined(FLS_LVGL_POOL_FROM_HEAP)',
  '#include <esp_heap_caps.h>',
  '#include <esp_rom_sys.h>',
  '#endif',
].join('\n')

/** Required above Arduino's auto-generated function prototypes because the
 * shared helpers take this runtime by reference. */
export const CUSTOM_DISPLAY_LVGL_FORWARD = 'struct CustomDisplayWidgetRuntime;'

/** LVGL uses a fixed internal integer range for authored floating-point
 * controls. The graph-facing value is mapped back to the widget's real range
 * in the callback, so a range or step never becomes a generated identifier. */
export const CUSTOM_DISPLAY_LVGL_VALUE_SCALE = 10000

/** Smallest interval between LVGL timer-handler calls. It bounds UI service
 * work independently of LED frame count while remaining responsive to touch. */
export const CUSTOM_DISPLAY_LVGL_HANDLER_MIN_MS = 5

/** The pinned helper lv_conf.h reserves this once per sketch, shared by every
 * screen, widget, style and dynamically allocated label. On ESP32 lv_init()
 * takes it from internal heap; elsewhere it is a static array. Either way it
 * is internal RAM. Keep in step with backend/toolchain.py's LV_MEM_SIZE
 * (checked by the RAM contract test). */
export const CUSTOM_DISPLAY_LVGL_HEAP_BYTES = 64 * 1024

/** CustomDisplayWidgetRuntime on the supported 32-bit targets: pointer,
 * four byte-sized fields, the tap count and step precision (padded to four
 * bytes), four floats, two integers and two bounded strings, rounded to the
 * struct's four-byte alignment. This lives outside LVGL's heap. */
export const CUSTOM_DISPLAY_WIDGET_RAM_BYTES = Math.ceil((36 + 2 * DISPLAY_TEXT_BUFFER_BYTES) / 4) * 4

/**
 * A widget port role, or one of the readings a bound Pattern Browser takes
 * beside its pattern's name: its place, counted from one, and the collection's size.
 */
export type CustomDisplayBindingRole = DisplayWidgetPortRoleId | 'patternIndex' | 'patternCount'

export interface CustomDisplayLvglBinding {
  /** C++ expression for the registry role, already resolved by the graph
   * generator. Expressions are codegen-owned; document text never enters here. */
  role: CustomDisplayBindingRole
  expression: string
  /**
   * C++ that is true while the reading is current. A synchronized control
   * keeps its own value while it is false rather than taking the reading's
   * rest value: a reading carried over a board link is 0 while the sender is
   * lost, and a volume slider set to that would show the music muted.
   */
  live?: string
}

export interface CustomDisplayLvglEmit {
  /** Codegen-owned identifier stem (normally the sanitized graph node id). */
  id: string
  /**
   * Stem for baked image symbols. Omitted when it is `id`.
   *
   * A drawing shown on two panels keeps one PROGMEM table under the document
   * id. Each glass still has its own screen and widget objects, under `id`.
   */
  assetId?: string
  document: DisplayDocument
  /** Finished, validated browser-side rasterizations. Omit while previewing an
   * incomplete document; deploy generation validates and requires every use. */
  assets?: readonly BakedCustomDisplayAsset[]
  /** Bindings grouped by widget id. Unknown roles are harmlessly ignored. */
  bindings?: Readonly<Record<string, readonly CustomDisplayLvglBinding[]>>
  /**
   * What each control reads before a finger has moved it, by widget id.
   *
   * A widget's value is runtime state, not something the document stores, so
   * without this the struct's zero-initialised `floatValue` is what a build
   * starts from — a slider driving an LED output's brightness reported 0 and
   * the strip stayed dark until someone touched glass that may not even be
   * fitted. The app has never behaved that way: `connectTouchControl` seeds a
   * new control from the property it drives precisely so wiring one does not
   * drop the effect to its minimum, and this is that same value reaching
   * firmware. Absent for a widget driving nothing, which keeps its minimum.
   */
  initialValues?: Readonly<Record<string, number | boolean>>
  /**
   * The panel's Screen input, already resolved by the graph generator, when
   * something is wired to it. A change in its value loads the screen it
   * selects; a steady value leaves the Go to screen buttons free to move.
   */
  screenExpr?: string
}



/**
 * Bytes of a pattern name kept above its position line, so "999 of 999" always
 * fits the runtime's text buffer after it. Names reach firmware as ASCII.
 */
const PATTERN_BROWSER_NAME_BYTES = 40

function property(widget: DisplayWidget, key: string, fallback: DisplayWidgetProperty): DisplayWidgetProperty {
  return widget.properties[key] ?? fallback
}

function numberProperty(widget: DisplayWidget, key: string, fallback: number): number {
  const value = property(widget, key, fallback)
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback
}

function boolProperty(widget: DisplayWidget, key: string, fallback: boolean): boolean {
  const value = property(widget, key, fallback)
  return typeof value === 'boolean' ? value : fallback
}

function stringProperty(widget: DisplayWidget, key: string, fallback = ''): string {
  const value = property(widget, key, fallback)
  return typeof value === 'string' ? value : fallback
}

function colorHex(color: string): string {
  return `0x${color.slice(1).toUpperCase()}`
}

function floatLiteral(value: number): string {
  if (!Number.isFinite(value) || Object.is(value, -0)) return '0.0f'
  if (Number.isInteger(value)) return `${value.toFixed(1)}f`
  return `${value}f`
}

/** Whether a Slider or Dial travels its range logarithmically, and so holds a position. */
function logScaleControl(widget: DisplayWidget): boolean {
  return displayWidgetHasScale(widget.type) && displayControlRange(widget).scale === 'log'
}

function opacity(value: number): number {
  return Math.round(Math.max(0, Math.min(1, value)) * 255)
}

/** The symbol stem of this drawing's baked images. */
export function customDisplayAssetStem(emit: Pick<CustomDisplayLvglEmit, 'id' | 'assetId'>): string {
  return emit.assetId ?? emit.id
}

function binding(emit: CustomDisplayLvglEmit, widgetId: string, role: CustomDisplayBindingRole): string | null {
  return emit.bindings?.[widgetId]?.find((candidate) => candidate.role === role)?.expression ?? null
}

function bindingLive(emit: CustomDisplayLvglEmit, widgetId: string, role: CustomDisplayBindingRole): string | null {
  return emit.bindings?.[widgetId]?.find((candidate) => candidate.role === role)?.live ?? null
}

function object(emit: CustomDisplayLvglEmit, index: number): string {
  return `_cd_${safeId(emit.id)}[${index}].object`
}

function runtime(emit: CustomDisplayLvglEmit, index: number): string {
  return `_cd_${safeId(emit.id)}[${index}]`
}

/**
 * A screen's LVGL object. The first keeps the name a one-screen design has
 * always had, so a design that never gained a second screen emits as before.
 */
function screenObject(emit: Pick<CustomDisplayLvglEmit, 'id'>, screenIndex: number): string {
  return screenIndex === 0 ? `_cdScreen_${safeId(emit.id)}` : `_cdScreen_${safeId(emit.id)}_${screenIndex}`
}

/** The screen a widget is drawn on, as its LVGL object. */
function widgetScreenObject(emit: CustomDisplayLvglEmit, widget: DisplayWidget): string {
  return screenObject(emit, displayScreenIndex(emit.document, displayWidgetScreenId(emit.document, widget)))
}

/** The screen a Button goes to, as an index, or null (`displayWidgetGoTo`). */
function buttonGoToScreen(document: DisplayDocument, widget: DisplayWidget): number | null {
  const target = displayWidgetGoTo(document, widget)
  return target === null ? null : displayScreenIndex(document, target)
}

/** Whether any button on this design moves between its screens. */
export function customDisplayNeedsNavigation(document: DisplayDocument): boolean {
  return placedWidgets(document).some((widget) => buttonGoToScreen(document, widget) !== null)
}

function alignCpp(align: 'left' | 'center' | 'right'): string {
  if (align === 'center') return 'LV_TEXT_ALIGN_CENTER'
  if (align === 'right') return 'LV_TEXT_ALIGN_RIGHT'
  return 'LV_TEXT_ALIGN_LEFT'
}

/**
 * Every `bg_color` needs a `bg_opa` beside it.
 *
 * The generated `lv_conf.h` sets `LV_USE_THEME_DEFAULT 0` to keep the theme's
 * styles out of flash, and the theme is what normally makes an object's
 * background opaque. LVGL's own class default for `bg_opa` is transparent, so
 * a colour set without one is painted at zero alpha and the display's
 * background — white — shows through instead. On a dark screen design that
 * reads as an inverted panel: white behind near-white text, with only the
 * borders visible. It cost a bench session to find, because the fixed OLED
 * and TFT layouts never touch LVGL and looked perfectly correct beside it.
 *
 * `customDisplayLvglBackgrounds.test.ts` holds the pairing over the emitted
 * sketch rather than over this function, so a colour added anywhere — a new
 * widget part, a new state — is caught even if it never comes through here.
 */
function styleLines(
  target: string,
  tokens: DisplayWidgetStateTokens,
  selector = 'LV_PART_MAIN',
): string[] {
  return [
    `  lv_obj_set_style_bg_color(${target}, lv_color_hex(${colorHex(tokens.surfaceColor)}), ${selector});`,
    // Opacity beside the colour — see the note above `styleLines`.
    `  lv_obj_set_style_bg_opa(${target}, LV_OPA_COVER, ${selector});`,
    `  lv_obj_set_style_text_color(${target}, lv_color_hex(${colorHex(tokens.textColor)}), ${selector});`,
    `  lv_obj_set_style_border_color(${target}, lv_color_hex(${colorHex(tokens.borderColor)}), ${selector});`,
    `  lv_obj_set_style_opa(${target}, ${opacity(tokens.opacity)}, ${selector});`,
  ]
}

/**
 * The theme's look, as styles every widget shares.
 *
 * Each is one static `lv_style_t` per design, initialised once and added to
 * each widget that wears it. The same properties set on every widget instead
 * gave each object its own copy in LVGL's fixed pool, a few hundred bytes for
 * a control with its three states. A property a widget sets locally still
 * wins over the shared one, as a later local set did.
 */
const SHARED_STYLES = ['frame', 'default', 'inactive', 'pressed', 'checked', 'disabled'] as const
type SharedStyle = typeof SHARED_STYLES[number]

function sharedStyleName(emit: Pick<CustomDisplayLvglEmit, 'id'>, style: SharedStyle): string {
  return `_cdStyle_${safeId(emit.id)}_${style}`
}

const SHARED_STYLE_SELECTORS: Record<SharedStyle, string> = {
  frame: 'LV_PART_MAIN',
  default: 'LV_PART_MAIN',
  inactive: 'LV_PART_MAIN',
  pressed: '_cdSel(LV_PART_MAIN, LV_STATE_PRESSED)',
  checked: '_cdSel(LV_PART_MAIN, LV_STATE_CHECKED)',
  disabled: '_cdSel(LV_PART_MAIN, LV_STATE_DISABLED)',
}

function addStyleLine(emit: Pick<CustomDisplayLvglEmit, 'id'>, target: string, style: SharedStyle): string {
  return `  lv_obj_add_style(${target}, &${sharedStyleName(emit, style)}, ${SHARED_STYLE_SELECTORS[style]});`
}

/** The shared styles these setup lines add, in declaration order. */
function sharedStylesUsed(emit: Pick<CustomDisplayLvglEmit, 'id'>, setupLines: readonly string[]): SharedStyle[] {
  return SHARED_STYLES.filter((style) => {
    const reference = `&${sharedStyleName(emit, style)}, `
    return setupLines.some((line) => line.includes(reference))
  })
}

function sharedStyleInitLines(emit: CustomDisplayLvglEmit, used: readonly SharedStyle[]): string[] {
  const theme = resolveDisplayThemeTokens(emit.document.theme)
  const tokens: Record<Exclude<SharedStyle, 'frame'>, DisplayWidgetStateTokens> = {
    default: theme.states.default,
    inactive: theme.states.inactive,
    pressed: theme.states.pressed,
    checked: theme.states.active,
    disabled: theme.states.disabled,
  }
  return used.flatMap((style) => {
    const name = `&${sharedStyleName(emit, style)}`
    if (style === 'frame') {
      return [
        `  lv_style_init(${name});`,
        `  lv_style_set_radius(${name}, ${theme.cornerRadius});`,
        `  lv_style_set_border_width(${name}, ${theme.borderWidth});`,
      ]
    }
    const state = tokens[style]
    return [
      `  lv_style_init(${name});`,
      `  lv_style_set_bg_color(${name}, lv_color_hex(${colorHex(state.surfaceColor)}));`,
      // Opacity beside the colour, as `styleLines` explains.
      `  lv_style_set_bg_opa(${name}, LV_OPA_COVER);`,
      `  lv_style_set_text_color(${name}, lv_color_hex(${colorHex(state.textColor)}));`,
      `  lv_style_set_border_color(${name}, lv_color_hex(${colorHex(state.borderColor)}));`,
      `  lv_style_set_opa(${name}, ${opacity(state.opacity)});`,
    ]
  })
}

/**
 * The LVGL class a widget's object is created as.
 *
 * Named separately from the create call because text styling applies to the
 * *class*, not to the emitter id: two emitters create an `lv_label`, and
 * gating the font/align/long-mode block on `lvglEmitter === 'label'` left the
 * Pattern Browser — a label — with no font at all. It rendered at LVGL's
 * built-in default face while the DOM preview honoured the authored size, and
 * the face the marker had already compiled into flash for it went unused.
 * Found by `customDisplayLvglFonts.test.ts` comparing the two.
 */
function lvglWidgetClass(widget: DisplayWidget): string {
  switch (displayWidgetDefinition(widget.type).lvglEmitter) {
    case 'label': return 'lv_label'
    // Its text is a label moved inside a clipping container, because LVGL's
    // circular label scroll leaves text that fits standing still.
    case 'marquee': return 'lv_obj'
    case 'bar': return 'lv_bar'
    // A box holding a dot and the on or off label, laid out by `_cdSetStatus`.
    case 'status': return 'lv_obj'
    case 'button': return 'lv_button'
    case 'switch': return 'lv_switch'
    case 'slider': return 'lv_slider'
    case 'arc': return 'lv_arc'
    // The pattern's name, and under it its place when the build knows it.
    case 'pattern-browser': return 'lv_label'
    case 'image': return 'lv_image'
    case 'swatch': return 'lv_obj'
    // Both are a plain container holding buttons and labels, so neither
    // needs an LVGL widget the pinned lv_conf.h leaves out.
    case 'choice': return 'lv_obj'
    case 'stepper': return 'lv_obj'
    // A strip of gradient segments and a marker in a plain container: LVGL 9
    // has no colour wheel, and a canvas would cost a frame buffer.
    case 'colour-picker': return 'lv_obj'
    // The Dial's arc, with its knob left unstyled and its touch removed.
    case 'gauge': return 'lv_arc'
    // A plain object its children are created in.
    case 'container': return 'lv_obj'
    // One line of text; the panel's keyboard types into it.
    case 'text-entry': return 'lv_textarea'
    // One series each: a reading history, or the spectrum's bars.
    case 'chart': return 'lv_chart'
    case 'spectrum': return 'lv_chart'
  }
}

function widgetCreateExpression(widget: DisplayWidget, screen: string): string {
  return `${lvglWidgetClass(widget)}_create(${screen})`
}

function controlKind(widget: DisplayWidget): number {
  if (widget.type === 'Button') return 1
  if (widget.type === 'Toggle') return 2
  if (widget.type === 'Slider') return 3
  if (widget.type === 'Dial') return 4
  if (widget.type === 'Choice Strip') return 5
  if (widget.type === 'Step Control') return 6
  if (widget.type === 'Colour Picker') return 7
  if (widget.type === 'Text Entry') return 8
  return 0
}

function rgbHex(color: { r: number; g: number; b: number }): string {
  return `0x${[color.r, color.g, color.b].map((channel) => channel.toString(16).padStart(2, '0')).join('').toUpperCase()}`
}

function setupWidgetLines(emit: CustomDisplayLvglEmit, widget: PlacedDisplayWidget, index: number): string[] {
  const theme = resolveDisplayThemeTokens(emit.document.theme)
  const base = widget.type === 'Toggle' || widget.type === 'Status Indicator'
    ? theme.states.inactive
    : theme.states.default
  const obj = object(emit, index)
  const rt = runtime(emit, index)
  const b = widget.bounds
  const text = displayWidgetTextTokens(widget, emit.document.theme)
  // A captioned widget is drawn in what the caption leaves it, exactly as the
  // preview lays it out. Both sides read the one layout in displayRegistry.
  const caption = displayWidgetCaptionLayout(widget, text.fontSize, b.height)
  const box = displayWidgetContentBounds(widget, text.fontSize)
  // A Container's child is created in it, placed from the inside of its
  // border, which is where LVGL measures a child's position from. The list is
  // in tree order (`orderDisplayWidgetTree`), so the container already exists.
  const parent = displayWidgetParent(emit.document, widget)
  const holder = parent
    ? object(emit, emittedWidgets(emit).findIndex((entry) => entry.id === parent.id))
    : widgetScreenObject(emit, widget)
  const origin = parent ? displayContainerInnerBounds(parent, emit.document.theme) : { x: 0, y: 0 }
  const kind = controlKind(widget)
  const lines = [
    `  ${rt}.lastInteger = INT32_MIN;`,
    `  ${rt}.lastColor = UINT32_MAX;`,
    `  ${obj} = ${widgetCreateExpression(widget, holder)};`,
    `  lv_obj_set_pos(${obj}, ${box.x - origin.x}, ${box.y - origin.y});`,
    `  lv_obj_set_size(${obj}, ${box.width}, ${box.height});`,
    addStyleLine(emit, obj, 'frame'),
    addStyleLine(emit, obj, base === theme.states.inactive ? 'inactive' : 'default'),
  ]
  // Only a control takes a press. Anything else is left out of LVGL's hit
  // test, so a widget drawn over a control lets the press through to it, as
  // the preview's Run surface does; a plain lv_obj is clickable by default.
  if (kind === 0) lines.push(`  lv_obj_remove_flag(${obj}, LV_OBJ_FLAG_CLICKABLE);`)

  if (lvglWidgetClass(widget) === 'lv_label') {
    lines.push(
      `  lv_obj_set_style_text_font(${obj}, &lv_font_montserrat_${customDisplayFontSize(text.fontSize)}, LV_PART_MAIN);`,
      `  lv_obj_set_style_text_align(${obj}, ${alignCpp(text.align)}, LV_PART_MAIN);`,
      // Circular scroll moves only text too wide to fit, which is also the
      // only text the preview animates.
      // A Text, reading or Timecode shows at most its lines (`displayLabelLayout`)
      // and ends the last in dots when more follow, as the editor clamps it.
      `  lv_label_set_long_mode(${obj}, ${text.overflow === 'scroll' ? 'LV_LABEL_LONG_MODE_SCROLL_CIRCULAR' : text.wrap && !isLabelWidget(widget) ? 'LV_LABEL_LONG_MODE_WRAP' : 'LV_LABEL_LONG_MODE_DOTS'});`,
      // The gap between wrapped rows, so the glass breaks its lines where the
      // preview does. LVGL measures the space *between* lines while the
      // tokens carry the pitch, and the Montserrat faces are close enough to
      // their nominal size that the difference is the pitch less the size.
      `  lv_obj_set_style_text_line_space(${obj}, ${Math.max(0, text.lineHeight - text.fontSize)}, LV_PART_MAIN);`,
    )
    if (widget.type === 'Text') {
      const authoredColor = stringProperty(widget, 'color', base.textColor)
      lines.push(`  lv_obj_set_style_text_color(${obj}, lv_color_hex(${colorHex(authoredColor)}), LV_PART_MAIN);`)
    }
  }

  if (widget.type === 'Progress' || widget.type === 'Value Meter') {
    lines.push(`  lv_bar_set_range(${obj}, 0, CD_VALUE_SCALE);`)
    if (widget.type === 'Value Meter' && stringProperty(widget, 'orientation', 'horizontal') === 'vertical') {
      lines.push(`  lv_bar_set_orientation(${obj}, LV_BAR_ORIENTATION_VERTICAL);`)
    }
    lines.push(`  lv_obj_set_style_bg_color(${obj}, lv_color_hex(${colorHex(base.indicatorColor)}), LV_PART_INDICATOR);`)
    lines.push(`  lv_obj_set_style_bg_opa(${obj}, LV_OPA_COVER, LV_PART_INDICATOR);`)
  }

  if (widget.type === 'Toggle' || widget.type === 'Slider') {
    lines.push(`  lv_obj_set_style_bg_color(${obj}, lv_color_hex(${colorHex(base.trackColor)}), LV_PART_MAIN);`)
    lines.push(`  lv_obj_set_style_bg_color(${obj}, lv_color_hex(${colorHex(base.indicatorColor)}), LV_PART_INDICATOR);`)
    lines.push(`  lv_obj_set_style_bg_color(${obj}, lv_color_hex(${colorHex(base.thumbColor)}), LV_PART_KNOB);`)
    lines.push(`  lv_obj_set_style_bg_opa(${obj}, LV_OPA_COVER, LV_PART_INDICATOR);`)
    lines.push(`  lv_obj_set_style_bg_opa(${obj}, LV_OPA_COVER, LV_PART_KNOB);`)
    lines.push(`  lv_obj_set_style_bg_color(${obj}, lv_color_hex(${colorHex(theme.states.active.indicatorColor)}), _cdSel(LV_PART_INDICATOR, LV_STATE_CHECKED));`)
    lines.push(`  lv_obj_set_style_bg_color(${obj}, lv_color_hex(${colorHex(theme.states.pressed.thumbColor)}), _cdSel(LV_PART_KNOB, LV_STATE_PRESSED));`)
  }

  // A bar's fill is rounded like its track, as the preview draws it. With a
  // squarer fill LVGL clips it to the track's corners through a full-size
  // ARGB layer, which for a 288-pixel slider is a 37 KB block of a 64 KB pool:
  // once fast redraws left no free block that big, the draw retried for ever
  // and the board froze.
  if (widget.type === 'Progress' || widget.type === 'Value Meter' || widget.type === 'Slider') {
    lines.push(`  lv_obj_set_style_radius(${obj}, ${theme.cornerRadius}, LV_PART_INDICATOR);`)
  }

  if (widget.type === 'Slider' || widget.type === 'Dial') {
    // The range the preview reads: a maximum below the minimum is held at the
    // minimum, so no `constrain` in the sketch gets its bounds reversed.
    const { min: minimum, max: maximum, step } = displayControlRange(widget)
    // A log control's runtime holds its position along the travel, 0 to 1,
    // unsnapped: `_cdEvent` reads the knob into it as a linear 0-1 range, and
    // the value is made from it only where it is read (`_rsLogValue`).
    const log = logScaleControl(widget)
    lines.push(`  ${rt}.minimum = ${floatLiteral(log ? 0 : minimum)};`)
    lines.push(`  ${rt}.maximum = ${floatLiteral(log ? 1 : maximum)};`)
    lines.push(`  ${rt}.step = ${floatLiteral(log ? 0 : step)};`)
    // Seeded before the range is applied below, so the object and the runtime
    // agree from the first pass rather than after the first touch.
    // A wire-first control starts at the property it drives; anything else at
    // its Starts at, or its minimum, the value the preview rests it at too. A
    // minimum of 0 is what the zeroed runtime already holds, as is the foot of
    // a log control's travel.
    const seeded = emit.initialValues?.[widget.id]
      ?? (typeof widget.properties.initial === 'number' || (!log && minimum !== 0)
        ? displayControlStartValue(widget)
        : undefined)
    // An empty range rests on its minimum, as `displayControlStartValue` has it.
    if (typeof seeded === 'number') {
      const clamped = Math.max(minimum, Math.min(maximum, seeded))
      const position = Math.round(rangePosition(clamped, minimum, maximum, 'log') * 1e6) / 1e6
      lines.push(`  ${rt}.floatValue = ${floatLiteral(log ? position : clamped)};`)
    }
    if (widget.type === 'Slider') {
      lines.push(`  lv_slider_set_range(${obj}, 0, CD_VALUE_SCALE);`)
      if (stringProperty(widget, 'orientation', 'horizontal') === 'vertical') {
        lines.push(`  lv_slider_set_orientation(${obj}, LV_SLIDER_ORIENTATION_VERTICAL);`)
      }
    } else {
      lines.push(...arcLines(obj, box, theme))
      // The knob is as wide as the ring plus this on each side, and square
      // until it is told otherwise.
      lines.push(
        `  lv_obj_set_style_bg_color(${obj}, lv_color_hex(${colorHex(base.thumbColor)}), LV_PART_KNOB);`,
        `  lv_obj_set_style_bg_opa(${obj}, LV_OPA_COVER, LV_PART_KNOB);`,
        `  lv_obj_set_style_radius(${obj}, LV_RADIUS_CIRCLE, LV_PART_KNOB);`,
        `  lv_obj_set_style_pad_all(${obj}, ${DISPLAY_DIAL_KNOB_PAD_PX}, LV_PART_KNOB);`,
        `  lv_obj_set_style_bg_color(${obj}, lv_color_hex(${colorHex(theme.states.pressed.thumbColor)}), _cdSel(LV_PART_KNOB, LV_STATE_PRESSED));`,
      )
    }
    // The knob has to show the seeded reading too, or the glass says minimum
    // while the graph is being driven with something else.
    if (typeof seeded === 'number' && maximum > minimum) {
      const clamped = Math.min(maximum, Math.max(minimum, seeded))
      const raw = Math.round(rangePosition(clamped, minimum, maximum, log ? 'log' : 'linear') * CUSTOM_DISPLAY_LVGL_VALUE_SCALE)
      lines.push(widget.type === 'Slider'
        ? `  lv_slider_set_value(${obj}, ${raw}, LV_ANIM_OFF);`
        : `  lv_arc_set_value(${obj}, ${raw});`)
    }
  }

  // A Toggle driving a property that is already on starts on, as the preview
  // seeds it (`connectTouchControl`): the runtime and the switch together, or
  // the first pass reports off and turns that property off. A Button is a
  // momentary contact, held from press to release, so it takes no seed: a
  // seeded `true` would read as a press held from boot.
  if (widget.type === 'Toggle' && emit.initialValues?.[widget.id] === true) {
    lines.push(`  ${rt}.boolValue = true;`)
    lines.push(`  lv_obj_add_state(${obj}, LV_STATE_CHECKED);`)
  }

  // Loaded on the click, after `_cdEvent` has seen the release, so the
  // button's own output still reads a whole press.
  const goTo = buttonGoToScreen(emit.document, widget)
  if (goTo !== null) lines.push(`  lv_obj_add_event_cb(${obj}, _cdGoTo, LV_EVENT_CLICKED, ${screenObject(emit, goTo)});`)

  if (kind > 0) {
    lines.push(`  ${rt}.kind = ${kind};`)
    // A container's keys take the touch, each reporting to this runtime; a
    // Colour Picker's container takes it itself.
    if (kind < 5 || kind === 7) lines.push(`  lv_obj_add_event_cb(${obj}, _cdEvent, LV_EVENT_ALL, &${rt});`)
    lines.push(addStyleLine(emit, obj, 'pressed'), addStyleLine(emit, obj, 'checked'), addStyleLine(emit, obj, 'disabled'))
  }

  if (widget.type === 'Choice Strip' || widget.type === 'Step Control') {
    lines.push(...keyedControlLines(emit, widget, index, box, text.fontSize))
  }

  if (widget.type === 'Colour Picker') lines.push(...pickerLines(emit, widget, index, box))
  if (widget.type === 'Arc Gauge') lines.push(...gaugeLines(emit, widget, index, box, text.fontSize))
  if (widget.type === 'Marquee') lines.push(...marqueeLines(emit, widget, index, text.fontSize))
  if (widget.type === 'Text Entry') lines.push(...textEntryLines(emit, widget, index, text.fontSize))
  if (widget.type === 'Chart' || widget.type === 'Spectrum') lines.push(...chartLines(emit, widget, index))
  // Children larger than it, or partly outside it, are clipped rather than
  // scrolled to, and its border is drawn over them as the preview's is.
  if (widget.type === 'Container') {
    lines.push(
      `  lv_obj_remove_flag(${obj}, LV_OBJ_FLAG_SCROLLABLE);`,
      `  lv_obj_set_style_pad_all(${obj}, 0, LV_PART_MAIN);`,
      `  lv_obj_set_style_clip_corner(${obj}, true, LV_PART_MAIN);`,
      `  lv_obj_set_style_border_post(${obj}, true, LV_PART_MAIN);`,
    )
  }

  if (widget.type === 'Text') {
    const fallbackText = displayString(stringProperty(widget, 'text') || displayWidgetBodyFallback(widget))
    // `_cdSetText` writes nothing when the zeroed buffer already matches, which
    // would leave a new label with LVGL's own "Text".
    lines.push(fallbackText
      ? `  _cdSetText(${rt}, ${cppPanelStringLiteral(fallbackText)});`
      : `  lv_label_set_text_static(${obj}, "");`)
    lines.push(...labelPaddingLines(obj, widget, emit.document.theme, box, fallbackText))
  } else if (widget.type === 'Numeric Readout') {
    const format = normalizeNumberFormat(widget.properties)
    lines.push(`  _dsFormatNumber(${rt}.nextText, 0.0, ${format.decimals}, ${format.padWidth}, `
      + `${format.showSign ? 'true' : 'false'}, ${format.maxIntegerDigits}, ${cppPanelStringLiteral(format.prefix)}, ${cppPanelStringLiteral(format.suffix)});`)
    lines.push(`  _cdSetText(${rt}, ${rt}.nextText);`)
    lines.push(...labelPaddingLines(obj, widget, emit.document.theme, box, formatNumberText(0, format)))
  } else if (widget.type === 'Timecode') {
    lines.push(`  _cdFormatTime(${rt}.nextText, 0.0f, ${boolProperty(widget, 'showHours', false) ? 'true' : 'false'});`)
    lines.push(`  _cdSetText(${rt}, ${rt}.nextText);`)
    lines.push(...labelPaddingLines(obj, widget, emit.document.theme, box, boolProperty(widget, 'showHours', false) ? '0:00:00' : '0:00'))
  } else if (widget.type === 'Status Indicator') {
    lines.push(...statusLines(emit, widget, index, obj, rt, text.fontSize))
  } else if (widget.type === 'Pattern Browser') {
    // What the preview draws for an empty collection, until the first reading.
    const positioned = boolProperty(widget, 'showOrdinal', true)
      && binding(emit, widget.id, 'patternIndex') !== null && binding(emit, widget.id, 'patternCount') !== null
    const empty = cppPanelStringLiteral(DISPLAY_PATTERN_BROWSER_EMPTY)
    lines.push(`  _cdSetText(${rt}, ${positioned ? `${empty} "\\n" ${cppPanelStringLiteral(displayPatternOrdinal(0, 0))}` : empty});`)
  } else if (widget.type === 'Colour Swatch' && displaySwatchCaptionFlags(widget) !== 0) {
    // The caption `_cdSetColor` writes, centred over the colour.
    const caption = `_cdSwatchText_${safeId(emit.id)}_${index}`
    lines.push(
      `  lv_obj_remove_flag(${obj}, LV_OBJ_FLAG_SCROLLABLE);`,
      `  lv_obj_t *${caption} = lv_label_create(${obj});`,
      `  lv_obj_set_style_text_font(${caption}, &lv_font_montserrat_${customDisplayFontSize(text.fontSize)}, LV_PART_MAIN);`,
      `  lv_obj_set_style_text_align(${caption}, LV_TEXT_ALIGN_CENTER, LV_PART_MAIN);`,
      `  lv_label_set_text_static(${caption}, "");`,
      `  lv_obj_center(${caption});`,
    )
  } else if (widget.type === 'Image/Icon') {
    const assetIndex = emit.assets ? customDisplayAssetIndex(emit.document, { kind: 'widget', widgetIndex: index }) : null
    if (assetIndex !== null) {
      const request = customDisplayAssetRequests(emit.document)[assetIndex]
      lines.push(`  lv_image_set_src(${obj}, &${customDisplayAssetSymbol(customDisplayAssetStem(emit), assetIndex)});`)
      if (request.format === 'a8') {
        lines.push(`  lv_obj_set_style_image_recolor(${obj}, lv_color_hex(${colorHex(request.tintColor ?? '#ffffff')}), LV_PART_MAIN);`)
        lines.push(`  lv_obj_set_style_image_recolor_opa(${obj}, LV_OPA_COVER, LV_PART_MAIN);`)
      }
    } else {
      lines.push(`  lv_obj_t *_cdLabel_${safeId(emit.id)}_${index} = lv_label_create(${obj});`)
      lines.push(`  lv_label_set_text(_cdLabel_${safeId(emit.id)}_${index}, "IMAGE");`)
      lines.push(`  lv_obj_center(_cdLabel_${safeId(emit.id)}_${index});`)
    }
  } else if (widget.type === 'Button') {
    lines.push(...controlContentsLines(emit, widget, index, obj, text.fontSize, stringProperty(widget, 'text') || displayWidgetBodyFallback(widget)))
  } else if (widget.type === 'Toggle') {
    // The label says the state, as the preview's does: both words are held in
    // the runtime's two text buffers, which a Toggle has no other use for, and
    // `_cdToggleLabel` shows the one that matches. The seed above has already
    // set the state, so the first frame reads right as well.
    const labels = displayToggleLabels(widget)
    // Either word needs the label: an empty Off word still shows the On one.
    const contents = controlContentsLines(emit, widget, index, obj, text.fontSize, labels.off || labels.on)
    lines.push(...contents)
    if (contents.some((line) => line.includes('lv_label_create('))) {
      lines.push(
        `  _cdCopy(${rt}.text, ${cppPanelStringLiteral(displayString(labels.on))});`,
        `  _cdCopy(${rt}.nextText, ${cppPanelStringLiteral(displayString(labels.off))});`,
        `  _cdToggleLabel(${rt});`,
      )
    }
  }

  if (caption) {
    const cap = `_cdCaption_${safeId(emit.id)}_${index}`
    lines.push(
      `  lv_obj_t *${cap} = lv_label_create(${holder});`,
      `  lv_obj_set_pos(${cap}, ${b.x - origin.x}, ${b.y - origin.y});`,
      `  lv_obj_set_size(${cap}, ${b.width}, ${caption.height});`,
      `  lv_obj_set_style_text_font(${cap}, &lv_font_montserrat_${customDisplayFontSize(caption.fontSize)}, LV_PART_MAIN);`,
      `  lv_obj_set_style_text_color(${cap}, lv_color_hex(${colorHex(base.textColor)}), LV_PART_MAIN);`,
      `  lv_obj_set_style_text_align(${cap}, LV_TEXT_ALIGN_CENTER, LV_PART_MAIN);`,
      `  lv_label_set_long_mode(${cap}, LV_LABEL_LONG_MODE_DOTS);`,
      `  lv_label_set_text(${cap}, ${cppPanelStringLiteral(displayString(caption.text))});`,
    )
  }

  return lines
}

/**
 * A Choice Strip or Step Control: a container whose own buttons take the
 * touch. Laid out here in pixels from the same registry helpers the DOM
 * preview reads, inside the container's border. The value is seeded and drawn
 * before the first pass, as a Slider's is.
 */
function keyedControlLines(
  emit: CustomDisplayLvglEmit,
  widget: PlacedDisplayWidget,
  index: number,
  box: { width: number; height: number },
  fontSize: number,
): string[] {
  const theme = resolveDisplayThemeTokens(emit.document.theme)
  const obj = object(emit, index)
  const rt = runtime(emit, index)
  const stem = `${safeId(emit.id)}_${index}`
  const font = `&lv_font_montserrat_${customDisplayFontSize(fontSize)}`
  const border = theme.borderWidth
  const width = Math.max(1, box.width - 2 * border)
  const height = Math.max(1, box.height - 2 * border)
  const range = displayControlRange(widget)
  const seeded = emit.initialValues?.[widget.id]
  const start = typeof seeded === 'number' ? seeded : (displayControlStartValue(widget) ?? range.min)
  const lines = [
    `  lv_obj_remove_flag(${obj}, LV_OBJ_FLAG_SCROLLABLE);`,
    `  lv_obj_set_style_pad_all(${obj}, 0, LV_PART_MAIN);`,
    `  lv_obj_set_style_clip_corner(${obj}, true, LV_PART_MAIN);`,
    `  ${rt}.minimum = ${floatLiteral(range.min)};`,
    `  ${rt}.maximum = ${floatLiteral(range.max)};`,
    `  ${rt}.step = ${floatLiteral(range.step)};`,
  ]
  const key = (name: string, x: number, keyWidth: number, label: string): void => {
    lines.push(
      `  lv_obj_t *${name} = lv_button_create(${obj});`,
      `  lv_obj_remove_flag(${name}, LV_OBJ_FLAG_SCROLL_ON_FOCUS);`,
      `  lv_obj_set_pos(${name}, ${x}, 0);`,
      `  lv_obj_set_size(${name}, ${keyWidth}, ${height});`,
      `  lv_obj_add_event_cb(${name}, _cdEvent, LV_EVENT_ALL, &${rt});`,
      `  lv_obj_t *${name}Label = lv_label_create(${name});`,
      `  lv_obj_set_style_text_font(${name}Label, ${font}, LV_PART_MAIN);`,
      `  lv_label_set_long_mode(${name}Label, LV_LABEL_LONG_MODE_DOTS);`,
      `  lv_obj_set_style_text_align(${name}Label, LV_TEXT_ALIGN_CENTER, LV_PART_MAIN);`,
      `  lv_obj_set_width(${name}Label, ${Math.max(1, keyWidth - 4)});`,
      `  lv_label_set_text(${name}Label, ${cppPanelStringLiteral(displayString(label))});`,
      `  lv_obj_center(${name}Label);`,
    )
  }

  if (widget.type === 'Choice Strip') {
    const options = displayChoiceOptions(widget)
    options.forEach((option, optionIndex) => {
      const x = Math.floor((optionIndex * width) / options.length)
      const next = Math.floor(((optionIndex + 1) * width) / options.length)
      const name = `_cdOption_${stem}_${optionIndex}`
      key(name, x, next - x, option)
      // A rule between neighbours, the chosen one in the active state.
      lines.push(
        `  lv_obj_set_style_radius(${name}, 0, LV_PART_MAIN);`,
        `  lv_obj_set_style_border_width(${name}, ${optionIndex > 0 ? border : 0}, LV_PART_MAIN);`,
        `  lv_obj_set_style_border_side(${name}, LV_BORDER_SIDE_LEFT, LV_PART_MAIN);`,
        addStyleLine(emit, name, 'default'),
        addStyleLine(emit, name, 'pressed'),
        addStyleLine(emit, name, 'checked'),
      )
    })
    lines.push(`  _cdSetChoice(${rt}, ${floatLiteral(start)});`)
    return lines
  }

  const keyWidth = displayStepKeyWidth(width, height)
  const valueName = `_cdStepValue_${stem}`
  key(`_cdStepDown_${stem}`, 0, keyWidth, '-')
  lines.push(
    `  lv_obj_t *${valueName} = lv_label_create(${obj});`,
    `  lv_obj_set_style_text_font(${valueName}, ${font}, LV_PART_MAIN);`,
    `  lv_obj_set_style_text_color(${valueName}, lv_color_hex(${colorHex(theme.states.default.textColor)}), LV_PART_MAIN);`,
    `  lv_obj_set_style_text_align(${valueName}, LV_TEXT_ALIGN_CENTER, LV_PART_MAIN);`,
    `  lv_label_set_long_mode(${valueName}, LV_LABEL_LONG_MODE_DOTS);`,
    `  lv_obj_set_width(${valueName}, ${Math.max(1, width - 2 * keyWidth)});`,
    `  lv_obj_align(${valueName}, LV_ALIGN_CENTER, 0, 0);`,
  )
  key(`_cdStepUp_${stem}`, width - keyWidth, keyWidth, '+')
  for (const name of [`_cdStepDown_${stem}`, `_cdStepUp_${stem}`]) {
    lines.push(
      `  lv_obj_set_style_radius(${name}, ${theme.cornerRadius}, LV_PART_MAIN);`,
      `  lv_obj_set_style_border_width(${name}, 0, LV_PART_MAIN);`,
      `  lv_obj_set_style_bg_color(${name}, lv_color_hex(${colorHex(theme.states.default.trackColor)}), LV_PART_MAIN);`,
      `  lv_obj_set_style_bg_opa(${name}, LV_OPA_COVER, LV_PART_MAIN);`,
      `  lv_obj_set_style_text_color(${name}, lv_color_hex(${colorHex(theme.states.default.textColor)}), LV_PART_MAIN);`,
      `  lv_obj_set_style_bg_color(${name}, lv_color_hex(${colorHex(theme.states.pressed.trackColor)}), _cdSel(LV_PART_MAIN, LV_STATE_PRESSED));`,
    )
  }
  lines.push(`  ${rt}.decimals = ${displayStepDecimals(widget)};`)
  lines.push(`  _cdSetStep(${rt}, ${floatLiteral(start)});`)
  return lines
}

/**
 * A Colour Picker: six two-stop horizontal gradients, red to red through the
 * stops `displayPickerStops` gives the preview, then a hollow marker. The
 * container takes the touch; its children take none, and `_cdSetHue` finds
 * the marker as the seventh child, so the child order is a contract.
 */
function pickerLines(
  emit: CustomDisplayLvglEmit,
  widget: PlacedDisplayWidget,
  index: number,
  box: { width: number; height: number },
): string[] {
  const theme = resolveDisplayThemeTokens(emit.document.theme)
  const obj = object(emit, index)
  const rt = runtime(emit, index)
  const stem = `${safeId(emit.id)}_${index}`
  const width = Math.max(1, box.width - 2 * theme.borderWidth)
  const height = Math.max(1, box.height - 2 * theme.borderWidth)
  const stops = displayPickerStops(widget)
  const lines = [
    `  lv_obj_remove_flag(${obj}, LV_OBJ_FLAG_SCROLLABLE);`,
    `  lv_obj_set_style_pad_all(${obj}, 0, LV_PART_MAIN);`,
    `  lv_obj_set_style_clip_corner(${obj}, true, LV_PART_MAIN);`,
  ]
  const child = (name: string): void => {
    lines.push(
      `  lv_obj_t *${name} = lv_obj_create(${obj});`,
      `  lv_obj_remove_flag(${name}, LV_OBJ_FLAG_CLICKABLE);`,
      `  lv_obj_remove_flag(${name}, LV_OBJ_FLAG_SCROLLABLE);`,
      `  lv_obj_set_style_pad_all(${name}, 0, LV_PART_MAIN);`,
    )
  }
  for (let segment = 0; segment < 6; segment++) {
    const x = Math.floor((segment * width) / 6)
    const next = Math.floor(((segment + 1) * width) / 6)
    const name = `_cdHue_${stem}_${segment}`
    child(name)
    lines.push(
      `  lv_obj_set_pos(${name}, ${x}, 0);`,
      `  lv_obj_set_size(${name}, ${next - x}, ${height});`,
      `  lv_obj_set_style_radius(${name}, 0, LV_PART_MAIN);`,
      `  lv_obj_set_style_border_width(${name}, 0, LV_PART_MAIN);`,
      `  lv_obj_set_style_bg_color(${name}, lv_color_hex(${rgbHex(stops[segment])}), LV_PART_MAIN);`,
      `  lv_obj_set_style_bg_opa(${name}, LV_OPA_COVER, LV_PART_MAIN);`,
      `  lv_obj_set_style_bg_grad_color(${name}, lv_color_hex(${rgbHex(stops[segment + 1])}), LV_PART_MAIN);`,
      `  lv_obj_set_style_bg_grad_dir(${name}, LV_GRAD_DIR_HOR, LV_PART_MAIN);`,
    )
  }
  const marker = `_cdHueMarker_${stem}`
  child(marker)
  lines.push(
    `  lv_obj_set_size(${marker}, ${DISPLAY_PICKER_MARKER_PX}, ${height});`,
    `  lv_obj_set_style_radius(${marker}, 3, LV_PART_MAIN);`,
    `  lv_obj_set_style_bg_opa(${marker}, LV_OPA_TRANSP, LV_PART_MAIN);`,
    `  lv_obj_set_style_border_width(${marker}, 2, LV_PART_MAIN);`,
    `  lv_obj_set_style_border_color(${marker}, lv_color_hex(${colorHex(theme.states.default.thumbColor)}), LV_PART_MAIN);`,
    `  lv_obj_set_style_border_opa(${marker}, LV_OPA_COVER, LV_PART_MAIN);`,
    // The marker is placed from the strip's laid-out width.
    `  lv_obj_update_layout(${obj});`,
    `  _cdSetHue(${rt}, ${floatLiteral(displayPickerStartHue(widget))});`,
  )
  return lines
}

/**
 * The ring a Dial and an Arc Gauge share: 270 degrees from 135, inset by its
 * border and the preview's padding. LVGL's arc width has no default of its
 * own, only its theme's, and the theme is compiled out, so a ring without
 * these widths draws nothing at all.
 */
function arcLines(
  obj: string,
  box: { width: number; height: number },
  theme: ReturnType<typeof resolveDisplayThemeTokens>,
): string[] {
  const { inset, stroke } = displayGaugeGeometry(box.width, box.height, theme.borderWidth)
  return [
    `  lv_obj_set_style_pad_all(${obj}, ${inset}, LV_PART_MAIN);`,
    `  lv_arc_set_range(${obj}, 0, CD_VALUE_SCALE);`,
    `  lv_arc_set_bg_angles(${obj}, 135, 45);`,
    `  lv_obj_set_style_arc_width(${obj}, ${stroke}, LV_PART_MAIN);`,
    `  lv_obj_set_style_arc_width(${obj}, ${stroke}, LV_PART_INDICATOR);`,
    `  lv_obj_set_style_arc_color(${obj}, lv_color_hex(${colorHex(theme.states.default.trackColor)}), LV_PART_MAIN);`,
    `  lv_obj_set_style_arc_color(${obj}, lv_color_hex(${colorHex(theme.states.default.indicatorColor)}), LV_PART_INDICATOR);`,
  ]
}

/**
 * An Arc Gauge: the arc inset by its border and the preview's padding, 270 degrees from 135
 * as a Dial draws, its knob unstyled so it does not draw, and the reading in a
 * centred label as the arc's only child.
 */
function gaugeLines(
  emit: CustomDisplayLvglEmit,
  widget: PlacedDisplayWidget,
  index: number,
  box: { width: number; height: number },
  fontSize: number,
): string[] {
  const theme = resolveDisplayThemeTokens(emit.document.theme)
  const obj = object(emit, index)
  const rt = runtime(emit, index)
  const lines = [
    ...arcLines(obj, box, theme),
    `  lv_arc_set_value(${obj}, 0);`,
  ]
  if (boolProperty(widget, 'showValue', true)) {
    const label = `_cdGaugeValue_${safeId(emit.id)}_${index}`
    const format = normalizeNumberFormat(widget.properties)
    lines.push(
      `  lv_obj_t *${label} = lv_label_create(${obj});`,
      `  lv_obj_set_style_text_font(${label}, &lv_font_montserrat_${customDisplayFontSize(fontSize)}, LV_PART_MAIN);`,
      `  lv_obj_set_style_text_align(${label}, LV_TEXT_ALIGN_CENTER, LV_PART_MAIN);`,
      `  lv_obj_center(${label});`,
      `  _dsFormatNumber(${rt}.nextText, ${floatLiteral(numberProperty(widget, 'min', 0))}, ${format.decimals}, ${format.padWidth}, `
        + `${format.showSign ? 'true' : 'false'}, ${format.maxIntegerDigits}, ${cppPanelStringLiteral(format.prefix)}, ${cppPanelStringLiteral(format.suffix)});`,
      `  _cdSetChildText(${rt}, 0, ${rt}.nextText);`,
    )
  }
  return lines
}

/**
 * A Marquee: a container clipped to its rounded box, its border drawn over
 * the text, and the text as its only child — a label `_cdSetMarquee` moves
 * from the inner right edge until it has left on the left.
 */
function marqueeLines(
  emit: CustomDisplayLvglEmit,
  widget: PlacedDisplayWidget,
  index: number,
  fontSize: number,
): string[] {
  const theme = resolveDisplayThemeTokens(emit.document.theme)
  const obj = object(emit, index)
  const rt = runtime(emit, index)
  const label = `_cdMarqueeText_${safeId(emit.id)}_${index}`
  const fallbackText = stringProperty(widget, 'text') || displayWidgetBodyFallback(widget)
  return [
    `  lv_obj_remove_flag(${obj}, LV_OBJ_FLAG_SCROLLABLE);`,
    `  lv_obj_set_style_pad_all(${obj}, 0, LV_PART_MAIN);`,
    `  lv_obj_set_style_clip_corner(${obj}, true, LV_PART_MAIN);`,
    `  lv_obj_set_style_border_post(${obj}, true, LV_PART_MAIN);`,
    `  lv_obj_t *${label} = lv_label_create(${obj});`,
    `  lv_obj_set_style_text_font(${label}, &lv_font_montserrat_${customDisplayFontSize(fontSize)}, LV_PART_MAIN);`,
    `  lv_obj_set_style_text_color(${label}, lv_color_hex(${colorHex(stringProperty(widget, 'color', theme.states.default.textColor))}), LV_PART_MAIN);`,
    // Empty until the first text, which starts at the left edge, readable
    // from the first frame, and sets it moving.
    `  lv_label_set_text(${label}, "");`,
    `  lv_obj_align(${label}, LV_ALIGN_LEFT_MID, 0, 0);`,
    `  _cdSetMarquee(${rt}, ${cppPanelStringLiteral(displayString(fallbackText))}, ${displayMarqueeSpeed(widget)});`,
  ]
}

/**
 * A Text Entry: a one-line textarea that opens the panel's keyboard when
 * tapped. The keyboard writes into the field as keys are pressed; the field's
 * runtime takes the text only when it is confirmed, so the output never
 * carries half a word. The runtime is the field's user data, which is how the
 * shared keyboard callbacks find it.
 */
function textEntryLines(
  emit: CustomDisplayLvglEmit,
  widget: PlacedDisplayWidget,
  index: number,
  fontSize: number,
): string[] {
  const theme = resolveDisplayThemeTokens(emit.document.theme)
  const obj = object(emit, index)
  const rt = runtime(emit, index)
  const placeholder = stringProperty(widget, 'placeholder')
  return [
    `  lv_textarea_set_one_line(${obj}, true);`,
    `  lv_textarea_set_max_length(${obj}, ${displayTextEntryMaxLength(widget)});`,
    ...(placeholder ? [`  lv_textarea_set_placeholder_text(${obj}, ${cppPanelStringLiteral(displayString(placeholder))});`] : []),
    `  lv_obj_set_style_text_font(${obj}, &lv_font_montserrat_${customDisplayFontSize(fontSize)}, LV_PART_MAIN);`,
    `  lv_obj_set_style_text_color(${obj}, lv_color_hex(${colorHex(theme.states.inactive.textColor)}), LV_PART_TEXTAREA_PLACEHOLDER);`,
    `  lv_obj_set_style_border_color(${obj}, lv_color_hex(${colorHex(theme.states.active.borderColor)}), _cdSel(LV_PART_MAIN, LV_STATE_FOCUSED));`,
    `  lv_obj_set_style_bg_color(${obj}, lv_color_hex(${colorHex(theme.states.default.textColor)}), LV_PART_CURSOR);`,
    `  lv_obj_set_style_bg_opa(${obj}, LV_OPA_COVER, LV_PART_CURSOR);`,
    `  lv_obj_set_style_width(${obj}, 2, LV_PART_CURSOR);`,
    `  lv_obj_set_user_data(${obj}, &${rt});`,
    `  lv_obj_add_event_cb(${obj}, _cdEntryEvent, LV_EVENT_ALL, ${keyboardObject(emit)});`,
    `  _cdSetEntry(${rt}, ${cppPanelStringLiteral(displayString(displayTextEntryStart(widget)))});`,
  ]
}

/**
 * A Chart or Spectrum: an lv_chart with one series in the indicator colour,
 * no grid, its values in the shared 0..CD_VALUE_SCALE range. A Chart shifts
 * its readings left as new ones arrive; a Spectrum sets every bar at once.
 * LVGL starts a series with no points, so both draw nothing until read, as
 * the preview does. Padded as the preview's plot is.
 */
function chartLines(emit: CustomDisplayLvglEmit, widget: PlacedDisplayWidget, index: number): string[] {
  const theme = resolveDisplayThemeTokens(emit.document.theme)
  const obj = object(emit, index)
  const chart = widget.type === 'Chart'
  const bar = !chart || stringProperty(widget, 'style', 'line') === 'bar'
  return [
    `  lv_chart_set_type(${obj}, ${bar ? 'LV_CHART_TYPE_BAR' : 'LV_CHART_TYPE_LINE'});`,
    `  lv_chart_set_point_count(${obj}, ${chart ? displayChartPoints(widget) : displaySpectrumBars(widget)});`,
    `  lv_chart_set_axis_range(${obj}, LV_CHART_AXIS_PRIMARY_Y, 0, CD_VALUE_SCALE);`,
    ...(chart ? [`  lv_chart_set_update_mode(${obj}, LV_CHART_UPDATE_MODE_SHIFT);`] : []),
    `  lv_chart_set_div_line_count(${obj}, 0, 0);`,
    `  lv_obj_set_style_pad_all(${obj}, 4, LV_PART_MAIN);`,
    // A line with no dots on it, two pixels wide, as the preview strokes it.
    ...(bar ? [] : [
      `  lv_obj_set_style_size(${obj}, 0, 0, LV_PART_INDICATOR);`,
      `  lv_obj_set_style_line_width(${obj}, 2, LV_PART_ITEMS);`,
    ]),
    `  lv_chart_add_series(${obj}, lv_color_hex(${colorHex(theme.states.default.indicatorColor)}), LV_CHART_AXIS_PRIMARY_Y);`,
  ]
}

/** Whether any widget of this type is on a screen of this design. */
export function customDisplayNeedsWidget(document: DisplayDocument, type: DisplayWidget['type']): boolean {
  return placedWidgets(document).some((widget) => widget.type === type)
}

/** The panel's one keyboard, shared by every Text Entry on it. */
function keyboardObject(emit: Pick<CustomDisplayLvglEmit, 'id'>): string {
  return `_cdKeyboard_${safeId(emit.id)}`
}

/** Whether this design has a Text Entry on any screen, and so a keyboard. */
export function customDisplayNeedsKeyboard(document: DisplayDocument): boolean {
  return placedWidgets(document).some((widget) => widget.type === 'Text Entry')
}

/**
 * The keyboard: hidden at the bottom of the first screen until a field is
 * tapped, when it moves to that field's screen. Styled from the theme, its
 * keys in their own fixed size.
 */
function keyboardLines(emit: CustomDisplayLvglEmit): string[] {
  const theme = resolveDisplayThemeTokens(emit.document.theme)
  const keys = keyboardObject(emit)
  const height = Math.max(96, Math.round(emit.document.designSize.height * DISPLAY_KEYBOARD_HEIGHT_RATIO))
  return [
    `  ${keys} = lv_keyboard_create(${screenObject(emit, 0)});`,
    `  lv_obj_set_size(${keys}, ${emit.document.designSize.width}, ${height});`,
    `  lv_obj_align(${keys}, LV_ALIGN_BOTTOM_MID, 0, 0);`,
    `  lv_obj_set_style_text_font(${keys}, &lv_font_montserrat_${customDisplayFontSize(DISPLAY_KEYBOARD_FONT_SIZE)}, LV_PART_ITEMS);`,
    ...styleLines(keys, theme.states.default),
    ...styleLines(keys, theme.states.default, 'LV_PART_ITEMS'),
    `  lv_obj_set_style_bg_color(${keys}, lv_color_hex(${colorHex(theme.states.pressed.surfaceColor)}), _cdSel(LV_PART_ITEMS, LV_STATE_PRESSED));`,
    `  lv_obj_set_style_radius(${keys}, ${theme.cornerRadius}, LV_PART_ITEMS);`,
    `  lv_obj_add_event_cb(${keys}, _cdKeyboardEvent, LV_EVENT_ALL, nullptr);`,
    `  lv_obj_add_flag(${keys}, LV_OBJ_FLAG_HIDDEN);`,
  ]
}

/** A Text, Numeric Readout or Timecode: a label laid out by `displayLabelLayout`. */
function isLabelWidget(widget: DisplayWidget): boolean {
  return widget.type === 'Text' || widget.type === 'Numeric Readout' || widget.type === 'Timecode'
}

function labelBlock(widget: DisplayWidget, theme: DisplayDocument['theme'], text: string): DisplayLabelBlock {
  const tokens = displayWidgetTextTokens(widget, theme)
  return {
    text, fontPx: tokens.fontSize, align: tokens.align, wrap: tokens.wrap,
    lineSpace: tokens.lineHeight - tokens.fontSize, maxLines: tokens.maxLines,
  }
}

/**
 * The padding that places a label's text where the editor draws it: inset
 * across, and its lines centred top to bottom. `box` is its content box.
 */
function labelPaddingLines(obj: string, widget: DisplayWidget, theme: DisplayDocument['theme'], box: DisplayBounds, text: string): string[] {
  const layout = displayLabelLayout(box, resolveDisplayThemeTokens(theme).borderWidth, DISPLAY_WIDGET_TEXT_INSET_PX, labelBlock(widget, theme, text))
  return [
    `  lv_obj_set_style_pad_hor(${obj}, ${layout.inset}, LV_PART_MAIN);`,
    `  lv_obj_set_style_pad_top(${obj}, ${layout.top}, LV_PART_MAIN);`,
    `  lv_obj_set_style_pad_bottom(${obj}, ${layout.bottom}, LV_PART_MAIN);`,
  ]
}

/**
 * `_cdFitText`'s width, height, inset and line limit for a Text that wraps
 * onto more than one line, or null when its lines are fixed at one.
 */
function labelFitArguments(widget: DisplayWidget, theme: DisplayDocument['theme'], box: DisplayBounds): string | null {
  const tokens = displayWidgetTextTokens(widget, theme)
  if (!tokens.wrap || tokens.maxLines < 2) return null
  const border = Math.max(0, resolveDisplayThemeTokens(theme).borderWidth)
  const inset = DISPLAY_WIDGET_TEXT_INSET_PX
  const width = Math.max(0, box.width - 2 * border - 2 * inset)
  const height = Math.max(0, box.height - 2 * border)
  return `${width}, ${height}, ${inset}, ${tokens.maxLines}`
}

/** `_cdSetStatus`'s width and labels after its on argument. */
function statusArguments(emit: CustomDisplayLvglEmit, widget: PlacedDisplayWidget): string {
  const tokens = displayWidgetTextTokens(widget, emit.document.theme)
  const box = displayWidgetContentBounds(widget, tokens.fontSize)
  const width = Math.max(0, box.width - 2 * Math.max(0, resolveDisplayThemeTokens(emit.document.theme).borderWidth))
  const on = displayString(stringProperty(widget, 'onLabel', 'ON'))
  const off = displayString(stringProperty(widget, 'offLabel', 'OFF'))
  return `${width}, ${cppPanelStringLiteral(on)}, ${cppPanelStringLiteral(off)}`
}

/**
 * A Status Indicator's dot and label, styled from the theme's inactive state
 * and checked into its active one, then placed off by `_cdSetStatus`.
 */
function statusLines(
  emit: CustomDisplayLvglEmit,
  widget: PlacedDisplayWidget,
  index: number,
  obj: string,
  rt: string,
  fontSize: number,
): string[] {
  const theme = resolveDisplayThemeTokens(emit.document.theme)
  const dot = `_cdDot_${safeId(emit.id)}_${index}`
  const label = `_cdLabel_${safeId(emit.id)}_${index}`
  return [
    `  lv_obj_remove_flag(${obj}, LV_OBJ_FLAG_SCROLLABLE);`,
    `  lv_obj_set_style_pad_all(${obj}, 0, LV_PART_MAIN);`,
    addStyleLine(emit, obj, 'checked'),
    `  lv_obj_t *${dot} = lv_obj_create(${obj});`,
    `  lv_obj_remove_flag(${dot}, LV_OBJ_FLAG_CLICKABLE);`,
    `  lv_obj_remove_flag(${dot}, LV_OBJ_FLAG_SCROLLABLE);`,
    `  lv_obj_set_size(${dot}, 9, 9);`,
    `  lv_obj_set_style_radius(${dot}, LV_RADIUS_CIRCLE, LV_PART_MAIN);`,
    `  lv_obj_set_style_border_width(${dot}, 0, LV_PART_MAIN);`,
    `  lv_obj_set_style_bg_opa(${dot}, LV_OPA_COVER, LV_PART_MAIN);`,
    `  lv_obj_set_style_bg_color(${dot}, lv_color_hex(${colorHex(theme.states.inactive.indicatorColor)}), LV_PART_MAIN);`,
    `  lv_obj_set_style_bg_color(${dot}, lv_color_hex(${colorHex(theme.states.active.indicatorColor)}), _cdSel(LV_PART_MAIN, LV_STATE_CHECKED));`,
    `  lv_obj_t *${label} = lv_label_create(${obj});`,
    `  lv_obj_set_style_text_font(${label}, &lv_font_montserrat_${customDisplayFontSize(fontSize)}, LV_PART_MAIN);`,
    `  _cdSetStatus(${rt}, false, ${statusArguments(emit, widget)});`,
  ]
}

function controlContentsLines(
  emit: CustomDisplayLvglEmit,
  widget: DisplayWidget,
  index: number,
  obj: string,
  fontSize: number,
  label: string,
): string[] {
  const lines: string[] = []
  const presentation = stringProperty(widget, 'presentation', 'text')
  const assetIndex = emit.assets && presentation !== 'text'
    ? customDisplayAssetIndex(emit.document, { kind: 'widget', widgetIndex: index })
    : null
  if (assetIndex !== null) {
    const image = `_cdImage_${safeId(emit.id)}_${index}`
    lines.push(`  lv_obj_t *${image} = lv_image_create(${obj});`)
    lines.push(`  lv_image_set_src(${image}, &${customDisplayAssetSymbol(customDisplayAssetStem(emit), assetIndex)});`)
    lines.push(presentation === 'icon'
      ? `  lv_obj_center(${image});`
      : `  lv_obj_align(${image}, LV_ALIGN_LEFT_MID, 4, 0);`)
  }
  if (label && (presentation !== 'icon' || assetIndex === null)) {
    const text = `_cdLabel_${safeId(emit.id)}_${index}`
    lines.push(`  lv_obj_t *${text} = lv_label_create(${obj});`)
    lines.push(`  lv_obj_set_style_text_font(${text}, &lv_font_montserrat_${customDisplayFontSize(fontSize)}, LV_PART_MAIN);`)
    lines.push(`  lv_label_set_text(${text}, ${cppPanelStringLiteral(displayString(label))});`)
    lines.push(assetIndex === null
      ? `  lv_obj_center(${text});`
      : `  lv_obj_align(${text}, LV_ALIGN_RIGHT_MID, -4, 0);`)
  }
  return lines
}

/** Shared runtime emitted once per sketch containing at least one custom
 * display. It uses fixed buffers only; no Arduino String or per-frame heap. */
export const CUSTOM_DISPLAY_LVGL_HELPERS = `// ── Custom display / LVGL 9 ─────────────────────────────────────────────────
#define CD_VALUE_SCALE ${CUSTOM_DISPLAY_LVGL_VALUE_SCALE}
#define CD_TEXT_BYTES ${DISPLAY_TEXT_BUFFER_BYTES}

// A style selector is the union of a part and a state, and LVGL 9.5 deprecates
// combining those two enum types with a bare | -- the result is an
// lv_style_selector_t, not either enum. Each operand is widened before the or,
// rather than the result being cast after it: casting the result would leave
// the deprecated enum-to-enum operation happening inside the parentheses.
// One helper, so a new state-qualified style cannot reintroduce it per site.
static inline lv_style_selector_t _cdSel(lv_part_t part, lv_state_t state) {
  return (lv_style_selector_t)part | (lv_style_selector_t)state;
}

struct CustomDisplayWidgetRuntime {
  lv_obj_t *object;
  uint8_t kind;                 // 0 passive, 1 button, 2 toggle, 3 slider, 4 dial, 5 choice, 6 step, 7 colour picker, 8 text entry
  bool touchOwned;
  bool touchPending;
  uint32_t touchAtMs;           // the last finger input, 0 before the first
  uint32_t liveAtMs;            // when a live-gated reading came back, 0 while it is lost
  bool boolValue;
  // Finger gestures on this widget, and only those: a Set write moves the
  // value without an LVGL event, so this is how a Toggle carried in a Controls
  // bundle tells a press from the player's own feedback, and how a Slider or
  // Dial there says it has been moved at all.
  uint16_t taps;
  uint8_t decimals;             // a Step Control's shown precision
  float floatValue;
  float minimum, maximum, step;
  int32_t lastInteger;
  uint32_t lastColor;
  char text[CD_TEXT_BYTES];
  char nextText[CD_TEXT_BYTES];
};

static void _cdCopy(char *dst, const char *src) {
  size_t n = 0;
  while (src[n] != 0 && n < (size_t)(CD_TEXT_BYTES - 1)) n++;
  while (n > 0 && ((unsigned char)src[n] & 0xC0) == 0x80) n--;
  memcpy(dst, src, n);
  dst[n] = 0;
}

static bool _cdSetText(CustomDisplayWidgetRuntime &runtime, const char *value) {
  if (strncmp(runtime.text, value, CD_TEXT_BYTES) == 0) return false;
  _cdCopy(runtime.text, value);
  lv_label_set_text(runtime.object, runtime.text);
  return true;
}

// A label held as a child, such as an Arc Gauge's reading.
static bool _cdSetChildText(CustomDisplayWidgetRuntime &runtime, int32_t child, const char *value) {
  if (strncmp(runtime.text, value, CD_TEXT_BYTES) == 0) return false;
  _cdCopy(runtime.text, value);
  lv_label_set_text(lv_obj_get_child(runtime.object, child), runtime.text);
  return true;
}

static void _cdMarqueeX(void *label, int32_t x) {
  lv_obj_set_x((lv_obj_t *)label, x);
}

// A Marquee's text is its container's child 0, travelling from the inner
// right edge until it has left on the left, then round again, at speed
// pixels per second. New text keeps the place the old had reached, so a
// reading that changes every frame still travels; text too short to reach
// that place starts again from the right. Starting the animation replaces the
// running one, since LVGL keeps one per object and callback.
static bool _cdSetMarquee(CustomDisplayWidgetRuntime &runtime, const char *value, uint32_t speed) {
  if (strncmp(runtime.text, value, CD_TEXT_BYTES) == 0) return false;
  _cdCopy(runtime.text, value);
  lv_obj_t *label = lv_obj_get_child(runtime.object, 0);
  int32_t at = lv_obj_get_x_aligned(label);
  lv_label_set_text(label, runtime.text);
  lv_obj_update_layout(runtime.object);
  int32_t from = lv_obj_get_content_width(runtime.object);
  int32_t to = -lv_obj_get_width(label);
  lv_anim_t a;
  lv_anim_init(&a);
  lv_anim_set_var(&a, label);
  lv_anim_set_exec_cb(&a, _cdMarqueeX);
  lv_anim_set_values(&a, from, to);
  lv_anim_set_duration(&a, (uint32_t)(from - to) * 1000u / speed);
  lv_anim_set_repeat_count(&a, LV_ANIM_REPEAT_INFINITE);
  if (at < from && at > to) a.act_time = (int32_t)((uint32_t)(from - at) * 1000u / speed);
  lv_anim_start(&a);
  return true;
}

static bool _cdSetInteger(CustomDisplayWidgetRuntime &runtime, int32_t value) {
  if (runtime.lastInteger == value) return false;
  runtime.lastInteger = value;
  if (runtime.kind == 3) lv_slider_set_value(runtime.object, value, LV_ANIM_OFF);
  // A Dial and an Arc Gauge are both arcs; only the Dial is a control.
  else if (lv_obj_check_type(runtime.object, &lv_arc_class)) lv_arc_set_value(runtime.object, value);
  else lv_bar_set_value(runtime.object, value, LV_ANIM_OFF);
  return true;
}

// A Toggle's label is its one label child (an icon, when it has one, is an
// image). Its on word is held in \`text\` and its off word in \`nextText\`, both
// filled at setup, so the label points at a buffer that outlives it and is
// never copied into LVGL's pool again. An icon-only Toggle has no label.
static void _cdToggleLabel(CustomDisplayWidgetRuntime &runtime) {
  uint32_t count = lv_obj_get_child_count(runtime.object);
  for (uint32_t i = 0; i < count; i++) {
    lv_obj_t *child = lv_obj_get_child(runtime.object, (int32_t)i);
    if (!lv_obj_check_type(child, &lv_label_class)) continue;
    lv_label_set_text_static(child, runtime.boolValue ? runtime.text : runtime.nextText);
    return;
  }
}

static bool _cdSetChecked(CustomDisplayWidgetRuntime &runtime, bool checked) {
  if (runtime.boolValue == checked) return false;
  runtime.boolValue = checked;
  if (checked) lv_obj_add_state(runtime.object, LV_STATE_CHECKED);
  else lv_obj_remove_state(runtime.object, LV_STATE_CHECKED);
  _cdToggleLabel(runtime);
  return true;
}

// A Choice Strip's options are its children, in order; the chosen one is
// checked. The index is clamped into the options, so a wire can only pick one.
static bool _cdSetChoice(CustomDisplayWidgetRuntime &runtime, float value) {
  if (!isfinite(value)) value = runtime.minimum;
  int32_t index = (int32_t)lroundf(constrain(value, runtime.minimum, runtime.maximum));
  runtime.floatValue = (float)index;
  if (runtime.lastInteger == index) return false;
  runtime.lastInteger = index;
  uint32_t count = lv_obj_get_child_count(runtime.object);
  for (uint32_t i = 0; i < count; i++) {
    lv_obj_t *option = lv_obj_get_child(runtime.object, (int32_t)i);
    if ((int32_t)i == index) lv_obj_add_state(option, LV_STATE_CHECKED);
    else lv_obj_remove_state(option, LV_STATE_CHECKED);
  }
  return true;
}

// A Step Control's children are its minus key, its value and its plus key.
// The value is held to the range, then snaps to the step from the minimum, as
// the preview's snapDisplayControlValue does, and is redrawn only when it
// lands on a different step.
static bool _cdSetStep(CustomDisplayWidgetRuntime &runtime, float value) {
  if (!isfinite(value)) value = runtime.minimum;
  value = constrain(value, runtime.minimum, runtime.maximum);
  float steps = runtime.step > 0.0f ? roundf((value - runtime.minimum) / runtime.step) : 0.0f;
  runtime.floatValue = constrain(runtime.minimum + steps * runtime.step, runtime.minimum, runtime.maximum);
  int32_t position = runtime.step > 0.0f
    ? (int32_t)lroundf((runtime.floatValue - runtime.minimum) / runtime.step)
    : 0;
  if (runtime.lastInteger == position) return false;
  runtime.lastInteger = position;
  snprintf(runtime.text, CD_TEXT_BYTES, "%.*f", (int)runtime.decimals, (double)runtime.floatValue);
  lv_label_set_text(lv_obj_get_child(runtime.object, 1), runtime.text);
  return true;
}

// A Colour Picker holds its hue in whole degrees in floatValue, and its marker
// is the seventh child, after the six strip segments. Placed the way the
// preview places it: centred on the hue, held inside the strip.
static bool _cdSetHue(CustomDisplayWidgetRuntime &runtime, float hue) {
  if (!isfinite(hue)) hue = 0.0f;
  int32_t degrees = (int32_t)lroundf(constrain(hue, 0.0f, 360.0f));
  runtime.floatValue = (float)degrees;
  if (runtime.lastInteger == degrees) return false;
  runtime.lastInteger = degrees;
  lv_obj_t *marker = lv_obj_get_child(runtime.object, 6);
  int32_t width = lv_obj_get_content_width(runtime.object);
  int32_t span = lv_obj_get_width(marker);
  int32_t x = (int32_t)lroundf(degrees * width / 360.0f) - span / 2;
  int32_t travel = width > span ? width - span : 0;
  lv_obj_set_x(marker, x < 0 ? 0 : (x > travel ? travel : x));
  return true;
}

// The hue of a packed RGB colour in whole degrees (displayColorHue); a grey
// has none and reads as 0.
static float _cdColorHue(uint32_t rgb) {
  float r = ((rgb >> 16) & 0xFFu) / 255.0f, g = ((rgb >> 8) & 0xFFu) / 255.0f, b = (rgb & 0xFFu) / 255.0f;
  float high = max(r, max(g, b)), low = min(r, min(g, b)), delta = high - low;
  if (!(delta > 0.0f)) return 0.0f;
  float sector = high == r ? fmodf((g - b) / delta + 6.0f, 6.0f)
    : high == g ? (b - r) / delta + 2.0f
    : (r - g) / delta + 4.0f;
  return fmodf(roundf(sector * 60.0f), 360.0f);
}

// A Status Indicator is a box holding a dot (child 0) and a label (child 1),
// centred together across its width, both checked while it is on, as the
// editor draws it: a 9-pixel dot, 6 pixels, then the label.
static bool _cdSetStatus(CustomDisplayWidgetRuntime &runtime, bool on, int32_t width, const char *onText, const char *offText) {
  int32_t value = on ? 1 : 0;
  if (runtime.lastInteger == value) return false;
  runtime.lastInteger = value;
  lv_obj_t *dot = lv_obj_get_child(runtime.object, 0);
  lv_obj_t *label = lv_obj_get_child(runtime.object, 1);
  if (on) { lv_obj_add_state(runtime.object, LV_STATE_CHECKED); lv_obj_add_state(dot, LV_STATE_CHECKED); }
  else { lv_obj_remove_state(runtime.object, LV_STATE_CHECKED); lv_obj_remove_state(dot, LV_STATE_CHECKED); }
  const char *text = on ? onText : offText;
  lv_label_set_text(label, text);
  lv_point_t size;
  lv_text_get_size(&size, text, lv_obj_get_style_text_font(label, LV_PART_MAIN), 0, 0, LV_COORD_MAX, LV_TEXT_FLAG_NONE);
  int32_t left = (width - (9 + 6 + size.x)) / 2;
  if (left < 0) left = 0;
  lv_obj_align(dot, LV_ALIGN_LEFT_MID, left, 0);
  lv_obj_align(label, LV_ALIGN_LEFT_MID, left + 15, 0);
  return true;
}

// A Colour Swatch: its fill, and the caption "show" asks for (bit 0 the hex,
// bit 1 the three channels) in the ink that reads on it, as the preview draws.
static bool _cdSetColor(CustomDisplayWidgetRuntime &runtime, uint32_t color, uint8_t show) {
  color &= 0xFFFFFFu;
  if (runtime.lastColor == color) return false;
  runtime.lastColor = color;
  lv_obj_set_style_bg_color(runtime.object, lv_color_hex(color), LV_PART_MAIN);
  lv_obj_t *caption = show ? lv_obj_get_child(runtime.object, 0) : NULL;
  if (caption) {
    unsigned r = (color >> 16) & 0xFFu, g = (color >> 8) & 0xFFu, b = color & 0xFFu;
    if ((show & 3u) == 3u) snprintf(runtime.text, CD_TEXT_BYTES, "#%02X%02X%02X\\n%u, %u, %u", r, g, b, r, g, b);
    else if (show & 1u) snprintf(runtime.text, CD_TEXT_BYTES, "#%02X%02X%02X", r, g, b);
    else snprintf(runtime.text, CD_TEXT_BYTES, "%u, %u, %u", r, g, b);
    lv_label_set_text_static(caption, runtime.text);
    uint32_t luma = r * 2126u + g * 7152u + b * 722u;
    lv_obj_set_style_text_color(caption, lv_color_hex(luma >= ${DISPLAY_SWATCH_DARK_INK_LUMA}u ? 0x000000u : 0xFFFFFFu), LV_PART_MAIN);
  }
  return true;
}

static bool _cdBoolOutput(CustomDisplayWidgetRuntime &runtime) {
  runtime.touchPending = false;
  return runtime.boolValue;
}

static float _cdFloatOutput(CustomDisplayWidgetRuntime &runtime) {
  runtime.touchPending = false;
  return runtime.floatValue;
}

static int32_t _cdScaled(float value, float minimum, float maximum) {
  if (!isfinite(value) || maximum <= minimum) return 0;
  float unit = (value - minimum) / (maximum - minimum);
  return (int32_t)lroundf(constrain(unit, 0.0f, 1.0f) * CD_VALUE_SCALE);
}

static void _cdFormatTime(char *dst, float seconds, bool showHours) {
  if (!isfinite(seconds)) { _cdCopy(dst, "---"); return; }
  uint32_t whole = (uint32_t)max(0.0f, floorf(seconds));
  uint32_t hours = whole / 3600u;
  uint32_t minutes = (whole / 60u) % 60u;
  uint32_t secs = whole % 60u;
  if (showHours || hours > 0) snprintf(dst, CD_TEXT_BYTES, "%lu:%02lu:%02lu", (unsigned long)hours, (unsigned long)minutes, (unsigned long)secs);
  else snprintf(dst, CD_TEXT_BYTES, "%lu:%02lu", (unsigned long)(whole / 60u), (unsigned long)secs);
}

static void _cdEvent(lv_event_t *event) {
  CustomDisplayWidgetRuntime *runtime = (CustomDisplayWidgetRuntime *)lv_event_get_user_data(event);
  lv_event_code_t code = lv_event_get_code(event);
  if (code == LV_EVENT_PRESSED) {
    runtime->touchOwned = true;
    if (runtime->kind == 1) {
      runtime->boolValue = true;
      runtime->touchPending = true;
    }
  }
  if (code == LV_EVENT_VALUE_CHANGED) {
    if (runtime->kind == 2) {
      runtime->boolValue = lv_obj_has_state(runtime->object, LV_STATE_CHECKED);
      _cdToggleLabel(*runtime);
      runtime->touchPending = true;
      runtime->taps++;
    }
    if (runtime->kind == 3 || runtime->kind == 4) {
      int32_t raw = runtime->kind == 3 ? lv_slider_get_value(runtime->object) : lv_arc_get_value(runtime->object);
      float value = runtime->minimum + (runtime->maximum - runtime->minimum) * raw / (float)CD_VALUE_SCALE;
      if (runtime->step > 0.0f) value = runtime->minimum + roundf((value - runtime->minimum) / runtime->step) * runtime->step;
      runtime->floatValue = constrain(value, runtime->minimum, runtime->maximum);
      runtime->taps++;
      runtime->touchPending = true;
    }
  }
  // A Choice Strip picks the option lifted from; a Step Control moves on the
  // press and again while held, at LVGL's long-press repeat.
  if (runtime->kind == 5 && code == LV_EVENT_CLICKED) {
    _cdSetChoice(*runtime, (float)lv_obj_get_index((lv_obj_t *)lv_event_get_target(event)));
    runtime->taps++;
    runtime->touchPending = true;
  }
  if (runtime->kind == 6 && (code == LV_EVENT_PRESSED || code == LV_EVENT_LONG_PRESSED_REPEAT)) {
    float direction = lv_obj_get_index((lv_obj_t *)lv_event_get_target(event)) == 0 ? -1.0f : 1.0f;
    _cdSetStep(*runtime, runtime->floatValue + direction * runtime->step);
    runtime->taps++;
    runtime->touchPending = true;
  }
  // A Colour Picker follows the finger along its strip, read across the whole
  // box as the preview reads it.
  if (runtime->kind == 7 && (code == LV_EVENT_PRESSED || code == LV_EVENT_PRESSING)) {
    lv_point_t point;
    lv_indev_get_point(lv_indev_active(), &point);
    lv_area_t area;
    lv_obj_get_coords(runtime->object, &area);
    int32_t span = lv_area_get_width(&area);
    float unit = (point.x - area.x1) / (float)(span > 1 ? span : 1);
    _cdSetHue(*runtime, roundf(constrain(unit, 0.0f, 1.0f) * 360.0f));
    if (code == LV_EVENT_PRESSED) runtime->taps++;
    runtime->touchPending = true;
  }
  if (code == LV_EVENT_RELEASED || code == LV_EVENT_PRESS_LOST) {
    if (runtime->kind == 1) {
      runtime->boolValue = false;
      runtime->touchPending = true;
    }
    runtime->touchOwned = false;
  }
  // Registered for every event, drawing included, so only a finger's count.
  if (code == LV_EVENT_PRESSED || code == LV_EVENT_PRESSING || code == LV_EVENT_VALUE_CHANGED
      || code == LV_EVENT_RELEASED || code == LV_EVENT_PRESS_LOST || code == LV_EVENT_CLICKED
      || code == LV_EVENT_LONG_PRESSED_REPEAT) {
    runtime->touchAtMs = millis();
  }
}

// A synchronized control ignores its reading while a finger owns it and for
// CD_SYNC_HOLD_MS after the last touch. The reading answers what the touch set
// only once the value has gone round, which over a board link is a round trip
// of a few hundred milliseconds: taking it sooner snapped a dragged slider back
// to where it had been, over and over.
#define CD_SYNC_HOLD_MS 1000u
static bool _cdSyncHeld(CustomDisplayWidgetRuntime &runtime) {
  if (runtime.touchOwned) return true;
  bool held = runtime.touchPending
    || (runtime.touchAtMs != 0 && millis() - runtime.touchAtMs < CD_SYNC_HOLD_MS);
  runtime.touchPending = false;
  return held;
}

// The same, for a reading that is only current while \`live\` (another board,
// heard over a link). While it is lost the control keeps its own value, and
// for CD_SYNC_HOLD_MS after it returns as well: a board that has just
// restarted reports its start-up value before it has heard this one's, and
// taking that at once turned a reset into the volume back at full.
static bool _cdSyncTakes(CustomDisplayWidgetRuntime &runtime, bool live) {
  bool held = _cdSyncHeld(runtime);
  if (!live) { runtime.liveAtMs = 0; return false; }
  if (runtime.liveAtMs == 0) runtime.liveAtMs = millis() | 1u;
  return !held && millis() - runtime.liveAtMs >= CD_SYNC_HOLD_MS;
}
`

/**
 * A Colour Picker's colour, emitted only into a sketch that has one.
 *
 * Kept out of the shared helpers because it is the one helper that names
 * `CRGB`: a screen-only sketch drops the FastLED include when nothing it
 * emits mentions FastLED, and a CRGB in a helper nobody calls would keep it.
 */
export const CUSTOM_DISPLAY_LVGL_HUE_COLOR_CPP = `// The six-sector HSV every renderer shares (displayHueColor): channels move
// linearly between neighbouring pure hues, matching the drawn strip. FastLED's
// CHSV is not used because its rainbow conversion brightens yellow.
static CRGB _cdHueColor(float hue, float saturation, float value) {
  float h = fmodf(fmodf(isfinite(hue) ? hue : 0.0f, 360.0f) + 360.0f, 360.0f) / 60.0f;
  float v = constrain(value, 0.0f, 1.0f);
  float c = v * constrain(saturation, 0.0f, 1.0f);
  float x = c * (1.0f - fabsf(fmodf(h, 2.0f) - 1.0f));
  float r = 0.0f, g = 0.0f, b = 0.0f;
  switch ((int)h) {
    case 0: r = c; g = x; break;
    case 1: r = x; g = c; break;
    case 2: g = c; b = x; break;
    case 3: g = x; b = c; break;
    case 4: r = x; b = c; break;
    default: r = c; b = x; break;
  }
  float m = v - c;
  return CRGB((uint8_t)lroundf((r + m) * 255.0f), (uint8_t)lroundf((g + m) * 255.0f), (uint8_t)lroundf((b + m) * 255.0f));
}
`

/**
 * A Button's Go to screen, emitted only into a sketch with a design that
 * navigates (`customDisplayNeedsNavigation`). The target screen is the
 * event's user data, so a button needs no runtime field of its own.
 */
export const CUSTOM_DISPLAY_LVGL_NAVIGATION_CPP = `// Load the screen a Go to screen button names, on its own display.
static void _cdGoTo(lv_event_t *event) {
  lv_screen_load((lv_obj_t *)lv_event_get_user_data(event));
}
`

/**
 * A Text Entry's field and the panel keyboard, emitted only into a sketch
 * with one (`customDisplayNeedsKeyboard`).
 *
 * Tapping a field moves the keyboard to its screen and points it at the
 * field. The keyboard's tick key, or Enter in the one-line field, confirms:
 * the field's text becomes the runtime's, which is what its output reads. The
 * keyboard's close key cancels and puts back the confirmed text. The finger
 * owns the field while the keyboard is open, so a Set value does not
 * overwrite what is being typed.
 */
export const CUSTOM_DISPLAY_LVGL_TEXT_ENTRY_CPP = `// Text Entry: one shared keyboard per panel, confirmed text only.
static void _cdEntryClose(lv_obj_t *keys, bool keep) {
  lv_obj_t *field = lv_keyboard_get_textarea(keys);
  lv_obj_add_flag(keys, LV_OBJ_FLAG_HIDDEN);
  lv_keyboard_set_textarea(keys, nullptr);
  if (!field) return;
  lv_obj_remove_state(field, LV_STATE_FOCUSED);
  CustomDisplayWidgetRuntime *runtime = (CustomDisplayWidgetRuntime *)lv_obj_get_user_data(field);
  if (keep) {
    _cdCopy(runtime->text, lv_textarea_get_text(field));
    runtime->taps++;
    runtime->touchPending = true;
  } else {
    lv_textarea_set_text(field, runtime->text);
  }
  runtime->touchOwned = false;
}

static void _cdEntryEvent(lv_event_t *event) {
  lv_obj_t *field = (lv_obj_t *)lv_event_get_target(event);
  lv_obj_t *keys = (lv_obj_t *)lv_event_get_user_data(event);
  lv_event_code_t code = lv_event_get_code(event);
  if (code == LV_EVENT_CLICKED) {
    lv_obj_t *open = lv_keyboard_get_textarea(keys);
    if (open && open != field) _cdEntryClose(keys, false);
    ((CustomDisplayWidgetRuntime *)lv_obj_get_user_data(field))->touchOwned = true;
    lv_obj_set_parent(keys, lv_obj_get_screen(field));
    lv_obj_align(keys, LV_ALIGN_BOTTOM_MID, 0, 0);
    lv_keyboard_set_textarea(keys, field);
    lv_obj_add_state(field, LV_STATE_FOCUSED);
    lv_obj_remove_flag(keys, LV_OBJ_FLAG_HIDDEN);
    lv_obj_move_to_index(keys, -1);
  } else if (code == LV_EVENT_READY && lv_keyboard_get_textarea(keys) == field) {
    _cdEntryClose(keys, true);
  }
}

static void _cdKeyboardEvent(lv_event_t *event) {
  lv_obj_t *keys = (lv_obj_t *)lv_event_get_target(event);
  lv_event_code_t code = lv_event_get_code(event);
  if (code == LV_EVENT_READY) _cdEntryClose(keys, true);
  else if (code == LV_EVENT_CANCEL) _cdEntryClose(keys, false);
}

static const char *_cdTextOutput(CustomDisplayWidgetRuntime &runtime) {
  runtime.touchPending = false;
  return runtime.text;
}

static bool _cdSetEntry(CustomDisplayWidgetRuntime &runtime, const char *value) {
  if (strncmp(runtime.text, value, CD_TEXT_BYTES) == 0) return false;
  _cdCopy(runtime.text, value);
  lv_textarea_set_text(runtime.object, runtime.text);
  return true;
}
`

/**
 * A Chart's reading, emitted only into a sketch that binds one. A reading is
 * taken by the clock, every interval, not when the value changes, so a steady
 * value draws a flat line; a value that is not a number is a gap. A chart has
 * no colour of its own to cache, so `lastColor` holds the time of its last
 * reading, UINT32_MAX until the first, which is taken at once.
 */
/**
 * Centres a wrapped label's lines top to bottom, showing at most `maxLines`,
 * when the graph changes its text. The arithmetic is `displayLabelLayout`'s,
 * which gives the same padding for text known when the sketch is built.
 * Emitted only where a wired or bound wrapping Text calls it.
 */
export const CUSTOM_DISPLAY_LVGL_TEXT_FIT_CPP = `// Text: wrapped lines centred in the box, at most maxLines of them.
static void _cdFitText(lv_obj_t *label, int32_t width, int32_t height, int32_t inset, int32_t maxLines) {
  const lv_font_t *font = lv_obj_get_style_text_font(label, LV_PART_MAIN);
  int32_t space = lv_obj_get_style_text_line_space(label, LV_PART_MAIN);
  lv_point_t size;
  lv_text_get_size(&size, lv_label_get_text(label), font, 0, space, width, LV_TEXT_FLAG_NONE);
  int32_t pitch = lv_font_get_line_height(font) + space;
  int32_t lines = (size.y + space) / pitch;
  if (lines < 1) lines = 1;
  if (lines > maxLines) lines = maxLines;
  int32_t tall = lines * pitch - space;
  int32_t top = inset + (height - 2 * inset - tall) / 2;
  if (top < 0) top = 0;
  int32_t bottom = height - tall - top;
  lv_obj_set_style_pad_top(label, top, LV_PART_MAIN);
  lv_obj_set_style_pad_bottom(label, bottom < 0 ? 0 : bottom, LV_PART_MAIN);
}
`

export const CUSTOM_DISPLAY_LVGL_CHART_CPP = `// Chart: one reading per interval, newest on the right.
static bool _cdChartSample(CustomDisplayWidgetRuntime &runtime, float value, float minimum, float maximum, uint32_t intervalMs) {
  uint32_t now = millis();
  if (runtime.lastColor != UINT32_MAX && (uint32_t)(now - runtime.lastColor) < intervalMs) return false;
  runtime.lastColor = now;
  int32_t point = isfinite(value) && maximum > minimum ? _cdScaled(value, minimum, maximum) : LV_CHART_POINT_NONE;
  lv_chart_set_next_value(runtime.object, lv_chart_get_series_next(runtime.object, NULL), point);
  return true;
}
`

/**
 * A Spectrum's bars, emitted only into a sketch that binds one: the 32-bin
 * spectrum folded into its bars by the integer loop `displaySpectrumHeights`
 * mirrors, redrawn at most every refresh interval. `lastColor` holds the time
 * of the last redraw, as a Chart's does.
 */
export const CUSTOM_DISPLAY_LVGL_SPECTRUM_CPP = `// Spectrum: 32 analysis bins as bars, at most every CD_SPECTRUM_REFRESH_MS.
#define CD_SPECTRUM_REFRESH_MS ${DISPLAY_SPECTRUM_REFRESH_MS}u
static bool _cdSpectrumSample(CustomDisplayWidgetRuntime &runtime, const float *spectrum, int32_t bars) {
  uint32_t now = millis();
  if (runtime.lastColor != UINT32_MAX && (uint32_t)(now - runtime.lastColor) < CD_SPECTRUM_REFRESH_MS) return false;
  runtime.lastColor = now;
  lv_chart_series_t *series = lv_chart_get_series_next(runtime.object, NULL);
  for (int32_t bar = 0; bar < bars; bar++) {
    int32_t lo = (bar * 32) / bars, next = ((bar + 1) * 32) / bars, hi = next > lo ? next : lo + 1;
    float sum = 0.0f;
    for (int32_t bin = lo; bin < hi; bin++) sum += isfinite(spectrum[bin]) ? spectrum[bin] : 0.0f;
    lv_chart_set_series_value_by_id(runtime.object, series, (uint32_t)bar, _cdScaled(sum / (float)(hi - lo), 0.0f, 1.0f));
  }
  lv_chart_refresh(runtime.object);
  return true;
}
`

/**
 * One monotonic LVGL clock and one bounded service gate per sketch.
 *
 * LVGL reads Arduino's millisecond clock directly. There is deliberately no
 * lv_tick_inc() in loop(): incrementing by a constant once per LED frame makes
 * animations run faster on a short strip and slower on a long one. Unsigned
 * subtraction keeps the handler cadence correct across millis() rollover.
 */
export const CUSTOM_DISPLAY_LVGL_TIMING_CPP = `// ── LVGL wall-clock service ─────────────────────────────────────────────────
#define CD_HANDLER_MIN_MS ${CUSTOM_DISPLAY_LVGL_HANDLER_MIN_MS}u
static uint32_t _cdLastHandlerMs = 0;

static uint32_t _cdMonotonicMillis() { return (uint32_t)millis(); }

static void _cdBeginTiming() {
  lv_tick_set_cb(_cdMonotonicMillis);
  _cdLastHandlerMs = _cdMonotonicMillis();
}

static void _cdServiceLvgl() {
  uint32_t now = _cdMonotonicMillis();
  if ((uint32_t)(now - _cdLastHandlerMs) < CD_HANDLER_MIN_MS) return;
  _cdLastHandlerMs = now;
  lv_timer_handler();
}
`

/** Starts LVGL, before any LVGL object is created. Where lv_conf.h takes the
 * pool from heap, a missing block would fault inside LVGL's allocator, so the
 * sketch stops first with a reason on the console. It prints through the ROM
 * because `Serial` would link the UART driver (~10 KB of flash) into every
 * sketch that has no other use for it. */
export function customDisplayLvglInitCpp(): string[] {
  return [
    '#if defined(FLS_LVGL_POOL_FROM_HEAP)',
    '  if (heap_caps_get_largest_free_block(MALLOC_CAP_INTERNAL | MALLOC_CAP_8BIT) < LV_MEM_SIZE) {',
    '    esp_rom_printf("Custom screen: no free block of internal RAM for LVGL; stopped.\\n");',
    '    for (;;) delay(1000);',
    '  }',
    '#endif',
    '  lv_init();',
  ]
}

export function customDisplayLvglTimingSetupCpp(): string {
  return '  _cdBeginTiming();'
}

export function customDisplayLvglTimingLoopCpp(): string {
  return '  _cdServiceLvgl();'
}

/** Per-display globals. Widget ids and labels are never identifiers: only the
 * codegen-owned display stem and stable array indices occur in declarations. */
/**
 * The widgets this screen emits, in the order that *is* the runtime array.
 *
 * Only placed widgets draw, and the index into this list is the widget's
 * runtime slot — and also the `widgetIndex` its baked asset was registered
 * under in `customDisplayResources.ts`. Both modules count the placed list, so
 * every walk here has to come through this one accessor: a walk over
 * `document.widgets` would number the slots differently and the screen would
 * quietly draw one widget's icon on another.
 */
function emittedWidgets(emit: CustomDisplayLvglEmit): PlacedDisplayWidget[] {
  return placedWidgets(emit.document)
}

export function customDisplayLvglGlobalCpp(emit: CustomDisplayLvglEmit): string {
  const id = safeId(emit.id)
  const count = Math.max(1, emittedWidgets(emit).length)
  const screens = displayScreens(emit.document)
  const keyboard = customDisplayNeedsKeyboard(emit.document)
  return [
    `// FLS-LVGL-FONTS:${customDisplayFontSizes(emit.document).join(',')}`,
    // The LVGL modules beyond the always-on set, switched on by the helper.
    ...(keyboard ? ['// FLS-LVGL-WIDGETS:keyboard'] : []),
    ...(customDisplayNeedsWidget(emit.document, 'Chart') || customDisplayNeedsWidget(emit.document, 'Spectrum')
      ? ['// FLS-LVGL-WIDGETS:chart']
      : []),
    ...screens.map((_, index) => `static lv_obj_t *${screenObject(emit, index)} = nullptr;`),
    ...(keyboard ? [`static lv_obj_t *${keyboardObject(emit)} = nullptr;`] : []),
    // Indexed by the Screen input, so declared only where it is wired.
    ...(screenInputWired(emit)
      ? [
        `static lv_obj_t *_cdScreens_${id}[${screens.length}] = {};`,
        `static int32_t _cdScreenLast_${id} = INT32_MIN;`,
      ]
      : []),
    `static CustomDisplayWidgetRuntime _cd_${id}[${count}] = {};`,
    ...sharedStylesUsed(emit, widgetSetupLines(emit)).map((style) => `static lv_style_t ${sharedStyleName(emit, style)};`),
  ].join('\n')
}

function widgetSetupLines(emit: CustomDisplayLvglEmit): string[] {
  return emittedWidgets(emit).flatMap((widget, index) => setupWidgetLines(emit, widget, index))
}

/** Deterministic object creation and styling in document order. */
export function customDisplayLvglSetupCpp(emit: CustomDisplayLvglEmit): string[] {
  const id = safeId(emit.id)
  const theme = resolveDisplayThemeTokens(emit.document.theme)
  const background = theme.background.kind === 'solid'
    ? theme.background.color
    : theme.background.kind === 'gradient'
      ? theme.background.startColor
      : theme.background.fallbackColor
  const backgroundIndex = emit.assets ? customDisplayAssetIndex(emit.document, { kind: 'background' }) : null
  const screens = displayScreens(emit.document)
  const lines: string[] = []
  // Every screen exists before any widget, so a Go to screen button can name
  // one drawn after it. Each carries the design's own background.
  screens.forEach((_, screenIndex) => {
    const screen = screenObject(emit, screenIndex)
    lines.push(
      `  ${screen} = lv_obj_create(nullptr);`,
      `  lv_obj_remove_flag(${screen}, LV_OBJ_FLAG_SCROLLABLE);`,
      `  lv_obj_set_style_pad_all(${screen}, 0, LV_PART_MAIN);`,
      `  lv_obj_set_style_border_width(${screen}, 0, LV_PART_MAIN);`,
      `  lv_obj_set_style_bg_color(${screen}, lv_color_hex(${colorHex(background)}), LV_PART_MAIN);`,
      `  lv_obj_set_style_bg_opa(${screen}, LV_OPA_COVER, LV_PART_MAIN);`,
    )
    if (theme.background.kind === 'gradient') {
      lines.push(`  lv_obj_set_style_bg_grad_color(${screen}, lv_color_hex(${colorHex(theme.background.endColor)}), LV_PART_MAIN);`)
      lines.push(`  lv_obj_set_style_bg_grad_dir(${screen}, ${theme.background.direction === 'vertical' ? 'LV_GRAD_DIR_VER' : 'LV_GRAD_DIR_HOR'}, LV_PART_MAIN);`)
    }
    if (backgroundIndex !== null) {
      const image = `_cdBackground_${id}${screenIndex === 0 ? '' : `_${screenIndex}`}`
      lines.push(`  lv_obj_t *${image} = lv_image_create(${screen});`)
      lines.push(`  lv_image_set_src(${image}, &${customDisplayAssetSymbol(customDisplayAssetStem(emit), backgroundIndex)});`)
      lines.push(`  lv_obj_set_pos(${image}, 0, 0);`)
      lines.push(`  lv_obj_set_size(${image}, ${emit.document.designSize.width}, ${emit.document.designSize.height});`)
    }
  })
  if (screenInputWired(emit)) {
    screens.forEach((_, screenIndex) => lines.push(`  _cdScreens_${id}[${screenIndex}] = ${screenObject(emit, screenIndex)};`))
  }
  // Before the fields, which name it in their callbacks.
  if (customDisplayNeedsKeyboard(emit.document)) lines.push(...keyboardLines(emit))
  const widgets = widgetSetupLines(emit)
  lines.push(...sharedStyleInitLines(emit, sharedStylesUsed(emit, widgets)), ...widgets)
  lines.push(`  lv_screen_load(_cdScreen_${id});`)
  return lines
}

function passiveUpdateLines(emit: CustomDisplayLvglEmit, widget: PlacedDisplayWidget, index: number): string[] {
  const expr = binding(emit, widget.id, 'value')
  if (!expr) return []
  const rt = runtime(emit, index)
  switch (widget.type) {
    case 'Text': {
      // Wrapped text the graph changes takes a new number of lines, so its
      // lines are centred again each time it changes.
      const fit = labelFitArguments(widget, emit.document.theme, displayWidgetContentBounds(widget, displayWidgetTextTokens(widget, emit.document.theme).fontSize))
      return [fit ? `  if (_cdSetText(${rt}, ${expr})) _cdFitText(${rt}.object, ${fit});` : `  _cdSetText(${rt}, ${expr});`]
    }
    case 'Marquee':
      return [`  _cdSetMarquee(${rt}, ${expr}, ${displayMarqueeSpeed(widget)});`]
    case 'Numeric Readout': {
      const format = normalizeNumberFormat(widget.properties)
      return [
        `  _dsFormatNumber(${rt}.nextText, (double)(${expr}), ${format.decimals}, ${format.padWidth}, `
          + `${format.showSign ? 'true' : 'false'}, ${format.maxIntegerDigits}, ${cppPanelStringLiteral(format.prefix)}, ${cppPanelStringLiteral(format.suffix)});`,
        `  _cdSetText(${rt}, ${rt}.nextText);`,
      ]
    }
    case 'Timecode':
      return [
        `  _cdFormatTime(${rt}.nextText, (float)(${expr}), ${boolProperty(widget, 'showHours', false) ? 'true' : 'false'});`,
        `  _cdSetText(${rt}, ${rt}.nextText);`,
      ]
    case 'Progress':
    case 'Value Meter': {
      const min = numberProperty(widget, 'min', 0)
      const max = numberProperty(widget, 'max', 1)
      const zones = widget.type === 'Value Meter' ? displayMeterZones(widget) : { low: null, high: null }
      if (zones.low === null && zones.high === null) {
        return [`  _cdSetInteger(${rt}, _cdScaled((float)(${expr}), ${floatLiteral(min)}, ${floatLiteral(max)}));`]
      }
      // A meter with a warning zone fills in the theme's warning colour while
      // its reading is in one (`displayMeterWarning`). `lastColor` holds which
      // fill it has, so the style changes only when the zone does.
      const theme = resolveDisplayThemeTokens(emit.document.theme)
      const tests = [
        zones.low === null ? null : `_cdReading < ${floatLiteral(zones.low)}`,
        zones.high === null ? null : `_cdReading > ${floatLiteral(zones.high)}`,
      ].filter((test): test is string => test !== null).join(' || ')
      return [
        `  {`,
        `    float _cdReading = (float)(${expr});`,
        `    _cdSetInteger(${rt}, _cdScaled(_cdReading, ${floatLiteral(min)}, ${floatLiteral(max)}));`,
        `    uint32_t _cdWarn = isfinite(_cdReading) && (${tests}) ? 1u : 0u;`,
        `    if (${rt}.lastColor != _cdWarn) {`,
        `      ${rt}.lastColor = _cdWarn;`,
        `      lv_obj_set_style_bg_color(${rt}.object, lv_color_hex(_cdWarn ? ${colorHex(emit.document.theme.warningColor)} : ${colorHex(theme.states.default.indicatorColor)}), LV_PART_INDICATOR);`,
        `    }`,
        `  }`,
      ]
    }
    case 'Status Indicator':
      return [`  _cdSetStatus(${rt}, (bool)(${expr}), ${statusArguments(emit, widget)});`]
    case 'Colour Swatch':
      return [`  _cdSetColor(${rt}, (uint32_t)(${expr}), ${displaySwatchCaptionFlags(widget)});`]
    case 'Arc Gauge': {
      const min = numberProperty(widget, 'min', 0)
      const max = numberProperty(widget, 'max', 1)
      const lines = [`  _cdSetInteger(${rt}, _cdScaled((float)(${expr}), ${floatLiteral(min)}, ${floatLiteral(max)}));`]
      if (boolProperty(widget, 'showValue', true)) {
        const format = normalizeNumberFormat(widget.properties)
        lines.push(
          `  _dsFormatNumber(${rt}.nextText, (double)(${expr}), ${format.decimals}, ${format.padWidth}, `
            + `${format.showSign ? 'true' : 'false'}, ${format.maxIntegerDigits}, ${cppPanelStringLiteral(format.prefix)}, ${cppPanelStringLiteral(format.suffix)});`,
          `  _cdSetChildText(${rt}, 0, ${rt}.nextText);`,
        )
      }
      return lines
    }
    case 'Chart': {
      const min = numberProperty(widget, 'min', 0)
      const max = numberProperty(widget, 'max', 1)
      return [`  _cdChartSample(${rt}, (float)(${expr}), ${floatLiteral(min)}, ${floatLiteral(max)}, ${displayChartIntervalMs(widget)}u);`]
    }
    case 'Spectrum':
      // The bound expression is the sketch's 32-bin spectrum array.
      return [`  _cdSpectrumSample(${rt}, ${expr}, ${displaySpectrumBars(widget)});`]
    case 'Pattern Browser': {
      // The control-graph resolver supplies the running pattern's name, and
      // where the build knows them its place and the collection's size. Shown
      // under the name as the preview shows it ("2 of 5"); none, "No patterns".
      const index = binding(emit, widget.id, 'patternIndex')
      const count = binding(emit, widget.id, 'patternCount')
      if (!boolProperty(widget, 'showOrdinal', true) || !index || !count) return [`  _cdSetText(${rt}, ${expr});`]
      return [
        `  {`,
        `    long _cdCount = lroundf((float)(${count}));`,
        `    long _cdIndex = _cdCount > 0 ? lroundf((float)(${index})) : 0;`,
        `    snprintf(${rt}.nextText, CD_TEXT_BYTES, "%.${PATTERN_BROWSER_NAME_BYTES}s\\n%ld of %ld", _cdCount > 0 ? (const char *)(${expr}) : ${cppPanelStringLiteral(DISPLAY_PATTERN_BROWSER_EMPTY)}, _cdIndex, _cdCount);`,
        `    _cdSetText(${rt}, ${rt}.nextText);`,
        `  }`,
      ]
    }
    default:
      return []
  }
}

function synchronizedUpdateLines(emit: CustomDisplayLvglEmit, widget: DisplayWidget, index: number): string[] {
  const expr = binding(emit, widget.id, 'set')
  if (!expr) return []
  const rt = runtime(emit, index)
  const live = bindingLive(emit, widget.id, 'set')
  const when = live ? `if (_cdSyncTakes(${rt}, ${live}))` : `if (!_cdSyncHeld(${rt}))`
  if (widget.type === 'Toggle') return [`  ${when} _cdSetChecked(${rt}, (bool)(${expr}));`]
  if (widget.type === 'Slider' || widget.type === 'Dial') {
    // A log control holds a position, so a reading becomes one on its way in.
    const { min, max } = displayControlRange(widget)
    const reading = logScaleControl(widget)
      ? `_rsLogPosition((float)(${expr}), ${floatLiteral(min)}, ${floatLiteral(max)})`
      : `(float)(${expr})`
    return [
      `  ${when} {`,
      `    ${rt}.floatValue = constrain(${reading}, ${rt}.minimum, ${rt}.maximum);`,
      `    _cdSetInteger(${rt}, _cdScaled(${rt}.floatValue, ${rt}.minimum, ${rt}.maximum));`,
      `  }`,
    ]
  }
  // The binding is the packed colour a Colour Swatch also stores.
  if (widget.type === 'Colour Picker') return [`  ${when} _cdSetHue(${rt}, _cdColorHue((uint32_t)(${expr})));`]
  if (widget.type === 'Text Entry') return [`  ${when} _cdSetEntry(${rt}, ${expr});`]
  if (widget.type === 'Choice Strip' || widget.type === 'Step Control') {
    const setter = widget.type === 'Choice Strip' ? '_cdSetChoice' : '_cdSetStep'
    return [`  ${when} ${setter}(${rt}, (float)(${expr}));`]
  }
  return []
}

/** Role-based, change-only input updates. This is intentionally independent
 * of LVGL's timer handler; the generator decides where graph publication ends
 * and the later scheduling slice decides when LVGL flushes it. */
export function customDisplayLvglLoopCpp(emit: CustomDisplayLvglEmit): string[] {
  const lines: string[] = [...screenInputLines(emit)]
  emittedWidgets(emit).forEach((widget, index) => {
    lines.push(...passiveUpdateLines(emit, widget, index))
    lines.push(...synchronizedUpdateLines(emit, widget, index))
  })
  return lines
}

/** Whether the Screen input is wired and has more than one screen to choose. */
function screenInputWired(emit: CustomDisplayLvglEmit): boolean {
  return Boolean(emit.screenExpr) && displayScreens(emit.document).length > 1
}

/**
 * The panel's Screen input: the screen it selects, rounded and held to the
 * screens there are (`displayScreenAt`), loaded when the selection changes. A
 * value that is not a number changes nothing. The first pass loads whatever
 * the input selects, so the graph decides the screen a build starts on.
 */
function screenInputLines(emit: CustomDisplayLvglEmit): string[] {
  if (!screenInputWired(emit)) return []
  const id = safeId(emit.id)
  const count = displayScreens(emit.document).length
  return [
    `  { // ${id} screen`,
    `    float _cdScreenValue = (float)(${emit.screenExpr});`,
    `    if (isfinite(_cdScreenValue)) {`,
    `      int32_t _cdScreenIndex = constrain((int32_t)lroundf(_cdScreenValue), 0, ${count - 1});`,
    `      if (_cdScreenIndex != _cdScreenLast_${id}) {`,
    `        _cdScreenLast_${id} = _cdScreenIndex;`,
    `        lv_screen_load(_cdScreens_${id}[_cdScreenIndex]);`,
    `      }`,
    `    }`,
    `  }`,
  ]
}

/** Graph-facing touch value for a widget output role. */
export function customDisplayLvglOutputExpression(
  emit: CustomDisplayLvglEmit,
  widgetId: string,
): string | null {
  const widgets = emittedWidgets(emit)
  const index = widgets.findIndex((widget) => widget.id === widgetId)
  if (index < 0) return null
  const widget = widgets[index]
  if (widget.type === 'Button' || widget.type === 'Toggle') return `_cdBoolOutput(${runtime(emit, index)})`
  // The confirmed text, held in the runtime's own bounded buffer.
  if (widget.type === 'Text Entry') return `_cdTextOutput(${runtime(emit, index)})`
  if (widget.type === 'Colour Picker') {
    // A CRGB, the type a colour wire carries in every generator.
    const { saturation, brightness } = displayPickerTone(widget)
    return `_cdHueColor(_cdFloatOutput(${runtime(emit, index)}), ${floatLiteral(saturation)}, ${floatLiteral(brightness)})`
  }
  // A log control's runtime holds its position; the value, on its step, is
  // made from it here, as `sliderValueFromPoint` makes it in the preview.
  if (logScaleControl(widget)) {
    const { min, max, step } = displayControlRange(widget)
    return `_rsLogValue(_cdFloatOutput(${runtime(emit, index)}), ${floatLiteral(min)}, ${floatLiteral(max)}, ${floatLiteral(step)})`
  }
  if (displayWidgetIsNumericControl(widget.type)) return `_cdFloatOutput(${runtime(emit, index)})`
  return null
}

/**
 * What an unplaced widget's output reads. A wire-first control can be wired
 * before it is put on the screen; no finger can reach it, so it rests where
 * the preview rests it. Null for a widget that is placed, or not in the design.
 */
export function customDisplayLvglRestExpression(
  emit: CustomDisplayLvglEmit,
  widgetId: string,
): string | null {
  const widget = emit.document.widgets.find((entry) => entry.id === widgetId)
  if (!widget || isPlacedWidget(widget)) return null
  const seeded = emit.initialValues?.[widgetId]
  if (widget.type === 'Button') return 'false'
  if (widget.type === 'Toggle') return seeded === true ? 'true' : 'false'
  if (widget.type === 'Text Entry') return cppPanelStringLiteral(displayString(displayTextEntryStart(widget)))
  if (widget.type === 'Colour Picker') {
    const { saturation, brightness } = displayPickerTone(widget)
    return `_cdHueColor(${floatLiteral(displayPickerStartHue(widget))}, ${floatLiteral(saturation)}, ${floatLiteral(brightness)})`
  }
  if (!displayWidgetIsNumericControl(widget.type)) return null
  return floatLiteral(Number(displayControlRestValue(widget, seeded)))
}

/**
 * How many times a finger has flipped this Toggle, as a C++ expression.
 *
 * The widget's own output follows its Set input once released, so it cannot
 * say whether a change was a press or the player reporting back. The count
 * moves only on a real tap. Null for anything that is not an emitted Toggle.
 */
export function customDisplayLvglTapExpression(
  emit: CustomDisplayLvglEmit,
  widgetId: string,
): string | null {
  const widgets = emittedWidgets(emit)
  const index = widgets.findIndex((widget) => widget.id === widgetId)
  const type = widgets[index]?.type
  if (index < 0 || !type || (type !== 'Toggle' && !displayWidgetIsNumericControl(type))) return null
  return `${runtime(emit, index)}.taps`
}
