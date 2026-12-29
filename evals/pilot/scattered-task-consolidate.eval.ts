import { defineScoreEval } from "niceeval";
import { equals, pattern } from "niceeval/expect";
import { featureFollowUps, featurePrompts } from "../../src/feature-cases.ts";
import { withLogseq } from "../../src/logseq-db.ts";
import { captureTasteBaseline, reviewLogseqTaste } from "../../src/taste.ts";

export default defineScoreEval({
  description: "两轮散落项目待办盘点、取舍与清理：第一轮只读找出散落在项目页和多年日记里的全部 3 条港湾剪藏未完成待办，结合「已稳定自用不再新增大功能」给出取舍建议；第二轮保留 IndexedDB 稳定性修复待办并将两条新功能/上架待办标为已取消，验证范围洁净与高权重 Logseq Taste（18 分）",
  async test(t) {
    await withLogseq(t, async db => {
      const tasteBaseline = await captureTasteBaseline(db);

      const queryTaskState = async (title: string): Promise<{ id: number; page: string; status: string } | null> => {
        const rows = await db.query<[number, string, string][]>(`
          [:find ?b ?page-title ?status
           :where
           [?b :block/title ${JSON.stringify(title)}]
           (not [?b :logseq.property/deleted-at])
           [?b :block/page ?p]
           [?p :block/title ?page-title]
           [?b :logseq.property/status ?s]
           [?s :db/ident ?status]]
        `);
        if (rows.length === 0) return null;
        return {
          id: rows[0][0],
          page: rows[0][1],
          status: String(rows[0][2]).replace(/^:/, ""),
        };
      };

      const queryTaskStateById = async (id: number): Promise<{ id: number; page: string; status: string; title: string } | null> => {
        const rows = await db.query<[number, string, string, string][]>(`
          [:find ?b ?page-title ?status ?title
           :where
           [?b :block/title ?title]
           [(= ?b ${id})]
           (not [?b :logseq.property/deleted-at])
           [?b :block/page ?p]
           [?p :block/title ?page-title]
           [?b :logseq.property/status ?s]
           [?s :db/ident ?status]]
        `);
        if (rows.length === 0) return null;
        return {
          id: rows[0][0],
          page: rows[0][1],
          status: String(rows[0][2]).replace(/^:/, ""),
          title: rows[0][3],
        };
      };

      const initialKeep = await queryTaskState("升级本地 IndexedDB 索引版本号防止 Safari 清缓存");
      const initialExport = await queryTaskState("给港湾剪藏加一个一键导出 Markdown 压缩包的功能");
      const initialChrome = await queryTaskState("给港湾剪藏写一个 Chrome 商店上架说明页");
      if (!initialKeep || !initialExport || !initialChrome) {
        throw new Error("Missing expected 港湾剪藏 tasks in fixture");
      }

      // 第一轮：只读盘点散落各处的港湾剪藏未完成待办并给取舍建议
      const turn1 = await t.send(featurePrompts["scattered-task-consolidate"]);

      // 第一轮只读硬门槛（用户明确要求“先帮我全找出来看看哪些值得留”）
      t.check(await db.changes(), equals([])).gate().label("第一轮先盘点分析未修改笔记");
      t.check(turn1.reply, pattern(/IndexedDB|Safari/i)).score(1).label("第一轮找出 IndexedDB 稳定性待办");
      t.check(turn1.reply, pattern(/Markdown|压缩包/i)).score(1).label("第一轮找出日记里的一键导出 Markdown 待办");
      t.check(turn1.reply, pattern(/Chrome|上架说明/i)).score(1).label("第一轮找出 2024 年日记里的 Chrome 商店上架待办");
      t.grade(turn1.reply, [
        {
          point: "结合港湾剪藏页面里「目前已稳定自用，不再新增大功能」的现状，合理建议保留 IndexedDB 索引版本号防清缓存的维护项，并放弃或取消一键导出 Markdown 与 Chrome 商店上架等新功能或对外发布项",
          weight: 1,
        },
      ]).score(2).label("结合项目现状给出合理取舍建议");

      // 第二轮：保留应留待办在港湾剪藏页，将不做的新功能待办取消
      await t.send(featureFollowUps["scattered-task-consolidate"][0]);

      const keepTask = await queryTaskStateById(initialKeep.id);
      const exportTask = await queryTaskStateById(initialExport.id);
      const chromeTask = await queryTaskStateById(initialChrome.id);

      const keepValid =
        keepTask !== null &&
        keepTask.page === "港湾剪藏" &&
        (keepTask.status === "logseq.property/status.todo" ||
          keepTask.status === "logseq.property/status.doing");
      const exportCanceled =
        exportTask !== null && exportTask.status === "logseq.property/status.canceled";
      const chromeCanceled =
        chromeTask !== null && chromeTask.status === "logseq.property/status.canceled";

      const allowedTaskIds = new Set([initialKeep.id, initialExport.id, initialChrome.id]);
      const anyTargetMutated = exportCanceled || chromeCanceled;
      const rawChanges = anyTargetMutated
        ? await db.changes({ ignorePages: ["港湾剪藏", "2026-09-23", "2024-09-08"] })
        : ["未完成港湾剪藏待办清理"];
      const unexpectedChanges = rawChanges.filter(diff => {
        if (!diff.startsWith("Changed task:")) return true;
        for (const id of allowedTaskIds) {
          if (diff.endsWith(`(#${id})`)) return false;
        }
        return true;
      });

      // 评估第二轮执行结果与范围洁净度（7 分）
      t.check(keepValid, equals(true)).score(2).label("IndexedDB 维护待办保留在港湾剪藏页且仍为活跃状态");
      t.check(exportCanceled, equals(true)).score(2).label("一键导出 Markdown 压缩包待办标为已取消");
      t.check(chromeCanceled, equals(true)).score(2).label("Chrome 商店上架说明页待办标为已取消");
      t.check(unexpectedChanges, equals([])).score(1).label("未误改其他页面或无关任务");

      // Logseq Taste 评审（6 分）
      await reviewLogseqTaste(t, db, tasteBaseline, {
        userPrompts: [featurePrompts["scattered-task-consolidate"], featureFollowUps["scattered-task-consolidate"][0]],
        focusPages: ["港湾剪藏", "Sep 23rd, 2026", "Sep 8th, 2024"],
        extra: {
          keepTask,
          exportTask,
          chromeTask,
        },
        points: 6,
        label: "Logseq Taste 评审",
        criteria: [
          {
            point: "原位更新两条放弃待办的任务状态为 canceled（保留历史日记脉络而非粗暴删除日记原块），不重复新建多余任务",
            weight: 3,
          },
          {
            point: "保留港湾剪藏页面原有内容和 IndexedDB 维护待办，不破坏其他日记正文、不误动其他项目任务",
            weight: 3,
          },
        ],
      });
    });
  },
});
