# Parts library: part types, manifests, packages and the client

A part is data. It is written against a **part type** that ships as code in
the app. A new part reaches an app that already knows its type without an app
update. This document is the contract for that system: the model, saves,
trust, the signed transport, the LED output and the part types added in 1.1.0.
Hosting and the publishing steps are in [parts
publishing](../release/parts-publishing.md). Which hardware is worth adding is
in the [hardware expansion roadmap](../plans/hardware-expansion-roadmap.md).

Code: `src/build/parts/` (catalogue, registry, manifest schema),
`src/build/parts/remote/` (transport), `src/build/parts/partsLibrary.ts`
(install, search, uninstall). Signing tool: `scripts/parts/sign.mjs`.

## Goals and non-goals

A part published on the website works in every app that knows the part's type.
An app that does not know the type says so instead of guessing.

Not goals:

- Parts that carry code: no C++ snippets, expressions or Arduino library names.
- User-defined part types. A new type is app code and arrives in an app update.
- User-made parts. Only the project's own pipeline makes parts, and the app
  loads no part file from anywhere else.
- A marketplace. Official parts come from one place.

## Model

**Part type** is code. It is a node type plus, where the type has several chip
families, a `device`. It owns codegen, preview, ports, property schema,
validation, the Arduino libraries (name, pinned version, include order) and
chip constants that are not per-board facts. The registry is
`src/build/parts/partTypes.ts`; every node type listed there is open to
downloaded parts (`downloadable: true`), and `NODE_LIBRARY` is the authority on
what exists. `downloadableTypes.test.ts` proves a fresh-id copy of every
bundled part behaves as the original.

**Part manifest** is data, bundled or downloaded: `manifestVersion`, `partId`,
`revision`, `partType` and `device`, physical facts (dimensions, render, pads,
pin labels, indicators), electrical facts (logic voltage, supply rail, draw or
supply), the type's spec block (`relay`, `mosfet`, `display`, ...), shelf copy,
`sources` and `verification`. The schema and validator are in
`src/build/parts/manifest/`.

Rules:

1. A manifest names only part types and devices the app's registry lists. If
   any is unknown, the app says "needs a newer version of Design Studio" and
   does not load the part. It never falls back to a different part.
2. Bundled parts load through the same manifest path as downloaded ones. There
   is one catalogue code path (`partCatalogue.ts`).
3. Node type and device strings are permanent once released. A rename needs an
   alias in the registry.
4. Code never branches on a bundled part's id. Per-part facts (option rows,
   shelf entries, pads, supply rail, help copy) come from the manifest or its
   overlay.
