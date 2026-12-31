// What a screen or a phone page reads, in C++: the wire into each widget's own
// input, and the fields its Display source answers for a bound widget. A panel
// draws from these and a Web Remote's page is sent them, so the two read one
// graph the same way.

import { boardLinkPropertiesOf } from '../../build/boardLinks'
import type { StudioNode } from '../../state/graphStore'
import { parseDisplayWidgetPortId } from '../../state/displays/displayRegistry'
import { DISPLAY_SOURCE_NODE_TYPES } from '../../state/displays/displaySignal'
import type { NodePort } from '../../types'
import { safeId } from '../cppLiterals'
import type { EmitContext } from '../emitContext'
import { boardLinkUpExpr, linkedDisplayOf } from '../peripherals/espNowLinkCpp'
import { normalSketchSourceExpressions, resolveBoundWidgets } from './displaySourceExpressions'

/** One reading a widget is fed, resolved to the sketch's own symbols. */
export interface PhoneLiveReading {
  widgetId: string
  /** The widget's port role, or `patternIndex` and `patternCount` beside a Pattern Browser's name. */
  role: string
  expression: string
  /** C++ that is true while the reading is current; absent for one made on this board. */
  live?: string
}

export type DisplayInputContext = Pick<EmitContext,
  'p' | 'incoming' | 'nodeMap' | 'boardLink' | 'hasExplicitAudioInput' | 'ledStatusEmit'>

export function powerMonitorExpressions(sourceId: string | undefined) {
  if (!sourceId) return undefined
  const stem = `n_${safeId(sourceId)}`
  return { volts: `${stem}_volts`, amps: `${stem}_amps`, watts: `${stem}_watts` }
}

/** The C++ of the wire into one of a node's inputs, or null with nothing to read. */
export function displayWireExpression(
  node: StudioNode,
  port: Pick<NodePort, 'id' | 'dataType'>,
  { incoming, hasExplicitAudioInput }: Pick<DisplayInputContext, 'incoming' | 'hasExplicitAudioInput'>,
): string | null {
  const up = incoming.get(`${node.id}:${port.id}`)
  if (!up) return null
  // Live audio is the sketch's own 32-bin spectrum, not a wire value;
  // with no audio engine there is nothing to read and the widget stays empty.
  if (port.dataType === 'audio') return hasExplicitAudioInput(node.id, port.id) ? '_audioSpectrum' : null
  const varExpr = `n_${safeId(up.srcId)}_${safeId(up.srcPort)}`
  if (port.dataType === 'color') {
    return `(((uint32_t)(${varExpr}).r << 16) | ((uint32_t)(${varExpr}).g << 8) | (uint32_t)(${varExpr}).b)`
  }
  return varExpr
}

/**
 * Every reading a normal sketch has for this node's widgets. `inputs` are the
 * widget inputs its design gives it; bound widgets come from `widgetSources`.
 *
 * A normal sketch can answer for a clock, a power monitor and the fixture it
 * drives. Not a player or a slideshow: one in a normal sketch renders as a
 * black fill, so its fields are the same blanks the fixed layouts leave. A
 * display that arrives over a board link answers from the fields it carries, a
 * player's or a slideshow's included.
 */
export function displayInputReadings(
  node: StudioNode,
  ctx: DisplayInputContext,
  inputs: readonly Pick<NodePort, 'id' | 'dataType'>[],
): PhoneLiveReading[] {
  const { p, incoming, nodeMap, boardLink, ledStatusEmit } = ctx
  const readings: PhoneLiveReading[] = []
  for (const port of inputs) {
    const parsed = parseDisplayWidgetPortId(port.id)
    if (!parsed) continue
    const expression = displayWireExpression(node, port, ctx)
    if (expression === null) continue
    // A wire from another board is current only while that board is heard.
    const upNode = nodeMap.get(incoming.get(`${node.id}:${port.id}`)!.srcId)
    const linkProps = upNode && boardLink ? boardLinkPropertiesOf(upNode) : null
    const live = linkProps && boardLink ? boardLinkUpExpr(boardLink, linkProps.senderBoardId) : undefined
    readings.push({ widgetId: parsed.widgetId, role: parsed.role, expression, ...(live ? { live } : {}) })
  }

  const sourceId = incoming.get(`${node.id}:display`)?.srcId
  const source = sourceId === undefined ? undefined : nodeMap.get(sourceId)
  const linked = linkedDisplayOf(boardLink, source)
  const kind = linked?.kind ?? (source ? DISPLAY_SOURCE_NODE_TYPES[String(source.data.nodeType ?? '')] : null)
  const expressions = linked
    ? (linked.clockExpr ? normalSketchSourceExpressions(linked.clockExpr) : linked.fields)
    : normalSketchSourceExpressions(
      kind === 'clock' && sourceId !== undefined ? `n_${safeId(sourceId)}_dateTime` : null,
      // The fixture this sketch is driving, read as the fixed LED Status layout reads it.
      kind === 'ledOutput' ? ledStatusEmit(source) : null,
      kind === 'powerMonitor' ? powerMonitorExpressions(sourceId) : null,
    )
  for (const bound of resolveBoundWidgets(p.widgetSources, expressions).bindings) {
    readings.push({ ...bound, ...(linked ? { live: linked.upExpr } : {}) })
  }
  return readings
}
