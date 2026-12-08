import { describe, expect, it } from 'vitest'
import { playerRoleParams, showParamSlots, songShowParamSlots } from '../showParams'

/*
 * The upload and the preview's entry-reset answer build each collected
 * pattern with these inputs, so a SET_PARAM slot and an input name mean the
 * same in both.
 */
describe('show param slots', () => {
  it('keeps each show\'s own positions, and puts a name another show holds the slot for after them', () => {
    expect(showParamSlots([{ params: ['gain', 'tilt'] }, { params: ['hue', 'gain'] }, {}]))
      .toEqual(['gain', 'tilt', 'hue'])
  })

  it('gives the roles first when Use group inputs is on, then each valid show input once', () => {
    expect(playerRoleParams(true, ['gain', 'speed', 'bad-name', 'gain'])).toEqual(['reactivity', 'speed', 'palette', 'gain'])
    expect(playerRoleParams(false, ['gain', '9lives'])).toEqual(['gain'])
  })

  it('reads only analysed songs, and answers the same array while the entries stand', () => {
    const entries = [
      { status: 'done', show: { params: ['gain'] } },
      { status: 'analyzing', show: { params: ['tilt'] } },
      { status: 'done', show: null },
    ]
    const slots = songShowParamSlots(entries)
    expect(slots).toEqual(['gain'])
    expect(songShowParamSlots(entries)).toBe(slots)
  })
})
