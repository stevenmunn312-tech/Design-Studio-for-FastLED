import type { NodeEmitters } from '../../codegen/emitContext'
import { boardLinkPropertiesOf } from '../../build/boardLinks'
import { boardLinkDateTimeCpp, boardLinkValueExpr, linkedClockSymbol } from '../../codegen/peripherals/espNowLinkCpp'
import { boardLinkControlsEmit } from '../../codegen/peripherals/boardLinkControlsCpp'
import { playerControlsServiceCpp } from '../../codegen/player/playerControlsCpp'

export const GRAPH_EMITTERS: NodeEmitters = {
  // A role-tagged group input kept by buildPattern (collection-show codegen)
  // resolves to the matching render_pN parameter. Float roles (reactivity/speed)
  // become `float n_<id>_out = <role>;`; the palette role copies the param
  // into `pal_<id>` so paletteExpr can reference it. Normal graphs flatten
  // GroupInputs away via expandGroups, so this case is only reached for the
  // patterns the show player drives.
  GroupInput({ node, id, p, ln, v, opts }) {
    const role = String(p.paramId ?? 'reactivity')
    const outputType = ((node.data.outputs as { dataType?: string }[] | undefined)?.[0]?.dataType ?? '')
    if (outputType === 'audio') ln(`  // Audio GroupInput — its cable selects the host audio globals used downstream.`)
    else if (role === 'palette') ln(`  CRGBPalette16 pal_${id} = palette;`)
    else ln(`  float ${v('out')} = ${opts.groupInputExprs?.[role] ?? role};`)
  },
  // The engine's finished canvas, as the first frame of its post-chain
  // (codegen/enginePostChain.ts). Copied, so the chain can write `leds` back.
  EngineFrame({ ln, ownBuf }) {
    // Global: FastLED's own memcpy overload makes the bare call ambiguous.
    ln(`  ::memcpy(${ownBuf()}, leds, sizeof(CRGB) * NUM_LEDS);`)
  },
  Comment() {
    // Canvas-only annotation — no ports, nothing to emit.
  },
  Debug() {
    // Workshop instrument: diagnostics upload their own sketch, never this one.
  },
  /*
   * A value another board sends over the board link (docs/design/multi-board.md#board-links).
   * The frame was applied before the graph, so this pass reads it like any
   * other source. A display carries no value of its own: the panel it feeds
   * reads the fields straight off the link, and only a clock is declared, as
   * the struct an RTC would have written.
   */
  BoardLinkIn({ node, id, ln, v, boardLink, playerControlNodes }) {
    const props = boardLinkPropertiesOf(node)
    if (!props || !boardLink) return
    // A Touch Screen's Controls on another board: rebuilt into the bundle
    // its readers take, as a Player Controls node would build one.
    const controls = boardLinkControlsEmit(boardLink, node, id, v('value'))
    if (controls) {
      for (const line of playerControlsServiceCpp(controls)) ln(line)
      playerControlNodes.push(id)
      return
    }
    if (props.dataType === 'display') {
      const field = props.fields?.[0]
      if (props.displayKind === 'clock' && field) {
        for (const line of boardLinkDateTimeCpp(boardLink, props, linkedClockSymbol(node.id), field.index)) ln(line)
      }
      return
    }
    if (props.dataType === 'datetime') {
      for (const line of boardLinkDateTimeCpp(boardLink, props, v('value'))) ln(line)
      return
    }
    const expr = boardLinkValueExpr(boardLink, props)
    const rest = props.dataType === 'bool' ? 'false' : props.dataType === 'color' ? 'CRGB::Black' : props.dataType === 'string' ? '""' : '0.0f'
    const type = props.dataType === 'bool' ? 'bool' : props.dataType === 'color' ? 'CRGB' : props.dataType === 'string' ? 'const char *' : 'float'
    ln(`  ${type} ${v('value')} = ${expr ?? rest};  // from board ${boardLink.context.boardOrder.indexOf(props.senderBoardId) + 1} over the link`)
  },
  // A sink: what it sends is staged after the graph, from the wire into it.
  BoardLinkOut() {},
}
