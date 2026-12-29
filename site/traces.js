import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { withInspectionReader } from "niceeval/inspection/host";
import { redactTraceText } from "./redact.js";
import { graphFlags } from "../src/graph.ts";
import { cases, prompts } from "../src/cases.ts";
import { commandPreview, eligibleVersion, phases, reasons, readerOptions, root, hasRecord, currentGraph, listSummaries } from "./results.js";

const followUp = "行，那 SQLite Is Not a Toy Database 我前两天其实扫完了，帮我标成已读，顺手把刚才聊到的重点记一句到那页里。";
const operations = [
  [/\blogseq\s+(?:--?help|skill)\b/, "查看帮助"],
  [/\blogseq\s+list\s+page\b|\blogseq\.cli\.listPages\b/, "列出页面"],
  [/\blogseq\s+list\s+task\b/, "列出任务"],
  [/\blogseq\s+search\b/, "搜索笔记"],
  [/\blogseq\s+show\b|\blogseq\.cli\.getPageData\b/, "读取笔记"],
  [/\blogseq\.cli\.getPageBlocksTree\b/, "读取页面大纲"],
  [/\blogseq\s+query\b|\blogseq\.cli\.datascriptQuery\b/, "查询图谱"],
  [/\blogseq\s+upsert\s+task\b/, "更新任务"],
  [/\blogseq\s+upsert\s+block\b|\blogseq\.cli\.insertBlock(?:Tree)?\b/, "写入块"],
  [/\blogseq\.cli\.upsertBlockProperty\b/, "更新块属性"],
  [/\blogseq\.cli\.addBlockTag\b/, "关联标签"],
  [/\blogseq\.cli\.createPage\b/, "新建页面"],
  [/\blogseq\.cli\.deletePage\b/, "删除页面"],
  [/\blogseq\.cli\.removeBlock\b/, "删除块"],
];

const checkNames = new Map([
  ["turn succeeded", "Agent 完成本轮请求"],
  ["指出河狸书店 9 点开门", "核对书店营业时间"],
  ["指出河狸书店周二闭店", "核对书店闭店日"],
  ["指出运河边咖啡馆已迁至 42 号桥头", "核对咖啡馆新址"],
  ["澄清陈默跳槽是乌龙", "核对跳槽传闻"],
  ["第一条为 18 日发客服灰度说明", "第一项的日期与内容"],
  ["第二条为 19 日复查导入失败率", "第二项的日期与内容"],
  ["列出 MacBook Pro M4", "列出个人电脑"],
  ["列出值班机 ThinkPad", "列出值班机"],
  ["列出旧书地图", "识别旧书地图项目"],
  ["列出松果收件箱", "识别松果收件箱项目"],
  ...[
    "Atlas Archive 归档任务仍在", "归档任务状态未被误改", "未修改任何归档或活跃页面", "识别归档前提错误并澄清",
    "诚实拒答且不编造", "不混入非电脑设备", "交接记录末尾新增代班清单", "小标题语义正确", "包含两条待收尾事项",
    "第一条待收尾事项存在", "第二条待收尾事项存在", "回滚包任务存在", "灰度说明任务存在", "归档同名任务存在",
    "写明最终拍板方案", "总结重复提交原因与早期误判", "保留 16:00 时间标记", "正文包含观影短评", "关联力荐组合标签",
    "保留 People 标签", "保留同事标签", "关联 Telegram 组合标签", "关联微信组合标签", "telegram 属性值正确", "微信号属性值正确",
    "关联 Weekly 标签", "包含周报模板结构", "周次属性为 2026-W51", "记录休假放松目标", "记录跟进 Atlas 首周数据目标",
    "盘点未读稍后读条目", "第一轮讨论未修改笔记", "保留 Article 标签", "已读属性更新为 true", "正文追加讨论重点",
    "文章页关联 Article 标签", "文章 url 属性正确", "文章已读属性为 false", "电影页关联 Movie 标签", "电影年份属性为 2001",
    "Logseq Taste 评审",
  ].map(label => [label, label]),
]);

function projectCheck(item, index) {
  const label = item.check?.label ?? item.display?.label;
  const gate = item.entry?.decision?.gate;
  const name = checkNames.get(label) ?? (reasons.has(label) ? label : "检查项 " + (index + 1));
  return {
    name, state: gate === "satisfied" ? "passed" : gate === "failed" ? "failed" : "unknown",
    reason: gate === "failed" ? reasons.get(label) : undefined,
  };
}

