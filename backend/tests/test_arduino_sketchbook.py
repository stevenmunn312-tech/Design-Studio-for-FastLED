"""The arduino-cli engine keeps its libraries out of the Arduino IDE's sketchbook.

Review item L8 (decided 2026-12-08): cores stay in the IDE's shared data folder,
but the libraries the app installs (the pinned FastLED, LVGL, ...) go into the
app's own sketchbook, so the IDE's sketches keep the versions the user chose.

Each case imports toolchain in a fresh interpreter, because the choice is made
once, at import, from the process environment.
"""
import json
import os
import subprocess
import sys
from pathlib import Path

BACKEND = Path(__file__).resolve().parents[1]

_PROBE = (
    "import json, os, toolchain; "
    "print(json.dumps({'env': os.environ.get('ARDUINO_DIRECTORIES_USER'), "
    "'child': toolchain._TOOLCHAIN_ENV.get('ARDUINO_DIRECTORIES_USER'), "
    "'sketchbook': str(toolchain._ARDUINO_SKETCHBOOK)}))"
)


def _probe(tmp_path: Path, user_value: str | None) -> dict[str, str | None]:
    env = {key: value for key, value in os.environ.items() if key != "ARDUINO_DIRECTORIES_USER"}
    env["FLS_BUILD_DIR"] = str(tmp_path / "build")
    if user_value is not None:
        env["ARDUINO_DIRECTORIES_USER"] = user_value
    result = subprocess.run(
        [sys.executable, "-c", _PROBE],
        cwd=BACKEND, env=env, capture_output=True, text=True, timeout=120, check=True,
    )
    return json.loads(result.stdout.strip().splitlines()[-1])


def test_arduino_cli_installs_libraries_into_the_apps_own_sketchbook(tmp_path: Path) -> None:
    seen = _probe(tmp_path, None)
    expected = str(tmp_path / "build" / ".arduino-sketchbook")
    assert seen["sketchbook"] == expected
    assert seen["env"] == expected
    # Every toolchain child process sees it, the library installs included.
    assert seen["child"] == expected


def test_a_sketchbook_the_user_chose_is_left_alone(tmp_path: Path) -> None:
    chosen = str(tmp_path / "my-sketchbook")
    seen = _probe(tmp_path, chosen)
    assert seen["env"] == chosen
    assert seen["child"] == chosen
