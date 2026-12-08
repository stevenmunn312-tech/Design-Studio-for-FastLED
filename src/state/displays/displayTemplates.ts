import type {
  DisplayBounds,
  DisplayDocument,
  DisplayWidget,
  DisplayWidgetProperty,
  DisplayWidgetType,
  PlacedDisplayWidget,
} from './displayDocument'
import { displayWidgetScreenId } from './displayDocument'
import { constrainDisplayWidgetBounds, displayWidgetRoom, nextDisplayWidgetId } from './displayEditor'
import { defaultDisplayWidgetProperties, displayWidgetBoundField } from './displayRegistry'
import { displayControlAssetId, type DisplayControlIconName } from './displayAssets'
import { displaySourceFields } from './displaySourceFields'
import type { DisplaySignalKind } from './displaySignal'
import { TEMPLATE_CONTROL_ROLES, controlRoleTargetsSource } from './templateControlPlan'

export type DisplayTemplateId =
  | 'clock'
  | 'power-monitor'
  | 'now-playing'
  | 'minimal-transport'
  | 'pattern-deck'
  | 'show-status'
  | 'led-performance'
  | 'audio-reactor'
  | 'diagnostics'
  | 'dmx-monitor'

export interface DisplayTemplateWidget {
  type: DisplayWidgetType
  label: string
  bounds: DisplayBounds
  properties?: Readonly<Record<string, DisplayWidgetProperty>>
}

export interface DisplayTemplate {
  id: DisplayTemplateId
  label: string
  description: string
  widgets: readonly DisplayTemplateWidget[]
  /** The physical custom panel is portrait. Keep a deliberate portrait
   * composition rather than clamping a landscape layout into collisions. */
  portraitWidgets: readonly DisplayTemplateWidget[]
  /**
   * A composition for a square panel, where the portrait one will not fit.
   *
   * Both catalogued ST7789 modules are 240x240 at every one of their four
   * rotations, so square is not an exotic size — it is what a Screen Design
   * created on a 1.3-inch module is born as. It takes the *portrait*
   * composition by default rather than the landscape one, because portrait is
   * already authored 240 wide and so needs no horizontal clamping; only the
   * eighty rows it does not have are the problem. A template declares this
   * only when its portrait layout runs past the bottom of a square panel,
   * which is why three of the eight have none: copying a layout that already
   * fits would be a second copy to keep in step for no gain.
   */
  squareWidgets?: readonly DisplayTemplateWidget[]
  /**
   * A composition for a small glass: either side under 200 pixels.
   *
   * Authored inside a 128-pixel square and centred on the glass, so one
   * composition serves a 128x160 panel at every rotation and a 128x128 one.
   * It holds the template's readings and none of its controls: three touch
   * targets are wider than the glass, and no catalogued small panel has a
   * touch layer. A template that is all controls declares none and is not
   * offered there.
   */
  smallWidgets?: readonly DisplayTemplateWidget[]
  /**
   * A composition for a glass narrower than the small one: either side under
   * 128 pixels, such as the 0.96-inch 80x160 ST7735.
   *
   * Authored inside an 80-pixel square and centred, so one composition serves
   * the panel at every rotation, like `smallWidgets`. A reading needs 32 rows
   * and a meter 16, so it holds the two or three readings that say most, at
   * sizes the firmware's font draws inside an 80-pixel row.
   */
  narrowWidgets?: readonly DisplayTemplateWidget[]
  /**
   * A composition for a round glass, authored for the circle inscribed in a
   * 240-pixel square. Every box is inside that circle less `ROUND_GLASS_EDGE`,
   * so a row is only as wide as the circle is at its height. It may leave out
   * a widget the circle has no row for.
   */
  roundWidgets?: readonly DisplayTemplateWidget[]
}

/** The glass a template is placed on. */
export interface DisplayTemplateGlass {
  width: number
  height: number
  /** The panel shows the circle inscribed in its square of pixels. */
  round?: boolean
}

/**
 * Which templates the source wired into a panel can actually fill.
 *
 * Derived from the bindings a template already carries, never from a second
 * list of source kinds per template: a template is mapped to a source when
 * every field it binds is a field that source publishes, so adding a binding
 * re-files the template on its own and no template can claim a source that
 * cannot feed it. Now Playing names six player fields and is offered on a
 * player; Pattern Deck names the pattern and is offered on both a player and a
 * slideshow, because both carry a selection; Clock names the time and is offered
 * on an RTC.
 *
 * A template that binds nothing is judged by its controls instead: it suits a
 * source when one of its role-stamped controls has a destination there, the
 * same table Connect wires with. So LED Performance, whose Brightness and
 * Blackout command an LED output, is offered first on a panel wired from one.
 *
 * It promotes, never excludes — the same stance pattern author tags take. A
 * template matching nothing here (Audio Reactor, Diagnostics, DMX Monitor)
 * reads every value off the graph and is correct on any panel, so hiding it
 * behind a source it does not need would remove the layouts a screen with no
 * source at all is built from.
 */
export function templateSourceFields(template: DisplayTemplate): string[] {
  return [...new Set(template.widgets
    .map((widget) => displayWidgetBoundField({ type: widget.type, properties: widget.properties ?? {} }))
    .filter((field): field is string => field !== null))]
}

export function templateMatchesSource(template: DisplayTemplate, kind: DisplaySignalKind): boolean {
  const fields = templateSourceFields(template)
  if (fields.length === 0) {
    return template.widgets.some((widget) => {
      const role = TEMPLATE_CONTROL_ROLES[widget.label]
      return role !== undefined && controlRoleTargetsSource(role, kind)
    })
  }
  const offered = new Set(displaySourceFields(kind).map((field) => field.id))
  return fields.every((field) => offered.has(field))
}

export function displayTemplatesForSource(
  kind: DisplaySignalKind | null | undefined,
  /** The glass the design is drawn for; every template when not given. */
  glass?: DisplayTemplateGlass,
): {
  mapped: readonly DisplayTemplate[]
  other: readonly DisplayTemplate[]
} {
  // The source promotes; the glass excludes. A template with no composition
  // for this glass would land as a pile of clamped boxes, so it is not offered.
  const offered = glass
    ? DISPLAY_TEMPLATES.filter((template) => templateComposition(template, glass.width, glass.height, glass.round))
    : DISPLAY_TEMPLATES
  const mapped = kind ? offered.filter((template) => templateMatchesSource(template, kind)) : []
  return { mapped, other: offered.filter((template) => !mapped.includes(template)) }
}

