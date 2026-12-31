// The firmware half of `src/state/output/renderScale.ts`: bilinear upscale of a
// half-resolution render buffer into the physical LED array. Same tap rule as
// the preview's `routeFrame` (pixel centres aligned, edges clamped), so both
// sample the same source pixels with the same weights.
//
// An even panel side is exactly twice its render side, so every tap weight is
// 0, 1/4 or 3/4 and the upscale runs in integers: quarter weights, a sum of at
// most 16 x 255, rounded half up. That gives the same bytes as the float form
// there. An odd side keeps the float form: its weights are fifths, sevenths
// and so on, and where the exact value is a whole level and a half the float
// lands just under it and rounds down, one level below an integer form.
// `renderScaleUpscaleNative.test.ts` holds both proofs.

export interface UpscaleEmit {
  /** The render buffer, `srcW` x `srcH`, row-major. */
  src: string
  /** C++ expressions for the render and panel sizes (macros or literals). */
  srcW: string
  srcH: string
  dstW: string
  dstH: string
  /** The destination array and the index of pixel (_x, _y) within it. */
  leds: string
  dstIndex: string
  /** Statement run on the finished `_c` before it is stored, or null. */
  post?: string | null
  indent?: string
  /** Panel exactly twice the render on both axes: emit the integer form. */
  quarter?: boolean
}

/** Whether a half-resolution upscale can use the integer quarter-weight form:
 *  the panel is exactly twice the render on both axes. */
export function upscaleIsQuarter(srcW: number, srcH: number, dstW: number, dstH: number): boolean {
  return dstW === 2 * srcW && dstH === 2 * srcH
}

/**
 * Average each SS x SS block of `src` into one physical LED: the 2x smooth
 * blit, shared by a normal sketch and a slideshow. The preview's twin is
 * `routeFrame`.
 */
export function supersampleDownscaleCpp(e: { src: string; leds: string; dstIndex: string }): string[] {
  return [
    '  for (int _y = 0; _y < PANEL_H; _y++) for (int _x = 0; _x < PANEL_W; _x++) {',
    '    uint16_t _r = 0, _g = 0, _b = 0;',
    '    for (int _sy = 0; _sy < SS; _sy++) for (int _sx = 0; _sx < SS; _sx++) {',
    `      CRGB _c = ${e.src}[(_y * SS + _sy) * WIDTH + (_x * SS + _sx)];`,
    '      _r += _c.r; _g += _c.g; _b += _c.b;',
    '    }',
    `    ${e.leds}[${e.dstIndex}] = CRGB(_r / (SS * SS), _g / (SS * SS), _b / (SS * SS));`,
    '  }',
  ]
}

/** The size macros of a sketch that renders at another size than its panel. */
export function renderScaleDefinesCpp(e: { supersample: boolean; panelW: number; panelH: number; renderW: number; renderH: number }): string[] {
  return [
    ...(e.supersample ? ['#define SS       2          // supersample factor: render at SS×, downscale'] : []),
    `#define PANEL_W  ${e.panelW}`,
    `#define PANEL_H  ${e.panelH}`,
    '#define PANEL_LEDS (PANEL_W * PANEL_H)   // physical LED count',
    // Literals, not PANEL_W * SS, so the cleanup pass folds tests on them.
    `#define WIDTH    ${e.renderW}             // render size: ${e.supersample ? 'SS x the panel, averaged' : 'half the panel, upscaled'} at the output`,
    `#define HEIGHT   ${e.renderH}`,
    '#define NUM_LEDS (WIDTH * HEIGHT)        // render-buffer resolution',
  ]
}

/**
 * Positioned string blit: each LED reads the render buffer bilinearly at the
 * (x, y) its table row holds, in 1/256 render pixels. The same taps as
 * `positionTap` in `src/state/output/stringPositions.ts`.
 */
