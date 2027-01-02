import { displayWidgetTargetRangeRepair } from '../../displays/displayControlRangeRepair'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  controlDestinationLabel,
  displayControlEdges,
  displayControlInertReason,
  displayControlInitialValues,
  displayControlWires,
  displayControlIsUnconfigured,
  displayWidgetWires,
  placeTouchControlIn,
  touchControlDriver,
  touchControlPlan,
  touchControlWireInert,
  writeTouchControlValue,
} from '../wireFirstControls'
import { useDisplayRuntimeStore } from '../../displays/displayRuntimeStore'
import {
  connectTouchControl,
  placeTouchControl,
  ROOT_GRAPH_ID,
  useGraphStore,
  type StudioNode,
} from '../../graphStore'
import { createDisplayDocument } from '../../displays/displayEditor'
import { controllableInputsFor, exposableInputsFor, normalizeExposedInputs } from '../../propertyInputs'
import { NODE_LIBRARY } from '../../nodeLibrary'
import { placedWidgets } from '../../displays/displayDocument'
import { TOUCH_CONTROL_ADD_HANDLE, displayControlOutput } from '../../displays/displayRegistry'
import { useUiStore } from '../../uiStore'
import { inertControlIssues } from '../../../utils/showControlValidation'

/*
 * Creating a touch control by wiring it. The property being dropped on is the
 * only thing that knows the control's type, range, step and label, so this is
 * where that derivation and the single-undo-step minting are held.
 *
 * See docs/design/touch-controls.md#wire-first-controls.
 */

function node(id: string, nodeType: string, properties: Record<string, unknown> = {}): StudioNode {
  const definition = NODE_LIBRARY.find((entry) => entry.type === nodeType)!
  return {
    id,
    type: 'studioNode',
    position: { x: 0, y: 0 },
    data: {
      label: definition.label,
      nodeType,
      category: definition.category,
      properties: { ...definition.defaultProperties, ...properties },
      inputs: definition.inputs,
      outputs: definition.outputs,
    },
  } as unknown as StudioNode
}

describe('touchControlPlan', () => {
  it('reads a slider straight off the property it will drive', () => {
    // Geometry Field's density is 2..40 step 1. A control created for it should
    // arrive with that range rather than the widget default of 0..1.
    const plan = touchControlPlan('GeometryField', 'density', { formulaType: 'goldenTiling' })
    expect(plan.ok).toBe(true)
    if (!plan.ok) return
    expect(plan.spec.type).toBe('Slider')
    expect(plan.spec.label).toBe('Density')
    expect(plan.spec.properties).toMatchObject({ min: 2, max: 40, step: 1 })
  })

  it('gives a boolean property a Toggle and an action a Button', () => {
    const toggle = touchControlPlan('MatrixOutput', 'enabled', {})
    expect(toggle.ok && toggle.spec.type).toBe('Toggle')

    // An action is a press, not a value to hold; a latch would keep reporting
    // "pressed" after the finger left.
    const action = touchControlPlan('PatternMaster', 'playPause', {})
    expect(action.ok && action.spec.type).toBe('Button')
  })

  it('gives a Player Controls level a Slider that starts at full, not a Button', () => {
    // Volume and Brightness arrive among the node's actions, but they hold a
    // value. No property stands behind them, so the start comes from the
    // control: at 0 the wire would mute the song or darken the LEDs.
    for (const [port, label] of [['volume', 'Volume'], ['brightness', 'Brightness']]) {
      const plan = touchControlPlan('ControlMap', port, {})
      expect(plan.ok && plan.spec).toMatchObject({
        type: 'Slider', label, properties: { min: 0, max: 1, step: 0.01, initial: 1 },
      })
    }
    const press = touchControlPlan('ControlMap', 'volumeUp', {})
    expect(press.ok && press.spec.type).toBe('Button')
  })

  it('refuses Pattern Selection, which counts an encoder rather than holding a level', () => {
    const plan = touchControlPlan('ControlMap', 'patternSelect', {})
    expect(plan.ok).toBe(false)
    if (plan.ok) return
    expect(plan.refusal.message).toMatch(/Previous Pattern and Next Pattern/)
  })

  it('refuses a second control rather than inventing a precedence', () => {
    const plan = touchControlPlan('GeometryField', 'density', { formulaType: 'goldenTiling' }, true)
    expect(plan.ok).toBe(false)
    if (plan.ok) return
    expect(plan.refusal.code).toBe('already-driven')
    expect(plan.refusal.message).toMatch(/already has a control/)
  })

  it('refuses a property the node is currently ignoring', () => {
    // density belongs to golden tiling. Creating a control that does nothing
    // from the moment it exists is worse than a sentence saying why.
    const plan = touchControlPlan('GeometryField', 'density', { formulaType: 'fibonacciSpiral' })
    expect(plan.ok).toBe(false)
    if (plan.ok) return
    expect(plan.refusal.code).toBe('disabled')
  })

  it('refuses an input that is not controllable at all', () => {
    const plan = touchControlPlan('GeometryField', 'field', {})
    expect(plan.ok).toBe(false)
    if (plan.ok) return
    expect(plan.refusal.code).toBe('not-a-property-input')
  })
})

/*
 * The gate is "is there a property behind this port", not "is this port one
 * the inspector hides until asked". Those are different questions, and asking
 * the second refused a control on the majority of the ports worth one — every
 * always-drawn property port in the library — with a message saying they were
 * not controllable properties.
 */
