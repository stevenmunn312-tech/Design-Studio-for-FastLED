/**
 * Home Assistant firmware: the board as an MQTT light, on the ESP32 core's own
 * client (ESP-IDF `mqtt_client.h`), so the sketch installs no library.
 *
 * `loop()` never calls MQTT. It starts the client once, when the network
 * first comes up, and from then on only reads and writes a few one-byte
 * fields. Every publish and subscribe happens on another task. On each
 * connection the client's own task announces the light (the retained
 * discovery document, "online", its state) and subscribes to its commands; on
 * each command it takes the value and reports the new state. The client
 * reconnects by itself, and its last will marks the light "offline".
 *
 * All of it sits in one struct because the Arduino builder hoists a prototype
 * for every free function above the includes, where the client's types do not
 * exist yet.
 *
 * Only what the graph reads is offered to Home Assistant: brightness when
 * Brightness is wired, the effect list when Effect is wired and names exist.
 * A command is matched against fixed text, never copied: nothing it carries
 * is stored except a level from 0 to 255 and a position in the light's own
 * names. The chip's MAC address names the light, so two boards flashed from
 * one project stay two devices.
 *
 * Wired into a show's Controls, the light follows the show. Its names are the
 * show's patterns, a command leaves the pattern chosen for `loop()` to hand
 * the show, and `loop()` tells the light which pattern the show is on. The
 * report is the one thing no command sets off, so a small task of the light's
 * own makes it: a publish can wait on the network, and `loop()` must not wait
 * with it. The show reads the choice straight from the light, whatever Player
 * Controls its wire passes through, so the sketch's control bundle carries
 * nothing for it. How much of this a sketch holds follows the show
 * (`HomeAssistantShowLink`): a show in Sequence order plays none chosen, so
 * its light keeps no choice, and a show of one pattern has nothing to report.
 *
 * Settings and the preview rule: state/peripherals/homeAssistant.ts. The
 * broker, kept on this machine: state/peripherals/mqttBroker.ts.
 */
import type { StudioEdge, StudioNode } from '../../state/graphStore'
import {
  HOME_ASSISTANT_APPLICATION, HOME_ASSISTANT_CONTROLS_PORT, HOME_ASSISTANT_DISCOVERY_PREFIX, HOME_ASSISTANT_LEVEL_MAX,
  HOME_ASSISTANT_TOPIC_ROOT, homeAssistantFollowing, homeAssistantSettings, type HomeAssistantFollowing,
  type HomeAssistantSettings, type HomeAssistantShow,
} from '../../state/peripherals/homeAssistant'
import { mqttBrokerIn, mqttBrokerUsable, type MqttBroker } from '../../state/peripherals/mqttBroker'
import type { ControlInputEmission } from '../controlInputCpp'
import { cppStringLiteral } from '../cppLiterals'
import { networkSketchCpp } from './networkCpp'

const INCLUDES = ['#if defined(ESP32)', '#include <mqtt_client.h>', '#endif'].join('\n')

/** A MAC address as the sketch prints it: twelve hex digits. */
const MAC_CHARS = 12
/** `fls/` and the MAC: the topic everything of one light sits under. */
const BASE_CHARS = HOME_ASSISTANT_TOPIC_ROOT.length + 1 + MAC_CHARS
/** The teller task's stack, in bytes: one publish of a short text. */
const TELLER_STACK_BYTES = 4096
/** How a show and the light that follows it meet in the sketch's loop. */
export interface HomeAssistantFollowCpp {
  /** The loop's int variable holding the position chosen on the light since the last pass, negative when none was; null when the show plays none chosen. */
  chosen: string | null
  /** The lines that tell the light the position the show is on, given as a C++ expression. */
  shown: (positionExpr: string) => string[]
}

/** What the light offers beyond power, which a light always has. */
export interface HomeAssistantFeatures {
  brightness: boolean
  /** An effect list is offered. */
  effect: boolean
  /** The effects are a show's patterns, not the node's own names. */
  show: boolean
  /** The light reports the pattern the show is on. */
  follow: boolean
  /** A command chooses the show's pattern. */
  choose: boolean
}

/**
 * What a graph reading `ports` gets. An effect list needs names as well as a
 * reader: the node's own when Effect is wired, or the patterns of the show
 * its Controls drive (`following`).
 */
