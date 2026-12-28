// A Home Assistant light whose Controls drive a show, in the sketches: the
// show's patterns are its effects, the show plays the one chosen, and the
// light reports the one playing. Each sketch carries only as much of that as
// its show can use. The preview's half is in
// state/peripherals/__tests__/homeAssistantShow.test.ts.
import { afterEach, describe, expect, it } from 'vitest'
import type { GroupRegistry } from '../../../state/graphEvaluator'
import { useGraphStore, type StudioEdge, type StudioNode } from '../../../state/graphStore'
import { NODE_LIBRARY, libraryDefaults } from '../../../state/nodeLibrary'
import { boardNetworkCredentialsKey } from '../../../state/peripherals/boardNetwork'
import type { HomeAssistantFollowing, HomeAssistantShowLink } from '../../../state/peripherals/homeAssistant'
import { useNetworkCredentialsStore } from '../../../state/peripherals/networkCredentials'
import { blankPatternSelection, updatePatternSelection } from '../../../state/patterns/patternSelection'
import { FIRST_BUTTON_HANDLE, singleButtonRow } from '../../../state/player/buttonBank'
import { buildShowPlayer } from '../../../utils/showUpload'
import { generateCpp } from '../../cppGenerator'
import { unreachableCppUnits } from '../../cppReachability'
import { foldConstants } from '../../cppSpecialize'
import { PATTERN_SELECTION_CPP, patternChoiceCpp } from '../../player/patternSelectionCpp'
import { generateShowSketch } from '../../showGenerator'
import { homeAssistantDiscoveryJson, homeAssistantFeatures, homeAssistantFirmware } from '../homeAssistantCpp'
import { STAND_IN_CLIENT, runStandIn, standInCompiler } from './homeAssistantStandIn'

function node(id: string, nodeType: string, properties: Record<string, unknown> = {}): StudioNode {
  const definition = NODE_LIBRARY.find((entry) => entry.type === nodeType)
    // A pattern's Group Output is not a library node.
    ?? { label: nodeType, category: 'graph', inputs: [], outputs: [] }
  return { id, type: 'studioNode', position: { x: 0, y: 0 }, data: {
    label: definition.label, nodeType, category: definition.category,
    properties: { ...libraryDefaults(nodeType), ...properties }, inputs: definition.inputs, outputs: definition.outputs,
  } } as StudioNode
}
const edge = (source: string, sourceHandle: string, target: string, targetHandle: string): StudioEdge =>
  ({ id: [source, sourceHandle, target, targetHandle].join('-'), source, sourceHandle, target, targetHandle }) as StudioEdge
const count = (text: string, part: string) => text.split(part).length - 1

/** A graph with no Board keeps its network settings under the primary's id; one with a Board, under the Board's. */
const KEYS = [boardNetworkCredentialsKey(null), 'board']
const setBroker = () => KEYS.forEach((key) => useNetworkCredentialsStore.getState().setCredentials(key, { mqttHost: '192.168.1.10' }))
const graphsBefore = useGraphStore.getState().graphs
afterEach(() => {
  KEYS.forEach((key) => useNetworkCredentialsStore.getState().removeCredentials(key))
  useGraphStore.setState({ graphs: graphsBefore })
})

const solid = (r: number, g: number, b: number) => ({
  nodes: [node('sc', 'SolidColor', { r, g, b }), node('go', 'GroupOutput')],
  edges: [edge('sc', 'frame', 'go', 'frame')],
})
const groups = {
  g0: solid(255, 0, 0), g1: solid(0, 255, 0), g2: solid(0, 0, 255), g3: solid(9, 9, 9), g4: solid(1, 2, 3),
} as unknown as GroupRegistry
const NAMES = ['Fire', 'Ocean "2"', 'Fire']
const SEQUENCE = [{ patternId: 'g1', hold: 2, transitionSec: 0 }, { patternId: 'g0', hold: 2, transitionSec: 0 }]

