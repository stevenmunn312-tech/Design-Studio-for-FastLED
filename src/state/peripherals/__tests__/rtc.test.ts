import { describe, it, expect, afterEach } from 'vitest'
import { readRtcSnapshot, rtcPreviewSnapshot, rtcSetCommandValue, setRtcClockSource } from '../rtc'
import { isPropertyEnabled } from '../../nodeLibrary'

afterEach(() => {
  setRtcClockSource()   // hand the real wall clock back to everything else
})

describe('setRtcClockSource', () => {
  // Local components on purpose: readRtcSnapshot reports local-time fields, so
  // a UTC instant would read differently depending on the runner's timezone.
  const PINNED = () => new Date(2026, 0, 2, 10, 4, 5)

  it('pins the fallback clock so repeated reads agree', () => {
    setRtcClockSource(PINNED)

    const first = readRtcSnapshot()
    expect(first).toMatchObject({
      year: 2026, month: 1, day: 2, hour: 10, minute: 4, second: 5,
      weekday: 5, weekend: false, valid: true,
    })
    // The whole point: a second read at a later real instant is identical.
    expect(readRtcSnapshot()).toEqual(first)
  })

  it('reaches rtcPreviewSnapshot, which is what the clock nodes render', () => {
    setRtcClockSource(PINNED)
    const a = rtcPreviewSnapshot({ timeSource: 'Compile Time' })
    const b = rtcPreviewSnapshot({ timeSource: 'Compile Time' })
    expect(b).toEqual(a)
    expect(a).toMatchObject({ hour: 10, minute: 4, second: 5, synced: false, stale: true })
  })

  it('still lets an explicit now win over the pinned source', () => {
    setRtcClockSource(PINNED)
    expect(readRtcSnapshot(new Date(2030, 5, 6, 7, 8, 9))).toMatchObject({
      year: 2030, month: 6, day: 6, hour: 7, minute: 8, second: 9,
    })
  })

  it('simulates a healthy DS3231 holding UTC, shown in the Clock zone', () => {
    const now = new Date(Date.UTC(2027, 3, 5, 6, 7, 8))
    expect(rtcPreviewSnapshot({ timeSource: 'DS3231' }, 0, now)).toMatchObject({
      year: 2027, month: 4, day: 5, hour: 6, minute: 7, second: 8,
      valid: true, synced: true, stale: false,
    })
    // London is on summer time in April, so the module's UTC reads an hour on.
    expect(rtcPreviewSnapshot({ timeSource: 'DS3231', timeZone: 'Europe/London' }, 0, now)).toMatchObject({
      hour: 7, minute: 7, second: 8,
    })
    // And back on GMT in January.
    const winter = new Date(Date.UTC(2027, 0, 5, 6, 7, 8))
    expect(rtcPreviewSnapshot({ timeSource: 'DS3231', timeZone: 'Europe/London' }, 0, winter).hour).toBe(6)
  })

  it('restores the real clock when called with no argument', () => {
    setRtcClockSource(() => new Date(2026, 0, 2, 10, 4, 5))
    expect(readRtcSnapshot().year).toBe(2026)

    setRtcClockSource()
    const now = new Date()
    expect(readRtcSnapshot().year).toBe(now.getFullYear())
  })
})

describe('rtcSetCommandValue', () => {
  it('writes the instant in UTC, whatever the computer zone', () => {
    // A module holds UTC; the Clock adds its zone when it reads it.
    expect(rtcSetCommandValue(new Date(Date.UTC(2027, 6, 4, 23, 5, 9)))).toBe('2027-07-04 23:05:09')
  })

  it('offers the time zone for NTP and the clock module, the NTP server for NTP only', () => {
    const shown = (timeSource: string, key: string) => isPropertyEnabled('RTCInput', key, { timeSource })
    expect(shown('DS3231', 'timeZone')).toBe(true)
    expect(shown('NTP', 'timeZone')).toBe(true)
    expect(shown('Compile Time', 'timeZone')).toBe(false)
    expect(shown('DS3231', 'ntpServer')).toBe(false)
  })
})
