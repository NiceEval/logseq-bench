import { activityLabel, t } from "./trace-messages.ts";

export type Timing = {
  kind: "prepare" | "eval" | "agent" | "finish";
  name: string;
  parent?: number;
  start: number;
  duration: number;
  completed: boolean;
};

export type TraceSpan = {
  id: string;
  parentId?: string;
  name: string;
  kind: Timing["kind"];
  startMs: number;
  endMs: number;
  status: "ok" | "error";
};

export const formatMs = (ms: number) => ms < 1000 ? ms + " " + t.ms : (ms / 1000).toFixed(1) + " " + t.seconds;
export const lengthMs = (s: TraceSpan) => s.endMs - s.startMs;

function unionMs(spans: TraceSpan[]) {
  let end = 0, total = 0;
  for (const s of spans) {
    total += Math.max(0, s.endMs - Math.max(end, s.startMs));
    end = Math.max(end, s.endMs);
  }
  return total;
}

// The public projection is chronological, with parents before their children.
// Preserve actual offsets and use only contiguous root intervals for the strip.
export function buildTiming(rows: Timing[]) {
  const groups: TraceSpan[] = [], steps: TraceSpan[] = [];
  const parents = new Map<number, TraceSpan>();
  for (const [index, row] of rows.entries()) {
    const { name, start: startMs, kind, completed } = row;
    const endMs = startMs + row.duration;
    const status = completed ? "ok" : "error";
    const id = String(index);
    let parent = row.parent == null ? undefined : parents.get(row.parent);
    if (!parent) {
      const stage = kind === "agent" ? "eval" : kind;
      let group = groups.at(-1);
      if (!group || group.kind !== stage || startMs > group.endMs) {
        group = { id: "stage-" + index, name: t.stage[stage], kind: stage, startMs, endMs, status };
        groups.push(group);
      }
      group.endMs = Math.max(group.endMs, endMs);
      parent = group;
      if (kind === "eval") {
        parents.set(index, group);
        if (!completed) group.status = "error";
        continue;
      }
    }
    const span = { id, parentId: parent.id, kind, name: activityLabel(name), startMs, endMs, status } satisfies TraceSpan;
    parents.set(index, span);
    steps.push(span);
  }
  // Keep an error visible even when a short parent is collapsed.
  const byId = new Map([...groups, ...steps].map(s => [s.id, s]));
  for (const step of steps) {
    if (step.status !== "error") continue;
    let parent = step.parentId && byId.get(step.parentId);
    while (parent) {
      parent.status = "error";
      parent = parent.parentId && byId.get(parent.parentId);
    }
  }
  const turns = steps.filter(s => s.kind === "agent");
  for (const group of groups.filter(g => g.kind === "eval")) {
    const requests = turns.filter(s => s.parentId === group.id);
    if (!requests.length) continue;
    let cursor = group.startMs;
    for (const [i, turn] of [...requests, null].entries()) {
      const endMs = turn?.startMs ?? group.endMs;
      if (endMs > cursor) steps.push({
        ...group, id: group.id + "-gap-" + i, parentId: group.id, status: "ok",
        name: i === 0 ? t.before : turn ? t.between : t.after, startMs: cursor, endMs,
      });
      cursor = Math.max(cursor, turn?.endMs ?? endMs);
    }
  }
  steps.sort((a,b) => a.startMs - b.startMs);
  const elapsedMs = Math.max(0, ...groups.map(g => g.endMs), ...steps.map(s => s.endMs));
  const prepares = groups.filter(g => g.kind === "prepare");
  return {
    groups, steps, elapsedMs,
    agentMs: turns.length ? unionMs(turns) : null,
    prepareMs: prepares.length ? unionMs(prepares) : null,
  };
}

// 榜单只需要三段汇总：完整轨迹、环境准备与 Agent 执行；没有阶段明细时返回 null
export function timingSplit(rows: Timing[] | undefined) {
  if (!rows?.length) return null;
  const { elapsedMs, agentMs, prepareMs } = buildTiming(rows);
  return elapsedMs > 0 ? { totalMs: elapsedMs, agentMs, prepareMs } : null;
}

// 榜单与轨迹列表优先展示纯 Agent 执行耗时，缺少阶段明细时回退总耗时
export function leaderboardDuration(
  summary: { agentMs?: number | null; duration: number | null },
  spans?: Timing[],
) {
  return summary.agentMs ?? timingSplit(spans)?.agentMs ?? summary.duration;
}
