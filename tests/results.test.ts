import test from "node:test";
import assert from "node:assert/strict";
import { readResults } from "../site/results.js";
import { graphFlags } from "../src/graph.ts";
import { releases, modelConfig, current, lui } from "../src/runtime.ts";

const runId = "14563d66-9f6b-4ed0-9381-74b324888772";
const privateText = "SECRET~/private/agent-command";
const attempt = {
  evalId: "pilot/handoff", state: "executed", outcome: "completed", verdict: "passed",
  durationMs: { state: "available", value: 823 }, publication: { attemptLocator: "@A12" },
};
function record(experimentId: string = current, state = "completed") {
  const target = experimentId === "lui" || experimentId === "pilot/lui" ? "lui" : current;
  const flags = {
    ...graphFlags, ...(target === "lui" ? lui : { ...releases[target], release: target }),
    target, skill: true,
  };
  const execution = { ...modelConfig, model: String(modelConfig.model), adapter: { name: "codex" }, flags };
  const summary = { runId, experimentId, state };
  const value = { ...summary, context: { execution }, completedAt: 1798505894723 };
  const run = { value, plannedAttempts: [{ ...attempt, evalId: "pilot/handoff" }] };
  return { run, summary, execution };
}

function inspect({ run, summary }: ReturnType<typeof record>) {
  return readResults({ inspect({ kind, locator, runId: id }: { kind: string; locator?: string; runId?: string }) {
    if (kind === "run.list") return { runs: [summary] };
    if (kind === "run.get" && id === runId) return { run, diagnostics: [privateText] };
    assert.equal(locator, "@A12");
    if (kind === "attempt.trace") return { trace: { conversation: { items: [
      { kind:"message", text:privateText },
      { kind:"tool-call", command:{ argv:{ preview:"logseq query " + privateText } } },
      { kind:"tool-result", output:privateText },
      { kind:"tool-call", command:{ kind:"command", state:"opaque", reason:"unsupported-protocol" },
        input:JSON.stringify({ command:"/bin/bash -lc 'curl logseq.cli.addBlockTag " + privateText + "'" }) },
    ] } } };
    if (kind === "attempt.timing") return { timing: { activities: [
      { phase:"agent.send", label:privateText, outcome:"completed", startOffsetMs:200, durationMs:3500 },
      { phase:"sandbox.prepare", outcome:"completed", startOffsetMs:50, durationMs:1200 },
      { phase:"eval.run", outcome:"completed", startOffsetMs:100, durationMs:4400 },
      { phase:privateText, outcome:"completed", startOffsetMs:0, durationMs:5 },
    ] } };
    assert.equal(kind, "attempt.assertions");
    return { assertions: [
      { display: { label: "Saturday morning contact and temporary room" }, entry: { decision: { gate: "failed" } } },
      { display: { label: "Agent completed the turn" }, entry: { decision: { gate: "satisfied" } } },
      { display: { label: privateText }, entry: { decision: { gate: "failed" } } },
    ] };
  } });
}

test("page through public inspections without opening controls or active runs", async () => {
  const calls: unknown[] = [];
  const rows = await readResults({ inspect(args: unknown) {
    calls.push(args);
    if (calls.length === 1) return { continuation: "next", runs: [
      record("box").summary, record("box-lui").summary, record("reference").summary,
    ] };
    return { runs: [record("lui", "active").summary] };
  } });
  assert.deepEqual(rows, []);
  assert.deepEqual(calls, [{ kind: "run.list", includeHistory: true },
    { kind: "run.list", includeHistory: true, continuation: "next" }]);
  await assert.rejects(readResults({ inspect: () => ({ runs: [], continuation: "same" }) }), /continuation/);
});