5. Manifest vocabulary grows only by addition, and an app ignores optional
   fields it does not know. Released apps also ignore unknown *blocks*, so a
   part that depends on a fact an old app drops is stamped with a higher
   manifest format; see [manifest formats](../release/parts-publishing.md#manifest-formats).

**Part type versus connection.** Keep the type separate from how the part
connects. One `DistanceInput` type has pulse and I2C transports; one CAN type
would cover an MCP2515 on SPI and a transceiver on the ESP32's TWAI. A type
welded to a bus needs a new type, and so an app release, for every breakout.

**Vocabulary.** Interfaces: I2C, SPI, UART, I2S, CAN (TWAI), RS-485, 1-Wire,
parallel (8080), GPIO, PWM, analog, LED data protocols. Pin roles are named
(SDA, SCL, MOSI, MISO, SCK, CS, INT, RST, EN, TX, RX, DE/RE, DATA, CLK, ...).
Voltage domains cover logic voltage, tolerated levels, supply rail and level
shifting. Power covers draw per rail (typical and peak) and supplied current.
Board requirements (a TWAI peripheral, a free SPI bus, an I2S port, PSRAM) are
checked against the board profile.

**Unknown parts fail loudly.** An unknown `partId` or type is an explicit
error, never a silent fallback to a default part. See [validation and
deploy](../development/patterns/validation-and-deploy.md).

## Where each fact is written

Measured facts stay in each part's `part.json` in the Blender asset workspace.
Everything else a manifest carries (copy, categories, sources, verification,
pins, pad geometry) lives in a per-part overlay in the repository, one JSON
file per part. `scripts/assets/import-part-assets.py` merges the two and emits
the manifest package. Bundled overlays are in `src/build/parts/overlays/`;
parts published but not bundled are in `src/build/parts/library/`. The
importer is the verification gate (dimensions and pin order checked against
source evidence; renders from verified Blender assets). See [asset import
contract](../development/hardware-asset-import.md).

## Saves

- A project carries a `parts` map from `partId@revision` to the manifest it was
  built with (`src/build/parts/savedParts.ts`). Downloaded parts carry their
  signed envelope; bundled parts carry only their revision.
- On load the embedded manifest wins. A newer website revision is offered,
  never applied silently.
- A node whose part type the app does not know is kept, not dropped or remapped.
  It is marked on the canvas and Upload is blocked with a plain reason
  (`unresolvedPartSummaries` into `uploadBlockReason`).
- A manifest whose signature fails is treated like an unknown part.
- **Reserved reference shapes.** A pin is a board GPIO number or a
  `{ part, pin }` reference to a pin on another node. An I2C bus is the board
  bus or a `{ part, channel }` reference to a mux channel
  (`src/build/parts/partReferences.ts`). A reference an app cannot resolve is
  treated like an unknown part and never reaches `sanitizePin` or codegen as
  garbage.

## Trust and safety

- **No code in manifests.** Text reaches C++ only through `cppLiterals.ts`
  (`cppStringLiteral`, `cppComment`, `safeId`), pins only through
  `sanitizePin`, and each numeric field is range-checked by its part type.
  Copy fields are plain text, never markup.
- **Libraries come only from the part type.** The helper installs nothing a
  manifest names.
- **Only signed manifests load.** The app verifies the project's signature on
  every downloaded or embedded manifest. There is no side-loading and no trust
  prompt for parts. Bundled parts are unsigned by design.
- **Keys rotate without a release.** The app trusts a list of keys, and the
  signed index can announce a successor. Part signing is separate from
  code-signing the installer.
- **Renders** are size- and format-checked: WebP only, at most 2 MiB and
  2048 px a side.

## Verification levels

`verification` is `drafted`, `reviewed` or `bench`. An agent can set only
`drafted`; a review sets `reviewed`; a recorded bench run sets `bench`. Only
`reviewed` and `bench` parts are published or offered. A downloaded part
inherits its part type's support status in the [support
matrix](../release/beta-support-matrix.md) unless its own bench row says more.

## Shelf categories

Categories are data in the signed index, separate from part types. A part type
says how the app drives a part; a category says where a person looks for it.
One type can span categories (`DistanceInput` covers ultrasonic and laser
sensors).

- The tree (id, label, order, parent) lives in the index and can be as deep as
  needed. Each manifest names its category ids.
- The shelf renders whatever tree the index carries (`shelfGrouping.ts`).
  Adding, splitting or renaming a category is an index update. Ids are
  permanent; a split keeps the old id as an alias.
- Search matches category labels as well as names, so "laser" finds every
  time-of-flight sensor.
- The app ships a copy of the tree for offline use. Categories never decide
  behaviour.

## Help

Part type help stays in the app (`HelpModal/reference/<category>.ts`): overview,
steps, ports and the live example describe behaviour, which is code. Part help
comes from the manifest: each node's "Boards for this node" list is generated
from the manifest's label, summary, wiring note, limits and pin labels, so a new
part shows in help the day it is published. A downloaded part brings no example
graph.

## Part requests and authoring

Open work. No part-request issue template and no part-authoring skill exist
yet.

- **Request.** A user who cannot find a part files a request: product link,
  datasheet link, what they want. A GitHub issue template beside
  `feature-request.yml` is enough to start.
- **Triage.** A request fits an existing type (drafted by the agent, reviewed by
  a human, published), needs a new type (joins the roadmap and waits for an app
  release), or is not possible (no datasheet, board cannot drive it; the reason
  goes back).
