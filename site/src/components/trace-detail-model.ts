// 轨迹详情的纯计算部分，与 React 组件分开，便于在 Node 测试中直接校验。
import { formatScore } from "../../score-view.js";

export type CheckState = "passed" | "partial" | "failed" | "unknown";
export type CheckItem = {
  passed: boolean; point: string; weight?: number; rationale?: string;
};
export type CheckMismatch = {
  expected?: string; received?: string; detail?: string;
};
export type Check = {
  state: CheckState; name: string; reason?: string; rationale?: string;
  items?: CheckItem[]; mismatch?: CheckMismatch;
  earned?: number | null; points?: number; gate?: boolean; zeroed?: boolean;
};
export type Message = {
  sequence: number; turn?: number; role: "user" | "assistant"; prompt?: string | null;
  text?: string; truncated?: boolean;
};

export const checkStates: Record<CheckState, readonly [string, string]> = {
  passed: ["✓", "通过"], partial: ["◐", "部分得分"], failed: ["×", "未通过"], unknown: ["?", "未知"],
};

// 多轮对话才标注轮次，单轮保持「用户」
export function userLabel(messages: Message[], message: Message) {
  const multiTurn = messages.filter(m => m.role === "user").length > 1;
  return multiTurn ? "第 " + (message.turn ?? 1) + " 轮 · 用户" : "用户";
}

// 单项得分文案；旧版通过制检查项没有分值时返回 null
export function checkScore(check: Check) {
  if (check.points == null) return null;
  return formatScore(check.earned ?? 0) + " / " + formatScore(check.points) + " 分";
}

// 只有计分题才展示红线标记；旧版通过制的检查项全是硬性条件，不重复标注
export function checkBadge(check: Check, scored: boolean) {
  if (!scored) return null;
  if (check.zeroed) return "红线归零";
  return check.gate ? "红线" : null;
}

// 判分依据汇总：旧版按状态统计全部检查项；计分题只统计有分值的项，红线项单独计数
export function summarizeChecks(checks: Check[]) {
  const weighted = checks.filter(c => c.points != null);
  const counts = { passed: 0, partial: 0, failed: 0, unknown: 0 };
  for (const check of weighted.length ? weighted : checks) counts[check.state] += 1;
  if (!weighted.length) return { scored: false as const, counts };
  const earned = weighted.reduce((sum, c) => sum + (c.earned ?? 0), 0);
  const possible = weighted.reduce((sum, c) => sum + (c.points ?? 0), 0);
  return {
    scored: true as const, counts, earned, possible,
    lost: weighted.filter(c => (c.earned ?? 0) < (c.points ?? 0)).length,
    gates: checks.filter(c => c.gate).length,
    zeroed: checks.filter(c => c.zeroed).length,
  };
}

// 检查项是否丢分，用于在列表中弱化高亮
export function lostPoints(check: Check, scored: boolean) {
  if (!scored) return check.state === "failed";
  return Boolean(check.zeroed) || (check.points != null && (check.earned ?? 0) < check.points);
}
