import { equals, not, satisfies } from "niceeval/expect";
import { diffGraph, expectedResearch, researchValid } from "../../src/cases.ts";
import { reference } from "../../src/reference.ts";

export default reference.defineEval({
  description: "Accept the reference and reject a near miss for research",
  async test(t) {
    const pos = await t.exercise("research", true);
    const posState = expectedResearch(pos.before, pos.after);
    t.check(posState.created, satisfies("tagged research page with citations and final decision", page => researchValid(page, posState.allowedTagIds)))
      .label("New tagged research page citing original notes and final decision");
    t.check(diffGraph(posState.expected, pos.after), equals([]))
      .label("Exact projected graph including archive and unrelated items");

    const neg = await t.exercise("research", false);
    const negState = expectedResearch(neg.before, neg.after);
    t.check(negState.created, not(satisfies("tagged research page with citations and final decision", page => researchValid(page, negState.allowedTagIds))))
      .label("Reject near miss");
  },
});