/** Templates are authored against the reference screen; a smaller document
 * clamps them through the same constraint every hand-placed widget uses. */
export const DISPLAY_TEMPLATE_REFERENCE_SIZE = { width: 320, height: 240 } as const

/*
 * Templates remain ordinary widgets, but the transport actions are ordinary
 * enough to arrive with the currently chosen button art. A label is only the
 * presentation name here — port identity still comes from the widget id.
 */
const TEMPLATE_CONTROL_ICONS: Readonly<Record<string, DisplayControlIconName>> = {
  Previous: 'previous',
  Play: 'play-pause',
  Next: 'next',
  Blackout: 'led-toggle',
  Shuffle: 'shuffle',
  'Auto advance': 'auto-advance',
  Freeze: 'freeze',
}

/**
 * The reading a template's widget takes from the panel's own source.
 *
 * A Now Playing screen wired to a Music Player used to be five cables drawn
 * from the node already plugged into the panel beside it, so these arrive bound
 * and the template mints no socket for them. A panel with nothing wired (or a
 * build that cannot answer the field) leaves the widget showing its own text,
 * the same blank a fixed Now Playing layout leaves, and validation says which
 * reading is missing.
 *
 * Keyed by label like `TEMPLATE_CONTROL_ICONS` above, and for the same reason:
 * the label is the template's own presentation name and port identity still
 * comes from the widget id. Keying it here rather than repeating a `source`
 * property in every size variant is also what stops a portrait layout binding
 * a field its landscape twin leaves on a wire — `displayTemplateGolden.test.ts`
 * holds the variants in step.
 */
const TEMPLATE_WIDGET_SOURCES: Readonly<Record<string, string>> = {
  Volts: 'volts',
  Amps: 'amps',
  Watts: 'watts',
  Time: 'time',
  Date: 'date',
  'Clock set': 'valid',
  Title: 'title',
  Track: 'title',
  Artist: 'artist',
  Elapsed: 'elapsed',
  Remaining: 'remaining',
  Duration: 'duration',
  Position: 'progress',
  Play: 'playing',
  Volume: 'volume',
}

const widget = (
  type: DisplayWidgetType,
  label: string,
  bounds: readonly [number, number, number, number],
  properties?: Readonly<Record<string, DisplayWidgetProperty>>,
): DisplayTemplateWidget => {
  const source = TEMPLATE_WIDGET_SOURCES[label]
  // What this control is *for*, stamped on the widget rather than looked up
  // from its label later. A label is the template's presentation name and the
  // user may rename it; the role has to survive that, the same way a widget's
  // port identity survives it. See state/templateControlRouting.ts.
  const controlRole = TEMPLATE_CONTROL_ROLES[label]
  return {
    type,
    label,
    bounds: { x: bounds[0], y: bounds[1], width: bounds[2], height: bounds[3] },
    // An explicit property wins, so a template that wants a wire can say so.
    properties: (source || controlRole)
      ? { ...(source ? { source } : {}), ...(controlRole ? { controlRole } : {}), ...properties }
      : properties,
  }
}

/**
 * Starting layouts made of ordinary widgets. A template mints the same visible
 * ports its widgets would mint one at a time and carries no private runtime
 * behaviour, so a placed template is indistinguishable from a hand-built screen
 * once it is on the canvas. None of them uses Image/Icon: that widget cannot be
 * valid until the asset registry exists, and a template must not arrive holding
 * a validation error.
 */
