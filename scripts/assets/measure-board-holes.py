"""Record the see-through holes of every shipped board render.

    python scripts/assets/measure-board-holes.py          # rewrite the data
    python scripts/assets/measure-board-holes.py --check  # exit 1 if stale

Reads public/boards/*.webp exactly as the app ships them and writes
src/build/generated/boardRenderHoles.ts: for each render, its SHA-256 and the
centre and radius (webp pixels) of every enclosed transparent region, that
is every hole the background shows through. boardRenderGates.test.ts checks
the Build Diagram's pad anchors against these holes and the hashes against
the files, so a render changed without re-running this script fails the
tests rather than passing on stale data.
"""
from __future__ import annotations

import hashlib
import json
import math
import sys
from collections import deque
from pathlib import Path

from PIL import Image, ImageDraw

REPO = Path(__file__).resolve().parents[2]
RENDERS = REPO / "public" / "boards"
OUT_TS = REPO / "src" / "build" / "generated" / "boardRenderHoles.ts"
ALPHA_SEE_THROUGH = 40   # alpha below this shows the background
MIN_HOLE_PX = 12         # smaller enclosed specks are anti-aliasing, not holes


def holes(path: Path) -> list[list[float]]:
    img = Image.open(path).convert("RGBA")
    w, h = img.size
    # Pad with a transparent border, then fill the outside from one corner:
    # what stays transparent afterwards is enclosed by the board.
    mask = Image.new("L", (w + 2, h + 2), 255)
    mask.paste(img.getchannel("A").point(lambda a: 255 if a < ALPHA_SEE_THROUGH else 0), (1, 1))
    ImageDraw.floodfill(mask, (0, 0), 0)
    data = mask.load()
    seen = set()
    found = []
    for y in range(1, h + 1):
        for x in range(1, w + 1):
            if data[x, y] != 255 or (x, y) in seen:
                continue
            queue = deque([(x, y)])
            seen.add((x, y))
            n = sx = sy = 0
            while queue:
                px, py = queue.popleft()
                n += 1
                sx += px
                sy += py
                for nx, ny in ((px + 1, py), (px - 1, py), (px, py + 1), (px, py - 1)):
                    if data[nx, ny] == 255 and (nx, ny) not in seen:
                        seen.add((nx, ny))
                        queue.append((nx, ny))
            if n >= MIN_HOLE_PX:
                found.append([round(sx / n - 1, 2), round(sy / n - 1, 2), round(math.sqrt(n / math.pi), 2)])
    return found


def build() -> str:
    rows = []
    for path in sorted(RENDERS.glob("*.webp")):
        digest = hashlib.sha256(path.read_bytes()).hexdigest()
        rows.append(f"  {json.dumps(path.stem)}: {{ sha256: {json.dumps(digest)}, holes: {json.dumps(holes(path))} }},")
    return (
        "// GENERATED FILE — do not edit by hand.\n"
        "// Produced by scripts/assets/measure-board-holes.py from public/boards/*.webp.\n"
        "// Each hole is [x, y, radius] in the shipped webp's pixels.\n"
        "\n"
        "export const BOARD_RENDER_HOLES: Record<string, { sha256: string; holes: Array<[number, number, number]> }> = {\n"
        + "\n".join(rows) + "\n}\n"
    )


def main() -> int:
    text = build()
    if "--check" in sys.argv:
        current = OUT_TS.read_text(encoding="utf-8") if OUT_TS.is_file() else ""
        if current.replace("\r\n", "\n") != text:  # Git may check it out with CRLF
            print(f"{OUT_TS.relative_to(REPO)} is stale: run scripts/assets/measure-board-holes.py")
            return 1
        print("board render holes are current")
        return 0
    OUT_TS.write_text(text, encoding="utf-8", newline="\n")
    print(f"wrote {OUT_TS.relative_to(REPO)}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
