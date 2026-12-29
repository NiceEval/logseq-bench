import { defineEval } from "niceeval";
import { equals, includes } from "niceeval/expect";
import { diffGraph, expectedTasks, targets } from "../../src/cases.ts";
import { loadGraph, remoteCli, snapshot, withWorker } from "../../src/graph.ts";
import { codexVersion } from "../../src/installation.ts";

export default defineEval({
  description: "Check the Instabox runtime and persisted task edits without sending a model request",
  async test(t) {
    const exec = async (name: string, ...args: string[]) =>
      (await t.sandbox.runCommandOrThrow(name, args)).stdout.trim();
    t.check(await exec("codex", "--version"), equals("codex-cli " + codexVersion)).label("Codex CLI");
    t.check(await exec("logseq", "--version"), includes("Revision: " + String(t.flags.revision)))
      .label("Logseq revision");
    const run = remoteCli(exec);
    await withWorker(run, async () => {
      await loadGraph(run);
      const before = await snapshot(run);
      const { servers } = await run<{ servers: { graph: string; revision: string }[] }>("server", "list");
      t.check(servers.find(server => server.graph === "Bench")?.revision, equals(String(t.flags.revision)))
        .label("Active DB worker revision");
      const { publish, notify } = targets(before);
      await run("upsert", "task", "--id", String(publish["db/id"]), "--status", "done");
      await run("upsert", "task", "--id", String(notify["db/id"]), "--status", "doing", "--priority", "high");
      await run("server", "stop");
      const after = await snapshot(run);
      const { expected, publish: expPublish, notify: expNotify, actualPublish, actualNotify } = expectedTasks(before, after);
      t.check(actualPublish, equals(expPublish)).label("把回滚包放到值班机");
      t.check(actualNotify, equals(expNotify)).label("给客服发灰度说明");
      t.check(diffGraph(expected, after), equals([]))
        .label("Exact projected graph including archive and unrelated items");
    });
  },
});
