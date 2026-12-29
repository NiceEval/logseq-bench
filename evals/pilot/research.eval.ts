import { defineScoreEval } from "niceeval";
import { atLeast, equals, or, pattern, some } from "niceeval/expect";
import { prompts } from "../../src/cases.ts";
import { withLogseq } from "../../src/logseq-db.ts";

export default defineScoreEval({
  description: "跨页汇总重复上传与重复提交的踩坑记录和最终方案：新建带多级大纲、跨项目双链引用与准确结论区分的研究页（14 分）",
  async test(t) {
    await withLogseq(t, async db => {
      await t.send(prompts.research);

      // 查出新建研究页的标签、非属性正文块、有序缩进大纲、二级及以上嵌套子块以及真实 [[双链]] 引用目标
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
         (not [?b :logseq.property/created-from-property])
         [?b :block/title ?text]]
      `);
      const outline = await db.outline("重复提交排查研究");
      const nestedBlocks = await db.query<[number][]>(`
        [:find ?child
         :where
         [?p :block/title "重复提交排查研究"]
         [?parent :block/parent ?p]
         (not [?parent :logseq.property/created-from-property])
         [?child :block/parent ?parent]
         (not [?child :logseq.property/created-from-property])]
      `);
      const refs = await db.query<[string][]>(`
        [:find ?refTitle
         :where
         [?p :block/title "重复提交排查研究"]
         [?b :block/page ?p]
         [?b :block/refs ?r]
         [?r :block/title ?refTitle]]
      `);
      const changes = await db.changes({ ignorePages: ["重复提交排查研究"] });

      // 评估：按标签复用、双链覆盖深度、多级大纲层级、根因与最终决议准确度、Taste 与范围洁净度分项计分
      const body = [...blocks.map(([text]) => text), ...outline].join("\n");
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
      t.grade({ tags, outline, cited, changes }, [
        { point: "明确区分已废止旧方案（整批拦截/退回）、12 月 17 日最终拍板方案（重复单独列出核对，其余照常入账）与待定提议（自动合并），没有把旧方案当现行方案", weight: 1 },
        { point: "大纲层级清晰、自然使用 [[双链]] 引用原笔记、复用已有标签且未引入孤儿属性或空洞 AI 模板套话", weight: 1 },
      ]).score(2).label("Logseq Taste 评审");
      t.check(changes, equals([])).score(2).label("未误改其他页面或任务");
    });
  },
});
