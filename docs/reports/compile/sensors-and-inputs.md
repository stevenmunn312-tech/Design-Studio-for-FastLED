# Compile checks: sensors and inputs

Compile-only evidence for sensor and input nodes. Nothing here was flashed or run on a bench. Bench results are in [peripheral bench](../bench/peripheral-bench.md); support status is in the [support matrix](../../release/beta-support-matrix.md).

Shared setup for every section unless it says otherwise:

- **Fixtures** come from real Studio graphs, not hand-written sketches. `normal` is `generateCpp`, `slideshow` is `generateShowSketch` and `player` is `buildShowPlayer`. The `no-*` guard fixture holds an unrelated sketch (source hash `7285b779`) and proves it does not acquire the sensor's helper or `Wire`. Generation refuses a set whose helper, setup and read counts are not exactly as expected.
- **Toolchain:** arduino-cli 1.5.1, ESP32 core 3.3.11, FastLED 3.10.5, target `esp32:esp32:esp32` with the helper's `huge_app` partition (flash percentages use 3,145,728 bytes; rows with 1,310,720 used the default partition).
- **Runner:** `compile-presence-smoke.py` uses the helper's real `_compile_upload` path and never flashes. `backend/sketches/` is gitignored, so these tables are the durable result.
- **Run compiles one at a time.** They share one arduino-cli workspace per `--label`. Two at once, or a killed run, leave a truncated cached object that fails the next link with `ld: final link failed: file truncated`. Move the workspace's cache directory aside and rebuild. A new label's first run rebuilds FastLED and the core and takes several minutes.

## Light-sensor firmware compile checks

Each BH1750 fixture reads the sensor at 0x23 on SDA 21 / SCL 22, maps 0–1000 lux
to 0–1, and uses that value as LED brightness. The slideshow and player carry
the value through a `ControlMap`; the normal sketch wires it directly to the LED
output's exposed Brightness input. The `ldr` fixture wires an LDR's Level on
GPIO 34 to brightness, because the LDR's normal path gained a Lux local in the
same change. A fifth no-sensor fixture proves that an unrelated sketch does not
acquire the BH1750 helpers or `Wire`. Fixture generation refuses any set that
does not contain exactly one BH1750 helper, setup and read per sensor sketch,
and none in the LDR or guard.

| Fixture | Generator | Result |
| --- | --- | --- |
| `normal` | `generateCpp` | **Pass** |
| `slideshow` | `generateShowSketch` | **Pass** |
| `player` | `buildShowPlayer` | **Pass** |
| `ldr` | `generateCpp` | **Pass** |
| `no-sensor` | `generateCpp` | **Pass** |

**Reproduce:** `npm run gen:compile-fixtures -- light`, then `compile-presence-smoke.py arduino-cli backend/sketches/light-sensor-fixtures/<fixture>.ino --fqbn esp32:esp32:esp32 --tag esp32 --label light` for `normal`, `slideshow`, `player`, `ldr`, `no-sensor`.

