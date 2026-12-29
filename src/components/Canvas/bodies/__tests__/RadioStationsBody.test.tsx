import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, waitFor } from '@testing-library/react'
import { useGraphStore } from '../../../../state/graphStore'
import { NODE_LIBRARY } from '../../../../state/nodeLibrary'
import { useNetworkCredentialsStore } from '../../../../state/peripherals/networkCredentials'
import RadioStationsBody from '../RadioStationsBody'
import { RADIO_STATIONS_MAX } from '../../../../state/player/radioStations'

function installPlayer(properties: Record<string, unknown>) {
  const def = NODE_LIBRARY.find((n) => n.type === 'PatternMaster')!
  useGraphStore.setState({
    nodes: [{
      id: 'player',
      type: 'studioNode',
      position: { x: 0, y: 0 },
      data: {
        label: def.label, nodeType: def.type, category: def.category,
        properties: { ...def.defaultProperties, musicSource: 'Internet Radio', ...properties },
        inputs: def.inputs, outputs: def.outputs,
      },
    }] as never[],
    edges: [],
    graphs: { root: { id: 'root', name: 'Main' } },
    graphData: {},
    activeGraphId: 'root',
    selectedNodeId: null,
  })
}

const stationsNow = () =>
  (useGraphStore.getState().nodes[0].data.properties as { stations: { name: string; url: string }[] }).stations

