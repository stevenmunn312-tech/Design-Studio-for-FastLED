import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { wifiRadioUsedIn } from '../../../build/wifiRadio'
import { evaluateGraphFull } from '../../../state/graphEvaluator'
import type { StudioEdge, StudioNode } from '../../../state/graphStore'
import { NODE_LIBRARY, libraryDefaults } from '../../../state/nodeLibrary'
import { espNowInputSettings, espNowSenderSketch } from '../../../state/peripherals/espNowInput'
import { useHardwareInputStore } from '../../../state/peripherals/hardwareInputStore'
import { unpluggedPreviewKey } from '../../../state/peripherals/sensorPreview'
import { espNowInputValidationIssues } from '../../../utils/espNowInputValidation'
import { generateCpp } from '../../cppGenerator'
import { createControlGraph, controlGraphCpp } from '../../controlGraph'
import { espNowInputEmission } from '../espNowInputCpp'

const nativeGpp = spawnSync('g++', ['--version']).status === 0
const wslGpp = !nativeGpp && process.platform === 'win32'
  && spawnSync('wsl', ['--exec', 'g++', '--version']).status === 0
const compilerPath = (value: string) => wslGpp
  ? value.replace(/\\/g, '/').replace(/^([a-z]):/i, (_, drive: string) => `/mnt/${drive.toLowerCase()}`)
  : value

function node(id: string, nodeType: string, properties: Record<string, unknown> = {}): StudioNode {
  const definition = NODE_LIBRARY.find((entry) => entry.type === nodeType)
    ?? { label: nodeType, category: 'input', inputs: [], outputs: [] }
  return { id, type: 'studioNode', position: { x: 0, y: 0 }, data: {
    label: definition.label, nodeType, category: definition.category,
    properties: { ...libraryDefaults(nodeType), ...properties }, inputs: definition.inputs, outputs: definition.outputs,
  } } as StudioNode
}
const edge = (source: string, sourceHandle: string, target: string, targetHandle: string): StudioEdge =>
  ({ id: [source, sourceHandle, target, targetHandle].join('-'), source, sourceHandle, target, targetHandle }) as StudioEdge
const count = (text: string, part: string) => text.split(part).length - 1

function roomLight(properties: Record<string, unknown> = {}, extra: StudioNode[] = []) {
  const out = node('out', 'MatrixOutput', { width: 8, height: 8 })
  const nodes = [node('room', 'EspNowInput', properties), node('fill', 'SolidColor'), node('dim', 'BrightnessMod'), out, ...extra]
  return { nodes, edges: [edge('fill', 'frame', 'dim', 'frame'), edge('room', 'value', 'dim', 'brightness'), edge('dim', 'frame', 'out', 'frame')] }
}

