/**
 * A stand-in for what the Home Assistant light's C++ calls on an ESP32: the
 * ESP-IDF MQTT client, Arduino's String, and the FreeRTOS task the light
 * reports a show's pattern from. It prints what the light sends, so a test
 * reads the conversation with the broker as lines of text.
 */
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

const nativeGpp = spawnSync('g++', ['--version']).status === 0
const wslGpp = !nativeGpp && process.platform === 'win32'
  && spawnSync('wsl', ['--exec', 'g++', '--version']).status === 0
const compilerPath = (value: string) => wslGpp
  ? value.replace(/\\/g, '/').replace(/^([a-z]):/i, (_, drive: string) => `/mnt/${drive.toLowerCase()}`)
  : value

/** Whether this machine has a compiler to build the stand-in with. */
export const standInCompiler = nativeGpp || wslGpp

/**
 * Everything the light's struct needs declared before it. The chip's MAC
 * address reads a1b2c3d4e5f6. `reserveFails()` makes String::reserve refuse,
 * as it does when the heap is short; `runTeller()` lets the light's task run
 * until it waits again, as the scheduler does once `loop()` yields.
 */
export const STAND_IN_CLIENT = `#include <cstdint>
#include <cstdio>
#include <cstring>
#include <string>
#define ESP32 1
#define ESP_ARDUINO_VERSION_MAJOR 3
inline bool &reserveFails() { static bool fails = false; return fails; }
struct String {
  std::string s;
  bool reserve(unsigned n) { if (reserveFails()) return false; s.reserve(n); return true; }
  String &operator+=(const char *text) { s += text; return *this; }
  const char *c_str() const { return s.c_str(); }
  unsigned length() const { return (unsigned)s.size(); }
};
struct { uint64_t getEfuseMac() { return 0xf6e5d4c3b2a1ull; } } ESP;
typedef const char *esp_event_base_t;
typedef void (*esp_event_handler_t)(void *, esp_event_base_t, int32_t, void *);
typedef enum { MQTT_EVENT_ANY = -1, MQTT_EVENT_CONNECTED = 1, MQTT_EVENT_DISCONNECTED = 2, MQTT_EVENT_DATA = 6 } esp_mqtt_event_id_t;
typedef enum { MQTT_TRANSPORT_OVER_TCP = 1 } esp_mqtt_transport_t;
struct esp_mqtt_client_config_t {
  struct { struct { const char *hostname; int port; esp_mqtt_transport_t transport; } address; } broker;
  struct { const char *username; const char *client_id; struct { const char *password; } authentication; } credentials;
  struct { struct { const char *topic; const char *msg; int retain; } last_will; int keepalive; } session;
};
struct esp_mqtt_event_t { const char *topic; int topic_len; const char *data; int data_len; int total_data_len; int current_data_offset; };
typedef esp_mqtt_event_t *esp_mqtt_event_handle_t;
struct Client { esp_event_handler_t handler; void *arg; };
typedef Client *esp_mqtt_client_handle_t;
static Client theClient;
static esp_mqtt_client_handle_t esp_mqtt_client_init(const esp_mqtt_client_config_t *config) {
  printf("init %s:%d id=%s user=%s pass=%s will=%s=%s retain=%d keepalive=%d\\n", config->broker.address.hostname,
    config->broker.address.port, config->credentials.client_id, config->credentials.username ? config->credentials.username : "-",
    config->credentials.authentication.password ? config->credentials.authentication.password : "-",
    config->session.last_will.topic, config->session.last_will.msg, config->session.last_will.retain, config->session.keepalive);
  return &theClient;
}
static int esp_mqtt_client_register_event(esp_mqtt_client_handle_t client, esp_mqtt_event_id_t, esp_event_handler_t handler, void *arg) {
  client->handler = handler; client->arg = arg; return 0;
}
static int esp_mqtt_client_start(esp_mqtt_client_handle_t) { return 0; }
static int esp_mqtt_client_publish(esp_mqtt_client_handle_t, const char *topic, const char *data, int len, int qos, int retain) {
  printf("pub %s = %.*s (q%d r%d)\\n", topic, len ? len : (int)strlen(data), data, qos, retain); return 0;
}
static int esp_mqtt_client_subscribe(esp_mqtt_client_handle_t, const char *topic, int qos) { printf("sub %s q%d\\n", topic, qos); return 0; }
// One task: the light starts no more than its teller.
typedef void *TaskHandle_t;
#define pdTRUE 1
#define portMAX_DELAY 0xffffffffu
struct Waiting {};
struct Task { void (*run)(void *) = nullptr; void *arg = nullptr; unsigned given = 0; };
inline Task &theTask() { static Task task; return task; }
inline int xTaskCreate(void (*run)(void *), const char *name, unsigned stack, void *arg, int priority, TaskHandle_t *handle) {
  printf("task %s stack=%u priority=%d\\n", name, stack, priority);
  theTask().run = run; theTask().arg = arg; *handle = &theTask();
  return 1;
}
inline void xTaskNotifyGive(TaskHandle_t) { theTask().given++; }
inline unsigned ulTaskNotifyTake(int, unsigned) {
  if (theTask().given == 0) throw Waiting();
  unsigned given = theTask().given;
  theTask().given = 0;
  return given;
}
inline void runTeller() { try { theTask().run(theTask().arg); } catch (Waiting &) {} }
`

/** Builds `source` with every warning an error, runs it, and returns the lines it printed. */
export function runStandIn(source: string): string[] {
  const dir = mkdtempSync(path.join(tmpdir(), 'home-assistant-'))
  try {
    const file = path.join(dir, 'test.cpp'), binary = path.join(dir, 'test.out')
    writeFileSync(file, source)
    const run = (command: string, args: string[]) => wslGpp
      ? execFileSync('wsl', ['--exec', command, ...args], { encoding: 'utf8' }) : execFileSync(command, args, { encoding: 'utf8' })
    run('g++', ['-std=c++11', '-Wall', '-Wextra', '-Werror', '-o', compilerPath(binary), compilerPath(file)])
    return run(compilerPath(binary), []).trim().split(/\r?\n/)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}
