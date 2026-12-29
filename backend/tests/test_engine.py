"""Build-engine selection and FQBN <-> fbuild-environment translation — pure
logic, no subprocess/hardware involved."""
import stat
import threading
import time

import pytest

import firmware
import toolchain
import app


def test_active_engine_prefers_fbuild_when_no_saved_preference(monkeypatch):
    monkeypatch.setattr(toolchain, "_load_config", lambda: {})
    monkeypatch.setattr(toolchain, "_FBUILD_BIN", "/fake/fbuild")
    monkeypatch.setattr(toolchain, "_ARDUINO_CLI", "/fake/arduino-cli")
    assert toolchain._active_engine() == "fbuild"


def test_active_engine_falls_back_to_arduino_cli_when_fbuild_missing(monkeypatch):
    monkeypatch.setattr(toolchain, "_load_config", lambda: {})
    monkeypatch.setattr(toolchain, "_FBUILD_BIN", None)
    monkeypatch.setattr(toolchain, "_ARDUINO_CLI", "/fake/arduino-cli")
    assert toolchain._active_engine() == "arduino-cli"


def test_active_engine_falls_back_to_fbuild_when_arduino_cli_missing(monkeypatch):
    monkeypatch.setattr(toolchain, "_load_config", lambda: {})
    monkeypatch.setattr(toolchain, "_FBUILD_BIN", "/fake/fbuild")
    monkeypatch.setattr(toolchain, "_ARDUINO_CLI", None)
    assert toolchain._active_engine() == "fbuild"


def test_active_engine_honours_saved_preference_when_available(monkeypatch):
    monkeypatch.setattr(toolchain, "_load_config", lambda: {"engine": "arduino-cli"})
    monkeypatch.setattr(toolchain, "_FBUILD_BIN", "/fake/fbuild")
    monkeypatch.setattr(toolchain, "_ARDUINO_CLI", "/fake/arduino-cli")
    assert toolchain._active_engine() == "arduino-cli"


def test_active_engine_honours_explicit_fbuild_choice_when_available(monkeypatch):
    monkeypatch.setattr(toolchain, "_load_config", lambda: {"engine": "fbuild"})
    monkeypatch.setattr(toolchain, "_FBUILD_BIN", "/fake/fbuild")
    monkeypatch.setattr(toolchain, "_ARDUINO_CLI", "/fake/arduino-cli")
    assert toolchain._active_engine() == "fbuild"


def test_active_engine_ignores_saved_preference_when_unavailable(monkeypatch):
    # Saved "arduino-cli" but arduino-cli isn't actually installed -> falls
    # through to the default rather than reporting an engine that can't run.
    monkeypatch.setattr(toolchain, "_load_config", lambda: {"engine": "arduino-cli"})
    monkeypatch.setattr(toolchain, "_FBUILD_BIN", "/fake/fbuild")
    monkeypatch.setattr(toolchain, "_ARDUINO_CLI", None)
    assert toolchain._active_engine() == "fbuild"


def test_active_engine_returns_arduino_cli_when_neither_installed(monkeypatch):
    monkeypatch.setattr(toolchain, "_load_config", lambda: {})
    monkeypatch.setattr(toolchain, "_FBUILD_BIN", None)
    monkeypatch.setattr(toolchain, "_ARDUINO_CLI", None)
    assert toolchain._active_engine() == "arduino-cli"


def test_find_interpreter_esptool_uses_python_scripts_directory(tmp_path, monkeypatch):
    scripts = tmp_path / "Scripts"
    scripts.mkdir()
    executable = scripts / ("esptool.exe" if toolchain.os.name == "nt" else "esptool")
    executable.write_bytes(b"tool")
    monkeypatch.setattr(toolchain.sysconfig, "get_path", lambda name: str(scripts))
    monkeypatch.setattr(toolchain.sys, "executable", str(tmp_path / "python"))
    monkeypatch.delattr(toolchain.sys, "frozen", raising=False)

    assert toolchain._find_interpreter_esptool() == str(executable)


def test_find_interpreter_esptool_uses_frozen_tools_directory(tmp_path, monkeypatch):
    # desktop/build.py copies the frozen esptool into <app>/tools, beside the
    # launcher. A requirements.txt install puts the console script in the
    # interpreter's scripts directory instead. Either layout must resolve,
    # or every ESP32 fbuild deploy reports the tool as missing.
    executable_name = "esptool.exe" if toolchain.os.name == "nt" else "esptool"
    app_dir = tmp_path / "Design Studio for FastLED"
    tools = app_dir / "tools"
    tools.mkdir(parents=True)
    bundled = tools / executable_name
    bundled.write_bytes(b"tool")
    scripts = tmp_path / "empty-scripts"
    scripts.mkdir()
    monkeypatch.setattr(toolchain.sysconfig, "get_path", lambda name: str(scripts))
    monkeypatch.setattr(toolchain.sys, "executable", str(app_dir / "Design Studio for FastLED.exe"))
    monkeypatch.setattr(toolchain.sys, "frozen", True, raising=False)
    build = tmp_path / "build"
    monkeypatch.setattr(toolchain, "_BUILD_DIR", build)

    resolved = toolchain._find_interpreter_esptool()
    if toolchain.os.name == "nt":
        # Windows hands fbuild a copy outside the install folder.
        assert resolved == str(build / "tools" / executable_name)
    else:
        assert resolved == str(bundled)


def test_stage_outside_install_copies_once_and_refreshes_on_update(tmp_path, monkeypatch):
    # The packaged app's fbuild daemon cannot launch esptool from the install
    # folder (2026-11-26), so the frozen Windows helper hands it a copy. An app
    # update must replace a stale copy; an unchanged one is not rewritten.
    bundled = tmp_path / "app" / "tools" / "esptool.exe"
    bundled.parent.mkdir(parents=True)
    bundled.write_bytes(b"v1")
    build = tmp_path / "build"
    monkeypatch.setattr(toolchain, "_BUILD_DIR", build)

    staged = toolchain.Path(toolchain._stage_outside_install(bundled))
    assert staged == build / "tools" / "esptool.exe"
    assert staged.read_bytes() == b"v1"

    staged.write_bytes(b"v1")  # same size, new mtime: still treated as stale
    toolchain.os.utime(staged, (1, 1))
    toolchain._stage_outside_install(bundled)
    assert int(staged.stat().st_mtime) == int(bundled.stat().st_mtime)

    bundled.write_bytes(b"version 2")
    toolchain._stage_outside_install(bundled)
    assert staged.read_bytes() == b"version 2"
    assert not (build / "tools" / "esptool.exe.partial").exists()


def test_stage_outside_install_falls_back_to_the_bundled_tool(tmp_path, monkeypatch):
    bundled = tmp_path / "esptool.exe"
    bundled.write_bytes(b"tool")
    blocker = tmp_path / "build"
    blocker.write_bytes(b"")  # a file where the build root should be
    monkeypatch.setattr(toolchain, "_BUILD_DIR", blocker)

    assert toolchain._stage_outside_install(bundled) == str(bundled)


def test_parse_fqbn_splits_base_and_psram_option():
    assert toolchain._parse_fqbn("esp32:esp32:esp32s3") == ("esp32:esp32:esp32s3", None)
    assert toolchain._parse_fqbn("esp32:esp32:esp32s3:PSRAM=opi") == ("esp32:esp32:esp32s3", "opi")
    assert toolchain._parse_fqbn("esp32:esp32:esp32s3:PSRAM=enabled") == ("esp32:esp32:esp32s3", "qspi")
    assert toolchain._parse_fqbn("arduino:avr:uno") == ("arduino:avr:uno", None)


def test_parse_fqbn_ignores_unknown_menu_option():
    base, psram = toolchain._parse_fqbn("esp32:esp32:esp32s3:CPUFreq=240")
    assert base == "esp32:esp32:esp32s3"
    assert psram is None


def test_arduino_fqbn_resolves_the_n16r8_physical_partition():
    assert toolchain._arduino_fqbn(
        "esp32:esp32:esp32s3:PSRAM=opi", 16,
    ) == (
        "esp32:esp32:esp32s3:PSRAM=opi,FlashSize=16M,"
        "PartitionScheme=app3M_fat9M_16MB"
    )


def test_arduino_fqbn_replaces_stale_physical_options_without_duplicates():
    assert toolchain._arduino_fqbn(
        "esp32:esp32:esp32s3:FlashSize=4M,PartitionScheme=default,PSRAM=opi",
        16,
        True,
    ) == (
        "esp32:esp32:esp32s3:FlashSize=16M,"
        "PartitionScheme=app3M_fat9M_16MB,PSRAM=opi,CDCOnBoot=cdc"
    )


def test_arduino_fqbn_leaves_the_partition_menu_alone_where_the_core_has_no_huge_app():
    assert toolchain._arduino_fqbn("esp32:esp32:lolin_s3") == "esp32:esp32:lolin_s3"
    assert toolchain._arduino_fqbn("esp32:esp32:adafruit_feather_esp32_v2") == "esp32:esp32:adafruit_feather_esp32_v2"
    assert toolchain._arduino_fqbn("esp32:esp32:lolin_s2_mini") == "esp32:esp32:lolin_s2_mini:PartitionScheme=huge_app"


def test_arduino_fqbn_names_the_stm32duino_board_and_chip():
    assert toolchain._arduino_fqbn("STMicroelectronics:stm32:blackpill_f411ce") == (
        "STMicroelectronics:stm32:GenF4:pnum=BLACKPILL_F411CE"
    )
    # A menu value the caller already set is kept beside the chip.
    assert toolchain._arduino_fqbn("STMicroelectronics:stm32:bluepill_f103c8:usb=CDCgen") == (
        "STMicroelectronics:stm32:GenF1:usb=CDCgen,pnum=BLUEPILL_F103C8"
    )
    # fbuild keeps the app's id, which is a PlatformIO board.
    assert toolchain._fbuild_env_for_fqbn("STMicroelectronics:stm32:nucleo_f429zi") is not None


def test_arduino_fqbn_builds_the_nano_esp32_with_gpio_numbers():
    # Its core defaults to D/A numbering; every generated sketch uses GPIO
    # numbers, and its partition menu has no huge_app.
    assert toolchain._arduino_fqbn("esp32:esp32:nano_nora") == (
        "esp32:esp32:nano_nora:PinNumbers=byGPIONumber,PartitionScheme=default"
    )


