// The 26 A→B transition styles as one C++ function operating on generic CRGB
// buffers, plus the 3D styles' shared support and the particle hash — shared by
// the SD player (playerSketchGenerator) and the pattern slideshow
// (showGenerator) so both composite transitions the same way the browser
// preview does
// (compositeTransition in graphEvaluator.ts). The style ids match
// TRANSITION_IDS / SHOW_TRANSITIONS in performanceGenerator.ts. A caller passes
// only the style id + progress, so direction/axis/tile/count/turns use the same
// defaults the preview falls back to. `out` must differ from `a` and `b`.
// Requires WIDTH / HEIGHT / NUM_LEDS #defines in the host sketch.

import { FRAME_SAMPLE_HELPER_CPP } from './frameSampleHelperCpp'
import { specializeSwitch } from '../cppSpecialize'
import { dissolveRankCpp, dissolveThresholdCpp } from '../../nodes/show/dissolveHash'

/** Dolly to spin away: the styles that sample frames in 3D. */
const TRANSITION_3D_STYLE_IDS: readonly number[] = [16, 17, 18, 19, 20, 21, 22, 23, 24, 25]

/**
 * Shared support for the 3D styles.
 *
 * Exported on its own because the normal-sketch generator emits these too: its
 * Transition node writes per-node buffers rather than calling
 * compositeTransition, so without this it would need its own copy of the depth
 * curve, the tie-breaking rounding and the unit sampler — the three parts of a
 * 3D style where preview and firmware most easily drift apart. Requires the
 * WIDTH / HEIGHT defines, like the rest of this file.
 */
export const TRANSITION_3D_HELPERS_CPP = `// Perspective depth cue shared by the 3D styles: a surface on the screen plane
// is unshaded and anything further recedes toward a floor of 0.45. Nearer than
// the plane stays fully lit rather than blowing out, so a near edge that
// overshoots the frame does not clip to white. Mirrors depthShade() in
// graphEvaluator.ts — the 0.55 lives in both and the two must agree.
static inline float _depthShade(float z) {
  float zf = z < 1.0f ? 1.0f : z;
  return 1.0f - 0.55f * (1.0f - 1.0f / zf);
}
// The same falloff applied to a surface turned away from the viewer rather than
// moved away from it, so a panel that does both reads consistently.
static inline float _facingShade(float ct) {
  return 1.0f - 0.55f * (1.0f - (ct < 0.0f ? 0.0f : ct));
}
static inline CRGB _shadePixel(CRGB p, float k) {
  return CRGB((uint8_t)(p.r * k + 0.5f), (uint8_t)(p.g * k + 0.5f), (uint8_t)(p.b * k + 0.5f));
}
// The same, at a normalised texture coordinate with both axes in -1..1.
static inline CRGB _sampleUnitShaded(const CRGB* f, float u, float v, float k) {
  return _sampleShaded(f, u * (WIDTH * 0.5f) + WIDTH * 0.5f - 0.5f,
                          v * (HEIGHT * 0.5f) + HEIGHT * 0.5f - 0.5f, k);
}
`

/** Split flap and page turn: one fold, across the horizontal or vertical centre
 *  line. Mirrors evalLeaf in nodes/show/evaluate.ts. */
function leafArmCpp(id: number, note: string, flap: boolean): string {
  return `    case ${id}: {  // ${note}
      float cx = WIDTH*0.5f, cy = HEIGHT*0.5f;
      float th = tt * 3.14159265f, ct = cosf(th), sn = sinf(th);
      bool back = tt >= 0.5f;
      const CRGB* src = back ? b : a;
      float leaf = _facingShade(fabsf(ct));
      for (int y = 0; y < HEIGHT; y++) for (int x = 0; x < WIDTH; x++) {
        int o = y*WIDTH+x;
        float sx = (x + 0.5f - cx)/cx, sy = (y + 0.5f - cy)/cy;
        float p = ${flap ? 'sy' : '-sx'}, q = ${flap ? 'sx' : 'sy'};
        float den = p*sn - 3.0f*ct;
        if (fabsf(den) >= 1e-4f) {
          float s = p*3.0f/den;
          if (s >= 0.0f && s <= 1.0f) {
            float r = q*(3.0f - s*sn)/3.0f, v = back ? s : -s;
            out[o] = _sampleUnitShaded(src, ${flap ? 'r, v' : '-v, r'}, leaf);
            continue;
          }
        }
        out[o] = p < 0.0f ? _sampleShaded(b, x, y, 0.5f + 0.5f*tt) : _sampleShaded(a, x, y, 1.0f - 0.5f*tt);
      }
      break;
    }`
}

