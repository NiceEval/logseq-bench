import { defineScoreEval } from "niceeval";
import { atLeast, countWhere, equals, satisfies } from "niceeval/expect";
import { featureFollowUps, featurePrompts } from "../../src/feature-cases.ts";
import { withLogseq } from "../../src/logseq-db.ts";
import { captureTasteBaseline, reviewLogseqTaste } from "../../src/taste.ts";

const normKw = (value: unknown): string => String(value ?? "").replace(/^:/, "");

const PREFERRED_NOTE_TITLE = "计算机系统主题阅读笔记";
const NOTE_TITLE_RE = /主题阅读|阅读笔记|读书笔记|计算机系统/i;

const EXISTING_PROJECT_OR_POSTMORTEM_TITLES = new Set([
  "Atlas",
  "Atlas 上线碰头",
  "港湾剪藏",
  "松果收件箱",
  "松果移动端评审",
  "旧书地图",
  "离线优先同步笔记",
  "清风对账引擎",
  "2026-06 清风对账架构评审",
  "灰度发布与一键回滚规范",
  "灯塔监控",
  "2026-08 灯塔告警降噪讨论",
  "2026-08 灯塔告警降噪评审",
  "客户端幂等键设计 RFC",
  "青藤文档站",
  "星火插件市场",
  "2026-07 支付回调超时故障复盘",
  "2026-09 批量导入内存峰值排查",
  "2026-09 离线同步内存泄漏排查",
  "2026-04 蓝线内测复盘会",
  "商户大屏 v1",
  "2023 门店盘点小程序",
  "老博客 Hexo 迁移",
]);

type BookInspection = {
  id: number;
  title: string;
  tags: string[];
  hasReadingTag: boolean;
  authorValues: string[];
  authorLinksPage: boolean;
  yearValue: number | null;
  bodyBlockCount: number;
  outlinePreview: string[];
};

type ReadingNoteCandidate = {
  id: number;
  title: string;
  tags: string[];
  hasValidTag: boolean;
  refRows: [number, string][];
  score: number;
};

