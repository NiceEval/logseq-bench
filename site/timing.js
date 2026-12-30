import { projectPublicTiming, summarizeAttemptTimingBreakdown } from "niceeval/inspection";

// Map NiceEval's closed English public timing labels to Chinese display names for the UI.
const zhTimingLabels = new Map([
  ["Queue sandbox", "排队沙箱"],
  ["Create sandbox", "创建沙箱"],
  ["Prepare sandbox", "准备沙箱"],
  ["Prepare eval sandbox", "准备评测沙箱"],
  ["Prepare group sandbox", "准备分组沙箱"],
  ["Prepare experiment sandbox", "准备实验沙箱"],
  ["Setup sandbox", "准备沙箱"],
  ["Configure telemetry", "配置遥测"],
  ["Install agent", "安装 Codex"],
  ["Verify agent", "校验 Codex"],
  ["Initialize agent", "初始化 Codex"],
  ["Capture workspace baseline", "记录工作区基线"],
  ["Setup attempt", "准备运行"],
  ["Run eval", "执行评测"],
  ["Agent turn", "Codex 处理请求"],
  ["Evaluate assertions", "汇总判分"],
  ["Fold verdict", "汇总判分"],
  ["Evaluate judge", "裁判评审"],
  ["Judge request", "裁判请求"],
  ["Diff workspace", "检查工作区改动"],
  ["Export workspace diff", "导出改动"],
  ["Collect telemetry", "收集遥测"],
  ["Settle telemetry", "等待遥测完成"],
  ["Read telemetry", "读取遥测"],
  ["Decode telemetry", "解析遥测"],
  ["Map telemetry", "汇总遥测"],
  ["Teardown agent", "释放 Agent 资源"],
  ["Teardown sandbox", "回收环境"],
  ["Stop sandbox", "销毁沙箱"],
  ["Cleanup sandbox", "清理沙箱"],
  ["Suspend sandbox", "挂起沙箱"],
  ["Teardown attempt", "回收环境"],
]);

function localizePublicTimingLabel(label, kind) {
  const mapped = zhTimingLabels.get(label);
  if (mapped) return mapped;
  const stepMatch = /^Sandbox step (\d+)$/.exec(label);
  if (stepMatch) return "沙箱步骤 " + stepMatch[1];
  if (/^Agent turn \d+$/.test(label) || /^Session \d+ turn \d+$/.test(label)) return "Codex 处理请求";
  return kind === "agent" ? "Codex 处理请求" : kind === "eval" ? "执行评测" : kind === "finish" ? "回收环境" : "准备运行";
}

export function timingSplitFromBreakdown(breakdown) {
  if (!breakdown || !(breakdown.agentMs > 0) || !Number.isFinite(breakdown.prepareMs)) return null;
  return { agentMs: breakdown.agentMs, prepareMs: breakdown.prepareMs };
}

export function summarizeTiming(activities) {
  return timingSplitFromBreakdown(summarizeAttemptTimingBreakdown(activities));
}

export function projectTiming(activities, phases) {
  const filtered = phases ? activities.filter(a => phases.has(a.phase)) : activities;
  return projectPublicTiming(filtered).map(span => ({
    kind: span.kind,
    name: localizePublicTimingLabel(span.label, span.kind),
    parent: span.parent,
    start: span.startOffsetMs,
    duration: span.durationMs,
    completed: span.completed,
  }));
}