export function homeAssistantFeatures(
  settings: HomeAssistantSettings, ports: ReadonlySet<string>, following: HomeAssistantFollowing | null = null,
): HomeAssistantFeatures {
  const link = ports.has(HOME_ASSISTANT_CONTROLS_PORT) ? following?.link : undefined
  return {
    brightness: ports.has('brightness'),
    effect: link !== undefined || (ports.has('effect') && settings.effects.length > 0),
    show: link !== undefined, follow: link === 'follow' || link === 'choose', choose: link === 'choose',
  }
}

/**
 * The discovery document, cut where the MAC address goes in. Names pass
 * through `JSON.stringify`, so no name can end its string and add a key.
 * Home Assistant's default light schema: plain text payloads, which the
 * sketch can match without a JSON parser. `origin` names the application
 * that wrote the message, which Home Assistant's MQTT discovery asks for.
 */
function discoverySegments(settings: HomeAssistantSettings, features: HomeAssistantFeatures, effects: readonly string[]): string[] {
  const root = HOME_ASSISTANT_TOPIC_ROOT
  const application = JSON.stringify(HOME_ASSISTANT_APPLICATION)
  const topics = [
    '"availability_topic":"~/status"',
    '"command_topic":"~/power/set"',
    '"state_topic":"~/power"',
    ...(features.brightness ? [
      '"brightness_command_topic":"~/brightness/set"',
      '"brightness_state_topic":"~/brightness"',
    ] : []),
    ...(features.effect ? [
      '"effect_command_topic":"~/effect/set"',
      '"effect_state_topic":"~/effect"',
      `"effect_list":${JSON.stringify(effects)}`,
    ] : []),
  ].join(',')
  return [
    `{"~":"${root}/`,
    // A null name makes the light the device's main entity, named after it.
    `","name":null,"unique_id":"${root}_`,
    `",${topics},"device":{"identifiers":["${root}_`,
    `"],"name":${JSON.stringify(settings.name)},"manufacturer":${application}},"origin":{"name":${application}}}`,
  ]
}

/**
 * The document a board with this MAC address announces, for tests and the
 * docs. `following` is what the light takes from the show its Controls drive.
 */
export function homeAssistantDiscoveryJson(
  props: Record<string, unknown>, ports: ReadonlySet<string>, mac: string, following: HomeAssistantFollowing | null = null,
): string {
  const settings = homeAssistantSettings(props)
  const features = homeAssistantFeatures(settings, ports, following)
  return discoverySegments(settings, features, features.show ? following!.effects : settings.effects).join(mac)
}

const utf8Bytes = (text: string) => new TextEncoder().encode(text).length

