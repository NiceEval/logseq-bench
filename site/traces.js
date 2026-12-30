import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { projectPublicAttempt } from "niceeval/inspection";
import { withInspectionReader } from "niceeval/inspection/host";
import { projectTiming, timingSplitFromBreakdown } from "./timing.js";
import { timingSplit } from "./src/components/timing-model.ts";
import { redactTraceText, traceRedactionOptions } from "./redact.js";
import { graphFlags } from "../src/graph.ts";
import { pilotCases as cases } from "../src/pilot-cases.ts";
import { eligibleVersion, phases, readerOptions, root, hasRecord, currentGraph, listSummaries } from "./results.js";

function clipText(value, max = 260) {
  const clean = redactTraceText(String(value ?? "").trim());
  if (!clean) return undefined;
  return clean.length > max ? clean.slice(0, max - 1) + "…" : clean;
}

function toUiCheck(assertion, rawItem, index) {
  const label = assertion.label.trim();
  const name = label === "turn succeeded" ? "Agent 完成请求" : (label || "检查项 " + (index + 1));
  const { gate, result, earned, points } = assertion;
  let state = "unknown";
  if (gate === "failed") {
    state = "failed";
  } else if (points !== null && points > 0 && earned !== null) {
    state = earned >= points ? "passed" : earned > 0 ? "partial" : "failed";
  } else if (gate === "satisfied" || result === "matched") {
    state = "passed";
  } else if (result === "mismatched") {
    state = "failed";
  }
  const scored = points !== null && points > 0 ? { earned, points } : {};
  const gated = gate === "satisfied" || gate === "failed" ? { gate: true } : {};
  const zeroed = gate === "failed" ? { zeroed: true } : {};
  const rawItems = Array.isArray(rawItem?.items) ? rawItem.items.map(item => ({
    passed: Boolean(item.passed),
    point: redactTraceText(String(item.point ?? "").trim()),
    ...(Number.isFinite(item.weight) && item.weight > 0 ? { weight: item.weight } : {}),
    ...(typeof item.rationale === "string" && item.rationale.trim()
      ? { rationale: redactTraceText(item.rationale.trim()) } : {}),
  })).filter(item => item.point) : [];
  const items = rawItems.length ? rawItems : undefined;
  const rationaleText = typeof assertion.rationale === "string" && assertion.rationale.trim()
    ? assertion.rationale.trim() : undefined;
  const rationale = items && rationaleText && /^\d+\/\d+\s+criteria satisfied/i.test(rationaleText)
    ? undefined : rationaleText;
  const rawMismatch = rawItem?.mismatch;
  const mismatch = rawMismatch && typeof rawMismatch === "object" ? {
    ...(rawMismatch.expected ? { expected: clipText(rawMismatch.expected) } : {}),
    ...(rawMismatch.received ? { received: clipText(rawMismatch.received) } : {}),
    ...(rawMismatch.detail ? { detail: clipText(rawMismatch.detail) } : {}),
  } : undefined;
  const hasMismatch = mismatch && (mismatch.expected || mismatch.received || mismatch.detail);
  return {
    name, state, ...scored, ...gated, ...zeroed,
    ...(rationale ? { rationale } : {}),
    ...(items ? { items } : {}),
    ...(hasMismatch ? { mismatch } : {}),
  };
}

function fieldMap(node) {
  const map = new Map();
  if (node?.observed?.kind !== "fields" || !Array.isArray(node.observed.fields)) return map;
  for (const field of node.observed.fields) {
    if (typeof field?.label === "string" && field.value?.kind === "value") {
      map.set(field.label, field.value.value);
    }
  }
  return map;
}

