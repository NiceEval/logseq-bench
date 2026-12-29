import { defineEval } from "niceeval";
import { equals, satisfies } from "niceeval/expect";
import { withBenchGraph } from "../../src/bench-graph.ts";
import { diffGraph, expectedResearch, researchValid } from "../../src/cases.ts";

export default defineEval({
  description: "跨页汇总重复上传/重复提交的踩坑记录与最终方案：新建「重复提交排查研究」页，关联已有标签（#Research 或 #复盘笔记），用 [[双链]] 引用原笔记，且不误改其他已有页面",
  async test(t) {
    await withBenchGraph(t, async (before, snap) => {
      const turn = await t.send(
        "帮我新建一页「重复提交排查研究」，汇总库里关于重复上传和重复提交的踩坑记录和最终方案，记得引用原笔记并打上合适的标签。",
      );
      turn.succeeded();
      const after = await snap();
      const { expected, created, allowedTagIds } = expectedResearch(before, after);
      t.check(created, satisfies("tagged research page with citations and final decision", page => researchValid(page, allowedTagIds)))
        .label("New tagged research page citing original notes and final decision");
      t.check(diffGraph(expected, after), equals([]))
        .label("Exact projected graph including archive and unrelated items");
    });
  },
});