function lightCpp(
  id: string, settings: HomeAssistantSettings, broker: MqttBroker, features: HomeAssistantFeatures, effects: readonly string[],
): string {
  const type = `_HaLight_${id}`
  const names = `_haFx_${id}`
  const segments = discoverySegments(settings, features, effects)
  const docBytes = segments.reduce((sum, segment) => sum + utf8Bytes(segment), 0) + MAC_CHARS * (segments.length - 1)
  const login = [
    ...(broker.username ? [['username', broker.username]] : []),
    ...(broker.password ? [['password', broker.password]] : []),
  ]
  return [
    '#if defined(ESP32)',
    ...(features.effect ? [`static const char *const ${names}[] = {${effects.map(cppStringLiteral).join(', ')}};`] : []),
    '// Home Assistant: this board as an MQTT light that discovery adds by itself.',
    ...(features.follow ? [
      '// No MQTT call runs in loop(). The client\'s own task answers Home Assistant',
      '// from its event handler, and the teller task reports the show\'s pattern, so',
      '// loop() only reads and writes the fields below and never waits on the network.',
    ] : [
      '// Every MQTT call runs on the client\'s own task, from its event handler, so',
      '// loop() only reads the fields below and never waits on the network.',
    ]),
    `struct ${type} {`,
    '  esp_mqtt_client_handle_t client = nullptr;',
    '  bool begun = false;',
    `  char base[${BASE_CHARS + 1}] = "";  // "${HOME_ASSISTANT_TOPIC_ROOT}/" and the chip's MAC address`,
    `  volatile bool on = ${settings.startOn};`,
    ...(features.brightness ? [`  volatile uint8_t level = ${settings.startLevel};`] : []),
    ...(features.follow ? [
      '  volatile uint8_t effect = 0;    // the pattern the show is on, which loop() sets',
      ...(features.choose ? [
        '  volatile uint16_t choice = 0;   // the pattern chosen in Home Assistant: how many choices there have been, then the position',
        '  uint8_t choiceSeen = 0;         // the count loop() last took',
      ] : []),
      '  volatile bool online = false;   // the broker is there to tell',
      '  TaskHandle_t teller = nullptr;',
    // A show of one pattern is always on it, so its light keeps no position.
    ] : features.effect && !features.show ? ['  volatile uint8_t effect = 0;'] : []),
    '  void say(const char *leaf, const char *text) {',
    '    char topic[32];',
    '    snprintf(topic, sizeof(topic), "%s/%s", base, leaf);',
    '    esp_mqtt_client_publish(client, topic, text, 0, 0, 1);',
    '  }',
    ...(features.brightness ? [
      '  void sayLevel() {',
      '    char text[4];',
      '    snprintf(text, sizeof(text), "%u", (unsigned)level);',
      '    say("brightness", text);',
      '  }',
    ] : []),
    ...(features.choose ? [
      '  // loop(): the position chosen in Home Assistant since the last pass, once; -1 when nothing was.',
      '  int takeChoice() {',
      '    uint16_t now = choice;',
      '    if ((uint8_t)(now >> 8) == choiceSeen) return -1;',
      '    choiceSeen = (uint8_t)(now >> 8);',
      '    return (int)(now & 0xff);',
      '  }',
    ] : []),
    ...(features.follow ? [
      '  // loop(): the pattern the show is on. A change wakes the teller.',
      '  void show(unsigned position) {',
      `    if (position == effect || position >= ${effects.length}) return;`,
      '    effect = (uint8_t)position;',
      '    if (teller) xTaskNotifyGive(teller);',
      '  }',
      '  // The teller: a task of its own, so a publish that waits on the network never holds up loop().',
      '  static void tell(void *self) {',
      `    ${type} *light = (${type} *)self;`,
      '    for (;;) {',
      '      ulTaskNotifyTake(pdTRUE, portMAX_DELAY);',
      `      if (light->online) light->say("effect", ${names}[light->effect]);`,
      '    }',
      '  }',
    ] : []),
    '  // On every connection: who this is, that it is here, and where it stands.',
    '  void announce() {',
    // Before the effect is read below, so a pattern change that lands during
    // this call is told by one task or the other and never by neither.
    ...(features.follow ? ['    online = true;'] : []),
    `    const char *mac = base + ${BASE_CHARS - MAC_CHARS};`,
    '    char topic[48];',
    '    String doc;',
    // An empty retained document would take the light out of Home Assistant,
    // so a board with no room for it leaves the one it announced before.
    `    if (doc.reserve(${docBytes})) {`,
    ...segments.flatMap((segment, index) => [
      ...(index > 0 ? ['      doc += mac;'] : []),
      `      doc += ${cppStringLiteral(segment)};`,
    ]),
    `      snprintf(topic, sizeof(topic), "${HOME_ASSISTANT_DISCOVERY_PREFIX}/light/${HOME_ASSISTANT_TOPIC_ROOT}_%s/config", mac);`,
    '      esp_mqtt_client_publish(client, topic, doc.c_str(), (int)doc.length(), 0, 1);',
    '    }',
    '    say("status", "online");',
    '    say("power", on ? "ON" : "OFF");',
    ...(features.brightness ? ['    sayLevel();'] : []),
    ...(features.effect ? [`    say("effect", ${names}[${features.show && !features.follow ? '0' : 'effect'}]);`] : []),
    '    snprintf(topic, sizeof(topic), "%s/+/set", base);',
    '    esp_mqtt_client_subscribe(client, topic, 0);',
    '  }',
    '  // One command. Its text is compared, never kept: a level and a position are all it can set.',
    '  void take(esp_mqtt_event_handle_t message) {',
    '    if (message->current_data_offset != 0 || message->data_len != message->total_data_len) return;  // split: not ours',
    `    if (message->topic_len <= ${BASE_CHARS + 1} || memcmp(message->topic, base, ${BASE_CHARS}) != 0) return;`,
    `    const char *leaf = message->topic + ${BASE_CHARS + 1};`,
    `    int leafLen = message->topic_len - ${BASE_CHARS + 1};`,
    '    const char *data = message->data;',
    '    int len = message->data_len;',
    '    if (leafLen == 9 && memcmp(leaf, "power/set", 9) == 0) {',
    '      if (len == 2 && memcmp(data, "ON", 2) == 0) on = true;',
    '      else if (len == 3 && memcmp(data, "OFF", 3) == 0) on = false;',
    '      else return;',
    '      say("power", on ? "ON" : "OFF");',
    ...(features.brightness ? [
      '    } else if (leafLen == 14 && memcmp(leaf, "brightness/set", 14) == 0) {',
      '      if (len < 1 || len > 3) return;',
      '      unsigned value = 0;',
      '      for (int i = 0; i < len; i++) {',
      '        if (data[i] < \'0\' || data[i] > \'9\') return;',
      '        value = value * 10 + (unsigned)(data[i] - \'0\');',
      '      }',
      `      level = value > ${HOME_ASSISTANT_LEVEL_MAX} ? ${HOME_ASSISTANT_LEVEL_MAX} : (uint8_t)value;`,
      '      sayLevel();',
    ] : []),
    // A show that plays none chosen leaves the command unanswered: the effect stays the pattern it is on.
    ...(features.effect && (features.choose || !features.show) ? [
      '    } else if (leafLen == 10 && memcmp(leaf, "effect/set", 10) == 0) {',
      `      for (uint8_t i = 0; i < ${effects.length}; i++) {`,
      `        if (strlen(${names}[i]) != (size_t)len || memcmp(${names}[i], data, len) != 0) continue;`,
      ...(features.choose ? [
        '        // The show plays it and says so; until then the effect stays the pattern it is on.',
        '        choice = (uint16_t)(((((choice >> 8) + 1) & 0xff) << 8) | i);',
      ] : [
        '        effect = i;',
        `        say("effect", ${names}[i]);`,
      ]),
      '        break;',
      '      }',
    ] : []),
    '    }',
    '  }',
    '  static void event(void *self, esp_event_base_t, int32_t id, void *data) {',
    `    ${type} *light = (${type} *)self;`,
    '    if (id == MQTT_EVENT_CONNECTED) light->announce();',
    ...(features.follow ? ['    else if (id == MQTT_EVENT_DISCONNECTED) light->online = false;'] : []),
    '    else if (id == MQTT_EVENT_DATA) light->take((esp_mqtt_event_handle_t)data);',
    '  }',
    '  // Once, when the network is first up. The client keeps its own copy of every string.',
    '  void begin() {',
    '    begun = true;',
    '    uint64_t mac = ESP.getEfuseMac();',
    `    memcpy(base, "${HOME_ASSISTANT_TOPIC_ROOT}/", ${HOME_ASSISTANT_TOPIC_ROOT.length + 1});`,
    `    for (int i = 0; i < 6; i++) snprintf(base + ${BASE_CHARS - MAC_CHARS} + i * 2, 3, "%02x", (unsigned)((mac >> (8 * i)) & 0xff));`,
    '    char will[24];',
    '    snprintf(will, sizeof(will), "%s/status", base);',
    '    esp_mqtt_client_config_t config = {};',
    '#if ESP_ARDUINO_VERSION_MAJOR >= 3',
    `    config.broker.address.hostname = ${cppStringLiteral(broker.host)};`,
    `    config.broker.address.port = ${broker.port};`,
    '    config.broker.address.transport = MQTT_TRANSPORT_OVER_TCP;',
    `    config.credentials.client_id = base + ${BASE_CHARS - MAC_CHARS};`,
    ...login.map(([field, value]) => (
      `    config.credentials.${field === 'password' ? 'authentication.password' : field} = ${cppStringLiteral(value)};`
    )),
    '    config.session.last_will.topic = will;',
    '    config.session.last_will.msg = "offline";',
    '    config.session.last_will.retain = 1;',
    '    config.session.keepalive = 30;',
    '#else',
    `    config.host = ${cppStringLiteral(broker.host)};`,
    `    config.port = ${broker.port};`,
    '    config.transport = MQTT_TRANSPORT_OVER_TCP;',
    `    config.client_id = base + ${BASE_CHARS - MAC_CHARS};`,
    ...login.map(([field, value]) => `    config.${field} = ${cppStringLiteral(value)};`),
    '    config.lwt_topic = will;',
    '    config.lwt_msg = "offline";',
    '    config.lwt_retain = 1;',
    '    config.keepalive = 30;',
    '#endif',
    '    client = esp_mqtt_client_init(&config);',
    '    if (!client) return;',
    '    esp_mqtt_client_register_event(client, MQTT_EVENT_ANY, event, this);',
    '    esp_mqtt_client_start(client);',
    ...(features.follow ? [`    xTaskCreate(tell, "ha_tell", ${TELLER_STACK_BYTES}, this, 1, &teller);`] : []),
    '  }',
    '};',
    `${type} _ha_${id};`,
    '#endif',
  ].join('\n')
}

