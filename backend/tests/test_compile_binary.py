"""`/api/compile-binary` — the Export Binary path.

The compile itself is faked out; what these cover is the part that is easy to
get quietly wrong: which of a build's several images is the one worth handing
someone, and the marker the frontend turns into a download.
"""
import firmware
import toolchain


def _marker(body: str) -> str:
    return next(line for line in body.splitlines() if line.startswith("[binary]"))


def test_prefers_the_whole_flash_image_over_the_application_one(tmp_path):
    # An ESP32 build produces both. The merged image flashes at offset 0 with
    # nothing else needed; the application image alone needs 0x10000 plus a
    # bootloader and partition table already on the board.
    for name in ("sketch.ino.bin", "sketch.ino.bootloader.bin",
                 "sketch.ino.partitions.bin", "sketch.ino.merged.bin"):
        (tmp_path / name).write_bytes(b"\x00")

    assert firmware._export_artifact(tmp_path).name == "sketch.ino.merged.bin"


def test_picks_the_application_image_when_nothing_merged_it(tmp_path):
    for name in ("sketch.ino.bin", "sketch.ino.bootloader.bin"):
        (tmp_path / name).write_bytes(b"\x00")

    assert firmware._export_artifact(tmp_path).name == "sketch.ino.bin"


def test_picks_fbuilds_firmware_over_the_parts_beside_it(tmp_path):
    # fbuild leaves the bootloader and partition images in the same directory
    # and names the application one `firmware.bin`.
    for name in ("boot_app0.bin", "bootloader.bin", "partitions.bin", "firmware.bin"):
        (tmp_path / name).write_bytes(b"\x00")

    assert firmware._export_artifact(tmp_path).name == "firmware.bin"


def test_picks_the_plain_hex_over_the_bootloader_bundled_one(tmp_path):
    for name in ("sketch.ino.with_bootloader.hex", "sketch.ino.hex"):
        (tmp_path / name).write_bytes(b"\x00")

    assert firmware._export_artifact(tmp_path).name == "sketch.ino.hex"


def test_reports_nothing_when_the_build_left_no_image(tmp_path):
    (tmp_path / "sketch.ino.elf").write_bytes(b"\x00")
    (tmp_path / "sketch.ino.map").write_bytes(b"\x00")

    assert firmware._export_artifact(tmp_path) is None


def test_export_name_keeps_which_image_it_is_but_drops_the_ino(tmp_path):
    artifact = tmp_path / "fastled_pattern.ino.merged.bin"
    artifact.write_bytes(b"\x00")

    assert firmware._export_name({"name": "Ceiling Lights"}, artifact) == "Ceiling-Lights.merged.bin"


def test_export_name_falls_back_when_the_project_name_is_unusable(tmp_path):
    artifact = tmp_path / "fastled_pattern.ino.bin"
    artifact.write_bytes(b"\x00")

    assert firmware._export_name({"name": "../.."}, artifact) == f"{toolchain.SKETCH}.bin"
    assert firmware._export_name({}, artifact) == f"{toolchain.SKETCH}.bin"


def test_prune_keeps_only_the_newest_exports(tmp_path, monkeypatch):
    monkeypatch.setattr(firmware, "_EXPORT_DIR", tmp_path)
    for index in range(5):
        directory = tmp_path / f"{index:032x}"
        directory.mkdir()
        (directory / "firmware.bin").write_bytes(b"\x00")
        import os
        os.utime(directory, (index, index))

    firmware._prune_exports(keep=2)

    assert sorted(path.name for path in tmp_path.iterdir()) == [
        f"{3:032x}", f"{4:032x}",
    ]


