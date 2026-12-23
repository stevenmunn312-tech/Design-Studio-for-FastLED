// Code node C++ for the seven countryside scenes on the Standard shelf
// (bundledScenicPatterns.ts).
//
// Every scene is painted a pixel at a time, back to front, in a scene space
// that is 16 units along the panel's shorter side. Each edge is anti-aliased
// against the real pixel size, so shapes glide between LEDs rather than step,
// and a larger panel gains detail instead of more scene.
//
// The same text compiles into the sketch and runs in the preview's Code
// sandbox, so it keeps to the C++ the sandbox translates
// (docs/design/code-node.md). A `$` becomes the scene's own prefix, because a
// Code node's names share the sketch's file scope, and a helper is included
// only in the scenes that call it.

const HELPERS: { name: string; code: string }[] = [
  { name: '$clip', code: `float $clip(float v) { return v < 0.0f ? 0.0f : (v > 1.0f ? 1.0f : v); }` },
  { name: '$ease', code: `// 0 below lo, 1 above hi, eased between.
float $ease(float lo, float hi, float v) {
  float k = $clip((v - lo) / (hi - lo));
  return k * k * (3.0f - 2.0f * k);
}` },
  { name: '$wrap', code: `// Noise coordinates in 8.8 fixed point; FastLED's noise repeats every 256.
uint16_t $wrap(float v) {
  v = fmodf(v, 256.0f);
  if (v < 0.0f) v += 256.0f;
  return (uint16_t)((int)(v * 256.0f));
}` },
  { name: '$noise', code: `// Smooth noise, 0 to 1. A slice of the 3-D noise: the 2-D one now and then
// wraps from its darkest value to its brightest, which shows as a hard edge.
float $noise(float nx, float ny) { return $clip((inoise8($wrap(nx), $wrap(ny), 31296) - 54) / 148.0f); }` },
  { name: '$mix', code: `// Paint a colour over the current pixel, k = 0 to 1.
void $mix(float r, float g, float b, float k) {
  $R += (r - $R) * k;
  $G += (g - $G) * k;
  $B += (b - $B) * k;
}` },
  { name: '$oval', code: `// How much of the pixel an oval covers.
float $oval(float px, float py, float cx, float cy, float rx, float ry) {
  float dx = (px - cx) / rx;
  float dy = (py - cy) / ry;
  float d = dx * dx + dy * dy;
  if (d > 9.0f) return 0.0f;
  return $clip(0.5f + (1.0f - sqrtf(d)) * (rx < ry ? rx : ry) * $S);
}` },
  { name: '$line', code: `// How much of the pixel a line of half-width w covers.
float $line(float px, float py, float ax, float ay, float bx, float by, float w) {
  float ex = bx - ax;
  float ey = by - ay;
  float k = $clip(((px - ax) * ex + (py - ay) * ey) / (ex * ex + ey * ey + 0.0001f));
  float dx = px - ax - ex * k;
  float dy = py - ay - ey * k;
  return $clip(0.5f + (w - sqrtf(dx * dx + dy * dy)) * $S);
}` },
  { name: '$bird', code: `// A bird on slow wings: lift runs from -1 (wings down) to 1 (wings up).
float $bird(float px, float py, float bx, float by, float span, float lift) {
  if (fabsf(px - bx) > span + 1.5f || fabsf(py - by) > span + 1.5f) return 0.0f;
  float tip = by - lift * span * 0.55f;
  float left = $line(px, py, bx, by, bx - span, tip, 0.3f);
  float right = $line(px, py, bx, by, bx + span, tip, 0.3f);
  return left > right ? left : right;
}` },
]

interface Scene {
  prefix: string
  /** What the scene shows, as the comment that opens its Global section. */
  about: string
  /** File-scope variables the frame section sets and the pixel section reads. */
  state?: string
  /** Runs once a frame, before any pixel. */
  frame: string
  /** Paints one pixel at scene position X, Y into $R, $G, $B. */
  pixel: string
}

export interface SceneCode { name: string; globalCode: string; code: string }

const indent = (code: string, spaces: number) =>
  code.trim().split('\n').map((line) => (line ? ' '.repeat(spaces) + line : line)).join('\n')

