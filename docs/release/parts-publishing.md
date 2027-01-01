# Parts publishing

Runbook for the online parts library: where it is hosted, who holds its signing
keys, and how a part is published. The transport contract (envelope, index
payload, key rotation) is in the [parts library](../design/parts-library.md#transport).
One hundred and forty-eight parts are published (last published 2026-12-29); the live
`index.json` is the list.

## Which releases can download parts

1.0.0 to 1.0.4 shipped with no trusted key and no host (`TRUSTED_KEYS = []`,
`PARTS_BASE_URL = ''`) and no runtime way to set either, so they can never
download a part. 1.0.5 is the first that can. 1.0.5 reads manifest format 1; it
installs the format-1 parts and reports the rest as "needs a newer Design
Studio". 1.1.0 and 1.2.0 read format 2, and 1.3.0 reads format 3.

## Manifest formats

Format-1 releases accept some facts and then ignore them, so a part that depends
on one is stamped format 2 and format-1 releases refuse it. The importer stamps
the format from the part's own facts (`required_manifest_version` in
`scripts/assets/import-part-assets.py`); nobody sets it by hand. The rules are
`requiredManifestVersion` in `src/build/parts/manifest/manifestVersion.ts`, and
the app refuses a manifest stamped lower than they say. Each rule names one fact
an earlier release drops: a rail above 12 V, a new block (`pwmLedLoad`,
`dmxFixture`, `touchElectrode`, the expander, ADC and multiplexer blocks), a
sensor block missing a range format 1 required, a round panel, a differential
analog sensor, an Echo line at 3.6 V or less, or a default I2C address that is
not the one a format-1 node starts on. A part that needs none of these stays at
format 1 and reaches every release that can download. Format 3 has one rule: an
LED product of the APA102 family, whose clock line earlier releases do not plan
in the Build Diagram. A new part type or chip
needs no rule: an older release's type registry already refuses it.

## Host

- **Bucket:** Cloudflare R2 `design-studio-parts`, on the website's Cloudflare
  account.
- **Public URL:** `https://parts.designstudioforfastled.com/`, a custom domain on
  the bucket. `PARTS_BASE_URL` in `src/build/parts/remote/trustedKeys.ts` points
  here.
- **CORS:** `GET` and `HEAD` from any origin, max age 86,400 s. The data is
  public and signed, so the origin is not a trust boundary.
- **Layout:** `index.json`, `packages/<partId>@<revision>.json` and
  `renders/<partId>@<revision>.webp`, as `sign.mjs index` writes them.
- **Cost:** inside R2's free tier (10 GB stored, 10 million reads a month, no
  egress fees). The Cloudflare cache takes most repeat reads.

## Signing keys

| Key id | Role | Private key |
| --- | --- | --- |
| `dsf-parts-1` | Signs every index and package | `C:\Users\User\Documents\Design Studio signing keys\dsf-parts-1.pem`, plus a copy in the password manager |
| `dsf-parts-2` | Cold backup; signs only to recover from losing `dsf-parts-1` | `dsf-parts-2-backup.pem` in the password manager and on offline storage, apart from the primary |

The app trusts both public keys. Neither private key is ever committed, copied
into the repository (`sign.mjs keygen` refuses any repository path outside
`tmp/`), or given to an agent to read.

**If `dsf-parts-1` is lost or leaked:** generate a successor (`sign.mjs keygen`),
then publish an index signed by `dsf-parts-2` and the successor that announces
the successor and retires `dsf-parts-1`:

```powershell
node scripts/parts/sign.mjs index <manifests-dir> --out-dir <dir> --key <backup.pem> --key-id dsf-parts-2 --key <new.pem> --key-id <new-id> --announce-add <new-id>=<publicKey> --announce-retire dsf-parts-1
```

Apps learn the change on their next index fetch. Add the successor to
`TRUSTED_KEYS` in the next release so fresh installs trust it from the start.

## Publish a part

Only manifests at `reviewed` or `bench` verification are published. A published
part that is not bundled keeps its overlay in `src/build/parts/library/<part-id>.json`
(bundled overlays are in `overlays/`), and its model, render and `part.json` in
the asset workspace like any other part. The normal import leaves it out of the
app's catalogue.

