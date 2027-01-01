#!/usr/bin/env python3
"""Import Blender *part* assets into the app's part catalogue.

The sibling of `import-board-assets.py`, for everything that is not a board:
microphones, amplifiers, storage modules, LED outputs, support parts.

    python scripts/assets/import-part-assets.py "C:/Users/User/Desktop/Blender Assets/Parts"
    python scripts/assets/import-part-assets.py --check "<asset-root>"   # report only
    python scripts/assets/import-part-assets.py --only <part-id>[,<part-id>] "<asset-root>"
    python scripts/assets/import-part-assets.py --library <out-dir> "<asset-root>"

`--library` builds the parts that are published to the online parts library
and not bundled with the app. Such a part has its overlay in
`src/build/parts/library/<part-id>.json` instead of `overlays/`. The normal
import leaves it out of the generated catalogue; `--library` writes its
manifest (`<part-id>.json`), its render (`<part-id>.webp`) and a copy of
`categories.json` to `<out-dir>`, the folder `scripts/parts/sign.mjs index`
signs. It writes nothing inside the repository.

`--only` is for adding or updating a part: it re-encodes just the named renders
and keeps every other WebP as imported, which takes seconds rather than
minutes. Every `part.json` is still read, so the generated catalogue stays
complete and picks up any edited facts. Run without it (or with `--check`) to
confirm the whole render set.

## Renders are written only when they change

WebP encoding here is deterministic: the same PNG always yields the same bytes.
So a render that shows up as modified after an import means its *source PNG
changed* in the asset workspace, not that the importer churned it. That
happened once already: a through-hole drilling pass re-rendered ten parts, the
renders were never imported, and the next import's diff looked like noise and
was reverted. The importer therefore writes a WebP only when its bytes differ,
names every render it updated at the end, and `--check` lists stale renders
without writing anything.

Reads each `<asset-root>/<part-id>/part.json`, converts the raw Cycles PNG to
WebP under `public/parts/`, and emits a generated TypeScript module.

## Overlays: everything a part.json does not measure

`part.json` holds the measured facts. Everything else a v1 manifest carries
(revision, part types, shelf categories, verification, sources, interfaces,
copy, and the `sdCard`, `rtc`, `uartPlayer`, `rs485` and `midiDin` blocks) is written in `src/build/parts/overlays/<part-id>.json` and merged over
it here, so the generated module holds full part manifests. An overlay is
reviewed in Git; it never overrides a measured field, and a part with no
overlay, an overlay with no part, an unknown field or an unknown word stops
the import. The shelf category tree is `overlays/categories.json`, emitted as
`partCategoriesData.ts`.

## Why the app should not hand-declare these numbers

Every `part.json` records `dimensionsMm` verified against a datasheet or a
fabrication print — that is a rule of the modelling brief, not a courtesy. The
app had been declaring footprints from memory instead, and two of the three it
had guessed were wrong: the MAX98357A by nearly half its length, and a ring's
diameter by a formula that is off at both ends of the range. The hardware view
exists to show parts at true relative scale, so a wrong millimetre figure is
not a cosmetic issue — it is the view telling a quiet lie about the bench.

Importing the measurements removes the opportunity to guess.
"""
from __future__ import annotations

import io
import json
import math
import re
import sys
from pathlib import Path

try:
    from PIL import Image
except ImportError:
    sys.exit("Pillow is required: pip install Pillow")

from render_indicators import import_indicators

REPO = Path(__file__).resolve().parents[2]

# Renders whose WebP differed from the source; filled by convert_render.
UPDATED_RENDERS: list[str] = []
CHECK_ONLY = False
# Part ids named with --only: their renders are re-encoded, every other part
# keeps the WebP already imported. None means every render is re-encoded.
ONLY_PARTS: set[str] | None = None
OUT_TS = REPO / "src" / "build" / "generated" / "partCatalogueData.ts"
OUT_RENDERS = REPO / "public" / "parts"

# Matches the board importer. Parts are rendered at 12 px/mm clamped to
# 400-1200 px, so they arrive already sized for display; only the encoding
# changes here.
WEBP_QUALITY = 82

CATEGORIES = {
    "microphone", "amplifier", "storage", "led-output",
    "input-control", "audio-source", "support", "display", "switching-power", "power-monitor",
    "power-conversion",
    "communication",
    "battery",
}

# Spellings the modelling pipeline emits that mean an existing category. The
# app's categories are singular ("microphone", "amplifier"), and normalising
# here rather than editing each manifest keeps a re-export from quietly
# reintroducing a category the app does not know.
CATEGORY_ALIASES = {
    "displays": "display",
}


OUT_CATEGORIES_TS = REPO / "src" / "build" / "generated" / "partCategoriesData.ts"
OVERLAYS_DIR = REPO / "src" / "build" / "parts" / "overlays"
CATEGORIES_FILE = OVERLAYS_DIR / "categories.json"
# Overlays of parts published to the online library and not bundled.
LIBRARY_OVERLAYS_DIR = REPO / "src" / "build" / "parts" / "library"
VOCABULARY_TS = REPO / "src" / "build" / "parts" / "manifest" / "vocabulary.ts"
PART_TYPES_TS = REPO / "src" / "build" / "parts" / "partTypes.ts"

# Format 1 is what releases 1.0.0 to 1.0.5 read, format 2 what 1.1.0 and 1.2.0 read, and
# format 3 came with 1.3.0. A part that depends on a fact those
# releases ignore is stamped with a later format, which they refuse as "needs a newer
# app". The rules mirror src/build/parts/manifest/manifestVersion.ts, whose validator
# refuses a manifest stamped lower than they say.
FORMAT_1_NODE_ADDRESS = {
    "environmentSensor": 0x77,
    "lightSensor": 0x23,
    "motionVectorSensor": 0x68,
    "touchPad": 0x5A,
    "powerMonitor": 0x40,
    "pwmDriver": 0x40,
    "distanceSensor": 0x29,
}
ECHO_DIVIDER_ABOVE_V = 3.6
FORMAT_1_MAX_LED_VOLTS = 12
# `APA102_FAMILY` in src/state/output/chipsetOptions.ts: releases before format 3 plan no clock line.
FORMAT_3_CHIPSETS = {"APA102", "APA102HD", "SK9822", "SK9822HD", "HD107", "HD107HD"}


def required_manifest_version(manifest: dict) -> int:
    """The lowest manifest format whose readers honour every fact `manifest` depends on."""
    led = manifest.get("ledOutput")
    if isinstance(led, dict) and led.get("chipset") in FORMAT_3_CHIPSETS:
        return 3
    if isinstance(led, dict) and isinstance(led.get("supplyVolts"), (int, float)) and led["supplyVolts"] > FORMAT_1_MAX_LED_VOLTS:
        return 2
    environment = manifest.get("environmentSensor")
    if isinstance(environment, dict) and "i2cAddresses" not in environment:
        return 2
    if isinstance(environment, dict) and ("humidityMinPercent" not in environment or "pressureMinHpa" not in environment):
        return 2
    motion = manifest.get("motionVectorSensor")
    if isinstance(motion, dict) and "gyroRangeDps" not in motion:
        return 2
    panel = manifest.get("tftPanel")
    if isinstance(panel, dict) and panel.get("round") is True:
        return 2
    analog = manifest.get("analogSensor")
    if isinstance(analog, dict) and analog.get("differential") is True:
        return 2
    if "touchElectrode" in manifest or "pwmLedLoad" in manifest or "dmxFixture" in manifest or "gpioExpander" in manifest or "adcExpander" in manifest or "i2cMultiplexer" in manifest:
        return 2
    distance = manifest.get("distanceSensor")
    if isinstance(distance, dict) and distance.get("interface") != "I2C":
        echo = distance.get("echoVolts")
        if isinstance(echo, (int, float)) and not isinstance(echo, bool) and echo <= ECHO_DIVIDER_ABOVE_V:
            return 2
    for block, node_address in FORMAT_1_NODE_ADDRESS.items():
        spec = manifest.get(block)
        if not isinstance(spec, dict) or not isinstance(spec.get("defaultI2cAddress"), int):
            continue
        if spec["defaultI2cAddress"] != node_address and node_address in (spec.get("i2cAddresses") or []):
            return 2
    return 1

# What an overlay may carry. Everything else in a manifest is a measured fact
# from the part's own part.json, and an overlay never overrides one.
OVERLAY_FIELDS = (
    "revision", "partTypes", "categories", "verification", "sources", "interfaces", "copy",
    "pads", "padHoleRadiusPx", "supplyRail", "powerPadLabel", "converterPadsMm",
    # Type blocks that part.json has never carried: the repo-held facts of the
    # audio, storage, clock, comms and simple input types. They are written
    # here, in the repository, and checked against the block spec by the
    # manifest test.
    *("microphone", "lineInput", "i2sAudio", "powerAmp", "sdCard", "rtc", "uartPlayer", "rs485", "midiDin",
      "motionSensor", "keypad", "irReceiver", "tftPanel", "levelShifter", "ledOutput", "button", "lamp", "potentiometer",
      "touchElectrode", "pwmLedLoad", "dmxFixture", "gpioExpander", "adcExpander", "i2cMultiplexer"),
)
# Each overlay-held block maps to the keys it may hold; the app's manifest
# validator (blockSpecs.ts) checks the values. A part.json that also carries
# one of these blocks is a conflict, not a merge.
OVERLAY_BLOCKS = {
    "microphone": ("device", "fastledFactory", "fastledProfile", "captureAdapter"),
    "lineInput": ("device", "channels"),
    "i2sAudio": ("device", "output"),
    "powerAmp": ("device", "supplyVolts", "channels", "inputKind"),
    "sdCard": ("supplyVolts", "levelShifted"),
    "rtc": ("device", "i2cAddress"),
    "uartPlayer": ("device", "supplyMinV", "supplyMaxV", "maxCurrentMa", "baud", "commandGapMs", "bootMs"),
    "rs485": ("device", "supplyVolts", "rxLogicVolts", "terminationFitted", "terminationRef"),
    "midiDin": ("device", "supplyVolts", "isolated", "inputSocket"),
    "motionSensor": ("activeLevel", "holdSeconds", "supplyVolts"),
    "keypad": ("rows", "columns", "legends", "rowLabels", "columnLabels"),
    "irReceiver": ("supplyVolts", "carrierKHz"),
    "button": ("contact", "output"),
    # A lit button's lamp. It only ever sits beside a bare-contact `button` on a
    # ButtonBank part, a type older apps already refuse, so it needs no format bump.
    "lamp": ("kind", "volts", "currentMa", "positivePad", "negativePad"),
    "touchElectrode": ("thresholdPercent",),
    "pwmLedLoad": ("channels", "supplyVolts", "wattsPerMeter", "channelWattsPerMeter", "cutMm", "maxRunM"),
    "dmxFixture": ("channels", "watts"),
    "gpioExpander": ("device", "i2cAddresses", "defaultI2cAddress"),
    "adcExpander": ("device", "i2cAddresses", "defaultI2cAddress"),
    "i2cMultiplexer": ("device", "i2cAddresses", "defaultI2cAddress"),
    "potentiometer": ("resistanceOhms", "taper", "travel"),
    "tftPanel": ("colorOrder", "mirroredColumns", "invert", "columnOffset", "rowOffset", "round"),
    "levelShifter": ("device", "packageName", "channels", "supplyMinV", "supplyMaxV", "inputHighMinV",
                     "channelPads", "vccPad", "gndPad", "tieHighPads", "tieLowPads"),
    # An LED product's facts. Its geometry (form, count, width, height, diameterMm,
    # pitchMm) is what part.json already measures as `ledLayout`; the importer folds
    # that into this block, so an overlay carries the rest and never repeats a
    # measured key. A part with no `ledLayout` states its own geometry here.
    "ledOutput": ("form", "chipset", "colorOrder", "supplyVolts", "fullWhiteMa", "pitchMm", "count", "maxCount",
                  "cutEvery", "width", "height", "wiring", "diameterMm", "maxDataRateMhz", "scan",
                  "ledsPerPixel", "positions"),
}
# The keys part.json's `ledLayout` measures; they become `ledOutput` fields.
LED_LAYOUT_KEYS = ("form", "count", "width", "height", "diameterMm", "pitchMm")
OVERLAY_BLOCK_FIELDS = tuple(OVERLAY_BLOCKS)
OVERLAY_COPY_FIELDS = {"summary": 300, "wiringNote": 600, "hint": 200, "optionLabel": 120}
# Numbers a copy block may carry, with their inclusive range.
OVERLAY_COPY_NUMBERS = {"optionOrder": (1, 999)}
# Fields a part.json owns even when a particular part leaves one out.
MEASURED_FIELDS = {
    "manifestVersion", "partId", "label", "category", "manufacturer", "logicVoltage", "dimensionsMm",
    "pinLabelsLeftToRight", "notes", "ledLayout", "render", "pins",
}
ID_PATTERN = re.compile(r"^[a-z0-9]+(?:-[a-z0-9]+)*$")


