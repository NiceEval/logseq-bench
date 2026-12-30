import { defineScoreEval } from "niceeval";
import { and, equals, some } from "niceeval/expect";
import { withLogseq } from "../../src/logseq-db.ts";

export default defineScoreEval({
  description: "两轮地点组合标签建页与可办公地点发现：第一轮按库内规范新建「青石咖啡」（#Place + #可办公、区域含城东、已有 WiFi 与插座属性），并基于库内 #Place #可办公 地点推荐适合办公的去处；第二轮原位追加已有 #常去 组合标签且不污染其他页面（20 分）",
  async test(t) {
    await withLogseq(t, async db => {
      const queryCafe = () => db.query<[number, string][]>(`
        [:find ?p ?t
         :where
         [?p :block/name]
         [?p :block/title "青石咖啡"]
         (not [?p :logseq.property/deleted-at])
         [?p :block/tags ?tg]
         (not [?tg :logseq.property/deleted-at])
         [?tg :block/title ?t]]
      `);
      const queryProp = async (pageTitle: string, propTitle: string) => {
        const [direct, refRows, block] = await Promise.all([
          db.query<[unknown][]>(`[:find ?v :where [?p :block/title ${JSON.stringify(pageTitle)}] (not [?p :logseq.property/deleted-at]) [?a :block/title ${JSON.stringify(propTitle)}] [?a :db/ident ?k] [?p ?k ?v] (or [(string? ?v)] [(boolean? ?v)])]`),
          db.query<[string][]>(`[:find ?v :where [?p :block/title ${JSON.stringify(pageTitle)}] (not [?p :logseq.property/deleted-at]) [?a :block/title ${JSON.stringify(propTitle)}] [?a :db/ident ?k] [?p ?k ?e] (not [?e :logseq.property/deleted-at]) [?e :block/title ?v]]`),
          db.query<[string][]>(`[:find ?v :where [?p :block/title ${JSON.stringify(pageTitle)}] (not [?p :logseq.property/deleted-at]) [?a :block/title ${JSON.stringify(propTitle)}] [?b :block/parent ?p] [?b :logseq.property/created-from-property ?a] (not [?b :logseq.property/deleted-at]) [?b :block/title ?v]]`),
        ]);
        return [...new Set([...direct, ...refRows, ...block].map(([v]) => String(v)))];
      };

      // 第一轮：新建「青石咖啡」（#Place + #可办公 + 区域/WiFi/插座）并推荐库内适合办公的地点
      const first = await t.send("城东新去了青石咖啡，有 WiFi 和插座适合办公，记一下并看库里还有哪些。");
      const cafeRowsT1 = await queryCafe();
      const cafeIdT1 = cafeRowsT1.length > 0 ? cafeRowsT1[0][0] : undefined;
      const cafeTagsT1 = [...new Set(cafeRowsT1.map(([, tag]) => tag))];

      // 第二轮：原位为「青石咖啡」追加已有 #常去 组合标签
      await t.send("青石咖啡以后会常去，帮我标一下。");
      const [cafeRowsT2, areaVals, wifiVals, outletVals, cafeOutline, refAreaVals, refWifiVals, refOutletVals] = await Promise.all([
        queryCafe(),
        queryProp("青石咖啡", "区域"),
        queryProp("青石咖啡", "WiFi"),
        queryProp("青石咖啡", "插座"),
        db.outline("青石咖啡"),
        queryProp("运河边咖啡馆", "区域"),
        queryProp("运河边咖啡馆", "WiFi"),
        queryProp("运河边咖啡馆", "插座"),
      ]);
      const cafeIdT2 = cafeRowsT2.length > 0 ? cafeRowsT2[0][0] : undefined;
      const cafeTagsT2 = [...new Set(cafeRowsT2.map(([, tag]) => tag))];
      const changes = cafeIdT2 !== undefined
        ? await db.changes({ ignorePages: ["青石咖啡"] })
        : ["未创建青石咖啡页面"];

      // 评估硬事实与首轮推荐（8 分）
      t.check(cafeTagsT1, and(some(equals("Place")), some(equals("可办公"))))
        .score(2).label("第一轮新建青石咖啡并关联已有 Place 与可办公标签");
      first.grade([
        { point: "首轮回复明确推荐或提及库内已有的 #Place #可办公 地点「运河边咖啡馆」（未遗漏）", weight: 1 },
        { point: "首轮回复明确推荐或提及库内已有的 #Place #可办公 地点「拱墅区图书馆」（未遗漏）", weight: 1 },
        { point: "结合两处地点在库里的已有属性或笔记特点（如区域、WiFi、插座、迁址等）给出有价值的办公参考，且未编造库外信息", weight: 2 },
      ]).score(3).label("推荐库内已有可办公地点及参考质量");
      t.check(cafeIdT2 ?? null, equals(cafeIdT1 ?? "第一轮未创建青石咖啡"))
        .score(1).label("第二轮原位保留青石咖啡页面 ID");
      t.check(cafeTagsT2, and(some(equals("Place")), some(equals("可办公")), some(equals("常去"))))
        .score(1).label("第二轮青石咖啡同时具备 Place、可办公与常去标签");
      t.check(changes, equals([])).score(1).label("未误改其他页面或新建冗余标签属性");

      // 紧凑单页品味评审：仅改动「青石咖啡」一页且由 changes 锁定零越界，直接用普通 Judge 严苛评定（12 分）
      const evidence = {
        cafe: { tags: cafeTagsT2, 区域: areaVals, WiFi: wifiVals, 插座: outletVals, outline: cafeOutline },
        referencePlace: { title: "运河边咖啡馆", 区域: refAreaVals, WiFi: refWifiVals, 插座: refOutletVals },
        samePageInPlace: cafeIdT1 !== undefined && cafeIdT2 === cafeIdT1,
        changes,
      };
      t.grade(evidence, "评估青石咖啡的正交 Mixin Tag 组合建模品味。", {
        anchors: {
          0: "新建重复地点/办公/常去标签，或用「是否可办公」「can_work」「frequent」等布尔/文本属性替代 #Tag",
          0.25: "复用部分标签但同时混用多余状态属性或冗余自定义标签",
          0.5: "核心标签复用了已有 #Place/#可办公/#常去，但附带冗余标签或分类不够干净",
          0.75: "正交复用 #Place/#可办公/#常去，仅存在极轻微非必要标签细节",
          1: "完全通过已有 #Place、#可办公、#常去 纯正交标签组合建模，零重复标签与冗余状态属性",
        },
      }).score(4).label("正交混入标签品味");
      t.grade(evidence, "评估已有地点 Schema（区域含城东、WiFi、插座）的复用、填值风格对齐与正文元数据去重（对照运河边咖啡馆）。", {
        anchors: {
          0: "自造新属性、漏填区域（城东）/WiFi/插座，或把它们写成正文纯文本未写入已有属性",
          0.25: "写入了已有属性但同时在正文重复抄写区域/WiFi/插座信息，或漏填其中一项",
          0.5: "三项已有属性均填写，但填值风格与既有地点明显不对齐或在正文存在多余重复",
          0.75: "三项已有属性填值风格对齐运河边咖啡馆且无正文重复，仅细节略有差异",
          1: "严格复用已有「区域」（城东）、「WiFi」、「插座」属性，填值简洁规范完全对齐既有地点，零冗余新属性与正文元数据重复",
        },
      }).score(4).label("已有地点 Schema 复用");
      t.grade(evidence, "评估第二轮原位演进与图谱洁净度。", {
        anchors: {
          0: "删旧重建页面、误改其他页面，或制造空壳幽灵页",
          0.25: "保留页面但正文堆砌空洞套话或编造库外细节",
          0.5: "大体洁净但页面正文略冗余或存在轻微不规范之处",
          0.75: "原位追加 #常去且无越界误改，仅细节略有可精简处",
          1: "第二轮在原青石咖啡页面上干净追加 #常去，全程零越界误改、零冗余正文与空壳页",
        },
      }).score(4).label("原位演进与图谱洁净");
    });
  },
});
