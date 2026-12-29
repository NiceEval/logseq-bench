import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { cellScore, filterCounts, formatScore, matchesFilter, modeEarned, modeTotal, scoreBar, totals } from "../site/score-view.js";
import { comparisons, scoreboard } from "../site/scores.js";
import { projectTrace, publicSummary } from "../site/traces.js";
import { buildTiming, timingSplit, type Timing } from "../site/src/components/timing-model.ts";
import { checkBadge, checkScore, lostPoints, summarizeChecks, userLabel, type Check, type Message } from "../site/src/components/trace-detail-model.ts";
import { allCases as cases, allFollowUps as followUps, allPrompts as prompts } from "../src/all-cases.ts";
import { modelConfig } from "../src/runtime.ts";

const legacy = [
  { task: "handoff", verdict: "passed" }, { task: "tasks", verdict: "failed" }, { task: "outline", verdict: "error" },
];
const scored = [
  { task: "handoff", verdict: "scored", earned: 12, rawEarned: 12, possible: 12, zeroedByGate: false },
  { task: "tasks", verdict: "scored", earned: 7.5, rawEarned: 7.5, possible: 12, zeroedByGate: false },
  { task: "outline", verdict: "scored", earned: 0, rawEarned: 11, possible: 12, zeroedByGate: true },
  { task: "tag", verdict: "scored", earned: 0, rawEarned: 0, possible: 8, zeroedByGate: false },
];

test("scores keep one decimal and drop trailing zeros", () => {
  assert.equal(formatScore(7.5), "7.5");
  assert.equal(formatScore(12), "12");
  assert.equal(formatScore(2.04), "2");
  assert.equal(formatScore(-0.01), "0");
  assert.equal(formatScore(null), "-");
});

test("legacy pass/fail cells map to full or empty bars and never offer the red-line filter", () => {
  assert.deepEqual(legacy.map(cellScore).map(s => s && [s.tone, s.ratio]), [["passed", 1], ["failed", 0], null]);
  assert.deepEqual(filterCounts(legacy).map(c => [c.filter, c.count]), [["all", 3], ["deducted", 2], ["perfect", 1]]);
  assert.deepEqual(totals(legacy), { scored: false, passed: 1, failed: 1 });
  assert.equal(matchesFilter(legacy[2], "deducted"), true);
  assert.equal(matchesFilter(legacy[2], "perfect"), false);
});

test("scored cells distinguish partial loss from red-line zeroing", () => {
  const [full, partial, zeroed, empty] = scored.map(cellScore);
  assert.equal(full!.tone, "passed");
  assert.equal(partial!.tone, "partial");
  assert.equal(partial!.ratio, 0.625);
  assert.equal(zeroed!.tone, "failed");
  assert.equal(zeroed!.raw, 11);
  assert.equal(zeroed!.rawRatio, 11 / 12);
  assert.equal(empty!.tone, "failed");
  assert.equal(cellScore({ verdict: "scored", earned: 1, possible: 0 }), null);
  assert.deepEqual(filterCounts(scored).map(c => [c.filter, c.count]),
    [["all", 4], ["deducted", 3], ["perfect", 1], ["zeroed", 1]]);
  assert.deepEqual(scored.filter(r => matchesFilter(r, "zeroed")).map(r => r.task), ["outline"]);
  assert.throws(() => matchesFilter(scored[0], "other"), /Unknown trace filter/);
  const sum = totals(scored);
  assert.equal(sum.scored, true);
  assert.equal(sum.earned, 19.5);
  assert.equal(sum.raw, 30.5);
  assert.equal(sum.possible, 44);
  assert.equal(sum.zeroed, 1);
  assert.equal(sum.deducted, 3);
});

test("score bars hatch only the points removed by a red line", () => {
  assert.equal(scoreBar(0.5), '<span class="score-bar passed" aria-hidden="true"><i style="width:50%"></i></span>');
  assert.match(scoreBar(0, 11 / 12, "failed"), /<b style="left:0%;width:91\.7%"><\/b>/);
  assert.doesNotMatch(scoreBar(1.4, 1.4), /<b /);
});

