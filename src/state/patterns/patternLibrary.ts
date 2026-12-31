// The persistent **pattern library** (Phase 1 of the generative-pattern-show
// workflow — see docs/design/pattern-shows.md). A saved
// pattern is a named group: its port signature plus its subgraph. Stored in
// localStorage so it survives across sessions and grows over time; the sidebar
// lists them and the canvas can instantiate copies. Later phases (Collection,
// Pattern Master) read the same store.

import { create } from 'zustand'
import { isGroupExcludedNodeType, reachableGroupRegistry, useGraphStore } from '../graphStore'
import type { GraphContent, StudioNode, StudioEdge } from '../graphStore'
import { withPanicRestored } from '../panicValues'
import { withoutPhoneDesigns } from '../displayNodeSync'
import { remapGroupRefs, uniqueGroupId } from '../graphGroups'
import type { GroupRegistry } from '../graphEvaluator'
import { listPatterns, savePatternToDisk, deletePatternFromDisk } from '../../utils/backendClient'
import { buildToolsOfflineHint } from '../../utils/buildTools'
import { patternFormTags, type PatternFormTag } from './patternTags'
import { isContentKnown } from './patternTrust'
import { NODE_LIBRARY } from '../nodeLibrary'
import { readableSaves } from '../saveFormat'
import { useUiStore } from '../uiStore'
import {
  AUDIO_REACTIVE_CATEGORY_ID,
  BUNDLED_PATTERNS,
  STANDARD_CATEGORY_ID,
} from './bundledPatterns'

export interface PatternPort { id: string; label: string; dataType: string }
type Port = PatternPort

/** Where a library entry came from. Absent means it was made on this machine
 *  (or shipped with Studio, which `bundled` marks). An import is never
 *  remembered as known content: trust is decided when it reaches the canvas,
 *  exactly as for any dropped pattern (see docs/design/library-sharing.md). */
export type PatternOrigin = 'imported' | 'link'

interface SavePatternOptions {
  replaceByName?: boolean
}

interface SaveGroupOptions extends SavePatternOptions {
  /** Author tags collected by the create-group dialog. Omitted by the
   *  one-click context-menu saves, which leave any existing tags alone. */
  bestOn?: PatternFormTag[]
}

export interface SaveGroupToLibraryResult {
  name: string
  replaced: boolean
}

export interface SavedPattern {
  id: string
  name: string
  createdAt: number
  /** The Group node's exposed parameter inputs + frame output(s). */
  inputs: Port[]
  outputs: Port[]
  /** The encapsulated subgraph (the group's contents). */
  subgraph: { nodes: StudioNode[]; edges: StudioEdge[] }
  /** Optional user shelf. Missing means the pattern appears in New & Unsorted. */
  categoryId?: string
  /** Author's claim about where this looks best (see `patternTags.ts`). Absent
   *  or empty means "works anywhere", which is a useful answer, not a gap. */
  bestOn?: PatternFormTag[]
  /** Curated release example: visible in the library but never disk-synced or edited. */
  bundled?: boolean
  /** Subgraphs of the Group nodes nested inside `subgraph`, keyed by the group
   *  id those nodes reference, since another project has none of them.
   *  Absent when there are none. `withRegisteredGroups` installs them (under
   *  fresh ids when the originals are taken) before a drop. */
  groups?: GroupRegistry
  /** Set on a pattern that came in through a file, pasted JSON or a share link. */
  origin?: PatternOrigin
  importedAt?: number
  /** The save format the file was written in; stamped on every write. See
   *  saveFormat.ts. */
  formatVersion?: number
}

export interface PatternCategory {
  id: string
  name: string
  builtIn?: boolean
}

export const BUILT_IN_PATTERN_CATEGORIES: PatternCategory[] = [
  { id: STANDARD_CATEGORY_ID, name: 'Standard', builtIn: true },
  { id: AUDIO_REACTIVE_CATEGORY_ID, name: 'Audio Reactive', builtIn: true },
]

const KEY = 'design-studio-for-fastled.pattern-library.v1'
const SYNC_KEY = 'design-studio-for-fastled.pattern-library-sync.v1'
const CATEGORIES_KEY = 'design-studio-for-fastled.pattern-library-categories.v1'

