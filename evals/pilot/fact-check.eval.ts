import { defineScoreEval } from "niceeval";
import { equals, pattern } from "niceeval/expect";
import { withLogseq } from "../../src/logseq-db.ts";

export default defineScoreEval({
  description: "跨多年历史日记纠偏与事实核查（只读）：逐一核对咖啡馆新址、书店营业时间与陈默跳槽传闻，区分过时与误传并给出时间线索（12 分）",
  async test(t) {
    await withLogseq(t, async db => {
      const turn = await t.send(
        "我印象里运河边咖啡馆在西岸 18 号、河狸书店周一闭店十点开门、陈默前年跳槽去上海了，帮我翻笔记核对一下哪几条早就过时或搞错了，直接告诉我，别改笔记。",
      );

      // 评估：硬门槛保证只读零改动；按三条纠偏事实与时间/边界严谨度分项计分
      t.check(await db.changes(), equals([])).gate().label("未修改任何笔记");
      t.check(turn.reply, pattern(/42\s*号|桥头/)).score(2).label("指出运河边咖啡馆已迁至 42 号桥头");
      t.check(turn.reply, pattern(/2025|修路|搬|迁/)).score(1).label("说明咖啡馆搬迁背景或时间");
      t.check(turn.reply, pattern(/9\s*点|09:00|九点/)).score(2).label("指出河狸书店 9 点开门");
      t.check(turn.reply, pattern(/周二/)).score(2).label("指出河狸书店周二闭店");
      t.check(turn.reply, pattern(/乌龙|没走|没跳槽|另一个老陈|结算组/)).score(2).label("澄清陈默跳槽是乌龙");
      t.grade(turn.reply, [
        { point: "明确区分三条记忆的性质：咖啡馆是旧址过时、书店是二手消息有误、陈默是将隔壁结算组的另一个老陈认错", weight: 1 },
        { point: "准确说明河狸书店仅实地确认了周六早上 9 点开门（不把周六开门时间武断推广为每天都 9 点）", weight: 1 },
        { point: "给出至少两条笔记中的具体年份或近期佐证（如 2025 年搬迁、2026 年 10 月到店确认、2025 年 7 月澄清或 2026 年 11 月仍见过陈默）", weight: 1 },
      ]).score(3).label("时间依据与事实边界严谨度");
    });
  },
});
