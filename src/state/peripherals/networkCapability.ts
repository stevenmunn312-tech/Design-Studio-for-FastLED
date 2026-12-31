/**
 * What a board target can do on the network, by FQBN.
 *
 * Two questions, answered separately because they differ on one board. The
 * Arduino UNO R4 WiFi has a radio and its `WiFiS3` core library offers
 * `WiFiUDP`, which is all Art-Net, sACN, DDP, the network Frame Stream and
 * the SNTP exchange need. It has no `WebServer`/`ESP8266WebServer`, so the Web
 * Remote's page stays on the ESP cores. See docs/design/networking.md#dmx--art-net-input
 * and docs/design/rtc-clock-and-schedule.md.
 */

import { targetFamilyFromFqbn } from '../../build/buildProfile'

/** An ESP32 target with a radio: every chip except the H2 and P4. */
function espWithRadio(fqbn: string): boolean {
  if (fqbn.startsWith('esp8266:')) return true
  if (!fqbn.startsWith('esp32:')) return false
  // By chip family: many H2 and P4 boards have ids that do not start with the chip.
  const family = targetFamilyFromFqbn(fqbn)
  return family !== 'esp32-h2' && family !== 'esp32-p4'
}

export const UNO_R4_WIFI_FQBN = 'arduino:renesas_uno:unor4wifi'

/**
 * Whether a board target has a Wi-Fi radio the generated sketch can join:
 * every ESP8266, every ESP32 except the H2 and P4, and the UNO R4 WiFi.
 */
export function fqbnHasWifi(fqbn: string): boolean {
  return espWithRadio(fqbn) || fqbn === UNO_R4_WIFI_FQBN
}

/**
 * Whether the Web Remote's page can be served from the board: the generated
 * server uses the ESP cores' `WebServer` / `ESP8266WebServer`, so only an ESP
 * target with a radio qualifies.
 */
export function fqbnServesWebRemote(fqbn: string): boolean {
  return espWithRadio(fqbn)
}

/** The largest phone page a board serves from flash, in bytes of UTF-8, images included. */
export const WEB_REMOTE_PAGE_LIMIT = { esp32: 64 * 1024, esp8266: 32 * 1024 } as const

/** The largest phone page this board target serves; no limit applies to one that serves none. */
export function webRemotePageLimit(fqbn: string): number {
  if (fqbn.startsWith('esp32:')) return WEB_REMOTE_PAGE_LIMIT.esp32
  return fqbn.startsWith('esp8266:') ? WEB_REMOTE_PAGE_LIMIT.esp8266 : Infinity
}

/**
 * Whether a board target can join a board link: ESP-NOW is an Espressif
 * radio protocol, so every ESP8266 and every ESP32 with a radio, and not the
 * UNO R4 WiFi, whose radio is an ESP32-S3 behind a serial bridge the sketch
 * cannot drive directly. See docs/design/multi-board.md#board-links.
 */
export function fqbnHasEspNow(fqbn: string): boolean {
  return espWithRadio(fqbn)
}

/**
 * Whether a board target's core carries the MQTT client the Home Assistant
 * node uses: ESP-IDF's, so every ESP32 and nothing else. It says nothing of
 * the link: an ESP32 with no radio still needs a cable (`fqbnHasWifi`).
 */
export function fqbnHasMqttClient(fqbn: string): boolean {
  return fqbn.startsWith('esp32:')
}
