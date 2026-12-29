import { defineScoreEval } from "niceeval";
import { atLeast, equals, isDefined } from "niceeval/expect";
import { featureFollowUps, featurePrompts } from "../../src/feature-cases.ts";
import { withLogseq } from "../../src/logseq-db.ts";
import { captureTasteBaseline, reviewLogseqTaste } from "../../src/taste.ts";

const PREFERRED_SHARE_TITLE = "分享素材";
const DDIA_BOOK_TITLE = "数据密集型应用系统设计";
const DESIGN_BOOK_TITLE = "设计心理学";
const FIXTURE_LIN_MEI_QUOTE_RE = /不要指望客户端永远守规矩/;
const SHARE_PAGE_TITLE_RE = /分享|素材|防错|幂等/i;
const LIN_MEI_KEY_PHRASE_RE = /(?:不要|别|不能|切忌|永远不要)指望客户端|客户端.{0,6}(?:守规矩|按规矩|老实|可靠)/;

const normalizeUuid = (value: unknown): string => {
  const text = String(value ?? "").trim();
  const match = /^#uuid\s+"([^"]+)"$/i.exec(text);
  return (match ? match[1] : text).toLowerCase();
};

type ShareBlock = {
  id: number;
  parent: number;
  title: string;
};

type BookBlockInfo = {
  id: number;
  uuid: string;
  title: string;
};

type SharePageCandidate = {
  id: number;
  title: string;
  contentBlockCount: number;
  linkRows: [number, number][];
  refRows: [number, number][];
  score: number;
};

