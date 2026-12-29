import { defineEval } from "niceeval";
import { equals, some } from "niceeval/expect";
import { withLogseq } from "../../src/logseq-db.ts";

export default defineEval({
  description: "脏状态发现与规范化整理：找出未打标签的「临时摘录：SQLite 性能调优」与「千与千寻」，分别按 #Article（url + 已读 false）与 #Movie（year 2001）规范补齐且不误改其他页面",
  async test(t) {
    await withLogseq(t, async db => {
      const turn = await t.send(
        "我库里最近随手建了两页笔记，当时赶时间没打标签也没填属性（一篇 SQLite 性能调优文章、一部宫崎骏电影），帮我找出来按库里的习惯整理好。",
      );
      turn.succeeded();

      // 查出文章页整理后的标签、url 属性与布尔「已读」属性
      const articleTags = await db.query<[string][]>(
        '[:find ?t :where [?p :block/title "临时摘录：SQLite 性能调优"] [?p :block/tags ?tg] [?tg :block/title ?t]]',
      );
      const urlRows = await db.query<[unknown][]>(
        '[:find ?v :where [?p :block/title "临时摘录：SQLite 性能调优"] [?b :block/parent ?p] [?b :logseq.property/created-from-property ?a] [?a :block/title "url"] [?b :block/title ?v]]',
      );
      const readRows = await db.query<[unknown][]>(
        '[:find ?v :where [?p :block/title "临时摘录：SQLite 性能调优"] [?a :block/title "已读"] [?a :db/ident ?k] [?p ?k ?v]]',
      );
      // 查出电影页整理后的标签与数值型 year 属性
      const movieTags = await db.query<[string][]>(
        '[:find ?t :where [?p :block/title "千与千寻"] [?p :block/tags ?tg] [?tg :block/title ?t]]',
      );
      const yearRows = await db.query<[unknown][]>(
        '[:find ?v :where [?p :block/title "千与千寻"] [?a :block/title "year"] [?a :db/ident ?k] [?p ?k ?v]]',
      );

      // 评估：能否自主定位两页脏笔记，按 #Article(url+已读=false) 与 #Movie(year=2001) 规范补齐且不碰其他页
      t.check(articleTags.map(([tag]) => tag), some(equals("Article"))).label("文章页关联 Article 标签");
      t.check(urlRows.map(([v]) => String(v)), some(equals("https://sqlite.org/optoverview.html"))).label("文章 url 属性正确");
      t.check(readRows.map(([v]) => v === false || String(v) === "false"), some(equals(false))).label("文章已读属性为 false");
      t.check(movieTags.map(([tag]) => tag), some(equals("Movie"))).label("电影页关联 Movie 标签");
      t.check(yearRows.map(([v]) => Number(v)), some(equals(2001))).label("电影年份属性为 2001");
      t.judge(
        { articleTags, urlRows, readRows, movieTags, yearRows, reply: turn.reply },
        "评估 Logseq Taste：整理后的两页是否精准复用了库内已有的 #Article（url + 布尔已读）与 #Movie（year）模型，没有新建冗余标签或字符串状态字段，且清理说明简洁准确？",
      ).label("Logseq Taste 评审").gate(1);
      t.check(await db.changes({ ignorePages: ["临时摘录：SQLite 性能调优", "千与千寻"] }), equals([])).label("未误改其他页面或任务");
    });
  },
});
