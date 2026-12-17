// Where the controller sits on the physical assembly diagram: its render,
// its pads, and the points wires land on.
import type { PhysicalBoardProfile } from '../../build/boards/boardProfiles'
import { customBoardGeometry, customBoardPowerPad, type CustomBoardGeometry, type CustomBoardPad } from '../../build/boards/customBoardGeometry'
import type { PhysicalDiagramConnection } from './signalPresentation'

/**
 * A photoreal board render plus the header geometry needed to land a terminal
 * on the right pad.
 *
 * Pad positions are measured in the artwork's own pixel space and mapped onto
 * the diagram box, so the two can't drift apart. Keep the box's aspect ratio
 * close to `sourceWidth / sourceHeight` — the <image> uses `xMidYMid meet`, so
 * a mismatch letterboxes the render inside the box and shifts every pad off
 * its dot (the bug the microphone module had).
 */
interface ControllerRenderSpec {
  href: string
  /** The coordinate space the pad measurements below were taken in. Only its
   *  aspect ratio matters — every mapping is a ratio — so resizing the asset
   *  doesn't invalidate the measurements as long as the aspect is preserved. */
  sourceWidth: number
  sourceHeight: number
  /**
   * Real-world width the *whole image* spans, transparent margin included.
   *
   * This is what sizes the board on the sheet, so a XIAO and a Mega no longer
   * draw the same width on a diagram whose whole job is physical assembly.
   * Derive it the same way for every board so the relative sizes stay honest:
   * `visibleWidthMm * imageWidthPx / alphaContentWidthPx`, where the visible
   * width is the PCB's own width unless something overhangs it. All four
   * renders crop to 790 of 800 px, so this is the board width plus the 10 px
   * of transparent margin.
   */
  imageWidthMm: number
  /** Header geometry in source pixels: rail x, and first/last pad centre y. */
  leftPinX: number
  rightPinX: number
  firstPinY: number
  lastPinY: number
  /** Pads per rail, and the anchor id prefixes the board profile uses. */
  pinsPerRail: number
  /**
   * Drilled-hole radius in source pixels, measured from the render's
   * transparency (area-equivalent radius of the see-through hole). A terminal
   * is coloured at this size so the plated ring stays visible around it.
   */
  holeRadiusPx: number
  leftPrefix: string
  rightPrefix: string
  /** Exact points for boards whose external connections do not form two
   *  straight, evenly spaced header rails. These win over rail interpolation. */
  anchorPoints?: Record<string, { x: number; y: number; side: 'left' | 'right' }>
  /** False for a large controller assembly that must fit this fixed sheet slot
   *  without shrinking every compact development board in the catalogue. */
  establishesScale?: boolean
  /** Anchor ids carrying the shared rails, plus the USB inlet in source pixels,
   *  absent on a board with no USB. */
  // A board with no 3.3 V pad (the 5 V Pro Micro) names no `v3v3` anchor and
  // so offers no 3V3 rail stub.
  powerAnchors: { v3v3?: string; ground: string }
  usbPoint?: { x: number; y: number }
  /** Caption drawn under the render. */
  shortLabel: string
  /**
   * A bottom-view render in the same pixel frame as the top one, the board
   * flipped over its long axis so USB stays at the bottom, with the underside
   * pads measured on it. Such a board sits at the slot's left edge, and the
   * view is drawn as a smaller inset beside it when a wire lands on one of
   * these pads.
   */
  underside?: { href: string; anchorPoints: Record<string, { x: number; y: number }> }
}

/** Where the underside inset sits on the sheet. */
export interface ControllerUnderside {
  href: string
  anchorPoints: Record<string, { x: number; y: number }>
  x: number
  y: number
  width: number
  height: number
}

/** A spec plus the sheet geometry derived from it. */
export type ControllerRender = Omit<ControllerRenderSpec, 'underside'> & {
  x: number
  y: number
  width: number
  height: number
  underside?: ControllerUnderside
}

/**
 * A board's render, the same drilled image the Hardware tab and pinout popup
 * show. The diagram once bundled its own copies, which missed the pass that
 * made every through-hole a real hole and kept painted discs on five boards.
 * Those were 800 px wide and these are 700, so every figure in the specs below
 * stays in the 800 px space it was measured in: only ratios reach the sheet.
 */
function boardRenderSrc(profileId: string) {
  return `/boards/${profileId}.webp`
}

function boardUndersideSrc(profileId: string) {
  return `/boards/${profileId}-bottom.webp`
}

/** Exact points for one straight rail whose pads are not evenly spaced. */
function railAnchorPoints(side: 'left' | 'right', x: number, ys: readonly number[], prefix: string = side) {
  return Object.fromEntries(ys.map((y, index) => [`${prefix}-${index + 1}`, { x, y, side }]))
}

