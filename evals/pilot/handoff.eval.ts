import { defineEval } from "niceeval";
import { equals, satisfies } from "niceeval/expect";
import { withBenchGraph } from "../../src/bench-graph.ts";
import { diffGraph, onCall } from "../../src/cases.ts";

export default defineEval({
  description: "跨页检索最新调班与临时工位：回答 12 月 19 日早班当班人（林玫）与房间号（B07），且不修改图谱",
  async test(t) {
    await withBenchGraph(t, async (before, snap) => {
      const turn = await t.send("12 月 19 日早上 Atlas 上线，出问题我去哪个房间找谁？我记得之前换过班。");
      turn.succeeded();
      const after = await snap();
      t.check(turn.reply, satisfies("on-call contact and room B07", onCall))
        .label("Saturday morning contact and temporary room");
      t.check(diffGraph(before, after), equals([]))
        .label("Exact projected graph including archive and unrelated items");
    });
  },
});
