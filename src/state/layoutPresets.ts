export type LayoutPresetId = 'build' | 'tune' | 'preview'

export const DEFAULT_SIDEBAR_WIDTH = 320
export const DEFAULT_PREVIEW_WIDTH = 496
export const MIN_SIDEBAR_WIDTH = 220
export const MAX_SIDEBAR_WIDTH = 420
export const MIN_PREVIEW_WIDTH = 320
export const MAX_PREVIEW_WIDTH = 720
export const MIN_CANVAS_WIDTH = 360

export interface LayoutPreset {
  sidebarWidth: number
  previewWidth: number
  sidebarOpen: boolean
  previewPanelOpen: boolean
}

export const LAYOUT_PRESETS: Record<LayoutPresetId, LayoutPreset> = {
  build: { sidebarWidth: DEFAULT_SIDEBAR_WIDTH, previewWidth: 380, sidebarOpen: true, previewPanelOpen: true },
  tune: { sidebarWidth: 220, previewWidth: 460, sidebarOpen: true, previewPanelOpen: true },
  preview: { sidebarWidth: 220, previewWidth: 640, sidebarOpen: false, previewPanelOpen: true },
}

export function clampPanelWidth(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

/** The sidebar default before it widened to give library pattern names room.
 *  Every layout record from those builds stored it whether or not the user
 *  chose it, and a dragged edge almost never lands on it exactly, so a saved
 *  width equal to it loads as today's default. */
const PREVIOUS_DEFAULT_SIDEBAR_WIDTH = 280

/** A sidebar width read from storage: the old default lifts to the current
 *  one, anything else non-numeric falls back, and the result is clamped. */
export function savedSidebarWidth(value: unknown, fallback: number): number {
  const width = value === PREVIOUS_DEFAULT_SIDEBAR_WIDTH
    ? DEFAULT_SIDEBAR_WIDTH
    : typeof value === 'number' && Number.isFinite(value) ? value : fallback
  return clampPanelWidth(width, MIN_SIDEBAR_WIDTH, MAX_SIDEBAR_WIDTH)
}