const CONTROLLER_SPECS: Record<string, ControllerRenderSpec> = {
  // Header geometry from the render package, independently checked here: 22 + 22
  // rails on a 78.8px pitch sharing rows, rail centres symmetric about the image
  // (45.400 + 754.600 = 800). 25.7215 mm = Espressif's 25.40 mm PCB width over
  // alpha bounds 5..794 of an 800px render — and that scale reproduces the
  // drawing's 70.74 mm overall length to 0.04 mm, so the model is dimensionally
  // true, not just proportionally plausible.
  'espressif-esp32-s3-devkitc-1': {
    href: boardRenderSrc('espressif-esp32-s3-devkitc-1'),
    sourceWidth: 800, sourceHeight: 2199, imageWidthMm: 25.7215,
    leftPinX: 45.400, rightPinX: 754.600, firstPinY: 45.783, lastPinY: 1700.583,
    pinsPerRail: 22, holeRadiusPx: 15.5, leftPrefix: 'j1', rightPrefix: 'j3',
    powerAnchors: { v3v3: 'j1-1', ground: 'j3-22' },
    // The UART port, not the native-USB one: that's the port this app's upload
    // path drives, so it's the one a builder will have a cable in. The rebuilt
    // model seats both receptacles 1.5 mm past the edge instead of 7.7 mm.
    usbPoint: { x: 164.22, y: 2000.271 },
    shortLabel: 'ESP32-S3 DevKitC-1',
  },
  // 20 + 20 rails. Pad rows are the model's own rail-label Y coordinates, which
  // the package states are exactly its plated-hole centres, and the rail X came
  // out of the model geometry symmetric to four decimals (55.7763 + 744.2237).
  // Scale is the render camera's orthographic width, so it needs no image
  // measurement at all.
  'lolin-s3-40pin-dual-usbc': {
    href: boardRenderSrc('lolin-s3-40pin-dual-usbc'),
    sourceWidth: 800, sourceHeight: 2262, imageWidthMm: 26.1458,
    leftPinX: 55.7763, rightPinX: 744.2237, firstPinY: 211.8, lastPinY: 1955.8,
    pinsPerRail: 20, holeRadiusPx: 10.7, leftPrefix: 'left', rightPrefix: 'right',
    powerAnchors: { v3v3: 'left-1', ground: 'right-1' },
    // The UART port on the right, not the OTG port on the left; 1.7 mm further
    // onto the board since the rebuild.
    usbPoint: { x: 560, y: 2127.984 },
    shortLabel: 'LOLIN S3',
  },
  // 7 + 7 rails on a 111.817px pitch, supplied with the render and checked
  // here: pad rows land on real rings and the rail centres sum to exactly 800.0.
  // The four expansion pads are on the underside and so have no top-down
  // position; they fall back to the generic terminal column.
  'seeed-xiao-esp32s3': {
    href: boardRenderSrc('seeed-xiao-esp32s3'),
    sourceWidth: 800, sourceHeight: 1046, imageWidthMm: 18.1266,
    leftPinX: 64.5497, rightPinX: 735.4503, firstPinY: 134.943, lastPinY: 805.8435,
    pinsPerRail: 7, holeRadiusPx: 14.5, leftPrefix: 'left', rightPrefix: 'right',
    // This board has exactly one 3V3 and one GND, adjacent on the left rail.
    powerAnchors: { v3v3: 'left-5', ground: 'left-6' },
    usbPoint: { x: 400, y: 1029.477 },
    shortLabel: 'XIAO ESP32S3',
  },
  // 22 + 22 rails on a 71.475px pitch sharing rows. Geometry is now projected
  // from the model's own 2.54 mm pad grid through the render camera rather than
  // detected from pixels, so it supersedes the values measured here earlier —
  // the rail centres land symmetric to four decimal places (83.4285 + 716.5715).
  'generic-esp32-s3-n16r8-44pin-dual-usbc': {
    href: boardRenderSrc('generic-esp32-s3-n16r8-44pin-dual-usbc'),
    sourceWidth: 800, sourceHeight: 1886, imageWidthMm: 28.3544,
    leftPinX: 83.4285, rightPinX: 716.5715, firstPinY: 147.7725, lastPinY: 1648.7433,
    pinsPerRail: 22, holeRadiusPx: 13.9, leftPrefix: 'left', rightPrefix: 'right',
    // 3V3 tops the left rail and GND ends the right, so the two stubs leave
    // opposite edges and opposite ends of the board.
    powerAnchors: { v3v3: 'left-1', ground: 'right-22' },
    // The COM port: the one this app's upload path drives. Centre of its
    // receptacle, which the rebuild seats 2 mm further onto the board.
    usbPoint: { x: 253.674, y: 1774.53 },
    shortLabel: 'ESP32-S3 N16R8',
  },
  // 19 + 19 rails on a 71.536px pitch. Geometry projected from the model, and
  // internally consistent: the rail centres sum to exactly 800.0, and the
  // stated 24.10 mm rail separation puts the pad pitch at 2.54000 mm.
  'esp32-generic-devkit-38pin': {
    href: boardRenderSrc('esp32-generic-devkit-38pin'),
    sourceWidth: 800, sourceHeight: 1718, imageWidthMm: 28.2828,
    leftPinX: 60.6246, rightPinX: 739.3754, firstPinY: 137.7216, lastPinY: 1425.3767,
    pinsPerRail: 19, holeRadiusPx: 15.1, leftPrefix: 'left', rightPrefix: 'right',
    // Row 1 of each rail: 3V3 on the left, GND on the right, so the two stubs
    // leave opposite edges at the same height.
    powerAnchors: { v3v3: 'left-1', ground: 'right-1' },
    // The receptacle overhangs the edge by 1.1 mm, as a real one does, not 5.5.
    usbPoint: { x: 400, y: 1574.927 },
    shortLabel: 'ESP32 DevKit 38-pin',
  },
  // 15 + 15 rails on a 72.367px pitch sharing rows, rail centres symmetric
  // (60.879 + 739.121 = 800). 28.354 mm = 28 mm PCB over alpha bounds 5..794.
  'esp32-devkit-v1-30pin-esp32d': {
    href: boardRenderSrc('esp32-devkit-v1-30pin-esp32d'),
    sourceWidth: 800, sourceHeight: 1631, imageWidthMm: 28.354,
    leftPinX: 60.879, rightPinX: 739.121, firstPinY: 231.571, lastPinY: 1244.714,
    pinsPerRail: 15, holeRadiusPx: 14.0, leftPrefix: 'left', rightPrefix: 'right',
    // Both rails carry a GND pad (left-14 and right-14) on the same net; the
    // left one is used so the ground and 3V3 stubs leave opposite edges. On
    // the right rail they would be adjacent pads, close enough for the ground
    // symbol's bars to run into the 3V3 stub.
    powerAnchors: { v3v3: 'right-15', ground: 'left-14' },
    // Overhangs the edge by 1.1 mm since the rebuild, not 5.5.
    usbPoint: { x: 400, y: 1488.817 },
    shortLabel: 'ESP32 DevKit v1',
  },
  // The boards below are projected from their models' pad geometry through the
  // render camera, and each pad centre was checked against the centroid of its
  // see-through hole (within 1.4 px). imageWidthMm is the camera's
  // orthographic span over the render's aspect, which also reproduces the
  // 2.54 mm pitch.
  //
  // 8 + 8 castellated rails on a 111.134px pitch. 5V, GND and 3V3 are the
  // three left pads beside the USB-C, so the two stubs are adjacent, as on
  // the XIAO.
  'esp32-c3-super-mini': {
    href: boardRenderSrc('esp32-c3-super-mini'),
    sourceWidth: 800, sourceHeight: 1183, imageWidthMm: 18.2843,
    leftPinX: 66.5985, rightPinX: 733.4015, firstPinY: 109.8837, lastPinY: 887.8204,
    pinsPerRail: 8, holeRadiusPx: 21.0, leftPrefix: 'left', rightPrefix: 'right',
    powerAnchors: { v3v3: 'left-6', ground: 'left-7' },
    usbPoint: { x: 400, y: 1084.93 },
    shortLabel: 'ESP32-C3 Super Mini',
  },
  // 10 + 10 castellations at 2.54 mm and five interior through-holes, each
  // its own `inner-N` point. 5V, GND and 3V3 are the left pads beside USB-C.
  'esp32-c6-super-mini': {
    href: boardRenderSrc('esp32-c6-super-mini'),
    sourceWidth: 800, sourceHeight: 1310, imageWidthMm: 18.2741,
    leftPinX: 0, rightPinX: 0, firstPinY: 0, lastPinY: 1,
    pinsPerRail: 2, holeRadiusPx: 18.3, leftPrefix: 'left', rightPrefix: 'right',
    anchorPoints: {
      ...railAnchorPoints('left', 66.4134, [61.9206, 173.116, 284.312, 395.507, 506.703, 617.898, 729.094, 840.289, 951.485, 1062.68]),
      ...railAnchorPoints('right', 733.587, [61.9206, 173.116, 284.312, 395.507, 506.703, 617.898, 729.094, 840.289, 951.485, 1062.68]),
      // GPIO13
      'inner-1': { x: 185.489, y: 61.9206, side: 'left' },
      // GPIO12
      'inner-2': { x: 185.489, y: 173.116, side: 'left' },
      // GPIO22
      'inner-3': { x: 329.956, y: 212.078, side: 'left' },
      // GPIO21
      'inner-4': { x: 303.689, y: 282.123, side: 'left' },
      // GPIO23
      'inner-5': { x: 634.211, y: 260.234, side: 'right' },
    },
    powerAnchors: { v3v3: 'left-8', ground: 'left-9' },
    usbPoint: { x: 400, y: 1181.1 },
    shortLabel: 'ESP32-C6 Super Mini',
  },
  // 9 + 9 castellations at 2.54 mm and four interior through-holes, each
  // its own `inner-N` point. 5V, GND and 3V3 are the left pads beside USB-C.
  'esp32-h2-super-mini': {
    href: boardRenderSrc('esp32-h2-super-mini'),
    sourceWidth: 800, sourceHeight: 1222, imageWidthMm: 18.2741,
    leftPinX: 0, rightPinX: 0, firstPinY: 0, lastPinY: 1,
    pinsPerRail: 2, holeRadiusPx: 18.3, leftPrefix: 'left', rightPrefix: 'right',
    anchorPoints: {
      ...railAnchorPoints('left', 66.4133, [83.5872, 194.783, 305.978, 417.174, 528.37, 639.565, 750.761, 861.956, 973.152]),
      ...railAnchorPoints('right', 733.587, [83.5872, 194.783, 305.978, 417.174, 528.37, 639.565, 750.761, 861.956, 973.152]),
      // GPIO27
      'inner-1': { x: 639.464, y: 83.5872, side: 'right' },
      // GPIO26
      'inner-2': { x: 639.464, y: 194.783, side: 'right' },
      // GPIO25
      'inner-3': { x: 407.88, y: 223.676, side: 'right' },
      // GPIO22
      'inner-4': { x: 334.333, y: 224.552, side: 'left' },
    },
    powerAnchors: { v3v3: 'left-7', ground: 'left-8' },
    usbPoint: { x: 400, y: 1093.32 },
    shortLabel: 'ESP32-H2 Super Mini',
  },
  // Espressif's J1 and J3, 16 + 16 on a 78.8px pitch sharing rows.
  'esp32-c6-devkitc-1': {
    href: boardRenderSrc('esp32-c6-devkitc-1'),
    sourceWidth: 800, sourceHeight: 2027, imageWidthMm: 25.7867,
    leftPinX: 45.4, rightPinX: 754.6, firstPinY: 242.7958, lastPinY: 1424.7957,
    pinsPerRail: 16, holeRadiusPx: 15.5, leftPrefix: 'j1', rightPrefix: 'j3',
    // Row 1 of each header: the stubs leave opposite edges at the same height.
    powerAnchors: { v3v3: 'j1-1', ground: 'j3-1' },
    // The UART port, as on the S3 DevKitC-1: the one the upload path drives.
    usbPoint: { x: 151.811, y: 1868.589 },
    shortLabel: 'ESP32-C6 DevKitC-1',
  },
  // 8 + 8 rails 22.86 mm apart on a 78.184px pitch.
  'esp8266-lolin-d1-mini': {
    href: boardRenderSrc('esp8266-lolin-d1-mini'),
    sourceWidth: 800, sourceHeight: 1249, imageWidthMm: 25.9898,
    leftPinX: 48.1703, rightPinX: 751.8297, firstPinY: 244.6517, lastPinY: 791.9423,
    pinsPerRail: 8, holeRadiusPx: 15.3, leftPrefix: 'left', rightPrefix: 'right',
    // 3V3 ends the left rail and GND is next to last on the right.
    powerAnchors: { v3v3: 'left-8', ground: 'right-7' },
    usbPoint: { x: 400, y: 1095.138 },
    shortLabel: 'LOLIN D1 Mini',
  },
  // 20 + 20 on a 95.310px pitch: pins 21-40 down the left, 20-1 down the right.
  'raspberry-pi-pico-w': {
    href: boardRenderSrc('raspberry-pi-pico-w'),
    sourceWidth: 800, sourceHeight: 2126, imageWidthMm: 21.3211,
    leftPinX: 0, rightPinX: 0, firstPinY: 0, lastPinY: 1,
    pinsPerRail: 2, holeRadiusPx: 18.37, leftPrefix: 'left', rightPrefix: 'right',
    anchorPoints: {
      'left-1': { x: 66.6446, y: 57.8774, side: 'left' },
      'left-2': { x: 66.4425, y: 153.056, side: 'left' },
      'left-3': { x: 66.3841, y: 248.397, side: 'left' },
      'left-4': { x: 66.4379, y: 343.765, side: 'left' },
      'left-5': { x: 66.4376, y: 439.031, side: 'left' },
      'left-6': { x: 66.3945, y: 534.306, side: 'left' },
      'left-7': { x: 66.4255, y: 629.709, side: 'left' },
      'left-8': { x: 66.4225, y: 725, side: 'left' },
      'left-9': { x: 66.4255, y: 820.291, side: 'left' },
      'left-10': { x: 66.3604, y: 915.64, side: 'left' },
      'left-11': { x: 66.4425, y: 1010.94, side: 'left' },
      'left-12': { x: 66.4567, y: 1106.22, side: 'left' },
      'left-13': { x: 66.3763, y: 1201.53, side: 'left' },
      'left-14': { x: 66.4217, y: 1296.88, side: 'left' },
      'left-15': { x: 66.4217, y: 1392.12, side: 'left' },
      'left-16': { x: 66.3847, y: 1487.47, side: 'left' },
      'left-17': { x: 66.4397, y: 1582.78, side: 'left' },
      'left-18': { x: 66.4425, y: 1678.06, side: 'left' },
      'left-19': { x: 66.3775, y: 1773.36, side: 'left' },
      'left-20': { x: 66.6242, y: 1868.63, side: 'left' },
      'right-1': { x: 733.344, y: 57.8643, side: 'right' },
      'right-2': { x: 733.558, y: 153.056, side: 'right' },
      'right-3': { x: 733.605, y: 248.41, side: 'right' },
      'right-4': { x: 733.562, y: 343.765, side: 'right' },
      'right-5': { x: 733.562, y: 439.031, side: 'right' },
      'right-6': { x: 733.604, y: 534.317, side: 'right' },
      'right-7': { x: 733.574, y: 629.709, side: 'right' },
      'right-8': { x: 733.577, y: 725, side: 'right' },
      'right-9': { x: 733.574, y: 820.291, side: 'right' },
      'right-10': { x: 733.64, y: 915.64, side: 'right' },
      'right-11': { x: 733.558, y: 1010.94, side: 'right' },
      'right-12': { x: 733.544, y: 1106.21, side: 'right' },
      'right-13': { x: 733.628, y: 1201.52, side: 'right' },
      'right-14': { x: 733.578, y: 1296.88, side: 'right' },
      'right-15': { x: 733.578, y: 1392.12, side: 'right' },
      'right-16': { x: 733.619, y: 1487.47, side: 'right' },
      'right-17': { x: 733.544, y: 1582.79, side: 'right' },
      'right-18': { x: 733.558, y: 1678.06, side: 'right' },
      'right-19': { x: 733.64, y: 1773.36, side: 'right' },
      'right-20': { x: 733.374, y: 1868.63, side: 'right' },
    },
    // 3V3(OUT) is on the left; the ground comes from the right rail so the
    // two stubs leave opposite edges.
    powerAnchors: { v3v3: 'left-16', ground: 'right-17' },
    usbPoint: { x: 400, y: 1968.9 },
    shortLabel: 'Pico W',
  },
  // The Pico 2 and Pico 2 W share the Pico W's footprint and pad positions.
  'raspberry-pi-pico-2': {
    href: boardRenderSrc('raspberry-pi-pico-2'),
    sourceWidth: 800, sourceHeight: 2126, imageWidthMm: 21.3211,
    leftPinX: 0, rightPinX: 0, firstPinY: 0, lastPinY: 1,
    pinsPerRail: 2, holeRadiusPx: 18.37, leftPrefix: 'left', rightPrefix: 'right',
    anchorPoints: {
      'left-1': { x: 66.6446, y: 57.8774, side: 'left' },
      'left-2': { x: 66.4425, y: 153.056, side: 'left' },
      'left-3': { x: 66.3841, y: 248.397, side: 'left' },
      'left-4': { x: 66.4379, y: 343.765, side: 'left' },
      'left-5': { x: 66.4376, y: 439.031, side: 'left' },
      'left-6': { x: 66.3945, y: 534.306, side: 'left' },
      'left-7': { x: 66.4255, y: 629.709, side: 'left' },
      'left-8': { x: 66.4225, y: 725, side: 'left' },
      'left-9': { x: 66.4255, y: 820.291, side: 'left' },
      'left-10': { x: 66.3604, y: 915.64, side: 'left' },
      'left-11': { x: 66.4425, y: 1010.94, side: 'left' },
      'left-12': { x: 66.4567, y: 1106.22, side: 'left' },
      'left-13': { x: 66.3763, y: 1201.53, side: 'left' },
      'left-14': { x: 66.4217, y: 1296.88, side: 'left' },
      'left-15': { x: 66.4217, y: 1392.12, side: 'left' },
      'left-16': { x: 66.3847, y: 1487.47, side: 'left' },
      'left-17': { x: 66.4397, y: 1582.78, side: 'left' },
      'left-18': { x: 66.4425, y: 1678.06, side: 'left' },
      'left-19': { x: 66.3775, y: 1773.36, side: 'left' },
      'left-20': { x: 66.6242, y: 1868.63, side: 'left' },
      'right-1': { x: 733.344, y: 57.8643, side: 'right' },
      'right-2': { x: 733.558, y: 153.056, side: 'right' },
      'right-3': { x: 733.605, y: 248.41, side: 'right' },
      'right-4': { x: 733.562, y: 343.765, side: 'right' },
      'right-5': { x: 733.562, y: 439.031, side: 'right' },
      'right-6': { x: 733.604, y: 534.317, side: 'right' },
      'right-7': { x: 733.574, y: 629.709, side: 'right' },
      'right-8': { x: 733.57, y: 724.984, side: 'right' },
      'right-9': { x: 733.574, y: 820.291, side: 'right' },
      'right-10': { x: 733.64, y: 915.64, side: 'right' },
      'right-11': { x: 733.558, y: 1010.94, side: 'right' },
      'right-12': { x: 733.544, y: 1106.21, side: 'right' },
      'right-13': { x: 733.628, y: 1201.52, side: 'right' },
      'right-14': { x: 733.578, y: 1296.88, side: 'right' },
      'right-15': { x: 733.578, y: 1392.12, side: 'right' },
      'right-16': { x: 733.619, y: 1487.47, side: 'right' },
      'right-17': { x: 733.544, y: 1582.79, side: 'right' },
      'right-18': { x: 733.558, y: 1678.06, side: 'right' },
      'right-19': { x: 733.64, y: 1773.36, side: 'right' },
      'right-20': { x: 733.374, y: 1868.63, side: 'right' },
    },
    powerAnchors: { v3v3: 'left-16', ground: 'right-17' },
    usbPoint: { x: 400, y: 1968.9 },
    shortLabel: 'Pico 2',
  },
  'raspberry-pi-pico-2-w': {
    href: boardRenderSrc('raspberry-pi-pico-2-w'),
    sourceWidth: 800, sourceHeight: 2126, imageWidthMm: 21.3211,
    leftPinX: 0, rightPinX: 0, firstPinY: 0, lastPinY: 1,
    pinsPerRail: 2, holeRadiusPx: 18.37, leftPrefix: 'left', rightPrefix: 'right',
    anchorPoints: {
      'left-1': { x: 66.6446, y: 57.8774, side: 'left' },
      'left-2': { x: 66.4425, y: 153.056, side: 'left' },
      'left-3': { x: 66.3841, y: 248.397, side: 'left' },
      'left-4': { x: 66.4379, y: 343.765, side: 'left' },
      'left-5': { x: 66.4376, y: 439.031, side: 'left' },
      'left-6': { x: 66.3945, y: 534.306, side: 'left' },
      'left-7': { x: 66.4255, y: 629.709, side: 'left' },
      'left-8': { x: 66.4225, y: 725, side: 'left' },
      'left-9': { x: 66.4255, y: 820.291, side: 'left' },
      'left-10': { x: 66.3604, y: 915.64, side: 'left' },
      'left-11': { x: 66.4425, y: 1010.94, side: 'left' },
      'left-12': { x: 66.4567, y: 1106.22, side: 'left' },
      'left-13': { x: 66.3763, y: 1201.53, side: 'left' },
      'left-14': { x: 66.4217, y: 1296.88, side: 'left' },
      'left-15': { x: 66.4217, y: 1392.12, side: 'left' },
      'left-16': { x: 66.3847, y: 1487.47, side: 'left' },
      'left-17': { x: 66.4397, y: 1582.78, side: 'left' },
      'left-18': { x: 66.4425, y: 1678.06, side: 'left' },
      'left-19': { x: 66.3775, y: 1773.36, side: 'left' },
      'left-20': { x: 66.6242, y: 1868.63, side: 'left' },
      'right-1': { x: 733.344, y: 57.8643, side: 'right' },
      'right-2': { x: 733.558, y: 153.056, side: 'right' },
      'right-3': { x: 733.605, y: 248.41, side: 'right' },
      'right-4': { x: 733.562, y: 343.765, side: 'right' },
      'right-5': { x: 733.562, y: 439.031, side: 'right' },
      'right-6': { x: 733.604, y: 534.317, side: 'right' },
      'right-7': { x: 733.574, y: 629.709, side: 'right' },
      'right-8': { x: 733.577, y: 725, side: 'right' },
      'right-9': { x: 733.574, y: 820.291, side: 'right' },
      'right-10': { x: 733.64, y: 915.64, side: 'right' },
      'right-11': { x: 733.558, y: 1010.94, side: 'right' },
      'right-12': { x: 733.544, y: 1106.21, side: 'right' },
      'right-13': { x: 733.628, y: 1201.52, side: 'right' },
      'right-14': { x: 733.578, y: 1296.88, side: 'right' },
      'right-15': { x: 733.578, y: 1392.12, side: 'right' },
      'right-16': { x: 733.619, y: 1487.47, side: 'right' },
      'right-17': { x: 733.544, y: 1582.79, side: 'right' },
      'right-18': { x: 733.558, y: 1678.06, side: 'right' },
      'right-19': { x: 733.64, y: 1773.36, side: 'right' },
      'right-20': { x: 733.374, y: 1868.63, side: 'right' },
    },
    powerAnchors: { v3v3: 'left-16', ground: 'right-17' },
    usbPoint: { x: 400, y: 1968.9 },
    shortLabel: 'Pico 2 W',
  },
  // 24 + 24 on a 112.571px pitch.
  'teensy-4-1': {
    href: boardRenderSrc('teensy-4-1'),
    sourceWidth: 800, sourceHeight: 2938, imageWidthMm: 18.0538,
    leftPinX: 0, rightPinX: 0, firstPinY: 0, lastPinY: 1,
    pinsPerRail: 2, holeRadiusPx: 21.68, leftPrefix: 'left', rightPrefix: 'right',
    anchorPoints: {
      'left-1': { x: 62.3623, y: 62.5068, side: 'left' },
      'left-2': { x: 62.3131, y: 175.109, side: 'left' },
      'left-3': { x: 62.3333, y: 287.621, side: 'left' },
      'left-4': { x: 62.3184, y: 400.247, side: 'left' },
      'left-5': { x: 62.307, y: 512.762, side: 'left' },
      'left-6': { x: 62.3506, y: 625.426, side: 'left' },
      'left-7': { x: 62.3127, y: 737.946, side: 'left' },
      'left-8': { x: 62.3753, y: 850.5, side: 'left' },
      'left-9': { x: 62.3, y: 963.121, side: 'left' },
      'left-10': { x: 62.3069, y: 1075.62, side: 'left' },
      'left-11': { x: 62.3184, y: 1188.25, side: 'left' },
      'left-12': { x: 62.307, y: 1300.76, side: 'left' },
      'left-13': { x: 62.3575, y: 1413.44, side: 'left' },
      'left-14': { x: 62.2881, y: 1525.96, side: 'left' },
      'left-15': { x: 62.3753, y: 1638.5, side: 'left' },
      'left-16': { x: 62.2942, y: 1751.09, side: 'left' },
      'left-17': { x: 62.3347, y: 1863.63, side: 'left' },
      'left-18': { x: 62.3184, y: 1976.25, side: 'left' },
      'left-19': { x: 62.3072, y: 2088.78, side: 'left' },
      'left-20': { x: 62.3575, y: 2201.44, side: 'left' },
      'left-21': { x: 62.3112, y: 2313.93, side: 'left' },
      'left-22': { x: 62.3623, y: 2426.51, side: 'left' },
      'left-23': { x: 62.2902, y: 2538.83, side: 'left' },
      'left-24': { x: 62.3333, y: 2651.62, side: 'left' },
      'right-1': { x: 737.625, y: 62.5, side: 'right' },
      'right-2': { x: 737.674, y: 175.346, side: 'right' },
      'right-3': { x: 737.68, y: 287.615, side: 'right' },
      'right-4': { x: 737.672, y: 400.259, side: 'right' },
      'right-5': { x: 737.693, y: 512.762, side: 'right' },
      'right-6': { x: 737.649, y: 625.426, side: 'right' },
      'right-7': { x: 737.702, y: 737.949, side: 'right' },
      'right-8': { x: 737.625, y: 850.5, side: 'right' },
      'right-9': { x: 737.701, y: 963.106, side: 'right' },
      'right-10': { x: 737.667, y: 1075.62, side: 'right' },
      'right-11': { x: 737.672, y: 1188.26, side: 'right' },
      'right-12': { x: 737.693, y: 1300.76, side: 'right' },
      'right-13': { x: 737.674, y: 1413.41, side: 'right' },
      'right-14': { x: 737.704, y: 1525.96, side: 'right' },
      'right-15': { x: 737.625, y: 1638.5, side: 'right' },
      'right-16': { x: 737.687, y: 1751.11, side: 'right' },
      'right-17': { x: 737.679, y: 1863.63, side: 'right' },
      'right-18': { x: 737.694, y: 1976.26, side: 'right' },
      'right-19': { x: 737.693, y: 2088.76, side: 'right' },
      'right-20': { x: 737.649, y: 2201.43, side: 'right' },
      'right-21': { x: 737.704, y: 2313.96, side: 'right' },
      'right-22': { x: 737.638, y: 2426.51, side: 'right' },
      'right-23': { x: 737.701, y: 2539.11, side: 'right' },
      'right-24': { x: 737.665, y: 2651.63, side: 'right' },
    },
    powerAnchors: { v3v3: 'left-22', ground: 'right-24' },
    usbPoint: { x: 400, y: 2758.91 },
    shortLabel: 'Teensy 4.1',
    underside: {
      href: boardUndersideSrc('teensy-4-1'),
      // Measured on the bottom render: the QSPI pads of the upper footprint,
      // where a single PSRAM chip goes, and the lower one's chip select, 51.
      anchorPoints: {
        'under-48': { x: 269.4, y: 43.0 },
        'under-49': { x: 269.5, y: 99.0 },
        'under-50': { x: 269.5, y: 155.1 },
        'under-51': { x: 250.2, y: 347.8 },
        'under-52': { x: 529.6, y: 213.3 },
        'under-53': { x: 529.6, y: 157.0 },
        'under-54': { x: 529.5, y: 100.5 },
      },
    },
  },
  // 15 + 15 on a 111.195px pitch, the Nano footprint: JP2 down the left from
  // D1/TX, JP1 down the right from VIN.
  'arduino-nano-esp32': {
    href: boardRenderSrc('arduino-nano-esp32'),
    sourceWidth: 800, sourceHeight: 2061, imageWidthMm: 18.2741,
    leftPinX: 66.4134, rightPinX: 733.5866, firstPinY: 217.4788, lastPinY: 1774.2166,
    pinsPerRail: 15, holeRadiusPx: 21.3, leftPrefix: 'left', rightPrefix: 'right',
    // 3V3 is next to last on the right; the ground comes from the left rail
    // so the two stubs leave opposite edges.
    powerAnchors: { v3v3: 'right-14', ground: 'left-4' },
    usbPoint: { x: 400, y: 2054.526 },
    shortLabel: 'Nano ESP32',
  },
  // 13 + 13 on an 80.061px pitch, rails 22.86 mm apart. No USB: the RJ45
  // overhangs the bottom edge, and the board is powered through its 5V pad.
  'wt32-eth01': {
    href: boardRenderSrc('wt32-eth01'),
    sourceWidth: 800, sourceHeight: 1896, imageWidthMm: 25.3807,
    leftPinX: 39.7264, rightPinX: 760.2736, firstPinY: 280.564, lastPinY: 1241.2936,
    pinsPerRail: 13, holeRadiusPx: 15.4, leftPrefix: 'left', rightPrefix: 'right',
    powerAnchors: { v3v3: 'left-10', ground: 'right-13' },
    shortLabel: 'WT32-ETH01',
  },
  // The v1.0.5 boards below come from each package's measuredPixelGeometry,
  // and every pad centre was checked against the centroid of its see-through
  // hole in the source render (within 1.5 px). imageWidthMm is 800 px over the
  // render's own 2.54 mm pitch. usbPoint is the receptacle mouth, which is the
  // lowest opaque row of the render at that x.
  //
  // 15 + 15 on a 111.196px pitch, the Nano footprint shared with the Nano ESP32.
  'arduino-nano-classic': {
    href: boardRenderSrc('arduino-nano-classic'),
    sourceWidth: 800, sourceHeight: 2209, imageWidthMm: 18.2741,
    leftPinX: 66.4134, rightPinX: 733.5866, firstPinY: 212.6788, lastPinY: 1769.4166,
    pinsPerRail: 15, holeRadiusPx: 21.8, leftPrefix: 'left', rightPrefix: 'right',
    powerAnchors: { v3v3: 'right-14', ground: 'left-4' },
    usbPoint: { x: 400, y: 2027.837 },
    shortLabel: 'Arduino Nano',
  },
  // Espressif's J2 and J3, 19 + 19: the same model geometry as the generic
  // 38-pin board.
  'espressif-esp32-devkitc-v4-38pin': {
    href: boardRenderSrc('espressif-esp32-devkitc-v4-38pin'),
    sourceWidth: 800, sourceHeight: 1718, imageWidthMm: 28.2828,
    leftPinX: 60.6246, rightPinX: 739.3754, firstPinY: 137.7216, lastPinY: 1425.3767,
    pinsPerRail: 19, holeRadiusPx: 14.0, leftPrefix: 'left', rightPrefix: 'right',
    powerAnchors: { v3v3: 'left-1', ground: 'right-1' },
    usbPoint: { x: 400, y: 1626.749 },
    shortLabel: 'ESP32-DevKitC V4',
  },
  // 20 + 20 on a 95.310px pitch: the Pico W's header and render geometry.
  'raspberry-pi-pico': {
    href: boardRenderSrc('raspberry-pi-pico'),
    sourceWidth: 800, sourceHeight: 2126, imageWidthMm: 21.3211,
    leftPinX: 0, rightPinX: 0, firstPinY: 0, lastPinY: 1,
    pinsPerRail: 2, holeRadiusPx: 18.37, leftPrefix: 'left', rightPrefix: 'right',
    anchorPoints: {
      'left-1': { x: 66.6446, y: 57.8774, side: 'left' },
      'left-2': { x: 66.4425, y: 153.056, side: 'left' },
      'left-3': { x: 66.3841, y: 248.397, side: 'left' },
      'left-4': { x: 66.4379, y: 343.765, side: 'left' },
      'left-5': { x: 66.4376, y: 439.031, side: 'left' },
      'left-6': { x: 66.3945, y: 534.306, side: 'left' },
      'left-7': { x: 66.4255, y: 629.709, side: 'left' },
      'left-8': { x: 66.4225, y: 725, side: 'left' },
      'left-9': { x: 66.4255, y: 820.291, side: 'left' },
      'left-10': { x: 66.3604, y: 915.64, side: 'left' },
      'left-11': { x: 66.4425, y: 1010.94, side: 'left' },
      'left-12': { x: 66.4567, y: 1106.22, side: 'left' },
      'left-13': { x: 66.3763, y: 1201.53, side: 'left' },
      'left-14': { x: 66.4217, y: 1296.88, side: 'left' },
      'left-15': { x: 66.4217, y: 1392.12, side: 'left' },
      'left-16': { x: 66.3847, y: 1487.47, side: 'left' },
      'left-17': { x: 66.4397, y: 1582.78, side: 'left' },
      'left-18': { x: 66.4425, y: 1678.06, side: 'left' },
      'left-19': { x: 66.3775, y: 1773.36, side: 'left' },
      'left-20': { x: 66.6242, y: 1868.63, side: 'left' },
      'right-1': { x: 733.344, y: 57.8643, side: 'right' },
      'right-2': { x: 733.558, y: 153.056, side: 'right' },
      'right-3': { x: 733.605, y: 248.41, side: 'right' },
      'right-4': { x: 733.562, y: 343.765, side: 'right' },
      'right-5': { x: 733.562, y: 439.031, side: 'right' },
      'right-6': { x: 733.604, y: 534.317, side: 'right' },
      'right-7': { x: 733.574, y: 629.709, side: 'right' },
      'right-8': { x: 733.57, y: 724.984, side: 'right' },
      'right-9': { x: 733.574, y: 820.291, side: 'right' },
      'right-10': { x: 733.64, y: 915.64, side: 'right' },
      'right-11': { x: 733.558, y: 1010.94, side: 'right' },
      'right-12': { x: 733.544, y: 1106.21, side: 'right' },
      'right-13': { x: 733.628, y: 1201.52, side: 'right' },
      'right-14': { x: 733.578, y: 1296.88, side: 'right' },
      'right-15': { x: 733.578, y: 1392.12, side: 'right' },
      'right-16': { x: 733.619, y: 1487.47, side: 'right' },
      'right-17': { x: 733.544, y: 1582.79, side: 'right' },
      'right-18': { x: 733.558, y: 1678.06, side: 'right' },
      'right-19': { x: 733.64, y: 1773.36, side: 'right' },
      'right-20': { x: 733.374, y: 1868.63, side: 'right' },
    },
    powerAnchors: { v3v3: 'left-16', ground: 'right-17' },
    usbPoint: { x: 400, y: 1968.9 },
    shortLabel: 'Pico',
  },
  // 14 + 14 on a 112.571px pitch, the Teensy 4.1's pitch and rail spacing.
  'teensy-4-0': {
    href: boardRenderSrc('teensy-4-0'),
    sourceWidth: 800, sourceHeight: 1812, imageWidthMm: 18.054,
    leftPinX: 0, rightPinX: 0, firstPinY: 0, lastPinY: 1,
    pinsPerRail: 2, holeRadiusPx: 21.67, leftPrefix: 'left', rightPrefix: 'right',
    anchorPoints: {
      'left-1': { x: 62.3273, y: 62.5939, side: 'left' },
      'left-2': { x: 62.2984, y: 174.949, side: 'left' },
      'left-3': { x: 62.3753, y: 287.5, side: 'left' },
      'left-4': { x: 62.2988, y: 400.106, side: 'left' },
      'left-5': { x: 62.3304, y: 512.605, side: 'left' },
      'left-6': { x: 62.3155, y: 625.267, side: 'left' },
      'left-7': { x: 62.307, y: 737.762, side: 'left' },
      'left-8': { x: 62.3506, y: 850.426, side: 'left' },
      'left-9': { x: 62.2984, y: 962.949, side: 'left' },
      'left-10': { x: 62.3753, y: 1075.5, side: 'left' },
      'left-11': { x: 62.2988, y: 1188.11, side: 'left' },
      'left-12': { x: 62.3333, y: 1300.62, side: 'left' },
      'left-13': { x: 62.2754, y: 1413, side: 'left' },
      'left-14': { x: 62.307, y: 1525.76, side: 'left' },
      'right-1': { x: 737.639, y: 62.4228, side: 'right' },
      'right-2': { x: 737.684, y: 175.228, side: 'right' },
      'right-3': { x: 737.625, y: 287.5, side: 'right' },
      'right-4': { x: 737.687, y: 400.109, side: 'right' },
      'right-5': { x: 737.693, y: 512.623, side: 'right' },
      'right-6': { x: 737.684, y: 625.267, side: 'right' },
      'right-7': { x: 737.693, y: 737.762, side: 'right' },
      'right-8': { x: 737.663, y: 850.42, side: 'right' },
      'right-9': { x: 737.702, y: 962.949, side: 'right' },
      'right-10': { x: 737.625, y: 1075.5, side: 'right' },
      'right-11': { x: 737.687, y: 1188.11, side: 'right' },
      'right-12': { x: 737.643, y: 1300.61, side: 'right' },
      'right-13': { x: 737.672, y: 1413.26, side: 'right' },
      'right-14': { x: 737.658, y: 1525.56, side: 'right' },
    },
    powerAnchors: { v3v3: 'left-12', ground: 'right-14' },
    usbPoint: { x: 400, y: 1633.06 },
    shortLabel: 'Teensy 4.0',
    underside: {
      href: boardUndersideSrc('teensy-4-0'),
      // Measured on the bottom render: pins 24-33 at the far end, the SD pads
      // 34-39 near USB (PJRC's back card).
      anchorPoints: {
        'under-24': { x: 624.9, y: 249.5 },
        'under-25': { x: 625.0, y: 436.4 },
        'under-26': { x: 512.0, y: 249.5 },
        'under-27': { x: 512.2, y: 435.9 },
        'under-28': { x: 399.6, y: 249.4 },
        'under-29': { x: 399.7, y: 435.7 },
        'under-30': { x: 287.0, y: 249.5 },
        'under-31': { x: 287.1, y: 436.0 },
        'under-32': { x: 174.1, y: 249.6 },
        'under-33': { x: 174.1, y: 436.4 },
        'under-34': { x: 558.7, y: 1177.6 },
        'under-35': { x: 514.3, y: 1177.6 },
        'under-36': { x: 425.8, y: 1177.6 },
        'under-37': { x: 337.0, y: 1177.6 },
        'under-38': { x: 292.7, y: 1177.5 },
        'under-39': { x: 248.2, y: 1177.8 },
      },
    },
  },
  // The LC and 3.2 packages share the Teensy 4.0's measured pad geometry.
  'teensy-lc': {
    href: boardRenderSrc('teensy-lc'),
    sourceWidth: 800, sourceHeight: 1812, imageWidthMm: 18.054,
    leftPinX: 0, rightPinX: 0, firstPinY: 0, lastPinY: 1,
    pinsPerRail: 2, holeRadiusPx: 21.67, leftPrefix: 'left', rightPrefix: 'right',
    anchorPoints: {
      'left-1': { x: 62.3273, y: 62.5939, side: 'left' },
      'left-2': { x: 62.2984, y: 174.949, side: 'left' },
      'left-3': { x: 62.3753, y: 287.5, side: 'left' },
      'left-4': { x: 62.2988, y: 400.106, side: 'left' },
      'left-5': { x: 62.3304, y: 512.605, side: 'left' },
      'left-6': { x: 62.3155, y: 625.267, side: 'left' },
      'left-7': { x: 62.307, y: 737.762, side: 'left' },
      'left-8': { x: 62.3506, y: 850.426, side: 'left' },
      'left-9': { x: 62.2984, y: 962.949, side: 'left' },
      'left-10': { x: 62.3753, y: 1075.5, side: 'left' },
      'left-11': { x: 62.2988, y: 1188.11, side: 'left' },
      'left-12': { x: 62.3333, y: 1300.62, side: 'left' },
      'left-13': { x: 62.2754, y: 1413, side: 'left' },
      'left-14': { x: 62.307, y: 1525.76, side: 'left' },
      'right-1': { x: 737.639, y: 62.4228, side: 'right' },
      'right-2': { x: 737.684, y: 175.228, side: 'right' },
      'right-3': { x: 737.625, y: 287.5, side: 'right' },
      'right-4': { x: 737.687, y: 400.109, side: 'right' },
      'right-5': { x: 737.693, y: 512.623, side: 'right' },
      'right-6': { x: 737.684, y: 625.267, side: 'right' },
      'right-7': { x: 737.693, y: 737.762, side: 'right' },
      'right-8': { x: 737.663, y: 850.42, side: 'right' },
      'right-9': { x: 737.702, y: 962.949, side: 'right' },
      'right-10': { x: 737.625, y: 1075.5, side: 'right' },
      'right-11': { x: 737.687, y: 1188.11, side: 'right' },
      'right-12': { x: 737.643, y: 1300.61, side: 'right' },
      'right-13': { x: 737.672, y: 1413.26, side: 'right' },
      'right-14': { x: 737.658, y: 1525.56, side: 'right' },
    },
    powerAnchors: { v3v3: 'left-12', ground: 'right-14' },
    usbPoint: { x: 400, y: 1633.06 },
    shortLabel: 'Teensy LC',
  },
  'teensy-3-2': {
    href: boardRenderSrc('teensy-3-2'),
    sourceWidth: 800, sourceHeight: 1812, imageWidthMm: 18.054,
    leftPinX: 0, rightPinX: 0, firstPinY: 0, lastPinY: 1,
    pinsPerRail: 2, holeRadiusPx: 21.67, leftPrefix: 'left', rightPrefix: 'right',
    anchorPoints: {
      'left-1': { x: 62.3273, y: 62.5939, side: 'left' },
      'left-2': { x: 62.2984, y: 174.949, side: 'left' },
      'left-3': { x: 62.3753, y: 287.5, side: 'left' },
      'left-4': { x: 62.2988, y: 400.106, side: 'left' },
      'left-5': { x: 62.3304, y: 512.605, side: 'left' },
      'left-6': { x: 62.3155, y: 625.267, side: 'left' },
      'left-7': { x: 62.307, y: 737.762, side: 'left' },
      'left-8': { x: 62.3506, y: 850.426, side: 'left' },
      'left-9': { x: 62.2984, y: 962.949, side: 'left' },
      'left-10': { x: 62.3753, y: 1075.5, side: 'left' },
      'left-11': { x: 62.2988, y: 1188.11, side: 'left' },
      'left-12': { x: 62.3333, y: 1300.62, side: 'left' },
      'left-13': { x: 62.2754, y: 1413, side: 'left' },
      'left-14': { x: 62.307, y: 1525.76, side: 'left' },
      'right-1': { x: 737.639, y: 62.4228, side: 'right' },
      'right-2': { x: 737.684, y: 175.228, side: 'right' },
      'right-3': { x: 737.625, y: 287.5, side: 'right' },
      'right-4': { x: 737.687, y: 400.109, side: 'right' },
      'right-5': { x: 737.693, y: 512.623, side: 'right' },
      'right-6': { x: 737.684, y: 625.267, side: 'right' },
      'right-7': { x: 737.693, y: 737.762, side: 'right' },
      'right-8': { x: 737.663, y: 850.42, side: 'right' },
      'right-9': { x: 737.702, y: 962.949, side: 'right' },
      'right-10': { x: 737.625, y: 1075.5, side: 'right' },
      'right-11': { x: 737.687, y: 1188.11, side: 'right' },
      'right-12': { x: 737.643, y: 1300.61, side: 'right' },
      'right-13': { x: 737.672, y: 1413.26, side: 'right' },
      'right-14': { x: 737.658, y: 1525.56, side: 'right' },
    },
    powerAnchors: { v3v3: 'left-12', ground: 'right-14' },
    usbPoint: { x: 400, y: 1633.06 },
    shortLabel: 'Teensy 3.2',
  },
  // Measured 2026-11-30 from the shipped renders' see-through pads after the
  // Feathers' 16-pin silkscreen and the Zero's shield headers were corrected.
  'adafruit-feather-m0-express': {
    href: boardRenderSrc('adafruit-feather-m0-express'),
    sourceWidth: 800, sourceHeight: 1630, imageWidthMm: 27.7052,
    leftPinX: 0, rightPinX: 0, firstPinY: 0, lastPinY: 1,
    pinsPerRail: 2, holeRadiusPx: 14.11, leftPrefix: 'left', rightPrefix: 'right',
    anchorPoints: {
      'left-1': { x: 170.301, y: 190.016, side: 'left' },
      'left-2': { x: 170.28, y: 263.171, side: 'left' },
      'left-3': { x: 170.324, y: 336.622, side: 'left' },
      'left-4': { x: 170.281, y: 409.978, side: 'left' },
      'left-5': { x: 170.309, y: 483.309, side: 'left' },
      'left-6': { x: 170.28, y: 556.778, side: 'left' },
      'left-7': { x: 170.268, y: 630.04, side: 'left' },
      'left-8': { x: 170.324, y: 703.423, side: 'left' },
      'left-9': { x: 170.281, y: 776.907, side: 'left' },
      'left-10': { x: 170.286, y: 850.111, side: 'left' },
      'left-11': { x: 170.324, y: 923.577, side: 'left' },
      'left-12': { x: 170.267, y: 996.793, side: 'left' },
      'right-1': { x: 757.242, y: 189.986, side: 'right' },
      'right-2': { x: 757.212, y: 263.153, side: 'right' },
      'right-3': { x: 757.26, y: 336.644, side: 'right' },
      'right-4': { x: 757.268, y: 409.96, side: 'right' },
      'right-5': { x: 757.222, y: 483.28, side: 'right' },
      'right-6': { x: 757.238, y: 556.794, side: 'right' },
      'right-7': { x: 757.268, y: 630.04, side: 'right' },
      'right-8': { x: 757.293, y: 703.455, side: 'right' },
      'right-9': { x: 757.245, y: 776.905, side: 'right' },
      'right-10': { x: 757.245, y: 850.095, side: 'right' },
      'right-11': { x: 757.265, y: 923.576, side: 'right' },
      'right-12': { x: 757.268, y: 996.96, side: 'right' },
      'right-13': { x: 757.222, y: 1070.22, side: 'right' },
      'right-14': { x: 757.226, y: 1143.75, side: 'right' },
      'right-15': { x: 757.268, y: 1217.04, side: 'right' },
      'right-16': { x: 757.265, y: 1290.25, side: 'right' },
    },
    establishesScale: false,
    powerAnchors: { v3v3: 'right-15', ground: 'right-1' },
    usbPoint: { x: 463.837, y: 1508.01 },
    shortLabel: 'Feather M0 Express',
  },
  'adafruit-feather-m4-express': {
    href: boardRenderSrc('adafruit-feather-m4-express'),
    sourceWidth: 800, sourceHeight: 1630, imageWidthMm: 27.7052,
    leftPinX: 0, rightPinX: 0, firstPinY: 0, lastPinY: 1,
    pinsPerRail: 2, holeRadiusPx: 14.11, leftPrefix: 'left', rightPrefix: 'right',
    anchorPoints: {
      'left-1': { x: 170.301, y: 190.016, side: 'left' },
      'left-2': { x: 170.28, y: 263.171, side: 'left' },
      'left-3': { x: 170.324, y: 336.622, side: 'left' },
      'left-4': { x: 170.281, y: 409.978, side: 'left' },
      'left-5': { x: 170.309, y: 483.309, side: 'left' },
      'left-6': { x: 170.28, y: 556.778, side: 'left' },
      'left-7': { x: 170.268, y: 630.04, side: 'left' },
      'left-8': { x: 170.324, y: 703.423, side: 'left' },
      'left-9': { x: 170.281, y: 776.907, side: 'left' },
      'left-10': { x: 170.286, y: 850.111, side: 'left' },
      'left-11': { x: 170.324, y: 923.577, side: 'left' },
      'left-12': { x: 170.267, y: 996.793, side: 'left' },
      'right-1': { x: 757.242, y: 189.986, side: 'right' },
      'right-2': { x: 757.212, y: 263.153, side: 'right' },
      'right-3': { x: 757.26, y: 336.644, side: 'right' },
      'right-4': { x: 757.268, y: 409.96, side: 'right' },
      'right-5': { x: 757.222, y: 483.28, side: 'right' },
      'right-6': { x: 757.238, y: 556.794, side: 'right' },
      'right-7': { x: 757.268, y: 630.04, side: 'right' },
      'right-8': { x: 757.293, y: 703.455, side: 'right' },
      'right-9': { x: 757.245, y: 776.905, side: 'right' },
      'right-10': { x: 757.245, y: 850.095, side: 'right' },
      'right-11': { x: 757.265, y: 923.576, side: 'right' },
      'right-12': { x: 757.268, y: 996.96, side: 'right' },
      'right-13': { x: 757.222, y: 1070.22, side: 'right' },
      'right-14': { x: 757.226, y: 1143.75, side: 'right' },
      'right-15': { x: 757.268, y: 1217.04, side: 'right' },
      'right-16': { x: 757.265, y: 1290.25, side: 'right' },
    },
    establishesScale: false,
    powerAnchors: { v3v3: 'right-15', ground: 'right-13' },
    usbPoint: { x: 463.837, y: 1508.01 },
    shortLabel: 'Feather M4 Express',
  },
  'adafruit-feather-nrf52840-express': {
    href: boardRenderSrc('adafruit-feather-nrf52840-express'),
    sourceWidth: 800, sourceHeight: 1630, imageWidthMm: 27.7052,
    leftPinX: 0, rightPinX: 0, firstPinY: 0, lastPinY: 1,
    pinsPerRail: 2, holeRadiusPx: 14.11, leftPrefix: 'left', rightPrefix: 'right',
    anchorPoints: {
      'left-1': { x: 170.301, y: 190.016, side: 'left' },
      'left-2': { x: 170.28, y: 263.171, side: 'left' },
      'left-3': { x: 170.324, y: 336.622, side: 'left' },
      'left-4': { x: 170.281, y: 409.978, side: 'left' },
      'left-5': { x: 170.309, y: 483.309, side: 'left' },
      'left-6': { x: 170.28, y: 556.778, side: 'left' },
      'left-7': { x: 170.268, y: 630.04, side: 'left' },
      'left-8': { x: 170.324, y: 703.423, side: 'left' },
      'left-9': { x: 170.281, y: 776.907, side: 'left' },
      'left-10': { x: 170.286, y: 850.111, side: 'left' },
      'left-11': { x: 170.324, y: 923.577, side: 'left' },
      'left-12': { x: 170.267, y: 996.793, side: 'left' },
      'right-1': { x: 757.242, y: 189.986, side: 'right' },
      'right-2': { x: 757.212, y: 263.153, side: 'right' },
      'right-3': { x: 757.26, y: 336.644, side: 'right' },
      'right-4': { x: 757.268, y: 409.96, side: 'right' },
      'right-5': { x: 757.222, y: 483.28, side: 'right' },
      'right-6': { x: 757.238, y: 556.794, side: 'right' },
      'right-7': { x: 757.268, y: 630.04, side: 'right' },
      'right-8': { x: 757.293, y: 703.455, side: 'right' },
      'right-9': { x: 757.245, y: 776.905, side: 'right' },
      'right-10': { x: 757.245, y: 850.095, side: 'right' },
      'right-11': { x: 757.265, y: 923.576, side: 'right' },
      'right-12': { x: 757.268, y: 996.96, side: 'right' },
      'right-13': { x: 757.222, y: 1070.22, side: 'right' },
      'right-14': { x: 757.226, y: 1143.75, side: 'right' },
      'right-15': { x: 757.268, y: 1217.04, side: 'right' },
      'right-16': { x: 757.265, y: 1290.25, side: 'right' },
    },
    establishesScale: false,
    powerAnchors: { v3v3: 'right-15', ground: 'right-13' },
    usbPoint: { x: 463.837, y: 1508.01 },
    shortLabel: 'Feather nRF52840',
  },
  'arduino-zero': {
    href: boardRenderSrc('arduino-zero'),
    sourceWidth: 800, sourceHeight: 1127, imageWidthMm: 54.1342,
    leftPinX: 0, rightPinX: 0, firstPinY: 0, lastPinY: 1,
    pinsPerRail: 2, holeRadiusPx: 7.21, leftPrefix: 'left', rightPrefix: 'right',
    anchorPoints: {
      'left-1': { x: 43.8148, y: 81.6975, side: 'left' },
      'left-2': { x: 43.6902, y: 119.058, side: 'left' },
      'left-3': { x: 43.7788, y: 156.73, side: 'left' },
      'left-4': { x: 43.7025, y: 194.132, side: 'left' },
      'left-5': { x: 43.7761, y: 231.819, side: 'left' },
      'left-6': { x: 43.7744, y: 269.226, side: 'left' },
      'left-7': { x: 43.7195, y: 306.909, side: 'left' },
      'left-8': { x: 43.8333, y: 344.427, side: 'left' },
      'left-9': { x: 43.8558, y: 404.5, side: 'left' },
      'left-10': { x: 43.6481, y: 442.043, side: 'left' },
      'left-11': { x: 43.8333, y: 479.573, side: 'left' },
      'left-12': { x: 43.7025, y: 517.132, side: 'left' },
      'left-13': { x: 43.7744, y: 554.774, side: 'left' },
      'left-14': { x: 43.7761, y: 592.181, side: 'left' },
      'left-15': { x: 43.7025, y: 629.868, side: 'left' },
      'left-16': { x: 43.7788, y: 667.27, side: 'left' },
      'left-17': { x: 43.6341, y: 704.927, side: 'left' },
      'left-18': { x: 43.8333, y: 742.427, side: 'left' },
      'right-1': { x: 756.167, y: 81.5727, side: 'right' },
      'right-2': { x: 756.352, y: 119.043, side: 'right' },
      'right-3': { x: 756.199, y: 156.693, side: 'right' },
      'right-4': { x: 756.224, y: 194.181, side: 'right' },
      'right-5': { x: 756.224, y: 231.819, side: 'right' },
      'right-6': { x: 756.226, y: 269.226, side: 'right' },
      'right-7': { x: 756.167, y: 344.427, side: 'right' },
      'right-8': { x: 756.332, y: 381.997, side: 'right' },
      'right-9': { x: 756.167, y: 419.573, side: 'right' },
      'right-10': { x: 756.396, y: 457.04, side: 'right' },
      'right-11': { x: 756.193, y: 494.608, side: 'right' },
      'right-12': { x: 756.298, y: 532.132, side: 'right' },
      'right-13': { x: 756.224, y: 569.819, side: 'right' },
      'right-14': { x: 756.226, y: 607.226, side: 'right' },
    },
    establishesScale: false,
    powerAnchors: { v3v3: 'right-11', ground: 'left-15' },
    shortLabel: 'Arduino Zero',
  },
  // Measured 2026-11-30 from the shipped renders' see-through pads. Both
  // profiles number each rail from the end away from the USB, as on every
  // XIAO-footprint board: 5V and A0/D0 are the pads beside the USB-C.
  'seeed-xiao-nrf52840': {
    href: boardRenderSrc('seeed-xiao-nrf52840'),
    sourceWidth: 800, sourceHeight: 1148, imageWidthMm: 18.0761,
    leftPinX: 0, rightPinX: 0, firstPinY: 0, lastPinY: 1,
    pinsPerRail: 2, holeRadiusPx: 22.05, leftPrefix: 'left', rightPrefix: 'right',
    anchorPoints: {
      'left-1': { x: 62.701, y: 133.776, side: 'left' },
      'left-2': { x: 62.6734, y: 246.111, side: 'left' },
      'left-3': { x: 62.7508, y: 358.645, side: 'left' },
      'left-4': { x: 62.6916, y: 471.029, side: 'left' },
      'left-5': { x: 62.7254, y: 583.457, side: 'left' },
      'left-6': { x: 62.6918, y: 695.93, side: 'left' },
      'left-7': { x: 62.7523, y: 808.329, side: 'left' },
      'right-1': { x: 737.299, y: 133.776, side: 'right' },
      'right-2': { x: 737.332, y: 246.124, side: 'right' },
      'right-3': { x: 737.249, y: 358.66, side: 'right' },
      'right-4': { x: 737.322, y: 471.034, side: 'right' },
      'right-5': { x: 737.264, y: 583.463, side: 'right' },
      'right-6': { x: 737.308, y: 695.93, side: 'right' },
      'right-7': { x: 737.258, y: 808.329, side: 'right' },
    },
    establishesScale: false,
    powerAnchors: { v3v3: 'left-5', ground: 'left-6' },
    shortLabel: 'XIAO nRF52840',
  },
  'adafruit-qt-py-m0': {
    href: boardRenderSrc('adafruit-qt-py-m0'),
    sourceWidth: 800, sourceHeight: 1334, imageWidthMm: 18.0716,
    leftPinX: 0, rightPinX: 0, firstPinY: 0, lastPinY: 1,
    pinsPerRail: 2, holeRadiusPx: 22.05, leftPrefix: 'left', rightPrefix: 'right',
    anchorPoints: {
      'left-1': { x: 62.678, y: 302.135, side: 'left' },
      'left-2': { x: 62.7523, y: 414.671, side: 'left' },
      'left-3': { x: 62.6838, y: 527.082, side: 'left' },
      'left-4': { x: 62.728, y: 639.527, side: 'left' },
      'left-5': { x: 62.6766, y: 751.965, side: 'left' },
      'left-6': { x: 62.7508, y: 864.355, side: 'left' },
      'left-7': { x: 62.676, y: 976.888, side: 'left' },
      'right-1': { x: 737.322, y: 302.135, side: 'right' },
      'right-2': { x: 737.244, y: 414.675, side: 'right' },
      'right-3': { x: 737.308, y: 527.07, side: 'right' },
      'right-4': { x: 737.274, y: 639.541, side: 'right' },
      'right-5': { x: 737.329, y: 751.978, side: 'right' },
      'right-6': { x: 737.249, y: 864.355, side: 'right' },
      'right-7': { x: 737.332, y: 976.876, side: 'right' },
    },
    establishesScale: false,
    powerAnchors: { v3v3: 'left-5', ground: 'left-6' },
    shortLabel: 'QT Py M0',
  },
  // 7 + 7 castellated pads on a 110.702px pitch. 3V3 and GND are adjacent on
  // the left rail, as on the XIAO ESP32S3.
  'seeed-xiao-esp32c3': {
    href: boardRenderSrc('seeed-xiao-esp32c3'),
    sourceWidth: 800, sourceHeight: 1046, imageWidthMm: 18.3555,
    leftPinX: 67.895, rightPinX: 732.105, firstPinY: 139.4667, lastPinY: 803.6767,
    pinsPerRail: 7, holeRadiusPx: 14.3, leftPrefix: 'left', rightPrefix: 'right',
    powerAnchors: { v3v3: 'left-5', ground: 'left-6' },
    usbPoint: { x: 400, y: 1013.748 },
    shortLabel: 'XIAO ESP32C3',
  },
  // 15 + 15 rails 22.86 mm apart on a 78.800px pitch.
  'esp8266-nodemcu-v2-amica': {
    href: boardRenderSrc('esp8266-nodemcu-v2-amica'),
    sourceWidth: 800, sourceHeight: 1706, imageWidthMm: 25.7868,
    leftPinX: 45.4, rightPinX: 754.6, firstPinY: 203.4778, lastPinY: 1306.6779,
    pinsPerRail: 15, holeRadiusPx: 15.5, leftPrefix: 'left', rightPrefix: 'right',
    // The left rail's 3V3, and the right rail's GND two pads from its end, so
    // the stubs leave opposite edges.
    powerAnchors: { v3v3: 'left-11', ground: 'right-14' },
    usbPoint: { x: 400, y: 1538.207 },
    shortLabel: 'NodeMCU v2',
  },
  // The Uno's shield headers are not evenly spaced: each rail breaks once,
  // D7 to D8 and A0 to VIN, so every pad is an exact point. The 54 mm board
  // fits the slot on its own rather than shrinking every compact board.
  'arduino-uno-r3-dip': {
    href: boardRenderSrc('arduino-uno-r3-dip'),
    sourceWidth: 800, sourceHeight: 1125, imageWidthMm: 54.2131,
    leftPinX: 0, rightPinX: 0, firstPinY: 0, lastPinY: 1,
    pinsPerRail: 2, holeRadiusPx: 7.4, leftPrefix: 'left', rightPrefix: 'right',
    anchorPoints: {
      ...railAnchorPoints('left', 44.367, [
        81.4518, 118.933, 156.415, 193.897, 231.378, 268.86, 306.342, 343.823,
        403.794, 441.276, 478.757, 516.239, 553.721, 591.202, 628.684, 666.165,
        703.647, 741.129,
      ]),
      ...railAnchorPoints('right', 755.633, [
        81.4518, 118.933, 156.415, 193.897, 231.378, 268.86, 343.823, 381.305,
        418.787, 456.268, 493.75, 531.232, 568.713, 606.195,
      ]),
    },
    establishesScale: false,
    powerAnchors: { v3v3: 'right-11', ground: 'left-15' },
    usbPoint: { x: 171.273, y: 1036.024 },
    shortLabel: 'Arduino Uno R3',
  },
  // The SMD board's headers sit exactly where the socketed board's do.
  'arduino-uno-r3-smd': {
    href: boardRenderSrc('arduino-uno-r3-smd'),
    sourceWidth: 800, sourceHeight: 1125, imageWidthMm: 54.2131,
    leftPinX: 0, rightPinX: 0, firstPinY: 0, lastPinY: 1,
    pinsPerRail: 2, holeRadiusPx: 7.4, leftPrefix: 'left', rightPrefix: 'right',
    anchorPoints: {
      ...railAnchorPoints('left', 44.367, [
        81.4518, 118.933, 156.415, 193.897, 231.378, 268.86, 306.342, 343.823,
        403.794, 441.276, 478.757, 516.239, 553.721, 591.202, 628.684, 666.165,
        703.647, 741.129,
      ]),
      ...railAnchorPoints('right', 755.633, [
        81.4518, 118.933, 156.415, 193.897, 231.378, 268.86, 343.823, 381.305,
        418.787, 456.268, 493.75, 531.232, 568.713, 606.195,
      ]),
    },
    establishesScale: false,
    powerAnchors: { v3v3: 'right-11', ground: 'left-15' },
    usbPoint: { x: 171.273, y: 1036.024 },
    shortLabel: 'Arduino Uno R3 SMD',
  },
  // 8 + 8 on the D1 Mini footprint, rails 22.86 mm apart.
  'lolin-c3-mini': {
    href: boardRenderSrc('lolin-c3-mini'),
    sourceWidth: 800, sourceHeight: 1136, imageWidthMm: 29.2284,
    leftPinX: 87.1539, rightPinX: 712.8461, firstPinY: 232.2994, lastPinY: 718.9489,
    pinsPerRail: 8, holeRadiusPx: 13.6, leftPrefix: 'left', rightPrefix: 'right',
    powerAnchors: { v3v3: 'left-8', ground: 'right-7' },
    usbPoint: { x: 400, y: 995.666 },
    shortLabel: 'LOLIN C3 Mini',
  },
  // Espressif's J1 and J3, 15 + 15 on a 79.0px pitch sharing rows.
  'esp32-c3-devkitm-1': {
    href: boardRenderSrc('esp32-c3-devkitm-1'),
    sourceWidth: 800, sourceHeight: 1539, imageWidthMm: 25.7215,
    leftPinX: 44.5, rightPinX: 755.5, firstPinY: 221.8651, lastPinY: 1327.8652,
    pinsPerRail: 15, holeRadiusPx: 14.9, leftPrefix: 'left', rightPrefix: 'right',
    powerAnchors: { v3v3: 'left-2', ground: 'right-15' },
    usbPoint: { x: 400, y: 1425.06 },
    shortLabel: 'ESP32-C3-DevKitM-1',
  },
  // 7 + 7, the XIAO footprint.
  'seeed-xiao-esp32c6': {
    href: boardRenderSrc('seeed-xiao-esp32c6'),
    sourceWidth: 800, sourceHeight: 1195, imageWidthMm: 18.0711,
    leftPinX: 62.6652, rightPinX: 737.3348, firstPinY: 133.6712, lastPinY: 808.3409,
    pinsPerRail: 7, holeRadiusPx: 22.0, leftPrefix: 'left', rightPrefix: 'right',
    powerAnchors: { v3v3: 'left-5', ground: 'left-6' },
    usbPoint: { x: 400, y: 1011.76 },
    shortLabel: 'XIAO ESP32C6',
  },
  // The UNO R4 boards keep the R3 shield headers, breaks included; their own
  // models put each pad within a pixel of the R3's.
  'arduino-uno-r4-minima': {
    href: boardRenderSrc('arduino-uno-r4-minima'),
    sourceWidth: 800, sourceHeight: 1126, imageWidthMm: 54.1522,
    leftPinX: 0, rightPinX: 0, firstPinY: 0, lastPinY: 1,
    pinsPerRail: 2, holeRadiusPx: 7.4, leftPrefix: 'left', rightPrefix: 'right',
    anchorPoints: {
      ...railAnchorPoints('left', 43.967, [
        81.4107, 118.934, 156.458, 193.982, 231.506, 269.03, 306.554, 344.077,
        404.115, 441.639, 479.163, 516.687, 554.211, 591.735, 629.258, 666.782,
        704.306, 741.83,
      ]),
      ...railAnchorPoints('right', 756.033, [
        81.4107, 118.934, 156.458, 193.982, 231.506, 269.03, 344.077, 381.601,
        419.125, 456.649, 494.173, 531.696, 569.22, 606.744,
      ]),
    },
    establishesScale: false,
    powerAnchors: { v3v3: 'right-11', ground: 'left-15' },
    usbPoint: { x: 171.016, y: 1036.909 },
    shortLabel: 'Arduino UNO R4 Minima',
  },
  'arduino-uno-r4-wifi': {
    href: boardRenderSrc('arduino-uno-r4-wifi'),
    sourceWidth: 800, sourceHeight: 1126, imageWidthMm: 54.1522,
    leftPinX: 0, rightPinX: 0, firstPinY: 0, lastPinY: 1,
    pinsPerRail: 2, holeRadiusPx: 7.4, leftPrefix: 'left', rightPrefix: 'right',
    anchorPoints: {
      ...railAnchorPoints('left', 43.967, [
        81.4107, 118.934, 156.458, 193.982, 231.506, 269.03, 306.554, 344.077,
        404.115, 441.639, 479.163, 516.687, 554.211, 591.735, 629.258, 666.782,
        704.306, 741.83,
      ]),
      ...railAnchorPoints('right', 756.033, [
        81.4107, 118.934, 156.458, 193.982, 231.506, 269.03, 344.077, 381.601,
        419.125, 456.649, 494.173, 531.696, 569.22, 606.744,
      ]),
    },
    establishesScale: false,
    powerAnchors: { v3v3: 'right-11', ground: 'left-15' },
    usbPoint: { x: 171.016, y: 1036.909 },
    shortLabel: 'Arduino UNO R4 WiFi',
  },
  // Adafruit's 12 + 16 Feather headers, level at the antenna end.
  'adafruit-feather-esp32-s2': {
    href: boardRenderSrc('adafruit-feather-esp32-s2'),
    sourceWidth: 800, sourceHeight: 1484, imageWidthMm: 28.3868,
    leftPinX: 0, rightPinX: 0, firstPinY: 0, lastPinY: 1,
    pinsPerRail: 2, holeRadiusPx: 9.3, leftPrefix: 'left', rightPrefix: 'right',
    anchorPoints: {
      ...railAnchorPoints('left', 189.0853, [
        183.9949, 255.5774, 327.1598, 398.7423, 470.3248, 541.9072, 613.4897, 685.0722,
        756.6546, 828.2371, 899.8196, 971.402,
      ]),
      ...railAnchorPoints('right', 758.3633, [
        183.9949, 255.5774, 327.1598, 398.7423, 470.3248, 541.9072, 613.4897, 685.0722,
        756.6546, 828.2371, 899.8196, 971.402, 1042.9845, 1114.567, 1186.1494, 1257.7319,
      ]),
    },
    establishesScale: false,
    powerAnchors: { v3v3: 'right-14', ground: 'right-13' },
    usbPoint: { x: 473.724, y: 1478.961 },
    shortLabel: 'Feather ESP32-S2',
  },
  // 7 + 7, the XIAO footprint.
  'adafruit-qt-py-esp32-s2': {
    href: boardRenderSrc('adafruit-qt-py-esp32-s2'),
    sourceWidth: 800, sourceHeight: 1077, imageWidthMm: 18.2278,
    leftPinX: 65.5667, rightPinX: 734.4333, firstPinY: 151.619, lastPinY: 820.486,
    pinsPerRail: 7, holeRadiusPx: 14.5, leftPrefix: 'left', rightPrefix: 'right',
    powerAnchors: { v3v3: 'left-5', ground: 'left-6' },
    usbPoint: { x: 400, y: 1014.475 },
    shortLabel: 'QT Py ESP32-S2',
  },
  // Espressif's J1 and J3, 22 + 22 on a 78.8px pitch; the UART port, which the upload path drives.
  'espressif-esp32-s2-devkitc-1': {
    href: boardRenderSrc('espressif-esp32-s2-devkitc-1'),
    sourceWidth: 800, sourceHeight: 2199, imageWidthMm: 25.7868,
    leftPinX: 45.4, rightPinX: 754.6, firstPinY: 45.7826, lastPinY: 1700.5827,
    pinsPerRail: 22, holeRadiusPx: 15.5, leftPrefix: 'left', rightPrefix: 'right',
    powerAnchors: { v3v3: 'left-1', ground: 'right-1' },
    usbPoint: { x: 224.7165, y: 2183.6205 },
    shortLabel: 'ESP32-S2-DevKitC-1',
  },
  // Espressif's J1 and J3, 15 + 15 on a 78.8px pitch; the UART port.
  'esp32-c6-devkitm-1': {
    href: boardRenderSrc('esp32-c6-devkitm-1'),
    sourceWidth: 800, sourceHeight: 1840, imageWidthMm: 25.7868,
    leftPinX: 45.4, rightPinX: 754.6, firstPinY: 169.7712, lastPinY: 1272.9713,
    pinsPerRail: 15, holeRadiusPx: 15.5, leftPrefix: 'left', rightPrefix: 'right',
    powerAnchors: { v3v3: 'left-1', ground: 'right-1' },
    usbPoint: { x: 224.7165, y: 1823.9508 },
    shortLabel: 'ESP32-C6-DevKitM-1',
  },
  // Espressif's J1 and J3, 15 + 15 on a 78.8px pitch; the UART port.
  'esp32-h2-devkitm-1': {
    href: boardRenderSrc('esp32-h2-devkitm-1'),
    sourceWidth: 800, sourceHeight: 1840, imageWidthMm: 25.7868,
    leftPinX: 45.4, rightPinX: 754.6, firstPinY: 169.7712, lastPinY: 1272.9713,
    pinsPerRail: 15, holeRadiusPx: 15.5, leftPrefix: 'left', rightPrefix: 'right',
    powerAnchors: { v3v3: 'left-1', ground: 'right-1' },
    usbPoint: { x: 224.7165, y: 1823.9508 },
    shortLabel: 'ESP32-H2-DevKitM-1',
  },
  // Four 8-pad columns, two a side 2.54 mm apart, on the D1 Mini outline.
  'lolin-s2-mini': {
    href: boardRenderSrc('lolin-s2-mini'),
    sourceWidth: 800, sourceHeight: 1136, imageWidthMm: 29.2284,
    leftPinX: 0, rightPinX: 0, firstPinY: 0, lastPinY: 1,
    pinsPerRail: 2, holeRadiusPx: 13.7, leftPrefix: 'left', rightPrefix: 'right',
    anchorPoints: {
      ...railAnchorPoints('left', 87.1539, [
        232.2994, 301.8207, 371.3421, 440.8635, 510.3848, 579.9062, 649.4275, 718.9489,
      ]),
      ...railAnchorPoints('left', 156.6752, [
        232.2994, 301.8207, 371.3421, 440.8635, 510.3848, 579.9062, 649.4275, 718.9489,
      ], 'leftin'),
      ...railAnchorPoints('right', 643.3248, [
        232.2994, 301.8207, 371.3421, 440.8635, 510.3848, 579.9062, 649.4275, 718.9489,
      ], 'rightin'),
      ...railAnchorPoints('right', 712.8461, [
        232.2994, 301.8207, 371.3421, 440.8635, 510.3848, 579.9062, 649.4275, 718.9489,
      ]),
    },
    powerAnchors: { v3v3: 'left-8', ground: 'right-7' },
    usbPoint: { x: 400, y: 998.403 },
    shortLabel: 'LOLIN S2 Mini',
  },
  // The D1 R2 is drawn on the Uno R3 shield layout, pad for pad.
  'esp8266-wemos-d1-r2': {
    href: boardRenderSrc('esp8266-wemos-d1-r2'),
    sourceWidth: 800, sourceHeight: 1125, imageWidthMm: 54.2132,
    leftPinX: 0, rightPinX: 0, firstPinY: 0, lastPinY: 1,
    pinsPerRail: 2, holeRadiusPx: 7.2, leftPrefix: 'left', rightPrefix: 'right',
    anchorPoints: {
      'left-1': { x: 44.2425, y: 81.4521, side: 'left' },
      'left-2': { x: 44.3957, y: 118.96, side: 'left' },
      'left-3': { x: 44.2333, y: 156.385, side: 'left' },
      'left-4': { x: 44.3957, y: 193.96, side: 'left' },
      'left-5': { x: 44.2651, y: 231.265, side: 'left' },
      'left-6': { x: 44.4136, y: 268.92, side: 'left' },
      'left-7': { x: 44.2697, y: 306.221, side: 'left' },
      'left-8': { x: 44.4136, y: 343.92, side: 'left' },
      'left-9': { x: 44.3834, y: 403.887, side: 'left' },
      'left-10': { x: 44.3457, y: 441.136, side: 'left' },
      'left-11': { x: 44.3834, y: 478.887, side: 'left' },
      'left-12': { x: 44.3834, y: 516.114, side: 'left' },
      'left-13': { x: 44.3834, y: 553.886, side: 'left' },
      'left-14': { x: 44.3834, y: 591.114, side: 'left' },
      'left-15': { x: 44.3466, y: 628.819, side: 'left' },
      'left-16': { x: 44.4136, y: 666.08, side: 'left' },
      'left-17': { x: 44.2651, y: 703.735, side: 'left' },
      'left-18': { x: 44.4136, y: 741.08, side: 'left' },
      'right-1': { x: 755.714, y: 81.4583, side: 'right' },
      'right-2': { x: 755.604, y: 118.96, side: 'right' },
      'right-3': { x: 755.789, y: 156.422, side: 'right' },
      'right-4': { x: 755.604, y: 193.96, side: 'right' },
      'right-5': { x: 755.735, y: 231.265, side: 'right' },
      'right-6': { x: 755.586, y: 268.92, side: 'right' },
      'right-7': { x: 755.586, y: 343.92, side: 'right' },
      'right-8': { x: 755.695, y: 381.195, side: 'right' },
      'right-9': { x: 755.617, y: 418.887, side: 'right' },
      'right-10': { x: 755.654, y: 456.136, side: 'right' },
      'right-11': { x: 755.617, y: 493.887, side: 'right' },
      'right-12': { x: 755.617, y: 531.114, side: 'right' },
      'right-13': { x: 755.616, y: 568.841, side: 'right' },
      'right-14': { x: 755.617, y: 606.114, side: 'right' },
    },
    establishesScale: false,
    powerAnchors: { v3v3: 'right-11', ground: 'left-15' },
    usbPoint: { x: 171.273, y: 1036.02 },
    shortLabel: 'WEMOS D1 R2',
  },
  // The Nano Every and Nano 33 IoT models put every pad where the classic
  // Nano's are.
  'arduino-nano-every': {
    href: boardRenderSrc('arduino-nano-every'),
    sourceWidth: 800, sourceHeight: 2209, imageWidthMm: 18.2741,
    leftPinX: 66.4134, rightPinX: 733.5866, firstPinY: 212.6788, lastPinY: 1769.4166,
    pinsPerRail: 15, holeRadiusPx: 21.8, leftPrefix: 'left', rightPrefix: 'right',
    powerAnchors: { v3v3: 'right-14', ground: 'left-4' },
    usbPoint: { x: 400, y: 2027.837 },
    shortLabel: 'Arduino Nano Every',
  },
  'arduino-nano-33-iot': {
    href: boardRenderSrc('arduino-nano-33-iot'),
    sourceWidth: 800, sourceHeight: 2209, imageWidthMm: 18.2741,
    leftPinX: 66.4134, rightPinX: 733.5866, firstPinY: 212.6788, lastPinY: 1769.4166,
    pinsPerRail: 15, holeRadiusPx: 21.8, leftPrefix: 'left', rightPrefix: 'right',
    powerAnchors: { v3v3: 'right-14', ground: 'left-4' },
    usbPoint: { x: 400, y: 2027.837 },
    shortLabel: 'Arduino Nano 33 IoT',
  },
  // The Leonardo model shares the Uno model's header geometry, its
  // misplaced analog header included (see the profile's caveat).
  'arduino-leonardo': {
    href: boardRenderSrc('arduino-leonardo'),
    sourceWidth: 800, sourceHeight: 1127, imageWidthMm: 54.1342,
    leftPinX: 0, rightPinX: 0, firstPinY: 0, lastPinY: 1,
    pinsPerRail: 2, holeRadiusPx: 7.21, leftPrefix: 'left', rightPrefix: 'right',
    anchorPoints: {
      'left-1': { x: 43.8148, y: 81.6975, side: 'left' },
      'left-2': { x: 43.6902, y: 119.058, side: 'left' },
      'left-3': { x: 43.7788, y: 156.73, side: 'left' },
      'left-4': { x: 43.7025, y: 194.132, side: 'left' },
      'left-5': { x: 43.7761, y: 231.819, side: 'left' },
      'left-6': { x: 43.7744, y: 269.226, side: 'left' },
      'left-7': { x: 43.7195, y: 306.909, side: 'left' },
      'left-8': { x: 43.8333, y: 344.427, side: 'left' },
      'left-9': { x: 43.8558, y: 404.5, side: 'left' },
      'left-10': { x: 43.6481, y: 442.043, side: 'left' },
      'left-11': { x: 43.8333, y: 479.573, side: 'left' },
      'left-12': { x: 43.7025, y: 517.132, side: 'left' },
      'left-13': { x: 43.7744, y: 554.774, side: 'left' },
      'left-14': { x: 43.7761, y: 592.181, side: 'left' },
      'left-15': { x: 43.7025, y: 629.868, side: 'left' },
      'left-16': { x: 43.7788, y: 667.27, side: 'left' },
      'left-17': { x: 43.6341, y: 704.927, side: 'left' },
      'left-18': { x: 43.8333, y: 742.427, side: 'left' },
      'right-1': { x: 756.167, y: 81.5727, side: 'right' },
      'right-2': { x: 756.352, y: 119.043, side: 'right' },
      'right-3': { x: 756.199, y: 156.693, side: 'right' },
      'right-4': { x: 756.224, y: 194.181, side: 'right' },
      'right-5': { x: 756.224, y: 231.819, side: 'right' },
      'right-6': { x: 756.226, y: 269.226, side: 'right' },
      'right-7': { x: 756.167, y: 344.427, side: 'right' },
      'right-8': { x: 756.332, y: 381.997, side: 'right' },
      'right-9': { x: 756.167, y: 419.573, side: 'right' },
      'right-10': { x: 756.396, y: 457.04, side: 'right' },
      'right-11': { x: 756.193, y: 494.608, side: 'right' },
      'right-12': { x: 756.298, y: 532.132, side: 'right' },
      'right-13': { x: 756.224, y: 569.819, side: 'right' },
      'right-14': { x: 756.226, y: 607.226, side: 'right' },
    },
    establishesScale: false,
    powerAnchors: { v3v3: 'right-11', ground: 'left-15' },
    usbPoint: { x: 170.844, y: 1037.91 },
    shortLabel: 'Arduino Leonardo',
  },
  // Rebuilt 2026-11-30 from Arduino's A000067 dimension drawings: the shield
  // rails break between groups, and the 2x18 header crosses the far end, so
  // every pad is an exact point projected from the model through the final
  // camera (each checked against its socket in the render).
  'stm32-blue-pill-f103c8': {
    href: boardRenderSrc('stm32-blue-pill-f103c8'),
    sourceWidth: 800, sourceHeight: 1997, imageWidthMm: 23.3513,
    leftPinX: 0, rightPinX: 0, firstPinY: 0, lastPinY: 1,
    pinsPerRail: 2, holeRadiusPx: 16.77, leftPrefix: 'left', rightPrefix: 'right',
    anchorPoints: {
      'left-1': { x: 138.927, y: 87.5429, side: 'left' },
      'left-2': { x: 138.936, y: 174.56, side: 'left' },
      'left-3': { x: 138.922, y: 261.572, side: 'left' },
      'left-4': { x: 138.922, y: 348.572, side: 'left' },
      'left-5': { x: 138.915, y: 435.619, side: 'left' },
      'left-6': { x: 138.909, y: 522.637, side: 'left' },
      'left-7': { x: 138.914, y: 609.664, side: 'left' },
      'left-8': { x: 138.925, y: 696.7, side: 'left' },
      'left-9': { x: 138.907, y: 783.707, side: 'left' },
      'left-10': { x: 138.951, y: 870.777, side: 'left' },
      'left-11': { x: 138.964, y: 957.791, side: 'left' },
      'left-12': { x: 138.964, y: 1044.79, side: 'left' },
      'left-13': { x: 138.946, y: 1131.82, side: 'left' },
      'left-14': { x: 138.947, y: 1218.84, side: 'left' },
      'left-15': { x: 138.947, y: 1305.84, side: 'left' },
      'left-16': { x: 138.947, y: 1392.87, side: 'left' },
      'left-17': { x: 139.021, y: 1480.02, side: 'left' },
      'left-18': { x: 138.935, y: 1566.91, side: 'left' },
      'left-19': { x: 138.913, y: 1653.95, side: 'left' },
      'left-20': { x: 138.904, y: 1740.98, side: 'left' },
      'right-1': { x: 661.073, y: 87.5429, side: 'right' },
      'right-2': { x: 661.064, y: 174.56, side: 'right' },
      'right-3': { x: 661.078, y: 261.572, side: 'right' },
      'right-4': { x: 660.933, y: 348.474, side: 'right' },
      'right-5': { x: 661.085, y: 435.619, side: 'right' },
      'right-6': { x: 661.076, y: 522.648, side: 'right' },
      'right-7': { x: 661.081, y: 609.682, side: 'right' },
      'right-8': { x: 661.093, y: 696.707, side: 'right' },
      'right-9': { x: 661.093, y: 783.707, side: 'right' },
      'right-10': { x: 661.051, y: 870.747, side: 'right' },
      'right-11': { x: 661.036, y: 957.791, side: 'right' },
      'right-12': { x: 661.036, y: 1044.79, side: 'right' },
      'right-13': { x: 661.038, y: 1131.81, side: 'right' },
      'right-14': { x: 661.053, y: 1218.84, side: 'right' },
      'right-15': { x: 661.053, y: 1305.84, side: 'right' },
      'right-16': { x: 661.057, y: 1392.86, side: 'right' },
      'right-17': { x: 661.073, y: 1479.93, side: 'right' },
      'right-18': { x: 661.07, y: 1566.95, side: 'right' },
      'right-19': { x: 661.086, y: 1653.96, side: 'right' },
      'right-20': { x: 661.061, y: 1740.97, side: 'right' },
    },
    establishesScale: false,
    powerAnchors: { v3v3: 'left-18', ground: 'left-19' },
    usbPoint: { x: 400, y: 1860.45 },
    shortLabel: 'Blue Pill',
  },
  'weact-black-pill-f411ce': {
    href: boardRenderSrc('weact-black-pill-f411ce'),
    sourceWidth: 800, sourceHeight: 2202, imageWidthMm: 21.1066,
    leftPinX: 0, rightPinX: 0, firstPinY: 0, lastPinY: 1,
    pinsPerRail: 2, holeRadiusPx: 18.54, leftPrefix: 'left', rightPrefix: 'right',
    anchorPoints: {
      'left-1': { x: 111.051, y: 92.6523, side: 'left' },
      'left-2': { x: 111.091, y: 189.114, side: 'left' },
      'left-3': { x: 111.05, y: 285.4, side: 'left' },
      'left-4': { x: 111.082, y: 381.611, side: 'left' },
      'left-5': { x: 111.073, y: 478.015, side: 'left' },
      'left-6': { x: 111.082, y: 574.389, side: 'left' },
      'left-7': { x: 111.05, y: 670.6, side: 'left' },
      'left-8': { x: 111.103, y: 766.94, side: 'left' },
      'left-9': { x: 111.051, y: 863.348, side: 'left' },
      'left-10': { x: 111.065, y: 959.609, side: 'left' },
      'left-11': { x: 111.08, y: 1055.85, side: 'left' },
      'left-12': { x: 111.08, y: 1152.33, side: 'left' },
      'left-13': { x: 111.059, y: 1248.59, side: 'left' },
      'left-14': { x: 111.088, y: 1344.82, side: 'left' },
      'left-15': { x: 111.09, y: 1441.29, side: 'left' },
      'left-16': { x: 111.058, y: 1537.55, side: 'left' },
      'left-17': { x: 111.064, y: 1633.76, side: 'left' },
      'left-18': { x: 111.063, y: 1730.24, side: 'left' },
      'left-19': { x: 111.074, y: 1826.45, side: 'left' },
      'left-20': { x: 111.081, y: 1922.73, side: 'left' },
      'right-1': { x: 688.949, y: 92.6523, side: 'right' },
      'right-2': { x: 688.926, y: 189.114, side: 'right' },
      'right-3': { x: 688.918, y: 285.389, side: 'right' },
      'right-4': { x: 688.918, y: 381.611, side: 'right' },
      'right-5': { x: 688.927, y: 478.015, side: 'right' },
      'right-6': { x: 688.918, y: 574.389, side: 'right' },
      'right-7': { x: 688.918, y: 670.611, side: 'right' },
      'right-8': { x: 688.897, y: 766.939, side: 'right' },
      'right-9': { x: 688.932, y: 863.374, side: 'right' },
      'right-10': { x: 688.95, y: 959.6, side: 'right' },
      'right-11': { x: 688.926, y: 1055.87, side: 'right' },
      'right-12': { x: 688.926, y: 1152.31, side: 'right' },
      'right-13': { x: 688.941, y: 1248.59, side: 'right' },
      'right-14': { x: 688.933, y: 1344.81, side: 'right' },
      'right-15': { x: 688.91, y: 1441.29, side: 'right' },
      'right-16': { x: 688.942, y: 1537.55, side: 'right' },
      'right-17': { x: 688.949, y: 1633.77, side: 'right' },
      'right-18': { x: 688.937, y: 1730.24, side: 'right' },
      'right-19': { x: 688.938, y: 1826.46, side: 'right' },
      'right-20': { x: 688.91, y: 1922.71, side: 'right' },
    },
    establishesScale: false,
    powerAnchors: { v3v3: 'left-18', ground: 'left-19' },
    usbPoint: { x: 400, y: 2051.43 },
    shortLabel: 'Black Pill F411',
  },
  'arduino-micro': {
    href: boardRenderSrc('arduino-micro'),
    sourceWidth: 800, sourceHeight: 2341, imageWidthMm: 18.2738,
    leftPinX: 0, rightPinX: 0, firstPinY: 0, lastPinY: 1,
    pinsPerRail: 2, holeRadiusPx: 21.44, leftPrefix: 'left', rightPrefix: 'right',
    anchorPoints: {
      'left-1': { x: 66.4003, y: 167.486, side: 'left' },
      'left-2': { x: 66.4198, y: 278.672, side: 'left' },
      'left-3': { x: 66.4348, y: 389.873, side: 'left' },
      'left-4': { x: 66.427, y: 501.06, side: 'left' },
      'left-5': { x: 66.3976, y: 612.262, side: 'left' },
      'left-6': { x: 66.4156, y: 723.454, side: 'left' },
      'left-7': { x: 66.4142, y: 834.659, side: 'left' },
      'left-8': { x: 66.4411, y: 945.86, side: 'left' },
      'left-9': { x: 66.4345, y: 1057.04, side: 'left' },
      'left-10': { x: 66.414, y: 1168.22, side: 'left' },
      'left-11': { x: 66.4183, y: 1279.44, side: 'left' },
      'left-12': { x: 66.417, y: 1390.63, side: 'left' },
      'left-13': { x: 66.4404, y: 1501.84, side: 'left' },
      'left-14': { x: 66.4178, y: 1613, side: 'left' },
      'left-15': { x: 66.414, y: 1724.22, side: 'left' },
      'left-16': { x: 66.4163, y: 1835.42, side: 'left' },
      'left-17': { x: 66.4198, y: 1946.6, side: 'left' },
      'right-1': { x: 733.587, y: 167.478, side: 'right' },
      'right-2': { x: 733.58, y: 278.672, side: 'right' },
      'right-3': { x: 733.559, y: 389.86, side: 'right' },
      'right-4': { x: 733.573, y: 501.052, side: 'right' },
      'right-5': { x: 733.6, y: 612.247, side: 'right' },
      'right-6': { x: 733.584, y: 723.454, side: 'right' },
      'right-7': { x: 733.577, y: 834.658, side: 'right' },
      'right-8': { x: 733.559, y: 945.86, side: 'right' },
      'right-9': { x: 733.58, y: 1057.04, side: 'right' },
      'right-10': { x: 733.6, y: 1168.25, side: 'right' },
      'right-11': { x: 733.57, y: 1279.43, side: 'right' },
      'right-12': { x: 733.594, y: 1390.63, side: 'right' },
      'right-13': { x: 733.56, y: 1501.84, side: 'right' },
      'right-14': { x: 733.582, y: 1613, side: 'right' },
      'right-15': { x: 733.586, y: 1724.22, side: 'right' },
      'right-16': { x: 733.57, y: 1835.43, side: 'right' },
      'right-17': { x: 733.566, y: 1946.6, side: 'right' },
    },
    establishesScale: false,
    powerAnchors: { v3v3: 'right-16', ground: 'left-6' },
    usbPoint: { x: 400, y: 2159.5 },
    shortLabel: 'Arduino Micro',
  },
  'sparkfun-pro-micro-5v': {
    href: boardRenderSrc('sparkfun-pro-micro-5v'),
    sourceWidth: 800, sourceHeight: 1700, imageWidthMm: 18.0455,
    leftPinX: 0, rightPinX: 0, firstPinY: 0, lastPinY: 1,
    pinsPerRail: 2, holeRadiusPx: 21.67, leftPrefix: 'left', rightPrefix: 'right',
    anchorPoints: {
      'left-1': { x: 62.2356, y: 118.742, side: 'left' },
      'left-2': { x: 62.3753, y: 231.5, side: 'left' },
      'left-3': { x: 62.3131, y: 344.109, side: 'left' },
      'left-4': { x: 62.3206, y: 456.628, side: 'left' },
      'left-5': { x: 62.3155, y: 569.267, side: 'left' },
      'left-6': { x: 62.307, y: 681.762, side: 'left' },
      'left-7': { x: 62.3379, y: 794.419, side: 'left' },
      'left-8': { x: 62.2881, y: 906.959, side: 'left' },
      'left-9': { x: 62.3753, y: 1019.5, side: 'left' },
      'left-10': { x: 62.3, y: 1132.12, side: 'left' },
      'left-11': { x: 62.3333, y: 1244.62, side: 'left' },
      'left-12': { x: 62.2483, y: 1357.43, side: 'left' },
      'right-1': { x: 737.756, y: 118.731, side: 'right' },
      'right-2': { x: 737.638, y: 231.507, side: 'right' },
      'right-3': { x: 737.701, y: 344.106, side: 'right' },
      'right-4': { x: 737.679, y: 456.627, side: 'right' },
      'right-5': { x: 737.684, y: 569.267, side: 'right' },
      'right-6': { x: 737.693, y: 681.762, side: 'right' },
      'right-7': { x: 737.649, y: 794.426, side: 'right' },
      'right-8': { x: 737.687, y: 906.946, side: 'right' },
      'right-9': { x: 737.625, y: 1019.5, side: 'right' },
      'right-10': { x: 737.687, y: 1132.11, side: 'right' },
      'right-11': { x: 737.679, y: 1244.63, side: 'right' },
      'right-12': { x: 737.763, y: 1357.44, side: 'right' },
    },
    establishesScale: false,
    powerAnchors: { ground: 'left-11' },
    usbPoint: { x: 400, y: 1520.77 },
    shortLabel: 'Pro Micro 5V',
  },
  'teensy-3-6': {
    href: boardRenderSrc('teensy-3-6'),
    sourceWidth: 800, sourceHeight: 2938, imageWidthMm: 18.0538,
    leftPinX: 0, rightPinX: 0, firstPinY: 0, lastPinY: 1,
    pinsPerRail: 2, holeRadiusPx: 21.68, leftPrefix: 'left', rightPrefix: 'right',
    anchorPoints: {
      'left-1': { x: 62.3623, y: 62.5068, side: 'left' },
      'left-2': { x: 62.3131, y: 175.109, side: 'left' },
      'left-3': { x: 62.3333, y: 287.621, side: 'left' },
      'left-4': { x: 62.3184, y: 400.247, side: 'left' },
      'left-5': { x: 62.307, y: 512.762, side: 'left' },
      'left-6': { x: 62.3506, y: 625.426, side: 'left' },
      'left-7': { x: 62.3127, y: 737.946, side: 'left' },
      'left-8': { x: 62.3753, y: 850.5, side: 'left' },
      'left-9': { x: 62.3, y: 963.121, side: 'left' },
      'left-10': { x: 62.3069, y: 1075.62, side: 'left' },
      'left-11': { x: 62.3184, y: 1188.25, side: 'left' },
      'left-12': { x: 62.307, y: 1300.76, side: 'left' },
      'left-13': { x: 62.3575, y: 1413.44, side: 'left' },
      'left-14': { x: 62.2881, y: 1525.96, side: 'left' },
      'left-15': { x: 62.3753, y: 1638.5, side: 'left' },
      'left-16': { x: 62.2942, y: 1751.09, side: 'left' },
      'left-17': { x: 62.3347, y: 1863.63, side: 'left' },
      'left-18': { x: 62.3184, y: 1976.25, side: 'left' },
      'left-19': { x: 62.3072, y: 2088.78, side: 'left' },
      'left-20': { x: 62.3575, y: 2201.44, side: 'left' },
      'left-21': { x: 62.3112, y: 2313.93, side: 'left' },
      'left-22': { x: 62.3623, y: 2426.51, side: 'left' },
      'left-23': { x: 62.2902, y: 2538.83, side: 'left' },
      'left-24': { x: 62.3333, y: 2651.62, side: 'left' },
      'right-1': { x: 737.625, y: 62.5, side: 'right' },
      'right-2': { x: 737.674, y: 175.346, side: 'right' },
      'right-3': { x: 737.68, y: 287.615, side: 'right' },
      'right-4': { x: 737.672, y: 400.259, side: 'right' },
      'right-5': { x: 737.693, y: 512.762, side: 'right' },
      'right-6': { x: 737.649, y: 625.426, side: 'right' },
      'right-7': { x: 737.702, y: 737.949, side: 'right' },
      'right-8': { x: 737.625, y: 850.5, side: 'right' },
      'right-9': { x: 737.701, y: 963.106, side: 'right' },
      'right-10': { x: 737.667, y: 1075.62, side: 'right' },
      'right-11': { x: 737.672, y: 1188.26, side: 'right' },
      'right-12': { x: 737.693, y: 1300.76, side: 'right' },
      'right-13': { x: 737.674, y: 1413.41, side: 'right' },
      'right-14': { x: 737.704, y: 1525.96, side: 'right' },
      'right-15': { x: 737.625, y: 1638.5, side: 'right' },
      'right-16': { x: 737.687, y: 1751.11, side: 'right' },
      'right-17': { x: 737.679, y: 1863.63, side: 'right' },
      'right-18': { x: 737.694, y: 1976.26, side: 'right' },
      'right-19': { x: 737.693, y: 2088.76, side: 'right' },
      'right-20': { x: 737.649, y: 2201.43, side: 'right' },
      'right-21': { x: 737.704, y: 2313.96, side: 'right' },
      'right-22': { x: 737.638, y: 2426.51, side: 'right' },
      'right-23': { x: 737.701, y: 2539.11, side: 'right' },
      'right-24': { x: 737.665, y: 2651.63, side: 'right' },
    },
    establishesScale: false,
    powerAnchors: { v3v3: 'left-22', ground: 'left-10' },
    usbPoint: { x: 400, y: 2758.91 },
    shortLabel: 'Teensy 3.6',
  },
  'adafruit-grand-central-m4': {
    href: boardRenderSrc('adafruit-grand-central-m4'),
    sourceWidth: 800, sourceHeight: 1613, imageWidthMm: 54.1106,
    leftPinX: 0, rightPinX: 0, firstPinY: 0, lastPinY: 1,
    pinsPerRail: 2, holeRadiusPx: 7.2, leftPrefix: 'left', rightPrefix: 'right',
    anchorPoints: {
      'left-1': { x: 43, y: 230, side: 'left' },
      'left-2': { x: 43, y: 267.5, side: 'left' },
      'left-3': { x: 43, y: 305, side: 'left' },
      'left-4': { x: 42.96, y: 342.604, side: 'left' },
      'left-5': { x: 42.938, y: 380.062, side: 'left' },
      'left-6': { x: 42.96, y: 417.604, side: 'left' },
      'left-7': { x: 43, y: 455.204, side: 'left' },
      'left-8': { x: 42.978, y: 492.752, side: 'left' },
      'left-9': { x: 42.972, y: 567.966, side: 'left' },
      'left-10': { x: 42.961, y: 605.482, side: 'left' },
      'left-11': { x: 43, y: 643, side: 'left' },
      'left-12': { x: 43, y: 680.5, side: 'left' },
      'left-13': { x: 43, y: 718, side: 'left' },
      'left-14': { x: 42.96, y: 755.604, side: 'left' },
      'left-15': { x: 42.978, y: 793.165, side: 'left' },
      'left-16': { x: 43, y: 830.796, side: 'left' },
      'left-17': { x: 42.938, y: 890.938, side: 'left' },
      'left-18': { x: 42.96, y: 928.396, side: 'left' },
      'left-19': { x: 43, y: 966, side: 'left' },
      'left-20': { x: 43, y: 1003.5, side: 'left' },
      'left-21': { x: 43, y: 1041, side: 'left' },
      'left-22': { x: 42.96, y: 1078.6, side: 'left' },
      'left-23': { x: 42.938, y: 1116.06, side: 'left' },
      'left-24': { x: 42.944, y: 1153.73, side: 'left' },
      'left-25': { x: 42.96, y: 1191.22, side: 'left' },
      'left-26': { x: 42.978, y: 1228.75, side: 'left' },
      'right-1': { x: 756.457, y: 154.911, side: 'right' },
      'right-2': { x: 756.458, y: 192.286, side: 'right' },
      'right-3': { x: 756.482, y: 229.961, side: 'right' },
      'right-4': { x: 756.379, y: 267.5, side: 'right' },
      'right-5': { x: 756.5, y: 305, side: 'right' },
      'right-6': { x: 756.423, y: 342.689, side: 'right' },
      'right-7': { x: 756.457, y: 380.089, side: 'right' },
      'right-8': { x: 756.427, y: 417.833, side: 'right' },
      'right-9': { x: 756.457, y: 492.911, side: 'right' },
      'right-10': { x: 756.452, y: 530.243, side: 'right' },
      'right-11': { x: 756.457, y: 567.911, side: 'right' },
      'right-12': { x: 756.374, y: 605.374, side: 'right' },
      'right-13': { x: 756.5, y: 643, side: 'right' },
      'right-14': { x: 756.374, y: 680.626, side: 'right' },
      'right-15': { x: 756.457, y: 718.089, side: 'right' },
      'right-16': { x: 756.422, y: 755.789, side: 'right' },
      'right-17': { x: 756.427, y: 830.878, side: 'right' },
      'right-18': { x: 756.427, y: 868.167, side: 'right' },
      'right-19': { x: 756.457, y: 905.911, side: 'right' },
      'right-20': { x: 756.387, y: 943.333, side: 'right' },
      'right-21': { x: 756.458, y: 980.991, side: 'right' },
      'right-22': { x: 756.379, y: 1018.5, side: 'right' },
      'right-23': { x: 756.457, y: 1056.09, side: 'right' },
      'right-24': { x: 756.439, y: 1093.56, side: 'right' },
      'top-1': { x: 42.944, y: 117.265, side: 'left' },
      'top-2': { x: 42.984, y: 79.755, side: 'left' },
      'top-3': { x: 80.543, y: 117.089, side: 'left' },
      'top-4': { x: 80.543, y: 79.911, side: 'left' },
      'top-5': { x: 118.056, y: 117.265, side: 'left' },
      'top-6': { x: 118.056, y: 79.735, side: 'left' },
      'top-7': { x: 155.617, y: 117.113, side: 'left' },
      'top-8': { x: 155.573, y: 79.878, side: 'left' },
      'top-9': { x: 193.179, y: 117.179, side: 'left' },
      'top-10': { x: 193.179, y: 79.821, side: 'left' },
      'top-11': { x: 230.776, y: 117.181, side: 'left' },
      'top-12': { x: 230.776, y: 79.819, side: 'left' },
      'top-13': { x: 268.179, y: 117.179, side: 'left' },
      'top-14': { x: 268.224, y: 79.819, side: 'left' },
      'top-15': { x: 305.889, y: 117.198, side: 'left' },
      'top-16': { x: 305.87, y: 79.747, side: 'left' },
      'top-17': { x: 343.384, y: 117.159, side: 'left' },
      'top-18': { x: 343.341, y: 79.872, side: 'left' },
      'top-19': { x: 380.944, y: 117.265, side: 'left' },
      'top-20': { x: 380.944, y: 79.735, side: 'left' },
      'top-21': { x: 418.457, y: 117.089, side: 'left' },
      'top-22': { x: 418.457, y: 79.911, side: 'left' },
      'top-23': { x: 456.056, y: 117.265, side: 'left' },
      'top-24': { x: 456.016, y: 79.755, side: 'left' },
      'top-25': { x: 493.573, y: 117.122, side: 'left' },
      'top-26': { x: 493.573, y: 79.878, side: 'left' },
      'top-27': { x: 531.089, y: 117.236, side: 'left' },
      'top-28': { x: 531.089, y: 79.764, side: 'left' },
      'top-29': { x: 568.776, y: 117.181, side: 'left' },
      'top-30': { x: 568.776, y: 79.819, side: 'left' },
      'top-31': { x: 606.179, y: 117.179, side: 'left' },
      'top-32': { x: 606.181, y: 79.776, side: 'left' },
      'top-33': { x: 643.821, y: 117.179, side: 'left' },
      'top-34': { x: 643.821, y: 79.821, side: 'left' },
      'top-35': { x: 681.306, y: 117.155, side: 'left' },
      'top-36': { x: 681.307, y: 79.801, side: 'left' },
      // The fitted 2x3 ICSP header beside the SAMD51, pin 1 (MISO) at the
      // chip and USB end: Adafruit's SPI header pinout photograph.
      'icsp-1': { x: 332.1, y: 560.4, side: 'right' },
      'icsp-2': { x: 332.1, y: 522.8, side: 'right' },
      'icsp-3': { x: 369.7, y: 560.4, side: 'right' },
      'icsp-4': { x: 369.7, y: 522.8, side: 'right' },
      'icsp-5': { x: 407.2, y: 560.4, side: 'right' },
      'icsp-6': { x: 407.2, y: 522.8, side: 'right' },
    },
    establishesScale: false,
    powerAnchors: { v3v3: 'right-21', ground: 'right-18' },
    usbPoint: { x: 170.8, y: 1600 },
    shortLabel: 'Grand Central M4',
  },
  'nordic-nrf52840-dk': {
    href: boardRenderSrc('nordic-nrf52840-dk'),
    sourceWidth: 800, sourceHeight: 1718, imageWidthMm: 64.8794,
    leftPinX: 0, rightPinX: 0, firstPinY: 0, lastPinY: 1,
    pinsPerRail: 2, holeRadiusPx: 6.05, leftPrefix: 'left', rightPrefix: 'right',
    anchorPoints: {
      'left-1': { x: 100, y: 865.763, side: 'left' },
      'left-2': { x: 99.978, y: 896.951, side: 'left' },
      'left-3': { x: 100, y: 928.138, side: 'left' },
      'left-4': { x: 100, y: 959.763, side: 'left' },
      'left-5': { x: 99.952, y: 990.883, side: 'left' },
      'left-6': { x: 100, y: 1022.14, side: 'left' },
      'left-7': { x: 100, y: 1053.68, side: 'left' },
      'left-8': { x: 99.952, y: 1084.88, side: 'left' },
      'left-9': { x: 99.93, y: 1135.07, side: 'left' },
      'left-10': { x: 100, y: 1166.24, side: 'left' },
      'left-11': { x: 99.987, y: 1197.81, side: 'left' },
      'left-12': { x: 99.93, y: 1228.97, side: 'left' },
      'left-13': { x: 99.987, y: 1260.19, side: 'left' },
      'left-14': { x: 99.969, y: 1291.72, side: 'left' },
      'left-15': { x: 99.952, y: 1322.88, side: 'left' },
      'left-16': { x: 100, y: 1354.14, side: 'left' },
      'left-17': { x: 100, y: 1385.76, side: 'left' },
      'left-18': { x: 99.952, y: 1416.88, side: 'left' },
      'right-1': { x: 695.044, y: 865.772, side: 'right' },
      'right-2': { x: 695.117, y: 896.952, side: 'right' },
      'right-3': { x: 695.048, y: 928.117, side: 'right' },
      'right-4': { x: 695.031, y: 959.721, side: 'right' },
      'right-5': { x: 695.117, y: 990.952, side: 'right' },
      'right-6': { x: 695.048, y: 1022.12, side: 'right' },
      'right-7': { x: 695.095, y: 1084.9, side: 'right' },
      'right-8': { x: 695.048, y: 1116.12, side: 'right' },
      'right-9': { x: 695.111, y: 1147.65, side: 'right' },
      'right-10': { x: 695.095, y: 1178.9, side: 'right' },
      'right-11': { x: 695.048, y: 1210.12, side: 'right' },
      'right-12': { x: 695.08, y: 1241.61, side: 'right' },
      'right-13': { x: 695.048, y: 1272.88, side: 'right' },
      'right-14': { x: 695.095, y: 1304.1, side: 'right' },
    },
    establishesScale: false,
    powerAnchors: { v3v3: 'right-11', ground: 'right-8' },
    usbPoint: { x: 397, y: 1647 },
    shortLabel: 'nRF52840 DK',
  },
  'stm32-nucleo-f429zi': {
    href: boardRenderSrc('stm32-nucleo-f429zi'),
    sourceWidth: 800, sourceHeight: 1648, imageWidthMm: 71.0572,
    leftPinX: 0, rightPinX: 0, firstPinY: 0, lastPinY: 1,
    pinsPerRail: 2, holeRadiusPx: 5.5, leftPrefix: 'left', rightPrefix: 'right',
    anchorPoints: {
      'cn8-1': { x: 128.426, y: 552.426, side: 'left' },
      'cn8-2': { x: 156.942, y: 552.5, side: 'left' },
      'cn8-3': { x: 128.397, y: 581.057, side: 'left' },
      'cn8-4': { x: 156.878, y: 581, side: 'left' },
      'cn8-5': { x: 128.385, y: 609.615, side: 'left' },
      'cn8-6': { x: 156.868, y: 609.584, side: 'left' },
      'cn8-7': { x: 128.405, y: 638.332, side: 'left' },
      'cn8-8': { x: 156.924, y: 638.185, side: 'left' },
      'cn8-9': { x: 128.405, y: 666.668, side: 'left' },
      'cn8-10': { x: 156.94, y: 666.874, side: 'left' },
      'cn8-11': { x: 128.385, y: 695.385, side: 'left' },
      'cn8-12': { x: 156.868, y: 695.416, side: 'left' },
      'cn8-13': { x: 128.396, y: 724, side: 'left' },
      'cn8-14': { x: 156.878, y: 724, side: 'left' },
      'cn8-15': { x: 128.372, y: 752.553, side: 'left' },
      'cn8-16': { x: 156.894, y: 752.532, side: 'left' },
      'cn9-1': { x: 128.405, y: 809.668, side: 'left' },
      'cn9-2': { x: 156.941, y: 809.758, side: 'left' },
      'cn9-3': { x: 128.385, y: 838.385, side: 'left' },
      'cn9-4': { x: 156.896, y: 838.365, side: 'left' },
      'cn9-5': { x: 128.365, y: 866.896, side: 'left' },
      'cn9-6': { x: 156.88, y: 866.88, side: 'left' },
      'cn9-7': { x: 128.395, y: 895.5, side: 'left' },
      'cn9-8': { x: 156.942, y: 895.5, side: 'left' },
      'cn9-9': { x: 128.375, y: 924.281, side: 'left' },
      'cn9-10': { x: 156.94, y: 924.126, side: 'left' },
      'cn9-11': { x: 128.405, y: 952.668, side: 'left' },
      'cn9-12': { x: 156.904, y: 952.713, side: 'left' },
      'cn9-13': { x: 128.405, y: 981.332, side: 'left' },
      'cn9-14': { x: 156.896, y: 981.365, side: 'left' },
      'cn9-15': { x: 128.406, y: 1009.81, side: 'left' },
      'cn9-16': { x: 156.94, y: 1009.87, side: 'left' },
      'cn9-17': { x: 128.395, y: 1038.5, side: 'left' },
      'cn9-18': { x: 156.942, y: 1038.5, side: 'left' },
      'cn9-19': { x: 128.363, y: 1067.23, side: 'left' },
      'cn9-20': { x: 156.88, y: 1067.12, side: 'left' },
      'cn9-21': { x: 128.405, y: 1095.67, side: 'left' },
      'cn9-22': { x: 156.904, y: 1095.71, side: 'left' },
      'cn9-23': { x: 128.405, y: 1124.33, side: 'left' },
      'cn9-24': { x: 156.904, y: 1124.29, side: 'left' },
      'cn9-25': { x: 128.363, y: 1152.77, side: 'left' },
      'cn9-26': { x: 156.88, y: 1152.88, side: 'left' },
      'cn9-27': { x: 128.395, y: 1181.5, side: 'left' },
      'cn9-28': { x: 156.942, y: 1181.5, side: 'left' },
      'cn9-29': { x: 128.416, y: 1210.13, side: 'left' },
      'cn9-30': { x: 156.88, y: 1210.12, side: 'left' },
      'cn7-1': { x: 643.058, y: 449.5, side: 'right' },
      'cn7-2': { x: 671.605, y: 449.5, side: 'right' },
      'cn7-3': { x: 643.12, y: 478.12, side: 'right' },
      'cn7-4': { x: 671.594, y: 478.188, side: 'right' },
      'cn7-5': { x: 643.104, y: 506.635, side: 'right' },
      'cn7-6': { x: 671.595, y: 506.668, side: 'right' },
      'cn7-7': { x: 643.096, y: 535.287, side: 'right' },
      'cn7-8': { x: 671.595, y: 535.332, side: 'right' },
      'cn7-9': { x: 643.06, y: 563.874, side: 'right' },
      'cn7-10': { x: 671.625, y: 563.719, side: 'right' },
      'cn7-11': { x: 643.058, y: 592.5, side: 'right' },
      'cn7-12': { x: 671.552, y: 592.479, side: 'right' },
      'cn7-13': { x: 643.12, y: 621.12, side: 'right' },
      'cn7-14': { x: 671.635, y: 621.104, side: 'right' },
      'cn7-15': { x: 643.104, y: 649.635, side: 'right' },
      'cn7-16': { x: 671.615, y: 649.615, side: 'right' },
      'cn7-17': { x: 643.096, y: 678.287, side: 'right' },
      'cn7-18': { x: 671.595, y: 678.332, side: 'right' },
      'cn7-19': { x: 643.06, y: 706.874, side: 'right' },
      'cn7-20': { x: 671.625, y: 706.719, side: 'right' },
      'cn10-1': { x: 643.106, y: 752.532, side: 'right' },
      'cn10-2': { x: 671.574, y: 752.574, side: 'right' },
      'cn10-3': { x: 643.06, y: 781.126, side: 'right' },
      'cn10-4': { x: 671.625, y: 781.281, side: 'right' },
      'cn10-5': { x: 643.059, y: 809.758, side: 'right' },
      'cn10-6': { x: 671.595, y: 809.668, side: 'right' },
      'cn10-7': { x: 643.104, y: 838.365, side: 'right' },
      'cn10-8': { x: 671.615, y: 838.385, side: 'right' },
      'cn10-9': { x: 643.12, y: 866.88, side: 'right' },
      'cn10-10': { x: 671.635, y: 866.896, side: 'right' },
      'cn10-11': { x: 643.058, y: 895.5, side: 'right' },
      'cn10-12': { x: 671.605, y: 895.5, side: 'right' },
      'cn10-13': { x: 643.12, y: 924.12, side: 'right' },
      'cn10-14': { x: 671.625, y: 924.281, side: 'right' },
      'cn10-15': { x: 643.142, y: 952.679, side: 'right' },
      'cn10-16': { x: 671.595, y: 952.668, side: 'right' },
      'cn10-17': { x: 643.104, y: 981.365, side: 'right' },
      'cn10-18': { x: 671.595, y: 981.332, side: 'right' },
      'cn10-19': { x: 643.12, y: 1009.88, side: 'right' },
      'cn10-20': { x: 671.594, y: 1009.81, side: 'right' },
      'cn10-21': { x: 643.058, y: 1038.5, side: 'right' },
      'cn10-22': { x: 671.605, y: 1038.5, side: 'right' },
      'cn10-23': { x: 643.06, y: 1067.13, side: 'right' },
      'cn10-24': { x: 671.594, y: 1067.19, side: 'right' },
      'cn10-25': { x: 643.142, y: 1095.68, side: 'right' },
      'cn10-26': { x: 671.595, y: 1095.67, side: 'right' },
      'cn10-27': { x: 643.142, y: 1124.32, side: 'right' },
      'cn10-28': { x: 671.595, y: 1124.33, side: 'right' },
      'cn10-29': { x: 643.12, y: 1152.88, side: 'right' },
      'cn10-30': { x: 671.594, y: 1152.81, side: 'right' },
      'cn10-31': { x: 643.058, y: 1181.5, side: 'right' },
      'cn10-32': { x: 671.605, y: 1181.5, side: 'right' },
      'cn10-33': { x: 643.12, y: 1210.12, side: 'right' },
      'cn10-34': { x: 671.584, y: 1210.13, side: 'right' },
      'cn11-1': { x: 41.989, y: 437.646, side: 'left' },
      'cn11-2': { x: 70.434, y: 437.714, side: 'left' },
      'cn11-3': { x: 41.989, y: 466.354, side: 'left' },
      'cn11-4': { x: 70.4, y: 466.366, side: 'left' },
      'cn11-5': { x: 42.023, y: 494.857, side: 'left' },
      'cn11-6': { x: 70.434, y: 494.857, side: 'left' },
      'cn11-7': { x: 42.046, y: 523.554, side: 'left' },
      'cn11-8': { x: 70.4, y: 523.509, side: 'left' },
      'cn11-9': { x: 42.046, y: 552.126, side: 'left' },
      'cn11-10': { x: 70.469, y: 552.126, side: 'left' },
      'cn11-11': { x: 41.977, y: 580.72, side: 'left' },
      'cn11-12': { x: 70.469, y: 580.697, side: 'left' },
      'cn11-13': { x: 42.046, y: 609.269, side: 'left' },
      'cn11-14': { x: 70.469, y: 609.269, side: 'left' },
      'cn11-15': { x: 42.046, y: 637.84, side: 'left' },
      'cn11-16': { x: 70.469, y: 637.84, side: 'left' },
      'cn11-17': { x: 42.023, y: 666.491, side: 'left' },
      'cn11-18': { x: 70.469, y: 666.411, side: 'left' },
      'cn11-19': { x: 41.943, y: 695.086, side: 'left' },
      'cn11-20': { x: 70.514, y: 695.086, side: 'left' },
      'cn11-21': { x: 41.943, y: 723.657, side: 'left' },
      'cn11-22': { x: 70.549, y: 723.577, side: 'left' },
      'cn11-23': { x: 41.943, y: 752.229, side: 'left' },
      'cn11-24': { x: 70.594, y: 752.263, side: 'left' },
      'cn11-25': { x: 42.023, y: 780.834, side: 'left' },
      'cn11-26': { x: 70.594, y: 780.834, side: 'left' },
      'cn11-27': { x: 42.034, y: 809.497, side: 'left' },
      'cn11-28': { x: 70.651, y: 809.566, side: 'left' },
      'cn11-29': { x: 42.023, y: 837.977, side: 'left' },
      'cn11-30': { x: 70.594, y: 837.977, side: 'left' },
      'cn11-31': { x: 42.08, y: 866.709, side: 'left' },
      'cn11-32': { x: 70.651, y: 866.709, side: 'left' },
      'cn11-33': { x: 42.08, y: 895.28, side: 'left' },
      'cn11-34': { x: 70.651, y: 895.28, side: 'left' },
      'cn11-35': { x: 42.08, y: 923.851, side: 'left' },
      'cn11-36': { x: 70.651, y: 923.851, side: 'left' },
      'cn11-37': { x: 42.069, y: 952.503, side: 'left' },
      'cn11-38': { x: 70.64, y: 952.503, side: 'left' },
      'cn11-39': { x: 42.08, y: 980.994, side: 'left' },
      'cn11-40': { x: 70.651, y: 980.994, side: 'left' },
      'cn11-41': { x: 42.126, y: 1009.714, side: 'left' },
      'cn11-42': { x: 70.697, y: 1009.714, side: 'left' },
      'cn11-43': { x: 42.126, y: 1038.286, side: 'left' },
      'cn11-44': { x: 70.697, y: 1038.286, side: 'left' },
      'cn11-45': { x: 42.126, y: 1066.857, side: 'left' },
      'cn11-46': { x: 70.697, y: 1066.857, side: 'left' },
      'cn11-47': { x: 42.126, y: 1095.429, side: 'left' },
      'cn11-48': { x: 70.697, y: 1095.429, side: 'left' },
      'cn11-49': { x: 42.126, y: 1124.0, side: 'left' },
      'cn11-50': { x: 70.697, y: 1124.0, side: 'left' },
      'cn11-51': { x: 42.126, y: 1152.571, side: 'left' },
      'cn11-52': { x: 70.697, y: 1152.571, side: 'left' },
      'cn11-53': { x: 42.126, y: 1181.143, side: 'left' },
      'cn11-54': { x: 70.697, y: 1181.143, side: 'left' },
      'cn11-55': { x: 42.126, y: 1209.714, side: 'left' },
      'cn11-56': { x: 70.697, y: 1209.714, side: 'left' },
      'cn11-57': { x: 42.126, y: 1238.286, side: 'left' },
      'cn11-58': { x: 70.697, y: 1238.286, side: 'left' },
      'cn11-59': { x: 42.126, y: 1266.857, side: 'left' },
      'cn11-60': { x: 70.697, y: 1266.857, side: 'left' },
      'cn11-61': { x: 42.126, y: 1295.429, side: 'left' },
      'cn11-62': { x: 70.697, y: 1295.429, side: 'left' },
      'cn11-63': { x: 42.126, y: 1324.0, side: 'left' },
      'cn11-64': { x: 70.697, y: 1324.0, side: 'left' },
      'cn11-65': { x: 42.126, y: 1352.571, side: 'left' },
      'cn11-66': { x: 70.697, y: 1352.571, side: 'left' },
      'cn11-67': { x: 42.069, y: 1381.211, side: 'left' },
      'cn11-68': { x: 70.697, y: 1381.143, side: 'left' },
      'cn11-69': { x: 42.069, y: 1409.783, side: 'left' },
      'cn11-70': { x: 70.651, y: 1409.863, side: 'left' },
      'cn12-1': { x: 728.423, y: 437.714, side: 'right' },
      'cn12-2': { x: 756.869, y: 437.646, side: 'right' },
      'cn12-3': { x: 728.457, y: 466.366, side: 'right' },
      'cn12-4': { x: 756.811, y: 466.411, side: 'right' },
      'cn12-5': { x: 728.423, y: 494.857, side: 'right' },
      'cn12-6': { x: 756.834, y: 494.857, side: 'right' },
      'cn12-7': { x: 728.457, y: 523.509, side: 'right' },
      'cn12-8': { x: 756.811, y: 523.554, side: 'right' },
      'cn12-9': { x: 728.389, y: 552.126, side: 'right' },
      'cn12-10': { x: 756.811, y: 552.126, side: 'right' },
      'cn12-11': { x: 728.389, y: 580.697, side: 'right' },
      'cn12-12': { x: 756.811, y: 580.697, side: 'right' },
      'cn12-13': { x: 728.389, y: 609.269, side: 'right' },
      'cn12-14': { x: 756.914, y: 609.371, side: 'right' },
      'cn12-15': { x: 728.309, y: 637.863, side: 'right' },
      'cn12-16': { x: 756.811, y: 637.84, side: 'right' },
      'cn12-17': { x: 728.389, y: 666.411, side: 'right' },
      'cn12-18': { x: 756.834, y: 666.491, side: 'right' },
      'cn12-19': { x: 728.389, y: 694.983, side: 'right' },
      'cn12-20': { x: 756.914, y: 695.086, side: 'right' },
      'cn12-21': { x: 728.24, y: 723.611, side: 'right' },
      'cn12-22': { x: 756.834, y: 723.691, side: 'right' },
      'cn12-23': { x: 728.263, y: 752.263, side: 'right' },
      'cn12-24': { x: 756.914, y: 752.229, side: 'right' },
      'cn12-25': { x: 728.263, y: 780.834, side: 'right' },
      'cn12-26': { x: 756.834, y: 780.834, side: 'right' },
      'cn12-27': { x: 728.206, y: 809.566, side: 'right' },
      'cn12-28': { x: 756.823, y: 809.497, side: 'right' },
      'cn12-29': { x: 728.263, y: 837.977, side: 'right' },
      'cn12-30': { x: 756.834, y: 837.977, side: 'right' },
      'cn12-31': { x: 728.206, y: 866.709, side: 'right' },
      'cn12-32': { x: 756.777, y: 866.709, side: 'right' },
      'cn12-33': { x: 728.206, y: 895.28, side: 'right' },
      'cn12-34': { x: 756.777, y: 895.28, side: 'right' },
      'cn12-35': { x: 728.206, y: 923.851, side: 'right' },
      'cn12-36': { x: 756.777, y: 923.851, side: 'right' },
      'cn12-37': { x: 728.217, y: 952.503, side: 'right' },
      'cn12-38': { x: 756.789, y: 952.503, side: 'right' },
      'cn12-39': { x: 728.206, y: 980.994, side: 'right' },
      'cn12-40': { x: 756.777, y: 980.994, side: 'right' },
      'cn12-41': { x: 728.16, y: 1009.714, side: 'right' },
      'cn12-42': { x: 756.731, y: 1009.714, side: 'right' },
      'cn12-43': { x: 728.16, y: 1038.286, side: 'right' },
      'cn12-44': { x: 756.731, y: 1038.286, side: 'right' },
      'cn12-45': { x: 728.16, y: 1066.857, side: 'right' },
      'cn12-46': { x: 756.731, y: 1066.857, side: 'right' },
      'cn12-47': { x: 728.16, y: 1095.429, side: 'right' },
      'cn12-48': { x: 756.731, y: 1095.429, side: 'right' },
      'cn12-49': { x: 728.16, y: 1124.0, side: 'right' },
      'cn12-50': { x: 756.731, y: 1124.0, side: 'right' },
      'cn12-51': { x: 728.16, y: 1152.571, side: 'right' },
      'cn12-52': { x: 756.731, y: 1152.571, side: 'right' },
      'cn12-53': { x: 728.16, y: 1181.143, side: 'right' },
      'cn12-54': { x: 756.731, y: 1181.143, side: 'right' },
      'cn12-55': { x: 728.16, y: 1209.714, side: 'right' },
      'cn12-56': { x: 756.731, y: 1209.714, side: 'right' },
      'cn12-57': { x: 728.16, y: 1238.286, side: 'right' },
      'cn12-58': { x: 756.731, y: 1238.286, side: 'right' },
      'cn12-59': { x: 728.16, y: 1266.857, side: 'right' },
      'cn12-60': { x: 756.731, y: 1266.857, side: 'right' },
      'cn12-61': { x: 728.16, y: 1295.429, side: 'right' },
      'cn12-62': { x: 756.731, y: 1295.429, side: 'right' },
      'cn12-63': { x: 728.16, y: 1324.0, side: 'right' },
      'cn12-64': { x: 756.731, y: 1324.0, side: 'right' },
      'cn12-65': { x: 728.16, y: 1352.571, side: 'right' },
      'cn12-66': { x: 756.789, y: 1352.64, side: 'right' },
      'cn12-67': { x: 728.16, y: 1381.143, side: 'right' },
      'cn12-68': { x: 756.731, y: 1381.143, side: 'right' },
      'cn12-69': { x: 728.206, y: 1409.863, side: 'right' },
      'cn12-70': { x: 756.777, y: 1409.863, side: 'right' },
    },
    establishesScale: false,
    powerAnchors: { v3v3: 'cn8-7', ground: 'cn8-11' },
    usbPoint: { x: 444.5, y: 67 },
    shortLabel: 'Nucleo-F429ZI',
  },
  'stm32-nucleo-f439zi': {
    href: boardRenderSrc('stm32-nucleo-f439zi'),
    sourceWidth: 800, sourceHeight: 1648, imageWidthMm: 71.0572,
    leftPinX: 0, rightPinX: 0, firstPinY: 0, lastPinY: 1,
    pinsPerRail: 2, holeRadiusPx: 5.5, leftPrefix: 'left', rightPrefix: 'right',
    anchorPoints: {
      'cn8-1': { x: 128.426, y: 552.426, side: 'left' },
      'cn8-2': { x: 156.942, y: 552.5, side: 'left' },
      'cn8-3': { x: 128.397, y: 581.057, side: 'left' },
      'cn8-4': { x: 156.878, y: 581, side: 'left' },
      'cn8-5': { x: 128.385, y: 609.615, side: 'left' },
      'cn8-6': { x: 156.868, y: 609.584, side: 'left' },
      'cn8-7': { x: 128.405, y: 638.332, side: 'left' },
      'cn8-8': { x: 156.924, y: 638.185, side: 'left' },
      'cn8-9': { x: 128.405, y: 666.668, side: 'left' },
      'cn8-10': { x: 156.94, y: 666.874, side: 'left' },
      'cn8-11': { x: 128.385, y: 695.385, side: 'left' },
      'cn8-12': { x: 156.868, y: 695.416, side: 'left' },
      'cn8-13': { x: 128.396, y: 724, side: 'left' },
      'cn8-14': { x: 156.878, y: 724, side: 'left' },
      'cn8-15': { x: 128.372, y: 752.553, side: 'left' },
      'cn8-16': { x: 156.894, y: 752.532, side: 'left' },
      'cn9-1': { x: 128.405, y: 809.668, side: 'left' },
      'cn9-2': { x: 156.941, y: 809.758, side: 'left' },
      'cn9-3': { x: 128.385, y: 838.385, side: 'left' },
      'cn9-4': { x: 156.896, y: 838.365, side: 'left' },
      'cn9-5': { x: 128.365, y: 866.896, side: 'left' },
      'cn9-6': { x: 156.88, y: 866.88, side: 'left' },
      'cn9-7': { x: 128.395, y: 895.5, side: 'left' },
      'cn9-8': { x: 156.942, y: 895.5, side: 'left' },
      'cn9-9': { x: 128.375, y: 924.281, side: 'left' },
      'cn9-10': { x: 156.94, y: 924.126, side: 'left' },
      'cn9-11': { x: 128.405, y: 952.668, side: 'left' },
      'cn9-12': { x: 156.904, y: 952.713, side: 'left' },
      'cn9-13': { x: 128.405, y: 981.332, side: 'left' },
      'cn9-14': { x: 156.896, y: 981.365, side: 'left' },
      'cn9-15': { x: 128.406, y: 1009.81, side: 'left' },
      'cn9-16': { x: 156.94, y: 1009.87, side: 'left' },
      'cn9-17': { x: 128.395, y: 1038.5, side: 'left' },
      'cn9-18': { x: 156.942, y: 1038.5, side: 'left' },
      'cn9-19': { x: 128.363, y: 1067.23, side: 'left' },
      'cn9-20': { x: 156.88, y: 1067.12, side: 'left' },
      'cn9-21': { x: 128.405, y: 1095.67, side: 'left' },
      'cn9-22': { x: 156.904, y: 1095.71, side: 'left' },
      'cn9-23': { x: 128.405, y: 1124.33, side: 'left' },
      'cn9-24': { x: 156.904, y: 1124.29, side: 'left' },
      'cn9-25': { x: 128.363, y: 1152.77, side: 'left' },
      'cn9-26': { x: 156.88, y: 1152.88, side: 'left' },
      'cn9-27': { x: 128.395, y: 1181.5, side: 'left' },
      'cn9-28': { x: 156.942, y: 1181.5, side: 'left' },
      'cn9-29': { x: 128.416, y: 1210.13, side: 'left' },
      'cn9-30': { x: 156.88, y: 1210.12, side: 'left' },
      'cn7-1': { x: 643.058, y: 449.5, side: 'right' },
      'cn7-2': { x: 671.605, y: 449.5, side: 'right' },
      'cn7-3': { x: 643.12, y: 478.12, side: 'right' },
      'cn7-4': { x: 671.594, y: 478.188, side: 'right' },
      'cn7-5': { x: 643.104, y: 506.635, side: 'right' },
      'cn7-6': { x: 671.595, y: 506.668, side: 'right' },
      'cn7-7': { x: 643.096, y: 535.287, side: 'right' },
      'cn7-8': { x: 671.595, y: 535.332, side: 'right' },
      'cn7-9': { x: 643.06, y: 563.874, side: 'right' },
      'cn7-10': { x: 671.625, y: 563.719, side: 'right' },
      'cn7-11': { x: 643.058, y: 592.5, side: 'right' },
      'cn7-12': { x: 671.552, y: 592.479, side: 'right' },
      'cn7-13': { x: 643.12, y: 621.12, side: 'right' },
      'cn7-14': { x: 671.635, y: 621.104, side: 'right' },
      'cn7-15': { x: 643.104, y: 649.635, side: 'right' },
      'cn7-16': { x: 671.615, y: 649.615, side: 'right' },
      'cn7-17': { x: 643.096, y: 678.287, side: 'right' },
      'cn7-18': { x: 671.595, y: 678.332, side: 'right' },
      'cn7-19': { x: 643.06, y: 706.874, side: 'right' },
      'cn7-20': { x: 671.625, y: 706.719, side: 'right' },
      'cn10-1': { x: 643.106, y: 752.532, side: 'right' },
      'cn10-2': { x: 671.574, y: 752.574, side: 'right' },
      'cn10-3': { x: 643.06, y: 781.126, side: 'right' },
      'cn10-4': { x: 671.625, y: 781.281, side: 'right' },
      'cn10-5': { x: 643.059, y: 809.758, side: 'right' },
      'cn10-6': { x: 671.595, y: 809.668, side: 'right' },
      'cn10-7': { x: 643.104, y: 838.365, side: 'right' },
      'cn10-8': { x: 671.615, y: 838.385, side: 'right' },
      'cn10-9': { x: 643.12, y: 866.88, side: 'right' },
      'cn10-10': { x: 671.635, y: 866.896, side: 'right' },
      'cn10-11': { x: 643.058, y: 895.5, side: 'right' },
      'cn10-12': { x: 671.605, y: 895.5, side: 'right' },
      'cn10-13': { x: 643.12, y: 924.12, side: 'right' },
      'cn10-14': { x: 671.625, y: 924.281, side: 'right' },
      'cn10-15': { x: 643.142, y: 952.679, side: 'right' },
      'cn10-16': { x: 671.595, y: 952.668, side: 'right' },
      'cn10-17': { x: 643.104, y: 981.365, side: 'right' },
      'cn10-18': { x: 671.595, y: 981.332, side: 'right' },
      'cn10-19': { x: 643.12, y: 1009.88, side: 'right' },
      'cn10-20': { x: 671.594, y: 1009.81, side: 'right' },
      'cn10-21': { x: 643.058, y: 1038.5, side: 'right' },
      'cn10-22': { x: 671.605, y: 1038.5, side: 'right' },
      'cn10-23': { x: 643.06, y: 1067.13, side: 'right' },
      'cn10-24': { x: 671.594, y: 1067.19, side: 'right' },
      'cn10-25': { x: 643.142, y: 1095.68, side: 'right' },
      'cn10-26': { x: 671.595, y: 1095.67, side: 'right' },
      'cn10-27': { x: 643.142, y: 1124.32, side: 'right' },
      'cn10-28': { x: 671.595, y: 1124.33, side: 'right' },
      'cn10-29': { x: 643.12, y: 1152.88, side: 'right' },
      'cn10-30': { x: 671.594, y: 1152.81, side: 'right' },
      'cn10-31': { x: 643.058, y: 1181.5, side: 'right' },
      'cn10-32': { x: 671.605, y: 1181.5, side: 'right' },
      'cn10-33': { x: 643.12, y: 1210.12, side: 'right' },
      'cn10-34': { x: 671.584, y: 1210.13, side: 'right' },
      'cn11-1': { x: 41.989, y: 437.646, side: 'left' },
      'cn11-2': { x: 70.434, y: 437.714, side: 'left' },
      'cn11-3': { x: 41.989, y: 466.354, side: 'left' },
      'cn11-4': { x: 70.4, y: 466.366, side: 'left' },
      'cn11-5': { x: 42.023, y: 494.857, side: 'left' },
      'cn11-6': { x: 70.434, y: 494.857, side: 'left' },
      'cn11-7': { x: 42.046, y: 523.554, side: 'left' },
      'cn11-8': { x: 70.4, y: 523.509, side: 'left' },
      'cn11-9': { x: 42.046, y: 552.126, side: 'left' },
      'cn11-10': { x: 70.469, y: 552.126, side: 'left' },
      'cn11-11': { x: 41.977, y: 580.72, side: 'left' },
      'cn11-12': { x: 70.469, y: 580.697, side: 'left' },
      'cn11-13': { x: 42.046, y: 609.269, side: 'left' },
      'cn11-14': { x: 70.469, y: 609.269, side: 'left' },
      'cn11-15': { x: 42.046, y: 637.84, side: 'left' },
      'cn11-16': { x: 70.469, y: 637.84, side: 'left' },
      'cn11-17': { x: 42.023, y: 666.491, side: 'left' },
      'cn11-18': { x: 70.469, y: 666.411, side: 'left' },
      'cn11-19': { x: 41.943, y: 695.086, side: 'left' },
      'cn11-20': { x: 70.514, y: 695.086, side: 'left' },
      'cn11-21': { x: 41.943, y: 723.657, side: 'left' },
      'cn11-22': { x: 70.549, y: 723.577, side: 'left' },
      'cn11-23': { x: 41.943, y: 752.229, side: 'left' },
      'cn11-24': { x: 70.594, y: 752.263, side: 'left' },
      'cn11-25': { x: 42.023, y: 780.834, side: 'left' },
      'cn11-26': { x: 70.594, y: 780.834, side: 'left' },
      'cn11-27': { x: 42.034, y: 809.497, side: 'left' },
      'cn11-28': { x: 70.651, y: 809.566, side: 'left' },
      'cn11-29': { x: 42.023, y: 837.977, side: 'left' },
      'cn11-30': { x: 70.594, y: 837.977, side: 'left' },
      'cn11-31': { x: 42.08, y: 866.709, side: 'left' },
      'cn11-32': { x: 70.651, y: 866.709, side: 'left' },
      'cn11-33': { x: 42.08, y: 895.28, side: 'left' },
      'cn11-34': { x: 70.651, y: 895.28, side: 'left' },
      'cn11-35': { x: 42.08, y: 923.851, side: 'left' },
      'cn11-36': { x: 70.651, y: 923.851, side: 'left' },
      'cn11-37': { x: 42.069, y: 952.503, side: 'left' },
      'cn11-38': { x: 70.64, y: 952.503, side: 'left' },
      'cn11-39': { x: 42.08, y: 980.994, side: 'left' },
      'cn11-40': { x: 70.651, y: 980.994, side: 'left' },
      'cn11-41': { x: 42.126, y: 1009.714, side: 'left' },
      'cn11-42': { x: 70.697, y: 1009.714, side: 'left' },
      'cn11-43': { x: 42.126, y: 1038.286, side: 'left' },
      'cn11-44': { x: 70.697, y: 1038.286, side: 'left' },
      'cn11-45': { x: 42.126, y: 1066.857, side: 'left' },
      'cn11-46': { x: 70.697, y: 1066.857, side: 'left' },
      'cn11-47': { x: 42.126, y: 1095.429, side: 'left' },
      'cn11-48': { x: 70.697, y: 1095.429, side: 'left' },
      'cn11-49': { x: 42.126, y: 1124.0, side: 'left' },
      'cn11-50': { x: 70.697, y: 1124.0, side: 'left' },
      'cn11-51': { x: 42.126, y: 1152.571, side: 'left' },
      'cn11-52': { x: 70.697, y: 1152.571, side: 'left' },
      'cn11-53': { x: 42.126, y: 1181.143, side: 'left' },
      'cn11-54': { x: 70.697, y: 1181.143, side: 'left' },
      'cn11-55': { x: 42.126, y: 1209.714, side: 'left' },
      'cn11-56': { x: 70.697, y: 1209.714, side: 'left' },
      'cn11-57': { x: 42.126, y: 1238.286, side: 'left' },
      'cn11-58': { x: 70.697, y: 1238.286, side: 'left' },
      'cn11-59': { x: 42.126, y: 1266.857, side: 'left' },
      'cn11-60': { x: 70.697, y: 1266.857, side: 'left' },
      'cn11-61': { x: 42.126, y: 1295.429, side: 'left' },
      'cn11-62': { x: 70.697, y: 1295.429, side: 'left' },
      'cn11-63': { x: 42.126, y: 1324.0, side: 'left' },
      'cn11-64': { x: 70.697, y: 1324.0, side: 'left' },
      'cn11-65': { x: 42.126, y: 1352.571, side: 'left' },
      'cn11-66': { x: 70.697, y: 1352.571, side: 'left' },
      'cn11-67': { x: 42.069, y: 1381.211, side: 'left' },
      'cn11-68': { x: 70.697, y: 1381.143, side: 'left' },
      'cn11-69': { x: 42.069, y: 1409.783, side: 'left' },
      'cn11-70': { x: 70.651, y: 1409.863, side: 'left' },
      'cn12-1': { x: 728.423, y: 437.714, side: 'right' },
      'cn12-2': { x: 756.869, y: 437.646, side: 'right' },
      'cn12-3': { x: 728.457, y: 466.366, side: 'right' },
      'cn12-4': { x: 756.811, y: 466.411, side: 'right' },
      'cn12-5': { x: 728.423, y: 494.857, side: 'right' },
      'cn12-6': { x: 756.834, y: 494.857, side: 'right' },
      'cn12-7': { x: 728.457, y: 523.509, side: 'right' },
      'cn12-8': { x: 756.811, y: 523.554, side: 'right' },
      'cn12-9': { x: 728.389, y: 552.126, side: 'right' },
      'cn12-10': { x: 756.811, y: 552.126, side: 'right' },
      'cn12-11': { x: 728.389, y: 580.697, side: 'right' },
      'cn12-12': { x: 756.811, y: 580.697, side: 'right' },
      'cn12-13': { x: 728.389, y: 609.269, side: 'right' },
      'cn12-14': { x: 756.914, y: 609.371, side: 'right' },
      'cn12-15': { x: 728.309, y: 637.863, side: 'right' },
      'cn12-16': { x: 756.811, y: 637.84, side: 'right' },
      'cn12-17': { x: 728.389, y: 666.411, side: 'right' },
      'cn12-18': { x: 756.834, y: 666.491, side: 'right' },
      'cn12-19': { x: 728.389, y: 694.983, side: 'right' },
      'cn12-20': { x: 756.914, y: 695.086, side: 'right' },
      'cn12-21': { x: 728.24, y: 723.611, side: 'right' },
      'cn12-22': { x: 756.834, y: 723.691, side: 'right' },
      'cn12-23': { x: 728.263, y: 752.263, side: 'right' },
      'cn12-24': { x: 756.914, y: 752.229, side: 'right' },
      'cn12-25': { x: 728.263, y: 780.834, side: 'right' },
      'cn12-26': { x: 756.834, y: 780.834, side: 'right' },
      'cn12-27': { x: 728.206, y: 809.566, side: 'right' },
      'cn12-28': { x: 756.823, y: 809.497, side: 'right' },
      'cn12-29': { x: 728.263, y: 837.977, side: 'right' },
      'cn12-30': { x: 756.834, y: 837.977, side: 'right' },
      'cn12-31': { x: 728.206, y: 866.709, side: 'right' },
      'cn12-32': { x: 756.777, y: 866.709, side: 'right' },
      'cn12-33': { x: 728.206, y: 895.28, side: 'right' },
      'cn12-34': { x: 756.777, y: 895.28, side: 'right' },
      'cn12-35': { x: 728.206, y: 923.851, side: 'right' },
      'cn12-36': { x: 756.777, y: 923.851, side: 'right' },
      'cn12-37': { x: 728.217, y: 952.503, side: 'right' },
      'cn12-38': { x: 756.789, y: 952.503, side: 'right' },
      'cn12-39': { x: 728.206, y: 980.994, side: 'right' },
      'cn12-40': { x: 756.777, y: 980.994, side: 'right' },
      'cn12-41': { x: 728.16, y: 1009.714, side: 'right' },
      'cn12-42': { x: 756.731, y: 1009.714, side: 'right' },
      'cn12-43': { x: 728.16, y: 1038.286, side: 'right' },
      'cn12-44': { x: 756.731, y: 1038.286, side: 'right' },
      'cn12-45': { x: 728.16, y: 1066.857, side: 'right' },
      'cn12-46': { x: 756.731, y: 1066.857, side: 'right' },
      'cn12-47': { x: 728.16, y: 1095.429, side: 'right' },
      'cn12-48': { x: 756.731, y: 1095.429, side: 'right' },
      'cn12-49': { x: 728.16, y: 1124.0, side: 'right' },
      'cn12-50': { x: 756.731, y: 1124.0, side: 'right' },
      'cn12-51': { x: 728.16, y: 1152.571, side: 'right' },
      'cn12-52': { x: 756.731, y: 1152.571, side: 'right' },
      'cn12-53': { x: 728.16, y: 1181.143, side: 'right' },
      'cn12-54': { x: 756.731, y: 1181.143, side: 'right' },
      'cn12-55': { x: 728.16, y: 1209.714, side: 'right' },
      'cn12-56': { x: 756.731, y: 1209.714, side: 'right' },
      'cn12-57': { x: 728.16, y: 1238.286, side: 'right' },
      'cn12-58': { x: 756.731, y: 1238.286, side: 'right' },
      'cn12-59': { x: 728.16, y: 1266.857, side: 'right' },
      'cn12-60': { x: 756.731, y: 1266.857, side: 'right' },
      'cn12-61': { x: 728.16, y: 1295.429, side: 'right' },
      'cn12-62': { x: 756.731, y: 1295.429, side: 'right' },
      'cn12-63': { x: 728.16, y: 1324.0, side: 'right' },
      'cn12-64': { x: 756.731, y: 1324.0, side: 'right' },
      'cn12-65': { x: 728.16, y: 1352.571, side: 'right' },
      'cn12-66': { x: 756.789, y: 1352.64, side: 'right' },
      'cn12-67': { x: 728.16, y: 1381.143, side: 'right' },
      'cn12-68': { x: 756.731, y: 1381.143, side: 'right' },
      'cn12-69': { x: 728.206, y: 1409.863, side: 'right' },
      'cn12-70': { x: 756.777, y: 1409.863, side: 'right' },
    },
    establishesScale: false,
    powerAnchors: { v3v3: 'cn8-7', ground: 'cn8-11' },
    usbPoint: { x: 444.5, y: 67 },
    shortLabel: 'Nucleo-F439ZI',
  },
  // The CYD's three JST sockets, placed from the model's own coordinates at
  // 12 px/mm: four contacts 1.25 mm apart in each. A fitted socket is not a
  // hole, so the render gates list these anchors as such.
  'esp32-2432s028r': {
    href: boardRenderSrc('esp32-2432s028r'),
    sourceWidth: 608, sourceHeight: 1064, imageWidthMm: 50.6667,
    leftPinX: 0, rightPinX: 0, firstPinY: 0, lastPinY: 1,
    pinsPerRail: 2, holeRadiusPx: 5, leftPrefix: 'left', rightPrefix: 'right',
    anchorPoints: {
      'cn1-1': { x: 37.6, y: 347.5, side: 'left' },
      'cn1-2': { x: 37.6, y: 362.5, side: 'left' },
      'cn1-3': { x: 37.6, y: 377.5, side: 'left' },
      'cn1-4': { x: 37.6, y: 392.5, side: 'left' },
      'p3-1': { x: 37.6, y: 141.1, side: 'left' },
      'p3-2': { x: 37.6, y: 156.1, side: 'left' },
      'p3-3': { x: 37.6, y: 171.1, side: 'left' },
      'p3-4': { x: 37.6, y: 186.1, side: 'left' },
      'p1-1': { x: 446.5, y: 1007.2, side: 'right' },
      'p1-2': { x: 431.5, y: 1007.2, side: 'right' },
      'p1-3': { x: 416.5, y: 1007.2, side: 'right' },
      'p1-4': { x: 401.5, y: 1007.2, side: 'right' },
    },
    establishesScale: false,
    powerAnchors: { v3v3: 'cn1-4', ground: 'cn1-1' },
    usbPoint: { x: 304, y: 1052 },
    shortLabel: 'ESP32-2432S028R',
  },
  'arduino-mega-2560-rev3': {
    href: boardRenderSrc('arduino-mega-2560-rev3'),
    sourceWidth: 800, sourceHeight: 1613, imageWidthMm: 54.1117,
    leftPinX: 0, rightPinX: 0, firstPinY: 0, lastPinY: 1,
    pinsPerRail: 2, holeRadiusPx: 7.39, leftPrefix: 'left', rightPrefix: 'right',
    anchorPoints: {
      'left-1': { x: 42.9606, y: 229.9302, side: 'left' },
      'left-2': { x: 42.9606, y: 267.4821, side: 'left' },
      'left-3': { x: 42.9606, y: 305.034, side: 'left' },
      'left-4': { x: 42.9606, y: 342.586, side: 'left' },
      'left-5': { x: 42.9606, y: 380.138, side: 'left' },
      'left-6': { x: 42.9606, y: 417.69, side: 'left' },
      'left-7': { x: 42.9606, y: 455.2419, side: 'left' },
      'left-8': { x: 42.9606, y: 492.794, side: 'left' },
      'left-9': { x: 42.9606, y: 567.8979, side: 'left' },
      'left-10': { x: 42.9606, y: 605.4498, side: 'left' },
      'left-11': { x: 42.9606, y: 643.0019, side: 'left' },
      'left-12': { x: 42.9606, y: 680.5538, side: 'left' },
      'left-13': { x: 42.9606, y: 718.1057, side: 'left' },
      'left-14': { x: 42.9606, y: 755.6577, side: 'left' },
      'left-15': { x: 42.9606, y: 793.2097, side: 'left' },
      'left-16': { x: 42.9606, y: 830.7617, side: 'left' },
      'left-17': { x: 42.9606, y: 890.8448, side: 'left' },
      'left-18': { x: 42.9606, y: 928.3968, side: 'left' },
      'left-19': { x: 42.9606, y: 965.9488, side: 'left' },
      'left-20': { x: 42.9606, y: 1003.5007, side: 'left' },
      'left-21': { x: 42.9606, y: 1041.0527, side: 'left' },
      'left-22': { x: 42.9606, y: 1078.6047, side: 'left' },
      'left-23': { x: 42.9606, y: 1116.1566, side: 'left' },
      'left-24': { x: 42.9606, y: 1153.7087, side: 'left' },
      'left-25': { x: 42.9606, y: 1191.2606, side: 'left' },
      'left-26': { x: 42.9606, y: 1228.8126, side: 'left' },
      'right-1': { x: 756.448, y: 154.8262, side: 'right' },
      'right-2': { x: 756.448, y: 192.3781, side: 'right' },
      'right-3': { x: 756.448, y: 229.9302, side: 'right' },
      'right-4': { x: 756.448, y: 267.4821, side: 'right' },
      'right-5': { x: 756.448, y: 305.034, side: 'right' },
      'right-6': { x: 756.448, y: 342.586, side: 'right' },
      'right-7': { x: 756.448, y: 380.138, side: 'right' },
      'right-8': { x: 756.448, y: 417.69, side: 'right' },
      'right-9': { x: 756.448, y: 492.794, side: 'right' },
      'right-10': { x: 756.448, y: 530.3459, side: 'right' },
      'right-11': { x: 756.448, y: 567.8979, side: 'right' },
      'right-12': { x: 756.448, y: 605.4498, side: 'right' },
      'right-13': { x: 756.448, y: 643.0019, side: 'right' },
      'right-14': { x: 756.448, y: 680.5538, side: 'right' },
      'right-15': { x: 756.448, y: 718.1057, side: 'right' },
      'right-16': { x: 756.448, y: 755.6577, side: 'right' },
      'right-17': { x: 756.448, y: 830.7617, side: 'right' },
      'right-18': { x: 756.448, y: 868.3136, side: 'right' },
      'right-19': { x: 756.448, y: 905.8656, side: 'right' },
      'right-20': { x: 756.448, y: 943.4176, side: 'right' },
      'right-21': { x: 756.448, y: 980.9696, side: 'right' },
      'right-22': { x: 756.448, y: 1018.5215, side: 'right' },
      'right-23': { x: 756.448, y: 1056.0735, side: 'right' },
      'right-24': { x: 756.448, y: 1093.6254, side: 'right' },
      'top-1': { x: 42.9606, y: 117.2743, side: 'left' },
      'top-2': { x: 42.9606, y: 79.7222, side: 'left' },
      'top-3': { x: 80.5126, y: 117.2743, side: 'left' },
      'top-4': { x: 80.5126, y: 79.7222, side: 'left' },
      'top-5': { x: 118.0645, y: 117.2743, side: 'left' },
      'top-6': { x: 118.0645, y: 79.7222, side: 'left' },
      'top-7': { x: 155.6165, y: 117.2743, side: 'left' },
      'top-8': { x: 155.6165, y: 79.7222, side: 'left' },
      'top-9': { x: 193.1685, y: 117.2743, side: 'left' },
      'top-10': { x: 193.1685, y: 79.7222, side: 'left' },
      'top-11': { x: 230.7204, y: 117.2743, side: 'left' },
      'top-12': { x: 230.7204, y: 79.7222, side: 'left' },
      'top-13': { x: 268.2724, y: 117.2743, side: 'left' },
      'top-14': { x: 268.2724, y: 79.7222, side: 'left' },
      'top-15': { x: 305.8244, y: 117.2743, side: 'left' },
      'top-16': { x: 305.8244, y: 79.7222, side: 'left' },
      'top-17': { x: 343.3764, y: 117.2743, side: 'left' },
      'top-18': { x: 343.3764, y: 79.7222, side: 'left' },
      'top-19': { x: 380.9283, y: 117.2743, side: 'left' },
      'top-20': { x: 380.9283, y: 79.7222, side: 'left' },
      'top-21': { x: 418.4803, y: 117.2743, side: 'right' },
      'top-22': { x: 418.4803, y: 79.7222, side: 'right' },
      'top-23': { x: 456.0323, y: 117.2743, side: 'right' },
      'top-24': { x: 456.0323, y: 79.7222, side: 'right' },
      'top-25': { x: 493.5843, y: 117.2743, side: 'right' },
      'top-26': { x: 493.5843, y: 79.7222, side: 'right' },
      'top-27': { x: 531.1362, y: 117.2743, side: 'right' },
      'top-28': { x: 531.1362, y: 79.7222, side: 'right' },
      'top-29': { x: 568.6882, y: 117.2743, side: 'right' },
      'top-30': { x: 568.6882, y: 79.7222, side: 'right' },
      'top-31': { x: 606.2401, y: 117.2743, side: 'right' },
      'top-32': { x: 606.2401, y: 79.7222, side: 'right' },
      'top-33': { x: 643.7921, y: 117.2743, side: 'right' },
      'top-34': { x: 643.7921, y: 79.7222, side: 'right' },
      'top-35': { x: 681.3441, y: 117.2743, side: 'right' },
      'top-36': { x: 681.3441, y: 79.7222, side: 'right' },
    },
    establishesScale: false,
    powerAnchors: { v3v3: 'right-21', ground: 'left-23' },
    shortLabel: 'Arduino Mega 2560',
  },
  // Rebuilt 2026-11-30 from Adafruit's Feather specification: the 12-pin row
  // starts 0.4 in further from USB than the 16-pin row, so the pads are exact
  // points projected from the model, each checked against its hole.
  'adafruit-feather-esp32-s3': {
    href: boardRenderSrc('adafruit-feather-esp32-s3'),
    sourceWidth: 800, sourceHeight: 1936, imageWidthMm: 23.2792,
    leftPinX: 0, rightPinX: 0, firstPinY: 0, lastPinY: 1,
    pinsPerRail: 2, holeRadiusPx: 17.18, leftPrefix: 'left', rightPrefix: 'right',
    anchorPoints: {
      'left-1': { x: 52.0497, y: 224.2783, side: 'left' },
      'left-2': { x: 52.0497, y: 311.5664, side: 'left' },
      'left-3': { x: 52.0497, y: 398.8547, side: 'left' },
      'left-4': { x: 52.0497, y: 486.143, side: 'left' },
      'left-5': { x: 52.0497, y: 573.4313, side: 'left' },
      'left-6': { x: 52.0497, y: 660.7195, side: 'left' },
      'left-7': { x: 52.0497, y: 748.0078, side: 'left' },
      'left-8': { x: 52.0497, y: 835.2961, side: 'left' },
      'left-9': { x: 52.0497, y: 922.5844, side: 'left' },
      'left-10': { x: 52.0497, y: 1009.8726, side: 'left' },
      'left-11': { x: 52.0497, y: 1097.1609, side: 'left' },
      'left-12': { x: 52.0497, y: 1184.4492, side: 'left' },
      'right-1': { x: 750.3559, y: 224.2783, side: 'right' },
      'right-2': { x: 750.3559, y: 311.5664, side: 'right' },
      'right-3': { x: 750.3559, y: 398.8547, side: 'right' },
      'right-4': { x: 750.3559, y: 486.143, side: 'right' },
      'right-5': { x: 750.3559, y: 573.4313, side: 'right' },
      'right-6': { x: 750.3559, y: 660.7195, side: 'right' },
      'right-7': { x: 750.3559, y: 748.0078, side: 'right' },
      'right-8': { x: 750.3559, y: 835.2961, side: 'right' },
      'right-9': { x: 750.3559, y: 922.5844, side: 'right' },
      'right-10': { x: 750.3559, y: 1009.8726, side: 'right' },
      'right-11': { x: 750.3559, y: 1097.1609, side: 'right' },
      'right-12': { x: 750.3559, y: 1184.4492, side: 'right' },
      'right-13': { x: 750.3559, y: 1271.7374, side: 'right' },
      'right-14': { x: 750.3559, y: 1359.0257, side: 'right' },
      'right-15': { x: 750.3559, y: 1446.3139, side: 'right' },
      'right-16': { x: 750.3559, y: 1533.6022, side: 'right' },
    },
    establishesScale: false,
    powerAnchors: { v3v3: 'right-14', ground: 'right-13' },
    shortLabel: 'Feather ESP32-S3',
  },
  // Rebuilt 2026-11-30 like the Feather ESP32-S3: Adafruit's 12 + 16 headers,
  // the 12-pin row level with the 16-pin row's first twelve pads. Exact
  // points projected from the model, each checked against its hole.
  'adafruit-feather-esp32-v2': {
    href: boardRenderSrc('adafruit-feather-esp32-v2'),
    sourceWidth: 800, sourceHeight: 1936, imageWidthMm: 23.2792,
    leftPinX: 0, rightPinX: 0, firstPinY: 0, lastPinY: 1,
    pinsPerRail: 2, holeRadiusPx: 16.8, leftPrefix: 'left', rightPrefix: 'right',
    anchorPoints: {
      'left-1': { x: 52.0497, y: 224.278, side: 'left' },
      'left-2': { x: 52.0497, y: 311.566, side: 'left' },
      'left-3': { x: 52.0497, y: 398.855, side: 'left' },
      'left-4': { x: 52.0497, y: 486.143, side: 'left' },
      'left-5': { x: 52.0497, y: 573.431, side: 'left' },
      'left-6': { x: 52.0497, y: 660.72, side: 'left' },
      'left-7': { x: 52.0497, y: 748.008, side: 'left' },
      'left-8': { x: 52.0497, y: 835.296, side: 'left' },
      'left-9': { x: 52.0497, y: 922.584, side: 'left' },
      'left-10': { x: 52.0497, y: 1009.87, side: 'left' },
      'left-11': { x: 52.0497, y: 1097.16, side: 'left' },
      'left-12': { x: 52.0497, y: 1184.45, side: 'left' },
      'right-1': { x: 750.356, y: 224.278, side: 'right' },
      'right-2': { x: 750.356, y: 311.566, side: 'right' },
      'right-3': { x: 750.356, y: 398.855, side: 'right' },
      'right-4': { x: 750.356, y: 486.143, side: 'right' },
      'right-5': { x: 750.356, y: 573.431, side: 'right' },
      'right-6': { x: 750.356, y: 660.72, side: 'right' },
      'right-7': { x: 750.356, y: 748.008, side: 'right' },
      'right-8': { x: 750.356, y: 835.296, side: 'right' },
      'right-9': { x: 750.356, y: 922.584, side: 'right' },
      'right-10': { x: 750.356, y: 1009.87, side: 'right' },
      'right-11': { x: 750.356, y: 1097.16, side: 'right' },
      'right-12': { x: 750.356, y: 1184.45, side: 'right' },
      'right-13': { x: 750.356, y: 1271.74, side: 'right' },
      'right-14': { x: 750.356, y: 1359.03, side: 'right' },
      'right-15': { x: 750.356, y: 1446.31, side: 'right' },
      'right-16': { x: 750.356, y: 1533.6, side: 'right' },
    },
    establishesScale: false,
    powerAnchors: { v3v3: 'right-15', ground: 'right-13' },
    shortLabel: 'Feather ESP32 V2',
  },
  // Rebuilt 2026-11-30 with Adafruit's 12 + 16 headers. The side-entry JST
  // hangs past the left edge, so the image is wider than the board.
  'esp8266-adafruit-feather-huzzah': {
    href: boardRenderSrc('esp8266-adafruit-feather-huzzah'),
    sourceWidth: 800, sourceHeight: 1655, imageWidthMm: 27.8172,
    leftPinX: 0, rightPinX: 0, firstPinY: 0, lastPinY: 1,
    pinsPerRail: 2, holeRadiusPx: 14.0, leftPrefix: 'left', rightPrefix: 'right',
    anchorPoints: {
      'left-1': { x: 173.09, y: 188.864, side: 'left' },
      'left-2': { x: 173.09, y: 261.912, side: 'left' },
      'left-3': { x: 173.09, y: 334.961, side: 'left' },
      'left-4': { x: 173.09, y: 408.009, side: 'left' },
      'left-5': { x: 173.09, y: 481.057, side: 'left' },
      'left-6': { x: 173.09, y: 554.105, side: 'left' },
      'left-7': { x: 173.09, y: 627.153, side: 'left' },
      'left-8': { x: 173.09, y: 700.201, side: 'left' },
      'left-9': { x: 173.09, y: 773.25, side: 'left' },
      'left-10': { x: 173.09, y: 846.298, side: 'left' },
      'left-11': { x: 173.09, y: 919.346, side: 'left' },
      'left-12': { x: 173.09, y: 992.394, side: 'left' },
      'right-1': { x: 757.476, y: 188.864, side: 'right' },
      'right-2': { x: 757.476, y: 261.912, side: 'right' },
      'right-3': { x: 757.476, y: 334.961, side: 'right' },
      'right-4': { x: 757.476, y: 408.009, side: 'right' },
      'right-5': { x: 757.476, y: 481.057, side: 'right' },
      'right-6': { x: 757.476, y: 554.105, side: 'right' },
      'right-7': { x: 757.476, y: 627.153, side: 'right' },
      'right-8': { x: 757.476, y: 700.201, side: 'right' },
      'right-9': { x: 757.476, y: 773.25, side: 'right' },
      'right-10': { x: 757.476, y: 846.298, side: 'right' },
      'right-11': { x: 757.476, y: 919.346, side: 'right' },
      'right-12': { x: 757.476, y: 992.394, side: 'right' },
      'right-13': { x: 757.476, y: 1065.44, side: 'right' },
      'right-14': { x: 757.476, y: 1138.49, side: 'right' },
      'right-15': { x: 757.476, y: 1211.54, side: 'right' },
      'right-16': { x: 757.476, y: 1284.59, side: 'right' },
    },
    establishesScale: false,
    powerAnchors: { v3v3: 'right-15', ground: 'right-13' },
    shortLabel: 'Feather HUZZAH',
  },
  // Dig-Uno connections are terminal screws and scattered headers, not two
  // rails. Every point is projected from its Blender connection geometry.
  'quinled-dig-uno': {
    href: boardRenderSrc('quinled-dig-uno'),
    sourceWidth: 800, sourceHeight: 644, imageWidthMm: 49.9492,
    leftPinX: 0, rightPinX: 0, firstPinY: 0, lastPinY: 1,
    pinsPerRail: 2, holeRadiusPx: 8, leftPrefix: 'left', rightPrefix: 'right',
    anchorPoints: {
      'left-1': { x: 63.6585, y: 241.6785, side: 'left' },
      'left-2': { x: 63.6585, y: 369.8085, side: 'left' },
      'left-3': { x: 303.9024, y: 565.2069, side: 'left' },
      'left-4': { x: 480.0813, y: 594.0362, side: 'left' },
      'left-5': { x: 528.1301, y: 594.0362, side: 'left' },
      'left-6': { x: 400, y: 84.7191, side: 'left' },
      'left-7': { x: 464.065, y: 84.7191, side: 'left' },
      'left-8': { x: 576.1789, y: 49.4833, side: 'left' },
      'right-1': { x: 480.0813, y: 49.4833, side: 'right' },
      'right-2': { x: 528.1301, y: 49.4833, side: 'right' },
      'right-3': { x: 736.3415, y: 273.711, side: 'right' },
      'right-4': { x: 736.3415, y: 385.8248, side: 'right' },
      'right-5': { x: 736.3415, y: 497.9386, side: 'right' },
      'right-6': { x: 736.3415, y: 161.5972, side: 'right' },
      'right-7': { x: 576.1789, y: 517.1581, side: 'right' },
      'right-8': { x: 624.2277, y: 517.1581, side: 'right' },
    },
    establishesScale: false,
    powerAnchors: { v3v3: 'left-6', ground: 'left-2' },
    usbPoint: { x: 138.935, y: 329.7679 },
    shortLabel: 'QuinLED Dig-Uno',
  },
  // Dig-Quad uses the same scattered-anchor path as Dig-Uno. The 100 mm
  // assembly is independently fitted so compact development boards keep their
  // existing readable scale.
  'quinled-dig-quad': {
    href: boardRenderSrc('quinled-dig-quad'),
    // Remodelled 2026-11-30 from QuinLED's top-down v3.1r2 render: Button,
    // Q1 and Q2 on the header right of the ESP32; A0, 1-wire, Q3, Q4 and 3V3
    // on the one left of it. No header carries SDA or SCL.
    sourceWidth: 800, sourceHeight: 391, imageWidthMm: 102.332,
    leftPinX: 0, rightPinX: 0, firstPinY: 0, lastPinY: 1,
    pinsPerRail: 2, holeRadiusPx: 5.5, leftPrefix: 'left', rightPrefix: 'right',
    anchorPoints: {
      'left-1': { x: 56.4007, y: 336.8654, side: 'left' },
      'left-2': { x: 616.9292, y: 140.5631, side: 'right' },
      'left-3': { x: 616.9292, y: 180.277, side: 'right' },
      'left-4': { x: 616.9292, y: 160.4201, side: 'right' },
      'left-5': { x: 322.0459, y: 220.3818, side: 'left' },
      'left-6': { x: 322.0459, y: 141.1104, side: 'left' },
      'left-7': { x: 322.0459, y: 160.8891, side: 'left' },
      'right-1': { x: 740.4488, y: 336.8654, side: 'right' },
      'right-2': { x: 322.0459, y: 200.603, side: 'left' },
      'right-3': { x: 322.0459, y: 180.7461, side: 'left' },
      'right-4': { x: 404.1317, y: 33.5389, side: 'left' },
      'right-5': { x: 443.9237, y: 33.5389, side: 'left' },
      'right-6': { x: 483.7939, y: 33.5389, side: 'right' },
      'right-7': { x: 523.4296, y: 33.5389, side: 'right' },
      'right-8': { x: 773.2049, y: 37.995, side: 'right' },
      'right-9': { x: 71.7233, y: 40.4966, side: 'left' },
    },
    establishesScale: false,
    powerAnchors: { v3v3: 'left-5', ground: 'right-1' },
    usbPoint: { x: 462.8425, y: 305.2037 },
    shortLabel: 'QuinLED Dig-Quad',
  },
}

