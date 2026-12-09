import { describe, expect, it } from 'vitest'
import { act, render } from '@testing-library/react'
import { useUploadStore } from '../uploadStore'
import { useUploadFields } from '../useUploadFields'

// A component that read the whole upload store re-rendered on every change to
// it, and during a build that is every chunk of log.
describe('useUploadFields', () => {
  it('re-renders for the fields it names and not for the rest of the store', () => {
    let renders = 0
    function Probe() {
      renders++
      const { selectedPort, busy } = useUploadFields('selectedPort', 'busy')
      return <span>{selectedPort}:{String(busy)}</span>
    }
    useUploadStore.setState({ selectedPort: 'COM3', busy: false, log: '' })
    const { container } = render(<Probe />)
    const afterMount = renders

    act(() => {
      for (let i = 0; i < 20; i++) useUploadStore.getState().appendLog(`line ${i}\n`)
    })
    expect(renders).toBe(afterMount)

    act(() => useUploadStore.setState({ selectedPort: 'COM9' }))
    expect(renders).toBe(afterMount + 1)
    expect(container.textContent).toBe('COM9:false')
  })
})
