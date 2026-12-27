/*
 * The title, artist and album an audio file carries, read in the browser.
 *
 * The SD player reads the same ID3 frames on the device (`audio_id3data` in
 * codegen/player/playerSongInfoCpp.ts), so a track played from the preview's local
 * playlist reports what the panel will say rather than a filename and a blank
 * artist row. Tags are read, never guessed: a file without them keeps its
 * filename as the title and leaves the artist blank, exactly as on the device.
 *
 * ID3v2.2/2.3/2.4 text frames at the head of the file, then ID3v1 at the tail.
 * Nothing else a file might carry (Vorbis comments, MP4 atoms) is read — the
 * decoder on the board plays MP3 and reads ID3, and preview mirrors that.
 */

export interface AudioTags {
  title?: string
  artist?: string
  album?: string
}

/** v2.3/2.4 frame ids, then the three-character v2.2 ones. */
const FRAMES: Readonly<Record<string, keyof AudioTags>> = {
  TIT2: 'title', TPE1: 'artist', TALB: 'album',
  TT2: 'title', TP1: 'artist', TAL: 'album',
}

const syncsafe = (b: Uint8Array, at: number) =>
  ((b[at] & 0x7f) << 21) | ((b[at + 1] & 0x7f) << 14) | ((b[at + 2] & 0x7f) << 7) | (b[at + 3] & 0x7f)
const plain32 = (b: Uint8Array, at: number) =>
  ((b[at] << 24) | (b[at + 1] << 16) | (b[at + 2] << 8) | b[at + 3]) >>> 0

/** One text frame's payload: an encoding byte, then the text. */
function decodeText(payload: Uint8Array): string {
  if (payload.length === 0) return ''
  const encoding = payload[0]
  const body = payload.subarray(1)
  // Encoding 1 states its byte order in a BOM, which the decoder for that order
  // then strips; without one it reads as little-endian.
  const bigEndianBom = body[0] === 0xfe && body[1] === 0xff
  const label = encoding === 1 ? (bigEndianBom ? 'utf-16be' : 'utf-16le') : encoding === 2 ? 'utf-16be' : encoding === 3 ? 'utf-8' : 'latin1'
  // A v2.4 frame may hold several values split by NUL; the first is the one a
  // single-line panel row can show.
  return new TextDecoder(label).decode(body).split('\u0000')[0].trim()
}

/** A span of the file the tag walk asks for: offset, then length. */
type Request = readonly [number, number]
type Walk<T> = Generator<Request, T, Uint8Array>

/** Text frames longer than this are not a panel row's worth; they are skipped. */
const MAX_TEXT_BYTES = 64 * 1024
/** How much of a skipped span is read at once when it has to be read at all. */
const CHUNK_BYTES = 64 * 1024

/** Undo unsynchronisation: the 00 stuffed after every FF comes back out. */
function resync(bytes: Uint8Array, state = { ff: false }): Uint8Array {
  const out = new Uint8Array(bytes.length)
  let length = 0
  for (const byte of bytes) {
    const stuffed = state.ff && byte === 0
    state.ff = byte === 0xff
    if (!stuffed) out[length++] = byte
  }
  return out.subarray(0, length)
}

/**
 * The text frames of an ID3v2 tag, read frame by frame: each header says how
 * long its frame is, so cover art ahead of the text is stepped over unread.
 * An unsynchronised v2.2/2.3 tag counts its frame sizes before the stuffing,
 * so there the skipped bytes are read in chunks and dropped.
 */
