#!/bin/bash
# Builds web/img/mads-demo.json + parts: the Debian root with MADS for the
# demo. Needs Node 24 (npx unkernel), network access, g++-aarch64-linux-gnu,
# and the two plugins built for aarch64 (plugins/build-plugins.sh).
#   image/build-image.sh <signals.plugin> <lowpass.plugin>
# UNKERNEL_CMD overrides how the unkernel CLI is started.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
root=$(dirname "$here")
work=${WORK:-$root/build/image}
UNKERNEL_CMD=${UNKERNEL_CMD:-npx -y unkernel@0.2.0-261128-df6d726}
MADS_VERSION=${MADS_VERSION:-v3.1.1}

mkdir -p "$work"
cp "$1" "$work/signals.plugin"
cp "$2" "$work/lowpass.plugin"
cp "$here/guest-build.sh" "$work/"
aarch64-linux-gnu-gcc -O1 -march=armv8-a -shared -fPIC -Wl,-soname,libLLVM.so.19.1 \
  -Wl,--version-script="$here/llvm-stub/llvm-stub.map" \
  -o "$work/libLLVM.so.19.1" "$here/llvm-stub/llvm-stub.c"
# cached under its versioned name, so a version change downloads the new one
deb="$work/Mads-$MADS_VERSION-Linux-aarch64.deb"
[ -f "$deb" ] || curl -fL -o "$deb" \
  "https://github.com/pbosetti/MADS/releases/download/$MADS_VERSION/Mads-$MADS_VERSION-Linux-aarch64.deb"
cp "$deb" "$work/mads-gui.deb"
rm -f "$work/mads-demo.erofs" "$work/data.img"

# 4 CPUs: mkfs.erofs compresses with one worker per CPU
$UNKERNEL_CMD --distro debian --data "$work/data.img" --mem 3072 --cpus 4 \
  --mount "$work:/mnt/w" --timeout 3600 --input-delay 4 \
  --input $'bash /mnt/w/guest-build.sh; sudo poweroff\n'

[ -s "$work/mads-demo.erofs" ] || { echo "no image; see $work/guest-build.log" >&2; exit 1; }
rm -f "$root"/web/img/mads-demo.erofs.* "$root/web/img/mads-demo.json"
node "$root/split-image.mjs" "$work/mads-demo.erofs" "$root/web/img" 45