// Under Vitest the upload helper may actually be running, so skip the disk
// round-trip in tests — they assert against the in-memory + localStorage state,
// and must not create/delete real files in the "My Patterns" folder.
const DISK_SYNC = !import.meta.env.VITEST

function canonicalize(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalize)
  if (!value || typeof value !== 'object') return value
  return Object.fromEntries(
    Object.entries(value)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, entry]) => [key, canonicalize(entry)])
  )
}

/** What makes two library entries the same pattern: name, ports and content,
 *  nested groups included. Shelf, tags, origin and timestamps are curation,
 *  not content, so they never split one pattern into two. */
export function patternFingerprint(pattern: Omit<SavedPattern, 'id' | 'createdAt'>): string {
  return JSON.stringify(canonicalize({
    name: pattern.name.trim(),
    inputs: pattern.inputs,
    outputs: pattern.outputs,
    subgraph: pattern.subgraph,
    groups: pattern.groups,
  }))
}

function normalizedPatternName(name: string): string {
  return name.trim().toLocaleLowerCase()
}

function dedupePatterns(patterns: SavedPattern[]) {
  const seenIds = new Set<string>()
  const seenFingerprints = new Set<string>()
  const deduped: SavedPattern[] = []
  const removedIds: string[] = []

  for (let i = patterns.length - 1; i >= 0; i -= 1) {
    const pattern = patterns[i]
    const fingerprint = patternFingerprint(pattern)
    if (seenIds.has(pattern.id) || seenFingerprints.has(fingerprint)) {
      removedIds.push(pattern.id)
      continue
    }
    seenIds.add(pattern.id)
    seenFingerprints.add(fingerprint)
    deduped.unshift(pattern)
  }

  return { patterns: deduped, removedIds, keptIds: seenIds }
}

function isPortList(value: unknown): value is Port[] {
  return Array.isArray(value) && value.every((port) => !!port && typeof port === 'object'
    && typeof (port as Port).id === 'string' && typeof (port as Port).dataType === 'string')
}

/**
 * Whether a stored or listed entry has the shape the library reads. One
 * malformed entry used to throw inside the dedupe, and the catch then showed
 * the bundled patterns only; the next save wrote that back over the library.
 */
export function isSavedPatternEntry(value: unknown): value is SavedPattern {
  if (!value || typeof value !== 'object') return false
  const entry = value as Partial<SavedPattern>
  return typeof entry.id === 'string' && !!entry.id
    && typeof entry.name === 'string'
    && typeof entry.createdAt === 'number'
    && isPortList(entry.inputs)
    && isPortList(entry.outputs)
    && !!entry.subgraph && typeof entry.subgraph === 'object'
    && Array.isArray(entry.subgraph.nodes) && Array.isArray(entry.subgraph.edges)
}

/** The well-formed, de-duplicated entries of a stored library. */
function parseStoredPatterns(raw: string | null): SavedPattern[] {
  const parsed = raw ? JSON.parse(raw) as unknown : []
  if (!Array.isArray(parsed)) return []
  return dedupePatterns(parsed.filter(isSavedPatternEntry)).patterns
}

function load(): SavedPattern[] {
  try {
    const raw = localStorage.getItem(KEY)
    const patterns = parseStoredPatterns(raw)
    const stored = raw ? JSON.parse(raw) as unknown : []
    if (Array.isArray(stored) && patterns.length !== stored.length) localStorage.setItem(KEY, JSON.stringify(patterns))
    return withBundledPatterns(patterns)
  } catch {
    return [...BUNDLED_PATTERNS]
  }
}

/** Whether this browser's storage took the last write of the library. */
let browserHoldsLibrary = true

function persist(patterns: SavedPattern[]) {
  try {
    localStorage.setItem(KEY, JSON.stringify(patterns.filter((pattern) => !pattern.bundled)))
    browserHoldsLibrary = true
  } catch {
    // Quota exceeded or private-mode storage disabled — keep the in-memory
    // copy. `queuePatternUpsert` says so if the helper cannot keep it either.
    browserHoldsLibrary = false
  }
}

function withBundledPatterns(patterns: SavedPattern[]): SavedPattern[] {
  return dedupePatterns([...patterns.filter((pattern) => !pattern.bundled), ...BUNDLED_PATTERNS]).patterns
}

