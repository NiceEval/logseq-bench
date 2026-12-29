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
  const target = experimentId === "lui" ? "lui" : experimentId.endsWith("2.0.3") ? "2.0.3" : current;
  const flags = {
    ...graphFlags, ...(target === "lui" ? lui : { ...releases[target], release: target }),
    target, skill: experimentId === "ab/with-skill",
  };
  const execution = { ...modelConfig, model: String(modelConfig.model), adapter: { name: "codex" }, flags };
  const summary = { runId, experimentId, state };
  const value = { ...summary, context: { execution }, completedAt: 1798505894723 };
  const run = { value, plannedAttempts: [{ ...attempt, evalId: "pilot/handoff" }] };
  return { run, summary, execution };
}

function inspect({ run, summary }: ReturnType<typeof record>) {
  return readResults((request: string, ...args: string[]) => {
    if (request === "runs") return { runs: [summary] };
    if (request === "run:" + runId) return { run, diagnostics: [privateText] };
    assert.equal(request, "@A12");
    if (args[0] === "execution") return { trace: { conversation: { items: [
      { kind:"message", text:privateText },
      { kind:"tool-call", command:{ argv:{ preview:"logseq query " + privateText } } },
      { kind:"tool-result", output:privateText },
      { kind:"tool-call", command:{ kind:"command", state:"opaque", reason:"unsupported-protocol" },
        input:JSON.stringify({ command:"/bin/bash -lc 'curl logseq.cli.addBlockTag " + privateText + "'" }) },
    ] } } };
    if (args[0] === "timing") return { timing: { activities: [
      { phase:"agent.send", label:privateText, outcome:"completed", startOffsetMs:200, durationMs:3500 },
      { phase:"sandbox.prepare", outcome:"completed", startOffsetMs:50, durationMs:1200 },
      { phase:"eval.run", outcome:"completed", startOffsetMs:100, durationMs:4400 },
      { phase:privateText, outcome:"completed", startOffsetMs:0, durationMs:5 },
    ] } };
    assert.deepEqual(args, ["assertions"]);
    return { assertions: [
      { display: { label: "Saturday morning contact and temporary room" }, entry: { decision: { gate: "failed" } } },
      { display: { label: "Agent completed the turn" }, entry: { decision: { gate: "satisfied" } } },
      { display: { label: privateText }, entry: { decision: { gate: "failed" } } },
    ] };
  });
}

test("page through public inspections without opening controls or active runs", () => {
  const calls: string[][] = [];
  const rows = readResults((...args: string[]) => {
    calls.push(args);
    if (calls.length === 1) return { continuation: "next", runs: [
      record("box").summary, record("box-lui").summary, record("reference").summary, record("reference-203").summary,
    ] };
    return { runs: [record("lui", "active").summary] };
  });
  assert.deepEqual(rows, []);
  assert.deepEqual(calls, [["runs", "--include-history"], ["runs", "--include-history", "--continuation", "next"]]);
  assert.throws(() => readResults(() => ({ runs: [], continuation: "same" })), /continuation/);
});

test("only current artifact, graph, model adapter, interface and Skill combination can be published", () => {
  for (const experiment of ["lui", "2.0.3", current, "versions/" + current]) {
    const source = record(experiment);
    const [result] = inspect(source);
    assert.equal(result.experiment, experiment.replace("versions/", ""));
    assert.equal(result.version, result.experiment);
    assert.equal("skill" in result, false);
    assert.equal(result.cases[0].durationMs, 823);
    assert.equal(result.cases[0].verdict, "passed");
    assert.deepEqual(result.cases[0].actions, ["查询图谱", "关联标签"]);
    assert.deepEqual(result.cases[0].steps, [
      "+0.1 秒　准备沙箱 · 1.2 秒", "+0.1 秒　执行评测 · 4.4 秒", "+0.2 秒　Codex 处理请求 · 3.5 秒",
    ]);
    source.execution.flags.skill = !source.execution.flags.skill;
    assert.deepEqual(inspect(source), []);
  }
  for (const removed of ["ab/baseline", "ab/with-skill"]) assert.deepEqual(inspect(record(removed)), []);
  const stale = record("lui");
  Object.assign(stale.execution.flags, { commit: "old" });
  assert.deepEqual(inspect(stale), []);
  for (const mismatch of [{ fixtureDigest: "old" }, { revision: "other" }, { target: "lui" },
    { release: "2.0.3" }, { worker: "wrong" }]) {
    const source = record();
    Object.assign(source.execution.flags, mismatch);
    assert.deepEqual(inspect(source), []);
  }
  const source = record();
  source.run.plannedAttempts[0].evalId = "native/tag";
  assert.deepEqual(inspect(source), []);
  source.run.plannedAttempts[0].evalId = "pilot/tag";
  source.execution.adapter.name = "scripted";
  assert.deepEqual(inspect(source), []);
  const reused = record();
  Object.assign(reused.run.plannedAttempts[0], { relation: "reference" });
  assert.deepEqual(inspect(reused), []);
});

test("only fixed explanations for failed assertions can enter the offline website", () => {
  const source = record();
  source.run.plannedAttempts[0].verdict = "failed";
  const rows = inspect(source);
  assert.equal(rows[0].cases[0].verdict, "failed");
  assert.deepEqual(rows[0].cases[0].reasons, ["当班人、临时房间或回复格式不符合要求"]);
  assert.ok(!JSON.stringify(rows).includes(privateText));
  for (const model of [privateText, "sk-test-unpublished"]) {
    source.execution.model = model;
    assert.deepEqual(inspect(source), []);
  }
});

test("interruption, errors and reused attempts are not graded as model failures", () => {
  const source = record(current, "interrupted");
  source.run.plannedAttempts.push(
    { ...attempt, evalId: "pilot/tag", verdict: "errored", outcome: "errored" },
    { ...attempt, evalId: "pilot/outline", state: "not-dispatched", verdict: "skipped" },
    { ...attempt, evalId: "pilot/tasks", state: "carried" },
  );
  const [result] = inspect(source);
  assert.equal(result.state, "interrupted");
  assert.deepEqual(result.cases.map((v: { verdict: string }) => v.verdict), ["passed", "error", "skipped", "skipped"]);
});
