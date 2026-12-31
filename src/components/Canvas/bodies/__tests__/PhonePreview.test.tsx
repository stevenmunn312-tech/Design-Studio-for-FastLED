import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { PhonePreview } from '../PhonePreview'
import { ROOT_GRAPH_ID, updateWebRemoteControl, useGraphStore, type StudioNode } from '../../../../state/graphStore'
import { NODE_LIBRARY } from '../../../../state/nodeLibrary'
import type { DisplayDocument, DisplayWidget } from '../../../../state/displays/displayDocument'
import { createPhoneDocument, phoneDocumentControls } from '../../../../state/displays/phoneDocument'
import { phoneLiveItems } from '../../../../state/displays/phoneLive'
import { clearPatternContentTrustForTests } from '../../../../state/patterns/patternTrust'
import type { PhonePageArt } from '../../../../state/peripherals/phonePage/phonePageHtml'
import { webRemotePageRevision } from '../../../../state/peripherals/phonePage/phonePageHtml'
import type { WebRemoteControl } from '../../../../state/peripherals/webRemote'
import { webRemotePageHtml } from '../../../../state/peripherals/webRemotePage'
import {
  phoneState, publishPhoneLive, readWebRemoteControl, resetWebRemoteRuntime, sampleWebRemoteControl, snapshotWebRemotes, writeWebRemoteControl,
} from '../../../../state/peripherals/webRemoteRuntime'
import { clearPhonePageArtForTests } from '../../../../utils/phonePageArt'

const SVG = '<svg xmlns="http://www.w3.org/2000/svg"/>'
const TRUST = 'Display images are waiting until you trust this project.'
const LEVEL: WebRemoteControl = { id: 'level', type: 'Slider', label: 'Level', properties: { min: 0, max: 1, step: 0.25 } }
const GO: WebRemoteControl = { id: 'go', type: 'Button', label: 'Go', properties: {} }
const ON: WebRemoteControl = { id: 'on', type: 'Toggle', label: 'On', properties: { initial: true } }
const SAY: WebRemoteControl = { id: 'say', type: 'Text Entry', label: 'Say', properties: { text: 'hi' } }
const CONTROLS = [LEVEL, GO, ON, SAY]

function remote(controls: WebRemoteControl[], more: Record<string, unknown> = {}): StudioNode {
  const def = NODE_LIBRARY.find((entry) => entry.type === 'WebRemoteInput')!
  return {
    id: 'r', type: 'studioNode', position: { x: 0, y: 0 },
    data: { label: def.label, nodeType: 'WebRemoteInput', category: def.category,
      properties: { title: 'Lounge', controls, ...more }, inputs: [], outputs: [] },
  } as unknown as StudioNode
}

const icon = (id: string, assetId: string, y = 0): DisplayWidget => ({
  id, type: 'Image/Icon', label: id, screenId: 'main', bounds: { x: 0, y, width: 48, height: 48 }, properties: { assetId },
})

/** The first control placed, the rest waiting, plus `extra` widgets. */
function design(extra: DisplayWidget[] = [], controls = CONTROLS): DisplayDocument {
  const base = createPhoneDocument('r', controls)
  return { ...base, widgets: [
    ...base.widgets.map((widget, index) => (index === 0
      ? { ...widget, screenId: 'main', bounds: { x: 0, y: 200, width: 200, height: 56 } } : widget)),
    ...extra,
  ] }
}

const liveOf = (document: DisplayDocument) => phoneLiveItems(document, new Set())

function load(document?: DisplayDocument, controls = CONTROLS) {
  useGraphStore.setState({
    nodes: [remote(controls, document ? { displayId: 'r', phoneLive: liveOf(document) } : {})], edges: [], activeGraphId: ROOT_GRAPH_ID,
    graphData: {}, trusted: true, displayDocuments: document ? { r: document } : {},
  } as never)
}

const page = (document: DisplayDocument, art: PhonePageArt = {}) => (
  webRemotePageHtml('Lounge', phoneDocumentControls(document), { document, art, live: liveOf(document) }))
const frame = () => screen.getByTitle('Web Remote phone page') as HTMLIFrameElement
const setDesign = (document: DisplayDocument) => act(() => useGraphStore.setState({ displayDocuments: { r: document } }))

