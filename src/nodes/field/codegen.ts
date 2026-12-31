import { finiteClampCpp, isCppNumber, isCppFinite, nanZeroCpp, finiteOrCpp, finiteWireEmitters } from '../shared/finiteCpp'
import { rateCpp, NOISE_SCALE_MAX, NOISE_SPEED_MAX, SPEED_MAX, GEOMETRY_FIELD_SPEED_MAX } from '../shared/speedRange'
import { fieldNoiseType, sharedNoiseType } from '../generative/noiseTypes'
import { emitNoiseVariantCpp } from '../generative/noiseFieldCpp'
import { phaseTag, speedPhaseCpp } from '../shared/speedClockCpp'
import { passFramesCpp, passStepFramesCpp } from '../shared/passClockCpp'
import {
  truchetFrameCpp, truchetPixelCpp, wallpaperFrameCpp,
} from '../shared/integerPatterns'
import { usesShims } from '../shared/fastledShims'
import { fieldFormulaCpp, fieldFormulaReadsPrev } from '../shared/formulaLang'
import type { NodeEmitters } from '../../codegen/emitContext'
import { withOwnRandom } from '../../codegen/nodeRandomCpp'
import { seedProp, floatLit, pickCpp } from '../../codegen/cppLiterals'
import { wrapXBlockLines } from '../../codegen/helpers/wrapXHelperCpp'
import { fieldRangeCpp, frameToFieldConversion, pixelToFieldCpp } from '../../state/evaluator/frames'
import { noiseContrastCpp, noiseContrastOf, noiseShape, noiseShapeCpp, worleyMode } from '../../state/evaluator/noiseShape'
import { GOLDEN_RATIO, LISSAJOUS_FIELD_SAMPLES } from './evaluate'
import { resolveSlicePattern } from './sliceTiling'
import { BLUR_RADIUS, GRADIENT_REPEAT, gradientRepeat, gradientScrolls, gradientType, gradientWraps } from './gradientField'
import { FIELD_ZOOM, fieldEdgeMode, fieldSamples, fieldTiles, fieldTransformCpp } from './fieldTransform'
import { wallpaperGroupIndex, WALLPAPER_GROUPS } from '../../state/evaluator/symmetry'
import { truchetLattice, truchetMotif, truchetMotifIndex, truchetOrientationCount } from '../../state/evaluator/truchet'
import {
  AUTOMATON_SPEED_MAX, AUTOMATON_SPEED_MIN, AUTOMATON_STEP_DUE, LIFE_SEED_DENSITY, LIFE_STALE_LIMIT, SAND_SPAWN_RATE, automatonStates, automatonType, cyclicStates, cyclicThreshold,
} from '../../state/evaluator/automaton'
import {
  FLUID_BUOYANCY_GAIN, FLUID_FORCE_GAIN, FLUID_INJECT_VY, FLUID_ITERATIONS_MAX, FLUID_ITERATIONS_MIN, FLUID_PUFF_SPEED, FLUID_VEL_OUT,
} from '../../state/evaluator/fluid'
import {
  FRACTAL_BAILOUT2, FRACTAL_DEPTH_MAX, FRACTAL_DEPTH_MIN, FRACTAL_ITERATIONS_MAX, FRACTAL_ITERATIONS_MIN, FRACTAL_ORIGIN, FRACTAL_VIEW,
  NEWTON_ROOT_Y, NEWTON_TOLERANCE2, fractalType,
} from '../../state/evaluator/fractal'
import { TURING_ITERATIONS_MAX, TURING_STEP_MAX, TURING_STEP_MIN, turingRadii } from '../../state/evaluator/turing'
import { SHAPE_FIELD_KINDS } from '../../state/evaluator/sdf'
import { centeredCpp } from '../../state/evaluator/formula'
import { SIZING_SIDE_CPP } from '../shared/stringCanvas'
import { lifeGenerationCpp } from '../shared/lifeStepCpp'
import { chance16Cpp } from '../shared/chance16'

function byteArray8(bytes: Uint8Array): string {
  return Array.from({ length: 8 }, (_, i) => `0x${(bytes[i] ?? 0).toString(16).padStart(2, '0')}`).join(',')
}

