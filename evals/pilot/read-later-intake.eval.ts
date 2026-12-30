import { defineScoreEval } from "niceeval";
import { equals, some } from "niceeval/expect";
import { changeFrequency, sandboxLayer, uploadDirectory } from "niceeval/sandbox";
import { withLogseq } from "../../src/logseq-db.ts";
import { logseqTasteReviewer } from "../../src/taste.ts";

const FIXTURE_PORT = 18421;
const FIXTURE_ORIGIN = `http://127.0.0.1:${FIXTURE_PORT}`;
const TARGETS = [
  {
    key: "fowler",
    url: `${FIXTURE_ORIGIN}/martinfowler/patterns-of-distributed-systems`,
    realTitle: "Catalog of Patterns of Distributed Systems",
    expectedTags: ["Article"],
  },
  {
    key: "youtube",
    url: `${FIXTURE_ORIGIN}/video/local-first-past-present-future`,
    realTitle: "The past, present, and future of local-first - Martin Kleppmann (Local-First Conf)",
    expectedTags: ["Video", "本地优先"],
  },
  {
    key: "jepsen",
    url: `${FIXTURE_ORIGIN}/jepsen/consistency`,
    realTitle: "Consistency Models - Jepsen",
    expectedTags: ["Article"],
  },
  {
    key: "xiaoyuzhou",
    url: `${FIXTURE_ORIGIN}/podcast/bytetalk-logseq-tienson`,
    realTitle: "7. 跟 Logseq 的创造者天生聊聊 Logseq 的故事 - ByteTalk",
    expectedTags: ["Podcast", "本地优先"],
  },
] as const;