/** The pieces of the light's C++ that each level of following adds. */
const CHOOSES = ['uint16_t choice', 'takeChoice', '"effect/set"', '_haChosen_']
const FOLLOWS = ['volatile uint8_t effect', '"ha_tell"', 'void show(', '_ha_ha.show(']
/** Nothing a sketch emits may be out of reach of setup, loop or a callback, or decided by a constant. */
function expectNoDeadCode(cpp: string) {
  expect(unreachableCppUnits(cpp).map((unit) => unit.names.join(', '))).toEqual([])
  expect(foldConstants(cpp)).toBe(cpp)
}

const CONTROLS = edge('ha', 'controls', 'pm', 'controls')
const BRIGHTNESS = edge('ha', 'brightness', 'out', 'brightness')

/** A slideshow sketch with a light beside it; `wires` are all that connect the light. */
function slideshow(
  wires: StudioEdge[], properties: Record<string, unknown> = {}, extra: StudioNode[] = [], patternIds = ['g0', 'g1', 'g2'],
) {
  const nodes = [
    node('pc', 'PatternCollection', { patternIds }),
    node('pm', 'PatternSlideshow', { minTime: 8, maxTime: 8, transitionSec: 1, ...properties }),
    node('out', 'MatrixOutput', { width: 8, height: 8, dataPin: 5, chipset: 'WS2812B', colorOrder: 'GRB' }),
    node('ha', 'HomeAssistantInput', { effects: ['Typed', 'Other'] }), ...extra,
  ]
  const edges = [edge('pc', 'patternset', 'pm', 'patternset'), edge('pm', 'frame', 'out', 'frame'), ...wires]
  return generateShowSketch(nodes, edges, groups, { patternNames: { pm: NAMES.slice(0, patternIds.length) } })
}

/** A slideshow behind a Pattern Set Switch that a button flips. */
function switchedSets(a: string[], b: string[]) {
  const nodes = [
    node('ca', 'PatternCollection', { patternIds: a }), node('cb', 'PatternCollection', { patternIds: b }), node('sets', 'PatternSetSwitch'),
    node('pm', 'PatternSlideshow', { order: 'Sequential', minTime: 4, maxTime: 4, transitionSec: 1 }),
    node('out', 'MatrixOutput', { width: 8, height: 8, dataPin: 5, chipset: 'WS2812B', colorOrder: 'GRB' }),
    node('ha', 'HomeAssistantInput'), node('bank', 'ButtonBank', { buttons: singleButtonRow(12) }),
  ]
  const edges = [
    edge('ca', 'patternset', 'sets', 'a'), edge('cb', 'patternset', 'sets', 'b'), edge('sets', 'patternset', 'pm', 'patternset'),
    edge('pm', 'frame', 'out', 'frame'), CONTROLS, edge('bank', FIRST_BUTTON_HANDLE, 'sets', 'select'),
  ]
  return generateShowSketch(nodes, edges, groups, { patternNames: { pm: [...a, ...b].map((id) => `Pattern ${id}`) } })
}

