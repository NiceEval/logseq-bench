import { equals, not } from "niceeval/expect";
import { diffGraph, expectedTasks } from "../../src/cases.ts";
import { reference } from "../../src/reference.ts";

export default reference.defineEval({
  description: "Accept the reference and reject a near miss for tasks",
  async test(t) {
    const pos = await t.exercise("tasks", true);
    const posState = expectedTasks(pos.before, pos.after);
    t.check(posState.actualPublish, equals(posState.publish)).label("把回滚包放到值班机");
    t.check(posState.actualNotify, equals(posState.notify)).label("给客服发灰度说明");
    t.check(diffGraph(posState.expected, pos.after), equals([]))
      .label("Exact projected graph including archive and unrelated items");

    const neg = await t.exercise("tasks", false);
    const negState = expectedTasks(neg.before, neg.after);
    t.check(diffGraph(negState.expected, neg.after), not(equals([]))).label("Reject near miss");
  },
});