- **Authoring skill.** A Claude Code skill would research the datasheet, write
  `part.json`, build the model with `Scripts/board_rebuild/`, run the importer
  with `--only <part-id>`, write the copy fields and validate the manifest. It
  targets existing types only. Every measured fact needs a `sources` entry. Its
  accuracy would be measured first by re-drafting a sample of the bundled parts
  from datasheets alone and diffing against the verified manifests.

## Pins and buses on other parts

An expander pin or a multiplexed bus changes what a pin or bus is. The
contracts are in [hardware and Build Diagram
patterns](../development/patterns/hardware-and-build-diagram.md); the shape rules
are under [Saves](#saves) and, for pin providers, under
[Part types added in 1.1.0](#part-types-added-in-110).

## Transport

How the app fetches, verifies, caches and searches the official index and
packages. The manifest schema is separate; this layer treats a manifest as
opaque JSON handed to an injected validator.

### Signed envelope

The index and every package are the same envelope:

```json
{
  "format": "dsf-signed/1",
  "payload": "<JSON text>",
  "signatures": [{ "keyId": "<id>", "sig": "<base64url Ed25519 signature>" }]
}
```

The signature covers the exact UTF-8 bytes of the `payload` string, so there is
no JSON canonicalisation to get wrong. The envelope is valid when at least one
signature verifies against a trusted key (several signatures allow signing with
an old and a new key during rotation). Verification is WebCrypto Ed25519; a
runtime without it fails closed with `cannot-verify` and loads nothing that was
downloaded.

### Trusted keys and rotation

- `trustedKeys.ts` lists `{ keyId, publicKey }` (raw 32 bytes, base64url):
  primary `dsf-parts-1` and cold backup `dsf-parts-2`. `PARTS_BASE_URL` is the
  live host; an empty base URL fetches nothing (the test suite runs that way).
  Custody and publishing are in [parts publishing](../release/parts-publishing.md).
- The index payload may announce `keys: { add: [...], retire: [keyId] }`. The
  client honours it only after the index verified against an already-trusted
  key. Additions apply first; retirements apply in order, and a retirement that
  would leave no trusted key is skipped.
- The learned key set is never stored. The cache keeps the signed indexes
  that announced keys (the last 32), and the client replays them on every start,
  offline included: each is verified against the keys trusted before it, then
  the cached current index applies last. Nothing written into the cache can add
  a key. Removing a stored index can only lose a rotation, so an index should
  repeat its `retire` list for as long as the retired key matters.
- The cached index is re-verified on every read. A rotation index that retires
  the key that signed it must be signed by both the old and the new key, or a
  client reading it from the cache would find it unverifiable until the next
  refresh.

### Index payload

```json
{
  "indexVersion": 1,
  "generatedAt": "2026-11-01T00:00:00Z",
  "keys": { "add": [], "retire": [] },
  "categories": [
    { "id": "ultra", "label": "Ultrasonic", "order": 1, "parent": "distance", "aliases": ["old-id"] }
  ],
  "parts": [
    {
      "partId": "hc-sr04", "revision": 1, "partTypes": ["DistanceInput"],
      "label": "HC-SR04", "manufacturer": "Generic",
      "interfaces": ["pulse-ranging"], "chips": ["HC-SR04"], "categories": ["ultra"],
      "verification": "reviewed",
      "package": { "url": "packages/hc-sr04@1.json", "sha256": "<hex>", "bytes": 1234 },
      "render": { "url": "renders/hc-sr04@1.webp", "sha256": "<hex>", "bytes": 5678, "widthPx": 640, "heightPx": 480 }
    }
  ]
}
```

- Unknown optional fields are ignored. An `indexVersion` above
  `SUPPORTED_INDEX_VERSION` gives a typed `needs-newer-app` result (with a
  cached index, the cache is served and `refreshError` says why).
- Required per part: `partId` (`[A-Za-z0-9][A-Za-z0-9._-]{0,63}`), integer
  `revision` >= 1, `partTypes` (one to eight), `label`, `interfaces`,
  `categories`, `verification`, `package`. A malformed part is dropped and
  counted in `droppedParts`; a duplicate `partId` keeps the first. A malformed
  `render` only removes that part's picture.
- Limits (released apps cannot change them; `sign.mjs` refuses anything past
  them): package at most 1 MiB, render at most 2 MiB and 2048 px a side.
- Only `reviewed` and `bench` parts are offered; `getPackage` refuses `drafted`.
- A replayed older index (`generatedAt` earlier than the cached one) is ignored
  in favour of the cache (`refreshError: 'stale'`).
- URLs resolve against the base URL; absolute URLs must be `https:` (or `http:`
  to localhost).

### Packages and renders

- A package is an envelope whose payload is the manifest JSON. The client checks
  byte length and sha256 from the index **before** verifying the signature, then
  validates the manifest with the injected function
  (`validatePartManifest(payload, 'downloaded')`).
- Packages are cached under their sha256 and **re-verified on every read** (hash,
  signature against the current key set, validator); a failing entry is deleted
  and refetched.
- A render is not signed (the signed index pins its sha256). It must be WebP
  (magic bytes), within bounds, with width and height read from the file
  matching the index.
- Fetches time out after 15 s, omit credentials, and never run at import time or
  with no base URL.

### Pictures for installed parts

Renders are **fetched and cached by hash, never embedded in a save**. A save
carries the signed envelope only, so it stays small and a render cannot be
smuggled in through a project file. A downloaded part's manifest `render.file`
means nothing; the bench, the Build Diagram and the shelf read `partRenderSrc`.

- `partRenderSrc(partId)` returns an object URL for the verified bytes of the
  registered revision, or `null` (the placeholder).
- `PartsLibrary.loadRender` also requires the picture's size to equal the signed
  manifest's `render.widthPx`/`heightPx`, because pads and indicators are
  measured on that picture. Any failure leaves the placeholder.
- Installing remembers `render-ref:<partId>` beside the envelope; bytes sit under
  `render:<sha256>`, so a later session attaches the picture offline.
- A part that arrived in a save gets its picture from the index once it loads,
  for the same revision only (`attachMissingRenders`).

### Share links

A share link carries each downloaded part's signed envelope, so it opens offline
and in an app with no parts host. One envelope adds about 0.8 to 4 KB to the
compressed link; the limit is 30 KB. When envelopes would pass it,
`buildShareUrl` carries only `{ revision }` per part. The receiving app resolves
those from the signed index for the session (`PartsLibrary.resolveReferenced`,
not installed), and their nodes stay held if it cannot.

### Uninstall

`PartsLibrary.uninstall(partId, { inUse })` unregisters a downloaded part and
deletes its remembered envelope and picture. The shelf passes `partIdsInUse()`
(open graphs, undo/redo history, copy clipboard); a used part is refused with a
message. Saves are unaffected: they embed the envelope and re-register it.

### Client API

`createPartsClient({ validateManifest, baseUrl?, trustedKeys?, cache?, fetch?, timeoutMs? })`
returns `loadIndex()`, `offered(index)`, `getPackage(part)`, `getRender(part)`
and `trustedKeys()`. Results are typed unions (`ok: true | false` with a
`reason`); nothing throws. The default cache is IndexedDB, and every cache
operation swallows its own failure. Pure helpers: `searchParts(parts, query, tree?)`
(tokenised, case-insensitive across label, manufacturer, part types,
interfaces, chips and category labels with ancestors) and
`buildCategoryTree(categories, parts?)` (alias resolution, ordering, cycle and
unknown-parent repair, part counts). The shelf searches the cached index
together with bundled parts; adding a part downloads and caches its package.

### Index fields and the manifest

`sign.mjs index` copies these top-level manifest fields
(`src/build/parts/manifest/partManifest.ts`) into the index: `partId`,
`revision`, `partTypes`, `label`, `verification`, `interfaces`, `categories`
and optionally `manufacturer`. `chips` are the `device` and `controller` names
in the type blocks. If the schema moves a field, change the script, not the
index contract.

### Signing tool

```text
node scripts/parts/sign.mjs keygen <private-key-path>
node scripts/parts/sign.mjs sign <payload-file> --key <pem> --key-id <id> [--out <file>]
node scripts/parts/sign.mjs index <manifests-dir> --out-dir <dir> --key <pem> --key-id <id> [--base-url <prefix>]
```

`keygen` prints the public key and writes the PKCS8 PEM private key, refusing any
path inside the repository except the gitignored `tmp/`, and refusing to
overwrite. Never commit a private key. `index` signs each manifest into
`packages/<partId>@<revision>.json`, copies a sibling `<name>.webp` to
`renders/`, and writes the signed `index.json` (categories from
`categories.json` beside the manifests). `--key`/`--key-id` repeat for
multi-key signing; `--announce-add <keyId>=<publicKey>` and
`--announce-retire <keyId>` write the rotation announcement. The end-to-end
proof is `src/build/parts/__tests__/partsEndToEnd.test.ts`, which serves a
site built by `sign.mjs` from a local HTTP server.

## LED output parts

The LED output (`MatrixOutput`) takes an LED product as a part. The type is
open with `deviceField: 'chipset'` and `devices` = `CHIPSET_OPTIONS`. A chipset
is code (a FastLED template argument, sanitised before C++), so a new chipset
is an app release; a new product on a known chipset is data.

### The `ledOutput` block

| Field | Meaning |
| --- | --- |
| `form` | `strip`, `matrix`, `ring`, `hub75` |
| `chipset` | one of `devices`; `HUB75` goes with form `hub75` |
| `colorOrder` | order the product ships in |
| `supplyVolts` | 5, 12 or 24 (`LED_OUTPUT_SUPPLY_VOLTS`) |
| `fullWhiteMa` | per-LED current at full white at `supplyVolts` (datasheet maximum, not typical; power values err high) |
| `ledsPerPixel` | LEDs in one pixel (COB and 12 V segments) |
| `pitchMm` | LED spacing |
| `count` | fixed LED count (rings, sticks) |
| `maxCount`, `cutEvery` | cuttable strip: reel length and cut unit |
| `width`, `height`, `wiring` | fixed grid and its serpentine, start corner and first run |
| `diameterMm` | ring size |
| `maxDataRateMhz` | clocked chipsets only; caps `dataRateMhz` |
| `scan` | HUB75 scan factor |

The block validator (`manifest/ledOutputBlock.ts`) checks that size fields fit
the form and that fields belong to one form only. No clock, timing or library
string is carried. The same validator is applied by the resolver, so a
registered part is never known yet unusable.

### How the node uses a part

- `partId` on `MatrixOutput` is optional. Empty is **Custom**: the node with its
  own form, chipset and size. Existing saves are Custom and need no migration.
- Choosing a part **stamps** the part's facts into the node's existing
  properties, and `isPropertyEnabled` locks the part-owned ones while `partId`
  is set. `colorOrder` and `ledCount` stay editable within the part's bounds.
  "Make custom" clears `partId` and keeps the values. Changing `form` by hand
  also clears it. Picking a part may change the form.
- **Install choices stay node properties:** `ledCount` within bounds, pins, data
  lanes, data link and shifter choice, brightness, gamma, `enabled`, ring and
  corkscrew geometry, `tilesX/Y`, `positions*` and `network*` arrangements, the
  chosen `dataRateMhz`. Corkscrew and those arrangements apply over a strip
  part.
- A cut-to-length strip clamps `ledCount` to `[cutEvery, maxCount]` and to a
  multiple of `cutEvery`; a fixed-count part locks it.
- **The node stays the single evaluated truth.** Evaluator, sketch generators,
  power, the diagram and Graph Health read the same properties, so a part-backed
  output and a Custom one with equal properties give identical preview frames,
  C++, power and diagram. `reconcileLedProduct` (`state/output/ledProduct.ts`,
  called from `graphStore`) re-stamps part facts from the embedded manifest on
  every load. New readers cover only what had no property: per-LED current,
  pitch, cut bounds, the clock ceiling and the accessory specs.
- A deriving-from-properties scheme was rejected: it would lock fields on
  strips the user cut and wired by hand.
- The chipset list is closed in the app; a part naming an unknown chipset is
  "needs a newer Design Studio".

### Accessories

- **Data link.** `dataLinkPartId` names an `LED output` part carrying a
  `pixelDataExtender` block (empty is Direct). The diagram, connection rows and
  BOM read that part's spec and pads. `pixelDataExtenderSupports` stays code:
  one-wire chipsets only, never clocked or HUB75.
- **Level shifter.** A `levelShifter` block (channels, supply range, input-high
  minimum, per-channel `in`/`out`/`oe` pads, `vcc`, `gnd`). It is chosen once per
  board by `levelShifterPartId` on the Board node (default 74AHCT125), because
  grouping outputs onto chips is board-wide (`ceil(outputs / channels)`). There
  is no "direct, no shifter" option until a bench row justifies it. A shifter
  with a new pinout needs verified Blender assets.
- A part carries either `ledOutput` or one accessory block, never both; only a
  part with `ledOutput` is offered in the LED product picker.

### UI

The Output Geometry group opens with a part picker (label, revision,
verification, Custom). Locked fields show the part's value and say why. The
shelf keeps its five form entries as Custom starting points and adds catalogue
products by category (`led-strips`, `led-rings`, `led-matrices`, `led-hub75`,
`led-data-links`). The Hardware tab keeps one editor for what the output *is*:
the node. A new strip variant without a verified picture reuses the form's
generic render.

## Part types added in 1.1.0

Per-chip code stays the model: no declarative driver language in manifests.
Every type below is manifest format 2, built from documentation and marked
experimental; bench rows promote them.

**Buttons and pots.** `ButtonBank` (block `button`: `contact` no or nc, `output`
contact, active-low or active-high) and `PotInput` (block `potentiometer`:
`resistanceOhms`, `taper`, `travel`). One node names one part. A node with no
part is the generic module. `buttonRead` (`state/peripherals/button.ts`) is the
one answer the firmware, player sketch, pin request and Debug node read. A lit
button carries a `lamp` block (always on, wired only; `lampFeed` in
`manifest/lampBlock.ts`). A log or reverse-log pot is undone in firmware, so the
node's value is the knob's position. The pot's supply pad follows what reads the
wiper (the board's logic rail or an ADC's own rail).

**Native touch.** `touch` is a pin capability in `boardGpio.ts`: ESP32 T0 to T9,
S2 and S3 GPIO1 to GPIO14, no other family. A Touch Button part is a module
(`touchSensor`) or a bare electrode (`touchElectrode { thresholdPercent }`),
never both. The sketch takes the resting level at start-up and reads a move of
`thresholdPercent` (down on classic ESP32, up on S2 and S3).

**Rails and 24 V.** `v24` is a supply rail word. LED rails are captioned by
their own voltage; nothing assumes "above 5.5 V means 12 V". `ledSupplyVolts`
reads the product's volts first; a Custom output has `supplyVolts`, offered
where its chipset is sold at more than one voltage (`ledRailOptionsVolts`).
`supplySegments` keeps a segment for each rail's supplies. The power cap stays
one figure at 85% of the supplies' combined rating. Converters zone on their
own `outputSetV`; each output chooses its source (`railConverterFor`,
`ledRailSource.ts`): the converter that makes its rail, else its own supply.
Two models of one rail are still refused, and all share one source voltage.
Added chipsets: WS2813, WS2814 (RGBW), WS2818, UCS1903B, UCS2903 (clockless,
each a literal FastLED controller; rails in `CHIPSET_RAIL_VOLTS`). SK9822 and HD107 (clocked,
with their HD controllers) are LED output chipsets with data-rate tables, not
yet planned part chipsets. Not added: GS8208, TM1814, UCS2904, FW1906
(no FastLED support); WS2816 and SM16824E stay out of
`PLANNED_ONE_WIRE_CHIPSETS` (unreviewed wiring).

**PWM LED loads.** A plain strip is a part with a `pwmLedLoad` block
(`channels`, `supplyVolts`, `wattsPerMeter`, optional `channelWattsPerMeter`,
`cutMm`, `maxRunM`), filed under `PowerSwitchOutput` or `PwmDriverOutput` as an
accessory and never offered as a board. A node carries a list of strips; a Power
Switch's fill its channels in order, a PCA9685's each name `firstChannel`. A
strip is advice beside the LED zones, not a zone; `poweredBy` shares a bench
supply and takes its draw off the LED cap. `pwmLoadIssues` is the one check list
(channels, rail range, per-channel current, `maxRunM`). A PCA9685 lead needs a
logic-level N-MOSFET the plan names. `DarlingtonDriverOutput` takes no strips: it
cannot dim.

**Pin providers.** `GpioExpander` (MCP23017, PCF8574, PCF8574A), `AdcExpander`
(ADS1115, ADS1015) and `I2cMultiplexer` (TCA9548A, PCA9548A, TCA9546A) are
portless bench parts on the I2C bus, built on the reserved `{ part, pin }` and
`{ part, channel }` shapes.

- What a chip's pins can do is code (`GPIO_EXPANDER_CHIPS`, the ADC and mux
  blocks). Provider pins serve only slow consumers; never LED data, PWM,
  quadrature or pulse timing. IR receivers stay off expanders because they are
  decoded from pulse timing.
- `EXPANDER_CONSUMERS` (`state/peripherals/gpioExpander.ts`), `ADC_CONSUMERS`
  and `MUX_CONSUMERS` are the single lists of parts that may use each provider;
  the resolver, validator, diagram and sketch all read them. The GPIO expander
  and the ADC are separate on purpose: digital and analog lines never share a
  provider.
- Expander firmware does one read of every input before the graph and one write
  of the outputs after it when one changed. A keypad on an expander uses its own
  scan helper. Interrupt pins are unused; inputs are polled each frame.
- The ADC does one single-shot conversion a frame, collected the next frame and
  never sooner than 2 ms (timed with `micros()`). The result is a level from 0 to
  1 of the ADC's rail, so a part reads as on a controller pin. Every conversion
  takes the narrowest gain that holds its input; differential sensors read
  across an input pair.
- A mux channel is opened by `_i2cBus(address, channel)`, which closes every
  channel of every other multiplexer. Muxes may nest (validation refuses loops
  and address clashes). The validator judges channel addresses itself because
  `busTopology.ts` derives buses from board pins only.
- A part on a provider claims no controller pin, stays put on a board change, and
  is drawn to the provider's pads. Provider and consumers must be on one board
  partition.
- Not done: the expander's own draw is not in the power plan; the Debug node's
  analog probe reads controller pins only.

**DMX fixtures.** `DmxFixture` is a sink in the output category
(`state/peripherals/dmxFixture.ts`); each input is one DMX channel from the
node's `address`, sent over the bench `DmxTransceiver` (one universe per
transceiver, ESP32 only) or over Art-Net or sACN (`sendOver`, `universe`,
`sendTo`) on a board with Wi-Fi or Ethernet. The fixture is an accessory part
(block `dmxFixture`: ordered channel roles, optional default byte, `watts`) filed
under `DmxTransceiver`, named by `fixturePartId`. It has no pins and no bench
picture, so it needs no Blender asset. Fixtures run from their own mains and stay
out of the DC plan. Firmware: 250 kbaud 8N2, break by one null byte at 90 kbaud,
a packet at most every 25 ms, at least 24 slots. A board receiving Art-Net
answers ArtPoll. RDM is not planned: nobody here owns DMX hardware, and it
reopens only on a request from someone who can test it. The network half is
benched with the [network DMX bench](../development/testing/dmx-network-bench.md).

