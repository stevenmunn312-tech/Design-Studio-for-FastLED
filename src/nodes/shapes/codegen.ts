import { finiteClampCpp, isCppNumber, nanZeroCpp, finiteOrCpp, finiteWireEmitters } from '../shared/finiteCpp'
import {
  textBlockLayout,
  textAlignMode,
  TEXT_LINE_GAP,
  textColumns,
  TEXT_SIZE,
  textSize,
  fontColumnCppType,
  fontColumnCppRead,
  textScrollPeriodCpp,
  textWrapSpanCpp,
  textLetterSpacing,
} from '../shared/font'
import { nodeTextFont } from '../shared/customFont'
import { asAnimatedImage, asImage, imageByte } from '../shared/image'
import { hexToRgb } from '../../state/palettes/polinePalette'
import { rateCpp, SPEED_MAX } from '../shared/speedRange'
import { phaseTag, speedPhaseCpp } from '../shared/speedClockCpp'
import { trailFadeCpp } from '../shared/trailFadeCpp'
import { POLAR_PIXEL_CPP, polarFrameCpp, wireframeEdgeCpp } from '../shared/integerPatterns'
import {
  resolveWireframeMesh,
  meshBoundingRadius,
  WIREFRAME_CAM_FAR,
  WIREFRAME_CAM_NEAR,
  WIREFRAME_FIT_MARGIN,
} from './wireframeModel'
import { pathTable } from './customPath'
import { gradientMixMode } from '../../state/palettes/hueMix'
import type { NodeEmitters } from '../../codegen/emitContext'
import { safeId, floatLit, pickCpp, whenCpp, type SwitchCpp } from '../../codegen/cppLiterals'
import { RING_ROUND } from '../../state/output/ledOutputForm'
import { hexCrgbCpp } from '../../codegen/colorControlCpp'
import {
  FOURIER_SCALE_MIN, FOURIER_SPEED_MAX, FOURIER_THICKNESS_MAX, FOURIER_THICKNESS_MIN,
  fourierOutline, fourierTable, fourierTableQ, fourierTableSize,
} from './fourierOutline'

// Shape's `size` and ClockDisplay's `radius` were tuned as raw pixel
// counts against a 16x16 matrix (graphEvaluator.ts's DEFAULT_W/DEFAULT_H).
// scaleWithMatrix (opt-in per node) scales that radius proportionally by the
// target matrix's shorter side, or a one-row strip's length (`sizingSide`),
// using the WIDTH/HEIGHT *macro names* (not baked JS numbers) so it tracks the
// supersampled render resolution — mirrors evaluate.ts's matrixSizeScale();
// keep the reference size (16) in sync. Returns `radiusExpr` unchanged when
// the toggle is off, so existing sketches generate byte-identical code.
function withMatrixScale(radiusExpr: string, p: Record<string, unknown>): string {
  return p.scaleWithMatrix ? `${radiusExpr}*(${SIZING_SIDE_CPP}/16.0f)` : radiusExpr
}

// Every character the Clock Display can print, in every mode (digits, the
// separators, and the AM/PM letters). Its glyph columns are pulled from the
// node's font when the sketch is generated; every font has them all.
const CLOCK_GLYPH_CHARS = '0123456789:.-AMP'

import { GAUGE_PEAK_FALL, GAUGE_Q_LIFT, gaugeDirection, gaugeSegments, gaugeStyle } from '../../state/evaluator/gauge'
import { ringTrackLeds } from '../../state/evaluator/stringTrack'

import { asSdVideoClip, SDV_HEADER_BYTES, SDV_MAX_SPEED, sdvFrameBytes, sdvPath } from '../../state/evaluator/sdVideo'
import { sanitizePin } from '../../codegen/hardwarePins'
import { SPI_BUS_CPP } from '../../codegen/helpers/spiBusCpp'
import { CLOCK_TIMER_MAX_SEC } from './clockTimer'
import { WIRED_TEXT_MAX, fontColCppName, fontCppHelper, fontCppMarker } from '../shared/fontCpp'
import { paletteBlendCpp } from '../shared/paletteLookup'
import { centerAxisCpp, clockCenterAxisCpp, lineAxisCpp, positionUnits, textAxisStartCpp, type TextAlign } from './positionUnits'
import { FLAT_PATH_ROW_CPP, SIZING_SIDE_CPP } from '../shared/stringCanvas'

/** The nine-copy loop of a wrapped shape or text: with Wrap wired and off, only the middle copy draws. */
function wrapCopiesCpp(wrap: SwitchCpp, loop: string): string {
  return typeof wrap === 'boolean' ? loop
    : loop.replace(/= ?0;/g, `=(${wrap})?0:1;`).replace(/< ?3;/g, `<((${wrap})?3:2);`)
}

