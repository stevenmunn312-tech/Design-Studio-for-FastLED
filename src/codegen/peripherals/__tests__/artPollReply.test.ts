import { describe, expect, it } from 'vitest'
import { generateCpp } from '../../cppGenerator'
import type { StudioEdge, StudioNode } from '../../../state/graphStore'
import { libraryDefaults, NODE_LIBRARY } from '../../../state/nodeLibrary'
import { artPollBindIndex, artPollReplyCpp } from '../artPollReplyCpp'

function node(id: string, nodeType: string, properties: Record<string, unknown> = {}): StudioNode {
  const definition = NODE_LIBRARY.find((entry) => entry.type === nodeType)
  return {
    id,
    type: 'studioNode',
    position: { x: 0, y: 0 },
    data: {
      label: definition?.label ?? nodeType,
      nodeType,
      category: definition?.category ?? 'input',
      properties: { ...libraryDefaults(nodeType), ...properties },
      inputs: definition?.inputs ?? [],
      outputs: definition?.outputs ?? [],
    },
  } as StudioNode
}

const edge = (id: string, source: string, sourceHandle: string, target: string, targetHandle: string) =>
  ({ id, source, sourceHandle, target, targetHandle }) as StudioEdge

/** DMX inputs, each driving the brightness of a fill on its own LED output through channel 1. */
function receiverGraph(inputs: Record<string, Record<string, unknown>>, extra: StudioNode[] = []) {
  const nodes: StudioNode[] = [node('board', 'Board', { wifiHostname: 'stage-left' }), ...extra]
  const edges: StudioEdge[] = []
  Object.entries(inputs).forEach(([id, props], index) => {
    nodes.push(
      node(id, 'DMXInput', props),
      node(`${id}-ch`, 'DMXChannel', { channel: 1 }),
      node(`${id}-fill`, 'SolidColor', { r: 255, g: 120, b: 40 }),
      node(`${id}-fade`, 'BrightnessMod'),
      node(`${id}-out`, 'MatrixOutput', { width: 8, height: 1, dataPin: 5 + index }),
    )
    edges.push(
      edge(`${id}-e1`, id, 'dmx', `${id}-ch`, 'dmx'),
      edge(`${id}-e2`, `${id}-fill`, 'frame', `${id}-fade`, 'frame'),
      edge(`${id}-e3`, `${id}-ch`, 'value', `${id}-fade`, 'brightness'),
      edge(`${id}-e4`, `${id}-fade`, 'frame', `${id}-out`, 'frame'),
    )
  })
  return { nodes, edges }
}

const count = (text: string, part: string) => text.split(part).length - 1

describe('Art-Net discovery', () => {
  it('answers an ArtPoll for the universe the input listens on', () => {
    const { nodes, edges } = receiverGraph({ dmx: { inputMode: 'Art-Net', universe: 7 } })
    const cpp = generateCpp(nodes, edges)
    expect(cpp).toContain('static void _artPollReply(WiFiUDP &udp, IPAddress to, uint16_t universe, uint8_t bindIndex, bool live) {')
    expect(cpp).toContain('if (_artOp_dmx == 0x2000u && _artAsked_dmx) {')
    expect(cpp).toContain('_artPollReply(_artnetUdp_dmx, _artnetUdp_dmx.remoteIP(), 7, 1, _dmxLive_dmx);')
    expect(cpp).toContain('strncpy((char *)r + 26, "stage-left", 17);')
    expect(cpp).toContain('IPAddress ip = WiFi.localIP();')
    expect(cpp).toContain('WiFi.macAddress(r + 201);')
  })

  it('still takes ArtDmx only with its whole header', () => {
    const { nodes, edges } = receiverGraph({ dmx: { inputMode: 'Art-Net', universe: 7 } })
    const cpp = generateCpp(nodes, edges)
    expect(cpp).toContain('if (_artLen_dmx >= 14 && memcmp(_artBuf_dmx, "Art-Net\\0", 8) == 0) {')
    expect(cpp).toContain('} else if (_artOp_dmx == 0x5000u && _artLen_dmx >= 18 && _artUni_dmx == 7) {')
  })

  it('answers a targeted poll only inside its range', () => {
    const { nodes, edges } = receiverGraph({ dmx: { inputMode: 'Art-Net', universe: 7 } })
    const cpp = generateCpp(nodes, edges)
    expect(cpp).toContain('bool _artAsked_dmx = !(_artBuf_dmx[12] & 0x20) || (_artLen_dmx >= 18')
    expect(cpp).toContain('&& 7 <= (((uint16_t)_artBuf_dmx[14] << 8) | _artBuf_dmx[15])')
    expect(cpp).toContain('&& 7 >= (((uint16_t)_artBuf_dmx[16] << 8) | _artBuf_dmx[17]));')
  })

  it('emits the reply once and gives each Art-Net input its own BindIndex', () => {
    const { nodes, edges } = receiverGraph({
      front: { inputMode: 'Art-Net', universe: 1 },
      wash: { inputMode: 'sACN', universe: 2 },
      back: { inputMode: 'Art-Net', universe: 3 },
    })
    const cpp = generateCpp(nodes, edges)
    expect(count(cpp, 'static void _artPollReply(')).toBe(1)
    expect(cpp).toContain('_artPollReply(_artnetUdp_front, _artnetUdp_front.remoteIP(), 1, 1, _dmxLive_front);')
    expect(cpp).toContain('_artPollReply(_artnetUdp_back, _artnetUdp_back.remoteIP(), 3, 2, _dmxLive_back);')
    expect(artPollBindIndex(nodes, 'back')).toBe(2)
  })

  it('has no reply on a board that only takes sACN', () => {
    const { nodes, edges } = receiverGraph({ wash: { inputMode: 'sACN', universe: 2 } })
    expect(generateCpp(nodes, edges)).not.toContain('_artPollReply')
  })

  it('names the wired link when the board is on Ethernet', () => {
    const { nodes } = receiverGraph({ dmx: { inputMode: 'Art-Net' } }, [node('eth', 'EthernetModule')])
    const reply = artPollReplyCpp(nodes)
    expect(reply).toContain('IPAddress ip = ETH.localIP();')
    expect(reply).toContain('ETH.macAddress(r + 201);')
  })

  it('escapes the hostname like every user string', () => {
    const nodes = [node('board', 'Board', { wifiHostname: 'a"b' })]
    expect(artPollReplyCpp(nodes)).toContain('strncpy((char *)r + 26, "a\\"b", 17);')
  })
})