describe('which inputs can take a wired control', () => {
  it('offers a control on a property port drawn by default, not only a hidden one', () => {
    // Field -> Frame draws Brightness by default; a control on it was once
    // refused because nothing had to be exposed first.
    expect(normalizeExposedInputs('FieldToFrame', undefined)).toContain('brightness')
    expect(controllableInputsFor('FieldToFrame').some((port) => port.id === 'brightness')).toBe(true)

    const plan = touchControlPlan('FieldToFrame', 'brightness', { brightness: 1 })
    expect(plan.ok).toBe(true)
    if (!plan.ok) return
    expect(plan.spec).toMatchObject({ type: 'Slider', label: 'Brightness' })
  })

  it('offers a control on every Formula Points knob, with the range it declares', () => {
    // The node the gate fix could not help: it declared no ports for these at
    // all, so there was nowhere for a wire to land until the evaluator and
    // the generator were taught to read them.
    for (const [port, label] of [
      ['speed', 'Speed'], ['dotSize', 'Dot Size'], ['count', 'Count'],
      ['trail', 'Trail'], ['freqA', 'Freq A'], ['freqB', 'Freq B'],
      ['petals', 'Petals'], ['chaos', 'Chaos'],
    ] as const) {
      const properties = { formulaType: 'phyllotaxis', preset: 'classic' }
      const plan = touchControlPlan('FormulaPoints', port, properties)
      // Variant-gated knobs are refused with a reason rather than silently
      // minting a control that could do nothing — the stance the plan already
      // takes, and the reason those knobs are inert by construction.
      if (!plan.ok) {
        expect(plan.refusal.code).toBe('disabled')
        continue
      }
      expect(plan.spec.type).toBe('Slider')
      expect(plan.spec.label).toBe(label)
    }

    // The two selects stay properties: the generator bakes one variant's
    // block and one preset's constants, so neither has anything to drive.
    for (const port of ['formulaType', 'preset']) {
      expect(touchControlPlan('FormulaPoints', port, {}).ok).toBe(false)
    }
  })

  it('mints a momentary Button on each Step Value event input', () => {
    // Increase, Decrease and Reset have no property behind them; declaring
    // them as action inputs is what lets a Touch control land on them.
    for (const port of ['increase', 'decrease', 'reset']) {
      expect(controllableInputsFor('StepValue').find((entry) => entry.id === port)?.kind).toBe('action')
      const plan = touchControlPlan('StepValue', port, {})
      expect(plan.ok, port).toBe(true)
      if (!plan.ok) continue
      expect(plan.spec.type).toBe('Button')
    }
    // Still drawn by default, as before they were declared.
    expect(normalizeExposedInputs('StepValue', undefined)).toEqual(['increase', 'decrease', 'reset'])
  })

  it('still refuses a port with no value of its own behind it', () => {
    // A frame arrives from another node; there is no property to set.
    const plan = touchControlPlan('FieldToFrame', 'field', {})
    expect(plan.ok).toBe(false)
    if (plan.ok) return
    expect(plan.refusal.code).toBe('not-a-property-input')
  })

  /*
   * The two lists must stay different. Widening the exposable one instead
   * would give every always-drawn port a property row as well as the port row
   * it already has — the duplicate-socket trap its three derived readers (the
   * inspector, the accessible input count, the node-card generator) exist to
   * avoid.
   */
  it('keeps the exposable list narrower than the controllable one', () => {
    let widened = 0
    for (const definition of NODE_LIBRARY) {
      const exposable = exposableInputsFor(definition.type)
      const controllable = controllableInputsFor(definition.type)
      for (const port of exposable) {
        expect(controllable.some((entry) => entry.id === port.id)).toBe(true)
      }
      widened += controllable.length - exposable.length
      // Everything the widening adds is a declared input backed by a property
      // of the same name — the evidence a wire-then-property read needs — or a
      // colour port backed by three numeric channel properties.
      for (const port of controllable) {
        if (exposable.some((entry) => entry.id === port.id)) continue
        expect(definition.inputs.some((input) => input.id === port.id)).toBe(true)
        if (port.channels) {
          expect(port.dataType).toBe('color')
          for (const key of port.channels) expect(typeof definition.defaultProperties?.[key]).toBe('number')
        } else {
          expect(definition.defaultProperties?.[port.propertyKey!]).toBeDefined()
        }
      }
    }
    expect(widened).toBeGreaterThan(0)
  })
})

/*
 * A colour input takes a Colour Picker that starts at the colour already
 * there, whether one `#rrggbb` property backs it or three channel properties.
 */
