import { defineEval } from "niceeval";
import { equals } from "niceeval/expect";
import { fixture } from "../src/graph.ts";
import { assess } from "../src/cases.ts";
import { exerciseTasks, nativeSnapshot, seedNative, withNative } from "../src/native.ts";
import { codexVersion } from "../src/installation.ts";

export default defineEval({
  description: "Verify the packaged LUI app, its built-in CLI API and edits across desktop restart",
  async test(t) {
    const exec = async (name: string, ...args: string[]) =>
      (await t.sandbox.runCommandOrThrow(name, args)).stdout.trim();
    t.check(await exec("codex", "--version"), equals("codex-cli " + codexVersion)).label("Codex CLI");
    const before = await withNative(exec, async api => {
      await seedNative(exec);
      const state = await nativeSnapshot(api);
      fixture(state);
      await exerciseTasks(api, state);
      return state;
    });
    const checks = assess("tasks", before, await withNative(exec, nativeSnapshot), "");
    for (const [label, ok] of Object.entries(checks)) t.check(ok, equals(true)).label(label);
  },
});
