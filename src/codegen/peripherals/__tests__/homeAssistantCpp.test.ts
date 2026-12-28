import { afterEach, describe, expect, it } from 'vitest'
import { boardLinkStartValue, isNetworkEndpointNodeType } from '../../../build/boardLinks'
import { wifiRadioUsedIn } from '../../../build/wifiRadio'
import { evaluateGraphFull } from '../../../state/graphEvaluator'
import type { StudioEdge, StudioNode } from '../../../state/graphStore'
import { NODE_LIBRARY, libraryDefaults } from '../../../state/nodeLibrary'
import { boardNetworkCredentialsKey } from '../../../state/peripherals/boardNetwork'
import { useHardwareInputStore } from '../../../state/peripherals/hardwareInputStore'
import {
  HOME_ASSISTANT_EFFECTS_MAX, homeAssistantEffectsFromText, homeAssistantOutputs, homeAssistantPreviewKey,
  homeAssistantSettings,
} from '../../../state/peripherals/homeAssistant'
import { mqttBrokerOf, mqttBrokerUsable, mqttHostProblem, mqttLoginProblem } from '../../../state/peripherals/mqttBroker'
import { useNetworkCredentialsStore, type NetworkCredentials } from '../../../state/peripherals/networkCredentials'
import { sketchUsesNetwork } from '../../../utils/wireTime'
import { generateCpp } from '../../cppGenerator'
import { createControlGraph, controlGraphCpp } from '../../controlGraph'
import { homeAssistantDiscoveryJson, homeAssistantFirmware } from '../homeAssistantCpp'
import { networkUsedIn } from '../networkCpp'
import { STAND_IN_CLIENT, runStandIn, standInCompiler } from './homeAssistantStandIn'

function node(id: string, nodeType: string, properties: Record<string, unknown> = {}): StudioNode {
  const definition = NODE_LIBRARY.find((entry) => entry.type === nodeType)
  if (!definition) throw new Error(`no node type ${nodeType}`)
  return { id, type: 'studioNode', position: { x: 0, y: 0 }, data: {
    label: definition.label, nodeType, category: definition.category,
    properties: { ...libraryDefaults(nodeType), ...properties }, inputs: definition.inputs, outputs: definition.outputs,
  } } as StudioNode
}
const edge = (source: string, sourceHandle: string, target: string, targetHandle: string): StudioEdge =>
  ({ id: [source, sourceHandle, target, targetHandle].join('-'), source, sourceHandle, target, targetHandle }) as StudioEdge
const count = (text: string, part: string) => text.split(part).length - 1

/** A graph with no Board keeps its network settings under the primary's id. */
const BOARD_KEY = boardNetworkCredentialsKey(null)
const setBroker = (patch: Partial<NetworkCredentials>) => useNetworkCredentialsStore.getState().setCredentials(BOARD_KEY, patch)
const EFFECTS = ['Party', 'Ocean', 'Lava', 'Forest']

/** A light Home Assistant can switch, dim and recolour: every output read. */
function light(properties: Record<string, unknown> = { effects: EFFECTS }) {
  const nodes = [
    node('ha', 'HomeAssistantInput', properties), node('bank', 'PaletteBank'), node('plasma', 'Plasma'),
    node('out', 'MatrixOutput', { width: 8, height: 8 }),
  ]
  const edges = [
    edge('ha', 'on', 'out', 'enabled'), edge('ha', 'brightness', 'out', 'brightness'), edge('ha', 'effect', 'bank', 'select'),
    edge('bank', 'palette', 'plasma', 'paletteIn'), edge('plasma', 'frame', 'out', 'frame'),
  ]
  return { nodes, edges }
}

afterEach(() => useNetworkCredentialsStore.getState().removeCredentials(BOARD_KEY))

