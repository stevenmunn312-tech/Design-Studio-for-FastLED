import { describe, expect, it } from 'vitest'
import { internetRadioFirmware } from '../internetRadioCpp'

describe('Internet Radio station page', () => {
  it('moves the remembered station number when an earlier station is removed', () => {
    const cpp = Object.values(internetRadioFirmware({
      stations: [], card: false, songInfo: false, transport: false,
      page: { port: 80, mdnsName: null, hostName: 'board', wired: false, accessCode: 'pw' },
    })).join('\n')
    const remove = cpp.slice(cpp.indexOf('static void _radioHandleRemove()'), cpp.indexOf('static void radioPageSetup()'))
    expect(remove).toContain('if (index < _radioSavedIndex) {')
    expect(remove).toContain('_radioSavedIndex--;')
    expect(remove).toContain('prefs.putUShort("last", (uint16_t)_radioSavedIndex)')
  })
})