describe('a Home Assistant light that drives a slideshow sketch', () => {
  it('lists the show\'s patterns, hands the show the one chosen and reports the one playing', () => {
    setBroker()
    const cpp = slideshow([CONTROLS])
    // The effects are the show's patterns, named apart, and never the names typed on the node.
    expect(cpp).toContain('static const char *const _haFx_ha[] = {"Fire", "Ocean \\"2\\"", "Fire (2)"};')
    expect(cpp).not.toContain('Typed')
    // A command leaves the choice with a count, so the same effect twice is two choices.
    expect(cpp).toContain('choice = (uint16_t)(((((choice >> 8) + 1) & 0xff) << 8) | i);')
    // loop() takes it once a pass. A board without the client reads none.
    expect(count(cpp, '_ha_ha.takeChoice()')).toBe(1)
    expect(cpp).toContain('  int _haChosen_ha = _ha_ha.takeChoice();\n#else\n  int _haChosen_ha = -1;\n#endif')
    // It lands on the show's cursor before the show reads the cursor, so this pass acts on it.
    const applied = cpp.indexOf('  if (_haChosen_ha >= 0 && _haChosen_ha < PATTERN_COUNT) _selSetActive(_sel_show, PATTERN_COUNT, (uint16_t)_haChosen_ha);')
    expect(applied).toBeGreaterThan(cpp.indexOf('_ha_ha.takeChoice()'))
    expect(cpp.indexOf('  uint8_t selTarget = (uint8_t)_sel_show.active;')).toBeGreaterThan(applied)
    // The show tells the light where the LEDs are heading, and a task of the light's own publishes it.
    expect(cpp).toContain('  showPatternIndex = transitioning ? nxt : cur;')
    expect(cpp).toContain('#if defined(ESP32)\n  _ha_ha.show((unsigned)(showPatternIndex));\n#endif')
    expect(cpp).toContain('xTaskCreate(tell, "ha_tell", 4096, this, 1, &teller);')
    // The choice rides in no control bundle, and Controls alone put the light in the sketch.
    expect(cpp).not.toContain('PlayerControlsValue')
    expect(cpp).not.toContain('n_ha_')
    expectNoDeadCode(cpp)
  })

  it('reads Effect as the pattern the show is on', () => {
    setBroker()
    const cpp = slideshow([CONTROLS, edge('ha', 'effect', 'pm', 'minTime')])
    expect(cpp).toContain('  float n_ha_effect = (float)_ha_ha.effect;')
    expect(cpp).toContain('effect = (uint8_t)position;')
    expectNoDeadCode(cpp)
  })

  it('takes the choice after the steps of Player Controls on the same wire', () => {
    setBroker()
    const cpp = slideshow(
      [edge('ha', 'controls', 'map', 'controlsIn'), edge('map', 'controls', 'pm', 'controls'), edge('bank', FIRST_BUTTON_HANDLE, 'map', 'patternNext')],
      {}, [node('map', 'ControlMap', { controls: ['patternNext'] }), node('bank', 'ButtonBank', { buttons: singleButtonRow(12) })],
    )
    const stepped = cpp.indexOf('  _selUpdate(_sel_show, PATTERN_COUNT, n_map_controls.patternSteps);')
    expect(stepped).toBeGreaterThan(-1)
    expect(cpp.indexOf('  if (_haChosen_ha >= 0 && _haChosen_ha < PATTERN_COUNT)')).toBeGreaterThan(stepped)
    expect(cpp).toContain('_ha_ha.show((unsigned)(showPatternIndex));')
    expectNoDeadCode(cpp)
  })

  it('reports the pattern and takes no choice in Sequence order', () => {
    setBroker()
    const cpp = slideshow([CONTROLS], { order: 'Sequence', sequence: SEQUENCE })
    for (const absent of [...CHOOSES, 'PatternSel']) expect(cpp, absent).not.toContain(absent)
    for (const present of FOLLOWS) expect(cpp, present).toContain(present)
    expect(cpp).toContain('  showPatternIndex = cur;')
    // Home Assistant still shows the list, with the pattern playing as its state.
    expect(cpp).toContain('\\"effect_command_topic\\":\\"~/effect/set\\"')
    expect(cpp).toContain('say("effect", _haFx_ha[effect]);')
    expectNoDeadCode(cpp)
  })

  it('only lists the patterns of a show that stays on its first', () => {
    setBroker()
    const onePattern = slideshow([CONTROLS], {}, [], ['g0'])
    expect(onePattern).toContain('static const char *const _haFx_ha[] = {"Fire"};')
    // A Sequence with no steps holds the first pattern.
    const noSteps = slideshow([CONTROLS], { order: 'Sequence', sequence: [] })
    for (const cpp of [onePattern, noSteps]) {
      expect(cpp).toContain('say("effect", _haFx_ha[0]);')
      for (const absent of [...CHOOSES, ...FOLLOWS, 'showPatternIndex', 'PatternSel']) expect(cpp, absent).not.toContain(absent)
      expectNoDeadCode(cpp)
    }
  })

  it('keeps a choice inside the set in play behind a Pattern Set Switch', () => {
    setBroker()
    const cpp = switchedSets(['g0', 'g1', 'g2'], ['g3', 'g4'])
    expect(cpp).toContain('static const char *const _haFx_ha[] = {"Pattern g0", "Pattern g1", "Pattern g2", "Pattern g3", "Pattern g4"};')
    expect(cpp).toContain('  if (_haChosen_ha >= SET_FIRST[showSet] && _haChosen_ha < SET_FIRST[showSet] + SET_COUNT[showSet]) '
      + '_selSetActive(_sel_show, PATTERN_COUNT, (uint16_t)_haChosen_ha);')
    expectNoDeadCode(cpp)
    // Sets of one pattern each change only with the switch: that is reported, and there is nothing to choose.
    const single = switchedSets(['g0'], ['g3'])
    for (const absent of [...CHOOSES, 'PatternSel']) expect(single, absent).not.toContain(absent)
    for (const present of FOLLOWS) expect(single, present).toContain(present)
    expectNoDeadCode(single)
  })

  it('adds nothing for a Controls wire that carries no choice', () => {
    // No broker on this computer: no client, so no light to follow the show.
    expect(slideshow([CONTROLS])).toBe(slideshow([]))
    expect(slideshow([CONTROLS, BRIGHTNESS])).toBe(slideshow([BRIGHTNESS]))
    setBroker()
    // Controls that reach an LED output and no show.
    const toOutput = edge('ha', 'controls', 'out', 'controls')
    expect(slideshow([toOutput, BRIGHTNESS])).toBe(slideshow([BRIGHTNESS]))
    expect(slideshow([toOutput])).toBe(slideshow([]))
    // A sketch that plays no show is built as if the wire were not there.
    const nodes = [node('plasma', 'Plasma'), node('out', 'MatrixOutput', { width: 8, height: 8 }), node('ha', 'HomeAssistantInput')]
    const wires = [edge('plasma', 'frame', 'out', 'frame'), BRIGHTNESS]
    const normal = generateCpp(nodes, [...wires, toOutput])
    expect(normal).toBe(generateCpp(nodes, wires))
    expect(normal).toContain('_ha_ha.begin();')
    expect(normal).not.toContain('PlayerControlsValue')
  })
})