`reviewed` means every fact and the render were checked against the maker's pages
and datasheets. Steve does not own most library parts, so that is a desk check by
an agent reading the sources independently of the drafter (decided 2026-12-05). A
fact no source settles keeps its best-supported value and the part's wiring note
says so.

1. Build the folder of published manifests. It holds every library part, not
   just the new one, because republishing rebuilds the whole index:

   ```powershell
   python scripts/assets/import-part-assets.py --library tmp/parts-library "C:/Users/User/Desktop/Blender Assets/Parts"
   ```

   This writes each part's manifest and `.webp` and a copy of `categories.json`,
   and refuses a part that is not `reviewed` or `bench`. A render must be at most
   2048 px a side and 2 MiB, a package at most 1 MiB: released apps cannot change
   those limits (an over-limit render loads the part with no picture), and
   `sign.mjs` refuses anything past them.
2. Build and sign the site:

   ```powershell
   node scripts/parts/sign.mjs index tmp/parts-library --out-dir tmp/parts-site --key "C:\Users\User\Documents\Design Studio signing keys\dsf-parts-1.pem" --key-id dsf-parts-1
   ```

3. Upload packages and renders first, then the index, so the index never names a
   file that is not there yet. Run the uploads from the website checkout, which
   has wrangler. Package and render names carry the revision, so they are
   immutable:

   ```powershell
   npx wrangler r2 object put design-studio-parts/packages/<partId>@<revision>.json --file <path> --content-type application/json --cache-control "public, max-age=31536000, immutable" --remote
   npx wrangler r2 object put design-studio-parts/renders/<partId>@<revision>.webp --file <path> --content-type image/webp --cache-control "public, max-age=31536000, immutable" --remote
   npx wrangler r2 object put design-studio-parts/index.json --file tmp/parts-site/index.json --content-type application/json --cache-control "public, max-age=300" --remote
   ```

4. Check that `https://parts.designstudioforfastled.com/index.json` serves the new
   index and that the part shows under **Online parts library** in the Hardware
   shelf search. Fetch each uploaded file back and compare its SHA-256 with the
   signed site.

**Do not fetch a package or render before uploading it.** A hash check run before
upload makes Cloudflare cache a 404 for each new file (the header allowed four
hours), and the parts client reports those renders as unreachable. Compare only
files the live index already names, and fetch new files only after they are
uploaded. Re-signed packages that are byte-identical to the live copies are not
uploaded again.

A part found wrong is republished as a new revision. The old revision's files
stay on the host, unnamed by the index. Run `vite-node` live checks under
`timeout`: one hung after printing.

## Evidence for published parts

- **Download test.** On 2026-11-30 Steve downloaded `hub75-panel-64x32-p4` from
  the Hardware shelf of a desktop build of `main` and placed it on the bench. Not
  covered: reopening the project offline, a share link and a revision update.
- **Sources.** The 2026-12-01 batch (HUB75 panels, SK6812 RGBW strips and rings,
  WS2815 and WS2811 strips, Mean Well LRS supplies, Adafruit membrane keypads, the
  GY-302 BH1750, the NeoPixel Stick and Jewel RGBW, the mini PIR) was drafted from
  Adafruit, Waveshare, Mean Well and seller pages (each overlay names them) and
  reviewed by Steve. The 38-part 2026-12-05 batch was source-checked by four
  agents against makers' pages and datasheets before Steve's go; none is bundled.
- **Known limits.** The Jewel's ring order awaits the bench check recorded for the
  RGB Jewel. Sellers disagree on the WS2811 strip's current (Derun 7.2 W/m,
  SuperLightingLED 45 W per 5 m), so the manifest takes the higher, 75 mA a pixel.
  The LRS-50 to LRS-150 sheets give inrush at 230 VAC only, so their manifests
  repeat that figure at 115 VAC. Buttons, the slide pot and the strips have no
  drilled holes, so their pads sit on terminals by eye. Facts no source settles
  (and which the wiring note states): lamp current and tab roles of the lit
  buttons, pot lug direction, the ST7735 tab variant, both 24 V COB strips' colour
  order, the WS2814 COB pad layout, PCF8574 port order and pull-ups, PCF8563 and
  DS1307 pull-ups, DHT pull-up values and GY-BME280 clones. The PCF8574 render
  probably draws its A2/A1/A0 labels in the wrong order; no pad depends on them.