function extractChecklistItems(entry) {
  const audit = entry?.scoreMatchAudit?.audit;
  if (!audit) return undefined;
  let criteria = [];
  try {
    const parsed = JSON.parse(audit.definition?.config ?? "{}");
    if (Array.isArray(parsed?.definition?.criteria)) criteria = parsed.definition.criteria;
  } catch {
    return undefined;
  }
  if (!criteria.length) return undefined;
  const results = [];
  for (const call of audit.calls ?? []) {
    if (call?.state !== "admitted" || call.result?.state !== "completed") continue;
    try {
      const output = JSON.parse(call.result.output ?? "{}");
      if (!Array.isArray(output?.items)) continue;
      for (const item of output.items) {
        const idx = Number(item?.id) - 1;
        const criterion = Number.isInteger(idx) ? criteria[idx] : undefined;
        const point = typeof criterion?.point === "string" ? criterion.point.trim() : "";
        if (!point) continue;
        results.push({
          passed: item.choice === "satisfied",
          point: redactTraceText(point),
          ...(Number.isFinite(criterion?.weight) && criterion.weight > 0 ? { weight: criterion.weight } : {}),
          ...(typeof item.rationale === "string" && item.rationale.trim()
            ? { rationale: redactTraceText(item.rationale.trim()) } : {}),
        });
      }
    } catch {
      continue;
    }
  }
  return results.length ? results : undefined;
}

function extractMismatch(check) {
  const diag = (check?.children ?? []).find(child => child?.label === "diagnostic");
  if (!diag) return undefined;
  const fields = fieldMap(diag);
  const expected = fields.get("expected");
  const received = fields.get("received");
  const message = fields.get("message");
  const out = {};
  if (expected != null && String(expected).trim()) out.expected = clipText(expected);
  if (received != null && String(received).trim()) out.received = clipText(received);
  if (!out.expected && !out.received && typeof message === "string" && message.trim()) {
    out.detail = clipText(message);
  }
  return out.expected || out.received || out.detail ? out : undefined;
}

function normalizeRawAssertion(item, index) {
  const rawLabel = item.label ?? item.check?.label ?? item.display?.label ?? "";
  const gate = item.gate ?? item.entry?.decision?.gate ?? "not-gate";
  const result = item.result ?? item.entry?.decision?.result ?? "unknown";
  const contribution = item.entry?.contribution;
  const earned = typeof item.earned === "number" ? item.earned
    : contribution && typeof contribution.earned === "number" ? contribution.earned : null;
  const points = typeof item.points === "number" ? item.points
    : contribution && typeof contribution.points === "number" ? contribution.points : null;
  return {
    rawLabel,
    items: item.items,
    mismatch: item.mismatch,
    assertion: {
      entryId: item.entryId ?? `check-${index}`,
      groupPath: item.groupPath ?? [],
      label: typeof rawLabel === "string" ? rawLabel : "",
      gate,
      result,
      reason: item.reason ?? null,
      earned,
      points,
      state: item.state ?? contribution?.state ?? "unknown",
      rationale: item.rationale ?? item.entry?.detail?.rationale?.value ?? null,
      citations: item.citations ?? [],
      observedSummary: item.observedSummary ?? null,
    },
  };
}

function normalizeTraceItem(item, index) {
  const base = {
    itemId: item.itemId ?? `item-${index}`,
    kind: item.kind,
    turnId: item.turnId ?? null,
    sequence: item.sequence,
    truncated: Boolean(item.truncated ?? item.inputTruncated ?? item.outputTruncated ?? item.textTruncated),
  };
  if (item.kind === "tool-call") {
    return {
      ...base,
      tool: item.tool,
      toolOccurrenceId: item.toolOccurrenceId ?? null,
      inputPreview: item.inputPreview ?? (typeof item.input === "string" ? item.input : undefined),
    };
  }
  if (item.kind === "tool-result") {
    return {
      ...base,
      toolOccurrenceId: item.toolOccurrenceId ?? null,
      outcome: item.outcome,
      outputPreview: item.outputPreview ?? (typeof item.output === "string" ? item.output : undefined),
    };
  }
  return {
    ...base,
    role: item.role,
    text: item.text,
  };
}

