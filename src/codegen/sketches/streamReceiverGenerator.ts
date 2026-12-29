import type { StudioEdge, StudioNode } from '../../state/graphStore'
import { stereoVuCanLight } from '../../state/audio/stereoVuSizing'
import { ledHardwareFromProps, fastledSetupCpp, overclockDefineCpp, hub75HardwareFromProps, hub75SetupCpp, hub75IncludesCpp, hub75GlobalsCpp, hub75BlitRowsCpp } from '../cppGenerator'
import { sanitizePin } from '../hardwarePins'
import { powerLimitSetupCpp } from '../output/powerLimitCpp'
import { selectedPhysicalBoardProfile } from '../../build/boards/boardProfiles'
import { SPI_CHIPSETS, HUB75_CHIPSET } from '../../state/nodeLibrary'
import { controllerSettings, ledPropsWithController } from '../../build/controllerSettings'
import { outputForm, outputGridDims } from '../../state/output/ledOutputForm'
import { buildXYTable } from '../../state/output/xyLayout'
import { amplifierIdleCpp } from '../audio/amplifierIdle'
import { standaloneDisplaysCpp } from '../displays/standaloneDisplayCpp'
import { withQualifiedMinMax } from '../cppMinMax'
import { finishCpp } from '../cppCleanup'

// A tiny, generic Adalight-protocol receiver — flashed once, then the studio
// pushes already-computed live-preview frames straight to it over serial at
// interactive rates (see src/state/output/streamStore.ts + src/utils/adalight.ts),
// skipping the usual compile+flash cycle on every tweak. Unlike the normal
// generated sketch this has no pattern logic at all: it just waits for the
// classic "Ada" + hi/lo + checksum header, then reads NUM_LEDS RGB triples and
// shows them. The frontend already resolves the output's wiring into physical
// strip order before sending, so the receiver writes bytes straight into
// `leds[]` with no XY() remap of its own.
export interface StreamLayout {
  outputId: string
  width: number
  height: number
  /** Grid cell (row-major) to physical LED index, for the packet builder's
   *  remap: the table `buildXYTable` gives the firmware, so serpentine, start
   *  corner, first run, panels and custom maps all stream as they flash. The
   *  receiver sketch never reads it. Absent means plain row-major. */
  xyTable?: number[]
  baud: number
}

function streamOutputNode(nodes: StudioNode[], outputNodeId?: string): StudioNode | undefined {
  if (outputNodeId) {
    return nodes.find((node) => node.id === outputNodeId && node.data.nodeType === 'MatrixOutput')
  }
  return nodes.find((node) => node.data.nodeType === 'MatrixOutput')
}

/** Capabilities deliberately omitted by the pixel-only Adalight receiver. */
export function streamReceiverCapabilityNotes(nodes: StudioNode[], edges: readonly StudioEdge[] = []): string[] {
  if (!nodes.some((node) =>
    node.data.nodeType === 'StereoVuMeter'
    && stereoVuCanLight(node, edges))) return []
  return [
    'Live Stream sends only the selected LED output. Stereo VU rails stay off because the receiver has no audio engine.',
  ]
}

/** Resolve the layout the receiver sketch (and the packet builder) must agree
 *  on, from the graph's MatrixOutput node. Returns null if there isn't one. */
export function streamLayoutForGraph(nodes: StudioNode[], outputNodeId?: string): StreamLayout | null {
  const outputNode = streamOutputNode(nodes, outputNodeId)
  if (!outputNode) return null
  const p = outputNode.data.properties as Record<string, unknown>
  const grid = outputGridDims(p)
  // The firmware's own table builder, so the stream and a flashed sketch
  // cannot differ. It already drops a serpentine flag left on a single chain
  // and a corner or direction left on anything but an LED matrix.
  //
  // Per-pixel wiring is an addressable-strip concept — HUB75 has no such
  // physical order (the DMA library addresses (x, y) directly, and the
  // receiver's blit handles its panel chain), so serpentine, panels or a
  // custom map left over from an addressable chipset must not remap the
  // stream.
  const xyTable = outputForm(p) === 'hub75' ? null : buildXYTable(grid.width, grid.height, p)
  return {
    outputId: outputNode.id,
    width: grid.width,
    height: grid.height,
    // Named only when a remap is needed, so a row-major layout is the object
    // it always was.
    ...(xyTable ? { xyTable } : {}),
    // A generous fixed baud for the receiver — independent of the show/upload
    // path's rate, chosen high enough that a 32×32 frame (~3 KB) clears well
    // under one frame interval. A 16 MHz AVR cannot make 921600: its divider
    // lands on 1,000,000, 8.5 % off and past what a UART tolerates, so those
    // boards run at the rate they actually produce.
    baud: selectedPhysicalBoardProfile(nodes)?.targetFamilies.includes('avr') ? 1000000 : 921600,
  }
}

