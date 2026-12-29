import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, waitFor } from '@testing-library/react'
import HelpModal from '../HelpModal'
import { useUiStore } from '../../../state/uiStore'
import { useGraphStore } from '../../../state/graphStore'
import { useAudioStore } from '../../../state/audio/audioStore'
import { useProjectStore } from '../../../state/projectStore'

const realStartAudio = useAudioStore.getState().startAudio
const startAudio = vi.fn(async () => {})

describe('HelpModal session state', () => {
  beforeEach(() => {
    useGraphStore.getState().loadGraph([], [])
    useUiStore.setState({
      helpOpen: true,
      helpTab: 'quickstart',
      helpNodeReference: {
        search: '',
        expandedCategory: 'input',
        selectedType: '',
      },
      testSignal: false,
    })
    startAudio.mockClear()
    useAudioStore.setState({ startAudio })
  })

  afterEach(() => useAudioStore.setState({ startAudio: realStartAudio }))

  it('reopens on the last selected top-level tab', () => {
    const first = render(<HelpModal />)

    fireEvent.click(first.getByRole('tab', { name: 'Upload & Export' }))
    expect(useUiStore.getState().helpTab).toBe('upload')

    first.unmount()

    const second = render(<HelpModal />)

    expect(second.getByRole('tab', { name: 'Upload & Export' }).getAttribute('aria-selected')).toBe('true')
    expect(second.getByText('Before the first upload')).toBeTruthy()
  })

  it('states what the DMX preview receives in each mode', () => {
    useUiStore.setState({ helpTab: 'upload' })
    const text = render(<HelpModal />).baseElement.textContent ?? ''

    expect(text).toContain('Preview receives Art-Net or sACN')
    expect(text).toContain('A DMX512 node opens no listener')
  })

  it('explains online parts on the Hardware tab', () => {
    const view = render(<HelpModal />)

    fireEvent.click(view.getByRole('tab', { name: 'Hardware' }))

    expect(view.getByText('Online parts')).toBeTruthy()
    expect(view.getByText('Needs a newer Design Studio')).toBeTruthy()
    expect(view.getByText(/A held node\./)).toBeTruthy()
  })

  it('shows version, license, and credits on the About tab', () => {
    const view = render(<HelpModal />)

    fireEvent.click(view.getByRole('tab', { name: 'About' }))

    expect(view.getByText(`Version ${__APP_VERSION__}`)).toBeTruthy()
    expect(view.getByText('Steven Munn')).toBeTruthy()
    expect(view.getByText('Stefan Petrick')).toBeTruthy()
    expect(view.getByRole('link', { name: 'AnimARTrix' }).getAttribute('href')).toBe('https://github.com/StefanPetrick/animartrix')
    expect(view.getByRole('link', { name: 'FastLED library' })).toBeTruthy()
    expect(view.getByRole('link', { name: 'third-party notices' })).toBeTruthy()
  })

  it('explains every Music Player property and separates optional sockets', () => {
    useUiStore.setState({
      helpTab: 'nodes',
      helpNodeReference: { search: 'music player', expandedCategory: 'show', selectedType: 'PatternMaster' },
    })
    const view = render(<HelpModal />)
    expect(view.getByRole('heading', { name: 'Music Player' })).toBeTruthy()
    expect(view.getByText(/6 inputs · 14 optional · 2 outputs · 14 properties/)).toBeTruthy()
    expect(view.getByText(/12 seconds is not a forced change deadline/)).toBeTruthy()
    expect(view.getByText(/Playback volume from 0/)).toBeTruthy()
    expect(view.getByText(/Controls random pattern, hold-time/)).toBeTruthy()
    expect(view.getByText(/Duration of the change between patterns/)).toBeTruthy()
    expect(view.getByText(/Bluetooth makes the board a speaker your phone pairs with/)).toBeTruthy()
    expect(view.getAllByText(/radio-browser.info directory/).length).toBeGreaterThan(0)
    expect(view.getByText(/^Optional inputs/)).toBeTruthy()
    const article = view.container.querySelector('article')!
    expect(article.querySelectorAll('dt').length).toBe(14)
    expect(view.getAllByText(/Add step and Edit sequence/).length).toBeGreaterThan(0)
  })

  it('reopens the node reference where the session left off', async () => {
    const first = render(<HelpModal />)

    fireEvent.click(first.getByRole('tab', { name: 'Node Reference' }))
    fireEvent.change(first.getByLabelText('Find a node'), { target: { value: 'led matrix' } })

    let matrixOutputButton: HTMLElement | undefined
    await waitFor(() => {
      matrixOutputButton = first.getAllByRole('button').find((button) => button.textContent?.includes('LED MatrixMAT-OUT'))
      expect(matrixOutputButton).toBeTruthy()
    })

    fireEvent.click(matrixOutputButton!)
    expect(useUiStore.getState().helpNodeReference.search).toBe('led matrix')
    expect(useUiStore.getState().helpNodeReference.selectedType).toBe('MatrixOutput')

    first.unmount()

    const second = render(<HelpModal />)

    expect(second.getByRole('tab', { name: 'Node Reference' }).getAttribute('aria-selected')).toBe('true')
    expect((second.getByLabelText('Find a node') as HTMLInputElement).value).toBe('led matrix')
    expect(second.getByRole('heading', { name: 'LED Matrix' })).toBeTruthy()
  })

  it('opens the node reference on a general node introduction', () => {
    const view = render(<HelpModal />)

    fireEvent.click(view.getByRole('tab', { name: 'Node Reference' }))

    expect(view.getByRole('heading', { name: 'Using Nodes' })).toBeTruthy()
    expect(view.getByRole('heading', { name: 'Add or spawn nodes' })).toBeTruthy()
    expect(view.getByRole('heading', { name: 'Copy, paste, duplicate, and delete' })).toBeTruthy()
    expect(view.getByRole('button', { name: /Using Nodes/ })).toBeTruthy()
  })

  it('presents the first patch visually and separates deployment choices', () => {
    const view = render(<HelpModal />)

    expect(view.getByText('Your first working patch')).toBeTruthy()
    // The screenshot shows the Juggle starter, which is what the Quick Start
    // steps walk through — the alt text described a Rainbow node until 2026-08-14.
    expect(view.getByAltText(/Juggle node wired into the LED output/i)).toBeTruthy()

    fireEvent.click(view.getByRole('tab', { name: 'Upload & Export' }))

    expect(view.getByText('Choose the result you want')).toBeTruthy()
    expect(view.getByText('Run this design on LEDs')).toBeTruthy()
    expect(view.getByText('If an upload fails')).toBeTruthy()
  })

  // Help is a modal dialog but had none of the focus handling AppDialogHost
  // gives the other dialogs: Tab walked straight out into the canvas behind
  // it, nothing was focused on open, and closing dropped focus to the body.
  describe('dialog keyboard behaviour', () => {
    it('focuses the active tab on open and restores focus on close', async () => {
      const opener = document.createElement('button')
      document.body.appendChild(opener)
      opener.focus()

      const view = render(<HelpModal />)
      await waitFor(() => {
        expect(document.activeElement).toBe(view.getByRole('tab', { name: 'Quick Start' }))
      })

      view.unmount()
      expect(document.activeElement).toBe(opener)
      opener.remove()
    })

    it('keeps Tab inside the dialog', () => {
      const view = render(<HelpModal />)
      const focusable = Array.from(
        view.getByRole('dialog').querySelectorAll<HTMLElement>('a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])'),
      )
      const first = focusable[0]
      const last = focusable[focusable.length - 1]

      last.focus()
      fireEvent.keyDown(view.getByRole('dialog'), { key: 'Tab' })
      expect(document.activeElement).toBe(first)

      first.focus()
      fireEvent.keyDown(view.getByRole('dialog'), { key: 'Tab', shiftKey: true })
      expect(document.activeElement).toBe(last)
    })

    it('moves between tabs with arrow keys, Home and End', () => {
      const view = render(<HelpModal />)
      const quickStart = view.getByRole('tab', { name: 'Quick Start' })

      fireEvent.keyDown(quickStart, { key: 'ArrowRight' })
      expect(useUiStore.getState().helpTab).toBe('hardware')

      fireEvent.keyDown(view.getByRole('tab', { name: 'Hardware' }), { key: 'ArrowLeft' })
      expect(useUiStore.getState().helpTab).toBe('quickstart')

      fireEvent.keyDown(view.getByRole('tab', { name: 'Quick Start' }), { key: 'End' })
      expect(useUiStore.getState().helpTab).toBe('about')

      fireEvent.keyDown(view.getByRole('tab', { name: 'About' }), { key: 'Home' })
      expect(useUiStore.getState().helpTab).toBe('quickstart')
    })

    it('wraps around at both ends of the tab strip', () => {
      useUiStore.setState({ helpTab: 'about' })
      const view = render(<HelpModal />)

      fireEvent.keyDown(view.getByRole('tab', { name: 'About' }), { key: 'ArrowRight' })
      expect(useUiStore.getState().helpTab).toBe('quickstart')

      fireEvent.keyDown(view.getByRole('tab', { name: 'Quick Start' }), { key: 'ArrowLeft' })
      expect(useUiStore.getState().helpTab).toBe('about')
    })

    it('exposes one tab stop for the strip and links the panel to its tab', () => {
      const view = render(<HelpModal />)

      const selected = view.getByRole('tab', { name: 'Quick Start' })
      expect(selected.getAttribute('tabindex')).toBe('0')
      expect(view.getByRole('tab', { name: 'About' }).getAttribute('tabindex')).toBe('-1')

      const panel = view.getByRole('tabpanel')
      expect(panel.getAttribute('aria-labelledby')).toBe(selected.id)
      expect(selected.getAttribute('aria-controls')).toBe(panel.id)
    })
  })

  it('explains what opening someone else’s project holds back', () => {
    const view = render(<HelpModal />)

    expect(view.getByText('Opening a project from someone else')).toBeTruthy()
    expect(view.getByText('Formula and Code nodes')).toBeTruthy()
    expect(view.getAllByText(/No network listener is opened/).length).toBeGreaterThan(0)
    const text = view.baseElement.textContent ?? ''
    expect(text).toContain('Upload and Export BinaryWait until you choose Run it')
    expect(text).toContain('Export .ino and Export PlatformIODownload the source without asking')
  })

  it('documents the workspace features that live outside the canvas', () => {
    const view = render(<HelpModal />)

    expect(view.getByText('Beyond the canvas')).toBeTruthy()
    expect(view.getByText('Plan the physical build')).toBeTruthy()
    expect(view.getByText('Record the preview')).toBeTruthy()
    expect(view.getByText('Review saved patterns')).toBeTruthy()
    expect(view.getByText('Drive several outputs')).toBeTruthy()
    expect(view.getAllByText(/View → Panel layout/).length).toBeGreaterThan(0)
  })

  it('documents the Hardware-branch workbench and its ownership rules', () => {
    const view = render(<HelpModal />)

    fireEvent.click(view.getByRole('tab', { name: 'Hardware' }))

    expect(view.getByText('The hardware workbench')).toBeTruthy()
    expect(view.getByText('One component, two views')).toBeTruthy()
    expect(view.getByText('Changing boards and pins')).toBeTruthy()
    expect(view.getByText('Hardware tab versus Build Diagram')).toBeTruthy()
    expect(view.getByText(/Delete or Backspace disconnects a hardware-managed node/)).toBeTruthy()
    expect(view.getByText(/embedded Output\/Serial console/)).toBeTruthy()
  })

  /*
   * The Displays page explains the shipped model, not a placeholder.
   *
   * Touch and control routing carried "being rebuilt" notes while their model
   * was changing, which was the right call then and would be a gap now. This
   * asserts the prose says the things a reader has to know and, explicitly, that
   * no section has fallen back to a placeholder — the one failure mode a help
   * page has, since a stale note renders perfectly happily.
   */
  it('explains touch and control routing against the shipped model', () => {
    const view = render(<HelpModal />)

    fireEvent.click(view.getByRole('tab', { name: 'Displays' }))

    expect(view.getByText('Using touch input')).toBeTruthy()
    expect(view.getByText('Connecting controls to displays')).toBeTruthy()
    // A touch panel is two chips, so it is two nodes, arriving linked.
    expect(view.getByText(/a digitiser sitting over the glass/)).toBeTruthy()
    expect(view.getByText(/already linked/)).toBeTruthy()
    // A screen design owns its own touch; a template's controls also ride Controls.
    expect(view.getByText(/also travel on/)).toBeTruthy()
    expect(view.getByText(/the design owns the touch/)).toBeTruthy()
    expect(view.getByText(/companion Touch node/)).toBeTruthy()
    expect(view.getByText(/named action directly/)).toBeTruthy()
    // Player Controls shows its default rows and exposes the rest; Checks
    // flags the wires that connect without working, three ways.
    expect(view.getByText(/it shows the rows a panel usually has/)).toBeTruthy()
    expect(view.queryByText(/Connect control…/)).toBeNull()
    expect(view.getByText('By what it is')).toBeTruthy()
    expect(view.getByText('By where the cable ends')).toBeTruthy()
    expect(view.getByText('One job per control')).toBeTruthy()
    // Readings can come from the panel's own source rather than a cable.
    expect(view.getByText(/listing what the panel/)).toBeTruthy()
    // Direct property wires and template auto-wiring are the current model.
    expect(view.getAllByText(/Expose input/).length).toBeGreaterThan(0)
    expect(view.getByText(/Connect template controls/)).toBeTruthy()

    const page = view.getByRole('tabpanel')
    expect(page.textContent).not.toContain('Being rebuilt')
    expect(page.textContent).not.toContain('notes to follow')
  })

  it('describes the board catalogue by family rather than a stale fixed list', () => {
    const view = render(<HelpModal />)

    fireEvent.click(view.getByRole('tab', { name: 'Upload & Export' }))

    const catalogue = view.getByText(/dozens of exact board profiles and compile targets/)
    expect(catalogue).toBeTruthy()
    // Families that existed in the catalogue but were missing from the old
    // nine-board sentence.
    for (const family of ['Teensy', 'Adafruit', 'STM32', 'nRF52840', 'UNO R4']) {
      expect(catalogue.textContent).toContain(family)
    }
  })

  // What the output physically is comes from the part on the bench, and there
  // is no editor for it — so listing its four options as a setting documented
  // a control that does not exist.
  it('does not list the LED output form as a setting', () => {
    useUiStore.setState({
      helpTab: 'nodes',
      helpNodeReference: { search: '', expandedCategory: 'output', selectedType: 'MatrixOutput' },
    })
    const { container } = render(<HelpModal />)
    // CSS-module class names are hashed, so match the stable prefix.
    // Each property's dt starts with its label, then its default in a span.
    const settings = [...container.querySelectorAll('dt')]
      .map((row) => row.firstChild?.textContent ?? '')

    expect(settings.length).toBeGreaterThan(0)
    // Master brightness and frame rate are the Board's; this output keeps only its own dimmer.
    expect(settings.some((s) => s.startsWith('Frame Rate'))).toBe(false)
    expect(settings.some((s) => s.startsWith('Correction'))).toBe(true)
    expect(settings.some((s) => s.startsWith('Form'))).toBe(false)
  })

  it.each(['BeatDetect', 'SpectrumVisualizer'])('forces real audio for the %s live example', async (selectedType) => {
    useUiStore.setState({
      helpTab: 'nodes',
      helpNodeReference: {
        search: '',
        expandedCategory: 'audio',
        selectedType,
      },
      testSignal: true,
    })
    const view = render(<HelpModal />)

    fireEvent.click(view.getByRole('button', { name: /Try it live/ }))

    await waitFor(() => expect(useUiStore.getState().statusText).toMatch(/microphone starting/i))
    expect(useUiStore.getState().testSignal).toBe(false)
    expect(startAudio).toHaveBeenCalledOnce()
  })

  it('opens a live example as its own project and closes Help', async () => {
    useUiStore.setState({
      helpTab: 'nodes',
      helpNodeReference: { search: '', expandedCategory: 'show', selectedType: 'PatternMaster' },
    })
    const view = render(<HelpModal />)

    fireEvent.click(view.getByRole('button', { name: /Try it live/ }))

    await waitFor(() => expect(useUiStore.getState().helpOpen).toBe(false))
    const { projects, currentProjectId } = useProjectStore.getState()
    expect(projects.find((project) => project.id === currentProjectId)?.name).toBe('Music Player example')
    expect(useGraphStore.getState().nodes.some((node) => node.data.nodeType === 'PatternMaster')).toBe(true)
    expect(useUiStore.getState().statusText).toMatch(/opened as its own project/i)
  })
})
