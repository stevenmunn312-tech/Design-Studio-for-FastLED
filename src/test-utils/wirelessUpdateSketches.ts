/**
 * One sketch per place the wireless-update listener has to fit: the three
 * generators, both chip families, another page already announcing the board, a HUB75 panel, and
 * each Music Source. The codegen test reads them and
 * `npm run gen:compile-fixtures -- wireless-updates` compiles them.
 */
import { generateCpp } from '../codegen/cppGenerator'
import { generateShowSketch } from '../codegen/showGenerator'
import type { GroupRegistry } from '../state/graphEvaluator'
import type { StudioEdge, StudioNode } from '../state/graphStore'
import { NODE_LIBRARY, libraryDefaults } from '../state/nodeLibrary'
import { useNetworkCredentialsStore } from '../state/peripherals/networkCredentials'
import { buildShowPlayer } from '../utils/showUpload'

function node(id: string, nodeType: string, properties: Record<string, unknown> = {}): StudioNode {
  const definition = NODE_LIBRARY.find((entry) => entry.type === nodeType)
  return { id, type: 'studioNode', position: { x: 0, y: 0 }, data: {
    label: definition?.label ?? nodeType, nodeType, category: definition?.category ?? 'output',
    properties: { ...libraryDefaults(nodeType), ...properties },
    inputs: definition?.inputs ?? [], outputs: definition?.outputs ?? [],
  } } as StudioNode
}
const edge = (source: string, sourceHandle: string, target: string, targetHandle: string): StudioEdge =>
  ({ id: `${source}-${sourceHandle}-${target}-${targetHandle}`, source, sourceHandle, target, targetHandle }) as StudioEdge

export const WIRELESS_TEST_PASSWORD = 'fixture-only-pass'
const BOARD_ID = 'board-root'

const groups = {
  a: { nodes: [node('plasma', 'Plasma'), node('end', 'GroupOutput')], edges: [edge('plasma', 'frame', 'end', 'frame')] },
  b: { nodes: [node('noise', 'Noise'), node('end', 'GroupOutput')], edges: [edge('noise', 'frame', 'end', 'frame')] },
} as unknown as GroupRegistry

/** Every sketch by name, with the switch on or off. */
export function wirelessUpdateSketches(on: boolean, otaPassword = WIRELESS_TEST_PASSWORD): Record<string, string> {
  const store = useNetworkCredentialsStore.getState()
  store.setCredentials('master', { accessCode: 'fixture-code' })
  store.setCredentials(BOARD_ID, { ssid: 'bench-network', password: 'fixture-only', otaPassword })
  try {
    const board = (profileId = 'esp32-generic-devkit-38pin') => node(BOARD_ID, 'Board', { profileId, wirelessUpdates: on })
    const matrix = (props: Record<string, unknown> = {}) => node('out', 'MatrixOutput', { width: 8, height: 8, dataPin: 27, ...props })
    const fill = [node('plasma', 'Plasma')]
    const frame = [edge('plasma', 'frame', 'out', 'frame')]
    const set = node('set', 'PatternCollection', { patternIds: ['a', 'b'] })
    const slideshow = (extra: StudioNode[] = []) => generateShowSketch(
      [board(), set, node('show', 'PatternSlideshow'), matrix(), ...extra],
      [edge('set', 'patternset', 'show', 'patternset'), edge('show', 'frame', 'out', 'frame')], groups)
    const music = (master: Record<string, unknown>, extra: StudioNode[] = []) => buildShowPlayer(
      [board(), node('amp', 'Amplifier'), node('master', 'PatternMaster', master), set, matrix(), ...extra],
      [edge('set', 'patternset', 'master', 'patternset'), edge('master', 'frame', 'out', 'frame')], groups,
      { patternSet: ['a', 'b'], bakedAudio: false, preferredTrack: '', genericPlayer: true })
    return {
      normal: generateCpp([board(), ...fill, matrix()], frame, groups),
      'normal-esp8266': generateCpp([board('esp8266-lolin-d1-mini'), ...fill, matrix({ dataPin: 5 })], frame, groups),
      'normal-web-remote': generateCpp(
        [board(), ...fill, matrix(), node('remote', 'WebRemoteInput', { controls: [{ id: 'level', type: 'Slider', label: 'Level', properties: {} }] }), node('bright', 'BrightnessMod')],
        [edge('plasma', 'frame', 'bright', 'frame'), edge('remote', 'remote:level', 'bright', 'brightness'), edge('bright', 'frame', 'out', 'frame')],
        groups),
      'normal-hub75': generateCpp([board(), ...fill, matrix({ chipset: 'HUB75', width: 64, height: 32 })], frame, groups),
      show: slideshow(),
      'show-listening': generateShowSketch(
        [board(), set, node('show', 'PatternSlideshow', { audioReactive: true, beatTransitions: true }), matrix(),
          node('mic', 'MicInput', { i2sWs: 25, i2sSck: 26, i2sSd: 33 }), node('heard', 'Audio', { sourceId: 'mic' })],
        [edge('set', 'patternset', 'show', 'patternset'), edge('show', 'frame', 'out', 'frame'), edge('heard', 'audio', 'show', 'audio')], groups),
      'music-sd': music({}, [node('sd', 'SDCard')]),
      'music-radio': music({ musicSource: 'Internet Radio', stations: [{ name: 'Test', url: 'http://radio.example.com/stream.mp3' }] }),
      // No station built in: the phone page supplies them.
      'music-radio-page': music({ musicSource: 'Internet Radio', stationPage: true }),
      'music-bluetooth': music({ musicSource: 'Bluetooth' }),
    }
  } finally {
    store.removeCredentials(BOARD_ID)
    store.removeCredentials('master')
  }
}