const FIELD_BASE_EMITTERS: NodeEmitters = {
  FieldFormula({ p, ln, f, ownField, srcField, needsT, needsShims, needsPhi }) {
    needsT.v = true
    const raw = String(p.formula ?? 'sin8(r*200 + t*60)/255')
    // Same fail-closed validation as FormulaPattern above.
    const cpp = fieldFormulaCpp(raw)
    const safe = cpp !== null
    if (safe && usesShims(raw)) needsShims.v = true
    if (safe && /\bPHI\b/.test(raw)) needsPhi.v = true
    const formula = cpp ?? '0.0f'
    // Reading `prev` makes the field a persistent buffer: declared static,
    // priced as the node's own RAM, and memset on a Restart entry.
    const persists = safe && fieldFormulaReadsPrev(raw)
    const of = ownField('field', { persists })
    const a = f('a', 'a', 0), b = f('b', 'b', 0)
    const fin = srcField('fieldIn')
    ln(`  { /* FieldFormula: ${safe ? raw.replace(/\*\//g, '* /') : 'invalid formula — rendering blank' } */`)
    ln(`    float a=${a}, b=${b}; (void)a;(void)b;`)
    ln(`    float W=WIDTH, H=HEIGHT; (void)W;(void)H;`)
    ln(`    for(int _y=0;_y<HEIGHT;_y++) for(int _x=0;_x<WIDTH;_x++){`)
    ln(`      float x=(float)_x/(WIDTH-1>0?WIDTH-1:1),y=(float)_y/(HEIGHT-1>0?HEIGHT-1:1),px=_x,py=_y; (void)x;(void)y;(void)px;(void)py;`)
    ln(`      ${centeredCpp('cx', 'cy')}`)
    ln(`      float r=sqrtf(cx*cx+cy*cy),angle=atan2f(cy,cx); (void)cx;(void)cy;(void)r;(void)angle;`)
    ln(`      float fieldIn=${fin ? `${fin}[_y*WIDTH+_x]` : '0.0f'}; (void)fieldIn;`)
    if (persists) ln(`      float prev=${of}[_y*WIDTH+_x];`)
    ln(`      float _v=${formula};`)
    // NaN and the infinities are 0, as in the preview: constrain() would pass
    // NaN through (and `prev` would keep it) and take +inf to 1.
    ln(`      ${of}[_y*WIDTH+_x]=isfinite(_v)?constrain(_v,0.0f,1.0f):0.0f;}}`)
  },
  // The Noise node's own blocks (generative/noiseFieldCpp.ts), written to the
  // field buffer with no palette.
  FieldNoise({ id, p, ln: emitLine, f, sw, ownField, needsT, needsWrapX, needsWorley, needsSimplex }) {
    needsT.v = true
    const block: string[] = []
    const ln = (line: string) => { block.push(line) }
    const of = ownField()
    const shared = sharedNoiseType(fieldNoiseType(p.noiseType))
    emitNoiseVariantCpp(shared, {
      id, ln, f, of, seed: seedProp(p), worley: worleyMode(p.worleyMode), needsSimplex, needsWorley,
      speed: rateCpp(f('speed', 'speed', 0.25), NOISE_SPEED_MAX[shared]),
      scale: rateCpp(f('scale', 'scale', 0.3), NOISE_SCALE_MAX[shared]),
    })
    const wrapX = sw('wrapX', false)
    if (wrapX !== false) needsWrapX.v = true
    for (const line of wrapXBlockLines(block, of, wrapX)) emitLine(line)
    // Contrast, then shape, as the preview applies them; neither is emitted at rest.
    const contrast = noiseContrastOf(p.contrast)
    const shape = noiseShape(p.noiseShape)
    if (contrast !== 1 || shape !== 'plain') {
      const value = contrast !== 1 ? noiseContrastCpp(`${of}[_i]`, contrast) : `${of}[_i]`
      emitLine(`  for(int _i=0;_i<NUM_LEDS;_i++) ${of}[_i]=${noiseShapeCpp(shape, value)};`)
    }
  },
  SliceTiling({ node, id, p, ln, f, ownField, edges, needsT, needsLattice, globalLines }) {
    needsT.v = true
    needsLattice.v = true
    const of = ownField()
    // The Cell output costs a second field buffer, so it is written only when
    // a wire reads it (validateGraph prices it by the same rule). The preview
    // fills it either way; its pool makes that free.
    const cf = edges.some((e) => e.source === node.id && e.sourceHandle === 'cell') ? ownField('cell') : null
    const depth = Math.max(1, Math.min(3, Math.round(Number(p.depth ?? 2))))
    const pattern = resolveSlicePattern(p.preset ?? 'pinwheel', depth, p.bits, p.bitsB)
    globalLines.push(`static const uint8_t _bits_${id}[8] PROGMEM={${byteArray8(pattern.bits)}};`)
    globalLines.push(`static const uint8_t _bitsB_${id}[8] PROGMEM={${byteArray8(pattern.bitsB)}};`)
    const lattice = ['square', 'triangle'].includes(String(p.lattice)) ? String(p.lattice) : 'hex'
    const sides = lattice === 'hex' ? 6 : lattice === 'square' ? 4 : 3
    const radius = lattice === 'hex' ? '0.666666666667f' : lattice === 'square' ? '0.707106781187f' : '0.577350269190f'
    const finder = lattice === 'square' ? '_squareCell' : lattice === 'triangle' ? '_triCell' : '_hexCell'
    const dihedral = String(p.symmetry ?? 'dihedral') === 'dihedral' ? 'true' : 'false'
    ln(`  { /* SliceTiling: ${lattice}, depth ${depth} */`)
    ln(`    float _cells=constrain(${nanZeroCpp(f('cells', 'cells', 1))},0.5f,8.0f),_warp=constrain(${nanZeroCpp(f('warp', 'warp', 0))},-1.0f,1.0f);`)
    ln(`    float _morph=constrain(${nanZeroCpp(f('morph', 'morph', 0))},0.0f,1.0f),_edge=constrain(${nanZeroCpp(f('edge', 'edge', 0.03))},0.0f,0.5f);`)
    ln(`    float _split=constrain(0.5f+0.3f*_warp,0.2f,0.8f),_matrices[4][9]; _sliceBuildMatrices(_split,_matrices);`)
    ln(`    float _spin=${finiteOrCpp(f('spin', 'spin', 0))};`)
    const ph = speedPhaseCpp(ln, phaseTag(id), '_spin')
    ln(`    float _angle=-(${f('rotation', 'rotation', 0)}+${ph})*0.017453292519943f,_cr=cosf(_angle),_sr=sinf(_angle);`)
    ln(`    const int _sides=${sides}; const float _sector=6.283185307180f/_sides,_radius=${radius};`)
    ln(`    for(int _y=0;_y<HEIGHT;_y++) for(int _x=0;_x<WIDTH;_x++){`)
    ln(`      float _px=(_x+0.5f-WIDTH/2.0f)*_cells/WIDTH,_py=(_y+0.5f-HEIGHT/2.0f)*_cells/WIDTH;`)
    ln(`      float _rx=_cr*_px-_sr*_py,_ry=_sr*_px+_cr*_py; _LatticeCell _cell=${finder}(_rx,_ry);`)
    if (cf) ln(`      ${cf}[_y*WIDTH+_x]=_latticeCellValue(_cell.a,_cell.b,_cell.flipped,${seedProp(p)}u);`)
    if (lattice === 'hex') {
      ln(`      float _orient=-0.523598775598f;`)
    } else if (lattice === 'triangle') {
      ln(`      float _orient=_cell.flipped?-0.523598775598f:0.523598775598f;`)
    } else {
      ln(`      float _orient=0.0f;`)
    }
    ln(`      float _oc=cosf(_orient),_os=sinf(_orient),_lx=_oc*_cell.x-_os*_cell.y,_ly=_os*_cell.x+_oc*_cell.y;`)
    ln(`      _FanFold _fold=_fanFold(_lx,_ly,_sides,${dihedral});`)
    ln(`      float _sum=_fold.x/(_radius*cosf(_sector*0.5f)),_dif=_fold.y/(_radius*sinf(_sector*0.5f));`)
    ln(`      float _lambda[3]={1.0f-_sum,(_sum-_dif)*0.5f,(_sum+_dif)*0.5f}; int _leaf=_sliceWalk(_lambda,${depth},_matrices);`)
    ln(`      float _a=_sliceBit(_bits_${id},_leaf),_b=_sliceBit(_bitsB_${id},_leaf),_solid=_a*(1.0f-_morph)+_b*_morph;`)
    ln(`      float _inside=min(_lambda[0],min(_lambda[1],_lambda[2])); ${of}[_y*WIDTH+_x]=_solid*_sliceEdge(_inside,_edge); } }`)
  },
  Truchet({ node, id, p, ln, f, ownField, boolExpr, needsT, needsLatticeQ, needsTruchet }) {
    needsT.v = true
    needsLatticeQ.v = true
    needsTruchet.v = true
    const of = ownField()
    const lattice = truchetLattice(p.lattice)
    const motif = truchetMotif(p.motif, lattice)
    const latticeId = lattice === 'hex' ? 1 : 0
    const motifId = truchetMotifIndex(motif, lattice)
    const orientations = truchetOrientationCount(lattice, motif)
    const state = `_tr_${id}`
    ln(`  { /* Truchet: ${lattice}, ${motif} */`)
    ln(`    static uint32_t ${state}epoch=0; static bool ${state}prev=false; bool _reroll=${boolExpr(node.id, 'reroll')};`)
    ln(`    if(_reroll&&!${state}prev)${state}epoch++; ${state}prev=_reroll;`)
    ln(`    float _cells=constrain(${nanZeroCpp(f('cells', 'cells', 4))},0.5f,8.0f),_lineWidth=constrain(${nanZeroCpp(f('lineWidth', 'lineWidth', 0.08))},0.0f,0.5f);`)
    ln(`    float _scroll=constrain(${nanZeroCpp(f('scroll', 'scroll', 0))},-8.0f,8.0f),_rotation=constrain(${nanZeroCpp(f('rotation', 'rotation', 0))},-180.0f,180.0f);`)
    const ph = speedPhaseCpp(ln, phaseTag(id), '_scroll')
    // Integer kernel (shared/integerPatterns.ts): the floats run once a frame.
    for (const line of truchetFrameCpp(ph)) ln(`    ${line}`)
    ln(`    for(int _y=0;_y<HEIGHT;_y++) for(int _x=0;_x<WIDTH;_x++){`)
    for (const line of truchetPixelCpp(latticeId === 1, `(int)${state}epoch`, seedProp(p), orientations)) ln(`      ${line}`)
    ln(`      int32_t _d=_truchetDistanceQ12(${latticeId},${motifId},_lx,_ly,_orientation);`)
    ln(`      ${of}[_y*WIDTH+_x]=_truchetLineQ16(_d,_trW)*(1.0f/65536.0f); } }`)
  },
  // Closed-form geometry fields — exact same math as evalGeometryField in
  // ./evaluate.ts (no approximation gap, unlike inoise8-backed fields),
  // one dedicated block per formulaType baked at generation time (the
  // variant isn't wired, so there's nothing to branch on at runtime). See
  // docs/design/field-pipeline.md#nodes.
  GeometryField({ id, p, ln, f, ownField, needsT }) {
    needsT.v = true
    const of = ownField()
    const formulaType = String(p.formulaType ?? 'fibonacciSpiral')
    /*
     * Each knob is hoisted to a `float` local once per frame, not baked as
     * a literal, because they are property inputs now and a wired one is
     * only known at runtime. `f()` still emits a bare literal when nothing
     * is wired, so an untouched node compiles to what it always did; the
     * clamps moved from generation-time `Math.max` into emitted `fmaxf` so
     * a wired value is bounded the same way the evaluator bounds it.
     *
     * Hoisted above the pixel loops rather than inlined: the inner
     * expressions read a local instead of a constant, which costs the same
     * per pixel, and the derived ones (the spiral period) are computed
     * once a frame instead of once a pixel.
     */
    const speedMax = floatLit(GEOMETRY_FIELD_SPEED_MAX[formulaType] ?? 1)
    const emitSpd = () => {
      ln(`  float _spd=constrain(${nanZeroCpp(f('speed', 'speed', 0.3))},0.0f,1.0f)*${speedMax};`)
      const ph = speedPhaseCpp(ln, phaseTag(id), '_spd', '  ')
      ln(`  float _rot=${ph};`)
    }
    switch (formulaType) {
      case 'goldenTiling': {
        const invPhi = floatLit(1 / GOLDEN_RATIO)
        ln(`  { /* Geometry Field: goldenTiling */`)
        emitSpd()
        ln(`    float _dens=fmaxf(1.0f,${f('density', 'density', 12)}),_phase=${f('phase', 'phase', 0)};`)
        ln(`    for(int _y=0;_y<HEIGHT;_y++) for(int _x=0;_x<WIDTH;_x++){`)
        ln(`      ${centeredCpp('_cx', '_cy')}`)
        ln(`      float _r=sqrtf(_cx*_cx+_cy*_cy);`)
        ln(`      float _n=floorf(_r*_dens+_rot+_phase);`)
        ln(`      float _g=_n*${invPhi};`)
        ln(`      ${of}[_y*WIDTH+_x]=_g-floorf(_g);}}`)
        break
      }
      case 'lissajousField': {
        ln(`  { /* Geometry Field: lissajousField */`)
        emitSpd()
        ln(`    float _fa=fmaxf(1.0f,${f('freqA', 'freqA', 3)}),_fb=fmaxf(1.0f,${f('freqB', 'freqB', 2)});`)
        ln(`    float _thick=fmaxf(0.02f,${f('thickness', 'thickness', 0.1)});`)
        ln(`    for(int _y=0;_y<HEIGHT;_y++) for(int _x=0;_x<WIDTH;_x++){`)
        ln(`      ${centeredCpp('_cx', '_cy')}`)
        ln(`      float _minDSq=1e9f;`)
        ln(`      for(int _s=0;_s<${LISSAJOUS_FIELD_SAMPLES};_s++){`)
        ln(`        float _sp=((float)_s/${LISSAJOUS_FIELD_SAMPLES}.0f)*6.2831853f;`)
        ln(`        float _lx=sinf(_fa*_sp+_rot),_ly=sinf(_fb*_sp);`)
        ln(`        float _dx=_cx-_lx,_dy=_cy-_ly,_dSq=_dx*_dx+_dy*_dy;`)
        ln(`        if(_dSq<_minDSq)_minDSq=_dSq; }`)
        ln(`      ${of}[_y*WIDTH+_x]=constrain(1.0f-sqrtf(_minDSq)/_thick,0.0f,1.0f);}}`)
        break
      }
      case 'fibonacciSpiral':
      default: {
        const lnPhiLit = floatLit(Math.log(GOLDEN_RATIO))
        ln(`  { /* Geometry Field: fibonacciSpiral */`)
        emitSpd()
        ln(`    float _turns=fmaxf(1.0f,${f('turns', 'turns', 3)});`)
        ln(`    float _period=6.2831853f/_turns;`)
        ln(`    float _aSp=fmaxf(0.02f,${f('tightness', 'tightness', 0.15)});`)
        ln(`    float _bw=fmaxf(0.02f,${f('bandWidth', 'bandWidth', 0.25)});`)
        ln(`    for(int _y=0;_y<HEIGHT;_y++) for(int _x=0;_x<WIDTH;_x++){`)
        ln(`      ${centeredCpp('_cx', '_cy')}`)
        ln(`      float _r=sqrtf(_cx*_cx+_cy*_cy); if(_r<1e-4f)_r=1e-4f;`)
        ln(`      float _ang=atan2f(_cy,_cx);`)
        ln(`      float _phaseAtR=(3.14159265f/2.0f)*logf(_r/_aSp)/${lnPhiLit};`)
        ln(`      float _delta=fmodf(_ang+_rot-_phaseAtR,_period); if(_delta<0.0f)_delta+=_period;`)
        ln(`      if(_delta>_period/2.0f)_delta=_period-_delta;`)
        ln(`      ${of}[_y*WIDTH+_x]=constrain(1.0f-_delta/_bw,0.0f,1.0f);}}`)
        break
      }
    }
  },
  // turingStep's twin runs in the shared helper; the radii are baked because
  // `scales` and `baseRadius` are properties. The seed loop is evalTuringField's.
  TuringField({ node, id, p, ln, f, ownField, boolExpr, needsWorley, needsTuring, needsT }) {
    needsT.v = true
    needsWorley.v = true
    needsTuring.v = true
    const of = ownField()
    const radii = turingRadii(p.scales, p.baseRadius)
    const A = `_tf_${id}`
    ln(`  { /* Turing Field: radii ${radii.join(',')} */`)
    ln(`    static float ${A}a[NUM_LEDS], ${A}p[(WIDTH+1)*(HEIGHT+1)]; static const int ${A}r[${radii.length}]={${radii.join(',')}};`)
    ln(`    static uint32_t ${A}epoch=0; static bool ${A}prev=false, ${A}init=false; bool _reset=${boolExpr(node.id, 'reset')};`)
    ln(`    if(_reset&&!${A}prev){ ${A}epoch++; ${A}init=false; } ${A}prev=_reset;`)
    ln(`    if(!${A}init){ for(int _y=0;_y<HEIGHT;_y++) for(int _x=0;_x<WIDTH;_x++)`)
    ln(`      ${A}a[_y*WIDTH+_x]=_worleyHash(_x+(int)${A}epoch*31,_y-(int)${A}epoch*17,${seedProp(p)}u)*2.0f-1.0f; ${A}init=true; }`)
    // Speed is iterations a 60 fps frame, run for each whole frame owed.
    const frames = passStepFramesCpp(ln, `${phaseTag(id)}_steps`, passFramesCpp(ln, phaseTag(id)))
    ln(`    int _iters=max(1,min(${TURING_ITERATIONS_MAX},(int)floorf(${nanZeroCpp(f('speed', 'speed', 2))})))*${frames};`)
    ln(`    float _step=constrain(${nanZeroCpp(f('stepSize', 'stepSize', 0.05))},${floatLit(TURING_STEP_MIN)},${floatLit(TURING_STEP_MAX)});`)
    ln(`    for(int _it=0;_it<_iters;_it++) _turingStep(${A}a,${A}p,WIDTH,HEIGHT,${A}r,${radii.length},_step);`)
    ln(`    for(int _i=0;_i<NUM_LEDS;_i++) ${of}[_i]=constrain((${A}a[_i]+1.0f)*0.5f,0.0f,1.0f); }`)
  },
  WaveSim({ node, id, p, ln, f, sw, ownField, boolExpr, edges, floatExpr, needsT }) {
    needsT.v = true
    const wrapEdges = sw('wrapEdges', true), halfDuplex = p.halfDuplex === true
    const of = ownField()
    const trig = boolExpr(node.id, 'trigger')
    const speed = `max(1,min(12,(int)floorf(${nanZeroCpp(f('speed', 'speed', 4))})))`
    const dampL = `max(0.8f,min(0.999f,${nanZeroCpp(f('damping', 'damping', 0.985))}))`
    const impulseL = `max(0.1f,min(1.0f,${nanZeroCpp(f('impulse', 'impulse', 1))}))`
    const A = `_ws_${id}`
    // A wired Splash X or Y places every splash on that axis; an unwired one
    // keeps the five-point cycle, whose table and counter ship only while read.
    const wired = (port: string) => edges.some((e) => e.target === node.id && e.targetHandle === port)
    const sx = wired('splashX'), sy = wired('splashY'), cycles = !sx || !sy
    const at = (pulse: string) => `${sx ? '_wsSx' : `${A}px[${pulse}%5]`},${sy ? '_wsSy' : `${A}py[${pulse}%5]`}`
    ln(`  { // WaveSim`)
    ln(`    static float ${A}p[NUM_LEDS], ${A}c[NUM_LEDS], ${A}n[NUM_LEDS]; static bool ${A}prev=false, ${A}init=false;${cycles ? ` static uint8_t ${A}pulse=1;` : ''}`)
    if (!sx) ln(`    static const float ${A}px[5]={0.5f,0.26f,0.74f,0.34f,0.7f};`)
    if (!sy) ln(`    static const float ${A}py[5]={0.5f,0.34f,0.4f,0.76f,0.7f};`)
    if (sx) ln(`    float _wsSx=constrain(${nanZeroCpp(floatExpr(node.id, 'splashX', p, 'splashX', 0.5))},0.0f,1.0f);`)
    if (sy) ln(`    float _wsSy=constrain(${nanZeroCpp(floatExpr(node.id, 'splashY', p, 'splashY', 0.5))},0.0f,1.0f);`)
    ln(`    auto _wsInject_${id}=[&](float _sx,float _sy,float _amp){ float _cx=_sx*(WIDTH-1),_cy=_sy*(HEIGHT-1),_rad=max(1.5f,min(WIDTH,HEIGHT)*0.12f);`)
    ln(`      int _x0=max(0,(int)floorf(_cx-_rad-1.0f)),_x1=min(WIDTH-1,(int)ceilf(_cx+_rad+1.0f)); int _y0=max(0,(int)floorf(_cy-_rad-1.0f)),_y1=min(HEIGHT-1,(int)ceilf(_cy+_rad+1.0f));`)
    ln(`      for(int _y=_y0;_y<=_y1;_y++) for(int _x=_x0;_x<=_x1;_x++){ float _d=sqrtf((_x-_cx)*(_x-_cx)+(_y-_cy)*(_y-_cy)); float _f=max(0.0f,1.0f-_d/_rad); if(_f<=0.0f) continue; int _i=_y*WIDTH+_x; ${A}c[_i]=constrain(${A}c[_i]+_amp*_f*_f,-1.0f,1.0f); } };`)
    const next = cycles ? ` ${A}pulse++;` : ''
    ln(`    if(!${A}init){ for(int _i=0;_i<NUM_LEDS;_i++){ ${A}p[_i]=0; ${A}c[_i]=0; ${A}n[_i]=0; } _wsInject_${id}(${at('0')},${impulseL}); ${A}init=true; }`)
    ln(`    bool _tr=(${trig}); if(_tr&&!${A}prev){ _wsInject_${id}(${at(`${A}pulse`)},${impulseL});${next} } ${A}prev=_tr;`)
    // Speed is wave steps a 60 fps frame, run for each whole frame owed.
    const frames = passStepFramesCpp(ln, `${phaseTag(id)}_steps`, passFramesCpp(ln, phaseTag(id)))
    ln(`    int _wsIters=${speed}*${frames};`)
    ln(`    for(int _it=0;_it<_wsIters;_it++){`)
    ln(`      for(int _y=0;_y<HEIGHT;_y++){ int _ym=${pickCpp(wrapEdges, '((_y-1+HEIGHT)%HEIGHT)', 'max(_y-1,0)')}*WIDTH,_yp=${pickCpp(wrapEdges, '((_y+1)%HEIGHT)', 'min(_y+1,HEIGHT-1)')}*WIDTH,_yr=_y*WIDTH;`)
    ln(`        for(int _x=0;_x<WIDTH;_x++){ int _xm=${pickCpp(wrapEdges, '(_x-1+WIDTH)%WIDTH', 'max(_x-1,0)')},_xp=${pickCpp(wrapEdges, '(_x+1)%WIDTH', 'min(_x+1,WIDTH-1)')},_i=_yr+_x; float _avg=(${A}c[_ym+_x]+${A}c[_yp+_x]+${A}c[_yr+_xm]+${A}c[_yr+_xp])*0.5f; ${A}n[_i]=constrain((_avg-${A}p[_i])*${dampL},-1.0f,1.0f); } }`)
    ln(`      ::memcpy(${A}p,${A}c,sizeof(${A}p)); ::memcpy(${A}c,${A}n,sizeof(${A}c)); }`)
    ln(`    float _peak=0.0f; for(int _i=0;_i<NUM_LEDS;_i++) _peak=max(_peak,fabsf(${A}c[_i]));`)
    ln(`    if(_peak<0.002f){ _wsInject_${id}(${at(`${A}pulse`)},${impulseL}*0.6f);${next} }`)
    ln(`    for(int _i=0;_i<NUM_LEDS;_i++) ${of}[_i]=constrain(${halfDuplex ? `${A}c[_i]` : `fabsf(${A}c[_i])`}*1.5f,0.0f,1.0f); }`)
  },
  FluidSim({ node, id, p, ln, f, ownField, srcField, boolExpr, edges, needsFluid, needsT }) {
    needsFluid.v = true
    needsT.v = true
    // Each velocity output costs a field buffer, so it is written only when a wire reads it.
    const wired = (port: string) => edges.some((e) => e.source === node.id && e.sourceHandle === port)
    const dye = ownField(), ovx = wired('velocityX') ? ownField('velocityX') : null, ovy = wired('velocityY') ? ownField('velocityY') : null
    const fx = srcField('forceX'), fy = srcField('forceY')
    const A = `_fl_${id}`
    const buoy = Math.max(0, Math.min(1, Number(p.buoyancy ?? 0.5)))
    ln(`  { // Fluid`)
    ln(`    static float ${A}u[NUM_LEDS], ${A}v[NUM_LEDS], ${A}u0[NUM_LEDS], ${A}v0[NUM_LEDS], ${A}d[NUM_LEDS], ${A}d0[NUM_LEDS]; static bool ${A}pr=false;`)
    ln(`    float _px=constrain(${nanZeroCpp(f('injectX', 'injectX', 0.5))},0.0f,1.0f)*(WIDTH-1),_py=constrain(${nanZeroCpp(f('injectY', 'injectY', 0.85))},0.0f,1.0f)*(HEIGHT-1),_R=fmaxf(1.5f,fminf((float)WIDTH,(float)HEIGHT)*0.08f),_am=fmaxf(0.0f,${f('inject', 'inject', 0.6)});`)
    ln(`    bool _tr=(${boolExpr(node.id, 'trigger')});`)
    ln(`    if(_tr&&!${A}pr){ float _R2=_R*2.0f;`)
    ln(`      for(int _y=0;_y<HEIGHT;_y++) for(int _x=0;_x<WIDTH;_x++){ float _dx=_x-_px,_dy=_y-_py,_ds=sqrtf(_dx*_dx+_dy*_dy),_g=expf(-(_ds*_ds)/(_R2*_R2)); int _i=_y*WIDTH+_x; float _k=_ds>1e-6f?${floatLit(FLUID_PUFF_SPEED)}*_g/_ds:0.0f; ${A}d[_i]+=_g; ${A}u[_i]+=_dx*_k; ${A}v[_i]+=_dy*_k; } }`)
    ln(`    ${A}pr=_tr;`)
    // The puff is an edge, so it lands once; the inflow, forces and solver
    // are a frame's worth each, run for each whole 60 fps frame owed.
    const frames = passStepFramesCpp(ln, `${phaseTag(id)}_steps`, passFramesCpp(ln, phaseTag(id)))
    ln(`    int _it=constrain((int)floorf(${nanZeroCpp(f('quality', 'quality', 8))}),${FLUID_ITERATIONS_MIN},${FLUID_ITERATIONS_MAX});`)
    ln(`    for(int _st=0;_st<${frames};_st++){`)
    ln(`    for(int _y=0;_y<HEIGHT;_y++) for(int _x=0;_x<WIDTH;_x++){ float _dx=_x-_px,_dy=_y-_py,_g=expf(-(_dx*_dx+_dy*_dy)/(_R*_R)); int _i=_y*WIDTH+_x; ${A}d[_i]+=_am*_g; ${A}v[_i]-=${floatLit(FLUID_INJECT_VY)}*_am*_g; }`)
    ln(`    for(int _i=0;_i<NUM_LEDS;_i++){`)
    if (fx) ln(`      ${A}u[_i]+=(${fx}[_i]-0.5f)*2.0f*${floatLit(FLUID_FORCE_GAIN)};`)
    if (fy) ln(`      ${A}v[_i]+=(${fy}[_i]-0.5f)*2.0f*${floatLit(FLUID_FORCE_GAIN)};`)
    ln(`      ${A}v[_i]-=${floatLit(buoy * FLUID_BUOYANCY_GAIN, 6)}*${A}d[_i]; }`)
    // Viscosity and diffusion are skipped outright when fixed at zero.
    const active = (port: string) => edges.some((e) => e.target === node.id && e.targetHandle === port) || Number(p[port] ?? 0) > 0
    if (active('viscosity')) ln(`    _fluidViscosity(${A}u,${A}v,${A}u0,${A}v0,WIDTH,HEIGHT,_it,${f('viscosity', 'viscosity', 0)});`)
    ln(`    _fluidVelocity(${A}u,${A}v,${A}u0,${A}v0,WIDTH,HEIGHT,_it);`)
    if (active('diffusion')) ln(`    _fluidDiffuse(${A}d,${A}d0,WIDTH,HEIGHT,_it,${f('diffusion', 'diffusion', 0)});`)
    ln(`    _fluidDye(${A}d,${A}d0,${A}u,${A}v,WIDTH,HEIGHT,${f('dissipation', 'dissipation', 0.02)}); }`)
    const vel = (out: string | null, a: string) => (out ? ` ${out}[_i]=constrain(0.5f+${A}${a}[_i]*${floatLit(FLUID_VEL_OUT)},0.0f,1.0f);` : '')
    ln(`    for(int _i=0;_i<NUM_LEDS;_i++){ ${dye}[_i]=constrain(${A}d[_i],0.0f,1.0f);${vel(ovx, 'u')}${vel(ovy, 'v')} }`)
    ln(`  }`)
  },
  FractalField({ p, ln, f, sw, ownField }) {
    const of = ownField()
    const type = fractalType(p.fractalType)
    const [ox, oy] = FRACTAL_ORIGIN[type]
    const smooth = sw('smooth', true)
    ln(`  { // Fractal (${type})`)
    ln(`    int _it=constrain((int)floorf(${nanZeroCpp(f('iterations', 'iterations', 32))}),${FRACTAL_ITERATIONS_MIN},${FRACTAL_ITERATIONS_MAX});`)
    ln(`    float _zm=powf(2.0f,constrain(${nanZeroCpp(f('depth', 'depth', 0))},${floatLit(FRACTAL_DEPTH_MIN)},${floatLit(FRACTAL_DEPTH_MAX)})),_sc=${floatLit(FRACTAL_VIEW)}/_zm/(fminf((float)WIDTH,(float)HEIGHT)*0.5f);`)
    ln(`    float _a=${f('rotation', 'rotation', 0)}*0.017453293f,_co=cosf(_a),_si=sinf(_a);`)
    ln(`    float _cx=${floatLit(ox)}+${f('centerX', 'centerX', 0)},_cy=${floatLit(oy)}+${f('centerY', 'centerY', 0)};`)
    if (type === 'julia') ln(`    float _jr=${f('cRe', 'cRe', -0.8)},_ji=${f('cIm', 'cIm', 0.156)};`)
    ln(`    for(int _y=0;_y<HEIGHT;_y++) for(int _x=0;_x<WIDTH;_x++){`)
    ln(`      float _u=(_x+0.5f-WIDTH*0.5f)*_sc,_v=(_y+0.5f-HEIGHT*0.5f)*_sc;`)
    ln(`      float _zr0=_cx+_u*_co-_v*_si,_zi0=_cy+_u*_si+_v*_co,_val=0.0f;`)
    if (type === 'newton') {
      ln(`      float _zr=_zr0,_zi=_zi0;`)
      ln(`      for(int _n=1;_n<=_it;_n++){`)
      ln(`        float _2r=_zr*_zr-_zi*_zi,_2i=2.0f*_zr*_zi,_3r=_2r*_zr-_2i*_zi,_3i=_2r*_zi+_2i*_zr;`)
      ln(`        float _nr=_3r-1.0f,_ni=_3i,_dr=3.0f*_2r,_di=3.0f*_2i,_dn=_dr*_dr+_di*_di;`)
      ln(`        if(_dn<1e-12f) break;`)
      ln(`        _zr-=(_nr*_dr+_ni*_di)/_dn; _zi-=(_ni*_dr-_nr*_di)/_dn;`)
      ln(`        float _d0=(_zr-1.0f)*(_zr-1.0f)+_zi*_zi,_d1=(_zr+0.5f)*(_zr+0.5f)+(_zi-${floatLit(NEWTON_ROOT_Y, 6)})*(_zi-${floatLit(NEWTON_ROOT_Y, 6)}),_d2=(_zr+0.5f)*(_zr+0.5f)+(_zi+${floatLit(NEWTON_ROOT_Y, 6)})*(_zi+${floatLit(NEWTON_ROOT_Y, 6)});`)
      ln(`        int _rt=_d0<${floatLit(NEWTON_TOLERANCE2, 6)}?0:(_d1<${floatLit(NEWTON_TOLERANCE2, 6)}?1:(_d2<${floatLit(NEWTON_TOLERANCE2, 6)}?2:-1));`)
      ln(`        if(_rt>=0){ _val=(_rt+1.0f-(float)_n/_it)/3.0f; break; } }`)
    } else {
      const julia = type === 'julia'
      ln(`      float _zr=${julia ? '_zr0' : '0.0f'},_zi=${julia ? '_zi0' : '0.0f'},_kr=${julia ? '_jr' : '_zr0'},_ki=${julia ? '_ji' : '_zi0'};`)
      ln(`      for(int _n=1;_n<=_it;_n++){`)
      if (type === 'burningShip') ln(`        _zr=fabsf(_zr); _zi=fabsf(_zi);`)
      ln(`        float _t=_zr*_zr-_zi*_zi+_kr; _zi=2.0f*_zr*_zi+_ki; _zr=_t;`)
      ln(`        float _m2=_zr*_zr+_zi*_zi;`)
      ln(`        if(_m2>${floatLit(FRACTAL_BAILOUT2)}){ float _mu=${pickCpp(smooth, `_n+1.0f-logf(logf(sqrtf(_m2))*${floatLit(Math.LOG2E, 6)})*${floatLit(Math.LOG2E, 6)}`, '(float)_n')}; _val=constrain(_mu/_it,0.0f,1.0f); break; } }`)
    }
    ln(`      ${of}[_y*WIDTH+_x]=_val; } }`)
  },
  Automaton({ node, id, p, ln, f, ownField, boolExpr }) {
    const of = ownField()
    const type = automatonType(p.automatonType)
    const states = cyclicStates(p.states), threshold = cyclicThreshold(p.threshold)
    const A = `_am_${id}`
    const seed = seedProp(p)
    const top = Math.max(1, automatonStates(type, states) - 1)
    // Neighbour count of state `want` on the torus, for cyclic and Brian's Brain.
    const count = (want: string) => `int _nb=0; for(int _dy=-1;_dy<=1;_dy++) for(int _dx=-1;_dx<=1;_dx++){ if(!_dx&&!_dy) continue; if(${A}c[((_y+_dy+HEIGHT)%HEIGHT)*WIDTH+((_x+_dx+WIDTH)%WIDTH)]==${want}) _nb++; }`
    ln(`  { // Automaton (${type})`)
    ln(`    static uint8_t ${A}c[NUM_LEDS], ${A}n[NUM_LEDS]${type === 'life' ? `, ${A}p[NUM_LEDS]` : ''}; static bool ${A}init=false, ${A}pr=false; static uint32_t ${A}t=0, ${A}k=0; static float ${A}ow=1.0f;${type === 'life' ? ` static uint8_t ${A}s=0;` : ''}`)
    ln(`    auto _fill=[&](){ memset(${A}c,0,sizeof(${A}c)); ${A}k=0;`)
    if (type === 'elementary') ln(seed ? `      for(int _x=0;_x<WIDTH;_x++) ${A}c[_x]=random8()<128?1:0;` : `      ${A}c[WIDTH/2]=1;`)
    else if (type === 'cyclic') ln(`      for(int _i=0;_i<NUM_LEDS;_i++) ${A}c[_i]=random8(${states});`)
    else if (type === 'brianBrain') ln(`      for(int _i=0;_i<NUM_LEDS;_i++) ${A}c[_i]=random8()<38?2:0;`)
    else if (type === 'life') ln(`      ${A}s=0; for(int _i=0;_i<NUM_LEDS;_i++) ${A}c[_i]=random8()<${Math.round(LIFE_SEED_DENSITY * 256)}?1:0;`)
    ln(`    };`)
    ln(`    bool _rs=(${boolExpr(node.id, 'reset')});`)
    ln(`    if(!${A}init){ _fill(); ${A}init=true; ${A}t=millis(); } else if(_rs&&!${A}pr) _fill();`)
    ln(`    ${A}pr=_rs;`)
    // automatonStepDue: steps owed accumulate on the clock, one a frame at most.
    ln(`    float _sp=${finiteSpeed(f('speed', 'speed', 8))};`)
    ln(`    uint32_t _now=millis(); ${A}ow+=_sp*(float)(_now-${A}t)*0.001f; ${A}t=_now;`)
    ln(`    if(${A}ow>=${floatLit(AUTOMATON_STEP_DUE, 6)}){ ${A}ow=fminf(1.0f,${A}ow-1.0f); ${A}k++;`)
    if (type === 'elementary') {
      // The new row is built in the `n` scratch the other rules step into,
      // not a WIDTH array on the loop stack: a string's WIDTH is its length.
      ln(`      uint8_t _rule=(uint8_t)${isCppNumber(f('rule', 'rule', 90)) ? `constrain((int)floorf(${f('rule', 'rule', 90)}),0,255)` : `fminf(fmaxf(floorf(${f('rule', 'rule', 90)}),0.0f),255.0f)`};`)
      ln(`      for(int _x=0;_x<WIDTH;_x++) ${A}n[_x]=(_rule>>(${A}c[(_x-1+WIDTH)%WIDTH]*4+${A}c[_x]*2+${A}c[(_x+1)%WIDTH]))&1;`)
      ln(`      for(int _y=HEIGHT-1;_y>0;_y--) memmove(&${A}c[_y*WIDTH],&${A}c[(_y-1)*WIDTH],WIDTH);`)
      ln(`      memcpy(${A}c,${A}n,WIDTH); }`)
    } else if (type === 'cyclic') {
      ln(`      for(int _y=0;_y<HEIGHT;_y++) for(int _x=0;_x<WIDTH;_x++){ uint8_t _s=${A}c[_y*WIDTH+_x],_w=(_s+1)%${states}; ${count('_w')}`)
      ln(`        ${A}n[_y*WIDTH+_x]=_nb>=${threshold}?_w:_s; }`)
      ln(`      memcpy(${A}c,${A}n,sizeof(${A}c)); }`)
    } else if (type === 'life') {
      // The Game of Life pattern's generation, then its reseed once stagnant.
      for (const line of lifeGenerationCpp(`${A}c`, `${A}n`, `${A}p`, `${A}s`)) ln(line)
      ln(`      if(${A}s>${LIFE_STALE_LIMIT}){ _fill(); } }`)
    } else if (type === 'brianBrain') {
      ln(`      for(int _y=0;_y<HEIGHT;_y++) for(int _x=0;_x<WIDTH;_x++){ uint8_t _s=${A}c[_y*WIDTH+_x]; ${count('2')}`)
      ln(`        ${A}n[_y*WIDTH+_x]=_s==2?1:(_s==1?0:(_nb==2?2:0)); }`)
      ln(`      memcpy(${A}c,${A}n,sizeof(${A}c)); }`)
    } else {
      ln(`      float _pr=constrain(${nanZeroCpp(f('spawn', 'spawn', 0.5))},0.0f,1.0f)*${floatLit(SAND_SPAWN_RATE)};`)
      ln(`      for(int _x=0;_x<WIDTH;_x++) if(!${A}c[_x]&&${chance16Cpp('_pr')}) ${A}c[_x]=1;`)
      ln(`      for(int _y=HEIGHT-2;_y>=0;_y--) for(int _x=0;_x<WIDTH;_x++){ int _i=_y*WIDTH+_x; if(!${A}c[_i]) continue; int _b=_i+WIDTH;`)
      ln(`        if(!${A}c[_b]){ ${A}c[_b]=1; ${A}c[_i]=0; continue; }`)
      ln(`        int _f=((_x+_y+${A}k)&1)==0?-1:1;`)
      ln(`        for(int _q=0;_q<2;_q++){ int _d=_q?-_f:_f, _nx=_x+_d; if(_nx<0||_nx>=WIDTH||${A}c[_b+_d]) continue; ${A}c[_b+_d]=1; ${A}c[_i]=0; break; } }`)
      ln(`      int _top=0; for(int _x=0;_x<WIDTH;_x++) _top+=${A}c[_x]; if(_top*2>=WIDTH) memset(${A}c,0,sizeof(${A}c)); }`)
    }
    ln(`    for(int _i=0;_i<NUM_LEDS;_i++) ${of}[_i]=${A}c[_i]/${floatLit(top)}; }`)
  },
  FieldToFrame({ node, p, ln, f, ownBuf, srcField, paletteExpr, edges }) {
    const ob = ownBuf()
    const pal = paletteExpr(node.id, 'paletteIn', p)
    const src = srcField('field')
    const bright = f('brightness', 'brightness', 1)
    if (!src) {
      ln(`  fill_solid(${ob}, NUM_LEDS, CRGB::Black);`)
    } else {
      // Low and High remap as Field Levels does; at 0 and 1, unwired, they
      // are the identity and the sketch reads the field straight.
      const wired = (port: string) => edges.some((e) => e.target === node.id && e.targetHandle === port)
      const ranged = wired('low') || wired('high') || Number(p.low ?? 0) !== 0 || Number(p.high ?? 1) !== 1
      // NOWRAP, as the evaluator clamps: a field of 1 is the palette's last
      // colour. LINEARBLEND blends indexes 241–255 back towards entry 0.
      ln(`  { float _br=${finiteClampCpp(bright, '0.0f', '1.0f', ',')};`)
      if (ranged) ln(`    float _lo=${f('low', 'low', 0)},_hi=${f('high', 'high', 1)};`)
      const v = ranged ? fieldRangeCpp(`${src}[_i]`, '_lo', '_hi') : `${src}[_i]`
      ln(`    for(int _i=0;_i<NUM_LEDS;_i++)`)
      ln(`      ${ob}[_i]=ColorFromPalette(${pal},(uint8_t)(${v}*255),(uint8_t)(_br*255),LINEARBLEND_NOWRAP); }`)
    }
  },
  // The inverse of FieldToFrame: a 0–1 brightness field from a rendered
  // frame, by the conversion the evaluator uses (`pixelToField`).
  FrameToField({ p, ln, srcBuf, ownField }) {
    const of = ownField()
    const src = srcBuf('frame')
    if (!src) {
      ln(`  for(int _i=0;_i<NUM_LEDS;_i++) ${of}[_i]=0.0f;`)
    } else {
      ln(`  for(int _i=0;_i<NUM_LEDS;_i++) ${of}[_i]=${pixelToFieldCpp(`${src}[_i]`, frameToFieldConversion(p.conversion))};`)
    }
  },
  FieldMath({ p, ln, f, ownField, srcField }) {
    const of = ownField()
    const op = String(p.fieldOp ?? 'add')
    const sa = srcField('a'), sb = srcField('b')
    // An unwired B reads the B value, as the evaluator does.
    const av = sa ? `${sa}[_i]` : '0.0f', bv = sb ? `${sb}[_i]` : '_bv'
    let expr: string
    switch (op) {
      case 'subtract':   expr = `_a - _b`; break
      case 'multiply':   expr = `_a * _b`; break
      case 'mix':        expr = `_a * (1.0f - _t) + _b * _t`; break
      case 'min':        expr = `min(_a, _b)`; break
      case 'max':        expr = `max(_a, _b)`; break
      case 'difference': expr = `fabsf(_a - _b)`; break
      case 'add':
      default:           expr = `_a + _b`; break
    }
    // Only a known operation is named: the comment must not carry saved text.
    ln(`  { /* FieldMath: ${['subtract', 'multiply', 'mix', 'min', 'max', 'difference'].includes(op) ? op : 'add'} */`)
    if (op === 'mix') ln(`    float _t=constrain(${nanZeroCpp(f('t', 't', 0.5))},0.0f,1.0f);`)
    if (!sb) ln(`    float _bv=constrain(${nanZeroCpp(f('value', 'value', 0))},0.0f,1.0f);`)
    ln(`    for(int _i=0;_i<NUM_LEDS;_i++){`)
    ln(`      float _a=${av}, _b=${bv};`)
    ln(`      ${of}[_i]=constrain(${expr},0.0f,1.0f);}}`)
  },
  FieldLevels({ p, ln, f, sw, ownField, srcField }) {
    const of = ownField()
    const src = srcField('field')
    const steps = Math.max(1, Math.min(16, Math.round(Number(p.steps ?? 1))))
    const invert = sw('invert', false)
    ln(`  { /* FieldLevels */`)
    ln(`    float _low=${f('low', 'low', 0)},_high=${f('high', 'high', 1)};`)
    ln(`    for(int _i=0;_i<NUM_LEDS;_i++){ float _src=${src ? `${src}[_i]` : '0.0f'};`)
    ln(`      float _v=${fieldRangeCpp('_src', '_low', '_high')};`)
    if (steps >= 2) ln(`      _v=roundf(_v*${steps - 1}.0f)/${steps - 1}.0f;`)
    ln(`      ${of}[_i]=${pickCpp(invert, '1.0f-_v', '_v')}; } }`)
  },
  GradientField({ node, id, p, ln, f, ownField, edges, needsT }) {
    const of = ownField()
    const type = gradientType(p.gradientType)
    const repeat = gradientRepeat(Number(p.repeat ?? GRADIENT_REPEAT.default))
    const scrolls = gradientScrolls(edges.some((e) => e.target === node.id && e.targetHandle === 'speed'), p.speed)
    const wraps = gradientWraps(type, repeat, scrolls)
    // Pixels from the pivot, one unit on both axes (gradientField.ts).
    ln(`  { /* GradientField: ${type} */`)
    if (type !== 'radial') ln(`    float _ga=(${f('angle', 'angle', 0)})*0.017453292519943f;`)
    if (type === 'linear') ln(`    float _gca=cosf(_ga),_gsa=sinf(_ga),_gsp=fmaxf(1e-6f,fabsf(_gca)*(WIDTH-1)+fabsf(_gsa)*(HEIGHT-1));`)
    // Cast before multiplying: AVR's int is 16 bits, and a long string's square passes it.
    if (type === 'radial') ln(`    float _gsp=fmaxf(1e-6f,0.5f*sqrtf((float)(WIDTH-1)*(WIDTH-1)+(float)(HEIGHT-1)*(HEIGHT-1)));`)
    ln(`    float _gcx=${f('cx', 'cx', 0.5)}*(WIDTH-1),_gcy=${f('cy', 'cy', 0.5)}*(HEIGHT-1),_gof=${f('offset', 'offset', 0)},_grp=${floatLit(repeat)};`)
    let scroll = ''
    if (scrolls) {
      needsT.v = true
      ln(`    float _gsc=${rateCpp(f('speed', 'speed', 0), SPEED_MAX.GradientField)};`)
      scroll = `+${speedPhaseCpp(ln, phaseTag(id), '_gsc')}`
    }
    ln(`    for(int _y=0;_y<HEIGHT;_y++) for(int _x=0;_x<WIDTH;_x++){`)
    ln(`      float _dx=_x-_gcx,_dy=_y-_gcy;`)
    if (type === 'radial') ln(`      float _d=sqrtf(_dx*_dx+_dy*_dy)/_gsp;`)
    else if (type === 'angular') ln(`      float _d=(atan2f(_dy,_dx)-_ga)/6.283185307f+0.5f;`)
    else ln(`      float _d=(_dx*_gca+_dy*_gsa)/_gsp+0.5f;`)
    ln(`      float _v=(_d+_gof)*_grp${scroll};`)
    ln(wraps
      ? `      _v=fmodf(_v,1.0f); if(_v<0.0f)_v+=1.0f; ${of}[_y*WIDTH+_x]=_v;}}`
      : `      ${of}[_y*WIDTH+_x]=constrain(_v,0.0f,1.0f);}}`)
  },
  FieldBlur({ id, ln, f, ownField, srcField }) {
    const of = ownField()
    const src = srcField('field')
    if (!src) { ln(`  for(int _i=0;_i<NUM_LEDS;_i++) ${of}[_i]=0.0f; // FieldBlur: no input`); return }
    ln(`  { /* FieldBlur */`)
    ln(`    static float _fbT_${id}[NUM_LEDS];`)
    ln(`    int _r=(int)constrain(roundf(${nanZeroCpp(f('radius', 'radius', BLUR_RADIUS.default))}),${BLUR_RADIUS.min}.0f,${BLUR_RADIUS.max}.0f); float _span=2*_r+1;`)
    ln(`    for(int _y=0;_y<HEIGHT;_y++) for(int _x=0;_x<WIDTH;_x++){ float _s=0.0f; for(int _k=-_r;_k<=_r;_k++){ int _sx=_x+_k; _sx=_sx<0?0:(_sx>=WIDTH?WIDTH-1:_sx); _s+=${src}[_y*WIDTH+_sx]; } _fbT_${id}[_y*WIDTH+_x]=_s/_span; }`)
    ln(`    for(int _y=0;_y<HEIGHT;_y++) for(int _x=0;_x<WIDTH;_x++){ float _s=0.0f; for(int _k=-_r;_k<=_r;_k++){ int _sy=_y+_k; _sy=_sy<0?0:(_sy>=HEIGHT?HEIGHT-1:_sy); _s+=_fbT_${id}[_sy*WIDTH+_x]; } ${of}[_y*WIDTH+_x]=_s/_span; } }`)
  },
  // Keep in lockstep with the `ShapeField` evaluator: each kind's knobs are
  // locals only in its own block, and the spin's clock only when it can move.
  ShapeField({ node, id, p, ln, f, ownField, edges, needsSdf, needsT }) {
    needsSdf.v = true
    const of = ownField()
    const shape = (SHAPE_FIELD_KINDS as readonly string[]).includes(String(p.shape)) ? String(p.shape) : 'ellipse'
    const mode = ['distance', 'falloff'].includes(String(p.fieldMode)) ? String(p.fieldMode) : 'fill'
    const distance = mode !== 'fill'
    const softness = floatLit(Math.max(0, Number(p.softness ?? 0.1)))
    const range = floatLit(Math.max(1e-4, Number(p.range ?? 0.5)))
    const spins = edges.some((e) => e.target === node.id && e.targetHandle === 'spin') || Number(p.spin ?? 0) !== 0
    ln(`  { /* ShapeField: ${shape} ${mode} */`)
    ln(`    float _short=(float)${SIZING_SIDE_CPP},_size=fmaxf(1e-4f,${f('size', 'size', 0.3)}*_short);`)
    ln(`    float _cx=constrain(${nanZeroCpp(f('cx', 'cx', 0.5))},0.0f,1.0f)*(WIDTH-1)+0.5f,_cy=constrain(${nanZeroCpp(f('cy', 'cy', 0.5))},0.0f,1.0f)*(HEIGHT-1)+0.5f;`)
    if (spins) {
      needsT.v = true
      ln(`    float _spin=${finiteOrCpp(f('spin', 'spin', 0))};`)
      const ph = speedPhaseCpp(ln, phaseTag(id), '_spin')
      ln(`    float _ra=-(${f('rotation', 'rotation', 0)}+${ph})*0.017453292519943f,_cr=cosf(_ra),_sr=sinf(_ra);`)
    } else {
      ln(`    float _ra=-(${f('rotation', 'rotation', 0)})*0.017453292519943f,_cr=cosf(_ra),_sr=sinf(_ra);`)
    }
    if (shape === 'polygon') {
      ln(`    float _sides=fmaxf(3.0f,${f('sides', 'sides', 5)});`)
    } else if (shape === 'rose') {
      ln(`    float _petals=fmaxf(1.0f,${f('petals', 'petals', 5)});`)
    } else if (shape === 'superformula') {
      ln(`    float _m=fmaxf(1.0f,${f('symmetry', 'symmetry', 6)}),_n1=fmaxf(0.05f,${f('n1', 'n1', 0.3)});`)
      ln(`    float _n2=fmaxf(0.05f,${f('n2', 'n2', 0.3)}),_n3=fmaxf(0.05f,${f('n3', 'n3', 0.3)});`)
      ln(`    float _sfA=fmaxf(0.05f,${f('a', 'a', 1)}),_sfB=fmaxf(0.05f,${f('b', 'b', 1)});`)
    } else {
      ln(`    float _aspect=fmaxf(0.01f,${f('aspect', 'aspect', 1)});`)
    }
    if (distance) ln(`    float _range=${range}*_short;`)
    else ln(`    float _soft=${softness === '0.0f' ? softness : `${softness}*_short`};`)
    ln(`    for(int _y=0;_y<HEIGHT;_y++) for(int _x=0;_x<WIDTH;_x++){`)
    ln(`      float _dx=_x+0.5f-_cx,_dy=_y+0.5f-_cy,_lx=_dx*_cr-_dy*_sr,_ly=_dx*_sr+_dy*_cr;`)
    if (shape === 'rect') ln(`      float _sd=_sdfRect(_lx,_ly,_size*_aspect,_size);`)
    else if (shape === 'polygon') ln(`      float _sd=_sdfMorphPolygon(_lx,_ly,_sides,_size);`)
    else if (shape === 'rose') ln(`      float _sd=_sdfRose(_lx,_ly,_petals,_size);`)
    else if (shape === 'superformula') ln(`      float _sd=_sdfSuperformula(_lx,_ly,_m,_n1,_n2,_n3,_sfA,_sfB,_size);`)
    else ln(`      float _sd=_sdfEllipse(_lx,_ly,_size*_aspect,_size);`)
    if (mode === 'falloff') {
      ln(`      ${of}[_y*WIDTH+_x]=constrain(fmaxf(0.0f,_sd)/_range,0.0f,1.0f); } }`)
    } else if (distance) {
      ln(`      ${of}[_y*WIDTH+_x]=constrain(0.5f-_sd/(2.0f*_range),0.0f,1.0f); } }`)
    } else {
      ln(`      float _v=_soft<=0.0f?(_sd<=0.0f?1.0f:0.0f):constrain(0.5f-_sd/(2.0f*_soft),0.0f,1.0f);`)
      ln(`      ${of}[_y*WIDTH+_x]=_v*_v*(3.0f-2.0f*_v); } }`)
    }
  },
  // Field Transform (./fieldTransform.ts). A step the graph can never move is
  // left out: no push without an offset field, no turn while Angle and Spin
  // are unwired at 0, no zoom at an unwired 1, no tiles at an unwired 1 × 1,
  // and the read count is fixed here unless Tiles or Zoom is wired.
  FieldTransform({ node, id, p, ln, f, ownField, srcField, incoming, needsT }) {
    const of = ownField()
    const src = srcField('field'), dx = srcField('dx'), dy = srcField('dy')
    if (!src) { ln(`  for(int _i=0;_i<NUM_LEDS;_i++) ${of}[_i]=0.0f; // Field Transform: no input`); return }
    const wired = (port: string) => incoming.has(`${node.id}:${port}`)
    const value = (port: string, rest: number) => !wired(port) && Number(p[port] ?? rest) === rest ? null : f(port, port, rest)
    const edge = fieldEdgeMode(p.edgeMode)
    const bilinear = p.sampling !== 'nearest'
    const angle = value('angle', 0)
    const spinning = value('spin', 0) !== null
    const zoom = value('zoom', 1)
    const tilesX = value('tilesX', 1), tilesY = value('tilesY', 1)
    // Unwired, the read count is the preview's for these same values.
    const fixed = !wired('zoom') && !wired('tilesX') && !wired('tilesY')
    const samples = fixed
      ? fieldSamples(fieldTiles(Number(p.tilesX ?? 1)), fieldTiles(Number(p.tilesY ?? 1)), Math.max(FIELD_ZOOM.min, Math.min(FIELD_ZOOM.max, Number(p.zoom ?? 1))))
      : null
    if (!dx && !dy && angle === null && !spinning && zoom === null && tilesX === null && tilesY === null) {
      ln(`  memcpy(${of}, ${src}, sizeof(float) * NUM_LEDS); // Field Transform: no change`)
      return
    }
    ln(`  { /* Field Transform: ${edge}, ${bilinear ? 'bilinear' : 'nearest'} */`)
    let degrees = angle
    if (spinning) {
      needsT.v = true
      ln(`    float _ftSpin=${finiteOrCpp(f('spin', 'spin', 0))};`)
      const ph = speedPhaseCpp(ln, phaseTag(id), '_ftSpin')
      degrees = angle === null ? ph : `(${angle})+${ph}`
    }
    const kernel = fieldTransformCpp({
      src, out: of, dx, dy, strength: nanZeroCpp(f('strength', 'strength', 2)), degrees, zoom, tilesX, tilesY, samples, edge, bilinear,
    })
    for (const line of kernel.frame) ln(`    ${line}`)
    for (const line of kernel.loop) ln(`    ${line}`)
    ln('  }')
  },
  FieldSymmetry({ id, p, ln, f, ownField, srcField, needsT, needsSymmetry, needsAtan16, needsLatticeQ }) {
    needsT.v = true
    needsSymmetry.v = true
    needsAtan16.v = true
    needsLatticeQ.v = true
    const of = ownField()
    const src = srcField('field')
    if (!src) {
      ln(`  for(int _i=0;_i<NUM_LEDS;_i++) ${of}[_i]=0.0f; // FieldSymmetry: no input`)
      return
    }
    const group = wallpaperGroupIndex(p.group ?? 'p4m')
    const groupName = WALLPAPER_GROUPS[group]
    ln(`  { /* FieldSymmetry: ${groupName} */`)
    ln(`    float _spin=constrain(${nanZeroCpp(f('spin', 'spin', 0))},-360.0f,360.0f);`)
    const ph = speedPhaseCpp(ln, phaseTag(id), '_spin')
    // Integer kernel (shared/integerPatterns.ts): nearest source pixel.
    for (const line of wallpaperFrameCpp(nanZeroCpp(f('cells', 'cells', 2)), nanZeroCpp(f('rotation', 'rotation', 0)), ph, nanZeroCpp(f('offsetX', 'offsetX', 0)), nanZeroCpp(f('offsetY', 'offsetY', 0)))) ln(`    ${line}`)
    ln(`    for(int _y=0;_y<HEIGHT;_y++) for(int _x=0;_x<WIDTH;_x++){`)
    ln(`      int32_t _sx,_sy; _wallpaperSourceQ8(_x,_y,${group},_wpK,_wpCo,_wpSi,_wpOx,_wpOy,_sx,_sy);`)
    ln(`      ${of}[_y*WIDTH+_x]=${src}[constrain((_sy+128)>>8,0,HEIGHT-1)*WIDTH+constrain((_sx+128)>>8,0,WIDTH-1)]; } }`)
  },
}

// A seeded Automaton draws from a stream of its own (nodeRandomCpp.ts).
/** Automaton speed; a non-finite one is the preview's default of 8. */
function finiteSpeed(expr: string): string {
  const clamped = `constrain(${expr},${floatLit(AUTOMATON_SPEED_MIN)},${floatLit(AUTOMATON_SPEED_MAX)})`
  return isCppFinite(expr) ? clamped : `(isfinite(${expr}) ? ${clamped} : 8.0f)`
}

export const FIELD_EMITTERS: NodeEmitters = finiteWireEmitters(
  { ...FIELD_BASE_EMITTERS, Automaton: withOwnRandom(FIELD_BASE_EMITTERS.Automaton) }, ['Automaton:speed'],
)