describe('Home Assistant', () => {
  it('holds settings from a file to one line of text and a level', () => {
    const many = Array.from({ length: 40 }, (_, index) => `Effect ${index}`)
    expect(homeAssistantSettings({
      name: ' Den\n"; evil(\u2028 ', effects: ['Fire', ' Fire ', '', 7, 'A\tB\r\nC', 'x'.repeat(50)], startOn: 'no', startBrightness: 9,
    })).toEqual({ name: 'Den "; evil(', effects: ['Fire', 'A B C', 'x'.repeat(32)], startOn: true, startLevel: 255 })
    expect(homeAssistantSettings({ name: '', effects: 'Fire', startOn: false, startBrightness: 0.5 }))
      .toEqual({ name: 'LED Lights', effects: [], startOn: false, startLevel: 128 })
    expect(homeAssistantSettings({ effects: many }).effects).toHaveLength(HOME_ASSISTANT_EFFECTS_MAX)
    expect(homeAssistantEffectsFromText('Rainbow\r\n\n  Fire  \nRainbow\n')).toEqual(['Rainbow', 'Fire'])
  })

  it('reads 0 brightness while off, in 255ths while on, and keeps Effect inside the list', () => {
    const settings = homeAssistantSettings({ effects: EFFECTS, startBrightness: 0.5 })
    expect(homeAssistantOutputs(settings)).toEqual({ on: true, brightness: 128 / 255, effect: 0 })
    expect(homeAssistantOutputs(settings, { on: false, brightness: 1, effect: 2 })).toEqual({ on: false, brightness: 0, effect: 2 })
    expect(homeAssistantOutputs(settings, { brightness: 0.2, effect: 99 })).toEqual({ on: true, brightness: 51 / 255, effect: 3 })
    expect(homeAssistantOutputs(homeAssistantSettings({}), { effect: 3 }).effect).toBe(0)
  })

  it('previews the controls on the node, from the start values until one is used', () => {
    const read = () => evaluateGraphFull(
      [node('preview', 'HomeAssistantInput', { effects: EFFECTS, startOn: false, startBrightness: 0.4 })], [], 0, 8, 8, {}, true, true,
    ).outputs.get('preview')
    expect(read()).toMatchObject({ on: false, brightness: 0, effect: 0 })
    useHardwareInputStore.getState().setButton('preview', true)
    expect(read()).toMatchObject({ on: true, brightness: 102 / 255, effect: 0 })
    useHardwareInputStore.getState().setPot(homeAssistantPreviewKey('preview', 'brightness'), 1)
    useHardwareInputStore.getState().setPot(homeAssistantPreviewKey('preview', 'effect'), 2)
    expect(read()).toMatchObject({ on: true, brightness: 1, effect: 2 })
  })

  it('announces only what the graph reads, in a document no name can break out of', () => {
    const all = new Set(['on', 'brightness', 'effect'])
    const props = { name: 'Bob\'s "Den" \\ 1', effects: ['Fire "2"', 'Ünïcode ✓'] }
    expect(JSON.parse(homeAssistantDiscoveryJson(props, all, 'a1b2c3d4e5f6'))).toEqual({
      '~': 'fls/a1b2c3d4e5f6',
      name: null,
      unique_id: 'fls_a1b2c3d4e5f6',
      availability_topic: '~/status',
      command_topic: '~/power/set',
      state_topic: '~/power',
      brightness_command_topic: '~/brightness/set',
      brightness_state_topic: '~/brightness',
      effect_command_topic: '~/effect/set',
      effect_state_topic: '~/effect',
      effect_list: ['Fire "2"', 'Ünïcode ✓'],
      device: { identifiers: ['fls_a1b2c3d4e5f6'], name: 'Bob\'s "Den" \\ 1', manufacturer: 'Design Studio for FastLED' },
      // Home Assistant asks every discovery message to name the application that wrote it.
      origin: { name: 'Design Studio for FastLED' },
    })
    const keys = (ports: string[], effects: string[] = EFFECTS) =>
      Object.keys(JSON.parse(homeAssistantDiscoveryJson({ effects }, new Set(ports), 'a1b2c3d4e5f6')) as object)
    expect(keys(['on'])).toEqual(['~', 'name', 'unique_id', 'availability_topic', 'command_topic', 'state_topic', 'device', 'origin'])
    expect(keys(['brightness'])).toContain('brightness_command_topic')
    expect(keys(['brightness'])).not.toContain('effect_list')
    // An effect list needs names as well as a reader.
    expect(keys(['effect'], [])).not.toContain('effect_list')
  })

  it('refuses a broker address or login the sketch could not use', () => {
    expect(mqttBrokerOf({ ssid: '', password: '', mqttHost: ' ha.local ', mqttPort: 70000 }))
      .toEqual({ host: 'ha.local', port: 1883, username: '', password: '' })
    for (const host of ['192.168.1.10', 'homeassistant.local', 'broker-1.example.com']) expect(mqttHostProblem(host)).toBeNull()
    for (const host of ['mqtt://ha.local', 'ha.local:1883', 'ha local', 'ha.local/x', '"; evil("', '-ha', 'ha..local', 'a'.repeat(254)]) {
      expect(mqttHostProblem(host), host).not.toBeNull()
    }
    expect(mqttLoginProblem('p"a\\ss wörd')).toBeNull()
    expect(mqttLoginProblem('line\nbreak')).not.toBeNull()
    expect(mqttLoginProblem('x'.repeat(129))).not.toBeNull()
    expect(mqttBrokerUsable({ host: '', port: 1883, username: '', password: '' })).toBe(false)
    expect(mqttBrokerUsable({ host: 'ha.local', port: 1883, username: 'a\u0000b', password: '' })).toBe(false)
    expect(mqttBrokerUsable({ host: 'ha.local', port: 1883, username: '', password: '' })).toBe(true)
  })

  it('carries no MQTT client and starts no network until this computer has a broker', () => {
    const { nodes, edges } = light({ effects: EFFECTS, startBrightness: 0.5 })
    // The outputs are the start values and nothing else.
    expect(homeAssistantFirmware('ha', { effects: EFFECTS, startOn: false, startBrightness: 0.5 }, nodes, new Set(['on', 'brightness', 'effect'])))
      .toMatchObject({ include: null, globals: null, loop: [
        '  bool n_ha_on = false;', '  float n_ha_brightness = n_ha_on ? 128 / 255.0f : 0.0f;', '  float n_ha_effect = 0.0f;',
      ] })
    const cpp = generateCpp(nodes, edges)
    for (const absent of ['mqtt', '_ha_ha', '_netEnsureConnected', 'WiFi']) expect(cpp, absent).not.toContain(absent)
    // Constants now, which the sketch folds: a light that is on at half brightness.
    expect(cpp).toContain('float n_ha_brightness = 128 / 255.0f;')
    expect(cpp).toContain('float n_ha_effect = 0.0f;')
    // It still means to use the network, so its board is still checked for one.
    expect(networkUsedIn(nodes)).toBe(true)
    expect(wifiRadioUsedIn(nodes)).toBe(true)
    expect(sketchUsesNetwork(nodes)).toBe(false)
    // A broker that cannot be used is no broker: nothing of it reaches the sketch.
    setBroker({ mqttHost: 'ha.local"; evil("' })
    expect(generateCpp(nodes, edges)).not.toContain('evil')
    expect(generateCpp(nodes, edges)).not.toContain('mqtt')
  })

  it('emits the client for both ESP32 core generations, with the login escaped', () => {
    setBroker({ mqttHost: 'homeassistant.local', mqttPort: 1884, mqttUser: 'studio', mqttPassword: 'p"a\\ss' })
    const { nodes, edges } = light({ name: 'Den "1"', effects: ['Fire "2"', 'Ocean'], startBrightness: 0.5 })
    const cpp = generateCpp(nodes, edges)
    expect(count(cpp, '#include <mqtt_client.h>')).toBe(1)
    expect(count(cpp, 'struct _HaLight_ha {')).toBe(1)
    expect(cpp).toContain('static const char *const _haFx_ha[] = {"Fire \\"2\\"", "Ocean"};')
    // Core 3 (IDF 5) and core 2 (IDF 4.4) lay the settings out differently.
    expect(cpp).toContain('#if ESP_ARDUINO_VERSION_MAJOR >= 3')
    expect(cpp).toContain('config.broker.address.hostname = "homeassistant.local";')
    expect(cpp).toContain('config.broker.address.port = 1884;')
    expect(cpp).toContain('config.credentials.username = "studio";')
    expect(cpp).toContain('config.credentials.authentication.password = "p\\"a\\\\ss";')
    expect(cpp).toContain('config.host = "homeassistant.local";')
    expect(cpp).toContain('config.port = 1884;')
    expect(cpp).toContain('config.password = "p\\"a\\\\ss";')
    // The device's name rides inside the JSON, escaped once for JSON and once for C++.
    expect(cpp).toContain('\\"name\\":\\"Den \\\\\\"1\\\\\\"\\"')
    expect(cpp).toContain('volatile uint8_t level = 128;')
    expect(cpp).toContain('if (!_ha_ha.begun && _netConnected()) _ha_ha.begin();')
    expect(cpp).toContain('float n_ha_brightness = n_ha_on ? _ha_ha.level / 255.0f : 0.0f;')
    expect(cpp).toContain('float n_ha_effect = (float)_ha_ha.effect;')
    // The shared network comes up for it, once.
    expect(count(cpp, 'void _netEnsureConnected()')).toBeGreaterThan(0)
    expect(sketchUsesNetwork(nodes)).toBe(true)
  })

  it('leaves out every part of a feature nothing reads', () => {
    setBroker({ mqttHost: '192.168.1.10' })
    const { nodes, edges } = light()
    const onlyPower = generateCpp(nodes, edges.filter((entry) => entry.source !== 'ha' || entry.sourceHandle === 'on'))
    expect(onlyPower).toContain('bool n_ha_on = _ha_ha.on;')
    for (const absent of ['uint8_t level', 'sayLevel', 'brightness/set', '_haFx_ha', 'effect/set', 'config.credentials.username', 'config.password']) {
      expect(onlyPower, absent).not.toContain(absent)
    }
    // Brightness reads the power too, so the switch still works with one wire.
    const onlyLevel = generateCpp(nodes, edges.filter((entry) => entry.source !== 'ha' || entry.sourceHandle === 'brightness'))
    expect(onlyLevel).toContain('bool n_ha_on = _ha_ha.on;')
    expect(onlyLevel).toContain('brightness/set')
    expect(onlyLevel).not.toContain('effect/set')
    // Effect wired with no names: nothing to offer, and the output rests at 0.
    const noNames = homeAssistantFirmware('ha', { effects: [] }, nodes, new Set(['effect']))
    expect(noNames.globals).not.toContain('effect')
    expect(noNames.loop.join('\n')).toContain('float n_ha_effect = 0.0f;')
    // Wired to nothing, the node is not in the sketch at all.
    expect(generateCpp(nodes, edges.filter((entry) => entry.source !== 'ha'))).not.toContain('mqtt')
  })

  it('reaches a show or Music Player through the control graph, bringing the network with it', () => {
    const { nodes, edges } = light()
    const graph = createControlGraph(nodes, edges)
    expect(graph.input('out', 'brightness', 'float')).toMatchObject({ nodeId: 'ha', port: 'brightness' })
    expect(graph.input('out', 'enabled', 'bool')).toMatchObject({ nodeId: 'ha', port: 'on' })
    const idle = controlGraphCpp(graph)
    expect(idle.helpers.join('\n')).not.toContain('mqtt')
    expect(idle.loop.join('\n')).toContain('bool n_ha_on = true;')

    setBroker({ mqttHost: '192.168.1.10' })
    // Effect unwired here: the control graph emits every wired port of a source.
    const live = createControlGraph(nodes, edges.filter((entry) => entry.sourceHandle !== 'effect'))
    live.input('out', 'brightness', 'float')
    live.input('out', 'enabled', 'bool')
    const emitted = controlGraphCpp(live)
    expect(emitted.includes.join('\n')).toContain('#include <mqtt_client.h>')
    expect(emitted.helpers.join('\n')).toContain('void _netEnsureConnected()')
    expect(emitted.helpers.join('\n')).toContain('_HaLight_ha _ha_ha;')
    expect(emitted.loop.join('\n')).toContain('if (!_ha_ha.begun && _netConnected()) _ha_ha.begin();')
    expect(emitted.helpers.join('\n')).toContain('brightness/set')
    expect(emitted.helpers.join('\n')).not.toContain('effect/set')
  })

  it('is a network endpoint for several boards, starting each link at its start value', () => {
    expect(isNetworkEndpointNodeType('HomeAssistantInput')).toBe(true)
    const off = node('ha', 'HomeAssistantInput', { startOn: false, startBrightness: 0.5 })
    expect(boardLinkStartValue(off, 'on', 'bool')).toBe(false)
    expect(boardLinkStartValue(off, 'brightness', 'float')).toBe(0)
    expect(boardLinkStartValue(off, 'effect', 'float')).toBe(0)
    const on = node('ha', 'HomeAssistantInput', { startBrightness: 0.5 })
    expect(boardLinkStartValue(on, 'on', 'bool')).toBe(true)
    expect(boardLinkStartValue(on, 'brightness', 'float')).toBeCloseTo(128 / 255)
  })

  it.skipIf(!standInCompiler)('takes Home Assistant\'s commands, and nothing else, on a stand-in client', () => {
    setBroker({ mqttHost: 'ha.local', mqttUser: 'studio', mqttPassword: 'secret' })
    const props = { name: 'Den "1"', effects: ['Fire "2"', 'Ocean', 'Lava'], startBrightness: 0.5 }
    const firmware = homeAssistantFirmware('ha', props, [], new Set(['on', 'brightness', 'effect']))
    const lines = runStandIn(`${STAND_IN_CLIENT}
${firmware.globals}
static void command(const char *topic, const char *data, int total = -1, int offset = 0) {
  esp_mqtt_event_t message = { topic, (int)strlen(topic), data, (int)strlen(data), total < 0 ? (int)strlen(data) : total, offset };
  theClient.handler(theClient.arg, "mqtt", MQTT_EVENT_DATA, &message);
  printf("  state on=%d level=%u effect=%u\\n", (int)_ha_ha.on, (unsigned)_ha_ha.level, (unsigned)_ha_ha.effect);
}
int main() {
  _ha_ha.begin();
  theClient.handler(theClient.arg, "mqtt", MQTT_EVENT_CONNECTED, nullptr);
  command("fls/a1b2c3d4e5f6/power/set", "OFF");
  command("fls/a1b2c3d4e5f6/power/set", "on");            // not Home Assistant's payload
  command("fls/a1b2c3d4e5f6/brightness/set", "40");
  command("fls/a1b2c3d4e5f6/brightness/set", "999");      // held to the scale
  command("fls/a1b2c3d4e5f6/brightness/set", "4x");
  command("fls/a1b2c3d4e5f6/brightness/set", "1000");
  command("fls/a1b2c3d4e5f6/brightness/set", "");
  command("fls/a1b2c3d4e5f6/effect/set", "Lava");
  command("fls/a1b2c3d4e5f6/effect/set", "Fire \\"2\\"");
  command("fls/a1b2c3d4e5f6/effect/set", "Lav");            // a name in part is no name
  command("fls/a1b2c3d4e5f6/effect/set", "Nope");
  command("fls/a1b2c3d4e5f6/power/set", "ON", 4000);       // one piece of a longer message
  command("fls/a1b2c3d4e5f6/power/set", "ON", -1, 2);
  command("fls/000000000000/power/set", "ON");             // another light's topic
  command("fls/a1b2c3d4e5f6/", "ON");
  command("fls/a1b2c3d4e5f6/power/set", "ON");
  // A heap too short for the document: none is sent, since an empty one would remove the light.
  reserveFails() = true;
  theClient.handler(theClient.arg, "mqtt", MQTT_EVENT_CONNECTED, nullptr);
}
`)
    expect(lines[0]).toBe('init ha.local:1883 id=a1b2c3d4e5f6 user=studio pass=secret will=fls/a1b2c3d4e5f6/status=offline retain=1 keepalive=30')
    // On connection: the document, exactly as the app builds it, then where the light stands.
    const document = homeAssistantDiscoveryJson(props, new Set(['on', 'brightness', 'effect']), 'a1b2c3d4e5f6')
    expect(lines.slice(1, 7)).toEqual([
      `pub homeassistant/light/fls_a1b2c3d4e5f6/config = ${document} (q0 r1)`,
      'pub fls/a1b2c3d4e5f6/status = online (q0 r1)',
      'pub fls/a1b2c3d4e5f6/power = ON (q0 r1)',
      'pub fls/a1b2c3d4e5f6/brightness = 128 (q0 r1)',
      'pub fls/a1b2c3d4e5f6/effect = Fire "2" (q0 r1)',
      'sub fls/a1b2c3d4e5f6/+/set q0',
    ])
    expect(lines.slice(7, -5)).toEqual([
      'pub fls/a1b2c3d4e5f6/power = OFF (q0 r1)', '  state on=0 level=128 effect=0',
      '  state on=0 level=128 effect=0',
      'pub fls/a1b2c3d4e5f6/brightness = 40 (q0 r1)', '  state on=0 level=40 effect=0',
      'pub fls/a1b2c3d4e5f6/brightness = 255 (q0 r1)', '  state on=0 level=255 effect=0',
      '  state on=0 level=255 effect=0',
      '  state on=0 level=255 effect=0',
      '  state on=0 level=255 effect=0',
      'pub fls/a1b2c3d4e5f6/effect = Lava (q0 r1)', '  state on=0 level=255 effect=2',
      'pub fls/a1b2c3d4e5f6/effect = Fire "2" (q0 r1)', '  state on=0 level=255 effect=0',
      '  state on=0 level=255 effect=0',
      '  state on=0 level=255 effect=0',
      '  state on=0 level=255 effect=0',
      '  state on=0 level=255 effect=0',
      '  state on=0 level=255 effect=0',
      '  state on=0 level=255 effect=0',
      'pub fls/a1b2c3d4e5f6/power = ON (q0 r1)', '  state on=1 level=255 effect=0',
    ])
    expect(lines.slice(-5)).toEqual([
      'pub fls/a1b2c3d4e5f6/status = online (q0 r1)',
      'pub fls/a1b2c3d4e5f6/power = ON (q0 r1)',
      'pub fls/a1b2c3d4e5f6/brightness = 255 (q0 r1)',
      'pub fls/a1b2c3d4e5f6/effect = Fire "2" (q0 r1)',
      'sub fls/a1b2c3d4e5f6/+/set q0',
    ])
  }, 60_000)
})
