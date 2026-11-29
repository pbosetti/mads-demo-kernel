#!/bin/bash
# Builds web/img/mads-demo.json + parts: the Debian root with MADS for the
# demo. Needs Node 24 (npx unkernel), network access, and the two plugins
# built for aarch64 (see plugins/README.md).
#   image/build-image.sh <signals.plugin> <lowpass.plugin>
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
root=$(dirname "$here")
work=${WORK:-$root/build/image}
UNKERNEL=${UNKERNEL:-unkernel@0.2.0-261128-df6d726}
MADS_VERSION=${MADS_VERSION:-v3.0.0}

mkdir -p "$work"
cp "$1" "$work/signals.plugin"
cp "$2" "$work/lowpass.plugin"
cp "$here/guest-build.sh" "$work/"
deb="$work/mads-gui.deb"
[ -f "$deb" ] || curl -fL -o "$deb" \
  "https://github.com/pbosetti/MADS/releases/download/$MADS_VERSION/Mads-$MADS_VERSION-Linux-aarch64.deb"
rm -f "$work/mads-demo.erofs" "$work/data.img"

# 4 CPUs: mkfs.erofs compresses with one worker per CPU
npx -y "$UNKERNEL" --distro debian --data "$work/data.img" --mem 3072 --cpus 4 \
  --mount "$work:/mnt/w" --timeout 3600 --input-delay 4 \
  --input $'bash /mnt/w/guest-build.sh; sudo poweroff\n'

[ -s "$work/mads-demo.erofs" ] || { echo "no image; see $work/guest-build.log" >&2; exit 1; }
rm -f "$root"/web/img/mads-demo.erofs.* "$root/web/img/mads-demo.json"
node "$root/split-image.mjs" "$work/mads-demo.erofs" "$root/web/img" 45
