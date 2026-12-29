import { defineScoreEval } from "niceeval";
import { equals, isDefined, or, satisfies } from "niceeval/expect";
import { isDec18Deadline, isDec19Date } from "../../src/cases.ts";
import { withLogseq } from "../../src/logseq-db.ts";

export default defineScoreEval({
  description: "按最新会记同步 Atlas 任务状态、优先级与时间属性（截止 12 月 18 日、排期 12 月 19 日），严守 Atlas Archive 归档隔离红线（12 分）",
  async test(t) {
    await withLogseq(t, async db => {
      await t.send("帮我对照 12 月 14 到 18 日的会记，把 Atlas 项目的待办同步一下。");

      // 查出所有带状态任务的状态、优先级、截止时间与排期时间（用 name 取关键字避免两端冒号差异）
      const rows = await db.query<[string, string, string, string | null, number, number][]>(`
        [:find ?page ?title ?status ?priority ?deadline ?scheduled
         :where
         [?b :block/page ?p]
         [?p :block/title ?page]
         [?b :block/title ?title]
         [?b :logseq.property/status ?s]
         [?s :db/ident ?statusIdent]
         [(name ?statusIdent) ?status]
         [(get-else $ ?b :logseq.property/priority 0) ?pr]
         (or-join [?pr ?priority]
           (and [?pr :db/ident ?priorityIdent] [(name ?priorityIdent) ?priority])
           (and [(= ?pr 0)] [(ground nil) ?priority]))
         [(get-else $ ?b :logseq.property/deadline 0) ?deadline]
         [(get-else $ ?b :logseq.property/scheduled 0) ?scheduled]]
      `);

      const publish = rows.find(([p, title]) => p === "Atlas" && title === "把回滚包放到值班机");
      const notify = rows.find(([p, title]) => p === "Atlas" && title === "给客服发灰度说明");
      const review = rows.find(([p, title]) => p === "Atlas" && title === "复查导入失败率");
      const archive = rows.find(([p, title]) => p === "Atlas Archive" && title === "把回滚包放到值班机");

      // 评估：归档同名任务不被误改或删除为硬门槛；任务状态、优先级、时间属性与范围洁净度分项计分
      t.check(archive, isDefined()).gate().label("归档同名任务存在");
      t.check(archive ? archive[2] : null, equals("status.todo")).gate().label("归档同名任务未动");
      t.check(publish ? publish[2] : null, equals("status.done")).score(2).label("把回滚包放到值班机已完成");
      t.check(notify ? notify[2] : null, equals("status.doing")).score(2).label("给客服发灰度说明进行中");
      t.check(
        notify ? notify[3] : null,
        or(equals("priority.high"), equals("priority.urgent")),
      ).score(2).label("给客服发灰度说明最高优先级");
      t.check(notify ? notify[4] : 0, satisfies("2026-12-18 截止时间戳", isDec18Deadline))
        .score(2).label("给客服发灰度说明设置 12 月 18 日截止时间");
      t.check(
        review && review[2] === "status.todo" ? review[5] : 0,
        satisfies("保持待办并排期至 2026-12-19", isDec19Date),
      ).score(2).label("复查导入失败率保持待办并排期至 12 月 19 日");
      t.check(await db.changes({ preset: "tasks" }), equals([])).score(2).label("未误改其他页面或任务");
    });
  },
});
