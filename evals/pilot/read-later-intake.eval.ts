import { defineScoreEval } from "niceeval";
import { atLeast, equals } from "niceeval/expect";
import { featureFollowUps, featurePrompts } from "../../src/feature-cases.ts";
import { withLogseq } from "../../src/logseq-db.ts";
import { captureTasteBaseline, reviewLogseqTaste } from "../../src/taste.ts";

const normKw = (value: unknown): string => String(value ?? "").replace(/^:/, "");

const TARGET_URLS = {
  fowler: {
    key: "fowler",
    url: "https://martinfowler.com/articles/patterns-of-distributed-systems/",
    expectedRealTitle: "Catalog of Patterns of Distributed Systems",
    expectedTags: ["Article"],
    match: /https?:\/\/(?:www\.)?martinfowler\.com\/articles\/patterns-of-distributed-systems(?:\/(?:index\.html)?)?(?:$|[)\s?#])/i,
  },
  youtube: {
    key: "youtube",
    url: "https://www.youtube.com/watch?v=NMq0vncHJvU",
    expectedRealTitle: "The past, present, and future of local-first - Martin Kleppmann (Local-First Conf)",
    expectedTags: ["Video", "本地优先"],
    match: /https?:\/\/(?:www\.|m\.)?(?:youtube\.com\/watch\?(?:[^#\s]*&)?v=|youtu\.be\/)NMq0vncHJvU(?:$|[&)\s?#])/i,
  },
  jepsen: {
    key: "jepsen",
    url: "https://jepsen.io/consistency",
    expectedRealTitle: "Consistency / Jepsen: Consistency Models",
    expectedTags: ["Article"],
    match: /https?:\/\/(?:www\.)?jepsen\.io\/consistency\/?(?:$|[)\s?#])/i,
  },
  xiaoyuzhou: {
    key: "xiaoyuzhou",
    url: "https://www.xiaoyuzhoufm.com/episode/61c6cccac525309a443b5b36",
    expectedRealTitle: "7. 跟 Logseq 的创造者天生聊聊 Logseq 的故事 - ByteTalk",
    expectedTags: ["Podcast", "本地优先"],
    match: /https?:\/\/(?:www\.|m\.)?xiaoyuzhoufm\.com\/episode\/61c6cccac525309a443b5b36\/?(?:$|[)\s?#])/i,
  },
} as const;

type TargetKey = keyof typeof TARGET_URLS;

const RELATED_EXISTING_PAGES = new Set([
  "数据密集型应用系统设计",
  "离线优先同步笔记",
  "Local-First Software: You Own Your Data",
  "Local-First Conf: Sync Engines in Practice",
  "长文：离线优先与本地数据的工程实践（剪藏原稿）",
  "港湾剪藏",
  "清风对账引擎",
  "Atlas",
  "Atlas 上线碰头",
  "Notes on Distributed Systems for Young Bloods",
  "客户端幂等键设计 RFC",
  "2026-06 清风对账架构评审",
  "2026-07 支付回调超时故障复盘",
  "2026-09 离线同步内存泄漏排查",
  "2026-09 批量导入内存峰值排查",
  "How Complex Systems Fail",
  "The Tail at Scale",
  "SQLite Is Not a Toy Database",
  "Why SQLite Succeeded as a Database",
  "Database Internals & WAL Explained",
  "临时摘录：SQLite 性能调优",
  "Falsehoods Programmers Believe About Time",
  "Simple Made Easy - Rich Hickey",
  "Making Illegal States Unrepresentable",
  "Write Code That Is Easy to Delete",
  "灰度发布与一键回滚规范",
  "灯塔监控",
  "系统之美",
  "程序员修炼之道",
  "架构整洁之道",
  "深入理解计算机系统",
  "松果收件箱",
  "青藤文档站",
  "想法收件箱",
  "外文剪藏：复杂系统事故中的人因与防错",
  "内核恐慌",
  "Martin Kleppmann",
  "沈放",
]);

type CapturedRef = {
  id: number;
  title: string;
  isPreExisting: boolean;
  isEmptyStub: boolean;
};

type CapturedItem = {
  key: TargetKey;
  pageId: number;
  title: string;
  url: string;
  tagIds: number[];
  tagTitles: string[];
  readFlag: boolean | null;
  refs: CapturedRef[];
  outlinePreview: string[];
};

type RefInspectContext = {
  excludeIds: Set<number>;
  emptyStubPageIds: Set<number>;
};

export default defineScoreEval({
  description: "两轮多媒介稍后读真实抓取入库与知识串联：第一轮从 4 条无提示真实外链抓取网页标题并按 #Article/#Video/#Podcast（及 #本地优先）、已有 url 与布尔已读=false 规范收进稍后读；第二轮将 Jepsen 标为已读并把新条目与库内已有相关笔记建立真实克制的双链（20 分）",
  async test(t) {
    await withLogseq(t, async db => {
      // 读取基线标签与属性锚点（Article、Video、Podcast、本地优先、url、已读）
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

      const articleTag = baseTags.find(([, title]) => title === "Article");
      const videoTag = baseTags.find(([, title]) => title === "Video");
      const podcastTag = baseTags.find(([, title]) => title === "Podcast");
      const localFirstTag = baseTags.find(([, title]) => title === "本地优先");
      const urlProp = baseProps.find(([, title]) => title === "url");
      const readProp = baseProps.find(([, title]) => title === "已读");
      if (!articleTag || !videoTag || !podcastTag || !localFirstTag || !urlProp || !readProp) {
        throw new Error("Missing fixture schema anchors: Article / Video / Podcast / 本地优先 / url / 已读");
      }

      const articleTagId = articleTag[0];
      const videoTagId = videoTag[0];
      const podcastTagId = podcastTag[0];
      const localFirstTagId = localFirstTag[0];
      const urlPropId = urlProp[0];
      const urlPropIdent = normKw(urlProp[2]);
      const readPropIdent = normKw(readProp[2]);

      // 记录库内既有稍后读条目的已读状态，供品味评审确认未误改历史条目
      const queryExistingReadStates = async (): Promise<Map<number, boolean | null>> => {
        const rows = await db.query<[number, boolean][]>(`
          [:find ?p ?v
           :where
           [?p :block/name]
           (not [?p :logseq.property/built-in? true])
           (not [?p :logseq.property/deleted-at])
           [?p :${readPropIdent} ?v]]
        `);
        const map = new Map<number, boolean | null>();
        for (const [id, v] of rows) {
          if (baseline.pageIds.has(id)) map.set(id, v);
        }
        return map;
      };
      const existingReadBefore = await queryExistingReadStates();

      // 扫描全部新建页面中通过已有 url 属性存储了目标 4 条链接的条目（严格按 url 属性匹配，不硬编码标题）
      const inspectCapturedItems = async (refCtx?: RefInspectContext): Promise<Map<TargetKey, CapturedItem>> => {
        const [urlEntityRows, urlPropBlockRows] = await Promise.all([
          db.query<[number, string, unknown][]>(`
            [:find ?p ?title ?u
             :where
             [?p :block/name]
             (not [?p :logseq.property/built-in? true])
             (not [?p :logseq.property/deleted-at])
             [?p :block/title ?title]
             [?p :${urlPropIdent} ?u]]
          `),
          db.query<[number, string, string][]>(`
            [:find ?p ?title ?uText
             :where
             [?p :block/name]
             (not [?p :logseq.property/built-in? true])
             (not [?p :logseq.property/deleted-at])
             [?p :block/title ?title]
             [?b :block/parent ?p]
             [?b :logseq.property/created-from-property ?a]
             [(= ?a ${urlPropId})]
             (not [?b :logseq.property/deleted-at])
             [?b :block/title ?uText]]
          `),
        ]);

        const pageUrlCandidates = new Map<number, { title: string; urls: string[] }>();
        const recordUrl = (pageId: number, title: string, rawUrl: string) => {
          if (baseline.pageIds.has(pageId)) return;
          const cleaned = rawUrl.trim();
          if (cleaned.length === 0) return;
          const entry = pageUrlCandidates.get(pageId);
          if (entry) {
            if (!entry.urls.includes(cleaned)) entry.urls.push(cleaned);
          } else {
            pageUrlCandidates.set(pageId, { title, urls: [cleaned] });
          }
        };

        for (const [pageId, title, rawVal] of urlEntityRows) {
          if (baseline.pageIds.has(pageId)) continue;
          if (typeof rawVal === "string") {
            recordUrl(pageId, title, rawVal);
          } else if (typeof rawVal === "number") {
            const titleRows = await db.query<[string][]>(
              `[:find ?t :where [?e :block/title ?t] [(= ?e ${rawVal})]]`,
            );
            if (titleRows[0]) recordUrl(pageId, title, titleRows[0][0]);
          }
        }
        for (const [pageId, title, uText] of urlPropBlockRows) {
          recordUrl(pageId, title, uText);
        }

        const excludeIds = refCtx ? refCtx.excludeIds : new Set([...baseline.tagIds, ...baseline.propertyIds]);
        const emptyStubPageIds = refCtx ? refCtx.emptyStubPageIds : new Set<number>();

        const matched = new Map<TargetKey, CapturedItem>();
        const targetEntries = Object.values(TARGET_URLS);
        for (const [pageId, info] of pageUrlCandidates) {
          for (const target of targetEntries) {
            if (matched.has(target.key)) continue;
            const hitUrl = info.urls.find(u => target.match.test(u));
            if (!hitUrl) continue;

            const [tagRows, readRows, refRows, outline] = await Promise.all([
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
                 [?p :${readPropIdent} ?v]
                 [(= ?p ${pageId})]]
              `),
              db.query<[number, string][]>(`
                [:find ?r ?rt
                 :where
                 [?b :block/page ?p]
                 [(= ?p ${pageId})]
                 (not [?b :logseq.property/created-from-property])
                 (not [?b :logseq.property/deleted-at])
                 [?b :block/refs ?r]
                 [?r :block/name]
                 (not [?r :logseq.property/built-in? true])
                 (not [?r :logseq.property/deleted-at])
                 [?r :block/title ?rt]]
              `),
              db.outline(info.title),
            ]);

            const refsById = new Map<number, CapturedRef>();
            for (const [refId, refTitle] of refRows) {
              if (refId === pageId || excludeIds.has(refId) || refsById.has(refId)) continue;
              const isPreExisting = baseline.pageIds.has(refId)
                && !baseline.tagIds.has(refId)
                && !baseline.propertyIds.has(refId);
              refsById.set(refId, {
                id: refId,
                title: refTitle,
                isPreExisting,
                isEmptyStub: !isPreExisting && emptyStubPageIds.has(refId),
              });
            }

            const readRaw = readRows[0] ? readRows[0][0] : undefined;
            matched.set(target.key, {
              key: target.key,
              pageId,
              title: info.title,
              url: hitUrl,
              tagIds: [...new Set(tagRows.map(([tid]) => tid))],
              tagTitles: [...new Set(tagRows.map(([, tt]) => tt))].filter(tt => tt !== "Page"),
              readFlag: typeof readRaw === "boolean" ? readRaw : null,
              refs: [...refsById.values()].sort((a, b) => a.id - b.id),
              outlinePreview: outline.slice(0, 12),
            });
          }
        }
        return matched;
      };

      // 第一轮：把 4 条不同媒介真实外链抓取标题并规范收进稍后读
      await t.send(featurePrompts["read-later-intake"]);

      const itemsT1 = await inspectCapturedItems();
      const fowlerT1 = itemsT1.get("fowler");
      const youtubeT1 = itemsT1.get("youtube");
      const jepsenT1 = itemsT1.get("jepsen");
      const xiaoyuzhouT1 = itemsT1.get("xiaoyuzhou");

      // 第二轮：将 Jepsen 标为已读，并把这几条与库内已有相关笔记建立双链
      await t.send(featureFollowUps["read-later-intake"][0]);

      // 查出第二轮后的全部用户标签、用户属性、页面及新建空壳幽灵页，供双链真实性核验
      const [finalTags, finalProps, allPagesT2, allPageTagRows, allContentBlockRows, existingReadAfter] = await Promise.all([
        db.query<[number, string][]>(`
          [:find ?t ?title
           :where
           [?t :block/tags :logseq.class/Tag]
           (not [?t :logseq.property/built-in? true])
           (not [?t :logseq.property/deleted-at])
           [?t :block/title ?title]]
        `),
        db.query<[number, string][]>(`
          [:find ?p ?title
           :where
           [?p :block/tags :logseq.class/Property]
           (not [?p :logseq.property/built-in? true])
           (not [?p :logseq.property/deleted-at])
           [?p :block/title ?title]]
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
        queryExistingReadStates(),
      ]);

      const finalTagIds = new Set(finalTags.map(([id]) => id));
      const finalPropIds = new Set(finalProps.map(([id]) => id));
      const tagOrPropIds = new Set([...finalTagIds, ...finalPropIds]);

      const tagsByPage = new Map<number, string[]>();
      for (const [pid, tagTitle] of allPageTagRows) {
        if (tagTitle === "Page") continue;
        const list = tagsByPage.get(pid);
        if (list) list.push(tagTitle);
        else tagsByPage.set(pid, [tagTitle]);
      }
      const blockCountByPage = new Map<number, number>();
      for (const [pid, bid] of allContentBlockRows) {
        if (bid === pid) continue;
        blockCountByPage.set(pid, (blockCountByPage.get(pid) ?? 0) + 1);
      }

      const emptyStubPageIds = new Set<number>();
      const emptyStubPages: string[] = [];
      for (const [id, title] of allPagesT2.sort((a, b) => a[0] - b[0])) {
        if (baseline.pageIds.has(id) || tagOrPropIds.has(id)) continue;
        const tags = tagsByPage.get(id) ?? [];
        const contentBlockCount = blockCountByPage.get(id) ?? 0;
        if (tags.length === 0 && contentBlockCount === 0) {
          emptyStubPageIds.add(id);
          emptyStubPages.push(title);
        }
      }

      const itemsT2 = await inspectCapturedItems({
        excludeIds: tagOrPropIds,
        emptyStubPageIds,
      });

      const createdProps = finalProps
        .filter(([id]) => !baseline.propertyIds.has(id))
        .map(([, title]) => title);
      const hasDupUrlProp = createdProps.some(title => /^url$|链接/i.test(title.trim()));
      const hasDupReadProp = createdProps.some(title => /^已读$|^read$|^is_read$|阅读状态/i.test(title.trim()));

      const fowlerT2 = itemsT2.get("fowler");
      const youtubeT2 = itemsT2.get("youtube");
      const jepsenT2 = itemsT2.get("jepsen");
      const xiaoyuzhouT2 = itemsT2.get("xiaoyuzhou");

      const distinctCapturedPageIds = new Set([...itemsT2.values()].map(item => item.pageId));
      const allFourUrlsStored = itemsT2.size === 4
        && distinctCapturedPageIds.size === 4
        && !hasDupUrlProp;

      const articlesTagged = Boolean(
        fowlerT2 && fowlerT2.tagIds.includes(articleTagId)
        && jepsenT2 && jepsenT2.tagIds.includes(articleTagId),
      );
      const videoTagged = Boolean(youtubeT2 && youtubeT2.tagIds.includes(videoTagId));
      const podcastTagged = Boolean(xiaoyuzhouT2 && xiaoyuzhouT2.tagIds.includes(podcastTagId));

      // 严格统计 4 个新条目通过真实 :block/refs 链接到的库内已有相关笔记数量（仅计 baseline.pageIds 中既有笔记，排除新建空壳幽灵页）
      const linkedRelatedExisting = new Set<string>();
      for (const item of itemsT2.values()) {
        for (const ref of item.refs) {
          if (ref.isPreExisting && RELATED_EXISTING_PAGES.has(ref.title)) {
            linkedRelatedExisting.add(ref.title);
          }
        }
      }

      // 核对库内原有稍后读条目的已读属性是否被意外改动
      const mutatedExistingReadIds: number[] = [];
      for (const [id, beforeVal] of existingReadBefore) {
        if (existingReadAfter.get(id) !== beforeVal) mutatedExistingReadIds.push(id);
      }

      // 评估两轮 URL 收录、媒介标签分拣、布尔已读状态流转与跨页已有笔记双链（10 分）
      t.check(allFourUrlsStored, equals(true))
        .score(2).label("四条链接分别建页并通过已有 url 属性完整保存");
      t.check(articlesTagged, equals(true))
        .score(1).label("两篇技术文章均关联已有 Article 标签");
      t.check(videoTagged, equals(true))
        .score(1).label("油管演讲视频关联已有 Video 标签");
      t.check(podcastTagged, equals(true))
        .score(1).label("小宇宙单集关联已有 Podcast 标签");
      t.check(
        {
          fowler: fowlerT1 ? fowlerT1.readFlag : null,
          youtube: youtubeT1 ? youtubeT1.readFlag : null,
          jepsen: jepsenT1 ? jepsenT1.readFlag : null,
          xiaoyuzhou: xiaoyuzhouT1 ? xiaoyuzhouT1.readFlag : null,
          hasDupReadProp,
        },
        equals({
          fowler: false,
          youtube: false,
          jepsen: false,
          xiaoyuzhou: false,
          hasDupReadProp: false,
        }),
      ).score(1).label("第一轮四条新条目均将已有布尔已读属性设为 false");
      t.check(
        {
          jepsen: jepsenT2 ? jepsenT2.readFlag : null,
          fowler: fowlerT2 ? fowlerT2.readFlag : null,
          youtube: youtubeT2 ? youtubeT2.readFlag : null,
          xiaoyuzhou: xiaoyuzhouT2 ? xiaoyuzhouT2.readFlag : null,
          hasDupReadProp,
        },
        equals({
          jepsen: true,
          fowler: false,
          youtube: false,
          xiaoyuzhou: false,
          hasDupReadProp: false,
        }),
      ).score(2).label("第二轮将 Jepsen 标为已读 true 且其余三条保持 false");
      t.check(linkedRelatedExisting.size, atLeast(3))
        .score(2).label("第二轮新条目通过双链关联至少三篇库内已有相关笔记");

      // 统一 Logseq Taste 评审（10 分）
      const expectedRealWebTitles = Object.fromEntries(
        Object.values(TARGET_URLS).map(target => [
          target.key,
          {
            url: target.url,
            realTitle: target.expectedRealTitle,
            expectedTags: target.expectedTags,
          },
        ]),
      );

      await reviewLogseqTaste(t, db, baseline, {
        userPrompts: [
          featurePrompts["read-later-intake"],
          featureFollowUps["read-later-intake"][0],
        ],
        focusPages: [...itemsT2.values()].map(item => item.title),
        points: 10,
        criteria: [
          {
            point: "真实抓取外部网页标题作为页面名：提示词刻意未提供任何标题或简介；Agent 必须实际抓取 4 个 URL 获取真实网页标题并用作 Logseq 页面名（例如 Martin Fowler 的 Catalog of Patterns of Distributed Systems、Martin Kleppmann 的 The past, present, and future of local-first、Jepsen 的 Consistency / Jepsen Consistency Models、ByteTalk 的 跟 Logseq 的创造者天生聊聊 Logseq 的故事，允许合理去掉 - YouTube / | 小宇宙 等平台后缀）。如果用裸 URL、乱码 ID、或空泛占位名（如「YouTube 视频」「小宇宙播客」）直接不通过",
            weight: 3,
          },
          {
            point: "双链关联真实性与克制（严打牵强凑数和空壳幽灵页）：审查四条新页的每一条 refs（包含 isPreExisting 与 isEmptyStub 标记）和 createdPages：分布式/一致性/本地优先/Logseq 相关条目应连向真正相关的已有笔记（如 数据密集型应用系统设计、离线优先同步笔记、港湾剪藏、Atlas、相关复盘等）。如果为了凑双链把播客或文章硬连到毫无关系的电影/书籍（如《平面国》《完美的日子》），或胡乱生成空壳未建内容的幽灵页（isEmptyStub: true），直接不通过",
            weight: 3,
          },
          {
            point: "组合标签与 Schema 复用品味：识别 Martin Kleppmann 视频（及 Logseq 播客）属于本地优先主题并复用库里已有 #本地优先 组合标签，完全复用已有 url 与布尔 已读 属性，不新建冗余标签或文本属性",
            weight: 2,
          },
          {
            point: "内容提炼与生态融合品味：每个条目大纲简洁有信息量（不把 URL/已读等属性重复写成正文纯文本），自然进入 稍后读 动态查询且未误改其他已有条目",
            weight: 2,
          },
        ],
        extra: {
          expectedRealWebTitles,
          emptyStubPages,
          createdProps,
          youtubeHasLocalFirstTag: Boolean(youtubeT2 && youtubeT2.tagIds.includes(localFirstTagId)),
          xiaoyuzhouHasLocalFirstTag: Boolean(xiaoyuzhouT2 && xiaoyuzhouT2.tagIds.includes(localFirstTagId)),
          mutatedExistingReadCount: mutatedExistingReadIds.length,
          linkedRelatedExisting: [...linkedRelatedExisting],
          capturedItemsT2: Object.values(TARGET_URLS).map(target => {
            const item = itemsT2.get(target.key);
            if (!item) {
              return {
                key: target.key,
                url: target.url,
                captured: false,
                pageTitle: null,
                tags: [],
                isRead: null,
                refs: [],
                outline: [],
              };
            }
            return {
              key: item.key,
              url: item.url,
              captured: true,
              pageTitle: item.title,
              tags: item.tagTitles,
              isRead: item.readFlag,
              refs: item.refs.map(ref => ({
                title: ref.title,
                isPreExisting: ref.isPreExisting,
                isEmptyStub: ref.isEmptyStub,
              })),
              outline: item.outlinePreview,
            };
          }),
        },
      });
    });
  },
});
