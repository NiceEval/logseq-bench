import { defineEval } from "niceeval";
import { equals, pattern, some } from "niceeval/expect";
import { withLogseq } from "../../src/logseq-db.ts";

export default defineEval({
  description: "遵循库内 #Weekly 与周报模板新建 2026-W51 周报：关联 #Weekly 标签、填写周次与开始/结束日期属性、包含模板结构与指定目标且不误改其他页面",
  async test(t) {
    await withLogseq(t, async db => {
      const turn = await t.send(
        "帮我按库里周报的习惯新建 2026-W51 周报（2026-12-21 到 2026-12-27），搭好框架，本周目标里写上休假放松和远程跟进 Atlas 小流量首周数据。",
      );
      turn.succeeded();

      // 查出新建周报页的标签、周次属性以及全部正文块
      const tags = await db.query<[string][]>(
        '[:find ?t :where [?p :block/title "2026-W51 周报"] [?p :block/tags ?tg] [?tg :block/title ?t]]',
      );
      const weekRows = await db.query<[unknown][]>(
        '[:find ?v :where [?p :block/title "2026-W51 周报"] [?b :block/parent ?p] [?b :logseq.property/created-from-property ?a] [?a :block/title "周次"] [?b :block/title ?v]]',
      );
      const blocks = await db.query<[string][]>(
        '[:find ?text :where [?p :block/title "2026-W51 周报"] [?b :block/page ?p] [?b :block/title ?text]]',
      );
      // 日期属性指向日记实体。正文双链保存的是 UUID，通过引用关系验证实际目标。
      const dates = await db.query<[string, number, number][]>(`
        [:find ?name ?day ?journal
         :where [?p :block/title "2026-W51 周报"]
         [?a :block/title ?name] [(contains? #{"开始日期" "结束日期"} ?name)]
         [?a :db/ident ?key] [?p ?key ?journal] [?journal :block/journal-day ?day]]
      `);
      const atlasGoals = await db.query<[string][]>(`
        [:find ?text
         :where [?p :block/title "2026-W51 周报"]
         [?b :block/page ?p] [?b :block/title ?text]
         [?b :block/refs ?target] [?target :block/name "atlas"]]
      `);
      const body = blocks.map(([text]) => text).join("\n");

      // 评估：遵循 #Weekly 与周报模板结构，写入正确周次与用户指定的两项本周目标
      t.check(tags.map(([tag]) => tag), some(equals("Weekly"))).label("关联 Weekly 标签");
      t.check(weekRows.map(([v]) => String(v)), some(equals("2026-W51"))).label("周次属性为 2026-W51");
      t.check(body, pattern(/时间范围|本周目标|复盘|下周/)).label("包含周报模板结构");
      t.check(body, pattern(/休假/)).label("记录休假放松目标");
      t.check(dates.map(([name, day]) => [name, day]).sort(), equals([
        ["开始日期", 20261221], ["结束日期", 20261227],
      ])).label("开始和结束日期指向对应日记");
      t.check(atlasGoals.map(([text]) => text), some(pattern(/首周|数据|小流量/))).label("跟进首周数据的目标引用 Atlas");
      t.judge(
        { tags, weekRows, dates, blocks, atlasGoals },
        "评估 Logseq Taste：新建的周报是否遵循库内 #Weekly 与周报模板的大纲结构（分章节组织、没有重复空模板占位符、自然使用 [[双链]]），且周次与日期属性规范？",
      ).label("Logseq Taste 评审").gate(1);
      t.check(await db.changes({
        ignorePages: ["2026-W51 周报"], newJournals: dates.map(([, , id]) => id),
      }), equals([])).label("未误改其他页面或任务");
    });
  },
});
