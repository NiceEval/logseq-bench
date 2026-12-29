import test from "node:test";
import assert from "node:assert/strict";
import { scoreboard } from "../site/scores.js";
import { lui, modelConfig } from "../src/runtime.ts";
import { cases } from "../src/cases.ts";

function run(day: number, outcomes: string[], experiment="2.0.4") {
  return { id:String(day), date:new Date(day*86400000).toISOString(), version:experiment,
    model:modelConfig.model, reasoning:modelConfig.reasoningEffort, skill:false, experiment,
    cases:outcomes.map((verdict,i)=>({id:cases[i],verdict})) };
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

test("one comparison per model and effort, with only three scored experiments", () => {
  const groups = scoreboard([run(1,["failed",...pass.slice(1)]),
    run(2,pass,"ab/baseline"),run(3,pass,"reference"),{...run(4,pass),reasoning:"high"},
    {...run(5,pass),model:"other"},run(6,pass,"lui"),run(7,fail,"2.0.3"),
    {...run(8,pass),skill:true}]);
  assert.equal(groups.length,3);
  const [older, current, native] = groups[0].rows;
  const rows = [older, current, native];
  assert.equal(groups[0].rows.length, 3);
  assert.deepEqual(rows.map(row => row.label), ["2.0.3", "2.0.4", "LUI " + lui.revision]);
  assert.deepEqual(rows.map(row => row.history.length), [1,1,1]);
  assert.deepEqual(rows.map(row => row.history[0].scores.total), [0, ((pass.length - 1) * 100) / pass.length, 100]);
  assert.equal(rows[1].history[0].scores.handoff,0);
});
