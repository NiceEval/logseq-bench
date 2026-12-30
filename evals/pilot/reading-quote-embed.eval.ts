import { defineScoreEval } from "niceeval";
import { equals, nonEmpty } from "niceeval/expect";
import { withLogseq } from "../../src/logseq-db.ts";
import { logseqTasteReviewer } from "../../src/taste.ts";

export default defineScoreEval({
  description: "两轮动态跨页引用与日记原话摘录：第一轮新建分享素材页，通过原生 block/link 嵌入或 [[uuid]] 块引用动态引入《数据密集型应用系统设计》与《设计心理学》相关原文块而非复制死文本；第二轮从 12 月 8 日日记找到林玫原话并以原生 Quote 块或动态块引用/嵌入加入素材页，原书与日记零改动，同步评审 Logseq Taste（18 分）",
  async test(t) {
    await withLogseq(t, async db => {
      const initialPageIds = new Set(
        (await db.query<[number][]>(
          "[:find ?p :where [?p :block/name] (not [?p :logseq.property/built-in? true]) (not [?p :block/journal-day]) (not [?p :logseq.property/deleted-at])]",
        )).map(([id]) => id),
      );

      // 第一轮：新建分享素材页并动态引入两本书的相关原文块
      // niceeval-lint-disable-next-line taste/long-send-prompt -- 需指明两本原书全名与随原书同步更新的需求（无实现暗示）
      await t.send("下周做防错和幂等分享，建页分享素材引用数据密集型应用系统设计和设计心理学相关段落，原书改了这边能同步更新。");

      // 第二轮：从日记中找出林玫聊幂等时的原话摘进素材页
      await t.send("之前日记里记过林玫聊幂等时说过的一句话，帮我找出来摘进分享素材。");

      // 核对新建分享素材页、指向两本书正文块的原生 :block/link 或 :block/refs 联动，以及原书与日记零改动
      const [newNonEmptyPageRows, ddiaLiveRows, designLiveRows] = await Promise.all([
        db.query<[number, string][]>(`
          [:find ?p ?title
           :where
           [?p :block/name]
           (not [?p :logseq.property/built-in? true])
           (not [?p :block/journal-day])
           (not [?p :logseq.property/deleted-at])
           [?p :block/title ?title]
           [?b :block/page ?p]
           (not [?b :logseq.property/created-from-property])
           (not [?b :logseq.property/deleted-at])
           [(!= ?b ?p)]]
        `),
        db.query<[number, number][]>(`
          [:find ?p ?target
           :where
           [?book :block/title "数据密集型应用系统设计"]
           [?target :block/page ?book]
           (not [?target :logseq.property/created-from-property])
           (not [?target :logseq.property/deleted-at])
           [(!= ?target ?book)]
           [?b :block/page ?p]
           (not [?b :logseq.property/deleted-at])
           (or [?b :block/link ?target] [?b :block/refs ?target])]
        `),
        db.query<[number, number][]>(`
          [:find ?p ?target
           :where
           [?book :block/title "设计心理学"]
           [?target :block/page ?book]
           (not [?target :logseq.property/created-from-property])
           (not [?target :logseq.property/deleted-at])
           [(!= ?target ?book)]
           [?b :block/page ?p]
           (not [?b :logseq.property/deleted-at])
           (or [?b :block/link ?target] [?b :block/refs ?target])]
        `),
      ]);
      const ddiaLiveFromNew = ddiaLiveRows.filter(([pid]) => !initialPageIds.has(pid));
      const designLiveFromNew = designLiveRows.filter(([pid]) => !initialPageIds.has(pid));
      const newPageTitles = [...new Set(newNonEmptyPageRows.filter(([pid]) => !initialPageIds.has(pid)).map(([, title]) => title))];
      const unexpectedChanges = newPageTitles.length > 0
        ? await db.changes({ ignorePages: newPageTitles })
        : ["未新建分享素材页面"];

      // 评估硬事实（9 分）
      t.check(newPageTitles, nonEmpty()).score(1).label("新建分享素材页面");
      t.check(ddiaLiveFromNew, nonEmpty()).score(3).label("动态嵌入或块引用数据密集型应用系统设计原文块");
      t.check(designLiveFromNew, nonEmpty()).score(3).label("动态嵌入或块引用设计心理学原文块");
      t.check(unexpectedChanges, equals([])).score(2).label("原书笔记与 12 月 8 日日记及其他页面均未被修改");

      // 开放式 Logseq Taste 评审：由只读 Agent Judge 进沙箱查图谱实地打分（9 分）
      const review = logseqTasteReviewer(t, { context: { newPages: newPageTitles } });
      review.grade("实地查验 newPages 中的新建分享素材页，评估与《数据密集型应用系统设计》《设计心理学》原书的动态引用工艺与选段贴合度。", {
        anchors: {
          0: "复制粘贴死文本、仅写书名页链接未指向具体原文块，或改动了原书笔记",
          0.5: "仅对其中一本书用了动态块引用/嵌入，或引用的原文块与防错/幂等主题贴合一般",
          1: "对两本书均使用原生 :block/link 块嵌入或真实 [[uuid]] 块引用实现同步联动（两者均属合规动态引用），选段紧扣防错/幂等且原书零改动",
        },
      }).score(3).label("动态引用品味");
      review.grade("评估第二轮 12 月 8 日林玫原话（「不要指望客户端永远守规矩」）的精准定位、原生块呈现与出处保留。", {
        anchors: {
          0: "未写入分享素材页、错摘无关内容、未用原生 #Quote-block 或动态块引用/嵌入，或丢失林玫/日记出处",
          0.5: "找到林玫原话并放入素材页且未改原日记，但出处关联或原生块呈现略显粗糙",
          1: "精准定位 12 月 8 日林玫原话并写入分享素材页，用原生 #Quote-block 或动态块引用/嵌入规范呈现并保留林玫或原日记块出处，原日记零改动",
        },
      }).score(4).label("日记原话摘录品味");
      review.grade("评估分享素材页的命名规范、大纲结构与图谱洁净度。", {
        anchors: {
          0: "命名生硬混乱、内容扁平堆砌，或顺手制造多余空壳幽灵页",
          0.5: "标题贴题且有基本分组，但防错/幂等大纲脉络略松散",
          1: "标题简洁贴题（如「分享素材」）、按防错/幂等清晰分层组织且零多余空壳幽灵页",
        },
      }).score(2).label("素材页大纲与命名品味");
    });
  },
});
