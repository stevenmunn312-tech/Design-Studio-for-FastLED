/*
 * One placed widget of a designed phone page as HTML.
 *
 * It draws what `DisplayWidgetPreview` draws on the phone canvas, from the
 * same shared geometry (caption strip, text tokens, ring, step keys), with a
 * native control where the browser has one. Each builder names the parts it
 * used, and the page carries style and script for those parts only.
 *
 * A live item is drawn as it stands with no reading. `data-l` is its place in
 * the remote's list, `data-k` how the script draws it, and `y` marks the words
 * a reading replaces. What stood there at first is what no reading shows, so
 * the script needs no words of its own for it. `rd` holds a box to its bounds.
 */

import {
  displayScreenIndex,
  displayWidgetGoTo,
  displayWidgetScreenId,
  type DisplayDocument,
  type PlacedDisplayWidget,
} from '../../displays/displayDocument'
import { displayWidgetClip } from '../../displays/displayContainerClip'
import {
  DISPLAY_DIAL_KNOB_PAD_PX,
  DISPLAY_PATTERN_BROWSER_EMPTY,
  displayChartIntervalMs,
  displayChartPoints,
  displayChoiceOptions,
  displayGaugeGeometry,
  displayMarqueeSpeed,
  displayMeterZones,
  displayPatternOrdinal,
  displaySpectrumBars,
  displayStepDecimals,
  displayStepKeyWidth,
  displaySwatchCaptionFlags,
  displayToggleLabels,
  displayWidgetBodyFallback,
  displayWidgetCaptionLayout,
  displayWidgetContentBounds,
} from '../../displays/displayRegistry'
import { displayAsset } from '../../displays/displayAssets'
import { DISPLAY_TEXT_NO_READING, normalizeNumberFormat } from '../../displays/displayText'
import { DISPLAY_WIDGET_TEXT_INSET_PX, displayWidgetTextTokens } from '../../displays/displayTheme'
import type { PhoneLiveItem } from '../../displays/phoneLive'
import { logTravelPosition, rangePosition, RANGE_TRAVEL_STEPS } from '../../rangeScale'
import {
  isWebRemoteControlType,
  webRemoteControlKind,
  webRemoteHueStops,
  webRemoteStartState,
  webRemoteStateRange,
  type WebRemoteControl,
} from '../webRemote'
import { webRemoteDialSvg } from '../webRemoteDialJs'
import { escapeHtml, num, startNumber } from '../webRemotePageText'

/** What a page may carry style or script for, noted as its widgets are drawn. */
export type PhonePagePart =
  | 'caption' | 'text' | 'wrap' | 'scroll' | 'marquee' | 'icon' | 'mask'
  | 'button' | 'goTo' | 'toggle' | 'slider' | 'vertical' | 'dial' | 'step' | 'choice' | 'colour' | 'entry'
  | 'logSlider' | 'logDial'
  | 'live' | 'reading' | 'words' | 'movingWords' | 'number' | 'timecode' | 'bar' | 'upright' | 'zones' | 'status' | 'swatch' | 'browser'
  | 'gauge' | 'chart' | 'columns' | 'spectrum'

export interface PhonePageDrawing {
  document: DisplayDocument
  controls: readonly WebRemoteControl[]
  /** The remote's live items, each at the index its reading is sent under. */
  live: readonly (PhoneLiveItem | null)[]
  parts: Set<PhonePagePart>
  /** The CSS value drawing a pack image, or null when its art is not there. */
  image: (assetId: unknown) => string | null
}

/** Pixels the transparent native thumb is wide, for a finger to land on. */
export const PHONE_THUMB_HIT_PX = 32
/** The drawn Slider knob, as the designer draws it. */
export const PHONE_SLIDER_KNOB_PX = 16

const HEX = /^#[0-9a-f]{6}$/i

interface Shell {
  tag?: 'div' | 'button'
  classes?: string
  attributes?: string
  style?: string
}

