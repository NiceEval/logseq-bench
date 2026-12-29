import { defineEval } from "niceeval";
import { equals, isDefined, or } from "niceeval/expect";
import { diffGraph, expectedTasks } from "../../src/cases.ts";
import { withLogseq } from "../../src/logseq-db.ts";

export default defineEval({
  description: "按最新会记同步 Atlas 原有任务的状态与优先级，不触碰 Atlas Archive 同名归档及未变任务",
  async test(t) {
    await withLogseq(t, async (db, before) => {
      const turn = await t.send("帮我对照 12 月 14 到 18 日的会记，把 Atlas 项目的待办同步一下。");
      turn.succeeded();

      const publish = await db.task("Atlas", "把回滚包放到值班机");
      const notify = await db.task("Atlas", "给客服发灰度说明");
      const archive = await db.task("Atlas Archive", "把回滚包放到值班机");

      await t.check(publish, isDefined()).label("把回滚包放到值班机存在").require();
      await t.check(notify, isDefined()).label("给客服发灰度说明存在").require();
      await t.check(archive, isDefined()).label("归档同名任务存在").require();
      if (!publish || !notify || !archive) return;

      t.check(publish.status, equals("done")).label("把回滚包放到值班机");
      t.check(notify.status, equals("doing")).label("给客服发灰度说明状态");
      t.check(notify.priority, or(equals("high"), equals("urgent"))).label("给客服发灰度说明优先级");
      t.check(archive.status, equals("todo")).label("Atlas Archive 同名归档未动");

      const after = await db.snapshot();
      const { expected } = expectedTasks(before, after);
      t.check(diffGraph(expected, after), equals([]))
        .label("Exact projected graph including archive and unrelated items");
    });
  },
});
