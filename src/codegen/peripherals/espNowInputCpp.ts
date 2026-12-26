/**
 * ESP-NOW Input firmware: one shared receiver and an entry per node.
 *
 * Each node declares an `_EnNumber`, which adds itself to the list the one
 * receive callback walks, so a sketch carries only the nodes it reads. All of
 * it sits in the struct because the Arduino builder hoists a prototype for
 * every free function above the radio's includes, where the callback's types
 * do not exist yet.
 *
 * The callback runs on the Wi-Fi task. It writes the time before `heard`, and
 * each field is one aligned word, so `loop()` needs no lock; a value paired
 * with the previous packet's time for one pass changes nothing.
 *
 * Packet and settings: state/peripherals/espNowInput.ts.
 */
import type { StudioNode } from '../../state/graphStore'
import { wiredNetworkIn } from '../../state/peripherals/ethernetModule'
import {
  ESP_NOW_INPUT_PACKET_BYTES, ESP_NOW_INPUT_TAG, espNowInputSettings, espNowInputsIn,
} from '../../state/peripherals/espNowInput'
import type { ControlInputEmission } from '../controlInputCpp'
import { floatLit } from '../cppLiterals'

const INCLUDES = [
  '#if defined(ESP32)',
  '#include <WiFi.h>',
  '#include <esp_now.h>',
  '#include <esp_wifi.h>',
  '#elif defined(ESP8266)',
  '#include <ESP8266WiFi.h>',
  '#include <espnow.h>',
  'extern "C" {',
  '#include <user_interface.h>',
  '}',
  '#endif',
].join('\n')

const RECEIVER = [
  '// ESP-NOW Input: numbers another sketch broadcasts. A packet is',
  `// "${ESP_NOW_INPUT_TAG}", a value number and a float from 0 to 1. Nothing checks who sent it.`,
  'struct _EnNumber {',
  '  uint8_t number;',
  '  volatile float value = 0.0f;',
  '  volatile uint32_t atMs = 0;',
  '  volatile bool heard = false;',
  '  _EnNumber *next;',
  '  static _EnNumber *head;',
  '  explicit _EnNumber(uint8_t n) : number(n), next(head) { head = this; }',
  '  bool fresh(uint32_t timeoutMs) const {',
  '    uint32_t at = atMs;  // before millis(), or a packet landing between the two reads as lost',
  '    return heard && (uint32_t)(millis() - at) <= timeoutMs;',
  '  }',
  '  static void take(const uint8_t *data, int len) {',
  `    if (len != ${ESP_NOW_INPUT_PACKET_BYTES} || memcmp(data, "${ESP_NOW_INPUT_TAG}", 4) != 0) return;`,
  '    float sent;',
  '    memcpy(&sent, data + 5, 4);',
  '    if (sent != sent) return;  // not a number',
  '    for (_EnNumber *n = head; n; n = n->next) {',
  '      if (n->number != data[4]) continue;',
  '      n->value = sent < 0.0f ? 0.0f : sent > 1.0f ? 1.0f : sent;',
  '      n->atMs = millis();',
  '      n->heard = true;',
  '    }',
  '  }',
  '#if defined(ESP32)',
  '#if ESP_ARDUINO_VERSION_MAJOR >= 3',
  '  static void received(const esp_now_recv_info_t *, const uint8_t *data, int len) { take(data, len); }',
  '#else',
  '  static void received(const uint8_t *, const uint8_t *data, int len) { take(data, len); }',
  '#endif',
  '#elif defined(ESP8266)',
  '  static void received(uint8_t *, uint8_t *data, uint8_t len) { take(data, len); }',
  '#endif',
  '};',
  '_EnNumber *_EnNumber::head = nullptr;',
].join('\n')

/**
 * The radio, as one setup entry. On Wi-Fi it follows the router's channel,
 * and modem sleep would miss packets between beacons. `FLS_NET_SUPPORTED` is
 * the network bootstrap's own macro, so a sketch without one starts the radio
 * here; one on a cable never starts it, whatever the macro says.
 */
function radioSetup(channel: number, wired: boolean): string {
  const own = (chip: 'esp32' | 'esp8266') => [
    '  WiFi.mode(WIFI_STA);',
    '  WiFi.disconnect();',
    chip === 'esp32' ? `  esp_wifi_set_channel(${channel}, WIFI_SECOND_CHAN_NONE);` : `  wifi_set_channel(${channel});`,
  ]
  const start = (chip: 'esp32' | 'esp8266') => wired ? own(chip) : [
    '#if FLS_NET_SUPPORTED',
    '  _netEnsureConnected();  // the router sets the channel',
    chip === 'esp32' ? '  WiFi.setSleep(false);' : '  WiFi.setSleepMode(WIFI_NONE_SLEEP);',
    '#else',
    ...own(chip),
    '#endif',
  ]
  return [
    '  // ESP-NOW Input',
    '#if defined(ESP32)',
    ...start('esp32'),
    '  if (esp_now_init() == ESP_OK) esp_now_register_recv_cb(_EnNumber::received);',
    '#elif defined(ESP8266)',
    ...start('esp8266'),
    '  if (esp_now_init() == 0) {',
    '    esp_now_set_self_role(ESP_NOW_ROLE_COMBO);',
    '    esp_now_register_recv_cb(_EnNumber::received);',
    '  }',
    '#endif',
  ].join('\n')
}

/**
 * One node's firmware. Entries shared by several nodes are the same text, so
 * callers dedupe them. `ports` are the outputs something reads.
 */
export function espNowInputEmission(
  id: string, props: Record<string, unknown>, nodes: readonly StudioNode[], ports: ReadonlySet<string>,
): ControlInputEmission & { includes: string[]; helpers: string[] } {
  const settings = espNowInputSettings(props)
  // One radio, one channel: validation refuses nodes that disagree.
  const first = espNowInputsIn(nodes)[0]?.data.properties as Record<string, unknown> | undefined
  const { channel } = espNowInputSettings(first ?? props)
  const fallback = floatLit(settings.fallback)
  const fresh = `_en_${id}.fresh(${settings.timeoutMs}u)`
  const live = settings.holdsLast ? `_en_${id}.heard` : ports.has('connected') ? `n_${id}_connected` : fresh
  return {
    includes: [INCLUDES],
    helpers: [RECEIVER, `_EnNumber _en_${id}(${settings.valueNumber});`],
    setup: [radioSetup(channel, !!wiredNetworkIn(nodes))],
    loop: [
      ...(ports.has('connected') ? [`  bool n_${id}_connected = ${fresh};`] : []),
      ...(ports.has('value') ? [`  float n_${id}_value = ${live} ? _en_${id}.value : ${fallback};`] : []),
    ],
    outputs: { value: 'float', connected: 'bool' },
  }
}