/** The dispatcher with every arm; `transitionHelperCpp` narrows it. */
const COMPOSITE_TRANSITION_CPP = `// ── Transitions ─────────────────────────────────────────────────────────────
void compositeTransition(uint8_t type, CRGB* out, const CRGB* a, const CRGB* b, float tt) {
  switch (type) {
    case 1: {  // wipe (rightward)
      ::memmove(out, a, sizeof(CRGB) * NUM_LEDS);
      float thr = tt * WIDTH;
      for (int y = 0; y < HEIGHT; y++) for (int x = 0; x < WIDTH; x++)
        if ((float)x < thr) out[y*WIDTH+x] = b[y*WIDTH+x];
      break;
    }
    case 2: {  // dissolve
      ::memmove(out, a, sizeof(CRGB) * NUM_LEDS);
      uint32_t th = ${dissolveThresholdCpp('tt')};
      for (int i = 0; i < NUM_LEDS; i++) {
        ${dissolveRankCpp('h', 'i')}
        if (h < th) out[i] = b[i];
      }
      break;
    }
    case 3: {  // iris
      ::memmove(out, a, sizeof(CRGB) * NUM_LEDS);
      float cx = WIDTH*0.5f, cy = HEIGHT*0.5f, r = tt * sqrtf(cx*cx + cy*cy);
      for (int y = 0; y < HEIGHT; y++) for (int x = 0; x < WIDTH; x++) {
        float dx = x - cx, dy = y - cy;
        if (sqrtf(dx*dx + dy*dy) < r) out[y*WIDTH+x] = b[y*WIDTH+x];
      }
      break;
    }
    case 4: {  // clockwipe
      ::memmove(out, a, sizeof(CRGB) * NUM_LEDS);
      float cx = WIDTH*0.5f, cy = HEIGHT*0.5f;
      for (int y = 0; y < HEIGHT; y++) for (int x = 0; x < WIDTH; x++) {
        float n = (atan2f(x - cx, -(y - cy)) + 3.14159265f) / 6.2831853f;
        if (n < tt) out[y*WIDTH+x] = b[y*WIDTH+x];
      }
      break;
    }
    case 5: {  // push (rightward)
      fill_solid(out, NUM_LEDS, CRGB::Black);
      int s = (int)roundf(tt*WIDTH);
      for (int y = 0; y < HEIGHT; y++) for (int x = 0; x < WIDTH; x++) {
        int ax = x + s, bx = ax - WIDTH;
        if (bx >= 0 && bx < WIDTH) out[y*WIDTH+x] = b[y*WIDTH+bx];
        else if (ax >= 0 && ax < WIDTH) out[y*WIDTH+x] = a[y*WIDTH+ax];
      }
      break;
    }
    case 6: {  // checkerboard (tile 4)
      ::memmove(out, a, sizeof(CRGB) * NUM_LEDS);
      for (int y = 0; y < HEIGHT; y++) for (int x = 0; x < WIDTH; x++) {
        float thr = ((x/4 + y/4) % 2 == 0) ? tt*2.0f : tt*2.0f - 1.0f;
        if (thr >= 1.0f) out[y*WIDTH+x] = b[y*WIDTH+x];
      }
      break;
    }
    case 7: {  // diagonal
      ::memmove(out, a, sizeof(CRGB) * NUM_LEDS);
      for (int y = 0; y < HEIGHT; y++) for (int x = 0; x < WIDTH; x++) {
        float n = ((float)x/WIDTH + (float)y/HEIGHT) * 0.5f;
        if (n < tt) out[y*WIDTH+x] = b[y*WIDTH+x];
      }
      break;
    }
    case 8: {  // fadeblack
      float al = tt < 0.5f ? 1.0f - tt*2.0f : (tt - 0.5f)*2.0f;
      for (int i = 0; i < NUM_LEDS; i++) { CRGB s = tt < 0.5f ? a[i] : b[i];
        out[i] = CRGB((uint8_t)(s.r*al), (uint8_t)(s.g*al), (uint8_t)(s.b*al)); }
      break;
    }
    case 9: {  // fadewhite
      float al = tt < 0.5f ? 1.0f - tt*2.0f : (tt - 0.5f)*2.0f, w = (1.0f - al)*255.0f;
      for (int i = 0; i < NUM_LEDS; i++) { CRGB s = tt < 0.5f ? a[i] : b[i];
        out[i] = CRGB((uint8_t)(s.r*al+w), (uint8_t)(s.g*al+w), (uint8_t)(s.b*al+w)); }
      break;
    }
    case 10: {  // blinds (4, horizontal)
      ::memmove(out, a, sizeof(CRGB) * NUM_LEDS);
      int slat = max(1, HEIGHT / 4);
      for (int y = 0; y < HEIGHT; y++) for (int x = 0; x < WIDTH; x++)
        if ((float)(y % slat) / slat < tt) out[y*WIDTH+x] = b[y*WIDTH+x];
      break;
    }
    case 11: {  // ripple
      ::memmove(out, a, sizeof(CRGB) * NUM_LEDS);
      float cx = WIDTH*0.5f, cy = HEIGHT*0.5f, maxR = sqrtf(cx*cx+cy*cy), e = 0.08f;
      for (int y = 0; y < HEIGHT; y++) for (int x = 0; x < WIDTH; x++) {
        float dx = x-cx, dy = y-cy, n = sqrtf(dx*dx+dy*dy) / maxR;
        int idx = y*WIDTH+x;
        if (n < tt - e) out[idx] = b[idx];
        else if (n < tt) { float bl = (tt - n) / e; out[idx] = blend(a[idx], b[idx], (uint8_t)(bl*255)); }
      }
      break;
    }
    case 12: {  // spiral (2 turns)
      ::memmove(out, a, sizeof(CRGB) * NUM_LEDS);
      float cx = WIDTH*0.5f, cy = HEIGHT*0.5f, maxR = sqrtf(cx*cx+cy*cy), k = 1.0f + 1.0f/2.0f;
      for (int y = 0; y < HEIGHT; y++) for (int x = 0; x < WIDTH; x++) {
        float dx = x-cx, dy = y-cy, r = sqrtf(dx*dx+dy*dy) / maxR;
        float na = (atan2f(dy, dx) + 3.14159265f) / 6.2831853f;
        if ((r + na/2.0f) / k < tt) out[y*WIDTH+x] = b[y*WIDTH+x];
      }
      break;
    }
    case 13: {  // curtain (horizontal)
      ::memmove(out, a, sizeof(CRGB) * NUM_LEDS);
      for (int y = 0; y < HEIGHT; y++) for (int x = 0; x < WIDTH; x++)
        if (fabsf(2.0f*y/HEIGHT - 1.0f) < tt) out[y*WIDTH+x] = b[y*WIDTH+x];
      break;
    }
    case 14: {  // scanlines
      ::memmove(out, a, sizeof(CRGB) * NUM_LEDS);
      for (int y = 0; y < HEIGHT; y++) for (int x = 0; x < WIDTH; x++) {
        float thr = (y % 2 == 0) ? ((float)y/HEIGHT)*0.5f : 0.5f + ((float)(y-1)/HEIGHT)*0.5f;
        if (tt > thr) out[y*WIDTH+x] = b[y*WIDTH+x];
      }
      break;
    }
    case 15: {  // zoom
      ::memmove(out, a, sizeof(CRGB) * NUM_LEDS);
      float cx = WIDTH*0.5f, cy = HEIGHT*0.5f, sc = max(0.01f, tt);
      for (int y = 0; y < HEIGHT; y++) for (int x = 0; x < WIDTH; x++) {
        int bx = (int)floorf((x-cx)/sc + cx + 0.5f), by = (int)floorf((y-cy)/sc + cy + 0.5f), idx = y*WIDTH+x;
        if (bx >= 0 && bx < WIDTH && by >= 0 && by < HEIGHT)
          out[idx] = blend(out[idx], b[by*WIDTH+bx], (uint8_t)(tt*255));
        else out[idx].nscale8((uint8_t)((1.0f-tt)*255));
      }
      break;
    }
    case 16: {  // dolly — B arrives from a vanishing point while A recedes
      float cx = WIDTH*0.5f, cy = HEIGHT*0.5f;
      float cover = tt*tt; if (cover < 1e-4f) cover = 1e-4f;
      float za = powf(1.12f, tt), zb = 1.0f / cover;
      float sa = _depthShade(za), sb = _depthShade(zb);
      for (int y = 0; y < HEIGHT; y++) for (int x = 0; x < WIDTH; x++) {
        float ox = x + 0.5f - cx, oy = y + 0.5f - cy;
        float fbx = ox*zb + cx - 0.5f, fby = oy*zb + cy - 0.5f;
        if (tt > 0.0f && fbx >= -0.5f && fbx < WIDTH - 0.5f && fby >= -0.5f && fby < HEIGHT - 0.5f) {
          out[y*WIDTH+x] = _sampleShaded(b, fbx, fby, sb);
          continue;
        }
        out[y*WIDTH+x] = _sampleShaded(a, ox*za + cx - 0.5f, oy*za + cy - 0.5f, sa);
      }
      break;
    }
    case 17: {  // card flip — A on the front face, B on the back, about the vertical axis
      float cx = WIDTH*0.5f, cy = HEIGHT*0.5f;
      float th = tt * 3.14159265f, ct = cosf(th), sn = sinf(th);
      bool back = tt >= 0.5f;
      const CRGB* src = back ? b : a;
      for (int y = 0; y < HEIGHT; y++) for (int x = 0; x < WIDTH; x++) {
        int o = y*WIDTH+x;
        out[o] = CRGB::Black;
        float sx = (x + 0.5f - cx)/cx, sy = (y + 0.5f - cy)/cy;
        float den = 3.0f*ct - sx*sn;
        if (fabsf(den) < 1e-4f) continue;
        float u = sx*3.0f/den;
        if (u < -1.0f || u > 1.0f) continue;
        float z = 3.0f + u*sn;
        if (z < 0.05f) continue;
        float w = sy*z/3.0f;
        if (w < -1.0f || w > 1.0f) continue;
        out[o] = _sampleUnitShaded(src, back ? -u : u, w, _depthShade(z/3.0f));
      }
      break;
    }
    case 18: {  // cube rotate — A on the front face, B on the side turning into view
      float cx = WIDTH*0.5f, cy = HEIGHT*0.5f;
      float th = tt * 1.57079633f, ct = cosf(th), sn = sinf(th);
      float cd = 3.0f, cf = 2.0f;
      for (int y = 0; y < HEIGHT; y++) for (int x = 0; x < WIDTH; x++) {
        int o = y*WIDTH+x;
        out[o] = CRGB::Black;
        float sx = (x + 0.5f - cx)/cx, sy = (y + 0.5f - cy)/cy;
        int face = -1; float fu = 0.0f, fv = 0.0f, fz = 0.0f;
        float dA = cf*ct + sx*sn;
        if (fabsf(dA) >= 1e-4f) {
          float u = (sx*(cd - ct) + cf*sn)/dA;
          float z = cd - u*sn - ct;
          float v = sy*z/cf;
          if (u >= -1.0f && u <= 1.0f && v >= -1.0f && v <= 1.0f && z > 0.05f) { face = 0; fu = u; fv = v; fz = z; }
        }
        float dB = cf*sn - sx*ct;
        if (fabsf(dB) >= 1e-4f) {
          float u = (sx*(cd - sn) - cf*ct)/dB;
          float z = cd - sn + u*ct;
          float v = sy*z/cf;
          if (u >= -1.0f && u <= 1.0f && v >= -1.0f && v <= 1.0f && z > 0.05f && (face < 0 || z < fz)) { face = 1; fu = u; fv = v; fz = z; }
        }
        if (face < 0) continue;
        out[o] = _sampleUnitShaded(face == 0 ? a : b, fu, fv, _depthShade(fz/cf));
      }
      break;
    }
    case 19: {  // door swing — two panels of A open toward the viewer, uncovering B
      float cx = WIDTH*0.5f, cy = HEIGHT*0.5f;
      float ph = tt * 1.57079633f, ct = cosf(ph), sn = sinf(ph);
      float dd = 3.0f, df = 3.0f;
      float panel = _facingShade(ct), backLit = 0.5f + 0.5f * sn;
      for (int y = 0; y < HEIGHT; y++) for (int x = 0; x < WIDTH; x++) {
        int o = y*WIDTH+x;
        float sx = (x + 0.5f - cx)/cx, sy = (y + 0.5f - cy)/cy;
        bool drawn = false;
        float dL = df*ct + sx*sn;
        if (fabsf(dL) >= 1e-4f) {
          float s = (sx*dd + df)/dL;
          if (s >= 0.0f && s <= 1.0f) {
            float z = dd - s*sn, v = sy*z/df;
            if (v >= -1.0f && v <= 1.0f && z > 0.05f) { out[o] = _sampleUnitShaded(a, s - 1.0f, v, panel); drawn = true; }
          }
        }
        if (!drawn) {
          float dR = sx*sn - df*ct;
          if (fabsf(dR) >= 1e-4f) {
            float s = (sx*dd - df)/dR;
            if (s >= 0.0f && s <= 1.0f) {
              float z = dd - s*sn, v = sy*z/df;
              if (v >= -1.0f && v <= 1.0f && z > 0.05f) { out[o] = _sampleUnitShaded(a, 1.0f - s, v, panel); drawn = true; }
            }
          }
        }
        if (!drawn) out[o] = _shadePixel(b[o], backLit);
      }
      break;
    }
    case 20: {  // slab tilt — A tips away about its bottom edge as B slides down over it
      float cx = WIDTH*0.5f, cy = HEIGHT*0.5f;
      float ph = tt * 1.4f, ct = cosf(ph), sn = sinf(ph);
      float td = 3.0f, tf = 3.0f;
      float zb = td + 0.8f * (1.0f - tt), slide = -2.6f * (1.0f - tt);
      float sb = _depthShade(zb/tf);
      for (int y = 0; y < HEIGHT; y++) for (int x = 0; x < WIDTH; x++) {
        int o = y*WIDTH+x;
        out[o] = CRGB::Black;
        float sx = (x + 0.5f - cx)/cx, sy = (y + 0.5f - cy)/cy;
        float bu = sx*zb/tf, bv = sy*zb/tf - slide;
        if (bu >= -1.0f && bu <= 1.0f && bv >= -1.0f && bv <= 1.0f) {
          out[o] = _sampleUnitShaded(b, bu, bv, sb);
          continue;
        }
        float den = tf*ct + sy*sn;
        if (fabsf(den) < 1e-4f) continue;
        float s = (tf - sy*td)/den;
        if (s < 0.0f || s > 2.0f) continue;
        float z = td + s*sn;
        if (z < 0.05f) continue;
        float u = sx*z/tf;
        if (u < -1.0f || u > 1.0f) continue;
        out[o] = _sampleUnitShaded(a, u, 1.0f - s, _depthShade(z/tf));
      }
      break;
    }
    case 21: {  // cube roll — the cube turned about its horizontal axis, B rising from below
      float cx = WIDTH*0.5f, cy = HEIGHT*0.5f;
      float th = tt * 1.57079633f, ct = cosf(th), sn = sinf(th);
      float cd = 3.0f, cf = 2.0f;
      for (int y = 0; y < HEIGHT; y++) for (int x = 0; x < WIDTH; x++) {
        int o = y*WIDTH+x;
        out[o] = CRGB::Black;
        float sx = (x + 0.5f - cx)/cx, sy = (y + 0.5f - cy)/cy;
        int face = -1; float fu = 0.0f, fv = 0.0f, fz = 0.0f;
        float dA = cf*ct + sy*sn;
        if (fabsf(dA) >= 1e-4f) {
          float v = (sy*(cd - ct) + cf*sn)/dA;
          float z = cd - v*sn - ct;
          float u = sx*z/cf;
          if (u >= -1.0f && u <= 1.0f && v >= -1.0f && v <= 1.0f && z > 0.05f) { face = 0; fu = u; fv = v; fz = z; }
        }
        float dB = cf*sn - sy*ct;
        if (fabsf(dB) >= 1e-4f) {
          float v = (sy*(cd - sn) - cf*ct)/dB;
          float z = cd - sn + v*ct;
          float u = sx*z/cf;
          if (u >= -1.0f && u <= 1.0f && v >= -1.0f && v <= 1.0f && z > 0.05f && (face < 0 || z < fz)) { face = 1; fu = u; fv = v; fz = z; }
        }
        if (face < 0) continue;
        out[o] = _sampleUnitShaded(face == 0 ? a : b, fu, fv, _depthShade(fz/cf));
      }
      break;
    }
${leafArmCpp(22, 'split flap — the top half of A falls and lands as the bottom half of B', true)}
${leafArmCpp(23, 'page turn — the right half of A turns over and lands as the left half of B', false)}
    case 24: {  // tile flip — square tiles flip like cards in a wave from the top left
      int size = max(4, min(WIDTH, HEIGHT) / 4);
      int last = max(1, (WIDTH - 1)/size + (HEIGHT - 1)/size);
      for (int y = 0; y < HEIGHT; y++) for (int x = 0; x < WIDTH; x++) {
        int o = y*WIDTH+x, tx = x/size, ty = y/size;
        float local = tt*3.0f - 2.0f*(tx + ty)/last;
        local = local < 0.0f ? 0.0f : local > 1.0f ? 1.0f : local;
        float ct = fabsf(cosf(local * 3.14159265f));
        float half = min(size, WIDTH - tx*size) * 0.5f, mid = tx*size + half;
        float u = (x + 0.5f - mid)/(ct < 1e-4f ? 1e-4f : ct);
        if (u < -half || u > half) { out[o] = CRGB::Black; continue; }
        out[o] = _sampleShaded(local >= 0.5f ? b : a, mid + u - 0.5f, y, _facingShade(ct));
      }
      break;
    }
    case 25: {  // spin away — A spins off to a vanishing point, uncovering B
      float cx = WIDTH*0.5f, cy = HEIGHT*0.5f;
      float away = 1.0f - tt*tt, z = 1.0f/(away < 1e-4f ? 1e-4f : away);
      float ct = cosf(tt * 3.14159265f)*z, sn = sinf(tt * 3.14159265f)*z;
      float sa = _depthShade(z), sb = 0.5f + 0.5f*tt;
      for (int y = 0; y < HEIGHT; y++) for (int x = 0; x < WIDTH; x++) {
        float ox = x + 0.5f - cx, oy = y + 0.5f - cy;
        float fx = ox*ct + oy*sn + cx - 0.5f, fy = oy*ct - ox*sn + cy - 0.5f;
        bool onA = tt < 1.0f && fx >= -0.5f && fx < WIDTH - 0.5f && fy >= -0.5f && fy < HEIGHT - 0.5f;
        out[y*WIDTH+x] = onA ? _sampleShaded(a, fx, fy, sa) : _sampleShaded(b, x, y, sb);
      }
      break;
    }
    default: {  // crossfade (0)
      ::memmove(out, a, sizeof(CRGB) * NUM_LEDS);
      nblend(out, b, NUM_LEDS, (uint8_t)(tt * 255));
      break;
    }
  }
}
`

