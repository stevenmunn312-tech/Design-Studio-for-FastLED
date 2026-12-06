/**
 * Keeps the objects the canvas hands React Flow stable across recomputes.
 *
 * React Flow redraws a node or edge wrapper whenever the object it was given
 * for that id changes. The canvas decorates every node and edge (accessible
 * names, z-order, focus state), and rebuilding those decorations as fresh
 * objects on every graph change used to redraw every wrapper when one node
 * moved or one property changed. This mapper hands back last time's object for
 * any item whose source object and decoration are both unchanged.
 */
export interface StableMapper<In extends { id: string }, Out> {
  (items: readonly In[], derive: (item: In) => Out, same: (previous: Out, next: Out) => boolean): Out[]
}

export function createStableMapper<In extends { id: string }, Out>(): StableMapper<In, Out> {
  let cache = new Map<string, { item: In; out: Out }>()
  return (items, derive, same) => {
    const next = new Map<string, { item: In; out: Out }>()
    const result = items.map((item) => {
      const fresh = derive(item)
      const previous = cache.get(item.id)
      const out = previous && previous.item === item && same(previous.out, fresh) ? previous.out : fresh
      next.set(item.id, { item, out })
      return out
    })
    cache = next
    return result
  }
}

/** Whether two flat records hold the same values (one level deep). */
export function sameFields(a: Record<string, unknown> | undefined, b: Record<string, unknown> | undefined): boolean {
  if (a === b) return true
  if (!a || !b) return false
  const keys = Object.keys(a)
  if (keys.length !== Object.keys(b).length) return false
  return keys.every((key) => Object.is(a[key], b[key]))
}