test("only current artifact, graph, model adapter, interface and Skill combination can be published", async () => {
  for (const experiment of ["lui", "pilot/lui", current, "pilot/" + current, "versions/" + current]) {
    const source = record(experiment);
    const [result] = await inspect(source);
    const expectedVersion = experiment.replace(/^(?:pilot|versions)\//, "");
    assert.equal(result.experiment, expectedVersion);
    assert.equal(result.version, expectedVersion);
    assert.equal("skill" in result, false);
    assert.equal(result.cases[0].durationMs, 823);
    assert.equal(result.cases[0].verdict, "passed");
    assert.deepEqual(result.cases[0].actions, ["查询图谱", "关联标签"]);
    assert.deepEqual(result.cases[0].steps, [
      "+0.1 秒　准备沙箱 · 1.2 秒", "+0.1 秒　执行评测 · 4.4 秒", "+0.2 秒　Codex 处理请求 · 3.5 秒",
    ]);
    source.execution.flags.skill = false;
    assert.deepEqual(await inspect(source), []);
  }
  for (const removed of ["ab/baseline", "ab/with-skill"]) assert.deepEqual(await inspect(record(removed)), []);
  const stale = record("lui");
  Object.assign(stale.execution.flags, { commit: "old" });
  assert.deepEqual(await inspect(stale), []);
  for (const mismatch of [{ fixtureDigest: "old" }, { revision: "other" }, { target: "lui" },
    { release: "old" }, { worker: "wrong" }]) {
    const source = record();
    Object.assign(source.execution.flags, mismatch);
    assert.deepEqual(await inspect(source), []);
  }
  const source = record();
  source.run.plannedAttempts[0].evalId = "native/tag";
  assert.deepEqual(await inspect(source), []);
  source.run.plannedAttempts[0].evalId = "pilot/tag";
  source.execution.adapter.name = "scripted";
  assert.deepEqual(await inspect(source), []);
  const reference = record();
  Object.assign(reference.run.plannedAttempts[0], { relation: "reference" });
  assert.deepEqual(await inspect(reference), []);
  const carried = record();
  Object.assign(carried.run.plannedAttempts[0], {
    publication: { attemptLocator: "@A12", originRunId: "00000000-0000-0000-0000-000000000000" },
  });
  const [reused] = await inspect(carried);
  assert.equal(reused.version, current);
  assert.equal(reused.cases[0].verdict, "passed");
});

test("only fixed explanations for failed assertions can enter the offline website", async () => {
  const source = record();
  source.run.plannedAttempts[0].verdict = "failed";
  const rows = await inspect(source);
  assert.equal(rows[0].cases[0].verdict, "failed");
  assert.deepEqual(rows[0].cases[0].reasons, ["当班人、临时房间或回复格式不符合要求"]);
  assert.ok(!JSON.stringify(rows).includes(privateText));
  for (const model of [privateText, "sk-test-unpublished"]) {
    source.execution.model = model;
    assert.deepEqual(await inspect(source), []);
  }
});

test("interruption, errors and reused attempts are not graded as model failures", async () => {
  const source = record(current, "interrupted");
  source.run.plannedAttempts.push(
    { ...attempt, evalId: "pilot/tag", verdict: "errored", outcome: "errored" },
    { ...attempt, evalId: "pilot/outline", state: "not-dispatched", verdict: "skipped" },
    { ...attempt, evalId: "pilot/tasks", state: "carried" },
  );
  const [result] = await inspect(source);
  assert.equal(result.state, "interrupted");
  assert.deepEqual(result.cases.map((v: { verdict: string }) => v.verdict), ["passed", "error", "skipped", "skipped"]);
});

test("ranking uses only SDK list and run projections with cache-inclusive usage totals", async () => {
  const { run, summary } = record("pilot/2.0.4");
  Object.assign(run.plannedAttempts[0], {
    durationMs: { state: "partial", value: 823 },
    costUSD: { state: "available", value: 0.045 },
    usage: { totals: { inputTotalTokens: { state: "available", value: 99 },
      inputTokens: { state: "available", value: 10 }, outputTokens: { state: "available", value: 3 } } },
  });
  const results = await readResults({ inspect({ kind }: { kind: string }) {
    if (kind === "run.list") return { runs: [summary] };
    assert.equal(kind, "run.get");
    return { run };
  } }, { details: false });
  assert.deepEqual(results[0].cases, [{ id: "handoff", verdict: "passed", durationMs: 823, tokens: 102, costUsd: 0.045 }]);
});

test("scored attempts expose earned points, possible max and gate-zeroed state", async () => {
  const { run, summary } = record("pilot/2.0.4");
  Object.assign(run.plannedAttempts[0], {
    verdict: "scored",
    score: { state: "available", value: 7.5, bounds: { min: 0, max: 10 }, zeroedByGate: false },
  });
  const results = await readResults({ inspect({ kind }: { kind: string }) {
    if (kind === "run.list") return { runs: [summary] };
    assert.equal(kind, "run.get");
    return { run };
  } }, { details: false });
  assert.deepEqual(results[0].cases, [{
    id: "handoff", verdict: "scored", earned: 7.5, possible: 10, zeroedByGate: false,
    durationMs: 823, tokens: null, costUsd: null,
  }]);
});
