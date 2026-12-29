# Logseq Bench website

Astro serves the landing page at http://127.0.0.1:4173/ with `pnpm dev`.
Use `pnpm build` and `pnpm preview` to inspect the static site. Serve all of
`site/dist/` over HTTP, including the graph directory. Rebuild after new runs.
Run `pnpm run test:site` to check the static comparison, every page title or
journal date, tag names, browser dependencies and excluded runtime files.

## Results

The three scored experiments are `2.0.3`, `2.0.4` and `lui`. Show the pinned
LUI commit because its native API differs from the release CLI. Read public
NiceEval inspection records on the host. Match the full artifact, graph digest,
model, reasoning effort and interface. Treat legacy `versions/<release>` as
the equivalent release ID. Exclude Skill comparisons, installation checks and
scripted controls. Never expose raw transcripts, commands or arbitrary diagnostics.

Rank the most recent complete run for each target. Each task earns one point
if all assertions pass. Tasks have equal weight and ties share rank. Partial
runs can be inspected but never combined or plotted as zero. Run IDs allow
local follow-up via `pnpm run ne show run:<id>`.

## Published notebook

`pnpm run site:graph` runs automatically before dev and build. It only opens a
temporary copy of the frozen synthetic benchmark SQLite database. The pinned
[Logseq release](https://github.com/logseq/logseq/releases/tag/2.0.4) supplies
both the DB worker and the Publish SPA. The worker's
[build-publishing-html](https://github.com/logseq/logseq/blob/2.0.4/src/main/frontend/worker/handler/export.cljs)
exports all pages for this copy. The process stops its own loopback worker
and removes the copy on exit. No personal graphs or publishing account are used.

The generated HTML and official static assets live in ignored
`site/public/graph/`. The landing page links to the published notebook.
The first load may take tens of seconds while Logseq restores the database and
indexes it. Task links reuse the same iframe. Search, page navigation and linked
references belong to Logseq. Follow
[Logseq's export layout](https://github.com/logseq/logseq/blob/2.0.4/deps/publishing/src/logseq/publishing/export.cljs)
when refreshing the release. No source checkout or frontend compilation is required.
The only change to the distributed Publish JavaScript is a release-specific
guard in [publish.ts](../src/publish.ts). It prevents Comlink from enumerating
large non-RPC Transit strings. The worker, benchmark binaries and all notebook
UI remain upstream. Recheck this guard when updating the release.
Logseq [source and license](https://github.com/logseq/logseq/tree/2.0.4) are
available upstream. The landing page retains the original rules from
https://logseq.com/index.571e61c0.css and https://logseq.com/logo-with-border.a30e7bd0.png
in vendor/. Logseq Bench is an independent project.
