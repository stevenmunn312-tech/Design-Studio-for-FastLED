// A Home Assistant light whose Controls drive a show: the show's patterns are
// its effects, an effect chosen plays that pattern, and Effect follows the
// show. These cover the shared helpers and the preview; the sketches are in
// codegen/peripherals/__tests__/homeAssistantShow.test.ts.
import { beforeEach, describe, expect, it } from 'vitest'
import { evaluateGraphFull, getPatternShowSelection, resetEvaluatorState } from '../../graphEvaluator'
import type { GroupRegistry, PlayerControls } from '../../evaluator/types'
import type { StudioEdge, StudioNode } from '../../graphStore'
import { NODE_LIBRARY, libraryDefaults } from '../../nodeLibrary'
import type { PatternSelectValue } from '../../patterns/patternSelection'
import { useHardwareInputStore } from '../hardwareInputStore'
import {
  HOME_ASSISTANT_SHOW_EFFECTS_MAX, homeAssistantChoiceOf, homeAssistantChoiceValue, homeAssistantFollowing,
  homeAssistantPreviewKey, homeAssistantShowEffects, homeAssistantShowEngine, homeAssistantShowEngines,
  homeAssistantShowLink,
} from '../homeAssistant'

function node(id: string, nodeType: string, properties: Record<string, unknown> = {}): StudioNode {
  const definition = NODE_LIBRARY.find((entry) => entry.type === nodeType)
  return { id, type: 'studioNode', position: { x: 0, y: 0 }, data: {
    label: definition?.label ?? nodeType, nodeType, category: definition?.category ?? 'graph',
    properties: { ...libraryDefaults(nodeType), ...properties },
    inputs: definition?.inputs ?? [], outputs: definition?.outputs ?? [],
  } } as StudioNode
}
const edge = (source: string, sourceHandle: string, target: string, targetHandle: string): StudioEdge =>
  ({ id: `${source}-${sourceHandle}-${target}-${targetHandle}`, source, sourceHandle, target, targetHandle }) as StudioEdge

