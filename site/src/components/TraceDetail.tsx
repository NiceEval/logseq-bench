import { useId, useState } from "react";
import { createRoot } from "react-dom/client";
import { AgentStatus } from "./ui/agent-status";
import { StreamingMessage, UserPrompt } from "./ui/streaming-message";
import { ToolCallBlock, type ToolCall } from "./ui/tool-call-block";
import { leaderboardDuration, type Timing } from "./timing-model";
import { buildTimeline, checkScore, checkStates, eventSummaryPreview, lostPoints, summarizeChecks,
  type Check, type Message, type TraceEvent } from "./trace-detail-model";
import { t } from "./trace-messages";
import { formatScore } from "../../score-view.js";

type Detail = {
  calls: ToolCall[]; messages: Message[]; events?: TraceEvent[]; spans: Timing[]; truncated: boolean; checks: Check[];
};
type Summary = {
  verdict: string; duration: number | null; agentMs?: number | null; prepareMs?: number | null;
  earned?: number | null; rawEarned?: number | null; possible?: number | null; zeroedByGate?: boolean;
};

function Conversation({ message: m, label }: { message: Message; label: string }) {
  if (m.role === "user") return <li className="message user"><UserPrompt label={label} prompt={m.prompt ?? m.text} /></li>;
  const content = m.text ?? t.missingReply;
  return <li className="message assistant">
    <StreamingMessage content={content} truncated={m.truncated} />
  </li>;
}

function TraceEventBlock({ event }: { event: TraceEvent }) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  if (event.kind === "skill-load") {
    return <div className="trace-event skill-load">
      <div className="trace-event-row">
        <span className="event-badge">{t.traceEvent.skillLoad}</span>
        <code dir="ltr" translate="no">{event.skill}</code>
      </div>
    </div>;
  }
  const badge = event.kind === "context-injection" ? t.traceEvent.contextInjection : t.traceEvent.compaction;
  const { preview, expandable } = eventSummaryPreview(event.summary);
  const display = preview || t.traceEvent.emptySummary;
  if (!expandable) {
    return <div className={"trace-event " + event.kind}>
      <div className="trace-event-row">
        <span className="event-badge">{badge}</span>
        <span className="event-summary" dir="auto" translate="no">{display}</span>
      </div>
    </div>;
  }
  return <div className={"trace-event " + event.kind}>
    <button type="button" aria-expanded={open} aria-controls={panelId} onClick={() => setOpen(!open)}>
      <span className="event-badge">{badge}</span>
      <span className="event-summary" dir="auto" translate="no">{display}</span>
      <span aria-hidden="true" className="caret">›</span>
    </button>
    {open && <pre id={panelId} dir="auto" translate="no" tabIndex={0}>{event.summary}</pre>}
  </div>;
}

// 判分依据上方的汇总：计分题显示分值合计与扣分项，旧版显示通过项数
function CheckSummary({ checks, summary }: { checks: Check[]; summary: Summary }) {
  const result = summarizeChecks(checks);
  const { counts } = result;
  if (!result.scored) return <div className="check-summary"><div>
    <span className="passed">{t.passedCount(counts.passed)}</span>
    {counts.failed > 0 && <span className="failed">{t.failedLegacyCount(counts.failed)}</span>}
    {counts.unknown > 0 && <span className="unknown">{t.unknownCount(counts.unknown)}</span>}
  </div></div>;
  const earned = summary.earned ?? result.earned;
  const possible = summary.possible ?? result.possible;
  const ratio = possible > 0 ? earned / possible : 0;
  return <div className="check-summary">
    <div>
      <span>{t.checkTotal} <strong>{formatScore(earned)} / {formatScore(possible)} {t.pointsUnit}</strong></span>
      <span className="passed">{t.perfectCount(counts.passed)}</span>
      {counts.partial > 0 && <span className="partial">{t.partialCount(counts.partial)}</span>}
      {counts.failed > 0 && <span className="failed">{t.failedCount(counts.failed)}</span>}
    </div>
    <span className={"score-bar " + (ratio >= 1 ? "passed" : ratio > 0 ? "partial" : "failed")} aria-hidden="true">
      <i style={{ width: Math.min(100, ratio * 100) + "%" }} />
    </span>
  </div>;
}

