import test from "node:test";
import assert from "node:assert/strict";
import { scoreboard } from "../site/scores.js";
import { lui, modelConfig } from "../src/runtime.ts";
import { cases } from "../src/cases.ts";

function run(day: number, outcomes: string[], experiment="2.0.4") {
  const skill = experiment !== "lui";
  return { id:String(day), date:new Date(day*86400000).toISOString(), version:experiment,
    model:modelConfig.model, reasoning:modelConfig.reasoningEffort, skill, experiment,
    cases:outcomes.map((verdict,i)=>({id:cases[i],verdict})) };
}
function scoredRun(day: number, pairs: [number, number, boolean?][], experiment="2.0.4") {
  const skill = experiment !== "lui";
  return { id:String(day), date:new Date(day*86400000).toISOString(), version:experiment,
    model:modelConfig.model, reasoning:modelConfig.reasoningEffort, skill, experiment,
    cases:pairs.map(([earned, possible, zeroedByGate], i)=>({
      id:cases[i], verdict:"scored", earned, rawEarned: zeroedByGate ? possible : earned, possible, zeroedByGate: Boolean(zeroedByGate),
    })) };
}
const pass = cases.map(()=>"passed");
const fail = cases.map(()=>"failed");

test("missing, errored and duplicate attempts cannot substitute for a complete trial", () => {
  const duplicate = run(5,pass);
  duplicate.cases[3].id = cases[0];
  const [group] = scoreboard([{...run(6,pass),state:"interrupted"},run(1,pass),run(2,fail),run(3,["passed"]),run(4,[...pass.slice(1),"error"]),duplicate]);
  const [missing,latest] = group.rows;
  assert.equal(missing.selected,-1);
  assert.equal(latest.selected,4);
  assert.equal(latest.history[latest.selected].scores.total,0);
  assert.equal(latest.history.at(-1).scores.total,100);
});

test("one comparison per model and effort, with only four scored experiments", () => {
  const groups = scoreboard([run(1,["failed",...pass.slice(1)]),
    run(2,pass,"ab/baseline"),run(3,pass,"reference"),{...run(4,pass),reasoning:"high"},
    {...run(5,pass),model:"other"},run(6,pass,"lui"),run(7,fail,"2.0.3"),
    run(10,pass,"lui-cli"),
    {...run(8,pass),skill:false},{...run(9,pass,"lui"),skill:true},{...run(11,pass,"lui-cli"),skill:false}]);
  assert.equal(groups.length,3);
  const [older, current, native, nativeCli] = groups[0].rows;
  const rows = [older, current, native, nativeCli];
  assert.equal(groups[0].rows.length, 4);
  assert.deepEqual(rows.map(row => row.label), ["2.0.3", "2.0.4", "LUI " + lui.revision, "LUI " + lui.revision + " (CLI)"]);
  assert.deepEqual(rows.map(row => row.history.length), [1,1,1,1]);
  assert.deepEqual(rows.map(row => row.history[0].scores.total), [0, ((pass.length - 1) * 100) / pass.length, 100, 100]);
  assert.equal(rows[1].history[0].scores.handoff,0);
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
