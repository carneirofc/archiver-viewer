#!/usr/bin/env bash
set -euo pipefail

if [ "$#" -ne 1 ]; then
  echo "usage: $0 <image>" >&2
  exit 64
fi

image="$1"
address="http://localhost:8080"
container="$(docker run --detach --publish 127.0.0.1:8080:8080 "$image")"
trap 'docker rm --force "$container" >/dev/null' EXIT

page="$(curl --fail --silent --show-error --retry 10 --retry-all-errors --retry-delay 1 "$address/")"
grep --quiet "Archiver Viewer" <<<"$page"
script="$(grep --only-matching --extended-regexp 'assets/index-[^"]+\.js' <<<"$page")"
curl --fail --silent --show-error --output /dev/null "$address/$script"
echo "$image serves the viewer"
