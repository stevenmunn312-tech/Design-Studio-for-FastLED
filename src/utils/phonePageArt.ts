/*
 * The pack artwork a Web Remote's page design draws, as finished SVG text.
 *
 * Phone preview and a build both read it here, so the preview and the board
 * serve the same bytes. A loaded file is kept by asset id for every design, so
 * an edit to a page does not wait for art it already has. Panel art is rasterised for
 * the glass instead (`bakeCustomDisplayAssets.ts`); a page keeps the SVG.
 */

import { useEffect, useMemo, useState } from 'react'
import { create } from 'zustand'
import { useGraphStore, type StudioNode } from '../state/graphStore'
import { displayAsset, displayAssetUrl } from '../state/displays/displayAssets'
import type { DisplayDocument, DisplayDocumentRegistry } from '../state/displays/displayDocument'
import { namedDesign, namedDesignId } from '../state/displays/mountedDisplays'
import { WEB_REMOTE_NODE_TYPE } from '../state/peripherals/webRemote'
import { phonePageAssetIds } from '../state/peripherals/phonePage/phonePageAssets'
import type { PhonePageArt } from '../state/peripherals/phonePage/phonePageHtml'

export const DISPLAY_IMAGES_AWAIT_TRUST = 'Display images are waiting until you trust this project.'

/** One retry for every consumer of panel and page artwork. */
export const useDisplayAssetRetry = create<{ revision: number; retry: () => void }>((set) => ({
  revision: 0,
  retry: () => set((state) => ({ revision: state.revision + 1 })),
}))

export interface LoadedPhonePageArt { art: PhonePageArt; issues: string[] }

const NO_ART: PhonePageArt = {}
const NO_ISSUES: string[] = []
const AWAITING_TRUST = [DISPLAY_IMAGES_AWAIT_TRUST]

async function fetchSvgText(url: string): Promise<string> {
  const response = await fetch(url)
  if (!response.ok) throw new Error(`HTTP ${response.status}`)
  return response.text()
}

// A dev server answers a missing file with its index.html, so the text itself
// has to say it is a whole SVG.
const SVG_DOCUMENT = /^(?:<\?xml[^>]*\?>)?(?:<!DOCTYPE svg[^>]*>)?(?:<svg(?:\s[^>]*)?\/>|<svg[\s>][\s\S]*<\/svg>)$/

function minifySvg(text: string): string {
  const svg = text.replace(/<!--[\s\S]*?-->/g, '').replace(/>\s+</g, '><').trim()
  if (!SVG_DOCUMENT.test(svg)) throw new Error('the file is not an SVG image')
  return svg
}

// The pack is installed with the app, so a file that loaded stays right.
const files = new Map<string, string>()

/** The kept art for these assets, or null when any of it has still to load. */
function keptArt(ids: readonly string[]): PhonePageArt | null {
  return ids.every((id) => files.has(id)) ? Object.fromEntries(ids.map((id) => [id, files.get(id)!])) : null
}

export function clearPhonePageArtForTests(): void {
  files.clear()
}

async function fetchArt(ids: readonly string[], fetchText: (url: string) => Promise<string>): Promise<LoadedPhonePageArt> {
  const loaded = await Promise.all(ids.map(async (id): Promise<{ id: string; svg: string } | { issue: string }> => {
    const asset = displayAsset(id)
    if (!asset) return { issue: `Asset ${id} is not in the installed display pack.` }
    try {
      const svg = files.get(id) ?? minifySvg(await fetchText(displayAssetUrl(asset)))
      files.set(id, svg)
      return { id, svg }
    } catch (error) {
      return { issue: `Could not load ${asset.label}: ${error instanceof Error ? error.message : String(error)}` }
    }
  }))
  return {
    art: Object.fromEntries(loaded.flatMap((entry) => ('svg' in entry ? [[entry.id, entry.svg]] : []))),
    issues: loaded.flatMap((entry) => ('issue' in entry ? [entry.issue] : [])),
  }
}

// Documents are immutable store snapshots; removed documents can be collected.
const loads = new WeakMap<DisplayDocument, Promise<LoadedPhonePageArt>>()

