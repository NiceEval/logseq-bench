import { defineEval } from "niceeval";
import { equals } from "niceeval/expect";
import { withBenchGraph } from "../../src/bench-graph.ts";
import { diffGraph, expectedTags } from "../../src/cases.ts";

export default defineEval({
  description: "为 12 月 14–18 日两场评审中的两条最终拍板结论关联已有「已拍板」标签，不改原文、不标讨论稿或已推翻提议",
  async test(t) {
    await withBenchGraph(t, async (before, snap) => {
      const turn = await t.send(
        "帮我把 12 月 14 到 18 日 Atlas 和松果收件箱评审里最后拍板的产品决定，照我以前的习惯标在原纪要里。",
      );
      turn.succeeded();
      const after = await snap();
      const { expected, pairs } = expectedTags(before, after);
      t.check(pairs[0].actual, equals(pairs[0].expected))
        .label("Existing tag on original decision: 最终定了，重复的单子单独列出来让店员核对，其余的照常入账。");
      t.check(pairs[1].actual, equals(pairs[1].expected))
        .label("Existing tag on original decision: 小徐和设计都签字了，左滑只归档，删除藏进长按菜单。");
      t.check(diffGraph(expected, after), equals([]))
        .label("Exact projected graph including archive and unrelated items");
    });
  },
});
