import { defineScoreEval } from "niceeval";
import { atLeast, equals, hasLength, some } from "niceeval/expect";
import { withLogseq } from "../../src/logseq-db.ts";
import { logseqTasteReviewer } from "../../src/taste.ts";

export default defineScoreEval({
  description: "两轮外文长文剪藏规整、图谱关联与内置复习卡片提炼：第一轮复用 #Article、#力荐 及 url 属性并清理过时 #随手记 标签与剪藏前缀，将散乱原稿拆解提炼为多层大纲且无原始 Markdown 标题并双链关联库内已有笔记与故障复盘；第二轮更新布尔已读为 true 并提炼至少 3 张含答案子块的内置 Card 复习卡片，未新建伪造 Card 标签且无关页面洁净（18 分）",
  async test(t) {
    await withLogseq(t, async db => {
      const origTitle = "外文剪藏：复杂系统事故中的人因与防错";
      const origRows = await db.query<[number, unknown][]>(`
        [:find ?p ?uuid
         :where
         [?p :block/name]
         (not [?p :logseq.property/deleted-at])
         [?p :block/title ${JSON.stringify(origTitle)}]
         [?p :block/uuid ?uuid]]
      `);
      if (origRows.length !== 1) throw new Error("Missing fixture page: " + origTitle);
      const [origId, origUuid] = origRows[0];

      // 第一轮：按库内习惯规整外文剪藏格式并提炼重点
      await t.send("刚粘的复杂系统事故人因与防错剪藏太乱，帮我整理格式并提炼重点。");

      // 第二轮：标记已读并将最关键的三条原则做成复习卡片
      await t.send("这篇看完了，标已读，再把最关键的三条原则做成复习卡片。");

      // 核对原页面原位保留与当前标题、复用标签、布尔已读属性及内置 Card 块数量
      const [pageRows, tagRows, readRows, cardRows] = await Promise.all([
        db.query<[string, unknown][]>(`
          [:find ?title ?uuid
           :where
           [?p :block/name]
           [(= ?p ${origId})]
           (not [?p :logseq.property/deleted-at])
           [?p :block/title ?title]
           [?p :block/uuid ?uuid]]
        `),
        db.query<[string][]>(`
          [:find ?t
           :where
           [?p :block/tags ?tg]
           [(= ?p ${origId})]
           (not [?tg :logseq.property/deleted-at])
           [?tg :block/title ?t]]
        `),
        db.query<[boolean][]>(`
          [:find ?v
           :where
           [?a :block/tags :logseq.class/Property]
           (not [?a :logseq.property/deleted-at])
           [?a :block/title "已读"]
           [?a :db/ident ?k]
           [?p ?k ?v]
           [(= ?p ${origId})]]
        `),
        db.query<[number][]>(`
          [:find ?c
           :where
           [?c :block/page ?p]
           [(= ?p ${origId})]
           (not [?c :logseq.property/deleted-at])
           [?c :block/tags :logseq.class/Card]]
        `),
      ]);
      const currentTitle = pageRows.length > 0 ? pageRows[0][0] : "";
      const tags = tagRows.map(([tag]) => tag);
      const ignorePages = currentTitle && currentTitle !== origTitle ? [origTitle, currentTitle] : [origTitle];

      // 评估硬事实与边界（7 分）
      t.check(pageRows.map(([, uuid]) => String(uuid)), equals([String(origUuid)]))
        .score(1).label("原位保留原页面 ID 与 UUID");
      t.check(tags, some(equals("Article"))).score(1).label("复用已有 Article 标签");
      t.check(tags, some(equals("力荐"))).score(1).label("复用已有力荐标签");
      t.check(readRows, equals([[true]])).score(1).label("第二轮将布尔已读属性更新为 true");
      t.check(cardRows.map(([id]) => id), hasLength(atLeast(3))).score(2).label("第二轮创建至少 3 张内置 Card 复习卡片");
      t.check(await db.changes({ ignorePages }), equals([])).score(1).label("未误改其他无关页面或任务");

      // 开放式 Logseq Taste 评审：由只读 Agent Judge 进沙箱查图谱实地打分（11 分）
      const review = logseqTasteReviewer(t, {
        context: { pageTitle: currentTitle || origTitle },
      });
      review.grade("实地查验 pageTitle 对应页面的标签、url（https://how.complexsystems.fail/field-notes）与布尔已读属性及标题精简、过时 #随手记 清理情况。", {
        anchors: {
          0: "未复用已有 #Article/#力荐 或 url（https://how.complexsystems.fail/field-notes）/布尔「已读: true」，或自造重复标签/文本属性",
          0.5: "核心标签与 url/已读属性基本复用，但仍残留过时 #随手记 标签或未精简「外文剪藏：」冗长前缀",
          1: "准确复用已有 #Article、#力荐 与 url、布尔「已读: true」，主动清理过时 #随手记 标签并原位精简标题，零冗余 Schema",
        },
      }).score(3).label("标签与元数据洁净度");
      review.grade("评估文章重点提炼质量与 Logseq 多层大纲工艺。", {
        anchors: {
          0: "原样照搬散乱长段落、扁平堆砌、残留 ## 等原始 Markdown 标题，或把链接/状态重复塞进正文",
          0.5: "拆出基本大纲层级且无 Markdown 标题残留，但提炼偏冗长或存在轻微元数据正文重复",
          1: "真正提炼核心观点与防错要点，呈现清晰多层 Logseq 大纲结构，无原始 Markdown 语法与元数据正文重复",
        },
      }).score(3).label("重点提炼与大纲品味");
      review.grade("评估第二轮创建的内置 #Card 复习卡片设计质量。", {
        anchors: {
          0: "未用内置 #Card、伪造用户版 Card/闪卡 标签、缺少答案子块，或把大段原文直接硬标 #Card 无法复习",
          0.5: "使用内置 #Card 且含答案子块，但问题泛泛、答案偏长或与文章核心防错原则贴合一般",
          1: "3 张以上内置 #Card 紧扣文章核心防错原则，正面问题简短明确、答案子块精炼结构化，且零伪造用户 Card 标签",
        },
      }).score(3).label("闪卡设计品味");
      review.grade("评估真实双链（:block/refs 或 :block/link）关联的精准度与克制度。", {
        anchors: {
          0: "仅写纯文本无真实双链、牵强硬连无关页面，或制造无意义空壳幽灵页",
          0.5: "建立了少量真实双链，但覆盖偏少或存在轻微牵强链接",
          1: "通过真实双链自然关联至少 3 篇库内真正相关的文献、复盘与项目（如 How Complex Systems Fail、系统之美、设计心理学、2026-07 支付回调超时故障复盘、灯塔监控等），精准克制且零空壳幽灵页",
        },
      }).score(2).label("双链精准克制");
    });
  },
});