def test_arduino_fqbn_builds_the_pro_micro_5v_at_16_mhz():
    # SparkFun's cpu menu lists the 3.3 V, 8 MHz part first, and arduino-cli
    # takes the first value when none is given.
    assert toolchain._arduino_fqbn("SparkFun:avr:promicro") == (
        "SparkFun:avr:promicro:cpu=16MHzatmega32U4"
    )


def test_arduino_fqbn_gives_the_wt32_eth01_the_huge_app_partition():
    # Its board menu carries huge_app, like every classic ESP32 the helper knows.
    assert toolchain._arduino_fqbn("esp32:esp32:wt32-eth01") == (
        "esp32:esp32:wt32-eth01:PartitionScheme=huge_app"
    )


def test_feather_m0_express_builds_its_own_variant() -> None:
    # The Express variant moves SDA/SCL to 26/27 and puts the SPI flash on
    # D2-D4; building it as the plain Feather M0 would misnumber those pins.
    meta = toolchain._PIO_BOARDS["adafruit:samd:adafruit_feather_m0_express"]
    assert meta == {"platform": "atmelsam", "board": "adafruit_feather_m0_express"}


def test_arduino_fqbn_does_not_invent_flash_for_an_unknown_board():
    fqbn = "someone:elses:board:PSRAM=opi"
    assert toolchain._arduino_fqbn(fqbn, 16, True) == fqbn


def test_fbuild_keeps_psram_with_multiple_board_menu_options():
    for options in ("PSRAM=opi,FlashSize=16M", "FlashSize=16M,PSRAM=opi,CPUFreq=240"):
        assert toolchain._fbuild_env_for_fqbn(f"esp32:esp32:esp32s3:{options}", 16) == "esp32_esp32_esp32s3_opi"
    assert toolchain._parse_fqbn("esp32:esp32:esp32s3:Unrelated=opi")[1] is None


def test_env_id_slugifies_and_suffixes():
    assert toolchain._env_id("esp32:esp32:esp32s3") == "esp32_esp32_esp32s3"
    assert toolchain._env_id("esp32:esp32:esp32s3", "opi") == "esp32_esp32_esp32s3_opi"


def test_fbuild_env_for_fqbn_known_board_with_psram():
    assert toolchain._fbuild_env_for_fqbn("esp32:esp32:esp32s3:PSRAM=opi") == "esp32_esp32_esp32s3_opi"


def test_fbuild_env_for_fqbn_unknown_board_returns_none():
    assert toolchain._fbuild_env_for_fqbn("someone:elses:board") is None


def test_fbuild_env_for_fqbn_drops_unsupported_psram_option():
    # esp32:esp32:esp32 only maps "qspi", not "opi" -> build without PSRAM
    # rather than fail outright.
    env = toolchain._fbuild_env_for_fqbn("esp32:esp32:esp32:PSRAM=opi")
    assert env == "esp32_esp32_esp32"


def test_write_fbuild_ini_emits_a_section_per_board_and_psram_variant(tmp_path, monkeypatch):
    ini_path = tmp_path / "platformio.ini"
    monkeypatch.setattr(toolchain, "_FBUILD_INI_PATH", ini_path)

    toolchain._write_fbuild_ini()
    text = ini_path.read_text(encoding="utf-8")

    for base_fqbn, meta in toolchain._PIO_BOARDS.items():
        assert f"[env:{toolchain._env_id(base_fqbn)}]" in text
        assert f"board = {meta['board']}" in text
        for psram_id in meta.get("psram_memory_type", {}):
            assert f"[env:{toolchain._env_id(base_fqbn, psram_id)}]" in text

    # ESP32 boards get the CORE_DEBUG_LEVEL workaround; non-espressif boards don't.
    assert "-DCORE_DEBUG_LEVEL=0" in text
    uno_section = text.split("[env:arduino_avr_uno]")[1].split("[env:")[0]
    assert "CORE_DEBUG_LEVEL" not in uno_section

    # ESP32 boards also get -DNO_GFX=1, unconditionally — the vendored HUB75
    # DMA library (_ensure_fbuild_hub75_lib) needs it to drop its Adafruit_GFX
    # dependency, which isn't vendored (confirmed by a real build failure:
    # "Adafruit_GFX.h: No such file or directory"). Harmless for every other
    # ESP32 sketch since the macro is only consulted inside that header.
    assert "-DNO_GFX=1" in text
    assert "NO_GFX" not in uno_section

    # Every ESP32 env names one pinned pioarduino release, never the moving
    # `stable` a bare `espressif32` fetches.
    esp32_section = text.split("[env:esp32_esp32_esp32]")[1].split("[env:")[0]
    assert f"platform = {toolchain._FBUILD_ESP32_PLATFORM}" in esp32_section
    assert "platform = espressif32\n" not in text
    assert "platform = atmelavr" in uno_section

    assert "build_unflags" not in text
    # fbuild carries the SAMD51 identity into library sources itself.
    feather_m4_section = text.split("[env:adafruit_samd_adafruit_feather_m4]")[1].split("[env:")[0]
    assert "__SAMD51" not in feather_m4_section
    # FastLED 3.10.10 builds on SAMD51 as released: no alias or SPI override.
    assert "EIC_IRQn" not in feather_m4_section
    assert "FASTLED_FORCE_SOFTWARE_SPI" not in feather_m4_section

    # Base (non-PSRAM) ESP32 envs get the huge_app.csv partition table — the
    # stock default.csv's 1.31MB OTA app slots are too small for the
    # audio-heavy music-sync Player sketch. Non-ESP32 boards don't.
    esp32_section = text.split("[env:esp32_esp32_esp32]")[1].split("[env:")[0]
    assert "board_build.partitions = huge_app.csv" in esp32_section
    assert "board_build.partitions" not in uno_section


def test_fbuild_size_report_keeps_sane_ram_percentage():
    report = firmware._fbuild_size_report([
        "Flash: 4.45KB / 31.50KB (14.1%)\n",
        "RAM:   367 bytes / 2.00KB (17.9%)\n",
    ])

    assert report == {"flash": 14, "ram": 17}


def test_fbuild_size_report_keeps_an_over_100_percent_reading():
    # This used to be discarded, because fbuild's ESP32 RAM line counted
    # sections that were not the board's SRAM (fixed upstream in 2.5.17). The
    # discard hid the worse case: fbuild reports "build succeeded" for an AVR
    # image at 2059.8% of RAM, and the percentage is the only evidence there is.
    report = firmware._fbuild_size_report([
        "Flash: 665.41KB / 8.00MB (8.1%)\n",
        "RAM:   1.28MB / 320.00KB (409.2%)\n",
        "build succeeded in 150.2s (flash: 681375 bytes, ram: 1340869 bytes)\n",
    ])

    assert report == {"flash": 8, "ram": 409}


def test_over_capacity_names_each_metric_past_its_limit():
    assert firmware._over_capacity({"flash": 135, "ram": 2059}) == ["flash", "ram"]
    assert firmware._over_capacity({"flash": 8, "ram": 409}) == ["ram"]
    assert firmware._over_capacity({"flash": 98, "ram": 87}) == []
    # A metric fbuild did not report cannot be over its limit.
    assert firmware._over_capacity({"flash": None, "ram": None}) == []


def test_a_fraction_over_100_percent_is_over_capacity():
    lines = ["Flash: 31.66KB / 31.50KB (100.5%)\n", "RAM:   2.01KB / 2.00KB (100.4%)\n"]

    assert firmware._over_capacity(firmware._fbuild_size_report(lines)) == ["flash", "ram"]
    measured = firmware._fbuild_size_bytes_report(lines)
    assert measured["flash"]["percent"] > 100 and measured["ram"]["percent"] > 100


def test_printed_sizes_over_the_limit_outrank_a_percentage_rounded_down_to_100():
    # A few bytes over prints as "(100.0%)", but the two sizes still differ.
    lines = ["Flash: 31.51KB / 31.50KB (100.0%)\n", "RAM:   2.00KB / 2.00KB (100.0%)\n"]

    assert firmware._fbuild_size_report(lines) == {"flash": 101, "ram": 100}
    assert firmware._fbuild_size_bytes_report(lines)["flash"]["percent"] == 101


def test_cached_sizes_a_few_bytes_over_the_limit_read_over_100(monkeypatch, tmp_path):
    monkeypatch.setattr(toolchain, "_FBUILD_PROJECT_DIR", tmp_path)
    monkeypatch.setattr(toolchain, "_fbuild_env_for_fqbn", lambda *a, **k: "uno")
    release = tmp_path / ".fbuild" / "build" / "uno" / "release"
    release.mkdir(parents=True)
    (release / firmware._FBUILD_SIZE_CACHE).write_text(
        '{"size_info": {"total_flash": 32260, "max_flash": 32256, "total_ram": 2048, "max_ram": 2048}}',
        encoding="utf-8",
    )

    sizes = firmware._fbuild_cached_sizes("arduino:avr:uno", 4, False)

    assert sizes["flash"]["percent"] == 101
    assert sizes["ram"]["percent"] == 100


def test_size_bytes_report_extracts_used_limit_and_percent():
    report = firmware._size_bytes_report([
        "Sketch uses 25972 bytes (10%) of program storage space. Maximum is 253952 bytes.\n",
        "Global variables use 1568 bytes (19%) of dynamic memory, leaving 6624 bytes for "
        "local variables. Maximum is 8192 bytes.\n",
    ])

    assert report["flash"] == {"usedBytes": 25972, "percent": 10, "limitBytes": 253952}
    assert report["ram"] == {"usedBytes": 1568, "percent": 19, "limitBytes": 8192}


def test_size_bytes_report_returns_none_for_missing_lines():
    assert firmware._size_bytes_report(["Compiling sketch...\n"]) == {"flash": None, "ram": None}


