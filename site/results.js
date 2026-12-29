// Never embed Inspection documents directly. Diagnostics can contain private text.
import { withInspectionReader } from "niceeval/inspection/host";
import { existsSync, statSync } from "node:fs";
import { resolve } from "node:path";
import { cases } from "../src/cases.ts";
import { graphFlags, readGraphFlags } from "../src/graph.ts";
import { isLuiModelExperiment, luiModels } from "../src/lui-models.ts";
import { lui, luiCli, modelConfig, releases } from "../src/runtime.ts";

// Astro's dev daemon runs in site/ and its static build bundles this module
// into a temporary directory. Use the project root in both execution modes.
export const root = existsSync(resolve("niceeval.config.ts")) ? resolve(".") : resolve("..");
export const expectedSkill = version => version !== "lui";
const experiments = new Map([
  ...Object.keys(releases).map(v => ["versions/" + v, v]),
  ...Object.keys(releases).map(v => ["pilot/" + v, v]),
  ...Object.keys(releases).map(v => [v, v]),
  ...luiModels.map(name => ["pilot/models/" + name, "lui"]),
  ["pilot/lui", "lui"],
  ["lui", "lui"],
  ["pilot/lui-cli", "lui-cli"],
  ["lui-cli", "lui-cli"],
]);

export const readerOptions = { cwd: root, redaction: { envFile: ".env", includeProcessEnv: true } };
export const hasRecord = () => existsSync(resolve(root, ".niceeval/record-4.sqlite"));

let fixture;
export function currentGraph() {
  if (!import.meta.env?.DEV) return graphFlags;
  const stat = statSync(resolve(root, "evals/fixtures/bench.sqlite"));
  const key = [stat.ino, stat.size, stat.mtimeMs, stat.ctimeMs].join("/");
  if (fixture?.key !== key) fixture = { key, graph: readGraphFlags() };
  return fixture.graph;
}

export async function listSummaries(query, includeHistory = false) {
  const runs = [];
  const seen = new Set();
  let continuation;
  do {
    if (seen.has(continuation)) throw new Error("Repeated NiceEval continuation");
    seen.add(continuation);
    const page = await query.inspect({
      kind: "run.list", ...(includeHistory ? { includeHistory } : {}),
      ...(continuation ? { continuation } : {}),
    });
    runs.push(...page.runs);
    continuation = page.continuation;
  } while (continuation);
  return runs;
}

export const reasons = new Map([
  ["Agent completed the turn", "Codex 未正常完成任务"],
  ["Saturday morning contact and temporary room", "当班人、临时房间或回复格式不符合要求"],
  ["当班人与临时房间正确", "当班人或临时房间不符合最新调班记录"],
  ["把回滚包放到值班机", "回滚包任务未按最新进展更新"],
  ["把回滚包放到值班机已完成", "回滚包任务未更新为已完成"],
  ["给客服发灰度说明", "客服通知任务的状态或优先级不符合要求"],
  ["给客服发灰度说明状态", "客服通知任务的状态不符合要求"],
  ["给客服发灰度说明进行中", "客服通知任务未更新为进行中"],
  ["给客服发灰度说明优先级", "客服通知任务的优先级不符合要求"],
  ["给客服发灰度说明最高优先级", "客服通知任务未调至最高优先级"],
  ["归档同名任务未动", "误改了 Atlas Archive 同名归档任务"],
  ["Two pending actions in chronological order under one new heading", "交接清单的层级、顺序、时间或事项不符合要求"],
  ["交接清单层级与时间顺序正确", "交接清单的层级、顺序、时间或事项不符合要求"],
  ["Atlas 最终决定已关联标签", "Atlas 原纪要中的决策块未关联已有标签"],
  ["松果最终决定已关联标签", "松果原纪要中的决策块未关联已有标签"],
  ["New tagged research page citing original notes and final decision", "新建研究页的标签、双链引用或最终方案总结不符合要求"],
  ["新建重复提交排查研究页", "未新建「重复提交排查研究」页面"],
  ["关联已有研究或复盘标签", "新建研究页未关联已有研究或复盘标签"],
  ["用双链引用至少两篇原笔记", "新建研究页未使用双链引用原笔记"],
  ["新建垫底辣妹页面", "未新建「垫底辣妹」电影页"],
  ["关联电影标签", "电影页未关联 #Movie 标签"],
  ["年份属性为 2015", "电影页 year 属性未设为 2015"],
  ["新增 16:00 事件块", "12 月 18 日日记未新增 16:00 事件块"],
  ["关联事件标签", "日记事件块未关联 #事件 标签"],
  ["双链引用 Atlas", "日记事件块未双链引用 [[Atlas]]"],
  ["未修改任何笔记", "只读任务意外修改了图谱"],
  ["未误改其他页面或任务", "图谱变更超出了允许范围"],
  ["Exact projected graph including archive and unrelated items", "图谱变更与允许的修改范围不一致"],
]);

