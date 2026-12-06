import { formatDateTimeCpp } from '../../codegen/displays/displayTextCpp'
import { asDateTimeTextMode } from '../../state/displays/displayText'
import type { NodeEmitters } from '../../codegen/emitContext'
import { safeId } from '../../codegen/cppLiterals'
import { logicCpp } from './logic'
import { easeCpp, expressionCpp, notCpp, sampleHoldCpp, smoothCpp, switchCpp } from '../../codegen/graphControlNodesCpp'

export const MATH_EMITTERS: NodeEmitters = {
  Constant({ ln, v, f }) {
    ln(`  float ${v('value')} = ${f('value', 'value', 1)};`)
  },
  // Same fail-closed validation as Formula Pattern: a formula the sandboxed
  // parser rejects emits 0 rather than its text, so a shared graph cannot
  // inject into the sketch. validateGraph blocks export on the same check.
  // The lines are shared with the control graph (graphControlNodesCpp.ts).
  Expression({ p, ln, v, f, needsT, needsShims, needsPhi }) {
    needsT.v = true
    const emitted = expressionCpp(v('result'), p.formula, f('a', 'a', 0), f('b', 'b', 0))
    if (emitted.needsShims) needsShims.v = true
    if (emitted.needsPhi) needsPhi.v = true
    emitted.loop.forEach(ln)
  },
  Logic({ node, p, ln, v, boolExpr }) {
    ln(`  bool ${v('result')} = ${logicCpp(p.logicOp, boolExpr(node.id, 'a'), boolExpr(node.id, 'b'))};`)
  },
  // Easing curve on a 0–1 value via legacy lib8tion or FastLED's accurate
  // fl::ease* functions. Existing ids keep their historical calls.
  Ease({ p, ln, v, f }) {
    easeCpp(v('result'), p.easeType, f('t', 't', 0)).forEach(ln)
  },
  // Low-pass smoothing — millis()-based EMA with time constant `response`
  // seconds (or `fall` while the value drops, when Fall is above 0), seeded
  // from the first sample. Mirrors the evaluator's Smooth, passthrough at
  // 0.01 s or less included. Both directions at rest are a passthrough (a
  // Fall of 0 is Response), and the generator can only pick that arm while
  // neither knob can move.
  Smooth({ node, id, p, ln, v, f, incoming }) {
    const resp = Math.max(0, Number(p.response ?? 0.25))
    const fall = Math.max(0, Number(p.fall ?? 0))
    smoothCpp(
      id, v('result'), f('value', 'value', 0), f('response', 'response', resp), f('fall', 'fall', 0),
      incoming.has(`${node.id}:response`) ? null : resp, incoming.has(`${node.id}:fall`) ? null : fall,
    ).forEach(ln)
  },
  // Sample & hold — latch `value` on a rising edge of `trigger` (seeded
  // from the first sample, matching the evaluator).
  SampleHold({ node, id, ln, v, f, boolExpr }) {
    sampleHoldCpp(id, v('result'), f('value', 'value', 0), boolExpr(node.id, 'trigger')).forEach(ln)
  },
  // An unwired Select is the `select` switch, so the side is a literal the
  // sketch folds, as the evaluator reads it.
  Switch({ node, p, ln, v, f, boolExpr, incoming }) {
    const sel = incoming.has(`${node.id}:select`) ? boolExpr(node.id, 'select') : String(p.select === true)
    switchCpp(v('result'), sel, f('a', 'a', 0), f('b', 'b', 1)).forEach(ln)
  },
  Not({ node, ln, v, boolExpr }) {
    notCpp(v('result'), boolExpr(node.id, 'x')).forEach(ln)
  },
  FormatDateTime({ node, p, ln, v, incoming, needsDisplayText }) {
    needsDisplayText.dateTime = true
    const dtUp = incoming.get(`${node.id}:dateTime`)
    const dtExpr = dtUp ? `n_${safeId(dtUp.srcId)}_${safeId(dtUp.srcPort)}` : null
    for (const line of formatDateTimeCpp(v('text'), dtExpr, asDateTimeTextMode(p.dateTimeFormat))) ln(line)
  },
}
