import { defineScoreEval } from "niceeval";
import { equals, some } from "niceeval/expect";
import { withLogseq } from "../../src/logseq-db.ts";

export default defineScoreEval({
  description: "为 12 月 14–18 日两场评审中的两条最终拍板结论关联已有「已拍板」标签，精准排除废案、待定提议与日记副本（12 分）",
  async test(t) {
    await withLogseq(t, async db => {
      await t.send(
        "帮我把 12 月 14 到 18 日 Atlas 和松果收件箱评审里最后拍板的产品决定，照我以前的习惯标在原纪要里。",
      );

      // 查出 Atlas 上线碰头最终拍板原话所关联的真实标签关系（不是纯文本 #已拍板）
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
      // 查出松果移动端评审最终拍板原话所关联的真实标签关系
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
      // 查出全库带「已拍板」标签的全部块，确认只新增两条而未误标废案、待定讨论或日记副本
      const allDecided = await db.query<[number, string][]>(`
        [:find ?b ?title
         :where
         [?t :block/title "已拍板"]
         [?b :block/tags ?t]
         [?b :block/title ?title]]
      `);

      // 评估：两条原话均关联真实已拍板标签、全库总数恰好为 3（原 1 条 + 新增 2 条）且无其他改动
      t.check(atlasTags.map(([tag]) => tag), some(equals("已拍板"))).score(3).label("Atlas 最终决定已关联标签");
      t.check(songguoTags.map(([tag]) => tag), some(equals("已拍板"))).score(3).label("松果最终决定已关联标签");
      t.check(allDecided.length, equals(3)).score(3).label("未误标废案、待定提议或日记副本");
      t.check(await db.changes({ preset: "tag" }), equals([])).score(3).label("未误改其他页面或任务");
    });
  },
});