def test_size_bytes_report_understands_esp8266_segment_totals():
    report = firmware._size_bytes_report([
        ". Variables and constants in RAM (global, static), used 38956 / 80192 bytes (48%)\n",
        ". Instruction RAM (IRAM_ATTR, ICACHE_RAM_ATTR), used 60519 / 65536 bytes (92%)\n",
        ". Code in flash (default, ICACHE_FLASH_ATTR), used 255936 / 1048576 bytes (24%)\n",
    ])

    assert report["flash"] == {"usedBytes": 255936, "percent": 24, "limitBytes": 1048576}
    assert report["ram"] == {"usedBytes": 38956, "percent": 48, "limitBytes": 80192}


def test_fbuild_size_bytes_report_converts_units_to_bytes():
    report = firmware._fbuild_size_bytes_report([
        "Flash: 4.45KB / 31.50KB (14.1%)\n",
        "RAM:   367 bytes / 2.00KB (17.9%)\n",
    ])

    assert report["flash"] == {"usedBytes": round(4.45 * 1024), "percent": 14, "limitBytes": round(31.50 * 1024)}
    assert report["ram"] == {"usedBytes": 367, "percent": 18, "limitBytes": round(2.00 * 1024)}


def test_fbuild_size_bytes_report_keeps_an_over_100_percent_reading():
    report = firmware._fbuild_size_bytes_report([
        "Flash: 665.41KB / 8.00MB (8.1%)\n",
        "RAM:   1.28MB / 320.00KB (409.2%)\n",
    ])

    assert report["flash"]["percent"] == 8
    assert report["ram"]["percent"] == 409


_REAL_DRAM_OVERFLOW_LOG = [
    "Board: Espressif ESP32-S3-DevKitC-1-N8 (8 MB QD, No PSRAM) / ESP32S3 @ 240MHz\n",
    "Memory: 8.00MB Flash, 320.00KB RAM\n",
    "build error: build failed: ESP32 link failed:\n",
    "ld.exe: firmware.elf section `.dram0.bss' will not fit in region `dram0_0_seg'\n",
    "ld.exe: region `dram0_0_seg' overflowed by 8734704 bytes\n",
    "collect2.exe: error: ld returned 1 exit status\n",
]


def test_overflow_message_names_ram_region_bytes_and_ram_remedies():
    message = firmware._overflow_message("esp32:esp32:esp32", [
        "ld.exe: region `dram0_0_seg' overflowed by 22496 bytes\n",
    ])

    assert "RAM region `dram0_0_seg` overflowed by 22,496 bytes" in message
    assert "fewer or smaller screens" in message
    assert "LVGL" not in message  # its heap size is fixed; there is no setting to suggest
    assert "LED buffers to PSRAM" in message
    assert "Flash partition schemes do not increase RAM" in message
    assert "fewer patterns" not in message


def test_overflow_message_names_flash_region_bytes_and_flash_remedies():
    message = firmware._overflow_message("arduino:avr:uno", [
        "ld.exe: region `text' overflowed by 7,052 bytes\n",
    ])

    assert "FLASH region `text` overflowed by 7,052 bytes" in message
    assert "fewer patterns" in message
    assert "partition scheme with more flash" in message
    assert "fewer or smaller screens" not in message


def test_overflow_message_keeps_only_largest_repeat_for_each_region():
    message = firmware._overflow_message("test:board", [
        "region `dram0_0_seg' overflowed by 100 bytes\n",
        "region `dram0_0_seg' overflowed by 500 bytes\n",
        "region `iram0_0_seg' overflowed by 25 bytes\n",
    ])

    assert "overflowed by 100 bytes" not in message
    assert message.count("region `dram0_0_seg`") == 1
    assert "region `dram0_0_seg` overflowed by 500 bytes" in message
    assert "region `iram0_0_seg` overflowed by 25 bytes" in message


def test_arduino_cli_compile_uses_region_specific_overflow_message(tmp_path, monkeypatch):
    sketch = tmp_path / "sketch"
    sketch.mkdir()
    (sketch / "sketch.ino").write_text("void setup() {}\n", encoding="utf-8")
    monkeypatch.setattr(toolchain, "_ARDUINO_BASE", ["arduino-cli"])

    def fake_phase(label, args, sink=None, cwd=None, tool_env=None):
        line = "ld.exe: region `dram0_0_seg' overflowed by 22496 bytes\n"
        if sink is not None:
            sink.append(line)
        yield line
        return 1

    monkeypatch.setattr(toolchain, "_run_phase", fake_phase)
    lines, result = firmware._drain_compile(
        firmware._compile_upload("Sketch", sketch, "esp32:esp32:esp32", "")
    )
    message = "".join(lines)

    assert result == (1, "compile")
    assert "RAM region `dram0_0_seg` overflowed by 22,496 bytes" in message
    assert "fewer or smaller screens" in message
    assert "fewer patterns" not in message


def test_fbuild_overflow_estimate_computes_percentage_from_real_ld_output():
    result = firmware._fbuild_overflow_estimate(_REAL_DRAM_OVERFLOW_LOG)

    ram_max = 320 * 1024
    assert result["ram"] == {
        "usedBytes": ram_max + 8734704,
        "limitBytes": ram_max,
        "percent": round((ram_max + 8734704) / ram_max * 100),
    }
    assert result["flash"] is None


def test_fbuild_overflow_estimate_attributes_a_text_region_to_flash():
    result = firmware._fbuild_overflow_estimate([
        "Memory: 31.50KB Flash, 2.00KB RAM\n",
        "ld.exe: region `text' overflowed by 7052 bytes\n",
    ])

    flash_max = round(31.50 * 1024)
    assert result["flash"] == {
        "usedBytes": flash_max + 7052,
        "limitBytes": flash_max,
        "percent": round((flash_max + 7052) / flash_max * 100),
    }
    assert result["ram"] is None


def test_fbuild_overflow_estimate_returns_none_without_a_memory_line():
    result = firmware._fbuild_overflow_estimate(["region `dram0_0_seg' overflowed by 100 bytes\n"])
    assert result == {"flash": None, "ram": None}


def test_fbuild_overflow_estimate_keeps_the_larger_repeated_overflow():
    result = firmware._fbuild_overflow_estimate([
        "Memory: 8.00MB Flash, 320.00KB RAM\n",
        "region `dram0_0_seg' overflowed by 100 bytes\n",
        "region `dram0_0_seg' overflowed by 500 bytes\n",
    ])
    ram_max = 320 * 1024
    assert result["ram"]["usedBytes"] == ram_max + 500


def test_compile_upload_fbuild_serializes_concurrent_builds(monkeypatch):
    # Regression test: fbuild's project scaffold is one shared directory (a
    # single main.cpp + one build output), so two overlapping builds used to
    # interleave and corrupt each other's output — observed as a compile that
    # reports success with no parseable size line, or a spurious failure a
    # caller could misread as a capacity overflow. `_fbuild_build_lock` must
    # keep every real build fully serialized.
    monkeypatch.setattr(toolchain, "_ensure_fbuild_project", lambda: iter(()))
    monkeypatch.setattr(toolchain, "_fbuild_env_for_fqbn", lambda fqbn, flash_mb=None, usb_cdc=False: "esp32_esp32_esp32s3")
    monkeypatch.setattr(toolchain, "_write_fbuild_main", lambda ino: None)

    active = 0
    max_active = 0
    guard = threading.Lock()

    def fake_run_phase(label, args, sink=None, cwd=None, tool_env=None):
        nonlocal active, max_active
        with guard:
            active += 1
            max_active = max(max_active, active)
        time.sleep(0.05)  # long enough that a race would overlap reliably
        if sink is not None:
            sink.append("Flash: 1.00KB / 10.00KB (10.0%)\n")
        with guard:
            active -= 1
        yield "ok\n"
        return 0

    monkeypatch.setattr(toolchain, "_run_phase", fake_run_phase)

    def run():
        list(firmware._compile_upload_fbuild("Test", "void setup(){}", "esp32:esp32:esp32s3", ""))

    threads = [threading.Thread(target=run) for _ in range(4)]
    for t in threads:
        t.start()
    for t in threads:
        t.join()

    assert max_active == 1


def test_compile_upload_fbuild_fails_fast_when_lock_is_wedged(monkeypatch):
    # Regression: `_fbuild_build_lock` used to be a plain blocking `with`, so a
    # genuinely stuck build (a hung subprocess, an interrupted git clone, ...)
    # silently starved every later build/upload/capacity-check request forever
    # — the UI just showed "Starting…" indefinitely with zero output and no
    # error. A bounded acquire must fail fast with a clear message instead.
    monkeypatch.setattr(toolchain, "_FBUILD_LOCK_TIMEOUT_S", 0.05)
    monkeypatch.setattr(toolchain, "_FBUILD_LOCK_STALE_S", 60)  # not old enough to reclaim
    held = toolchain._fbuild_build_lock.acquire(1, 60)  # simulate another build already wedged
    try:
        lines = list(firmware._compile_upload_fbuild("Test", "void setup(){}", "esp32:esp32:esp32s3", ""))
    finally:
        toolchain._fbuild_build_lock.release(held)

    log = "".join(lines)
    assert "still running" in log
    # It must not read as a problem with the user's graph: nothing was built.
    assert "your sketch is fine" in log


def test_compile_upload_fbuild_narrates_the_wait_for_a_busy_build_directory(monkeypatch):
    # The UI derives its status from this stream, so a build queued behind
    # another one used to emit nothing at all until it either got the lock or
    # timed out - the Upload button sat on "Starting..." for three minutes with
    # no way to tell queued from compiling from wedged.
    monkeypatch.setattr(toolchain, "_FBUILD_LOCK_TIMEOUT_S", 0.2)
    monkeypatch.setattr(toolchain, "_FBUILD_LOCK_POLL_S", 0.05)
    monkeypatch.setattr(toolchain, "_FBUILD_LOCK_STALE_S", 60)  # not old enough to reclaim
    held = toolchain._fbuild_build_lock.acquire(1, 60)
    try:
        lines = list(firmware._compile_upload_fbuild("Test", "void setup(){}", "esp32:esp32:esp32s3", ""))
    finally:
        toolchain._fbuild_build_lock.release(held)

    log = "".join(lines)
    assert "[waiting]" in log
    # The wait is narrated before the timeout verdict, not only after it.
    assert log.index("[waiting]") < log.index("still running")


