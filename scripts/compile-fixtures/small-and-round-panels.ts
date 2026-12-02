/**
 * Generate the sketches used by the compile gate for the colour panels beside
 * the ST7789 and ILI9341: a 128x160 ST7735 and a round 240x240 GC9A01, each
 * showing a Clock, and the small one showing a slideshow's Show Status, the
 * layout with a picture that has a composition of its own for small glass.
 *
 * Neither part is bundled, so each sketch registers a test part for its run.
 */
import { createHash } from 'node:crypto'
import { mkdirSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { generateCpp } from '../../src/codegen/cppGenerator'
import { generateShowSketch } from '../../src/codegen/showGenerator'
import { registerParts } from '../../src/build/parts/partCatalogue'
import type { PartManifest } from '../../src/build/parts/manifest/partManifest'
import { PART_MANIFEST_VERSION } from '../../src/build/parts/manifest/vocabulary'
import { NODE_LIBRARY, libraryDefaults } from '../../src/state/nodeLibrary'
import type { StudioEdge, StudioNode } from '../../src/state/graphStore'

const PANELS = [
  {
    name: 'st7735', controller: 'ST7735S', resolutionPx: [128, 160], first: '0xB1, 0x03, 0x01, 0x2C, 0x2D,',
    tftPanel: { colorOrder: 'RGB', mirroredColumns: false, invert: false, columnOffset: 2, rowOffset: 1 },
  },
  {
    name: 'gc9a01', controller: 'GC9A01', resolutionPx: [240, 240], first: '0xEF, 0x00, 0xEB, 0x01, 0x14, 0xFE, 0x00,',
    tftPanel: { colorOrder: 'BGR', mirroredColumns: true, invert: true, round: true },
  },
] as const

registerParts(PANELS.map((panel) => ({
  manifestVersion: PART_MANIFEST_VERSION, revision: 1, partId: `fixture-${panel.name}`, label: `Fixture ${panel.controller} panel`,
  partTypes: ['TransportDisplay'], categories: [], verification: 'reviewed',
  sources: [{ facts: ['dimensionsMm'], ref: 'https://example.test/datasheet' }],
  dimensionsMm: { width: 35, height: 57 }, pinLabelsLeftToRight: ['GND', 'VCC', 'SCL', 'SDA', 'RST', 'DC', 'CS', 'BL'], supplyRail: 'v3v3',
  display: { controller: panel.controller, resolutionPx: panel.resolutionPx, interface: '4-wire SPI', touchController: null },
  tftPanel: panel.tftPanel,
})) as unknown as PartManifest[], 'downloaded')

function node(id: string, nodeType: string, properties: Record<string, unknown> = {}): StudioNode {
  const definition = NODE_LIBRARY.find((entry) => entry.type === nodeType)
  return {
    id, type: 'studioNode', position: { x: 0, y: 0 },
    data: {
      label: nodeType, nodeType, category: definition?.category ?? 'output',
      properties: { ...libraryDefaults(nodeType), ...properties },
      inputs: definition?.inputs ?? [], outputs: definition?.outputs ?? [],
    },
  } as StudioNode
}

const edge = (id: string, source: string, sourceHandle: string, target: string, targetHandle: string) =>
  ({ id, source, sourceHandle, target, targetHandle }) as StudioEdge

const outputDir = resolve(process.argv[2] ?? 'backend/sketches/small-and-round-panels-fixtures')
mkdirSync(outputDir, { recursive: true })
const manifest: Record<string, { bytes: number; sha256: string }> = {}
for (const panel of PANELS) {
  const source = generateCpp([
    node('board', 'Board', { profileId: 'esp32-devkit-v1' }),
    node('clock', 'RTCInput', { timeSource: 'Compile Time' }),
    node('panel', 'TransportDisplay', {
      partId: `fixture-${panel.name}`, tftRotation: '0', sckPin: 18, mosiPin: 23, csPin: 15, dcPin: 2, resetPin: 4, backlightPin: 32,
    }),
    node('fill', 'SolidColor'), node('out', 'MatrixOutput', { width: 8, height: 8, dataPin: 5 }),
  ], [edge('shown', 'clock', 'display', 'panel', 'display'), edge('frame', 'fill', 'frame', 'out', 'frame')])
  for (const expected of [panel.first, '_tftBegin(_tft_panel, ', `${panel.resolutionPx[0]}, ${panel.resolutionPx[1]}, `]) {
    if (!source.includes(expected)) throw new Error(`${panel.name}: missing ${expected}`)
  }
  writeFileSync(resolve(outputDir, `${panel.name}.ino`), source, 'utf8')
  manifest[panel.name] = { bytes: Buffer.byteLength(source), sha256: createHash('sha256').update(source).digest('hex') }
}
// Show Status on the 128x160 glass: three rows of words over the LEDs' picture.
{
  const source = generateShowSketch([
    node('board', 'Board', { profileId: 'esp32-devkit-v1' }),
    node('collection', 'PatternCollection', { patternIds: ['pattern'] }),
    node('show', 'PatternSlideshow'),
    node('panel', 'TransportDisplay', {
      partId: 'fixture-st7735', tftRotation: '0', sckPin: 18, mosiPin: 23, csPin: 15, dcPin: 2, resetPin: 4, backlightPin: 32,
    }),
    node('out', 'MatrixOutput', { width: 8, height: 8, dataPin: 5 }),
  ], [
    edge('set', 'collection', 'patternset', 'show', 'patternset'),
    edge('shown', 'show', 'display', 'panel', 'display'),
    edge('frame', 'show', 'frame', 'out', 'frame'),
  ], {
    pattern: {
      nodes: [node('fill', 'SolidColor'), node('end', 'GroupOutput')],
      edges: [edge('pattern-frame', 'fill', 'frame', 'end', 'frame')],
    },
  })
  for (const expected of ['_tftBegin(_tft_panel, ', '128, 160, 2, 1, ', PANELS[0].first]) {
    if (!source.includes(expected)) throw new Error(`st7735-show: missing ${expected}`)
  }
  writeFileSync(resolve(outputDir, 'st7735-show.ino'), source, 'utf8')
  manifest['st7735-show'] = { bytes: Buffer.byteLength(source), sha256: createHash('sha256').update(source).digest('hex') }
}

writeFileSync(resolve(outputDir, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`, 'utf8')
console.log(`wrote ${Object.keys(manifest).length} colour panel compile fixtures to ${outputDir}`)