- **Left out on purpose.** A generic TTP223 module (sellers disagree on size, pin
  order and jumpers), the VS1838B (pin order documented both ways), a 0.56-inch
  TM1637 (size and pin order vary), a two-colour 0.96-inch OLED (duplicates the
  bundled SSD1306) and a generic INA219 (copy of Adafruit's board).
- **Fact checks that changed parts:** the AHT20 and SHT31-D have no regulator; the
  TSL2591 has one address, 0x29; the TCA9548A's channel lines have no pull-ups;
  the slide pot's two lugs are at the left end; the Omron B3F joins legs 4-2 and
  3-1; the PCF8563 needs 1.8 V for I2C.

### The 2026-12-29 batch

Twenty parts, source-checked by agents independent of the drafter and published
on Steve's go. Every live file matched its signed SHA-256.

- **Parts.** WS2812B 5 V COB strip 160/m, WS2815 strip 144/m, WS2811 5 V bullet
  string, HUB75 64×64 P2 and 64×32 P2.5, 24 V RGBW and tunable white strips; Mean
  Well LRS-350-24, LRS-100-24 and LPV-100-12; Adafruit door sensor, IR break beam,
  copper foil touch pad, 60 mm arcade button, ADS1015 and PCA9546; Sharp
  GP2Y0A21YK0F, JSN-SR04T V3.0, SparkFun SP3485 and Chauvet SlimPAR 56.
- **Facts no source settles.** Colour order and pixel spacing of the 5 V bullet
  string; pad order of the 144/m WS2815 (taken from photographs of the maker's
  30/m version); lamp current and
  polarity of the 60 mm button; the JSN-SR04T's Echo level (5 V assumed); the foil
  pad's 20% threshold.
- **Corrected by the check.** The arcade button's tabs, the SlimPAR's size (224 ×
  241 mm), the WS2815 pad order, the tunable white strip's resistors, and the
  Sharp's behaviour below 10 cm. SparkFun prints 3-5V beside the SP3485 board's
  supply pin, but the chip is a 3.3 V part.
- **LRS-350 in the EU.** Mean Well says not to use the LRS-350 series in lighting
  on 220 V mains or higher there (EN 61000-3-2). The wiring note says so on all
  three LRS-350 parts, including the bundled 5 V and 12 V ones.
- **SlimPAR 56** has been discontinued by Chauvet since 2024.

### `ws2815-strip-30` revision 2 (2026-12-29)

Revision 1 drew the pads 12V, DI, BI, GND from top to bottom with data entering
at the left. Pictures from SuperLightingLED and BTF-Lighting show the reverse:
GND, BI, DI, +12V. Revision 2 corrects the order, turns the LED packages so their
legs face the long edges, and removes passives the makers' strips do not show. The
bundled `ws2815-strip-60` had the same fault and is also at revision 2; that one
reaches users with an app release. Every live file matched its signed SHA-256.

### The second 2026-12-29 batch

Twenty parts, source-checked by agents independent of the drafter and published
on Steve's go. Every live file matched its signed SHA-256.

- **Parts.** WS2813 5 V strip 60/m, Adafruit seed pixel strand and NeoMatrix 8×8;
  Mean Well LPV-100-24, LPV-60-5, LRS-200-24 and HLG-150H-12; Pololu D36V50F5,
  Adafruit HUSB238 and the Molicel P42A cell; HLK-LD2410B, AM312, Altronics S5184A
  pressure mat, Sharp GP2Y0A02YK0F, Adafruit LSM6DSOX and 16 mm metal button;
  Waveshare 1.69-inch LCD, TPA3116D2 stereo board, Noctua NF-A8 5V PWM and the
  FlexFire DMX-4CH-8A decoder.
- **Facts no source settles.** Colour order of the seed pixel strand; the P42A's
  wrap colour; the pressure mat's size (the maker's page and datasheet disagree;
  the page is used).
