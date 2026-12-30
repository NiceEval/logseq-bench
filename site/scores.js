import { lui, modelConfig, releases } from "../src/runtime.ts";
import { luiModels } from "../src/lui-models.ts";
import { pilotCases as cases } from "../src/pilot-cases.ts";

const versions = Object.keys(releases).sort((a,b) => a.localeCompare(b,"en",{numeric:true}));
export const targets = [
  ...versions.map(version => ({ version, label: version })),
  { version: "lui", label: "LUI " + lui.revision, revision: lui.revision },
];
const expectedSkill = () => true;
const roundScore = value => {
  const rounded = Math.round(value * 100) / 100;
  return Object.is(rounded, -0) ? 0 : rounded;
};

function score(run) {
  if (run.state && run.state !== "completed") return null;
  if (!cases.length || run.cases.length === 0 || run.cases.length % cases.length !== 0) return null;
  const expectedAttempts = run.cases.length / cases.length;
  const values = {};
  let passed = 0;
  let earnedSum = 0;
  let rawEarnedSum = 0;
  let possibleSum = 0;
  let zeroedByGate = 0;
  let hasScored = false;
  let hasPassFail = false;
  let durationSum = 0;
  let durationCount = 0;
  let tokenSum = 0;
  let tokenCount = 0;
  let costSum = 0;
  let costCount = 0;
  let agentSum = 0;
  let prepareSum = 0;
  let splitCount = 0;
  let deducted = 0;
  for (const id of cases) {
    const attempts = run.cases.filter(item => item.id === id);
    if (attempts.length !== expectedAttempts) return null;
    let caseEarned = 0;
    let caseRawEarned = 0;
    let casePossible = 0;
    let casePassed = 0;
    let caseDeducted = 0;
    for (const item of attempts) {
      if (item.verdict === "scored") {
        if (!Number.isFinite(item.earned) || !Number.isFinite(item.possible) || item.possible <= 0) return null;
        hasScored = true;
        caseEarned += item.earned;
        caseRawEarned += Number.isFinite(item.rawEarned) ? item.rawEarned : item.earned;
        casePossible += item.possible;
        if (item.zeroedByGate) zeroedByGate += 1;
        if (item.earned >= item.possible) casePassed += 1;
        else caseDeducted += 1;
      } else if (item.verdict === "passed" || item.verdict === "failed") {
        hasPassFail = true;
        const point = item.verdict === "passed" ? 1 : 0;
        caseEarned += point;
        caseRawEarned += point;
        casePossible += 1;
        casePassed += point;
        caseDeducted += 1 - point;
      } else {
        return null;
      }
      if (Number.isFinite(item.durationMs)) { durationSum += item.durationMs; durationCount += 1; }
      if (Number.isFinite(item.tokens)) { tokenSum += item.tokens; tokenCount += 1; }
      if (Number.isFinite(item.costUsd)) { costSum += item.costUsd; costCount += 1; }
      if (Number.isFinite(item.agentMs) && Number.isFinite(item.prepareMs)) {
        agentSum += item.agentMs;
        prepareSum += item.prepareMs;
        splitCount += 1;
      }
    }
    const meanEarned = caseEarned / expectedAttempts;
    const meanRawEarned = caseRawEarned / expectedAttempts;
    const meanPossible = casePossible / expectedAttempts;
    earnedSum += meanEarned;
    rawEarnedSum += meanRawEarned;
    possibleSum += meanPossible;
    passed += casePassed / expectedAttempts;
    deducted += caseDeducted / expectedAttempts;
    values[id] = (meanEarned * 100) / meanPossible;
  }
  if (hasScored && hasPassFail) return null;
  values.total = possibleSum > 0 ? (earnedSum * 100) / possibleSum : 0;
  values.rawTotal = possibleSum > 0 ? (rawEarnedSum * 100) / possibleSum : 0;
  values.earned = roundScore(earnedSum);
  values.rawEarned = roundScore(rawEarnedSum);
  values.possible = roundScore(possibleSum);
  values.zeroedByGate = zeroedByGate;
  values.scored = hasScored;
  values.passed = roundScore(passed);
  values.deducted = roundScore(deducted);
  values.caseCount = cases.length;
  values.attempts = expectedAttempts;
  // 按单轮完整评测套件的均值汇总开销，使 attempts=1 与 attempts=3 的效率图横向可比
  values.totalDurationMs = durationCount ? durationSum / expectedAttempts : null;
  values.totalTokens = tokenCount ? tokenSum / expectedAttempts : null;
  values.totalCostUsd = costCount ? costSum / expectedAttempts : null;
  // 只有每条 attempt 都带阶段明细时才汇总拆分耗时，避免部分求和误导
  values.totalAgentMs = splitCount === run.cases.length ? agentSum / expectedAttempts : null;
  values.totalPrepareMs = splitCount === run.cases.length ? prepareSum / expectedAttempts : null;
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
    if (index < 0) continue;
    if (run.skill !== undefined && run.skill !== expectedSkill()) continue;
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

// Both tabs and the eval list use the same latest-plan projection. Partial
// runs have an inspectable ID, but never borrow another run's score.
export function comparisons(records) {
  const runs = new Map();
  for (const r of records) {
    if (!runs.has(r.run)) runs.set(r.run, {
      id: r.run, date: r.date, state: r.state, model: r.model, reasoning: r.reasoning,
      experiment: r.version, version: r.version, cases: [],
    });
    runs.get(r.run).cases.push({
      id: r.task, verdict: r.verdict, earned: r.earned, rawEarned: r.rawEarned,
      possible: r.possible, zeroedByGate: Boolean(r.zeroedByGate),
      costUsd: r.cost, tokens: r.tokens, durationMs: r.duration,
      agentMs: r.agentMs ?? null, prepareMs: r.prepareMs ?? null,
    });
  }
  const all = scoreboard([...runs.values()]);
  const groups = all.filter(g => g.model === modelConfig.model ||
    g.rows.some(row => row.version !== "lui" && row.history.length));
  const reasoning = modelConfig.reasoningEffort;
  const rows = [modelConfig.model, ...luiModels].map(model => {
    const group = all.find(g => g.model === model && g.reasoning === reasoning);
    const native = group?.rows.find(row => row.version === "lui");
    return { version: "lui", history: [], selected: -1, ...native, label: model };
  });
  return { groups, models: [{ reasoning, revision: lui.revision, rows }] };
}