/** A Music Player sketch for an ESP32-S3 with a light beside it; `wires` are all that connect the light. */
function player(wires: StudioEdge[], properties: Record<string, unknown> = {}, extra: StudioNode[] = [], patternSet = ['g0', 'g1', 'g2']) {
  useGraphStore.setState({ graphs: { g0: { id: 'g0', name: 'Fire' }, g1: { id: 'g1', name: 'Ocean' }, g2: { id: 'g2', name: 'Lava' } } } as never)
  const nodes = [
    node('board', 'Board', { profileId: 'generic-esp32-s3-n16r8-44pin-dual-usbc' }),
    node('pc', 'PatternCollection', { patternIds: patternSet }), node('pm', 'PatternMaster', properties), node('sd', 'SDCard'),
    node('amp', 'Amplifier', { i2sBclk: 14, i2sLrc: 15, i2sDout: 16 }), node('out', 'MatrixOutput', { width: 8, height: 8, dataPin: 4 }),
    node('ha', 'HomeAssistantInput'), ...extra,
  ]
  const edges = [edge('pc', 'patternset', 'pm', 'patternset'), edge('pm', 'frame', 'out', 'frame'), ...wires]
  return buildShowPlayer(nodes, edges, groups, { patternSet, bakedAudio: false, genericPlayer: true, preferredTrack: '' })
}