describe('colour inputs take a Colour Picker', () => {
  const close = (a: { r: number; g: number; b: number }, b: { r: number; g: number; b: number }) => {
    for (const channel of ['r', 'g', 'b'] as const) expect(Math.abs(a[channel] - b[channel])).toBeLessThanOrEqual(3)
  }

  it('reaches a colour port through its r, g and b properties', () => {
    const port = controllableInputsFor('SolidColor').find((entry) => entry.id === 'color')
    expect(port).toMatchObject({ kind: 'property', dataType: 'color', channels: ['r', 'g', 'b'] })
    expect(port?.propertyKey).toBeUndefined()
    // The A and B colours of a two-colour node.
    expect(controllableInputsFor('GradientSampler').find((entry) => entry.id === 'colorA')?.channels).toEqual(['rA', 'gA', 'bA'])
    expect(controllableInputsFor('GradientSampler').find((entry) => entry.id === 'colorB')?.channels).toEqual(['rB', 'gB', 'bB'])
    // A palette's stops are not channels behind its colour ports.
    expect(controllableInputsFor('CustomPalette').some((entry) => entry.dataType === 'color')).toBe(false)
  })

  it('starts the picker at a channel-held colour', () => {
    const plan = touchControlPlan('SolidColor', 'color', { r: 255, g: 220, b: 90 })
    expect(plan.ok).toBe(true)
    if (!plan.ok) return
    expect(plan.spec).toMatchObject({ type: 'Colour Picker', label: 'Color' })
    expect(plan.spec.properties).toEqual({ initial: 47, saturation: 0.65, brightness: 1 })
    close(displayControlOutput({ type: 'Colour Picker', properties: plan.spec.properties }, 47) as never, { r: 255, g: 220, b: 90 })
  })

  it('starts the picker at a hex-held colour', () => {
    const shape = NODE_LIBRARY.find((entry) => entry.type === 'Shape')!
    const plan = touchControlPlan('Shape', 'fill', { ...shape.defaultProperties, shape: 'ellipse', fill: '#ff3080' })
    expect(plan.ok && plan.spec.type).toBe('Colour Picker')
    if (!plan.ok) return
    expect(plan.spec.label).toBe('Fill')
    const { initial } = plan.spec.properties as { initial: number }
    close(displayControlOutput({ type: 'Colour Picker', properties: plan.spec.properties }, initial) as never, { r: 255, g: 48, b: 128 })
  })

  it('refuses a colour the node is not using', () => {
    // Player Particles ignores its fixed colour while Random Color is on.
    const definition = NODE_LIBRARY.find((entry) => entry.type === 'PlayerParticles')!
    const plan = touchControlPlan('PlayerParticles', 'color', { ...definition.defaultProperties, randomColor: true })
    expect(plan.ok).toBe(false)
    if (plan.ok) return
    expect(plan.refusal.code).toBe('disabled')
  })

  it('moves a picker to the hue of a colour picked in the inspector', () => {
    writeTouchControlValue('screen', 'colour-picker', '#00ffff')
    expect(useDisplayRuntimeStore.getState().readDisplayWidget('screen', 'colour-picker')?.touchValue).toBe(180)
    writeTouchControlValue('screen', 'colour-picker', { r: 0, g: 0, b: 255 })
    expect(useDisplayRuntimeStore.getState().readDisplayWidget('screen', 'colour-picker')?.touchValue).toBe(240)
    // Text that is not a colour has no control state to stand for.
    writeTouchControlValue('screen', 'colour-picker', 'sin(t)')
    expect(useDisplayRuntimeStore.getState().readDisplayWidget('screen', 'colour-picker')?.touchValue).toBe(240)
    useDisplayRuntimeStore.getState().resetDisplayRuntime()
  })

  it('counts a picker as untouched only with no start hue and the default tone', () => {
    const fresh = { id: 'colour-picker', type: 'Colour Picker', label: 'Colour Picker', properties: { saturation: 1, brightness: 1 } }
    expect(displayControlIsUnconfigured(fresh as never)).toBe(true)
    expect(displayControlIsUnconfigured({ ...fresh, properties: { ...fresh.properties, initial: 0 } } as never)).toBe(false)
    expect(displayControlIsUnconfigured({ ...fresh, properties: { ...fresh.properties, brightness: 0.5 } } as never)).toBe(false)
  })

  it('takes the target colour when an untouched picker is placed', () => {
    const panel = node('panel', 'TransportDisplay', { displayId: 'screen' })
    const touch = node('touch', 'TouchInput', { panelId: 'panel' })
    const fill = node('fill', 'SolidColor', { r: 0, g: 0, b: 255 })
    const edges = [{ id: 'w', source: 'touch', sourceHandle: 'widget:colour-picker:out', target: 'fill', targetHandle: 'color' }] as never
    const document = {
      ...createDisplayDocument('screen', 240, 320),
      widgets: [{ id: 'colour-picker', type: 'Colour Picker', label: 'Colour Picker', properties: { saturation: 1, brightness: 1 } }],
    } as never
    const placed = placeTouchControlIn(document, 'screen', 'colour-picker', [panel, touch, fill], edges)
    expect(placed.widgets[0]).toMatchObject({ label: 'Color', properties: { initial: 240, saturation: 1, brightness: 1 } })
    expect(placed.widgets[0].bounds).toBeDefined()
  })
})

