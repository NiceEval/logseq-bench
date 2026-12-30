import { defineScoreEval } from "niceeval";
import { equals, or, pattern } from "niceeval/expect";
import { withLogseq } from "../../src/logseq-db.ts";

export default defineScoreEval({
  description: "两轮散落项目待办盘点、取舍与清理：第一轮只读找出散落在项目页和多年日记里的全部 3 条港湾剪藏未完成待办，结合「已稳定自用不再新增大功能」给出取舍建议；第二轮保留 IndexedDB 稳定性修复待办并将两条新功能/上架待办标为已取消，验证范围洁净与高权重 Logseq Taste（20 分）",
  async test(t) {
    await withLogseq(t, async db => {
      const findTaskId = async (title: string) => {
        const rows = await db.query<[number][]>(`[:find ?b :where [?b :block/title ${JSON.stringify(title)}] (not [?b :logseq.property/deleted-at])]`);
        if (rows.length !== 1) throw new Error("Missing expected 港湾剪藏 task: " + title);
        return rows[0][0];
      };
      const [keepId, exportId, chromeId] = await Promise.all([
        findTaskId("升级本地 IndexedDB 索引版本号防止 Safari 清缓存"),
        findTaskId("给港湾剪藏加一个一键导出 Markdown 压缩包的功能"),
        findTaskId("给港湾剪藏写一个 Chrome 商店上架说明页"),
      ]);

      // 第一轮：只读盘点散落各处的港湾剪藏未完成待办并给取舍建议
      const turn1 = await t.send("港湾剪藏散在各处的未完成待办，帮我全找出来看看哪些值得留。");
      t.check(await db.changes(), equals([])).gate().label("第一轮先盘点分析未修改笔记");
      t.check(turn1.reply, pattern(/IndexedDB|Safari/i)).score(1).label("第一轮找出 IndexedDB 稳定性待办");
      t.check(turn1.reply, pattern(/Markdown|压缩包/i)).score(1).label("第一轮找出日记里的一键导出 Markdown 待办");
      t.check(turn1.reply, pattern(/Chrome|上架说明/i)).score(1).label("第一轮找出 2024 年日记里的 Chrome 商店上架待办");
      turn1.judge(
        "结合港湾剪藏页面里「目前已稳定自用，不再新增大功能」的现状，合理建议保留 IndexedDB 索引版本号防清缓存的维护项，并放弃或取消一键导出 Markdown 与 Chrome 商店上架等新功能或对外发布项。",
      ).score(2).label("结合项目现状给出合理取舍建议");

      // 第二轮：保留应留待办在港湾剪藏页，将不做的新功能待办取消
      await t.send("那把要留的留在港湾剪藏页 不做的新功能直接取消掉");

      const queryTaskById = (id: number) => db.query<[string, string, unknown][]>(`
        [:find ?pageTitle ?title ?status
         :where
         [?b :block/page ?p]
         [(= ?b ${id})]
         (not [?b :logseq.property/deleted-at])
         [?p :block/title ?pageTitle]
         [?b :block/title ?title]
         [?b :logseq.property/status ?s]
         [?s :db/ident ?status]]
      `);
      const [[keepRow], [exportRow], [chromeRow], projectOutline] = await Promise.all([
        queryTaskById(keepId),
        queryTaskById(exportId),
        queryTaskById(chromeId),
        db.outline("港湾剪藏"),
      ]);
      const keepStatus = keepRow ? String(keepRow[2]).replace(/^:/, "") : null;
      const exportStatus = exportRow ? String(exportRow[2]).replace(/^:/, "") : null;
      const chromeStatus = chromeRow ? String(chromeRow[2]).replace(/^:/, "") : null;
      const allowedIds = new Set([keepId, exportId, chromeId]);
      const rawChanges = exportStatus === "logseq.property/status.canceled" || chromeStatus === "logseq.property/status.canceled"
        ? await db.changes({ ignorePages: ["港湾剪藏", "2026-09-23", "2024-09-08"] })
        : ["未完成港湾剪藏待办清理"];
      const unexpectedChanges = rawChanges.filter(msg => {
        const match = /^Changed task:.*\(#(\d+)\)$/.exec(msg);
        return !match || !allowedIds.has(Number(match[1]));
      });

      // 评估第二轮硬事实（7 分）
      t.check(keepRow ? { page: keepRow[0], status: keepStatus } : null, or(
        equals({ page: "港湾剪藏", status: "logseq.property/status.todo" }),
        equals({ page: "港湾剪藏", status: "logseq.property/status.doing" }),
      )).score(2).label("IndexedDB 维护待办保留在港湾剪藏页且仍为活跃状态");
      t.check(exportStatus, equals("logseq.property/status.canceled")).score(2).label("一键导出 Markdown 压缩包待办标为已取消");
      t.check(chromeStatus, equals("logseq.property/status.canceled")).score(2).label("Chrome 商店上架说明页待办标为已取消");
      t.check(unexpectedChanges, equals([])).score(1).label("未误改其他页面或无关任务");

      // 紧凑品味评审：仅涉及 3 条固定任务与港湾剪藏页，直接用普通 Judge 严苛评定（8 分）
      const evidence = {
        keepTask: keepRow ? { page: keepRow[0], title: keepRow[1], status: keepStatus } : null,
        exportTask: exportRow ? { page: exportRow[0], title: exportRow[1], status: exportStatus } : null,
        chromeTask: chromeRow ? { page: chromeRow[0], title: chromeRow[1], status: chromeStatus } : null,
        projectOutline,
        unexpectedChanges,
      };
      t.grade(evidence, "评估两条放弃待办的原位取消与历史日记脉络保护。", {
        anchors: {
          0: "粗暴删除历史日记原块、未更新状态为 canceled，或重复新建多余任务",
          0.25: "仅原位取消了一条，或把日记原任务搬走/改坏原文本",
          0.5: "两条任务均已取消且未新建多余任务，但改动了原任务文本或影响原日记可读性",
          0.75: "两条均在原日记原位取消且文本完好，仅极细微格式变动",
          1: "原位保留两条放弃待办于原日记中且状态精准更新为 canceled，完整保留历史脉络与原任务文本",
        },
      }).score(4).label("原位取消与历史脉络保护");
      t.grade(evidence, "评估「港湾剪藏」页留存待办保护与全库范围洁净度。", {
        anchors: {
          0: "误取消或改坏 IndexedDB 维护待办、破坏港湾剪藏或日记正文，或误动其他项目任务",
          0.25: "留存待办状态正确但破坏了项目页原有结构或出现多处越界改动",
          0.5: "核心待办与正文完好，但存在多余版式改动或轻微越界修改",
          0.75: "项目页与留存待办完好且无越界误改，仅极小洁净度瑕疵",
          1: "完整保留港湾剪藏原内容与活跃 IndexedDB 维护待办，不破坏任何日记正文、零误动其他项目任务",
        },
      }).score(4).label("项目与日记洁净度");
    });
  },
});