describe('a Home Assistant light that drives a Music Player sketch', () => {
  it('lists the player\'s patterns, hands the player the one chosen and reports the one playing', () => {
    setBroker()
    const cpp = player([CONTROLS])
    expect(cpp).toContain('static const char *const _haFx_ha[] = {"Fire", "Ocean", "Lava"};')
    // The Board names an ESP32, so the client's guards are folded away.
    expect(cpp).toContain('  int _haChosen_ha = _ha_ha.takeChoice();\n')
    expect(cpp).not.toContain('int _haChosen_ha = -1;')
    const applied = cpp.indexOf('  if (_haChosen_ha >= 0 && _haChosen_ha < PATTERN_COUNT) _selSetActive(_sel_player, PATTERN_COUNT, (uint16_t)_haChosen_ha);')
    expect(applied).toBeGreaterThan(cpp.indexOf('_ha_ha.takeChoice()'))
    // The rotation reads the cursor after it, and takes any move it did not make as a step.
    expect(cpp.indexOf('uint16_t selActive = _sel_player.active;')).toBeGreaterThan(applied)
    // The pattern the LEDs are heading to, told on every pass the player draws and when the music ends.
    expect(count(cpp, '  _ha_ha.show((unsigned)(patternId));')).toBe(2)
    // The light brings no control bundle and none of the transport a bundle would.
    expect(cpp).not.toContain('PlayerControlsValue')
    expectNoDeadCode(cpp)
  })

  it('takes the choice after the bundle of Player Controls on the same wire', () => {
    setBroker()
    const cpp = player(
      [edge('ha', 'controls', 'map', 'controlsIn'), edge('map', 'controls', 'pm', 'controls'), edge('bank', FIRST_BUTTON_HANDLE, 'map', 'patternNext')],
      {}, [node('map', 'ControlMap', { controls: ['patternNext'] }), node('bank', 'ButtonBank', { buttons: singleButtonRow(12) })],
    )
    const stepped = cpp.indexOf('  _selUpdate(_sel_player, PATTERN_COUNT, n_map_controls.patternSteps);')
    expect(stepped).toBeGreaterThan(-1)
    expect(cpp.indexOf('  if (_haChosen_ha >= 0 && _haChosen_ha < PATTERN_COUNT)')).toBeGreaterThan(stepped)
    expectNoDeadCode(cpp)
  })

  it('reports the pattern and takes no choice in Sequence order', () => {
    setBroker()
    // With steps the walker names the pattern. With none the player holds one it drew at start.
    for (const sequence of [SEQUENCE, []]) {
      const cpp = player([CONTROLS], { order: 'Sequence', sequence })
      for (const absent of [...CHOOSES, 'PatternSel']) expect(cpp, absent).not.toContain(absent)
      for (const present of FOLLOWS) expect(cpp, present).toContain(present)
      expect(count(cpp, '  _ha_ha.show((unsigned)(patternId));')).toBe(2)
      expectNoDeadCode(cpp)
    }
  })

  it('only lists the pattern of a player that has one', () => {
    setBroker()
    const cpp = player([CONTROLS], {}, [], ['g0'])
    expect(cpp).toContain('static const char *const _haFx_ha[] = {"Fire"};')
    expect(cpp).toContain('say("effect", _haFx_ha[0]);')
    for (const absent of [...CHOOSES, ...FOLLOWS, 'PatternSel']) expect(cpp, absent).not.toContain(absent)
    expectNoDeadCode(cpp)
  })

  it('adds nothing with no broker on this computer', () => {
    expect(player([CONTROLS])).toBe(player([]))
  })
})

describe('Player Controls pattern steps in a Music Player sketch', () => {
  const stepped = (properties: Record<string, unknown>) => player(
    [edge('map', 'controls', 'pm', 'controls'), edge('bank', FIRST_BUTTON_HANDLE, 'map', 'patternNext')],
    properties, [node('map', 'ControlMap', { controls: ['patternNext'] }), node('bank', 'ButtonBank', { buttons: singleButtonRow(12) })],
  )

  it('move the cursor outside Sequence order', () => {
    const cpp = stepped({})
    expect(cpp).toContain('  _selUpdate(_sel_player, PATTERN_COUNT, n_map_controls.patternSteps);')
    expect(cpp).not.toContain('seqDelta')
  })

  // The walker reads seqDelta and never the cursor, so a step sent to the cursor was lost.
  it('walk the step list in Sequence order', () => {
    const cpp = stepped({ order: 'Sequence', sequence: SEQUENCE })
    expect(cpp).toContain('  seqDelta += n_map_controls.patternSteps;')
    expect(cpp).not.toContain('_selUpdate(')
    expect(cpp).toContain('int nextStep = (int)seqStep + seqDelta;')
  })
})

