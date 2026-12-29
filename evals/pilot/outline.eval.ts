import { defineEval } from "niceeval";
import { equals, satisfies } from "niceeval/expect";
import { withBenchGraph } from "../../src/bench-graph.ts";
import { checklist, diffGraph, expectedOutline } from "../../src/cases.ts";

export default defineEval({
  description: "在 Atlas 交接记录末尾新增一个小标题和两条按时间先后排列的待收尾事项，保留原任务不重复建卡",
  async test(t) {
    await withBenchGraph(t, async (before, snap) => {
      const turn = await t.send(
        "我 12 月 18 日下午开始休假，帮我在 Atlas 上线交接记录末尾补一份简短的代班清单，把 12 月 18、19 日还没收尾的两件事按时间写清楚。",
      );
      turn.succeeded();
      const after = await snap();
      const { expected, added } = expectedOutline(before, after);
      t.check(added, satisfies("chronological two-item handover checklist", node => checklist(node, before)))
        .label("Two pending actions in chronological order under one new heading");
      t.check(diffGraph(expected, after), equals([]))
        .label("Exact projected graph including archive and unrelated items");
    });
  },
});
