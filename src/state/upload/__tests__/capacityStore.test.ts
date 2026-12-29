import { beforeEach, describe, expect, it, vi } from 'vitest'

const compileCheck = vi.fn(async () => ({
  ok: true, overflow: false, target: 'esp32:esp32:esp32', flash: null, ram: null,
}))

const cancelCompileCheck = vi.fn(async () => true)

vi.mock('../../../utils/backendClient', () => ({ compileCheck, cancelCompileCheck }))

async function freshStore() {
  vi.resetModules()
  return import('../capacityStore')
}

const TARGET = { generate: () => 'CODE', inputKey: 'CODE', fqbn: 'esp32:esp32:esp32', toolchainReady: true, subject: 'sketch' } as const

describe('capacityStore', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    compileCheck.mockClear()
    compileCheck.mockResolvedValue({
      ok: true, overflow: false, target: 'esp32:esp32:esp32', flash: null, ram: null,
    })
  })

  it('never compiles anything on its own', async () => {
    // The whole point of making the meter user-initiated. A background check is
    // a full board compile per edit pause, and — because the helper serializes
    // builds on one project directory — it can take the build lock ahead of the
    // user's own Upload, which then waits on a build nobody asked for.
    // Publishing a target must stay free.
    const { useCapacityStore } = await freshStore()
    const { setTarget } = useCapacityStore.getState()

    setTarget(TARGET)
    await vi.advanceTimersByTimeAsync(10_000)

    expect(compileCheck).not.toHaveBeenCalled()
    expect(useCapacityStore.getState().status).toBe('idle')
  })

  it('measures when asked, and only then', async () => {
    const { useCapacityStore } = await freshStore()
    const { setTarget, check } = useCapacityStore.getState()

    setTarget(TARGET)
    check()
    await vi.advanceTimersByTimeAsync(0)

    expect(compileCheck).toHaveBeenCalledTimes(1)
    expect(useCapacityStore.getState().status).toBe('measured')
    expect(useCapacityStore.getState().result?.ok).toBe(true)
  })

  it('cancel stops the helper and restores the previous reading', async () => {
    const { useCapacityStore } = await freshStore()
    const { setTarget, check } = useCapacityStore.getState()

    setTarget(TARGET)
    check()
    await vi.advanceTimersByTimeAsync(0)
    const measured = useCapacityStore.getState().result

    let finish: (value: unknown) => void = () => {}
    compileCheck.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve }) as never)
    cancelCompileCheck.mockClear()
    check()
    await vi.advanceTimersByTimeAsync(0)
    expect(useCapacityStore.getState().status).toBe('checking')

    useCapacityStore.getState().cancel()
    expect(cancelCompileCheck).toHaveBeenCalledTimes(1)
    expect(useCapacityStore.getState().status).toBe('measured')
    expect(useCapacityStore.getState().checkPhase).toBeNull()

    // The cancelled run's late answer must not land.
    finish({ ok: false, overflow: false, cancelled: true, target: 'esp32:esp32:esp32', flash: null, ram: null, error: 'Capacity check cancelled' })
    await vi.advanceTimersByTimeAsync(0)
    expect(useCapacityStore.getState().result).toBe(measured)
  })

  it('measures an SD player where its upload builds it, so the upload reuses the build', async () => {
    const { useCapacityStore } = await freshStore()
    const { setTarget, check } = useCapacityStore.getState()

    setTarget({ ...TARGET, subject: 'player' })
    check()
    await vi.advanceTimersByTimeAsync(0)

    expect(compileCheck).toHaveBeenCalledWith('CODE', 'esp32:esp32:esp32', expect.anything(), undefined, undefined, 'player')
  })

  it('marks a reading stale once the graph moves on, without dropping it', async () => {
    // The cost of manual checking: a reading can outlive the design it
    // measured. It still says roughly where you stand, so it stays — but it
    // must never look current (in particular `MatrixOutputDeployPopup` blocks
    // an upload on a 'measured' overflow, never a stale one).
    const { useCapacityStore } = await freshStore()
    const { setTarget, check } = useCapacityStore.getState()

    setTarget(TARGET)
    check()
    await vi.advanceTimersByTimeAsync(0)
    expect(useCapacityStore.getState().status).toBe('measured')

    setTarget({ ...TARGET, generate: () => 'CODE WITH ONE MORE PATTERN', inputKey: 'CODE WITH ONE MORE PATTERN' })
    expect(useCapacityStore.getState().status).toBe('stale')
    expect(useCapacityStore.getState().result).not.toBeNull()

    // ...and current again the moment the graph comes back to what was measured.
    setTarget(TARGET)
    expect(useCapacityStore.getState().status).toBe('measured')
  })

  it('treats a board or engine switch as staleness too, not just a code edit', async () => {
    const { useCapacityStore } = await freshStore()
    const { setTarget, check } = useCapacityStore.getState()

    setTarget({ ...TARGET, engineTag: 'fbuild' })
    check()
    await vi.advanceTimersByTimeAsync(0)

    setTarget({ ...TARGET, engineTag: 'arduino-cli' })
    expect(useCapacityStore.getState().status).toBe('stale')
  })

  it('does not carry a sketch reading over to the player, or back', async () => {
    // Same board, different binary. Showing one subject's numbers under the
    // other's name is the same lie a board switch would be.
    const { useCapacityStore } = await freshStore()
    const { setTarget, check } = useCapacityStore.getState()

    setTarget(TARGET)
    check()
    await vi.advanceTimersByTimeAsync(0)
    expect(useCapacityStore.getState().subject).toBe('sketch')

    setTarget({ ...TARGET, generate: () => 'PLAYER', inputKey: 'PLAYER', subject: 'player' })
    expect(useCapacityStore.getState().status).toBe('stale')
  })

  it('drops the reading when there is nothing left to build', async () => {
    // Leaving the old numbers up meant a graph that stopped being buildable
    // still showed a reading — from a design that no longer existed.
    const { useCapacityStore } = await freshStore()
    const { setTarget, check } = useCapacityStore.getState()

    setTarget(TARGET)
    check()
    await vi.advanceTimersByTimeAsync(0)
    expect(useCapacityStore.getState().result).not.toBeNull()

    setTarget({ ...TARGET, generate: null })
    expect(useCapacityStore.getState().status).toBe('nothing-to-measure')
    expect(useCapacityStore.getState().result).toBeNull()
  })

  it('refuses to check what it cannot build', async () => {
    const { useCapacityStore } = await freshStore()
    const { setTarget, check } = useCapacityStore.getState()

    setTarget({ ...TARGET, toolchainReady: false })
    check()
    await vi.advanceTimersByTimeAsync(0)
    expect(compileCheck).not.toHaveBeenCalled()
    expect(useCapacityStore.getState().status).toBe('toolchain-missing')

    setTarget({ ...TARGET, generate: null })
    check()
    await vi.advanceTimersByTimeAsync(0)
    expect(compileCheck).not.toHaveBeenCalled()
  })

  it('tracks preparation failures and retries even while every target has null code', async () => {
    const { useCapacityStore } = await freshStore()
    const { setTarget, check } = useCapacityStore.getState()
    setTarget(TARGET)
    check()
    await vi.advanceTimersByTimeAsync(0)
    compileCheck.mockClear()

    setTarget({ ...TARGET, generate: null, preparing: true })
    expect(useCapacityStore.getState().status).toBe('preparing')
    expect(useCapacityStore.getState().result).toBeNull()
    check()
    for (const preparationError of ['Panel: Power failed', 'Panel: Play failed']) {
      setTarget({ ...TARGET, generate: null, preparationError })
      expect(useCapacityStore.getState().status).toBe('preparation-failed')
      expect(useCapacityStore.getState().target?.preparationError).toBe(preparationError)
      check()
    }
    setTarget({ ...TARGET, generate: null, preparing: true })
    expect(useCapacityStore.getState().status).toBe('preparing')
    check()
    expect(compileCheck).not.toHaveBeenCalled()
    setTarget(TARGET)
    expect(useCapacityStore.getState().status).toBe('idle')
  })

  it('retries a build-serialization collision, then reports it', async () => {
    // The helper serializes builds, so a check pressed during an Upload comes
    // back having compiled nothing. The user asked for this one, so retry
    // rather than making them press again — but not forever, or a
    // walked-away-from session polls a busy helper indefinitely.
    const { useCapacityStore } = await freshStore()
    const { setTarget, check } = useCapacityStore.getState()

    compileCheck.mockResolvedValue({
      ok: false, overflow: false, busy: true, target: 'esp32:esp32:esp32', flash: null, ram: null,
      error: 'Another build is running — not measured',
    } as never)

    setTarget(TARGET)
    check()
    await vi.advanceTimersByTimeAsync(0)
    expect(useCapacityStore.getState().status).toBe('checking')

    await vi.advanceTimersByTimeAsync(20_000)
    expect(compileCheck).toHaveBeenCalledTimes(4) // the press, plus three retries
    expect(useCapacityStore.getState().result?.busy).toBe(true)
  })

  it('names each step of a running check and times the whole of it', async () => {
    // The helper streams nothing back from a compile-only build, so the step
    // names are the only progress the Output tab can show.
    const { useCapacityStore } = await freshStore()
    const { setTarget, check } = useCapacityStore.getState()
    let finish: (value: unknown) => void = () => {}
    compileCheck.mockReturnValueOnce(new Promise((resolve) => { finish = resolve }) as never)

    setTarget(TARGET)
    check()
    expect(useCapacityStore.getState().checkPhase).toBe('generating')
    expect(useCapacityStore.getState().checkStartedAt).not.toBeNull()

    await vi.advanceTimersByTimeAsync(0)
    expect(useCapacityStore.getState().checkPhase).toBe('compiling')

    await vi.advanceTimersByTimeAsync(90_000)
    finish({ ok: true, overflow: false, target: 'esp32:esp32:esp32', flash: null, ram: null })
    await vi.advanceTimersByTimeAsync(0)
    expect(useCapacityStore.getState().checkPhase).toBeNull()
    expect(useCapacityStore.getState().lastCheckMs).toBeGreaterThanOrEqual(90_000)
  })

  it('says it is waiting while the helper is busy with another build', async () => {
    const { useCapacityStore } = await freshStore()
    const { setTarget, check } = useCapacityStore.getState()
    compileCheck.mockResolvedValueOnce({
      ok: false, overflow: false, busy: true, target: 'esp32:esp32:esp32', flash: null, ram: null,
    } as never)

    setTarget(TARGET)
    check()
    await vi.advanceTimersByTimeAsync(0)
    expect(useCapacityStore.getState().checkPhase).toBe('waiting')
  })

  it('keeps saying it is checking while the target moves under a running check', async () => {
    // Abandoning the check here used to reset the meter to "capacity not
    // checked" while the helper compiled on to completion — aborting the
    // request never stopped the build, only our listening. A press then looked
    // like it had done nothing, and a full toolchain build was spent on an
    // answer nobody saw. The key is not only the sketch text: `usbCdcOnBoot`
    // comes from the *detected port*, so a board enumerating mid-check was
    // enough to do it.
    const { useCapacityStore } = await freshStore()
    const { setTarget, check } = useCapacityStore.getState()

    let release: (value: unknown) => void = () => {}
    compileCheck.mockReturnValueOnce(new Promise((resolve) => { release = resolve }) as never)

    setTarget(TARGET)
    check()
    expect(useCapacityStore.getState().status).toBe('checking')

    setTarget({ ...TARGET, generate: () => 'SOMETHING ELSE', inputKey: 'SOMETHING ELSE' })
    expect(useCapacityStore.getState().status).toBe('checking')

    release({ ok: true, overflow: false, target: 'esp32:esp32:esp32', flash: null, ram: null })
    await vi.advanceTimersByTimeAsync(0)

    // The reading is real, and describes the design as it was — which is
    // exactly what `stale` is for, rather than being thrown away.
    expect(useCapacityStore.getState().result?.ok).toBe(true)
    expect(useCapacityStore.getState().status).toBe('stale')
  })

  it('drops an in-flight check when there is no longer anything to measure', async () => {
    // The exception to the rule above: an unbuildable target has nothing for a
    // reading to be stale *against*, and the stored one is dropped here for the
    // same reason.
    const { useCapacityStore } = await freshStore()
    const { setTarget, check } = useCapacityStore.getState()

    let release: (value: unknown) => void = () => {}
    compileCheck.mockReturnValueOnce(new Promise((resolve) => { release = resolve }) as never)

    setTarget(TARGET)
    check()
    setTarget({ ...TARGET, generate: null })

    release({ ok: true, overflow: false, target: 'esp32:esp32:esp32', flash: null, ram: null })
    await vi.advanceTimersByTimeAsync(0)

    expect(useCapacityStore.getState().result).toBeNull()
    expect(useCapacityStore.getState().status).toBe('nothing-to-measure')
  })

  it('does not let an older check land on top of a newer one', async () => {
    const { useCapacityStore } = await freshStore()
    const { setTarget, check } = useCapacityStore.getState()

    let releaseFirst: (value: unknown) => void = () => {}
    compileCheck.mockReturnValueOnce(new Promise((resolve) => { releaseFirst = resolve }) as never)

    setTarget(TARGET)
    check()
    setTarget({ ...TARGET, generate: () => 'SOMETHING ELSE', inputKey: 'SOMETHING ELSE' })
    check()
    await vi.advanceTimersByTimeAsync(0)

    expect(useCapacityStore.getState().status).toBe('measured')
    expect(useCapacityStore.getState().result?.target).toBe('esp32:esp32:esp32')

    // The first compile finishes late. It measured a design two edits ago and
    // must not replace the reading that describes the current one.
    releaseFirst({ ok: false, overflow: true, target: 'stale-board', flash: null, ram: null })
    await vi.advanceTimersByTimeAsync(0)

    expect(useCapacityStore.getState().status).toBe('measured')
    expect(useCapacityStore.getState().result?.target).toBe('esp32:esp32:esp32')
  })
})

describe('capacityStore and workspace trust', () => {
  it('takes the target published once trust is given', async () => {
    const { useCapacityStore } = await freshStore()
    const generate = vi.fn(() => 'CODE')
    useCapacityStore.getState().setTarget({ ...TARGET, awaitingTrust: true })
    useCapacityStore.getState().setTarget({ ...TARGET, generate, awaitingTrust: false })
    expect(useCapacityStore.getState().target?.awaitingTrust).toBe(false)
  })
})
