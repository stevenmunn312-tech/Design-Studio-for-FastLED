import { describe, expect, it } from 'vitest'
import {
  addDisplayWidget,
  createDisplayDocument,
  displayWidgetLimitMessage,
  displayWidgetRoom,
  duplicateDisplayScreen,
  duplicateDisplayWidget,
  duplicateDisplayWidgets,
  pasteDisplayWidgets,
} from '../displayEditor'
import { applyDisplayTemplate, DISPLAY_TEMPLATES } from '../displayTemplates'
import { DISPLAY_DOCUMENT_LIMITS, normalizeDisplayDocument, type DisplayDocument } from '../displayDocument'

const LIMIT = DISPLAY_DOCUMENT_LIMITS.widgetsPerDocument

function filled(count: number): DisplayDocument {
  let document = createDisplayDocument('screen', 240, 320)
  for (let index = 0; index < count; index += 1) document = addDisplayWidget(document, 'Text')
  return document
}

/*
 * A design keeps 64 widgets; loading one drops the rest. Adding, pasting and
 * duplicating went past that without a word, and the extra widgets vanished
 * at the next load.
 */
describe('the widget limit', () => {
  it('is what a saved design keeps', () => {
    const over = { ...filled(LIMIT), widgets: [...filled(LIMIT).widgets, ...filled(1).widgets.map((widget) => ({ ...widget, id: 'extra' }))] }
    expect(normalizeDisplayDocument(over)?.widgets).toHaveLength(LIMIT)
  })

  it('refuses every way of adding past it', () => {
    const full = filled(LIMIT)
    expect(displayWidgetRoom(full)).toBe(0)
    expect(addDisplayWidget(full, 'Text')).toBe(full)
    expect(duplicateDisplayWidget(full, full.widgets[0].id)).toBe(full)
    expect(pasteDisplayWidgets(full, [full.widgets[0]])).toEqual({ document: full, widgetIds: [] })
    expect(duplicateDisplayWidgets(full, [full.widgets[0].id]).document).toBe(full)
    expect(duplicateDisplayScreen(full, full.screens[0].id)).toEqual({ document: full, screenId: null })
    expect(applyDisplayTemplate(full, DISPLAY_TEMPLATES[0].id)).toBe(full)
    expect(displayWidgetLimitMessage(full, 1)).toBe(`This design has all ${LIMIT} of its widgets. Remove one to add another.`)
  })

  it('pastes all of a selection or none of it', () => {
    const nearly = filled(LIMIT - 1)
    const two = filled(2).widgets
    expect(pasteDisplayWidgets(nearly, two).widgetIds).toEqual([])
    expect(pasteDisplayWidgets(nearly, two.slice(0, 1)).document.widgets).toHaveLength(LIMIT)
    expect(displayWidgetLimitMessage(nearly, 2)).toBe('This design has room for 1 more widget, not 2. Remove some first.')
  })
})