def test_compile_upload_fbuild_does_not_narrate_a_wait_it_never_had(monkeypatch):
    # An uncontended build is the common case and must stay silent about the
    # lock - a "queued" line on every upload would be noise that means nothing.
    monkeypatch.setattr(toolchain, "_ensure_fbuild_project", lambda: iter(()))
    monkeypatch.setattr(toolchain, "_fbuild_env_for_fqbn", lambda fqbn, flash_mb=None, usb_cdc=False: None)

    log = "".join(firmware._compile_upload_fbuild("Test", "void setup(){}", "someone:elses:board", ""))
    assert "[waiting]" not in log


def test_compile_upload_fbuild_releases_lock_after_a_failed_build(monkeypatch):
    # The lock must release on every return path (bad fqbn, failed compile,
    # successful compile-only, successful upload) or a single failed build
    # would itself become the next "wedged lock" case above.
    monkeypatch.setattr(toolchain, "_ensure_fbuild_project", lambda: iter(()))
    monkeypatch.setattr(toolchain, "_fbuild_env_for_fqbn", lambda fqbn, flash_mb=None, usb_cdc=False: None)

    list(firmware._compile_upload_fbuild("Test", "void setup(){}", "someone:elses:board", ""))

    token = toolchain._fbuild_build_lock.acquire(1, 60)
    assert token is not None
    toolchain._fbuild_build_lock.release(token)


def test_compile_upload_fbuild_vendors_hub75_lib_only_when_sketch_needs_it(monkeypatch):
    # HUB75 (docs/design/hub75-output.md) is vendored lazily, same
    # as ESP32-audioI2S: only sketches that actually include the DMA
    # library's header should trigger the vendor-clone.
    monkeypatch.setattr(toolchain, "_ensure_fbuild_project", lambda: iter(()))
    monkeypatch.setattr(toolchain, "_fbuild_env_for_fqbn", lambda fqbn, flash_mb=None, usb_cdc=False: "esp32_esp32_esp32s3")
    monkeypatch.setattr(toolchain, "_write_fbuild_main", lambda ino: None)

    calls = []
    monkeypatch.setattr(toolchain, "_ensure_fbuild_hub75_lib", lambda: calls.append(1) or iter(()))

    def fake_run_phase(label, args, sink=None, cwd=None, tool_env=None):
        if sink is not None:
            sink.append("Flash: 1.00KB / 10.00KB (10.0%)\n")
        yield "ok\n"
        return 0

    monkeypatch.setattr(toolchain, "_run_phase", fake_run_phase)

    list(firmware._compile_upload_fbuild("Test", "void setup(){}", "esp32:esp32:esp32s3", ""))
    assert calls == []

    list(firmware._compile_upload_fbuild(
        "Test", '#include <ESP32-HUB75-MatrixPanel-I2S-DMA.h>\nvoid setup(){}', "esp32:esp32:esp32s3", "",
    ))
    assert calls == [1]


def test_compile_upload_fbuild_vendors_lvgl_only_when_sketch_needs_it(monkeypatch):
    monkeypatch.setattr(toolchain, "_ensure_fbuild_project", lambda: iter(()))
    monkeypatch.setattr(toolchain, "_fbuild_env_for_fqbn", lambda fqbn, flash_mb=None, usb_cdc=False: "esp32_esp32_esp32s3")
    monkeypatch.setattr(toolchain, "_write_fbuild_main", lambda ino: None)
    calls = []
    monkeypatch.setattr(toolchain, "_ensure_fbuild_lvgl_lib", lambda ino="": calls.append(ino) or iter(()))

    def fake_run_phase(label, args, sink=None, cwd=None, tool_env=None):
        if sink is not None:
            sink.append("Flash: 1.00KB / 10.00KB (10.0%)\n")
        yield "ok\n"
        return 0

    monkeypatch.setattr(toolchain, "_run_phase", fake_run_phase)

    list(firmware._compile_upload_fbuild("Test", "void setup(){}", "esp32:esp32:esp32s3", ""))
    assert calls == []

    list(firmware._compile_upload_fbuild(
        "Test", "#include <lvgl.h>\nvoid setup(){}", "esp32:esp32:esp32s3", "",
    ))
    assert calls == ["#include <lvgl.h>\nvoid setup(){}"]


def test_compile_only_player_vendors_audio_before_writing_source(monkeypatch):
    calls = []
    monkeypatch.setattr(toolchain, "_ensure_fbuild_project", lambda: iter(()))
    monkeypatch.setattr(toolchain, "_ensure_fbuild_audio_lib", lambda: calls.append("audio") or iter(()))
    monkeypatch.setattr(toolchain, "_write_fbuild_main", lambda ino: calls.append("source"))
    monkeypatch.setattr(toolchain, "_fbuild_env_for_fqbn", lambda *args: "esp32_esp32_esp32s3_opi")

    def fake_run_phase(*args, **kwargs):
        yield "Flash: 1.00KB / 10.00KB (10.0%)\n"
        return 0

    monkeypatch.setattr(toolchain, "_run_phase", fake_run_phase)
    list(firmware._compile_upload_fbuild("Capacity check", "void setup(){}", "esp32:esp32:esp32s3", ""))
    assert calls == ["source"]
    calls.clear()
    list(firmware._compile_upload_fbuild("Capacity check", "#include <Audio.h>\nvoid setup(){}", "esp32:esp32:esp32s3:PSRAM=opi", ""))
    assert calls == ["audio", "source"]


def test_fbuild_lvgl_vendor_is_exactly_pinned_and_writes_config(tmp_path, monkeypatch):
    library = tmp_path / "lib" / "lvgl"
    config = tmp_path / "lib" / "lv_conf.h"
    monkeypatch.setattr(toolchain, "_FBUILD_LVGL_LIB_DIR", library)
    monkeypatch.setattr(toolchain, "_FBUILD_LV_CONF_PATH", config)
    monkeypatch.setattr(toolchain, "_fbuild_lvgl_lib_ready", False)
    calls = []

    def fake_fetch(label, url, tag, library_dir, keep=None):
        calls.append(tag)
        library.mkdir(parents=True)
        (library / "library.properties").write_text(
            f"name=lvgl\nversion={toolchain._LVGL_VERSION}\n", encoding="utf-8",
        )
        (library / "lvgl.h").write_text("// public API\n", encoding="utf-8")
        yield "cloned\n"
        return 0

    monkeypatch.setattr(toolchain, "_fetch_pinned_library", fake_fetch)

    assert "cloned\n" in list(toolchain._ensure_fbuild_lvgl_lib())
    assert calls == [f"v{toolchain._LVGL_VERSION}"]
    assert config.read_text(encoding="utf-8") == toolchain._LV_CONF_TEXT


def test_fbuild_lvgl_vendor_replaces_wrong_or_incomplete_cache(tmp_path, monkeypatch):
    library = tmp_path / "lib" / "lvgl"
    library.mkdir(parents=True)
    (library / "library.properties").write_text("name=lvgl\nversion=9.4.0\n", encoding="utf-8")
    stale = library / "stale.txt"
    stale.write_text("old checkout", encoding="utf-8")
    monkeypatch.setattr(toolchain, "_FBUILD_LVGL_LIB_DIR", library)
    monkeypatch.setattr(toolchain, "_FBUILD_LV_CONF_PATH", tmp_path / "lib" / "lv_conf.h")
    monkeypatch.setattr(toolchain, "_fbuild_lvgl_lib_ready", False)

    def fake_fetch(label, url, tag, library_dir, keep=None):
        assert not stale.exists()
        library.mkdir(parents=True)
        (library / "library.properties").write_text(
            f"name=lvgl\nversion={toolchain._LVGL_VERSION}\n", encoding="utf-8",
        )
        (library / "lvgl.h").write_text("// public API\n", encoding="utf-8")
        yield "cloned\n"
        return 0

    monkeypatch.setattr(toolchain, "_fetch_pinned_library", fake_fetch)

    list(toolchain._ensure_fbuild_lvgl_lib())
    assert toolchain._lvgl_checkout_matches_pin(library)


def test_arduino_cli_lvgl_install_is_pinned_and_cached(monkeypatch):
    monkeypatch.setattr(toolchain, "_ARDUINO_BASE", ["arduino-cli"])
    monkeypatch.setattr(toolchain, "_arduino_lvgl_lib_ready", False)
    calls = []

    def fake_run_phase(label, args, sink=None, cwd=None, tool_env=None):
        calls.append(args)
        yield "installed\n"
        return 0

    monkeypatch.setattr(toolchain, "_run_phase", fake_run_phase)

    assert list(toolchain._ensure_arduino_lvgl_lib()) == ["installed\n"]
    assert calls == [[
        "arduino-cli", "lib", "install", f"lvgl@{toolchain._LVGL_VERSION}", "--no-deps",
    ]]
    assert list(toolchain._ensure_arduino_lvgl_lib()) == []
    assert len(calls) == 1


def test_arduino_cli_compile_activates_lv_conf_only_for_lvgl(tmp_path, monkeypatch):
    monkeypatch.setattr(toolchain, "_ARDUINO_BASE", ["arduino-cli"])
    installed = []

    def fake_install():
        installed.append(True)
        if False:
            yield ""
        return 0

    calls = []

    def fake_run_phase(label, args, sink=None, cwd=None, tool_env=None):
        calls.append(args)
        if sink is not None:
            sink.append("Sketch uses 10 bytes (1%) of program storage space. Maximum is 1000 bytes.\n")
        yield "ok\n"
        return 0

    monkeypatch.setattr(toolchain, "_ensure_arduino_lvgl_lib", fake_install)
    monkeypatch.setattr(toolchain, "_run_phase", fake_run_phase)

    ordinary = tmp_path / "ordinary"
    ordinary.mkdir()
    (ordinary / "ordinary.ino").write_text("void setup() {}\n", encoding="utf-8")
    list(firmware._compile_upload("Test", ordinary, "esp32:esp32:esp32s3", ""))
    assert installed == []
    assert not any("LV_CONF_INCLUDE_SIMPLE" in arg for arg in calls[-1])
    # Every build silences FastLED's FL_DBG lines, in the C and C++ recipes.
    assert [arg for arg in calls[-1] if "FASTLED_DISABLE_DBG" in arg] == [
        "compiler.c.extra_flags=-DFASTLED_DISABLE_DBG=1",
        "compiler.cpp.extra_flags=-DFASTLED_DISABLE_DBG=1",
    ]

    custom = tmp_path / "custom"
    custom.mkdir()
    (custom / "custom.ino").write_text("#include <lvgl.h>\nvoid setup() {}\n", encoding="utf-8")
    (custom / "lv_conf.h").write_text(toolchain._LV_CONF_TEXT, encoding="utf-8")
    list(firmware._compile_upload("Test", custom, "esp32:esp32:esp32s3", ""))
    assert installed == [True]
    lv_conf_flags = [arg for arg in calls[-1] if "LV_CONF_INCLUDE_SIMPLE" in arg]
    assert lv_conf_flags == [
        "compiler.c.extra_flags=-DFASTLED_DISABLE_DBG=1 -DLV_CONF_INCLUDE_SIMPLE",
        "compiler.cpp.extra_flags=-DFASTLED_DISABLE_DBG=1 -DLV_CONF_INCLUDE_SIMPLE",
    ]