test("leaderboard modes switch between final and raw totals with gate-zeroed counts", () => {
  const pairs = cases.map((_, i) => i === 0 ? [0, 10, 9] : [6, 12, 6]);
  const run = {
    id: "1", date: new Date(0).toISOString(), version: "2.0.4", experiment: "2.0.4", skill: true,
    model: modelConfig.model, reasoning: modelConfig.reasoningEffort,
    cases: pairs.map(([earned, possible, rawEarned], i) => ({
      id: cases[i], verdict: "scored", earned, rawEarned, possible, zeroedByGate: i === 0,
      durationMs: 1000, agentMs: 600, prepareMs: 300,
    })),
  };
  const [group] = scoreboard([run]);
  const row = group.rows.find((r: { version: string }) => r.version === "2.0.4")!;
  const scores = row.history[row.selected].scores;
  const possible = 10 + 12 * (cases.length - 1);
  assert.equal(scores.total, (6 * (cases.length - 1) * 100) / possible);
  assert.equal(scores.rawTotal, ((9 + 6 * (cases.length - 1)) * 100) / possible);
  assert.equal(scores.deducted, cases.length);
  assert.equal(modeTotal(scores, "final"), scores.total);
  assert.equal(modeTotal(scores, "raw"), scores.rawTotal);
  assert.equal(modeEarned(scores, "raw"), 9 + 6 * (cases.length - 1));
  assert.equal(scores.totalAgentMs, 600 * cases.length);
  assert.equal(scores.totalPrepareMs, 300 * cases.length);
  // 缺一题阶段明细时不汇总拆分耗时
  run.cases[1] = { ...run.cases[1], agentMs: undefined } as unknown as typeof run.cases[number];
  const [partial] = scoreboard([{ ...run, id: "2" }]);
  const partialScores = partial.rows.find((r: { version: string }) => r.version === "2.0.4")!.history[0].scores;
  assert.equal(partialScores.totalAgentMs, null);
  assert.equal(partialScores.totalDurationMs, 1000 * cases.length);
});

test("legacy leaderboard rows ignore the raw mode and keep pass rates", () => {
  const { groups } = comparisons(cases.map(task => ({
    run: "legacy", model: modelConfig.model, version: "2.0.4", task, reasoning: modelConfig.reasoningEffort,
    state: "completed", verdict: task === cases[0] ? "failed" : "passed", duration: 500, date: "2026-12-29T00:00:00Z",
  })));
  const row = groups[0].rows.find((r: { version: string }) => r.version === "2.0.4")!;
  const scores = row.history[row.selected].scores;
  assert.equal(scores.scored, false);
  assert.equal(modeTotal(scores, "raw"), modeTotal(scores, "final"));
  assert.equal(modeEarned(scores, "raw"), null);
  assert.equal(scores.totalAgentMs, null);
  assert.equal(scores.totalDurationMs, 500 * cases.length);
});

test("the published legacy snapshot exposes prep and agent durations for every trace", () => {
  const { records } = JSON.parse(readFileSync("site/published.json", "utf8"));
  for (const record of records) {
    const summary = publicSummary(record);
    const { groups } = buildTiming(record.detail.spans);
    assert.equal(summary.prepareMs, groups[0].endMs - groups[0].startMs);
    assert.ok(summary.agentMs > 0 && summary.agentMs < summary.duration);
    assert.equal(summary.verdict, record.summary.verdict);
  }
  const bare = { summary: { key: "dev", verdict: "passed" }, detail: null };
  assert.equal(publicSummary(bare), bare.summary);
  assert.equal(timingSplit([]), null);
  assert.equal(timingSplit(undefined), null);
  const prepOnly: Timing[] = [{ kind: "prepare", name: "创建沙箱", start: 0, duration: 50, completed: true }];
  assert.deepEqual(timingSplit(prepOnly), { totalMs: 50, agentMs: null, prepareMs: 50 });
  assert.equal(publicSummary({ summary: bare.summary, detail: { spans: prepOnly } }), bare.summary);
});

