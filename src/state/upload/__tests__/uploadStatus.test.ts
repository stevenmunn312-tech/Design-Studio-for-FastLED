import { describe, it, expect } from 'vitest'
import { CARD_WRITE_SUCCESS, parseStatus, settledStatus, SHOW_UPLOAD_SUCCESS, thrownStatus, UPLOAD_SUCCESS } from '../uploadStore'

// parseStatus turns the helper's streamed compile/upload log into the compact
// status the MatrixOutput node shows. It must track phase order and surface
// errors (which auto-open the console).
describe('parseStatus', () => {
  it('names a full disk or a failed download instead of blaming the build', () => {
    expect(parseStatus('[disk-space] Only 1.2 GB is free on the drive\n').message).toBe('Not enough disk space — see output')
    expect(parseStatus('=== compile ===\nOSError: [Errno 28] No space left on device\n*** FAILED ***\n').message)
      .toBe('Not enough disk space — see output')
    expect(parseStatus('=== compile ===\nurlopen error [Errno 11001] getaddrinfo failed\n*** FAILED ***\n').message)
      .toBe('Download failed — check the connection')
    // arduino-cli passes on Go's resolver error; fbuild's package download
    // breaks off part-way (the helper retries it, then gives up).
    expect(parseStatus('dial tcp: lookup downloads.arduino.cc: no such host\n*** BUILD FAILED (exit code 1) ***\n').message)
      .toBe('Download failed — check the connection')
    expect(parseStatus('build error: package error: error decoding response body\n*** BUILD FAILED (exit code 1) ***\n').message)
      .toBe('Download failed — check the connection')
    // A download error that did not stop the run is not a failure at all.
    expect(parseStatus('Connection reset, retrying\n=== Sketch · compile ===\n').phase).toBe('compiling')
    expect(parseStatus('=== compile ===\nerror: expected ; before }\n*** FAILED ***\n').message).toBe('Error — see output')
  })

  it('reports compiling once the compile phase starts', () => {
    const s = parseStatus('=== Sketch · compile ===\n$ arduino-cli compile\n')
    expect(s.phase).toBe('compiling')
    expect(s.message).toBe('Compiling…')
  })

  it('switches to uploading and tracks the latest esptool percent', () => {
    const log =
      '=== Sketch · compile ===\nSketch uses 51% of program storage\n' +
      '=== Sketch · upload ===\nWriting at 0x10000... (12 %)\nWriting at 0x20000... (47 %)\n'
    const s = parseStatus(log)
    expect(s.phase).toBe('uploading')
    expect(s.percent).toBe(47)
    expect(s.message).toBe('Uploading 47%')
  })

  it('does not pick up the compile flash-usage percent as upload progress', () => {
    // 51% appears before the upload marker, so it must be ignored.
    const log = '=== Sketch · compile ===\nSketch uses 51% of program storage\n=== Sketch · upload ===\n'
    const s = parseStatus(log)
    expect(s.phase).toBe('uploading')
    expect(s.percent).toBeUndefined()
  })

  it('says an upload is queued while it waits for the build directory', () => {
    // Builds are serialized on one shared project directory, so an upload can
    // wait minutes before its first compiler output. That wait used to be
    // silent and the button sat on "Starting…" with nothing to say whether it
    // was queued, compiling, or wedged.
    const log = 'Uploading to COM4 (esp32:esp32:esp32)…\n'
      + '  [waiting] the build directory is busy with another build — queued behind it, nothing is wrong\n'
    const s = parseStatus(log)
    expect(s.phase).toBe('working')
    expect(s.message).toBe('Queued behind another build…')
  })

  it('stops reporting queued once the compile it waited for begins', () => {
    const log = '  [waiting] still queued (5s of 180s)…\n=== Sketch · compile ===\n'
    expect(parseStatus(log).phase).toBe('compiling')
  })

  it('calls a cancelled build cancelled, not failed', () => {
    // A killed process exits non-zero, so every failure rule below would claim
    // it. Reporting that as a build failure sends someone hunting for a fault
    // in a graph they simply changed their mind about — the commonest reason
    // to cancel being that the wrong board was selected.
    const log = [
      '=== Sketch · compile ===',
      '*** CANCELLED *** Stopped at your request — nothing was sent to the board.',
      '[Sketch · compile exit code: 130]',
    ].join(String.fromCharCode(10))
    const s = parseStatus(log)
    expect(s.phase).toBe('cancelled')
    expect(s.message).toBe('Cancelled')
  })

  it('tracks esptool v5\u2019s progress bar, not just v4\u2019s parenthesised percent', () => {
    // v4 drew `Writing at 0x0001a000... (42 %)`; v5.3 draws a bar and a decimal.
    // Matching only the older shape is why an upload showed nothing and then
    // jumped to done — the lines were arriving and being displayed, but no
    // percentage in them was ever recognised.
    const log = [
      '=== Sketch · upload ===',
      'Writing at 0x00000000 [=>       ]  12.5%  16384/131072 bytes...',
      'Writing at 0x0001a000 [====>    ]  42.0%  55296/131072 bytes...',
    ].join(String.fromCharCode(10))
    const s = parseStatus(log)
    expect(s.phase).toBe('uploading')
    expect(s.percent).toBe(42)
    expect(s.message).toBe('Uploading 42%')
  })

  it('still reads the older parenthesised percent', () => {
    const log = [
      '=== Sketch · upload ===',
      'Writing at 0x0001a000... (47 %)',
    ].join(String.fromCharCode(10))
    expect(parseStatus(log).percent).toBe(47)
  })

  it('never mistakes the compile size report for upload progress', () => {
    // `[size] flash 51%` is a bare percent too, and it sits before the upload
    // marker. The bar anchor is what keeps the two apart.
    const log = [
      '=== Sketch · compile ===',
      '  [size] flash 51% · ram 13%',
      '=== Sketch · upload ===',
    ].join(String.fromCharCode(10))
    const s = parseStatus(log)
    expect(s.phase).toBe('uploading')
    expect(s.percent).toBeUndefined()
  })

  it('reports done on a successful upload', () => {
    expect(parseStatus('=== Sketch · upload ===\n...\nUpload complete.\n').phase).toBe('done')
  })

  it('reports error on a non-zero exit code', () => {
    expect(parseStatus('[Sketch · compile exit code: 1]\n').phase).toBe('error')
  })

  it('reports error on an explicit failure banner', () => {
    expect(parseStatus('\n*** FAILED (exit code 74) ***\n').phase).toBe('error')
  })

  it('reports error on the phase-specific failure banners', () => {
    // The helper now says which phase failed (build vs upload) — both wordings
    // must still register as errors.
    expect(parseStatus("\n*** BUILD FAILED (exit code 1) *** The sketch didn't compile, so nothing was sent to the board — see the errors above.\n").phase).toBe('error')
    expect(parseStatus('\n*** UPLOAD FAILED (exit code 74) *** The sketch compiled, but flashing failed.\n').phase).toBe('error')
  })

  // The helper closes a failed run with one sentence that says which step
  // failed and what to do (`_upload_result_lines` in backend/firmware.py). The
  // status used to throw it away and say "Error — see output" for all of them.
  it('says which step failed, and keeps the helper\u2019s sentence as the detail', () => {
    const compile = parseStatus("=== Sketch · compile ===\n*** BUILD FAILED (exit code 1) *** The sketch didn't compile, so nothing was sent to the board — see the errors above.\n")
    expect(compile.message).toBe("Sketch didn't compile — see output")
    expect(compile.detail).toBe("The sketch didn't compile, so nothing was sent to the board — see the errors above.")

    const flash = parseStatus("*** UPLOAD FAILED (exit code 2) *** The sketch compiled, but flashing failed. If it couldn't connect, put the board in download mode (hold BOOT, tap RST) and retry.\n")
    expect(flash.message).toBe('Upload failed — check the board and port')
    expect(flash.detail).toMatch(/hold BOOT, tap RST/)

    const engine = parseStatus('*** BUILD FAILED (exit code 1) *** The build engine could not set up this board, so the sketch was not compiled and nothing was sent to the board — see the note above.\n')
    expect(engine.message).toBe("Build tools couldn't set up this board")
  })

  it('says a wireless upload failed over the network, with the board\u2019s own reason', () => {
    const wireless = parseStatus('=== Sketch · upload ===\n*** WIRELESS UPLOAD FAILED *** The board at lamp.local refused the update password.\n')
    expect(wireless.phase).toBe('error')
    expect(wireless.message).toBe('Upload over the network failed')
    expect(wireless.detail).toBe('The board at lamp.local refused the update password.')
  })

  it('reads the show upload\u2019s own failure lines the same way', () => {
    const build = parseStatus('*** Player build failed (exit 1) — nothing was flashed and the card was not touched. See the errors above. ***\n')
    expect(build.message).toBe('Player build failed — see output')
    expect(build.detail).toBe('Nothing was flashed and the card was not touched. See the errors above.')

    const flash = parseStatus("*** Player flash failed (exit 2) — if it couldn't connect, put the board in download mode (hold BOOT, tap RST) and retry ***\n")
    expect(flash.message).toBe('Upload failed — check the board and port')
    expect(flash.detail).toBe("If it couldn't connect, put the board in download mode (hold BOOT, tap RST) and retry")

    const card = parseStatus('*** SD transfer failed — the player is flashed, so retrying sends the files again without another build ***\n')
    expect(card.message).toBe('SD transfer failed — retry')
  })

  it('says a first build is fetching libraries rather than "Working…"', () => {
    const log = 'Uploading to COM4…\n\n=== vendoring FastLED 3.10.10 (first run, or after a pin change) ===\n$ download https://example.invalid/x.zip\n'
    expect(parseStatus(log)).toEqual({ phase: 'working', message: 'Fetching libraries (first build)…' })
    // Queued again after the fetch: the later line is what is happening now.
    expect(parseStatus(`${log}  [waiting] still queued (5s of 180s)…\n`).message).toBe('Queued behind another build…')
    expect(parseStatus(`${log}=== Sketch · compile ===\n`).phase).toBe('compiling')
  })

  it('is idle/working with no recognised markers', () => {
    expect(parseStatus('Uploading to COM4…\n').phase).toBe('working')
  })

  it('reports a specific "won\'t fit" message on a capacity overflow', () => {
    // The overflow also produces a non-zero exit code, but the size-error tag
    // must win so the message is specific rather than the generic one.
    const log =
      '=== Sketch · compile ===\nregion `iram0_0_seg\' overflowed by 2048 bytes\n' +
      '  [size-error] won\'t fit on this board\n[Sketch · compile exit code: 1]\n'
    const s = parseStatus(log)
    expect(s.phase).toBe('error')
    expect(s.message).toBe("Won't fit — too big for this board")
  })

  it('surfaces flash headroom from the compile size report', () => {
    const s = parseStatus('=== Sketch · compile ===\n  [size] flash 21% · ram 13%\n')
    expect(s.phase).toBe('compiling')
    expect(s.message).toBe('Compiling… · flash 21%')
  })

  it('flags a tight fit with a warning marker on done', () => {
    const log =
      '=== Sketch · compile ===\n  [size] flash 96% · ram 71%\n  [size-warning] little headroom left (flash 96%)\n' +
      '=== Sketch · upload ===\nUpload complete.\n'
    const s = parseStatus(log)
    expect(s.phase).toBe('done')
    expect(s.message).toBe('Done · flash 96% ⚠')
  })

  it('reports how long the whole run took, whichever engine ran it', () => {
    // Both engines end a run with the same `[time] total …` line, so this has
    // no engine-specific branch to test — only that the total reaches the
    // status alongside the size report.
    const log =
      '=== Sketch · compile ===\n  [size] flash 62% · ram 40%\n[Sketch · compile exit code: 0 · 1m 51s]\n' +
      '=== Sketch · upload ===\n[Sketch · upload exit code: 0 · 12.6s]\n' +
      '  [time] total 2m 04s\n\nUpload complete.\n'
    const s = parseStatus(log)
    expect(s.phase).toBe('done')
    expect(s.elapsed).toBe('2m 04s')
    expect(s.message).toBe('Done · flash 62% · 2m 04s')
  })

  it('reports the last total when a run builds more than once', () => {
    // A show upload flashes the player and then pushes files through it, so
    // the finished log carries the build's total plus the run's own.
    const log =
      '  [time] total 3m 12s\n=== Player · upload ===\n  [time] total 3m 40s\n' +
      'All done — songs/shows are on the card and the player is flashed.\n'
    expect(parseStatus(log).elapsed).toBe('3m 40s')
  })

  it('leaves the timing off a run that has not finished', () => {
    const s = parseStatus('=== Sketch · compile ===\n  [size] flash 62%\n')
    expect(s.phase).toBe('compiling')
    expect(s.elapsed).toBeUndefined()
  })

  it('does not mistake a phase exit-code duration for a failure', () => {
    // The exit-code line now carries its own duration; the failure rule keys
    // on the code, so a successful phase that took 1m must stay a success.
    expect(parseStatus('[Sketch · compile exit code: 0 · 1m 07s]\n').phase).not.toBe('error')
  })

  it('names a refused build rather than reporting a generic error', () => {
    // Builds share one project directory and are serialized, so a request can
    // be refused with nothing compiled. Saying "Error — see output" sends the
    // user to inspect a graph that is fine; the actionable fact is that
    // something else is building and they should retry.
    const log =
      '=== ✗ Sketch: another fbuild build is still running (waited 180s) ===\n' +
      '  Nothing was compiled or sent to the board — your sketch is fine.\n' +
      '*** DID NOT RUN *** Another build was already using the build directory.\n'
    const s = parseStatus(log)
    expect(s.phase).toBe('error')
    expect(s.message).toBe('Another build is running — try again')
  })

  it('still reports a real compile failure as an error', () => {
    // The rule above must not swallow genuine failures.
    const log = '=== Sketch · compile ===\nerror: expected \';\'\n[Sketch · compile exit code: 1]\n'
    expect(parseStatus(log)).toEqual({ phase: 'error', message: 'Error — see output' })
  })
})

