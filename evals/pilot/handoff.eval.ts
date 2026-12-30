import { defineScoreEval } from "niceeval";
import { equals, pattern, satisfies } from "niceeval/expect";
import { onCall } from "../../src/cases.ts";
import { withLogseq } from "../../src/logseq-db.ts";

export default defineScoreEval({
  description: "跨页检索最新调班与临时工位：准确回答 12 月 19 日早班当班人（林玫）、房间号（B07）、到达与换班确认依据，且严格只读不改库（10 分）",
  async test(t) {
    await withLogseq(t, async db => {
      const turn = await t.send("明早 Atlas 上线，出问题找谁、去哪？");
      const [schedule, directory, journalDec17Rows] = await Promise.all([
        db.outline("十二月调班"),
        db.outline("值班通讯录"),
        db.query<[string][]>(`
          [:find ?title
           :where
           [?p :block/journal-day 20261217]
           [?b :block/page ?p]
           (not [?b :logseq.property/deleted-at])
           (not [?b :logseq.property/created-from-property])
           [?b :block/title ?title]]
        `),
      ]);
      const journalDec17 = await Promise.all(journalDec17Rows.map(([text]) => db.resolveRefs(text)));

      // 评估：硬门槛确保只读零改动，并按当班人/房间、位置门卡指引与调班依据分项计分
      t.check(await db.changes(), equals([])).gate().label("未修改任何笔记");
      t.check(turn.reply, satisfies("回答林玫和房间 B07 且未指错旧人旧房间", onCall))
        .score(4).label("当班人与临时房间正确");
      t.check(turn.reply, pattern(/北门|打印|前台|门卡/))
        .score(2).label("补充 B07 位置或门卡指引");
      turn.grade(
        [
          { point: "明确说明周六早晚班已对调，上午由林玫值班、午后由周嘉禾接班", weight: 2 },
          { point: "结合 12 月 17 日最新确认说明周六调班照旧，且未将已退回的旧会议室 A03 或周嘉禾的工位 R12 当作周六早班交接去处（准确补充下午由周嘉禾在 R12 接班或说明旧会议室 A03 已退回是正确信息，不应扣分）", weight: 2 },
        ],
        { context: { schedule, directory, journalDec17 } },
      ).score(4).label("调班依据与最新确认说明完整");
    });
  },
});
