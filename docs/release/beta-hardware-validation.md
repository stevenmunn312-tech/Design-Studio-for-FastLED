# Beta Hardware Validation

Opt-in community reports expand the list of tested builds. The Upload tab's
**Share a report...** button prepares a report for the current board, engine,
LED target, layout, and graph features, and says what the report would add to
the tested list. The [support matrix](beta-support-matrix.md) records what the
reports prove.

## Tester flow

1. Configure the LED output and run the relevant hardware action.
2. Choose **Share a report...** on the Upload tab. After a successful upload
   of a setup not yet on the tested list, the status bar also invites one;
   no form opens by itself.
3. Enter the exact host OS/build and browser version. Browser user-agent data
   cannot reliably expose a Windows edition/build or Linux distribution.
4. Mark each physical observation **Pass**, **Fail**, or **Not tested**. Compile
   success is not a substitute for seeing the LEDs and peripherals work.
5. Expand **Review the exact report text** and inspect the complete payload.
6. Copy the Markdown report, download the structured JSON, or open the
   pre-filled GitHub issue. The tester performs the final submission; Studio
   never sends a report automatically.

## Included and excluded data

The report includes the Studio version, timestamp, board/FQBN, build engine and
version, LED chipset and color order, matrix/layout settings, safe GPIO wiring,
power/output settings, a hash/count for a custom XY map, PSRAM mode, relevant
show/audio features, measured capacity when it belongs to the selected target,
the tester's answers, and freeform notes.

It deliberately excludes serial-port names, project names/content, generated
code, media, Wi-Fi details, filesystem paths, and device identifiers. A tester
must be able to see the exact Markdown report before the GitHub action becomes
available. At least one physical result plus exact OS/browser fields are
required; partial and failed results are welcome and must not be promoted to a
supported row.

## Maintainer triage

For each received report:

1. Confirm that the configuration key and human-readable fields agree.
2. Separate toolchain-only results from real physical observations.
3. Ask for clarification when power supply, wiring, layout, or failure symptoms
   are ambiguous. Never infer a pass from a blank or **Not tested** answer.
4. Record useful partial evidence under "Recorded validations that are not yet
   full support rows" in `beta-support-matrix.md`.
5. Promote a Supported row only when the exact host/browser, controller,
   chipset, dimensions/layout, build engine, upload method, and physical scope
   have a dated passing record. Repeated independent reports raise confidence
   but do not silently broaden the row beyond what was tested.

## SD-show validation checklist

The ESP32-S3 SD show has a supported row. Use this checklist for the classic
ESP32 and any other board or card setup, with the **Music-synced SD Show**
starter. Record each item as its own observation:

- The player sketch compiles and flashes once.
- Music and `.show` files reach the SD card without truncation or path errors
  through the player's built-in receiver.
- The player mounts the card after reboot and starts the intended track.
- I2S audio is clean at a conservative volume on the reported BCLK/LRC/DOUT
  pins.
- LEDs render the intended pattern set and the baked energy and beat changes.
- Audio and visuals stay in sync at the start, middle and end of one full song.
- Reboot, USB reconnect and a second complete upload work.
- Collection-driven group-input modulation is tested separately and called out;
  never bundle it into the basic SD row.
- Record firmware flash/RAM, host/browser versions, board/module, card
  capacity and filesystem, LED power supply and the observed result.

Use a short test track and conservative LED brightness first, and confirm SD and
LED power and wiring before a long run. A passing report moves that exact
combination out of the experimental list; it does not validate every card,
amplifier or DAC, song format, board or layout. The classic ESP32 run on
2026-07-28 failed; its four defects (acknowledgement timeout, partition table,
`ESP32-audioI2S` buffer size, DAC/time APIs) were fixed with no confirming pass.
