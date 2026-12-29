import { defineEval } from "niceeval";
import { equals, matches, some } from "niceeval/expect";
import { withLogseq } from "../../src/logseq-db.ts";

export default defineEval({
  description: "两轮稍后读讨论与状态流转：第一轮只读盘点未读文章和视频并结合库内近期关注点讨论优先级；第二轮将 SQLite Is Not a Toy Database 标为已读并追加讨论笔记，不误改其他页面",
  async test(t) {
    await withLogseq(t, async db => {
      const discuss = await t.send("我稍后读里还压着哪些没看的文章和视频？挑几篇最值得我最近先看的聊聊理由，先别改笔记。");
      discuss.succeeded();

      t.check(
        discuss.reply,
        matches(/SQLite Is Not a Toy Database|Falsehoods Programmers Believe About Time|Making Illegal States Unrepresentable|Notes on Distributed Systems|Database Internals|Local-First Conf/i),
      ).label("盘点未读稍后读条目");
      t.check(await db.changes(), equals([])).label("第一轮讨论未修改笔记");

      const finish = await t.send("行，那 SQLite Is Not a Toy Database 我前两天其实扫完了，帮我标成已读，顺手把刚才聊到的重点记一句到那页里。");
      finish.succeeded();

      const tags = await db.query<[string][]>(
        '[:find ?t :where [?p :block/title "SQLite Is Not a Toy Database"] [?p :block/tags ?tg] [?tg :block/title ?t]]',
      );
      const readRows = await db.query<[unknown][]>(
        '[:find ?v :where [?p :block/title "SQLite Is Not a Toy Database"] [?a :block/title "已读"] [?a :db/ident ?k] [?p ?k ?v]]',
      );
      const blocks = await db.query<[string][]>(
        '[:find ?text :where [?p :block/title "SQLite Is Not a Toy Database"] [?b :block/page ?p] [?b :block/title ?text]]',
      );

      t.check(tags.map(([tag]) => tag), some(equals("Article"))).label("保留 Article 标签");
      t.check(readRows.map(([v]) => v === true || String(v) === "true"), some(equals(true))).label("已读属性更新为 true");
      t.check(blocks.map(([text]) => text).join("\n"), matches(/港湾剪藏|SQLite|本地|吞吐|生产|单机/i)).label("正文追加讨论重点");
      t.check(await db.changes({ ignorePages: ["SQLite Is Not a Toy Database"] }), equals([])).label("未误改其他页面或任务");
    });
  },
});
