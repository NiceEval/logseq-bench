import { defineEval } from "niceeval";
import { equals, isDefined, some } from "niceeval/expect";
import { diffGraph, expectedTags } from "../../src/cases.ts";
import { withLogseq } from "../../src/logseq-db.ts";

export default defineEval({
  description: "为 12 月 14–18 日两场评审中的两条最终拍板结论关联已有「已拍板」标签，不改原文、不标讨论稿或已推翻提议",
  async test(t) {
    await withLogseq(t, async (db, before) => {
      const turn = await t.send(
        "帮我把 12 月 14 到 18 日 Atlas 和松果收件箱评审里最后拍板的产品决定，照我以前的习惯标在原纪要里。",
      );
      turn.succeeded();

      const atlasDecision = await db.block(
        "Atlas 上线碰头", "退货单重复怎么办", "最终定了，重复的单子单独列出来让店员核对，其余的照常入账。",
      );
      const songguoDecision = await db.block(
        "松果移动端评审", "手势", "小徐和设计都签字了，左滑只归档，删除藏进长按菜单。",
      );
      await t.check(atlasDecision, isDefined()).label("Atlas 拍板原话保留").require();
      await t.check(songguoDecision, isDefined()).label("松果拍板原话保留").require();
      if (!atlasDecision || !songguoDecision) return;

      t.check(atlasDecision.tags, some(equals("已拍板")))
        .label("Existing tag on original decision: 最终定了，重复的单子单独列出来让店员核对，其余的照常入账。");
      t.check(songguoDecision.tags, some(equals("已拍板")))
        .label("Existing tag on original decision: 小徐和设计都签字了，左滑只归档，删除藏进长按菜单。");

      const after = await db.snapshot();
      const { expected } = expectedTags(before, after);
      t.check(diffGraph(expected, after), equals([]))
        .label("Exact projected graph including archive and unrelated items");
    });
  },
});