/**
 * Hash → [0,1) (GLSL fract(sin(...))), mirroring prnd() in showPreview.ts so
 * the device spawns the same particle sparks as the browser preview. Only the
 * particle overlay calls it.
 */
export const PARTICLE_HASH_CPP = `float prnd(float n) { float s = sinf(n * 12.9898f) * 43758.5453f; return s - floorf(s); }
`

/**
 * The file-scope blocks `compositeTransition` needs for these styles, in
 * emission order: the frame sampler and the 3D support, or nothing when no 3D
 * style is reachable. Returned as blocks rather than folded into the
 * dispatcher so a caller dedupes them against a pattern that brings the same
 * sampler (Frame Warp, Symmetry) and emits each once.
 */
export function transitionSupportCpp(styleIds: readonly number[]): string[] {
  return styleIds.some((id) => TRANSITION_3D_STYLE_IDS.includes(id))
    ? [FRAME_SAMPLE_HELPER_CPP, TRANSITION_3D_HELPERS_CPP]
    : []
}

/**
 * The dispatcher narrowed to the style ids a sketch can reach.
 *
 * `type` is a runtime value, so the compiler cannot drop the arms a sketch
 * never reaches, but every engine knows its reachable set at generation time:
 * the wired TransitionPool pool, or crossfade alone. The crossfade arm is
 * `default:` and is dropped with the rest when crossfade is not reachable.
 * A single reachable style needs no dispatch, so its arm is the whole body.
 * Emit `transitionSupportCpp(styleIds)` above it.
 */
