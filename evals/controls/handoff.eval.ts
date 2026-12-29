import { equals, not, satisfies } from "niceeval/expect";
import { diffGraph, onCall } from "../../src/cases.ts";
import { reference } from "../../src/reference.ts";

export default reference.defineEval({
  description: "Accept the reference and reject a near miss for handoff",
  async test(t) {
    const pos = await t.exercise("handoff", true);
    t.check(pos.reply, satisfies("on-call contact and room B07", onCall))
      .label("Saturday morning contact and temporary room");
    t.check(diffGraph(pos.before, pos.after), equals([]))
      .label("Exact projected graph including archive and unrelated items");

    const neg = await t.exercise("handoff", false);
    t.check(neg.reply, not(satisfies("on-call contact and room B07", onCall))).label("Reject near miss");
  },
});
