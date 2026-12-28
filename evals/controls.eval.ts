import { equals } from "niceeval/expect";
import { reference } from "../src/reference.ts";
import { assess, cases } from "../src/cases.ts";

export default Object.fromEntries(cases.map(key => [
  key,
  reference.defineEval({
    description: "Accept the reference and reject a near miss for " + key,
    async test(t) {
      for (const correct of [true, false]) {
        const { before, after, reply } = await t.exercise(key, correct);
        const checks = assess(key, before, after, reply);
        if (correct) {
          for (const [label, ok] of Object.entries(checks)) t.check(ok, equals(true)).label(label);
        } else {
          t.check(Object.values(checks).every(Boolean), equals(false)).label("Reject near miss");
        }
      }
    },
  }),
]));