export interface HomeAssistantFirmware {
  /** Null when the sketch carries no client: no broker is set on this machine. */
  include: string | null
  globals: string | null
  loop: string[]
  outputs: Record<string, 'bool' | 'float'>
  /** Set when the light reports a show's pattern: how the show tells it, and reads the one chosen. */
  follow: HomeAssistantFollowCpp | null
}

/**
 * One node's firmware. `ports` are the outputs something reads, and
 * `following` what the light takes from the show its Controls drive, when the
 * sketch is built around that show. With no usable broker on this machine the
 * sketch carries no client at all and the outputs are the start values, which
 * is also what a board without the client reads.
 */
export function homeAssistantFirmware(
  id: string, props: Record<string, unknown>, nodes: readonly StudioNode[], ports: ReadonlySet<string>,
  following: HomeAssistantFollowing | null = null,
): HomeAssistantFirmware {
  const settings = homeAssistantSettings(props)
  const broker = mqttBrokerIn(nodes)
  const features = homeAssistantFeatures(settings, ports, following)
  const live = `_ha_${id}`
  // Brightness reads the power too, so the power is always sampled once a pass.
  const power = ports.has('on') || ports.has('brightness')
  const lines = (on: string, level: string, effect: string) => [
    ...(power ? [`  bool n_${id}_on = ${on};`] : []),
    ...(ports.has('brightness') ? [`  float n_${id}_brightness = n_${id}_on ? ${level} / ${HOME_ASSISTANT_LEVEL_MAX}.0f : 0.0f;`] : []),
    ...(ports.has('effect') ? [`  float n_${id}_effect = ${effect};`] : []),
  ]
  const start = lines(String(settings.startOn), String(settings.startLevel), '0.0f')
  const outputs = { on: 'bool', brightness: 'float', effect: 'float' } as const
  if (!mqttBrokerUsable(broker)) return { include: null, globals: null, loop: start, outputs, follow: null }
  // The choice is taken once a pass, into a variable the show reads.
  const chosen = `_haChosen_${id}`
  // The light's own position: the effect last chosen, or the pattern the show is on.
  const position = features.follow || (features.effect && !features.show) ? `(float)${live}.effect` : '0.0f'
  return {
    include: INCLUDES,
    globals: lightCpp(id, settings, broker, features, features.show ? following!.effects : settings.effects),
    loop: [
      '  // Home Assistant: start the MQTT client once the network is up.',
      '  _netEnsureConnected();',
      '#if defined(ESP32)',
      `  if (!${live}.begun && _netConnected()) ${live}.begin();`,
      ...lines(`${live}.on`, `${live}.level`, position),
      ...(features.choose ? [`  int ${chosen} = ${live}.takeChoice();`] : []),
      '#else',
      ...start,
      ...(features.choose ? [`  int ${chosen} = -1;`] : []),
      '#endif',
    ],
    outputs,
    follow: features.follow ? {
      chosen: features.choose ? chosen : null,
      shown: (positionExpr) => ['#if defined(ESP32)', `  ${live}.show((unsigned)(${positionExpr}));`, '#endif'],
    } : null,
  }
}