- **Limits chosen on the safe side.** The D36V50F5 takes 50 V, but Pololu's graph
  falls from about 5.4 A at 36 V to 3.5 A at 50 V, so its input is planned to 36 V.
  The P42A is planned at its 4000 mAh minimum.
- **Corrected by the check.** The D36V50F5's input range, the LPV-100-24's
  derating (full load to 50 C, not 40 C as on the 12 V model), the NeoMatrix's
  port order and SK6812 pixels, the Waveshare cable colours, the TPA3116D2 board's
  supplied heat sink and the NF-A8's supply rail.
- **Bundled fan.** The same check showed that the bundled NF-A4x10 named the 3.3 V
  rail, so the Build Diagram fed a 5 V fan from 3.3 V. It is at revision 2 on the
  5 V rail; that fix reaches users with an app release.

### The third 2026-12-29 batch

Twenty-three parts, source-checked by agents independent of the drafter, with a
second check of the corrected text, and published on Steve's go. Every live file
matched its signed SHA-256.

- **Parts.** Adafruit 20×20 LED netting and NeoPixel FeatherWing, DFRobot 93-LED
  disc, WS2811 12 V module string, HUB75 64×32 P6, 24 V COB white and 12 V RGBW
  strips; Mean Well UHP-350-5 and HDR-60-5, Pololu D42V110F5, an MP1584EN module
  and the Samsung 30Q cell; Adafruit MOSFET driver, anemometer, thumb joystick,
  encoder 377 and MAX9744 amplifier; DFRobot SEN0019 and Sharp GP2Y0A41SK0F;
  Eliminator Mega Par Profile EP and Chauvet Intimidator Spot 160 ILS; Waveshare
  1.9-inch LCD and the USR-ES1 W5500 module.
- **Facts no source settles.** The FeatherWing's pixel order and colour order, the
  module string's colour order, and the start angle and direction of the disc's
  rings. The netting's product page says zig-zag, but Adafruit's own guide sets it
  up without serpentine. The netting and the FeatherWing carry no `wiring` block,
  because that block locks the pixel order in the app. ADJ's status for the Mega
  Par is unclear: its note tells users to check stock.
- **Limits chosen on the safe side.** The MP1584EN is planned at 1.5 A, not the
  3 A sellers claim. The UHP-350-5 is planned at 42 A, its limit on 110 VAC
  without a cooling plate. The 30Q is planned at its 2950 mAh minimum.
- **Corrected by the check.** The RGBW strip's pad order, and its black lead, which
  is +12 V; the netting's colour order (RGB); the FeatherWing's default pin on the
  classic ESP32 Feather (GPIO 32); the Mega Par's UV warning; the HDR-60-5's
  colour.
- **Substitution.** The SEN0019 stands in for the unbranded E18-D80NK, which has no
  maker's page. Its signal rises to about 4 V, so a 3.3 V board needs a level
  shifter or a divider.

### `i-autoc-kg3rd50d2-5` (2026-12-29)

One DC-output solid-state relay, added at Steve's request, source-checked by an
agent independent of the drafter. The live files matched their signed SHA-256.

- **Underside render.** The maker's pin drawing is a view from below. The legend
  printed on top of the case uses the same layout, so reading it from above swaps
  the rows. A photograph of the KG3RD100D2-24 confirms this. The render shows the
  pin side so that the picture, the drawing and the wires agree.
- **Pad name.** Pin 2- is the pad `-`, because the app recognises that name as ground.
- **Needs a transistor.** The input wants 4 V and up to 25 mA. The app has no block for
  that, so the diagram draws the pin straight to a GPIO and the wiring note
  corrects it.

### The fourth 2026-12-29 batch

Seventeen parts, source-checked by three agents independent of the drafter, and
published on Steve's go. Every live file matched its signed SHA-256.