describe('ESP-NOW Input', () => {
  it('holds settings from a file to their ranges, so only numbers reach the sketch', () => {
    expect(espNowInputSettings({ channel: '6); evil(', valueNumber: 900, timeoutSeconds: 0, whenLost: 'x', fallback: 7 }))
      .toEqual({ channel: 1, valueNumber: 255, timeoutMs: 1000, holdsLast: true, fallback: 1 })
    expect(espNowSenderSketch({ channel: 6, valueNumber: 3 })).toContain('STUDIO_CHANNEL = 6;')
    expect(espNowSenderSketch({ channel: 6, valueNumber: 3 })).toContain('STUDIO_VALUE = 3;')
  })

  it('previews the slider, and the fallback only once the signal is lost', () => {
    const read = (properties: Record<string, unknown> = {}) =>
      evaluateGraphFull([node('room', 'EspNowInput', properties)], [], 0, 8, 8, {}, true, true).outputs.get('room')
    useHardwareInputStore.getState().setPot('room', 0.8)
    expect(read()).toMatchObject({ value: 0.8, connected: true })
    useHardwareInputStore.getState().setButton(unpluggedPreviewKey('room'), true)
    expect(read()).toMatchObject({ value: 0.8, connected: false })
    expect(read({ whenLost: 'Use fallback', fallback: 0.1 })).toMatchObject({ value: 0.1, connected: false })
    useHardwareInputStore.getState().setButton(unpluggedPreviewKey('room'), false)
  })

  it('starts one receiver for several nodes and lists only what they read', () => {
    const { nodes, edges } = roomLight({ channel: 6 }, [node('gain', 'EspNowInput', { channel: 6, valueNumber: 2 })])
    const cpp = generateCpp(nodes, [...edges, edge('gain', 'connected', 'out', 'enabled')])
    expect(count(cpp, 'struct _EnNumber {')).toBe(1)
    expect(count(cpp, 'esp_now_register_recv_cb(_EnNumber::received)')).toBe(2) // ESP32 and ESP8266
    expect(cpp).toContain('_EnNumber _en_room(1);')
    expect(cpp).toContain('_EnNumber _en_gain(2);')
    expect(cpp).toContain('esp_wifi_set_channel(6, WIFI_SECOND_CHAN_NONE);')
    expect(cpp).toContain('bool n_gain_connected = _en_gain.fresh(5000u);')
    // Nothing reads room's Connected.
    expect(cpp).not.toContain('_en_room.fresh(')
    expect(cpp).toContain('float n_room_value = _en_room.heard ? _en_room.value : 0.5f;')
    // It needs the radio, not a network: no credentials and no join.
    expect(cpp).not.toContain('FLS_WIFI_SSID')
    expect(cpp).not.toContain('void _netEnsureConnected()')
    expect(wifiRadioUsedIn(nodes)).toBe(true)
  })

  it('reaches a show or Music Player through the control graph', () => {
    const { nodes, edges } = roomLight()
    const graph = createControlGraph(nodes, edges)
    expect(graph.input('dim', 'brightness', 'float')).toMatchObject({ nodeId: 'room', port: 'value' })
    const emitted = controlGraphCpp(graph)
    expect(emitted.setup.join('\n')).toContain('esp_now_register_recv_cb')
    expect(emitted.helpers.join('\n')).toContain('_EnNumber _en_room(1);')
    expect(emitted.loop.join('\n')).toContain('float n_room_value')
  })

  it('says why a board, a second channel or a board link stops it', () => {
    const { nodes } = roomLight()
    const ids = (list: StudioNode[], fqbn = 'esp32:esp32:esp32c6') => espNowInputValidationIssues(list, fqbn).map((issue) => issue.id)
    expect(ids(nodes)).toEqual([])
    expect(ids(nodes, 'esp8266:esp8266:nodemcuv2')).toEqual([])
    expect(ids(nodes, 'arduino:avr:uno')).toEqual(['esp-now-input-board'])
    expect(ids(nodes, 'esp32:esp32:esp32h2')).toEqual(['esp-now-input-board'])
    expect(ids([...nodes, node('b', 'EspNowInput', { channel: 11 })])).toEqual(['esp-now-input-channel'])
    expect(ids([...nodes, node('in', 'BoardLinkIn')])).toEqual(['esp-now-input-link'])
  })

  it.skipIf(!nativeGpp && !wslGpp)('reads the copied sender\'s packet, and drops what is not one', () => {
    const { helpers } = espNowInputEmission('room', { valueNumber: 3 }, [], new Set(['value']))
    // The packet lines of the code the user copies, run as they stand.
    const sketch = espNowSenderSketch({ valueNumber: 3 })
    const packet = sketch.slice(sketch.indexOf('  uint8_t packet['), sketch.indexOf('  esp_now_send('))
    const source = `#include <cstdint>
#include <cstdio>
#include <cstring>
#include <cmath>
static uint32_t clockMs = 0;
static uint32_t millis() { return clockMs; }
${helpers.join('\n')}
_EnNumber other(4);
static const uint8_t STUDIO_VALUE = 3;
static void send(float value, int cut = 0) {
${packet}
  _EnNumber::take(packet, (int)sizeof(packet) - cut);
}
static void show() { printf("%d %.2f %d\\n", (int)_en_room.heard, (double)_en_room.value, (int)_en_room.fresh(5000u)); }
int main() {
  show();
  clockMs = 1000; send(0.25f); show();
  send(0.9f, 1); show();           // short packet
  send(NAN); show();
  send(9.0f); show();
  clockMs = 6000; show();
  clockMs = 6001; show();
  printf("%d\\n", (int)other.heard);
}
`
    const dir = mkdtempSync(path.join(tmpdir(), 'esp-now-input-'))
    try {
      const file = path.join(dir, 'test.cpp'), binary = path.join(dir, 'test.out')
      writeFileSync(file, source)
      const run = (command: string, args: string[]) => wslGpp
        ? execFileSync('wsl', ['--exec', command, ...args], { encoding: 'utf8' }) : execFileSync(command, args, { encoding: 'utf8' })
      run('g++', ['-std=c++11', '-Wall', '-Wextra', '-o', compilerPath(binary), compilerPath(file)])
      expect(run(compilerPath(binary), []).trim().split(/\r?\n/)).toEqual([
        '0 0.00 0', '1 0.25 1', '1 0.25 1', '1 0.25 1', '1 1.00 1', '1 1.00 1', '1 1.00 0', '0',
      ])
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  }, 60_000)
})
