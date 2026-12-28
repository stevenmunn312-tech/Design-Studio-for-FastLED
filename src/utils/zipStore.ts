/**
 * A ZIP archive of a few small files, stored without compression.
 *
 * The app has no archive library and needs one only to hand a folder of text
 * files to the browser as a single download. Stored entries need no deflate,
 * and every unzip tool reads them. Names are UTF-8 (general-purpose bit 11).
 * Not for large or many files: sizes and offsets are 32-bit and the entry
 * count is 16-bit, which the callers stay far inside.
 */

const CRC_TABLE = (() => {
  const table = new Uint32Array(256)
  for (let index = 0; index < 256; index++) {
    let value = index
    for (let bit = 0; bit < 8; bit++) value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1
    table[index] = value >>> 0
  }
  return table
})()

export function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff
  for (let index = 0; index < bytes.length; index++) crc = CRC_TABLE[(crc ^ bytes[index]) & 0xff] ^ (crc >>> 8)
  return (crc ^ 0xffffffff) >>> 0
}

/** A path every unzip tool keeps inside the folder it extracts to. */
function isSafeEntryName(name: string): boolean {
  return name.length > 0
    && !name.startsWith('/')
    && !name.includes('\\')
    && !name.includes(':')
    && name.split('/').every((part) => part !== '' && part !== '.' && part !== '..')
}

const STORED = 0
const UTF8_NAMES = 0x0800
const VERSION = 20

/**
 * The archive holding `files`, by path with forward slashes. Text is written
 * as UTF-8. `modified` stamps every entry, in local time as ZIP keeps it.
 */
export function zipStore(files: Record<string, string | Uint8Array>, modified: Date = new Date()): Uint8Array {
  const encoder = new TextEncoder()
  const entries = Object.entries(files).map(([name, content]) => {
    if (!isSafeEntryName(name)) throw new Error(`not an archive entry name: ${name}`)
    const data = typeof content === 'string' ? encoder.encode(content) : content
    return { name: encoder.encode(name), data, crc: crc32(data) }
  })
  // ZIP's clock starts in 1980 and counts seconds in twos.
  const year = Math.max(1980, modified.getFullYear())
  const date = ((year - 1980) << 9) | ((modified.getMonth() + 1) << 5) | modified.getDate()
  const time = (modified.getHours() << 11) | (modified.getMinutes() << 5) | (modified.getSeconds() >> 1)

  const localSize = entries.reduce((sum, entry) => sum + 30 + entry.name.length + entry.data.length, 0)
  const centralSize = entries.reduce((sum, entry) => sum + 46 + entry.name.length, 0)
  const out = new Uint8Array(localSize + centralSize + 22)
  const view = new DataView(out.buffer)
  let at = 0
  const offsets: number[] = []
  for (const entry of entries) {
    offsets.push(at)
    view.setUint32(at, 0x04034b50, true)
    view.setUint16(at + 4, VERSION, true)
    view.setUint16(at + 6, UTF8_NAMES, true)
    view.setUint16(at + 8, STORED, true)
    view.setUint16(at + 10, time, true)
    view.setUint16(at + 12, date, true)
    view.setUint32(at + 14, entry.crc, true)
    view.setUint32(at + 18, entry.data.length, true)
    view.setUint32(at + 22, entry.data.length, true)
    view.setUint16(at + 26, entry.name.length, true)
    view.setUint16(at + 28, 0, true)
    out.set(entry.name, at + 30)
    out.set(entry.data, at + 30 + entry.name.length)
    at += 30 + entry.name.length + entry.data.length
  }
  const centralStart = at
  entries.forEach((entry, index) => {
    view.setUint32(at, 0x02014b50, true)
    view.setUint16(at + 4, VERSION, true)
    view.setUint16(at + 6, VERSION, true)
    view.setUint16(at + 8, UTF8_NAMES, true)
    view.setUint16(at + 10, STORED, true)
    view.setUint16(at + 12, time, true)
    view.setUint16(at + 14, date, true)
    view.setUint32(at + 16, entry.crc, true)
    view.setUint32(at + 20, entry.data.length, true)
    view.setUint32(at + 24, entry.data.length, true)
    view.setUint16(at + 28, entry.name.length, true)
    // Extra field, comment, disk number, internal and external attributes: none.
    view.setUint32(at + 42, offsets[index], true)
    out.set(entry.name, at + 46)
    at += 46 + entry.name.length
  })
  view.setUint32(at, 0x06054b50, true)
  view.setUint16(at + 8, entries.length, true)
  view.setUint16(at + 10, entries.length, true)
  view.setUint32(at + 12, at - centralStart, true)
  view.setUint32(at + 16, centralStart, true)
  return out
}