function* walkId3v2(fileSize: number): Walk<AudioTags> {
  const tags: AudioTags = {}
  if (fileSize < 10) return tags
  const head = yield [0, 10]
  if (head.length < 10 || head[0] !== 0x49 || head[1] !== 0x44 || head[2] !== 0x33) return tags
  const version = head[3]
  const flags = head[5]
  if (version < 2 || version > 4) return tags
  // In v2.2 this bit means a compression no one ever defined.
  if (version === 2 && flags & 0x40) return tags
  const end = Math.min(fileSize, 10 + syncsafe(head, 6))
  const unsyncAll = (flags & 0x80) !== 0
  const unsyncStream = unsyncAll && version < 4
  const stuffing = { ff: false }
  let at = 10

  /** The next `length` bytes of the tag, fewer at its end. */
  function* take(length: number): Walk<Uint8Array> {
    if (!unsyncStream) {
      const count = Math.min(length, end - at)
      const bytes = count > 0 ? yield [at, count] : new Uint8Array(0)
      at += count
      return bytes
    }
    const out = new Uint8Array(length)
    let filled = 0
    while (filled < length && at < end) {
      const raw = yield [at, Math.min(length - filled, CHUNK_BYTES, end - at)]
      if (raw.length === 0) break
      at += raw.length
      const clean = resync(raw, stuffing)
      out.set(clean, filled)
      filled += clean.length
    }
    return out.subarray(0, filled)
  }
  function* skip(length: number): Walk<void> {
    if (!unsyncStream) { at += length; return }
    for (let left = length; left > 0 && at < end; left -= CHUNK_BYTES) yield* take(Math.min(left, CHUNK_BYTES))
  }

  if (flags & 0x40) {
    const size = yield* take(4)
    if (size.length < 4) return tags
    // v2.4 counts the size field in the size; v2.3 does not.
    yield* skip(version === 4 ? Math.max(0, syncsafe(size, 0) - 4) : plain32(size, 0))
  }
  const short = version === 2
  const header = short ? 6 : 10
  while (at + header <= end) {
    const frame = yield* take(header)
    if (frame.length < header) break
    const id = String.fromCharCode(...frame.subarray(0, short ? 3 : 4))
    if (!/^[A-Z0-9]+$/.test(id)) break // padding
    const size = short
      ? (frame[3] << 16) | (frame[4] << 8) | frame[5]
      : version === 4 ? syncsafe(frame, 4) : plain32(frame, 4)
    if (size > end - at) break
    const field = FRAMES[id]
    const format = short ? 0 : frame[9]
    const packed = format & (version === 4 ? 0x0c : 0xc0) // compressed or encrypted
    if (!field || tags[field] || packed || size === 0 || size > MAX_TEXT_BYTES) {
      yield* skip(size)
      continue
    }
    let payload = yield* take(size)
    if (version === 4 && (unsyncAll || format & 0x02)) payload = resync(payload)
    // A group byte, then v2.4's four-byte data length, sit ahead of the text.
    const extra = version === 4
      ? (format & 0x40 ? 1 : 0) + (format & 0x01 ? 4 : 0)
      : format & 0x20 ? 1 : 0
    const text = decodeText(payload.subarray(extra))
    if (text) tags[field] = text
    if (tags.title && tags.artist && tags.album) break
  }
  return tags
}

/** ID3v2 at the head of `bytes`, or nothing. */
export function readId3v2(bytes: Uint8Array): AudioTags {
  const walk = walkId3v2(bytes.length)
  let step = walk.next()
  while (!step.done) step = walk.next(bytes.subarray(step.value[0], step.value[0] + step.value[1]))
  return step.value
}

/** The same walk over a file, reading only the spans it asks for. */
async function readId3v2File(file: Blob): Promise<AudioTags> {
  const walk = walkId3v2(file.size)
  let step = walk.next()
  while (!step.done) {
    const [from, length] = step.value
    step = walk.next(new Uint8Array(await file.slice(from, from + length).arrayBuffer()))
  }
  return step.value
}

/** ID3v1 in the last 128 bytes, or nothing. */
export function readId3v1(tail: Uint8Array): AudioTags {
  if (tail.length < 128) return {}
  const block = tail.subarray(tail.length - 128)
  if (block[0] !== 0x54 || block[1] !== 0x41 || block[2] !== 0x47) return {}
  const field = (from: number, to: number) =>
    new TextDecoder('latin1').decode(block.subarray(from, to)).split('\u0000')[0].trim() || undefined
  const tags: AudioTags = {}
  const title = field(3, 33), artist = field(33, 63), album = field(63, 93)
  if (title) tags.title = title
  if (artist) tags.artist = artist
  if (album) tags.album = album
  return tags
}

/** Read a file's tags; v2 wins field by field, v1 fills what it lacks. */
export async function readAudioFileTags(file: Blob): Promise<AudioTags> {
  try {
    const v2 = await readId3v2File(file)
    if (v2.title && v2.artist && v2.album) return v2
    const tail = new Uint8Array(await file.slice(Math.max(0, file.size - 128)).arrayBuffer())
    return { ...readId3v1(tail), ...v2 }
  } catch {
    return {}
  }
}
