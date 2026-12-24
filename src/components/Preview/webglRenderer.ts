import type { Frame } from '../../state/graphEvaluator'
import { PREVIEW_STYLE_CODE, isDiffusedStyle, type PreviewStyle } from './previewStyles'
import { ledDisplayValue } from '../../state/output/ledDisplay'

// ── Shaders ───────────────────────────────────────────────────────────────────

const VERT = `
  attribute vec2 a_pos;
  void main() { gl_Position = vec4(a_pos, 0.0, 1.0); }
`

// Per-LED glow: each LED is a soft disc; nearby LEDs bleed light into each other.
const FRAG = `
  precision mediump float;
  uniform sampler2D u_frame;
  uniform vec2  u_grid;
  uniform float u_pixel;
  uniform vec2  u_res;
  uniform float u_style;

  // Light spilled by neighbouring LEDs adds up, so a broad bright area would
  // fill the gaps between LEDs to white. Up to the knee, which a lone LED at
  // full white stays under, spill is untouched. Above it, spill eases toward a
  // ceiling set by the area's own brightness, so light and shade still show,
  // and it keeps its hue.
  const float SPILL_KNEE = 0.32;
  const float SPILL_ROOM = 0.4;
  float peakOf(vec3 c) { return max(c.r, max(c.g, c.b)); }
  vec3 limitSpill(vec3 spill, float areaPeak) {
    float peak = peakOf(spill);
    if (peak <= SPILL_KNEE) return spill;
    float room = max(SPILL_ROOM * areaPeak * areaPeak, 0.001);
    return spill * ((SPILL_KNEE + room * (1.0 - exp((SPILL_KNEE - peak) / room))) / peak);
  }

  void main() {
    // Flip Y so row 0 = top, matching JS frame layout
    vec2 pos  = vec2(gl_FragCoord.x, u_res.y - gl_FragCoord.y);
    vec2 baseUv = pos / u_res;
    vec2 cell = pos / u_pixel;
    vec2 ci   = floor(cell);
    vec2 cf   = fract(cell) - 0.5;  // -0.5..0.5, origin at LED centre

    // Off-grid → dark surround
    if (ci.x < 0.0 || ci.y < 0.0 || ci.x >= u_grid.x || ci.y >= u_grid.y) {
      gl_FragColor = vec4(0.04, 0.05, 0.07, 1.0);
      return;
    }

    // Sample own LED
    vec2 uv  = (ci + 0.5) / u_grid;
    vec3 led = texture2D(u_frame, uv).rgb;
    float ledLum = dot(led, vec3(0.299, 0.587, 0.114));

    // Circular LED package. The standard view deliberately leaves plenty of
    // black substrate between emitters, like a photographed matrix panel.
    float r       = length(cf);
    float emitter = smoothstep(0.29, 0.12, r);
    float hotCore = smoothstep(0.115, 0.015, r);
    float halo    = smoothstep(0.62, 0.18, r) * (1.0 - emitter * 0.72);

    vec3 col;
    if (u_style > 0.5) {
      vec3 nearField = vec3(0.0);
      vec3 farField = vec3(0.0);
      float nearWeight = 0.0;
      float farWeight = 0.0;
      for (int dy = -6; dy <= 6; dy++) {
        for (int dx = -6; dx <= 6; dx++) {
          vec2 step = vec2(float(dx), float(dy));
          float d2 = dot(step, step);
          vec2 uvFar  = clamp(baseUv + step / u_grid * 1.05, vec2(0.0), vec2(1.0));
          float wFar  = exp(-d2 * 0.065);
          farField  += texture2D(u_frame, uvFar).rgb * wFar;
          farWeight += wFar;
          // The near kernel exp(-0.22·d²) is < 1.2% beyond d² = 20, so skip
          // those taps — the condition depends only on the loop constants, so
          // every fragment in a warp takes the same branch.
          if (d2 <= 20.0) {
            vec2 uvNear = clamp(baseUv + step / u_grid * 0.42, vec2(0.0), vec2(1.0));
            float wNear = exp(-d2 * 0.22);
            nearField += texture2D(u_frame, uvNear).rgb * wNear;
            nearWeight += wNear;
          }
        }
      }
      nearField /= max(nearWeight, 0.0001);
      farField /= max(farWeight, 0.0001);

      // The diffused styles only add a faint glow term on top of the far/near
      // fields, so approximate the standard path's neighbourhood sum from the
      // near field (self term + normalised neighbourhood × the kernel mass)
      // instead of paying its full sampling loop again.
      float nearLum = dot(nearField, vec3(0.299, 0.587, 0.114));
      vec3 glow = led * 1.18 + nearField * 8.6 * (0.22 + nearLum * 0.96);

      vec3 hazeField = mix(farField, nearField, 0.38);
      float haze = clamp(dot(hazeField, vec3(0.24, 0.48, 0.18)) * 1.8, 0.0, 1.0);
      vec3 luma = vec3(dot(hazeField, vec3(0.299, 0.587, 0.114)));
      vec3 saturatedField = hazeField + (hazeField - luma) * 0.62;
      vec3 edgeField = max(nearField * 1.45 - farField * 0.92, vec3(0.0));
      vec3 edgeLuma = vec3(dot(edgeField, vec3(0.299, 0.587, 0.114)));
      vec3 edgeNeon = edgeField + (edgeField - edgeLuma) * 1.2;
      float edgeGlow = clamp(dot(edgeNeon, vec3(0.25, 0.5, 0.25)) * 2.4, 0.0, 1.0);
      vec3 cyberTint = vec3(hazeField.r * 1.14, hazeField.g * 1.02, hazeField.b * 1.22);
      vec3 milk = vec3(0.16, 0.1, 0.22) * haze * 0.14;

      if (u_style < 1.5) {
        col = vec3(0.024, 0.02, 0.044)
            + vec3(0.08, 0.08, 0.12) * haze * 0.1
            + farField * 0.68
            + hazeField * 0.72
            + glow * 0.022
            + led * (0.004 + ledLum * 0.008);
        col = mix(col, vec3(dot(col, vec3(0.25, 0.5, 0.25))), 0.08);
        col *= 0.98;
      } else if (u_style < 2.5) {
        col = vec3(0.032, 0.024, 0.06)
            + vec3(0.14, 0.12, 0.2) * haze * 0.2
            + farField * 0.82
            + hazeField * 0.58
            + glow * 0.018
            + led * (0.003 + ledLum * 0.006);
        col = mix(col, vec3(dot(col, vec3(0.25, 0.5, 0.25))), 0.11);
        col *= 1.02;
      } else if (u_style < 3.5) {
        col = vec3(0.034, 0.02, 0.072)
            + milk
            + farField * 0.26
            + saturatedField * 0.42
            + cyberTint * 0.34
            + edgeNeon * 0.68
            + glow * 0.05
            + led * (0.014 + ledLum * 0.022);
        col = mix(col, vec3(dot(col, vec3(0.25, 0.5, 0.25))), 0.02);
        col *= 1.14;
      } else if (u_style < 4.5) {
        col = vec3(0.03, 0.015, 0.058)
            + milk
            + farField * 0.22
            + saturatedField * 0.3
            + cyberTint * 0.18
            + edgeNeon * 1.08
            + vec3(0.1, 0.03, 0.16) * edgeGlow * 0.26
            + glow * 0.035
            + led * (0.014 + ledLum * 0.02);
        col = mix(col, vec3(dot(col, vec3(0.25, 0.5, 0.25))), 0.01);
        col *= 1.18;
      } else {
        float scan = 0.92 + 0.08 * sin(pos.y * 1.4);
        col = vec3(0.028, 0.018, 0.058)
            + vec3(0.08, 0.06, 0.12) * haze * 0.1
            + farField * 0.24
            + saturatedField * 0.34
            + edgeNeon * 0.72
            + glow * 0.06
            + led * (0.015 + ledLum * 0.022);
        col *= scan * 1.08;
      }
    } else {
      // Glow: 7×7 neighbourhood contribution, wider falloff so light bleeds
      // further between LEDs (matches a real diffused matrix's bloom). The
      // kernel exp(-0.32·d²) is under 0.6% at d ≥ 4, so a ±3 window is
      // visually identical to the former ±4 at 60% of the taps.
      vec3 glow = vec3(0.0);
      vec3 closeGlow = vec3(0.0);
      vec3 area = vec3(0.0);
      float areaWeight = 0.0;
      for (int dy = -3; dy <= 3; dy++) {
        for (int dx = -3; dx <= 3; dx++) {
          vec2 ni = ci + vec2(float(dx), float(dy));
          if (ni.x < 0.0 || ni.y < 0.0 || ni.x >= u_grid.x || ni.y >= u_grid.y) continue;
          vec3  nc  = texture2D(u_frame, (ni + 0.5) / u_grid).rgb;
          float nb  = dot(nc, vec3(0.299, 0.587, 0.114));
          vec2  dlt = cell - (ni + 0.5);
          float d2  = dot(dlt, dlt);
          float wClose = exp(-d2 * 1.18);
          area += nc * wClose;
          areaWeight += wClose;
          if (nb < 0.015) continue;
          float energy = 0.22 + nb * 0.96;
          glow += nc * energy * exp(-d2 * 0.32);
          closeGlow += nc * energy * wClose;
        }
      }

      // Photographic LED-matrix look: a near-black PCB, soft overlapping light
      // spill, a small saturated emitter, and a pinpoint hot centre.
      float peak = peakOf(led);
      float whiteHeat = smoothstep(0.62, 1.0, peak) * ledLum;
      vec3 hot = mix(led, vec3(1.0), whiteHeat * 0.78);
      vec3 spill = limitSpill(
          glow * 0.115 + closeGlow * (0.12 + halo * 0.08),
          peakOf(area) / max(areaWeight, 0.0001));
      vec3 body = vec3(0.003, 0.005, 0.007)
          + spill
          + led * (emitter * 1.12 + halo * 0.16);
      // Scale an over-bright body down whole: clipping each channel on its own
      // turns cream and gold white. Only the hot core is meant to go white.
      body /= max(1.0, peakOf(body));
      col = body + hot * hotCore * (0.24 + whiteHeat * 0.72);
    }

    gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
  }
`

