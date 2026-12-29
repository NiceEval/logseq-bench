import { defineEval } from "niceeval";
import { equals } from "niceeval/expect";
import { withBenchGraph } from "../../src/bench-graph.ts";
import { diffGraph, expectedTasks } from "../../src/cases.ts";

export default defineEval({
  description: "按最新会记同步 Atlas 原有任务的状态与优先级，不触碰 Atlas Archive 同名归档及未变任务",
  async test(t) {
    await withBenchGraph(t, async (before, snap) => {
      const turn = await t.send("帮我对照 12 月 14 到 18 日的会记，把 Atlas 项目的待办同步一下。");
      turn.succeeded();
      const after = await snap();
      const { expected, publish, notify, actualPublish, actualNotify } = expectedTasks(before, after);
      t.check(actualPublish, equals(publish)).label("把回滚包放到值班机");
      t.check(actualNotify, equals(notify)).label("给客服发灰度说明");
      t.check(diffGraph(expected, after), equals([]))
        .label("Exact projected graph including archive and unrelated items");
    });
  },
});
