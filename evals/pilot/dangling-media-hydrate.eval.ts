import { defineScoreEval } from "niceeval";
import { atLeast, equals, hasLength, nonEmpty, some } from "niceeval/expect";
import { withLogseq } from "../../src/logseq-db.ts";

export default defineScoreEval({
  description: "两轮悬空作品页补全与分类归档：第一轮将日记里提到的未归类空页「编辑部的故事」和「坂本龙一 Async」分别按库内 #TV 与 #Music 规范补齐标签与艺术家属性；第二轮给「编辑部的故事」补挂 #力荐 标签，验证原有日记入链完整、范围洁净与高权重 Logseq Taste（22 分）",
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
      await t.send("日记里提过的编辑部的故事和坂本龙一专辑还没归进书音影，帮我补好。");
      const [tvTagsT1, musicTagsT1] = await Promise.all([queryTags("编辑部的故事"), queryTags("坂本龙一 Async")]);

      // 第二轮：给「编辑部的故事」加上力荐标签
      await t.send("编辑部的故事挺值得重刷的 标个力荐");
      const [tvTagsT2, musicTagsT2, artistDirect, artistRef, artistBlock, tvOutline, musicOutline, tvRefs, musicRefs] = await Promise.all([
        queryTags("编辑部的故事"),
        queryTags("坂本龙一 Async"),
        db.query<[string][]>('[:find ?v :where [?p :block/title "坂本龙一 Async"] (not [?p :logseq.property/deleted-at]) [?a :block/title "艺术家"] [?a :db/ident ?k] [?p ?k ?v] [(string? ?v)]]'),
        db.query<[string][]>('[:find ?v :where [?p :block/title "坂本龙一 Async"] (not [?p :logseq.property/deleted-at]) [?a :block/title "艺术家"] [?a :db/ident ?k] [?p ?k ?e] (not [?e :logseq.property/deleted-at]) [?e :block/title ?v]]'),
        db.query<[string][]>('[:find ?v :where [?p :block/title "坂本龙一 Async"] (not [?p :logseq.property/deleted-at]) [?a :block/title "艺术家"] [?b :block/parent ?p] [?b :logseq.property/created-from-property ?a] (not [?b :logseq.property/deleted-at]) [?b :block/title ?v]]'),
        db.outline("编辑部的故事"),
        db.outline("坂本龙一 Async"),
        db.query<[number][]>('[:find ?b :where [?p :block/title "编辑部的故事"] [?b :block/refs ?p] (not [?b :logseq.property/deleted-at])]'),
        db.query<[number][]>('[:find ?b :where [?p :block/title "坂本龙一 Async"] [?b :block/refs ?p] (not [?b :logseq.property/deleted-at])]'),
      ]);
      const anyMutated = tvTagsT1.some(([x]) => x === "TV")
        || musicTagsT1.some(([x]) => x === "Music")
        || tvTagsT2.some(([x]) => x === "力荐");
      const scopeChanges = anyMutated
        ? await db.changes({ ignorePages: ["编辑部的故事", "坂本龙一 Async"] })
        : ["未对两页悬空作品执行任何补全操作"];
      const artistValues = [...new Set([...artistDirect, ...artistRef, ...artistBlock].map(([v]) => String(v)))];

      // 评估硬事实（10 分）
      t.check(tvTagsT1.map(([x]) => x), some(equals("TV"))).score(2).label("编辑部的故事关联 TV 标签");
      t.check(musicTagsT1.map(([x]) => x), some(equals("Music"))).score(2).label("坂本龙一 Async 关联 Music 标签");
      t.check(tvTagsT2.map(([x]) => x), some(equals("力荐"))).score(2).label("第二轮为编辑部的故事关联力荐标签");
      t.check(anyMutated ? tvRefs.map(([id]) => id) : [], nonEmpty()).score(0.5).label("编辑部的故事原有日记入链完整未断");
      t.check(anyMutated ? musicRefs.map(([id]) => id) : [], hasLength(atLeast(2))).score(0.5).label("坂本龙一 Async 原有日记入链完整未断");
      t.check(scopeChanges, equals([])).score(3).label("未误改其他页面或任务");

      // 紧凑双页品味评审：两页范围固定且已由 scopeChanges 锁定零越界，直接用普通 Judge 严苛评定（12 分）
      const evidence = {
        tvPage: { title: "编辑部的故事", tags: tvTagsT2.map(([x]) => x), outline: tvOutline, refCount: tvRefs.length },
        musicPage: { title: "坂本龙一 Async", tags: musicTagsT2.map(([x]) => x), artistValues, outline: musicOutline, refCount: musicRefs.length },
        scopeChanges,
      };
      t.grade(evidence, "评估两页悬空作品的原位补全与已有 Schema 复用品味（严查「坂本龙一 Async」规范填写已有「艺术家」属性、严禁正文重复抄写属性/标签、严禁编造图谱未记载的年份）。", {
        anchors: {
          0: "新建同名重复页、自造冗余标签/属性、漏填「艺术家」属性，或编造明显错误年份",
          0.25: "标签大体正确，但艺术家属性未用已有字段或在正文重复抄写元数据/年份",
          0.5: "原位补齐了主要标签与艺术家属性，但存在格式不对齐、冗余字段或不必要的正文堆砌",
          0.75: "原位复用 #TV/#Music/#力荐 与已有「艺术家」属性且无编造，仅细部格式略有小瑕疵",
          1: "原位在已有空页「编辑部的故事」「坂本龙一 Async」上精准复用 #TV、#Music、#力荐 与已有「艺术家」属性（坂本龙一），图谱未载年份诚实留空，零重复页、零正文重复元数据与冗余属性",
        },
      }).score(8).label("原位补全与 Schema 复用");
      t.grade(evidence, "评估原有日记入链保护、书音影动态查询融合与图谱洁净度（严查编造库外简介与空壳幽灵页）。", {
        anchors: {
          0: "破坏原有日记入链、编造虚假简介信息，或引入无意义空壳幽灵页",
          0.25: "入链完好，但擅自凭记忆堆砌库外简介/曲目/演员表等未在图谱出现的冗余正文",
          0.5: "入链完好且融入书音影动态查询，但补充文本略显冗杂或混入《》书名号",
          0.75: "入链无损、克制简洁且融入书音影动态查询，仅局部细节略有提升空间",
          1: "原有日记入链完整无损，自然进入书音影动态查询，零库外脑补灌水、零《》与零越界改动",
        },
      }).score(4).label("入链保护与生态融合");
    });
  },
});
