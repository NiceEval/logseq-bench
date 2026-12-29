import test from "node:test";
import assert from "node:assert/strict";
import { scoreboard } from "../site/scores.mjs";
import { modelConfig } from "../src/runtime.ts";
import { cases } from "../src/cases.ts";

function run(day: number, outcomes: string[], experiment="versions/2.0.4") {
  return { id:String(day), date:new Date(day*86400000).toISOString(), version:"2.0.4",
    model:modelConfig.model, reasoning:modelConfig.reasoningEffort, skill:false, experiment,
    cases:outcomes.map((verdict,i)=>({id:cases[i],verdict})) };
}
const pass = cases.map(()=>"passed");
const fail = cases.map(()=>"failed");

test("missing, errored and duplicate attempts cannot substitute for a complete trial", () => {
  const duplicate = run(5,pass);
  duplicate.cases[3].id = cases[0];
  const [study] = scoreboard([{...run(6,pass),state:"interrupted"},run(1,pass),run(2,fail),run(3,["passed"]),run(4,[...pass.slice(1),"error"]),duplicate]);
  const [missing,latest] = study.groups[0].rows;
  assert.equal(missing.selected,-1);
  assert.equal(latest.selected,4);
  assert.equal(latest.history[latest.selected].scores.total,0);
  assert.equal(latest.history.at(-1).scores.total,100);
});

test("separate models, effort levels and A/B from the release series", () => {
  const [versions,ab,lui] = scoreboard([run(1,["failed",...pass.slice(1)]),
    run(2,pass,"ab/baseline"),run(3,pass,"reference"),{...run(4,pass),reasoning:"high"},
    {...run(5,pass),model:"other"}]);
  assert.equal(versions.groups.length,3);
  const release = versions.groups[0].rows[1];
  assert.equal(release.history.length,1);
  assert.equal(release.history[0].scores.total,75);
  assert.equal(release.history[0].scores.handoff,0);
  assert.equal(ab.groups[0].rows[0].history[0].scores.total,100);
  assert.equal(lui.groups[0].rows[0].selected,-1);
});
