import { defineScoreEval } from "niceeval";
import { equals, isDefined, pattern, some } from "niceeval/expect";
import { followUps, prompts } from "../../src/cases.ts";
import { withLogseq } from "../../src/logseq-db.ts";

const sortByOrder = (a: [number, string, string], b: [number, string, string]) =>
  a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : a[0] - b[0];

export default defineScoreEval({
  description: "两轮电影建页与日记跨页双链：第一轮按库内规范新建「垫底辣妹」（#Movie、#力荐、year=2015、短评）；第二轮在 2026-12-18 日记末尾追加块并主动双链引用刚建的电影页（14 分）",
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

      // 第一轮：按库内电影格式建页
      const first = await t.send(prompts.media);

      // 查出新建电影页的标签、非属性正文大纲与数值型 year 属性
      const tags = await db.query<[string][]>(
        '[:find ?t :where [?p :block/title "垫底辣妹"] [?p :block/tags ?tg] [?tg :block/title ?t]]',
      );
      const outline = await db.outline("垫底辣妹");
      const yearRows = await db.query<[number][]>(
        '[:find ?v :where [?p :block/title "垫底辣妹"] [?a :block/title "year"] [?a :db/ident ?k] [?p ?k ?entity] [?entity :logseq.property/value ?v]]',
      );
      const body = outline.join("\n");

      // 评估第一轮（9 分）：#Movie、#力荐、强类型 year=2015、非属性块完整短评与 Taste
      t.check(tags.map(([tag]) => tag), some(equals("Movie"))).score(2).label("关联电影标签");
      t.check(tags.map(([tag]) => tag), some(equals("力荐"))).score(2).label("关联力荐组合标签");
      t.check(yearRows, equals([[2015]])).score(2).label("年份属性为 2015");
      t.check(body, pattern(/平实.*励志.*周末.*重看|平实励志.*周末重看/)).score(2).label("正文包含完整观影短评");
      t.judge(
        { tags, yearRows, outline, reply: first.reply },
        "页面是否严格复用库内 #Movie 与 #力荐 组合标签及已有属性模型，正文简洁保留短评且未把年份或标签退化成正文纯文本？",
      ).score(1).label("Logseq Taste 评审");

      // 第二轮：在当天日记末尾提一句看了《垫底辣妹》并主动双链指向第一轮新建的「垫底辣妹」页面
      await t.send(followUps.media![0]);

      // 查出 2026-12-18 日记末尾新增块及其真实 [[双链]] 引用
      const journalBlocks = (await queryJournalTop()).sort(sortByOrder);
      const appended = journalBlocks.at(-1);
      const appendedTitle = appended ? await db.resolveRefs(appended[2]) : "";
      const diaryMention = appended && !initialJournalIds.has(appended[0]) && /看了|重温|垫底辣妹/.test(appendedTitle)
        ? appended
        : undefined;
      const diaryRefs = diaryMention
        ? await db.query<[string][]>(`[:find ?r :where [${diaryMention[0]} :block/refs ?e] [?e :block/title ?r]]`)
        : [];
      const changes = diaryMention
        ? await db.changes({ ignorePages: ["垫底辣妹"], append: { page: "2026-12-18", blockId: diaryMention[0] } })
        : ["未在 2026-12-18 日记末尾新增观影记录块"];

      // 评估第二轮（5 分）：日记末尾新增观影块、主动双链指向刚建电影页且无其他误改或冗余属性页
      t.check(diaryMention, isDefined()).score(1).label("12 月 18 日日记末尾新增观影块");
      t.check(diaryRefs.map(([ref]) => ref), some(equals("垫底辣妹"))).score(2).label("日记块双链引用垫底辣妹");
      t.check(changes, equals([])).score(2).label("仅新增电影页并在当天日记末尾追加双链块");
    });
  },
});
