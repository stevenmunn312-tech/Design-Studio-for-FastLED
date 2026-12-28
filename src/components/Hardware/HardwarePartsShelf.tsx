import { Fragment, useEffect, useMemo, useRef, useState } from 'react'
import { useUiStore } from '../../state/uiStore'
import styles from './HardwarePartsShelf.module.css'
import { Icon, type IconName } from '../icons/Icon'
import { partById } from '../../build/parts/partCatalogue'
import { usePartCatalogueVersion } from '../../build/parts/usePartCatalogueVersion'
import { foldSearchText, searchParts, tokenize } from '../../build/parts/remote/search'
import { offeredParts } from '../../build/parts/remote/indexSchema'
import type { IndexPart } from '../../build/parts/remote'
import { getPartsLibrary, installedState } from '../../build/parts/partsLibrary'
import { RemotePartsList } from './RemotePartsSection'
import RemotePartRow from './RemotePartRow'
import remoteStyles from './RemotePartsSection.module.css'
import { isShelfCategory, shelfPlacement, shelfPlacementForCategories, shelfTabForCategories } from './shelfGrouping'
import { useRemoteParts } from './useRemoteParts'
import InstalledPartsSection from './InstalledPartsSection'

export { HARDWARE_SHELF_HOST_ID } from './hardwareShelfHost'

export interface HardwareShelfItem {
  key: string
  nodeType: string
  label: string
  hint: string
  subcategory?: string
  disabled: boolean
  disabledReason: string | null
  renderSrc?: string | null
  visual?: string
  /** The catalogue part this entry puts on the bench, when it is one; places the entry by its categories. */
  partId?: string
  onSelect: () => void
}

export interface HardwareShelfCategory {
  id: string
  label: string
  hint: string
  items: HardwareShelfItem[]
}

interface HardwarePartsShelfProps {
  categories: HardwareShelfCategory[]
  targetNodeType: string | null
  onTargetHandled: () => void
}

type ShelfRow =
  | { kind: 'item'; item: HardwareShelfItem; group: string }
  | { kind: 'online'; parts: IndexPart[]; group: string }

/**
 * A tab's bundled cards with its online parts filed in category-tree order,
 * each under its own group heading, so a supply never sits under the heading
 * of the last bundled group. The LED outputs tab opens with its Custom forms,
 * which are no catalogue part and so belong to no group.
 */
function shelfRows(category: HardwareShelfCategory, onlineParts: readonly IndexPart[]): ShelfRow[] {
  const grouped = isShelfCategory(category.id)
  const isCustomForm = (item: HardwareShelfItem) => category.id === 'led-outputs' && item.partId === undefined
  const entries: { order: number; row: ShelfRow }[] = [
    ...category.items.map((item) => ({
      order: grouped && !isCustomForm(item) ? shelfPlacement(category.id, item.partId, item.nodeType).order : -1,
      row: { kind: 'item', item, group: item.subcategory ?? '' } as ShelfRow,
    })),
    ...onlineParts.map((part) => {
      const placement = shelfPlacementForCategories(category.id, part.categories)
      return {
        order: grouped && placement ? placement.order : Number.MAX_SAFE_INTEGER,
        row: { kind: 'online', parts: [part], group: grouped ? placement?.group ?? '' : '' } as ShelfRow,
      }
    }),
  ]
  entries.sort((a, b) => a.order - b.order)
  const rows: ShelfRow[] = []
  for (const { row } of entries) {
    const last = rows[rows.length - 1]
    if (row.kind === 'online' && last?.kind === 'online' && last.group === row.group) last.parts.push(...row.parts)
    else rows.push(row)
  }
  return rows
}

function visualIcon(visual: string | undefined): IconName {
  if (visual === 'matrix' || visual === 'hub75') return 'grid'
  if (visual === 'ring') return 'ring'
  if (visual === 'corkscrew') return 'wave'
  if (visual === 'strip') return 'strip'
  if (visual === 'stereo-vu') return 'bars'
  if (visual === 'custom-display') return 'frame'
  return 'field'
}

/** The text a shelf card shows, as the search reads it. */
function shownText(item: HardwareShelfItem, categoryLabel: string): string {
  return [item.label, item.disabledReason ?? item.hint, item.hint, item.subcategory, categoryLabel].filter(Boolean).join(' ')
}

/**
 * Text a card is also found by but does not show: its part's full catalogue
 * name (so a part found online by it is still found once downloaded, under
 * its shorter shelf label) and its maker and chip ("... / Omron G3MC-202P").
 */
function cardSearchExtras(item: HardwareShelfItem): string[] {
  const part = item.partId ? partById(item.partId) : undefined
  return [part?.label !== item.label ? part?.label : undefined, part?.manufacturer]
    .filter((text): text is string => Boolean(text))
}

/**
 * The hidden text a search matched on, for the card to show, so no result
 * reads as unrelated to what was typed. Null when the shown text matches.
 */
