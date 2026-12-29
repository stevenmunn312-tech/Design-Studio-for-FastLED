"""start.sh must repair the helper environment a failed `python3 -m venv` leaves.

Without Debian's python3-venv package the venv keeps bin/python and has no pip,
and the script used to treat that as a finished environment on every later run.
"""
import shutil
import subprocess
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]


def _bash() -> str | None:
    if sys.platform != "win32":
        return shutil.which("bash")
    # Git's bash: the `bash` in System32 is WSL, which cannot see these paths.
    git = shutil.which("git")
    # git.exe sits one or two folders below Git's own (cmd/ or mingw64/bin/).
    for folder in Path(git).parents if git else ():
        if (folder / "usr" / "bin" / "bash.exe").is_file():
            return str(folder / "bin" / "bash.exe")
    return None


def _stub(path: Path, body: str):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(f"#!/usr/bin/env bash\n{body}\n", encoding="utf-8", newline="\n")
    path.chmod(0o755)


@pytest.mark.skipif(_bash() is None, reason="needs bash")
def test_a_venv_left_without_pip_is_made_again(tmp_path):
    shutil.copy(ROOT / "start.sh", tmp_path / "start.sh")
    (tmp_path / "backend").mkdir()
    (tmp_path / "backend" / "requirements.txt").write_text("uvicorn\n", encoding="utf-8")
    (tmp_path / "backend" / "constraints.txt").write_text("", encoding="utf-8")
    (tmp_path / "package-lock.json").write_text("{}", encoding="utf-8")
    (tmp_path / "node_modules").mkdir()
    (tmp_path / "node_modules" / ".fls-installed-lock").write_text("{}", encoding="utf-8")
    (tmp_path / "dist").mkdir()
    (tmp_path / "dist" / "index.html").write_text("", encoding="utf-8")

    stubs = tmp_path / "stubs"
    _stub(stubs / "node", 'case "$1" in -p) echo "24 0";; *) echo v24.0.0;; esac')
    _stub(stubs / "npm", "exit 0")
    _stub(stubs / "git", "exit 1")
    # `python3 -m venv [--clear] DIR` with ensurepip available this time.
    _stub(stubs / "python3", "\n".join([
        'echo "$*" >> venv-calls.txt',
        'dir="${@: -1}"',
        'mkdir -p "$dir/bin"',
        'printf "#!/usr/bin/env bash\\nexit 0\\n" > "$dir/bin/python"',
        'printf "#!/usr/bin/env bash\\nexit 0\\n" > "$dir/bin/pip"',
        'chmod +x "$dir/bin/python" "$dir/bin/pip"',
    ]))
    # What the failed first run left behind.
    _stub(tmp_path / "backend" / ".venv" / "bin" / "python", "exit 0")

    result = subprocess.run(
        [_bash(), "-c", 'PATH="$PWD/stubs:$PATH" ./start.sh'],
        cwd=tmp_path, capture_output=True, text=True, encoding="utf-8", errors="replace",
        stdin=subprocess.DEVNULL, timeout=60,
    )

    assert result.returncode == 0, result.stdout + result.stderr
    assert (tmp_path / "venv-calls.txt").read_text().split() == ["-m", "venv", "--clear", "backend/.venv"]
    assert "Helper install failed" not in result.stdout
    assert (tmp_path / "backend" / ".venv" / "installed-requirements.txt").is_file()
