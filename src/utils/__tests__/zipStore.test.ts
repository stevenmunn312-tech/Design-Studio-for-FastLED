import { describe, expect, it } from 'vitest'
import { crc32, zipStore } from '../zipStore'

const encode = (text: string) => new TextEncoder().encode(text)
const decode = (bytes: Uint8Array) => new TextDecoder().decode(bytes)

interface Entry {
  name: string
  data: Uint8Array
  date: number
  time: number
}

/**
 * Reads a stored archive back the way an unzip tool does: from the end
 * record, through the central directory, to each local header. Every field a
 * reader relies on is checked on the way.
 */
function readStored(archive: Uint8Array): Entry[] {
  const view = new DataView(archive.buffer, archive.byteOffset, archive.byteLength)
  const end = archive.length - 22
  expect(view.getUint32(end, true)).toBe(0x06054b50)
  const count = view.getUint16(end + 10, true)
  expect(view.getUint16(end + 8, true)).toBe(count)
  const centralSize = view.getUint32(end + 12, true)
  const centralStart = view.getUint32(end + 16, true)
  expect(centralStart + centralSize).toBe(end)

  const entries: Entry[] = []
  let at = centralStart
  for (let index = 0; index < count; index++) {
    expect(view.getUint32(at, true)).toBe(0x02014b50)
    expect(view.getUint16(at + 8, true)).toBe(0x0800)
    expect(view.getUint16(at + 10, true)).toBe(0)
    const time = view.getUint16(at + 12, true)
    const date = view.getUint16(at + 14, true)
    const crc = view.getUint32(at + 16, true)
    const size = view.getUint32(at + 20, true)
    expect(view.getUint32(at + 24, true)).toBe(size)
    const nameLength = view.getUint16(at + 28, true)
    expect(view.getUint16(at + 30, true)).toBe(0)
    expect(view.getUint16(at + 32, true)).toBe(0)
    const local = view.getUint32(at + 42, true)
    const name = archive.subarray(at + 46, at + 46 + nameLength)

    expect(view.getUint32(local, true)).toBe(0x04034b50)
    expect(view.getUint16(local + 6, true)).toBe(0x0800)
    expect(view.getUint16(local + 8, true)).toBe(0)
    expect(view.getUint16(local + 10, true)).toBe(time)
    expect(view.getUint16(local + 12, true)).toBe(date)
    expect(view.getUint32(local + 14, true)).toBe(crc)
    expect(view.getUint32(local + 18, true)).toBe(size)
    expect(view.getUint32(local + 22, true)).toBe(size)
    expect(view.getUint16(local + 26, true)).toBe(nameLength)
    expect(view.getUint16(local + 28, true)).toBe(0)
    expect(archive.subarray(local + 30, local + 30 + nameLength)).toEqual(name)
    const data = archive.subarray(local + 30 + nameLength, local + 30 + nameLength + size)
    expect(crc32(data)).toBe(crc)

    entries.push({ name: decode(name), data, date, time })
    at += 46 + nameLength
  }
  expect(at).toBe(end)
  return entries
}

describe('crc32', () => {
  it('gives the standard check value', () => {
    expect(crc32(encode('123456789'))).toBe(0xcbf43926)
  })

  it('is zero for no bytes', () => {
    expect(crc32(new Uint8Array())).toBe(0)
  })
})

describe('zipStore', () => {
  it('stores each file under its path, in the order given', () => {
    const files = {
      'project/platformio.ini': '[env:uno]\nboard = uno\n',
      'project/src/main.ino': 'void setup() {}\nvoid loop() {}\n',
      'project/.gitignore': '.pio/\n',
    }
    const entries = readStored(zipStore(files))
    expect(entries.map((entry) => entry.name)).toEqual(Object.keys(files))
    expect(entries.map((entry) => decode(entry.data))).toEqual(Object.values(files))
  })

  it('writes names and text as UTF-8', () => {
    const [entry] = readStored(zipStore({ 'désign/schéma.h': '// 5 µs → 20 µs\n' }))
    expect(entry.name).toBe('désign/schéma.h')
    expect(decode(entry.data)).toBe('// 5 µs → 20 µs\n')
  })

  it('keeps bytes as they are and allows an empty file', () => {
    const bytes = Uint8Array.from([0, 255, 13, 10, 80, 75, 3, 4])
    const entries = readStored(zipStore({ 'image.bin': bytes, empty: '' }))
    expect(entries[0].data).toEqual(bytes)
    expect(entries[1].data.length).toBe(0)
  })

  it('is exactly the headers, the names twice and the data', () => {
    const files = { 'a/b.txt': 'hello', c: '' }
    const names = 'a/b.txt'.length + 'c'.length
    expect(zipStore(files).length).toBe(2 * 30 + 2 * 46 + 2 * names + 'hello'.length + 22)
  })

  it('stamps every entry with the local time given', () => {
    const entries = readStored(zipStore({ a: '1', b: '2' }, new Date(2026, 11, 28, 22, 30, 15)))
    for (const entry of entries) {
      expect(entry.date).toBe(((2026 - 1980) << 9) | (12 << 5) | 28)
      expect(entry.time).toBe((22 << 11) | (30 << 5) | 7)
    }
  })

  it('writes an archive with no files', () => {
    const archive = zipStore({})
    expect(archive.length).toBe(22)
    expect(readStored(archive)).toEqual([])
  })

  it.each([
    '', '/absolute.txt', '../outside.txt', 'folder/../outside.txt', 'folder\\file.txt',
    'C:/file.txt', 'folder//file.txt', 'folder/./file.txt', 'folder/',
  ])('refuses the entry name %j', (name) => {
    expect(() => zipStore({ [name]: 'x' })).toThrow('not an archive entry name')
  })
})
