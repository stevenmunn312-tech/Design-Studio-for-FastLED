import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { webRemoteFirmware } from '../webRemoteCpp'
import { WEB_REMOTE_CONTROL_TYPES, normalizeWebRemoteControls } from '../../../state/peripherals/webRemote'
import { webRemotePageHtml } from '../../../state/peripherals/webRemotePage'

/*
 * The page and sketch a remote without a phone design or a Dial produces,
 * pinned to the bytes version 1.2 served. The hashes were written from the
 * source before the phone page work began: never regenerate them.
 */

const TITLE = 'Shelf "lights"'

function hashes(list: unknown[]): { page: string; sketch: string } {
  const sha = (text: string) => createHash('sha256').update(text).digest('hex')
  const controls = normalizeWebRemoteControls(list)
  return {
    page: sha(webRemotePageHtml(TITLE, controls)),
    sketch: sha(JSON.stringify(webRemoteFirmware('r', { title: TITLE, controls }, 'x'))),
  }
}

// The seven types version 1.2 had, spelled out so a new type does not join them.
const TYPES_1_2: (typeof WEB_REMOTE_CONTROL_TYPES)[number][] = [
  'Button', 'Toggle', 'Slider', 'Step Control', 'Choice Strip', 'Colour Picker', 'Text Entry',
]

describe('a Web Remote without a design or a Dial', () => {
  it('serves the same page and sketch as version 1.2', () => {
    const empty = hashes([])
    const each = hashes(TYPES_1_2.map((type, index) => ({ id: `c${index}`, type, label: `${type} ${index}` })))
    const sliders = hashes(Array.from({ length: 16 }, (_, index) => ({
      id: `s${index}`,
      type: 'Slider',
      label: `S${index}`,
      properties: index === 0 ? { min: 1, max: 100, step: 1, initial: 10, scale: 'log' } : {},
    })))

    expect(empty.page).toMatchInlineSnapshot(`"eb8e04b17d64f9e5fd0250ab42e89521e38222ced9ab29f975576bb484eba546"`)
    expect(empty.sketch).toMatchInlineSnapshot(`"50cf83b72bea15cb948715a17b07e693cb7c073fa83296746d775c662155e470"`)
    expect(each.page).toMatchInlineSnapshot(`"9f5b6bcd69f4ab1d000e752f9baff3e14e689be5f6eb0585d72e300decc2bd1c"`)
    expect(each.sketch).toMatchInlineSnapshot(`"50ab1da0a1cf9b2bee6afbd0997a1fb54f04c43300a77d2cc33b0e63db451a83"`)
    expect(sliders.page).toMatchInlineSnapshot(`"892850b8dbde5282bad5d379fe5192412ac27cd1d07ba388ebf2ac20c6a71bc3"`)
    expect(sliders.sketch).toMatchInlineSnapshot(`"a9dc4dd2c8c52e450dd6ab06bfc3e2aefbe25ac6ed351063724da53fecce6574"`)
  })
})
