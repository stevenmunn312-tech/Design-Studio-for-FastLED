"""Process-creation flags shared by every helper subprocess.

The packaged Windows desktop app is a windowed (GUI) process with no console.
Each console tool it starts — arduino-cli, fbuild, esptool, taskkill,
PowerShell — would otherwise open a console window of its own for as long as
it runs. ``CREATE_NO_WINDOW`` gives the child a console without a window, and
the child's own children inherit that console, so compiler fan-out stays
hidden too. Outside Windows the flag is 0, which ``subprocess`` accepts.
"""
from __future__ import annotations

import subprocess
import sys

NO_CONSOLE_WINDOW: int = getattr(subprocess, "CREATE_NO_WINDOW", 0)


def new_process_group() -> dict[str, bool]:
    """``Popen`` arguments that make a build tool the leader of its own process
    group outside Windows, so Cancel can signal the tool and every compiler it
    started (``os.killpg``), not the front-end alone. Windows needs nothing:
    ``taskkill /T`` already stops the whole tree."""
    return {} if sys.platform == "win32" else {"start_new_session": True}
