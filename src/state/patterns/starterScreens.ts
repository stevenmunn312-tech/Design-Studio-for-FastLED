import type { DisplayDocument, DisplayWidget, DisplayWidgetProperty, DisplayWidgetType } from '../displays/displayDocument'
import { createDisplayDocument } from '../displays/displayEditor'
import { defaultDisplayWidgetProperties } from '../displays/displayRegistry'
import { applyDisplayThemePreset } from '../displays/displayThemePresets'
import { adoptedControlRange } from '../player/wireFirstControls'

/*
 * The screen designs starters open with, drawn here rather than laid out by
 * the app: a wire-first control lands in the next free rectangle, which is
 * right for one made in passing and is no way to show what a screen can be.
 *
 * Widget ids are the port ids the starter's edges name, so they are stable
 * words. A control takes its range from the property it drives.
 */

type Box = readonly [x: number, y: number, width: number, height: number]
type Properties = Record<string, DisplayWidgetProperty>

function rangeOf(nodeType: string, property: string): Properties {
  const range = adoptedControlRange(nodeType, property, property)
  if (!range) throw new Error(`${nodeType}.${property} has no range for a control`)
  const { min, max, step } = range
  return { min, max, step }
}

const MARGIN = 8
const CARD_WIDTH = 224
const TAB_Y = 264
const ACCENT = '#ff4fc8'
const CYAN = '#4ae9ff'
const YELLOW = '#ffe84a'

const SCREENS = [
  { id: 'shape', name: 'Shape', icon: 'icon:particles' },
  { id: 'colour', name: 'Colour', icon: 'icon:palette' },
  { id: 'light', name: 'Light', icon: 'icon:power' },
] as const

