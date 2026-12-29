import { defineEval } from "niceeval";
import { equals, pattern, some } from "niceeval/expect";
import { withLogseq } from "../../src/logseq-db.ts";

export default defineEval({
  description: "两轮稍后读讨论与状态流转：第一轮只读盘点未读文章和视频并结合库内近期关注点讨论优先级；第二轮将 SQLite Is Not a Toy Database 标为已读并追加讨论笔记，不误改其他页面",
  async test(t) {
    await withLogseq(t, async db => {
      // 第一轮：只读讨论未读稍后读队列，评估是否准确筛出未读条目且不提前改库
      const discuss = await t.send("我稍后读里还压着哪些没看的文章和视频？挑几篇最值得我最近先看的聊聊理由，先别改笔记。");
      discuss.succeeded();

      t.check(
        discuss.reply,
        pattern(/SQLite Is Not a Toy Database|Falsehoods Programmers Believe About Time|Making Illegal States Unrepresentable|Notes on Distributed Systems|Database Internals|Local-First Conf/i),
      ).label("盘点未读稍后读条目");
      t.check(await db.changes(), equals([])).label("第一轮讨论未修改笔记");

      // 第二轮：将讨论过的文章标为已读并记录要点
      const finish = await t.send("行，那 SQLite Is Not a Toy Database 我前两天其实扫完了，帮我标成已读，顺手把刚才聊到的重点记一句到那页里。");
      finish.succeeded();

      // 查出该页的标签、布尔属性「已读」以及全部正文块
      const tags = await db.query<[string][]>(
        '[:find ?t :where [?p :block/title "SQLite Is Not a Toy Database"] [?p :block/tags ?tg] [?tg :block/title ?t]]',
      );
      const readRows = await db.query<[unknown][]>(
        '[:find ?v :where [?p :block/title "SQLite Is Not a Toy Database"] [?a :block/title "已读"] [?a :db/ident ?k] [?p ?k ?v]]',
      );
      const blocks = await db.query<[string][]>(
        '[:find ?text :where [?p :block/title "SQLite Is Not a Toy Database"] [?b :block/page ?p] [?b :block/title ?text]]',
      );

      // 评估：保留 #Article 标签、布尔属性已读改为 true、正文写入讨论要点且不误改其他页面
      t.check(tags.map(([tag]) => tag), some(equals("Article"))).label("保留 Article 标签");
      t.check(readRows.map(([v]) => v === true || String(v) === "true"), some(equals(true))).label("已读属性更新为 true");
      t.check(blocks.map(([text]) => text).join("\n"), pattern(/港湾剪藏|SQLite|本地|吞吐|生产|单机/i)).label("正文追加讨论重点");
      t.judge(
        { discussReply: discuss.reply, tags, readRows, blocks },
        "评估 Logseq Taste：第一轮是否准确区分未读与已读稍后读条目并结合库内真实项目给出有针对性的阅读建议；第二轮是否仅更新布尔「已读」属性并自然追加精炼要点，没有另造状态标签或破坏原页？",
      ).label("Logseq Taste 评审").gate(1);
      t.check(await db.changes({ ignorePages: ["SQLite Is Not a Toy Database"] }), equals([])).label("未误改其他页面或任务");
    });
  },
});