function adaptProjection(projected, rawAssertions, activities) {
  const calls = projected.calls.map(call => ({
    ...(call.shell
      ? {
          tool: "shell",
          command: call.shell.command,
          ...(Number.isSafeInteger(call.shell.exitCode) ? { exitCode: call.shell.exitCode } : {}),
          output: call.shell.output ?? null,
        }
      : {}),
    state: call.state === "completed" ? "completed" : call.state === "failed" ? "failed" : "unknown",
    turn: call.turn,
    resultSequence: call.resultSequence,
    outputLength: call.outputLength,
    outputTruncated: call.outputTruncated,
    sequence: call.sequence,
    truncated: call.truncated,
  }));
  const messages = projected.messages.map(msg =>
    msg.role === "user"
      ? {
          sequence: msg.sequence,
          turn: msg.turn,
          role: "user",
          prompt: msg.text.length > 0 ? msg.text : null,
          ...(msg.truncated ? { truncated: true } : {}),
        }
      : {
          sequence: msg.sequence,
          turn: msg.turn,
          role: "assistant",
          text: msg.text,
          truncated: msg.truncated,
        },
  );
  const checks = projected.assertions.map((assertion, index) =>
    toUiCheck(assertion, rawAssertions[index], index),
  );
  return {
    messages,
    calls,
    truncated: projected.truncated,
    checks,
    spans: projectTiming(activities, phases),
  };
}

export function projectTrace(conversation, assertions, activities) {
  const rawItems = conversation?.items ?? [];
  const rawTurns = conversation?.turns ?? [];
  const normalizedAssertions = assertions.map(normalizeRawAssertion);
  const syntheticDetail = {
    locator: "",
    evalId: "",
    experimentId: "",
    runId: "",
    model: null,
    verdict: "unknown",
    outcome: "unknown",
    score: { earned: null, rawEarned: null, zeroedByGate: false, possible: null, state: "unknown" },
    costUSD: null,
    durationMs: null,
    tokens: { input: null, output: null, requests: null },
    agentInstall: null,
    diagnostics: [],
    notes: [],
    assertions: normalizedAssertions.map(a => a.assertion),
    trace: {
      turnCount: rawTurns.length,
      totalItemCount: rawItems.length + (conversation?.omittedItemCount ?? 0),
      omittedItemCount: conversation?.omittedItemCount ?? (conversation?.itemsTruncated ? 1 : 0),
      turns: rawTurns.map((t, index) => ({
        turnId: t.turnId,
        sequence: t.sequence ?? index + 1,
        outcome: t.outcome ?? "completed",
      })),
      items: rawItems.map(normalizeTraceItem),
      otlpEventCount: 0,
    },
    timing: { totalActivityCount: activities.length, activities },
    diff: { state: "unavailable", totalFiles: 0, files: [] },
  };
  const projected = projectPublicAttempt(syntheticDetail, { redaction: traceRedactionOptions });
  return adaptProjection(projected, normalizedAssertions, activities);
}

export async function loadDetail(reader, locator) {
  const detail = await reader.readAttemptDetail(locator, {
    expandTruncatedTrace: true,
    maxTraceItems: Number.MAX_SAFE_INTEGER,
    maxTextChars: Number.MAX_SAFE_INTEGER,
    maxToolPreviewChars: Number.MAX_SAFE_INTEGER,
    maxTimingActivities: Number.MAX_SAFE_INTEGER,
    maxInlinedDiffFiles: 0,
  });
  if (Number.isFinite(detail.timing.totalActivityCount) &&
      detail.timing.totalActivityCount > detail.timing.activities.length) {
    throw new Error("Incomplete NiceEval timing pagination");
  }
  const projected = projectTrace(detail.trace, detail.assertions, detail.timing.activities);
  if (typeof reader.query?.inspect === "function" && detail.assertions.length) {
    await Promise.all(detail.assertions.map(async (raw, index) => {
      const check = projected.checks[index];
      if (!check || !raw?.entryId) return;
      const isChecklist = typeof check.rationale === "string" && /^\d+\/\d+\s+criteria satisfied/i.test(check.rationale);
      const isFailedDet = !check.rationale && (check.state === "failed" || check.zeroed);
      if (!isChecklist && !isFailedDet) return;
      try {
        const res = await reader.query.inspect({ kind: "attempt.assertion.detail", locator, entryId: raw.entryId });
        if (isChecklist) {
          const items = extractChecklistItems(res?.assertion?.entry);
          if (items) {
            check.items = items;
            delete check.rationale;
          }
        }
        if (isFailedDet) {
          const mismatch = extractMismatch(res?.assertion?.check);
          if (mismatch) check.mismatch = mismatch;
        }
      } catch {
        // Older or mock readers may not serve assertion detail; keep base projection.
      }
    }));
  }
  return projected;
}