describe('a show\'s patterns as effects', () => {
  it('names one effect a pattern, position for position', () => {
    expect(homeAssistantShowEffects(['Fire', '  Slow\tOcean\n', '', 'Fire', 7, 'Fire', 'x'.repeat(50)]))
      .toEqual(['Fire', 'Slow Ocean', 'Pattern 3', 'Fire (2)', 'Pattern 5', 'Fire (3)', 'x'.repeat(32)])
    // A name that is already another pattern's numbered name still gets one of its own.
    expect(homeAssistantShowEffects(['Fire', 'Fire (2)', 'Fire'])).toEqual(['Fire', 'Fire (2)', 'Fire (3)'])
    expect(homeAssistantShowEffects([])).toEqual([])
  })

  it('lists no more patterns than a choice can name', () => {
    const many = Array.from({ length: 300 }, (_, index) => `P${index}`)
    const effects = homeAssistantShowEffects(many)
    expect(effects).toHaveLength(HOME_ASSISTANT_SHOW_EFFECTS_MAX)
    expect(effects.at(-1)).toBe('P254')
  })

  it('finds the show the Controls drive, straight or through Player Controls', () => {
    const nodes = [
      node('ha', 'HomeAssistantInput'), node('map', 'ControlMap'), node('show', 'PatternSlideshow'),
      node('player', 'PatternMaster'), node('perf', 'PerformanceGenerator'), node('out', 'MatrixOutput'),
    ]
    const engines = (edges: StudioEdge[]) => homeAssistantShowEngines(nodes, edges, 'ha').map((entry) => entry.id)
    expect(engines([])).toEqual([])
    expect(engines([edge('ha', 'controls', 'show', 'controls')])).toEqual(['show'])
    expect(engines([edge('ha', 'controls', 'map', 'controlsIn'), edge('map', 'controls', 'player', 'controls')])).toEqual(['player'])
    // An LED output takes a bundle and plays no patterns; a Performance Generator plays its own timed show.
    expect(engines([edge('ha', 'controls', 'out', 'controls'), edge('ha', 'controls', 'perf', 'controls')])).toEqual([])
    // Another output of the light is not its Controls.
    expect(engines([edge('ha', 'effect', 'show', 'minTime')])).toEqual([])
    // Node order decides which of two the light lists.
    const both = [edge('ha', 'controls', 'player', 'controls'), edge('ha', 'controls', 'show', 'controls')]
    expect(engines(both)).toEqual(['show', 'player'])
    expect(homeAssistantShowEngine(nodes, both, 'ha')?.id).toBe('show')
    expect(homeAssistantShowEngine(nodes, [], 'ha')).toBeNull()
  })

  it('offers a sketch\'s show to the light only when its Controls drive that show', () => {
    const nodes = [node('ha', 'HomeAssistantInput'), node('show', 'PatternSlideshow'), node('other', 'PatternSlideshow')]
    const edges = [edge('ha', 'controls', 'show', 'controls')]
    const names = ['Fire', '', 'Fire']
    const show = { engineId: 'show', patternNames: names, link: 'choose' } as const
    // The light takes the show's patterns as its effects, and the link the show allows.
    expect(homeAssistantFollowing(nodes, edges, 'ha', show)).toEqual({ effects: ['Fire', 'Pattern 2', 'Fire (2)'], link: 'choose' })
    expect(homeAssistantFollowing(nodes, edges, 'ha', { ...show, link: 'follow' })?.link).toBe('follow')
    expect(homeAssistantFollowing(nodes, edges, 'ha', { ...show, engineId: 'other' })).toBeNull()
    expect(homeAssistantFollowing(nodes, [], 'ha', show)).toBeNull()
    expect(homeAssistantFollowing(nodes, edges, 'ha', null)).toBeNull()
    // A show with no patterns gives the light nothing to list.
    expect(homeAssistantFollowing(nodes, edges, 'ha', { ...show, patternNames: [] })).toBeNull()
  })

  it('lets a light go as far as the show\'s patterns and order allow', () => {
    expect(homeAssistantShowLink(4, false)).toBe('choose')
    expect(homeAssistantShowLink(2, false)).toBe('choose')
    // Sequence order walks its own steps: the light reports them and chooses none.
    expect(homeAssistantShowLink(4, true)).toBe('follow')
    // One pattern is all there is to list.
    expect(homeAssistantShowLink(1, false)).toBe('list')
    expect(homeAssistantShowLink(1, true)).toBe('list')
    expect(homeAssistantShowLink(0, false)).toBe('list')
  })

  it('counts choices, so the same effect twice is two choices', () => {
    const first = homeAssistantChoiceValue(undefined, 5)
    const second = homeAssistantChoiceValue(first, 5)
    expect(homeAssistantChoiceOf(first)).toEqual({ count: 1, position: 5 })
    expect(homeAssistantChoiceOf(second)).toEqual({ count: 2, position: 5 })
    // The count is one byte, as the sketch keeps it, and comes round to 0.
    let value: number | undefined
    for (let index = 0; index < 256; index++) value = homeAssistantChoiceValue(value, 254)
    expect(homeAssistantChoiceOf(value!)).toEqual({ count: 0, position: 254 })
    expect(homeAssistantChoiceOf(homeAssistantChoiceValue(value, 0))).toEqual({ count: 1, position: 0 })
  })
})

/** A pattern group rendering one flat colour, so a frame names its pattern. */
const solid = (b: number) => ({
  nodes: [node('sc', 'SolidColor', { r: 0, g: 0, b }), node('go', 'GroupOutput')],
  edges: [edge('sc', 'frame', 'go', 'frame')],
})
const ALL = ['grp-a', 'grp-b', 'grp-c', 'grp-d']
const BLUE = [10, 20, 30, 40]
const GROUPS = Object.fromEntries(ALL.map((id, index) => [id, solid(BLUE[index])])) as unknown as GroupRegistry

interface Options {
  engine?: 'PatternSlideshow' | 'PatternMaster'
  show?: Record<string, unknown>
  /** Controls reach the show through a Player Controls node. */
  through?: boolean
  /** Controls wired to nothing. */
  unwired?: boolean
  /** A button on the show's own Pattern Next as well, pressed or not. */
  next?: boolean
}

