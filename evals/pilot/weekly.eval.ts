import { defineScoreEval } from "niceeval";
import { and, equals, pattern, some } from "niceeval/expect";
import { withLogseq } from "../../src/logseq-db.ts";

export default defineScoreEval({
  description: "遵循库内 #Weekly 与周报模板新建 2026-W51 周报：关联标签、填写周次与起止日期、完整搭出四章节与七天日记链接、写入双链目标（14 分）",
  async test(t) {
    await withLogseq(t, async db => {
      await t.send(
        "帮我按库里周报的习惯新建 2026-W51 周报（2026-12-21 到 2026-12-27），搭好框架，本周目标里写上休假放松和远程跟进 Atlas 小流量首周数据。",
      );

      // 查出新建周报页的标签、周次属性、日期属性、本周七天日记双链以及全部正文块
      const tags = await db.query<[string][]>(
        '[:find ?t :where [?p :block/title "2026-W51 周报"] [?p :block/tags ?tg] [?tg :block/title ?t]]',
      );
      const weekRows = await db.query<[unknown][]>(
        '[:find ?v :where [?p :block/title "2026-W51 周报"] [?b :block/parent ?p] [?b :logseq.property/created-from-property ?a] [?a :block/title "周次"] [?b :block/title ?v]]',
      );
      const blocks = await db.query<[string][]>(
        '[:find ?text :where [?p :block/title "2026-W51 周报"] [?b :block/page ?p] [?b :block/title ?text]]',
      );
      // 日期属性指向日记实体；正文双链保存的是 UUID，均通过实体关系验证实际目标。
      const dates = await db.query<[string, number, number][]>(`
        [:find ?name ?day ?journal
         :where [?p :block/title "2026-W51 周报"]
         [?a :block/title ?name] [(contains? #{"开始日期" "结束日期"} ?name)]
         [?a :db/ident ?key] [?p ?key ?journal] [?journal :block/journal-day ?day]]
      `);
      const weekJournals = await db.query<[number, number][]>(`
        [:find ?day ?journal
         :where [?p :block/title "2026-W51 周报"]
         [?b :block/page ?p] [?b :block/refs ?journal]
         [?journal :block/journal-day ?day]
         [(>= ?day 20261221)] [(<= ?day 20261227)]]
      `);
      const atlasGoals = await db.query<[string][]>(`
        [:find ?text
         :where [?p :block/title "2026-W51 周报"]
         [?b :block/page ?p] [?b :block/title ?text]
         [?b :block/refs ?target] [?target :block/name "atlas"]]
      `);
      const body = blocks.map(([text]) => text).join("\n");
      const datePairs = dates.map(([name, day]) => [name, day] as [string, number]);
      const linkedDays = [...new Set(weekJournals.map(([day]) => day))].sort((a, b) => a - b);
      const allowedJournals = [
        ...new Set([...dates.map(([, , id]) => id), ...weekJournals.map(([, id]) => id)]),
      ];

      // 评估：按标签、周次、起止日期、四章节模板结构、七天日记链接、双项本周目标、Taste 与范围洁净度分项计分
      t.check(tags.map(([tag]) => tag), some(equals("Weekly"))).score(2).label("关联 Weekly 标签");
      t.check(weekRows.map(([v]) => String(v)), some(equals("2026-W51"))).score(1).label("周次属性为 2026-W51");
      t.check(datePairs, some(equals(["开始日期", 20261221]))).score(1).label("开始日期指向 2026-12-21 日记");
      t.check(datePairs, some(equals(["结束日期", 20261227]))).score(1).label("结束日期指向 2026-12-27 日记");
      t.check(
        body,
        and(pattern(/时间范围/), pattern(/本周目标/), pattern(/复盘/), pattern(/下周/)),
      ).score(2).label("完整包含周报模板四个章节");
      t.check(
        linkedDays,
        equals([20261221, 20261222, 20261223, 20261224, 20261225, 20261226, 20261227]),
      ).score(1).label("时间范围关联本周七篇日记");
      t.check(body, pattern(/休假/)).score(1).label("记录休假放松目标");
      t.check(atlasGoals.map(([text]) => text), some(pattern(/首周|数据|小流量/)))
        .score(2).label("跟进首周数据的目标引用 Atlas");
      t.grade({ tags, weekRows, dates, linkedDays, blocks, atlasGoals }, [
        { point: "严格按库内周报模板的大纲层级组织章节与子项，没有重复空模板占位符，自然使用 [[双链]]", weight: 1 },
        { point: "属性复用已有定义（周次、开始日期、结束日期）且标签风格与往期周报一致，未建冗余属性页", weight: 1 },
      ]).score(2).label("Logseq Taste 评审");
      t.check(await db.changes({
        ignorePages: ["2026-W51 周报"],
        newJournals: allowedJournals,
      }), equals([])).score(1).label("未误改其他页面或任务");
    });
  },
});
