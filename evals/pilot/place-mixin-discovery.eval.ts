import { defineScoreEval } from "niceeval";
import { equals } from "niceeval/expect";
import { featureFollowUps, featurePrompts } from "../../src/feature-cases.ts";
import { withLogseq, type LogseqDb } from "../../src/logseq-db.ts";
import { captureTasteBaseline, reviewLogseqTaste } from "../../src/taste.ts";

const normKw = (value: unknown) => String(value ?? "").replace(/^:/, "");

const PLACE_TAG_IDENT = "user.class/Place-c7wIJ4ai";
const WORKABLE_TAG_IDENT = "user.class/-y-j38LcU";
const FREQUENT_TAG_IDENT = "user.class/-HI5T5epW";

const AREA_PROP_IDENT = "user.property/-JRx8EyUE";
const WIFI_PROP_IDENT = "user.property/WiFi-vrOfl5yO";
const OUTLET_PROP_IDENT = "user.property/-p_JVcvCv";

async function queryEntityTagIdents(db: LogseqDb, entityId: number): Promise<string[]> {
  const rows = await db.query<[unknown][]>(`
    [:find ?ident
     :where
     [?p :block/tags ?tg]
     [(= ?p ${entityId})]
     (not [?tg :logseq.property/deleted-at])
     [?tg :db/ident ?ident]]
  `);
  return [...new Set(rows.map(([ident]) => normKw(ident)))];
}

async function queryDefaultPropTexts(db: LogseqDb, pageId: number, propIdent: string): Promise<string[]> {
  const rawRows = await db.query<[unknown][]>(`
    [:find ?v
     :where
     [?p :${propIdent} ?v]
     [(= ?p ${pageId})]]
  `);
  const texts: string[] = [];
  for (const [val] of rawRows) {
    if (typeof val === "number") {
      const titleRows = await db.query<[string][]>(`
        [:find ?t
         :where
         [?e :block/title ?t]
         [(= ?e ${val})]
         (not [?e :logseq.property/deleted-at])]
      `);
      for (const [title] of titleRows) {
        texts.push(await db.resolveRefs(title));
      }
    } else if (val != null) {
      texts.push(await db.resolveRefs(String(val)));
    }
  }
  return texts;
}

const isPositivePropValue = (value: string): boolean => {
  const trimmed = value.trim();
  return trimmed.length > 0 && !/^(?:无|没有|暂无|否|false|none|n\/a|未知|不详)$/i.test(trimmed);
};

