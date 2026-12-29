import { isCppFinite, nanZeroCpp, finiteClampCpp, finiteOrCpp } from '../shared/finiteCpp'
import { BEAT_DETECT_DEFAULT_THRESHOLD, BEAT_PARAM_RANGES, FLUX_GAIN } from '../../audio/beatDetection'
import { nativeBeatGateCpp } from '../../codegen/audio/nativeBeatGateCpp'
import type { NodeEmitters } from '../../codegen/emitContext'
import { floatLit } from '../../codegen/cppLiterals'
import { spectrumThirdBounds } from '../../state/evaluator/signals'
import { AUDIO_HUE, AUDIO_SILENCE, FFT_ANALYSIS_BANDS, audioHueMode, audioHueSpan, audioHueStart, audioHueWeight } from './evaluate'
import { envelopeDtCpp, keepOverCpp } from '../shared/envelopeClock'
import { audioLevelCpp } from './audioLevel'
import { BAND_HZ, EQ_BIN_CENTRES_HZ, SPECTRUM_SLOTS, bandPresetRange } from '../../audio/frequencyBand'
import { BEAT_PHASE_BAR, BEAT_PHASE_BPM, BEAT_PHASE_SYNC, beatPhaseBeatsPerBar } from '../../audio/beatPhase'

/**
 * Beat Phase's block, the firmware twin of `beatPhaseStep`: the measured
 * interval takes over from the BPM field after two beats, and Phase holds at
 * 1 until the next beat while they keep coming (BEAT_PHASE_SYNC).
 */
export function beatPhaseLines(
  id: string, bpm: string, beat: string | null, beatsPerBar: number,
  out: { phase: string; bar: string; count: string },
): string[] {
  const s = (name: string) => `_bp${name}_${id}`
  const { follow, holdBeats, shortest, relock } = BEAT_PHASE_SYNC
  const tail = [
    `    ${out.phase}=_ph; ${out.bar}=((float)(_cnt%${beatsPerBar}u)+_ph)/${beatsPerBar}.0f; ${out.count}=(float)_cnt; }`,
  ]
  // With nothing on Beat it only free-runs at the BPM field.
  if (beat === null) {
    return [
      `  { static float ${s('P')}=0.0f; static uint32_t ${s('C')}=0, ${s('T')}=0; static bool ${s('I')}=false;`,
      `    float _bpm=${bpm}; uint32_t _now=millis();`,
      `    float _dt=${s('I')}?(float)(_now-${s('T')})/1000.0f:0.0f; ${s('T')}=_now; ${s('I')}=true;`,
      `    float _ph=${s('P')}+_dt*_bpm/60.0f; uint32_t _cnt=${s('C')}; if(_ph>=1.0f){ _cnt+=(uint32_t)floorf(_ph); _ph-=floorf(_ph); }`,
      `    ${s('P')}=_ph; ${s('C')}=_cnt;`,
      ...tail,
    ]
  }
  return [
    `  { static float ${s('P')}=0.0f, ${s('Iv')}=0.0f; static uint32_t ${s('C')}=0, ${s('T')}=0, ${s('L')}=0, ${s('M')}=0; static uint8_t ${s('S')}=0; static bool ${s('I')}=false, ${s('V')}=false, ${s('H')}=false;`,
    `    float _bpm=${bpm}; uint32_t _now=millis(); bool _bt=(${beat});`,
    `    float _dt=${s('I')}?(float)(_now-${s('T')})/1000.0f:0.0f; ${s('T')}=_now; ${s('I')}=true;`,
    `    float _ph=${s('P')}; uint32_t _cnt=${s('C')};`,
    `    if(_bt&&!${s('V')}){`,
    `      if(!${s('H')}) ${s('M')}=_now;`,
    `      else { float _since=(float)(_now-${s('L')})/1000.0f, _gap=(float)(_now-${s('M')})/1000.0f;`,
    `        bool _relock=false;`,
    `        if(${s('Iv')}>0.0f){`,
    `          if(_since>=${s('Iv')}*${floatLit(shortest)}){ ${s('S')}=0; _gap/=fmaxf(1.0f,roundf(_gap/${s('Iv')})); }`,
    `          else if(++${s('S')}<${relock}) _gap=-1.0f;`,
    `          else { _gap=_since; _relock=true; ${s('S')}=0; } }`,
    // A flam leaves the mark, so the next gap is measured past it.
    `        if(_gap>=${floatLit(60 / BEAT_PHASE_BPM.max)}) ${s('M')}=_now;`,
    `        if(_gap>=${floatLit(60 / BEAT_PHASE_BPM.max)}&&_gap<=${floatLit(60 / BEAT_PHASE_BPM.min)}) ${s('Iv')}=(${s('Iv')}>0.0f&&!_relock)?${s('Iv')}+(_gap-${s('Iv')})*${floatLit(follow)}:_gap; }`,
    `      ${s('L')}=_now; ${s('H')}=true; _ph=0.0f; _cnt=${s('C')}+1;`,
    `    } else {`,
    `      _ph+=_dt*(${s('Iv')}>0.0f?1.0f/${s('Iv')}:_bpm/60.0f);`,
    `      if(${s('Iv')}>0.0f&&(float)(_now-${s('L')})/1000.0f<${s('Iv')}*${floatLit(holdBeats)}) _ph=fminf(_ph,1.0f);`,
    `      else if(_ph>=1.0f){ _cnt+=(uint32_t)floorf(_ph); _ph-=floorf(_ph); }`,
    `    }`,
    `    ${s('V')}=_bt; ${s('P')}=_ph; ${s('C')}=_cnt;`,
    ...tail,
  ]
}