describe('connectTouchControl', () => {
  afterEach(() => {
    vi.useRealTimers()
    useDisplayRuntimeStore.getState().resetDisplayRuntime()
  })

  beforeEach(() => {
    // Fake timers from the start: the history push is debounced 400 ms, so the
    // setup's own push has to land and be cleared before the test's write, or
    // undo steps back past the fixture instead of past the action.
    vi.useFakeTimers()
    const panel = node('panel', 'TransportDisplay', { displayId: 'screen' })
    const touch = node('touch', 'TouchInput', { panelId: 'panel' })
    const formula = node('ff', 'GeometryField', { formulaType: 'goldenTiling' })
    useGraphStore.setState({
      activeGraphId: ROOT_GRAPH_ID,
      graphs: { [ROOT_GRAPH_ID]: { id: ROOT_GRAPH_ID, name: 'Main' } },
      graphData: {},
    } as never)
    // Through loadGraph rather than a bare setState: the Touch node's ports are
    // derived from the document, and that derivation runs in the store's own
    // writes rather than on read.
    useGraphStore.getState().loadGraph([panel, touch, formula], [], {
      nodes: [panel, touch, formula],
      edges: [],
      displayDocuments: { screen: createDisplayDocument('screen', 240, 320) },
    } as never)
    vi.advanceTimersByTime(400)
    useGraphStore.temporal.getState().clear()
  })

  const touchNode = () => useGraphStore.getState().nodes.find((entry) => entry.id === 'touch')!
  const document = () => useGraphStore.getState().displayDocuments.screen

  it('mints a Colour Picker on a colour port, starting at the colour there', () => {
    useGraphStore.setState((s) => ({ nodes: [...s.nodes, node('fill', 'SolidColor', { r: 0, g: 255, b: 0 })] }))
    const plan = connectTouchControl('touch', 'fill', 'color')
    expect(plan.ok).toBe(true)
    const widget = document().widgets.at(-1)!
    expect(widget).toMatchObject({ type: 'Colour Picker', label: 'Color', properties: { initial: 120, saturation: 1, brightness: 1 } })
    expect(useGraphStore.getState().edges.at(-1)).toMatchObject({
      sourceHandle: `widget:${widget.id}:out`, target: 'fill', targetHandle: 'color',
    })
    const output = (touchNode().data.outputs as { id: string; dataType?: string }[])
      .find((port) => port.id === `widget:${widget.id}:out`)
    expect(output?.dataType).toBe('color')
  })

  it('mints a connected widget with no bounds and wires it in one step', () => {
    const plan = connectTouchControl('touch', 'ff', 'density')
    expect(plan.ok).toBe(true)

    const widget = document().widgets.at(-1)!
    expect(widget.type).toBe('Slider')
    expect(widget.properties).toMatchObject({ min: 2, max: 40, step: 1 })
    // Connected, not placed: it waits in the designer's Connected group.
    expect(widget.bounds).toBeUndefined()
    expect(placedWidgets(document())).toEqual([])

    // The edge is real from the first moment, and the Touch node has grown the
    // output it names — both in the same write.
    const edge = useGraphStore.getState().edges.at(-1)!
    expect(edge.sourceHandle).toBe(`widget:${widget.id}:out`)
    expect(edge.target).toBe('ff')
    expect(edge.targetHandle).toBe('density')
    expect((touchNode().data.outputs as { id: string }[]).map((port) => port.id))
      .toContain(`widget:${widget.id}:out`)

    // And the socket it lands on is drawn, not left as a field with a hidden
    // wire into it.
    const target = useGraphStore.getState().nodes.find((entry) => entry.id === 'ff')!
    expect(target.data.exposedInputs).toContain('density')

    // Wiring must not jump the effect to the slider's min. The widget starts
    // at the value density already had (library default 12).
    expect(useDisplayRuntimeStore.getState().sampleDisplayWidgetOutput(
      'screen', widget.id, 1,
    )).toBe(12)
  })

  it('rests a wired log control on its step, as a build does, without counting a touch', () => {
    useGraphStore.setState((s) => ({ nodes: [...s.nodes, node('ct', 'ColorTrails', { trailLength: 14.44 })] }))
    expect(connectTouchControl('touch', 'ct', 'trailLength').ok).toBe(true)
    const widget = document().widgets.at(-1)!
    const runtime = useDisplayRuntimeStore.getState()
    expect(runtime.sampleDisplayWidgetOutput('screen', widget.id, 1)).toBe(14.4)
    // A rest, not a touch: the property still decides where it sits, and a
    // level on the Controls wire has not been moved.
    expect(runtime.readDisplayWidget('screen', widget.id)).toMatchObject({ restValue: 14.4, touchCount: 0 })
    expect(runtime.readDisplayWidget('screen', widget.id)?.touchValue).toBeUndefined()
  })

  it('names the screen widget a Touch output is', () => {
    connectTouchControl('touch', 'ff', 'density')
    const edge = useGraphStore.getState().edges.at(-1)!
    const driver = touchControlDriver(
      { srcId: edge.source, srcPort: edge.sourceHandle ?? '' },
      useGraphStore.getState().nodes,
    )
    const widget = document().widgets.at(-1)!
    expect(driver).toEqual({ displayId: 'screen', widgetId: widget.id })
  })

  it('names the panel when two glasses show the design', () => {
    const panel = node('panel', 'TransportDisplay', { displayId: 'screen', tftLayout: 'Custom design' })
    const other = node('other', 'TransportDisplay', { displayId: 'screen', tftLayout: 'Custom design' })
    const touch = node('touch', 'TouchInput', { panelId: 'panel' })
    expect(touchControlDriver(
      { srcId: 'touch', srcPort: 'widget:slider:out' },
      [panel, other, touch],
    )).toEqual({ displayId: 'panel', widgetId: 'slider' })
  })

  it('takes one undo to remove, wire and widget together', () => {
    // The push is debounced 400 ms after the last write in a burst, which is
    // what makes the widget and its wire one entry rather than two.
    connectTouchControl('touch', 'ff', 'density')
    expect(document().widgets).toHaveLength(1)
    vi.advanceTimersByTime(400)

    useGraphStore.temporal.getState().undo()

    expect(useGraphStore.getState().edges).toHaveLength(0)
    expect(document().widgets).toHaveLength(0)
  })

  /*
   * Touch values outlive the designer on purpose, so nothing else clears
   * them, and a widget id is a deterministic stem the next widget of that
   * type is handed as soon as the last one frees it. A reading must therefore
   * belong to a widget that exists — otherwise deleting a control you had
   * dragged to one end and adding a fresh one hands the new control the old
   * one's value, with nothing on screen to explain it.
   */
  it('does not hand a new widget the reading of the deleted one whose id it reuses', () => {
    connectTouchControl('touch', 'ff', 'density')
    const first = document().widgets.at(-1)!
    const runtime = useDisplayRuntimeStore.getState()
    runtime.touchDisplayWidget('screen', first.id, 9)
    runtime.releaseDisplayWidget('screen', first.id)
    expect(runtime.readDisplayWidget('screen', first.id)?.touchValue).toBe(9)

    useGraphStore.getState().setDisplayDocument({
      ...document(),
      widgets: document().widgets.filter((widget) => widget.id !== first.id),
    })
    expect(runtime.readDisplayWidget('screen', first.id)).toBeUndefined()

    // The stem is free again, so the replacement is handed the same id.
    connectTouchControl('touch', 'ff', 'density')
    const second = document().widgets.at(-1)!
    expect(second.id).toBe(first.id)
    expect(runtime.sampleDisplayWidgetOutput('screen', second.id, 5)).toBe(12)
  })

  /* Undo and a workspace load never call setDisplayDocument — they replace
   * the registry wholesale — so the reconciliation hangs off the registry's
   * own identity rather than off that one writer. */
  it('clears a widget that undo removed, and a whole display that a load dropped', () => {
    connectTouchControl('touch', 'ff', 'density')
    const widget = document().widgets.at(-1)!
    vi.advanceTimersByTime(400)
    const runtime = useDisplayRuntimeStore.getState()
    runtime.touchDisplayWidget('screen', widget.id, 7)
    runtime.releaseDisplayWidget('screen', widget.id)

    useGraphStore.temporal.getState().undo()
    expect(document().widgets).toHaveLength(0)
    expect(runtime.readDisplayWidget('screen', widget.id)).toBeUndefined()

    runtime.touchDisplayWidget('screen', widget.id, 7)
    useGraphStore.getState().loadGraph([], [])
    expect(runtime.readDisplayWidget('screen', widget.id)).toBeUndefined()
  })

  /*
   * Ctrl-drop places the control immediately, which the design note first
   * rejected as auto-placement. What makes it safe is the second gate: the
   * live touch overlay has to be showing this very panel, so "which screen?"
   * is answered by what is on screen rather than guessed, and the layout the
   * placement produces is visible the instant it lands. Each half of the gate
   * is asserted on its own, because either one alone would put a widget on
   * glass nobody is looking at.
   */
  describe('placing on the visible screen', () => {
    afterEach(() => {
      useUiStore.getState().closeLiveTouchScreen()
    })

    it('places the control when the modifier is held and this screen is the one being watched', () => {
      useUiStore.getState().openLiveTouchScreen('screen')
      const plan = connectTouchControl('touch', 'ff', 'density', { placeOnVisibleScreen: true })

      expect(plan.ok).toBe(true)
      if (!plan.ok) return
      expect(plan.placed).toBe(true)
      const widget = document().widgets.at(-1)!
      expect(widget.bounds).toBeDefined()
      expect(placedWidgets(document())).toHaveLength(1)
      // Placement does not cost it the range it was born with.
      expect(widget.properties).toMatchObject({ min: 2, max: 40, step: 1 })
    })

    it('leaves it in the Connected group when no modifier was held', () => {
      useUiStore.getState().openLiveTouchScreen('screen')
      const plan = connectTouchControl('touch', 'ff', 'density')

      expect(plan.ok).toBe(true)
      if (!plan.ok) return
      expect(plan.placed).toBe(false)
      expect(document().widgets.at(-1)!.bounds).toBeUndefined()
    })

    it('will not place on another panel\'s glass', () => {
      // The overlay is showing a different screen, so this drop has no visible
      // destination of its own and falls back to waiting.
      useUiStore.getState().openLiveTouchScreen('other-screen')
      const plan = connectTouchControl('touch', 'ff', 'density', { placeOnVisibleScreen: true })

      expect(plan.ok).toBe(true)
      if (!plan.ok) return
      expect(plan.placed).toBe(false)
      expect(document().widgets.at(-1)!.bounds).toBeUndefined()
    })

    it('will not place on an overlay that is open but not on screen', () => {
      // `liveTouchScreenDisplayId` survives a tab switch on purpose, so "one
      // is open" and "one is on screen" are different questions and this gate
      // has to ask the second.
      useUiStore.getState().openLiveTouchScreen('screen')
      useUiStore.getState().setWorkspaceMode('hardware')
      const plan = connectTouchControl('touch', 'ff', 'density', { placeOnVisibleScreen: true })

      expect(plan.ok).toBe(true)
      if (!plan.ok) return
      expect(plan.placed).toBe(false)
      expect(document().widgets.at(-1)!.bounds).toBeUndefined()
      useUiStore.getState().setWorkspaceMode('graph')
    })

    it('still takes one undo to remove, bounds and wire together', () => {
      useUiStore.getState().openLiveTouchScreen('screen')
      connectTouchControl('touch', 'ff', 'density', { placeOnVisibleScreen: true })
      expect(placedWidgets(document())).toHaveLength(1)
      vi.advanceTimersByTime(400)

      useGraphStore.temporal.getState().undo()

      expect(useGraphStore.getState().edges).toHaveLength(0)
      expect(document().widgets).toHaveLength(0)
    })
  })

  it('refuses the second control on one property and changes nothing', () => {
    expect(connectTouchControl('touch', 'ff', 'density').ok).toBe(true)
    const before = useGraphStore.getState()
    const widgets = before.displayDocuments.screen.widgets.length
    const edges = before.edges.length

    const second = connectTouchControl('touch', 'ff', 'density')
    expect(second.ok).toBe(false)
    if (second.ok) return
    expect(second.refusal.code).toBe('already-driven')
    expect(document().widgets).toHaveLength(widgets)
    expect(useGraphStore.getState().edges).toHaveLength(edges)
  })

  it('says what the drop will make before the noodle lands', () => {
    // The hint the canvas shows while dragging reads from the same plan the
    // drop performs, so the reason a row refuses is visible in the air rather
    // than only in a status line afterwards.
    const offered = touchControlPlan('GeometryField', 'density', { formulaType: 'goldenTiling' })
    expect(offered.ok && offered.spec.type).toBe('Slider')

    connectTouchControl('touch', 'ff', 'density')
    const target = useGraphStore.getState().nodes.find((entry) => entry.id === 'ff')!
    const driven = useGraphStore.getState().edges
      .some((edge) => edge.target === 'ff' && edge.targetHandle === 'density')
    const second = touchControlPlan(
      target.data.nodeType, 'density', target.data.properties as Record<string, unknown>, driven)
    expect(second.ok).toBe(false)
  })

  /*
   * The repair Graph Health names, performed from outside the designer. It is
   * the same act the Connected group's button performs, so the two cannot
   * place differently.
   */
  it('places a connected control from outside the designer, once', () => {
    connectTouchControl('touch', 'ff', 'density')
    const widgetId = document().widgets.at(-1)!.id

    const placed = placeTouchControl('screen', widgetId)
    expect(placed?.bounds).toMatchObject({ x: 0, y: 0 })
    expect(document().widgets.at(-1)!.bounds).toBeDefined()

    // A diagnostic can be read after the thing it names has been dealt with,
    // so a second press says it found nothing rather than moving the widget.
    expect(placeTouchControl('screen', widgetId)).toBeNull()
    expect(placeTouchControl('screen', 'nobody')).toBeNull()
    expect(placeTouchControl('no-such-screen', widgetId)).toBeNull()
  })

  it('offers the trailing socket only while there is a screen design to add to', () => {
    const outputs = () => (touchNode().data.outputs as { id: string }[]).map((port) => port.id)
    expect(outputs()).toContain(TOUCH_CONTROL_ADD_HANDLE)

    // A panel drawing a fixed layout has no design to put a widget on, so the
    // invitation is absent rather than refusing after the gesture.
    useGraphStore.getState().loadGraph(
      [node('panel', 'TransportDisplay', { displayId: '' }), node('touch', 'TouchInput', { panelId: 'panel' })],
      [],
    )
    expect(outputs()).not.toContain(TOUCH_CONTROL_ADD_HANDLE)
  })
})