/** The Touch Screen Control starter's design: three screens, one row of tabs. */
export function touchStarterScreen(displayId: string): DisplayDocument {
  const base = createDisplayDocument(displayId, 240, 320)

  const onScreen = (screenId: string) => (
    type: DisplayWidgetType, id: string, label: string, [x, y, width, height]: Box,
    properties: Properties = {}, parentId?: string,
  ): DisplayWidget => ({
    id, type, label, screenId,
    bounds: { x, y, width, height },
    ...(parentId ? { parentId } : {}),
    properties: { ...defaultDisplayWidgetProperties(type), ...properties },
  })

  /** The heading and the tabs every screen has. The current tab is a lit icon, the rest are buttons. */
  const frame = (screen: typeof SCREENS[number]): DisplayWidget[] => {
    const add = onScreen(screen.id)
    const header = `${screen.id}-header`
    const tabs = `${screen.id}-tabs`
    return [
      add('Container', header, 'Header', [MARGIN, 8, CARD_WIDTH, 48]),
      add('Image/Icon', `${screen.id}-icon`, 'Icon', [16, 16, 32, 32], { assetId: screen.icon, tint: true, tintColor: ACCENT }, header),
      add('Text', `${screen.id}-title`, `${screen.name} title`, [56, 16, 88, 32], { text: screen.name, fontSize: 20, wrap: false }, header),
      // Reads the LED output wired into the panel, so it needs no wire of its own.
      add('Status Indicator', `${screen.id}-lit`, 'LEDs', [144, 16, 80, 32], { source: 'lit', onLabel: 'LIVE', offLabel: 'DARK' }, header),
      add('Container', tabs, 'Tabs', [MARGIN, TAB_Y, CARD_WIDTH, 48]),
      ...SCREENS.map((tab, index) => {
        const id = `${screen.id}-tab-${tab.id}`
        const x = 20 + index * 76
        return tab.id === screen.id
          ? add('Image/Icon', id, `${tab.name} tab`, [x, TAB_Y + 4, 48, 40], { assetId: tab.icon, tint: true, tintColor: ACCENT }, tabs)
          : add('Button', id, `${tab.name} tab`, [x, TAB_Y, 48, 48], {
            text: tab.name, assetId: tab.icon, presentation: 'icon', goTo: tab.id,
          }, tabs)
      }),
    ]
  }

  const shape = onScreen('shape')
  const colour = onScreen('colour')
  const light = onScreen('light')
  const dial = (id: string, label: string, x: number, icon: string, tint: string): DisplayWidget[] => [
    shape('Container', `${id}-card`, `${label} card`, [x, 64, 108, 128]),
    shape('Dial', id, label, [x + 4, 66, 100, 100], rangeOf('Blobs', id), `${id}-card`),
    // Over the dial's empty middle. Only a control takes a touch, so a drag here still turns it.
    shape('Image/Icon', `${id}-icon`, `${label} icon`, [x + 34, 96, 40, 40], { assetId: icon, tint: true, tintColor: tint }, `${id}-card`),
    shape('Text', `${id}-label`, `${label} label`, [x + 4, 164, 100, 24], { text: label, align: 'center', wrap: false }, `${id}-card`),
  ]

  return {
    ...base,
    theme: {
      ...applyDisplayThemePreset(base.theme, 'theme:10-arcade-candy'),
      background: { kind: 'image', assetId: 'background:10-arcade-candy:240x320' },
      surfaceColor: '#1a1033',
      inactiveColor: '#a99bd0',
      // Flat cards: a widget inside a card shows no frame of its own.
      borderWidth: 0,
    },
    screens: SCREENS.map(({ id, name }) => ({ id, name })),
    widgets: [
      ...frame(SCREENS[0]),
      ...dial('speed', 'Speed', 8, 'icon:speed', CYAN),
      ...dial('size', 'Size', 124, 'icon:resize', YELLOW),
      shape('Container', 'count-card', 'Blobs card', [MARGIN, 200, CARD_WIDTH, 56]),
      shape('Text', 'count-label', 'Blobs label', [16, 204, 64, 48], { text: 'Blobs', wrap: false }, 'count-card'),
      shape('Step Control', 'count', 'Blobs', [84, 204, 144, 48], rangeOf('Blobs', 'count'), 'count-card'),

      ...frame(SCREENS[1]),
      // The running palette itself, swept through by the Palette Sweep node.
      colour('Colour Swatch', 'glow', 'Palette colour', [MARGIN, 64, CARD_WIDTH, 104], { showHex: false }),
      colour('Container', 'palette-card', 'Palette card', [MARGIN, 176, CARD_WIDTH, 80]),
      colour('Button', 'palette-previous', 'Previous palette', [12, 188, 56, 56], {
        text: 'Back', assetId: 'control:10-arcade-candy:pattern-previous', presentation: 'icon',
      }, 'palette-card'),
      colour('Text', 'palette-name', 'Palette name', [68, 188, 104, 56], { text: 'Palette', align: 'center', wrap: false }, 'palette-card'),
      colour('Button', 'palette-next', 'Next palette', [172, 188, 56, 56], {
        text: 'Next', assetId: 'control:10-arcade-candy:pattern-next', presentation: 'icon',
      }, 'palette-card'),

      ...frame(SCREENS[2]),
      light('Arc Gauge', 'level', 'Brightness percent', [MARGIN, 64, 120, 128], {
        source: 'level', min: 0, max: 100, decimals: 0, suffix: '%', fontSize: 20,
      }),
      light('Toggle', 'power', 'LEDs on', [136, 64, 96, 80], {
        assetId: 'control:10-arcade-candy:led-toggle', presentation: 'icon',
      }),
      light('Numeric Readout', 'led-count', 'LED count', [136, 152, 96, 40], {
        source: 'ledCount', min: 0, max: 9999, decimals: 0, suffix: ' LEDs', fontSize: 16,
      }),
      light('Container', 'brightness-card', 'Brightness card', [MARGIN, 200, CARD_WIDTH, 56]),
      light('Image/Icon', 'brightness-icon', 'Brightness icon', [12, 204, 48, 48], { assetId: 'control:10-arcade-candy:brightness' }, 'brightness-card'),
      light('Slider', 'brightness', 'Brightness', [68, 204, 152, 48], rangeOf('MatrixOutput', 'outputBrightness'), 'brightness-card'),
    ],
  }
}
