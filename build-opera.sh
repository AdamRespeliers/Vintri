#!/bin/sh
# Génère opera-gx/, à charger dans opera://extensions (mode développeur).
set -e
cd "$(dirname "$0")"
mkdir -p opera-gx
cp theme.js logic.js content.js style.css opera-gx/
jq '.manifest_version = 3 | del(.browser_specific_settings)' manifest.json > opera-gx/manifest.json
