"""The part importer's library mode: parts published online, not bundled.

A library part keeps its overlay in `src/build/parts/library/`. `--library`
writes its manifest and render to a folder for `scripts/parts/sign.mjs index`
and refuses a part nobody has reviewed.
"""
import importlib.util
import json
import sys
from pathlib import Path

import pytest

pytest.importorskip("PIL")
from PIL import Image  # noqa: E402

_ROOT = Path(__file__).resolve().parents[2]
_ASSETS = _ROOT / "scripts" / "assets"
PART_ID = "test-library-ring"


@pytest.fixture()
def importer(tmp_path, monkeypatch):
    sys.path.insert(0, str(_ASSETS))
    try:
        spec = importlib.util.spec_from_file_location("import_part_assets_library", _ASSETS / "import-part-assets.py")
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
    finally:
        sys.path.remove(str(_ASSETS))
    library = tmp_path / "library"
    library.mkdir()
    monkeypatch.setattr(module, "LIBRARY_OVERLAYS_DIR", library)
    return module


def write_part(tmp_path, importer, verification="reviewed"):
    assets = tmp_path / "assets"
    part_dir = assets / PART_ID
    part_dir.mkdir(parents=True)
    Image.new("RGBA", (40, 20), (10, 20, 30, 255)).save(part_dir / f"{PART_ID}.png")
    (part_dir / "part.json").write_text(json.dumps({
        "partId": PART_ID,
        "label": "Test library ring",
        "category": "led-output",
        "dimensionsMm": {"width": 40.0, "height": 20.0},
        "ledLayout": {"form": "ring", "count": 8, "diameterMm": 32.0},
        "render": {"file": f"{PART_ID}.png", "pxPerMm": 1.0},
    }), encoding="utf-8")
    bundled = json.loads((importer.OVERLAYS_DIR / "ws2812b-ring-8.json").read_text(encoding="utf-8"))
    bundled["verification"] = verification
    (importer.LIBRARY_OVERLAYS_DIR / f"{PART_ID}.json").write_text(json.dumps(bundled), encoding="utf-8")
    return assets


def test_library_mode_writes_the_manifest_render_and_categories(tmp_path, importer):
    assets = write_part(tmp_path, importer)
    out = tmp_path / "out"
    assert importer.build_library(assets, out, importer.library_part_ids()) == 0
    manifest = json.loads((out / f"{PART_ID}.json").read_text(encoding="utf-8"))
    assert manifest["partId"] == PART_ID
    assert manifest["manifestVersion"] == 1
    assert manifest["verification"] == "reviewed"
    assert manifest["render"]["widthPx"] == 40 and manifest["render"]["heightPx"] == 20
    assert (out / f"{PART_ID}.webp").read_bytes()[:4] == b"RIFF"
    categories = json.loads((out / "categories.json").read_text(encoding="utf-8"))
    assert set(manifest["categories"]) <= {category["id"] for category in categories}


def test_library_mode_refuses_a_drafted_part(tmp_path, importer):
    assets = write_part(tmp_path, importer, verification="drafted")
    with pytest.raises(SystemExit, match="only reviewed or bench parts are published"):
        importer.build_library(assets, tmp_path / "out", importer.library_part_ids())


def test_library_mode_refuses_an_overlay_with_no_asset(tmp_path, importer):
    write_part(tmp_path, importer)
    empty = tmp_path / "empty"
    empty.mkdir()
    with pytest.raises(SystemExit, match="no part.json"):
        importer.build_library(empty, tmp_path / "out", importer.library_part_ids())


def test_no_shipped_part_has_both_a_bundled_and_a_library_overlay():
    library = _ROOT / "src" / "build" / "parts" / "library"
    bundled = _ROOT / "src" / "build" / "parts" / "overlays"
    assert not {p.name for p in library.glob("*.json")} & {p.name for p in bundled.glob("*.json")}