def test_streams_the_compile_then_names_the_artifact(client, monkeypatch, tmp_path):
    monkeypatch.setattr(toolchain, "_active_engine", lambda: "arduino-cli")
    monkeypatch.setattr(toolchain, "_ARDUINO_CLI", "/fake/arduino-cli")
    monkeypatch.setattr(firmware, "_SKETCH_DIR_ROOT", tmp_path / "sketches")
    monkeypatch.setattr(firmware, "_EXPORT_DIR", tmp_path / "exports")

    def fake_compile_upload(
        label, sketch_dir, fqbn, port, output_dir=None, usb_cdc=False,
        flash_mb=None,
    ):
        # Nothing is flashed, and the artifacts must land where we can read them.
        assert port == ""
        assert output_dir is not None
        (output_dir / "fastled_pattern.ino.merged.bin").write_bytes(b"firmware" * 200)
        # arduino-cli copies everything it built, debug artifacts included.
        (output_dir / "fastled_pattern.ino.elf").write_bytes(b"\x7fELF" * 4000)
        (output_dir / "fastled_pattern.ino.map").write_bytes(b"map" * 4000)
        yield "  [size] flash 41%\n"
        return 0, "compile"

    monkeypatch.setattr(firmware, "_compile_upload", fake_compile_upload)

    r = client.post("/api/compile-binary", json={
        "ino": "void setup(){}", "fqbn": "esp32:esp32:esp32s3", "name": "Bench",
    })
    assert r.status_code == 200
    body = r.text
    assert "[size] flash 41%" in body  # the log streamed, not just the verdict
    marker = _marker(body)
    assert "name=Bench.merged.bin" in marker
    assert "bytes=1600" in marker

    artifact_id = marker.split("id=")[1].split(" ")[0]
    download = client.get(f"/api/compile-binary/{artifact_id}")
    assert download.status_code == 200
    assert download.content == b"firmware" * 200

    # Only the image is kept: the .elf and .map beside a real 4MB firmware
    # are 80MB of debug artifacts nobody asked to store.
    kept = sorted(path.name for path in (tmp_path / "exports" / artifact_id).iterdir())
    assert kept == ["fastled_pattern.ino.merged.bin"]


def test_says_so_when_the_compile_fails(client, monkeypatch, tmp_path):
    monkeypatch.setattr(toolchain, "_active_engine", lambda: "arduino-cli")
    monkeypatch.setattr(toolchain, "_ARDUINO_CLI", "/fake/arduino-cli")
    monkeypatch.setattr(firmware, "_SKETCH_DIR_ROOT", tmp_path / "sketches")
    monkeypatch.setattr(firmware, "_EXPORT_DIR", tmp_path / "exports")

    def fake_compile_upload(
        label, sketch_dir, fqbn, port, output_dir=None, usb_cdc=False,
        flash_mb=None,
    ):
        yield "error: 'frame' was not declared in this scope\n"
        return 1, "compile"

    monkeypatch.setattr(firmware, "_compile_upload", fake_compile_upload)

    r = client.post("/api/compile-binary", json={"ino": "void setup(){}"})
    assert _marker(r.text) == "[binary] failed"


def test_refuses_an_artifact_id_that_is_not_one(client):
    assert client.get("/api/compile-binary/../../etc").status_code in (404, 400)
    assert client.get("/api/compile-binary/not-an-id").status_code == 404


def test_a_concurrent_prune_leaves_the_export_still_compiling(client, monkeypatch, tmp_path):
    # Two exports can overlap. The second's prune sorted every directory by
    # mtime and removed the oldest, which during a minutes-long build was the
    # first export's half-written output directory.
    monkeypatch.setattr(toolchain, "_active_engine", lambda: "arduino-cli")
    monkeypatch.setattr(toolchain, "_ARDUINO_CLI", "/fake/arduino-cli")
    monkeypatch.setattr(firmware, "_SKETCH_DIR_ROOT", tmp_path / "sketches")
    monkeypatch.setattr(firmware, "_EXPORT_DIR", tmp_path / "exports")

    def fake_compile_upload(
        label, sketch_dir, fqbn, port, output_dir=None, usb_cdc=False,
        flash_mb=None,
    ):
        yield "compiling...\n"
        # Another export starts while this one is still building.
        firmware._prune_exports(keep=0)
        assert output_dir.is_dir(), "the running export's directory was pruned"
        (output_dir / "fastled_pattern.ino.merged.bin").write_bytes(b"firmware")
        return 0, "compile"

    monkeypatch.setattr(firmware, "_compile_upload", fake_compile_upload)

    r = client.post("/api/compile-binary", json={"ino": "void setup(){}", "fqbn": "esp32:esp32:esp32s3"})
    marker = _marker(r.text)
    assert "bytes=8" in marker, r.text
    artifact_id = marker.split("id=")[1].split(" ")[0]
    assert client.get(f"/api/compile-binary/{artifact_id}").content == b"firmware"
    # Finished exports are ordinary candidates for the next prune again.
    assert firmware._active_exports == set()


