import { defineScoreEval } from "niceeval";
import { equals, or, pattern } from "niceeval/expect";
import { withLogseq } from "../../src/logseq-db.ts";
import { logseqTasteReviewer } from "../../src/taste.ts";

export default defineScoreEval({
  description: "两轮散落项目待办盘点、取舍与清理：第一轮只读找出散落在项目页和多年日记里的全部 3 条港湾剪藏未完成待办，结合「已稳定自用不再新增大功能」给出取舍建议；第二轮保留 IndexedDB 稳定性修复待办并将两条新功能/上架待办标为已取消，验证范围洁净与高权重 Logseq Taste（18 分）",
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
      const turn1 = await t.send("港湾剪藏散在日记和项目页里还有几条没干完的待办 先帮我全找出来看看哪些值得留");
      t.check(await db.changes(), equals([])).gate().label("第一轮先盘点分析未修改笔记");
      t.check(turn1.reply, pattern(/IndexedDB|Safari/i)).score(1).label("第一轮找出 IndexedDB 稳定性待办");
      t.check(turn1.reply, pattern(/Markdown|压缩包/i)).score(1).label("第一轮找出日记里的一键导出 Markdown 待办");
      t.check(turn1.reply, pattern(/Chrome|上架说明/i)).score(1).label("第一轮找出 2024 年日记里的 Chrome 商店上架待办");
      turn1.judge(
        "结合港湾剪藏页面里「目前已稳定自用，不再新增大功能」的现状，是否合理建议保留 IndexedDB 索引版本号防清缓存的维护项，并放弃或取消一键导出 Markdown 与 Chrome 商店上架等新功能或对外发布项？",
      ).score(2).label("结合项目现状给出合理取舍建议");

      // 第二轮：保留应留待办在港湾剪藏页，将不做的新功能待办取消
      await t.send("那把要留的留在港湾剪藏页 不做的新功能直接取消掉");

      const queryTaskById = (id: number) => db.query<[string, unknown][]>(`
        [:find ?pageTitle ?status
         :where
         [?b :block/page ?p]
         [(= ?b ${id})]
         (not [?b :logseq.property/deleted-at])
         [?p :block/title ?pageTitle]
         [?b :logseq.property/status ?s]
         [?s :db/ident ?status]]
      `);
      const [[keepRow], [exportRow], [chromeRow]] = await Promise.all([
        queryTaskById(keepId),
        queryTaskById(exportId),
        queryTaskById(chromeId),
      ]);
      const keepStatus = keepRow ? String(keepRow[1]).replace(/^:/, "") : null;
      const exportStatus = exportRow ? String(exportRow[1]).replace(/^:/, "") : null;
      const chromeStatus = chromeRow ? String(chromeRow[1]).replace(/^:/, "") : null;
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

      // 开放式 Logseq Taste 评审：由只读 Agent Judge 进沙箱查图谱实地打分（6 分）
      const review = logseqTasteReviewer(t);
      review.grade("实地查验 2026-09-23 与 2024-09-08 日记中两条港湾剪藏放弃待办（一键导出 Markdown 压缩包、Chrome 商店上架说明页）的原位取消与历史日记脉络保护。", {
        anchors: {
          0: "粗暴删除历史日记原块、未更新状态为 canceled，或重复新建多余任务",
          0.5: "两条任务均已取消且未新建多余任务，但其中一条改动略影响原块可读性",
          1: "原位更新两条放弃待办的任务状态为 canceled，完整保留历史日记脉络且零重复任务",
        },
      }).score(3).label("原位取消与历史脉络保护");
      review.grade("评估「港湾剪藏」页留存待办保护与全库范围洁净度。", {
        anchors: {
          0: "误取消或改坏 IndexedDB 维护待办、破坏港湾剪藏或日记正文，或误动其他项目任务/制造空壳页",
          0.5: "核心待办与正文完好，但存在轻微非必要版式变动",
          1: "完整保留港湾剪藏原内容与活跃 IndexedDB 维护待办，不破坏其他日记正文、零误动其他项目任务与零空壳幽灵页",
        },
      }).score(3).label("项目与日记洁净度");
    });
  },
});