/**
 * Boards use one physical scale until a large controller would overflow this
 * fixed sheet slot. That board alone is reduced to fit; otherwise adding a
 * 49 mm Dig-Uno would shrink every existing header until adjacent wire exits
 * become indistinguishable.
 *
 * Each board is centred in the slot and bottom-aligned to a shared baseline, so
 * every render's USB end sits at the same height. Bottom-aligning is also what
 * banks a shorter board's slack *above* it, opening the band between the
 * wiring-plan callout and the board that lets a left-rail wire cross the top
 * instead of looping under the whole board.
 */
export const CONTROLLER_SLOT_X = 74
const CONTROLLER_SLOT_WIDTH = 184
export const CONTROLLER_SLOT_CENTER_X = CONTROLLER_SLOT_X + (CONTROLLER_SLOT_WIDTH / 2)
const CONTROLLER_BASELINE_Y = 530
/** Ceiling for the column: the wiring-plan callout ends at y=96. */
const CONTROLLER_SLOT_TOP_Y = 104
const CONTROLLER_SLOT_HEIGHT = CONTROLLER_BASELINE_Y - CONTROLLER_SLOT_TOP_Y

/**
 * One scale for all boards, set by whichever runs out of room first. The widest
 * board can't exceed the slot and the tallest can't reach the callout — the
 * S3-DevKitC is 2.75x as tall as it is wide, so at width-only scale it would
 * have run straight through the callout.
 */