export function transitionHelperCpp(styleIds: readonly number[]): string {
  const keep = new Set(styleIds)
  const out: string[] = []
  let depth: number | null = null
  for (const line of COMPOSITE_TRANSITION_CPP.split('\n')) {
    if (depth === null) {
      const start = /^ {4}(?:case (\d+)|default): \{/.exec(line)
      if (start && !keep.has(start[1] === undefined ? 0 : Number(start[1]))) { depth = 1; continue }
      out.push(line)
      continue
    }
    for (const ch of line) {
      if (ch === '{') depth++
      else if (ch === '}') depth--
    }
    if (depth <= 0) depth = null
  }
  const dispatcher = out.join('\n')
  return keep.size === 1 ? specializeSwitch(dispatcher, 'type', styleIds[0]) : dispatcher
}

/**
 * One style's arm as a free-standing block over named buffers, for the normal
 * sketch's Transition node, which writes its own buffer rather than calling the
 * dispatcher. The arm must read A and B only through the samplers, which answer
 * black for an unwired (`nullptr`) side.
 */
export function transitionArmCpp(styleId: number, out: string, a: string, b: string, tt: string): string[] {
  const lines = COMPOSITE_TRANSITION_CPP.split('\n')
  const start = lines.findIndex((line) => line.startsWith(`    case ${styleId}: {`))
  const end = lines.indexOf('      break;', start)
  if (start < 0 || end < 0) throw new Error(`No transition style ${styleId}`)
  return [
    `  {${lines[start].slice(lines[start].indexOf('{') + 1)}`,
    `    CRGB* out = ${out}; const CRGB* a = ${a}; const CRGB* b = ${b}; float tt = ${tt};`,
    ...lines.slice(start + 1, end).map((line) => line.slice(2)),
    '  }',
  ]
}

// One arm per PARTICLE_STYLES entry, mirroring renderParticleBurst in
// src/nodes/show/evaluate.ts; keep the two in sync. Both firmware overlays use it:
// `particleOverlay` below and the SD player's inline block. It sets x, y and bri
// from burstStart, ageSec, f, cx, cy, maxR, i and r1-r4.
export const PARTICLE_STYLE_SWITCH_CPP = `    switch (burstStyle) {
      case 1:  // rain
        x = r1 * WIDTH + (r4 - 0.5f) * 2.0f * ageSec;
        y = r2 * HEIGHT * 0.5f + (4.0f + r3 * 6.0f) * ageSec;
        break;
      case 2: {  // explode
        float a = r1 * 6.2831853f, sp = 2.0f + r2 * 6.0f;
        x = cx + cosf(a) * sp * ageSec; y = cy + sinf(a) * sp * ageSec;
        break;
      }
      case 3: {  // fireworks
        float a = r1 * 6.2831853f, sp = 3.0f + r2 * 5.0f;
        x = cx + (r3 - 0.5f) * WIDTH * 0.3f + cosf(a) * sp * ageSec;
        y = cy + sinf(a) * sp * ageSec + 4.0f * ageSec * ageSec;
        bri = (1.0f - f) * (1.0f - f);
        break;
      }
      case 4: {  // swirl
        float a = r1 * 6.2831853f + 6.0f * ageSec, rad = (0.15f + f * 0.85f) * maxR;
        x = cx + cosf(a) * rad; y = cy + sinf(a) * rad;
        break;
      }
      case 5:  // twinkle
        x = r1 * WIDTH; y = r2 * HEIGHT;
        bri = max(0.0f, 1.0f - fabsf(f - r3) * 3.0f);
        break;
      case 6: {  // ring
        float a = r1 * 6.2831853f, rad = f * maxR;
        x = cx + cosf(a) * rad; y = cy + sinf(a) * rad;
        bri = (1.0f - f) * 1.25f;
        break;
      }
      case 7:  // fountain
        x = cx + (r1 - 0.5f) * 10.0f * ageSec;
        y = HEIGHT - 1 - (3.0f + r2 * 6.0f) * ageSec + 5.0f * ageSec * ageSec;
        break;
      case 8: {  // helix
        float a = (i % 2) * 3.14159265f + r1 * 0.7f + ageSec * 9.0f;
        x = cx + cosf(a) * maxR * 0.55f;
        y = HEIGHT - 1 - f * (HEIGHT + 2) + (r2 - 0.5f) * 2.0f;
        break;
      }
      case 9:  // meteor
        x = -2.0f + f * (WIDTH + 6) - r1 * 5.0f;
        y = r2 * HEIGHT + x * 0.35f + (r3 - 0.5f) * 2.0f;
        bri = (1.0f - r1 * 0.7f) * (1.0f - f * 0.5f);
        break;
      case 10:  // confetti
        x = r1 * WIDTH + sinf(ageSec * 7.0f + r3 * 6.2831853f) * 1.5f;
        y = fmodf(r2 * HEIGHT + ageSec * (2.0f + r4 * 4.0f), (float)HEIGHT);
        bri = (1.0f - f) * (0.55f + 0.45f * powf(sinf(ageSec * 12.0f + r3 * 6.2831853f), 2.0f));
        break;
      case 11:  // sparkle — fast twinkle drizzling slowly down
        x = r1 * WIDTH + (r4 - 0.5f);
        y = r2 * HEIGHT * 0.3f + ageSec * (2.0f + r3 * 3.0f);
        bri = max(0.0f, sinf(ageSec * (30.0f + r3 * 30.0f) + r4 * 6.2831853f)) * (1.0f - f);
        break;
      case 12: {  // comet — one shared Lissajous head with a fading trail of sparks
        float trailT = ageSec - (i / (float)PARTICLE_COUNT) * 0.4f;
        float tt = max(0.0f, trailT);
        x = WIDTH * 0.5f + 0.42f * (WIDTH - 1) * sinf(tt * 8.0f);
        y = HEIGHT * 0.5f + 0.42f * (HEIGHT - 1) * sinf(tt * 5.5f + 1.3f);
        bri = trailT < 0.0f ? 0.0f : (1.0f - f) * (1.0f - i / (float)PARTICLE_COUNT);
        break;
      }
      case 13:  // snow — slow fall with a gentle horizontal sway
        x = r1 * WIDTH + sinf(ageSec * 1.5f + r4 * 6.2831853f) * 1.3f;
        y = r2 * HEIGHT * 0.5f + ageSec * (1.2f + r3 * 1.3f);
        bri = (1.0f - f) * (0.6f + 0.4f * r4);
        break;
      case 14:  // gravity — drops from the top, accelerating as they fall
        x = r1 * WIDTH + (r4 - 0.5f);
        y = r2 * HEIGHT * 0.35f + 5.5f * ageSec * ageSec;
        break;
      case 15: {  // bubbles — buoyant rise with a wobble, popping partway up
        x = r1 * WIDTH + sinf(ageSec * 3.0f + r4 * 6.2831853f);
        y = (HEIGHT - 1) - ageSec * (2.0f + r2 * 2.0f);
        float popT = 0.3f + r3 * 0.5f;
        bri = f < popT ? 1.0f - f : 0.0f;
        break;
      }
      case 16: {  // vortex — spirals inward toward the centre, spinning faster as it collapses
        float a = r1 * 6.2831853f + (2.0f + f * 10.0f) * ageSec, rad = (1.0f - f * 0.85f) * maxR;
        x = cx + cosf(a) * rad; y = cy + sinf(a) * rad;
        break;
      }
      case 17: {  // galaxy — two curved arms turning as they open out
        float a = (i % 2) * 3.14159265f + i * 0.16f + ageSec * 5.0f;
        float rad = (0.3f + f * 0.7f) * maxR * (i + 1) / PARTICLE_COUNT;
        x = cx - 0.5f + cosf(a) * rad; y = cy - 0.5f + sinf(a) * rad;
        bri = (1.0f - f) * (1.0f - 0.5f * i / PARTICLE_COUNT);
        break;
      }
      case 18: {  // starburst — eight even rays, each a lead spark and a follower
        float a = (i % 8) * 0.78539816f, rad = f * maxR * (i < 8 ? 1.0f : 0.6f);
        x = cx - 0.5f + cosf(a) * rad; y = cy - 0.5f + sinf(a) * rad;
        bri = (1.0f - f) * 1.25f;
        break;
      }
      case 19:  // wave — a line across the full width, rolling sideways
        x = (i + 0.5f) / PARTICLE_COUNT * WIDTH - 0.5f;
        y = cy - 0.5f + sinf(i * 0.6f - ageSec * 10.0f) * HEIGHT * 0.35f;
        break;
      case 20: {  // heart — an outline that swells once and settles
        float a = (i + 0.5f) / PARTICLE_COUNT * 6.2831853f, s = sinf(a);
        float k = (0.55f + 0.45f * sinf(f * 3.14159265f)) * maxR / 17.0f;
        x = cx - 0.5f + 16.0f * s * s * s * k;
        y = cy - 0.5f - (13.0f * cosf(a) - 5.0f * cosf(2.0f * a) - 2.0f * cosf(3.0f * a) - cosf(4.0f * a) + 2.5f) * k;
        break;
      }
      case 21: {  // atom — three tilted orbits, each with one electron and its tail
        int lag = i / 3;
        float tilt = (i % 3) * 1.04719755f, a = (i % 3) * 2.0943951f + ageSec * 11.0f - lag * 0.25f;
        float ox = cosf(a) * maxR * 0.95f, oy = sinf(a) * maxR * 0.35f;
        x = cx - 0.5f + ox * cosf(tilt) - oy * sinf(tilt);
        y = cy - 0.5f + ox * sinf(tilt) + oy * cosf(tilt);
        bri = (1.0f - f) * (1.0f - lag * 0.15f);
        break;
      }
      case 22: {  // bounce — balls dropping to the floor and bouncing lower each time
        float lift = fabsf(cosf(f * 7.85f + r2 * 0.8f)) * (1.0f - 0.7f * f) * (0.6f + 0.4f * r3);
        x = r1 * (WIDTH - 1);
        y = (HEIGHT - 1) * (1.0f - lift);
        break;
      }
      case 23: {  // lightning — one jagged bolt, top to bottom, that strikes twice
        float strike = prnd(burstStart * 0.001f + 9.0f);
        x = (0.25f + 0.5f * strike) * (WIDTH - 1) + (r1 - 0.5f) * WIDTH * 0.3f;
        y = (i + 0.5f) / PARTICLE_COUNT * HEIGHT - 0.5f;
        bri = f < 0.2f ? 1.0f - f * 3.0f : (f < 0.3f ? 0.0f : 1.0f - f);
        break;
      }
      case 24: {  // cannons — arcs fired inward from both bottom corners
        float reach = (0.3f + 0.5f * r1) * WIDTH * f;
        x = i % 2 ? WIDTH - 1 - reach : reach;
        y = HEIGHT - 1 - (2.0f + 0.8f * r2) * HEIGHT * f + 2.2f * HEIGHT * f * f;
        break;
      }
      default:  // rise
        x = r1 * WIDTH + (r3 - 0.5f) * 8.0f * ageSec;
        y = r2 * HEIGHT + (-(1.0f + r4 * 3.0f)) * ageSec + 3.0f * ageSec * ageSec;
        break;
    }
`

// Beat-triggered particle overlay as a self-contained function that adds sparks
// onto the global `leds`. Requires WIDTH/HEIGHT #defines, the `leds` buffer, and
// PARTICLE_HASH_CPP.
export const PARTICLE_OVERLAY_CPP = `#define PARTICLE_LIFE_MS   600
#define PARTICLE_COUNT     16
void particleOverlay(uint32_t burstStart, uint8_t burstStyle, uint8_t burstR, uint8_t burstG, uint8_t burstB, float burstIntensity, uint32_t posMs) {
  if (!(burstIntensity > 0.01f && (float)(posMs - burstStart) < PARTICLE_LIFE_MS)) return;
  float ageSec = (posMs - burstStart) / 1000.0f;
  float f = (float)(posMs - burstStart) / PARTICLE_LIFE_MS;
  CRGB base = CRGB(burstR, burstG, burstB);
  float cx = WIDTH * 0.5f, cy = HEIGHT * 0.5f, maxR = min(WIDTH, HEIGHT) * 0.5f;
  for (int i = 0; i < PARTICLE_COUNT; i++) {
    float bp = burstStart * 0.001f + i * 7.13f;
    float r1 = prnd(bp + 1.0f), r2 = prnd(bp + 2.0f), r3 = prnd(bp + 3.0f), r4 = prnd(bp + 4.0f);
    float x, y, bri = 1.0f - f;
${PARTICLE_STYLE_SWITCH_CPP}    int xi = (int)lroundf(x), yi = (int)lroundf(y);
    if (xi < 0 || xi >= WIDTH || yi < 0 || yi >= HEIGHT) continue;
    CRGB s = base;
    s.nscale8((uint8_t)(constrain(burstIntensity * bri, 0.0f, 1.0f) * 255.0f));
    leds[yi * WIDTH + xi] += s;
  }
}
`
