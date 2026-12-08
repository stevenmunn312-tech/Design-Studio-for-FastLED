import { describe, expect, it } from 'vitest'
import { rtcInputLoopCpp } from '../rtcInputCpp'
import { RTC_NTP_STALE_MS, networkSketchCpp, sntpSyncTrackerCpp } from '../networkCpp'
import { ETH_RETRY_MAX_MS, ethernetBootstrapCpp, onboardEthernetBootstrapCpp } from '../ethernetCpp'
import { compileCppSnippet } from '../../../test-utils/cppSnippet'

/*
 * What the network tells a clock, and how a wired link starts. NTP's Synced
 * follows SNTP's own report, so a router that reboots leaves it alone; a
 * W5500 that did not answer at boot is tried again rather than given up on.
 */

const v = (port: string) => `n_rtc_${port}`

describe('NTP Synced follows the sync, not the Wi-Fi link', () => {
  it('reads SNTP on the ESP cores and holds Synced until the time goes stale', () => {
    const cpp = rtcInputLoopCpp('rtc', { timeSource: 'NTP' }, v).join('\n')
    expect(cpp).toContain('n_rtc_synced = _netSntpSynced();')
    expect(cpp).not.toContain('n_rtc_synced = _netConnected();')
    const tracker = sntpSyncTrackerCpp().join('\n')
    expect(tracker).toContain('if (sntp_get_sync_status() == SNTP_SYNC_STATUS_COMPLETED) { _netSntpAtMs = millis(); _netSntpEver = true; }')
    expect(tracker).toContain('settimeofday_cb([](bool fromSntp) { if (fromSntp) { _netSntpAtMs = millis(); _netSntpEver = true; } });')
    expect(tracker).toContain(`return _netSntpEver && (uint32_t)(millis() - _netSntpAtMs) < ${RTC_NTP_STALE_MS}u;`)
  })

  it('brings the tracker and its headers only with an NTP Clock in the graph', () => {
    const clock = (timeSource: string) => ({
      id: 'rtc', type: 'studioNode', position: { x: 0, y: 0 },
      data: { nodeType: 'RTCInput', label: 'Clock', category: 'input', properties: { timeSource }, inputs: [], outputs: [] },
    }) as never
    const ntp = networkSketchCpp([clock('NTP')])
    expect(ntp.include).toContain('#include <esp_sntp.h>')
    expect(ntp.include).toContain('#include <coredecls.h>')
    expect(ntp.bootstrap).toContain('bool _netSntpSynced() {')
    const none = networkSketchCpp([clock('DS3231')])
    expect(none.include).not.toMatch(/esp_sntp|coredecls/)
    expect(none.bootstrap).not.toContain('_netSntp')
  })

  it('keeps the UNO R4 clock synced from its last answer, not from the link', () => {
    const cpp = rtcInputLoopCpp('rtc', { timeSource: 'NTP' }, v).join('\n')
    const r4 = cpp.slice(cpp.indexOf('#elif FLS_NET_SUPPORTED'))
    expect(r4).toContain(`n_rtc_synced = (uint32_t)(millis() - _rtcNtpAtMs_rtc) < ${RTC_NTP_STALE_MS}u;`)
    expect(r4).not.toMatch(/n_rtc_synced = [^;]*_netConnected\(\)/)
  })
})

describe('a wired link that did not start is tried again', () => {
  const w5500 = {
    label: 'W5500', sckPin: 12, mosiPin: 11, misoPin: 13, csPin: 10, intPin: 14, resetPin: 21,
    hostname: '"board"', staticConfig: null,
  }

  it('backs off from five seconds to a minute and starts SPI once', () => {
    const cpp = ethernetBootstrapCpp(w5500).join('\n')
    expect(cpp).toContain('  if (_netInit || !_ethRetryDue()) return;')
    expect(cpp).toContain('  if (!ETH.begin(ETH_PHY_W5500, 1, 10, 14, 21, _ethSpi)) { _ethRetryLater(); return; }')
    expect(cpp.indexOf('  _netInit = true;')).toBeGreaterThan(cpp.indexOf('ETH.begin('))
    expect(cpp).toContain('    _ethSpiBegun = true;')

    // The backoff, pass by pass.
    const helpers = cpp.split('\n')
    const body = (name: string) => {
      const start = helpers.findIndex((line) => line.startsWith(`static ${name}`))
      return helpers.slice(start + 1, helpers.indexOf('}', start))
    }
    const step = compileCppSnippet([
      'static uint32_t _ethRetryAtMs = 0, _ethRetryMs = 0;',
      `bool due = ${body('bool _ethRetryDue() {').join(' ').replace('return ', '').replace(/;\s*$/, '')};`,
      `if (due && fail) { ${body('void _ethRetryLater() {').join(' ')} }`,
    ], ['fail'], ['due', '_ethRetryMs'])
    expect(step(1000, { fail: true })).toEqual({ due: true, _ethRetryMs: 5000 })
    expect(step(5999, { fail: true }).due).toBe(false)
    expect(step(6000, { fail: true })).toEqual({ due: true, _ethRetryMs: 10000 })
    expect(step(16000, { fail: true })._ethRetryMs).toBe(20000)
    expect(step(36000, { fail: true })._ethRetryMs).toBe(40000)
    expect(step(76000, { fail: true })._ethRetryMs).toBe(ETH_RETRY_MAX_MS)
    expect(step(136000, { fail: true })._ethRetryMs).toBe(ETH_RETRY_MAX_MS)
  })

  it('retries the board PHY the same way', () => {
    const cpp = onboardEthernetBootstrapCpp({
      boardLabel: 'Olimex', hostname: '"board"', staticConfig: null,
      ethernet: { phy: 'ETH_PHY_LAN8720', phyAddress: 0, mdcPin: 23, mdioPin: 18, powerPin: 12, clockMode: 'ETH_CLOCK_GPIO17_OUT' },
    } as never).join('\n')
    expect(cpp).toContain('  if (_netInit || !_ethRetryDue()) return;')
    expect(cpp).toContain('{ _ethRetryLater(); return; }')
  })
})