function scene(name: string, { prefix, about, state = '', frame, pixel }: Scene): SceneCode {
  // Helpers call only helpers listed before them, so one pass from the end finds all.
  let used = `${frame}\n${pixel}`
  const helpers = [...HELPERS].reverse().filter((helper) => {
    if (!used.includes(`${helper.name}(`)) return false
    used += helper.code
    return true
  }).reverse()
  const globalCode = [
    `// ${name}: ${about}`,
    `float $S = 1.0f;  // LEDs per scene unit; the shorter side is 16 units`,
    `float $R = 0.0f;  // the pixel being painted`,
    `float $G = 0.0f;`,
    `float $B = 0.0f;`,
    state.trim(),
    ...helpers.map((helper) => helper.code),
  ].filter(Boolean).join('\n')
  const code = `$S = (WIDTH < HEIGHT ? WIDTH : HEIGHT) / 16.0f;
float UW = WIDTH / $S;
float UH = HEIGHT / $S;
${indent(frame, 0)}
for (int y = 0; y < HEIGHT; y++) {
  for (int x = 0; x < WIDTH; x++) {
    float X = (x + 0.5f) / $S;
    float Y = (y + 0.5f) / $S;
${indent(pixel, 4)}
    leds[y * WIDTH + x] = CRGB((uint8_t)($R), (uint8_t)($G), (uint8_t)($B));
  }
}`
  return { name, globalCode: globalCode.replaceAll('$', prefix), code: code.replaceAll('$', prefix) }
}

const lakesideSunset = scene('Lakeside Sunset', {
  prefix: 'ls',
  about: 'the sun sinks behind far hills and rises again over a rippling lake.',
  frame: `
float shore = UH * 0.54f;
float sunX = UW * 0.5f + sinf(t * 0.05f) * 1.5f;
float sunY = shore - 3.8f + 1.8f * sinf(t * 0.14f);
float birdX = fmodf(t * 1.1f, UW + 22.0f) - 4.0f;
float birdY = UH * 0.17f + sinf(t * 0.4f) * 0.7f;`,
  pixel: `
float away = sqrtf((X - sunX) * (X - sunX) + (Y - sunY) * (Y - sunY));
if (Y < shore) {
  float k = Y / shore;
  $R = 38.0f; $G = 44.0f; $B = 104.0f;
  $mix(168.0f, 78.0f, 112.0f, $ease(0.0f, 0.65f, k));
  $mix(240.0f, 140.0f, 74.0f, $ease(0.5f, 1.0f, k));
  float cloud = $ease(0.45f, 0.85f, $noise(X * 0.15f + t * 0.06f, Y * 0.5f + 3.0f));
  $mix(236.0f, 142.0f, 132.0f, cloud * 0.55f);
  $mix(255.0f, 178.0f, 84.0f, 0.6f * (1.0f - $ease(1.0f, 6.5f, away)));
  $mix(255.0f, 220.0f, 140.0f, $oval(X, Y, sunX, sunY, 2.3f, 2.3f));
  float hill = shore - 0.7f - 1.7f * $noise(X * 0.2f + 7.0f, 1.5f);
  $mix(70.0f, 40.0f, 84.0f, $clip((Y - hill) * $S + 0.5f));
  $mix(44.0f, 28.0f, 60.0f, $bird(X, Y, birdX, birdY, 1.3f, sinf(t * 3.2f)));
  $mix(44.0f, 28.0f, 60.0f, $bird(X, Y, birdX - 3.2f, birdY + 1.3f, 1.1f, sinf(t * 3.0f + 1.0f)));
} else {
  float depth = Y - shore;
  float k = depth / (UH - shore);
  $R = 196.0f; $G = 104.0f; $B = 92.0f;
  $mix(34.0f, 38.0f, 92.0f, $ease(0.0f, 0.9f, k));
  float swell = $noise(X * 0.28f + t * 0.16f, Y * 0.45f + 20.0f);
  float ripple = 0.5f + 0.5f * sinf(Y * 2.3f - t * 1.5f + swell * 6.0f);
  $mix(216.0f, 126.0f, 120.0f, 0.24f * ripple);
  float reach = 1.4f + depth * 0.4f;
  float path = 1.0f - $ease(reach * 0.3f, reach + 1.2f, fabsf(X - sunX));
  $mix(255.0f, 192.0f, 104.0f, path * (0.2f + 0.65f * ripple));
}`,
})