function TraceDetail({ detail, summary }: { detail: Detail; summary: Summary }) {
  const { checks, calls, messages, events: traceEvents = [], spans } = detail;
  const scored = checks.some(c => c.points != null);
  const multiTurn = messages.filter(m => m.role === "user").length > 1;
  const turnLabel = (m: Message) => multiTurn ? t.turnUser(m.turn ?? 1) : t.user;
  const stateLabel = (s: Check["state"]) => s === "passed" ? t.passed : s === "partial" ? t.partial : s === "failed" ? t.failed : t.unknown;
  const timeline = buildTimeline(messages, calls, traceEvents);
  return <>
    <AgentStatus spans={spans} duration={leaderboardDuration(summary, spans)} />
    <h3>{t.timeline}</h3>
    {detail.truncated && <p className="hint">{t.truncatedTrace}</p>}
    <ol className="timeline">{timeline.length ? timeline.map(item => (
      item.kind === "message"
        ? <Conversation key={"m" + item.message.sequence} message={item.message} label={turnLabel(item.message)} />
        : item.kind === "call"
          ? <li key={"c" + item.index}><ToolCallBlock data={item.call} /></li>
          : <li key={"e" + item.index + "-" + item.sequence}><TraceEventBlock event={item.event} /></li>
    )) : <li>{t.noEvents}</li>}</ol>
    <h3>{t.checks}</h3>
    {checks.length > 0 && <CheckSummary checks={checks} summary={summary} />}
    <ul className="checks">{checks.length ? checks.map((c,i) => {
      const rawScore = checkScore(c);
      const score = rawScore ? `${formatScore(c.earned ?? 0)} / ${formatScore(c.points!)} ${t.pointsUnit}` : null;
      const lost = lostPoints(c, scored);
      const badge = scored ? (c.zeroed ? t.gateZeroed : c.gate ? t.gate : null) : null;
      return <li key={i} className={lost ? "lost" : undefined}>
        <span className={"state " + c.state} role="img" aria-label={stateLabel(c.state)}>
          {checkStates[c.state][0]}
        </span>
        <div>
          <div className="check-head"><span lang="zh-CN" translate="no">{c.name}</span>
            {badge && <span className={"gate-badge" + (c.zeroed ? "" : " neutral")}>{badge}</span>}
            {score && <span className="check-score">{score}</span>}
          </div>
          {c.rationale && <p className={"check-rationale" + (lost ? " lost-note" : "")} lang="zh-CN" translate="no">{c.rationale}</p>}
          {c.items && c.items.length > 0 && <ul className="check-items">{c.items.map((item, j) => (
            <li key={j} className={item.passed ? "item-passed" : "item-failed"}>
              <span className={"item-mark " + (item.passed ? "passed" : "failed")} aria-hidden="true">{item.passed ? "✓" : "×"}</span>
              <div>
                <div className="item-point" lang="zh-CN" translate="no">{item.point}</div>
                {item.rationale && <p className="check-rationale" lang="zh-CN" translate="no">{item.rationale}</p>}
              </div>
            </li>
          ))}</ul>}
          {c.mismatch && <div className="check-mismatch">
            {c.mismatch.expected && <p><span>{t.expected}</span><code lang="zh-CN" translate="no">{c.mismatch.expected}</code></p>}
            {c.mismatch.received && <p><span>{t.received}</span><code lang="zh-CN" translate="no">{c.mismatch.received}</code></p>}
            {!c.mismatch.expected && !c.mismatch.received && c.mismatch.detail && <p className="failed" lang="zh-CN" translate="no">{c.mismatch.detail}</p>}
          </div>}
          {!c.rationale && !c.items?.length && !c.mismatch && c.reason && <p className="failed" lang="zh-CN" translate="no">{c.reason}</p>}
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
