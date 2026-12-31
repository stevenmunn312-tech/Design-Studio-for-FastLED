// @vitest-environment jsdom
import { beforeAll, describe, expect, it } from 'vitest'
import { WIRELESS_TEST_PASSWORD, wirelessUpdateSketches } from '../../../test-utils/wirelessUpdateSketches'
import { WIRELESS_UPDATE_MARKER } from '../wirelessUpdateCpp'

describe('wireless update listener', () => {
  let on: Record<string, string>
  let off: Record<string, string>
  beforeAll(() => {
    on = wirelessUpdateSketches(true)
    off = wirelessUpdateSketches(false)
  }, 60_000)

  const count = (code: string, text: string) => code.split(text).length - 1
  const body = (code: string, from: string) => code.slice(code.indexOf(from), code.indexOf('\n}', code.indexOf(from)))

  it('reaches every generator once, on one shared connection', () => {
    for (const [name, code] of Object.entries(on)) {
      expect(count(code, WIRELESS_UPDATE_MARKER), name).toBe(1)
      expect(count(code, 'void _netEnsureConnected() {'), name).toBe(1)
      expect(count(code, 'void _otaService() {'), name).toBe(1)
      // Declared before the listener that calls it, and the listener before setup().
      expect(code.indexOf('void _netEnsureConnected() {'), name).toBeLessThan(code.indexOf('void _otaService() {'))
      expect(code.indexOf('void _otaService() {'), name).toBeLessThan(code.indexOf('void setup() {'))
      const loop = code.slice(code.indexOf('void loop() {'))
      expect(count(loop, '_otaService();'), name).toBe(1)
    }
  })

  it('leaves no trace while the switch is off', () => {
    for (const [name, code] of Object.entries(off)) {
      expect(code, name).not.toMatch(/_ota|FLS_WIRELESS_UPDATE|Update\.h|_radioStop|_audioStop/)
    }
    for (const name of ['normal', 'normal-hub75', 'show', 'music-sd', 'music-bluetooth']) {
      expect(off[name], name).not.toContain('_netEnsureConnected')
    }
  })

  it('runs in the card player only once a card transfer over USB is finished', () => {
    const loop = on['music-sd'].slice(on['music-sd'].indexOf('void loop() {'))
    expect(loop.indexOf('if (provTransferring) return;')).toBeLessThan(loop.indexOf('_otaService();'))
  })

  it('checks the login before it stops anything or touches flash', () => {
    const receive = body(on.normal, 'static void _otaReceive() {')
    const login = receive.indexOf('_otaSigned(')
    expect(login).toBeGreaterThan(0)
    expect(login).toBeLessThan(receive.indexOf('FastLED.clear(true);'))
    expect(receive.indexOf('FastLED.clear(true);')).toBeLessThan(receive.indexOf('Update.begin('))
    // The signed address carries the size and hash, and only Digest signs one.
    expect(receive).toContain('_otaSigned("/fls-update?size=" + String(size) + "&md5=" + md5)')
    const signed = body(on.normal, 'static bool _otaSigned(')
    expect(signed).toContain('login.startsWith("Digest ")')
    expect(signed).toContain('login.startsWith(address + "\\"", at + 5)')
  })

  it('stops what each sketch is running', () => {
    expect(body(on['normal-hub75'], 'static void _otaReceive() {')).toContain('dma_display->clearScreen();')
    expect(body(on['normal-hub75'], 'static void _otaReceive() {')).not.toContain('FastLED.clear')
    expect(body(on['music-sd'], 'static void _otaReceive() {')).toContain('audio.stopSong();')
    expect(body(on['music-bluetooth'], 'static void _otaReceive() {')).toContain('_a2dp.end();')
    // A slideshow listens in a task of its own, which closes the microphone and ends.
    const listening = body(on['show-listening'], 'static void _otaReceive() {')
    expect(listening.indexOf('_audioStop = true;')).toBeGreaterThan(0)
    expect(listening.indexOf('_audioStop = true;')).toBeLessThan(listening.indexOf('Update.begin('))
    expect(on['show-listening']).toContain('if (_audioStop) { _audioInput->stop(); _audioStop = false; vTaskDelete(nullptr); }')
    expect(on.show).not.toContain('_audioStop')
    // The radio's own task drives the library, so the task ends itself.
    expect(body(on['music-radio'], 'static void _otaReceive() {')).toContain('_radioStop = true;')
    expect(on['music-radio']).toContain('if (_radioStop) { audio.stopSong(); _radioStop = false; vTaskDelete(nullptr); }')
  })

  it('announces the board only when no other page does', () => {
    for (const [name, code] of Object.entries(on)) expect(count(code, 'MDNS.begin('), name).toBe(1)
  })

  it('emits no listener for a password that cannot guard it', () => {
    for (const password of ['', 'short', 'has a space in it']) {
      const sketches = wirelessUpdateSketches(true, password)
      expect(sketches.normal).not.toContain('_ota')
      // Nor the stop flag only the listener sets.
      expect(sketches['show-listening']).not.toContain('if (_audioStop)')
      expect(sketches['show-listening']).toContain('static void _audioAnalysisLoop(void *) {\n  uint8_t')
    }
    expect(on.normal).toContain(`"${WIRELESS_TEST_PASSWORD}"`)
  })
})