const morningMeadow = scene('Morning Meadow', {
  prefix: 'mm',
  about: 'sheep graze under drifting clouds, and now and then a bird goes by.',
  state: `
float $sheepX[2];
float $sheepY[2];
float $face[2];   // -1 looks left, 1 looks right
float $dip[2];    // head down to the grass, 0 to 1`,
  frame: `
float hills = UH * 0.46f;
for (int i = 0; i < 2; i++) {
  float stroll = t * (0.13f - 0.03f * i) + i * 2.4f;
  $sheepX[i] = UW * (0.3f + 0.42f * i) + sinf(stroll) * 2.3f;
  $sheepY[i] = UH * (0.82f - 0.17f * i) + sinf(stroll * 0.7f) * 0.4f;
  $face[i] = 2.0f * $clip(0.5f + cosf(stroll) * 1.6f) - 1.0f;
  $dip[i] = $ease(-0.5f, 0.4f, sinf(t * 0.55f + i * 2.0f));
}
float birdX = UW + 4.0f - fmodf(t * 1.5f, UW + 26.0f);
float birdY = UH * 0.16f + sinf(t * 0.5f) * 0.9f;`,
  pixel: `
$R = 58.0f; $G = 128.0f; $B = 206.0f;
$mix(150.0f, 196.0f, 220.0f, $ease(0.0f, 1.0f, Y / hills));
float cloud = 0.65f * $noise(X * 0.17f + t * 0.1f, Y * 0.32f + 4.0f) + 0.35f * $noise(X * 0.38f + t * 0.15f, Y * 0.6f + 9.0f);
$mix(238.0f, 236.0f, 228.0f, 0.9f * $ease(0.5f, 0.8f, cloud));
$mix(50.0f, 62.0f, 92.0f, $bird(X, Y, birdX, birdY, 1.5f, sinf(t * 3.4f)));
float ridge = hills - 0.7f + sinf(X * 0.42f + 1.0f) * 0.9f;
$mix(72.0f, 126.0f, 104.0f, $clip((Y - ridge) * $S + 0.5f));
float edge = hills + 1.1f + sinf(X * 0.27f + 3.4f) * 0.8f;
float grass = $clip((Y - edge) * $S + 0.5f);
if (grass > 0.0f) {
  float near = $clip((Y - edge) / (UH - edge));
  $mix(112.0f - 70.0f * near, 160.0f - 62.0f * near, 58.0f - 22.0f * near, grass);
  float breeze = $noise(X * 0.24f - t * 0.42f, Y * 0.4f + 30.0f);
  $mix(158.0f, 188.0f, 74.0f, 0.5f * grass * $ease(0.45f, 0.95f, breeze));
  for (int i = 0; i < 5; i++) {
    float bloomX = UW * (0.09f + 0.21f * i) + sinf(t * 0.8f + i) * 0.2f;
    float bloomY = UH * (0.93f - 0.13f * ((i * 2) % 3));
    float bloom = 0.9f * $oval(X, Y, bloomX, bloomY, 0.6f, 0.6f);
    if (i % 2 == 0) $mix(236.0f, 206.0f, 96.0f, bloom);
    else $mix(226.0f, 150.0f, 172.0f, bloom);
  }
}
for (int i = 1; i >= 0; i--) {
  float sx = $sheepX[i];
  float sy = $sheepY[i];
  if (fabsf(X - sx) > 4.0f || fabsf(Y - sy) > 3.5f) continue;
  float legs = $line(X, Y, sx - 0.9f, sy, sx - 0.9f, sy + 1.6f, 0.25f) + $line(X, Y, sx + 0.9f, sy, sx + 0.9f, sy + 1.6f, 0.25f);
  $mix(58.0f, 50.0f, 48.0f, $clip(legs));
  $mix(236.0f, 230.0f, 214.0f, $oval(X, Y, sx, sy, 1.9f, 1.2f));
  $mix(52.0f, 44.0f, 46.0f, $oval(X, Y, sx + $face[i] * 2.1f, sy - 0.6f + $dip[i] * 1.5f, 0.75f, 0.7f));
}`,
})