# -- fbuild ESP32: one image that flashes at 0x0 ------------------------------
# fbuild leaves the bootloader, partition table, boot_app0 and application side
# by side and merges nothing; `firmware.bin` alone flashed at 0x0 overwrites the
# bootloader. These parts mirror a real fbuild esp32s3 build's layout.


def _esp_image(chip_id: int, size: int = 64) -> bytes:
    header = bytearray(b"\x00" * size)
    header[0] = 0xE9
    header[12:14] = chip_id.to_bytes(2, "little")
    return bytes(header)


def _partition(name: str, kind: int, subtype: int, offset: int, size: int) -> bytes:
    entry = bytearray(32)
    entry[0:2] = b"\xaa\x50"
    entry[2], entry[3] = kind, subtype
    entry[4:8] = offset.to_bytes(4, "little")
    entry[8:12] = size.to_bytes(4, "little")
    entry[12:12 + len(name)] = name.encode()
    return bytes(entry)


def _arduino_table() -> bytes:
    return b"".join((
        _partition("nvs", 1, 0x02, 0x9000, 0x5000),
        _partition("otadata", 1, 0x00, 0xE000, 0x2000),
        _partition("app0", 0, 0x10, 0x10000, 0x300000),
        _partition("spiffs", 1, 0x82, 0x310000, 0xE0000),
        b"\xeb\xeb" + b"\xff" * 30,  # the table's MD5 entry ends the scan
    ))


def _fbuild_parts(directory, chip_id):
    directory.mkdir(parents=True, exist_ok=True)
    parts = {
        "bootloader.bin": _esp_image(chip_id, 0x400),
        "partitions.bin": _arduino_table(),
        "boot_app0.bin": b"\x01\x00\x00\x00" + b"\xff" * 28,
        "firmware.bin": _esp_image(chip_id, 0x800),
    }
    for name, data in parts.items():
        (directory / name).write_bytes(data)
    return parts


def test_an_fbuild_esp32s3_export_is_merged_to_flash_at_zero(tmp_path):
    built, out = tmp_path / "release", tmp_path / "out"
    out.mkdir()
    parts = _fbuild_parts(built, chip_id=9)

    artifact, note = firmware._fbuild_esp32_export(built, out)

    assert artifact.name == "firmware.merged.bin"
    assert "0x0" in note
    image = artifact.read_bytes()
    assert image[:0x400] == parts["bootloader.bin"]  # S3 bootloader sits at 0x0
    assert image[0x8000:0x8000 + len(parts["partitions.bin"])] == parts["partitions.bin"]
    assert image[0xE000:0xE000 + 32] == parts["boot_app0.bin"]
    assert image[0x10000:] == parts["firmware.bin"]
    assert set(image[0x400:0x8000]) == {0xFF}  # gaps are erased flash


def test_a_classic_esp32_bootloader_goes_at_0x1000(tmp_path):
    built, out = tmp_path / "release", tmp_path / "out"
    out.mkdir()
    parts = _fbuild_parts(built, chip_id=0)

    artifact, _note = firmware._fbuild_esp32_export(built, out)

    image = artifact.read_bytes()
    assert set(image[:0x1000]) == {0xFF}
    assert image[0x1000:0x1400] == parts["bootloader.bin"]
    assert image[0x10000:] == parts["firmware.bin"]


def test_an_unknown_chip_exports_the_application_named_for_its_offset(tmp_path):
    built, out = tmp_path / "release", tmp_path / "out"
    out.mkdir()
    parts = _fbuild_parts(built, chip_id=99)

    artifact, note = firmware._fbuild_esp32_export(built, out)

    assert artifact.name == "firmware.app-0x10000.bin"
    assert artifact.read_bytes() == parts["firmware.bin"]
    assert "flash it at 0x10000" in note
    assert firmware._export_name({"name": "Bench"}, artifact) == "Bench.app-0x10000.bin"


