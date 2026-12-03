import type { HardwareManifestItem } from '../hardwareManifest'
import { buttonLamp } from '../../state/peripherals/button'
import { ohmsLabel, type LampFeed } from '../parts/manifest/lampBlock'

/**
 * The lamps of lit buttons: always on, one per row of a Button node that names
 * a lit part. They are not LED loads and the power cap does not count them,
 * like any other module on the controller's rails; the plan states their draw
 * so the rail that feeds them is sized for it.
 */
export interface ButtonLampLoad {
  item: HardwareManifestItem
  feed: LampFeed
  /** Lamps on the node: one per row. */
  count: number
  /** All of them together, in mA. */
  totalMa: number
}

export function buttonLampLoads(items: readonly HardwareManifestItem[]): ButtonLampLoad[] {
  return items.flatMap((item) => {
    const count = Number(item.facts.lampCount ?? 0)
    const feed = item.kind === 'button-input' && count > 0 ? buttonLamp(item.facts.partId) : null
    return feed ? [{ item, feed, count, totalMa: Math.round(count * feed.currentMa * 10) / 10 }] : []
  })
}

/** Where a lamp's rail comes from, in words. */
export function lampRailSource(feed: LampFeed): string {
  if (feed.rail === 'v3v3') return "the controller's 3.3 V regulator"
  if (feed.rail === 'v5') return "the controller's 5 V rail"
  return `a separate ${feed.railVolts} V supply, never the controller`
}

/** One sentence per lit Button node: its lamps' draw and the rail they take. */
export function buttonLampRecommendations(items: readonly HardwareManifestItem[]): string[] {
  return buttonLampLoads(items).map(({ item, feed, count, totalMa }) => {
    const each = feed.seriesOhms ? `, each through a ${ohmsLabel(feed.seriesOhms)} resistor on ${feed.positivePad}` : ''
    const draw = count > 1 ? `${count} lamps at ${feed.currentMa} mA, ${totalMa} mA together` : `one lamp at ${feed.currentMa} mA`
    return `Light the ${item.title} lamps from ${lampRailSource(feed)}${each}: ${draw}, always on. Size that rail for it on top of everything else it feeds.`
  })
}
