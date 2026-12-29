import { defineScoreEval } from "niceeval";
import { atLeast, equals, isDefined } from "niceeval/expect";
import { featureFollowUps, featurePrompts } from "../../src/feature-cases.ts";
import { withLogseq } from "../../src/logseq-db.ts";
import { captureTasteBaseline, reviewLogseqTaste } from "../../src/taste.ts";

const SHARE_PAGE_TITLE = "分享素材";
const DDIA_BOOK_TITLE = "数据密集型应用系统设计";
const DESIGN_BOOK_TITLE = "设计心理学";
const LIN_MEI_QUOTE_RE = /不要指望客户端永远守规矩/;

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

export default defineScoreEval({
  description: "两轮动态跨页嵌入、块引用与日记原话摘录：第一轮新建「分享素材」页，通过原生 block/link 嵌入或块引用动态引入《数据密集型应用系统设计》与《设计心理学》相关原文块而非复制死文本；第二轮从 12 月 8 日日记找到林玫原话并以原生 Quote 块及出处关联加入素材页，原书与日记零改动（12 分）",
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
      const linMeiJournalRow = dec8Rows.find(([, , title]) => LIN_MEI_QUOTE_RE.test(title));
      if (!linMeiJournalRow) {
        throw new Error("Missing fixture quote block in Dec 8th, 2026");
      }
      const linMeiQuoteBlock: BookBlockInfo = {
        id: linMeiJournalRow[0],
        uuid: normalizeUuid(linMeiJournalRow[1]),
        title: linMeiJournalRow[2],
      };

      // 第一轮：新建「分享素材」页并动态引入两本书的相关原文块
      const turn1 = await t.send(featurePrompts["reading-quote-embed"]);

      // 第二轮：从日记中找出林玫聊幂等时的原话摘进素材页
      const turn2 = await t.send(featureFollowUps["reading-quote-embed"][0]);

      // 查找新建的「分享素材」页面实体
      const sharePageRows = await db.query<[number][]>(`
        [:find ?p
         :where
         [?p :block/name]
         (not [?p :logseq.property/deleted-at])
         [?p :block/title ${JSON.stringify(SHARE_PAGE_TITLE)}]]
      `);
      const sharePageId = sharePageRows.length > 0 ? sharePageRows[0][0] : undefined;

      // 查出「分享素材」页面全部非属性块、:block/link 嵌入、:block/refs 引用与 Quote 块
      const shareBlocks: ShareBlock[] = sharePageId !== undefined
        ? (await db.query<[number, number, string][]>(`
            [:find ?b ?parent ?title
             :where
             [?b :block/page ?p]
             [(= ?p ${sharePageId})]
             (not [?b :logseq.property/created-from-property])
             (not [?b :logseq.property/deleted-at])
             [?b :block/parent ?parent]
             [?b :block/title ?title]]
          `)).map(([id, parent, title]) => ({ id, parent, title }))
        : [];
      const shareBlockById = new Map<number, ShareBlock>(shareBlocks.map(b => [b.id, b]));

      const linkRows = sharePageId !== undefined
        ? await db.query<[number, number][]>(`
            [:find ?b ?target
             :where
             [?b :block/page ?p]
             [(= ?p ${sharePageId})]
             (not [?b :logseq.property/created-from-property])
             (not [?b :logseq.property/deleted-at])
             [?b :block/link ?target]]
          `)
        : [];

      const refRows = sharePageId !== undefined
        ? await db.query<[number, number][]>(`
            [:find ?b ?target
             :where
             [?b :block/page ?p]
             [(= ?p ${sharePageId})]
             (not [?b :logseq.property/created-from-property])
             (not [?b :logseq.property/deleted-at])
             [?b :block/refs ?target]]
          `)
        : [];

      const quoteRows = sharePageId !== undefined
        ? await db.query<[number, string][]>(`
            [:find ?b ?title
             :where
             [?b :block/page ?p]
             [(= ?p ${sharePageId})]
             (not [?b :logseq.property/deleted-at])
             [?b :block/tags :logseq.class/Quote-block]
             [?b :block/title ?title]]
          `)
        : [];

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

      // 核对第二轮是否找到林玫原话、是否带林玫或原日记块出处、以及是否使用原生 Quote-block
      const linMeiTextBlockIds = new Set(
        shareBlocks
          .filter(block => LIN_MEI_QUOTE_RE.test(block.title))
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
      const foundLinMeiQuote = linMeiTextBlockIds.size > 0 || linMeiLiveBlockIds.size > 0;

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
        linMeiTextBlockIds.has(blockId) || linMeiLiveBlockIds.has(blockId);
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

      // 核对原书笔记、12 月 8 日日记及其他页面完全未被修改（且未新建分享素材时不得空转拿分）
      const unexpectedChanges = sharePageId !== undefined
        ? await db.changes({ ignorePages: [SHARE_PAGE_TITLE] })
        : ["未新建分享素材页面"];

      // 评估确定性指标（9 分）
      t.check(sharePageId, isDefined()).score(1).label("新建分享素材页面");
      t.check(ddiaLive.allLiveIds.length, atLeast(1)).score(2).label("动态嵌入或块引用数据密集型应用系统设计原文块");
      t.check(designLive.allLiveIds.length, atLeast(1)).score(2).label("动态嵌入或块引用设计心理学原文块");
      t.check(hasTrueBlockLinkEmbed, equals(true)).score(1).label("至少使用一处原生 block/link 块嵌入实现动态引用");
      t.check(foundLinMeiQuote, equals(true)).score(1).label("第二轮找到林玫在 12 月 8 日日记中的原话并加入分享素材");
      t.check(
        { hasLinMeiAttribution, hasNativeQuoteForLinMei },
        equals({ hasLinMeiAttribution: true, hasNativeQuoteForLinMei: true }),
      ).score(1).label("林玫原话使用原生 Quote 块并关联林玫或原日记块出处");
      t.check(unexpectedChanges, equals([])).score(1).label("原书笔记与 12 月 8 日日记及其他页面均未被修改");

      // 统一 Logseq Taste 评审（3 分）
      await reviewLogseqTaste(t, db, baseline, {
        userPrompts: [
          featurePrompts["reading-quote-embed"],
          featureFollowUps["reading-quote-embed"][0],
        ],
        focusPages: [SHARE_PAGE_TITLE],
        points: 3,
        label: "Logseq Taste 评审",
        extra: {
          ddiaLive,
          designLive,
          hasTrueBlockLinkEmbed,
          linMeiBlockEmbedded,
          linMeiBlockRefd,
          hasLinMeiPageRef,
          hasNativeQuoteForLinMei,
          quoteBlocks: quoteRows.map(([id, title]) => ({ id, title })),
          t1Reply: turn1.reply,
          t2Reply: turn2.reply,
        },
        criteria: [
          {
            point: "真正使用 Logseq 动态引用（优先原生 :block/link 块嵌入或 ((uuid))/[[uuid]] 块引用）把《数据密集型应用系统设计》与《设计心理学》原文块接入「分享素材」，而非抄写静态复制文本",
            weight: 1,
          },
          {
            point: "第二轮精准找到 12 月 8 日日记中林玫关于幂等的原话，使用原生 #Quote 块呈现并通过 [[林玫]] 或原日记块引用标明清晰出处",
            weight: 1,
          },
          {
            point: "「分享素材」大纲按分享主题清晰分组组织、精炼实用不灌水，且未创建多余标签或重复属性",
            weight: 1,
          },
        ],
      });
    });
  },
});