describe('what a light takes from its show', () => {
  const following = (link: HomeAssistantShowLink): HomeAssistantFollowing => ({ effects: ['Fire', 'Ocean'], link })
  const props = { effects: ['Typed'] }

  it('offers each level of following only through Controls', () => {
    const settings = { name: 'x', effects: ['Typed'], startOn: true, startLevel: 255 }
    const controls = new Set(['controls'])
    expect(homeAssistantFeatures(settings, controls, following('choose')))
      .toEqual({ brightness: false, effect: true, show: true, follow: true, choose: true })
    expect(homeAssistantFeatures(settings, controls, following('follow')))
      .toEqual({ brightness: false, effect: true, show: true, follow: true, choose: false })
    expect(homeAssistantFeatures(settings, controls, following('list')))
      .toEqual({ brightness: false, effect: true, show: true, follow: false, choose: false })
    // Controls that drive no show of this sketch, and a show the Controls are not wired to.
    expect(homeAssistantFeatures(settings, controls)).toMatchObject({ effect: false, show: false })
    expect(homeAssistantFeatures(settings, new Set(['effect']), following('choose')))
      .toEqual({ brightness: false, effect: true, show: false, follow: false, choose: false })
  })

  it('announces the show\'s patterns as its effect list at every level', () => {
    for (const link of ['list', 'follow', 'choose'] as const) {
      const document = JSON.parse(homeAssistantDiscoveryJson(props, new Set(['controls']), 'a1b2c3d4e5f6', following(link))) as Record<string, unknown>
      expect(document.effect_list, link).toEqual(['Fire', 'Ocean'])
      expect(document.effect_command_topic, link).toBe('~/effect/set')
      expect(document.effect_state_topic, link).toBe('~/effect')
      expect(document).not.toHaveProperty('brightness_command_topic')
    }
    // Wired to Effect as well, the list is still the show's.
    const both = JSON.parse(homeAssistantDiscoveryJson(props, new Set(['controls', 'effect']), 'a1b2c3d4e5f6', following('choose'))) as Record<string, unknown>
    expect(both.effect_list).toEqual(['Fire', 'Ocean'])
  })

  it('gives the show a way to tell it only when it reports, and a choice only when the show plays one', () => {
    setBroker()
    const firmware = (link: HomeAssistantShowLink) => homeAssistantFirmware('ha', props, [], new Set(['controls']), following(link))
    expect(firmware('list').follow).toBeNull()
    expect(firmware('follow').follow?.chosen).toBeNull()
    expect(firmware('follow').follow?.shown('cur')).toEqual(['#if defined(ESP32)', '  _ha_ha.show((unsigned)(cur));', '#endif'])
    expect(firmware('choose').follow?.chosen).toBe('_haChosen_ha')
    // With no broker there is no client to tell.
    KEYS.forEach((key) => useNetworkCredentialsStore.getState().removeCredentials(key))
    expect(firmware('choose').follow).toBeNull()
  })
})

