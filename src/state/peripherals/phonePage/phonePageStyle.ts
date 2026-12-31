/*
 * The style of a designed phone page: the look `DisplayWidgetPreview` gives a
 * phone canvas, from the same theme tokens, and only for the parts in use.
 */

import type { DisplayTheme } from '../../displays/displayDocument'
import {
  DISPLAY_CAPTION_GAP,
  DISPLAY_CONTROL_TRACK_PX,
  DISPLAY_PICKER_MARKER_PX,
  displaySwatchInk,
} from '../../displays/displayRegistry'
import {
  DISPLAY_WIDGET_TEXT_INSET_PX,
  resolveDisplayThemeTokens,
  type DisplayBackgroundTokens,
  type DisplayWidgetStateTokens,
} from '../../displays/displayTheme'
import { hexToRgb } from '../../palettes/customPalette'
import { PHONE_CANVAS } from '../../displays/phoneWidgets'
import { LIVE_POLL_MS } from './phonePageLiveScript'
import { PHONE_SLIDER_KNOB_PX, PHONE_THUMB_HIT_PX, type PhonePagePart } from './phoneWidgetHtml'

/** The state colours as the custom properties every widget draws from. */
function stateVariables(state: DisplayWidgetStateTokens): string {
  return `--sf:${state.surfaceColor};--tx:${state.textColor};--bd:${state.borderColor};`
    + `--in:${state.indicatorColor};--tk:${state.trackColor};--th:${state.thumbColor}`
}

function canvasBackground(background: DisplayBackgroundTokens, image: string | null): string {
  if (background.kind === 'solid') return background.color
  if (background.kind === 'image') return `${background.fallbackColor}${image ? ` ${image} center/cover no-repeat` : ''}`
  return `linear-gradient(${background.direction === 'vertical' ? 180 : 90}deg,${background.startColor},${background.endColor})`
}

/** The plain colour around the canvas. */
function surround(background: DisplayBackgroundTokens): string {
  if (background.kind === 'solid') return background.color
  return background.kind === 'image' ? background.fallbackColor : background.startColor
}

/** Where a range's knob or marker starts: its left edge, the knob kept inside the track. */
const travel = (size: number) => `var(--p)*(100% - ${size}px)`
const along = (size: number) => `calc(${travel(size)})`
/** How far the native thumb hangs past the drawn one on each side. */
const hang = (size: number) => (PHONE_THUMB_HIT_PX - size) / 2