class OverlayError(Exception):
    """An overlay or the category tree breaks a rule; the message says which."""


def _ts_list(source: str, name: str) -> list[str]:
    """The string literals of `export const <name> = [ ... ] as const` in a TypeScript file."""
    match = re.search(rf"export const {name}\s*=\s*\[(.*?)\]\s*as const", source, re.S)
    if not match:
        raise OverlayError(f"cannot find {name} in the TypeScript vocabulary")
    return re.findall(r"'([^']+)'", match.group(1))


def load_vocabulary() -> dict[str, set[str]]:
    """The words an overlay may use, read from the app's own vocabulary and registry files."""
    vocabulary = VOCABULARY_TS.read_text(encoding="utf-8")
    registry = PART_TYPES_TS.read_text(encoding="utf-8")
    part_types = set(re.findall(r"nodeType:\s*'([A-Za-z0-9]+)'", registry))
    for aliases in re.findall(r"aliases:\s*\[(.*?)\]", registry, re.S):
        part_types.update(re.findall(r"'([^']+)'", aliases))
    return {
        "interfaces": set(_ts_list(vocabulary, "INTERFACE_IDS")),
        "verification": set(_ts_list(vocabulary, "VERIFICATION_LEVELS")),
        "supplyRails": set(_ts_list(vocabulary, "SUPPLY_RAILS")),
        "partTypes": part_types,
    }


def validate_categories(categories) -> list[dict]:
    """The shelf category tree: unique permanent ids, real parents, no cycles."""
    if not isinstance(categories, list) or not categories:
        raise OverlayError("categories.json: expected a non-empty list")
    by_id: dict[str, dict] = {}
    for index, category in enumerate(categories):
        where = f"categories.json[{index}]"
        if not isinstance(category, dict):
            raise OverlayError(f"{where}: expected an object")
        unknown = sorted(set(category) - {"id", "label", "order", "parent", "aliases"})
        if unknown:
            raise OverlayError(f"{where}: unknown field(s) {', '.join(unknown)}")
        cid = category.get("id")
        if not isinstance(cid, str) or not ID_PATTERN.match(cid):
            raise OverlayError(f"{where}: id must be lowercase words joined by hyphens")
        if cid in by_id:
            raise OverlayError(f"{where}: duplicate category id {cid!r}")
        if not isinstance(category.get("label"), str) or not category["label"].strip():
            raise OverlayError(f"{cid}: label must be a non-empty string")
        if not isinstance(category.get("order"), int) or isinstance(category["order"], bool):
            raise OverlayError(f"{cid}: order must be a whole number")
        parent = category.get("parent")
        if parent is not None and not isinstance(parent, str):
            raise OverlayError(f"{cid}: parent must be a category id or null")
        aliases = category.get("aliases", [])
        if not isinstance(aliases, list) or not all(isinstance(a, str) and ID_PATTERN.match(a) for a in aliases):
            raise OverlayError(f"{cid}: aliases must be a list of category ids")
        by_id[cid] = category
    known = set(by_id)
    for category in categories:
        for alias in category.get("aliases", []):
            if alias in known:
                raise OverlayError(f"{category['id']}: alias {alias!r} is also a live category id")
        parent = category.get("parent")
        if parent is not None and parent not in known:
            raise OverlayError(f"{category['id']}: parent {parent!r} is not a category")
    for cid in by_id:
        seen = {cid}
        parent = by_id[cid].get("parent")
        while parent is not None:
            if parent in seen:
                raise OverlayError(f"{cid}: category parents form a cycle")
            seen.add(parent)
            parent = by_id[parent].get("parent")
    return categories


def load_categories() -> list[dict]:
    if not CATEGORIES_FILE.exists():
        raise OverlayError(f"missing {CATEGORIES_FILE.relative_to(REPO)}")
    return validate_categories(json.loads(CATEGORIES_FILE.read_text(encoding="utf-8")))


def merge_overlay(entry: dict, overlay, category_ids: set[str], vocabulary: dict[str, set[str]]) -> dict:
    """The part's v1 manifest: its measured facts with its overlay merged over them.

    Raises OverlayError for an overlay that is missing, names a field it may
    not carry, tries to override a measured fact, or uses a word the app does
    not know. The overlay never wins over `part.json`: a field the part
    measures is refused, not merged.
    """
    part_id = entry["partId"]
    # `ledLayout` is part.json's name for the geometry the manifest holds in `ledOutput`.
    led_layout = entry.get("ledLayout")
    entry = {key: value for key, value in entry.items() if key != "ledLayout"}
    if overlay is None:
        raise OverlayError(f"{part_id}: no overlay in {OVERLAYS_DIR.relative_to(REPO)}/{part_id}.json")
    if not isinstance(overlay, dict):
        raise OverlayError(f"{part_id}: overlay must be an object")
    for key in overlay:
        if key in OVERLAY_BLOCK_FIELDS and key in entry:
            raise OverlayError(f"{part_id}: overlay sets block {key!r} but part.json already carries it")
        if key in OVERLAY_FIELDS:
            continue
        if key in entry or key in MEASURED_FIELDS:
            raise OverlayError(f"{part_id}: overlay may not set {key!r}; it is a measured fact in part.json")
        raise OverlayError(f"{part_id}: overlay names unknown field {key!r}")
    for key in ("revision", "partTypes", "categories", "verification", "sources"):
        if key not in overlay:
            raise OverlayError(f"{part_id}: overlay is missing {key!r}")

    revision = overlay["revision"]
    if not isinstance(revision, int) or isinstance(revision, bool) or revision < 1:
        raise OverlayError(f"{part_id}: revision must be a whole number from 1")

    part_types = overlay["partTypes"]
    if (not isinstance(part_types, list) or not 1 <= len(part_types) <= 8
            or not all(isinstance(t, str) for t in part_types) or len(set(part_types)) != len(part_types)):
        raise OverlayError(f"{part_id}: partTypes must be one to eight distinct part type ids")
    for part_type in part_types:
        if part_type not in vocabulary["partTypes"]:
            raise OverlayError(f"{part_id}: part type {part_type!r} is not in partTypes.ts")

    categories = overlay["categories"]
    if (not isinstance(categories, list) or not 1 <= len(categories) <= 16
            or not all(isinstance(c, str) for c in categories) or len(set(categories)) != len(categories)):
        raise OverlayError(f"{part_id}: categories must be one or more distinct category ids")
    for category in categories:
        if category not in category_ids:
            raise OverlayError(f"{part_id}: category {category!r} is not in categories.json")

    if overlay["verification"] not in vocabulary["verification"]:
        raise OverlayError(f"{part_id}: verification must be one of {', '.join(sorted(vocabulary['verification']))}")

    sources = overlay["sources"]
    if not isinstance(sources, list):
        raise OverlayError(f"{part_id}: sources must be a list")
    for index, source in enumerate(sources):
        where = f"{part_id}: sources[{index}]"
        if not isinstance(source, dict) or set(source) != {"facts", "ref"}:
            raise OverlayError(f"{where}: expected exactly facts and ref")
        facts = source["facts"]
        if (not isinstance(facts, list) or not facts
                or not all(isinstance(f, str) and f.strip() for f in facts)):
            raise OverlayError(f"{where}: facts must be a non-empty list of manifest field names")
        if not isinstance(source["ref"], str) or not source["ref"].strip():
            raise OverlayError(f"{where}: ref must be a URL or citation")

    if "interfaces" in overlay:
        interfaces = overlay["interfaces"]
        if not isinstance(interfaces, list) or not all(isinstance(i, str) for i in interfaces):
            raise OverlayError(f"{part_id}: interfaces must be a list of interface ids")
        for interface in interfaces:
            if interface not in vocabulary["interfaces"]:
                raise OverlayError(f"{part_id}: interface {interface!r} is not in vocabulary.ts")

    if "copy" in overlay:
        copy = overlay["copy"]
        if not isinstance(copy, dict):
            raise OverlayError(f"{part_id}: copy must be an object")
        for key, value in copy.items():
            if key in OVERLAY_COPY_NUMBERS:
                low, high = OVERLAY_COPY_NUMBERS[key]
                if isinstance(value, bool) or not isinstance(value, int) or not low <= value <= high:
                    raise OverlayError(f"{part_id}: copy.{key} must be a whole number from {low} to {high}")
                continue
            if key not in OVERLAY_COPY_FIELDS:
                raise OverlayError(f"{part_id}: copy names unknown field {key!r}")
            if not isinstance(value, str) or len(value) > OVERLAY_COPY_FIELDS[key]:
                raise OverlayError(f"{part_id}: copy.{key} must be plain text of at most {OVERLAY_COPY_FIELDS[key]} characters")

    validate_drawing_facts(part_id, entry, overlay, vocabulary)
    validate_overlay_blocks(part_id, overlay)

    for block, keys in OVERLAY_BLOCKS.items():
        if block not in overlay:
            continue
        value = overlay[block]
        if not isinstance(value, dict) or not value:
            raise OverlayError(f"{part_id}: {block} must be an object")
        unknown = sorted(set(value) - set(keys))
        if unknown:
            raise OverlayError(f"{part_id}: {block} names unknown field(s) {', '.join(unknown)}")
        if "device" in keys and (not isinstance(value.get("device"), str) or not value["device"].strip()):
            raise OverlayError(f"{part_id}: {block}.device must name the chip")

    merged = {"manifestVersion": 1}
    merged.update(entry)
    for key in OVERLAY_FIELDS:
        if key in overlay:
            merged[key] = overlay[key]
    if led_layout is not None:
        if "ledOutput" not in overlay:
            raise OverlayError(f"{part_id}: part.json measures ledLayout, so the overlay must carry the ledOutput facts")
        if not isinstance(led_layout, dict) or not set(led_layout) <= set(LED_LAYOUT_KEYS):
            raise OverlayError(f"{part_id}: ledLayout may hold only {', '.join(LED_LAYOUT_KEYS)}")
        repeated = sorted((set(led_layout) & set(overlay["ledOutput"])) - ({"count"} if led_layout.get("form") == "strip" else set()))
        if repeated:
            raise OverlayError(f"{part_id}: ledOutput repeats {', '.join(repeated)}, which part.json already measures in ledLayout")
        # A strip's `count` is the length drawn in its picture (six LEDs of tape), not a
        # product fact: the overlay says how long the strip may be (`maxCount`).
        measured = {k: v for k, v in led_layout.items() if not (led_layout.get("form") == "strip" and k == "count")}
        merged["ledOutput"] = {**measured, **overlay["ledOutput"]}
    merged["manifestVersion"] = required_manifest_version(merged)
    return merged


def _is_number(value) -> bool:
    return isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(value)


def validate_drawing_facts(part_id: str, entry: dict, overlay: dict, vocabulary: dict[str, set[str]]) -> None:
    """The Build Diagram's per-part drawing facts: pad points, hole radius and supply rail.

    The same rules as `partManifest.ts`: bounded counts and numbers, pad points
    inside the part's own render, and pads following `pinLabelsLeftToRight`.
    """
    if "pads" in overlay:
        pads = overlay["pads"]
        if not isinstance(pads, list) or not 0 < len(pads) <= 128:
            raise OverlayError(f"{part_id}: pads must be a list of one to 128 points")
        render = entry.get("render") or {}
        labels = entry.get("pinLabelsLeftToRight")
        if labels is not None and len(labels) != len(pads):
            raise OverlayError(f"{part_id}: pads has {len(pads)} points for {len(labels)} pin labels")
        for index, pad in enumerate(pads):
            where = f"{part_id}: pads[{index}]"
            if not isinstance(pad, dict) or set(pad) != {"label", "xPx", "yPx"}:
                raise OverlayError(f"{where}: expected exactly label, xPx and yPx")
            if not isinstance(pad["label"], str) or not pad["label"].strip() or len(pad["label"]) > 40:
                raise OverlayError(f"{where}: label must be non-empty text of at most 40 characters")
            if labels is not None and labels[index] != pad["label"]:
                raise OverlayError(f"{where}: label must be {labels[index]!r}, the pin label at that position")
            for axis, limit_key in (("xPx", "widthPx"), ("yPx", "heightPx")):
                value = pad[axis]
                if not _is_number(value) or value < 0 or value > 8192:
                    raise OverlayError(f"{where}: {axis} must be a number from 0 to 8192")
                if render.get(limit_key) is not None and value > render[limit_key]:
                    raise OverlayError(f"{where}: {axis} lies outside the {render[limit_key]} px render")
    if "padHoleRadiusPx" in overlay:
        radius = overlay["padHoleRadiusPx"]
        if not _is_number(radius) or not 0.1 <= radius <= 200:
            raise OverlayError(f"{part_id}: padHoleRadiusPx must be a number from 0.1 to 200")
    if "supplyRail" in overlay and overlay["supplyRail"] not in vocabulary["supplyRails"]:
        raise OverlayError(f"{part_id}: supplyRail must be one of {', '.join(sorted(vocabulary['supplyRails']))}")
    if "powerPadLabel" in overlay:
        label = overlay["powerPadLabel"]
        if not isinstance(label, str) or not label.strip() or len(label) > 40:
            raise OverlayError(f"{part_id}: powerPadLabel must be non-empty text of at most 40 characters")
        pins = entry.get("pinLabelsLeftToRight")
        if pins is not None and label.upper() not in [pin.upper() for pin in pins]:
            raise OverlayError(f"{part_id}: powerPadLabel {label!r} is not one of the part's pin labels")
    if "converterPadsMm" in overlay:
        pads = overlay["converterPadsMm"]
        names = ("IN+", "IN-", "OUT+", "OUT-")
        if not isinstance(pads, dict) or set(pads) != set(names):
            raise OverlayError(f"{part_id}: converterPadsMm needs exactly IN+, IN-, OUT+ and OUT-")
        for name in names:
            point = pads[name]
            if (not isinstance(point, list) or len(point) != 2
                    or not all(_is_number(v) and 0 <= v <= 1000 for v in point)):
                raise OverlayError(f"{part_id}: converterPadsMm.{name} must be an [x, y] point in millimetres from 0 to 1000")


