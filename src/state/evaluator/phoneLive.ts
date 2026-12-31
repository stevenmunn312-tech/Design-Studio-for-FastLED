/*
 * The second phase of a pass: what a Web Remote's page shows.
 *
 * The node's own evaluator samples its controls and never looks at the live
 * inputs, so a control may feed what the same page shows. The live inputs are
 * read after every node has run, from the values that pass already made.
 */

import { isDisplaySignal } from '../displays/displaySignal'
import { readDisplaySourceField } from '../displays/displaySourceFields'
import { displayWidgetPortId } from '../displays/displayRegistry'
import {
  encodePhoneLiveBars, encodePhoneLiveValue, heldPhoneLive, PHONE_LIVE_SOURCE_INPUT, phoneLiveFieldFits, type PhoneLiveValues,
} from '../displays/phoneLive'
import type { StudioNode } from '../graphStore'
import { WEB_REMOTE_NODE_TYPE } from '../peripherals/webRemote'
import { publishPhoneLive } from '../peripherals/webRemoteRuntime'
import type { PortValue } from './types'

/** The key of a remote's live values among its evaluated ports. */
export const PHONE_LIVE_OUTPUT = 'phoneLive'

/** Whether a node is a Web Remote whose page has live items. */
export function hasPhoneLive({ data }: StudioNode): boolean {
  if (data.nodeType !== WEB_REMOTE_NODE_TYPE) return false
  const { phoneLive } = data.properties as { phoneLive?: unknown }
  return Array.isArray(phoneLive) && phoneLive.length > 0
}

/** The live values of one remote. `input` reads one of its inputs, null when nothing is wired. */
export function evaluatePhoneLive(node: StudioNode, input: (portId: string) => PortValue | null): PhoneLiveValues {
  const items = heldPhoneLive((node.data.properties as { phoneLive?: unknown }).phoneLive)
  const source = items.some((item) => item && item.field !== null) ? input(PHONE_LIVE_SOURCE_INPUT) : null
  const signal = isDisplaySignal(source) ? source : null
  const values: PhoneLiveValues = { l: [], f: null }
  for (const item of items) {
    const value = !item || !phoneLiveFieldFits(item) ? null
      : item.field !== null ? readDisplaySourceField(signal, item.field) : input(displayWidgetPortId(item.widgetId, 'value'))
    values.l.push(item && encodePhoneLiveValue(item, value))
    if (item?.type === 'Spectrum') values.f = encodePhoneLiveBars(item, value)
  }
  return values
}

/**
 * Keep a pass's live values for the phone. `evaluated` is the graph the pass
 * ran on, which for an answer from the preview worker can be older than
 * `nodes`: a remote whose list of items has been replaced since waits for the
 * next one. A remote a partial pass left out has nothing wired, so every item
 * is blank.
 */
export function publishPhoneLiveOutputs(
  nodes: readonly StudioNode[],
  evaluated: readonly StudioNode[],
  outputs: ReadonlyMap<string, Record<string, unknown>>,
): void {
  for (const node of nodes) {
    if (!hasPhoneLive(node)) continue
    const ran = evaluated === nodes ? node : evaluated.find(({ id }) => id === node.id)
    if (ran?.data.properties.phoneLive !== node.data.properties.phoneLive) continue
    const values = outputs.get(node.id)?.[PHONE_LIVE_OUTPUT] as PhoneLiveValues | undefined
    publishPhoneLive(node.id, values ?? evaluatePhoneLive(node, () => null))
  }
}