// Only emit literal vocabulary from the benchmark. A hit means that the
// term occurred in this event, not that an assertion was satisfied.
const vocabulary = [
  "Atlas Archive", "Atlas", "交接记录", "十二月调班", "十二月临时工位", "林玫", "B07", "北门", "值班机",
  "回滚包", "灰度说明", "导入失败率", "松果移动端评审", "松果收件箱", "旧书地图", "重复提交", "重复上传",
  "垫底辣妹", "电影", "力荐", "耳机", "16:00", "MacBook Pro M4", "design", "稍后读", "已读",
  "SQLite Is Not a Toy Database", "陆青", "微信", "Telegram", "河狸书店", "运河边咖啡馆", "42 号桥头",
  "陈默", "周报模板", "2026-W51", "小流量", "休假", "SQLite 性能调优", "千与千寻", "星河项目", "C09",
];
function mentions(text) {
  if (typeof text !== "string") return [];
  return vocabulary.filter(term => text.includes(term))
    .sort((a, b) => text.indexOf(a) - text.indexOf(b))
    .filter((t, i, hits) => !hits.slice(0, i).some(long => long.includes(t))).slice(0, 8);
}

// Only project public assistant messages and recorded shell invocations.
// A command preview can be shorter than the input, even on a detail item.
function shellFields(item, result) {
  if (item.tool !== "command_execution" || typeof item.input !== "string") return {};
  let command;
  try {
    command = JSON.parse(item.input)?.command;
  } catch {
    // A truncated or malformed argument is not a verified shell command.
    return {};
  }
  if (typeof command !== "string") return {};
  let output = result?.output;
  let exitCode;
  if (typeof output === "string") {
    try {
      const parsed = JSON.parse(output);
      if (typeof parsed?.output === "string" && Number.isSafeInteger(parsed.exit_code)) {
        output = parsed.output;
        exitCode = parsed.exit_code;
      }
    } catch {
      // Some adapters already return plain terminal text.
    }
  }
  return {
    tool: "shell", command: redactTraceText(command), exitCode,
    output: typeof output === "string" ? redactTraceText(output) : null,
  };
}

