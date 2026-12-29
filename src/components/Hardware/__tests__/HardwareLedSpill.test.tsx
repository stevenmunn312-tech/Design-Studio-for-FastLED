import { describe, expect, it } from 'vitest'
import { render } from '@testing-library/react'
import HardwareLedSpill from '../HardwareLedSpill'
import { usePreviewStore } from '../../../state/previewStore'

describe('HardwareLedSpill', () => {
  it('goes dark with the Board master brightness at 0', () => {
    const frame = [[{ r: 255, g: 255, b: 255 }]]
    const pool = () => {
      const { container, unmount } = render(
        <HardwareLedSpill nodeId="led" gradientId="g" sampleCols={1} sampleRows={1} insetX={0} insetY={0} />,
      )
      const color = container.querySelector('circle')!.getAttribute('color')
      unmount()
      return color
    }
    usePreviewStore.getState().setOutputs(new Map([['led', { frame }]]), 255)
    expect(pool()).toBe('rgb(255 255 255)')
    usePreviewStore.getState().setOutputs(new Map([['led', { frame }]]), 0)
    expect(pool()).toBe('rgb(0 0 0)')
    usePreviewStore.getState().clear()
  })
})