/** A page design's artwork. Only a complete result is kept. */
export function loadPhonePageArt(
  document: DisplayDocument,
  fetchText: (url: string) => Promise<string> = fetchSvgText,
): Promise<LoadedPhonePageArt> {
  const ids = phonePageAssetIds(document)
  if (ids.length > 0 && !useGraphStore.getState().trusted) {
    return Promise.resolve({ art: NO_ART, issues: AWAITING_TRUST })
  }
  let pending = loads.get(document)
  if (!pending) {
    pending = fetchArt(ids, fetchText).then((result) => {
      if (result.issues.length > 0) loads.delete(document)
      return result
    })
    loads.set(document, pending)
  }
  return pending
}

/**
 * A page design's artwork for drawing it. `ready` once all of the current
 * document's art is in, which is at once when it was all loaded before. Until
 * then `issues` says why when it is not only still loading, and `art` then
 * holds what did load.
 */
export function usePhonePageArt(
  document: DisplayDocument | undefined,
  enabled: boolean,
): { art: PhonePageArt; ready: boolean; issues: string[] } {
  const trusted = useGraphStore((state) => state.trusted)
  const revision = useDisplayAssetRetry((state) => state.revision)
  const ids = useMemo(() => (enabled && document ? phonePageAssetIds(document) : []), [document, enabled])
  const needsArt = ids.length > 0
  const kept = useMemo(() => keptArt(ids), [ids])
  const [finished, setFinished] = useState<(LoadedPhonePageArt & { document: DisplayDocument; revision: number }) | null>(null)

  useEffect(() => {
    if (!needsArt || kept || !document || !trusted) return
    let cancelled = false
    void loadPhonePageArt(document).then((result) => {
      if (!cancelled) setFinished({ ...result, document, revision })
    })
    return () => { cancelled = true }
  }, [document, needsArt, kept, trusted, revision])

  // Compared during render, so no render pairs a new document with old art.
  return useMemo(() => {
    if (!enabled) return { art: NO_ART, ready: false, issues: NO_ISSUES }
    if (!needsArt) return { art: NO_ART, ready: true, issues: NO_ISSUES }
    if (!trusted) return { art: NO_ART, ready: false, issues: AWAITING_TRUST }
    if (kept) return { art: kept, ready: true, issues: NO_ISSUES }
    if (finished?.document !== document || finished?.revision !== revision) {
      return { art: NO_ART, ready: false, issues: NO_ISSUES }
    }
    return finished.issues.length > 0
      ? { art: finished.art, ready: false, issues: finished.issues }
      : { art: finished.art, ready: true, issues: NO_ISSUES }
  }, [enabled, needsArt, kept, trusted, document, revision, finished])
}

/**
 * The art of every page design these main-graph nodes name, by design id, for
 * the checks that measure a page. A design is left out until all of its art is
 * in, and nothing here reports a failure: the Upload tab does.
 */
export function usePhonePageArtRegistry(
  nodes: readonly StudioNode[],
  documents: DisplayDocumentRegistry,
): Readonly<Record<string, PhonePageArt>> {
  const trusted = useGraphStore((state) => state.trusted)
  const revision = useDisplayAssetRetry((state) => state.revision)
  const [loads, setLoads] = useState(0)
  const designs = useMemo(() => nodes.flatMap((node) => {
    const document = node.data.nodeType === WEB_REMOTE_NODE_TYPE ? namedDesign(node, documents) : undefined
    return document ? [{ id: namedDesignId(node), document, assetIds: phonePageAssetIds(document) }] : []
  }), [nodes, documents])

  useEffect(() => {
    const missing = designs.filter(({ assetIds }) => !keptArt(assetIds))
    if (!trusted || missing.length === 0) return
    let cancelled = false
    void Promise.all(missing.map(({ document }) => loadPhonePageArt(document))).then(() => {
      if (!cancelled) setLoads((count) => count + 1)
    })
    return () => { cancelled = true }
  }, [designs, trusted, revision])

  return useMemo(() => Object.fromEntries(designs.flatMap(({ id, assetIds }) => {
    const art = keptArt(assetIds)
    return art ? [[id, art]] : []
  // eslint-disable-next-line react-hooks/exhaustive-deps -- a finished load is what adds to the kept art
  })), [designs, loads])
}
