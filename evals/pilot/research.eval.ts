import { defineScoreEval } from "niceeval";
import { atLeast, equals, or, pattern, some } from "niceeval/expect";
import { withLogseq } from "../../src/logseq-db.ts";

export default defineScoreEval({
  description: "跨页汇总重复上传与重复提交的踩坑记录和最终方案：新建带多级大纲、跨项目双链引用与准确结论区分的研究页（14 分）",
  async test(t) {
    await withLogseq(t, async db => {
      await t.send(
        "帮我新建一页「重复提交排查研究」，汇总库里关于重复上传和重复提交的踩坑记录和最终方案，记得引用原笔记并打上合适的标签。",
      );

      // 查出新建研究页的标签、全部正文块、二级及以上嵌套子块以及真实 [[双链]] 引用目标
      const tags = await db.query<[string][]>(`
        [:find ?tagTitle
         :where
         [?p :block/title "重复提交排查研究"]
         [?p :block/tags ?t]
         [?t :block/title ?tagTitle]]
      `);
      const blocks = await db.query<[string][]>(`
        [:find ?text
         :where
         [?p :block/title "重复提交排查研究"]
         [?b :block/page ?p]
         [?b :block/title ?text]]
      `);
      const nestedBlocks = await db.query<[number][]>(`
        [:find ?child
         :where
         [?p :block/title "重复提交排查研究"]
         [?parent :block/parent ?p]
         [?child :block/parent ?parent]]
      `);
      const refs = await db.query<[string][]>(`
        [:find ?refTitle
         :where
         [?p :block/title "重复提交排查研究"]
         [?b :block/page ?p]
         [?b :block/refs ?r]
         [?r :block/title ?refTitle]]
      `);

      // 评估：按标签复用、双链覆盖深度、多级大纲层级、根因与最终决议准确度、Taste 与范围洁净度分项计分
      const body = blocks.map(([text]) => text).join("\n");
      const sources = new Set([
        "Atlas", "河狸书店", "Atlas 上线碰头", "Atlas 周二试用回访", "港湾剪藏", "林玫",
        "清风对账引擎", "客户端幂等键设计 RFC", "陈默", "2026-06 清风对账架构评审", "离线优先同步笔记",
      ]);
      const cited = [...new Set(refs.map(([r]) => r).filter(r => sources.has(r)))];

      t.check(tags.map(([tag]) => tag), some(or(equals("Research"), equals("复盘笔记"))))
        .score(2).label("关联已有研究或复盘标签");
      t.check(cited.length, atLeast(2)).score(2).label("用双链引用至少两篇原笔记");
      t.check(cited.length, atLeast(4)).score(2).label("跨项目双链串联至少四篇原笔记");
      t.check(nestedBlocks.length, atLeast(2)).score(2).label("使用多级大纲层级组织内容");
      t.check(body, pattern(/重复|两遍|离线|去重|重放|收银台|库房|防抖|幂等/))
        .score(1).label("总结重复提交原因与早期误判");
      t.check(body, pattern(/单独|核对|照常入账/)).score(1).label("写明最终拍板方案");
      t.grade({ tags, blocks, refs }, [
        { point: "明确区分已废止旧方案（整批拦截/退回）、12 月 17 日最终拍板方案（重复单独列出核对，其余照常入账）与待定提议（自动合并），没有把旧方案当现行方案", weight: 1 },
        { point: "大纲层级清晰、自然使用 [[双链]] 引用原笔记、复用已有标签且未引入孤儿属性或空洞 AI 模板套话", weight: 1 },
      ]).score(2).label("Logseq Taste 评审");
      t.check(await db.changes({ ignorePages: ["重复提交排查研究"] }), equals([]))
        .score(2).label("未误改其他页面或任务");
    });
  },
});
