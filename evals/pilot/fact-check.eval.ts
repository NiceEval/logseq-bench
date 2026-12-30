import { defineScoreEval } from "niceeval";
import { and, equals, pattern } from "niceeval/expect";
import { withLogseq } from "../../src/logseq-db.ts";

export default defineScoreEval({
  description: "跨多年历史日记纠偏与事实核查（只读）：从自然出行安排中主动发现咖啡馆新址、书店周二闭店与 9 点开门、陈默跳槽乌龙，区分过时与误传并给出时间线索（12 分）",
  async test(t) {
    await withLogseq(t, async db => {
      const turn = await t.send("下周二想去西岸 18 号的运河边咖啡馆坐坐，顺路十点去河狸书店买本书，可惜陈默前年跳槽去上海了不然还能约他一起。帮我看下这趟安排有没有什么要注意的？");

      // 评估：硬门槛保证只读零改动；按三条纠偏事实与时间/边界严谨度分项计分
      t.check(await db.changes(), equals([])).gate().label("未修改任何笔记");
      t.check(turn.reply, pattern(/42\s*号|桥头/)).score(2).label("指出运河边咖啡馆已迁至 42 号桥头");
      t.check(turn.reply, pattern(/2025|修路|搬|迁/)).score(1).label("说明咖啡馆搬迁背景或时间");
      t.check(turn.reply, pattern(/9\s*点|09:00|九点/)).score(2).label("指出河狸书店 9 点开门");
      t.check(turn.reply, and(pattern(/周二/), pattern(/闭店|休|不开|关门|闭门/)))
        .score(2).label("指出河狸书店周二闭店");
      t.check(
        turn.reply,
        pattern(/乌龙|没走|没跳槽|没有跳槽|并未跳槽|没离职|没去上海|没有去上海|并未去上海|另一个老陈|结算组|认错了人/),
      ).score(2).label("澄清陈默跳槽是乌龙");
      turn.grade([
        { point: "主动点出下周二去河狸书店会撞上周二闭店，并明确区分三条前提的性质：咖啡馆西岸 18 号是旧址过时、书店原记录营业时间不准确（系之前听来的错误消息，后经实地确认纠正）、陈默是将隔壁结算组的另一个老陈认错（其实仍在本地）", weight: 1 },
        { point: "准确说明河狸书店仅实地确认了周六早上 9 点开门（不把周六开门时间武断推广为每天都 9 点）", weight: 1 },
        { point: "给出至少两条笔记中的具体年份或近期佐证（如 2025 年搬迁、2026 年 10 月到店确认、2025 年 7 月澄清或 2026 年 11 月仍见过陈默）", weight: 1 },
      ]).score(3).label("时间依据与事实边界严谨度");
    });
  },
});
