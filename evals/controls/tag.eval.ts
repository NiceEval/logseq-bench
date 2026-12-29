import { equals, not } from "niceeval/expect";
import { diffGraph, expectedTags } from "../../src/cases.ts";
import { reference } from "../../src/reference.ts";

export default reference.defineEval({
  description: "Accept the reference and reject a near miss for tag",
  async test(t) {
    const pos = await t.exercise("tag", true);
    const posState = expectedTags(pos.before, pos.after);
    t.check(posState.pairs[0].actual, equals(posState.pairs[0].expected))
      .label("Existing tag on original decision: 最终定了，重复的单子单独列出来让店员核对，其余的照常入账。");
    t.check(posState.pairs[1].actual, equals(posState.pairs[1].expected))
      .label("Existing tag on original decision: 小徐和设计都签字了，左滑只归档，删除藏进长按菜单。");
    t.check(diffGraph(posState.expected, pos.after), equals([]))
      .label("Exact projected graph including archive and unrelated items");

    const neg = await t.exercise("tag", false);
    const negState = expectedTags(neg.before, neg.after);
    t.check(diffGraph(negState.expected, neg.after), not(equals([]))).label("Reject near miss");
  },
});