/*
 * What a control drives, which the designer's Connected group captions each
 * entry with and the range repair resolves its target through. One walk, so
 * the two cannot disagree about which wire a widget is on.
 */
describe('displayControlEdges', () => {
  const panel = node('panel', 'TransportDisplay', { displayId: 'screen' })
  const touch = node('touch', 'TouchInput', { panelId: 'panel' })
  const juggle = node('juggle', 'Juggle', { count: 4 })
  const nodes = [panel, touch, juggle]
  const edge = (id: string, sourceHandle: string, targetHandle: string) => ({
    id, source: 'touch', sourceHandle, target: 'juggle', targetHandle,
  })

  it('keys the wire on the widget the port names, and says where it lands', () => {
    const found = displayControlEdges('screen', nodes, [edge('a', 'widget:slider:out', 'count')] as never)
    expect(found.get('slider')?.id).toBe('a')
    // The readable property label, not the key, and the node's derived title
    // rather than its unpersisted `data.label`.
    expect(controlDestinationLabel(found.get('slider')!, nodes)).toBe('Juggle · Count')
  })

  it('ignores a port that is not a control output', () => {
    const found = displayControlEdges('screen', nodes, [
      edge('reading', 'widget:meter:value', 'count'),
      edge('control', 'widget:slider:out', 'count'),
    ] as never)
    expect([...found.keys()]).toEqual(['slider'])
  })

  it('answers nothing for a widget driving two things rather than picking one', () => {
    // "What does this control?" has no single answer then, and a caption that
    // named one of them would be arbitrary.
    const found = displayControlEdges('screen', nodes, [
      edge('a', 'widget:slider:out', 'count'),
      edge('b', 'widget:slider:out', 'speed'),
    ] as never)
    expect(found.has('slider')).toBe(false)
  })

  it('does not report a control driving two inputs as setting nothing', () => {
    const document = createDisplayDocument('screen', 320, 240)
    document.widgets = [{
      id: 'slider', type: 'Slider', label: 'Both', properties: {},
      bounds: { x: 0, y: 0, width: 200, height: 48 },
    }]
    const custom = node('panel', 'TransportDisplay', { tftLayout: 'Custom design', displayId: 'screen' })
    const wires = [
      edge('a', 'widget:slider:out', 'count'),
      edge('b', 'widget:slider:out', 'speed'),
    ] as never
    expect(inertControlIssues([custom, touch, juggle], wires, { screen: document })).toEqual([])
    expect(inertControlIssues([custom, touch, juggle], [], { screen: document })).toHaveLength(1)
  })

  it('counts a Button that changes the screen as live without a wire', () => {
    const custom = node('panel', 'TransportDisplay', { displayId: 'screen', tftLayout: 'Custom design' })
    const screens = [{ id: 'one', name: 'One' }, { id: 'two', name: 'Two' }]
    const issues = (goTo?: string) => inertControlIssues([custom, touch], [], {
      screen: {
        id: 'screen',
        screens,
        widgets: [{
          id: 'tab', type: 'Button', label: 'Two', screenId: 'one',
          bounds: { x: 0, y: 0, width: 80, height: 40 }, properties: goTo ? { goTo } : {},
        }],
      },
    } as never)
    expect(issues('two')).toEqual([])
    // One naming its own screen goes nowhere, so it still does nothing.
    expect(issues('one')).toHaveLength(1)
    expect(issues()).toHaveLength(1)
  })

  it('starts a control driving two inputs at the first wire that has a value', () => {
    const driven = node('juggle', 'Juggle', { count: 4, speed: 2 })
    const two = [panel, touch, driven]
    const count = edge('a', 'widget:slider:out', 'count')
    const speed = edge('b', 'widget:slider:out', 'speed')
    const start = (wires: unknown[]) => displayControlInitialValues('screen', two, wires as never, 'panel')

    expect(start([count, speed])).toEqual({ slider: 4 })
    expect(start([speed, count])).toEqual({ slider: 2 })
    // A wire with nothing to read is passed over.
    expect(start([edge('c', 'widget:slider:out', 'unknown'), speed])).toEqual({ slider: 2 })
  })

  it('answers from every panel naming the design when no panel is named', () => {
    const second = node('panel-2', 'TransportDisplay', { displayId: 'screen' })
    const secondTouch = node('touch-2', 'TouchInput', { panelId: 'panel-2' })
    const wires = [
      edge('a', 'widget:slider:out', 'count'),
      { id: 'b', source: 'touch-2', sourceHandle: 'widget:dial:out', target: 'juggle', targetHandle: 'speed' },
      { id: 'c', source: 'touch-2', sourceHandle: 'widget:slider:out', target: 'juggle', targetHandle: 'count' },
    ] as never
    const found = displayControlEdges('screen', [...nodes, second, secondTouch], wires)
    expect([...found.keys()].sort()).toEqual(['dial', 'slider'])
  })

  it('answers nothing without the design on a panel with one Touch node', () => {
    const wires = [edge('a', 'widget:slider:out', 'count')] as never
    expect(displayControlEdges('elsewhere', nodes, wires).size).toBe(0)
    expect(displayControlEdges('screen', [panel, juggle], wires).size).toBe(0)
  })

  it('answers for the named glass when two panels name the design', () => {
    const second = node('panel-2', 'TransportDisplay', { displayId: 'screen' })
    const secondTouch = node('touch-2', 'TouchInput', { panelId: 'panel-2' })
    const wires = [
      edge('a', 'widget:slider:out', 'count'),
      { id: 'b', source: 'touch-2', sourceHandle: 'widget:slider:out', target: 'juggle', targetHandle: 'speed' },
    ] as never
    const both = [...nodes, second, secondTouch]
    expect(displayControlEdges('screen', both, wires).size).toBe(0)
    expect(displayControlEdges('screen', both, wires, 'panel').get('slider')?.id).toBe('a')
    expect(displayControlEdges('screen', both, wires, 'panel-2').get('slider')?.id).toBe('b')
  })
})