// ── Renderer class ────────────────────────────────────────────────────────────

export class WebGLLEDRenderer {
  private gl:          WebGLRenderingContext
  private program:     WebGLProgram
  private texture:     WebGLTexture
  private buffer:      WebGLBuffer
  private texData:     Uint8Array = new Uint8Array(4)
  private uGrid:       WebGLUniformLocation
  private uPixel:      WebGLUniformLocation
  private uRes:        WebGLUniformLocation
  private uStyle:      WebGLUniformLocation
  private lastW = 0
  private lastH = 0
  private lastCanvasW = 0
  private lastCanvasH = 0
  private lastDiffusion = false
  private destroyed = false

  // `preserveDrawingBuffer` is only for the preview recorder, which reads the
  // rendered canvas back (drawImage → getImageData) after each draw. The live
  // preview leaves it off: the browser is free to discard the buffer at
  // composite time, which is cheaper and is all the on-screen path needs.
  constructor(canvas: HTMLCanvasElement, opts: { preserveDrawingBuffer?: boolean } = {}) {
    const gl = canvas.getContext('webgl', {
      antialias: false,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: opts.preserveDrawingBuffer === true,
    })
    if (!gl) throw new Error('WebGL unavailable')
    this.gl = gl

    this.program = this.buildProgram(VERT, FRAG)
    gl.useProgram(this.program)

    // Fullscreen quad
    this.buffer = gl.createBuffer()!
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer)
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1,-1, 1,-1, -1,1, 1,1]), gl.STATIC_DRAW)
    const loc = gl.getAttribLocation(this.program, 'a_pos')
    gl.enableVertexAttribArray(loc)
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0)

    this.uGrid  = gl.getUniformLocation(this.program, 'u_grid')!
    this.uPixel = gl.getUniformLocation(this.program, 'u_pixel')!
    this.uRes   = gl.getUniformLocation(this.program, 'u_res')!
    this.uStyle = gl.getUniformLocation(this.program, 'u_style')!

    // Texture for frame data
    this.texture = gl.createTexture()!
    gl.bindTexture(gl.TEXTURE_2D, this.texture)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
  }

  render(frame: Frame, gridW: number, gridH: number, pixel: number, style: PreviewStyle): void {
    const gl = this.gl
    // Match LEDPreview: floor the canvas buffer, keep `pixel` fractional for the
    // shader's cell math, so a denser matrix fills the same box instead of
    // shrinking by the accumulated per-LED rounding loss.
    const cw = Math.max(1, Math.floor(gridW * pixel)), ch = Math.max(1, Math.floor(gridH * pixel))
    const diffused = isDiffusedStyle(style)

    if ((gl.canvas as HTMLCanvasElement).width  !== cw ||
        (gl.canvas as HTMLCanvasElement).height !== ch) {
      ;(gl.canvas as HTMLCanvasElement).width  = cw
      ;(gl.canvas as HTMLCanvasElement).height = ch
    }

    if (this.lastCanvasW !== cw || this.lastCanvasH !== ch) {
      gl.viewport(0, 0, cw, ch)
      this.lastCanvasW = cw
      this.lastCanvasH = ch
    }

    // Pack frame → RGBA Uint8Array
    const sizeChanged = this.lastW !== gridW || this.lastH !== gridH
    if (sizeChanged) {
      this.texData = new Uint8Array(gridW * gridH * 4)
      this.lastW = gridW; this.lastH = gridH
    }
    const d = this.texData
    for (let y = 0; y < gridH; y++) {
      for (let x = 0; x < gridW; x++) {
        const i = (y * gridW + x) * 4
        const p = frame[y]?.[x] ?? { r: 0, g: 0, b: 0 }
        // The texture holds screen values, not LED values (see ledDisplay.ts),
        // and the shader is unchanged: it always did treat the texture as
        // screen colour. With the output's Gamma at 2.2 the two curves cancel
        // and this draws exactly what it drew before the display curve.
        d[i] = ledDisplayValue(p.r); d[i+1] = ledDisplayValue(p.g); d[i+2] = ledDisplayValue(p.b); d[i+3] = 255
      }
    }

    gl.bindTexture(gl.TEXTURE_2D, this.texture)
    const filter = diffused ? gl.LINEAR : gl.NEAREST
    if (this.lastDiffusion !== diffused) {
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter)
      this.lastDiffusion = diffused
    }
    if (sizeChanged) {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gridW, gridH, 0, gl.RGBA, gl.UNSIGNED_BYTE, d)
    } else {
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gridW, gridH, gl.RGBA, gl.UNSIGNED_BYTE, d)
    }

    gl.uniform2f(this.uGrid,  gridW, gridH)
    gl.uniform1f(this.uPixel, pixel)
    gl.uniform2f(this.uRes,   cw, ch)
    gl.uniform1f(this.uStyle, PREVIEW_STYLE_CODE[style])

    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
  }

  destroy(): void {
    if (this.destroyed) return
    this.destroyed = true
    this.gl.deleteTexture(this.texture)
    this.gl.deleteBuffer(this.buffer)
    this.gl.deleteProgram(this.program)
  }

  private buildProgram(vertSrc: string, fragSrc: string): WebGLProgram {
    const gl   = this.gl
    const vert = this.compileShader(gl.VERTEX_SHADER,   vertSrc)
    const frag = this.compileShader(gl.FRAGMENT_SHADER, fragSrc)
    const prog = gl.createProgram()!
    gl.attachShader(prog, vert); gl.attachShader(prog, frag)
    gl.linkProgram(prog)
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      const message = gl.getProgramInfoLog(prog) ?? 'link error'
      gl.deleteProgram(prog)
      gl.deleteShader(vert)
      gl.deleteShader(frag)
      throw new Error(message)
    }
    gl.detachShader(prog, vert)
    gl.detachShader(prog, frag)
    gl.deleteShader(vert)
    gl.deleteShader(frag)
    return prog
  }

  private compileShader(type: number, src: string): WebGLShader {
    const gl     = this.gl
    const shader = gl.createShader(type)!
    gl.shaderSource(shader, src)
    gl.compileShader(shader)
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      const message = gl.getShaderInfoLog(shader) ?? 'compile error'
      gl.deleteShader(shader)
      throw new Error(message)
    }
    return shader
  }
}
