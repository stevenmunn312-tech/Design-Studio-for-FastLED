import sys
from pathlib import Path

import pytest

# The helper modules sit directly in backend/, not in a package — make it importable as
# `import app` regardless of where pytest is invoked from.
sys.path.insert(0, str(Path(__file__).resolve().parent))


@pytest.fixture(autouse=True)
def _isolated_compile_markers(monkeypatch, tmp_path_factory):
    """No test sweeps the real arduino-cli cache, writes markers into backend/
    or asks a real arduino-cli where its cache is."""
    import toolchain

    home = tmp_path_factory.mktemp("compiles")
    monkeypatch.setattr(toolchain, "_COMPILE_MARKER_DIR", home / "markers")
    monkeypatch.setattr(toolchain, "_arduino_cache_roots", lambda: ([home / "cache"], True))
