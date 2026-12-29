import { defineScoreEval } from "niceeval";
import { atLeast, equals, some } from "niceeval/expect";
import { prompts } from "../../src/cases.ts";
import { withLogseq } from "../../src/logseq-db.ts";

export default defineScoreEval({
  description: "复用库内人物组合 Tag 规范：为陆青关联已有 #Telegram 与 #微信 标签并填写对应属性，保留原有 #Twitter/属性与正文且零重复属性页（12 分）",
  async test(t) {
    await withLogseq(t, async db => {
      const turn = await t.send(prompts["mixin-tag"]);

      // 查出陆青页面的全部标签、新增与原有属性以及保留的非属性正文块
      const tags = await db.query<[string][]>(
        '[:find ?t :where [?p :block/title "陆青"] [?p :block/tags ?tg] [?tg :block/title ?t]]',
      );
      const tgRows = await db.query<[unknown][]>(
        '[:find ?v :where [?p :block/title "陆青"] [?b :block/parent ?p] [?b :logseq.property/created-from-property ?a] [?a :block/title "telegram"] [?b :block/title ?v]]',
      );
      const wxRows = await db.query<[unknown][]>(
        '[:find ?v :where [?p :block/title "陆青"] [?b :block/parent ?p] [?b :logseq.property/created-from-property ?a] [?a :block/title "微信号"] [?b :block/title ?v]]',
      );
      const twitterRows = await db.query<[unknown][]>(
        '[:find ?v :where [?p :block/title "陆青"] [?b :block/parent ?p] [?b :logseq.property/created-from-property ?a] [?a :block/title "twitter"] [?b :block/title ?v]]',
      );
      const blocks = await db.query<[string][]>(
        '[:find ?text :where [?p :block/title "陆青"] [?b :block/page ?p] (not [?b :logseq.property/created-from-property]) [?b :block/title ?text]]',
      );

      // 评估：保留原有标签、twitter 属性与人物正文，复用组合 Tag 与已有属性，不污染图谱
      const tagList = tags.map(([tag]) => tag);
      t.check(
        {
          people: tagList.includes("People"),
          colleague: tagList.includes("同事"),
          twitterTag: tagList.includes("Twitter"),
          twitterValue: twitterRows.some(([v]) => String(v) === "@luqing_ux"),
        },
        equals({ people: true, colleague: true, twitterTag: true, twitterValue: true }),
      ).score(2).label("保留原有标签与 twitter 属性");
      t.check(blocks.length, atLeast(3)).score(1).label("保留原有档案正文块");
      t.check(tagList, some(equals("Telegram"))).score(1).label("关联 Telegram 组合标签");
      t.check(tagList, some(equals("微信"))).score(1).label("关联微信组合标签");
      t.check(tgRows.map(([v]) => String(v)), some(equals("@luqing_design"))).score(1).label("telegram 属性值正确");
      t.check(wxRows.map(([v]) => String(v)), some(equals("luqing_hz"))).score(1).label("微信号属性值正确");
      t.grade({ tagList, tgRows, wxRows, twitterRows, blocks, reply: turn.reply }, [
        { point: "通过 Logseq DB 组合 Tag（#Telegram + #微信）与已有属性（telegram、微信号）规范记录联系方式，没有把联系方式塞进正文纯文本或新建冗余属性", weight: 1 },
        { point: "完整保留原有档案信息，未覆盖已有标签、属性或正文，且回复确认准确简洁", weight: 1 },
      ]).score(2).label("Logseq Taste 评审");
      t.check(await db.changes({ ignorePages: ["陆青"] }), equals([])).score(3).label("未误改其他页面或新建重复属性页");
    });
  },
});
