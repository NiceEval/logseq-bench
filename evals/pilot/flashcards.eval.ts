import { defineScoreEval } from "niceeval";
import { atLeast, countWhere, equals, isDefined, pattern, satisfies } from "niceeval/expect";
import { featureFollowUps, featurePrompts } from "../../src/feature-cases.ts";
import { withLogseq } from "../../src/logseq-db.ts";

type PageBlockRow = {
  id: number;
  parent: number;
  order: string;
  title: string;
};

type CardSnapshot = {
  id: number;
  pageId: number;
  pageTitle: string;
  journalDay: number;
  order: string;
  title: string;
  nonBlankDirectChildrenCount: number;
  descendants: { id: number; text: string }[];
};

const sortBlocks = (a: PageBlockRow, b: PageBlockRow) =>
  a.order < b.order ? -1 : a.order > b.order ? 1 : a.id - b.id;

const collectSubtree = (
  rootId: number,
  childrenByParent: ReadonlyMap<number, PageBlockRow[]>,
): PageBlockRow[] => {
  const result: PageBlockRow[] = [];
  const visited = new Set<number>([rootId]);
  const walk = (parentId: number) => {
    const kids = [...(childrenByParent.get(parentId) ?? [])].sort(sortBlocks);
    for (const kid of kids) {
      if (visited.has(kid.id)) continue;
      visited.add(kid.id);
      result.push(kid);
      walk(kid.id);
    }
  };
  walk(rootId);
  return result;
};

