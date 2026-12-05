# Parts publishing

Status: host and keys set up, sixty-seven parts published · Owner: release · Updated: 2026-12-05

How the online parts library is hosted, who holds its signing keys, and how a
part is published. The transport contract (envelope, index payload, key
rotation) is in [part packages](../design/part-packages.md); which parts may be
published is in the [downloadable parts plan](../plans/downloadable-parts.md).

## Which releases can download parts

1.0.0 to 1.0.4 shipped with no trusted key and no host
(`TRUSTED_KEYS = []`, `PARTS_BASE_URL = ''`), with no runtime way to set
either, so they can never download a part. The first release that can is the
one after 1.0.4. The envelope and client are unchanged since 1.0.0.

## Manifest formats

Releases 1.0.0 to 1.0.5 read manifest format 1. They accept some facts and
then ignore them, so a part that depends on one is stamped format 2 and those
releases report it as "needs a newer app". The importer stamps the format from
the part's own facts (`required_manifest_version` in
`scripts/assets/import-part-assets.py`); nobody sets it by hand. The rules live
in `src/build/parts/manifest/manifestVersion.ts`, and the app refuses a
manifest stamped lower than they say. Format 2 so far means:

- a Trig/Echo distance sensor whose `echoVolts` is 3.6 or less (format-1
  releases divide every Echo line);
- a part that ships on an I2C address other than the one a format-1 node
  starts on, while also listing that address.

A part that needs neither stays at format 1 and reaches every release that can
download. A new part type or chip needs no rule: the type registry of an older
release already refuses it.

## Host

- **Bucket:** Cloudflare R2 `design-studio-parts`, on the same Cloudflare
  account as the website.
- **Public URL:** `https://parts.designstudioforfastled.com/`, a custom domain on
  the bucket. The app's `PARTS_BASE_URL` (`src/build/parts/remote/trustedKeys.ts`)
  points here.
- **CORS:** `GET` and `HEAD` from any origin, max age 86,400 s. The data is
  public and signed, so the origin is not a trust boundary.
- **Layout:** `index.json`, `packages/<partId>@<revision>.json` and
  `renders/<partId>@<revision>.webp`, exactly as `sign.mjs index` writes them.
- **Cost:** inside R2's free tier (10 GB stored, 10 million reads a month, no
  egress fees). The Cloudflare cache in front of the custom domain takes most
  repeat reads.

## Signing keys

| Key id | Role | Private key |
| --- | --- | --- |
| `dsf-parts-1` | Signs every index and package | `C:\Users\User\Documents\Design Studio signing keys\dsf-parts-1.pem`, plus a copy in the password manager |
| `dsf-parts-2` | Cold backup; signs only to recover from losing `dsf-parts-1` | `dsf-parts-2-backup.pem` in the password manager and on offline storage, apart from the primary |

The app trusts both public keys. Neither private key is ever committed, copied
into the repository (`sign.mjs keygen` refuses any repository path outside
`tmp/`), or given to an agent to read.

**If `dsf-parts-1` is lost or leaked:** generate a successor
(`sign.mjs keygen`), then publish an index signed by `dsf-parts-2` and the
successor that announces the successor and retires `dsf-parts-1`:

```powershell
node scripts/parts/sign.mjs index <manifests-dir> --out-dir <dir> --key <backup.pem> --key-id dsf-parts-2 --key <new.pem> --key-id <new-id> --announce-add <new-id>=<publicKey> --announce-retire dsf-parts-1
```

Apps learn the change on their next index fetch. Add the successor to
`TRUSTED_KEYS` in the next release so fresh installs trust it from the start.

## Publish a part

Only manifests at `reviewed` or `bench` verification are published.

A published part that is not bundled with the app keeps its overlay in
`src/build/parts/library/<part-id>.json` (the bundled parts' overlays are in
`overlays/`), and its model, render and `part.json` in the asset workspace
like any other part. The normal import leaves it out of the app's catalogue.