const moonlitSwan = scene('Moonlit Swan', {
  prefix: 'ms',
  about: 'a swan glides over a dark lake beside the reflection of the moon.',
  frame: `
float shore = UH * 0.5f;
float moonX = UW * 0.72f;
float moonY = UH * 0.2f;
float swim = t * 0.16f;
float swanX = UW * 0.44f + sinf(swim) * UW * 0.27f;
float swanY = UH * 0.72f + sinf(swim * 1.7f) * 0.7f;
float face = 2.0f * $clip(0.5f + cosf(swim) * 1.5f) - 1.0f;
float neckX = swanX + face * 1.5f;
float headX = swanX + face * 2.3f;`,
  pixel: `
if (Y < shore) {
  $R = 8.0f; $G = 14.0f; $B = 46.0f;
  $mix(40.0f, 62.0f, 108.0f, $ease(0.0f, 1.0f, Y / shore));
  for (int i = 0; i < 6; i++) {
    float starX = UW * (0.06f + 0.155f * i);
    float starY = UH * (0.05f + 0.085f * ((i * 3) % 4));
    float glow = 0.7f + 0.25f * sinf(t * 0.7f + i * 1.9f);
    $mix(200.0f, 208.0f, 220.0f, glow * $oval(X, Y, starX, starY, 0.5f, 0.5f));
  }
  float away = sqrtf((X - moonX) * (X - moonX) + (Y - moonY) * (Y - moonY));
  $mix(120.0f, 136.0f, 158.0f, 0.6f * (1.0f - $ease(1.2f, 5.5f, away)));
  $mix(240.0f, 232.0f, 200.0f, $oval(X, Y, moonX, moonY, 1.9f, 1.9f));
  float veil = $ease(0.45f, 0.9f, $noise(X * 0.14f + t * 0.09f, Y * 0.5f + 12.0f));
  $mix(62.0f, 80.0f, 122.0f, 0.65f * veil);
  float trees = shore - 0.5f - 2.0f * $noise(X * 0.45f + 3.0f, 8.5f);
  $mix(8.0f, 24.0f, 36.0f, $clip((Y - trees) * $S + 0.5f));
} else {
  float depth = Y - shore;
  $R = 30.0f; $G = 52.0f; $B = 94.0f;
  $mix(8.0f, 18.0f, 52.0f, $ease(0.0f, 1.0f, depth / (UH - shore)));
  float swell = $noise(X * 0.26f + t * 0.14f, Y * 0.45f + 40.0f);
  float ripple = 0.5f + 0.5f * sinf(Y * 2.2f - t * 1.3f + swell * 6.0f);
  $mix(48.0f, 84.0f, 124.0f, 0.4f * ripple);
  float reach = 1.0f + depth * 0.28f;
  float path = 1.0f - $ease(reach * 0.3f, reach + 1.0f, fabsf(X - moonX));
  $mix(222.0f, 216.0f, 190.0f, path * (0.12f + 0.6f * ripple));
  float shade = $oval(X, Y, swanX, swanY + 1.7f, 2.0f, 0.8f);
  $mix(150.0f, 166.0f, 190.0f, shade * (0.2f + 0.3f * ripple));
}
if (fabsf(X - swanX) < 4.0f && fabsf(Y - swanY + 1.0f) < 4.0f) {
  float swan = $oval(X, Y, swanX - face * 0.2f, swanY, 2.1f, 0.95f);
  swan += $line(X, Y, neckX, swanY - 0.3f, neckX + face * 0.3f, swanY - 2.4f, 0.4f);
  swan += $oval(X, Y, headX - face * 0.3f, swanY - 2.6f, 0.65f, 0.5f);
  $mix(238.0f, 238.0f, 236.0f, $clip(swan));
  $mix(236.0f, 134.0f, 50.0f, $oval(X, Y, headX + face * 0.6f, swanY - 2.4f, 0.5f, 0.35f));
}`,
})

