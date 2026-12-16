// The shared loudness stage every bundled audio pattern ends with: the frame
// sits subdued while the music is quiet, and as the music gets louder it
// gains colour, then full brightness. No sparkle: a white glitter the stage
// once added read as too much even at a light density on the loudest peaks.
// One pure helper so the JSON
// shelves, the string recipes and the release builder shape loudness alike,
// and so a retune is one table rather than eighty-six graphs.
//
// Everything reads the `loudness` of the pattern's own Audio Features node
// (added when a pattern has none), never a beat, so the response swells and
// settles instead of flashing. Loudness, not Energy: Energy comes from a
// spectrum FastLED normalises to each band's peak of the last few seconds, so
// it reads a quiet intro as loud and a steady chorus as middling, and this
// stage then dimmed the loud parts. Loudness is the input's absolute RMS on
// the VU scale, so the Audio node's gain sets how loud "loud" is. See the
// restrained-beat rule in docs/development/patterns/graph-and-nodes.md.
import type { StudioEdge, StudioNode } from '../graphStore'
import { NODE_LIBRARY } from '../nodeLibrary'
import type { SavedPattern } from './patternLibrary'

export type EnergyDynamicsSeed = Omit<SavedPattern, 'id' | 'createdAt' | 'categoryId' | 'bundled'>

export interface EnergyDynamicsOptions {
  /** Brightness at rest, 0–1. The stage ramps it to 1 as the music gets
   *  louder; 1 means the pattern already shapes its own brightness and gets
   *  only the colour lift. */
  lightFloor?: number
}

/** The response shared by every pattern. `loudness` is Audio Features' 0–1
 *  RMS loudness (0.25 RMS is full scale, `LOUDNESS_RMS_REFERENCE` in
 *  audio/stereoLevels.ts). The ranges
 *  below are in those units and sized for a microphone at gain 1 hearing
 *  music in the room, measured on 2026-11-05 with a laptop array: frames sat
 *  at 0.02 (10th percentile), 0.09 (median) and 0.17 (90th), peaking at
 *  0.34. Decoded music (the Music Player, a show, the hardware player)
 *  reaches the meter at line level and is scaled onto this room scale where
 *  it is measured (`decodedLoudness`), so the stage rests through a quiet
 *  passage and opens on a loud one there too. A line input has its own gain
 *  to set; turned up to line level it holds the stage open. */
export const ENERGY_DYNAMICS = {
  /** Seconds the loudness takes to follow a change (about 63% of a step).
   *  Short enough to land with the music; the Smooth node is the only
   *  smoother on this path, since a per-frame smoother stacked on it once
   *  put the swell about 0.6 s behind the sound. */
  smoothing: 0.15,
  /** Brightness rises in a straight line from silence to the loud peak (0.3,
   *  where decoded music pins the meter), so 10% louder music is about 10%
   *  more light all the way up. The earlier [0.02, 0.2] ramp was full by the
   *  room's 90th percentile, and calm passages on the player looked energetic. */
  lightIn: [0, 0.3] as const,
  /** A quiet passage lights a little, not most of the frame: brightness is
   *  close to proportional to loudness, 5% of full at silence's edge. */
  lightFloor: 0.05,
  /** The colour lift fills the louder half: Saturation with Keep Brightness,
   *  from unchanged to 1.45× the colour. */
  boostIn: [0.15, 0.3] as const,
  boostMax: 1.45,
}

const definitions = new Map(NODE_LIBRARY.map((definition) => [definition.type, definition]))
const COLUMN = 300

function makeNode(id: string, type: string, position: { x: number; y: number }, properties: Record<string, unknown>): StudioNode {
  const definition = definitions.get(type)
  if (!definition) throw new Error(`Unknown energy dynamics node: ${type}`)
  return {
    id, type: 'studioNode', position,
    data: { label: definition.label, nodeType: type, category: definition.category,
      properties: { ...definition.defaultProperties, ...properties },
      inputs: definition.inputs.map((port) => ({ ...port })),
      outputs: definition.outputs.map((port) => ({ ...port })) },
  } as StudioNode
}

function makeEdge(source: string, sourceHandle: string, target: string, targetHandle: string): StudioEdge {
  return { id: `${source}-${sourceHandle}-${target}-${targetHandle}`, source, sourceHandle, target, targetHandle,
    type: 'glowEdge', reconnectable: 'target' } as StudioEdge
}

function nodeType(node: StudioNode): string {
  return String((node.data as { nodeType?: unknown }).nodeType ?? '')
}

/**
 * Append the energy stage to an audio pattern seed. The seed's own frame
 * chain is untouched: the stage takes the frame that fed Group Output and
 * hands Group Output the shaped one, laid out in the columns to its right.
 */
