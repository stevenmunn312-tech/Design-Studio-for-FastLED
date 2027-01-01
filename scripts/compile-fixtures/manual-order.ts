/** Generate the sketches that hold a pattern until a control changes it (Pattern Order: Manual). */
import { mkdirSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { generateShowSketch } from '../../src/codegen/showGenerator'
import { libraryDefaults, NODE_LIBRARY } from '../../src/state/nodeLibrary'
import type { GroupRegistry } from '../../src/state/graphEvaluator'
import type { StudioEdge, StudioNode } from '../../src/state/graphStore'
import { FIRST_BUTTON_HANDLE, singleButtonRow } from '../../src/state/player/buttonBank'
import { buildShowPlayer } from '../../src/utils/showUpload'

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

const edge = (source: string, sourceHandle: string, target: string, targetHandle: string) => (
  { id: `${source}-${target}-${targetHandle}`, source, sourceHandle, target, targetHandle } as StudioEdge)

const patternIds = ['red', 'blue', 'fire']
const groups = {
  red: { nodes: [node('fill', 'SolidColor', { r: 255, g: 0, b: 0 }), node('end', 'GroupOutput')], edges: [edge('fill', 'frame', 'end', 'frame')] },
  blue: { nodes: [node('fill', 'SolidColor', { r: 0, g: 0, b: 255 }), node('end', 'GroupOutput')], edges: [edge('fill', 'frame', 'end', 'frame')] },
  fire: { nodes: [node('fill', 'Fire'), node('end', 'GroupOutput')], edges: [edge('fill', 'frame', 'end', 'frame')] },
} as unknown as GroupRegistry

function graph(engine: 'PatternSlideshow' | 'PatternMaster', transitionSec: number) {
  return {
    nodes: [
      node('collection', 'PatternCollection', { patternIds }),
      node('button', 'ButtonBank', { buttons: singleButtonRow(4) }),
      node('pool', 'TransitionPool', { transitions: ['wipe', 'iris', 'crossfade'] }),
      node('show', engine, { order: 'Manual', transitionSec }),
      node('out', 'MatrixOutput', { width: 8, height: 8, dataPin: 5 }),
      ...(engine === 'PatternMaster' ? [node('sd', 'SDCard'), node('amp', 'Amplifier')] : []),
    ],
    edges: [
      edge('collection', 'patternset', 'show', 'patternset'), edge('pool', 'transitions', 'show', 'transitions'),
      edge('button', FIRST_BUTTON_HANDLE, 'show', 'patternNext'), edge('show', 'frame', 'out', 'frame'),
    ],
  }
}

const slideshow = (transitionSec: number) => {
  const { nodes, edges } = graph('PatternSlideshow', transitionSec)
  return generateShowSketch(nodes, edges, groups)
}
const player = (transitionSec: number) => {
  const { nodes, edges } = graph('PatternMaster', transitionSec)
  return buildShowPlayer(nodes, edges, groups, { patternSet: patternIds, bakedAudio: false, genericPlayer: true, preferredTrack: '' })
}
const fixtures = { slideshow: slideshow(1.5), 'slideshow-cut': slideshow(0), player: player(1.5), 'player-cut': player(0) }

const outputDir = resolve(process.argv[2] ?? 'artifacts/manual-order-compile')
for (const [name, source] of Object.entries(fixtures)) {
  const folder = resolve(outputDir, name)
  mkdirSync(folder, { recursive: true })
  writeFileSync(resolve(folder, `${name}.ino`), source, 'utf8')
}
console.log(`wrote ${Object.keys(fixtures).length} manual order fixtures to ${outputDir}`)
