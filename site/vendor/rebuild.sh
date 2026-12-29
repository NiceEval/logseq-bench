#!/bin/sh
# Rebuild the pinned layout module only. The standalone site needs no npm runtime.
set -eu
cd "$(dirname "$0")"
out=$PWD
base=/tmp/agent-runs/logseq-bench/site
mkdir -p "$base"
tmp=$(mktemp -d "$base/vendor.XXXXXX")
trap 'rm -rf "$tmp"' EXIT
cp logseq-layout.cljs "$tmp/"
cd "$tmp"
npm install --prefix "$tmp" --prefer-offline --no-audit --no-fund --ignore-scripts --save-exact squint-cljs@0.16.220 esbuild@0.28.2 \
  d3-force@3.0.0 d3-dispatch@3.0.1 d3-quadtree@3.0.1 d3-timer@3.0.1
node_modules/.bin/squint compile logseq-layout.cljs
node_modules/.bin/esbuild logseq-layout.mjs --bundle --minify --global-name=LogseqLayout \
  --banner:js='/*! Adapted Logseq graph logic. Source, notices and licenses are included with this build. */' \
  --outfile="$out/logseq-layout.js"
printf '%s\n' 'export { LogseqLayout };' >> "$out/logseq-layout.js"
for lib in d3-force d3-dispatch d3-quadtree d3-timer squint-cljs; do
  if [ "$lib" != d3-force ]; then printf '\n'; fi
  printf '%s\n\n' "$lib"
  cat "node_modules/$lib/LICENSE"
done > "$out/NOTICES.txt"