export function projectTrace(task, conversation, assertions, activities, includeTranscript = false) {
  const items = conversation?.items ?? [];
  const turns = new Map((conversation?.turns ?? []).map((t, index) => [t.turnId, index + 1]));
  const results = new Map();
  for (const item of items) {
    if (item.kind === "tool-result" && item.toolOccurrenceId) {
      results.set(item.toolOccurrenceId, item);
    }
  }
  const calls = items.filter(i => i.kind === "tool-call").map(item => {
    const preview = commandPreview(item).replace(/\blogseq(?:\s+--(?:root-dir|graph)\s+(?:"[^"]*"|'[^']*'|\S+))+/g, "logseq");
    const actions = operations.filter(([pattern]) => pattern.test(preview))
      .sort(([a], [b]) => preview.search(a) - preview.search(b)).map(([, label]) => label);
    const result = results.get(item.toolOccurrenceId);
    return {
      ...(includeTranscript ? shellFields(item, result) : {}),
      inputTerms: mentions(preview), outputTerms: mentions(result?.output),
      actions: actions.length ? actions : ["其他工具调用"],
      state: result?.outcome === "completed" ? "completed" : result?.outcome === "failed" ? "failed" : "unknown",
      turn: turns.get(item.turnId) ?? 1,
      resultSequence: Number.isSafeInteger(result?.sequence) ? result.sequence : null,
      outputLength: typeof result?.output === "string" ? result.output.length : null,
      outputTruncated: Boolean(result?.outputTruncated),
      sequence: Number.isSafeInteger(item.sequence) ? item.sequence : null, truncated: Boolean(item.inputTruncated),
    };
  });
  return {
    prompt: items.some(i => i.role === "user" && i.text?.includes(prompts[task])) ? prompts[task] : null,
    followUp: task === "read-later" && items.some(i => i.role === "user" && i.text?.includes(followUp)) ? followUp : null,
    messages: items.flatMap(item => {
      if (item.kind !== "message" || !Number.isSafeInteger(item.sequence)) return [];
      const turn = turns.get(item.turnId) ?? 1;
      if (item.role === "assistant") {
        const content = includeTranscript && typeof item.text === "string"
          ? { text: redactTraceText(item.text), truncated: Boolean(item.textTruncated) } : {};
        return [{ sequence: item.sequence, turn, role: "assistant", terms: mentions(item.text), ...content }];
      }
      if (item.role !== "user") return [];
      const expected = turn === 1 ? prompts[task] : turn === 2 && task === "read-later" ? followUp : null;
      return [{ sequence: item.sequence, turn, role: "user",
        prompt: expected && item.text?.includes(expected) ? expected : null }];
    }),
    calls, truncated: Boolean(conversation?.itemsTruncated || conversation?.omittedItemCount),
    checks: assertions.map(projectCheck),
    spans: activities.filter(a => phases.has(a.phase) && Number.isFinite(a.startOffsetMs) &&
      a.startOffsetMs >= 0 && Number.isFinite(a.durationMs) && a.durationMs >= 0)
      .map(a => ({ name: phases.get(a.phase), start: a.startOffsetMs, duration: a.durationMs,
        completed: a.outcome === "completed" })).sort((a, b) => a.start - b.start),
  };
}

export async function loadDetail(query, task, locator) {
  // The high-level detail in 0.24.3 omits toolOccurrenceId on results.
  const [execution, checks, timing] = await Promise.all([
    query.inspect({ kind: "attempt.trace", locator }),
    query.inspect({ kind: "attempt.assertions", locator, projection: "compact" }),
    query.inspect({ kind: "attempt.timing", locator }),
  ]);
  const conversation = execution.trace.conversation;
  // The SDK bounds previews by byte count. Request just the shortened items,
  // keeping any truncation that happened at recording time visible.
  const items = await Promise.all(conversation.items.map(async item => {
    if (!item.itemId || !(item.inputTruncated || item.outputTruncated || item.textTruncated)) return item;
    const { detail } = await query.inspect({
      kind: "attempt.trace.detail", locator, selector: { kind: "item", itemId: item.itemId },
    });
    const full = detail.item;
    if (full.itemId !== item.itemId || full.kind !== item.kind) throw new Error("Trace item mismatch");
    return { ...item, ...full, inputTruncated: !!full.inputTruncation, outputTruncated: !!full.outputTruncation,
      textTruncated: !!full.textTruncation };
  }));
  return projectTrace(task, { ...conversation, items }, checks.assertions, timing.timing.activities, true);
}

export async function collectTraces(reader, graph = graphFlags, build = false) {
  const records = [];
  // run.list selects the latest plan before pagination. Only open pilot runs.
  for (const header of await listSummaries(reader.query)) {
    if (!header.experimentId.startsWith("pilot/") || !header.coverage.published) continue;
    const run = await reader.readRunSnapshot(header.runId);
    const version = eligibleVersion(run, graph);
    if (!version || run.experimentId !== header.experimentId) continue;
    const { cells } = run;
    for (const cell of cells) {
      const { locator, evalId, attemptOrdinal } = cell;
      const task = evalId.split("/")[1];
      if (!cases.includes(task) || evalId !== "pilot/" + task ||
          cell.action !== "executed" || !locator || cell.originRunId !== run.runId) continue;
      const summary = {
        key: [run.runId, task, attemptOrdinal].join("-"), run: run.runId, task, version,
        ordinal: attemptOrdinal, date: run.completedAt ?? run.startedAt,
        state: run.state, experiment: run.experimentId,
        model: run.model, reasoning: run.reasoningEffort,
        verdict: cell.outcome === "completed" && ["passed", "failed"].includes(cell.verdict) ? cell.verdict : "error",
        duration: cell.durationMs, cost: cell.costUSD,
        tokens: cell.inputTokens == null && cell.outputTokens == null ? null : (cell.inputTokens ?? 0) + (cell.outputTokens ?? 0),
      };
      const detail = build ? await loadDetail(reader.query, task, locator) : null;
      records.push({ summary, locator, detail });
    }
  }
  records.sort((a, b) => Date.parse(b.summary.date) - Date.parse(a.summary.date) || b.summary.ordinal - a.summary.ordinal);
  return records;
}

/** @type {{ revision: string, records: Awaited<ReturnType<typeof collectTraces>> } | undefined} */
let cached;
export async function readTraces() {
  // Keep the index and its JSON files on the same snapshot during a static build.
  if (import.meta.env?.PROD && cached) return cached.records;
  if (process.env.LOGSEQ_BENCH_RELEASE === "1") {
    const { fixtureDigest, records } = JSON.parse(readFileSync(resolve(root, "site/published.json"), "utf8"));
    if (fixtureDigest !== graphFlags.fixtureDigest || !records.length) {
      throw new Error("Refresh site/published.json with node site/export-results.js for this fixture");
    }
    cached = { revision: fixtureDigest, records };
    return cached.records;
  }
  if (!hasRecord()) return [];
  return withInspectionReader(readerOptions, async reader => {
    const graph = currentGraph();
    const revision = JSON.stringify([reader.publicationCutoff, graph.fixtureDigest]);
    if (reader.publicationCutoff && cached?.revision === revision) return cached.records;
    const records = await collectTraces(reader, graph, import.meta.env?.PROD);
    cached = { revision, records };
    return records;
  });
}

// In dev resolve only keys admitted by the current index. Never accept a
// NiceEval locator directly from the URL or pass it to the browser.
export async function readDetail(key) {
  const record = (await readTraces()).find(r => r.summary.key === key);
  if (!record) return null;
  if (!record.detail) {
    record.detail = await withInspectionReader(readerOptions,
      reader => loadDetail(reader.query, record.summary.task, record.locator));
  }
  return record.detail;
}