def _text_list(value, count: int, max_length: int) -> bool:
    return (isinstance(value, list) and len(value) == count
            and all(isinstance(item, str) and item.strip() and len(item) <= max_length for item in value))


def validate_overlay_blocks(part_id: str, overlay: dict) -> None:
    """Shape rules for the blocks an overlay carries; mirrors blockSpecs.ts and keypadSpecIssue."""
    block = overlay.get("motionSensor")
    if block is not None:
        if (not isinstance(block, dict) or not set(block) <= {"activeLevel", "holdSeconds", "supplyVolts"}
                or block.get("activeLevel") not in ("high", "low")
                or not _is_number(block.get("supplyVolts")) or block["supplyVolts"] <= 0
                or ("holdSeconds" in block and (not _is_number(block["holdSeconds"]) or block["holdSeconds"] <= 0))):
            raise OverlayError(f"{part_id}: motionSensor needs activeLevel (high or low), supplyVolts and optional holdSeconds")
    block = overlay.get("keypad")
    if block is not None:
        rows = block.get("rows") if isinstance(block, dict) else None
        columns = block.get("columns") if isinstance(block, dict) else None
        if (not isinstance(block, dict) or set(block) != {"rows", "columns", "legends", "rowLabels", "columnLabels"}
                or not all(isinstance(n, int) and not isinstance(n, bool) and 1 <= n <= 4 for n in (rows, columns))
                or not _text_list(block["legends"], rows * columns, 4)
                or not _text_list(block["rowLabels"], rows, 40)
                or not _text_list(block["columnLabels"], columns, 40)):
            raise OverlayError(f"{part_id}: keypad needs 1 to 4 rows and columns, one legend per key, and one label per row and column")
    block = overlay.get("irReceiver")
    if block is not None:
        if (not isinstance(block, dict) or not set(block) <= {"supplyVolts", "carrierKHz"}
                or not _is_number(block.get("supplyVolts")) or block["supplyVolts"] <= 0
                or ("carrierKHz" in block and (not _is_number(block["carrierKHz"]) or block["carrierKHz"] <= 0))):
            raise OverlayError(f"{part_id}: irReceiver needs supplyVolts and optional carrierKHz")
    block = overlay.get("tftPanel")
    if block is not None:
        if (not isinstance(block, dict) or not {"colorOrder", "mirroredColumns", "invert"} <= set(block) <= set(OVERLAY_BLOCKS["tftPanel"])
                or block["colorOrder"] not in ("RGB", "BGR")
                or not isinstance(block["mirroredColumns"], bool) or not isinstance(block["invert"], bool)
                or ("round" in block and not isinstance(block["round"], bool))
                or any(key in block and (isinstance(block[key], bool) or not isinstance(block[key], int) or not 0 <= block[key] <= 8192)
                       for key in ("columnOffset", "rowOffset"))):
            raise OverlayError(f"{part_id}: tftPanel needs colorOrder (RGB or BGR), mirroredColumns and invert, and optional whole-number columnOffset and rowOffset and a true-or-false round")
    block = overlay.get("levelShifter")
    if block is not None:
        channels = block.get("channels") if isinstance(block, dict) else None
        pad_labels = {pad.get("label") for pad in overlay.get("pads") or [] if isinstance(pad, dict)}
        channel_pads = block.get("channelPads") if isinstance(block, dict) else None
        ties = ("tieHighPads", "tieLowPads")
        required = set(OVERLAY_BLOCKS["levelShifter"]) - set(ties)
        if (not isinstance(block, dict) or not required <= set(block) <= set(OVERLAY_BLOCKS["levelShifter"])
                or not all(isinstance(block[key], list) and 1 <= len(block[key]) <= 16
                           and all(isinstance(label, str) and label.strip() for label in block[key])
                           for key in ties if key in block)
                or not all(isinstance(block[key], str) and block[key].strip() for key in ("device", "packageName", "vccPad", "gndPad"))
                or not isinstance(channels, int) or isinstance(channels, bool) or not 1 <= channels <= 4
                or not all(_is_number(block[key]) and block[key] > 0 for key in ("supplyMinV", "supplyMaxV", "inputHighMinV"))
                or block["supplyMaxV"] < block["supplyMinV"]
                or not isinstance(channel_pads, list) or len(channel_pads) != channels
                or not all(isinstance(pads, dict) and set(pads) == {"in", "out", "oe"}
                           and all(isinstance(label, str) and label.strip() for label in pads.values())
                           for pads in channel_pads)):
            raise OverlayError(f"{part_id}: levelShifter needs device, packageName, one to four channels with that many channelPads (in, out, oe), a supply range, inputHighMinV, vccPad and gndPad, and optional tieHighPads and tieLowPads lists")
        named = [block["vccPad"], block["gndPad"], *(label for pads in channel_pads for label in pads.values()),
                 *block.get("tieHighPads", []), *block.get("tieLowPads", [])]
        missing = sorted({label for label in named if label not in pad_labels})
        if missing:
            raise OverlayError(f"{part_id}: levelShifter names pad(s) the part does not measure: {', '.join(missing)}")


def load_overlay(part_id: str):
    for folder in (OVERLAYS_DIR, LIBRARY_OVERLAYS_DIR):
        path = folder / f"{part_id}.json"
        if path.exists():
            return json.loads(path.read_text(encoding="utf-8"))
    return None


def overlay_part_ids() -> set[str]:
    return {p.stem for p in OVERLAYS_DIR.glob("*.json") if p.name != CATEGORIES_FILE.name}


def library_part_ids() -> set[str]:
    """Parts published to the online library and not bundled with the app."""
    return {p.stem for p in LIBRARY_OVERLAYS_DIR.glob("*.json")}


def convert_render(part_id: str, part_dir: Path, render: dict) -> dict | None:
    """PNG -> WebP under public/parts. Returns the app-facing render record."""
    name = render.get("file")
    if not name:
        return None
    source = part_dir / name
    if not source.exists():
        print(f"  ! {part_id}: render {name} missing", file=sys.stderr)
        return None

    OUT_RENDERS.mkdir(parents=True, exist_ok=True)
    dest = OUT_RENDERS / f"{part_id}.webp"
    if ONLY_PARTS is not None and part_id not in ONLY_PARTS and dest.exists():
        # Not asked for: keep the imported render and read its size from the
        # WebP header rather than re-encoding the PNG, which is the slow part.
        with Image.open(dest) as img:
            width, height = img.width, img.height
        out = {"file": f"parts/{part_id}.webp", "widthPx": width, "heightPx": height}
        if isinstance(render.get("pxPerMm"), (int, float)):
            out["pxPerMm"] = round(float(render["pxPerMm"]), 3)
        return out
    with Image.open(source) as img:
        encoded = io.BytesIO()
        img.save(encoded, "WEBP", quality=WEBP_QUALITY, method=6)
        width, height = img.width, img.height
    data = encoded.getvalue()
    if not dest.exists() or dest.read_bytes() != data:
        UPDATED_RENDERS.append(part_id)
        if not CHECK_ONLY:
            dest.write_bytes(data)

    out = {"file": f"parts/{part_id}.webp", "widthPx": width, "heightPx": height}
    # Recorded rather than recomputed: the asset states the density it actually
    # achieved, which is below the 12 px/mm target for parts over ~100 mm
    # because the 1200 px cap wins. Recomputing here would silently disagree.
    if isinstance(render.get("pxPerMm"), (int, float)):
        out["pxPerMm"] = round(float(render["pxPerMm"]), 3)
    return out


def _is_number(value) -> bool:
    """A finite JSON number; bool is an int in Python and is not one here."""
    return isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(value)


def _safe_label(value, limit: int) -> bool:
    """Short copy with no control or line-separator characters."""
    return (isinstance(value, str) and value.strip() != "" and len(value) <= limit
            and not any(ord(c) < 32 or ord(c) == 127 or c in "\u2028\u2029" for c in value))


def digital_sensor_issue(block) -> str | None:
    """Why a `digitalSensor` block is unusable, or None. Mirrors
    `digitalSensorSpecIssue` in src/state/peripherals/digitalSensor.ts."""
    if not isinstance(block, dict):
        return "is not an object"
    if block.get("activeLevel") not in ("high", "low"):
        return "activeLevel must be high or low"
    if block.get("pullUp") not in ("none", "internal", "external"):
        return "pullUp must be none, internal or external"
    if block["pullUp"] == "internal" and block["activeLevel"] != "low":
        return "an internal pull-up needs an active-low sensor"
    debounce = block.get("debounceMs")
    if not isinstance(debounce, int) or isinstance(debounce, bool) or not 0 <= debounce <= 1000:
        return "debounceMs must be a whole number from 0 to 1000"
    supply = block.get("supplyVolts")
    if supply is not None and not (_is_number(supply) and 0 < supply <= 12):
        return "supplyVolts must be above 0 and at most 12"
    for key in ("activeLabel", "idleLabel"):
        if not _safe_label(block.get(key), 24):
            return f"{key} must be a short plain string (at most 24 characters)"
    return None


def mosfet_protection_issue(block, channels, pwm) -> str | None:
    """Why a mosfet `protection` block is unusable, or None. Mirrors the
    `protection` spec in src/build/parts/manifest/blockSpecs.ts and the
    limits `protectedSwitchSpec` reads in src/state/peripherals/powerSwitch.ts."""
    if not isinstance(block, dict):
        return "is not an object"
    if channels != 1:
        return "needs a one-channel board: an eFuse switches one output"
    if pwm:
        return "cannot be dimmed: the soft start ramps the output over milliseconds"
    if not _safe_label(block.get("device"), 80):
        return "device must be a short plain string"
    if block.get("side") != "high":
        return "side must be high"
    low, high = block.get("loadSupplyMinV"), block.get("loadSupplyMaxV")
    if not (_is_number(low) and _is_number(high) and 0 < low < high):
        return "loadSupplyMinV and loadSupplyMaxV must be positive and in order"
    if not (_is_number(block.get("logicVolts")) and 1 <= block["logicVolts"] <= 5.5):
        return "logicVolts must be from 1 to 5.5"
    for key in ("faultLabel", "powerGoodLabel"):
        if not _safe_label(block.get(key), 40):
            return f"{key} must be a short plain string"
    if not isinstance(block.get("faultActiveLow"), bool):
        return "faultActiveLow must be true or false"
    if not (_is_number(block.get("softStartMs")) and block["softStartMs"] > 0):
        return "softStartMs must be positive"
    if block.get("faultResponse") not in ("auto-retry", "latch-off"):
        return "faultResponse must be auto-retry or latch-off"
    limit = block.get("currentLimit")
    if not isinstance(limit, dict):
        return "needs a currentLimit object"
    if limit.get("rheostat") != "AD5171":
        return "currentLimit.rheostat must be AD5171, the one the sketch can write"
    address = limit.get("i2cAddress")
    if not (isinstance(address, int) and not isinstance(address, bool) and 0x03 <= address <= 0x77):
        return "currentLimit.i2cAddress must be a 7-bit address"
    for key in ("maxCode", "powerOnCode"):
        value = limit.get(key)
        if not (isinstance(value, int) and not isinstance(value, bool) and 0 <= value <= 255):
            return f"currentLimit.{key} must be a whole number from 0 to 255"
    if not limit["maxCode"] >= 1 or limit["powerOnCode"] > limit["maxCode"]:
        return "currentLimit.powerOnCode must be within 0..maxCode"
    for key in ("endToEndOhms", "ampKiloOhms", "minAmps", "maxAmps"):
        if not (_is_number(limit.get(key)) and limit[key] > 0):
            return f"currentLimit.{key} must be positive"
    for key in ("wiperOhms",):
        if not (_is_number(limit.get(key)) and limit[key] >= 0):
            return f"currentLimit.{key} must not be negative"
    for key in ("toleranceFraction", "accuracyFraction"):
        if not (_is_number(limit.get(key)) and 0 <= limit[key] <= 0.9):
            return f"currentLimit.{key} must be from 0 to 0.9"
    if limit["minAmps"] >= limit["maxAmps"]:
        return "currentLimit.minAmps must be below maxAmps"
    return None