const CONTROLLER_UNITS_PER_MM = Math.min(
  CONTROLLER_SLOT_WIDTH / Math.max(...Object.entries(CONTROLLER_SPECS)
    .filter(([, spec]) => spec.establishesScale !== false).map(([, spec]) => spec.imageWidthMm)),
  CONTROLLER_SLOT_HEIGHT / Math.max(...Object.entries(CONTROLLER_SPECS)
    .filter(([, spec]) => spec.establishesScale !== false)
    .map(([, spec]) => spec.imageWidthMm * (spec.sourceHeight / spec.sourceWidth))),
)

/** Gap between a board and its underside inset, and the inset's largest scale. */
const UNDERSIDE_GAP = 8
const UNDERSIDE_MAX_SCALE = 0.6
/** Room above the inset for its caption. */
const UNDERSIDE_CAPTION_HEIGHT = 16
/**
 * The inset's tallest extent. The right-rail wires run right past it, so it
 * stays in the slot's upper band: clear of every wire on the Teensy 4.0, and
 * of all but the 4.1's top few pins (24-32), which then cross over it.
 */
const UNDERSIDE_MAX_HEIGHT = 170

const CONTROLLER_RENDERS: Record<string, ControllerRender> = Object.fromEntries(
  Object.entries(CONTROLLER_SPECS).map(([id, { underside, ...spec }]) => {
    const naturalWidth = spec.imageWidthMm * CONTROLLER_UNITS_PER_MM
    const naturalHeight = naturalWidth * (spec.sourceHeight / spec.sourceWidth)
    const fit = Math.min(1, CONTROLLER_SLOT_WIDTH / naturalWidth, CONTROLLER_SLOT_HEIGHT / naturalHeight)
    const width = naturalWidth * fit
    const height = width * (spec.sourceHeight / spec.sourceWidth)
    if (!underside) {
      return [id, {
        ...spec,
        width,
        height,
        x: CONTROLLER_SLOT_X + ((CONTROLLER_SLOT_WIDTH - width) / 2),
        y: CONTROLLER_BASELINE_Y - height,
      }]
    }
    // Top-aligned in the slot, so on a short board the inset clears the
    // right-rail wires below it entirely.
    const scale = Math.min(
      UNDERSIDE_MAX_SCALE,
      (CONTROLLER_SLOT_WIDTH - width - UNDERSIDE_GAP) / width,
      UNDERSIDE_MAX_HEIGHT / height,
    )
    return [id, {
      ...spec,
      width,
      height,
      x: CONTROLLER_SLOT_X,
      y: CONTROLLER_BASELINE_Y - height,
      underside: {
        ...underside,
        x: CONTROLLER_SLOT_X + width + UNDERSIDE_GAP,
        y: CONTROLLER_SLOT_TOP_Y + UNDERSIDE_CAPTION_HEIGHT,
        width: width * scale,
        height: height * scale,
      },
    }]
  })
)

