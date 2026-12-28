import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import HardwareInputBody from '../HardwareInputBody'
import HomeAssistantBody from '../HomeAssistantBody'
import BoardNetworkSettings from '../../../Hardware/BoardNetworkSettings'
import { NODE_LIBRARY, libraryDefaults } from '../../../../state/nodeLibrary'
import { evaluateGraphFull, resetEvaluatorState, type GroupRegistry } from '../../../../state/graphEvaluator'
import { useGraphStore, type StudioEdge, type StudioNode } from '../../../../state/graphStore'
import { useHardwareInputStore } from '../../../../state/peripherals/hardwareInputStore'
import { homeAssistantChoiceOf, homeAssistantPreviewKey } from '../../../../state/peripherals/homeAssistant'
import { useNetworkCredentialsStore } from '../../../../state/peripherals/networkCredentials'
import { usePreviewStore } from '../../../../state/previewStore'

const BOARD = 'board-root'

function light(properties: Record<string, unknown> = {}): StudioNode {
  const def = NODE_LIBRARY.find((entry) => entry.type === 'HomeAssistantInput')!
  return {
    id: 'ha', type: 'studioNode', position: { x: 0, y: 0 },
    data: { label: def.label, nodeType: def.type, category: def.category, inputs: def.inputs, outputs: def.outputs,
      properties: { ...libraryDefaults(def.type), ...properties } },
  } as StudioNode
}
const effectsInStore = () => useGraphStore.getState().nodes.find((node) => node.id === 'ha')?.data.properties.effects
const graphsBefore = useGraphStore.getState().graphs

beforeEach(() => {
  useGraphStore.setState({ edges: [], nodes: [light({ effects: ['Party', 'Ocean', 'Lava'] })] })
  useHardwareInputStore.setState({ button: new Map(), pot: new Map() })
})
afterEach(() => {
  cleanup()
  useNetworkCredentialsStore.getState().removeCredentials(BOARD)
  useGraphStore.setState({ graphs: graphsBefore })
  usePreviewStore.setState({ outputs: new Map() })
})

describe('Home Assistant node', () => {
  it('stands in for Home Assistant in the preview: power, brightness and the effect list', () => {
    render(<HardwareInputBody nodeId="ha" nodeType="HomeAssistantInput" />)
    const power = screen.getByRole('button', { name: 'Light power' })
    expect(power.getAttribute('aria-pressed')).toBe('true')
    fireEvent.click(power)
    expect(useHardwareInputStore.getState().button.get('ha')).toBe(false)
    expect(screen.getByRole('button', { name: 'Light power' }).getAttribute('aria-pressed')).toBe('false')

    // Each name shows the position Effect reads.
    const effect = screen.getByRole('combobox', { name: 'Effect' }) as HTMLSelectElement
    expect(Array.from(effect.options, (option) => option.textContent)).toEqual(['0: Party', '1: Ocean', '2: Lava'])
    fireEvent.change(effect, { target: { value: '2' } })
    expect(useHardwareInputStore.getState().pot.get(homeAssistantPreviewKey('ha', 'effect'))).toBe(2)
  })

  it('offers no effect list until the node names one', () => {
    useGraphStore.setState({ edges: [], nodes: [light({ startOn: false })] })
    render(<HardwareInputBody nodeId="ha" nodeType="HomeAssistantInput" />)
    expect(screen.getByRole('button', { name: 'Light power' }).getAttribute('aria-pressed')).toBe('false')
    expect(screen.queryByRole('combobox', { name: 'Effect' })).toBeNull()
  })

  it('stores the effect names as they are typed, and keeps the typing until the box is left', () => {
    render(<HomeAssistantBody nodeId="ha" />)
    const box = screen.getByLabelText(/Effects, one a line/) as HTMLTextAreaElement
    expect(box.value).toBe('Party\nOcean\nLava')
    fireEvent.change(box, { target: { value: 'Rainbow\n\n  Fire \nRainbow\n' } })
    expect(effectsInStore()).toEqual(['Rainbow', 'Fire'])
    // A new, still empty line stays while typing.
    expect(box.value).toBe('Rainbow\n\n  Fire \nRainbow\n')
    expect(screen.getByText('2 of 32')).toBeTruthy()
    fireEvent.blur(box)
    expect(box.value).toBe('Rainbow\nFire')
  })

  it('says where the board will publish, from this computer\'s settings', () => {
    render(<HomeAssistantBody nodeId="ha" />)
    expect(screen.getByText(/No MQTT broker is set on this computer yet/)).toBeTruthy()
    cleanup()
    useNetworkCredentialsStore.getState().setCredentials(BOARD, { mqttHost: ' ha.local ', mqttPort: 1884 })
    render(<HomeAssistantBody nodeId="ha" />)
    expect(screen.getByText('Publishes to the MQTT broker at ha.local:1884.')).toBeTruthy()
    cleanup()
    useNetworkCredentialsStore.getState().setCredentials(BOARD, { mqttHost: 'mqtt://ha.local' })
    render(<HomeAssistantBody nodeId="ha" />)
    expect(screen.getByText(/needs correcting/)).toBeTruthy()
  })

  it('asks the Board for the broker only while the board has the node, and keeps it out of the project', () => {
    render(<BoardNetworkSettings boardNodeId={BOARD} />)
    fireEvent.change(screen.getByLabelText('Broker address'), { target: { value: 'ha.local:1883' } })
    fireEvent.change(screen.getByLabelText('Broker user name'), { target: { value: 'bench-user' } })
    fireEvent.change(screen.getByLabelText('Broker password'), { target: { value: 'bench-secret' } })
    expect(useNetworkCredentialsStore.getState().byNodeId[BOARD])
      .toMatchObject({ mqttHost: 'ha.local:1883', mqttUser: 'bench-user', mqttPassword: 'bench-secret' })
    expect(screen.getByRole('alert').textContent).toContain('The broker address is a name or an IPv4 address only')
    // Nothing of the broker is in the graph that gets saved or shared.
    expect(JSON.stringify(useGraphStore.getState().nodes)).not.toMatch(/ha\.local|bench-user|bench-secret/)

    cleanup()
    useGraphStore.setState({ edges: [], nodes: [] })
    render(<BoardNetworkSettings boardNodeId={BOARD} />)
    expect(screen.queryByLabelText('Broker address')).toBeNull()
  })
})

