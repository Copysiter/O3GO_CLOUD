#!/bin/sh
# Build vtouch as a static musl binary.  Run from a host with Docker:
#   sh cloudphones/vtouch/build.sh x86_64
set -eu
host_arch="${1:-$(uname -m)}"
case "$host_arch" in
  x86_64|amd64) tag=x86_64 ;;
  aarch64|arm64) tag=aarch64 ;;
  *) echo "unsupported architecture: $host_arch" >&2; exit 1 ;;
esac
here="$(CDPATH= cd -- "$(dirname "$0")" && pwd)"
docker run --rm -v "$here:/src" -w /src "alpine:latest" sh -c "
  apk add --no-cache gcc musl-dev linux-headers >/dev/null
  gcc -static -O2 -Wall -o vtouch-$tag vtouch.c
"
ls -lh "$here/vtouch-$tag"
sha256sum "$here/vtouch-$tag" 2>/dev/null || shasum -a 256 "$here/vtouch-$tag"
