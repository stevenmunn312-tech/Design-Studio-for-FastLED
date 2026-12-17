import { describe, it, expect } from 'vitest'
import { clampPanelWidth, DEFAULT_SIDEBAR_WIDTH, savedSidebarWidth } from '../layoutPresets'

describe('clampPanelWidth', () => {
  it('passes through a value within bounds', () => {
    expect(clampPanelWidth(300, 220, 420)).toBe(300)
  })

  it('clamps below the minimum', () => {
    expect(clampPanelWidth(100, 220, 420)).toBe(220)
  })

  it('clamps above the maximum', () => {
    expect(clampPanelWidth(900, 220, 420)).toBe(420)
  })

  it('handles min === max', () => {
    expect(clampPanelWidth(500, 300, 300)).toBe(300)
  })
})

describe('savedSidebarWidth', () => {
  it('lifts the old 280 px default to the current default', () => {
    expect(DEFAULT_SIDEBAR_WIDTH).toBe(320)
    expect(savedSidebarWidth(280, 250)).toBe(320)
  })

  it('keeps a width the user dragged to', () => {
    expect(savedSidebarWidth(263, 320)).toBe(263)
  })

  it('falls back for a missing or non-numeric value, then clamps', () => {
    expect(savedSidebarWidth(null, 300)).toBe(300)
    expect(savedSidebarWidth('wide', 300)).toBe(300)
    expect(savedSidebarWidth(9999, 300)).toBe(420)
  })
})
