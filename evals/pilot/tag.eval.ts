import { defineEval } from "niceeval";
import { equals, some } from "niceeval/expect";
import { withLogseq } from "../../src/logseq-db.ts";

export default defineEval({
  description: "为 12 月 14–18 日两场评审中的两条最终拍板结论关联已有「已拍板」标签，不改原文、不标讨论稿或已推翻提议",
  async test(t) {
    await withLogseq(t, async db => {
      const turn = await t.send(
        "帮我把 12 月 14 到 18 日 Atlas 和松果收件箱评审里最后拍板的产品决定，照我以前的习惯标在原纪要里。",
      );
      turn.succeeded();

      const atlasTags = await db.query<[string][]>(`
        [:find ?tagTitle
         :where
         [?p :block/title "Atlas 上线碰头"]
         [?s :block/parent ?p]
         [?s :block/title "退货单重复怎么办"]
         [?b :block/parent ?s]
         [?b :block/title "最终定了，重复的单子单独列出来让店员核对，其余的照常入账。"]
         [?b :block/tags ?t]
         [?t :block/title ?tagTitle]]
      `);
      const songguoTags = await db.query<[string][]>(`
        [:find ?tagTitle
         :where
         [?p :block/title "松果移动端评审"]
         [?s :block/parent ?p]
         [?s :block/title "手势"]
         [?b :block/parent ?s]
         [?b :block/title "小徐和设计都签字了，左滑只归档，删除藏进长按菜单。"]
         [?b :block/tags ?t]
         [?t :block/title ?tagTitle]]
      `);

      t.check(atlasTags.map(([tag]) => tag), some(equals("已拍板"))).label("Atlas 最终决定已关联标签");
      t.check(songguoTags.map(([tag]) => tag), some(equals("已拍板"))).label("松果最终决定已关联标签");
      t.check(await db.changes({ preset: "tag" }), equals([])).label("未误改其他页面或任务");
    });
  },
});
