import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, waitFor } from '@testing-library/react'
import OutputConsole from '../OutputConsole'
import { useUploadStore } from '../../../state/upload/uploadStore'
import { useCapacityStore } from '../../../state/upload/capacityStore'

describe('OutputConsole', () => {
  const writeText = vi.fn<(text: string) => Promise<void>>()

  beforeEach(() => {
    writeText.mockReset()
    writeText.mockResolvedValue()
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    })
    // No capacity reading by default — only the tests that care set one.
    useCapacityStore.setState({ status: 'idle', result: null, checkPhase: null, checkStartedAt: null, lastCheckMs: null })
    useUploadStore.setState({
      log: 'compile line\nupload line\n',
      serialLog: '',
      serialConnected: false,
      serialError: '',
      serialBaud: 115200,
      selectedPort: 'COM4',
      busy: false,
      status: { phase: 'done', message: 'Done' },
      consoleOpen: true,
    })
  })

  it('copies the complete compiler output and confirms success', async () => {
    const { getByRole } = render(<OutputConsole />)
    fireEvent.click(getByRole('button', { name: 'Copy text' }))

    await waitFor(() => expect(writeText).toHaveBeenCalledWith('compile line\nupload line\n'))
    expect(getByRole('button', { name: 'Copied' })).toBeTruthy()
  })

  it('shows a failed capacity check here, where the log it points at lives', () => {
    // The meter is a chip under the preview that says "see helper log" — and
    // the helper log is this panel, which knew nothing about the check. The
    // one place that reported the failure could not show why, and the place
    // that could show why did not know it had happened.
    useCapacityStore.setState({
      status: 'measured',
      result: {
        ok: false, overflow: false, target: 'esp32:esp32:esp32', flash: null, ram: null,
        error: 'Compile failed — see helper log', log: "error: 'wat' was not declared in this scope",
      },
    })
    const { getByText } = render(<OutputConsole />)

    expect(getByText(/Last capacity check/)).toBeTruthy()
    expect(getByText(/was not declared in this scope/)).toBeTruthy()
  })

  it('says nothing about a capacity check that was only queued', () => {
    // `busy` means nothing was compiled — there is no failure to report, and
    // the store is already retrying.
    useCapacityStore.setState({
      status: 'checking',
      result: {
        ok: false, overflow: false, busy: true, target: 'esp32:esp32:esp32', flash: null, ram: null,
        error: 'Another build is running — not measured',
      },
    })
    const { queryByText } = render(<OutputConsole />)

    expect(queryByText(/Last capacity check/)).toBeNull()
  })

  it('says what a running capacity check is doing, and for how long', () => {
    // A first build runs minutes with nothing streamed back; this panel used
    // to sit on "No output yet" for all of it.
    useUploadStore.setState({ log: '' })
    useCapacityStore.setState({ status: 'checking', checkPhase: 'compiling', checkStartedAt: Date.now() - 75_000 })
    const { getByRole, getByText, queryByText } = render(<OutputConsole />)

    expect(getByRole('status', { name: /Checking capacity, 1m 15s elapsed/ })).toBeTruthy()
    expect(getByText(/Compiling for the board/)).toBeTruthy()
    expect(queryByText(/No output yet/)).toBeNull()
  })

  it('reports a finished capacity check with its figures and time', () => {
    useCapacityStore.setState({
      status: 'measured',
      lastCheckMs: 151_000,
      result: {
        ok: true, overflow: false, target: 'esp32:esp32:esp32s3', flash: { used: 1, max: 7, percent: 14 }, ram: { used: 1, max: 11, percent: 9 },
      } as never,
    })
    const { getByText } = render(<OutputConsole />)

    expect(getByText(/Last capacity check · .*flash 14% · SRAM 9% · took 2m 31s/)).toBeTruthy()
  })

  it('hides toolchain noise until Verbose is ticked, without a second build', () => {
    // A single ESP32 build prints thousands of lines and almost all of them are
    // the toolchain talking to itself. Filtering is display-only, so the detail
    // is one click away rather than one more upload away.
    useUploadStore.setState({
      log: [
        '=== Player · compile ===',
        'In file included from .../driver/i2s.h:23,',
        '.../adc.h:19:2: warning: #warning "legacy adc driver is deprecated" [-Wcpp]',
        '   19 | #warning "legacy adc driver is deprecated"',
        '      |  ^~~~~~~',
        '[Player · compile exit code: 0]',
      ].join(String.fromCharCode(10)),
      verboseOutput: false,
    })
    const { getByText, queryByText, getByRole, rerender } = render(<OutputConsole />)

    expect(getByText(/Player · compile ===/)).toBeTruthy()
    expect(queryByText(/legacy adc driver is deprecated/)).toBeNull()

    fireEvent.click(getByRole('checkbox', { name: /Verbose/ }))
    rerender(<OutputConsole />)
    expect(getByText(/legacy adc driver is deprecated/)).toBeTruthy()
  })

  it('follows new output only while scrolled to the bottom', () => {
    const { container } = render(<OutputConsole />)
    const body = container.querySelector('pre')!
    // jsdom has no layout: give the log a 1000 px body in a 200 px window.
    let scrollHeight = 1000
    Object.defineProperty(body, 'scrollHeight', { configurable: true, get: () => scrollHeight })
    Object.defineProperty(body, 'clientHeight', { configurable: true, get: () => 200 })
    let scrollTop = 0
    Object.defineProperty(body, 'scrollTop', { configurable: true, get: () => scrollTop, set: (value: number) => { scrollTop = value } })

    act(() => useUploadStore.setState({ log: 'compile line\nupload line\nmore\n' }))
    expect(body.scrollTop).toBe(1000)

    // Scrolled back to read: the board printing more must not pull the view down.
    body.scrollTop = 300
    fireEvent.scroll(body)
    scrollHeight = 1200
    act(() => useUploadStore.setState({ log: 'compile line\nupload line\nmore\nand more\n' }))
    expect(body.scrollTop).toBe(300)

    // Back at the bottom, it follows again.
    body.scrollTop = 1000
    fireEvent.scroll(body)
    scrollHeight = 1400
    act(() => useUploadStore.setState({ log: 'compile line\nupload line\nmore\nand more\nlast\n' }))
    expect(body.scrollTop).toBe(1400)
  })

  it('disables copying when there is no output', () => {
    useUploadStore.setState({ log: '' })
    const { getByRole } = render(<OutputConsole />)

    expect((getByRole('button', { name: 'Copy text' }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('reports clipboard failures without hiding the output', async () => {
    writeText.mockRejectedValueOnce(new Error('clipboard unavailable'))
    const { getByRole, getByText } = render(<OutputConsole />)
    fireEvent.click(getByRole('button', { name: 'Copy text' }))

    await waitFor(() => expect(getByRole('button', { name: 'Copy failed' })).toBeTruthy())
    expect(getByText(/compile line/)).toBeTruthy()
  })

  it('shows serial output and copies the active tab', async () => {
    useUploadStore.setState({ serialLog: 'booted\nready\n' })
    const { getByRole, getByText } = render(<OutputConsole />)

    fireEvent.click(getByRole('tab', { name: 'Serial' }))
    expect(getByText(/booted/)).toBeTruthy()
    expect((getByRole('combobox', { name: 'Baud rate' }) as HTMLSelectElement).value).toBe('115200')

    fireEvent.click(getByRole('button', { name: 'Copy text' }))
    await waitFor(() => expect(writeText).toHaveBeenCalledWith('booted\nready\n'))
  })

  it.each([
    ['an upload', () => useUploadStore.setState({ busy: true })],
    ['a capacity check', () => useCapacityStore.setState({ status: 'checking', checkPhase: 'compiling', checkStartedAt: Date.now() })],
  ])('switches from Serial to Output when %s starts compiling', (_label, start) => {
    const { getByRole } = render(<OutputConsole />)
    fireEvent.click(getByRole('tab', { name: 'Serial' }))
    expect(getByRole('tab', { name: 'Serial' }).getAttribute('aria-selected')).toBe('true')

    act(() => start())
    expect(getByRole('tab', { name: 'Output' }).getAttribute('aria-selected')).toBe('true')

    // Going back to Serial mid-build is the user's call and sticks.
    fireEvent.click(getByRole('tab', { name: 'Serial' }))
    expect(getByRole('tab', { name: 'Serial' }).getAttribute('aria-selected')).toBe('true')
  })

  it('disables serial connect until a port is selected', () => {
    useUploadStore.setState({ selectedPort: '' })
    const { getByRole } = render(<OutputConsole />)

    fireEvent.click(getByRole('tab', { name: 'Serial' }))
    expect((getByRole('button', { name: 'Connect' }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('cannot be dismissed when embedded in the upload workbench', () => {
    const { queryByTitle } = render(<OutputConsole embedded />)

    expect(queryByTitle('Hide')).toBeNull()
  })
})
