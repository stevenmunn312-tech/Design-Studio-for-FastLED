"""Pololu VL53L4CD is pinned and stays out of sketches that do not range with it."""

from pathlib import Path

import firmware
import toolchain


def test_vl53l4cd_pin_matches_the_codegen_constant():
    source = Path(__file__).resolve().parents[2] / "src" / "codegen" / "peripherals" / "distanceSensorCpp.ts"
    text = source.read_text(encoding="utf-8")
    assert f"'{toolchain._VL53L4CD_VERSION}'" in text
    assert toolchain._VL53L4CD_INCLUDE in text


def test_vl53l4cd_checkout_accepts_only_the_pinned_release(tmp_path):
    library = tmp_path / "VL53L4CD"
    library.mkdir()
    (library / "src").mkdir()
    (library / "src" / "VL53L4CD.h").write_text("ok", encoding="utf-8")
    (library / "library.properties").write_text("name=VL53L4CD\nversion=0.9.0\n", encoding="utf-8")
    assert toolchain._vl53l4cd_checkout_matches_pin(library) is False
    (library / "library.properties").write_text(
        f"name=VL53L4CD\nversion={toolchain._VL53L4CD_VERSION}\n",
        encoding="utf-8",
    )
    assert toolchain._vl53l4cd_checkout_matches_pin(library) is True


def test_compile_upload_fbuild_vendors_vl53l4cd_only_when_sketch_includes_it(monkeypatch):
    monkeypatch.setattr(toolchain, "_ensure_fbuild_project", lambda: iter(()))
    monkeypatch.setattr(toolchain, "_fbuild_env_for_fqbn", lambda fqbn, flash_mb=None, usb_cdc=False: "esp32_esp32_esp32s3")
    monkeypatch.setattr(toolchain, "_write_fbuild_main", lambda ino: None)
    calls = []
    monkeypatch.setattr(toolchain, "_ensure_fbuild_vl53l4cd_lib", lambda: calls.append(1) or iter(()))

    def fake_run_phase(label, args, sink=None, cwd=None, tool_env=None):
        if sink is not None:
            sink.append("Flash: 1.00KB / 10.00KB (10.0%)\n")
        yield "ok\n"
        return 0

    monkeypatch.setattr(toolchain, "_run_phase", fake_run_phase)

    list(firmware._compile_upload_fbuild("Test", "void setup(){}", "esp32:esp32:esp32s3", ""))
    assert calls == []

    list(firmware._compile_upload_fbuild(
        "Test", "#include <VL53L4CD.h>\nvoid setup(){}", "esp32:esp32:esp32s3", "",
    ))
    assert calls == [1]


def test_vl53l4cd_pin_changes_sketch_identity(tmp_path, monkeypatch):
    monkeypatch.setattr(firmware, "_SKETCH_DIR_ROOT", tmp_path)
    source = "#include <VL53L4CD.h>\nvoid setup() {}\n"
    with firmware._sketch_workspace("laser4", source) as directory:
        sketch = directory / "laser4.ino"
        assert sketch.read_text(encoding="utf-8") == f"// FLS-VL53L4CD: {toolchain._VL53L4CD_VERSION}\n" + source
    plain = "void setup() {}\n"
    with firmware._sketch_workspace("plain", plain) as directory:
        assert (directory / "plain.ino").read_text(encoding="utf-8") == plain
