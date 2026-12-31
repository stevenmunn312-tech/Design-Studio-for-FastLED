/**
 * The listener that takes a new sketch over the network
 * (docs/design/wireless-updates.md): a small web server of its own beside
 * whatever pages the sketch already serves, so it needs nothing from them and
 * they need nothing from it. All three generators emit this one block.
 *
 * What it promises, in the order it happens:
 *   - Nothing is erased before the login is accepted, and the login must be a
 *     Digest one that signed this program's own size and MD5. The cores check
 *     the hash, but the ESP32's compares only the path and the ESP8266's
 *     compares nothing, so `_otaSigned` holds the signed address to the one
 *     being asked for.
 *   - The LEDs go dark and the audio stops before the first write.
 *   - The updater starts the new program only when its MD5 matches. A failure
 *     after that point restarts into the old one, whose LEDs and audio have
 *     already been stopped.
 */
import type { StudioNode } from '../../state/graphStore'
import { boardNetworkCredentialsKey, boardNetworkIdentity, networkBoardIn } from '../../state/peripherals/boardNetwork'
import { wiredNetworkIn } from '../../state/peripherals/ethernetModule'
import { getNetworkCredentials } from '../../state/peripherals/networkCredentials'
import { boardTakesWirelessUpdates, wirelessPasswordProblem } from '../../state/peripherals/wirelessUpdates'
import { webRemoteMdnsName } from '../../state/peripherals/webRemote'
import { cppStringLiteral } from '../cppLiterals'

/** Port, path, user and realm are the other half of backend/wireless_update.py. */
export const WIRELESS_UPDATE_PORT = 8032
export const WIRELESS_UPDATE_PATH = '/fls-update'
export const WIRELESS_UPDATE_USER = 'studio'
/** What the build tools look for to pick a flash layout with two program slots. */
export const WIRELESS_UPDATE_MARKER = `#define FLS_WIRELESS_UPDATE_PORT ${WIRELESS_UPDATE_PORT}`

export interface WirelessUpdateOptions {
  /** Another page in the sketch already announces the board's name. */
  announced: boolean
  /** The sketch has opened the serial port. */
  serial: boolean
  /** Lines that darken the LEDs and stop the audio; the board always restarts afterwards. */
  quiet: readonly string[]
}

export interface WirelessUpdateFirmware {
  /** One block, beside the network's include. */
  include: string
  /** File scope, after the network bootstrap and everything `quiet` names. */
  globals: string
  /** One `loop()` line, before anything that can return early. */
  service: string
}

