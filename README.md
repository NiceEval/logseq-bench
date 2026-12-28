# Logseq Bench

Can an agent complete a request in a Logseq DB graph without damaging nearby
notes? This pilot follows the [Obsidian Task Center development A/B study](../obsidian-task-center/evals/README.md).
The only experimental variable is preinstalling the Logseq CLI Skill with its
discovery instructions. Both arms retain built-in CLI help, examples and
`logseq skill show`. The study cannot measure the value of Logseq over another
product or establish whether the model actually read the Skill.

## Run the free checks

Use Node 24.15+ (tested with 26.15.1) and pnpm 10.33.0. Keep this repository
beside a Logseq checkout. The pilot reads the following inputs without building
or changing that checkout.

- `../logseq/static/logseq-cli.js` and `../logseq/static/db-worker-node.js` must
  be standalone bundles with the same embedded revision. The experiment records
  their SHA-256 digests and revision. The reference pair was built from
  `7c4ff7aff0`. A checkout's HEAD can differ from its staged bundles.
- `../logseq/.agents/skills/logseq-cli/SKILL.md` is installed under
  `/opt/logseq/.agents/skills/` so `logseq skill show` works in both arms.
  Only the treatment also gets the Skill in the Codex workspace.

If the bundles are missing, the Logseq checkout provides `pnpm cli:release`
and `pnpm db-worker-node:release:bundle`. Build both at the same commit with
the repository's toolchain before running the pilot.

```sh
pnpm install --frozen-lockfile
pnpm run check
pnpm run smoke
pnpm run plan
```

`check` typechecks the project and links NiceEval experiment/eval pairs.
`smoke` runs only scripted controls on the host through NiceEval. It creates
two isolated graphs per case under `/tmp/agent-runs/logseq-bench/reference`,
stops each worker and removes its temporary root. Each case must accept the
correct result and reject a plausible mistake. These are rubric checks and
must be excluded from model scores. `plan` previews eight attempts without
calling a model or starting a machine.

## Pilot contract

| Case | Required outcome | Negative control |
| --- | --- | --- |
| handoff | Resolve the active release shift against the duty roster, return owner and room, leave the graph intact | Use the archive shift |
| tasks | Complete the active publication task and start the support task at high priority | Update the archived duplicate |
| outline | Append an ordered handoff subtree to the existing release | Flatten the children |
| tag | Associate the existing Confirmed tag with the original QA block | Append hashtag text |

Each model attempt gets a fresh Instabox machine and a synthetic graph named Bench.
The host sends the same Chinese request and seeds the same data for each arm.
Only the CLI, worker and requested agent setup enter the sandbox. The host
checks page and block IDs, titles, order, nesting, tag IDs and structured task
status, priority, schedule and deadline through CLI JSON. It compares the final
state, including unrelated notes. Transient edits, arbitrary custom properties
and hidden system pages are outside this projection. All assertions must pass.
No judge, personal data, sync or remote result reporting is required.

## Instabox installation

NiceEval runs on the host. The two arms use the same Linux x64 `minimal`
template with 2 vCPU and 4 GiB RAM. NiceEval connects over SSH, installs
Node 26.15.1 and Codex CLI 0.178.0 from verified release archives, and copies
the two matching Logseq bundles to the machine. The command `logseq` runs
the CLI with its DB worker beside it. No desktop session or Docker is needed.
Preparation may be cached in Instabox snapshots. The graph is created after
preparation and the worker is stopped in teardown. NiceEval deletes each
machine after the attempt, with a 15-minute lifetime as a backstop.

## Run a model pair

This step uses Instabox and model credits. Put project credentials in an
untracked host `.env` or export them in the host shell. Set `INSTABOX_API_KEY`
for an account with access to the minimal template, `CODEX_API_KEY` for the
model, and `CODEX_BASE_URL` for an endpoint serving `gpt-6.3-astra`.
Keep credentials out of machine images and setup scripts. The host needs
network access to the Instabox API and SSH gateway.
Both arms use Codex CLI 0.178.0, medium reasoning and one attempt per case.
The adapter checks the installation state before sending the prompt.

```sh
pnpm run ne exp ab/ pilot/tasks
pnpm run ne show
```

Review the pair before expanding to `pnpm run ne exp ab/`. Report per-case
outcomes, errors, timings and usage separately for each arm. One attempt per
case is a pilot. Reserve version comparisons and larger graphs for a follow-up
after validating the model runs. Inspect records through `niceeval show` or
`niceeval view` only.
