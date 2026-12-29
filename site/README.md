# Logseq Bench website

Astro serves the landing page at http://127.0.0.1:4173/ with `pnpm dev`.
Use `pnpm build` and `pnpm preview` to inspect the static site. Serve all of
`site/dist/` over HTTP, including the graph directory. Rebuild after new runs.
Run `pnpm run test:site` to check the static comparison, every page title or
journal date, tag names, browser dependencies and excluded runtime files.

## Results

The three scored experiments are `2.0.3`, `2.0.4` and `lui`. Show the pinned
LUI commit. Codex calls its built-in `logseq.cli.*` over HTTP and uses the
packaged `logseq` command on the releases. Read public
NiceEval inspection records on the host. Match the full artifact, graph digest,
model, reasoning effort and interface. Treat legacy `versions/<release>` as
the equivalent release ID. Exclude Skill comparisons, installation checks and
scripted controls. Never expose raw transcripts, commands or arbitrary diagnostics.

Astro reads ranking summaries through the Inspection SDK without opening
attempt traces. The browser loads the notebook when its section enters the viewport.
Rank the most recent complete run for each target. Each task earns one point
if all assertions pass. Tasks have equal weight and ties share rank. Partial
runs can be inspected but never combined or plotted as zero. Run IDs allow
local follow-up via `pnpm run ne show run:<id>`.

## Agent traces

Open `/traces/` to compare tasks within a single fixture digest, model and
reasoning level. The matrix shows the newest independent attempt per version
and task from the SDK default latest plan for each experiment. Only published
cells from the current fixture qualify, even while a run is active. No history
is requested. A task verdict comes from grading, independently of
individual tool outcomes.

At build time, `traces.js` opens a pinned NiceEval Inspection SDK reader,
filters scored Codex runs and pairs calls with results by tool occurrence ID.
The reader closes after projection. The page embeds a summary index and loads
one static JSON document per selected attempt. Only whitelisted action and
check labels, statuses, timings and known benchmark prompts may be shown.
Show a prompt only when verified against the recorded user message. Missing
results and truncated traces remain explicit. In development, requests for
the index only read run summaries and cells. A detail request resolves one
approved locator on the host. Static builds generate all details before
deployment. Rebuild after recording runs.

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
Task links reuse the same iframe. Search, page navigation and linked
references belong to Logseq. Follow
[Logseq's export layout](https://github.com/logseq/logseq/blob/2.0.4/deps/publishing/src/logseq/publishing/export.cljs)
when refreshing the release. No source checkout or frontend compilation is required.

### Read-only startup

Only the web copies of the pinned 2.0.4 scripts are adjusted in
[publish.ts](../src/publish.ts). The benchmark runtimes and SQLite seeds stay
unchanged. Logseq's [Publish startup](https://github.com/logseq/logseq/blob/2.0.4/src/main/frontend/publishing.cljs)
restores the graph twice, once to open the connection and once after loading
the complete snapshot. For this read-only reset, use the worker's existing
[batch transaction flag](https://github.com/logseq/logseq/blob/2.0.4/src/main/frontend/worker/db_listener.cljs)
to avoid sending a redundant graph-sized edit to the renderer. Let the
[search scheduler](https://github.com/logseq/logseq/blob/2.0.4/src/main/frontend/handler/events.cljs)
retry while the database is restoring. Recheck the guarded substitutions on
release upgrades. Verify a cold open, linked references, search and graph
navigation in a real browser after changes.

Logseq [source and license](https://github.com/logseq/logseq/tree/2.0.4) are
available upstream. The landing page retains the original rules from
https://logseq.com/index.571e61c0.css and https://logseq.com/logo-with-border.a30e7bd0.png
in vendor/. Logseq Bench is an independent project.
