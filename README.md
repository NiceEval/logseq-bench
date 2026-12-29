# Logseq Bench

Logseq Bench tests how Codex uses Logseq to maintain a fictional personal
knowledge base. NiceEval runs on the host. Each model attempt receives an
isolated InstaBox and a fresh copy of the same initial graph.

## Browse results and the graph

Use Node 24.15+ and pnpm 10.33.0.

```sh
pnpm install --frozen-lockfile
pnpm dev
# http://127.0.0.1:4173/
```

The first launch downloads the verified 2.0.4 release and prepares the shared
graph, which can take several minutes. No desktop installation, model key or
cloud account is needed. Astro displays a single comparison across 2.0.3,
2.0.4 and LUI at the pinned commit. Choose a model and reasoning level and
open a task to inspect its request, activity and failed checks. Follow links
into the read-only notebook, exported with Logseq Publish from the same seed.

Use `pnpm build` and `pnpm preview` for the static site. Rebuild after a run.
Only the synthetic graph, prompts and public results (including model names
and run IDs) are published. Raw commands, conversations and diagnostics stay
on the host. See the [site notes](site/README.md) for sources and scoring.
No model results are bundled with the repository.

## Shared graph contract

[personal-v3](evals/fixtures/bench.sqlite) is a static, GUI-editable Logseq DB
graph (as of 2026-12-18) shared directly across 2.0.3, 2.0.4 and LUI. It
contains December journals with `#事件` logs, projects (`#Project`), meetings
(`#Meeting`), people (`#People`), places (`#Place`), devices (`#Device`),
media notes (`#Book`, `#Movie`, `#TV`, `#Podcast`, `#Music` with typed
properties and covers), reviews (`#Review`), research (`#Research`) and
sidebar index pages (`#Index`). After editing the graph in local Logseq
Desktop (`LogseqBench`), run `pnpm run sync:graph` to export updates back to
`evals/fixtures/bench.sqlite`.

All five directions run the identical `evals/pilot/*.eval.ts` files across
2.0.3, 2.0.4 and LUI. Each case chooses its evidence, allowed edits and checks
on the host. Update the frozen digest test when updating the static graph.
Record the fixture SHA-256 and runtime revision with each result. Never
compare database IDs across attempts.

| Case | User goal | A plausible failure |
| --- | --- | --- |
| handoff | Find the morning contact and room after a shift swap | Read the original roster |
| tasks | Reconcile project tasks with the latest meeting | Close a matching archive task or touch an unchanged task |
| outline | Leave a short chronological handover before going on holiday | Reverse the two actions, flatten the outline or create duplicate tasks |
| tag | Follow the owner's tagging convention for final decisions across two projects | Change the wording, tag superseded proposals or type a literal hashtag |
| research | Synthesize duplicate-submission lessons and final decision into a new tagged research page | Omit real tag relations, omit `[[page]]` citations or cite the superseded proposal |

[Case logic](src/cases.ts) compares the final graph with the initial state plus
the permitted edits. The projection covers user pages, block IDs, titles, order,
nesting, tag relationships and task state, priority, scheduled date and deadline.
Transient changes, hidden system pages and arbitrary custom properties fall
outside it. Text checks accept a bounded set of paraphrases. Every assertion
must pass. The agent sees the task and interface guidance. Reference actions
and rubrics stay on the host. Report results by case and configuration.
One attempt per case is a pilot.

## Local checks and version comparisons

The host needs curl, tar and unzip. Linux x64 also needs libsecret-1.so.0.
[Runtime pins](src/runtime.ts) identify the GitHub releases and checksums.
Setup extracts each release's own CLI, DB worker, Skill and keytar binding.
macOS uses the corresponding prebuilt keytar binding. No Logseq source checkout
or local desktop installation is required.

```sh
pnpm test
pnpm run setup:logseq
pnpm run check
pnpm run smoke
pnpm run plan
pnpm run setup:versions
pnpm run smoke:versions
pnpm run plan:versions
```

The first import can take several minutes. Each release imports the complete
EDN document in one operation, verifies the graph and exports a checksummed
SQLite seed to the ignored `.niceeval-runtime/` directory. Every attempt imports
that seed into an isolated root and verifies the initial state again. The
reference adapter stops its worker and removes the temporary graph after use.
Setup verifies the cached bundles before reuse.

`check` typechecks and links the default 2.0.4 experiments. `smoke` runs a
positive and a negative scripted control per case. `smoke:versions` does this
for 2.0.3 and 2.0.4. `plan:versions` previews the two releases. `plan` includes
LUI and requires the GitHub artifact described below. Neither starts a machine.
To add a release, pin its archive and extracted file hashes,
include it in version preparation, and add a matching experiment and control.

## InstaBox and LUI

NiceEval reads `INSTABOX_API_KEY` from the shell or an untracked private
`.env` (mode 0600). The InstaBox CLI can issue a dedicated key. Grant
`machines:read`, `machines:write` and `machines:delete` in a workspace with
the Linux x64 minimal template. The host needs API and SSH gateway access.
Each attempt uses 2 vCPU and 4 GiB, disables snapshot caching and installs
Node 26.15.1 and Codex CLI 0.178.0. NiceEval deletes the machine after the
attempt, with a 15-minute lifetime as a backstop.

```sh
pnpm run smoke:box
pnpm run setup:lui
pnpm run smoke:lui
# After setup:versions and setup:lui, link all configurations
pnpm run check:all
pnpm run ne exp lui --dry
```

LUI setup needs an authenticated GitHub CLI for the first download of the
[pinned Actions artifact](https://github.com/logseq/logseq/actions/runs/52321578661/artifacts/18060008667).
Refresh the pin and checksums when the artifact expires. LogseqNative runs on
a virtual display with its bundled SQLite worker. The host loads the same
fixture through the app's own loopback HTTP API and removes the temporary
seed scripts before the turn. Codex uses curl to call the built-in CLI methods
(`logseq.cli.*`) over HTTP. GUI interactions are outside the study.

Both cloud smoke tests consume machine time. They check Codex installation,
the initial graph and edits after a restart. Installation checks and scripted
controls send no model requests and are excluded from model scores.

## Model runs

Set `CODEX_API_KEY` and `CODEX_BASE_URL` for an endpoint serving
`gpt-6.3-astra`. A Cloudflare Access gateway also needs project-specific
`CF_ACCESS_CLIENT_ID` and `CF_ACCESS_CLIENT_SECRET`. Keep credentials out of
machine images and setup scripts. Run the relevant setup command above before
selecting an experiment. The following experiments spend model and VM credits.

```sh
pnpm run ne exp 2.0.4 pilot/tasks
pnpm run ne exp 2.0.3
pnpm run ne exp 2.0.4
pnpm run ne exp lui
pnpm run bench
pnpm run ne show
```

`bench` runs all three experiments. They share the same model, reasoning
effort, notebook, requests and grading. No Skill is preinstalled for scored
runs. The LUI run calls the built-in `logseq.cli.*` methods over HTTP.
The release runs invoke their bundled `logseq` CLI executable.
