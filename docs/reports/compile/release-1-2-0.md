# 1.2.0 compile matrix

Compile evidence for the 1.2.0 release, on fbuild 2.5.61 and Arduino CLI 1.5.1
with FastLED 3.10.10. Nothing here was flashed; the
[support matrix](../../release/beta-support-matrix.md) decides what is supported.

The `Compile matrix` workflow built it on GitHub's `windows-latest` runners, on
26 and 27 December 2026, in three runs:

| Run | Commit | Built | Result |
| --- | --- | ---: | --- |
| [51995819681](https://github.com/stevenmunn312-tech/Design-Studio-for-FastLED/actions/runs/51995819681) | `6392542` | 350 of 368 | 347 pass, 3 fail |
| [52000370720](https://github.com/stevenmunn312-tech/Design-Studio-for-FastLED/actions/runs/52000370720) | `3649f09` | 37 of 37 | 37 pass |
| [52027988145](https://github.com/stevenmunn312-tech/Design-Studio-for-FastLED/actions/runs/52027988145) | `30a8a40` | 31 of 31 | 31 pass |

The second run built what the first missed. The third rebuilt the audio sketches
that the last firmware fix changed. Every planned build passes on the newest commit
that built it. The plan leaves out a build that another one already covers, so an
engine missing below means "not built", not "failed".

## Faults it found

- The helper had no Arduino CLI board-package address for the XIAO nRF52840 or the
  SparkFun Pro Micro. Fixed in `af3297d42`.
- An SD show of 133 patterns did not link on the ESP32-S3
  (`literal target out of range`). Fixed in `30a8a40bb`.
- The XIAO nRF52840 link command passed Windows' length limit on fbuild
  ([runbook §19](../../runbooks/fbuild-workarounds.md#19-xiao-nrf52840-the-link-command-can-pass-windows-length-limit)).
  The workflow now builds in a folder of the installed app's length.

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
| LED driver choice | `led-drivers/s3-lcd-clockless`, its show, `c6-rmt`, `h2-rmt` | both |
| Data lanes | `lanes/esp32-multi-output`, `lanes/esp32-diagnostic` | both |
| Data lanes, Uno | `lanes/uno-normal` | Arduino CLI |
| HLK-LD2410C presence | `presence/normal` on ESP32 | Arduino CLI |
| Internet radio player | `review-gaps/player-radio` on ESP32 | both |
| SK9822 and HD107 chipsets | `review-gaps/chipsets-apa102-family-esp32` | both |
| VL53L4CD distance | `vl53l4cd/normal` on ESP32 | both |
| ESP-NOW Input | `v1-variants/esp-now-input-esp8266`, `esp-now-input-show` on ESP32-C6, `esp-now-sender` on ESP32-S3 | both |
| ESP-NOW Input on Wi-Fi | `v1-variants/esp-now-input-wifi` on ESP32 | Arduino CLI |

## Not covered

- The RGB strip load on a four-channel switch and the classic ESP32's I2S LED
  driver, which the plan did not build.
- Whether any of it runs.
