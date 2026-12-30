# Logseq Bench website

Astro serves the landing page at http://127.0.0.1:4173/ with `pnpm dev`.
Use `pnpm build` and `pnpm preview` to inspect the static site. Serve all of
`site/dist/` over HTTP, including the graph directory. Rebuild after new runs.
Run `pnpm run test:site` to check the static comparison, every page title or
journal date, tag names, browser dependencies and excluded runtime files.

## Interface languages

The dashboard, traces and evaluation graph share one header. Existing paths
use Chinese. Their English equivalents live under `/en/` within the site base.
The language link keeps the current page, query and fragment. Each page sets
the HTML language at build time. Client components use that language for UI
labels, formatting and accessibility text. Both languages use the same
published data, trace JSON and Logseq export. Keep prompts, check labels,
messages, commands, output and notebook content in the original language.

## Results

The version tab compares the two releases and the pinned LUI revision
at a fixed model and reasoning effort. The models tab (`?compare=models`)
compares the existing `pilot/lui` run and `src/lui-models.ts` on LUI at
fixed effort. Unrun experiments display `-` without a trace link. Use the same published pilot cells as
the trace page. Group by run ID before scoring, never merge attempts across
runs. Only complete, independently executed runs rank. A partial run still
links to its published attempts. Do not request history, include controls,
or publish unreviewed logs, diagnostics or inspection locators.
All pages share the same navigation. When the selected comparison has no
chart, the efficiency link opens the default version comparison.

### Score and efficiency chart

The scatter plot uses the same selected runs, colors and trace links as the
leaderboard. Plot score rate against cost, tokens or duration, with lower usage
on the right. Omit missing observations and hide the chart for a comparison
with fewer than two scored runs. Do not connect independent runs.
Keep point labels to the run name. Hovering a point, its label or its table
row shows score, cost, tokens and duration. Keyboard focus exposes the
same details. Keep labels clickable while the tooltip is open.
The dashboard owns the selected comparison and metric. The chart module
owns the TanStack Charts host and releases it when the chart is hidden.

### Scored rubrics

Scored runs (`verdict: "scored"`) rank by the final score, where a failed red
line zeroes its eval. `?score=raw` switches the table and chart to the raw
rubric score, and each row shows how many evals a red line zeroed. Score bars
hatch the points a red line removed. Legacy pass/fail runs hide this toggle
and score each eval as 1 or 0. When every published trace carries timing
spans, the duration column and the `Agent 耗时` axis add the agent execution
and sandbox preparation totals; otherwise only the recorded duration shows.

## Agent traces

A ranking link opens `/traces/?run=<runId>`. Each experiment lists all
pilot evals in benchmark order, showing missing results explicitly.
Adding `attempt=<key>` opens one native dialog with a chronological trace,
checks and timing. `filter=deducted|perfect|zeroed` keeps only evals that lost
points, scored full marks or were zeroed by a red line; the last filter appears
only for scored runs. Checks show earned and possible points, and a multi-turn
eval labels each user prompt by turn. Closing returns to the same run and preserves the
comparison tab. A stale link must never select a different run.
Only published cells from the current graph, artifact and SDK default
plan qualify. Tool outcomes and grading are independent.

The dialog loads a React root on demand and unmounts it on close. The four
TUFFUI sources under `src/components/ui` are local adaptations of the shadcn
registry items at `https://tuffui.com/r/{run-trace,agent-status,streaming-message,tool-call-block}.json`.
They use the site's scoped CSS and display recorded events only. Commands and
output mount on expansion. Show the original pilot eval ID and the recorded,
redacted command without inferred action names. Omit the surrounding
`/bin/bash -lc` in the preview only. Show nonzero exit codes.
Render reply formatting without active links, images or HTML. Copy the original
text and never include hidden reasoning.

Read all timing pages and replace private identifiers with local indices.
Only publish allowlisted step names. Group the complete timeline into setup,
evaluation and collection/cleanup. Count elapsed intervals once, keeping Codex
turns inside evaluation. Keep the recorded score duration separate if its end
differs from the full trace. The breakdown and zoomable flame graph share
the same intervals. No new timing data is inferred for individual shell calls.

At build time, `traces.js` opens a pinned NiceEval Inspection SDK reader,
filters scored Codex runs and pairs calls with results by tool occurrence ID.
The reader closes after projection. The page embeds a summary index and loads
one static JSON document per selected attempt. Restore shortened previews
through `attempt.trace.detail` before the reader closes. Keep the recorded user prompts, assistant messages, check labels, shell command
and associated output as plain text. Apply the SDK environment redaction and a
second pass for private paths and credentials across all public text fields,
plus a fail-closed leak check on export. Never include hidden reasoning, system
instructions, host diagnostics, raw SDK objects or environment variables. The
public site uses only the reviewed, sanitized snapshot in `site/published.json`.
Missing results and truncated traces remain explicit. In development, requests for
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
`site/public/graph/`. Only the dedicated `/notebook/` page embeds
`graph/index.html#/` (Journals) below the site header. The dashboard and traces link to
this page without loading the graph or the Logseq runtime. Search, page
navigation and linked references belong to Logseq. Follow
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

The sidebar home label is Logseq Bench. Its destination and the Atlas project
stay unchanged. Only Publish's search database is cached. The HTML supplies
the fixture SHA-256 to the worker, which checks it together with the Logseq
release and cache format before opening a copy in its temporary filesystem.
After a complete index build the worker replaces one Cache Storage entry per
site path. Missing, stale or damaged entries and unavailable browser storage
fall back to Logseq's own index build. The graph still loads from the HTML.

Logseq [source and license](https://github.com/logseq/logseq/tree/2.0.4) are
available upstream. `vendor/logseq.css` contains selected rules from
https://logseq.com/index.571e61c0.css. Logseq Bench is an independent project.

### Visual reference

Use the Logseq dark palette, compact page titles and page-reference links.
Keep both comparisons above the table, using the same URL state and dashboard.