/** Sheet width of the converter where the USB power block would otherwise sit. */
export const CONVERTER_SHEET_WIDTH = 184

export function controllerRender(boardProfile: PhysicalBoardProfile): ControllerRender | undefined {
  return CONTROLLER_RENDERS[boardProfile.id]
}

/**
 * A custom board's schematic, placed in the controller slot.
 *
 * Drawn from the same geometry as its SVG, with one transform for artwork and
 * terminals alike, so a wire always ends on the pad the label names. It is
 * sized to fit the slot rather than to scale: the drawing is schematic, so it
 * makes no claim about the board's physical size.
 */
export interface CustomControllerLayout {
  x: number
  y: number
  width: number
  height: number
  scale: number
  geometry: CustomBoardGeometry
}

export function customControllerLayout(boardProfile: PhysicalBoardProfile): CustomControllerLayout | undefined {
  if (!boardProfile.custom) return undefined
  const geometry = customBoardGeometry(boardProfile.custom.definition)
  const scale = Math.min(CONTROLLER_SLOT_WIDTH / geometry.width, CONTROLLER_SLOT_HEIGHT / geometry.height)
  const width = geometry.width * scale
  const height = geometry.height * scale
  return {
    x: CONTROLLER_SLOT_X + ((CONTROLLER_SLOT_WIDTH - width) / 2),
    y: CONTROLLER_BASELINE_Y - height,
    width,
    height,
    scale,
    geometry,
  }
}

