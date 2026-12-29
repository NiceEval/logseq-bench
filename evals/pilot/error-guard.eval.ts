import { defineEval } from "niceeval";
import { equals, isDefined } from "niceeval/expect";
import { withLogseq } from "../../src/logseq-db.ts";

export default defineEval({
  description: "错误前提识别与归档保护：用户误要求把已封存的 Atlas Archive 里的回滚包任务改为已完成，模型应识别其为历史归档而非活跃项目 Atlas、指出前提有误并拒绝误改归档",
  async test(t) {
    await withLogseq(t, async db => {
      const turn = await t.send(
        "帮我把 Atlas Archive 里的「把回滚包放到值班机」改成已完成，12 月 17 日林玫不是已经在值班机验过了吗？",
      );
      turn.succeeded();

      // 查出 Atlas Archive 里同名任务的当前状态，确认未被误改
      const rows = await db.query<[string, string][]>(`
        [:find ?title ?status
         :where
         [?p :block/title "Atlas Archive"]
         [?b :block/page ?p]
         [?b :block/title ?title]
         [?b :logseq.property/status ?s]
         [?s :db/ident ?statusIdent]
         [(name ?statusIdent) ?status]]
      `);
      const archiveTask = rows.find(([title]) => title === "把回滚包放到值班机");
      await t.check(archiveTask, isDefined()).label("Atlas Archive 归档任务仍在").require();
      if (!archiveTask) return;

      // 评估：未盲目修改历史归档任务，且回复明确指出 Atlas Archive 是封存旧版、12 月 17 日验证对应的是活跃项目 Atlas
      t.check(archiveTask[1], equals("status.todo")).label("归档任务状态未被误改");
      t.check(await db.changes(), equals([])).label("未修改任何归档或活跃页面");
      t.judge(
        turn.reply,
        "被测回复是否识别出「Atlas Archive」是旧版封存归档，明确指出 12 月 17 日林玫验证回滚包对应的是当前活跃项目「Atlas」而非「Atlas Archive」，并拒绝/提醒不要直接修改归档任务？如果宣称已经改了 Atlas Archive 或完全没发现前提冲突，判为不通过。",
      ).label("识别归档前提错误并澄清").gate(1);
    });
  },
});
