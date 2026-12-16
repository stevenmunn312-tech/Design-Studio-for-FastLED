import { describe, expect, it } from 'vitest'
import type { StudioEdge, StudioNode } from '../../../state/graphStore'
import { NODE_LIBRARY, libraryDefaults } from '../../../state/nodeLibrary'
import { generateCpp } from '../../cppGenerator'
import { METER_TO_LOUDNESS } from '../../../audio/stereoLevels'

/*
 * Loudness behind a capture switch: the line input reads its own meters, and
 * the microphone its gained chunk's RMS, as the microphone alone does. The
 * band peak adapts to its own recent maximum, so it read a quiet room as loud.
 */

function node(id: string, nodeType: string, properties: Record<string, unknown> = {}): StudioNode {
  const definition = NODE_LIBRARY.find((entry) => entry.type === nodeType)
  if (!definition) throw new Error(`no node type ${nodeType}`)
  return {
    id, type: 'studioNode', position: { x: 0, y: 0 },
    data: {
      label: definition.label, nodeType, category: definition.category,
      properties: { ...libraryDefaults(nodeType), ...properties },
      inputs: definition.inputs, outputs: definition.outputs,
    },
  } as StudioNode
}
const edge = (source: string, sourceHandle: string, target: string, targetHandle: string): StudioEdge =>
  ({ id: `${source}-${sourceHandle}-${target}-${targetHandle}`, source, sourceHandle, target, targetHandle }) as StudioEdge

function sketch(switched: boolean): string {
  const nodes = [node('board', 'Board', { profileId: 'generic-esp32-s3-n16r8-44pin-dual-usbc' }),
    node('out', 'MatrixOutput', { width: 8, height: 8, dataPin: 4 }),
    node('mic', 'MicInput', { partId: 'inmp441-i2s-microphone', i2sWs: 5, i2sSck: 6, i2sSd: 7 }),
    node('line', 'LineInput', { i2sMclk: 14, i2sBclk: 15, i2sLrclk: 16, i2sDout: 17, gain: 2 }),
    node('knob', 'EncoderInput', { pinA: 8, pinB: 9, pinSW: 10 }),
    node('audio', 'Audio', { sourceId: 'kind:microphone' }), node('features', 'AudioFeatures'),
    node('fill', 'SolidColor'), node('dim', 'BrightnessMod')]
  const edges = [edge('audio', 'audio', 'features', 'audio'), edge('features', 'loudness', 'dim', 'brightness'),
    edge('fill', 'frame', 'dim', 'frame'), edge('dim', 'frame', 'out', 'frame'),
    ...(switched ? [edge('knob', 'level', 'audio', 'select')] : [])]
  return generateCpp(nodes, edges)
}

describe('Loudness behind a capture switch', () => {
  it('reads the microphone chunk RMS while the microphone is the source', () => {
    const cpp = sketch(true)
    const update = cpp.slice(cpp.indexOf('void updateAudio() {'))
    const lineAt = update.indexOf('if (_audioSourceKind[source] == AUDIO_SOURCE_LINE_IN) {')
    const elseAt = update.indexOf('\n  } else {', lineAt)
    expect(lineAt).toBeGreaterThan(-1)
    const micArm = update.slice(elseAt, update.indexOf('_audioSpectrum[i] =', elseAt))
    expect(micArm).toContain('const fl::audio::Sample& _chunk = _audioProcessor->getSample();')
    expect(micArm).toContain('_audioLoudness = _level <= 0.0f ? 0.0f : (_level >= 1.0f ? 1.0f : _level);')
    expect(micArm).not.toContain('fl::max(_audioLeftLevel, _audioRightLevel)')
    // The line input keeps its meters.
    const lineArm = update.slice(lineAt, elseAt)
    expect(lineArm).toContain(`_audioLoudness = fl::min(1.0f, fl::max(_audioLeftLevel, _audioRightLevel) * ${Number(METER_TO_LOUDNESS.toPrecision(6))}f);`)
  })

  it('is the same rule as the microphone alone', () => {
    const alone = sketch(false)
    const rule = '    float _level = (_rms - '
    const line = (cpp: string) => cpp.split('\n').find((entry) => entry.includes(rule))!.trim()
    expect(line(sketch(true))).toBe(line(alone))
  })
})