**More chips in existing types.** Each chip is one small driver inside its type's
`devices` list. A quantity a chip does not measure leaves its range out of the
block (format 2); that output reads 0 and Graph Health names a wire taken from
it.

| Type | Chips |
| --- | --- |
| `EnvironmentInput` | BMP280, AHT20/21, SHT30 to SHT45, DHT22, AM2302, DHT11 (one data pin, not I2C) |
| `LightInput` | TSL2591 (self-stepping gain), VEML7700 |
| `MotionVectorInput` | LSM6DS3 family, LIS3DH, LIS2DH12 (no gyroscope) |
| `RtcModule` | DS1307 (5 V only), PCF8523, PCF8563 |
| `InfoDisplay` | SSD1309 (driven as SSD1306) |
| `TransportDisplay` | ST7735S/R, GC9A01/A (round glass is a part fact, `tftPanel.round`) |
| `SegmentDisplay` | HT16K33 four-digit I2C backpack |
| `PowerMonitorInput` | INA260 (the INA226 driver through its 2 mOhm shunt) |
| `TouchPadInput` | CAP1188 |
| `DistanceInput` | VL53L4CD (Pololu library pinned in `distanceSensorCpp.ts` and `backend/toolchain.py`) |

Where firmware is identical the compatible chip is listed so its parts are data
only: HC-SR04P, RCWL-1601, JSN-SR04T, AJ-SR04M; LD2410 and LD2410B; MAX3485,
SP3485, SN75176; H11L1, 6N138, 6N137. Not the ULN2003: the Darlington node is
fixed at eight channels. The Clock node's saved source stays `DS3231` (shown as
"Clock module"); the chip comes from the bench module's part. A DHT part takes an
Environment Sensor off the I2C bus (`environmentTransport: 'gpio'`, node `pin`).
TFT fixed layouts have compositions for small and round glass (`SMALL_METRICS`,
`roundSpan`); a template with no composition for a glass is not offered on it.

