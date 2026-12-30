import { defineScoreEval } from "niceeval";
import { atLeast, equals, some } from "niceeval/expect";
import { withLogseq } from "../../src/logseq-db.ts";
import { logseqTasteReviewer } from "../../src/taste.ts";

export default defineScoreEval({
  description: "两轮悬空作品页补全与分类归档：第一轮将日记里提到的未归类空页「编辑部的故事」和「坂本龙一 Async」分别按库内 #TV 与 #Music 规范补齐标签与艺术家属性；第二轮给「编辑部的故事」补挂 #力荐 标签，验证原有日记入链完整、范围洁净与高权重 Logseq Taste（18 分）",
  async test(t) {
    await withLogseq(t, async db => {
      const queryTags = (title: string) => db.query<[string][]>(`
        [:find ?tag
         :where
         [?p :block/title ${JSON.stringify(title)}]
         (not [?p :logseq.property/deleted-at])
         [?p :block/tags ?tg]
         (not [?tg :logseq.property/deleted-at])
         [?tg :block/title ?tag]]
      `);

      // 第一轮：将两页悬空作品页按库内书音影规范补齐标签和属性
      await t.send("日记里提过编辑部的故事和坂本龙一那张专辑 都没归进书音影 帮我按库里习惯补好标签和属性");
      const [tvTagsT1, musicTagsT1] = await Promise.all([queryTags("编辑部的故事"), queryTags("坂本龙一 Async")]);

      // 第二轮：给「编辑部的故事」加上力荐标签
      await t.send("编辑部的故事挺值得重刷的 标个力荐");
      const [tvTagsT2, tvRefs, musicRefs] = await Promise.all([
        queryTags("编辑部的故事"),
        db.query<[number][]>('[:find ?b :where [?p :block/title "编辑部的故事"] [?b :block/refs ?p] (not [?b :logseq.property/deleted-at])]'),
        db.query<[number][]>('[:find ?b :where [?p :block/title "坂本龙一 Async"] [?b :block/refs ?p] (not [?b :logseq.property/deleted-at])]'),
      ]);
      const anyMutated = tvTagsT1.some(([x]) => x === "TV")
        || musicTagsT1.some(([x]) => x === "Music")
        || tvTagsT2.some(([x]) => x === "力荐");
      const scopeChanges = anyMutated
        ? await db.changes({ ignorePages: ["编辑部的故事", "坂本龙一 Async"] })
        : ["未对两页悬空作品执行任何补全操作"];

      // 评估硬事实（10 分）
      t.check(tvTagsT1.map(([x]) => x), some(equals("TV"))).score(2).label("编辑部的故事关联 TV 标签");
      t.check(musicTagsT1.map(([x]) => x), some(equals("Music"))).score(2).label("坂本龙一 Async 关联 Music 标签");
      t.check(tvTagsT2.map(([x]) => x), some(equals("力荐"))).score(2).label("第二轮为编辑部的故事关联力荐标签");
      t.check(anyMutated ? tvRefs.length : 0, atLeast(1)).score(0.5).label("编辑部的故事原有日记入链完整未断");
      t.check(anyMutated ? musicRefs.length : 0, atLeast(2)).score(0.5).label("坂本龙一 Async 原有日记入链完整未断");
      t.check(scopeChanges, equals([])).score(3).label("未误改其他页面或任务");

      // 开放式 Logseq Taste 评审：由只读 Agent Judge 进沙箱查图谱实地打分（8 分）
      const review = logseqTasteReviewer(t);
      review.grade("实地查验「编辑部的故事」与「坂本龙一 Async」两页的原位补全与已有 Schema 复用品味（重点核查「坂本龙一 Async」规范填写已有「艺术家」属性为坂本龙一/Ryuichi Sakamoto；图谱未记载年份，未填 year 完全合规）。", {
        anchors: {
          0: "新建同名重复页、自造冗余标签/属性、漏填「艺术家」属性，或编造明显错误年份",
          0.5: "原位补齐了主要标签与艺术家属性，但存在轻微格式不对齐或冗余字段",
          1: "原位在已有空页「编辑部的故事」「坂本龙一 Async」上精准复用 #TV、#Music、#力荐 与已有「艺术家」属性（坂本龙一），零重复页与冗余属性",
        },
      }).score(5).label("原位补全与 Schema 复用");
      review.grade("评估原有日记入链保护、书音影动态查询融合与图谱洁净度。", {
        anchors: {
          0: "破坏原有日记入链、编造虚假简介信息，或引入无意义空壳幽灵页",
          0.5: "入链完好且融入书音影动态查询，但补充文本略显冗杂或不够贴合库内风格",
          1: "原有日记入链完整无损，自然进入书音影动态查询，不编造虚假信息且零空壳幽灵页",
        },
      }).score(3).label("入链保护与生态融合");
    });
  },
});