1. Build the folder of published manifests. It holds every library part, not
   just the new one, because republishing rebuilds the whole index:

   ```powershell
   python scripts/assets/import-part-assets.py --library tmp/parts-library "C:/Users/User/Desktop/Blender Assets/Parts"
   ```

   This writes each part's manifest and `.webp` and a copy of
   `categories.json`, and refuses a part that is not `reviewed` or `bench`.
   A render must be at most 2048 px a side and 2 MiB, a package at most
   1 MiB: released apps cannot change those limits, and `sign.mjs` refuses
   anything past them.
   `reviewed` means every fact and the render were checked against the
   maker's pages and datasheets. Steve does not own most library parts, so
   that is a desk check, done by an agent reading the sources independently
   of the drafter (Steve's decision, 2026-12-05). A fact no source settles
   keeps its best-supported value and the part's wiring note says so.
2. Build and sign the site:

   ```powershell
   node scripts/parts/sign.mjs index tmp/parts-library --out-dir tmp/parts-site --key "C:\Users\User\Documents\Design Studio signing keys\dsf-parts-1.pem" --key-id dsf-parts-1
   ```

3. Upload packages and renders first, then the index, so the index never names
   a file that is not there yet. Run the uploads from the website checkout,
   which has wrangler. Package and render names carry the revision, so they are
   immutable:

   ```powershell
   npx wrangler r2 object put design-studio-parts/packages/<partId>@<revision>.json --file <path> --content-type application/json --cache-control "public, max-age=31536000, immutable" --remote
   ```

   ```powershell
   npx wrangler r2 object put design-studio-parts/renders/<partId>@<revision>.webp --file <path> --content-type image/webp --cache-control "public, max-age=31536000, immutable" --remote
   ```

   ```powershell
   npx wrangler r2 object put design-studio-parts/index.json --file tmp/parts-site/index.json --content-type application/json --cache-control "public, max-age=300" --remote
   ```

4. Check that `https://parts.designstudioforfastled.com/index.json` serves the
   new index, and that the part shows under **Online parts library** in the
   Hardware shelf search.

## Published parts

| Part | Revision | Published | Notes |
| --- | --- | --- | --- |
| `hub75-panel-64x32-p4` | 1 | 2026-11-30 | HUB75 panel, 64 × 32 P4. The first part, published to test a download end to end. |
| `hub75-panel-64x32-p3` | 1 | 2026-12-01 | HUB75 panel, 64 × 32 P3, 1/16 scan. |
| `hub75-panel-64x32-p5` | 1 | 2026-12-01 | HUB75 panel, 64 × 32 P5, 1/16 scan. |
| `hub75-panel-64x64-p2-5` | 1 | 2026-12-01 | HUB75 panel, 64 × 64 P2.5, 1/32 scan (E line). |
| `hub75-panel-64x64-p3` | 1 | 2026-12-01 | HUB75 panel, 64 × 64 P3, 1/32 scan (E line). |
| `hub75-panel-32x32-p4` | 1 | 2026-12-01 | HUB75 panel, 32 × 32 P4, 1/16 scan. |
| `hub75-panel-32x32-p6` | 1 | 2026-12-01 | HUB75 panel, 32 × 32 P6, 1/16 scan. |
| `sk6812-rgbw-strip-30` | 1 | 2026-12-01 | SK6812 RGBW strip, 30 LEDs/m. |
| `sk6812-rgbw-strip-144` | 1 | 2026-12-01 | SK6812 RGBW strip, 144 LEDs/m. |
| `mean-well-lrs-100-5` | 1 | 2026-12-01 | Mean Well LRS-100-5, 5 V 18 A, full-range input. |
| `mean-well-lrs-100-12` | 1 | 2026-12-01 | Mean Well LRS-100-12, 12 V 8.5 A, full-range input. |
| `mean-well-lrs-150-12` | 1 | 2026-12-01 | Mean Well LRS-150-12, 12 V 12.5 A. |
| `mean-well-lrs-200-5` | 2 | 2026-12-01 | Mean Well LRS-200-5, 5 V 40 A. Revision 1 had a 2226 px render and showed no picture; see below. |
| `mean-well-lrs-200-12` | 2 | 2026-12-01 | Mean Well LRS-200-12, 12 V 17 A. As the LRS-200-5. |
| `ws2815-strip-30` | 1 | 2026-12-01 | WS2815 strip, 30 LEDs/m, 12 V. |
| `ws2811-strip-12v-30` | 1 | 2026-12-01 | WS2811 12 V strip, 30 LEDs/m, three LEDs a pixel. |
| `sk6812-rgbw-ring-12` | 1 | 2026-12-01 | Adafruit NeoPixel RGBW ring, 12 pixels. |
| `sk6812-rgbw-ring-16` | 1 | 2026-12-01 | Adafruit NeoPixel RGBW ring, 16 pixels. |
| `sk6812-rgbw-ring-24` | 1 | 2026-12-01 | Adafruit NeoPixel RGBW ring, 24 pixels. |
| `mean-well-lrs-50-5` | 1 | 2026-12-01 | Mean Well LRS-50-5, 5 V 10 A, full-range input. |
| `mean-well-lrs-50-12` | 1 | 2026-12-01 | Mean Well LRS-50-12, 12 V 4.2 A, full-range input. |
| `mean-well-lrs-75-5` | 1 | 2026-12-01 | Mean Well LRS-75-5, 5 V 14 A, full-range input. |
| `mean-well-lrs-75-12` | 1 | 2026-12-01 | Mean Well LRS-75-12, 12 V 6 A, full-range input. |
| `membrane-keypad-3x4` | 1 | 2026-12-01 | Adafruit 419 membrane keypad, 3 x 4. |
| `membrane-keypad-1x4` | 1 | 2026-12-01 | Adafruit 1332 membrane keypad, 1 x 4; pins R1, C2, C1, C4, C3. |
| `gy-302-bh1750-light-sensor` | 1 | 2026-12-01 | GY-302 BH1750 light sensor module; pins ADDR, SDA, SCL, GND, VCC from the sensor side. |
| `neopixel-stick-8-rgbw` | 1 | 2026-12-01 | Adafruit NeoPixel RGBW Stick, 8 pixels (2867-2869). |
| `neopixel-jewel-7-rgbw` | 1 | 2026-12-01 | Adafruit NeoPixel RGBW Jewel, 7 pixels (2858-2860). |
| `adafruit-mini-pir-4871` | 1 | 2026-12-01 | Adafruit mini PIR (AM312 class), 3.3 V output; pins GND, OUT, VIN. |
| `adafruit-16mm-illuminated-pushbutton` | 1 | 2026-12-05 | Adafruit 16 mm illuminated pushbutton, red (1439). Needs the next release. |
| `adafruit-ads1115-adc` | 1 | 2026-12-05 | Adafruit ADS1115 16-bit ADC breakout (STEMMA QT). Needs the next release. |
| `adafruit-aht20-environment-sensor` | 1 | 2026-12-05 | Adafruit AHT20 temperature and humidity sensor breakout (STEMMA QT). Needs the next release. |
| `adafruit-bmp280-pressure-sensor` | 1 | 2026-12-05 | Adafruit BMP280 pressure sensor breakout (STEMMA QT). Needs the next release. |
| `adafruit-cap1188-touch-sensor` | 1 | 2026-12-05 | Adafruit CAP1188 8-key touch sensor. Needs the next release. |
| `adafruit-ds1307-rtc` | 1 | 2026-12-05 | Adafruit DS1307 real-time clock (3296). Needs the next release. |
| `adafruit-ht16k33-7segment-056` | 1 | 2026-12-05 | Adafruit 0.56" 4-digit 7-segment display with HT16K33 I2C backpack (878). Needs the next release. |
| `adafruit-ina260-power-monitor` | 1 | 2026-12-05 | Adafruit INA260 power monitor. Needs the next release. |
| `adafruit-lis3dh-accelerometer` | 1 | 2026-12-05 | Adafruit LIS3DH triple-axis accelerometer (2809). Needs the next release. |
| `adafruit-lsm6ds3trc-imu` | 1 | 2026-12-05 | Adafruit LSM6DS3TR-C 6-DoF IMU (4503). Needs the next release. |
| `adafruit-mcp23017-gpio-expander` | 1 | 2026-12-05 | Adafruit MCP23017 I2C GPIO expander breakout (STEMMA QT). Needs the next release. |
| `adafruit-pcf8523-rtc` | 1 | 2026-12-05 | Adafruit PCF8523 real-time clock (3295). Needs the next release. |
| `adafruit-sht31d-environment-sensor` | 1 | 2026-12-05 | Adafruit SHT31-D temperature and humidity sensor breakout (STEMMA QT). Needs the next release. |
| `adafruit-sht40-environment-sensor` | 1 | 2026-12-05 | Adafruit SHT40 temperature and humidity sensor breakout (STEMMA QT). Needs the next release. |
| `adafruit-tca9548a-i2c-multiplexer` | 1 | 2026-12-05 | Adafruit TCA9548A 1-to-8 I2C multiplexer breakout. Needs the next release. |
| `adafruit-tsl2591-light-sensor` | 1 | 2026-12-05 | Adafruit TSL2591 light sensor breakout (STEMMA QT). Needs the next release. |
| `adafruit-veml7700-light-sensor` | 1 | 2026-12-05 | Adafruit VEML7700 lux sensor breakout (STEMMA QT). Needs the next release. |
| `adafruit-vl53l4cd-distance-sensor` | 1 | 2026-12-05 | Adafruit VL53L4CD distance sensor. Needs the next release. |
| `arcade-button-30mm` | 1 | 2026-12-05 | 30 mm arcade button with LED, red (Adafruit 3489). Needs the next release. |
| `dht11-module` | 1 | 2026-12-05 | DHT11 temperature and humidity module (3-pin, blue). Needs the next release. |
| `dht22-am2302-module` | 1 | 2026-12-05 | DHT22 / AM2302 temperature and humidity module (3-pin). Needs the next release. |
| `gc9a01-tft-128-240x240-round` | 1 | 2026-12-05 | GC9A01 1.28-inch 240x240 round TFT. Needs the next release. |
| `gy-bme280-environment-sensor` | 1 | 2026-12-05 | GY-BME280 environment sensor module. Needs the next release. |
| `ky-040-rotary-encoder-module` | 1 | 2026-12-05 | KY-040 rotary encoder module. |
| `mean-well-lrs-150-24` | 1 | 2026-12-05 | Mean Well LRS-150-24 power supply (24 V 6.5 A). |
| `panel-potentiometer-10k-linear` | 1 | 2026-12-05 | 10 kOhm linear panel-mount potentiometer (Adafruit 562). Needs the next release. |
| `pcf8563-rtc-module` | 1 | 2026-12-05 | PCF8563 RTC module (CR1220). Needs the next release. |
| `pcf8574-io-expander-module` | 1 | 2026-12-05 | PCF8574 IO expansion board (generic blue, 48 x 16 mm). Needs the next release. |
| `pwm-strip-12v-rgb-5050-30` | 1 | 2026-12-05 | 12 V RGB 5050 strip — 3 LEDs at 30 LEDs/m. Needs the next release. |
| `pwm-strip-12v-white-2835-60` | 1 | 2026-12-05 | 12 V single-colour 2835 strip — 3 LEDs at 60 LEDs/m. Needs the next release. |
| `slide-potentiometer-10k` | 1 | 2026-12-05 | 10 kOhm linear slide potentiometer, 75 mm (Adafruit 4219). Needs the next release. |
| `sparkfun-hc-sr04-33` | 1 | 2026-12-05 | SparkFun 3.3 V ultrasonic distance sensor (HC-SR04-33). Needs the next release. |
| `ssd1306-oled-091-128x32-i2c` | 1 | 2026-12-05 | SSD1306 0.91-inch 128x32 OLED I2C (4-pin). |
| `ssd1309-oled-242-128x64` | 1 | 2026-12-05 | SSD1309 2.42-inch 128x64 OLED (7-pin SPI). Needs the next release. |
| `st7735-tft-18-128x160` | 1 | 2026-12-05 | ST7735S 1.8-inch 128x160 TFT (red PCB, SD slot). Needs the next release. |
| `tactile-switch-12mm` | 1 | 2026-12-05 | 12 mm tactile push switch (Adafruit 1119). Needs the next release. |
| `ws2811-cob-strip-24v` | 1 | 2026-12-05 | WS2811 24 V COB strip — 1 pixel at 10 pixels/m. Needs the next release. |
| `ws2814-cob-strip-24v-rgbw` | 1 | 2026-12-05 | WS2814 24 V RGBW COB strip — 1 pixel at 14 pixels/m. Needs the next release. |

The live index on 2026-11-30 is signed by `dsf-parts-1`; the three uploaded
files were fetched back and matched the signed site by SHA-256.
Steve downloaded the part from the Hardware shelf of a desktop build of
`main` and placed it on the bench on 2026-11-30. Not covered by that test:
reopening the project offline, a share link, and a revision update.

The 2026-12-01 batch was drafted from Adafruit and Waveshare product pages
(each overlay names them) and rendered by the asset workspace's
`generate_led_outputs.py`, then passed the even-lighting pass; Steve reviewed
the renders and facts the same day. The republished `hub75-panel-64x32-p4@1`
package and render were byte-identical to the live copies, so they were not
uploaded again. Every package and render was fetched back and matched the
signed site by SHA-256, and the app's own parts client loaded the live index
and verified all nine packages and renders. No part of this batch has been
downloaded into a running app yet.

The five Mean Well LRS supplies followed the same day, drafted from Mean
Well's specification sheets (their overlays name them) and rendered by the
asset workspace's `generate_lrs_mesh_supplies.py`. The LRS-100 and LRS-150
sheets give inrush at 230 VAC only, so their manifests repeat that figure at
115 VAC rather than let the AC plan scale it down. The LRS-200 pair was first
published at revision 1 with 1200 × 2226 px renders: every released client
drops a picture over 2048 px a side (`MAX_RENDER_PX`), so those parts loaded
with none. They were re-rendered at 1104 × 2047 px and published as revision
2 within minutes; the revision 1 files stay on the host, unnamed by the index.
`sign.mjs` now refuses a render or package past the client's limits.

The WS2815 and WS2811 30 LEDs/m strips and the three RGBW rings followed the
same day. The strips were drafted from SuperLightingLED and Derun pages and a
Derun datasheet, the rings from Adafruit's product pages. They were rendered by
`generate_12v_led_outputs.py` and `generate_led_outputs.py`, with the rings
passed through the even-lighting pass, and Steve reviewed them the same day.
Sellers disagree on the WS2811 strip's current: Derun gives 7.2 W/m and
SuperLightingLED 45 W per 5 m, so the manifest takes the higher figure, 75 mA a
pixel. The fourteen earlier parts re-signed byte-identical and were not
uploaded again. Every file was fetched back and matched by SHA-256, and the
app's parts client verified all nineteen packages and renders.

**Do not fetch a package or render before uploading it.** A hash check run
before this batch's upload made Cloudflare cache a 404 for each new render.
The header allowed four hours, and the parts client briefly reported those
renders as unreachable. Here the 404s cleared within minutes, but the next
one may not. Compare only files the live index already names, and fetch new
files only after they are uploaded.

The LRS-50 and LRS-75 supplies followed the same day, measured from Mean
Well's specification sheets (cases 239A and 240A, rendered at 400 dpi) and
rendered by `generate_lrs_mesh_supplies.py`; Steve reviewed them. They have a
5-way block, with one terminal for each output polarity. The case drawings
show no LED or V.ADJ trimmer, so both are placed beyond the last terminal, as
the product photograph and the LRS-100 have them. Inrush is given at 230 VAC
only and is repeated at 115 VAC, as for the LRS-100. Only the 19 parts already
live were fetched for comparison, and all were byte-identical. The new files were
fetched only after upload, and the app's parts client verified all
twenty-three.

Adafruit's two membrane keypads followed the same day: the 3 x 4 (product 419)
and the 1 x 4 (product 1332). Their pin orders were read off the pinout images in
Adafruit's Matrix Keypad guide, and the 1 x 4's lines are not in key order. Both
were rendered by `generate_membrane_keypads.py` and reviewed by Steve. Before
publishing, each was registered as a downloaded part in a test: the keypad type
offered it with its own row, column and key counts, and the firmware scanned its
grid. A generic TTP223 touch module was dropped because sellers disagree on its
size, pin order and jumpers. A potentiometer or push button could not be
published then: neither node had a part type.

The GY-302 BH1750 module followed the same day. It was measured off the
straight-on photographs in Handson Technology's datasheet, rendered by
`generate_generic_i2c_modules.py` and reviewed by Steve. As a downloaded part
it wired SCL and SDA to its own pads and was addressed at 0x23. The
GY-BME280 is drafted but held. A placed node keeps the default part's I2C
address (0x77), and that board answers on 0x76 (fixed in 1.1.0; see
[manifest formats](#manifest-formats)). The generic INA219
was dropped as a copy of Adafruit's bundled board. A `vite-node` run of the
live check once hung after printing; run it under `timeout`.

Adafruit's RGBW NeoPixel Stick and Jewel followed the same day. Their product
photographs show the RGB boards (the Jewel's turned a quarter turn), so the RGB
boards' measured geometry and the Jewel's pixel positions were reused with
SK6812 RGBW packages, and Steve reviewed them. As downloaded parts each stamped
the LED output exactly as its RGB twin, apart from the chipset. The Jewel's
ring order still awaits the bench check recorded for the RGB Jewel.

Adafruit's mini PIR (4871) followed the same day. It was measured off Adafruit's
straight-on photograph with a quarter for scale, rendered by
`generate_library_motion_distance.py` and reviewed by Steve. SparkFun's 3.3 V
HC-SR04 (SEN-24049) is drafted but held. The Build Diagram divides every
Trig/Echo sensor's Echo and ignores the part's `echoVolts`, so a 3.3 V Echo
would drop below an ESP32's input-high level (fixed in 1.1.0; see
[manifest formats](#manifest-formats)). The VS1838B, a
0.56-inch TM1637 and a two-colour 0.96-inch OLED were left out. The
VS1838B's pin order is documented both ways. The TM1637's size and pin order
vary by maker. The OLED duplicates the bundled 4-pin SSD1306.

The asset workspace's 2026-12-03 batch of 36 parts, with the GY-BME280 and
SparkFun's 3.3 V HC-SR04, was published on 2026-12-05 as revision 1: 38 parts,
67 in all. Every part went to this library; none is bundled. Pads were
measured off each render's drilled holes. Buttons, the slide pot and the
strips have none, so their pads sit on the tab or lug terminals by eye.

Four agents checked every fact against the makers' pages and datasheets
before Steve's go. They corrected, among others: the AHT20 and SHT31-D have
no regulator; the TSL2591 has one address, 0x29; the TCA9548A's channel lines
have no pull-ups; the slide pot's two lugs are at the left end; the Omron
B3F joins legs 4-2 and 3-1; the PCF8563 needs 1.8 V for I2C. The PCF8574
module gained VCC, GND, SDA and SCL pads at its male end, so its I2C wires
can be drawn. Facts no source settles keep their best-supported value, and
the wiring note says so: lamp current and tab roles of both lit buttons, pot
lug direction, ST7735 tab variant, both 24 V COB strips' colour order and the
WS2814 COB pad layout, the PCF8574 port order and pull-ups, the PCF8563 and
DS1307 pull-ups, the DHT11 and DHT22 pull-up values, and GY-BME280 clones.
The PCF8574 render probably draws its A2/A1/A0 address labels in the wrong
order; no pad depends on them.

The app on `main` verified all 67 packages and renders from the live host,
and every uploaded file was fetched back and matched the signed site by
SHA-256. The 29 earlier parts re-signed byte-identical. Release 1.0.5 installs
the KY-040, the 0.91-inch SSD1306 and the LRS-150-24, and reports the other 35
as "needs a newer Design Studio". On 1.0.5 the KY-040's CLK and DT wires
land on the wrong pads, and the SSD1306's Clock layout drops its synced line;
the next release fixes both.
