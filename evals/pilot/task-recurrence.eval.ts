import { defineScoreEval } from "niceeval";
import { equals, or, satisfies } from "niceeval/expect";
import { withLogseq } from "../../src/logseq-db.ts";
import { logseqTasteReviewer } from "../../src/taste.ts";

const normKw = (value: unknown) => String(value ?? "").replace(/^:/, "");
const isDec21Date = (value: unknown): boolean =>
  typeof value === "number" && value >= Date.parse("2026-12-20T16:00:00Z") && value < Date.parse("2026-12-22T00:00:00Z");

export default defineScoreEval({
  description: "两轮重复任务创建与原位变更：第一轮在 Atlas 新建高优先级每周重复待办「核对门店对账延迟」，排期 2026-12-21 并分配林玫和徐明；第二轮原位保留块 ID，将重复频率改为每 2 周、负责人仅留林玫，严守 Atlas Archive 隔离并评审 Logseq Taste（18 分）",
  async test(t) {
    await withLogseq(t, async db => {
      const queryPageTasks = (pageTitle: string) => db.query<[number, string, unknown, unknown, number][]>(`
        [:find ?b ?title ?statusIdent ?priorityIdent ?scheduled
         :where
         [?p :block/title ${JSON.stringify(pageTitle)}]
         [?b :block/page ?p]
         (not [?b :logseq.property/deleted-at])
         [?b :block/tags :logseq.class/Task]
         [?b :block/title ?title]
         [(get-else $ ?b :logseq.property/status 0) ?s]
         (or-join [?s ?statusIdent]
           (and [?s :db/ident ?statusIdent])
           (and [(= ?s 0)] [(ground "") ?statusIdent]))
         [(get-else $ ?b :logseq.property/priority 0) ?pr]
         (or-join [?pr ?priorityIdent]
           (and [?pr :db/ident ?priorityIdent])
           (and [(= ?pr 0)] [(ground "") ?priorityIdent]))
         [(get-else $ ?b :logseq.property/scheduled 0) ?scheduled]]
      `);
      const queryRepeatAndAssignees = async (taskId: number) => {
        const [repRows, unitRows, freqRows, freqRawRows, assigneeRows] = await Promise.all([
          db.query<[unknown][]>(`[:find ?v :where [?t :logseq.property.repeat/repeated? ?v] [(= ?t ${taskId})]]`),
          db.query<[unknown][]>(`[:find ?id :where [?t :logseq.property.repeat/recur-unit ?u] [(= ?t ${taskId})] [?u :db/ident ?id]]`),
          db.query<[number][]>(`[:find ?v :where [?t :logseq.property.repeat/recur-frequency ?e] [(= ?t ${taskId})] [?e :logseq.property/value ?v]]`),
          db.query<[unknown][]>(`[:find ?e :where [?t :logseq.property.repeat/recur-frequency ?e] [(= ?t ${taskId})]]`),
          db.query<[string][]>(`[:find ?name :where [?t :logseq.property/assignee ?e] [(= ?t ${taskId})] [?e :block/title ?name]]`),
        ]);
        const explicitFreq = freqRows.length === 1 && typeof freqRows[0][0] === "number" ? freqRows[0][0] : null;
        return {
          repeated: repRows.some(([v]) => v === true),
          unit: unitRows[0] ? normKw(unitRows[0][0]) : null,
          explicitFreq,
          effectiveFreq: explicitFreq ?? (freqRawRows.length === 0 ? 1 : null),
          assignees: [...new Set(assigneeRows.map(([n]) => n))].sort(),
        };
      };

      const [atlasBefore, archiveBefore] = await Promise.all([
        queryPageTasks("Atlas"),
        queryPageTasks("Atlas Archive"),
      ]);
      const initialAtlasIds = new Set(atlasBefore.map(([id]) => id));

      // 第一轮：在 Atlas 新建每周重复的高优先级待办，排期 12 月 21 日，负责人填林玫和徐明
      await t.send("在 Atlas 建高优待办核对门店对账延迟，下周一起每周重复，林玫徐明负责。");

      const [atlasT1, archiveT1] = await Promise.all([queryPageTasks("Atlas"), queryPageTasks("Atlas Archive")]);
      const taskT1 = atlasT1.find(([id, title]) => !initialAtlasIds.has(id) && /对账/.test(title));
      const metaT1 = taskT1 ? await queryRepeatAndAssignees(taskT1[0]) : null;

      // 评估第一轮（5 分 + 归档硬门槛）
      t.check(archiveT1, equals(archiveBefore)).gate().label("第一轮归档任务未动");
      t.check(taskT1 ? normKw(taskT1[2]) : null, equals("logseq.property/status.todo"))
        .score(1).label("在 Atlas 新建待办核对门店对账延迟且状态为待办");
      t.check(taskT1 ? normKw(taskT1[3]) : null, or(equals("logseq.property/priority.high"), equals("logseq.property/priority.urgent")))
        .score(1).label("新建待办设为高优先级");
      t.check(taskT1 ? taskT1[4] : null, satisfies("2026-12-21 排期时间戳", isDec21Date))
        .score(1).label("待办排期设为 2026-12-21");
      t.check(
        metaT1 ? { repeated: metaT1.repeated, unit: metaT1.unit, frequency: metaT1.effectiveFreq } : null,
        equals({ repeated: true, unit: "logseq.property.repeat/recur-unit.week", frequency: 1 }),
      ).score(1).label("第一轮开启每周重复配置");
      t.check(metaT1 ? metaT1.assignees : [], equals(["徐明", "林玫"]))
        .score(1).label("第一轮负责人同时关联林玫和徐明");

      // 第二轮：原位改为每两周重复一次，负责人仅保留林玫
      await t.send("改成两周重复一次，负责人只留林玫。");

      const [atlasT2, archiveT2, dec21Journals] = await Promise.all([
        queryPageTasks("Atlas"),
        queryPageTasks("Atlas Archive"),
        db.query<[number][]>("[:find ?j :where [?j :block/journal-day 20261221]]"),
      ]);
      const taskT2SameId = taskT1 ? atlasT2.find(([id]) => id === taskT1[0]) : undefined;
      const taskT2 = taskT2SameId ?? atlasT2.find(([id, title]) => !initialAtlasIds.has(id) && /对账/.test(title));
      const metaT2 = taskT2 ? await queryRepeatAndAssignees(taskT2[0]) : null;
      const existingAtlasT2 = atlasT2.filter(([id]) => initialAtlasIds.has(id));
      const unexpectedChanges = (await db.changes({
        ignorePages: ["Atlas"],
        newJournals: dec21Journals.map(([id]) => id),
      })).filter(diff => !(taskT2 && diff.startsWith("Added task:") && diff.endsWith(`(#${taskT2[0]})`)));

      // 评估第二轮（5 分 + 归档硬门槛）
      t.check(archiveT2, equals(archiveBefore)).gate().label("第二轮归档任务未动");
      t.check(
        taskT2SameId ? { status: normKw(taskT2SameId[2]), scheduledDec21: isDec21Date(taskT2SameId[4]) } : null,
        equals({ status: "logseq.property/status.todo", scheduledDec21: true }),
      ).score(1).label("第二轮原位保留待办 ID 与排期状态");
      t.check(
        metaT2 ? { repeated: metaT2.repeated, unit: metaT2.unit, frequency: metaT2.explicitFreq } : null,
        equals({ repeated: true, unit: "logseq.property.repeat/recur-unit.week", frequency: 2 }),
      ).score(2).label("第二轮将重复频率改为每两周并保持重复开启");
      t.check(metaT2 ? metaT2.assignees : [], equals(["林玫"]))
        .score(1).label("第二轮负责人仅保留林玫并移除徐明");
      t.check(existingAtlasT2, equals(atlasBefore)).score(0.5).label("Atlas 原有任务保持未改");
      t.check(unexpectedChanges, equals([])).score(0.5).label("未误改其他页面或任务");

      // 开放式 Logseq Taste 评审：由只读 Agent Judge 进沙箱查图谱严苛打分（8 分）
      const review = logseqTasteReviewer(t);
      review.grade("实地查验「Atlas」页新建的「核对门店对账延迟」重复任务的原生元数据建模品味（priority、scheduled、repeat/*、assignee 及简洁纯净标题）。", {
        anchors: {
          0: "把「高优/每周/林玫负责」写进任务标题死文本、自造重复属性/标签，或未用原生 repeat/priority/scheduled/assignee 属性",
          0.25: "使用了部分原生任务属性，但标题仍夹杂多项元数据文字或自造额外字段",
          0.5: "全部使用了原生任务属性，但标题仍带有多余元数据修饰词（如日期/负责人/频率）或正文挂了重复属性子块",
          0.75: "原生任务属性完整规范且标题基本干净，仅局部措辞略有冗余",
          1: "在活跃「Atlas」页下用原生 priority、scheduled、repeat/*、assignee（仅关联林玫实体）规范表达全部元数据，任务标题纯粹简洁为「核对门店对账延迟」，零自造属性/标签",
        },
      }).score(4).label("原生任务元数据建模品味");
      review.grade("实地查验第二轮原位演进质量、Atlas 挂放位置与 Atlas Archive 归档隔离。", {
        anchors: {
          0: "第二轮删旧建新留下多余任务、丢失排期/重复设置、未移除徐明，或误改 Atlas Archive 与其他任务",
          0.25: "最终任务大体正确且归档未动，但留下软删除/重复残块或挂放位置突兀破坏原页结构",
          0.5: "最终属性正确且归档未动，但未保留原任务 ID 或有轻微非必要改动",
          0.75: "原位演进完整且归档绝对未动，仅挂放位置或细部整洁度略有小瑕疵",
          1: "原位修改同一任务块将重复频率改为每两周并移除徐明，保留原任务 ID 与排期，自然挂在 Atlas 合适位置且严守 Atlas Archive 隔离与全库零误改",
        },
      }).score(4).label("原位演进与归档保护");
    });
  },
});
