import { isPartPinRef, type PartPinRef } from '../../build/parts/partReferences'
import type { NodePort } from '../../types'

export const BUTTON_BANK_ADD_HANDLE = 'add-button'
/** The trailing socket's label: connecting it adds a button wired to that input. */
export const BUTTON_BANK_ADD_LABEL = 'Add button…'
export const MAX_BUTTON_BANK_ENTRIES = 16

export interface ButtonBankEntry {
  /** Stable identity: labels and ordering may change without breaking edges. */
  id: string
  label: string
  /**
   * The controller GPIO the row is wired to, -1 while it has none, or a pin of
   * a GPIO expander (state/peripherals/gpioExpander.ts). Read a GPIO through
   * `buttonBoardPin`, never as a number.
   */
  pin: number | PartPinRef
  pullup: boolean
  /** Pin provenance mirrors hardware-node pin ownership, but per row. */
  assignedPin?: number
  assignedBoard?: string
  userPinsByBoard?: Record<string, number>
}

/** The controller GPIO a row is wired to: -1 for none, and for a row on a GPIO expander. */
export function buttonBoardPin(entry: Pick<ButtonBankEntry, 'pin'>): number {
  return typeof entry.pin === 'number' ? entry.pin : -1
}

function safeId(value: unknown, fallback: string): string {
  const cleaned = String(value ?? '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48)
  return cleaned || fallback
}

export function normalizeButtonBankEntries(value: unknown): ButtonBankEntry[] {
  if (!Array.isArray(value)) return []
  const used = new Set<string>()
  const entries: ButtonBankEntry[] = []
  for (const [index, candidate] of value.entries()) {
    if (!candidate || typeof candidate !== 'object' || entries.length >= MAX_BUTTON_BANK_ENTRIES) continue
    const raw = candidate as Partial<ButtonBankEntry>
    const base = safeId(raw.id, `button-${index + 1}`)
    let id = base
    let suffix = 2
    while (used.has(id)) id = `${base}-${suffix++}`
    used.add(id)
    const remembered = raw.userPinsByBoard && typeof raw.userPinsByBoard === 'object'
      ? Object.fromEntries(Object.entries(raw.userPinsByBoard)
          .filter(([, pin]) => Number.isFinite(Number(pin)))
          .map(([board, pin]) => [String(board), Math.round(Number(pin))]))
      : undefined
    entries.push({
      id,
      label: String(raw.label ?? `Button ${index + 1}`).trim().slice(0, 64) || `Button ${index + 1}`,
      // A pin on another part is kept exactly as saved.
      pin: isPartPinRef(raw.pin) ? { part: raw.pin.part, pin: raw.pin.pin }
        : Number.isFinite(Number(raw.pin)) ? Math.round(Number(raw.pin)) : -1,
      pullup: raw.pullup !== false,
      ...(Number.isFinite(Number(raw.assignedPin)) ? { assignedPin: Math.round(Number(raw.assignedPin)) } : {}),
      ...(typeof raw.assignedBoard === 'string' && raw.assignedBoard ? { assignedBoard: raw.assignedBoard } : {}),
      ...(remembered && Object.keys(remembered).length > 0 ? { userPinsByBoard: remembered } : {}),
    })
  }
  return entries
}

/** The id of the row every Button starts with. */
export const FIRST_BUTTON_ID = '1'

/**
 * The row a Button starts with when it is added from the bench, so the
 * module on the bench wires to a button at once instead of to nothing. Its
 * pin is the one the board's plan handed out, stamped like any app-assigned
 * pin so a later board change can move it; with no pin free it has none (-1)
 * and reads unpressed until one is chosen.
 */
export function firstButtonBankRow(pin: number | undefined, board?: string): ButtonBankEntry[] {
  return [{
    id: FIRST_BUTTON_ID,
    label: 'Button 1',
    pin: pin ?? -1,
    pullup: true,
    ...(pin !== undefined ? { assignedPin: pin } : {}),
    ...(pin !== undefined && board ? { assignedBoard: board } : {}),
  }]
}

export function buttonBankHandle(entryId: string): string {
  return `button-${entryId}`
}

/** The output of a Button's first row: what a one-button node is read through. */
export const FIRST_BUTTON_HANDLE = buttonBankHandle(FIRST_BUTTON_ID)

/** Where a row's press control on the node keeps its state in the hardware input store. */
export function buttonPressKey(nodeId: string, entryId: string = FIRST_BUTTON_ID): string {
  return `${nodeId}:${entryId}`
}

/**
 * A Button's `buttons` holding one row on `pin`, chosen by hand rather than
 * stamped as the app's. Templates, Help examples and fixtures that need a
 * single button on a known pin build it here.
 */
export function singleButtonRow(
  pin: number,
  options: { id?: string; label?: string; pullup?: boolean } = {},
): ButtonBankEntry[] {
  return [{
    id: options.id ?? FIRST_BUTTON_ID,
    label: options.label ?? 'Button 1',
    pin,
    pullup: options.pullup ?? true,
  }]
}

export function buttonBankEntryForHandle(value: unknown, handle: string | null | undefined): ButtonBankEntry | undefined {
  if (!handle?.startsWith('button-')) return undefined
  return normalizeButtonBankEntries(value).find((entry) => buttonBankHandle(entry.id) === handle)
}

export function buttonBankOutputs(value: unknown, includeAddHandle = true): NodePort[] {
  const outputs = normalizeButtonBankEntries(value).map((entry) => ({
    id: buttonBankHandle(entry.id),
    label: entry.label,
    dataType: 'bool',
  }))
  if (includeAddHandle && outputs.length < MAX_BUTTON_BANK_ENTRIES) {
    outputs.push({ id: BUTTON_BANK_ADD_HANDLE, label: BUTTON_BANK_ADD_LABEL, dataType: 'bool' })
  }
  return outputs
}

/** A readable id seed; uniqueness is resolved against the entries already present. */
export function nextButtonBankEntryId(value: unknown, targetHandle: string | null | undefined): string {
  const entries = normalizeButtonBankEntries(value)
  const used = new Set(entries.map((entry) => entry.id))
  const stem = safeId(targetHandle, `button-${entries.length + 1}`).replace(/^button-/, '') || `button-${entries.length + 1}`
  let candidate = stem
  let suffix = 2
  while (used.has(candidate)) candidate = `${stem}-${suffix++}`
  return candidate
}