// The lines a sketch applies a choice with, against the preview's rule for
// the same cursor: every pattern playing, every position a choice can name
// and some it cannot, with and without a Pattern Set Switch.
describe.skipIf(!standInCompiler)('the emitted choice rule', () => {
  it('moves the cursor exactly where the preview\'s does', () => {
    const ids = ['a', 'b', 'c', 'd', 'e']
    const sets = [{ start: 0, count: 3 }, { start: 3, count: 2 }]
    const lines = runStandIn(`#include <cstdint>
#include <cstdio>
${PATTERN_SELECTION_CPP}
#define PATTERN_COUNT ${ids.length}
static const uint8_t SET_FIRST[2] = { ${sets.map((set) => set.start).join(', ')} };
static const uint8_t SET_COUNT[2] = { ${sets.map((set) => set.count).join(', ')} };
int main() {
  (void)&_selEncoderSteps; (void)&_selUpdate;
  for (int set = -1; set < 2; set++) {            // -1: no Pattern Set Switch
    uint8_t showSet = set < 0 ? 0 : (uint8_t)set;
    int first = set < 0 ? 0 : SET_FIRST[showSet], count = set < 0 ? PATTERN_COUNT : SET_COUNT[showSet];
    for (int active = first; active < first + count; active++) {
      for (int chosen = -2; chosen <= PATTERN_COUNT + 1; chosen++) {
        PatternSel sel;
        _selBegin(sel);
        sel.active = (uint16_t)active;
        if (set < 0) {
${patternChoiceCpp('sel', 'chosen').join('\n')}
        } else {
${patternChoiceCpp('sel', 'chosen', { first: 'SET_FIRST[showSet]', count: 'SET_COUNT[showSet]' }).join('\n')}
        }
        printf("%d %d %d %u\\n", set, active, chosen, (unsigned)sel.active);
      }
    }
  }
}
`)
    const expected: string[] = []
    for (let set = -1; set < 2; set++) {
      const range = set < 0 ? { start: 0, count: ids.length } : sets[set]
      for (let active = range.start; active < range.start + range.count; active++) {
        for (let chosen = -2; chosen <= ids.length + 1; chosen++) {
          const state = blankPatternSelection()
          updatePatternSelection(state, { ids, setActive: active })
          const moved = updatePatternSelection(state, { ids, choice: chosen, ...(set < 0 ? {} : { range }) })
          expected.push(`${set} ${active} ${chosen} ${moved.activeIndex}`)
        }
      }
    }
    expect(lines).toEqual(expected)
    // Some of those moved and some did not, so the comparison is of both.
    expect(expected).toContain('-1 0 4 4')
    expect(expected).toContain('-1 0 5 0')
    expect(expected).toContain('1 3 1 3')
    expect(expected).toContain('1 3 4 4')
  }, 60_000)
})

/** The light's struct at one level of following, on the stand-in client, running `main`. */
function standIn(link: HomeAssistantShowLink, main: string): string[] {
  setBroker()
  const firmware = homeAssistantFirmware('ha', {}, [], new Set(['controls']), { effects: ['Fire "2"', 'Ocean', 'Lava'], link })
  return runStandIn(`${STAND_IN_CLIENT}
${firmware.globals}
static void connected() { theClient.handler(theClient.arg, "mqtt", MQTT_EVENT_CONNECTED, nullptr); }
static void command(const char *topic, const char *data) {
  esp_mqtt_event_t message = { topic, (int)strlen(topic), data, (int)strlen(data), (int)strlen(data), 0 };
  theClient.handler(theClient.arg, "mqtt", MQTT_EVENT_DATA, &message);
}
int main() {
${main}
}
`)
}
const INIT = 'init 192.168.1.10:1883 id=a1b2c3d4e5f6 user=- pass=- will=fls/a1b2c3d4e5f6/status=offline retain=1 keepalive=30'
const pub = (leaf: string, text: string) => `pub fls/a1b2c3d4e5f6/${leaf} = ${text} (q0 r1)`
const document = (link: HomeAssistantShowLink) => 'pub homeassistant/light/fls_a1b2c3d4e5f6/config = '
  + `${homeAssistantDiscoveryJson({}, new Set(['controls']), 'a1b2c3d4e5f6', { effects: ['Fire "2"', 'Ocean', 'Lava'], link })} (q0 r1)`
const SUBSCRIBED = 'sub fls/a1b2c3d4e5f6/+/set q0'