export function withEnergyDynamics(seed: EnergyDynamicsSeed, options: EnergyDynamicsOptions = {}): EnergyDynamicsSeed {
  const lightFloor = options.lightFloor ?? ENERGY_DYNAMICS.lightFloor
  const nodes = seed.subgraph.nodes.map((node) => ({ ...node, position: { ...node.position } })) as StudioNode[]
  const edges = [...seed.subgraph.edges]
  const taken = new Set(nodes.map((node) => node.id))
  const out = nodes.find((node) => nodeType(node) === 'GroupOutput')
  const outEdge = edges.find((edge) => edge.target === out?.id && edge.targetHandle === 'frame')
  if (!out || !outEdge) throw new Error(`${seed.name}: energy dynamics need a wired Group Output frame`)
  // A pattern may expose the audio more than once; any of them feeds the stage.
  const audioIns = new Set(nodes.filter((node) => nodeType(node) === 'GroupInput'
    && ((node.data as { outputs?: { dataType?: string }[] }).outputs ?? []).some((port) => port.dataType === 'audio')).map((node) => node.id))
  const audioIn = nodes.find((node) => audioIns.has(node.id))
  if (!audioIn) throw new Error(`${seed.name}: energy dynamics need an audio Group Input`)
  const audioEdge = edges.find((edge) => edge.source === audioIn.id)
  const audioHandle = audioEdge?.sourceHandle ?? 'out'

  const stage: StudioNode[] = []
  const added: StudioEdge[] = []
  const add = (id: string, type: string, column: number, row: number, properties: Record<string, unknown> = {}) => {
    if (taken.has(id)) throw new Error(`${seed.name}: node id ${id} is taken`)
    taken.add(id)
    stage.push(makeNode(id, type, { x: out.position.x + column * COLUMN, y: out.position.y + row * 220 }, properties))
    return id
  }
  const wire = (source: string, sourceHandle: string, target: string, targetHandle: string) => {
    added.push(makeEdge(source, sourceHandle, target, targetHandle))
  }
  // Clamp before Map Range, which extrapolates past its input range.
  const ramp = (id: string, column: number, row: number, [inMin, inMax]: readonly [number, number], outMin: number, outMax: number) => {
    add(`${id}Clamp`, 'Clamp', column, row, { min: inMin, max: inMax })
    add(id, 'MapRange', column + 1, row, { inMin, inMax, outMin, outMax })
    wire('dynEnergy', 'result', `${id}Clamp`, 'value')
    wire(`${id}Clamp`, 'result', id, 'value')
    return id
  }

  const own = nodes.find((node) => nodeType(node) === 'AudioFeatures'
    && edges.some((edge) => audioIns.has(edge.source) && edge.target === node.id))
  let features = own?.id
  if (own) {
    // A seed saved before Loudness existed carries the node's old port list.
    const ports = definitions.get('AudioFeatures')!.outputs
    const saved = (own.data as { outputs?: { id: string }[] }).outputs ?? []
    if (!saved.some((port) => port.id === 'loudness')) {
      own.data = { ...own.data, outputs: ports.map((port) => ({ ...port })) }
    }
  }
  if (!features) {
    features = add('dynFeatures', 'AudioFeatures', 0, 1, { sensitivity: 0.55, gate: 0.1 })
    wire(audioIn.id, audioHandle, features, 'audio')
  }
  add('dynEnergy', 'Smooth', 1, 1, { response: ENERGY_DYNAMICS.smoothing })
  wire(features, 'loudness', 'dynEnergy', 'value')

  let tail = outEdge.source
  let tailHandle = outEdge.sourceHandle ?? 'frame'
  const shaped = (id: string, type: string, column: number, properties: Record<string, unknown> = {}) => {
    add(id, type, column, 0, properties)
    wire(tail, tailHandle, id, 'frame')
    tail = id
    tailHandle = 'frame'
  }

  ramp('dynBoost', 2, 1, ENERGY_DYNAMICS.boostIn, 1, ENERGY_DYNAMICS.boostMax)
  shaped('dynColor', 'Saturation', 4, { amount: 1, keepBrightness: true })
  wire('dynBoost', 'result', 'dynColor', 'amount')

  let columns = 5
  if (lightFloor < 1) {
    ramp('dynLight', 2, 2, ENERGY_DYNAMICS.lightIn, lightFloor, 1)
    shaped('dynBrightness', 'BrightnessMod', 5, { brightness: 1 })
    wire('dynLight', 'result', 'dynBrightness', 'brightness')
    columns = 6
  }

  out.position = { x: out.position.x + columns * COLUMN, y: out.position.y }
  const kept = edges.filter((edge) => edge !== outEdge)
  return {
    ...seed,
    subgraph: { nodes: [...nodes, ...stage], edges: [...kept, ...added, makeEdge(tail, tailHandle, out.id, 'frame')] },
  }
}
