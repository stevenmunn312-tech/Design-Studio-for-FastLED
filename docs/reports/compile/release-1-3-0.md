# 1.3.0 compile matrix

Compile evidence for the 1.3.0 release, on fbuild 2.5.61 and Arduino CLI 1.5.1
with FastLED 3.10.10. Nothing here was flashed; the
[support matrix](../../release/beta-support-matrix.md) decides what is supported.

The `Compile matrix` workflow built it on GitHub's `windows-latest` runners in one
[run](https://github.com/stevenmunn312-tech/Design-Studio-for-FastLED/actions/runs/53150876526)
from commit `f7dcdc5`: 391 builds, 252 on Arduino CLI and 139 on fbuild, 390 passed.
The plan leaves out a build that another one already covers, so an engine missing
below means "not built", not "failed".

The one failure was in the plan. It sent `wireless-updates/music-bluetooth` to
fbuild, which the app never does: the Bluetooth Music Player builds with Arduino
CLI only. That sketch passed on Arduino CLI on the maintainer's PC (flash
1,798,495 B, RAM 69,248 B), and the plan now skips it on fbuild.

## Boards

A pattern sketch compiles for these targets. Fixture names are those in
`scripts/compile-fixtures/`.

| Target | Arduino CLI | fbuild |
| --- | --- | --- |
| `d1` | yes | yes |
| `feather-esp32-v2` | yes | |
| `feather-nrf52840` | yes | yes |
| `feather-s2` | yes | yes |
| `feather-s3` | yes | yes |
| `huzzah` | yes | yes |
| `lolin-c3-mini` | yes | yes |
| `lolin-s2-mini` | yes | yes |
| `lolin-s3` | yes | yes |
| `megaavr` | yes | |
| `micro` | yes | yes |
| `nrf52840-dk` | yes | yes |
| `pico-2-w` | yes | yes |
| `pico-w` | yes | |
| `pro-micro` | | yes |
| `qtpy-s2` | yes | yes |
| `renesas` | yes | |
| `rp2040` | yes | |
| `samd` | yes | |
| `samd51` | yes | |
| `stm32` | yes | |
| `teensy` | yes | |
| `xiao-c3` | yes | |
| `xiao-c6` | yes | yes |
| `xiao-nrf52840` | yes | yes |

## Features first compiled here

| Feature | Fixtures | Engines |
| --- | --- | --- |
| Home Assistant | `v1-variants/home-assistant` on ESP32, `home-assistant-player` on ESP32-S3 | both |
| Home Assistant in a slideshow | `v1-variants/home-assistant-show` on ESP32-S3 | Arduino CLI |
| Wireless updates | `wireless-updates/normal-esp8266`, `music-radio-page` on ESP32 | both |
| Wireless updates in shows | `wireless-updates/show-listening`, `music-radio`, `music-bluetooth` on ESP32 | Arduino CLI |
| Designed Web Remote pages with live items | `web-remote/live-player` on ESP32, `designed-show-esp8266` | both |
| 32-control Web Remote | `web-remote/list-32` on ESP32 and ESP8266 | Arduino CLI |
| Web Remote Show starter | `web-remote/starter-show` on ESP32 | both |
| SK6822 and APA106 chipsets | `review-gaps/chipsets-rails-c6-rmt` | both |
| SK6822 and APA106, plain `addLeds` | `review-gaps/chipsets-rails-esp32` | Arduino CLI |

## Not covered

- The PlatformIO export, which this matrix does not build
  ([record](boards-and-links.md)).
- Whether any of it runs.
