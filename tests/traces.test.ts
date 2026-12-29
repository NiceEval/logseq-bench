import test from "node:test";
import assert from "node:assert/strict";
import { collectTraces, projectTrace } from "../site/traces.js";
import { graphFlags } from "../src/graph.ts";
import { prompts } from "../src/cases.ts";
import { current, modelConfig, releases } from "../src/runtime.ts";

const privateText = "PRIVATE-command-or-diagnostic";
const conversation = {
  turns: [{ turnId: "first" }, { turnId: "second" }],
  items: [
    { kind: "message", role: "user", text: prompts.tasks + privateText },
    { kind: "tool-call", sequence: 2, toolOccurrenceId: "a", input: JSON.stringify({
      command: "logseq --root-dir /tmp/example --graph bench list task " + privateText,
    }) },
    { kind: "tool-call", sequence: 3, toolOccurrenceId: "b", input: JSON.stringify({
      command: "logseq.cli.upsertBlockProperty logseq.cli.getPageBlocksTree " + privateText,
    }) },
    { kind: "tool-result", sequence: 4, toolOccurrenceId: "b", outcome: "completed", output: privateText },
    { kind: "tool-result", sequence: 5, toolOccurrenceId: "a", outcome: "failed", output: privateText },
    { kind: "tool-call", sequence: 6, turnId: "second", input: privateText, inputTruncated: true },
  ],
  itemsTruncated: true,
};

test("pair interleaved results by occurrence and publish only known labels and counts", () => {
  const detail = projectTrace("tasks", conversation, [
    { check: { label: privateText }, entry: { decision: { gate: "failed" } } },
    { check: { label: "归档同名任务未动" }, entry: { decision: { gate: "satisfied" } } },
  ], [
    { phase: "agent.send", label: privateText, startOffsetMs: 10, durationMs: 60, outcome: "completed" },
    { phase: privateText, startOffsetMs: 1, durationMs: 20 },
  ]);
  assert.equal(detail.prompt, prompts.tasks);
  assert.equal(detail.truncated, true);
  assert.deepEqual(detail.calls.map((call: { state: string }) => call.state), ["failed", "completed", "unknown"]);
  assert.equal(detail.calls[0].resultSequence, 5);
  assert.deepEqual(detail.calls[0].actions, ["列出任务"]);
  assert.deepEqual(detail.calls[1].actions, ["更新块属性", "读取页面大纲"]);
  assert.equal(detail.calls[2].turn, 2);
  assert.equal(detail.calls[2].truncated, true);
  assert.equal(detail.checks[0].name, "检查项 1");
  assert.equal(detail.checks[1].state, "passed");
  assert.equal(detail.spans.length, 1);
  assert.ok(!JSON.stringify(detail).includes(privateText));
  assert.equal(projectTrace("handoff", conversation, [], []).prompt, null);
});

test("use latest SDK plans only, including published active cells, without reused or stale records", async () => {
  const runId = "14563d66-9f6b-4ed0-9381-74b324888772";
  const run = {
    runId, ...modelConfig, state: "active", experimentId: "pilot/" + current, adapter: { name: "codex" },
    flags: { ...graphFlags, ...releases[current], release: current, target: current, skill: false },
  };
  const cell = {
    evalId: "pilot/tasks", action: "executed", originRunId: runId, locator: "@A12", attemptOrdinal: 0,
    verdict: "passed", outcome: "completed", inputTokens: 8, outputTokens: 5,
  };
  let reads = 0;
  const records = await collectTraces({
    listRuns(...args: unknown[]) {
      assert.deepEqual(args, []);
      return [run, { ...run, flags: { ...run.flags, fixtureDigest: "stale" } },
        { ...run, flags: { ...run.flags, skill: true } }, { ...run, experimentId: current }];
    },
    readRunSnapshot() {
      reads++;
      return { cells: [cell, { ...cell, action: "carried" }, { ...cell, originRunId: "old" },
        { ...cell, action: "pending", locator: null }, { ...cell, evalId: "controls/tasks" }] };
    },
    query: {
      inspect({ kind }: { kind: string }) {
        if (kind === "attempt.trace") return { trace: { conversation } };
        if (kind === "attempt.assertions") return { assertions: [] };
        assert.equal(kind, "attempt.timing");
        return { timing: { activities: [] } };
      },
    },
  });
  assert.equal(reads, 1);
  assert.equal(records.length, 1);
  assert.equal(records[0].summary.verdict, "passed");
  assert.equal(records[0].summary.tokens, 13);
  assert.equal(records[0].detail.calls[0].state, "failed");
});