const mistyRidges = scene('Misty Ridges', {
  prefix: 'mr',
  about: 'hills slide past at different speeds with morning mist between them.',
  frame: `
float hawk = t * 0.32f;
float hawkX = UW * 0.42f + cosf(hawk) * UW * 0.27f;
float hawkY = UH * 0.2f + sinf(hawk) * 1.6f;`,
  pixel: `
$R = 84.0f; $G = 124.0f; $B = 186.0f;
$mix(238.0f, 178.0f, 150.0f, $ease(0.0f, 0.5f, Y / UH));
float away = sqrtf((X - UW * 0.7f) * (X - UW * 0.7f) + (Y - UH * 0.23f) * (Y - UH * 0.23f));
$mix(255.0f, 222.0f, 164.0f, 0.85f * (1.0f - $ease(1.0f, 3.4f, away)));
for (int i = 0; i < 4; i++) {
  // Nearer hills pass faster. Sines, not noise: a skyline shows every small step.
  float along = X + t * (0.3f + 0.28f * i) + i * 23.0f;
  float peaks = 0.52f + 0.28f * sinf(along * 0.37f) + 0.16f * sinf(along * 0.83f + 1.0f) + 0.07f * sinf(along * 1.7f);
  float ridge = UH * (0.46f + 0.17f * i) - 4.4f * peaks;
  float cover = $clip((Y - ridge) * $S + 0.5f);
  if (cover <= 0.0f) continue;
  float k = i / 3.0f;
  $mix(136.0f - 122.0f * k, 140.0f - 84.0f * k, 176.0f - 112.0f * k, cover);
  float mist = $clip((Y - ridge) / 4.0f) * (0.25f + 0.75f * $noise(X * 0.16f + t * (0.2f + 0.05f * i), Y * 0.3f + i * 9.0f));
  $mix(222.0f, 196.0f, 196.0f, cover * mist * (0.85f - 0.4f * k));
}
$mix(46.0f, 48.0f, 74.0f, $bird(X, Y, hawkX, hawkY, 1.7f, 0.35f + 0.4f * sinf(t * 1.6f)));`,
})