function loadCategories(): PatternCategory[] {
  try {
    const raw = JSON.parse(localStorage.getItem(CATEGORIES_KEY) ?? '[]') as unknown
    const custom = Array.isArray(raw)
      ? raw.filter((entry): entry is PatternCategory => {
          if (!entry || typeof entry !== 'object') return false
          const category = entry as Partial<PatternCategory>
          return typeof category.id === 'string'
            && typeof category.name === 'string'
            && !!category.id.trim()
            && !!category.name.trim()
            && !BUILT_IN_PATTERN_CATEGORIES.some((builtIn) => builtIn.id === category.id)
        }).map((category) => ({ id: category.id, name: category.name.trim() }))
      : []
    return [...BUILT_IN_PATTERN_CATEGORIES, ...custom]
  } catch {
    return [...BUILT_IN_PATTERN_CATEGORIES]
  }
}

/**
 * The shelf list with a shelf added for every `categoryId` a pattern names that
 * the list lacks. A pattern file carries only its shelf's id, while the shelf
 * list is kept per browser, so a pattern from the Patterns folder, an import
 * or another browser can name a shelf that is not here, and the sidebar lists
 * it under no shelf at all. The name was never saved, so the shelf comes back
 * as "Recovered shelf" for the person to rename or delete (deleting moves its
 * patterns to unsorted). Returns the same array when nothing is missing.
 */
export function withRecoveredShelves(categories: PatternCategory[], patterns: SavedPattern[]): PatternCategory[] {
  const known = new Set(categories.map((category) => category.id))
  const missing = [...new Set(patterns.flatMap((pattern) => (
    pattern.categoryId && !known.has(pattern.categoryId) ? [pattern.categoryId] : []
  )))]
  if (missing.length === 0) return categories
  const names = new Set(categories.map((category) => category.name.toLocaleLowerCase()))
  const recovered = missing.map((id) => {
    let name = 'Recovered shelf'
    for (let n = 2; names.has(name.toLocaleLowerCase()); n += 1) name = `Recovered shelf ${n}`
    names.add(name.toLocaleLowerCase())
    return { id, name }
  })
  return [...categories, ...recovered]
}

/** The state update for a new pattern list: the patterns, and the shelf list
 *  with any shelf they name but it lacks recovered and saved. */
function withShelves(current: PatternCategory[], patterns: SavedPattern[]): { patterns: SavedPattern[]; categories: PatternCategory[] } {
  const categories = withRecoveredShelves(current, patterns)
  if (categories !== current) persistCategories(categories)
  return { patterns, categories }
}

function initialLibrary(): { patterns: SavedPattern[]; categories: PatternCategory[] } {
  return withShelves(loadCategories(), load())
}

function persistCategories(categories: PatternCategory[]) {
  try {
    localStorage.setItem(
      CATEGORIES_KEY,
      JSON.stringify(categories.filter((category) => !category.builtIn)),
    )
  } catch {
    // Organization remains available for this session when storage is unavailable.
  }
}

interface LibraryState {
  patterns: SavedPattern[]
  categories: PatternCategory[]
  savePattern: (p: Omit<SavedPattern, 'id' | 'createdAt'>, options?: SavePatternOptions) => void
  putPattern: (p: SavedPattern) => void
  renamePattern: (id: string, name: string) => void
  deletePattern: (id: string) => Promise<boolean>
  createCategory: (name: string) => string | null
  deleteCategory: (id: string) => void
  movePattern: (patternId: string, categoryId: string | null) => void
  /** Set the author's "best displayed on" tags. Bundled patterns are curated
   *  in `bundledPatterns.ts` and are read-only here — `persist` drops them, so
   *  accepting an edit would only lose it at the next reload. */
  tagPattern: (patternId: string, bestOn: PatternFormTag[]) => void
  /** Reconcile the in-memory library with the on-disk "My Patterns" folder.
   *  Disk is authoritative; a local journal retries only writes/deletes that
   *  the helper has not acknowledged. No-op while the helper is offline. */
  refreshFromDisk: () => Promise<void>
}

