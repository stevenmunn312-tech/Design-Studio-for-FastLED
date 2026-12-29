"""The arduino-cli management routes: locating a binary and upgrading cores."""
import pytest

import toolchain


def _phase_recorder(monkeypatch):
    phases: list[tuple[str, list[str]]] = []

    def fake_run_phase(label, args, sink=None, cwd=None, tool_env=None):
        phases.append((label, list(args)))
        yield f"[{label}]\n"
        return 0

    monkeypatch.setattr(toolchain, "_run_phase", fake_run_phase)
    return phases


def test_core_upgrade_with_no_cores_named_upgrades_every_installed_core(client, monkeypatch):
    # `cores` was reassigned inside the streaming generator, which made it a
    # local there and turned the omit-cores path into an UnboundLocalError.
    monkeypatch.setattr(toolchain, "_ARDUINO_CLI", "/fake/arduino-cli")
    monkeypatch.setattr(toolchain, "_installed_cores",
                        lambda: [("arduino:avr", "1.8.6", "1.8.7"), ("esp32:esp32", "3.3.0", "3.3.11")])
    phases = _phase_recorder(monkeypatch)

    r = client.post("/api/core/upgrade", json={})
    assert r.status_code == 200
    assert "Update complete" in r.text
    labels = [label for label, _args in phases]
    assert labels[0] == "update index"
    assert any("arduino:avr" in label for label in labels)
    assert any("esp32:esp32" in label for label in labels)


def test_core_upgrade_honours_the_cores_it_was_given(client, monkeypatch):
    monkeypatch.setattr(toolchain, "_ARDUINO_CLI", "/fake/arduino-cli")
    monkeypatch.setattr(toolchain, "_installed_cores", lambda: [("esp32:esp32", "3.3.0", "3.3.11")])
    phases = _phase_recorder(monkeypatch)

    r = client.post("/api/core/upgrade", json={"cores": ["arduino:avr"]})
    assert r.status_code == 200
    labels = [label for label, _args in phases]
    assert any("arduino:avr" in label for label in labels)
    assert not any("esp32:esp32" in label for label in labels)


def test_a_core_past_its_pin_is_neither_offered_nor_downgraded(client, monkeypatch):
    # The Arduino IDE shares the core install; a user who updated past the
    # pin must not be offered the pin as an "update", nor have it installed.
    monkeypatch.setattr(toolchain, "_ARDUINO_CLI", "/fake/arduino-cli")
    pin = toolchain._PINNED_CORES["esp32:esp32"]
    newer = ".".join([*pin.split(".")[:-1], str(int(pin.split(".")[-1]) + 1)])
    monkeypatch.setattr(toolchain, "_installed_cores", lambda: [("esp32:esp32", newer, pin)])
    monkeypatch.setattr(toolchain.subprocess, "run", lambda *a, **k: None)
    assert client.post("/api/core/updates", json={}).json()["updates"] == []

    phases = _phase_recorder(monkeypatch)
    r = client.post("/api/core/upgrade", json={"cores": ["esp32:esp32"]})
    assert "left as it is" in r.text
    assert not any("install" in label for label, _args in phases)


def _no_real_config(monkeypatch):
    monkeypatch.setattr(toolchain, "_load_config", lambda: {})
    monkeypatch.setattr(toolchain, "_save_config", lambda cfg: None)
    monkeypatch.setattr(toolchain, "_refresh_cli", lambda: None)


def test_locate_runs_only_a_file_named_arduino_cli(client, monkeypatch, tmp_path):
    # Every localhost origin is trusted, so this route must not become a way
    # to execute an arbitrary program with a `version` argument.
    _no_real_config(monkeypatch)
    ran: list[list[str]] = []

    class Done:
        returncode = 0
        stdout = "arduino-cli Version: 1.3.1"
        stderr = ""

    def fake_run(args, **kwargs):
        ran.append(list(args))
        return Done()

    monkeypatch.setattr(toolchain.subprocess, "run", fake_run)
    other = tmp_path / "format-disk.exe"
    other.write_bytes(b"MZ")
    r = client.post("/api/arduino-cli/locate", json={"path": str(other)})
    assert r.status_code == 400
    assert "arduino-cli" in r.json()["error"]
    assert ran == []

    folder = tmp_path / "arduino-cli"
    folder.mkdir()
    r = client.post("/api/arduino-cli/locate", json={"path": str(folder)})
    assert r.status_code == 400
    assert ran == []

    cli = tmp_path / "Arduino-CLI.exe"
    cli.write_bytes(b"MZ")
    quoted = '"' + str(cli) + '"'
    r = client.post("/api/arduino-cli/locate", json={"path": quoted})
    assert r.status_code == 200
    assert r.json()["version"] == "arduino-cli Version: 1.3.1"
    assert ran == [[str(cli), "version"]]


