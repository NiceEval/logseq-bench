# Logseq Bench graph viewer

Run `pnpm run site:build` in the repository root, then open `site/dist/index.html` locally.
The file contains the public initial fixture, task prompts, artwork, scripts, and styles.
It does not read a personal graph or fetch a database. Filtering, following references,
and zooming are local. It displays the initial state, without any model submissions.

## Sources and modifications

* The graph module is adapted from the Logseq contributors' graph engine at
  https://github.com/logseq/logseq/blob/afc15c674e3b2f52ccd53c3014f44159f0d35a16/src/main/frontend/extensions/graph/pixi/logic.cljs
  under GNU AGPL v3. The adapted source, license and reproducible build instructions
  are in vendor/logseq-layout.cljs, vendor/AGPL-3.0.txt and vendor/rebuild.sh.
  Run `sh site/vendor/rebuild.sh` to regenerate the committed browser bundle.
  The regular site build uses this bundle and needs no ClojureScript toolchain.
* We compile the upstream ClojureScript label selection, simulation-node, force
  settings, tick counts, and physics with Squint and d3-force 3.0.0. This version
  accepts plain page arrays. The all-pages view applies upstream cluster forces
  to page categories at build time. All cross-category links are drawn after placement. The
  graph starts around the current page and can display the entire input. The SVG
  renderer, public fixture reader, search and page inspector belong to this site.
  The editor, Pixi renderer, tag grids and Logseq app runtime are not bundled.
* The layout module includes the D3 and Squint runtimes. Their notices are in
  vendor/NOTICES.txt. All accompanying notices and graph module source are also
  available from the offline viewer footer.
* Original style rules from https://logseq.com/index.571e61c0.css and the image
  https://logseq.com/logo-with-border.a30e7bd0.png are retained in vendor/.
  Logseq Bench is an independent project.
