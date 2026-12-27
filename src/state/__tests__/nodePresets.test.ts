// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  defaultPropertiesForNodeType,
  presettableProperties,
  presetsForNodeType,
  useNodePresets,
  variationProperties,
} from '../nodePresets'
import { propertyMeta } from '../nodeLibrary'

describe('nodePresets', () => {
  beforeEach(() => {
    localStorage.clear()
    useNodePresets.setState({ presets: [] })
  })

  it('saves only preset-friendly scalar properties', () => {
    const saved = useNodePresets.getState().savePreset('Text', 'Title look', {
      text: 'HELLO',
      x: 0.25,
      y: 0.75,
      font: { name: 'private font data' },
      globalCode: 'nope',
      image: { w: 1 },
    })

    expect(saved?.properties).toEqual(expect.objectContaining({ text: 'HELLO', x: 0.25, y: 0.75 }))
    expect(saved?.properties).not.toHaveProperty('font')
    expect(saved?.properties).not.toHaveProperty('globalCode')
    expect(saved?.properties).not.toHaveProperty('image')
    expect(JSON.parse(localStorage.getItem('design-studio-for-fastled.node-presets.v1') ?? '[]')).toHaveLength(1)
  })

  it('randomizes slider and select values inside their metadata bounds', () => {
    const next = variationProperties('Noise', {
      noiseType: 'fbm',
      speed: 0.5,
      scale: 0.5,
      palette: 'rainbow',
    }, 'randomize')

    const noiseMeta = propertyMeta('Noise', 'noiseType')
    expect(noiseMeta?.control === 'select' ? noiseMeta.options : []).toContain(next.noiseType)
    expect(typeof next.speed).toBe('number')
    expect(Number(next.speed)).toBeGreaterThanOrEqual(0)
    expect(Number(next.speed)).toBeLessThanOrEqual(1)
    expect(Number(next.scale)).toBeGreaterThanOrEqual(0)
    expect(Number(next.scale)).toBeLessThanOrEqual(1)
  })

  it('draws and nudges a log slider along its own travel, in its own units', () => {
    const random = vi.spyOn(Math, 'random').mockReturnValue(0.5)
    try {
      // Halfway along 0.1-120 s is about 3.5 s, where a linear draw gave 60 s.
      expect(variationProperties('ColorTrails', { trailLength: 14.4 }, 'randomize').trailLength).toBe(3.5)
      random.mockReturnValue(1)
      // A mutation moves at most 15 % of the travel, a factor of 1200^0.15
      // (about 2.9) on three decades: from 14.4 s at most 41.7 s, never 120 s.
      expect(variationProperties('ColorTrails', { trailLength: 14.4 }, 'mutate').trailLength).toBe(41.7)
      expect(variationProperties('ColorTrails', { trailLength: 120 }, 'mutate').trailLength).toBe(120)
    } finally {
      random.mockRestore()
    }
  })

  it('keeps code, media, graph identity, and hardware settings out of presets', () => {
    expect(presettableProperties('Code', {
      code: 'leds[0] = CRGB::Red;',
      globalCode: 'int x;',
      brightness: 0.5,
    })).toEqual({ a: 0, b: 0, brightness: 0.5 })
    expect(presettableProperties('Group', { groupId: 'group-1', opacity: 0.5 })).toEqual({ opacity: 0.5 })
    const imageProps = presettableProperties('Image', { image: { w: 1 }, playbackRate: 2, brightness: 0.8 })
    expect(imageProps).toEqual(expect.objectContaining({ brightness: 0.8 }))
    expect(imageProps).not.toHaveProperty('image')
    expect(imageProps).not.toHaveProperty('playbackRate')
    expect(presettableProperties('MatrixOutput', {
      width: 32,
      height: 16,
      dataPin: 18,
      chipset: 'WS2812B',
    })).toEqual({})
  })

  it('lists the shipped Noise presets, named after the types they replace, before the user\'s own', () => {
    useNodePresets.getState().savePreset('Noise', 'A cloud', { noiseType: 'worley', speed: 0.2 })
    const presets = presetsForNodeType('Noise')
    expect(presets.map((preset) => preset.name)).toEqual(['Noise 3D', 'Simplex', 'A cloud'])
    expect(presets[1]).toMatchObject({
      builtIn: true,
      properties: { noiseType: 'fbm', octaves: 4, speed: 1, scale: 0.5, contrast: 1.85 },
    })
    expect(presets[0].properties).toEqual({ noiseType: 'fbm', octaves: 3, speed: 0.45, scale: 0.5, contrast: 1.25 })
    // Each one sets only values its own slider can hold.
    for (const preset of presets.slice(0, 2)) {
      for (const [key, value] of Object.entries(preset.properties)) {
        const meta = propertyMeta('Noise', key)
        if (meta?.control === 'slider') {
          expect(Number(value), key).toBeGreaterThanOrEqual(meta.min)
          expect(Number(value), key).toBeLessThanOrEqual(meta.max)
        } else if (meta?.control === 'select') expect(meta.options, key).toContain(value)
      }
    }
    // Shipped presets are not saved with the user's.
    expect(JSON.parse(localStorage.getItem('design-studio-for-fastled.node-presets.v1') ?? '[]')).toHaveLength(1)
    expect(presetsForNodeType('Plasma')).toEqual([])
  })

  it('exposes library defaults for reset operations', () => {
    expect(defaultPropertiesForNodeType('SolidColor')).toEqual({ r: 255, g: 0, b: 128 })
  })
})