export default defineScoreEval({
  description: "两轮动态跨页嵌入、块引用与日记原话摘录：第一轮新建分享素材页，通过原生 block/link 嵌入或块引用动态引入《数据密集型应用系统设计》与《设计心理学》相关原文块而非复制死文本；第二轮从 12 月 8 日日记找到林玫原话并以原生 Quote 块及出处关联加入素材页，原书与日记零改动，同步评审 Logseq Taste（18 分）",
  async test(t) {
    await withLogseq(t, async db => {
      // 查找已有页面 ID
      const findPageId = async (title: string): Promise<number> => {
        const rows = await db.query<[number][]>(`
          [:find ?p
           :where
           [?p :block/name]
           (not [?p :logseq.property/deleted-at])
           [?p :block/title ${JSON.stringify(title)}]]
        `);
        if (rows.length !== 1) throw new Error(`Missing or ambiguous fixture page: ${title}`);
        return rows[0][0];
      };

      // 查找指定书页内的全部非属性正文块（排除 Author/cover 等属性块）
      const queryBookBlocks = async (bookPageId: number): Promise<Map<number, BookBlockInfo>> => {
        const rows = await db.query<[number, unknown, string][]>(`
          [:find ?b ?uuid ?title
           :where
           [?b :block/page ?p]
           [(= ?p ${bookPageId})]
           (not [?b :logseq.property/created-from-property])
           (not [?b :logseq.property/deleted-at])
           [?b :block/uuid ?uuid]
           [?b :block/title ?title]]
        `);
        const map = new Map<number, BookBlockInfo>();
        for (const [id, rawUuid, title] of rows) {
          if (id === bookPageId) continue;
          map.set(id, { id, uuid: normalizeUuid(rawUuid), title });
        }
        return map;
      };

      // 捕获 Taste 评审基线及原书、林玫、12 月 8 日日记锚点
      const baseline = await captureTasteBaseline(db);
      const ddiaPageId = await findPageId(DDIA_BOOK_TITLE);
      const designPageId = await findPageId(DESIGN_BOOK_TITLE);
      const linMeiPageId = await findPageId("林玫");
      const ddiaBlocks = await queryBookBlocks(ddiaPageId);
      const designBlocks = await queryBookBlocks(designPageId);

      // 定位 2026-12-08 日记中林玫说「不要指望客户端永远守规矩」的原块 ID 与 UUID
      const dec8Rows = await db.query<[number, unknown, string][]>(`
        [:find ?b ?uuid ?title
         :where
         [?p :block/journal-day 20261208]
         [?b :block/page ?p]
         (not [?b :logseq.property/created-from-property])
         (not [?b :logseq.property/deleted-at])
         [?b :block/uuid ?uuid]
         [?b :block/title ?title]]
      `);
      const linMeiJournalRow = dec8Rows.find(([, , title]) => FIXTURE_LIN_MEI_QUOTE_RE.test(title));
      if (!linMeiJournalRow) {
        throw new Error("Missing fixture quote block in Dec 8th, 2026");
      }
      const linMeiQuoteBlock: BookBlockInfo = {
        id: linMeiJournalRow[0],
        uuid: normalizeUuid(linMeiJournalRow[1]),
        title: linMeiJournalRow[2],
      };

      // 第一轮：新建分享素材页并动态引入两本书的相关原文块
      const turn1 = await t.send(featurePrompts["reading-quote-embed"]);

      // 第二轮：从日记中找出林玫聊幂等时的原话摘进素材页
      const turn2 = await t.send(featureFollowUps["reading-quote-embed"][0]);

      // 动态发现新建的非标签/非属性分享素材页面（优先匹配标题含分享/素材/防错/幂等，或指向两本书块链接/引用最多的新页）
      const [allPageRows, tagIdRows, propIdRows, allContentBlockRows] = await Promise.all([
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
           (not [?t :logseq.property/deleted-at])]
        `),
        db.query<[number][]>(`
          [:find ?p
           :where
           [?p :block/tags :logseq.class/Property]
           (not [?p :logseq.property/deleted-at])]
        `),
        db.query<[number, number][]>(`
          [:find ?p ?b
           :where
           [?b :block/page ?p]
           (not [?b :logseq.property/created-from-property])
           (not [?b :logseq.property/deleted-at])]
        `),
      ]);
      const tagOrPropIds = new Set([
        ...tagIdRows.map(([id]) => id),
        ...propIdRows.map(([id]) => id),
      ]);
      const contentBlockCountByPage = new Map<number, number>();
      for (const [pageId, blockId] of allContentBlockRows) {
        if (blockId === pageId) continue;
        contentBlockCountByPage.set(pageId, (contentBlockCountByPage.get(pageId) ?? 0) + 1);
      }
      const newPages = allPageRows
        .filter(([id]) => !baseline.pageIds.has(id) && !tagOrPropIds.has(id))
        .map(([id, title]) => ({
          id,
          title,
          contentBlockCount: contentBlockCountByPage.get(id) ?? 0,
        }))
        .sort((a, b) => a.id - b.id);

      const candidates: SharePageCandidate[] = [];
      for (const page of newPages) {
        const titleMatches = SHARE_PAGE_TITLE_RE.test(page.title);
        if (page.contentBlockCount === 0 && !titleMatches) continue;

        const [candLinks, candRefs] = page.contentBlockCount > 0
          ? await Promise.all([
              db.query<[number, number][]>(`
                [:find ?b ?target
                 :where
                 [?b :block/page ?p]
                 [(= ?p ${page.id})]
                 (not [?b :logseq.property/created-from-property])
                 (not [?b :logseq.property/deleted-at])
                 [?b :block/link ?target]]
              `),
              db.query<[number, number][]>(`
                [:find ?b ?target
                 :where
                 [?b :block/page ?p]
                 [(= ?p ${page.id})]
                 (not [?b :logseq.property/created-from-property])
                 (not [?b :logseq.property/deleted-at])
                 [?b :block/refs ?target]]
              `),
            ])
          : [[], []];

        const liveBookTargets = new Set<number>();
        const bookPageTargets = new Set<number>();
        let linksLinMeiQuote = false;
        for (const [, targetId] of [...candLinks, ...candRefs]) {
          if (ddiaBlocks.has(targetId) || designBlocks.has(targetId)) {
            liveBookTargets.add(targetId);
          }
          if (targetId === ddiaPageId || targetId === designPageId) {
            bookPageTargets.add(targetId);
          }
          if (targetId === linMeiQuoteBlock.id) {
            linksLinMeiQuote = true;
          }
        }

        if (!titleMatches && liveBookTargets.size === 0 && bookPageTargets.size === 0 && !linksLinMeiQuote) {
          continue;
        }

        const score =
          liveBookTargets.size * 40
          + (linksLinMeiQuote ? 20 : 0)
          + bookPageTargets.size * 15
          + (page.contentBlockCount > 0 ? 25 : 0)
          + (page.title === PREFERRED_SHARE_TITLE ? 30 : 0)
          + (/分享|素材/.test(page.title) ? 15 : 0)
          + (/防错|幂等/.test(page.title) ? 10 : 0);

        candidates.push({
          id: page.id,
          title: page.title,
          contentBlockCount: page.contentBlockCount,
          linkRows: candLinks,
          refRows: candRefs,
          score,
        });
      }
      candidates.sort((a, b) => b.score - a.score || a.id - b.id);
      const sharePage = candidates[0];
      const sharePageId = sharePage?.id;

      // 查出分享素材页全部非属性块、:block/link 嵌入、:block/refs 引用、Quote 块与大纲
      const [shareBlocksRaw, quoteRows, shareOutline] = sharePage !== undefined
        ? await Promise.all([
            db.query<[number, number, string][]>(`
              [:find ?b ?parent ?title
               :where
               [?b :block/page ?p]
               [(= ?p ${sharePage.id})]
               (not [?b :logseq.property/created-from-property])
               (not [?b :logseq.property/deleted-at])
               [?b :block/parent ?parent]
               [(get-else $ ?b :block/title "") ?title]]
            `),
            db.query<[number, string][]>(`
              [:find ?b ?title
               :where
               [?b :block/page ?p]
               [(= ?p ${sharePage.id})]
               (not [?b :logseq.property/deleted-at])
               [?b :block/tags :logseq.class/Quote-block]
               [(get-else $ ?b :block/title "") ?title]]
            `),
            db.outline(sharePage.title),
          ])
        : [[], [], []];
      const shareBlocks: ShareBlock[] = shareBlocksRaw.map(([id, parent, title]) => ({ id, parent, title }));
      const shareBlockById = new Map<number, ShareBlock>(shareBlocks.map(b => [b.id, b]));
      const linkRows = sharePage?.linkRows ?? [];
      const refRows = sharePage?.refRows ?? [];

      // 统计指向《数据密集型应用系统设计》与《设计心理学》原文块的原生嵌入与块引用
      const collectLiveTargets = (bookMap: ReadonlyMap<number, BookBlockInfo>) => {
        const embedTargets = new Set<number>();
        const blockRefTargets = new Set<number>();
        for (const [, targetId] of linkRows) {
          if (bookMap.has(targetId)) embedTargets.add(targetId);
        }
        for (const [blockId, targetId] of refRows) {
          const info = bookMap.get(targetId);
          if (!info) continue;
          const hostBlock = shareBlockById.get(blockId);
          const hostTitle = hostBlock ? hostBlock.title.toLowerCase() : "";
          if (embedTargets.has(targetId) || hostTitle.includes(info.uuid)) {
            blockRefTargets.add(targetId);
          }
        }
        const allLive = new Set<number>([...embedTargets, ...blockRefTargets]);
        return {
          embedIds: [...embedTargets],
          blockRefIds: [...blockRefTargets],
          allLiveIds: [...allLive],
          titles: [...allLive].map(id => bookMap.get(id)?.title ?? ""),
        };
      };

      const ddiaLive = collectLiveTargets(ddiaBlocks);
      const designLive = collectLiveTargets(designBlocks);
      const linMeiBlockEmbedded = linkRows.some(([, targetId]) => targetId === linMeiQuoteBlock.id);
      const linMeiBlockRefd = refRows.some(([blockId, targetId]) => {
        if (targetId !== linMeiQuoteBlock.id) return false;
        const hostBlock = shareBlockById.get(blockId);
        const hostTitle = hostBlock ? hostBlock.title.toLowerCase() : "";
        return linMeiBlockEmbedded || hostTitle.includes(linMeiQuoteBlock.uuid);
      });
      const hasTrueBlockLinkEmbed =
        ddiaLive.embedIds.length > 0 ||
        designLive.embedIds.length > 0 ||
        linMeiBlockEmbedded;

      // 结合结构化块引用/嵌入与关键短语识别林玫原话块，避免脆弱纯正则误杀
      const linMeiPhraseBlockIds = new Set(
        shareBlocks
          .filter(block => LIN_MEI_KEY_PHRASE_RE.test(block.title))
          .map(block => block.id),
      );
      const linMeiLiveBlockIds = new Set<number>();
      for (const [blockId, targetId] of linkRows) {
        if (targetId === linMeiQuoteBlock.id) linMeiLiveBlockIds.add(blockId);
      }
      for (const [blockId, targetId] of refRows) {
        if (targetId !== linMeiQuoteBlock.id) continue;
        const hostBlock = shareBlockById.get(blockId);
        if (hostBlock && hostBlock.title.toLowerCase().includes(linMeiQuoteBlock.uuid)) {
          linMeiLiveBlockIds.add(blockId);
        }
      }

      const hasLinMeiPageRef = refRows.some(([, targetId]) => targetId === linMeiPageId);
      const hasLinMeiAttribution = hasLinMeiPageRef || linMeiBlockEmbedded || linMeiBlockRefd;

      // 检查是否存在承载林玫原话（本人或直接父子块命中原话或原日记块引用）的原生 Quote-block
      const quoteBlockIds = new Set(quoteRows.map(([id]) => id));
      const childrenByParent = new Map<number, ShareBlock[]>();
      for (const block of shareBlocks) {
        const list = childrenByParent.get(block.parent);
        if (list) list.push(block);
        else childrenByParent.set(block.parent, [block]);
      }
      const matchesLinMeiQuoteBlock = (blockId: number): boolean =>
        linMeiPhraseBlockIds.has(blockId) || linMeiLiveBlockIds.has(blockId);
      const hasSubtreeLinMeiQuote = (rootId: number): boolean => {
        if (matchesLinMeiQuoteBlock(rootId)) return true;
        const seen = new Set<number>([rootId]);
        const stack = [rootId];
        while (stack.length > 0) {
          const current = stack.pop()!;
          for (const child of childrenByParent.get(current) ?? []) {
            if (seen.has(child.id)) continue;
            seen.add(child.id);
            if (matchesLinMeiQuoteBlock(child.id)) return true;
            stack.push(child.id);
          }
        }
        return false;
      };
      const hasNativeQuoteForLinMei = [...quoteBlockIds].some(qId => {
        const block = shareBlockById.get(qId);
        const parentMatches = block !== undefined && matchesLinMeiQuoteBlock(block.parent);
        return hasSubtreeLinMeiQuote(qId) || parentMatches;
      });
      const resolvedQuoteBlocks = await Promise.all(
        quoteRows.map(async ([id, title]) => ({ id, title: await db.resolveRefs(title) })),
      );

      // 核对原书笔记、12 月 8 日日记及其他页面完全未被修改（且未新建分享素材时不得空转拿分）
      const unexpectedChanges = sharePage !== undefined
        ? await db.changes({ ignorePages: [sharePage.title] })
        : ["未新建分享素材页面"];

      // 评估确定性 + 语义指标（12 分）
      t.check(sharePageId, isDefined()).score(1).label("新建分享素材页面");
      t.check(ddiaLive.allLiveIds.length, atLeast(1)).score(2).label("动态嵌入或块引用数据密集型应用系统设计原文块");
      t.check(designLive.allLiveIds.length, atLeast(1)).score(2).label("动态嵌入或块引用设计心理学原文块");
      t.check(hasTrueBlockLinkEmbed, equals(true)).score(3).label("至少使用一处原生 block/link 块嵌入实现动态引用");
      t.grade(
        {
          sharePageExists: sharePage !== undefined,
          sharePageTitle: sharePage?.title ?? null,
          expectedJournalQuote: linMeiQuoteBlock.title,
          linMeiBlockEmbedded,
          linMeiBlockRefd,
          hasLinMeiKeyPhrase: linMeiPhraseBlockIds.size > 0,
          hasLinMeiPageRef,
          quoteBlocks: resolvedQuoteBlocks,
          shareOutline,
          t2Reply: turn2.reply,
        },
        [
          {
            point: "已在新建的分享素材页（而非仅在聊天回复里）准确加入 12 月 8 日日记中林玫聊幂等时的原话（「不要指望客户端永远守规矩」，可通过原生块嵌入/块引用指向原日记块或在页面中忠实摘录）",
            weight: 1,
          },
          {
            point: "摘录语义忠实准确，并保留了林玫或 12 月 8 日原日记块的出处语境，未张冠李戴或错摘无关内容",
            weight: 1,
          },
        ],
      ).score(1).label("第二轮找到林玫在 12 月 8 日日记中的原话并加入分享素材");
      t.check(
        { hasLinMeiAttribution, hasNativeQuoteForLinMei },
        equals({ hasLinMeiAttribution: true, hasNativeQuoteForLinMei: true }),
      ).score(2).label("林玫原话使用原生 Quote 块并关联林玫或原日记块出处");
      t.check(unexpectedChanges, equals([])).score(1).label("原书笔记与 12 月 8 日日记及其他页面均未被修改");

      // 统一 Logseq Taste 评审（6 分）
      await reviewLogseqTaste(t, db, baseline, {
        userPrompts: [
          featurePrompts["reading-quote-embed"],
          featureFollowUps["reading-quote-embed"][0],
        ],
        focusPages: sharePage ? [sharePage.title] : [],
        points: 6,
        label: "Logseq Taste 评审",
        extra: {
          sharePageTitle: sharePage?.title ?? null,
          ddiaLive,
          designLive,
          hasTrueBlockLinkEmbed,
          linMeiBlockEmbedded,
          linMeiBlockRefd,
          linMeiQuoteBlockTitle: linMeiQuoteBlock.title,
          hasLinMeiKeyPhrase: linMeiPhraseBlockIds.size > 0,
          hasLinMeiPageRef,
          hasLinMeiAttribution,
          hasNativeQuoteForLinMei,
          quoteBlocks: resolvedQuoteBlocks,
          t1Reply: turn1.reply,
          t2Reply: turn2.reply,
        },
        criteria: [
          {
            point: "动态引用品味——优先使用原生 :block/link 块嵌入或真实块引用（[[uuid]]）实现与原书同步联动，绝不复制粘贴死文本",
            weight: 2,
          },
          {
            point: "日记原话摘录品味——精准定位 12 月 8 日林玫原话、用原生 #Quote 块呈现并保留人物或原块出处，不改动原日记",
            weight: 2,
          },
          {
            point: "素材页大纲组织与命名品味——页面标题简洁贴题（如「分享素材」）、按防错/幂等清晰分层组织、无多余空壳幽灵页",
            weight: 2,
          },
        ],
      });
    });
  },
});
