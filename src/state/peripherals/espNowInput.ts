/**
 * ESP-NOW Input: one number another sketch broadcasts, with no Wi-Fi network.
 *
 * The packet is nine bytes: the tag "FLS1", a value number (so several values
 * can share the air) and a little-endian float from 0 to 1. The firmware half
 * is codegen/peripherals/espNowInputCpp.ts. Separate from board links, whose
 * signed frames only another Design Studio board can make: this packet is
 * meant to be sent from a sketch the user wrote, so nothing in it is secret
 * and any sender in range is believed.
 */
import type { StudioNode } from '../graphStore'

export const ESP_NOW_INPUT_NODE_TYPE = 'EspNowInput'
export const ESP_NOW_INPUT_TAG = 'FLS1'
export const ESP_NOW_INPUT_PACKET_BYTES = 9

export const ESP_NOW_WHEN_LOST = ['Hold last value', 'Use fallback'] as const

/** Where the preview slider rests until it is moved. */
export const ESP_NOW_PREVIEW_VALUE = 0.5

export interface EspNowInputSettings {
  /** Wi-Fi channel, 1 to 13. */
  channel: number
  /** Which of the values on the air this node reads, 1 to 255. */
  valueNumber: number
  /** Silence after which the sender counts as lost, in milliseconds. */
  timeoutMs: number
  holdsLast: boolean
  /** Read before the first packet, and after a loss when the node does not hold. */
  fallback: number
}

function bounded(value: unknown, fallback: number, min: number, max: number): number {
  const number = value === '' || value == null ? NaN : Number(value)
  return Math.max(min, Math.min(max, Number.isFinite(number) ? number : fallback))
}

export function espNowInputSettings(props: Record<string, unknown>): EspNowInputSettings {
  return {
    channel: Math.round(bounded(props.channel, 1, 1, 13)),
    valueNumber: Math.round(bounded(props.valueNumber, 1, 1, 255)),
    timeoutMs: Math.round(bounded(props.timeoutSeconds, 5, 1, 60) * 1000),
    holdsLast: props.whenLost !== 'Use fallback',
    fallback: bounded(props.fallback, 0.5, 0, 1),
  }
}

export function espNowInputsIn(nodes: readonly StudioNode[]): StudioNode[] {
  return nodes.filter((node) => node.data.nodeType === ESP_NOW_INPUT_NODE_TYPE)
}

/**
 * The code a user adds to their own ESP32 sketch to feed the node, with the
 * node's channel and value number filled in. The node's Copy button and the
 * Help entry share it, and a compile fixture builds it.
 */
export function espNowSenderSketch(props: Record<string, unknown> = {}): string {
  const { channel, valueNumber } = espNowInputSettings(props)
  return `// Sends one number to an ESP-NOW Input node in FastLED Design Studio (ESP32).
#include <WiFi.h>
#include <esp_now.h>
#include <esp_wifi.h>

const uint8_t STUDIO_CHANNEL = ${channel};  // the node's Channel
const uint8_t STUDIO_VALUE = ${valueNumber};    // the node's Value number
const uint8_t STUDIO_EVERYONE[6] = {0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF};

// Call once, in setup().
void studioBegin() {
  WiFi.mode(WIFI_STA);
  // If your sketch joins Wi-Fi, remove the next line: the router picks the
  // channel then, and the node's Channel must match the router's.
  esp_wifi_set_channel(STUDIO_CHANNEL, WIFI_SECOND_CHAN_NONE);
  // If your sketch already starts ESP-NOW, remove the next line.
  esp_now_init();
  esp_now_peer_info_t peer = {};
  memcpy(peer.peer_addr, STUDIO_EVERYONE, 6);
  esp_now_add_peer(&peer);
}

// Call with a value from 0.0 to 1.0. Repeat it a few times a second, even when
// it has not changed, so the node knows this board is still there.
void studioSend(float value) {
  uint8_t packet[${ESP_NOW_INPUT_PACKET_BYTES}] = {${[...ESP_NOW_INPUT_TAG].map((char) => `'${char}'`).join(', ')}, STUDIO_VALUE};
  memcpy(packet + 5, &value, 4);
  esp_now_send(STUDIO_EVERYONE, packet, sizeof(packet));
}

void setup() {
  studioBegin();
}

void loop() {
  int lightLevel = 128;  // your own reading, here 0 to 255
  studioSend(lightLevel / 255.0f);
  delay(200);
}
`
}