const autumnBrook = scene('Autumn Brook', {
  prefix: 'ab',
  about: 'leaves fall from an amber tree and float away down the brook.',
  state: `
float $leafX[6];
float $leafY[6];
float $leafK[6];  // how visible each leaf is`,
  frame: `
float bank = UH * 0.62f;
float treeX = UW * 0.3f;
float sway = sinf(t * 0.6f) * 0.35f;
for (int i = 0; i < 6; i++) {
  // Two thirds of a leaf's life is the fall; the rest it rides the water.
  float life = fmodf(t * 0.085f + i * 0.1667f, 1.0f);
  float fall = $clip(life / 0.62f);
  float ride = $clip((life - 0.62f) / 0.38f);
  float startX = UW * (0.12f + 0.09f * ((i * 5) % 6));
  $leafX[i] = startX + fall * 2.2f + sinf(fall * 9.0f + i) * 1.3f * (1.0f - ride) + ride * UW * 0.75f;
  $leafY[i] = UH * 0.3f + fall * (UH * 0.42f + (i % 3) * UH * 0.075f) + sinf(ride * 9.0f) * 0.25f;
  $leafK[i] = $ease(0.0f, 0.1f, life) * (1.0f - $ease(0.88f, 1.0f, life));
}`,
  pixel: `
$R = 92.0f; $G = 142.0f; $B = 168.0f;
$mix(228.0f, 190.0f, 134.0f, $ease(0.0f, 0.62f, Y / UH));
float hill = UH * 0.5f + sinf(X * 0.3f + 2.0f) * 0.8f;
$mix(136.0f, 122.0f, 92.0f, $clip((Y - hill) * $S + 0.5f));
$mix(66.0f, 42.0f, 36.0f, $line(X, Y, treeX, UH * 0.25f, treeX - 0.4f, bank, 0.75f));
float crownX = (X - treeX - sway * (1.0f - Y / UH)) / (UW * 0.4f);
float crownY = (Y - UH * 0.13f) / (UH * 0.29f);
float leafy = $noise(X * 0.42f + 6.0f - sway * 0.3f, Y * 0.42f + 50.0f);
float crown = $ease(0.25f, -0.2f, crownX * crownX + crownY * crownY - 0.75f - 0.6f * leafy);
if (crown > 0.0f) {
  float light = $noise(X * 0.3f + t * 0.16f, Y * 0.35f + 70.0f + t * 0.05f);
  $mix(142.0f, 52.0f, 30.0f, crown);
  $mix(236.0f, 142.0f, 44.0f, crown * $ease(0.2f, 0.9f, light));
}
float lip = bank + sinf(X * 0.4f) * 0.35f;
$mix(92.0f, 104.0f, 48.0f, $clip((Y - lip + 1.3f) * $S + 0.5f));
float water = $clip((Y - lip) * $S + 0.5f);
if (water > 0.0f) {
  float flow = $noise(X * 0.2f - t * 0.34f, Y * 0.85f + sinf(X * 0.3f + t * 0.4f) * 0.25f + 5.0f);
  $mix(22.0f, 74.0f, 96.0f, water);
  $mix(118.0f, 172.0f, 172.0f, water * 0.75f * $ease(0.42f, 0.95f, flow));
  $mix(12.0f, 46.0f, 74.0f, water * 0.6f * $ease(0.45f, 0.05f, flow));
}
for (int i = 0; i < 6; i++) {
  float leaf = $leafK[i] * $oval(X, Y, $leafX[i], $leafY[i], 0.75f, 0.55f);
  if (i % 2 == 0) $mix(240.0f, 112.0f, 34.0f, leaf);
  else $mix(244.0f, 176.0f, 58.0f, leaf);
}`,
})

const barleyBreeze = scene('Barley Breeze', {
  prefix: 'bb',
  about: 'the wind rolls through a golden field below a lone tree.',
  frame: `
float field = UH * 0.44f;
float treeX = UW * 0.74f;
float lean = sinf(t * 0.7f) * 0.3f;
float flockX = fmodf(t * 1.2f, UW + 24.0f) - 5.0f;
float flockY = UH * 0.14f + sinf(t * 0.35f) * 0.8f;`,
  pixel: `
$R = 70.0f; $G = 132.0f; $B = 190.0f;
$mix(196.0f, 206.0f, 196.0f, $ease(0.0f, 1.0f, Y / field));
float cloud = 0.7f * $noise(X * 0.14f + t * 0.07f, Y * 0.36f + 14.0f) + 0.3f * $noise(X * 0.33f + t * 0.12f, Y * 0.6f + 33.0f);
$mix(240.0f, 226.0f, 206.0f, 0.85f * $ease(0.48f, 0.75f, cloud));
$mix(54.0f, 60.0f, 82.0f, $bird(X, Y, flockX, flockY, 1.2f, sinf(t * 3.0f)));
$mix(54.0f, 60.0f, 82.0f, $bird(X, Y, flockX - 3.0f, flockY + 1.4f, 1.1f, sinf(t * 3.1f + 1.3f)));
float edge = field + sinf(X * 0.24f + 0.6f) * 0.7f;
$mix(74.0f, 52.0f, 44.0f, $line(X, Y, treeX, edge - 2.6f, treeX, edge + 0.3f, 0.35f));
float crown = $oval(X, Y, treeX + lean, edge - 3.7f, 2.3f, 1.7f);
float leaf = $noise(X * 0.6f + 8.0f + lean * 0.4f, Y * 0.6f + 20.0f + t * 0.1f);
$mix(42.0f + 50.0f * leaf, 88.0f + 46.0f * leaf, 56.0f, crown);
float barley = $clip((Y - edge) * $S + 0.5f);
if (barley > 0.0f) {
  float near = $clip((Y - edge) / (UH - edge));
  $mix(214.0f - 44.0f * near, 164.0f - 52.0f * near, 78.0f - 40.0f * near, barley);
  float gust = 0.7f * $noise(X * 0.15f - t * 0.3f + Y * 0.12f, Y * 0.26f + 60.0f) + 0.3f * $noise(X * 0.4f - t * 0.6f, Y * 0.5f + 80.0f);
  $mix(250.0f, 212.0f, 120.0f, barley * 0.8f * $ease(0.48f, 0.82f, gust));
  $mix(112.0f, 70.0f, 32.0f, barley * 0.65f * $ease(0.48f, 0.0f, gust));
}`,
})

