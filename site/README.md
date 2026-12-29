# Logseq Bench results and graph viewer

Run `pnpm run site:build` in the repository root, then open `site/dist/index.html` locally.
The build reads local NiceEval results through its inspection CLI and embeds a
public summary alongside prompts and the initial graph. No browser requests or
personal graph access are required. Running `pnpm run site` refreshes results
on page reload. Rebuild the offline file after running new evaluations.

## Reading the results

Use the existing NiceEval run and attempt records. There is no separate results
database. Keep versions, Skill A/B and native LUI in distinct views. Compare
the same model and reasoning effort on the same fixture. An attempt earns
one point when every assertion passes. For each configuration, rank the most
recent run with one graded attempt per task, with equal weights and ties sharing
rank. Select a direction for a single-task view of the same complete runs.
Missing, interrupted and partial runs remain available for inspection. They
never contribute a zero or join two points across a gap. Never publish raw
transcripts, shell output, credentials or arbitrary diagnostic text.
The public summary includes run IDs for local follow-up with
`pnpm run ne show run:<id>`. Installation checks and scripted controls are
excluded. The graph explorer always shows the original notebook.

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
