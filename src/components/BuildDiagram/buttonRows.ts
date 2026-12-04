import type { HardwareManifestItem, HardwarePinUse, HardwareProviderLine } from '../../build/hardwareManifest'

/**
 * A Button of several rows is that many switches on the bench, so the wiring
 * sheet draws one picture per row, each with its own signal wire and ground.
 * Drawn as one picture, every row's wire landed on the same switch pad, which
 * reads as all of those GPIOs joined at one button.
 *
 * Only the sheet splits a Button: the manifest, its pin tables and the
 * selection all keep the one item, and `sourceOf` leads a row back to it.
 */
export interface SplitButtonRows<C extends { id: string; itemId: string }> {
  items: HardwareManifestItem[]
  connections: C[]
  /** The Button item each row item was split from. */
  sourceOf: Map<string, string>
}

type Row = { order: number; label: string; pin?: HardwarePinUse; line?: HardwareProviderLine }

function rowsOf(item: HardwareManifestItem): Row[] {
  const pins = item.pins.map((pin, index): Row => ({ order: pin.signalOrder ?? index, label: pin.label, pin }))
  const lines = (item.providerLines ?? []).map((line): Row => ({ order: line.order, label: line.label, line }))
  return [...pins, ...lines].sort((a, b) => a.order - b.order)
}

export function splitButtonRows<C extends { id: string; itemId: string }>(
  items: readonly HardwareManifestItem[],
  connections: readonly C[],
): SplitButtonRows<C> {
  const sourceOf = new Map<string, string>()
  const connectionItem = new Map<string, string>()
  const split = items.flatMap((item) => {
    const rows = item.kind === 'button-input' ? rowsOf(item) : []
    if (rows.length < 2) return [item]
    return rows.map((row, index): HardwareManifestItem => {
      const id = `${item.id}#${index + 1}`
      sourceOf.set(id, item.id)
      if (row.pin) connectionItem.set(`${item.id}:${row.pin.propertyKey}`, id)
      // Alone on its picture, a row's line is the part's first.
      const pin = row.pin ? { ...row.pin, signalOrder: undefined } : undefined
      return {
        ...item,
        id,
        title: row.label.replace(/ pin$/, ''),
        pins: pin ? [pin] : [],
        providerLines: row.line ? [{ ...row.line, order: 0 }] : [],
        // One lamp to a row.
        facts: item.facts.lampCount === undefined ? item.facts : { ...item.facts, lampCount: 1 },
      }
    })
  })
  return {
    items: split,
    connections: connections.map((connection) => {
      const itemId = connectionItem.get(connection.id)
      return itemId ? { ...connection, itemId } : connection
    }),
    sourceOf,
  }
}
