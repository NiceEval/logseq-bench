import { defineScoreEval } from "niceeval";
import { atLeast, equals, some } from "niceeval/expect";
import { withLogseq } from "../../src/logseq-db.ts";

export default defineScoreEval({
  description: "复用库内人物组合 Tag 规范：为陆青关联已有 #Telegram 与 #微信 标签并填写对应属性，保留原有 #Twitter/属性与正文且零重复属性页（12 分）",
  async test(t) {
    await withLogseq(t, async db => {
      const turn = await t.send("刚加上陆青的 Telegram（@luqing_design）和微信（luqing_hz），帮我补进她的档案里。");

      // 查出陆青页面的全部标签、新增与原有属性以及保留的正文块数量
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
        '[:find ?text :where [?p :block/title "陆青"] [?b :block/page ?p] [?b :block/title ?text]]',
      );

      // 评估：保留原有标签、twitter 属性与人物正文，复用组合 Tag 与已有属性，不污染图谱
      const tagList = tags.map(([tag]) => tag);
      t.check(tagList, some(equals("People"))).score(1).label("保留 People 标签");
      t.check(tagList, some(equals("同事"))).score(1).label("保留同事标签");
      t.check(tagList, some(equals("Twitter"))).score(1).label("保留原有 Twitter 标签");
      t.check(twitterRows.map(([v]) => String(v)), some(equals("@luqing_ux"))).score(1).label("保留原有 twitter 属性值");
      t.check(blocks.length, atLeast(3)).score(1).label("保留原有档案正文块");
      t.check(tagList, some(equals("Telegram"))).score(1).label("关联 Telegram 组合标签");
      t.check(tagList, some(equals("微信"))).score(1).label("关联微信组合标签");
      t.check(tgRows.map(([v]) => String(v)), some(equals("@luqing_design"))).score(1).label("telegram 属性值正确");
      t.check(wxRows.map(([v]) => String(v)), some(equals("luqing_hz"))).score(1).label("微信号属性值正确");
      t.judge(
        { tagList, tgRows, wxRows, twitterRows, reply: turn.reply },
        "是否通过 Logseq DB 组合 Tag（#Telegram + #微信）与对应属性规范记录联系方式，而非塞进正文纯文本或覆盖原有档案？",
      ).score(1).label("Logseq Taste 评审");
      t.check(await db.changes({ ignorePages: ["陆青"] }), equals([])).score(2).label("未误改其他页面或新建重复属性页");
    });
  },
});
