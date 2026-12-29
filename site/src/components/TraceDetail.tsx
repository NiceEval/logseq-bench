import { createRoot } from "react-dom/client";
import { AgentStatus } from "./ui/agent-status";
import { StreamingMessage, UserPrompt } from "./ui/streaming-message";
import { ToolCallBlock, type ToolCall } from "./ui/tool-call-block";
import type { Timing } from "./timing-model";
import { checkBadge, checkScore, checkStates, lostPoints, summarizeChecks,
  type Check, type Message } from "./trace-detail-model";
import { t } from "./trace-messages";
import { formatScore } from "../../score-view.js";

type Detail = {
  calls: ToolCall[]; messages: Message[]; spans: Timing[]; truncated: boolean; checks: Check[];
};
type Summary = {
  verdict: string; duration: number | null;
  earned?: number | null; rawEarned?: number | null; possible?: number | null; zeroedByGate?: boolean;
};

function Conversation({ message: m, label }: { message: Message; label: string }) {
  if (m.role === "user") return <li className="message user"><UserPrompt label={label} prompt={m.prompt} /></li>;
  const content = m.text ?? (m.terms?.length ? t.mentions(m.terms) : t.missingReply);
  return <li className="message assistant">
    <StreamingMessage content={content} truncated={m.truncated} />
  </li>;
}

// 判分依据上方的汇总：计分题显示分值合计、扣分项与红线，旧版显示通过项数
function CheckSummary({ checks, summary }: { checks: Check[]; summary: Summary }) {
  const result = summarizeChecks(checks);
  const { counts } = result;
  if (!result.scored) return <div className="check-summary"><div>
    <span className="passed">{t.passedCount(counts.passed)}</span>
    {counts.failed > 0 && <span className="failed">{t.failedLegacyCount(counts.failed)}</span>}
    {counts.unknown > 0 && <span className="unknown">{t.unknownCount(counts.unknown)}</span>}
  </div></div>;
  const ratio = result.possible > 0 ? result.earned / result.possible : 0;
  const zeroed = Boolean(summary.zeroedByGate);
  const rawText = summary.rawEarned != null
    ? `${formatScore(summary.rawEarned)} / ${formatScore(summary.possible ?? result.possible)}` : null;
  return <div className="check-summary">
    <div>
      <span>{t.checkTotal} <strong>{formatScore(result.earned)} / {formatScore(result.possible)} {t.pointsUnit}</strong></span>
      <span className="passed">{t.perfectCount(counts.passed)}</span>
      {counts.partial > 0 && <span className="partial">{t.partialCount(counts.partial)}</span>}
      {counts.failed > 0 && <span className="failed">{t.failedCount(counts.failed)}</span>}
      {result.gates > 0 && <span className="muted">{t.gateCount(result.gates)}</span>}
    </div>
    <span className={"score-bar " + (zeroed ? "failed" : ratio >= 1 ? "passed" : "partial")} aria-hidden="true">
      <i style={{ width: Math.min(100, ratio * 100) + "%" }} />
    </span>
    {zeroed && <div className="failed">{t.zeroedNotice(formatScore(summary.earned ?? 0), rawText)}</div>}
  </div>;
}

function TraceDetail({ detail, summary }: { detail: Detail; summary: Summary }) {
  const { checks, calls, messages, spans } = detail;
  const scored = checks.some(c => c.points != null);
  const multiTurn = messages.filter(m => m.role === "user").length > 1;
  const turnLabel = (m: Message) => multiTurn ? t.turnUser(m.turn ?? 1) : t.user;
  const stateLabel = (s: Check["state"]) => s === "passed" ? t.passed : s === "partial" ? t.partial : s === "failed" ? t.failed : t.unknown;
  const events = [
    ...messages.map(m => ({ sequence: m.sequence,
      node: <Conversation key={"m" + m.sequence} message={m} label={turnLabel(m)} /> })),
    ...calls.map((c, i) => ({ sequence: c.sequence ?? Infinity, node: <li key={"c" + i}><ToolCallBlock data={c} /></li> })),
  ].sort((a,b) => a.sequence - b.sequence);
  return <>
    <AgentStatus spans={spans} duration={summary.duration} />
    <h3>{t.timeline}</h3>
    {detail.truncated && <p className="hint">{t.truncatedTrace}</p>}
    <ol className="timeline">{events.length ? events.map(e => e.node) : <li>{t.noEvents}</li>}</ol>
    <h3>{t.checks}</h3>
    {checks.length > 0 && <CheckSummary checks={checks} summary={summary} />}
    <ul className="checks">{checks.length ? checks.map((c,i) => {
      const rawScore = checkScore(c);
      const score = rawScore ? `${formatScore(c.earned ?? 0)} / ${formatScore(c.points!)} ${t.pointsUnit}` : null;
      const badge = checkBadge(c, scored) ? (c.zeroed ? t.gateZeroedLabel : t.gateLabel) : null;
      return <li key={i} className={lostPoints(c, scored) ? "lost" : undefined}>
        <span className={"state " + c.state} role="img" aria-label={stateLabel(c.state)}>
          {checkStates[c.state][0]}
        </span>
        <div>
          <div className="check-head"><span lang="zh-CN" translate="no">{c.name}</span>
            {score && <span className="check-score">{score}</span>}
            {badge && <span className={"gate-badge" + (c.zeroed ? "" : " neutral")}>{badge}</span>}
          </div>
          {c.reason && <p className="failed" lang="zh-CN" translate="no">{c.reason}</p>}
        </div>
      </li>;
    }) : <li>{t.noChecks}</li>}</ul>
  </>;
}

export function mountDetail(host: HTMLElement, detail: Detail, summary: Summary) {
  const root = createRoot(host);
  root.render(<TraceDetail detail={detail} summary={summary} />);
  return () => root.unmount();
}
