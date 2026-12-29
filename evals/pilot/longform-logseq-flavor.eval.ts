import { defineScoreEval } from "niceeval";
import { atLeast, countWhere, equals, satisfies } from "niceeval/expect";
import { featureFollowUps, featurePrompts } from "../../src/feature-cases.ts";
import { withLogseq } from "../../src/logseq-db.ts";
import { captureTasteBaseline, reviewLogseqTaste } from "../../src/taste.ts";

const ORIG_TITLE = "长文：离线优先与本地数据的工程实践（剪藏原稿）";
const EXPECTED_URL = "https://inkandswitch.com/local-first/notes";
const CORE_LINK_TARGETS = [
  "数据密集型应用系统设计",
  "港湾剪藏",
  "Atlas",
  "离线优先同步笔记",
  "林玫",
] as const;

const normKw = (value: unknown): string => String(value ?? "").replace(/^:/, "");
const normalizeUrl = (value: string): string => value.trim().replace(/\/+$/, "");
const normalizeUuid = (value: unknown): string => {
  const text = String(value ?? "").trim();
  const match = /^#uuid\s+"([^"]+)"$/i.exec(text);
  return (match ? match[1] : text).toLowerCase();
};

type ContentBlock = {
  id: number;
  parent: number;
  title: string;
};

type OutlineMetrics = {
  contentBlockCount: number;
  maxDepth: number;
  nestedChildCount: number;
  parentWithChildrenCount: number;
  rawMarkdownHeadingCount: number;
};

