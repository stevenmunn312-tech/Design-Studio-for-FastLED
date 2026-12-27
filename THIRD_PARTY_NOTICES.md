# Third-Party Notices

This file tracks the third-party software and asset obligations that matter for
shipping Design Studio for FastLED's source tree, web bundle, and helper-backed release
artifacts.

The repository's own code and project-authored assets are licensed under
[`LICENSE`](LICENSE) unless a file says otherwise. Third-party components keep
their own licenses.

## Browser bundle dependencies

The production app bundle currently depends on these notable runtime packages:

| Package | Version in lockfile | License | Notes |
| --- | --- | --- | --- |
| `@xyflow/react` | 12.11.0 | MIT | Node-canvas/editor runtime |
| `react` | 19.2.7 | MIT | UI runtime |
| `react-dom` | 19.2.7 | MIT | UI runtime |
| `zustand` | 5.0.14 | MIT | State management |
| `zundo` | 2.3.0 | MIT | Undo/redo state history |
| `poline` | 0.13.1 | MIT | Palette generation |
| `gifuct-js` | 2.1.2 | MIT | GIF frame decoding |
| `lz-string` | 1.5.0 | MIT | Share-link compression |

They bring in, and the bundle also contains: `@xyflow/system`, `classcat`,
`scheduler`, `use-sync-external-store` and `js-binary-schema-parser` (MIT),
and the d3 modules `d3-color`, `d3-dispatch`, `d3-drag`, `d3-interpolate`,
`d3-selection`, `d3-timer`, `d3-transition` and `d3-zoom` (ISC) and
`d3-ease` (BSD-3-Clause), through `@xyflow/react`.

The offline service worker is generated at build time (`vite-plugin-pwa`,
through `workbox-build`) and carries Workbox 7.4 runtime modules
(`workbox-core`, `workbox-expiration`, `workbox-precaching`,
`workbox-routing`, `workbox-strategies`; MIT, Google LLC). The desktop
packager finds them from the generated `dist/workbox-*.js` and copies their
license files with the others.

`package-lock.json` is the source of truth for the exact installed dependency
set. The desktop packager lists every production npm package from it and
copies each one's license file into `third-party-licenses/web/`, so the
bundle's notices follow the lockfile without this table being complete.

## Fonts

`src/themes/tokens.css` bundles four families under the SIL Open Font License 1.1.
Each license is shipped next to its files.

- Audiowide (display) is Copyright (c) 2012, Brian J. Bonislawsky DBA Astigmatic
  (AOETI), with Reserved Font Names "Audiowide". The file is
  `public/fonts/Audiowide-Regular.ttf`. The license is
  `public/fonts/Audiowide-OFL.txt`.
