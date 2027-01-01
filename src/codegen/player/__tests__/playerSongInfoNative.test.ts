import { expect, describe, it } from 'vitest'
import { hasHostGpp, runHostCpp } from '../../../test-utils/hostCpp'
import { internetRadioFirmware } from '../internetRadioCpp'
import { PLAYER_TEXT_CPP, playerSongInfoCpp, SONG_FIELD_BYTES } from '../playerSongInfoCpp'

const bytes = (text: string) => `"${[...Buffer.from(text)].map((byte) => `\\${byte.toString(8).padStart(3, '0')}`).join('')}"`

/** The part of a title that fits in this many bytes, whole characters only. */
function fits(title: string, room: number): string {
  let text = ''
  for (const character of title) {
    if (Buffer.byteLength(text + character) > room) break
    text += character
  }
  return text
}

/** What the song block keeps of a title, built and run as the sketch has it. */
function kept(titles: string[]): string[] {
  const block = playerSongInfoCpp()
  const field = block.slice(block.indexOf('#define SONG_FIELD_BYTES'), block.indexOf('void audio_bitrate('))
  const file = block.slice(block.indexOf('static void songResetFromFile('), block.indexOf('static float songElapsedSec('))
  return runHostCpp([
    '#include <cstdint>', '#include <cstdio>', '#include <cstring>', '#include <strings.h>', PLAYER_TEXT_CPP, field, file,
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
    expect(kept(titles)).toEqual(titles.flatMap((title) => Array(3).fill(fits(title, SONG_FIELD_BYTES - 1))))
  }, 60_000)

  it('is cut on a whole character on the radio’s own phone page', () => {
    const { functions } = internetRadioFirmware({
      stations: [], card: false, songInfo: false, transport: false, stoppable: false,
      page: { port: 80, mdnsName: null, hostName: 'board', wired: false, accessCode: '' },
    })
    const from = functions.indexOf('void audio_showstreamtitle(')
    const titles = ['ж'.repeat(60), `a${'ж'.repeat(60)}`, '漢'.repeat(40), 'x'.repeat(120), 'Песня', `${'x'.repeat(93)}😀`]
    expect(runHostCpp([
      '#include <cstdint>', '#include <cstdio>', '#include <cstring>', 'static struct { void printf(const char *, const char *) {} } Serial;',
      PLAYER_TEXT_CPP, 'static char _radioTitle[96] = "";', functions.slice(from, functions.indexOf('\n}\n', from) + 3),
      'int main() {',
      ...titles.map((title) => `  audio_showstreamtitle(${bytes(title)}); for (const char *c = _radioTitle; *c; c++) printf("%02x", (unsigned char)*c); printf("\\n");`),
      '}', '',
    ].join('\n')).map((line) => Buffer.from(line.trim(), 'hex').toString('utf8'))).toEqual(titles.map((title) => fits(title, 95)))
  }, 60_000)
})
