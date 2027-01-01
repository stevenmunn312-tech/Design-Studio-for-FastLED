import { describe, expect, it } from 'vitest'
import { hasHostGpp, runHostCpp } from '../../../test-utils/hostCpp'
import { fitOledText } from '../../../state/displays/oledSurface'
import { fitTftText } from '../../../state/displays/tftSurface'
import { DISPLAY_FONT } from '../../../state/displays/displayFont'
import infoSource from '../infoDisplayCpp.ts?raw'
import tftSource from '../tftDisplayCpp.ts?raw'

const bytes = (text: string) => `"${[...new TextEncoder().encode(text)].map((byte) => `\\${byte.toString(8).padStart(3, '0')}`).join('')}"`
const WIDTH = 91

/** What the board's own fit leaves of each name, every byte drawn as one glyph. */
function fitted(source: string, name: string, args: string, names: string[]): string[] {
  const from = source.indexOf(`static void ${name}(char *dst`)
  return runHostCpp([
    '#include <cstdio>', '#include <cstring>',
    `#define OLED_FONT_W ${DISPLAY_FONT.w}`, '#define OLED_SPACING 1', `#define TFT_FONT_W ${DISPLAY_FONT.w}`, '#define TFT_SPACING 1',
    source.slice(from, source.indexOf('\n}\n', from) + 3),
    'int main() { char out[40];',
    ...names.map((text) => `  ${name}(out, sizeof(out), ${bytes(text)}, ${args}); for (const char *c = out; *c; c++) putchar((unsigned char)*c < 128 ? *c : '?'); printf("|\\n");`),
    '}', '',
  ].join('\n')).map((line) => line.replace(/\|$/, ''))
}

describe.skipIf(!hasHostGpp)('a name on a fixed screen', () => {
  const names = ['Plasma', 'Café', 'жук', 'Ночное сияние', 'Очень длинное название узора', '漢'.repeat(20), 'x'.repeat(15), 'x'.repeat(16), '😀 party', '']

  it('is cut by its characters, as the preview cuts it', () => {
    expect(fitted(infoSource.replaceAll('\r\n', '\n'), '_oledFit', String(WIDTH), names)).toEqual(names.map((text) => fitOledText(text, WIDTH)))
    expect(fitted(tftSource.replaceAll('\r\n', '\n'), '_tftFit', `${WIDTH}, 1`, names)).toEqual(names.map((text) => fitTftText(text, WIDTH, 1)))
  }, 60_000)
})