/*
 * One inert predicate, three causes. They are read in two places that have to
 * agree — the wire on the graph canvas and the widget in the designer — and
 * they are the same statement either way: this control exists and nothing is
 * reaching the pixels or the firmware through it.
 */
describe('displayControlInertReason', () => {
  const slider = (bounds?: { x: number; y: number; width: number; height: number }) => ({
    id: 'slider', type: 'Slider' as const, label: 'Density',
    ...(bounds ? { bounds } : {}),
    properties: { min: 2, max: 40, step: 1, orientation: 'horizontal' },
  })
  const placed = { x: 0, y: 0, width: 96, height: 48 }
  const formula = (formulaType: string) => node('ff', 'GeometryField', { formulaType })
  const wire = { target: 'ff', targetHandle: 'density' }

  it('names each of the three causes', () => {
    expect(displayControlInertReason(slider(), undefined, [])).toBe('unplaced')
    expect(displayControlInertReason(slider(placed), undefined, [])).toBe('unconnected')
    expect(displayControlInertReason(slider(placed), wire, [formula('fibonacciSpiral')]))
      .toBe('target-disabled')
  })

  it('says nothing about a control that is placed and driving a live property', () => {
    expect(displayControlInertReason(slider(placed), wire, [formula('goldenTiling')])).toBeNull()
  })

  it('reports unplaced ahead of a disabled target, since that is the one to act on', () => {
    // Both are true. The author is looking at a screen designer, and the thing
    // they can do from there is place it.
    expect(displayControlInertReason(slider(), wire, [formula('fibonacciSpiral')])).toBe('unplaced')
  })

  it('is silent about every widget that is not a control', () => {
    // A Label can never have a wire and a bound readout mints no port at all;
    // calling either inert would report most of a finished screen as broken.
    for (const type of ['Text', 'Image/Icon', 'Progress', 'Value Meter'] as const) {
      expect(displayControlInertReason(
        { id: 'w', type, label: 'w', properties: {} }, undefined, [],
      )).toBeNull()
    }
  })
})

