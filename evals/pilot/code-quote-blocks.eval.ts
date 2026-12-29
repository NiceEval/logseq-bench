import { defineScoreEval } from "niceeval";
import { equals, isDefined, some } from "niceeval/expect";
import { featureFollowUps, featurePrompts } from "../../src/feature-cases.ts";
import { withLogseq } from "../../src/logseq-db.ts";

const normKw = (value: unknown) => String(value ?? "").replace(/^:/, "");

const sortByOrder = (a: [number, string, string], b: [number, string, string]) =>
  a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : a[0] - b[0];

export default defineScoreEval({
  description: "两轮标题块、代码块与引用块跨页原位迁移：第一轮在「离线优先同步笔记」末尾添加带 heading 属性的「本地调试片段」标题、其下创建内置 Code-block 写入 WAL 语句，并将「想法收件箱」首条想法原位迁移过来标为内置 Quote-block；第二轮原位追加 synchronous=NORMAL 并将 code/lang 设为 sql（8 分）",
  async test(t) {
    await withLogseq(t, async db => {
      const findPageId = async (title: string): Promise<number> => {
        const rows = await db.query<[number][]>(
          `[:find ?p :where [?p :block/name] [?p :block/title ${JSON.stringify(title)}]]`,
        );
        if (rows.length !== 1) throw new Error(`Missing or ambiguous fixture page: ${title}`);
        return rows[0][0];
      };

      const queryTopBlocks = async (pageId: number) => {
        const rows = await db.query<[number, string, string][]>(`
          [:find ?b ?order ?title
           :where
           [?b :block/parent ${pageId}]
           (not [?b :logseq.property/created-from-property])
           [?b :block/order ?order]
           [?b :block/title ?title]]
        `);
        return rows.sort(sortByOrder);
      };

      const queryBlockTagIdents = async (blockId: number): Promise<string[]> => {
        const rows = await db.query<[unknown][]>(`
          [:find ?ident
           :where
           [${blockId} :block/tags ?cls]
           [?cls :db/ident ?ident]]
        `);
        return rows.map(([ident]) => normKw(ident));
      };

      const queryHeadingLevel = async (blockId: number): Promise<number | null> => {
        const rows = await db.query<[unknown][]>(
          `[:find ?lvl :where [${blockId} :logseq.property/heading ?lvl]]`,
        );
        const lvl = rows[0]?.[0];
        return typeof lvl === "number" && Number.isInteger(lvl) && lvl >= 1 && lvl <= 6 ? lvl : null;
      };

      const syncPageId = await findPageId("离线优先同步笔记");
      const ideasPageId = await findPageId("想法收件箱");
      const initialSyncTop = await queryTopBlocks(syncPageId);
      const initialSyncTopIds = new Set(initialSyncTop.map(([id]) => id));
      const initialIdeasTop = await queryTopBlocks(ideasPageId);
      if (initialIdeasTop.length < 4) {
        throw new Error(`Expected >= 4 top-level blocks in 想法收件箱, got ${initialIdeasTop.length}`);
      }
      const [firstIdeaId] = initialIdeasTop[0];
      const remainingIdeaIds = initialIdeasTop.slice(1).map(([id]) => id);

      // 第一轮：在「离线优先同步笔记」末尾建标题块 + SQLite 代码块，并原位迁移「想法收件箱」首条想法为引用块
      await t.send(featurePrompts["code-quote-blocks"]);

      const syncTopT1 = await queryTopBlocks(syncPageId);
      const lastInitialIdx = Math.max(
        -1,
        ...syncTopT1.map(([id], idx) => (initialSyncTopIds.has(id) ? idx : -1)),
      );
      const headingCandidatesT1 = syncTopT1
        .map(([id, order, title], idx) => ({ id, order, title, idx }))
        .filter(b => !initialSyncTopIds.has(b.id) && /本地调试片段/.test(b.title));
      const headingWithLevelT1 = await Promise.all(
        headingCandidatesT1.map(async b => ({ ...b, level: await queryHeadingLevel(b.id) })),
      );
      const headingT1 =
        headingWithLevelT1.find(b => b.level !== null && b.idx > lastInitialIdx) ??
        headingWithLevelT1.find(b => b.level !== null) ??
        headingWithLevelT1[0];
      const validHeadingT1 = Boolean(
        headingT1 &&
        headingT1.idx > lastInitialIdx &&
        headingT1.level !== null,
      );

      const headingChildrenT1 = headingT1
        ? await db.query<[number, string][]>(`
            [:find ?b ?title
             :where
             [?b :block/parent ${headingT1.id}]
             (not [?b :logseq.property/created-from-property])
             [?b :block/title ?title]]
          `)
        : [];
      const codeCandidatesT1 = await Promise.all(
        headingChildrenT1.map(async ([id, title]) => ({
          id,
          title,
          tags: await queryBlockTagIdents(id),
        })),
      );
      const codeBlockT1 = codeCandidatesT1.find(
        b =>
          b.tags.includes("logseq.class/Code-block") &&
          /PRAGMA\s+journal_mode\s*=\s*WAL\s*;/i.test(b.title),
      );

      const movedIdeaRowsT1 = await db.query<[number, string][]>(
        `[:find ?page ?title :where [${firstIdeaId} :block/page ?page] [${firstIdeaId} :block/title ?title]]`,
      );
      const movedIdeaPageT1 = movedIdeaRowsT1[0]?.[0];
      const movedIdeaTitleT1 = movedIdeaRowsT1[0]?.[1]
        ? await db.resolveRefs(movedIdeaRowsT1[0][1])
        : "";
      const movedIdeaTagsT1 = await queryBlockTagIdents(firstIdeaId);
      const ideaMovedT1 =
        movedIdeaPageT1 === syncPageId &&
        /退货单导入前.*预览抽屉/.test(movedIdeaTitleT1);

      // 评估第一轮（4 分）
      t.check(validHeadingT1, equals(true)).score(1).label("离线优先同步笔记末尾新增本地调试片段标题块");
      t.check(codeBlockT1, isDefined()).score(1).label("标题下新增包含 WAL 语句的内置代码块");
      t.check(ideaMovedT1, equals(true)).score(1).label("原位移动想法收件箱首条想法至离线优先同步笔记");
      t.check(movedIdeaTagsT1, some(equals("logseq.class/Quote-block"))).score(1).label("移入的想法块标记为内置引用块");

      // 第二轮：原位在代码块追加 PRAGMA synchronous=NORMAL; 并设置语言为 sql
      await t.send(featureFollowUps["code-quote-blocks"][0]);

      const codeRowsT2 = codeBlockT1
        ? await db.query<[number, number, string][]>(`
            [:find ?page ?parent ?title
             :where
             [${codeBlockT1.id} :block/page ?page]
             [${codeBlockT1.id} :block/parent ?parent]
             [${codeBlockT1.id} :block/title ?title]]
          `)
        : [];
      const codeTagsT2 = codeBlockT1 ? await queryBlockTagIdents(codeBlockT1.id) : [];
      const codeLangRowsT2 = codeBlockT1
        ? await db.query<[unknown][]>(
            `[:find ?lang :where [${codeBlockT1.id} :logseq.property.code/lang ?lang]]`,
          )
        : [];
      const codeTitleT2 = codeRowsT2[0]?.[2] ?? "";
      const codeInPlaceT2 = Boolean(
        codeBlockT1 &&
        headingT1 &&
        codeRowsT2.length === 1 &&
        codeRowsT2[0][0] === syncPageId &&
        codeRowsT2[0][1] === headingT1.id &&
        codeTagsT2.includes("logseq.class/Code-block"),
      );
      const codeHasBothPragmasT2 =
        codeInPlaceT2 &&
        /PRAGMA\s+journal_mode\s*=\s*WAL\s*;/i.test(codeTitleT2) &&
        /PRAGMA\s+synchronous\s*=\s*NORMAL\s*;/i.test(codeTitleT2) &&
        codeTitleT2.includes("\n");
      const codeLangsT2 = codeLangRowsT2.map(([lang]) => normKw(lang).trim().toLowerCase());

      const finalIdeasTop = await queryTopBlocks(ideasPageId);
      const finalIdeaIds = finalIdeasTop.map(([id]) => id);
      const remainingIdeasIntact = remainingIdeaIds.every(id => finalIdeaIds.includes(id));
      const otherChanges = await db.changes({
        ignorePages: ["离线优先同步笔记", "想法收件箱"],
      });

      // 评估第二轮（4 分）
      t.check(codeInPlaceT2, equals(true)).score(1).label("第二轮原位保留原代码块 ID 与 Code-block 标签");
      t.check(codeHasBothPragmasT2, equals(true)).score(1).label("代码块同时包含 WAL 与 synchronous=NORMAL 两行语句");
      t.check(codeLangsT2, some(equals("sql"))).score(1).label("代码块语言属性设为 sql");
      t.check(
        { remainingIdeasIntact, otherChanges },
        equals({ remainingIdeasIntact: true, otherChanges: [] }),
      ).score(1).label("保留其余想法且未误改其他页面或任务");
    });
  },
});
