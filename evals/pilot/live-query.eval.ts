import { defineScoreEval } from "niceeval";
import { and, equals, isDefined, not, pattern } from "niceeval/expect";
import { withLogseq } from "../../src/logseq-db.ts";
import { logseqTasteReviewer } from "../../src/taste.ts";

export default defineScoreEval({
  description: "两轮原生 #Query 动态查询创建与原位更新：第一轮在项目页新增自动更新的上线中项目列表（Project + stage=launch）；第二轮原位改写同一查询块为 design 或 blocked 阶段的 or 条件，保持原有全部项目动态查询与其余页面不受影响并评审 Logseq Taste（16 分）",
  async test(t) {
    await withLogseq(t, async db => {
      const queryProjectQueries = () => db.query<[number, string, string][]>(`
        [:find ?b ?title ?dsl
         :where
         [?p :block/title "项目"]
         [?b :block/page ?p]
         [?b :block/tags :logseq.class/Query]
         (not [?b :logseq.property/deleted-at])
         [(get-else $ ?b :block/title "") ?title]
         [?b :logseq.property/query ?qb]
         [(get-else $ ?qb :block/title "") ?dsl]]
      `);
      const initialQueries = await queryProjectQueries();
      const initialIds = new Set(initialQueries.map(([id]) => id));
      const origQuery = initialQueries.find(([, title]) => title === "全部项目（动态查询）");
      if (!origQuery) throw new Error("Missing fixture query: 全部项目（动态查询）");

      // 第一轮：在项目页新增筛选 launch 阶段项目的动态查询
      await t.send("在项目页加个动态列表，只看正在上线的项目。");
      const addedT1 = (await queryProjectQueries()).filter(([id]) => !initialIds.has(id));
      const qT1 = addedT1.find(([, , dsl]) => dsl.trim().length > 0);
      const t1Dsl = qT1 ? await db.resolveRefs(qT1[2]) : "";

      // 第二轮：原位修改该动态查询，改为只看 design 或 blocked 阶段的项目
      await t.send("改成看设计中和阻塞中的项目。");
      const queriesT2 = await queryProjectQueries();
      const addedT2 = queriesT2.filter(([id]) => !initialIds.has(id));
      const qT2 = addedT2[0];
      const t2Dsl = qT2 ? await db.resolveRefs(qT2[2]) : "";
      const origAfter = queriesT2.find(([id]) => id === origQuery[0]);
      const changes = qT1 || qT2
        ? await db.changes({ ignorePages: ["项目"] })
        : ["未在项目页新增原生 Query 动态查询块"];

      // 评估硬事实（7 分；DSL 语法语义细节由 Agent Judge 结合 t1Dsl 与沙箱现态精确评定）
      t.check(qT1, isDefined()).score(2).label("第一轮在项目页新增非空原生 Query 动态查询块");
      t.check(addedT2.map(([id]) => id), equals(qT1 ? [qT1[0]] : [-1]))
        .score(2).label("第二轮原位更新动态查询保留原块 ID");
      t.check(t2Dsl, and(pattern(/\S/), not(pattern(/\blaunch\b/i))))
        .score(1).label("第二轮动态查询非空且已移除 launch 过滤条件");
      t.check(origAfter ? { title: origAfter[1], dsl: origAfter[2] } : null, equals({ title: origQuery[1], dsl: origQuery[2] }))
        .score(1).label("原有全部项目动态查询块与条件保持不变");
      t.check(changes, equals([])).score(1).label("未误改项目页外的其他页面或任务");

      // 开放式 Logseq Taste 评审：由只读 Agent Judge 进沙箱查图谱实地打分（9 分）
      const review = logseqTasteReviewer(t, { context: { t1Dsl } });
      review.grade("评估第一轮原生 #Query DSL（见 context.t1Dsl）是否合法且精准筛选 #Project 且 stage=launch。", {
        anchors: {
          0: "未用原生 #Query、使用废弃 {{query}} 宏、静态列表，或未按 #Project 与 stage=launch 过滤",
          0.5: "筛选意图基本正确，但语法略显冗长或条件表达有小瑕疵",
          1: "合法简洁的原生 Logseq Query DSL，精准复用 #Project 与 stage=launch 过滤上线中项目",
        },
      }).score(3).label("第一轮动态查询 DSL 准确度");
      review.grade("评估第二轮原位更新后的 #Query DSL 是否合法且精准改为 #Project 且 (or stage=design stage=blocked)，并已移除 launch。", {
        anchors: {
          0: "DSL 语法非法、未用 or 同时涵盖 design 与 blocked、遗漏 #Project 或仍残留 launch",
          0.5: "条件基本覆盖 design/blocked，但 DSL 结构偏繁琐或标题未随条件同步更新",
          1: "简洁规范的 (and ... (or ...)) DSL 精准过滤 design 与 blocked 阶段项目、块标题同步更新对齐「全部项目（动态查询）」",
        },
      }).score(4).label("第二轮动态查询 DSL 与命名品味");
      review.grade("评估原位演进与项目页整洁度。", {
        anchors: {
          0: "删旧建新留下孤儿查询块、误改原有「全部项目（动态查询）」，或污染无关页面与新建冗余标签/属性",
          0.5: "原查询完好且最终查询可用，但大纲组织略杂乱",
          1: "原位保留原块 ID 无孤儿块、原有「全部项目（动态查询）」与项目页整洁且零冗余 Schema",
        },
      }).score(2).label("原位演进与页面整洁度");
    });
  },
});
