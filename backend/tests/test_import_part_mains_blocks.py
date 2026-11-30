"""The part importer's validation of the AC-plan blocks.

`powerSupply.acInput`, `mainsSwitch` and `contactor` mirror their specs in
src/build/parts/manifest/blockSpecs.ts; the AC plan (src/build/power/mainsBanks.ts)
reads them. A malformed rating stops the import rather than reaching the plan
as unknown.
"""
import importlib.util
import sys
from pathlib import Path

import pytest

pytest.importorskip("PIL")

_ASSETS = Path(__file__).resolve().parents[2] / "scripts" / "assets"


@pytest.fixture(scope="module")
def importer():
    sys.path.insert(0, str(_ASSETS))
    try:
        spec = importlib.util.spec_from_file_location("import_part_assets", _ASSETS / "import-part-assets.py")
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        return module
    finally:
        sys.path.remove(str(_ASSETS))


AC_INPUT = {"currentA": [[115, 6.8], [230, 3.4]], "inrushPeakA": [[115, 60], [230, 60]], "basis": "typical", "efficiency": 0.835}
SSR = {
    "kind": "ssr", "maxLoadVac": 265, "continuousA": 25, "continuousAmbientC": 40,
    "continuousBasis": "AC-51 on a heatsink", "surgePeakA": 325, "surgeBasis": "non-repetitive",
    "turnOn": "zero-cross", "snubber": "integrated",
    "heatsinkAt40C": [[25, 2.37], [2.5, None]],
    "terminals": ["1/L1", "2/T1"], "terminalPositions": [[0.18, 0.14], [0.77, 0.14]],
}
COIL = {
    "poles": 4, "contacts": "4 NO", "coilVoltageV": 24, "coilKind": "ac-dc", "coilCurrentMa": 250,
    "coilOperateMinV": 20.4, "coilOperateMaxV": 26.4, "coilPowerW": 6, "coilSuppression": "varistor",
    "coilTerminals": ["A1", "A2"],
}


def test_keeps_a_datasheet_ac_input(importer):
    assert importer.ac_input_block(AC_INPUT) == AC_INPUT
    without = {key: value for key, value in AC_INPUT.items() if key != "efficiency"}
    assert importer.ac_input_block(without) == without


@pytest.mark.parametrize("change", [
    {"basis": "guess"},
    {"currentA": []},
    {"inrushPeakA": [[230, -60]]},
    {"currentA": [[10, 3.4]]},
    {"efficiency": 1.5},
    {"cold": True},
])
def test_refuses_a_malformed_ac_input(importer, change):
    assert importer.ac_input_block({**AC_INPUT, **change}) is None


def test_keeps_a_mains_switch(importer):
    assert importer.mains_switch_block(SSR) == SSR


@pytest.mark.parametrize("change", [
    {"surgeBasis": "typical"},
    {"turnOn": "phase"},
    {"continuousA": 0},
    {"heatsinkAt40C": [[25, "fan"]]},
    {"terminalPositions": [[0.1, 0.1]]},
    {"lampLedW": -1},
])
def test_refuses_a_malformed_mains_switch(importer, change):
    assert importer.mains_switch_block({**SSR, **change}) is None


def test_refuses_a_mains_switch_missing_a_rating(importer):
    assert importer.mains_switch_block({key: value for key, value in SSR.items() if key != "surgePeakA"}) is None


def test_keeps_a_contactor_coil(importer):
    assert importer.contactor_block(COIL) == COIL


@pytest.mark.parametrize("change", [
    {"coilVoltageV": 30},
    {"coilSuppression": "hope"},
    {"coilTerminals": ["A1"]},
    {"poles": 0},
])
def test_refuses_a_malformed_contactor_coil(importer, change):
    assert importer.contactor_block({**COIL, **change}) is None
