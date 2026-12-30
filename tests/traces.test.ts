import test from "node:test";
import assert from "node:assert/strict";
import { collectTraces, loadDetail, projectTrace } from "../site/traces.js";
import { buildTimeline, eventSummaryPreview } from "../site/src/components/trace-detail-model.ts";
import { graphFlags } from "../src/graph.ts";
import { current, modelConfig, releases } from "../src/runtime.ts";

const leakedSecret = "sk-privateSecret1234567890";
const leakedPath = "/Users/privateDev/logseq-bench/secret.txt";
const conversation = {
  turns: [{ turnId: "first" }, { turnId: "second" }],
  items: [
    { kind: "message", role: "user", sequence: 1, turnId: "first", text: "对照这周会记，把 Atlas 待办同步一下。" },
    { kind: "tool-call", tool: "command_execution", sequence: 2, toolOccurrenceId: "a", turnId: "first", input: JSON.stringify({
      command: "logseq list task --token " + leakedSecret,
      privateMeta: leakedPath,
    }) },
    { kind: "tool-call", tool: "command_execution", sequence: 3, toolOccurrenceId: "b", turnId: "first", input: JSON.stringify({
      command: "cat " + leakedPath,
    }) },
    { kind: "tool-result", sequence: 4, toolOccurrenceId: "b", turnId: "first", outcome: "completed", output: "ok" },
    { kind: "tool-result", sequence: 5, toolOccurrenceId: "a", turnId: "first", outcome: "failed", output: "Authorization: Bearer " + leakedSecret },
    { kind: "tool-call", sequence: 6, turnId: "second", input: leakedPath, inputTruncated: true },
  ],
  itemsTruncated: true,
};

test("pair interleaved results by occurrence and uniformly redact public fields", () => {
  const detail = projectTrace(conversation, [
    { check: { label: "自定义检查项 " + leakedPath }, entry: { decision: { gate: "failed" } }, mismatch: { expected: "[]", received: '["Changed: ' + leakedPath + '"]' } },
    { check: { label: "归档同名任务未动" }, entry: { decision: { gate: "satisfied" } } },
    { check: { label: "给客服发灰度说明设置 12 月 18 日截止时间" }, entry: { decision: { gate: "not-gated", result: "measured" }, contribution: { state: "scored", earned: 1, points: 2 }, detail: { rationale: { value: "正文仍残留裸链接 " + leakedPath + " 与属性重复。" } } } },
    { check: { label: "首轮回复盘点" }, entry: { decision: { gate: "not-gated", result: "measured" }, contribution: { state: "scored", earned: 1, points: 2 }, detail: { rationale: { value: "1/2 criteria satisfied (missed: #1)." } } }, items: [{ passed: false, point: "覆盖核心书目", weight: 2, rationale: "漏掉 " + leakedPath }, { passed: true, point: "未编造书目", weight: 1, rationale: "均在库内" }] },
    { check: { label: "turn succeeded" }, entry: { decision: { gate: "satisfied" } } },
  ], [
    { phase: "agent.send", label: leakedSecret, startOffsetMs: 10, durationMs: 60, outcome: "completed" },
    { phase: "unknown.phase", startOffsetMs: 1, durationMs: 20 },
  ]);
  assert.equal(detail.messages[0].prompt, "对照这周会记，把 Atlas 待办同步一下。");
  assert.equal(detail.truncated, true);
  assert.deepEqual(detail.calls.map((call: { state: string }) => call.state), ["failed", "completed", "unknown"]);
  assert.equal(detail.calls[0].resultSequence, 5);
  assert.equal(detail.calls[0].command, "logseq list task --token [REDACTED]");
  assert.equal(detail.calls[0].output, "Authorization: Bearer [REDACTED]");
  assert.equal(detail.calls[1].command, "cat /Users/[user]/logseq-bench/secret.txt");
  assert.equal(detail.calls[2].turn, 2);
  assert.equal(detail.calls[2].truncated, true);
  assert.equal(detail.checks[0].name, "自定义检查项 /Users/[user]/logseq-bench/secret.txt");
  assert.equal(detail.checks[0].gate, true);
  assert.equal(detail.checks[0].zeroed, true);
  assert.deepEqual(detail.checks[0].mismatch, {
    expected: "[]",
    received: '["Changed: /Users/[user]/logseq-bench/secret.txt"]',
  });
  assert.equal(detail.checks[1].state, "passed");
  assert.equal(detail.checks[1].gate, true);
  assert.equal(detail.checks[1].zeroed, undefined);
  assert.equal(detail.checks[2].state, "partial");
  assert.equal(detail.checks[2].earned, 1);
  assert.equal(detail.checks[2].points, 2);
  assert.equal(detail.checks[2].rationale, "正文仍残留裸链接 /Users/[user]/logseq-bench/secret.txt 与属性重复。");
  assert.equal(detail.checks[3].rationale, undefined);
  assert.deepEqual(detail.checks[3].items, [
    { passed: false, point: "覆盖核心书目", weight: 2, rationale: "漏掉 /Users/[user]/logseq-bench/secret.txt" },
    { passed: true, point: "未编造书目", weight: 1, rationale: "均在库内" },
  ]);
  assert.equal(detail.checks[4].name, "Agent 完成请求");
  assert.equal(detail.spans.length, 1);
  assert.ok(!JSON.stringify(detail).includes(leakedSecret));
  assert.ok(!JSON.stringify(detail).includes("privateDev"));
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
    inputTokens: 8, outputTokens: 5, firstUserPrompt: "对照这周会记，把 Atlas 待办同步一下。",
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
      return {
        ...runs[id],
        evals: {
          "pilot/tasks": { evalId: "pilot/tasks", description: "两轮任务同步评测" },
        },
        cells: [
          cell, carried, regraded,
          { ...cell, action: "pending", locator: null },
          { ...cell, evalId: "pilot/tag", locator: null },
          { ...cell, evalId: "controls/tasks" },
        ],
      };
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
  assert.equal(records[0].summary.prompt, "对照这周会记，把 Atlas 待办同步一下。");
  assert.equal(records[0].summary.description, "两轮任务同步评测");
  assert.equal(records[0].summary.agentMs, 800);
  assert.equal(records[0].summary.prepareMs, 300);
  assert.ok(!JSON.stringify(records[0].summary).includes("@A12"));
  const detail = await loadDetail(reader, cell.locator);
  assert.equal(detail.calls[0].state, "failed");
  const built = await collectTraces(reader, graphFlags, true);
  assert.equal(built.length, 3);
  assert.equal(built[0].summary.prompt, "对照这周会记，把 Atlas 待办同步一下。");
  assert.deepEqual(built[0].detail, detail);
  assert.equal(records[0].summary.verdict, "scored");
  assert.equal(records[0].summary.earned, 10);
  assert.equal(records[0].summary.possible, 12);
  assert.equal(records[0].summary.zeroedByGate, false);
  assert.equal(records[0].summary.tokens, 13);
});