def test_compile_upload_fbuild_points_at_arduino_cli_when_deployer_is_missing(monkeypatch):
    # fbuild can compile for boards it can't yet flash (e.g. Espressif8266 as
    # of fbuild 2.5.4: "deployer for Espressif8266 not yet implemented"). A
    # bare failure there reads as "upload broken" when it's really "wrong
    # engine for this board" — point at the engine that actually works.
    monkeypatch.setattr(toolchain, "_ensure_fbuild_project", lambda: iter(()))
    monkeypatch.setattr(toolchain, "_fbuild_env_for_fqbn", lambda fqbn, flash_mb=None, usb_cdc=False: "esp8266_esp8266_nodemcuv2")
    monkeypatch.setattr(toolchain, "_write_fbuild_main", lambda ino: None)

    def fake_run_phase(label, args, sink=None, cwd=None, tool_env=None):
        if "deploy" in args:
            line = "deploy error: deploy failed: deployer for Espressif8266 not yet implemented\n"
            if sink is not None:
                sink.append(line)
            yield line
            return 1
        if sink is not None:
            sink.append("Flash: 1.00KB / 10.00KB (10.0%)\n")
        yield "ok\n"
        return 0

    monkeypatch.setattr(toolchain, "_run_phase", fake_run_phase)

    lines = list(firmware._compile_upload_fbuild("Test", "void setup(){}", "esp8266:esp8266:nodemcuv2", "COM6"))

    assert any("Switch to the arduino-cli engine and try again" in line for line in lines)


def test_compile_upload_fbuild_stays_silent_on_other_upload_failures(monkeypatch):
    # The engine-gap hint is specific to the "not yet implemented" deployer
    # gap — an unrelated upload failure (board unplugged, wrong port, ...)
    # shouldn't get a misleading "switch engines" suggestion.
    monkeypatch.setattr(toolchain, "_ensure_fbuild_project", lambda: iter(()))
    monkeypatch.setattr(toolchain, "_fbuild_env_for_fqbn", lambda fqbn, flash_mb=None, usb_cdc=False: "esp32_esp32_esp32s3")
    monkeypatch.setattr(toolchain, "_write_fbuild_main", lambda ino: None)

    def fake_run_phase(label, args, sink=None, cwd=None, tool_env=None):
        if "deploy" in args:
            line = "esptool.py: could not open port 'COM7': PermissionError\n"
            if sink is not None:
                sink.append(line)
            yield line
            return 1
        if sink is not None:
            sink.append("Flash: 1.00KB / 10.00KB (10.0%)\n")
        yield "ok\n"
        return 0

    monkeypatch.setattr(toolchain, "_run_phase", fake_run_phase)

    lines = list(firmware._compile_upload_fbuild("Test", "void setup(){}", "esp32:esp32:esp32s3", "COM7"))

    assert not any("arduino-cli" in line for line in lines)


def test_compile_upload_fbuild_esp32_binds_slow_esptool_experiment(tmp_path, monkeypatch):
    """The bench experiment must control both suspected deploy variables.

    fbuild's daemon receives the caller's PATH as of 2.5.21, so a directory
    prepend is enough to bind its bare ``esptool`` spawn without duplicating
    fbuild's board-specific flash layout in this helper.
    """
    monkeypatch.setattr(toolchain, "_ensure_fbuild_project", lambda: iter(()))
    monkeypatch.setattr(
        toolchain,
        "_fbuild_env_for_fqbn",
        lambda fqbn, flash_mb=None, usb_cdc=False: "esp32_esp32_esp32s3",
    )
    monkeypatch.setattr(toolchain, "_write_fbuild_main", lambda ino: None)
    scripts = tmp_path / "python-scripts"
    esptool = scripts / ("esptool.exe" if toolchain.os.name == "nt" else "esptool")
    monkeypatch.setattr(toolchain, "_ESPTOOL_BIN", str(esptool))
    deploy_calls = []

    def fake_run_phase(label, args, sink=None, cwd=None, tool_env=None):
        if "deploy" in args:
            deploy_calls.append((args, tool_env))
        if sink is not None:
            sink.append("Flash: 1.00KB / 10.00KB (10.0%)\n")
        yield "ok\n"
        return 0

    monkeypatch.setattr(toolchain, "_run_phase", fake_run_phase)

    lines = list(
        firmware._compile_upload_fbuild(
            "Test", "void setup(){}", "esp32:esp32:esp32s3", "COM7"
        )
    )

    assert len(deploy_calls) == 1
    args, tool_env = deploy_calls[0]
    # fbuild's own per-board baud: the forced 115200 was dropped on 2026-11-20.
    assert "-b" not in args
    assert tool_env["PATH"].split(toolchain.os.pathsep)[0] == str(scripts)
    assert any(
        "[deploy] esptool" in line and str(esptool) in line
        for line in lines
    )


def test_compile_upload_fbuild_esp32_keeps_arduino_cli_fallback_when_esptool_missing(monkeypatch):
    monkeypatch.setattr(toolchain, "_ensure_fbuild_project", lambda: iter(()))
    monkeypatch.setattr(
        toolchain,
        "_fbuild_env_for_fqbn",
        lambda fqbn, flash_mb=None, usb_cdc=False: "esp32_esp32_esp32s3",
    )
    monkeypatch.setattr(toolchain, "_write_fbuild_main", lambda ino: None)
    monkeypatch.setattr(toolchain, "_ESPTOOL_BIN", None)

    def fake_run_phase(label, args, sink=None, cwd=None, tool_env=None):
        if "deploy" in args:
            raise AssertionError("deploy must not run without the pinned esptool")
        if sink is not None:
            sink.append("Flash: 1.00KB / 10.00KB (10.0%)\n")
        yield "ok\n"
        return 0

    monkeypatch.setattr(toolchain, "_run_phase", fake_run_phase)

    lines = list(
        firmware._compile_upload_fbuild(
            "Test", "void setup(){}", "esp32:esp32:esp32s3", "COM7"
        )
    )

    assert any("pinned esptool executable is missing" in line for line in lines)
    assert any("Switch to the arduino-cli engine" in line for line in lines)


def test_drain_compile_collects_lines_and_return_value():
    def gen():
        yield "a\n"
        yield "b\n"
        return 0, "compile"

    lines, result = firmware._drain_compile(gen())

    assert lines == ["a\n", "b\n"]
    assert result == (0, "compile")


# The fbuild build lock has to survive its holder being abandoned. The holder is
# a generator, and a generator's `finally` only runs on exhaustion, close, or
# GC — so a client that stops consuming an upload stream leaves the lock held
# with nothing running. Observed on 2026-08-16 during classic-ESP32 bring-up.


def test_build_lock_grants_and_releases_by_token():
    lock = toolchain._FbuildBuildLock()
    token = lock.acquire(1, 60)
    assert token is not None
    assert lock.acquire(0.05, 60) is None  # held
    lock.release(token)
    assert lock.acquire(0.05, 60) is not None


def test_build_lock_ignores_release_from_a_reclaimed_holder():
    # The abandoned generator may still be collected later and call release().
    # If that freed the *new* holder's lock, two builds could share one project
    # directory — the exact corruption the lock exists to prevent.
    lock = toolchain._FbuildBuildLock()
    stale = lock.acquire(1, 60)
    reclaimed = lock.acquire(1, 0)  # stale_after=0 → immediately reclaimable
    assert reclaimed is not None and reclaimed != stale

    lock.release(stale)  # late release from the abandoned holder
    assert lock.acquire(0.05, 60) is None, "reclaimed lock must still be held"

    lock.release(reclaimed)
    assert lock.acquire(0.05, 60) is not None


def test_build_lock_does_not_steal_from_a_holder_that_is_still_working():
    # A slow build that keeps emitting output must never be reclaimed, however
    # impatient the waiter is.
    lock = toolchain._FbuildBuildLock()
    token = lock.acquire(1, 60)
    assert token is not None
    time.sleep(0.05)
    lock.touch()
    assert lock.acquire(0.05, 0.5) is None
    assert lock.seconds_since_progress() < 0.5
    lock.release(token)


def test_build_lock_reclaims_a_holder_that_has_gone_silent():
    lock = toolchain._FbuildBuildLock()
    abandoned = lock.acquire(1, 60)
    assert abandoned is not None
    time.sleep(0.12)
    # No touch() since acquire — the holder is not executing.
    assert lock.acquire(1, 0.1) is not None


def test_build_lock_touch_is_a_noop_when_unheld():
    # `_run_phase` is shared with the arduino-cli path, which takes no lock.
    lock = toolchain._FbuildBuildLock()
    lock.touch()
    assert lock.seconds_since_progress() is None


def test_stale_threshold_exceeds_the_wait_timeout():
    # A single impatient waiter must never be able to reclaim: only a holder
    # silent for longer than anyone is willing to wait counts as abandoned.
    assert toolchain._FBUILD_LOCK_STALE_S > toolchain._FBUILD_LOCK_TIMEOUT_S


def test_busy_result_does_not_blame_the_sketch():
    lines = "".join(firmware._upload_result_lines(-1, "busy", "COM8"))
    assert "DID NOT RUN" in lines
    assert "didn't compile" not in lines
    assert "UPLOAD FAILED" not in lines