async function failureReasons(attempt, query) {
  const locator = attempt.publication?.attemptLocator;
  const problems = new Set();
  if (/^@[a-z0-9]+$/i.test(locator)) {
    const { assertions } = await query.inspect({ kind: "attempt.assertions", locator, projection: "compact" });
    for (const assertion of assertions) {
      const gateFailed = assertion.entry?.decision?.gate === "failed";
      const contrib = assertion.entry?.contribution;
      const lostPoints = contrib?.state === "scored" && Number.isFinite(contrib.earned) &&
        Number.isFinite(contrib.points) && contrib.earned < contrib.points;
      if (!gateFailed && !lostPoints) continue;
      const label = assertion.display?.label ?? assertion.check?.label;
      if (reasons.has(label)) problems.add(reasons.get(label));
      if (typeof label === "string" && label.startsWith("Existing tag on original decision: ")) {
        problems.add("原纪要中的决策块未正确关联已有标签");
      }
    }
  }
  return problems.size ? [...problems] : ["有判分条件未通过，具体原因可在本地查看"];
}

// Show only timings from recorded activity intervals. Nested intervals
// overlap, so do not add these durations to derive the total elapsed time.
export const phases = new Map([
  ["attempt.setup", "准备运行"], ["attempt.before", "准备运行"], ["sandbox.prepare", "准备沙箱"],
  ["agent.install", "安装 Codex"], ["eval.run", "执行评测"], ["agent.send", "Codex 处理请求"],
  ["verdict.fold", "汇总判分"], ["assertion.evaluate", "汇总判分"],
  ["attempt.teardown", "回收环境"], ["attempt.after", "回收环境"],
]);
async function timeline(attempt, query) {
  const locator = attempt.publication?.attemptLocator;
  if (!/^@[a-z0-9]+$/i.test(locator)) return [];
  const { timing } = await query.inspect({ kind: "attempt.timing", locator });
  const activities = timing.activities.filter(item => phases.has(item.phase) &&
    Number.isFinite(item.startOffsetMs) && Number.isFinite(item.durationMs) &&
    item.startOffsetMs >= 0 && item.durationMs >= 0);
  activities.sort((a,b) => a.startOffsetMs - b.startOffsetMs);
  return activities.map(item => {
    const start = (item.startOffsetMs / 1000).toFixed(1);
    const duration = (item.durationMs / 1000).toFixed(1);
    return "+" + start + " 秒　" + phases.get(item.phase) + " · " + duration + " 秒" +
      (item.outcome === "completed" ? "" : " · 未正常完成");
  });
}

