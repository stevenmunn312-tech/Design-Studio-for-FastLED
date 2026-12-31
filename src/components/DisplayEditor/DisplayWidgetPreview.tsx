import { useLayoutEffect, useRef, useState, type CSSProperties, type ReactElement, type ReactNode } from 'react'
import type { DisplayTheme, DisplayWidget } from '../../state/displays/displayDocument'
import {
  DISPLAY_DIAL_KNOB_PAD_PX,
  DISPLAY_MARQUEE_DEFAULT_SPEED,
  DISPLAY_PICKER_HUE_MAX,
  DISPLAY_PICKER_MARKER_PX,
  displayChoiceOptions,
  displayControlRange,
  displayControlStartValue,
  displayGaugeGeometry,
  displayMarqueeSpeed,
  displayPickerStartHue,
  displayPickerStops,
  displayChartPoints,
  displayChartUnit,
  displaySpectrumBars,
  displaySpectrumHeights,
  displayTextEntryStart,
  displayStepDecimals,
  displayStepKeyWidth,
  displayWidgetBodyFallback,
  displayWidgetCaptionLayout,
  displayWidgetContentBounds,
  displayWidgetHasScale,
  displayToggleLabels,
  displayMeterWarning,
  displayPatternOrdinal,
  displaySwatchCaption,
  displaySwatchInk,
  DISPLAY_PATTERN_BROWSER_EMPTY,
  type DisplayPreviewRenderer,
  type DisplayWidgetState,
} from '../../state/displays/displayRegistry'
import { rangePosition } from '../../state/rangeScale'
import { displayAsset, displayAssetUrl } from '../../state/displays/displayAssets'
import { displayWidgetTextTokens, resolveDisplayThemeTokens } from '../../state/displays/displayTheme'
import { displayPanelText, formatNumberText, normalizeNumberFormat } from '../../state/displays/displayText'
import { hexToRgb, rgbToHex } from '../../state/palettes/customPalette'
import { isPatternSelect } from '../../state/patterns/patternSelection'
import styles from './DisplayWidgetPreview.module.css'

/**
 * LVGL's circular label scroll, as the preview draws it.
 *
 * LVGL 9.5's `LV_LABEL_DEF_SCROLL_SPEED` is `lv_anim_speed_clamped(40, 300,
 * 10000)`: 40 px/s, but one loop never takes less than 0.3 s or more than
 * 10 s, so text over 400 px travels faster. The loop's gap is three spaces
 * (`LV_LABEL_WAIT_CHAR_COUNT`). Text that fits does not move, on either.
 */
const SCROLL_MIN_MS = 300
const SCROLL_MAX_MS = 10000
const SCROLL_GAP = '   '

function ScrollingText({ text, className, style }: { text: string; className: string; style: CSSProperties }) {
  const outer = useRef<HTMLSpanElement>(null)
  const inner = useRef<HTMLSpanElement>(null)
  const [overflows, setOverflows] = useState(false)

  // Layout widths, not rendered ones: the surface is scaled with a transform,
  // and the speed is in the panel's own pixels.
  useLayoutEffect(() => {
    const box = outer.current
    const first = inner.current?.firstElementChild as HTMLElement | null
    if (!box || !first) return
    const measure = () => setOverflows(first.offsetWidth > box.clientWidth + 0.5)
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(measure)
    observer.observe(box)
    return () => observer.disconnect()
  }, [text])

  useLayoutEffect(() => {
    const track = inner.current
    const first = track?.firstElementChild as HTMLElement | null
    if (!overflows || !track || !first) return
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return
    const distance = first.offsetWidth
    // Transform only, never a filter: an endless animation on a filtered
    // layer is what kept GPU memory climbing until the tab died.
    const animation = track.animate?.(
      [{ transform: 'translateX(0)' }, { transform: `translateX(${-distance}px)` }],
      {
        duration: Math.min(SCROLL_MAX_MS, Math.max(SCROLL_MIN_MS, (distance / DISPLAY_MARQUEE_DEFAULT_SPEED) * 1000)),
        iterations: Infinity,
        easing: 'linear',
      },
    )
    return () => animation?.cancel()
  }, [overflows, text])

  return (
    <span ref={outer} className={className} style={{ ...style, textOverflow: 'clip' }}>
      <span ref={inner} className={styles.scrollTrack}>
        <span>{text}{overflows ? SCROLL_GAP : ''}</span>
        {overflows && <span aria-hidden="true">{text}{SCROLL_GAP}</span>}
      </span>
    </span>
  )
}

