#!/bin/bash
# Copies the example dashboard scripts of siglua (the signal-processing
# library built into mads-dashboard, global `sig`) into web/demo/siglua/,
# with an index.json the page reads. The page puts them in
# /home/user/siglua-examples in the guest and adds that folder to the
# dashboard's script folders.
#   tools/fetch-siglua-examples.sh [git-ref=main]
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
dest=$(dirname "$here")/web/demo/siglua
ref=${1:-main}
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
git clone -q --depth 1 --branch "$ref" https://github.com/pbosetti/siglua "$tmp/siglua"
rm -rf "$dest"
mkdir -p "$dest"
cp "$tmp"/siglua/examples/*.lua "$dest/"
cp "$tmp/siglua/LICENSE" "$dest/LICENSE"
rev=$(git -C "$tmp/siglua" rev-parse HEAD)
( cd "$dest" && ls *.lua ) | node -e '
  const files = require("fs").readFileSync(0, "utf8").split("\n").filter(Boolean);
  console.log(JSON.stringify({ source: "https://github.com/pbosetti/siglua/tree/" + process.argv[1] + "/examples", files }, null, 2));
' "$rev" > "$dest/index.json"
echo "$(ls "$dest"/*.lua | wc -l) examples from siglua $rev"