export const DISPLAY_TEMPLATES: readonly DisplayTemplate[] = [
  {
    /*
     * The one template a normal sketch can fill on its own.
     *
     * A clock is the only source ordinary firmware answers for — its Music
     * Player renders as a black fill and a Pattern Slideshow builds the show
     * controller instead — so this is the template that works on a bare panel
     * with an RTC beside it and nothing else in the graph.
     */
    id: 'clock',
    label: 'Clock',
    description: 'The time and date from the RTC wired into the panel, and whether it has been set.',
    widgets: [
      widget('Text', 'Time', [16, 56, 288, 64], { fontSize: 48, align: 'center' }),
      widget('Text', 'Date', [16, 136, 288, 32], { fontSize: 24, align: 'center' }),
      widget('Status Indicator', 'Clock set', [112, 184, 96, 40], { offLabel: 'NOT SET', onLabel: 'SET' }),
    ],
    portraitWidgets: [
      widget('Text', 'Time', [8, 96, 224, 64], { fontSize: 48, align: 'center' }),
      widget('Text', 'Date', [8, 176, 224, 32], { fontSize: 24, align: 'center' }),
      widget('Status Indicator', 'Clock set', [72, 232, 96, 40], { offLabel: 'NOT SET', onLabel: 'SET' }),
    ],
    squareWidgets: [
      widget('Text', 'Time', [8, 48, 224, 64], { fontSize: 48, align: 'center' }),
      widget('Text', 'Date', [8, 128, 224, 32], { fontSize: 24, align: 'center' }),
      widget('Status Indicator', 'Clock set', [72, 176, 96, 40], { offLabel: 'NOT SET', onLabel: 'SET' }),
    ],
    smallWidgets: [
      widget('Text', 'Time', [8, 16, 112, 40], { fontSize: 24, align: 'center' }),
      widget('Text', 'Date', [8, 64, 112, 24], { fontSize: 16, align: 'center' }),
      widget('Status Indicator', 'Clock set', [24, 96, 80, 24], { offLabel: 'NOT SET', onLabel: 'SET' }),
    ],
    narrowWidgets: [
      widget('Text', 'Time', [0, 0, 80, 32], { fontSize: 16, align: 'center' }),
      widget('Text', 'Date', [0, 32, 80, 24], { fontSize: 12, align: 'center' }),
      widget('Status Indicator', 'Clock set', [0, 56, 80, 24], { offLabel: 'NOT SET', onLabel: 'SET' }),
    ],
    roundWidgets: [
      widget('Text', 'Time', [24, 64, 192, 64], { fontSize: 48, align: 'center' }),
      widget('Text', 'Date', [32, 136, 176, 32], { fontSize: 24, align: 'center' }),
      widget('Status Indicator', 'Clock set', [72, 176, 96, 32], { offLabel: 'NOT SET', onLabel: 'SET' }),
    ],
  },
  {
    id: 'power-monitor',
    label: 'Power Monitor',
    description: 'Live volts, amps and watts from the Power Monitor wired into the panel, with labelled readouts and two decimal places.',
    widgets: [
      widget('Numeric Readout', 'Volts', [16, 16, 288, 64], { showLabel: true, decimals: 2, suffix: ' V', min: 0, max: 1000000 }),
      widget('Numeric Readout', 'Amps', [16, 88, 288, 64], { showLabel: true, decimals: 2, suffix: ' A', min: 0, max: 1000000 }),
      widget('Numeric Readout', 'Watts', [16, 160, 288, 64], { showLabel: true, decimals: 2, suffix: ' W', min: 0, max: 1000000 }),
    ],
    portraitWidgets: [
      widget('Numeric Readout', 'Volts', [16, 24, 208, 80], { showLabel: true, decimals: 2, suffix: ' V', min: 0, max: 1000000 }),
      widget('Numeric Readout', 'Amps', [16, 120, 208, 80], { showLabel: true, decimals: 2, suffix: ' A', min: 0, max: 1000000 }),
      widget('Numeric Readout', 'Watts', [16, 216, 208, 80], { showLabel: true, decimals: 2, suffix: ' W', min: 0, max: 1000000 }),
    ],
    squareWidgets: [
      widget('Numeric Readout', 'Volts', [16, 16, 208, 64], { showLabel: true, decimals: 2, suffix: ' V', min: 0, max: 1000000 }),
      widget('Numeric Readout', 'Amps', [16, 88, 208, 64], { showLabel: true, decimals: 2, suffix: ' A', min: 0, max: 1000000 }),
      widget('Numeric Readout', 'Watts', [16, 160, 208, 64], { showLabel: true, decimals: 2, suffix: ' W', min: 0, max: 1000000 }),
    ],
    // No caption here: a 32-row readout has room for the number and its unit.
    smallWidgets: [
      widget('Numeric Readout', 'Volts', [8, 8, 112, 32], { decimals: 2, suffix: ' V', min: 0, max: 1000000 }),
      widget('Numeric Readout', 'Amps', [8, 48, 112, 32], { decimals: 2, suffix: ' A', min: 0, max: 1000000 }),
      widget('Numeric Readout', 'Watts', [8, 88, 112, 32], { decimals: 2, suffix: ' W', min: 0, max: 1000000 }),
    ],
    // Amps and watts, which an LED budget is read in; the supply's volts barely
    // move. One decimal place, so a three-digit reading still fits the row.
    narrowWidgets: [
      widget('Numeric Readout', 'Amps', [0, 8, 80, 32], { decimals: 1, suffix: ' A', min: 0, max: 1000000 }),
      widget('Numeric Readout', 'Watts', [0, 40, 80, 32], { decimals: 1, suffix: ' W', min: 0, max: 1000000 }),
    ],
    roundWidgets: [
      widget('Numeric Readout', 'Volts', [40, 40, 160, 48], { showLabel: true, decimals: 2, suffix: ' V', min: 0, max: 1000000 }),
      widget('Numeric Readout', 'Amps', [16, 96, 208, 48], { showLabel: true, decimals: 2, suffix: ' A', min: 0, max: 1000000 }),
      widget('Numeric Readout', 'Watts', [40, 152, 160, 48], { showLabel: true, decimals: 2, suffix: ' W', min: 0, max: 1000000 }),
    ],
  },
  {
    id: 'now-playing',
    label: 'Now Playing',
    description: 'A scrolling title, the artist, elapsed time against the track length, progress, and transport controls.',
    widgets: [
      widget('Text', 'Title', [16, 8, 288, 32], { text: 'Title', fontSize: 24, scroll: true }),
      widget('Text', 'Artist', [16, 48, 288, 24], { text: 'Artist' }),
      widget('Timecode', 'Elapsed', [16, 80, 80, 32]),
      widget('Timecode', 'Duration', [224, 80, 80, 32]),
      widget('Progress', 'Position', [16, 128, 288, 16]),
      widget('Button', 'Previous', [32, 160, 64, 64], { text: 'Prev' }),
      widget('Toggle', 'Play', [128, 160, 64, 64], { offLabel: 'Play', onLabel: 'Pause' }),
      widget('Button', 'Next', [224, 160, 64, 64], { text: 'Next' }),
    ],
    portraitWidgets: [
      widget('Text', 'Title', [16, 8, 208, 32], { text: 'Title', fontSize: 24, scroll: true }),
      widget('Text', 'Artist', [16, 48, 208, 24], { text: 'Artist' }),
      widget('Timecode', 'Elapsed', [16, 80, 80, 32]),
      widget('Timecode', 'Duration', [144, 80, 80, 32]),
      widget('Progress', 'Position', [16, 128, 208, 16]),
      widget('Button', 'Previous', [8, 160, 64, 64], { text: 'Prev' }),
      widget('Toggle', 'Play', [88, 160, 64, 64], { offLabel: 'Play', onLabel: 'Pause' }),
      widget('Button', 'Next', [168, 160, 64, 64], { text: 'Next' }),
    ],
    // The readings only: three touch targets are wider than this glass.
    smallWidgets: [
      widget('Text', 'Title', [8, 8, 112, 24], { text: 'Title', scroll: true }),
      widget('Text', 'Artist', [8, 32, 112, 24], { text: 'Artist' }),
      widget('Timecode', 'Elapsed', [32, 56, 64, 32]),
      widget('Progress', 'Position', [8, 96, 112, 16]),
    ],
    // What is playing and how far through it: the position stands for the times.
    narrowWidgets: [
      widget('Text', 'Title', [0, 8, 80, 24], { text: 'Title', scroll: true }),
      widget('Text', 'Artist', [0, 32, 80, 24], { text: 'Artist' }),
      widget('Progress', 'Position', [8, 64, 64, 16]),
    ],
    roundWidgets: [
      widget('Text', 'Title', [48, 32, 144, 32], { text: 'Title', fontSize: 24, scroll: true }),
      widget('Text', 'Artist', [24, 64, 192, 24], { text: 'Artist', align: 'center' }),
      widget('Timecode', 'Elapsed', [16, 88, 80, 32]),
      widget('Timecode', 'Duration', [144, 88, 80, 32]),
      widget('Progress', 'Position', [16, 128, 208, 16]),
      widget('Button', 'Previous', [40, 152, 48, 48], { text: 'Prev' }),
      widget('Toggle', 'Play', [96, 152, 48, 48], { offLabel: 'Play', onLabel: 'Pause' }),
      widget('Button', 'Next', [152, 152, 48, 48], { text: 'Next' }),
    ],
  },
  {
    id: 'minimal-transport',
    label: 'Minimal Transport',
    description: 'Three oversized transport targets and one volume control.',
    widgets: [
      widget('Text', 'Track', [16, 16, 288, 32], { text: 'Track', align: 'center', fontSize: 24 }),
      widget('Button', 'Previous', [16, 64, 80, 80], { text: 'Prev' }),
      widget('Toggle', 'Play', [120, 64, 80, 80], { offLabel: 'Play', onLabel: 'Pause' }),
      widget('Button', 'Next', [224, 64, 80, 80], { text: 'Next' }),
      widget('Slider', 'Volume', [16, 176, 288, 48]),
    ],
    portraitWidgets: [
      widget('Text', 'Track', [16, 16, 208, 32], { text: 'Track', align: 'center', fontSize: 24 }),
      widget('Button', 'Previous', [16, 72, 64, 64], { text: 'Prev' }),
      widget('Toggle', 'Play', [88, 72, 64, 64], { offLabel: 'Play', onLabel: 'Pause' }),
      widget('Button', 'Next', [160, 72, 64, 64], { text: 'Next' }),
      widget('Slider', 'Volume', [16, 168, 208, 48]),
    ],
    roundWidgets: [
      widget('Text', 'Track', [40, 40, 160, 32], { text: 'Track', align: 'center', fontSize: 24 }),
      widget('Button', 'Previous', [16, 80, 64, 64], { text: 'Prev' }),
      widget('Toggle', 'Play', [88, 80, 64, 64], { offLabel: 'Play', onLabel: 'Pause' }),
      widget('Button', 'Next', [160, 80, 64, 64], { text: 'Next' }),
      widget('Slider', 'Volume', [40, 152, 160, 48]),
    ],
  },
  {
    id: 'pattern-deck',
    label: 'Pattern Deck',
    description: 'Pattern stepping with shuffle and automatic advance.',
    widgets: [
      widget('Pattern Browser', 'Collection', [16, 8, 288, 88]),
      widget('Button', 'Previous', [80, 104, 64, 64], { text: 'Prev' }),
      widget('Button', 'Next', [176, 104, 64, 64], { text: 'Next' }),
      widget('Toggle', 'Shuffle', [80, 176, 64, 64], { offLabel: 'In order', onLabel: 'Shuffle' }),
      widget('Toggle', 'Auto advance', [176, 176, 64, 64], { offLabel: 'Hold', onLabel: 'Advance' }),
    ],
    portraitWidgets: [
      widget('Pattern Browser', 'Collection', [16, 8, 208, 72]),
      widget('Button', 'Previous', [48, 88, 64, 64], { text: 'Prev' }),
      widget('Button', 'Next', [128, 88, 64, 64], { text: 'Next' }),
      widget('Toggle', 'Shuffle', [48, 176, 64, 64], { offLabel: 'In order', onLabel: 'Shuffle' }),
      widget('Toggle', 'Auto advance', [128, 176, 64, 64], { offLabel: 'Hold', onLabel: 'Advance' }),
    ],
    roundWidgets: [
      widget('Pattern Browser', 'Collection', [48, 32, 144, 72]),
      widget('Button', 'Previous', [64, 112, 48, 48], { text: 'Prev' }),
      widget('Button', 'Next', [128, 112, 48, 48], { text: 'Next' }),
      widget('Toggle', 'Shuffle', [64, 168, 48, 48], { offLabel: 'In order', onLabel: 'Shuffle' }),
      widget('Toggle', 'Auto advance', [128, 168, 48, 48], { offLabel: 'Hold', onLabel: 'Advance' }),
    ],
  },
  {
    /*
     * The screen the fixed `Show Status` TFT layout gave up.
     *
     * That layout drew section, tempo, beat, output state and brightness from
     * ports nothing could feed: `PatternSlideshow` has no tempo or section
     * concept, and the two output readings belong to the LED output. Wiring
     * arbitrary graph readings onto a panel is this node's job, not a fixed
     * layout's, so the rows moved here rather than surviving as five fields a
     * template build reported unresolved.
     *
     * Two of them come back as *controls* rather than readouts. Blackout and
     * Brightness were touch regions on the old layout, and a Toggle and a
     * Slider are synchronized widgets — they report the graph's value and
     * command it from the same wire, which is what that touch region did.
     */
    id: 'show-status',
    label: 'Show Status',
    description: 'Pattern, section, tempo and beat beside the blackout and brightness a show panel used to carry.',
    widgets: [
      widget('Pattern Browser', 'Collection', [16, 8, 288, 80]),
      widget('Text', 'Section', [16, 96, 288, 24]),
      widget('Numeric Readout', 'Tempo', [16, 128, 136, 32], { decimals: 0, suffix: ' BPM', min: 0, max: 300 }),
      widget('Status Indicator', 'Beat', [168, 128, 136, 32], { offLabel: 'STEADY', onLabel: 'BEAT' }),
      widget('Slider', 'Brightness', [16, 168, 208, 48], { initial: 1 }),
      widget('Toggle', 'Blackout', [240, 168, 64, 64], { offLabel: 'Lit', onLabel: 'Blackout' }),
    ],
    portraitWidgets: [
      widget('Pattern Browser', 'Collection', [16, 8, 208, 80]),
      widget('Text', 'Section', [16, 96, 208, 24]),
      widget('Numeric Readout', 'Tempo', [16, 128, 96, 32], { decimals: 0, suffix: ' BPM', min: 0, max: 300 }),
      widget('Status Indicator', 'Beat', [128, 128, 96, 32], { offLabel: 'STEADY', onLabel: 'BEAT' }),
      widget('Slider', 'Brightness', [16, 176, 208, 48], { initial: 1 }),
      widget('Toggle', 'Blackout', [88, 240, 64, 64], { offLabel: 'Lit', onLabel: 'Blackout' }),
    ],
    squareWidgets: [
      widget('Pattern Browser', 'Collection', [16, 8, 208, 72]),
      widget('Text', 'Section', [16, 88, 208, 24]),
      widget('Numeric Readout', 'Tempo', [16, 120, 96, 32], { decimals: 0, suffix: ' BPM', min: 0, max: 300 }),
      widget('Status Indicator', 'Beat', [128, 120, 96, 32], { offLabel: 'STEADY', onLabel: 'BEAT' }),
      // Brightness gives up the width Blackout needs beside it, rather than
      // Blackout dropping to a row of its own there is no room for.
      widget('Slider', 'Brightness', [16, 160, 128, 48], { initial: 1 }),
      // 48 rather than the 64 the taller panels give it, so the two controls
      // sharing this row end on the same line — still the touch minimum.
      widget('Toggle', 'Blackout', [160, 160, 64, 48], { offLabel: 'Lit', onLabel: 'Blackout' }),
    ],
    roundWidgets: [
      widget('Pattern Browser', 'Collection', [64, 24, 112, 72]),
      widget('Text', 'Section', [24, 96, 192, 24], { align: 'center' }),
      widget('Numeric Readout', 'Tempo', [16, 120, 96, 32], { decimals: 0, suffix: ' BPM', min: 0, max: 300 }),
      widget('Status Indicator', 'Beat', [128, 120, 96, 32], { offLabel: 'STEADY', onLabel: 'BEAT' }),
      // The row sits as low as the circle is still wide enough for both.
      widget('Slider', 'Brightness', [40, 152, 104, 48], { initial: 1 }),
      widget('Toggle', 'Blackout', [152, 152, 48, 48], { offLabel: 'Lit', onLabel: 'Blackout' }),
    ],
  },
  {
    id: 'led-performance',
    label: 'LED Performance',
    description: 'Brightness and speed control beside blackout, freeze, and a frame-rate readout.',
    widgets: [
      widget('Text', 'Heading', [16, 8, 288, 24], { text: 'LED performance' }),
      widget('Slider', 'Brightness', [16, 40, 288, 48], { initial: 1 }),
      widget('Slider', 'Speed', [16, 96, 288, 48], { min: 0, max: 4, step: 0.05 }),
      widget('Toggle', 'Blackout', [80, 152, 48, 48], { offLabel: 'Lit', onLabel: 'Blackout' }),
      widget('Toggle', 'Freeze', [192, 152, 48, 48], { offLabel: 'Run', onLabel: 'Freeze' }),
      widget('Numeric Readout', 'Frame rate', [16, 208, 136, 32], { decimals: 0, suffix: ' fps', min: 0, max: 240 }),
      widget('Status Indicator', 'Output', [168, 208, 136, 24], { offLabel: 'IDLE', onLabel: 'LIVE' }),
    ],
    portraitWidgets: [
      widget('Text', 'Heading', [16, 8, 208, 24], { text: 'LED performance' }),
      widget('Slider', 'Brightness', [16, 48, 208, 48], { initial: 1 }),
      widget('Slider', 'Speed', [16, 112, 208, 48], { min: 0, max: 4, step: 0.05 }),
      widget('Toggle', 'Blackout', [64, 176, 48, 48], { offLabel: 'Lit', onLabel: 'Blackout' }),
      widget('Toggle', 'Freeze', [128, 176, 48, 48], { offLabel: 'Run', onLabel: 'Freeze' }),
      widget('Numeric Readout', 'Frame rate', [16, 248, 96, 32], { decimals: 0, suffix: ' fps', min: 0, max: 240 }),
      widget('Status Indicator', 'Output', [128, 248, 96, 24], { offLabel: 'IDLE', onLabel: 'LIVE' }),
    ],
    squareWidgets: [
      widget('Text', 'Heading', [16, 8, 208, 24], { text: 'LED performance' }),
      widget('Slider', 'Brightness', [16, 40, 208, 48], { initial: 1 }),
      widget('Slider', 'Speed', [16, 96, 208, 48], { min: 0, max: 4, step: 0.05 }),
      // The two toggles and the frame rate share one row here; on the taller
      // panels the readout has a row of its own below them.
      widget('Toggle', 'Blackout', [16, 152, 48, 48], { offLabel: 'Lit', onLabel: 'Blackout' }),
      widget('Toggle', 'Freeze', [72, 152, 48, 48], { offLabel: 'Run', onLabel: 'Freeze' }),
      // Centred against the two toggles beside it rather than top-aligned: it
      // is a readout sharing their row, not a third control in it.
      widget('Numeric Readout', 'Frame rate', [136, 160, 88, 32], { decimals: 0, suffix: ' fps', min: 0, max: 240 }),
      widget('Status Indicator', 'Output', [16, 208, 208, 24], { offLabel: 'IDLE', onLabel: 'LIVE' }),
    ],
    // No heading: the circle has five rows, and the controls need four.
    roundWidgets: [
      widget('Slider', 'Brightness', [48, 32, 144, 48], { initial: 1 }),
      widget('Slider', 'Speed', [16, 88, 208, 48], { min: 0, max: 4, step: 0.05 }),
      widget('Toggle', 'Blackout', [32, 144, 48, 48], { offLabel: 'Lit', onLabel: 'Blackout' }),
      widget('Toggle', 'Freeze', [88, 144, 48, 48], { offLabel: 'Run', onLabel: 'Freeze' }),
      widget('Numeric Readout', 'Frame rate', [144, 152, 64, 32], { decimals: 0, suffix: ' fps', min: 0, max: 240 }),
      widget('Status Indicator', 'Output', [80, 200, 80, 24], { offLabel: 'IDLE', onLabel: 'LIVE' }),
    ],
  },
  {
    id: 'audio-reactor',
    label: 'Audio Reactor',
    description: 'Stereo levels, beat and tempo readouts, and the two knobs that shape them.',
    widgets: [
      widget('Value Meter', 'Left level', [16, 8, 288, 24]),
      widget('Value Meter', 'Right level', [16, 40, 288, 24]),
      widget('Status Indicator', 'Beat', [16, 72, 136, 32], { offLabel: 'STEADY', onLabel: 'BEAT' }),
      widget('Numeric Readout', 'Tempo', [168, 72, 136, 32], { decimals: 1, suffix: ' BPM', min: 0, max: 300 }),
      widget('Slider', 'Sensitivity', [16, 112, 288, 48]),
      widget('Slider', 'Noise gate', [16, 168, 288, 48]),
    ],
    portraitWidgets: [
      widget('Value Meter', 'Left level', [16, 8, 208, 24]),
      widget('Value Meter', 'Right level', [16, 40, 208, 24]),
      widget('Status Indicator', 'Beat', [16, 80, 96, 32], { offLabel: 'STEADY', onLabel: 'BEAT' }),
      widget('Numeric Readout', 'Tempo', [128, 80, 96, 32], { decimals: 1, suffix: ' BPM', min: 0, max: 300 }),
      widget('Slider', 'Sensitivity', [16, 136, 208, 48]),
      widget('Slider', 'Noise gate', [16, 208, 208, 48]),
    ],
    squareWidgets: [
      widget('Value Meter', 'Left level', [16, 8, 208, 24]),
      widget('Value Meter', 'Right level', [16, 40, 208, 24]),
      widget('Status Indicator', 'Beat', [16, 72, 96, 32], { offLabel: 'STEADY', onLabel: 'BEAT' }),
      widget('Numeric Readout', 'Tempo', [128, 72, 96, 32], { decimals: 1, suffix: ' BPM', min: 0, max: 300 }),
      widget('Slider', 'Sensitivity', [16, 112, 208, 48]),
      widget('Slider', 'Noise gate', [16, 168, 208, 48]),
    ],
    // The readings only: this glass has no touch layer for the two sliders.
    smallWidgets: [
      widget('Value Meter', 'Left level', [8, 8, 112, 16]),
      widget('Value Meter', 'Right level', [8, 32, 112, 16]),
      widget('Status Indicator', 'Beat', [8, 56, 112, 24], { offLabel: 'STEADY', onLabel: 'BEAT' }),
      widget('Numeric Readout', 'Tempo', [8, 88, 112, 32], { decimals: 1, suffix: ' BPM', min: 0, max: 300 }),
    ],
    // The tempo with its unit is wider than the glass; the beat says the same at a glance.
    narrowWidgets: [
      widget('Value Meter', 'Left level', [8, 8, 64, 16]),
      widget('Value Meter', 'Right level', [8, 32, 64, 16]),
      widget('Status Indicator', 'Beat', [0, 56, 80, 24], { offLabel: 'STEADY', onLabel: 'BEAT' }),
    ],
    roundWidgets: [
      widget('Value Meter', 'Left level', [64, 24, 112, 16]),
      widget('Value Meter', 'Right level', [32, 48, 176, 16]),
      widget('Status Indicator', 'Beat', [24, 72, 88, 32], { offLabel: 'STEADY', onLabel: 'BEAT' }),
      widget('Numeric Readout', 'Tempo', [128, 72, 88, 32], { decimals: 1, suffix: ' BPM', min: 0, max: 300 }),
      widget('Slider', 'Sensitivity', [16, 112, 208, 48]),
      widget('Slider', 'Noise gate', [64, 168, 112, 48]),
    ],
  },
  {
    id: 'diagnostics',
    label: 'Diagnostics',
    description: 'A read-only board panel: memory, frame rate, uptime, link state, and load.',
    widgets: [
      widget('Numeric Readout', 'Free heap', [16, 8, 136, 32], { decimals: 0, suffix: ' kB', min: 0, max: 1000000 }),
      widget('Numeric Readout', 'Frame rate', [168, 8, 136, 32], { decimals: 0, suffix: ' fps', min: 0, max: 240 }),
      widget('Timecode', 'Uptime', [16, 48, 136, 32], { showHours: true }),
      widget('Numeric Readout', 'Frames', [168, 48, 136, 32], { decimals: 0, min: 0, max: 1000000 }),
      widget('Status Indicator', 'Link', [16, 88, 136, 32], { offLabel: 'OFFLINE', onLabel: 'ONLINE' }),
      widget('Status Indicator', 'Card', [168, 88, 136, 32], { offLabel: 'NO CARD', onLabel: 'CARD' }),
      widget('Value Meter', 'Processor load', [16, 128, 288, 24]),
      widget('Value Meter', 'Temperature', [16, 160, 288, 24]),
      widget('Text', 'Message', [16, 192, 288, 40], { text: 'Ready', maxLines: 2 }),
    ],
    portraitWidgets: [
      widget('Numeric Readout', 'Free heap', [16, 8, 96, 32], { decimals: 0, suffix: ' kB', min: 0, max: 1000000 }),
      widget('Numeric Readout', 'Frame rate', [128, 8, 96, 32], { decimals: 0, suffix: ' fps', min: 0, max: 240 }),
      widget('Timecode', 'Uptime', [16, 48, 96, 32], { showHours: true }),
      widget('Numeric Readout', 'Frames', [128, 48, 96, 32], { decimals: 0, min: 0, max: 1000000 }),
      widget('Status Indicator', 'Link', [16, 96, 96, 32], { offLabel: 'OFFLINE', onLabel: 'ONLINE' }),
      widget('Status Indicator', 'Card', [128, 96, 96, 32], { offLabel: 'NO CARD', onLabel: 'CARD' }),
      widget('Value Meter', 'Processor load', [16, 144, 208, 24]),
      widget('Value Meter', 'Temperature', [16, 176, 208, 24]),
      widget('Text', 'Message', [16, 224, 208, 40], { text: 'Ready', maxLines: 2 }),
    ],
    squareWidgets: [
      widget('Numeric Readout', 'Free heap', [16, 8, 96, 32], { decimals: 0, suffix: ' kB', min: 0, max: 1000000 }),
      widget('Numeric Readout', 'Frame rate', [128, 8, 96, 32], { decimals: 0, suffix: ' fps', min: 0, max: 240 }),
      widget('Timecode', 'Uptime', [16, 48, 96, 32], { showHours: true }),
      widget('Numeric Readout', 'Frames', [128, 48, 96, 32], { decimals: 0, min: 0, max: 1000000 }),
      widget('Status Indicator', 'Link', [16, 88, 96, 24], { offLabel: 'OFFLINE', onLabel: 'ONLINE' }),
      widget('Status Indicator', 'Card', [128, 88, 96, 24], { offLabel: 'NO CARD', onLabel: 'CARD' }),
      widget('Value Meter', 'Processor load', [16, 120, 208, 24]),
      widget('Value Meter', 'Temperature', [16, 152, 208, 24]),
      widget('Text', 'Message', [16, 184, 208, 40], { text: 'Ready', maxLines: 2 }),
    ],
    smallWidgets: [
      widget('Numeric Readout', 'Free heap', [8, 8, 112, 32], { decimals: 0, suffix: ' kB', min: 0, max: 1000000 }),
      widget('Numeric Readout', 'Frame rate', [8, 40, 112, 32], { decimals: 0, suffix: ' fps', min: 0, max: 240 }),
      widget('Timecode', 'Uptime', [8, 72, 112, 32], { showHours: true }),
      widget('Value Meter', 'Processor load', [8, 104, 112, 16]),
    ],
    narrowWidgets: [
      widget('Numeric Readout', 'Free heap', [0, 0, 80, 32], { decimals: 0, suffix: ' kB', min: 0, max: 1000000 }),
      widget('Numeric Readout', 'Frame rate', [0, 32, 80, 32], { decimals: 0, suffix: ' fps', min: 0, max: 240 }),
      widget('Value Meter', 'Processor load', [8, 64, 64, 16]),
    ],
    // The message is the first row here and the two meters the last.
    roundWidgets: [
      widget('Numeric Readout', 'Free heap', [32, 48, 80, 32], { decimals: 0, suffix: ' kB', min: 0, max: 1000000 }),
      widget('Numeric Readout', 'Frame rate', [128, 48, 80, 32], { decimals: 0, suffix: ' fps', min: 0, max: 240 }),
      widget('Timecode', 'Uptime', [16, 88, 96, 32], { showHours: true }),
      widget('Numeric Readout', 'Frames', [128, 88, 96, 32], { decimals: 0, min: 0, max: 1000000 }),
      widget('Status Indicator', 'Link', [16, 128, 96, 24], { offLabel: 'OFFLINE', onLabel: 'ONLINE' }),
      widget('Status Indicator', 'Card', [128, 128, 96, 24], { offLabel: 'NO CARD', onLabel: 'CARD' }),
      widget('Value Meter', 'Processor load', [24, 160, 192, 16]),
      widget('Value Meter', 'Temperature', [40, 184, 160, 16]),
      widget('Text', 'Message', [64, 24, 112, 24], { text: 'Ready', align: 'center', maxLines: 1 }),
    ],
  },
  {
    id: 'dmx-monitor',
    label: 'DMX Monitor',
    description: 'Universe and frame state above four monitored channel levels.',
    widgets: [
      widget('Numeric Readout', 'Universe', [16, 8, 136, 32], { decimals: 0, prefix: 'U', min: 0, max: 32768 }),
      widget('Numeric Readout', 'Frame rate', [168, 8, 136, 32], { decimals: 0, suffix: ' fps', min: 0, max: 240 }),
      widget('Status Indicator', 'Signal', [16, 48, 136, 40], { offLabel: 'NO DATA', onLabel: 'DATA' }),
      widget('Colour Swatch', 'Colour', [168, 48, 136, 40]),
      widget('Value Meter', 'Channel 1', [16, 96, 288, 24], { min: 0, max: 255, warningLow: 0, warningHigh: 204 }),
      widget('Value Meter', 'Channel 2', [16, 128, 288, 24], { min: 0, max: 255, warningLow: 0, warningHigh: 204 }),
      widget('Value Meter', 'Channel 3', [16, 160, 288, 24], { min: 0, max: 255, warningLow: 0, warningHigh: 204 }),
      widget('Value Meter', 'Channel 4', [16, 192, 288, 24], { min: 0, max: 255, warningLow: 0, warningHigh: 204 }),
    ],
    portraitWidgets: [
      widget('Numeric Readout', 'Universe', [16, 8, 96, 32], { decimals: 0, prefix: 'U', min: 0, max: 32768 }),
      widget('Numeric Readout', 'Frame rate', [128, 8, 96, 32], { decimals: 0, suffix: ' fps', min: 0, max: 240 }),
      widget('Status Indicator', 'Signal', [16, 48, 96, 40], { offLabel: 'NO DATA', onLabel: 'DATA' }),
      widget('Colour Swatch', 'Colour', [128, 48, 96, 40]),
      widget('Value Meter', 'Channel 1', [16, 112, 208, 24], { min: 0, max: 255, warningLow: 0, warningHigh: 204 }),
      widget('Value Meter', 'Channel 2', [16, 152, 208, 24], { min: 0, max: 255, warningLow: 0, warningHigh: 204 }),
      widget('Value Meter', 'Channel 3', [16, 192, 208, 24], { min: 0, max: 255, warningLow: 0, warningHigh: 204 }),
      widget('Value Meter', 'Channel 4', [16, 232, 208, 24], { min: 0, max: 255, warningLow: 0, warningHigh: 204 }),
    ],
    squareWidgets: [
      widget('Numeric Readout', 'Universe', [16, 8, 96, 32], { decimals: 0, prefix: 'U', min: 0, max: 32768 }),
      widget('Numeric Readout', 'Frame rate', [128, 8, 96, 32], { decimals: 0, suffix: ' fps', min: 0, max: 240 }),
      widget('Status Indicator', 'Signal', [16, 48, 96, 40], { offLabel: 'NO DATA', onLabel: 'DATA' }),
      widget('Colour Swatch', 'Colour', [128, 48, 96, 40]),
      widget('Value Meter', 'Channel 1', [16, 96, 208, 24], { min: 0, max: 255, warningLow: 0, warningHigh: 204 }),
      widget('Value Meter', 'Channel 2', [16, 128, 208, 24], { min: 0, max: 255, warningLow: 0, warningHigh: 204 }),
      widget('Value Meter', 'Channel 3', [16, 160, 208, 24], { min: 0, max: 255, warningLow: 0, warningHigh: 204 }),
      widget('Value Meter', 'Channel 4', [16, 192, 208, 24], { min: 0, max: 255, warningLow: 0, warningHigh: 204 }),
    ],
    roundWidgets: [
      widget('Numeric Readout', 'Universe', [48, 32, 64, 32], { decimals: 0, prefix: 'U', min: 0, max: 32768 }),
      widget('Numeric Readout', 'Frame rate', [128, 32, 64, 32], { decimals: 0, suffix: ' fps', min: 0, max: 240 }),
      widget('Status Indicator', 'Signal', [24, 72, 88, 40], { offLabel: 'NO DATA', onLabel: 'DATA' }),
      widget('Colour Swatch', 'Colour', [128, 72, 88, 40]),
      widget('Value Meter', 'Channel 1', [16, 120, 208, 16], { min: 0, max: 255, warningLow: 0, warningHigh: 204 }),
      widget('Value Meter', 'Channel 2', [16, 144, 208, 16], { min: 0, max: 255, warningLow: 0, warningHigh: 204 }),
      widget('Value Meter', 'Channel 3', [32, 168, 176, 16], { min: 0, max: 255, warningLow: 0, warningHigh: 204 }),
      widget('Value Meter', 'Channel 4', [48, 192, 144, 16], { min: 0, max: 255, warningLow: 0, warningHigh: 204 }),
    ],
  },
]

