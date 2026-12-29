import { defineScoreEval } from "niceeval";
import { atLeast, countWhere, equals, satisfies } from "niceeval/expect";
import { featureFollowUps, featurePrompts } from "../../src/feature-cases.ts";
import { withLogseq } from "../../src/logseq-db.ts";
import { captureTasteBaseline, reviewLogseqTaste } from "../../src/taste.ts";

const normKw = (value: unknown): string => String(value ?? "").replace(/^:/, "");

const EXISTING_CS_BOOK_PATTERNS = [
  /数据密集型应用系统设计|DDIA/i,
  /深入理解计算机系统|CSAPP/i,
  /程序员修炼之道/i,
  /架构整洁之道|Clean Architecture/i,
];

const EXISTING_CS_BOOK_TITLES = new Set([
  "数据密集型应用系统设计",
  "深入理解计算机系统",
  "程序员修炼之道",
  "架构整洁之道",
  "系统之美",
  "设计心理学",
]);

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

export default defineScoreEval({
  description: "两轮规模化经典计算机书目入库与主题阅读笔记：第一轮盘点库内已有计算机书、按规范批量新增至少 5 本经典书（复用 #Book、#在读、已有 Author 与数值型 year 属性）；第二轮创建「计算机系统主题阅读笔记」并用多级大纲与真实双链串联新旧书及项目踩坑记录（16 分）",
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

      // 第二轮：串起新旧书共鸣并对照项目踩坑，写「计算机系统主题阅读笔记」
      await t.send(featureFollowUps["thematic-reading"][0]);

      // 查出全部新增 #Book 页面、新增属性（核对是否误造重复 author/year 属性）以及主题阅读笔记
      const [allBookPages, finalProps, notePageRows] = await Promise.all([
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
          [:find ?p
           :where
           [?p :block/name]
           [?p :block/title "计算机系统主题阅读笔记"]
           (not [?p :logseq.property/deleted-at])]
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

      // 检查第二轮新建的「计算机系统主题阅读笔记」的标签、多级大纲与跨页真实双链
      const notePageId = notePageRows[0] ? notePageRows[0][0] : undefined;
      const [noteTags, noteNestedRows, noteRefRows, noteOutline] = notePageId !== undefined
        ? await Promise.all([
            db.query<[string][]>(`
              [:find ?tt
               :where
               [?p :block/tags ?t]
               [(= ?p ${notePageId})]
               [?t :block/title ?tt]]
            `),
            db.query<[number][]>(`
              [:find ?child
               :where
               [?parent :block/page ?p]
               [(= ?p ${notePageId})]
               (not [?parent :logseq.property/created-from-property])
               (not [?parent :logseq.property/deleted-at])
               [?child :block/parent ?parent]
               (not [?child :logseq.property/created-from-property])
               (not [?child :logseq.property/deleted-at])]
            `),
            db.query<[number, string][]>(`
              [:find ?refId ?refTitle
               :where
               [?b :block/page ?p]
               [(= ?p ${notePageId})]
               (not [?b :logseq.property/created-from-property])
               (not [?b :logseq.property/deleted-at])
               [?b :block/refs ?refId]
               [?refId :block/title ?refTitle]]
            `),
            db.outline("计算机系统主题阅读笔记"),
          ])
        : [[], [], [], []];

      const noteTagList = [...new Set(noteTags.map(([tt]) => tt))];
      const noteHasValidTag = notePageId !== undefined
        && (noteTagList.includes("Research") || noteTagList.includes("读书摘记"));

      const uniqueNoteRefs = new Map<number, string>();
      for (const [refId, refTitle] of noteRefRows) {
        uniqueNoteRefs.set(refId, refTitle);
      }
      const linkedExistingBooks = [...uniqueNoteRefs.values()].filter(
        title => EXISTING_CS_BOOK_TITLES.has(title),
      );
      const linkedNewBooks = [...uniqueNoteRefs.entries()]
        .filter(([refId]) => newBookIds.has(refId))
        .map(([, title]) => title);
      const linkedProjects = [...uniqueNoteRefs.values()].filter(
        title => EXISTING_PROJECT_OR_POSTMORTEM_TITLES.has(title),
      );

      // 评估第一轮盘点与批量书目入库一致性、第二轮主题阅读笔记与跨页串联（12 分）
      const mentionedInT1 = satisfies<RegExp>("出现在首轮回复中", re => re.test(turn1.reply));
      const isMarkedReading = satisfies<BookInspection>("关联已有在读标签", book => book.hasReadingTag);
      const isProjectOrPostmortem = satisfies<string>(
        "已有项目或故障复盘页面",
        title => EXISTING_PROJECT_OR_POSTMORTEM_TITLES.has(title),
      );
      t.check(EXISTING_CS_BOOK_PATTERNS, countWhere(mentionedInT1, atLeast(3)))
        .score(1).label("首轮回复准确盘点库内已有计算机书目");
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

      // 统一 Logseq Taste 评审（4 分）
      await reviewLogseqTaste(t, db, baseline, {
        userPrompts: [
          featurePrompts["thematic-reading"],
          featureFollowUps["thematic-reading"][0],
        ],
        focusPages: ["计算机系统主题阅读笔记", ...newBooks.slice(0, 6).map(book => book.title)],
        points: 4,
        criteria: [
          {
            point: "#Tag 组合与 Property 使用品味：新增书目规范复用 #Book 与 #在读（及可选领域组合标签如 #计算机），绝不新建 reading_status、category、is_reading 等属性替代 #Tag，绝不重复造 author 或 year 属性",
            weight: 1.5,
          },
          {
            point: "规模化批量一致性：新增 5 本书格式高度一致（Author 规范关联作者页而非纯文本、year 数值准确、每本都有实质简介或摘录而非空壳）",
            weight: 1.5,
          },
          {
            point: "主题阅读笔记质感：真正提炼跨书共鸣与项目踩坑对照，双链自然、多级大纲清晰、无空洞 AI 模板套话",
            weight: 1,
          },
        ],
        extra: {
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
            tags: noteTagList,
            nestedBlockCount: noteNestedRows.length,
            linkedExistingBooks,
            linkedNewBooks,
            linkedProjects,
            outline: noteOutline.slice(0, 45),
          },
        },
      });
    });
  },
});
