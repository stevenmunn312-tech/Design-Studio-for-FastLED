import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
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
})