/** The listener for the board `nodes` belong to, or null when it takes no wireless updates. */
export function wirelessUpdateFirmware(
  nodes: readonly StudioNode[], options: WirelessUpdateOptions,
): WirelessUpdateFirmware | null {
  const board = networkBoardIn(nodes)
  if (!board || !boardTakesWirelessUpdates(board)) return null
  const password = getNetworkCredentials(boardNetworkCredentialsKey(board)).otaPassword ?? ''
  // Validation blocks the build and says why; a listener anyone could use is never emitted.
  if (wirelessPasswordProblem(password)) return null
  const login = `${cppStringLiteral(WIRELESS_UPDATE_USER)}, ${cppStringLiteral(password)}`
  const name = cppStringLiteral(webRemoteMdnsName(boardNetworkIdentity(board).hostname))
  return {
    include: [
      WIRELESS_UPDATE_MARKER,
      `#if defined(ESP32)`,
      `#include <WebServer.h>`,
      `#include <Update.h>`,
      ...(options.announced ? [] : [`#include <ESPmDNS.h>`]),
      `#elif defined(ESP8266)`,
      `#include <ESP8266WebServer.h>`,
      `#include <Updater.h>`,
      ...(options.announced ? [] : [`#include <ESP8266mDNS.h>`]),
      `#endif`,
    ].join('\n'),
    globals: [
      `// ── Wireless updates ─────────────────────────────────────────────────────────`,
      `#if defined(ESP32)`,
      `WebServer _otaServer(FLS_WIRELESS_UPDATE_PORT);`,
      `#elif defined(ESP8266)`,
      `ESP8266WebServer _otaServer(FLS_WIRELESS_UPDATE_PORT);`,
      `#endif`,
      `static bool _otaWriting = false;   // a login was accepted and the outputs are stopped`,
      `static String _otaError;`,
      ``,
      `// The login signs the address it was made for. Holding it to this program's own`,
      `// size and MD5 keeps a recorded login from carrying a different program.`,
      `static bool _otaSigned(const String &address) {`,
      `  if (!_otaServer.authenticate(${login})) return false;`,
      `  const String login = _otaServer.header("Authorization");`,
      `  const int at = login.indexOf("uri=\\"");`,
      `  return login.startsWith("Digest ") && at > 0 && login.startsWith(address + "\\"", at + 5);`,
      `}`,
      ``,
      `static void _otaRestart() {`,
      `  delay(400);   // lets the answer reach the computer`,
      `  ESP.restart();`,
      `}`,
      ``,
      `static void _otaFail() {`,
      `#if defined(ESP32)`,
      `  _otaError = Update.errorString();`,
      `#elif defined(ESP8266)`,
      `  _otaError = Update.getErrorString();`,
      `#endif`,
      `}`,
      ``,
      `// What the computer asks before it sends anything: is this the board, does it`,
      `// hold this password, and how much room is there.`,
      `static void _otaHello() {`,
      `  if (!_otaSigned(${cppStringLiteral(WIRELESS_UPDATE_PATH)})) {`,
      `    _otaServer.requestAuthentication(DIGEST_AUTH, "FastLED Design Studio");`,
      `    return;`,
      `  }`,
      `#if defined(ESP8266)`,
      `  String answer = "fls-update esp8266 space=" + String(ESP.getFreeSketchSpace());`,
      `  // Flashed over serial and not reset since: it cannot restart itself.`,
      `  if (ESP.getBootMode() == 1) answer += " reset";`,
      `#else`,
      `  String answer = "fls-update esp32 space=" + String(ESP.getFreeSketchSpace());`,
      `#endif`,
      `  _otaServer.send(200, "text/plain", answer);`,
      `}`,
      ``,
      `static void _otaReceive() {`,
      `  HTTPUpload &upload = _otaServer.upload();`,
      `  if (upload.status == UPLOAD_FILE_START) {`,
      `    _otaWriting = false;`,
      `    _otaError = "";`,
      `    const uint32_t size = strtoul(_otaServer.arg("size").c_str(), nullptr, 10);`,
      `    const String md5 = _otaServer.arg("md5");`,
      `    if (!_otaSigned(${cppStringLiteral(`${WIRELESS_UPDATE_PATH}?size=`)} + String(size) + "&md5=" + md5)`,
      `        || size == 0 || size > ESP.getFreeSketchSpace()) {`,
      `      _otaServer.client().stop();`,
      `      return;`,
      `    }`,
      `    _otaWriting = true;`,
      ...options.quiet.map((line) => `    ${line}`),
      `#if defined(ESP8266)`,
      `    WiFiUDP::stopAll();   // packets nobody reads would fill the RAM`,
      `#endif`,
      `    if (!Update.begin(size) || !Update.setMD5(md5.c_str())) _otaFail();`,
      `  } else if (!_otaWriting) {`,
      `    return;`,
      `  } else if (upload.status == UPLOAD_FILE_WRITE) {`,
      `    if (!_otaError.length() && Update.write(upload.buf, upload.currentSize) != upload.currentSize) _otaFail();`,
      `  } else if (upload.status == UPLOAD_FILE_END) {`,
      `    if (!_otaError.length() && !Update.end()) _otaFail();`,
      `  } else {`,
      `    _otaRestart();   // the computer went away: back to the old program`,
      `  }`,
      `}`,
      ``,
      `static void _otaFinish() {`,
      `  if (!_otaWriting) {`,
      `    _otaServer.send(400, "text/plain", "no program");`,
      `    return;`,
      `  }`,
      `  if (_otaError.length()) _otaServer.send(500, "text/plain", _otaError);`,
      `  else _otaServer.send(200, "text/plain", "ok");`,
      `  _otaRestart();`,
      `}`,
      ``,
      `void _otaService() {`,
      `  static bool started = false;`,
      `  _netEnsureConnected();`,
      `  if (!_netConnected()) return;`,
      `  if (!started) {`,
      `    started = true;`,
      `    _otaServer.on(${cppStringLiteral(WIRELESS_UPDATE_PATH)}, HTTP_GET, _otaHello);`,
      `    _otaServer.on(${cppStringLiteral(WIRELESS_UPDATE_PATH)}, HTTP_POST, _otaFinish, _otaReceive);`,
      `#if defined(ESP32)`,
      `    _otaServer.enableDelay(false);   // it would add 1 ms to every frame`,
      `#endif`,
      `    _otaServer.begin();`,
      ...(options.announced ? [] : [`    MDNS.begin(${name});`]),
      ...(options.serial ? [
        `    Serial.print("[update] wireless updates at ");`,
        `    Serial.println(${wiredNetworkIn(nodes) ? 'ETH' : 'WiFi'}.localIP());`,
      ] : []),
      `  }`,
      `  _otaServer.handleClient();`,
      ...(options.announced ? [] : [
        `#if defined(ESP8266)`,
        `  MDNS.update();`,
        `#endif`,
      ]),
      `}`,
    ].join('\n'),
    service: '  _otaService();   // a new program over the network',
  }
}
