#!/bin/bash

EXT_NAME="gemini-hud"
TARGET_DIR="$HOME/.gemini/extensions/$EXT_NAME"

echo "Installing $EXT_NAME to $TARGET_DIR ..."

[ -d dist ] || { echo "Error: dist/ not found. Run: pnpm run build"; exit 1; }

mkdir -p "$TARGET_DIR/dist" "$TARGET_DIR/hooks"
cp -R dist/* "$TARGET_DIR/dist/"
cp -R hooks/* "$TARGET_DIR/hooks/"
cp gemini-extension.json "$TARGET_DIR/"

echo "Done. Restart Gemini CLI to activate the HUD."
echo "Log: /tmp/gemini-hud.log"
