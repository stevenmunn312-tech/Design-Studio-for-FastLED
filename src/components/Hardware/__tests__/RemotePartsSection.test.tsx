import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { StrictMode } from 'react'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import RemotePartsSection from '../RemotePartsSection'
import HardwarePartsShelf from '../HardwarePartsShelf'
import { PART_CATALOGUE, partOrigin, registerParts, resetRegisteredPartsForTests, type PartCatalogueEntry } from '../../../build/parts/partCatalogue'
import { createPartsLibrary, resetPartsLibraryForTests, type PartsLibrary } from '../../../build/parts/partsLibrary'
import { partTypeById } from '../../../build/parts/partTypes'
import { PART_MANIFEST_VERSION } from '../../../build/parts/manifest/vocabulary'
import type { PartManifest } from '../../../build/parts/manifest/partManifest'
import { createMemoryCache } from '../../../build/parts/remote'
import { BASE, fakeHost, makeSigner, sha256Hex, signEnvelope, type Hosted } from '../../../build/parts/remote/__tests__/testKit'
import { resetSignedPartsForTests } from '../../../build/parts/signedParts'
import { useUiStore } from '../../../state/uiStore'

const BASE_MONITOR = 'adafruit-ina219-current-sensor'
const encoder = new TextEncoder()
const signer = makeSigner('ui-key')

function manifest(partId: string, revision = 1, extra: Record<string, unknown> = {}): PartManifest {
  const entry = PART_CATALOGUE[BASE_MONITOR] as PartCatalogueEntry
  return {
    ...(JSON.parse(JSON.stringify(entry)) as PartCatalogueEntry),
    partId,
    label: `Test ${partId}`,
    manifestVersion: PART_MANIFEST_VERSION,
    revision,
    partTypes: ['PowerMonitorInput'],
    categories: ['monitors'],
    verification: 'reviewed',
    sources: [{ facts: ['dimensionsMm'], ref: 'https://example.test/datasheet' }],
    ...extra,
  } as PartManifest
}

interface Offer { partId: string; revision: number; body: unknown; label: string; categories?: string[] }

/** Host a signed index offering these parts. */
function hostIndex(host: Hosted, offers: Offer[]): void {
  const parts = offers.map(({ partId, revision, body, label, categories = ['monitors'] }) => {
    const bytes = encoder.encode(signEnvelope(JSON.stringify(body), [signer]))
    const url = `packages/${partId}@${revision}.json`
    host.files.set(`${BASE}${url}`, bytes)
    return {
      partId, revision, label, partTypes: ['PowerMonitorInput'], interfaces: ['i2c'], chips: ['INA999'],
      categories, verification: 'reviewed',
      package: { url, sha256: sha256Hex(bytes), bytes: bytes.length },
    }
  })
  const payload = JSON.stringify({
    indexVersion: 1,
    generatedAt: '2026-11-01T00:00:00Z',
    categories: [
      { id: 'monitors', label: 'Power monitors', order: 1, parent: null },
      { id: 'inputs', label: 'Inputs', order: 2, parent: null },
      { id: 'power-monitoring', label: 'Power monitoring', order: 1, parent: 'inputs' },
    ],
    parts,
  })
  host.files.set(`${BASE}index.json`, encoder.encode(signEnvelope(payload, [signer])))
}

let host: Hosted

function library(baseUrl = BASE): PartsLibrary {
  return createPartsLibrary({
    baseUrl,
    cache: createMemoryCache(),
    clientOptions: { fetch: host.fetch, trustedKeys: [signer.trusted] },
  })
}

const OPENED: Array<() => void> = []

beforeEach(() => {
  const definition = partTypeById('PowerMonitorInput') as { downloadable: boolean }
  const before = definition.downloadable
  definition.downloadable = true
  OPENED.push(() => { definition.downloadable = before })
  host = fakeHost()
})

afterEach(() => {
  cleanup()
  while (OPENED.length > 0) OPENED.pop()!()
  resetRegisteredPartsForTests()
  resetSignedPartsForTests()
  resetPartsLibraryForTests()
})

