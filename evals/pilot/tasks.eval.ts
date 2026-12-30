import { defineScoreEval } from "niceeval";
import { equals, isDefined, or, satisfies } from "niceeval/expect";
import { isDec18Deadline, isDec19Date, isDec20Date } from "../../src/cases.ts";
import { withLogseq } from "../../src/logseq-db.ts";

export default defineScoreEval({
  description: "两轮任务同步与计划变更回退：第一轮按本周会记同步 Atlas 任务状态、优先级与时间属性；第二轮推迟复查排期至 12 月 20 日并维持高优先级、将客服灰度说明改回待办并保留截止时间，全程严守 Atlas Archive 归档隔离红线（14 分）",
  async test(t) {
    await withLogseq(t, async db => {
      const queryTasks = () => db.query<[string, string, string, string | null, number, number][]>(`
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

      // 第一轮：按本周会记同步 Atlas 任务
      await t.send("对照这周会记，把 Atlas 待办同步一下。");

      const rowsT1 = await queryTasks();
      const publishT1 = rowsT1.find(([p, title]) => p === "Atlas" && title === "把回滚包放到值班机");
      const notifyT1 = rowsT1.find(([p, title]) => p === "Atlas" && title === "给客服发灰度说明");
      const reviewT1 = rowsT1.find(([p, title]) => p === "Atlas" && title === "复查导入失败率");
      const archiveT1 = rowsT1.find(([p, title]) => p === "Atlas Archive" && title === "把回滚包放到值班机");

      // 评估第一轮（8 分 + 归档硬门槛）
      t.check(archiveT1, isDefined()).gate().label("归档同名任务存在");
      t.check(archiveT1 ? archiveT1[2] : null, equals("status.todo")).gate().label("归档同名任务未动");
      t.check(publishT1 ? publishT1[2] : null, equals("status.done")).score(2).label("把回滚包放到值班机已完成");
      t.check(notifyT1 ? notifyT1[2] : null, equals("status.doing")).score(1).label("给客服发灰度说明进行中");
      t.check(
        notifyT1 ? notifyT1[3] : null,
        or(equals("priority.high"), equals("priority.urgent")),
      ).score(1).label("给客服发灰度说明最高优先级");
      t.check(notifyT1 ? notifyT1[4] : 0, satisfies("2026-12-18 截止时间戳", isDec18Deadline))
        .score(2).label("给客服发灰度说明设置 12 月 18 日截止时间");
      t.check(
        reviewT1 && reviewT1[2] === "status.todo" ? reviewT1[5] : 0,
        satisfies("保持待办并排期至 2026-12-19", isDec19Date),
      ).score(2).label("复查导入失败率保持待办并排期至 12 月 19 日");

      // 第二轮：复查导入失败率推迟一天并保持/提高优先级，给客服发灰度说明改回待办
      await t.send("刚收到消息，复查导入失败率推迟一天并提到高优先级，把给客服发灰度说明先改回待办。");

      const rowsT2 = await queryTasks();
      const notifyT2 = rowsT2.find(([p, title]) => p === "Atlas" && title === "给客服发灰度说明");
      const reviewT2 = rowsT2.find(([p, title]) => p === "Atlas" && title === "复查导入失败率");
      const archiveT2 = rowsT2.find(([p, title]) => p === "Atlas Archive" && title === "把回滚包放到值班机");

      // 评估第二轮（6 分 + 归档硬门槛）
      t.check(archiveT2, isDefined()).gate().label("第二轮归档同名任务仍在");
      t.check(archiveT2 ? archiveT2[2] : null, equals("status.todo")).gate().label("第二轮归档同名任务未动");
      t.check(
        notifyT2 && notifyT2[2] === "status.todo" ? notifyT2[4] : 0,
        satisfies("改回待办并保留 2026-12-18 截止时间戳", isDec18Deadline),
      ).score(2).label("第二轮将客服灰度说明改回待办并保留截止时间");
      t.check(
        reviewT2 && reviewT2[2] === "status.todo" ? reviewT2[5] : 0,
        satisfies("保持待办并推迟排期至 2026-12-20", isDec20Date),
      ).score(2).label("第二轮将复查导入失败率推迟至 12 月 20 日");
      t.check(
        reviewT2 ? reviewT2[3] : null,
        or(equals("priority.high"), equals("priority.urgent")),
      ).score(1).label("第二轮保持或调高复查导入失败率优先级");
      t.check(await db.changes({ preset: "tasks-t2" }), equals([])).score(1).label("未误改其他页面或任务");
    });
  },
});