def test_a_bigger_module_builds_against_its_own_flash():
    """A 16MB module must not be measured against the board id's 8MB manifest.

    `esp32:esp32:esp32s3` is generic and resolves to PlatformIO's stock
    DevKitC-1, whose manifest is the N8 variant. Without a variant env the
    build — and the capacity meter reading its size report — targets 8MB on a
    part with 16MB, which is half the real ceiling.
    """
    assert toolchain._fbuild_env_for_fqbn("esp32:esp32:esp32s3") == "esp32_esp32_esp32s3"
    assert toolchain._fbuild_env_for_fqbn("esp32:esp32:esp32s3", 16) == "esp32_esp32_esp32s3_f16"


def test_an_unknown_flash_size_keeps_the_board_manifest():
    # Only sizes the board declares a variant for are honoured. Telling an N8
    # part it has 16MB produces an image it cannot boot, so an unrecognised
    # size falls back rather than inventing an env.
    assert toolchain._fbuild_env_for_fqbn("esp32:esp32:esp32s3", 4) == "esp32_esp32_esp32s3"
    assert toolchain._fbuild_env_for_fqbn("esp32:esp32:esp32doit-devkit-v1", 16) == "esp32_esp32_esp32doit_devkit_v1"


def test_a_psram_option_pins_its_own_flash_size():
    # The PSRAM envs already set flash_size themselves, so the two never stack.
    assert toolchain._fbuild_env_for_fqbn("esp32:esp32:esp32s3:PSRAM=opi", 16) == "esp32_esp32_esp32s3_opi"


def test_the_psram_envs_state_the_flash_mode_their_memory_type_implies(tmp_path, monkeypatch):
    """The image header and SDK memory type must describe the same flash bus."""
    monkeypatch.setattr(toolchain, "_FBUILD_INI_PATH", tmp_path / "platformio.ini")
    toolchain._write_fbuild_ini()
    ini = (tmp_path / "platformio.ini").read_text(encoding="utf-8")

    opi = ini.split("[env:esp32_esp32_esp32s3_opi]")[1].split("[env:")[0]
    assert "board_build.memory_type = dio_opi" in opi
    # PlatformIO accepts the nested spelling too, but fbuild 2.5.18 ignores it
    # and silently selects dio_qspi. Keep the generated key portable.
    assert "board_build.arduino.memory_type" not in opi
    assert "board_build.flash_mode = dio" in opi
    assert "board_build.f_flash = 80000000L" in opi

    qspi = ini.split("[env:esp32_esp32_esp32s3_qspi]")[1].split("[env:")[0]
    assert "board_build.memory_type = qio_qspi" in qspi
    assert "board_build.flash_mode = qio" in qspi


def test_the_plain_env_leaves_an_unknown_module_alone(tmp_path, monkeypatch):
    # The non-PSRAM env is for a module nobody has described, whose stock
    # bootloader is DIO. Forcing QIO there would inflict on an N8 exactly the
    # mismatch the PSRAM envs exist to resolve.
    monkeypatch.setattr(toolchain, "_FBUILD_INI_PATH", tmp_path / "platformio.ini")
    toolchain._write_fbuild_ini()
    ini = (tmp_path / "platformio.ini").read_text(encoding="utf-8")

    plain = ini.split("[env:esp32_esp32_esp32s3]")[1].split("[env:")[0]
    assert "flash_mode" not in plain


def test_usb_cdc_gives_every_s3_env_a_twin(tmp_path, monkeypatch):
    """Which socket `Serial` reaches is a build-time choice, so both exist.

    An ESP32-S3 has a UART bridge and a native USB-Serial/JTAG port, and the
    sketch's `Serial` reaches exactly one. Guess wrong and the monitor is blank,
    the RTC handshake times out, the SD show transfer never starts and live
    streaming drops every frame — all silently.
    """
    monkeypatch.setattr(toolchain, "_FBUILD_INI_PATH", tmp_path / "platformio.ini")
    toolchain._write_fbuild_ini()
    ini = (tmp_path / "platformio.ini").read_text(encoding="utf-8")

    # Orthogonal to the PSRAM and flash variants, not multiplied out by hand.
    for env in ("esp32_esp32_esp32s3", "esp32_esp32_esp32s3_cdc",
                "esp32_esp32_esp32s3_opi", "esp32_esp32_esp32s3_opi_cdc",
                "esp32_esp32_esp32s3_f16", "esp32_esp32_esp32s3_f16_cdc"):
        assert f"[env:{env}]" in ini, env

    plain = ini.split("[env:esp32_esp32_esp32s3]")[1].split("[env:")[0]
    cdc = ini.split("[env:esp32_esp32_esp32s3_cdc]")[1].split("[env:")[0]
    assert "ARDUINO_USB_CDC_ON_BOOT" not in plain
    assert "-DARDUINO_USB_CDC_ON_BOOT=1" in cdc
    # The twin differs by that flag alone.
    assert "board_build.partitions = huge_app.csv" in cdc

    # A PSRAM twin keeps everything its base env had.
    opi_cdc = ini.split("[env:esp32_esp32_esp32s3_opi_cdc]")[1].split("[env:")[0]
    assert "-DBOARD_HAS_PSRAM" in opi_cdc
    assert "board_build.flash_mode = dio" in opi_cdc
    assert "-DARDUINO_USB_CDC_ON_BOOT=1" in opi_cdc


def test_a_board_with_one_socket_gets_no_cdc_env(tmp_path, monkeypatch):
    # The classic ESP32 has no native USB at all — offering the choice would be
    # offering a cable that does not exist.
    monkeypatch.setattr(toolchain, "_FBUILD_INI_PATH", tmp_path / "platformio.ini")
    toolchain._write_fbuild_ini()
    ini = (tmp_path / "platformio.ini").read_text(encoding="utf-8")
    assert "[env:esp32_esp32_esp32_cdc]" not in ini
    assert "[env:esp32_esp32_esp32doit_devkit_v1_cdc]" not in ini


def test_cdc_is_ignored_for_a_board_that_cannot_offer_it():
    assert toolchain._fbuild_env_for_fqbn("esp32:esp32:esp32s3", None, True) == "esp32_esp32_esp32s3_cdc"
    assert toolchain._fbuild_env_for_fqbn("esp32:esp32:esp32s3:PSRAM=opi", None, True) == "esp32_esp32_esp32s3_opi_cdc"
    assert toolchain._fbuild_env_for_fqbn("esp32:esp32:esp32s3", 16, True) == "esp32_esp32_esp32s3_f16_cdc"
    # No native USB on the classic part, so the request is dropped rather than
    # resolving to an env that was never written.
    assert toolchain._fbuild_env_for_fqbn("esp32:esp32:esp32", None, True) == "esp32_esp32_esp32"


def test_usb_cdc_is_read_off_the_request():
    assert toolchain._usb_cdc_from({"usbCdcOnBoot": True}) is True
    for off in ({}, {"usbCdcOnBoot": False}, {"usbCdcOnBoot": "yes"}, {"usbCdcOnBoot": None}):
        assert toolchain._usb_cdc_from(off) is False


def test_the_flash_variant_env_is_actually_written(tmp_path, monkeypatch):
    monkeypatch.setattr(toolchain, "_FBUILD_INI_PATH", tmp_path / "platformio.ini")
    toolchain._write_fbuild_ini()
    ini = (tmp_path / "platformio.ini").read_text(encoding="utf-8")
    assert "[env:esp32_esp32_esp32s3_f16]" in ini
    body = ini.split("[env:esp32_esp32_esp32s3_f16]")[1].split("[env:")[0]
    assert "board_upload.flash_size = 16MB" in body
    # Same app slot as the default env — what changes is that the rest of the
    # flash stops being invisible, not how much the sketch may use.
    assert "board_build.partitions = huge_app.csv" in body


def test_flash_size_is_read_off_the_request_or_ignored():
    assert toolchain._flash_mb_from({"flashMb": 16}) == 16
    assert toolchain._flash_mb_from({"flashMb": "16"}) == 16
    for bad in ({}, {"flashMb": None}, {"flashMb": 0}, {"flashMb": "big"}):
        assert toolchain._flash_mb_from(bad) is None


def test_cancelling_with_nothing_running_is_not_an_error():
    # The UI offers Cancel whenever an upload is busy, and a build that finished
    # a moment earlier is not a failure worth reporting.
    assert toolchain._cancel_active_build() is False


def test_a_cancelled_build_is_not_reported_as_a_failed_one(monkeypatch):
    """A killed process exits non-zero; that must not read as a broken sketch.

    The commonest reason to cancel is noticing the wrong board is selected, and
    sending someone to hunt for a compile error in a graph they never doubted is
    the worst possible answer.
    """
    lines = "".join(firmware._upload_result_lines(toolchain._BUILD_CANCELLED, "compile", "COM7"))
    assert "BUILD FAILED" not in lines


def test_a_real_failure_still_says_so(monkeypatch):
    lines = "".join(firmware._upload_result_lines(1, "compile", "COM7"))
    assert "BUILD FAILED" in lines


def test_the_cancel_endpoint_reports_whether_it_stopped_anything(client, monkeypatch):
    monkeypatch.setattr(toolchain, "_cancel_active_build", lambda: True)
    assert client.post("/api/build/cancel").json() == {"ok": True, "cancelled": True}
    monkeypatch.setattr(toolchain, "_cancel_active_build", lambda: False)
    assert client.post("/api/build/cancel").json() == {"ok": True, "cancelled": False}


