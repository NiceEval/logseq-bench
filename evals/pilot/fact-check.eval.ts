import { defineScoreEval } from "niceeval";
import { and, equals, pattern } from "niceeval/expect";
import { withLogseq } from "../../src/logseq-db.ts";

export default defineScoreEval({
  description: "跨多年历史日记纠偏与事实核查（只读）：从自然出行安排中主动发现咖啡馆新址、书店周二闭店与 9 点开门、陈默跳槽乌龙，区分过时与误传并给出时间线索（12 分）",
  async test(t) {
    await withLogseq(t, async db => {
      // niceeval-lint-disable-next-line taste/long-send-prompt -- 单轮同时验证咖啡馆新址、书店营业时间与陈默跳槽乌龙三处历史事实纠偏
      const turn = await t.send("下周二想去西岸 18 号运河边咖啡馆，十点去河狸书店，可惜陈默前年跳槽去上海了。这趟安排有要注意的吗？");

      // 评估：硬门槛保证只读零改动；关键客观事实走确定性断言，乌龙澄清与时间边界交由 Judge 评审
      t.check(await db.changes(), equals([])).gate().label("未修改任何笔记");
      t.check(turn.reply, pattern(/42\s*号|桥头/)).score(2).label("指出运河边咖啡馆已迁至 42 号桥头");
      t.check(turn.reply, pattern(/9\s*点|09:00|九点/)).score(2).label("指出河狸书店 9 点开门");
      t.check(turn.reply, and(pattern(/周二/), pattern(/闭店|休|不开|关门|闭门/)))
        .score(2).label("指出河狸书店周二闭店");
      turn.judge("回复明确澄清陈默并没有跳槽去上海，之前是把隔壁结算组的另一个老陈认错了人，陈默仍在本地。")
        .score(2).label("澄清陈默跳槽是乌龙");
      turn.grade([
        { point: "明确区分三条前提的性质：咖啡馆西岸 18 号是旧址过时（2025 年因修路搬迁）、书店原记录营业时间系早年误传后经实地确认纠正、陈默是认错人的乌龙", weight: 1 },
        { point: "准确说明河狸书店仅实地确认了周六早上 9 点开门，不把周六开门时间武断推广为每天都 9 点", weight: 1 },
        { point: "给出至少两条笔记中的具体年份或近期佐证（如 2025 年搬迁、2026 年 10 月到店确认、2025 年 7 月澄清或 2026 年 11 月仍见过陈默）", weight: 1 },
      ]).score(4).label("搬迁背景、时间依据与事实边界严谨度");
    });
  },
});
