import { finiteClampCpp, finiteOrCpp, isCppNumber } from '../shared/finiteCpp'
import { paletteBlendCpp } from '../shared/paletteLookup'
import { audioFlowExpr } from '../../state/audio/audioFlowRange'
import { animartrixCppLines } from '../../animartrix/codegen'
import type { EmitContext, NodeEmitter, NodeEmitters } from '../../codegen/emitContext'
import { spectrumThirdBounds } from '../../state/evaluator/signals'
import { cppComment, floatLit, seedProp } from '../../codegen/cppLiterals'
import { driftPhasesCpp, phaseTag, speedPhaseCpp } from '../shared/speedClockCpp'
import { AUDIO_SPEED_NODE_TYPES, audioSpeedRateCpp } from './audioSpeed'
import { DRIFT_RATES, driftRateCpp } from './driftRates'
import {
  auroraFrameCpp, auroraPixelCpp, auroraRowCpp, cascadeFrameCpp, cascadePixelCpp, prismFrameCpp, prismPixelCpp,
  EMBER_PIXEL_CPP, KALEIDO_PIXEL_CPP, trailColumnPassCpp, trailRowPassCpp, MOSAIC_PIXEL_CPP, WAVES_PIXEL_CPP, bloomFrameCpp, emberFrameCpp, wavesFrameCpp, bloomPixelCpp, kaleidoFrameCpp, ringsFrameCpp, ringsPixelCpp, shockFrameCpp, shockPixelCpp, stormFrameCpp, stormPixelCpp,
  turbulentFrameCpp, turbulentPixelCpp, wellFrameCpp, wellPixelCpp, WELL_INDEX_CPP,
} from '../shared/integerPatterns'
import {
  WAVE_GAIN_MAX, WAVE_GAIN_MIN, WAVE_PALETTE_BASE, WAVE_PALETTE_SPAN, WAVE_RING_BASE, WAVE_RING_SLACK, WAVE_RING_SPAN,
  WAVE_SAMPLES, WAVE_SMOOTHING_MAX, WAVE_STYLES, WAVE_THICKNESS_MAX, WAVE_THICKNESS_MIN,
} from '../../state/evaluator/waveform'
import {
  BEAT_FLASH_ATTACK_MAX_SEC, VOCAL_AURORA_MIN_INPUT_GAIN, VOCAL_AURORA_MAX_INPUT_GAIN,
  beatFlashMode, beatFlashUsesPalette, danceFlashUsesPalette, emberUsesPalette, gravityWellUsesPalette,
} from './evaluate'
import { METER_PEAK_FALL, METER_PEAK_HOLD, meterOrigin } from './levelMeter'
import { trebleSparksFadeByCpp } from './trebleSparks'
import { demoDrumsCpp } from './demoDrums'
import { colorTrailsIndependent, colorTrailsKeepCpp } from './colorTrails'
import { envelopeDtCpp, keepOverCpp } from '../shared/envelopeClock'
import { audioBandsCpp } from './audioBands'
import {
  DANCE_FIGURE_COUNT, DANCE_FLASH_BEAT_WAIT_MS, DANCE_FLASH_FIRST_MIN_MS, DANCE_FLASH_FIRST_SPAN_MS,
  DANCE_FLASH_HOLD_MS, danceFlashGap, DANCE_LCG_A, DANCE_LCG_C,
  DANCE_SIZE, danceRowsLiteral,
} from './danceFlash'

/**
 * Spectrum Visualizer's Three Band style. A wired band wins; an unwired one
 * is that third of the resampled spectrum, the split FFT Analyzer makes.
 */
function threeBandCpp({ node, id, p, ln, f, ownBuf, incoming, paletteExpr, needsT, hasExplicitAudioInput }: EmitContext): void {
  needsT.v = true
  const ob = ownBuf()
  const bands = Math.max(4, Math.min(32, Math.round(Number(p.bands ?? 16))))
  const audioConnected = hasExplicitAudioInput(node.id)
  const thirds = spectrumThirdBounds(bands)
  // An unwired band is its spectrum third eased by Smoothing per 60th of a
  // second (keepOver), as the preview eases it; a wired band reads the wire.
  const ports = ['bass', 'mids', 'treble']
  const eased = ports.some((port) => !incoming.has(`${node.id}:${port}`))
  const band = (port: string, i: number) => {
    if (incoming.has(`${node.id}:${port}`)) return f(port, port, 0)
    return `_svTB_${id}[${i}]`
  }
  const energy = f('reactivity', 'reactivity', 0.7)
  const speed = f('speed', 'speed', 0.6)
  const pal = paletteExpr(node.id, 'paletteIn', p)
  const mirror = p.mirror !== false
  ln(`  { // SpectrumVisualizer · Three Band`)
  // The spectrum is read only for an unwired band.
  if (eased) ln(`    float _svGain=constrain(${f('gain', 'gain', 1.25)},0.25f,4.0f);`)
  if (eased) ln(`    float _svBands[${bands}]={0};`)
  if (eased) ln(`    for(int _b=0;_b<${bands};_b++){ int _lo=(_b*32)/${bands},_hi=max(_lo+1,((_b+1)*32+${bands - 1})/${bands}); float _sum=0.0f; for(int _i=_lo;_i<_hi;_i++) _sum+=${audioConnected ? '_audioSpectrum[_i]' : '0.0f'}; _svBands[_b]=_sum/(_hi-_lo); }`)
  if (eased) {
    ln(`    static float _svTB_${id}[3]={-1.0f,-1.0f,-1.0f};`)
    for (const line of envelopeDtCpp(`_svTB${id}`)) ln(`    ${line}`)
    ln(`    float _svKeep=${keepOverCpp(`constrain(${f('smoothing', 'smoothing', 0.58)},0.0f,0.95f)`, `_svTB${id}Dt`)};`)
    thirds.forEach(([from, to], i) => {
      if (incoming.has(`${node.id}:${ports[i]}`)) return
      const raw = `constrain((${Array.from({ length: to - from }, (_, k) => `_svBands[${from + k}]`).join('+')})/${(to - from).toFixed(1)}f*_svGain,0.0f,1.0f)`
      ln(`    { float _r=${raw}; _svTB_${id}[${i}]=_svTB_${id}[${i}]<0.0f?_r:_svTB_${id}[${i}]*_svKeep+_r*(1.0f-_svKeep); }`)
    })
  }
  const bass = band('bass', 0), mids = band('mids', 1), treble = band('treble', 2)
  ln(`    fill_solid(${ob}, NUM_LEDS, CRGB::Black);`)
  ln(`    float _b = min(1.0f, max(0.0f, ${bass})), _m = min(1.0f, max(0.0f, ${mids})), _t = min(1.0f, max(0.0f, ${treble}));`)
  ln(`    float _strength = min(1.0f, max(0.0f, ${energy}));`)
  ln(`    float _spd = min(1.0f, max(0.0f, ${speed}));`)
  ln(`    const int _cols = max(1, ${mirror ? '((WIDTH + 1) / 2)' : 'WIDTH'});`)
  ln(`    float _levels[3] = { _b, _m, _t };`)
  ln(`    float _geomRate = 0.45f + _spd * 3.2f;`)
  const phRipple = speedPhaseCpp(ln, phaseTag(id, 'ripple'), '_geomRate * (1.1f + _t * 1.8f)')
  const phShimmer = speedPhaseCpp(ln, phaseTag(id, 'shimmer'), '_geomRate * (2.0f + _m * 2.5f)')
  const phPulse = speedPhaseCpp(ln, phaseTag(id, 'pulse'), '_geomRate * (1.4f + _b * 1.6f)')
  const phPalette = speedPhaseCpp(ln, phaseTag(id, 'palette'), '0.08f + _spd * 0.42f')
  ln(`    float _paletteScroll = ${phPalette};`)
  ln(`    for (int _x = 0; _x < _cols; _x++) {`)
  ln(`      float _nx = _cols <= 1 ? 0.0f : (float)_x / (float)(_cols - 1);`)
  ln(`      float _spec = _nx * 2.0f;`)
  ln(`      int _left = (int)floorf(_spec);`)
  ln(`      int _right = min(2, _left + 1);`)
  ln(`      float _mix = _spec - (float)_left;`)
  ln(`      float _base = _levels[_left] * (1.0f - _mix) + _levels[_right] * _mix;`)
  ln(`      float _ripple = sinf(_nx * 10.5f - ${phRipple}) * 0.08f * _strength;`)
  ln(`      float _shimmer = max(0.0f, sinf(_nx * 21.0f + ${phShimmer})) * 0.06f * _t * _strength;`)
  ln(`      float _level = min(1.0f, max(0.0f, _base * (0.45f + _strength * 0.9f) + _ripple + _shimmer));`)
  ln(`      int _barH = max(0, (int)roundf(_level * HEIGHT));`)
  ln(`      for (int _row = 0; _row < _barH; _row++) {`)
  ln(`        int _y = HEIGHT - 1 - _row;`)
  ln(`        float _vertical = HEIGHT <= 1 ? 0.0f : (float)_row / (float)(HEIGHT - 1);`)
  ln(`        float _pulse = 0.72f + 0.28f * sinf(_vertical * 6.2f - ${phPulse});`)
  ln(`        float _v = min(1.0f, max(0.0f, (0.28f + _vertical * 0.72f) * _pulse));`)
  ln(`        float _pt = _nx + _paletteScroll + _vertical * (0.12f + _m * 0.12f) + _spec * 0.08f;`)
  ln(`        CRGB _px = ColorFromPalette(${pal}, (uint8_t)((_pt - floorf(_pt)) * 255), 255, ${paletteBlendCpp('position')});`)
  ln(`        _px.nscale8((uint8_t)(_v * 255));`)
  ln(`        ${ob}[_y * WIDTH + _x] = _px;`)
  if (mirror) ln(`        ${ob}[_y * WIDTH + (WIDTH - 1 - _x)] = _px;`)
  ln(`      }`)
  ln(`      if (_barH > 0) {`)
  ln(`        int _peakY = max(0, HEIGHT - _barH);`)
  ln(`        float _pkt = _nx + _paletteScroll + _spec * 0.08f;`)
  ln(`        CRGB _peak = ColorFromPalette(${pal}, (uint8_t)((_pkt - floorf(_pkt)) * 255), 255, ${paletteBlendCpp('position')});`)
  ln(`        _peak.nscale8((uint8_t)(min(1.0f, 0.6f + _t * 0.35f + _strength * 0.2f) * 255));`)
  ln(`        ${ob}[_peakY * WIDTH + _x] = _peak;`)
  if (mirror) ln(`        ${ob}[_peakY * WIDTH + (WIDTH - 1 - _x)] = _peak;`)
  ln(`      }`)
  ln(`    }`)
  ln(`  }`)
}

