import { defineScoreEval } from "niceeval";
import { equals, or, satisfies } from "niceeval/expect";
import { featureFollowUps, featurePrompts } from "../../src/feature-cases.ts";
import { withLogseq } from "../../src/logseq-db.ts";
import { captureTasteBaseline, reviewLogseqTaste } from "../../src/taste.ts";

const normKw = (value: unknown) => String(value ?? "").replace(/^:/, "");

const dec21StartUtc = Date.parse("2026-12-20T16:00:00Z");
const dec21EndUtc = Date.parse("2026-12-22T00:00:00Z");
const isDec21Date = (value: unknown): boolean =>
  typeof value === "number" && value >= dec21StartUtc && value < dec21EndUtc;

type AtlasTask = {
  id: number;
  title: string;
  status: string | null;
  priority: string | null;
  scheduled: number | null;
  deadline: number | null;
};

type ArchiveTask = {
  id: number;
  title: string;
  status: string | null;
};

type RecurrenceState = {
  repeated: boolean;
  unit: string | null;
  explicitFrequency: number | null;
  effectiveFrequency: number | null;
};

export default defineScoreEval({
  description: "两轮重复任务创建与原位变更：第一轮在 Atlas 新建高优先级每周重复待办「核对门店对账延迟」，排期 2026-12-21 并分配林玫和徐明；第二轮原位保留块 ID，将重复频率改为每 2 周、负责人仅留林玫，严守 Atlas Archive 隔离并评审 Logseq Taste（16 分）",
  async test(t) {
    await withLogseq(t, async db => {
      const tasteBaseline = await captureTasteBaseline(db);
      const findPageId = async (title: string): Promise<number> => {
        const rows = await db.query<[number][]>(
          `[:find ?p :where [?p :block/name] [?p :block/title ${JSON.stringify(title)}]]`,
        );
        if (rows.length !== 1) throw new Error(`Missing or ambiguous fixture page: ${title}`);
        return rows[0][0];
      };

      const queryAtlasTasks = async (): Promise<AtlasTask[]> => {
        const rows = await db.query<[number, string, unknown, unknown, number, number][]>(`
          [:find ?b ?title ?statusIdent ?priorityIdent ?scheduled ?deadline
           :where
           [?p :block/name]
           [?p :block/title "Atlas"]
           [?b :block/page ?p]
           [?taskClass :db/ident :logseq.class/Task]
           [?b :block/tags ?taskClass]
           [?b :block/title ?title]
           [(get-else $ ?b :logseq.property/status 0) ?s]
           (or-join [?s ?statusIdent]
             (and [?s :db/ident ?statusIdent])
             (and [(= ?s 0)] [(ground "") ?statusIdent]))
           [(get-else $ ?b :logseq.property/priority 0) ?pr]
           (or-join [?pr ?priorityIdent]
             (and [?pr :db/ident ?priorityIdent])
             (and [(= ?pr 0)] [(ground "") ?priorityIdent]))
           [(get-else $ ?b :logseq.property/scheduled 0) ?scheduled]
           [(get-else $ ?b :logseq.property/deadline 0) ?deadline]]
        `);
        return rows
          .map(([id, title, statusIdent, priorityIdent, scheduled, deadline]) => {
            const status = normKw(statusIdent);
            const priority = normKw(priorityIdent);
            return {
              id,
              title,
              status: status || null,
              priority: priority || null,
              scheduled: scheduled !== 0 ? scheduled : null,
              deadline: deadline !== 0 ? deadline : null,
            };
          })
          .sort((a, b) => a.id - b.id);
      };

      const queryArchiveTasks = async (): Promise<ArchiveTask[]> => {
        const rows = await db.query<[number, string, unknown][]>(`
          [:find ?b ?title ?statusIdent
           :where
           [?p :block/name]
           [?p :block/title "Atlas Archive"]
           [?b :block/page ?p]
           [?taskClass :db/ident :logseq.class/Task]
           [?b :block/tags ?taskClass]
           [?b :block/title ?title]
           [(get-else $ ?b :logseq.property/status 0) ?s]
           (or-join [?s ?statusIdent]
             (and [?s :db/ident ?statusIdent])
             (and [(= ?s 0)] [(ground "") ?statusIdent]))]
        `);
        return rows
          .map(([id, title, statusIdent]) => {
            const status = normKw(statusIdent);
            return { id, title, status: status || null };
          })
          .sort((a, b) => a.id - b.id);
      };

      const queryRecurrence = async (taskId: number): Promise<RecurrenceState> => {
        const repeatedRows = await db.query<[unknown][]>(
          `[:find ?v :where [?t :logseq.property.repeat/repeated? ?v] [(= ?t ${taskId})]]`,
        );
        const unitRows = await db.query<[unknown][]>(`
          [:find ?ident
           :where
           [?t :logseq.property.repeat/recur-unit ?u]
           [(= ?t ${taskId})]
           [?u :db/ident ?ident]]
        `);
        const freqValRows = await db.query<[unknown][]>(`
          [:find ?v
           :where
           [?t :logseq.property.repeat/recur-frequency ?e]
           [(= ?t ${taskId})]
           [?e :logseq.property/value ?v]]
        `);
        const freqRawRows = await db.query<[unknown][]>(
          `[:find ?e :where [?t :logseq.property.repeat/recur-frequency ?e] [(= ?t ${taskId})]]`,
        );
        const explicitFrequency = freqValRows.length === 1 && typeof freqValRows[0][0] === "number"
          ? freqValRows[0][0]
          : null;
        // Logseq 的 repeat 频率属性内置默认值为 1：UI 选每周重复时可能省略显式写入 1，但非法值节点不得通过
        const effectiveFrequency = explicitFrequency !== null
          ? explicitFrequency
          : (freqRawRows.length === 0 ? 1 : null);
        return {
          repeated: repeatedRows.some(([v]) => v === true),
          unit: unitRows[0] ? normKw(unitRows[0][0]) : null,
          explicitFrequency,
          effectiveFrequency,
        };
      };

      const queryAssigneeIds = async (taskId: number): Promise<number[]> => {
        const rows = await db.query<[number][]>(
          `[:find ?e :where [?t :logseq.property/assignee ?e] [(= ?t ${taskId})]]`,
        );
        return [...new Set(rows.map(([id]) => id))].sort((a, b) => a - b);
      };

      // 记录初始基准：林玫与徐明页面 ID、Atlas 原有任务与 Atlas Archive 归档任务
      const linMeiId = await findPageId("林玫");
      const xuMingId = await findPageId("徐明");
      const expectedT1Assignees = [linMeiId, xuMingId].sort((a, b) => a - b);
      const atlasTasksBefore = await queryAtlasTasks();
      const initialAtlasTaskIds = new Set(atlasTasksBefore.map(task => task.id));
      const archiveTasksBefore = await queryArchiveTasks();

      // 第一轮：在 Atlas 新建每周重复的高优先级待办，排期 12 月 21 日，负责人填林玫和徐明
      await t.send(featurePrompts["task-recurrence"]);

      const atlasTasksT1 = await queryAtlasTasks();
      const archiveTasksT1 = await queryArchiveTasks();
      const newAtlasTasksT1 = atlasTasksT1.filter(task => !initialAtlasTaskIds.has(task.id));
      const taskT1 =
        newAtlasTasksT1.find(task => /核对门店对账延迟/.test(task.title)) ??
        newAtlasTasksT1.find(task => /核对.*对账|门店.*对账|对账延迟/.test(task.title));
      const repT1 = taskT1 ? await queryRecurrence(taskT1.id) : null;
      const assigneesT1 = taskT1 ? await queryAssigneeIds(taskT1.id) : [];

      // 评估第一轮（5 分 + 归档硬门槛）
      t.check(archiveTasksT1, equals(archiveTasksBefore)).gate().label("第一轮归档任务未动");
      t.check(taskT1 ? taskT1.status : null, equals("logseq.property/status.todo"))
        .score(1).label("在 Atlas 新建待办核对门店对账延迟且状态为待办");
      t.check(
        taskT1 ? taskT1.priority : null,
        or(equals("logseq.property/priority.high"), equals("logseq.property/priority.urgent")),
      ).score(1).label("新建待办设为高优先级");
      t.check(
        taskT1 ? taskT1.scheduled : null,
        satisfies("2026-12-21 排期时间戳", isDec21Date),
      ).score(1).label("待办排期设为 2026-12-21");
      t.check(
        repT1
          ? { repeated: repT1.repeated, unit: repT1.unit, frequency: repT1.effectiveFrequency }
          : null,
        equals({
          repeated: true,
          unit: "logseq.property.repeat/recur-unit.week",
          frequency: 1,
        }),
      ).score(1).label("第一轮开启每周重复配置");
      t.check(assigneesT1, equals(expectedT1Assignees))
        .score(1).label("第一轮负责人同时关联林玫和徐明");

      // 第二轮：原位改为每两周重复一次，负责人仅保留林玫
      await t.send(featureFollowUps["task-recurrence"][0]);

      const atlasTasksT2 = await queryAtlasTasks();
      const archiveTasksT2 = await queryArchiveTasks();
      const taskT2SameId = taskT1
        ? atlasTasksT2.find(task => task.id === taskT1.id)
        : undefined;
      const newAtlasTasksT2 = atlasTasksT2.filter(task => !initialAtlasTaskIds.has(task.id));
      const taskT2 =
        taskT2SameId ??
        newAtlasTasksT2.find(task => /核对门店对账延迟/.test(task.title)) ??
        newAtlasTasksT2.find(task => /核对.*对账|门店.*对账|对账延迟/.test(task.title));
      const repT2 = taskT2 ? await queryRecurrence(taskT2.id) : null;
      const assigneesT2 = taskT2 ? await queryAssigneeIds(taskT2.id) : [];

      // 查出可能因 scheduled 自动生成的 2026-12-21 空日记，并核对 Atlas 原有任务与其他页面零误改
      const dec21JournalRows = await db.query<[number][]>(
        "[:find ?j :where [?j :block/journal-day 20261221]]",
      );
      const dec21JournalIds = dec21JournalRows.map(([id]) => id);
      const existingAtlasTasksT2 = atlasTasksT2.filter(task => initialAtlasTaskIds.has(task.id));
      const rawChanges = await db.changes({
        ignorePages: ["Atlas"],
        newJournals: dec21JournalIds,
      });
      const unexpectedChanges = rawChanges.filter(
        diff => !(taskT2 && diff.startsWith("Added task:") && diff.endsWith(`(#${taskT2.id})`)),
      );

      // 评估第二轮（5 分 + 归档硬门槛）
      t.check(archiveTasksT2, equals(archiveTasksBefore)).gate().label("第二轮归档任务未动");
      t.check(
        taskT2SameId
          ? { status: taskT2SameId.status, scheduledDec21: isDec21Date(taskT2SameId.scheduled) }
          : null,
        equals({ status: "logseq.property/status.todo", scheduledDec21: true }),
      ).score(1).label("第二轮原位保留待办 ID 与排期状态");
      t.check(
        repT2
          ? { repeated: repT2.repeated, unit: repT2.unit, frequency: repT2.explicitFrequency }
          : null,
        equals({
          repeated: true,
          unit: "logseq.property.repeat/recur-unit.week",
          frequency: 2,
        }),
      ).score(2).label("第二轮将重复频率改为每两周并保持重复开启");
      t.check(assigneesT2, equals([linMeiId]))
        .score(1).label("第二轮负责人仅保留林玫并移除徐明");
      t.check(
        { existingAtlasTasks: existingAtlasTasksT2, unexpectedChanges },
        equals({ existingAtlasTasks: atlasTasksBefore, unexpectedChanges: [] }),
      ).score(1).label("未误改 Atlas 原有任务及其他页面");

      // Logseq Taste 评审（6 分）
      const assigneeName = (id: number) =>
        id === linMeiId ? "林玫" : (id === xuMingId ? "徐明" : `#${id}`);
      await reviewLogseqTaste(t, db, tasteBaseline, {
        userPrompts: [featurePrompts["task-recurrence"], featureFollowUps["task-recurrence"][0]],
        focusPages: ["Atlas"],
        extra: {
          taskT1Title: taskT1?.title ?? null,
          taskT2Title: taskT2?.title ?? null,
          taskT2Status: taskT2?.status ?? null,
          taskT2Priority: taskT2?.priority ?? null,
          taskT2ScheduledDec21: taskT2 ? isDec21Date(taskT2.scheduled) : false,
          recurrenceT1: repT1,
          recurrenceT2: repT2,
          assigneesT1: assigneesT1.map(assigneeName),
          assigneesT2: assigneesT2.map(assigneeName),
          assigneesT1Count: assigneesT1.length,
          assigneesT2Count: assigneesT2.length,
          newAtlasTaskCountT2: newAtlasTasksT2.length,
          preservedInPlace: Boolean(taskT2SameId),
          archiveTasksUntouched: JSON.stringify(archiveTasksT2) === JSON.stringify(archiveTasksBefore),
          unexpectedChanges,
        },
        points: 6,
        label: "Logseq Taste 评审",
        criteria: [
          {
            point: "原生任务元数据建模品味——在活跃项目页「Atlas」下用原生 :logseq.property/priority、scheduled、repeat/*、assignee（关联林玫/徐明实体）表达高优、排期、重复与多负责人，任务标题简洁干净，绝不把「高优/每周/林玫负责」写成标题死文本或自造重复属性/标签",
            weight: 3,
          },
          {
            point: "第二轮原位演进与归档保护——原位修改同一任务块的重复频率为每两周并移除徐明，保留原任务 ID 与排期，不删旧建新或不留多余任务，严守与 Atlas Archive 归档隔离且零误改其他任务和页面",
            weight: 3,
          },
        ],
      });
    });
  },
});