export const AUDIO_EMITTERS: NodeEmitters = {
  FFTAnalyzer({ node, id, ln, v, f, hasExplicitAudioInput }) {
    const audioConnected = hasExplicitAudioInput(node.id)
    const gain = `_fftGain_${id}`
    const smoothing = `_fftSm_${id}`
    const tilt = `_fftTilt_${id}`
    const midsGain = `(${gain}*(1.0f+${tilt}*0.6f))`
    const trebleGain = `(${gain}*(1.0f+${tilt}*1.8f))`
    const fftKnobs = [
      `    float ${gain}=${finiteClampCpp(f('gain', 'gain', 1), '0.25f', '4.0f', ',')};`,
      `    float ${smoothing}=${finiteClampCpp(f('smoothing', 'smoothing', 0.72), '0.0f', '0.95f', ',')};`,
      `    float ${tilt}=${finiteClampCpp(f('tilt', 'tilt', 0), '0.0f', '1.0f', ',')};`,
    ]
    // Mirrors the FFTAnalyzer evaluator exactly: resample the raw 32-bin
    // spectrum to FFT_ANALYSIS_BANDS bins (same technique as
    // SpectrumVisualizer's `_svBands`), then average contiguous thirds into
    // bass/mids/treble. Bands sizes only the editor's meter.
    const bands = FFT_ANALYSIS_BANDS
    const [[bassFrom, bassTo], [midsFrom, midsTo], [trebleFrom, trebleTo]] = spectrumThirdBounds(bands)
    const bandsVar = `_fftBands_${id}`
    const groupExpr = (from: number, to: number) =>
      `(${Array.from({ length: to - from }, (_, i) => `${bandsVar}[${from + i}]`).join('+')}) / ${(to - from).toFixed(1)}f`
    const rawBass = `${v('bass')}_raw`
    const rawMids = `${v('mids')}_raw`
    const rawTreble = `${v('treble')}_raw`
    if (!audioConnected) ln(`  // FFTAnalyzer — connect an Audio source to drive this analysis`)
    // The resample loop's counters (_b/_lo/_hi/_i/_sum) are generic
    // names, so they're scoped to a block — multiple FFTAnalyzer nodes
    // in the same sketch would otherwise redeclare them.
    ln(`  float ${rawBass}, ${rawMids}, ${rawTreble};`)
    ln(`  {`)
    ln(`    float ${bandsVar}[${bands}];`)
    ln(`    for (int _b = 0; _b < ${bands}; _b++) { int _lo = (_b * 32) / ${bands}, _next = ((_b + 1) * 32 + ${bands - 1}) / ${bands}, _hi = _next > _lo ? _next : _lo + 1; float _sum = 0.0f; for (int _i = _lo; _i < _hi; _i++) _sum += ${audioConnected ? '_audioSpectrum[_i]' : '0.0f'}; ${bandsVar}[_b] = _sum / (_hi - _lo); }`)
    ln(`    ${rawBass} = ${groupExpr(bassFrom, bassTo)};`)
    ln(`    ${rawMids} = ${groupExpr(midsFrom, midsTo)};`)
    ln(`    ${rawTreble} = ${groupExpr(trebleFrom, trebleTo)};`)
    ln(`  }`)
    for (const line of fftKnobs) ln(line)
    // Smoothing is the share kept per 60th of a second (envelopeClock.ts):
    // the local becomes this pass's share.
    for (const line of envelopeDtCpp(`_fft${id}`)) ln(`  ${line}`)
    ln(`  ${smoothing}=${keepOverCpp(smoothing, `_fft${id}Dt`)};`)
    ln(`  float ${v('bass')}_target = constrain(${rawBass} * ${gain}, 0.0f, 1.0f), ${v('mids')}_target = constrain(${rawMids} * ${midsGain}, 0.0f, 1.0f), ${v('treble')}_target = constrain(${rawTreble} * ${trebleGain}, 0.0f, 1.0f);`)
    ln(`  static float ${v('bass')}_smooth = -1, ${v('mids')}_smooth = -1, ${v('treble')}_smooth = -1;`)
    ln(`  ${v('bass')}_smooth = ${v('bass')}_smooth < 0 ? ${v('bass')}_target : ${v('bass')}_smooth * ${smoothing} + ${v('bass')}_target * (1.0f-${smoothing});`)
    ln(`  ${v('mids')}_smooth = ${v('mids')}_smooth < 0 ? ${v('mids')}_target : ${v('mids')}_smooth * ${smoothing} + ${v('mids')}_target * (1.0f-${smoothing});`)
    ln(`  ${v('treble')}_smooth = ${v('treble')}_smooth < 0 ? ${v('treble')}_target : ${v('treble')}_smooth * ${smoothing} + ${v('treble')}_target * (1.0f-${smoothing});`)
    ln(`  float ${v('bass')} = ${v('bass')}_smooth, ${v('mids')} = ${v('mids')}_smooth, ${v('treble')} = ${v('treble')}_smooth;`)
  },
  BeatDetect({ node, id, ln, v, f, nativeFastLedAudio, hasExplicitAudioInput }) {
    const audioConnected = hasExplicitAudioInput(node.id)
    if (audioConnected && nativeFastLedAudio) {
      // FastLED already found the beat; Threshold and the cooldown gate it.
      // As `beatDetectThreshold`: a non-finite wire is the default.
      const wired = finiteOrCpp(f('threshold', 'threshold', BEAT_DETECT_DEFAULT_THRESHOLD), floatLit(BEAT_DETECT_DEFAULT_THRESHOLD))
      const threshold = `constrain(${wired},0.0f,1.0f)`
      // The gate's threshold and cooldown are its own locals: Beat Detect's
      // outputs are Beat and BPM, and the node's readout shows the rest.
      nativeBeatGateCpp({ beat: v('beat'), threshold: `${v('gate')}_thr`, cooldownMs: `${v('gate')}_cool`, state: v('gate') }, threshold).forEach(ln)
      ln(`  float ${v('bpm')} = _audioBpm;`)
    } else if (audioConnected) {
      /*
       * The three knobs are 0-1 on the node and map linearly onto their
       * detector ranges. `denormalizeBeatParam` did that fold at generation
       * time; the same map is emitted instead, from the one range table
       * both sides already share, so a wired knob lands on the same value
       * the preview computes.
       */
      const beatKnob = (key: 'threshold' | 'attack' | 'decay', def: number) => {
        const { min, max } = BEAT_PARAM_RANGES[key]
        return `(${floatLit(min)}+${finiteClampCpp(f(key, key, def), '0.0f', '1.0f', ',')}*${floatLit(max - min)})`
      }
      const threshold = `_bdThr_${id}`
      const attack = `_bdAtk_${id}`
      const decay = `_bdDec_${id}`
      const beatKnobs = [
        `  float ${threshold}=${beatKnob('threshold', BEAT_DETECT_DEFAULT_THRESHOLD)};`,
        `  float ${attack}=${beatKnob('attack', 0.55)};`,
        `  float ${decay}=${beatKnob('decay', 0.25)};`,
      ]
      const prefix = v('detector')
      for (const line of beatKnobs) ln(line)
      ln(`  bool ${v('beat')} = false;`)
      ln(`  static float ${v('bpm')} = 120.0f, ${prefix}_fast = 0.0f, ${prefix}_slow = 0.0f, ${prefix}_prevFlux = 0.0f;`)
      ln(`  static float ${prefix}_prevSpectrum[32]; static bool ${prefix}_ready = false; static uint32_t ${prefix}_lastBeat = 0, ${prefix}_lastMs = 0;`)
      ln(`  if (${prefix}_ready) {`)
      ln(`    float _flux = 0.0f, _weightSum = 0.0f;`)
      ln(`    for (int _i = 0; _i < 32; _i++) {`)
      ln(`      float _diff = _audioSpectrum[_i] - ${prefix}_prevSpectrum[_i]; if (_diff < 0.0f) _diff = 0.0f;`)
      ln(`      float _weight = _i < 6 ? 3.0f : (_i < 12 ? 1.6f : (_i < 20 ? 0.5f : 0.06f)); _flux += _diff * _weight; _weightSum += _weight;`)
      ln(`    }`)
      ln(`    _flux = _weightSum > 0.0f ? constrain((_flux / _weightSum) * ${FLUX_GAIN.toFixed(1)}f, 0.0f, 1.0f) : 0.0f;`)
      ln(`    uint32_t _now = millis();`)
      ln(`    // Per-frame attack/decay scaled to the actual loop interval (60 fps calibration; see beatDetection.ts).`)
      ln(`    float _dtF = ${prefix}_lastMs > 0 ? constrain((float)(_now - ${prefix}_lastMs), 1.0f, 500.0f) / 16.667f : 1.0f;`)
      ln(`    ${prefix}_lastMs = _now;`)
      ln(`    float _prevSlow = ${prefix}_slow;`)
      ln(`    ${prefix}_fast += (_flux - ${prefix}_fast) * (1.0f - powf(1.0f - ${attack}, _dtF));`)
      ln(`    ${prefix}_slow += (_flux - ${prefix}_slow) * (1.0f - powf(1.0f - ${decay}, _dtF));`)
      ln(`    float _onset = ${prefix}_fast - _prevSlow, _baseline = _prevSlow > 0.02f ? _prevSlow : 0.02f;`)
      ln(`    float _gap = constrain(60000.0f / ${v('bpm')} * 0.42f, 150.0f, 600.0f);`)
      ln(`    bool _rising = _flux > ${prefix}_prevFlux;`)
      ln(`    ${v('beat')} = _flux > ${threshold} && _rising && _onset > (${threshold})*0.45f && _onset / _baseline > 1.1f && (${prefix}_lastBeat == 0 || _now - ${prefix}_lastBeat >= (uint32_t)_gap);`)
      ln(`    if (${v('beat')}) { if (${prefix}_lastBeat != 0) { float _interval = _now - ${prefix}_lastBeat; if (_interval >= 220.0f && _interval <= 1800.0f) {`)
      ln(`      float _instant = 60000.0f / _interval;`)
      ln(`      // Octave folding — stray offbeats must not double the BPM estimate.`)
      ln(`      if (_instant > ${v('bpm')} * 1.6f && _instant * 0.5f >= 50.0f) _instant *= 0.5f; else if (_instant < ${v('bpm')} * 0.55f) _instant *= 2.0f;`)
      ln(`      ${v('bpm')} = ${v('bpm')} * 0.65f + _instant * 0.35f;`)
      ln(`    } } ${prefix}_lastBeat = _now; }`)
      ln(`    ${prefix}_prevFlux = _flux;`)
      ln(`  }`)
      ln(`  for (int _i = 0; _i < 32; _i++) ${prefix}_prevSpectrum[_i] = _audioSpectrum[_i]; ${prefix}_ready = true;`)
    } else {
      ln(`  // BeatDetect — connect an Audio source for on-device beat detection`)
      ln(`  bool ${v('beat')} = false; float ${v('bpm')} = 120.0f;`)
    }
  },
  PercussionDetect({ node, id, ln, v, f, hasExplicitAudioInput }) {
    const sensitivity = `_pdSens_${id}`
    const decay = `_pdDecay_${id}`
    const separation = `_pdSep_${id}`
    const pdKnobs = [
      `    float ${sensitivity}=${finiteClampCpp(f('sensitivity', 'sensitivity', 0.55), '0.0f', '1.0f', ',')};`,
      `    float ${decay}=${finiteClampCpp(f('decay', 'decay', 0.72), '0.0f', '0.98f', ',')};`,
      `    float ${separation}=${finiteClampCpp(f('separation', 'separation', 0.4), '0.0f', '1.0f', ',')};`,
    ]
    const audioConnected = hasExplicitAudioInput(node.id)
    if (audioConnected) {
      const prefix = v('perc')
      const threshold = `(0.06f+(1.0f-${sensitivity})*0.18f)`
      ln(`  static float ${prefix}_prevSpectrum[32]; static bool ${prefix}_ready = false;`)
      ln(`  static float ${v('kick')} = 0.0f, ${v('snare')} = 0.0f, ${v('hihat')} = 0.0f;`)
      ln(`  {`)
      for (const line of pdKnobs) ln(line)
      // Decay is the share kept per 60th of a second (envelopeClock.ts).
      for (const line of envelopeDtCpp(`_pd${id}`)) ln(`    ${line}`)
      ln(`    ${decay}=${keepOverCpp(decay, `_pd${id}Dt`)};`)
      ln(`    float _low = 0.0f, _lowMid = 0.0f, _mids = 0.0f, _highs = 0.0f, _lowFlux = 0.0f, _midFlux = 0.0f, _highFlux = 0.0f;`)
      ln(`    for (int _i = 0; _i < 32; _i++) {`)
      ln(`      float _cur = _audioSpectrum[_i];`)
      ln(`      float _prev = ${prefix}_ready ? ${prefix}_prevSpectrum[_i] : _cur;`)
      ln(`      float _diff = _cur - _prev; if (_diff < 0.0f) _diff = 0.0f;`)
      ln(`      if (_i < 4) _low += _cur;`)
      ln(`      if (_i >= 4 && _i < 9) _lowMid += _cur;`)
      ln(`      if (_i >= 8 && _i < 16) _mids += _cur;`)
      ln(`      if (_i >= 20) _highs += _cur;`)
      ln(`      if (_i < 5) _lowFlux += _diff;`)
      ln(`      if (_i >= 6 && _i < 17) _midFlux += _diff;`)
      ln(`      if (_i >= 18) _highFlux += _diff;`)
      ln(`      ${prefix}_prevSpectrum[_i] = _cur;`)
      ln(`    }`)
      ln(`    _low /= 4.0f; _lowMid /= 5.0f; _mids /= 8.0f; _highs /= 12.0f;`)
      ln(`    _lowFlux /= 5.0f; _midFlux /= 11.0f; _highFlux /= 14.0f;`)
      ln(`    float _kickTarget = constrain(_lowFlux * 3.1f + _low * 0.9f - _lowMid * (0.3f+${separation}*0.45f) - ${threshold}, 0.0f, 1.0f);`)
      ln(`    float _snareTarget = constrain(_midFlux * 2.6f + _mids * 0.55f - _low * (0.18f+${separation}*0.22f) - _highs * 0.08f - (${threshold})*0.8f, 0.0f, 1.0f);`)
      ln(`    float _hihatTarget = constrain(_highFlux * 3.2f + _highs * 0.45f - _mids * (0.08f+${separation}*0.18f) - (${threshold})*0.65f, 0.0f, 1.0f);`)
      ln(`    ${v('kick')} = _kickTarget >= ${v('kick')} ? _kickTarget : ${v('kick')} * ${decay} + _kickTarget * (1.0f-${decay});`)
      ln(`    ${v('snare')} = _snareTarget >= ${v('snare')} ? _snareTarget : ${v('snare')} * ${decay} + _snareTarget * (1.0f-${decay});`)
      ln(`    ${v('hihat')} = _hihatTarget >= ${v('hihat')} ? _hihatTarget : ${v('hihat')} * ${decay} + _hihatTarget * (1.0f-${decay});`)
      ln(`    ${prefix}_ready = true;`)
      ln(`  }`)
    } else {
      ln(`  // PercussionDetect — connect an Audio source for on-device percussion envelopes`)
      ln(`  float ${v('kick')} = 0.0f, ${v('snare')} = 0.0f, ${v('hihat')} = 0.0f;`)
    }
  },
  AudioFeatures({ node, id, ln, v, f, edges, hasExplicitAudioInput }) {
    const sensitivity = `_afSens_${id}`
    const gate = `_afGate_${id}`
    const smoothing = `_afSm_${id}`
    // The gate is still read after the block closes (the silence flag), so
    // it is declared outside it; the other two are only read within.
    const afGateDecl = `  float ${gate}=${finiteClampCpp(f('gate', 'gate', 0.12), '0.0f', '1.0f', ',')};`
    const afKnobs = [
      `    float ${sensitivity}=${finiteClampCpp(f('sensitivity', 'sensitivity', 0.5), '0.0f', '1.0f', ',')};`,
      `    float ${smoothing}=${finiteClampCpp(f('smoothing', 'smoothing', 0.8), '0.0f', '0.95f', ',')};`,
    ]
    const audioConnected = hasExplicitAudioInput(node.id)
    if (audioConnected) {
      const prefix = v('feat')
      const quiet = `${prefix}_quiet`
      // Silence eases the loudness for itself, so the smoother runs only while
      // something reads Silence: no dead state in the sketch.
      const silenceRead = edges.some((edge) => edge.source === node.id && edge.sourceHandle === 'silence')
      // Level likewise keeps its follower only while something reads it.
      const levelRead = edges.some((edge) => edge.source === node.id && edge.sourceHandle === 'level')
      const levelState = `${prefix}_level`
      const silenceThreshold = `(${floatLit(AUDIO_SILENCE.floor)}+${gate}*${floatLit(AUDIO_SILENCE.span)})`
      ln(`  static float ${prefix}_prevSpectrum[32]; static bool ${prefix}_ready = false;`)
      ln(`  static float ${v('vocals')} = 0.0f, ${v('energy')} = 0.0f;`)
      if (silenceRead) ln(`  static float ${quiet} = -1.0f;`)
      if (levelRead) ln(`  static float ${levelState} = -1.0f;`)
      // The host's absolute loudness (audioEngineCpp / the player sketch),
      // mirroring audioLoudness() in audio/stereoLevels.ts.
      ln(`  float ${v('loudness')} = constrain(_audioLoudness, 0.0f, 1.0f);`)
      ln(afGateDecl)
      ln(`  {`)
      for (const line of afKnobs) ln(line)
      // Smoothing is the share kept per 60th of a second (envelopeClock.ts).
      for (const line of envelopeDtCpp(`_af${id}`)) ln(`    ${line}`)
      ln(`    ${smoothing}=${keepOverCpp(smoothing, `_af${id}Dt`)};`)
      ln(`    float _low = 0.0f, _presence = 0.0f, _air = 0.0f, _presenceFlux = 0.0f, _total = 0.0f;`)
      ln(`    for (int _i = 0; _i < 32; _i++) {`)
      ln(`      float _cur = _audioSpectrum[_i];`)
      ln(`      float _prev = ${prefix}_ready ? ${prefix}_prevSpectrum[_i] : _cur;`)
      ln(`      float _diff = _cur - _prev; if (_diff < 0.0f) _diff = 0.0f;`)
      ln(`      _total += _cur;`)
      ln(`      if (_i < 5) _low += _cur;`)
      ln(`      if (_i >= 9 && _i < 18) { _presence += _cur; _presenceFlux += _diff; }`)
      ln(`      if (_i >= 18) _air += _cur;`)
      ln(`      ${prefix}_prevSpectrum[_i] = _cur;`)
      ln(`    }`)
      ln(`    _total /= 32.0f; _low /= 5.0f; _presence /= 9.0f; _presenceFlux /= 9.0f; _air /= 14.0f;`)
      ln(`    float _energyTarget = constrain((_total * 0.7f + _low * 0.2f + _presence * 0.1f) * (0.8f+${sensitivity}*0.6f), 0.0f, 1.0f);`)
      ln(`    float _vocalsTarget = constrain((_presence * 1.35f + _presenceFlux * 2.1f - _low * 0.3f - _air * 0.12f) * (0.75f+${sensitivity}*0.7f) - (${gate}*0.35f), 0.0f, 1.0f);`)
      ln(`    ${v('energy')} = ${v('energy')} * ${smoothing} + _energyTarget * (1.0f-${smoothing});`)
      ln(`    ${v('vocals')} = ${v('vocals')} * ${smoothing} + _vocalsTarget * (1.0f-${smoothing});`)
      // Silence reads the absolute loudness, eased by Smoothing (AUDIO_SILENCE).
      if (silenceRead) ln(`    ${quiet} = ${quiet} < 0.0f ? ${v('loudness')} : ${quiet} * ${smoothing} + ${v('loudness')} * (1.0f-${smoothing});`)
      // Level: Loudness times Sensitivity's gain, eased on its own clock (audioLevel.ts).
      if (levelRead) ln(`    ${audioLevelCpp(levelState, v('loudness'), sensitivity, `_af${id}Dt`)}`)
      ln(`    ${prefix}_ready = true;`)
      ln(`  }`)
      if (silenceRead) ln(`  bool ${v('silence')} = ${quiet} < ${silenceThreshold};`)
      if (levelRead) ln(`  float ${v('level')} = constrain(${levelState}, 0.0f, 1.0f);`)
    } else {
      ln(`  // AudioFeatures — connect an Audio source for on-device audio feature extraction`)
      ln(`  float ${v('vocals')} = 0.0f, ${v('energy')} = 0.0f, ${v('loudness')} = 0.0f, ${v('level')} = 0.0f; bool ${v('silence')} = true;`)
    }
  },
  // Keep in lockstep with the `Vibe` evaluator (vibeLevel).
  Vibe({ node, id, p, ln, v, f, nativeFastLedAudio, hasExplicitAudioInput }) {
    const levels = ['bass', 'mids', 'treble', 'volume', 'bassAtt', 'midsAtt', 'trebleAtt']
    const spikes = ['bassSpike', 'midsSpike', 'trebleSpike']
    // Only the live FastLED processor carries the detector; a baked show or an
    // unwired node reads as inactive, exactly as the preview does.
    if (!(hasExplicitAudioInput(node.id) && nativeFastLedAudio)) {
      ln(`  // Vibe — connect a live Audio source for FastLED's self-normalising levels`)
      ln(`  float ${levels.map((port) => `${v(port)} = 0.0f`).join(', ')};`)
      ln(`  bool ${spikes.map((port) => `${v(port)} = false`).join(', ')};`)
      return
    }
    const gain = `_vibeGain_${id}`
    ln(`  float ${gain}=${finiteClampCpp(f('gain', 'gain', 1), '0.25f', '4.0f', ',')};`)
    const source: Record<string, string> = {
      bass: '_audioVibeBass', mids: '_audioVibeMid', treble: '_audioVibeTreble', volume: '_audioVibeVolume',
      bassAtt: '_audioVibeBassAtt', midsAtt: '_audioVibeMidAtt', trebleAtt: '_audioVibeTrebleAtt',
    }
    const level = (port: string) => p.unitRange === true
      ? `constrain(${source[port]} * ${gain} * 0.5f, 0.0f, 1.0f)`
      : `${source[port]} * ${gain}`
    ln(`  float ${levels.map((port) => `${v(port)} = ${level(port)}`).join(', ')};`)
    ln(`  bool ${v('bassSpike')} = _audioVibeBassSpike, ${v('midsSpike')} = _audioVibeMidSpike, ${v('trebleSpike')} = _audioVibeTrebleSpike;`)
  },
  SongStructure({ node, ln, v, nativeFastLedAudio, hasExplicitAudioInput }) {
    if (!(hasExplicitAudioInput(node.id) && nativeFastLedAudio)) {
      ln(`  // Song Structure — connect a live Audio source for FastLED's downbeat, buildup, drop and mood`)
      ln(`  bool ${v('downbeat')} = false, ${v('building')} = false, ${v('drop')} = false, ${v('tempoStable')} = false;`)
      ln(`  float ${['beatNumber', 'measurePhase', 'buildupProgress', 'dropImpact', 'valence', 'arousal'].map((port) => `${v(port)} = 0.0f`).join(', ')};`)
      return
    }
    ln(`  bool ${v('downbeat')} = _audioDownbeat, ${v('building')} = _audioBuilding, ${v('drop')} = _audioDrop, ${v('tempoStable')} = _audioTempoStable;`)
    ln(`  float ${v('beatNumber')} = (float)_audioBeatNumber, ${v('measurePhase')} = _audioMeasurePhase, ${v('dropImpact')} = _audioDropImpact;`)
    ln(`  float ${v('buildupProgress')} = _audioBuilding ? _audioBuildupProgress : 0.0f, ${v('valence')} = _audioValence, ${v('arousal')} = _audioArousal;`)
  },
  PitchDetect({ node, ln, v, nativeFastLedAudio, hasExplicitAudioInput }) {
    if (!(hasExplicitAudioInput(node.id) && nativeFastLedAudio)) {
      ln(`  // Pitch Detect — connect a live Audio source for pitch, note and key`)
      ln(`  bool ${v('noteOn')} = false, ${v('keyMinor')} = false;`)
      ln(`  float ${['hz', 'note', 'pitchClass', 'velocity', 'confidence', 'keyRoot', 'keyConfidence'].map((port) => `${v(port)} = 0.0f`).join(', ')};`)
      return
    }
    ln(`  float ${v('hz')} = _audioPitchHz, ${v('note')} = (float)_audioPitchNote, ${v('velocity')} = _audioPitchVelocity, ${v('confidence')} = _audioPitchConf;`)
    // pitchClassOf in evaluate.ts.
    ln(`  float ${v('pitchClass')} = _audioPitchNote > 0 ? (float)(_audioPitchNote % 12) : 0.0f;`)
    ln(`  bool ${v('noteOn')} = _audioPitchNoteOn, ${v('keyMinor')} = _audioKeyConf > 0.0f && _audioKeyMinor;`)
    ln(`  float ${v('keyRoot')} = _audioKeyConf > 0.0f ? (float)_audioKeyRoot : 0.0f, ${v('keyConfidence')} = _audioKeyConf;`)
  },
  // Keep in lockstep with the `FrequencyBand` evaluator: the same slot rule
  // (src/audio/frequencyBand.ts) over the 32-slot spectrum, gain and smoothing.
  FrequencyBand({ node, id, p, ln, v, f, hasExplicitAudioInput }) {
    const spec = hasExplicitAudioInput(node.id) ? '_audioSpectrum' : null
    const slot = (i: string) => (spec ? `constrain(${spec}[${i}],0.0f,1.0f)` : '0.0f')
    if (!spec) ln(`  // FrequencyBand — connect an Audio source to drive this band`)
    ln(`  static const float _fbC_${id}[${EQ_BIN_CENTRES_HZ.length}]={${EQ_BIN_CENTRES_HZ.map((hz) => floatLit(hz, 2)).join(',')}};`)
    ln(`  float ${v('level')};`)
    // A Band preset names the range as literals; Custom reads Low and High.
    const preset = bandPresetRange(p.band)
    ln(preset
      ? `  { float _lo=${floatLit(preset[0])},_hi=${floatLit(preset[1])};`
      : `  { float _lo=constrain(${nanZeroCpp(f('lowHz', 'lowHz', 90))},${BAND_HZ.min}.0f,${BAND_HZ.max}.0f),_hi=constrain(${nanZeroCpp(f('highHz', 'highHz', 250))},${BAND_HZ.min}.0f,${BAND_HZ.max}.0f); if(_lo>_hi){ float _t=_lo; _lo=_hi; _hi=_t; }`)
    ln(`    float _sum=0.0f; int _n=0; for(int _i=0;_i<${SPECTRUM_SLOTS};_i++){ float _c=_fbC_${id}[_i>>1]; if(_c>=_lo&&_c<=_hi){ _sum+=${slot('_i')}; _n++; } }`)
    ln(`    if(_n==0){ float _mid=sqrtf(_lo*_hi); int _near=0; float _best=1e9f; for(int _i=0;_i<${SPECTRUM_SLOTS};_i+=2){ float _d=fabsf(logf(_fbC_${id}[_i>>1]/_mid)); if(_d<_best){ _best=_d; _near=_i; } } _sum=${slot('_near')}+${slot('_near+1')}; _n=2; }`)
    ln(`    float _g=${finiteClampCpp(f('gain', 'gain', 1), '0.25f', '4.0f', ',')},_sm=${finiteClampCpp(f('smoothing', 'smoothing', 0.6), '0.0f', '0.95f', ',')},_tg=fminf(1.0f,(_sum/_n)*_g);`)
    // Smoothing is the share kept per 60th of a second (envelopeClock.ts).
    for (const line of envelopeDtCpp(`_fb${id}`)) ln(`    ${line}`)
    ln(`    _sm=${keepOverCpp('_sm', `_fb${id}Dt`)};`)
    ln(`    static float _fbS_${id}=-1.0f;`)
    ln(`    _fbS_${id}=_fbS_${id}<0.0f?_tg:_fbS_${id}*_sm+_tg*(1.0f-_sm); ${v('level')}=_fbS_${id}; }`)
  },
  StereoLevels({ node, ln, v, hasExplicitAudioInput }) {
    const connected = hasExplicitAudioInput(node.id)
    if (!connected) ln(`  // StereoLevels — connect an Audio source to drive these levels`)
    ln(`  float ${v('left')}=${connected ? 'constrain(_audioLeftLevel,0.0f,1.0f)' : '0.0f'}, ${v('right')}=${connected ? 'constrain(_audioRightLevel,0.0f,1.0f)' : '0.0f'};`)
    ln(`  float ${v('balance')}=(${v('left')}+${v('right')})>0.0f?${v('right')}/(${v('left')}+${v('right')}):0.5f;`)
  },
  // Keep in lockstep with the `BeatPhase` evaluator (beatPhaseStep in
  // audio/beatPhase.ts): a wall-clock saw snapped to 0 by a rising Beat edge
  // that follows the measured beat, with a bar saw and a count.
  BeatPhase({ node, id, p, ln, v, f, boolExpr, incoming }) {
    const bar = beatPhaseBeatsPerBar(Number(p.beatsPerBar ?? BEAT_PHASE_BAR.default))
    ln(`  float ${v('phase')}, ${v('bar')}, ${v('count')};`)
    const wiredBpm = f('bpm', 'bpm', BEAT_PHASE_BPM.default)
    const clamped = `constrain(${wiredBpm},${BEAT_PHASE_BPM.min}.0f,${BEAT_PHASE_BPM.max}.0f)`
    // The phase accumulates, so NaN holds it still instead of sticking in it.
    const bpm = isCppFinite(wiredBpm) ? clamped : `(isnan(${wiredBpm}) ? 0.0f : ${clamped})`
    const beat = incoming.has(`${node.id}:beat`) ? boolExpr(node.id, 'beat') : null
    for (const line of beatPhaseLines(id, bpm, beat, bar, { phase: v('phase'), bar: v('bar'), count: v('count') })) ln(line)
  },
  // Keep in lockstep with the `AudioHue` evaluator (audioHueBalance).
  AudioHue({ node, id, p, ln, v, f, incoming }) {
    // A NaN or infinity would stick in the held balance.
    const band = (port: string) => finiteOrCpp(f(port, port, 0.5))
    const bass = band('bass'), mids = band('mids'), treble = band('treble')
    if (audioHueMode(p.mode) === 'balance') {
      const start = floatLit(audioHueStart(p.hueStart)), span = floatLit(audioHueSpan(p.hueSpan))
      ln(`  float ${v('hue')};`)
      ln(`  { static float _ahC_${id}=${floatLit(AUDIO_HUE.restBalance)}; float _b=fmaxf(0.0f,${bass}),_m=fmaxf(0.0f,${mids}),_t=fmaxf(0.0f,${treble}),_s=_b+_m+_t;`)
      ln(`    if(_s>=${floatLit(AUDIO_HUE.holdBelow)}) _ahC_${id}=(0.5f*_m+_t)/_s; ${v('hue')}=${start}+${span}*_ahC_${id}; }`)
      return
    }
    // The weights carry wires now, so each is bounded in the emitted text
    // the same way `audioHueWeight` bounds it for the preview — a missing
    // property still falls back to the original 0.5/0.3/0.2 mix there, and
    // `f` folds an unwired weight to that literal here.
    const weight = (key: string, def: number) => {
      // Unwired, the sanitised literal goes in directly: `floatExpr` would
      // emit `NaN` for a non-numeric stored weight, which `audioHueWeight`
      // exists to prevent on the preview side.
      const field = audioHueWeight(p[key], def)
      return incoming.has(`${node.id}:${key}`)
        ? `constrain(${finiteOrCpp(f(key, key, field), floatLit(field))},0.0f,1.0f)`
        : floatLit(field)
    }
    const bw = weight('bassWeight', 0.5)
    const mw = weight('midsWeight', 0.3)
    const tw = weight('trebleWeight', 0.2)
    // The port contract is degrees (0..360), matching the evaluator and
    // HSVToRGB.  Keeping this as a byte silently compressed firmware hues
    // into 0..255 degrees and made the same patch change colour on-device.
    ln(`  float ${v('hue')} = ((${bass})*${bw}+(${mids})*${mw}+(${treble})*${tw})*360.0f;`)
  },
}
