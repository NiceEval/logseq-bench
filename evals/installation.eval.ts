import { defineEval } from "niceeval";
import { equals } from "niceeval/expect";
import { assess, targets } from "../src/cases.ts";
import { remoteCli, fixture, loadGraph, snapshot, withWorker } from "../src/graph.ts";
import { codexVersion } from "../src/installation.ts";

export default defineEval({
  description: "Check the Instabox runtime and persisted task edits without sending a model request",
  async test(t) {
    const exec = async (name: string, ...args: string[]) =>
      (await t.sandbox.runCommandOrThrow(name, args)).stdout.trim();
    t.check(await exec("codex", "--version"), equals("codex-cli " + codexVersion)).label("Codex CLI");
    t.check((await exec("logseq", "--version")).includes("Revision: " + t.flags.revision), equals(true))
      .label("Logseq revision");
    const run = remoteCli(exec);
    await withWorker(run, async () => {
      await loadGraph(run);
      const before = await snapshot(run);
      const { servers } = await run<{ servers: { graph: string; revision: string }[] }>("server", "list");
      t.check(servers.find(server => server.graph === "Bench")?.revision === t.flags.revision,
        equals(true)).label("Active DB worker revision");
      fixture(before);
      const { publish, notify } = targets(before);
      await run("upsert", "task", "--id", String(publish["db/id"]), "--status", "done");
      await run("upsert", "task", "--id", String(notify["db/id"]), "--status", "doing", "--priority", "high");
      await run("server", "stop");
      const checks = assess("tasks", before, await snapshot(run), "");
      for (const [label, ok] of Object.entries(checks)) t.check(ok, equals(true)).label(label);
    });
  },
});
