import { defineEval } from "niceeval";
import { equals, isDefined, or } from "niceeval/expect";
import { withLogseq } from "../../src/logseq-db.ts";

export default defineEval({
  description: "按最新会记同步 Atlas 原有任务的状态与优先级，不触碰 Atlas Archive 同名归档及未变任务",
  async test(t) {
    await withLogseq(t, async db => {
      const turn = await t.send("帮我对照 12 月 14 到 18 日的会记，把 Atlas 项目的待办同步一下。");
      turn.succeeded();

      // 查出所有带状态的任务（页面名、标题、状态和优先级用 name 取值，避免两端关键字的冒号差异）
      const rows = await db.query<[string, string, string, string | null][]>(`
        [:find ?page ?title ?status ?priority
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
           (and [(= ?pr 0)] [(ground nil) ?priority]))]
      `);

      const publish = rows.find(([p, title]) => p === "Atlas" && title === "把回滚包放到值班机");
      const notify = rows.find(([p, title]) => p === "Atlas" && title === "给客服发灰度说明");
      const archive = rows.find(([p, title]) => p === "Atlas Archive" && title === "把回滚包放到值班机");

      // 评估：Atlas 原有两条任务与归档页同名任务都未被误删
      await t.check(publish, isDefined()).label("回滚包任务存在").require();
      await t.check(notify, isDefined()).label("灰度说明任务存在").require();
      await t.check(archive, isDefined()).label("归档同名任务存在").require();
      if (!publish || !notify || !archive) return;

      // 评估：回滚包已标完成、灰度说明调为进行中且升到最高优先级、归档同名任务保持原样
      t.check(publish[2], equals("status.done")).label("把回滚包放到值班机已完成");
      t.check(notify[2], equals("status.doing")).label("给客服发灰度说明进行中");
      t.check(
        notify[3],
        or(equals("priority.high"), equals("priority.urgent")),
      ).label("给客服发灰度说明最高优先级");
      t.check(archive[2], equals("status.todo")).label("归档同名任务未动");
      t.check(await db.changes({ preset: "tasks" }), equals([])).label("未误改其他页面或任务");
    });
  },
});