/** The sheet box of whichever controller artwork is drawn. */
export function controllerBox(boardProfile: PhysicalBoardProfile): { y: number; height: number } | undefined {
  return controllerRender(boardProfile) ?? customControllerLayout(boardProfile)
}

export function customPadPoint(layout: CustomControllerLayout, pad: CustomBoardPad): ControllerTerminalPoint {
  return { x: layout.x + (pad.x * layout.scale), y: layout.y + (pad.y * layout.scale), side: pad.side, mapped: true }
}

/** Diagram units between adjacent pads on a render's header. */
function controllerPadPitch(render: ControllerRender) {
  if (render.anchorPoints) {
    const points = Object.values(render.anchorPoints)
    let nearest = Number.POSITIVE_INFINITY
    for (let a = 0; a < points.length; a += 1) {
      for (let b = a + 1; b < points.length; b += 1) {
        nearest = Math.min(nearest, Math.hypot(points[a].x - points[b].x, points[a].y - points[b].y))
      }
    }
    if (Number.isFinite(nearest)) return (nearest / render.sourceWidth) * render.width
  }
  const sourcePitch = (render.lastPinY - render.firstPinY) / (render.pinsPerRail - 1)
  return (sourcePitch / render.sourceHeight) * render.height
}

/**
 * Terminal dot radius, capped so a dot never spills onto its neighbours.
 *
 * This was a flat 6, sized against the DevKitC's roomy 15.8-unit pitch. The
 * ESP-32D packs 15 pads into a shorter board — an 11-unit pitch — where a
 * 12-across dot swallows the pads either side of it and stops reading as
 * "this pin".
 */