test("multi-turn prompts are labelled by turn and single-turn prompts stay plain", () => {
  const detail = projectTrace("read-later", { turns: [{ turnId: "a" }, { turnId: "b" }], items: [
    { kind: "message", role: "user", sequence: 1, turnId: "a", text: prompts["read-later"] },
    { kind: "message", role: "user", sequence: 2, turnId: "b", text: followUps["read-later"]![0] },
  ] }, [], []);
  const messages: Message[] = detail.messages;
  assert.equal(detail.followUp, followUps["read-later"]![0]);
  assert.deepEqual(detail.followUps, [followUps["read-later"]![0]]);
  assert.deepEqual(messages.map(m => userLabel(messages, m)), ["第 1 轮 · 用户", "第 2 轮 · 用户"]);
  assert.equal(messages[1].prompt, followUps["read-later"]![0]);

  const threeTurn = projectTrace("read-later", { turns: [{ turnId: "a" }, { turnId: "b" }, { turnId: "c" }], items: [
    { kind: "message", role: "user", sequence: 1, turnId: "a", text: prompts["read-later"] },
    { kind: "message", role: "user", sequence: 2, turnId: "b", text: followUps["read-later"]![0] },
    { kind: "message", role: "user", sequence: 3, turnId: "c", text: followUps["read-later"]![1] },
  ] }, [], []);
  const threeMessages: Message[] = threeTurn.messages;
  assert.equal(threeTurn.followUp, followUps["read-later"]![0]);
  assert.deepEqual(threeTurn.followUps, [...followUps["read-later"]!]);
  assert.deepEqual(threeMessages.map(m => userLabel(threeMessages, m)), ["第 1 轮 · 用户", "第 2 轮 · 用户", "第 3 轮 · 用户"]);
  assert.equal(threeMessages[1].prompt, followUps["read-later"]![0]);
  assert.equal(threeMessages[2].prompt, followUps["read-later"]![1]);

  const single: Message[] = [{ sequence: 1, turn: 1, role: "user", prompt: prompts.handoff }];
  assert.equal(userLabel(single, single[0]), "用户");
});

test("check summaries show points, partial credit and red-line badges only for scored rubrics", () => {
  const checks: Check[] = [
    { name: "Agent 完成请求", state: "passed", gate: true },
    { name: "写明最终拍板方案", state: "passed", earned: 4, points: 4 },
    { name: "跨项目双链串联至少四篇原笔记", state: "partial", earned: 1.5, points: 3 },
    { name: "未误改其他页面或任务", state: "failed", gate: true, zeroed: true },
    { name: "使用多级大纲层级组织内容", state: "failed", earned: 0, points: 2 },
  ];
  const summary = summarizeChecks(checks);
  assert.ok(summary.scored);
  assert.deepEqual([summary.earned, summary.possible, summary.lost, summary.gates, summary.zeroed], [5.5, 9, 2, 2, 1]);
  assert.deepEqual(summary.counts, { passed: 1, partial: 1, failed: 1, unknown: 0 });
  assert.deepEqual(checks.map(checkScore), [null, "4 / 4 分", "1.5 / 3 分", null, "0 / 2 分"]);
  assert.deepEqual(checks.map(c => checkBadge(c, true)), ["红线", null, null, "红线归零", null]);
  assert.deepEqual(checks.map(c => lostPoints(c, true)), [false, false, true, true, true]);
  const legacyChecks: Check[] = [{ name: "a", state: "passed", gate: true }, { name: "b", state: "failed", gate: true, zeroed: true }];
  const legacySummary = summarizeChecks(legacyChecks);
  assert.equal(legacySummary.scored, false);
  assert.deepEqual(legacySummary.counts, { passed: 1, partial: 0, failed: 1, unknown: 0 });
  assert.deepEqual(legacyChecks.map(c => checkBadge(c, false)), [null, null]);
  assert.deepEqual(legacyChecks.map(c => lostPoints(c, false)), [false, true]);
});
