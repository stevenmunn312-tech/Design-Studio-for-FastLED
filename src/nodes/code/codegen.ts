import { paletteBlendCpp } from '../shared/paletteLookup'
import { usesShims } from '../shared/fastledShims'
import { codeInputNames } from '../../state/codeInputs'
import { nodeFormulaCpp } from '../shared/formulaLang'
import type { NodeEmitters } from '../../codegen/emitContext'
import { centeredCpp } from '../../state/evaluator/formula'
import { cppComment } from '../../codegen/cppLiterals'

export const CODE_EMITTERS: NodeEmitters = {
  FormulaPattern({ node, p, ln, f, ownBuf, paletteExpr, needsT, needsShims, needsPhi }) {
    needsT.v = true
    const raw = String(p.formula ?? 'sin(x*6+t)*0.5+0.5')
    // Fail closed on anything the sandboxed parser rejects: a formula
    // arrives inside a shared graph, and an unvalidated string pasted
    // into an expression is a C++ injection hole. `validateGraph` blocks
    // export/upload on the same check, so this is the last line rather
    // than the message the user sees.
    // The parsed tree is printed as C++ (formulaLang.ts), never the text.
    const cpp = nodeFormulaCpp(raw)
    const safe = cpp !== null
    if (safe && usesShims(raw)) needsShims.v = true
    if (safe && /\bPHI\b/.test(raw)) needsPhi.v = true
    const formula = cpp ?? '0.0f'
    const ob = ownBuf()
    const pal = paletteExpr(node.id, 'paletteIn', p)
    ln(`  { /* FormulaPattern: ${safe ? raw.replace(/\*\//g, '* /') : 'invalid formula — rendering blank' } */`)
    ln(`    float a=${f('a', 'a', 0)}, b=${f('b', 'b', 0)}; (void)a; (void)b;`)
    ln(`    float W=WIDTH, H=HEIGHT; (void)W; (void)H;`)
    ln(`    for(int _y=0;_y<HEIGHT;_y++) for(int _x=0;_x<WIDTH;_x++){`)
    ln(`      float x=(float)_x/(WIDTH-1>0?WIDTH-1:1),y=(float)_y/(HEIGHT-1>0?HEIGHT-1:1);`)
    ln(`      ${centeredCpp('cx', 'cy')}`)
    ln(`      float r=sqrtf(cx*cx+cy*cy),angle=atan2f(cy,cx); (void)cx;(void)cy;(void)r;(void)angle;`)
    // Formula Pattern has no field input; the name reads 0, as in the preview.
    ln(`      float fieldIn=0.0f; (void)fieldIn;`)
    ln(`      float _v=${formula};`)
    // The formula itself can be NaN or infinite: black, as in the preview,
    // and never a byte cast.
    ln(`      ${ob}[_y*WIDTH+_x]=isfinite(_v)?ColorFromPalette(${pal},(uint8_t)(fmod(fmod(_v,1)+1,1)*255), 255, ${paletteBlendCpp('position')}):CRGB(0,0,0);}}`)
  },
  Code({ node, p, ln, f, ownBuf, srcBuf, globalLines, needsT }) {
    // Paste-through: the user's FastLED loop body writes into leds[], aliased
    // to this node's own buffer. A wired frame input seeds it each loop;
    // unwired the buffer persists, so fadeToBlackBy accumulates trails the
    // same way the live preview does.
    needsT.v = true
    const src = srcBuf('frame')
    const ob = ownBuf({ persists: !src })
    const global = String(p.globalCode ?? '').trim()
    const code = String(p.code ?? '')
    if (global) {
      globalLines.push(`// ── Code node ${cppComment(node.id)} — globals ──`)
      for (const line of global.split('\n')) globalLines.push(line)
      globalLines.push(``)
    }
    ln(`  {`)
    if (src) ln(`    ::memmove(${ob}, ${src}, sizeof(CRGB) * NUM_LEDS);`)
    ln(`    CRGB* leds = ${ob}; (void)leds;`)
    // A and B, read by the loop as `a` and `b` (state/codeInputs.ts). The
    // pasted code sits in a block of its own, so a loop that declares its own
    // `a` shadows the input rather than redeclaring it.
    const inputs = codeInputNames(String(p.globalCode ?? ''))
    if (inputs.length > 0) {
      ln(`    float ${inputs.map((name) => `${name}=${f(name, name, 0)}`).join(', ')}; ${inputs.map((name) => `(void)${name};`).join(' ')}`)
    }
    ln(`    {`)
    for (const line of code.split('\n')) ln(`    ${line}`)
    ln(`    }`)
    ln(`  }`)
  },
}