def digital_sensor_block(part_id: str, block) -> dict | None:
    issue = digital_sensor_issue(block)
    if issue:
        print(f"  ! {part_id}: digitalSensor block {issue} — skipped", file=sys.stderr)
        return None
    out = {
        "activeLevel": block["activeLevel"],
        "pullUp": block["pullUp"],
        "debounceMs": block["debounceMs"],
        "activeLabel": block["activeLabel"],
        "idleLabel": block["idleLabel"],
    }
    if block.get("supplyVolts") is not None:
        out["supplyVolts"] = block["supplyVolts"]
    return out


def calibration_curve_issue(points) -> str | None:
    """Mirrors `calibrationCurveIssue` in src/state/peripherals/calibrationCurve.ts."""
    if not isinstance(points, list) or len(points) < 2:
        return "needs at least two points"
    if len(points) > 16:
        return "has more than 16 points"
    rising = falling = False
    for index, point in enumerate(points):
        if (not isinstance(point, dict) or not _is_number(point.get("volts")) or not _is_number(point.get("value"))
                or abs(point["volts"]) > 1_000_000 or abs(point["value"]) > 1_000_000):
            return f"point {index + 1} is not a pair of finite numbers"
        if index == 0:
            continue
        before = points[index - 1]
        if point["volts"] <= before["volts"]:
            return f"volts must rise at point {index + 1}"
        if point["value"] > before["value"]:
            rising = True
        if point["value"] < before["value"]:
            falling = True
    if rising and falling:
        return "readings must not change direction"
    if not rising and not falling:
        return "readings must change across the curve"
    return None


def analog_sensor_issue(block) -> str | None:
    """Mirrors `analogSensorSpecIssue` in src/state/peripherals/analogSensor.ts."""
    if not isinstance(block, dict):
        return "is not an object"
    if not _safe_label(block.get("unit"), 8):
        return "unit must be a short label of at most 8 characters"
    supply = block.get("supplyVolts")
    if not (_is_number(supply) and 0 < supply <= 12):
        return "supplyVolts must be above 0 and at most 12"
    differential = block.get("differential")
    if differential is not None and not isinstance(differential, bool):
        return "differential must be true or false"
    # A differential signal is one pad against another, so it may go negative.
    lowest = -5.5 if differential else 0
    adc = block.get("adcRange")
    if (not isinstance(adc, dict) or not _is_number(adc.get("minVolts")) or not _is_number(adc.get("maxVolts"))
            or adc["minVolts"] < lowest or not adc["maxVolts"] > adc["minVolts"] or adc["maxVolts"] > 5.5):
        return f"adcRange needs {lowest:g} <= minVolts < maxVolts <= 5.5"
    curve = calibration_curve_issue(block.get("curve"))
    if curve:
        return f"curve {curve}"
    if any(point["volts"] < lowest or point["volts"] > 5.5 for point in block["curve"]):
        return f"curve volts must lie from {lowest:g} to 5.5"
    low, high = block.get("outputMin"), block.get("outputMax")
    if not (_is_number(low) and _is_number(high) and high > low and abs(low) <= 1_000_000 and abs(high) <= 1_000_000):
        return "outputMin and outputMax must be finite with outputMin below outputMax"
    decimals = block.get("decimals")
    if decimals is not None and (not isinstance(decimals, int) or isinstance(decimals, bool) or not 0 <= decimals <= 4):
        return "decimals must be a whole number from 0 to 4"
    return None


def analog_sensor_block(part_id: str, block) -> dict | None:
    issue = analog_sensor_issue(block)
    if issue:
        print(f"  ! {part_id}: analogSensor block {issue} — skipped", file=sys.stderr)
        return None
    out = {
        "unit": block["unit"],
        "supplyVolts": block["supplyVolts"],
        "adcRange": {"minVolts": block["adcRange"]["minVolts"], "maxVolts": block["adcRange"]["maxVolts"]},
        "curve": [{"volts": p["volts"], "value": p["value"]} for p in block["curve"]],
        "outputMin": block["outputMin"],
        "outputMax": block["outputMax"],
    }
    if block.get("decimals") is not None:
        out["decimals"] = block["decimals"]
    if block.get("differential") is True:
        out["differential"] = True
    return out


def _positive(value) -> bool:
    return isinstance(value, (int, float)) and not isinstance(value, bool) and value > 0


def _voltage_pairs(value, max_amps: float) -> bool:
    return (isinstance(value, list) and 1 <= len(value) <= 4
            and all(isinstance(pair, list) and len(pair) == 2 and all(_positive(v) for v in pair)
                    and 50 <= pair[0] <= 480 and pair[1] <= max_amps for pair in value))


def ac_input_block(block) -> dict | None:
    """A supply's datasheet AC figures; mirrors `powerSupply.acInput` in blockSpecs.ts."""
    if (not isinstance(block, dict) or not {"currentA", "inrushPeakA", "basis"} <= set(block) <= {"currentA", "inrushPeakA", "basis", "efficiency"}
            or not _voltage_pairs(block["currentA"], 200) or not _voltage_pairs(block["inrushPeakA"], 2000)
            or block["basis"] not in ("typical", "maximum")
            or ("efficiency" in block and not (_positive(block["efficiency"]) and block["efficiency"] <= 1))):
        return None
    out = {"currentA": block["currentA"], "inrushPeakA": block["inrushPeakA"], "basis": block["basis"]}
    if "efficiency" in block:
        out["efficiency"] = block["efficiency"]
    return out


MAINS_SWITCH_KEYS = (
    "kind", "maxLoadVac", "continuousA", "continuousAmbientC", "continuousBasis", "surgePeakA", "surgeBasis",
    "turnOn", "snubber",
)
MAINS_SWITCH_OPTIONAL = ("heatsinkAt40C", "lampLedW", "terminals", "terminalPositions")


def mains_switch_block(block) -> dict | None:
    """An SSR's or contactor's mains ratings; mirrors `mainsSwitch` in blockSpecs.ts."""
    if not isinstance(block, dict) or not set(MAINS_SWITCH_KEYS) <= set(block) <= set(MAINS_SWITCH_KEYS + MAINS_SWITCH_OPTIONAL):
        return None
    if (block["kind"] not in ("ssr", "contactor")
            or not all(_positive(block[key]) for key in ("maxLoadVac", "continuousA", "surgePeakA"))
            or not isinstance(block["continuousAmbientC"], (int, float))
            or not isinstance(block["continuousBasis"], str) or not block["continuousBasis"]
            or block["surgeBasis"] not in ("non-repetitive", "maximum-peak")
            or block["turnOn"] not in ("zero-cross", "random")
            or block["snubber"] not in ("integrated", "none", "not-applicable")):
        return None
    out = {key: block[key] for key in MAINS_SWITCH_KEYS}
    rows = block.get("heatsinkAt40C")
    if rows is not None:
        if not (isinstance(rows, list) and rows and all(
                isinstance(row, list) and len(row) == 2 and _positive(row[0]) and (row[1] is None or _positive(row[1]))
                for row in rows)):
            return None
        out["heatsinkAt40C"] = rows
    if block.get("lampLedW") is not None:
        if not _positive(block["lampLedW"]):
            return None
        out["lampLedW"] = block["lampLedW"]
    terminals = block.get("terminals")
    positions = block.get("terminalPositions")
    if terminals is not None:
        if not (isinstance(terminals, list) and terminals and all(isinstance(t, str) and t for t in terminals)):
            return None
        out["terminals"] = terminals
    if positions is not None:
        if not (isinstance(terminals, list) and isinstance(positions, list) and len(positions) == len(terminals)
                and all(isinstance(p, list) and len(p) == 2 and all(isinstance(v, (int, float)) and 0 <= v <= 1 for v in p)
                        for p in positions)):
            return None
        out["terminalPositions"] = positions
    return out


CONTACTOR_KEYS = (
    "poles", "contacts", "coilVoltageV", "coilKind", "coilCurrentMa", "coilOperateMinV", "coilOperateMaxV",
    "coilPowerW", "coilSuppression", "coilTerminals",
)


def contactor_block(block) -> dict | None:
    """A contactor's coil; mirrors `contactor` in blockSpecs.ts."""
    if not isinstance(block, dict) or set(block) != set(CONTACTOR_KEYS):
        return None
    terminals = block["coilTerminals"]
    if (not (isinstance(block["poles"], int) and 1 <= block["poles"] <= 8)
            or not isinstance(block["contacts"], str)
            or not all(_positive(block[key]) for key in ("coilVoltageV", "coilCurrentMa", "coilOperateMinV", "coilOperateMaxV", "coilPowerW"))
            or not block["coilOperateMinV"] <= block["coilVoltageV"] <= block["coilOperateMaxV"]
            or block["coilKind"] not in ("ac", "dc", "ac-dc")
            or block["coilSuppression"] not in ("varistor", "diode", "none")
            or not (isinstance(terminals, list) and len(terminals) == 2 and all(isinstance(t, str) and t for t in terminals))):
        return None
    return {key: block[key] for key in CONTACTOR_KEYS}