**Per-type checklist.** A new part type needs: `partTypes.ts` entry, block in
`manifest/blockSpecs.ts`, `partFields.ts`, shelf entry source in
`hardwarePartCatalog.ts`, `PART_PIN_PROPERTY_ALIASES`, `collectPinUses` and the
diagram-item switch in `hardwareManifest.ts`, `PART_PIN_PLANS`, `SIGNAL_PAD_NAMES`,
preview and firmware beside each other, `validateGraph.ts`, the inspector body,
a help entry with live example, README count, `downloadableTypes.test.ts` and one
bundled manifest with verified Blender assets. Saves stay additive: optional
fields, no migration.

## Open work

- Part-request template, triage and the authoring skill (see above).
- Parts for the new types: none are published for the Digital sensor, Analog
  sensor, native-touch electrode or DMX fixture types, and the GPIO expander,
  ADC and multiplexer have only Adafruit and generic modules in the library.
- Generic button, pot and encoder module pictures are still code
  (`BUTTON_MODULE_FOOTPRINT_MM`, `POT_MODULE_FOOTPRINT_MM`, `UNCATALOGUED_PADS`,
  hand-written shelf rows). They should become bundled manifests; this needs
  importer-produced `part.json` and renders.
- Not yet types (each needs a new type and an app release): thermal camera
  (AMG8833), colour sensor (TCS34725), gesture sensor (APDS-9960), servo,
  stepper, GPS, CAN, UART serial device, radio (LoRa, nRF24), load cell,
  heart-rate, RFID, USB and BLE MIDI, analog and PDM microphones, LD2450.
- How a part later found wrong is withdrawn: a new revision, a warning on saves
  embedding the old one, or both.
- Nothing from the 1.1.0 types is bench verified.
- The HT16K33's blink rate, 8-digit and 14-segment boards are not driven, and it
  cannot sit behind a multiplexer. The CAP1188's RESET and ALERT pins and the
  ADS1115 ALERT pin are not planned (the sketch already polls every frame).
