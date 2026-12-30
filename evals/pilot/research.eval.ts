import { defineScoreEval } from "niceeval";
import { atLeast, equals, hasLength, or, some } from "niceeval/expect";
import { withLogseq } from "../../src/logseq-db.ts";

export default defineScoreEval({
  description: "跨页汇总重复上传与重复提交的踩坑记录和最终方案：新建带多级大纲、跨项目双链引用与准确结论区分的研究页（14 分）",
  async test(t) {
    await withLogseq(t, async db => {
      await t.send("建页重复提交排查研究，汇总库里重复上传和提交的踩坑与最终方案。");

      // 查出新建研究页的标签、有序缩进大纲与真实 [[双链]] 引用目标
      const [tags, outline, refs, changes] = await Promise.all([
        db.query<[string][]>(`
          [:find ?tagTitle
           :where
           [?p :block/title "重复提交排查研究"]
           (not [?p :logseq.property/deleted-at])
           [?p :block/tags ?t]
           (not [?t :logseq.property/deleted-at])
           [?t :block/title ?tagTitle]]
        `),
        db.outline("重复提交排查研究"),
        db.query<[string][]>(`
          [:find ?refTitle
           :where
           [?p :block/title "重复提交排查研究"]
           (not [?p :logseq.property/deleted-at])
           [?b :block/page ?p]
           (not [?b :logseq.property/deleted-at])
           [?b :block/refs ?r]
           (not [?r :logseq.property/deleted-at])
           [?r :block/title ?refTitle]]
        `),
        db.changes({ ignorePages: ["重复提交排查研究"] }),
      ]);
      const cited = [...new Set(refs.map(([r]) => r).filter(r => r !== "重复提交排查研究"))];

      // 评估：硬事实核对标签、跨页双链下限与范围洁净；踩坑归因、结论区分与多级大纲交由 Judge 评审
      t.check(tags.map(([tag]) => tag), some(or(equals("Research"), equals("复盘笔记"))))
        .score(2).label("关联已有研究或复盘标签");
      t.check(cited, hasLength(atLeast(2))).score(2).label("用双链引用至少两篇原笔记");
      t.check(cited, hasLength(atLeast(4))).score(2).label("跨项目双链串联至少四篇原笔记");
      t.grade({ tags: tags.map(([tag]) => tag), outline, cited }, [
        { point: "总结出库里重复上传与重复提交的真实踩坑原因与早期误判（如离线重放、弱网防抖/幂等、收银台与库房重复提交等）", weight: 2 },
        { point: "明确区分已废止旧方案（整批拦截/退回）、12 月 17 日最终拍板方案（重复单独列出核对，其余照常入账）与待定提议（自动合并），没有把旧方案当现行方案", weight: 2 },
        { point: "使用清晰的多级大纲层级组织内容，双链精准引用相关项目与会议原笔记，无牵强凑数或空洞 AI 套话", weight: 2 },
      ]).score(6).label("研究内容准确度与大纲双链品味");
      t.check(changes, equals([])).score(2).label("未误改其他页面或任务");
    });
  },
});