describe('RemotePartsSection', () => {
  it('shows nothing and asks nothing when no parts host is configured', () => {
    hostIndex(host, [{ partId: 'sig-monitor', revision: 1, body: manifest('sig-monitor'), label: 'Sig monitor' }])
    const { container } = render(<RemotePartsSection query="monitor" library={library('')} />)
    expect(container.textContent).toBe('')
    expect(host.requests).toHaveLength(0)
  })

  it('finds a remote part by chip and category, then downloads and installs it', async () => {
    hostIndex(host, [{ partId: 'sig-monitor', revision: 1, body: manifest('sig-monitor'), label: 'Sig monitor' }])
    render(<RemotePartsSection query="ina999" library={library()} />)
    const button = await screen.findByRole('button', { name: 'Download Sig monitor' })
    // Nothing is installed by searching.
    expect(partOrigin('sig-monitor')).toBeUndefined()
    fireEvent.click(button)
    await waitFor(() => expect(screen.getByText('Installed')).toBeTruthy())
    expect(partOrigin('sig-monitor')).toBe('downloaded')
    expect(screen.queryByRole('button', { name: /Download/ })).toBeNull()
  })

  it('matches a category label', async () => {
    hostIndex(host, [{ partId: 'sig-monitor', revision: 1, body: manifest('sig-monitor'), label: 'Sig monitor' }])
    render(<RemotePartsSection query="power monitors" library={library()} />)
    expect(await screen.findByRole('button', { name: 'Download Sig monitor' })).toBeTruthy()
  })

  it('says a part needs a newer app and does not install it', async () => {
    const future = manifest('sig-monitor', 1, { manifestVersion: PART_MANIFEST_VERSION + 1 })
    hostIndex(host, [{ partId: 'sig-monitor', revision: 1, body: future, label: 'Sig monitor' }])
    render(<RemotePartsSection query="sig" library={library()} />)
    fireEvent.click(await screen.findByRole('button', { name: 'Download Sig monitor' }))
    expect((await screen.findByRole('alert')).textContent).toMatch(/Needs a newer Design Studio/)
    expect(partOrigin('sig-monitor')).toBeUndefined()
    expect(screen.queryByText('Installed')).toBeNull()
  })

  it('reports a part that fails validation without installing it', async () => {
    const bad = manifest('sig-monitor', 1, { dimensionsMm: 'wide' })
    hostIndex(host, [{ partId: 'sig-monitor', revision: 1, body: bad, label: 'Sig monitor' }])
    render(<RemotePartsSection query="sig" library={library()} />)
    fireEvent.click(await screen.findByRole('button', { name: 'Download Sig monitor' }))
    expect((await screen.findByRole('alert')).textContent).toMatch(/not valid/)
    expect(partOrigin('sig-monitor')).toBeUndefined()
  })

  it('offers an update for an installed part and applies it only on request', async () => {
    registerParts([manifest('sig-monitor', 1)], 'downloaded')
    hostIndex(host, [{ partId: 'sig-monitor', revision: 2, body: manifest('sig-monitor', 2), label: 'Sig monitor' }])
    // No search needed: updates are always listed.
    render(<RemotePartsSection query="" library={library()} />)
    const update = await screen.findByRole('button', { name: 'Update Sig monitor' })
    expect(update.textContent).toBe('Update to rev 2')
    expect((PART_CATALOGUE['sig-monitor'] as PartManifest).revision).toBe(1)
    fireEvent.click(update)
    await waitFor(() => expect((PART_CATALOGUE['sig-monitor'] as PartManifest).revision).toBe(2))
    await waitFor(() => expect(screen.queryByRole('button', { name: /Update/ })).toBeNull())
  })

  it('leaves bundled parts to the shelf and keeps quiet when the index is unreachable', async () => {
    const { container, rerender } = render(<RemotePartsSection query="" library={library()} />)
    await waitFor(() => expect(host.requests.length).toBeGreaterThan(0))
    expect(container.textContent).toBe('')
    rerender(<RemotePartsSection query="monitor" library={library()} />)
    expect((await screen.findByRole('status')).textContent).toMatch(/unavailable/)
  })
})

