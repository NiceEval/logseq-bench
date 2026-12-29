import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { luiModels } from "../src/lui-models.ts";
import { compactDatabase, keytarDir, modelConfig, nativeBundle, nativeCli, nativeSkill } from "../src/runtime.ts";
import { collectTraces } from "../site/traces.js";
import { eligibleVersion } from "../site/results.js";

test("each model gets exactly the same LUI pilot conditions and its own experiment identity", async t => {
  // NiceEval reads upload sources when an experiment is imported. This unit
  // test checks metadata only, so give sandbox inputs local test files/dirs.
  for (const [source, fixture] of [
    [nativeBundle, "lui-models.test.ts"],
    [compactDatabase, "bench.test.ts"],
    [nativeCli, "scores.test.ts"],
    [nativeSkill, "results.test.ts"],
    [keytarDir, "."],
  ] as const) {
    const original = source.href;
    t.after(() => { source.href = original; });
    source.href = new URL(fixture, import.meta.url).href;
  }
  const { default: native } = await import("../experiments/pilot/lui.ts");
  const dir = new URL("../experiments/pilot/models/", import.meta.url);
  assert.deepEqual(readdirSync(dir).filter(name => name.endsWith(".ts")).sort(), luiModels.map(name => name + ".ts").sort());
  for (const model of luiModels) {
    const { default: exp } = await import(new URL(model + ".ts", dir).href);
    assert.equal(exp.model, model);
    assert.equal(exp.adapter.name, native.adapter!.name);
    assert.equal(exp.reasoningEffort, modelConfig.reasoningEffort);
    assert.deepEqual(exp.evals, ["pilot/"]);
    assert.equal(exp.attempts, 1);
    assert.deepEqual(exp.flags, native.flags);
    const runId = "14563d66-9f6b-4ed0-9381-74b324888772";
    const run = {
      runId, experimentId: "pilot/models/" + model, model, reasoningEffort: exp.reasoningEffort,
      state: "completed", adapter: exp.adapter, flags: exp.flags,
    };
    assert.equal(eligibleVersion(run), "lui");
    assert.equal(eligibleVersion({ ...run, model: modelConfig.model }), undefined);
    assert.equal(eligibleVersion({ ...run, reasoningEffort: "low" }), undefined);
    assert.equal(eligibleVersion({ ...run, flags: { ...run.flags, target: "2.0.4" } }), undefined);
    assert.equal(eligibleVersion({ ...run, flags: { ...run.flags, skill: false } }), undefined);
    const records = await collectTraces({
      query: { inspect: () => ({ runs: [{ runId, experimentId: run.experimentId, coverage: { published: 1 } }] }) },
      readRunSnapshot: () => ({ ...run, cells: [{
        evalId: "pilot/tasks", action: "executed", originRunId: runId, locator: "@A12", attemptOrdinal: 0,
        verdict: "passed", outcome: "completed",
      }] }),
    });
    assert.deepEqual(records.map(r => [r.summary.version, r.summary.model]), [["lui", model]]);
  }
});