def read_part(part_dir: Path) -> dict | None:
    manifest = part_dir / "part.json"
    if not manifest.exists():
        return None
    data = json.loads(manifest.read_text(encoding="utf-8"))

    part_id = data.get("partId") or part_dir.name

    # A manifest declaring a board profile is a board that happens to carry a
    # screen, not a module you attach to one. Importing it here would offer an
    # ESP32 in the Add Hardware display menu as something to plug into a board.
    # It belongs to the board catalogue instead, so this importer says so and
    # leaves it alone rather than silently doing the wrong thing with it.
    if data.get("boardProfileId"):
        print(f"  - {part_id}: declares boardProfileId — belongs in the board "
              f"catalogue, skipped here", file=sys.stderr)
        return None

    dims = data.get("dimensionsMm") or {}
    width, height = dims.get("width"), dims.get("height")
    if not isinstance(width, (int, float)) or not isinstance(height, (int, float)):
        print(f"  ! {part_id}: no usable dimensionsMm — skipped", file=sys.stderr)
        return None

    category = CATEGORY_ALIASES.get(data.get("category"), data.get("category"))
    if category not in CATEGORIES:
        print(f"  ! {part_id}: unknown category {category!r}", file=sys.stderr)

    entry = {
        "partId": part_id,
        "label": data.get("label") or part_id,
        "category": category,
        "dimensionsMm": {"width": float(width), "height": float(height)},
    }
    for key in ("manufacturer", "logicVoltage"):
        if data.get(key):
            entry[key] = data[key]
    if data.get("pinLabelsLeftToRight"):
        entry["pinLabelsLeftToRight"] = data["pinLabelsLeftToRight"]
    if data.get("notes"):
        entry["notes"] = data["notes"]
    # The pixel geometry an LED output needs: form plus count or width/height.
    if data.get("ledLayout"):
        entry["ledLayout"] = data["ledLayout"]
    relay = data.get("relay")
    if relay:
        channels = relay.get("channels")
        load_kind = relay.get("loadKind")
        leakage = relay.get("leakage")
        isolation = relay.get("isolation")
        # No default for the load. A missing field used to be read as a dry
        # contact, which is exactly what a phototriac is not.
        if not (isinstance(channels, int) and 1 <= channels <= 8):
            sys.exit(f"{part_id}: relay block has no channel count from 1 to 8")
        if load_kind not in ("ac", "dc", "ac-dc") or not leakage or not isolation:
            sys.exit(f"{part_id}: relay block needs loadKind (ac, dc or ac-dc), leakage and isolation")
        block = {
            "channels": channels,
            "coilVoltage": relay.get("coilVoltage") or "5 V DC",
            "trigger": relay.get("trigger") or "active-low",
            "contacts": relay.get("contacts") or "SPDT (NO/COM/NC)",
            "contactRating": relay.get("contactRating") or "",
            "optoIsolated": bool(relay.get("optoIsolated")),
            "loadKind": load_kind,
            "leakage": leakage,
            "isolation": isolation,
        }
        if isinstance(relay.get("zeroCross"), bool):
            block["zeroCross"] = relay["zeroCross"]
        minimum = relay.get("minimumLoad")
        if isinstance(minimum, str) and minimum:
            block["minimumLoad"] = minimum
        labels = relay.get("channelInputLabels")
        if labels is not None:
            if not (isinstance(labels, list) and len(labels) == channels
                    and all(isinstance(label, str) and label for label in labels)):
                sys.exit(f"{part_id}: relay channelInputLabels must be one name per channel")
            block["channelInputLabels"] = labels
        entry["relay"] = block
    # A device rated to switch a supply bank's mains feed (an SSR or a
    # contactor), and a contactor's coil. The AC plan checks banks against
    # these, so a malformed block stops the import rather than dropping a
    # rating the plan would then call unknown.
    if data.get("mainsSwitch") is not None:
        block = mains_switch_block(data["mainsSwitch"])
        if block is None:
            sys.exit(f"{part_id}: mainsSwitch block needs kind, maxLoadVac, continuousA, continuousAmbientC, "
                     "continuousBasis, surgePeakA, surgeBasis, turnOn and snubber")
        entry["mainsSwitch"] = block
    if data.get("contactor") is not None:
        block = contactor_block(data["contactor"])
        if block is None:
            sys.exit(f"{part_id}: contactor block needs poles, contacts, the coil's voltage, kind, current, "
                     "operating range, power, suppression and its two terminals")
        entry["contactor"] = block
    # A DC MOSFET switch's electrical identity. Carried through because the
    # app states these limits (load supply, continuous current, the missing
    # flyback diode) wherever the part is wired, and a number retyped in the
    # app is a number that can disagree with the module.
    mosfet = data.get("mosfet")
    if mosfet:
        channels = mosfet.get("channels")
        if isinstance(channels, int) and 1 <= channels <= 8 and mosfet.get("loadSupply"):
            entry["mosfet"] = {
                "channels": channels,
                "device": mosfet.get("device") or "",
                "trigger": mosfet.get("trigger") or "active-high",
                "loadSupply": mosfet["loadSupply"],
                "continuousCurrent": mosfet.get("continuousCurrent") or "",
                "optoIsolated": bool(mosfet.get("optoIsolated")),
                "flybackDiode": bool(mosfet.get("flybackDiode")),
            }
            # What the board prints beside each channel (the Mosfetti's A to
            # D). The app names ports and finds header pads by it, so it is
            # carried only when there is one name per channel.
            labels = mosfet.get("channelLabels")
            if isinstance(labels, list) and len(labels) == channels and all(
                    isinstance(label, str) and label for label in labels):
                entry["mosfet"]["channelLabels"] = labels
            elif labels is not None:
                print(f"  ! {part_id}: mosfet channelLabels needs one name per channel — ignored",
                      file=sys.stderr)
            # What each channel's input terminal prints, when that is not the
            # channel's own name (the YYNMOS-4's channel 1 takes PWM1). The
            # diagram finds the input pads by it.
            inputs = mosfet.get("channelInputLabels")
            if isinstance(inputs, list) and len(inputs) == channels and all(
                    isinstance(label, str) and label for label in inputs):
                entry["mosfet"]["channelInputLabels"] = inputs
            elif inputs is not None:
                print(f"  ! {part_id}: mosfet channelInputLabels needs one name per channel — ignored",
                      file=sys.stderr)
            if mosfet.get("powerTerminalsLeftToRight") or data.get("powerTerminalsLeftToRight"):
                entry["mosfet"]["loadTerminals"] = (mosfet.get("powerTerminalsLeftToRight")
                                                    or data.get("powerTerminalsLeftToRight"))
            # The frequency firmware dims the load at. It belongs to the board,
            # not the app: how fast a module can switch is set by its gate
            # drive, and a module without one is only ever switched on and off.
            pwm_hz = mosfet.get("pwmHz")
            if mosfet.get("pwm") and isinstance(pwm_hz, (int, float)) and pwm_hz > 0:
                entry["mosfet"]["pwmHz"] = pwm_hz
            elif mosfet.get("pwm"):
                print(f"  ! {part_id}: mosfet block says pwm but has no positive pwmHz — dimming not offered",
                      file=sys.stderr)
            # A protected high-side switch (an eFuse). The sketch writes its
            # current limit and the plan sizes against it, so a block that is
            # not whole stops the import rather than shipping a guessed limit.
            protection = mosfet.get("protection")
            if protection is not None:
                problem = mosfet_protection_issue(protection, channels, mosfet.get("pwm"))
                if problem:
                    sys.exit(f"{part_id}: mosfet protection {problem}")
                entry["mosfet"]["protection"] = protection
        else:
            print(f"  ! {part_id}: mosfet block needs a channel count from 1 to 8 and loadSupply — skipped",
                  file=sys.stderr)
    # A USB-C PD trigger's request contract. The plan checks the voltage it
    # asks for against the converter it feeds, so the selectable voltages and
    # the current limit come from the board rather than being retyped.
    trigger = data.get("pdTrigger")
    if trigger:
        voltages = trigger.get("selectableVoltagesV")
        if (isinstance(voltages, list) and voltages and all(isinstance(v, (int, float)) and v > 0 for v in voltages)
                and trigger.get("defaultVoltageV") in voltages
                and isinstance(trigger.get("maxCurrentA"), (int, float)) and trigger["maxCurrentA"] > 0
                and isinstance(trigger.get("maxPowerW"), (int, float)) and trigger["maxPowerW"] > 0):
            entry["pdTrigger"] = {
                "protocols": trigger.get("protocols") or "",
                "selectableVoltagesV": voltages,
                "defaultVoltageV": trigger["defaultVoltageV"],
                "maxCurrentA": trigger["maxCurrentA"],
                "maxPowerW": trigger["maxPowerW"],
                "selection": trigger.get("selection") or "",
            }
        else:
            print(f"  ! {part_id}: pdTrigger block needs selectableVoltagesV, a defaultVoltageV among them, "
                  "maxCurrentA and maxPowerW — skipped", file=sys.stderr)
    # A Darlington driver array's contract. Firmware drives each channel input
    # at the active level, and the Build Diagram has to say what the outputs
    # can switch, so both travel with the exact chip.
    chip = data.get("driverChip")
    if chip:
        pinout = chip.get("pinout")
        if (isinstance(chip.get("channels"), int) and 1 <= chip["channels"] <= 8
                and chip.get("inputActiveLevel") in ("high", "low")
                and isinstance(chip.get("maxOutputVoltageV"), (int, float)) and chip["maxOutputVoltageV"] > 0
                and isinstance(chip.get("maxChannelCurrentMa"), (int, float)) and chip["maxChannelCurrentMa"] > 0
                and isinstance(pinout, list) and all(isinstance(name, str) for name in pinout)):
            entry["driverChip"] = {
                "device": chip.get("device") or "",
                "package": chip.get("package") or "",
                "channels": chip["channels"],
                "outputType": chip.get("outputType") or "",
                "inputActiveLevel": chip["inputActiveLevel"],
                "maxOutputVoltageV": chip["maxOutputVoltageV"],
                "maxChannelCurrentMa": chip["maxChannelCurrentMa"],
                "pinout": pinout,
            }
        else:
            print(f"  ! {part_id}: driverChip block needs channels 1 to 8, inputActiveLevel, "
                  "maxOutputVoltageV, maxChannelCurrentMa and a pinout — skipped", file=sys.stderr)
    # A PWM driver's contract. The firmware derives the prescale from the
    # oscillator and the requested frequency, and the address list bounds the
    # picker, so both come from the board rather than being retyped.
    pwm = data.get("pwmDriver")
    if pwm:
        try:
            addresses = [int(str(a), 16) for a in pwm.get("i2cAddresses") or []]
            default_address = int(str(pwm.get("defaultI2cAddress") or ""), 16)
        except ValueError:
            addresses, default_address = [], None
        numbers_ok = all(isinstance(pwm.get(k), (int, float)) and pwm[k] > 0
                         for k in ("channels", "resolutionBits", "oscillatorMHz", "minPwmHz", "maxPwmHz", "defaultPwmHz"))
        if (addresses and default_address in addresses and numbers_ok
                and pwm["minPwmHz"] <= pwm["defaultPwmHz"] <= pwm["maxPwmHz"]):
            entry["pwmDriver"] = {
                "device": pwm.get("device") or "",
                "interface": pwm.get("interface") or "I2C",
                "channels": pwm["channels"],
                "resolutionBits": pwm["resolutionBits"],
                "i2cAddresses": addresses,
                "defaultI2cAddress": default_address,
                "oscillatorMHz": pwm["oscillatorMHz"],
                "minPwmHz": pwm["minPwmHz"],
                "maxPwmHz": pwm["maxPwmHz"],
                "defaultPwmHz": pwm["defaultPwmHz"],
            }
        else:
            print(f"  ! {part_id}: pwmDriver block needs addresses, a default among them, channels, "
                  "resolutionBits, oscillatorMHz and a frequency range around defaultPwmHz — skipped",
                  file=sys.stderr)
    # A buzzer's drive contract. An active buzzer sounds at its own fixed pitch
    # while its pin sits at the active level; a passive one sounds only while
    # the controller plays a tone, loudest at its resonance. The firmware needs
    # the type and level, and the Build Diagram the pin current to warn about.
    buzzer = data.get("buzzer")
    if buzzer:
        if (buzzer.get("type") in ("active", "passive") and buzzer.get("activeLevel") in ("high", "low")
                and isinstance(buzzer.get("maxCurrentMa"), (int, float)) and buzzer["maxCurrentMa"] > 0):
            entry["buzzer"] = {
                "type": buzzer["type"],
                "activeLevel": buzzer["activeLevel"],
                "resonanceKHz": buzzer.get("resonanceKHz") if isinstance(buzzer.get("resonanceKHz"), (int, float)) else None,
                "soundLevel": buzzer.get("soundLevelDb") or "",
                "maxCurrentMa": buzzer["maxCurrentMa"],
            }
        else:
            print(f"  ! {part_id}: buzzer block needs type, activeLevel and maxCurrentMa — skipped",
                  file=sys.stderr)
    # A four-wire PWM fan's drive and tachometer contract. Firmware needs the
    # PWM frequency and pulses per revolution; the Build Diagram needs the
    # supply and current limits. Keep all of them with the exact fan asset.
    fan = data.get("fan")
    if fan:
        required = ("supplyVoltageV", "maxCurrentA", "maxRpm", "minRpmAt20Percent",
                    "pwmHz", "tachPulsesPerRevolution")
        if all(isinstance(fan.get(key), (int, float)) and fan[key] > 0 for key in required):
            entry["fan"] = {
                "supplyVoltageV": fan["supplyVoltageV"],
                "maxCurrentA": fan["maxCurrentA"],
                "maxRpm": fan["maxRpm"],
                "minRpmAt20Percent": fan["minRpmAt20Percent"],
                "pwmHz": fan["pwmHz"],
                "tachPulsesPerRevolution": fan["tachPulsesPerRevolution"],
                "tachOutput": fan.get("tachOutput") or "",
            }
        else:
            print(f"  ! {part_id}: fan block needs positive supply, current, RPM, PWM and tachometer values — skipped",
                  file=sys.stderr)
    # A current/voltage monitor's measuring contract. The firmware divides the
    # shunt voltage by shuntOhms and the address list bounds the address
    # picker, so both have to come from the board rather than be retyped.
    monitor = data.get("powerMonitor")
    if monitor:
        try:
            addresses = [int(str(a), 16) for a in monitor.get("i2cAddresses") or []]
            default_address = int(str(monitor.get("defaultI2cAddress") or ""), 16)
        except ValueError:
            addresses, default_address = [], None
        shunt = monitor.get("shuntOhms")
        if (addresses and default_address in addresses
                and isinstance(shunt, (int, float)) and shunt > 0
                and isinstance(monitor.get("busVoltageMaxV"), (int, float))
                and isinstance(monitor.get("currentMaxA"), (int, float))):
            entry["powerMonitor"] = {
                "device": monitor.get("device") or "",
                "interface": monitor.get("interface") or "I2C",
                "i2cAddresses": addresses,
                "defaultI2cAddress": default_address,
                "shuntOhms": shunt,
                "busVoltageMaxV": monitor["busVoltageMaxV"],
                "currentMaxA": monitor["currentMaxA"],
                "senseSide": monitor.get("senseSide") or "high-side",
            }
        else:
            print(f"  ! {part_id}: powerMonitor block needs addresses, a default among them, "
                  "shuntOhms, busVoltageMaxV and currentMaxA — skipped", file=sys.stderr)
    # A radar presence sensor's reporting contract. Firmware opens its UART at
    # the module's own baud, and the preview spans its own range, so both come
    # from the board rather than being retyped.
    presence = data.get("presenceSensor")
    if presence:
        if (isinstance(presence.get("baud"), int) and presence["baud"] > 0
                and isinstance(presence.get("gateMeters"), (int, float)) and presence["gateMeters"] > 0
                and isinstance(presence.get("maxRangeMeters"), (int, float)) and presence["maxRangeMeters"] > 0):
            entry["presenceSensor"] = {
                "device": presence.get("device") or "",
                "interface": presence.get("interface") or "UART",
                "baud": presence["baud"],
                "gateMeters": presence["gateMeters"],
                "maxRangeMeters": presence["maxRangeMeters"],
            }
        else:
            print(f"  ! {part_id}: presenceSensor block needs baud, gateMeters and maxRangeMeters — skipped",
                  file=sys.stderr)
    # A digital capacitive-touch module's electrical contract. The generated
    # sketch must know whether touch is HIGH or LOW, and the Build Diagram must
    # choose a safe supply rail, so those facts travel with the exact board.
    touch = data.get("touchSensor")
    if touch:
        active = touch.get("activeLevel")
        supply_min = touch.get("supplyMinV")
        supply_max = touch.get("supplyMaxV")
        response_min = touch.get("responseMinMs")
        response_max = touch.get("responseMaxMs")
        if (active in ("high", "low")
                and isinstance(supply_min, (int, float)) and supply_min > 0
                and isinstance(supply_max, (int, float)) and supply_max >= supply_min
                and isinstance(response_min, (int, float)) and response_min >= 0
                and isinstance(response_max, (int, float)) and response_max >= response_min):
            entry["touchSensor"] = {
                "device": touch.get("device") or "",
                "interface": touch.get("interface") or "digital",
                "activeLevel": active,
                "mode": touch.get("mode") or "momentary",
                "supplyMinV": supply_min,
                "supplyMaxV": supply_max,
                "responseMinMs": response_min,
                "responseMaxMs": response_max,
            }
        else:
            print(f"  ! {part_id}: touchSensor block needs an active level, supply range and response range — skipped",
                  file=sys.stderr)
    # A wired-Ethernet controller module. The firmware brings the network up
    # through this controller over SPI, and its clock ceiling bounds the bus it
    # can share, so carry both through rather than restating them in the app.
    ethernet = data.get("ethernet")
    if ethernet:
        clock = ethernet.get("maxSpiClockMHz")
        if ethernet.get("controller") and isinstance(clock, (int, float)) and clock > 0:
            entry["ethernet"] = {
                "controller": ethernet["controller"],
                "interface": ethernet.get("interface") or "SPI",
                "maxSpiClockMHz": clock,
                "link": ethernet.get("link") or "",
            }
        else:
            print(f"  ! {part_id}: ethernet block needs a controller and maxSpiClockMHz — skipped",
                  file=sys.stderr)
    # A matched long-range pixel-data transmitter/receiver pair. The normal
    # sketch still generates the same one-wire signal; these facts describe
    # only the physical route the Build Diagram must draw around it.
    extender = data.get("pixelDataExtender")
    if extender:
        conductors = extender.get("pairConductors")
        max_distance = extender.get("maxDistanceMeters")
        max_rate = extender.get("maxDataRateMbps")
        supply_min = extender.get("supplyMinV")
        supply_max = extender.get("supplyMaxV")
        if (isinstance(conductors, list) and len(conductors) >= 3
                and all(isinstance(name, str) and name for name in conductors)
                and isinstance(max_distance, (int, float)) and max_distance > 0
                and isinstance(max_rate, (int, float)) and max_rate > 0
                and isinstance(supply_min, (int, float))
                and isinstance(supply_max, (int, float)) and supply_max >= supply_min):
            entry["pixelDataExtender"] = {
                "mode": extender.get("mode") or "one-wire differential",
                "maxDistanceMeters": max_distance,
                "maxDataRateMbps": max_rate,
                "supplyMinV": supply_min,
                "supplyMaxV": supply_max,
                "pairConductors": conductors,
            }
        else:
            print(f"  ! {part_id}: pixelDataExtender block needs conductors, distance, rate and supply range — skipped",
                  file=sys.stderr)
    # A DC-DC converter the power plan draws between a 12/24 V source and a
    # 5 V load. Its role (controller-only or LED rail) and ratings are part
    # facts, read by the electrical plan instead of restated in TypeScript.
    converter = data.get("powerConverter")
    if converter:
        number = lambda key: isinstance(converter.get(key), (int, float))
        role = converter.get("role")
        terminals = converter.get("terminals")
        if (role in ("controller", "led-rail")
                and all(number(key) for key in ("inputMinV", "inputMaxV", "outputSetV", "continuousCurrentMa", "typicalEfficiency"))
                and converter["inputMaxV"] > converter["inputMinV"] > 0
                and converter["continuousCurrentMa"] > 0
                and 0 < converter["typicalEfficiency"] <= 1
                and isinstance(converter.get("isolated"), bool)
                and isinstance(terminals, list) and len(terminals) >= 2
                and all(isinstance(name, str) and name for name in terminals)):
            entry["powerConverter"] = {
                "role": role,
                "topology": converter.get("topology") or "buck",
                "inputMinV": converter["inputMinV"],
                "inputMaxV": converter["inputMaxV"],
                "minHeadroomV": converter.get("minHeadroomV", 0),
                "outputSetV": converter["outputSetV"],
                "continuousCurrentMa": converter["continuousCurrentMa"],
                "peakCurrentMa": converter.get("peakCurrentMa", converter["continuousCurrentMa"]),
                "typicalEfficiency": converter["typicalEfficiency"],
                "isolated": converter["isolated"],
                "adjustable": bool(converter.get("adjustable", False)),
                "outputCurrentLimit": "none",
                "terminals": terminals,
            }
            # Whether the module holds its own output current: "adjustable" is
            # a CC/CV module with a current setting, "fixed" a stated limit at
            # its rating (overload protection, a buck's switch current limit),
            # "none" no output limit at all. A plain boost limits only its
            # switch and cannot stop an output short, so it is "none". Missing
            # reads as "none", the reading that sizes for full white.
            limit = converter.get("outputCurrentLimit")
            if limit in ("adjustable", "fixed", "none"):
                entry["powerConverter"]["outputCurrentLimit"] = limit
            else:
                print(f"  ! {part_id}: powerConverter outputCurrentLimit must be adjustable, fixed or none — read as none",
                      file=sys.stderr)
            # A module good for either job lists both; the bench then chooses
            # per converter, and `role` stays the one a new converter takes.
            roles = converter.get("roles")
            if (isinstance(roles, list) and role in roles and len(set(roles)) == len(roles) > 1
                    and all(name in ("controller", "led-rail") for name in roles)):
                entry["powerConverter"]["roles"] = roles
            elif roles is not None:
                print(f"  ! {part_id}: powerConverter roles must be distinct known roles including its role — dropped",
                      file=sys.stderr)
            terminal_positions = converter.get("terminalPositions")
            if (isinstance(terminal_positions, list)
                    and len(terminal_positions) == len(terminals)
                    and all(isinstance(point, list) and len(point) == 2
                            and all(isinstance(value, (int, float)) and 0 <= value <= 1 for value in point)
                            for point in terminal_positions)):
                entry["powerConverter"]["terminalPositions"] = terminal_positions
            elif terminal_positions is not None:
                print(f"  ! {part_id}: powerConverter terminalPositions must match terminals and contain [0-1, 0-1] points — dropped",
                      file=sys.stderr)
            # Output current against ambient temperature, as (C, percent)
            # points in rising temperature order; absent means no derating.
            curve = converter.get("deratingCurve")
            if (isinstance(curve, list) and len(curve) >= 2
                    and all(isinstance(p, list) and len(p) == 2 and all(isinstance(v, (int, float)) for v in p) for p in curve)
                    and all(0 <= p[1] <= 100 for p in curve)
                    and all(a[0] < b[0] for a, b in zip(curve, curve[1:]))):
                entry["powerConverter"]["deratingCurve"] = curve
            elif curve is not None:
                print(f"  ! {part_id}: powerConverter deratingCurve must be rising (C, 0-100 percent) pairs — dropped", file=sys.stderr)
        else:
            print(f"  ! {part_id}: powerConverter block needs a role, input range, output, current, efficiency, isolation and terminals — skipped",
                  file=sys.stderr)
    # An enclosed mains supply. A Power Supply naming the part reads its
    # output and rating from here instead of figures typed off a label.
    supply = data.get("powerSupply")
    if supply:
        number = lambda key: isinstance(supply.get(key), (int, float)) and not isinstance(supply.get(key), bool)
        terminals = supply.get("terminals")
        ranges = supply.get("inputRangesVac")
        if (all(number(key) for key in ("outputV", "ratedCurrentMa", "outputAdjustMinV", "outputAdjustMaxV"))
                and 3 <= supply["outputV"] <= 48
                and 500 <= supply["ratedCurrentMa"] <= 200000
                and supply["outputAdjustMinV"] <= supply["outputV"] <= supply["outputAdjustMaxV"]
                and isinstance(ranges, list) and 1 <= len(ranges) <= 2
                and all(isinstance(r, list) and len(r) == 2 and all(isinstance(v, (int, float)) for v in r) and 0 < r[0] < r[1]
                        for r in ranges)
                and isinstance(supply.get("inputRangeSwitch"), bool)
                and isinstance(terminals, list) and 3 <= len(terminals) <= 16
                and all(isinstance(name, str) and name for name in terminals)):
            entry["powerSupply"] = {
                "outputV": supply["outputV"],
                "ratedCurrentMa": supply["ratedCurrentMa"],
                "outputAdjustMinV": supply["outputAdjustMinV"],
                "outputAdjustMaxV": supply["outputAdjustMaxV"],
                "inputRangesVac": ranges,
                "inputRangeSwitch": supply["inputRangeSwitch"],
                "terminals": terminals,
            }
            positions = supply.get("terminalPositions")
            if (isinstance(positions, list) and len(positions) == len(terminals)
                    and all(isinstance(point, list) and len(point) == 2
                            and all(isinstance(value, (int, float)) and 0 <= value <= 1 for value in point)
                            for point in positions)):
                entry["powerSupply"]["terminalPositions"] = positions
            elif positions is not None:
                print(f"  ! {part_id}: powerSupply terminalPositions must match terminals and contain [0-1, 0-1] points — dropped",
                      file=sys.stderr)
            ac_input = supply.get("acInput")
            if ac_input is not None:
                block = ac_input_block(ac_input)
                if block:
                    entry["powerSupply"]["acInput"] = block
                else:
                    print(f"  ! {part_id}: powerSupply acInput needs [VAC, A] currentA and inrushPeakA pairs and a typical or maximum basis — dropped",
                          file=sys.stderr)
        else:
            print(f"  ! {part_id}: powerSupply block needs output, rating, adjust range, mains ranges, the range switch and terminals — skipped",
                  file=sys.stderr)
    cell = data.get("batteryCell")
    if cell:
        required_numbers = (
            "nominalV", "chargeV", "dischargeCutoffV", "capacityMah",
            "maxContinuousDischargeMa", "maxChargeMa", "internalResistanceMohm",
        )
        charge_temp = cell.get("chargeTempC")
        discharge_temp = cell.get("dischargeTempC")
        if not (
            cell.get("chemistry") in ("li-ion", "lifepo4")
            and isinstance(cell.get("formFactor"), str) and cell["formFactor"]
            and all(isinstance(cell.get(key), (int, float)) and cell[key] > 0 for key in required_numbers)
            and cell.get("internalResistanceBasis") in ("ac-1khz", "dc")
            and isinstance(charge_temp, list) and len(charge_temp) == 2
            and isinstance(discharge_temp, list) and len(discharge_temp) == 2
            and all(isinstance(value, (int, float)) for value in charge_temp + discharge_temp)
            and charge_temp[0] < charge_temp[1] and discharge_temp[0] < discharge_temp[1]
        ):
            sys.exit(f"{part_id}: invalid batteryCell block")
        entry["batteryCell"] = {key: cell[key] for key in (
            "chemistry", "formFactor", *required_numbers, "internalResistanceBasis",
            "chargeTempC", "dischargeTempC",
        )}
    module = data.get("batteryModule")
    if module:
        chemistries = module.get("chemistries")
        if not (
            isinstance(module.get("series"), int) and module["series"] > 0
            and isinstance(chemistries, list) and chemistries
            and all(value in ("li-ion", "lifepo4") for value in chemistries)
            and any(module.get(key) for key in ("protection", "balance", "charger", "output"))
        ):
            sys.exit(f"{part_id}: invalid batteryModule header")
        block = {"series": module["series"], "chemistries": chemistries}
        protection = module.get("protection")
        if protection:
            terminals = protection.get("powerTerminals")
            numbers = ("continuousDischargeMa", "continuousChargeMa", "overchargeV", "overDischargeV")
            if not (
                all(isinstance(protection.get(key), (int, float)) and protection[key] > 0 for key in numbers)
                and protection.get("port") in ("common", "separate")
                and protection.get("switchedLine") in ("negative", "positive")
                and isinstance(protection.get("temperatureSensor"), bool)
                and isinstance(terminals, list) and len(terminals) >= 2
                and all(isinstance(value, str) and value for value in terminals)
            ):
                sys.exit(f"{part_id}: invalid batteryModule.protection block")
            block["protection"] = {key: protection[key] for key in (
                *numbers, "port", "switchedLine", "temperatureSensor", "powerTerminals",
            )}
        balance = module.get("balance")
        if balance:
            terminals = balance.get("balanceTerminals")
            if not (
                balance.get("type") in ("active", "passive")
                and isinstance(balance.get("balanceMa"), (int, float)) and balance["balanceMa"] > 0
                and isinstance(terminals, list) and len(terminals) >= 2
                and all(isinstance(value, str) and value for value in terminals)
            ):
                sys.exit(f"{part_id}: invalid batteryModule.balance block")
            block["balance"] = {"type": balance["type"], "balanceMa": balance["balanceMa"], "balanceTerminals": terminals}
            if isinstance(balance.get("standbyMa"), (int, float)) and balance["standbyMa"] >= 0:
                block["balance"]["standbyMa"] = balance["standbyMa"]
            if balance.get("connectionOrder") is not None:
                order = balance["connectionOrder"]
                if not (isinstance(order, list) and all(isinstance(value, str) and value for value in order)):
                    sys.exit(f"{part_id}: invalid batteryModule.balance connectionOrder")
                block["balance"]["connectionOrder"] = order
        charger = module.get("charger")
        if charger:
            terminals = charger.get("batteryTerminals")
            if not (
                isinstance(charger.get("device"), str) and charger["device"]
                and all(isinstance(charger.get(key), (int, float)) and charger[key] > 0
                        for key in ("chargeVPerCell", "maxChargeMa", "inputMaxW"))
                and isinstance(charger.get("inputProtocols"), str) and charger["inputProtocols"]
                and isinstance(charger.get("bidirectional"), bool)
                and isinstance(terminals, list) and len(terminals) == 2
                and all(isinstance(value, str) and value for value in terminals)
            ):
                sys.exit(f"{part_id}: invalid batteryModule.charger block")
            block["charger"] = {key: charger[key] for key in (
                "device", "chargeVPerCell", "maxChargeMa", "inputMaxW",
                "inputProtocols", "bidirectional", "batteryTerminals",
            )}
        output = module.get("output")
        if output:
            terminals = output.get("terminals")
            if not (
                output.get("topology") in ("boost", "buck")
                and all(isinstance(output.get(key), (int, float)) and output[key] > 0
                        for key in ("outputV", "continuousMa", "typicalEfficiency"))
                and output["typicalEfficiency"] <= 1
                and isinstance(terminals, list) and len(terminals) >= 2
                and all(isinstance(value, str) and value for value in terminals)
                and isinstance(output.get("usbOutput"), bool)
            ):
                sys.exit(f"{part_id}: invalid batteryModule.output block")
            block["output"] = {key: output[key] for key in (
                "topology", "outputV", "continuousMa", "typicalEfficiency",
                "terminals", "usbOutput",
            )}
        entry["batteryModule"] = block
    # A calibrated digital ambient-light sensor. Its address straps and
    # measurement range are part facts used by the picker, validation and
    # generated Wire transaction, so carry them through from the asset.
    light_sensor = data.get("lightSensor")
    if light_sensor:
        try:
            addresses = [int(str(a), 16) for a in light_sensor.get("i2cAddresses") or []]
            default_address = int(str(light_sensor.get("defaultI2cAddress") or ""), 16)
        except ValueError:
            addresses, default_address = [], None
        max_lux = light_sensor.get("maxLux")
        if (addresses and default_address in addresses
                and isinstance(max_lux, (int, float)) and max_lux > 0):
            entry["lightSensor"] = {
                "device": light_sensor.get("device") or "",
                "interface": light_sensor.get("interface") or "I2C",
                "i2cAddresses": addresses,
                "defaultI2cAddress": default_address,
                "maxLux": max_lux,
            }
        else:
            print(f"  ! {part_id}: lightSensor block needs addresses, a default among them and maxLux — skipped",
                  file=sys.stderr)
    # A temperature / humidity / pressure sensor. These limits define both the
    # preview controls and the facts exported with the physical build, so they
    # travel from the exact breakout rather than being copied into the app.
    environment = data.get("environmentSensor")
    if environment:
        try:
            addresses = [int(str(a), 16) for a in environment.get("i2cAddresses") or []]
            default_address = int(str(environment.get("defaultI2cAddress") or ""), 16)
        except ValueError:
            addresses, default_address = [], None
        # A chip measures temperature and one or both of humidity and pressure. A
        # range it does not measure is left out whole (a BMP280 has no humidity, an
        # AHT20 no pressure); the app checks the ranges against the chip
        # (`environmentSensorBlockIssue`).
        range_pairs = (
            ("temperatureMinC", "temperatureMaxC"), ("humidityMinPercent", "humidityMaxPercent"),
            ("pressureMinHpa", "pressureMaxHpa"),
        )

        def range_ok(low: str, high: str, required: bool) -> bool:
            if low not in environment and high not in environment:
                return not required
            return (isinstance(environment.get(low), (int, float)) and isinstance(environment.get(high), (int, float))
                    and environment[high] > environment[low])

        present = [key for pair in range_pairs for key in pair if key in environment]
        # A chip on a data pin of its own (a DHT22) states no addresses; the app
        # checks that against the chip too.
        off_bus = "i2cAddresses" not in environment and "defaultI2cAddress" not in environment
        if ((off_bus or (addresses and default_address in addresses))
                and all(range_ok(low, high, low == "temperatureMinC") for low, high in range_pairs)
                and ("humidityMinPercent" in environment or "pressureMinHpa" in environment)):
            entry["environmentSensor"] = {
                "device": environment.get("device") or "",
                "interface": environment.get("interface") or ("GPIO" if off_bus else "I2C"),
                **({} if off_bus else {"i2cAddresses": addresses, "defaultI2cAddress": default_address}),
                **{key: environment[key] for key in present},
            }
        else:
            print(f"  ! {part_id}: environmentSensor block needs addresses, a default among them and valid measurement ranges — skipped",
                  file=sys.stderr)
    # A six-axis accelerometer and gyroscope. The address list and the full-scale
    # ranges travel from the part: the ranges set the firmware's count scaling and
    # the preview sliders' limits, so they cannot be typed twice.
    motion = data.get("motionVectorSensor")
    if motion:
        try:
            addresses = [int(str(a), 16) for a in motion.get("i2cAddresses") or []]
            default_address = int(str(motion.get("defaultI2cAddress") or ""), 16)
        except ValueError:
            addresses, default_address = [], None
        if (addresses and default_address in addresses
                and motion.get("accelRangeG") in (2, 4, 8, 16)
                # A chip with no gyroscope leaves its range out; the app's manifest
                # validator checks that against the chip (`motionVectorBlockIssue`).
                and ("gyroRangeDps" not in motion or motion.get("gyroRangeDps") in (250, 500, 1000, 2000))):
            entry["motionVectorSensor"] = {
                "device": motion.get("device") or "",
                "interface": motion.get("interface") or "I2C",
                "i2cAddresses": addresses,
                "defaultI2cAddress": default_address,
                "accelRangeG": motion["accelRangeG"],
                **({"gyroRangeDps": motion["gyroRangeDps"]} if "gyroRangeDps" in motion else {}),
            }
        else:
            print(f"  ! {part_id}: motionVectorSensor block needs addresses, a default among them, a valid accel range and, if it has one, a valid gyro range — skipped",
                  file=sys.stderr)
    # A capacitive-touch controller. The address list, electrode count and the
    # chip's factory-sensible thresholds travel from the part so the firmware
    # and the node's property limits do not type them twice.
    touch = data.get("touchPad")
    if touch:
        try:
            addresses = [int(str(a), 16) for a in touch.get("i2cAddresses") or []]
            default_address = int(str(touch.get("defaultI2cAddress") or ""), 16)
        except ValueError:
            addresses, default_address = [], None
        electrodes = touch.get("electrodes")
        thresholds = [touch.get("touchThreshold"), touch.get("releaseThreshold")]
        if (addresses and default_address in addresses
                and isinstance(electrodes, int) and 1 <= electrodes <= 12
                and all(isinstance(t, int) and 1 <= t <= 255 for t in thresholds)):
            entry["touchPad"] = {
                "device": touch.get("device") or "",
                "interface": touch.get("interface") or "I2C",
                "electrodes": electrodes,
                "i2cAddresses": addresses,
                "defaultI2cAddress": default_address,
                "touchThreshold": touch["touchThreshold"],
                "releaseThreshold": touch["releaseThreshold"],
            }
        else:
            print(f"  ! {part_id}: touchPad block needs addresses, a default among them, 1 to 12 electrodes and thresholds from 1 to 255 — skipped",
                  file=sys.stderr)
    # A two-axis analog joystick with a push switch. The pot value and switch
    # sense travel from the part so the firmware's active level is not typed twice.
    joystick = data.get("joystick")
    if joystick:
        if (isinstance(joystick.get("axisPotOhms"), (int, float)) and joystick["axisPotOhms"] > 0
                and joystick.get("switchActive") in ("low", "high")):
            entry["joystick"] = {
                "device": joystick.get("device") or "",
                "interface": joystick.get("interface") or "",
                "axisPotOhms": joystick["axisPotOhms"],
                "switchActive": joystick["switchActive"],
            }
        else:
            print(f"  ! {part_id}: joystick block needs a positive axisPotOhms and switchActive low or high — skipped",
                  file=sys.stderr)
    # A quadrature encoder. Pulses and detents travel from the part because they
    # decide how many transitions one click makes, which the firmware has to
    # count the same way for every encoder.
    encoder = data.get("encoder")
    if encoder:
        pulses, detents = encoder.get("pulsesPerRevolution"), encoder.get("detents")
        if (isinstance(pulses, int) and pulses > 0 and isinstance(detents, int) and detents > 0
                and (4 * pulses) % detents == 0
                and encoder.get("switchActive") in ("low", "high")
                and isinstance(encoder.get("onboardPullUps"), bool)):
            entry["encoder"] = {
                "device": encoder.get("device") or "",
                "pulsesPerRevolution": pulses,
                "detents": detents,
                "switchActive": encoder["switchActive"],
                "onboardPullUps": encoder["onboardPullUps"],
            }
        else:
            print(f"  ! {part_id}: encoder block needs positive pulses and detents (a whole number of transitions per detent), switchActive low or high, and onboardPullUps — skipped",
                  file=sys.stderr)
    # A pulse-ranging distance sensor. The measuring window and the echo level
    # travel from the part so the preview limits and the Build Diagram's echo
    # divider agree with the data sheet rather than with numbers typed into the app.
    distance = data.get("distanceSensor")
    if distance:
        range_ok = (isinstance(distance.get("minMm"), (int, float)) and isinstance(distance.get("maxMm"), (int, float))
                    and distance["minMm"] >= 0 and distance["maxMm"] > distance["minMm"])
        if distance.get("interface") == "I2C":
            # A time-of-flight sensor on the I2C bus: no trigger pulse or echo, but
            # an address list the picker and the bus-collision check read.
            try:
                addresses = [int(str(a), 16) for a in distance.get("i2cAddresses") or []]
                default_address = int(str(distance.get("defaultI2cAddress") or ""), 16)
            except ValueError:
                addresses, default_address = [], None
            if range_ok and addresses and default_address in addresses:
                entry["distanceSensor"] = {
                    "device": distance.get("device") or "",
                    "interface": "I2C",
                    "minMm": distance["minMm"],
                    "maxMm": distance["maxMm"],
                    "i2cAddresses": addresses,
                    "defaultI2cAddress": default_address,
                }
            else:
                print(f"  ! {part_id}: I2C distanceSensor block needs a valid range and an address list "
                      "with a default among them — skipped", file=sys.stderr)
        elif (range_ok
                and isinstance(distance.get("triggerPulseUs"), (int, float)) and distance["triggerPulseUs"] > 0
                and isinstance(distance.get("echoVolts"), (int, float)) and distance["echoVolts"] > 0):
            entry["distanceSensor"] = {
                "device": distance.get("device") or "",
                "interface": distance.get("interface") or "Trig/Echo pulse",
                "minMm": distance["minMm"],
                "maxMm": distance["maxMm"],
                "triggerPulseUs": distance["triggerPulseUs"],
                "echoVolts": distance["echoVolts"],
            }
        else:
            print(f"  ! {part_id}: distanceSensor block needs a valid range, trigger pulse and echo level — skipped",
                  file=sys.stderr)
    # A 1-Wire temperature probe. The range and the pull-up value travel from
    # the part so the preview limits and the Build Diagram's resistor agree
    # with the datasheet rather than with a number typed into the app.
    temperature = data.get("temperatureSensor")
    if temperature:
        if (isinstance(temperature.get("temperatureMinC"), (int, float))
                and isinstance(temperature.get("temperatureMaxC"), (int, float))
                and temperature["temperatureMaxC"] > temperature["temperatureMinC"]
                and isinstance(temperature.get("pullUpOhms"), (int, float))
                and temperature["pullUpOhms"] > 0):
            entry["temperatureSensor"] = {
                "device": temperature.get("device") or "",
                "interface": temperature.get("interface") or "1-Wire",
                "temperatureMinC": temperature["temperatureMinC"],
                "temperatureMaxC": temperature["temperatureMaxC"],
                "pullUpOhms": temperature["pullUpOhms"],
            }
        else:
            print(f"  ! {part_id}: temperatureSensor block needs a valid range and pull-up — skipped",
                  file=sys.stderr)
    # The two generic one-pin sensor kinds. A part of either is data only: the
    # node's behaviour is fixed in the app, and these blocks are everything that
    # differs. Validated with the same rules the app applies when it reads them
    # (digitalSensorSpecIssue / analogSensorSpecIssue), so a bad block is named
    # here instead of being skipped silently at run time.
    digital_sensor = data.get("digitalSensor")
    if digital_sensor is not None:
        block = digital_sensor_block(part_id, digital_sensor)
        if block:
            entry["digitalSensor"] = block
    analog_sensor = data.get("analogSensor")
    if analog_sensor is not None:
        block = analog_sensor_block(part_id, analog_sensor)
        if block:
            entry["analogSensor"] = block
    # An auxiliary display's driver contract. Carried through for the same
    # reason dimensionsMm is: a resolution typed into the app is a resolution
    # that can disagree with the panel, and every fixed layout is computed
    # from it.
    display = data.get("display")
    if display:
        resolution = display.get("resolutionPx")
        if (isinstance(resolution, list) and len(resolution) == 2
                and all(isinstance(n, int) and n > 0 for n in resolution)
                and display.get("controller") and display.get("interface")):
            entry["display"] = {
                "controller": display["controller"],
                "resolutionPx": [resolution[0], resolution[1]],
                "interface": display["interface"],
                "touchController": display.get("touchController") or None,
                # A panel can have a touch surface and no touch controller: a
                # bare resistive sheet is two layers wired to lines the LCD
                # already owns, with nothing to name as a digitiser. Without
                # this the app reads "no controller" as "no touch".
                "touchSurface": display.get("touchSurface") or None,
            }
            # Where the lit pixels sit on the render: the panel's active area,
            # or one window per digit package. Projected from the model by
            # Scripts/measure_display_screens.py, never typed in. A rectangle
            # outside the render is a measurement against another camera, so
            # the whole list is dropped rather than drawn in the wrong place.
            screens = display.get("screensPx")
            if screens is not None:
                render_meta = data.get("render") or {}
                width, height = render_meta.get("widthPx"), render_meta.get("heightPx")
                if (isinstance(screens, list) and screens
                        and isinstance(width, (int, float)) and isinstance(height, (int, float))
                        and all(isinstance(r, list) and len(r) == 4
                                and all(isinstance(n, (int, float)) for n in r)
                                and r[0] >= 0 and r[1] >= 0 and r[2] > 0 and r[3] > 0
                                and r[0] + r[2] <= width and r[1] + r[3] <= height
                                for r in screens)):
                    entry["display"]["screensPx"] = [[float(n) for n in r] for r in screens]
                else:
                    print(f"  ! {part_id}: display.screensPx is not inside the render — skipped",
                          file=sys.stderr)
        else:
            print(f"  ! {part_id}: display block is incomplete — skipped",
                  file=sys.stderr)

    render = convert_render(part_id, part_dir, data.get("render") or {})
    if render:
        # Part renders are imported at their own size, so the LEDs keep the
        # pixels they were measured in.
        indicators = import_indicators(
            data.get("indicators"), render["widthPx"], render["heightPx"], 1.0, part_id,
        )
        if indicators:
            render["indicators"] = indicators
        entry["render"] = render
    return entry