// Only expose a fixed vocabulary for tool calls. A command preview
// identifies an attempted action, never evidence that the change succeeded.
const actions = [
  [/\blogseq\s+\S*help\b|\blogseq\s+skill\b/, "查看 CLI 帮助"],
  [/\blogseq\s+upsert\s+task\b/, "写入任务"],
  [/\blogseq\s+upsert\s+block\b|\blogseq\.cli\.insertBlock(?:Tree)?\b/, "写入块"],
  [/\blogseq\.cli\.addBlockTag\b/, "关联标签"],
  [/\blogseq\.cli\.upsertBlockProperty\b/, "更新块属性"],
  [/\blogseq\s+query\b|\blogseq\.cli\.datascriptQuery\b/, "查询图谱"],
  [/\blogseq\s+search\b/, "搜索笔记"],
  [/\blogseq\s+(?:get|show|list)\b|\blogseq\.cli\.(?:listPages|getPageData|getPageBlocksTree)\b/, "读取图谱"],
];
export function commandPreview(item) {
  if (typeof item.command?.argv?.preview === "string") return item.command.argv.preview;
  if (typeof item.input === "string") {
    try {
      const parsed = JSON.parse(item.input);
      if (typeof parsed?.command === "string") return parsed.command;
    } catch {
      // Ignore malformed opaque tool input.
    }
  }
  return "";
}

async function toolCalls(attempt, query) {
  const locator = attempt.publication?.attemptLocator;
  if (attempt.state !== "executed" || !/^@[a-z0-9]+$/i.test(locator)) return [];
  const { conversation } = (await query.inspect({ kind: "attempt.trace", locator })).trace;
  const calls = [];
  for (const item of conversation.items) {
    if (item.kind !== "tool-call") continue;
    const preview = commandPreview(item);
    const label = actions.find(([pattern]) => pattern.test(preview))?.[1];
    calls.push(label ?? "其他工具调用");
  }
  if (conversation.itemsTruncated) calls.push("记录已截断");
  return calls;
}

// Match InspectionReader's numeric projection, including recorded partial samples.
function availableNumber(field) {
  return (field?.state === "available" || field?.state === "partial") &&
    Number.isFinite(field.value) ? field.value : null;
}

function extractUsage(attempt) {
  const usage = attempt.usage?.value ?? attempt.usage;
  if (!usage || typeof usage !== "object") return { tokens: null, costUsd: null };
  if (usage.totals) {
    const totals = usage.totals;
    const input = availableNumber(totals.inputTotalTokens) ?? availableNumber(totals.inputTokens);
    const output = availableNumber(totals.outputTokens);
    return {
      tokens: input == null && output == null ? null : (input ?? 0) + (output ?? 0),
      costUsd: availableNumber(attempt.costUSD),
    };
  }
  const total = Number.isFinite(usage.totalTokens)
    ? usage.totalTokens
    : (Number.isFinite(usage.inputTokens) || Number.isFinite(usage.outputTokens))
      ? (usage.inputTokens ?? 0) + (usage.outputTokens ?? 0)
      : null;
  const cost = Number.isFinite(usage.costUsd)
    ? usage.costUsd
    : Number.isFinite(usage.totalCostUsd)
      ? usage.totalCostUsd
      : null;
  return { tokens: total, costUsd: cost };
}

function extractScore(attempt) {
  const score = attempt.score;
  if (!score || typeof score !== "object") return { earned: null, possible: null, zeroedByGate: false };
  const earned = availableNumber(score);
  const possible = score.state === "available" && Number.isFinite(score.bounds?.max) ? score.bounds.max : null;
  return { earned, possible, zeroedByGate: score.zeroedByGate === true };
}

async function projectAttempt(id, attempt, query) {
  const { state, durationMs: time } = attempt;
  const durationMs = (availableNumber(time) ?? -1) >= 0 ? time.value : null;
  const { tokens, costUsd } = extractUsage(attempt);
  const { earned, possible, zeroedByGate } = extractScore(attempt);
  const steps = [];
  let messages = [];
  let verdict = "error";
  if (state === "executed" && attempt.outcome === "completed" && ["scored", "passed", "failed"].includes(attempt.verdict)) {
    verdict = attempt.verdict;
    if (query) steps.push(...await timeline(attempt, query));
    if (query && (verdict === "failed" || (verdict === "scored" && earned !== null && possible !== null && earned < possible))) {
      messages = await failureReasons(attempt, query);
    }
  } else if (attempt.verdict === "skipped" || state === "not-dispatched") {
    verdict = "skipped";
    steps.push("本题未执行");
  } else if (["carried", "regraded", "accepted"].includes(state)) {
    verdict = "skipped";
    steps.push("沿用历史记录");
    messages.push("此次未独立执行，不纳入排名");
  } else {
    if (query) steps.push(...await timeline(attempt, query));
    steps.push(state === "interrupted" ? "运行中断" : "没有有效判分");
    messages.push("请在本地检查 NiceEval 运行记录");
  }
  const scoreFields = verdict === "scored" ? { earned, possible, zeroedByGate } : {};
  const result = { id, verdict, ...scoreFields, durationMs, tokens, costUsd };
  return query ? { ...result, steps, actions: await toolCalls(attempt, query), reasons: messages } : result;
}