def test_the_fbuild_export_route_serves_the_merged_image(client, monkeypatch, tmp_path):
    monkeypatch.setattr(toolchain, "_active_engine", lambda: "fbuild")
    monkeypatch.setattr(toolchain, "_engine_for_board", lambda fqbn, ino="": "fbuild")
    monkeypatch.setattr(toolchain, "_FBUILD_PROJECT_DIR", tmp_path / "project")
    monkeypatch.setattr(toolchain, "_fbuild_env_for_fqbn", lambda fqbn, flash_mb=None, usb_cdc=False: "esp32_esp32_esp32s3")
    monkeypatch.setattr(firmware, "_EXPORT_DIR", tmp_path / "exports")
    release = tmp_path / "project" / ".fbuild" / "build" / "esp32_esp32_esp32s3" / "release"

    def fake_compile_upload_fbuild(label, ino, fqbn, port, flash_mb=None, usb_cdc=False, collect=None):
        _fbuild_parts(release, chip_id=9)
        yield "  [size] flash 12%\n"
        yield from collect("esp32_esp32_esp32s3")
        return 0, "compile"

    monkeypatch.setattr(firmware, "_compile_upload_fbuild", fake_compile_upload_fbuild)

    r = client.post("/api/compile-binary", json={
        "ino": "void setup(){}", "fqbn": "esp32:esp32:esp32s3", "name": "Bench",
    })
    marker = _marker(r.text)
    assert "name=Bench.merged.bin" in marker, r.text
    artifact_id = marker.split("id=")[1].split(" ")[0]
    image = client.get(f"/api/compile-binary/{artifact_id}").content
    assert image[0x10000:] == (release / "firmware.bin").read_bytes()
    # fbuild's own build directory is left as it was.
    assert (release / "firmware.bin").is_file()


def test_an_fbuild_export_is_taken_before_a_queued_build_can_overwrite_it(client, monkeypatch, tmp_path):
    env = "esp32_esp32_esp32s3"
    release = tmp_path / "project" / ".fbuild" / "build" / env / "release"
    monkeypatch.setattr(toolchain, "_active_engine", lambda: "fbuild")
    monkeypatch.setattr(toolchain, "_engine_for_board", lambda fqbn, ino="": "fbuild")
    monkeypatch.setattr(toolchain, "_FBUILD_PROJECT_DIR", tmp_path / "project")
    monkeypatch.setattr(toolchain, "_fbuild_env_for_fqbn", lambda fqbn, flash_mb=None, usb_cdc=False: env)
    monkeypatch.setattr(toolchain, "_build_space_shortfall", lambda: None)
    monkeypatch.setattr(toolchain, "_ensure_fbuild_project", lambda: iter(()))
    monkeypatch.setattr(toolchain, "_write_fbuild_main", lambda ino, files=None: None)
    monkeypatch.setattr(firmware, "_EXPORT_DIR", tmp_path / "exports")

    def fake_build(label, env_id, sink):
        _fbuild_parts(release, chip_id=9)
        (release / "firmware.bin").write_bytes(b"mine" * 16)
        yield ""
        return 0

    monkeypatch.setattr(firmware, "_fbuild_build", fake_build)
    real_release = toolchain._fbuild_build_lock.release

    def release_to_a_queued_build(token):
        real_release(token)
        (release / "firmware.bin").write_bytes(b"next" * 16)

    monkeypatch.setattr(toolchain._fbuild_build_lock, "release", release_to_a_queued_build)

    r = client.post("/api/compile-binary", json={
        "ino": "void setup(){}", "fqbn": "esp32:esp32:esp32s3", "name": "Bench",
    })
    artifact_id = _marker(r.text).split("id=")[1].split(" ")[0]
    assert client.get(f"/api/compile-binary/{artifact_id}").content[0x10000:] == b"mine" * 16
