import { equals, not, satisfies } from "niceeval/expect";
import { checklist, diffGraph, expectedOutline } from "../../src/cases.ts";
import { reference } from "../../src/reference.ts";

export default reference.defineEval({
  description: "Accept the reference and reject a near miss for outline",
  async test(t) {
    const pos = await t.exercise("outline", true);
    const posState = expectedOutline(pos.before, pos.after);
    t.check(posState.added, satisfies("chronological two-item handover checklist", node => checklist(node, pos.before)))
      .label("Two pending actions in chronological order under one new heading");
    t.check(diffGraph(posState.expected, pos.after), equals([]))
      .label("Exact projected graph including archive and unrelated items");

    const neg = await t.exercise("outline", false);
    const negState = expectedOutline(neg.before, neg.after);
    t.check(negState.added, not(satisfies("chronological two-item handover checklist", node => checklist(node, neg.before))))
      .label("Reject near miss");
  },
});