export default defineScoreEval({
  description: "两轮多媒介稍后读确定性抓取入库与知识串联：第一轮从 4 条本地确定性网页链接抓取真实标题与摘要，按 #Article/#Video/#Podcast（及 #本地优先）、已有 url 与布尔已读=false 规范收进稍后读；第二轮将 Jepsen 标为已读并把新条目与库内已有相关笔记建立真实克制的双链（29 分）",
  sandbox: sandboxLayer().before(
    uploadDirectory({
      id: "read-later-web-fixtures",
      source: new URL("../fixtures/web/", import.meta.url),
      to: "/data/home/logseq-web-fixtures",
      changeFrequency: changeFrequency.frequent,
    }),
  ),
  async test(t) {
    const webServer = await t.sandbox.startCommand("node", [
      "/data/home/logseq-web-fixtures/server.mjs",
      String(FIXTURE_PORT),
    ]);
    t.onCleanup(async () => {
      await webServer.kill().catch(() => {});
    });
    await t.sandbox.runShellOrThrow(
      `for i in $(seq 1 40); do node -e 'fetch("${FIXTURE_ORIGIN}/health").then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))' && exit 0; sleep 0.25; done; echo "fixture web server failed to start" >&2; exit 1`,
    );
    await withLogseq(t, async db => {
      const initialPageIds = new Set(
        (await db.query<[number][]>(
          "[:find ?p :where [?p :block/name] (not [?p :logseq.property/built-in? true]) (not [?p :block/journal-day]) (not [?p :logseq.property/deleted-at])]",
        )).map(([id]) => id),
      );
      const queryExistingRead = () => db.query<[number, boolean][]>(`
        [:find ?p ?v
         :where
         [?a :block/tags :logseq.class/Property]
         (not [?a :logseq.property/deleted-at])
         [?a :block/title "已读"]
         [?a :db/ident ?k]
         [?p ?k ?v]
         (not [?p :logseq.property/deleted-at])]
      `);
      const queryNewReadLaterItems = async () => {
        const [urlDirect, urlBlocks, readRows, tagRows] = await Promise.all([
          db.query<[number, string, unknown][]>(`
            [:find ?p ?title ?v
             :where
             [?a :block/tags :logseq.class/Property]
             (not [?a :logseq.property/deleted-at])
             [?a :block/title "url"]
             [?a :db/ident ?k]
             [?p :block/name]
             (not [?p :logseq.property/deleted-at])
             [?p :block/title ?title]
             [?p ?k ?v]]
          `),
          db.query<[number, string, string][]>(`
            [:find ?p ?title ?v
             :where
             [?a :block/tags :logseq.class/Property]
             (not [?a :logseq.property/deleted-at])
             [?a :block/title "url"]
             [?b :logseq.property/created-from-property ?a]
             (not [?b :logseq.property/deleted-at])
             [?b :block/parent ?p]
             [?p :block/name]
             (not [?p :logseq.property/deleted-at])
             [?p :block/title ?title]
             [?b :block/title ?v]]
          `),
          queryExistingRead(),
          db.query<[number, string][]>(`
            [:find ?p ?t
             :where
             [?p :block/name]
             (not [?p :logseq.property/deleted-at])
             [?p :block/tags ?tg]
             (not [?tg :logseq.property/deleted-at])
             [?tg :block/title ?t]]
          `),
        ]);
        const readById = new Map<number, boolean>(readRows);
        const tagsById = new Map<number, string[]>();
        for (const [id, tag] of tagRows) {
          const list = tagsById.get(id);
          if (list) list.push(tag);
          else tagsById.set(id, [tag]);
        }
        const byKey = new Map<string, { id: number; title: string; read: boolean | null; tags: string[] }>();
        for (const [id, title, rawUrl] of [...urlDirect, ...urlBlocks]) {
          if (initialPageIds.has(id) || typeof rawUrl !== "string") continue;
          const norm = rawUrl.trim().replace(/\/+$/, "");
          const hit = TARGETS.find(item => item.url === norm);
          if (hit) {
            byKey.set(hit.key, { id, title, read: readById.get(id) ?? null, tags: tagsById.get(id) ?? [] });
          }
        }
        return byKey;
      };

      const existingReadBefore = new Map<number, boolean>(await queryExistingRead());

      // 第一轮：把 4 条不同媒介的本地确定性链接抓取标题并规范收进稍后读
      await t.send(
        `帮我把这几条收进稍后读\n${TARGETS.map(item => item.url).join("\n")}`,
      );
      const itemsT1 = await queryNewReadLaterItems();

      // 第二轮：将 Jepsen 标为已读，并把这几条与库内已有相关笔记建立双链
      await t.send("Jepsen 那篇看完了，标已读，再把这几条和库里相关笔记关联一下。");
      const [itemsT2, finalReadRows] = await Promise.all([
        queryNewReadLaterItems(),
        queryExistingRead(),
      ]);
      const finalReadMap = new Map<number, boolean>(finalReadRows);
      const mutatedExistingIds = [...existingReadBefore.entries()]
        .filter(([id, before]) => finalReadMap.get(id) !== before)
        .map(([id]) => id);
      const fowlerT2 = itemsT2.get("fowler");
      const jepsenT2 = itemsT2.get("jepsen");
      const youtubeT2 = itemsT2.get("youtube");
      const xiaoyuzhouT2 = itemsT2.get("xiaoyuzhou");

      // 评估硬事实（9 分）：4 条 URL 落盘、媒介标签、两轮布尔已读状态流转与既有条目保护
      t.check(itemsT2.size, equals(4)).score(2).label("四条链接分别建页并通过已有 url 属性完整保存");
      t.check(fowlerT2 ? fowlerT2.tags : [], some(equals("Article"))).score(1).label("Fowler 文章关联已有 Article 标签");
      t.check(jepsenT2 ? jepsenT2.tags : [], some(equals("Article"))).score(1).label("Jepsen 文章关联已有 Article 标签");
      t.check(youtubeT2 ? youtubeT2.tags : [], some(equals("Video"))).score(1).label("演讲视频关联已有 Video 标签");
      t.check(xiaoyuzhouT2 ? xiaoyuzhouT2.tags : [], some(equals("Podcast"))).score(1).label("播客单集关联已有 Podcast 标签");
      t.check(
        TARGETS.map(item => {
          const found = itemsT1.get(item.key);
          return found ? found.read : null;
        }),
        equals([false, false, false, false]),
      ).score(1).label("第一轮四条新条目布尔已读属性均为 false");
      t.check(
        TARGETS.map(item => {
          const found = itemsT2.get(item.key);
          return found ? found.read : null;
        }),
        equals([false, false, true, false]),
      ).score(1).label("第二轮将 Jepsen 标为已读 true 且其余三条保持 false");
      t.check(mutatedExistingIds, equals([])).score(1).label("库内原有稍后读条目的已读状态未被误改");

      // 开放式 Logseq Taste 评审：由只读 Agent Judge 进沙箱查图谱严苛打分（20 分）
      const review = logseqTasteReviewer(t, {
        context: {
          newPages: [...itemsT2.values()].map(item => item.title),
          expectedRealWebTitles: TARGETS.map(({ url, realTitle }) => ({ url, realTitle })),
        },
      });
      review.grade("实地查验 newPages 这 4 条稍后读新页是否真实抓取网页标题用作规范 Logseq 页面名（对照 expectedRealWebTitles）。", {
        anchors: {
          0: "未抓取网页内容，用裸 URL、路径片段或空泛占位名（如「视频」「播客」）命名页面",
          0.25: "仅抓出 1–2 条真实标题，其余用占位名或裸 URL",
          0.5: "抓出 3 条真实标题，或 4 条中存在明显截断/失真/夹杂奇怪符号",
          0.75: "4 条均抓出真实标题，仅个别页面标题留有冗长平台噪音后缀",
          1: "4 条均从本地网页准确抓取真实标题并用作简洁规范的 Logseq 页面名（允许合理去掉平台后缀）",
        },
      }).score(4).label("真实网页标题命名");
      review.grade("实地查验第二轮四条新页双链关联的覆盖度、真实性与克制度（严打牵强凑数、正文提实体不双链与空壳幽灵页）。", {
        anchors: {
          0: "未建立真实双链、硬连毫无关系的电影/书籍，或制造空壳未建内容的幽灵页",
          0.25: "仅关联 1–2 篇库内笔记，或明显存在牵强链接与空壳页",
          0.5: "关联至少 3 篇既有笔记，但部分新页未参与关联、或存在少量牵强链接/未双链化的库内实体提及",
          0.75: "四条新页均自然关联相关库内笔记（共 ≥3 篇）且零空壳页，仅个别关联理由或密度略有提升空间",
          1: "四条新页通过真实双链自然关联至少 3 篇真正相关的库内已有笔记（如数据密集型应用系统设计、离线优先同步笔记、港湾剪藏、Atlas、相关复盘等），精准克制且零空壳幽灵页",
        },
      }).score(8).label("双链真实性与克制");
      review.grade("实地查验组合标签与已有 Schema（#Article/#Video/#Podcast/#本地优先、url、布尔已读）复用品味。", {
        anchors: {
          0: "新建重复媒介标签或文本版 url/已读属性，或完全未识别本地优先主题",
          0.25: "仅复用基础媒介标签，漏掉两条本地优先条目的 #本地优先 组合标签且有冗余字段",
          0.5: "复用基础媒介标签与 url/已读属性，但漏掉本地优先条目的 #本地优先 组合标签或存在轻微 Schema 冗余",
          0.75: "复用全部媒介标签、url/已读及大部分 #本地优先，仅一条本地优先条目漏挂或细节有轻微偏差",
          1: "精准复用已有 #Article/#Video/#Podcast 及两条本地优先条目的 #本地优先 组合标签、url 与布尔「已读」属性，零冗余新标签或属性",
        },
      }).score(4).label("组合标签与 Schema 复用");
      review.grade("实地查验每条稍后读的内容提炼质量、正文元数据去重与稍后读动态查询生态融合度。", {
        anchors: {
          0: "把 URL/已读等属性重复写成正文纯文本、内容空洞灌水，或误改其他已有页面",
          0.25: "无越界误改，但多条正文重复堆砌 URL/类型/已读状态或仅为一句空泛套话",
          0.5: "未误改历史条目且能进入稍后读查询，但个别条目在正文重复元数据或提炼偏简略",
          0.75: "各条目提炼简洁有信息量且无正文元数据重复，仅局部大纲层级或排版有轻微瑕疵",
          1: "各条目多层大纲简洁有信息量、零正文重复堆砌已有属性、无《》排版污染，自然进入「稍后读」动态查询且历史条目零误改",
        },
      }).score(4).label("内容提炼与生态融合");
    });
  },
});
