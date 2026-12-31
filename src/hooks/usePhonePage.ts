import { useMemo } from 'react'
import { rootGraphNodes, useGraphStore, type StudioNode } from '../state/graphStore'
import type { DisplayDocument } from '../state/displays/displayDocument'
import { phoneDocumentControls } from '../state/displays/phoneDocument'
import { webRemotePageRevision } from '../state/peripherals/phonePage/phonePageHtml'
import { normalizeWebRemoteControls, type WebRemoteControl } from '../state/peripherals/webRemote'
import { webRemotePageHtml } from '../state/peripherals/webRemotePage'
import { usePhonePageArt } from '../utils/phonePageArt'

/** A page as the board would serve it, with the controls its numbers stand for. */
export interface PhonePage {
  html: string
  revision: string
  controls: readonly WebRemoteControl[]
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
  const { art, ready, issues } = usePhonePageArt(design, true)
  const settled = ready || issues.length > 0
  const page = useMemo(() => {
    if (!settled) return null
    const controls = design ? phoneDocumentControls(design) : normalizeWebRemoteControls(listed)
    const html = webRemotePageHtml(title, controls, design && { document: design, art })
    return { html, revision: webRemotePageRevision(html), controls, designed: design !== undefined }
  }, [art, design, listed, settled, title])
  return { page, complete: ready, issues }
}
