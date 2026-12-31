import { describe, expect, it } from 'vitest'
import { NODE_LIBRARY, spliceTargetPorts, wireDropRefusal } from '../nodeLibrary'
import { propertyInputsFor } from '../propertyInputs'

const port = (type: string, id: string) => {
  const def = NODE_LIBRARY.find((entry) => entry.type === type)!
  return def.inputs.find((entry) => entry.id === id)!
}
const takes = (source: string, type: string, id: string) => wireDropRefusal(source, type, port(type, id)) === null
const scalarInputs = (dataType: string) => NODE_LIBRARY.flatMap((def) =>
  def.inputs.filter((input) => input.dataType === dataType).map((input) => ({ type: def.type, input })))

describe('dropping a wire on an input', () => {
  it('puts on/off on a maths value but never on a setting', () => {
    for (const [type, id] of [['Smooth', 'value'], ['Math', 'a'], ['MapRange', 'value'], ['SampleHold', 'value']]) {
      expect(takes('bool', type, id), `${type}.${id}`).toBe(true)
    }
    for (const [type, id] of [
      ['PatternSlideshow', 'minTime'], ['MatrixOutput', 'brightness'], ['Smooth', 'response'], ['MapRange', 'inMin'], ['Juggle', 'speed'],
    ]) expect(takes('bool', type, id), `${type}.${id}`).toBe(false)
  })

  it('names only inputs that exist among the numbers on/off may drive', () => {
    const allowed = scalarInputs('float').filter(({ type, input }) => wireDropRefusal('bool', type, input) === null)
    expect(allowed.map(({ type, input }) => `${type}.${input.id}`).sort()).toEqual([
      'Audio.select', 'Clamp.value', 'Compare.a', 'Compare.b', 'Ease.t', 'Expression.a', 'Expression.b',
      'FormatNumber.value', 'Function.x', 'MapRange.value', 'Math.a', 'Math.b', 'SampleHold.value',
      'Smooth.value', 'Switch.a', 'Switch.b',
    ])
  })

  it('lets a number fire a trigger but not flip a switch', () => {
    for (const [type, id] of [['BeatFlash', 'beat'], ['Envelope', 'trigger'], ['Trigger', 'on'], ['PatternSlideshow', 'patternNext']]) {
      expect(takes('float', type, id), `${type}.${id}`).toBe(true)
    }
    for (const [type, id] of [['MatrixOutput', 'enabled'], ['PatternSlideshow', 'audioReactive'], ['RelayOutput', 'channel1'], ['BuzzerOutput', 'on']]) {
      expect(takes('float', type, id), `${type}.${id}`).toBe(false)
    }
  })

  it('refuses a number on every switch that has a field of its own', () => {
    for (const def of NODE_LIBRARY) {
      for (const input of propertyInputsFor(def.type)) {
        if (typeof def.defaultProperties?.[input.propertyKey] !== 'boolean') continue
        // Timer's Reset is a press that happens to have a field.
        if (def.type !== 'Timer' || input.id !== 'reset') {
          expect(wireDropRefusal('float', def.type, input), `${def.type}.${input.id}`).not.toBeNull()
        }
        expect(wireDropRefusal('bool', def.type, input), `${def.type}.${input.id}`).toBeNull()
      }
    }
  })

  it('does not splice an on/off result into a wire that sets a number', () => {
    const compare = NODE_LIBRARY.find((entry) => entry.type === 'Compare')!
    expect(spliceTargetPorts(compare, 'float', 'float', { nodeType: 'Juggle', portId: 'speed' })).toBeNull()
    expect(spliceTargetPorts(compare, 'float', 'float', { nodeType: 'Smooth', portId: 'value' }))
      .toEqual({ inPort: 'a', outPort: 'result' })
  })
})
