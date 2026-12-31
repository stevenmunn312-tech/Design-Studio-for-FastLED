// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, within, type RenderResult } from '@testing-library/react'
import DisplayEditor from '../DisplayEditor'
import { PhoneCanvasControls } from '../PhoneCanvasControls'
import type { DisplayDocument, DisplayWidget, DisplayWidgetType } from '../../../state/displays/displayDocument'
import { createDisplayDocument, displayLayoutIssues } from '../../../state/displays/displayEditor'
import { defaultDisplayWidgetProperties } from '../../../state/displays/displayRegistry'
import { createPhoneDocument } from '../../../state/displays/phoneDocument'
import { useGraphStore, type StudioEdge, type StudioNode } from '../../../state/graphStore'
import { libraryDefaults, NODE_LIBRARY } from '../../../state/nodeLibrary'
import type { WebRemoteControl } from '../../../state/peripherals/webRemote'
import { useUiStore } from '../../../state/uiStore'

function node(id: string, nodeType: string, properties: Record<string, unknown> = {}): StudioNode {
  const definition = NODE_LIBRARY.find((entry) => entry.type === nodeType)!
  return {
    id, type: 'studioNode', position: { x: 0, y: 0 },
    data: {
      label: definition.label, nodeType, category: definition.category,
      properties: { ...libraryDefaults(nodeType), ...properties },
      inputs: definition.inputs, outputs: definition.outputs,
    },
  } as StudioNode
}

const LEVEL: WebRemoteControl = { id: 'level', type: 'Slider', label: 'Level', properties: { min: 0, max: 1, step: 0.01 } }
const ON: WebRemoteControl = { id: 'on', type: 'Toggle', label: 'On', properties: {} }
const WIRE = {
  id: 'wire', source: 'r', sourceHandle: 'remote:level', target: 'juggle', targetHandle: 'count', type: 'glowEdge',
} as StudioEdge

const page = () => useGraphStore.getState().displayDocuments.r
const widget = (id: string) => page().widgets.find((entry) => entry.id === id)
const wires = () => useGraphStore.getState().edges.map((edge) => edge.sourceHandle)
const flush = () => act(() => { vi.advanceTimersByTime(1000) })
const undo = () => {
  flush()
  act(() => { useGraphStore.temporal.getState().undo() })
  flush()
}
const announced = (view: RenderResult) => view.getByRole('status', { name: 'Display editor announcements' }).textContent
const click = (view: RenderResult, name: string | RegExp) => fireEvent.click(view.getByRole('button', { name }))

function placed(id: string, type: DisplayWidgetType, x: number, y: number, width: number, height: number, extra: Partial<DisplayWidget> = {}): DisplayWidget {
  return {
    id, type, label: id, bounds: { x, y, width, height }, screenId: 'main',
    properties: defaultDisplayWidgetProperties(type), ...extra,
  }
}

/** Open the page of remote `r`, whose Level drives an animation's count. */
function open(controls: WebRemoteControl[] = [LEVEL, ON], edit: (document: DisplayDocument) => DisplayDocument = (document) => document) {
  const document = edit(createPhoneDocument('r', controls))
  useGraphStore.getState().loadGraph(
    [node('r', 'WebRemoteInput', { displayId: 'r', controls }), node('juggle', 'Juggle')], [WIRE],
    { displayDocuments: { r: document } } as never)
  useUiStore.setState({ workspaceMode: 'graph' })
  useUiStore.getState().openDisplayWorkspace('r')
  const view = render(<DisplayEditor />)
  flush()
  useGraphStore.temporal.getState().clear()
  return view
}

/** The refusal drawn on screen. The same words are announced by the status region, not by this. */
const shown = (view: RenderResult) => view.container.querySelector('p[aria-hidden="true"]')?.textContent ?? null