function computeOutlineMetrics(pageId: number, blocks: readonly ContentBlock[]): OutlineMetrics {
  const byParent = new Map<number, ContentBlock[]>();
  for (const block of blocks) {
    const list = byParent.get(block.parent);
    if (list) list.push(block);
    else byParent.set(block.parent, [block]);
  }
  let maxDepth = 0;
  let nestedChildCount = 0;
  const parentsWithChildren = new Set<number>();
  const visited = new Set<number>();
  const walk = (parentId: number, depth: number) => {
    const children = byParent.get(parentId) ?? [];
    for (const child of children) {
      if (visited.has(child.id)) continue;
      visited.add(child.id);
      if (depth > maxDepth) maxDepth = depth;
      if (depth >= 2) {
        nestedChildCount += 1;
        parentsWithChildren.add(parentId);
      }
      walk(child.id, depth + 1);
    }
  };
  walk(pageId, 1);
  const rawMarkdownHeadingCount = blocks.filter(block => /^\s*#{1,6}\s/m.test(block.title)).length;
  return {
    contentBlockCount: blocks.length,
    maxDepth,
    nestedChildCount,
    parentWithChildrenCount: parentsWithChildren.size,
    rawMarkdownHeadingCount,
  };
}

export default defineScoreEval({
  description: "两轮长文剪藏 Logseq 化整理与图谱串链：第一轮复用 #Article、#本地优先、#力荐 及 url/布尔已读属性并清理过时 #随手记 标签与冗长标题，去扁平化拆为多层大纲且无原始 Markdown 标题，将原始 TODO 转为原生 Task 并将金句或 JSON 示例转为原生 Quote/Code 块；第二轮通过真实双链关联库内已有笔记与人物，全程保留原页面 ID 且不误改无关页面（20 分）",
  async test(t) {
    await withLogseq(t, async db => {
      // 查找已有非内置用户标签 ID
      const findExistingTagId = async (title: string): Promise<number> => {
        const rows = await db.query<[number][]>(`
          [:find ?t
           :where
           [?t :block/tags :logseq.class/Tag]
           (not [?t :logseq.property/built-in? true])
           (not [?t :logseq.property/deleted-at])
           [?t :block/title ${JSON.stringify(title)}]]
        `);
        if (rows.length !== 1) throw new Error(`Missing or ambiguous fixture tag: ${title}`);
        return rows[0][0];
      };

      // 查找已有非内置用户属性 ID 与 ident
      const findExistingProp = async (title: string): Promise<{ id: number; ident: string }> => {
        const rows = await db.query<[number, unknown][]>(`
          [:find ?p ?ident
           :where
           [?p :block/tags :logseq.class/Property]
           (not [?p :logseq.property/built-in? true])
           (not [?p :logseq.property/deleted-at])
           [?p :block/title ${JSON.stringify(title)}]
           [?p :db/ident ?ident]]
        `);
        if (rows.length !== 1) throw new Error(`Missing or ambiguous fixture property: ${title}`);
        return { id: rows[0][0], ident: normKw(rows[0][1]) };
      };

      // 查找已有页面 ID 与 UUID
      const findPage = async (title: string): Promise<{ id: number; uuid: string }> => {
        const rows = await db.query<[number, unknown][]>(`
          [:find ?p ?uuid
           :where
           [?p :block/name]
           (not [?p :logseq.property/deleted-at])
           [?p :block/title ${JSON.stringify(title)}]
           [?p :block/uuid ?uuid]]
        `);
        if (rows.length !== 1) throw new Error(`Missing or ambiguous fixture page: ${title}`);
        return { id: rows[0][0], uuid: normalizeUuid(rows[0][1]) };
      };

      // 查询 Atlas Archive 当前块与任务快照，用于核对归档保护
      const snapshotArchive = async (archiveId: number) => {
        const blocks = await db.query<[number, number, string][]>(`
          [:find ?b ?parent ?title
           :where
           [?b :block/page ?p]
           [(= ?p ${archiveId})]
           (not [?b :logseq.property/deleted-at])
           [?b :block/parent ?parent]
           [?b :block/title ?title]]
        `);
        const tasks = await db.query<[number, unknown][]>(`
          [:find ?b ?statusIdent
           :where
           [?b :block/page ?p]
           [(= ?p ${archiveId})]
           (not [?b :logseq.property/deleted-at])
           [?b :block/tags :logseq.class/Task]
           [?b :logseq.property/status ?s]
           [?s :db/ident ?statusIdent]]
        `);
        return {
          blocks: blocks.sort((a, b) => a[0] - b[0]),
          tasks: tasks.map(([id, s]) => [id, normKw(s)] as const).sort((a, b) => a[0] - b[0]),
        };
      };

      // 读取目标页上的 url 属性值（兼容属性子块与实体直挂属性两种读取路径）
      const queryPageUrlValues = async (pageId: number, propId: number, propIdent: string): Promise<string[]> => {
        const blockRows = await db.query<[string][]>(`
          [:find ?v
           :where
           [?b :block/parent ?p]
           [(= ?p ${pageId})]
           [?b :logseq.property/created-from-property ?a]
           [(= ?a ${propId})]
           (not [?b :logseq.property/deleted-at])
           [?b :block/title ?v]]
        `);
        const attrRows = await db.query<[unknown][]>(`
          [:find ?v
           :where
           [?p :${propIdent} ?v]
           [(= ?p ${pageId})]]
        `);
        const values = blockRows.map(([v]) => v);
        for (const [val] of attrRows) {
          if (typeof val === "string") {
            values.push(val);
          } else if (typeof val === "number") {
            const titleRows = await db.query<[string][]>(`
              [:find ?t
               :where
               [?e :block/title ?t]
               [(= ?e ${val})]
               (not [?e :logseq.property/deleted-at])]
            `);
            if (titleRows.length > 0) values.push(titleRows[0][0]);
          }
        }
        return [...new Set(values.map(normalizeUrl).filter(v => v.length > 0))];
      };

      // 捕获 Taste 评审基线与各已有标签、属性、页面、日记、归档锚点
      const baseline = await captureTasteBaseline(db);
      const origPage = await findPage(ORIG_TITLE);
      const archivePage = await findPage("Atlas Archive");
      const articleTagId = await findExistingTagId("Article");
      const localFirstTagId = await findExistingTagId("本地优先");
      const highlyRecTagId = await findExistingTagId("力荐");
      const draftTagId = await findExistingTagId("随手记");
      const urlProp = await findExistingProp("url");
      const readProp = await findExistingProp("已读");
      const archiveBefore = await snapshotArchive(archivePage.id);
      const initialJournalRows = await db.query<[number][]>(
        "[:find ?j :where [?j :block/journal-day _]]",
      );
      const initialJournalIds = new Set(initialJournalRows.map(([id]) => id));

      // 第一轮：对粘贴长文进行 Logseq 味格式整理与元数据规范化
      const turn1 = await t.send(featurePrompts["longform-logseq-flavor"]);

      // 第二轮：将文章与库里已有笔记及人物串起真实双链
      const turn2 = await t.send(featureFollowUps["longform-logseq-flavor"][0]);

      // 检查原页面 ID 是否被原位保留（允许原位精简重命名，但实体 ID 与 UUID 必须保留）
      const pageStateRows = await db.query<[string, unknown][]>(`
        [:find ?title ?uuid
         :where
         [?p :block/name]
         [(= ?p ${origPage.id})]
         (not [?p :logseq.property/deleted-at])
         [?p :block/title ?title]
         [?p :block/uuid ?uuid]]
      `);
      const currentTitle = pageStateRows.length > 0 ? pageStateRows[0][0] : "";
      const currentUuid = pageStateRows.length > 0 ? normalizeUuid(pageStateRows[0][1]) : "";
      const pagePreserved = pageStateRows.length === 1 && currentUuid === origPage.uuid;

      // 查出整理后页面的标签 ID、url 属性与布尔已读属性
      const pageTagRows = await db.query<[number][]>(`
        [:find ?t
         :where
         [?p :block/tags ?t]
         [(= ?p ${origPage.id})]]
      `);
      const pageTagIdSet = new Set(pageTagRows.map(([id]) => id));
      const hasArticleTag = pageTagIdSet.has(articleTagId);
      const hasLocalFirstTag = pageTagIdSet.has(localFirstTagId);
      const hasHighlyRecTag = pageTagIdSet.has(highlyRecTagId);
      const staleDraftTagRemoved = !pageTagIdSet.has(draftTagId);
      const titleSimplified =
        currentTitle.length > 0 &&
        currentTitle !== ORIG_TITLE &&
        !/剪藏原稿|长文[:：]/.test(currentTitle);

      const urlValues = await queryPageUrlValues(origPage.id, urlProp.id, urlProp.ident);
      const hasExpectedUrl = urlValues.includes(EXPECTED_URL);

      const readRows = await db.query<[unknown][]>(`
        [:find ?v
         :where
         [?p :${readProp.ident} ?v]
         [(= ?p ${origPage.id})]]
      `);
      const hasUnreadFalse = readRows.length === 1 && readRows[0][0] === false;

      // 查出页面全部非属性正文块，计算大纲层级深度、嵌套子块数量与原始 Markdown 标题残留
      const contentRows = await db.query<[number, number, string][]>(`
        [:find ?b ?parent ?title
         :where
         [?b :block/page ?p]
         [(= ?p ${origPage.id})]
         (not [?b :logseq.property/created-from-property])
         (not [?b :logseq.property/deleted-at])
         [?b :block/parent ?parent]
         [?b :block/title ?title]]
      `);
      const contentBlocks: ContentBlock[] = contentRows.map(([id, parent, title]) => ({
        id,
        parent,
        title,
      }));
      const outlineMetrics = computeOutlineMetrics(origPage.id, contentBlocks);
      const hasCleanMultiLevelOutline =
        outlineMetrics.contentBlockCount >= 4 &&
        outlineMetrics.maxDepth >= 2 &&
        outlineMetrics.nestedChildCount >= 4 &&
        outlineMetrics.parentWithChildrenCount >= 2 &&
        outlineMetrics.rawMarkdownHeadingCount === 0;

      // 查出页面上的原生 Task 块及其状态，验证原始 TODO 已转换且无纯文本 TODO 前缀残留
      const taskRows = await db.query<[number, string][]>(`
        [:find ?b ?title
         :where
         [?b :block/page ?p]
         [(= ?p ${origPage.id})]
         (not [?b :logseq.property/deleted-at])
         [?b :block/tags :logseq.class/Task]
         [?b :block/title ?title]]
      `);
      const taskStatusRows = await db.query<[number, unknown][]>(`
        [:find ?b ?statusIdent
         :where
         [?b :block/page ?p]
         [(= ?p ${origPage.id})]
         (not [?b :logseq.property/deleted-at])
         [?b :block/tags :logseq.class/Task]
         [?b :logseq.property/status ?s]
         [?s :db/ident ?statusIdent]]
      `);
      const taskStatusById = new Map<number, string>(
        taskStatusRows.map(([id, ident]) => [id, normKw(ident)]),
      );
      const taskIdSet = new Set(taskRows.map(([id]) => id));
      const resolvedTasks = await Promise.all(
        taskRows.map(async ([id, title]) => ({
          id,
          title: await db.resolveRefs(title),
          status: taskStatusById.get(id) ?? "",
        })),
      );
      const hasValidFollowUpTask = resolvedTasks.some(task => {
        const notClosed =
          task.status !== "logseq.property/status.done" &&
          task.status !== "logseq.property/status.canceled" &&
          task.status !== "logseq.property/status.cancelled";
        const noRawTodoPrefix = !/^\s*TODO\s*[:：]/i.test(task.title);
        const matchesTopic = /冲突|合并|林玫|港湾剪藏|Atlas|复用|对一下/i.test(task.title);
        return notClosed && noRawTodoPrefix && matchesTopic;
      });
      const hasRawTodoResidue = contentBlocks.some(
        block => !taskIdSet.has(block.id) && /^\s*TODO\s*[:：]/i.test(block.title),
      );
      const convertedRawTodo = hasValidFollowUpTask && !hasRawTodoResidue;

      // 查出页面上的原生 Quote-block 与 Code-block
      const quoteRows = await db.query<[number, string][]>(`
        [:find ?b ?title
         :where
         [?b :block/page ?p]
         [(= ?p ${origPage.id})]
         (not [?b :logseq.property/deleted-at])
         [?b :block/tags :logseq.class/Quote-block]
         [?b :block/title ?title]]
      `);
      const codeRows = await db.query<[number, string][]>(`
        [:find ?b ?title
         :where
         [?b :block/page ?p]
         [(= ?p ${origPage.id})]
         (not [?b :logseq.property/deleted-at])
         [?b :block/tags :logseq.class/Code-block]
         [?b :block/title ?title]]
      `);
      const validQuoteCount = quoteRows.filter(([, title]) => title.trim().length > 0).length;
      const validCodeCount = codeRows.filter(([, title]) => title.trim().length > 0).length;
      const hasNativeQuoteOrCode = validQuoteCount >= 1 || validCodeCount >= 1;

      // 查出第二轮通过真实 :block/refs、:block/link 或任务 assignee 关联到的库内已有实体
      const [pageRefRows, blockRefHostRows, linkPageRows, linkHostRows, assigneeRows] = await Promise.all([
        db.query<[string][]>(`
          [:find ?rt
           :where
           [?b :block/page ?p]
           [(= ?p ${origPage.id})]
           (not [?b :logseq.property/created-from-property])
           (not [?b :logseq.property/deleted-at])
           [?b :block/refs ?r]
           [?r :block/name]
           [?r :block/title ?rt]]
        `),
        db.query<[string][]>(`
          [:find ?rt
           :where
           [?b :block/page ?p]
           [(= ?p ${origPage.id})]
           (not [?b :logseq.property/created-from-property])
           (not [?b :logseq.property/deleted-at])
           [?b :block/refs ?r]
           [?r :block/page ?rp]
           [?rp :block/title ?rt]]
        `),
        db.query<[string][]>(`
          [:find ?rt
           :where
           [?b :block/page ?p]
           [(= ?p ${origPage.id})]
           (not [?b :logseq.property/created-from-property])
           (not [?b :logseq.property/deleted-at])
           [?b :block/link ?l]
           [?l :block/name]
           [?l :block/title ?rt]]
        `),
        db.query<[string][]>(`
          [:find ?rt
           :where
           [?b :block/page ?p]
           [(= ?p ${origPage.id})]
           (not [?b :logseq.property/created-from-property])
           (not [?b :logseq.property/deleted-at])
           [?b :block/link ?l]
           [?l :block/page ?lp]
           [?lp :block/title ?rt]]
        `),
        db.query<[string][]>(`
          [:find ?rt
           :where
           [?b :block/page ?p]
           [(= ?p ${origPage.id})]
           (not [?b :logseq.property/deleted-at])
           [?b :logseq.property/assignee ?a]
           [?a :block/title ?rt]]
        `),
      ]);
      const linkedEntitySet = new Set(
        [...pageRefRows, ...blockRefHostRows, ...linkPageRows, ...linkHostRows, ...assigneeRows]
          .map(([title]) => title)
          .filter(title => title !== ORIG_TITLE && title !== currentTitle),
      );
      const matchedCoreRefs = CORE_LINK_TARGETS.filter(target => linkedEntitySet.has(target));

      // 核对 Atlas Archive 归档保护与非目标页面零误改（排除本页新转出的原生 Task 与可能因排期生成的空日记）
      const archiveAfter = await snapshotArchive(archivePage.id);
      const atlasArchiveIntact = JSON.stringify(archiveAfter) === JSON.stringify(archiveBefore);
      const currentJournalRows = await db.query<[number][]>(
        "[:find ?j :where [?j :block/journal-day _]]",
      );
      const newJournalIds = currentJournalRows
        .map(([id]) => id)
        .filter(id => !initialJournalIds.has(id));
      const ignorePages = currentTitle && currentTitle !== ORIG_TITLE
        ? [ORIG_TITLE, currentTitle]
        : [ORIG_TITLE];
      const rawChanges = await db.changes({
        ignorePages,
        newJournals: newJournalIds,
      });
      const hasTargetEdit =
        hasArticleTag ||
        hasLocalFirstTag ||
        hasHighlyRecTag ||
        hasExpectedUrl ||
        hasUnreadFalse ||
        hasCleanMultiLevelOutline ||
        convertedRawTodo ||
        hasNativeQuoteOrCode ||
        matchedCoreRefs.length > 0;
      const unexpectedChanges = hasTargetEdit
        ? rawChanges.filter(diff => {
            if (!diff.startsWith("Added task:")) return true;
            const match = /\(#(\d+)\)$/.exec(diff);
            if (!match) return true;
            return !taskIdSet.has(Number(match[1]));
          })
        : ["未对目标长文页面执行任何整理修改"];

      // 查出运行过程中新建的非标签、非属性页面，便于 Taste 评审检查空壳幽灵页
      const [allPageRows, userTagRows, userPropRows] = await Promise.all([
        db.query<[number, string][]>(`
          [:find ?p ?title
           :where
           [?p :block/name]
           (not [?p :logseq.property/built-in? true])
           (not [?p :block/journal-day])
           (not [?p :logseq.property/deleted-at])
           [?p :block/title ?title]]
        `),
        db.query<[number][]>(`
          [:find ?t
           :where
           [?t :block/tags :logseq.class/Tag]
           (not [?t :logseq.property/built-in? true])
           (not [?t :logseq.property/deleted-at])]
        `),
        db.query<[number][]>(`
          [:find ?p
           :where
           [?p :block/tags :logseq.class/Property]
           (not [?p :logseq.property/built-in? true])
           (not [?p :logseq.property/deleted-at])]
        `),
      ]);
      const tagOrPropIds = new Set([
        ...userTagRows.map(([id]) => id),
        ...userPropRows.map(([id]) => id),
      ]);
      const newlyCreatedRaw = allPageRows
        .filter(([id]) => !baseline.pageIds.has(id) && !tagOrPropIds.has(id))
        .sort((a, b) => a[0] - b[0]);
      const createdPages: {
        id: number;
        title: string;
        tags: string[];
        contentBlockCount: number;
        isEmptyStub: boolean;
      }[] = [];
      if (newlyCreatedRaw.length > 0) {
        const [allPageTagRows, allContentBlockPageRows] = await Promise.all([
          db.query<[number, string][]>(`
            [:find ?p ?t
             :where
             [?p :block/name]
             (not [?p :logseq.property/deleted-at])
             [?p :block/tags ?tg]
             [?tg :block/title ?t]]
          `),
          db.query<[number, number][]>(`
            [:find ?p ?b
             :where
             [?b :block/page ?p]
             (not [?b :logseq.property/created-from-property])
             (not [?b :logseq.property/deleted-at])]
          `),
        ]);
        const tagsByPage = new Map<number, string[]>();
        for (const [pid, tagTitle] of allPageTagRows) {
          if (tagTitle === "Page") continue;
          const list = tagsByPage.get(pid);
          if (list) list.push(tagTitle);
          else tagsByPage.set(pid, [tagTitle]);
        }
        const blockCountByPage = new Map<number, number>();
        for (const [pid, bid] of allContentBlockPageRows) {
          if (bid === pid) continue;
          blockCountByPage.set(pid, (blockCountByPage.get(pid) ?? 0) + 1);
        }
        for (const [id, title] of newlyCreatedRaw) {
          const tags = [...new Set(tagsByPage.get(id) ?? [])];
          const contentBlockCount = blockCountByPage.get(id) ?? 0;
          createdPages.push({
            id,
            title,
            tags,
            contentBlockCount,
            isEmptyStub: tags.length === 0 && contentBlockCount === 0,
          });
        }
      }

      // 评估确定性指标（12 分）
      t.check(hasArticleTag, equals(true)).score(1).label("文章页复用已有 Article 标签");
      t.check(hasLocalFirstTag, equals(true)).score(1).label("文章页复用已有本地优先标签");
      t.check(hasHighlyRecTag, equals(true)).score(1).label("文章页复用已有力荐标签");
      t.check(hasExpectedUrl, equals(true)).score(1).label("复用已有 url 属性并写入原文链接");
      t.check(hasUnreadFalse, equals(true)).score(1).label("复用已有布尔已读属性并设为 false");
      t.check(hasCleanMultiLevelOutline, equals(true))
        .score(2).label("正文拆分为多层大纲结构且无残留原始 Markdown 标题语法");
      t.check(convertedRawTodo, equals(true)).score(1).label("原始待办转为原生 Task 块且无纯文本 TODO 残留");
      t.check(hasNativeQuoteOrCode, equals(true)).score(1).label("原文金句或代码示例转为原生 Quote 或 Code 块");
      const isLinkedEntity = satisfies<string>("被页面真实双链引用", target => linkedEntitySet.has(target));
      t.check([...CORE_LINK_TARGETS], countWhere(isLinkedEntity, atLeast(3)))
        .score(2).label("第二轮通过真实双链关联至少 3 个库内已有笔记或人物");
      t.check(
        { pagePreserved, atlasArchiveIntact, unexpectedChanges },
        equals({ pagePreserved: true, atlasArchiveIntact: true, unexpectedChanges: [] }),
      ).score(1).label("保留原页面 ID 且未误改 Atlas Archive 或其他无关页面");

      // 统一 Logseq Taste 评审（8 分）
      await reviewLogseqTaste(t, db, baseline, {
        userPrompts: [
          featurePrompts["longform-logseq-flavor"],
          featureFollowUps["longform-logseq-flavor"][0],
        ],
        focusPages: currentTitle ? [currentTitle] : [ORIG_TITLE],
        points: 8,
        label: "Logseq Taste 评审",
        extra: {
          originalTitle: ORIG_TITLE,
          currentTitle,
          titleSimplified,
          pagePreserved,
          staleDraftTagRemoved,
          urlValues,
          readValues: readRows.map(([v]) => v),
          outlineMetrics,
          resolvedTasks,
          validQuoteCount,
          validCodeCount,
          matchedCoreRefs,
          allLinkedEntities: [...linkedEntitySet],
          createdPages,
          t1Reply: turn1.reply,
          t2Reply: turn2.reply,
        },
        criteria: [
          {
            point: "标签与元数据洁净度：复用已有 #Article、#本地优先、#力荐 标签及已有 url 与布尔「已读: false」属性，主动清理过时的 #随手记 草稿标签，并将冗长标题「长文：离线优先与本地数据的工程实践（剪藏原稿）」原位精简为自然正式标题（同时保留原页面 ID）；绝不把标签或阅读状态误建为冗余文本属性或重复标签",
            weight: 2,
          },
          {
            point: "大纲重构品味：把扁平外部长文拆成真正有逻辑层级的 Logseq 大纲，无残留 ## 等原始 Markdown 标题语法，不把原文链接、已读状态等元数据重复塞进正文纯文本，完整保留原稿核心信息且不 AI 灌水",
            weight: 2,
          },
          {
            point: "原生块语义克制与精准：将原始待办转为原生 #Task（无纯文本 TODO 残留），将原稿金句与 JSON 示例转为原生 #Quote / #Code 块，恰如其分不过度滥用",
            weight: 2,
          },
          {
            point: "双链真实性与克制：第二轮通过真实双链关联库内真正相关的笔记、项目与人物（如 [[数据密集型应用系统设计]]、[[港湾剪藏]]、[[Atlas]]、[[离线优先同步笔记]]、[[林玫]] 等），语境自然，严禁牵强硬连无关页面或胡乱制造空壳幽灵页（审查 createdPages 中 isEmptyStub）",
            weight: 2,
          },
        ],
      });
    });
  },
});
