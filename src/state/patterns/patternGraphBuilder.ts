// Builds a bundled pattern's graph in code: nodes and wires are checked against
// NODE_LIBRARY as they are added, and the finished graph is laid out in columns.
import type { StudioEdge, StudioNode } from '../graphStore'
import { NODE_LIBRARY } from '../nodeLibrary'

const definitions = new Map(NODE_LIBRARY.map((d) => [d.type, d]))

export class PatternGraphBuilder {
  nodes: StudioNode[] = []
  edges: StudioEdge[] = []
  constructor(public name: string) {}
  node(id: string, type: string, properties: Record<string, unknown> = {}): this {
    const d = definitions.get(type)
    if (!d) throw new Error(`Unknown node ${type}`)
    if (this.nodes.some((n) => n.id === id)) throw new Error(`Duplicate ${id}`)
    for (const k of Object.keys(properties)) if (type !== 'CustomPalette' && !(k in (d.defaultProperties ?? {}))) throw new Error(`${type} has no property ${k}`)
    this.nodes.push({ id, type: 'studioNode', position: { x: 0, y: 0 },
      data: { label: d.label, nodeType: type, category: d.category, properties: { ...d.defaultProperties, ...properties },
        inputs: d.inputs.map((p) => ({ ...p })), outputs: d.outputs.map((p) => ({ ...p })) } } as StudioNode)
    return this
  }
  wire(source: string, sh: string, target: string, th: string): this {
    const from = this.nodes.find((n) => n.id === source), to = this.nodes.find((n) => n.id === target)
    const o = (from?.data.outputs as { id: string; dataType: string }[] | undefined)?.find((p) => p.id === sh)
    const i = (to?.data.inputs as { id: string; dataType: string }[] | undefined)?.find((p) => p.id === th)
    if (!o || !i || o.dataType !== i.dataType) throw new Error(`${this.name}: bad wire ${source}.${sh} -> ${target}.${th}`)
    if (this.edges.some((e) => e.target === target && e.targetHandle === th)) throw new Error(`${this.name}: ${target}.${th} already wired`)
    this.edges.push({ id: `${source}-${sh}-${target}-${th}`, source, sourceHandle: sh, target, targetHandle: th, type: 'glowEdge', reconnectable: 'target' } as StudioEdge)
    return this
  }
  /** Clamp then Map Range (which extrapolates). */
  map(id: string, source: string, handle: string, outMin: number, outMax: number, inMin = 0, inMax = 1): string {
    this.node(`${id}Clamp`, 'Clamp', { min: inMin, max: inMax })
    this.node(id, 'MapRange', { inMin, inMax, outMin, outMax })
    this.wire(source, handle, `${id}Clamp`, 'value').wire(`${id}Clamp`, 'result', id, 'value')
    return id
  }
  /** A closed palette from colour stops, evenly spaced unless positions are given. */
  stops(id: string, colors: string[], positions?: number[]): string {
    this.node(id, 'CustomPalette', { colors, positions: positions ?? colors.map((_, i) => i / (colors.length - 1)) })
    return id
  }
  /** A palette that turns once every `seconds`. */
  turning(id: string, palette: string, seconds: number): string {
    this.node(`${id}Saw`, 'Wave', { waveform: 'sawtooth', frequency: 1 / seconds, amplitude: 1 })
    this.node(`${id}Map`, 'MapRange', { inMin: 0, inMax: 1, outMin: 0, outMax: 1 })
    this.node(id, 'PaletteTransform')
    this.wire(`${id}Saw`, 'result', `${id}Map`, 'value').wire(`${id}Map`, 'result', id, 'offset').wire(palette, 'palette', id, 'paletteIn')
    return id
  }
  /** A field drawn through a palette. */
  paint(id: string, field: string, palette: string, properties: Record<string, unknown> = {}): string {
    this.node(id, 'FieldToFrame', properties).wire(field, 'field', id, 'field').wire(palette, 'palette', id, 'paletteIn')
    return id
  }
  /** Field Math on two fields, or on one field and the `value` property. */
  math(id: string, fieldOp: string, a: string, second?: string, properties: Record<string, unknown> = {}): string {
    this.node(id, 'FieldMath', { fieldOp, ...properties }).wire(a, 'field', id, 'a')
    if (second) this.wire(second, 'field', id, 'b')
    return id
  }
  /** One field stretched between two levels. */
  levels(id: string, field: string, low: number, high: number, properties: Record<string, unknown> = {}): string {
    this.node(id, 'FieldLevels', { low, high, ...properties }).wire(field, 'field', id, 'field')
    return id
  }
  /** Two frames blended at full strength, `mask` choosing where the second shows. */
  blend(id: string, a: string, second: string, blendMode: string, mask?: string): string {
    this.node(id, 'Blend', { blendMode, amount: 1 }).wire(a, 'frame', id, 'a').wire(second, 'frame', id, 'b')
    if (mask) this.wire(mask, 'frame', id, 'mask')
    return id
  }
  /** The Group Output every pattern ends in, as node `out`. */
  output(): this {
    this.nodes.push({ id: 'out', type: 'studioNode', position: { x: 0, y: 0 },
      data: { label: 'Group Output', nodeType: 'GroupOutput', category: 'output', properties: {},
        inputs: [{ id: 'frame', label: 'Frame', dataType: 'frame' }], outputs: [] } } as StudioNode)
    return this
  }
  /** The nodes the output needs, plus any in `keep`, placed left to right by depth. */
  arranged(keep: string[]): { nodes: StudioNode[]; edges: StudioEdge[] } {
    const needed = new Set(keep); const pending = ['out']
    while (pending.length) { const t = pending.pop()!; for (const e of this.edges) if (e.target === t && !needed.has(e.source)) { needed.add(e.source); pending.push(e.source) } }
    const nodes = this.nodes.filter((n) => needed.has(n.id))
    const edges = this.edges.filter((e) => needed.has(e.source) && needed.has(e.target))
    const depth = new Map<string, number>()
    const level = (id: string): number => {
      if (depth.has(id)) return depth.get(id)!
      const parents = edges.filter((e) => e.target === id).map((e) => level(e.source))
      const r = parents.length ? Math.max(...parents) + 1 : 0
      depth.set(id, r); return r
    }
    const rows = new Map<number, number>()
    for (const n of nodes) { const c = level(n.id); const r = rows.get(c) ?? 0; n.position = { x: c * 320, y: r * 420 }; rows.set(c, r + 1) }
    return { nodes, edges }
  }
}

/** A whole graph with no inputs: `draw` returns the node whose frame is the output. */
export function drawn(name: string, draw: (b: PatternGraphBuilder) => string): [StudioNode[], StudioEdge[]] {
  const b = new PatternGraphBuilder(name)
  const tail = draw(b)
  const { nodes, edges } = b.output().wire(tail, 'frame', 'out', 'frame').arranged(['out'])
  return [nodes, edges]
}
