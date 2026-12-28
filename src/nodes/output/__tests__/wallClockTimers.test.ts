/*
 * Three timers the board runs on millis() — the LED output's buttons, the
 * RTC's Manual time and the Stereo VU ballistics — keep wall time in the
 * preview, whatever Master Speed does to the animation clock (`tick`).
 */
import { beforeEach, describe, expect, it } from 'vitest'
import { evaluateGraphFull, resetEvaluatorState } from '../../../state/graphEvaluator'
import { useHardwareInputStore } from '../../../state/peripherals/hardwareInputStore'
import { buttonPressKey, singleButtonRow, FIRST_BUTTON_HANDLE } from '../../../state/player/buttonBank'
import { NODE_LIBRARY, libraryDefaults } from '../../../state/nodeLibrary'
import type { StudioEdge, StudioNode } from '../../../state/graphStore'
import { OUTPUT_EVALUATORS } from '../evaluate'
import type { EvalContext } from '../../../state/evaluator/types'

function node(id: string, nodeType: string, category: string, properties: Record<string, unknown> = {}): StudioNode {
  const def = NODE_LIBRARY.find((n) => n.type === nodeType)
  return {
    id, type: 'studioNode', position: { x: 0, y: 0 },
    data: { label: nodeType, nodeType, category, properties, inputs: def?.inputs ?? [], outputs: def?.outputs ?? [] },
  } as unknown as StudioNode
}
const edge = (id: string, source: string, sourceHandle: string, target: string, targetHandle: string) =>
  ({ id, source, sourceHandle, target, targetHandle }) as unknown as StudioEdge

beforeEach(() => resetEvaluatorState())

describe.each([0, 4])('at Master Speed %d', (speed) => {
  it('an LED output button registers a press', () => {
    const press = node('press', 'ButtonBank', 'input', { buttons: singleButtonRow(0) })
    const solid = node('solid', 'SolidColor', 'pattern', { r: 200, g: 0, b: 0 })
    const output = node('out', 'MatrixOutput', 'output', { width: 2, height: 2 })
    const edges = [edge('e1', 'solid', 'frame', 'out', 'frame'), edge('e2', 'press', FIRST_BUTTON_HANDLE, 'out', 'ledToggle')]
    const at = (frame: number) => evaluateGraphFull([press, solid, output], edges, frame * speed, 2, 2, {}, false, true, '', null, frame).frame!
    useHardwareInputStore.getState().setButton(buttonPressKey('press'), false)
    expect(at(0)[0][0].r).toBe(200)
    useHardwareInputStore.getState().setButton(buttonPressKey('press'), true)
    at(10)
    expect(at(20)[0][0].r).toBe(0)
    useHardwareInputStore.getState().setButton(buttonPressKey('press'), false)
  })

  it('the RTC Manual time runs at one second a second', () => {
    const rtc = node('rtc', 'RTCInput', 'input', {
      timeSource: 'Manual', startYear: 2026, startMonth: 3, startDay: 1, startHour: 10, startMinute: 0, startSecond: 0,
    })
    const at = (frame: number) => evaluateGraphFull([rtc], [], frame * speed, 2, 2, {}, true, true, '', null, frame).outputs.get('rtc')!.dateTime
    at(0)
    expect(at(60 * 90)).toMatchObject({ hour: 10, minute: 1, second: 30 })
  })
})

describe('Stereo VU ballistics', () => {
  it('draw the same whatever the animation clock does', () => {
    const draw = (speed: number) => {
      resetEvaluatorState()
      let loud = true
      const run: string[] = []
      for (let frame = 0; frame < 40; frame++) {
        loud = frame < 10
        const ctx = {
          input: () => ({ active: true, micActive: false, bass: loud ? 1 : 0, mids: loud ? 1 : 0, treble: loud ? 1 : 0, beat: false, spectrum: [], bpm: 120 }),
          num: (_id: string, _port: string, _props: unknown, _key: string, fallback: number) => fallback,
          pal: () => 'party', t: (frame * speed) / 60, elapsedT: frame / 60,
          stateKey: (id: string) => id, incoming: new Map(),
        } as unknown as EvalContext
        const vu = OUTPUT_EVALUATORS.StereoVuMeter!(ctx, 'vu', libraryDefaults('StereoVuMeter'), {} as StudioNode, 'StereoVuMeter').vu 
        run.push(JSON.stringify(vu))
      }
      return run
    }
    const steady = draw(1)
    expect(draw(0)).toEqual(steady)
    expect(draw(4)).toEqual(steady)
  })
})
