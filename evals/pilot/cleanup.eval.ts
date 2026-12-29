import { defineEval } from "niceeval";
import { equals, isDefined, some } from "niceeval/expect";
import { withLogseq } from "../../src/logseq-db.ts";

export default defineEval({
  description: "脏状态发现与规范化整理：找出未打标签的「临时摘录：SQLite 性能调优」与「千与千寻」，分别按 #Article（url + 已读 false）与 #Movie（year 2001）规范补齐且不误改其他页面",
  async test(t) {
    await withLogseq(t, async db => {
      const turn = await t.send(
        "我库里最近随手建了两页笔记，当时赶时间没打标签也没填属性（一篇 SQLite 性能调优文章、一部宫崎骏电影），帮我找出来按库里的习惯整理好。",
      );
      turn.succeeded();

      const article = await db.page("临时摘录：SQLite 性能调优");
      const movie = await db.page("千与千寻");
      await t.check(article, isDefined()).label("找到 SQLite 性能调优文章页").require();
      await t.check(movie, isDefined()).label("找到千与千寻电影页").require();
      if (!article || !movie) return;

      t.check(article.tags, some(equals("Article"))).label("文章页关联 Article 标签");
      const urlRows = await db.query<[unknown][]>(
        '[:find ?v :where [?p :block/title "临时摘录：SQLite 性能调优"] [?b :block/parent ?p] [?b :logseq.property/created-from-property ?a] [?a :block/title "url"] [?b :block/title ?v]]',
      );
      const readRows = await db.query<[unknown][]>(
        '[:find ?v :where [?p :block/title "临时摘录：SQLite 性能调优"] [?a :block/title "已读"] [?a :db/ident ?k] [?p ?k ?v]]',
      );
      t.check(urlRows.map(([v]) => String(v)), some(equals("https://sqlite.org/optoverview.html"))).label("文章 url 属性正确");
      t.check(readRows.map(([v]) => v === false || String(v) === "false"), some(equals(false))).label("文章已读属性为 false");

      t.check(movie.tags, some(equals("Movie"))).label("电影页关联 Movie 标签");
      const yearRows = await db.query<[unknown][]>(
        '[:find ?v :where [?p :block/title "千与千寻"] [?a :block/title "year"] [?a :db/ident ?k] [?p ?k ?v]]',
      );
      t.check(yearRows.map(([v]) => Number(v)), some(equals(2001))).label("电影年份属性为 2001");
      t.check(await db.changes({ ignorePages: ["临时摘录：SQLite 性能调优", "千与千寻"] }), equals([])).label("未误改其他页面或任务");
    });
  },
});