const EMITTERS: NodeEmitters = {
  // Keep in lockstep with the `LevelMeter` evaluator: fill, origin distance
  // and the peak marker's hold-then-fall (levelMeter.ts), on the wall clock.
  LevelMeter({ node, id, p, ln, f, ownBuf, paletteExpr }) {
    const ob = ownBuf()
    const horizontal = String(p.axis ?? 'horizontal') !== 'vertical'
    const origin = meterOrigin(p.origin)
    const hold = Math.max(METER_PEAK_HOLD.min, Math.min(METER_PEAK_HOLD.max, Number(p.peakHold ?? METER_PEAK_HOLD.default)))
    const pal = paletteExpr(node.id, 'paletteIn', p)
    const dist = origin === 'end' ? '_span-1.0f-_c' : origin === 'center' ? 'fabsf(_c-(_span-1.0f)/2.0f)*2.0f' : '_c'
    ln(`  { // Level Meter`)
    ln(`    float _lv=constrain(${f('level', 'level', 0.5)},0.0f,1.0f),_span=${horizontal ? 'WIDTH' : 'HEIGHT'}; int _fill=(int)floorf(_lv*_span+0.5f);`)
    // Whole milliseconds: float seconds since power-on lose resolution within a day.
    ln(`    static float _pk_${id}=0.0f; static uint32_t _pkS_${id}=0,_pkT_${id}=0; static bool _pkI_${id}=false; uint32_t _now=millis(); float _dt=_pkI_${id}?(_now-_pkT_${id})/1000.0f:0.0f; _pkT_${id}=_now; _pkI_${id}=true;`)
    ln(`    if(_lv>=_pk_${id}){ _pk_${id}=_lv; _pkS_${id}=_now; } else if((_now-_pkS_${id})/1000.0f>${floatLit(hold)}) _pk_${id}=fmaxf(_lv,_pk_${id}-${floatLit(METER_PEAK_FALL)}*_dt);`)
    ln(`    int _pc=${hold > 0 ? `(int)floorf(_pk_${id}*_span+0.5f)-1` : '-1'}; CRGB _pkc=ColorFromPalette(${pal},255,255,LINEARBLEND_NOWRAP);`)
    ln(`    for(int _y=0;_y<HEIGHT;_y++) for(int _x=0;_x<WIDTH;_x++){ float _c=${horizontal ? '(float)_x' : '(float)_y'},_d=${dist}; CRGB _px;`)
    ln(`      if(_pc>=0&&(int)floorf(_d)==_pc) _px=_pkc; else if(_d>=_fill) _px=CRGB::Black; else _px=ColorFromPalette(${pal},(uint8_t)((_span>1.0f?_d/(_span-1.0f):0.0f)*255.0f),255,LINEARBLEND_NOWRAP);`)
    ln(`      ${ob}[_y*WIDTH+_x]=_px; } }`)
  },
  SpectrumVisualizer(ctx) {
    if (ctx.p.style === 'Three Band') { threeBandCpp(ctx); return }
    const { node, id, p, ln, f, ownBuf, hasExplicitAudioInput, paletteExpr } = ctx
    const style = String(p.style ?? 'Bars')
    // The waterfall scrolls last frame's rows down rather than redrawing them.
    const ob = ownBuf({ persists: style === 'Waterfall' })
    // `bands` sizes a stack array and composes literals of its own
    // (`${bands - 1}.0f`), so it has nothing to branch on at runtime and
    // stays a property. The rest become per-frame locals, each keeping the
    // clamp it had as a TypeScript `Math.max`/`Math.min` so the bound still
    // holds on a wired value — these knobs are not normalised, so an audio
    // band wired straight in arrives outside every one of these domains.
    const bands = Math.max(4, Math.min(32, Math.round(Number(p.bands ?? 16))))
    const pal = paletteExpr(node.id, 'paletteIn', p)
    const audioConnected = hasExplicitAudioInput(node.id)
    ln(`  { // SpectrumVisualizer · ${cppComment(style)}`)
    ln(`    static float _svLevel_${id}[WIDTH]={0},_svPeak_${id}[WIDTH]={0},_svVelocity_${id}[WIDTH]={0};`)
    ln(`    static uint32_t _svHold_${id}[WIDTH]={0},_svLast_${id}=0;`)
    ln(`    uint32_t _svNow=millis(); float _svDt=_svLast_${id} ? constrain((_svNow-_svLast_${id})/1000.0f,0.0f,0.1f) : (1.0f/60.0f); _svLast_${id}=_svNow;`)
    ln(`    float _svGain=constrain(${f('gain', 'gain', 1.25)},0.25f,4.0f);`)
    ln(`    float _svSmooth=constrain(${f('smoothing', 'smoothing', 0.58)},0.0f,0.95f);`)
    ln(`    float _svTilt=constrain(${f('tilt', 'tilt', 0.2)},0.0f,1.0f)*1.8f;`)
    ln(`    uint32_t _svHoldMs=(uint32_t)constrain((${f('peakHold', 'peakHold', 0.4)})*1000.0f,0.0f,2000.0f);`)
    ln(`    float _svGrav=constrain(${f('peakGravity', 'peakGravity', 1.8)},0.2f,6.0f);`)
    ln(`    float _svBands[${bands}]={0};`)
    ln(`    for(int _b=0;_b<${bands};_b++){ int _lo=(_b*32)/${bands},_hi=max(_lo+1,((_b+1)*32+${bands - 1})/${bands}); float _sum=0.0f; for(int _i=_lo;_i<_hi;_i++) _sum+=${audioConnected ? '_audioSpectrum[_i]' : '0.0f'}; _svBands[_b]=_sum/(_hi-_lo); }`)
    ln(`    float _svRetain=powf(_svSmooth,_svDt*60.0f);`)
    ln(`    for(int _x=0;_x<WIDTH;_x++){`)
    ln(`      float _pos=WIDTH<=1?0.0f:_x/(float)(WIDTH-1)*${bands - 1}.0f; int _left=(int)floorf(_pos),_right=min(${bands - 1},_left+1); float _mix=_pos-_left;`)
    ln(`      float _freq=${bands <= 1 ? '0.0f' : `_pos/${bands - 1}.0f`}; float _raw=_svBands[_left]*(1.0f-_mix)+_svBands[_right]*_mix; float _target=constrain(_raw*_svGain*(1.0f+_freq*_svTilt),0.0f,1.0f);`)
    ln(`      _svLevel_${id}[_x]=_svLevel_${id}[_x]*_svRetain+_target*(1.0f-_svRetain);`)
    ln(`      if(_svLevel_${id}[_x]>=_svPeak_${id}[_x]){ _svPeak_${id}[_x]=_svLevel_${id}[_x]; _svVelocity_${id}[_x]=0.0f; _svHold_${id}[_x]=_svNow+_svHoldMs; }`)
    ln(`      else if((int32_t)(_svNow-_svHold_${id}[_x])>=0){ _svVelocity_${id}[_x]+=_svGrav*_svDt; _svPeak_${id}[_x]=max(_svLevel_${id}[_x],_svPeak_${id}[_x]-_svVelocity_${id}[_x]*_svDt); }`)
    ln(`    }`)
    ln(`    auto _svColor=[&](float _amount,float _brightness)->CRGB{ return ColorFromPalette(${pal},(uint8_t)(constrain(0.14f+_amount*0.82f,0.0f,1.0f)*255.0f),(uint8_t)(constrain(_brightness,0.0f,1.0f)*255.0f), ${paletteBlendCpp('amount')}); };`)

    if (style === 'Waterfall') {
      ln(`    static uint32_t _svWaterfall_${id}=0; if(!_svWaterfall_${id})_svWaterfall_${id}=_svNow;`)
      ln(`    float _svWfSpeed=constrain(${f('waterfallSpeed', 'waterfallSpeed', 10)},1.0f,30.0f);`)
      ln(`    int _steps=min(HEIGHT,(int)((_svNow-_svWaterfall_${id})*_svWfSpeed/1000.0f));`)
      ln(`    if(_steps>0){ _svWaterfall_${id}+=(uint32_t)(_steps*(1000.0f/_svWfSpeed)); for(int _step=0;_step<_steps;_step++){`)
      ln(`      if(HEIGHT>1)::memmove(${ob},${ob}+WIDTH,sizeof(CRGB)*WIDTH*(HEIGHT-1));`)
      ln(`      for(int _x=0;_x<WIDTH;_x++){ float _lv=constrain(_svLevel_${id}[_x],0.0f,1.0f); ${ob}[(HEIGHT-1)*WIDTH+_x]=_lv<0.02f?CRGB::Black:_svColor(_lv,0.25f+_lv*0.75f); }`)
      ln(`    } }`)
    } else if (style === 'Orbit') {
      ln(`    fill_solid(${ob},NUM_LEDS,CRGB::Black); float _cx=(WIDTH-1)*0.5f,_cy=(HEIGHT-1)*0.5f,_minDim=max(2,min(WIDTH,HEIGHT)); float _pixelRadius=0.72f/_minDim;`)
      ln(`    for(int _y=0;_y<HEIGHT;_y++)for(int _x=0;_x<WIDTH;_x++){ float _dx=(_x-_cx)/_minDim,_dy=(_y-_cy)/_minDim,_radius=hypotf(_dx,_dy); float _angle=fmodf(atan2f(_dy,_dx)+TWO_PI*1.25f,TWO_PI)/TWO_PI; int _col=min(WIDTH-1,(int)(_angle*WIDTH)); float _lv=_svLevel_${id}[_col],_peak=_svPeak_${id}[_col]; float _outer=0.15f+_lv*0.32f,_peakRadius=0.15f+_peak*0.32f; if(_peak>0.015f&&fabsf(_radius-_peakRadius)<=_pixelRadius)${ob}[_y*WIDTH+_x]=ColorFromPalette(${pal},(uint8_t)(_angle*255.0f),255,LINEARBLEND); else if(_radius>=0.15f&&_radius<=_outer)${ob}[_y*WIDTH+_x]=ColorFromPalette(${pal},(uint8_t)(_angle*255.0f),(uint8_t)((0.34f+_lv*0.66f)*255.0f),LINEARBLEND); }`)
    } else if (style === 'Centre Mirror') {
      ln(`    fill_solid(${ob},NUM_LEDS,CRGB::Black); int _upper=(HEIGHT-1)/2,_lower=HEIGHT/2,_reach=max(1,HEIGHT/2);`)
      ln(`    for(int _x=0;_x<WIDTH;_x++){ int _len=(int)roundf(_svLevel_${id}[_x]*_reach); for(int _row=0;_row<_len;_row++){ float _amount=_reach<=1?1.0f:_row/(float)(_reach-1); CRGB _c=_svColor(_amount,0.4f+_amount*0.6f); if(_upper-_row>=0)${ob}[(_upper-_row)*WIDTH+_x]=_c; if(_lower+_row<HEIGHT)${ob}[(_lower+_row)*WIDTH+_x]=_c; } int _po=(int)roundf(_svPeak_${id}[_x]*_reach); if(_svPeak_${id}[_x]>0.015f){ CRGB _p=_svColor(_svPeak_${id}[_x],1.0f); if(_upper-_po>=0)${ob}[(_upper-_po)*WIDTH+_x]=_p; if(_lower+_po<HEIGHT)${ob}[(_lower+_po)*WIDTH+_x]=_p; } }`)
    } else {
      const ribbon = style === 'Ribbon'
      ln(`    fill_solid(${ob},NUM_LEDS,CRGB::Black);`)
      ln(`    for(int _x=0;_x<WIDTH;_x++){ int _barH=(int)roundf(_svLevel_${id}[_x]*HEIGHT); for(int _row=0;_row<_barH;_row++){ int _y=HEIGHT-1-_row; float _amount=HEIGHT<=1?1.0f:_row/(float)(HEIGHT-1); float _brightness=${ribbon ? '(_row==_barH-1?1.0f:0.18f+_amount*0.42f)' : '0.34f+_amount*0.66f'}; ${ob}[_y*WIDTH+_x]=_svColor(_amount,_brightness); } int _py=HEIGHT-1-(int)roundf(_svPeak_${id}[_x]*(HEIGHT-1)); if(_svPeak_${id}[_x]>0.015f&&_py>=0&&_py<HEIGHT)${ob}[_py*WIDTH+_x]=_svColor(_svPeak_${id}[_x],1.0f); }`)
    }
    if (!audioConnected) ln(`    // Connect an Audio source to populate the spectrum on-device.`)
    ln(`  }`)
  },
  // The Waveform drawing mirrors drawWaveform in state/evaluator/waveform.ts.
  Waveform({ node, id, p, ln, f, ownBuf, seedFrom, paletteExpr, hasExplicitAudioInput, nativeFastLedAudio }) {
    const ob = ownBuf()
    const style = (WAVE_STYLES as readonly string[]).includes(String(p.style)) ? String(p.style) : 'line'
    const pal = paletteExpr(node.id, 'paletteIn', p)
    // `_audioWave` exists only with the live FastLED engine; anything else is silence.
    const live = hasExplicitAudioInput(node.id) && nativeFastLedAudio
    const W = `_wv_${id}`
    const N = WAVE_SAMPLES
    ln(`  { // Waveform · ${style}`)
    ln(`    static float ${W}[${N}]={0}; static uint32_t ${W}Last=0;`)
    ln(`    ${seedFrom('base')}`)
    ln(`    uint32_t _wvNow=millis(); float _wvDt=${W}Last ? constrain((_wvNow-${W}Last)/1000.0f,0.0f,0.1f) : (1.0f/60.0f); ${W}Last=_wvNow;`)
    ln(`    float _wvGain=constrain(${f('gain', 'gain', 2)},${floatLit(WAVE_GAIN_MIN)},${floatLit(WAVE_GAIN_MAX)});`)
    ln(`    float _wvTh=constrain(${f('thickness', 'thickness', 1)},${floatLit(WAVE_THICKNESS_MIN)},${floatLit(WAVE_THICKNESS_MAX)});`)
    ln(`    float _wvRetain=powf(constrain(${f('smoothing', 'smoothing', 0.3)},0.0f,${floatLit(WAVE_SMOOTHING_MAX)}),_wvDt*60.0f);`)
    ln(`    for(int _i=0;_i<${N};_i++) ${W}[_i]=${W}[_i]*_wvRetain+${live ? '_audioWave[_i]' : '0.0f'}*(1.0f-_wvRetain);`)
    ln(`    auto _wvAt=[&](float _pos,bool _wrap)->float{ int _i0=(int)floorf(_pos); if(_i0>${N - 1})_i0=${N - 1}; int _i1=_wrap?(_i0+1)%${N}:min(${N - 1},_i0+1); float _m=_pos-floorf(_pos); return constrain((${W}[_i0]*(1.0f-_m)+${W}[_i1]*_m)*_wvGain,-1.0f,1.0f); };`)
    ln(`    auto _wvPaint=[&](int _x,int _y,float _amt){ ${ob}[_y*WIDTH+_x]=ColorFromPalette(${pal},(uint8_t)(constrain(${floatLit(WAVE_PALETTE_BASE)}+constrain(_amt,0.0f,1.0f)*${floatLit(WAVE_PALETTE_SPAN)},0.0f,1.0f)*255.0f),255, ${paletteBlendCpp('amount')}); };`)
    if (style === 'ring') {
      ln(`    float _minR=min(WIDTH,HEIGHT)/2.0f,_cx=(WIDTH-1)*0.5f,_cy=(HEIGHT-1)*0.5f;`)
      ln(`    for(int _y=0;_y<HEIGHT;_y++)for(int _x=0;_x<WIDTH;_x++){ float _dx=_x-_cx,_dy=_y-_cy; float _fr=atan2f(_dy,_dx)/TWO_PI; _fr-=floorf(_fr); float _v=_wvAt(_fr*${N}.0f,true); float _tg=_minR*${floatLit(WAVE_RING_BASE)}+_v*_minR*${floatLit(WAVE_RING_SPAN)}; if(fabsf(hypotf(_dx,_dy)-_tg)<=_wvTh*0.5f+${floatLit(WAVE_RING_SLACK)})_wvPaint(_x,_y,fabsf(_v)); }`)
    } else {
      const cond = style === 'filled'
        ? '_y>=fminf(_lo,_yc)-0.5f&&_y<=fmaxf(_hi,_yc)+0.5f'
        : style === 'mirror'
          ? 'fabsf(_y-_yc)<=fmaxf(fabsf(_yc-_lo),fabsf(_yc-_hi))+0.5f'
          : '_y>=_lo-_wvTh*0.5f&&_y<=_hi+_wvTh*0.5f'
      // Each column joins its sample to the next one's, carried forward
      // rather than kept in a column array: a string's WIDTH is its length,
      // and two floats a column on the loop stack outgrew the task's stack.
      ln(`    float _yc=(HEIGHT-1)*0.5f; auto _wvCol=[&](int _x)->float{ return _wvAt(WIDTH<=1?0.0f:_x/(float)(WIDTH-1)*${N - 1}.0f,false); };`)
      ln(`    float _wvV=_wvCol(0);`)
      ln(`    for(int _x=0;_x<WIDTH;_x++){ int _nx=min(WIDTH-1,_x+1); float _wvVn=_nx==_x?_wvV:_wvCol(_nx); float _y0=_yc-_wvV*_yc,_y1=_yc-_wvVn*_yc; float _lo=fminf(_y0,_y1),_hi=fmaxf(_y0,_y1);`)
      ln(`      for(int _y=0;_y<HEIGHT;_y++){ if(${cond})_wvPaint(_x,_y,fabsf(_wvV)); } _wvV=_wvVn; }`)
    }
    if (!live) ln(`    // Connect an Audio source to draw the waveform on-device.`)
    ln(`  }`)
  },
  BassPulse(ctx) {
    const { node, p, ln, ownBuf, paletteExpr } = ctx
    const bands = audioBandsCpp(ctx, ['bass'])
    const ob = ownBuf()
    const pal = paletteExpr(node.id, 'paletteIn', p)
    const bass = bands.f('bass', 'bass', 0.5)
    ln(`  { float _lv = ${finiteClampCpp(bass)}; float _v = sqrtf(_lv);`)
    ln(`    CRGB _c = ColorFromPalette(${pal}, (uint8_t)(_lv * 255), 255, ${paletteBlendCpp('amount')}); _c.nscale8((uint8_t)(_v * 255));`)
    ln(`    fill_solid(${ob}, NUM_LEDS, _c); }`)
  },
  BassRings(ctx) {
    const { node, id, p, ln, f, ownBuf, paletteExpr, needsT } = ctx
    const bands = audioBandsCpp(ctx, ['bass'])
    needsT.v = true
    const ob = ownBuf()
    const bass = bands.f('bass', 'bass', 0.5)
    const energy = f('reactivity', 'reactivity', 0.7)
    const speed = audioSpeedRateCpp(f('speed', 'speed', 0.5))
    const pal = paletteExpr(node.id, 'paletteIn', p)
    ln(`  {`)
    ln(`    float _b = min(1.0f, max(0.0f, ${bass}));`)
    ln(`    float _strength = min(1.0f, max(0.0f, ${energy}));`)
    ln(`    float _spd = min(2.0f, max(0.0f, ${speed}));`)
    ln(`    float _cx = WIDTH * 0.5f, _cy = HEIGHT * 0.5f, _maxD = sqrtf(_cx * _cx + _cy * _cy);`)
    ln(`    float _motion = _spd * (0.75f + _b * 1.75f * _strength);`)
    const ph = speedPhaseCpp(ln, phaseTag(id), '1.2f + _motion * 4.8f')
    ln(`    float _phase = ${ph};`)
    ln(`    float _rings = 4.0f + _b * 8.0f * _strength;`)
    ln(`    float _floor = 0.04f + _b * 0.1f * _strength;`)
    ln(`    float _gain = 0.16f + _b * 0.84f * _strength;`)
    // Integer kernel (shared/integerPatterns.ts): the floats run once a frame.
    for (const line of ringsFrameCpp('_maxD', '_rings', '_phase', '_floor', '_gain', id)) ln(`    ${line}`)
    ln(`    for (int _y = 0; _y < HEIGHT; _y++) for (int _x = 0; _x < WIDTH; _x++) {`)
    for (const line of ringsPixelCpp(id)) ln(`      ${line}`)
    ln(`      int _i = _y * WIDTH + _x;`)
    ln(`      ${ob}[_i] = ColorFromPalette(${pal}, _brIdx, 255, ${paletteBlendCpp('position')});`)
    ln(`      ${ob}[_i].nscale8(_brV);`)
    ln(`    }`)
    ln(`  }`)
  },
  MidrangeWaves(ctx) {
    const { node, id, p, ln, f, ownBuf, paletteExpr, needsT } = ctx
    const bands = audioBandsCpp(ctx, ['mids'])
    needsT.v = true
    const ob = ownBuf()
    const mids = bands.f('mids', 'mids', 0.5)
    const energy = f('reactivity', 'reactivity', 0.7)
    const speed = audioSpeedRateCpp(f('speed', 'speed', 0.5))
    const pal = paletteExpr(node.id, 'paletteIn', p)
    ln(`  {`)
    ln(`    float _m = ${mids}, _intensity = ${energy}, _spd = ${speed};`)
    ln(`    float _mAmt = min(1.0f, max(0.0f, _m));`)
    ln(`    float _strength = min(1.0f, max(0.0f, _intensity));`)
    ln(`    float _motion = _spd * (1.0f + _mAmt * 1.5f * _strength);`)
    const ph = speedPhaseCpp(ln, phaseTag(id), '_motion')
    // Integer kernel (shared/integerPatterns.ts): the floats run once a frame.
    for (const line of wavesFrameCpp(ph, '(0.7f + _mAmt * 1.8f * _strength)', 'min(1.0f, 0.1f + powf(_mAmt, 0.65f) * 1.25f * _strength)')) ln(`    ${line}`)
    ln(`    for (int _y = 0; _y < HEIGHT; _y++) for (int _x = 0; _x < WIDTH; _x++) {`)
    for (const line of WAVES_PIXEL_CPP) ln(`      ${line}`)
    ln(`      ${ob}[_y * WIDTH + _x] = ColorFromPalette(${pal}, _mwIdx, 255, ${paletteBlendCpp('amount')});`)
    ln(`      ${ob}[_y * WIDTH + _x].nscale8(_mwV);`)
    ln(`    }`)
    ln(`  }`)
  },
  MidrangeBloom(ctx) {
    const { node, id, p, ln, f, ownBuf, paletteExpr, needsT } = ctx
    const bands = audioBandsCpp(ctx, ['mids'])
    needsT.v = true
    const ob = ownBuf()
    const mids = bands.f('mids', 'mids', 0.5)
    const energy = f('reactivity', 'reactivity', 0.7)
    const speed = audioSpeedRateCpp(f('speed', 'speed', 0.5))
    const pal = paletteExpr(node.id, 'paletteIn', p)
    ln(`  {`)
    ln(`    float _m = ${mids}, _intensity = ${energy}, _spd = ${speed};`)
    ln(`    float _mAmt = min(1.0f, max(0.0f, _m));`)
    ln(`    float _strength = min(1.0f, max(0.0f, _intensity));`)
    ln(`    float _motion = min(2.0f, max(0.0f, _spd)) * (0.8f + _mAmt * 2.2f * _strength);`)
    const ph = speedPhaseCpp(ln, phaseTag(id), '_motion')
    // Integer kernel (shared/integerPatterns.ts): the floats run once a frame.
    for (const line of bloomFrameCpp(ph, '_mAmt', '_strength', id)) ln(`    ${line}`)
    ln(`    for (int _y = 0; _y < HEIGHT; _y++) for (int _x = 0; _x < WIDTH; _x++) {`)
    for (const line of bloomPixelCpp(id)) ln(`      ${line}`)
    ln(`      ${ob}[_y * WIDTH + _x] = ColorFromPalette(${pal}, _mbIdx, 255, ${paletteBlendCpp('position')});`)
    ln(`      ${ob}[_y * WIDTH + _x].nscale8(_mbV);`)
    ln(`    }`)
    ln(`  }`)
  },
  TrebleSparks(ctx) {
    const { node, p, ln, f, ownBuf, paletteExpr } = ctx
    const bands = audioBandsCpp(ctx, ['treble'])
    const ob = ownBuf({ persists: true })
    const treble = bands.f('treble', 'treble', 0.5)
    const density = f('density', 'density', 0.5)
    const pal = paletteExpr(node.id, 'paletteIn', p)
    ln(`  {`)
    ln(`    float _t = ${treble}, _d = ${density};`)
    ln(`    fadeToBlackBy(${ob}, NUM_LEDS, ${trebleSparksFadeByCpp('constrain(_t, 0.0f, 1.0f)')});`)
    ln(`    int _spawns = (int)(NUM_LEDS * constrain(_d, 0.0f, 1.0f) * (0.03f + constrain(_t, 0.0f, 1.0f) * 0.12f));`)
    ln(`    if (_spawns < 1 && _d * _t > 0.05f) _spawns = 1;`)
    // Out of 256, so a full chance always fires, as `Math.random() > 1` never does.
    ln(`    int _spawnChance = (int)((0.2f + constrain(_t, 0.0f, 1.0f) * 0.8f) * 256.0f);`)
    ln(`    for (int _s = 0; _s < _spawns; _s++) if (random8() < _spawnChance) {`)
    ln(`      int _x = random16(WIDTH), _y = random16(HEIGHT), _i = _y * WIDTH + _x;`)
    ln(`      CRGB _spark = blend(ColorFromPalette(${pal}, random8(), 255, ${paletteBlendCpp('position')}), CRGB::White, (uint8_t)(89 + constrain(_t, 0.0f, 1.0f) * 89));`)
    ln(`      _spark.nscale8((uint8_t)(min(255.0f, (0.7f + constrain(_t, 0.0f, 1.0f) * 0.6f) * (140 + random8(116)))));`)
    ln(`      ${ob}[_i] += _spark;`)
    ln(`      CRGB _edge = _spark; _edge.nscale8((uint8_t)(107));`)
    ln(`      if (_x > 0) ${ob}[_i - 1] += _edge; if (_x + 1 < WIDTH) ${ob}[_i + 1] += _edge;`)
    ln(`      if (_y > 0) ${ob}[_i - WIDTH] += _edge; if (_y + 1 < HEIGHT) ${ob}[_i + WIDTH] += _edge;`)
    ln(`      CRGB _corner = _spark; _corner.nscale8((uint8_t)(41));`)
    ln(`      if (_x > 0 && _y > 0) ${ob}[_i - WIDTH - 1] += _corner;`)
    ln(`      if (_x + 1 < WIDTH && _y > 0) ${ob}[_i - WIDTH + 1] += _corner;`)
    ln(`      if (_x > 0 && _y + 1 < HEIGHT) ${ob}[_i + WIDTH - 1] += _corner;`)
    ln(`      if (_x + 1 < WIDTH && _y + 1 < HEIGHT) ${ob}[_i + WIDTH + 1] += _corner;`)
    ln(`    }`)
    ln(`  }`)
  },
  TreblePrism(ctx) {
    const { node, id, p, ln, f, ownBuf, paletteExpr, needsT } = ctx
    const bands = audioBandsCpp(ctx, ['treble'])
    needsT.v = true
    const ob = ownBuf()
    const treble = bands.f('treble', 'treble', 0.5)
    const energy = f('reactivity', 'reactivity', 0.7)
    const speed = audioSpeedRateCpp(f('speed', 'speed', 0.5))
    const pal = paletteExpr(node.id, 'paletteIn', p)
    ln(`  {`)
    ln(`    float _t = min(1.0f, max(0.0f, ${treble}));`)
    ln(`    float _strength = min(1.0f, max(0.0f, ${energy}));`)
    ln(`    float _spd = min(2.0f, max(0.0f, ${speed}));`)
    ln(`    float _motion = _spd * (1.2f + _t * 3.2f * _strength);`)
    const ph = speedPhaseCpp(ln, phaseTag(id), '_motion')
    // Integer kernel (shared/integerPatterns.ts): the floats run once a frame.
    for (const line of prismFrameCpp(ph, '_t', '_strength', id)) ln(`    ${line}`)
    ln(`    for (int _y = 0; _y < HEIGHT; _y++) for (int _x = 0; _x < WIDTH; _x++) {`)
    for (const line of prismPixelCpp(id)) ln(`      ${line}`)
    ln(`      int _i = _y * WIDTH + _x;`)
    ln(`      ${ob}[_i] = ColorFromPalette(${pal}, (uint8_t)(((_x + _y) * 255) / (WIDTH + HEIGHT)), 255, ${paletteBlendCpp('position')});`)
    ln(`      ${ob}[_i].nscale8(_pv);`)
    ln(`    }`)
    ln(`  }`)
  },
  AudioCascade(ctx) {
    const { node, id, p, ln, f, ownBuf, paletteExpr, needsT } = ctx
    const bands = audioBandsCpp(ctx, ['bass', 'mids', 'treble'])
    needsT.v = true
    const ob = ownBuf()
    const bass = bands.f('bass', 'bass', 0.5)
    const mids = bands.f('mids', 'mids', 0.5)
    const treble = bands.f('treble', 'treble', 0.5)
    const energy = f('reactivity', 'reactivity', 0.7)
    const speed = audioSpeedRateCpp(f('speed', 'speed', 0.5))
    const pal = paletteExpr(node.id, 'paletteIn', p)
    ln(`  {`)
    ln(`    float _b = min(1.0f, max(0.0f, ${bass})), _m = min(1.0f, max(0.0f, ${mids})), _t = min(1.0f, max(0.0f, ${treble}));`)
    ln(`    float _strength = min(1.0f, max(0.0f, ${energy}));`)
    ln(`    float _spd = min(2.0f, max(0.0f, ${speed}));`)
    ln(`    float _motion = _spd * (0.8f + (_b + _m + _t) * 1.4f * _strength);`)
    const phRibbon = speedPhaseCpp(ln, phaseTag(id, 'ribbon'), '_motion * (2.0f + _m * 3.0f * _strength)')
    const phSweep = speedPhaseCpp(ln, phaseTag(id, 'sweep'), '_motion * (1.4f + _b * 2.2f * _strength)')
    const phShimmer = speedPhaseCpp(ln, phaseTag(id, 'shimmer'), '_motion * (4.0f + _t * 8.0f * _strength)')
    const phPalette = speedPhaseCpp(ln, phaseTag(id, 'palette'), '_motion')
    // Integer kernel (shared/integerPatterns.ts): the floats run once a frame.
    for (const line of cascadeFrameCpp('_b', '_m', '_t', '_strength', phRibbon, phSweep, phShimmer, phPalette, id)) ln(`    ${line}`)
    ln(`    for (int _y = 0; _y < HEIGHT; _y++) for (int _x = 0; _x < WIDTH; _x++) {`)
    for (const line of cascadePixelCpp(id)) ln(`      ${line}`)
    ln(`      ${ob}[_y * WIDTH + _x] = ColorFromPalette(${pal}, _acIdx, 255, ${paletteBlendCpp('position')});`)
    ln(`      ${ob}[_y * WIDTH + _x].nscale8(_acV);`)
    ln(`    }`)
    ln(`  }`)
  },
  // Keep in lockstep with the `BeatFlash` evaluator: a rising Beat edge, an
  // envelope on the wall clock, and the same byte arithmetic for each mode.
  BeatFlash({ node, id, p, ln, f, channelColor, ownBuf, seedFrom, incoming, boolExpr, paletteExpr }) {
    const ob = ownBuf()
    const beat = boolExpr(node.id, 'beat')
    const attack = f('attack', 'attack', 0)
    const decay = `constrain(${f('decay', 'decay', 0.85)},0.0f,1.0f)`
    const intensity = f('intensity', 'intensity', 0.45)
    const mode = beatFlashMode(p.flashMode)
    const flashPal = beatFlashUsesPalette(p, incoming.has(`${node.id}:paletteIn`)) ? paletteExpr(node.id, 'paletteIn', p) : null
    const flashColor = channelColor(null, 255, 255, 255)
    const level = `_flash_${id}`
    const scaled = (ch: 'r' | 'g' | 'b') => `(uint8_t)constrain(_fc_${id}.${ch} * _feff_${id}, 0.0f, 255.0f)`
    const lighten = (ch: 'r' | 'g' | 'b') => `(uint8_t)constrain(((float)_fc_${id}.${ch} - ${ob}[_i].${ch}) * _feff_${id}, 0.0f, 255.0f)`
    ln(`  {`)
    ln(`    ${seedFrom('frame')}`)
    ln(`    static float ${level} = 0; static bool _flashRise_${id} = false, _flashPrev_${id} = false;`)
    for (const line of envelopeDtCpp(`_flash${id}`)) ln(`    ${line}`)
    ln(`    float _fAtkSec_${id} = max(0.0f, ${attack}) * ${BEAT_FLASH_ATTACK_MAX_SEC}f, _fDecay_${id} = ${decay};`)
    ln(`    bool _fBeat_${id} = (${beat}); if (_fBeat_${id} && !_flashPrev_${id}) _flashRise_${id} = true; _flashPrev_${id} = _fBeat_${id};`)
    ln(`    if (_flashRise_${id}) { ${level} = _fAtkSec_${id} > 0.0f ? min(1.0f, ${level} + _flash${id}Dt / _fAtkSec_${id}) : 1.0f; if (${level} >= 1.0f) _flashRise_${id} = false; }`)
    ln(`    else ${level} *= ${keepOverCpp(`_fDecay_${id}`, `_flash${id}Dt`)};`)
    ln(`    if (${level} >= 0.003f) {`)
    ln(`      float _feff_${id} = ${isCppNumber(intensity) ? 'max' : 'fmaxf'}(0.0f, ${level} * ${intensity});`)
    ln(`      CRGB _fc_${id} = ${flashPal ? `ColorFromPalette(${flashPal}, (uint8_t)((1.0f - ${level}) * 255), 255, ${paletteBlendCpp('amount')})` : flashColor};`)
    ln(`      for (int _i = 0; _i < NUM_LEDS; _i++) {`)
    if (mode === 'replace') {
      ln(`        ${ob}[_i] = CRGB(${scaled('r')}, ${scaled('g')}, ${scaled('b')});`)
    } else {
      for (const ch of ['r', 'g', 'b'] as const) {
        ln(`        ${ob}[_i].${ch} = qadd8(${ob}[_i].${ch}, ${mode === 'add' ? scaled(ch) : lighten(ch)});`)
      }
    }
    ln(`      }`)
    ln(`    }`)
    ln(`  }`)
  },
  // Keep in lockstep with the `DanceFlash` evaluator (danceFlash.ts): the
  // same artwork, nearest-neighbour fit to a centred square, and millisecond LCG schedule.
  DanceFlash({ node, id, p, ln, ownBuf, seedFrom, incoming, boolExpr, channelColor, needsT, paletteExpr }) {
    needsT.v = true
    const ob = ownBuf()
    // A missing seed is the evaluator's 1, not an unseeded 0: an older save
    // without the property repeats its poses in the preview, so it must here.
    const seed = seedProp({ seed: p.seed ?? 1 })
    const beatWired = incoming.has(`${node.id}:beat`)
    const beat = boolExpr(node.id, 'beat')
    const color = channelColor(null, 255, 255, 255)
    // The Gap select's range, baked: it sizes the wait, nothing reads it live.
    const gap = danceFlashGap(p.gap)
    const lcg = `_dfRng_${id}=_dfRng_${id}*${DANCE_LCG_A}u+${DANCE_LCG_C}u;`
    ln(`  { ${seedFrom('frame')} // Dance Flash`)
    ln(`    static const uint16_t _dfGlyph[4][16]={${danceRowsLiteral()}};`)
    if (seed) ln(`    static uint32_t _dfRng_${id}=${seed}u;`)
    ln(`    static float _dfNext_${id}=-1.0f,_dfUntil_${id}=-1.0f,_dfLast_${id}=-1.0f;`)
    ln(`    static uint8_t _dfFig_${id}=0; static bool _dfMir_${id}=false,_dfPrev_${id}=false,_dfInit_${id}=false;`)
    ln(`    if(!_dfInit_${id}||t<_dfLast_${id}){`)
    ln(`      _dfInit_${id}=true; _dfUntil_${id}=-1.0f; _dfPrev_${id}=false;`)
    if (seed) {
      ln(`      _dfRng_${id}=${seed}u; ${lcg}`)
      ln(`      _dfNext_${id}=(${DANCE_FLASH_FIRST_MIN_MS}u+(_dfRng_${id}%${DANCE_FLASH_FIRST_SPAN_MS}u))/1000.0f;`)
    } else {
      ln(`      _dfNext_${id}=(${DANCE_FLASH_FIRST_MIN_MS}u+(random16()%${DANCE_FLASH_FIRST_SPAN_MS}u))/1000.0f;`)
    }
    ln(`    }`)
    ln(`    _dfLast_${id}=t;`)
    if (beatWired) {
      ln(`    bool _dfBeat_${id}=${beat}; bool _dfRise_${id}=_dfBeat_${id}&&!_dfPrev_${id}; _dfPrev_${id}=_dfBeat_${id};`)
    }
    ln(`    bool _dfOn_${id}=t<_dfUntil_${id};`)
    ln(`    if(!_dfOn_${id}&&t>=_dfNext_${id}){`)
    if (beatWired) {
      ln(`      bool _dfLate_${id}=t>=_dfNext_${id}+(${DANCE_FLASH_BEAT_WAIT_MS}/1000.0f);`)
      ln(`      if(_dfRise_${id}||_dfLate_${id}){`)
    }
    if (seed) {
      ln(`      ${lcg} _dfFig_${id}=(uint8_t)(_dfRng_${id}%${DANCE_FIGURE_COUNT}u);`)
      ln(`      ${lcg} _dfMir_${id}=(_dfRng_${id}&1u)!=0u;`)
      ln(`      ${lcg} float _dfGap_${id}=(${gap.minMs}u+(_dfRng_${id}%${gap.spanMs}u))/1000.0f;`)
    } else {
      ln(`      _dfFig_${id}=random8()%${DANCE_FIGURE_COUNT}; _dfMir_${id}=(random8()&1u)!=0u;`)
      // The span is wider than random16's range, so scale rather than mod.
      ln(`      float _dfGap_${id}=(${gap.minMs}u+(uint32_t)(((uint64_t)random16()*${gap.spanMs}u)>>16))/1000.0f;`)
    }
    ln(`      _dfUntil_${id}=t+${DANCE_FLASH_HOLD_MS}/1000.0f; _dfNext_${id}=_dfUntil_${id}+_dfGap_${id}; _dfOn_${id}=true;`)
    if (beatWired) ln(`      }`)
    ln(`    }`)
    // Palette runs down the figure, head to foot (danceFlashPaletteIndex).
    const pal = danceFlashUsesPalette(p, incoming.has(`${node.id}:paletteIn`)) ? paletteExpr(node.id, 'paletteIn', p) : null
    ln(pal ? `    if(_dfOn_${id}){` : `    if(_dfOn_${id}){ CRGB _dfCol_${id}=${color};`)
    // The largest square the matrix holds, centred (danceFit), so the
    // figure keeps its shape on a wide or tall panel.
    ln(`      int _dfS=max(1,min(WIDTH,HEIGHT)); int _dfOx=(WIDTH-_dfS)/2,_dfOy=(HEIGHT-_dfS)/2;`)
    ln(`      for(int _fy=0;_fy<_dfS;_fy++) for(int _fx=0;_fx<_dfS;_fx++){`)
    ln(`        int _sx=min(${DANCE_SIZE - 1},(_fx*${DANCE_SIZE})/_dfS); if(_dfMir_${id}) _sx=${DANCE_SIZE - 1}-_sx;`)
    ln(`        int _sy=min(${DANCE_SIZE - 1},(_fy*${DANCE_SIZE})/_dfS);`)
    const lit = pal
      ? `ColorFromPalette(${pal},(uint8_t)((_sy*255)/${DANCE_SIZE - 1}),255,LINEARBLEND_NOWRAP)`
      : `_dfCol_${id}`
    ln(`        if(_dfGlyph[_dfFig_${id}][_sy]&(uint16_t)(1u<<(${DANCE_SIZE - 1}-_sx))) ${ob}[(_fy+_dfOy)*WIDTH+_fx+_dfOx]=${lit};`)
    ln(`      }`)
    ln(`    }`)
    ln(`  }`)
  },
  KickShock({ node, id, p, ln, f, ownBuf, paletteExpr, needsT, incoming }) {
    needsT.v = true
    // With no drum wired, the slow demo kit fires the rings (demoDrums.ts).
    const demo = demoDrumsCpp({ node, incoming }, '_ksDemo')
    const ob = ownBuf()
    const kick = f('kick', 'kick', 0)
    const snare = f('snare', 'snare', 0)
    const hihat = f('hihat', 'hihat', 0)
    const energy = f('reactivity', 'reactivity', 0.7)
    const speed = audioSpeedRateCpp(f('speed', 'speed', 0.5))
    const tiles = f('tiles', 'tiles', 1)
    const pal = paletteExpr(node.id, 'paletteIn', p)
    // `count` sizes the static shock pool below and stays a property;
    // the multipliers are per-frame locals, so a control can drive them.
    const CAP = Math.max(1, Math.round(Number(p.count ?? 8)))
    const spreadF = `_ksSpread`
    const additive = String(p.blendMode ?? 'add') !== 'max'
    const lifeK = '1.9f*_ksLife', lifeS = '1.0f*_ksLife'
    const bandK = '0.10f*_ksBand', bandS = '0.055f*_ksBand'
    ln(`  { // KickShock`)
    ln(`    static float _ksBorn_${id}[${CAP}]; static float _ksX_${id}[${CAP}]; static float _ksY_${id}[${CAP}]; static uint8_t _ksKind_${id}[${CAP}]; static bool _ksAlive_${id}[${CAP}]; static bool _ksInit_${id}=false; static uint8_t _ksNext_${id}=0; static bool _ksPrevKick_${id}=false,_ksPrevSnare_${id}=false;`)
    ln(`    float _ksSpread=constrain(${f('spawnSpread', 'spawnSpread', 0)}, 0.0f, 1.0f);`)
    ln(`    float _ksLife=fmaxf(0.05f, ${f('decay', 'decay', 1)});`)
    ln(`    float _ksBand=fmaxf(0.05f, ${f('thickness', 'thickness', 1)});`)
    ln(`    if(!_ksInit_${id}){ for(int _i=0;_i<${CAP};_i++) _ksAlive_${id}[_i]=false; _ksInit_${id}=true; }`)
    ln(`    float _spd=constrain(${speed},0.0f,2.0f),_strength=min(1.0f,max(0.0f,${energy})),_hihatAmt=min(1.0f,max(0.0f,${hihat})); int _tiles=max(1,min(8,(int)roundf(${tiles})));`)
    for (const line of demo) ln(`    ${line}`)
    ln(demo.length
      ? `    bool _kickHit=_ksDemoKick||(${kick})>0.5f, _snareHit=_ksDemoSnare||(${snare})>0.5f;`
      : `    bool _kickHit=(${kick})>0.5f, _snareHit=(${snare})>0.5f;`)
    ln(`    float _tileW=WIDTH/(float)_tiles,_tileH=HEIGHT/(float)_tiles,_ksCx=(_tileW-1)/2.0f,_ksCy=(_tileH-1)/2.0f;`)
    ln(`    if(_kickHit && !_ksPrevKick_${id}){ _ksX_${id}[_ksNext_${id}]=_ksCx+(random8()/255.0f*_tileW-_ksCx)*${spreadF}; _ksY_${id}[_ksNext_${id}]=_ksCy+(random8()/255.0f*_tileH-_ksCy)*${spreadF}; _ksBorn_${id}[_ksNext_${id}]=t; _ksKind_${id}[_ksNext_${id}]=0; _ksAlive_${id}[_ksNext_${id}]=true; _ksNext_${id}=(uint8_t)((_ksNext_${id}+1)%${CAP}); }`)
    ln(`    if(_snareHit && !_ksPrevSnare_${id}){ _ksX_${id}[_ksNext_${id}]=_ksCx+(random8()/255.0f*_tileW-_ksCx)*${spreadF}; _ksY_${id}[_ksNext_${id}]=_ksCy+(random8()/255.0f*_tileH-_ksCy)*${spreadF}; _ksBorn_${id}[_ksNext_${id}]=t; _ksKind_${id}[_ksNext_${id}]=1; _ksAlive_${id}[_ksNext_${id}]=true; _ksNext_${id}=(uint8_t)((_ksNext_${id}+1)%${CAP}); }`)
    ln(`    _ksPrevKick_${id}=_kickHit; _ksPrevSnare_${id}=_snareHit;`)
    // A ring born after now predates the clock's wrap: it is gone, as the preview's dropUnborn.
    ln(`    for(int _i=0;_i<${CAP};_i++) if(_ksBorn_${id}[_i]>t) _ksAlive_${id}[_i]=false;`)
    // Divide by lifeMult so total travel (speed*life) stays constant
    // regardless of decay — mirrors the evaluator (see evalKickShock).
    ln(`    float _spdK=(0.35f+_strength*0.5f)*max(0.2f,_spd)/_ksLife, _spdS=_spdK*1.8f;`)
    ln(`    const float _lifeK=${lifeK},_lifeS=${lifeS},_bandK=${bandK},_bandS=${bandS};`)
    ln(`    float _maxD=max(1e-6f,sqrtf(_ksCx*_ksCx+_ksCy*_ksCy));`)
    const ph = speedPhaseCpp(ln, phaseTag(id), '_spd')
    // Integer kernel (shared/integerPatterns.ts): rings reduced once a frame.
    const kind = (r: string) => `_ksKind_${id}[${r}]==0`
    const age = (r: string) => `(t-_ksBorn_${id}[${r}])`
    const life = (r: string) => `(${kind(r)}?_lifeK:_lifeS)`
    for (const line of shockFrameCpp(CAP, ph, (r) => ({
      live: `_ksAlive_${id}[${r}]&&${age(r)}>=0.0f&&${age(r)}<=${life(r)}`,
      x: `_ksX_${id}[${r}]`, y: `_ksY_${id}[${r}]`, age: age(r),
      speed: `(${kind(r)}?_spdK:_spdS)`, band: `(${kind(r)}?_bandK:_bandS)`, life: life(r),
    }), id)) ln(`    ${line}`)
    ln(`    for(int _y=0;_y<HEIGHT;_y++) for(int _x=0;_x<WIDTH;_x++){`)
    for (const line of shockPixelCpp(additive, id)) ln(`      ${line}`)
    ln(`      ${ob}[_y*WIDTH+_x]=ColorFromPalette(${pal},_ksIdx, 255, ${paletteBlendCpp('position')});`)
    ln(`      ${ob}[_y*WIDTH+_x].nscale8(_ksV);`)
    ln(`    }`)
    ln(`  }`)
  },
  VocalAurora({ node, id, p, ln, f, ownBuf, boolExpr, paletteExpr, needsT }) {
    needsT.v = true
    const ob = ownBuf()
    const vocals = f('vocals', 'vocals', 0)
    const energy = f('reactivity', 'reactivity', 0.7)
    const silence = boolExpr(node.id, 'silence')
    const speed = audioSpeedRateCpp(f('speed', 'speed', 0.5))
    const pal = paletteExpr(node.id, 'paletteIn', p)
    ln(`  { // VocalAurora`)
    ln(`    float _rawLevel=min(1.0f,max(0.0f,${vocals}));`)
    ln(`    float _level=_rawLevel*(${VOCAL_AURORA_MIN_INPUT_GAIN.toFixed(1)}f+_rawLevel*${(VOCAL_AURORA_MAX_INPUT_GAIN - VOCAL_AURORA_MIN_INPUT_GAIN).toFixed(1)}f),_strength=min(1.0f,max(0.0f,${energy}));`)
    ln(`    float _gate=(${silence})?0.0f:1.0f;`)
    // Integrated drift phase, as evalVocalAurora: the rate depends on the
    // live vocals level, so scaling absolute t would jump the phase on every
    // level change. The rate itself is the preview's (./driftRates.ts).
    driftPhasesCpp(ln, `_vaLast_${id}`, `_vaDt_${id}`, [[`_vaPhase_${id}`, driftRateCpp(DRIFT_RATES.vocalAurora, speed, '_level')]])
    ln(`    float _drift=_vaPhase_${id};`)
    // Integer kernel (shared/integerPatterns.ts): the bands' sines run once a row.
    for (const line of auroraFrameCpp('min(1.0f,(0.12f+_strength*0.35f+_level*0.65f)*_gate)', id)) ln(`    ${line}`)
    ln(`    for(int _y=0;_y<HEIGHT;_y++){`)
    for (const line of auroraRowCpp('_drift', '_level')) ln(`      ${line}`)
    // The palette index is set per row, so the colour is read once a row.
    ln(`      CRGB _vaC=ColorFromPalette(${pal},_vaIdx, 255, ${paletteBlendCpp('position')});`)
    ln(`      for(int _x=0;_x<WIDTH;_x++){`)
    for (const line of auroraPixelCpp(id)) ln(`        ${line}`)
    ln(`        ${ob}[_y*WIDTH+_x]=_vaC;`)
    ln(`        ${ob}[_y*WIDTH+_x].nscale8(_vaV);`)
    ln(`      }`)
    ln(`    }`)
    ln(`  }`)
  },
  BeatKaleidoscope({ node, id, p, ln, f, ownBuf, boolExpr, paletteExpr, needsT, needsAtan16 }) {
    needsT.v = true
    needsAtan16.v = true
    const ob = ownBuf()
    const beat = boolExpr(node.id, 'beat')
    const hue = f('hueShift', 'hueShift', 0)
    const energy = f('reactivity', 'reactivity', 0.7)
    const speed = audioSpeedRateCpp(f('speed', 'speed', 0.5))
    const pal = paletteExpr(node.id, 'paletteIn', p)
    ln(`  { // BeatKaleidoscope`)
    // A rising beat edge punches; the punch keeps 0.85 every 60th of a second.
    ln(`    static float _bkPunch_${id}=0; static bool _bkPrev_${id}=false;`)
    for (const line of envelopeDtCpp(`_bk${id}`)) ln(`    ${line}`)
    ln(`    bool _bkBeat_${id}=(${beat}); _bkPunch_${id}=_bkBeat_${id}&&!_bkPrev_${id}?1.0f:_bkPunch_${id}*powf(0.85f,_bk${id}Dt*60.0f); _bkPrev_${id}=_bkBeat_${id};`)
    ln(`    float _strength=min(1.0f,max(0.0f,${energy}));`)
    ln(`    int _wedges=6+(int)roundf(_bkPunch_${id}*6.0f);`)
    // Integrated rotation phase, as evalBeatKaleidoscope: the rate depends
    // on the live energy level, so scaling absolute t would jump the phase
    // on every level change.
    driftPhasesCpp(ln, `_bkLast_${id}`, `_bkDt_${id}`, [[`_bkPhase_${id}`, driftRateCpp(DRIFT_RATES.beatKaleidoscope, speed, '_strength')]])
    ln(`    float _rot=_bkPhase_${id}+_bkPunch_${id}*0.8f;`)
    const ph = speedPhaseCpp(ln, phaseTag(id), speed)
    ln(`    float _cx=(WIDTH-1)/2.0f,_cy=(HEIGHT-1)/2.0f,_maxD=max(1e-6f,sqrtf(_cx*_cx+_cy*_cy));`)
    // Integer kernel (shared/integerPatterns.ts): the floats run once a frame.
    for (const line of kaleidoFrameCpp('_maxD', '_rot', '_wedges', `_bkPunch_${id}`, ph, '_strength', `(${hue})`)) ln(`    ${line}`)
    ln(`    for(int _y=0;_y<HEIGHT;_y++) for(int _x=0;_x<WIDTH;_x++){`)
    for (const line of KALEIDO_PIXEL_CPP) ln(`      ${line}`)
    ln(`      ${ob}[_y*WIDTH+_x]=ColorFromPalette(${pal},_bkIdx, 255, ${paletteBlendCpp('position')});`)
    ln(`      ${ob}[_y*WIDTH+_x].nscale8(_bkV);`)
    ln(`    }`)
    ln(`  }`)
  },
  SpectraMosaic(ctx) {
    const { node, id, p, ln, f, ownBuf, paletteExpr, needsT } = ctx
    const bands = audioBandsCpp(ctx, ['bass', 'mids', 'treble'])
    needsT.v = true
    const ob = ownBuf()
    const bass = bands.f('bass', 'bass', 0.5)
    const mids = bands.f('mids', 'mids', 0.5)
    const treble = bands.f('treble', 'treble', 0.5)
    const energy = f('reactivity', 'reactivity', 0.7)
    const speed = audioSpeedRateCpp(f('speed', 'speed', 0.5))
    const tiles = f('tiles', 'tiles', 4)
    const pal = paletteExpr(node.id, 'paletteIn', p)
    ln(`  { // SpectraMosaic`)
    ln(`    float _b=${bass},_m=${mids},_tr=${treble},_strength=min(1.0f,max(0.0f,${energy}));`)
    ln(`    int _n=(int)max(2.0f,min(8.0f,roundf(${tiles})));`)
    // Integrated sweep phase, as evalSpectraMosaic (see BeatKaleidoscope).
    driftPhasesCpp(ln, `_smLast_${id}`, `_smDt_${id}`, [[`_smPhase_${id}`, driftRateCpp(DRIFT_RATES.spectraMosaic, speed, '_strength')]])
    const ph = speedPhaseCpp(ln, phaseTag(id), speed)
    // One colour a cell, worked out once a frame (shared/integerPatterns.ts).
    ln(`    CRGB _smCol[64]; int _smN=_n;`)
    ln(`    for(int _cy=0;_cy<_n;_cy++) for(int _cx=0;_cx<_n;_cx++){`)
    ln(`      float _diag=(_cx+_cy)/(2.0f*(float)max(1,_n-1));`)
    ln(`      float _mix=_b*(1.0f-_diag)+_m*0.5f+_tr*_diag;`)
    ln(`      float _phase=_cx*0.6f+_cy*0.9f+_smPhase_${id};`)
    ln(`      float _shimmer=sinf(_phase)*0.5f+0.5f;`)
    ln(`      float _v=max(0.0f,min(1.0f,0.15f+_mix*0.6f*_strength+_shimmer*0.25f));`)
    ln(`      float _pi=fmodf(_diag*0.6f+_mix*0.3f+${ph}*0.04f,1.0f); if(_pi<0)_pi+=1.0f; if(_pi>=1.0f)_pi=0.0f;`)
    ln(`      CRGB _c=ColorFromPalette(${pal},(uint8_t)(_pi*256.0f), 255, ${paletteBlendCpp('position')}); _c.nscale8((uint8_t)(_v*255)); _smCol[_cy*_n+_cx]=_c;`)
    ln(`    }`)
    ln(`    for(int _y=0;_y<HEIGHT;_y++) for(int _x=0;_x<WIDTH;_x++){`)
    for (const line of MOSAIC_PIXEL_CPP) ln(`      ${line}`)
    ln(`      ${ob}[_y*WIDTH+_x]=_smCol[_mc];`)
    ln(`    }`)
    ln(`  }`)
  },
  PercussionBlobs({ node, id, p, ln, f, ownBuf, paletteExpr, needsT, incoming }) {
    needsT.v = true
    // With no drum wired, the slow demo kit spawns the blobs (demoDrums.ts).
    const demo = demoDrumsCpp({ node, incoming }, '_pbDemo')
    const ob = ownBuf()
    const kick = f('kick', 'kick', 0)
    const snare = f('snare', 'snare', 0)
    const hihat = f('hihat', 'hihat', 0)
    const pal = paletteExpr(node.id, 'paletteIn', p)
    // `count` sizes the static blob pool below and stays a property;
    // the multipliers are per-frame locals, so a control can drive them.
    const CAP = Math.max(1, Math.round(Number(p.count ?? 12)))
    const spreadF = `_pbSpread`
    const additive = String(p.blendMode ?? 'add') !== 'max'
    const pr = [0.34, 0.20, 0.10].map((v) => `${floatLit(v)}*_pbSize`)
    const pl = [1.4, 0.7, 0.35].map((v) => `${floatLit(v)}*_pbLife`)
    ln(`  { // PercussionBlobs`)
    ln(`    static float _pbx_${id}[${CAP}],_pby_${id}[${CAP}],_pbt_${id}[${CAP}]; static uint8_t _pbk_${id}[${CAP}]; static bool _pbAlive_${id}[${CAP}]; static bool _pbInit_${id}=false; static uint8_t _pbNext_${id}=0; static bool _pbPrevKick_${id}=false,_pbPrevSnare_${id}=false,_pbPrevHihat_${id}=false;`)
    ln(`    float _pbSpread=constrain(${f('spawnSpread', 'spawnSpread', 1)}, 0.0f, 1.0f);`)
    ln(`    float _pbSize=fmaxf(0.1f, ${f('size', 'size', 1)});`)
    ln(`    float _pbLife=fmaxf(0.05f, ${f('decay', 'decay', 1)});`)
    ln(`    if(!_pbInit_${id}){ for(int _i=0;_i<${CAP};_i++) _pbAlive_${id}[_i]=false; _pbInit_${id}=true; }`)
    for (const line of demo) ln(`    ${line}`)
    ln(demo.length
      ? `    bool _kickHit=_pbDemoKick||(${kick})>0.5f, _snareHit=_pbDemoSnare||(${snare})>0.5f, _hihatHit=(${hihat})>0.55f;`
      : `    bool _kickHit=(${kick})>0.5f, _snareHit=(${snare})>0.5f, _hihatHit=(${hihat})>0.55f;`)
    ln(`    float _pbCx=WIDTH/2.0f,_pbCy=HEIGHT/2.0f;`)
    ln(`    if(_kickHit && !_pbPrevKick_${id}){ _pbx_${id}[_pbNext_${id}]=_pbCx+(random8()/255.0f*WIDTH-_pbCx)*${spreadF}; _pby_${id}[_pbNext_${id}]=_pbCy+(random8()/255.0f*HEIGHT-_pbCy)*${spreadF}; _pbt_${id}[_pbNext_${id}]=t; _pbk_${id}[_pbNext_${id}]=0; _pbAlive_${id}[_pbNext_${id}]=true; _pbNext_${id}=(uint8_t)((_pbNext_${id}+1)%${CAP}); }`)
    ln(`    if(_snareHit && !_pbPrevSnare_${id}){ _pbx_${id}[_pbNext_${id}]=_pbCx+(random8()/255.0f*WIDTH-_pbCx)*${spreadF}; _pby_${id}[_pbNext_${id}]=_pbCy+(random8()/255.0f*HEIGHT-_pbCy)*${spreadF}; _pbt_${id}[_pbNext_${id}]=t; _pbk_${id}[_pbNext_${id}]=1; _pbAlive_${id}[_pbNext_${id}]=true; _pbNext_${id}=(uint8_t)((_pbNext_${id}+1)%${CAP}); }`)
    ln(`    if(_hihatHit && !_pbPrevHihat_${id}){ _pbx_${id}[_pbNext_${id}]=_pbCx+(random8()/255.0f*WIDTH-_pbCx)*${spreadF}; _pby_${id}[_pbNext_${id}]=_pbCy+(random8()/255.0f*HEIGHT-_pbCy)*${spreadF}; _pbt_${id}[_pbNext_${id}]=t; _pbk_${id}[_pbNext_${id}]=2; _pbAlive_${id}[_pbNext_${id}]=true; _pbNext_${id}=(uint8_t)((_pbNext_${id}+1)%${CAP}); }`)
    ln(`    _pbPrevKick_${id}=_kickHit; _pbPrevSnare_${id}=_snareHit; _pbPrevHihat_${id}=_hihatHit;`)
    // A ring born after now predates the clock's wrap: it is gone, as the preview's dropUnborn.
    ln(`    for(int _i=0;_i<${CAP};_i++) if(_pbt_${id}[_i]>t) _pbAlive_${id}[_i]=false;`)
    ln(`    const float _pr[3]={${pr[0]},${pr[1]},${pr[2]}}, _pl[3]={${pl[0]},${pl[1]},${pl[2]}};`)
    ln(`    float _minDim=min((float)WIDTH,(float)HEIGHT);`)
    // What a blob needs that no pixel changes, worked out once a frame.
    ln(`    bool _pbLive[${CAP}]; float _pbR2[${CAP}],_pbAmp[${CAP}];`)
    ln(`    for(int _bl=0;_bl<${CAP};_bl++){ _pbLive[_bl]=false; if(!_pbAlive_${id}[_bl]) continue;`)
    ln(`      float _age=t-_pbt_${id}[_bl]; uint8_t _kind=_pbk_${id}[_bl]; float _life=_pl[_kind];`)
    ln(`      if(_age<0||_age>_life) continue;`)
    ln(`      float _lifeT=_age/_life;`)
    ln(`      float _radius=_pr[_kind]*_minDim*(0.4f+0.6f*min(1.0f,_lifeT*2.0f));`)
    ln(`      float _decay=1.0f-_lifeT;`)
    ln(`      _pbLive[_bl]=true; _pbR2[_bl]=_radius*_radius; _pbAmp[_bl]=_decay*_pbR2[_bl]; }`)
    ln(`    for(int _y=0;_y<HEIGHT;_y++) for(int _x=0;_x<WIDTH;_x++){`)
    ln(`      float _field=0;`)
    ln(`      for(int _bl=0;_bl<${CAP};_bl++){ if(!_pbLive[_bl]) continue;`)
    ln(`        float _dx=_x-_pbx_${id}[_bl],_dy=_y-_pby_${id}[_bl];`)
    ln(additive
      ? `        _field+=_pbAmp[_bl]/(_dx*_dx+_dy*_dy+_pbR2[_bl]*0.15f); }`
      : `        _field=max(_field,_pbAmp[_bl]/(_dx*_dx+_dy*_dy+_pbR2[_bl]*0.15f)); }`)
    ln(`      float _v=min(1.0f,_field/(_field+1.1f));`)
    ln(`      ${ob}[_y*WIDTH+_x]=ColorFromPalette(${pal},(uint8_t)(min(1.0f,_field*0.4f)*255), 255, ${paletteBlendCpp('amount')});`)
    ln(`      ${ob}[_y*WIDTH+_x].nscale8((uint8_t)(_v*255));`)
    ln(`    }`)
    ln(`  }`)
  },
  EmberPulse(ctx) {
    const { node, id, ln, f, ownBuf, boolExpr, needsT } = ctx
    const bands = audioBandsCpp(ctx, ['bass', 'mids', 'treble'])
    needsT.v = true
    const ob = ownBuf()
    const bass = bands.f('bass', 'bass', 0.5)
    const mids = bands.f('mids', 'mids', 0.5)
    const treble = bands.f('treble', 'treble', 0.5)
    const beat = boolExpr(node.id, 'beat')
    const energy = f('reactivity', 'reactivity', 0.7)
    const speed = audioSpeedRateCpp(f('speed', 'speed', 0.5))
    ln(`  { // EmberPulse`)
    // A rising beat edge adds a burst; it keeps 0.9 every 60th of a second.
    ln(`    static float _epBurst_${id}=0; static bool _epPrev_${id}=false;`)
    for (const line of envelopeDtCpp(`_ep${id}`)) ln(`    ${line}`)
    ln(`    bool _epBeat_${id}=(${beat}); _epBurst_${id}=_epBeat_${id}&&!_epPrev_${id}?min(1.0f,_epBurst_${id}+0.6f):_epBurst_${id}*powf(0.9f,_ep${id}Dt*60.0f); _epPrev_${id}=_epBeat_${id};`)
    ln(`    float _b=${bass},_m=${mids},_tr=${treble},_strength=min(1.0f,max(0.0f,${energy}));`)
    const ph = speedPhaseCpp(ln, phaseTag(id), speed)
    ln(`    float _flicker=${ph}*3.0f;`)
    // Integer kernel (shared/integerPatterns.ts): the floats run once a frame.
    for (const line of emberFrameCpp('_b', '_m', '_tr', '_strength', '_flicker', `_epBurst_${id}`)) ln(`    ${line}`)
    ln(`    for(int _y=0;_y<HEIGHT;_y++) for(int _x=0;_x<WIDTH;_x++){`)
    for (const line of EMBER_PIXEL_CPP) ln(`      ${line}`)
    // Heat colours through HeatColor, or through the palette as an amount.
    const pal = emberUsesPalette(ctx.p, ctx.incoming.has(`${node.id}:paletteIn`)) ? ctx.paletteExpr(node.id, 'paletteIn', ctx.p) : null
    ln(pal
      ? `      ${ob}[_y*WIDTH+_x]=ColorFromPalette(${pal},_epH,255,LINEARBLEND_NOWRAP);`
      : `      ${ob}[_y*WIDTH+_x]=HeatColor(_epH);`)
    ln(`    }`)
    ln(`  }`)
  },
  TurbulentBloom(ctx) {
    const { node, id, p, ln, f, ownBuf, paletteExpr, needsT } = ctx
    const bands = audioBandsCpp(ctx, ['bass', 'mids', 'treble'])
    needsT.v = true
    const ob = ownBuf()
    const bass = bands.f('bass', 'bass', 0.5)
    const mids = bands.f('mids', 'mids', 0.5)
    const treble = bands.f('treble', 'treble', 0.5)
    const energy = f('reactivity', 'reactivity', 0.7)
    const speed = audioSpeedRateCpp(f('speed', 'speed', 0.5))
    const pal = paletteExpr(node.id, 'paletteIn', p)
    ln(`  { // TurbulentBloom`)
    ln(`    float _b=${bass},_m=${mids},_tr=${treble},_strength=min(1.0f,max(0.0f,${energy}));`)
    ln(`    float _trebleAmp=0.15f+_tr*0.6f,_midsAmp=0.3f+_m*0.9f,_bassPulse=0.5f+sqrtf(constrain(_b,0.0f,1.0f))*0.5f;`)
    // Two integrated warp phases, as evalTurbulentBloom (see BeatKaleidoscope).
    driftPhasesCpp(ln, `_tbLast_${id}`, `_tbDt_${id}`, [
      [`_tbFast_${id}`, driftRateCpp(DRIFT_RATES.turbulentBloomFast, speed, '_tr')],
      [`_tbSlow_${id}`, driftRateCpp(DRIFT_RATES.turbulentBloomSlow, speed, '_m')],
    ])
    ln(`    float _tFast=_tbFast_${id},_tSlow=_tbSlow_${id};`)
    const ph = speedPhaseCpp(ln, phaseTag(id), speed)
    // Integer kernel (shared/integerPatterns.ts): the floats run once a frame.
    for (const line of turbulentFrameCpp('_tFast', '_tSlow', '_trebleAmp', '_midsAmp', ph, 'min(1.0f,(0.2f+0.8f*_strength)*_bassPulse)', id)) ln(`    ${line}`)
    ln(`    for(int _y=0;_y<HEIGHT;_y++) for(int _x=0;_x<WIDTH;_x++){`)
    for (const line of turbulentPixelCpp(id)) ln(`      ${line}`)
    ln(`      ${ob}[_y*WIDTH+_x]=ColorFromPalette(${pal},_tbIdx, 255, ${paletteBlendCpp('position')});`)
    ln(`      ${ob}[_y*WIDTH+_x].nscale8(_tbV);`)
    ln(`    }`)
    ln(`  }`)
  },
  GravityWell(ctx) {
    const { id, ln, f, channelColor, ownBuf, needsT } = ctx
    const bands = audioBandsCpp(ctx, ['bass'])
    needsT.v = true
    const ob = ownBuf()
    const bass = bands.f('bass', 'bass', 0.5)
    const energy = f('reactivity', 'reactivity', 0.7)
    const speed = audioSpeedRateCpp(f('speed', 'speed', 0.5))
    const colorE = channelColor('color', 80, 160, 255)
    ln(`  { // GravityWell`)
    ln(`    float _level=min(1.0f,max(0.0f,${bass})),_strength=min(1.0f,max(0.0f,${energy}));`)
    ln(`    float _cx0=(WIDTH-1)/2.0f,_cy0=(HEIGHT-1)/2.0f;`)
    ln(`    float _orbitR=min((float)WIDTH,(float)HEIGHT)*0.12f*(0.5f+_strength*0.5f);`)
    const phOrbit = speedPhaseCpp(ln, phaseTag(id, 'orbit'), speed)
    const phWave = speedPhaseCpp(ln, phaseTag(id, 'wave'), `1.0f+${speed}*2.2f`)
    ln(`    float _wellX=_cx0+cosf(${phOrbit}*0.25f)*_orbitR, _wellY=_cy0+sinf(${phOrbit}*0.35f)*_orbitR;`)
    ln(`    float _maxD=max(1e-6f,sqrtf(_cx0*_cx0+_cy0*_cy0));`)
    ln(`    float _k=5.0f+_level*10.0f*_strength, _phase=${phWave};`)
    // A wired Color wins; otherwise Color chooses R, G, B or the palette.
    const pal = !ctx.incoming.has(`${ctx.node.id}:color`) && gravityWellUsesPalette(ctx.p, ctx.incoming.has(`${ctx.node.id}:paletteIn`))
      ? ctx.paletteExpr(ctx.node.id, 'paletteIn', ctx.p)
      : null
    if (!pal) ln(`    CRGB _base=${colorE};`)
    // Integer kernel (shared/integerPatterns.ts): the floats run once a frame.
    for (const line of wellFrameCpp('_wellX', '_wellY', '_maxD', '_k', '_phase', '(0.03f+_level*0.08f*_strength)', '(0.15f+_level*0.85f*_strength)', id)) ln(`    ${line}`)
    ln(`    for(int _y=0;_y<HEIGHT;_y++) for(int _x=0;_x<WIDTH;_x++){`)
    for (const line of wellPixelCpp(id)) ln(`      ${line}`)
    ln(`      int _i=_y*WIDTH+_x;`)
    if (pal) {
      ln(`      ${WELL_INDEX_CPP}`)
      ln(`      ${ob}[_i]=ColorFromPalette(${pal},_gwIdx, 255, ${paletteBlendCpp('amount')});`)
    } else {
      ln(`      ${ob}[_i]=_base;`)
    }
    ln(`      ${ob}[_i].nscale8(_gwV);`)
    ln(`    }`)
    ln(`  }`)
  },
  RainRipples({ node, id, p, ln, f, ownBuf, boolExpr, paletteExpr, needsT }) {
    needsT.v = true
    const ob = ownBuf()
    const trigger = boolExpr(node.id, 'trigger')
    const energy = f('reactivity', 'reactivity', 0.7)
    const speed = audioSpeedRateCpp(f('speed', 'speed', 0.5))
    const pal = paletteExpr(node.id, 'paletteIn', p)
    /*
     * `count` stays a property: it is the length of the static ripple
     * arrays below, fixed when the sketch is built. The three multipliers
     * are only ever read inside expressions, so each is hoisted to a
     * per-frame local fed by `floatExpr` — unwired it folds to its own
     * literal, and the clamps that used to run here are emitted so they
     * still hold on a wired value.
     */
    const CAP = Math.max(1, Math.round(Number(p.count ?? 8)))
    const spreadF = `_rrSpread`
    const additive = String(p.blendMode ?? 'max') === 'add'
    ln(`  { // RainRipples`)
    ln(`    static float _rrx_${id}[${CAP}],_rry_${id}[${CAP}],_rrt_${id}[${CAP}]; static bool _rrAlive_${id}[${CAP}]; static bool _rrInit_${id}=false; static uint8_t _rrNext_${id}=0; static bool _rrPrevTrig_${id}=false;`)
    ln(`    if(!_rrInit_${id}){ for(int _i=0;_i<${CAP};_i++) _rrAlive_${id}[_i]=false; _rrInit_${id}=true; }`)
    ln(`    float ${spreadF}=constrain(${f('spawnSpread', 'spawnSpread', 1)}, 0.0f, 1.0f);`)
    ln(`    float _rrLife=fmaxf(0.05f, ${f('decay', 'decay', 1)});`)
    ln(`    float _rrBand=fmaxf(0.05f, ${f('thickness', 'thickness', 1)});`)
    ln(`    bool _trig=(${trigger});`)
    ln(`    float _rrCx=WIDTH/2.0f,_rrCy=HEIGHT/2.0f;`)
    ln(`    if(_trig && !_rrPrevTrig_${id}){ _rrx_${id}[_rrNext_${id}]=_rrCx+(random8()/255.0f*WIDTH-_rrCx)*${spreadF}; _rry_${id}[_rrNext_${id}]=_rrCy+(random8()/255.0f*HEIGHT-_rrCy)*${spreadF}; _rrt_${id}[_rrNext_${id}]=t; _rrAlive_${id}[_rrNext_${id}]=true; _rrNext_${id}=(uint8_t)((_rrNext_${id}+1)%${CAP}); }`)
    ln(`    _rrPrevTrig_${id}=_trig;`)
    // A ring born after now predates the clock's wrap: it is gone, as the preview's dropUnborn.
    ln(`    for(int _i=0;_i<${CAP};_i++) if(_rrt_${id}[_i]>t) _rrAlive_${id}[_i]=false;`)
    ln(`    float _strength=min(1.0f,max(0.0f,${energy})); float _spd=max(0.2f,${speed});`)
    ln(`    float _life=(1.6f/_spd)*_rrLife; float _speedPx=max((float)WIDTH,(float)HEIGHT)*0.9f/_life;`)
    ln(`    float _band=(0.9f+(1.0f-_strength)*0.6f)*_rrBand;`)
    const ph = speedPhaseCpp(ln, phaseTag(id), speed)
    // What a ripple needs that no pixel changes, worked out once a frame.
    ln(`    bool _rrLive[${CAP}]; float _rrFront[${CAP}],_rrFade[${CAP}],_rrSpan=2.0f*_band*_band;`)
    ln(`    for(int _r=0;_r<${CAP};_r++){ _rrLive[_r]=false; if(!_rrAlive_${id}[_r]) continue;`)
    ln(`      float _age=t-_rrt_${id}[_r]; if(_age<0||_age>_life) continue;`)
    ln(`      _rrLive[_r]=true; _rrFront[_r]=_age*_speedPx; _rrFade[_r]=1.0f-_age/_life; }`)
    ln(`    for(int _y=0;_y<HEIGHT;_y++) for(int _x=0;_x<WIDTH;_x++){`)
    ln(`      float _v=0;`)
    ln(`      for(int _r=0;_r<${CAP};_r++){ if(!_rrLive[_r]) continue;`)
    ln(`        float _dx=_x-_rrx_${id}[_r],_dy=_y-_rry_${id}[_r],_dist=sqrtf(_dx*_dx+_dy*_dy);`)
    ln(`        float _d=_dist-_rrFront[_r]; float _ring=expf(-(_d*_d)/_rrSpan);`)
    ln(additive
      ? `        _v+=_ring*_rrFade[_r]; }`
      : `        _v=max(_v,_ring*_rrFade[_r]); }`)
    ln(`      _v=min(1.0f,_v*(0.6f+_strength*0.6f));`)
    // The scroll grows without bound: wrapped before the byte cast, as samplePalette wraps.
    ln(`      float _pp=_v*0.5f+${ph}*0.02f; ${ob}[_y*WIDTH+_x]=ColorFromPalette(${pal},(uint8_t)((_pp-floorf(_pp))*255), 255, ${paletteBlendCpp('position')});`)
    ln(`      ${ob}[_y*WIDTH+_x].nscale8((uint8_t)(_v*255));`)
    ln(`    }`)
    ln(`  }`)
  },
  HiHatShards(ctx) {
    const { node, id, p, ln, f, ownBuf, paletteExpr, needsT } = ctx
    const bands = audioBandsCpp(ctx, ['mids', 'treble'])
    needsT.v = true
    const ob = ownBuf()
    const treble = bands.f('treble', 'treble', 0.5)
    const mids = bands.f('mids', 'mids', 0.5)
    const hihat = f('hihat', 'hihat', 0)
    const energy = f('reactivity', 'reactivity', 0.7)
    const speed = audioSpeedRateCpp(f('speed', 'speed', 0.5))
    const pal = paletteExpr(node.id, 'paletteIn', p)
    ln(`  { // HiHatShards`)
    ln(`    static float _psOri_${id}=0; static bool _psInit_${id}=false,_psPrevAbove_${id}=false;`)
    ln(`    if(!_psInit_${id}){ _psOri_${id}=random16()/65535.0f*360.0f; _psInit_${id}=true; }`)
    ln(`    bool _above=(${hihat})>0.55f;`)
    ln(`    if(_above && !_psPrevAbove_${id}) _psOri_${id}=random16()/65535.0f*360.0f;`)
    ln(`    _psPrevAbove_${id}=_above;`)
    ln(`    float _strength=min(1.0f,max(0.0f,${energy}));`)
    // Integrated orientation drift, as evalPrismStorm (see BeatKaleidoscope).
    driftPhasesCpp(ln, `_psLast_${id}`, `_psDt_${id}`, [[`_psPhase_${id}`, driftRateCpp(DRIFT_RATES.prismStorm, speed, mids)]])
    ln(`    float _drift=_psPhase_${id};`)
    ln(`    float _omega=(_psOri_${id}+_drift)*0.01745329f;`)
    const ph = speedPhaseCpp(ln, phaseTag(id), speed)
    // Integer kernel (shared/integerPatterns.ts): the floats run once a frame.
    for (const line of stormFrameCpp('_omega', `(0.8f+${treble}*2.5f)`, `(0.5f+${mids}*0.4f)`, ph, '_strength', `(${mids})`, id)) ln(`    ${line}`)
    ln(`    for(int _y=0;_y<HEIGHT;_y++) for(int _x=0;_x<WIDTH;_x++){`)
    for (const line of stormPixelCpp(id)) ln(`      ${line}`)
    ln(`      ${ob}[_y*WIDTH+_x]=ColorFromPalette(${pal},_psIdx, 255, ${paletteBlendCpp('position')});`)
    ln(`      ${ob}[_y*WIDTH+_x].nscale8(_psV);`)
    ln(`    }`)
    ln(`  }`)
  },
  AudioFlow(ctx) {
    const { node, id, p, ln, f, ownBuf, paletteExpr, needsT } = ctx
    const bands = audioBandsCpp(ctx, ['bass', 'mids', 'treble'])
    needsT.v = true
    const ob = ownBuf()
    const bass = bands.f('bass', 'bass', 0.5), mids = bands.f('mids', 'mids', 0.5), treble = bands.f('treble', 'treble', 0.3)
    const speed = audioFlowExpr('speed', f('speed', 'speed', 0.5))
    const scale = audioFlowExpr('scale', f('scale', 'scale', 0.5))
    const pal = paletteExpr(node.id, 'paletteIn', p)
    ln(`  { float _b=${bass},_m=${mids},_tr=${treble},_spd=${speed},_sc=${scale};`)
    // Integrated flow phase, as evalAudioFlow (see BeatKaleidoscope).
    driftPhasesCpp(ln, `_afLast_${id}`, `_afDt_${id}`, [[`_afPhase_${id}`, driftRateCpp(DRIFT_RATES.audioFlow, '_spd', '_m')]])
    ln(`    float _flow=_afPhase_${id}; uint8_t _bright=(uint8_t)((0.25f+sqrtf(constrain(_b,0.0f,1.0f))*0.75f)*255);`)
    ln(`    float _vamp=0.2f+_tr*0.7f+_b*0.3f;`)
    const ph = speedPhaseCpp(ln, phaseTag(id, 'vflow'), '_spd')
    // audioFlowNoiseCoord: 8.8 coordinates through int32_t, so a long-running
    // flow wraps instead of overflowing a float-to-uint16 cast.
    ln(`    float _vflow=((float)inoise8((uint16_t)(int32_t)((${ph}*4.0f+50)*256),4429)/128.0f-1.0f)*_vamp;`)
    ln(`    for(int _y=0;_y<HEIGHT;_y++) for(int _x=0;_x<WIDTH;_x++){`)
    ln(`      uint8_t _v=inoise8((uint16_t)(int32_t)((_x*_sc+_flow)*256),(uint16_t)(int32_t)((_y*_sc*0.6f+_vflow+8.0f)*256));`)
    ln(`      ${ob}[_y*WIDTH+_x]=ColorFromPalette(${pal},(uint8_t)(int)(_v+_tr*80), 255, ${paletteBlendCpp('position')}); ${ob}[_y*WIDTH+_x].nscale8(_bright);}}`)
  },
  ColorTrails(ctx) {
    const { node, id, p, ln, f, ownBuf, boolExpr, paletteExpr, needsT, frameBufs } = ctx
    const bands = audioBandsCpp(ctx, ['bass', 'mids', 'treble'])
    needsT.v = true
    const ob = ownBuf({ persists: true })
    const tmpId = `cttmp_${id}`
    frameBufs.add(tmpId)
    const tmp = `buf_${tmpId}`
    const bass = bands.f('bass', 'bass', 0), mids = bands.f('mids', 'mids', 0), treble = bands.f('treble', 'treble', 0)
    const beat = boolExpr(node.id, 'beat')
    const pal = paletteExpr(node.id, 'paletteIn', p)
    // Independent axes is never wired, so the axes are chosen here: linked,
    // the Flow set drives both, as the preview's handler reads them.
    const independent = colorTrailsIndependent(p)
    const flowSpeed = independent ? '' : f('flowSpeed', 'flowSpeed', 0.1)
    const flowStrength = independent ? '' : f('flowStrength', 'flowStrength', 1)
    const flowScale = independent ? '' : f('flowScale', 'flowScale', 0.33)
    const xSpeed = independent ? f('xSpeed', 'xSpeed', 0.1) : flowSpeed
    const xAmp = independent ? f('xStrength', 'xStrength', 1) : flowStrength
    const xFreq = independent ? f('xScale', 'xScale', 0.33) : flowScale
    const ySpeed = independent ? f('ySpeed', 'ySpeed', 0.1) : flowSpeed
    const yAmp = independent ? f('yStrength', 'yStrength', 1) : flowStrength
    const yFreq = independent ? f('yScale', 'yScale', 0.32) : flowScale
    const displacement = f('displacement', 'displacement', 1.8)
    const endpointSpeed = f('endpointSpeed', 'endpointSpeed', 0.35)
    const colorSpeed = f('colorSpeed', 'colorSpeed', 0.1)
    const trailLength = f('trailLength', 'trailLength', 14.4)
    const seed = seedProp({ seed: p.seed ?? 42 })
    const injectionMode = String(p.injectionMode ?? 'Moving Line')
    const injectLine = injectionMode !== 'Rainbow Border'
    const injectBorder = injectionMode !== 'Moving Line'
    const morphFlow = String(p.flowMode ?? 'Scrolling') === 'Morphing 2D'
    ln(`  { // ColorTrails: ${cppComment(injectionMode)} injection + two-pass subpixel feedback advection`)
    ln(`    // Adapted from prototype work by Stefan Petrick, creator of AnimARTrix:`)
    ln(`    // https://github.com/StefanPetrick/animartrix`)
    ln(`    static float _ctLast_${id}=-1.0f,_ctBeatPulse_${id}=0.0f;`)
    ln(`    float _ctDtf=_ctLast_${id}<0.0f?1.0f:constrain((t-_ctLast_${id})*60.0f,0.0f,4.0f); _ctLast_${id}=t;`)
    ln(`    if(_ctDtf>0.0f){`)
    ln(`      float _ctBass=constrain(${bass},0.0f,1.0f),_ctMids=constrain(${mids},0.0f,1.0f),_ctTreble=constrain(${treble},0.0f,1.0f);`)
    ln(`      _ctBeatPulse_${id}=(${beat})?1.0f:_ctBeatPulse_${id}*powf(0.78f,_ctDtf);`)
    ln(`      float _ctEpSpeed=(${endpointSpeed})*(1.0f+_ctMids*1.5f);`)
    ln(`      float _ctColorSpeed=(${colorSpeed})*(1.0f+_ctTreble*2.0f);`)
    ln(`      float _ctDisp=max(0.0f,(float)(${displacement}))*(1.0f+_ctBass*1.5f)*_ctDtf;`)
    const phColor = speedPhaseCpp(ln, phaseTag(id, 'color'), '_ctColorSpeed', '      ')
    const phEndpoint = speedPhaseCpp(ln, phaseTag(id, 'endpoint'), '_ctEpSpeed', '      ')
    const phY = speedPhaseCpp(ln, phaseTag(id, 'y'), ySpeed, '      ')
    const phX = speedPhaseCpp(ln, phaseTag(id, 'x'), xSpeed, '      ')
    ln(`      auto _ctHash=[](int32_t _q,uint32_t _seed)->uint32_t{ uint32_t _h=((uint32_t)_q)^_seed; _h=(_h^(_h>>16))*0x7feb352dU; _h=(_h^(_h>>15))*0x846ca68bU; return _h^(_h>>16); };`)
    ln(`      auto _ctNoise=[&](float _x,uint32_t _seed)->float{ int32_t _xi=(int32_t)floorf(_x); float _xf=_x-_xi; float _u=_xf*_xf*_xf*(_xf*(_xf*6.0f-15.0f)+10.0f); float _a=(_ctHash(_xi,_seed)&1U)?-_xf:_xf; float _d=_xf-1.0f; float _b=(_ctHash(_xi+1,_seed)&1U)?-_d:_d; return _a+(_b-_a)*_u; };`)
    if (morphFlow) {
      ln(`      auto _ctHash2=[&](int32_t _x,int32_t _y,uint32_t _seed)->uint32_t{ uint32_t _q=((uint32_t)_x*0x8da6b343U)^((uint32_t)_y*0xd8163841U); return _ctHash((int32_t)_q,_seed); };`)
      ln(`      auto _ctGrad=[](uint32_t _h,float _x,float _y)->float{ switch(_h&7U){ case 0:return _x+_y; case 1:return -_x+_y; case 2:return _x-_y; case 3:return -_x-_y; case 4:return _x; case 5:return -_x; case 6:return _y; default:return -_y; } };`)
      ln(`      auto _ctNoise2=[&](float _x,float _y,uint32_t _seed)->float{ int32_t _xi=(int32_t)floorf(_x),_yi=(int32_t)floorf(_y); float _xf=_x-_xi,_yf=_y-_yi; float _u=_xf*_xf*_xf*(_xf*(_xf*6.0f-15.0f)+10.0f),_v=_yf*_yf*_yf*(_yf*(_yf*6.0f-15.0f)+10.0f); float _aa=_ctGrad(_ctHash2(_xi,_yi,_seed),_xf,_yf),_ba=_ctGrad(_ctHash2(_xi+1,_yi,_seed),_xf-1.0f,_yf); float _ab=_ctGrad(_ctHash2(_xi,_yi+1,_seed),_xf,_yf-1.0f),_bb=_ctGrad(_ctHash2(_xi+1,_yi+1,_seed),_xf-1.0f,_yf-1.0f); float _x0=_aa+(_ba-_aa)*_u,_x1=_ab+(_bb-_ab)*_u; return _x0+(_x1-_x0)*_v; };`)
    }
    ln(`      auto _ctColor=[&](float _u)->CRGB{ float _h=fmodf(${phColor}+_u,1.0f); if(_h<0.0f)_h+=1.0f; return ColorFromPalette(${pal},(uint8_t)(_h*255.0f),255,LINEARBLEND); };`)
    ln(`      auto _ctBlend=[&](int _x,int _y,const CRGB& _c,float _weight){ if(_x<0||_x>=WIDTH||_y<0||_y>=HEIGHT)return; float _w=constrain(_weight*(1.0f+_ctBeatPulse_${id}*0.65f),0.0f,1.0f); _w=1.0f-powf(1.0f-_w,_ctDtf); CRGB& _d=${ob}[_y*WIDTH+_x]; _d.r=(uint8_t)(_d.r*(1.0f-_w)+_c.r*_w+0.5f); _d.g=(uint8_t)(_d.g*(1.0f-_w)+_c.g*_w+0.5f); _d.b=(uint8_t)(_d.b*(1.0f-_w)+_c.b*_w+0.5f); };`)
    if (injectLine) {
      ln(`      float _cx=(WIDTH-1)*0.5f,_cy=(HEIGHT-1)*0.5f;`)
      ln(`      float _x1=_cx+(WIDTH-1)*(11.5f/31.0f)*sinf(${phEndpoint}*1.13f+0.20f);`)
      ln(`      float _y1=_cy+(HEIGHT-1)*(10.5f/31.0f)*sinf(${phEndpoint}*1.71f+1.30f);`)
      ln(`      float _x2=_cx+(WIDTH-1)*(12.0f/31.0f)*sinf(${phEndpoint}*1.89f+2.20f);`)
      ln(`      float _y2=_cy+(HEIGHT-1)*(11.0f/31.0f)*sinf(${phEndpoint}*1.37f+0.70f);`)
      ln(`      float _dx=_x2-_x1,_dy=_y2-_y1; int _steps=max(1,(int)(max(fabsf(_dx),fabsf(_dy))*3.0f));`)
      ln(`      for(int _i=0;_i<=_steps;_i++){ float _u=_i/(float)_steps,_x=_x1+_dx*_u,_y=_y1+_dy*_u; int _xi=(int)floorf(_x),_yi=(int)floorf(_y); float _fx=_x-_xi,_fy=_y-_yi; CRGB _c=_ctColor(_u); _ctBlend(_xi,_yi,_c,(1.0f-_fx)*(1.0f-_fy)); _ctBlend(_xi+1,_yi,_c,_fx*(1.0f-_fy)); _ctBlend(_xi,_yi+1,_c,(1.0f-_fx)*_fy); _ctBlend(_xi+1,_yi+1,_c,_fx*_fy); }`)
      ln(`      float _radius=0.85f+_ctBeatPulse_${id}*0.9f;`)
      ln(`      auto _ctDisc=[&](float _ex,float _ey,const CRGB& _c){ int _minX=max(0,(int)floorf(_ex-_radius-1.0f)),_maxX=min(WIDTH-1,(int)ceilf(_ex+_radius+1.0f)); int _minY=max(0,(int)floorf(_ey-_radius-1.0f)),_maxY=min(HEIGHT-1,(int)ceilf(_ey+_radius+1.0f)); for(int _py=_minY;_py<=_maxY;_py++)for(int _px=_minX;_px<=_maxX;_px++){ float _dd=hypotf(_px+0.5f-_ex,_py+0.5f-_ey); _ctBlend(_px,_py,_c,constrain(_radius+0.5f-_dd,0.0f,1.0f)); } };`)
      ln(`      _ctDisc(_x1,_y1,_ctColor(0.0f)); _ctDisc(_x2,_y2,_ctColor(1.0f));`)
    }
    if (injectBorder) {
      // The pixels the four loops visit: one row or column has no far side.
      ln(`      int _ctPi=0,_ctPn=max(1,(WIDTH>1&&HEIGHT>1)?2*WIDTH+2*HEIGHT-4:WIDTH*HEIGHT);`)
      ln(`      for(int _x=0;_x<WIDTH;_x++)_ctBlend(_x,0,_ctColor(_ctPi++/(float)_ctPn),1.0f);`)
      ln(`      for(int _y=1;_y<HEIGHT;_y++)_ctBlend(WIDTH-1,_y,_ctColor(_ctPi++/(float)_ctPn),1.0f);`)
      ln(`      if(HEIGHT>1)for(int _x=WIDTH-2;_x>=0;_x--)_ctBlend(_x,HEIGHT-1,_ctColor(_ctPi++/(float)_ctPn),1.0f);`)
      ln(`      if(WIDTH>1)for(int _y=HEIGHT-2;_y>0;_y--)_ctBlend(0,_y,_ctColor(_ctPi++/(float)_ctPn),1.0f);`)
    }
    ln(`      const uint32_t _seedX=${seed}U,_seedY=${(seed + 1295) >>> 0}U;`)
    const yNoise = morphFlow ? `_ctNoise2(_y*0.23f*(${yFreq}),${phY},_seedY)` : `_ctNoise(_y*0.23f*(${yFreq})+${phY},_seedY)`
    const xNoise = morphFlow ? `_ctNoise2((WIDTH-1-_x)*0.23f*(${xFreq}),${phX},_seedX)` : `_ctNoise((WIDTH-1-_x)*0.23f*(${xFreq})+${phX},_seedX)`
    // Integer advection (shared/integerPatterns.ts): the shift is a float once a row or column.
    ln(`      for(int _y=0;_y<HEIGHT;_y++){ float _profile=${yNoise}*(${yAmp}); int32_t _s8=(int32_t)(constrain(_profile*_ctDisp,-1.0f,1.0f)*256.0f); ${trailRowPassCpp(ob, tmp)} }`)
    // Trail length is the fade's half-life in seconds (colorTrails.ts).
    ln(`      uint32_t _fd15=(uint32_t)(${colorTrailsKeepCpp(`(float)(${trailLength})`, '_ctDtf')}*32768.0f+0.5f);`)
    ln(`      for(int _x=0;_x<WIDTH;_x++){ float _profile=${xNoise}*(${xAmp}); int32_t _s8=(int32_t)(constrain(_profile*_ctDisp,-1.0f,1.0f)*256.0f); ${trailColumnPassCpp(tmp, ob)} }`)
    ln(`    }`)
    ln(`  }`)
  },
  Animartrix(ctx) {
    const { node, id, p, f, ownBuf, boolExpr, loopLines, needsT } = ctx
    const bands = audioBandsCpp(ctx, ['bass', 'mids', 'treble'])
    needsT.v = true
    const ob = ownBuf()
    loopLines.push(...animartrixCppLines({
      id,
      output: ob,
      effect: p.effect,
      speed: f('speed', 'speed', 0.65),
      audioAmount: f('audioAmount', 'audioAmount', 1),
      bass: bands.f('bass', 'bass', 0),
      mids: bands.f('mids', 'mids', 0),
      treble: bands.f('treble', 'treble', 0),
      kick: f('kick', 'kick', 0),
      snare: f('snare', 'snare', 0),
      hihat: f('hihat', 'hihat', 0),
      beat: boolExpr(node.id, 'beat'),
    }))
  },
}

/**
 * A NaN or infinity wired into an audio pattern counts as 0, as in the preview:
 * NaN passes Arduino's `min`, `max` and `constrain` on into integer casts, and
 * either would stay in a phase or smoother for good.
 */
export const AUDIO_REACTIVE_EMITTERS: NodeEmitters = Object.fromEntries(
  Object.entries(EMITTERS).map(([type, emit]): [string, NodeEmitter] => [type, (ctx) => emit({
    ...ctx,
    f: (port, key, def) => {
      const expr = ctx.f(port, key, def)
      // Bass Pulse clamps its own wire, and `audioSpeedRateCpp` guards its slider.
      if (type === 'BassPulse' || (port === 'speed' && AUDIO_SPEED_NODE_TYPES.has(type))) return expr
      return finiteOrCpp(expr)
    },
  })]),
)