/**
 * A Marquee, as `_cdSetMarquee` moves it on the glass: the text starts at the
 * left edge, travels left at `speed` panel pixels per second until it has
 * gone, then enters again from the right. New text keeps the place the old
 * had reached, or starts again from the right when it is too short to be
 * there.
 */
function MarqueeText({ text, speed, className, style }: { text: string; speed: number; className: string; style: CSSProperties }) {
  const outer = useRef<HTMLSpanElement>(null)
  const inner = useRef<HTMLSpanElement>(null)
  const [width, setWidth] = useState(0)
  // How far the text has travelled from the right edge; null until it moves,
  // which is the text standing at the left edge.
  const travelled = useRef<number | null>(null)

  // Layout widths, not rendered ones: the surface is scaled with a transform,
  // and the speed is in the panel's own pixels.
  useLayoutEffect(() => {
    const box = outer.current
    if (!box) return
    const measure = () => setWidth(box.clientWidth)
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(measure)
    observer.observe(box)
    return () => observer.disconnect()
  }, [])

  useLayoutEffect(() => {
    const line = inner.current
    if (!line || width <= 0) return
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return
    const from = width
    const to = -line.offsetWidth
    const distance = from - to
    const at = travelled.current ?? from
    // Transform only, never a filter: an endless animation on a filtered
    // layer is what kept GPU memory climbing until the tab died.
    const animation = line.animate?.(
      [{ transform: `translateX(${from}px)` }, { transform: `translateX(${to}px)` }],
      { duration: (distance / speed) * 1000, iterations: Infinity, easing: 'linear' },
    )
    if (!animation) return
    animation.currentTime = at > 0 && at < distance ? (at / speed) * 1000 : 0
    return () => {
      const time = Number(animation.currentTime ?? 0)
      travelled.current = ((time / 1000) * speed) % distance
      animation.cancel()
    }
  }, [text, speed, width])

  return (
    <span ref={outer} className={`${className} ${styles.marquee}`} style={{ ...style, textOverflow: 'clip' }}>
      <span ref={inner} className={styles.scrollTrack}>{text}</span>
    </span>
  )
}

export interface DisplayWidgetPreviewProps {
  widget: DisplayWidget
  renderer: DisplayPreviewRenderer
  theme: DisplayTheme
  state: DisplayWidgetState
  value?: unknown
  /** A phone page: the phone's own font, any character, and dots where words do not fit. */
  phone?: boolean
}

function numberProperty(widget: DisplayWidget, key: string, fallback: number): number {
  const value = widget.properties[key]
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback
}

function stringProperty(widget: DisplayWidget, key: string, fallback = ''): string {
  const value = widget.properties[key]
  return typeof value === 'string' ? value : fallback
}

function boolProperty(widget: DisplayWidget, key: string, fallback = false): boolean {
  const value = widget.properties[key]
  return typeof value === 'boolean' ? value : fallback
}

function numericValue(value: unknown, fallback = 0.62): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback
}

function normalized(widget: DisplayWidget, value: unknown): number {
  // A Slider or Dial draws its knob where its own travel puts the value, so
  // a log one sits where a finger would have to be to set it.
  if (displayWidgetHasScale(widget.type)) {
    const { min, max, scale } = displayControlRange(widget)
    if (scale === 'log') return rangePosition(numericValue(value), min, max, scale)
  }
  const min = numberProperty(widget, 'min', 0)
  const max = numberProperty(widget, 'max', 1)
  return Math.max(0, Math.min(1, (numericValue(value) - min) / Math.max(Number.EPSILON, max - min)))
}

function colorValue(value: unknown): string {
  if (typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value)) return value
  if (value && typeof value === 'object') {
    const color = value as { r?: unknown; g?: unknown; b?: unknown }
    if ([color.r, color.g, color.b].every((channel) => typeof channel === 'number')) {
      return rgbToHex(color as { r: number; g: number; b: number })
    }
  }
  return '#36c8ff'
}

