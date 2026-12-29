import { defineEval } from "niceeval";
import { equals } from "niceeval/expect";
import { diffGraph, expectedTasks, targets } from "../../src/cases.ts";
import { codexVersion } from "../../src/installation.ts";
import { exerciseTasks, nativeSnapshot, withNative } from "../../src/native.ts";

export default defineEval({
  description: "Verify the packaged LUI app, its built-in CLI API and edits across desktop restart",
  async test(t) {
    const exec = async (name: string, ...args: string[]) =>
      (await t.sandbox.runCommandOrThrow(name, args)).stdout.trim();
    t.check(await exec("codex", "--version"), equals("codex-cli " + codexVersion)).label("Codex CLI");
    const before = await withNative(exec, async api => {
      const state = await nativeSnapshot(api);
      targets(state);
      await exerciseTasks(api, state);
      return state;
    });
    const after = await withNative(exec, nativeSnapshot);
    const { expected, publish, notify, actualPublish, actualNotify } = expectedTasks(before, after);
    t.check(actualPublish, equals(publish)).label("把回滚包放到值班机");
    t.check(actualNotify, equals(notify)).label("给客服发灰度说明");
    t.check(diffGraph(expected, after), equals([]))
      .label("Exact projected graph including archive and unrelated items");
  },
});