/** The widget's box at its bounds, its caption, and what is in it. */
function shell(widget: PlacedDisplayWidget, page: PhonePageDrawing, inner: string, options: Shell = {}): string {
  const { tag = 'div', classes = '', attributes = '', style = '' } = options
  const { x, y, width, height } = widget.bounds
  const clip = displayWidgetClip(page.document, widget)
  const caption = displayWidgetCaptionLayout(
    widget, displayWidgetTextTokens(widget, page.document.theme).fontSize, height)
  if (caption) page.parts.add('caption')
  return `<${tag} class="w${classes ? ` ${classes}` : ''}${caption ? ' l' : ''}"${attributes}`
    + ` style="left:${num(x)}px;top:${num(y)}px;width:${num(width)}px;height:${num(height)}px`
    + (clip ? `;clip-path:inset(${num(clip.top)}px ${num(clip.right)}px ${num(clip.bottom)}px ${num(clip.left)}px)` : '')
    + `${style}">`
    + (caption
      ? `<span class="t" style="height:${caption.height}px;font-size:${caption.fontSize}px;line-height:${caption.height}px">${escapeHtml(caption.text)}</span>`
      : '')
    + `${inner}</${tag}>`
}

/** The attributes that tie a widget to its reading, or none for one the remote does not list. */
function readingOf(widget: PlacedDisplayWidget, page: PhonePageDrawing, kind: string): string {
  const index = page.live.findIndex((item) => item?.widgetId === widget.id && item.type === widget.type)
  if (index < 0) return ''
  page.parts.add('live')
  return ` data-l="${index}" data-k="${kind}"`
}

/** Words from the graph read in their own direction, as authored ones in a `bdi` do. */
const LIVE_WORDS = ' dir="auto"'

const words = (text: string, classes = 'e') => `<bdi class="${classes}">${escapeHtml(text)}</bdi>`

/** A Button's or Toggle's icon, drawn as it comes, and whether its words show. */
function keyFace(widget: PlacedDisplayWidget, page: PhonePageDrawing): { icon: string; showText: boolean } {
  const { presentation = 'text', assetId } = widget.properties
  const image = presentation === 'text' ? null : page.image(assetId)
  // A key whose art is missing shows its words: a blank key looks broken.
  if (!image) return { icon: '', showText: true }
  page.parts.add('icon')
  return { icon: `<span class="i" style="background-image:${image}"></span>`, showText: presentation !== 'icon' }
}

function textHtml(widget: PlacedDisplayWidget, page: PhonePageDrawing): string {
  const { properties } = widget
  const tokens = displayWidgetTextTokens(widget, page.document.theme)
  const marquee = widget.type === 'Marquee'
  const scroll = tokens.overflow === 'scroll'
  const text = escapeHtml(String(properties.text ?? '') || displayWidgetBodyFallback(widget))
  page.parts.add('text')
  if (tokens.wrap) page.parts.add('wrap')
  if (marquee) page.parts.add('marquee')
  if (scroll) page.parts.add('scroll')
  const reading = readingOf(widget, page, 's')
  if (reading) page.parts.add(marquee || scroll ? 'movingWords' : 'words')
  const color = typeof properties.color === 'string' && HEX.test(properties.color) ? `;color:${properties.color}` : ''
  const style = `font-size:${tokens.fontSize}px;line-height:${tokens.lineHeight}px;text-align:${tokens.align}`
    + (tokens.wrap ? `;-webkit-line-clamp:${tokens.maxLines}` : '') + color
  const moves = marquee || scroll
  const attributes = marquee ? ` data-q="${displayMarqueeSpeed(widget)}"` : scroll ? ' data-y' : ''
  return shell(
    widget,
    page,
    `<span class="x${tokens.wrap ? ' wr' : ''}${moves ? ' q' : reading && ' y'}"${moves ? '' : reading && LIVE_WORDS}${attributes} style="${style}">`
      + `${moves ? `<span${reading && ` class="y"${LIVE_WORDS}`}>${text}</span>` : text}</span>`,
    { classes: [marquee ? 'f' : '', reading && 'rd'].filter(Boolean).join(' '), attributes: reading },
  )
}