def _free_space(monkeypatch, tmp_path, free_gb):
    monkeypatch.setattr(toolchain, "_ARDUINO_CLI", "/fake/arduino-cli")
    monkeypatch.setattr(toolchain, "_arduino_directory", lambda key: tmp_path / "Arduino15")
    monkeypatch.setattr(toolchain, "_free_bytes", lambda path: int(free_gb * 1024 ** 3))


def test_a_core_install_is_refused_before_any_download_when_the_disk_is_too_full(client, monkeypatch, tmp_path):
    _free_space(monkeypatch, tmp_path, 1.2)
    phases = _phase_recorder(monkeypatch)

    r = client.post("/api/core/install", json={"core": "esp32:esp32"})
    assert r.status_code == 200
    assert r.text.startswith("[disk-space] Only 1.2 GB is free")
    assert "Arduino15" in r.text and "esp32:esp32" in r.text
    assert "not enough disk space" in r.text and "ready." not in r.text
    assert phases == []


def test_a_core_install_runs_when_there_is_room(client, monkeypatch, tmp_path):
    _free_space(monkeypatch, tmp_path, 50)
    monkeypatch.setattr(toolchain, "_ensure_arduino_fastled_lib", lambda: iter(()))
    phases = _phase_recorder(monkeypatch)

    r = client.post("/api/core/install", json={"core": "esp32:esp32"})
    assert "[disk-space]" not in r.text and "esp32:esp32 ready." in r.text
    assert [label for label, _args in phases][-1] == "install esp32:esp32"


def test_a_core_install_whose_fastled_library_fails_is_not_called_ready(client, monkeypatch, tmp_path):
    _free_space(monkeypatch, tmp_path, 50)
    _phase_recorder(monkeypatch)

    def failing_library():
        yield "[error] failed to install FastLED\n"
        return 1

    monkeypatch.setattr(toolchain, "_ensure_arduino_fastled_lib", failing_library)

    r = client.post("/api/core/install", json={"core": "esp32:esp32"})
    assert "*** FastLED library install failed (exit 1) ***" in r.text
    assert "ready." not in r.text


def test_a_small_core_needs_less_room_than_the_esp32(monkeypatch, tmp_path):
    _free_space(monkeypatch, tmp_path, 1.2)
    assert toolchain._core_install_space_shortfall("arduino:avr") is None
    assert toolchain._core_install_space_shortfall("esp32:esp32") is not None


def test_a_core_built_on_another_core_installs_both(client, monkeypatch):
    phases = []

    def phase(label, args, *rest, **kwargs):
        phases.append(label)
        yield ""
        return 0

    monkeypatch.setattr(toolchain, "_ARDUINO_CLI", "arduino-cli")
    monkeypatch.setattr(toolchain, "_core_install_space_shortfall", lambda core: "")
    monkeypatch.setattr(toolchain, "_run_phase", phase)
    monkeypatch.setattr(toolchain, "_ensure_arduino_fastled_lib", lambda: iter(()))
    r = client.post("/api/core/install", json={"core": "SparkFun:avr"})
    assert "SparkFun:avr ready." in r.text
    assert phases == ["register board URL", "update index", "install arduino:avr", "install SparkFun:avr"]


def test_unknown_free_space_does_not_block_an_install(monkeypatch, tmp_path):
    _free_space(monkeypatch, tmp_path, 0)
    monkeypatch.setattr(toolchain, "_free_bytes", lambda path: None)
    assert toolchain._core_install_space_shortfall("esp32:esp32") is None


def test_a_core_update_is_refused_when_the_disk_is_too_full(client, monkeypatch, tmp_path):
    _free_space(monkeypatch, tmp_path, 1.2)
    monkeypatch.setattr(toolchain, "_installed_cores", lambda: [("esp32:esp32", "3.3.0", "3.3.12")])
    phases = _phase_recorder(monkeypatch)

    r = client.post("/api/core/upgrade", json={"cores": ["esp32:esp32"]})
    assert "[disk-space]" in r.text and "Update complete" not in r.text
    assert not any("install" in label for label, _args in phases)


def test_a_core_update_after_a_failed_index_update_is_not_called_complete(client, monkeypatch):
    monkeypatch.setattr(toolchain, "_installed_cores", lambda: [("arduino:avr", "1.8.6", "1.8.7")])

    def phase(label, args, sink=None, cwd=None, tool_env=None):
        yield f"[{label}]\n"
        return 1 if label == "update index" else 0

    monkeypatch.setattr(toolchain, "_run_phase", phase)

    r = client.post("/api/core/upgrade", json={})
    assert "Update complete" not in r.text
    assert "*** index not updated (exit 1) ***" in r.text


