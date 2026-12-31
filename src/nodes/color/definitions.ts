// Colour and palette node definitions: ports, default properties, sidebar
// placement and Help descriptions. src/state/nodeLibrary.ts merges every
// category's definitions into NODE_LIBRARY in sidebar order.
import type { NodeDefinition } from '../../types'
import { PALETTE_BANK_BLEND_DEFAULT, PALETTE_BANK_DEFAULT_PALETTES } from '../../state/palettes/paletteBank'

export const COLOR_DEFINITIONS: NodeDefinition[] = [
  {
    // Each end is one colour: the node draws rA/gA/bA and rB/gB/bB as two
    // swatches (`rgbSwatches`), and the Color A/B ports replace them while
    // wired, which keeps both ends Touch-controllable through those channels.
    // T is clamped to 0–1 in every mix mode, on both sides.
    type: 'GradientSampler',
    label: 'Gradient Sampler',
    category: 'color',
    subcategory: 'Palettes',
    inputs: [
      { id: 't', label: 'T (0–1)', dataType: 'float' },
      { id: 'colorA', label: 'Color A', dataType: 'color' },
      { id: 'colorB', label: 'Color B', dataType: 'color' },
    ],
    propertyInputs: { t: 't' },
    defaultExposedInputs: ['t'],
    outputs: [{ id: 'color', label: 'Color', dataType: 'color' }],
    defaultProperties: { t: 0, rA: 0, gA: 200, bA: 255, rB: 255, gB: 0, bB: 255, mixMode: 'rgb' },
  },
  {
    type: 'PaletteSampler',
    label: 'Palette Sampler',
    category: 'color',
    subcategory: 'Palettes',
    inputs: [
      { id: 'paletteIn', label: 'Palette', dataType: 'palette' },
      { id: 't', label: 'T (0–1)', dataType: 'float' },
    ],
    outputs: [{ id: 'color', label: 'Color', dataType: 'color' }],
    propertyInputs: { t: 't' },
    defaultExposedInputs: ['t'],
    // `ends` wraps T round the palette or holds its ends (paletteMotion.ts).
    defaultProperties: { palette: 'rainbow', t: 0, ends: 'wrap' },
  },
  {
    // Self-contained palette oscillator. `rate` is one complete cycle per
    // second: start→end→start for `pingPong`, start→end and round again for
    // `loop`. `easing` is one of Ease's curves and shapes each leg without
    // changing its period.
    type: 'PaletteSweep',
    label: 'Palette Sweep',
    category: 'color',
    subcategory: 'Palettes',
    inputs: [
      { id: 'paletteIn', label: 'Palette', dataType: 'palette' },
      { id: 'rate', label: 'Rate (cycles/s)', dataType: 'float' },
    ],
    outputs: [{ id: 'color', label: 'Color', dataType: 'color' }],
    propertyInputs: { rate: 'rate' },
    defaultExposedInputs: ['rate'],
    defaultProperties: { palette: 'rainbow', rate: 0.1, motion: 'pingPong', easing: 'inOutSine' },
  },

  // ── Color ──────────────────────────────────────────────────────────────
  {
    // A picked colour with no input: the swatch is the node. The hex property
    // draws as a colour input, as Shape's fill does.
    type: 'Color',
    label: 'Color',
    category: 'color',
    subcategory: 'Colors',
    inputs: [],
    outputs: [{ id: 'color', label: 'Color', dataType: 'color' }],
    defaultProperties: { color: '#ff3080' },
  },
  {
    // Free-running hue-wheel source. `rate` is full hue cycles per second;
    // saturation/value stay available as animatable inputs for live shaping.
    type: 'HueCycle',
    label: 'Hue Cycle',
    category: 'color',
    subcategory: 'Colors',
    inputs: [
      { id: 'rate', label: 'Rate (cycles/s)', dataType: 'float' },
      { id: 's', label: 'Saturation (0–1)', dataType: 'float' },
      { id: 'v', label: 'Brightness (0–1)', dataType: 'float' },
    ],
    outputs: [{ id: 'color', label: 'Color', dataType: 'color' }],
    propertyInputs: { rate: 'rate', s: 's', v: 'v' },
    defaultExposedInputs: ['rate', 's', 'v'],
    defaultProperties: { rate: 0.1, s: 1, v: 1 },
  },
  {
    type: 'HSVToRGB',
    label: 'HSV → RGB',
    category: 'color',
    subcategory: 'Colors',
    // `hueUnits` reads Hue as degrees (0–360) or as the same plain HSV wheel
    // in 0–255 steps (`bytes`, 85 green, 170 blue), the range CHSV took before
    // it folded in here; it is not CHSV's rainbow wheel. Sat and Val are 0–1.
    // Ports read Hue / Saturation (0–1) / Brightness (0–1) on every HSV
    // node; Hue carries no unit here because Hue Units chooses it.
    inputs: [
      { id: 'h', label: 'Hue', dataType: 'float' },
      { id: 's', label: 'Saturation (0–1)', dataType: 'float' },
      { id: 'v', label: 'Brightness (0–1)', dataType: 'float' },
    ],
    outputs: [{ id: 'color', label: 'Color', dataType: 'color' }],
    propertyInputs: { h: 'h', s: 's', v: 'v' },
    defaultExposedInputs: ['h', 's', 'v'],
    defaultProperties: { hueUnits: 'degrees', h: 0, s: 1, v: 1 },
  },
  {
    // The inverse of HSV → RGB — extracts hue/sat/val from a connected color
    // (e.g. to read the hue out of a sampled palette color or a PaletteSampler).
    type: 'RGBToHSV',
    label: 'RGB → HSV',
    category: 'color',
    subcategory: 'Colors',
    inputs: [
      { id: 'color', label: 'Color', dataType: 'color' },
      { id: 'r', label: 'R', dataType: 'float' },
      { id: 'g', label: 'G', dataType: 'float' },
      { id: 'b', label: 'B', dataType: 'float' },
    ],
    propertyInputs: {
      r: 'r', g: 'g', b: 'b',
    },
    outputs: [
      { id: 'h', label: 'Hue (°)', dataType: 'float' },
      { id: 's', label: 'Saturation (0–1)', dataType: 'float' },
      { id: 'v', label: 'Brightness (0–1)', dataType: 'float' },
    ],
    defaultProperties: { r: 0, g: 0, b: 0 },
  },
  {
    // One colour with its hue turned and its saturation and brightness
    // scaled (adjustColor.ts): the RGB → HSV, Math, HSV → RGB chain in one
    // node. r/g/b are the colour it adjusts while Color is unwired, drawn as
    // a swatch; the three knobs are wireable.
    type: 'AdjustColor',
    label: 'Adjust Color',
    category: 'color',
    subcategory: 'Colors',
    inputs: [
      { id: 'color', label: 'Color', dataType: 'color' },
      { id: 'hueShift', label: 'Hue Shift (°)', dataType: 'float' },
      { id: 'saturation', label: 'Saturation (×)', dataType: 'float' },
      { id: 'brightness', label: 'Brightness (×)', dataType: 'float' },
    ],
    outputs: [{ id: 'color', label: 'Color', dataType: 'color' }],
    propertyInputs: { hueShift: 'hueShift', saturation: 'saturation', brightness: 'brightness' },
    defaultExposedInputs: ['hueShift', 'saturation', 'brightness'],
    defaultProperties: { r: 255, g: 48, b: 128, hueShift: 0, saturation: 1, brightness: 1 },
  },
  {
    // Black-body white point from a colour temperature in Kelvin, 1800–9000
    // (COLOR_TEMPERATURE_K): lower is warmer, as on a bulb's box.
    type: 'ColorTemperature',
    label: 'Color Temperature',
    category: 'color',
    subcategory: 'Colors',
    inputs: [{ id: 'kelvin', label: 'Kelvin (K)', dataType: 'float' }],
    outputs: [{ id: 'color', label: 'Color', dataType: 'color' }],
    propertyInputs: { kelvin: 'kelvin' },
    defaultExposedInputs: ['kelvin'],
    defaultProperties: { kelvin: 4000 },
  },
  {
    // FastLED HeatColor — a 0–1 heat value → black-body ramp (black→red→yellow→white).
    type: 'HeatColor',
    label: 'Heat Color',
    category: 'color',
    subcategory: 'Colors',
    inputs: [{ id: 'heat', label: 'Heat', dataType: 'float' }],
    outputs: [{ id: 'color', label: 'Color', dataType: 'color' }],
    propertyInputs: { heat: 'heat' },
    defaultExposedInputs: ['heat'],
    defaultProperties: { heat: 0.5 },
  },
  {
    type: 'PaletteSelector',
    label: 'Palette Selector',
    category: 'color',
    subcategory: 'Palettes',
    inputs: [],
    outputs: [{ id: 'palette', label: 'Palette', dataType: 'palette' }],
    defaultProperties: { palette: 'rainbow' },
  },
  {
    // Builds a palette from 2–8 positioned colour stops edited in its body
    // (`colors`/`positions`). A wired Color 1–4 replaces the colour of the
    // first four stops counted from the left, which the body numbers.
    type: 'CustomPalette',
    label: 'Custom Palette',
    category: 'color',
    subcategory: 'Palettes',
    inputs: [
      { id: 'color0', label: 'Color 1', dataType: 'color' },
      { id: 'color1', label: 'Color 2', dataType: 'color' },
      { id: 'color2', label: 'Color 3', dataType: 'color' },
      { id: 'color3', label: 'Color 4', dataType: 'color' },
    ],
    outputs: [{ id: 'palette', label: 'Palette', dataType: 'palette' }],
    defaultProperties: {},
  },
  {
    // Extracts representative colours from the raw upload retained by Image.
    // This consumes image data rather than a rendered frame, so firmware can
    // bake the same palette as the preview with no per-frame extraction cost.
    type: 'PaletteFromImage',
    label: 'Palette from Image',
    category: 'color',
    subcategory: 'Palettes',
    inputs: [{ id: 'image', label: 'Image', dataType: 'image' }],
    outputs: [{ id: 'palette', label: 'Palette', dataType: 'palette' }],
    defaultProperties: { count: 6 },
  },
  {
    // Polar-interpolated palette through three anchor colours (poline), as
    // the 16-entry table both the preview and the sketch use (polineStops16).
    type: 'Poline',
    label: 'Poline Palette',
    category: 'color',
    subcategory: 'Palettes',
    inputs: [
      { id: 'colorA', label: 'Anchor A', dataType: 'color' },
      { id: 'colorB', label: 'Anchor B', dataType: 'color' },
      { id: 'colorC', label: 'Anchor C', dataType: 'color' },
    ],
    outputs: [{ id: 'palette', label: 'Palette', dataType: 'palette' }],
    defaultProperties: { anchorA: '#1020ff', anchorB: '#ff20a0', anchorC: '#20ffd0', points: 4, position: 'sinusoidal' },
  },
  {
    // A palette built from a colour-wheel harmony around a base hue: each
    // harmony hue held as a band, with short RGB blends between that never
    // pass through the hues in between, and Shade dipping the blends toward
    // black (harmonyPalette.ts). A builder, like Poline: it names no preset,
    // so it carries no `palette` property.
    type: 'HarmonyPalette',
    label: 'Harmony Palette',
    category: 'color',
    subcategory: 'Palettes',
    inputs: [
      { id: 'hue', label: 'Hue (°)', dataType: 'float' },
      { id: 'saturation', label: 'Saturation (0–1)', dataType: 'float' },
      { id: 'value', label: 'Brightness (0–1)', dataType: 'float' },
      { id: 'spread', label: 'Spread (0–1)', dataType: 'float' },
      { id: 'shade', label: 'Shade (0–1)', dataType: 'float' },
    ],
    propertyInputs: { hue: 'hue', saturation: 'saturation', value: 'value', spread: 'spread', shade: 'shade' },
    outputs: [{ id: 'palette', label: 'Palette', dataType: 'palette' }],
    defaultProperties: { hue: 200, harmony: 'triadic', saturation: 1, value: 1, spread: 1, shade: 0 },
  },
  {
    type: 'PaletteBlend',
    label: 'Blend Palettes',
    category: 'color',
    subcategory: 'Palettes',
    inputs: [
      { id: 'paletteA', label: 'Palette A', dataType: 'palette' },
      { id: 'paletteB', label: 'Palette B', dataType: 'palette' },
      { id: 'amount', label: 'Amount', dataType: 'float' },
    ],
    outputs: [{ id: 'palette', label: 'Palette', dataType: 'palette' }],
    propertyInputs: { amount: 'amount' },
    defaultExposedInputs: ['amount'],
    defaultProperties: { paletteA: 'rainbow', paletteB: 'ocean', amount: 0.5 },
  },
  {
    // Reverse, rotate, deepen or dim any palette on its way to a pattern: a
    // wired Offset scrolls the colours round, Black point pulls the dark end
    // to black (paletteBlackPoint.ts), Brightness scales every entry. Its
    // own preset is `paletteIn`, named for the port that replaces it (as
    // Palette Blend's `paletteA`), so it carries no `palette` property and
    // stays a builder that emits its own CRGBPalette16.
    type: 'PaletteTransform',
    label: 'Palette Transform',
    category: 'color',
    subcategory: 'Palettes',
    inputs: [
      { id: 'paletteIn', label: 'Palette', dataType: 'palette' },
      { id: 'offset', label: 'Offset', dataType: 'float' },
      { id: 'brightness', label: 'Brightness', dataType: 'float' },
      { id: 'blackPoint', label: 'Black Point', dataType: 'float' },
      { id: 'reverse', label: 'Reverse', dataType: 'bool' },
    ],
    outputs: [{ id: 'palette', label: 'Palette', dataType: 'palette' }],
    propertyInputs: { offset: 'offset', brightness: 'brightness', blackPoint: 'blackPoint', reverse: 'reverse' },
    defaultExposedInputs: ['offset'],
    defaultProperties: { paletteIn: 'rainbow', reverse: false, offset: 0, blackPoint: 0, brightness: 1 },
  },
  {
    // An ordered bank of presets the author ships, stepped by Next/Previous and
    // wrapping at both ends — the palette answer to Pattern Collection.
    //
    // A *builder*, not a selector: it carries no `palette` property, so
    // `PALETTE_BUILDER_NODE_TYPES` derives that on its own and downstream nodes
    // reference its generated `pal_<id>` rather than one preset constant. That
    // is what makes the bank cost what it holds — the generator names only the
    // presets ticked here, and `customPaletteDeclarationsCpp` declares only the
    // palettes a sketch names, at 48 bytes of RAM each.
    type: 'PaletteBank',
    label: 'Palette Bank',
    category: 'color',
    subcategory: 'Palettes',
    // `select` (Index) picks a position directly whenever it changes, wrapping
    // round the bank; Next and Previous step on from wherever it left the bank.
    inputs: [
      { id: 'next', label: 'Next', dataType: 'bool' },
      { id: 'previous', label: 'Previous', dataType: 'bool' },
      { id: 'select', label: 'Index', dataType: 'float' },
    ],
    propertyInputs: { select: 'select' },
    // A press, not a value — so a touch control minted on one of these is a
    // momentary Button rather than a latch. Declaring them here is what makes
    // the Touch node's add-control socket able to land on them at all;
    // `controllableInputsFor` reaches a port through a backing property or
    // through this list, and Next has no property behind it to find.
    actionInputs: ['next', 'previous'],
    // Declaring an action input takes the socket out of the always-drawn rows,
    // so both are exposed by default and the node looks exactly as it did.
    defaultExposedInputs: ['next', 'previous'],
    outputs: [
      { id: 'palette', label: 'Palette', dataType: 'palette' },
      { id: 'name', label: 'Name', dataType: 'string' },
      { id: 'index', label: 'Index', dataType: 'float' },
    ],
    // `blend` eases a change of palette in with FastLED's
    // nblendPaletteTowardPalette; 0 cuts straight across.
    defaultProperties: { palettes: [...PALETTE_BANK_DEFAULT_PALETTES], select: 0, blend: PALETTE_BANK_BLEND_DEFAULT },
  },
]