function imageHtml(widget: PlacedDisplayWidget, page: PhonePageDrawing): string {
  const { assetId, tint, tintColor } = widget.properties
  const asset = displayAsset(String(assetId ?? ''))
  const image = page.image(assetId)
  if (!asset || !image) return shell(widget, page, '')
  const name = ` role="img" aria-label="${escapeHtml(asset.label)}"`
  if (asset.tintable && tint === true) {
    page.parts.add('mask')
    const color = typeof tintColor === 'string' && HEX.test(tintColor) ? tintColor : '#f4f7ff'
    return shell(widget, page, `<span class="k"${name} style="-webkit-mask-image:${image};mask-image:${image};background:${color}"></span>`)
  }
  page.parts.add('icon')
  return shell(widget, page, `<span class="i n"${name} style="background-image:${image}"></span>`)
}

/** A native range input over the whole box; the part after it is what shows. */
function rangeInput(attributes: string, drawnStyle = '', inputStyle = ''): string {
  return `<input type="range"${attributes}${inputStyle ? ` style="${inputStyle}"` : ''}>`
    + `<span class="r"${drawnStyle ? ` style="${drawnStyle}"` : ''}></span>`
}

function controlHtml(
  widget: PlacedDisplayWidget,
  control: WebRemoteControl,
  index: number,
  page: PhonePageDrawing,
): string {
  const { document, parts } = page
  const kind = webRemoteControlKind(control.type)
  const range = webRemoteStateRange(control)
  const start = startNumber(control)
  const label = escapeHtml(control.label)
  const name = ` aria-label="${label}"`
  const tokens = displayWidgetTextTokens(widget, document.theme)
  const content = displayWidgetContentBounds(widget, tokens.fontSize)
  const head = ` data-i="${index}" data-k="${kind}"`
  const ranged = `${head} data-min="${num(range.min)}" data-max="${num(range.max)}" data-step="${num(range.step)}" data-v="${num(start)}"`
  const place = `;--p:${num(rangePosition(start, range.min, range.max, range.scale))}`

  switch (kind) {
    case 'press': {
      parts.add('button')
      const { icon, showText } = keyFace(widget, page)
      const target = displayWidgetGoTo(document, widget)
      if (target) parts.add('goTo')
      const go = target ? ` data-go="${displayScreenIndex(document, target)}"` : ''
      const text = showText ? words(String(widget.properties.text ?? '') || displayWidgetBodyFallback(widget)) : ''
      return shell(widget, page, `<span class="b${showText ? '' : ' n'}">${icon}${text}</span>`, {
        tag: 'button', attributes: ` type="button"${head}${go}${name}`,
      })
    }
    case 'latch': {
      parts.add('toggle')
      const { icon, showText } = keyFace(widget, page)
      const { on, off } = displayToggleLabels(widget)
      const text = showText ? words(start >= 0.5 ? on : off, 'e z') : ''
      return shell(
        widget,
        page,
        `<span class="tb${showText ? '' : ' n'}" style="font-size:${tokens.fontSize}px">${showText ? '<span class="sw"></span>' : ''}${icon}${text}</span>`,
        {
          tag: 'button',
          classes: 'tg',
          attributes: ` type="button"${head} data-v="${num(start)}" data-on="${escapeHtml(on)}" data-off="${escapeHtml(off)}"`
            + ` aria-pressed="${start >= 0.5}"${name}`,
        },
      )
    }
    case 'choice': {
      parts.add('choice')
      const options = displayChoiceOptions(control).map((option, at) => (
        `<button class="o" type="button" data-o="${at}" aria-pressed="${at === Math.round(start)}">${escapeHtml(option)}</button>`
      )).join('')
      return shell(widget, page, `<span class="g">${options}</span>`, {
        classes: 'f', attributes: `${ranged} role="group"${name}`,
      })
    }
    case 'hue': {
      parts.add('colour')
      return shell(
        widget,
        page,
        rangeInput(
          `${name} min="0" max="${num(range.max)}" step="1" value="${num(start)}"`,
          `background:linear-gradient(90deg,${webRemoteHueStops(control).join(',')})`,
        ),
        { classes: 'f h', attributes: ranged, style: place },
      )
    }
    case 'text': {
      parts.add('entry')
      const caption = widget.bounds.height - content.height
      const text = escapeHtml(webRemoteStartState(control))
      // A form, so the phone's own Send key confirms it: the output is the
      // confirmed text, never each keystroke.
      return shell(
        widget,
        page,
        `<form><input type="text"${name} maxlength="${num(range.max)}" value="${text}"`
          + ` placeholder="${escapeHtml(control.properties.placeholder)}" enterkeyhint="send" autocomplete="off"`
          + ` style="font-size:${tokens.fontSize}px${caption > 0 ? `;padding-top:${num(caption + DISPLAY_WIDGET_TEXT_INSET_PX)}px` : ''}"></form>`,
        { attributes: `${head} data-v="${text}"` },
      )
    }
    case 'range': {
      const decimals = displayStepDecimals(control)
      const shown = start.toFixed(decimals)
      const log = range.scale === 'log'
      // A linear Slider writes no number, so it has no decimals to be told.
      const attributes = `${ranged}${log || control.type !== 'Slider' ? ` data-d="${decimals}"` : ''}${log ? ' data-g="1"' : ''}`
      if (control.type === 'Step Control') {
        parts.add('step')
        const key = `${num((displayStepKeyWidth(content.width, content.height) / content.width) * 100)}%`
        const button = (by: -1 | 1, does: string) => (
          `<button class="m" type="button" data-s="${by}" aria-label="${does} ${label}" style="width:${key}">${by < 0 ? '-' : '+'}</button>`)
        return shell(
          widget,
          page,
          `<span class="g">${button(-1, 'Decrease')}<output class="e v">${shown}</output>${button(1, 'Increase')}</span>`,
          { classes: 'f', attributes: `${attributes} role="group"${name}` },
        )
      }
      if (control.type === 'Dial') {
        parts.add('dial')
        if (log) parts.add('logDial')
        const { size, stroke } = displayGaugeGeometry(content.width, content.height, document.theme.borderWidth)
        const radius = Math.max(0.5, (size - stroke) / 2)
        const knob = `<circle class="kn" cx="${num(size / 2 + radius)}" cy="${num(size / 2)}" r="${num(stroke / 2 + DISPLAY_DIAL_KNOB_PAD_PX)}"></circle>`
        const ring = webRemoteDialSvg(rangePosition(start, range.min, range.max, range.scale), { size, radius, inside: knob, grouped: true })
        const fontSize = Math.max(8, Math.min(tokens.fontSize, Math.floor(size / 4)))
        return shell(
          widget,
          page,
          `<span class="d" style="width:${size}px;height:${size}px;stroke-width:${stroke};font-size:${fontSize}px">${ring}<span class="v">${shown}</span></span>`
            + `<span class="dl" role="slider" tabindex="0"${name} aria-valuemin="${num(range.min)}" aria-valuemax="${num(range.max)}" aria-valuenow="${shown}"></span>`,
          { attributes, style: place },
        )
      }
      parts.add('slider')
      if (log) parts.add('logSlider')
      const vertical = widget.properties.orientation === 'vertical'
      if (vertical) parts.add('vertical')
      // A log slider's input is its travel, not its value, so the value is
      // given in words.
      const travel = log
        ? ` min="0" max="${RANGE_TRAVEL_STEPS}" step="1" value="${logTravelPosition(start, range.min, range.max)}" aria-valuetext="${shown}"`
        : ` min="${num(range.min)}" max="${num(range.max)}" step="${num(range.step)}" value="${num(start)}"`
      // A vertical one is the same input turned about the middle of its track.
      const track = content.height - 2 * (document.theme.borderWidth + DISPLAY_WIDGET_TEXT_INSET_PX)
      const middle = widget.bounds.height - content.height + DISPLAY_WIDGET_TEXT_INSET_PX + track / 2
      return shell(
        widget,
        page,
        rangeInput(
          `${name}${vertical ? ' aria-orientation="vertical"' : ''}${travel}`, '',
          vertical
            ? `width:${num(track + PHONE_THUMB_HIT_PX - PHONE_SLIDER_KNOB_PX)}px;height:${num(widget.bounds.width)}px;top:${num(middle)}px`
            : ''),
        { classes: vertical ? 's u' : 's', attributes, style: place },
      )
    }
  }
}