const SHAPES_NODE_EMITTERS: NodeEmitters = {
  SDVideo({ nodes, props, id, f, ln, ownBuf, needsT, needsSdVideo, globalLines, p }) {
    const clip = asSdVideoClip(p.clip)
    if (!clip) {
      ln(`  fill_solid(${ownBuf()}, NUM_LEDS, CRGB::Black); // SD Video: no clip imported`)
      return
    }
    // A frame is read only when the clip reaches a new one; between reads
    // the buffer holds the last.
    const ob = ownBuf({ persists: true })
    needsT.v = true
    if (!needsSdVideo.v) {
      needsSdVideo.v = true
      // The SD Card part carries the bus; a graph without one still builds and
      // the deploy check says so, so fall back to the same S3 defaults it does.
      const sd = nodes.find((n) => n.data.nodeType === 'SDCard')
      const bus = sd ? props(sd) : {}
      globalLines.push(
        `#if defined(ESP32)`,
        `#include <SD.h>`,
        `#include <SPI.h>`,
        `#define SDV_CS   ${sanitizePin(bus.sdCsPin, 10)}`,
        `#define SDV_SCK  ${sanitizePin(bus.sdSckPin, 12)}`,
        `#define SDV_MISO ${sanitizePin(bus.sdMisoPin, 13)}`,
        `#define SDV_MOSI ${sanitizePin(bus.sdMosiPin, 11)}`,
        SPI_BUS_CPP,
        `static bool _sdvReady = false;`,
        `static bool _sdvMount() {`,
        // The card reads, so it brings its MISO even if a panel began the bus first.
        `  _spiBusBegin(SDV_SCK, SDV_MISO, SDV_MOSI);`,
        `  if (SD.begin(SDV_CS, SPI, 20000000)) return true;`,
        `  return SD.begin(SDV_CS, SPI, 4000000);`,
        `}`,
        `#endif`,
        ``,
      )
      // The mount itself is the generator's, after every other part's setup:
      // a panel or touch chip select still floating on this bus can answer
      // the card's first commands and fail the mount.
    }
    const A = `_sv_${id}`
    const path = sdvPath(clip.name)
    const fb = sdvFrameBytes(clip.w, clip.h)
    const loop = p.loop !== false
    ln(`  { // SD Video ${path} (${clip.w}x${clip.h}, ${clip.fps} fps, ${clip.frames} frames)`)
    ln(`#if defined(ESP32)`)
    ln(`    static File ${A}f; static bool ${A}tried=false, ${A}ok=false; static int32_t ${A}last=-1;`)
    ln(`    if(!${A}tried&&_sdvReady){ ${A}tried=true; ${A}f=SD.open("${path}");`)
    ln(`      if(${A}f){ uint8_t _h[${SDV_HEADER_BYTES}]; ${A}ok=${A}f.read(_h,${SDV_HEADER_BYTES})==${SDV_HEADER_BYTES}&&_h[0]=='S'&&_h[1]=='D'&&_h[2]=='V'&&_h[3]=='1'`)
    ln(`        &&(_h[4]|(_h[5]<<8))==${clip.w}&&(_h[6]|(_h[7]<<8))==${clip.h}&&(_h[10]|((uint32_t)_h[11]<<8)|((uint32_t)_h[12]<<16)|((uint32_t)_h[13]<<24))==${clip.frames}u; } }`)
    ln(`    if(${A}ok){`)
    ln(`      float _sp=constrain(${finiteOrCpp(f('speed', 'speed', 1), '1.0f')},0.0f,${floatLit(SDV_MAX_SPEED)});`)
    // Clip seconds are integrated, so a change of speed carries on from here.
    const clipPh = speedPhaseCpp(ln, phaseTag(id), '_sp', '      ')
    ln(`      uint32_t _fi=(uint32_t)(fmaxf(${clipPh},0.0f)*${floatLit(clip.fps)});`)
    ln(loop
      ? `      _fi=_fi%${clip.frames}u;`
      : `      if(_fi>${clip.frames - 1}u) _fi=${clip.frames - 1}u;`)
    ln(`      if((int32_t)_fi!=${A}last){ ${A}last=(int32_t)_fi;`)
    ln(`        if constexpr(${clip.w}==WIDTH&&${clip.h}==HEIGHT){`)
    ln(`          ${A}f.seek(${SDV_HEADER_BYTES}+(uint32_t)_fi*${fb}u); ${A}f.read((uint8_t*)${ob},${fb});`)
    ln(`        } else {`)
    ln(`          static uint8_t ${A}row[${clip.w * 3}];`)
    ln(`          for(int _y=0;_y<HEIGHT;_y++){ int _sy=min(${clip.h - 1},_y*${clip.h}/HEIGHT);`)
    ln(`            ${A}f.seek(${SDV_HEADER_BYTES}+(uint32_t)_fi*${fb}u+(uint32_t)_sy*${clip.w * 3}u); ${A}f.read(${A}row,${clip.w * 3});`)
    ln(`            for(int _x=0;_x<WIDTH;_x++){ int _sx=min(${clip.w - 1},_x*${clip.w}/WIDTH); ${ob}[_y*WIDTH+_x]=CRGB(${A}row[_sx*3],${A}row[_sx*3+1],${A}row[_sx*3+2]); } }`)
    ln(`        }`)
    ln(`      }`)
    ln(`    }`)
    ln(`#endif`)
    ln(`  }`)
  },
  Gauge({ node, id, p, ln, f, ownBuf, seedFrom, paletteExpr }) {
    const ob = ownBuf()
    const style = gaugeStyle(p.gaugeStyle), dir = gaugeDirection(p.direction)
    const segments = gaugeSegments(p.segments)
    const hold = Number(p.peakHold ?? 0) > 0 ? Number(p.peakHold) : 0
    const thickness = Math.max(0, Math.min(1, Number(p.thickness ?? 1)))
    const ring = style === 'ring' || style === 'arc'
    const leds = ringTrackLeds(p.ringLeds)
    const arcStart = Number(p.arcStart ?? 0)
    const arcSweep = style === 'ring' ? 360 : Math.max(1, Math.min(360, Number(p.arcSweep ?? 270)))
    const pal = paletteExpr(node.id, 'paletteIn', p)
    const A = `_gg_${id}`
    ln(`  { // Gauge (${style})`)
    ln(`    ${seedFrom('base')}`)
    ln(`    float _v=constrain(${nanZeroCpp(f('value', 'value', 0.6))},0.0f,1.0f);`)
    if (hold) {
      // A hardware timer, as the preview's elapsedT: whole millis(), so
      // Master Speed and the animation clock's wrap never touch the hold.
      ln(`    static float ${A}pk=0.0f; static uint32_t ${A}ts=0,${A}ls=0; static bool ${A}in=false; uint32_t _gn=millis();`)
      ln(`    if(!${A}in){ ${A}pk=_v; ${A}ts=_gn; ${A}ls=_gn; ${A}in=true; } float _dt=(_gn-${A}ls)/1000.0f; ${A}ls=_gn;`)
      ln(`    if(_v>=${A}pk){ ${A}pk=_v; ${A}ts=_gn; } else if(_gn-${A}ts>${Math.round(hold * 1000)}u) ${A}pk=fmaxf(_v,${A}pk-${floatLit(GAUGE_PEAK_FALL)}*_dt);`)
      ln(`    float _pk=${A}pk;`)
    } else ln(`    float _pk=-1.0f;`)
    ln(`    auto _cell=[&](int _ix,float _st,float _sp,float _fr,int _k,int _n){`)
    if (style === 'dot') ln(`      float _cv=constrain(1.0f-fabsf(_v*(_n-1)-_k),0.0f,1.0f);`)
    else if (segments > 0) ln(`      int _s=min(${segments - 1},(int)floorf(_fr*${segments})); float _cv=_s<(int)floorf(_v*${segments}+0.5f)?1.0f:0.0f;`)
    else ln(`      float _cv=constrain((_v-_st)/_sp,0.0f,1.0f);`)
    ln(`      bool _mk=_pk>=0.0f&&((_pk>=_st&&_pk<_st+_sp)||(_pk>=1.0f&&_st+_sp>=0.999999999f));`)
    ln(`      uint8_t _q=_mk?255:(uint8_t)fminf(255.0f,_cv*255.0f+${floatLit(GAUGE_Q_LIFT)}); if(!_q) return;`)
    ln(`      CRGB _c=ColorFromPalette(${pal},(uint8_t)(_fr*255.0f),255,${paletteBlendCpp('amount')}), _b=${ob}[_ix];`)
    ln(`      ${ob}[_ix]=CRGB((uint8_t)(_b.r+((int)_c.r-(int)_b.r)*_q/255),(uint8_t)(_b.g+((int)_c.g-(int)_b.g)*_q/255),(uint8_t)(_b.b+((int)_c.b-(int)_b.b)*_q/255)); };`)
    if (ring) {
      ln(`    static uint16_t ${A}ix[${leds}]; static bool ${A}init=false;`)
      ln(`    if(!${A}init){ float _cx=(WIDTH-1)/2.0f,_cy=(HEIGHT-1)/2.0f,_rad=min(_cx,_cy);`)
      ln(`      for(int _k=0;_k<${leds};_k++){ float _th=_k*6.2831853f/${leds}; int _x=constrain((int)floorf(_cx+_rad*sinf(_th)+${floatLit(RING_ROUND)}),0,WIDTH-1), _y=constrain((int)floorf(_cy-_rad*cosf(_th)+${floatLit(RING_ROUND)}),0,HEIGHT-1); ${A}ix[_k]=_y*WIDTH+_x; }`)
      ln(`      ${A}init=true; }`)
      ln(`    float _stp=360.0f/${leds},_sw=${floatLit(arcSweep)};`)
      ln(`    for(int _k=0;_k<${leds};_k++){ float _off=fmodf(fmodf(_k*_stp-${floatLit(arcStart)},360.0f)+360.0f,360.0f); if(_off>=_sw) continue;`)
      ln(`      _cell(${A}ix[_k],_off/_sw,_stp/_sw,fminf(1.0f,(_off+_stp*0.5f)/_sw),_k,${leds}); } }`)
    } else {
      const horizontal = dir === 'right' || dir === 'left'
      const N = horizontal ? 'WIDTH' : 'HEIGHT', cross = horizontal ? 'HEIGHT' : 'WIDTH'
      const kk = dir === 'right' ? '_x' : dir === 'left' ? '(WIDTH-1-_x)' : dir === 'down' ? '_y' : '(HEIGHT-1-_y)'
      ln(`    float _lim=fmaxf(0.5f,${floatLit(thickness)}*${cross}*0.5f);`)
      ln(`    for(int _y=0;_y<HEIGHT;_y++) for(int _x=0;_x<WIDTH;_x++){ if(fabsf(${horizontal ? '_y' : '_x'}+0.5f-${cross}*0.5f)>_lim) continue;`)
      ln(`      int _kk=${kk}; _cell(_y*WIDTH+_x,(float)_kk/${N},1.0f/${N},(_kk+0.5f)/${N},_kk,${N}); } }`)
    }
  },
  SolidColor({ ln, channelColor, ownBuf }) {
    const ob = ownBuf()
    const color = channelColor('color', 255, 0, 128)
    ln(`  fill_solid(${ob}, NUM_LEDS, ${color});`)
  },
  Line({ p, ln, f, channelColor, ownBuf, seedFrom }) {
    const ob = ownBuf()
    const colorE = channelColor('color', 0, 200, 255)
    // Pixel centres either way: at 0–1, 0 is the first pixel and 1 the last.
    const units = positionUnits(p.units)
    const x1 = lineAxisCpp(nanZeroCpp(f('x1', 'x1', 0)), units, 'WIDTH'), y1 = lineAxisCpp(nanZeroCpp(f('y1', 'y1', 0)), units, 'HEIGHT')
    const x2 = lineAxisCpp(nanZeroCpp(f('x2', 'x2', 1)), units, 'WIDTH'), y2 = lineAxisCpp(nanZeroCpp(f('y2', 'y2', 1)), units, 'HEIGHT')
    // drawLineSegment's sum: each pixel once, by its distance to the segment.
    ln(`  { ${seedFrom('base')}`)
    ln(`    float _x0 = ${x1}, _y0 = ${y1}, _x1 = ${x2}, _y1 = ${y2}, _hw = fmaxf(0.5f, ${f('thickness', 'thickness', 1)}) * 0.5f;`)
    ln(`    float _vx = _x1 - _x0, _vy = _y1 - _y0, _l2 = _vx * _vx + _vy * _vy, _re = _hw + 1.0f;`)
    ln(`    int _xa = max(0, (int)floorf(fminf(_x0, _x1) - _re)), _xb = min(WIDTH - 1, (int)ceilf(fmaxf(_x0, _x1) + _re));`)
    ln(`    int _ya = max(0, (int)floorf(fminf(_y0, _y1) - _re)), _yb = min(HEIGHT - 1, (int)ceilf(fmaxf(_y0, _y1) + _re));`)
    ln(`    for (int _y = _ya; _y <= _yb; _y++) for (int _x = _xa; _x <= _xb; _x++) {`)
    ln(`      float _u = _l2 > 0.0f ? constrain(((_x - _x0) * _vx + (_y - _y0) * _vy) / _l2, 0.0f, 1.0f) : 0.0f;`)
    ln(`      float _dx = _x - (_x0 + _vx * _u), _dy = _y - (_y0 + _vy * _u);`)
    ln(`      float _cov = constrain(_hw + 0.5f - sqrtf(_dx * _dx + _dy * _dy), 0.0f, 1.0f);`)
    ln(`      if (_cov <= 0.0f) continue; CRGB _add = ${colorE}; _add.nscale8((uint8_t)(_cov * 255.0f)); ${ob}[_y * WIDTH + _x] += _add; } }`)
  },
  // Bundled shape: rect / ellipse / regular polygon, filled (fill colour)
  // and/or outlined (edge colour, thickness), over-composited with AA.
  // Fractional `sides` blends floor/ceil polygon SDFs for a seamless morph.
  // SDF maths comes from the same helper family as Shape Field.
  Shape({ node, p, ln, f, sw, ownBuf, seedFrom, incoming, colorExpr, needsSdf }) {
    needsSdf.v = true
    const ob = ownBuf()
    const shape = ['rect', 'ellipse'].includes(String(p.shape)) ? String(p.shape) : 'polygon'
    const cx = Number(p.cx ?? 0.5), cy = Number(p.cy ?? 0.5)
    const size = Math.max(0.5, Number(p.size ?? 6))
    const aspect = shape === 'polygon' ? 1 : Math.max(0.01, Number(p.aspect ?? 1))
    const rot = Number(p.rotation ?? 0)
    const thick = Math.max(0, Number(p.thickness ?? 1.5))
    const filled = sw('filled', true), wrap = sw('wrap', false)
    const fillE = incoming.get(`${node.id}:fill`) ? colorExpr(node.id, 'fill') : hexCrgbCpp(p.fill, 0xff3080)
    const edgeE = incoming.get(`${node.id}:edge`) ? colorExpr(node.id, 'edge') : hexCrgbCpp(p.edge, 0x00e0ff)
    const units = positionUnits(p.units)
    const emitShapePass = (cxExpr: string, cyExpr: string, indent: string) => {
      ln(`${indent}for(int _y=0;_y<HEIGHT;_y++) for(int _x=0;_x<WIDTH;_x++){`)
      ln(`${indent}  float _dx=(_x+0.5f)-${cxExpr},_dy=(_y+0.5f)-${cyExpr},_lx=_dx*_cr-_dy*_sr,_ly=_dx*_sr+_dy*_cr,_sd;`)
      if (shape === 'rect') {
        ln(`${indent}  _sd=_sdfRect(_lx,_ly,_size*_aspect,_size);`)
      } else if (shape === 'ellipse') {
        ln(`${indent}  _sd=_sdfEllipse(_lx,_ly,_size*_aspect,_size);`)
      } else {
        ln(`${indent}  _sd=_sdfMorphPolygon(_lx,_ly,_sides,_size);`)
      }
      ln(`${indent}  float _fc=${pickCpp(filled, 'constrain(0.5f-_sd,0.0f,1.0f)', '0.0f')};`)
      // No outline at all at thickness 0, as the preview draws none.
      ln(`${indent}  float _ec=_th>0.0f?constrain(_th*0.5f+0.5f-fabsf(_sd),0.0f,1.0f):0.0f;`)
      ln(`${indent}  float _al=max(_fc,_ec); if(_al<=0.0f) continue;`)
      ln(`${indent}  CRGB _col=_fill; nblend(_col,_edge,(uint8_t)(_ec*255.0f)); nblend(${ob}[_y*WIDTH+_x],_col,(uint8_t)(_al*255.0f)); }`)
    }
    ln(`  { ${seedFrom('base')}`)
    ln(`    float _size=${withMatrixScale(`max(0.5f,${nanZeroCpp(f('size', 'size', size))})`, p)},_aspect=max(0.01f,${nanZeroCpp(f('aspect', 'aspect', aspect))}),_ra=-(${nanZeroCpp(f('rotation', 'rotation', rot))})*0.01745329f,_cr=cosf(_ra),_sr=sinf(_ra);`)
    ln(`    CRGB _fill=${fillE},_edge=${edgeE};`)
    ln(`    float _th=max(0.0f,${nanZeroCpp(f('thickness', 'thickness', thick))});`)
    // The extent only sets the off-edge margin of an unwrapped 0–1 position.
    const margined = units === 'normalized' && wrap !== true
    if (margined && shape === 'polygon') {
      ln(`    float _extentX=_size+_th*0.5f,_extentY=_size+_th*0.5f;`)
    } else if (margined) {
      ln(`    float _ax=max(0.01f,_size*_aspect),_ay=max(0.01f,_size);`)
      ln(`    float _extentX=_ax*fabsf(_cr)+_ay*fabsf(_sr)+_th*0.5f,_extentY=_ax*fabsf(_sr)+_ay*fabsf(_cr)+_th*0.5f;`)
    }
    if (shape === 'polygon') ln(`    float _sides=max(3.0f,(float)(${f('sides', 'sides', 5)}));`)
    ln(`    float _cxv=${nanZeroCpp(f('cx', 'cx', cx))},_cyv=${nanZeroCpp(f('cy', 'cy', cy))};`)
    if (margined) ln(`    float _mx=_extentX+1.0f,_my=_extentY+1.0f;`)
    const centre = (value: string, size: string, margin: string) =>
      pickCpp(wrap, centerAxisCpp(value, units, size, margin, true), centerAxisCpp(value, units, size, margin, false))
    ln(`    float _cx=${centre('_cxv', 'WIDTH', '_mx')},_cy=${centre('_cyv', 'HEIGHT', '_my')};`)
    if (wrap !== false) {
      ln(`    float _wrapX[3]={-(float)WIDTH,0.0f,(float)WIDTH};`)
      ln(`    float _wrapY[3]={-(float)HEIGHT,0.0f,(float)HEIGHT};`)
      ln(`    ${wrapCopiesCpp(wrap, 'for(int _wy=0;_wy<3;_wy++) for(int _wx=0;_wx<3;_wx++){')}`)
      ln(`      float _wcx=_cx+_wrapX[_wx],_wcy=_cy+_wrapY[_wy];`)
      emitShapePass('_wcx', '_wcy', '      ')
      ln(`    }`)
    } else {
      emitShapePass('_cx', '_cy', '    ')
    }
    ln(`  }`)
  },
  Path({ node, id, p, ln, f, channelColor, ownBuf, seedFrom, edges, needsT }) {
    const ob = ownBuf()
    const wired = (port: string) => edges.some((e) => e.target === node.id && e.targetHandle === port)
    const colorE = channelColor('color', 255, 220, 80)
    const shape = String(p.pathShape ?? 'circle')
    const scale = Number(p.scale ?? 0.8)
    const thickness = Number(p.thickness ?? 1.25)
    const tExpr = f('t', 't', 0)
    let pathExpr = `float _px = cosf(_ang), _py = sinf(_ang);`
    if (shape === 'heart') {
      pathExpr = `float _px = 16.0f * powf(sinf(_ang), 3.0f) / 18.0f; float _py = (13.0f*cosf(_ang)-5.0f*cosf(_ang*2.0f)-2.0f*cosf(_ang*3.0f)-cosf(_ang*4.0f)) / 18.0f;`
    } else if (shape === 'lissajous') {
      pathExpr = `float _px = sinf(_ang + 1.5707963f), _py = sinf(_ang * 2.0f);`
    } else if (shape === 'rose') {
      pathExpr = `float _pr = cosf(_ang * 4.0f); float _px = _pr * cosf(_ang), _py = _pr * sinf(_ang);`
    }
    // A custom, star, square or infinity outline is baked as a resampled
    // polyline and walked with the same linear interpolation as
    // customPathPoint; invalid custom text is the circle.
    const table = pathTable(shape, p.customPoints)
    ln(`  { ${seedFrom('base')}`)
    // T wraps (a turn fraction); unwired, Speed moves the point on from it,
    // and a Speed fixed at 0 ships no clock.
    let turn = tExpr
    if (!wired('t') && (wired('speed') || Number(p.speed ?? 0.25) !== 0)) {
      needsT.v = true
      ln(`    float _spd = ${finiteOrCpp(f('speed', 'speed', 0.25))};`)
      turn = `${tExpr} + ${speedPhaseCpp(ln, phaseTag(id), '_spd')}`
    }
    ln(`    float _tt = ${turn}; _tt -= floorf(_tt);`)
    if (table) {
      const T = `_pp_${id}`
      const rows = table.map((pt) => `{${floatLit(pt.x, 6)},${floatLit(pt.y, 6)}}`)
      ln(`    static const float ${T}[${table.length}][2] PROGMEM = {${rows.join(',')}};`)
      ln(`    float _u = _tt * ${table.length}.0f; int _i0 = ((int)_u) % ${table.length}, _i1 = (_i0 + 1) % ${table.length}; float _fr = _u - floorf(_u);`)
      ln(`    float _ax = pgm_read_float_near(&${T}[_i0][0]), _ay = pgm_read_float_near(&${T}[_i0][1]);`)
      ln(`    float _px = _ax + (pgm_read_float_near(&${T}[_i1][0]) - _ax) * _fr, _py = _ay + (pgm_read_float_near(&${T}[_i1][1]) - _ay) * _fr;`)
    } else {
      ln(`    float _ang = _tt * 6.2831853f;`)
      ln(`    ${pathExpr}`)
    }
    ln(`    float _rad = max(0.25f, ${nanZeroCpp(f('thickness', 'thickness', thickness))} * 0.5f);`)
    ln(`    float _ext = max(0.0f, (float)${SIZING_SIDE_CPP} * 0.5f * ${f('scale', 'scale', scale)} - _rad);`)
    ln(`    float _sx = (WIDTH - 1) * 0.5f + _px * _ext;`)
    // One row runs flat (flatPathRow): the point sweeps the strip on the row's middle.
    ln(`    float _sy = ${FLAT_PATH_ROW_CPP} ? 0.5f : (HEIGHT - 1) * 0.5f - _py * _ext;`)
    ln(`    int _x0 = max(0, (int)floorf(_sx - _rad - 1.0f)), _x1 = min(WIDTH - 1, (int)ceilf(_sx + _rad + 1.0f));`)
    ln(`    int _y0 = max(0, (int)floorf(_sy - _rad - 1.0f)), _y1 = min(HEIGHT - 1, (int)ceilf(_sy + _rad + 1.0f));`)
    ln(`    for (int _y = _y0; _y <= _y1; _y++) for (int _x = _x0; _x <= _x1; _x++) {`)
    ln(`      float _dx = (_x + 0.5f) - _sx, _dy = (_y + 0.5f) - _sy;`)
    ln(`      float _cov = constrain(_rad + 0.5f - sqrtf(_dx * _dx + _dy * _dy), 0.0f, 1.0f);`)
    ln(`      if (_cov <= 0.0f) continue; CRGB _add = ${colorE}; _add.nscale8((uint8_t)(_cov * 255.0f)); ${ob}[_y * WIDTH + _x] += _add; } }`)
  },
  // The coefficient table is computed in TypeScript and baked as numbers;
  // the per-frame sum and the drawing order are evalFourierEpicycles'.
  FourierEpicycles({ sw, node, id, p, ln, f, channelColor, ownBuf, seedFrom, needsT, needsFourier, edges }) {
    needsT.v = true
    needsFourier.v = true
    const ob = ownBuf()
    const outline = fourierOutline(p.outline)
    const harmonicsWired = edges.some((e) => e.target === node.id && e.targetHandle === 'harmonics')
    const size = fourierTableSize(p.maxHarmonics ?? 32, Number(p.harmonics ?? 32), harmonicsWired)
    const table = fourierTableQ(fourierTable(outline, p.customPoints, size))
    const A = `_fe_${id}`
    const rows = table.map((term) => `{${term.frequency & 0xffff},${term.amplitude},${term.phase}}`)
    ln(`  { /* Fourier Epicycles: ${outline}, ${table.length} terms */`)
    ln(`    static const uint16_t ${A}[${table.length}][3] PROGMEM = {${rows.join(',')}};`)
    ln(`    static CRGB ${A}trail[NUM_LEDS]; static uint16_t ${A}turn=0; static int32_t ${A}x=0, ${A}y=0; static bool ${A}has=false;`)
    ln(`    ${seedFrom('base')}`)
    ln(`    CRGB _col=${channelColor('color', 255, 220, 80)};`)
    // Floats only here, once a frame; the epicycles are integer
    // (fourierHelperCpp.ts), in 1/256 pixel and 16-bit turns.
    ln(`    float _scale=constrain(${nanZeroCpp(f('scale', 'scale', 0.8))},${floatLit(FOURIER_SCALE_MIN)},1.0f);`)
    ln(`    float _rad=constrain(${nanZeroCpp(f('thickness', 'thickness', 1.25))},${floatLit(FOURIER_THICKNESS_MIN)},${floatLit(FOURIER_THICKNESS_MAX)})*0.5f;`)
    ln(`    int32_t _ext=(int32_t)(fmaxf(0.0f,${SIZING_SIDE_CPP}*0.5f*_scale-_rad)*256.0f), _rad8=(int32_t)(_rad*256.0f), _cx=(int32_t)WIDTH*128, _cy=(int32_t)HEIGHT*128;`)
    ln(`    float _h=constrain(${nanZeroCpp(f('harmonics', 'harmonics', 32))},1.0f,${table.length}.0f); int _hw=(int)_h, _hfr=(int)((_h-_hw)*256.0f);`)
    const ph = speedPhaseCpp(ln, phaseTag(id), `constrain(${nanZeroCpp(f('speed', 'speed', 0.2))},${floatLit(-FOURIER_SPEED_MAX)},${floatLit(FOURIER_SPEED_MAX)})`)
    ln(`    float _turnF=${ph}; _turnF-=floorf(_turnF); uint16_t _turn=(uint16_t)(int32_t)(_turnF*65536.0f);`)
    ln(`    int32_t _penX, _penY;`)
    // One row runs flat (flatPathRow): the pen and trail sweep the strip and
    // no guide circle is drawn. Both fold to constants on a single canvas.
    const flat = `${FLAT_PATH_ROW_CPP}?true:false`
    const rings = pickCpp(sw('showCircles', true), `${FLAT_PATH_ROW_CPP}?0:${ob}`, '0')
    ln(`    _fePen(${A},${table.length},_hw,_hfr,_turn,_ext,_cx,_cy,${flat},${rings},WIDTH,HEIGHT,_col,&_penX,&_penY);`)
    // Persistence is a half-life (trailFadeCpp), the evaluator's trailFadeSteps.
    trailFadeCpp(ln, phaseTag(id), f('persistence', 'persistence', 1), `${A}trail`)
    ln(`    _feTrail(${A}trail,WIDTH,HEIGHT,${A},${table.length},_hw,_hfr,_turn,_ext,_cx,_cy,${flat},_penX,_penY,_rad8,_col,&${A}turn,&${A}x,&${A}y,&${A}has);`)
    ln(`    for(int _i=0;_i<NUM_LEDS;_i++) ${ob}[_i]+=${A}trail[_i];`)
    const pen = whenCpp(sw('showPen', true), `_feDisc(${ob},WIDTH,HEIGHT,_penX,_penY,_rad8+128,_col,false);`)
    if (pen) ln(`    ${pen}`)
    ln(`  }`)
  },
  // Rotating 3D wireframe. The selected preset (or validated custom
  // upload) is baked as flat vertex/edge arrays at codegen time; the
  // per-frame rotation/projection/edge-rasterization math is a hand-port
  // of projectWireframeVertices() in nodes/shapes/wireframeModel.ts and the
  // Wireframe3D case in graphEvaluator.ts — keep all three in lockstep.
  Wireframe3D({ id, p, ln, f, sw, channelColor, ownBuf, seedFrom, needsT }) {
    const ob = ownBuf()
    needsT.v = true
    const mesh = resolveWireframeMesh(p.model, p.mesh)
    const vertCount = mesh.vertices.length / 3
    const edgeCount = mesh.edges.length / 2
    const radius = meshBoundingRadius(mesh)
    const spinX = finiteOrCpp(f('spinX', 'spinX', 0))
    const spinY = finiteOrCpp(f('spinY', 'spinY', 40))
    const spinZ = finiteOrCpp(f('spinZ', 'spinZ', 0))
    // The evaluator's own floor, re-emitted so it still holds on a wired
    // value: a scale of zero collapses every vertex onto the centre.
    const scaleMul = `fmaxf(0.05f, ${f('scale', 'scale', 1)})`
    const perspective = p.projection === 'perspective'
    // Camera distance was folded at generation time. It is one expression
    // over the strength knob, so it becomes a local instead — emitted only
    // under perspective, since an orthographic sketch never reads it and
    // an unused local is a warning per sketch.
    const strength = `constrain(${nanZeroCpp(f('perspectiveStrength', 'perspectiveStrength', 0.4))}, 0.0f, 1.0f)`
    const camDist = `_wfCam_${id}`
    const depthShade = sw('depthShade', true)
    const colorE = channelColor('color', 0, 200, 255)
    ln(`  { ${seedFrom('base')}`)
    ln(`    static const float _vtx_${id}[] = {${mesh.vertices.map((n) => `${n.toFixed(6)}f`).join(',')}};`)
    ln(`    static const uint8_t _edg_${id}[] = {${mesh.edges.join(',')}};`)
    ln(`    CRGB _wfColor = ${colorE};`)
    const phX = speedPhaseCpp(ln, phaseTag(id, 'spinX'), spinX)
    const phY = speedPhaseCpp(ln, phaseTag(id, 'spinY'), spinY)
    const phZ = speedPhaseCpp(ln, phaseTag(id, 'spinZ'), spinZ)
    ln(`    float _ax = ${phX} * 0.017453293f, _ay = ${phY} * 0.017453293f, _az = ${phZ} * 0.017453293f;`)
    if (perspective) {
      // Both constants go through toFixed: WIREFRAME_CAM_FAR is a whole
      // number, and `6f` is not a C++ literal — an integer cannot take the
      // float suffix, so it has to be emitted as `6.0000f`.
      ln(`    float ${camDist} = ${WIREFRAME_CAM_FAR.toFixed(4)}f - (${strength}) * ${(WIREFRAME_CAM_FAR - WIREFRAME_CAM_NEAR).toFixed(4)}f;`)
    }
    ln(`    float _cx1=cosf(_ax),_sx1=sinf(_ax),_cy1=cosf(_ay),_sy1=sinf(_ay),_cz1=cosf(_az),_sz1=sinf(_az);`)
    ln(`    float _ccx=(WIDTH-1)*0.5f,_ccy=(HEIGHT-1)*0.5f;`)
    ln(`    float _fit=(min((float)WIDTH,(float)HEIGHT)*0.5f)*${WIREFRAME_FIT_MARGIN}f*${scaleMul};`)
    // Vertices project in float once a frame; the edges are integer
    // (shared/integerPatterns.ts), in 1/256 pixel.
    ln(`    int32_t _sxq[${vertCount}], _syq[${vertCount}], _sdq[${vertCount}];`)
    ln(`    for (int _i = 0; _i < ${vertCount}; _i++) {`)
    ln(`      float _x=_vtx_${id}[_i*3]/${radius.toFixed(6)}f,_y=_vtx_${id}[_i*3+1]/${radius.toFixed(6)}f,_z=_vtx_${id}[_i*3+2]/${radius.toFixed(6)}f;`)
    ln(`      float _ry=_y*_cx1-_z*_sx1,_rz=_y*_sx1+_z*_cx1; _y=_ry; _z=_rz;`)
    ln(`      float _rx=_x*_cy1+_z*_sy1; _rz=-_x*_sy1+_z*_cy1; _x=_rx; _z=_rz;`)
    ln(`      _rx=_x*_cz1-_y*_sz1; _ry=_x*_sz1+_y*_cz1; _x=_rx; _y=_ry;`)
    if (perspective) {
      ln(`      float _factor=${camDist}/(${camDist}-_z);`)
      ln(`      _sxq[_i]=(int32_t)((_ccx+_x*_factor*_fit)*256.0f); _syq[_i]=(int32_t)((_ccy-_y*_factor*_fit)*256.0f);`)
    } else {
      ln(`      _sxq[_i]=(int32_t)((_ccx+_x*_fit)*256.0f); _syq[_i]=(int32_t)((_ccy-_y*_fit)*256.0f);`)
    }
    ln(`      _sdq[_i]=constrain((int32_t)((_z+1.0f)*0.5f*256.0f),0,256);`)
    ln(`    }`)
    for (const line of wireframeEdgeCpp(ob, `_edg_${id}`, edgeCount, depthShade)) ln(`    ${line}`)
    ln(`  }`)
  },
  Text({ node, id, p, ln, f, sw, channelColor, ownBuf, incoming, needsT, globalLines, seedFrom }) {
    const ob = ownBuf()
    const letterSpacing = textLetterSpacing(p.letterSpacing)
    const hAlign = textAlignMode(p.hAlign ?? 'center', 'left', 'right')
    const vAlign = textAlignMode(p.vAlign ?? 'middle', 'top', 'bottom')
    const scrollAxis: 'horizontal' | 'vertical' = p.scrollAxis === 'vertical' ? 'vertical' : 'horizontal'
    const wrap = sw('wrap', false)
    const startCpp = (value: string, axis: string, length: string, align: TextAlign) => pickCpp(wrap,
      textAxisStartCpp(value, units, axis, length, align, true), textAxisStartCpp(value, units, axis, length, align, false))
    const periodCpp = (length: string, axis: string) => pickCpp(wrap,
      textScrollPeriodCpp(length, axis, size, true), textScrollPeriodCpp(length, axis, size, false))
    const units = positionUnits(p.units)
    // Size draws each font pixel size x size: drawn column `_ci` and row `_r`
    // read the font's `_ci / size` and `_r / size`. At size 1 the lines are
    // the ones every sketch had before Size.
    const size = textSize(p.size ?? TEXT_SIZE.default)
    const fontColumn = (ci: string) => (size > 1 ? `${ci} / ${size}` : ci)
    const rowBit = size > 1 ? `(_r / ${size})` : '_r'
    // The id is one of a closed set, or the hash that names an imported font
    // (customFont.ts nodeTextFont), never the saved string itself, because it
    // is written into identifiers below.
    const { id: fontId, font } = nodeTextFont(p)
    // A column holds a bit per font row, so its type follows the font's height.
    const colType = fontColumnCppType(font)
    // Baked columns are PROGMEM, as a wired Text's table is (fontCpp.ts): on
    // an AVR a plain const array is copied into RAM.
    const colRead = fontColumnCppRead(font)
    const textUp = incoming.get(`${node.id}:text`)
    if (textUp) {
      // A wired string is drawn at run time from the node's font as a glyph
      // table (one copy per sketch and font), one line, like the evaluator's
      // wired path. A font no wired Text uses is never emitted.
      const marker = fontCppMarker(fontId)
      if (!globalLines.some((line) => line.startsWith(marker))) globalLines.push(fontCppHelper(fontId, font))
      const stride = font.w + letterSpacing
      const lineH = font.h * size
      const colorE = channelColor('color', 0, 255, 255)
      const dynamic = !!incoming.get(`${node.id}:scroll`) || Number(p.scroll ?? 0) !== 0
      ln(`  { // Text (wired)`)
      // One cell per character, as the preview draws: the bytes that follow a
      // UTF-8 character's first take none, so an accent or emoji the font
      // lacks is one blank and not two to four.
      ln(`    const char* _utf = n_${safeId(textUp.srcId)}_${safeId(textUp.srcPort)}; char _ts[${WIRED_TEXT_MAX}]; int _tl = 0;`)
      ln(`    for (int _b = 0; _b < ${WIRED_TEXT_MAX} && _utf[_b]; _b++) if ((_utf[_b] & 0xC0) != 0x80) _ts[_tl++] = _utf[_b];`)
      ln(`    int _tn = _tl * ${stride * size};`)
      ln(`    ${seedFrom('base')}`)
      if (dynamic) {
        needsT.v = true
        ln(`    float _scr = ${finiteOrCpp(f('scroll', 'scroll', 0))};`)
        const ph = speedPhaseCpp(ln, phaseTag(id), '_scr')
        if (scrollAxis === 'vertical') {
          ln(`    int _totY = ${periodCpp(`${lineH}`, 'HEIGHT')}, _offY = _scr != 0.0f ? (int)((((int32_t)floorf(${ph})) % _totY + _totY) % _totY) : 0, _offX = 0;`)
        } else {
          ln(`    int _totX = ${periodCpp('_tn', 'WIDTH')}, _offX = _scr != 0.0f ? (int)((((int32_t)floorf(${ph})) % _totX + _totX) % _totX) : 0, _offY = 0;`)
        }
      } else {
        ln(`    int _offX = 0, _offY = 0;`)
      }
      ln(`    int _sy = (int)${startCpp(nanZeroCpp(f('y', 'y', 0.5)), 'HEIGHT', `${lineH}`, vAlign)};`)
      ln(`    int _sx = (int)${startCpp(nanZeroCpp(f('x', 'x', 0.5)), 'WIDTH', '_tn', hAlign)};`)
      const draw = (sx: string, sy: string, indent: string) => {
        ln(`${indent}for (int _x = 0; _x < WIDTH; _x++) { int _ci = _x - (${sx}) + _offX; if (_ci < 0 || _ci >= _tn) continue; int _gc = ${fontColumn('_ci')} % ${stride}; if (_gc >= ${font.w}) continue; ${colType} _col = ${fontColCppName(fontId)}(_ts[${fontColumn('_ci')} / ${stride}], _gc);`)
        ln(`${indent}  for (int _r = 0; _r < ${lineH}; _r++) if (_col & (1 << ${rowBit})) { int _yy = (${sy}) + _r - _offY; if (_yy >= 0 && _yy < HEIGHT) ${ob}[_yy * WIDTH + _x] = ${colorE}; } }`)
      }
      if (wrap !== false) {
        const spanX = textWrapSpanCpp('_tn', 'WIDTH', size), spanY = textWrapSpanCpp(`${lineH}`, 'HEIGHT', size)
        ln(`    int _wrapX[3] = {-${spanX}, 0, ${spanX}};`)
        ln(`    int _wrapY[3] = {-${spanY}, 0, ${spanY}};`)
        ln(`    ${wrapCopiesCpp(wrap, 'for (int _wy = 0; _wy < 3; _wy++) for (int _wx = 0; _wx < 3; _wx++) {')}`)
        draw('_sx + _wrapX[_wx]', '_sy + _wrapY[_wy]', '      ')
        ln(`    }`)
      } else {
        draw('_sx', '_sy', '    ')
      }
      ln(`  }`)
      return
    }
    const text = String(p.text ?? 'HELLO')
    const layout = textBlockLayout(text, font, letterSpacing, TEXT_LINE_GAP, size)
    const renderableLines = layout.lines
      .map((line, index) => ({ ...line, index }))
      .filter((line) => line.cols.length > 0)
    const dynamic = !!incoming.get(`${node.id}:scroll`) || Number(p.scroll ?? 0) !== 0
    const colorE = channelColor('color', 0, 255, 255)
    ln(`  { // Text "${text.replace(/[^ -~]/g, '?')}"`)
    for (const line of renderableLines) {
      ln(`    static const ${colType} _txt_${id}_${line.index}[] PROGMEM = {${line.cols.join(',')}};`)
      ln(`    const int _tn_${id}_${line.index} = ${line.width};`)
    }
    ln(`    ${seedFrom('base')}`)
    if (dynamic) {
      needsT.v = true
      ln(`    float _scr = ${finiteOrCpp(f('scroll', 'scroll', 0))};`)
      const ph = speedPhaseCpp(ln, phaseTag(id), '_scr')
      if (scrollAxis === 'vertical') {
        ln(`    int _totY = ${periodCpp(`${layout.height}`, 'HEIGHT')}, _offY = _scr != 0.0f ? (int)((((int32_t)floorf(${ph})) % _totY + _totY) % _totY) : 0, _offX = 0;`)
      } else {
        ln(`    int _totX = ${periodCpp(`${layout.width}`, 'WIDTH')}, _offX = _scr != 0.0f ? (int)((((int32_t)floorf(${ph})) % _totX + _totX) % _totX) : 0, _offY = 0;`)
      }
    } else {
      ln(`    int _offX = 0, _offY = 0;`)
    }
    const syExpr = startCpp(nanZeroCpp(f('y', 'y', 0.5)), 'HEIGHT', `${layout.height}`, vAlign)
    ln(`    int _sy = (int)${syExpr};`)
    for (const line of renderableLines) {
      const sxExpr = startCpp(nanZeroCpp(f('x', 'x', 0.5)), 'WIDTH', `_tn_${id}_${line.index}`, hAlign)
      ln(`    int _sx_${line.index} = (int)${sxExpr};`)
    }
    if (wrap !== false) {
      const spanX = textWrapSpanCpp(`${layout.width}`, 'WIDTH', size), spanY = textWrapSpanCpp(`${layout.height}`, 'HEIGHT', size)
      ln(`    int _wrapX[3] = {-${spanX}, 0, ${spanX}};`)
      ln(`    int _wrapY[3] = {-${spanY}, 0, ${spanY}};`)
      ln(`    ${wrapCopiesCpp(wrap, 'for (int _wy = 0; _wy < 3; _wy++) for (int _wx = 0; _wx < 3; _wx++) {')}`)
      for (const line of renderableLines) {
        const lineOffset = line.index * layout.lineStep
        ln(`      for (int _x = 0; _x < WIDTH; _x++) { int _ci = _x - (_sx_${line.index} + _wrapX[_wx]) + _offX; if (_ci < 0 || _ci >= _tn_${id}_${line.index}) continue; ${colType} _col = ${colRead}(&_txt_${id}_${line.index}[${fontColumn('_ci')}]);`)
        ln(`        for (int _r = 0; _r < ${font.h * size}; _r++) if (_col & (1 << ${rowBit})) { int _yy = (_sy + _wrapY[_wy] + ${lineOffset}) + _r - _offY; if (_yy >= 0 && _yy < HEIGHT) ${ob}[_yy * WIDTH + _x] = ${colorE}; } }`)
      }
      ln(`    }`)
    } else {
      for (const line of renderableLines) {
        const lineOffset = line.index * layout.lineStep
        ln(`    for (int _x = 0; _x < WIDTH; _x++) { int _ci = _x - _sx_${line.index} + _offX; if (_ci < 0 || _ci >= _tn_${id}_${line.index}) continue; ${colType} _col = ${colRead}(&_txt_${id}_${line.index}[${fontColumn('_ci')}]);`)
        ln(`      for (int _r = 0; _r < ${font.h * size}; _r++) if (_col & (1 << ${rowBit})) { int _yy = (_sy + ${lineOffset}) + _r - _offY; if (_yy >= 0 && _yy < HEIGHT) ${ob}[_yy * WIDTH + _x] = ${colorE}; } }`)
      }
    }
    ln(`  }`)
  },
  ClockDisplay({ node, id, p, ln, f, channelColor, ownBuf, seedFrom, incoming }) {
    const ob = ownBuf()
    const mode = String(p.displayMode ?? 'Digital HH:MM')
    const analog = mode === 'Analog' || mode === 'Analog + Date'
    const transport = mode === 'Stopwatch' || mode === 'Timer'
    const hAlign = textAlignMode(p.hAlign ?? 'center', 'left', 'right')
    const vAlign = textAlignMode(p.vAlign ?? 'middle', 'top', 'bottom')
    const colorE = channelColor('color', 255, 220, 90)
    const xExpr = nanZeroCpp(f('x', 'x', 0.5))
    const yExpr = nanZeroCpp(f('y', 'y', 0.5))
    const units = positionUnits(p.units)
    const dateTimeUp = incoming.get(`${node.id}:dateTime`)
    const dateTimeExpr = dateTimeUp
      ? `n_${safeId(dateTimeUp.srcId)}_${safeId(dateTimeUp.srcPort)}`
      : null
    // DateTime carries source health, so clock modes reject stale or
    // unsynced readings. Unwired there is no clock at all on hardware, so
    // dashes are correct — buildGraphDiagnostics flags that case.
    const validExpr = dateTimeExpr
      ? `(${dateTimeExpr}.valid && ${dateTimeExpr}.synced && !${dateTimeExpr}.stale)`
      : 'false'
    const secondsExpr = dateTimeExpr ? `${dateTimeExpr}.secondsOfDay` : '0.0f'
    const dayExpr = dateTimeExpr ? `${dateTimeExpr}.day` : '1'
    const monthExpr = dateTimeExpr ? `${dateTimeExpr}.month` : '1'
    // The Stopwatch/Timer faces draw the wired Seconds, clamped to what the
    // two-digit hours readout can show (the preview clamps the same way).
    const showExpr = finiteOrCpp(f('seconds', 'seconds', 0))
    ln(`  { // Clock Display`)
    ln(`    ${seedFrom('base')}`)
    ln(`    auto _clkPx = [&](int _x, int _y, const CRGB &_col) {`)
    ln(`      if (_x < 0 || _x >= WIDTH || _y < 0 || _y >= HEIGHT) return;`)
    ln(`      CRGB &_dst = ${ob}[_y * WIDTH + _x];`)
    ln(`      _dst.r = max(_dst.r, _col.r); _dst.g = max(_dst.g, _col.g); _dst.b = max(_dst.b, _col.b);`)
    ln(`    };`)
    // The clock's text is assembled at runtime (unlike the Text node, whose
    // string is known here and baked as columns), so the sketch carries a
    // glyph lookup — generated from the node's font in nodes/shared/font.ts
    // rather than hand-transcribed, so preview and firmware cannot drift.
    // Only the clock's own characters are carried, never the whole font.
    const { font } = nodeTextFont(p)
    const colType = fontColumnCppType(font)
    // Both tables are PROGMEM, so an AVR keeps them out of RAM.
    const colRead = fontColumnCppRead(font)
    ln(`    static const char _clkChars_${id}[] PROGMEM = "${CLOCK_GLYPH_CHARS}";`)
    ln(`    static const ${colType} _clkGlyphs_${id}[][${font.w}] PROGMEM = {${
      [...CLOCK_GLYPH_CHARS].map((ch) => `{${textColumns(ch, font, 0).join(',')}}`).join(', ')
    }};`)
    ln(`    auto _clkCols = [&](char _ch, ${colType} *_cols) {`)
    ln(`      for (int _c = 0; _c < ${font.w}; _c++) _cols[_c] = 0;`)
    ln(`      for (int _g = 0; _g < ${CLOCK_GLYPH_CHARS.length}; _g++) if ((char)pgm_read_byte(&_clkChars_${id}[_g]) == _ch) {`)
    ln(`        for (int _c = 0; _c < ${font.w}; _c++) _cols[_c] = ${colRead}(&_clkGlyphs_${id}[_g][_c]);`)
    ln(`        return;`)
    ln(`      }`)
    ln(`    };`)
    // Size draws each glyph pixel size x size, as Text does: drawn column
    // `_c` and row `_r` read the glyph's `_c / size` and `_r / size`.
    const size = textSize(p.size ?? TEXT_SIZE.default)
    const glyphW = font.w * size, glyphH = font.h * size
    // From one glyph's left edge to the next: the 3x5 digits touch, and the
    // other fonts leave their `clockGap` after each, as the preview's
    // blitText does through textColumns' letter spacing.
    const glyphStep = (font.w + (font.clockGap ?? 0)) * size
    ln(`    auto _clkText = [&](const char *_s, int _sx, int _sy, const CRGB &_col) {`)
    ln(`      for (int _i = 0; _s[_i]; _i++) {`)
    ln(`        ${colType} _cols[${font.w}]; _clkCols(_s[_i], _cols);`)
    ln(`        for (int _c = 0; _c < ${glyphW}; _c++) { int _x = _sx + _i * ${glyphStep} + _c; if (_x < 0 || _x >= WIDTH) continue; ${colType} _bits = _cols[${size > 1 ? `_c / ${size}` : '_c'}];`)
    ln(`          for (int _r = 0; _r < ${glyphH}; _r++) if (_bits & (1 << ${size > 1 ? `(_r / ${size})` : '_r'})) _clkPx(_x, _sy + _r, _col); }`)
    ln(`      }`)
    ln(`    };`)
    // floor(v + 0.5) is the preview's Math.round: halves go up, negative ones
    // too, where roundf would take -0.5 off the matrix.
    ln(`    auto _clkLine = [&](float _x0, float _y0, float _x1, float _y1, const CRGB &_col) {`)
    ln(`      int _steps = max(1, (int)ceilf(max(fabsf(_x1 - _x0), fabsf(_y1 - _y0)) * 2.0f));`)
    ln(`      for (int _i = 0; _i <= _steps; _i++) { float _tt = _steps > 0 ? (float)_i / (float)_steps : 0.0f; _clkPx((int)floorf(_x0 + (_x1 - _x0) * _tt + 0.5f), (int)floorf(_y0 + (_y1 - _y0) * _tt + 0.5f), _col); }`)
    ln(`    };`)
    ln(`    auto _clkRing = [&](float _cx, float _cy, float _rad, const CRGB &_col) {`)
    ln(`      int _x0 = max(0, (int)floorf(_cx - _rad - 1.0f)), _x1 = min(WIDTH - 1, (int)ceilf(_cx + _rad + 1.0f));`)
    ln(`      int _y0 = max(0, (int)floorf(_cy - _rad - 1.0f)), _y1 = min(HEIGHT - 1, (int)ceilf(_cy + _rad + 1.0f));`)
    ln(`      for (int _y = _y0; _y <= _y1; _y++) for (int _x = _x0; _x <= _x1; _x++) {`)
    ln(`        float _dx = _x - _cx, _dy = _y - _cy; if (fabsf(sqrtf(_dx * _dx + _dy * _dy) - _rad) <= 0.65f) _clkPx(_x, _y, _col);`)
    ln(`      }`)
    ln(`    };`)
    // Pixel extents of the strings each mode prints, derived from the
    // shared font so they stay in step with blitText's own layout maths.
    const glyphRun = (chars: number) => `${chars * glyphStep}`
    const twoLineHeight = `${(font.h * 2 + TEXT_LINE_GAP) * size}`
    const subLineOffset = (font.h + TEXT_LINE_GAP) * size
    if (transport) {
      const syExpr = textAxisStartCpp(yExpr, units, 'HEIGHT', twoLineHeight, vAlign, false)
      const sxMainExpr = textAxisStartCpp(xExpr, units, 'WIDTH', glyphRun(5), hAlign, false)
      const sxSubExpr = textAxisStartCpp(xExpr, units, 'WIDTH', glyphRun(2), hAlign, false)
      ln(`    float _clkShow_${id} = constrain(${showExpr}, 0.0f, ${CLOCK_TIMER_MAX_SEC}.0f);`)
      // 32 bits: the range passes an AVR int (32767 s is nine hours).
      ln(`    int32_t _clkWhole_${id} = (int32_t)floorf(_clkShow_${id});`)
      ln(`    int _clkHours_${id} = (int)(_clkWhole_${id} / 3600), _clkMinutes_${id} = (int)((_clkWhole_${id} % 3600) / 60), _clkSeconds_${id} = (int)(_clkWhole_${id} % 60);`)
      ln(`    int _clkCentis_${id} = ((int)floorf((_clkShow_${id} - _clkWhole_${id}) * 100.0f)) % 100;`)
      ln(`    char _clkMain_${id}[6], _clkSub_${id}[3];`)
      ln(`    if (_clkHours_${id} > 0) { snprintf(_clkMain_${id}, sizeof(_clkMain_${id}), "%02d:%02d", min(_clkHours_${id}, 99), _clkMinutes_${id}); snprintf(_clkSub_${id}, sizeof(_clkSub_${id}), "%02d", _clkSeconds_${id}); }`)
      ln(`    else { snprintf(_clkMain_${id}, sizeof(_clkMain_${id}), "%02d:%02d", _clkMinutes_${id}, _clkSeconds_${id}); snprintf(_clkSub_${id}, sizeof(_clkSub_${id}), "%02d", _clkCentis_${id}); }`)
      ln(`    int _clkSy_${id} = (int)${syExpr}, _clkSx0_${id} = (int)${sxMainExpr}, _clkSx1_${id} = (int)${sxSubExpr};`)
      ln(`    _clkText(_clkMain_${id}, _clkSx0_${id}, _clkSy_${id}, ${colorE});`)
      ln(`    _clkText(_clkSub_${id}, _clkSx1_${id}, _clkSy_${id} + ${subLineOffset}, ${colorE});`)
    } else if (analog) {
      const radiusExpr = `max(2.0f, ${withMatrixScale(f('radius', 'radius', 6), p)})`
      ln(`    float _clkRad_${id} = ${radiusExpr};`)
      ln(`    float _clkXv_${id} = ${xExpr}, _clkYv_${id} = ${yExpr};`)
      ln(`    float _clkCx_${id} = ${clockCenterAxisCpp(`_clkXv_${id}`, units, 'WIDTH', `_clkRad_${id}`)};`)
      ln(`    float _clkCy_${id} = ${clockCenterAxisCpp(`_clkYv_${id}`, units, 'HEIGHT', `_clkRad_${id}`)};`)
      ln(`    float _clkSec_${id} = ${validExpr} ? ${secondsExpr} : 0.0f;`)
      ln(`    while (_clkSec_${id} < 0.0f) _clkSec_${id} += 86400.0f; while (_clkSec_${id} >= 86400.0f) _clkSec_${id} -= 86400.0f;`)
      ln(`    int _clkHour_${id} = (int)floorf(_clkSec_${id} / 3600.0f); int _clkMinute_${id} = ((int)floorf(_clkSec_${id} / 60.0f)) % 60;`)
      ln(`    float _clkRingScale_${id} = 0.45f, _clkTickScale_${id} = 0.30f, _clkSecondScale_${id} = 0.70f;`)
      ln(`    CRGB _clkRingCol_${id} = ${colorE}; _clkRingCol_${id}.nscale8((uint8_t)(_clkRingScale_${id} * 255.0f));`)
      ln(`    CRGB _clkTickCol_${id} = ${colorE}; _clkTickCol_${id}.nscale8((uint8_t)(_clkTickScale_${id} * 255.0f));`)
      ln(`    CRGB _clkSecondCol_${id} = ${colorE}; _clkSecondCol_${id}.nscale8((uint8_t)(_clkSecondScale_${id} * 255.0f));`)
      ln(`    _clkRing(_clkCx_${id}, _clkCy_${id}, _clkRad_${id}, _clkRingCol_${id});`)
      ln(`    for (int _m = 0; _m < 4; _m++) { float _a = -1.5707963f + _m * 1.5707963f; _clkPx((int)floorf(_clkCx_${id} + cosf(_a) * _clkRad_${id} + 0.5f), (int)floorf(_clkCy_${id} + sinf(_a) * _clkRad_${id} + 0.5f), _clkTickCol_${id}); }`)
      ln(`    float _clkHourA_${id} = -1.5707963f + (((_clkHour_${id} % 12) + _clkMinute_${id} / 60.0f + fmodf(_clkSec_${id}, 60.0f) / 3600.0f) / 12.0f) * 6.2831853f;`)
      ln(`    float _clkMinuteA_${id} = -1.5707963f + ((_clkMinute_${id} + fmodf(_clkSec_${id}, 60.0f) / 60.0f) / 60.0f) * 6.2831853f;`)
      ln(`    float _clkSecondA_${id} = -1.5707963f + (fmodf(_clkSec_${id}, 60.0f) / 60.0f) * 6.2831853f;`)
      ln(`    _clkLine(_clkCx_${id}, _clkCy_${id}, _clkCx_${id} + cosf(_clkHourA_${id}) * max(2.0f, _clkRad_${id} * 0.50f), _clkCy_${id} + sinf(_clkHourA_${id}) * max(2.0f, _clkRad_${id} * 0.50f), ${colorE});`)
      ln(`    _clkLine(_clkCx_${id}, _clkCy_${id}, _clkCx_${id} + cosf(_clkMinuteA_${id}) * max(3.0f, _clkRad_${id} * 0.78f), _clkCy_${id} + sinf(_clkMinuteA_${id}) * max(3.0f, _clkRad_${id} * 0.78f), ${colorE});`)
      ln(`    _clkLine(_clkCx_${id}, _clkCy_${id}, _clkCx_${id} + cosf(_clkSecondA_${id}) * max(3.0f, _clkRad_${id} * 0.92f), _clkCy_${id} + sinf(_clkSecondA_${id}) * max(3.0f, _clkRad_${id} * 0.92f), _clkSecondCol_${id});`)
      ln(`    _clkPx((int)floorf(_clkCx_${id} + 0.5f), (int)floorf(_clkCy_${id} + 0.5f), ${colorE});`)
      if (mode === 'Analog + Date') {
        const dateXExpr = textAxisStartCpp(xExpr, units, 'WIDTH', glyphRun(5), 'center', false)
        ln(`    char _clkDate_${id}[6];`)
        ln(`    if (${validExpr}) snprintf(_clkDate_${id}, sizeof(_clkDate_${id}), "%02d.%02d", (int)(${dayExpr}), (int)(${monthExpr}));`)
        ln(`    else memcpy(_clkDate_${id}, "--.--", 6);`)
        ln(`    CRGB _clkDateCol_${id} = ${colorE}; _clkDateCol_${id}.nscale8((uint8_t)(0.90f * 255.0f));`)
        ln(`    _clkText(_clkDate_${id}, (int)${dateXExpr}, (int)floorf(_clkCy_${id} + _clkRad_${id} + 1.0f), _clkDateCol_${id});`)
      }
    } else {
      const twoLine = mode !== 'Digital HH:MM'
      const syExpr = textAxisStartCpp(yExpr, units, 'HEIGHT', twoLine ? twoLineHeight : `${glyphH}`, vAlign, false)
      const sxMainExpr = textAxisStartCpp(xExpr, units, 'WIDTH', glyphRun(5), hAlign, false)
      const sxSubExpr = textAxisStartCpp(xExpr, units, 'WIDTH', glyphRun(mode === 'Digital + Date' ? 5 : 2), hAlign, false)
      ln(`    float _clkSec_${id} = ${secondsExpr}; while (_clkSec_${id} < 0.0f) _clkSec_${id} += 86400.0f; while (_clkSec_${id} >= 86400.0f) _clkSec_${id} -= 86400.0f;`)
      ln(`    int _clkHour_${id} = (int)floorf(_clkSec_${id} / 3600.0f), _clkMinute_${id} = ((int)floorf(_clkSec_${id} / 60.0f)) % 60, _clkSecond_${id} = ((int)floorf(_clkSec_${id})) % 60;`)
      ln(`    char _clkMain_${id}[6], _clkSub_${id}[6] = "";`)
      if (mode === 'Digital HH:MM:SS') {
        ln(`    if (${validExpr}) { snprintf(_clkMain_${id}, sizeof(_clkMain_${id}), "%02d:%02d", _clkHour_${id}, _clkMinute_${id}); snprintf(_clkSub_${id}, sizeof(_clkSub_${id}), "%02d", _clkSecond_${id}); }`)
        ln(`    else { memcpy(_clkMain_${id}, "--:--", 6); memcpy(_clkSub_${id}, "--", 3); }`)
      } else if (mode === 'Digital 12H') {
        ln(`    if (${validExpr}) { int _clkH12_${id} = _clkHour_${id} % 12; if (_clkH12_${id} == 0) _clkH12_${id} = 12; snprintf(_clkMain_${id}, sizeof(_clkMain_${id}), "%02d:%02d", _clkH12_${id}, _clkMinute_${id}); memcpy(_clkSub_${id}, _clkHour_${id} < 12 ? "AM" : "PM", 3); }`)
        ln(`    else { memcpy(_clkMain_${id}, "--:--", 6); memcpy(_clkSub_${id}, "--", 3); }`)
      } else if (mode === 'Digital + Date') {
        ln(`    if (${validExpr}) { snprintf(_clkMain_${id}, sizeof(_clkMain_${id}), "%02d:%02d", _clkHour_${id}, _clkMinute_${id}); snprintf(_clkSub_${id}, sizeof(_clkSub_${id}), "%02d.%02d", (int)(${dayExpr}), (int)(${monthExpr})); }`)
        ln(`    else { memcpy(_clkMain_${id}, "--:--", 6); memcpy(_clkSub_${id}, "--.--", 6); }`)
      } else {
        ln(`    if (${validExpr}) snprintf(_clkMain_${id}, sizeof(_clkMain_${id}), "%02d:%02d", _clkHour_${id}, _clkMinute_${id});`)
        ln(`    else memcpy(_clkMain_${id}, "--:--", 6);`)
      }
      ln(`    int _clkSy_${id} = (int)${syExpr}, _clkSx0_${id} = (int)${sxMainExpr};`)
      ln(`    _clkText(_clkMain_${id}, _clkSx0_${id}, _clkSy_${id}, ${colorE});`)
      if (twoLine) {
        ln(`    int _clkSx1_${id} = (int)${sxSubExpr};`)
        ln(`    _clkText(_clkSub_${id}, _clkSx1_${id}, _clkSy_${id} + ${subLineOffset}, ${colorE});`)
      }
    }
    ln(`  }`)
  },
  GradientFrame({ id, p, ln, f, channelColor, gradientChannel, ownBuf, needsHueMix }) {
    const ob = ownBuf()
    // Both ends are hoisted to locals so a wired Color A/B is honoured:
    // the evaluator has always followed those wires and this baked the
    // fields instead, which is the parity break the port registry forbids.
    const cA = `_gfA_${id}`, cB = `_gfB_${id}`
    ln(`  { CRGB ${cA}=${channelColor('colorA', 0, 200, 255, ['rA', 'gA', 'bA'])},${cB}=${channelColor('colorB', 255, 0, 255, ['rB', 'gB', 'bB'])};`)
    // The evaluator's linearRamp: corner to corner along Angle, never 0/0.
    ln(`    float _a=${f('angle', 'angle', 0)}*0.01745329f,_co=cosf(_a),_si=sinf(_a);`)
    ln(`    float _pmin=(_co<0?(WIDTH-1)*_co:0)+(_si<0?(HEIGHT-1)*_si:0),_pmax=(_co>0?(WIDTH-1)*_co:0)+(_si>0?(HEIGHT-1)*_si:0),_rng=fmaxf(1e-6f,_pmax-_pmin);`)
    ln(`    for(int _y=0;_y<HEIGHT;_y++) for(int _x=0;_x<WIDTH;_x++){`)
    ln(`    float _t=(_x*_co+_y*_si-_pmin)/_rng;`)
    const mode = gradientMixMode(p.mixMode)
    if (mode === 'rgb') {
      ln(`    ${ob}[_y*WIDTH+_x]=CRGB(${gradientChannel(cA, cB, 'r', '_t')},${gradientChannel(cA, cB, 'g', '_t')},${gradientChannel(cA, cB, 'b', '_t')});}}`)
    } else {
      needsHueMix.v = true
      ln(`    ${ob}[_y*WIDTH+_x]=_hueMix(${cA}, ${cB}, _t, ${mode === 'hsvLong'});}}`)
    }
  },
  PaletteGradient({ node, id, p, ln, f, ownBuf, paletteExpr, needsT }) {
    const ob = ownBuf()
    const angle = f('angle', 'angle', 45), repeat = f('repeat', 'repeat', 1)
    const speed = rateCpp(f('speed', 'speed', 0), SPEED_MAX.PaletteGradient)
    const pal = paletteExpr(node.id, 'paletteIn', p)
    needsT.v = true
    ln(`  { // Palette gradient`)
    const scroll = `+${speedPhaseCpp(ln, phaseTag(id), speed)}`
    ln(`    float _a=${angle}*0.01745329f,_co=cos(_a),_si=sin(_a);`)
    ln(`    float _pmin=(_co<0?(WIDTH-1)*_co:0)+(_si<0?(HEIGHT-1)*_si:0);`)
    ln(`    float _pmax=(_co>0?(WIDTH-1)*_co:0)+(_si>0?(HEIGHT-1)*_si:0);`)
    ln(`    float _rng=max(1e-6f,_pmax-_pmin);`)
    ln(`    for(int _y=0;_y<HEIGHT;_y++) for(int _x=0;_x<WIDTH;_x++){`)
    ln(`      float _tn=(_x*_co+_y*_si-_pmin)/_rng;`)
    // The scroll phase grows without bound and repeat passes 1, so the
    // position wraps before the byte cast, as samplePalette wraps it.
    ln(`      float _pp=_tn*${repeat}${scroll}; ${ob}[_y*WIDTH+_x]=ColorFromPalette(${pal},(uint8_t)((_pp-floorf(_pp))*255),255,${paletteBlendCpp('position')});}}`)
  },
  PolarGradient({ node, id, p, ln, f, ownBuf, paletteExpr, needsT, needsAtan16 }) {
    const ob = ownBuf()
    const pal = paletteExpr(node.id, 'paletteIn', p)
    needsT.v = true
    needsAtan16.v = true
    ln(`  { // Polar gradient`)
    ln(`    float _ao=${f('angleOffset', 'angleOffset', 0)},_sp=${finiteOrCpp(f('spin', 'spin', 0.1))},_rs=${finiteOrCpp(f('radialScroll', 'radialScroll', 0))};`)
    ln(`    float _rp=constrain(roundf(${nanZeroCpp(f('repeat', 'repeat', 1))}),1.0f,16.0f),_mx=constrain(${nanZeroCpp(f('radialMix', 'radialMix', 0))},0.0f,1.0f);`)
    // Spin and scroll are integrated at their share of the mix (polarMix), as
    // the preview does, so moving Radial Mix does not jump the pattern.
    ln(`    float _pm=(int32_t)(_mx*256.0f)/256.0f,_dr=_sp*(1.0f-_pm)+_rs*_pm;`)
    const driftPh = speedPhaseCpp(ln, phaseTag(id, 'drift'), '_dr')
    // Integer kernel (shared/integerPatterns.ts): the floats run once a frame.
    for (const line of polarFrameCpp('_ao', driftPh, '_rp', '_mx')) ln(`    ${line}`)
    ln(`    for(int _y=0;_y<HEIGHT;_y++) for(int _x=0;_x<WIDTH;_x++){`)
    for (const line of POLAR_PIXEL_CPP) ln(`      ${line}`)
    ln(`      ${ob}[_y*WIDTH+_x]=ColorFromPalette(${pal},_pgIdx,255,${paletteBlendCpp('position')});}}`)
  },
  Image({ node, id, p, ln, f, sw, ownBuf }) {
    const ob = ownBuf()
    // Animation if one is loaded, else the still — the node carries one only.
    const animation = asAnimatedImage(p.animation)
    const frames = animation?.frames
    const img = frames?.[0] ?? asImage(p.image)
    if (!img) {
      ln(`  fill_solid(${ob}, NUM_LEDS, CRGB::Black); // ${node.data.nodeType}: none uploaded`)
      return
    }
    const storedPixels = frames ? frames.flatMap((frame) => frame.pixels) : img.pixels
    const hasAlpha = frames ? frames.some((frame) => Boolean(frame.alpha)) : Boolean(img.alpha)
    const storedAlpha = hasAlpha
      ? (frames ?? [img]).flatMap((frame) => frame.alpha ?? Array(frame.w * frame.h).fill(255))
      : null
    const fit = ['contain', 'cover', 'original'].includes(String(p.fit)) ? String(p.fit) : 'stretch'
    const background = hexToRgb(String(p.background ?? '#000000'))
    const finite = (value: unknown, fallback: number, min: number, max: number) => {
      const n = Number(value ?? fallback)
      return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : fallback
    }
    const monochrome = sw('monochrome', false)
    const saturation = finite(p.saturation, 1, 0, 2)
    const contrast = finite(p.contrast, 1, 0, 2)
    const gamma = finite(p.gamma, 1, 1, 3.5)
    const rawLevels = Number(p.paletteLevels)
    const paletteLevels = Number.isFinite(rawLevels) && rawLevels >= 2 ? Math.min(32, Math.round(rawLevels)) : 0
    const dithering = p.dithering === 'ordered2x2' || p.dithering === 'ordered4x4' ? p.dithering : 'none'
    const sampling = p.sampling === 'smooth' ? 'smooth' : 'nearest'
    const fl = (value: number) => floatLit(value)
    ln(`  { // ${node.data.nodeType} ${img.w}x${img.h}`)
    ln(`    static const uint8_t _img_${id}[] PROGMEM = {${storedPixels.map(imageByte).join(',')}};`)
    if (storedAlpha) ln(`    static const uint8_t _imga_${id}[] PROGMEM = {${storedAlpha.map(imageByte).join(',')}};`)
    if (animation) ln(`    static const uint32_t _imgd_${id}[] PROGMEM = {${animation.durations.map((duration) => Math.round(duration)).join(',')}};`)
    ln(`    const int _iw=${img.w}, _ih=${img.h};`)
    ln(`    int _rot=(((int)roundf(${nanZeroCpp(f('rotation', 'rotation', Number(p.rotation ?? 0)))}/90.0f))%4+4)%4, _rw=(_rot&1)?_ih:_iw, _rh=(_rot&1)?_iw:_ih;`)
    if (animation) {
      const total = Math.max(1, Math.round(animation.durations.reduce((sum, duration) => sum + duration, 0)))
      // Playback milliseconds in 64-bit fixed point (16.16), each frame's step
      // at the rate then in force, so a change of rate does not jump. Integers
      // throughout: millis() as a float loses its millisecond after 4.6 hours.
      // The first frame counts from boot, as the preview counts from zero.
      ln(`    static uint64_t _ipos_${id}=0; static uint32_t _ims_${id}=0;`)
      ln(`    uint32_t _inow=millis(); _ipos_${id}+=(uint64_t)(uint32_t)(_inow-_ims_${id})*(uint32_t)(max(0.25f,min(4.0f,${finiteOrCpp(f('playbackRate', 'playbackRate', 1), '1.0f')}))*65536.0f+0.5f); _ims_${id}=_inow;`)
      ln(`    uint64_t _it64=_ipos_${id}>>16;`)
      if (p.loop !== false) ln(`    uint32_t _it=(uint32_t)(_it64%${total}ULL);`)
      else ln(`    uint32_t _it=_it64<${total - 1}ULL?(uint32_t)_it64:${total - 1}U;`)
      ln(`    int _ifr=0; uint32_t _iacc=0; for(int _i=0;_i<${animation.frames.length};_i++){ _iacc+=pgm_read_dword(&_imgd_${id}[_i]); if(_it<_iacc){_ifr=_i;break;} }`)
      ln(`    const int _ibase=_ifr*_iw*_ih;`)
    } else {
      ln(`    const int _ibase=0;`)
    }
    if (fit === 'contain' || fit === 'cover') {
      const scaleFn = fit === 'contain' ? 'fminf' : 'fmaxf'
      ln(`    float _isc=${scaleFn}((float)WIDTH/_rw,(float)HEIGHT/_rh), _dw=_rw*_isc, _dh=_rh*_isc;`)
    } else if (fit === 'original') {
      ln(`    float _dw=(float)_rw, _dh=(float)_rh;`)
    } else {
      ln(`    float _dw=(float)WIDTH, _dh=(float)HEIGHT;`)
    }
    ln(`    float _iox=(WIDTH-_dw)*constrain(${nanZeroCpp(f('positionX', 'positionX', 0.5))},0.0f,1.0f), _ioy=(HEIGHT-_dh)*constrain(${nanZeroCpp(f('positionY', 'positionY', 0.5))},0.0f,1.0f);`)
    ln(`    const float _ibr=${isCppNumber(f('brightness', 'brightness', 1)) ? `max(0.0f,min(1.0f,${nanZeroCpp(f('brightness', 'brightness', 1))}))` : finiteClampCpp(f('brightness', 'brightness', 1))}, _izv=1.0f/max(1.0f,min(8.0f,${nanZeroCpp(f('zoom', 'zoom', 1))}));`)
    if (dithering === 'ordered2x2') ln(`    static const uint8_t _idither[] PROGMEM={0,2,3,1};`)
    else if (dithering === 'ordered4x4') ln(`    static const uint8_t _idither[] PROGMEM={0,8,2,10,12,4,14,6,3,11,1,9,15,7,13,5};`)
    ln(`    struct _ImgPx { float r,g,b,a; };`)
    ln(`    auto _imgpx=[&](int _px,int _py)->_ImgPx{`)
    for (const flip of [whenCpp(sw('flipX', false), '_px=_rw-1-_px;'), whenCpp(sw('flipY', false), '_py=_rh-1-_py;')]) {
      if (flip) ln(`      ${flip}`)
    }
    ln(`      int _sx=_px,_sy=_py; if(_rot==1){ _sx=_py; _sy=_ih-1-_px; } else if(_rot==2){ _sx=_iw-1-_px; _sy=_ih-1-_py; } else if(_rot==3){ _sx=_iw-1-_py; _sy=_px; }`)
    ln(`      int _ai=_ibase+_sy*_iw+_sx, _pi=_ai*3;`)
    if (storedAlpha) ln(`      float _a=pgm_read_byte(&_imga_${id}[_ai])/255.0f;`)
    else ln(`      float _a=1.0f;`)
    ln(`      return {(float)pgm_read_byte(&_img_${id}[_pi])*_a,(float)pgm_read_byte(&_img_${id}[_pi+1])*_a,(float)pgm_read_byte(&_img_${id}[_pi+2])*_a,_a};};`)
    ln(`    auto _imgcolor=[&](_ImgPx _p,int _x,int _y)->CRGB{`)
    // A black channel adds nothing behind the image's alpha.
    const over = (channel: 'r' | 'g' | 'b') => background[channel] === 0 ? `_p.${channel}` : `_p.${channel}+${fl(background[channel])}*(1-_p.a)`
    ln(`      float _r=${over('r')}, _g=${over('g')}, _b=${over('b')};`)
    ln(`      float _h=max(-180.0f,min(180.0f,${nanZeroCpp(f('hueShift', 'hueShift', 0))}))*0.01745329f,_hc=cosf(_h),_hs=sinf(_h);`)
    ln(`      float _hr=_r*(.213f+.787f*_hc-.213f*_hs)+_g*(.715f-.715f*_hc-.715f*_hs)+_b*(.072f-.072f*_hc+.928f*_hs);`)
    ln(`      float _hg=_r*(.213f-.213f*_hc+.143f*_hs)+_g*(.715f+.285f*_hc+.140f*_hs)+_b*(.072f-.072f*_hc-.283f*_hs);`)
    ln(`      float _hb=_r*(.213f-.213f*_hc-.787f*_hs)+_g*(.715f-.715f*_hc+.715f*_hs)+_b*(.072f+.928f*_hc+.072f*_hs);`)
    ln(`      float _sat=${pickCpp(monochrome, '0.0f', `max(0.0f,min(2.0f,${nanZeroCpp(f('saturation', 'saturation', saturation))}))`)}, _con=max(0.0f,min(2.0f,${nanZeroCpp(f('contrast', 'contrast', contrast))}));`)
    ln(`      float _lum=_hr*0.2126f+_hg*0.7152f+_hb*0.0722f; _r=(_lum+(_hr-_lum)*_sat-127.5f)*_con+127.5f; _g=(_lum+(_hg-_lum)*_sat-127.5f)*_con+127.5f; _b=(_lum+(_hb-_lum)*_sat-127.5f)*_con+127.5f;`)
    ln(`      float _gamma=max(1.0f,min(3.5f,${nanZeroCpp(f('gamma', 'gamma', gamma))})); if(fabsf(_gamma-1.0f)>0.0001f){ _r=powf(constrain(_r,0.0f,255.0f)/255.0f,_gamma)*255.0f; _g=powf(constrain(_g,0.0f,255.0f)/255.0f,_gamma)*255.0f; _b=powf(constrain(_b,0.0f,255.0f)/255.0f,_gamma)*255.0f; } else { _r=constrain(_r,0.0f,255.0f); _g=constrain(_g,0.0f,255.0f); _b=constrain(_b,0.0f,255.0f); }`)
    // Brightness last, as the preview applies it (shared/image.ts).
    ln(`      _r*=_ibr; _g*=_ibr; _b*=_ibr;`)
    if (paletteLevels) {
      if (dithering === 'ordered2x2') ln(`      float _dt=(pgm_read_byte(&_idither[(_y&1)*2+(_x&1)])+0.5f)/4.0f;`)
      else if (dithering === 'ordered4x4') ln(`      float _dt=(pgm_read_byte(&_idither[(_y&3)*4+(_x&3)])+0.5f)/16.0f;`)
      else ln(`      float _dt=0.5f;`)
      ln(`      auto _iq=[&](float _c)->uint8_t{ float _s=_c*${paletteLevels - 1}.0f/255.0f; int _base=(int)floorf(_s), _lv=_base+((_s-_base)>=_dt?1:0); return (uint8_t)(constrain(_lv,0,${paletteLevels - 1})*255.0f/${paletteLevels - 1}.0f+0.5f);}; return CRGB(_iq(_r),_iq(_g),_iq(_b));};`)
    } else {
      ln(`      return CRGB((uint8_t)(_r+0.5f),(uint8_t)(_g+0.5f),(uint8_t)(_b+0.5f));};`)
    }
    ln(`    for(int _y=0;_y<HEIGHT;_y++) for(int _x=0;_x<WIDTH;_x++){`)
    ln(`      float _u=(_x+0.5f-_iox)/_dw, _v=(_y+0.5f-_ioy)/_dh;`)
    ln(`      if(_u<0||_u>=1||_v<0||_v>=1){ ${ob}[_y*WIDTH+_x]=_imgcolor({${fl(background.r)},${fl(background.g)},${fl(background.b)},1.0f},_x,_y); continue; }`)
    ln(`      _u=(1-_izv)*constrain(${nanZeroCpp(f('cropX', 'cropX', 0.5))},0.0f,1.0f)+_u*_izv; _v=(1-_izv)*constrain(${nanZeroCpp(f('cropY', 'cropY', 0.5))},0.0f,1.0f)+_v*_izv;`)
    if (sampling === 'smooth') {
      ln(`      float _fx=_u*_rw-0.5f, _fy=_v*_rh-0.5f; int _x0=(int)floorf(_fx), _y0=(int)floorf(_fy);`)
      ln(`      float _tx=_fx-_x0, _ty=_fy-_y0; int _x1=_x0+1, _y1=_y0+1;`)
      ln(`      _x0=max(0,min(_rw-1,_x0)); _x1=max(0,min(_rw-1,_x1)); _y0=max(0,min(_rh-1,_y0)); _y1=max(0,min(_rh-1,_y1));`)
      ln(`      _ImgPx _c00=_imgpx(_x0,_y0), _c10=_imgpx(_x1,_y0), _c01=_imgpx(_x0,_y1), _c11=_imgpx(_x1,_y1);`)
      ln(`      float _rr=_c00.r+(_c10.r-_c00.r)*_tx, _rg=_c00.g+(_c10.g-_c00.g)*_tx, _rb=_c00.b+(_c10.b-_c00.b)*_tx;`)
      ln(`      _rr+=((_c01.r+(_c11.r-_c01.r)*_tx)-_rr)*_ty; _rg+=((_c01.g+(_c11.g-_c01.g)*_tx)-_rg)*_ty; _rb+=((_c01.b+(_c11.b-_c01.b)*_tx)-_rb)*_ty;`)
      ln(`      float _ra=_c00.a+(_c10.a-_c00.a)*_tx; _ra+=((_c01.a+(_c11.a-_c01.a)*_tx)-_ra)*_ty;`)
      ln(`      ${ob}[_y*WIDTH+_x]=_imgcolor({_rr,_rg,_rb,_ra},_x,_y);}}`)
    } else {
      ln(`      _ImgPx _ic=_imgpx(min(_rw-1,(int)(_u*_rw)),min(_rh-1,(int)(_v*_rh)));`)
      ln(`      ${ob}[_y*WIDTH+_x]=_imgcolor(_ic,_x,_y);}}`)
    }
  },
}

export const SHAPES_EMITTERS: NodeEmitters = finiteWireEmitters(SHAPES_NODE_EMITTERS, ['SDVideo:speed', 'Image:playbackRate'])