function firstUserPrompt(detail) {
  return detail?.messages?.find(m => m.role === "user" && typeof m.prompt === "string" && m.prompt.length > 0)?.prompt ?? null;
}

export async function collectTraces(reader, graph = graphFlags, build = false) {
  const records = [];
  // run.list selects the latest plan before pagination. Only open pilot runs.
  for (const header of await listSummaries(reader.query)) {
    if (!header.experimentId.startsWith("pilot/") || !header.coverage.published) continue;
    const run = await reader.readRunSnapshot(header.runId);
    const version = eligibleVersion(run, graph);
    if (!version || run.experimentId !== header.experimentId) continue;
    const { cells, evals } = run;
    for (const cell of cells) {
      const { locator, evalId, attemptOrdinal } = cell;
      const task = evalId.split("/")[1];
      if (!cases.includes(task) || evalId !== "pilot/" + task ||
          !["executed", "carried", "regraded"].includes(cell.action) || !locator) continue;
      const verdict = cell.outcome === "completed" && ["scored", "passed", "failed"].includes(cell.verdict)
        ? cell.verdict : "error";
      const scoreFields = verdict === "scored" ? {
        earned: Number.isFinite(cell.scoreEarned) ? cell.scoreEarned : null,
        rawEarned: Number.isFinite(cell.rawScoreEarned) ? cell.rawScoreEarned : null,
        possible: Number.isFinite(cell.scoreMax) ? cell.scoreMax : null,
        zeroedByGate: Boolean(cell.zeroedByGate),
      } : {};
      const timing = timingSplitFromBreakdown(cell.timingBreakdown);
      const timingFields = timing ? { agentMs: timing.agentMs, prepareMs: timing.prepareMs } : {};
      const detail = build ? await loadDetail(reader, locator) : null;
      const rawDescription = evals?.[evalId]?.description;
      const description = typeof rawDescription === "string" && rawDescription.trim()
        ? redactTraceText(rawDescription.trim()) : null;
      const cellPrompt = typeof cell.firstUserPrompt === "string" && cell.firstUserPrompt.trim()
        ? redactTraceText(cell.firstUserPrompt.trim()) : null;
      const prompt = firstUserPrompt(detail) ?? cellPrompt;
      const summary = {
        key: [run.runId, task, attemptOrdinal].join("-"), run: run.runId, task, version,
        ordinal: attemptOrdinal, date: run.completedAt ?? run.startedAt,
        state: run.state, experiment: run.experimentId,
        model: run.model, reasoning: run.reasoningEffort,
        verdict, ...scoreFields, ...timingFields,
        ...(cell.action !== "executed" ? { carried: true, action: cell.action } : {}),
        ...(prompt ? { prompt } : {}),
        ...(description ? { description } : {}),
        duration: cell.durationMs, cost: cell.costUSD,
        tokens: cell.inputTokens == null && cell.outputTokens == null ? null : (cell.inputTokens ?? 0) + (cell.outputTokens ?? 0),
      };
      records.push({ summary, locator, detail });
    }
  }
  records.sort((a, b) => Date.parse(b.summary.date) - Date.parse(a.summary.date) || b.summary.ordinal - a.summary.ordinal);
  return records;
}

// 公开摘要附带首轮题面与拆分耗时；优先沿用单元格汇总，旧快照回退轨迹明细推导
export function publicSummary({ summary, detail }) {
  const prompt = summary?.prompt ?? firstUserPrompt(detail);
  const needsTiming = !(Number.isFinite(summary?.agentMs) && Number.isFinite(summary?.prepareMs));
  const split = needsTiming ? timingSplit(detail?.spans) : null;
  const hasSplit = Boolean(split && Number.isFinite(split.agentMs) && Number.isFinite(split.prepareMs));
  if (!hasSplit && prompt === (summary?.prompt ?? null)) return summary;
  return {
    ...summary,
    ...(prompt ? { prompt } : {}),
    ...(hasSplit ? { agentMs: split.agentMs, prepareMs: split.prepareMs } : {}),
  };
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
      reader => loadDetail(reader, record.locator));
  }
  return record.detail;
}