describe('RadioStationsBody', () => {
  beforeEach(() => installPlayer({ stations: [{ name: 'Jazz', url: 'http://jazz.example.com/live' }] }))
  afterEach(() => {
    vi.unstubAllGlobals()
    useNetworkCredentialsStore.getState().removeCredentials('player')
  })

  it('adds a typed station and refuses one the board could not play', () => {
    const view = render(<RadioStationsBody nodeId="player" />)
    fireEvent.change(view.getByLabelText('New station stream URL'), { target: { value: 'http://bad.example.com/a b' } })
    fireEvent.click(view.getByRole('button', { name: 'Add' }))
    expect(view.getByRole('alert').textContent).toMatch(/space/)
    expect(stationsNow()).toHaveLength(1)

    fireEvent.change(view.getByLabelText('New station name'), { target: { value: 'Rock' } })
    fireEvent.change(view.getByLabelText('New station stream URL'), { target: { value: 'http://rock.example.com/live' } })
    fireEvent.click(view.getByRole('button', { name: 'Add' }))
    expect(stationsNow()).toEqual([
      { name: 'Jazz', url: 'http://jazz.example.com/live' },
      { name: 'Rock', url: 'http://rock.example.com/live' },
    ])
  })

  it('imports a playlist file after the list, skipping what it already holds', async () => {
    const view = render(<RadioStationsBody nodeId="player" />)
    const file = new File(['#EXTM3U\n#EXTINF:-1,Rock\nhttp://rock.example.com/live\nhttp://jazz.example.com/live\n'], 'mine.m3u')
    fireEvent.change(view.getByLabelText('Import a playlist'), { target: { files: [file] } })
    await waitFor(() => expect(stationsNow()).toHaveLength(2))
    expect(stationsNow()[1]).toEqual({ name: 'Rock', url: 'http://rock.example.com/live' })
    expect(view.getByRole('button', { name: 'save stations.m3u' })).toBeTruthy()
  })

  // Longer than the list itself, so the parser's own cap is counted too.
  it('says how many stations an import left out of a full list', async () => {
    const view = render(<RadioStationsBody nodeId="player" />)
    const lines = Array.from({ length: RADIO_STATIONS_MAX + 3 }, (_, i) => `http://s${i}.example.com/a`)
    const file = new File([lines.join('\n')], 'big.m3u')
    fireEvent.change(view.getByLabelText('Import a playlist'), { target: { files: [file] } })
    await waitFor(() => expect(stationsNow()).toHaveLength(RADIO_STATIONS_MAX))
    expect(view.getByRole('alert').textContent).toBe(`The list is full (${RADIO_STATIONS_MAX} stations), so 4 from big.m3u were left out.`)
  })

  it('says how many playlist entries the board cannot play', async () => {
    const view = render(<RadioStationsBody nodeId="player" />)
    const file = new File(['http://rock.example.com/live\nC:\\Music\\song.mp3\n'], 'mine.m3u')
    fireEvent.change(view.getByLabelText('Import a playlist'), { target: { files: [file] } })
    await waitFor(() => expect(stationsNow()).toHaveLength(2))
    expect(view.getByRole('alert').textContent).toBe('1 in mine.m3u is not a stream the board can play.')
  })

  it('reorders and removes stations', () => {
    installPlayer({ stations: [{ name: 'A', url: 'http://a.example.com/' }, { name: 'B', url: 'http://b.example.com/' }] })
    const view = render(<RadioStationsBody nodeId="player" />)
    fireEvent.click(view.getByRole('button', { name: 'Move B up' }))
    expect(stationsNow().map((station) => station.name)).toEqual(['B', 'A'])
    fireEvent.click(view.getByRole('button', { name: 'Remove B' }))
    expect(stationsNow().map((station) => station.name)).toEqual(['A'])
  })

  it('adds a station found in the directory, as text only', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify([
      { name: '<b>Smooth</b> Jazz', url_resolved: 'http://smooth.example.com/live', codec: 'MP3', bitrate: 128, hls: 0, lastcheckok: 1, countrycode: 'us' },
    ]), { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)
    const view = render(<RadioStationsBody nodeId="player" />)
    fireEvent.change(view.getByLabelText('Search radio-browser.info'), { target: { value: 'jazz' } })
    fireEvent.click(view.getByRole('button', { name: 'Search' }))
    const add = await waitFor(() => view.getByRole('button', { name: 'Add <b>Smooth</b> Jazz' }))
    expect(view.container.querySelector('b')).toBeNull()
    expect(add.getAttribute('title')).toBe('Add (MP3 · 128 kbps · US)')
    fireEvent.click(add)
    expect(stationsNow()).toContainEqual({ name: '<b>Smooth</b> Jazz', url: 'http://smooth.example.com/live' })
  })

  it('is disabled until Music Source is Internet Radio', () => {
    const view = render(<RadioStationsBody nodeId="player" disabled />)
    // Through the group's fieldset, so every control in it, rows and list alike.
    expect(view.getByLabelText('New station stream URL').matches(':disabled')).toBe(true)
    expect(view.getByRole('button', { name: 'Remove Jazz' }).matches(':disabled')).toBe(true)
  })

  // The board has one network identity, the Board's: the radio names the
  // network it joins and keeps no name or Wi-Fi fields of its own.
  it('streams over the Board network rather than fields of its own', () => {
    const state = useGraphStore.getState()
    useGraphStore.setState({
      nodes: [{
        id: 'board-root', type: 'studioNode', position: { x: 0, y: 0 }, hidden: true,
        data: { label: 'Board', nodeType: 'Board', category: 'output', properties: { wifiHostname: 'den-radio' }, inputs: [], outputs: [] },
      } as never, {
        id: 'remote', type: 'studioNode', position: { x: 0, y: 0 },
        data: { label: 'Web Remote', nodeType: 'WebRemoteInput', category: 'input', properties: {}, inputs: [], outputs: [] },
      } as never, ...state.nodes],
    })
    useNetworkCredentialsStore.getState().setCredentials('board-root', { ssid: 'home' })
    const view = render(<RadioStationsBody nodeId="player" />)
    expect(view.getByText('Joins “home” as den-radio.')).toBeTruthy()
    expect(view.getByRole('button', { name: 'Network settings' })).toBeTruthy()
    expect(view.queryByLabelText('Wi-Fi SSID')).toBeNull()
    expect(view.queryByLabelText('Hostname')).toBeNull()
    // Beside a Web Remote the page moves off port 80, at the board's name.
    expect(view.getByLabelText('Phone station page').closest('[title]')?.getAttribute('title')).toContain('http://den-radio.local:8080')
    useNetworkCredentialsStore.getState().removeCredentials('board-root')
  })

  it('refuses Enter on a full list and keeps the typed text', () => {
    installPlayer({
      stations: Array.from({ length: RADIO_STATIONS_MAX }, (_, i) => ({ name: `S${i}`, url: `http://s${i}.example.com/a` })),
    })
    const view = render(<RadioStationsBody nodeId="player" />)
    const name = view.getByLabelText('New station name') as HTMLInputElement
    const url = view.getByLabelText('New station stream URL') as HTMLInputElement
    fireEvent.change(name, { target: { value: 'Mine' } })
    fireEvent.change(url, { target: { value: 'http://new.example.com/stream' } })
    fireEvent.keyDown(url, { key: 'Enter' })
    expect(view.getByRole('alert').textContent).toMatch(/list is full/)
    expect(name.value).toBe('Mine')
    expect(url.value).toBe('http://new.example.com/stream')
  })

  it('says why the + on a search result is off when the list is full', async () => {
    installPlayer({
      stations: Array.from({ length: RADIO_STATIONS_MAX }, (_, i) => ({ name: `S${i}`, url: `http://s${i}.example.com/a` })),
    })
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify([
      { name: 'Smooth', url_resolved: 'http://smooth.example.com/live', codec: 'MP3', hls: 0, lastcheckok: 1 },
    ]), { status: 200 })))
    const view = render(<RadioStationsBody nodeId="player" />)
    fireEvent.change(view.getByLabelText('Search radio-browser.info'), { target: { value: 'jazz' } })
    fireEvent.click(view.getByRole('button', { name: 'Search' }))
    const add = await waitFor(() => view.getByRole('button', { name: 'Add Smooth' }))
    expect(add.matches(':disabled')).toBe(true)
    expect(view.getByRole('status').textContent).toBe(`The list is full (${RADIO_STATIONS_MAX} stations). Remove one to add another.`)
    fireEvent.click(view.getByRole('button', { name: 'Remove S0' }))
    expect(view.queryByRole('status')).toBeNull()
  })

  it('keeps the access code in this browser, not the project', () => {
    installPlayer({ stationPage: true, stations: [] })
    const view = render(<RadioStationsBody nodeId="player" />)
    expect(view.getByText('The Board has no Wi-Fi name yet.')).toBeTruthy()
    fireEvent.change(view.getByLabelText('access code'), { target: { value: 'abc' } })
    expect(useNetworkCredentialsStore.getState().byNodeId.player).toMatchObject({ accessCode: 'abc' })
    expect(view.getByRole('alert').textContent).toMatch(/shorter than 6/)
    // The page's address is in the tooltip, at the board's default name.
    expect(view.getByLabelText('Phone station page').closest('[title]')?.getAttribute('title')).toContain('http://fastled-board.local')
    const props = useGraphStore.getState().nodes[0].data.properties as Record<string, unknown>
    expect(JSON.stringify(props)).not.toMatch(/abc/)
  })
})
