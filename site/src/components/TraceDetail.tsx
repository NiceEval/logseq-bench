import { createRoot } from "react-dom/client";
import { AgentStatus } from "./ui/agent-status";
import { StreamingMessage, UserPrompt } from "./ui/streaming-message";
import { ToolCallBlock, type ToolCall } from "./ui/tool-call-block";
import type { Timing } from "./timing-model";
import { checkBadge, checkScore, checkStates, lostPoints, summarizeChecks, userLabel,
  type Check, type Message } from "./trace-detail-model";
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
  const content = m.text ?? (m.terms?.length ? "提及 " + m.terms.join("、") : "未记录回复");
  return <li className="message assistant">
    <StreamingMessage content={content} truncated={m.truncated} />
  </li>;
}

// 判分依据上方的汇总：计分题显示分值合计、扣分项与红线，旧版显示通过项数
function CheckSummary({ checks, summary }: { checks: Check[]; summary: Summary }) {
  const result = summarizeChecks(checks);
  const { counts } = result;
  if (!result.scored) return <div className="check-summary"><div>
    <span className="passed">通过 {counts.passed} 项</span>
    {counts.failed > 0 && <span className="failed">未通过 {counts.failed} 项</span>}
    {counts.unknown > 0 && <span className="unknown">未知 {counts.unknown} 项</span>}
  </div></div>;
  const ratio = result.possible > 0 ? result.earned / result.possible : 0;
  const zeroed = Boolean(summary.zeroedByGate);
  return <div className="check-summary">
    <div>
      <span>检查项合计 <strong>{formatScore(result.earned)} / {formatScore(result.possible)} 分</strong></span>
      <span className="passed">满分 {counts.passed} 项</span>
      {counts.partial > 0 && <span className="partial">部分得分 {counts.partial} 项</span>}
      {counts.failed > 0 && <span className="failed">未得分 {counts.failed} 项</span>}
      {result.gates > 0 && <span className="muted">红线 {result.gates} 项</span>}
    </div>
    <span className={"score-bar " + (zeroed ? "failed" : ratio >= 1 ? "passed" : "partial")} aria-hidden="true">
      <i style={{ width: Math.min(100, ratio * 100) + "%" }} />
    </span>
    {zeroed && <div className="failed">
      触发红线，本题最终按 {formatScore(summary.earned ?? 0)} 分计
      {summary.rawEarned != null && <>；原始得分 {formatScore(summary.rawEarned)} / {formatScore(summary.possible ?? result.possible)} 分</>}
    </div>}
  </div>;
}

function TraceDetail({ detail, summary }: { detail: Detail; summary: Summary }) {
  const { checks, calls, messages, spans } = detail;
  const scored = checks.some(c => c.points != null);
  const events = [
    ...messages.map(m => ({ sequence: m.sequence,
      node: <Conversation key={"m" + m.sequence} message={m} label={userLabel(messages, m)} /> })),
    ...calls.map((c, i) => ({ sequence: c.sequence ?? Infinity, node: <li key={"c" + i}><ToolCallBlock data={c} /></li> })),
  ].sort((a,b) => a.sequence - b.sequence);
  return <>
    <AgentStatus spans={spans} duration={summary.duration} />
    <h3>执行过程</h3>
    {detail.truncated && <p className="hint">部分执行记录已截断。</p>}
    <ol className="timeline">{events.length ? events.map(e => e.node) : <li>暂无执行记录</li>}</ol>
    <h3>判分依据</h3>
    {checks.length > 0 && <CheckSummary checks={checks} summary={summary} />}
    <ul className="checks">{checks.length ? checks.map((c,i) => {
      const score = checkScore(c);
      const badge = checkBadge(c, scored);
      return <li key={i} className={lostPoints(c, scored) ? "lost" : undefined}>
        <span className={"state " + c.state} role="img" aria-label={checkStates[c.state][1]}>
          {checkStates[c.state][0]}
        </span>
        <div>
          <div className="check-head"><span>{c.name}</span>
            {score && <span className="check-score">{score}</span>}
            {badge && <span className={"gate-badge" + (c.zeroed ? "" : " neutral")}>{badge}</span>}
          </div>
          {c.reason && <p className="failed">{c.reason}</p>}
        </div>
      </li>;
    }) : <li>暂无检查记录</li>}</ul>
  </>;
}

export function mountDetail(host: HTMLElement, detail: Detail, summary: Summary) {
  const root = createRoot(host);
  root.render(<TraceDetail detail={detail} summary={summary} />);
  return () => root.unmount();
}
