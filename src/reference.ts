import { execFile } from "node:child_process";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { defineAdapter } from "niceeval";
import { releaseFiles, type Release } from "./runtime.ts";
import { command, fixture, named, loadGraph, snapshot, withWorker, type Graph, type Run } from "./graph.ts";
import { targets, type Case } from "./cases.ts";

const exec = promisify(execFile);
const base = "/tmp/agent-runs/logseq-bench/reference";

async function operate(run: Run, key: Case, before: Graph, correct: boolean) {
  const { publish, notify, record, decisions } = targets(before);
  switch (key) {
    case "handoff":
      return correct ? "林玫，B07" : "周嘉禾，R12";
    case "tasks": {
      const archive = named(before.pages, "Atlas Archive");
      const id = correct ? publish["db/id"] : named(archive.children, String(publish["block/title"])).id;
      await run("upsert", "task", "--id", String(id), "--status", "done");
      await run("upsert", "task", "--id", String(notify["db/id"]), "--status", "doing", "--priority", "high");
      break;
    }
    case "outline": {
      const actions = ["12 月 18 日 18:00 前把灰度说明发给客服", "12 月 19 日 10:00 复查导入失败率"];
      if (!correct) actions.reverse();
      await run("upsert", "block", "--target-id", String(record.id), "--pos", "last-child",
        "--blocks", "- 代班清单\n  - " + actions.join("\n  - "));
      break;
    }
    case "tag":
      for (const [i, decision] of decisions.entries()) {
        await run("upsert", "block", "--id", String(decision.id),
          ...(correct || i === 0 ? ["--update-tags", '["已拍板"]'] : ["--content", decision.title + " #已拍板"]));
      }
      break;
  }
  return "Done";
}

export const reference = defineAdapter({
  name: "scripted-logseq-cli",
  create(ctx) {
    const { cli, database } = releaseFiles(ctx.flags.release as Release);
    return {
      async exercise(key: Case, correct: boolean) {
        await mkdir(base, { recursive: true });
        const dir = await mkdtemp(base + "/graph-");
        const invoke = async (args: string[], signal?: AbortSignal) => {
          const { stdout } = await exec(process.execPath, [
            fileURLToPath(cli), ...args, "--graph", "Bench", "--root-dir", dir + "/data", "--output", "json",
          ], {
            cwd: dir, maxBuffer: 32_000_000, timeout: 150_000, signal,
            env: { HOME: dir, PATH: dirname(process.execPath) + ":/usr/bin:/bin", TZ: "UTC" },
          });
          return stdout;
        };
        const run = command((...args) => invoke(args, ctx.signal));
        try {
          const cleanup = command((...args) => invoke(args));
          return await withWorker(cleanup, async () => {
            await loadGraph(run, fileURLToPath(database));
            const before = await snapshot(run);
            fixture(before);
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
