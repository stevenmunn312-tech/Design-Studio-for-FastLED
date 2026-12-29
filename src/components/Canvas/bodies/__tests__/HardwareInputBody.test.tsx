import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import HardwareInputBody from '../HardwareInputBody'
import { useHardwareInputStore } from '../../../../state/peripherals/hardwareInputStore'
import { keypadButtonKey } from '../../../../state/peripherals/keypad'
import { touchPadButtonKey } from '../../../../state/peripherals/touchPad'

const down = (key: string) => useHardwareInputStore.getState().button.get(key) ?? false

describe('HardwareInputBody keyboard', () => {
  afterEach(cleanup)

  it.each([
    ['TouchButtonInput', 'touch', 'kb-touch'],
    ['KeypadInput', 'Key 1', keypadButtonKey('kb-pad', 0)],
    ['TouchPadInput', 'Electrode 0', touchPadButtonKey('kb-cap', 0)],
  ])('holds the %s control while Space or Enter is down', (nodeType, label, storeKey) => {
    const nodeId = nodeType === 'TouchButtonInput' ? storeKey : storeKey.startsWith('kb-pad') ? 'kb-pad' : 'kb-cap'
    render(<HardwareInputBody nodeId={nodeId} nodeType={nodeType} />)
    const button = screen.getByRole('button', { name: label })
    for (const key of [' ', 'Enter']) {
      expect(fireEvent.keyDown(button, { key })).toBe(false)
      expect(down(storeKey)).toBe(true)
      fireEvent.keyUp(button, { key })
      expect(down(storeKey)).toBe(false)
    }
    fireEvent.keyDown(button, { key: ' ' })
    fireEvent.blur(button)
    expect(down(storeKey)).toBe(false)
  })

  it.each([
    ['TouchButtonInput', 'touch', 'um-touch', 'um-touch'],
    ['KeypadInput', 'Key 1', 'um-pad', keypadButtonKey('um-pad', 0)],
    ['TouchPadInput', 'Electrode 0', 'um-cap', touchPadButtonKey('um-cap', 0)],
  ])('releases a held %s control when the body unmounts', (nodeType, label, nodeId, storeKey) => {
    const view = render(<HardwareInputBody nodeId={nodeId} nodeType={nodeType} />)
    fireEvent.keyDown(screen.getByRole('button', { name: label }), { key: ' ' })
    expect(down(storeKey)).toBe(true)
    view.unmount()
    expect(down(storeKey)).toBe(false)
  })

  it('leaves a latched toggle on when the body unmounts', () => {
    const view = render(<HardwareInputBody nodeId="um-motion" nodeType="MotionInput" />)
    fireEvent.click(screen.getByRole('button', { name: 'motion' }))
    view.unmount()
    expect(down('um-motion')).toBe(true)
  })

  it('moves a preview slider with the arrow keys, Home and End', () => {
    const parentKey = vi.fn()
    render(<div onKeyDown={parentKey}><HardwareInputBody nodeId="kb-slide" nodeType="PotInput" /></div>)
    const slider = screen.getByRole('slider', { name: 'Pot position' })
    expect(slider.tabIndex).toBe(0)
    const value = () => useHardwareInputStore.getState().pot.get('kb-slide')
    for (const [key, expected] of [['ArrowRight', 0.51], ['ArrowUp', 0.52], ['ArrowLeft', 0.51], ['ArrowDown', 0.5], ['End', 1], ['ArrowRight', 1], ['Home', 0], ['ArrowLeft', 0]] as const) {
      expect(fireEvent.keyDown(slider, { key })).toBe(false)
      expect(value()).toBe(expected)
      expect(slider.getAttribute('aria-valuenow')).toBe(String(Math.round(expected * 100)))
    }
    expect(slider.getAttribute('aria-valuetext')).toBe('0.00')
    expect(parentKey).not.toHaveBeenCalled()
    fireEvent.keyDown(slider, { key: 'a' })
    expect(parentKey).toHaveBeenCalledTimes(1)
  })

  it('turns and presses the encoder dial from the keyboard', () => {
    vi.useFakeTimers()
    const parentKey = vi.fn()
    render(<div onKeyDown={parentKey}><HardwareInputBody nodeId="kb-enc" nodeType="EncoderInput" resetOnPress /></div>)
    const dial = screen.getByRole('spinbutton', { name: 'Encoder' })
    expect(dial.tabIndex).toBe(0)
    const encoder = () => useHardwareInputStore.getState().encoder.get('kb-enc')
    fireEvent.keyDown(dial, { key: 'ArrowUp' })
    fireEvent.keyDown(dial, { key: 'ArrowRight' })
    expect(dial.getAttribute('aria-valuenow')).toBe('2')
    fireEvent.keyDown(dial, { key: 'ArrowDown' })
    expect(dial.getAttribute('aria-valuenow')).toBe('1')
    fireEvent.keyDown(dial, { key: 'Enter' })
    expect(encoder()).toEqual({ position: 0, pressed: true })
    act(() => { vi.runAllTimers() })
    expect(encoder()?.pressed).toBe(false)
    expect(parentKey).not.toHaveBeenCalled()
    vi.useRealTimers()
  })
})