def _cancel_during(monkeypatch, word):
    """Real `_run_phase` over fake processes; Cancel lands while the command
    containing `word` is running. Returns the commands started."""
    started: list[list[str]] = []

    class Process:
        pid = 0
        returncode = 0

        def __init__(self, args, **kwargs):
            started.append(list(args))
            self.stdout = self
            self.chunks = [b"working\n"]
            if word in args:
                assert toolchain._cancel_active_build()

        def read(self, _size):
            return self.chunks.pop() if self.chunks else b""

        def poll(self):
            return self.returncode

        def wait(self, timeout=None):
            return self.returncode

    monkeypatch.setattr(toolchain, "_ARDUINO_CLI", "/fake/arduino-cli")
    monkeypatch.setattr(toolchain, "_ARDUINO_BASE", ["arduino-cli"])
    monkeypatch.setattr(toolchain.subprocess, "Popen", Process)
    monkeypatch.setattr(toolchain, "_stop_build_process", lambda proc: None)
    return started


@pytest.mark.parametrize("word", ["config", "update-index"])
def test_cancel_stops_the_whole_core_install(client, monkeypatch, word):
    monkeypatch.setattr(toolchain, "_core_install_space_shortfall", lambda core: "")
    started = _cancel_during(monkeypatch, word)

    r = client.post("/api/core/install", json={"core": "esp32:esp32"})
    assert "*** CANCELLED ***" in r.text
    assert "ready." not in r.text and "failed" not in r.text
    assert not any("install" in args for args in started)


def test_cancel_during_the_fastled_install_prints_no_failure_line(client, monkeypatch):
    monkeypatch.setattr(toolchain, "_core_install_space_shortfall", lambda core: "")
    monkeypatch.setattr(toolchain, "_arduino_fastled_lib_ready", False)
    monkeypatch.setattr(toolchain, "_arduino_user_libraries_dir", lambda: None)
    started = _cancel_during(monkeypatch, "lib")

    r = client.post("/api/core/install", json={"core": "arduino:avr"})
    assert any("lib" in args for args in started)
    assert "*** CANCELLED ***" in r.text
    assert "failed" not in r.text and "ready." not in r.text


@pytest.mark.parametrize("name", [
    "audio_lib", "bluetooth_libs", "zero_i2s_lib", "hub75_lib", "irremote_lib",
    "vl53l0x_lib", "vl53l1x_lib", "vl53l4cd_lib", "lvgl_lib",
])
def test_cancel_during_a_library_install_prints_no_failure_line(monkeypatch, tmp_path, name):
    def cancelled(*args, **kwargs):
        yield "*** CANCELLED ***\n"
        return toolchain._BUILD_CANCELLED

    monkeypatch.setattr(toolchain, "_run_phase", cancelled)
    monkeypatch.setattr(toolchain, "_fetch_pinned_library", cancelled)
    for attr in ("_ARDUINO_AUDIO_LIB_DIR", "_ARDUINO_A2DP_LIB_DIR", "_ARDUINO_AUDIO_TOOLS_LIB_DIR"):
        monkeypatch.setattr(toolchain, attr, tmp_path / attr)
    monkeypatch.setattr(toolchain, "_arduino_hub75_matches_pin", lambda: False)
    monkeypatch.setattr(toolchain, "_arduino_irremote_matches_pin", lambda: False)
    monkeypatch.setattr(toolchain, "_arduino_lvgl_lib_ready", False)

    install = getattr(toolchain, f"_ensure_arduino_{name}")()
    output = []
    while True:
        try:
            output.append(next(install))
        except StopIteration as stop:
            result = stop.value
            break
    assert result == toolchain._BUILD_CANCELLED
    assert "failed" not in "".join(output)


@pytest.mark.parametrize("word", ["update-index", "arduino:avr"])
def test_cancel_stops_the_remaining_core_updates(client, monkeypatch, word):
    monkeypatch.setattr(toolchain, "_core_install_space_shortfall", lambda core: "")
    monkeypatch.setattr(toolchain, "_installed_cores",
                        lambda: [("arduino:avr", "1.8.6", "1.8.7"), ("SparkFun:avr", "1.0.0", "1.1.0")])
    started = _cancel_during(monkeypatch, word)

    r = client.post("/api/core/upgrade", json={})
    assert "*** CANCELLED ***" in r.text
    assert "Update complete" not in r.text and "not updated" not in r.text
    assert not any("SparkFun:avr" in args for args in started)
