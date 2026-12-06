import { describe, expect, it } from 'vitest'
import { evalAnimartrix, type AnimartrixParams } from '../preview'
import { animartrixCppLines } from '../codegen'

/*
 * AnimARTrix stepped its phase by each frame's time, capped at 0.1 s, and
 * nowhere else did: at the hidden panel's 8 fps it ran 20% slow, and a seek
 * or a pattern resumed in a show landed on a different picture from the one
 * the same moment shows played through. It now integrates its rate like
 * every pattern's speed (speedPhase), in the preview and the sketch.
 */

const silent: AnimartrixParams = {
  effect: 'Polar Waves', speed: 1, audioAmount: 1,
  bass: 0, mids: 0, treble: 0, kick: 0, snare: 0, hihat: 0, beat: false,
}

const pixels = (frame: ReturnType<typeof evalAnimartrix>) => JSON.stringify(frame)

describe('AnimARTrix clock', () => {
  it('shows the same picture at a moment whatever the frame rate that reached it', () => {
    let stepped = ''
    for (let t = 0; t <= 10 + 1e-9; t += 0.125) stepped = pixels(evalAnimartrix('slow', silent, t, 8, 8))
    expect(stepped).toBe(pixels(evalAnimartrix('direct', silent, 10, 8, 8)))
  })

  it('emits the same integrated phase in the sketch, with no step cap', () => {
    const cpp = animartrixCppLines({
      id: 'ax', output: 'buf_ax', effect: 'Polar Waves', speed: '1.0f', audioAmount: '1.0f',
      bass: '0.0f', mids: '0.0f', treble: '0.0f', kick: '0.0f', snare: '0.0f', hihat: '0.0f', beat: 'false',
    }).join('\n')
    expect(cpp).toContain('_phase_ax_animartrix = (_phase_ax_animartrixT < 0.0f || t < _phase_ax_animartrixT) ? t * (_ax_axRate)')
    expect(cpp).toContain('_ax_axP=_phase_ax_animartrix*6.28318530718f;')
    expect(cpp).not.toMatch(/constrain\(t-/)
    expect(cpp).not.toContain('_ax_axPhase')
  })
})
