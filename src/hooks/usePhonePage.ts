import { useMemo } from 'react'
import { rootGraphNodes, useGraphStore, type StudioNode } from '../state/graphStore'
import type { DisplayDocument } from '../state/displays/displayDocument'
import { heldPhoneLive, type PhoneLiveItem } from '../state/displays/phoneLive'
import { phoneDocumentControls } from '../state/displays/phoneDocument'
import { webRemotePageRevision } from '../state/peripherals/phonePage/phonePageHtml'
import { normalizeWebRemoteControls, type WebRemoteControl } from '../state/peripherals/webRemote'
import { webRemotePageHtml } from '../state/peripherals/webRemotePage'
import { usePhonePageArt } from '../utils/phonePageArt'

/** A page as the board would serve it, with the controls and live items its numbers stand for. */
export interface PhonePage {
  html: string
  revision: string
  controls: readonly WebRemoteControl[]
  live: readonly (PhoneLiveItem | null)[]
  designed: boolean
}

/** A remote is on the open canvas, or in the main graph while a designer or group is open. */
function remoteNode(state: ReturnType<typeof useGraphStore.getState>, nodeId: string): StudioNode | undefined {
  return state.nodes.find((node) => node.id === nodeId) ?? rootGraphNodes(state).find((node) => node.id === nodeId)
}

/**
 * The page a Web Remote serves for this design, or its list page without one.
 *
 * `page` is null while its art loads. When art did not load, the page is there
 * without it, `complete` is false and `issues` says why.
 */
export function usePhonePage(
  nodeId: string,
  design: DisplayDocument | undefined,
): { page: PhonePage | null; complete: boolean; issues: string[] } {
  const title = useGraphStore((state) => remoteNode(state, nodeId)?.data.properties.title)
  // A design owns the controls, so they are read off the very design drawn.
  const listed = useGraphStore((state) => (design ? undefined : remoteNode(state, nodeId)?.data.properties.controls))
  // Which widgets are live depends on the wires, so the node's own list is read.
  // It is made anew on every edit: as text, only a changed list is a new page.
  const listedLive = useGraphStore((state) => (
    design ? JSON.stringify(heldPhoneLive(remoteNode(state, nodeId)?.data.properties.phoneLive)) : '[]'))
  const { art, ready, issues } = usePhonePageArt(design, true)
  const settled = ready || issues.length > 0
  const page = useMemo(() => {
    if (!settled) return null
    const controls = design ? phoneDocumentControls(design) : normalizeWebRemoteControls(listed)
    const live = JSON.parse(listedLive) as PhonePage['live']
    const html = webRemotePageHtml(title, controls, design && { document: design, art, live })
    return { html, revision: webRemotePageRevision(html), controls, live, designed: design !== undefined }
  }, [art, design, listed, listedLive, settled, title])
  return { page, complete: ready, issues }
}