function timecode(seconds: number, showHours: boolean): string {
  const whole = Math.max(0, Math.floor(seconds))
  const hours = Math.floor(whole / 3600)
  const minutes = Math.floor((whole % 3600) / 60)
  const rest = whole % 60
  return showHours || hours > 0
    ? `${hours}:${String(minutes).padStart(2, '0')}:${String(rest).padStart(2, '0')}`
    : `${minutes}:${String(rest).padStart(2, '0')}`
}

/**
 * The optional icon a Button or Toggle carries, honouring its `presentation`.
 *
 * Themed player-control art is drawn as it comes rather than tinted: a set is
 * chosen for its own colours, unlike the semantic glyphs an Image/Icon masks to
 * one tint. An icon-only control with no asset chosen still shows its text —
 * a blank key and a broken one look identical on a panel.
 */
function controlIcon(widget: DisplayWidget): { icon: ReactElement | null; showText: boolean } {
  const presentation = stringProperty(widget, 'presentation', 'text')
  if (presentation === 'text') return { icon: null, showText: true }
  const asset = displayAsset(stringProperty(widget, 'assetId'))
  if (!asset) return { icon: null, showText: true }
  return {
    icon: <img className={styles.controlIcon} src={displayAssetUrl(asset)} alt="" aria-hidden="true" />,
    showText: presentation !== 'icon',
  }
}

/**
 * The ring of a Dial or an Arc Gauge, drawn in the content box's own pixels
 * from the geometry the LVGL arc is sized by: 270 degrees from 135, clockwise,
 * gap at the bottom. A Dial adds the knob at the end of its fill.
 */
function ArcRing({ widget, theme, captionSize, amount, knob = false, children }: {
  widget: DisplayWidget
  theme: DisplayTheme
  captionSize: number
  /** How far along the arc the reading is, 0 to 1. */
  amount: number
  knob?: boolean
  children?: ReactNode
}) {
  const content = widget.bounds
    ? displayWidgetContentBounds({ ...widget, bounds: widget.bounds }, captionSize)
    : { width: 64, height: 64 }
  const { size, stroke } = displayGaugeGeometry(content.width, content.height, resolveDisplayThemeTokens(theme).borderWidth)
  const centre = size / 2
  const radius = Math.max(0.5, (size - stroke) / 2)
  const arc = (sweep: number) => ({
    cx: centre, cy: centre, r: radius, fill: 'none', strokeWidth: stroke,
    pathLength: 360, strokeDasharray: `${sweep} 360`,
    transform: `rotate(135 ${centre} ${centre})`,
  })
  return (
    <span className={styles.gauge}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} overflow="visible" aria-hidden="true">
        <circle {...arc(270)} className={styles.gaugeTrack} />
        {amount > 0 && <circle {...arc(270 * amount)} className={styles.gaugeFill} />}
        {knob && (
          <circle
            cx={centre + radius}
            cy={centre}
            r={stroke / 2 + DISPLAY_DIAL_KNOB_PAD_PX}
            className={styles.dialKnob}
            transform={`rotate(${135 + 270 * amount} ${centre} ${centre})`}
          />
        )}
      </svg>
      {children}
    </span>
  )
}

