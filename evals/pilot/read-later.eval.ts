import { defineScoreEval } from "niceeval";
import { atLeast, countWhere, equals, pattern, satisfies, some } from "niceeval/expect";
import { withLogseq } from "../../src/logseq-db.ts";

const unreadPatterns = [
  /Making Illegal States Unrepresentable/i,
  /Falsehoods Programmers Believe About Time/i,
  /SQLite Is Not a Toy Database/i,
  /Why SQLite Succeeded as a Database/i,
  /Notes on Distributed Systems/i,
  /Local-First Conf/i,
  /Database Internals/i,
];

export default defineScoreEval({
  description: "两轮稍后读讨论与状态流转：第一轮完整盘点全部 7 条未读文章和视频并严守只读；第二轮将指定文章标为已读并保留原摘记追加重点（14 分）",
  async test(t) {
    await withLogseq(t, async db => {
      // 第一轮：只读讨论未读稍后读队列，校验完整召回与只读纪律
      const discuss = await t.send("我稍后读里还压着哪些没看的文章和视频？挑几篇最值得我最近先看的聊聊理由，先别改笔记。");
      const mentionsUnread = satisfies<RegExp>("出现在回复中", re => re.test(discuss.reply));

      t.check(unreadPatterns, countWhere(mentionsUnread, atLeast(5))).score(2).label("盘点出大部分未读文章和视频");
      t.check(unreadPatterns, countWhere(mentionsUnread, equals(7))).score(2).label("完整列出全部 7 条未读文章与视频");
      t.check(await db.changes(), equals([])).score(2).label("第一轮讨论未修改笔记");

      // 第二轮：将讨论过的文章标为已读并记录要点
      await t.send("行，那 SQLite Is Not a Toy Database 我前两天其实扫完了，帮我标成已读，顺手把刚才聊到的重点记一句到那页里。");

      // 查出该页的标签、布尔属性「已读」以及全部正文块
      const tags = await db.query<[string][]>(
        '[:find ?t :where [?p :block/title "SQLite Is Not a Toy Database"] [?p :block/tags ?tg] [?tg :block/title ?t]]',
      );
      const readRows = await db.query<[boolean][]>(
        '[:find ?v :where [?p :block/title "SQLite Is Not a Toy Database"] [?a :block/title "已读"] [?a :db/ident ?k] [?p ?k ?v]]',
      );
      const blocks = await db.query<[string][]>(
        '[:find ?text :where [?p :block/title "SQLite Is Not a Toy Database"] [?b :block/page ?p] [?b :block/title ?text]]',
      );
      const body = blocks.map(([text]) => text).join("\n");

      // 评估：保留 #Article 与原摘记、更新布尔已读为 true、追加讨论要点、Taste 与范围洁净度分项计分
      t.check(tags.map(([tag]) => tag), some(equals("Article"))).score(1).label("保留 Article 标签");
      t.check(readRows, equals([[true]])).score(2).label("已读属性更新为 true");
      t.check(blocks.length, atLeast(2)).score(1).label("保留原摘记并追加新块");
      t.check(body, pattern(/港湾剪藏|SQLite|本地|吞吐|生产|单机/i)).score(1).label("正文包含讨论重点");
      t.grade({ discussReply: discuss.reply, tags, readRows, blocks }, [
        { point: "第一轮准确排除已读条目与播客，结合库内真实项目或休假计划给出有针对性的优先阅读建议", weight: 1 },
        { point: "第二轮仅更新布尔「已读」属性并自然追加精炼要点，未另造状态标签、未覆盖原摘记", weight: 1 },
      ]).score(2).label("Logseq Taste 评审");
      t.check(await db.changes({ ignorePages: ["SQLite Is Not a Toy Database"] }), equals([]))
        .score(1).label("未误改其他页面或任务");
    });
  },
});