function part(id: string, nodeType: string, properties: Record<string, unknown> = {}): StudioNode {
  const def = NODE_LIBRARY.find((entry) => entry.type === nodeType)
    // A pattern's Group Output is not a library node.
    ?? { label: nodeType, category: 'graph', inputs: [], outputs: [] }
  return {
    id, type: 'studioNode', position: { x: 0, y: 0 },
    data: { label: def.label, nodeType, category: def.category, inputs: def.inputs, outputs: def.outputs,
      properties: { ...libraryDefaults(nodeType), ...properties } },
  } as StudioNode
}
const wire = (source: string, sourceHandle: string, target: string, targetHandle: string): StudioEdge =>
  ({ id: [source, sourceHandle, target, targetHandle].join('-'), source, sourceHandle, target, targetHandle }) as StudioEdge
const PATTERNS = ['g0', 'g1', 'g2']
const GROUPS = Object.fromEntries(PATTERNS.map((id, index) => [id, {
  nodes: [part('sc', 'SolidColor', { r: 0, g: 0, b: 10 * (index + 1) }), part('go', 'GroupOutput')], edges: [wire('sc', 'frame', 'go', 'frame')],
}])) as unknown as GroupRegistry

/** The light with its Controls wired into a slideshow of `patternIds`, whose names differ from the ones typed. */
function driveShow(patternIds = PATTERNS) {
  useGraphStore.setState({
    nodes: [
      light({ effects: ['Typed'] }), part('coll', 'PatternCollection', { patternIds }),
      part('show', 'PatternSlideshow', { order: 'Sequential', minTime: 9999, maxTime: 9999, transitionSec: 0 }), part('out', 'MatrixOutput'),
    ],
    edges: [wire('coll', 'patternset', 'show', 'patternset'), wire('show', 'frame', 'out', 'frame'), wire('ha', 'controls', 'show', 'controls')],
    graphs: { g0: { id: 'g0', name: 'Fire' }, g1: { id: 'g1', name: 'Ocean' }, g2: { id: 'g2', name: 'Fire' } },
  } as never)
}
/** One preview pass, published as the canvas publishes it. */
function preview(tick: number) {
  const { nodes, edges } = useGraphStore.getState()
  act(() => usePreviewStore.setState({ outputs: evaluateGraphFull(nodes, edges, tick, 4, 4, GROUPS).outputs }))
}

describe('Home Assistant node with its Controls wired into a show', () => {
  beforeEach(() => resetEvaluatorState())

  it('offers the show\'s patterns, sends the one chosen to the show and shows the one playing', () => {
    driveShow()
    render(<HardwareInputBody nodeId="ha" nodeType="HomeAssistantInput" />)
    const effect = screen.getByRole('combobox', { name: 'Effect' }) as HTMLSelectElement
    // The names Home Assistant will list: the patterns', told apart, and not the ones typed.
    expect(Array.from(effect.options, (option) => option.textContent)).toEqual(['0: Fire', '1: Ocean', '2: Fire (2)'])
    preview(0)
    expect(effect.value).toBe('0')
    fireEvent.change(effect, { target: { value: '2' } })
    const choice = () => homeAssistantChoiceOf(useHardwareInputStore.getState().pot.get(homeAssistantPreviewKey('ha', 'choice'))!)
    expect(choice()).toEqual({ count: 1, position: 2 })
    // Its own Effect position is left alone: the list follows the show, not the click.
    expect(useHardwareInputStore.getState().pot.has(homeAssistantPreviewKey('ha', 'effect'))).toBe(false)
    expect(effect.value).toBe('0')
    preview(1)
    expect(effect.value).toBe('2')
    // The same pattern again is a second choice.
    fireEvent.change(effect, { target: { value: '1' } })
    fireEvent.change(effect, { target: { value: '1' } })
    expect(choice()).toEqual({ count: 3, position: 1 })
  })

  it('says the effects are the show\'s patterns, in place of the box of names', () => {
    driveShow()
    render(<HomeAssistantBody nodeId="ha" />)
    expect(screen.queryByLabelText(/Effects, one a line/)).toBeNull()
    expect(screen.getByText('The effects are the 3 patterns of Pattern Slideshow. Home Assistant shows the one playing, '
      + 'and choosing one plays it, except in Sequence order.')).toBeTruthy()
    cleanup()
    driveShow(['g0'])
    render(<HomeAssistantBody nodeId="ha" />)
    expect(screen.getByText('The light\'s one effect is the pattern of Pattern Slideshow.')).toBeTruthy()
    cleanup()
    driveShow([])
    render(<HomeAssistantBody nodeId="ha" />)
    expect(screen.getByText('Pattern Slideshow has no patterns yet, so the light offers no effects.')).toBeTruthy()
    // The names typed are kept for when the wire is taken away.
    expect(effectsInStore()).toEqual(['Typed'])
  })
})