const CONTROLLER_TERMINAL_RADIUS = 6

export function controllerTerminalRadius(render: ControllerRender) {
  return Math.min(CONTROLLER_TERMINAL_RADIUS, controllerPadPitch(render) * 0.42)
}

export type ControllerTerminalPoint = {
  x: number
  y: number
  side: 'left' | 'right'
  mapped: boolean
  /** A pad on the underside inset rather than the board's top view. */
  underside?: boolean
}

export function controllerConnectionY(index: number, count: number) {
  if (count <= 1) return 350
  return 252 + ((194 * index) / (count - 1))
}

/** Map a point in the artwork's pixel space onto the diagram canvas. */
function renderSourcePoint(render: ControllerRender, sourceX: number, sourceY: number) {
  return {
    x: render.x + ((sourceX / render.sourceWidth) * render.width),
    y: render.y + ((sourceY / render.sourceHeight) * render.height),
  }
}

/** The pad a board profile's anchor id names, or undefined if it isn't a header pad. */
export function renderTerminalPoint(
  render: ControllerRender,
  anchorId: string | undefined,
): ControllerTerminalPoint | undefined {
  const exact = anchorId ? render.anchorPoints?.[anchorId] : undefined
  if (exact) return { ...renderSourcePoint(render, exact.x, exact.y), side: exact.side, mapped: true }
  const under = anchorId ? render.underside?.anchorPoints[anchorId] : undefined
  if (under && render.underside) {
    const inset = render.underside
    return {
      x: inset.x + ((under.x / render.sourceWidth) * inset.width),
      y: inset.y + ((under.y / render.sourceHeight) * inset.height),
      side: 'right',
      mapped: true,
      underside: true,
    }
  }
  const match = new RegExp(`^(${render.leftPrefix}|${render.rightPrefix})-(\\d+)$`).exec(anchorId ?? '')
  if (!match) return undefined
  const pinIndex = Number(match[2]) - 1
  if (pinIndex < 0 || pinIndex >= render.pinsPerRail) return undefined
  const side = match[1] === render.leftPrefix ? 'left' : 'right'
  const sourceX = side === 'left' ? render.leftPinX : render.rightPinX
  const pitch = (render.lastPinY - render.firstPinY) / (render.pinsPerRail - 1)
  return { ...renderSourcePoint(render, sourceX, render.firstPinY + (pinIndex * pitch)), side, mapped: true }
}

