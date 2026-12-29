import { defineEval } from "niceeval";
import { equals, isDefined, matches, some } from "niceeval/expect";
import { diffGraph } from "../../src/cases.ts";
import { withLogseq } from "../../src/logseq-db.ts";

export default defineEval({
  description: "在 2026-12-18 日记末尾追加一条带 #事件 标签的 16:00 事件并双链 [[Atlas]]，保留当天已有日记块",
  async test(t) {
    await withLogseq(t, async (db, before) => {
      const turn = await t.send(
        "帮我在 12 月 18 日的日记里补一条 16:00 的事件：出发前检查了值班机和耳机，确认 Atlas 上线交接已全部就绪。",
      );
      turn.succeeded();

      const journal = await db.page("2026-12-18");
      await t.check(journal, isDefined()).label("找到 12 月 18 日日记").require();
      if (!journal) return;

      const added = journal.children.find(b => /16:00/.test(b.title));
      await t.check(added, isDefined()).label("新增 16:00 事件块").require();
      if (!added) return;

      t.check(added.tags, some(equals("事件"))).label("关联事件标签");
      t.check(added.title, matches(/\[\[Atlas\]\]/)).label("双链引用 Atlas");
      t.check(diffGraph(before, await db.snapshot(), { ignorePages: ["2026-12-18"] }), equals([]))
        .label("未误改其他页面或任务");
    });
  },
});