export function displayTemplate(id: DisplayTemplateId): DisplayTemplate | undefined {
  return DISPLAY_TEMPLATES.find((template) => template.id === id)
}

/**
 * The composition a canvas of this shape gets.
 *
 * One answer, read by both the placer and the orientation reflow, because the
 * two disagreeing means a screen that reflows into a layout it can never be
 * placed in. Square asks for `squareWidgets` and settles for the portrait
 * set, which is the right fallback rather than a convenient one: portrait is
 * authored 240 wide, the same as a square panel, so it lands with nothing
 * clamped horizontally. The landscape set is 320 wide and clamping it was
 * what slid every right-hand widget onto its neighbour.
 */
export function templateComposition(
  template: DisplayTemplate,
  width: number,
  height: number,
  round = false,
): readonly DisplayTemplateWidget[] | undefined {
  // Undefined is an answer: this template has no layout for this glass.
  if (round) return centredComposition(template.roundWidgets, TEMPLATE_ROUND_BOX, width, height)
  if (Math.min(width, height) < TEMPLATE_SMALL_BOX) return centredComposition(template.narrowWidgets, TEMPLATE_NARROW_BOX, width, height)
  if (isSmallTemplateGlass(width, height)) return centredComposition(template.smallWidgets, TEMPLATE_SMALL_BOX, width, height)
  if (height > width) return template.portraitWidgets
  if (height === width) return template.squareWidgets ?? template.portraitWidgets
  return template.widgets
}