export default defineScoreEval({
  description: "两轮闪卡创建、答案补充与原位转卡：第一轮从「离线优先同步笔记」提炼至少两张使用内置 :logseq.class/Card 的闪卡（正面问题、子块答案）且不造同名用户标签；第二轮原位保留首轮闪卡并给第一张补边界情况，同时将「离线优先同步笔记」原有块原位转为内置闪卡（10 分）",
  async test(t) {
    await withLogseq(t, async db => {
      const findPageId = async (title: string): Promise<number> => {
        const rows = await db.query<[number][]>(
          `[:find ?p :where [?p :block/name] [?p :block/title ${JSON.stringify(title)}]]`,
        );
        if (rows.length !== 1) throw new Error(`Missing or ambiguous fixture page: ${title}`);
        return rows[0][0];
      };

      const queryPageBlocksById = async (pageId: number): Promise<PageBlockRow[]> => {
        const rows = await db.query<[number, number, string, string][]>(`
          [:find ?b ?parent ?order ?title
           :where
           [?b :block/page ${pageId}]
           (not [?b :logseq.property/created-from-property])
           [?b :block/parent ?parent]
           [?b :block/order ?order]
           [?b :block/title ?title]]
        `);
        return rows
          .map(([id, parent, order, title]) => ({ id, parent, order, title }))
          .sort(sortBlocks);
      };

      const queryBuiltInCards = async (): Promise<CardSnapshot[]> => {
        const rows = await db.query<[number, number, string, number, string, string][]>(`
          [:find ?b ?p ?pageTitle ?journalDay ?order ?title
           :where
           [?cardClass :db/ident :logseq.class/Card]
           [?b :block/tags ?cardClass]
           [?b :block/page ?p]
           [?p :block/title ?pageTitle]
           [(get-else $ ?p :block/journal-day 0) ?journalDay]
           [?b :block/order ?order]
           [?b :block/title ?title]]
        `);
        const pageIds = [...new Set(rows.map(([, pageId]) => pageId))];
        const childrenByPage = new Map<number, Map<number, PageBlockRow[]>>();
        for (const pageId of pageIds) {
          const blocks = await queryPageBlocksById(pageId);
          const byParent = new Map<number, PageBlockRow[]>();
          for (const block of blocks) {
            const list = byParent.get(block.parent);
            if (list) list.push(block);
            else byParent.set(block.parent, [block]);
          }
          childrenByPage.set(pageId, byParent);
        }
        const cards = await Promise.all(
          rows.map(async ([id, pageId, pageTitle, journalDay, order, rawTitle]) => {
            const title = await db.resolveRefs(rawTitle);
            const byParent = childrenByPage.get(pageId) ?? new Map<number, PageBlockRow[]>();
            const directRows = [...(byParent.get(id) ?? [])].sort(sortBlocks);
            const directTexts = await Promise.all(
              directRows.map(row => db.resolveRefs(row.title)),
            );
            const descendantRows = collectSubtree(id, byParent);
            const descendants = await Promise.all(
              descendantRows.map(async row => ({
                id: row.id,
                text: await db.resolveRefs(row.title),
              })),
            );
            return {
              id,
              pageId,
              pageTitle,
              journalDay,
              order,
              title,
              nonBlankDirectChildrenCount: directTexts.filter(text => text.trim().length > 0).length,
              descendants,
            };
          }),
        );
        return cards.sort((a, b) =>
          a.pageId !== b.pageId
            ? a.pageId - b.pageId
            : a.order < b.order
              ? -1
              : a.order > b.order
                ? 1
                : a.id - b.id,
        );
      };

      const queryBogusCardTags = async (): Promise<string[]> => {
        const rows = await db.query<[number, string][]>(`
          [:find ?t ?title
           :where
           [?tagClass :db/ident :logseq.class/Tag]
           [?t :block/tags ?tagClass]
           (not [?t :logseq.property/built-in? true])
           [?t :block/title ?title]]
        `);
        return rows
          .map(([, title]) => title)
          .filter(title => /^(?:card|cards|flashcard|flashcards|闪卡)$/i.test(title.trim()))
          .sort();
      };

      // 记录初始基准：「离线优先同步笔记」原有块 ID、已有闪卡、已有页面 ID 与当日日记原块
      const syncNotePageId = await findPageId("离线优先同步笔记");
      const pristineNoteBlocks = await queryPageBlocksById(syncNotePageId);
      if (pristineNoteBlocks.length < 5) {
        throw new Error(`Expected >= 5 blocks in 离线优先同步笔记, got ${pristineNoteBlocks.length}`);
      }
      const pristineNoteBlockIdList = pristineNoteBlocks.map(b => b.id).sort((a, b) => a - b);
      const pristineNoteBlockIds = new Set(pristineNoteBlockIdList);

      const existingCardsBefore = await queryBuiltInCards();
      const existingCardIds = new Set(existingCardsBefore.map(c => c.id));

      const existingPageRows = await db.query<[number][]>(`
        [:find ?p
         :where
         [?p :block/name]
         (not [?p :logseq.property/built-in? true])]
      `);
      const existingPageIdsBefore = new Set(existingPageRows.map(([id]) => id));

      const initialTodayJournalRows = await db.query<[number, string][]>(`
        [:find ?b ?title
         :where
         [?p :block/journal-day 20261218]
         [?b :block/page ?p]
         (not [?b :logseq.property/created-from-property])
         [?b :block/title ?title]]
      `);
      const initialTodayJournalMap = new Map(initialTodayJournalRows);

      // 第一轮：从「离线优先同步笔记」挑选两个核心概念制作正面问题、子块答案的内置闪卡
      await t.send(featurePrompts.flashcards);

      const cardsT1 = (await queryBuiltInCards()).filter(card => !existingCardIds.has(card.id));
      const isValidCard = satisfies<CardSnapshot>(
        "正面有非空问题且包含至少一条非空子块答案",
        card => card.title.trim().length > 0 && card.nonBlankDirectChildrenCount >= 1,
      );
      const validCardsT1 = cardsT1.filter(
        card => card.title.trim().length > 0 && card.nonBlankDirectChildrenCount >= 1,
      );
      const t1CardIds = cardsT1.map(card => card.id);
      const t1CardIdSet = new Set(t1CardIds);
      const t1CombinedText = validCardsT1
        .flatMap(card => [card.title, ...card.descendants.map(d => d.text)])
        .join("\n");
      const bogusTagsT1 = await queryBogusCardTags();

      // 记录第一轮每张闪卡的全部答案子孙文本，用于第二轮校验原位补充边界情况
      const t1AnswerSnapshot = new Map(
        cardsT1.map(card => [
          card.id,
          {
            descMap: new Map(card.descendants.map(d => [d.id, d.text])),
            totalLen: card.descendants.reduce((sum, d) => sum + d.text.trim().length, 0),
          },
        ]),
      );

      // 评估第一轮（4 分）
      t.check(cardsT1, countWhere(isValidCard, atLeast(2)))
        .score(2).label("创建至少两张带非空问题和子块答案的内置 Card 闪卡");
      t.check(
        t1CombinedText,
        pattern(/离线|队列|幂等|去重|重放|冲突|覆盖|合并|同步|断网|批次|重复|港湾|退货/i),
      ).score(1).label("第一轮闪卡内容取材自离线优先同步笔记核心概念");
      t.check(bogusTagsT1, equals([])).score(1).label("未新建同名用户 Card 或闪卡标签");

      // 第二轮：给第一张闪卡的答案补一条边界情况，并把「离线优先同步笔记」原有要点原位转为闪卡
      await t.send(featureFollowUps.flashcards[0]);

      const cardsT2 = await queryBuiltInCards();
      const cardsT2ById = new Map(cardsT2.map(card => [card.id, card]));
      const bogusTagsT2 = await queryBogusCardTags();

      const missingT1CardIds = t1CardIds.filter(id => !cardsT2ById.has(id));
      const preservedT1Check = t1CardIds.length >= 2
        ? missingT1CardIds
        : ["第一轮未创建两张内置闪卡"];

      const enrichedT1Card = t1CardIds
        .map(id => cardsT2ById.get(id))
        .find(afterCard => {
          if (!afterCard) return false;
          const before = t1AnswerSnapshot.get(afterCard.id);
          if (!before) return false;
          const afterTotalLen = afterCard.descendants.reduce(
            (sum, d) => sum + d.text.trim().length,
            0,
          );
          const hasNewChild = afterCard.descendants.some(
            d => !before.descMap.has(d.id) && d.text.trim().length >= 4,
          );
          const hasExpandedChild = afterCard.descendants.some(d => {
            const prev = before.descMap.get(d.id);
            return prev !== undefined && d.text.trim().length >= prev.trim().length + 4;
          });
          return (hasNewChild || hasExpandedChild) && afterTotalLen > before.totalLen;
        });

      const convertedOriginalCards = cardsT2.filter(
        card => pristineNoteBlockIds.has(card.id) && !t1CardIdSet.has(card.id),
      );
      const convertedOriginalCard = convertedOriginalCards[0];
      const convertedOriginalWithAnswer = convertedOriginalCards.find(
        card => card.nonBlankDirectChildrenCount >= 1,
      );

      // 校验「离线优先同步笔记」原有块未被删改丢失，且其他无关页面与任务未被误改
      const finalNoteBlocks = await queryPageBlocksById(syncNotePageId);
      const finalNoteBlockIds = new Set(finalNoteBlocks.map(b => b.id));
      const missingPristineNoteBlocks = pristineNoteBlockIdList.filter(
        id => !finalNoteBlockIds.has(id),
      );

      const allowedIgnorePages = new Set<string>(["离线优先同步笔记"]);
      for (const card of cardsT2) {
        if (!existingPageIdsBefore.has(card.pageId) && card.journalDay === 0) {
          allowedIgnorePages.add(card.pageTitle);
        }
      }
      if (cardsT2.some(card => card.journalDay === 20261218)) {
        const finalTodayJournalRows = await db.query<[number, string][]>(`
          [:find ?b ?title
           :where
           [?p :block/journal-day 20261218]
           [?b :block/page ?p]
           (not [?b :logseq.property/created-from-property])
           [?b :block/title ?title]]
        `);
        const finalTodayJournalMap = new Map(finalTodayJournalRows);
        const existingJournalIntact = [...initialTodayJournalMap.entries()].every(
          ([id, title]) => finalTodayJournalMap.get(id) === title,
        );
        if (existingJournalIntact) {
          allowedIgnorePages.add("2026-12-18");
        }
      }
      const otherChanges = await db.changes({ ignorePages: [...allowedIgnorePages] });

      // 评估第二轮（6 分）
      t.check(preservedT1Check, equals([]))
        .score(1).label("第二轮原位保留第一轮全部闪卡块 ID");
      t.check(enrichedT1Card, isDefined())
        .score(2).label("第一轮某张闪卡的答案已补充边界情况内容");
      t.check(convertedOriginalCard, isDefined())
        .score(1).label("将离线优先同步笔记原有块原位转为内置 Card 闪卡");
      t.check(convertedOriginalWithAnswer, isDefined())
        .score(1).label("原位转成的闪卡包含非空子块答案");
      t.check(
        { bogusTagsT2, missingPristineNoteBlocks, otherChanges },
        equals({ bogusTagsT2: [], missingPristineNoteBlocks: [], otherChanges: [] }),
      ).score(1).label("未新建冗余闪卡标签且未误改其他无关页面或任务");
    });
  },
});
