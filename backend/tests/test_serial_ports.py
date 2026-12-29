from types import SimpleNamespace

import toolchain


def test_serial_ports_exposes_usb_identity(client, monkeypatch):
    from serial.tools import list_ports

    monkeypatch.setattr(toolchain, "_ARDUINO_CLI", None)
    monkeypatch.setattr(list_ports, "comports", lambda: [SimpleNamespace(
        device="COM7",
        description="USB JTAG/serial debug unit",
        vid=0x303A,
        pid=0x1001,
        serial_number="ABC123",
        manufacturer="Espressif",
        product="USB JTAG/serial debug unit",
        interface="CDC",
        location="1-4",
        hwid="USB VID:PID=303A:1001 SER=ABC123",
    )])

    response = client.get("/api/serial/ports")

    assert response.status_code == 200
    assert response.json() == {
        "ok": True,
        "ports": [{
            "address": "COM7",
            "label": "COM7 (USB JTAG/serial debug unit)",
            "protocol": "serial",
            "boards": [],
            "vid": 0x303A,
            "pid": 0x1001,
            "serialNumber": "ABC123",
            "manufacturer": "Espressif",
            "product": "USB JTAG/serial debug unit",
            "interface": "CDC",
            "location": "1-4",
            "hwid": "USB VID:PID=303A:1001 SER=ABC123",
        }],
    }


def test_quick_scan_never_runs_board_list(client, monkeypatch):
    # The Upload tab polls with ?quick=1; `board list` opens every port, so a
    # poll must not reach it or it would fight the serial monitor.
    import subprocess
    from serial.tools import list_ports

    monkeypatch.setattr(toolchain, "_ARDUINO_CLI", "/fake/arduino-cli")
    calls = []
    monkeypatch.setattr(subprocess, "run", lambda *args, **kwargs: calls.append(args) or SimpleNamespace(stdout="{}"))
    monkeypatch.setattr(list_ports, "comports", lambda: [SimpleNamespace(
        device="COM5", description="USB-SERIAL CH340", vid=None, pid=None, serial_number=None,
        manufacturer=None, product=None, interface=None, location=None, hwid=None,
    )])

    response = client.get("/api/serial/ports?quick=1")

    assert response.status_code == 200
    assert [port["address"] for port in response.json()["ports"]] == ["COM5"]
    assert calls == []


def _fake_esptool(monkeypatch, stdout="", error=None):
    import subprocess

    import firmware

    calls = []

    def run(command, **kwargs):
        calls.append(command)
        if error:
            raise error
        return SimpleNamespace(stdout=stdout, returncode=0)

    monkeypatch.setattr(toolchain, "_ESPTOOL_BIN", "esptool")
    monkeypatch.setattr(firmware.subprocess, "run", run)
    assert subprocess.run is run
    return calls


def test_serial_chip_names_the_chip_the_bootloader_reports(client, monkeypatch):
    calls = _fake_esptool(monkeypatch, "Connecting....\nDetecting chip type... ESP32-S3\nChip type:          ESP32-S3 (QFN56)\n")

    response = client.get("/api/serial/chip", params={"port": "COM3"})

    assert response.json() == {"ok": True, "chip": "ESP32-S3"}
    # The ROM loader only: a board put in download mode by hand stays there.
    assert calls == [["esptool", "--port", "COM3", "--connect-attempts", "2", "--no-stub", "chip-id"]]


def test_serial_chip_reads_a_package_name_as_its_family(client, monkeypatch):
    import firmware

    assert firmware._parse_esp_chip("Chip type:          ESP32-D0WD-V3 (revision v3.1)") == "ESP32"
    assert firmware._parse_esp_chip("Detecting chip type... ESP8266\nChip type: ESP8266EX") == "ESP8266"
    assert firmware._parse_esp_chip("Detecting chip type... ESP32-C6") == "ESP32-C6"
    assert firmware._parse_esp_chip("Detecting chip type... ESP32-C61") == "ESP32-C61"
    assert firmware._parse_esp_chip("Chip type:          ESP32-C61 (revision v1.0)") == "ESP32-C61"
    assert firmware._parse_esp_chip("A fatal error occurred: Failed to connect") is None


def test_serial_chip_is_unknown_when_the_board_does_not_answer(client, monkeypatch):
    import subprocess

    _fake_esptool(monkeypatch, error=subprocess.TimeoutExpired("esptool", 12))
    assert client.get("/api/serial/chip", params={"port": "COM3"}).json() == {"ok": True, "chip": None}

    _fake_esptool(monkeypatch, "A fatal error occurred: Failed to connect to Espressif device: No serial data received.")
    assert client.get("/api/serial/chip", params={"port": "COM3"}).json() == {"ok": True, "chip": None}


def test_serial_chip_opens_no_port_without_esptool(client, monkeypatch):
    calls = _fake_esptool(monkeypatch, "Detecting chip type... ESP32")
    monkeypatch.setattr(toolchain, "_ESPTOOL_BIN", None)

    assert client.get("/api/serial/chip", params={"port": "COM3"}).json() == {"ok": True, "chip": None}
    assert calls == []
