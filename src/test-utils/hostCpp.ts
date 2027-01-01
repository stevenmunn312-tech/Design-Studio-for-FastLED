import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

/*
 * Builds emitted C++ with the PC's g++ (WSL's on Windows) and runs it, for
 * tests that check what a sketch does and not only what it says.
 */

const nativeGpp = spawnSync('g++', ['--version']).status === 0
const wslGpp = !nativeGpp && process.platform === 'win32'
  && spawnSync('wsl', ['--exec', 'g++', '--version']).status === 0
const compilerPath = (value: string) => (wslGpp
  ? value.replace(/\\/g, '/').replace(/^([a-z]):/i, (_, drive: string) => `/mnt/${drive.toLowerCase()}`)
  : value)

/** Whether this PC has a g++. Without one, skip what needs it. */
export const hasHostGpp = nativeGpp || wslGpp

/** The lines a program prints. Warnings are errors, and so is output that is not UTF-8. */
export function runHostCpp(program: string): string[] {
  const dir = path.resolve(mkdtempSync(path.join(tmpdir(), 'host-cpp-')))
  try {
    const source = path.join(dir, 'main.cpp')
    const exe = path.join(dir, nativeGpp && process.platform === 'win32' ? 'main.exe' : 'main')
    writeFileSync(source, program)
    const args = ['-std=c++17', '-Wall', '-Wextra', '-Werror', '-Wno-unused-function', '-Wno-unused-variable', source, '-o', exe]
    execFileSync(wslGpp ? 'wsl' : 'g++', wslGpp ? ['--exec', 'g++', ...args.map(compilerPath)] : args)
    const bytes = execFileSync(wslGpp ? 'wsl' : exe, wslGpp ? ['--exec', compilerPath(exe)] : [])
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes).trimEnd().split(/\r?\n/)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

/** The Arduino calls a Web Remote's emitted code makes. `String` counts the times it had to grow. */
export const WEB_REMOTE_HOST_CPP = `#include <cmath>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <string>
using std::isfinite;
#define ESP32 1
#define FLS_NET_SUPPORTED 1
#define PROGMEM
#define constrain(v, lo, hi) ((v) < (lo) ? (lo) : (v) > (hi) ? (hi) : (v))
struct __FlashStringHelper;
#define F(text) (reinterpret_cast<const __FlashStringHelper *>(text))
static uint32_t now = 1000;
static uint32_t millis() { return now; }
static char *dtostrf(double value, int width, unsigned precision, char *out) { sprintf(out, "%*.*f", width, (int)precision, value); return out; }
static int grown = 0;
class String {
  std::string text; size_t room = 0;
  String &add(const std::string &more) { text += more; if (text.size() > room) { grown++; room = text.size(); } return *this; }
public:
  String(const char *from = "") : text(from), room(text.size()) {}
  void reserve(size_t bytes) { room = bytes; }
  String &operator+=(char c) { return add(std::string(1, c)); }
  String &operator+=(const char *more) { return add(more); }
  String &operator+=(const __FlashStringHelper *more) { return add(reinterpret_cast<const char *>(more)); }
  String &operator+=(int value) { return add(std::to_string(value)); }
  size_t length() const { return text.size(); }
  const char *c_str() const { return text.c_str(); }
  char operator[](unsigned at) const { return text[at]; }
  float toFloat() const { return (float)atof(text.c_str()); }
};
enum HTTPMethod { HTTP_GET, HTTP_POST };
static HTTPMethod asked = HTTP_GET;
static const char *bars = "";
struct WebServer {
  WebServer(int) {}
  HTTPMethod method() const { return asked; }
  String arg(const char *name) const { return String(name[0] == 'f' ? bars : ""); }
  void sendHeader(const char *, const char *) {}
  void send(int, const char *, const String &body) { printf("%s\\n", body.c_str()); }
  void send_P(int, const char *, const char *) {}
};
`