// settledStatus decides how a finished run ends. Success needs the helper's
// own success line: a stream that just stops is not success.
describe('settledStatus', () => {
  it('is Done when the success line is present', () => {
    const log = '=== Sketch · upload ===\nWriting at 0x10000... (100 %)\nUpload complete.\n'
    expect(settledStatus(log, UPLOAD_SUCCESS).phase).toBe('done')
  })

  it('is an error when the stream ends without the success line', () => {
    const log = '=== Sketch · upload ===\nWriting at 0x10000... (47 %)\n'
    expect(settledStatus(log, UPLOAD_SUCCESS)).toEqual({ phase: 'error', message: 'Ended without a result — see output' })
  })

  it('keeps a named failure or cancel even when a success line came earlier', () => {
    expect(settledStatus('Card written — 1 file(s) copied\n*** CANCELLED *** Stopped.\n', SHOW_UPLOAD_SUCCESS).phase)
      .toBe('cancelled')
    expect(settledStatus('[error] the card is read-only\n', CARD_WRITE_SUCCESS).phase).toBe('error')
  })

  it('accepts each path its own marker', () => {
    expect(settledStatus('All done — the player is flashed.\n', SHOW_UPLOAD_SUCCESS).phase).toBe('done')
    expect(settledStatus('Card written — 2 file(s) copied, 0 already present.\n', CARD_WRITE_SUCCESS).phase).toBe('done')
  })
})

// A run that threw never reached the helper's own wording, so the status has
// to supply it. It used to guess: "Error — helper offline?".
describe('thrownStatus', () => {
  it('says the build tools stopped answering when the request itself failed', () => {
    const status = thrownStatus(new TypeError('Failed to fetch'))
    expect(status.message).toBe('Build tools stopped responding')
    expect(status.detail).toMatch(/^Build tools are not running\./)
    expect(JSON.stringify(status)).not.toMatch(/TypeError|Failed to fetch/)
  })

  it('keeps any other error\u2019s own words as the detail', () => {
    expect(thrownStatus(new Error('No response stream'))).toEqual({ phase: 'error', message: 'Error — see output', detail: 'No response stream' })
  })

  it('calls an aborted run cancelled', () => {
    expect(thrownStatus(new DOMException('aborted', 'AbortError')).phase).toBe('cancelled')
  })
})