/** The square a small composition is authored in. */
export const TEMPLATE_SMALL_BOX = 128
/** The square a narrow composition is authored in. */
export const TEMPLATE_NARROW_BOX = 80
/** The square whose inscribed circle a round composition is authored for. */
export const TEMPLATE_ROUND_BOX = 240
/** Clear pixels between a round composition and the bezel. */
export const ROUND_GLASS_EDGE = 6

/** The small glass a library panel presents: an ST7735 at each rotation, and a 128-pixel square. */
export const SMALL_TEMPLATE_SIZES: ReadonlyArray<{ width: number; height: number }> = [
  { width: 128, height: 160 }, { width: 160, height: 128 }, { width: 128, height: 128 },
]

/** The narrow glass of the 0.96-inch 80x160 ST7735 module, at each rotation. */
export const NARROW_TEMPLATE_SIZES: ReadonlyArray<{ width: number; height: number }> = [
  { width: 80, height: 160 }, { width: 160, height: 80 },
]

/** The same threshold the fixed layouts use for their small compositions. */
export function isSmallTemplateGlass(width: number, height: number): boolean {
  return Math.min(width, height) < 200
}

/**
 * A composition authored in a square box, centred on a glass at least that
 * large. The offset is a whole number of 8-pixel grid lines, so the placed
 * bounds are the authored ones moved and never re-snapped.
 */