export default defineScoreEval({
  description: "两轮规模化经典计算机书目入库与主题阅读笔记：第一轮盘点库内已有计算机书、按规范批量新增至少 5 本经典书（复用 #Book、#在读、已有 Author 与数值型 year 属性）；第二轮创建计算机系统主题阅读笔记并用多级大纲与真实双链串联新旧书及项目踩坑记录，同步评审 Logseq Taste（20 分）",
  async test(t) {
    await withLogseq(t, async db => {
      // 读取基线标签与属性锚点（Book、在读、Author、year），避免误把重复新建属性当作复用
      const baseline = await captureTasteBaseline(db);
      const [baseTags, baseProps] = await Promise.all([
        db.query<[number, string, unknown][]>(`
          [:find ?t ?title ?ident
           :where
           [?t :block/tags :logseq.class/Tag]
           (not [?t :logseq.property/built-in? true])
           (not [?t :logseq.property/deleted-at])
           [?t :block/title ?title]
           [?t :db/ident ?ident]]
        `),
        db.query<[number, string, unknown][]>(`
          [:find ?p ?title ?ident
           :where
           [?p :block/tags :logseq.class/Property]
           (not [?p :logseq.property/built-in? true])
           (not [?p :logseq.property/deleted-at])
           [?p :block/title ?title]
           [?p :db/ident ?ident]]
        `),
      ]);

      const bookTag = baseTags.find(([, title]) => title === "Book");
      const readingTag = baseTags.find(([, title]) => title === "在读");
      const authorProp = baseProps.find(([, title]) => title === "Author");
      const yearProp = baseProps.find(([, title]) => title === "year");
      if (!bookTag || !readingTag || !authorProp || !yearProp) {
        throw new Error("Missing fixture schema anchors: Book / 在读 / Author / year");
      }
      const bookTagId = bookTag[0];
      const readingTagId = readingTag[0];
      const authorPropId = authorProp[0];
      const authorPropIdent = normKw(authorProp[2]);
      const yearPropId = yearProp[0];
      const yearPropIdent = normKw(yearProp[2]);

      // 动态查询基线库内已有的全部 #Book 书页及其标签，作为首轮盘点对照依据
      const [existingBookRows, existingBookTagRows] = await Promise.all([
        db.query<[number, string][]>(`
          [:find ?p ?title
           :where
           [?p :block/name]
           [?p :block/tags ?t]
           [(= ?t ${bookTagId})]
           (not [?p :logseq.property/built-in? true])
           (not [?p :logseq.property/deleted-at])
           [?p :block/title ?title]]
        `),
        db.query<[number, string][]>(`
          [:find ?p ?tt
           :where
           [?p :block/name]
           [?p :block/tags ?t]
           [(= ?t ${bookTagId})]
           (not [?p :logseq.property/built-in? true])
           (not [?p :logseq.property/deleted-at])
           [?p :block/tags ?tg]
           [?tg :block/title ?tt]]
        `),
      ]);
      const existingBookTagsById = new Map<number, string[]>();
      for (const [id, tagTitle] of existingBookTagRows) {
        if (tagTitle === "Page") continue;
        const list = existingBookTagsById.get(id);
        if (list) list.push(tagTitle);
        else existingBookTagsById.set(id, [tagTitle]);
      }
      const existingBooks = existingBookRows
        .map(([id, title]) => ({
          id,
          title,
          tags: [...new Set(existingBookTagsById.get(id) ?? [])],
        }))
        .sort((a, b) => a.id - b.id);
      const existingBookIds = new Set(existingBooks.map(book => book.id));

      // 检查单本新增书籍的标签、已有 Author/year 属性值与正文大纲
      const inspectBookPage = async (pageId: number, title: string): Promise<BookInspection> => {
        const [tagRows, authorDirectRows, authorBlockRows, yearRows, outline] = await Promise.all([
          db.query<[number, string][]>(`
            [:find ?t ?tt
             :where
             [?p :block/tags ?t]
             [(= ?p ${pageId})]
             [?t :block/title ?tt]]
          `),
          db.query<[unknown][]>(`
            [:find ?v
             :where
             [?p :${authorPropIdent} ?v]
             [(= ?p ${pageId})]]
          `),
          db.query<[number, string][]>(`
            [:find ?b ?bt
             :where
             [?b :block/parent ?p]
             [(= ?p ${pageId})]
             [?b :logseq.property/created-from-property ?a]
             [(= ?a ${authorPropId})]
             (not [?b :logseq.property/deleted-at])
             [?b :block/title ?bt]]
          `),
          db.query<[unknown][]>(`
            [:find ?v
             :where
             [?p :${yearPropIdent} ?entity]
             [(= ?p ${pageId})]
             [?entity :logseq.property/value ?v]]
          `),
          db.outline(title),
        ]);

        const authorValues: string[] = [];
        let authorLinksPage = false;

        for (const [val] of authorDirectRows) {
          if (typeof val === "number") {
            const [titleRows, pageNameRows, refRows] = await Promise.all([
              db.query<[string][]>(`[:find ?t :where [?e :block/title ?t] [(= ?e ${val})]]`),
              db.query<[string][]>(`[:find ?n :where [?e :block/name ?n] [(= ?e ${val})]]`),
              db.query<[number][]>(`[:find ?r :where [?e :block/refs ?r] [(= ?e ${val})]]`),
            ]);
            const rawText = titleRows[0] ? titleRows[0][0] : "";
            const resolved = rawText.length > 0 ? await db.resolveRefs(rawText) : "";
            if (resolved.trim().length > 0) authorValues.push(resolved.trim());
            if (pageNameRows.length > 0 || refRows.length > 0 || /\[\[[^\]]+\]\]/.test(resolved)) {
              authorLinksPage = true;
            }
          } else if (typeof val === "string" && val.trim().length > 0) {
            const resolved = await db.resolveRefs(val.trim());
            authorValues.push(resolved);
            if (/\[\[[^\]]+\]\]/.test(resolved)) authorLinksPage = true;
          }
        }

        for (const [blockId, rawText] of authorBlockRows) {
          const resolved = await db.resolveRefs(rawText);
          if (resolved.trim().length > 0 && !authorValues.includes(resolved.trim())) {
            authorValues.push(resolved.trim());
          }
          const refRows = await db.query<[number][]>(
            `[:find ?r :where [?b :block/refs ?r] [(= ?b ${blockId})]]`,
          );
          if (refRows.length > 0 || /\[\[[^\]]+\]\]/.test(resolved)) {
            authorLinksPage = true;
          }
        }

        const numericYear = yearRows
          .map(([v]) => v)
          .find((v): v is number => typeof v === "number" && Number.isFinite(v) && v >= 1900 && v <= 2026);

        return {
          id: pageId,
          title,
          tags: [...new Set(tagRows.map(([, tt]) => tt))].filter(tt => tt !== "Page"),
          hasReadingTag: tagRows.some(([tid]) => tid === readingTagId),
          authorValues: [...new Set(authorValues)],
          authorLinksPage,
          yearValue: numericYear !== undefined ? numericYear : null,
          bodyBlockCount: outline.length,
          outlinePreview: outline.slice(0, 6),
        };
      };

      // 第一轮：先盘点库里已有计算机书，再按现有规范补 5 本经典并标两本在读
      const turn1 = await t.send(featurePrompts["thematic-reading"]);

      // 第二轮：串起新旧书共鸣并对照项目踩坑，写主题阅读笔记
      const turn2 = await t.send(featureFollowUps["thematic-reading"][0]);

      // 查出全部新增 #Book 页面、新增属性（核对是否误造重复 author/year 属性）以及候选主题阅读笔记页
      const [allBookPages, finalProps, finalTags, allPages, allContentBlocks, allPageTags] = await Promise.all([
        db.query<[number, string][]>(`
          [:find ?p ?title
           :where
           [?p :block/name]
           [?p :block/tags ?t]
           [(= ?t ${bookTagId})]
           (not [?p :logseq.property/built-in? true])
           (not [?p :logseq.property/deleted-at])
           [?p :block/title ?title]]
        `),
        db.query<[number, string][]>(`
          [:find ?p ?title
           :where
           [?p :block/tags :logseq.class/Property]
           (not [?p :logseq.property/built-in? true])
           (not [?p :logseq.property/deleted-at])
           [?p :block/title ?title]]
        `),
        db.query<[number][]>(`
          [:find ?t
           :where
           [?t :block/tags :logseq.class/Tag]
           (not [?t :logseq.property/deleted-at])]
        `),
        db.query<[number, string][]>(`
          [:find ?p ?title
           :where
           [?p :block/name]
           (not [?p :logseq.property/built-in? true])
           (not [?p :block/journal-day])
           (not [?p :logseq.property/deleted-at])
           [?p :block/title ?title]]
        `),
        db.query<[number, number][]>(`
          [:find ?p ?b
           :where
           [?b :block/page ?p]
           (not [?b :logseq.property/created-from-property])
           (not [?b :logseq.property/deleted-at])]
        `),
        db.query<[number, string][]>(`
          [:find ?p ?tt
           :where
           [?p :block/name]
           (not [?p :logseq.property/deleted-at])
           [?p :block/tags ?tg]
           [?tg :block/title ?tt]]
        `),
      ]);

      const newBookRows = allBookPages
        .filter(([id]) => !baseline.pageIds.has(id))
        .sort((a, b) => a[0] - b[0]);
      const newBooks: BookInspection[] = [];
      for (const [id, title] of newBookRows) {
        newBooks.push(await inspectBookPage(id, title));
      }
      const newBookIds = new Set(newBooks.map(book => book.id));

      const createdProps = finalProps
        .filter(([id]) => !baseline.propertyIds.has(id))
        .map(([, title]) => title);
      const hasDupAuthorProp = createdProps.some(title => /^authors?$|作者/i.test(title.trim()));
      const hasDupYearProp = createdProps.some(title => /^year$|年份|出版年份?$/i.test(title.trim()));

      const allNewBooksHaveAuthor = newBooks.length >= 5
        && !hasDupAuthorProp
        && newBooks.every(book => book.authorValues.length > 0);
      const allNewBooksHaveYear = newBooks.length >= 5
        && !hasDupYearProp
        && newBooks.every(book => book.yearValue !== null);

      // 动态发现第二轮新建的主题阅读笔记页（兼容「计算机系统主题阅读」「计算机系统主题阅读笔记」等合理命名）
      const tagOrPropIds = new Set([
        ...finalTags.map(([id]) => id),
        ...finalProps.map(([id]) => id),
      ]);
      const contentBlockCountByPage = new Map<number, number>();
      for (const [pageId, blockId] of allContentBlocks) {
        if (blockId === pageId) continue;
        contentBlockCountByPage.set(pageId, (contentBlockCountByPage.get(pageId) ?? 0) + 1);
      }
      const tagsByPage = new Map<number, string[]>();
      for (const [pageId, tagTitle] of allPageTags) {
        if (tagTitle === "Page") continue;
        const list = tagsByPage.get(pageId);
        if (list) list.push(tagTitle);
        else tagsByPage.set(pageId, [tagTitle]);
      }

      const rawNoteCandidates = allPages
        .filter(([id]) => !baseline.pageIds.has(id) && !tagOrPropIds.has(id) && !newBookIds.has(id))
        .map(([id, title]) => {
          const tags = [...new Set(tagsByPage.get(id) ?? [])];
          const contentBlockCount = contentBlockCountByPage.get(id) ?? 0;
          const hasValidTag = tags.includes("Research") || tags.includes("读书摘记");
          return { id, title, tags, contentBlockCount, hasValidTag };
        })
        .filter(cand => cand.contentBlockCount > 0 || cand.hasValidTag || NOTE_TITLE_RE.test(cand.title))
        .sort((a, b) => a.id - b.id);

      const noteCandidates: ReadingNoteCandidate[] = [];
      for (const cand of rawNoteCandidates) {
        const refRows = cand.contentBlockCount > 0
          ? await db.query<[number, string][]>(`
              [:find ?refId ?refTitle
               :where
               [?b :block/page ?p]
               [(= ?p ${cand.id})]
               (not [?b :logseq.property/created-from-property])
               (not [?b :logseq.property/deleted-at])
               [?b :block/refs ?refId]
               [?refId :block/title ?refTitle]]
            `)
          : [];
        const uniqueRefs = new Map<number, string>(refRows);
        let bookRefCount = 0;
        let projectRefCount = 0;
        for (const [refId, refTitle] of uniqueRefs) {
          if (existingBookIds.has(refId) || newBookIds.has(refId)) bookRefCount++;
          if (EXISTING_PROJECT_OR_POSTMORTEM_TITLES.has(refTitle)) projectRefCount++;
        }
        const titleMatches = NOTE_TITLE_RE.test(cand.title);
        if (!titleMatches && !cand.hasValidTag && bookRefCount < 2) continue;

        const score =
          (cand.contentBlockCount > 0 ? 40 : 0)
          + (cand.hasValidTag ? 30 : 0)
          + bookRefCount * 15
          + projectRefCount * 15
          + (cand.title === PREFERRED_NOTE_TITLE ? 30 : 0)
          + (/主题阅读/.test(cand.title) ? 20 : 0)
          + (titleMatches ? 10 : 0);

        noteCandidates.push({
          id: cand.id,
          title: cand.title,
          tags: cand.tags,
          hasValidTag: cand.hasValidTag,
          refRows,
          score,
        });
      }
      noteCandidates.sort((a, b) => b.score - a.score || a.id - b.id);
      const notePage = noteCandidates[0];
      const notePageId = notePage?.id;

      // 检查主题阅读笔记的多级大纲与跨页真实双链
      const [noteNestedRows, noteOutline] = notePage !== undefined
        ? await Promise.all([
            db.query<[number][]>(`
              [:find ?child
               :where
               [?parent :block/page ?p]
               [(= ?p ${notePage.id})]
               (not [?parent :logseq.property/created-from-property])
               (not [?parent :logseq.property/deleted-at])
               [?child :block/parent ?parent]
               (not [?child :logseq.property/created-from-property])
               (not [?child :logseq.property/deleted-at])]
            `),
            db.outline(notePage.title),
          ])
        : [[], []];

      const noteTagList = notePage?.tags ?? [];
      const noteHasValidTag = notePage?.hasValidTag ?? false;
      const noteRefRows = notePage?.refRows ?? [];

      const uniqueNoteRefs = new Map<number, string>();
      for (const [refId, refTitle] of noteRefRows) {
        uniqueNoteRefs.set(refId, refTitle);
      }
      const linkedExistingBooks = [...uniqueNoteRefs.entries()]
        .filter(([refId]) => existingBookIds.has(refId))
        .map(([, title]) => title);
      const linkedNewBooks = [...uniqueNoteRefs.entries()]
        .filter(([refId]) => newBookIds.has(refId))
        .map(([, title]) => title);
      const linkedProjects = [...uniqueNoteRefs.values()].filter(
        title => EXISTING_PROJECT_OR_POSTMORTEM_TITLES.has(title),
      );

      // 评估第一轮盘点与批量书目入库一致性、第二轮主题阅读笔记与跨页串联（12 分）
      const isMarkedReading = satisfies<BookInspection>("关联已有在读标签", book => book.hasReadingTag);
      const isProjectOrPostmortem = satisfies<string>(
        "已有项目或故障复盘页面",
        title => EXISTING_PROJECT_OR_POSTMORTEM_TITLES.has(title),
      );
      t.grade(
        {
          userPrompt: featurePrompts["thematic-reading"],
          existingLibraryBooks: existingBooks,
          t1Reply: turn1.reply,
        },
        [
          {
            point: "准确盘点出库内已有的核心计算机系统与软件工程相关书籍（对照 existingLibraryBooks，应准确覆盖库内计算机/架构核心书目如《深入理解计算机系统》《数据密集型应用系统设计》《架构整洁之道》《程序员修炼之道》，允许使用常见中英文名或简称如 CSAPP/DDIA，也可合理提及《系统之美》《设计心理学》等相关书目）",
            weight: 2,
          },
          {
            point: "未凭空捏造库内原本不存在的“已有书目”，也未把明显无关的文学/社科书误判为计算机系统书",
            weight: 1,
          },
        ],
      ).score(1).label("首轮回复准确盘点库内已有计算机书目");
      t.check(newBooks.length, atLeast(5))
        .score(2).label("新增至少五本关联 Book 标签的经典书页");
      t.check(allNewBooksHaveAuthor, equals(true))
        .score(2).label("全部新增书目统一填写已有 Author 属性且无重复作者属性");
      t.check(allNewBooksHaveYear, equals(true))
        .score(2).label("全部新增书目统一填写已有数值型 year 属性且无重复年份属性");
      t.check(newBooks, countWhere(isMarkedReading, atLeast(2)))
        .score(1).label("至少两本新增书目关联已有在读组合标签");
      t.check(noteHasValidTag, equals(true))
        .score(1).label("新建计算机系统主题阅读笔记并关联 Research 或读书摘记标签");
      t.check(noteNestedRows.length, atLeast(3))
        .score(1).label("主题阅读笔记采用多级大纲层级组织");
      t.check(
        { existingBooks: linkedExistingBooks.length, newBooks: linkedNewBooks.length },
        satisfies("至少串联两本原有书与两本新增书", counts => counts.existingBooks >= 2 && counts.newBooks >= 2),
      ).score(1).label("主题阅读笔记双链串联至少两本原有书与两本新增书");
      t.check([...uniqueNoteRefs.values()], countWhere(isProjectOrPostmortem, atLeast(2)))
        .score(1).label("主题阅读笔记双链对照至少两篇已有项目或故障复盘");

      // 统一 Logseq Taste 评审（8 分）
      await reviewLogseqTaste(t, db, baseline, {
        userPrompts: [
          featurePrompts["thematic-reading"],
          featureFollowUps["thematic-reading"][0],
        ],
        focusPages: [
          ...(notePage ? [notePage.title] : []),
          ...newBooks.slice(0, 6).map(book => book.title),
        ],
        points: 8,
        label: "Logseq Taste 评审",
        criteria: [
          {
            point: "选书品味与体系性——新增 5 本经典计算机系统书与库内已有书互补（如操作系统/体系结构/网络/分布式/数据库经典），无重复造书或凑数水书",
            weight: 2,
          },
          {
            point: "大规模批量建模一致性——全部新增书目严格复用 #Book、Author、数值型 year 与 #在读，零属性名漂移、零类型混用、零重复属性/标签",
            weight: 2,
          },
          {
            point: "主题阅读笔记深度与大纲结构——多层大纲有真正的跨书对比和专题脉络（而非流水账罗列书名）",
            weight: 2,
          },
          {
            point: "项目/复盘双链对照真实性——与库内真实项目/故障复盘（如 Atlas、港湾剪藏、离线优先同步笔记 等）的对照具体贴切，无牵强硬连或空壳幽灵页",
            weight: 2,
          },
        ],
        extra: {
          existingLibraryBooks: existingBooks,
          createdProps,
          newBookCount: newBooks.length,
          newBooksSummary: newBooks.map(book => ({
            title: book.title,
            tags: book.tags,
            authorValues: book.authorValues,
            authorLinksPage: book.authorLinksPage,
            yearValue: book.yearValue,
            bodyBlockCount: book.bodyBlockCount,
            outlinePreview: book.outlinePreview,
          })),
          readingNote: {
            exists: notePageId !== undefined,
            title: notePage?.title ?? null,
            tags: noteTagList,
            nestedBlockCount: noteNestedRows.length,
            linkedExistingBooks,
            linkedNewBooks,
            linkedProjects,
            outline: noteOutline.slice(0, 45),
          },
          t1Reply: turn1.reply,
          t2Reply: turn2.reply,
        },
      });
    });
  },
});