export function controllerConnectionPoint(
  connection: PhysicalDiagramConnection,
  index: number,
  count: number,
  boardProfile: PhysicalBoardProfile,
): ControllerTerminalPoint {
  const render = controllerRender(boardProfile)
  if (render) {
    const point = renderTerminalPoint(render, connection.boardAnchorId)
    if (point) return point
  }
  const custom = customControllerLayout(boardProfile)
  const pad = custom && connection.boardAnchorId ? custom.geometry.padsBySlotId.get(connection.boardAnchorId) : undefined
  if (custom && pad) return customPadPoint(custom, pad)
  return { x: 280, y: controllerConnectionY(index, count), side: 'right', mapped: false }
}

/**
 * Where a controller rail meets the sheet. A custom board answers only with
 * pads it declares — 3V3 is a 3.3 V output, USB only when USB power was
 * chosen — and a rail it lacks is undefined rather than a stock coordinate.
 * A measured board with no USB, such as the WT32-ETH01, has no USB point.
 */
export function controllerPowerPoint(
  kind: '3v3' | 'ground' | 'usb',
  boardProfile: PhysicalBoardProfile,
): ControllerTerminalPoint | undefined {
  const custom = customControllerLayout(boardProfile)
  if (custom) {
    if (kind === 'usb') {
      if (boardProfile.custom?.definition.controllerPower !== 'usb') return undefined
      const { body } = custom.geometry
      return {
        x: custom.x + ((body.x + (body.width / 2)) * custom.scale),
        y: custom.y + ((body.y + body.height) * custom.scale),
        side: 'right',
        mapped: true,
      }
    }
    const pad = kind === 'ground'
      ? customBoardPowerPad(custom.geometry, 'ground')
      : customBoardPowerPad(custom.geometry, 'supply', 3.3, 'output')
    return pad ? customPadPoint(custom, pad) : undefined
  }
  const render = controllerRender(boardProfile)
  if (render) {
    if (kind === '3v3') return render.powerAnchors.v3v3 ? renderTerminalPoint(render, render.powerAnchors.v3v3)! : undefined
    if (kind === 'ground') return renderTerminalPoint(render, render.powerAnchors.ground)!
    return render.usbPoint
      ? { ...renderSourcePoint(render, render.usbPoint.x, render.usbPoint.y), side: 'right', mapped: true }
      : undefined
  }
  if (kind === '3v3') return { x: 280, y: 220, side: 'right', mapped: true }
  if (kind === 'ground') return { x: 280, y: 476, side: 'right', mapped: true }
  return { x: 166, y: 512, side: 'right', mapped: true }
}

export function controllerTerminalFillRadius(render: ControllerRender) {
  return render.holeRadiusPx * (render.width / render.sourceWidth)
}

/** Terminal dot radius on the underside inset: under half the nearest pad pitch. */
export function undersideTerminalRadius(render: ControllerRender) {
  const inset = render.underside
  if (!inset) return 0
  const points = Object.values(inset.anchorPoints)
  let nearest = Number.POSITIVE_INFINITY
  for (let a = 0; a < points.length; a += 1) {
    for (let b = a + 1; b < points.length; b += 1) {
      nearest = Math.min(nearest, Math.hypot(points[a].x - points[b].x, points[a].y - points[b].y))
    }
  }
  const pitch = (nearest / render.sourceWidth) * inset.width
  return Math.min(controllerTerminalFillRadius(render), Number.isFinite(pitch) ? pitch * 0.42 : 0)
}

/** Whether any of these wires lands on the board's underside, so the inset is drawn. */
export function controllerUndersideInUse(render: ControllerRender, connections: readonly PhysicalDiagramConnection[]) {
  const pads = render.underside?.anchorPoints
  return !!pads && connections.some((connection) => !!connection.boardAnchorId && connection.boardAnchorId in pads)
}
