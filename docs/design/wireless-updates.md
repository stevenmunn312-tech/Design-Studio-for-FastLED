# Wireless updates (OTA) for ESP32 and ESP8266

Status: implemented and confirmed on hardware (see the
[support matrix](../release/beta-support-matrix.md#network-and-export-features-confirmed-on-hardware)).

A board that is already mounted in a ceiling or a sealed box can take a new sketch over the
network. The first upload still goes over USB: it installs the listener and, on an ESP32, a flash
layout with room for two programs.

## Goals

- The same Upload button, progress, console and Cancel as a USB upload, with **Over the network** as
  one more choice beside the USB ports.
- Normal sketches, slideshows and the Music Player all take updates the same way.
- A failed or cancelled transfer leaves the old program running.
- Off by default, and a sketch with it off is byte for byte the sketch it was before.

Not covered: writing songs and shows to a card, wiring tests, the Stream Receiver, touch
calibration, the serial monitor and Live Stream. They stay on USB. Nothing works across the
internet: the computer and the board share a local network.

## Approaches

| Approach | Why it was or was not chosen |
|---|---|
| **The build tools push the program over HTTP, with a Digest login** (chosen) | The computer connects out to the board, so Windows Firewall has nothing to ask. The password itself is never sent. It uses the web server library both ESP cores ship |
| ArduinoOTA | The board connects back to the computer, which raises a firewall prompt and fails quietly when it is refused |
| A page on the board to upload a file from a browser | A manual export and upload for each change, outside the app's Upload button |
| HTTPS | Needs a certificate on the board and about 40 KB of free RAM, which an ESP8266 running LEDs does not have |
| The board fetches the program from a server | Needs a server that stays up, and a way to tell each board about it |

## The switch, the password and the address

`wirelessUpdates` is a Board property, off by default, in the Board's Network settings. It is
offered on the boards `fqbnServesWebRemote` names: every ESP8266, and every ESP32 except the H2 and
P4. Turning it on makes the Board itself a network user (`usesNetwork`), so the sketch joins the
network even when nothing else in it does.

The update password and an optional typed address are kept with the Wi-Fi password in this
browser's `networkCredentials` store, under the Board's id. They never enter the project. The
address is there for the same reason as the MQTT broker's: a shared project must not choose where a
program containing the Wi-Fi password is sent. Turning the switch on writes a random password. A
typed one needs at least 12 characters, because a recorded Digest login can be guessed at offline.

The upload goes to the typed address, else the Board's static IP, else `<hostname>.local`.

The network choice is a flag of its own (`overNetwork`), saved per board with the project's other
upload choices. It is not a value of `selectedPort`: the serial monitor, calibration and the tests
all read that as a USB port, and it stays chosen behind the flag. The flag counts only while the
board's switch is on. `useUploadPort` answers where uploads go for every surface that says so.

`wirelessUpdateValidationIssues` stops a build with the switch on and a board that cannot take
updates, a password that cannot be used, or an address that is not one. A sketch built without a
password would carry no listener, and only USB could reach that board again.

## On the board

`src/codegen/peripherals/wirelessUpdateCpp.ts` emits one block for all three generators. It has a
web server of its own on port 8032, apart from the Web Remote and the radio's station page.

- `GET /fls-update` answers a Digest login with one line: the chip family, the free room for a
  program and, on an ESP8266, whether it must be reset by hand first.
- `POST /fls-update?size=<bytes>&md5=<hash>` takes the program as one multipart file.

The login is checked at the first byte of the file, before anything is erased. The Digest hash
covers the request's address, and the listener insists that the address signed is the one asked
for, so a login recorded from one update cannot carry a different program: its size and MD5 are in
that address. Basic logins are refused.

Once a login is accepted the listener stops the audio and blanks the LEDs, then writes. The
updater checks the MD5 before it marks the new program as the one to start. Success restarts into
the new program. Failure after writing began restarts into the old one, because by then the LEDs
and audio are already stopped.

The listener is serviced at the top of `loop()`, after only a card transfer over USB. The transfer runs
inside that call, so nothing draws while it lasts.

`#define FLS_WIRELESS_UPDATE_PORT` marks the sketch. The build tools read the marker, so a capacity
check, an upload, an exported binary and a show all pick the two-program layout without a request
field that one of them could forget.

## Two-program flash layouts

The app's ESP32 builds normally use `huge_app.csv`, one 3 MB program slot. An update needs two.
The table is `_OTA_PARTITIONS` in `backend/toolchain.py`, mirrored for exported PlatformIO
projects. fbuild builds these sketches in a twin of the board's environment with `_ota` on its name.

| Flash | Layout | Each slot |
|---|---|---|
| 4 MB, or unknown | `min_spiffs.csv` | 1.88 MB |
| 8 MB | `default_8MB.csv` | 3.19 MB |
| 16 MB | `default_16MB.csv` (fbuild), `app3M_fat9M_16MB` (arduino-cli) | 6.25 MB, 3 MB |

Three small Arduino CLI boards have no `min_spiffs` menu entry and use `default`, 1.25 MB a slot.
An ESP8266 needs no other layout: its core writes the new program into free flash and copies it
down at the restart. The program and its successor must both fit, about 1 MB each on a 4 MB board.

On an ESP32 the capacity meter measures against the slot. On either chip the sender compares the
program with the room the board reports and refuses one that is too big before it sends anything.

## What it costs

Measured on 2026-12-31 with fbuild 2.5.61 on one small pattern sketch (Plasma on 64 LEDs), in bytes
of flash and static RAM:

| Sketch | Classic ESP32 | ESP8266 (D1 mini) |
|---|---|---|
| Wireless updates off | 316,407 / 24,224 | 300,431 / 29,888 |
| Wi-Fi joined, no listener | 924,051 / 47,760 | 302,923 / 29,984 |
| Wi-Fi and ArduinoOTA | 1,000,227 / 53,600 | 346,299 / 30,540 |
| Wi-Fi and this listener | 1,016,047 / 51,864 | 361,631 / 30,760 |

Most of the ESP32's cost is Wi-Fi itself, which a sketch that already uses the network has paid.

An ESP32 records which slot to start in its `otadata` partition. The pinned fbuild never writes that
partition, so a USB upload after a wireless one would write the first slot and keep starting the
second. `_select_first_slot` in `backend/firmware.py` resets the record before such a USB upload.

## Sending

`backend/wireless_update.py` uses only the standard library. It resolves the name once, refuses any
address that is not on a local network, asks for the challenge, checks
the chip family and the free room, then streams the file and prints
the same `(NN %)` lines a USB upload does. After the board restarts it waits for the listener to
answer again, and says so if it does not.

The chip check matters because one browser keeps one address per Board id, so a second project can
still name the first one's board, and an ESP8266 would install an ESP32's program without noticing.

A sketch without the marker is refused over the network: it would run, and the board could then
only be reached by USB.

## Limits

- The program crosses the network unencrypted, and it holds the Wi-Fi password. Use a network whose
  other users are trusted.
- A new program that crashes before `loop()` takes the listener with it. USB is the way back.
- An ESP8266 that was just flashed over serial must be reset once by hand before its first wireless
  update, or it cannot restart itself afterwards.
- Changing the update password takes effect with the next upload: the board still holds the old one
  until then, so change it over USB.
