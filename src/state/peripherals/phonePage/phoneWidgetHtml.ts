/*
 * One placed widget of a designed phone page as HTML.
 *
 * It draws what `DisplayWidgetPreview` draws on the phone canvas, from the
 * same shared geometry (caption strip, text tokens, ring, step keys), with a
 * native control where the browser has one. Each builder names the parts it
 * used, and the page carries style and script for those parts only.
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
  displayChoiceOptions,
  displayGaugeGeometry,
  displayMarqueeSpeed,
  displayStepDecimals,
  displayStepKeyWidth,
  displayToggleLabels,
  displayWidgetBodyFallback,
  displayWidgetCaptionLayout,
  displayWidgetContentBounds,
} from '../../displays/displayRegistry'
import { displayAsset } from '../../displays/displayAssets'
import { DISPLAY_WIDGET_TEXT_INSET_PX, displayWidgetTextTokens } from '../../displays/displayTheme'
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

export interface PhonePageDrawing {
  document: DisplayDocument
  controls: readonly WebRemoteControl[]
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
  const color = typeof properties.color === 'string' && HEX.test(properties.color) ? `;color:${properties.color}` : ''
  const style = `font-size:${tokens.fontSize}px;line-height:${tokens.lineHeight}px;text-align:${tokens.align}`
    + (tokens.wrap ? `;-webkit-line-clamp:${tokens.maxLines}` : '') + color
  const moves = marquee || scroll
  const attributes = marquee ? ` data-q="${displayMarqueeSpeed(widget)}"` : scroll ? ' data-y' : ''
  return shell(
    widget,
    page,
    `<span class="x${tokens.wrap ? ' wr' : ''}${moves ? ' q' : ''}"${attributes} style="${style}">${moves ? `<span>${text}</span>` : text}</span>`,
    marquee ? { classes: 'f' } : {},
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
        const ring = webRemoteDialSvg(rangePosition(start, range.min, range.max, range.scale), { size, radius, inside: knob })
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

/**
 * The widget, or nothing for one the page cannot show: a live item, which is
 * not offered yet, and a control the remote does not list.
 */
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
    default: return ''
  }
}
