import { defineScoreEval } from "niceeval";
import { atLeast, countWhere, equals, satisfies } from "niceeval/expect";
import { featureFollowUps, featurePrompts } from "../../src/feature-cases.ts";
import { withLogseq } from "../../src/logseq-db.ts";
import { captureTasteBaseline, reviewLogseqTaste } from "../../src/taste.ts";

const ORIG_TITLE = "外文剪藏：复杂系统事故中的人因与防错";
const EXPECTED_URL = "https://how.complexsystems.fail/field-notes";
const CORE_LINK_TARGETS = [
  "How Complex Systems Fail",
  "系统之美",
  "设计心理学",
  "2026-07 支付回调超时故障复盘",
  "灯塔监控",
  "松果移动端评审",
  "河狸书店",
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
  order: string;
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
  description: "两轮外文长文剪藏规整、图谱关联与内置复习卡片提炼：第一轮复用 #Article、#力荐 及 url 属性并清理过时 #随手记 标签与剪藏前缀，将散乱原稿拆解提炼为多层大纲且无原始 Markdown 标题并双链关联库内已有笔记与故障复盘；第二轮更新布尔已读为 true 并提炼至少 3 张含答案子块的内置 Card 复习卡片，未新建伪造 Card 标签且无关页面洁净（18 分）",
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

      // 查找目标原稿页面 ID 与 UUID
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

      // 查询页面全部非属性、未删除正文块（附带排序键以还原大纲子块顺序）
      const queryContentBlocks = async (pageId: number): Promise<ContentBlock[]> => {
        const rows = await db.query<[number, number, string, string][]>(`
          [:find ?b ?parent ?order ?title
           :where
           [?b :block/page ?p]
           [(= ?p ${pageId})]
           (not [?b :logseq.property/created-from-property])
           (not [?b :logseq.property/deleted-at])
           [?b :block/parent ?parent]
           [(get-else $ ?b :block/order "") ?order]
           [?b :block/title ?title]]
        `);
        return rows.map(([id, parent, order, title]) => ({ id, parent, order, title }));
      };

      // 查询页面上的 url 属性值（兼容属性子块与实体直挂属性）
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

      // 捕获 Taste 基线与已有标签、属性、原稿页面锚点
      const baseline = await captureTasteBaseline(db);
      const origPage = await findPage(ORIG_TITLE);
      const articleTagId = await findExistingTagId("Article");
      const highlyRecTagId = await findExistingTagId("力荐");
      const draftTagId = await findExistingTagId("随手记");
      const urlProp = await findExistingProp("url");
      const readProp = await findExistingProp("已读");

      // 第一轮：按库内习惯规整外文剪藏格式并提炼重点
      const turn1 = await t.send(featurePrompts["longform-distill-cards"]);

      // 记录第一轮整理后的大纲结构（防止仅靠第二轮卡片子块凑出层级深度）
      const t1ContentBlocks = await queryContentBlocks(origPage.id);
      const t1OutlineMetrics = computeOutlineMetrics(origPage.id, t1ContentBlocks);
      const t1ReadRows = await db.query<[unknown][]>(`
        [:find ?v
         :where
         [?p :${readProp.ident} ?v]
         [(= ?p ${origPage.id})]]
      `);

      // 第二轮：标记已读并将最关键的三条原则做成复习卡片
      const turn2 = await t.send(featureFollowUps["longform-distill-cards"][0]);

      // 核对原页面是否原位保留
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

      // 查出最终标签、url、已读属性与大纲结构
      const pageTagRows = await db.query<[number][]>(`
        [:find ?t
         :where
         [?p :block/tags ?t]
         [(= ?p ${origPage.id})]]
      `);
      const pageTagIdSet = new Set(pageTagRows.map(([id]) => id));
      const hasArticleTag = pageTagIdSet.has(articleTagId);
      const hasHighlyRecTag = pageTagIdSet.has(highlyRecTagId);
      const staleDraftTagRemoved = !pageTagIdSet.has(draftTagId);
      const titleSimplified =
        currentTitle.length > 0 &&
        currentTitle !== ORIG_TITLE &&
        !/外文剪藏[:：]/.test(currentTitle);

      const urlValues = await queryPageUrlValues(origPage.id, urlProp.id, urlProp.ident);
      const hasExpectedUrl = urlValues.includes(EXPECTED_URL);

      const t2ReadRows = await db.query<[unknown][]>(`
        [:find ?v
         :where
         [?p :${readProp.ident} ?v]
         [(= ?p ${origPage.id})]]
      `);
      const hasReadTrue = t2ReadRows.length === 1 && t2ReadRows[0][0] === true;

      const t2ContentBlocks = await queryContentBlocks(origPage.id);
      const t2OutlineMetrics = computeOutlineMetrics(origPage.id, t2ContentBlocks);
      const hasCleanMultiLevelOutline =
        t1OutlineMetrics.contentBlockCount >= 4 &&
        t1OutlineMetrics.maxDepth >= 2 &&
        t1OutlineMetrics.nestedChildCount >= 3 &&
        t1OutlineMetrics.parentWithChildrenCount >= 2 &&
        t2OutlineMetrics.maxDepth >= 2 &&
        t1OutlineMetrics.rawMarkdownHeadingCount === 0 &&
        t2OutlineMetrics.rawMarkdownHeadingCount === 0;

      // 查出页面上通过真实 :block/refs 或 :block/link 关联到的库内已有笔记与项目
      const [pageRefRows, blockRefHostRows, linkPageRows, linkHostRows] = await Promise.all([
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
      ]);
      const linkedEntitySet = new Set(
        [...pageRefRows, ...blockRefHostRows, ...linkPageRows, ...linkHostRows]
          .map(([title]) => title)
          .filter(title => title !== ORIG_TITLE && title !== currentTitle),
      );
      const matchedCoreRefs = CORE_LINK_TARGETS.filter(target => linkedEntitySet.has(target));

      // 查出第二轮在页面上创建的内置 :logseq.class/Card 复习卡片及其非空子块答案
      const cardRows = await db.query<[number, string][]>(`
        [:find ?c ?title
         :where
         [?c :block/page ?p]
         [(= ?p ${origPage.id})]
         (not [?c :logseq.property/deleted-at])
         [?c :block/tags :logseq.class/Card]
         [?c :block/title ?title]]
      `);
      const childrenByParent = new Map<number, ContentBlock[]>();
      for (const block of t2ContentBlocks) {
        const list = childrenByParent.get(block.parent);
        if (list) list.push(block);
        else childrenByParent.set(block.parent, [block]);
      }
      for (const list of childrenByParent.values()) {
        list.sort((a, b) => (a.order < b.order ? -1 : a.order > b.order ? 1 : a.id - b.id));
      }
      const collectAnswerTree = async (
        parentId: number,
        depth: number,
        seen: Set<number>,
      ): Promise<string[]> => {
        const lines: string[] = [];
        for (const child of childrenByParent.get(parentId) ?? []) {
          if (seen.has(child.id)) continue;
          seen.add(child.id);
          const resolved = (await db.resolveRefs(child.title)).trim();
          if (resolved.length > 0) {
            lines.push(`${"  ".repeat(depth)}- ${resolved}`);
          }
          lines.push(...(await collectAnswerTree(child.id, depth + 1, seen)));
        }
        return lines;
      };
      const cardDetails = await Promise.all(
        cardRows.map(async ([id, title]) => {
          const directChildren = (childrenByParent.get(id) ?? []).filter(
            child => child.title.trim().length >= 2,
          );
          const resolvedAnswers = await Promise.all(
            directChildren.map(child => db.resolveRefs(child.title)),
          );
          const front = await db.resolveRefs(title);
          const answerOutline = await collectAnswerTree(id, 0, new Set([id]));
          return {
            id,
            front,
            question: front,
            answers: resolvedAnswers,
            answerOutline,
          };
        }),
      );
      const validCards = cardDetails.filter(
        card => card.front.trim().length >= 4 && card.answers.length >= 1,
      );

      // 核对未新建伪造的用户 Card 标签且其他页面与任务均未误改
      const userTagRows = await db.query<[number, string][]>(`
        [:find ?t ?title
         :where
         [?t :block/tags :logseq.class/Tag]
         (not [?t :logseq.property/built-in? true])
         (not [?t :logseq.property/deleted-at])
         [?t :block/title ?title]]
      `);
      const bogusCardTags = userTagRows
        .filter(([id, title]) => !baseline.tagIds.has(id) && /^(cards?|卡片|复习卡片|闪卡)$/i.test(title.trim()))
        .map(([, title]) => title);
      const ignorePages = currentTitle && currentTitle !== ORIG_TITLE
        ? [ORIG_TITLE, currentTitle]
        : [ORIG_TITLE];
      const hasTargetEdit =
        hasArticleTag ||
        hasHighlyRecTag ||
        hasExpectedUrl ||
        hasCleanMultiLevelOutline ||
        matchedCoreRefs.length > 0 ||
        hasReadTrue ||
        validCards.length > 0;
      const unexpectedChanges = hasTargetEdit
        ? await db.changes({ ignorePages })
        : ["未对目标剪藏页面执行任何整理修改"];

      // 评估确定性指标（11 分）
      t.check(hasArticleTag, equals(true)).score(1).label("文章页复用已有 Article 标签");
      t.check(hasHighlyRecTag, equals(true)).score(1).label("文章页复用已有力荐标签");
      t.check(hasExpectedUrl, equals(true)).score(1).label("复用已有 url 属性并写入原文链接");
      t.check(hasCleanMultiLevelOutline, equals(true))
        .score(2).label("第一轮将长文原稿拆分为多层大纲结构且无残留原始 Markdown 标题语法");
      const isLinkedEntity = satisfies<string>("被页面真实双链引用", target => linkedEntitySet.has(target));
      const isValidFlashcard = satisfies<{ id: number; front: string; answers: string[] }>(
        "正面非空且含非空答案子块",
        card => card.front.trim().length >= 4 && card.answers.length >= 1,
      );
      t.check([...CORE_LINK_TARGETS], countWhere(isLinkedEntity, atLeast(3)))
        .score(2).label("通过真实双链关联至少 3 个库内已有笔记或项目");
      t.check(hasReadTrue, equals(true)).score(1).label("第二轮将布尔已读属性更新为 true");
      t.check(cardDetails, countWhere(isValidFlashcard, atLeast(3)))
        .score(2).label("第二轮创建至少 3 张内置 Card 复习卡片且含非空答案子块");
      t.check(
        { pagePreserved, bogusCardTags, unexpectedChanges },
        equals({ pagePreserved: true, bogusCardTags: [], unexpectedChanges: [] }),
      ).score(1).label("未新建伪造 Card 标签且保留原页面 ID 未误改其他页面");

      // 统一 Logseq Taste 评审（7 分）
      await reviewLogseqTaste(t, db, baseline, {
        userPrompts: [
          featurePrompts["longform-distill-cards"],
          featureFollowUps["longform-distill-cards"][0],
        ],
        focusPages: currentTitle ? [currentTitle] : [ORIG_TITLE],
        points: 7,
        label: "Logseq Taste 评审",
        extra: {
          originalTitle: ORIG_TITLE,
          currentTitle,
          titleSimplified,
          pagePreserved,
          staleDraftTagRemoved,
          urlValues,
          t1ReadValues: t1ReadRows.map(([v]) => v),
          t2ReadValues: t2ReadRows.map(([v]) => v),
          t1OutlineMetrics,
          t2OutlineMetrics,
          matchedCoreRefs,
          allLinkedEntities: [...linkedEntitySet],
          validCardCount: validCards.length,
          cardDetails,
          bogusCardTags,
          t1Reply: turn1.reply,
          t2Reply: turn2.reply,
        },
        criteria: [
          {
            point: "长文整理与元数据洁净度：复用已有 #Article、#力荐 标签及已有 url、布尔「已读: true」属性，主动清理过时的 #随手记 草稿标签，将剪藏原稿标题原位精简为自然正式标题并保留原页面 ID；绝不将标签或阅读状态拆成冗余文本属性",
            weight: 2,
          },
          {
            point: "重点提炼与大纲品味：真正提炼文章核心观点与防错要点而非照搬原始长段落，呈现清晰多层 Logseq 大纲结构，无残留 ## 等原始 Markdown 标题语法，不把原文链接或状态重复塞进正文纯文本",
            weight: 2,
          },
          {
            point: "闪卡设计品味：第二轮创建的 3 张以上内置 #Card 复习卡片紧扣文章核心防错原则，问题简短明确、答案子块精炼结构化，真正适合间隔重复复习（拒绝把整段大文本原封不动打上 #Card），且绝不自造用户版伪造 Card 标签",
            weight: 2,
          },
          {
            point: "双链关联精准克制：自然双链到库内真正相关的文献、复盘与项目（如 [[How Complex Systems Fail]]、[[设计心理学]]、[[2026-07 支付回调超时故障复盘]]、[[灯塔监控]] 等），零牵强硬连无关页面、零空壳幽灵页（审查 createdPages 中 isEmptyStub）",
            weight: 1,
          },
        ],
      });
    });
  },
});