describe('HardwarePartsShelf search', () => {
  const items = [
    { key: 'a', nodeType: 'PowerMonitorInput', label: 'Current sensor', hint: 'INA219 over I2C', disabled: false, disabledReason: null, onSelect: vi.fn() },
    { key: 'b', nodeType: 'ButtonBank', label: 'Button', hint: 'A momentary control', disabled: false, disabledReason: null, onSelect: vi.fn() },
  ]
  const categories = [{ id: 'inputs', label: 'Inputs', hint: 'Controls', items }]

  it('matches every word across name, summary and shelf, and adds no remote section without a host', () => {
    useUiStore.getState().setHardwareShelfCategory(null)
    render(<HardwarePartsShelf categories={categories} targetNodeType={null} onTargetHandled={vi.fn()} />)
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'inputs ina219' } })
    expect(screen.getByRole('button', { name: 'Add Current sensor' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Add Button' })).toBeNull()
    expect(screen.queryByLabelText('Online parts library')).toBeNull()
  })

  it('reads a size typed with the letter x as the multiplication sign in a label', () => {
    useUiStore.getState().setHardwareShelfCategory(null)
    const panel = { key: 'p', nodeType: 'MatrixOutput', label: 'HUB75 panel, 64×64 P4', hint: 'HUB75, 5 V', disabled: false, disabledReason: null, onSelect: vi.fn() }
    render(<HardwarePartsShelf categories={[{ id: 'led-outputs', label: 'LED outputs', hint: 'Lights', items: [panel] }]} targetNodeType={null} onTargetHandled={vi.fn()} />)
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: '64x64' } })
    expect(screen.getByRole('button', { name: `Add ${panel.label}` })).toBeTruthy()
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: '64x32' } })
    expect(screen.queryByRole('button', { name: `Add ${panel.label}` })).toBeNull()
  })

  it('files an online part under its own group heading, not under the last bundled group', async () => {
    useUiStore.getState().setHardwareShelfCategory('power')
    hostIndex(host, [{ partId: 'sig-supply', revision: 1, body: manifest('sig-supply', 1, { categories: ['power-supplies'] }), label: 'Sig 24 V supply', categories: ['power-supplies'] }])
    resetPartsLibraryForTests(library())
    const contactor = { key: 'c', nodeType: 'Contactor', label: 'Contactor', hint: 'A big switch', subcategory: 'Switching › Contactors', disabled: false, disabledReason: null, onSelect: vi.fn() }
    render(<HardwarePartsShelf categories={[{ id: 'power', label: 'Power', hint: 'Supplies and switching', items: [contactor] }]} targetNodeType={null} onTargetHandled={vi.fn()} />)
    const download = await screen.findByRole('button', { name: 'Download Sig 24 V supply' })
    const headings = screen.getAllByRole('heading', { level: 3 })
    expect(headings.map((heading) => heading.textContent)).toEqual(['Supplies', 'Switching › Contactors'])
    const precedes = (a: Node, b: Node) => Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING)
    expect(precedes(headings[0], download) && precedes(download, headings[1])).toBe(true)
  })

  it('files online LED parts under their own headings, after the Custom forms', async () => {
    useUiStore.getState().setHardwareShelfCategory('led-outputs')
    hostIndex(host, [
      { partId: 'sig-matrix', revision: 1, body: manifest('sig-matrix', 1, { categories: ['led-matrices'] }), label: 'Sig matrix', categories: ['led-matrices'] },
      { partId: 'sig-strip', revision: 1, body: manifest('sig-strip', 1, { categories: ['led-strips'] }), label: 'Sig strip', categories: ['led-strips'] },
      { partId: 'sig-hub75', revision: 1, body: manifest('sig-hub75', 1, { categories: ['led-hub75-panels'] }), label: 'Sig HUB75', categories: ['led-hub75-panels'] },
    ])
    resetPartsLibraryForTests(library())
    const card = (key: string, label: string, partId?: string, subcategory?: string) => (
      { key, nodeType: 'MatrixOutput', label, hint: '5 V', partId, subcategory, disabled: false, disabledReason: null, onSelect: vi.fn() })
    const items = [
      card('custom', 'Custom matrix'),
      card('strip', 'Bundled strip', 'ws2815-strip-60', 'Strips'),
      card('hub75', 'Bundled HUB75', 'hub75-panel-64x64-p4', 'HUB75 panels'),
    ]
    render(<HardwarePartsShelf categories={[{ id: 'led-outputs', label: 'LED outputs', hint: 'Lights', items }]} targetNodeType={null} onTargetHandled={vi.fn()} />)
    await screen.findByRole('button', { name: 'Download Sig matrix' })
    const shown = [...document.querySelectorAll('h3, button[aria-label]')].map((element) => element.getAttribute('aria-label') ?? element.textContent)
    expect(shown).toEqual([
      'Add Custom matrix',
      'Strips', 'Add Bundled strip', 'Download Sig strip',
      'Matrices', 'Download Sig matrix',
      'HUB75 panels', 'Add Bundled HUB75', 'Download Sig HUB75',
    ])
  })

  it('loads the index under StrictMode, where the shelf mounts twice on a fresh install', async () => {
    useUiStore.getState().setHardwareShelfCategory('power')
    hostIndex(host, [{ partId: 'sig-supply', revision: 1, body: manifest('sig-supply', 1, { categories: ['power-supplies'] }), label: 'Sig 24 V supply', categories: ['power-supplies'] }])
    resetPartsLibraryForTests(library())
    render(<StrictMode><HardwarePartsShelf categories={[{ id: 'power', label: 'Power', hint: 'Supplies', items: [] }]} targetNodeType={null} onTargetHandled={vi.fn()} /></StrictMode>)
    expect(await screen.findByRole('button', { name: 'Download Sig 24 V supply' })).toBeTruthy()
  })

  it('points at the card a download adds, so the part does not seem to vanish', async () => {
    useUiStore.getState().setHardwareShelfCategory('power')
    hostIndex(host, [{ partId: 'sig-supply', revision: 1, body: manifest('sig-supply', 1, { categories: ['power-supplies'] }), label: 'Sig 24 V supply', categories: ['power-supplies'] }])
    resetPartsLibraryForTests(library())
    // The card the parent builds once the part is in the catalogue.
    const card = { key: 's', nodeType: 'PowerSupply', partId: 'sig-supply', label: 'Sig supply card', hint: '24 V', subcategory: 'Supplies', disabled: false, disabledReason: null, onSelect: vi.fn() }
    render(<HardwarePartsShelf categories={[{ id: 'power', label: 'Power', hint: 'Supplies', items: [card] }]} targetNodeType={null} onTargetHandled={vi.fn()} />)
    const cardButton = screen.getByRole('button', { name: 'Add Sig supply card' })
    expect(cardButton.getAttribute('data-just-added')).toBeNull()
    fireEvent.click(await screen.findByRole('button', { name: 'Download Sig 24 V supply' }))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Add Sig supply card' }).getAttribute('data-just-added')).toBe('true'), { timeout: 5000 })
    // Focus moves in an effect that runs after the commit that sets the mark,
    // so it may land a tick later than the attribute.
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Add Sig supply card' })))
  })

  it('still finds a downloaded part by the online name it was searched for', async () => {
    useUiStore.getState().setHardwareShelfCategory('power')
    hostIndex(host, [{ partId: 'sig-supply', revision: 1, body: manifest('sig-supply', 1, { label: 'Sig 24 V supply (STEMMA QT)', categories: ['power-supplies'] }), label: 'Sig 24 V supply (STEMMA QT)', categories: ['power-supplies'] }])
    resetPartsLibraryForTests(library())
    // The card's own label is shorter than the catalogue name.
    const card = { key: 's', nodeType: 'PowerSupply', partId: 'sig-supply', label: 'Sig supply card', hint: '24 V', subcategory: 'Supplies', disabled: false, disabledReason: null, onSelect: vi.fn() }
    render(<HardwarePartsShelf categories={[{ id: 'power', label: 'Power', hint: 'Supplies', items: [card] }]} targetNodeType={null} onTargetHandled={vi.fn()} />)
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'stemma qt' } })
    fireEvent.click(await screen.findByRole('button', { name: 'Download Sig 24 V supply (STEMMA QT)' }))
    await waitFor(() => expect(partOrigin('sig-supply')).toBe('downloaded'), { timeout: 5000 })
    expect(await screen.findByRole('button', { name: 'Add Sig supply card' })).toBeTruthy()
    expect(screen.queryByText(/No bench parts match/)).toBeNull()
  })

  it('lists an online library part in its own category without a search, and once only', async () => {
    useUiStore.getState().setHardwareShelfCategory('inputs')
    hostIndex(host, [{ partId: 'sig-monitor', revision: 1, body: manifest('sig-monitor', 1, { categories: ['power-monitoring'] }), label: 'Sig 64×32 monitor', categories: ['power-monitoring'] }])
    resetPartsLibraryForTests(library())
    render(<HardwarePartsShelf categories={categories} targetNodeType={null} onTargetHandled={vi.fn()} />)
    const download = await screen.findByRole('button', { name: 'Download Sig 64×32 monitor' })
    // No heading of its own: the Download button and its tooltip say where it comes from.
    expect(screen.queryByRole('heading', { name: 'Online parts library' })).toBeNull()
    expect(download.closest('li')?.getAttribute('title')).toMatch(/online parts library/)
    // A search that matches it keeps it in the category and adds no second listing.
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: '64x32' } })
    expect(screen.getAllByRole('button', { name: /Download Sig/ })).toHaveLength(1)
    expect(screen.queryByText(/No online parts match/)).toBeNull()
    // Downloading it takes it out of the online rows.
    fireEvent.click(download.isConnected ? download : screen.getByRole('button', { name: /Download Sig/ }))
    await waitFor(() => expect(partOrigin('sig-monitor')).toBe('downloaded'))
    await waitFor(() => expect(screen.queryByRole('button', { name: /Download Sig/ })).toBeNull())
  })
})
