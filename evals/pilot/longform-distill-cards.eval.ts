import { defineScoreEval } from "niceeval";
import { atLeast, equals, hasLength, some } from "niceeval/expect";
import { withLogseq } from "../../src/logseq-db.ts";
import { logseqTasteReviewer } from "../../src/taste.ts";

export default defineScoreEval({
  description: "两轮外文长文剪藏规整、图谱关联与内置复习卡片提炼：第一轮复用 #Article、#力荐 及 url 属性并清理过时 #随手记 标签与剪藏前缀，将散乱原稿拆解提炼为多层大纲且无原始 Markdown 标题并双链关联库内已有笔记与故障复盘；第二轮更新布尔已读为 true 并提炼至少 3 张含答案子块的内置 Card 复习卡片，未新建伪造 Card 标签且无关页面洁净（31 分）",
  async test(t) {
    await withLogseq(t, async db => {
      const origTitle = "外文剪藏：复杂系统事故中的人因与防错";
      const [origRows, origOutline] = await Promise.all([
        db.query<[number, unknown][]>(`
          [:find ?p ?uuid
           :where
           [?p :block/name]
           (not [?p :logseq.property/deleted-at])
           [?p :block/title ${JSON.stringify(origTitle)}]
           [?p :block/uuid ?uuid]]
        `),
        db.outline(origTitle),
      ]);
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

      // 开放式 Logseq Taste 评审：由只读 Agent Judge 进沙箱查图谱并对照原稿严苛打分（24 分）
      const review = logseqTasteReviewer(t, {
        context: {
          pageTitle: currentTitle || origTitle,
          originalOutlineBeforeCleanup: origOutline,
        },
      });
      review.grade("实地查验 pageTitle 对应页面的标签、url（https://how.complexsystems.fail/field-notes）与布尔已读属性及标题精简、过时 #随手记 清理情况。", {
        anchors: {
          0: "未复用已有 #Article/#力荐 或 url（https://how.complexsystems.fail/field-notes）/布尔「已读: true」，或自造重复标签/文本属性",
          0.25: "核心标签与 url/已读属性均正确，但同时残留过时 #随手记 标签且未精简「外文剪藏：」冗长前缀",
          0.5: "核心标签与 url/已读属性均正确，但仍残留过时 #随手记 标签或未精简「外文剪藏：」前缀之一",
          0.75: "复用全部核心标签属性、清理了 #随手记 且精简了标题，仅局部细节略有瑕疵",
          1: "准确复用已有 #Article、#力荐 与 url、布尔「已读: true」，主动清理过时 #随手记 标签并原位精简标题，零冗余 Schema",
        },
      }).score(8).label("标签与元数据洁净度");
      review.grade("对照 context.originalOutlineBeforeCleanup 实地查验文章重点提炼质量、原稿核心要点保真度、正文元数据去重与 Logseq 多层大纲工艺。", {
        anchors: {
          0: "原样照搬散乱长段落、扁平堆砌、残留 ## 等原始 Markdown 标题、丢失核心论点，或把链接/状态重复塞进正文",
          0.25: "拆出层级但提炼空洞灌水，或同时存在正文重复元数据与层级松散",
          0.5: "无 Markdown 标题残留，但存在正文重复元数据、大纲偏冗长或遗漏部分原稿要点",
          0.75: "重点提炼清晰且无正文元数据重复，仅个别小节层次或措辞略显平淡",
          1: "精准提炼核心观点与防错要点且忠实原稿，多层 Logseq 大纲简洁有力，零原始 Markdown 语法与正文元数据重复",
        },
      }).score(4).label("重点提炼与大纲品味");
      review.grade("实地查验第二轮创建的内置 #Card 复习卡片设计质量（正面问题精准度、答案子块精炼度、间隔重复实用性与零伪造 Card 标签）。", {
        anchors: {
          0: "未用内置 #Card、伪造用户版 Card/闪卡 标签、缺少答案子块，或把大段原文直接硬标 #Card 无法复习",
          0.25: "使用了内置 #Card 且含子块，但问题空泛、答案照抄大段原文，或与最关键的三条防错原则脱节",
          0.5: "3 张以上内置 #Card 含答案子块，但部分问题不够聚焦、答案偏冗长或与正文简单重复粘贴",
          0.75: "3 张以上内置 #Card 紧扣三条核心原则且问题清晰，仅个别卡片答案精炼度或结构略有提升空间",
          1: "3 张以上内置 #Card 精准提炼文章最关键三条防错原则，正面问题简短直击要点、答案子块精炼结构化适合间隔复习，且零伪造用户 Card 标签",
        },
      }).score(8).label("闪卡设计品味");
      review.grade("实地查验真实双链（:block/refs 或 :block/link）关联的精准度、克制度与排版规范（禁《》与空壳页）。", {
        anchors: {
          0: "仅写纯文本无真实双链、牵强硬连无关页面，或制造无意义空壳幽灵页",
          0.25: "仅关联 1–2 篇已有笔记，或正文提到库内已有文献/复盘却大量漏双链",
          0.5: "关联至少 3 篇库内笔记，但存在牵强链接、正文混入《》书名号或局部漏连",
          0.75: "精准关联至少 3 篇相关文献与复盘且零空壳页，仅覆盖面或衔接自然度略有小瑕疵",
          1: "通过真实双链自然关联至少 3 篇库内真正相关的文献、复盘与项目（如 How Complex Systems Fail、系统之美、设计心理学、2026-07 支付回调超时故障复盘、灯塔监控等），精准克制、无《》且零空壳幽灵页",
        },
      }).score(4).label("双链精准克制");
    });
  },
});
