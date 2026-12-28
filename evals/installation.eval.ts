import { defineEval } from "niceeval";
import { equals } from "niceeval/expect";
import { assess } from "../src/cases.ts";
import { command, fixture, seed, snapshot, withWorker } from "../src/graph.ts";
import { codexVersion } from "../src/installation.ts";
import { runtime } from "../src/runtime.ts";

export default defineEval({
  description: "Check the Instabox runtime and persisted task edits without sending a model request",
  async test(t) {
    const exec = async (name: string, ...args: string[]) =>
      (await t.sandbox.runCommandOrThrow(name, args)).stdout.trim();
    t.check(await exec("codex", "--version"), equals("codex-cli " + codexVersion)).label("Codex CLI");
    t.check((await exec("logseq", "--version")).includes("Revision: " + runtime.revision), equals(true))
      .label("Logseq revision");
    const run = command((...args) => exec("logseq", ...args,
      "--graph", "Bench", "--root-dir", "/tmp/logseq-bench", "--output", "json"));
    await withWorker(run, async () => {
      await seed(run);
      const before = await snapshot(run);
      const { publish, notify } = fixture(before);
      await run("upsert", "task", "--id", String(publish["db/id"]), "--status", "done");
      await run("upsert", "task", "--id", String(notify["db/id"]), "--status", "doing", "--priority", "high");
      await run("server", "stop");
      const checks = assess("tasks", before, await snapshot(run), "");
      for (const [label, ok] of Object.entries(checks)) t.check(ok, equals(true)).label(label);
    });
  },
});
