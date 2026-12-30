import { defineScoreEval } from "niceeval";
import { and, equals, pattern, some } from "niceeval/expect";
import { withLogseq } from "../../src/logseq-db.ts";

const TARGET_PAGE = "2026-W52 周报";
const TARGET_WEEK = "2026-W52";
const PREV_WEEKLY_PAGE = "2026-W51 周报";

export default defineScoreEval({
  description: "遵循库内 #Weekly 与周报模板新建 2026-W52 周报：关联标签、填写周次与起止日期、完整搭出四章节与七天日记链接、写入双链目标（14 分）",
  async test(t) {
    await withLogseq(t, async db => {
      const [initialPropRows, prevWeeklyTagRows] = await Promise.all([
        db.query<[number][]>(
          "[:find ?p :where [?p :block/tags :logseq.class/Property] (not [?p :logseq.property/built-in? true]) (not [?p :logseq.property/deleted-at])]",
        ),
        db.query<[string][]>(
          `[:find ?t
            :where
            [?p :block/title ${JSON.stringify(PREV_WEEKLY_PAGE)}]
            (not [?p :logseq.property/deleted-at])
            [?p :block/tags ?tg]
            (not [?tg :logseq.property/deleted-at])
            [?tg :block/title ?t]]`,
        ),
      ]);
      const initialPropIds = new Set(initialPropRows.map(([id]) => id));
      const prevWeeklyTags = prevWeeklyTagRows.map(([tag]) => tag).filter(tag => tag !== "Page");

      await t.send("帮我建下周周报，目标写休假放松和远程跟进 Atlas 首周数据。");

      // 查出新建周报页的标签、周次属性（兼容属性子块与直接属性 datom）、日期属性、本周七天日记双链、有序缩进大纲与模板参考
      const [tags, weekBlockRows, weekDirectRows, finalPropRows, outline, templateOutline, dates, weekJournals, rawAtlasGoals] = await Promise.all([
        db.query<[string][]>(
          `[:find ?t
            :where
            [?p :block/title ${JSON.stringify(TARGET_PAGE)}]
            (not [?p :logseq.property/deleted-at])
            [?p :block/tags ?tg]
            (not [?tg :logseq.property/deleted-at])
            [?tg :block/title ?t]]`,
        ),
        db.query<[unknown][]>(
          `[:find ?v
            :where
            [?p :block/title ${JSON.stringify(TARGET_PAGE)}]
            (not [?p :logseq.property/deleted-at])
            [?b :block/parent ?p]
            (not [?b :logseq.property/deleted-at])
            [?b :logseq.property/created-from-property ?a]
            [?a :block/title "周次"]
            [?b :block/title ?v]]`,
        ),
        db.query<[string][]>(
          `[:find ?v
            :where
            [?p :block/title ${JSON.stringify(TARGET_PAGE)}]
            (not [?p :logseq.property/deleted-at])
            [?a :block/title "周次"]
            [?a :db/ident ?k]
            [?p ?k ?v]
            [(string? ?v)]]`,
        ),
        db.query<[number, string][]>(
          `[:find ?p ?title
            :where
            [?p :block/tags :logseq.class/Property]
            (not [?p :logseq.property/built-in? true])
            (not [?p :logseq.property/deleted-at])
            [?p :block/title ?title]]`,
        ),
        db.outline(TARGET_PAGE),
        db.outline("周报模板"),
        // 日期属性指向日记实体；正文双链保存的是 UUID，均通过实体关系验证实际目标。
        db.query<[string, number, number][]>(`
          [:find ?name ?day ?journal
           :where [?p :block/title ${JSON.stringify(TARGET_PAGE)}]
           (not [?p :logseq.property/deleted-at])
           [?a :block/title ?name] [(contains? #{"开始日期" "结束日期"} ?name)]
           [?a :db/ident ?key] [?p ?key ?journal] [?journal :block/journal-day ?day]]
        `),
        db.query<[number, number][]>(`
          [:find ?day ?journal
           :where [?p :block/title ${JSON.stringify(TARGET_PAGE)}]
           (not [?p :logseq.property/deleted-at])
           [?b :block/page ?p]
           (not [?b :logseq.property/deleted-at])
           [?b :block/refs ?journal]
           [?journal :block/journal-day ?day]
           [(>= ?day 20261221)] [(<= ?day 20261227)]]
        `),
        db.query<[string][]>(`
          [:find ?text
           :where [?p :block/title ${JSON.stringify(TARGET_PAGE)}]
           (not [?p :logseq.property/deleted-at])
           [?b :block/page ?p]
           (not [?b :logseq.property/deleted-at])
           (not [?b :logseq.property/created-from-property])
           [?b :block/title ?text]
           [?b :block/refs ?target] [?target :block/name "atlas"]]
        `),
      ]);
      const weekValues = [...new Set([...weekBlockRows, ...weekDirectRows].map(([v]) => String(v)))];
      const createdProperties = finalPropRows
        .filter(([id]) => !initialPropIds.has(id))
        .map(([, title]) => title);
      const atlasGoals = await Promise.all(
        rawAtlasGoals.map(([text]) => db.resolveRefs(text)),
      );
      const body = outline.join("\n");
      const datePairs = dates.map(([name, day]) => [name, day] as [string, number]);
      const linkedDays = [...new Set(weekJournals.map(([day]) => day))].sort((a, b) => a - b);
      const allowedJournals = [
        ...new Set([...dates.map(([, , id]) => id), ...weekJournals.map(([, id]) => id)]),
      ];
      const changes = await db.changes({
        ignorePages: [TARGET_PAGE],
        newJournals: allowedJournals,
      });
      const tagList = tags.map(([tag]) => tag).filter(tag => tag !== "Page");

      // 评估：按标签、周次、起止日期、四章节模板结构、七天日记链接、双项本周目标、Taste 与范围洁净度分项计分
      t.check(tagList, some(equals("Weekly"))).score(2).label("关联 Weekly 标签");
      t.check(weekValues, some(equals(TARGET_WEEK))).score(1).label("周次属性为 2026-W52");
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
      t.check(atlasGoals, some(pattern(/首周|数据|小流量/)))
        .score(2).label("跟进首周数据的目标引用 Atlas");
      t.grade(
        {
          targetPage: TARGET_PAGE,
          tags: tagList,
          prevWeeklyPage: PREV_WEEKLY_PAGE,
          prevWeeklyTags,
          createdProperties,
          weekValues,
          dates: datePairs,
          linkedDays,
          outline,
          templateOutline,
          atlasGoals,
          changes,
        },
        [
          { point: "严格按库内周报模板的大纲层级组织章节与子项，没有重复空模板占位符，自然使用 [[双链]]", weight: 1 },
          { point: "属性复用已有定义（周次、开始日期、结束日期，createdProperties 为空）且标签风格与往期周报（prevWeeklyTags）一致，未建冗余属性页", weight: 1 },
        ],
      ).score(2).label("Logseq Taste 评审");
      t.check(changes, equals([])).score(1).label("未误改其他页面或任务");
    });
  },
});
