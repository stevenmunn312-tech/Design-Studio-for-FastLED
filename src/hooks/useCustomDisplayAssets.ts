import { expandGroups } from '../state/expandGroups'
import { useGroupRegistry } from './useGroupRegistry'
import { playerControlGraph } from '../codegen/player/playerControlGraph'
import { showControlRouting } from '../codegen/player/showControlRouting'
import { useEffect, useMemo, useState } from 'react'
import { useGraphStore, type StudioNode, type StudioEdge } from '../state/graphStore'
import type { DisplayDocument } from '../state/displays/displayDocument'
import { customDisplayAssetRequests, customDisplayResourceIssues, type BakedCustomDisplayAsset } from '../state/displays/customDisplayResources'
import { customDisplayMountPlan, namedDesign, namedDesignId } from '../state/displays/mountedDisplays'
import { bakeCustomDisplayAssets } from '../utils/bakeCustomDisplayAssets'
import { resolveBuildMode } from '../state/upload/buildMode'
import type { PhonePageArt } from '../state/peripherals/phonePage/phonePageHtml'
import { WEB_REMOTE_NODE_TYPE } from '../state/peripherals/webRemote'
import { phonePageAssetIds } from '../state/peripherals/phonePage/phonePageAssets'
import { DISPLAY_IMAGES_AWAIT_TRUST, loadPhonePageArt, useDisplayAssetRetry } from '../utils/phonePageArt'

type AssetMap = Record<string, readonly BakedCustomDisplayAsset[]>
type ArtMap = Record<string, PhonePageArt>
interface Result { assets: AssetMap; phoneArt: ArtMap; errors: string[] }
// Shared so a pending result keeps one identity across renders; consumers
// memoise expensive codegen on these fields.
const NO_ERRORS: string[] = []
const NO_PHONE_ART: ArtMap = {}

// Share successful/in-flight work between the capacity watcher and deploy view.
// Documents are immutable store snapshots; removed documents can be collected.
const bakes = new WeakMap<DisplayDocument, ReturnType<typeof bakeCustomDisplayAssets>>()

function bake(document: DisplayDocument) {
  let pending = bakes.get(document)
  if (!pending) {
    pending = bakeCustomDisplayAssets(document).then((result) => {
      if (result.issues.length > 0) bakes.delete(document)
      return result
    }, (error: unknown) => {
      bakes.delete(document)
      throw error
    })
    bakes.set(document, pending)
  }
  return pending
}

/**
 * Prepare real firmware bytes before either build consumer generates code:
 * baked pixels for panels, SVG text for Web Remote page designs.
 *
 * `edges` are not optional: what a build contains is a question about wires
 * now, not about which nodes exist, so there is no honest answer without them.
 */