describe('touchControlWireInert', () => {
  const panel = node('panel', 'TransportDisplay', { displayId: 'screen' })
  const touch = node('touch', 'TouchInput', { panelId: 'panel' })
  const unplaced = { id: 'slider', type: 'Slider' as const, label: 'Density', properties: {} }
  const state = (widget: typeof unplaced, nodeType = 'goldenTiling') => ({
    nodes: [panel, touch, node('ff', 'GeometryField', { formulaType: nodeType })],
    displayDocuments: { screen: { widgets: [widget] } },
  } as never)

  it('dims the wire out of a control nobody has placed yet', () => {
    expect(touchControlWireInert(state(unplaced), 'touch', 'widget:slider:out', 'ff', 'density'))
      .toBe(true)
    expect(touchControlWireInert(
      state({ ...unplaced, bounds: { x: 0, y: 0, width: 96, height: 48 } } as never),
      'touch', 'widget:slider:out', 'ff', 'density',
    )).toBe(false)
  })

  it('answers null for a wire that is not a control wire, rather than calling it live', () => {
    // Null sends the caller back to the ordinary target-side rule; answering
    // false would quietly stop dimming every other inert property wire.
    expect(touchControlWireInert(state(unplaced), 'touch', 'controls', 'ff', 'density')).toBeNull()
    expect(touchControlWireInert(state(unplaced), 'ff', 'widget:slider:out', 'ff', 'density')).toBeNull()
    expect(touchControlWireInert(state(unplaced), 'touch', 'widget:gone:out', 'ff', 'density')).toBeNull()
  })
})

/*
 * The range flows at two moments — when a control is wired and when it is
 * placed — through one derivation rather than a copy per path. Placement is a
 * real second moment: a widget drawn from the palette, wired, then deleted
 * from the screen waits in the Connected group with a live wire, and the
 * property may have moved on in between.
 */
describe('placeTouchControlIn', () => {
  const panel = node('panel', 'TransportDisplay', { displayId: 'screen' })
  const touch = node('touch', 'TouchInput', { panelId: 'panel' })
  const juggle = node('juggle', 'Juggle', { count: 4 })
  const nodes = [panel, touch, juggle]
  const edges = [{
    id: 'w', source: 'touch', sourceHandle: 'widget:slider:out',
    target: 'juggle', targetHandle: 'count',
  }] as never
  const document = (widget: Record<string, unknown>) => ({
    ...createDisplayDocument('screen', 240, 320),
    widgets: [widget],
  } as never)
  const fresh = {
    id: 'slider', type: 'Slider', label: 'Slider',
    properties: { min: 0, max: 1, step: 0.01, orientation: 'horizontal' },
  }

  it('takes the target range and label with it when the control is untouched', () => {
    const placed = placeTouchControlIn(document(fresh), 'screen', 'slider', nodes, edges)
    expect(placed.widgets[0]).toMatchObject({
      label: 'Count',
      bounds: { x: 0, y: 0 },
      properties: { min: 1, max: 8, step: 1 },
    })
  })

  it('keeps a range somebody chose rather than reverting it', () => {
    // A deliberately coarse slider on a wider property is a decision. The
    // explicit "Match target range" repair stays the way to change one's mind.
    const configured = { ...fresh, properties: { ...fresh.properties, min: 0, max: 4, step: 1 } }
    const placed = placeTouchControlIn(document(configured), 'screen', 'slider', nodes, edges)
    expect(placed.widgets[0]).toMatchObject({
      label: 'Slider',
      properties: { min: 0, max: 4, step: 1 },
    })
    expect(placed.widgets[0].bounds).toBeDefined()
  })

  it('places a control with no wire, and finds no range to adopt', () => {
    const placed = placeTouchControlIn(document(fresh), 'screen', 'slider', nodes, [])
    expect(placed.widgets[0].bounds).toBeDefined()
    expect(placed.widgets[0].properties).toMatchObject({ min: 0, max: 1, step: 0.01 })
  })

  it('declines a widget that is already on the screen or gone', () => {
    const already = document({ ...fresh, bounds: { x: 8, y: 8, width: 96, height: 48 } })
    expect(placeTouchControlIn(already, 'screen', 'slider', nodes, edges)).toBe(already)
    const missing = document(fresh)
    expect(placeTouchControlIn(missing, 'screen', 'nobody', nodes, edges)).toBe(missing)
  })

  it('agrees with the connect-time path about what counts as untouched', () => {
    expect(displayControlIsUnconfigured(fresh as never)).toBe(true)
    expect(displayControlIsUnconfigured({ ...fresh, label: 'Brightness' } as never)).toBe(false)
    expect(displayControlIsUnconfigured({
      ...fresh, properties: { ...fresh.properties, max: 4 },
    } as never)).toBe(false)
    // A bound widget has a source contract of its own.
    expect(displayControlIsUnconfigured({
      ...fresh, properties: { ...fresh.properties, source: 'title' },
    } as never)).toBe(false)
  })
})

/*
 * Every colour channel in the catalogue is reachable by dropping a wire on it,
 * and the control it mints is a byte slider rather than the 0-1 guess that
 * `adoptedControlRange` falls back to when nothing declares a range. Derived
 * over the library so a colour node added later is held to the same thing
 * instead of quietly arriving with a slider whose top is 1.
 */