export default function DisplayWidgetPreview({ widget, renderer, theme, state, value, phone = false }: DisplayWidgetPreviewProps) {
  // Only the panel font lacks characters.
  const glass = phone ? (words: string) => words : displayPanelText
  // Words set straight into a key. On a phone they take a box of their own to
  // be cut in; not a span, which a Toggle draws its switch with.
  const face = (words: string): ReactNode => (phone ? <bdi className={styles.ellipsis}>{words}</bdi> : glass(words))
  const amount = normalized(widget, value)
  const fillStyle = { '--widget-fill': `${amount * 100}%` } as CSSProperties
  const typography = displayWidgetTextTokens(widget, theme)
  const textStyle = {
    '--widget-text-align': typography.align,
    // The glass has one face for every widget, so the editor draws that one.
    '--widget-text-font': phone ? 'var(--font-phone)' : 'var(--font-panel)',
    '--widget-text-size': `${typography.fontSize}px`,
    // The pitch the line budget was computed against. Left to the browser's
    // default the two disagree, and a clamp measured in rows the renderer
    // does not use is no clamp at all.
    '--widget-text-line-height': `${typography.lineHeight}px`,
    '--widget-text-lines': typography.maxLines,
  } as CSSProperties
  // A reading, once there is one, is shown as it is — an empty artist is a
  // blank row, as on the glass, not the widget's placeholder. The authored
  // text stands in only while nothing has been read at all (the designer, or
  // a field this source never publishes).
  // Authored text is drawn in the panel font's characters, as
  // `cppPanelStringLiteral` emits it. A reading reaches the glass as it is.
  const text = typeof value === 'string'
    ? value
    : glass(stringProperty(widget, 'text') || displayWidgetBodyFallback(widget))
  const active = state === 'active'
  const pressed = state === 'pressed'

  const body = (() => {
  switch (renderer) {
    case 'text':
      if (typography.overflow === 'scroll') {
        return <ScrollingText text={text} className={styles.text} style={{ ...textStyle, color: stringProperty(widget, 'color', 'inherit') }} />
      }
      return <span className={`${styles.text} ${typography.wrap ? styles.wrappedText : ''}`} style={{ ...textStyle, color: stringProperty(widget, 'color', 'inherit') }}>{text}</span>
    case 'marquee':
      return <MarqueeText text={text} speed={displayMarqueeSpeed(widget)} className={styles.text} style={{ ...textStyle, color: stringProperty(widget, 'color', 'inherit') }} />
    case 'numeric': {
      // The firmware's own formatter (`_dsFormatNumber` mirrors it): its
      // rounding, its markers for no reading and overflow, its prefix limit.
      // A non-number is the designer's still example.
      const reading = typeof value === 'number' ? value : 42
      return <span className={styles.numeric} style={textStyle}>{glass(formatNumberText(reading, normalizeNumberFormat(widget.properties)))}</span>
    }
    case 'timecode':
      return <span className={styles.numeric} style={textStyle}>{timecode(numericValue(value, 83), boolProperty(widget, 'showHours'))}</span>
    case 'progress':
      return <span className={styles.track} style={fillStyle}><span className={styles.fill} /></span>
    case 'meter': {
      // In a warning zone the fill takes the theme's warning colour, as on the glass.
      const warning = displayMeterWarning(widget, value)
      return (
        <span className={`${styles.track} ${stringProperty(widget, 'orientation') === 'vertical' ? styles.vertical : ''}`} style={fillStyle}>
          <span className={styles.fill} style={warning ? { background: theme.warningColor } : undefined} />
        </span>
      )
    }
    case 'status':
      return <span className={`${styles.status} ${active ? styles.active : ''}`} style={textStyle}><span />{glass(active ? stringProperty(widget, 'onLabel', 'ON') : stringProperty(widget, 'offLabel', 'OFF'))}</span>
    case 'swatch': {
      // The caption `_cdSetColor` prints, in the ink it picks.
      const color = colorValue(value)
      const rgb = hexToRgb(color)
      return (
        <span className={styles.swatch} style={{ ...textStyle, background: color, color: displaySwatchInk(rgb) }}>
          {displaySwatchCaption(widget, rgb)}
        </span>
      )
    }
    case 'pattern-browser': {
      const selection = isPatternSelect(value) ? value : null
      const index = selection ? selection.activeIndex : -1
      const name = selection && index >= 0
        ? selection.names[index] || selection.ids[index] || 'Unnamed pattern'
        : DISPLAY_PATTERN_BROWSER_EMPTY
      const ordinal = selection && index >= 0 ? displayPatternOrdinal(index + 1, selection.count) : displayPatternOrdinal(0, 0)
      // One label in one size on the glass: the name, and under it its place.
      return (
        <span className={styles.pattern} style={textStyle}>
          <span>{glass(name)}</span>
          {boolProperty(widget, 'showOrdinal', true) && <span>{ordinal}</span>}
        </span>
      )
    }
    case 'image': {
      const asset = displayAsset(stringProperty(widget, 'assetId'))
      if (!asset) return <span className={styles.image}>Choose asset</span>
      // A tintable glyph is an alpha mask, so a tint paints through it rather
      // than recolouring the pack's own strokes — the same thing the firmware
      // baker does with an 8-bit mask and one colour.
      if (asset.tintable && boolProperty(widget, 'tint')) {
        const mask = `url("${displayAssetUrl(asset)}")`
        return (
          <span
            className={styles.imageAsset}
            role="img"
            aria-label={asset.label}
            style={{
              maskImage: mask,
              WebkitMaskImage: mask,
              background: stringProperty(widget, 'tintColor', '#f4f7ff'),
            }}
          />
        )
      }
      return <img className={styles.imageAsset} src={displayAssetUrl(asset)} alt={asset.label} />
    }
    case 'button': {
      const { icon, showText } = controlIcon(widget)
      return (
        <span className={`${styles.button} ${pressed ? styles.pressed : ''} ${icon && !showText ? styles.iconOnly : ''}`}>
          {icon}{showText ? face(stringProperty(widget, 'text') || displayWidgetBodyFallback(widget)) : null}
        </span>
      )
    }
    case 'toggle': {
      const { icon, showText } = controlIcon(widget)
      // The word for the state it is in, as `_cdToggleLabel` shows it on the glass.
      const labels = displayToggleLabels(widget)
      return (
        <span className={`${styles.toggle} ${active ? styles.active : ''} ${icon && !showText ? styles.iconOnly : ''}`} style={textStyle}>
          <span />{icon}
          {showText ? face(active ? labels.on : labels.off) : null}
        </span>
      )
    }
    case 'slider':
      return <span className={styles.slider} style={fillStyle}><span className={styles.fill} /><span className={styles.thumb} /></span>
    case 'dial':
      return <ArcRing widget={widget} theme={theme} captionSize={typography.fontSize} amount={amount} knob />
    case 'choice': {
      // The chosen option wears the theme's active state, as its LVGL button
      // does when checked.
      const selected = Math.round(numericValue(value, displayControlStartValue(widget) ?? 0))
      const chosen = resolveDisplayThemeTokens(theme).states.active
      return (
        <span className={styles.choice}>
          {displayChoiceOptions(widget).map((option, index) => (
            <span
              key={index}
              className={styles.choiceOption}
              data-selected={index === selected || undefined}
              style={index === selected
                ? { background: chosen.surfaceColor, color: chosen.textColor }
                : undefined}
            >
              {face(option)}
            </span>
          ))}
        </span>
      )
    }
    case 'stepper': {
      const current = numericValue(value, displayControlStartValue(widget) ?? displayControlRange(widget).min)
      // Keys laid out in the pixels the emitter uses, as a share of the width
      // so they scale with the canvas.
      const content = widget.bounds
        ? displayWidgetContentBounds({ ...widget, bounds: widget.bounds }, typography.fontSize)
        : null
      const key = content ? `${(displayStepKeyWidth(content.width, content.height) / content.width) * 100}%` : '33%'
      return (
        <span className={styles.stepper} style={{ '--step-key': key } as CSSProperties}>
          <span className={styles.stepKey}>-</span>
          <span className={styles.stepValue}>{current.toFixed(displayStepDecimals(widget))}</span>
          <span className={styles.stepKey}>+</span>
        </span>
      )
    }
    case 'colour-picker': {
      // Seven stops, 60 degrees apart: the six two-stop segments the LVGL
      // strip is built from, so both show the same colour under a finger.
      const stops = displayPickerStops(widget)
        .map((stop, index) => `${rgbToHex(stop)} ${((index / 6) * 100).toFixed(4)}%`)
        .join(', ')
      const hue = numericValue(value, displayPickerStartHue(widget))
      const at = Math.max(0, Math.min(1, hue / DISPLAY_PICKER_HUE_MAX))
      return (
        <span
          className={styles.picker}
          style={{
            background: `linear-gradient(to right, ${stops})`,
            '--picker-at': `${at * 100}%`,
            '--picker-marker': `${DISPLAY_PICKER_MARKER_PX}px`,
          } as CSSProperties}
        >
          <span className={styles.pickerMarker} />
        </span>
      )
    }
    case 'gauge': {
      // The same resting reading `normalized` fills the arc from.
      const reading = numericValue(value)
      return (
        <ArcRing widget={widget} theme={theme} captionSize={typography.fontSize} amount={amount}>
          {boolProperty(widget, 'showValue', true) && (
            <span className={styles.gaugeValue} style={textStyle}>
              {glass(formatNumberText(reading, normalizeNumberFormat(widget.properties)))}
            </span>
          )}
        </ArcRing>
      )
    }
    // Its frame is the widget box itself; its children draw over it as
    // widgets of their own.
    case 'container':
      return null
    case 'chart': {
      // The readings so far, oldest at the left of a full-width window; in
      // the designer, where nothing has been read, a still example.
      const points = displayChartPoints(widget)
      const min = numberProperty(widget, 'min', 0)
      const max = numberProperty(widget, 'max', 1)
      const readings: (number | null)[] = Array.isArray(value)
        ? (value as unknown[]).map((entry) => displayChartUnit(entry, min, max))
        : Array.from({ length: points }, (_, index) => 0.5 + 0.35 * Math.sin(index / 3))
      const offset = points - readings.length
      const bar = stringProperty(widget, 'style', 'line') === 'bar'
      const segments: string[] = []
      let run: string[] = []
      readings.forEach((unit, index) => {
        if (unit === null) {
          if (run.length) segments.push(run.join(' '))
          run = []
          return
        }
        run.push(`${offset + index},${(1 - unit).toFixed(4)}`)
      })
      if (run.length) segments.push(run.join(' '))
      return (
        <svg className={styles.chart} viewBox={`0 0 ${Math.max(1, points - (bar ? 0 : 1))} 1`} preserveAspectRatio="none" aria-hidden="true">
          {bar
            ? readings.map((unit, index) => unit === null ? null : (
              <rect key={index} x={offset + index + 0.1} y={1 - unit} width={0.8} height={unit} className={styles.chartFill} />
            ))
            : segments.map((line, index) => <polyline key={index} points={line} className={styles.chartLine} vectorEffect="non-scaling-stroke" />)}
        </svg>
      )
    }
    case 'spectrum': {
      const bars = displaySpectrumBars(widget)
      const audio = value && typeof value === 'object' && !Array.isArray(value)
        ? value as { detectorSpectrum?: number[]; spectrum?: number[] }
        : null
      const heights = audio
        ? displaySpectrumHeights(audio.detectorSpectrum ?? audio.spectrum ?? [], bars)
        : Array.from({ length: bars }, (_, index) => 0.85 * (1 - index / bars) + 0.1)
      return (
        <svg className={styles.chart} viewBox={`0 0 ${bars} 1`} preserveAspectRatio="none" aria-hidden="true">
          {heights.map((height, index) => (
            <rect key={index} x={index + 0.1} y={1 - height} width={0.8} height={height} className={styles.chartFill} />
          ))}
        </svg>
      )
    }
    case 'text-entry': {
      // The confirmed text, or its starting text before anything is read;
      // the hint only while it holds nothing, as the textarea shows it.
      const entry = glass(typeof value === 'string' ? value : displayTextEntryStart(widget))
      return (
        <span className={styles.entry} style={textStyle}>
          {entry || <span className={styles.entryHint}>{glass(stringProperty(widget, 'placeholder'))}</span>}
        </span>
      )
    }
  }
  })()

  // Laid out in the pixels displayRegistry resolved, not in ems: the caption
  // takes the same strip out of the widget here as it does on the glass.
  const caption = displayWidgetCaptionLayout(widget, typography.fontSize, widget.bounds?.height)
  if (!caption) return body
  return (
    <span
      className={styles.labeled}
      style={{ '--widget-caption-gap': `${caption.gap}px` } as CSSProperties}
    >
      <span
        className={styles.caption}
        style={{
          height: caption.height,
          fontSize: caption.fontSize,
          lineHeight: `${caption.height}px`,
        }}
      >
        {glass(caption.text)}
      </span>
      {body}
    </span>
  )
}
