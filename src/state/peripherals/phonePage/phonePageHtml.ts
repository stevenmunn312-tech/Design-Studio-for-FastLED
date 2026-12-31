/*
 * A Web Remote's designed page: a phone `DisplayDocument` as one HTML file.
 *
 * The canvas is drawn at its own 360 pixel width, every widget at its saved
 * bounds, and scaled to the phone by the script. Each screen is a section and
 * all but the first start hidden. A pack image is declared once, as a data
 * URI in a custom property: an image cannot run script, reach the page or
 * clash with the ids inside another.
 */

import {
  displayScreens,
  normalizeDisplayTheme,
  screenWidgets,
  type DisplayDocument,
} from '../../displays/displayDocument'
import type { PhoneLiveItem, PhoneLiveValue } from '../../displays/phoneLive'
import { phoneCanvasHeight } from '../../displays/phoneWidgets'
import { webRemoteTitle, type WebRemoteControl } from '../webRemote'
import { escapeHtml } from '../webRemotePageText'
import { phonePageScript } from './phonePageScript'
import { phonePageStyle } from './phonePageStyle'
import { phoneWidgetHtml, type PhonePageDrawing, type PhonePagePart } from './phoneWidgetHtml'

/** The SVG text of the pack images a page draws, by asset id. */
export type PhonePageArt = Readonly<Record<string, string>>

export interface PhonePageDesign {
  document: DisplayDocument
  art: PhonePageArt
  /** The remote's live items (`heldPhoneLive`): a reading's index is its place here. */
  live: readonly (PhoneLiveItem | null)[]
}

/**
 * What a designed page's `/s` and `/set` answer: its revision, a value for
 * each control in list order, and a reading for each live item when there are
 * any. `f` is a Spectrum's bars, 0-255, only in the answer to a request that
 * asked for them (`/s?f=1`), and null there with no audio to show.
 */
export interface PhoneState {
  r: string
  c: (number | string)[]
  l?: PhoneLiveValue[]
  f?: number[] | null
}

/**
 * An SVG as a data URI for a quoted CSS `url()` in a style element. Everything
 * but plain characters is percent encoded, so no quote, backslash, line break
 * or angle bracket is left to end the string, the style or a tag.
 */
function svgDataUri(svg: string): string {
  return `data:image/svg+xml,${svg.replace(/\p{Cs}/gu, '').replace(/[^A-Za-z0-9 =:/.,;_~!*()+@$-]/gu, (char) => (
    char === "'" ? '%27' : encodeURIComponent(char)
  ))}`
}

/** FNV-1a of the text, as 8 hex digits. */
function digest(text: string): string {
  let hash = 0x811c9dc5
  for (let index = 0; index < text.length; index++) {
    hash = Math.imul(hash ^ text.charCodeAt(index), 0x01000193)
  }
  return (hash >>> 0).toString(16).padStart(8, '0')
}

const OPENING = '<html lang="en" data-r="'

/**
 * The page's identity: the digest of its text without this same
 * number. The page carries it, the board answers with it, and a page that
 * hears another one loads itself again.
 */
export function webRemotePageRevision(html: string): string {
  const at = html.indexOf(OPENING)
  return digest(at < 0 ? html : html.slice(0, at + OPENING.length) + html.slice(html.indexOf('"', at + OPENING.length)))
}

/**
 * The page's background and screens as markup. `image` answers for each pack
 * image drawn, in the order the page first draws it.
 */
export function drawPhonePage(
  design: DisplayDocument,
  controls: readonly WebRemoteControl[],
  live: PhonePageDrawing['live'],
  image: PhonePageDrawing['image'],
) {
  // Theme colours are written into the style, so they are made colours again
  // here however the document arrived.
  const document = { ...design, theme: normalizeDisplayTheme(design.theme) }
  const parts = new Set<PhonePagePart>()
  const page: PhonePageDrawing = { document, controls, live, parts, image }
  const { background } = document.theme
  const backdrop = background.kind === 'image' ? image(background.assetId) : null
  const screens = displayScreens(document).map((screen, index) => (
    `<section aria-label="${escapeHtml(screen.name)}" tabindex="-1"${index > 0 ? ' hidden' : ''}>\n`
    + screenWidgets(document, screen.id).map((widget) => phoneWidgetHtml(widget, page)).filter(Boolean).join('\n')
    + '\n</section>'
  ))
  return { document, parts, backdrop, screens }
}

export function phonePageHtml(
  title: unknown,
  controls: readonly WebRemoteControl[],
  { document: design, art, live }: PhonePageDesign,
): string {
  const images: string[] = []
  const names = new Map<string, string>()
  const image = (assetId: unknown): string | null => {
    if (typeof assetId !== 'string' || !Object.hasOwn(art, assetId) || !art[assetId]) return null
    const known = names.get(assetId)
    if (known) return known
    const name = `var(--a${images.length})`
    names.set(assetId, name)
    images.push(svgDataUri(art[assetId]))
    return name
  }
  const { document, parts, backdrop, screens } = drawPhonePage(design, controls, live, image)
  const height = phoneCanvasHeight(document.designSize.height)
  // The list is part of the page's identity even where nothing drawn shows it,
  // or an open page could read the wrong places of a new list.
  const list = live.length > 0 ? ` data-u="${digest(JSON.stringify(live))}"` : ''
  const html = [
    '<!doctype html>',
    `${OPENING}"><head><meta charset="utf-8">`,
    '<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">',
    `<title>${escapeHtml(webRemoteTitle(title))}</title>`,
    `<style>${phonePageStyle(document.theme, height, parts, backdrop, images)}</style>`,
    '</head><body>',
    '<div id="o" role="status" hidden>The board is not answering. Trying again.</div>',
    `<div id="f" data-h="${height}"><main id="p"${list}>`,
    ...screens,
    '</main></div>',
    `<script>${phonePageScript(parts)}</script>`,
    '</body></html>',
  ].join('\n')
  return html.replace(OPENING, `${OPENING}${webRemotePageRevision(html)}`)
}