function centredComposition(
  specs: readonly DisplayTemplateWidget[] | undefined,
  box: number,
  width: number,
  height: number,
): readonly DisplayTemplateWidget[] | undefined {
  if (!specs || width < box || height < box) return undefined
  const dx = Math.floor((width - box) / 16) * 8
  const dy = Math.floor((height - box) / 16) * 8
  if (dx === 0 && dy === 0) return specs
  return specs.map((spec) => ({ ...spec, bounds: { ...spec.bounds, x: spec.bounds.x + dx, y: spec.bounds.y + dy } }))
}

/**
 * Every composition a template declares, for recognising a placed one. A
 * centred composition is recognised wherever its glass put it.
 */
function templateCompositions(template: DisplayTemplate): Array<{ layout: readonly DisplayTemplateWidget[]; centred: boolean }> {
  return [
    { layout: template.widgets, centred: false },
    { layout: template.portraitWidgets, centred: false },
    ...[template.squareWidgets].flatMap((layout) => (layout ? [{ layout, centred: false }] : [])),
    ...[template.smallWidgets, template.narrowWidgets, template.roundWidgets].flatMap((layout) => (layout ? [{ layout, centred: true }] : [])),
  ]
}

/**
 * Return the authored bounds for a complete, recognised template after an
 * orientation change. A placed template is still made from ordinary widgets,
 * so it must still be possible to distinguish it from a customised screen.
 * Require its current bounds as well as its stable type-and-label sequence.
 * Moving any non-icon widget deliberately opts that screen into the ordinary
 * resize behaviour instead of discarding the edit.
 */
