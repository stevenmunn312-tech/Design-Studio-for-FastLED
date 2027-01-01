import { expect, describe, it } from 'vitest'
import { hasHostGpp, runHostCpp } from '../../../test-utils/hostCpp'
import { playerSongInfoCpp, SONG_FIELD_BYTES } from '../playerSongInfoCpp'

/** What the song block keeps of a title, built and run as the sketch has it. */
function kept(titles: string[]): string[] {
  const block = playerSongInfoCpp()
  const field = block.slice(block.indexOf('#define SONG_FIELD_BYTES'), block.indexOf('void audio_bitrate('))
  const file = block.slice(block.indexOf('static void songResetFromFile('), block.indexOf('static float songElapsedSec('))
  const bytes = (text: string) => `"${[...Buffer.from(text)].map((byte) => `\\${byte.toString(8).padStart(3, '0')}`).join('')}"`
  return runHostCpp([
    '#include <cstdint>', '#include <cstdio>', '#include <cstring>', '#include <strings.h>', field, file,
    'static void show() { for (const char *c = songTitle; *c; c++) printf("%02x", (unsigned char)*c); printf("\\n"); }',
    'int main() {',
    ...titles.flatMap((title) => [
      `  _songSet(songTitle, ${bytes(title)}); show();`,
      // A source that cut the title to the same size before it got here.
      `  { char staged[SONG_FIELD_BYTES] = {}; const char *from = ${bytes(title)}; for (size_t n = 0; from[n] && n < SONG_FIELD_BYTES - 1; n++) staged[n] = from[n]; _songSet(songTitle, staged); show(); }`,
      `  songResetFromFile(${bytes(title)}); show();`,
    ]),
    '}', '',
  ].join('\n')).map((line) => Buffer.from(line.trim(), 'hex').toString('utf8'))
}

describe.skipIf(!hasHostGpp)('a long song title', () => {
  it('is cut on a whole character', () => {
    const titles = ['ж'.repeat(40), `a${'ж'.repeat(31)}`, `${'漢'.repeat(20)}ab😀`, '漢'.repeat(30), 'x'.repeat(70), 'Песня', 'ж'.repeat(31)]
    const fits = (title: string) => {
      let text = ''
      for (const character of title) {
        if (Buffer.byteLength(text + character) > SONG_FIELD_BYTES - 1) break
        text += character
      }
      return text
    }
    expect(kept(titles)).toEqual(titles.flatMap((title) => [fits(title), fits(title), fits(title)]))
  }, 60_000)
})