The runner is shared with the [presence-sensor checks](#hlk-ld2410c-firmware-compile-checks);
`--label light` gives these fixtures their own arduino-cli workspace. It uses
the helper's real `_compile_upload` path and never flashes. It writes a log and
JSON report beside the generated sketch. `backend/sketches/` is gitignored, so
this page is the durable result.

### Results, 25 September 2026

Source hashes: `normal` `792f8885`, `slideshow` `b7111dc2`, `player`
`27345415`, `ldr` `9713bb46`, and `no-sensor` `7285b779`.

| Fixture | Result | Flash | RAM |
| --- | --- | --- | --- |
| normal | pass | 417,907 / 1,310,720 (31%) | 29,068 / 327,680 (8%) |
| slideshow | pass | 423,607 / 1,310,720 (32%) | 29,288 / 327,680 (8%) |
| player | pass | 1,101,615 / 1,310,720 (84%) | 46,048 / 327,680 (14%) |
| ldr | pass | 397,287 / 1,310,720 (30%) | 27,772 / 327,680 (8%) |
| no-sensor | pass | 391,095 / 1,310,720 (29%) | 27,668 / 327,680 (8%) |

The normal BH1750 graph adds 26,812 bytes of flash and 1,400 bytes of static RAM
over the no-sensor guard, most of it the `Wire` library. The LDR graph adds
6,192 bytes and 104 bytes. No generator or firmware repair was needed for any
path.

## BME280 environment-sensor compile checks

Each sensor fixture reads the Adafruit product-2652 BME280 at 0x77 on SDA 21 /
SCL 22 and maps 10–35 °C onto LED brightness. The slideshow and player carry
that value through a `ControlMap`. A fourth no-sensor fixture proves that an
unrelated sketch does not acquire the BME280 helper or `Wire`. Fixture
generation refuses any set that does not contain exactly one helper, begin and
read per sensor sketch, and none in the guard.

The first normal compile failed: the Arduino preprocessor hoists prototypes
for `_bmeBegin` and `_bmeMeasure` above the calibration struct, so those
signatures could not see `_Bme280Calibration`. `generateCpp`, the slideshow
generator and the player generator now forward-declare that struct with the
other hoisted-type declarations. No compensation or wiring change was needed
after that.

**Reproduce:** `npm run gen:compile-fixtures -- environment`, then `compile-presence-smoke.py arduino-cli backend/sketches/environment-sensor-fixtures/<fixture>.ino --fqbn esp32:esp32:esp32 --tag esp32 --label environment` for `normal`, `slideshow`, `player`, `no-sensor`.

### Results, 27 September 2026

Source hashes: `normal` `239c8dc6`, `slideshow` `a393b2be`, `player`
`337e06fe`, and `no-sensor` `7285b779`.

| Fixture | Result | Flash | RAM |
| --- | --- | --- | --- |
| normal | pass | 418,971 / 3,145,728 (13%) | 29,100 / 327,680 (8%) |
| slideshow | pass | 424,607 / 3,145,728 (13%) | 29,328 / 327,680 (8%) |
| player | pass | 1,103,207 / 3,145,728 (35%) | 46,088 / 327,680 (14%) |
| no-sensor | pass | 391,159 / 3,145,728 (12%) | 27,668 / 327,680 (8%) |

The normal environment graph uses 27,812 bytes more flash and 1,432 bytes more
static RAM than the no-sensor guard.

## Temperature-probe compile checks

Each sensor fixture reads a `TemperatureInput` on GPIO 4 and maps 10–35 °C onto
LED brightness. The slideshow and player carry that value through a
`ControlMap`. A fourth no-sensor fixture proves that an unrelated sketch does
not acquire the 1-Wire helper. Fixture generation refuses any set that does not
contain exactly one helper, start and read per sensor sketch, none in the
guard, and any `Wire`, `OneWire` or `DallasTemperature` include: the probe is
driven by the sketch's own bit-banged helper and needs no library.

The normal compile passed first time. No forward declaration was needed, unlike
the BME280, because the helper's signatures use only primitive types.

**Reproduce:** `npm run gen:compile-fixtures -- temperature`, then `compile-presence-smoke.py arduino-cli backend/sketches/temperature-sensor-fixtures/<fixture>.ino --fqbn esp32:esp32:esp32 --tag esp32 --label temperature` for `normal`, `slideshow`, `player`, `no-sensor`.

### Results, 30 September 2026

Source hashes: `normal` `9782e253`, `slideshow` `fb2496f1`, `player`
`1a1b76d9`, and `no-sensor` `7285b779`.

| Fixture | Result | Flash | RAM |
| --- | --- | --- | --- |
| normal | pass | 392,303 / 3,145,728 (12%) | 27,676 / 327,680 (8%) |
| slideshow | pass | 397,839 / 3,145,728 (12%) | 27,904 / 327,680 (8%) |
| player | pass | 1,081,403 / 3,145,728 (34%) | 44,664 / 327,680 (13%) |
| no-sensor | pass | 391,159 / 3,145,728 (12%) | 27,668 / 327,680 (8%) |

The normal temperature graph uses 1,144 bytes more flash and 8 bytes more static
RAM than the no-sensor guard.

## Grove Touch Sensor firmware compile checks

Each sensor fixture reads the Seeed Grove Touch Sensor's TTP223-BA6 output on
GPIO 21 as an active-high, actively driven signal. The normal graph wires
`touched` to the LED output's exposed Enabled input. The slideshow and player
carry it through `ControlMap` as `ledToggle`. A fourth no-touch fixture proves
that an unrelated sketch does not acquire the GPIO setup or read. Fixture
generation also refuses `INPUT_PULLUP`, protecting the electrical distinction
from a mechanical button.

**Reproduce:** `npm run gen:compile-fixtures -- touch-button`, then `compile-presence-smoke.py arduino-cli backend/sketches/touch-button-fixtures/<fixture>.ino --fqbn esp32:esp32:esp32 --tag esp32 --label touch-button` for `normal`, `slideshow`, `player`, `no-touch`.

### Results, 27 September 2026

Source hashes: `normal` `98b56c39`, `slideshow` `bedd7052`, `player`
`b136c148`, and `no-touch` `5ad484c4`.

| Fixture | Result | Flash | RAM |
| --- | --- | --- | --- |
| normal | pass | 391,291 / 3,145,728 (12%) | 27,668 / 327,680 (8%) |
| slideshow | pass | 397,319 / 3,145,728 (12%) | 27,912 / 327,680 (8%) |
| player | pass | 1,079,211 / 3,145,728 (34%) | 44,664 / 327,680 (13%) |
| no-touch | pass | 391,159 / 3,145,728 (12%) | 27,668 / 327,680 (8%) |

The normal touch graph adds 132 bytes of flash and no static RAM over the
no-touch guard. No generator or firmware repair was needed for any path.

## Touch-pad compile checks

Each fixture reads a `TouchPadInput` at address 0x5A on GPIO 21 and 22, with
thresholds 12 and 6, and maps the electrode index (0 to 11) onto LED brightness.
The slideshow and player carry that value through a `ControlMap`. A fourth
no-touchpad fixture proves that an unrelated sketch does not acquire the
driver. Fixture generation refuses any set that does not contain exactly one
register helper, one status read and one bus start per touch-pad sketch, none in
the guard, and any MPR121 library include: the chip is driven through its
registers over `Wire` and needs no library.

**Reproduce:** `npm run gen:compile-fixtures -- touchpad`, then `compile-presence-smoke.py arduino-cli backend/sketches/touchpad-fixtures/<fixture>.ino --fqbn esp32:esp32:esp32 --tag esp32 --label touchpad` for `normal`, `slideshow`, `player`, `no-touchpad`.

### Results, 1 October 2026

Source hashes: `normal` `0f357cbb`, `slideshow` `49eb9e4e`, `player`
`a4edc9ad`, and `no-touchpad` `7285b779`.

| Fixture | Result | Flash | RAM |
| --- | --- | --- | --- |
| normal | pass | 418,315 / 3,145,728 (13%) | 29,076 / 327,680 (8%) |
| slideshow | pass | 423,851 / 3,145,728 (13%) | 29,296 / 327,680 (8%) |
| player | pass | 1,103,479 / 3,145,728 (35%) | 46,056 / 327,680 (14%) |
| no-touchpad | pass | 391,159 / 3,145,728 (12%) | 27,668 / 327,680 (8%) |

The normal touch-pad graph uses 27,156 bytes more flash and 1,408 bytes more
static RAM than the no-touchpad guard. The `Wire` library the core links in for
any I2C part probably accounts for most of the flash, but that was not measured
separately.

## Keypad compile checks

Each fixture reads a `KeypadInput` with rows on GPIO 13, 14, 27 and 26 and
columns on GPIO 25, 33, 32 and 4, and maps the key index (0 to 15) onto LED
brightness. The slideshow and player carry that value through a `ControlMap`. A
fourth no-keypad fixture proves that an unrelated sketch does not acquire the scan
helper. Fixture generation refuses any set that does not contain exactly one
helper and one scan per keypad sketch, none in the guard, and any keypad, `Wire`
or I2C-expander include: a matrix scan is plain GPIO and needs no library.

**Reproduce:** `npm run gen:compile-fixtures -- keypad`, then `compile-presence-smoke.py arduino-cli backend/sketches/keypad-fixtures/<fixture>.ino --fqbn esp32:esp32:esp32 --tag esp32 --label keypad` for `normal`, `slideshow`, `player`, `no-keypad`.

### Results, 1 October 2026

Source hashes: `normal` `d54cb5f3`, `slideshow` `0a6262af`, `player`
`afd4ffe1`, and `no-keypad` `7285b779`.

| Fixture | Result | Flash | RAM |
| --- | --- | --- | --- |
| normal | pass | 391,923 / 3,145,728 (12%) | 27,684 / 327,680 (8%) |
| slideshow | pass | 397,487 / 3,145,728 (12%) | 27,896 / 327,680 (8%) |
| player | pass | 1,080,651 / 3,145,728 (34%) | 44,656 / 327,680 (13%) |
| no-keypad | pass | 391,159 / 3,145,728 (12%) | 27,668 / 327,680 (8%) |

The normal keypad graph uses 764 bytes more flash and 16 bytes more static RAM
than the no-keypad guard. The player figures equal the distance-sensor player
build exactly; the generated player sketch does contain the scan helper and the
log names the keypad build directory, and the equality is not explained.

## Motion-sensor compile checks

Each sensor fixture reads a `MotionVectorInput` at 0x68 on SDA GPIO 21 and SCL
GPIO 22 and maps the X acceleration (-1 to 1 g) onto LED brightness. The
slideshow and player carry that value through a `ControlMap`. A fourth no-sensor
fixture proves that an unrelated sketch does not acquire the MPU-6050 helper.
Fixture generation refuses any set that does not contain exactly one helper,
begin and read per sensor sketch, none in the guard, and any MPU or I2Cdev
library include: the sensor is driven by the sketch's own register helper over
`Wire` and needs no library.

**Reproduce:** `npm run gen:compile-fixtures -- motion`, then `compile-presence-smoke.py arduino-cli backend/sketches/motion-sensor-fixtures/<fixture>.ino --fqbn esp32:esp32:esp32 --tag esp32 --label motion` for `normal`, `slideshow`, `player`, `no-sensor`.

### Results, 1 October 2026

Source hashes: `normal` `7af7e8e5`, `slideshow` `eba2cdb0`, `player`
`268dd7c9`, and `no-sensor` `7285b779`.

| Fixture | Result | Flash | RAM |
| --- | --- | --- | --- |
| normal | pass | 418,267 / 3,145,728 (13%) | 29,100 / 327,680 (8%) |
| slideshow | pass | 423,983 / 3,145,728 (13%) | 29,304 / 327,680 (8%) |
| player | pass | 1,103,255 / 3,145,728 (35%) | 46,080 / 327,680 (14%) |
| no-sensor | pass | 391,159 / 3,145,728 (12%) | 27,668 / 327,680 (8%) |

The normal motion graph uses 27,108 bytes more flash and 1,432 bytes more static
RAM than the no-sensor guard, almost all of it the `Wire` I2C driver that any
I2C part pulls in.

## HLK-LD2410C firmware compile checks

Each sensor fixture reads an HLK-LD2410C on GPIO 18 through UART1 at 256000
baud, maps its 0–6 m distance to 0–1, and uses that value as LED brightness.
The slideshow and player carry the value through a `ControlMap`; the normal
sketch wires it directly to the LED output's exposed Brightness input. A
fourth no-sensor fixture proves that an unrelated sketch does not acquire the
parser or UART setup. Fixture generation refuses any set that does not contain
exactly one parser/setup pair per sensor sketch and none in the guard.

**Reproduce:** `npm run gen:compile-fixtures -- presence`, then `compile-presence-smoke.py arduino-cli backend/sketches/presence-sensor-fixtures/<fixture>.ino --fqbn esp32:esp32:esp32 --tag esp32` for `normal`, `slideshow`, `player`, `no-sensor`.

### Results, 24–25 September 2026

Source hashes: `normal` `b4748504`, `slideshow` `84c86517`, `player`
`b1816337`, and `no-sensor` `401d7057`.

| Fixture | Result | Flash | RAM |
| --- | --- | --- | --- |
| normal | pass | 405,851 / 1,310,720 (30%) | 27,748 / 327,680 (8%) |
| slideshow | pass | 411,315 / 1,310,720 (31%) | 27,968 / 327,680 (8%) |
| player | pass | 1,079,491 / 1,310,720 (82%) | 44,728 / 327,680 (13%) |
| no-sensor | pass | 391,091 / 1,310,720 (29%) | 27,668 / 327,680 (8%) |

The normal sensor graph adds 14,760 bytes of flash and 80 bytes of static RAM
over the no-sensor guard. No generator or firmware repair was needed for any
path.

## Joystick compile checks

Each fixture reads a `JoystickInput` with VRx on GPIO 32, VRy on GPIO 33 and SW
on GPIO 25, and maps the X axis (-1 to 1) onto LED brightness. The slideshow and
player carry that value through a `ControlMap`. A fourth no-sensor fixture
proves that an unrelated sketch does not acquire the axis helper. Fixture
generation refuses any set that does not contain exactly one helper and one X
read per joystick sketch, none in the guard, and any `Wire` or joystick library
include: the module is two ADC reads and a switch and needs no library.

**Reproduce:** `npm run gen:compile-fixtures -- joystick`, then `compile-presence-smoke.py arduino-cli backend/sketches/joystick-fixtures/<fixture>.ino --fqbn esp32:esp32:esp32 --tag esp32 --label joystick` for `normal`, `slideshow`, `player`, `no-sensor`.

### Results, 30 September 2026

Source hashes: `normal` `e356d641`, `slideshow` `1cfb817d`, `player`
`6012c9b3`, and `no-sensor` `7285b779`.

| Fixture | Result | Flash | RAM |
| --- | --- | --- | --- |
| normal | pass | 397,555 / 3,145,728 (12%) | 27,772 / 327,680 (8%) |
| slideshow | pass | 397,263 / 3,145,728 (12%) | 27,896 / 327,680 (8%) |
| player | pass | 1,086,367 / 3,145,728 (34%) | 44,752 / 327,680 (13%) |
| no-sensor | pass | 391,159 / 3,145,728 (12%) | 27,668 / 327,680 (8%) |

The normal joystick graph uses 6,396 bytes more flash and 104 bytes more static
RAM than the no-sensor guard, most of it the ADC driver and floating-point
support that `analogRead` and `fabsf` pull in.

## SR1230 bare-encoder compile checks

Each SR1230 fixture reads an `EncoderInput` with `partId`
`jaycar-sr1230-rotary-encoder`, A on GPIO 13, B on GPIO 14 and SW on GPIO 16,
Reset On Press on, and a saved `pullup: false`. The saved toggle is deliberate:
a bare encoder has no pull-ups of its own, so the sketch must still read all
three lines through `INPUT_PULLUP`.

- `normal` wires Position through Map Range (0 to 120 counts, 30 clicks) to
  LED brightness, and Pressed through Not to the output's Enabled.
- `slideshow` is the bench graph: Position into Player Controls' Pattern
  Selection and Pressed onto LED On / Off, driving a two-pattern Pattern
  Slideshow. Position reaches `_selUpdate` through `CtlDetent`.
- `module` is the `normal` graph with the encoder module instead (no `partId`,
  same pins), as the guard.

Fixture generation refuses any set where a sketch lacks `INPUT_PULLUP` on any
of the three pins, where an SR1230 sketch does not count each transition twice
(`_encTbl[...] * 2`), or where the module sketch does.

| Fixture | Generator | Result |
| --- | --- | --- |
| `normal` | `generateCpp` | **Pass** |
| `slideshow` | `generateShowSketch` | **Pass** |
| `module` | `generateCpp` | **Pass** |

**Reproduce:** `npm run gen:compile-fixtures -- encoder`, then `compile-presence-smoke.py arduino-cli backend/sketches/encoder-fixtures/<fixture>.ino --fqbn esp32:esp32:esp32 --tag esp32 --label encoder` for `normal`, `slideshow`, `module`.

Run the compiles one at a time. They share one arduino-cli workspace per label,
and two runs at once, or a run killed part-way, leave a truncated cached object
that fails the next link with `ld: final link failed: file truncated`.

### Results, 27 October 2026

Source hashes: `normal` `07bf6b45`, `slideshow` `700fad3b`, and `module`
`32447bb5`.

| Fixture | Result | Flash | RAM |
| --- | --- | --- | --- |
| normal | pass | 385,571 / 3,145,728 (12%) | 27,684 / 327,680 (8%) |
| slideshow | pass | 392,183 / 3,145,728 (12%) | 28,428 / 327,680 (8%) |
| module | pass | 385,563 / 3,145,728 (12%) | 27,684 / 327,680 (8%) |

The SR1230 sketch is 8 bytes of flash larger than the module's and uses the
same static RAM: the doubled count is one multiply in the decoder.

### What it does not cover

- **The board.** Nothing was flashed. One click moving pattern selection by one
  in both directions, and Position stepping by four per click, need the bench
  row the support matrix asks for.
- **The SD player sketch.** Its legacy control path (`ControlEncoder`) applies
  the same scale, but no player fixture was compiled here.
- **Other chips.** Only classic ESP32 was compiled.

## Distance-sensor compile checks

Each sensor fixture reads a `DistanceInput` on Trig GPIO 27 and Echo GPIO 26 and
maps 100 mm to 1.5 m onto LED brightness. The slideshow and player carry that
value through a `ControlMap`. A fourth no-sensor fixture proves that an
unrelated sketch does not acquire the ranging helper. Fixture generation refuses
any set that does not contain exactly one helper and one read per sensor sketch,
none in the guard, and any `Wire`, `NewPing` or `Ultrasonic` include: the sensor
is driven by the sketch's own trigger/echo helper and needs no library.

**Reproduce:** `npm run gen:compile-fixtures -- distance`, then `compile-presence-smoke.py arduino-cli backend/sketches/distance-sensor-fixtures/<fixture>.ino --fqbn esp32:esp32:esp32 --tag esp32 --label distance` for `normal`, `slideshow`, `player`, `no-sensor`.

### Results, 30 September 2026

Source hashes: `normal` `307c6c57`, `slideshow` `b74c512e`, `player`
`0237e847`, and `no-sensor` `7285b779`.

| Fixture | Result | Flash | RAM |
| --- | --- | --- | --- |
| normal | pass | 391,951 / 3,145,728 (12%) | 27,676 / 327,680 (8%) |
| slideshow | pass | 397,511 / 3,145,728 (12%) | 27,904 / 327,680 (8%) |
| player | pass | 1,080,651 / 3,145,728 (34%) | 44,656 / 327,680 (13%) |
| no-sensor | pass | 391,159 / 3,145,728 (12%) | 27,668 / 327,680 (8%) |

The normal distance graph uses 792 bytes more flash and 8 bytes more static RAM
than the no-sensor guard.

## VL53L0X compile checks

The fixtures come from real Studio graphs. Each reads a `DistanceInput` using the
Adafruit VL53L0X on GPIO 21 and 22 at 0x29, maps the distance (30 to 1200 mm)
onto LED brightness, and the slideshow and player carry that value through a
`ControlMap`. A fourth no-laser fixture proves that an unrelated sketch does not
acquire the library. Fixture generation refuses any set that does not contain
exactly one sensor object, one library include and one bus start per laser sketch,
and none in the guard.

Unlike the other I2C parts, the sensor is driven through Pololu's VL53L0X library,
pinned to 1.3.1 (`VL53L0X_VERSION`, mirrored by `_VL53L0X_VERSION` in the backend).
The library was installed with `arduino-cli lib install VL53L0X@1.3.1`.

**Reproduce:** `npm run gen:compile-fixtures -- vl53l0x`, then `compile-presence-smoke.py arduino-cli backend/sketches/vl53l0x-fixtures/<fixture>.ino --fqbn esp32:esp32:esp32 --tag esp32 --label touchpad` for `normal`, `slideshow`, `player`, `no-laser`.

The 1 October compiles used arduino-cli, which installs the library. On 8 October
the normal sketch also passed on fbuild, which vendors the pinned library from
GitHub; see [fbuild, 8 October 2026](#fbuild-8-october-2026-vl53l0x).

### Results, 1 October 2026

Source hashes: `normal` `8c1c6b94`, `slideshow` `b69c6b33`, `player` `d5d448ee`,
and `no-laser` `7285b779`.

| Fixture | Result | Flash | RAM |
| --- | --- | --- | --- |
| normal | pass | 421,955 / 3,145,728 (13%) | 29,108 / 327,680 (8%) |
| slideshow | pass | 427,679 / 3,145,728 (13%) | 29,328 / 327,680 (8%) |
| player | pass | 1,107,299 / 3,145,728 (35%) | 46,088 / 327,680 (14%) |
| no-laser | pass | 391,159 / 3,145,728 (12%) | 27,668 / 327,680 (8%) |

The normal laser graph uses 30,796 bytes more flash and 1,440 bytes more static
RAM than the no-laser guard.

### fbuild, 8 October 2026 (VL53L0X)

`normal` (`8c1c6b940422`, the same source as the table above) passed on fbuild 2.5.37
for `esp32:esp32:esp32` in a `compile-matrix.py` run. The helper vendored
Pololu VL53L0X 1.3.1 into fbuild's `lib/` and the build compiled it: 634,696 /
3,145,728 bytes flash (20%) and 29,010 / 327,680 bytes static RAM (9%). This
closes the fbuild vendoring path, which was covered only by tests before. The
slideshow and player sketches were not built on fbuild.

## VL53L1X compile checks

The fixtures come from real Studio graphs. Each reads a `DistanceInput` using the
Adafruit VL53L1X on GPIO 21 and 22 at 0x29, maps the distance (30 to 4000 mm) onto
LED brightness, and the slideshow and player carry that value through a `ControlMap`.
Fixture generation refuses any set that does not contain exactly one sensor object,
one library include and one bus start. The no-library guard is the one recorded in the
[VL53L0X checks](#vl53l0x-compile-checks): a sketch with no laser sensor is the same
sketch.

The sensor is driven through Pololu's VL53L1X library, pinned to 1.3.1
(`VL53L1X_VERSION`, mirrored by `_VL53L1X_VERSION` in the backend), installed with
`arduino-cli lib install VL53L1X@1.3.1`.

**Reproduce:** `npm run gen:compile-fixtures -- vl53l1x`, then `compile-presence-smoke.py arduino-cli backend/sketches/vl53l1x-fixtures/<fixture>.ino --fqbn esp32:esp32:esp32 --tag esp32 --label touchpad` for `normal`, `slideshow`, `player`.

The 1 October compiles used arduino-cli, which installs the library. On 8 October
the normal sketch also passed on fbuild, which vendors the pinned library from
GitHub; see [fbuild, 8 October 2026](#fbuild-8-october-2026-vl53l1x).

### Results, 1 October 2026

Source hashes: `normal` `5347b465`, `slideshow` `657683ce`, `player` `062eb43f`.

| Fixture | Result | Flash | RAM |
| --- | --- | --- | --- |
| normal | pass | 420,963 / 3,145,728 (13%) | 29,132 / 327,680 (8%) |
| slideshow | pass | 426,667 / 3,145,728 (13%) | 29,352 / 327,680 (8%) |
| player | pass | 1,106,223 / 3,145,728 (35%) | 46,112 / 327,680 (14%) |

The normal VL53L1X graph uses 29,804 bytes more flash and 1,464 bytes more static RAM
than the no-laser guard (391,159 and 27,668 bytes).

### fbuild, 8 October 2026 (VL53L1X)

`normal` (`5347b4650bb4`, the same source as the table above) passed on fbuild 2.5.37
for `esp32:esp32:esp32` in a `compile-matrix.py` run. The helper vendored
Pololu VL53L1X 1.3.1 into fbuild's `lib/` and the build compiled it: 633,948 /
3,145,728 bytes flash (20%) and 29,041 / 327,680 bytes static RAM (9%). This
closes the fbuild vendoring path, which was covered only by tests before. The
slideshow and player sketches were not built on fbuild.

## INA226 compile checks

The fixtures come from real Studio graphs. Each reads a `PowerMonitorInput`
whose watts dim an LED output through a Map Range. The INA226 is at 0x4A with
its overcurrent limit at 10 A. Fixture generation refuses any set that does not
contain exactly the expected driver helpers and one bus start, and any library
include: both chips are driven through their registers over `Wire`.

| Fixture | What it holds | Result |
| --- | --- | --- |
| `ina226` | one INA226 at 0x4A | **Pass** |
| `both` | an INA219 at 0x40 and an INA226 at 0x41 on one bus | **Pass** |
| `both-debug` | both monitors with Debug enabled, shared serial startup and diagnostic helper | **Pass** (6 October 2026) |

These compile fixtures cover the normal sketch generator. The slideshow and
SD-player paths, with an INA219 and an INA226 driving an OLED and the Power
Monitor custom screen, compiled on 7 October 2026 on classic ESP32 and
ESP32-S3 in the [custom-board compile checks](boards-and-links.md#custom-board-compile-checks).
The classic-ESP32 SD player needed the LVGL pool fix recorded there.

**Reproduce:** `npm run gen:compile-fixtures -- ina226`, then `compile-presence-smoke.py arduino-cli backend/sketches/ina226-fixtures/<fixture>.ino --fqbn esp32:esp32:esp32 --tag esp32 --label touchpad` for `ina226`, `both`; `compile-presence-smoke.py arduino-cli backend/sketches/ina226-fixtures/<fixture>.ino --fqbn esp32:esp32:esp32 --tag esp32 --label powerdebug` for `both-debug`.

### Results, 1 October 2026

Source hashes: `ina226` `ced516ca`, `both` `4665bcc8`.

| Fixture | Result | Flash | RAM |
| --- | --- | --- | --- |
| ina226 | pass | 418,043 / 3,145,728 (13%) | 29,060 / 327,680 (8%) |
| both | pass | 418,239 / 3,145,728 (13%) | 29,060 / 327,680 (8%) |

### Debug compile check, 6 October 2026

`both-debug` passed with the same ESP32 core and FastLED versions. Source hash:
`a0a54d0b`. Flash: 431,075 / 3,145,728 bytes (13%); RAM: 29,068 / 327,680
bytes (8%). This compiles setup configuration readback, I2C error reporting,
raw readings and per-node diagnostic timers. It does not verify physical
readings or wiring on a bench.

### INA219 Overcurrent compile check, 30 September 2026

The INA219's `Overcurrent` output and amps limit compiled for
`esp32:esp32:esp32` under arduino-cli: 417,791 bytes flash and 29,060 bytes
RAM. This result was first recorded only in the root todo; it moved here on
7 October 2026. The fixture name and source hash were not recorded.

## Home Assistant compile checks

The Home Assistant node's MQTT client is ESP-IDF's `mqtt_client.h`, which the
ESP32 core ships, so these sketches install no library. The three fixtures come
from `scripts/compile-fixtures/v1-variants.ts`, which seeds a broker for the
fixture's Board in the machine-local network settings: a host name, a user name
and a password that holds quotes and a backslash.

- `home-assistant` is a normal sketch (`generateCpp`) for a classic ESP32 that
  reads On, Brightness and Effect, so the discovery document offers brightness
  and a four-name effect list.
- `home-assistant-show` is a Pattern Slideshow (`generateShowSketch`) for an
  ESP32-S3 that reads Brightness through the control graph and has the light's
  Controls wired into the show. The show's two patterns are the effects, the
  show plays the one chosen and the light reports the one playing.
- `home-assistant-player` is the SD player (`buildShowPlayer`) for an ESP32-S3
  with the light's Controls wired into its Music Player, to the same end.

Generation refuses the set unless the first sketch holds the include, the
seeded broker's host name and the `effect/set` command. The second must hold
the include, the client's start in `loop()`, the `brightness/set` command, the
two pattern names, the choice taken once a pass and put on the show's cursor,
the report to the light and the task that publishes it. The third must hold
the same link on the player's cursor.

**Reproduce:** `npm run gen:compile-fixtures -- v1-variants`, then
`python scripts/compile-fixtures/compile-matrix.py --only v1-variants/home-assistant --every --engine all --no-generate`.

### Results, 28 December 2026

All three sketches passed on both engines in one `compile-matrix.py` run of six
legs: arduino-cli 1.5.1 with ESP32 core 3.3.12, and fbuild 2.5.61 with
platform-espressif32 55.03.312-1 (esp32-arduino 3.3.12, ESP-IDF 5.5.5). FastLED
3.10.10 and the `huge_app` partition on both.

| Leg | Engine | Result | Flash | RAM | Source |
| --- | --- | --- | --- | --- | --- |
| `v1-variants/home-assistant@esp32` | arduino-cli | pass | 1,035,151 / 3,145,728 (32%) | 49,640 / 327,680 (15%) | `f2cc099394c6` |
| `v1-variants/home-assistant@esp32` | fbuild | pass | 1,046,999 / 3,145,728 (33%) | 49,797 / 327,680 (15%) | `f2cc099394c6` |
| `v1-variants/home-assistant-show@esp32s3` | arduino-cli | pass | 1,007,523 / 3,145,728 (32%) | 51,628 / 327,680 (15%) | `18d158c51670` |
| `v1-variants/home-assistant-show@esp32s3` | fbuild | pass | 1,027,410 / 3,145,728 (33%) | 51,589 / 327,680 (16%) | `18d158c51670` |
| `v1-variants/home-assistant-player@esp32s3` | arduino-cli | pass | 1,417,627 / 3,145,728 (45%) | 59,644 / 327,680 (18%) | `1fe513ca621c` |
| `v1-variants/home-assistant-player@esp32s3` | fbuild | pass | 1,415,578 / 3,145,728 (45%) | 59,423 / 327,680 (18%) | `1fe513ca621c` |

Against the build of `home-assistant-show` from earlier the same day, which read
Brightness only (`a63a731cb9ae`), the link with the show adds 732 bytes of flash
and 32 bytes of RAM on arduino-cli, and 676 and 20 on fbuild. The 4,096-byte
stack of the task that reports the pattern is taken from the heap when the
client starts, so it is not in the RAM column.

### ESP32 core 2.0.17 syntax check, 28 December 2026

The client fills `esp_mqtt_client_config_t` in one of two layouts, chosen by
`ESP_ARDUINO_VERSION_MAJOR`: nested for ESP-IDF 5 (core 3) and flat for
ESP-IDF 4.4 (core 2). The builds above compile the nested one. For the flat
one, the client emitted into each of the three sketches, from its effect names
to its instance, was parsed with core 2.0.17's own `xtensa-esp32-elf-g++` 8.4.0
and include list under `-fsyntax-only -Wall -Wextra`: no diagnostics. That
includes the task that reports a show's pattern and the choice a show takes.
The same unit with the nested layout forced fails with "no member named
'broker'", which shows the flat branch was the one read. This is a parse of one
unit, not a link of a whole sketch on core 2.

### What it does not cover

- **A broker.** Nothing here connected to one. The host tests
  `src/codegen/peripherals/__tests__/homeAssistantCpp.test.ts` and
  `homeAssistantShow.test.ts` beside it compile the emitted client against a
  stand-in `mqtt_client.h` and check every publish and every command it accepts
  or refuses, for each link a light can have with a show.
- **Sequence order.** Both show fixtures play in an order that takes a choice.
  A light that only follows a Sequence, and Player Controls' pattern steps in an
  SD player Sequence, are held by the host tests and were not built for a board.