/** One preview frame of a show a Home Assistant light drives. */
function frame(tick: number, { engine = 'PatternSlideshow', show = {}, through = false, unwired = false, next }: Options = {}) {
  const nodes = [
    node('coll', 'PatternCollection', { patternIds: ALL }),
    // A dwell far longer than the test, so any change of pattern is a choice.
    node('show', engine, { order: 'Sequential', minTime: 9999, maxTime: 9999, transitionSec: 1, seed: 7, ...show }),
    node('out', 'MatrixOutput'),
    node('ha', 'HomeAssistantInput', { effects: ['Typed A', 'Typed B', 'Typed C'] }),
    ...(through ? [node('map', 'ControlMap')] : []),
    ...(next === undefined ? [] : [node('next', 'Compare', { a: next ? 1 : 0, b: 0.5 })]),
  ]
  const edges = [
    edge('coll', 'patternset', 'show', 'patternset'), edge('show', 'frame', 'out', 'frame'),
    ...(unwired ? []
      : through ? [edge('ha', 'controls', 'map', 'controlsIn'), edge('map', 'controls', 'show', 'controls')]
        : [edge('ha', 'controls', 'show', 'controls')]),
    ...(next === undefined ? [] : [edge('next', 'result', 'show', 'patternNext')]),
  ]
  const outputs = evaluateGraphFull(nodes, edges, tick, 4, 4, GROUPS).outputs
  const light = outputs.get('ha') as { effect: number; controls: PlayerControls }
  const played = outputs.get('show')!
  return {
    effect: light.effect,
    chosen: light.controls.patternChoice,
    blue: (played.frame as { b: number }[][])[0][0].b,
    named: (played.display as { selection: PatternSelectValue }).selection.activeIndex,
    ...getPatternShowSelection('show')!,
  }
}

const CHOICE = homeAssistantPreviewKey('ha', 'choice')
/** What choosing an effect on the node does. */
function choose(position: number) {
  const { pot, setPot } = useHardwareInputStore.getState()
  setPot(CHOICE, homeAssistantChoiceValue(pot.get(CHOICE), position))
}

describe.each(['PatternSlideshow', 'PatternMaster'] as const)('choosing a pattern for a %s in the preview', (engine) => {
  beforeEach(() => {
    resetEvaluatorState()
    useHardwareInputStore.setState({ button: new Map(), pot: new Map() })
  })
  const at = (tick: number, options: Options = {}) => frame(tick, { engine, ...options })

  it('plays the pattern chosen with the show\'s transition, and Effect follows the show', () => {
    expect(at(0)).toMatchObject({ named: 0, currentIndex: 0, effect: 0, chosen: undefined })
    choose(2)
    // The choice is in the bundle on this pass only. The show sets off at once and names where it is heading.
    expect(at(60)).toMatchObject({ chosen: 2, transitioning: true, currentIndex: 0, nextIndex: 2, named: 2, effect: 0 })
    // Effect is the pattern the show was on when the light was last read: one pass behind.
    expect(at(61)).toMatchObject({ chosen: undefined, effect: 2, transitioning: true })
    expect(at(180)).toMatchObject({ transitioning: false, currentIndex: 2, blue: BLUE[2], effect: 2 })
    // A pattern chosen gets a whole dwell.
    expect(at(6000)).toMatchObject({ currentIndex: 2, transitioning: false })
  })

  it('cuts straight to a pattern chosen mid-transition', () => {
    at(0)
    choose(2)
    at(60)
    choose(3)
    expect(at(64)).toMatchObject({ chosen: 3, transitioning: false, currentIndex: 3, named: 3, blue: BLUE[3] })
  })

  it('takes the pattern already playing as no change', () => {
    at(0)
    choose(0)
    expect(at(60)).toMatchObject({ chosen: 0, transitioning: false, currentIndex: 0, named: 0 })
  })

  it('takes the same effect again once the show has moved on by itself', () => {
    const show = { minTime: 2, maxTime: 2, transitionSec: 0 }
    at(0, { show })
    choose(2)
    expect(at(30, { show })).toMatchObject({ currentIndex: 2 })
    // The show carries on from the pattern chosen: its dwell ends and the next one plays.
    expect(at(200, { show })).toMatchObject({ currentIndex: 3, chosen: undefined })
    expect(at(201, { show }).effect).toBe(3)
    choose(2)
    expect(at(210, { show })).toMatchObject({ chosen: 2, currentIndex: 2 })
  })

  it('takes nothing from an effect that was chosen before the preview started', () => {
    choose(3)
    expect(at(0)).toMatchObject({ chosen: undefined, currentIndex: 0 })
    expect(at(1)).toMatchObject({ chosen: undefined, currentIndex: 0 })
  })

  it('carries the choice through Player Controls', () => {
    at(0, { through: true })
    choose(1)
    expect(at(60, { through: true })).toMatchObject({ transitioning: true, nextIndex: 1, named: 1 })
    expect(at(61, { through: true }).effect).toBe(1)
  })

  // The show's own action wires are merged into the bundle the choice rides in.
  it('keeps the choice beside a button wired straight to the show, and gives it the last word', () => {
    at(0, { next: false })
    choose(3)
    expect(at(60, { next: false })).toMatchObject({ transitioning: true, nextIndex: 3, named: 3 })
    expect(at(240, { next: false })).toMatchObject({ transitioning: false, currentIndex: 3 })
    // A press and a choice on one pass: the choice names the pattern.
    choose(1)
    expect(at(300, { next: true })).toMatchObject({ transitioning: true, nextIndex: 1, named: 1 })
  })

  it('plays no pattern chosen in Sequence order, and Effect still follows the show', () => {
    const sequence = [{ patternId: 'grp-c', hold: 2, transitionSec: 0 }, { patternId: 'grp-b', hold: 2, transitionSec: 0 }]
    const show = { order: 'Sequence', sequence }
    expect(at(0, { show })).toMatchObject({ currentIndex: 2 })
    choose(3)
    expect(at(30, { show })).toMatchObject({ chosen: 3, currentIndex: 2, transitioning: false, effect: 2 })
    // The sequence takes its own next step.
    expect(at(150, { show })).toMatchObject({ currentIndex: 1 })
    expect(at(151, { show }).effect).toBe(1)
  })
})

