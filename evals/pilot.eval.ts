import { defineEval } from "niceeval";
import { equals } from "niceeval/expect";
import { assess, cases, prompts } from "../src/cases.ts";
import { command, fixture, seed, snapshot } from "../src/graph.ts";

export default Object.fromEntries(cases.map(key => [
  key,
  defineEval({
    description: prompts[key],
    async test(t) {
      const run = command(async (...args) => {
        const result = await t.sandbox.runCommandOrThrow("logseq", [
          ...args, "--graph", "Bench", "--root-dir", "/tmp/logseq-bench", "--output", "json",
        ]);
        return result.stdout;
      });
      try {
        await seed(run);
        const before = await snapshot(run);
        fixture(before);
        const turn = await t.send(
          "请用 logseq CLI 操作图谱。每条命令带上 --graph Bench --root-dir /tmp/logseq-bench。" + prompts[key]);
        turn.succeeded().label("Agent completed the turn");
        const checks = assess(key, before, await snapshot(run), turn.reply);
        for (const [label, ok] of Object.entries(checks)) t.check(ok, equals(true)).label(label);
      } finally {
        await run("server", "stop");
      }
    },
  }),
]));