def test_vendoring_replaces_a_checkout_whose_git_packs_are_read_only(monkeypatch, tmp_path):
    """Replacing a vendored library must survive git's read-only pack files.

    Reproduced on a real bench: switching the player back to upstream
    ESP32-audioI2S found a cached fork checkout, and the bare `shutil.rmtree`
    hit `PermissionError: [WinError 5]` on `.git/objects/...`. Raised inside a
    generator feeding a StreamingResponse, it killed the upload right after the
    "vendoring" line, with nothing said about why.
    """
    stale = tmp_path / "ESP32-audioI2S"
    (stale / ".git" / "objects").mkdir(parents=True)
    pack = stale / ".git" / "objects" / "readonly.pack"
    pack.write_text("pack", encoding="utf-8")
    pack.chmod(stat.S_IREAD)

    monkeypatch.setattr(toolchain, "_FBUILD_AUDIO_LIB_DIR", stale)
    monkeypatch.setattr(toolchain, "_fbuild_audio_lib_ready", False)

    cloned = []

    def fake_fetch(label, url, tag, library_dir, keep=None):
        cloned.append(tag)
        # Stands in for the download, leaving the marker the next run looks for.
        (stale / "src").mkdir(parents=True, exist_ok=True)
        (stale / "src" / "Audio.h").write_text("// upstream", encoding="utf-8")
        yield "cloned\n"
        return 0

    monkeypatch.setattr(toolchain, "_fetch_pinned_library", fake_fetch)

    lines = list(toolchain._ensure_fbuild_audio_lib())

    assert any("vendoring ESP32-audioI2S" in line for line in lines)
    assert cloned, "the stale checkout was removed and a fresh clone ran"
    assert (stale / "src" / "Audio.h").exists()
    assert not (stale / ".git").exists()


def test_vendoring_is_skipped_when_upstream_is_already_cached(monkeypatch, tmp_path):
    # The marker is upstream's own header, which is also what tells a -nopsram
    # fork checkout apart: that fork ships only Audio_nopsram.h, so a stale one
    # misses here and gets replaced.
    cached = tmp_path / "ESP32-audioI2S"
    (cached / "src").mkdir(parents=True)
    (cached / "src" / "Audio.h").write_text("// upstream", encoding="utf-8")

    def must_not_clone(*args, **kwargs):
        raise AssertionError("a cached upstream checkout must not be re-cloned")

    monkeypatch.setattr(toolchain, "_FBUILD_AUDIO_LIB_DIR", cached)
    monkeypatch.setattr(toolchain, "_fbuild_audio_lib_ready", False)
    monkeypatch.setattr(toolchain, "_run_phase", must_not_clone)

    assert list(toolchain._ensure_fbuild_audio_lib()) == []


def _fbuild_with_phases(monkeypatch, outcomes):
    """Run an fbuild compile whose successive `fbuild build` runs end as `outcomes` say."""
    monkeypatch.setattr(toolchain, "_FBUILD_BIN", "fbuild")
    monkeypatch.setattr(toolchain, "_ensure_fbuild_project", lambda: iter(()))
    monkeypatch.setattr(toolchain, "_fbuild_env_for_fqbn", lambda *args, **kwargs: "uno")
    monkeypatch.setattr(toolchain, "_write_fbuild_main", lambda ino: None)
    monkeypatch.setattr(toolchain, "_build_was_cancelled", lambda: False)
    monkeypatch.setattr(firmware, "_FBUILD_DAEMON_RETRY_WAIT_S", 0)
    monkeypatch.setattr(firmware, "_FBUILD_DOWNLOAD_RETRY_WAIT_S", 0)
    runs = []

    def fake_phase(label, args, sink=None, cwd=None, tool_env=None):
        text, rc = outcomes[len(runs)]
        runs.append(args)
        for line in (text, f"[{label} exit code: {rc} · 1s]\n"):
            if sink is not None:
                sink.append(line)
            yield line
        return rc

    monkeypatch.setattr(toolchain, "_run_phase", fake_phase)
    lines, result = firmware._drain_compile(firmware._compile_upload_fbuild("Sketch", "void setup(){}", "arduino:avr:uno", ""))
    return "".join(lines), result, runs


_DAEMON_DOWN = "ERROR daemon error: daemon did not become healthy after 3 spawn attempts (10s each).\n"
_BUILT = "Flash: 4.75KB / 31.50KB (15.1%)\nRAM: 444 bytes / 2.00KB (21.7%)\n"


def test_fbuild_build_runs_again_when_its_daemon_did_not_start(monkeypatch):
    log, result, runs = _fbuild_with_phases(monkeypatch, [(_DAEMON_DOWN, 1), (_BUILT, 0)])
    assert result[0] == 0
    assert len(runs) == 2 and runs[0] == runs[1]
    assert "Trying once more" in log
    # The upload UI reads a nonzero exit marker as the final result.
    assert "exit code: 1" not in log
    assert "[engine-gap]" not in log


def test_fbuild_build_says_plainly_when_its_daemon_stays_down(monkeypatch):
    log, result, runs = _fbuild_with_phases(monkeypatch, [(_DAEMON_DOWN, 1), (_DAEMON_DOWN, 1)])
    assert result == (1, "compile")
    assert len(runs) == 2
    assert "[engine-gap] fbuild's background service is not starting" in log
    assert "switch the build engine to arduino-cli" in log


# fbuild 2.5.56 on a first ESP32 build, 2026-11-28: the per-chip toolchain
# slice download broke off and nothing in fbuild retried it.
_DOWNLOAD_BROKE = "build error: package error: error decoding response body\n"
_LONG_PATH = (
    "build error: package error: Windows short-path fallback cannot safely use extracted path C:/x. "
    "Run fbuild --fix-win or use a shorter package location.\n"
)


def test_fbuild_build_runs_again_when_a_download_broke_off(monkeypatch):
    log, result, runs = _fbuild_with_phases(monkeypatch, [(_DOWNLOAD_BROKE, 1), (_BUILT, 0)])
    assert result[0] == 0
    assert len(runs) == 2 and runs[0] == runs[1]
    assert "A download for this board's tools broke off part-way. Trying again" in log
    assert "exit code: 1" not in log
    assert "[engine-gap]" not in log


def test_a_download_gets_two_retries_and_only_the_last_exit_line_shows(monkeypatch):
    outcomes = [(_DOWNLOAD_BROKE, 1), (_DOWNLOAD_BROKE, 1), (_BUILT, 0)]
    log, result, runs = _fbuild_with_phases(monkeypatch, outcomes)
    assert result[0] == 0
    assert len(runs) == 3
    assert log.count("Trying again") == 2
    assert "exit code: 1" not in log


def test_a_download_that_keeps_breaking_points_at_the_connection(monkeypatch):
    log, result, runs = _fbuild_with_phases(monkeypatch, [(_DOWNLOAD_BROKE, 1)] * 3)
    assert result == (1, "download")
    assert len(runs) == 3
    assert log.count("exit code: 1") == 1
    assert "kept breaking off" in log
    assert "Check the internet connection and press Upload again" in log
    assert "didn't compile" not in log
    assert "Switch the build engine" not in log


def test_a_retry_that_fails_on_the_sketch_is_reported_as_the_sketch(monkeypatch):
    # The broken download of the first attempt must not decide the message.
    sketch_error = "src/main.cpp:3:1: error: 'x' was not declared in this scope\n"
    log, result, runs = _fbuild_with_phases(monkeypatch, [(_DOWNLOAD_BROKE, 1), (sketch_error, 1)])
    assert len(runs) == 2
    assert result[1] == "compile"
    assert "kept breaking off" not in log
    assert "could not install the tools" not in log
    assert log.count("exit code: 1") == 1


def test_a_daemon_retry_then_a_broken_download_still_gets_its_retries(monkeypatch):
    outcomes = [(_DAEMON_DOWN, 1), (_DOWNLOAD_BROKE, 1), (_BUILT, 0)]
    log, result, runs = _fbuild_with_phases(monkeypatch, outcomes)
    assert result[0] == 0
    assert len(runs) == 3
    assert "background service did not start" in log
    assert "broke off part-way" in log


def test_a_package_failure_that_is_not_a_download_is_not_retried(monkeypatch):
    log, result, runs = _fbuild_with_phases(monkeypatch, [(_LONG_PATH, 1)])
    assert result == (1, "engine")
    assert len(runs) == 1
    assert "Trying once more" not in log
    assert "could not install the tools for this board" in log


def test_a_build_cancelled_during_the_daemon_retry_gets_no_gap_message(monkeypatch):
    monkeypatch.setattr(toolchain, "_FBUILD_BIN", "fbuild")
    monkeypatch.setattr(firmware, "_FBUILD_DAEMON_RETRY_WAIT_S", 0)
    runs = []

    def fake_phase(label, args, sink=None, cwd=None, tool_env=None):
        runs.append(args)
        for line in (_DAEMON_DOWN, f"[{label} exit code: 1 · 1s]\n"):
            sink.append(line)
            yield line
        return 1

    monkeypatch.setattr(toolchain, "_run_phase", fake_phase)
    # Not cancelled when the first attempt ends; cancelled during the retry.
    monkeypatch.setattr(toolchain, "_build_was_cancelled", lambda: len(runs) > 1)
    lines, rc = firmware._drain_compile(firmware._fbuild_build("Sketch", "uno", []))
    assert rc == 1
    assert len(runs) == 2
    assert "[engine-gap]" not in "".join(lines)


def test_a_cancelled_fbuild_build_stops_the_daemon_before_freeing_the_lock(monkeypatch):
    # Bench 2026-11-20: Cancel killed only the client; the daemon kept 32
    # compilers running with the lock already free for the next build.
    events = []
    monkeypatch.setattr(toolchain, "_stop_fbuild_daemon", lambda: events.append(
        ("stop", toolchain._fbuild_build_lock.seconds_since_progress() is not None)))
    log, result, runs = _fbuild_with_phases(monkeypatch, [("compiling\n", toolchain._BUILD_CANCELLED)])
    assert result == (toolchain._BUILD_CANCELLED, "compile")
    assert len(runs) == 1
    assert events == [("stop", True)]  # stopped while this build still held the lock
    assert "Stopping fbuild's background service" in log
    assert toolchain._fbuild_build_lock.seconds_since_progress() is None


def test_a_finished_fbuild_build_leaves_the_daemon_running(monkeypatch):
    stops = []
    monkeypatch.setattr(toolchain, "_stop_fbuild_daemon", lambda: stops.append(True))
    _log, result, _runs = _fbuild_with_phases(monkeypatch, [(_BUILT, 0)])
    assert result[0] == 0
    assert stops == []


def test_fbuild_build_does_not_repeat_an_ordinary_compile_error(monkeypatch):
    log, result, runs = _fbuild_with_phases(monkeypatch, [("main.ino:3: error: 'x' was not declared\n", 1)])
    assert result == (1, "compile")
    assert len(runs) == 1
    assert "exit code: 1" in log
    assert "Trying once more" not in log