describe('a light whose Controls drive no show', () => {
  beforeEach(() => {
    resetEvaluatorState()
    useHardwareInputStore.setState({ button: new Map(), pot: new Map() })
  })

  it('sends no choice and keeps Effect as the position in its own list', () => {
    frame(0, { unwired: true })
    choose(2)
    useHardwareInputStore.getState().setPot(homeAssistantPreviewKey('ha', 'effect'), 1)
    expect(frame(60, { unwired: true })).toMatchObject({ chosen: undefined, effect: 1, currentIndex: 0, transitioning: false })
  })
})

// A Pattern Set Switch gives the slideshow two sets in one list: A's patterns,
// then B's. A step stays in the set in play, and so does a choice.
describe('choosing a pattern with a Pattern Set Switch', () => {
  beforeEach(() => {
    resetEvaluatorState()
    useHardwareInputStore.setState({ button: new Map(), pot: new Map() })
  })

  function at(tick: number, playB = false) {
    const nodes = [
      node('ca', 'PatternCollection', { patternIds: ['grp-a', 'grp-b'] }), node('cb', 'PatternCollection', { patternIds: ['grp-c', 'grp-d'] }),
      node('sets', 'PatternSetSwitch'), node('which', 'Compare', { a: playB ? 1 : 0, b: 0.5 }),
      node('show', 'PatternSlideshow', { order: 'Sequential', minTime: 9999, maxTime: 9999, transitionSec: 0, seed: 7 }),
      node('out', 'MatrixOutput'), node('ha', 'HomeAssistantInput'),
    ]
    const edges = [
      edge('ca', 'patternset', 'sets', 'a'), edge('cb', 'patternset', 'sets', 'b'), edge('which', 'result', 'sets', 'select'),
      edge('sets', 'patternset', 'show', 'patternset'), edge('show', 'frame', 'out', 'frame'), edge('ha', 'controls', 'show', 'controls'),
    ]
    const outputs = evaluateGraphFull(nodes, edges, tick, 4, 4, GROUPS).outputs
    return { effect: (outputs.get('ha') as { effect: number }).effect, ...getPatternShowSelection('show')! }
  }

  it('plays a pattern chosen inside the set in play and none from the other set', () => {
    expect(at(0)).toMatchObject({ currentIndex: 0 })
    choose(3)
    expect(at(10)).toMatchObject({ currentIndex: 0 })
    choose(1)
    expect(at(20)).toMatchObject({ currentIndex: 1 })
    // Over to B: its patterns are positions 2 and 3, and the light's Effect follows.
    expect(at(30, true).currentIndex).toBeGreaterThanOrEqual(2)
    choose(3)
    expect(at(40, true)).toMatchObject({ currentIndex: 3 })
    expect(at(41, true).effect).toBe(3)
    choose(0)
    expect(at(50, true)).toMatchObject({ currentIndex: 3 })
  })
})
