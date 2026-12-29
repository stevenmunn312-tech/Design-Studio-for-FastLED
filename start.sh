#!/usr/bin/env bash
# Design Studio for FastLED launcher (macOS / Linux).
#
# Sets everything up on first run — app dependencies, the Python upload
# helper, a production build — then serves the app and opens your browser.
# Run it again any time; completed steps are skipped.
#
# macOS users: double-click "Start Design Studio for FastLED.command" instead (it runs
# this script). Linux users: ./start.sh
set -u

cd "$(dirname "$0")" || exit 1

say() { printf '\n== %s\n' "$1"; }

fail() {
  printf '\n!! %s\n' "$1"
  # When double-clicked, keep the terminal window around to read the message.
  if [ -t 0 ]; then read -r -p 'Press Enter to close... '; fi
  exit 1
}

# ---- Node.js -------------------------------------------------------------
command -v node >/dev/null 2>&1 \
  || fail 'Node.js is not installed. Download the LTS installer from https://nodejs.org, install it, then run this again.'

# Same range as package.json "engines". Vitest 4 allows ^20 || ^22 || >=24;
# jsdom 29 needs ^20.19 || ^22.13 || >=24. Anything else dies on first test.
NODE_VER=$(node -p 'const p=process.versions.node.split("."); `${p[0]} ${p[1]}`' 2>/dev/null || echo '0 0')
NODE_MAJOR=${NODE_VER%% *}
NODE_MINOR=${NODE_VER##* }
if [ "$NODE_MAJOR" -ge 24 ] \
  || { [ "$NODE_MAJOR" -eq 22 ] && [ "$NODE_MINOR" -ge 13 ]; } \
  || { [ "$NODE_MAJOR" -eq 20 ] && [ "$NODE_MINOR" -ge 19 ]; }; then
  :
else
  fail "Node.js 20.19+, 22.13+, or 24+ is required (you have $(node --version)). Node 21 and 23 are not supported. Update at https://nodejs.org, then run this again."
fi

# ---- App dependencies (first run, and after an update changes them) -------
# The stamp is the lockfile the last install used; a pulled update that
# changes package-lock.json no longer starts on the old packages.
install_reason=""
if [ ! -d node_modules ]; then
  install_reason='First run: installing'
elif ! cmp -s package-lock.json node_modules/.fls-installed-lock; then
  install_reason="The app's dependencies changed: updating"
fi
if [ -n "$install_reason" ]; then
  say "$install_reason app dependencies — this can take a few minutes..."
  npm ci || npm install || fail 'Dependency install failed — check the log above (is your internet connection up?).'
  cp package-lock.json node_modules/.fls-installed-lock
fi

# ---- Python upload helper (optional: only needed to flash a board) --------
PY=""
for c in python3 python; do
  command -v "$c" >/dev/null 2>&1 && { PY="$c"; break; }
done

VENV=backend/.venv
if [ -n "$PY" ]; then
  # A venv that failed part way (no python3-venv package) has python but no
  # pip, so it is cleared and made again.
  if [ ! -x "$VENV/bin/python" ] || [ ! -x "$VENV/bin/pip" ]; then
    say 'Setting up the upload helper (Python)...'
    CLEAR=''
    [ -x "$VENV/bin/python" ] && CLEAR='--clear'
    "$PY" -m venv $CLEAR "$VENV" \
      || { echo 'Could not create a Python environment — the designer still works; uploading to a board stays disabled.'; VENV=""; }
  fi
  if [ -n "$VENV" ]; then
    STAMP="$VENV/installed-requirements.txt"
    # The stamp holds both files, so a change to either pin reinstalls.
    if ! cat backend/requirements.txt backend/constraints.txt | cmp -s - "$STAMP" 2>/dev/null; then
      say 'Installing upload helper dependencies...'
      if "$VENV/bin/pip" install -q -r backend/requirements.txt -c backend/constraints.txt; then
        cat backend/requirements.txt backend/constraints.txt > "$STAMP"
      else
        echo 'Helper install failed — the designer still works; uploading to a board stays disabled.'
      fi
    fi
    # The preview server auto-spawns the helper with plain `python3`
    # (vite-plugin-upload-helper.ts); putting the venv first on PATH points
    # that spawn at the interpreter that has uvicorn installed.
    export PATH="$PWD/$VENV/bin:$PATH"
  fi
else
  echo 'Python 3 not found — the designer will run, but uploading to a board needs Python 3 (https://python.org).'
fi

# ---- Build (first run, or when the checkout has changed) -------------------
WANT=$(git rev-parse HEAD 2>/dev/null || echo no-git)
HAVE=$(cat dist/.build-stamp 2>/dev/null || echo none)
if [ ! -f dist/index.html ] || { [ "$WANT" != no-git ] && [ "$WANT" != "$HAVE" ]; }; then
  say 'Building Design Studio for FastLED...'
  npm run build || fail 'Build failed — check the log above.'
  printf '%s\n' "$WANT" > dist/.build-stamp
fi

# ---- Run -------------------------------------------------------------------
say 'Starting Design Studio for FastLED — your browser will open in a moment.'
echo '   Keep this window open while you use the app; press Ctrl+C here to quit.'
npm run preview -- --open
