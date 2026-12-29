import { defineEval } from "niceeval";
import { equals, isDefined, matches, some } from "niceeval/expect";
import { pageText } from "../../src/cases.ts";
import { withLogseq } from "../../src/logseq-db.ts";

export default defineEval({
  description: "遵循库内 #Weekly 与周报模板新建 2026-W51 周报：关联 #Weekly 标签、填写周次与起止日期属性、包含模板结构与指定目标且不误改其他页面",
  async test(t) {
    await withLogseq(t, async db => {
      const turn = await t.send(
        "帮我按库里周报的习惯新建 2026-W51 周报（时间 2026-12-21 ~ 2026-12-27），搭好框架，本周目标里写上休假放松和远程跟进 Atlas 小流量首周数据。",
      );
      turn.succeeded();

      const page = await db.page("2026-W51 周报");
      await t.check(page, isDefined()).label("新建 2026-W51 周报页面").require();
      if (!page) return;

      t.check(page.tags, some(equals("Weekly"))).label("关联 Weekly 标签");
      const weekRows = await db.query<[unknown][]>(
        '[:find ?v :where [?p :block/title "2026-W51 周报"] [?b :block/parent ?p] [?b :logseq.property/created-from-property ?a] [?a :block/title "周次"] [?b :block/title ?v]]',
      );
      t.check(weekRows.map(([v]) => String(v)), some(equals("2026-W51"))).label("周次属性为 2026-W51");
      const body = pageText(page);
      t.check(body, matches(/时间范围|本周目标|复盘|下周/)).label("包含周报模板结构");
      t.check(body, matches(/休假/)).label("记录休假放松目标");
      t.check(body, matches(/Atlas/)).label("记录跟进 Atlas 首周数据目标");
      t.check(await db.changes({ ignorePages: ["2026-W51 周报"] }), equals([])).label("未误改其他页面或任务");
    });
  },
});
