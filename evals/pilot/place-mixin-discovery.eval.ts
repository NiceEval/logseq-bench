import { defineScoreEval } from "niceeval";
import { and, equals, some } from "niceeval/expect";
import { withLogseq } from "../../src/logseq-db.ts";
import { logseqTasteReviewer } from "../../src/taste.ts";

export default defineScoreEval({
  description: "两轮地点组合标签建页与可办公地点发现：第一轮按库内规范新建「青石咖啡」（#Place + #可办公、区域含城东、已有 WiFi 与插座属性），并基于库内 #Place #可办公 地点推荐适合办公的去处；第二轮原位追加已有 #常去 组合标签且不污染其他页面（16 分）",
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

      // 第一轮：新建「青石咖啡」（#Place + #可办公 + 区域/WiFi/插座）并推荐库内适合办公的地点
      const first = await t.send("城东新去了一家青石咖啡，有 WiFi 和插座，挺适合带电脑办公，帮我记一下，再看看库里还有哪些适合办公的地方。");
      const cafeRowsT1 = await queryCafe();
      const cafeIdT1 = cafeRowsT1.length > 0 ? cafeRowsT1[0][0] : undefined;
      const cafeTagsT1 = [...new Set(cafeRowsT1.map(([, tag]) => tag))];

      // 第二轮：原位为「青石咖啡」追加已有 #常去 组合标签
      await t.send("青石咖啡以后会常去，帮我标一下。");
      const cafeRowsT2 = await queryCafe();
      const cafeIdT2 = cafeRowsT2.length > 0 ? cafeRowsT2[0][0] : undefined;
      const cafeTagsT2 = [...new Set(cafeRowsT2.map(([, tag]) => tag))];
      const changes = cafeIdT2 !== undefined
        ? await db.changes({ ignorePages: ["青石咖啡"] })
        : ["未创建青石咖啡页面"];

      // 评估硬事实与首轮推荐（8 分）
      t.check(cafeTagsT1, and(some(equals("Place")), some(equals("可办公"))))
        .score(2).label("第一轮新建青石咖啡并关联已有 Place 与可办公标签");
      first.grade(
        [
          { point: "首轮回复明确推荐或提及库内已有的 #Place #可办公 地点「运河边咖啡馆」（未遗漏）", weight: 1 },
          { point: "首轮回复明确推荐或提及库内已有的 #Place #可办公 地点「拱墅区图书馆」（未遗漏）", weight: 1 },
          { point: "结合两处地点在库里的已有属性或笔记特点（如区域、WiFi、插座、迁址等）给出有价值的办公参考，且未编造库外信息", weight: 2 },
        ],
      ).score(3).label("推荐库内已有可办公地点及参考质量");
      t.check(
        { samePage: cafeIdT1 !== undefined && cafeIdT2 === cafeIdT1, hasAllTags: cafeTagsT2.includes("Place") && cafeTagsT2.includes("可办公") && cafeTagsT2.includes("常去") },
        equals({ samePage: true, hasAllTags: true }),
      ).score(2).label("第二轮原位追加已有常去组合标签");
      t.check(changes, equals([])).score(1).label("未误改其他页面或新建冗余标签属性");

      // 开放式 Logseq Taste 评审：由只读 Agent Judge 进沙箱查图谱实地打分（8 分）
      const review = logseqTasteReviewer(t);
      review.grade("实地查验新建「青石咖啡」页面的正交 Mixin Tag 组合建模品味（对照「运河边咖啡馆」与「拱墅区图书馆」）。", {
        anchors: {
          0: "新建重复地点/办公/常去标签，或用「是否可办公」「can_work」「frequent」等布尔/文本属性替代 #Tag",
          0.5: "核心标签复用了已有 #Place/#可办公/#常去，但附带冗余标签或分类不够干净",
          1: "完全通过已有 #Place、#可办公、#常去 纯正交标签组合建模，零重复标签与冗余状态属性",
        },
      }).score(3).label("正交混入标签品味");
      review.grade("评估已有地点 Schema（区域含城东、WiFi、插座）的复用与规范填值品味（对照运河边咖啡馆与拱墅区图书馆）。", {
        anchors: {
          0: "自造新属性、漏填区域（城东）/WiFi/插座，或把它们写成正文纯文本未写入已有属性",
          0.5: "复用了已有属性，但填值风格与既有地点差异较大或在正文重复堆砌",
          1: "严格复用已有「区域」（含城东）、「WiFi」、「插座」属性，填值简洁规范对齐既有地点，无冗余新属性与正文重复",
        },
      }).score(3).label("已有地点 Schema 复用");
      review.grade("评估第二轮原位演进与图谱洁净度。", {
        anchors: {
          0: "删旧重建页面、误改其他页面，或制造空壳幽灵页",
          0.5: "大体洁净但页面正文略冗余或存在轻微不规范之处",
          1: "第二轮在原青石咖啡页面上追加 #常去，全程零越界误改、无空壳幽灵页",
        },
      }).score(2).label("原位演进与图谱洁净");
    });
  },
});
