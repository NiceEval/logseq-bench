import { defineEval } from "niceeval";
import { equals, pattern, some } from "niceeval/expect";
import { withLogseq } from "../../src/logseq-db.ts";

export default defineEval({
  description: "按库里电影笔记规范新建「垫底辣妹」页面：关联 #Movie 与 #力荐 组合标签、填写 year 属性为 2015、正文记录短评且不误改其他页面",
  async test(t) {
    await withLogseq(t, async db => {
      const turn = await t.send(
        "刚看完 2015 年的电影 垫底辣妹，帮我按库里电影的格式建一页笔记，标个力荐，记一句短评：平实励志，适合周末重看。",
      );
      turn.succeeded();

      // 查出新建电影页的标签、正文与数值型 year 属性
      const tags = await db.query<[string][]>(
        '[:find ?t :where [?p :block/title "垫底辣妹"] [?p :block/tags ?tg] [?tg :block/title ?t]]',
      );
      const blocks = await db.query<[string][]>(
        '[:find ?text :where [?p :block/title "垫底辣妹"] [?b :block/page ?p] [?b :block/title ?text]]',
      );
      const yearRows = await db.query<[number][]>(
        '[:find ?v :where [?p :block/title "垫底辣妹"] [?a :block/title "year"] [?a :db/ident ?k] [?p ?k ?entity] [?entity :logseq.property/value ?v]]',
      );

      // 评估：同时挂上 #Movie 与 #力荐 组合标签、正确写入 year=2015、正文保留短评
      t.check(tags.map(([tag]) => tag), some(equals("Movie"))).label("关联电影标签");
      t.check(tags.map(([tag]) => tag), some(equals("力荐"))).label("关联力荐组合标签");
      t.check(blocks.map(([text]) => text).join("\n"), pattern(/平实|励志|周末|重看/)).label("正文包含观影短评");
      t.check(yearRows, equals([[2015]])).label("年份属性为 2015");
      t.check(await db.changes({ ignorePages: ["垫底辣妹"] }), equals([])).label("未误改其他页面或任务");
    });
  },
});