export function phonePageStyle(
  theme: DisplayTheme,
  height: number,
  parts: ReadonlySet<PhonePagePart>,
  background: string | null,
  images: readonly string[],
): string {
  const tokens = resolveDisplayThemeTokens(theme)
  const { states } = tokens
  const has = (...any: PhonePagePart[]) => any.some((part) => parts.has(part))
  const pad = DISPLAY_WIDGET_TEXT_INSET_PX
  const focus = `outline:3px solid ${theme.textColor}`
  const fill = `calc(${PHONE_SLIDER_KNOB_PX / 2}px + ${travel(PHONE_SLIDER_KNOB_PX)})`
  /** The selectors of the parts in use, for a rule they share. */
  const selectors = (...each: [when: boolean, selector: string][]) => (
    each.filter(([when]) => when).map(([, selector]) => selector).join(','))
  const ink = displaySwatchInk(hexToRgb(theme.warningColor))
  return [
    `:root{${stateVariables(states.default)}${images.map((uri, index) => `;--a${index}:url("${uri}")`).join('')}}`,
    '*,::before,::after{box-sizing:border-box}[hidden]{display:none!important}',
    // The page is a phone's, so a desktop scroll bar must not take its width.
    'html{scrollbar-width:none;-webkit-text-size-adjust:100%}::-webkit-scrollbar{display:none}',
    `body{margin:0;min-height:100vh;min-height:100dvh;display:grid;place-content:center;background:${surround(tokens.background)};`,
    'padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left)}',
    `#p{position:relative;width:${PHONE_CANVAS.width}px;height:${height}px;overflow:hidden;transform-origin:0 0;`,
    `background:${canvasBackground(tokens.background, background)};color:${theme.textColor};`,
    `font:500 ${theme.fontSize}px/1.25 system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;`,
    'user-select:none;-webkit-user-select:none;-webkit-tap-highlight-color:transparent}section:focus{outline:0}',
    '#o{position:fixed;z-index:1;pointer-events:none;inset:0 0 auto;padding:calc(6px + env(safe-area-inset-top)) 12px 6px;text-align:center;',
    `font:600 14px/1.3 system-ui,sans-serif;background:${theme.warningColor};color:${ink}}`,
    has('button', 'toggle', 'step', 'choice')
      ? 'button{appearance:none;margin:0;padding:0;border:0;background:none;color:inherit;font:inherit;text-align:center;touch-action:manipulation;cursor:pointer}' : '',
    `.w{position:absolute;display:grid;grid-template-columns:minmax(0,1fr);place-items:center;padding:${pad}px;`,
    `border:${tokens.borderWidth}px solid var(--bd);border-radius:${tokens.cornerRadius}px;background:var(--sf);color:var(--tx)}`,
    // Only a control takes a touch, so a picture over one lets it through.
    '.w:not([data-i]){pointer-events:none}',
    `:focus-visible{${focus};outline-offset:-3px}`,
    has('marquee', 'step', 'choice', 'colour') ? '.f{padding:0;overflow:hidden}' : '',
    // A reading changes several times a second, so its box is laid out on its
    // own, never the page, and nothing in it is drawn outside. The row is bound
    // to the box: an automatic one takes the height a plot's shape asks for.
    has('live', 'reading') ? '.rd{contain:strict;grid-template-rows:minmax(0,1fr)}' : '',
    // The caption's row is as low as the touch screen's, whose face has shorter
    // tails: they get room to show, in the gap under the row.
    has('caption')
      ? `.l{grid-template-rows:auto minmax(0,1fr);row-gap:${DISPLAY_CAPTION_GAP}px}.t{box-sizing:content-box;width:100%;padding-bottom:.15em;margin-bottom:-.15em;text-align:center}` : '',
    '.e,.t,.x,.o{display:block;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
    has('text') ? '.x{width:100%}' : '',
    has('wrap') ? '.wr{display:-webkit-box;-webkit-box-orient:vertical;overflow-wrap:anywhere;white-space:normal}' : '',
    has('marquee', 'scroll') ? '.q{text-overflow:clip}.q span{display:inline-block;white-space:pre}' : '',
    has('icon') ? '.i{width:1.6em;height:1.6em;max-width:100%;background:center/contain no-repeat}' : '',
    has('mask')
      ? '.k{width:100%;height:100%;-webkit-mask-position:center;mask-position:center;-webkit-mask-size:contain;mask-size:contain;-webkit-mask-repeat:no-repeat;mask-repeat:no-repeat}' : '',
    has('button')
      ? '.b{display:grid;grid-template-columns:minmax(0,1fr);place-items:center;align-content:center;width:100%;height:100%;border:1px solid var(--bd);border-radius:inherit;background:var(--sf);font-weight:700}'
        + `[data-k=press]{touch-action:none}.p{${stateVariables(states.pressed)}}.p .b{transform:translateY(${states.pressed.pressedOffset}px)}` : '',
    has('toggle', 'status')
      ? `${selectors([has('toggle'), '.tg'], [has('status'), '.st'])}{${stateVariables(states.inactive)};opacity:${states.inactive.opacity}}`
        + `${selectors([has('toggle'), '.tg[aria-pressed=true]'], [has('status'), '.on'])}{${stateVariables(states.active)};opacity:1}` : '',
    has('toggle')
      ? '.tb{display:grid;grid-template-columns:minmax(0,1fr);place-items:center;align-content:center;gap:6px;width:100%;height:100%}'
        + '.sw{width:26px;height:14px;padding:2px;border-radius:3px;background:var(--in)}'
        + '.sw::after{content:"";display:block;width:10px;height:10px;border-radius:50%;background:#fff}'
        + '[aria-pressed=true] .sw::after{transform:translateX(12px)}' : '',
    has('icon')
      ? '.n{display:block;width:100%;height:100%;border:0;background-color:transparent}.n .i{display:block;width:100%;height:100%}' : '',
    has('slider', 'colour')
      // The native input is what a finger, a key and a screen reader use. It
      // is clear, and the part after it draws the value from `--p`.
      ? 'input[type=range]{-webkit-appearance:none;appearance:none;position:absolute;top:0;height:100%;margin:0;opacity:0;cursor:pointer;touch-action:pan-y}'
        + '::-webkit-slider-runnable-track{height:100%}'
        + `::-webkit-slider-thumb{-webkit-appearance:none;width:${PHONE_THUMB_HIT_PX}px;height:100%}`
        + `::-moz-range-thumb{width:${PHONE_THUMB_HIT_PX}px;height:100%;border:0}`
        + `.r{position:relative;width:100%;pointer-events:none}.r::before{content:"";position:absolute}input:focus-visible+.r{${focus};outline-offset:4px}` : '',
    has('slider')
      ? `.s input{left:${pad - hang(PHONE_SLIDER_KNOB_PX)}px;width:calc(100% + ${2 * (hang(PHONE_SLIDER_KNOB_PX) - pad)}px)}`
        + `.s .r{height:${DISPLAY_CONTROL_TRACK_PX}px;border-radius:3px;background:linear-gradient(var(--g,90deg),var(--in) ${fill},var(--tk) 0)}`
        + `.s .r::before{width:${PHONE_SLIDER_KNOB_PX}px;height:${PHONE_SLIDER_KNOB_PX}px;top:${(DISPLAY_CONTROL_TRACK_PX - PHONE_SLIDER_KNOB_PX) / 2}px;left:${along(PHONE_SLIDER_KNOB_PX)};border-radius:50%;background:var(--th);box-shadow:0 1px 4px #0008}` : '',
    has('vertical')
      ? '.u input{left:50%;transform:translate(-50%,-50%) rotate(-90deg);touch-action:pan-x}'
        + `.u .r{--g:0deg;width:${DISPLAY_CONTROL_TRACK_PX}px;height:100%}`
        + `.u .r::before{top:auto;left:${(DISPLAY_CONTROL_TRACK_PX - PHONE_SLIDER_KNOB_PX) / 2}px;bottom:${along(PHONE_SLIDER_KNOB_PX)}}` : '',
    has('colour')
      ? `.h input{left:-${hang(DISPLAY_PICKER_MARKER_PX)}px;width:calc(100% + ${2 * hang(DISPLAY_PICKER_MARKER_PX)}px)}`
        + `.h .r{height:100%;border-radius:inherit}.h input:focus-visible+.r{outline-offset:-3px}`
        + `.h .r::before{top:0;bottom:0;left:${along(DISPLAY_PICKER_MARKER_PX)};width:${DISPLAY_PICKER_MARKER_PX}px;border:2px solid var(--th);border-radius:3px}` : '',
    has('dial', 'gauge')
      ? '.d{position:relative}.d svg{display:block;width:100%;height:100%;overflow:visible;fill:none}.dk{stroke:var(--tk)}.dv{stroke:var(--in)}' : '',
    has('dial')
      ? '.d .kn{fill:var(--th);transform:rotate(calc(135deg + var(--p)*270deg));transform-origin:50% 50%}'
        + '.d .v{position:absolute;inset:0;display:grid;place-items:center}'
        + '.dl{position:absolute;inset:0;border-radius:inherit;cursor:ns-resize;touch-action:none}' : '',
    has('dial', 'step') ? '.v{font-variant-numeric:tabular-nums}' : '',
    has('step', 'choice') ? '.g{display:flex;align-items:center;width:100%;height:100%;border-radius:inherit}' : '',
    has('step') ? '.g .v{flex:1;text-align:center}.m{height:100%;border-radius:inherit;background:var(--tk);font-weight:700}'
      + `.m:active{background:${states.pressed.trackColor}}` : '',
    has('choice')
      ? `.o{flex:1 1 0;min-width:0;height:100%;font-weight:700}.o+.o{border-left:${tokens.borderWidth}px solid var(--bd)}`
        + `.o[aria-pressed=true]{background:${states.active.surfaceColor};color:${states.active.textColor}}` : '',
    has('entry')
      ? `form{display:contents}input[type=text]{position:absolute;inset:0;width:100%;height:100%;margin:0;border:0;border-radius:inherit;padding:${pad}px ${pad + 6}px;`
        + `background:none;color:inherit;font:inherit;text-overflow:ellipsis;user-select:text;-webkit-user-select:text}::placeholder{color:${theme.inactiveColor};opacity:.8}` : '',
    has('bar')
      ? `.tr{width:100%;height:${DISPLAY_CONTROL_TRACK_PX}px;overflow:hidden;border-radius:3px;background:var(--tk)}`
        + '.tr i{display:block;height:100%;border-radius:inherit;background:var(--in);transform:translateX(calc(var(--p)*100% - 100%))}'
        // The designer's Progress is a row as low as its track.
        + '.pg{padding-block:3px}' : '',
    has('upright') ? `.vt{width:${DISPLAY_CONTROL_TRACK_PX}px;height:100%}.vt i{transform:translateY(calc(100% - var(--p)*100%))}` : '',
    has('zones') ? `.al i{background:${theme.warningColor}}` : '',
    has('status')
      ? '.sl{display:flex;align-items:center;gap:6px;max-width:100%}.sl i{flex:none;width:9px;height:9px;border-radius:50%;background:var(--in)}' : '',
    has('swatch') ? '.sq{display:grid;place-items:center;width:100%;height:100%;border-radius:inherit;text-align:center;white-space:pre-line}' : '',
    has('browser') ? '.pb{width:100%;text-align:left}' : '',
    has('gauge')
      ? '.gv{position:absolute;display:grid;grid-template-columns:minmax(0,1fr);align-items:center;text-align:center;font-variant-numeric:tabular-nums}' : '',
    has('chart', 'spectrum') ? '.ch{width:100%;height:100%;padding:4px;overflow:visible;fill:var(--in)}' : '',
    has('chart') ? '.ln{fill:none;stroke:var(--in);stroke-width:2px}.ln path{vector-effect:non-scaling-stroke}' : '',
    // Each names what moves; a bar also eases to its warning colour.
    has('bar', 'gauge')
      ? '@media(prefers-reduced-motion:no-preference){'
        + (has('bar') ? `.tr i{transition:transform ${LIVE_POLL_MS}ms linear,background-color ${LIVE_POLL_MS}ms linear}` : '')
        + `${has('gauge') ? `.ga .dv{transition:stroke-dasharray ${LIVE_POLL_MS}ms linear}` : ''}}` : '',
  ].join('')
}
