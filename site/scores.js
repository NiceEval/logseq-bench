import { lui, modelConfig, releases } from "../src/runtime.ts";
import { cases } from "../src/cases.ts";

const versions = Object.keys(releases).sort((a,b) => a.localeCompare(b,"en",{numeric:true}));
const targets = [
  ...versions.map(version => ({ version, label: version })),
  { version: "lui", label: "LUI " + lui.revision, revision: lui.revision },
];

function score(run) {
  if (run.state && run.state !== "completed") return null;
  const values = {};
  let passed = 0;
  let durationSum = 0;
  let durationCount = 0;
  let tokenSum = 0;
  let tokenCount = 0;
  let costSum = 0;
  let costCount = 0;
  for (const id of cases) {
    const attempts = run.cases.filter(item => item.id === id);
    if (attempts.length !== 1 || !["passed","failed"].includes(attempts[0].verdict)) return null;
    const item = attempts[0];
    if (item.verdict === "passed") passed += 1;
    values[id] = item.verdict === "passed" ? 100 : 0;
    if (Number.isFinite(item.durationMs)) { durationSum += item.durationMs; durationCount += 1; }
    if (Number.isFinite(item.tokens)) { tokenSum += item.tokens; tokenCount += 1; }
    if (Number.isFinite(item.costUsd)) { costSum += item.costUsd; costCount += 1; }
  }
  if (run.cases.length !== cases.length) return null;
  values.total = (passed * 100) / cases.length;
  values.passed = passed;
  values.caseCount = cases.length;
  values.avgDurationMs = durationCount ? durationSum / durationCount : null;
  values.avgTokens = tokenCount ? tokenSum / tokenCount : null;
  values.avgCostUsd = costCount ? costSum / costCount : null;
  values.totalTokens = tokenCount ? tokenSum : null;
  values.totalCostUsd = costCount ? costSum : null;
  return values;
}

// Keep a single run together. Never combine individual successes across runs.
export function scoreboard(runs) {
  const groups = new Map();
  function group(model, reasoning) {
    const key = JSON.stringify([model, reasoning]);
    if (!groups.has(key)) groups.set(key, {
      model, reasoning, rows: targets.map(target => ({ ...target, history: [] })),
    });
    return groups.get(key);
  }
  group(modelConfig.model, modelConfig.reasoningEffort);
  for (const run of runs) {
    const index = targets.findIndex(row => row.version === run.experiment && row.version === run.version);
    if (index < 0 || run.skill) continue;
    group(run.model, run.reasoning).rows[index].history.push({ ...run, scores: score(run) });
  }
  for (const { rows } of groups.values()) {
    for (const row of rows) {
      row.history.sort((a,b) => Date.parse(b.date) - Date.parse(a.date) || a.id.localeCompare(b.id));
      row.selected = row.history.findIndex(run => run.scores);
    }
  }
  return [...groups.values()].sort((a, b) =>
    Number(b.rows.some(r => r.selected >= 0)) - Number(a.rows.some(r => r.selected >= 0)));
}
