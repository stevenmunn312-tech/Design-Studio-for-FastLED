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
import { shelfPlacementForCategories } from './shelfGrouping'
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

function visualIcon(visual: string | undefined): IconName {
  if (visual === 'matrix' || visual === 'hub75') return 'grid'
  if (visual === 'ring') return 'ring'
  if (visual === 'corkscrew') return 'wave'
  if (visual === 'strip') return 'strip'
  if (visual === 'stereo-vu') return 'bars'
  if (visual === 'custom-display') return 'frame'
  return 'field'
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
    for (const part of candidates) {
      const home = categories.find((category) => shelfPlacementForCategories(category.id, part.categories) !== null)
      if (!home) continue
      byCategory.set(home.id, [...(byCategory.get(home.id) ?? []), part])
      placed.add(part.partId)
    }
    return { byCategory, placed }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- installedState reads the catalogue
  }, [categories, normalizedQuery, remote, catalogueVersion])

  const visibleCategories = useMemo(() => {
    const tokens = tokenize(normalizedQuery)
    return categories
      .map((category) => ({
        ...category,
        items: tokens.length === 0
          ? category.items
          : category.items.filter((item) => {
              // Every word must match somewhere: name, summary, group, shelf, maker.
              const manufacturer = item.partId ? partById(item.partId)?.manufacturer : undefined
              const haystack = foldSearchText([
                item.label, item.hint, item.subcategory, category.label, manufacturer, item.nodeType,
              ].filter(Boolean).join(' '))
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

  return (
    <aside className={styles.shelf} aria-label="Hardware parts shelf">
      <header className={styles.header}>
        <div>
          <h2 className={styles.title}>Hardware shelf</h2>
          <p className={styles.meta}>Parts for this bench</p>
        </div>
        <div className={styles.stats} aria-label={`${available} of ${total} parts available`}>
          <span>{total} parts</span>
          {available < total && <span>{total - available} unavailable</span>}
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
                <span className={styles.categoryCount}>{category.items.length}</span>
                <span className={styles.chevron} aria-hidden="true">{expanded ? '−' : '+'}</span>
              </button>

              {expanded && (
                <div id={`hardware-shelf-${category.id}`} className={styles.items}>
                  {category.items.map((item, index) => (
                    <Fragment key={item.key}>
                      {item.subcategory && item.subcategory !== category.items[index - 1]?.subcategory && (
                        <h3 className={styles.subcategoryHeader}>{item.subcategory}</h3>
                      )}
                      <button
                        ref={(element) => {
                          if (element) itemRefs.current.set(item.key, element)
                          else itemRefs.current.delete(item.key)
                        }}
                        type="button"
                        className={styles.item}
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
                        </span>
                        {/* Every card adds a part; the mark says so, so a card
                            does not read as a choice between options. */}
                        {!item.disabled && <span className={styles.addMark} aria-hidden="true">+</span>}
                      </button>
                    </Fragment>
                  ))}
                  {remote.status === 'ready' && (online.byCategory.get(category.id)?.length ?? 0) > 0 && (
                    <>
                      <h3 className={styles.subcategoryHeader}>Online parts library</h3>
                      <ul className={remoteStyles.list}>
                        {online.byCategory.get(category.id)!.map((part) => (
                          <RemotePartRow
                            key={part.partId}
                            part={part}
                            library={library}
                            tree={remote.tree}
                            origin={shelfPlacementForCategories(category.id, part.categories)?.group || undefined}
                          />
                        ))}
                      </ul>
                    </>
                  )}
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
