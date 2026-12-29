#!/usr/bin/env bash
set -euo pipefail

if [ "$#" -ne 1 ]; then
  echo "usage: $0 <image>" >&2
  exit 64
fi

image="$1"
address="http://localhost:8080"
container="$(docker run --detach --publish 127.0.0.1:8080:8080 \
  --read-only --tmpfs /tmp --cap-drop ALL --security-opt no-new-privileges "$image")"
trap 'docker rm --force "$container" >/dev/null' EXIT

page="$(curl --fail --silent --show-error --retry 10 --retry-all-errors --retry-delay 1 "$address/")"
grep --quiet "Archiver Viewer" <<<"$page"
if [ "$(docker exec "$container" id -u)" = 0 ]; then
  echo "$image runs as root" >&2
  exit 1
fi
script="$(grep --only-matching --extended-regexp 'assets/index-[^"]+\.js' <<<"$page")"
curl --fail --silent --show-error --output /dev/null "$address/$script"

headers_of() {
  curl --silent --show-error --head "$address$1"
}

for path in / "/$script" /assets/missing.js /custom/missing.json; do
  headers="$(headers_of "$path")"
  if ! grep --quiet --ignore-case "^X-Content-Type-Options: nosniff" <<<"$headers"; then
    echo "$path has no X-Content-Type-Options header" >&2
    exit 1
  fi
  if grep --quiet --ignore-case "^Server: nginx/" <<<"$headers"; then
    echo "$path shows the version of nginx" >&2
    exit 1
  fi
done
grep --quiet --ignore-case "^Cache-Control: no-cache" <<<"$(headers_of /)"
grep --quiet --ignore-case "^Cache-Control: .*immutable" <<<"$(headers_of "/$script")"
echo "$image serves the viewer"
