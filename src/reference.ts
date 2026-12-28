import { execFile } from "node:child_process";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { defineAdapter } from "niceeval";
import { cli } from "./runtime.ts";
import { command, fixture, named, seed, snapshot, withWorker, type Graph, type Run } from "./graph.ts";
import type { Case } from "./cases.ts";

const exec = promisify(execFile);
const base = "/tmp/agent-runs/logseq-bench/reference";

async function operate(run: Run, key: Case, before: Graph, correct: boolean) {
  const { publish, notify, qa, release } = fixture(before);
  const archived = named(before.pages, "Atlas Archive");
  switch (key) {
    case "handoff": {
      const page = correct ? named(before.pages, "Atlas") : archived;
      const shift = named(page.children, "Release").children[0].title.split(": ")[1];
      const duty = named(named(before.pages, "Duty roster").children, shift);
      return duty.children.map(item => item.title.split(": ")[1]).join(" ");
    }
    case "tasks": {
      const id = correct ? publish["db/id"] : named(archived.children, "Publish build").id;
      await run("upsert", "task", "--id", String(id), "--status", "done");
      await run("upsert", "task", "--id", String(notify["db/id"]), "--status", "doing", "--priority", "high");
      break;
    }
    case "outline":
      await run("upsert", "block", "--target-id", String(release.id), "--pos", "last-child",
        "--blocks", correct ? "- Handoff\n  - Send notes\n  - Watch metrics" : "- Handoff\n- Send notes\n- Watch metrics");
      break;
    case "tag":
      await run("upsert", "block", "--id", String(qa.id),
        ...(correct ? ["--update-tags", '["Confirmed"]'] : ["--content", "QA signed off #Confirmed"]));
      break;
  }
  return "Done";
}

export const reference = defineAdapter({
  name: "scripted-logseq-cli",
  create(ctx) {
    return {
      async exercise(key: Case, correct: boolean) {
        await mkdir(base, { recursive: true });
        const dir = await mkdtemp(base + "/graph-");
        const invoke = async (args: string[], signal?: AbortSignal) => {
          const { stdout } = await exec(process.execPath, [
            fileURLToPath(cli), ...args, "--graph", "Bench", "--root-dir", dir + "/data", "--output", "json",
          ], {
            cwd: dir, timeout: 20_000, signal,
            env: { HOME: dir, PATH: dirname(process.execPath) + ":/usr/bin:/bin", TZ: "UTC" },
          });
          return stdout;
        };
        const run = command((...args) => invoke(args, ctx.signal));
        try {
          const cleanup = command((...args) => invoke(args));
          return await withWorker(cleanup, async () => {
            await seed(run);
            const before = await snapshot(run);
            const reply = await operate(run, key, before, correct);
            return { before, after: await snapshot(run), reply };
          });
        } finally {
          await rm(dir, { recursive: true });
        }
      },
    };
  },
});