/** Says something to Studio as the page in the frame does, and gives back what it is answered. */
function say(data: unknown, from: HTMLIFrameElement | Window = frame()) {
  const source = 'contentWindow' in from ? from.contentWindow! : from
  const post = vi.spyOn(source, 'postMessage').mockImplementation(() => {})
  act(() => { window.dispatchEvent(new MessageEvent('message', { data, source })) })
  const answers = post.mock.calls.map(([answer]) => answer as unknown as { fls: string; v: unknown })
  post.mockRestore()
  return answers
}
const set = (i: unknown, v: unknown) => say({ fls: 'wr', op: 'set', i, v })
const held = (id: string) => readWebRemoteControl('r', id, 'untouched')

/** Files answered by hand, one at a time. */
function serve() {
  const pending: ((response: Response) => void)[] = []
  const fetchMock = vi.fn(() => new Promise<Response>((resolve) => { pending.push(resolve) }))
  vi.stubGlobal('fetch', fetchMock)
  return { fetchMock, answer: (at: number, body = SVG, status = 200) => (
    act(async () => { pending[at](new Response(body, { status })) })) }
}

beforeEach(() => {
  clearPhonePageArtForTests()
  resetWebRemoteRuntime()
})
afterEach(() => { cleanup(); vi.unstubAllGlobals(); resetWebRemoteRuntime() })