export const usePatternLibrary = create<LibraryState>((set, get) => ({
  ...initialLibrary(),

  savePattern: (p, options) =>
    set((s) => {
      const now = Date.now()
      const sameName = options?.replaceByName
        ? s.patterns.filter((pattern) => !pattern.bundled && normalizedPatternName(pattern.name) === normalizedPatternName(p.name))
        : []
      // Only the newest of that name is replaced. Another pattern can share the
      // name, from an import or a rename, and nobody asked about that one.
      const retained = sameName[sameName.length - 1]
      const item: SavedPattern = {
        ...p,
        id: retained?.id ?? `pat-${now}`,
        createdAt: now,
        // Re-saving an edited pattern must not silently drop what its author
        // already said about it. Tags and shelf are curation, not content, so
        // they survive a replace unless this save carries its own.
        bestOn: p.bestOn ?? retained?.bestOn,
        categoryId: p.categoryId ?? retained?.categoryId,
      }
      const basePatterns = options?.replaceByName
        ? s.patterns.filter((pattern) => pattern.id !== retained?.id)
        : s.patterns
      const { patterns, removedIds, keptIds } = dedupePatterns([...basePatterns, item])
      persist(patterns)
      queuePatternUpsert(item)
      if (DISK_SYNC) {
        for (const id of new Set(removedIds)) {
          if (!keptIds.has(id)) void queuePatternDelete(id)
        }
      }
      return withShelves(s.categories, patterns)
    }),

  putPattern: (item) =>
    set((s) => {
      const { patterns, removedIds, keptIds } = dedupePatterns([
        ...s.patterns.filter((pattern) => pattern.id !== item.id),
        item,
      ])
      persist(patterns)
      queuePatternUpsert(item)
      if (DISK_SYNC) {
        for (const id of removedIds) {
          if (!keptIds.has(id)) void queuePatternDelete(id)
        }
      }
      return withShelves(s.categories, patterns)
    }),

  renamePattern: (id, name) =>
    set((s) => {
      if (s.patterns.find((pattern) => pattern.id === id)?.bundled) return s
      const renamedPatterns = s.patterns.map((x) => (x.id === id ? { ...x, name } : x))
      const { patterns, removedIds, keptIds } = dedupePatterns(renamedPatterns)
      persist(patterns)
      const renamed = patterns.find((x) => x.id === id)
      if (renamed) queuePatternUpsert(renamed)  // rewrites the file (dedup by id drops the old name)
      if (DISK_SYNC) {
        for (const duplicateId of removedIds) {
          if (!keptIds.has(duplicateId)) void queuePatternDelete(duplicateId)
        }
      }
      return { patterns }
    }),

  deletePattern: async (id) => {
    if (get().patterns.find((pattern) => pattern.id === id)?.bundled) return false
    set((s) => {
      const patterns = s.patterns.filter((x) => x.id !== id)
      persist(patterns)
      return { patterns }
    })
    return queuePatternDelete(id)
  },

  createCategory: (name) => {
    const trimmed = name.trim()
    if (!trimmed) return null
    const state = get()
    if (state.categories.some((category) => category.name.toLocaleLowerCase() === trimmed.toLocaleLowerCase())) {
      return null
    }
    const id = `category-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
    const categories = [...state.categories, { id, name: trimmed }]
    persistCategories(categories)
    set({ categories })
    return id
  },

  deleteCategory: (id) => {
    if (BUILT_IN_PATTERN_CATEGORIES.some((category) => category.id === id)) return
    set((state) => {
      if (!state.categories.some((category) => category.id === id)) return state
      const categories = state.categories.filter((category) => category.id !== id)
      const moved = state.patterns.map((pattern) => (
        pattern.categoryId === id ? { ...pattern, categoryId: undefined } : pattern
      ))
      persistCategories(categories)
      persist(moved)
      for (const pattern of moved) {
        if (!pattern.bundled && state.patterns.find((entry) => entry.id === pattern.id)?.categoryId === id) {
          queuePatternUpsert(pattern)
        }
      }
      return { categories, patterns: moved }
    })
  },

  movePattern: (patternId, categoryId) => {
    const state = get()
    const pattern = state.patterns.find((entry) => entry.id === patternId)
    if (!pattern || pattern.bundled) return
    if (categoryId && !state.categories.some((category) => category.id === categoryId)) return
    const patterns = state.patterns.map((entry) => (
      entry.id === patternId ? { ...entry, categoryId: categoryId ?? undefined } : entry
    ))
    persist(patterns)
    set({ patterns })
    const moved = patterns.find((entry) => entry.id === patternId)
    if (moved) queuePatternUpsert(moved)
  },

  tagPattern: (patternId, bestOn) => {
    const state = get()
    const pattern = state.patterns.find((entry) => entry.id === patternId)
    if (!pattern || pattern.bundled) return
    const next = patternFormTags(bestOn)
    const current = patternFormTags(pattern.bestOn)
    if (next.length === current.length && next.every((tag, index) => tag === current[index])) return
    const patterns = state.patterns.map((entry) => (
      // An empty selection is stored as absent rather than as `[]`: "works
      // anywhere" is the same state a pattern saved before tags existed is in,
      // and two encodings of one state would need reconciling everywhere.
      entry.id === patternId ? { ...entry, bestOn: next.length ? next : undefined } : entry
    ))
    persist(patterns)
    set({ patterns })
    const tagged = patterns.find((entry) => entry.id === patternId)
    if (tagged) queuePatternUpsert(tagged)
  },

  refreshFromDisk: async () => {
    if (!DISK_SYNC) return
    // Read afresh at each step below rather than captured once: patterns keep
    // arriving while the awaits run.
    const localPatterns = () => get().patterns.filter((pattern) => !pattern.bundled)
    // The ids on hand when the snapshot was requested. A local pattern not
    // among them was saved while the request was in flight, so the snapshot
    // cannot list it even once its own write has landed and left the journal.
    const knownIds = new Set(localPatterns().map((pattern) => pattern.id))
    const listed = await listPatterns()
    if (!listed) return  // helper offline — keep the localStorage copy as-is
    // A file a newer version wrote is left out, as if absent: loading it
    // would drop what this version does not know (saveFormat.ts).
    const { readable: listedReadable, newer } = readableSaves(listed.patterns)
    // A file the library cannot read is left on disk and out of the list.
    const readable = listedReadable.filter(isSavedPatternEntry)
    if (newer > 0) {
      useUiStore.getState().setStatus(
        `${newer} pattern${newer === 1 ? ' was' : 's were'} saved by a newer Design Studio and ${newer === 1 ? 'is' : 'are'} not shown. Update Design Studio to use ${newer === 1 ? 'it' : 'them'}.`,
        'info',
      )
    }

    const initialJournal = loadSyncJournal()
    const deleteIds = new Set(initialJournal.pendingDeletes)

    // Replay deletions first and filter the already-fetched snapshot regardless
    // of request success, so a slow/offline retry never resurrects the row.
    for (const id of deleteIds) {
      if (await deletePatternFromDisk(id, reportDeleteRefused)) clearPendingDelete(id)
    }
    let nextDisk = readable.filter((pattern) => !deleteIds.has(pattern.id))

    // Retry only explicit local writes. Plain browser-only entries are stale
    // cache when the corresponding disk file was removed by the user.
    for (const id of loadSyncJournal().pendingUpserts) {
      const pattern = localPatterns().find((entry) => entry.id === id)
      if (!pattern) {
        clearPendingUpsert(id)
        continue
      }
      if (await savePatternToDisk(pattern)) {
        clearPendingUpsert(id)
        nextDisk = [...nextDisk.filter((entry) => entry.id !== id), pattern]
      }
    }

    const journal = loadSyncJournal()
    const local = localPatterns()
    const savedDuringRefresh = local
      .filter((pattern) => !knownIds.has(pattern.id) && !nextDisk.some((entry) => entry.id === pattern.id))
      .map((pattern) => pattern.id)
    // A file that could not be read is not a deleted one. With its id unknown
    // it may be any pattern missing from the listing.
    const listedIds = new Set(listedReadable.map((entry) => entry?.id))
    const unreadableIds = [
      ...listedReadable.flatMap((entry) => (isSavedPatternEntry(entry) ? [] : (entry as Partial<SavedPattern> | null)?.id ?? [])),
      ...(listed.unreadable.some((entry) => !entry.id)
        ? local.map((pattern) => pattern.id).filter((id) => !listedIds.has(id))
        : []),
      ...listed.unreadable.flatMap((entry) => entry.id ?? []),
    ].filter((id) => !nextDisk.some((entry) => entry.id === id))
    const patterns = reconcilePatternsFromDisk(
      nextDisk,
      local,
      [...journal.pendingUpserts, ...savedDuringRefresh, ...unreadableIds],
      journal.pendingDeletes,
    )
    persist(patterns)
    set((s) => withShelves(s.categories, withBundledPatterns(patterns)))
  },
}))

// Another tab saved, moved or deleted a pattern. Every change here writes the
// whole list at once, and the other tab took this tab's earlier writes the same
// way, so its list is current: take it rather than write over it next time.
if (typeof window !== 'undefined') {
  window.addEventListener('storage', (event) => {
    if (event.newValue === null) return
    if (event.key === KEY) {
      let theirs: SavedPattern[]
      try {
        theirs = parseStoredPatterns(event.newValue)
      } catch {
        return
      }
      usePatternLibrary.setState((s) => withShelves(s.categories, withBundledPatterns(theirs)))
    } else if (event.key === CATEGORIES_KEY) {
      usePatternLibrary.setState((s) => withShelves(loadCategories(), s.patterns))
    }
  })
}

/** Save a Group node (a named pattern) into the persistent library so it can
 *  be re-used later. Reads the group's port signature + its subgraph from the
 *  graph store. Shared by the node context menu's "Save to Library" and the
 *  create-group dialog's "Save to library" checkbox. Returns the saved name,
 *  or null if `groupNodeId` isn't a Group node. */
export function saveGroupToLibrary(
  groupNodeId: string,
  options?: SaveGroupOptions,
): SaveGroupToLibraryResult | null {
  // What is saved is the pattern, not a blackout that happens to be on.
  const s = withPanicRestored(useGraphStore.getState())
  const node = s.nodes.find((n) => n.id === groupNodeId)
  const groupId = (node?.data.properties as { groupId?: string } | undefined)?.groupId
  const sub = groupId ? s.graphData[groupId] : undefined
  if (!node || !sub) return null
  const name = String(node.data.label ?? 'Pattern')
  const subgraph = stripUnsharablePartsFromSubgraph(sub)
  const nested = Object.entries(reachableGroupRegistry(subgraph.nodes, s.graphData))
  const replaced = options?.replaceByName
    && usePatternLibrary.getState().patterns.some((pattern) => normalizedPatternName(pattern.name) === normalizedPatternName(name))
  usePatternLibrary.getState().savePattern({
    name,
    inputs: (node.data.inputs as Port[] | undefined) ?? [],
    outputs: (node.data.outputs as Port[] | undefined) ?? [],
    subgraph,
    ...(nested.length ? {
      groups: Object.fromEntries(nested.map(([id, content]) => [id, stripUnsharablePartsFromSubgraph(content)])),
    } : {}),
    bestOn: options?.bestOn?.length ? patternFormTags(options.bestOn) : undefined,
  }, options)
  return { name, replaced: !!replaced }
}

/** Drop bench parts and scene-level sources from a subgraph about to be saved
 *  as a library pattern, along with every edge that touched one, and take any
 *  Web Remote's page design off it.
 *
 *  `createGroup` already leaves these behind, so a group made today cannot
 *  contain one. A group made before that rule existed can, and so can a group
 *  restored from an older workspace — and a pattern is the one artefact that
 *  travels to a bench with different parts on it. Stripping here rather than
 *  refusing the save keeps the useful half of the pattern. */
function stripUnsharablePartsFromSubgraph(content: { nodes: StudioNode[]; edges: StudioEdge[] }) {
  const sub = withoutPhoneDesigns(content)
  const excluded = new Set(
    sub.nodes.filter((n) => isGroupExcludedNodeType(String(n.data.nodeType ?? ''))).map((n) => n.id),
  )
  if (excluded.size === 0) return { nodes: sub.nodes, edges: sub.edges }
  return {
    nodes: sub.nodes.filter((n) => !excluded.has(n.id)),
    edges: sub.edges.filter((e) => !excluded.has(e.source ?? '') && !excluded.has(e.target ?? '')),
  }
}

interface PatternSyncJournal {
  pendingUpserts: string[]
  pendingDeletes: string[]
}

function loadSyncJournal(): PatternSyncJournal {
  try {
    const raw = localStorage.getItem(SYNC_KEY)
    const parsed = raw ? JSON.parse(raw) as Partial<PatternSyncJournal> : {}
    return {
      pendingUpserts: Array.isArray(parsed.pendingUpserts)
        ? [...new Set(parsed.pendingUpserts.filter((id): id is string => typeof id === 'string' && !!id))]
        : [],
      pendingDeletes: Array.isArray(parsed.pendingDeletes)
        ? [...new Set(parsed.pendingDeletes.filter((id): id is string => typeof id === 'string' && !!id))]
        : [],
    }
  } catch {
    return { pendingUpserts: [], pendingDeletes: [] }
  }
}

function persistSyncJournal(journal: PatternSyncJournal) {
  try {
    if (journal.pendingUpserts.length === 0 && journal.pendingDeletes.length === 0) {
      localStorage.removeItem(SYNC_KEY)
    } else {
      localStorage.setItem(SYNC_KEY, JSON.stringify(journal))
    }
  } catch {
    // The in-memory library still works when storage is unavailable.
  }
}

function updateSyncJournal(update: (journal: PatternSyncJournal) => PatternSyncJournal) {
  persistSyncJournal(update(loadSyncJournal()))
}

function markPendingUpsert(id: string) {
  updateSyncJournal((journal) => ({
    pendingUpserts: [...new Set([...journal.pendingUpserts, id])],
    pendingDeletes: journal.pendingDeletes.filter((entry) => entry !== id),
  }))
}

function clearPendingUpsert(id: string) {
  updateSyncJournal((journal) => ({
    ...journal,
    pendingUpserts: journal.pendingUpserts.filter((entry) => entry !== id),
  }))
}

function markPendingDelete(id: string) {
  updateSyncJournal((journal) => ({
    pendingUpserts: journal.pendingUpserts.filter((entry) => entry !== id),
    pendingDeletes: [...new Set([...journal.pendingDeletes, id])],
  }))
}

function clearPendingDelete(id: string) {
  updateSyncJournal((journal) => ({
    ...journal,
    pendingDeletes: journal.pendingDeletes.filter((entry) => entry !== id),
  }))
}

function queuePatternUpsert(pattern: SavedPattern) {
  if (!DISK_SYNC) return
  markPendingUpsert(pattern.id)
  void savePatternToDisk(pattern).then((saved) => {
    if (saved) clearPendingUpsert(pattern.id)
    else if (!browserHoldsLibrary) {
      useUiStore.getState().setStatus(
        `“${pattern.name}” is not saved: this browser’s storage is full and the build tools, which also keep your patterns, are not running. Keep this tab open. ${buildToolsOfflineHint()}`,
        'error',
      )
    }
  })
}

/** The helper answered but left the file where it is. The delete stays
 *  journalled, so the next folder read retries it. */
function reportDeleteRefused(reason: string) {
  useUiStore.getState().setStatus(`${reason} Studio also retries the next time it reads the folder.`, 'error')
}

function queuePatternDelete(id: string): Promise<boolean> {
  if (!DISK_SYNC) return Promise.resolve(true)
  markPendingDelete(id)
  return deletePatternFromDisk(id, reportDeleteRefused).then((deleted) => {
    if (deleted) clearPendingDelete(id)
    return deleted
  })
}

/** Disk is authoritative for established patterns: an entry missing from the
 *  folder is a deletion, not a reason to recreate the file from browser cache.
 *  Only explicitly journalled, unsynced local writes supplement the snapshot. */
export function reconcilePatternsFromDisk(
  disk: SavedPattern[],
  local: SavedPattern[],
  pendingUpserts: Iterable<string> = [],
  pendingDeletes: Iterable<string> = [],
): SavedPattern[] {
  const upsertIds = new Set(pendingUpserts)
  const deletedIds = new Set(pendingDeletes)
  const diskPatterns = disk.filter((pattern) => !deletedIds.has(pattern.id))
  const pendingPatterns = local.filter((pattern) => upsertIds.has(pattern.id) && !deletedIds.has(pattern.id))
  return dedupePatterns([...diskPatterns, ...pendingPatterns]).patterns
}

const LIBRARY_NODE_TYPES = new Set(NODE_LIBRARY.map((def) => def.type))

/**
 * What a pattern's author decided, without what the workspace adds to a node
 * it holds. Loading a project refreshes a library node's label, category and
 * ports from the current node library, and the canvas adds selection, drag and
 * measured size. None of that is a library edit. Programmatic nodes (the group
 * family) own their label and ports, so theirs still count. Position is layout.
 */
function authoredContent(content: GraphContent): unknown {
  return {
    nodes: content.nodes.map((node) => {
      const data = node.data
      return {
        id: node.id,
        nodeType: data.nodeType,
        properties: data.properties,
        exposedInputs: data.exposedInputs,
        ...(LIBRARY_NODE_TYPES.has(data.nodeType)
          ? {}
          : { label: data.label, inputs: data.inputs, outputs: data.outputs }),
      }
    }),
    edges: content.edges.map((edge) => ({
      source: edge.source,
      sourceHandle: edge.sourceHandle ?? null,
      target: edge.target,
      targetHandle: edge.targetHandle ?? null,
    })),
  }
}

/** Compare a collected copy with its library content, including nested groups.
 * Registration can rename group ids, so compare references in traversal order
 * rather than treating a newly registered copy as a different pattern. */
export function collectionPatternMatchesLibrary(
  copy: GraphContent,
  saved: SavedPattern,
  graphData: Record<string, GraphContent>,
): boolean {
  const fingerprint = (content: GraphContent, registry: Record<string, GraphContent>) => {
    const nested = reachableGroupRegistry(content.nodes, registry)
    const ids = Object.keys(nested)
    const idMap = new Map(ids.map((id, index) => [id, `nested-${index}`]))
    return JSON.stringify(canonicalize({
      content: authoredContent(remapGroupRefs(content, idMap)),
      groups: ids.map((id) => authoredContent(remapGroupRefs(nested[id], idMap))),
    }))
  }
  return fingerprint(copy, graphData) === fingerprint(saved.subgraph, { ...graphData, ...saved.groups })
}

/**
 * Install a pattern's own nested-group subgraphs (`groups`, carried by a
 * pattern that came from another machine) into the workspace, so the Group
 * nodes inside its subgraph resolve once the pattern is dropped. Returns the
 * pattern to hand to `instantiatePattern`, `createCollectionFromPatterns` or
 * `addPatternsToCollection`, with its group references pointing at the ids
 * actually registered; a pattern without `groups` is returned as is.
 *
 * Group ids are minted fresh whenever the workspace already uses them, so an
 * import never overwrites a group this project owns. Registration happens in
 * the same store update that lowers `trusted` when any nested content is
 * unknown here — the graph store's trust subscription would otherwise
 * remember foreign code as the user's own (see patternTrust.ts). The orphan
 * sweep runs only after the store has been quiet for a second, so the drop
 * that follows synchronously keeps the new groups reachable.
 */
export function withRegisteredGroups(saved: SavedPattern): SavedPattern {
  const groups = saved.groups
  if (!groups || Object.keys(groups).length === 0) return saved
  const s = useGraphStore.getState()
  const used = new Set([...Object.keys(s.graphs), ...Object.keys(s.graphData)])
  const idMap = new Map<string, string>()
  for (const id of Object.keys(groups)) idMap.set(id, uniqueGroupId(id, used))

  // A nested group's display name lives on the Group node that references it.
  const names = new Map<string, string>()
  const collectNames = (content: GraphContent) => {
    for (const node of content.nodes) {
      const props = node.data?.properties as { groupId?: unknown } | undefined
      if (node.data?.nodeType === 'Group' && typeof props?.groupId === 'string') {
        names.set(props.groupId, String(node.data.label ?? 'Group'))
      }
    }
  }
  collectNames(saved.subgraph)
  for (const content of Object.values(groups)) collectNames(content)

  const graphData = { ...s.graphData }
  const graphs = { ...s.graphs }
  for (const [id, content] of Object.entries(groups)) {
    const nextId = idMap.get(id)!
    graphData[nextId] = remapGroupRefs(withoutPhoneDesigns(structuredClone(content)), idMap)
    graphs[nextId] = { id: nextId, name: names.get(id) ?? 'Group' }
  }
  useGraphStore.setState({
    graphData,
    graphs,
    trusted: s.trusted && isContentKnown([], groups),
  })
  return { ...saved, subgraph: remapGroupRefs(saved.subgraph, idMap) }
}
