#!/usr/bin/env bash
# Build the zip and publish it as a GitHub release. The version comes from manifest.json.
#   ./release.sh          build the zip and create the release
#   ./release.sh --build  build the zip only
set -euo pipefail
cd "$(dirname "$0")"

version=$(python3 -c 'import json; print(json.load(open("manifest.json"))["version"])')
zip_file="dist/pointandread-$version.zip"

mkdir -p dist
rm -f "$zip_file"
zip -qr "$zip_file" manifest.json background.js page.js popup.html popup.js popup.css voices.js icons
echo "Built $zip_file"
[[ ${1:-} == --build ]] && exit 0

if [[ -n $(git status --porcelain) ]]; then echo "Commit your changes first." >&2; exit 1; fi
git fetch -q origin
if [[ $(git rev-parse HEAD) != $(git rev-parse '@{u}') ]]; then echo "Push (or pull) first." >&2; exit 1; fi

gh release create "v$version" "$zip_file" --target "$(git rev-parse HEAD)" --title "v$version" --generate-notes