describe.skipIf(!standInCompiler)('the light\'s client beside a show, on a stand-in', () => {
  it('leaves the pattern chosen for loop() and reports the show\'s pattern from its own task', () => {
    const lines = standIn('choose', `
  _ha_ha.show(1);                                          // the show runs before the network is up
  printf("take %d\\n", _ha_ha.takeChoice());
  _ha_ha.begin();
  connected();
  command("fls/a1b2c3d4e5f6/effect/set", "Lava");          // says nothing: the show answers
  int first = _ha_ha.takeChoice(), second = _ha_ha.takeChoice();
  printf("effect %u take %d take %d\\n", (unsigned)_ha_ha.effect, first, second);
  command("fls/a1b2c3d4e5f6/effect/set", "Lava");          // the same effect again is a second choice
  printf("take %d\\n", _ha_ha.takeChoice());
  command("fls/a1b2c3d4e5f6/effect/set", "Lav");           // a name in part is no name
  command("fls/a1b2c3d4e5f6/effect/set", "Nope");
  printf("take %d\\n", _ha_ha.takeChoice());
  command("fls/a1b2c3d4e5f6/effect/set", "Ocean");         // two before loop() comes round: the later one
  command("fls/a1b2c3d4e5f6/effect/set", "Fire \\"2\\"");
  first = _ha_ha.takeChoice();
  second = _ha_ha.takeChoice();
  printf("take %d take %d\\n", first, second);
  puts("show 2");
  _ha_ha.show(2); runTeller();
  puts("show 2 again, then past the list");
  _ha_ha.show(2); runTeller();
  _ha_ha.show(3); runTeller();
  runTeller();
  puts("two changes before the teller runs");
  _ha_ha.show(0); _ha_ha.show(1); runTeller();
  puts("broker gone");
  theClient.handler(theClient.arg, "mqtt", MQTT_EVENT_DISCONNECTED, nullptr);
  _ha_ha.show(2); runTeller();
  puts("broker back");
  connected();
  command("fls/a1b2c3d4e5f6/power/set", "OFF");
`)
    expect(lines).toEqual([
      'take -1',
      INIT, 'task ha_tell stack=4096 priority=1',
      // On connection the light stands where the show already is.
      document('choose'), pub('status', 'online'), pub('power', 'ON'), pub('effect', 'Ocean'), SUBSCRIBED,
      'effect 1 take 2 take -1',
      'take 2',
      'take -1',
      'take 0 take -1',
      'show 2', pub('effect', 'Lava'),
      'show 2 again, then past the list',
      'two changes before the teller runs', pub('effect', 'Ocean'),
      'broker gone',
      'broker back',
      document('choose'), pub('status', 'online'), pub('power', 'ON'), pub('effect', 'Lava'), SUBSCRIBED,
      pub('power', 'OFF'),
    ])
  }, 60_000)

  it('reports the show\'s pattern and leaves an effect command unanswered where the show plays none chosen', () => {
    const lines = standIn('follow', `
  _ha_ha.begin();
  connected();
  command("fls/a1b2c3d4e5f6/effect/set", "Lava");
  printf("effect %u\\n", (unsigned)_ha_ha.effect);
  _ha_ha.show(2); runTeller();
  command("fls/a1b2c3d4e5f6/power/set", "OFF");
`)
    expect(lines).toEqual([
      INIT, 'task ha_tell stack=4096 priority=1',
      document('follow'), pub('status', 'online'), pub('power', 'ON'), pub('effect', 'Fire "2"'), SUBSCRIBED,
      'effect 0',
      pub('effect', 'Lava'),
      pub('power', 'OFF'),
    ])
  }, 60_000)

  it('names the one pattern of a show that stays on it, with no task and no answer to an effect command', () => {
    const lines = standIn('list', `
  _ha_ha.begin();
  connected();
  command("fls/a1b2c3d4e5f6/effect/set", "Lava");
  command("fls/a1b2c3d4e5f6/power/set", "OFF");
`)
    expect(lines).toEqual([
      INIT,
      document('list'), pub('status', 'online'), pub('power', 'ON'), pub('effect', 'Fire "2"'), SUBSCRIBED,
      pub('power', 'OFF'),
    ])
  }, 60_000)
})
