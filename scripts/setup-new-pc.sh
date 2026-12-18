#!/usr/bin/env bash
# One-command setup for a new PC.
# Clones both repos, installs deps, and does a dry-run publish.
# Run: bash scripts/setup-new-pc.sh

set -euo pipefail

BASE_DIR="${BASE_DIR:-$HOME/Documents}"

echo "==> Cloning repos to $BASE_DIR"
mkdir -p "$BASE_DIR"

if [[ ! -d "$BASE_DIR/mediaDB" ]]; then
  git clone https://github.com/ratuuul/mediaDB.git "$BASE_DIR/mediaDB"
  echo "  ✓ mediaDB cloned"
else
  echo "  mediaDB already exists, pulling..."
  git -C "$BASE_DIR/mediaDB" pull
fi

if [[ ! -d "$BASE_DIR/web" ]]; then
  git clone https://github.com/ratuuul/ratulwatches.git "$BASE_DIR/web"
  echo "  ✓ ratulwatches cloned"
else
  echo "  ratulwatches already exists, pulling..."
  git -C "$BASE_DIR/web" pull
fi

echo ""
echo "==> Installing deps & dry-run publish"
cd "$BASE_DIR/web"
SKIP_PUSH=1 SKIP_PUBLISH=1 bash scripts/publish.sh

echo ""
echo "✓ New PC setup complete!"
echo ""
echo "Next time you edit notes in Obsidian (opens $BASE_DIR/mediaDB):"
echo "  1. git -C $BASE_DIR/mediaDB add -A && git -C $BASE_DIR/mediaDB commit -m 'notes' && git -C $BASE_DIR/mediaDB push"
echo "  2. cd $BASE_DIR/web && bash scripts/publish.sh"
echo ""
echo "Or just run: bash scripts/publish.sh  (auto-detects ../mediaDB)"