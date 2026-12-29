import test from "node:test";
import assert from "node:assert/strict";
import { collectTraces, loadDetail, projectTrace } from "../site/traces.js";
import { graphFlags } from "../src/graph.ts";
import { allPrompts as prompts } from "../src/all-cases.ts";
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
    { check: { label: "给客服发灰度说明设置 12 月 18 日截止时间" }, entry: { decision: { gate: "not-gated", result: "measured" }, contribution: { state: "scored", earned: 1, points: 2 } } },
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
  assert.equal(detail.checks[0].gate, true);
  assert.equal(detail.checks[0].zeroed, true);
  assert.equal(detail.checks[1].state, "passed");
  assert.equal(detail.checks[1].gate, true);
  assert.equal(detail.checks[1].zeroed, undefined);
  assert.equal(detail.checks[2].state, "partial");
  assert.equal(detail.checks[2].gate, undefined);
  assert.equal(detail.checks[2].earned, 1);
  assert.equal(detail.checks[2].points, 2);
  assert.equal(detail.spans.length, 1);
  assert.ok(!JSON.stringify(detail).includes(privateText));
  assert.equal(projectTrace("handoff", conversation, [], []).prompt, null);
});

test("use latest SDK plans only, including executed, carried and regraded cells", async () => {
  const runId = "14563d66-9f6b-4ed0-9381-74b324888772";
  const prevRunId = "00000000-0000-0000-0000-000000000001";
  const run = {
    runId, ...modelConfig, state: "active", experimentId: "pilot/" + current, adapter: { name: "codex" },
    flags: { ...graphFlags, ...releases[current], release: current, target: current, skill: true },
  };
  const cell = {
    evalId: "pilot/tasks", action: "executed", originRunId: runId, locator: "@A12", attemptOrdinal: 0,
    verdict: "scored", outcome: "completed", scoreEarned: 10, rawScoreEarned: 10, scoreMax: 12, zeroedByGate: false,
    inputTokens: 8, outputTokens: 5,
    timingBreakdown: { executionMs: 1200, agentMs: 800, prepareMs: 300, assertionMs: 100, teardownMs: 50 },
  };
  const carried = { ...cell, evalId: "pilot/handoff", action: "carried", originRunId: prevRunId, locator: "@A13" };
  const regraded = { ...cell, evalId: "pilot/outline", action: "regraded", originRunId: prevRunId, locator: "@A14" };
  const runs = [run, { ...run, flags: { ...run.flags, fixtureDigest: "stale" } },
    { ...run, flags: { ...run.flags, skill: false } }, { ...run, experimentId: current }];
  const operations: string[] = [];
  const query = {
    inspect(op: { kind: string }) {
      operations.push(op.kind);
      assert.deepEqual(op, { kind: "run.list" });
      return { runs: runs.map((r, i) => ({ runId: i, experimentId: r.experimentId, coverage: { published: 1 } })) };
    },
  };
  const reader = {
    query,
    readRunSnapshot(id: number) {
      assert.ok(id < 3, "do not open legacy runs");
      return { ...runs[id], cells: [
        cell, carried, regraded,
        { ...cell, action: "pending", locator: null },
        { ...cell, evalId: "pilot/tag", locator: null },
        { ...cell, evalId: "controls/tasks" },
      ] };
    },
    readAttemptDetail(_locator: string, options: { expandTruncatedTrace?: boolean }) {
      assert.equal(options.expandTruncatedTrace, true);
      return {
        trace: conversation,
        assertions: [],
        timing: { totalActivityCount: 0, activities: [] },
      };
    },
  };
  const records = await collectTraces(reader);
  assert.deepEqual(operations, ["run.list"]);
  assert.equal(records.length, 3);
  assert.deepEqual(records.map(r => r.summary.task), ["tasks", "handoff", "outline"]);
  assert.equal(records[0].detail, null);
  assert.equal(records[0].summary.agentMs, 800);
  assert.equal(records[0].summary.prepareMs, 300);
  assert.ok(!JSON.stringify(records[0].summary).includes("@A12"));
  const detail = await loadDetail(reader, "tasks", cell.locator);
  assert.equal(detail.calls[0].state, "failed");
  const built = await collectTraces(reader, graphFlags, true);
  assert.equal(built.length, 3);
  assert.deepEqual(built[0].detail, detail);
  assert.equal(records[0].summary.verdict, "scored");
  assert.equal(records[0].summary.earned, 10);
  assert.equal(records[0].summary.possible, 12);
  assert.equal(records[0].summary.zeroedByGate, false);
  assert.equal(records[0].summary.tokens, 13);
});

test("restore shell and assistant text without exposing other SDK fields or losing turn order", async () => {
  const items = [
    { itemId: "prompt", kind: "message", role: "user", text: prompts.handoff + privateText, sequence: 1, turnId: null, truncated: false },
    { itemId: "cmd", kind: "tool-call", tool: "command_execution", toolOccurrenceId: "a",
      sequence: 2, turnId: null, inputPreview: JSON.stringify({ command: "/bin/bash -lc 'logseq --help'", other: privateText }), truncated: false },
    { itemId: "out", kind: "tool-result", toolOccurrenceId: "a", sequence: 3, turnId: null,
      outcome: "failed", outputPreview: JSON.stringify({ output: "line 1\nsecret=" + privateText, exit_code: 1 }), truncated: false },
    { itemId: "reply", kind: "message", role: "assistant", sequence: 4, turnId: null, text: "完整消息\n下一行", truncated: true },
    { itemId: "hidden", kind: "thinking-summary", sequence: 5, turnId: null, summary: privateText, truncated: false },
  ];
  let requested: { locator: string; options: { expandTruncatedTrace?: boolean } } | undefined;
  const reader = {
    readAttemptDetail(locator: string, options: { expandTruncatedTrace?: boolean }) {
      requested = { locator, options };
      return {
        trace: { turns: [], items, omittedItemCount: 0 },
        assertions: [],
        timing: { totalActivityCount: 0, activities: [] },
      };
    },
  };
  const detail = await loadDetail(reader, "handoff", "@A1");
  assert.equal(requested?.locator, "@A1");
  assert.equal(requested?.options.expandTruncatedTrace, true);
  assert.equal(detail.calls[0].command, "/bin/bash -lc 'logseq --help'");
  assert.equal(detail.calls[0].exitCode, 1);
  assert.equal(detail.calls[0].output, "line 1\nsecret=[REDACTED]");
  assert.equal(detail.calls[0].outputTruncated, false);
  assert.equal(detail.messages[1].text, "完整消息\n下一行");
  assert.equal(detail.messages[1].sequence, 4);
  assert.equal(detail.messages[1].truncated, true);
  assert.ok(!JSON.stringify(detail).includes(privateText));
});
