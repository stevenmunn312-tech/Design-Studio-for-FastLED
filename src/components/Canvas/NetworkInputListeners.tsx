import { useEffect } from 'react'
import { rootGraphNodes, useGraphStore, type StudioNode } from '../../state/graphStore'
import { reachableGroupRegistry } from '../../state/graphGroups'
import { compositionDims } from '../../state/output/outputRouting'
import { useDdpStore, DDP_DEFAULT_PORT } from '../../state/peripherals/ddpStore'
import { useDmxStore } from '../../state/peripherals/dmxStore'
import { dmxListenPort, dmxListenUniverse, dmxNetworkProtocol } from '../../state/peripherals/dmxTransceiver'
import { useUploadStore } from '../../state/upload/uploadStore'

type GraphState = ReturnType<typeof useGraphStore.getState>

/** The project's nodes: the main graph and every group it reaches. */
function projectNodes(state: GraphState): StudioNode[] {
  const root = rootGraphNodes(state)
  const groups = reachableGroupRegistry(root, {
    ...state.graphData,
    [state.activeGraphId]: { nodes: state.nodes, edges: state.edges },
  })
  return [root, ...Object.values(groups).map((group) => group.nodes)].flat()
}

/** `port pixels` for the DDP listener, or '' when nothing asks for one. */
function ddpRequest(state: GraphState): string {
  if (!state.trusted) return ''
  const node = projectNodes(state).find((n) => n.data.nodeType === 'DdpInput')
  if (!node) return ''
  const port = Math.max(1, Math.min(65535, Math.round(Number(node.data.properties.udpPort ?? DDP_DEFAULT_PORT) || DDP_DEFAULT_PORT)))
  // The root composition's size: the pixel count the helper is asked for.
  const { w, h } = compositionDims(rootGraphNodes(state))
  return `${port} ${w * h}`
}

/** `protocol port universe` for the DMX listener, or ''. A DMX512 node is
 *  read by the firmware only, so it asks for none. */
function dmxRequest(state: GraphState): string {
  if (!state.trusted) return ''
  for (const node of projectNodes(state)) {
    if (node.data.nodeType !== 'DMXInput') continue
    const props = node.data.properties as Record<string, unknown>
    const protocol = dmxNetworkProtocol(props)
    if (protocol) return `${protocol} ${dmxListenPort(props)} ${dmxListenUniverse(props)}`
  }
  return ''
}

/**
 * Owns the local helper's DDP and Art-Net/sACN listeners. They follow the
 * project, not a node body: a body unmounts on the Hardware and Upload tabs,
 * and one of two nodes being deleted must not close the other's feed.
 *
 * Opening a listener is a real network side effect (the helper binds a UDP
 * socket on every interface, on a port carried inside the graph), so nothing
 * is opened until the workspace is trusted.
 */
export default function NetworkInputListeners() {
  const ddp = useGraphStore(ddpRequest)
  const dmx = useGraphStore(dmxRequest)
  // A helper that comes up after the project opened is asked again.
  const helperUp = useUploadStore((s) => !!s.helper?.ok)
  const wantsDdp = ddp !== ''
  const wantsDmx = dmx !== ''

  // Stop only when nothing wants the feed. A new port or size is handed to
  // `configure` alone: the helper rebinds, so no stop can overtake the start.
  useEffect(() => {
    if (!wantsDdp) return
    return () => { void useDdpStore.getState().stop() }
  }, [wantsDdp])
  useEffect(() => {
    if (!wantsDmx) return
    return () => { void useDmxStore.getState().stop() }
  }, [wantsDmx])

  useEffect(() => {
    if (!ddp) return
    const [listenPort, pixelCount] = ddp.split(' ').map(Number)
    void useDdpStore.getState().configure({ listenPort, pixelCount })
  }, [ddp, helperUp])
  useEffect(() => {
    if (!dmx) return
    const [protocol, listenPort, universe] = dmx.split(' ')
    void useDmxStore.getState().configure({
      protocol: protocol as 'Art-Net' | 'sACN', listenPort: Number(listenPort), universe: Number(universe),
    })
  }, [dmx, helperUp])

  return null
}