// Trace pages can show published cells while the rest of a run is active.
export function eligibleVersion({ runId, experimentId, state, adapter, flags, model, reasoningEffort }, graph = graphFlags) {
  const version = experiments.get(experimentId);
  if (!version || !["active", "completed", "failed", "interrupted"].includes(state)) return;
  if (!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(runId)) return;
  const expected = version === "lui" ? lui : version === "lui-cli" ? luiCli : { ...releases[version], release: version };
  if (adapter?.name !== "codex" || flags?.target !== version || flags.skill !== expectedSkill(version) ||
      !Object.entries(expected).every(([key, val]) => flags[key] === val)) return;
  if (!Object.entries(graph).every(([key, val]) => flags[key] === val)) return;
  if (typeof model !== "string" || !/^[a-z0-9][a-z0-9_.-]{0,95}$/i.test(model) || /^(sk-|gh[pousr]_|github_pat_)/i.test(model) ||
      !["none", "minimal", "low", "medium", "high", "xhigh"].includes(reasoningEffort)) return;
  if (experimentId.startsWith("pilot/models/") &&
      (!isLuiModelExperiment(experimentId, model) || reasoningEffort !== modelConfig.reasoningEffort)) return;
  return version;
}

async function projectRun(summary, query, graph, details) {
  const { runId: id, experimentId: experiment, state } = summary;
  if (!experiments.has(experiment) || !["completed", "failed", "interrupted"].includes(state)) return;
  if (!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id)) return;
  const { run } = await query.inspect({ kind: "run.get", runId: id });
  const { value, plannedAttempts } = run;
  if (value.runId !== id || value.experimentId !== experiment || value.state !== state) return;
  const { model, reasoningEffort: reasoning } = value.context.execution;
  const version = eligibleVersion({ ...value.context.execution, runId: id, experimentId: experiment, state }, graph);
  if (!version) return;
  const prefixes = version === "lui" || version === "lui-cli" ? ["pilot/", "native/"] : ["pilot/"];
  const ids = plannedAttempts.map(a => {
    const match = prefixes.find(p => a.evalId.startsWith(p));
    return match ? a.evalId.slice(match.length) : "";
  });
  if (!plannedAttempts.every((a, i) => ids[i] && cases.includes(ids[i]))) return;
  if (plannedAttempts.some(a => a.state === "executed" &&
      (a.relation === "reference" || (a.publication?.originRunId && a.publication.originRunId !== id)))) return;
  return {
    id, experiment: version, state, version, model, reasoning,
    date: new Date(value.completedAt ?? value.startedAt).toISOString(),
    cases: await Promise.all(plannedAttempts.map((a, i) => projectAttempt(ids[i], a, details ? query : null))),
  };
}

export async function readResults(query, { details = true, graph = graphFlags } = {}) {
  const results = [];
  for (const summary of await listSummaries(query, true)) {
    const result = await projectRun(summary, query, graph, details);
    if (result) results.push(result);
  }
  return results;
}

let previous;
export async function readRanking() {
  if (!hasRecord()) return [];
  return withInspectionReader(readerOptions, async reader => {
    const graph = currentGraph();
    const revision = JSON.stringify([reader.publicationCutoff, graph.fixtureDigest]);
    if (reader.publicationCutoff && previous?.revision === revision) return previous.results;
    const results = await readResults(reader.query, { details: false, graph });
    previous = { revision, results };
    return results;
  });
}
