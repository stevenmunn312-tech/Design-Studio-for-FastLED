import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import HardwarePartsShelf, { type HardwareShelfCategory } from '../HardwarePartsShelf'
import { useUiStore } from '../../../state/uiStore'

const categories: HardwareShelfCategory[] = [
  {
    id: 'inputs',
    label: 'Inputs',
    hint: 'Controls and sensors',
    items: [{
      key: 'button',
      nodeType: 'ButtonBank',
      label: 'Button',
      hint: 'A momentary control',
      disabled: false,
      disabledReason: null,
      visual: 'button',
      onSelect: vi.fn(),
    }],
  },
  {
    id: 'displays',
    label: 'Displays',
    hint: 'Screens and readouts',
    items: [{
      key: 'transport',
      nodeType: 'TransportDisplay',
      label: 'Transport display',
      hint: 'A colour now-playing screen',
      disabled: false,
      disabledReason: null,
      renderSrc: '/parts/transport.webp',
      onSelect: vi.fn(),
    }],
  },
]

describe('HardwarePartsShelf', () => {
  beforeEach(() => {
    useUiStore.getState().setHardwareShelfCategory(null)
  })

  /*
   * Which category is open is remembered across visits rather than reset on
   * every mount: the shelf unmounts on each trip to another workspace, and
   * re-finding your section every time is a tax that adds up. A blank sketch
   * is the one moment that state means nothing, so it closes them all.
   */
  it('opens nothing until a category is chosen, and remembers the choice', () => {
    const first = render(
      <HardwarePartsShelf categories={categories} targetNodeType={null} onTargetHandled={vi.fn()} />,
    )
    expect(screen.queryByRole('button', { name: 'Add Button' })).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: /Inputs/ }))
    expect(screen.getByRole('button', { name: 'Add Button' })).toBeTruthy()
    expect(useUiStore.getState().hardwareShelfCategory).toBe('inputs')

    // Leaving for another workspace and coming back keeps the section open.
    first.unmount()
    render(<HardwarePartsShelf categories={categories} targetNodeType={null} onTargetHandled={vi.fn()} />)
    expect(screen.getByRole('button', { name: 'Add Button' })).toBeTruthy()
  })

  it('says which parts the unavailable count means, and why', () => {
    const blocked: HardwareShelfCategory[] = [{
      ...categories[0],
      items: [
        ...categories[0].items,
        { ...categories[0].items[0], key: 'adc', label: 'Line-in ADC', disabled: true, disabledReason: 'Needs an ESP32-S3 board' },
      ],
    }]
    render(<HardwarePartsShelf categories={blocked} targetNodeType={null} onTargetHandled={vi.fn()} />)

    expect(screen.getByText('1 unavailable').title).toBe(
      'Cannot be added to this bench:\nLine-in ADC: Needs an ESP32-S3 board',
    )
  })

  it('browses parts by section and search', () => {
    useUiStore.getState().setHardwareShelfCategory('inputs')
    render(<HardwarePartsShelf categories={categories} targetNodeType={null} onTargetHandled={vi.fn()} />)

    expect(screen.getByRole('button', { name: 'Add Button' })).toBeTruthy()
    fireEvent.change(screen.getByRole('searchbox', { name: 'Find part' }), {
      target: { value: 'now-playing' },
    })
    expect(screen.getByRole('button', { name: 'Add Transport display' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Add Button' })).toBeNull()
  })

  it('shows the hidden text a search matched on, so no result looks unrelated', () => {
    const ssr: HardwareShelfCategory = {
      id: 'power',
      label: 'Power',
      hint: 'Supplies and switching',
      items: [{
        key: 'ssr', nodeType: 'RelayOutput', label: 'Seeed Grove 2-channel SSR', hint: 'Two AC phototriacs',
        partId: 'seeed-grove-2ch-ssr', disabled: false, disabledReason: null, onSelect: vi.fn(),
      }],
    }
    render(<HardwarePartsShelf categories={[...categories, ssr]} targetNodeType={null} onTargetHandled={vi.fn()} />)
    const search = screen.getByRole('searchbox', { name: 'Find part' })
    // "mc" is in the relay chip's name, which the card does not otherwise show.
    fireEvent.change(search, { target: { value: 'mc' } })
    expect(screen.getByRole('button', { name: 'Add Seeed Grove 2-channel SSR' }).textContent).toMatch(/^Seeed Grove 2-channel SSR.*Matched: Omron G3MC-202P/)
    // A match on what the card already shows adds nothing.
    fireEvent.change(search, { target: { value: 'phototriac' } })
    expect(screen.getByRole('button', { name: 'Add Seeed Grove 2-channel SSR' }).textContent).not.toMatch(/Matched/)
  })

  it('opens and focuses a part requested by Graph search', () => {
    const handled = vi.fn()
    render(
      <HardwarePartsShelf
        categories={categories}
        targetNodeType="TransportDisplay"
        onTargetHandled={handled}
      />,
    )

    const part = screen.getByRole('button', { name: 'Add Transport display' })
    expect(document.activeElement).toBe(part)
    expect(handled).toHaveBeenCalled()
  })
})
