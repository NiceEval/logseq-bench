import test from "node:test";
import assert from "node:assert/strict";
import { scoreboard, targets } from "../site/scores.js";
import { modelConfig } from "../src/runtime.ts";
import { pilotCases as cases } from "../src/pilot-cases.ts";

function run(day: number, outcomes: string[], experiment = "2.0.4") {
  return { id: String(day), date: new Date(day * 86400000).toISOString(), version: experiment,
    model: modelConfig.model, reasoning: modelConfig.reasoningEffort, skill: true, experiment,
    cases: outcomes.map((verdict, i) => ({ id: cases[i], verdict })) };
}
function scoredRun(day: number, pairs: [number, number, boolean?][], experiment = "2.0.4") {
  return { id: String(day), date: new Date(day * 86400000).toISOString(), version: experiment,
    model: modelConfig.model, reasoning: modelConfig.reasoningEffort, skill: true, experiment,
    cases: pairs.map(([earned, possible, zeroedByGate], i) => ({
      id: cases[i], verdict: "scored", earned, rawEarned: zeroedByGate ? possible : earned, possible, zeroedByGate: Boolean(zeroedByGate),
    })) };
}
const pass = cases.map(() => "passed");
const fail = cases.map(() => "failed");

test("missing, errored and duplicate attempts cannot substitute for a complete trial", () => {
  const duplicate = run(5, pass);
  duplicate.cases[3].id = cases[0];
  const [group] = scoreboard([{ ...run(6, pass), state: "interrupted" }, run(1, pass), run(2, fail), run(3, ["passed"]), run(4, [...pass.slice(1), "error"]), duplicate]);
  const [latest, missing] = group.rows;
  assert.equal(missing.selected, -1);
  assert.equal(latest.selected, 4);
  assert.equal(latest.history[latest.selected].scores.total, 0);
  assert.equal(latest.history.at(-1).scores.total, 100);
});

test("one comparison per model and effort, matching only configured targets", () => {
  const groups = scoreboard([
    run(1, ["failed", ...pass.slice(1)], "2.0.4"),
    run(2, pass, "ab/baseline"),
    run(3, pass, "reference"),
    { ...run(4, pass), reasoning: "high" },
    { ...run(5, pass), model: "other" },
    run(6, pass, "lui"),
    { ...run(8, pass, "2.0.4"), skill: false },
    { ...run(9, pass, "lui"), skill: false },
  ]);
  assert.equal(groups.length, 3);
  const rows = groups[0].rows;
  assert.deepEqual(rows.map((row: { label: string }) => row.label), targets.map(target => target.label));
  assert.deepEqual(rows.map((row: { history: unknown[] }) => row.history.length), targets.map(() => 1));
  assert.deepEqual(rows.map((row: { history: { scores: { total: number } }[] }) => row.history[0].scores.total),
    [((pass.length - 1) * 100) / pass.length, 100]);
  assert.equal(rows[0].history[0].scores[cases[0]], 0);
});

test("scored runs aggregate weighted points, partial scores and gate-zeroed cases", () => {
  const pairs: [number, number, boolean?][] = cases.map((_, i) =>
    i === 0 ? [0, 10, true] : i === 1 ? [6, 12] : [12, 12]);
  const [group] = scoreboard([scoredRun(10, pairs, "2.0.4")]);
  const currentRow = group.rows.find((r: { version: string }) => r.version === "2.0.4")!;
  const scores = currentRow.history[currentRow.selected].scores;
  const expectedEarned = 0 + 6 + (cases.length - 2) * 12;
  const expectedPossible = 10 + 12 + (cases.length - 2) * 12;
  assert.equal(scores.scored, true);
  assert.equal(scores.earned, expectedEarned);
  assert.equal(scores.rawEarned, expectedEarned + 10);
  assert.equal(scores.possible, expectedPossible);
  assert.equal(scores.zeroedByGate, 1);
  assert.equal(scores.total, (expectedEarned * 100) / expectedPossible);
  assert.equal(scores[cases[0]], 0);
  assert.equal(scores[cases[1]], 50);
  assert.equal(scores[cases[2]], 100);
});

test("multi-attempt runs average per-case scores and per-suite usage, while rejecting uneven attempt counts", () => {
  const mkAttempt = (id: string, earned: number, possible: number, costUsd: number, tokens: number, agentMs: number) => ({
    id, verdict: "scored", earned, rawEarned: earned, possible, zeroedByGate: false,
    costUsd, tokens, durationMs: agentMs + 100, agentMs, prepareMs: 100,
  });
  const multiCases = [
    ...cases.map(id => mkAttempt(id, 10, 10, 0.3, 300, 3000)),
    ...cases.map(id => mkAttempt(id, 5, 10, 0.2, 200, 2000)),
    ...cases.map(id => mkAttempt(id, 6, 10, 0.1, 100, 1000)),
  ];
  const unevenCases = [...multiCases];
  unevenCases[0] = mkAttempt(cases[1], 10, 10, 0.3, 300, 3000);
  const [group] = scoreboard([
    {
      id: "multi-ok", date: new Date(20 * 86400000).toISOString(), version: "2.0.4",
      model: modelConfig.model, reasoning: modelConfig.reasoningEffort, skill: true, experiment: "2.0.4",
      cases: multiCases,
    },
    {
      id: "multi-uneven", date: new Date(21 * 86400000).toISOString(), version: "2.0.4",
      model: modelConfig.model, reasoning: modelConfig.reasoningEffort, skill: true, experiment: "2.0.4",
      cases: unevenCases,
    },
  ]);
  const row = group.rows.find((r: { version: string }) => r.version === "2.0.4")!;
  assert.equal(row.history[0].id, "multi-uneven");
  assert.equal(row.history[0].scores, null);
  assert.equal(row.selected, 1);
  const scores = row.history[row.selected].scores;
  assert.equal(scores.attempts, 3);
  assert.equal(scores.earned, 7 * cases.length);
  assert.equal(scores.possible, 10 * cases.length);
  assert.equal(scores.total, 70);
  assert.equal(Math.round(scores.totalCostUsd * 1000) / 1000, Math.round(0.2 * cases.length * 1000) / 1000);
  assert.equal(scores.totalTokens, 200 * cases.length);
  assert.equal(scores.totalAgentMs, 2000 * cases.length);
});
