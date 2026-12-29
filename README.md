# Logseq Bench

Logseq Bench tests how Codex uses Logseq to maintain a fictional personal
knowledge base. NiceEval runs on the host. Each model attempt receives an
isolated InstaBox and a fresh copy of the same initial graph. The Skill study
follows the [Obsidian Task Center A/B study](../obsidian-task-center/evals/README.md).

## Browse results and the graph

Use Node 24.15+ and pnpm 10.33.0. The viewer works without Logseq or cloud credentials.

```sh
pnpm install --frozen-lockfile
pnpm run site:build
# Open site/dist/index.html directly, or start http://127.0.0.1:4173
pnpm run site
```

The leaderboard and chart show local model runs for this fixture. Switch
between releases, Skill A/B and LUI, select a model and reasoning level,
or inspect individual task scores. Open a score to see the request, recorded
activity and failed checks. Follow links into the original read-only notebook.
Use the [viewer notes](site/README.md) for scoring rules and upstream sources.

The server reads NiceEval results again when you reload. Regenerate the
offline HTML with `pnpm run site:build` after a run. The file contains the
public graph, requests and summarized results, including model names and
local run IDs. Raw commands, conversations and diagnostics stay on the host.
No model results are bundled with the repository.

## Shared graph contract

[personal-v2](evals/fixtures/vault.ts) fixes the notebook date at 2026-12-18.
Its 1,493 pages include 505 journals, 34 projects, 154 meetings, contact notes,
research, personal plans and reviews. There are 19,357 blocks including 2,010
tasks and 14 user-defined tags. The notes combine hand-written stories with
deterministically generated background records. Old assignments, project
renames, nicknames, reversed decisions and duplicate tasks survive in the graph.

All four directions use the identical fixture. Each case chooses its evidence,
allowed edits and checks on the host. A new case must not modify the starting
graph. Change the fixture ID and update the frozen digest test when publishing
a new data revision. Record the fixture SHA-256 and runtime revision with each
result. Never compare database IDs across attempts.

| Case | User goal | A plausible failure |
| --- | --- | --- |
| handoff | Find the morning contact and room after a shift swap | Read the original roster |
| tasks | Reconcile project tasks with the latest meeting | Close a matching archive task or miss the priority change |
| outline | Leave a short chronological handover before going on holiday | Reverse the two actions, flatten the outline or create duplicate tasks |
| tag | Follow the owner's tagging convention for final decisions across two projects | Change the wording, tag superseded proposals or type a literal hashtag |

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
for 2.0.3 and 2.0.4. The plans preview the Skill pair and release pair without
starting a machine. To add a release, pin its archive and extracted file hashes,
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
seed scripts before the turn. Codex calls `logseq.cli.*` with curl. This
measures the native API, with GUI interactions outside the study.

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
pnpm run ne exp ab/ pilot/tasks
pnpm run ne exp ab/
pnpm run ne exp versions/
pnpm run ne exp lui
pnpm run ne show
```

The Skill pair varies preinstallation of the bundled CLI Skill on 2.0.4.
Both arms retain CLI help and `logseq skill show`. The release pair disables
Skill preinstallation and holds the model, medium reasoning, requests and
grading constant. Report LUI separately because the interface changes.
Use NiceEval show or view to review per-case outcomes, errors, timing and usage.
