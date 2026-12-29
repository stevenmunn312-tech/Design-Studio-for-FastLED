import { describe, it, expect, beforeEach } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import BoardPinoutPopup from '../BoardPinoutPopup'
import AppDialogHost from '../../AppDialog/AppDialogHost'
import { useUiStore } from '../../../state/uiStore'
import { useUploadStore } from '../../../state/upload/uploadStore'
import { boardProfileById, resolveBoardSelection } from '../../../build/boards/boardProfiles'
import { CUSTOM_BOARD_PROFILE_ID } from '../../../build/boards/customBoard'
import { useGraphStore } from '../../../state/graphStore'

// "Is this the board in my hand?" — the render beside its own pin list, so the
// answer is a glance rather than a datasheet comparison.

function open(profileId: string | null) {
  useUploadStore.setState({ pinoutProfileId: profileId } as never)
}

describe('BoardPinoutPopup', () => {
  beforeEach(() => open(null))

  it('renders nothing when no board is selected', () => {
    const { container } = render(<BoardPinoutPopup />)
    expect(container.firstChild).toBeNull()
  })

  it('renders nothing for a profile id that does not exist', () => {
    // A stale id must fail closed rather than throwing inside an overlay.
    open('no-such-board')
    const { container } = render(<BoardPinoutPopup />)
    expect(container.firstChild).toBeNull()
  })

  it('shows the imported render and every pin label', () => {
    const xiao = boardProfileById('seeed-xiao-esp32s3')!
    open(xiao.id)
    render(<BoardPinoutPopup />)

    const img = screen.getByAltText(/board render, USB connector down/i) as HTMLImageElement
    expect(img.getAttribute('src')).toBe(`/${xiao.render!.file}`)

    for (const pin of xiao.pins ?? []) {
      expect(screen.getAllByText(pin.label).length).toBeGreaterThan(0)
    }
  })

  it('separates pins that are not on the side headers', () => {
    // The XIAO's GPIO39-42 are underside pads. Listing them inline with the
    // side rails is precisely the misreading this whole feature exists to
    // prevent, so they get their own labelled group.
    open('seeed-xiao-esp32s3')
    render(<BoardPinoutPopup />)
    expect(screen.getByText('Not on the side headers')).toBeTruthy()
  })

  it('offers a legend that does not present unknown pins as usable', () => {
    open('seeed-xiao-esp32s3')
    render(<BoardPinoutPopup />)
    expect(screen.getByText('Free to use')).toBeTruthy()
    expect(screen.getByText('Not available on this board')).toBeTruthy()
    expect(screen.getByText('No board data')).toBeTruthy()
  })

  it('closes through the store', () => {
    open('seeed-xiao-esp32s3')
    render(<BoardPinoutPopup />)
    screen.getByLabelText('Close pinout').click()
    expect(useUploadStore.getState().pinoutProfileId).toBeNull()
  })

  it('closes on Escape', () => {
    open('seeed-xiao-esp32s3')
    render(<BoardPinoutPopup />)
    fireEvent.keyDown(document.body, { key: 'Escape' })
    expect(useUploadStore.getState().pinoutProfileId).toBeNull()
  })

  it('stays open when Escape answers the shared dialog', async () => {
    open('seeed-xiao-esp32s3')
    render(<><BoardPinoutPopup /><AppDialogHost /></>)
    const answer = useUiStore.getState().requestConfirm({ title: 'Replace?', message: 'Continue?' })
    fireEvent.keyDown(await screen.findByRole('dialog', { name: 'Replace?' }), { key: 'Escape' })
    await expect(answer).resolves.toBe(false)
    expect(useUploadStore.getState().pinoutProfileId).toBe('seeed-xiao-esp32s3')
  })
})

describe('BoardPinoutPopup on a second board', () => {
  it('shows the pinout of a custom board that is not the primary', () => {
    const second = {
      profileId: CUSTOM_BOARD_PROFILE_ID,
      customBoard: {
        version: 1, id: 'board-a', name: 'Bench board', referenceProfileId: 'esp32-generic-devkit-38pin',
        controllerPower: 'usb', defaultI2c: { mode: 'inherit' },
        leftPins: [{ id: 's1', role: 'supply', voltage: 3.3, direction: 'output' }, { id: 's2', role: 'gpio', gpio: 16, enabled: true }],
        rightPins: [{ id: 's3', role: 'gpio', gpio: 4, enabled: true }, { id: 's4', role: 'ground' }],
      },
    }
    const board = (id: string, properties: Record<string, unknown>) => ({
      id, type: 'studioNode', position: { x: 0, y: 0 },
      data: { label: 'Board', nodeType: 'Board', category: 'output', properties, inputs: [], outputs: [] },
    })
    const profile = resolveBoardSelection(second).profile!
    useGraphStore.setState({
      nodes: [board('b1', { profileId: 'seeed-xiao-esp32s3' }), board('b2', second)] as never[],
      edges: [], graphData: {}, activeGraphId: 'root',
    })
    useUploadStore.setState({ pinoutProfileId: profile.id } as never)
    render(<BoardPinoutPopup />)
    expect(screen.getByRole('dialog')).toBeTruthy()
    useGraphStore.setState({ nodes: [] })
  })
})
