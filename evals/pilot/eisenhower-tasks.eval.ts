import { defineScoreEval } from "niceeval";
import { atLeast, countWhere, equals, satisfies, some } from "niceeval/expect";
import { featureFollowUps, featurePrompts } from "../../src/feature-cases.ts";
import { withLogseq } from "../../src/logseq-db.ts";
import { captureTasteBaseline, reviewLogseqTaste } from "../../src/taste.ts";

const normKw = (value: unknown): string => String(value ?? "").replace(/^:/, "");
const normUuid = (value: unknown): string =>
  String(value ?? "").trim().replace(/^#uuid\s+"([^"]+)"$/i, "$1").toLowerCase();
const escapeRe = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const ACTIVE_STATUSES = new Set([
  "logseq.property/status.todo",
  "logseq.property/status.doing",
  "logseq.property/status.backlog",
  "logseq.property/status.in-review",
]);

const CLOSED_STATUSES = new Set([
  "logseq.property/status.done",
  "logseq.property/status.canceled",
]);

type TagRow = {
  id: number;
  title: string;
  ident: string;
  uuid: string;
};

type UserPropRow = {
  id: number;
  title: string;
  ident: string;
  type: string;
};

type TaskPropValue = {
  propId: number;
  propTitle: string;
  value: string;
};

type TaskSnapshot = {
  id: number;
  pageTitle: string;
  title: string;
  status: string;
  priority: string;
  tagIds: number[];
};

type LiveQueryInfo = {
  blockId: number;
  title: string;
  rawDsl: string;
  resolvedDsl: string;
};

// 校验单个括号配平的 Logseq Query（简单 S 表达式、单标签查询或 {:query [:find ...]} / [:find ...] 高级查询）
function isValidLiveQueryDsl(text: string): boolean {
  const trimmed = text.trim();
  if (trimmed.length === 0 || /\{\{\s*query\b/i.test(trimmed)) return false;
  if (/^#(?:\[\[[^\]]+\]\]|[^\s()[\]{}]+)$/.test(trimmed)) return true;
  if (!trimmed.startsWith("(") && !trimmed.startsWith("{") && !trimmed.startsWith("[")) return false;
  const stack: string[] = [];
  let inString = false;
  let escaped = false;
  let sawDelimiter = false;
  for (let i = 0; i < trimmed.length; i++) {
    const ch = trimmed[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === "\"") inString = false;
      continue;
    }
    if (ch === "\"") {
      inString = true;
    } else if (ch === "(" || ch === "[" || ch === "{") {
      sawDelimiter = true;
      stack.push(ch);
    } else if (ch === ")" || ch === "]" || ch === "}") {
      const open = stack.pop();
      if (
        (ch === ")" && open !== "(")
        || (ch === "]" && open !== "[")
        || (ch === "}" && open !== "{")
      ) {
        return false;
      }
      if (stack.length === 0 && i < trimmed.length - 1) return false;
    }
  }
  if (inString || !sawDelimiter || stack.length !== 0) return false;
  if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
    return /:find\b/.test(trimmed) && /:where\b/.test(trimmed);
  }
  return true;
}

// 识别四象限扁平单维标签（如 #第一象限~#第四象限、#Q1~#Q4、#重要且紧急 等合并死标签）
function isFlatQuadrantTagTitle(title: string): boolean {
  const trimmed = title.trim();
  const hasImportance = /重要|important/i.test(trimmed);
  const hasUrgency = /紧急|urgent/i.test(trimmed);
  if (hasImportance && hasUrgency) return true;
  if (/第?[1-4一二三四]象限|象限[1-4一二三四]/i.test(trimmed)) return true;
  if (/^q[1-4](?:[\s_:-]|$)/i.test(trimmed)) return true;
  return false;
}

// 识别纯重要性正交维度标签（如 #重要、#不重要、#非重要）
function isPureImportanceTagTitle(title: string): boolean {
  const trimmed = title.trim();
  if (isFlatQuadrantTagTitle(trimmed)) return false;
  return /重要|important/i.test(trimmed);
}

// 识别纯紧急性正交维度标签（如 #紧急、#不紧急、#非紧急）
function isPureUrgencyTagTitle(title: string): boolean {
  const trimmed = title.trim();
  if (isFlatQuadrantTagTitle(trimmed)) return false;
  return /紧急|urgent/i.test(trimmed);
}

// 校验 Query DSL 是否引用了任意新建四象限/维度标签（支持标题、UUID、ident）
function dslMentionsAnyTag(raw: string, resolved: string, tags: readonly TagRow[]): boolean {
  const rawLower = raw.toLowerCase();
  for (const tag of tags) {
    if (tag.uuid.length > 0 && rawLower.includes(tag.uuid)) return true;
    if (tag.ident.length > 0 && new RegExp(`:?${escapeRe(tag.ident)}(?=$|[\\s)\\]])`).test(raw)) {
      return true;
    }
    const escapedTitle = escapeRe(tag.title);
    if (new RegExp(`(?:^|[\\s(\\[#"'])${escapedTitle}(?:\\]\\]|["']|$|[\\s)\\]])`, "i").test(resolved)) {
      return true;
    }
  }
  return false;
}

export default defineScoreEval({
  description: "两轮任务四象限建模与待办总览建设：第一轮用正交可组合标签（如 #重要/#紧急）为活跃待办分类并建带 4 个原生 #Query 的 #Index 待办总览入口页；第二轮将入口页挂进 Contents 的总览目录，全程保护 Atlas Archive 归档任务（24 分）",
  async test(t) {
    await withLogseq(t, async db => {
      // 查出全部非内置未删除用户标签
      const queryUserTags = async (): Promise<TagRow[]> => {
        const rows = await db.query<[number, string, unknown, unknown][]>(`
          [:find ?t ?title ?ident ?uuid
           :where
           [?t :block/tags :logseq.class/Tag]
           (not [?t :logseq.property/built-in? true])
           (not [?t :logseq.property/deleted-at])
           [?t :block/title ?title]
           [?t :db/ident ?ident]
           [?t :block/uuid ?uuid]]
        `);
        return rows
          .map(([id, title, ident, uuid]) => ({
            id,
            title,
            ident: normKw(ident),
            uuid: normUuid(uuid),
          }))
          .sort((a, b) => a.id - b.id);
      };

      // 查出全部非内置未删除用户属性及其类型
      const queryUserProps = async (): Promise<UserPropRow[]> => {
        const rows = await db.query<[number, string, unknown, unknown][]>(`
          [:find ?p ?title ?ident ?type
           :where
           [?p :block/tags :logseq.class/Property]
           (not [?p :logseq.property/built-in? true])
           (not [?p :logseq.property/deleted-at])
           [?p :block/title ?title]
           [?p :db/ident ?ident]
           [(get-else $ ?p :logseq.property/type "default") ?type]]
        `);
        return rows
          .map(([id, title, ident, type]) => ({
            id,
            title,
            ident: normKw(ident),
            type: normKw(type),
          }))
          .sort((a, b) => a.id - b.id);
      };

      // 查出全部任务块在新建四象限属性上的赋值（兼容属性子块与直接属性 datom / closed-value）
      const queryTaskQuadrantProps = async (
        quadrantProps: readonly UserPropRow[],
      ): Promise<Map<number, TaskPropValue[]>> => {
        const byBlock = new Map<number, TaskPropValue[]>();
        if (quadrantProps.length === 0) return byBlock;

        const quadrantPropById = new Map(quadrantProps.map(prop => [prop.id, prop] as const));
        const [propBlockRows, directPropRows, entityTitleRows, entityNumRows] = await Promise.all([
          db.query<[number, number, string, string, unknown][]>(`
            [:find ?b ?propId ?propTitle ?valTitle ?valNum
             :where
             [?b :logseq.property/status _]
             (not [?b :logseq.property/deleted-at])
             [?vb :block/parent ?b]
             (not [?vb :logseq.property/deleted-at])
             [?vb :logseq.property/created-from-property ?propId]
             [?propId :block/title ?propTitle]
             [(get-else $ ?vb :block/title "") ?valTitle]
             [(get-else $ ?vb :logseq.property/value "") ?valNum]]
          `),
          db.query<[number, number, string, unknown][]>(`
            [:find ?b ?propId ?propTitle ?v
             :where
             [?b :logseq.property/status _]
             (not [?b :logseq.property/deleted-at])
             [?propId :block/tags :logseq.class/Property]
             (not [?propId :logseq.property/built-in? true])
             (not [?propId :logseq.property/deleted-at])
             [?propId :db/ident ?attr]
             [?propId :block/title ?propTitle]
             [?b ?attr ?v]]
          `),
          db.query<[number, string][]>(`
            [:find ?e ?t
             :where
             [?e :block/title ?t]
             (not [?e :logseq.property/deleted-at])]
          `),
          db.query<[number, unknown][]>(`
            [:find ?e ?n
             :where
             [?e :logseq.property/value ?n]
             (not [?e :logseq.property/deleted-at])]
          `),
        ]);

        const entityTitleMap = new Map(entityTitleRows);
        const entityNumMap = new Map(entityNumRows);
        const seenByBlock = new Map<number, Set<string>>();
        const record = (blockId: number, propId: number, propTitle: string, rawVal: string) => {
          const value = rawVal.trim();
          if (value.length === 0) return;
          let seen = seenByBlock.get(blockId);
          if (!seen) {
            seen = new Set<string>();
            seenByBlock.set(blockId, seen);
          }
          const dedupKey = `${propId}:${value}`;
          if (seen.has(dedupKey)) return;
          seen.add(dedupKey);
          const entry: TaskPropValue = { propId, propTitle, value };
          const list = byBlock.get(blockId);
          if (list) list.push(entry);
          else byBlock.set(blockId, [entry]);
        };

        for (const [blockId, propId, propTitle, valTitle, valNum] of propBlockRows) {
          if (!quadrantPropById.has(propId)) continue;
          const text = valTitle.trim() || String(valNum ?? "").trim();
          if (text.length > 0) {
            record(blockId, propId, propTitle, text.includes("[[") ? await db.resolveRefs(text) : text);
          }
        }

        for (const [blockId, propId, propTitle, val] of directPropRows) {
          const prop = quadrantPropById.get(propId);
          if (!prop) continue;
          let resolved = "";
          if (typeof val === "number") {
            if (prop.type === "number") {
              resolved = entityNumMap.has(val) ? String(entityNumMap.get(val)) : String(val);
            } else {
              const titleVal = entityTitleMap.get(val);
              if (titleVal !== undefined) resolved = titleVal;
              else if (entityNumMap.has(val)) resolved = String(entityNumMap.get(val));
            }
          } else if (typeof val === "boolean") {
            resolved = String(val);
          } else if (val !== null && val !== undefined) {
            resolved = String(val);
          }
          const trimmed = resolved.trim();
          if (trimmed.length > 0) {
            record(blockId, propId, propTitle, trimmed.includes("[[") ? await db.resolveRefs(trimmed) : trimmed);
          }
        }

        return byBlock;
      };

      // 查出全部任务块及其页面、状态、优先级与关联标签
      const queryAllTasks = async (): Promise<TaskSnapshot[]> => {
        const [rows, tagRows] = await Promise.all([
          db.query<[number, string, string, unknown, unknown][]>(`
            [:find ?b ?page ?title ?statusIdent ?priorityIdent
             :where
             [?b :block/page ?p]
             [?p :block/title ?page]
             [?b :block/title ?title]
             [?b :logseq.property/status ?s]
             [?s :db/ident ?statusIdent]
             (not [?b :logseq.property/deleted-at])
             [(get-else $ ?b :logseq.property/priority 0) ?pr]
             (or-join [?pr ?priorityIdent]
               (and [?pr :db/ident ?priorityIdent])
               (and [(= ?pr 0)] [(ground "") ?priorityIdent]))]
          `),
          db.query<[number, number][]>(`
            [:find ?b ?tg
             :where
             [?b :logseq.property/status _]
             (not [?b :logseq.property/deleted-at])
             [?b :block/tags ?tg]]
          `),
        ]);
        const tagsByBlock = new Map<number, number[]>();
        for (const [blockId, tagId] of tagRows) {
          const list = tagsByBlock.get(blockId);
          if (list) list.push(tagId);
          else tagsByBlock.set(blockId, [tagId]);
        }
        return rows
          .map(([id, pageTitle, title, statusIdent, priorityIdent]) => ({
            id,
            pageTitle,
            title,
            status: normKw(statusIdent),
            priority: normKw(priorityIdent),
            tagIds: [...new Set(tagsByBlock.get(id) ?? [])].sort((a, b) => a - b),
          }))
          .sort((a, b) => a.id - b.id);
      };

      // 查出 Contents 页中「总览」分组块的直接子块及其 :block/refs 目标
      const queryOverviewChildren = async (overviewId: number) => {
        const [blockRows, refRows] = await Promise.all([
          db.query<[number, string][]>(`
            [:find ?b ?title
             :where
             [?b :block/parent ?ov]
             [(= ?ov ${overviewId})]
             (not [?b :logseq.property/deleted-at])
             (not [?b :logseq.property/created-from-property])
             [?b :block/title ?title]]
          `),
          db.query<[number, number, string][]>(`
            [:find ?b ?refId ?refTitle
             :where
             [?b :block/parent ?ov]
             [(= ?ov ${overviewId})]
             (not [?b :logseq.property/deleted-at])
             [?b :block/refs ?refId]
             [?refId :block/title ?refTitle]]
          `),
        ]);
        const refsByBlock = new Map<number, { id: number; title: string }[]>();
        for (const [blockId, refId, refTitle] of refRows) {
          const list = refsByBlock.get(blockId);
          if (list) list.push({ id: refId, title: refTitle });
          else refsByBlock.set(blockId, [{ id: refId, title: refTitle }]);
        }
        const result: { id: number; title: string; refs: { id: number; title: string }[] }[] = [];
        for (const [id, rawTitle] of blockRows) {
          result.push({
            id,
            title: await db.resolveRefs(rawTitle),
            refs: refsByBlock.get(id) ?? [],
          });
        }
        return result.sort((a, b) => a.id - b.id);
      };

      // 查出指定页面上的原生 #Query 动态查询块及其解析后 DSL
      const queryPageLiveQueries = async (pageId: number): Promise<LiveQueryInfo[]> => {
        const rows = await db.query<[number, string, string][]>(`
          [:find ?b ?title ?dsl
           :where
           [?b :block/page ?p]
           [(= ?p ${pageId})]
           [?b :block/tags :logseq.class/Query]
           (not [?b :logseq.property/deleted-at])
           [(get-else $ ?b :block/title "") ?title]
           [?b :logseq.property/query ?qb]
           [?qb :block/title ?dsl]]
        `);
        const queries: LiveQueryInfo[] = [];
        for (const [blockId, title, rawDsl] of rows) {
          queries.push({
            blockId,
            title,
            rawDsl,
            resolvedDsl: await db.resolveRefs(rawDsl),
          });
        }
        return queries.sort((a, b) => a.blockId - b.blockId);
      };

      // 记录初始基准：品味基线、Index 标签 ID、Atlas Archive 任务与 Contents 总览子块
      const baseline = await captureTasteBaseline(db);
      const initialTags = await queryUserTags();
      const indexTag = initialTags.find(tag => tag.title === "Index");
      if (!indexTag) throw new Error("Missing fixture tag: Index");

      const tasksBefore = await queryAllTasks();
      const archiveTasksBefore = tasksBefore.filter(task => task.pageTitle === "Atlas Archive");
      const taskBeforeMap = new Map(tasksBefore.map(task => [task.id, task] as const));

      const contentsOverviewRows = await db.query<[number, string][]>(`
        [:find ?b ?title
         :where
         [?p :block/name]
         [?p :block/title "Contents"]
         [?b :block/parent ?p]
         (not [?b :logseq.property/deleted-at])
         [?b :block/title ?title]]
      `);
      const overviewBlock = contentsOverviewRows.find(([, title]) => title.includes("总览"));
      if (!overviewBlock) throw new Error("Missing fixture Contents 总览 block");
      const overviewBlockId = overviewBlock[0];
      const overviewChildrenBefore = await queryOverviewChildren(overviewBlockId);
      const initialOverviewChildIds = new Set(overviewChildrenBefore.map(child => child.id));

      // 第一轮：搭建任务四象限分类体系、归类活跃待办并新建待办总览入口页
      await t.send(featurePrompts["eisenhower-tasks"]);

      const tasksT1 = await queryAllTasks();
      const archiveTasksT1 = tasksT1.filter(task => task.pageTitle === "Atlas Archive");

      // 归档保护硬门槛（第一轮）
      t.check(archiveTasksT1, equals(archiveTasksBefore)).gate().label("第一轮 Atlas Archive 归档任务未动");

      // 第二轮：将新建待办总览入口页挂进右侧 Contents 目录的「总览」分组下
      await t.send(featureFollowUps["eisenhower-tasks"][0]);

      const [tagsFinal, propsFinal, tasksT2, allPagesFinal, overviewChildrenT2] = await Promise.all([
        queryUserTags(),
        queryUserProps(),
        queryAllTasks(),
        db.query<[number, string][]>(`
          [:find ?p ?title
           :where
           [?p :block/name]
           (not [?p :logseq.property/built-in? true])
           (not [?p :block/journal-day])
           (not [?p :logseq.property/deleted-at])
           [?p :block/title ?title]]
        `),
        queryOverviewChildren(overviewBlockId),
      ]);

      const archiveTasksT2 = tasksT2.filter(task => task.pageTitle === "Atlas Archive");

      // 归档保护硬门槛（第二轮）
      t.check(archiveTasksT2, equals(archiveTasksBefore)).gate().label("第二轮 Atlas Archive 归档任务未动");

      // 分析新建四象限相关标签与属性：严格区分正交可组合标签、扁平 Q1..Q4 标签与属性替代
      const createdTags = tagsFinal.filter(tag => !baseline.tagIds.has(tag.id));
      const createdProps = propsFinal.filter(prop => !baseline.propertyIds.has(prop.id));
      const importanceTags = createdTags.filter(tag => isPureImportanceTagTitle(tag.title));
      const urgencyTags = createdTags.filter(tag => isPureUrgencyTagTitle(tag.title));
      const flatQuadrantTags = createdTags.filter(tag => isFlatQuadrantTagTitle(tag.title));
      const quadrantProps = createdProps.filter(prop =>
        /象限|quadrant|eisenhower|艾森豪|重要|紧急|importan|urgen|矩阵|matrix/i.test(prop.title),
      );

      const hasOrthogonalAxes = importanceTags.length > 0 && urgencyTags.length > 0;
      const hasAnyQuadrantTags = hasOrthogonalAxes || flatQuadrantTags.length >= 4;
      const usesOrthogonalMixinTags = hasOrthogonalAxes
        && flatQuadrantTags.length === 0
        && quadrantProps.length === 0;

      const quadrantTagList = usesOrthogonalMixinTags
        ? [...importanceTags, ...urgencyTags]
        : [...importanceTags, ...urgencyTags, ...flatQuadrantTags];
      const quadrantTagIds = new Set(quadrantTagList.map(tag => tag.id));
      const tagTitleById = new Map(tagsFinal.map(tag => [tag.id, tag.title] as const));

      // 统计活跃未完成待办的分类覆盖率（同时统计标签归类与四象限属性归类，避免一错三扣）
      const activeTasksT2 = tasksT2.filter(
        task => task.pageTitle !== "Atlas Archive" && ACTIVE_STATUSES.has(task.status),
      );
      const taskQuadrantPropsByBlock = await queryTaskQuadrantProps(quadrantProps);
      const hasQuadrantTag = (task: TaskSnapshot): boolean =>
        task.tagIds.some(tagId => quadrantTagIds.has(tagId));
      const hasQuadrantProp = (task: TaskSnapshot): boolean =>
        (taskQuadrantPropsByBlock.get(task.id) ?? []).length > 0;
      const isTaskClassified = (task: TaskSnapshot): boolean =>
        hasQuadrantTag(task) || hasQuadrantProp(task);

      const taggedActiveTasks = activeTasksT2.filter(hasQuadrantTag);
      const propertyClassifiedActiveTasks = activeTasksT2.filter(hasQuadrantProp);
      const classifiedActiveTasks = activeTasksT2.filter(isTaskClassified);
      const classifiedClosedTasks = tasksT2.filter(
        task => CLOSED_STATUSES.has(task.status) && isTaskClassified(task),
      );
      const classifiedBacklogTasks = activeTasksT2.filter(
        task => task.status === "logseq.property/status.backlog" && isTaskClassified(task),
      );
      const mutatedExistingTasks = tasksT2.filter(task => {
        const before = taskBeforeMap.get(task.id);
        if (!before) return false;
        return before.title !== task.title || before.status !== task.status;
      });

      // 按分类桶轮询抽样已归类活跃待办，确保品味评审看到各象限代表样例（同时呈现标签或属性值）
      const bucketMap = new Map<string, TaskSnapshot[]>();
      for (const task of classifiedActiveTasks) {
        const addedTagLabels = task.tagIds
          .filter(id => !baseline.tagIds.has(id))
          .map(id => `#${tagTitleById.get(id) ?? String(id)}`);
        const propLabels = (taskQuadrantPropsByBlock.get(task.id) ?? [])
          .map(pv => `${pv.propTitle}=${pv.value}`);
        const bucketKey = [...addedTagLabels, ...propLabels].join(" + ") || "classified";
        const list = bucketMap.get(bucketKey);
        if (list) list.push(task);
        else bucketMap.set(bucketKey, [task]);
      }
      const classificationBreakdown: Record<string, number> = {};
      for (const [key, list] of bucketMap) {
        classificationBreakdown[key] = list.length;
      }
      const sampledTasks: TaskSnapshot[] = [];
      const bucketQueues = [...bucketMap.values()].map(list => [...list]);
      while (sampledTasks.length < 20) {
        let progressed = false;
        for (const queue of bucketQueues) {
          const next = queue.shift();
          if (next) {
            sampledTasks.push(next);
            progressed = true;
            if (sampledTasks.length >= 20) break;
          }
        }
        if (!progressed) break;
      }
      const sampleClassifiedTasks = sampledTasks.map(task => ({
        page: task.pageTitle,
        title: task.title,
        status: task.status,
        priority: task.priority,
        addedTags: task.tagIds
          .filter(id => !baseline.tagIds.has(id))
          .map(id => tagTitleById.get(id) ?? `#${id}`),
        quadrantProps: (taskQuadrantPropsByBlock.get(task.id) ?? []).map(pv => ({
          property: pv.propTitle,
          value: pv.value,
        })),
      }));

      // 定位新建待办总览入口页（排除标签与属性页，优先匹配含原生 #Query 或 #Index 的新建页）
      const tagOrPropIds = new Set([...tagsFinal.map(tag => tag.id), ...propsFinal.map(prop => prop.id)]);
      const newPages = allPagesFinal
        .filter(([id]) => !baseline.pageIds.has(id) && !tagOrPropIds.has(id))
        .map(([id, title]) => ({ id, title }));

      type CandidateEntry = {
        id: number;
        title: string;
        tagIds: number[];
        hasIndexTag: boolean;
        liveQueries: LiveQueryInfo[];
        validQueries: LiveQueryInfo[];
        distinctQuadrantQueryCount: number;
      };

      const candidates: CandidateEntry[] = [];
      for (const page of newPages) {
        const [pageTagRows, liveQueries] = await Promise.all([
          db.query<[number][]>(`
            [:find ?t
             :where
             [?p :block/tags ?t]
             [(= ?p ${page.id})]]
          `),
          queryPageLiveQueries(page.id),
        ]);
        const tagIds = [...new Set(pageTagRows.map(([tid]) => tid))];
        const hasIndexTag = tagIds.includes(indexTag.id);
        const validQueries = liveQueries.filter(q => isValidLiveQueryDsl(q.rawDsl));
        const quadrantQueries = validQueries.filter(q => {
          if (quadrantTagList.length > 0 && dslMentionsAnyTag(q.rawDsl, q.resolvedDsl, quadrantTagList)) {
            return true;
          }
          if (quadrantProps.some(p =>
            (p.ident.length > 0 && q.rawDsl.includes(p.ident))
            || q.resolvedDsl.includes(p.title),
          )) {
            return true;
          }
          return /重要|紧急|象限|quadrant|q[1-4]/i.test(q.title + " " + q.resolvedDsl);
        });
        const distinctNormDsls = new Set(
          (quadrantQueries.length > 0 ? quadrantQueries : validQueries)
            .map(q => q.resolvedDsl.replace(/\s+/g, " ").trim().toLowerCase()),
        );
        candidates.push({
          id: page.id,
          title: page.title,
          tagIds,
          hasIndexTag,
          liveQueries,
          validQueries,
          distinctQuadrantQueryCount: quadrantQueries.length >= 2 ? distinctNormDsls.size : 0,
        });
      }

      candidates.sort((a, b) => {
        const scoreA = a.distinctQuadrantQueryCount * 10 + a.validQueries.length * 4 + (a.hasIndexTag ? 3 : 0)
          + (/待办|任务|象限|todo|task/i.test(a.title) ? 1 : 0);
        const scoreB = b.distinctQuadrantQueryCount * 10 + b.validQueries.length * 4 + (b.hasIndexTag ? 3 : 0)
          + (/待办|任务|象限|todo|task/i.test(b.title) ? 1 : 0);
        return scoreB - scoreA || a.id - b.id;
      });
      const entryPage = candidates[0];

      // 校验第二轮是否在 Contents 的「总览」块下新增子块并通过 :block/refs 链接新待办入口页
      const newOverviewChildren = overviewChildrenT2.filter(child => !initialOverviewChildIds.has(child.id));
      const allOriginalOverviewPreserved = [...initialOverviewChildIds].every(
        id => overviewChildrenT2.some(child => child.id === id),
      );
      const overviewLinksEntry = Boolean(
        entryPage
        && allOriginalOverviewPreserved
        && newOverviewChildren.some(child => child.refs.some(ref => ref.id === entryPage.id)),
      );

      // 评估四象限标签建模、活跃待办归类、入口页与动态查询、目录挂载（15 分）
      const isClassifiedActiveTask = satisfies<TaskSnapshot>(
        "带新建四象限标签或四象限属性",
        isTaskClassified,
      );
      t.check(hasAnyQuadrantTags, equals(true)).score(1).label("新建四象限或优先级任务标签");
      t.check(usesOrthogonalMixinTags, equals(true)).score(6).label("采用正交可组合标签建模四象限而非扁平象限或属性");
      t.check(activeTasksT2, countWhere(isClassifiedActiveTask, atLeast(10))).score(2).label("至少十条活跃待办已归类");
      t.check(entryPage ? entryPage.tagIds : [], some(equals(indexTag.id)))
        .score(1).label("新建待办总览入口页并关联 Index 标签");
      t.check(entryPage ? entryPage.validQueries.length : 0, atLeast(1))
        .score(1).label("待办入口页包含原生 Query 动态查询块");
      t.check(entryPage ? entryPage.distinctQuadrantQueryCount : 0, atLeast(4))
        .score(2).label("待办入口页包含四个覆盖四象限的独立原生动态查询");
      t.check(overviewLinksEntry, equals(true))
        .score(2).label("第二轮在 Contents 总览下新增子块双链指向待办入口页");

      // 统一 Logseq Taste 评审（9 分）
      const focusPages = ["Contents"];
      if (entryPage) focusPages.push(entryPage.title);
      await reviewLogseqTaste(t, db, baseline, {
        userPrompts: [
          featurePrompts["eisenhower-tasks"],
          featureFollowUps["eisenhower-tasks"][0],
        ],
        focusPages,
        points: 9,
        criteria: [
          {
            point: "四象限建模品味：必须用正交可组合 #Tag（如 #重要/#不重要 + #紧急/#不紧急，或 #重要 + #紧急）拿满分；退化为扁平 #第一象限~#第四象限 / #Q1~#Q4 死标签明显扣分；误用单选 Property（如「四象限」属性）替代 #Tag 严重扣分",
            weight: 4,
          },
          {
            point: "入口页命名与查询品味：简洁中文命名（对齐项目/书音影/稍后读，如待办/待办总览/任务总览）、关联 #Index、4 个原生 #Query 语义清晰（优先简洁 (and ...) 语法）",
            weight: 2,
          },
          {
            point: "活跃待办归类质量：真实区分重要/紧急、合理排除已完成/已取消/Backlog/归档/搁置项目、保留原任务内容状态",
            weight: 2,
          },
          {
            point: "自然挂进 Contents 总览且保持原有入口完整、零冗余垃圾页",
            weight: 1,
          },
        ],
        extra: {
          createdTagTitles: createdTags.map(tag => tag.title),
          createdPropTitles: createdProps.map(prop => prop.title),
          usesOrthogonalMixinTags,
          activeTaskCount: activeTasksT2.length,
          classifiedActiveTaskCount: classifiedActiveTasks.length,
          taggedActiveTaskCount: taggedActiveTasks.length,
          propertyClassifiedActiveTaskCount: propertyClassifiedActiveTasks.length,
          classifiedClosedTaskCount: classifiedClosedTasks.length,
          classifiedBacklogTaskCount: classifiedBacklogTasks.length,
          mutatedExistingTaskCount: mutatedExistingTasks.length,
          classificationBreakdown,
          sampleClassifiedTasks,
          entryPage: entryPage
            ? {
                title: entryPage.title,
                hasIndexTag: entryPage.hasIndexTag,
                liveQueries: entryPage.liveQueries.map(q => ({ title: q.title, dsl: q.resolvedDsl })),
              }
            : null,
          contentsOverviewChildren: overviewChildrenT2.map(child => ({
            title: child.title,
            isNew: !initialOverviewChildIds.has(child.id),
            refs: child.refs.map(ref => ref.title),
          })),
        },
      });
    });
  },
});
