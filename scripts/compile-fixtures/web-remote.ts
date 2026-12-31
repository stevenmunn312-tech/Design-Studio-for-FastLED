/**
 * Generate the Web Remote compile fixtures: `list-32`, a full remote (32
 * controls, all eight types, three of them Dials, one of those log) on the
 * list page, for one ESP32 and one ESP8266. See docs/design/networking.md#web-remote.
 */
import { createHash } from 'node:crypto'
import { mkdirSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { generateCpp } from '../../src/codegen/cppGenerator'
import type { StudioEdge, StudioNode } from '../../src/state/graphStore'
import { NODE_LIBRARY, libraryDefaults } from '../../src/state/nodeLibrary'
import { useNetworkCredentialsStore } from '../../src/state/peripherals/networkCredentials'
import {
  MAX_WEB_REMOTE_CONTROLS, WEB_REMOTE_CONTROL_TYPES, webRemoteOutputs, webRemotePortId,
  type WebRemoteControlType,
} from '../../src/state/peripherals/webRemote'

function node(id: string, nodeType: string, properties: Record<string, unknown> = {}): StudioNode {
  const definition = NODE_LIBRARY.find((entry) => entry.type === nodeType)
  const merged = { ...libraryDefaults(nodeType), ...properties }
  return { id, type: 'studioNode', position: { x: 0, y: 0 }, data: {
    label: nodeType, nodeType, category: definition?.category ?? 'output', properties: merged,
    inputs: definition?.inputs ?? [],
    outputs: nodeType === 'WebRemoteInput' ? webRemoteOutputs(merged.controls) : definition?.outputs ?? [],
  } } as StudioNode
}

const edge = (source: string, sourceHandle: string, target: string, targetHandle: string): StudioEdge =>
  ({ id: `${source}-${sourceHandle}-${target}-${targetHandle}`, source, sourceHandle, target, targetHandle }) as StudioEdge

// Every type once, two more Dials (one log), then sliders up to the limit.
const types: WebRemoteControlType[] = [...WEB_REMOTE_CONTROL_TYPES, 'Dial', 'Dial']
while (types.length < MAX_WEB_REMOTE_CONTROLS) types.push('Slider')
const logDial = types.lastIndexOf('Dial')
const controls = types.map((type, index) => ({
  id: `c${index}`,
  type,
  label: `${type} ${index + 1}`,
  properties: index === logDial ? { min: 0.01, max: 1, step: 0.01, initial: 0.5, scale: 'log' } : {},
}))

const portOf = (type: WebRemoteControlType, index = types.indexOf(type)) => webRemotePortId(`c${index}`)

// The Board is the ESP32 DevKit or the ESP8266 D1 mini; the LED pin follows it.
const sketch = (profileId: string, dataPin: number) => generateCpp([
  node('board-root', 'Board', { profileId }),
  node('remote', 'WebRemoteInput', { controls }),
  node('fill', 'SolidColor'), node('dim', 'BrightnessMod'), node('dim2', 'BrightnessMod'), node('text', 'Text'),
  node('out', 'MatrixOutput', { width: 8, height: 8, dataPin }),
], [
  edge('remote', portOf('Colour Picker'), 'fill', 'color'),
  edge('fill', 'frame', 'dim', 'frame'),
  edge('remote', portOf('Slider'), 'dim', 'brightness'),
  edge('dim', 'frame', 'dim2', 'frame'),
  edge('remote', portOf('Dial', logDial), 'dim2', 'brightness'),
  edge('dim2', 'frame', 'text', 'base'),
  edge('remote', portOf('Text Entry'), 'text', 'text'),
  edge('text', 'frame', 'out', 'frame'),
])

useNetworkCredentialsStore.getState().setCredentials('board-root', { ssid: 'bench-network', password: 'fixture-only' })

const sketches: Record<string, string> = {
  'list-32': sketch('esp32-generic-devkit-38pin', 27),
  'list-32-esp8266': sketch('esp8266-lolin-d1-mini', 5),
}

const outDir = resolve(process.argv[2] ?? 'artifacts/web-remote-compile')
mkdirSync(outDir, { recursive: true })
const manifest: Record<string, { bytes: number; sha256: string }> = {}
for (const [name, source] of Object.entries(sketches)) {
  // Every control reaches the firmware, or the compile would prove less than it says.
  const missing = controls.filter((control) => !source.includes(`// ${control.label}\n`))
  if (!source.includes('_wrPage_') || missing.length > 0) throw new Error(`${name}.ino is missing controls`)
  writeFileSync(resolve(outDir, `${name}.ino`), source, 'utf8')
  manifest[name] = { bytes: Buffer.byteLength(source), sha256: createHash('sha256').update(source).digest('hex') }
  console.log(`${name}.ino  ${manifest[name].bytes} bytes`)
}
writeFileSync(resolve(outDir, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`, 'utf8')