/** Generate the receiver `.ino` for the graph's MatrixOutput hardware config. */
export function generateStreamReceiverSketch(nodes: StudioNode[], outputNodeId?: string): string | null {
  const outputNode = streamOutputNode(nodes, outputNodeId)
  if (!outputNode) return null
  const layout = streamLayoutForGraph(nodes, outputNode.id)
  if (!layout) return null
  const p = outputNode.data.properties as Record<string, unknown>
  const dataPin = sanitizePin(p.dataPin, 5)
  const combined = ledPropsWithController(p, nodes)
  const hw = ledHardwareFromProps(combined)
  const controller = controllerSettings(nodes)
  const isHub75 = hw.chipset === HUB75_CHIPSET
  const hub75Hw = isHub75 ? hub75HardwareFromProps(combined, layout.width, layout.height) : null
  const amplifierIdle = amplifierIdleCpp(nodes)
  const displays = standaloneDisplaysCpp(nodes)

  const lines: string[] = []
  lines.push('// Design Studio for FastLED — generic live-stream receiver (Adalight protocol).')
  lines.push('// Flash this once; the studio then pushes frames over serial at runtime')
  lines.push("// with Live Stream in the LED output's Upload panel. Re-flash only if the")
  lines.push('// output geometry, chipset, pins, color order/correction, wiring or power cap change.')
  if (streamReceiverCapabilityNotes(nodes).length > 0) {
    lines.push('// Stereo VU rails intentionally stay off: this pixel receiver has no audio engine.')
  }
  lines.push(...overclockDefineCpp(hw))
  lines.push('#include <FastLED.h>')
  if (isHub75) lines.push(...hub75IncludesCpp(hub75Hw!))
  lines.push(...displays.includes)
  lines.push('')
  lines.push(...displays.forwards)
  if (displays.forwards.length > 0) lines.push('')
  if (!isHub75) {
    lines.push(`#define DATA_PIN ${dataPin}`)
    if (SPI_CHIPSETS.has(hw.chipset)) lines.push(`#define CLOCK_PIN ${hw.clockPin}`)
  }
  lines.push(...amplifierIdle.defines)
  lines.push(`#define WIDTH ${layout.width}`)
  lines.push(`#define HEIGHT ${layout.height}`)
  lines.push(`#define NUM_LEDS (WIDTH * HEIGHT)`)
  lines.push('// A byte that never arrives (e.g. a UART RX overflow during FastLED.show()\'s')
  lines.push('// interrupts-disabled window drops one) used to hang this receiver forever in')
  lines.push('// an unbounded while(!Serial.available()){} — bound every read so a dropped')
  lines.push('// or corrupted byte self-heals back to prefix scanning instead of freezing.')
  lines.push('#define READ_TIMEOUT_MS 200')
  lines.push('')
  lines.push('CRGB leds[NUM_LEDS];')
  if (isHub75) lines.push(...hub75GlobalsCpp(hub75Hw!))
  lines.push(...displays.helpers)
  lines.push('')
  lines.push('void setup() {')
  lines.push(...amplifierIdle.setup)
  // A display's keepalive redraw can hold the loop for tens of milliseconds,
  // and the ESP32 UART's default 256 bytes hold under 3 ms of a stream at
  // this rate, so the rest of a frame arriving meanwhile was lost and shown
  // corrupted. Asked for before begin, where both ESP cores take it.
  if (displays.setup.length > 0) lines.push('#if defined(ESP32) || defined(ESP8266)', '  Serial.setRxBufferSize(4096);', '#endif')
  lines.push(`  Serial.begin(${layout.baud});`)
  // The browser publishes the same post-master-brightness frame it draws in
  // the preview. Applying the Board brightness here as well scales every
  // streamed channel twice and makes the physical colours diverge from that
  // preview, especially at lower master levels. Keep the transport receiver
  // neutral; color order/correction still belong to the physical controller.
  if (isHub75) lines.push(...hub75SetupCpp({ ...hub75Hw!, brightness: 255 }))
  else lines.push(...fastledSetupCpp(hw, { brightness: 255 }))
  // The power cap is a supply limit, not a look: it stays on so a streamed
  // full-white frame cannot draw more than the Board allows, exactly as the
  // main sketch and the Wiring Test do. HUB75 registers no FastLED controller
  // for the limiter to throttle — mirrors cppGenerator.ts's same gate.
  if (controller.powerLimit && !isHub75) {
    lines.push(...powerLimitSetupCpp(nodes, controller.volts, controller.milliamps))
  }
  lines.push(...displays.setup)
  lines.push('}')
  lines.push('')
  lines.push('// Returns -1 after READ_TIMEOUT_MS with nothing available instead of blocking')
  lines.push('// forever, so loop() can abort back to prefix scanning on a stalled byte.')
  lines.push('int readByte() {')
  lines.push('  uint32_t start = millis();')
  lines.push('  while (!Serial.available()) {')
  lines.push('    if ((uint32_t)(millis() - start) > READ_TIMEOUT_MS) return -1;')
  lines.push('  }')
  lines.push('  return Serial.read();')
  lines.push('}')
  lines.push('')
  lines.push('// Classic Adalight sync: "Ada" magic word, then hi/lo LED-count bytes and a')
  lines.push('// checksum (hi ^ lo ^ 0x55). The count is only used to sync framing — this')
  lines.push('// receiver always reads exactly NUM_LEDS triples, baked in at flash time.')
  lines.push('void loop() {')
  // Service panels before waiting on the serial prefix. In particular, this
  // keeps a configured Diagnostics touch panel alive when the sender pauses.
  lines.push(...displays.loop)
  lines.push('  static const uint8_t prefix[] = { \'A\', \'d\', \'a\' };')
  lines.push('  for (uint8_t i = 0; i < sizeof(prefix); ) {')
  lines.push('    int b = readByte();')
  lines.push('    if (b < 0) return;')
  lines.push('    i = ((uint8_t)b == prefix[i]) ? i + 1 : 0;')
  lines.push('  }')
  lines.push('  int hi = readByte();')
  lines.push('  if (hi < 0) return;')
  lines.push('  int lo = readByte();')
  lines.push('  if (lo < 0) return;')
  lines.push('  int chk = readByte();')
  lines.push('  if (chk < 0) return;')
  lines.push('  if (chk != (uint8_t)(hi ^ lo ^ 0x55)) return;')
  lines.push('  for (uint16_t i = 0; i < NUM_LEDS; i++) {')
  lines.push('    int r = readByte();')
  lines.push('    if (r < 0) return;')
  lines.push('    int g = readByte();')
  lines.push('    if (g < 0) return;')
  lines.push('    int bl = readByte();')
  lines.push('    if (bl < 0) return;')
  lines.push('    leds[i] = CRGB(r, g, bl);')
  lines.push('  }')
  if (isHub75) {
    // The sender resolves layout wiring client-side before transmission
    // (streamLayoutForGraph names no table, so plain row-major, for HUB75),
    // so leds[i] is already in (x, y) = (i % WIDTH, i / WIDTH) order here —
    // the full virtual grid's logical coordinates, which is exactly what
    // the display object (base or virtual-grid wrapper) expects.
    lines.push(...hub75BlitRowsCpp(hub75Hw!))
  } else {
    lines.push('  FastLED.show();')
  }
  lines.push('}')
  lines.push('')
  // A display's layout calls min and max, which are ambiguous beside
  // FastLED's on the ArduinoCore-API boards (UNO R4, SAMD, Nano Every).
  // Pruned like the main sketches: the display helpers arrive whole, and a
  // waiting screen reaches few of them.
  return withQualifiedMinMax(finishCpp(lines.join('\n')))
}
