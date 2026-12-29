#!/usr/bin/env bash
set -euo pipefail

if [ "$#" -ne 1 ]; then
  echo "usage: $0 <image>" >&2
  exit 64
fi

image="$1"
address="https://localhost:8443"
certificates="$(mktemp -d)"
container=""
remove_leftovers() {
  if [ -n "$container" ]; then
    docker rm --force "$container" >/dev/null
  fi
  rm -rf "$certificates"
}
trap remove_leftovers EXIT

openssl req -x509 -newkey rsa:2048 -nodes -days 1 -subj "/CN=localhost" -addext "subjectAltName=DNS:localhost" \
  -keyout "$certificates/nginx.key" -out "$certificates/nginx.crt" 2>/dev/null

container="$(docker run --detach --publish 127.0.0.1:8443:443 \
  --volume "$certificates/nginx.crt:/etc/nginx/nginx.crt:ro" \
  --volume "$certificates/nginx.key:/etc/nginx/nginx.key:ro" \
  "$image")"

request() {
  curl --fail --silent --show-error --cacert "$certificates/nginx.crt" "$@"
}

page="$(request --retry 10 --retry-all-errors --retry-delay 1 "$address/")"
grep --quiet "Archiver Viewer" <<<"$page"
script="$(grep --only-matching --extended-regexp 'assets/index-[^"]+\.js' <<<"$page")"
request --output /dev/null "$address/$script"

headers_of() {
  curl --silent --show-error --cacert "$certificates/nginx.crt" --head "$address$1"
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
