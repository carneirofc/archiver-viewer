#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/.."

version="${1:-1.5.2}"
version="${version#v}"
candidate="${2:-build}"
functional_filters=("${@:3}")
release="evidence/releases/${version}"

export E2E_VISUAL_BASELINE="evidence/visual-baseline/${version}"
playwright=node_modules/.bin/playwright

if [ ! -f "${candidate}/index.html" ]; then
  echo "${candidate}/index.html not found, build the application first" >&2
  exit 66
fi
if [ ! -d "$release" ]; then
  scripts/fetch-release.sh "$version" "$release"
fi

failures=0
run() {
  echo "== $1"
  shift
  env "$@" || failures=$((failures + 1))
}

run "functional suite on ${version}" \
  E2E_SITE_DIR="$release" E2E_BUILD_NAME="v${version}" "$playwright" test --project=functional "${functional_filters[@]}"
run "functional suite on ${candidate}" \
  E2E_SITE_DIR="$candidate" E2E_BUILD_NAME=current "$playwright" test --project=functional "${functional_filters[@]}"

rm -rf "evidence/v${version}/compatibility" evidence/current/compatibility
run "recorded behaviour of ${version}" \
  E2E_SITE_DIR="$release" E2E_BUILD_NAME="v${version}" "$playwright" test --project=compatibility
run "recorded behaviour of ${candidate}" \
  E2E_SITE_DIR="$candidate" E2E_BUILD_NAME=current "$playwright" test --project=compatibility
run "behaviour of ${candidate} compared with ${version}" \
  pnpm run --silent e2e:compare-behaviour \
  "evidence/v${version}/compatibility" evidence/current/compatibility e2e/agreed-differences.json

rm -rf "$E2E_VISUAL_BASELINE"
run "visual baseline from ${version}" \
  E2E_SITE_DIR="$release" E2E_BUILD_NAME="v${version}-visual" "$playwright" test --project=visual --update-snapshots
run "visual stability of ${version}" \
  E2E_SITE_DIR="$release" E2E_BUILD_NAME="v${version}-visual" "$playwright" test --project=visual
run "visual comparison of ${candidate} with ${version}" \
  E2E_SITE_DIR="$candidate" E2E_BUILD_NAME=current-visual "$playwright" test --project=visual

if [ "$failures" -gt 0 ]; then
  echo "${failures} run(s) failed" >&2
  exit 1
fi
echo "${candidate} behaves and looks like ${version}"
