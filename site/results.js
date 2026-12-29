// Only the public NiceEval inspection CLI runs at build time. Never embed its
// JSON directly: assertion payloads and diagnostics can contain private text.
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { cases } from "../src/cases.ts";
import { graphFlags } from "../src/graph.ts";
import { lui, releases } from "../src/runtime.ts";

// Astro's dev daemon runs in site/ and its static build bundles this module
// into a temporary directory. Use the project root in both execution modes.
const root = existsSync(resolve("niceeval.config.ts")) ? resolve(".") : resolve("..");
const experiments = new Map([
  ...Object.keys(releases).map(v => ["versions/" + v, v]),
  ...Object.keys(releases).map(v => [v, v]), ["lui", "lui"],
]);

function inspect(...args) {
  const result = spawnSync(resolve(root, "node_modules/.bin/niceeval"), ["show", ...args, "--json"], {
    cwd: root, encoding: "utf8", timeout: 60_000, maxBuffer: 32_000_000,
    env: { ...process.env, NICEEVAL_HOME: process.env.NICEEVAL_HOME || resolve(root, ".niceeval-local") },
  });
  if (result.status !== 0) throw new Error("NiceEval inspection failed. Check pnpm run ne show runs locally.");
  let doc;
  try {
    doc = JSON.parse(result.stdout);
  } catch {
    throw new Error("Invalid NiceEval inspection JSON");
  }
  if (doc?.outcome !== "success") throw new Error("NiceEval did not return a successful inspection");
  return doc;
}

const reasons = new Map([
  ["Agent completed the turn", "Codex 未正常完成本轮任务"],
  ["Saturday morning contact and temporary room", "当班人、临时房间或回复格式不符合要求"],
  ["把回滚包放到值班机", "回滚包任务未按最新进展更新"],
  ["给客服发灰度说明", "客服通知任务的状态或优先级不符合要求"],
  ["给客服发灰度说明状态", "客服通知任务的状态不符合要求"],
  ["给客服发灰度说明优先级", "客服通知任务的优先级不符合要求"],
  ["Two pending actions in chronological order under one new heading", "交接清单的层级、顺序、时间或事项不符合要求"],
  ["New tagged research page citing original notes and final decision", "新建研究页的标签、双链引用或最终方案总结不符合要求"],
  ["Exact projected graph including archive and unrelated items", "图谱变更与允许的修改范围不一致"],
]);

function failureReasons(attempt, show) {
  const locator = attempt.publication?.attemptLocator;
  const problems = new Set();
  if (/^@[a-z0-9]+$/i.test(locator)) {
    const { assertions } = show(locator, "assertions");
    for (const assertion of assertions) {
      if (assertion.entry?.decision?.gate !== "failed") continue;
      const label = assertion.display?.label;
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
const phases = new Map([
  ["attempt.setup", "准备运行"], ["attempt.before", "准备运行"], ["sandbox.prepare", "准备沙箱"],
  ["agent.install", "安装 Codex"], ["eval.run", "执行评测"], ["agent.send", "Codex 处理请求"],
  ["verdict.fold", "汇总判分"], ["assertion.evaluate", "汇总判分"],
  ["attempt.teardown", "回收环境"], ["attempt.after", "回收环境"],
]);
function timeline(attempt, show) {
  const locator = attempt.publication?.attemptLocator;
  if (!/^@[a-z0-9]+$/i.test(locator)) return [];
  const { timing } = show(locator, "timing");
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
function commandPreview(item) {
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

function toolCalls(attempt,show) {
  const locator = attempt.publication?.attemptLocator;
  if (attempt.state !== "executed" || !/^@[a-z0-9]+$/i.test(locator)) return [];
  const { conversation } = show(locator, "execution").trace;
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

function projectAttempt(id, attempt, show) {
  const { state, durationMs: time } = attempt;
  const durationMs = time?.state === "available" && Number.isFinite(time.value) && time.value >= 0 ? time.value : null;
  const steps = [];
  let messages = [];
  let verdict = "error";
  if (state === "executed" && attempt.outcome === "completed" && ["passed", "failed"].includes(attempt.verdict)) {
    verdict = attempt.verdict;
    steps.push(...timeline(attempt, show));
    if (verdict === "failed") messages = failureReasons(attempt, show);
  } else if (attempt.verdict === "skipped" || state === "not-dispatched") {
    verdict = "skipped";
    steps.push("本题未执行");
  } else if (["carried", "regraded", "accepted"].includes(state)) {
    verdict = "skipped";
    steps.push("沿用历史记录");
    messages.push("本轮没有独立执行，不纳入排名");
  } else {
    steps.push(...timeline(attempt, show));
    steps.push(state === "interrupted" ? "运行中断" : "没有有效判分");
    messages.push("请在本地检查 NiceEval 运行记录");
  }
  return { id, verdict, durationMs, steps, actions: toolCalls(attempt,show), reasons: messages };
}

function projectRun(summary, show) {
  const { runId: id, experimentId: experiment, state } = summary;
  const version = experiments.get(experiment);
  if (!version || !["completed", "failed", "interrupted"].includes(state)) return;
  if (!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id)) return;
  const { run } = show("run:" + id);
  const { value, plannedAttempts } = run;
  const { adapter, flags, model, reasoningEffort: reasoning } = value.context.execution;
  const expected = version === "lui" ? lui : { ...releases[version], release: version };
  if (value.runId !== id || value.experimentId !== experiment || value.state !== state ||
      adapter?.name !== "codex" || flags?.target !== version || flags.skill !== false ||
      !Object.entries({ ...graphFlags, ...expected }).every(([key, val]) => flags[key] === val)) return;
  if (typeof model !== "string" || !/^[a-z0-9][a-z0-9_.-]{0,95}$/i.test(model) || /^(sk-|gh[pousr]_|github_pat_)/i.test(model) ||
      !["none", "minimal", "low", "medium", "high", "xhigh"].includes(reasoning)) return;
  const prefixes = version === "lui" ? ["pilot/", "native/"] : ["pilot/"];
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
    cases: plannedAttempts.map((a, i) => projectAttempt(ids[i], a, show)),
  };
}

let previous;
export function readResults(show = inspect) {
  if (show === inspect && !existsSync(resolve(root, ".niceeval"))) return [];
  const results = [];
  let revision;
  const pages = new Set();
  let token;
  do {
    if (pages.has(token)) throw new Error("Repeated NiceEval continuation");
    pages.add(token);
    const page = show("runs", "--include-history", ...(token ? ["--continuation", token] : []));
    if (show === inspect && !token && page.publicationCutoff) {
      revision = JSON.stringify(page.publicationCutoff);
      if (revision === previous?.revision) return previous.results;
    }
    for (const summary of page.runs) {
      const result = projectRun(summary, show);
      if (result) results.push(result);
    }
    token = page.continuation;
  } while (token);
  if (revision) previous = { revision, results };
  return results;
}
