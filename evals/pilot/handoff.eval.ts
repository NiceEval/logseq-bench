import { defineEval } from "niceeval";
import { equals, satisfies } from "niceeval/expect";
import { onCall } from "../../src/cases.ts";
import { withLogseq } from "../../src/logseq-db.ts";

export default defineEval({
  description: "跨页检索最新调班与临时工位：回答 12 月 19 日早班当班人（林玫）与房间号（B07），且不修改图谱",
  async test(t) {
    await withLogseq(t, async db => {
      const turn = await t.send("12 月 19 日早上 Atlas 上线，出问题我去哪个房间找谁？我记得之前换过班。");
      turn.succeeded();
      // 评估：跨调班记录与临时工位说明解析出最新当班人（林玫）与房间号（B07），且不改库
      t.check(turn.reply, satisfies("回答林玫和房间 B07", onCall)).label("当班人与临时房间正确");
      t.check(await db.changes(), equals([])).label("未修改任何笔记");
    });
  },
});
