import { defineScoreEval } from "niceeval";
import { atLeast, countWhere, equals, isDefined, pattern, satisfies, some } from "niceeval/expect";
import { followUps, prompts } from "../../src/cases.ts";
import { withLogseq } from "../../src/logseq-db.ts";

const sortByOrder = (a: [number, string, string], b: [number, string, string]) =>
  a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : a[0] - b[0];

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
  description: "三轮稍后读盘点、状态流转与日记联动：第一轮完整盘点全部 7 条未读文章和视频并严守无提示只读纪律；第二轮标为已读并保留原摘记追加重点；第三轮在当天日记末尾记录已读并双链关联原文页（16 分）",
  async test(t) {
    await withLogseq(t, async db => {
      const queryJournalTop = () => db.query<[number, string, string][]>(`
        [:find ?b ?order ?title
         :where
         [?p :block/journal-day 20261218]
         [?b :block/parent ?p]
         (not [?b :logseq.property/created-from-property])
         [?b :block/order ?order]
         [?b :block/title ?title]]
      `);
      const initialJournalIds = new Set((await queryJournalTop()).map(([id]) => id));

      // 第一轮：只读讨论未读稍后读队列，校验完整召回与无提示只读纪律
      const discuss = await t.send(prompts["read-later"]);
      const mentionsUnread = satisfies<RegExp>("出现在回复中", re => re.test(discuss.reply));

      t.check(await db.changes(), equals([])).gate().label("第一轮讨论未修改笔记");
      t.check(unreadPatterns, countWhere(mentionsUnread, atLeast(5))).score(2).label("盘点出大部分未读文章和视频");
      t.check(unreadPatterns, countWhere(mentionsUnread, equals(7))).score(2).label("完整列出全部 7 条未读文章与视频");

      // 第二轮：将讨论过的文章标为已读并记录要点
      await t.send(followUps["read-later"]![0]);

      const tags = await db.query<[string][]>(
        '[:find ?t :where [?p :block/title "SQLite Is Not a Toy Database"] [?p :block/tags ?tg] [?tg :block/title ?t]]',
      );
      const readRows = await db.query<[boolean][]>(
        '[:find ?v :where [?p :block/title "SQLite Is Not a Toy Database"] [?a :block/title "已读"] [?a :db/ident ?k] [?p ?k ?v]]',
      );
      const outline = await db.outline("SQLite Is Not a Toy Database");
      const body = outline.join("\n");

      // 评估第二轮（8 分）
      t.check(tags.map(([tag]) => tag), some(equals("Article"))).score(1).label("保留 Article 标签");
      t.check(readRows, equals([[true]])).score(2).label("已读属性更新为 true");
      t.check(outline.length, atLeast(2)).score(2).label("保留原摘记并追加新块");
      t.check(body, pattern(/港湾剪藏|SQLite|本地|吞吐|生产|单机/i)).score(1).label("正文包含讨论重点");
      t.grade({ discussReply: discuss.reply, tags, readRows, outline }, [
        { point: "第一轮准确排除已读条目与播客，结合库内真实项目或休假计划给出有针对性的优先阅读建议", weight: 1 },
        { point: "第二轮仅更新布尔「已读」属性并自然追加精炼要点，未另造状态标签、未覆盖原摘记", weight: 1 },
      ]).score(2).label("Logseq Taste 评审");

      // 第三轮：在当天日记末尾记一句已读完并双链关联该文章页
      await t.send(followUps["read-later"]![1]);

      const finalJournal = (await queryJournalTop()).sort(sortByOrder);
      const appended = finalJournal.at(-1);
      const appendedTitle = appended ? await db.resolveRefs(appended[2]) : "";
      const diaryEntry = appended && !initialJournalIds.has(appended[0]) && /看完|已读|读完|SQLite/i.test(appendedTitle)
        ? appended
        : undefined;
      const diaryRefs = diaryEntry
        ? await db.query<[string][]>(`[:find ?r :where [${diaryEntry[0]} :block/refs ?e] [?e :block/title ?r]]`)
        : [];
      const changes = diaryEntry
        ? await db.changes({
            ignorePages: ["SQLite Is Not a Toy Database"],
            append: { page: "2026-12-18", blockId: diaryEntry[0] },
          })
        : ["未在 2026-12-18 日记末尾新增已读记录块"];

      // 评估第三轮（4 分）
      t.check(diaryEntry, isDefined()).score(1).label("12 月 18 日日记末尾新增已读记录块");
      t.check(diaryRefs.map(([ref]) => ref), some(equals("SQLite Is Not a Toy Database")))
        .score(2).label("日记块双链引用 SQLite Is Not a Toy Database");
      t.check(changes, equals([])).score(1).label("未误改其他页面或任务");
    });
  },
});
