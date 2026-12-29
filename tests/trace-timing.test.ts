import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { loadDetail } from "../site/traces.js";
import { summarizeTiming } from "../site/timing.js";
import { buildTiming, leaderboardDuration, lengthMs, type Timing } from "../site/src/components/timing-model.ts";

test("timing reads complete detail and keeps a nested request without leaking its source IDs", async () => {
  const row = { activityId: "private-id", label: "private-label", startOffsetMs: 0, durationMs: 800, outcome: "completed", parentActivityId: null };
  const activities = [
    { ...row, sequence: 1, phase: "eval.run" },
    { ...row, activityId: "second", sequence: 2, parentActivityId: row.activityId, phase: "agent.send", durationMs: 650 },
    { ...row, activityId: "third", sequence: 3, phase: "attempt.after", label: "sandbox.stop", startOffsetMs: 800, durationMs: 250 },
  ];
  let requested: { locator: string; options: { maxTimingActivities?: number } } | undefined;
  const reader = {
    readAttemptDetail(locator: string, options: { maxTimingActivities?: number }) {
      requested = { locator, options };
      return {
        trace: { turns: [], items: [], omittedItemCount: 0 },
        assertions: [],
        timing: { totalActivityCount: activities.length, activities },
      };
    },
  };
  const { spans } = await loadDetail(reader, "handoff", "@test");
  assert.equal(requested?.locator, "@test");
  assert.equal(requested?.options.maxTimingActivities, Number.MAX_SAFE_INTEGER);
  assert.equal(spans[1].parent, 0);
  assert.equal(spans[1].name, "Codex 处理请求");
  assert.equal(spans[2].name, "销毁沙箱");
  assert.ok(!JSON.stringify(spans).includes("private"));
  const { groups, agentMs, elapsedMs } = buildTiming(spans);
  assert.deepEqual(groups.map(lengthMs), [800, 250]);
  assert.equal(agentMs, 650);
  assert.equal(elapsedMs, 1050);
  assert.deepEqual(summarizeTiming(activities), { agentMs: 650, prepareMs: 0 });
});

test("incomplete timing detail is not silently published", async () => {
  const reader = {
    readAttemptDetail: () => ({
      trace: { turns: [], items: [], omittedItemCount: 0 },
      assertions: [],
      timing: { totalActivityCount: 3, activities: [] },
    }),
  };
  await assert.rejects(loadDetail(reader, "handoff", "@test"), /pagination/);
});

test("parallel Codex turns count once, with no duplicate parent time", () => {
  const turn = { kind: "agent", name: "Codex", parent: 0, duration: 300, completed: true } as const;
  const { groups, steps, agentMs } = buildTiming([
    { kind: "eval", name: "执行评测", start: 0, duration: 800, completed: true },
    { ...turn, start: 100 }, { ...turn, start: 200, completed: false },
  ]);
  assert.equal(groups[0].status, "error");
  assert.equal(agentMs, 400);
  assert.deepEqual(steps.filter(s => s.kind === "eval").map(lengthMs), [100, 300]);
  assert.equal(buildTiming([]).agentMs, null);
});

test("leaderboard duration prefers pure agent execution time and falls back safely", () => {
  const spans: Timing[] = [
    { kind: "prepare", name: "准备沙箱", start: 0, duration: 25_000, completed: true },
    { kind: "eval", name: "执行评测", start: 25_000, duration: 70_000, completed: true },
    { kind: "agent", name: "Codex 处理请求", parent: 1, start: 25_500, duration: 68_900, completed: true },
    { kind: "finish", name: "销毁沙箱", start: 95_000, duration: 6_000, completed: true },
  ];
  assert.equal(leaderboardDuration({ duration: 101_000, agentMs: 68_900 }, spans), 68_900);
  assert.equal(leaderboardDuration({ duration: 101_000 }, spans), 68_900);
  assert.equal(leaderboardDuration({ duration: 101_000 }, []), 101_000);
  assert.equal(leaderboardDuration({ duration: null }, spans), 68_900);
  assert.equal(leaderboardDuration({ duration: null }, []), null);
});

test("the reviewed snapshot keeps complete linked phase data for every trace", () => {
  const { records } = JSON.parse(readFileSync("site/published.json", "utf8"));
  assert.ok(records.length);
  for (const { detail, summary } of records) {
    const rows: Timing[] = detail.spans;
    assert.ok(rows.every(item => !item.name.includes("轮")));
    const { groups, elapsedMs, agentMs } = buildTiming(rows);
    assert.ok(rows.every((s,i) => s.parent == null || (s.parent >= 0 && s.parent < i)));
    assert.equal(rows.at(-1)?.name, "销毁沙箱");
    assert.deepEqual(groups.map(g => g.kind), ["prepare", "eval", "finish"]);
    assert.equal(groups.reduce((sum, g) => sum + lengthMs(g), 0), elapsedMs);
    assert.ok(agentMs && agentMs <= lengthMs(groups[1]));
  }
});