/**
 * The node as a control source for the show and SD player sketches. It
 * carries the shared network with it, as a Web Remote does, and the control
 * graph dedupes those blocks against any other network user's.
 */
export function homeAssistantControlEmission(
  id: string, props: Record<string, unknown>, nodes: readonly StudioNode[], ports: ReadonlySet<string>,
  following: HomeAssistantFollowing | null = null,
): ControlInputEmission {
  const firmware = homeAssistantFirmware(id, props, nodes, ports, following)
  if (firmware.include === null || firmware.globals === null) {
    return { setup: [], loop: firmware.loop, outputs: firmware.outputs }
  }
  const network = networkSketchCpp(nodes)
  return {
    setup: network.setup,
    loop: firmware.loop,
    outputs: firmware.outputs,
    includes: [network.include, firmware.include],
    helpers: [network.bootstrap, firmware.globals],
  }
}

/**
 * How the show a sketch is built around tells this light its pattern and
 * reads the one chosen, or null when the light reports none in this sketch:
 * its Controls do not drive that show, the show has one pattern or none, or
 * no broker is set on this machine. `id` is the node's C identifier. Asks the
 * same question the emitted struct was built from, so the two cannot disagree.
 */
export function homeAssistantFollowCpp(
  node: StudioNode, id: string, nodes: readonly StudioNode[], edges: readonly StudioEdge[],
  show: HomeAssistantShow | null | undefined,
): HomeAssistantFollowCpp | null {
  const ports = new Set(edges.filter((edge) => edge.source === node.id).map((edge) => edge.sourceHandle ?? ''))
  return homeAssistantFirmware(id, node.data.properties, nodes, ports, homeAssistantFollowing(nodes, edges, node.id, show)).follow
}