describe('colour channels are wireable', () => {
  const TRIPLES = [['r', 'g', 'b'], ['rA', 'gA', 'bA'], ['rB', 'gB', 'bB']] as const

  it('mints a 0-255 slider on every channel of every complete triple', () => {
    let seen = 0
    for (const definition of NODE_LIBRARY) {
      const defaults = definition.defaultProperties ?? {}
      for (const triple of TRIPLES) {
        if (!triple.every((key) => key in defaults)) continue
        // A triple drawn only as a swatch (Gradient Sampler's two ends) has no
        // channel sockets; its colour port still reaches all three channels.
        if (!triple.some((key) => definition.inputs.some((port) => port.id === key))) {
          expect(controllableInputsFor(definition.type).some((entry) => entry.channels?.join() === triple.join()), `${definition.type} ${triple.join()}`).toBe(true)
          continue
        }
        for (const key of triple) {
          seen += 1
          // The port has to exist and be declared as the property's own input,
          // or the evaluator and the generator have nothing to read it through.
          expect(definition.inputs.map((port) => port.id), `${definition.type}.${key}`).toContain(key)
          expect(definition.propertyInputs?.[key], `${definition.type}.${key}`).toBe(key)

          // A node that starts on its palette (Gravity Well) switches its
          // channels off until Color is Solid, and refuses a control until then.
          const atDefaults = touchControlPlan(definition.type, key, defaults, false)
          const solid = { ...defaults, colorSource: 'solid' }
          if (!atDefaults.ok && defaults.colorSource !== undefined && defaults.colorSource !== 'solid') {
            expect(atDefaults.refusal.code, `${definition.type}.${key}`).toBe('disabled')
          }
          const plan = atDefaults.ok ? atDefaults : touchControlPlan(definition.type, key, solid, false)
          expect(plan.ok, `${definition.type}.${key}`).toBe(true)
          if (!plan.ok) continue
          expect(plan.spec.type, `${definition.type}.${key}`).toBe('Slider')
          expect(plan.spec.properties, `${definition.type}.${key}`)
            .toMatchObject({ min: 0, max: 255, step: 1 })
        }
      }
    }
    expect(seen).toBeGreaterThan(30)
  })
})

describe('displayWidgetWires', () => {
  const panel = node('panel', 'TransportDisplay', { displayId: 'screen' })
  const touch = node('touch', 'TouchInput', { panelId: 'panel' })
  const juggle = node('juggle', 'Juggle', { count: 4 })
  const beat = node('beat', 'Wave')
  const nodes = [panel, touch, juggle, beat]

  it('lists a Toggle wired at both ends as both, each naming its other end', () => {
    const wires = displayWidgetWires('screen', 'toggle', nodes, [
      { id: 'out', source: 'touch', sourceHandle: 'widget:toggle:out', target: 'juggle', targetHandle: 'count' },
      { id: 'set', source: 'beat', sourceHandle: 'result', target: 'panel', targetHandle: 'widget:toggle:set' },
      { id: 'other', source: 'touch', sourceHandle: 'widget:slider:out', target: 'juggle', targetHandle: 'count' },
    ] as never)
    expect(wires.map((wire) => [wire.edge.id, wire.direction, wire.role, wire.otherEnd])).toEqual([
      ['out', 'out', 'out', 'Juggle · Count'],
      ['set', 'in', 'set', 'Wave'],
    ])
  })

  it('answers nothing for a design no panel names', () => {
    expect(displayWidgetWires('elsewhere', 'toggle', nodes, [] as never)).toEqual([])
  })

  it('lists every panel that names a shared design, naming the glass', () => {
    const second = node('panel-2', 'TransportDisplay', { displayId: 'screen' })
    const secondTouch = node('touch-2', 'TouchInput', { panelId: 'panel-2' })
    const wires = displayWidgetWires('screen', 'toggle', [...nodes, second, secondTouch], [
      { id: 'out', source: 'touch', sourceHandle: 'widget:toggle:out', target: 'juggle', targetHandle: 'count' },
      { id: 'out-b', source: 'touch-2', sourceHandle: 'widget:toggle:out', target: 'juggle', targetHandle: 'count' },
    ] as never)
    expect(wires.map((wire) => [wire.edge.id, wire.direction, wire.otherEnd])).toEqual([
      ['out', 'out', 'TFT Display · Juggle · Count'],
      ['out-b', 'out', 'TFT Display · Juggle · Count'],
    ])
  })
})

/* A phone page's controls leave from its Web Remote, one `remote:<id>` port each. */
describe('the wires of a Web Remote with a page design', () => {
  const remote = node('remote', 'WebRemoteInput', { displayId: 'page' })
  const other = node('other', 'WebRemoteInput', { displayId: 'elsewhere' })
  const juggle = node('juggle', 'Juggle', { count: 4, speed: 2 })
  const nodes = [remote, other, juggle]
  const wire = (id: string, controlId: string, targetHandle: string, source = 'remote') => ({
    id, source, sourceHandle: `remote:${controlId}`, target: 'juggle', targetHandle,
  })

  it('counts each control wired on that remote, and no other', () => {
    const wires = [
      wire('a', 'slider', 'count'), wire('b', 'both', 'count'), wire('c', 'both', 'speed'),
      wire('d', 'dial', 'count', 'other'),
    ] as never
    expect([...displayControlWires('page', nodes, wires)].map(([id, found]) => [id, found.length]))
      .toEqual([['slider', 1], ['both', 2]])
    expect([...displayControlEdges('page', nodes, wires).keys()]).toEqual(['slider'])
    expect(displayControlWires('page', nodes, wires, 'panel').size).toBe(0)
    // A remote with no page has no design to answer for.
    expect(displayControlWires('', [node('bare', 'WebRemoteInput', {})], [wire('e', 'x', 'count', 'bare')] as never).size).toBe(0)
  })

  it('lists them for the inspector and offers the range of what they drive', () => {
    const wires = [wire('a', 'slider', 'count')] as never
    expect(displayWidgetWires('page', 'slider', nodes, wires))
      .toEqual([expect.objectContaining({ direction: 'out', role: 'out', otherEnd: 'Juggle · Count' })])
    const slider = { id: 'slider', type: 'Slider', label: 'S', properties: { min: 0, max: 5000, step: 1 } } as never
    expect(displayWidgetTargetRangeRepair('page', slider, nodes, wires)?.targetNodeId).toBe('juggle')
  })
})