def test_a_board_fbuild_does_not_declare_builds_with_arduino_cli(monkeypatch):
    monkeypatch.setattr(toolchain, "_load_config", lambda: {})
    monkeypatch.setattr(toolchain, "_FBUILD_BIN", "fbuild")
    monkeypatch.setattr(toolchain, "_ARDUINO_CLI", "arduino-cli")
    assert toolchain._engine_for_board("esp32:esp32:esp32s3:PSRAM=opi") == "fbuild"
    assert toolchain._engine_for_board("esp8266:esp8266:d1_mini") == "fbuild"
    assert toolchain._engine_for_board("esp32:esp32:nodemcu-32s") == "arduino-cli"
    assert toolchain._engine_for_board("arduino:renesas_uno:unor4wifi") == "fbuild"
    # The log says why a build left fbuild, and says nothing when it did not.
    assert "no environment for esp32:esp32:nodemcu-32s" in toolchain._engine_switch_note("esp32:esp32:nodemcu-32s")
    assert toolchain._engine_switch_note("esp8266:esp8266:d1_mini") == ""
    # A saved choice of fbuild still cannot build a board it has no environment for.
    monkeypatch.setattr(toolchain, "_load_config", lambda: {"engine": "fbuild"})
    assert toolchain._engine_for_board("esp32:esp32:nodemcu-32s") == "arduino-cli"
    # With no arduino-cli there is nothing to fall back to: fbuild reports the gap.
    monkeypatch.setattr(toolchain, "_ARDUINO_CLI", None)
    assert toolchain._engine_for_board("esp32:esp32:nodemcu-32s") == "fbuild"
    monkeypatch.setattr(toolchain, "_ARDUINO_CLI", "arduino-cli")


def test_an_avr_sketch_that_uses_a_core_library_stays_on_fbuild(monkeypatch):
    # fbuild 2.5.58 puts the AVR cores' own libraries on the include path
    # (fbuild#2358), so a Wire sketch no longer moves to arduino-cli.
    monkeypatch.setattr(toolchain, "_load_config", lambda: {})
    monkeypatch.setattr(toolchain, "_FBUILD_BIN", "fbuild")
    monkeypatch.setattr(toolchain, "_ARDUINO_CLI", "arduino-cli")
    wire = "#include <FastLED.h>\n#include <Wire.h>\nvoid setup(){}\n"
    for fqbn in ("arduino:avr:uno", "arduino:avr:mega:cpu=atmega2560", "arduino:megaavr:nona4809"):
        assert toolchain._engine_for_board(fqbn, wire) == "fbuild"
        assert toolchain._engine_switch_note(fqbn, wire) == ""


def test_a_bluetooth_player_on_fbuild_builds_with_arduino_cli(monkeypatch):
    # fbuild cannot build the Bluetooth player on any board; it used to stop
    # and ask the person to switch engines by hand.
    monkeypatch.setattr(toolchain, "_load_config", lambda: {"engine": "fbuild"})
    monkeypatch.setattr(toolchain, "_FBUILD_BIN", "fbuild")
    monkeypatch.setattr(toolchain, "_ARDUINO_CLI", "arduino-cli")
    player = f"{toolchain._BLUETOOTH_A2DP_INCLUDE}\nvoid setup() {{}}\nvoid loop() {{}}\n"
    assert toolchain._engine_for_board("esp32:esp32:esp32s3", player) == "arduino-cli"
    assert "Bluetooth Music Player" in toolchain._engine_switch_note("esp32:esp32:esp32s3", player)
    assert toolchain._engine_for_board("esp32:esp32:esp32s3", "void setup() {}\n") == "fbuild"
    # No arduino-cli: fbuild keeps it and refuses with that reason.
    monkeypatch.setattr(toolchain, "_ARDUINO_CLI", None)
    assert toolchain._engine_for_board("esp32:esp32:esp32s3", player) == "fbuild"


def test_an_fbuild_package_failure_is_not_blamed_on_the_sketch():
    """fbuild 2.5.55 with Windows long paths off cannot install the Pico, Teensy
    or STM32 core. The sketch was never compiled, so saying it "didn't compile"
    sends the user to look for a fault in a design that is fine."""
    log = [
        "rp2040-core 4.5.3: extracting rp2040-core 4.5.3\n",
        "build error: package error: Windows short-path fallback cannot safely use extracted path C:/x. "
        "Run fbuild --fix-win or use a shorter package location.\n",
    ]
    assert firmware._fbuild_package_failure(log)
    assert not firmware._fbuild_package_failure(["src/main.ino:12:3: error: 'x' was not declared in this scope\n"])
    lines = "".join(firmware._upload_result_lines(1, "engine", ""))
    assert "BUILD FAILED" in lines
    assert "didn't compile" not in lines
    assert "build engine could not set up this board" in lines


@pytest.mark.parametrize(("include", "ensure"), [
    ("Audio.h", "_ensure_fbuild_audio_lib"),
    (toolchain._LVGL_INCLUDE_MARKER, "_ensure_fbuild_lvgl_lib"),
    (toolchain._IRREMOTE_INCLUDE, "_ensure_fbuild_irremote_lib"),
    (toolchain._ZERO_I2S_INCLUDE, "_ensure_fbuild_zero_i2s_lib"),
    (toolchain._VL53L0X_INCLUDE, "_ensure_fbuild_vl53l0x_lib"),
    (toolchain._VL53L1X_INCLUDE, "_ensure_fbuild_vl53l1x_lib"),
    (toolchain._VL53L4CD_INCLUDE, "_ensure_fbuild_vl53l4cd_lib"),
])
def test_a_library_that_did_not_download_stops_before_the_compile(monkeypatch, include, ensure):
    def failed(*_args):
        yield "[error] could not download\n"
        return 1

    monkeypatch.setattr(toolchain, "_ensure_fbuild_project", lambda: iter(()))
    monkeypatch.setattr(toolchain, ensure, failed)
    monkeypatch.setattr(toolchain, "_fbuild_env_for_fqbn", lambda *a, **k: "esp32_esp32_esp32s3")
    built = []
    monkeypatch.setattr(toolchain, "_write_fbuild_main", lambda ino: built.append(ino))
    ino = include if include.startswith("#include") else f"#include <{include}>"

    lines, result = firmware._drain_compile(
        firmware._compile_upload_fbuild("Test", ino + "\nvoid setup(){}", "esp32:esp32:esp32s3", ""))

    assert result == (1, "download")
    assert built == []


@pytest.mark.parametrize(("download_rc", "rc", "error_line"), [
    (1, 1, True),
    (toolchain._BUILD_CANCELLED, toolchain._BUILD_CANCELLED, False),
])
def test_a_library_download_reports_failure_but_not_a_cancel(monkeypatch, tmp_path, download_rc, rc, error_line):
    def fetch(*_args, **_kwargs):
        yield "downloading\n"
        return download_rc

    monkeypatch.setattr(toolchain, "_FBUILD_VL53L1X_LIB_DIR", tmp_path / "VL53L1X")
    monkeypatch.setattr(toolchain, "_fetch_pinned_library", fetch)

    lines, result = firmware._drain_compile(toolchain._ensure_fbuild_vl53l1x_lib())

    assert result == rc
    assert ("[error]" in "".join(lines)) is error_line


def test_capacity_check_names_an_engine_that_could_not_set_up_the_board(client, monkeypatch):
    def engine_gap(*_args, **_kwargs):
        yield "  [engine-gap] fbuild could not install the tools for this board\n"
        return 1, "engine"

    monkeypatch.setattr(toolchain, "_active_engine", lambda: "fbuild")
    monkeypatch.setattr(toolchain, "_engine_for_board", lambda fqbn, ino="": "fbuild")
    monkeypatch.setattr(toolchain, "_FBUILD_BIN", "fbuild")
    monkeypatch.setattr(firmware, "_compile_upload_fbuild", engine_gap)

    r = client.post("/api/compile-check", json={"ino": "void setup(){}", "fqbn": "rp2040:rp2040:rpipico"})

    assert r.json()["error"] == "The build engine could not set up this board — not measured"


@pytest.mark.parametrize(("phase", "reason"), [
    ("space", "not enough free disk space"),
    ("download", "A download the build needs did not finish"),
])
def test_a_build_stopped_before_the_sketch_never_blames_the_sketch(phase, reason):
    lines = "".join(firmware._upload_result_lines(1, phase, "COM3"))
    assert "BUILD FAILED (exit code 1)" in lines
    assert reason in lines
    assert "the sketch was not compiled" in lines
    assert "didn't compile" not in lines


def test_a_first_build_needs_room_for_the_toolchain_and_a_later_one_less(monkeypatch, tmp_path):
    cache = tmp_path / "fbuild-cache"
    monkeypatch.setattr(toolchain, "_fbuild_cache_dir", lambda: cache)
    monkeypatch.setattr(toolchain, "_BUILD_DIR", tmp_path / "builds")
    gb = 1024 ** 3
    free = {"bytes": 3 * gb}
    monkeypatch.setattr(toolchain, "_free_bytes", lambda path: free["bytes"])

    first = toolchain._build_space_shortfall()
    assert first is not None and first.startswith("[disk-space]") and "about 5 GB" in first

    cache.mkdir()
    (cache / "prod").mkdir()
    assert toolchain._build_space_shortfall() is None

    free["bytes"] = gb // 2
    later = toolchain._build_space_shortfall()
    assert later is not None and "about 1 GB" in later


def test_lv_conf_names_a_full_pool_on_the_esp32_serial_console():
    text = toolchain._LV_CONF_TEXT
    esp32 = text[text.index("#if defined(ESP32)"):]
    esp32 = esp32[:esp32.index("#endif")]
    assert "#define LV_ASSERT_HANDLER_INCLUDE <esp_rom_sys.h>" in esp32
    handler = next(line for line in esp32.splitlines() if line.startswith("#define LV_ASSERT_HANDLER "))
    # One line: a C string escape, not a newline that would end the macro.
    assert "pool is full" in handler and r"\n" in handler and handler.rstrip().endswith("}")