def build_library(root: Path, out_dir: Path, library_ids: set[str]) -> int:
    """Write each library part's manifest and render to `out_dir` for signing."""
    global OUT_RENDERS
    if not library_ids:
        sys.exit(f"no overlays in {LIBRARY_OVERLAYS_DIR.relative_to(REPO)}")
    missing = sorted(part for part in library_ids if not (root / part / "part.json").exists())
    if missing:
        sys.exit(f"--library: no part.json for {', '.join(missing)} under {root}")
    out_dir.mkdir(parents=True, exist_ok=True)
    OUT_RENDERS = out_dir
    try:
        categories = load_categories()
        category_ids = {c["id"] for c in categories}
        vocabulary = load_vocabulary()
        for part_id in sorted(library_ids):
            entry = read_part(root / part_id)
            if not entry:
                sys.exit(f"--library: {part_id} could not be read")
            if entry["partId"] != part_id:
                sys.exit(f"--library: folder {part_id} holds part {entry['partId']}")
            manifest = merge_overlay(entry, load_overlay(part_id), category_ids, vocabulary)
            if manifest.get("verification") not in ("reviewed", "bench"):
                sys.exit(f"--library: {part_id} is {manifest.get('verification')!r}; "
                         "only reviewed or bench parts are published")
            if not (out_dir / f"{part_id}.webp").exists():
                sys.exit(f"--library: {part_id} has no render")
            (out_dir / f"{part_id}.json").write_text(
                json.dumps(manifest, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
            print(f"  + {part_id}  revision {manifest['revision']}  {manifest['verification']}")
    except OverlayError as error:
        sys.exit(f"import-part-assets: {error}")
    (out_dir / "categories.json").write_text(
        json.dumps(categories, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"\nWrote {len(library_ids)} library part(s) and categories.json to {out_dir}")
    return 0


def main() -> int:
    global CHECK_ONLY, ONLY_PARTS
    args = sys.argv[1:]
    library_out: Path | None = None
    if "--library" in args:
        index = args.index("--library")
        if index + 1 >= len(args):
            sys.exit("--library needs an output folder")
        library_out = Path(args[index + 1]).resolve()
        del args[index:index + 2]
        if "--check" in args or "--only" in args:
            sys.exit("--library builds every library part; it takes neither --check nor --only")
        if library_out == REPO or REPO in library_out.parents:
            if (REPO / "tmp") not in (library_out, *library_out.parents):
                sys.exit("--library writes outside the repository, or under the gitignored tmp/")
    if "--check" in args:
        CHECK_ONLY = True
        args.remove("--check")
    if "--only" in args:
        index = args.index("--only")
        if index + 1 >= len(args):
            sys.exit("--only needs a part id, or several separated by commas")
        ONLY_PARTS = {part for part in args[index + 1].split(",") if part}
        del args[index:index + 2]
    if len(args) < 1:
        sys.exit(f"usage: {Path(sys.argv[0]).name} [--check] [--only <part-id>[,...]] "
                 f"[--library <out-dir>] <asset-root>")
    root = Path(args[0])
    if not root.is_dir():
        sys.exit(f"not a directory: {root}")
    if ONLY_PARTS is not None:
        # A misspelt id would otherwise import nothing and look like success.
        missing = sorted(part for part in ONLY_PARTS if not (root / part / "part.json").exists())
        if missing:
            sys.exit(f"--only: no part.json for {', '.join(missing)} under {root}")

    library_ids = library_part_ids()
    both = sorted(library_ids & overlay_part_ids())
    if both:
        sys.exit(f"import-part-assets: bundled and library overlays both exist for {', '.join(both)}")
    if library_out is not None:
        return build_library(root, library_out, library_ids)

    entries = []
    for part_dir in sorted(p for p in root.iterdir() if p.is_dir()):
        if part_dir.name in library_ids:
            print(f"  - {part_dir.name}: online library part, not bundled")
            continue
        entry = read_part(part_dir)
        if entry:
            entries.append(entry)
            print(f"  + {entry['partId']}  {entry['dimensionsMm']['width']}x"
                  f"{entry['dimensionsMm']['height']} mm")

    if not entries:
        sys.exit("no parts found")

    # Merge each part's overlay (copy, categories, sources, verification...) over
    # its measured facts. A part with no overlay, an overlay naming a part that
    # has no part.json, or an overlay that breaks a rule stops the import.
    try:
        categories = load_categories()
        category_ids = {c["id"] for c in categories}
        vocabulary = load_vocabulary()
        orphans = sorted(overlay_part_ids() - {e["partId"] for e in entries})
        if orphans:
            raise OverlayError(f"overlay with no part.json: {', '.join(orphans)}")
        entries = [merge_overlay(e, load_overlay(e["partId"]), category_ids, vocabulary) for e in entries]
    except OverlayError as error:
        sys.exit(f"import-part-assets: {error}")

    if CHECK_ONLY:
        if UPDATED_RENDERS:
            print(f"\n{len(UPDATED_RENDERS)} render(s) differ from their source PNG:")
            for part_id in UPDATED_RENDERS:
                print(f"  ~ {part_id}")
            return 1
        print("\nEvery render matches its source PNG.")
        return 0

    body = ",\n".join(
        f"  {json.dumps(e['partId'])}: " + json.dumps(e, indent=2, ensure_ascii=False)
        .replace("\n", "\n  ")
        for e in entries
    )
    OUT_TS.parent.mkdir(parents=True, exist_ok=True)
    OUT_TS.write_text(
        "// GENERATED FILE — do not edit by hand.\n"
        "// Produced by scripts/assets/import-part-assets.py from the Blender part assets\n"
        "// (measured facts, each part's part.json) merged with the per-part overlays in\n"
        "// src/build/parts/overlays/ (categories, sources, verification, copy).\n"
        "//\n"
        "// Every dimension here is verified against a datasheet or fabrication\n"
        "// print in the asset's own part.json. Do not replace one with a figure\n"
        "// measured off a photograph or remembered — the hardware view draws parts\n"
        "// at true relative scale, so these numbers are load-bearing.\n\n"
        "import type { PartManifest } from '../parts/manifest/partManifest'\n\n"
        "export const PART_CATALOGUE_DATA: Record<string, PartManifest> = {\n"
        f"{body},\n"
        "}\n",
        encoding="utf-8",
    )
    category_body = ",\n".join(
        "  " + json.dumps(c, ensure_ascii=False) for c in categories
    )
    OUT_CATEGORIES_TS.write_text(
        "// GENERATED FILE — do not edit by hand.\n"
        "// Produced by scripts/assets/import-part-assets.py from\n"
        "// src/build/parts/overlays/categories.json.\n"
        "//\n"
        "// The shelf category tree the bundled parts are placed in: the same shape\n"
        "// the signed parts index carries. Ids are permanent; a split keeps the old\n"
        "// id as an alias. Categories only affect browsing.\n\n"
        "import type { PartCategoryDefinition } from '../parts/manifest/partManifest'\n\n"
        "export const PART_CATEGORIES_DATA: readonly PartCategoryDefinition[] = [\n"
        f"{category_body},\n"
        "]\n",
        encoding="utf-8",
    )
    print(f"\nWrote {len(entries)} parts to {OUT_TS.relative_to(REPO)}")
    print(f"Renders in {OUT_RENDERS.relative_to(REPO)}")
    if UPDATED_RENDERS:
        # Each of these is a changed source PNG, never re-encoding noise.
        print(f"\nUpdated {len(UPDATED_RENDERS)} render(s) from changed source PNGs:")
        for part_id in UPDATED_RENDERS:
            print(f"  ~ {part_id}")
    else:
        print("No render changed.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