- Inter (body) is Copyright (c) 2016 The Inter Project Authors
  (https://github.com/rsms/inter). The bundled files are the Inter 4.001
  variable font, declared for weights 400–700, split into the latin,
  latin-ext, cyrillic, cyrillic-ext, greek, greek-ext, and vietnamese subsets
  at `public/fonts/Inter-*.woff2`. The license is `public/fonts/Inter-OFL.txt`.
- JetBrains Mono (code) is Copyright 2020 The JetBrains Mono Project Authors
  (https://github.com/JetBrains/JetBrainsMono). The bundled files are version
  2.211, declared for weights 400–500, split into the latin, latin-ext,
  cyrillic, cyrillic-ext, greek, and vietnamese subsets at
  `public/fonts/JetBrainsMono-*.woff2`. The license is
  `public/fonts/JetBrainsMono-OFL.txt`.
- Montserrat (custom screen widgets) is Copyright 2011 The Montserrat
  Project Authors (https://github.com/JulietaUla/Montserrat). The bundled
  file is the printable ASCII subset of Montserrat Medium 7.200, the file
  LVGL 9.5.0 builds its built-in fonts from
  (`scripts/built_in_font/Montserrat-Medium.ttf`), at
  `public/fonts/Montserrat-Medium-ascii.woff2`. The license is
  `public/fonts/Montserrat-OFL.txt`.
- Characters outside those subsets fall back to the generic family in the
  stack (`sans-serif` or `monospace`).
- The LED bitmap fonts Text and Clock Display draw with (3×5, 4×6, 5×8 and
  the bold 6×8, in `src/nodes/shared/font.ts` and `fontGlyphs.ts`) are
  project-authored and fall under [`LICENSE`](LICENSE). They are not the
  console fonts FastLED ships under `src/fl/font/`: those come from the
  `idispatch/raster-fonts` collection by way of WLED, which publishes no
  licence for them, so no glyph data was copied from there.

## Icons and branding assets

- `public/icon.svg` and the shipped PNG install icons (`icon-192.png`,
  `icon-512.png`, `icon-maskable-192.png`, `icon-maskable-512.png`) are drawn
  by the repo's own `scripts/assets/make-brand-icons.py` from the brand tokens
  in `src/themes/tokens.css`.
- The display design pack in `public/display-assets/` (icons, widgets,
  backgrounds, templates and themes for custom screens) is the project
  author's own work, imported by `scripts/assets/import-display-assets.py`,
  and falls under [`LICENSE`](LICENSE). So do the canvas cursors in
  `src/assets/cursors/` and the pattern thumbnails in
  `src/assets/bundled-patterns/`, rendered from the bundled patterns.
- If any of those assets are replaced with external artwork, update this file
  before shipping the next release.

## Board and part renders

The board and part pictures in `public/boards/` and `public/parts/` are
modelled by the project in Blender from published dimensions (datasheets,
dimension drawings and specifications) and positions measured off product
photographs. No vendor board file, layout print or CAD model is used, so they
fall under [`LICENSE`](LICENSE). Product names, logos and silkscreen markings
shown on them belong to their owners and imply no endorsement.

## FastLED and helper-vendored libraries

- Generated sketches target the upstream FastLED library, pinned at 3.10.10.
- FastLED's upstream repository publishes the library under the MIT license.
- The source repo does not vendor FastLED by default, but the helper may clone
  FastLED into `backend/.fbuild-project/lib/FastLED/` at build time when using
  `fbuild`.
- If a packaged release ships that vendored copy or another bundled FastLED
  checkout, include FastLED's copyright and license text in the artifact.
- HUB75 firmware uses `ESP32-HUB75-MatrixPanel-DMA` 3.0.14 from
  `mrcodetastic/ESP32-HUB75-MatrixPanel-DMA`. The helper clones it lazily into
  `backend/.fbuild-project/lib/ESP32-HUB75-MatrixPanel-DMA/` only when a HUB75
  sketch is built. The library is MIT-licensed, Copyright (c) 2018-2032
  Faptastic; preserve its bundled `LICENSE.txt` if redistributing that checkout.
- Custom Display firmware uses LVGL 9.5.0 from `lvgl/lvgl`. The helper installs
  that exact Arduino library release or clones the exact `v9.5.0` tag lazily for
  fbuild; it does not track the default branch. LVGL is MIT-licensed, Copyright
  (c) 2025 LVGL Kft; preserve the checkout's `LICENCE.txt` when redistributing
  the cached runtime. The ST7789V panel and XPT2046 touch drivers remain
  project-authored inline code and introduce no additional library dependency.
- Other libraries the helper fetches, at pinned versions, only when a sketch
  needs them. They are downloaded onto the user's machine from their
  publishers and compiled into that user's firmware; the app package does
  not contain them.

  | Library | Version | License | Used for |
  | --- | --- | --- | --- |
  | [ESP32-audioI2S](https://github.com/schreibfaul1/ESP32-audioI2S) | 3.0.12 | GPL-3.0 | SD and internet-radio Music Player |
  | [arduino-audio-tools](https://github.com/pschatzmann/arduino-audio-tools) | 1.2.6 | GPL-3.0 | Bluetooth Music Player |
  | [ESP32-A2DP](https://github.com/pschatzmann/ESP32-A2DP) | 1.8.9 | Apache-2.0 | Bluetooth Music Player |
  | [Arduino-IRremote](https://github.com/Arduino-IRremote/Arduino-IRremote) | 4.7.1 | MIT | IR receiver |
  | [Pololu VL53L0X](https://github.com/pololu/vl53l0x-arduino) | 1.3.1 | MIT-style (Pololu) | VL53L0X distance sensor |
  | [Pololu VL53L1X](https://github.com/pololu/vl53l1x-arduino) | 1.3.1 | MIT-style (Pololu), with ST's BSD-3-Clause terms | VL53L1X distance sensor |
  | [Pololu VL53L4CD](https://github.com/pololu/vl53l4cd-arduino) | 1.0.0 | BSD-3-Clause Clear (ST and Pololu) | VL53L4CD distance sensor |
  | [Adafruit Zero I2S](https://github.com/adafruit/Adafruit_ZeroI2S) | 1.2.4 | MIT | SAMD I2S audio |
  | [Adafruit Zero DMA](https://github.com/adafruit/Adafruit_ZeroDMA) | 1.1.4 | MIT | SAMD I2S audio |

  Firmware built with a GPL-3.0 library is a combined work under GPL-3.0.
  That matters only to someone who distributes such firmware (for example,
  selling a device running it): they then owe its recipients the source.
  Building and running it on your own hardware carries no obligation.

## Stefan Petrick / AnimARTrix

- The Color Trails node is adapted from prototype code and visual work by
  Stefan Petrick, creator of [AnimARTrix](https://github.com/StefanPetrick/animartrix).
  That attribution is preserved in the node-library description, README, source,
  and generated firmware comments.
- The Color Trails implementation does not copy AnimARTrix source files. It adds
  Studio-specific preview/codegen parity, audio mappings, selectable line/border
  injection, selectable scrolling/morphing flow, and capped subpixel advection.
- AnimARTrix itself is published under CC BY-NC-SA 4.0 and asks commercial users
  to contact Stefan. Future direct ports or derivatives must retain attribution,
  comply with that license (including its non-commercial/share-alike terms), or
  be covered by separate permission; they must not be treated as MIT merely
  because they live in this repository.
- Design Studio for FastLED's AnimARTrix node is kept in the isolated `src/animartrix/`
  module under CC BY-NC-SA 4.0. Its initial effect set is Water, Polar Waves,
  RGB Blobs, Spiralus, and Complex Kaleido. The adaptation adds normalized
  matrix coordinates, paired TypeScript/C++ renderers, smoothing, and structural
  bass/mids/treble/kick/snare/hi-hat/beat mappings. Generated firmware carries
  Stefan's name, the upstream URL, and the license identifier.

## Demo music

- `public/demo-music/Ethereal Pulse.mp3` was generated with ACE-Step v1.5
  (`acestep-v15-xl-turbo`) on acemusic.ai, operated by TimeDomain Inc. Its
  terms allow ACE-Step v1.5 output to be used for personal and commercial
  purposes on any plan, with attribution appreciated but not required. The
  ACE-Step project (MIT) asks that AI involvement be disclosed: this track is
  AI-generated. The file was re-encoded to a tag-free 160 kbps MP3 with 1.5 dB
  of headroom.

## Generated and packaged artifacts

- Generated `.ino` sketches are project/user output and do not embed FastLED's
  license text themselves, but they assume the target build environment has the
  upstream libraries installed.
- The shipped PNG app icons are derived from the repo's own `public/icon.svg`,
  so no extra third-party attribution is currently required for those
  generated files.
- Helper-produced `.fbuild-project/` contents and any future desktop packages
  may pull in additional upstream material at build time; if those artifacts
  are redistributed, include the corresponding upstream license texts alongside
  them.

## Helper-side dependencies

- The helper's direct Python dependencies are pinned in
  `backend/requirements.txt`, `backend/requirements-dev.txt`, and
  `backend/requirements-packaging.txt`.
- The helper's transitive dependency graph is locked in
  `backend/constraints.txt`.
- Review those files when preparing a release that redistributes the helper as
  a prebuilt package rather than as source.
- Portable desktop bundles include the Python runtime plus FastAPI (MIT),
  Uvicorn (BSD-3-Clause), python-multipart (Apache-2.0), pyserial
  (BSD-3-Clause), fbuild 2.5.61 (AGPL-3.0-only since 2026-08-18; earlier
  releases were BSD-3-Clause), and esptool 5.3.1 (GPL-2.0-or-later).
  The packager walks the installed metadata from those packages to every
  distribution they require on the build platform (Starlette, Pydantic,
  AnyIO, h11 and the rest for the helper; cryptography, PyYAML, rich, click
  and the rest inside the esptool program), copies each one's license files
  into `third-party-licenses/` with the Python runtime's own (PSF-2.0)
  `LICENSE.txt`, and emits a version/license/source manifest there.
  fbuild's wheel ships no license file, so its AGPL text is kept in
  `desktop/assets/licenses/fbuild-LICENSE.txt` and copied in.
- fbuild and esptool are bundled unmodified, as separate programs the helper
  runs; the helper does not import their code. Their complete source for the
  bundled versions is at
  [FastLED/fbuild v2.5.61](https://github.com/FastLED/fbuild/tree/v2.5.61) and
  [espressif/esptool v5.3.1](https://github.com/espressif/esptool/tree/v5.3.1),
  and the manifest names both.
- Tools downloaded at run time, not bundled: on first use the helper fetches
  [Arduino CLI](https://github.com/arduino/arduino-cli) 1.5.1 (GPL-3.0) and
  the board platforms, compilers and cores a board needs, from their
  publishers (for example
  [pioarduino platform-espressif32](https://github.com/pioarduino/platform-espressif32),
  Apache-2.0, and [arduino-pico](https://github.com/earlephilhower/arduino-pico),
  LGPL-2.1). They are installed on the user's machine under their own
  licenses and are not redistributed with the app.
- The Windows bundle also includes pywebview (BSD-3-Clause), pythonnet (MIT),
  clr-loader (MIT), Bottle (MIT) and proxy_tools (MIT) for its native window,
  plus the Microsoft WebView2 SDK assemblies that pywebview ships, which are
  redistributable under the WebView2 SDK license. The WebView2 Runtime that
  draws the window is part of Windows and is not bundled.
- PyInstaller is the build tool. Its GPLv2-or-later bootloader exception permits
  distributing generated bundles under the application's license; the build
  also includes PyInstaller's supplied license file for transparency.

## Note

This file is an operational release checklist, not legal advice. When in doubt,
review the upstream license texts before redistributing a bundled artifact.
