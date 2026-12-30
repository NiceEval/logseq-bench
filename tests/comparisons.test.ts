import test from "node:test";
import assert from "node:assert/strict";
import { pilotCases as cases } from "../src/pilot-cases.ts";
import { luiModels } from "../src/lui-models.ts";
import { current, modelConfig } from "../src/runtime.ts";
import { comparisons } from "../site/scores.js";
import { projectTrace } from "../site/traces.js";

function cells(run: string, model: string, version = "lui") {
  return cases.map(task => ({
    run, model, version, task, reasoning: modelConfig.reasoningEffort, state: "completed",
    verdict: "passed", tokens: 10, duration: 500, cost: 1, date: "2026-12-29T00:00:00Z",
  }));
}

test("tabs share the LUI run and isolate model experiments from version comparisons", () => {
  const { groups, models } = comparisons([
    ...cells("release", modelConfig.model, current),
    ...cells("native", modelConfig.model),
    ...cells("alternative", luiModels[0]).map(c => ({ ...c, verdict: "failed" })),
  ]);
  assert.equal(groups.length, 1);
  const versions = groups[0].rows;
  assert.equal(versions.length, 2);
  assert.equal(versions[0].history[0].id, "release");
  assert.equal(versions[1].history[0].id, "native");
  const [shared, other, missing] = models[0].rows;
  assert.equal(shared.history[shared.selected].id, "native");
  assert.equal(other.label, luiModels[0]);
  assert.equal(other.history[other.selected].id, "alternative");
  assert.equal(other.history[other.selected].scores.total, 0);
  assert.equal(missing.label, luiModels[1]);
  assert.equal(missing.selected, -1);
  assert.deepEqual(missing.history, []);
});

test("partial attempts can open their run but cannot form a score together", () => {
  const { models } = comparisons([
    ...cells("first", luiModels[0]).slice(0, 2),
    ...cells("second", luiModels[0]).slice(2),
    ...cells("active", luiModels[1]).map(c => ({ ...c, state: "active" })),
  ]);
  const [, partial, active] = models[0].rows;
  assert.equal(partial.selected, -1);
  assert.equal(partial.history.length, 2);
  assert.equal(active.selected, -1);
  assert.equal(active.history[0].id, "active");
});

test("comparisons preserves scored attempt totals and percentages across tabs", () => {
  const scored = (run: string, model: string, version: string, earned: number, possible: number) =>
    cases.map(task => ({
      run, model, version, task, reasoning: modelConfig.reasoningEffort, state: "completed",
      verdict: "scored", earned, rawEarned: earned, possible, zeroedByGate: false,
      tokens: 10, duration: 500, cost: 1, date: "2026-12-29T00:00:00Z",
    }));
  const { groups, models } = comparisons([
    ...scored("v204", modelConfig.model, "2.0.4", 9, 12),
    ...scored("lui-run", modelConfig.model, "lui", 10, 12),
    ...scored("ds-run", luiModels[0], "lui", 6, 12),
  ]);
  const v204 = groups[0].rows.find((r: { version: string }) => r.version === "2.0.4")!;
  assert.equal(v204.history[v204.selected].scores.scored, true);
  assert.equal(v204.history[v204.selected].scores.total, 75);
  assert.equal(v204.history[v204.selected].scores.earned, 9 * cases.length);
  assert.equal(v204.history[v204.selected].scores.possible, 12 * cases.length);
  const ds = models[0].rows.find((r: { label: string }) => r.label === luiModels[0])!;
  assert.equal(ds.history[ds.selected].scores.total, 50);
});

test("dialog events retain order, redact credentials and omit hidden items", () => {
  const secret = "sk-privateCommandToken1234";
  const hidden = "PRIVATE-hidden-thinking";
  const { messages, calls } = projectTrace({ items: [
    { kind: "message", role: "user", sequence: 1, text: "明早 Atlas 上线，出问题找谁、去哪？" },
    { kind: "tool-call", tool: "command_execution", sequence: 2, toolOccurrenceId: "a", input: JSON.stringify({ command: "logseq search Atlas --token " + secret }) },
    { kind: "tool-result", sequence: 3, toolOccurrenceId: "a", output: "十二月调班 林玫 api_key=" + secret },
    { kind: "thinking-summary", sequence: 4, text: hidden },
    { kind: "message", role: "assistant", sequence: 5, text: "B07 林玫" },
  ] }, [], []);
  assert.equal(messages.length, 2);
  assert.equal(messages[0].prompt, "明早 Atlas 上线，出问题找谁、去哪？");
  assert.equal(messages[1].sequence, 5);
  assert.equal(messages[1].text, "B07 林玫");
  assert.equal(calls[0].command, "logseq search Atlas --token [REDACTED]");
  assert.equal(calls[0].output, "十二月调班 林玫 api_key=[REDACTED]");
  assert.ok(!JSON.stringify({ messages, calls }).includes(secret));
  assert.ok(!JSON.stringify({ messages, calls }).includes(hidden));
});
