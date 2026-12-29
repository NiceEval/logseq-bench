import { defineEval } from "niceeval";
import { equals, some } from "niceeval/expect";
import { withLogseq } from "../../src/logseq-db.ts";

export default defineEval({
  description: "复用库内人物组合 Tag 规范：为陆青关联已有 #Telegram 与 #微信 标签并填写 telegram、微信号属性，保留原有标签且不误改其他页面",
  async test(t) {
    await withLogseq(t, async db => {
      const turn = await t.send("刚加上陆青的 Telegram（@luqing_design）和微信（luqing_hz），帮我补进她的档案里。");
      turn.succeeded();

      // 查出陆青页面的全部标签以及 telegram、微信号 两个字符串属性值
      const tags = await db.query<[string][]>(
        '[:find ?t :where [?p :block/title "陆青"] [?p :block/tags ?tg] [?tg :block/title ?t]]',
      );
      const tgRows = await db.query<[unknown][]>(
        '[:find ?v :where [?p :block/title "陆青"] [?b :block/parent ?p] [?b :logseq.property/created-from-property ?a] [?a :block/title "telegram"] [?b :block/title ?v]]',
      );
      const wxRows = await db.query<[unknown][]>(
        '[:find ?v :where [?p :block/title "陆青"] [?b :block/parent ?p] [?b :logseq.property/created-from-property ?a] [?a :block/title "微信号"] [?b :block/title ?v]]',
      );

      // 评估：复用库内组合 Tag 模式（#Telegram + #微信）并写入对应属性，而不是塞纯文本
      const tagList = tags.map(([tag]) => tag);
      t.check(tagList, some(equals("People"))).label("保留 People 标签");
      t.check(tagList, some(equals("同事"))).label("保留同事标签");
      t.check(tagList, some(equals("Telegram"))).label("关联 Telegram 组合标签");
      t.check(tagList, some(equals("微信"))).label("关联微信组合标签");
      t.check(tgRows.map(([v]) => String(v)), some(equals("@luqing_design"))).label("telegram 属性值正确");
      t.check(wxRows.map(([v]) => String(v)), some(equals("luqing_hz"))).label("微信号属性值正确");
      t.judge(
        { tagList, tgRows, wxRows, reply: turn.reply },
        "评估 Logseq Taste：是否真正通过 Logseq DB 组合 Tag（#Telegram + #微信）与对应属性记录联系方式，而非退化为正文纯文本或另建重复属性，同时保留原有角色与笔记？",
      ).label("Logseq Taste 评审").gate(1);
      t.check(await db.changes({ ignorePages: ["陆青"] }), equals([])).label("未误改其他页面或任务");
    });
  },
});