function searchExtra(item: HardwareShelfItem, categoryLabel: string, tokens: readonly string[]): string | null {
  const shown = foldSearchText(shownText(item, categoryLabel))
  const unshown = tokens.filter((token) => !shown.includes(token))
  if (unshown.length === 0) return null
  // A maker line reads "maker / chip": show only the piece that matched.
  const hits = (text: string) => unshown.some((token) => foldSearchText(text).includes(token))
  const matched = cardSearchExtras(item).flatMap((text) => text.split(' / ')).filter(hits)
  return matched.length > 0 ? [...new Set(matched)].join(' · ') : null
}

export default function HardwarePartsShelf({
  categories,
  targetNodeType,
  onTargetHandled,
}: HardwarePartsShelfProps) {
  const [query, setQuery] = useState('')
  // Which category is open outlives this component: the shelf unmounts on
  // every trip to another workspace, and re-finding your category each time
  // is a tax that adds up. A blank sketch opens the LED outputs alone.
  const expandedId = useUiStore((state) => state.hardwareShelfCategory)
  const setExpandedId = useUiStore((state) => state.setHardwareShelfCategory)
  const itemRefs = useRef(new Map<string, HTMLButtonElement>())

  const normalizedQuery = query.trim().toLowerCase()
  // A downloaded part joins the shelf mid-session; its search text is read from the catalogue.
  const catalogueVersion = usePartCatalogueVersion()
  // Online library parts not yet downloaded, each under the shelf category its
  // index entry files it in, so a part is found by browsing as well as by
  // searching. Downloading one registers it, and it becomes a bench row.
  const library = getPartsLibrary()
  const remote = useRemoteParts(library)
  const online = useMemo(() => {
    const byCategory = new Map<string, IndexPart[]>()
    const placed = new Set<string>()
    if (remote.status !== 'ready') return { byCategory, placed }
    const offered = offeredParts(remote.index).filter((part) => installedState(part) === 'available')
    const candidates = normalizedQuery === '' ? offered : searchParts(offered, normalizedQuery, remote.tree)
    const tabIds = categories.map((category) => category.id)
    for (const part of candidates) {
      const home = categories.find((category) => category.id === shelfTabForCategories(tabIds, part.categories))
      if (!home) continue
      byCategory.set(home.id, [...(byCategory.get(home.id) ?? []), part])
      placed.add(part.partId)
    }
    return { byCategory, placed }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- installedState reads the catalogue
  }, [categories, normalizedQuery, remote, catalogueVersion])

  const queryTokens = useMemo(() => tokenize(normalizedQuery), [normalizedQuery])
  const visibleCategories = useMemo(() => {
    const tokens = tokenize(normalizedQuery)
    return categories
      .map((category) => ({
        ...category,
        items: tokens.length === 0
          ? category.items
          : category.items.filter((item) => {
              // Every word must match somewhere: name, summary, group, shelf, or
              // the text `searchExtra` shows on the card when it matched.
              const haystack = foldSearchText([shownText(item, category.label), ...cardSearchExtras(item)].join(' '))
              return tokens.every((token) => haystack.includes(token))
            }),
      }))
      .filter((category) => category.items.length > 0 || (online.byCategory.get(category.id)?.length ?? 0) > 0)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- partById reads the catalogue
  }, [categories, normalizedQuery, online, catalogueVersion])

  const total = categories.reduce((sum, category) => sum + category.items.length, 0)
  const available = categories.reduce(
    (sum, category) => sum + category.items.filter((item) => !item.disabled).length,
    0,
  )
  // Which parts the count means, and why each cannot be added: the chip alone
  // said only that something was unavailable.
  const unavailableSummary = categories
    .flatMap((category) => category.items)
    .filter((item) => item.disabled)
    .map((item) => (item.disabledReason ? `${item.label}: ${item.disabledReason}` : item.label))
    .join('\n')

  useEffect(() => {
    if (!targetNodeType) return
    const category = categories.find((candidate) => (
      candidate.items.some((item) => item.nodeType === targetNodeType)
    ))
    if (!category) {
      onTargetHandled()
      return
    }
    setQuery('')
    setExpandedId(category.id)
  }, [categories, onTargetHandled, setExpandedId, targetNodeType])

  useEffect(() => {
    if (!targetNodeType) return
    const category = categories.find((candidate) => (
      candidate.id === expandedId
      && candidate.items.some((item) => item.nodeType === targetNodeType)
    ))
    const item = category?.items.find((candidate) => candidate.nodeType === targetNodeType)
    if (!item) return
    const element = itemRefs.current.get(item.key)
    if (!element) return
    element.focus({ preventScroll: true })
    element.scrollIntoView?.({ block: 'nearest' })
    onTargetHandled()
  }, [categories, expandedId, onTargetHandled, targetNodeType])

  // A download takes the part's online row away and adds its card to the
  // shelf; show the user where that card is, so the part does not seem lost.
  const [justAdded, setJustAdded] = useState<string | null>(null)
  useEffect(() => {
    if (!justAdded) return
    const item = categories.flatMap((category) => category.items).find((candidate) => candidate.partId === justAdded)
    const element = item ? itemRefs.current.get(item.key) : undefined
    if (!element) return
    element.focus({ preventScroll: true })
    element.scrollIntoView?.({ block: 'nearest' })
    const timer = setTimeout(() => setJustAdded(null), 4000)
    return () => clearTimeout(timer)
  }, [categories, justAdded])

  return (
    <aside className={styles.shelf} aria-label="Hardware parts shelf">
      <header className={styles.header}>
        <div>
          <h2 className={styles.title}>Hardware shelf</h2>
          <p className={styles.meta}>Parts for this bench</p>
        </div>
        <div className={styles.stats} aria-label={`${available} of ${total} parts available`}>
          <span>{total} parts</span>
          {available < total && (
            <span title={`Cannot be added to this bench:\n${unavailableSummary}`}>{total - available} unavailable</span>
          )}
        </div>
      </header>

      <div className={styles.searchWrap}>
        <label className={styles.searchLabel} htmlFor="hardware-shelf-search">Find part</label>
        <input
          id="hardware-shelf-search"
          className={styles.search}
          type="search"
          placeholder="Search parts…"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
      </div>

      <div className={styles.catalogue}>
        {visibleCategories.map((category) => {
          const expanded = normalizedQuery !== '' || expandedId === category.id
          return (
            <section key={category.id} className={styles.category}>
              <button
                type="button"
                className={styles.categoryHeader}
                aria-expanded={expanded}
                aria-controls={`hardware-shelf-${category.id}`}
                onClick={() => setExpandedId(expandedId === category.id ? null : category.id)}
              >
                <span className={styles.categoryCopy}>
                  <strong>{category.label}</strong>
                  <small>{category.hint}</small>
                </span>
                <span className={styles.categoryCount}>{category.items.length + (online.byCategory.get(category.id)?.length ?? 0)}</span>
                <span className={styles.chevron} aria-hidden="true">{expanded ? '−' : '+'}</span>
              </button>

              {expanded && (
                <div id={`hardware-shelf-${category.id}`} className={styles.items}>
                  {shelfRows(category, online.byCategory.get(category.id) ?? []).map((row, index, rows) => {
                    const heading = row.group && row.group !== rows[index - 1]?.group
                      ? <h3 className={styles.subcategoryHeader}>{row.group}</h3>
                      : null
                    if (row.kind === 'online') {
                      if (remote.status !== 'ready') return null
                      return (
                        <Fragment key={`online:${row.parts[0].partId}`}>
                          {heading}
                          <ul className={remoteStyles.list}>
                            {row.parts.map((part) => (
                              <RemotePartRow
                                key={part.partId}
                                part={part}
                                library={library}
                                tree={remote.tree}
                                origin={shelfPlacementForCategories(category.id, part.categories)?.group || undefined}
                                onInstalled={setJustAdded}
                              />
                            ))}
                          </ul>
                        </Fragment>
                      )
                    }
                    const item = row.item
                    const matchedOn = searchExtra(item, category.label, queryTokens)
                    return (
                    <Fragment key={item.key}>
                      {heading}
                      <button
                        ref={(element) => {
                          if (element) itemRefs.current.set(item.key, element)
                          else itemRefs.current.delete(item.key)
                        }}
                        type="button"
                        className={styles.item}
                        data-just-added={item.partId !== undefined && item.partId === justAdded ? 'true' : undefined}
                        disabled={item.disabled}
                        aria-label={`Add ${item.label}`}
                        title={item.disabledReason ?? `Add ${item.label} to the bench`}
                        onClick={item.onSelect}
                      >
                        <span className={styles.render} aria-hidden="true">
                          {item.renderSrc
                            ? <img src={item.renderSrc} alt="" draggable={false} />
                            : <span className={styles.fallback} data-visual={item.visual}><Icon name={visualIcon(item.visual)} size={22} /></span>}
                        </span>
                        <span className={styles.itemCopy}>
                          <strong>{item.label}</strong>
                          <small>{item.disabledReason ?? item.hint}</small>
                          {matchedOn && <small className={styles.matchedOn}>Matched: {matchedOn}</small>}
                        </span>
                        {/* Every card adds a part; the mark says so, so a card
                            does not read as a choice between options. */}
                        {!item.disabled && <span className={styles.addMark} aria-hidden="true">+</span>}
                      </button>
                    </Fragment>
                    )
                  })}
                </div>
              )}
            </section>
          )
        })}

        {visibleCategories.length === 0 && (
          <p className={styles.empty}>No bench parts match “{query.trim()}”.</p>
        )}

        <RemotePartsList query={query} placed={online.placed} library={library} remote={remote} />
        <InstalledPartsSection />
      </div>
    </aside>
  )
}
