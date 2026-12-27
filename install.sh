#!/usr/bin/env bash
# Install or upgrade PointAndRead: download the latest release into one fixed folder.
# Needs wget and unzip. Other folder: POINTANDREAD_DIR=/some/path ./install.sh
set -euo pipefail

repo=elyoni/PointAndRead
dir=${POINTANDREAD_DIR:-$HOME/.local/share/pointandread}

version_of() { sed -n 's/.*"version": *"\([^"]*\)".*/\1/p' "$1/manifest.json"; }

# Never overwrite a folder that holds something else.
old=
if [[ -f $dir/manifest.json ]] && grep -q '"name": *"PointAndRead"' "$dir/manifest.json"; then
    old=$(version_of "$dir")
elif [[ -e $dir && -n $(ls -A "$dir") ]]; then
    echo "$dir is not empty and is not PointAndRead. Stop." >&2
    exit 1
fi

latest=$(wget -qO- "https://api.github.com/repos/$repo/releases/latest" | sed -n 's/.*"tag_name": *"\([^"]*\)".*/\1/p')
[[ -n $latest ]] || { echo "Cannot find the latest release of $repo." >&2; exit 1; }
if [[ v$old == "$latest" ]]; then
    echo "PointAndRead $old is already the latest version ($dir)."
    exit 0
fi

tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
wget -qO "$tmp/pointandread.zip" "https://github.com/$repo/releases/download/$latest/pointandread-${latest#v}.zip"
unzip -q "$tmp/pointandread.zip" -d "$tmp/new"
[[ -f $tmp/new/manifest.json ]] || { echo "Bad zip: no manifest.json" >&2; exit 1; }

# The folder keeps its path, so the browser keeps the extension, its keys and its settings.
mkdir -p "$dir"
find "$dir" -mindepth 1 -delete
cp -r "$tmp/new/." "$dir/"

if [[ -z $old ]]; then
    echo "Installed $(version_of "$dir") in $dir"
    echo "Once: open edge://extensions, turn on Developer mode, Load unpacked, pick that folder."
else
    echo "Upgraded $old -> $(version_of "$dir")"
    echo "Now press Reload on PointAndRead in edge://extensions."
fi
