#!/usr/bin/env bash
set -euo pipefail

if [ "$#" -ne 2 ]; then
  echo "usage: $0 <version> <directory>" >&2
  exit 64
fi

name="archiver-viewer-$1-evidence"
target="$2"
staging="$(mktemp -d)"
trap 'rm -rf "$staging"' EXIT

mkdir -p "$staging/$name/screenshots" "$target"
cp -r evidence/v1.5.2 evidence/current "$staging/$name/screenshots/"
cp -r playwright-report "$staging/$name/browser-reports"
cp -r coverage "$staging/$name/coverage"
rm -f "$staging/$name/coverage/results.json" "$staging/$name/coverage/coverage-summary.json"
node scripts/test-summary.mjs coverage/results.json coverage/coverage-summary.json > "$staging/$name/summary.md"

for view in plain-link compressed-link-with-options search; do
  cp "evidence/v1.5.2/$view.png" "$target/$view-v1.5.2.png"
  cp "evidence/current/$view.png" "$target/$view-preview.png"
done
cp "$staging/$name/summary.md" "$target/summary.md"

archive="$(realpath "$target")/$name.zip"
(cd "$staging" && zip -qr "$archive" "$name")