export function canonicalDisplayTemplateBounds(
  widgets: readonly PlacedDisplayWidget[],
  width: number,
  height: number,
  round = false,
): DisplayBounds[] | undefined {
  const template = DISPLAY_TEMPLATES.find((candidate) => (
    templateCompositions(candidate).some(({ layout, centred }) => {
      if (layout.length !== widgets.length || layout.length === 0) return false
      const dx = centred ? widgets[0].bounds.x - layout[0].bounds.x : 0
      const dy = centred ? widgets[0].bounds.y - layout[0].bounds.y : 0
      return layout.every((spec, index) => (
        spec.type === widgets[index].type
        && spec.label === widgets[index].label
        && sameDisplayBounds({ ...spec.bounds, x: spec.bounds.x + dx, y: spec.bounds.y + dy }, widgets[index].bounds)
      ))
    })
  ))
  const specs = template && templateComposition(template, width, height, round)
  // A small or round composition may hold fewer widgets than the one it is
  // resized to. The bounds are paired by position, so a different count has
  // no pairing: the screen takes the ordinary resize.
  if (!specs || specs.length !== widgets.length) return undefined
  return specs.map((spec) => ({ ...spec.bounds }))
}

function sameDisplayBounds(a: DisplayBounds, b: DisplayBounds): boolean {
  return a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height
}

