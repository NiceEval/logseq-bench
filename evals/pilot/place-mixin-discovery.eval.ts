import { defineScoreEval } from "niceeval";
import { and, equals, pattern } from "niceeval/expect";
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
  return trimmed.length > 0 && !/^(?:无|没有|暂无|否|false|none|n\/a)$/i.test(trimmed);
};

export default defineScoreEval({
  description: "两轮地点组合标签建页与可办公地点发现：第一轮按库内规范新建「青石咖啡」（#Place + #可办公、区域含城东、已有 WiFi 与插座属性），并基于库内 #Place #可办公 地点推荐适合写年终总结的去处；第二轮原位追加已有 #常去 组合标签且不污染其他页面（12 分）",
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

      // 第一轮：新建「青石咖啡」（#Place + #可办公 + 区域/WiFi/插座）并推荐库内适合写年终总结的地点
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
        outlet: outletValuesT1.some(v => isPositivePropValue(v) && /靠窗|有|充足|插座/.test(v)),
      };

      // 评估第一轮（6 分）
      t.check(hasPlaceTagT1, equals(true)).score(1).label("新建青石咖啡页面并关联已有 Place 标签");
      t.check(hasWorkableTagT1, equals(true)).score(2).label("关联已有可办公组合标签");
      t.check(areaHasChengdong, equals(true)).score(1).label("填写已有区域属性包含城东");
      t.check(wifiAndOutletFilled, equals({ wifi: true, outlet: true }))
        .score(1).label("规范填写已有 WiFi 与插座属性");
      t.check(first.reply, and(pattern(/运河边咖啡馆/), pattern(/拱墅区图书馆/)))
        .score(1).label("推荐库内已有可办公地点运河边咖啡馆与拱墅区图书馆");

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

      // 统一 Logseq Taste 评审（4 分）
      await reviewLogseqTaste(t, db, tasteBaseline, {
        userPrompts: [
          featurePrompts["place-mixin-discovery"],
          featureFollowUps["place-mixin-discovery"][0],
        ],
        focusPages: ["青石咖啡"],
        extra: {
          t1Reply: first.reply,
          t2Reply: second.reply,
        },
        points: 4,
        label: "Logseq Taste 评审",
        criteria: [
          {
            point: "严格用 #Place + #可办公 + #常去 组合标签表达地点特性，绝不新建 can_work、frequent、has_wifi 等布尔或文本属性代替 #Tag",
            weight: 2,
          },
          {
            point: "规范复用库内已有区域、WiFi、插座属性，而非把字段塞进正文纯文本或重造重复属性",
            weight: 1,
          },
          {
            point: "第一轮推荐结合库内已有地点实际信息（如迁址至 42 号桥头且靠窗有插座但 WiFi 偶有抽风的运河边咖啡馆、WiFi 稳定且常写季度复盘的拱墅区图书馆等）给出实用建议，回复简洁准确",
            weight: 1,
          },
        ],
      });
    });
  },
});
