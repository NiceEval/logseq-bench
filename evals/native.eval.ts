import { defineEval } from "niceeval";
import { equals } from "niceeval/expect";
import { assess, cases, prompts } from "../src/cases.ts";
import { fixture, graphFlags } from "../src/graph.ts";
import { nativeSnapshot, seedNative, withNative } from "../src/native.ts";

export default Object.fromEntries(cases.map(key => [
  key,
  defineEval({
    description: prompts[key],
    async test(t) {
      const exec = async (name: string, ...args: string[]) =>
        (await t.sandbox.runCommandOrThrow(name, args)).stdout.trim();
      await withNative(exec, async api => {
        await seedNative(exec);
        const before = await nativeSnapshot(api);
        fixture(before);
        const turn = await t.send(
          "笔记里的今天是 " + graphFlags.asOf + "。" +
          "请使用已打开 Bench 图谱的 Logseq Native 内置 logseq.cli HTTP API。" +
          "例如 curl -sS -K /tmp/logseq-bench/api.curl -d '{\"method\":\"logseq.cli.listPages\",\"args\":[{}]}'。" +
          "可用 getPageData、getPageBlocksTree、datascriptQuery、insertBlockTree、addBlockTag、upsertBlockProperty 等方法。" + prompts[key]);
        turn.succeeded().label("Agent completed the turn");
        const checks = assess(key, before, await nativeSnapshot(api), turn.reply);
        for (const [label, ok] of Object.entries(checks)) t.check(ok, equals(true)).label(label);
      });
    },
  }),
]));