export const COLOR_DESCRIPTIONS: Record<string, string> = {
  GradientSampler: 'Samples a two-color gradient at t.',
  PaletteSampler: 'Samples a palette at t to a color.',
  PaletteSweep: 'Sweeps back and forth, or loops, through a palette at a set rate.',
  // color
  Color: 'A picked colour as a wireable Color output.',
  HueCycle: 'Cycles around the hue wheel at a rate measured in cycles per second.',
  HSVToRGB: 'Builds a colour from hue, saturation and brightness; hue in ° or 0–255.',
  RGBToHSV: 'Splits a colour into hue, saturation and brightness.',
  AdjustColor: 'Turns the hue of one colour and scales its saturation and brightness.',
  ColorTemperature: 'White point from a colour temperature: 1800 K candle to 9000 K sky.',
  HeatColor: 'FastLED HeatColor — a 0–1 heat value to a fire-ramp colour.',
  PaletteSelector: 'Outputs a named preset palette.',
  CustomPalette: 'Builds a palette from 2–8 colour stops you place along a strip.',
  PaletteFromImage: 'Extracts dominant colours from an uploaded Image into a 16-stop palette.',
  Poline: 'Smooth poline palette through three anchor colours.',
  HarmonyPalette: 'Palette of colour-wheel harmony hues around a base hue.',
  PaletteBlend: 'Interpolates between two palettes.',
  PaletteTransform: 'Reverses, rotates, deepens or dims a palette on its way to a pattern.',
  PaletteBank: 'An ordered bank of palettes Next/Previous steps through, blending between them.',
}