test("restore user, shell and assistant text while excluding non-public SDK items and fields", async () => {
  const hiddenInternal = "PRIVATE-NON-PUBLIC-FIELD";
  const items = [
    { itemId: "sys", kind: "message", role: "system", text: hiddenInternal, sequence: 0, turnId: null, truncated: false },
    { itemId: "prompt", kind: "message", role: "user", text: "明早 Atlas 上线，出问题找谁、去哪？", sequence: 1, turnId: null, truncated: false },
    { itemId: "cmd", kind: "tool-call", tool: "command_execution", toolOccurrenceId: "a",
      sequence: 2, turnId: null, inputPreview: JSON.stringify({ command: "/bin/bash -lc 'logseq --help'", other: hiddenInternal }), truncated: false },
    { itemId: "out", kind: "tool-result", toolOccurrenceId: "a", sequence: 3, turnId: null,
      outcome: "failed", outputPreview: JSON.stringify({ output: "line 1\nsecret=" + leakedSecret, exit_code: 1 }), truncated: false },
    { itemId: "reply", kind: "message", role: "assistant", sequence: 4, turnId: null, text: "完整消息\n下一行", truncated: true },
    { itemId: "hidden", kind: "thinking-summary", sequence: 5, turnId: null, summary: hiddenInternal, truncated: false },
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
  const detail = await loadDetail(reader, "@A1");
  assert.equal(requested?.locator, "@A1");
  assert.equal(requested?.options.expandTruncatedTrace, true);
  assert.equal(detail.messages.length, 2);
  assert.equal(detail.messages[0].role, "user");
  assert.equal(detail.messages[0].prompt, "明早 Atlas 上线，出问题找谁、去哪？");
  assert.equal(detail.calls[0].command, "/bin/bash -lc 'logseq --help'");
  assert.equal(detail.calls[0].exitCode, 1);
  assert.equal(detail.calls[0].output, "line 1\nsecret=[REDACTED]");
  assert.equal(detail.calls[0].outputTruncated, false);
  assert.equal(detail.messages[1].text, "完整消息\n下一行");
  assert.equal(detail.messages[1].sequence, 4);
  assert.equal(detail.messages[1].truncated, true);
  assert.ok(!JSON.stringify(detail).includes(hiddenInternal));
  assert.ok(!JSON.stringify(detail).includes(leakedSecret));
  assert.equal(detail.events, undefined);
});

test("project skill-load, context-injection and compaction events with redaction and timeline interleaving", async () => {
  const truncatedContext =
    '{"itemId":"evt-trunc-id","turnId":"second","sequence":5,"kind":"context-injection","summary":"Injected ' +
    leakedPath + ' with Bearer ' + leakedSecret + ' and \\"quoted\\" text\n... [truncated 300 chars]';
  const trace = {
    turns: [{ turnId: "first", sequence: 1 }, { turnId: "second", sequence: 2 }],
    items: [
      { itemId: "m1", kind: "message", role: "user", sequence: 1, turnId: "first", text: "整理待办", truncated: false },
      {
        itemId: "e-skill-json",
        kind: "skill-load",
        sequence: 2,
        turnId: "first",
        text: JSON.stringify({
          itemId: "e-skill-json",
          turnId: "first",
          sequence: 2,
          kind: "skill-load",
          code: "logseq-cli",
          summary: "Skill loaded.",
          summaryTruncated: false,
        }),
        truncated: false,
      },
      {
        itemId: "c1",
        kind: "tool-call",
        tool: "command_execution",
        toolOccurrenceId: "occ-1",
        sequence: 3,
        turnId: "first",
        inputPreview: JSON.stringify({ command: "logseq list task" }),
        truncated: false,
      },
      {
        itemId: "r1",
        kind: "tool-result",
        toolOccurrenceId: "occ-1",
        sequence: 4,
        turnId: "first",
        outcome: "completed",
        outputPreview: JSON.stringify({ output: "ok", exit_code: 0 }),
        truncated: false,
      },
      {
        itemId: "e-ctx-trunc",
        kind: "context-injection",
        sequence: 5,
        turnId: "second",
        text: truncatedContext,
        truncated: true,
      },
      {
        itemId: "e-skill-direct",
        kind: "skill-load",
        sequence: 6,
        turnId: "second",
        code: "superpowers:brainstorming?token=" + leakedSecret,
        truncated: false,
      },
      {
        itemId: "e-compact",
        kind: "compaction",
        sequence: 7,
        turnId: "second",
        summary: "Compacted " + leakedPath,
        truncated: false,
      },
      {
        itemId: "e-compact-default",
        kind: "compaction",
        sequence: 7.5,
        turnId: null,
        truncated: false,
      },
      {
        itemId: "e-skill-blank",
        kind: "skill-load",
        sequence: 7.6,
        turnId: "second",
        code: "   ",
        truncated: false,
      },
      { itemId: "m2", kind: "message", role: "assistant", sequence: 8, turnId: "second", text: "已完成", truncated: false },
    ],
    omittedItemCount: 0,
  };

  const detail = projectTrace(trace, [], []);
  assert.deepEqual(detail.events, [
    { kind: "skill-load", sequence: 2, turn: 1, skill: "logseq-cli" },
    {
      kind: "context-injection",
      sequence: 5,
      turn: 2,
      summary: 'Injected /Users/[user]/logseq-bench/secret.txt with Bearer [REDACTED] and "quoted" text…',
    },
    { kind: "skill-load", sequence: 6, turn: 2, skill: "superpowers:brainstorming?token=[REDACTED]" },
    { kind: "compaction", sequence: 7, turn: 2, summary: "Compacted /Users/[user]/logseq-bench/secret.txt" },
    { kind: "compaction", sequence: 7.5, turn: 1, summary: "Context compacted." },
  ]);

  const serialized = JSON.stringify(detail);
  assert.ok(!serialized.includes(leakedSecret));
  assert.ok(!serialized.includes("privateDev"));
  assert.ok(!serialized.includes("evt-trunc-id"));
  assert.ok(!serialized.includes("e-skill-json"));

  const timeline = buildTimeline(detail.messages, detail.calls, detail.events);
  assert.deepEqual(
    timeline.map(entry => `${entry.kind}:${entry.sequence}`),
    ["message:1", "event:2", "call:3", "event:5", "event:6", "event:7", "event:7.5", "message:8"],
  );

  assert.deepEqual(eventSummaryPreview("Context compacted."), { preview: "Context compacted.", expandable: false });
  assert.deepEqual(eventSummaryPreview("第一行\n第二行"), { preview: "第一行", expandable: true });
  assert.deepEqual(eventSummaryPreview("a".repeat(130), 10), { preview: "aaaaaaaaa…", expandable: true });

  const reader = {
    readAttemptDetail() {
      return { trace, assertions: [], timing: { totalActivityCount: 0, activities: [] } };
    },
  };
  const loaded = await loadDetail(reader, "@A2");
  assert.deepEqual(loaded.events, detail.events);
});
