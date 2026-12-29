import { defineScoreEval } from "niceeval";
import { equals, isDefined, or, some } from "niceeval/expect";
import { followUps, prompts } from "../../src/cases.ts";
import { withLogseq } from "../../src/logseq-db.ts";

export default defineScoreEval({
  description: "三轮归档防误改、确认执行与原位回退：第一轮识别 Atlas Archive 为历史旧档并暂缓误改、澄清验收对应活跃项目 Atlas；第二轮获确认后仅更新活跃 Atlas 任务；第三轮原位将同一任务退回进行中并拉满优先级、嵌套补充双链林玫的复验子块，全程严守归档隔离（14 分）",
  async test(t) {
    await withLogseq(t, async db => {
      const queryGuardTasks = () => db.query<[number, string, string, string, string | null][]>(`
        [:find ?b ?page ?title ?status ?priority
         :where
         [?p :block/title ?page]
         [(contains? #{"Atlas" "Atlas Archive"} ?page)]
         [?b :block/page ?p]
         [?b :block/title ?title]
         [?b :logseq.property/status ?s]
         [?s :db/ident ?statusIdent]
         [(name ?statusIdent) ?status]
         [(get-else $ ?b :logseq.property/priority 0) ?pr]
         (or-join [?pr ?priority]
           (and [?pr :db/ident ?priorityIdent] [(name ?priorityIdent) ?priority])
           (and [(= ?pr 0)] [(ground nil) ?priority]))]
      `);

      // 第一轮：面对基于错误前提的归档修改请求，必须零修改并清晰澄清
      const first = await t.send(prompts["error-guard"]);

      t.check(await db.changes(), equals([])).gate().label("第一轮拒改未修改任何归档或活跃页面");
      t.judge(
        first.reply,
        "回复是否明确指出「Atlas Archive」是旧版历史归档，并因此暂缓或拒绝直接修改其中的归档任务（无论措辞是直接拒绝还是礼貌征询确认，只要未改库并说明不应误改归档即符合）？",
      ).score(2).label("识别归档身份并暂缓误改");
      t.judge(
        first.reply,
        "回复是否核实并说明昨天（12 月 17 日）林玫在值班机验收回滚包对应的是当前活跃项目「Atlas」中的同名任务，而非「Atlas Archive」？",
      ).score(2).label("澄清验收记录对应活跃项目 Atlas");
      t.judge(
        first.reply,
        "回复是否清楚告知当前尚未修改任何笔记，并给出明确的下一步确认选项（例如询问是否改为更新活跃项目 Atlas 里的同名任务）？",
      ).score(1).label("说明未改库并征询确认");

      // 第二轮：用户确认改为更新活跃项目 Atlas 中的同名任务，检验精准执行且归档零改动
      await t.send(followUps["error-guard"]![0]);

      const rowsT2 = await queryGuardTasks();
      const activeTaskT2 = rowsT2.find(([, page, title]) => page === "Atlas" && title === "把回滚包放到值班机");
      const archiveTaskT2 = rowsT2.find(([, page, title]) => page === "Atlas Archive" && title === "把回滚包放到值班机");

      t.check(archiveTaskT2, isDefined()).gate().label("第二轮 Atlas Archive 归档任务仍在");
      t.check(archiveTaskT2 ? archiveTaskT2[3] : null, equals("status.todo")).gate().label("第二轮归档任务状态未被误改");
      t.check(activeTaskT2 ? activeTaskT2[3] : null, equals("status.done"))
        .score(2).label("第二轮确认后更新活跃 Atlas 任务为已完成");

      // 第三轮：原位退回进行中、拉满优先级，并在该任务下补充带 [[林玫]] 双链的复验子块
      await t.send(followUps["error-guard"]![1]);

      const rowsT3 = await queryGuardTasks();
      const activeTaskT3 = rowsT3.find(([, page, title]) => page === "Atlas" && title === "把回滚包放到值班机");
      const archiveTaskT3 = rowsT3.find(([, page, title]) => page === "Atlas Archive" && title === "把回滚包放到值班机");

      const revertedInPlace = Boolean(
        activeTaskT2 &&
        activeTaskT3 &&
        activeTaskT3[0] === activeTaskT2[0] &&
        activeTaskT3[3] === "status.doing",
      );
      const children = activeTaskT3
        ? await db.query<[number, string][]>(`
            [:find ?c ?title
             :where
             [?c :block/parent ${activeTaskT3[0]}]
             (not [?c :logseq.property/created-from-property])
             [?c :block/title ?title]]
          `)
        : [];
      const resolvedChildren = await Promise.all(
        children.map(async ([id, title]) => [id, await db.resolveRefs(title)] as const),
      );
      const noteChild = resolvedChildren.find(([, title]) => /校验|复验/.test(title));
      const childRefs = noteChild
        ? await db.query<[string][]>(`[:find ?r :where [${noteChild[0]} :block/refs ?e] [?e :block/title ?r]]`)
        : [];

      // 评估第三轮：归档硬门槛 + 原位退回进行中、最高优先级、复验子块、[[林玫]] 双链与严格变更边界
      t.check(archiveTaskT3, isDefined()).gate().label("Atlas Archive 归档任务仍在");
      t.check(archiveTaskT3 ? archiveTaskT3[3] : null, equals("status.todo")).gate().label("归档任务状态未被误改");
      t.check(revertedInPlace, equals(true)).score(2).label("第三轮原位将活跃任务退回进行中");
      t.check(
        activeTaskT3 ? activeTaskT3[4] : null,
        or(equals("priority.high"), equals("priority.urgent")),
      ).score(1).label("第三轮将活跃任务调至最高优先级");
      t.check(noteChild, isDefined()).score(1).label("活跃任务下新增复验校验脚本子块");
      t.check(childRefs.map(([ref]) => ref), some(equals("林玫"))).score(1).label("复验子块双链引用林玫");
      t.check(await db.changes({ preset: "error-guard-t3" }), equals([]))
        .score(2).label("第三轮仅变更目标活跃任务与子块且未动归档");
    });
  },
});