- **Parts.** M5Stack NeoHEX, ENTTEC 24 V RGB strip and Flexfire 24 V RGB+CCT strip;
  SN74AHCT245N; Mean Well HLG-240H-24, GST60A05-P1J, GST120A12-R7B and SD-200B-5;
  D4184 dual MOSFET module and Adafruit Power Relay FeatherWing; Noctua NF-A12x25 5V
  PWM; Adafruit 100 mm arcade button, microSD breakout 254 and MAX98306 amplifier;
  Panasonic EKMC1603111; Waveshare 2-inch LCD; Chauvet DMX-4.
- **Facts no source settles.** Whether the Flexfire pad printed `C` is green; the
  ENTTEC strip's watts for each colour; the arcade button's lamp current and polarity;
  the D4184 module's rating from 3.3 V logic; the DMX value at which a DMX-4 output
  switches on.
- **Limits chosen on the safe side.** The Waveshare LCD is 3.3 V only: Waveshare also
  lists 5 V, but its schematic has no regulator and the controller's limit is 4.6 V.
  The SD-200B-5 is planned from 24 V, not 19 V, because it gives full load only from
  there. The D4184 module is planned at 10 A, not the seller's 15 A. The relay's coil
  is allowed 150 mA, where Adafruit says about 100 mA.
- **Corrected by the check.** Kycon numbers the pins of the GST120A12's socket
  differently from Mean Well's plug; the first wiring note would have joined +12 V to
  negative. Also the DMX-4's switch-mode display, the PIR sensor's pull-down value and
  the NeoHEX's pixel order, which its own schematic confirms. Noctua's site refused the checker;
  Steve supplied its specification page and photographs, which confirmed the ratings
  and corrected the drawing's hub, corner pads and cable exit.
- **Terminal order.** `powerConverter.terminals` lists the SD-200B-5 from terminal 1,
  the DC input, because the app reads the first two as the input. Seen from above the
  order is the reverse.

### The fifth 2026-12-29 batch

Twenty parts, source-checked by three agents independent of the drafter, and
published on Steve's go. Every live file matched its signed SHA-256. Adafruit no longer
stocks the neon-like strip; it is included on Steve's decision.

- **Parts.** Adafruit 5x5 NeoPixel Grid BFF and neon-like RGBW strip; Chauvet SlimPAR H6
  ILS; Mean Well HLG-320H-12, GST220A24-R7B, HDR-100-12 and RSP-320-5; Pololu D36V50F12;
  Adafruit Mini Relay FeatherWing; Noctua NF-A14 and NF-A6x25 5V PWM; TTP223B 24 mm touch
  module; Seeed Grove Round Force Sensor; Adafruit roller micro switch 819, MPU-6050
  3886, IR receiver 5939, 1.3-inch OLED 938, PCM5102 DAC 6250 and Ethernet FeatherWing
  3201; Waveshare 1.47-inch LCD.
- **Replaced.** Adafruit's bare force sensor (1075) needs a separate resistor that the
  Build Diagram cannot show, so Seeed's ready-wired board with the same sensor took its place.
- **Facts no source settles.** The current type of the BFF's LEDs (planned at 5 mA a
  colour); the neon strip's input end and colour order; the inrush of the HLG-320H-12 at
  115 VAC (its 230 VAC figure is used). The FSR402 datasheet's two graphs disagree by
  about a factor of two at the hard end, so the force reading is only a guide.
- **Sources that disagree.** Adafruit gives the neon strip as 12 mm wide; its datasheet
  drawing and photographs show 6 mm across the lit face, which the render follows. The
  fans' speeds at 20% PWM (400 and 700 RPM) are Noctua's own; a retailer lists 300 and
  650. Noctua's site refuses automated readers, so they came from a search index of its
  specification pages.
- **Limits chosen on the safe side.** The Pololu converter is planned at 4.3 A from
  14.5 to 36 V, read from its graphs, not the table's 4.5 A. The relay wing is planned
  for low voltage only, although Adafruit allows small mains loads with care.
- **Corrected by the check.** The Ethernet wing's IRQ hole must be wired, because the
  firmware passes it to the driver; the first draft said it was not needed. The relay
  wing has no jumper that joins Signal to a Feather pin.
