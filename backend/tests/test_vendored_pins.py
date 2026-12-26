"""A vendored fbuild library is replaced when its pin moves, and kept while it matches."""

import pytest

import toolchain

HUB75 = ("_ensure_fbuild_hub75_lib", "_fbuild_hub75_lib_ready", "_HUB75_VERSION")
AUDIO = ("_ensure_fbuild_audio_lib", "_fbuild_audio_lib_ready", "_PLAYER_AUDIO_VERSION")
ZERO = ("_ensure_fbuild_zero_i2s_lib", "_fbuild_zero_i2s_lib_ready", "_ZERO_I2S_VERSION")


@pytest.fixture
def libraries(tmp_path, monkeypatch):
    """Copies as they are on disk today: right version, no marker."""
    copies = (
        ("_FBUILD_HUB75_LIB_DIR", f"src/{toolchain._HUB75_HEADER}", f" {toolchain._HUB75_VERSION}"),
        # The audio release states the wrong version of itself.
        ("_FBUILD_AUDIO_LIB_DIR", "src/Audio.h", "2.0.0"),
        ("_FBUILD_ZERO_I2S_LIB_DIR", "Adafruit_ZeroI2S.h", toolchain._ZERO_I2S_VERSION),
        ("_FBUILD_ZERO_DMA_LIB_DIR", "Adafruit_ZeroDMA.h", toolchain._ZERO_DMA_VERSION),
    )
    headers = {}
    for attribute, header, version in copies:
        path = tmp_path / attribute
        (path / header).parent.mkdir(parents=True)
        (path / header).write_text("old", encoding="utf-8")
        (path / "library.properties").write_text(f"version={version}\n", encoding="utf-8")
        monkeypatch.setattr(toolchain, attribute, path)
        headers[path] = header
    for _ensure, ready, _version in (HUB75, AUDIO, ZERO):
        monkeypatch.setattr(toolchain, ready, False)
    fetched = []

    def fetch(label, url, tag, library_dir, keep=None):
        fetched.append(tag)
        (library_dir / headers[library_dir]).parent.mkdir(parents=True, exist_ok=True)
        (library_dir / headers[library_dir]).write_text("new", encoding="utf-8")
        (library_dir / "library.properties").write_text(f"version={tag}\n", encoding="utf-8")
        yield "fetched\n"
        return 0

    monkeypatch.setattr(toolchain, "_fetch_pinned_library", fetch)
    return fetched


@pytest.mark.parametrize("ensure, ready, version", [HUB75, AUDIO, ZERO])
def test_a_copy_already_at_the_pin_needs_no_download(libraries, ensure, ready, version):
    assert list(getattr(toolchain, ensure)()) == []
    assert libraries == []


@pytest.mark.parametrize("ensure, ready, version", [HUB75, AUDIO, ZERO])
def test_moving_the_pin_replaces_the_copy_once(libraries, monkeypatch, ensure, ready, version):
    monkeypatch.setattr(toolchain, version, "99.0.0")
    list(getattr(toolchain, ensure)())
    assert libraries == ["99.0.0"]
    # A new helper process checks the disk again.
    monkeypatch.setattr(toolchain, ready, False)
    assert list(getattr(toolchain, ensure)()) == []
    # And again when the pin moves on from a copy that carries a marker.
    monkeypatch.setattr(toolchain, ready, False)
    monkeypatch.setattr(toolchain, version, "99.1.0")
    list(getattr(toolchain, ensure)())
    assert libraries == ["99.0.0", "99.1.0"]
