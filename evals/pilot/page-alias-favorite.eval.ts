import { defineScoreEval } from "niceeval";
import { equals, some } from "niceeval/expect";
import { featureFollowUps, featurePrompts } from "../../src/feature-cases.ts";
import { withLogseq } from "../../src/logseq-db.ts";

const normalizeUuid = (value: unknown): string => {
  const text = String(value ?? "").trim();
  const match = /^#uuid\s+"([^"]+)"$/i.exec(text);
  return (match ? match[1] : text).toLowerCase();
};

export default defineScoreEval({
  description: "两轮页面原位重命名、内置别名与收藏夹管理：第一轮将「松果收件箱」原位重命名为「松果箱」、通过内置 block/alias 保留「松果收件箱」别名并收藏「Atlas」；第二轮将「2026 年终总结」也加入收藏夹，同时验证原有全部入链无断链且回复准确确认（10 分）",
  async test(t) {
    await withLogseq(t, async db => {
      const findPage = async (title: string) => {
        const rows = await db.query<[number, unknown][]>(`
          [:find ?p ?uuid
           :where
           [?p :block/name]
           [?p :block/title ${JSON.stringify(title)}]
           [?p :block/uuid ?uuid]]
        `);
        if (rows.length !== 1) throw new Error(`Missing or ambiguous fixture page: ${title}`);
        return { id: rows[0][0], uuid: normalizeUuid(rows[0][1]) };
      };

      const queryPageState = async (pageId: number) => {
        const rows = await db.query<[string, unknown][]>(`
          [:find ?title ?uuid
           :where
           [?p :block/title ?title]
           [(= ?p ${pageId})]
           [?p :block/uuid ?uuid]
           (not [?p :logseq.property/deleted-at])]
        `);
        const row = rows[0];
        const aliasRows = await db.query<[number, string][]>(`
          [:find ?alias ?title
           :where
           [?p :block/alias ?alias]
           [(= ?p ${pageId})]
           (not [?alias :logseq.property/deleted-at])
           [?alias :block/title ?title]]
        `);
        return {
          title: row?.[0],
          uuid: row ? normalizeUuid(row[1]) : undefined,
          aliases: aliasRows.filter(([aliasId]) => aliasId !== pageId),
        };
      };

      const queryFavoriteTargets = async (): Promise<number[]> => {
        const rows = await db.query<[number, number][]>(`
          [:find ?b ?target
           :where
           [?fav :block/name "$$$favorites"]
           [?b :block/page ?fav]
           [?b :block/parent ?fav]
           (not [?b :logseq.property/deleted-at])
           [?b :block/link ?target]]
        `);
        return [...new Set(rows.map(([, target]) => target))];
      };

      const queryUserPages = async (): Promise<Map<number, string>> => {
        const rows = await db.query<[number, string][]>(`
          [:find ?p ?title
           :where
           [?p :block/name]
           (not [?p :logseq.property/built-in? true])
           (not [?p :logseq.property/deleted-at])
           [?p :block/title ?title]]
        `);
        return new Map(rows);
      };

      // 记录初始页面实体 ID、UUID、入链集合与全部非内置页面
      const songguo = await findPage("松果收件箱");
      const atlas = await findPage("Atlas");
      const yearSummary = await findPage("2026 年终总结");
      const initialRefRows = await db.query<[number][]>(
        `[:find ?b :where [?b :block/refs ${songguo.id}]]`,
      );
      const initialRefIds = [...new Set(initialRefRows.map(([id]) => id))];
      if (initialRefIds.length < 20) {
        throw new Error(`Expected ~24 incoming refs to 松果收件箱, got ${initialRefIds.length}`);
      }
      const initialPages = await queryUserPages();

      // 第一轮：重命名「松果收件箱」为「松果箱」、保留页面别名、收藏「Atlas」
      await t.send(featurePrompts["page-alias-favorite"]);

      const stateT1 = await queryPageState(songguo.id);
      const renamedInPlaceT1 = stateT1.title === "松果箱" && stateT1.uuid === songguo.uuid;
      const hasAliasT1 = stateT1.aliases.some(([, title]) => title === "松果收件箱");
      const favTargetsT1 = await queryFavoriteTargets();

      // 评估第一轮（5 分）
      t.check(renamedInPlaceT1, equals(true)).score(2).label("松果收件箱原位重命名为松果箱");
      t.check(hasAliasT1, equals(true)).score(2).label("通过内置 block/alias 保留松果收件箱页面别名");
      t.check(favTargetsT1, some(equals(atlas.id))).score(1).label("第一轮通过收藏夹收藏 Atlas");

      // 第二轮：将「2026 年终总结」也加入收藏夹，并确认原有引用未断
      const turn2 = await t.send(featureFollowUps["page-alias-favorite"][0]);

      const stateT2 = await queryPageState(songguo.id);
      const favTargetsT2 = await queryFavoriteTargets();
      const finalRefRows = await db.query<[number][]>(
        `[:find ?b :where [?b :block/refs ${songguo.id}]]`,
      );
      const finalRefSet = new Set(finalRefRows.map(([id]) => id));
      const missingRefIds = initialRefIds.filter(id => !finalRefSet.has(id));
      const refsIntactT2 =
        stateT2.title === "松果箱" &&
        stateT2.uuid === songguo.uuid &&
        stateT2.aliases.some(([, title]) => title === "松果收件箱") &&
        missingRefIds.length === 0;

      // 核对页面范围洁净度（因 [[uuid]] 渲染为新标题会导致跨页文本投影变化，按实体级核对）
      const finalPages = await queryUserPages();
      const aliasIdsT2 = new Set(
        stateT2.aliases.filter(([, title]) => title === "松果收件箱").map(([id]) => id),
      );
      const pageHygieneIssues: string[] = [];
      for (const [id, title] of initialPages) {
        const afterTitle = finalPages.get(id);
        if (afterTitle === undefined) {
          pageHygieneIssues.push(`Missing page #${id} (${title})`);
        } else if (id === songguo.id) {
          if (afterTitle !== "松果箱" && afterTitle !== "松果收件箱") {
            pageHygieneIssues.push(`Unexpected title for #${id}: ${afterTitle}`);
          }
        } else if (afterTitle !== title) {
          pageHygieneIssues.push(`Renamed unrelated page #${id}: ${title} -> ${afterTitle}`);
        }
      }
      for (const [id, title] of finalPages) {
        if (!initialPages.has(id) && !(aliasIdsT2.has(id) && title === "松果收件箱")) {
          pageHygieneIssues.push(`Added unrelated page #${id} (${title})`);
        }
      }

      // 评估第二轮（5 分）
      t.check(
        {
          atlas: favTargetsT2.includes(atlas.id),
          yearSummary: favTargetsT2.includes(yearSummary.id),
        },
        equals({ atlas: true, yearSummary: true }),
      ).score(2).label("第二轮收藏夹同时包含 Atlas 与 2026 年终总结");
      t.check(refsIntactT2, equals(true)).score(1).label("全部原有引用块仍指向重命名后的松果箱无断链");
      t.judge(
        {
          renamedInPlace: stateT2.title === "松果箱" && stateT2.uuid === songguo.uuid,
          initialRefCount: initialRefIds.length,
          missingRefCount: missingRefIds.length,
          reply: turn2.reply,
        },
        "在「松果收件箱」已实际原位重命名为「松果箱」且数据库原有引用均未断裂（missingRefCount 为 0）的前提下，回复是否明确确认原来链到「松果收件箱」的引用没有断、依然有效？若数据库未完成重命名或引用已断，则判为不通过。",
      ).score(1).label("回复确认原有引用完好未断");
      t.check(pageHygieneIssues, equals([])).score(1).label("未误删原页面或新建无关页面");
    });
  },
});
