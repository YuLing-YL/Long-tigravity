#!/usr/bin/env bash
set -euo pipefail

REPO_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PLUGIN_SRC="$REPO_DIR/long-tigravity"
PLUGIN_DEST_DIR="$HOME/.gemini/config/plugins"
PLUGIN_LINK="$PLUGIN_DEST_DIR/long-tigravity"

echo "=== Long-tigravity Installer ==="

if [[ "$(uname -s)" != "Darwin" ]]; then
  echo "Error: Long-tigravity floating desktop pet currently requires macOS (Cocoa + WebKit)." >&2
  exit 1
fi

for cmd in node npm swiftc; do
  if ! command -v "$cmd" >/dev/null 2>&1; then
    echo "Error: '$cmd' is required. Install Node.js 20+ and Xcode Command Line Tools first." >&2
    exit 1
  fi
done

echo "[1/4] Installing npm dependencies..."
cd "$REPO_DIR"
npm install --no-audit --no-fund

echo "[2/4] Building Long-tigravity plugin bundle & native macOS HUD..."
npm run build

echo "[3/4] Running unit & smoke tests..."
npm test

echo "[4/4] Linking plugin into Antigravity ($PLUGIN_LINK)..."
mkdir -p "$PLUGIN_DEST_DIR"
if [[ -L "$HOME/.gemini/config/plugins/quota-monitor" ]]; then
  echo "Removing legacy 'quota-monitor' symlink..."
  rm -f "$HOME/.gemini/config/plugins/quota-monitor"
fi
rm -rf "$PLUGIN_LINK"
ln -s "$PLUGIN_SRC" "$PLUGIN_LINK"

if command -v agy >/dev/null 2>&1; then
  echo "Validating plugin schema with 'agy plugin validate --strict'..."
  agy plugin validate --strict "$PLUGIN_LINK"
fi

echo ""
echo "Installed Long-tigravity successfully!"
echo "Next steps inside Antigravity:"
echo "  1. Run '/quota-hud' to launch the floating desktop pet HUD."
echo "  2. Run '/check-quota' to open the side panel with usage trend & ETA."
echo "  3. Right-click (or Control-click) the pet anytime for size, pin, pause, and alert settings."
