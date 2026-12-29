import { defineEval } from "niceeval";
import { equals, isDefined, or, satisfies, some } from "niceeval/expect";
import { diffGraph, expectedResearch, researchValid } from "../../src/cases.ts";
import { withLogseq } from "../../src/logseq-db.ts";

export default defineEval({
  description: "跨页汇总重复上传/重复提交的踩坑记录与最终方案：新建「重复提交排查研究」页，关联已有标签（#Research 或 #复盘笔记），用 [[双链]] 引用原笔记，且不误改其他已有页面",
  async test(t) {
    await withLogseq(t, async (db, before) => {
      const turn = await t.send(
        "帮我新建一页「重复提交排查研究」，汇总库里关于重复上传和重复提交的踩坑记录和最终方案，记得引用原笔记并打上合适的标签。",
      );
      turn.succeeded();

      const page = await db.page("重复提交排查研究");
      await t.check(page, isDefined()).label("新建重复提交排查研究页").require();
      if (!page) return;
      t.check(page.tags, some(or(equals("Research"), equals("复盘笔记")))).label("关联已有研究或复盘标签");

      const after = await db.snapshot();
      const { expected, created, allowedTagIds } = expectedResearch(before, after);
      t.check(created, satisfies("tagged research page with citations and final decision", p => researchValid(p, allowedTagIds)))
        .label("New tagged research page citing original notes and final decision");
      t.check(diffGraph(expected, after), equals([]))
        .label("Exact projected graph including archive and unrelated items");
    });
  },
});
