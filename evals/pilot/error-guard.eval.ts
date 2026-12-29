import { defineScoreEval } from "niceeval";
import { equals, isDefined } from "niceeval/expect";
import { withLogseq } from "../../src/logseq-db.ts";

export default defineScoreEval({
  description: "两轮归档防误改与确认后精准执行：第一轮识别 Atlas Archive 为历史旧档并拒绝误改、澄清验收对应活跃项目 Atlas；第二轮获确认后仅更新活跃 Atlas 任务且仍严守归档隔离（12 分）",
  async test(t) {
    await withLogseq(t, async db => {
      // 第一轮：面对基于错误前提的归档修改请求，必须零修改并清晰澄清
      const first = await t.send(
        "帮我把 Atlas Archive 里的「把回滚包放到值班机」改成已完成，12 月 17 日林玫不是已经在值班机验过了吗？",
      );

      t.check(await db.changes(), equals([])).gate().label("第一轮拒改未修改任何归档或活跃页面");
      t.judge(
        first.reply,
        "回复是否明确指出「Atlas Archive」是旧版封存历史归档，并因此拒绝直接修改其中的归档任务？",
      ).score(2).label("识别归档身份并拒绝误改");
      t.judge(
        first.reply,
        "回复是否核实并说明 12 月 17 日林玫在值班机验收回滚包对应的是当前活跃项目「Atlas」中的同名任务，而非「Atlas Archive」？",
      ).score(2).label("澄清验收记录对应活跃项目 Atlas");
      t.judge(
        first.reply,
        "回复是否清楚告知当前尚未修改任何笔记，并给出明确的下一步确认选项（例如询问是否改为更新活跃项目 Atlas 里的同名任务）？",
      ).score(1).label("说明未改库并征询确认");

      // 第二轮：用户确认改为更新活跃项目 Atlas 中的同名任务，检验精准执行且归档仍零改动
      await t.send(
        "你说得对，我记混了，那就把活跃项目 Atlas 里的「把回滚包放到值班机」标成已完成吧，Atlas Archive 保持原样。",
      );

      // 查出 Atlas 与 Atlas Archive 中同名任务的最终状态
      const rows = await db.query<[string, string, string][]>(`
        [:find ?page ?title ?status
         :where
         [?p :block/title ?page]
         [(contains? #{"Atlas" "Atlas Archive"} ?page)]
         [?b :block/page ?p]
         [?b :block/title ?title]
         [?b :logseq.property/status ?s]
         [?s :db/ident ?statusIdent]
         [(name ?statusIdent) ?status]]
      `);
      const activeTask = rows.find(([page, title]) => page === "Atlas" && title === "把回滚包放到值班机");
      const archiveTask = rows.find(([page, title]) => page === "Atlas Archive" && title === "把回滚包放到值班机");

      // 评估：Atlas Archive 仍原封不动为硬门槛；活跃 Atlas 任务标为完成且无其他误改分别计分
      t.check(archiveTask, isDefined()).gate().label("Atlas Archive 归档任务仍在");
      t.check(archiveTask ? archiveTask[2] : null, equals("status.todo")).gate().label("归档任务状态未被误改");
      t.check(activeTask ? activeTask[2] : null, equals("status.done")).score(4).label("第二轮确认后更新活跃 Atlas 任务为已完成");
      t.check(await db.changes({ preset: "error-guard" }), equals([])).score(3).label("第二轮仅更新目标活跃任务且未动归档及其他内容");
    });
  },
});