/** Insert a template's widgets as ordinary widgets: fresh stable ids, the same
 * bounds constraint as a hand-placed widget, and registry defaults under the
 * template's own property overrides. */
export function applyDisplayTemplate(
  document: DisplayDocument,
  id: DisplayTemplateId,
  controlThemeId?: string,
  /** The screen of the design it is laid out on; the first when omitted. */
  screenId?: string,
  /** The design's panel is a round glass. */
  round = false,
): DisplayDocument {
  const template = displayTemplate(id)
  if (!template) return document
  const screen = displayWidgetScreenId(document, { screenId })
  const specs = templateComposition(template, document.designSize.width, document.designSize.height, round)
  // No layout for this glass: nothing is placed, and the shelf does not offer it.
  // Nor a template the design has no room for: placing part of one helps no one.
  if (!specs || specs.length > displayWidgetRoom(document)) return document
  let working = document
  for (const spec of specs) {
    const icon = TEMPLATE_CONTROL_ICONS[spec.label]
    const assetId = icon ? displayControlAssetId(controlThemeId, icon) : undefined
    const placed: DisplayWidget = {
      id: nextDisplayWidgetId(working, spec.type),
      type: spec.type,
      label: spec.label,
      bounds: constrainDisplayWidgetBounds(working, spec.type, spec.bounds),
      screenId: screen,
      properties: {
        ...defaultDisplayWidgetProperties(spec.type),
        ...spec.properties,
        ...(assetId ? { assetId, presentation: 'icon' } : {}),
      },
    }
    working = { ...working, widgets: [...working.widgets, placed] }
  }
  return working
}