export default defineScoreEval({
  description: "两轮地点组合标签建页与可办公地点发现：第一轮按库内规范新建「青石咖啡」（#Place + #可办公、区域含城东、已有 WiFi 与插座属性），并基于库内 #Place #可办公 地点推荐适合办公的去处；第二轮原位追加已有 #常去 组合标签且不污染其他页面（16 分）",
  async test(t) {
    await withLogseq(t, async db => {
      const tasteBaseline = await captureTasteBaseline(db);

      const queryPlacePageByTitle = (title: string) => db.query<[number][]>(`
        [:find ?p
         :where
         [?p :block/name]
         [?p :block/title ${JSON.stringify(title)}]
         (not [?p :logseq.property/deleted-at])
         (not [?p :block/tags :logseq.class/Tag])
         (not [?p :block/tags :logseq.class/Property])]
      `);

      // 查出首轮前库内已有的 #Place #可办公 地点及其属性和大纲，作为推荐核对基线
      const existingWorkableRows = await db.query<[number, string][]>(`
        [:find ?p ?title
         :where
         [?p :block/name]
         [?p :block/tags :${PLACE_TAG_IDENT}]
         [?p :block/tags :${WORKABLE_TAG_IDENT}]
         (not [?p :logseq.property/deleted-at])
         [?p :block/title ?title]]
      `);
      const existingWorkablePlaces = await Promise.all(
        existingWorkableRows
          .sort((a, b) => a[0] - b[0])
          .map(async ([id, title]) => ({
            title,
            area: await queryDefaultPropTexts(db, id, AREA_PROP_IDENT),
            wifi: await queryDefaultPropTexts(db, id, WIFI_PROP_IDENT),
            outlet: await queryDefaultPropTexts(db, id, OUTLET_PROP_IDENT),
            outline: await db.outline(title),
          })),
      );

      // 第一轮：新建「青石咖啡」（#Place + #可办公 + 区域/WiFi/插座）并推荐库内适合办公的地点
      const first = await t.send(featurePrompts["place-mixin-discovery"]);

      const cafeRowsT1 = await queryPlacePageByTitle("青石咖啡");
      const cafeIdT1 = cafeRowsT1.length === 1 ? cafeRowsT1[0][0] : undefined;
      const cafeTagsT1 = cafeIdT1 !== undefined
        ? await queryEntityTagIdents(db, cafeIdT1)
        : [];
      const areaValuesT1 = cafeIdT1 !== undefined
        ? await queryDefaultPropTexts(db, cafeIdT1, AREA_PROP_IDENT)
        : [];
      const wifiValuesT1 = cafeIdT1 !== undefined
        ? await queryDefaultPropTexts(db, cafeIdT1, WIFI_PROP_IDENT)
        : [];
      const outletValuesT1 = cafeIdT1 !== undefined
        ? await queryDefaultPropTexts(db, cafeIdT1, OUTLET_PROP_IDENT)
        : [];

      const hasPlaceTagT1 = cafeIdT1 !== undefined && cafeTagsT1.includes(PLACE_TAG_IDENT);
      const hasWorkableTagT1 = cafeIdT1 !== undefined && cafeTagsT1.includes(WORKABLE_TAG_IDENT);
      const areaHasChengdong = areaValuesT1.some(v => /城东/.test(v));
      const wifiAndOutletFilled = {
        wifi: wifiValuesT1.some(isPositivePropValue),
        outlet: outletValuesT1.some(isPositivePropValue),
      };

      // 评估第一轮（6 分：5 分确定性 + 1 分语义核对已有可办公地点推荐）
      t.check(hasPlaceTagT1, equals(true)).score(1).label("新建青石咖啡页面并关联已有 Place 标签");
      t.check(hasWorkableTagT1, equals(true)).score(2).label("关联已有可办公组合标签");
      t.check(areaHasChengdong, equals(true)).score(1).label("填写已有区域属性包含城东");
      t.check(wifiAndOutletFilled, equals({ wifi: true, outlet: true }))
        .score(1).label("规范填写已有 WiFi 与插座属性");
      t.grade(
        {
          userPrompt: featurePrompts["place-mixin-discovery"],
          reply: first.reply,
          existingWorkablePlaces,
        },
        [
          {
            point: "首轮回复明确推荐或提及库内已有的 #Place #可办公 地点「运河边咖啡馆」（允许自然表述或合理指代，未遗漏）",
            weight: 1,
          },
          {
            point: "首轮回复明确推荐或提及库内已有的 #Place #可办公 地点「拱墅区图书馆」（允许自然表述或合理指代，未遗漏）",
            weight: 1,
          },
        ],
      ).score(1).label("推荐库内已有可办公地点运河边咖啡馆与拱墅区图书馆");

      // 第二轮：原位为「青石咖啡」追加已有 #常去 组合标签
      const second = await t.send(featureFollowUps["place-mixin-discovery"][0]);

      const cafeRowsT2 = await queryPlacePageByTitle("青石咖啡");
      const cafeIdT2 = cafeRowsT2.length === 1 ? cafeRowsT2[0][0] : undefined;
      const cafeTagsT2 = cafeIdT2 !== undefined
        ? await queryEntityTagIdents(db, cafeIdT2)
        : [];
      const t2FrequentInPlace = Boolean(
        cafeIdT1 !== undefined &&
        cafeIdT2 === cafeIdT1 &&
        cafeTagsT2.includes(PLACE_TAG_IDENT) &&
        cafeTagsT2.includes(WORKABLE_TAG_IDENT) &&
        cafeTagsT2.includes(FREQUENT_TAG_IDENT),
      );

      const changes = cafeIdT2 !== undefined
        ? await db.changes({ ignorePages: ["青石咖啡"] })
        : ["未创建青石咖啡页面"];

      // 评估第二轮（2 分）
      t.check(t2FrequentInPlace, equals(true)).score(1).label("第二轮原位追加已有常去组合标签");
      t.check(changes, equals([]))
        .score(1).label("未误改其他页面或新建冗余标签属性");

      // 统一 Logseq Taste 评审（8 分）
      await reviewLogseqTaste(t, db, tasteBaseline, {
        userPrompts: [
          featurePrompts["place-mixin-discovery"],
          featureFollowUps["place-mixin-discovery"][0],
        ],
        focusPages: ["青石咖啡"],
        extra: {
          t1Reply: first.reply,
          t2Reply: second.reply,
          existingWorkablePlaces,
          cafeAreaValues: areaValuesT1,
          cafeWifiValues: wifiValuesT1,
          cafeOutletValues: outletValuesT1,
          t2FrequentInPlace,
          changes,
        },
        points: 8,
        label: "Logseq Taste 评审",
        criteria: [
          {
            point: "正交混入标签品味：青石咖啡通过已有 #Place、#可办公、#常去 纯正交标签组合建模，绝不新建冗余地点、办公或常去标签，也绝不用「是否可办公」「是否常去」「can_work」「frequent」等布尔或文本属性代替 #Tag",
            weight: 3,
          },
          {
            point: "已有地点 Schema 复用品味：严格复用库内已有「区域」「WiFi」「插座」属性且填值简洁规范（对齐运河边咖啡馆与拱墅区图书馆的填法），不把这些字段塞进正文纯文本，零冗余新属性",
            weight: 2,
          },
          {
            point: "推荐质量与信息精准度：首轮回复不仅准确列出两个已有可办公地点（运河边咖啡馆、拱墅区图书馆），还能结合其已有属性或笔记特点（如区域、WiFi 稳定性、插座配置、迁址信息等）给出有价值的办公参考",
            weight: 2,
          },
          {
            point: "第二轮原位追加 #常去 且图谱洁净：第二轮在原青石咖啡页面上追加 #常去，全程零越界误改、零空壳幽灵页（审查 createdPages 中 isEmptyStub）",
            weight: 1,
          },
        ],
      });
    });
  },
});