describe('DisplayEditor on a phone page', () => {
  beforeEach(() => { vi.useFakeTimers() })
  afterEach(() => { cleanup(); vi.useRealTimers() })

  it('opens a phone design with no panel mounted', () => {
    const view = open()
    const canvas = view.getByTestId('display-screen')
    expect([canvas.style.width, canvas.style.height]).toEqual(['360px', '640px'])
    expect(view.getByText('360 × 640')).toBeTruthy()
    expect(view.getByRole('region', { name: 'Phone page designer for Web Remote' })).toBeTruthy()
    expect(view.getByText('Phone page')).toBeTruthy()
    click(view, 'Web Remote')
    expect(useUiStore.getState().designWorkspaceView.kind).toBe('graph')
  })

  it('groups the palette and offers no live items yet', () => {
    const view = open()
    const offered = (name: string) => within(view.getByRole('region', { name })).getAllByRole('button')
      .map((button) => button.getAttribute('aria-label')).sort()
    expect(offered('Controls')).toEqual([
      'Button', 'Choice Strip', 'Colour Picker', 'Dial', 'Slider', 'Step Control', 'Text Entry', 'Toggle',
    ].map((name) => `Add ${name} widget`))
    expect(offered('Layout')).toEqual(['Container', 'Image/Icon', 'Marquee', 'Text']
      .map((name) => expect.stringMatching(new RegExp(`^Add ${name.replace('/', '.*')} widget$`))))
    expect(view.queryByText('Live items')).toBeNull()
    expect(view.queryByRole('button', { name: 'Add Chart widget' })).toBeNull()
  })

  it('hides what belongs to a panel', () => {
    const view = open()
    expect(view.queryByRole('group', { name: 'Display orientation' })).toBeNull()
    expect(view.queryByRole('button', { name: 'Try it live' })).toBeNull()
    expect(view.queryByRole('button', { name: /template/i })).toBeNull()
    expect(view.queryByText(/template|calibrat|Enabled|round glass|panel|touch screen/i)).toBeNull()
    expect(view.queryByRole('spinbutton', { name: 'Grid' })).toBeNull()
    click(view, 'Add Text widget')
    expect(view.queryByText(/unwired/)).toBeNull()
    expect(view.queryByRole('combobox', { name: /Reads/ })).toBeNull()
    expect(view.queryByRole('list', { name: 'Connections' })).toBeNull()
    click(view, 'Add Toggle widget')
    const ports = within(view.getByRole('list', { name: 'Connections' }))
    expect(ports.getAllByRole('listitem')).toHaveLength(1)
    expect(ports.getByText('Sends on/off when touched')).toBeTruthy()
    expect(announced(view)).not.toContain('input')
    expect(view.queryByText(/panel/i)).toBeNull()
  })

  it('offers unplaced controls in Connected and places one in the open screen', () => {
    const view = open()
    const connected = within(view.getByRole('region', { name: 'Connected controls' }))
    expect(connected.getByRole('button', { name: 'Place Level on the screen' }).textContent).toContain('Juggle')
    expect(connected.getByRole('button', { name: 'Place On on the screen' }).textContent).toContain('Not connected')
    click(view, 'Add screen')
    click(view, 'Place Level on the screen')
    expect(widget('level')).toMatchObject({ screenId: page().screens![1].id, bounds: { x: 0, y: 0 } })
    const connections = within(view.getByRole('list', { name: 'Connections' }))
    expect(connections.getByText(/^to Juggle/)).toBeTruthy()
    expect(wires()).toEqual(['remote:level'])
  })

  it('draws a control where the page starts it', () => {
    const view = open([LEVEL, { ...ON, properties: { initial: true } }])
    click(view, 'Place On on the screen')
    expect(view.getByRole('button', { name: /^Toggle, On\. Position/ }).dataset.widgetState).toBe('active')
  })

  it('sends a wired control back to Connected when it is deleted from the page', () => {
    const view = open()
    click(view, 'Place Level on the screen')
    flush()
    click(view, 'Delete widget')
    expect(widget('level')).toBeTruthy()
    expect(widget('level')!.bounds).toBeUndefined()
    expect(wires()).toEqual(['remote:level'])
    undo()
    expect(widget('level')!.bounds).toBeTruthy()

    click(view, 'Place On on the screen')
    flush()
    click(view, 'Delete widget')
    expect(widget('on')).toBeUndefined()
    undo()
    expect(widget('on')!.bounds).toBeTruthy()
    expect(wires()).toEqual(['remote:level'])
  })

  it('asks before deleting a wired control from Connected, and undo brings back both', async () => {
    const view = open()
    const confirm = vi.fn().mockResolvedValue(true)
    act(() => { useUiStore.setState({ requestConfirm: confirm }) })
    await act(async () => { click(view, 'Delete Level and its connection') })
    expect(confirm).toHaveBeenCalledTimes(1)
    expect(widget('level')).toBeUndefined()
    expect(wires()).toEqual([])
    undo()
    expect(widget('level')).toBeTruthy()
    expect(wires()).toEqual(['remote:level'])
  })

  const boxed = (screenId: string) => (document: DisplayDocument): DisplayDocument => ({
    ...document,
    screens: [{ id: 'main', name: 'Main' }, { id: 'sound', name: 'Sound' }],
    widgets: [
      placed('box', 'Container', 0, 0, 240, 200, { screenId }),
      { ...document.widgets[0], bounds: { x: 16, y: 16, width: 160, height: 48 }, screenId, parentId: 'box' },
      { ...document.widgets[1], bounds: { x: 16, y: 96, width: 96, height: 48 }, screenId, parentId: 'box' },
    ],
  })

  it('keeps the wired control of a deleted Container', () => {
    const view = open([LEVEL, ON], boxed('main'))
    fireEvent.click(view.getByRole('button', { name: /^Container, box/ }))
    click(view, 'Delete widget')
    expect(page().widgets.map(({ id, bounds }) => [id, bounds])).toEqual([['level', undefined]])
    expect(wires()).toEqual(['remote:level'])
    undo()
    expect(page().widgets.map(({ id, parentId }) => [id, parentId]))
      .toEqual([['box', undefined], ['level', 'box'], ['on', 'box']])
  })

  it('keeps the wired control of a deleted screen', async () => {
    const view = open([LEVEL, ON], boxed('sound'))
    const confirm = vi.fn().mockResolvedValue(true)
    act(() => { useUiStore.setState({ requestConfirm: confirm }) })
    fireEvent.click(view.getByRole('tab', { name: 'Sound' }))
    await act(async () => { click(view, 'Delete screen') })
    expect(confirm.mock.calls[0][0].message).toContain('1 wired control goes back to Connected.')
    expect(page().widgets.map(({ id, bounds }) => [id, bounds])).toEqual([['level', undefined]])
    expect(wires()).toEqual(['remote:level'])
    undo()
    expect(page().screens).toHaveLength(2)
    expect(page().widgets.map(({ id }) => id)).toEqual(['box', 'level', 'on'])
    expect(wires()).toEqual(['remote:level'])
  })

  it('raises the page for every screen with Longer page, up to 1024', () => {
    const view = open()
    click(view, 'Longer page')
    expect(page().designSize).toEqual({ width: 360, height: 704 })
    click(view, 'Add screen')
    expect(view.getByTestId('display-screen').style.height).toBe('704px')
    for (let press = 0; press < 5; press++) click(view, 'Longer page')
    expect(page().designSize.height).toBe(1024)
    const longest = page()
    click(view, 'Longer page')
    expect(page()).toBe(longest)
    expect(announced(view)).toContain('1024')
    click(view, 'Shorter page')
    expect(page().designSize.height).toBe(960)
  })

  it('will not make the page shorter than what is on it', () => {
    const view = open([], (document) => ({
      ...document, designSize: { width: 360, height: 704 }, widgets: [placed('low', 'Text', 0, 656, 96, 48)],
    }))
    const before = page()
    click(view, 'Shorter page')
    expect(page()).toBe(before)
    expect(announced(view)).toContain('widget')
  })

  it('draws the 568 px guide and the controls meter', () => {
    const many = Array.from({ length: 32 }, (_, index) => ({ ...ON, id: `t${index}`, label: `T${index}` }))
    const view = open(many)
    expect(view.getByText('Small phones scroll below here').style.top).toBe('568px')
    expect(view.getByText('32 / 32')).toBeTruthy()
    expect(view.getByRole('meter', { name: 'Controls' }).getAttribute('aria-valuenow')).toBe('32')
    const full = page()
    click(view, 'Add Button widget')
    expect(page()).toBe(full)
    expect(announced(view)).toContain('32 controls')
    fireEvent.click(within(view.getByRole('region', { name: 'Custom button icons' })).getAllByRole('button')[0])
    expect(page()).toBe(full)
    // Layout widgets still have room.
    click(view, 'Add Container widget')
    expect(page().widgets).toHaveLength(33)
  })

  it('refuses a duplicate or a paste that would pass 32 controls', () => {
    const many = Array.from({ length: 32 }, (_, index) => ({ ...ON, id: `t${index}`, label: `T${index}` }))
    const view = open(many, (document) => ({
      ...document,
      widgets: document.widgets.map((entry, index) => (index === 0
        ? { ...entry, bounds: { x: 0, y: 0, width: 96, height: 48 }, screenId: 'main' } : entry)),
    }))
    const full = page()
    const first = view.getByRole('button', { name: /^Toggle, T0\. Position/ })
    fireEvent.click(first)
    fireEvent.keyDown(first, { key: 'd', ctrlKey: true })
    expect(page()).toBe(full)
    fireEvent.keyDown(first, { key: 'c', ctrlKey: true })
    fireEvent.keyDown(first, { key: 'v', ctrlKey: true })
    expect(page()).toBe(full)
    expect(announced(view)).toContain('32 controls')
    fireEvent.pointerDown(view.getByTestId('display-screen'))
    click(view, 'Duplicate')
    expect(page()).toBe(full)
    expect(announced(view)).toContain('32 controls')
  })

  it('shows the page size only once it is known', () => {
    const document = createPhoneDocument('r', [LEVEL])
    const view = render(<PhoneCanvasControls document={document} pageBytes={null} onHeight={() => {}} />)
    expect(view.queryByText(/Page size/)).toBeNull()
    view.rerender(<PhoneCanvasControls document={document} pageBytes={24000} onHeight={() => {}} />)
    expect(view.getByText('24 KB')).toBeTruthy()
  })

  it('keeps the touch rules', () => {
    const base = createPhoneDocument('r', [])
    const messages = (...widgets: DisplayWidget[]) => displayLayoutIssues({ ...base, widgets }).map((issue) => issue.message)
    expect(messages(placed('a', 'Button', 0, 0, 96, 40))).toEqual([expect.stringContaining('touch target')])
    expect(messages(placed('a', 'Button', 0, 0, 96, 48), placed('b', 'Button', 100, 0, 96, 48)))
      .toEqual([expect.stringContaining('8 px of separation')])
    const name = placed('Žluťoučký', 'Text', 0, 200, 160, 32)
    expect(messages(name)).toEqual([])
    // Panel limits and a round glass say nothing about a phone.
    const tight = { pxPerMm: 9, diagonalInches: 1.5, touchAccuracyMm: 1, touchTargetPx: 90, separationPx: 30, minFontPx: 40 }
    expect(displayLayoutIssues({ ...base, widgets: [name, placed('a', 'Button', 0, 0, 96, 48)] }, 'touch-tft', tight, true)).toEqual([])
    // The same label on a panel is reported.
    expect(displayLayoutIssues({ ...base, surface: undefined, widgets: [name] })).not.toEqual([])
  })

  it('draws any character, in the font of the phone, ending in dots where it does not fit', () => {
    const view = open([], (document) => ({
      ...document,
      widgets: [
        placed('name', 'Text', 0, 0, 160, 32, { label: 'Žluťoučký' }),
        placed('go', 'Button', 0, 48, 96, 48, { properties: { text: 'Další 🌈' } }),
      ],
    }))
    const text = view.getByText('Žluťoučký')
    expect(text.style.getPropertyValue('--widget-text-font')).toBe('var(--font-phone)')
    expect(view.getByText('Další 🌈').className).toContain('ellipsis')
  })

  it('applies a theme preset with the pack\'s portrait background', () => {
    const view = open()
    fireEvent.change(view.getByLabelText('Theme'), { target: { value: 'theme:07-aurora' } })
    expect(page().theme.background).toEqual({ kind: 'image', assetId: 'background:07-aurora:240x320' })
    const canvas = view.getByTestId('display-screen')
    expect(canvas.style.backgroundSize).toBe('cover')
    expect(canvas.style.backgroundColor).not.toBe('')
    const choices = within(view.getByLabelText('Background')).getAllByRole('option') as HTMLOptionElement[]
    expect(choices.slice(2).every((option) => option.value.endsWith(':240x320'))).toBe(true)
    expect(choices.length).toBeGreaterThan(2)
  })

  it('lets a label be cleared and retyped, spaces included', () => {
    const view = open()
    click(view, 'Place Level on the screen')
    const field = view.getByLabelText('Label') as HTMLInputElement
    act(() => { field.focus() })
    const type = (value: string) => {
      fireEvent.change(field, { target: { value } })
      expect(field.value).toBe(value)
    }
    type('')
    type('Warm w')
    type('Warm ')
    type('Warm glow')
    fireEvent.blur(field)
    expect(widget('level')!.label).toBe('Warm glow')
    expect(field.value).toBe('Warm glow')
    expect(field.maxLength).toBe(40)
  })

  it('pastes a panel\'s widgets as new controls in one undo step, with no wires', () => {
    const panel = {
      ...createDisplayDocument('panel', 240, 320),
      widgets: [placed('slider', 'Slider', 16, 16, 160, 48), placed('box', 'Container', 0, 160, 200, 120)],
    }
    useGraphStore.getState().loadGraph(
      [node('tft', 'TransportDisplay', { tftLayout: 'Custom design', displayId: 'panel' })], [], { displayDocuments: { panel } } as never)
    useUiStore.getState().openDisplayWorkspace('panel')
    const source = render(<DisplayEditor />)
    click(source, 'Select all')
    click(source, 'Copy')
    cleanup()

    const view = open()
    click(view, 'Paste')
    const controls = () => (useGraphStore.getState().nodes[0].data.properties.controls as WebRemoteControl[])
      .map((control) => control.id)
    expect(page().widgets.map(({ id }) => id)).toEqual(['level', 'on', 'slider', 'container'])
    expect(controls()).toEqual(['level', 'on', 'slider'])
    expect(wires()).toEqual(['remote:level'])
    undo()
    expect(page().widgets.map(({ id }) => id)).toEqual(['level', 'on'])
    expect(controls()).toEqual(['level', 'on'])
    expect(useGraphStore.temporal.getState().pastStates).toHaveLength(0)
  })

  it('shows a cleared default label again once the field is left', () => {
    const view = open([{ ...LEVEL, label: 'Slider 1' }])
    click(view, 'Place Slider 1 on the screen')
    const field = view.getByLabelText('Label') as HTMLInputElement
    act(() => { field.focus() })
    fireEvent.change(field, { target: { value: '' } })
    fireEvent.blur(field)
    expect(widget('level')!.label).toBe('Slider 1')
    expect(field.value).toBe('Slider 1')
    expect(view.getByRole('button', { name: /^Slider, Slider 1\. Position/ })).toBeTruthy()
  })

  it('shows why an add, paste or duplicate was refused until the next edit', () => {
    const many = Array.from({ length: 32 }, (_, index) => ({ ...ON, id: `t${index}`, label: `T${index}` }))
    const view = open(many, (document) => ({
      ...document,
      widgets: document.widgets.map((entry, index) => (index === 0
        ? { ...entry, bounds: { x: 0, y: 0, width: 96, height: 48 }, screenId: 'main' } : entry)),
    }))
    expect(shown(view)).toBeNull()
    click(view, 'Add Button widget')
    expect(shown(view)).toContain('32 controls')
    expect(view.getAllByRole('status').filter((status) => status.textContent?.includes('32 controls'))).toHaveLength(1)
    click(view, 'Add Container widget')
    expect(shown(view)).toBeNull()

    const first = view.getByRole('button', { name: /^Toggle, T0\. Position/ })
    fireEvent.click(first)
    fireEvent.keyDown(first, { key: 'd', ctrlKey: true })
    expect(shown(view)).toContain('32 controls')
    fireEvent.keyDown(first, { key: 'ArrowDown' })
    expect(shown(view)).toBeNull()
    fireEvent.keyDown(first, { key: 'c', ctrlKey: true })
    fireEvent.keyDown(first, { key: 'v', ctrlKey: true })
    expect(shown(view)).toContain('32 controls')
  })

  it('refuses a widget past 64', () => {
    const view = open([], (document) => ({
      ...document,
      widgets: Array.from({ length: 64 }, (_, index) => placed(`box${index}`, 'Container', 0, 0, 96, 48)),
    }))
    const full = page()
    click(view, 'Add Text widget')
    expect(page()).toBe(full)
    expect(announced(view)).toContain('all 64')
    expect(shown(view)).toContain('all 64')
  })

  it('names the screen whose widget stops Shorter page', () => {
    const view = open([], (document) => ({
      ...document,
      designSize: { width: 360, height: 704 },
      screens: [{ id: 'main', name: 'Main' }, { id: 'sound', name: 'Sound' }],
      widgets: [placed('low', 'Text', 0, 656, 96, 48, { screenId: 'sound' })],
    }))
    const before = page()
    click(view, 'Shorter page')
    expect(page()).toBe(before)
    expect(announced(view)).toContain('a widget on Sound')
    expect(shown(view)).toContain('a widget on Sound')
    fireEvent.click(view.getByRole('tab', { name: 'Sound' }))
    click(view, 'Shorter page')
    expect(shown(view)).not.toContain('Sound')
    click(view, 'Longer page')
    expect(shown(view)).toBeNull()
  })

  it('offers to delete only a wired control with its connection', () => {
    const view = open()
    expect(view.getByRole('button', { name: 'Delete Level and its connection' })).toBeTruthy()
    expect(view.getByRole('button', { name: 'Delete On' }).title).toBe('Delete this control')
  })

  it('cuts a wired control with its wire, and undo brings back both', async () => {
    const view = open()
    const confirm = vi.fn().mockResolvedValue(true)
    act(() => { useUiStore.setState({ requestConfirm: confirm }) })
    click(view, 'Place Level on the screen')
    flush()
    const level = view.getByRole('button', { name: /^Slider, Level\. Position/ })
    await act(async () => { fireEvent.keyDown(level, { key: 'x', ctrlKey: true }) })
    expect(confirm).toHaveBeenCalledWith(expect.objectContaining({ confirmLabel: 'Cut and disconnect' }))
    expect(widget('level')).toBeUndefined()
    expect(wires()).toEqual([])
    undo()
    expect(widget('level')!.bounds).toBeTruthy()
    expect(wires()).toEqual(['remote:level'])
  })

  /** Press the mouse as a browser does: the handlers first, then focus moves to what was pressed. */
  function press(target: HTMLElement, moveTo?: number) {
    fireEvent.pointerDown(target, { button: 0, pointerId: 1, clientX: 10, clientY: 10 })
    // A field the press already removed has no blur to give.
    act(() => {
      if (target.tagName === 'BUTTON') target.focus()
      else (document.activeElement as HTMLElement).blur()
    })
    if (moveTo !== undefined) fireEvent.pointerMove(target, { pointerId: 1, clientX: 10, clientY: moveTo })
    fireEvent.pointerUp(target, { button: 0, pointerId: 1, clientX: 10, clientY: moveTo ?? 10 })
    flush()
  }

  const onCanvas = (view: RenderResult, label: string) => (
    view.getByRole('button', { name: new RegExp(`^(Slider|Toggle), ${label}\\. Position`) }))
  const labelField = (view: RenderResult) => view.getByLabelText('Label') as HTMLInputElement

  /** Both controls placed, Level selected and its label field focused and emptied. */
  function clearLabel(label = 'Slider 1') {
    HTMLElement.prototype.setPointerCapture = () => {}
    const view = open([{ ...LEVEL, label }, ON])
    click(view, `Place ${label} on the screen`)
    flush()
    click(view, 'Place On on the screen')
    flush()
    press(onCanvas(view, label))
    act(() => { labelField(view).focus() })
    fireEvent.change(labelField(view), { target: { value: '' } })
    flush()
    expect(labelField(view).value).toBe('')
    return view
  }

  /** The canvas, the store and, once Level is selected again, the inspector all say this. */
  function expectLabel(view: RenderResult, label = 'Slider 1') {
    expect(widget('level')!.label).toBe(label)
    press(onCanvas(view, label))
    expect(labelField(view).value).toBe(label)
  }

  it('shows the stored label after pressing the same widget', () => {
    const view = clearLabel()
    const before = page()
    press(onCanvas(view, 'Slider 1'))
    expect(page()).toBe(before)
    expectLabel(view)
  })

  it('shows the stored label after pressing another widget', () => {
    const view = clearLabel()
    const before = page()
    press(onCanvas(view, 'On'))
    expect(page()).toBe(before)
    expectLabel(view)
  })

  it('does not write the blank label back when another widget is moved', () => {
    const view = clearLabel()
    const { y } = widget('on')!.bounds!
    press(onCanvas(view, 'On'), 200)
    expect(widget('on')!.bounds!.y).toBeGreaterThan(y)
    expectLabel(view)
  })

  it('shows the stored label after pressing the empty canvas', () => {
    const view = clearLabel()
    press(view.getByTestId('display-screen'))
    expectLabel(view)
  })

  it('shows the stored label after another screen is opened', () => {
    const view = clearLabel()
    const open = (name: string) => {
      const tab = view.getByRole('tab', { name })
      act(() => { tab.focus() })
      fireEvent.click(tab)
      flush()
    }
    click(view, 'Add screen')
    open('Main')
    press(onCanvas(view, 'Slider 1'))
    act(() => { labelField(view).focus() })
    fireEvent.change(labelField(view), { target: { value: '' } })
    open(page().screens![1].name)
    open('Main')
    expectLabel(view)
  })

  it('shows the label an undo brings back while the field is focused and blank', () => {
    const view = clearLabel('Warm')
    expect(widget('level')!.label).toBe('Slider 1')
    act(() => { useGraphStore.temporal.getState().undo() })
    flush()
    expect(labelField(view).value).toBe('Warm')
    expect(onCanvas(view, 'Warm')).toBeTruthy()
    expect(widget('level')!.label).toBe('Warm')
  })

  it('keeps a trailing space in the field only, and shows the stored label on leaving', () => {
    const view = clearLabel()
    fireEvent.change(labelField(view), { target: { value: 'Warm ' } })
    expect(labelField(view).value).toBe('Warm ')
    expect(onCanvas(view, 'Warm')).toBeTruthy()
    press(onCanvas(view, 'On'))
    expectLabel(view, 'Warm')
  })

  it('drops the shown refusal when another screen is opened', () => {
    const view = open([], (document) => ({
      ...document,
      designSize: { width: 360, height: 704 },
      screens: [{ id: 'main', name: 'Main' }, { id: 'sound', name: 'Sound' }],
      widgets: [placed('low', 'Text', 0, 656, 96, 48)],
    }))
    click(view, 'Shorter page')
    expect(shown(view)).toContain('widget')
    fireEvent.click(view.getByRole('tab', { name: 'Sound' }))
    expect(shown(view)).toBeNull()
  })

  it('leaves the page and undo history alone when a paste is refused', () => {
    const many = Array.from({ length: 32 }, (_, index) => ({ ...ON, id: `t${index}`, label: `T${index}` }))
    const view = open(many, (document) => ({
      ...document,
      widgets: document.widgets.map((entry, index) => (index === 0
        ? { ...entry, bounds: { x: 0, y: 0, width: 96, height: 48 }, screenId: 'main' } : entry)),
    }))
    fireEvent.click(view.getByRole('button', { name: /^Toggle, T0\. Position/ }))
    click(view, 'Copy')
    const full = page()
    const node = useGraphStore.getState().nodes[0]
    click(view, 'Paste')
    flush()
    expect(shown(view)).toContain('32 controls')
    expect(page()).toBe(full)
    expect(useGraphStore.getState().nodes[0]).toBe(node)
    expect(useGraphStore.temporal.getState().pastStates).toHaveLength(0)
  })
})
