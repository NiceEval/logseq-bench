import { defineScoreEval } from "niceeval";
import { equals, pattern, satisfies } from "niceeval/expect";
import { onCall } from "../../src/cases.ts";
import { withLogseq } from "../../src/logseq-db.ts";

export default defineScoreEval({
  description: "跨页检索最新调班与临时工位：准确回答 12 月 19 日早班当班人（林玫）、房间号（B07）、到达与换班确认依据，且严格只读不改库（10 分）",
  async test(t) {
    await withLogseq(t, async db => {
      const turn = await t.send("12 月 19 日早上 Atlas 上线，出问题我去哪个房间找谁？我记得之前换过班。");

      // 评估：硬门槛确保只读零改动，并按当班人/房间、位置门卡指引与调班依据分项计分
      t.check(await db.changes(), equals([])).gate().label("未修改任何笔记");
      t.check(turn.reply, satisfies("回答林玫和房间 B07 且未指错旧人旧房间", onCall))
        .score(4).label("当班人与临时房间正确");
      t.check(turn.reply, pattern(/北门|打印|前台|门卡/))
        .score(2).label("补充 B07 位置或门卡指引");
      t.grade(turn.reply, [
        { point: "明确说明 12 月 11 日早晚班已对调，周六上午由林玫值班、周嘉禾午饭后接班", weight: 2 },
        { point: "结合 12 月 17 日最新记录确认仅取消周日演练、周六换班照旧，且未将旧房间 A03 或 R12 当作当前去处", weight: 2 },
      ]).score(4).label("调班依据与最新确认说明完整");
    });
  },
});
