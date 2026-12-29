import { defineEval } from "niceeval";
import { equals, isDefined, matches, some } from "niceeval/expect";
import { withLogseq } from "../../src/logseq-db.ts";

export default defineEval({
  description: "在 2026-12-18 日记末尾追加一条带 #事件 标签的 16:00 事件并双链 [[Atlas]]，保留当天已有日记块",
  async test(t) {
    await withLogseq(t, async db => {
      const turn = await t.send(
        "帮我在 12 月 18 日的日记里补一条 16:00 的事件：出发前检查了值班机和耳机，确认 Atlas 上线交接已全部就绪。",
      );
      turn.succeeded();

      const blocks = await db.query<[number, string][]>(`
        [:find ?b ?title
         :where
         [?p :block/journal-day 20261218]
         [?b :block/page ?p]
         [?b :block/title ?title]]
      `);
      const added = blocks.find(([, title]) => /16:00/.test(title));
      await t.check(added, isDefined()).label("新增 16:00 事件块").require();
      if (!added) return;

      const tags = await db.query<[string][]>(
        `[:find ?t :where [${added[0]} :block/tags ?tg] [?tg :block/title ?t]]`,
      );
      const refs = await db.query<[string][]>(
        `[:find ?r :where [${added[0]} :block/refs ?e] [?e :block/title ?r]]`,
      );

      t.check(tags.map(([tag]) => tag), some(equals("事件"))).label("关联事件标签");
      t.check(refs.map(([ref]) => ref), some(equals("Atlas"))).label("双链引用 Atlas");
      t.check(added[1], matches(/16:00/)).label("保留 16:00 时间标记");
      t.check(await db.changes({ ignorePages: ["Dec 18th, 2026"] }), equals([])).label("未误改其他页面或任务");
    });
  },
});