export function positionReadCpp(e: {
  src: string
  table: string
  count: string
  srcW: string
  srcH: string
  leds: string
  post?: string | null
  indent?: string
}): string[] {
  const i = e.indent ?? '  '
  const mix = (ch: 'r' | 'g' | 'b') =>
    `(uint8_t)lroundf((_a.${ch} * (1.0f - _fx) + _b.${ch} * _fx) * (1.0f - _fy) + (_c0.${ch} * (1.0f - _fx) + _d.${ch} * _fx) * _fy)`
  return [
    `${i}for (int _i = 0; _i < ${e.count}; _i++) {`,
    `${i}  float _sx = constrain((float)pgm_read_word(&${e.table}[_i * 2]) - 128.0f, 0.0f, (float)((${e.srcW} - 1) * 256)) / 256.0f;`,
    `${i}  float _sy = constrain((float)pgm_read_word(&${e.table}[_i * 2 + 1]) - 128.0f, 0.0f, (float)((${e.srcH} - 1) * 256)) / 256.0f;`,
    `${i}  int _x0 = (int)_sx, _y0 = (int)_sy;`,
    `${i}  int _x1 = min(_x0 + 1, (int)(${e.srcW}) - 1), _y1 = min(_y0 + 1, (int)(${e.srcH}) - 1);`,
    `${i}  float _fx = _sx - _x0, _fy = _sy - _y0;`,
    `${i}  CRGB _a = ${e.src}[_y0 * ${e.srcW} + _x0], _b = ${e.src}[_y0 * ${e.srcW} + _x1];`,
    `${i}  CRGB _c0 = ${e.src}[_y1 * ${e.srcW} + _x0], _d = ${e.src}[_y1 * ${e.srcW} + _x1];`,
    `${i}  CRGB _c(${mix('r')}, ${mix('g')}, ${mix('b')});`,
    ...(e.post ? [`${i}  ${e.post}`] : []),
    `${i}  ${e.leds}[_i] = _c;`,
    `${i}}`,
  ]
}

export function renderScaleUpscaleCpp(e: UpscaleEmit): string[] {
  const i = e.indent ?? '  '
  // Quarter form: the tap is s = (2 * x - 1) / 4, so 4s is an integer, its
  // high bits the source pixel and its low two the weight in quarters.
  const tap = (v: string, src: string, dst: string, axis: 'x' | 'y') => (e.quarter
    ? [
      `int _s${axis}4 = constrain(2 * _${axis} - 1, 0, 4 * (${src} - 1));`,
      `int _${axis}0 = _s${axis}4 >> 2, _${axis}1 = min(_${axis}0 + 1, (int)(${src}) - 1), _f${axis} = _s${axis}4 & 3;`,
    ]
    : [
      `float _s${axis} = constrain((_${axis} + 0.5f) * ${src} / ${dst} - 0.5f, 0.0f, (float)(${src} - 1));`,
      `int _${axis}0 = (int)_s${axis}, _${axis}1 = min(_${axis}0 + 1, (int)(${src}) - 1); float _f${axis} = _s${axis} - _${axis}0;`,
    ]).map((line) => `${v}${line}`)
  const mix = (ch: 'r' | 'g' | 'b') => e.quarter
    ? `(uint8_t)(((_a.${ch} * (4 - _fx) + _b.${ch} * _fx) * (4 - _fy) + (_c0.${ch} * (4 - _fx) + _d.${ch} * _fx) * _fy + 8) >> 4)`
    : `(uint8_t)lroundf((_a.${ch} * (1.0f - _fx) + _b.${ch} * _fx) * (1.0f - _fy) + (_c0.${ch} * (1.0f - _fx) + _d.${ch} * _fx) * _fy)`
  return [
    `${i}for (int _y = 0; _y < ${e.dstH}; _y++) {`,
    ...tap(`${i}  `, e.srcH, e.dstH, 'y'),
    `${i}  for (int _x = 0; _x < ${e.dstW}; _x++) {`,
    ...tap(`${i}    `, e.srcW, e.dstW, 'x'),
    `${i}    CRGB _a = ${e.src}[_y0 * ${e.srcW} + _x0], _b = ${e.src}[_y0 * ${e.srcW} + _x1];`,
    `${i}    CRGB _c0 = ${e.src}[_y1 * ${e.srcW} + _x0], _d = ${e.src}[_y1 * ${e.srcW} + _x1];`,
    `${i}    CRGB _c(${mix('r')}, ${mix('g')}, ${mix('b')});`,
    ...(e.post ? [`${i}    ${e.post}`] : []),
    `${i}    ${e.leds}[${e.dstIndex}] = _c;`,
    `${i}  }`,
    `${i}}`,
  ]
}
