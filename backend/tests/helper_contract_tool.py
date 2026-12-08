"""A stand-in build tool for `test_helper_contract.py`.

The contract test runs the real helper end to end, `_run_phase` and its
process handling included, so the build tools have to be real processes: this
script plays arduino-cli and fbuild. The test rewrites a launch of
`stub-arduino-cli ...` or `stub-fbuild ...` into

    python helper_contract_tool.py <script.json> <tool> <args...>

`script.json` maps each tool to a list of rules, tried in order. The first rule
whose `when` words all appear in the arguments decides what the tool does:

    {"when": ["compile"], "out": "text to print", "rc": 0,
     "sleep": 0, "artifact": {"name": "x.ino.hex", "text": "..."}}

`artifact` is written into the directory after `--output-dir`, as
arduino-cli's export does. `sleep` holds the process open after printing, for a
build that is cancelled while it runs.
"""
from __future__ import annotations

import json
import sys
import time
from pathlib import Path


def main(argv: list[str]) -> int:
    script_path, tool, *args = argv
    rules = json.loads(Path(script_path).read_text(encoding="utf-8")).get(tool, [])
    rule = next((rule for rule in rules if all(word in args for word in rule["when"])), None)
    if rule is None:
        sys.stdout.write(f"stub {tool}: no rule for {args}\n")
        return 97
    out = rule.get("out", "")
    if out:
        # Bytes, so Windows never translates the newlines or the encoding.
        sys.stdout.buffer.write(out.encode("utf-8"))
        sys.stdout.buffer.flush()
    artifact = rule.get("artifact")
    if artifact and "--output-dir" in args:
        directory = Path(args[args.index("--output-dir") + 1])
        directory.mkdir(parents=True, exist_ok=True)
        (directory / artifact["name"]).write_bytes(artifact["text"].encode("utf-8"))
    if rule.get("sleep"):
        time.sleep(float(rule["sleep"]))
    return int(rule.get("rc", 0))


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
