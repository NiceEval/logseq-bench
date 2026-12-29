import { defineEval } from "niceeval";
import { equals } from "niceeval/expect";
import { assess, cases, prompts } from "../src/cases.ts";
import { remoteCli, fixture, graphFlags, loadGraph, snapshot, withWorker } from "../src/graph.ts";

export default Object.fromEntries(cases.map(key => [
  key,
  defineEval({
    description: prompts[key],
    async test(t) {
      const run = remoteCli(async (name, ...args) =>
        (await t.sandbox.runCommandOrThrow(name, args)).stdout);
      await withWorker(run, async () => {
        await loadGraph(run);
        const before = await snapshot(run);
        fixture(before);
        const turn = await t.send(
          "笔记里的今天是 " + graphFlags.asOf + "。" +
          "请用 logseq CLI 操作图谱。每条命令带上 --graph Bench --root-dir /tmp/logseq-bench。" + prompts[key]);
        turn.succeeded().label("Agent completed the turn");
        const checks = assess(key, before, await snapshot(run), turn.reply);
        for (const [label, ok] of Object.entries(checks)) t.check(ok, equals(true)).label(label);
      });
    },
  }),
]));
