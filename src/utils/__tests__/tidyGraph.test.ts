// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest'
import { useGraphStore } from '../../state/graphStore'
import { STARTER_TEMPLATES } from '../../state/patterns/starterTemplates'
import { useUiStore } from '../../state/uiStore'
import { runTidy } from '../tidyGraph'

const xOf = (type: string) => (
  useGraphStore.getState().nodes.find((node) => node.data.nodeType === type)!.position.x)

describe('tidying a graph with a designed Web Remote', () => {
  beforeEach(() => {
    useUiStore.setState({ reducedMotion: true })
    const { nodes, edges, displayDocuments } = STARTER_TEMPLATES.find(({ id }) => id === 'web-remote')!.build()
    useGraphStore.getState().loadGraph(nodes, edges, { displayDocuments })
  })

  it('puts the remote left of what it drives, though readings come back from it', () => {
    runTidy({ quiet: true })
    for (const type of ['PaletteBank', 'Fire', 'PaletteSweep', 'MatrixOutput']) {
      expect(xOf('WebRemoteInput'), type).toBeLessThan(xOf(type))
    }
  })

  it('puts a remote that only shows readings right of their source', () => {
    const remote = useGraphStore.getState().nodes.find((node) => node.data.nodeType === 'WebRemoteInput')!
    useGraphStore.setState((s) => ({ edges: s.edges.filter((edge) => edge.source !== remote.id) }))
    runTidy({ quiet: true })
    expect(xOf('WebRemoteInput')).toBeGreaterThan(xOf('MatrixOutput'))
  })
})

describe('wiring a designed Web Remote', () => {
  const place = (remoteDrives: boolean) => {
    const { nodes, edges, displayDocuments } = STARTER_TEMPLATES.find(({ id }) => id === 'web-remote')!.build()
    useGraphStore.getState().loadGraph(nodes, edges, { displayDocuments })
    const remote = useGraphStore.getState().nodes.find((node) => node.data.nodeType === 'WebRemoteInput')!
    useGraphStore.setState((s) => ({
      // Every node in one row, 400 apart, with the remote first.
      nodes: s.nodes.map((node, index) => ({ ...node, position: { x: node.id === remote.id ? 0 : 400 * (index + 1), y: 0 } })),
      edges: s.edges.filter((edge) => edge.target === remote.id || (remoteDrives && edge.source === remote.id)),
    }))
    expect(useGraphStore.getState().edges.some((edge) => edge.target === remote.id)).toBe(true)
  }

  it.each([true, false])('leaves the remote where it was put (driving something: %s)', (remoteDrives) => {
    place(remoteDrives)
    useGraphStore.getState().spreadNodes()
    expect(xOf('WebRemoteInput')).toBe(0)
  })
})
