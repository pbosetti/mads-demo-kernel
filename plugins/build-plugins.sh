#!/bin/bash
# Cross-compiles the two demo plugins for the guest (Linux aarch64, ARMv8.0-A)
# on an x86-64 Linux host. Needs cmake >= 3.28, ninja, git and
# g++-aarch64-linux-gnu (Debian/Ubuntu: apt install g++-aarch64-linux-gnu).
# Output: build/plugins/{signals,lowpass}/*.plugin
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
root=$(dirname "$here")
out=${OUT:-$root/build/plugins}
SIGNALS_REV=${SIGNALS_REV:-2546af1f2274366353719e5682eed7190a0167b8}
mkdir -p "$out"

if [ ! -d "$out/signals_plugin" ]; then
  git clone -q https://github.com/MADS-NET/signals_plugin "$out/signals_plugin"
fi
git -C "$out/signals_plugin" checkout -q "$SIGNALS_REV"

for p in "$out/signals_plugin:signals" "$here/lowpass:lowpass"; do
  src=${p%%:*}; name=${p##*:}
  cmake -S "$src" -B "$out/$name" -G Ninja -DCMAKE_BUILD_TYPE=Release \
    -DCMAKE_TOOLCHAIN_FILE="$here/aarch64.cmake"
  cmake --build "$out/$name"
  file "$out/$name/$name.plugin"
done