describe('Phone preview', () => {
  it('shows the page the board serves', async () => {
    const document = design([icon('art', 'icon:power')])
    load(document)
    const { answer } = serve()
    render(<PhonePreview nodeId="r" onClose={() => {}} />)
    expect(screen.queryByTitle('Web Remote phone page')).toBeNull()
    expect(screen.getByText(/Loading/)).toBeTruthy()
    await answer(0)
    expect(frame().getAttribute('srcdoc')).toBe(page(document, { 'icon:power': SVG }))
    expect(frame().getAttribute('sandbox')).toBe('allow-scripts allow-forms')
  })

  it('shows the list page of a remote without a design', () => {
    load()
    render(<PhonePreview nodeId="r" onClose={() => {}} />)
    expect(frame().getAttribute('srcdoc')).toBe(webRemotePageHtml('Lounge', phoneDocumentControls(design())))
    expect(frame().getAttribute('sandbox')).toBe('allow-scripts allow-forms')
  })

  it('shows the list page of a remote inside a group', () => {
    load()
    useGraphStore.setState((state) => ({ activeGraphId: 'g', graphData: { [ROOT_GRAPH_ID]: { nodes: [], edges: [] }, g: { nodes: state.nodes, edges: [] } } }) as never)
    render(<PhonePreview nodeId="r" onClose={() => {}} />)
    expect(frame().getAttribute('srcdoc')).toContain('Level')
  })

  it('answers the frame in the board\'s shape', () => {
    const document = design()
    load(document)
    writeWebRemoteControl('r', 'level', 0.5)
    writeWebRemoteControl('r', 'go', true)
    render(<PhonePreview nodeId="r" onClose={() => {}} />)
    const revision = webRemotePageRevision(page(document))
    expect(say({ fls: 'wr', op: 'get' })).toEqual([{ fls: 'wr', v: phoneState('r', CONTROLS, revision) }])
    // Every control in list order, placed or not.
    expect(phoneState('r', CONTROLS, revision)).toEqual({ r: revision, c: [0.5, 1, 1, 'hi'] })
    expect(page(document)).toContain(`data-r="${revision}"`)
  })

  it('answers with the graph\'s live readings, the Spectrum only when asked', () => {
    const reading = (id: string, type: DisplayWidget['type'], y: number): DisplayWidget => (
      { id, type, label: id, screenId: 'main', bounds: { x: 0, y, width: 200, height: 56 }, properties: {} })
    load(design([reading('n', 'Numeric Readout', 0), reading('s', 'Spectrum', 64)]))
    render(<PhonePreview nodeId="r" onClose={() => {}} />)
    const answer = (data: object) => (say({ fls: 'wr', ...data })[0].v as { l?: unknown; f?: unknown })
    expect(answer({ op: 'get' })).toMatchObject({ c: [0, 0, 1, 'hi'], l: [null, null] })
    expect(answer({ op: 'get', f: 1 }).f).toBeNull()
    publishPhoneLive('r', { l: [42.5, null], f: [0, 255] })
    expect(answer({ op: 'get' })).toEqual({ r: expect.any(String), c: [0, 0, 1, 'hi'], l: [42.5, null] })
    expect(answer({ op: 'get', f: 1 })).toMatchObject({ l: [42.5, null], f: [0, 255] })
    expect(answer({ op: 'set', i: 0, v: 1 })).toEqual({ r: expect.any(String), c: [1, 0, 1, 'hi'], l: [42.5, null] })
  })

  it('answers the list page with an array', () => {
    load()
    render(<PhonePreview nodeId="r" onClose={() => {}} />)
    expect(say({ fls: 'wr', op: 'get' })).toEqual([{ fls: 'wr', v: [0, 0, 1, 'hi'] }])
  })

  it('tells the page of a control moved elsewhere', () => {
    load(design())
    render(<PhonePreview nodeId="r" onClose={() => {}} />)
    const post = vi.spyOn(frame().contentWindow!, 'postMessage').mockImplementation(() => {})
    act(() => writeWebRemoteControl('r', 'level', 0.75))
    expect(post.mock.calls.map(([message]) => (message as unknown as { v: { c: unknown[] } }).v.c[0])).toEqual([0.75])
  })

  it.each([['a designed page', true], ['the list page', false]])('takes only values the controls of %s allow', (_what, designed) => {
    load(designed ? design() : undefined)
    render(<PhonePreview nodeId="r" onClose={() => {}} />)
    set(0, 0.6)
    set(2, 0)
    set(3, 'one\ntwo')
    expect([held('level'), held('on')]).toEqual([0.5, false])
    expect(held('say')).not.toContain('\n')
    set(0, 900)
    expect(held('level')).toBe(1)
    const before = snapshotWebRemotes()
    for (const index of [-1, 4, 0.5, '0', null, 'level', { toString: 1 }]) set(index, 1)
    say({ fls: 'other', op: 'set', i: 0, v: 0 })
    say({ fls: 'wr', op: 'reset', i: 0, v: 0 })
    say(null)
    say('text')
    expect(snapshotWebRemotes()).toEqual(before)
  })

  it('holds a Button while the page does, and lets go when the preview closes', () => {
    load(design())
    const view = render(<PhonePreview nodeId="r" onClose={() => {}} />)
    set(1, 1)
    expect(sampleWebRemoteControl('r', 'go', false)).toBe(true)
    expect(sampleWebRemoteControl('r', 'go', false)).toBe(true)
    set(1, 0)
    expect(sampleWebRemoteControl('r', 'go', false)).toBe(false)
    set(1, 1)
    set(2, 0)
    view.unmount()
    expect(held('go')).toBe(false)
    // Only what was held changes: a Toggle stays, a control nobody touched stays untouched.
    expect(held('on')).toBe(false)
    expect(held('level')).toBe('untouched')
  })

  it('leaves the page alone unless its text changes', () => {
    const document = design()
    load(document)
    render(<PhonePreview nodeId="r" onClose={() => {}} />)
    const first = frame()
    const write = vi.spyOn(first, 'setAttribute')
    set(0, 1)
    // A new document object, and an unplaced control: the served text is the same.
    setDesign(structuredClone(document))
    act(() => updateWebRemoteControl('r', 'say', { label: 'Speak' }))
    act(() => useGraphStore.setState((state) => ({ nodes: [...state.nodes, { ...remote([]), id: 'other' }] })))
    expect(frame()).toBe(first)
    expect(write).not.toHaveBeenCalled()
    expect(held('level')).toBe(1)
  })

  it('opens a changed design as a new page and stops listening to the old one', () => {
    load(design())
    render(<PhonePreview nodeId="r" onClose={() => {}} />)
    const old = frame().contentWindow!
    set(1, 1)
    // Go is now the first control, so the old page's numbers are wrong.
    const next = design([], [GO, LEVEL])
    setDesign(next)
    expect(frame().getAttribute('srcdoc')).toBe(page(next))
    // Compared outside `expect`, which cannot print a window that has closed.
    expect(frame().contentWindow === old).toBe(false)
    expect(held('go')).toBe(false)
    act(() => { window.dispatchEvent(new MessageEvent('message', { data: { fls: 'wr', op: 'set', i: 1, v: 1 }, source: old })) })
    expect(held('level')).toBe('untouched')
    expect(say({ fls: 'wr', op: 'get' })).toEqual([{ fls: 'wr', v: { r: webRemotePageRevision(page(next)), c: [0, 0] } }])
  })

  it('ignores a message from any other window', () => {
    load(design())
    render(<PhonePreview nodeId="r" onClose={() => {}} />)
    expect(say({ fls: 'wr', op: 'set', i: 0, v: 1 }, window)).toEqual([])
    expect(held('level')).toBe('untouched')
  })

  it('keeps the last page until the art of a changed design is in', async () => {
    const document = design([icon('art', 'icon:power')])
    load(document)
    const { fetchMock, answer } = serve()
    render(<PhonePreview nodeId="r" onClose={() => {}} />)
    await answer(0)
    const first = frame()
    const moved = design([icon('art', 'icon:power', 64)])
    setDesign(moved)
    // Art already loaded is not asked for again, and nothing blank is shown between.
    expect(frame().getAttribute('srcdoc')).toBe(page(moved, { 'icon:power': SVG }))
    expect(fetchMock).toHaveBeenCalledTimes(1)
    const second = frame()
    expect(second).not.toBe(first)
    const added = design([icon('art', 'icon:power', 64), icon('more', 'icon:add')])
    setDesign(added)
    expect(frame()).toBe(second)
    // The page still shown is the one answered for.
    expect(say({ fls: 'wr', op: 'get' })[0].v).toMatchObject({ r: webRemotePageRevision(page(moved, { 'icon:power': SVG })) })
    await answer(1)
    expect(frame().getAttribute('srcdoc')).toBe(page(added, { 'icon:power': SVG, 'icon:add': SVG }))
  })

  it('says why art did not load, shows the page without it, and tries again', async () => {
    const document = design([icon('art', 'icon:power'), icon('more', 'icon:add', 64)])
    load(document)
    const { fetchMock, answer } = serve()
    render(<PhonePreview nodeId="r" onClose={() => {}} />)
    await answer(0)
    await answer(1, 'gone', 404)
    expect(screen.getByText(/HTTP 404/)).toBeTruthy()
    expect(frame().getAttribute('srcdoc')).toBe(page(document, { 'icon:power': SVG }))
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(fetchMock).toHaveBeenCalledTimes(3)
    // The page and the reason stay while it tries.
    expect(screen.getByText(/HTTP 404/)).toBeTruthy()
    expect(frame().getAttribute('srcdoc')).toBe(page(document, { 'icon:power': SVG }))
    await answer(2)
    expect(frame().getAttribute('srcdoc')).toBe(page(document, { 'icon:power': SVG, 'icon:add': SVG }))
    expect(screen.queryByText(/HTTP 404/)).toBeNull()
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull()
  })

  it('asks for no art before the project is trusted', () => {
    const document = design([icon('art', 'icon:power')])
    load(document)
    const { fetchMock } = serve()
    clearPatternContentTrustForTests()
    // Code this machine has not seen keeps a project untrusted.
    useGraphStore.setState((state) => ({ trusted: false, nodes: [...state.nodes, { ...remote([]), id: 'code',
      data: { label: 'Code', nodeType: 'Code', category: 'logic', properties: { code: 'from elsewhere' }, inputs: [], outputs: [] } }] }) as never)
    render(<PhonePreview nodeId="r" onClose={() => {}} />)
    expect(screen.getByText(TRUST)).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull()
    expect(frame().getAttribute('srcdoc')).toBe(page(document))
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('goes back to the list page when the design is removed', () => {
    load(design())
    render(<PhonePreview nodeId="r" onClose={() => {}} />)
    act(() => useGraphStore.getState().removePhoneDesign('r'))
    expect(frame().getAttribute('srcdoc')).toBe(webRemotePageHtml('Lounge', phoneDocumentControls(design())))
    expect(say({ fls: 'wr', op: 'get' })[0].v).toEqual([0, 0, 1, 'hi'])
  })

  it('offers four phone sizes and keeps the page while they change', () => {
    load(design())
    render(<PhonePreview nodeId="r" onClose={() => {}} />)
    const first = frame()
    const size = () => [frame().style.width, frame().style.height]
    expect(size()).toEqual(['360px', '640px'])
    for (const [name, width, height] of [
      ['320 × 568', '320px', '568px'], ['412 × 760', '412px', '760px'], ['Turned sideways', '740px', '340px'],
    ]) {
      const button = screen.getByRole('button', { name })
      fireEvent.click(button)
      expect(button.getAttribute('aria-pressed')).toBe('true')
      expect(size()).toEqual([width, height])
    }
    expect(screen.getByRole('button', { name: '360 × 640' }).getAttribute('aria-pressed')).toBe('false')
    expect(frame()).toBe(first)
  })

  it('takes focus, closes on Escape and gives focus back', async () => {
    load(design())
    const onClose = vi.fn()
    const opener = window.document.body.appendChild(window.document.createElement('button'))
    opener.focus()
    const view = render(<PhonePreview nodeId="r" onClose={onClose} />)
    await waitFor(() => expect(screen.getByRole('dialog').contains(window.document.activeElement)).toBe(true))
    fireEvent.keyDown(window.document.activeElement!, { key: 'Escape' })
    expect(onClose).toHaveBeenCalledTimes(1)
    view.unmount()
    expect(window.document.activeElement).toBe(opener)
    opener.remove()
  })
})
