import { describe, expect, it } from 'vitest'
import { readAudioFileTags, readId3v1, readId3v2 } from '../id3Tags'

const ascii = (text: string) => [...text].map((ch) => ch.charCodeAt(0))
const syncsafe = (n: number) => [(n >> 21) & 0x7f, (n >> 14) & 0x7f, (n >> 7) & 0x7f, n & 0x7f]
const be32 = (n: number) => [(n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff]

/** A v2.3 or v2.4 tag holding the given text frames, UTF-8 or Latin-1. */
function tag(version: 3 | 4, frames: Record<string, string>, encoding = 3): Uint8Array {
  const body: number[] = []
  for (const [id, text] of Object.entries(frames)) {
    const payload = [encoding, ...new TextEncoder().encode(text)]
    body.push(...ascii(id), ...(version === 4 ? syncsafe(payload.length) : be32(payload.length)), 0, 0, ...payload)
  }
  body.push(0, 0, 0, 0) // padding
  return new Uint8Array([...ascii('ID3'), version, 0, 0, ...syncsafe(body.length), ...body])
}

describe('ID3 tags', () => {
  it('reads title, artist and album from a v2.3 tag', () => {
    expect(readId3v2(tag(3, { TIT2: 'Scintalekt', TPE1: 'DigitalDiamonds', TALB: 'Noir' }))).toEqual({
      title: 'Scintalekt', artist: 'DigitalDiamonds', album: 'Noir',
    })
  })

  it('reads syncsafe frame sizes in a v2.4 tag', () => {
    expect(readId3v2(tag(4, { TPE1: 'Artist Name' })).artist).toBe('Artist Name')
  })

  it('decodes UTF-16 with a byte-order mark', () => {
    const text = [0xff, 0xfe, ...[...'Björk'].flatMap((ch) => [ch.charCodeAt(0), 0])]
    const payload = [1, ...text]
    const body = [...ascii('TPE1'), ...be32(payload.length), 0, 0, ...payload]
    const bytes = new Uint8Array([...ascii('ID3'), 3, 0, 0, ...syncsafe(body.length), ...body])
    expect(readId3v2(bytes).artist).toBe('Björk')
  })

  it.each([
    ['UTF-16 with a big-endian byte-order mark', [1, 0xfe, 0xff, 0, 0x48, 0, 0x69]],
    ['UTF-16BE without a byte-order mark', [2, 0, 0x48, 0, 0x69]],
  ])('decodes %s', (_name, payload) => {
    const body = [...ascii('TIT2'), ...be32(payload.length), 0, 0, ...payload]
    const bytes = new Uint8Array([...ascii('ID3'), 3, 0, 0, ...syncsafe(body.length), ...body])
    expect(readId3v2(bytes).title).toBe('Hi')
  })

  it('reads ID3v1 at the tail', () => {
    const block = new Uint8Array(128)
    block.set(ascii('TAG'), 0)
    block.set(ascii('Old Title'), 3)
    block.set(ascii('Old Artist'), 33)
    expect(readId3v1(block)).toEqual({ title: 'Old Title', artist: 'Old Artist' })
  })

  it('reads nothing from a file without tags', async () => {
    expect(readId3v2(new Uint8Array(64))).toEqual({})
    expect(await readAudioFileTags(new Blob([new Uint8Array(256)]))).toEqual({})
  })

  it('lets v2 win field by field and v1 fill the gaps', async () => {
    const v1 = new Uint8Array(128)
    v1.set(ascii('TAG'), 0)
    v1.set(ascii('V1 Title'), 3)
    v1.set(ascii('V1 Artist'), 33)
    const file = new Blob([tag(3, { TIT2: 'V2 Title' }), new Uint8Array(32), v1])
    expect(await readAudioFileTags(file)).toEqual({ title: 'V2 Title', artist: 'V1 Artist' })
  })
})

const frame = (version: 2 | 3 | 4, id: string, payload: number[], flags = 0) => [
  ...ascii(id),
  ...(version === 2 ? be32(payload.length).slice(1) : [...(version === 4 ? syncsafe(payload.length) : be32(payload.length)), 0, flags]),
  ...payload,
]
const wrap = (version: 2 | 3 | 4, body: number[], flags = 0) =>
  new Uint8Array([...ascii('ID3'), version, 0, flags, ...syncsafe(body.length), ...body])
const text = (value: string) => [3, ...ascii(value)]
/** Stuff a 00 after every FF, as an unsynchronising writer does. */
const unsync = (bytes: number[]) => bytes.flatMap((byte) => (byte === 0xff ? [0xff, 0] : [byte]))
/** UTF-16LE with its mark, which opens FF FE and so is stuffed. */
const utf16 = (value: string) => [1, 0xff, 0xfe, ...[...value].flatMap((ch) => [ch.charCodeAt(0), 0])]

/** A blob that records how many bytes were read out of it. */
function counted(bytes: Uint8Array) {
  const file = new Blob([bytes])
  const read = { bytes: 0 }
  const slice = file.slice.bind(file)
  file.slice = (from?: number, to?: number) => {
    const part = slice(from, to)
    read.bytes += part.size
    return part
  }
  return { file, read }
}

describe('ID3 tag layouts', () => {
  it('finds the text frames behind large cover art without loading it', async () => {
    const art = new Array(900 * 1024).fill(0x55)
    const { file, read } = counted(wrap(3, [
      ...frame(3, 'APIC', art), ...frame(3, 'TIT2', text('Title')), ...frame(3, 'TPE1', text('Artist')),
    ]))
    expect(await readAudioFileTags(file)).toEqual({ title: 'Title', artist: 'Artist' })
    expect(read.bytes).toBeLessThan(1024)
  })

  it('reads three-character v2.2 frames', () => {
    const body = [...frame(2, 'PIC', [1, 2, 3]), ...frame(2, 'TT2', text('Old')), ...frame(2, 'TP1', text('Band'))]
    expect(readId3v2(wrap(2, body))).toEqual({ title: 'Old', artist: 'Band' })
  })

  it('reads plain v2.3 and syncsafe v2.4 frame sizes above 127 bytes', () => {
    for (const version of [3, 4] as const) {
      const body = [...frame(version, 'APIC', new Array(300).fill(7)), ...frame(version, 'TIT2', text('After'))]
      expect(readId3v2(wrap(version, body)).title).toBe('After')
    }
  })

  it.each([2, 3] as const)('reads a v2.%i tag unsynchronised as a whole', async (version) => {
    const id = version === 2 ? ['PIC', 'TT2'] : ['APIC', 'TIT2']
    // Big enough to be stepped over in more than one chunk, and full of FF.
    const art = new Array(70 * 1024).fill(0xff)
    const body = unsync([...frame(version, id[0], art), ...frame(version, id[1], utf16('Sync'))])
    const bytes = wrap(version, body, 0x80)
    expect(readId3v2(bytes).title).toBe('Sync')
    expect((await readAudioFileTags(new Blob([bytes]))).title).toBe('Sync')
  })

  it('reads v2.4 frames unsynchronised one by one', () => {
    for (const [tagFlags, frameFlags] of [[0x80, 0x02], [0, 0x02], [0x80, 0]]) {
      const payload = unsync(utf16('Each'))
      // With a data length indicator ahead of the text.
      const body = [...frame(4, 'TIT2', [...syncsafe(utf16('Each').length), ...payload], frameFlags | 0x01), ...frame(4, 'TPE1', text('Next'))]
      expect(readId3v2(wrap(4, body, tagFlags))).toEqual({ title: 'Each', artist: 'Next' })
    }
  })

  it('steps over a v2.3 or v2.4 extended header', () => {
    const v3 = [...be32(6), 0, 0, 0, 0, 0, 0, ...frame(3, 'TIT2', text('Three'))]
    const v4 = [...syncsafe(6), 1, 0, ...frame(4, 'TIT2', text('Four'))]
    expect(readId3v2(wrap(3, v3, 0x40)).title).toBe('Three')
    expect(readId3v2(wrap(4, v4, 0x40)).title).toBe('Four')
  })

  it('reads a v2.4 tag with a footer', () => {
    const body = frame(4, 'TIT2', text('Foot'))
    const tag = wrap(4, body, 0x10)
    const footer = [...ascii('3DI'), 4, 0, 0x10, ...syncsafe(body.length)]
    expect(readId3v2(new Uint8Array([...tag, ...footer]))).toEqual({ title: 'Foot' })
  })

  it('skips a compressed frame rather than showing its bytes', () => {
    const body = [...frame(3, 'TIT2', [0, 0, 0, 9, 0x78, 0x9c], 0x80), ...frame(3, 'TPE1', text('Plain'))]
    expect(readId3v2(wrap(3, body))).toEqual({ artist: 'Plain' })
  })
})
