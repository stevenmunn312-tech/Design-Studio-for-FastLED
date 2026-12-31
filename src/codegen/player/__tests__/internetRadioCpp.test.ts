import { describe, expect, it } from 'vitest'
import { internetRadioFirmware } from '../internetRadioCpp'

describe('Internet Radio stations', () => {
  const cppWith = (stations: { name: string; url: string }[]) => Object.values(internetRadioFirmware({
    stations, card: true, songInfo: false, transport: false, stoppable: false, page: null,
  })).join('\n')

  it('names the built-in table only when there is one', () => {
    // An empty loop over a table that was never declared does not compile.
    expect(cppWith([])).not.toContain('RADIO_BUILTIN')
    expect(cppWith([{ name: 'A', url: 'http://a.example.com/' }])).toMatch(/RADIO_BUILTIN\[\]\[2\][\s\S]*RADIO_BUILTIN\[i\]\[0\]/)
  })
})

describe('Internet Radio station page', () => {
  it('moves the remembered station number when an earlier station is removed', () => {
    const cpp = Object.values(internetRadioFirmware({
      stations: [], card: false, songInfo: false, transport: false, stoppable: false,
      page: { port: 80, mdnsName: null, hostName: 'board', wired: false, accessCode: 'pw' },
    })).join('\n')
    const remove = cpp.slice(cpp.indexOf('static void _radioHandleRemove()'), cpp.indexOf('static void radioPageSetup()'))
    expect(remove).toContain('if (index < _radioSavedIndex) {')
    expect(remove).toContain('_radioSavedIndex--;')
    expect(remove).toContain('prefs.putUShort("last", (uint16_t)_radioSavedIndex)')
  })
})
