import { defineEval } from "niceeval";
import { atLeast, equals, isDefined, matches, or, some } from "niceeval/expect";
import { citedPages, diffGraph, pageText } from "../../src/cases.ts";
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
      const body = pageText(page);
      const sources = ["Atlas", "河狸书店", "Atlas 上线碰头", "Atlas 周二试用回访", "港湾剪藏", "林玫"];
      t.check(citedPages(body, sources).length, atLeast(2)).label("用双链引用至少两篇原笔记");
      t.check(body, matches(/重复|两遍|离线|去重|重放|收银台|库房/)).label("总结重复提交原因与踩坑");
      t.check(body, matches(/单独|核对|照常入账/)).label("写明最终拍板方案");
      t.check(diffGraph(before, await db.snapshot(), { ignorePages: ["重复提交排查研究"] }), equals([]))
        .label("Exact projected graph including archive and unrelated items");
    });
  },
});
