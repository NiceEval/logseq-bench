// Only these public labels can leave the Inspection host. Activity IDs,
// commands and telemetry counters stay on the host.
const labels = new Map([
  ["sandbox.create", "创建沙箱"], ["telemetry.configure", "配置遥测"],
  ["agent.install", "安装 Codex"], ["workspace.baseline", "记录工作区基线"],
  ["agent.before", "初始化 Codex"], ["workspace.diff", "检查工作区改动"],
  ["workspace.diff.export", "导出改动"], ["telemetry.collect", "收集遥测"],
  ["telemetry.settle", "等待遥测完成"], ["agent.after", "释放 Agent 资源"],
  ["sandbox.stop", "销毁沙箱"], ["sandbox.cleanup", "清理沙箱"],
]);

export async function readTiming(query, locator) {
  const activities = [];
  const seen = new Set();
  let continuation;
  do {
    const { timing } = await query.inspect({
      kind: "attempt.timing", locator, ...(continuation ? { continuation } : {}),
    });
    activities.push(...timing.activities);
    continuation = timing.continuation;
    if ((timing.hasMore && !continuation) || seen.has(continuation)) {
      throw new Error("Incomplete NiceEval timing pagination");
    }
    seen.add(continuation);
  } while (continuation);
  return activities;
}

export function projectTiming(activities, phases) {
  const rows = activities.filter(a => phases.has(a.phase) && Number.isFinite(a.startOffsetMs) &&
    a.startOffsetMs >= 0 && Number.isFinite(a.durationMs) && a.durationMs >= 0)
    .sort((a,b) => a.startOffsetMs - b.startOffsetMs || a.sequence - b.sequence);
  const indices = new Map(rows.map((a,i) => [a.activityId, i]));
  let step = 0, turn = 0;
  return rows.map((a,i) => {
    const index = a.parentActivityId ? indices.get(a.parentActivityId) : undefined;
    const parent = index < i ? index : undefined;
    const kind = a.phase === "agent.send" ? "agent" : a.phase === "eval.run" ? "eval" :
      ["attempt.after", "attempt.teardown", "assertion.evaluate", "verdict.fold"].includes(a.phase) ? "finish" : "prepare";
    let name = labels.get(a.label) ?? phases.get(a.phase);
    if (kind === "agent") name = "Codex 第 " + (++turn) + " 轮";
    if (a.phase === "sandbox.prepare" && parent != null) name = "沙箱步骤 " + (++step);
    if (a.label?.startsWith("telemetry.read.")) name = "读取遥测";
    if (a.label?.startsWith("telemetry.decode.")) name = "解析遥测";
    if (a.label?.startsWith("telemetry.map.")) name = "汇总遥测";
    return { kind, name, parent, start: a.startOffsetMs, duration: a.durationMs, completed: a.outcome === "completed" };
  });
}