/** A live item other than a Text or Marquee, showing no reading. */
function readingHtml(widget: PlacedDisplayWidget, page: PhonePageDrawing): string {
  const { document, parts } = page
  const { properties } = widget
  const tokens = displayWidgetTextTokens(widget, document.theme)
  const label = escapeHtml(widget.label)
  const font = `font-size:${tokens.fontSize}px`
  const row = `${font};line-height:${tokens.lineHeight}px`
  // A caption on the page already says what the reading is.
  const group = displayWidgetCaptionLayout(widget, tokens.fontSize, widget.bounds.height) ? '' : ` role="group" aria-label="${label}"`
  const min = num(properties.min ?? 0)
  const max = num(properties.max ?? 1)
  const range = ` data-min="${min}" data-max="${max}"`
  // A range entered the wrong way round is still named from its lower end.
  const [low, high] = Number(min) > Number(max) ? [max, min] : [min, max]
  const meter = `${range} role="meter" aria-label="${label}" aria-valuemin="${low}" aria-valuemax="${high}" aria-valuenow="${low}" aria-valuetext="No reading"`
  const box = (inner: string, attributes: string, { classes = '', style = '' } = {}) => {
    parts.add('reading')
    return shell(widget, page, inner, { classes: `${classes && `${classes} `}rd`, attributes, style })
  }
  const number = () => {
    parts.add('number')
    const { decimals, prefix, suffix } = normalizeNumberFormat(properties)
    return {
      decimals: ` data-d="${decimals}"`,
      text: `${escapeHtml(prefix)}<span class="y">${DISPLAY_TEXT_NO_READING}</span>${escapeHtml(suffix)}`,
    }
  }

  switch (widget.type) {
    case 'Numeric Readout': {
      parts.add('text')
      const { decimals, text } = number()
      return box(
        `<span class="x" style="${row};text-align:${tokens.align}">${text}</span>`,
        `${readingOf(widget, page, 'n')}${decimals}${group}`)
    }
    case 'Timecode':
      parts.add('text').add('timecode')
      return box(
        `<span class="x y" style="${row};text-align:${tokens.align}">${DISPLAY_TEXT_NO_READING}</span>`,
        `${readingOf(widget, page, 't')}${properties.showHours === true ? ' data-w="1"' : ''}${group}`)
    case 'Progress':
    case 'Value Meter': {
      parts.add('bar')
      const zones = widget.type === 'Value Meter' ? displayMeterZones(widget) : { low: null, high: null }
      if (zones.low !== null || zones.high !== null) parts.add('zones')
      const upright = widget.type === 'Value Meter' && properties.orientation === 'vertical'
      if (upright) parts.add('upright')
      return box(
        `<span class="tr${upright ? ' vt' : ''}"><i></i></span>`,
        `${readingOf(widget, page, 'b')}${meter}`
          + `${zones.low === null ? '' : ` data-lo="${num(zones.low)}"`}${zones.high === null ? '' : ` data-hi="${num(zones.high)}"`}`,
        { classes: widget.type === 'Progress' ? 'pg' : '', style: ';--p:0' })
    }
    case 'Status Indicator': {
      parts.add('status')
      const { on, off } = displayToggleLabels(widget)
      return box(
        `<span class="sl" style="${font}"><i></i><span class="e y"${LIVE_WORDS}>${escapeHtml(off)}</span></span>`,
        `${readingOf(widget, page, 'o')} data-on="${escapeHtml(on)}"${group}`,
        { classes: 'st' })
    }
    case 'Colour Swatch':
      parts.add('swatch')
      return box(
        `<span class="sq y" style="${row}"></span>`,
        `${readingOf(widget, page, 'c')} data-f="${displaySwatchCaptionFlags(widget)}" role="img" aria-label="${label}"`)
    case 'Pattern Browser':
      parts.add('browser')
      return box(
        `<span class="pb" style="${row};text-align:${tokens.align}"><span class="e y"${LIVE_WORDS}>${DISPLAY_PATTERN_BROWSER_EMPTY}</span>`
          + `${properties.showOrdinal === false ? '' : `<span class="e">${displayPatternOrdinal(0, 0)}</span>`}</span>`,
        `${readingOf(widget, page, 'p')}${group}`)
    case 'Arc Gauge': {
      parts.add('gauge')
      const content = displayWidgetContentBounds(widget, tokens.fontSize)
      const { inset, size, stroke } = displayGaugeGeometry(content.width, content.height, document.theme.borderWidth)
      const ring = webRemoteDialSvg(0, { size, radius: Math.max(0.5, (size - stroke) / 2), inside: '', grouped: true })
      const { decimals, text } = number()
      // The number may be wider than the ring, as wide as the box.
      const beside = (size - (content.width - 2 * inset)) / 2
      // A hidden one is still where the meter's own text is read from.
      const hidden = properties.showValue === false ? ' hidden' : ''
      return box(
        `<span class="d" style="width:${size}px;height:${size}px;stroke-width:${stroke}">${ring}`
          + `<span class="gv"${hidden} style="inset:0 ${num(beside)}px;${font}"><span class="e">${text}</span></span></span>`,
        `${readingOf(widget, page, 'g')}${meter}${decimals}`,
        { classes: 'ga' })
    }
    case 'Chart':
    case 'Spectrum': {
      const chart = widget.type === 'Chart'
      const columns = chart && properties.style === 'bar'
      const points = displayChartPoints(widget)
      parts.add(chart ? 'chart' : 'spectrum')
      if (columns) parts.add('columns')
      const view = chart ? `${points - (columns ? 0 : 1)} 1` : `${displaySpectrumBars(widget)} 255`
      return box(
        `<svg class="ch${chart && !columns ? ' ln' : ''}" viewBox="0 0 ${view}" preserveAspectRatio="none" aria-hidden="true"><path></path></svg>`,
        `${readingOf(widget, page, chart ? 'h' : 'f')}`
          + `${chart ? `${range} data-n="${points}" data-t="${displayChartIntervalMs(widget)}"${columns ? ' data-b="1"' : ''}` : ''}`
          + ` role="img" aria-label="${label}, ${chart ? 'recent readings' : 'audio spectrum'}"`)
    }
    // The widgets `phoneWidgetHtml` draws itself.
    default: return ''
  }
}

/** The widget, or nothing for a control the remote does not list. */
export function phoneWidgetHtml(widget: PlacedDisplayWidget, page: PhonePageDrawing): string {
  if (isWebRemoteControlType(widget.type)) {
    const index = page.controls.findIndex((control) => control.id === widget.id && control.type === widget.type)
    if (index < 0) return ''
    const control = page.controls[index]
    // The list is the authority on what the control is, the widget on how it
    // is drawn.
    return controlHtml({
      ...widget,
      screenId: displayWidgetScreenId(page.document, widget),
      label: control.label,
      properties: { ...widget.properties, ...control.properties },
    }, control, index, page)
  }
  switch (widget.type) {
    case 'Container': return shell(widget, page, '')
    case 'Image/Icon': return imageHtml(widget, page)
    case 'Text':
    case 'Marquee': return textHtml(widget, page)
    default: return readingHtml(widget, page)
  }
}