export function useCustomDisplayAssets(nodes: StudioNode[], enabled: boolean, edges: StudioEdge[]) {
  const groups = useGroupRegistry()
  const documents = useGraphStore((state) => state.displayDocuments)
  const trusted = useGraphStore((state) => state.trusted)
  const { revision, retry } = useDisplayAssetRetry()
  const plan = useMemo(() => {
    const build = resolveBuildMode(nodes, edges)
    const targets: { nodeId: string; label: string; document: DisplayDocument }[] = []
    const errors: string[] = []
    // Mounted screens only. A design nobody has plugged into a panel emits no
    // firmware, so fetching and decoding its artwork spends work on bytes no
    // build will contain — and worse, a broken asset in a design left over in
    // the workspace refused an upload that never referenced it. The same walk
    // the generators, the RAM estimate and validation use decides what is real.
    const seenDocuments = new Set<string>()
    if (enabled) for (const mounted of customDisplayMountPlan(nodes).mounted) {
      // One bake per drawing. Two panels showing it share the bytes.
      if (seenDocuments.has(mounted.documentId)) continue
      seenDocuments.add(mounted.documentId)
      const node = mounted.document
      const document = documents[mounted.documentId]
      const label = String(node.data.label || 'Display')
      if (!document) {
        errors.push(`${label}: the screen document is missing. Open the display editor to configure it.`)
        continue
      }
      errors.push(...customDisplayResourceIssues(document).map((issue) => `${label}: ${issue.message}`))
      if (customDisplayAssetRequests(document).length > 0) targets.push({ nodeId: mounted.documentId, label, document })
    }
    const pages: { documentId: string; label: string; document: DisplayDocument; hasArt: boolean }[] = []
    if (enabled) for (const node of nodes) {
      if (node.data.nodeType !== WEB_REMOTE_NODE_TYPE) continue
      const document = namedDesign(node, documents)
      if (!document || pages.some((page) => page.document === document)) continue
      pages.push({ documentId: namedDesignId(node), label: String(node.data.label || 'Web Remote'),
        document, hasArt: phonePageAssetIds(document).length > 0 })
    }
    // Whether anything has to be fetched before a build can be generated.
    const waits = targets.length > 0 || pages.some((page) => page.hasArt)
    /*
     * Broken control routing blocks a bake, but it is reported separately as
     * well, because the two kinds of blocker send the user to different
     * places: an asset that would not bake is explained in the Upload tab,
     * while a mis-wired control is explained — already, in full — by Graph
     * Health. Indistinguishable, a graph with no screens on it at all had an
     * LED-output wiring mistake recited in the Fits chip as though the
     * capacity meter had something to say about it.
     */
    const routingErrors = !enabled ? []
      : build.mode === 'player'
        ? playerControlGraph(nodes, edges, documents, build.engine?.id, groups).errors
        : build.mode === 'show'
          ? showControlRouting(nodes, edges, documents, build.engine?.id, groups).errors
          : expandGroups(nodes, edges, groups).errors
    if (waits && !trusted) errors.push(DISPLAY_IMAGES_AWAIT_TRUST)
    // Routing errors stay in `errors` — they still block a bake, and one of
    // them is a wire onto a widget port that no longer exists, which is very
    // much a display problem. They are *also* reported separately so a caller
    // can tell whether what stopped the build was the graph or the images.
    return {
      targets,
      pages,
      waits,
      errors: [...new Set([...errors, ...routingErrors])],
      routingErrors: [...new Set(routingErrors)],
    }
  }, [nodes, edges, documents, trusted, enabled, groups])
  const [finished, setFinished] = useState<{ plan: typeof plan; revision: number; result: Result } | null>(null)

  useEffect(() => {
    if (plan.errors.length > 0 || !plan.waits) return
    let cancelled = false
    void (async () => {
      // Start together so repeated uses share even a failed in-flight bake.
      // Promise.all preserves node order for diagnostics regardless of decode order.
      const panels = Promise.all(plan.targets.map(async (target) => {
        try {
          const result = await bake(target.document)
          return { nodeId: target.nodeId, assets: result.assets,
            errors: result.issues.map((issue) => `${target.label}: ${issue.message}`) }
        } catch (error) {
          return { nodeId: target.nodeId, assets: [],
            errors: [`${target.label}: could not prepare display images: ${error instanceof Error ? error.message : String(error)}`] }
        }
      }))
      const pages = Promise.all(plan.pages.map(async (page) => {
        const result = await loadPhonePageArt(page.document)
        return { documentId: page.documentId, art: result.art,
          errors: result.issues.map((issue) => `${page.label}: ${issue}`) }
      }))
      const [prepared, loaded] = await Promise.all([panels, pages])
      const errors = [...prepared, ...loaded].flatMap((result) => result.errors)
      const assets: AssetMap = errors.length > 0 ? {} : Object.fromEntries(prepared.map((result) => [result.nodeId, result.assets]))
      const phoneArt: ArtMap = errors.length > 0 ? {} : Object.fromEntries(loaded.map((result) => [result.documentId, result.art]))
      if (!cancelled) setFinished({ plan, revision, result: { assets, phoneArt, errors } })
    })()
    return () => { cancelled = true }
  }, [plan, revision])

  // Compare during render, not only in the effect: no render may pair a new
  // document with bytes from the previous screen or a revoked trust decision.
  const result = useMemo<Result | null>(() => {
    if (plan.errors.length > 0) return { assets: {}, phoneArt: {}, errors: plan.errors }
    if (!plan.waits) {
      return { assets: {}, phoneArt: Object.fromEntries(plan.pages.map((page) => [page.documentId, {}])), errors: plan.errors }
    }
    return finished?.plan === plan && finished.revision === revision ? finished.result : null
  }, [plan, revision, finished])
  return {
    documents, groups, trusted, retry,
    assets: result?.assets,
    phoneArt: result?.phoneArt ?? NO_PHONE_ART,
    errors: result?.errors ?? NO_ERRORS,
    // Kept out of `errors` so a caller can tell "these images would not bake"
    // from "this graph would not build" — they lead to different places.
    routingErrors: plan.routingErrors,
    pending: result === null,
  }
}