const willowKoi = scene('Koi Beneath the Willow', {
  prefix: 'kw',
  about: 'two koi wander between lily pads in the shade of a willow.',
  state: `
float $koiX[12];  // two fish of six segments, nose first
float $koiY[12];
float $padX[3];
float $padY[3];`,
  frame: `
for (int i = 0; i < 12; i++) {
  int fish = i < 6 ? 0 : 1;
  // Each segment is where the nose was a moment ago, so the body bends.
  float when = t - (i - fish * 6) * 0.36f + 100.0f;
  if (fish == 0) {
    $koiX[i] = UW * 0.5f + sinf(when * 0.31f) * UW * 0.36f;
    $koiY[i] = UH * 0.52f + sinf(when * 0.43f + 1.0f) * UH * 0.33f;
  } else {
    $koiX[i] = UW * 0.5f + sinf(when * 0.27f + 2.6f) * UW * 0.38f;
    $koiY[i] = UH * 0.5f + sinf(when * 0.37f + 4.1f) * UH * 0.36f;
  }
}
for (int i = 0; i < 3; i++) {
  $padX[i] = UW * (0.16f + 0.36f * i) + sinf(t * 0.21f + i * 2.0f) * 0.6f;
  $padY[i] = UH * (0.8f - 0.33f * ((i * 2) % 3)) + sinf(t * 0.17f + i) * 0.6f;
}`,
  pixel: `
float deep = $noise(X * 0.16f + t * 0.06f, Y * 0.16f + 3.0f);
$R = 12.0f; $G = 58.0f; $B = 80.0f;
$mix(34.0f, 112.0f, 112.0f, deep);
float net = $noise(X * 0.27f + t * 0.13f, Y * 0.27f + 60.0f + deep * 0.8f + t * 0.05f);
float glint = 1.0f - $ease(0.0f, 0.2f, fabsf(net - 0.5f));
$mix(116.0f, 182.0f, 168.0f, 0.36f * glint);
for (int i = 11; i >= 0; i--) {
  int part = i % 6;
  float size = part == 0 ? 0.85f : 1.25f - part * 0.17f;
  float body = $oval(X, Y, $koiX[i], $koiY[i], size, size);
  if (body <= 0.0f) continue;
  if (i < 6) {
    if (part == 2 || part == 5) $mix(246.0f, 226.0f, 200.0f, body);
    else $mix(240.0f, 98.0f, 34.0f, body);
  } else {
    if (part == 1 || part == 4) $mix(238.0f, 142.0f, 56.0f, body);
    else $mix(240.0f, 228.0f, 206.0f, body);
  }
}
for (int i = 0; i < 3; i++) {
  float size = 2.1f - 0.25f * i;
  $mix(84.0f + 14.0f * i, 156.0f, 62.0f, 0.95f * $oval(X, Y, $padX[i], $padY[i], size, size * 0.85f));
}
float drape = $noise(X * 0.4f + sinf(t * 0.45f + Y * 0.2f) * 0.35f + 10.0f, Y * 0.12f + 90.0f);
float shade = $ease(0.35f, 0.8f, drape + 0.25f - Y / UH * 0.75f);
$mix(6.0f, 36.0f, 34.0f, 0.6f * shade);
$mix(244.0f, 150.0f, 184.0f, $oval(X, Y, $padX[0] + 0.2f, $padY[0] - 0.2f, 0.9f, 0.75f));`,
})

export const SCENIC_SCENES: SceneCode[] = [
  lakesideSunset, morningMeadow, moonlitSwan, mistyRidges, autumnBrook, barleyBreeze, willowKoi,
]
